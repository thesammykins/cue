"""Compatible Cue masters and fixed-pitch OpenType variations. See references/mono.md."""

import argparse
import json
import subprocess
import tempfile
from array import array
from io import BytesIO
from itertools import product
from math import radians, tan
from pathlib import Path

import pathops
from fontTools.fontBuilder import FontBuilder
from fontTools.otlLib.builder import buildStatTable
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.tables import otTables as ot
from fontTools.ttLib.tables._g_l_y_f import GlyphCoordinates
from fontTools.ttLib.tables.ttProgram import Program
from fontTools.ttLib.tables.TupleVariation import TupleVariation
from fontTools.varLib import builder
from fontTools.varLib.models import VariationModel, normalizeLocation

SCRIPTS = Path(__file__).parent
WEIGHTS = {
    100: "Thin",
    200: "XLight",
    300: "Light",
    350: "Book",
    400: "Regular",
    450: "Retina",
    500: "Medium",
    550: "Demi",
    600: "SemiBold",
    700: "Bold",
    800: "XBold",
    900: "Black",
}
WIDTHS = {60: "60%", 70: "70%", 80: "80%", 90: "90%", 100: "Normal"}
SLANTS = {0: "Upright", -16: "Obl"}
AXES = [
    ("wght", "Weight", WEIGHTS, 400),
    ("wdth", "Width", WIDTHS, 100),
    ("slnt", "Slant", SLANTS, 0),
]


def masters(build, pens=(44, 90, 147)):
    """Recheck the reviewed source before sampling one common Bézier partition."""
    if not __debug__:
        raise ValueError("Checks require Python without -O.")
    if len(pens) != 3 or not 0 < pens[0] < pens[1] < pens[2] <= 147:
        raise ValueError("Choose three increasing pen widths up to 147.")
    subprocess.run(
        ["node", SCRIPTS / "cli.js", "verify", build],
        check=True,
        stdout=subprocess.DEVNULL,
    )
    js = """const [dir,file,pen,maxPen]=process.argv.slice(1);
      const I=require(dir+'/ink.js'), p=require(dir+'/project.js').readProject(require('fs').readFileSync(file,'utf8'));
      if (!p.monospace) throw Error('Start from a monospace Cue drawing.');
      process.stdout.write(I.font(p,400,{pen:+pen,maxPen:+maxPen}));"""
    return {
        w: TTFont(
            BytesIO(
                subprocess.check_output(
                    [
                        "node",
                        "-e",
                        js,
                        SCRIPTS.resolve(),
                        Path(build) / "project.json",
                        str(p),
                        str(pens[-1]),
                    ]
                )
            ),
            recalcTimestamp=False,
        )
        for w, p in zip([100, 400, 900], pens)
    }


def fit(points, cell, advance, slant):
    """Shear at natural width before condensing. Keep a floor on stem width."""
    if not points:
        return GlyphCoordinates()
    ratio = advance / cell
    if not slant:
        return GlyphCoordinates((round(x * ratio), y) for x, y in points)
    shear = tan(radians(-slant))
    padding = cell * 0.025

    # When a tall accented letter fills the cell, sacrificing its entire
    # stem to keep the angle can turn it into a single diagonal. Reduce the
    # lean only after using the available sidebearings and 22% of the width.
    def offsets(amount):
        return [
            (x - cell / 2) * (1 - 0.22 * amount) + (y - 315) * shear for x, y in points
        ]

    low, high = 0, 1
    xs = offsets(0)
    limit = cell - 2 * padding
    if max(xs) - min(xs) > limit:
        for _ in range(14):
            mid = (low + high) / 2
            xs = offsets(mid)
            if max(xs) - min(xs) > limit:
                low = mid
            else:
                high = mid
        xs = offsets(high)
        if max(xs) - min(xs) > limit:
            low, high = 0, shear
            for _ in range(14):
                shear = (low + high) / 2
                xs = offsets(1)
                if max(xs) - min(xs) > limit:
                    high = shear
                else:
                    low = shear
            shear = low
            xs = offsets(1)
    center = max(padding - min(xs), min(cell - padding - max(xs), cell / 2))
    return GlyphCoordinates(
        (round((v + center) * ratio), y) for v, (_, y) in zip(xs, points)
    )


