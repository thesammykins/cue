#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { readProject, inspect, edit, readNotes, history } = require('./project.js');
const { verify, render } = require('./verify.js');
const { exportsFor } = require('./ink.js');
const review = require('./review.js');
const check = require('./strokes.js');

const help = `cue check SOURCE [--patch FILE] [--target ID] [--watch]
cue build SOURCE NEW_DIR [--patch FILE] [--notes FILE] [--kotlin PACKAGE] [--inspection FILE] [--portable]
cue inspect SOURCE [--target icon:route|glyph:U+0041] [--text SAMPLE]
cue notes SOURCE NOTES_FILE  |  cue notes COMPARISON.html
cue verify BUILD_DIR [--kotlin PACKAGE]
SOURCE is a project.json or a generated review.html. For a new project see references/drawing.md.
check runs geometry and spacing checks without writing files. --watch repeats on save.
build and verify always run agent-browser and Chromium. A failed build keeps diagnostics only.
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
  if (action === 'check') return check(project, target);
  if (action !== 'build') throw Error(help);
  if (fs.existsSync(out)) throw Error('Choose a new directory. Cue never overwrites a previous build.');
  const inspection = args.inspection ? JSON.parse(read(args.inspection)) : undefined;
  const files = {};
  const geometry = check(project, null, files);
  if (!geometry.ok)
    throw Error(
      `${geometry.issues.length} stroke findings. Run check for details. First: ${JSON.stringify(geometry.issues[0])}`,
    );
  Object.assign(files, exportsFor(project, kotlin));
  if (inspection) files['inspection.json'] = JSON.stringify(inspection, null, 2) + '\n';
  files['project.json'] = JSON.stringify(project, null, 2) + '\n';
  files['review.html'] = review(project, files, { notes: annotations, base, portable });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const stage = fs.mkdtempSync(path.join(path.dirname(out), '.cue-stage-'));
  try {
    fs.writeFileSync(path.join(stage, 'review.html'), files['review.html']);
    const browser = render(stage, project, inspection, files);
    for (const [name, data] of Object.entries(files)) {
      if (name === 'review.html') continue;
      const file = path.join(stage, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, data, { flag: 'wx' });
    }
    const result = {
      ...verify(stage, kotlin, true),
      out,
      source: path.join(out, 'project.json'),
      review: path.join(out, 'review.html'),
      fonts: Object.keys(files).filter((name) => name.endsWith('.ttf')),
      compared: annotations?.notes.length || 0,
      browser: { ...browser, sheet: path.resolve(out, 'specimen.png'), folder: path.resolve(out, 'proof') },
    };
    if (fs.existsSync(out)) throw Error('Output directory already exists.');
    fs.renameSync(stage, out);
    return result;
  } catch (error) {
    const proof = path.join(stage, 'proof');
    if (fs.existsSync(proof)) {
      const folder = fs.mkdtempSync(path.join(path.dirname(out), 'cue-findings-'));
      fs.renameSync(proof, path.join(folder, 'proof'));
      error.message = `Diagnostics: ${path.join(folder, 'proof')}. ${error.message}`;
    }
    throw error;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

function cli() {
  const [action, ...args] = process.argv.slice(2);
  if (!action || action === '--help') return console.log(help);
  const options = {
    check: ['target', 'watch', 'patch'],
    build: ['patch', 'notes', 'kotlin', 'portable', 'render', 'inspection'],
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
        { type: ['portable', 'render', 'watch'].includes(key) ? 'boolean' : 'string' },
      ]),
    ),
  });
  const counts = { check: [1], build: [2], inspect: [1], notes: [1, 2], verify: [1] };
  if (!counts[action].includes(positionals.length)) throw Error(help);
  const [first, second] = positionals;
  const params =
    action === 'verify'
      ? { out: first }
      : action === 'notes'
        ? { source: first, notes: second }
        : { source: first, out: second };
  const execute = () => {
    const result = run(action, { ...params, ...values });
    console.log(JSON.stringify(result));
    if (action === 'check') process.exitCode = result.ok ? 0 : 1;
  };
  if (!values.watch) return execute();
  function update() {
    try {
      execute();
    } catch (error) {
      console.log(JSON.stringify({ ok: false, error: error.message.slice(0, 1000) }));
      process.exitCode = 1;
    }
  }
  for (const file of [first, values.patch].filter(Boolean)) fs.watchFile(file, { interval: 120 }, update);
  update();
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
