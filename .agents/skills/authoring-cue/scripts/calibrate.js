'use strict';

// Test the checker itself once on load. Both failures matter: missing a
// defect and flagging every possible drawing would each stop a useful build.
const assert = require('node:assert/strict');
const Ink = require('./ink.js');

module.exports = function calibrate(check) {
  const glyph = (d) => ({ glyphs: { A: { advance: 1100, d } }, icons: {} });
  const icon = (d) => ({ glyphs: {}, icons: { probe: { label: 'Probe', d } } });
  function expect(project, reason, weights) {
    const result = check(project);
    assert.equal(result.ok, !reason, `Cue calibration failed: ${reason || JSON.stringify(result.issues[0])}`);
    if (!reason) return;
    const hits = result.issues.filter((i) => i.reason === reason);
    assert(hits.length, `Cue missed ${reason}`);
    if (weights)
      assert.deepEqual(
        hits.map((i) => i.weight),
        weights,
        `Cue missed a weight: ${reason}`,
      );
  }

  const weights = [400, 500, 600, 700, 800];
  const ring = '2 M6.2 8.9 Q9.3 8.9 9.3 12 Q9.3 15.1 6.2 15.1 Q3.1 15.1 3.1 12 Q3.1 8.9 6.2 8.9 Z ';
  for (let step = 0; step < 8; step++) {
    const c = Math.cos((step * Math.PI) / 4),
      s = Math.sin((step * Math.PI) / 4);
    const rotate = (d, origin, scale) =>
      Ink.transform(
        d,
        ([x, y]) => [
          origin + scale * ((x - origin) * c - (y - origin) * s),
          origin + scale * ((x - origin) * s + (y - origin) * c),
        ],
        scale,
        origin === 12,
      );
    // The two endpoints agree in y. The cuts, not the anchors, make the step.
    expect(glyph(rotate('1.2 M109 660 L488 80 M484 660 L578 80', 400, 1)), 'split apex', weights);
    expect(glyph(rotate('1.2 M109 660 L488 80 L578 80 L484 660', 400, 1)));
    expect(icon(rotate(ring + 'M8.5 12 L21 12', 12, 0.75)), 'cap through stroke');
    expect(icon(rotate(ring + 'M9.6 12 L21 12', 12, 0.75)));
  }
  expect(icon('2 M2 20 L22 20 M8 20 L12 13 L16 20'), 'cap through stroke');
  expect(icon('2 M2 20 L22 20 M8 19.4 L12 13 L16 19.4'));
  expect(icon('2 M4 5 L20 5.1'), 'nearly axial segment');
  expect(icon('2 M4 5 L20 5 M20 5 L4 5'), 'duplicate segment');
  expect(icon('2 M4 5 L20 5 L10 5'), 'doubled back');
  expect(icon('2 M4 5 L13 5 M10 5 L20 5'), 'retraced line');
  expect(icon('2 M4 5 L13 5 M13 5.05 L20 5.05'), 'offset alignment');
  expect(icon('2 M4 5 L13 5 M15.1 5 L20 5'), 'hairline gap');
  expect(icon('2 M4 5 L13 5 M15.5 5 L20 5'));
  expect(glyph('1 M200 100 L200 600 M334 100 L334 600'), 'hairline gap', [700]);
  const pair = glyph('1 M100 100 L100 600 M470 100 L470 600');
  pair.glyphs.A.advance = 560;
  expect(pair);
  pair.kerning = [{ left: 'A', right: 'A', adjust: -55 }];
  expect(pair, 'pair overlap', [800]);

  const tick = glyph('.932 M95 413 L242 581 L503 211');
  tick.glyphs.A.advance = 600;
  expect(tick);
  tick.monospace = true;
  expect(tick, 'outside mono cell', [800]);
  tick.glyphs.A.d = '.932 M100 413 L242 581 L503 211';
  expect(tick);
};
