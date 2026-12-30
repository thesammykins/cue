function feedback(meta, labels) {
  'use strict';
  const { family, revision, weights } = meta;
  const root = document.documentElement;
  if (root.classList.contains('sheet')) return;
  const $ = (id) => document.getElementById(id);
  const items = [...document.querySelectorAll('[data-target]')];
  const editor = $('note'),
    flag = $('flag'),
    entries = $('entries'),
    message = $('message');
  const notes = new Map(),
    storage = 'cue:' + revision;
  const key = (n) => `${n.target}/${n.px}/${n.weight}`;
  const title = (n) =>
    `${labels[n.target]} · ${n.px} px${n.weight && !n.target.startsWith('weight:') ? ' · ' + n.weight : ''}`;
  const serialize = () =>
    JSON.stringify({ format: 'cue-notes/1', family, revision, notes: [...notes.values()] });
  const draft = () => 'Cue artwork notes\n' + serialize();
  let selected,
    current,
    sending = false;

  function locate(el, event) {
    const svg = el.querySelector('svg'),
      rect = (svg || el.querySelector('span') || el).getBoundingClientRect();
    const style = getComputedStyle(el);
    const pct = (fraction) => Math.min(100, Math.max(0, Math.round(fraction * 100)));
    return {
      target: el.dataset.target,
      px: Math.round(svg ? rect.width : parseFloat(style.fontSize)),
      weight: svg || !weights.length ? null : Number(style.fontWeight),
      pin: event?.detail
        ? [pct((event.clientX - rect.left) / rect.width), pct((event.clientY - rect.top) / rect.height)]
        : null,
    };
  }
  try {
    const saved = JSON.parse(localStorage.getItem(storage));
    if (saved?.revision === revision && saved.family === family && Array.isArray(saved.notes)) {
      for (const n of saved.notes.slice(0, 500)) {
        if (
          n &&
          Object.hasOwn(labels, n.target) &&
          Number.isInteger(n.px) &&
          n.px > 0 &&
          n.px <= (n.target.startsWith('icon:') ? 96 : 256) &&
          typeof n.text === 'string' &&
          n.text.length <= 500 &&
          typeof n.change === 'boolean' &&
          (n.text.trim() || n.change) &&
          (!weights.length || n.target.startsWith('icon:')
            ? n.weight === null
            : weights.includes(n.weight)) &&
          (n.pin === null ||
            (Array.isArray(n.pin) &&
              n.pin.length === 2 &&
              n.pin.every((x) => Number.isInteger(x) && x >= 0 && x <= 100)))
        )
          notes.set(key(n), n);
      }
    }
  } catch {
    /* A sandbox can deny storage. Save notes still works. */
  }

  function refresh(changedTarget) {
    const entry = notes.get(key(current));
    $('where').textContent = title(current);
    flag.setAttribute('aria-pressed', String(!!entry?.change));
    $('clear').hidden = !entry;
    $('list').textContent = `Notes (${notes.size})`;
    $('list').setAttribute('aria-expanded', String(!entries.hidden));
    $('list').disabled = $('save').disabled = $('submit').disabled = !notes.size || sending;
    $('submit').hidden = false;
    $('copy').hidden = $('manual').hidden = true;
    for (const element of items) {
      if (changedTarget && element.dataset.target !== changedTarget) continue;
      const n = notes.size && notes.get(key(locate(element)));
      if (n) element.dataset.noted = n.change ? 'change' : 'note';
      else delete element.dataset.noted;
    }
    if (!entries.hidden) {
      entries.replaceChildren();
      for (const n of notes.values()) {
        const row = document.createElement('button');
        row.textContent = `${n.change ? 'Needs changes · ' : ''}${title(n)}${n.text ? ': ' + n.text : ''}`;
        if (n.change) row.className = 'change';
        row.onclick = () => {
          const el =
            items.find((x) => key(locate(x)) === key(n)) ||
            items.find((x) => x.dataset.target === n.target);
          select(el, n);
          el.scrollIntoView({ block: 'center' });
          editor.focus({ preventScroll: true });
        };
        entries.append(row);
      }
    }
  }
  function select(el, location) {
    if (sending) return;
    selected?.classList.remove('selected');
    selected = el;
    el.classList.add('selected');
    current = location;
    editor.value = notes.get(key(current))?.text || '';
    entries.hidden = true;
    message.textContent = '';
    refresh(current.target);
  }
  function update(change) {
    const id = key(current);
    message.textContent = '';
    if (!change && !editor.value.trim()) notes.delete(id);
    else if (notes.has(id) || notes.size < 500) notes.set(id, { ...current, text: editor.value, change });
    else {
      editor.value = '';
      message.textContent = 'Save these 500 notes before starting another review.';
    }
    if (!notes.size) entries.hidden = true;
    try {
      localStorage.setItem(storage, serialize());
    } catch {
      message.textContent = 'Storage unavailable. Save notes before leaving.';
    }
    refresh(current.target);
  }
  for (const item of items)
    item.onclick = (e) => {
      select(item, locate(item, e));
      if (item.getBoundingClientRect().bottom > document.querySelector('aside').getBoundingClientRect().top)
        item.scrollIntoView({ block: 'center' });
      if (!e.detail) editor.focus({ preventScroll: true });
    };
  editor.oninput = () => update(!!notes.get(key(current))?.change);
  flag.onclick = () => update(!notes.get(key(current))?.change);
  $('clear').onclick = () => {
    editor.value = '';
    update(false);
  };
  $('list').onclick = () => {
    entries.hidden = !entries.hidden;
    refresh();
  };
  document.onkeydown = (e) => {
    if (e.key === 'Escape') {
      editor.blur();
      select(items[0], locate(items[0]));
    }
  };
  $('save').onclick = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([serialize()], { type: 'application/json' }));
    link.download = `cue-${revision}.notes.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    $('copy').hidden = false;
  };

  function viaParent(text) {
    if (window === parent) return false;
    return new Promise((resolve) => {
      const id = 'cue-' + Date.now() + Math.random();
      const timer = setTimeout(() => finish(false), 3000);
      function finish(ok) {
        clearTimeout(timer);
        removeEventListener('message', receive);
        resolve(ok);
      }
      function receive(e) {
        const d = e.data;
        if (e.source === parent && d?.jsonrpc === '2.0' && d.id === id && ('error' in d || 'result' in d))
          finish(!d.error && !d.result?.isError);
      }
      addEventListener('message', receive);
      parent.postMessage(
        {
          jsonrpc: '2.0',
          id,
          method: 'ui/message',
          params: { role: 'user', content: [{ type: 'text', text }] },
        },
        '*',
      );
    });
  }
  $('submit').onclick = async () => {
    if (sending || !notes.size) return;
    const text = draft();
    if (text.length > 3950) {
      message.textContent = 'Too many notes for one message. Save notes and attach the file.';
      $('copy').hidden = false;
      return;
    }
    sending = true;
    entries.hidden = true;
    $('clear').disabled = flag.disabled = editor.disabled = true;
    refresh();
    let ok = false;
    try {
      const a = window.amp;
      const response =
        typeof a?.draft === 'function'
          ? await a.draft(text)
          : typeof a?.send === 'function'
            ? await a.send(text)
            : await viaParent(text);
      ok = response !== false && !response?.error && !response?.isError && !response?.result?.isError;
    } catch {
      /* Keep the draft and expose Copy on bridge failure. */
    }
    sending = false;
    $('clear').disabled = flag.disabled = editor.disabled = false;
    refresh();
    message.textContent = ok
      ? 'Added to your message box. Press Send.'
      : 'Copy your notes into the thread.';
    $('submit').hidden = true;
    $('copy').hidden = ok;
  };
  $('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(draft());
      message.textContent = 'Copied.';
    } catch {
      $('manual').hidden = false;
      $('manual').value = draft();
      $('manual').select();
    }
  };
  new ResizeObserver(([entry]) =>
    root.style.setProperty('--dock', entry.target.offsetHeight + 'px'),
  ).observe(document.querySelector('aside'));
  const last = [...notes.values()].at(-1);
  const restored = last && items.find((x) => key(locate(x)) === key(last));
  select(restored || items[0], restored ? last : locate(items[0]));
  if (notes.size) refresh();
  window.addEventListener('resize', () => {
    if (!notes.has(key(current))) current = locate(selected);
    refresh();
  });
}