def trim_retraces(glyph):
    """Clean simple, unhinted artwork after rounding, before interpolation."""
    if glyph.isComposite() or glyph.program.getBytecode():
        raise ValueError("Trim simple outlines before adding instructions")
    # Coincident contours can change edge coverage even when the filled
    # region is identical. Resolve the winding, never delete a loop in
    # isolation. Rounding a new intersection can create another shared edge.
    overlap = glyph.flags[0] & 64
    for attempt in range(4):
        _trim_points(glyph)
        path = pathops.Path()
        glyph.draw(path.getPen(), None)
        seen = set()
        for verb, points in path:
            if verb == pathops.PathVerb.MOVE:
                start = prev = points[0]
                continue
            # Include the implicit closing edge and all handles. Two curves
            # with the same endpoints can enclose a real lens.
            edge = (prev, *(points or (start,)))
            prev = edge[-1]
            if edge[0] == edge[-1]:
                continue
            if edge in seen or edge[::-1] in seen:
                break
            seen.add(edge)
        else:
            return
        if attempt == 3:
            raise ValueError(f"Repeated outline after rounding: {edge}")
        path.simplify(clockwise=True)
        pen = TTGlyphPen(None)
        path.draw(pen)
        merged = pen.glyph()
        if not merged.numberOfContours:
            raise ValueError("No ink after resolving repeated segments")
        glyph.coordinates = merged.coordinates
        glyph.flags = merged.flags
        glyph.flags[0] |= overlap
        glyph.endPtsOfContours = merged.endPtsOfContours
        glyph.numberOfContours = merged.numberOfContours


def _trim_points(glyph):
    start = 0
    points = []
    ends = []
    for end in glyph.endPtsOfContours:
        ring = [
            (glyph.coordinates[i], glyph.flags[i] & 1) for i in range(start, end + 1)
        ]
        start = end + 1
        while len(ring) > 2:
            for i, (pt, on) in enumerate(ring):
                if not on:
                    continue
                if ring[i - 1] == (pt, 1):
                    del ring[i]
                elif ring[i - 2] == (pt, 1):
                    ring = ring[i:] + ring[:i]
                    del ring[-2:]
                elif (
                    len(ring) >= 5
                    and not ring[i - 1][1]
                    and ring[i - 1] == ring[i - 3]
                    and ring[i - 2][1]
                    and ring[i - 4] == (pt, 1)
                ):
                    ring = ring[i:] + ring[:i]
                    del ring[-4:]
                else:
                    continue
                break
            else:
                break
        # A whole loop can collapse to a line when an intersection is
        # rounded. Count distinct coordinates, not just on-curve flags.
        if len({pt for pt, _ in ring}) >= 3:
            points.extend(ring)
            ends.append(len(points) - 1)
    if not ends:
        raise ValueError("No ink after rounding the imported drawing")
    if len(points) != len(glyph.coordinates):
        # FreeType's rasterisation mode depends on OVERLAP_SIMPLE.
        overlap = glyph.flags[0] & 64
        glyph.coordinates = GlyphCoordinates(pt for pt, _ in points)
        glyph.flags = array("B", (on for _, on in points))
        glyph.flags[0] |= overlap
        glyph.endPtsOfContours = ends
        glyph.numberOfContours = len(ends)


