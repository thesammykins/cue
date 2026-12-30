"""Probe the saved variable font, including unencoded alternates. No font fallback."""

import subprocess
import tempfile
from ctypes import string_at
from itertools import combinations, pairwise, product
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
    components, parts = ndimage.label(dark, np.ones((3, 3)))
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
    if check.get("retain") and parts > 1:
        # Match the icon gate: a half-covered pixel can pass the component
        # count without leaving a legible mark.
        peak = min(a[components == part].max() for part in range(1, parts + 1))
        if peak < 153:
            return f"faint detached mark (peak {peak}/255, need 153)"
    return seam(a)


def seam(a):
    # A grey ridge with solid ink on opposite sides. Follow the ridge
    # through diagonals instead of assuming an exactly horizontal join.
    solid = a == 255
    inside = (solid[1:-1, 2:] & solid[1:-1, :-2]) | (solid[2:, 1:-1] & solid[:-2, 1:-1])
    line = inside & (a[1:-1, 1:-1] < 240) & (a[1:-1, 1:-1] > 0)
    if line.sum() >= 5:
        islands, _ = ndimage.label(line, np.ones((3, 3)))
        for y, x in ndimage.find_objects(islands):
            h, w = y.stop - y.start, x.stop - x.start
            if max(h, w) < 5:
                continue
            # The very tip of an acute notch can fit in one column. Coverage
            # then falls steadily from solid ink to a widening open space.
            # A real seam can reach an edge too, but has a flat or uneven run.
            if min(h, w) == 1:
                strip = a[y.start : y.stop + 2, x.start : x.stop + 2]
                if w > h:
                    strip = strip.T
                if strip[0, 1] == 0:
                    strip = strip[::-1]
                profile = strip[:, 1].astype(int)
                ramp = np.linspace(profile[1], profile[-2], len(profile) - 2)
                if (
                    profile[0] == 255
                    and profile[-1] == 0
                    and max(strip[-1, 0], strip[-1, 2]) < 255
                    and (np.diff(profile) < 0).all()
                    # Allow one 1/64-pixel step on each edge.
                    and np.abs(profile[1:-1] - ramp).max() <= 8
                ):
                    continue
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


def reading_sizes(face, glyphs, ids, locations):
    """Check actual hinted pixels, including unencoded alternate drawings."""
    retained = {
        ids[ch]: g["check"]
        for ch, g in glyphs.items()
        if g.get("check", {}).get("retain")
    }
    encoded = {gid for _, gid in face.get_chars() if gid} | set(ids.values())
    groups = []
    for chars in (
        "0O",
        "1Il|",
        "5S",
        "8B",
        "2Z",
        "6G",
        "&8",
        "i!",
        "qg",
        "UV",
        "co",
        "mn",
        "@0",
        ".,",
        ":;",
        "`'",
        "-~",
        "[](){}",
        "<>",
    ):
        group = {}
        for ch in chars:
            gid = face.get_char_index(ord(ch))
            if gid in group:
                raise ValueError(f"{group[gid]} and {ch} share one coding glyph")
            if gid:
                group[gid] = ch
        if len(group) > 1:
            groups.append(group)
    compare = {gid for group in groups for gid in group}
    # A pair can lose its distinction between named presets, even when
    # both drawings still have the expected number of openings.
    focused = compare | retained.keys()
    checks = features = pairs = 0
    closest = {}
    for loc in locations:
        face.set_var_design_coords(list(loc))
        everyday = loc in {(400, 100, 0), (700, 100, 0)}
        limit = 0.10 if everyday else 0.04
        kind = "regularBold" if everyday else "other"
        full = loc in {
            (400, 100, 0),
            (700, 100, 0),
            (100, 60, -16),
            (900, 60, -16),
            (762, 71, -13),
        }
        selected = encoded if full else focused
        if not selected:
            continue
        for px in range(12, 49):
            face.set_pixel_sizes(0, px)
            cells = {}
            for gid in selected:
                a = raster(face, gid, ft.FT_LOAD_PEDANTIC)
                checks += 1
                slot = face.glyph
                x = slot.bitmap_left
                pitch = slot.advance.x // 64
                if (x < 0 and a[:, :-x].any()) or (
                    pitch - x < a.shape[1] and a[:, max(0, pitch - x) :].any()
                ):
                    raise ValueError(
                        f"gid {gid}, {loc}, {px}px: ink outside hinted advance"
                    )
                if gid in compare:
                    y = 2 * px - slot.bitmap_top
                    cell = np.zeros((3 * px, pitch), dtype=np.int16)
                    cell[y : y + a.shape[0], max(0, x) : x + a.shape[1]] = a[
                        :, max(0, -x) : pitch - x
                    ]
                    cells[gid] = cell
                if gid in retained and pitch >= 5:
                    samples = {"hinted": a}
                    if everyday:
                        samples["light"] = raster(face, gid, ft.FT_LOAD_TARGET_LIGHT)
                        samples["unhinted"] = raster(face, gid)
                    for mode, ink in samples.items():
                        problem = inspect_ink(ink, retained[gid])
                        if problem:
                            raise ValueError(
                                f"gid {gid}, {loc}, {px}px: {mode} retained detail: {problem}"
                            )
                        features += 1
            for group in groups:
                for a, b in combinations(group, 2):
                    diff = np.abs(cells[a] - cells[b]).sum()
                    union = np.maximum(cells[a], cells[b]).sum()
                    delta = float(diff / max(1, union))
                    if diff < 128 or delta < limit:
                        raise ValueError(
                            f"{group[a]} and {group[b]}, {loc}, {px}px: indistinct coding glyphs "
                            f"({delta:.1%}, {diff / 255:.2f} pixels; need {limit:.0%} and 0.5 pixels)"
                        )
                    if kind not in closest or delta < closest[kind]["difference"]:
                        closest[kind] = {
                            "pair": group[a] + group[b],
                            "difference": delta,
                            "axes": loc,
                            "px": px,
                        }
                    pairs += 1
    return {
        "hintedRasters": checks,
        "retainedDetails": features,
        "distinctions": pairs,
        "closest": closest,
    }


