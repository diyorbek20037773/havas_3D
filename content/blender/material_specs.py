"""Material table + texture recipes (pure Python + numpy; no bpy).

Every material ends up as plain image maps (albedo / roughness / normal [/ alpha]) wired straight
into a Principled BSDF, so the same look survives glTF export (KHR_texture_transform carries the
per-map real-world scale). No flat colours: solid paints are modulated by a CC0 detail texture,
roughness always varies, large surfaces get a wear layer (CLAUDE.md section 2, rules 1-2, 7).

build_maps(key, spec, io) -> {"albedo": path, "rough": path, "normal": path, "alpha": path|None,
                              "size": (w, h), "rough_size": (w, h)}
`io` supplies: load(set_name, map_name) -> float array, save(name, array, is_color) -> path,
brand(key) -> hex.
"""
from __future__ import annotations

import texlib as TX

# Real-world metres per texture repeat. "base": texture mode (keep source pattern, normalise albedo)
# or color mode (paint colour + detail texture). Albedo targets are sRGB mean luminance.
# Rule of thumb from CLAUDE.md: white paint 0.75-0.80, nothing darker than 0.04.
# Large painted surfaces keep a 2-3 % albedo variation (std ~4-6/255 at the 512 px web size): the plaster
# detail alone is ~0.5 % and vanished in WebP, leaving flat colour (rule 1).
MATERIALS: dict[str, dict] = {
    # --- architecture -------------------------------------------------------------------------
    # art direction (warm, lived-in store): terracotta / clay porcelain, 600 mm, light warm-grey grout,
    # semi-polished (soft, blurred reflections of the lamps), visible slab-to-slab tone variation
    "floor_tile": {"recipe": "floor_tiles", "size": 1.2, "rough_size": 4.8,
                   "params": {"target": 0.44, "grout_hex": "#a89c8e", "grout_mm": 5.0, "tint": "#a0745a", "saturation": 0.22,
                              "tint_jitter": 0.055, "rough_lo": 0.16, "rough_hi": 0.32}},
    # warm cream emulsion (albedo ~0.75, CLAUDE.md rule 2), never pure white
    # warm beige emulsion (albedo ~0.66): no large grey-white surfaces
    "wall_paint": {"base": {"tex": "plaster", "target": 0.68, "sat": 0.3, "contrast": 2.6, "tint": "#d8c9b2"},
                   "rough": {"tex": "plaster", "lo": 0.78, "hi": 0.93, "wear": ("imperfections", -0.12)},
                   "normal": {"tex": "plaster", "strength": 0.5}, "size": (2.0, 1.0)},
    # open-cell grid ceiling: anthracite fins (150 mm cells) over the black plenum (procedural, no source texture)
    "ceiling_tile": {"recipe": "open_cell", "size": 0.6},
    "shell": {"base": {"color": "#1d1d1e", "detail": "plaster"}, "rough": {"tex": "plaster", "lo": 0.85, "hi": 0.95}, "size": 2.0},
    "skirting": {"base": {"color": "#3b3c3e", "detail": "plaster", "contrast": 0.6},
                 "rough": {"tex": "plastic", "lo": 0.4, "hi": 0.55, "wear": ("imperfections", 0.15)}, "normal": {"tex": "plastic", "strength": 0.3}, "size": 0.5},
    "exterior_paving": {"base": {"tex": "pavement", "target": 0.42, "sat": 0.6}, "rough": {"tex": "pavement", "lo": 0.75, "hi": 0.95},
                        "normal": {"tex": "pavement", "strength": 1.0}, "size": 2.0},
    "alu_frame": {"base": {"color": "#4d5054", "detail": "brushed", "contrast": 0.25}, "metal": 1.0,
                  "rough": {"tex": "brushed", "lo": 0.3, "hi": 0.45, "wear": ("fingerprints", 0.1)}, "normal": {"tex": "brushed", "strength": 0.3}, "size": 0.5},
    "door_steel": {"base": {"color": "#93979b", "detail": "plaster", "contrast": 0.6},
                   "rough": {"tex": "plastic", "lo": 0.38, "hi": 0.52, "wear": ("imperfections", 0.15)}, "normal": {"tex": "plastic", "strength": 0.4}, "size": 0.5},
    "vent_grille": {"base": {"color": "#c6c7c4", "detail": "plaster", "contrast": 0.6},
                    "rough": {"tex": "plastic", "lo": 0.4, "hi": 0.55, "wear": ("imperfections", 0.12)}, "normal": {"tex": "plastic", "strength": 0.3}, "size": 0.5},
    "grille_dark": {"base": {"color": "#1d1d1e", "detail": "plaster", "contrast": 0.6}, "rough": {"tex": "plastic", "lo": 0.55, "hi": 0.7}, "size": 0.5},
    "light_housing": {"base": {"color": "#cbccca", "detail": "plaster", "contrast": 0.6},
                      "rough": {"tex": "plastic", "lo": 0.32, "hi": 0.45}, "normal": {"tex": "plastic", "strength": 0.2}, "size": 0.5},
    # --- gondolas and chillers ------------------------------------------------------------------
    # anthracite powder-coat gondolas: the packs carry the colour, the steel recedes
    "gondola_paint": {"base": {"color": "#4a4d51", "detail": "plaster", "contrast": 1.2},
                      "rough": {"tex": "plastic", "lo": 0.26, "hi": 0.4, "wear": ("imperfections", 0.14)}, "normal": {"tex": "plastic", "strength": 0.35}, "size": 0.5},
    "gondola_back": {"base": {"color": "#3c3f43", "detail": "plaster", "contrast": 0.45}, "perforate": {"pitch": 0.025, "d": 0.006},
                     "rough": {"tex": "plastic", "lo": 0.38, "hi": 0.52, "wear": ("imperfections", 0.1)}, "normal": {"tex": "plastic", "strength": 0.35}, "size": 0.5},
    "gondola_dark": {"base": {"color": "#2a2b2d", "detail": "plaster", "contrast": 0.6},
                     "rough": {"tex": "plastic", "lo": 0.4, "hi": 0.55, "wear": ("imperfections", 0.15)}, "normal": {"tex": "plastic", "strength": 0.35}, "size": 0.5},
    "price_rail": {"base": {"color": "#5f6266", "detail": "plaster", "contrast": 0.6},
                   "rough": {"tex": "plastic", "lo": 0.22, "hi": 0.32, "wear": ("fingerprints", 0.12)}, "normal": {"tex": "plastic", "strength": 0.2}, "size": 0.5},
    "chiller_body": {"base": {"color": "#3a3d40", "detail": "plastic", "contrast": 0.2},
                     "rough": {"tex": "plastic", "lo": 0.28, "hi": 0.42, "wear": ("imperfections", 0.12)}, "normal": {"tex": "plastic", "strength": 0.25}, "size": 0.5},
    "chiller_interior": {"base": {"color": "#cccecd", "detail": "plaster", "contrast": 0.6},
                         "rough": {"tex": "plastic", "lo": 0.25, "hi": 0.38, "wear": ("fingerprints", 0.1)}, "normal": {"tex": "plastic", "strength": 0.2}, "size": 0.5},
    "chiller_trim": {"base": {"color": "#b2b4b6", "detail": "brushed", "contrast": 0.2}, "metal": 1.0,
                     "rough": {"tex": "brushed", "lo": 0.22, "hi": 0.36, "wear": ("fingerprints", 0.1)}, "normal": {"tex": "brushed", "strength": 0.5}, "size": 0.5},
    "brushed_steel": {"base": {"color": "#b0b2b4", "detail": "brushed", "contrast": 0.2}, "metal": 1.0,
                      "rough": {"tex": "brushed", "lo": 0.24, "hi": 0.38, "wear": ("fingerprints", 0.12)}, "normal": {"tex": "brushed", "strength": 0.5}, "size": 0.5},
    "chrome": {"base": {"color": "#d2d3d4", "detail": "polished", "contrast": 0.1}, "metal": 1.0,
               "rough": {"tex": "polished", "lo": 0.04, "hi": 0.09, "wear": ("fingerprints", 0.14)}, "normal": {"tex": "polished", "strength": 0.2}, "size": 0.5},
    "bumper": {"base": {"color": "#5b5d60", "detail": "plaster", "contrast": 0.6},
               "rough": {"tex": "plastic", "lo": 0.42, "hi": 0.58, "wear": ("imperfections", 0.12)}, "normal": {"tex": "plastic", "strength": 0.3}, "size": 0.5},
    "wood_veneer": {"base": {"tex": "oak", "target": 0.5, "sat": 0.85, "contrast": 1.0},
                    "rough": {"tex": "oak", "lo": 0.42, "hi": 0.6, "wear": ("imperfections", 0.1)}, "normal": {"tex": "oak", "strength": 0.6}, "size": 0.5},
    "crate_plastic": {"base": {"color": "#22362b", "detail": "plaster", "contrast": 0.6},
                      "rough": {"tex": "plastic", "lo": 0.42, "hi": 0.58, "wear": ("imperfections", 0.15)}, "normal": {"tex": "plastic", "strength": 0.4}, "size": 0.5},
    # raw poplar/pine lug crates (unfinished: dry, matt, open grain), two batches of slightly different timber
    "crate_wood": {"base": {"tex": "oak", "target": 0.56, "sat": 0.62, "contrast": 1.35},
                   "rough": {"tex": "oak", "lo": 0.66, "hi": 0.86, "wear": ("imperfections", 0.14)}, "normal": {"tex": "oak", "strength": 1.1}, "size": 0.32},
    "crate_wood_b": {"base": {"tex": "oak", "target": 0.48, "sat": 0.72, "contrast": 1.45},
                     "rough": {"tex": "oak", "lo": 0.68, "hi": 0.88, "wear": ("imperfections", 0.16)}, "normal": {"tex": "oak", "strength": 1.2}, "size": 0.28},
    "kraft_liner": {"base": {"color": "#9c7f58", "detail": "plaster", "contrast": 1.2},
                    "rough": {"tex": "plaster", "lo": 0.82, "hi": 0.95, "wear": ("imperfections", 0.08)}, "normal": {"tex": "plaster", "strength": 0.7}, "size": 0.35},
    # --- checkout ---------------------------------------------------------------------------------
    "checkout_body": {"base": {"color": "#3e4144", "detail": "plaster", "contrast": 1.4},
                      "rough": {"tex": "plastic", "lo": 0.32, "hi": 0.45, "wear": ("imperfections", 0.12)}, "normal": {"tex": "plastic", "strength": 0.25}, "size": 0.5},
    "rubber_belt": {"base": {"color": "#1e1f21", "detail": "rubber", "contrast": 0.3},
                    "rough": {"tex": "rubber", "lo": 0.55, "hi": 0.75, "wear": ("fingerprints", -0.12)}, "normal": {"tex": "rubber", "strength": 0.6}, "size": 0.3},
    "plastic_dark": {"base": {"color": "#232426", "detail": "plaster", "contrast": 0.6},
                     "rough": {"tex": "plastic", "lo": 0.3, "hi": 0.45, "wear": ("fingerprints", 0.12)}, "normal": {"tex": "plastic", "strength": 0.25}, "size": 0.5},
    "seat_fabric": {"base": {"color": "#2b2d31", "detail": "rubber", "contrast": 0.35}, "rough": {"tex": "rubber", "lo": 0.82, "hi": 0.95},
                    "normal": {"tex": "rubber", "strength": 0.8}, "size": 0.15},
    # --- props --------------------------------------------------------------------------------------
    "extinguisher_red": {"base": {"color": "#a1171b", "detail": "plaster", "contrast": 0.6},
                         "rough": {"tex": "plastic", "lo": 0.2, "hi": 0.32, "wear": ("fingerprints", 0.1)}, "normal": {"tex": "plastic", "strength": 0.2}, "size": 0.3},
    "safety_yellow": {"base": {"color": "#d2ad1c", "detail": "imperfections", "contrast": 0.35},
                      "rough": {"tex": "imperfections", "lo": 0.45, "hi": 0.7}, "size": 1.0},
    "safety_black": {"base": {"color": "#1e1e1e", "detail": "imperfections", "contrast": 0.35},
                     "rough": {"tex": "imperfections", "lo": 0.45, "hi": 0.7}, "size": 1.0},
    "rubber_mat": {"base": {"color": "#2a2b2c", "detail": "rubber", "contrast": 0.4}, "rough": {"tex": "rubber", "lo": 0.7, "hi": 0.9},
                   "normal": {"tex": "rubber", "strength": 1.0}, "size": 0.4},
    "rubber_black": {"base": {"color": "#1b1b1c", "detail": "rubber", "contrast": 0.3}, "rough": {"tex": "rubber", "lo": 0.65, "hi": 0.85},
                     "normal": {"tex": "rubber", "strength": 0.6}, "size": 0.2},
    "wire_mesh": {"base": {"color": "#c4c5c7", "detail": "polished", "contrast": 0.1}, "metal": 1.0,
                  "rough": {"tex": "polished", "lo": 0.12, "hi": 0.25, "wear": ("fingerprints", 0.1)}, "alpha": {"recipe": "grid", "cells": 4},
                  "size": 0.1},
    # TODO(havas): basket colour (neutral charcoal until brand decides)
    "basket_plastic": {"base": {"color": "#2c2f33", "detail": "plaster", "contrast": 0.6},
                       "rough": {"tex": "plastic", "lo": 0.35, "hi": 0.5, "wear": ("imperfections", 0.12)}, "normal": {"tex": "plastic", "strength": 0.3}, "size": 0.3},
    "basket_slots": {"base": {"color": "#2c2f33", "detail": "plaster", "contrast": 0.6},
                     "rough": {"tex": "plastic", "lo": 0.35, "hi": 0.5}, "normal": {"tex": "plastic", "strength": 0.3},
                     "alpha": {"recipe": "slots"}, "size": 0.16},
    "plastic_grip": {"base": {"color": "#1f2021", "detail": "rubber", "contrast": 0.2}, "rough": {"tex": "rubber", "lo": 0.5, "hi": 0.65}, "size": 0.2},
    # --- detail pass: wall cladding, ceiling structure, services --------------------------------
    # lower-wall band: dark green-grey HPL (~1.2 m) under a wood cap rail
    "wall_panel": {"base": {"color": "#38433f", "detail": "plaster", "contrast": 1.8},
                   "rough": {"tex": "plastic", "lo": 0.34, "hi": 0.48, "wear": ("imperfections", 0.14)}, "normal": {"tex": "plastic", "strength": 0.25}, "size": 1.0},
    "tbar": {"base": {"color": "#2c2d2f", "detail": "plastic", "contrast": 0.3},
             "rough": {"tex": "plastic", "lo": 0.32, "hi": 0.45}, "normal": {"tex": "plastic", "strength": 0.15}, "size": 0.5},
    "track_black": {"base": {"color": "#161616", "detail": "plastic", "contrast": 0.3},
                    "rough": {"tex": "plastic", "lo": 0.42, "hi": 0.58, "wear": ("fingerprints", 0.08)}, "normal": {"tex": "plastic", "strength": 0.2}, "size": 0.3},
    "galvanized": {"base": {"color": "#a7abae", "detail": "polished", "contrast": 0.35}, "metal": 1.0,
                   "rough": {"tex": "brushed", "lo": 0.3, "hi": 0.5, "wear": ("imperfections", 0.12)}, "normal": {"tex": "brushed", "strength": 0.3}, "size": 0.6},
    "exit_green": {"base": {"color": "#138a4c", "detail": "plastic", "contrast": 0.2}, "rough": {"tex": "plastic", "lo": 0.25, "hi": 0.35}, "size": 0.3},
    # printed PVC banner: visible print grain and a slightly uneven satin finish (not a flat colour card)
    "banner_yellow": {"base": {"brand": "yellow", "detail": "plaster", "contrast": 0.7},
                      "rough": {"tex": "plastic", "lo": 0.42, "hi": 0.66, "wear": ("imperfections", 0.1)},
                      "normal": {"tex": "plaster", "strength": 0.25}, "size": 0.35},
    "banner_yellow_text": {"base": {"brand": "yellow", "detail": "plaster", "contrast": 0.2}, "rough": {"tex": "plastic", "lo": 0.3, "hi": 0.4}, "size": 0.5},
    "banner_accent": {"base": {"brand": "orange", "detail": "plaster", "contrast": 0.2}, "rough": {"tex": "plastic", "lo": 0.4, "hi": 0.5}, "size": 0.5},
    "banner_ink": {"base": {"color": "#23271f", "detail": "plaster", "contrast": 0.2}, "rough": {"tex": "plastic", "lo": 0.4, "hi": 0.5}, "size": 0.5},
    # --- brand (signs only: CLAUDE.md section 2 rule 2) -------------------------------------------
    # aluminium composite sign, printed: faint print grain, satin lacquer with handling marks and dust
    "sign_panel": {"base": {"brand": "green", "detail": "plaster", "contrast": 0.55},
                   "rough": {"tex": "plastic", "lo": 0.26, "hi": 0.46, "wear": ("imperfections", 0.14)},
                   "normal": {"tex": "plastic", "strength": 0.2}, "size": 0.4},
    "sign_accent": {"base": {"brand": "yellow", "detail": "plaster", "contrast": 0.22},
                    "rough": {"tex": "plastic", "lo": 0.28, "hi": 0.38}, "normal": {"tex": "plastic", "strength": 0.15}, "size": 0.5},
    "sign_text": {"base": {"brand": "white", "detail": "plaster", "contrast": 0.6}, "rough": {"tex": "plastic", "lo": 0.3, "hi": 0.4}, "size": 0.5},
    # lightbox letters of the department signs: brand yellow acrylic faces, softly back-lit (bloom just catches it)
    "sign_glow": {"shader": "emissive", "emit_brand": "yellow", "strength": 1.6, "base_color": "#c9b200",
                  "rough": {"tex": "plastic", "lo": 0.25, "hi": 0.35}, "size": 0.5},
    # plain white print on banners / price boxes
    "print_white": {"base": {"color": "#ecebe6", "detail": "plaster", "contrast": 0.5}, "rough": {"tex": "plastic", "lo": 0.38, "hi": 0.5}, "size": 0.4},
    # produce-roll bags: thin translucent-looking HDPE film (satin, slightly yellowish)
    "bag_film": {"base": {"color": "#e8e2c2", "detail": "plastic", "contrast": 0.6}, "rough": {"tex": "plastic", "lo": 0.3, "hi": 0.5},
                 "normal": {"tex": "plaster", "strength": 0.6}, "size": 0.25},
    # --- transparent ------------------------------------------------------------------------------
    "glass": {"shader": "glass", "tint": "#eef5f2", "rough": {"tex": "fingerprints", "lo": 0.0, "hi": 0.08}, "size": 0.6},
    "acrylic": {"shader": "glass", "tint": "#f2f4f4", "rough": {"tex": "fingerprints", "lo": 0.02, "hi": 0.1}, "size": 0.6},
    "glass_dark": {"base": {"color": "#141516", "detail": "plaster", "contrast": 0.6},
                   "rough": {"tex": "fingerprints", "lo": 0.03, "hi": 0.14}, "size": 0.4},
    # --- emissive (radiance in Blender units; calibrated in stage 3 against lux targets) ----------
    "led_diffuser": {"shader": "emissive", "cct": 5500, "strength": 14.0, "base_color": "#d8d8d6", "rough": {"tex": "plastic", "lo": 0.5, "hi": 0.6}, "size": 0.5},
    "chiller_led": {"shader": "emissive", "cct": 6000, "strength": 10.0, "base_color": "#d8d8d6", "rough": {"tex": "plastic", "lo": 0.5, "hi": 0.6}, "size": 0.5},
    "led_spot": {"shader": "emissive", "cct": 3500, "strength": 40.0, "base_color": "#d8d8d6", "rough": {"tex": "plastic", "lo": 0.3, "hi": 0.4}, "size": 0.3},
    "screen_glow": {"shader": "emissive", "emit_hex": "#9db6d6", "strength": 1.2, "base_color": "#0d0e10", "rough": {"tex": "fingerprints", "lo": 0.05, "hi": 0.15}, "size": 0.3},
}


