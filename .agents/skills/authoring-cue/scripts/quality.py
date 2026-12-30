"""Probe the saved variable font, including unencoded alternates. No font fallback."""

import subprocess
import tempfile
from ctypes import string_at
from itertools import product
from pathlib import Path

import freetype as ft
import numpy as np
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from scipy import ndimage


def inspect_ink(a, check):
    dark = a >= 128
    if not dark.any():
        return "missing ink"
    parts = ndimage.label(dark, np.ones((3, 3)))[1]
    labels, count = ndimage.label(~np.pad(dark, 1))
    # Label 1 is the exterior. At a sharp junction a few antialiased
    # pixels can surround an isolated white speck. Never lose a real eye.
    areas = np.bincount(labels.ravel())[2:]
    if (
        parts != check["parts"]
        or count - 1 < check["holes"]
        or (areas > 6).sum() > check["holes"]
    ):
        return f"{parts} components, {count - 1} openings; expected {check['parts']}, {check['holes']}"
    return seam(a)


def seam(a):
    # A grey ridge with solid ink on opposite sides. Follow the ridge
    # through diagonals instead of assuming an exactly horizontal join.
    solid = a == 255
    inside = (solid[1:-1, 2:] & solid[1:-1, :-2]) | (solid[2:, 1:-1] & solid[:-2, 1:-1])
    line = inside & (a[1:-1, 1:-1] < 240) & (a[1:-1, 1:-1] > 0)
    if line.sum() >= 5:
        islands, _ = ndimage.label(line, np.ones((3, 3)))
        if any(
            max(r.stop - r.start for r in box) >= 5
            for box in ndimage.find_objects(islands)
        ):
            return "interior grey seam"


def raster(face, gid, flags=ft.FT_LOAD_NO_HINTING):
    face.load_glyph(gid, ft.FT_LOAD_RENDER | flags)
    b = face.glyph.bitmap
    return np.frombuffer(
        string_at(b._FT_Bitmap.buffer, b.rows * b.pitch), dtype=np.uint8
    ).reshape(b.rows, b.pitch)[:, : b.width]


def grid_joins(face):
    # These Unicode characters are continuous rules by definition. Compare
    # every column or row to its neighbour, including fractional cell sizes.
    checks = 0
    rules = [(c, face.get_char_index(ord(c))) for c in "│┃║█─━═"]
    for px in [*range(12, 49), 64, 93, 96, 128, 256]:
        face.set_pixel_sizes(0, px)
        for ch, gid in rules:
            if not gid:
                continue
            a = raster(face, gid, ft.FT_LOAD_DEFAULT)
            slot = face.glyph
            if not a.any():
                raise ValueError(f"{ch} at {px}px: empty grid drawing")
            if ch in "─━═█":
                if (
                    slot.bitmap_left
                    or a.shape[1] * 64 != slot.advance.x
                    or (a[:, :1] != a).any()
                ):
                    raise ValueError(
                        f"{ch} at {px}px: horizontal rule breaks or leaves the cell"
                    )
                checks += 1
            if ch in "│┃║█":
                if (
                    slot.bitmap_top * 64 != face.size.ascender
                    or (slot.bitmap_top - a.shape[0]) * 64 != face.size.descender
                    or (a[:1] != a).any()
                ):
                    raise ValueError(
                        f"{ch} at {px}px: vertical rule breaks or leaves the row"
                    )
                checks += 1
    return checks


def check_operator(font, face, seq, gid, advance):
    for enabled in (False, True):
        buf = hb.Buffer()
        buf.add_str(seq)
        buf.direction, buf.script = "ltr", "Latn"
        hb.shape(font, buf, {"dlig": enabled})
        output = [g.codepoint for g in buf.glyph_infos]
        if [g.cluster for g in buf.glyph_infos] != list(range(len(seq))) or any(
            p.x_advance != advance or p.y_advance or p.x_offset or p.y_offset
            for p in buf.glyph_positions
        ):
            raise ValueError(f"{seq}: lost cursor stops or changed pitch")
        if not enabled and output != [font.get_nominal_glyph(ord(c)) for c in seq]:
            raise ValueError(f"{seq}: operator replacement active by default")
    if output[0] != gid or any(not n or raster(face, n).any() for n in output[1:]):
        raise ValueError(
            f"{seq}: draw the entire operator once with blank continuation cells"
        )
    for px in (16, 23, 41, 64, 93, 157, 310, 512):
        face.set_pixel_sizes(0, px)
        ink = raster(face, gid)
        pitch = advance * px / face.units_per_EM
        if seam(ink):
            raise ValueError(f"{seq} at {px}px: interior grey seam")
        for i in range(1, len(seq)):
            x = round(i * pitch) - face.glyph.bitmap_left
            # At reading size the whole line may be lighter than 50%.
            # Compare coverage to the two neighbours at the joint instead.
            line = ink[:, x - 1 : x + 2]
            if (
                not 1 <= x < ink.shape[1] - 1
                or not (line > 0).all(axis=1).any()
                or np.any(
                    line[:, 1].astype(int) + 15 < np.minimum(line[:, 0], line[:, 2])
                )
            ):
                raise ValueError(f"{seq} at {px}px: seam across cell {i}")


