"""Island-aware lightmap filter (replaces OIDN for the lightmap atlases).

Why: OIDN is trained on camera images. On a lightmap atlas most islands are narrow strips (shelf lips,
panels, chunked walls) whose padding is filled by the bake's EXTEND margin, i.e. pixels smeared
sideways. On the noisy raw bake the denoiser follows those smears and leaves streaks running across
every narrow island; on the shelf headers, sign boxes and walls they read as "dirty curtains" in the
browser (stage 4 QA).

What: a normalised Gaussian over the RAW bake where only texels of the SAME UV island and with a
similar surface normal contribute (so no light leaks between neighbouring islands in the atlas and
creases inside an island stay sharp), then the padding is re-grown from the filtered island borders
(bilinear filtering and the half-size atlas sample into it). Pure numpy; the island ids come from
rasterising the "Lightmap" UV layer.

Use inside Blender (needs bpy meshes for the UVs):
    ids, nrm, isl_obj = rasterize_islands(objs, size)
    out = island_filter(raw, ids, nrm, sigma=1.6, radius=4)
Standalone re-filter of existing raw EXRs (no re-bake):
    blender -b content/build/store_lit.blend -P content/blender/lm_filter.py -- --atlases fix,arch
"""
from __future__ import annotations

import math
import os
import sys
import time

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402

# per atlas: (isotropic sigma, radius, sigma along the island's long axis) in texels.
# The residual bake noise of a long, thin island is banded ACROSS it (constant over its short side,
# changing along its length; on a 1 m shelf header that is a vertical streak every few cm), so a second
# 1-D pass smooths along each island's long axis only: real light changes along a panel are slow.
FILTER = {"fix": (1.6, 4, 3.5), "arch": (2.0, 5, 4.5), "ext": (1.5, 3, 2.0)}
# per object: (isotropic sigma, radius), no long-axis pass. The walls are unwrapped in chunks that are
# taller than wide, so the long-axis pass ran VERTICALLY over them and drew the residual noise out into
# floor-to-ceiling "curtains". Wall light is low-frequency (no contact shadows away from the skirting,
# which is its own object), so a wide isotropic blur is the right filter there.
OBJ_FILTER = {"ARCH__wall_paint": (6.0, 13), "ARCH__wall_panel": (6.0, 13), "EXT__wall_paint": (3.0, 7)}
PAD_GROW = 10  # texels of padding re-grown around every island


def rasterize_islands(objs, size: int):
    """Island id (1-based, 0 = padding) and unit normal per texel, row 0 = top (as read_float_image),
    plus the index into `objs` of every island id. A texel belongs to a triangle when its centre lies
    inside it (the rule the Cycles bake uses)."""
    from bpy_extras import mesh_utils

    ids = np.zeros((size, size), np.int32)
    nrm = np.zeros((size, size, 3), np.float32)
    next_id = 1
    isl_obj = [-1]
    for oi, ob in enumerate(objs):
        me = ob.data
        uvl = me.uv_layers["Lightmap"]
        n = len(uvl.data)
        uv = np.empty(n * 2, np.float32)
        uvl.data.foreach_get("uv", uv)
        uv = uv.reshape(-1, 2) * size
        poly_isl = np.zeros(len(me.polygons), np.int32)
        for polys in mesh_utils.mesh_linked_uv_islands(me):
            poly_isl[polys] = next_id
            next_id += 1
            isl_obj.append(oi)
        me.calc_loop_triangles()
        nt = len(me.loop_triangles)
        tl = np.empty(nt * 3, np.int64)
        me.loop_triangles.foreach_get("loops", tl)
        tp = np.empty(nt, np.int64)
        me.loop_triangles.foreach_get("polygon_index", tp)
        tn = np.empty(nt * 3, np.float32)
        me.loop_triangles.foreach_get("normal", tn)
        tl = tl.reshape(-1, 3)
        tn = tn.reshape(-1, 3)
        rot = np.array(ob.matrix_world.to_3x3(), np.float32)
        tn = tn @ rot.T
        tn /= np.maximum(np.linalg.norm(tn, axis=1, keepdims=True), 1e-8)
        P = uv[tl]  # (nt, 3, 2) in texels, v up
        P[..., 1] = size - P[..., 1]  # rows from the top
        lo = np.floor(P.min(1) - 0.5).astype(np.int64)
        hi = np.ceil(P.max(1) + 0.5).astype(np.int64)
        lo = np.clip(lo, 0, size - 1)
        hi = np.clip(hi, 0, size)
        for t in range(nt):
            x0, y0 = lo[t]
            x1, y1 = hi[t]
            if x1 <= x0 or y1 <= y0:
                continue
            xs = np.arange(x0, x1) + 0.5
            ys = np.arange(y0, y1) + 0.5
            X, Y = np.meshgrid(xs, ys)
            a, b, c = P[t]
            d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
            if abs(d) < 1e-12:
                continue
            l1 = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / d
            l2 = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / d
            l3 = 1 - l1 - l2
            e = -1e-6
            inside = (l1 >= e) & (l2 >= e) & (l3 >= e)
            if not inside.any():
                continue
            sub_ids = ids[y0:y1, x0:x1]
            sub_ids[inside] = poly_isl[tp[t]]
            sub_n = nrm[y0:y1, x0:x1]
            sub_n[inside] = tn[t]
    return ids, nrm, np.array(isl_obj, np.int32)


