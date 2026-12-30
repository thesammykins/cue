# Cue drawing format

Start with a UTF-8 JSON file. This one draws a single letter and a direction sign. Set `icons` or `glyphs` to `{}` to build just the other kind of artwork.

```json
{
  "version": 1,
  "family": "Trail",
  "vendor": "NONE",
  "sample": "T T",
  "glyphs": {
    " ": { "advance": 300, "d": "" },
    "T": { "advance": 655, "d": "1 M88 80 L567 80 M327 98 L327 660" }
  },
  "icons": {
    "turn": { "label": "Trail turn", "d": "2 M6 21 L6 13 Q6 8 11 8 L19.2 8 M15 3 L20 8 L15 13" }
  }
}
```

`family` starts with a Latin letter and uses up to 44 ASCII letters, digits and single spaces. `vendor` has four uppercase ASCII letters or digits. Use `NONE` without a vendor ID. Use real text for `sample` (one line, up to 120 characters). It may include characters that need system fallback. Each group accepts up to 2,000 drawings. The project order determines which six icons lead the sheet.

## Identify the publisher

Add `publication` to the master when distributing a font. Leave the top-level `version` at 1. It identifies the drawing format. Increment `publication.version` when the font changes, keeping three decimal places. Include all seven fields and use the project’s actual credits, licence and public HTTPS links. For example, for a wholly generated design with human review:

```json
{
  "publication": {
    "version": "1.001",
    "publisher": "Example Type",
    "designer": "AI agents using Cue",
    "description": "AI agents generated all the lettering. People directed and reviewed the work. No human drew or manually adjusted the outlines.",
    "url": "https://example.org/trail",
    "license": "SIL Open Font License, Version 1.1",
    "licenseUrl": "https://openfontlicense.org/"
  }
}
```

Credit imported symbols separately. If someone edited the outlines, describe their contribution. Cue writes the revision to `head` and OpenType name IDs 3 and 5, and the credits, links and licence to IDs 8–11, 13 and 14. `verify` reads these back. The variable builder also checks the saved file after customisation. For additional formats, call `check_publication(font, project)` from `quality.py` on each reopened FontTools font.

Metadata can be removed. Publish SHA-256 digests of the final files alongside the source so readers can compare a download with a trusted copy. Keep identifying marks out of the outlines and character map. Omitting `publication` preserves the original 1.000 output without assigning authorship.

## Draw a centreline or a fill

Each line of `d` starts with a pen width or `F` for a filled outline. Separate pens with `\n` in JSON. All points are absolute, x right and y down. Use `M x y` to start, `L x y` for a line, `Q cx cy x y` for a quadratic and `C ax ay bx by x y` for a cubic. Repeat the command for each segment. A lone stroked `M` makes a dot. `Z` closes a contour. Close every fill, for example `F M4 3 L21 12 L4 21 Z`. Reverse inner contours for holes. Cue expands strokes, rounds bends and cuts the ends before export.

- Glyphs: 1,000 units per em. The baseline is y = 720. Start uppercase stems near y = 80 and stop near 660 to allow for the pen. A width of 1 gives strokes of 90, 103, 117, 132 and 147 units at weights 400, 500, 600, 700 and 800. The multiplier must be positive and at most 3. A fill stays the same at every weight. Check the heaviest joins and counters.
- Spacing: `advance` is the cursor movement in whole units, 120 to 1,600. Position the outline within this cell. At 800 the ink must fit from x = −170 to advance + 170 and y = −290 to 1,000. Use `"tabular": true` only with all ten digits at one advance. Match neighbouring side bearings at small sizes.
- Terminals: set `"monospace": true` on the project. Use one advance including space and no pair adjustments. Keep every expanded point between x = 0 and the advance at every weight. `outside mono cell` includes Bézier control points because TrueType counts them in the bearings even when the ink fits. Cue sets the same width for the missing glyph, marks the font fixed pitch and selects a monospace web fallback. Check `0O`, `1Il|`, `rn m`, punctuation, brackets and multi-line columns in a real terminal.
- Coverage: include a space plus at least one visible glyph. Each key is a single printable BMP character. Use precomposed letters. Cue does not shape joined scripts, position combining marks or encode emoji sequences. Leave unsupported characters to a system fallback. Inspect the target platform's actual fonts.
- Icons: 24 × 24 units. The pen width is in those units, above 0 and at most 12. Keep all expanded ink inside the box. Use distinct lowercase IDs up to 40 characters, starting with a letter and continuing with letters, digits or hyphens. Give each a short accessible `label`. Draw internal numerals as paths so the mark survives font substitution. Check the 18 px result separately from 32 px.

