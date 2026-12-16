"""Stage 3 / step 2: UV2 + Cycles lightmap bake, irradiance probes and the store-interior HDR.

    "$BLENDER_BIN" -b content/build/store.blend --factory-startup --python-exit-code 1 \
        -P content/blender/bake_lightmaps.py -- [--size 4096] [--samples 384] [--probe-samples 512]
        [--steps lightmaps,probes,env] [--out content/build/store_lit.blend]

1. lighting.apply() (same rig as the test renders).
2. Objects are joined per (atlas, material): that is the web draw-call unit. Atlases:
     arch = STATIC_ARCH interior (floor, walls, ceiling...), fix = STATIC_FIXTURES + STATIC_PROPS,
     ext  = exterior (pavement, opposite building).
   Not lightmapped (lit at runtime by the store HDR / probes): metals (no diffuse response), text,
   thin T-bars, track parts, emissive and glass. The roof shell is deleted (never visible), wall geometry
   above the ceiling plane and the outward faces of the building are cut away so no atlas space is wasted.
3. UV2 "Lightmap" (index 1 -> glTF TEXCOORD_1 -> three.js uv1): smart project, average island scale,
   pack with a texel margin; per atlas one float image, Cycles DIFFUSE bake (direct + indirect, no colour:
   value = E/pi, see content/RESEARCH.md) on the GPU, island-aware filter (lm_filter.py; OIDN streaked long thin islands), EXR out.
4. Irradiance probes: a regular grid of 6 cm cubes (invisible to all other rays) baked in one pass; each
   face holds the irradiance for that axis direction (ambient cube). Probes inside geometry are refilled
   from their neighbours. -> content/build/lightmaps/probes.json + probes.bin (float16).
5. Store HDR: Cycles equirect panorama from the shopper's eye in the main cross aisle -> env.exr / env.hdr.
"""
from __future__ import annotations

import json
import math
import os
import struct
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C
import lm_filter as LF  # noqa: E402
import lighting  # noqa: E402

OUT = os.path.join(C.BUILD, "lightmaps")
NOT_BAKED = {"alu_frame", "chiller_trim", "brushed_steel", "chrome", "wire_mesh", "galvanized",  # metals: no diffuse
             "sign_text", "banner_yellow_text", "banner_accent", "banner_ink", "tbar", "track_black",
             "led_diffuser", "chiller_led", "led_spot", "screen_glow", "glass", "acrylic", "glass_dark"}
DROP = {"shell"}
ATLAS_SIZE = {"arch": 2048, "fix": 4096, "ext": 1024}
# samples per atlas relative to --samples: the fixture atlas is 4x the pixels of arch and its many small
# islands are smoothed by the denoiser; arch (floor/ceiling/walls, large smooth gradients) gets the full count
SAMPLE_SCALE = {"arch": 1.0, "fix": 1.0, "ext": 0.5}  # fix at 0.5 (16 spp) left denoiser streaks on panels
MARGIN_PX = 6
# Large flat panels lit at grazing angles from the LED lines (hanging signs) stay noisy at the atlas
# sample count. They are re-baked at REFINE_SCALE x the samples (only their texels: cheap) before the atlas
# is filtered (lm_filter.py, island-aware; it replaced OIDN, which streaked long, thin islands).
REFINE = {"fix": ("FIX__sign_panel", "FIX__sign_accent", "FIX__banner_yellow")}
REFINE_SCALE = 16
ENV_POS = (0.3, 1.65, 4.6)  # main cross aisle, eye height
PROBE_STEP = (0.4, 0.4, 0.5)
PROBE_Y = (0.3, 0.7, 1.1, 1.5, 1.9)
PROBE_CELL = 4  # px per probe face in the probe bake image


def log(*a):
    print("[bake]", *a, flush=True)


# ----------------------------------------------------------------------------------------------
# classification + join


def atlas_of(ob):
    mat = ob.get("havas_material")
    if mat in DROP:
        return "drop"
    if mat in NOT_BAKED or not ob.get("havas_bake"):
        return "nb"
    if ob.get("havas_zone") == "exterior":
        return "ext"
    col = ob.users_collection[0].name
    return "arch" if col == C.COL_ARCH else "fix"


def join_groups():
    groups = {}
    for ob in list(bpy.data.objects):
        if ob.type != "MESH" or not ob.get("havas_material"):
            continue
        a = atlas_of(ob)
        if a == "drop":
            bpy.data.objects.remove(ob)
            continue
        groups.setdefault((a, ob["havas_material"], ob.users_collection[0].name if a == "nb" else ""), []).append(ob)
    vl = bpy.context.view_layer
    out = []
    for (a, mat, col), obs in sorted(groups.items()):
        bpy.ops.object.select_all(action="DESELECT")
        for o in obs:
            o.select_set(True)
        vl.objects.active = obs[0]
        if len(obs) > 1:
            bpy.ops.object.join()
        ob = vl.objects.active
        ob.name = f"{a.upper()}__{mat}" + (f"__{col}" if col else "")
        ob.data.name = ob.name
        ob["havas_lightmap"] = a if a != "nb" else ""
        ob["havas_material"] = mat
        out.append(ob)
    bpy.ops.object.select_all(action="DESELECT")
    return out


