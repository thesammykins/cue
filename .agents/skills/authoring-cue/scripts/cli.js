#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { readProject, inspect, edit, readNotes, history } = require('./project.js');
const { verify, render } = require('./verify.js');
const { exportsFor } = require('./ink.js');
const review = require('./review.js');

const help = `cue build SOURCE NEW_DIR [--patch FILE] [--notes FILE] [--kotlin PACKAGE] [--render] [--portable]
cue inspect SOURCE [--target icon:route|glyph:U+0041] [--text SAMPLE]
cue notes SOURCE NOTES_FILE  |  cue notes COMPARISON.html
cue verify BUILD_DIR [--kotlin PACKAGE]
SOURCE is a project.json or a generated review.html. For a new project see references/drawing.md.
--render uses agent-browser and Chromium to write specimen.png, proof/pixels.json and inspection sheets.
--portable embeds the complete agent skill and exports in the offline review.`;

function read(file) {
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > 64000000) throw Error('Use a file smaller than 64 MB.');
  return fs.readFileSync(file, 'utf8');
}

function run(action, args) {
  const { source, out, target, text, patch, notes, feedback, kotlin, portable } = args;
  if (action === 'verify') return verify(out, kotlin);
  const input = read(source);
  const base = readProject(input);
  if (action === 'inspect') return inspect(base, target, text);
  if (notes && feedback) throw Error('Use a notes path or feedback text, not both.');
  const annotations = notes || feedback ? readNotes(base, notes ? read(notes) : feedback) : null;
  if (action === 'notes') return annotations || history(input, base);
  const project = patch ? edit(base, JSON.parse(read(patch))) : base;
  if (fs.existsSync(out)) throw Error('Choose a new directory. Cue never overwrites a previous build.');
  const files = exportsFor(project, kotlin);
  files['project.json'] = JSON.stringify(project, null, 2) + '\n';
  files['review.html'] = review(project, files, { notes: annotations, base, portable });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.mkdirSync(out);
  for (const [name, data] of Object.entries(files)) {
    const file = path.join(out, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data, { flag: 'wx' });
  }
  const result = {
    ...verify(out, kotlin),
    out,
    source: path.join(out, 'project.json'),
    review: path.join(out, 'review.html'),
    fonts: Object.keys(files).filter((name) => name.endsWith('.ttf')),
    compared: annotations?.notes.length || 0,
  };
  if (args.render) result.browser = render(out, project);
  return result;
}

function cli() {
  const [action, ...args] = process.argv.slice(2);
  if (!action || action === '--help') return console.log(help);
  const options = {
    build: ['patch', 'notes', 'kotlin', 'portable', 'render'],
    inspect: ['target', 'text'],
    notes: [],
    verify: ['kotlin'],
  };
  if (!Object.hasOwn(options, action)) throw Error(help);
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: Object.fromEntries(
      options[action].map((key) => [
        key,
        { type: ['portable', 'render'].includes(key) ? 'boolean' : 'string' },
      ]),
    ),
  });
  const counts = { build: [2], inspect: [1], notes: [1, 2], verify: [1] };
  if (!counts[action].includes(positionals.length)) throw Error(help);
  const [first, second] = positionals;
  const params =
    action === 'verify'
      ? { out: first }
      : action === 'notes'
        ? { source: first, notes: second }
        : { source: first, out: second };
  console.log(JSON.stringify(run(action, { ...params, ...values })));
}

module.exports = run;
if (require.main === module) {
  try {
    cli();
  } catch (error) {
    console.error(JSON.stringify({ error: error.message.slice(0, 1000) }));
    process.exitCode = 1;
  }
}
