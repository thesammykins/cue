'use strict';

const Ink = require('./ink.js');
const { code } = require('./project.js');
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const length = (a) => Math.hypot(...a);
const round = (n) => Number(n.toFixed(3));

// Sample the actual pen end, including the two different corner radii. Testing
// just the centre or a circular cap misses oblique T joins.
function rimPoints(rim) {
  const points = [rim[0]];
  for (let i = 1; i < rim.length; i++) {
    if (!rim[i][2]) {
      for (let k = 1; k < 10; k++) points.push(Ink.bezier(rim.slice(i - 1, i + 2), k / 10));
    } else points.push(rim[i]);
  }
  return points;
}

function spans(stroke) {
  const result = [];
  for (const part of stroke.parts) {
    const steps = part.length === 2 ? 1 : 32;
    let a = part[0];
    for (let i = 1; i <= steps; i++) {
      const b = steps === 1 ? part[1] : Ink.bezier(part, i / steps);
      const delta = sub(b, a),
        size = length(delta);
      if (size) result.push({ a, unit: delta.map((n) => n / size), size });
      a = b;
    }
  }
  return result;
}

function nearest(point, segments) {
  let distance = Infinity,
    near;
  for (const { a, unit, size } of segments) {
    const v = sub(point, a),
      projection = dot(v, unit);
    const over = Math.max(0, -projection, projection - size);
    const normal = [unit[1], -unit[0]],
      side = dot(v, normal);
    const d = over * over + side * side;
    if (d < distance) {
      distance = d;
      near = { side, over, normal, d };
    }
  }
  return near;
}

// Use non-zero winding, as in the exported SVG. Another stroke may cover a
// join completely, or a reversed contour may have removed ink from it.
function inkAt([x, y], rings) {
  let winding = 0;
  for (const ring of rings) {
    let a = ring.at(-1);
    for (const b of ring) {
      if (a[1] > y !== b[1] > y && x < a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]))
        winding += b[1] > a[1] ? 1 : -1;
      a = b;
    }
  }
  return winding !== 0;
}

// Two approaching terminals can have identical endpoint heights but form a
// notch between their differently angled cuts. Find their common supporting
// line, then probe just inside it. This works at any rotation and before a
// small raster has hidden the notch. A continuous bend has no competing caps.
function crowns(strokes, report, tolerance) {
  const caps = [];
  let outlines;
  for (const pen of strokes) {
    for (const b of pen.caps) {
      for (const a of caps) {
        const delta = sub(b.p, a.p);
        if (length(delta) > pen.radius + a.pen.radius + 4 * tolerance || dot(a.t, b.t) <= 0) continue;
        if (dot(delta, sub(a.t, b.t)) < -tolerance) continue;
        const axis = a.t.map((v, i) => v + b.t[i]);
        const side = [axis[1], -axis[0]];
        if (dot(side, delta) < 0) side.forEach((v, i) => (side[i] = -v));
        const left = rimPoints(a.rim),
          right = rimPoints(b.rim);
        let low = -1,
          high = 1;
        for (let step = 0; step < 20; step++) {
          const tilt = (low + high) / 2;
          const v = axis.map((x, i) => x + tilt * side[i]);
          const normal = v.map((n) => n / length(v));
          const peak = (p, q) => (dot(p, normal) > dot(q, normal) ? p : q);
          const start = left.reduce(peak),
            span = sub(right.reduce(peak), start);
          const difference = dot(span, normal);
          if (difference > 0) high = tilt;
          else low = tilt;
          if (Math.abs(difference) > tolerance / 100) continue;
          if (Math.min(dot(a.t, normal), dot(b.t, normal)) <= 0.45 || dot(span, side) <= 0) break;
          outlines ??= strokes.flatMap((p) => p.rings.map(rimPoints));
          for (let i = 1; i < 20; i++) {
            const point = span.map((d, j) => start[j] + (d * i) / 20 - tolerance * normal[j]);
            if (inkAt(point, outlines)) continue;
            report(pen, 'split apex', { against: a.pen.id, from: a.p, to: b.p, point: point.map(round) });
            break;
          }
          break;
        }
      }
    }
    for (const cap of pen.caps) caps.push({ ...cap, pen });
  }
}

