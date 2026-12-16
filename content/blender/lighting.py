"""Stage 3 / step 1: physically based store lighting (shared by render_test.py and bake_lightmaps.py).

    import lighting; lighting.apply(scene, layout)        # from another Blender script
    "$BLENDER_BIN" -b content/build/store.blend --factory-startup -P content/blender/lighting.py -- [--out x.blend]

Light sources (all derived from store_layout.json through store_model.py, so they follow the layout):
  * Suspended linear LED lines (ceiling.lightLines): one rectangular area light per line under the
    diffuser (direct, `lumensPerMetre`, 5000-6500 K) plus a weak uplight on top of the housing
    (direct/indirect pendant, UPLIGHT_SHARE) that washes the ceiling, as real suspended lines do.
  * Vestibule downlights and every chiller LED strip (canopy, under-shelf, door posts): area lights
    of the strip's size, emitting away from the strip's mounting side.
  * Daylight: physical sky through the storefront. Glass objects get visible_shadow = False, so the
    glazing does not block shadow rays (Cycles has no caustics here); camera/transmission rays still
    see the glass.
The emissive meshes (EMISSIVE collection) only show the luminous surface to the camera and to
reflections (visible_diffuse/shadow off): they never light the scene twice or add noise.
Units: lumen -> Blender watt via LM_PER_W; the camera exposure in render_test.py is calibrated to it
(~1000 lux on the sales floor gives a mid-grey floor at exposure 0, like a real photo).
"""
from __future__ import annotations

import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402
import store_model as SM  # noqa: E402

LM_PER_W = 683.0 / 2.0  # white LED: luminous efficacy of radiation ~ 300-340 lm/W (radiometric)
UPLIGHT_SHARE = 0.22  # direct/indirect pendants: share of the flux sent up to the ceiling
CHILLER_LM_PER_M = 900.0  # under-shelf / canopy LED strips
DOOR_POST_LM_PER_M = 700.0  # vertical LED in the door-cabinet mullions (per side)
VESTIBULE_LM = 3200.0  # 600x600 LED panel
SKY_STRENGTH = 0.06  # physical sky is in absolute units; this keeps outdoors ~5-10x the indoor level
SUN_ELEVATION = 38.0
SUN_ROTATION = 200.0  # degrees; the sun is behind/side of the building: skylight + a little sun on the pavement

CNV = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
COL_LIGHTS = "LIGHTS"


def _collection():
    col = bpy.data.collections.get(COL_LIGHTS)
    if col is None:
        col = bpy.data.collections.new(COL_LIGHTS)
        bpy.context.scene.collection.children.link(col)
    for ob in list(col.objects):
        data = ob.data
        bpy.data.objects.remove(ob)
        if data is not None and data.users == 0:
            bpy.data.lights.remove(data)
    return col


def _area(col, name, M_layout, sx, sy, watts, kelvin, spread=180.0):
    """Area light; M_layout maps light-local axes (x, y, +z = emission normal reversed) in layout space."""
    ld = bpy.data.lights.new(name, "AREA")
    ld.shape = "RECTANGLE"
    ld.size = max(0.005, sx)
    ld.size_y = max(0.005, sy)
    ld.energy = watts
    ld.use_temperature = True
    ld.temperature = kelvin
    ld.color = (1.0, 1.0, 1.0)
    ld.spread = math.radians(spread)
    ld.use_shadow = True
    ob = bpy.data.objects.new(name, ld)
    ob.matrix_world = CNV @ M_layout
    ob.visible_camera = False
    ob.visible_glossy = False  # the emissive mesh shows in reflections instead
    col.objects.link(ob)
    return ob


def _frame(m, center, xaxis, yaxis, zaxis):
    """4x4 (layout) for a light at part-local `center`, with light-local axes given in part-local coords."""
    P = Matrix(m)
    R = Matrix.Identity(4)
    for i in range(3):
        R[i][0], R[i][1], R[i][2] = xaxis[i], yaxis[i], zaxis[i]
        R[i][3] = center[i]
    return P @ R


def _emit_dir(part):
    """Light-local frame for an emissive strip: (center, x, y, z) in part-local coords; the light emits along -z."""
    sx, sy, sz = part["size"]
    thin = min(range(3), key=lambda i: (sx, sy, sz)[i])
    if thin == 1:  # horizontal strip/panel: emits down
        return (0, -sy / 2 - 0.002, 0), (1, 0, 0), (0, 0, -1), (0, 1, 0), sx, sz
    # vertical post (door cabinet mullion): emits into the cabinet (wall frame -z) from both flanks
    return (0, 0, -sz / 2 - 0.002), (1, 0, 0), (0, 1, 0), (0, 0, 1), sx, sy


