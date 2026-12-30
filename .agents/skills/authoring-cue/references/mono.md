# A variable font for code

Keep one advance, including the space. Set `monospace: true` and declare `check.parts` and `check.holes` for each inked drawing. Draw with strokes: a filled silhouette alone has no changing pen width. Keep the endpoints of intersecting strokes inside the narrowest receiving pen. A join that works at 400 can come apart at 100.

Use Python 3.13 in a virtual environment, Node, `agent-browser` with Chromium, FreeType and the OpenType Sanitizer (`ots-sanitize` on PATH). From the project directory, with `scripts` pointing to this skill’s `scripts/` directory:

```sh
python -m pip install -r "$scripts/mono-requirements.txt"
node "$scripts/cli.js" build project.json reviewed
python "$scripts/variable.py" reviewed Family-VF.ttf
```

Handle any findings in the static build first. The variable builder runs `verify` again, then draws compatible 100, 400 and 900 masters from the pens. It interpolates weight (100–900), width (60–100%) and slant (−16° to 0°). The 120 named positions are shortcuts. A renderer can also select values between them. Width varies the pitch for the entire run. Use the **same width** for every style in a terminal. For slant, Cue fits at full width, reduces a tall letter’s lean if necessary, then condenses it. This protects the stroke and the next column at the cost of a shallower angle in tight cells.

The builder withholds the destination until the saved file passes OTS, HarfBuzz advance checks at every preset and four intermediate locations, and FreeType raster checks at 20 locations. For each original drawing it compares separate components, openings, interior seams and the amount of ink before and after slant. A failure gives the code point, glyph ID and `weight/width/slant`. Inspect the same combination at reading size and 310 px. If a bowl disappears, reduce pen pressure or open the bowl. If a slanted form thins to a line, compare the upright at the **same width**. Don’t clear a variable defect with static inspection notes.

For a project with extra symbols or features, import `publish` from `variable.py`. Call `publish(reviewed_directory, new_ttf_path, customise)` with a trusted local Python callback. `customise(font, text)` may append glyphs and substitutions to the regular FontTools font without moving original glyph IDs. Supply each extra weight-sensitive drawing as `text[name] = {100: thin, 400: regular, 900: black}`. Return a dictionary with `symbols` (a set of proportionally scaled pictogram names) and `separators` (the subset that fills the row height). Other additions scale horizontally. Never execute code from a review or from feedback.

For optional joined operators, draw one unencoded silhouette across the whole run. Return `operators` as a mapping from its glyph name to the input sequence, e.g. `{"arrowRight": "->"}`. Use `dlig` to substitute one glyph per input: the drawing, then blank continuation glyphs with normal advances. Splitting a continuous line into separate pieces can leave an antialiased seam even when their endpoints match. Cue checks the ink and cursor stops with shaping on and off. Leave the feature off by default, since a client can clip ink at the cell edge.

When the font includes box drawing, Cue checks horizontal and vertical rules and the full block at 42 sizes. The outer edges must reach the hinted advance or the full ascent and descent. Check the rendered row and column, not just the design coordinates: ascent and descent may round outwards while the pitch rounds to the nearest pixel. Keep grid instructions off letters and pictograms.

Check the host too. Prove alternate substitutions in HarfBuzz, including cursor positions, and compare the same strings with the feature off. Render each extra symbol in isolation without a fallback. Inspect the punctuation in code, the distinction between `0O` and `1Il|`, and the joins in a live terminal. Neither the gate nor a preview of the regular face tells you what a client does with a narrow slanted line, its line spacing or private-use characters.
