'use strict';

const { createHash } = require('node:crypto');
const Ink = require('./ink.js');

const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const code = (ch) => 'U+' + ch.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase();
const scales = [14, 21, 28];

// Order matters: the first icons also appear at the top of the specimen.
function revision(project) {
  return createHash('sha256').update(JSON.stringify(project)).digest('hex').slice(0, 20);
}

function readProject(text) {
  // Read data, never the page's scripts. A saved proof is itself a source file.
  const embedded = text.match(/<script type="application\/json" id="cue-project">([^<]+)<\/script>/);
  if (!embedded && text.trimStart().startsWith('<'))
    throw Error('No Cue project in this HTML. Use the original project.json.');
  const project = JSON.parse(embedded ? embedded[1] : text);
  Ink.validate(project);
  return project;
}

function edit(base, patch) {
  if (!object(patch) || !Object.keys(patch).length) throw Error('Supply an add or replace patch.');
  const project = structuredClone(base);
  for (const [action, groups] of Object.entries(patch)) {
    if (action === 'kerning') {
      project.kerning = groups;
      continue;
    }
    if (!['add', 'replace'].includes(action) || !object(groups) || !Object.keys(groups).length)
      throw Error('Use add, replace or kerning.');
    for (const [group, entries] of Object.entries(groups)) {
      if (!['glyphs', 'icons'].includes(group) || !object(entries) || !Object.keys(entries).length)
        throw Error('Use glyphs or icons.');
      for (const [key, value] of Object.entries(entries)) {
        const exists = Object.hasOwn(project[group], key);
        if (exists !== (action === 'replace'))
          throw Error(`${group}/${key}: ${exists ? 'already exists, use replace' : 'missing, use add'}.`);
        Object.defineProperty(project[group], key, {
          value,
          enumerable: true,
          configurable: true,
          writable: true,
        });
      }
    }
  }
  Ink.validate(project);
  return project;
}

function summary(p) {
  return {
    family: p.family,
    ...(p.publication && { publication: p.publication }),
    revision: revision(p),
    characters: Object.keys(p.glyphs).length,
    weights: Object.keys(p.glyphs).length ? Object.keys(Ink.weights).map(Number) : [],
    kernPairs: Ink.pairs(p).size,
    icons: Object.keys(p.icons).length,
  };
}

function targets(p) {
  const list = new Map([['family', { label: p.family }]]);
  for (const key of Object.keys(p.glyphs)) {
    if (key.trim())
      list.set('glyph:' + code(key), { label: `${key} · ${code(key)}`, group: 'glyphs', key });
  }
  for (const [key, entry] of Object.entries(p.icons))
    list.set('icon:' + key, { label: entry.label, group: 'icons', key });
  if (Object.keys(p.glyphs).length) {
    for (const w of Object.keys(Ink.weights)) list.set('weight:' + w, { label: `Weight ${w}` });
    for (const size of scales) list.set('sample:' + size, { label: `Text at ${size} px` });
    list.set('fallback', { label: 'Script fallback' });
  }
  return list;
}

function inspect(project, target, text) {
  const result = summary(project);
  if (text !== undefined) {
    const chars = [...text.normalize('NFC')];
    result.fallback = [...new Set(chars)].filter((ch) => !Object.hasOwn(project.glyphs, ch));
    const pairs = Ink.pairs(project);
    const adjacent = new Set(chars.slice(1).map((right, i) => chars[i] + right));
    result.adjustments = Object.fromEntries(
      [...adjacent].filter((k) => pairs.has(k)).map((k) => [k, pairs.get(k)]),
    );
  }
  if (target) {
    const info = targets(project).get(target);
    if (!info) throw Error('Unknown target. Inspect without a target to list glyphs and icon IDs.');
    result.target = { id: target, ...info };
    if (info.group) result.drawing = project[info.group][info.key];
  } else {
    result.glyphs = Object.keys(project.glyphs).join('');
    result.iconIds = Object.keys(project.icons);
  }
  return result;
}

function readNotes(project, text) {
  const notes = JSON.parse(text.trim().replace(/^Cue artwork notes\s*\n/, ''));
  if (
    notes?.format !== 'cue-notes/1' ||
    !Array.isArray(notes.notes) ||
    !notes.notes.length ||
    notes.notes.length > 500
  ) {
    throw Error('Expected 1 to 500 notes in a cue-notes/1 file or message.');
  }
  if (notes.revision !== revision(project) || notes.family !== project.family) {
    throw Error(
      `Notes belong to another revision. Use the reviewed HTML or its exact project.json (current: ${revision(project)}).`,
    );
  }
  const index = targets(project);
  const entries = notes.notes.map((n) => {
    if (!object(n) || !index.has(n.target))
      throw Error('Unknown note target. Use the target in the original review.');
    const { target, change, text, px, weight, pin } = n;
    if (
      typeof text !== 'string' ||
      text.length > 500 ||
      typeof change !== 'boolean' ||
      (!change && !text.trim())
    ) {
      throw Error('Each note needs text (up to 500 characters) or a change flag.');
    }
    const icon = index.get(target).group === 'icons';
    const hasFont = !icon && index.has('weight:400');
    const validWeight = hasFont
      ? Number.isInteger(weight) && Object.hasOwn(Ink.weights, weight)
      : weight === null;
    if (!Number.isInteger(px) || px < 1 || px > (icon ? 96 : 256) || !validWeight) {
      throw Error('Invalid rendered size or weight.');
    }
    if (
      pin !== null &&
      !(
        Array.isArray(pin) &&
        pin.length === 2 &&
        pin.every((v) => Number.isInteger(v) && v >= 0 && v <= 100)
      )
    ) {
      throw Error('Use a pin in percent [x,y] or null for keyboard selection.');
    }
    return { target, ...index.get(target), change, text, px, weight, pin };
  });
  return {
    family: project.family,
    revision: notes.revision,
    changesRequired: entries.filter((n) => n.change).length,
    notes: entries,
  };
}

// A comparison carries the previous round. Never apply it as new feedback.
function history(source, project) {
  const embedded = source.match(/<script type="application\/json" id="cue-history">([^<]+)<\/script>/);
  if (!embedded)
    throw Error('Pass saved notes or feedback. Only a comparison review includes prior notes.');
  const { base, feedback } = JSON.parse(embedded[1]);
  Ink.validate(base);
  if (base.family !== project.family) throw Error('Review history belongs to another family.');
  return {
    historical: true,
    currentRevision: revision(project),
    ...readNotes(base, JSON.stringify(feedback)),
  };
}

module.exports = { readProject, edit, summary, inspect, targets, readNotes, history, scales, code };
