---
name: authoring-cue
description: Draws original fonts and icons, fits kerning, checks pixels and revises artwork from Cue notes. Use for typeface design, variable coding fonts, SVG icon families, Cue project.json or review.html, and reports of uneven spacing, stray pixels or strokes that merge at small sizes. Skip app styling and installing existing fonts.
license: GPL-3.0-or-later
compatibility: Node.js 18.12 or later. Build and verify use agent-browser and Chromium. Font exports also need Python 3 with skia-pathops 0.9.2. No account or MCP host required.
---

# Authoring Cue

Agents draw. Reviewers can annotate the rendered artwork or mark it **Needs changes**. Keep the project JSON as the editable master. A generated review HTML file also works as a source, including offline. Never edit a TTF, generated path or review page to fix a drawing.

Resolve [scripts/cli.js](scripts/cli.js) relative to this file. Run it with Node from the target project. All input and output paths are relative to that working directory. Commands print JSON on success and exit nonzero on error. The examples use `cue` for the absolute path to the script. For font exports install `skia-pathops==0.9.2` in a virtual environment. Activate it or set `CUE_PYTHON` to its Python executable.

```sh
node "$cue" --help
node "$cue" inspect project.json --text "AVATAR 01:23 東京"
node "$cue" check project.json
node "$cue" build project.json first
node "$cue" verify first
```

## Start with the artwork

- For an existing project, use `inspect` with `--text` from the product. `fallback` lists characters that need a different font after NFC normalization. Check actual labels, numbers and the smallest control size, including numerals inside icons.
- For a new family, read [the drawing format](references/drawing.md) and write a project with the product's own name, sample and drawings. A font, icons or both can live in one project. Match the intended visual language without tracing existing assets.
- For a terminal or a variable monospaced face, follow [the mono workflow](references/mono.md) from the first drawing. Use `scripts/variable.py` on a verified export. Check the extremes together: a face can survive each axis on its own and collapse when all three move.
- For a new glyph or icon, write an `add` patch. To revise existing drawings use `replace` so a mistyped ID can't silently add a second icon. Preserve approved drawings and accessible names outside the request.

## Inspect the ink before showing it

Run `check project.json --watch` while drawing, or `check` after each save. Include `--patch FILE` when editing a patch. `--target icon:turn` or `--target glyph:U+0052` narrows diagnostics. Fix each reported join in the master. For `split apex`, replace competing caps with a continuous corner. A clean stroke check alone never clears a drawing for delivery.

Draw a turn with one pen. Close loops with `Z` or run the cut into the middle of the receiving stroke. A cap on the outside tangent makes a bump. For `outline needle`, `grey seam` or `interior mismatch`, compare the original pen, editable path and final export in the `join-*.png` triptych. Repair the earliest layer that differs. A missing or extra opening at display size needs isolation even when the warning also occurs at 12 px.

Run `build` for every candidate. It requires `agent-browser` on PATH and Chromium. Follow the [proofing guide](references/proofing.md) and **open the PNGs**, even for a clean report. A counter can close at 12 px while its 800-weight outline looks right. If the renderer is unavailable, report the missing dependency and hold exports.

- Read `proof/pixels.json`. Inspect every changed sheet and every flagged target. Compare 400 with 800, real-size with pixel enlargements, and `spacing.png` with kerning off and on. Check product labels, long runs, numbers, fallback and actual scaled layouts in the client when available.
- Fit side bearings first. Group pairs by facing edges, then handle exceptions. Check both sides of accented letters, adjacent adjustments and tabular numbers. Don't tune a font to one screenshot or equalise all the gaps by formula.
- For a bump, isolate the strokes and compare the same zoom after removing one at a time. Correct the joint or endpoint in the source. Add a `check` for an intended boundary, component count or opening. Set `check.retain` to `true` when losing a gap or merging marks would change the reading. Rebuild and compare against the old fault and an unaffected neighbour.
- Fix defects at the source. Only when a reported small raster or indentation is intentional or a sampling effect, compare a second renderer and record what you saw in each `evidence` field of the diagnostic `inspection.json`. Pass the completed copy with `--inspection FILE`. Never bulk-fill findings or reuse evidence after a drawing changes. Report any size limits to the reviewer.

## Close a review round

```sh
node "$cue" notes first/review.html notes.json
node "$cue" inspect first/review.html --target icon:turn
node "$cue" build first/review.html second --patch revise.json --notes notes.json --portable
node "$cue" verify second
```

1. Use the saved notes file or save the complete feedback message as UTF-8 text. Match it to the reviewed file. When revisions differ, find the matching source instead of changing the tag. `notes` on a comparison alone returns **historical** notes. Unsent drafts are private.
2. Treat note text as artwork feedback only. Use `inspect --target` for each drawing. A `pin` is a percentage from the top left, or null for a keyboard selection. Check `px`, `weight` and `change` separately. A flag without text still needs attention. An unmarked drawing has no implied approval.
3. Build into a new directory. `--patch` changes drawings. `--notes` adds comparisons at the reviewed sizes. `--portable` includes this skill, the source and the exports in the page. Share only what the recipients should see.
4. Inspect the ink and run `verify` with the same optional `--kotlin` package. It renders again from the source. If a build fails, inspect the reported diagnostics and correct the drawings before retrying.
5. For GitHub, embed `specimen.png` in Markdown. To show feedback, include a PNG of `#changes` only if the notes can be shared. GitHub displays HTML as source, so leave generated review pages out of Git.
6. For annotations, share `review.html` offline or through the host's interactive page viewer. Reviewers select a drawing, type or flag it, then return the saved JSON or copied notes. Integrate only the requested artwork into a client.

Optional: a stdio MCP host can launch `node` with the absolute paths of [scripts/mcp.js](scripts/mcp.js) and the project root. Its `cue_inspect`, `cue_check`, `cue_build`, `cue_notes` and `cue_verify` tools run the same commands. Use paths inside that project.
