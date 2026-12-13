"""Runs every material recipe with Pillow I/O (no Blender) and checks the section-2 albedo and
roughness rules. Writes maps to content/build/textures/ and a contact sheet to
content/build/materials_sheet.png.

    python content/tools/test_materials.py
"""
from __future__ import annotations

import os
import sys

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "blender"))
import common as C  # noqa: E402
import material_specs as MS  # noqa: E402
import texlib as TX  # noqa: E402


class PilIO:
    def __init__(self):
        self.cache = {}
        self.brand_colors = C.read_brand()
        os.makedirs(C.BUILD_TEXTURES, exist_ok=True)

    def load(self, set_name, map_name):
        k = (set_name, map_name)
        if k not in self.cache:
            p = os.path.join(C.TEXTURES, set_name, f"{set_name}_{map_name}.jpg")
            im = Image.open(p)
            a = np.asarray(im.convert("RGB" if map_name in ("color", "normal") else "L"), dtype=np.float32) / 255.0
            self.cache[k] = a
        return self.cache[k]

    def save(self, name, arr, is_color):
        p = os.path.join(C.BUILD_TEXTURES, f"{name}.png")
        a = np.clip(arr * 255 + 0.5, 0, 255).astype(np.uint8)
        Image.fromarray(a).save(p)
        return p

    def brand(self, key):
        return self.brand_colors[key]


def main():
    io = PilIO()
    errors = []
    rows = []
    for key, spec in MS.MATERIALS.items():
        maps = MS.build_maps(key, spec, io)
        alb = np.asarray(Image.open(maps["albedo"]).convert("RGB"), dtype=np.float32) / 255
        rough = np.asarray(Image.open(maps["rough"]).convert("L"), dtype=np.float32) / 255
        lin = TX.s2l(alb)
        mean_srgb = float(TX.l2s(np.float32(TX.luma(lin).mean())))
        lstd = float(TX.luma(lin).std() / max(TX.luma(lin).mean(), 1e-4))
        rstd = float(rough.std())
        rows.append((key, maps, mean_srgb, lstd, float(rough.min()), float(rough.max()), rstd))
        if alb.min() < 0.035 and spec.get("shader") != "emissive":
            errors.append(f"{key}: albedo darker than sRGB 0.04 ({alb.min():.3f})")
        if lstd < 0.004 and rstd < 0.004:
            errors.append(f"{key}: looks flat (albedo var {lstd:.4f}, rough std {rstd:.4f})")
        if rough.max() - rough.min() < 0.03:
            errors.append(f"{key}: roughness has no variation")
    for key, maps, m, ls, rlo, rhi, rs in rows:
        print(f"{key:18s} albedo mean sRGB {m:.3f}  rel.var {ls:.3f}  rough {rlo:.2f}-{rhi:.2f} std {rs:.3f}  normal={'y' if maps['normal'] else '-'} alpha={'y' if maps['alpha'] else '-'}")
    # contact sheet
    S = 150
    cols = 8
    n = len(rows)
    sheet = Image.new("RGB", (cols * S, ((n + cols - 1) // cols) * (S + 14)), (30, 30, 30))
    dr = ImageDraw.Draw(sheet)
    for i, (key, maps, *_r) in enumerate(rows):
        t = Image.open(maps["albedo"]).convert("RGB").resize((S, S))
        x, y = (i % cols) * S, (i // cols) * (S + 14)
        sheet.paste(t, (x, y))
        dr.text((x + 2, y + S + 1), key, fill=(255, 255, 255))
    out = os.path.join(C.BUILD, "materials_sheet.png")
    sheet.save(out)
    print("sheet ->", out)
    for e in errors:
        print("ERROR", e)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
