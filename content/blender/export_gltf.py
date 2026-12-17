"""Stage 3 / step 3: export store.glb + web lightmaps from the baked scene.

    "$BLENDER_BIN" -b content/build/store_lit.blend --factory-startup --python-exit-code 1 \
        -P content/blender/export_gltf.py -- [--out-dir content/build/web]

Writes (content/build/web/):
  store_raw.glb      core geometry that gates "ready" (shell, gondolas, chillers, checkouts): UV0 normalised
                     to [0,1] per mesh (offset/span in KHR_texture_transform) + UV1 "Lightmap", PBR materials,
                     extras (havas_lightmap = atlas name, havas_material); optimised later by gltf-transform
  store_detail_raw.glb  streamed after entry (DETAIL_PREFIXES: signs, chiller interiors, props, vents)
  env.hdr            store-interior HDR (three.js equirect orientation), probes.bin (8-bit log2) + probes.json
  lm_<atlas>.webp    lightmap atlases, 8-bit sRGB-encoded E/pi / scale (full size and _half)
  store_manifest.json  per atlas: file names and `scale` -> runtime lightMapIntensity = pi * scale * calibration
glTF has no lightmap slot: the runtime attaches lightMap (channel 1) per mesh from `havas_lightmap`.
"""
from __future__ import annotations

import json
import os
import shutil
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402

LM_DIR = os.path.join(C.BUILD, "lightmaps")


def srgb_encode(x):
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)