def apply(scene, layout=None, model=None):
    layout = layout or C.load_layout()
    model = model or SM.build(layout)
    col = _collection()
    ll = layout["ceiling"]["lightLines"]
    cct = float(ll["cct"])
    lm_m = float(ll.get("lumensPerMetre", 4000))
    _, prof_h = ll["profile"]
    stats = {"lines": 0, "strips": 0, "panels": 0, "lumens": 0.0}
    for k, p in enumerate(model.parts):
        if p["kind"] != "box":
            continue
        sx, sy, sz = p["size"]
        if p["mat"] == "led_diffuser":
            area = sx * sz
            if max(sx, sz) / max(1e-6, min(sx, sz)) > 4:  # suspended line
                length = max(sx, sz)
                lm = lm_m * length
                down = lm * (1 - UPLIGHT_SHARE)
                _area(col, f"L_line{k}", _frame(p["m"], (0, -sy / 2 - 0.002, 0), (1, 0, 0), (0, 0, -1), (0, 1, 0)), sx, sz,
                      down / LM_PER_W, cct, spread=150.0)
                # uplight from the top of the housing (housing is prof_h tall above the diffuser)
                _area(col, f"L_up{k}", _frame(p["m"], (0, prof_h + 0.004, 0), (1, 0, 0), (0, 0, 1), (0, -1, 0)), sx, sz,
                      lm * UPLIGHT_SHARE / LM_PER_W, cct, spread=170.0)
                stats["lines"] += 1
            else:  # 600x600 panel
                lm = VESTIBULE_LM * area / 0.31
                _area(col, f"L_panel{k}", _frame(p["m"], (0, -sy / 2 - 0.002, 0), (1, 0, 0), (0, 0, -1), (0, 1, 0)), sx, sz,
                      lm / LM_PER_W, 4000.0)
                stats["panels"] += 1
            stats["lumens"] += lm
        elif p["mat"] == "chiller_led":
            c, xa, ya, za, w, h = _emit_dir(p)
            length = max(w, h)
            if za == (0, 1, 0):
                lm = CHILLER_LM_PER_M * length
                _area(col, f"L_strip{k}", _frame(p["m"], c, xa, ya, za), w, h, lm / LM_PER_W, 6000.0, spread=160.0)
            else:
                lm = DOOR_POST_LM_PER_M * length
                _area(col, f"L_post{k}", _frame(p["m"], c, xa, ya, za), w, h, lm / LM_PER_W, 6000.0, spread=170.0)
            stats["strips"] += 1
            stats["lumens"] += lm
    for k, sp in enumerate(model.spots):
        _spot(col, f"L_spot{k}", sp)
        stats["spots"] = stats.get("spots", 0) + 1
        stats["lumens"] += sp["lumens"]
    _emissive_visibility()
    _glass_visibility()
    setup_world(scene)
    stats["lumens"] = round(stats["lumens"])
    print("LIGHTING", stats)
    return stats


def _spot(col, name, sp):
    """Track spotlight. Blender spot energy is specified as if radiating over the full sphere (the cone only
    masks it), so the beam flux in lumens is scaled by 4*pi / cone solid angle."""
    beam = math.radians(sp["angle"])
    omega = 2 * math.pi * (1 - math.cos(beam / 2))
    ld = bpy.data.lights.new(name, "SPOT")
    ld.energy = sp["lumens"] / LM_PER_W * (4 * math.pi / omega) * 0.8
    ld.use_temperature = True
    ld.temperature = float(sp["cct"])
    ld.spot_size = beam * 1.35  # field angle (beam angle = 50 % intensity)
    ld.spot_blend = 0.55
    ld.shadow_soft_size = 0.03
    ob = bpy.data.objects.new(name, ld)
    pos = Vector(C.layout_to_blender(sp["pos"]))
    d = Vector(C.layout_to_blender(sp["dir"]))
    ob.location = pos
    ob.rotation_mode = "QUATERNION"
    ob.rotation_quaternion = d.to_track_quat("-Z", "Y")
    ob.visible_camera = False
    ob.visible_glossy = False
    col.objects.link(ob)
    return ob


def _emissive_visibility():
    """Luminous surfaces: seen by the camera and in reflections, never used as light sources."""
    for ob in bpy.data.objects:
        if ob.type == "MESH" and ob.get("havas_material") in ("led_diffuser", "chiller_led", "led_spot"):
            ob.visible_diffuse = False
            ob.visible_shadow = False
            ob.visible_volume_scatter = False


def _glass_visibility():
    for ob in bpy.data.objects:
        if ob.type == "MESH" and ob.get("havas_material") in ("glass", "acrylic"):
            ob.visible_shadow = False


def setup_world(scene, strength=SKY_STRENGTH):
    world = bpy.data.worlds.get("HavasSky") or bpy.data.worlds.new("HavasSky")
    scene.world = world
    nt = world.node_tree
    if nt is None:
        world.use_nodes = True
        nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = strength
    sky = nt.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "MULTIPLE_SCATTERING"
    sky.sun_disc = True
    sky.sun_elevation = math.radians(SUN_ELEVATION)
    sky.sun_rotation = math.radians(SUN_ROTATION)
    sky.altitude = 400.0
    sky.air_density = 1.0
    sky.aerosol_density = 1.6
    nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    return world


def main():
    args = C.script_args()
    apply(bpy.context.scene)
    out = C.arg_value(args, "--out")
    if out:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(out), compress=True)
        print("saved", out)


if __name__ == "__main__":
    main()
