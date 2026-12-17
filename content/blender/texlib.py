"""Pure numpy texture operations (no bpy, no Pillow). Used by material_specs.build_maps inside
Blender (Blender bundles numpy) and by local tests with Pillow I/O.

Arrays are float32 HxWxC in [0,1]. Colour maps are sRGB-encoded; data maps (roughness, normal,
masks) are linear. All ops wrap around so outputs stay tileable.
"""
from __future__ import annotations

import numpy as np

LIN_MIN = 0.0031  # sRGB 0.04: darkest allowed albedo (CLAUDE.md section 2, rule 2)
LIN_MAX = 0.80  # sRGB ~0.90: brightest allowed albedo


def s2l(a):
    a = np.asarray(a, dtype=np.float32)
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4).astype(np.float32)


def l2s(a):
    a = np.clip(np.asarray(a, dtype=np.float32), 0, None)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055).astype(np.float32)


def luma(lin):
    return lin[..., 0] * 0.2126 + lin[..., 1] * 0.7152 + lin[..., 2] * 0.0722


def gray(a):
    return a[..., 0] if a.ndim == 3 else a


def hex_srgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)], dtype=np.float32)


def resize(a, h, w):
    """Bilinear, wrap-around (keeps tiling)."""
    H, W = a.shape[:2]
    if (H, W) == (h, w):
        return a.astype(np.float32)
    ys = (np.arange(h, dtype=np.float32) + 0.5) * H / h - 0.5
    xs = (np.arange(w, dtype=np.float32) + 0.5) * W / w - 0.5
    y0 = np.floor(ys).astype(int)
    x0 = np.floor(xs).astype(int)
    fy = (ys - y0)[:, None]
    fx = (xs - x0)[None, :]
    y0m, y1m = y0 % H, (y0 + 1) % H
    x0m, x1m = x0 % W, (x0 + 1) % W
    if a.ndim == 3:
        fy, fx = fy[..., None], fx[..., None]
    top = a[y0m][:, x0m] * (1 - fx) + a[y0m][:, x1m] * fx
    bot = a[y1m][:, x0m] * (1 - fx) + a[y1m][:, x1m] * fx
    return (top * (1 - fy) + bot * fy).astype(np.float32)


def norm01(m, lo_pct=2, hi_pct=98):
    lo, hi = np.percentile(m, lo_pct), np.percentile(m, hi_pct)
    return np.clip((m - lo) / max(hi - lo, 1e-5), 0, 1).astype(np.float32)


def blur(m, r):
    """Cheap wrap-around box blur (radius r px), repeated twice ~ gaussian."""
    out = m.astype(np.float32)
    for _ in range(2):
        acc = np.zeros_like(out)
        for d in range(-r, r + 1):
            acc += np.roll(out, d, axis=0)
        out = acc / (2 * r + 1)
        acc = np.zeros_like(out)
        for d in range(-r, r + 1):
            acc += np.roll(out, d, axis=1)
        out = acc / (2 * r + 1)
    return out


# ---------------------------------------------------------------------------------------------
# albedo


def albedo_from_texture(src, target, saturation=1.0, contrast=1.0, tint=None):
    """Keep the source pattern, force mean sRGB luminance to `target`, scale chroma by `saturation`."""
    lin = s2l(src[..., :3])
    Y = np.maximum(luma(lin), 1e-4)
    detail = Y / Y.mean()
    detail = 1 + (detail - 1) * contrast
    chroma = lin / Y[..., None]
    chroma = 1 + (chroma - 1) * saturation
    if tint is not None:
        t = s2l(hex_srgb(tint))
        chroma = chroma * (t / max(float(luma(t[None, None, :])[0, 0]), 1e-4))
    out = chroma * detail[..., None] * float(s2l(np.float32(target)))
    return l2s(np.clip(out, LIN_MIN, LIN_MAX))


def albedo_from_color(color_hex, detail_src, contrast=0.15):
    """Solid paint colour modulated by a (normalised) detail texture so it is never flat."""
    c = s2l(hex_srgb(color_hex))
    lin = s2l(detail_src[..., :3]) if detail_src.ndim == 3 else s2l(np.repeat(detail_src[..., None], 3, -1))
    Y = np.maximum(luma(lin), 1e-4)
    detail = 1 + (Y / Y.mean() - 1) * contrast
    return l2s(np.clip(c[None, None, :] * detail[..., None], LIN_MIN, LIN_MAX))


