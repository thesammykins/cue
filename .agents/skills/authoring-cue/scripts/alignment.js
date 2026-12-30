'use strict';

const Ink = require('./ink.js');
const { code } = require('./project.js');

// Use the editable SVGs themselves, not paths regenerated from the text file.
// Keep the original Béziers separate: the browser will stroke those with its
// own pen, rather than using Cue's fitted offsets again as the reference.
function inputs(project, files) {
  const result = {};
  for (const [name, svg] of Object.entries(files)) {
    const match = /^editable\/(?:icons\/([\w-]+)|glyphs\/(\d+)\/U\+([\dA-F]+))\.svg$/.exec(name);
    if (!match) continue;
    const [, icon, weight, hex] = match;
    const ch = icon || String.fromCharCode(parseInt(hex, 16));
    const id = icon ? 'icon:' + icon : 'glyph:' + code(ch);
    const source = icon ? project.icons[ch] : project.glyphs[ch];
    const pens = [];
    Ink.draw(source, +weight, !!icon, ({ origin, parts, radius, caps, closed }) => {
      const d =
        'M' +
        origin.join(' ') +
        parts.map((part) => '  LQC'[part.length] + part.slice(1).flat().join(' ')).join('') +
        (closed ? 'Z' : '');
      const points = [origin, ...parts.flatMap((part) => part.slice(1))];
      const reverse =
        !radius &&
        points.reduce((area, [x, y], i) => area + x * points.at(i - 1)[1] - y * points.at(i - 1)[0], 0) > 0;
      pens.push({ d, radius, reverse, tips: caps.map((cap) => Ink.pathData([cap.rim])), dot: !parts.length });
    });
    result[id + '/' + (weight || 0)] = { svg: String(svg), pens };
  }
  return result;
}

