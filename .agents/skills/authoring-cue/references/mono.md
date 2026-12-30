# A variable font for code

Keep one advance, including the space. Set `monospace: true` and declare `check.parts` and `check.holes` for each inked drawing. Draw with strokes: a filled silhouette alone has no changing pen width. Keep the endpoints of intersecting strokes inside the narrowest receiving pen. A join that works at 400 can come apart at 100.

Use Python 3.13 in a virtual environment, Node, `agent-browser` with Chromium, FreeType and the OpenType Sanitizer (`ots-sanitize` on PATH). From the project directory, with `scripts` pointing to this skill’s `scripts/` directory:

```sh
python -m pip install -r "$scripts/mono-requirements.txt"
node "$scripts/cli.js" build project.json reviewed
python "$scripts/variable.py" reviewed Family-VF.ttf
```

Handle any findings in the static build first. The variable builder runs `verify` again, then draws compatible 100, 400 and 900 masters from the pens. It interpolates weight (100–900), width (60–100%) and slant (−16° to 0°). The 120 named positions are shortcuts. A renderer can also select values between them. Width varies the pitch for the entire run. Use the **same width** for every style in a terminal. For slant, Cue fits at full width, reduces a tall letter’s lean if necessary, then condenses it. This protects the stroke and the next column at the cost of a shallower angle in tight cells.

The builder withholds the destination until the saved file passes OpenType Sanitizer and checks on the actual output. Include case partners for every letter with a single-character case mapping. Keep the family name short enough for 31-character menus including the style. Each preset needs a unique name and location.

HarfBuzz measures every advance at 349 locations. FreeType draws each source glyph, including unencoded alternates, at 310 px there. The sample includes the midpoints between named weights, all five widths, a halfway slant and four off-grid combinations. An intersection can trap a sliver of white at 425 while 400 and 450 look fine. Reproduce the exact `weight/width/slant` from the error. Compare the amount of ink with the upright at the **same width**. Open up a pinched bowl or make the join continuous. Static inspection notes cannot clear a variable defect.

On each save, `check --watch` measures detached symmetric accents on precomposed Latin letters at 400. An `accent drift` over 4% of the cell width blocks export. Centre the mark over the cell, except on `i` and `j`, where the original dot supplies the anchor. For a diaeresis, centre the pair. The check skips side carons and stacked accents.

FreeType runs the hint programs at every integer size from 12 to 48 px. At five locations it checks the whole character map and source alternates for spill into the next column. At all 349 locations it compares up to 38 coding pairs, including `0O`, `1Il|`, `8B`, punctuation and all pairings of `[](){}`. The sum of absolute pixel differences must reach half a pixel of coverage and 10% of the combined silhouette for full-width upright Regular and Bold, or 4% elsewhere. Inspect the `closest` pair at the reported size and axes. A difference in ink alone cannot tell you how easily someone can read a line.

Use `check.retain` for a critical detail. Cue checks its components and openings at every location with at least five pixels per cell, the minimum for a dot between two gaps and two walls. Each detached part needs at least one pixel with 60% ink coverage. Cue repeats the check with light hinting and no hinting for full-width upright Regular and Bold. Check narrow, heavy and light cuts on the target display before using them in tiny cells.

For a project with extra symbols or features, import `publish` from `variable.py`. Call `publish(reviewed_directory, new_ttf_path, customise)` with a trusted local Python callback. `customise(font, text)` may append glyphs and substitutions to the regular FontTools font without moving original glyph IDs. Supply each extra weight-sensitive drawing as `text[name] = {100: thin, 400: regular, 900: black}`. Return a dictionary with `symbols` (a set of proportionally scaled pictogram names) and `separators` (the subset that fills the row height). Other additions scale horizontally. Never execute code from a review or from feedback.

For an enclosed dot, return `dotted_rings` as a set of glyph names. Use this only for a closed pen with matching inner and reversed outer points followed by a centred filled dot. The hint program reserves space between the three marks in narrow cells and strengthens subpixel walls. Keep those point indices intact when exporting static instances. Compare with hinting off too: some clients ignore instructions.

After rounding a simple imported glyph or merging a static instance, use `trim_retraces(glyph)` before hinting, then recalculate bounds and the left bearing. It cancels backtracking, removes collapsed loops and resolves duplicated edges by winding. Two arcs with different handles can enclose real detail even if a linter reports identical endpoints. Don’t run it independently on variation masters: changing their point correspondence breaks interpolation. Compare the ink at reading size and enlarged. Keeping the overlap flag matters even when no visible point moves.

For optional joined operators, draw one unencoded silhouette across the whole run. Return `operators` as a mapping from its glyph name to the input sequence, e.g. `{"arrowRight": "->"}`. Use `dlig` to substitute one glyph per input: the drawing, then blank continuation glyphs with normal advances. Splitting a continuous line into separate pieces can leave an antialiased seam even when their endpoints match. Cue checks the ink and cursor stops with shaping on and off. Leave the feature off by default, since a client can clip ink at the cell edge.

When the font includes box drawing, Cue checks horizontal and vertical rules and the full block at 42 sizes. Horizontal fitting uses the rounded cell edges for the whole drawing. Give only full-height rails and dividers vertical instructions that reach the ascent and descent. Check the rendered row and column: ascent and descent may round outwards while the pitch rounds to the nearest pixel.

Check the host too. Prove alternate substitutions in HarfBuzz, including cursor positions, and compare the same strings with the feature off. Render each extra symbol in isolation without a fallback. Inspect the punctuation in code, the distinction between `0O` and `1Il|`, and the joins in a live terminal. Neither the gate nor a preview of the regular face tells you what a client does with a narrow slanted line, its line spacing or private-use characters.