def long_axis(ids: np.ndarray) -> np.ndarray:
    """Per texel: 1 if its island is taller than wide in the atlas, 2 if wider than tall, 0 if squarish."""
    ys, xs = np.nonzero(ids)
    k = ids[ys, xs]
    n = int(ids.max()) + 1
    x0 = np.full(n, 1 << 30)
    x1 = np.full(n, -1)
    y0 = np.full(n, 1 << 30)
    y1 = np.full(n, -1)
    np.minimum.at(x0, k, xs)
    np.maximum.at(x1, k, xs)
    np.minimum.at(y0, k, ys)
    np.maximum.at(y1, k, ys)
    w = (x1 - x0 + 1).astype(np.float32)
    h = (y1 - y0 + 1).astype(np.float32)
    orient = np.where(h > 1.3 * w, 1, np.where(w > 1.3 * h, 2, 0)).astype(np.int8)
    orient[0] = 0
    return orient[ids]


def _pass(src, ids, nrm, offsets, normal_k):
    H, W = ids.shape
    inside = ids > 0
    acc = np.zeros((H, W, 3), np.float32)
    wsum = np.zeros((H, W), np.float32)
    for dy, dx, g in offsets:
        ids_s = np.roll(ids, (dy, dx), (0, 1))
        n_s = np.roll(nrm, (dy, dx), (0, 1))
        same = (ids_s == ids) & inside
        cosn = np.einsum("ijk,ijk->ij", n_s, nrm)
        w = same * (g * np.exp(-normal_k * np.maximum(0.0, 1.0 - cosn))).astype(np.float32)
        acc += w[..., None] * np.roll(src, (dy, dx), (0, 1))
        wsum += w
    return np.where(inside[..., None], acc / np.maximum(wsum, 1e-8)[..., None], 0).astype(np.float32)


def _disc(sigma: float, radius: int):
    offs = []
    for dy in range(-radius, radius + 1):
        for dx in range(-radius, radius + 1):
            r2 = dx * dx + dy * dy
            if r2 <= (radius + 0.5) ** 2:
                offs.append((dy, dx, math.exp(-r2 / (2 * sigma * sigma))))
    return offs


def island_filter(raw: np.ndarray, ids: np.ndarray, nrm: np.ndarray, sigma: float, radius: int,
                  long_sigma: float = 0.0, normal_k: float = 40.0, overrides=()) -> np.ndarray:
    """Normalised Gaussian of `raw` (H, W, 3) over texels of the same island with similar normals (plus a
    1-D pass along each island's long axis), then the padding is re-grown from the island borders.
    `overrides`: (texel mask, sigma, radius) triples filtered isotropically with their own kernel instead."""
    H, W = ids.shape
    inside = ids > 0
    src = np.where(inside[..., None], raw[..., :3], 0).astype(np.float32)
    out = _pass(src, ids, nrm, _disc(sigma, radius), normal_k)
    if long_sigma > 0:
        orient = long_axis(ids)
        lr = int(math.ceil(2.2 * long_sigma))
        g = [(t, math.exp(-t * t / (2 * long_sigma * long_sigma))) for t in range(-lr, lr + 1)]
        along_y = _pass(out, ids, nrm, [(t, 0, w) for t, w in g], normal_k)
        along_x = _pass(out, ids, nrm, [(0, t, w) for t, w in g], normal_k)
        out = np.where((orient == 1)[..., None], along_y, np.where((orient == 2)[..., None], along_x, out))
    for mask, s2, r2 in overrides:
        if mask.any():
            out = np.where(mask[..., None], _pass(src, ids, nrm, _disc(s2, r2), normal_k), out)
    # re-grow padding: each pass fills texels next to filled ones with the mean of their filled neighbours
    filled = inside.copy()
    for _ in range(PAD_GROW):
        s = np.zeros_like(out)
        c = np.zeros((H, W), np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            f = np.roll(filled, (dy, dx), (0, 1))
            s += np.roll(out, (dy, dx), (0, 1)) * f[..., None]
            c += f
        grow = (~filled) & (c > 0)
        out[grow] = s[grow] / c[grow][:, None]
        filled |= grow
    # anything still empty keeps the raw bake (its own EXTEND padding)
    out[~filled] = raw[..., :3][~filled]
    return out


def filter_atlas(name: str, objs, size: int, raw_path: str, out_path: str) -> dict:
    t0 = time.time()
    ids, nrm, isl_obj = rasterize_islands(objs, size)
    t1 = time.time()
    raw = C.read_float_image(raw_path)[..., :3]
    sigma, radius, long_sigma = FILTER.get(name, (1.6, 4, 3.0))
    tex_obj = isl_obj[ids]
    overrides = [(tex_obj == oi, *OBJ_FILTER[ob.name]) for oi, ob in enumerate(objs) if ob.name in OBJ_FILTER]
    out = island_filter(raw, ids, nrm, sigma, radius, long_sigma, overrides=overrides)
    C.write_float_image(out_path, out)
    st = {"filter": "island-gauss", "sigma": sigma, "radius": radius, "longSigma": long_sigma,
          "objectFilter": {ob.name: OBJ_FILTER[ob.name] for ob in objs if ob.name in OBJ_FILTER}, "coverage": round(float((ids > 0).mean()), 3),
          "rasterSeconds": round(t1 - t0, 1), "filterSeconds": round(time.time() - t1, 1)}
    print(f"[lm_filter] {name}: {st}", flush=True)
    return st


def main():
    import bpy

    args = C.script_args()
    only = C.arg_value(args, "--atlases", "fix,arch").split(",")
    out_dir = os.path.join(C.BUILD, "lightmaps")
    man = C.load_json(os.path.join(out_dir, "manifest.json"))
    for name in only:
        a = man["atlases"][name]
        objs = [bpy.data.objects[n] for n in a["objects"]]
        st = filter_atlas(name, objs, a["size"], os.path.join(out_dir, f"{name}_raw.exr"), os.path.join(out_dir, f"{name}.exr"))
        a.update(st)
    import json

    with open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(man, f, indent=1)


if __name__ == "__main__":
    main()
