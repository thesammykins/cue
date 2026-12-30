# Proof the exported artwork

`check --watch` rechecks saved drawings and patches, including atomic file replacements. It reports invalid paths, repeated or drifting lines, hairline gaps, exposed caps and overlapping pairs with kerning off and on. `stroke` counts pens, `line` counts drawing rows and `against` identifies the other pen. For a cap, `point` is the endpoint and `retract` estimates how far to move it back along the tangent. Check the entire curve again after moving it. For a pair, `point` is relative to the first glyph. The scan uses rounded outlines sampled at half-unit row centres; it cannot see every subpixel defect.

For `split apex`, the two angled tips leave a notch, even if their anchors have identical heights. `from` and `to` locate the competing tips. `point` marks white space inside their common tangent. Draw one continuous corner or bridge across the top, then check that the opening survives at heavy weights. Extending two independent caps until they overlap can leave a smaller notch.

The first stroke check in each process runs [calibration drawings](../scripts/calibrate.js) through the same checker. It rejects a detector that misses a known defect or blocks its clean control. The cases rotate split joins and a shaft entering a ring in 45° steps. They also cover offsets, repeated strokes, gaps, and a kerning collision that appears only at 800. Add a failing drawing and a clean neighbour when fixing a missed class of defects.

Build into a fresh directory. Cue stages the artwork privately, loads the fonts and paths in Chromium and writes a specimen, an index in `proof/pixels.json` and PNGs under `proof/`. The index maps each target to its `sheet`. The destination appears only after all gates pass. `verify` compares files with the master and repeats the proof from a newly generated page, without running submitted HTML.

## Handle a stopped build

Fix stroke errors, collisions, overruns, invalid bounds, broken kerning, lost openings between weights and stray ink in the master. After a pixel failure, open the sheets at the reported diagnostics path. No TTF, SVG or portable review is delivered on failure.

For `shared edge seam`, two shapes share a boundary or almost touch. Even perfectly coincident edges can leave a pale line: two layers at 50% coverage give 75% opacity. Draw a continuous outline or extend the joint into fully opaque ink. For `pair seam`, check the reported pair at the given advance with and without kerning. Give independent letters space. A connected operator needs one drawing across the run.

For `cap through fill` or `cap through stroke`, hide the incoming pen. If the bump vanishes, move its end back inside the receiving wall. Check the full curve, including sections on either side of a control point. A long curve can share an edge with two shorter curves even when none of their handles match.

A `faint detached mark` can survive the component count with only one pale pixel. Find `point` in the reported `px` raster. A separate mark needs a peak alpha of at least 153, or 192 when it touches the frame. Enlarge the mark or move it inwards and check the neighbouring sizes. An inspection cannot clear this failure.

An `outline needle` doubles back inside a rounded contour. Remove the detour, even if the stroke looks solid at half coverage. For `exposed loop end`, trace one continuous curve along the outside edge and end inside the crossbar. Cue resolves intersecting contours per editable pen, then across the whole static glyph. It groups opposite windings where one cuts a hole in another. If the inside of a tight bend still has a streak, isolate the bend. Increase its radius or draw a corner that can take the widest pen.

For `exposed tangent cap`, the end runs alongside another stroke and a short arc of its cut projects through the wall. Hide the named stroke and compare the silhouette. Continue the wall into the stem as a single path, or shorten the incoming stroke so its whole cap stays inside. Recheck lighter and heavier weights: a thin cut can hide a bump that appears in bold.

An `uneven curve return` leaves one shoulder of a shallow curved join visible. A hole count can stay correct while the opening develops a kink. Close the bowl first. Branch from a smooth anchor at the same pen width, with the first handle parallel to that anchor’s tangent. Cue cuts the branch flush there. Compare the opening with the bowl alone, then repeat at the weight extremes.

`summary.alignment` compares native strokes against the paths in each editable SVG, then those paths against the loaded font or the compact icon. At 16, 24, 32, 64, 128, 256, 290, 512 and 1,024 px it checks for missing or extra ink and follows faint streaks through diagonal and curved joins. It compares the SVG and export in both directions: either one can hide a seam in the other. It tolerates raster rounding at the boundary. The first diagnostic crops show pen, SVG and export from left to right at 8×, with the suspect pixel outlined in red. `grey seam` and `interior mismatch` block the export even with an inspection. The reference uses Chromium's own strokes with Cue's terminal cuts, so compare caps separately against neighbouring letters. Check the same outlines in another engine. Matching sampled pixels cannot prove every point or every scale is correct.

`lost required feature` means the raster fell below a count protected by `check.retain`. Read `feature`, `minimum`, `actual`, `px` and `weight`. Move the strokes apart or enlarge the opening. An inspection cannot clear this error. The browser checks its own detector with a filled opening at 14 px and joined marks at 21 px, including clean neighbours.

If only size-dependent topology or suspected dents remain, Cue also writes `inspection.json`. Use the coordinates and sizes in each entry. Compare the affected strokes with neighbours in a second renderer such as FreeType or Inkscape. Fix visible defects. For a deliberate shape or harmless sampling change, copy the file and fill in that entry’s `evidence`: what the second renderer shows, why the shape is correct and any minimum reading size. Leave the revision and measurements untouched. Rerun `build` with `--inspection FILE`. Keep the completed file with the project. An edit or changed measurement requires another inspection. This record documents judgment; it cannot prove an agent looked at the drawings.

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

At every weight, Cue counts components and openings at each integer from 12 to 48 px for type and 16 to 48 px for icons, then at 64, 96 and 128 px. It also checks type at 256 and 1,024 px per em and icons at 1,152 px. See `summary.glyphSizes` and `summary.iconSizes` for the exact samples. A missing mark or inconsistent high-resolution counts block export. Fractional positions, different renderers and other sizes can still differ.

For type, the baseline is at 720. For a `stem overrun`, zoom in on the reported `edge` along `span` in drawing units. Check where a stroke meets a bowl, including the rotated counterpart. A cap can poke through the curve even when the two strokes look aligned at normal size. A smooth curve extending slightly beyond the baseline can be intentional.

Compare dots, apertures, counters, bowls and diacritics across weights. A change in `parts` or `holes` can mean a fused stroke or a lost counter. The small raster checks use an alpha threshold of 128, 8-connected ink and 4-connected white. A diagonal single-pixel bridge can change those counts without looking wrong. Inspect the original grayscale pixels and a second renderer before deciding. Record any limitations with the artwork.

## References

- [Glyphs: Kerning](https://glyphsapp.com/learn/kerning) and [RoboFont: Kerning](https://robofont.com/documentation/tutorials/kerning/) cover fitting, groups and exceptions.
- [OpenType kern](https://learn.microsoft.com/en-us/typography/opentype/spec/features_ko#tag-kern) and [GPOS pair adjustment](https://learn.microsoft.com/en-us/typography/opentype/spec/gpos#lookup-type-2-pair-adjustment-positioning-subtable) define the shaping contract. Cue writes PairPos format 1 with no second value record, so the next glyph can start another pair.
