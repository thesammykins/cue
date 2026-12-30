'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { gzipSync } = require('node:zlib');
const Ink = require('./ink.js');
const { summary, targets, scales, code } = require('./project.js');
const read = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8');
const esc = Ink.escape;
const json = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');

// Only explicit portable builds carry executable source. Never sweep a working directory into a review.
function kit(files) {
  const archive = { ...files };
  for (const file of [
    'SKILL.md',
    'references/drawing.md',
    'references/proofing.md',
    'references/mono.md',
    'LICENSE',
    ...[
      'cli.js',
      'ink.js',
      'project.js',
      'review.js',
      'review.css',
      'feedback.js',
      'verify.js',
      'alignment.js',
      'merge.py',
      'variable.py',
      'quality.py',
      'mono-requirements.txt',
      'calibrate.js',
      'strokes.js',
      'pixels.js',
      'mcp.js',
      'package.json',
    ].map((name) => 'scripts/' + name),
  ])
    archive['authoring-cue/' + file] = read('../' + file);
  const data = gzipSync(Ink.zip(archive), { level: 9 }).toString('base64');
  return `<script type="application/octet-stream" id="cue-kit">${data.match(/.{1,160}/g).join('\n')}</script>`;
}

function fontCSS(project, files, face) {
  return summary(project)
    .weights.map((w) => {
      const bytes = files ? files[Ink.fontFile(project, w)] : Ink.font(project, w);
      return `@font-face{font-family:${face};font-weight:${w};src:url(data:font/ttf;base64,${Buffer.from(bytes).toString('base64')})}`;
    })
    .join('\n');
}

// A caps-only drawing must not show a single initial followed by a different face.
function headline({ family, glyphs }) {
  const name = [family, family.toUpperCase(), family.toLowerCase()].find((s) =>
    [...s].every((ch) => Object.hasOwn(glyphs, ch)),
  );
  return name ? esc(name) : `<span style="font-family:system-ui">${esc(family)}</span>`;
}