def build_variable(
    font, text, *, separators=(), symbols=(), operators=None, dotted_rings=()
):
    """Add axes to the regular master. Pass text as {name: {weight: glyph}}.

    Grid pieces and symbol artwork never lean. Symbols other than dividers
    keep their aspect ratio. All glyphs share the same advance variation.
    """
    operators = operators or {}
    for key, sequence in operators.items():
        if (
            key not in text
            or key in font.getBestCmap().values()
            or not isinstance(sequence, str)
            or len(sequence) < 2
            or any(ord(c) not in font.getBestCmap() for c in sequence)
        ):
            raise ValueError(
                "Only unencoded operator substitutions may span multiple cells."
            )
    advances = {m[0] for m in font["hmtx"].metrics.values()}
    if not font["post"].isFixedPitch or len(advances) != 1:
        raise ValueError("The base font must have a single fixed pitch.")
    cell = advances.pop()
    narrow = round(cell * 0.60)
    if not any(
        g[100].numberOfContours and g[100].coordinates != g[900].coordinates
        for name, g in text.items()
        if name != ".notdef"
    ):
        raise ValueError(
            "No stroke changes weight. Draw a variable-width pen before exporting."
        )
    axes = [
        (tag, min(vals), default, max(vals), name) for tag, name, vals, default in AXES
    ]
    ranges = {tag: (lo, default, hi) for tag, lo, default, hi, _ in axes}
    names = []
    family = font["name"].getDebugName(16) or font["name"].getDebugName(1)
    # Legacy menus have 31 characters for the family and all style names.
    weights = {
        w: str(w) if len(family) + len(label) + 9 > 31 and w != 400 else label
        for w, label in WEIGHTS.items()
    }
    for w, d, s in product(WEIGHTS, WIDTHS, SLANTS):
        label = (
            " ".join(
                v
                for v in (
                    WIDTHS[d] if d != 100 else "",
                    weights[w] if w != 400 else "",
                    SLANTS[s] if s else "",
                )
                if v
            )
            or "Regular"
        )
        names.append(
            {
                "location": {"wght": w, "wdth": d, "slnt": s},
                "stylename": label,
                "postscriptfontname": (family + "-" + label)
                .replace(" ", "")
                .replace("%", "pct"),
            }
        )
    fb = FontBuilder(font=font)
    fb.setupFvar(axes, names)
    buildStatTable(
        font,
        [
            {
                "tag": tag,
                "name": name,
                "values": [
                    dict(
                        value=v,
                        name=label,
                        flags=2 if v == default else 0,
                        **({"linkedValue": 700} if tag == "wght" and v == 400 else {}),
                    )
                    for v, label in (weights if tag == "wght" else values).items()
                ],
            }
            for tag, name, values, default in AXES
        ],
        windowsNames=True,
        macNames=False,
    )
    locations = list(product([400, 100, 900], [100, 60], [0, -16]))
    model = VariationModel(
        [
            normalizeLocation({"wght": w, "wdth": d, "slnt": s}, ranges)
            for w, d, s in locations
        ],
        axisOrder=list(ranges),
    )
    variations = {}
    width = {"wdth": (-1, -1, 0)}
    for key in font.getGlyphOrder():
        base = font["glyf"][key]
        if base.isComposite():
            raise ValueError(f"{key}: flatten components before varying the outlines.")
        points = getattr(base, "coordinates", GlyphCoordinates())
        if points and font["hmtx"][key][1] != min(x for x, _ in points):
            raise ValueError(
                f"{key}: align the left bearing with xMin before generating deltas."
            )
        if key not in text:
            if any(
                not 0 <= x <= cell
                or not font["hhea"].descent <= y <= font["hhea"].ascent
                for x, y in points
            ):
                raise ValueError(f"{key}: extra drawing outside the cell.")
            scale = narrow / cell
            square = key in symbols and key not in separators
            delta = [
                (round(x * scale) - x, round((y - 338) * (scale - 1)) if square else 0)
                for x, y in points
            ]
            delta.extend([(0, 0), (narrow - cell, 0), (0, 0), (0, 0)])
            variations[key] = [TupleVariation(width, delta)]
            continue
        values = []
        for w, d, s in locations:
            g = text[key][w]
            if g.numberOfContours != base.numberOfContours or (
                points
                and (
                    g.endPtsOfContours != base.endPtsOfContours or g.flags != base.flags
                )
            ):
                raise ValueError(
                    f"{key}: mismatched point order or on-curve flags at {w}."
                )
            advance = narrow if d == 60 else cell
            span = len(operators.get(key, " "))
            v = fit(
                getattr(g, "coordinates", []),
                cell * span,
                advance * span,
                s,
            )
            if any(
                not 0 <= x <= advance * span
                or not font["hhea"].descent <= y <= font["hhea"].ascent
                for x, y in v
            ):
                raise ValueError(f"{key}: ink leaves cell at {w}, {d}, {s}.")
            if (w, d, s) == (400, 100, 0) and v != points:
                raise ValueError(
                    f"{key}: regular master differs from the default outline."
                )
            v.extend([(0, 0), (advance, 0), (0, 0), (0, 0)])
            values.append(v)
        deltas = model.getDeltas(values)
        variations[key] = [
            TupleVariation(support, list(delta))
            for support, delta in zip(model.supports[1:], deltas[1:])
            if any(x or y for x, y in delta)
        ]
    fb.setupGvar(variations)
    # One shared HVAR row for shaping engines which don't read phantom points.
    regions = builder.buildVarRegionList([width], list(ranges))
    data = builder.buildVarData([0], [[narrow - cell]])
    table = ot.HVAR()
    table.Version = 0x10000
    table.VarStore = builder.buildVarStore(regions, [data])
    table.AdvWidthMap = builder.buildVarIdxMap(
        [0] * len(variations), font.getGlyphOrder()
    )
    table.LsbMap = table.RsbMap = None
    font["HVAR"] = newTable("HVAR")
    font["HVAR"].table = table
    # Preserve any cell-edge instructions and enable smart dropout on
    # monochrome devices. Hinted fonts use integer ppem for grid fitting.
    if "prep" not in font:
        font["prep"] = newTable("prep")
        font["prep"].program = Program()
    prep = font["prep"].program
    prep.fromAssembly(
        [
            *prep.getAssembly(),
            "PUSHB[ ] 4 3 INSTCTRL[ ] PUSHW[ ] 511 SCANCTRL[ ] PUSHB[ ] 4 SCANTYPE[ ]",
        ]
    )
    font["head"].flags |= 8
    fit_cells(font, (k for k in font.getGlyphOrder() if k not in operators))
    for key in dotted_rings:
        fit_dotted_ring(font, key)
    return font


