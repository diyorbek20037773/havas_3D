"""Stage 2 / step 1: build the whole store from content/layout/store_layout.json (no manual modelling).

    "$BLENDER_BIN" -b --factory-startup --python-exit-code 1 -P content/blender/build_store.py -- \
        [--layout content/layout/store_layout.json] [--out content/build/store_base.blend]

Geometry comes from store_model.py (pure Python). Here every part becomes real bevelled mesh data,
merged into one object per (collection, zone, material) so the bake and export steps can rely on:
  collections STATIC_ARCH / STATIC_FIXTURES / STATIC_PROPS (lightmapped), EMISSIVE, GLASS (not
  lightmapped), DYNAMIC (products, later), HELPERS (empties: SPAWN, CAM_*, SHELF_*);
  object names "<PREFIX>__<zone>__<material>", material names "M_<key>", UV0 "UVMap" = world-space
  metres (materials scale it by real texture size). UV2 ("Lightmap") is created by bake_lightmaps.py.
Custom properties: havas_bake, havas_lm_density, havas_zone, havas_material (objects),
havas_material (materials), havas_shelf etc. (helpers). glTF export keeps them as extras.
"""
from __future__ import annotations

import json
import os
import sys
import time

import bmesh
import bpy
from mathutils import Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402
import store_model as SM  # noqa: E402

CNV = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # layout -> blender
CNV_INV = CNV.inverted()
CONE_TO_LOCAL = Matrix(SM.RX(-90))  # blender cone (along Z) -> layout-local cylinder (along Y)


def mat4(m):
    return Matrix(m)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.scale_length = 1.0
    sc.render.engine = "CYCLES"
    return sc


def get_material(key, cache):
    if key not in cache:
        m = bpy.data.materials.get("M_" + key) or bpy.data.materials.new("M_" + key)
        m["havas_material"] = key
        cache[key] = m
    return cache[key]


def add_box(bm, part):
    sx, sy, sz = part["size"]
    M = CNV @ mat4(part["m"]) @ Matrix.Diagonal((sx, sy, sz, 1.0))
    verts = bmesh.ops.create_cube(bm, size=1.0, matrix=M)["verts"]
    if part["bevel"] > 0 and part["seg"] > 0:
        edges = list({e for v in verts for e in v.link_edges})
        bmesh.ops.bevel(bm, geom=edges + list(verts), offset=part["bevel"], offset_type="OFFSET", segments=part["seg"],
                        profile=0.5, affect="EDGES", clamp_overlap=True, loop_slide=True)


def add_cyl(bm, part):
    M = CNV @ mat4(part["m"]) @ CONE_TO_LOCAL
    seg = max(3, int(part["seg"]))
    verts = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=part["radius"], radius2=part["radius"],
                                  depth=part["length"], matrix=M)["verts"]
    faces = list({f for v in verts for f in v.link_faces})
    for f in faces:
        f.smooth = len(f.verts) == 4 and seg > 4
    for e in {e for f in faces for e in f.edges}:
        fl = e.link_faces
        if len(fl) == 2 and fl[0].smooth != fl[1].smooth:
            e.smooth = False


_font = None


def get_font():
    global _font
    if _font is None:
        path = os.path.join(C.CONTENT, "fonts", "PT_Sans-Web-Bold.ttf")
        if os.path.isfile(path):
            _font = bpy.data.fonts.load(path, check_existing=True)
        else:
            print("WARN: content/fonts/PT_Sans-Web-Bold.ttf missing (run fetch_textures.mjs); using Blender's built-in font")
            _font = False
    return _font or None


def text_resolution(h: float) -> int:
    """Curve segments per glyph span: fine print (price boxes, banner small text) does not need smooth
    curves at its on-screen size; big lettering keeps them (store_model.part_tris mirrors this)."""
    return 1 if h < 0.04 else 2 if h < 0.1 else 3 if h < 0.2 else 4