# ---------------------------------------------------------------------------------------------
# roughness / normals


def roughness_from(src, lo, hi, invert=False):
    r = norm01(gray(src))
    if invert:
        r = 1 - r
    return (lo + (hi - lo) * r).astype(np.float32)


def apply_wear(rough, mask, amount):
    """amount > 0 roughens (scuffs on gloss), < 0 polishes (rubbing on matte)."""
    m = norm01(gray(mask))
    return np.clip(rough + amount * m, 0.02, 1.0).astype(np.float32)


def normal_strength(n, s):
    v = n[..., :3] * 2 - 1
    v[..., 0] *= s
    v[..., 1] *= s
    v /= np.linalg.norm(v, axis=-1, keepdims=True) + 1e-6
    return ((v + 1) / 2).astype(np.float32)


def height_to_normal(h, strength):
    """OpenGL convention (+Y up). strength = height units per pixel."""
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(h, 1, axis=0) - np.roll(h, -1, axis=0)) * 0.5 * strength
    v = np.stack([-dx, -dy, np.ones_like(h)], axis=-1)
    v /= np.linalg.norm(v, axis=-1, keepdims=True)
    return ((v + 1) / 2).astype(np.float32)


def blend_normals(a, b):
    """Whiteout blend of two tangent-space normal maps."""
    va, vb = a[..., :3] * 2 - 1, b[..., :3] * 2 - 1
    v = np.stack([va[..., 0] + vb[..., 0], va[..., 1] + vb[..., 1], va[..., 2] * vb[..., 2]], axis=-1)
    v /= np.linalg.norm(v, axis=-1, keepdims=True) + 1e-6
    return ((v + 1) / 2).astype(np.float32)


def flat_normal(h, w):
    n = np.zeros((h, w, 3), np.float32)
    n[..., 0] = n[..., 1] = 0.5
    n[..., 2] = 1.0
    return n


# ---------------------------------------------------------------------------------------------
# composed patterns


