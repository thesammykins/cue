"""Compatible Cue masters and fixed-pitch OpenType variations. See references/mono.md."""

import argparse
import json
import subprocess
import tempfile
from io import BytesIO
from itertools import product
from math import radians, tan
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.otlLib.builder import buildStatTable
from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.tables import otTables as ot
from fontTools.ttLib.tables._g_l_y_f import GlyphCoordinates
from fontTools.ttLib.tables.TupleVariation import TupleVariation
from fontTools.varLib import builder
from fontTools.varLib.models import VariationModel, normalizeLocation

SCRIPTS = Path(__file__).parent
WEIGHTS = {
    100: "Thin",
    200: "ExtraLight",
    300: "Light",
    350: "Book",
    400: "Regular",
    450: "Retina",
    500: "Medium",
    550: "Demi",
    600: "SemiBold",
    700: "Bold",
    800: "ExtraBold",
    900: "Black",
}
WIDTHS = {60: "Compressed", 70: "Condensed", 80: "Narrow", 90: "Compact", 100: "Normal"}
SLANTS = {0: "Upright", -16: "Oblique"}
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


def build_variable(font, text, *, separators=(), symbols=(), operators=None):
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
    for w, d, s in product(WEIGHTS, WIDTHS, SLANTS):
        label = (
            " ".join(
                v
                for v in (
                    WIDTHS[d] if d != 100 else "",
                    WEIGHTS[w] if w != 400 else "",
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
                "postscriptfontname": (family + "-" + label).replace(" ", ""),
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
                    for v, label in values.items()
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
            v = fit(
                getattr(g, "coordinates", []),
                cell,
                advance,
                0 if key in operators else s,
            )
            if any(
                not 0 <= x <= advance * len(operators.get(key, " "))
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
    return font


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
    from quality import validate

    dest = Path(dest)
    if dest.exists() or dest.suffix.lower() != ".ttf":
        raise ValueError("Choose a new .ttf path.")
    font, ids, operators = assemble(masters(build), customize)
    project = json.loads((Path(build) / "project.json").read_bytes())
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        file = Path(tmp) / dest.name
        font.save(file)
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
