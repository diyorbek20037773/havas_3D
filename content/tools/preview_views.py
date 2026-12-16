"""Blender-free sanity preview: rasterises the store_model parts from the 5 QA cameras with a
painter's algorithm (Pillow + plain Python). It is NOT the quality render (that is render_test.py
in Cycles); it only checks composition, scale and that nothing is missing or floating.

    python content/tools/preview_views.py   ->  content/build/preview/<view>.png
"""
from __future__ import annotations

import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "blender"))
import common as C  # noqa: E402
import store_model as SM  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402

ALBEDO = {
    "floor_tile": (196, 196, 190), "wall_paint": (205, 205, 200), "ceiling_tile": (205, 205, 203), "skirting": (70, 70, 72),
    "gondola_paint": (200, 202, 200), "gondola_back": (190, 192, 190), "gondola_dark": (45, 46, 48), "price_rail": (225, 225, 220),
    "chiller_body": (210, 212, 212), "chiller_interior": (220, 222, 222), "chiller_trim": (160, 162, 165), "bumper": (90, 90, 92),
    "grille_dark": (25, 25, 25), "alu_frame": (60, 62, 64), "glass": (170, 200, 200), "glass_dark": (30, 35, 35), "acrylic": (190, 210, 210),
    "chrome": (180, 180, 185), "brushed_steel": (165, 165, 168), "wood_veneer": (170, 135, 100), "crate_plastic": (40, 55, 45), "crate_wood": (160, 130, 95), "crate_wood_b": (140, 110, 80), "kraft_liner": (156, 127, 88),
    "checkout_body": (215, 215, 212), "rubber_belt": (30, 30, 32), "plastic_dark": (35, 35, 37), "screen_glow": (120, 160, 220),
    "led_diffuser": (255, 255, 250), "chiller_led": (255, 255, 250), "light_housing": (215, 215, 215), "vent_grille": (210, 210, 210),
    "extinguisher_red": (170, 25, 25), "safety_yellow": (220, 180, 20), "safety_black": (25, 25, 25), "rubber_mat": (40, 40, 40),
    "wire_mesh": (170, 170, 175), "basket_plastic": (50, 50, 55), "basket_slots": (60, 60, 65), "plastic_grip": (40, 40, 40),
    "rubber_black": (25, 25, 25), "door_steel": (150, 152, 155), "exterior_paving": (120, 115, 110), "seat_fabric": (40, 40, 45),
    "shell": (100, 100, 100), "sign_panel": (53, 107, 45), "sign_accent": (251, 223, 0), "sign_text": (245, 245, 245),
}


def faces_of(p):
    m = p["m"]
    if p["kind"] == "box":
        sx, sy, sz = p["size"]
        hx, hy, hz = sx / 2, sy / 2, sz / 2
        quads = [
            [(-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)],
            [(hx, -hy, -hz), (-hx, -hy, -hz), (-hx, hy, -hz), (hx, hy, -hz)],
            [(hx, -hy, hz), (hx, -hy, -hz), (hx, hy, -hz), (hx, hy, hz)],
            [(-hx, -hy, -hz), (-hx, -hy, hz), (-hx, hy, hz), (-hx, hy, -hz)],
            [(-hx, hy, hz), (hx, hy, hz), (hx, hy, -hz), (-hx, hy, -hz)],
            [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz), (-hx, -hy, hz)],
        ]
        out = []
        for q in quads:
            # subdivide big faces so painter sorting behaves
            a, b, c, d = q
            l1 = math.dist(a, b)
            l2 = math.dist(b, c)
            n1, n2 = max(1, int(l1 / 1.0)), max(1, int(l2 / 1.0))
            for i in range(n1):
                for j in range(n2):
                    def lerp(u, v):
                        return tuple(a[k] + (b[k] - a[k]) * u + (d[k] - a[k]) * v for k in range(3))
                    out.append([SM.apply(m, lerp(i / n1, j / n2)), SM.apply(m, lerp((i + 1) / n1, j / n2)),
                                SM.apply(m, lerp((i + 1) / n1, (j + 1) / n2)), SM.apply(m, lerp(i / n1, (j + 1) / n2))])
        return out
    if p["kind"] == "cyl":
        r, L, n = p["radius"], p["length"], min(p["seg"], 12)
        ring = [(r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n)) for i in range(n)]
        out = []
        for i in range(n):
            (x0, z0), (x1, z1) = ring[i], ring[(i + 1) % n]
            out.append([SM.apply(m, (x0, -L / 2, z0)), SM.apply(m, (x1, -L / 2, z1)), SM.apply(m, (x1, L / 2, z1)), SM.apply(m, (x0, L / 2, z0))])
        out.append([SM.apply(m, (x, L / 2, z)) for x, z in ring[::-1]])
        out.append([SM.apply(m, (x, -L / 2, z)) for x, z in ring])
        return out
    if p["kind"] == "text":
        w, h = 0.55 * p["height"] * len(p["text"]), p["height"] * 0.7
        return [[SM.apply(m, (-w / 2, -h / 2, 0.001)), SM.apply(m, (w / 2, -h / 2, 0.001)), SM.apply(m, (w / 2, h / 2, 0.001)), SM.apply(m, (-w / 2, h / 2, 0.001))]]
    return []