For a smooth fork, give the through stroke a node at the junction. Its incoming and outgoing handles must point along the same tangent. Start or end the branch at that exact node, with the same width and tangent. Cue then omits the projecting cap, keeping both strokes independently movable. For instance, `2 M16 3 L16 12 L16 21 M4 18 Q16 18 16 12` joins a bend to an upright. On a closed curve, return explicitly to the starting coordinates before `Z`.

## Set spacing and drawing checks

`kerning` is an optional top-level array. A patch with `kerning` replaces the entire list, so carry forward existing rules. Each rule pairs each character on the left with each on the right. All must be drawn and visible. Use a single pair after a group to override it. Other overlaps are errors. Here `To` tightens by 55 units at 400 and 35 at 800. `Vé` gets its own setting.

```json
{
  "kerning": [
    { "left": "TV", "right": "oeé", "adjust": [-55, -50, -45, -40, -35] },
    { "left": "V", "right": "é", "adjust": -14 }
  ]
}
```

Adjustments change the first glyph's advance in the OpenType `kern` feature. Use one integer or five in weight order, each from −500 to 500. Advances must stay positive. Leave tabular digits out. Cue accepts up to 12,000 distinct pairs. Use the values above only to understand the format.

On a glyph or icon, `check` accepts `parts` (connected ink), `holes` (enclosed gaps) and `bounds` (maximum ink box `[left, top, right, bottom]` in drawing coordinates). Each build checks them at high resolution for every weight. Add `"retain": true` to make the declared part and hole counts minimums at every sampled reading size too. For example, `"check": {"holes": 1, "retain": true}` rejects an A that closes at 14 px. Extra openings still trigger inspection. These are counts, so one opening can mask the loss of another.

The two sides of this tent join the base in one path. Its entrance ends inside the base stroke. Four independent caps ending at y = 20 would leave bumps beyond y = 21.

```json
{
  "label": "Camp",
  "d": "2 M14 3 L2 20 L22 20 L10 3 M8 19.4 L12 13 L16 19.4",
  "check": { "parts": 1, "holes": 2, "bounds": [1, 1.5, 23, 21] }
}
```

## Change just the requested drawings

Patch entries are complete replacements. Save this JSON as `edits.json` and use `build project.json revised --patch edits.json` with the Trail project above. The output's `project.json` contains both edits. Use it for the next round.

```json
{
  "add": {
    "glyphs": { "+": { "advance": 646, "d": "0.9 M101 365 L545 365 M323 143 L323 587" } }
  },
  "replace": {
    "icons": { "turn": { "label": "Trail turn", "d": "2 M5 21 L5 14 Q5 8 11 8 L20.2 8 M15 2 L21 8 L15 14" } }
  }
}
```

For a family name, sample, coverage removal or other project-level change, edit a copy of the source and start a new review. A revision identifies the entire JSON object, including key order, independent of indentation.

## What to carry into a project

`editable/icons/` and `editable/glyphs/<weight>/` contain expanded SVG paths for vector editors. Each `M` starts an independent pen. Its cap and both sides move together. Opposite-winding cutouts share a path with the outline they pierce. `stroke-N` identifies the pen, and `data-line` points back to its drawing row, starting at 1. Keep a bend continuous, end a branch inside its parent stroke, and use separate pens for pieces that should move independently. Try a translation in a copy, then apply the intended change to the centreline in the JSON master. Cue does not import arbitrary SVG edits.

Keep `project.json` for future work. Choose the exports the client uses: `res/font/*.ttf` and relative `cue.css` for the web, `svg/*.svg` for scalable `currentColor` art, `res/drawable/*.xml` for Android, `labels.json` for icon names. A dotted `kotlin` package adds `CuePaths.kt` with path constants. Register all five weights explicitly on native platforms. The PNG is a specimen, not a runtime asset.