function review(project, files, { notes, base, portable }) {
  const meta = summary(project),
    index = targets(project);
  const keys = Object.keys(project.glyphs)
    .sort()
    .filter((k) => k.trim());
  const icons = Object.keys(project.icons);
  const sample = esc(project.sample || keys.slice(0, 22).join(''));
  const label = esc(project.family);
  const fallback =
    '<bdi lang="ja">東京</bdi> · <bdi lang="ar">العربية</bdi> · <bdi lang="uk">Україна</bdi> · <bdi lang="hi">हिन्दी</bdi> · <bdi lang="ko">한국어</bdi>';
  const select = (id, body, style, other = '') =>
    `<button type="button" class="${style}" data-target="${id}" aria-label="Annotate ${esc(index.get(id).label)}" ${other}>${body}</button>`;
  const symbol = (key, size) =>
    select('icon:' + key, files[`svg/${key}.svg`], 'symbol', `style="--size:${size}px" data-px="${size}"`);
  const stats = [
    meta.characters && `${meta.characters} characters`,
    meta.weights.length && `${meta.weights.length} weights`,
    meta.icons && `${meta.icons} icon${meta.icons === 1 ? '' : 's'}`,
  ].filter(Boolean);
  const button = (id, text, className = '') =>
    `<button id="${id}" class="${className}" type="button">${text}</button>`;
  const history = notes
    ? `<script type="application/json" id="cue-history">${json({ base, feedback: { format: 'cue-notes/1', ...notes } })}</script>`
    : '';
  const comparisons = notes
    ? notes.notes
        .map((n) => {
          const picture = (p) => {
            if (n.group === 'icons') return Ink.svg(p.icons[n.key]);
            if (n.group === 'glyphs') return esc(n.key);
            if (n.target === 'family') return headline(p);
            if (n.target === 'fallback') return fallback;
            return sample;
          };
          const details = `${esc(n.label)} · ${n.px} px${n.weight ? ' · ' + n.weight : ''}`;
          // Keep the original size beside an enlarged detail. Notes on the detail use its own size.
          const comparison = (before) => {
            const art = picture(before ? base : project);
            const view = (size) => {
              const style = `style="--size:${size}px"`;
              return before
                ? `<span class="previous" ${style}>${art}</span>`
                : select(n.target, art, 'revised', style);
            };
            const closeup = n.group && n.px < 44 ? view(56) : '';
            return `<div><small>${before ? 'Before' : 'Now'}</small><div class="detail">${view(n.px)}${closeup}</div></div>`;
          };
          return `<article><h3>${details}</h3><p>${n.change ? 'Change requested' : 'Note'}${n.text ? ' · ' + esc(n.text) : ''}</p>
      <div class="pair" style="font-weight:${n.weight || 500}">${comparison(true)}${comparison(false)}</div></article>`;
        })
        .join('')
    : '';
  const help = portable
    ? `
Offline agent bundle: in an empty directory with this file saved as index.html, run:
node -e 'const s=require("node:fs").readFileSync("index.html","utf8").match(/id="cue-kit">([A-Za-z0-9+\\/=\\s]+)</)[1];require("node:fs").writeFileSync("cue.zip",require("node:zlib").gunzipSync(Buffer.from(s,"base64")),{flag:"wx"})'
unzip -q cue.zip
Read authoring-cue/SKILL.md. Run node authoring-cue/scripts/cli.js build project.json rebuilt${files['inspection.json'] ? ' --inspection inspection.json' : ''}`
    : '';
  return `<!doctype html><html lang="en"><head>
<!-- Cue artwork review. The cue-project JSON below is the editable source.
Use node authoring-cue/scripts/cli.js notes index.html notes.json with the reviewer's saved notes.${help}
-->
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${label} · Cue review</title>
<script type="application/json" id="cue-project">${json(project)}</script>${history}
<style>${fontCSS(project, files, 'Artwork')}${comparisons ? fontCSS(base, null, 'Original') : ''}\n${read('review.css')}</style>
<script>if(location.search==='?sheet')document.documentElement.classList.add('sheet')</script>
</head><body><main>
<header><div class="meta"><span>Cue</span><span>${stats.join(' · ')}</span></div>
<h1>${select('family', headline(project), 'name')}</h1>
${
  icons.length
    ? `<div class="lead">${icons
        .slice(0, 6)
        .map((key) => symbol(key, 32))
        .join('')}</div>`
    : ''
}</header>
${comparisons ? `<section id="changes"><h2>Previous feedback</h2>${comparisons}</section>` : ''}
${
  keys.length
    ? `<section id="weights"><h2>Weights</h2>${meta.weights
        .map((w) =>
          select(
            `weight:${w}`,
            `<small>${w}</small><span>${sample}</span>`,
            'line',
            `style="font-weight:${w}"`,
          ),
        )
        .join('')}</section>`
    : ''
}
${
  icons.length
    ? `<section id="icons"><h2>Icons <small>18 and 32 px</small></h2>
<div class="icons">${icons.map((key) => `<div class="cell"><div>${symbol(key, 18)}${symbol(key, 32)}</div><small>${esc(project.icons[key].label)}</small></div>`).join('')}</div></section>`
    : ''
}
${
  keys.length
    ? `<section id="glyphs"><h2>Characters</h2><div class="glyphs">${keys.map((ch) => select('glyph:' + code(ch), esc(ch), 'glyph')).join('')}</div></section>
<section id="scale"><h2>Text scaling</h2>${scales.map((px) => select(`sample:${px}`, `<small>${Math.round((px / scales[0]) * 100)}%</small><span>${sample}</span>`, 'line', `style="font-size:${px}px"`)).join('')}</section>
<section id="scripts"><h2>Script fallback</h2>${select('fallback', fallback, 'fallback')}</section>`
    : ''
}
</main>
<aside aria-label="Artwork notes"><div class="composer">
<div class="controls"><label for="note" id="where">${label}</label>${button('clear', 'Clear')}${button('list', 'Notes')} </div>
<div id="entries" hidden></div>
<div class="controls edit"><input id="note" placeholder="Add a note" maxlength="500" autocomplete="off"><button type="button" id="flag" aria-pressed="false">Needs changes</button>${button('save', 'Save notes')}${button('submit', 'Submit', 'primary')}</div>
<div class="controls"><span id="message" role="status"></span><button id="copy" hidden>Copy</button></div><textarea hidden id="manual" readonly aria-label="Copy feedback"></textarea>
</div></aside>
<script>(${read('feedback.js')})(${json(meta)},${json(Object.fromEntries([...index].map(([id, x]) => [id, x.label])))})</script>
${portable ? kit(files) : ''}</body></html>\n`;
}

module.exports = review;