def fit_cells(font, keys):
    """Fit a whole drawing to the terminal's rounded advance, not just its tips."""
    maxp = font["maxp"]
    maxp.maxStackElements = max(maxp.maxStackElements, 129)
    for key in keys:
        g = font["glyf"][key]
        if not g.numberOfContours:
            continue
        # Keep vertical grid instructions. The phantom points after the last
        # contour supply the *current* advance, including fractional widths.
        n = len(g.coordinates)
        ins = list(g.program.getAssembly())
        ins.extend(
            (
                "SVTCA[1] RTG[ ]",
                f"PUSHW[ ] {n + 1} MDAP[1] PUSHW[ ] {n} SRP1[ ] PUSHW[ ] {n + 1} SRP2[ ]",
            )
        )
        for start in range(0, n, 128):
            indices = range(start, min(n, start + 128))
            ins.append(
                "PUSH[ ] "
                + " ".join(map(str, indices))
                + f" {len(indices)} SLOOP[ ] IP[ ]"
            )
        g.program.fromAssembly(ins)
        maxp.maxSizeOfInstructions = max(
            maxp.maxSizeOfInstructions, len(g.program.getBytecode())
        )


def fit_dotted_ring(font, key):
    """Protect an enclosed mark when the pen gets thinner than a screen pixel.

    The first two contours are the inner and outer offsets of one closed pen.
    They run in opposite directions. The third is a centred, filled dot.
    All distances in the hint program are in 1/64 px.
    """
    g = font["glyf"][key]
    points = g.coordinates
    ends = g.endPtsOfContours
    if len(ends) != 3 or ends[1] != 2 * ends[0] + 1:
        raise ValueError(f"{key}: expected paired offsets and one filled dot")
    n = ends[0] + 1

    def coord(p):
        return f"PUSHW[ ] {p} GC[0]"

    def edges(start, stop):
        ix = range(start, stop)
        # Break ties at the top on both sides. Measuring opposite corners
        # mistakes the slant of a narrow dot for extra stroke width.
        return min(ix, key=lambda i: (points[i][0], -points[i][1])), max(
            ix, key=lambda i: (points[i][0], points[i][1])
        )

    pitch = coord(len(points) + 1)
    inside, outside, dot = (edges(0, n), edges(n, 2 * n), edges(2 * n, len(points)))
    l, r = (points[i][0] for i in dot)
    wall = points[inside[0]][0] - points[outside[0]][0]
    if not (wall > 0 and points[inside[0]][0] < l < r < points[inside[1]][0]):
        raise ValueError(f"{key}: the dot must sit inside the ring")
    # Reserve two one-pixel walls, two gaps and a dot in five columns.
    # Blend back towards the original width, slant and weight as space grows.
    ins = [*g.program.getAssembly(), "SVTCA[1]", f"{pitch} PUSHW[ ] 704 LT[ ] IF[ ]"]
    mix = f"{pitch} PUSHW[ ] 320 SUB[ ] PUSHB[ ] 0 MAX[ ] PUSHB[ ] 8 MUL[ ]"
    for start, bounds, margin in [(0, inside, 72), (n, outside, 7)]:
        left, right = (points[p][0] for p in bounds)
        for i in range(start, start + n):
            fraction = round(64 * (points[i][0] - left) / (right - left))
            ins.append(
                f"PUSHW[ ] {i} {pitch} PUSHW[ ] {2 * margin} SUB[ ] PUSHB[ ] {fraction} MUL[ ] PUSHB[ ] {margin} ADD[ ] DUP[ ] {coord(i)} SWAP[ ] SUB[ ] {mix} MUL[ ] ADD[ ] SCFS[ ]"
            )
    ins.append("EIF[ ]")
    # Only thicken a wall when its projected thickness drops below the
    # minimum. A counter can otherwise break on diagonals even at 24 px.
    for axis, minimum in [(0, 80), (1, 83)]:
        if axis:
            ins.append("SVTCA[0]")
        for i in range(n):
            j = 2 * n - i - 1
            for p, q in [(i, j), (j, i)]:
                delta = points[p][axis] - points[q][axis]
                target = round(abs(delta) * minimum / wall)
                if target:
                    ins.append(
                        f"PUSHW[ ] {p} {coord(p)} DUP[ ] {coord(q)} SUB[ ] ABS[ ] PUSHW[ ] {target} SWAP[ ] SUB[ ] PUSHB[ ] 0 MAX[ ] PUSHW[ ] {32 if delta > 0 else -32} MUL[ ] ADD[ ] SCFS[ ]"
                    )
    ins.extend(
        ["SVTCA[1]", f"{coord(dot[1])} {coord(dot[0])} SUB[ ] PUSHW[ ] 88 LT[ ] IF[ ]"]
    )
    for i in range(2 * n, len(points)):
        offset = round((2 * points[i][0] - l - r) * 45 / (r - l))
        ins.append(
            f"PUSHW[ ] {i} {pitch} PUSHB[ ] 32 MUL[ ] PUSHW[ ] {offset} ADD[ ] SCFS[ ]"
        )
    ins.append("EIF[ ]")
    g.program.fromAssembly(ins)
    size = len(g.program.getBytecode())
    if size > 65535:
        raise ValueError(f"{key}: simplify the ring before grid fitting")
    font["maxp"].maxSizeOfInstructions = max(font["maxp"].maxSizeOfInstructions, size)