def render(M, view, fov, path, W=960, H=540):
    pos, tgt = view["pos"], view["target"]
    f = [tgt[i] - pos[i] for i in range(3)]
    fl = math.sqrt(sum(v * v for v in f))
    f = [v / fl for v in f]
    r = [-f[2], 0.0, f[0]]  # cross(f, up) with up = +Y
    rl = math.sqrt(sum(v * v for v in r))
    r = [v / rl for v in r]
    u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]
    fp = (H / 2) / math.tan(math.radians(fov / 2))
    light = (0.3, 0.9, 0.35)
    polys = []
    for p in M.parts:
        col = ALBEDO.get(p["mat"], (255, 0, 255))
        for face in faces_of(p):
            cam = []
            for q in face:
                d = [q[i] - pos[i] for i in range(3)]
                cam.append((sum(d[i] * r[i] for i in range(3)), sum(d[i] * u[i] for i in range(3)), sum(d[i] * f[i] for i in range(3))))
            cam = clip_near(cam, 0.05)
            if len(cam) < 3:
                continue
            # normal from first 3 verts (world)
            a, b, c = face[0], face[1], face[2]
            e1 = [b[i] - a[i] for i in range(3)]
            e2 = [c[i] - a[i] for i in range(3)]
            n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
            nl = math.sqrt(sum(v * v for v in n)) or 1
            n = [v / nl for v in n]
            shade = 0.55 + 0.45 * abs(sum(n[i] * light[i] for i in range(3)))
            if p["mat"] in ("led_diffuser", "chiller_led", "screen_glow"):
                shade = 1.0
            depth = sum(v[2] for v in cam) / len(cam)
            fog = math.exp(-depth / 60)
            cc = tuple(int(min(255, col[k] * shade * fog + 230 * (1 - fog))) for k in range(3))
            pts = [(W / 2 + x / z * fp, H / 2 - y / z * fp) for x, y, z in cam]
            polys.append((depth, pts, cc, p["col"] == C.COL_GLASS))
    polys.sort(key=lambda t: -t[0])
    img = Image.new("RGB", (W, H), (200, 210, 220))
    dr = ImageDraw.Draw(img, "RGBA")
    for depth, pts, cc, glass in polys:
        if glass:
            dr.polygon(pts, fill=cc + (60,))
        else:
            dr.polygon(pts, fill=cc)
    dr.text((8, 8), f"{view['id']}  (layout preview, not a render)", fill=(0, 0, 0))
    img.save(path)


def clip_near(poly, near):
    out = []
    n = len(poly)
    for i in range(n):
        a, b = poly[i], poly[(i + 1) % n]
        ain, bin_ = a[2] >= near, b[2] >= near
        if ain:
            out.append(a)
        if ain != bin_:
            t = (near - a[2]) / (b[2] - a[2])
            out.append(tuple(a[k] + (b[k] - a[k]) * t for k in range(3)))
    return out


def main():
    layout = C.load_layout()
    M = SM.build(layout)
    M.parts = [p for p in M.parts if p["zone"] != "exterior"]
    out = os.path.join(C.BUILD, "preview")
    os.makedirs(out, exist_ok=True)
    only = sys.argv[1:]
    for v in layout["cameras"]["views"]:
        if only and v["id"] not in only:
            continue
        path = os.path.join(out, f"{v['id']}.png")
        render(M, v, layout["cameras"]["fov"], path)
        print("->", path)


if __name__ == "__main__":
    main()