// Keep the sagitta of each quadratic chord below a quarter of the test
// tolerance. The opposite edge may have different Bézier break points.
function flatten(ring, tolerance) {
  const points = [ring[0]];
  for (let i = 1; i < ring.length; i++) {
    const b = ring[i];
    if (b[2]) points.push(b);
    else {
      const a = ring[i - 1],
        c = ring[++i];
      const n = Math.max(1, Math.ceil(Math.sqrt(length(sub(sub(c, b), sub(b, a))) / tolerance)));
      for (let k = 1; k <= n; k++) points.push(Ink.bezier([a, b, c], k / n));
    }
  }
  return points;
}

// Two opaque layers that end on the same edge are not a continuous fill:
// coverage of 50% over 50% only gives 75%. Check the finished outlines,
// including the closing segment, rather than only a pen's centreline.
function seams(strokes, report, tolerance) {
  const edges = [];
  for (const pen of strokes) {
    for (const ring of pen.outlines) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring.at(i - 1),
          b = ring[i];
        const delta = sub(b, a),
          size = length(delta);
        if (size < 10 * tolerance) continue;
        const u = delta.map((v) => v / size),
          n = [u[1], -u[0]];
        for (const other of edges) {
          if (other.pen === pen) continue;
          const start = sub(other.a, a),
            end = sub(other.b, a);
          // A tenth of a design unit at 32 px is still only 0.13 pixels
          // of overlap. Test long opposing edges out to ~1/200 of the em.
          const band = Math.max(tolerance, Math.abs(dot(start, n)), Math.abs(dot(end, n)));
          if (band > 5 * tolerance) continue;
          const lo = Math.max(0, Math.min(dot(start, u), dot(end, u)));
          const hi = Math.min(size, Math.max(dot(start, u), dot(end, u)));
          if (hi - lo < 10 * band) continue;
          const mid = u.map((v, k) => a[k] + (v * (lo + hi)) / 2);
          const inside = (shape, sign) =>
            inkAt(
              mid.map((v, k) => v + sign * 2 * band * n[k]),
              shape.outlines,
            );
          // Reject opposing walls only. Same-side layers, a cutout or an
          // intersection covered by a third stroke don't expose a join.
          const side = (shape) => Number(inside(shape, 1)) - Number(inside(shape, -1));
          if (side(pen) * side(other.pen) !== -1 || strokes.some((s) => inside(s, 1) && inside(s, -1)))
            continue;
          return report(pen, 'shared edge seam', { against: other.pen.id, point: mid.map(round) });
        }
        edges.push({ a, b, pen });
      }
    }
  }
}

