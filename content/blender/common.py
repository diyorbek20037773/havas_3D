"""Shared helpers for the Havas Blender pipeline. Pure Python (no bpy import at module level).

Conventions (relied on by build, materials, bake and export steps):
  * Layout space: metres, Y up, X across, Z depth, front/entrance = +Z (same as glTF / three.js).
  * Blender space: Z up. layout (x, y, z) -> blender (x, -z, y). The glTF exporter (+Y up)
    maps it back, so exported coordinates equal layout coordinates.
  * Collections (see COLLECTIONS): STATIC_* are lightmap-baked, EMISSIVE and GLASS are not,
    DYNAMIC is reserved for products, HELPERS holds empties (spawn, cameras, shelf anchors).
  * Object names: "<PREFIX>__<zone>__<material>", one object per (collection, zone, material).
  * Material names: "M_<key>" with custom property havas_material=<key>.
"""
from __future__ import annotations

import json
import math
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CONTENT = os.path.dirname(HERE)
ROOT = os.path.dirname(CONTENT)
BUILD = os.path.join(CONTENT, "build")
LAYOUT_PATH = os.path.join(CONTENT, "layout", "store_layout.json")
TEXTURES = os.path.join(CONTENT, "textures")
BUILD_TEXTURES = os.path.join(BUILD, "textures")
BRAND_TS = os.path.join(ROOT, "apps", "web", "src", "config", "brand.ts")
CAMERAS_JSON = os.path.join(ROOT, "qa", "cameras.json")

COL_ARCH = "STATIC_ARCH"
COL_FIX = "STATIC_FIXTURES"
COL_PROPS = "STATIC_PROPS"
COL_EMIT = "EMISSIVE"
COL_GLASS = "GLASS"
COL_DYN = "DYNAMIC"
COL_HELP = "HELPERS"

# bake: lightmapped in stage 3; lm_density: lightmap texels per metre (bake step hint).
COLLECTIONS = {
    COL_ARCH: {"prefix": "ARCH", "bake": True, "lm_density": 20},
    COL_FIX: {"prefix": "FIX", "bake": True, "lm_density": 40},
    COL_PROPS: {"prefix": "PROP", "bake": True, "lm_density": 32},
    COL_EMIT: {"prefix": "EMIT", "bake": False, "lm_density": 0},
    COL_GLASS: {"prefix": "GLASS", "bake": False, "lm_density": 0},
    COL_DYN: {"prefix": "DYN", "bake": False, "lm_density": 0},
    COL_HELP: {"prefix": "HELP", "bake": False, "lm_density": 0},
}


def object_name(collection: str, zone: str, material: str) -> str:
    return f"{COLLECTIONS[collection]['prefix']}__{zone}__{material}"


def load_json(path: str):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def load_layout(path: str | None = None) -> dict:
    return load_json(path or LAYOUT_PATH)


def script_args(argv: list[str] | None = None) -> list[str]:
    """Arguments after '--' (Blender passes its own args before that)."""
    argv = sys.argv if argv is None else argv
    return argv[argv.index("--") + 1 :] if "--" in argv else []


def arg_value(args: list[str], name: str, default=None):
    if name in args:
        i = args.index(name)
        if i + 1 < len(args):
            return args[i + 1]
    return default


def read_brand(path: str = BRAND_TS) -> dict:
    """Brand colours are read from apps/web/src/config/brand.ts (single source of truth).

    Returns {"green": "#356B2D", ...}. Missing file -> neutral greys (CLAUDE.md section 6).
    """
    fallback = {"green": "#5a5a5a", "yellow": "#9a9a9a", "orange": "#7a7a7a", "white": "#ffffff"}
    try:
        with open(path, encoding="utf-8") as f:
            src = f.read()
    except OSError:
        return fallback
    m = re.search(r"export const brand\s*=\s*\{(.*?)\}", src, re.S)
    if not m:
        return fallback
    out = dict(fallback)
    for key, hexv in re.findall(r"(\w+)\s*:\s*'(#[0-9A-Fa-f]{6})'", m.group(1)):
        out[key] = hexv
    return out