def check_publication(font, project):
    """Check the final installable face after customisation or conversion."""
    pub = project.get("publication")
    if not pub:
        return
    names = font["name"].getDebugName
    version = pub["version"]
    if f"{font['head'].fontRevision:.3f}" != version:
        raise ValueError("Font revision differs from publication.version")
    expected = {
        3: f"{version};{project['vendor']};{names(6)}",
        5: "Version " + version,
        8: pub["publisher"],
        9: pub["designer"],
        10: pub["description"],
        11: pub["url"],
        13: pub["license"],
        14: pub["licenseUrl"],
    }
    for index, value in expected.items():
        if names(index) != value:
            raise ValueError(f"Publication mismatch in name ID {index}")


def validate(path, glyphs, ids, operators=None):
    from variable import SLANTS, WEIGHTS, WIDTHS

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
    if instances != set(product(WEIGHTS, WIDTHS, SLANTS)) or len(
        f["fvar"].instances
    ) != len(instances):
        raise ValueError("Missing or duplicate named locations.")
    names = f["name"].getDebugName
    family = names(16) or names(1)
    for attr in ("subfamilyNameID", "postscriptNameID"):
        labels = [names(getattr(i, attr)) for i in f["fvar"].instances]
        if not all(labels) or len(set(labels)) != len(labels):
            raise ValueError("Missing or duplicate preset names")
        if attr == "subfamilyNameID" and any(
            len(family) + 1 + len(label) > 31 for label in labels
        ):
            raise ValueError("Shorten the family or style for a 31-character menu")
    cmap = f.getBestCmap()
    for cp, key in cmap.items():
        other = chr(cp).swapcase()
        if len(other) != 1 or other == chr(cp):
            continue
        if ord(other) not in cmap:
            raise ValueError(f"U+{cp:04X}: missing case partner {other}")
        if key == cmap[ord(other)]:
            raise ValueError(f"U+{cp:04X}: two cases map to the same glyph")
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
    weights = sorted(WEIGHTS)
    weights += [(a + b) // 2 for a, b in pairwise(weights)]
    probes = list(product(weights, WIDTHS, (0, -8, -16))) + [
        (225, 83, 0),
        (225, 83, -7),
        (762, 71, 0),
        (762, 71, -13),
    ]
    for w, d, s in probes:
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
    reading = reading_sizes(face, glyphs, ids, probes)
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
        **reading,
        "presets": len(instances),
        "locations": len(probes),
        "advances": len(probes) * face.num_glyphs,
        "rasters": len(probes) * len(marks),
        "operatorPairs": len(probes) * len(operators),
        "gridChecks": grid_checks,
    }
