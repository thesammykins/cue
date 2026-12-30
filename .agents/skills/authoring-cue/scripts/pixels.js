'use strict';

// Runs in Chromium against the embedded files. Measure real ink, not control points.
module.exports = async function* proof(weights, alignment) {
  const project = JSON.parse(document.getElementById('cue-project').textContent);
  const glyphs = [...document.querySelectorAll('.glyph')];
  const icons = [...document.querySelectorAll('.cell .symbol:last-child')];
  const measurements = { glyphs: {}, icons: {}, pairs: [], warnings: [], errors: [] };
  const pages = {};
  const em = 256,
    grid = 48;
  // One-pixel steps matter: a diagonal can lose a counter at 17 but not 16 or 18.
  const sizes = [...Array.from({ length: 37 }, (_, i) => 12 + i), 64, 96, 128];
  const iconSizes = sizes.filter((px) => px >= 16);
  const round = (x) => Math.round(x * 100) / 100;
  const canvas = (width, height) => {
    const el = document.createElement('canvas');
    el.width = width;
    el.height = height;
    return el.getContext('2d', { willReadFrequently: true });
  };
  const warn = (target, reason, info) => measurements.warnings.push({ target, reason, ...info });
  const fail = (target, reason, info) => measurements.errors.push({ target, reason, ...info });
  const audit = alignment({ canvas, pages, fail });

  // Scan alpha once per rendering. Keep row envelopes for fitting and a binary
  // mask for confirming overlap. Empty space between the bars of an E is not ink.
  function mask(ctx) {
    const { width: w, height: h } = ctx.canvas;
    const pixels = ctx.getImageData(0, 0, w, h).data;
    const ink = new Uint8Array(w * h),
      left = new Int32Array(h).fill(w),
      right = new Int32Array(h).fill(-1);
    let l = w,
      r = -1,
      t = h,
      b = -1;
    for (let y = 0, i = 0; y < h; y++) {
      for (let x = 0; x < w; x++, i++)
        if (pixels[4 * i + 3] >= 128) {
          ink[i] = 1;
          if (x < left[y]) left[y] = x;
          right[y] = x;
        }
      if (right[y] >= 0) {
        l = Math.min(l, left[y]);
        r = Math.max(r, right[y]);
        t = Math.min(t, y);
        b = y;
      }
    }
    return { w, h, ink, left, right, pixels, box: [l, t, r + 1, b + 1] };
  }

  // A stroke entering a ring can dent the opening without changing the hole
  // count. Trace the perimeter of the white region, ignoring islands inside it.
  function counter(target, weight, px, { w, h }, region) {
    for (const edge of ['top', 'bottom', 'left', 'right']) {
      const vertical = edge === 'left' || edge === 'right';
      const sign = edge === 'left' || edge === 'top' ? -1 : 1;
      const side = new Float64Array(vertical ? h : w).fill(-Infinity);
      for (const n of region) {
        const x = n % w,
          y = Math.floor(n / w);
        const i = vertical ? y : x;
        side[i] = Math.max(side[i], sign * (vertical ? x : y));
      }
      // A convex edge rises to a peak and falls. Scan towards the peak from
      // both ends to find the deepest local reversal on either slope.
      const peak = side.indexOf(Math.max(...side));
      let depthPx = 0,
        pos = 0;
      for (const step of [1, -1]) {
        let high = -Infinity;
        for (let i = step === 1 ? 0 : side.length - 1; i !== peak; i += step) {
          high = Math.max(high, side[i]);
          if (high - side[i] > depthPx) {
            depthPx = high - side[i];
            pos = i;
          }
        }
      }
      // Ignore raster noise and large deliberate changes of shape.
      if (depthPx >= 3 && depthPx < px * 0.045) {
        const [x, y] = vertical ? [sign * side[pos], pos] : [pos, sign * side[pos]];
        const point = weight
          ? [
              round(((x - Math.ceil(0.2 * px)) * 1000) / px),
              round(((y - Math.ceil(1.06 * px)) * 1000) / px + 720),
            ]
          : [round(x / grid), round(y / grid)];
        warn(target, 'counter dent', { weight, px, edge, depthPx, point });
      }
    }
  }

  // Flood each region once. Ignore sampling dust at high resolution but record
  // tiny islands separately; the exterior white region is never a counter.
  function topology(m, inspectHole, inspectMark) {
    const { w, h, ink } = m;
    const seen = ink.slice(),
      queue = new Int32Array(w * h);
    let parts = 0,
      holes = 0,
      flecks = 0;
    for (let i = 0; i < seen.length; i++) {
      if (seen[i] === 2) continue;
      const color = seen[i];
      let edge = false,
        end = 0;
      const visit = (n) => {
        if (seen[n] === color) {
          seen[n] = 2;
          queue[end++] = n;
        }
      };
      visit(i);
      for (let j = 0; j < end; j++) {
        const n = queue[j],
          x = n % w;
        if (!x || x === w - 1 || n < w || n >= w * (h - 1)) edge = true;
        if (x) visit(n - 1);
        if (x + 1 < w) visit(n + 1);
        if (n >= w) visit(n - w);
        if (n < ink.length - w) visit(n + w);
        // A single-pixel diagonal is a connected stroke. White must cross an
        // edge, not just a corner, to leave a counter surrounded by such ink.
        if (color) {
          if (x && n >= w) visit(n - w - 1);
          if (x + 1 < w && n >= w) visit(n - w + 1);
          if (x && n < ink.length - w) visit(n + w - 1);
          if (x + 1 < w && n < ink.length - w) visit(n + w + 1);
        }
      }
      // Scale speck rejection with the em, never the advance. Adding blank
      // side bearing must not change whether a counter exists.
      if (end < Math.max(1, (h * h) / 75000)) {
        if (color) flecks++;
        continue;
      }
      if (color) {
        parts++;
        if (inspectMark) inspectMark(queue.subarray(0, end), edge);
      } else if (!edge) {
        holes++;
        if (inspectHole) inspectHole(queue.subarray(0, end));
      }
    }
    return { parts, holes, flecks };
  }

  function measure(target, m, check, scale, origin, weight) {
    const stats = topology(m, (region) => counter(target, weight, weight ? em : m.w, m, region));
    const bounds = m.box.map((n, i) => round((n - origin[i % 2]) / scale));
    if (stats.flecks) warn(target, 'small isolated ink', { weight, count: stats.flecks });
    if (!stats.parts) fail(target, 'blank', { weight });
    for (const key of ['parts', 'holes'])
      if (check?.[key] !== undefined && check[key] !== stats[key])
        fail(target, `wrong ${key}`, { weight, expected: check[key], actual: stats[key] });
    if (check?.bounds && bounds.some((v, i) => (v - check.bounds[i]) * (i < 2 ? -1 : 1) > 0.55 / scale))
      fail(target, 'ink outside bounds', { weight, expected: check.bounds, actual: bounds });
    return { ...stats, bounds };
  }

  function loss(check, small) {
    if (!check?.retain) return;
    for (const key of ['parts', 'holes'])
      if (small[key] < check[key]) return { feature: key, minimum: check[key], actual: small[key] };
  }

  // Calibrate the reading-size scan on real ink. The ring loses its opening
  // only at 14 px. A neighbouring mark touches it only at 21 px.
  for (const [range, first] of [
    [sizes, 12],
    [iconSizes, 16],
  ]) {
    const check = { parts: 2, holes: 1, retain: true };
    for (let px = first; px <= 48; px++) {
      if (!range.includes(px)) throw Error(`Missing proof size: ${px}`);
      const ctx = canvas(px, px);
      ctx.fillRect(1, 1, 6, 6);
      if (px !== 14) ctx.clearRect(3, 3, 2, 2);
      ctx.fillRect(px === 21 ? 7 : 8, 3, 2, 2);
      const expected = px === 14 ? 'holes' : px === 21 ? 'parts' : undefined;
      if (loss(check, topology(mask(ctx)))?.feature !== expected)
        throw Error(`Reading-size calibration failed at ${px} px`);
    }
  }

  function compare(target, big, small, weight, px, check) {
    if (!small.parts) {
      fail(target, 'lost ink', { weight, px });
      return;
    }
    const lost = loss(check, small);
    if (lost) return fail(target, 'lost required feature', { weight, px, ...lost });
    if (small.parts !== big.parts || small.holes !== big.holes)
      warn(target, px === em ? 'weight changes topology' : 'size changes topology', {
        weight,
        px,
        parts: [big.parts, small.parts],
        holes: [big.holes, small.holes],
      });
  }

  // A cap can stick out where a straight stem turns into a bowl. Start from
  // the flat side in either direction and allow a gentle curve on the far side.
  // Work from the TTF raster so this also sees rounding at export time.
  function stems(target, m, weight, px) {
    const top = new Int32Array(m.w).fill(m.h),
      bottom = new Int32Array(m.w).fill(-1);
    for (let y = m.box[1]; y < m.box[3]; y++)
      for (let x = m.left[y]; x <= m.right[y]; x++)
        if (m.ink[y * m.w + x]) {
          if (y < top[x]) top[x] = y;
          bottom[x] = y;
        }
    for (const [edge, samples, sign] of [
      ['top', top, -1],
      ['bottom', bottom, 1],
      ['left', m.left, -1],
      ['right', m.right, 1],
    ]) {
      const minRun = Math.ceil(px * 0.037);
      const origin =
        samples === top || samples === bottom ? Math.ceil(px * 0.2) : Math.ceil(1.06 * px) - 0.72 * px;
      for (const reverse of [false, true]) {
        const values = reverse ? samples.slice().reverse() : samples;
        let start = 0;
        for (let i = 1; i < values.length; i++) {
          const base = values[i - 1];
          if (base === values[i]) continue;
          const flat = i - start;
          start = i;
          if (flat < minRun || (values[i] - base) * sign <= 0) continue;
          let j = i,
            depth = 0;
          while (j < values.length && j - i < px * 0.17 && (values[j] - base) * sign > 0) {
            depth = Math.max(depth, (values[j++] - base) * sign);
          }
          if (depth < 2 || depth >= px * 0.04 || j + minRun > values.length) continue;
          const far = values.subarray(j, j + minRun);
          if (far.some((v) => (v - base) * sign > 0 || Math.abs(v - base) > px * 0.006)) continue;
          if (reverse && far.every((v) => v === base)) continue; // Two flat sides: already counted.
          const span = reverse ? [values.length - j, values.length - i] : [i, j];
          warn(target, 'stem overrun', {
            weight,
            px,
            edge,
            depthPx: depth,
            span: span.map((v) => round(((v - origin) * 1000) / px)),
          });
        }
      }
    }
  }

  // Probe both normals to each straight outline, including diagonals. A short
  // patch of shallow ink on the otherwise clear side exposes a protruding cap.
  // A through-stroke is deeper than the probe and is not a protrusion.
  function edges(target, d, m) {
    const at = (x, y) => x >= 0 && x < m.w && y >= 0 && y < m.h && m.ink[Math.floor(y) * m.w + Math.floor(x)];
    let x,
      y,
      sx,
      sy,
      checked = 0;
    for (const [, op, args] of d.matchAll(/([MLQZ])([^MLQZ]*)/g)) {
      const [u, v] = op === 'Z' ? [sx, sy] : args.trim().split(/\s+/).slice(-2).map(Number);
      if (op === 'M') {
        sx = u;
        sy = v;
      }
      if (op === 'L' || op === 'Z') {
        const dx = u - x,
          dy = v - y,
          len = Math.hypot(dx, dy);
        if (len >= 1.25) {
          checked++;
          const drift = Math.min(Math.abs(dx), Math.abs(dy));
          for (const sign of [-1, 1]) {
            const nx = (sign * dy) / len,
              ny = (-sign * dx) / len;
            let clear = 0,
              start = -1,
              deep = 0,
              peak = 0;
            const runs = [];
            const steps = Math.ceil(grid * len);
            // Follow a terminal cap around the corner. A bump can peak beyond the endpoint.
            for (let i = -grid; i <= steps + grid; i++) {
              const a = x * grid + (i * dx) / len,
                b = y * grid + (i * dy) / len;
              let depth = 0;
              if (at(a - 2 * nx, b - 2 * ny)) {
                if (!at(a + 1.25 * nx, b + 1.25 * ny)) {
                  if (i >= 0 && i < steps) clear++;
                } else {
                  depth = 2;
                  while (depth < grid / 2 && at(a + depth * nx, b + depth * ny)) depth++;
                }
              }
              if (depth) {
                if (start === -1) start = i + grid;
                if (depth > deep) {
                  deep = depth;
                  peak = i;
                }
              } else if (start !== -1) {
                const length = i + grid - start;
                if (
                  length >= 3 &&
                  length <= 2 * grid &&
                  deep >= 3 &&
                  deep < grid / 2 &&
                  // Ignore the neighbouring curve if the probe starts inside it.
                  start > 0 &&
                  peak >= -grid / 2 &&
                  peak <= steps + grid / 2
                )
                  runs.push({
                    point: [round(x + (peak * dx) / len / grid), round(y + (peak * dy) / len / grid)],
                    depthPx: deep,
                  });
                start = -1;
                deep = 0;
              }
            }
            // Ignore internal chords, which have ink on both sides.
            if (clear > steps * 0.45 && drift > 0.01 && drift <= 0.2 && drift / len < 0.035)
              warn(target, 'nearly axial edge', { from: [x, y], to: [u, v] });
            if (clear > steps * 0.45 && runs.length)
              warn(target, 'edge overrun', { from: [x, y], to: [u, v], runs });
          }
        }
      }
      x = u;
      y = v;
    }
    return checked;
  }

  // Keep one visual index per twenty drawings. Each cell shows real small pixels
  // and large ink together so the agent can see where to zoom and compare.
  function atlas(kind, entries, paint) {
    const height = kind === 'glyphs' ? 316 : 214;
    for (let start = 0; start < entries.length; start += 20) {
      const group = entries.slice(start, start + 20);
      const ctx = canvas(1440, Math.ceil(group.length / 4) * height);
      ctx.fillStyle = '#faf9f4';
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      const name = kind + '-' + String(start / 20 + 1).padStart(2, '0') + '.png';
      group.forEach((el, i) => {
        ctx.save();
        ctx.translate(360 * (i % 4) + 8, height * Math.floor(i / 4) + 4);
        const target = el.dataset.target;
        const audit = measurements[kind][target];
        audit.sheet = name;
        ctx.fillStyle = measurements.errors.some((n) => n.target === target)
          ? '#ac3225'
          : measurements.warnings.some((n) => n.target === target)
            ? '#925318'
            : '#375344';
        ctx.font = 'bold 15px system-ui';
        ctx.fillText(target, 6, 20, 330);
        ctx.fillStyle = '#14231e';
        paint(ctx, el, audit);
        ctx.restore();
      });
      pages[name] = ctx.canvas.toDataURL().split(',')[1];
    }
  }

  // Yield between batches so the browser's per-command timeout does not
  // depend on the size of the alphabet. Keep all in-progress work in the page.
  let rasterEdges = 0,
    batch = 0;
  for (const el of icons) {
    if (++batch % 40 === 0) yield;
    const target = el.dataset.target,
      spec = project.icons[target.slice(5)];
    const d = el.querySelector('path').getAttribute('d');
    const path = new Path2D(d);
    audit.check(target, null, null, null, path);
    const draw = (px) => {
      const ctx = canvas(px, px);
      ctx.scale(px / 24, px / 24);
      ctx.fill(path);
      return mask(ctx);
    };
    const big = draw(24 * grid);
    const shape = measure(target, big, spec.check, grid, [0, 0], null);
    const checked = edges(target, d, big);
    rasterEdges += checked;
    measurements.icons[target] = { ...shape, edges: checked };
    for (const px of iconSizes) {
      const sample = draw(px);
      // Counting components alone accepts a faint one-pixel remnant of a
      // detached detail. Look for a dark core, especially on the last row.
      const weak = [];
      const small = topology(sample, null, (region, edge) => {
        let peak = 0;
        for (const n of region) peak = Math.max(peak, sample.pixels[4 * n + 3]);
        if (peak < (edge ? 192 : 153))
          weak.push({ px, peak, edge, point: [region[0] % px, Math.floor(region[0] / px)] });
      });
      if (shape.parts > 1 && small.parts === shape.parts)
        for (const mark of weak) fail(target, 'faint detached mark', mark);
      compare(target, shape, small, null, px, spec.check);
    }
  }
  atlas('icons', icons, (ctx, el) => {
    const path = new Path2D(el.querySelector('path').getAttribute('d'));
    for (const [x, y, size] of [
      [8, 29, 168],
      [205, 44, 16],
      [252, 40, 24],
      [298, 36, 32],
    ]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(size / 24, size / 24);
      ctx.fill(path);
      ctx.restore();
    }
    const small = canvas(18, 18);
    small.scale(0.75, 0.75);
    small.fill(path);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small.canvas, 207, 83, 108, 108);
  });

  const rules = new Map();
  for (const { left, right, adjust } of project.kerning || [])
    for (const a of left)
      for (const b of right) rules.set(a + b, Array.isArray(adjust) ? adjust : weights.map(() => adjust));
  const text = canvas(1, 1);
  const controls = new Set([...rules.keys()]);
  const covered = (s) => [...s].every((ch) => Object.hasOwn(project.glyphs, ch));
  const name = document.querySelector('h1 .name').textContent;
  const sample =
    [project.sample, name].find((s) => s && covered(s)) ||
    glyphs
      .slice(0, 22)
      .map((g) => g.textContent)
      .join('');
  const title = covered(name) ? name : sample;
  const label = sample + ' ' + title;
  for (let i = 1; i < label.length; i++) controls.add(label.substring(i - 1, i + 1));
  const requested = new Set([...controls].join(''));
  // Scan every pair in ordinary UI repertoires. For very large alphabets keep the
  // work bounded and explicitly report the narrower coverage.
  const exhaustive = glyphs.length <= 512;
  let combinations = 0,
    shaped = 0;
  for (const weight of weights) {
    await document.fonts.load(`${weight} ${em}px Artwork`);
    const byChar = new Map();
    for (const el of glyphs) {
      if (++batch % 40 === 0) yield;
      const ch = el.textContent,
        target = el.dataset.target,
        spec = project.glyphs[ch];
      audit.check(target, weight, ch, spec.advance);
      const glyph = (px) => {
        const x = Math.ceil(0.2 * px),
          y = Math.ceil(1.06 * px);
        const ctx = canvas(Math.ceil((spec.advance / 1000 + 0.4) * px) + 2, Math.ceil(1.4 * px) + 2);
        ctx.font = `${weight} ${px}px Artwork`;
        ctx.fillText(ch, x, y);
        return mask(ctx);
      };
      const big = glyph(em);
      if (exhaustive || requested.has(ch)) byChar.set(ch, big);
      stems(target, big, weight, em);
      const stats = measure(
        target,
        big,
        spec.check,
        em / 1000,
        [Math.ceil(0.2 * em), Math.ceil(1.06 * em) - 0.72 * em],
        weight,
      );
      const detail = glyph(em * 4);
      stems(target, detail, weight, em * 4);
      const large = topology(detail, (region) => counter(target, weight, em * 4, detail, region));
      if (large.flecks) fail(target, 'small isolated ink', { weight, px: em * 4, count: large.flecks });
      if (large.parts !== stats.parts || large.holes !== stats.holes)
        fail(target, 'unstable outline', { weight, reference: stats, detail: large });
      const record = (measurements.glyphs[target] ??= { ch });
      record[weight] = stats;
      stats.left = stats.bounds[0];
      stats.right = round(spec.advance - stats.bounds[2]);
      if (weight !== 400) compare(target, record[400], stats, weight, em);
      for (const px of sizes) compare(target, stats, topology(glyph(px)), weight, px, spec.check);
    }
    text.font = `${weight} 1000px Artwork`;
    for (const [pair, values] of rules) {
      text.fontKerning = 'none';
      const plain = text.measureText(pair).width;
      text.fontKerning = 'normal';
      const actual = round(text.measureText(pair).width - plain);
      const expected = values[weight / 100 - 4];
      if (Math.abs(actual - expected) > 0.6)
        fail(pair, 'shaped kerning differs', { weight, expected, actual });
      shaped++;
    }
    function fit(pair) {
      const a = byChar.get(pair[0]),
        b = byChar.get(pair[1]);
      if (!a || !b) return;
      combinations++;
      const adjust = rules.get(pair)?.[weight / 100 - 4] || 0;
      const plain = Math.round((project.glyphs[pair[0]].advance * em) / 1000);
      const shift = Math.round(((project.glyphs[pair[0]].advance + adjust) * em) / 1000);
      let gap = Infinity,
        overlap = 0,
        unadjusted = 0,
        row = 0,
        sum = 0,
        count = 0;
      function shared(y, offset) {
        let pixels = 0;
        for (let x = b.left[y]; x <= Math.min(b.right[y], a.right[y] - offset); x++)
          if (a.ink[y * a.w + x + offset] && b.ink[y * b.w + x]) pixels++;
        return pixels;
      }
      for (let y = 0; y < a.h; y++)
        if (a.right[y] >= 0 && b.right[y] >= 0) {
          const delta = shift + b.left[y] - a.right[y] - 1;
          if (delta < gap) {
            gap = delta;
            row = y;
          }
          sum += Math.min(0.32 * em, delta);
          count++;
          if (delta < 0) overlap += shared(y, shift);
          if (plain !== shift && delta + plain - shift < 0) unadjusted += shared(y, plain);
        }
      if (overlap || unadjusted || gap < em * 0.02 || controls.has(pair)) {
        const item = {
          pair,
          weight,
          adjust,
          minimum: count ? round((gap * 1000) / em) : null,
          mean: count ? round(((sum / count) * 1000) / em) : null,
          overlap,
          overlapOff: plain === shift ? overlap : unadjusted,
        };
        if (gap < em * 0.02) item.y = round(((row - Math.ceil(1.06 * em)) * 1000) / em + 720);
        measurements.pairs.push(item);
      }
    }
    if (exhaustive) for (const a of byChar.keys()) for (const b of byChar.keys()) fit(a + b);
    else for (const pair of controls) fit(pair);
  }
  atlas('glyphs', glyphs, (ctx, el) => {
    const ch = el.textContent;
    ctx.fillStyle = '#cad5cc';
    ctx.fillRect(4, 139, 336, 1);
    ctx.fillStyle = '#14231e';
    for (const [x, weight] of [
      [4, 400],
      [178, 800],
    ]) {
      const advance = project.glyphs[ch].advance;
      ctx.font = `${weight} ${Math.min(110, Math.floor(164000 / (advance + 340)))}px Artwork`;
      ctx.fillText(ch, x + 17, 139);
      for (const [j, size] of [12, 16, 24, 32].entries()) {
        ctx.font = `${weight} ${size}px Artwork`;
        ctx.fillText(ch, x + 5 + 34 * j, 198);
      }
      // Nearest-neighbour copies of the small rasters, not re-typeset enlargements.
      ctx.imageSmoothingEnabled = false;
      for (const [j, px] of [12, 16].entries()) {
        const small = canvas(Math.ceil((advance / 1000 + 0.4) * px) + 2, Math.ceil(1.4 * px) + 2);
        small.font = `${weight} ${px}px Artwork`;
        small.fillStyle = ctx.fillStyle;
        small.fillText(ch, Math.ceil(0.2 * px), Math.ceil(1.06 * px));
        const { width, height } = small.canvas,
          zoom = Math.min(4, Math.floor(82 / width));
        ctx.drawImage(small.canvas, x + 82 * j, 208, width * zoom, height * zoom);
      }
    }
  });
  if (weights.length) {
    const ctx = canvas(1440, 1000);
    ctx.fillStyle = '#faf9f4';
    ctx.fillRect(0, 0, 1440, 1000);
    ctx.fillStyle = '#14231e';
    const cases = [
      ...new Set(
        [...rules.keys()].map((pair) => {
          const base = pair.normalize('NFD').replace(/\p{M}/gu, '');
          return rules.has(base) ? base : pair;
        }),
      ),
    ];
    const controls = ['HH OHO OO', 'nn nono oo', 'AVATAR To Wa', '01:23:45'].filter(covered);
    const samples = [...cases.slice(0, 6), ...controls, title].join('  ');
    for (const [i, weight] of weights.entries())
      for (const [j, kern] of ['none', 'normal'].entries()) {
        const x = 20 + 720 * j,
          y = 30 + i * 196;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, 0, 692, 1000);
        ctx.clip();
        ctx.font = 'bold 16px system-ui';
        ctx.fillText(`${weight}   ·   ${j ? 'Kerning on' : 'Kerning off'}`, x, y);
        for (const [px, dy, str] of [
          [48, 60, samples],
          [26, 108, sample],
          [16, 143, [...controls, title, ...cases.slice(0, 6)].join('  ')],
        ]) {
          ctx.font = `${weight} ${px}px Artwork`;
          // Show the same whole words in both columns without stretching the type.
          let line = '';
          for (const word of str.split(/\s+/)) {
            const next = line ? line + ' ' + word : word;
            ctx.fontKerning = 'none';
            const off = ctx.measureText(next).width;
            ctx.fontKerning = 'normal';
            if (Math.max(off, ctx.measureText(next).width) > 686) break;
            line = next;
          }
          ctx.fontKerning = kern;
          ctx.fillText(line || str.slice(0, Math.floor(380 / px)), x, y + dy);
        }
        ctx.restore();
      }
    pages['spacing.png'] = ctx.canvas.toDataURL().split(',')[1];
  }
  for (const { pair, weight, overlap, overlapOff } of measurements.pairs) {
    if (overlap || overlapOff) fail(pair, 'pair overlap', { weight, overlap, overlapOff });
  }
  const summary = {
    em,
    grid,
    alignment: audit.stats,
    glyphSizes: [...sizes, em, em * 4],
    iconSizes: [...iconSizes, 24 * grid],
    rasterEdges,
    combinations,
    exhaustive,
    shaped,
    collisions: measurements.pairs.filter((p) => p.overlap > 0).length,
    collisionsOff: measurements.pairs.filter((p) => p.overlapOff > 0).length,
    closePairs: measurements.pairs.filter((p) => p.minimum !== null && p.minimum < 20).length,
    warnings: measurements.warnings.length,
    errors: measurements.errors.length,
  };
  window.cueProof = { pages, report: { summary, ...measurements } };
  return { ...summary, sheets: Object.keys(pages) };
};