def write_webp(arr, path, quality):
    h, w = arr.shape[:2]
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = arr
    img = bpy.data.images.new("tmp_lm", w, h, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "Non-Color"  # values are already encoded; store them as they are
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = path
    img.file_format = "WEBP"
    img.save(quality=quality)
    bpy.data.images.remove(img)


def downsample2(a):
    h, w = a.shape[:2]
    return a[: h // 2 * 2, : w // 2 * 2].reshape(h // 2, 2, w // 2, 2, -1).mean(axis=(1, 3))


def export_lightmaps(out_dir, manifest):
    res = {}
    for name, info in manifest.get("atlases", {}).items():
        img = bpy.data.images.load(os.path.join(LM_DIR, info["exr"]), check_existing=False)
        img.colorspace_settings.name = "Non-Color"
        w, h = img.size
        a = np.empty(w * h * 4, np.float32)
        img.pixels.foreach_get(a)
        bpy.data.images.remove(img)
        a = np.maximum(a.reshape(h, w, 4)[..., :3], 0.0)
        lum = 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]
        scale = float(np.percentile(lum[lum > 1e-4], 99.7)) * 1.1
        enc = srgb_encode(a / scale)
        files = {}
        full = f"lm_{name}.webp"
        write_webp(enc, os.path.join(out_dir, full), 92)
        files["full"] = full
        if w > 1024:
            half = f"lm_{name}_half.webp"
            write_webp(srgb_encode(downsample2(a) / scale), os.path.join(out_dir, half), 80)  # stand-in until the full atlas streams in
            files["half"] = half
        res[name] = {"size": w, "scale": round(scale, 5), "files": files, "texelsPerM": info.get("texels_per_m")}
        print(f"lightmap {name}: {w}px scale {scale:.4f} -> {files}")
    return res


PROBE_LOG2 = (-12.0, 4.0)  # E/pi range of the 8-bit log encoding (4.4 % steps; 0 -> 2^-12 = black)


def export_probes(out_dir):
    """probes.bin float16 (634 KB, gzip 533 KB: random mantissa bytes) -> 8-bit log2 (317 KB, gzip ~0.1 MB).
    The runtime decodes to half floats and filters linearly between probes, so the 4.4 % steps never band."""
    src_bin, src_json = os.path.join(LM_DIR, "probes.bin"), os.path.join(LM_DIR, "probes.json")
    if not (os.path.isfile(src_bin) and os.path.isfile(src_json)):
        return
    meta = C.load_json(src_json)
    v = np.fromfile(src_bin, dtype=np.float16).astype(np.float32)
    lo, hi = PROBE_LOG2
    q = np.round((np.log2(np.maximum(v, 2.0 ** lo)) - lo) / (hi - lo) * 255.0)
    np.clip(q, 0, 255).astype(np.uint8).tofile(os.path.join(out_dir, "probes.bin"))
    meta.update({"encoding": "log8", "log2Range": [lo, hi],
                 "layout": "uint8 q, E/pi = 2^(lo + q/255*(hi-lo)); index = ((iz*ny + iy)*nx + ix)*6 + face, 3 channels (linear rgb)"})
    with open(os.path.join(out_dir, "probes.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=1)
    err = np.abs(2.0 ** (lo + q / 255.0 * (hi - lo)) - v) / np.maximum(v, 1e-3)
    print(f"probes: {v.size} values -> log8, max rel. error {float(err[v > 1e-3].max()):.3f}")


def export_env(src, dst, max_w=512):
    """Blender equirect (image centre = camera view = layout -Z, right = +X) -> three.js equirect (centre =
    +X, u=0.25 = -Z, u=0.75 = +Z): a horizontal roll by -W/4, same handedness. Downsized to 512x256 for
    the web: it only feeds the PMREM (reflections are blurred by roughness anyway)."""
    img = bpy.data.images.load(src, check_existing=False)
    img.colorspace_settings.name = "Non-Color"
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    a = np.roll(a.reshape(h, w, 4), -w // 4, axis=1)
    while a.shape[1] > max_w:
        a = downsample2(a)
    a[..., 3] = 1.0
    hh, ww = a.shape[:2]
    C.write_float_image(dst, a[::-1])  # bpy pixels are bottom-up; bpy Image.save() would sRGB-encode the floats
    print(f"env: {w}x{h} -> {ww}x{hh} (rolled to three.js equirect orientation)")


# Streamed after the store is enterable (CLAUDE.md §15): small-on-screen or overhead parts. Everything
# else (shell, floor, ceiling grid, gondolas, chiller bodies/doors, checkouts, produce stands) is the core
# that gates "ready". Matched against the object name prefix.
DETAIL_PREFIXES = (
    "NB__sign_text", "NB__banner_ink", "NB__banner_accent", "NB__banner_yellow_text", "FIX__sign_panel", "FIX__sign_accent",
    "FIX__banner_yellow", "FIX__exit_green", "FIX__chiller_interior", "FIX__basket_", "NB__chrome__STATIC_PROPS", "NB__wire_mesh",
    "NB__track_black", "NB__led_spot", "NB__galvanized", "ARCH__vent_grille", "FIX__vent_grille", "FIX__extinguisher_red",
    "FIX__seat_fabric", "FIX__plastic_grip", "NB__brushed_steel__STATIC_PROPS", "NB__screen_glow", "NB__chrome__STATIC_FIXTURES",
    # art pass: overhead sign lettering, pallet slip sheets, banner price boxes, bag rolls (stream in after entry)
    "NB__sign_glow", "FIX__kraft_liner", "FIX__print_white", "FIX__bag_film",
)


def is_detail(name: str) -> bool:
    return name.startswith(DETAIL_PREFIXES)


def normalise_uv0(ob) -> bool:
    """Texture UVs are in metres (UV -> Mapping(1/size) -> image), far outside [0,1], so gltf-transform
    leaves them float32 (the largest attribute of the glb). Remap them to [0,1] per mesh and move the
    offset/span into the Mapping nodes (exported as KHR_texture_transform): same texel placement, and
    TEXCOORD_0 can be quantized to 16 bit. Materials are copied per object so each keeps its own transform."""
    me = ob.data
    if "UVMap" not in me.uv_layers or not len(me.loops):
        return False
    uvl = me.uv_layers["UVMap"]
    a = np.empty(len(uvl.data) * 2, np.float32)
    uvl.data.foreach_get("uv", a)
    a = a.reshape(-1, 2).astype(np.float64)
    lo, hi = a.min(axis=0), a.max(axis=0)
    if lo.min() >= 0.0 and hi.max() <= 1.0:
        return False
    lo = np.floor(lo)
    span = np.maximum(np.ceil(hi) - lo, 1.0)
    uvl.data.foreach_set("uv", ((a - lo) / span).astype(np.float32).ravel())
    for slot in ob.material_slots:
        m = slot.material
        if m is None or m.node_tree is None:
            continue
        m2 = m.copy()
        slot.material = m2
        for n in m2.node_tree.nodes:
            if n.type != "MAPPING":
                continue
            sc = n.inputs["Scale"].default_value
            loc = n.inputs["Location"].default_value
            loc[0] += lo[0] * sc[0]
            loc[1] += lo[1] * sc[1]
            sc[0] *= span[0]
            sc[1] *= span[1]
    return True


# Extruded glyph caps are fans of slivers (33k tris for the sign texts): merge the coplanar triangles
# (1 degree, lossless) and let the exporter re-triangulate the outline. Unbaked meshes only (no lightmap
# UV to keep); their ink texture is uniform, so UV0 seams inside a glyph cap may be crossed.
FLATTEN_PREFIXES = ("NB__sign_text", "NB__banner_ink", "NB__banner_yellow_text", "NB__banner_accent")


def flatten_coplanar(ob) -> int:
    import bmesh
    import math

    bm = bmesh.new()
    bm.from_mesh(ob.data)
    before = sum(len(f.verts) - 2 for f in bm.faces)
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(1.0), use_dissolve_boundaries=False, verts=bm.verts[:], edges=bm.edges[:],
                             delimit={"MATERIAL"})
    after = sum(len(f.verts) - 2 for f in bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return before - after


def export_glb(path, objs):
    bpy.ops.object.select_all(action="DESELECT")
    for ob in objs:
        ob.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_extras=True, export_texcoords=True, export_normals=True,
                              export_tangents=False, export_materials="EXPORT", export_image_format="AUTO",
                              export_yup=True, export_apply=False, use_selection=True, export_attributes=False)


def strip_scene():
    for ob in list(bpy.data.objects):
        if ob.type != "MESH" or ob.name.startswith("HAVAS_") or not ob.get("havas_material"):
            bpy.data.objects.remove(ob)
    for col in list(bpy.data.collections):
        if col.name in ("LIGHTS",):
            bpy.data.collections.remove(col)


def main():
    args = C.script_args()
    out_dir = C.arg_value(args, "--out-dir", os.path.join(C.BUILD, "web"))
    os.makedirs(out_dir, exist_ok=True)
    manifest = C.load_json(os.path.join(LM_DIR, "manifest.json"))
    strip_scene()
    for ob in bpy.data.objects:
        me = ob.data
        if "UVMap" in me.uv_layers:
            me.uv_layers["UVMap"].active_render = True
            me.uv_layers.active = me.uv_layers["UVMap"]
        ob["havas_lightmap"] = ob.get("havas_lightmap", "")
        for k in list(ob.keys()):
            if k not in ("havas_lightmap", "havas_material"):
                del ob[k]
    saved = sum(flatten_coplanar(ob) for ob in bpy.data.objects if ob.name.startswith(FLATTEN_PREFIXES))
    print(f"coplanar glyph triangles merged: -{saved} tris")
    normalised = sum(normalise_uv0(ob) for ob in bpy.data.objects)
    core = [ob for ob in bpy.data.objects if not is_detail(ob.name)]
    detail = [ob for ob in bpy.data.objects if is_detail(ob.name)]
    glb = os.path.join(out_dir, "store_raw.glb")
    glb_detail = os.path.join(out_dir, "store_detail_raw.glb")
    export_glb(glb, core)
    export_glb(glb_detail, detail)
    print(f"glb: {len(core)} core + {len(detail)} detail meshes, UV0 normalised on {normalised}")
    lms = export_lightmaps(out_dir, manifest)
    export_probes(out_dir)
    if os.path.isfile(os.path.join(LM_DIR, "env.exr")):
        export_env(os.path.join(LM_DIR, "env.exr"), os.path.join(out_dir, "env.hdr"))
    objects = {ob.name: ob.get("havas_lightmap", "") for ob in bpy.data.objects}
    web = {"generatedBy": "content/blender/export_gltf.py", "glb": "store.glb", "detail": "store_detail.glb",
           "lightmaps": lms,
           "lightmapUnit": "texel = srgb_encode(E/pi / scale); runtime lightMapIntensity = pi * scale (x calibration)",
           "lightmapChannel": 1, "env": manifest.get("env"), "probes": "probes.json" if "probes" in manifest else None,
           "objects": objects, "blender": bpy.app.version_string, "bakeDevice": manifest.get("device")}
    with open(os.path.join(out_dir, "store_manifest.json"), "w", encoding="utf-8") as f:
        json.dump(web, f, indent=1)
    print("EXPORT_STATS", json.dumps({"objects": len(objects), "core_mb": round(os.path.getsize(glb) / 1e6, 2),
                                      "detail_mb": round(os.path.getsize(glb_detail) / 1e6, 2)}))


if __name__ == "__main__":
    main()
