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
    const bend = '2 M8 5 Q16 5 16 13 Q16 18 10 19\n2 M';
    expect(icon(rotate(bend + '15.85 11 L15 21', 12, 0.75)), 'exposed tangent cap');
    expect(icon(rotate(bend + '15.6 11 L15 21', 12, 0.75)));
    const stem = '2 M16 3 L16 12 L16 21 M4 18 Q';
    expect(icon(rotate(stem + '14.2 18 15.6 12', 12, 1)), 'uneven curve return');
    expect(icon(rotate(stem + '16 18 16 12', 12, 1)));
    const arch = '2 M4 15 Q12 9 20 15 M12 3 L12 ';
    expect(icon(rotate(arch + '13.6', 12, 1)), 'cap through stroke');
    expect(icon(rotate(arch + '11.8', 12, 1)));
    expect(icon(rotate(arch + '19', 12, 1)));
    const disk = 'F M12 6 Q18 6 18 12 Q18 18 12 18 Q6 18 6 12 Q6 6 12 6 Z\n2 M12 12 L12 ';
    expect(icon(rotate(disk + '5', 12, 1)), 'cap through fill');
    expect(icon(rotate(disk + '7.2', 12, 1)));
    const split = 'F M2 3 L12 3 Q8 12 12 21 L2 21 Z M12 3 L22 3 L22 21 L12 21 ';
    expect(icon(rotate(split + 'Q10 16.5 10 12 Q10 7.5 12 3 Z', 12, 0.75)), 'shared edge seam');
    expect(icon(rotate('F M2 3 L22 3 L22 21 L2 21 Z', 12, 0.75)));
    const tiles = 'F M4 5 L12 5 L12 19 L4 19 Z M';
    expect(icon(rotate(tiles + '12 7 L20 7 L20 15 L12 15 Z', 12, 1)), 'shared edge seam');
    expect(icon(rotate(tiles + '12.01 7 L20 7 L20 15 L12.01 15 Z', 12, 1)), 'shared edge seam');
    expect(icon(rotate(tiles + '11.9 7 L20 7 L20 15 L11.9 15 Z', 12, 1)), 'shared edge seam');
    expect(icon(rotate(tiles + '11 7 L20 7 L20 15 L11 15 Z', 12, 1)));
    expect(icon(rotate(tiles + '13 7 L20 7 L20 15 L13 15 Z', 12, 1)));
    expect(icon(rotate('F M4 5 L12 5 L12 7 L20 7 L20 15 L12 15 L12 19 L4 19 Z', 12, 1)));
  }
  const fork = '.86 M440 100 L440 500 L440 900 M100 700 Q';
  expect(glyph(fork + '380 700 427 500'), 'uneven curve return', weights);
  expect(glyph(fork + '440 700 440 500'));
  const shoulder = '.9 M200 120 Q480 120 480 400 Q480 575 270 610\n.87 M';
  expect(glyph(shoulder + '476 330 L445 680'), 'exposed tangent cap', weights);
  expect(glyph(shoulder + '464 330 L445 680'));
  expect(icon('2 M2 20 L22 20 M8 20 L12 13 L16 20'), 'cap through stroke');
  expect(icon('2 M2 20 L22 20 M8 19.4 L12 13 L16 19.4'));
  expect(icon('2 M4 5 L20 5.1'), 'nearly axial segment');
  expect(icon('2 M4 5 L20 5 M20 5 L4 5'), 'duplicate segment');
  expect(icon('2 M4 5 L20 5 L10 5'), 'doubled back');
  expect(icon('2 M4 5 L13 5 M10 5 L20 5'), 'retraced line');
  expect(icon('2 M4 5 L13 5 M13 5.05 L20 5.05'), 'offset alignment');
  expect(icon('2 M4 5 L13 5 M15.1 5 L20 5'), 'hairline gap');
  expect(icon('2 M4 5 L13 5 M15.5 5 L20 5'));
  // Two almost-tangent curves used to send the offset back through the
  // centreline. The pair must stay continuous even after integer rounding.
  expect(glyph('.86 M174 188 C174 316 182 560 188 688 C190 726 222 744 266 734'));
  expect(
    glyph('F M100 50 L100 400 L252 400 L190 403 L252 401 L500 740 L500 50 Z'),
    'outline needle',
    weights,
  );
  expect(
    glyph(
      '.8 M112 600 C122 500 184 406 272 400 Q398 396 398 510 Q398 590 298 590 L112 602 C100 668 154 742 252 748',
    ),
    'exposed loop end',
    weights,
  );
  expect(glyph('1 M200 100 L200 600 M334 100 L334 600'), 'hairline gap', [700]);
  const pair = glyph('1 M100 100 L100 600 M470 100 L470 600');
  pair.glyphs.A.advance = 560;
  expect(pair);
  pair.kerning = [{ left: 'A', right: 'A', adjust: -55 }];
  expect(pair, 'pair overlap', [800]);

  const flat = glyph('F M200 100 L600 100 L600 640 L200 640 Z');
  flat.glyphs.A.advance = 600;
  flat.glyphs.B = { advance: 600, d: 'F M0 200 L300 200 L300 500 L0 500 Z' };
  expect(flat, 'pair seam', weights);
  flat.glyphs.A.advance += 40;
  expect(flat);
  expect(
    glyph('F M100 0 L400 0 L400 640 L100 640 Z M400 100 L700 100 L700 500 L400 500 Z'),
    'shared edge seam',
    weights,
  );

  const tick = glyph('.932 M95 413 L242 581 L503 211');
  tick.glyphs.A.advance = 600;
  expect(tick);
  tick.monospace = true;
  expect(tick, 'outside mono cell', [800]);
  tick.glyphs.A.d = '.932 M100 413 L242 581 L503 211';
  expect(tick);

  const marks = {
    monospace: true,
    icons: {},
    glyphs: {
      j: { advance: 600, d: '1 M390 230 L390 650\n1 M390 -10' },
      ĵ: { advance: 600, d: '1 M390 230 L390 650\n.8 M180 32 L300 -70 L420 32' },
      ë: { advance: 600, d: '1 M120 230 L470 230\n1 M180 -10 M420 -10' },
    },
  };
  expect(marks, 'accent drift', [400]);
  marks.glyphs.ĵ.d = '1 M390 230 L390 650\n.8 M270 32 L390 -70 L510 32';
  expect(marks);
};