def floor_tiles(speckle_color, speckle_rough, speckle_size, wear_mask, *, tile=0.6, tiles=2, px=2048, grout_mm=3.0,
                target=0.66, saturation=0.12, tint_jitter=0.03, grout_hex="#77766f", rough_lo=0.1, rough_hi=0.24,
                grout_rough=0.75, rough_tiles=8, rough_px=2048, wear_amount=0.16, seed=7, tint=None):
    """Polished porcelain floor: tiles x tiles block (albedo/normal) and rough_tiles block (roughness+wear).

    Each tile samples the speckle texture with a random 90-degree rotation and offset (real tiles are
    cut from different slabs), gets a slight brightness jitter, and is separated by a recessed grout line.
    """
    rng = np.random.default_rng(seed)
    tpx = px // tiles
    per = max(1, round(tile / speckle_size))
    spx = tpx // per
    sc = resize(speckle_color[..., :3], spx, spx)
    sr = resize(gray(speckle_rough), spx, spx)
    alb = np.zeros((px, px, 3), np.float32)
    rgh = np.zeros((px, px), np.float32)
    jit = {}
    for ty in range(tiles):
        for tx in range(tiles):
            k = int(rng.integers(0, 4))
            oy, ox = (int(v) for v in rng.integers(0, spx, 2))
            c = np.roll(np.rot90(np.tile(sc, (per, per, 1)), k), (oy, ox), (0, 1))
            r = np.roll(np.rot90(np.tile(sr, (per, per)), k), (oy, ox), (0, 1))
            j = 1 + rng.normal(0, tint_jitter)
            jit[(ty, tx)] = j
            alb[ty * tpx : (ty + 1) * tpx, tx * tpx : (tx + 1) * tpx] = albedo_from_texture(c, target * j, saturation, contrast=0.55, tint=tint)
            rgh[ty * tpx : (ty + 1) * tpx, tx * tpx : (tx + 1) * tpx] = roughness_from(r, rough_lo, rough_hi)
    g = max(1, int(round(grout_mm / 1000 / tile * tpx / 2)))
    yy = np.arange(px) % tpx
    edge1d = np.minimum(yy, tpx - 1 - yy)
    dist = np.minimum(edge1d[:, None], edge1d[None, :]).astype(np.float32)
    grout = (dist < g).astype(np.float32)
    bevel = np.clip((dist - g) / (2.0 * g), 0, 1)  # small rounded tile edge
    gcol = albedo_from_color(grout_hex, alb, contrast=0.1)
    alb = alb * (1 - grout[..., None]) + gcol * grout[..., None]
    rgh = rgh * (1 - grout) + grout_rough * grout
    height = np.where(grout > 0, 0.0, 0.3 + 0.7 * np.sqrt(bevel))
    normal = height_to_normal(blur(height, 1), strength=2.0)
    # big roughness map: tile the per-tile roughness and add large-scale wear
    small = resize(rgh, rough_px * tiles // rough_tiles, rough_px * tiles // rough_tiles)
    big = np.tile(small, (rough_tiles // tiles, rough_tiles // tiles))
    w = resize(gray(wear_mask), rough_px // 2, rough_px // 2)
    w = np.tile(w, (2, 2))
    big = np.minimum(apply_wear(big, blur(w, 2), wear_amount), 0.8)
    return {"albedo": alb, "normal": normal, "rough": big}


def grid_mask(px=256, cells=4, wire=0.12):
    """Wire grid alpha (1 = wire). `wire` = wire thickness as a fraction of the cell."""
    u = (np.arange(px) + 0.5) / px * cells % 1.0
    d = np.minimum(u, 1 - u)
    line = (d < wire / 2).astype(np.float32)
    m = np.maximum(line[:, None], line[None, :])
    return blur(m, 1) if px >= 128 else m


def slot_mask(px=512, cols=8, rows=5, hole_w=0.55, hole_h=0.6, radius=0.25):
    """Rounded-rectangle slots (0 = hole) for perforated plastic baskets."""
    v = (np.arange(px) + 0.5) / px
    cu = (v * cols) % 1.0 - 0.5
    cv = (v * rows) % 1.0 - 0.5
    ax = np.abs(cu)[None, :] / (hole_w / 2)
    ay = np.abs(cv)[:, None] / (hole_h / 2)
    r = radius
    qx, qy = np.maximum(ax - (1 - r), 0), np.maximum(ay - (1 - r), 0)
    inside = ((ax <= 1) & (ay <= 1) & (qx * qx + qy * qy <= r * r)).astype(np.float32)
    return 1 - inside


def open_cell(px=1024, cells=4, fin=0.09, seed=11):
    """Open-cell (grid) ceiling seen from below, one repeat = `cells` x `cells` cells: anthracite metal
    fins around near-black cells (the dark plenum above). Albedo, roughness and a fin-relief normal."""
    rng = np.random.default_rng(seed)
    u = (np.arange(px) + 0.5) / px * cells % 1.0
    d = np.minimum(u, 1 - u)  # distance to the nearest fin centre, in cells
    dist = np.minimum(d[:, None], d[None, :])
    edge = 1.5 / (px / cells)
    f = np.clip((fin / 2 - dist) / edge + 0.5, 0, 1).astype(np.float32)  # 1 = fin
    # plenum: near black with faint blotches (dust, ducts and sprinkler pipes far above)
    noise = blur(rng.normal(0, 1, (px // 16, px // 16)).astype(np.float32), 1)
    noise = resize(noise[..., None].repeat(3, -1), px, px)[..., 0]
    cell = np.clip(0.055 + 0.012 * noise, 0.045, 0.08)
    # fins: satin anthracite, the lower lip slightly brighter where it catches the lamp light
    lip = np.clip(1 - dist / (fin / 2 + 1e-6), 0, 1) * f
    fin_c = 0.21 + 0.05 * lip
    v = cell * (1 - f) + fin_c * f
    alb = np.stack([v * 0.97, v * 0.98, v * 1.0], -1).astype(np.float32)
    rough = (0.92 * (1 - f) + (0.48 - 0.1 * lip) * f).astype(np.float32)
    height = blur(f, 1)
    normal = height_to_normal(height, strength=3.0)
    return {"albedo": alb, "rough": rough, "normal": normal}