def cull_arch(ob, layout):
    """Cut wall geometry above the ceiling plane and delete faces that can never be seen from inside."""
    h = layout["hall"]
    H, hx, hz, t = h["height"], h["width"] / 2, h["depth"] / 2, h["wallThickness"]
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, H + 1e-4), plane_no=(0, 0, 1))
    bm.normal_update()
    dead = []
    for f in bm.faces:
        c = f.calc_center_median()
        n = f.normal
        lx, ly, lz = c.x, c.z, -c.y  # layout
        if ly > H + 2e-4:
            dead.append(f)
        elif n.z < -0.9 and ly < -0.001:  # floor slab underside
            dead.append(f)
        elif (abs(lx) > hx + t - 0.01 and abs(n.x) > 0.9 and n.x * lx > 0) or (abs(lz) > hz + t - 0.01 and abs(n.y) > 0.9 and -n.y * lz > 0):
            dead.append(f)  # outer face of the building
        elif (abs(lx) > hx + t + 0.01 or abs(lz) > hz + t + 0.01) and abs(n.z) > 0.9:
            dead.append(f)  # floor/roof overhang outside the walls
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bm.to_mesh(ob.data)
    bm.free()
    return len(dead)


CHUNK_M = 6.0  # longest lightmap island (m): long strips (skirting, LED lines, walls) otherwise cap the density


