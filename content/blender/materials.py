"""Stage 2 / step 2: PBR materials from the CC0 textures (content/textures, see LICENSES.md).

    "$BLENDER_BIN" -b content/build/store_base.blend --factory-startup --python-exit-code 1 \
        -P content/blender/materials.py -- [--out content/build/store.blend]

For every "M_<key>" material created by build_store.py, material_specs.build_maps composes the
image maps with numpy (normalised albedo, wear-mixed roughness, strength-scaled normals, masks) into
content/build/textures/, then a glTF-friendly node tree is built:
    UV -> Mapping(scale = 1 / real size) -> Image -> Principled BSDF
(roughness may use its own Mapping, e.g. the 4.8 m floor wear map). Glass uses transmission,
emitters use Emission Color/Strength from a CCT.
"""
from __future__ import annotations

import json
import os
import sys
import time

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402
import material_specs as MS  # noqa: E402


class BpyIO:
    """Image I/O through bpy (Blender ships numpy, not Pillow). Pixel rows stay bottom-up throughout."""

    def __init__(self):
        self.cache = {}
        self.brand_colors = C.read_brand()
        os.makedirs(C.BUILD_TEXTURES, exist_ok=True)

    def load(self, set_name, map_name):
        k = (set_name, map_name)
        if k in self.cache:
            return self.cache[k]
        path = os.path.join(C.TEXTURES, set_name, f"{set_name}_{map_name}.jpg")
        if not os.path.isfile(path):
            raise SystemExit(f"missing texture {path} -- run: node content/textures/fetch_textures.mjs")
        img = bpy.data.images.load(path, check_existing=False)
        img.colorspace_settings.name = "Non-Color"  # raw values, no view transform
        w, h = img.size
        buf = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(buf)
        bpy.data.images.remove(img)
        a = buf.reshape(h, w, 4)
        a = a[..., :3].copy() if map_name in ("color", "normal") else a[..., 0].copy()
        self.cache[k] = a
        return a

    def save(self, name, arr, is_color):
        arr = np.asarray(arr, dtype=np.float32)
        if arr.ndim == 2:
            arr = np.repeat(arr[..., None], 3, axis=-1)
        h, w = arr.shape[:2]
        rgba = np.ones((h, w, 4), dtype=np.float32)
        rgba[..., :3] = np.clip(arr[..., :3], 0, 1)
        path = os.path.join(C.BUILD_TEXTURES, f"{name}.png")
        img = bpy.data.images.new("tmp_" + name, w, h, alpha=False)
        img.colorspace_settings.name = "Non-Color"
        img.pixels.foreach_set(rgba.ravel())
        img.filepath_raw = path
        img.file_format = "PNG"
        img.save()
        bpy.data.images.remove(img)
        return path

    def brand(self, key):
        return self.brand_colors[key]


# ----------------------------------------------------------------------------------------------


def set_in(node, names, value):
    """Set the first existing input (socket names differ slightly between Blender versions)."""
    for n in names:
        s = node.inputs.get(n)
        if s is not None:
            s.default_value = value
            return s
    return None


def sock(node, names):
    for n in names:
        s = node.inputs.get(n)
        if s is not None:
            return s
    raise KeyError(f"{node.bl_idname}: none of {names}")


def load_image(path, color):
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = "sRGB" if color else "Non-Color"
    return img


def build_material(mat, key, spec, maps):
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (600, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (300, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    uvn = nt.nodes.new("ShaderNodeUVMap")
    uvn.uv_map = "UVMap"
    uvn.location = (-900, 0)

    mappings = {}

    def mapping(size):
        if size not in mappings:
            mp = nt.nodes.new("ShaderNodeMapping")
            mp.location = (-700, -300 * len(mappings))
            mp.inputs["Scale"].default_value = (1.0 / size[0], 1.0 / size[1], 1.0)
            nt.links.new(uvn.outputs["UV"], mp.inputs["Vector"])
            mappings[size] = mp
        return mappings[size]

    def tex(path, color, size, y):
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = load_image(path, color)
        n.interpolation = "Linear"
        n.extension = "REPEAT"
        n.location = (-400, y)
        nt.links.new(mapping(size).outputs["Vector"], n.inputs["Vector"])
        return n

    size, rsize = maps["size"], maps["rough_size"]
    alb = tex(maps["albedo"], True, size, 300)
    nt.links.new(alb.outputs["Color"], sock(bsdf, ["Base Color"]))
    rgh = tex(maps["rough"], False, rsize, 0)
    nt.links.new(rgh.outputs["Color"], sock(bsdf, ["Roughness"]))
    if maps.get("normal"):
        nrm = tex(maps["normal"], False, size, -300)
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.uv_map = "UVMap"
        nm.location = (0, -300)
        nt.links.new(nrm.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], sock(bsdf, ["Normal"]))
    set_in(bsdf, ["Metallic"], float(spec.get("metal", 0.0)))
    set_in(bsdf, ["IOR"], 1.5)

    shader = spec.get("shader")
    if shader == "glass":
        set_in(bsdf, ["Transmission Weight", "Transmission"], 1.0)
        tint = [C.srgb_to_linear(v) for v in C.hex_to_srgb(spec["tint"])]
        nt.links.remove(alb.outputs["Color"].links[0])
        set_in(bsdf, ["Base Color"], (*tint, 1.0))
        nt.nodes.remove(alb)
    elif shader == "emissive":
        if "cct" in spec:
            rgb = C.cct_to_linear_rgb(spec["cct"])
        elif "emit_brand" in spec:  # brand colours only from apps/web/src/config/brand.ts
            rgb = tuple(C.srgb_to_linear(v) for v in C.hex_to_srgb(C.read_brand()[spec["emit_brand"]]))
        else:
            rgb = tuple(C.srgb_to_linear(v) for v in C.hex_to_srgb(spec["emit_hex"]))
        set_in(bsdf, ["Emission Color", "Emission"], (*rgb, 1.0))
        set_in(bsdf, ["Emission Strength"], float(spec["strength"]))
        mat["havas_emission_strength"] = float(spec["strength"])
    if maps.get("alpha"):
        a = tex(maps["alpha"], False, size, -600)
        nt.links.new(a.outputs["Color"], sock(bsdf, ["Alpha"]))
        if hasattr(mat, "blend_method"):
            try:
                mat.blend_method = "CLIP"
            except TypeError:
                pass
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = "DITHERED"
    mat["havas_material"] = key
    mat["havas_size"] = list(size)
    mat["havas_shader"] = shader or "pbr"


def main():
    args = C.script_args()
    out = C.arg_value(args, "--out", os.path.join(C.BUILD, "store.blend"))
    t0 = time.time()
    io = BpyIO()
    used = [m for m in bpy.data.materials if m.get("havas_material")]
    missing = [m.name for m in used if m["havas_material"] not in MS.MATERIALS]
    if missing:
        raise SystemExit(f"materials without a spec in material_specs.py: {missing}")
    report = {}
    for mat in used:
        key = mat["havas_material"]
        spec = MS.MATERIALS[key]
        maps = MS.build_maps(key, spec, io)
        build_material(mat, key, spec, maps)
        report[key] = {k: (os.path.basename(v) if isinstance(v, str) else v) for k, v in maps.items()}
        print(f"  material {key}")
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(out), compress=True)
    with open(os.path.join(C.BUILD, "materials.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=1)
    print(f"MATERIALS_STATS {json.dumps({'materials': len(used), 'seconds': round(time.time() - t0, 1)})}")
    print("saved", out)


if __name__ == "__main__":
    main()
