"""Stage 2 / step 3: Cycles test renders from qa/cameras.json -> qa/renders/stage2/<view>.png

    "$BLENDER_BIN" -b content/build/store.blend --factory-startup --python-exit-code 1 \
        -P content/blender/render_test.py -- [--res 1600x900] [--samples 128] [--time-limit 70]  (sampling cap; scene sync + textures add 30-45 s, view total < 2 min)
        [--exposure 0.8] [--views entrance,aisle] [--cpu]

GPU first (OptiX, then CUDA/HIP/oneAPI/Metal), adaptive sampling + OpenImageDenoise, and a per-frame
time limit so each view stays under ~2 minutes on a laptop RTX 3050.
Lighting comes from lighting.py (the same rig the lightmap bake uses). run.mjs starts one Blender
process per view with a hard timeout, so a single view can never block the pipeline.
"""
from __future__ import annotations

import json
import math
import os
import sys
import time

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402
import lighting  # noqa: E402


def keep_awake():
    """Windows: ask the OS not to sleep while this Blender process renders (SetThreadExecutionState with
    ES_CONTINUOUS | ES_SYSTEM_REQUIRED). Per process, released when it exits; no system setting is changed.
    A laptop sleeping mid-render is what made one stage 2 view take 4.6 h of wall time."""
    if sys.platform == "win32":
        try:
            import ctypes

            ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | 0x00000001)
        except Exception:  # noqa: BLE001 - best effort
            pass


def enable_gpu(scene, force_cpu=False):
    keep_awake()
    scene.render.engine = "CYCLES"
    if force_cpu:
        scene.cycles.device = "CPU"
        return "CPU"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
    except KeyError:
        scene.cycles.device = "CPU"
        return "CPU"
    for backend in ("OPTIX", "CUDA", "HIP", "ONEAPI", "METAL"):
        try:
            prefs.compute_device_type = backend
        except (TypeError, ValueError):
            continue
        if hasattr(prefs, "refresh_devices"):
            prefs.refresh_devices()
        else:
            prefs.get_devices()
        devs = [d for d in prefs.devices if d.type == backend]
        if devs:
            for d in prefs.devices:
                d.use = d.type == backend
            scene.cycles.device = "GPU"
            return f"{backend}: " + ", ".join(d.name for d in devs)
    scene.cycles.device = "CPU"
    return "CPU (no GPU backend found)"


def setup_render(scene, res, samples, time_limit, exposure):
    cy = scene.cycles
    cy.samples = samples
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.02
    if hasattr(cy, "time_limit"):
        cy.time_limit = time_limit
    cy.use_denoising = True
    for attr, val in (("denoiser", "OPENIMAGEDENOISE"), ("denoising_input_passes", "RGB_ALBEDO_NORMAL"),
                      ("denoising_prefilter", "ACCURATE"), ("denoising_use_gpu", True)):
        if hasattr(cy, attr):
            try:
                setattr(cy, attr, val)
            except (TypeError, ValueError):
                pass
    cy.max_bounces = 8
    cy.diffuse_bounces = 4
    cy.glossy_bounces = 4
    cy.transmission_bounces = 8
    cy.transparent_max_bounces = 16
    cy.caustics_reflective = False
    cy.caustics_refractive = False
    cy.blur_glossy = 1.0
    cy.sample_clamp_indirect = 10.0
    w, h = res
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    vs = scene.view_settings
    for vt in ("AgX", "Filmic"):
        try:
            vs.view_transform = vt
            break
        except TypeError:
            continue
    try:
        vs.look = "None"
    except TypeError:
        pass
    vs.exposure = exposure
    vs.gamma = 1.0
    scene.display_settings.display_device = "sRGB"


def look_at_camera(name, pos, target, fov_deg, aspect):
    cam_data = bpy.data.cameras.get(name) or bpy.data.cameras.new(name)
    cam_data.sensor_fit = "VERTICAL"
    cam_data.angle_y = math.radians(fov_deg)
    cam_data.clip_start = 0.05
    cam_data.clip_end = 200.0
    ob = bpy.data.objects.get(name) or bpy.data.objects.new(name, cam_data)
    if ob.name not in bpy.context.scene.collection.objects:
        bpy.context.scene.collection.objects.link(ob)
    p = Vector(C.layout_to_blender(pos))
    t = Vector(C.layout_to_blender(target))
    ob.location = p
    ob.rotation_mode = "QUATERNION"
    ob.rotation_quaternion = (t - p).to_track_quat("-Z", "Y")
    return ob


def load_cameras():
    if os.path.isfile(C.CAMERAS_JSON):
        cj = C.load_json(C.CAMERAS_JSON)
        return cj["fov"], [(v["id"], v["position"], v["target"]) for v in cj["views"]]
    L = C.load_layout()
    return L["cameras"]["fov"], [(v["id"], v["pos"], v["target"]) for v in L["cameras"]["views"]]


def main():
    args = C.script_args()
    res = tuple(int(v) for v in C.arg_value(args, "--res", "1600x900").lower().split("x"))
    samples = int(C.arg_value(args, "--samples", "128"))
    time_limit = float(C.arg_value(args, "--time-limit", "70"))
    exposure = float(C.arg_value(args, "--exposure", "-0.3"))
    sky = C.arg_value(args, "--sky")
    sky = float(sky) if sky is not None else None
    only = C.arg_value(args, "--views", "")
    out_dir = C.arg_value(args, "--out-dir", os.path.join(C.ROOT, "qa", "renders", "stage2"))
    os.makedirs(out_dir, exist_ok=True)

    scene = bpy.context.scene
    device = enable_gpu(scene, "--cpu" in args)
    print("render device:", device)
    setup_render(scene, res, samples, time_limit, exposure)
    lighting.apply(scene)
    if sky is not None:
        lighting.setup_world(scene, sky)
    fov, views = load_cameras()
    report = []
    for vid, pos, tgt in views:
        if only and vid not in only.split(","):
            continue
        cam = look_at_camera(f"QA_{vid}", pos, tgt, fov, res[0] / res[1])
        scene.camera = cam
        scene.render.filepath = os.path.join(out_dir, f"{vid}.png")
        t0 = time.time()
        bpy.ops.render.render(write_still=True)
        dt = round(time.time() - t0, 1)
        print(f"RENDERED {vid} in {dt}s -> {scene.render.filepath}")
        report.append({"view": vid, "seconds": dt, "file": scene.render.filepath})
    # merge with the report of earlier per-view processes (run.mjs renders one view per Blender process)
    rp = os.path.join(out_dir, "render_report.json")
    prev = []
    if os.path.isfile(rp):
        try:
            prev = [v for v in C.load_json(rp).get("views", []) if v["view"] not in {r["view"] for r in report}]
        except (ValueError, KeyError):
            prev = []
    order = [v[0] for v in views]
    merged = sorted(prev + report, key=lambda v: order.index(v["view"]) if v["view"] in order else 99)
    with open(rp, "w", encoding="utf-8") as f:
        json.dump({"device": device, "samples": samples, "resolution": res, "exposure": exposure, "views": merged,
                   "blender": bpy.app.version_string}, f, indent=1)

if __name__ == "__main__":
    main()
