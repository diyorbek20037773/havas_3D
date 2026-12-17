"""Exports the shared store model to the web app (no Blender needed).

    python content/tools/export_web.py [--no-textures] [--no-fonts]

Writes (all derived from content/layout/store_layout.json through store_model.py, so Blender and the
web share ONE source of truth):
  apps/web/public/data/shelves.json            planogram shelves (+ footprints, produce crate bins)
  apps/web/public/assets/blockout/parts.json   primitive parts per material for the temporary blockout
  apps/web/public/assets/blockout/tex/*.jpg    downsized CC0-derived maps from content/build/textures
  apps/web/public/assets/fonts/*.woff          OFL fonts subset to Latin + Cyrillic (labels, signs)

Called by `node content/run.mjs sync` (also part of `validate`).
"""
from __future__ import annotations

import hashlib
import io
import json
import math
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "blender"))
import common as C  # noqa: E402
import material_specs as MS  # noqa: E402
import store_model as SM  # noqa: E402

WEB = os.path.join(C.ROOT, "apps", "web", "public")
DATA = os.path.join(WEB, "data")
BLOCKOUT = os.path.join(WEB, "assets", "blockout")
FONTS_OUT = os.path.join(WEB, "assets", "fonts")
FONTS_SRC = os.path.join(C.CONTENT, "fonts")

# Large architectural surfaces get more texels; everything else repeats every 0.15-0.6 m.
BIG = {"floor_tile": 1024, "wall_paint": 512, "ceiling_tile": 1024, "exterior_paving": 512, "wood_veneer": 512}
SMALL = 256

FONTS = [  # (source ttf, output name, licence file)
    ("PT_Sans-Web-Bold.ttf", "pt-sans-bold.woff", "PT_Sans-OFL.txt"),
    ("PT_Sans-Web-Regular.ttf", "pt-sans-regular.woff", "PT_Sans-OFL.txt"),
    ("PT_Sans-Narrow-Web-Bold.ttf", "pt-sans-narrow-bold.woff", "PT_Sans_Narrow-OFL.txt"),
    ("PT_Serif-Web-Bold.ttf", "pt-serif-bold.woff", "PT_Serif-OFL.txt"),
]
# Basic Latin, Latin-1, Latin Ext-A (Uzbek o'/g' variants), modifier letters, Cyrillic, punctuation, symbols
UNICODES = (
    list(range(0x20, 0x7F)) + list(range(0xA0, 0x180)) + [0x2BB, 0x2BC] + list(range(0x400, 0x460)) + [0x490, 0x491, 0x492, 0x493, 0x49A, 0x49B, 0x4B2, 0x4B3, 0x4E8, 0x4E9, 0x40E, 0x45E]
    + list(range(0x2010, 0x2027)) + [0x2030, 0x2116, 0x2122, 0x2212, 0x2248, 0x2264, 0x2265, 0x20BD, 0x2022, 0x2190, 0x2191, 0x2192, 0x2193, 0x00B0]
)


def r4(v: float) -> float:
    return round(v, 4) + 0.0


def mat12(m) -> list[float]:
    return [r4(m[i][j]) for i in range(3) for j in range(4)]


