# Cue

Cue lets an agent draw a typeface, an icon family or both from a project’s own artwork. The agent edits JSON. People review the result in one offline HTML file, where they can pin a note to a drawing or mark it **Needs changes**.

The [agent skill](.agents/skills/authoring-cue/SKILL.md) includes the compiler, command line, stdio MCP server, review generator and [pixel checks](.agents/skills/authoring-cue/reference/proofing.md). The [ALTO trail signs](examples/review.html) show a full review round. Download the raw HTML to open it locally. No editor, server or account is needed to review it.

## Use Cue in another project

Copy the whole `.agents/skills/authoring-cue` directory into the destination’s `.agents/skills/`. In Amp, load `authoring-cue` from that project. The skill starts the four local tools below. It needs Node.js 18.12 or later and no npm packages. For rendered evidence, put `agent-browser` on `PATH` and install its Chromium with `agent-browser install` if missing. Keep the target platform’s fallback fonts installed.

Other MCP hosts can launch `node` with the absolute path to [scripts/mcp.js](.agents/skills/authoring-cue/scripts/mcp.js) as the first argument and the absolute project root as the second. Without a root argument Cue uses the process working directory. Use workspace paths, including for inputs. The server rejects paths outside that root and writes only new build directories.

| Tool | Input and result |
| --- | --- |
| `cue_inspect` | Read `source` as JSON or review HTML. Pass a `target` for its drawing, or `text` for missing characters and pair adjustments. |
| `cue_notes` | Match a saved `notes` file or a `feedback` message to its reviewed `source`. A comparison alone returns historical notes. |
| `cue_build` | Build `source` into a new `out`. Optional `patch` changes drawings or kerning. Optional notes add comparisons. Set `render: true` for pixel checks and `portable: true` for the embedded toolkit. |
| `cue_verify` | Check `out` against its editable master, including the font tables and the art shown to the reviewer. Supply the same `kotlin` package used for the build. |

Use the [drawing format](.agents/skills/authoring-cue/reference/drawing.md) for new work. Keep `project.json` with the client’s chosen exports: five static TrueType weights with optional OpenType kerning, CSS, SVG, Android vectors, labels or Kotlin paths. Use the PNG as a reference. Cue handles individual BMP characters, not complex script shaping or emoji sequences. Leave unsupported text to system fallback. An empty `glyphs` or `icons` object makes a single-purpose project.

## Reproduce the example

From a fresh checkout, these commands rebuild the reviewed artwork, apply the two example notes, then add a plus sign and an ascent icon. Use a new output path for each run.

```sh
cue=.agents/skills/authoring-cue/scripts/cli.js
node "$cue" build examples/project.json out/first --render
node "$cue" notes out/first/review.html examples/notes.json
node "$cue" build out/first/review.html out/second --notes examples/notes.json --patch examples/revise.json --portable --render
node "$cue" notes out/second/review.html
node "$cue" build out/second/review.html out/extended --patch examples/extend.json --render
node "$cue" verify out/extended
```

The second review shows the turn arrow at 18 px and the 4 at 27 px, each beside its earlier drawing. The extension has 20 characters including space and seven icons. Inspect `out/extended/proof/` and `specimen.png`. Try the original notes on the extension: Cue rejects them because they describe a different revision.

## Hand a review to the next agent

Send `review.html` as one file or publish it as a pages artifact. A click pins a position, a keyboard selection identifies the whole drawing. The reviewer can revisit **Notes**, submit a draft to the thread or save JSON. The page stores a local draft when storage is available. Cue reads only submitted or saved notes, never someone’s unsent draft.

Give the next agent the exact reviewed file and the feedback. `--portable` embeds a ZIP with the skill, its references, the source and the exports. The first comment in the HTML gives the extraction commands. Read the bundle before running code from an unfamiliar source. The page contains the artwork source even without `--portable`; a comparison also contains the previous source and notes. Share only what the recipients should see.

Cue and the ALTO example use [GPL-3.0-or-later](LICENSE). The compiler doesn’t copy ALTO into other projects.
