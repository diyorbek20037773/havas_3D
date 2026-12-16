"""Produce scans -> low-poly instance meshes + one produce atlas (CLAUDE.md §2 rules 1, 7; §8).

Run headless:  "$BLENDER_BIN" -b -P content/blender/produce_scans.py -- [--out apps/web/public/assets/produce] [--cpu]

Sources are CC0 Poly Haven photoscans (content/textures/scans/, fetched by fetch_textures.mjs, listed in
LICENSES.md). For every produce type:
  1. import the scan glTF (one piece), centre it on X/Z with its bottom at 0, lay it the way the catalog
     size expects (potato: long axis along X);
  2. decimate a copy to ~TRIS[0] triangles, smart-UV it, and bake from the scan (selected -> active,
     Cycles): base colour, roughness and the tangent-space normal (scan geometry + its normal map);
  3. LOD1/LOD2 = further decimated copies of LOD0 (same UVs).
Types without a scan of their own reuse the nearest scan's shape and skin with a recoloured albedo
(orange / mandarin from the lime: same pore structure; potato from the sweet potato).

Output (runtime: apps/web/src/products/produceScans.ts):
  produce_scans.bin   per type and LOD (4-byte aligned blocks): int16 position xyz quantised over the LOD's
                      box (three.js axes), int8 normal xyz, uint16 uv (atlas space, v down / flipY = false),
                      uint16 indices
  produce_scans.json  offsets/counts per type and LOD, atlas layout
  produce_albedo.webp     sRGB base colour atlas (COLS x ROWS tiles of TILE px)
  produce_nr.webp         linear: R,G = tangent normal x,y (OpenGL, +Y), B = roughness
  produce_*_preview.webp  quarter resolution (128 px tiles), loaded before ready; the full atlas streams in after
"""
from __future__ import annotations

import glob
import json
import math
import os
import struct
import sys
import time

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402

SCANS_DIR = os.path.join(C.TEXTURES, "scans")
# type -> (scan folder, sRGB recolour | (recolour, detail 0..1) | None, rotation (deg about Blender Y, or (axis, deg)),
#          roughness scale, LOD0 tris)
# Types without a scan of their own borrow the nearest scan's shape and skin structure: tomato from the
# apple (stem cavity, smooth skin, glossier), radish / beet / garlic from the onion (round bulb, root tuft,
# tapered top).
TYPES = {
    "apple": ("apple", None, 0, 1.0, 320),
    "pear": ("pear", None, 0, 1.0, 460),
    "pomegranate": ("pomegranate", None, 0, 1.0, 320),
    "lemon": ("lemon", "#d6b633", 0, 1.0, 320),
    "orange": ("lime", "#de7a26", 0, 1.0, 320),
    "mandarin": ("lime", "#e66c1c", 0, 1.0, 320),
    "onion": ("onion", None, 0, 1.0, 320),
    "potato": ("sweet_potato", "#b48d5c", 90, 1.0, 320),
    # smooth, glossy: the apple's lenticels and russet streaks mostly flattened away
    "tomato": ("apple", ("#c3301c", 0.35), 0, 0.5, 320),
    # neck down: the onion neck reads as the radish tap root, the root plate as the leaf-stem scar
    "radish": ("onion", "#b2263e", ("X", 180), 0.8, 320),
    "beet": ("onion", "#5c1d2c", 0, 1.1, 320),
    "garlic": ("onion", "#e2dccd", 0, 1.0, 320),
    # a whole hand (5 fingers, crown); its length turned along X like the catalog footprint
    "banana": ("banana", None, ("Z", 90), 1.0, 760),
}
TRIS = (320, 100, 34)
# far-LOD triangle factor: the onion family's neck survives a hard collapse as a spike (bulb -> cone)
FAR_K = {"onion": 1.7, "radish": 1.7, "beet": 1.7, "garlic": 1.7}
TILE = 512
COLS, ROWS = 4, 4
MARGIN = 8


def log(*a):
    print("[scans]", *a, flush=True)


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_scan(folder: str):
    path = glob.glob(os.path.join(SCANS_DIR, folder, "*.gltf"))
    if not path:
        raise SystemExit(f"scan {folder} missing: run node content/textures/fetch_textures.mjs")
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path[0])
    meshes = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
    # several pieces in one scan (the pears: whole fruits, halves, stems): keep the bulkiest one
    def volume(o):
        d = o.dimensions
        return d.x * d.y * d.z

    hi = max(meshes, key=volume)
    for o in meshes:
        if o is not hi:
            bpy.data.objects.remove(o)
    mw = hi.matrix_world.copy()
    hi.parent = None
    hi.matrix_world = mw
    bpy.context.view_layer.objects.active = hi
    for o in bpy.context.selected_objects:
        o.select_set(False)
    hi.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return hi


