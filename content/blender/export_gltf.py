"""Stage 3 / step 3: export store.glb + web lightmaps from the baked scene.

    "$BLENDER_BIN" -b content/build/store_lit.blend --factory-startup --python-exit-code 1 \
        -P content/blender/export_gltf.py -- [--out-dir content/build/web]

Writes (content/build/web/):
  store_raw.glb      geometry (UV0 world-metre UVs + UV1 "Lightmap"), PBR materials, extras
                     (havas_lightmap = atlas name, havas_material); optimised later by gltf-transform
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
            write_webp(srgb_encode(downsample2(a) / scale), os.path.join(out_dir, half), 90)
            files["half"] = half
        res[name] = {"size": w, "scale": round(scale, 5), "files": files, "texelsPerM": info.get("texels_per_m")}
        print(f"lightmap {name}: {w}px scale {scale:.4f} -> {files}")
    return res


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
    out = bpy.data.images.new("tmp_env", ww, hh, alpha=False, float_buffer=True)
    try:
        out.colorspace_settings.name = "Linear Rec.709"
    except TypeError:
        pass  # float buffers are scene-linear already
    out.pixels.foreach_set(np.ascontiguousarray(a).ravel())
    out.filepath_raw = dst
    out.file_format = "HDR"
    out.save()
    bpy.data.images.remove(out)
    print(f"env: {w}x{h} -> {ww}x{hh} (rolled to three.js equirect orientation)")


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
    glb = os.path.join(out_dir, "store_raw.glb")
    bpy.ops.export_scene.gltf(filepath=glb, export_format="GLB", export_extras=True, export_texcoords=True, export_normals=True,
                              export_tangents=False, export_materials="EXPORT", export_image_format="WEBP", export_image_quality=88,
                              export_yup=True, export_apply=False, use_selection=False, export_attributes=False)
    lms = export_lightmaps(out_dir, manifest)
    for f in ("probes.bin", "probes.json"):
        if os.path.isfile(os.path.join(LM_DIR, f)):
            shutil.copy2(os.path.join(LM_DIR, f), os.path.join(out_dir, f))
    if os.path.isfile(os.path.join(LM_DIR, "env.exr")):
        export_env(os.path.join(LM_DIR, "env.exr"), os.path.join(out_dir, "env.hdr"))
    objects = {ob.name: ob.get("havas_lightmap", "") for ob in bpy.data.objects}
    web = {"generatedBy": "content/blender/export_gltf.py", "glb": "store.glb", "lightmaps": lms,
           "lightmapUnit": "texel = srgb_encode(E/pi / scale); runtime lightMapIntensity = pi * scale (x calibration)",
           "lightmapChannel": 1, "env": manifest.get("env"), "probes": "probes.json" if "probes" in manifest else None,
           "objects": objects, "blender": bpy.app.version_string}
    with open(os.path.join(out_dir, "store_manifest.json"), "w", encoding="utf-8") as f:
        json.dump(web, f, indent=1)
    print("EXPORT_STATS", json.dumps({"objects": len(objects), "glb_mb": round(os.path.getsize(glb) / 1e6, 2)}))


if __name__ == "__main__":
    main()
