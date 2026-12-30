"""Resolve the winding of static outlines without flattening the editable SVG."""

import json
import sys

try:
    import pathops
except ImportError:
    raise SystemExit(
        "Install skia-pathops==0.9.2 in the Python environment used by Cue."
    )


def merge(rings):
    path = pathops.Path()
    for ring in rings:
        path.moveTo(*ring[0][:2])
        items = iter(ring[1:])
        for x, y, on in items:
            if on:
                path.lineTo(x, y)
            else:
                path.quadTo(x, y, *next(items)[:2])
        path.close()
    path.simplify(clockwise=True)
    result = []
    for contour in path.contours:
        ring = []
        for verb, pts in contour:
            if verb not in (0, 1, 2, 5):
                raise ValueError("Expected only lines and quadratics")
            for i, (x, y) in enumerate(pts):
                ring.append((round(x), round(y), i == len(pts) - 1))
        # Intersections can leave microscopic loops. A contour with no
        # area on the integer grid must not go back into the font.
        if len(set(p[:2] for p in ring)) >= 3 and contour.area >= 1:
            result.append(ring)
    if rings and not result:
        raise ValueError("A glyph disappeared during winding resolution.")
    return result


if __name__ == "__main__":
    json.dump(
        [merge(g) for g in json.load(sys.stdin)], sys.stdout, separators=(",", ":")
    )