def add_text(bm, part):
    cu = bpy.data.curves.new("tmp_text", type="FONT")
    cu.body = part["text"]
    font = get_font()
    if font:
        cu.font = font
    cu.size = part["height"]
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    cu.extrude = part["extrude"] / 2
    cu.resolution_u = text_resolution(part["height"])
    ob = bpy.data.objects.new("tmp_text", cu)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    M = CNV @ mat4(part["m"]) @ Matrix.Translation((0, 0, part["extrude"] / 2))
    new_verts = [bm.verts.new(M @ v.co) for v in me.vertices]
    bm.verts.ensure_lookup_table()
    for p in me.polygons:
        try:
            bm.faces.new([new_verts[i] for i in p.vertices])
        except ValueError:
            pass
    bpy.data.objects.remove(ob)
    bpy.data.curves.remove(cu)
    bpy.data.meshes.remove(me)


def world_uvs(bm, layout):
    """UV0 = world-space metres, projected along the face's dominant axis (no mirroring)."""
    hx, hz = layout["hall"]["width"] / 2, layout["hall"]["depth"] / 2
    bm.normal_update()
    uv = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        n = f.normal
        nl = (n.x, n.z, -n.y)  # blender -> layout
        ax = max(range(3), key=lambda i: abs(nl[i]))
        for loop in f.loops:
            co = loop.vert.co
            x, y, z = co.x + hx, co.z, -co.y + hz
            if ax == 1:
                u, v = x, (-z if nl[1] > 0 else z)
            elif ax == 0:
                u, v = (-z if nl[0] > 0 else z), y
            else:
                u, v = (x if nl[2] > 0 else -x), y
            loop[uv].uv = (u, v)


def build_objects(model, layout):
    cols = {}
    for name, info in C.COLLECTIONS.items():
        col = bpy.data.collections.new(name)
        col["havas_bake"] = info["bake"]
        col["havas_lm_density"] = info["lm_density"]
        bpy.context.scene.collection.children.link(col)
        cols[name] = col
    chunks = {}
    for p in model.parts:
        chunks.setdefault((p["col"], p["zone"], p["mat"]), []).append(p)
    mats = {}
    tri_total = 0
    for (colname, zone, matkey), parts in sorted(chunks.items()):
        bm = bmesh.new()
        for p in parts:
            {"box": add_box, "cyl": add_cyl, "text": add_text}[p["kind"]](bm, p)
        world_uvs(bm, layout)
        name = C.object_name(colname, zone, matkey)
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        me.materials.append(get_material(matkey, mats))
        ob = bpy.data.objects.new(name, me)
        cols[colname].objects.link(ob)
        info = C.COLLECTIONS[colname]
        ob["havas_bake"] = info["bake"]
        ob["havas_lm_density"] = info["lm_density"]
        ob["havas_zone"] = zone
        ob["havas_material"] = matkey
        me.calc_loop_triangles()
        tri_total += len(me.loop_triangles)
    for h in model.helpers:
        ob = bpy.data.objects.new(h["name"], None)
        ob.empty_display_type = "ARROWS"
        ob.empty_display_size = 0.15
        ob.matrix_world = CNV @ mat4(h["m"]) @ CNV_INV
        for k, v in h["props"].items():
            ob[k] = v
        cols[C.COL_HELP].objects.link(ob)
    return {"objects": len(chunks), "materials": len(mats), "triangles": tri_total, "helpers": len(model.helpers)}


def main():
    args = C.script_args()
    layout_path = C.arg_value(args, "--layout", C.LAYOUT_PATH)
    out = C.arg_value(args, "--out", os.path.join(C.BUILD, "store_base.blend"))
    t0 = time.time()
    layout = C.load_layout(layout_path)
    model = SM.build(layout)
    errors, warnings = SM.validate(model)
    for w in warnings:
        print("WARN ", w)
    if errors:
        for e in errors:
            print("ERROR", e)
        raise SystemExit("layout validation failed")
    reset_scene()
    st = build_objects(model, layout)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(os.path.join(C.BUILD, "shelves.json"), "w", encoding="utf-8") as f:
        json.dump({"generatedFrom": os.path.relpath(layout_path, C.ROOT).replace("\\", "/"), "shelves": model.shelves}, f, ensure_ascii=False, indent=1)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(out), compress=True)
    st["seconds"] = round(time.time() - t0, 1)
    print("BUILD_STATS " + json.dumps(st))
    print("saved", out)


if __name__ == "__main__":
    main()