function joins(strokes, report, tolerance, regular) {
  if (strokes.length > 1) {
    for (const pen of strokes) pen.outlines = pen.rings.map((ring) => flatten(ring, tolerance));
    seams(strokes, report, tolerance);
  }
  crowns(strokes, report, tolerance);
  for (const pen of strokes) {
    // Test the actual rounded contour too. A detour into the stroke and
    // immediately back can turn into a long grey seam in a rasterizer even
    // when a binary winding mask says the whole area is solid.
    for (const ring of pen.rings) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring.at(i - 1),
          b = ring[i],
          c = ring[(i + 1) % ring.length];
        if (!a[2] || !b[2] || !c[2]) continue;
        const depth = Math.min(length(sub(a, b)), length(sub(b, c)));
        if (depth > 8 * tolerance && length(sub(a, c)) < Math.min(3 * tolerance, depth * 0.08))
          report(pen, 'outline needle', { point: b.slice(0, 2).map(round), depth: round(depth) });
      }
    }
    for (const { start, p, t, rim } of pen.caps) {
      for (const wall of strokes) {
        if (!wall.segments.length) continue;
        if (!wall.radius) {
          // A fill has no centreline. Follow the stem through its actual
          // winding boundary and check whether the cut comes out again.
          const behind = p.map((v, i) => v - t[i] * (1.25 * pen.radius + tolerance));
          const side = [t[1], -t[0]];
          // A narrow ornament sitting inside the stem is not a wall.
          if (nearest(p, wall.segments).d > (pen.radius + tolerance) ** 2 ||
            ![-1, 0, 1].every((k) => inkAt(behind.map((v, i) => v + k * pen.radius * side[i]), wall.outlines)))
            continue;
          const rimOutside = rimPoints(rim).filter(
            (q) => !strokes.some((s) => s !== pen && inkAt(q, s.outlines)),
          );
          const overrun = Math.max(0, ...rimOutside.map((q) => Math.sqrt(nearest(q, wall.segments).d)));
          if (overrun > tolerance)
            report(pen, 'cap through fill', { against: wall.id, point: p.map(round), overrun: round(overrun) });
          continue;
        }
        // A loop can end on its own stem. Skip the approach and its adjacent
        // bend, otherwise the end always finds itself at distance zero.
        const segments =
          wall !== pen
            ? wall.segments
            : spans({ parts: start ? pen.parts.slice(2) : pen.parts.slice(0, -2) });
        if (!segments.length) continue;
        const { side, normal, over, d } = nearest(p, segments);
        const across = dot(t, normal);
        // A curve returning obliquely into a wall of similar weight can
        // leave just one shoulder of the cut visible. The resulting kink
        // needn't reverse direction, change topology or stick out of bounds.
        if (
          (start ? pen.parts[0] : pen.parts.at(-1)).length > 2 &&
          Math.abs(across) < Math.sin(Math.PI / 8) &&
          Math.abs(pen.radius - wall.radius) < 0.15 * wall.radius &&
          over <= tolerance &&
          d < (0.7 * wall.radius) ** 2
        ) {
          const edges = [rim[0], rim.at(-1)].map((q) => Math.sqrt(nearest(q, segments).d) - wall.radius);
          if (Math.min(...edges) < -tolerance && Math.max(...edges) > tolerance)
            report(pen, 'uneven curve return', {
              against: wall.id,
              point: p.map(round),
              shoulder: round(Math.max(...edges)),
            });
        }
        // An open loop returning tangentially to its starting cut (e.g. e)
        // leaves the side of the cap visible. Close the loop or move the
        // endpoint onto an interior crossbar instead.
        if (wall === pen && d < (tolerance * 3) ** 2) {
          for (const segment of segments) {
            if (Math.abs(dot(t, segment.unit)) < 0.94 || nearest(p, [segment]).d >= (tolerance * 3) ** 2)
              continue;
            // A straight continuation covers the end completely. A curve
            // turns away from the straight cap and can expose its corner.
            if (Math.abs(dot(t, segment.unit)) > 0.99999 && d < 1e-8) continue;
            report(pen, 'exposed loop end', { point: p.map(round) });
            break;
          }
        }
        // A nearly parallel join can leave a sliver of the end outside a
        // curved wall. Follow its rim, not just the endpoint normal. The
        // exposed arc of a bump enters and leaves the receiving wall.
        if (Math.abs(across) < 0.52 && d < wall.radius ** 2) {
          let inside = false,
            bump = 0;
          for (const q of rimPoints(rim)) {
            const hit = nearest(q, segments);
            const depth = Math.sqrt(hit.d) - wall.radius;
            if (depth <= 0) {
              if (bump > tolerance) {
                report(pen, 'exposed tangent cap', {
                  against: wall.id,
                  point: p.map(round),
                  overrun: round(bump),
                });
                break;
              }
              inside = true;
            } else if (
              inside &&
              hit.over <= tolerance &&
              !strokes.some(
                (s) =>
                  s !== pen &&
                  s !== wall &&
                  s.radius &&
                  s.segments.length &&
                  nearest(q, s.segments).d < s.radius ** 2,
              )
            )
              bump = Math.max(bump, depth);
          }
        }
        if (over > tolerance || Math.abs(across) < 0.52) continue;
        const direction = Math.sign(across);
        const point = p.map(round);
        const gap = -side * direction - wall.radius - pen.radius * Math.abs(across);
        if (gap > -pen.radius && gap < tolerance * 5) {
          const clearance =
            Math.min(...rimPoints(rim).map((q) => Math.sqrt(nearest(q, segments).d))) - wall.radius;
          if (clearance > 1e-6 && clearance < tolerance * 5)
            report(pen, 'hairline gap', { against: wall.id, point, gap: round(clearance) });
        }
        // A heavy leg can pierce a thin serif before its centre reaches it.
        if (side * direction > wall.radius + pen.radius || -side * direction > wall.radius + pen.radius * Math.SQRT2)
          continue;
        let excess = 0;
        for (const q of rimPoints(rim)) {
          const hit = nearest(q, segments);
          if (hit.over > tolerance || dot(hit.normal, normal) < 0.75) continue;
          const depth = hit.side * direction - wall.radius;
          if (depth <= excess) continue;
          // The return stroke at a corner (or a third stroke) can hide the cap.
          if (
            strokes.some(
              (s) =>
                s !== pen &&
                s !== wall &&
                s.radius &&
                s.segments.length &&
                nearest(q, s.segments).d < s.radius ** 2,
            )
          )
            continue;
          excess = depth;
        }
        // Test short transverse spurs against the original proportions.
        // A long crossing (e.g. a crossbar) doesn't become a T just
        // because a heavier pen covers a larger fraction of the stem.
        const spur = regular && Math.abs(across) > 0.94 && pen.segments.reduce((n, s) => n + s.size, 0) > 4 * pen.radius;
        if (excess > tolerance && ((side * direction <= wall.radius && excess < pen.radius) || spur))
          report(pen, 'cap through stroke', {
            against: wall.id,
            point,
            overrun: round(excess),
            retract: round((excess + tolerance) / Math.abs(across)),
          });
      }
    }
  }
}