def assemble(sources, customize=None):
    """Keep the original, now unencoded, glyph IDs available to the raster gate."""
    font = sources[400]
    order = list(font.getGlyphOrder())
    ids = {chr(cp): font.getGlyphID(name) for cp, name in font.getBestCmap().items()}
    text = {key: {w: f["glyf"][key] for w, f in sources.items()} for key in order}
    options = customize(font, text) if customize else {}
    if font.getGlyphOrder()[: len(order)] != order:
        raise ValueError("Append extra glyphs without reordering the source glyphs.")
    operators = {
        font.getGlyphID(k): seq for k, seq in options.get("operators", {}).items()
    }
    return build_variable(font, text, **options), ids, operators


def publish(build, dest, customize=None):
    from quality import check_publication, validate

    dest = Path(dest)
    if dest.exists() or dest.suffix.lower() != ".ttf":
        raise ValueError("Choose a new .ttf path.")
    font, ids, operators = assemble(masters(build), customize)
    project = json.loads((Path(build) / "project.json").read_bytes())
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        file = Path(tmp) / dest.name
        font.save(file)
        check_publication(TTFont(file), project)
        report = validate(file, project["glyphs"], ids, operators)
        dest.hardlink_to(file)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Build a checked fixed-pitch variable font from a verified Cue export."
    )
    parser.add_argument("build", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    print(json.dumps(publish(args.build, args.output)))