def normalise(ob, rot):
    """rot: degrees about Blender Y, or (axis, degrees)."""
    axis, deg = rot if isinstance(rot, tuple) else ("Y", rot)
    if deg:
        ob.data.transform(Matrix.Rotation(math.radians(deg), 4, axis))
    pts = np.array([v.co[:] for v in ob.data.vertices])
    mn, mx = pts.min(0), pts.max(0)
    c = (mn + mx) / 2
    ob.data.transform(Matrix.Translation(Vector((-c[0], -c[1], -mn[2]))))
    ob.data.update()
    return mx - mn


def tri_count(ob) -> int:
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def decimated(src, target: int, name: str, keep_uv: bool = False):
    ob = src.copy()
    ob.data = src.data.copy()
    ob.name = name
    bpy.context.scene.collection.objects.link(ob)
    if not keep_uv:
        # the scan's UV seams (and the vertices split along them) would pin the collapse: the triangle
        # budget then goes into seams and the silhouette turns faceted. LOD0 is re-unwrapped anyway.
        me = ob.data
        while me.uv_layers:
            me.uv_layers.remove(me.uv_layers[0])
        import bmesh
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bm.to_mesh(me)
        bm.free()
    m = ob.modifiers.new("dec", "DECIMATE")
    m.decimate_type = "COLLAPSE"
    m.ratio = min(1.0, target / max(1, tri_count(src)))
    m.use_collapse_triangulate = True
    with bpy.context.temp_override(object=ob, active_object=ob):
        bpy.ops.object.modifier_apply(modifier=m.name)
    smooth(ob)
    return ob


def smooth(ob):
    """Plain smooth vertex normals: the glTF import brings custom split normals and sharp edges, which
    survive decimation as faceting; the normal bake and the exported normals must both be smooth."""
    me = ob.data
    if me.has_custom_normals:
        with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob], selected_editable_objects=[ob]):
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
    for name in ("sharp_edge", "sharp_face"):
        a = me.attributes.get(name)
        if a is not None:
            me.attributes.remove(a)
    for p in me.polygons:
        p.use_smooth = True
    me.update()


def smart_uv(ob):
    for o in bpy.context.selected_objects:
        o.select_set(False)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    while len(ob.data.uv_layers) > 1:
        ob.data.uv_layers.remove(ob.data.uv_layers[-1])
    if not ob.data.uv_layers:
        ob.data.uv_layers.new(name="UVMap")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    # few, large islands (fewer seams for the derivative-based tangent frame at runtime)
    bpy.ops.uv.smart_project(angle_limit=math.radians(89), island_margin=0.02, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake_maps(hi, lo, size: float) -> dict:
    """Bake base colour / roughness / normal from the scan onto lo's UVs; returns float arrays (TILE, TILE, 4)."""
    imgs = {}
    mat = bpy.data.materials.new("bake_target")
    mat.use_nodes = True
    nt = mat.node_tree
    node = nt.nodes.new("ShaderNodeTexImage")
    nt.nodes.active = node
    lo.data.materials.clear()
    lo.data.materials.append(mat)
    for o in bpy.context.selected_objects:
        o.select_set(False)
    hi.select_set(True)
    lo.select_set(True)
    bpy.context.view_layer.objects.active = lo
    bk = bpy.context.scene.render.bake
    bk.use_selected_to_active = True
    bk.cage_extrusion = float(size) * 0.04
    bk.max_ray_distance = float(size) * 0.12
    bk.margin = MARGIN
    bk.margin_type = "EXTEND"
    for kind, btype, cs in (("albedo", "DIFFUSE", "sRGB"), ("rough", "ROUGHNESS", "Non-Color"), ("normal", "NORMAL", "Non-Color")):
        img = bpy.data.images.new(f"{lo.name}_{kind}", TILE, TILE, alpha=False, float_buffer=False)
        img.colorspace_settings.name = cs
        node.image = img
        kw = {"type": btype, "use_selected_to_active": True, "cage_extrusion": bk.cage_extrusion,
              "max_ray_distance": bk.max_ray_distance, "margin": MARGIN}
        if btype == "DIFFUSE":
            kw["pass_filter"] = {"COLOR"}
        if btype == "NORMAL":
            kw.update(normal_space="TANGENT", normal_r="POS_X", normal_g="POS_Y", normal_b="POS_Z")
        bpy.ops.object.bake(**kw)
        a = np.empty(TILE * TILE * 4, dtype=np.float32)
        img.pixels.foreach_get(a)
        imgs[kind] = a.reshape(TILE, TILE, 4)  # rows bottom-up (Blender)
    return imgs


def srgb_to_lin(x):
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)