function lines(strokes, report, unit, checkSource) {
  const seen = new Set();
  const runs = [];
  for (const pen of strokes) {
    const record = (points) => {
      const key = JSON.stringify([pen.radius, points]),
        reversed = JSON.stringify([pen.radius, [...points].reverse()]);
      if (checkSource && (seen.has(key) || seen.has(reversed)))
        report(pen, 'duplicate segment', { point: points[0] });
      seen.add(key);
    };
    if (!pen.parts.length) record([pen.origin]);
    const parts = pen.parts.slice();
    if (!pen.radius && length(sub(parts.at(-1).at(-1), pen.origin)) > 1e-6)
      parts.push([parts.at(-1).at(-1), pen.origin]);
    for (const [idx, part] of parts.entries()) {
      record(part);
      if (part.length !== 2) continue;
      const [a, b] = part,
        delta = sub(b, a),
        size = length(delta);
      const drift = Math.min(...delta.map(Math.abs));
      if (checkSource && size >= 1.25 * unit && drift > 0 && drift <= 0.2 * unit && drift / size < 0.035)
        report(pen, 'nearly axial segment', { from: a, to: b, drift: round(drift) });
      const next = parts[idx + 1] ?? (pen.closed ? parts[0] : null);
      if (checkSource && next?.length === 2) {
        const v = sub(next[1], next[0]);
        if (dot(delta, v) < -0.99999 * size * length(v)) report(pen, 'doubled back', { point: b });
      }
      if (!pen.radius) continue;
      const u = delta.map((n) => n / size),
        normal = [u[1], -u[0]];
      for (const other of runs) {
        const distance = dot(sub(other.a, a), normal);
        if (Math.abs(dot(sub(other.b, a), normal) - distance) > 1e-6) continue;
        const ends = [dot(sub(other.a, a), u), dot(sub(other.b, a), u)];
        const overlap = Math.min(size, Math.max(...ends)) - Math.max(0, Math.min(...ends));
        const width = pen.radius + other.pen.radius;
        if (
          checkSource &&
          other.pen !== pen &&
          Math.abs(distance) > 1e-6 &&
          Math.abs(distance) < 0.12 * unit &&
          overlap >= -width
        )
          report(pen, 'offset alignment', {
            against: other.pen.id,
            from: a,
            to: b,
            drift: round(Math.abs(distance)),
          });
        const gap = overlap > 0 ? Math.abs(distance) - width : -overlap - width;
        if (overlap <= 0 && Math.abs(distance) > 1e-6) continue;
        if (gap > 1e-6 && gap < 0.125 * unit)
          report(pen, 'hairline gap', { against: other.pen.id, from: a, to: b, gap: round(gap) });
        if (
          checkSource &&
          Math.abs(distance) <= 1e-6 &&
          overlap > 1e-5 &&
          (Math.abs(overlap - size) > 1e-5 ||
            Math.abs(overlap - other.size) > 1e-5 ||
            other.pen.radius !== pen.radius)
        )
          report(pen, 'retraced line', { against: other.pen.id, from: a, to: b, overlap: round(overlap) });
      }
      runs.push({ a, b, size, pen });
    }
  }
}