def export_parts(M: SM.Model, materials_meta: dict) -> dict:
    boxes: dict[str, list[float]] = {}
    cyls: dict[str, list[float]] = {}
    texts: list[dict] = []
    for p in M.parts:
        if p["zone"] == "exterior" and p["mat"] == "wall_paint":
            continue  # building opposite the street: not visible enough to pay for
        if p["kind"] == "box":
            boxes.setdefault(p["mat"], []).extend(mat12(p["m"]) + [r4(v) for v in p["size"]])
        elif p["kind"] == "cyl":
            cyls.setdefault(p["mat"], []).extend(mat12(p["m"]) + [r4(p["radius"]), r4(p["length"]), int(p["seg"])])
        elif p["kind"] == "text":
            texts.append({"m": mat12(p["m"]), "text": p["text"], "height": r4(p["height"]), "mat": p["mat"]})
    used = sorted(set(boxes) | set(cyls) | {t["mat"] for t in texts})
    mats = {}
    for key in used:
        spec = MS.MATERIALS.get(key, {})
        meta = materials_meta.get(key, {})
        entry = {
            "size": list(meta.get("size") or MS._wh(spec.get("size", 1.0))),
            "roughSize": list(meta.get("rough_size") or MS._wh(spec.get("rough_size", spec.get("size", 1.0)))),
            "metal": float(spec.get("metal", 0.0)),
            "shader": spec.get("shader", "principled"),
        }
        base = spec.get("base") or {}
        hexc = base.get("color") or spec.get("base_color") or spec.get("tint")
        if "brand" in base:
            hexc = C.read_brand().get(base["brand"], "#808080")
            entry["brand"] = base["brand"]
        if hexc:
            entry["color"] = hexc
        if "target" in base:
            entry["luminance"] = base["target"]
        r = spec.get("rough")
        if r:
            entry["roughRange"] = [r["lo"], r["hi"]]
        if spec.get("shader") == "emissive":
            entry["emissive"] = {"strength": spec.get("strength", 1.0)}
            if "cct" in spec:
                entry["emissive"]["rgb"] = [round(v, 4) for v in C.cct_to_linear_rgb(spec["cct"])]
            if "emit_hex" in spec:
                entry["emissive"]["hex"] = spec["emit_hex"]
            if "emit_brand" in spec:
                entry["emissive"]["hex"] = C.read_brand()[spec["emit_brand"]]
        for k in ("albedo", "rough", "normal", "alpha"):
            if meta.get(k):
                entry[k] = f"tex/{key}_{k}.{'png' if k == 'alpha' else 'jpg'}"
        mats[key] = entry
    return {
        "generatedFrom": "content/layout/store_layout.json via content/blender/store_model.py (content/tools/export_web.py)",
        "note": "Temporary blockout until store.glb (stage 3). Box stride 15: 3x4 row-major matrix + size. Cyl stride 15: matrix + radius, length, segments.",
        "materials": mats,
        "boxes": boxes,
        "cyls": cyls,
        "texts": texts,
    }


def export_textures(materials_meta: dict) -> tuple[int, int]:
    from PIL import Image  # noqa: PLC0415

    out_dir = os.path.join(BLOCKOUT, "tex")
    os.makedirs(out_dir, exist_ok=True)
    keep = set()
    total = 0
    for key, meta in materials_meta.items():
        res = BIG.get(key, SMALL)
        for k in ("albedo", "rough", "normal", "alpha"):
            src = meta.get(k)
            if not src:
                continue
            path = os.path.join(C.BUILD_TEXTURES, os.path.basename(src))
            if not os.path.exists(path):
                continue
            im = Image.open(path)
            if k == "alpha":
                im = im.convert("L")
            elif k == "rough":
                im = im.convert("L")
            else:
                im = im.convert("RGB")
            if max(im.size) > res:
                im = im.resize((res, res), Image.LANCZOS)
            name = f"{key}_{k}.{'png' if k == 'alpha' else 'jpg'}"
            buf = io.BytesIO()
            if k == "alpha":
                im.save(buf, "PNG", optimize=True)
            else:
                im.save(buf, "JPEG", quality=88 if k == "normal" else 84, optimize=True, progressive=True)
            data = buf.getvalue()
            dst = os.path.join(out_dir, name)
            if not os.path.exists(dst) or open(dst, "rb").read() != data:
                with open(dst, "wb") as f:
                    f.write(data)
            keep.add(name)
            total += len(data)
    for f in os.listdir(out_dir):
        if f not in keep:
            os.remove(os.path.join(out_dir, f))
    return len(keep), total


# OFL 1.1 section 3: a modified version (a subset is one) must not use the Reserved Font Names
# ("PT Sans", "PT Serif", "ParaType"). Copyright/licence records (IDs 0, 7-14) are kept verbatim.
_RFN = [("PT Sans Narrow", "Hv Sans Narrow"), ("PT Sans", "Hv Sans"), ("PT Serif", "Hv Serif"),
        ("PTSansNarrow", "HvSansNarrow"), ("PTSans", "HvSans"), ("PTSerif", "HvSerif"), ("ParaType", "Havas demo")]
