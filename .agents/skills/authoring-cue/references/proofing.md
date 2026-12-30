# Proof the exported artwork

Build into a fresh directory with `--render`. Cue loads the exported fonts and paths in Chromium. It writes a specimen, an index in `proof/pixels.json` and PNGs under `proof/`. The index maps each target to its `sheet`. `verify` checks the files against the source; it does not replace a render.

## Start at reading size

Read the actual labels or signs without zoom first. Look for ambiguous characters, a word that breaks into pieces, uneven lines of numbers, or a small icon that becomes a blob. Check text scaling on a constrained line and mixed scripts with the intended fallback font. Identify which characters use fallback with `inspect --text` and the client's font tools. A missing system font can produce boxes even if the Cue file is valid.

Open each affected `glyphs-*.png`. Each cell shows 400 on the left and 800 on the right, with samples at 12, 16, 24 and 32 px and nearest-neighbour enlargements of 12 and 16 below. On `icons-*.png`, compare the enlarged shape with 16, 24 and 32 px and an enlarged 18 px raster. Brown IDs have warnings; red IDs have errors. Read `pairs` separately. Inspect the full sheets, then crop the area of concern at integer zoom without smoothing.

## Space first, kern second

1. Disable kerning. Compare straight and round controls in `HHHOHHH`, `OOOHOOO`, `nnnon nn` and `ooonooo`, or equivalent shapes in the repertoire. Use `glyphs[target][weight].left` and `.right` to locate a suspect side bearing. Aim for even apparent white space. A curve needs less room than a long flat side. If several neighbours have the same problem, fix the advance or shift the drawing before adding pairs.
2. Enable kerning. Compare `AVATAR`, `To`, `Wa`, `Yo`, `LT`, `fí`, `fï`, `Té`, quotes, stops and the actual product words. Group by the two edges that meet. Check the light and heavy ends separately, then every intermediate weight. Keep exceptions explicit. Don't inherit a pair across an accent that protrudes into the gap. Check `ATA` or another overlapping sequence: both adjustments must apply. Check a clock before and after a digit changes.
3. Read `spacing.png` and `pairs`. `minimum` is the tightest shared scanline in font units, `mean` caps each row at 320 units so open wedges don't dominate, and `overlap` counts shared ink pixels. A negative row gap alone doesn't prove contact. `overlapOff` repeats the ink check with kerning disabled. Look up the closest row at `y`. The report retains pairs below 20 units and all rules and covered sample pairs. `exhaustive: false` means more than 512 visible glyphs: Cue restricted the scan to the sample, family name and defined pairs. Do not claim full coverage then.
4. Cue compares each rule with Chromium's measured shift at 1,000 px. If a pair has no effect, check whether fallback, script or symbol runs split it. Prefer independent bearings for such marks. Check the target shaper as well. For example, with HarfBuzz installed, compare `hb-shape font.ttf ATA --features=kern=0` and `hb-shape font.ttf ATA --features=kern=1`. The first two advance deltas should match the two pairs for that weight. Don't ship an ignored rule to disguise an overlap.

## Isolate an edge or opening

The engine probes long straight SVG edges in both normal directions at 48 pixels per drawing unit, including diagonals. A reported `point` is in the 24-unit box; `depthPx` is in the 1,152 px raster. Check the full path for almost horizontal or vertical edges, corners, terminal caps and intended intersections. A curved edge or intentional through-stroke can fool the detector. Examine negative space, symmetry and the outer silhouette even when no edge is flagged.

A `counter dent` marks a local dip in one edge of an enclosed opening. Zoom in at `point` in drawing units. Render the ring or bowl alone, then add the joining stroke. If the dip appears, move its endpoint back into the wall. A key shaft can poke into the ring even when the hole count and outside bounds stay the same. Keep intentional indentations such as the waist of a pushpin or the angles of a star. The scan ignores isolated pupils, dips under three pixels and deep cuts of 4.5% of the em or icon width and above.

Use a disposable project to isolate strokes. For example, for the Camp icon compare `2 M2 20 L22 20` alone with the two slopes, then the entrance. At 48× the base should end before row 1008. Compare alpha above and below that row. A continuous join and recessed endpoints remove the exposed caps. Recheck the full drawing at 16 and 18 px. Encode the intended limit in `check.bounds` before rebuilding so the same overrun fails in future.

For type, the baseline is at 720. Cue scans at 256 px per em and checks the heaviest weight again at 1,024 px per em. For a `stem overrun`, zoom in on the reported `edge` along `span` in drawing units. Check where a stroke meets a bowl, including the rotated counterpart. A cap can poke through the curve even when the two strokes look aligned at normal size. A smooth curve extending slightly beyond the baseline can be intentional.

Compare dots, apertures, counters, bowls and diacritics across weights. A change in `parts` or `holes` can mean a fused stroke or a lost counter. The small raster checks use an alpha threshold of 128, 8-connected ink and 4-connected white. A diagonal single-pixel bridge can change those counts without looking wrong. Inspect the original grayscale pixels and a second renderer before deciding. Record any limitations with the artwork.

## References

- [Glyphs: Kerning](https://glyphsapp.com/learn/kerning) and [RoboFont: Kerning](https://robofont.com/documentation/tutorials/kerning/) cover fitting, groups and exceptions.
- [OpenType kern](https://learn.microsoft.com/en-us/typography/opentype/spec/features_ko#tag-kern) and [GPOS pair adjustment](https://learn.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-2-pair-adjustment-positioning-subtable) define the shaping contract. Cue writes PairPos format 1 with no second value record, so the next glyph can start another pair.