// Keep each pen's two walls together. A reversed fill may cut an opening out
// of earlier lines. Only opposite windings need a shared compound path.
function editable(strokes, icon, item, shapes) {
  const layers = [];
  for (const pen of strokes) {
    const ring = pen.rings[0];
    pen.negative =
      !pen.radius &&
      ring.reduce((sum, [x, y], i) => sum + x * ring.at(i - 1)[1] - y * ring.at(i - 1)[0], 0) > 0;
    const group = [pen];
    for (let i = layers.length - 1; i >= 0; i--) {
      if (
        layers[i].some(
          (p) =>
            p.negative !== pen.negative &&
            p.box[0] < pen.box[2] &&
            p.box[2] > pen.box[0] &&
            p.box[1] < pen.box[3] &&
            p.box[3] > pen.box[1],
        )
      )
        group.unshift(...layers.splice(i, 1)[0]);
    }
    layers.push(group);
  }
  const view = icon ? '0 0 24 24' : `-170 -290 ${item.advance + 340} 1290`;
  const paths = layers.map((group) => {
    const rings = group.flatMap((pen) => pen.rings);
    const index = icon ? null : shapes.push(rings) - 1;
    const id = group[0].id,
      lines = group.map((p) => p.line + 1).join(' ');
    return (merged) =>
      `  <path id="stroke-${id}" data-line="${lines}" d="${Ink.pathData(icon ? rings : merged[index])}"/>\n`;
  });
  return (merged) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}" fill="#000000">\n` +
    paths.map((path) => path(merged)).join('') +
    '</svg>\n';
}

function box(rings) {
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of rings)
    for (const [x, y] of ring) {
      bounds[0] = Math.min(bounds[0], x);
      bounds[1] = Math.min(bounds[1], y);
      bounds[2] = Math.max(bounds[2], x);
      bounds[3] = Math.max(bounds[3], y);
    }
  return bounds;
}

