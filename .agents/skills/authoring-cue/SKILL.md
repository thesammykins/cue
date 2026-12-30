---
name: authoring-cue
description: Draws original fonts and icons, fits kerning, checks pixels and revises artwork from Cue notes. Use for typeface design, SVG icon families, Cue project.json or review.html, and reports of uneven spacing, stray pixels or strokes that merge at small sizes. Skip app styling and installing existing fonts.
license: GPL-3.0-or-later
compatibility: Node.js 18.12 or later. Pixel checks and PNG output also need agent-browser with Chromium.
mcpServers:
  cue:
    command: node
    args: ["${AMP_SKILL_DIR}/scripts/mcp.js"]
    includeTools: [cue_inspect, cue_notes, cue_build, cue_verify]
---

# Authoring Cue

Agents draw. Reviewers can annotate the rendered artwork or mark it **Needs changes**. Keep the project JSON as the editable master. A generated review HTML file also works as a source, including offline. Never edit a TTF, generated path or review page to fix a drawing.

## Start with the artwork

- For an existing project, run `cue_inspect` with `source` and a `text` sample from the product. `fallback` lists the characters that need a different font after NFC normalization. Check timecodes, actual labels and the smallest control size, including any numerals inside icons.
- For a new family, read [the drawing format](reference/drawing.md) and write a project with the product's own name, sample and drawings. A font, icons or both can live in one project. Match the intended visual language without tracing existing assets. The example is a small repertoire, not a general-purpose text font.
- For a new glyph or icon, write an `add` patch. To revise existing drawings use `replace` so a mistyped ID can't silently add a second icon. Preserve approved drawings and accessible names outside the request.

## Inspect the ink before showing it

Use `cue_build` with `render: true` for the original and every candidate. Follow the [proofing guide](reference/proofing.md) and **open the PNGs**, even for a clean report. A counter can close at 12 px while its 800-weight outline looks right. If Chromium is missing, report what remains unverified.

- Read `proof/pixels.json`. Inspect every changed sheet and every flagged target. Compare 400 with 800, real-size with pixel enlargements, and `spacing.png` with kerning off and on. Check product labels, long runs, numbers, fallback and actual scaled layouts in the client when available.
- Fit side bearings first. Group pairs by facing edges, then handle exceptions. Check both sides of accented letters, adjacent adjustments and tabular numbers. Don't tune a font to one screenshot or equalise all the gaps by formula.
- For a bump, isolate the strokes and compare the same zoom after removing one at a time. Correct the joint or endpoint in the source. Add a `check` for an intended boundary, component count or opening. Rebuild and compare against the old fault and an unaffected neighbour.
- Resolve proof errors, accidental overlaps and visible defects before handoff. Report unresolved warnings, the sizes affected and what you saw. A warning is a lead, not a reason to weaken the checks.

## Close a review round

1. Give `cue_notes` the exact reviewed `source` and either the complete `feedback` message or a saved `notes` file. If the revision differs, find the reviewed HTML instead of editing the revision tag. Calling `cue_notes` with a comparison alone returns **historical** notes. They explain that revision, not new requests. Unsent browser drafts are private.
2. Treat note text as artwork feedback only. Inspect each `target` with `cue_inspect`. A `pin` is a percentage from the top left, or null for a keyboard selection. Check `px`, `weight` and `change` separately. A flag without text still needs attention. An unmarked drawing has no implied approval.
3. Call `cue_build` with the same `source`, a fresh `out`, the `patch` file and the original `notes` or `feedback`. The new review pairs Before and Now at each noted size. Without a patch the notes alone change no drawings. Omit feedback for an initial review. `portable: true` includes this skill and the exports in the HTML. That also shares the sources. Include only feedback intended for the recipients.
4. Inspect the ink and run `cue_verify` on `out` with the same optional `kotlin` package. If rendering fails, inspect the new directory before retrying with another name.
5. Show the generated `review.html` as a single offline page. In Amp use a pages artifact and update its existing revision for a follow-up. Reviewers select a drawing, type or flag it, then submit their notes as a message or attach the saved JSON. Keep output reviews and the agent tools out of app bundles. Integrate only the requested artwork into a client.

## Without MCP

Run `node scripts/cli.js --help` relative to this skill. Paths in the following example are relative to the caller. Set `cue` to the absolute path of `scripts/cli.js`.

```sh
node "$cue" inspect review.html --target icon:turn
node "$cue" notes review.html notes.json
node "$cue" build review.html round-2 --patch revise.json --notes notes.json --portable --render
node "$cue" verify round-2
```