def validate(path, glyphs, ids, operators=None):
    operators = operators or {}
    path = Path(path)
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(
            ["ots-sanitize", path, Path(tmp) / "sanitised.ttf"],
            check=True,
            stdout=subprocess.DEVNULL,
        )
    f = TTFont(path, checkChecksums=2)
    axes = [(a.axisTag, a.minValue, a.defaultValue, a.maxValue) for a in f["fvar"].axes]
    if axes != [("wght", 100, 400, 900), ("wdth", 60, 100, 100), ("slnt", -16, 0, 0)]:
        raise ValueError(f"Unexpected variation axes: {axes}")
    instances = {tuple(i.coordinates[t] for t, *_ in axes) for i in f["fvar"].instances}
    if len(instances) != 120 or len(f["fvar"].instances) != 120:
        raise ValueError("Missing or duplicate named locations.")
    if not f["post"].isFixedPitch or "kern" in f or "GPOS" in f:
        raise ValueError("Use one fixed pitch without pair adjustments.")
    if set(ids) != set(glyphs) or len(set(ids.values())) != len(ids):
        raise ValueError("The glyph IDs must cover every source drawing exactly once.")
    cell = glyphs[" "]["advance"]
    face = ft.Face(str(path))
    face.set_pixel_sizes(0, 310)
    shaper = hb.Font(hb.Face(path.read_bytes()))
    if any(not 0 < gid < face.num_glyphs for gid in ids.values()):
        raise ValueError("Glyph ID outside the exported font.")
    probes = list(product((100, 400, 550, 900), (100, 60), (0, -16))) + [
        (225, 83, 0),
        (225, 83, -7),
        (762, 71, 0),
        (762, 71, -13),
    ]
    grid = instances | set(probes)
    for w, d, s in sorted(grid):
        shaper.set_variations({"wght": w, "wdth": d, "slnt": s})
        advance = cell + (round(cell * 0.6) - cell) * (100 - d) / 40
        measured = shaper.get_glyph_h_advance(0)
        if abs(measured - advance) > 0.51:
            raise ValueError(f"{w}/{d}/{s}: expected pitch {advance}, got {measured}")
        for gid in range(face.num_glyphs):
            if shaper.get_glyph_h_advance(gid) != measured:
                raise ValueError(
                    f"gid {gid}, {w}/{d}/{s}: broken pitch (expected {advance})"
                )
    marks = [(ch, g) for ch, g in glyphs.items() if g["d"]]
    if not marks:
        raise ValueError("A variable font needs a drawing.")
    upright = {}
    grid_checks = 0
    for w, d, s in probes:
        face.set_var_design_coords([w, d, s])
        shaper.set_variations({"wght": w, "wdth": d, "slnt": s})
        grid_checks += grid_joins(face)
        for gid, seq in operators.items():
            check_operator(shaper, face, seq, gid, shaper.get_glyph_h_advance(0))
        face.set_pixel_sizes(0, 310)
        for ch, glyph in marks:
            desc = f"U+{ord(ch):04X} gid {ids[ch]}, {w}/{d}/{s}"
            check = glyph.get("check", {})
            if "parts" not in check or "holes" not in check:
                raise ValueError(
                    f"{desc}: declare check.parts and check.holes in the source."
                )
            a = raster(face, ids[ch])
            problem = inspect_ink(a, check)
            if problem:
                raise ValueError(f"{desc}: {problem}")
            # The fitter spends up to 22% of the width. At a 22-unit
            # compressed hairline, rounding each edge can cost another unit.
            ink = int(a.sum())
            if not s:
                upright[ch] = ink
            elif not 0.73 <= ink / upright[ch] <= 1.05:
                raise ValueError(
                    f"{desc}: slanted ink area is {ink / upright[ch]:.1%} of upright"
                )
    return {
        "presets": len(instances),
        "advances": len(grid) * face.num_glyphs,
        "rasters": len(probes) * len(marks),
        "operatorPairs": len(probes) * len(operators),
        "gridChecks": grid_checks,
    }