// A detached mark can be perfectly drawn and still sit over the wrong column.
// Group the upper pens by height, including both dots of a diaeresis.
function upperMark(pens) {
  const sorted = [...pens].sort((a, b) => a.box[1] - b.box[1]);
  if (!sorted.length) return;
  const first = sorted[0];
  let [left, top, right, bottom] = first.box;
  for (const {
    box: [x, y, r, b],
  } of sorted.slice(1)) {
    if (y > bottom) {
      if (bottom - top < Math.max(...pens.map((p) => p.box[3])) - y)
        return { pen: first, x: (left + right) / 2 };
      return;
    }
    left = Math.min(left, x);
    right = Math.max(right, r);
    bottom = Math.max(bottom, b);
  }
}

function accent(key, glyphs, strokes, report) {
  const [base, mark, extra] = key.normalize('NFD');
  if (extra || !/^[A-Za-z]$/.test(base) || !/^[\u0302\u0304\u0306\u0307\u0308\u030a\u030c]$/.test(mark))
    return;
  // These use a caron beside the stem rather than a centred wedge above it.
  if (mark === '\u030c' && 'dLlt'.includes(base)) return;
  const upper = upperMark(strokes);
  if (!upper) return;
  const cell = glyphs[key].advance;
  let anchor = cell / 2;
  if (base === 'i' || base === 'j') {
    if (!glyphs[base]) return;
    const pens = [];
    Ink.draw(glyphs[base], 400, false, (p) => pens.push({ box: box(p.rings) }));
    const dot = upperMark(pens);
    if (!dot) return;
    anchor = dot.x;
  }
  if (Math.abs(upper.x - anchor) > cell * 0.04)
    report(upper.pen, 'accent drift', {
      anchor: round(anchor),
      center: upper.x,
      offset: round(upper.x - anchor),
    });
}

// Scan rounded TrueType outlines only for pairs whose boxes intersect. Use
// winding, not a bounding rectangle: a tucked pair can have overlapping boxes.
function scan(rings) {
  const rows = new Map();
  function edge([x, y], [u, v]) {
    if (y === v) return;
    const sign = Math.sign(v - y);
    for (let j = Math.ceil(Math.min(y, v) - 0.5); j + 0.5 < Math.max(y, v); j++) {
      if (!rows.has(j)) rows.set(j, []);
      rows.get(j).push([x + ((u - x) * (j + 0.5 - y)) / (v - y), sign]);
    }
  }
  for (const ring of rings) {
    let a = ring[0];
    for (let i = 1; i < ring.length; i++) {
      const b = ring[i];
      if (b[2]) {
        edge(a, b);
        a = b;
        continue;
      }
      const c = ring[++i],
        start = a;
      const n = Math.ceil(Math.sqrt(length(sub(sub(c, b), sub(b, start))))) || 1;
      for (let k = 1; k <= n; k++) {
        const q = Ink.bezier([start, b, c], k / n);
        edge(a, q);
        a = q;
      }
    }
    edge(a, ring[0]);
  }
  for (const [y, crossings] of rows) {
    const spans = [];
    let winding = 0;
    for (const [x, delta] of crossings.sort((a, b) => a[0] - b[0])) {
      if (!winding) spans.push(x);
      winding += delta;
      if (!winding) spans.push(x);
    }
    rows.set(y, spans);
  }
  return rows;
}