_RENAME_IDS = {1, 3, 4, 6, 16, 17, 18, 21, 22, 25}


def _rename_reserved(font) -> None:
    for rec in font["name"].names:
        if rec.nameID not in _RENAME_IDS:
            continue
        t = rec.toUnicode()
        for a, b in _RFN:
            t = t.replace(a, b)
        rec.string = t


def export_fonts() -> int:
    from fontTools import subset  # noqa: PLC0415

    os.makedirs(FONTS_OUT, exist_ok=True)
    n = 0
    for src, out, lic in FONTS:
        sp = os.path.join(FONTS_SRC, src)
        if not os.path.exists(sp):
            print(f"[export_web] font {src} missing (run `node content/run.mjs textures`); skipped")
            continue
        opts = subset.Options()
        opts.flavor = "woff"
        opts.layout_features = ["kern", "liga", "lnum", "tnum", "case"]
        opts.name_IDs = ["*"]
        opts.notdef_outline = True
        font = subset.load_font(sp, opts)
        sub = subset.Subsetter(opts)
        sub.populate(unicodes=UNICODES)
        sub.subset(font)
        _rename_reserved(font)
        subset.save_font(font, os.path.join(FONTS_OUT, out), opts)
        shutil.copyfile(os.path.join(FONTS_SRC, lic), os.path.join(FONTS_OUT, lic))
        n += 1
    return n


def write_json(path: str, obj, indent=None) -> int:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    txt = json.dumps(obj, ensure_ascii=False, indent=indent, separators=None if indent else (",", ":"))
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(txt + "\n")
    return len(txt)


def main(argv: list[str]) -> int:
    layout = C.load_layout()
    M = SM.build(layout)
    errors, _ = SM.validate(M)
    if errors:
        for e in errors:
            print("ERROR", e)
        return 1

    shelves = {
        "generatedFrom": "content/layout/store_layout.json via content/blender/store_model.py (node content/run.mjs sync)",
        "units": "metres, Y up, three.js/glTF axes",
        "doc": "origin = front-bottom-centre of the bay; normal faces the customer; along = local +X. levels[].y = top of the "
        "supporting surface at its front edge, inset = horizontal distance from the origin plane back to that edge, depth = usable "
        "depth. tilt (deg) = surface rises towards the back. footprints = 2D obstacles (x/z ranges) for collision. bins = produce "
        "crates (m = 3x4 row-major frame of the crate centre, floorY in that frame, size = inner w/h/d).",
        "shelves": M.shelves,
        "footprints": [{"id": f["id"], "kind": f["kind"], "x": [r4(v) for v in f["x"]], "z": [r4(v) for v in f["z"]]} for f in M.footprints],
        "bins": [dict(b, m=[v for row in b["m"][:3] for v in row]) for b in M.bins],
    }
    n = write_json(os.path.join(DATA, "shelves.json"), shelves, indent=None)
    print(f"[export_web] shelves.json: {len(M.shelves)} shelves, {len(M.footprints)} footprints, {len(M.bins)} bins ({n // 1024} KB)")

    meta_path = os.path.join(C.BUILD_TEXTURES, "..", "materials.json")
    materials_meta = C.load_json(meta_path) if os.path.exists(meta_path) else {}
    parts = export_parts(M, materials_meta)
    n = write_json(os.path.join(BLOCKOUT, "parts.json"), parts)
    nb = sum(len(v) // 15 for v in parts["boxes"].values())
    nc = sum(len(v) // 15 for v in parts["cyls"].values())
    print(f"[export_web] blockout parts.json: {nb} boxes, {nc} cylinders, {len(parts['texts'])} texts, {len(parts['materials'])} materials ({n // 1024} KB)")

    if "--no-textures" not in argv:
        if materials_meta:
            cnt, size = export_textures(materials_meta)
            print(f"[export_web] blockout textures: {cnt} files, {size / 1e6:.1f} MB")
        else:
            print("[export_web] content/build/materials.json missing: run `python content/tools/test_materials.py` for textured blockout")
    if "--no-fonts" not in argv:
        print(f"[export_web] fonts: {export_fonts()} subset woff files")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