def _wh(size):
    return (float(size[0]), float(size[1])) if isinstance(size, (tuple, list)) else (float(size), float(size))


def _perforation(shape, size_wh, pitch: float, d: float):
    """Soft round-hole mask (1 = hole) for pegboard: holes of diameter d on a square pitch grid."""
    import numpy as np

    h, w = shape[0], shape[1]
    sx, sy = size_wh
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    mx = xx / w * sx  # metres
    my = yy / h * sy
    nx = max(1, round(sx / pitch))
    ny = max(1, round(sy / pitch))
    px_, py_ = sx / nx, sy / ny
    fx = (mx % px_) - px_ / 2
    fy = (my % py_) - py_ / 2
    r = np.sqrt(fx * fx + fy * fy)
    edge = max(1e-4, sx / w)
    return np.clip((d / 2 - r) / edge + 0.5, 0, 1).astype(np.float32)


def build_maps(key: str, spec: dict, io) -> dict:
    out = {"size": _wh(spec.get("size", 1.0)), "alpha": None}
    out["rough_size"] = _wh(spec.get("rough_size", spec.get("size", 1.0)))

    if spec.get("recipe") == "open_cell":
        res = TX.open_cell()
        out["albedo"] = io.save(f"{key}_albedo", res["albedo"], True)
        out["rough"] = io.save(f"{key}_rough", res["rough"], False)
        out["normal"] = io.save(f"{key}_normal", res["normal"], False)
        return out

    if spec.get("recipe") == "floor_tiles":
        res = TX.floor_tiles(io.load("terrazzo", "color"), io.load("terrazzo", "roughness"), 0.3, io.load("imperfections", "color"),
                             **spec.get("params", {}))
        out["albedo"] = io.save(f"{key}_albedo", res["albedo"], True)
        out["rough"] = io.save(f"{key}_rough", res["rough"], False)
        out["normal"] = io.save(f"{key}_normal", res["normal"], False)
        return out

    base = spec.get("base")
    if base is None:  # glass / emissive: tiny albedo from colour + detail
        hexc = spec.get("base_color") or spec.get("tint") or "#cccccc"
        base = {"color": hexc, "detail": "plaster", "contrast": 0.6}
    if "tex" in base:
        src = io.load(base["tex"], "color")
        alb = TX.albedo_from_texture(src, base["target"], base.get("sat", 1.0), base.get("contrast", 1.0), base.get("tint"))
    else:
        hexc = io.brand(base["brand"]) if "brand" in base else base["color"]
        alb = TX.albedo_from_color(hexc, io.load(base["detail"], "color" if base["detail"] != "fingerprints" else "roughness"), base.get("contrast", 0.15))
    perf = spec.get("perforate")
    if perf:
        holes = _perforation(alb.shape, _wh(spec.get("size", 1.0)), perf["pitch"], perf["d"])
        alb = alb * (1 - 0.88 * holes[..., None])
    out["albedo"] = io.save(f"{key}_albedo", alb, True)

    r = spec.get("rough", {"tex": "plastic", "lo": 0.4, "hi": 0.5})
    rsrc = io.load(r["tex"], "roughness" if r["tex"] not in ("imperfections",) else "color")
    rough = TX.roughness_from(rsrc, r["lo"], r["hi"])
    if "wear" in r:
        wtex, amount = r["wear"]
        wm = io.load(wtex, "color" if wtex == "imperfections" else "roughness")
        rough = TX.apply_wear(rough, TX.resize(TX.gray(wm), *rough.shape[:2]), amount)
    if perf:
        rh = _perforation(rough.shape, _wh(spec.get("size", 1.0)), perf["pitch"], perf["d"])
        rough = rough * (1 - rh) + 0.95 * rh
    out["rough"] = io.save(f"{key}_rough", rough, False)

    n = spec.get("normal")
    if n:
        out["normal"] = io.save(f"{key}_normal", TX.normal_strength(io.load(n["tex"], "normal"), n["strength"]), False)
    else:
        out["normal"] = None

    a = spec.get("alpha")
    if a:
        mask = TX.grid_mask(256, a.get("cells", 4)) if a["recipe"] == "grid" else TX.slot_mask(512)
        out["alpha"] = io.save(f"{key}_alpha", mask, False)
    return out