def recolour(albedo_srgb: np.ndarray, hexcol: str, detail: float = 1.0) -> np.ndarray:
    """Keep the scan's skin structure (pores, blemishes, shading of the albedo), swap its colour.
    detail < 1 flattens the borrowed structure (a tomato is smoother than the apple it is cut from)."""
    lin = srgb_to_lin(albedo_srgb[..., :3])
    lum = lin @ np.array([0.2126, 0.7152, 0.0722])
    ratio = lum / max(1e-4, float(np.median(lum)))
    ratio = 1 + (ratio - 1) * detail
    target = srgb_to_lin(np.array(C.hex_to_srgb(hexcol)))
    # a little of the source chroma survives as natural colour variation
    src_chroma = lin / np.maximum(lum[..., None], 1e-4)
    out = target[None, None, :] * ratio[..., None] * (0.9 + 0.1 * np.clip(src_chroma, 0.5, 1.5))
    res = albedo_srgb.copy()
    res[..., :3] = lin_to_srgb(out)
    return res


def mesh_arrays(ob, tile: int):
    """Loop-split vertices (position, normal, uv) in three.js axes; uv mapped into the atlas tile."""
    me = ob.data
    me.calc_loop_triangles()
    uvl = me.uv_layers.active.data
    cn = me.corner_normals
    col, row = tile % COLS, tile // COLS
    verts = {}
    pos, nor, uv, idx = [], [], [], []
    for lt in me.loop_triangles:
        for li in lt.loops:
            vi = me.loops[li].vertex_index
            u, v = uvl[li].uv
            n = cn[li].vector
            key = (vi, round(u, 5), round(v, 5), round(n.x, 3), round(n.y, 3), round(n.z, 3))
            k = verts.get(key)
            if k is None:
                k = len(verts)
                verts[key] = k
                p = me.vertices[vi].co
                pos += [p.x, p.z, -p.y]
                nor += [n.x, n.z, -n.y]
                # atlas space; v down (row 0 of the image file at v = 0, texture.flipY = false)
                uv += [(col + u) / COLS, 1 - (row + v) / ROWS]
            idx.append(k)
    return np.array(pos, np.float32), np.array(nor, np.float32), np.array(uv, np.float32), np.array(idx, np.uint16)


