'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const Ink = require('./ink.js');
const proof = require('./pixels.js');
const { inputs, alignment } = require('./alignment.js');
const strokes = require('./strokes.js');
const review = require('./review.js');
const { readProject, summary } = require('./project.js');

// Decode the written tables independently of the drawing code.
function checkFont(bytes, project, weight) {
  const u = (i) => bytes.readUInt16BE(i),
    long = (i) => bytes.readUInt32BE(i);
  let sum = 0;
  for (let i = 0; i < bytes.length; i += 4) sum = (sum + long(i)) >>> 0;
  assert.equal(sum, 0xb1b0afba);
  const t = {};
  for (let i = 0; i < u(4); i++) t[bytes.toString('ascii', 12 + i * 16, 16 + i * 16)] = long(20 + i * 16);
  const names = new Map();
  for (let i = 0; i < u(t.name + 2); i++) {
    const row = t.name + 6 + 12 * i;
    const start = t.name + u(t.name + 4) + u(row + 10);
    names.set(
      u(row + 6),
      new TextDecoder('utf-16be', { fatal: true }).decode(bytes.subarray(start, start + u(row + 8))),
    );
  }
  const pub = project.publication;
  const version = pub?.version ?? '1.000';
  assert.equal((long(t.head + 4) / 65536).toFixed(3), version);
  assert.equal(names.get(5), `Version ${version}`);
  assert.equal(names.get(3), `${version};${project.vendor};${names.get(6)}`);
  if (pub) {
    assert.deepEqual(
      [8, 9, 10, 11, 13, 14].map((id) => names.get(id)),
      [pub.publisher, pub.designer, pub.description, pub.url, pub.license, pub.licenseUrl],
    );
  }
  if (project.monospace) {
    assert.equal(long(t.post + 12), 1);
    assert.equal(u(t.hmtx), project.glyphs[' '].advance);
    assert(
      bytes.readInt16BE(t.head + 36) >= 0 && bytes.readInt16BE(t.head + 40) <= u(t.hmtx),
      `Font bounds exceed the mono cell at ${weight}`,
    );
    assert.equal(bytes[t['OS/2'] + 35], 9);
    assert(!t.GPOS);
  }
  assert.equal(u(t['OS/2'] + 4), weight);
  assert.equal(u(t.maxp + 4), Object.keys(project.glyphs).length + 1);
  const cm = t.cmap + long(t.cmap + 8),
    n = u(cm + 6) / 2;
  assert.equal(u(cm), 4);
  const ids = new Map();
  for (let j = 0; j < n - 1; j++) {
    const end = u(cm + 14 + 2 * j),
      start = u(cm + 16 + 2 * n + 2 * j),
      delta = u(cm + 16 + 4 * n + 2 * j);
    for (let cp = start; cp <= end; cp++) ids.set(String.fromCharCode(cp), (cp + delta) & 65535);
  }
  assert.equal(ids.size, Object.keys(project.glyphs).length);
  assert.equal(new Set(ids.values()).size, ids.size);
  for (const [ch, glyph] of Object.entries(project.glyphs)) {
    const id = ids.get(ch);
    assert(id > 0 && id <= ids.size, `Missing: ${ch}`);
    if (ch.trim()) assert(long(t.loca + 4 * (id + 1)) > long(t.loca + 4 * id), `Blank: ${ch}`);
    assert.equal(u(t.hmtx + id * 4), glyph.advance);
  }
}