// This function is sent to a fresh Chromium session by verify.js.
function alignment({ canvas, pages, fail }) {
  const sizes = [16, 24, 32, 64, 128, 256, 290, 512, 1024];
  const stats = { sizes, comparisons: 0 };
  const alpha = (ctx) => ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
  // Allow antialiasing along the boundary. Never discard a faint line inside
  // otherwise solid ink, as a topology check at 50% coverage would do.
  function difference(a, b, w, h, rim) {
    const step = 4 * w;
    for (let y = rim; y < h - rim; y++) {
      for (let x = rim, i = y * step + 4 * rim + 3; x < w - rim; x++, i += 4) {
        if (Math.abs(a[i] - b[i]) < 16) continue;
        const black = a[i] === 255,
          white = a[i] === 0;
        if (!black && !white) continue;
        const radius = rim * 4,
          line = rim * step;
        if (
          a[i - 4] !== a[i] ||
          a[i + 4] !== a[i] ||
          a[i - step] !== a[i] ||
          a[i + step] !== a[i] ||
          a[i - radius] !== a[i] ||
          a[i + radius] !== a[i] ||
          a[i - line] !== a[i] ||
          a[i + line] !== a[i] ||
          a[i - line - radius] !== a[i] ||
          a[i + line - radius] !== a[i] ||
          a[i - line + radius] !== a[i] ||
          a[i + line + radius] !== a[i]
        )
          continue;
        if (Math.abs(a[i] - b[i]) > 160) return { x, y, reason: 'interior mismatch' };
        if (!black) continue;
        for (const stride of [4, step, step + 4, step - 4]) {
          const dx = stride === step ? 0 : 4,
            dy = stride === 4 ? 0 : 4;
          if (x < dx || x + dx >= w || y + dy >= h) continue;
          let streak = 1;
          while (streak < 5) {
            const j = i + stride * streak;
            // An acute inside corner can continue along a perfectly good
            // antialiased edge. Check both sides throughout the run.
            if (
              a[j] !== 255 ||
              b[j] >= 240 ||
              a[j - 4] !== 255 ||
              a[j + 4] !== 255 ||
              a[j - step] !== 255 ||
              a[j + step] !== 255
            )
              break;
            streak++;
          }
          if (streak === 5) return { x, y, reason: 'grey seam' };
        }
      }
    }
  }
  const probe = canvas(32, 32);
  probe.fill(new Path2D('M2 2H30V30H2Z'));
  const solid = alpha(probe);
  probe.clearRect(10, 11, 1, 1);
  const hole = alpha(probe);
  if (
    difference(solid, solid, 32, 32, 2) ||
    difference(solid, hole, 32, 32, 2)?.reason !== 'interior mismatch' ||
    difference(new Uint8Array(solid.length), solid, 32, 32, 2)?.reason !== 'interior mismatch'
  )
    throw Error('Alignment calibration failed for a pinhole or stray ink');
  for (const [x, y] of [
    [1, 0],
    [0, 1],
    [1, 1],
    [-1, 1],
  ]) {
    probe.globalCompositeOperation = 'source-over';
    probe.fillRect(2, 2, 28, 28);
    probe.globalCompositeOperation = 'destination-out';
    probe.fillStyle = 'rgba(0,0,0,0.2)';
    for (let i = -3; i <= 3; i++) probe.fillRect(16 + x * i, 16 + y * i, 1, 1);
    if (difference(solid, alpha(probe), 32, 32, 2)?.reason !== 'grey seam') throw Error('Missed grey seam');
    probe.fillStyle = 'black';
  }

  function check(target, weight, ch, advance, compact) {
    const { svg, pens } = window.cueArtwork[target + '/' + (weight || 0)];
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const paths = Array.from(doc.querySelectorAll('path'), (el) => new Path2D(el.getAttribute('d')));
    if (!paths.length || doc.querySelector('parsererror')) throw Error(`Invalid SVG for ${target}`);
    for (const px of sizes) {
      const scale = px / (weight ? 1000 : 24);
      const x = weight ? Math.ceil(0.2 * px) : 0,
        baseline = weight ? Math.ceil(1.06 * px) : 0;
      const y = baseline - (weight ? 0.72 * px : 0);
      const w = advance ? Math.ceil((advance / 1000 + 0.4) * px) + 2 : px;
      const h = weight ? Math.ceil(1.4 * px) + 2 : px;
      const edit = canvas(w, h),
        output = canvas(w, h),
        source = canvas(w, h);
      for (const ctx of [edit, source]) ctx.setTransform(scale, 0, 0, scale, x, y);
      for (const path of paths) edit.fill(path);
      if (weight) {
        output.font = `${weight} ${px}px Artwork`;
        output.fillText(ch, x, baseline);
      } else {
        output.scale(scale, scale);
        output.fill(compact);
      }
      const expected = alpha(edit),
        rendered = alpha(output);
      const compare = (a, b, label, rim) => {
        stats.comparisons++;
        const issue = difference(a, b, w, h, rim);
        if (!issue) return;
        const file = 'join-' + target.replace(/[^a-z0-9]/gi, '-') + `-${weight || 0}-${px}.png`;
        const zoom = canvas(960, 320);
        zoom.imageSmoothingEnabled = false;
        zoom.fillStyle = '#fff6dc';
        zoom.fillRect(0, 0, 960, 320);
        [source, edit, output].forEach((ctx, j) => {
          zoom.drawImage(ctx.canvas, issue.x - 20, issue.y - 20, 40, 40, j * 320, 0, 320, 320);
          zoom.strokeStyle = '#e32b5b';
          zoom.strokeRect(j * 320 + 159.5, 159.5, 9, 9);
        });
        if (Object.keys(pages).length < 24) pages[file] = zoom.canvas.toDataURL().split(',')[1];
        fail(target, issue.reason, {
          weight,
          px,
          label,
          pixel: [issue.x, issue.y],
          file: pages[file] ? file : null,
        });
        return true;
      };
      source.lineJoin = 'round';
      // A reversed cutout can cancel a stroke. Keep a signed coverage count
      // in that case: painting it black or erasing all layers are both wrong.
      const winding = pens.some((p) => p.reverse) ? new Int32Array(w * h) : null;
      for (const pen of pens) {
        if (winding) source.clearRect(-x / scale, -y / scale, w / scale, h / scale);
        const path = new Path2D(pen.d);
        if (!pen.radius) source.fill(path);
        else if (pen.dot) {
          const [cx, cy] = pen.d.slice(1).split(' ').map(Number),
            r = pen.radius;
          source.fill(
            new Path2D(
              `M${cx} ${cy - r}q${r} 0 ${r} ${r}q0 ${r} ${-r} ${r}q${-r} 0 ${-r} ${-r}q0 ${-r} ${r} ${-r}Z`,
            ),
          );
        } else {
          source.lineWidth = 2 * pen.radius;
          source.stroke(path);
          for (const tip of pen.tips) source.fill(new Path2D(tip));
        }
        if (winding) {
          const layer = alpha(source),
            sign = pen.reverse ? -1 : 1;
          for (let i = 0; i < winding.length; i++) winding[i] += layer[4 * i + 3] * sign;
        }
      }
      if (winding) {
        const image = source.createImageData(w, h);
        for (let i = 0; i < winding.length; i++) image.data[4 * i + 3] = Math.abs(winding[i]);
        source.putImageData(image, 0, 0);
      }
      const original = alpha(source);
      // Independent source comparison allows for the quadratic fit plus
      // integer point rounding. The SVG and TrueType share integer points.
      if (
        compare(expected, rendered, 'SVG to export', 2) ||
        compare(original, expected, 'pen to SVG', px >= 512 ? 3 : 2)
      )
        break;
    }
  }
  return { check, stats };
}

module.exports = { inputs, alignment };