def save_webp(arr_bottom_up: np.ndarray, path: str, quality: int):
    h, w = arr_bottom_up.shape[:2]
    img = bpy.data.images.new(os.path.basename(path), w, h, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "Non-Color"  # raw bytes, no view transform
    a = np.concatenate([arr_bottom_up[..., :3], np.ones((h, w, 1), np.float32)], axis=2)
    img.pixels.foreach_set(a.astype(np.float32).ravel())
    img.filepath_raw = path
    img.file_format = "WEBP"
    img.save(quality=quality)
    bpy.data.images.remove(img)


def fill_empty(tile: np.ndarray, valid: np.ndarray) -> np.ndarray:
    """Pull-push fill of the texels outside the UV islands with the average of their neighbourhood, so
    mipmaps and bilinear filtering never blend the islands with black (dark seams on every piece)."""
    levels = [(tile * valid[..., None], valid.astype(np.float32))]
    while levels[-1][1].shape[0] > 1:
        c, w = levels[-1]
        h2, w2 = c.shape[0] // 2, c.shape[1] // 2
        c2 = c.reshape(h2, 2, w2, 2, -1).sum(axis=(1, 3))
        ww = w.reshape(h2, 2, w2, 2).sum(axis=(1, 3))
        levels.append((c2, ww))
    # push: from the coarsest level down, empty texels take the coarser average
    avg = levels[-1][0] / np.maximum(levels[-1][1][..., None], 1e-6)
    for c, w in reversed(levels[:-1]):
        up = np.repeat(np.repeat(avg, 2, axis=0), 2, axis=1)
        mean = c / np.maximum(w[..., None], 1e-6)
        avg = np.where((w > 0)[..., None], mean, up)
    return np.where(valid[..., None], tile, avg)


def half(a: np.ndarray) -> np.ndarray:
    h, w = a.shape[:2]
    return a.reshape(h // 2, 2, w // 2, 2, a.shape[2]).mean(axis=(1, 3))


def main():
    args = C.script_args()
    out = C.arg_value(args, "--out", os.path.join(C.ROOT, "apps", "web", "public", "assets", "produce"))
    os.makedirs(out, exist_ok=True)
    t0 = time.time()
    W, H = COLS * TILE, ROWS * TILE
    albedo = np.zeros((H, W, 4), np.float32)
    nr = np.zeros((H, W, 4), np.float32)
    blob = bytearray()
    meta = {"generatedBy": "content/blender/produce_scans.py", "tile": TILE, "cols": COLS, "rows": ROWS,
            "albedo": "produce_albedo.webp", "nr": "produce_nr.webp",
            "albedoHalf": "produce_albedo_preview.webp", "nrHalf": "produce_nr_preview.webp", "types": {}}
    device = None
    for ti, (name, (folder, recol, rot, rough_k, tris0)) in enumerate(TYPES.items()):
        clear()
        sc = bpy.context.scene
        sc.render.engine = "CYCLES"
        dev = C.select_cycles_device(sc, "--cpu" in args)
        device = C.device_label(dev)
        sc.cycles.samples = 16
        sc.cycles.use_denoising = False
        hi = import_scan(folder)
        dims = normalise(hi, rot)
        lo0 = decimated(hi, tris0, f"{name}_lod0")
        smart_uv(lo0)
        maps = bake_maps(hi, lo0, float(max(dims)))
        valid = maps["albedo"][..., :3].sum(axis=2) > 0.004  # unbaked texels stay black
        a = maps["albedo"]
        detail = 1.0
        if isinstance(recol, tuple):
            recol, detail = recol
        if recol:
            a = recolour(a, recol, detail)
        a = fill_empty(a, valid)
        n = fill_empty(maps["normal"], valid)
        if detail < 1:  # flatten the borrowed micro relief as well (tangent xy around 0.5)
            n[..., :2] = 0.5 + (n[..., :2] - 0.5) * detail
        r = np.clip(fill_empty(maps["rough"], valid) * rough_k, 0, 1)
        log(name, f"uv coverage {valid.mean():.2f}")
        col, row = ti % COLS, ti // COLS
        ys, xs = slice(row * TILE, (row + 1) * TILE), slice(col * TILE, (col + 1) * TILE)
        albedo[ys, xs, :3] = a[..., :3]
        nr[ys, xs, 0] = n[..., 0]
        nr[ys, xs, 1] = n[..., 1]
        nr[ys, xs, 2] = r[..., 0]
        k = tris0 / TRIS[0]
        fk = FAR_K.get(name, 1.0)
        lods = [lo0, decimated(lo0, round(TRIS[1] * k * fk), f"{name}_lod1", keep_uv=True),
                decimated(lo0, round(TRIS[2] * k * fk), f"{name}_lod2", keep_uv=True)]
        info = {"scan": folder, "recolour": recol, "sizeM": [round(float(dims[0]), 4), round(float(dims[2]), 4), round(float(dims[1]), 4)], "lods": []}
        for lo in lods:
            p, nn, uv, ix = mesh_arrays(lo, ti)
            entry = {"verts": int(len(p) // 3), "tris": int(len(ix) // 3)}
            # quantised: position int16 over the piece's box, normal int8, uv uint16 (runtime decodes)
            p3 = p.reshape(-1, 3)
            lo_, hi_ = p3.min(0), p3.max(0)
            entry["box"] = [[round(float(v), 6) for v in lo_], [round(float(v), 6) for v in hi_]]
            qp = np.round((p3 - lo_) / np.maximum(hi_ - lo_, 1e-9) * 65535 - 32768).astype(np.int16)
            qn = np.round(np.clip(nn, -1, 1) * 127).astype(np.int8)
            qu = np.round(np.clip(uv, 0, 1) * 65535).astype(np.uint16)
            for key, arr in (("pos", qp), ("nor", qn), ("uv", qu), ("idx", ix)):
                while len(blob) % 4:
                    blob += b"\0"
                entry[key] = len(blob)
                blob += arr.tobytes()
            info["lods"].append(entry)
        meta["types"][name] = info
        log(name, "from", folder, "tris", [e["tris"] for e in info["lods"]], "size", info["sizeM"])
    # arrays are in Blender pixel order (row 0 = bottom); Blender writes them upright, and the runtime's
    # v = 1 - v_blender (flipY = false) addresses the same texels
    albedo_td = albedo
    nr_td = nr
    save_webp(albedo_td, os.path.join(out, meta["albedo"]), 90)
    save_webp(nr_td, os.path.join(out, meta["nr"]), 92)
    save_webp(half(half(albedo_td)), os.path.join(out, meta["albedoHalf"]), 88)
    save_webp(half(half(nr_td)), os.path.join(out, meta["nrHalf"]), 90)
    with open(os.path.join(out, "produce_scans.bin"), "wb") as f:
        f.write(bytes(blob))
    meta["bin"] = "produce_scans.bin"
    meta["device"] = device
    with open(os.path.join(out, "produce_scans.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=1)
    log(f"done in {time.time() - t0:.1f}s ->", out, f"bin {len(blob)} B")


if __name__ == "__main__":
    main()
