"""Pure-Python store model: store_layout.json -> list of primitive parts (no bpy).

build_store.py turns these parts into bevelled Blender meshes. Keeping the model free of bpy lets
us validate the layout, count triangles and draw a plan/preview with plain Python before Blender
exists (`python content/blender/store_model.py --check --plan`).

Part kinds (all in layout space: metres, Y up, front = +Z):
  box  {m, size, bevel, seg}        centred unit cube scaled by size, transformed by 4x4 m
  cyl  {m, radius, length, seg}     cylinder along local Y, centred
  text {m, text, height, extrude}   text in local XY plane facing +Z, centred
Common keys: mat (material key), col (collection), zone (chunk key).
"""
from __future__ import annotations

import math
import os
import re
import sys
from contextlib import contextmanager

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402

# ----------------------------------------------------------------------------------------------
# 4x4 matrix helpers (row-major, column vectors)


def I4():
    return [[1.0, 0, 0, 0], [0, 1.0, 0, 0], [0, 0, 1.0, 0], [0, 0, 0, 1.0]]


def mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def T(x, y, z):
    m = I4()
    m[0][3], m[1][3], m[2][3] = x, y, z
    return m


def RX(deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return [[1.0, 0, 0, 0], [0, c, -s, 0], [0, s, c, 0], [0, 0, 0, 1.0]]


def RY(deg):
    """Right-handed yaw about +Y: local +Z -> (sin, 0, cos), local +X -> (cos, 0, -sin)."""
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return [[c, 0, s, 0], [0, 1.0, 0, 0], [-s, 0, c, 0], [0, 0, 0, 1.0]]


def RZ(deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return [[c, -s, 0, 0], [s, c, 0, 0], [0, 0, 1.0, 0], [0, 0, 0, 1.0]]


def apply(m, p):
    x, y, z = p
    return (
        m[0][0] * x + m[0][1] * y + m[0][2] * z + m[0][3],
        m[1][0] * x + m[1][1] * y + m[1][2] * z + m[1][3],
        m[2][0] * x + m[2][1] * y + m[2][2] * z + m[2][3],
    )


def rot_y_to(d):
    """Rotation matrix taking local +Y onto unit vector d (Rodrigues)."""
    dx, dy, dz = d
    c = dy
    if c < -0.999999:
        return RX(180)
    vx, vy, vz = dz, 0.0, -dx  # cross((0,1,0), d)
    k = 1.0 / (1.0 + c)
    m = I4()
    vx_ = [[0, -vz, vy], [vz, 0, -vx], [-vy, vx, 0]]  # skew matrix [v]x
    sq = [[sum(vx_[i][n] * vx_[n][l] for n in range(3)) for l in range(3)] for i in range(3)]
    for i in range(3):
        for j in range(3):
            m[i][j] = (1.0 if i == j else 0.0) + vx_[i][j] + sq[i][j] * k
    return m


# ----------------------------------------------------------------------------------------------


class Model:
    def __init__(self, layout: dict):
        self.layout = layout
        self.parts: list[dict] = []
        self.helpers: list[dict] = []
        self.shelves: list[dict] = []
        self.footprints: list[dict] = []
        self.bins: list[dict] = []  # produce crates: frame + inner size, for fruit piles (web products)
        self.spots: list[dict] = []  # track spotlights: {pos, dir, cct, lumens, angle} (layout space) for lighting.py
        self._stack = [I4()]
        self._ctx = [(C.COL_FIX, "misc")]

    # -- context ------------------------------------------------------------------------------
    @contextmanager
    def frame(self, m=None, col=None, zone=None):
        self._stack.append(mul(self._stack[-1], m) if m is not None else self._stack[-1])
        pc, pz = self._ctx[-1]
        self._ctx.append((col or pc, zone or pz))
        try:
            yield
        finally:
            self._stack.pop()
            self._ctx.pop()

    def _common(self, mat, col, zone):
        pc, pz = self._ctx[-1]
        return {"mat": mat, "col": col or pc, "zone": zone or pz}

    def world(self, p):
        return apply(self._stack[-1], p)

    # -- primitives -----------------------------------------------------------------------------
    def box(self, center, size, mat, bevel=0.003, seg=1, rot=None, col=None, zone=None):
        sx, sy, sz = (abs(v) for v in size)
        if min(sx, sy, sz) <= 0:
            return
        local = T(*center)
        if rot is not None:
            local = mul(local, rot)
        b = min(bevel, 0.45 * min(sx, sy, sz))
        part = {"kind": "box", "m": mul(self._stack[-1], local), "size": (sx, sy, sz), "bevel": b, "seg": seg if b > 0 else 0}
        part.update(self._common(mat, col, zone))
        self.parts.append(part)

    def bx(self, x0, x1, y0, y1, z0, z1, mat, **kw):
        """Axis-aligned box (in the current frame) from min/max coordinates."""
        self.box(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (abs(x1 - x0), abs(y1 - y0), abs(z1 - z0)), mat, **kw)

    def cyl(self, center, radius, length, mat, axis="y", seg=12, rot=None, col=None, zone=None):
        local = T(*center)
        if rot is not None:
            local = mul(local, rot)
        elif axis == "x":
            local = mul(local, RZ(90))
        elif axis == "z":
            local = mul(local, RX(90))
        part = {"kind": "cyl", "m": mul(self._stack[-1], local), "radius": radius, "length": length, "seg": seg}
        part.update(self._common(mat, col, zone))
        self.parts.append(part)

    def tube(self, p0, p1, radius, mat, seg=8, **kw):
        d = [p1[i] - p0[i] for i in range(3)]
        L = math.sqrt(sum(v * v for v in d))
        if L < 1e-6:
            return
        u = [v / L for v in d]
        mid = [(p0[i] + p1[i]) / 2 for i in range(3)]
        self.cyl(mid, radius, L, mat, rot=rot_y_to(u), seg=seg, **kw)

    def text(self, center, text, height, mat, rot=None, extrude=0.0, col=None, zone=None, max_width=None):
        if max_width:
            est = 0.6 * height * len(text)
            if est > max_width:
                height *= max_width / est
        local = T(*center)
        if rot is not None:
            local = mul(local, rot)
        # lift every glyph 4 mm off its backing: the glb quantises positions to 14 bit over the whole
        # store (~2 mm), and text closer than that z-fights its panel (faint, smeared numbers)
        local = mul(local, T(0.0, 0.0, 0.004))
        part = {"kind": "text", "m": mul(self._stack[-1], local), "text": text, "height": height, "extrude": extrude}
        part.update(self._common(mat, col, zone))
        self.parts.append(part)

    def helper(self, name, pos, yaw=0.0, props=None):
        m = mul(self._stack[-1], mul(T(*pos), RY(yaw)))
        self.helpers.append({"name": name, "m": m, "props": props or {}})

    def footprint(self, fid, x0, x1, z0, z1, kind="fixture"):
        pts = [self.world((x, 0, z)) for x in (x0, x1) for z in (z0, z1)]
        xs, zs = [p[0] for p in pts], [p[2] for p in pts]
        self.footprints.append({"id": fid, "kind": kind, "x": (min(xs), max(xs)), "z": (min(zs), max(zs))})


# ----------------------------------------------------------------------------------------------
# helpers


def wall_frame(layout, wall):
    """Frame whose local +Z points into the hall, local z=0 on the wall's interior face."""
    hx, hz = layout["hall"]["width"] / 2, layout["hall"]["depth"] / 2
    return {
        "back": mul(T(0, 0, -hz), RY(0)),
        "front": mul(T(0, 0, hz), RY(180)),
        "left": mul(T(-hx, 0, 0), RY(90)),
        "right": mul(T(hx, 0, 0), RY(-90)),
    }[wall]


def wall_local(wall, a, b=None):
    """World coordinate(s) along a wall -> local x. back: x, front: -x, left: -z, right: z."""
    sgn = -1.0 if wall in ("front", "left") else 1.0
    if b is None:
        return sgn * a
    lo, hi = sorted((sgn * a, sgn * b))
    return lo, hi


def level_heights(bottom, top, levels):
    """Heights of `levels` shelf surfaces: first = bottom (deck), last <= top."""
    if levels <= 1:
        return [bottom]
    pitch = (top - bottom) / (levels - 1)
    return [bottom + k * pitch for k in range(levels)]


def add_shelf(model, sid, kind, dept, origin_local, normal_yaw, width, depth, levels, extra=None):
    """Registers a planogram shelf. origin = front-bottom-centre (local).

    levels = [(y, clearance[, inset[, depth[, tag]]])]: y is the TOP of the supporting surface at its front edge,
    inset is the horizontal distance from the origin plane back to that front edge (negative = the surface
    sticks out in front of the origin, e.g. a gondola base deck), depth the usable depth of that surface
    (default: the shelf depth), tag = (outward offset from that front edge, dy) of the price-tag face centre on the
    price rail, or None when the level has no rail. Tilted shelves (extra["tilt"], degrees) rise towards the back.
    """
    m = mul(model._stack[-1], mul(T(*origin_local), RY(normal_yaw)))
    o = apply(m, (0, 0, 0))
    n = apply(m, (0, 0, 1))
    normal = tuple(round(n[i] - o[i], 4) for i in range(3))
    xdir = apply(m, (1, 0, 0))
    entry = {
        "id": sid,
        "kind": kind,
        "department": dept,
        "origin": [round(v, 4) for v in o],
        "normal": list(normal),
        "along": [round(xdir[i] - o[i], 4) for i in range(3)],
        "width": round(width, 4),
        "depth": round(depth, 4),
        "levels": [
            {"level": i + 1, "y": round(lv[0], 4), "clearance": round(lv[1], 4), "inset": round(lv[2] if len(lv) > 2 else 0.0, 4),
             "depth": round(lv[3] if len(lv) > 3 else depth, 4),
             "tag": (None if lv[4] is None else [round(lv[4][0], 4), round(lv[4][1], 4)]) if len(lv) > 4 else [0.012, -0.019]}
            for i, lv in enumerate(levels)
        ],
    }
    if extra:
        entry.update(extra)
    model.shelves.append(entry)
    model.helpers.append({"name": f"SHELF_{sid}", "m": m, "props": {"havas_shelf": sid, "havas_department": dept, "havas_width": width, "havas_depth": depth}})


# ----------------------------------------------------------------------------------------------
# architecture


def build_arch(M: Model):
    L = M.layout
    h = L["hall"]
    W, D, H, t = h["width"], h["depth"], h["height"], h["wallThickness"]
    hx, hz = W / 2, D / 2
    top = H + 0.8
    with M.frame(col=C.COL_ARCH, zone="floor"):
        M.bx(-hx - t, hx + t, -0.12, 0.0, -hz - t, hz + t, "floor_tile", bevel=0)
    with M.frame(col=C.COL_ARCH, zone="ceiling"):
        M.bx(-hx, hx, H, H + 0.03, -hz, hz, "ceiling_tile", bevel=0)
        M.bx(-hx - t, hx + t, top, top + 0.2, -hz - t, hz + t, "shell", bevel=0)
    with M.frame(col=C.COL_ARCH, zone="exterior"):
        M.bx(-hx - 30, hx + 30, -0.14, -0.02, hz + t, hz + t + 25, "exterior_paving", bevel=0)
        # kerb and a low building opposite, so the glazing does not look into a void
        M.bx(-hx - 30, hx + 30, -0.14, 0.12, hz + t + 9.0, hz + t + 9.25, "exterior_paving", bevel=0.01)
        M.bx(-hx - 30, hx + 30, 0.0, 7.0, hz + t + 25, hz + t + 25.5, "wall_paint", bevel=0)

    openings = {}
    for op in L.get("openings", []):
        openings.setdefault(op["wall"], []).append(op)

    for wall in ("back", "front", "left", "right"):
        along = W / 2 if wall in ("back", "front") else D / 2
        ext = t if wall in ("back", "front") else 0.0  # long walls run past the corners
        ops = sorted(
            [dict(op, lo=wall_local(wall, *op["span"])[0], hi=wall_local(wall, *op["span"])[1]) for op in openings.get(wall, [])],
            key=lambda o: o["lo"],
        )
        with M.frame(wall_frame(L, wall), col=C.COL_ARCH, zone="walls"):
            cur = -along - ext
            for op in ops:
                M.bx(cur, op["lo"], 0, top, -t, 0, "wall_paint", bevel=0)
                y0, y1 = op["y"]
                M.bx(op["lo"], op["hi"], y1, top, -t, 0, "wall_paint", bevel=0)
                if y0 > 0:
                    M.bx(op["lo"], op["hi"], 0, y0, -t, 0, "wall_paint", bevel=0)
                cur = op["hi"]
            M.bx(cur, along + ext, 0, top, -t, 0, "wall_paint", bevel=0)

            # skirting (interrupted at door openings)
            sh, st = h["skirtingHeight"], h["skirtingThickness"]
            cur = -along
            for op in ops:
                if op["y"][0] <= 0.01:
                    M.bx(cur, op["lo"], 0, sh, WAIN_T, WAIN_T + st, "skirting", bevel=0.002, zone="skirting")
                    cur = op["hi"]
            M.bx(cur, along, 0, sh, WAIN_T, WAIN_T + st, "skirting", bevel=0.002, zone="skirting")
            build_wainscot(M, ops, along)

            for op in ops:
                build_opening(M, op, t)


WAIN_T = 0.012  # wall panel (wainscot) thickness


def build_wainscot(M: Model, ops, along):
    """Lower-wall HPL cladding with a stainless bumper rail (cart protection), in the current wall frame."""
    w = M.layout["hall"].get("wainscot")
    if not w:
        return
    top = w["height"]
    cur = -along
    segs = []
    for op in ops:
        if op["y"][0] <= 0.01:
            segs.append((cur, op["lo"], top))
        else:
            segs.append((cur, op["lo"], top))
            segs.append((op["lo"], op["hi"], min(top, op["y"][0] - 0.035)))
        cur = op["hi"]
    segs.append((cur, along, top))
    with M.frame(zone="wainscot"):
        for a, b, h in segs:
            if b - a < 0.05 or h < 0.1:
                continue
            # panels 1.22 m wide with a 4 mm shadow joint
            n = max(1, round((b - a) / 1.22))
            pw = (b - a) / n
            for i in range(n):
                M.bx(a + i * pw + 0.002, a + (i + 1) * pw - 0.002, 0, h, 0, WAIN_T, "wall_panel", bevel=0.0015)
            # oak cap rail (warm accent) over a slim dark shadow line
            M.bx(a, b, h, h + 0.05, 0, WAIN_T + 0.028, "wood_veneer", bevel=0.005, seg=2)
            M.bx(a, b, h - 0.012, h, 0, WAIN_T + 0.006, "plastic_dark", bevel=0.001)


def build_opening(M: Model, op, t):
    lo, hi = op["lo"], op["hi"]
    y0, y1 = op["y"]
    kind = op["kind"]
    f = 0.06  # frame profile
    if kind == "window":
        with M.frame(zone="storefront"):
            zc = -t / 2
            M.bx(lo, hi, y0, y0 + f, zc - 0.05, zc + 0.05, "alu_frame", bevel=0.003)
            M.bx(lo, hi, y1 - f, y1, zc - 0.05, zc + 0.05, "alu_frame", bevel=0.003)
            n = max(1, round((hi - lo) / 1.3))
            pitch = (hi - lo) / n
            for i in range(n + 1):
                x = lo + i * pitch
                M.bx(x - f / 2, x + f / 2, y0, y1, zc - 0.05, zc + 0.05, "alu_frame", bevel=0.003)
            transom = min(y1 - f, 2.5)
            M.bx(lo, hi, transom - f / 2, transom + f / 2, zc - 0.05, zc + 0.05, "alu_frame", bevel=0.003)
            for i in range(n):
                a, b = lo + i * pitch + f / 2, lo + (i + 1) * pitch - f / 2
                M.bx(a, b, y0 + f, transom - f / 2, zc - 0.005, zc + 0.005, "glass", bevel=0.001, col=C.COL_GLASS)
                M.bx(a, b, transom + f / 2, y1 - f, zc - 0.005, zc + 0.005, "glass", bevel=0.001, col=C.COL_GLASS)
            # interior window sill
            M.bx(lo, hi, y0 - 0.03, y0, 0.0, 0.12, "wall_paint", bevel=0.004)
    elif kind == "sliding_door":
        with M.frame(zone="entrance"):
            sliding_door(M, lo, hi, y1, -t / 2)
    elif kind == "door_closed":
        with M.frame(zone="walls"):
            M.bx(lo - 0.05, lo, 0, y1 + 0.05, -t / 2, 0.012, "alu_frame", bevel=0.003)
            M.bx(hi, hi + 0.05, 0, y1 + 0.05, -t / 2, 0.012, "alu_frame", bevel=0.003)
            M.bx(lo, hi, y1, y1 + 0.05, -t / 2, 0.012, "alu_frame", bevel=0.003)
            M.bx(lo + 0.002, hi - 0.002, 0.005, y1 - 0.002, -0.06, -0.02, "door_steel", bevel=0.004)
            M.bx(lo + 0.08, hi - 0.15, 1.0, 1.04, -0.02, 0.05, "brushed_steel", bevel=0.008)
            M.bx(lo + 0.1, lo + 0.4, 1.6, 1.9, -0.02, -0.017, "sign_panel", bevel=0.002, col=C.COL_PROPS, zone="wall_details")
            M.text((lo + 0.25, 1.75, -0.016), "XODIMLAR", 0.035, "sign_text", col=C.COL_PROPS, zone="wall_details", max_width=0.26)


def sliding_door(M: Model, lo, hi, top, zc):
    """Automatic double sliding door in the current frame, glass plane at z=zc."""
    f = 0.05
    mid = (lo + hi) / 2
    for a, b in ((lo, mid), (mid, hi)):
        M.bx(a, a + f, 0.01, top - 0.01, zc - 0.025, zc + 0.025, "alu_frame", bevel=0.003)
        M.bx(b - f, b, 0.01, top - 0.01, zc - 0.025, zc + 0.025, "alu_frame", bevel=0.003)
        M.bx(a + f, b - f, 0.01, 0.1, zc - 0.025, zc + 0.025, "alu_frame", bevel=0.003)
        M.bx(a + f, b - f, top - 0.07, top - 0.01, zc - 0.025, zc + 0.025, "alu_frame", bevel=0.003)
        M.bx(a + f, b - f, 0.1, top - 0.07, zc - 0.005, zc + 0.005, "glass", bevel=0.001, col=C.COL_GLASS)
    # header / operator box on the inside face
    M.bx(lo - 0.1, hi + 0.1, top, top + 0.22, zc, zc + 0.2, "alu_frame", bevel=0.005)
    M.bx(lo - 0.05, lo, 0, top, zc - 0.03, zc + 0.03, "alu_frame", bevel=0.003)
    M.bx(hi, hi + 0.05, 0, top, zc - 0.03, zc + 0.03, "alu_frame", bevel=0.003)
    # sensor
    M.bx(mid - 0.12, mid + 0.12, top - 0.05, top, zc + 0.2, zc + 0.26, "plastic_dark", bevel=0.005)


def build_vestibule(M: Model):
    v = M.layout.get("vestibule")
    if not v:
        return
    H = M.layout["hall"]["height"]
    x0, x1 = v["rect"]["x"]
    z0, z1 = v["rect"]["z"]
    vh = v["height"]
    with M.frame(col=C.COL_ARCH, zone="vestibule"):
        # glass side partitions + posts
        for x in (x0, x1):
            n = max(1, round((z1 - z0) / 1.2))
            pitch = (z1 - z0) / n
            for i in range(n + 1):
                z = z0 + i * pitch
                M.bx(x - 0.03, x + 0.03, 0, vh, z - 0.03, z + 0.03, "alu_frame", bevel=0.003)
            for i in range(n):
                M.bx(x - 0.005, x + 0.005, 0.1, vh - 0.06, z0 + i * pitch + 0.03, z0 + (i + 1) * pitch - 0.03, "glass", col=C.COL_GLASS, bevel=0.001)
            M.bx(x - 0.03, x + 0.03, 0, 0.1, z0, z1, "alu_frame", bevel=0.003)
            M.bx(x - 0.03, x + 0.03, vh - 0.06, vh, z0, z1, "alu_frame", bevel=0.003)
            # bulkhead above
            M.bx(x - 0.06, x + 0.06, vh, H, z0, z1, "wall_paint", bevel=0.005)
        M.bx(x0, x1, vh, H, z0 - 0.06, z0 + 0.06, "wall_paint", bevel=0.005)
        M.bx(x0, x1, vh - 0.03, vh, z0, z1, "ceiling_tile", bevel=0)
        # inner door line
        d0, d1 = v["innerDoor"]["span"]
        dh = v["innerDoor"]["height"]
        sliding_door(M, d0, d1, dh, z0)
        for a, b in ((x0, d0 - 0.05), (d1 + 0.05, x1)):
            M.bx(a, b, 0.1, dh, z0 - 0.005, z0 + 0.005, "glass", col=C.COL_GLASS, bevel=0.001)
            M.bx(a, b, 0, 0.1, z0 - 0.03, z0 + 0.03, "alu_frame", bevel=0.003)
        M.bx(x0, x1, dh + 0.22, vh, z0 - 0.03, z0 + 0.03, "alu_frame", bevel=0.003)
        # entrance mat
        mx, mz = v["floorMat"]["x"], v["floorMat"]["z"]
        M.bx(mx[0], mx[1], 0, 0.012, mz[0], mz[1], "rubber_mat", bevel=0.004, col=C.COL_PROPS)
        # downlights in the vestibule ceiling
        cx = (x0 + x1) / 2
        for z in ((z0 + z1) / 2 - 0.6, (z0 + z1) / 2 + 0.6):
            M.bx(cx - 0.3, cx + 0.3, vh - 0.04, vh - 0.03, z - 0.3, z + 0.3, "light_housing", bevel=0.003, col=C.COL_FIX, zone="lights")
            M.bx(cx - 0.28, cx + 0.28, vh - 0.042, vh - 0.04, z - 0.28, z + 0.28, "led_diffuser", bevel=0, col=C.COL_EMIT, zone="lights")
    # EAS security gates
    with M.frame(col=C.COL_PROPS, zone="entrance_gates"):
        for gx, gz in v.get("securityGates", []):
            M.bx(gx - 0.05, gx + 0.05, 0, 0.06, gz - 0.32, gz + 0.32, "plastic_dark", bevel=0.01)
            M.bx(gx - 0.012, gx + 0.012, 0.06, 1.5, gz - 0.28, gz + 0.28, "acrylic", bevel=0.006, col=C.COL_GLASS)
            M.bx(gx - 0.03, gx + 0.03, 1.5, 1.56, gz - 0.3, gz + 0.3, "plastic_dark", bevel=0.01)
            M.footprint(f"gate@{gx}", gx - 0.05, gx + 0.05, gz - 0.32, gz + 0.32, "gate")


# ----------------------------------------------------------------------------------------------
# gondolas


def build_gondolas(M: Model):
    g = M.layout["gondolas"]
    mod = g["module"]
    L, depth, H = mod["length"], mod["depth"], mod["height"]
    bh, bd, sd, nlev = mod["baseHeight"], mod["baseDepth"], mod["shelfDepth"], mod["levels"]
    uw, ud = mod["uprightSize"]
    half = depth / 2
    ys = level_heights(bh, H - 0.22, nlev)
    for run in g["runs"]:
        x = run["x"]
        z0, z1 = run["z"]
        nb = max(1, round((z1 - z0) / L))
        with M.frame(T(x, 0, 0), col=C.COL_FIX, zone=run["id"]):
            M.footprint(run["id"], -half, half, z0 - g["endcap"]["depth"] - 0.02, z1 + g["endcap"]["depth"] + 0.02, "gondola")
            for b in range(nb):
                za, zb = z0 + b * L, z0 + (b + 1) * L
                M.bx(-half + 0.01, half - 0.01, 0.0, bh, za + 0.002, zb - 0.002, "gondola_paint", bevel=0.003)
                M.bx(-0.015, 0.015, bh, H, za + 0.026, zb - 0.026, "gondola_back", bevel=0.002)
                for s in (-1, 1):
                    # kick plate + base-deck price rail
                    M.bx(s * (half - 0.012), s * half, 0.006, bh - 0.04, za + 0.002, zb - 0.002, "gondola_dark", bevel=0.002)
                    M.bx(s * half, s * (half + 0.012), bh - 0.042, bh, za + 0.004, zb - 0.004, "price_rail", bevel=0.002)
                    for y in ys[1:]:
                        xa, xb = s * 0.02, s * (0.02 + sd)
                        M.bx(xa, xb, y - 0.022, y, za + 0.004, zb - 0.004, "gondola_paint", bevel=0.002)
                        M.bx(xb, xb + s * 0.012, y - 0.042, y + 0.004, za + 0.006, zb - 0.006, "price_rail", bevel=0.002)
                    face = run["faces"]["west" if s < 0 else "east"]
                    bay_no = nb - b  # numbered from the front (entrance) end
                    # base deck runs from the back panel to the kick plate, in front of the shelf line
                    levels = [(ys[0], ys[1] - ys[0] - 0.022, -(half - 0.025 - (0.02 + sd)), half - 0.025 - 0.02, (0.037, -0.021))] + [
                        (ys[k], (ys[k + 1] - ys[k] - 0.022) if k + 1 < len(ys) else (H + 0.25 - ys[k])) for k in range(1, len(ys))
                    ]
                    with M.frame(T(0, 0, (za + zb) / 2)):
                        add_shelf(M, f"{face['letter']}{bay_no}", "gondola", face["department"], (s * (0.02 + sd), 0, 0),
                                  90 * s, L - 0.01, sd, levels, {"run": run["id"]})
            for j in range(nb + 1):
                zj = z0 + j * L
                M.bx(-ud / 2, ud / 2, 0, H, zj - uw / 2, zj + uw / 2, "gondola_paint", bevel=0.004)
                for s in (-1, 1):
                    for y in ys[1:]:
                        M.bx(s * 0.04, s * (0.02 + sd - 0.04), y - 0.075, y - 0.022, zj - 0.0015, zj + 0.0015, "gondola_paint", bevel=0.0)  # 3 mm plate: a bevel is sub-pixel, 3x the vertices
            M.bx(-0.05, 0.05, H, H + 0.02, z0, z1, "gondola_paint", bevel=0.004)
            # end panels
            for ze, sgn in ((z1, 1), (z0, -1)):
                M.bx(-half + 0.02, half - 0.02, 0, H, ze, ze + sgn * 0.02, "gondola_paint", bevel=0.004)
        ec = g["endcap"]
        for key, ze, yaw in (("front", z1 + 0.02, 0), ("back", z0 - 0.02, 180)):
            sid = run["endcaps"].get(key)
            if not sid:
                continue
            with M.frame(mul(T(x, 0, ze), RY(yaw)), col=C.COL_FIX, zone=run["id"]):
                build_endcap(M, sid, half, ec, bh, run["faces"]["west"]["department"])


def build_endcap(M: Model, sid, half, ec, bh, dept):
    d, H = ec["depth"], ec["height"]
    ys = level_heights(bh, H - 0.25, ec["levels"])
    M.bx(-half, half, 0, bh, 0.0, d, "gondola_paint", bevel=0.003)
    M.bx(-half + 0.01, half - 0.01, 0.006, bh - 0.04, d - 0.012, d, "gondola_dark", bevel=0.002)
    M.bx(-half, half, bh - 0.042, bh, d, d + 0.012, "price_rail", bevel=0.002)
    M.bx(-half, half, bh, H, 0.0, 0.025, "gondola_back", bevel=0.002)
    for sx in (-1, 1):
        M.bx(sx * half - 0.025, sx * half + 0.025, 0, H, 0.0, 0.05, "gondola_paint", bevel=0.004)
    for y in ys[1:]:
        M.bx(-half + 0.03, half - 0.03, y - 0.022, y, 0.03, d - 0.06, "gondola_paint", bevel=0.002)
        M.bx(-half + 0.03, half - 0.03, y - 0.042, y + 0.004, d - 0.06, d - 0.048, "price_rail", bevel=0.002)
    M.bx(-half, half, H, H + 0.26, 0.0, 0.03, "gondola_paint", bevel=0.004)
    # origin = front of the upper boards (z = d - 0.06); the base deck runs to z = d (minus 1 cm)
    levels = [(ys[k], (ys[k + 1] - ys[k] - 0.022) if k + 1 < len(ys) else H - ys[k], -0.05 if k == 0 else 0.0,
               d - 0.035 if k == 0 else d - 0.09, (0.022, -0.021) if k == 0 else (0.012, -0.019)) for k in range(len(ys))]
    add_shelf(M, sid, "endcap", dept, (0, 0, d - 0.06), 0, 2 * half - 0.06, d - 0.09, levels)


# ----------------------------------------------------------------------------------------------
# wall units


def build_wall_units(M: Model):
    for u in M.layout["wallUnits"]:
        lo, hi = wall_local(u["wall"], *u["span"])
        n = max(1, round((hi - lo) / u["module"]))
        mod = (hi - lo) / n
        with M.frame(wall_frame(M.layout, u["wall"]), col=C.COL_FIX, zone=u["id"]):
            M.footprint(u["id"], lo - 0.05, hi + 0.05, 0, u["depth"] + 0.04, u["type"])
            fn = {"open_multideck": open_multideck, "door_cabinet": door_cabinet, "bread_rack": bread_rack,
                  "crate_wall": crate_wall}[u["type"]]
            fn(M, u, lo, hi, n, mod)


def crate_wall(M: Model, u, lo, hi, n, mod):
    """Market-style produce wall: an oak base with two stepped tiers of tilted wooden crates (front tier
    low, back tier raised), an oak back board with a green department header. Each module is a
    produce_table shelf (crate bins -> fruit piles, like the produce island)."""
    d = u["depth"]
    cw, ch, cd = u.get("crate", [0.4, 0.17, 0.44])
    tilt = u.get("tilt", 14)
    th = u.get("baseHeight", 0.62)
    step = u.get("tierStep", 0.3)
    sa, ca = math.sin(math.radians(tilt)), math.cos(math.radians(tilt))
    # back board and header (whole run)
    M.bx(lo, hi, 0, u["height"], 0.0, 0.03, "wood_veneer", bevel=0.004, seg=2)
    M.bx(lo, hi, u["height"] - 0.26, u["height"], 0.03, 0.05, "sign_panel", bevel=0.004)
    M.bx(lo + 0.02, hi - 0.02, u["height"] - 0.255, u["height"] - 0.235, 0.05, 0.054, "sign_accent", bevel=0)
    for k in range(n):
        x0 = lo + k * mod
        xm = x0 + mod / 2
        Lt = mod - 0.04
        with M.frame(T(xm, 0, 0)):
            M.bx(-Lt / 2 + 0.05, Lt / 2 - 0.05, 0, 0.08, 0.06, d - 0.06, "gondola_dark", bevel=0.003)
            M.bx(-Lt / 2, Lt / 2, 0.08, th, d - cd - 0.02, d, "wood_veneer", bevel=0.006, seg=2)       # front tier base
            M.bx(-Lt / 2, Lt / 2, 0.08, th + step, 0.03, d - cd - 0.02, "wood_veneer", bevel=0.006, seg=2)  # riser
            M.bx(-Lt / 2 - 0.004, Lt / 2 + 0.004, th, th + 0.02, d - cd - 0.02, d + 0.005, "plastic_dark", bevel=0.004)
            M.bx(-Lt / 2, Lt / 2, th - 0.06, th, d + 0.005, d + 0.02, "price_rail", bevel=0.002)
            ncr = int(Lt / cw + 1e-6)
            levels = []
            for tier in range(2):
                zc = d - cd / 2 - tier * (cd + 0.02) - 0.01
                ybase = th + 0.02 + tier * step
                if tier:
                    M.bx(-Lt / 2 - 0.004, Lt / 2 + 0.004, ybase - 0.02, ybase, zc - cd / 2 - 0.01, zc + cd / 2 + 0.01, "plastic_dark", bevel=0.004)
                yc = ybase + ch / 2 * ca + cd / 2 * sa + 0.002
                for i in range(ncr):
                    xc = -Lt / 2 + cw / 2 + i * cw + (Lt - ncr * cw) / 2
                    M.bx(xc - cw / 2 + 0.01, xc + cw / 2 - 0.01, ybase, ybase + cd * sa, zc - cd / 2, zc - cd / 2 + 0.05, "gondola_dark", bevel=0.002)
                    with M.frame(mul(T(xc, yc, zc), RX(tilt))):
                        crate(M, cw - 0.006, ch, cd - 0.004, seed=k * 53 + tier * 17 + i + 400)
                        M.bins.append({"shelf": f"{u['shelfPrefix']}{k + 1}", "level": tier + 1, "slot": i + 1,
                                       "m": [[round(v, 5) for v in row] for row in M._stack[-1]],
                                       "floorY": round(-ch / 2 + 0.008, 4), "size": [round(cw - 0.006 - 0.016, 4), round(ch, 4), round(cd - 0.004 - 0.016, 4)]})
                inset = d - (zc + cd / 2)
                levels.append((ybase, 0.25, inset, cd - 0.02, (0.03, th - 0.03 - ybase) if tier == 0 else None))
            add_shelf(M, f"{u['shelfPrefix']}{k + 1}", "produce_table", u["department"], (0, 0, d), 0, Lt, d, levels,
                      {"tilt": tilt, "slots": ncr, "crate": [cw, ch, cd]})


def open_multideck(M: Model, u, lo, hi, n, mod):
    d, h, lev = u["depth"], u["height"], u["levels"]
    deck = 0.47
    ys = level_heights(deck, h - 0.5, lev)
    for side, xe in ((-1, lo), (1, hi)):
        M.bx(xe, xe + side * 0.05, 0, h, 0, d, "chiller_body", bevel=0.006)
        M.bx(xe + side * 0.05, xe + side * 0.056, 0.5, h - 0.32, 0.12, d - 0.06, "glass", col=C.COL_GLASS, bevel=0.001)
    for i in range(n):
        a, b = lo + i * mod, lo + (i + 1) * mod
        M.bx(a, b, 0, h, 0.0, 0.06, "chiller_body", bevel=0.003)
        M.bx(a, b, deck, h - 0.3, 0.06, 0.1, "chiller_interior", bevel=0.003)
        M.bx(a, b, 0.06, deck - 0.02, 0.1, d - 0.05, "chiller_body", bevel=0.004)
        M.bx(a, b, 0.006, 0.06, 0.12, d - 0.06, "gondola_dark", bevel=0.002)
        M.bx(a + 0.003, b - 0.003, deck - 0.02, deck, 0.1, d - 0.08, "chiller_interior", bevel=0.002)
        M.bx(a, b, 0.06, 0.62, d - 0.08, d - 0.02, "chiller_trim", bevel=0.004)
        M.bx(a, b, 0.3, 0.36, d - 0.02, d + 0.01, "bumper", bevel=0.008)
        M.bx(a + 0.01, b - 0.01, 0.62, 0.63, d - 0.16, d - 0.08, "grille_dark", bevel=0.001)
        M.bx(a + 0.002, b - 0.002, 0.58, 0.62, d - 0.08, d - 0.07, "price_rail", bevel=0.001)
        if i > 0:
            M.bx(a - 0.004, a + 0.004, deck, h - 0.3, 0.1, 0.62, "chiller_interior", bevel=0.002)
        levels = []
        for k, y in enumerate(ys):
            if k > 0:
                sdep = 0.55 - 0.04 * k
                M.bx(a + 0.01, b - 0.01, y - 0.02, y, 0.1, 0.1 + sdep, "chiller_interior", bevel=0.002)
                M.bx(a + 0.01, b - 0.01, y - 0.045, y + 0.005, 0.1 + sdep, 0.112 + sdep, "price_rail", bevel=0.002)
                M.bx(a + 0.02, b - 0.02, y - 0.032, y - 0.02, 0.06 + sdep, 0.085 + sdep, "chiller_led", bevel=0, col=C.COL_EMIT)
            nxt = ys[k + 1] if k + 1 < len(ys) else h - 0.3
            if k == 0:  # deck: z 0.1 .. d - 0.08 (front lip at the price rail)
                levels.append((y, nxt - y - 0.025, 0.61 - (d - 0.09), d - 0.09 - 0.11, (0.02, 0.13)))
            else:
                sdep = 0.55 - 0.04 * k
                levels.append((y, nxt - y - 0.025, 0.61 - (0.1 + sdep), sdep - 0.01))
        # canopy with light
        M.bx(a, b, h - 0.3, h, 0.06, 0.78, "chiller_body", bevel=0.006)
        M.bx(a + 0.01, b - 0.01, h - 0.27, h - 0.03, 0.78, 0.795, "chiller_trim", bevel=0.003)
        M.bx(a + 0.03, b - 0.03, h - 0.306, h - 0.3, 0.55, 0.64, "chiller_led", bevel=0, col=C.COL_EMIT)
        add_shelf(M, f"{u['shelfPrefix']}{i + 1}", "open_chiller", u["department"], ((a + b) / 2, 0, 0.1 + 0.51), 0, mod - 0.02, 0.5, levels)


def door_cabinet(M: Model, u, lo, hi, n, mod):
    d, h, lev = u["depth"], u["height"], u["levels"]
    base, head = 0.22, 0.28
    ys = level_heights(base + 0.02, h - head - 0.4, lev)
    M.bx(lo, hi, 0, h, 0.0, 0.05, "chiller_interior", bevel=0.003)
    M.bx(lo, hi, h - head, h, 0.05, d, "chiller_body", bevel=0.006)
    M.bx(lo + 0.01, hi - 0.01, h - head + 0.03, h - 0.03, d, d + 0.012, "chiller_trim", bevel=0.003)
    M.bx(lo, hi, 0, base, 0.05, d - 0.02, "chiller_body", bevel=0.004)
    M.bx(lo, hi, 0.006, base - 0.02, d - 0.02, d, "gondola_dark", bevel=0.002)
    M.bx(lo, hi, base, base + 0.02, 0.05, d - 0.1, "chiller_interior", bevel=0.002)
    for side, xe in ((-1, lo), (1, hi)):
        M.bx(xe, xe + side * 0.05, 0, h, 0.0, d, "chiller_body", bevel=0.006)
    zf = d - 0.06  # door plane
    for i in range(n + 1):
        xb = lo + i * mod
        M.bx(xb - 0.025, xb + 0.025, base, h - head, zf - 0.02, d, "alu_frame", bevel=0.004)
        M.bx(xb - 0.01, xb + 0.01, base + 0.1, h - head - 0.05, zf - 0.035, zf - 0.02, "chiller_led", bevel=0, col=C.COL_EMIT)
    for i in range(n):
        a, b = lo + i * mod, lo + (i + 1) * mod
        for y in ys[1:]:
            M.bx(a + 0.012, b - 0.012, y - 0.02, y, 0.08, zf - 0.08, "chiller_interior", bevel=0.002)
            M.bx(a + 0.012, b - 0.012, y - 0.042, y + 0.004, zf - 0.08, zf - 0.068, "price_rail", bevel=0.002)
        # door leaf
        la, lb = a + 0.027, b - 0.027
        y0, y1 = base + 0.01, h - head - 0.01
        M.bx(la, la + 0.04, y0, y1, zf, zf + 0.04, "alu_frame", bevel=0.003)
        M.bx(lb - 0.04, lb, y0, y1, zf, zf + 0.04, "alu_frame", bevel=0.003)
        M.bx(la + 0.04, lb - 0.04, y0, y0 + 0.05, zf, zf + 0.04, "alu_frame", bevel=0.003)
        M.bx(la + 0.04, lb - 0.04, y1 - 0.05, y1, zf, zf + 0.04, "alu_frame", bevel=0.003)
        M.bx(la + 0.04, lb - 0.04, y0 + 0.05, y1 - 0.05, zf + 0.015, zf + 0.025, "glass", col=C.COL_GLASS, bevel=0.001)
        hxp = lb - 0.07 if i % 2 == 0 else la + 0.07
        M.bx(hxp - 0.012, hxp + 0.012, 0.85, 1.55, zf + 0.07, zf + 0.09, "chrome", bevel=0.006, seg=2)
        for hy in (0.9, 1.5):
            M.bx(hxp - 0.008, hxp + 0.008, hy - 0.01, hy + 0.01, zf + 0.04, zf + 0.07, "chrome", bevel=0.003)
        # origin = front edge of the wire shelves (zf - 0.08); the floor deck reaches zf - 0.1 too
        levels = [(ys[k], ((ys[k + 1] if k + 1 < len(ys) else h - head) - ys[k] - 0.025), 0.0, zf - 0.08 - 0.09, None if k == 0 else (0.012, -0.019))
                  for k in range(len(ys))]
        add_shelf(M, f"{u['shelfPrefix']}{i + 1}", "door_chiller", u["department"], ((a + b) / 2, 0, zf - 0.08), 0, mod - 0.03, zf - 0.17, levels)


def bread_rack(M: Model, u, lo, hi, n, mod):
    d, h, lev = u["depth"], u["height"], u["levels"]
    tilt = 15
    ys = [0.32 + k * (h - 0.5) / lev for k in range(lev)]
    for i in range(n + 1):
        xb = lo + i * mod
        M.bx(xb - 0.02, xb + 0.02, 0, h, 0.02, d, "gondola_dark", bevel=0.004)
    for i in range(n):
        a, b = lo + i * mod, lo + (i + 1) * mod
        M.bx(a, b, 0.1, h, 0.0, 0.018, "wood_veneer", bevel=0.003)
        M.bx(a + 0.02, b - 0.02, 0, 0.1, 0.04, d - 0.02, "gondola_dark", bevel=0.003)
        M.bx(a, b, h - 0.12, h, 0.018, 0.06, "wood_veneer", bevel=0.004)
        sdep = d - 0.06
        for y in ys:
            with M.frame(mul(T((a + b) / 2, y, 0.03 + sdep / 2), RX(tilt))):
                M.box((0, 0, 0), (mod - 0.05, 0.018, sdep), "wood_veneer", bevel=0.003)
                M.box((0, 0.025, sdep / 2 + 0.006), (mod - 0.05, 0.05, 0.012), "chrome", bevel=0.004)
        levels = [tilted_level(y, 0.03 + sdep / 2, sdep, tilt, d) for y in ys]
        add_shelf(M, f"{u['shelfPrefix']}{i + 1}", "bread_rack", u["department"], ((a + b) / 2, 0, d), 0, mod - 0.05, sdep - 0.02, levels, {"tilt": tilt})


# ----------------------------------------------------------------------------------------------
# produce island, bread island


def build_produce(M: Model):
    p = M.layout.get("produceIsland")
    if not p:
        return
    th = p["tableHeight"]
    cw, ch, cd = p["crate"]
    tilt = p["tilt"]
    for ti, t in enumerate(p["tables"]):
        cx, cz = t["center"]
        sx, sz = t["size"]
        yaw = -90 if t["facing"] == "west" else 90 if t["facing"] == "east" else 0 if t["facing"] == "south" else 180
        Lt, Dt = (sz, sx) if yaw in (90, -90) else (sx, sz)
        with M.frame(mul(T(cx, 0, cz), RY(yaw)), col=C.COL_FIX, zone="produce_island"):
            M.footprint(f"PT{ti + 1}", -Lt / 2, Lt / 2, -Dt / 2, Dt / 2 + 0.02, "produce_table")
            M.bx(-Lt / 2 + 0.06, Lt / 2 - 0.06, 0, 0.08, -Dt / 2 + 0.06, Dt / 2 - 0.06, "gondola_dark", bevel=0.003)
            M.bx(-Lt / 2, Lt / 2, 0.08, th, -Dt / 2, Dt / 2, "wood_veneer", bevel=0.006, seg=2)
            M.bx(-Lt / 2 - 0.005, Lt / 2 + 0.005, th, th + 0.02, -Dt / 2 - 0.005, Dt / 2 + 0.005, "plastic_dark", bevel=0.004)
            M.bx(-Lt / 2, Lt / 2, th - 0.06, th, Dt / 2 + 0.005, Dt / 2 + 0.02, "price_rail", bevel=0.002)
            ncr = int(Lt / cw + 1e-6)
            levels = []
            for tier in range(p["tiers"]):
                zc = Dt / 2 - cd / 2 - tier * cd - 0.01
                ybase = th + 0.02 + tier * 0.2
                if tier > 0:
                    M.bx(-Lt / 2, Lt / 2, th + 0.02, ybase, zc - cd / 2, zc + cd / 2, "wood_veneer", bevel=0.004)
                sa = math.sin(math.radians(tilt))
                ca = math.cos(math.radians(tilt))
                yc = ybase + ch / 2 * ca + cd / 2 * sa + 0.002
                for i in range(ncr):
                    xc = -Lt / 2 + cw / 2 + i * cw + (Lt - ncr * cw) / 2
                    M.bx(xc - cw / 2 + 0.01, xc + cw / 2 - 0.01, ybase, ybase + 2 * cd / 2 * sa, zc - cd / 2, zc - cd / 2 + 0.05, "gondola_dark", bevel=0.002)
                    with M.frame(mul(T(xc, yc, zc), RX(tilt))):
                        crate(M, cw - 0.006, ch, cd - 0.004, seed=ti * 97 + tier * 13 + i)
                        M.bins.append({"shelf": f"{p['shelfPrefix']}{ti + 1}", "level": tier + 1, "slot": i + 1,
                                       "m": [[round(v, 5) for v in row] for row in M._stack[-1]],
                                       "floorY": round(-ch / 2 + 0.008, 4), "size": [round(cw - 0.006 - 0.016, 4), round(ch, 4), round(cd - 0.004 - 0.016, 4)]})
                levels.append((ybase, 0.25, 0.01 + tier * cd, cd - 0.02, (0.03, th - 0.03 - ybase) if tier == 0 else None))
            add_shelf(M, f"{p['shelfPrefix']}{ti + 1}", "produce_table", p["department"], (0, 0, Dt / 2), 0, Lt, Dt, levels,
                      {"tilt": tilt, "slots": ncr, "crate": [cw, ch, cd]})


def tilted_level(y, zc, sdep, tilt, z_origin, thick=0.018, lip=0.012):
    """Level entry for a board of depth sdep centred at (y, zc), tilted `tilt` deg (front down), with a
    front lip of `lip` m. Returns (y_front_top, clearance, inset, usable_depth) measured at the lip."""
    s, c = math.sin(math.radians(tilt)), math.cos(math.radians(tilt))
    # point on the top surface just behind the lip (local z = sdep/2 - lip, y = thick/2)
    lz, ly = sdep / 2 - lip, thick / 2
    yf = y + c * ly - s * lz
    zf = zc + s * ly + c * lz
    return (yf, 0.3, z_origin - zf, sdep - lip - 0.01, (lip + 0.002, 0.02))


def crate(M: Model, w, h, d, seed=0):
    """Slatted wooden produce crate (lug box), front at +z: solid back end board, low front board, two side
    slats per side with a gap, square corner posts and three floor slats with gaps. Every other crate carries
    a kraft-paper liner (floor + back wall, standing a little proud of the back board). Inner size matches the
    old solid crate (8 mm walls) so the fruit piles keep their fit."""
    t, te, post = 0.008, 0.012, 0.018
    r = (seed * 2654435761) & 0xFFFFFFFF
    mat = "crate_wood" if (r >> 3) % 3 else "crate_wood_b"
    jig = lambda k: ((r >> k) % 7 - 3) * 0.0006  # mm-scale hand-assembly irregularity
    # end boards
    M.box((0, jig(1), -(d / 2 - te / 2)), (w, h, te), mat, bevel=0.002)
    fh = h * 0.6
    M.box((0, -h / 2 + fh / 2 + jig(2), d / 2 - te / 2), (w, fh, te), mat, bevel=0.002)
    # side slats: low + high board, open gap between
    sh = (h - 0.04) / 2
    for s_ in (-1, 1):
        x = s_ * (w / 2 - t / 2)
        M.box((x, -h / 2 + sh / 2, jig(4)), (t, sh, d - 2 * te), mat, bevel=0.0015)
        M.box((x, h / 2 - sh / 2 + jig(5) * 0.5, jig(6)), (t, sh, d - 2 * te), mat, bevel=0.0015)
        for zs in (-1, 1):
            z = zs * (d / 2 - te - post / 2)
            ph = h if zs < 0 else max(fh, h - 0.02)
            M.box((s_ * (w / 2 - t - post / 2), -h / 2 + ph / 2, z), (post, ph, post), mat, bevel=0.002)
    # floor slats
    inner = w - 2 * t
    n, gap = 3, 0.014
    sw = (inner - (n - 1) * gap) / n
    for i in range(n):
        x = -inner / 2 + sw / 2 + i * (sw + gap)
        M.box((x, -h / 2 + t / 2, 0), (sw, t, d - 2 * te), mat, bevel=0.0015)
    # kraft liner on every other crate
    if (r >> 9) & 1:
        lt = 0.0012
        M.box((0, -h / 2 + t + lt / 2, 0.006), (inner - 0.006, lt, d - 2 * te - 0.016), "kraft_liner", bevel=0.0004)
        M.box((0, 0.012, -(d / 2 - te - lt / 2 - 0.0006)), (inner - 0.01, h + 0.006, lt), "kraft_liner", bevel=0.0004,
              rot=RX(-3))


def build_bread_island(M: Model):
    b = M.layout.get("breadIsland")
    if not b:
        return
    d, h, lev, tilt = b["depth"], b["height"], b["levels"], b["tilt"]
    ys = [0.3 + k * (h - 0.42) / lev for k in range(lev)]
    for ri, r in enumerate(b["racks"]):
        cx, cz = r["center"]
        L = r["length"]
        with M.frame(mul(T(cx, 0, cz), RY(r["yaw"])), col=C.COL_FIX, zone="bread_island"):
            M.footprint(f"BI{ri + 1}", -L / 2 - 0.03, L / 2 + 0.03, -d / 2, d / 2, "bread_rack")
            for xe in (-L / 2, 0.0, L / 2):
                for ze in (-d / 2 + 0.02, 0.0, d / 2 - 0.02):
                    M.bx(xe - 0.02, xe + 0.02, 0, h if ze == 0.0 else 0.12 + (h - 0.12) * 0.25, ze - 0.02, ze + 0.02, "gondola_dark", bevel=0.004)
                M.bx(xe - 0.02, xe + 0.02, 0.06, 0.1, -d / 2, d / 2, "gondola_dark", bevel=0.004)
            M.bx(-L / 2, L / 2, 0.12, h, -0.009, 0.009, "wood_veneer", bevel=0.003)
            M.bx(-L / 2 - 0.02, L / 2 + 0.02, h, h + 0.03, -0.05, 0.05, "wood_veneer", bevel=0.005)
            sdep = d / 2 - 0.05
            for side in (1, -1):
                for y in ys:
                    with M.frame(mul(mul(T(0, y, side * (0.015 + sdep / 2)), RY(0 if side > 0 else 180)), RX(tilt))):
                        M.box((0, 0, 0), (L - 0.06, 0.018, sdep), "wood_veneer", bevel=0.003)
                        M.box((0, 0.025, sdep / 2 + 0.006), (L - 0.06, 0.05, 0.012), "chrome", bevel=0.004)
                levels = [tilted_level(y, 0.015 + sdep / 2, sdep, tilt, d / 2) for y in ys]
                sid = f"{b['shelfPrefix']}{2 * ri + (1 if side > 0 else 2)}"
                add_shelf(M, sid, "bread_rack", b["department"], (0, 0, side * (d / 2)), 0 if side > 0 else 180, L - 0.06, sdep - 0.02, levels, {"tilt": tilt})


# ----------------------------------------------------------------------------------------------
# checkouts


def build_checkouts(M: Model):
    c = M.layout["checkouts"]
    cl, cwid, chh = c["counter"]["length"], c["counter"]["width"], c["counter"]["height"]
    z0, z1 = c["z"]
    zc = (z0 + z1) / 2
    hl, hw = cl / 2, cwid / 2
    flip = 1 if c.get("cashierSide", "west") == "west" else -1
    lanes = c["lanes"]
    for li, lane in enumerate(lanes):
        with M.frame(mul(T(lane["x"], 0, zc), RY(0 if flip > 0 else 180)), col=C.COL_FIX, zone="checkouts"):
            M.footprint(lane["id"], -hw - 0.7, hw, -hl, hl, "checkout")
            M.bx(-hw + 0.03, hw - 0.03, 0, 0.1, -hl + 0.03, hl - 0.03, "gondola_dark", bevel=0.003)
            M.bx(-hw, hw, 0.1, chh - 0.02, -hl, hl, "checkout_body", bevel=0.006, seg=2)
            M.bx(-hw - 0.01, hw + 0.01, chh - 0.02, chh, -hl - 0.01, hl + 0.01, "brushed_steel", bevel=0.004)
            # belt section
            M.bx(-0.06, 0.4, chh - 0.004, chh + 0.006, -hl + 0.03, 0.05, "rubber_belt", bevel=0.003)
            for xg in (-0.08, 0.42):
                M.bx(xg - 0.012, xg + 0.012, chh, chh + 0.04, -hl + 0.02, 0.06, "brushed_steel", bevel=0.004)
            M.cyl((0.17, chh, 0.05), 0.02, 0.46, "brushed_steel", axis="x", seg=12)
            M.cyl((0.17, chh, -hl + 0.03), 0.02, 0.46, "brushed_steel", axis="x", seg=12)
            # order divider stick lying on the belt
            M.box((0.17, chh + 0.025, -0.45), (0.38, 0.04, 0.04), "plastic_dark", bevel=0.006, rot=RY(8))
            # flatbed scanner + tower
            M.bx(0.0, 0.36, chh - 0.002, chh + 0.004, 0.12, 0.44, "plastic_dark", bevel=0.003)
            M.bx(0.03, 0.33, chh + 0.004, chh + 0.006, 0.15, 0.41, "glass_dark", bevel=0.001, col=C.COL_GLASS)
            M.bx(-0.22, -0.04, chh, chh + 0.24, 0.16, 0.4, "plastic_dark", bevel=0.01, seg=2)
            M.bx(-0.04, -0.034, chh + 0.04, chh + 0.2, 0.19, 0.37, "glass_dark", bevel=0.002, col=C.COL_GLASS)
            # cashier monitor and customer display
            M.cyl((-0.33, chh + 0.2, 0.65), 0.018, 0.4, "brushed_steel", seg=10)
            with M.frame(mul(T(-0.33, chh + 0.42, 0.65), RY(-90))):
                M.box((0, 0, 0), (0.36, 0.26, 0.035), "plastic_dark", bevel=0.006)
                M.box((0, 0.005, 0.018), (0.32, 0.2, 0.002), "screen_glow", bevel=0, col=C.COL_EMIT)
            with M.frame(mul(mul(T(-0.33, chh + 0.66, 0.65), RY(90)), RX(-8))):
                M.box((0, 0, 0), (0.24, 0.15, 0.03), "plastic_dark", bevel=0.006)
                M.box((0, 0.004, 0.0155), (0.21, 0.12, 0.002), "screen_glow", bevel=0, col=C.COL_EMIT)
            M.bx(-0.42, -0.14, chh, chh + 0.025, 0.72, 0.86, "plastic_dark", bevel=0.004)
            # card terminal (customer side)
            M.cyl((0.4, chh + 0.08, 0.5), 0.012, 0.16, "brushed_steel", seg=8)
            with M.frame(mul(mul(T(0.4, chh + 0.18, 0.5), RY(90)), RX(-35))):
                M.box((0, 0, 0), (0.08, 0.16, 0.035), "plastic_dark", bevel=0.008, seg=2)
                M.box((0, 0.035, 0.018), (0.06, 0.06, 0.002), "screen_glow", bevel=0, col=C.COL_EMIT)
            # bagging end rail
            M.tube((-hw + 0.05, chh + 0.25, hl - 0.03), (hw - 0.05, chh + 0.25, hl - 0.03), 0.01, "chrome")
            for xs in (-hw + 0.05, hw - 0.05):
                M.tube((xs, chh, hl - 0.03), (xs, chh + 0.25, hl - 0.03), 0.01, "chrome")
            # lane light pole with number
            M.cyl((hw - 0.05, chh + 0.7, -hl + 0.05), 0.025, 1.4, "brushed_steel", seg=12)
            with M.frame(T(hw - 0.05, chh + 1.5, -hl + 0.05), col=C.COL_PROPS, zone="checkout_signs"):
                M.box((0, 0, 0), (0.24, 0.24, 0.24), "sign_panel", bevel=0.01, seg=2)
                for yaw in (0, 90, 180, 270):
                    with M.frame(RY(yaw)):
                        M.text((0, 0, 0.1215), str(li + 1), 0.15, "sign_text")
            # cashier chair
            with M.frame(T(-hw - 0.4, 0, 0.55), col=C.COL_PROPS, zone="checkouts_props"):
                M.cyl((0, 0.015, 0), 0.26, 0.03, "gondola_dark", seg=16)
                M.cyl((0, 0.3, 0), 0.025, 0.55, "chrome", seg=10)
                M.cyl((0, 0.6, 0), 0.21, 0.07, "seat_fabric", seg=20)
                M.box((-0.19, 0.85, 0), (0.05, 0.34, 0.36), "seat_fabric", bevel=0.02, seg=2)
            # lane barrier towards the next cashier
            if li < len(lanes) - 1:
                bx = hw + (abs(lanes[li + 1]["x"] - lane["x"]) - cwid - 0.7)
                for y in (0.45, 0.9):
                    M.tube((bx, y, -hl), (bx, y, hl - 0.6), 0.016, "chrome", col=C.COL_PROPS, zone="checkouts_props")
                for zz in (-hl, hl - 0.6):
                    M.tube((bx, 0.0, zz), (bx, 0.92, zz), 0.022, "chrome", col=C.COL_PROPS, zone="checkouts_props")


# ----------------------------------------------------------------------------------------------
# ceiling, wall details, floor markings, signs


def build_ceiling(M: Model):
    c = M.layout["ceiling"]
    H = M.layout["hall"]["height"]
    ll = c["lightLines"]
    w, hh = ll["profile"]
    y = ll["y"]
    with M.frame(col=C.COL_FIX, zone="lights"):
        for line in ll["lines"]:
            (xa, za), (xb, zb) = line["from"], line["to"]
            if abs(za - zb) > abs(xa - xb):
                x0, x1, z0, z1 = xa - w / 2, xa + w / 2, min(za, zb), max(za, zb)
                pts = [(xa, z) for z in frange(z0 + 0.3, z1 - 0.3, 2.4)]
            else:
                x0, x1, z0, z1 = min(xa, xb), max(xa, xb), za - w / 2, za + w / 2
                pts = [(x, za) for x in frange(x0 + 0.3, x1 - 0.3, 2.4)]
            M.bx(x0, x1, y, y + hh, z0, z1, "light_housing", bevel=0.004)
            M.bx(x0 + 0.008, x1 - 0.008, y - 0.004, y, z0 + 0.008, z1 - 0.008, "led_diffuser", bevel=0, col=C.COL_EMIT)
            for px, pz in pts:
                M.cyl((px, (y + hh + H) / 2, pz), 0.0015, H - y - hh, "chrome", seg=6)
    with M.frame(col=C.COL_ARCH, zone="ceiling_vents"):
        s = c["diffusers"]["size"]
        for x, z in c["diffusers"]["positions"]:
            for k, f in enumerate((1.0, 0.8, 0.6, 0.4, 0.2)):
                hs = s * f / 2
                M.bx(x - hs, x + hs, H - 0.012 * (k + 1), H - 0.012 * k, z - hs, z + hs, "grille_dark", bevel=0.002)


def frange(a, b, step):
    out = []
    v = a
    while v <= b + 1e-6:
        out.append(v)
        v += step
    return out or [(a + b) / 2]


def build_wall_details(M: Model):
    wd = M.layout.get("wallDetails", {})
    for g in wd.get("returnGrilles", []):
        c = wall_local(g["wall"], g["center"])
        gw, gh = g["size"]
        y = g["y"]
        with M.frame(wall_frame(M.layout, g["wall"]), col=C.COL_ARCH, zone="wall_details"):
            M.bx(c - gw / 2, c + gw / 2, y - gh / 2, y + gh / 2, 0, 0.004, "grille_dark", bevel=0)
            for x0, x1, y0, y1 in ((c - gw / 2, c + gw / 2, y + gh / 2 - 0.03, y + gh / 2), (c - gw / 2, c + gw / 2, y - gh / 2, y - gh / 2 + 0.03),
                                   (c - gw / 2, c - gw / 2 + 0.03, y - gh / 2, y + gh / 2), (c + gw / 2 - 0.03, c + gw / 2, y - gh / 2, y + gh / 2)):
                M.bx(x0, x1, y0, y1, 0, 0.025, "vent_grille", bevel=0.003)
            n = 7
            for i in range(n):
                yy = y - gh / 2 + 0.03 + (i + 0.5) * (gh - 0.06) / n
                M.box((c, yy, 0.014), (gw - 0.06, 0.004, 0.026), "vent_grille", bevel=0.001, rot=RX(-35))
    for e in wd.get("fireExtinguishers", []):
        c = wall_local(e["wall"], e["center"])
        with M.frame(wall_frame(M.layout, e["wall"]), col=C.COL_PROPS, zone="wall_details"):
            M.bx(c - 0.06, c + 0.06, 0.95, 1.1, 0, 0.012, "gondola_dark", bevel=0.002)
            M.bx(c - 0.02, c + 0.02, 1.0, 1.04, 0.012, 0.09, "gondola_dark", bevel=0.002)
            M.cyl((c, 0.85, 0.1), 0.075, 0.5, "extinguisher_red", seg=24)
            M.cyl((c, 1.115, 0.1), 0.06, 0.03, "extinguisher_red", seg=20)
            M.cyl((c, 1.15, 0.1), 0.018, 0.05, "gondola_dark", seg=10)
            M.box((c, 1.19, 0.11), (0.03, 0.04, 0.12), "chrome", bevel=0.005)
            M.box((c, 1.235, 0.08), (0.025, 0.012, 0.13), "extinguisher_red", bevel=0.004, rot=RX(-12))
            M.tube((c + 0.03, 1.17, 0.14), (c + 0.085, 0.7, 0.16), 0.009, "rubber_black")
            M.bx(c - 0.11, c + 0.11, 1.75, 2.05, 0, 0.004, "extinguisher_red", bevel=0.002)
            M.text((c, 1.95, 0.0045), "O'T", 0.06, "sign_text")
            M.text((c, 1.85, 0.0045), "O'CHIRGICH", 0.03, "sign_text", max_width=0.19)
            M.footprint(f"ext@{e['wall']}{e['center']}", c - 0.12, c + 0.12, 0, 0.2, "wall_prop")


def build_floor_markings(M: Model):
    fm = M.layout.get("floorMarkings", {})
    dw = fm.get("width", 0.08)
    with M.frame(col=C.COL_PROPS, zone="floor_marks"):
        for it in fm.get("items", []):
            (xa, za), (xb, zb) = it["from"], it["to"]
            w = it.get("width", dw)
            L = math.hypot(xb - xa, zb - za)
            ang = math.degrees(math.atan2(-(zb - za), xb - xa))
            with M.frame(mul(T((xa + xb) / 2, 0, (za + zb) / 2), RY(ang))):
                if it["kind"] == "hatched":
                    n = max(2, int(L / 0.1))
                    seg = L / n
                    for i in range(n):
                        M.box((-L / 2 + (i + 0.5) * seg, 0.0012, 0), (seg - 0.002, 0.0016, w), "safety_yellow" if i % 2 == 0 else "safety_black", bevel=0)
                else:
                    M.box((0, 0.0012, 0), (L, 0.0016, w), "safety_yellow", bevel=0)


def hang_jitter(i: int, salt: int, pitch: float = 0.7, yaw: float = 1.5, roll: float = 0.5):
    """Real hanging signs never hang dead level: the two drop wires differ by a few mm and the panel
    turns a little on them (deterministic per item: ~1.5 deg yaw, ~0.5 deg roll, ~0.7 deg pitch).
    Thin banners only roll in their own plane: tilting the face (pitch) or turning it (yaw) under the LED
    line gave grazing light, and the title strip standing 3 mm proud of it threw long shadows / a hard
    light edge across the print."""
    def h(k):
        v = math.sin((i + 1) * 12.9898 + k * 78.233 + salt * 37.719) * 43758.5453
        return (v - math.floor(v)) * 2 - 1
    return mul(mul(RY(yaw * h(1)), RZ(roll * h(2))), RX(pitch * h(3)))


def build_signs(M: Model):
    s = M.layout["signs"]
    sx, sy, sz = s["size"]
    yc = s["bottomY"] + sy / 2
    H = M.layout["hall"]["height"]
    depts = {d["id"]: d for d in M.layout["departments"]}
    for i, it in enumerate(s["items"]):
        d = depts[it["department"]]
        x, z = it["pos"]
        with M.frame(mul(mul(T(x, yc, z), RY(it.get("yaw", 0))), hang_jitter(i, 11)), col=C.COL_PROPS, zone="signs"):
            # lightbox: green face, dark frame, back-lit brand-yellow letters (soft glow)
            M.box((0, 0, 0), (sx, sy, sz), "sign_panel", bevel=0.006, seg=2)
            M.box((0, sy / 2 + 0.012, 0), (sx + 0.02, 0.024, sz + 0.012), "plastic_dark", bevel=0.004)
            M.box((0, -sy / 2 - 0.012, 0), (sx + 0.02, 0.024, sz + 0.012), "plastic_dark", bevel=0.004)
            M.box((0, -sy / 2 + 0.035, 0), (sx - 0.12, 0.018, sz + 0.004), "sign_accent", bevel=0.002)
            for yaw in (0, 180):
                with M.frame(RY(yaw)):
                    M.text((0, sy * 0.1, sz / 2 + 0.004), d["name"]["uz"].upper(), sy * 0.36, "sign_glow", max_width=sx - 0.24)
                    M.text((0, -sy * 0.24, sz / 2 + 0.004), d["name"]["ru"], sy * 0.13, "sign_text", max_width=sx - 0.4)
            for cxs in (-sx / 2 + 0.15, sx / 2 - 0.15):
                M.cyl((cxs, (sy / 2 + (H - yc)) / 2, 0), 0.0015, H - yc - sy / 2, "chrome", seg=6)
                M.cyl((cxs, sy / 2 + 0.01, 0), 0.006, 0.02, "chrome", seg=8)


# ----------------------------------------------------------------------------------------------
# carts and baskets


def cart(M: Model):
    """Shopping cart, local: length along Z (handle at -Z), width X, wheels on the floor."""
    tr = 0.011
    for x in (-0.2, 0.2):
        for z in (-0.36, 0.38):
            M.cyl((x, 0.055, z), 0.05, 0.028, "rubber_black", axis="x", seg=14)
            M.box((x, 0.11, z), (0.04, 0.06, 0.05), "chrome", bevel=0.004)
        M.tube((x, 0.14, -0.42), (x, 0.14, 0.44), tr, "chrome")
        M.tube((x, 0.14, -0.42), (x * 1.15, 0.93, -0.5), tr, "chrome")
    M.tube((-0.2, 0.14, 0.44), (0.2, 0.14, 0.44), tr, "chrome")
    M.box((0, 0.2, 0.03), (0.4, 0.006, 0.72), "wire_mesh", bevel=0)
    # basket
    yb, yt = 0.5, 0.92
    M.box((0, yb, 0.0), (0.48, 0.006, 0.88), "wire_mesh", bevel=0)
    for s in (-1, 1):
        M.box((s * 0.26, (yb + yt) / 2, 0.0), (0.006, yt - yb, 0.92), "wire_mesh", bevel=0)
    M.box((0, (yb + yt) / 2, 0.46), (0.52, yt - yb, 0.006), "wire_mesh", bevel=0)
    M.box((0, (yb + yt) / 2 + 0.02, -0.46), (0.52, yt - yb - 0.04, 0.006), "wire_mesh", bevel=0)
    for (a, b) in (((-0.26, yt, -0.46), (0.26, yt, -0.46)), ((-0.26, yt, 0.46), (0.26, yt, 0.46)),
                   ((-0.26, yt, -0.46), (-0.26, yt, 0.46)), ((0.26, yt, -0.46), (0.26, yt, 0.46)),
                   ((-0.26, yb, -0.46), (-0.26, yb, 0.46)), ((0.26, yb, -0.46), (0.26, yb, 0.46))):
        M.tube(a, b, 0.006, "chrome")
    # handle
    M.tube((-0.25, 1.0, -0.55), (0.25, 1.0, -0.55), 0.017, "plastic_grip", seg=12)
    for s in (-1, 1):
        M.tube((s * 0.26, yt, -0.46), (s * 0.25, 1.0, -0.55), 0.01, "chrome")


def basket(M: Model):
    """Hand basket, local: centred on X/Z, bottom at y=0."""
    w, h, d = 0.45, 0.25, 0.32
    M.box((0, 0.006, 0), (w - 0.03, 0.012, d - 0.03), "basket_plastic", bevel=0.004)
    for s in (-1, 1):
        M.box((s * (w / 2 - 0.004), h / 2, 0), (0.008, h - 0.03, d), "basket_slots", bevel=0.002)
        M.box((0, h / 2, s * (d / 2 - 0.004)), (w, h - 0.03, 0.008), "basket_slots", bevel=0.002)
        M.box((s * (w / 2 - 0.006), h - 0.015, 0), (0.014, 0.03, d + 0.004), "basket_plastic", bevel=0.004)
        M.box((0, h - 0.015, s * (d / 2 - 0.006)), (w + 0.004, 0.03, 0.014), "basket_plastic", bevel=0.004)
        M.box((s * (w / 2 - 0.006), 0.015, 0), (0.014, 0.03, d), "basket_plastic", bevel=0.004)
        M.tube((-0.16, h + 0.004, s * 0.11), (0.16, h + 0.004, s * 0.11), 0.007, "plastic_grip", seg=8)


def build_carts_baskets(M: Model):
    c = M.layout.get("carts", {})
    with M.frame(col=C.COL_PROPS, zone="carts"):
        cor = c.get("corral")
        if cor:
            (x0, x1), (z0, z1) = cor["rect"]["x"], cor["rect"]["z"]
            rows, per = cor["rows"], cor["perRow"]
            M.footprint("cart_corral", x0, x1, z0, z1, "carts")
            for r in range(rows):
                zr = z0 + (r + 0.5) * (z1 - z0) / rows
                for i in range(per):
                    xc = x0 + 0.55 + i * 0.26
                    with M.frame(mul(T(xc, 0.002 * i, zr), RY(cor.get("yaw", 90)))):
                        cart(M)
            for zr in (z0, z1):
                M.tube((x0, 0.85, zr), (x1, 0.85, zr), 0.02, "brushed_steel", seg=10)
                for xr in (x0, x1):
                    M.tube((xr, 0, zr), (xr, 0.86, zr), 0.025, "brushed_steel", seg=10)
        for i, lc in enumerate(c.get("loose", [])):
            x, z = lc["pos"]
            with M.frame(mul(T(x, 0, z), RY(lc.get("yaw", 0)))):
                cart(M)
            M.footprint(f"cart{i}", x - 0.5, x + 0.5, z - 0.5, z + 0.5, "cart")
    b = M.layout.get("baskets", {})
    with M.frame(col=C.COL_PROPS, zone="baskets"):
        for i, st in enumerate(b.get("stacks", [])):
            x, z = st["pos"]
            with M.frame(mul(T(x, 0, z), RY(st.get("yaw", 0)))):
                M.box((0, 0.03, 0), (0.5, 0.06, 0.37), "gondola_dark", bevel=0.006)
                for k in range(st["count"]):
                    with M.frame(T(0, 0.06 + 0.035 * k, 0)):
                        basket(M)
            M.footprint(f"baskets{i}", x - 0.25, x + 0.25, z - 0.19, z + 0.19, "baskets")
        for lb in b.get("loose", []):
            x, z = lb["pos"]
            with M.frame(mul(T(x, 0, z), RY(lb.get("yaw", 0)))):
                basket(M)


def build_helpers(M: Model):
    L = M.layout
    sp = L["spawn"]
    M.helper("SPAWN", tuple(sp["pos"]), yaw=yaw_to(sp["pos"], sp["target"]), props={"havas_kind": "spawn"})
    for v in L["cameras"]["views"]:
        M.helper(f"CAM_{v['id']}", tuple(v["pos"]), yaw=yaw_to(v["pos"], v["target"]), props={"havas_kind": "camera", "havas_target": v["target"]})


def yaw_to(p, t):
    """Yaw (deg) so that local +Z points from p towards t (horizontal)."""
    return math.degrees(math.atan2(t[0] - p[0], t[2] - p[2]))


# ----------------------------------------------------------------------------------------------


# ----------------------------------------------------------------------------------------------
# ceiling structure and devices, track spots, ducts, banners (detail density, CLAUDE.md §2 rule 9)


def build_ceiling_grid(M: Model):
    """Exposed 24 mm T-bar grid of the 600 mm lay-in ceiling, aligned with the tile texture (origin = hall corner)."""
    h = M.layout["hall"]
    W, D, H = h["width"], h["depth"], h["height"]
    g = h.get("ceilingGrid", 0.6)
    hx, hz = W / 2, D / 2
    bw, bh = 0.024, 0.012
    with M.frame(col=C.COL_ARCH, zone="ceiling_grid"):
        nx = int(round(W / g))
        for i in range(1, nx):
            x = -hx + i * g
            M.bx(x - bw / 2, x + bw / 2, H - bh, H, -hz, hz, "tbar", bevel=0.002)
        nz = int(round(D / g))
        for i in range(1, nz):
            z = -hz + i * g
            M.bx(-hx, hx, H - bh, H, z - bw / 2, z + bw / 2, "tbar", bevel=0.002)
        # perimeter wall angle
        for (x0, x1, z0, z1) in ((-hx, hx, -hz, -hz + 0.024), (-hx, hx, hz - 0.024, hz), (-hx, -hx + 0.024, -hz, hz), (hx - 0.024, hx, -hz, hz)):
            M.bx(x0, x1, H - 0.02, H, z0, z1, "tbar", bevel=0.002)


def _grid_points(M: Model, pitch_x, pitch_z, ox=0.0, oz=0.0, margin=1.0):
    h = M.layout["hall"]
    hx, hz = h["width"] / 2, h["depth"] / 2
    g = h.get("ceilingGrid", 0.6)
    pts = []
    x = -hx + margin + ox
    while x < hx - margin + 1e-6:
        z = -hz + margin + oz
        while z < hz - margin + 1e-6:
            # snap to a tile centre
            sx = -hx + (math.floor((x + hx) / g) + 0.5) * g
            sz = -hz + (math.floor((z + hz) / g) + 0.5) * g
            pts.append((sx, sz))
            z += pitch_z
        x += pitch_x
    return pts


def _clear_of_lines(M: Model, x, z, d=0.35):
    for line in M.layout["ceiling"]["lightLines"]["lines"]:
        (xa, za), (xb, zb) = line["from"], line["to"]
        if min(xa, xb) - d <= x <= max(xa, xb) + d and min(za, zb) - d <= z <= max(za, zb) + d:
            return False
    for xd, zd in M.layout["ceiling"]["diffusers"]["positions"]:
        if abs(x - xd) < 0.6 and abs(z - zd) < 0.6:
            return False
    v = M.layout.get("vestibule")
    if v and v["rect"]["x"][0] - 0.2 <= x <= v["rect"]["x"][1] + 0.2 and v["rect"]["z"][0] - 0.2 <= z <= v["rect"]["z"][1] + 0.2:
        return False
    return True


def build_ceiling_devices(M: Model):
    """Sprinkler heads, smoke detectors, CCTV domes, emergency exit signs."""
    c = M.layout["ceiling"]
    H = M.layout["hall"]["height"]
    dev = c.get("devices", {})
    with M.frame(col=C.COL_FIX, zone="ceiling_devices"):
        sp = dev.get("sprinklerPitch", 3.0)
        for x, z in _grid_points(M, sp, sp, 0.3, 0.3):
            if not _clear_of_lines(M, x, z, 0.2):
                continue
            M.cyl((x, H - 0.006, z), 0.03, 0.012, "chrome", seg=12)
            M.cyl((x, H - 0.025, z), 0.007, 0.03, "chrome", seg=8)
            M.cyl((x, H - 0.045, z), 0.014, 0.004, "chrome", seg=10)
        dp = dev.get("detectorPitch", 6.0)
        for x, z in _grid_points(M, dp, dp, 1.8, 1.2, margin=1.5):
            if not _clear_of_lines(M, x, z, 0.3):
                continue
            M.cyl((x, H - 0.018, z), 0.055, 0.036, "light_housing", seg=20)
            M.cyl((x, H - 0.04, z), 0.035, 0.01, "light_housing", seg=16)
        for x, z in dev.get("cameras", []):
            M.cyl((x, H - 0.015, z), 0.075, 0.03, "light_housing", seg=24)
            for k, (r, hgt) in enumerate(((0.065, 0.025), (0.055, 0.025), (0.04, 0.02))):
                M.cyl((x, H - 0.03 - 0.0125 - 0.025 * k, z), r, hgt, "glass_dark", seg=20, col=C.COL_GLASS)
    for ex in dev.get("exitSigns", []):
        x, z = ex["pos"]
        with M.frame(mul(T(x, ex.get("y", 2.45), z), RY(ex.get("yaw", 0))), col=C.COL_PROPS, zone="signs"):
            M.box((0, 0, 0), (0.36, 0.16, 0.05), "light_housing", bevel=0.006)
            for yaw in (0, 180):
                with M.frame(RY(yaw)):
                    M.box((0, 0, 0.026), (0.33, 0.13, 0.002), "exit_green", bevel=0)
                    M.text((0.03, 0.012, 0.0275), "CHIQISH", 0.045, "sign_text", max_width=0.24)
                    M.text((0.03, -0.035, 0.0275), "ВЫХОД", 0.03, "sign_text", max_width=0.2)
                    M.box((-0.13, 0, 0.0275), (0.04, 0.07, 0.0005), "sign_text", bevel=0)
            if ex.get("hang", True):
                for xs in (-0.14, 0.14):
                    M.cyl((xs, (0.08 + (M.layout["hall"]["height"] - ex.get("y", 2.45))) / 2, 0), 0.0015,
                          M.layout["hall"]["height"] - ex.get("y", 2.45) - 0.08, "chrome", seg=6)


def build_tracks(M: Model):
    """Surface-mounted 3-phase tracks with adjustable spotlights aimed at the fresh displays."""
    H = M.layout["hall"]["height"]
    for ti, tr in enumerate(M.layout["ceiling"].get("tracks", [])):
        (xa, za), (xb, zb) = tr["from"], tr["to"]
        drop = tr.get("drop", 0.0)
        y = H - drop
        n = tr["spots"]
        with M.frame(col=C.COL_FIX, zone="tracks"):
            if abs(xb - xa) > abs(zb - za):
                M.bx(min(xa, xb), max(xa, xb), y - 0.034, y, za - 0.018, za + 0.018, "track_black", bevel=0.003)
            else:
                M.bx(xa - 0.018, xa + 0.018, y - 0.034, y, min(za, zb), max(za, zb), "track_black", bevel=0.003)
            if drop > 0:
                for f in (0.08, 0.5, 0.92):
                    px, pz = xa + (xb - xa) * f, za + (zb - za) * f
                    M.cyl((px, y + drop / 2, pz), 0.0015, drop, "chrome", seg=6)
            for k in range(n):
                f = (k + 0.5) / n
                px, pz = xa + (xb - xa) * f, za + (zb - za) * f
                tx, ty, tz = tr["aim"][k % len(tr["aim"])] if isinstance(tr["aim"][0], list) else tr["aim"]
                # aim: along the track the spots follow their own position
                if tr.get("aimFollow", True):
                    if abs(xb - xa) > abs(zb - za):
                        tx = px
                    else:
                        tz = pz
                pivot = (px, y - 0.09, pz)
                d = [tx - pivot[0], ty - pivot[1], tz - pivot[2]]
                L = math.sqrt(sum(v * v for v in d))
                u = [v / L for v in d]
                M.box((px, y - 0.05, pz), (0.05, 0.035, 0.09), "track_black", bevel=0.006)  # adapter
                M.cyl((px, y - 0.08, pz), 0.008, 0.03, "track_black", seg=8)  # stem
                M.box((px, y - 0.095, pz), (0.11, 0.012, 0.012), "track_black", bevel=0.004)  # yoke bar
                head = [pivot[i] + u[i] * 0.03 for i in range(3)]
                M.cyl(tuple(head), 0.042, 0.13, "track_black", rot=rot_y_to(u), seg=20)
                rim = [pivot[i] + u[i] * 0.098 for i in range(3)]
                M.cyl(tuple(rim), 0.036, 0.004, "led_spot", rot=rot_y_to(u), seg=20, col=C.COL_EMIT)
                tail = [pivot[i] - u[i] * 0.045 for i in range(3)]
                M.cyl(tuple(tail), 0.03, 0.02, "track_black", rot=rot_y_to(u), seg=16)
                M.spots.append({"pos": [round(pivot[i] + u[i] * 0.1, 4) for i in range(3)], "dir": [round(v, 5) for v in u],
                                "cct": tr.get("cct", 3500), "lumens": tr.get("lumens", 1800), "angle": tr.get("beam", 36)})


def build_ducts(M: Model):
    """Exposed spiral supply ducts below the ceiling with hanger straps and round outlets."""
    H = M.layout["hall"]["height"]
    for du in M.layout["ceiling"].get("ducts", []):
        (xa, za), (xb, zb) = du["from"], du["to"]
        r = du["diameter"] / 2
        y = H - du.get("gap", 0.12) - r
        with M.frame(col=C.COL_FIX, zone="ducts"):
            M.tube((xa, y, za), (xb, y, zb), r, "galvanized", seg=24)
            L = math.hypot(xb - xa, zb - za)
            n = max(1, int(L / 1.5))
            ux, uz = (xb - xa) / L, (zb - za) / L
            for i in range(n + 1):  # spiral-seam bands / couplings
                px, pz = xa + ux * L * i / n, za + uz * L * i / n
                M.tube((px - ux * 0.02, y, pz - uz * 0.02), (px + ux * 0.02, y, pz + uz * 0.02), r + 0.006, "galvanized", seg=24)
            m = max(1, int(L / 2.4))
            for i in range(m + 1):
                px, pz = xa + ux * L * i / m, za + uz * L * i / m
                M.tube((px, y + r, pz), (px, H, pz), 0.004, "chrome", seg=6)
            for i in range(du.get("outlets", 0)):
                f = (i + 0.5) / du["outlets"]
                px, pz = xa + ux * L * f, za + uz * L * f
                M.cyl((px, y - r - 0.05, pz), r * 0.5, 0.1, "galvanized", seg=20)
                M.cyl((px, y - r - 0.105, pz), r * 0.62, 0.012, "vent_grille", seg=24)
            # end caps
            for px, pz in ((xa, za), (xb, zb)):
                M.cyl((px, y, pz), r + 0.004, 0.01, "galvanized", rot=rot_y_to((ux, 0, uz)), seg=24)


def _promos(M: Model):
    """Promotions (apps/web/public/data/promos.json) joined with catalog names: banner and price-card copy.
    TODO(havas): real campaign products, prices and artwork."""
    import json  # noqa: PLC0415

    data = os.path.join(C.ROOT, "apps", "web", "public", "data")
    try:
        with open(os.path.join(data, "promos.json"), encoding="utf-8") as f:
            promos = json.load(f).get("promos", [])
        with open(os.path.join(data, "catalog.json"), encoding="utf-8") as f:
            cat = json.load(f)
    except OSError:
        return []
    items = cat.get("products", cat) if isinstance(cat, dict) else cat
    by = {p["id"]: p for p in items}
    out = []
    for pr in promos:
        p = by.get(pr["productId"])
        if not p:
            continue
        old, new = int(pr["oldPrice"]), int(pr["newPrice"])
        out.append({"name": p["name"]["uz"], "name_ru": p["name"]["ru"], "new": som(new), "old": som(old),
                    "pct": f"-{round((old - new) * 100 / old)}%"})
    return out


def som(v: int) -> str:
    """14990 -> '14 990' (CLAUDE.md section 14)."""
    return f"{v:,}".replace(",", " ")


def promo_banner(M: Model, w, hgt, pr):
    """One face of a vertical promo banner (local +z): yellow PVC, green AKSIYA head, product name, discount
    badge, white price box with the new price and the struck-through old one."""
    M.box((0, hgt / 2 - 0.1, 0.0025), (w - 0.03, 0.17, 0.001), "sign_panel", bevel=0)
    M.text((0, hgt / 2 - 0.1, 0.0065), "AKSIYA", 0.085, "banner_yellow_text", max_width=w - 0.12)
    M.text((0, hgt / 2 - 0.29, 0.0028), pr["name"].upper(), 0.075, "banner_ink", max_width=w - 0.08)
    M.text((0, hgt / 2 - 0.39, 0.0028), pr["name_ru"], 0.034, "banner_ink", max_width=w - 0.1)
    M.text((0, -0.02, 0.0028), pr["pct"], 0.24, "banner_accent", max_width=w - 0.06)
    # price box
    by = -hgt / 2 + 0.27
    M.box((0, by, 0.0026), (w - 0.08, 0.3, 0.0012), "print_white", bevel=0)
    M.text((0, by + 0.02, 0.0045), pr["new"], 0.13, "banner_ink", max_width=w - 0.16)
    M.text((w * 0.28, by - 0.085, 0.0045), "so'm", 0.032, "banner_ink", max_width=0.12)
    M.text((-w * 0.12, by - 0.09, 0.0045), pr["old"], 0.04, "banner_ink", max_width=0.24)
    M.box((-w * 0.12, by - 0.075, 0.0047), (0.2, 0.005, 0.0006), "banner_accent", bevel=0)  # strike
    M.text((0, -hgt / 2 + 0.05, 0.0028), "Demo narxlar", 0.022, "banner_ink", max_width=w - 0.1)


def build_banners(M: Model):
    """Hanging double-sided promo banners (promos.json) and wall / seasonal graphics.
    TODO(havas): real campaign artwork and texts."""
    b = M.layout.get("banners", {})
    H = M.layout["hall"]["height"]
    promos = _promos(M)
    for i, it in enumerate(b.get("hanging", [])):
        x, z = it["pos"]
        w, hgt = it.get("size", [0.66, 1.5])
        top = it.get("top", 3.7)
        yc = top - hgt / 2
        with M.frame(mul(mul(T(x, yc, z), RY(it.get("yaw", 0))), hang_jitter(i, 23, pitch=0.0, yaw=0.0, roll=0.9)), col=C.COL_PROPS, zone="banners"):
            M.box((0, 0, 0), (w, hgt, 0.004), "banner_yellow", bevel=0.001)
            M.box((0, hgt / 2 - 0.012, 0), (w + 0.01, 0.024, 0.014), "plastic_dark", bevel=0.004)  # top rail
            M.box((0, -hgt / 2 + 0.01, 0), (w + 0.01, 0.02, 0.012), "plastic_dark", bevel=0.004)  # bottom weight
            for yaw in (0, 180):
                with M.frame(RY(yaw)):
                    if promos and "promo" in it:
                        promo_banner(M, w, hgt, promos[int(it["promo"]) % len(promos)])
                        continue
                    # the title text stands 3 mm off its strip: sign_text spans the whole store, so the
                    # 14-bit position quantisation (~2 mm) swallowed the old 0.2 mm gap and the title vanished
                    M.box((0, hgt / 2 - 0.16, 0.0025), (w - 0.04, 0.24, 0.001), "sign_panel", bevel=0)
                    M.text((0, hgt / 2 - 0.13, 0.0065), it["title"], 0.09, "sign_text", max_width=w - 0.1)
                    M.text((0, hgt / 2 - 0.235, 0.0065), it.get("title_ru", ""), 0.045, "sign_text", max_width=w - 0.12)
                    M.text((0, -0.02, 0.0028), it["big"], 0.26, "banner_accent", max_width=w - 0.06)
                    M.text((0, -0.24, 0.0028), it.get("sub", ""), 0.05, "banner_ink", max_width=w - 0.1)
                    M.text((0, -hgt / 2 + 0.07, 0.0028), it.get("note", "Demo narxlar"), 0.028, "banner_ink", max_width=w - 0.1)
            for xs in (-w / 2 + 0.04, w / 2 - 0.04):
                M.cyl((xs, (hgt / 2 + (H - yc)) / 2, 0), 0.0015, H - yc - hgt / 2, "chrome", seg=6)
    for i, it in enumerate(b.get("seasonal", [])):
        # TODO(havas): seasonal greeting -- remove / replace after the holidays
        x, z = it["pos"]
        w, hgt = it["size"]
        yc = it.get("top", 3.55) - hgt / 2
        with M.frame(mul(mul(T(x, yc, z), RY(it.get("yaw", 0))), hang_jitter(i, 41, pitch=0.0, yaw=0.0, roll=0.4)), col=C.COL_PROPS, zone="banners"):
            M.box((0, 0, 0), (w, hgt, 0.03), "sign_panel", bevel=0.006, seg=2)
            M.box((0, hgt / 2 + 0.012, 0), (w + 0.02, 0.024, 0.04), "plastic_dark", bevel=0.004)
            M.box((0, -hgt / 2 - 0.012, 0), (w + 0.02, 0.024, 0.04), "plastic_dark", bevel=0.004)
            for yaw in (0, 180):
                with M.frame(RY(yaw)):
                    M.box((0, -hgt / 2 + 0.07, 0.016), (w - 0.3, 0.012, 0.002), "sign_accent", bevel=0)
                    M.box((0, hgt / 2 - 0.07, 0.016), (w - 0.3, 0.012, 0.002), "banner_accent", bevel=0)
                    M.text((0, hgt * 0.1, 0.019), it["title"], hgt * 0.36, "sign_glow", max_width=w - 0.4)
                    M.text((0, -hgt * 0.24, 0.019), it.get("sub", ""), hgt * 0.13, "sign_text", max_width=w - 0.6)
            for xs in (-w / 2 + 0.2, w / 2 - 0.2):
                M.cyl((xs, (hgt / 2 + (H - yc)) / 2, 0), 0.0015, H - yc - hgt / 2, "chrome", seg=6)
    for it in b.get("wall", []):
        c = wall_local(it["wall"], it["center"])
        w, hgt = it["size"]
        y = it["y"]
        with M.frame(wall_frame(M.layout, it["wall"]), col=C.COL_PROPS, zone="banners"):
            with M.frame(T(c, y, 0.012)):
                M.box((0, 0, 0), (w, hgt, 0.02), "sign_panel", bevel=0.004, seg=2)
                M.box((0, -hgt / 2 + 0.05, 0.0105), (w - 0.06, 0.03, 0.002), "sign_accent", bevel=0)
                M.text((0, 0.1, 0.0112), it["title"], hgt * 0.32, "banner_yellow_text", max_width=w - 0.3)
                M.text((0, -0.17, 0.0112), it.get("sub", ""), hgt * 0.14, "sign_text", max_width=w - 0.5)


def build_bag_dispensers(M: Model):
    """Havas-branded produce-bag roll dispensers on the produce island ends (TODO(havas): bag artwork)."""
    for it in M.layout.get("bagDispensers", []):
        x, z = it["pos"]
        with M.frame(mul(T(x, it.get("y", 0.98), z), RY(it.get("yaw", 0))), col=C.COL_PROPS, zone="produce_island"):
            M.box((0, 0, 0.05), (0.3, 0.2, 0.1), "sign_panel", bevel=0.008, seg=2)          # roll housing
            M.box((0, 0.105, 0.05), (0.31, 0.012, 0.105), "plastic_dark", bevel=0.003)
            M.text((0, 0.03, 0.1015), "havas", 0.06, "banner_yellow_text", max_width=0.24)
            M.cyl((0, -0.095, 0.07), 0.035, 0.26, "bag_film", axis="x", seg=16)              # roll
            # torn-off bag hanging from the roll, slightly twisted
            with M.frame(mul(T(0.02, -0.24, 0.1), RY(8))):
                M.box((0, 0, 0), (0.17, 0.26, 0.004), "bag_film", bevel=0.0015)
                M.text((0, 0.0, 0.0028), "havas", 0.035, "sign_panel", max_width=0.13)
            M.box((0, -0.03, -0.004), (0.06, 0.3, 0.008), "brushed_steel", bevel=0.002)     # bracket


def build_pallets(M: Model):
    """Promo floor stacks on EUR pallets (1200 x 800 x 144) with kraft slip sheets between the layers,
    and wire promo bins; both are planogram shelves (kind pallet / promo_bin) filled by gen_planogram.mjs.
    A yellow price board on a pole tops every stack (promos.json; TODO(havas): real promo copy)."""
    promos = _promos(M)
    for k, it in enumerate(M.layout.get("pallets", [])):
        x, z = it["pos"]
        ph = it.get("layerHeight", 0.335)
        n = it.get("layers", 3)
        with M.frame(mul(T(x, 0, z), RY(it.get("yaw", 0))), col=C.COL_FIX, zone="pallets"):
            M.footprint(it["id"], -0.62, 0.62, -0.42, 0.42, "pallet")
            # pallet: bottom boards, nine blocks, stringer boards, top deck of five boards
            for zz in (-0.35, 0.0, 0.35):
                M.bx(-0.6, 0.6, 0.0, 0.022, zz - 0.05, zz + 0.05, "crate_wood_b", bevel=0.002)
                for xx in (-0.545, 0.0, 0.545):
                    M.bx(xx - 0.05, xx + 0.05, 0.022, 0.1, zz - 0.05, zz + 0.05, "crate_wood_b", bevel=0.003)
                M.bx(-0.6, 0.6, 0.1, 0.122, zz - 0.05, zz + 0.05, "crate_wood_b", bevel=0.002)
            for i in range(5):
                zz = -0.4 + 0.07 + i * 0.165
                M.bx(-0.6, 0.6, 0.122, 0.144, zz - 0.07, zz + 0.07, "crate_wood", bevel=0.002)
            levels = []
            for L in range(n):
                y = 0.144 + 0.002 + L * (ph + 0.002)
                M.bx(-0.6, 0.6, y - 0.002, y, -0.4, 0.4, "kraft_liner", bevel=0.0005)
                levels.append((y, ph, 0.0, 0.8, None))  # next slip sheet bottom = y + ph
            add_shelf(M, it["id"], "pallet", it.get("department", "drinks"), (0, 0, 0.4), 0, 1.2, 0.8, levels,
                      {"product": it["product"]})
            # price board on a pole behind the stack
            top = 0.146 + n * (ph + 0.002)
            M.cyl((0.0, (top + 1.75) / 2, -0.36), 0.012, 1.75 - top, "chrome", seg=10)
            with M.frame(T(0.0, 1.95, -0.36)):
                M.box((0, 0, 0), (0.62, 0.42, 0.006), "banner_yellow", bevel=0.002)
                M.box((0, 0.21, 0), (0.64, 0.02, 0.012), "plastic_dark", bevel=0.003)
                pr = promos[k % len(promos)] if promos else None
                for yaw in (0, 180):
                    with M.frame(RY(yaw)):
                        M.box((0, 0.15, 0.0036), (0.6, 0.09, 0.001), "sign_panel", bevel=0)
                        M.text((0, 0.15, 0.0058), "AKSIYA", 0.055, "banner_yellow_text", max_width=0.5)
                        if pr:
                            M.text((0, 0.04, 0.0036), pr["pct"], 0.11, "banner_accent", max_width=0.5)
                            M.box((0, -0.11, 0.0034), (0.54, 0.14, 0.0008), "print_white", bevel=0)
                            M.text((0, -0.105, 0.0052), pr["new"] + " so'm", 0.07, "banner_ink", max_width=0.5)
    for it in M.layout.get("promoBins", []):
        x, z = it["pos"]
        w, d, h = it.get("size", [0.8, 0.6, 0.62])
        with M.frame(mul(T(x, 0, z), RY(it.get("yaw", 0))), col=C.COL_FIX, zone="promo_bins"):
            M.footprint(it["id"], -w / 2 - 0.02, w / 2 + 0.02, -d / 2 - 0.02, d / 2 + 0.02, "promo_bin")
            # green body with a yellow band, black top rim, product floor at 0.36 (bin filled to the rim)
            M.bx(-w / 2, w / 2, 0.03, h, -d / 2, d / 2, "sign_panel", bevel=0.01, seg=2)
            M.bx(-w / 2 - 0.012, w / 2 + 0.012, h - 0.03, h + 0.01, -d / 2 - 0.012, d / 2 + 0.012, "plastic_dark", bevel=0.006)
            M.bx(-w / 2 - 0.003, w / 2 + 0.003, h * 0.42, h * 0.42 + 0.11, -d / 2 - 0.003, d / 2 + 0.003, "sign_accent", bevel=0.002)
            M.bx(-w / 2 + 0.02, w / 2 - 0.02, 0.0, 0.03, -d / 2 + 0.02, d / 2 - 0.02, "rubber_black", bevel=0.004)
            for yaw in (0, 180):
                with M.frame(RY(yaw)):
                    M.text((0, h * 0.42 + 0.055, d / 2 + 0.006), "AKSIYA", 0.07, "banner_ink", max_width=w - 0.1)
                    M.text((0, h * 0.72, d / 2 + 0.002), "havas", 0.1, "banner_yellow_text", max_width=w - 0.2)
            fl = h - 0.16
            M.bx(-w / 2 + 0.015, w / 2 - 0.015, fl - 0.01, fl, -d / 2 + 0.015, d / 2 - 0.015, "kraft_liner", bevel=0.001)
            add_shelf(M, it["id"], "promo_bin", it.get("department", "drinks"), (0, 0, d / 2 - 0.015), 0, w - 0.03, d - 0.03,
                      [(fl, 0.4, 0.0, d - 0.03, None)], {"product": it["product"]})


def build(layout: dict) -> Model:
    M = Model(layout)
    build_arch(M)
    build_vestibule(M)
    build_gondolas(M)
    build_wall_units(M)
    build_produce(M)
    build_bread_island(M)
    build_checkouts(M)
    build_ceiling(M)
    build_ceiling_grid(M)
    build_ceiling_devices(M)
    build_tracks(M)
    build_ducts(M)
    build_wall_details(M)
    build_floor_markings(M)
    build_signs(M)
    build_banners(M)
    build_bag_dispensers(M)
    build_pallets(M)
    build_carts_baskets(M)
    build_helpers(M)
    return M


# ----------------------------------------------------------------------------------------------
# stats + validation


def part_tris(p):
    if p["kind"] == "box":
        s = p["seg"]
        return 12 + 24 * s + 8 * s * s
    if p["kind"] == "cyl":
        return 4 * p["seg"] - 4
    if p["kind"] == "text":
        h = p["height"]
        res = 1 if h < 0.04 else 2 if h < 0.1 else 3 if h < 0.2 else 4
        return 15 * res * len(p["text"].replace(" ", ""))
    return 0


def part_corners(p):
    if p["kind"] == "box":
        sx, sy, sz = p["size"]
    elif p["kind"] == "cyl":
        sx, sy, sz = 2 * p["radius"], p["length"], 2 * p["radius"]
    else:
        sx, sy, sz = 0.6 * p["height"] * len(p["text"]), p["height"], 0.01
    return [apply(p["m"], (x * sx / 2, y * sy / 2, z * sz / 2)) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]


def aabb(p):
    cs = part_corners(p)
    return [(min(c[i] for c in cs), max(c[i] for c in cs)) for i in range(3)]


def stats(M: Model) -> dict:
    chunks = {}
    tris = {}
    for p in M.parts:
        key = (p["col"], p["zone"], p["mat"])
        chunks[key] = chunks.get(key, 0) + 1
        tris[p["col"]] = tris.get(p["col"], 0) + part_tris(p)
    return {
        "parts": len(M.parts),
        "objects": len(chunks),
        "materials": sorted({p["mat"] for p in M.parts}),
        "tris_by_collection": tris,
        "tris_total": sum(tris.values()),
        "shelves": len(M.shelves),
        "helpers": len(M.helpers),
        "unbevelled_boxes": sum(1 for p in M.parts if p["kind"] == "box" and p["bevel"] <= 0),
    }


SHELF_ID = re.compile(r"^[A-Z]{1,2}\d{1,2}$")
REQUIRED_DEPTS = {"produce", "bread", "dairy", "meat", "grocery", "drinks", "sweets", "tea_coffee", "household"}
REQUIRED_VIEWS = ["entrance", "produce", "dairy", "aisle", "checkout"]
# decals, glass, light diffusers and large architectural slabs are intentionally unbevelled
NO_BEVEL_OK = {"floor_tile", "ceiling_tile", "shell", "exterior_paving", "wall_paint", "led_diffuser", "chiller_led", "screen_glow",
               "safety_yellow", "safety_black", "grille_dark", "wire_mesh", "exit_green", "sign_text"}


def validate(M: Model):
    L = M.layout
    errors, warnings = [], []
    h = L["hall"]
    hx, hz = h["width"] / 2, h["depth"] / 2
    if not 3.5 <= h["height"] <= 4.5:
        errors.append(f"ceiling height {h['height']} outside 3.5-4.5 m")
    g = L["gondolas"]
    if not 1.8 <= g["module"]["height"] <= 2.0:
        errors.append(f"gondola height {g['module']['height']} outside 1.8-2.0 m")
    runs = sorted(g["runs"], key=lambda r: r["x"])
    half = g["module"]["depth"] / 2
    for a, b in zip(runs, runs[1:]):
        gap = (b["x"] - half) - (a["x"] + half)
        if not 1.8 - 1e-6 <= gap <= 2.2 + 1e-6:
            errors.append(f"aisle {a['id']}-{b['id']} is {gap:.2f} m (need 1.8-2.2)")
    if len(runs) != 7:
        warnings.append(f"{len(runs)} gondola runs (plan says 7)")

    depts = {d["id"] for d in L["departments"]}
    if depts != REQUIRED_DEPTS:
        errors.append(f"departments mismatch: missing {REQUIRED_DEPTS - depts}, extra {depts - REQUIRED_DEPTS}")
    for d in L["departments"]:
        if not d.get("name", {}).get("uz") or not d.get("name", {}).get("ru"):
            errors.append(f"department {d['id']} needs uz and ru names")
    ids = [s["id"] for s in M.shelves]
    dup = {i for i in ids if ids.count(i) > 1}
    if dup:
        errors.append(f"duplicate shelf ids: {sorted(dup)}")
    bad = [i for i in ids if not SHELF_ID.match(i)]
    if bad:
        errors.append(f"bad shelf ids: {bad[:10]}")
    for d in depts:
        if not any(s["department"] == d for s in M.shelves):
            errors.append(f"department {d} has no shelves")
        if not any(s["department"] == d for s in L["signs"]["items"]):
            errors.append(f"department {d} has no hanging sign")
    if L["signs"]["bottomY"] < 2.3:
        errors.append("signs hang lower than 2.3 m")
    if L["signs"]["bottomY"] + L["signs"]["size"][1] >= L["ceiling"]["lightLines"]["y"]:
        errors.append("signs reach into the light line height")

    # footprints: inside hall and not overlapping each other
    fps = M.footprints
    for f in fps:
        if f["x"][0] < -hx - 1e-6 or f["x"][1] > hx + 1e-6 or f["z"][0] < -hz - 1e-6 or f["z"][1] > hz + 1e-6:
            errors.append(f"{f['id']} footprint outside hall: x{f['x']} z{f['z']}")
    for i in range(len(fps)):
        for j in range(i + 1, len(fps)):
            a, b = fps[i], fps[j]
            ox = min(a["x"][1], b["x"][1]) - max(a["x"][0], b["x"][0])
            oz = min(a["z"][1], b["z"][1]) - max(a["z"][0], b["z"][0])
            if ox > 0.01 and oz > 0.01:
                if {a["kind"], b["kind"]} <= {"produce_table"} or {a["kind"], b["kind"]} <= {"bread_rack"}:
                    continue
                errors.append(f"overlap: {a['id']} and {b['id']} ({ox:.2f} x {oz:.2f} m)")

    cams = L["cameras"]
    if not 65 <= cams["fov"] <= 70:
        errors.append(f"camera fov {cams['fov']} outside 65-70")
    if [v["id"] for v in cams["views"]][: len(REQUIRED_VIEWS)] != REQUIRED_VIEWS:
        errors.append(f"camera views must start with {REQUIRED_VIEWS}")
    pts = [("spawn", L["spawn"]["pos"])] + [(v["id"], v["pos"]) for v in cams["views"]]
    for name, p in pts:
        if abs(p[1] - cams["eyeHeight"]) > 1e-6:
            errors.append(f"{name}: eye height {p[1]} != {cams['eyeHeight']}")
        if not (-hx < p[0] < hx and -hz < p[2] < hz):
            errors.append(f"{name}: outside hall")
        for f in fps:
            if f["x"][0] - 0.25 < p[0] < f["x"][1] + 0.25 and f["z"][0] - 0.25 < p[2] < f["z"][1] + 0.25:
                errors.append(f"{name}: camera within 0.25 m of {f['id']}")

    st = stats(M)
    bad_bevel = sorted({p["mat"] for p in M.parts if p["kind"] == "box" and p["bevel"] <= 0 and p["mat"] not in NO_BEVEL_OK})
    if bad_bevel:
        warnings.append(f"unbevelled boxes with materials {bad_bevel}")
    static_tris = sum(v for k, v in st["tris_by_collection"].items() if k != C.COL_DYN)
    if static_tris > 400_000:
        warnings.append(f"static scene ~{static_tris} tris (budget 600k incl. products)")
    return errors, warnings


# ----------------------------------------------------------------------------------------------
# plan image (optional, needs Pillow) -- for humans and for checking the layout without Blender

COL_COLORS = {
    C.COL_ARCH: (150, 150, 150),
    C.COL_FIX: (70, 110, 160),
    C.COL_PROPS: (190, 120, 60),
    C.COL_EMIT: (240, 220, 80),
    C.COL_GLASS: (120, 200, 210),
}


def draw_plan(M: Model, path: str, ppm: int = 40):
    from PIL import Image, ImageDraw  # noqa: PLC0415

    h = M.layout["hall"]
    hx, hz = h["width"] / 2, h["depth"] / 2
    pad = 1.5
    Wp, Hp = int((2 * hx + 2 * pad) * ppm), int((2 * hz + 2 * pad) * ppm)
    img = Image.new("RGB", (Wp, Hp), (250, 250, 248))
    dr = ImageDraw.Draw(img)

    def P(x, z):
        return ((x + hx + pad) * ppm, (z + hz + pad) * ppm)

    for p in M.parts:
        if p["zone"] in ("floor", "ceiling", "exterior", "ceiling_vents") or p["col"] == C.COL_EMIT:
            continue
        bb = aabb(p)
        if bb[1][0] > 2.3:  # overhead items drawn as outlines
            dr.rectangle([P(bb[0][0], bb[2][0]), P(bb[0][1], bb[2][1])], outline=(220, 200, 60))
            continue
        dr.rectangle([P(bb[0][0], bb[2][0]), P(bb[0][1], bb[2][1])], fill=COL_COLORS.get(p["col"], (0, 0, 0)))
    for f in M.footprints:
        dr.rectangle([P(f["x"][0], f["z"][0]), P(f["x"][1], f["z"][1])], outline=(200, 30, 30))
    for s in M.shelves:
        o = s["origin"]
        dr.text(P(o[0] + 0.15 * s["normal"][0], o[2] + 0.15 * s["normal"][2]), s["id"], fill=(0, 0, 0))
    vf = M.layout["cameras"]["fov"]
    hfov = math.degrees(2 * math.atan(math.tan(math.radians(vf / 2)) * 16 / 9))
    for name, pos, tgt in [("spawn", M.layout["spawn"]["pos"], M.layout["spawn"]["target"])] + [
        (v["id"], v["pos"], v["target"]) for v in M.layout["cameras"]["views"]
    ]:
        yaw = math.atan2(tgt[0] - pos[0], tgt[2] - pos[2])
        rays = [P(pos[0], pos[2])]
        for a in (-hfov / 2, hfov / 2):
            ang = yaw + math.radians(a)
            rays.append(P(pos[0] + 6 * math.sin(ang), pos[2] + 6 * math.cos(ang)))
        dr.line([rays[0], rays[1]], fill=(200, 0, 200), width=2)
        dr.line([rays[0], rays[2]], fill=(200, 0, 200), width=2)
        dr.ellipse([rays[0][0] - 5, rays[0][1] - 5, rays[0][0] + 5, rays[0][1] + 5], fill=(200, 0, 200))
        dr.text((rays[0][0] + 6, rays[0][1] - 14), name, fill=(120, 0, 120))
    dr.text((10, 10), "PLAN (top = back wall -Z, bottom = entrance +Z, left = -X)", fill=(0, 0, 0))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path)


def main(argv):
    import json  # noqa: PLC0415

    layout_path = C.arg_value(argv, "--layout", C.LAYOUT_PATH)
    M = build(C.load_layout(layout_path))
    errors, warnings = validate(M)
    st = stats(M)
    print(json.dumps({k: v for k, v in st.items() if k != "materials"}, indent=1))
    print(f"materials ({len(st['materials'])}): {', '.join(st['materials'])}")
    for w in warnings:
        print("WARN ", w)
    for e in errors:
        print("ERROR", e)
    if "--shelves" in argv or "--plan" in argv:
        os.makedirs(C.BUILD, exist_ok=True)
        with open(os.path.join(C.BUILD, "shelves.json"), "w", encoding="utf-8") as f:
            json.dump({"generatedFrom": "content/layout/store_layout.json", "shelves": M.shelves}, f, ensure_ascii=False, indent=1)
    if "--plan" in argv:
        draw_plan(M, os.path.join(C.BUILD, "plan.png"))
        print("plan ->", os.path.join(C.BUILD, "plan.png"))
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