function spacing(project, weight, drawings, target, issues) {
  const rules = Ink.pairs(project);
  const shapes = drawings.filter((g) => g.weight === weight);
  for (const a of shapes)
    for (const b of shapes) {
      if (target && a.name !== target && b.name !== target) continue;
      const pair = a.key + b.key;
      const adjust = rules.get(pair)?.[weight / 100 - 4] || 0;
      for (const shift of adjust ? [0, adjust] : [0]) {
        const offset = project.glyphs[a.key].advance + shift;
        if (a.box[2] < b.box[0] + offset - 1 || a.box[3] <= b.box[1] || a.box[1] >= b.box[3]) continue;
        a.rows ??= scan(a.rings);
        b.rows ??= scan(b.rings);
        let last,
          touching = 0;
        outer: for (const [y, left] of a.rows) {
          const right = b.rows.get(y);
          if (right && Math.abs(right[0] + offset - left.at(-1)) <= 1) {
            touching = last === y - 1 ? touching + 1 : 1;
            last = y;
            if (touching >= 12) {
              issues.push({
                target: a.name,
                reason: 'pair seam',
                pair,
                weight,
                adjust: shift,
                point: [round(left.at(-1)), y + 0.5],
              });
              break;
            }
          }
          if (!right || left.at(-1) <= right[0] + offset) continue;
          for (let i = 0; i < left.length; i += 2)
            for (let j = 0; j < right.length; j += 2) {
              const x = Math.max(left[i], right[j] + offset);
              if (Math.min(left[i + 1], right[j + 1] + offset) - x > 0.5) {
                issues.push({
                  target: a.name,
                  reason: 'pair overlap',
                  pair,
                  weight,
                  adjust: shift,
                  point: [round(x), y + 0.5],
                });
                break outer;
              }
            }
        }
      }
    }
}

function check(project, target, files) {
  const issues = [];
  const glyphs = [];
  const layers = [],
    drawingsByFile = new Map();
  let drawings = 0;
  for (const icon of [true, false]) {
    for (const [key, item] of Object.entries(icon ? project.icons : project.glyphs)) {
      if (!key.trim()) continue;
      const name = icon ? 'icon:' + key : 'glyph:' + code(key);
      const selected = !target || name === target;
      if (!selected && (icon || target.startsWith('icon:'))) continue;
      if (selected) drawings++;
      for (const weight of icon ? [null] : Object.keys(Ink.weights).map(Number)) {
        const strokes = [];
        Ink.draw(item, weight, icon, (pen) => {
          pen.id = strokes.length + 1;
          if (selected) pen.segments = spans(pen);
          if (!icon)
            pen.rings = pen.rings.map((r) => r.map(([x, y, on]) => [Math.round(x), Math.round(y), on]));
          pen.box = box(pen.rings);
          strokes.push(pen);
        });
        if (!icon) {
          const rings = strokes.flatMap((s) => s.rings);
          glyphs.push({ key, name, weight, rings, box: box(rings) });
        }
        if (!selected) continue;
        const report = (pen, reason, context) =>
          issues.push({ target: name, stroke: pen.id, line: pen.line + 1, weight, reason, ...context });
        // TrueType bearings include off-curve points, even when every painted pixel fits.
        if (!icon && project.monospace) {
          if (weight === 400) accent(key, project.glyphs, strokes, report);
          for (const pen of strokes) {
            const [left, , right] = pen.box;
            if (left < 0 || right > item.advance)
              report(pen, 'outside mono cell', { left, right, advance: item.advance });
          }
        }
        lines(strokes, report, icon ? 1 : 1000 / 24, icon || weight === 400);
        joins(strokes, report, icon ? 0.025 : 1.25, icon || weight === 400);
        if (files) {
          const path = icon ? `icons/${key}` : `glyphs/${weight}/${code(key)}`;
          drawingsByFile.set(`editable/${path}.svg`, editable(strokes, icon, item, layers));
        }
      }
    }
  }
  if (!drawings) throw Error('Choose a visible glyph or icon target.');
  for (const w of Object.keys(Ink.weights)) spacing(project, Number(w), glyphs, target, issues);
  if (files && !issues.length) {
    // Simplify folds in the inner offset of each pen independently. Joining
    // every layer together would prevent moving a stroke in an SVG editor.
    const merged = layers.length ? Ink.merge(layers) : [];
    for (const [name, svg] of drawingsByFile) files[name] = svg(merged);
  }
  return { ok: issues.length === 0, drawings, issues };
}

let calibrated = false;
module.exports = function checked(project, target, files) {
  if (!calibrated) {
    require('./calibrate.js')(check);
    calibrated = true;
  }
  return check(project, target, files);
};