def hex_to_srgb(h: str) -> tuple[float, float, float]:
    h = h.lstrip("#")
    return tuple(int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def linear_to_srgb(c: float) -> float:
    c = max(0.0, c)
    return c * 12.92 if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def cct_to_linear_rgb(kelvin: float) -> tuple[float, float, float]:
    """Approximate blackbody colour (Tanner Helland fit), normalised so max channel = 1, linear."""
    t = kelvin / 100.0
    if t <= 66:
        r = 255.0
        g = 99.4708025861 * math.log(t) - 161.1195681661
        b = 0.0 if t <= 19 else 138.5177312231 * math.log(t - 10) - 305.0447927307
    else:
        r = 329.698727446 * (t - 60) ** -0.1332047592
        g = 288.1221695283 * (t - 60) ** -0.0755148492
        b = 255.0
    rgb = [min(255.0, max(0.0, v)) / 255.0 for v in (r, g, b)]
    lin = [srgb_to_linear(v) for v in rgb]
    m = max(lin)
    return tuple(v / m for v in lin)


def layout_to_blender(p):
    x, y, z = p
    return (x, -z, y)


def blender_to_layout(p):
    x, y, z = p
    return (x, z, -y)


def write_float_image(path: str, rgb) -> None:
    """Write a scene-linear float array (H, W, 3|4; row 0 = image TOP) to .exr (float32, ZIP) or .hdr, unchanged.

    Do not use bpy Image.save() for float data: Blender 5.x applies the sRGB OETF to generated float
    buffers on save (0.5 is written as 0.735, 4.0 as 1.82), which lifted and desaturated every lightmap
    and the store HDR (cooler, flatter than the Cycles frames). OpenImageIO ships with Blender."""
    import numpy as np
    import OpenImageIO as oiio

    a = np.ascontiguousarray(np.asarray(rgb, dtype=np.float32))
    h, w, c = a.shape
    if path.lower().endswith(".hdr"):
        a = np.ascontiguousarray(a[..., :3])
        c = 3
    spec = oiio.ImageSpec(w, h, c, oiio.FLOAT)
    if path.lower().endswith(".exr"):
        spec.attribute("compression", "zip")
    out = oiio.ImageOutput.create(path)
    if out is None or not out.open(path, spec):
        raise RuntimeError(f"cannot write {path}: {oiio.geterror()}")
    out.write_image(a)
    out.close()


def read_float_image(path: str):
    """Read .exr/.hdr as float32 (H, W, C), row 0 = image top, values as stored."""
    import numpy as np
    import OpenImageIO as oiio

    inp = oiio.ImageInput.open(path)
    if inp is None:
        raise RuntimeError(f"cannot read {path}: {oiio.geterror()}")
    spec = inp.spec()
    a = np.asarray(inp.read_image(0, 0, 0, spec.nchannels, oiio.FLOAT), dtype=np.float32).reshape(spec.height, spec.width, spec.nchannels)
    inp.close()
    return a


# ----------------------------------------------------------------------------------------------
# Cycles device selection (shared by render_test.py and bake_lightmaps.py)

DEVICE_ORDER = ("OPTIX", "CUDA")


def select_cycles_device(scene, force_cpu: bool = False) -> dict:
    """Explicit Cycles device choice: OptiX, then CUDA, then CPU with a loud warning. GPU only, no CPU
    co-rendering (benchmarked: OptiX + CPU gives no gain on the RTX 3050 laptop). Needs NVIDIA driver >= 580
    for Blender 5.3; with an older driver the GPU backends are missing and Cycles drops to CPU, which is why
    the fallback must never be silent. Returns {"backend", "devices"} for logs and manifests."""
    import bpy  # local: this module stays importable without bpy

    scene.render.engine = "CYCLES"
    if force_cpu:
        scene.cycles.device = "CPU"
        return {"backend": "CPU", "devices": [], "reason": "--cpu"}
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
    except KeyError:
        prefs = None
    tried = []
    for backend in DEVICE_ORDER if prefs is not None else ():
        try:
            prefs.compute_device_type = backend
        except (TypeError, ValueError):
            tried.append(f"{backend}: unsupported")
            continue
        if hasattr(prefs, "refresh_devices"):
            prefs.refresh_devices()
        else:
            prefs.get_devices()
        devs = [d for d in prefs.devices if d.type == backend]
        if not devs:
            tried.append(f"{backend}: no device")
            continue
        for d in prefs.devices:
            d.use = d.type == backend  # GPU only: the CPU entry stays off
        scene.cycles.device = "GPU"
        return {"backend": backend, "devices": [d.name for d in devs]}
    scene.cycles.device = "CPU"
    bar = "!" * 78
    print(f"\n{bar}\n!! WARNING: no OptiX/CUDA device ({'; '.join(tried) or 'cycles add-on missing'}).\n"
          f"!! Cycles falls back to the CPU: renders/bakes will be many times slower.\n"
          f"!! Blender 5.3 needs NVIDIA driver >= 580 for OptiX/CUDA.\n{bar}\n", flush=True)
    return {"backend": "CPU", "devices": [], "reason": "; ".join(tried) or "cycles add-on missing"}


def device_label(dev: dict) -> str:
    return dev["backend"] + (": " + ", ".join(dev["devices"]) if dev.get("devices") else f" ({dev.get('reason', '')})")