def chunk_mesh(ob, step=CHUNK_M):
    """Cuts the mesh on a world-aligned grid every `step` metres (both horizontal axes) and splits the cut
    edges, so no connected UV island is longer than ~step. Without it one 80 m skirting strip sets the texel
    density of the whole atlas (fill dropped to 0.1-0.3)."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    mw = ob.matrix_world
    if bm.verts:
        cuts = set()
        for axis in (0, 1):
            vals = [(mw @ v.co)[axis] for v in bm.verts]
            lo, hi = min(vals), max(vals)
            k = math.floor(lo / step) + 1
            while k * step < hi:
                inv = mw.inverted()
                co = inv @ Vector([k * step + 1e-4 if i == axis else 0.0 for i in range(3)])
                no = (inv.to_3x3().transposed() @ Vector([1.0 if i == axis else 0.0 for i in range(3)])).normalized()
                geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
                r = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no)
                cuts.update(e for e in r["geom_cut"] if isinstance(e, bmesh.types.BMEdge))
                k += 1
        cuts = [e for e in cuts if e.is_valid and not e.is_boundary]
        if cuts:
            bmesh.ops.split_edges(bm, edges=cuts)
    bm.to_mesh(ob.data)
    bm.free()


# ----------------------------------------------------------------------------------------------
# UV2


def _uv_area(me, layer="Lightmap"):
    uv = me.uv_layers[layer].data
    total = 0.0
    for p in me.polygons:
        pts = [uv[i].uv for i in p.loop_indices]
        a = 0.0
        for k in range(len(pts)):
            x0, y0 = pts[k]
            x1, y1 = pts[(k + 1) % len(pts)]
            a += x0 * y1 - x1 * y0
        total += abs(a) / 2
    return total


def _guillotine_pack(rects, size):
    """rects: [(w, h)] px -> [(x, y, rotated)] or None. Largest first, best short-side fit, guillotine split
    along the shorter leftover axis; free rectangles live in numpy arrays so one pass is O(n^2) vectorised."""
    n = len(rects)
    cap = 2 * n + 4
    fx = np.zeros(cap)
    fy = np.zeros(cap)
    fw = np.zeros(cap)
    fh = np.zeros(cap)
    alive = np.zeros(cap, bool)
    fw[0] = fh[0] = size
    alive[0] = True
    top = 1
    order = sorted(range(n), key=lambda i: (-max(rects[i]), -rects[i][0] * rects[i][1]))
    out = [None] * n
    big = 1e18
    for i in order:
        w, h = rects[i]
        sl = slice(0, top)
        a, W, H = alive[sl], fw[sl], fh[sl]
        s0 = np.where(a & (W >= w) & (H >= h), np.minimum(W - w, H - h), big)
        s1 = np.where(a & (W >= h) & (H >= w), np.minimum(W - h, H - w), big)
        j0, j1 = int(np.argmin(s0)), int(np.argmin(s1))
        if s0[j0] >= big and s1[j1] >= big:
            return None
        rot = s1[j1] < s0[j0]
        j = j1 if rot else j0
        if rot:
            w, h = h, w
        x, y, FW, FH = fx[j], fy[j], fw[j], fh[j]
        alive[j] = False
        out[i] = (x, y, rot)
        if FW - w < FH - h:  # split horizontally
            parts = ((x + w, y, FW - w, h), (x, y + h, FW, FH - h))
        else:
            parts = ((x + w, y, FW - w, FH), (x, y + h, w, FH - h))
        for px, py, pw, ph in parts:
            if pw >= 1 and ph >= 1:
                if top >= cap:
                    return None
                fx[top], fy[top], fw[top], fh[top], alive[top] = px, py, pw, ph, True
                top += 1
    return out


_PACKED = {}


def pack_atlas(objs, size, margin):
    """Packs every UV island (in metres) of all objects into one atlas at a uniform texel density.

    Blender's multi-object pack_islands does not keep the relative island scale between objects (and
    crashed on the fixture set), so this is a plain deterministic shelf packer: islands are rotated to
    lie flat, padded by `margin` texels on every side, and the density is the largest that fits."""
    from bpy_extras import mesh_utils
    isl = []  # (obj index, loop indices, min uv, extent uv, rotate)
    for oi, ob in enumerate(objs):
        me = ob.data
        uvl = me.uv_layers["Lightmap"]
        me.uv_layers.active = uvl
        n = len(uvl.data)
        uv = np.empty(n * 2, np.float32)
        uvl.data.foreach_get("uv", uv)
        uv = uv.reshape(-1, 2)
        ls = np.empty(len(me.polygons), np.int64)
        lt = np.empty(len(me.polygons), np.int64)
        me.polygons.foreach_get("loop_start", ls)
        me.polygons.foreach_get("loop_total", lt)
        for polys in mesh_utils.mesh_linked_uv_islands(me):
            loops = np.concatenate([np.arange(ls[p], ls[p] + lt[p]) for p in polys])
            mn = uv[loops].min(0)
            ext = uv[loops].max(0) - mn
            isl.append((oi, loops, mn, ext, bool(ext[1] > ext[0])))
    # density: largest that packs (start from the area bound including the per-island margin)
    area = sum(float(e[0] * e[1]) for _, _, _, e, _ in isl)
    perim = sum(float(e[0] + e[1]) for _, _, _, e, _ in isl)
    pad_area = len(isl) * (2 * margin) ** 2
    usable = 0.92 * size * size - pad_area
    if usable <= 0:
        raise SystemExit(f"lightmap packing: {len(isl)} islands x {margin}px margin do not fit {size}px")
    # area*d^2 + 2*margin*perim*d = usable  ->  solve for d
    d = (-2 * margin * perim + math.sqrt((2 * margin * perim) ** 2 + 4 * area * usable)) / (2 * area)
    def attempt(dd):
        rects = []
        for _, _, _, e, rot in isl:
            w, h = (e[1], e[0]) if rot else (e[0], e[1])
            rects.append((math.ceil(w * dd) + 2 * margin, math.ceil(h * dd) + 2 * margin))
        return _guillotine_pack(rects, size)

    # bracket the largest density that packs, then bisect (a few O(n^2) vectorised passes)
    lo, hi, placed = None, None, None
    for _ in range(40):
        r = attempt(d)
        if r is None:
            hi = d
            if lo is not None:
                break
            d *= 0.9
        else:
            lo, placed = d, r
            if hi is not None:
                break
            d *= 1.1
    if placed is None:
        raise SystemExit("lightmap packing failed")
    for _ in range(5):
        mid = (lo + hi) / 2
        r = attempt(mid)
        if r is None:
            hi = mid
        else:
            lo, placed = mid, r
    d = lo
    pos = []
    for (oi, loops, mn, e, rot), (x, y, prot) in zip(isl, placed):
        pos.append((x, y))
    isl = [(oi, loops, mn, e, rot ^ prot) for (oi, loops, mn, e, rot), (x, y, prot) in zip(isl, placed)]
    # write the packed UVs
    per_obj = {}
    for (oi, loops, mn, e, rot), (x, y) in zip(isl, pos):
        per_obj.setdefault(oi, []).append((loops, mn, e, rot, x, y))
    for oi, items in per_obj.items():
        uvl = objs[oi].data.uv_layers["Lightmap"]
        n = len(uvl.data)
        uv = np.empty(n * 2, np.float32)
        uvl.data.foreach_get("uv", uv)
        uv = uv.reshape(-1, 2)
        out = uv.copy()
        for loops, mn, e, rot, x, y in items:
            local = uv[loops] - mn
            if rot:
                local = np.stack([local[:, 1], e[0] - local[:, 0]], 1)
            out[loops] = (local * d + np.array([x + margin, y + margin])) / size
        uvl.data.foreach_set("uv", out.ravel())
    log(f"packed {len(isl)} islands at {d:.1f} texels/m (margin {margin}px)")
    _PACKED["islands"] = len(isl)
    return d


def make_uv2(objs, size):
    """Smart-project every object on its own, rescale its islands to metres (uniform texel density across
    objects), then pack all objects of the atlas together with one uniform scale and a texel margin."""
    vl = bpy.context.view_layer
    for ob in objs:
        me = ob.data
        lm = me.uv_layers.get("Lightmap") or me.uv_layers.new(name="Lightmap")
        me.uv_layers.active = lm
        if "UVMap" in me.uv_layers:
            me.uv_layers["UVMap"].active_render = True
        bpy.ops.object.select_all(action="DESELECT")
        ob.select_set(True)
        vl.objects.active = ob
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode="OBJECT")
        # edit mode reallocates the layers: never reuse a layer reference across mode_set
        lm = me.uv_layers["Lightmap"]
        a3 = sum(p.area for p in me.polygons)
        auv = _uv_area(me)
        k = math.sqrt(a3 / auv) if auv > 1e-12 else 1.0
        n = len(lm.data)
        buf = np.empty(n * 2, np.float32)
        lm.data.foreach_get("uv", buf)
        lm.data.foreach_set("uv", buf * k)
    bpy.ops.object.select_all(action="DESELECT")
    pack_atlas(objs, size, max(2, round(MARGIN_PX * size / 4096)))
    dens = [math.sqrt(_uv_area(o.data) * size * size / max(1e-9, sum(p.area for p in o.data.polygons))) for o in objs]
    # texel density report
    area3 = sum(p.area for ob in objs for p in ob.data.polygons)
    area_uv = sum(_uv_area(ob.data) for ob in objs)
    density = math.sqrt(area_uv * size * size / max(area3, 1e-6))
    return {"area_m2": round(area3), "uv_fill": round(area_uv, 3), "texels_per_m": round(density, 1), "islands": _PACKED.get("islands"),
            "density_min_max": [round(min(dens), 1), round(max(dens), 1)]}


# ----------------------------------------------------------------------------------------------
# bake + denoise


LM_NODE = "HAVAS_LM"


def set_bake_target(objs, img):
    for ob in objs:
        for slot in ob.material_slots:
            m = slot.material
            if m is None or m.node_tree is None:
                continue
            n = m.node_tree.nodes.get(LM_NODE)
            if n is None:
                n = m.node_tree.nodes.new("ShaderNodeTexImage")
                n.name = LM_NODE
                n.location = (-400, 700)
            n.image = img
            n.interpolation = "Linear"
            m.node_tree.nodes.active = n


def clear_bake_nodes():
    for m in bpy.data.materials:
        if m.node_tree and LM_NODE in m.node_tree.nodes:
            m.node_tree.nodes.remove(m.node_tree.nodes[LM_NODE])


def _bake_proxy(objs):
    """Cycles bakes selected objects one at a time, each pass over the FULL atlas pixel array (populate on CPU
    + one GPU launch): 28 fixture objects on a 4096 atlas took >1 h, mostly CPU. One joined copy (same
    materials, same UV layers) bakes in a single pass; the originals are hidden from render meanwhile so
    the copy does not self-shadow against coincident geometry."""
    copies = []
    for ob in objs:
        c = ob.copy()
        c.data = ob.data.copy()
        bpy.context.scene.collection.objects.link(c)
        copies.append(c)
    vl = bpy.context.view_layer
    bpy.ops.object.select_all(action="DESELECT")
    for c in copies:
        c.select_set(True)
    vl.objects.active = copies[0]
    if len(copies) > 1:
        bpy.ops.object.join()
    proxy = vl.objects.active
    proxy.name = "HAVAS_BAKE_PROXY"
    for ob in objs:
        ob.hide_render = True
    return proxy


def bake(objs, img, margin, uv_layer="Lightmap"):
    vl = bpy.context.view_layer
    set_bake_target(objs, img)
    proxy = _bake_proxy(objs)
    bpy.ops.object.select_all(action="DESELECT")
    proxy.select_set(True)
    vl.objects.active = proxy
    sc = bpy.context.scene
    sc.render.bake.target = "IMAGE_TEXTURES"
    sc.render.bake.use_clear = True
    sc.render.bake.margin = margin
    sc.render.bake.margin_type = "EXTEND"
    t0 = time.time()
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=margin, use_clear=True, uv_layer=uv_layer)
    bpy.ops.object.select_all(action="DESELECT")
    me = proxy.data
    bpy.data.objects.remove(proxy)
    bpy.data.meshes.remove(me)
    for ob in objs:
        ob.hide_render = False
    return round(time.time() - t0, 1)


def refine_islands(objs, raw_path, size, samples):
    """Re-bakes `objs` (already in the atlas) at `samples` into a scratch image and pastes their texels
    (island interiors + half the packing margin) over the raw atlas at `raw_path`. Returns the texel mask
    (for paste_refined after the denoiser) and the bake seconds."""
    if not objs:
        return None, 0.0
    sc = bpy.context.scene
    keep = sc.cycles.samples
    sc.cycles.samples = samples
    img = bpy.data.images.new("LM_refine", size, size, alpha=True, float_buffer=True)
    img.generated_color = (0.0, 0.0, 0.0, 0.0)
    dt = bake(objs, img, MARGIN_PX // 2)
    sc.cycles.samples = keep
    new = image_to_np(img)[::-1]  # top-down like the EXR
    bpy.data.images.remove(img)
    clear_bake_nodes()
    atlas = C.read_float_image(raw_path)
    mask = new[..., 3] > 0.5
    if mask.mean() > 0.25:  # bake must leave untouched texels at alpha 0; never paste a whole atlas
        raise SystemExit(f"refine: {mask.mean():.0%} of the atlas marked as baked; alpha mask unusable")
    atlas[mask, :3] = new[mask, :3]
    C.write_float_image(raw_path, atlas)
    log(f"refined {[o.name for o in objs]}: {int(mask.sum())} texels at {samples} spp in {dt}s")
    return mask, dt


def paste_refined(den_path, raw_path, mask):
    """OIDN (image only, no albedo/normal guides) turns the residual noise of long, thin islands into
    streaks along them. The refined texels are already clean enough: put them back over the denoised
    atlas with a 3x3 box filter restricted to the refined mask (no bleeding from neighbour islands)."""
    if mask is None:
        return
    raw = C.read_float_image(raw_path)[..., :3]
    den = C.read_float_image(den_path)
    m = mask.astype(np.float32)

    def box(a):
        p = np.pad(a, [(1, 1), (1, 1)] + [(0, 0)] * (a.ndim - 2))
        return sum(p[1 + dy:p.shape[0] - 1 + dy, 1 + dx:p.shape[1] - 1 + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1))

    smooth = box(raw * m[..., None]) / np.maximum(box(m), 1e-6)[..., None]
    den[mask, :3] = smooth[mask]
    C.write_float_image(den_path, den)


def image_to_np(img):
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)


def save_exr(img, path):
    """Linear float32 EXR, bit-exact (see C.write_float_image: bpy Image.save() sRGB-encodes float buffers)."""
    C.write_float_image(path, image_to_np(img)[::-1])


def denoise_exr(src, dst, size_xy):
    """OIDN through the compositor (Blender 5.x node-group compositor). Renders an empty frame at the image size."""
    sc = bpy.context.scene
    saved = (sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage, sc.cycles.samples, sc.camera,
             sc.render.use_compositing, sc.compositing_node_group)
    excluded = []
    for lc in bpy.context.view_layer.layer_collection.children:
        if not lc.exclude:
            lc.exclude = True
            excluded.append(lc)
    cam = bpy.data.objects.get("HAVAS_DENOISE_CAM")
    if cam is None:
        cam = bpy.data.objects.new("HAVAS_DENOISE_CAM", bpy.data.cameras.new("HAVAS_DENOISE_CAM"))
        sc.collection.objects.link(cam)
    world = sc.world
    sc.world = None
    ng = bpy.data.node_groups.new("HAVAS_LM_DENOISE", "CompositorNodeTree")
    ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    src_img = bpy.data.images.load(src, check_existing=False)
    src_img.colorspace_settings.name = "Non-Color"
    ni = ng.nodes.new("CompositorNodeImage")
    ni.image = src_img
    dn = ng.nodes.new("CompositorNodeDenoise")
    for k, v in (("HDR", True),):
        if k in dn.inputs:
            dn.inputs[k].default_value = v
    for k in ("Prefilter", "Quality"):
        s = dn.inputs.get(k)
        if s is not None and hasattr(s, "default_value"):
            try:
                s.default_value = "Accurate" if k == "Prefilter" else "High"
            except (TypeError, ValueError):
                pass
    go = ng.nodes.new("NodeGroupOutput")
    ng.links.new(ni.outputs["Image"], dn.inputs["Image"])
    ng.links.new(dn.outputs["Image"], go.inputs[0])
    sc.compositing_node_group = ng
    sc.render.use_compositing = True
    sc.render.resolution_x, sc.render.resolution_y = size_xy
    sc.render.resolution_percentage = 100
    sc.cycles.samples = 1
    sc.camera = cam
    vs = sc.view_settings
    prev_vt = vs.view_transform
    vs.view_transform = "Standard"
    imgs = sc.render.image_settings
    imgs.file_format = "OPEN_EXR"
    imgs.color_depth = "32"
    imgs.exr_codec = "ZIP"
    bpy.ops.render.render()
    rr = bpy.data.images["Render Result"]
    rr.save_render(dst, scene=sc)
    # restore
    vs.view_transform = prev_vt
    sc.world = world
    for lc in excluded:
        lc.exclude = False
    (sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage, sc.cycles.samples, sc.camera,
     sc.render.use_compositing, sc.compositing_node_group) = saved
    bpy.data.node_groups.remove(ng)
    bpy.data.images.remove(src_img)
    out = bpy.data.images.load(dst, check_existing=False)
    out.colorspace_settings.name = "Non-Color"
    return out


# ----------------------------------------------------------------------------------------------
# probes


def probe_grid(layout):
    h = layout["hall"]
    hx, hz = h["width"] / 2, h["depth"] / 2
    sx, _, sz = PROBE_STEP
    nx = int(math.floor((2 * hx - 0.4) / sx)) + 1
    nz = int(math.floor((2 * hz - 0.4) / sz)) + 1
    x0 = -((nx - 1) * sx) / 2
    z0 = -((nz - 1) * sz) / 2
    return {"origin": [round(x0, 4), PROBE_Y[0], round(z0, 4)], "dims": [nx, len(PROBE_Y), nz], "ys": list(PROBE_Y), "step": [sx, None, sz]}


FACE_DIRS = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]  # layout axes


def bake_probes(layout, samples):
    g = probe_grid(layout)
    nx, ny, nz = g["dims"]
    n = nx * ny * nz
    sc = bpy.context.scene
    # one BVH over all store geometry (world space); scene.ray_cast rebuilds trees per call and is far too slow
    from mathutils.bvhtree import BVHTree
    verts, polys = [], []
    for o in bpy.data.objects:
        if o.type != "MESH" or not o.get("havas_material") or o.get("havas_material") in ("glass", "acrylic"):
            continue
        mw = o.matrix_world
        base = len(verts)
        verts.extend(mw @ v.co for v in o.data.vertices)
        polys.extend([base + i for i in p.vertices] for p in o.data.polygons)
    bvh = BVHTree.FromPolygons(verts, polys, all_triangles=False)
    # inside test: any of the 6 axis rays hits a back face within 2.5 m -> inside closed geometry
    pos = []
    inside = np.zeros(n, bool)
    k = 0
    for iz in range(nz):
        for iy in range(ny):
            for ix in range(nx):
                p = (g["origin"][0] + ix * PROBE_STEP[0], g["ys"][iy], g["origin"][2] + iz * PROBE_STEP[2])
                pos.append(p)
                pb = Vector(C.layout_to_blender(p))
                for d in FACE_DIRS:
                    db = Vector(C.layout_to_blender(d))
                    loc, nor, _i, _d = bvh.ray_cast(pb, db, 2.5)
                    if loc is not None and nor.dot(db) > 0.05:
                        inside[k] = True
                        break
                k += 1
    log(f"probes: {n} ({nx}x{ny}x{nz}), {int(inside.sum())} inside geometry")
    cols = 512
    rows = int(math.ceil(n * 6 / cols))
    W, Hh = cols * PROBE_CELL, rows * PROBE_CELL
    # geometry: one cube per probe, each face UV-mapped to its own cell
    me = bpy.data.meshes.new("HAVAS_PROBES")
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("Lightmap")
    s = 0.03
    cell = 0
    for p in pos:
        c = Vector(C.layout_to_blender(p))
        for d in FACE_DIRS:
            nb = Vector(C.layout_to_blender(d))
            # tangent frame
            a = Vector((0, 0, 1)) if abs(nb.z) < 0.9 else Vector((1, 0, 0))
            t1 = nb.cross(a).normalized()
            t2 = nb.cross(t1).normalized()
            ctr = c + nb * s
            vs = [bm.verts.new(ctr + (t1 * u + t2 * v) * s) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            f = bm.faces.new(vs)
            if f.normal.dot(nb) < 0:
                f.normal_flip()
            col, row = cell % cols, cell // cols
            u0, v0 = col * PROBE_CELL / W, row * PROBE_CELL / Hh
            du, dv = PROBE_CELL / W, PROBE_CELL / Hh
            for loop in f.loops:
                lv = loop.vert.co - ctr
                uu = 0.5 + 0.5 * lv.dot(t1) / s
                vv = 0.5 + 0.5 * lv.dot(t2) / s
                loop[uvl].uv = (u0 + uu * du, v0 + vv * dv)
            cell += 1
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("HAVAS_PROBES", me)
    sc.collection.objects.link(ob)
    for attr in ("visible_diffuse", "visible_glossy", "visible_transmission", "visible_shadow", "visible_volume_scatter"):
        setattr(ob, attr, False)
    mat = bpy.data.materials.new("HAVAS_PROBE_MAT")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (1, 1, 1, 1)
        bsdf.inputs["Roughness"].default_value = 1.0
    me.materials.append(mat)
    img = bpy.data.images.new("LM_probes", W, Hh, alpha=False, float_buffer=True)
    sc.cycles.samples = samples
    dt = bake([ob], img, 0)
    a = image_to_np(img)[..., :3]
    vals = np.zeros((n * 6, 3), np.float32)
    o = PROBE_CELL // 2
    for c_ in range(n * 6):
        col, row = c_ % cols, c_ // cols
        blk = a[row * PROBE_CELL + o - 1: row * PROBE_CELL + o + 1, col * PROBE_CELL + o - 1: col * PROBE_CELL + o + 1]
        vals[c_] = blk.reshape(-1, 3).mean(0)
    vals = vals.reshape(n, 6, 3)
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    # refill probes that sit inside geometry from valid neighbours (a few dilation passes)
    grid = vals.reshape(nz, ny, nx, 6, 3)
    valid = (~inside).reshape(nz, ny, nx)
    for _ in range(12):
        if valid.all():
            break
        acc = np.zeros_like(grid)
        cnt = np.zeros(valid.shape, np.float32)
        for ax in (0, 1, 2):
            for sh in (-1, 1):
                v = np.roll(valid, sh, axis=ax)
                gsh = np.roll(grid, sh, axis=ax)
                # no wrap-around
                idx = [slice(None)] * 3
                idx[ax] = 0 if sh == 1 else -1
                v = v.copy()
                v[tuple(idx)] = False
                acc += gsh * v[..., None, None]
                cnt += v
        fill = (~valid) & (cnt > 0)
        grid[fill] = acc[fill] / cnt[fill][..., None, None]
        valid = valid | fill
    os.makedirs(OUT, exist_ok=True)
    half = grid.astype(np.float16)
    with open(os.path.join(OUT, "probes.bin"), "wb") as f:
        f.write(half.tobytes())
    meta = {"generatedBy": "content/blender/bake_lightmaps.py", "unit": "E/pi (diffuse radiance for albedo 1)",
            "layout": "float16, index = ((iz*ny + iy)*nx + ix)*6 + face, 3 channels (linear rgb)",
            "faces": ["+x", "-x", "+y", "-y", "+z", "-z"], "origin": g["origin"], "step": [PROBE_STEP[0], None, PROBE_STEP[2]],
            "ys": g["ys"], "dims": g["dims"], "insideRefilled": int(inside.sum()), "bakeSeconds": dt, "samples": samples}
    with open(os.path.join(OUT, "probes.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=1)
    lum = grid[..., 1].mean()
    log(f"probes baked in {dt}s, mean green {lum:.3f}")
    return meta


# ----------------------------------------------------------------------------------------------
# environment


def render_env(samples, res=(2048, 1024)):
    sc = bpy.context.scene
    cam_data = bpy.data.cameras.new("HAVAS_ENV")
    cam_data.type = "PANO"
    if hasattr(cam_data, "panorama_type"):
        cam_data.panorama_type = "EQUIRECTANGULAR"
    else:
        cam_data.cycles.panorama_type = "EQUIRECTANGULAR"
    cam = bpy.data.objects.new("HAVAS_ENV", cam_data)
    sc.collection.objects.link(cam)
    cam.location = Vector(C.layout_to_blender(ENV_POS))
    # camera -Z = layout -Z, up = layout +Y; the equirect orientation is checked on the image (see manifest)
    cam.rotation_mode = "QUATERNION"
    cam.rotation_quaternion = Vector(C.layout_to_blender((0, 0, -1))).to_track_quat("-Z", "Y")
    sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.exposure = 0.0
    imgs = sc.render.image_settings
    imgs.file_format = "OPEN_EXR"
    imgs.color_depth = "32"
    imgs.exr_codec = "ZIP"
    t0 = time.time()
    bpy.ops.render.render()
    os.makedirs(OUT, exist_ok=True)
    rr = bpy.data.images["Render Result"]
    exr = os.path.join(OUT, "env.exr")
    rr.save_render(exr, scene=sc)
    imgs.file_format = "HDR"
    rr.save_render(os.path.join(OUT, "env.hdr"), scene=sc)
    bpy.data.objects.remove(cam)
    log(f"env rendered in {time.time() - t0:.1f}s")
    return {"position": list(ENV_POS), "file": "env.hdr", "size": list(res)}


# ----------------------------------------------------------------------------------------------


def main():
    args = C.script_args()
    size = int(C.arg_value(args, "--size", "4096"))
    samples = int(C.arg_value(args, "--samples", "384"))
    psamples = int(C.arg_value(args, "--probe-samples", "512"))
    steps = C.arg_value(args, "--steps", "lightmaps,probes,env").split(",")
    # --atlases fix: re-bake only these (UV2 is rebuilt for all, deterministically, so the other EXRs stay valid)
    only = C.arg_value(args, "--atlases", "arch,fix,ext").split(",")
    out = C.arg_value(args, "--out", os.path.join(C.BUILD, "store_lit.blend"))
    t_all = time.time()
    sc = bpy.context.scene
    import render_test as RT  # GPU selection + Cycles settings

    log("device", RT.enable_gpu(sc, "--cpu" in args))
    layout = C.load_layout()
    lighting.apply(sc, layout)
    cy = sc.cycles
    cy.max_bounces = 8
    cy.diffuse_bounces = 5
    cy.glossy_bounces = 2
    cy.transmission_bounces = 6
    cy.caustics_reflective = False
    cy.caustics_refractive = False
    cy.sample_clamp_indirect = 8.0
    cy.use_adaptive_sampling = False
    os.makedirs(OUT, exist_ok=True)
    manifest_path = os.path.join(OUT, "manifest.json")
    manifest = C.load_json(manifest_path) if os.path.isfile(manifest_path) else {}
    manifest.update({"generatedBy": "content/blender/bake_lightmaps.py", "unit": "E/pi: three.js lightMapIntensity = pi * scale",
                     "blender": bpy.app.version_string})

    objs = join_groups()
    culled = sum(cull_arch(o, layout) for o in objs if o["havas_lightmap"] == "arch")
    log(f"{len(objs)} objects after join, {culled} hidden faces culled")
    for o in objs:
        if o["havas_lightmap"]:
            chunk_mesh(o)
    atlases = {}
    for name in ("arch", "fix", "ext"):
        group = [o for o in objs if o["havas_lightmap"] == name]
        if group:
            atlases[name] = group
    if "lightmaps" in steps:
        prev = manifest.get("atlases", {})
        manifest["atlases"] = {}
        for name, group in atlases.items():
            if name not in only:
                st = make_uv2(group, min(size, ATLAS_SIZE[name]) if name != "ext" else ATLAS_SIZE["ext"])
                old = prev.get(name, {})
                if (old.get("islands"), old.get("texels_per_m")) != (st["islands"], st["texels_per_m"]):
                    # smart_project/chunking is not bit-stable between runs: a skipped atlas whose UV2 moved
                    # would sample the wrong texels -> stop instead of exporting a scrambled lightmap
                    raise SystemExit(f"--atlases: UV2 of '{name}' changed ({old.get('islands')} -> {st['islands']} islands); "
                                     f"re-bake it too (omit --atlases)")
                manifest["atlases"][name] = {**old, **st}
                log(f"atlas {name}: UV2 rebuilt (unchanged), bake skipped (--atlases)")
                continue
            sz = min(size, ATLAS_SIZE[name]) if name != "ext" else ATLAS_SIZE["ext"]
            t0 = time.time()
            st = make_uv2(group, sz)
            log(f"atlas {name}: {len(group)} objects, uv2 {time.time() - t0:.1f}s, {st}")
            img = bpy.data.images.new(f"LM_{name}", sz, sz, alpha=False, float_buffer=True)
            sc.cycles.samples = max(16, int(samples * SAMPLE_SCALE[name]))
            dt = bake(group, img, MARGIN_PX + 2)
            raw = os.path.join(OUT, f"{name}_raw.exr")
            save_exr(img, raw)
            refine = [o for o in group if o.name in REFINE.get(name, ())]
            rmask, rdt = refine_islands(refine, raw, sz, sc.cycles.samples * REFINE_SCALE)
            dt += rdt
            # island-aware filter instead of OIDN (lm_filter.py: OIDN streaked the narrow islands)
            fst = LF.filter_atlas(name, group, sz, raw, os.path.join(OUT, f"{name}.exr"))
            den = bpy.data.images.load(os.path.join(OUT, f"{name}.exr"), check_existing=False)
            den.colorspace_settings.name = "Non-Color"
            a = image_to_np(den)[..., :3]
            lum = 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]
            nz = lum[lum > 1e-4]
            stats = {"p50": float(np.percentile(nz, 50)), "p99": float(np.percentile(nz, 99)), "p999": float(np.percentile(nz, 99.9)),
                     "max": float(nz.max())}
            log(f"atlas {name}: baked in {dt}s, {stats}")
            manifest["atlases"][name] = {"size": sz, "exr": f"{name}.exr", "objects": [o.name for o in group], "bakeSeconds": dt,
                                         "samples": sc.cycles.samples, "stats": stats, **st, **fst}
            bpy.data.images.remove(img)
        clear_bake_nodes()
    else:
        for name, group in atlases.items():
            make_uv2(group, ATLAS_SIZE[name])
    if "probes" in steps:
        manifest["probes"] = bake_probes(layout, psamples)
    if "env" in steps:
        manifest["env"] = render_env(max(64, samples // 2))
    clear_bake_nodes()
    manifest["objects"] = {o.name: o["havas_lightmap"] for o in objs}
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=1)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(out), compress=True)
    log(f"done in {time.time() - t_all:.1f}s -> {out}")


if __name__ == "__main__":
    main()