function verify(dir, kotlin, written) {
  const read = (file) => {
    const name = path.join(dir, file);
    if (!fs.realpathSync(name).startsWith(fs.realpathSync(dir) + path.sep))
      throw Error('An export points outside its build.');
    return fs.readFileSync(name);
  };
  const project = readProject(read('project.json').toString());
  const expected = Ink.exportsFor(project, kotlin),
    stats = summary(project);
  const checked = Object.keys(expected).length;
  const geometry = strokes(project, null, expected);
  if (!geometry.ok) throw Error(`Stroke check failed: ${JSON.stringify(geometry.issues[0])}`);
  for (const [name, data] of Object.entries(expected))
    assert(read(name).equals(Buffer.from(data)), `Stale export: ${name}`);
  for (const w of stats.weights) checkFont(read(Ink.fontFile(project, w)), project, w);
  const drawings = Object.keys(project.icons).map((k) => read(`svg/${k}.svg`).toString().split(' d="')[1]);
  assert.equal(new Set(drawings).size, stats.icons, 'Duplicate icon shapes');
  const html = read('review.html').toString();
  assert.deepEqual(readProject(html), project, 'Stale review source');
  for (const w of stats.weights)
    assert(html.includes(read(Ink.fontFile(project, w)).toString('base64')), `Missing review font ${w}`);
  for (const id of Object.keys(project.icons))
    assert(html.includes(read(`svg/${id}.svg`).toString()), `Missing review icon ${id}`);
  if (!written) {
    // A review can come from another machine. Do not execute it or use an old
    // pixel report as evidence that today's outlines pass.
    const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'cue-proof-'));
    try {
      fs.writeFileSync(path.join(tmp, 'review.html'), review(project, expected, {}));
      const inspection = fs.existsSync(path.join(dir, 'inspection.json'))
        ? JSON.parse(read('inspection.json'))
        : undefined;
      render(tmp, project, inspection, expected);
      assert.deepEqual(
        JSON.parse(read('proof/pixels.json')),
        JSON.parse(fs.readFileSync(path.join(tmp, 'proof/pixels.json'))),
        'Stale pixel report. Rebuild on this renderer.',
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  return { ...stats, checked, editable: Object.keys(expected).length - checked };
}

async function checkPixels(weights, tabular) {
  const canvas = document.createElement('canvas');
  canvas.width = 80;
  canvas.height = 60;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const hasInk = () => ctx.getImageData(0, 0, 80, 60).data.some((value, i) => i % 4 === 3 && value > 50);
  let rendered = 0,
    rasterized = 0;
  for (const w of weights) {
    const [face] = await document.fonts.load(`${w} 24px Artwork`);
    if (face?.status !== 'loaded') throw Error(`Font ${w} failed to load`);
    ctx.font = `${w} 24px Artwork`;
    for (const el of document.querySelectorAll('.glyph')) {
      ctx.clearRect(0, 0, 80, 60);
      ctx.fillText(el.textContent, 10, 35);
      if (!hasInk()) throw Error(`Blank ${el.dataset.target} at ${w}`);
      rendered++;
    }
    if (tabular)
      for (const size of [12, 14, 22, 28]) {
        ctx.font = `${w} ${size}px Artwork`;
        const widths = Array.from('0123456789', (ch) => ctx.measureText(ch).width);
        if (Math.max(...widths) - Math.min(...widths) > 0.01) throw Error(`Unequal digits ${w}/${size}`);
      }
  }
  for (const svg of document.querySelectorAll('.cell svg')) {
    const img = new Image(),
      size = svg.clientWidth;
    img.src =
      'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
    await img.decode();
    ctx.clearRect(0, 0, 80, 60);
    ctx.drawImage(img, 0, 0, size, size);
    if (!hasInk()) throw Error(`Blank ${svg.getAttribute('aria-label')}`);
    rasterized++;
  }
  if (document.documentElement.scrollWidth > innerWidth) throw Error('Review overflow');
  return { rendered, rasterized };
}

// A topology change at reading size or a concave counter can be intentional.
// Record the exact measurements reviewed, and invalidate that decision on edit.
function gate(folder, project, report, inspection) {
  const hard = report.errors.slice();
  const groups = new Map();
  for (const warning of report.warnings) {
    if (!['size changes topology', 'counter dent'].includes(warning.reason)) {
      hard.push(warning);
      continue;
    }
    const { target, reason } = warning;
    const key = target + '/' + reason;
    if (!groups.has(key)) groups.set(key, { target, reason, measurements: [], evidence: '' });
    groups.get(key).measurements.push(warning);
  }
  if (hard.length) throw Error(`${hard.length} blocking pixel findings. First: ${JSON.stringify(hard[0])}`);
  const needed = { revision: summary(project).revision, findings: [...groups.values()] };
  if (!groups.size && !inspection) return;
  fs.writeFileSync(path.join(folder, 'inspection.json'), JSON.stringify(needed, null, 2) + '\n');
  if (!inspection)
    throw Error(
      `Inspect ${groups.size} flagged target(s). Record each result in inspection.json and pass --inspection FILE.`,
    );
  const entries = inspection?.findings;
  if (
    !Array.isArray(entries) ||
    entries.some(
      (f) => typeof f?.evidence !== 'string' || f.evidence.trim().length < 12 || f.evidence.length > 800,
    )
  )
    throw Error(
      'Each finding needs a specific observation from the enlarged ink and an independent renderer.',
    );
  assert.deepEqual(
    { ...inspection, findings: entries.map((f) => ({ ...f, evidence: '' })) },
    needed,
    'Stale or incomplete inspection. Review the new measurements.',
  );
}

// Render only a newly generated review, never HTML received as input.
function render(dir, project, inspection, files) {
  const url = pathToFileURL(path.resolve(dir, 'review.html')).href;
  // A long-lived MCP server can render again while the previous browser is still closing.
  const session = 'cue-' + randomUUID().slice(0, 12);
  const run = (...args) =>
    execFileSync('agent-browser', ['--session', session, ...args], {
      encoding: 'utf8',
      timeout: 90000,
      maxBuffer: 64 * 1024 * 1024,
    });
  try {
    run('open', url);
    run('set', 'viewport', '1100', '800', '2');
    const { weights, icons } = summary(project);
    const result = JSON.parse(
      run('eval', `(${checkPixels})(${JSON.stringify(weights)},${!!project.tabular})`),
    );
    assert.equal(
      result.rendered,
      Object.keys(project.glyphs).filter((k) => k.trim()).length * weights.length,
    );
    assert.equal(result.rasterized, icons * 2);
    const artwork = Object.entries(inputs(project, files));
    run('eval', 'window.cueArtwork = {}; true');
    for (let i = 0; i < artwork.length; i += 64) {
      const data = JSON.stringify(Object.fromEntries(artwork.slice(i, i + 64)));
      execFileSync('agent-browser', ['--session', session, 'eval', '--stdin'], {
        input: `Object.assign(window.cueArtwork, ${data}); true`,
        timeout: 30000,
      });
    }
    run('eval', `window.cueScan = (${proof})(${JSON.stringify(weights)}, ${alignment}); true`);
    let batch;
    do {
      batch = JSON.parse(run('eval', 'window.cueScan.next()'));
    } while (!batch.done);
    const pixels = batch.value;
    const folder = path.resolve(dir, 'proof');
    fs.mkdirSync(folder);
    const report = JSON.parse(run('eval', 'window.cueProof.report'));
    fs.writeFileSync(path.join(folder, 'pixels.json'), JSON.stringify(report, null, 2) + '\n');
    for (const name of pixels.sheets) {
      const data = JSON.parse(run('eval', `window.cueProof.pages[${JSON.stringify(name)}]`));
      fs.writeFileSync(path.join(folder, name), Buffer.from(data, 'base64'));
    }
    run('open', url + '?sheet');
    run(
      'eval',
      'document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))',
    );
    const sheet = path.resolve(dir, 'specimen.png');
    run('screenshot', '--full', sheet);
    assert.equal(fs.readFileSync(sheet).toString('ascii', 1, 4), 'PNG');
    gate(folder, project, report, inspection);
    return { ...result, sheet, folder, ...pixels };
  } finally {
    run('close');
  }
}

module.exports = { verify, render };
