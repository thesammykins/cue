# Cue

Cue lets agents draw fonts and icons. People can pin a note to a drawing or mark it **Needs changes**. The [agent skill](.agents/skills/authoring-cue/SKILL.md) includes the compiler, command line, review generator, [pixel checks](.agents/skills/authoring-cue/references/proofing.md) and an optional stdio MCP server.

In this trail sign example, the reviewer flagged the turn arrow and the 4. Cue shows each change at the size they saw and in close-up. The [drawings](examples/project.json), [two notes](examples/notes.json) and [edits](examples/revise.json) reproduce this review.

![ALTO trail signs before and after the agent widened the arrowhead and opened the 4](examples/review.png)

## Use Cue in another project

Copy [authoring-cue](.agents/skills/authoring-cue) intact into your harness’s skill directory. Any host that reads [Agent Skills](https://agentskills.io/specification) and can run Node.js 18.12 or later can use the scripts. You can also run [cli.js](.agents/skills/authoring-cue/scripts/cli.js) directly from another project. It resolves data paths from the working directory. No account or MCP connection is required.

`check`, `inspect` and `notes` run with Node alone. For `build` and `verify`, put the standalone [agent-browser](https://github.com/vercel-labs/agent-browser) executable on `PATH` and run `agent-browser install` if it needs Chromium. Keep the target platform’s fallback fonts installed. Both commands always render, even when an older client omits `--render`.

For fonts, use a Python 3 virtual environment with `python -m pip install skia-pathops==0.9.2`. Activate it or set `CUE_PYTHON` to that interpreter for the CLI or MCP server. Cue merges overlapping outlines in the static font so rasterizers don’t leave pale lines inside the ink. Icon-only projects don’t need Python.

Use the [drawing format](.agents/skills/authoring-cue/references/drawing.md) for new work. Keep `project.json` with the client’s chosen exports: five static TrueType weights with optional OpenType kerning, CSS, SVG, Android vectors, labels or Kotlin paths. Cue handles individual BMP characters, not complex script shaping or emoji sequences. Leave unsupported text to system fallback. An empty `glyphs` or `icons` object makes a single-purpose project.

When sharing a font, [identify the publisher](.agents/skills/authoring-cue/references/drawing.md#identify-the-publisher) in the master. Cue writes the version, credits, description, source and licence into the font and checks them after export. Describe who drew the outlines and how people contributed. Credit any third-party symbols separately.

## Check drawings as you work

Run `node .agents/skills/authoring-cue/scripts/cli.js check project.json --watch`. Each save reports the affected drawing, pen and coordinates. Use `--target icon:tent` to work on one drawing. A build checks everything, including the exported ink. It withholds the entire output if a check fails or Chromium cannot run. The [proofing guide](.agents/skills/authoring-cue/references/proofing.md) covers the separate diagnostics and how to record intentional shapes with `--inspection FILE`.

The checker [tests itself](.agents/skills/authoring-cue/scripts/calibrate.js) against faulty and clean joins before checking your drawings. It finds exposed cuts, split peaks, retraced outlines, tiny gaps, offsets and pair collisions in drawing coordinates. Chromium samples each glyph at 42 sizes per weight and each icon at 37 sizes. At nine scales it also compares the original strokes, editable SVG and final export. A seam or interior mismatch stops the build and produces an enlarged comparison. The measurements cannot guarantee readability on every display.

For a vector editor, open the SVGs in `editable/icons/` or `editable/glyphs/<weight>/`. Move a named path without separating its outline from its counters. The `svg/` directory keeps compact single-path versions for apps. For code, `"monospace": true` enforces equal advances and disables pair adjustments.

For a [variable coding font](.agents/skills/authoring-cue/references/mono.md), start with a verified monospace project. The live checker catches misplaced accents. The optional Python builder checks the saved font with OpenType Sanitizer, measures column widths with HarfBuzz and compares FreeType rasters across weights, widths and slants. It reports the closest coding pairs and blocks export if, for example, a bold zero looks too much like a capital O at 18 px.

## Optional MCP connection

Launch `node` with the absolute path to [scripts/mcp.js](.agents/skills/authoring-cue/scripts/mcp.js) as the first argument and the absolute project root as the second. Without a root argument Cue uses the process working directory. The server rejects paths outside that root and writes only new build directories.

In Amp, install the skill in `.agents/skills/` and optionally copy [the Amp server configuration](integrations/amp/mcp.json) next to `SKILL.md`. Other hosts only need their own stdio configuration.

| Tool | Input and result |
| --- | --- |
| `cue_inspect` | Read `source` as JSON or review HTML. Pass a `target` for its drawing, or `text` for missing characters and pair adjustments. |
| `cue_check` | Check `source` and an optional `patch` in memory, optionally limited to one `target`. Read `ok` and `issues`. |
| `cue_notes` | Match a saved `notes` file or a `feedback` message to its reviewed `source`. A comparison alone returns historical notes. |
| `cue_build` | Build `source` into a new `out`. Optional `patch` changes drawings or kerning. Optional notes add comparisons. Use `inspection` for measured findings and `portable: true` for the embedded toolkit. |
| `cue_verify` | Check `out` against its editable master, including the font tables and the art shown to the reviewer. Supply the same `kotlin` package used for the build. |

## Reproduce the example

From a fresh checkout, these commands rebuild the reviewed artwork, apply the two example notes, then add a plus sign and an ascent icon. Use a new output path for each run.

```sh
cue=.agents/skills/authoring-cue/scripts/cli.js
node "$cue" check examples/project.json
node "$cue" build examples/project.json out/first
node "$cue" notes out/first/review.html examples/notes.json
node "$cue" build out/first/review.html out/second --notes examples/notes.json --patch examples/revise.json --portable
node "$cue" notes out/second/review.html
node "$cue" build out/second/review.html out/extended --patch examples/extend.json
node "$cue" verify out/extended
```

The second review shows the turn arrow at 18 px and the 4 at 27 px. The [extension](examples/extend.json) adds two drawings for a total of 20 characters including space and seven icons. Inspect `out/extended/proof/` and `out/extended/specimen.png`. Try the original notes on the extension: Cue rejects them because they describe a different revision.

## Hand a review to the next agent

For GitHub, embed a PNG in Markdown. Use `specimen.png` for the artwork alone or capture `#changes` in a review with shareable notes, as above. GitHub shows the source of HTML files, so keep generated pages out of the repository.

For annotations, open `out/second/review.html` offline or in an interactive page viewer. A click pins a position. A keyboard selection identifies the whole drawing. Reviewers can revisit **Notes**, save JSON or copy a message. In Amp, publish the file as a pages artifact to send feedback to the thread. Cue reads only the notes the reviewer returns, never an unsent draft.

Give the next agent the exact reviewed file and the feedback. `--portable` embeds a ZIP with the skill, its references, the source and the exports. The first comment in the HTML gives the extraction commands. Read the bundle before running code from an unfamiliar source. The page contains the artwork source even without `--portable`; a comparison also contains the previous source and notes. Share only what the recipients should see.

Cue and the ALTO example use [GPL-3.0-or-later](LICENSE). The compiler doesn’t copy ALTO into other projects.
