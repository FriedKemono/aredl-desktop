// The command palette in its own window (the global key). The app's page keeps the data and the search: this window shows the rows it sends back,
// and when a row is chosen the app is brought forward and runs it.
(function () {
  'use strict';
  const input = document.getElementById('palInput'), list = document.getElementById('palList');
  let items = [], sel = 0, seq = 0, timers = [];

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  async function applyTheme() {
    let t = null;
    try { t = await window.palette.theme(); } catch { t = null; }
    if (!t) return;
    document.documentElement.className = t.htmlClass || '';
    document.body.className = ((t.bodyClass || '') + ' pal-window').trim();
    Object.keys(t.vars || {}).forEach((n) => document.documentElement.style.setProperty(n, t.vars[n]));
  }
  const fit = () => window.palette.resize(Math.ceil(document.body.getBoundingClientRect().height)); // (the content, not the window: so the window can shrink too)
  function markSel() {
    list.querySelectorAll('.palette-row').forEach((r, i) => r.classList.toggle('sel', i === sel));
    const s = list.querySelector('.sel'); if (s) s.scrollIntoView({ block: 'nearest' });
  }
  function draw() {
    list.replaceChildren();
    if (!items.length) list.appendChild(el('div', 'palette-empty', input.value ? 'Nothing matches.' : 'Nothing to show yet.'));
    items.forEach((it, i) => {
      const row = el('div', 'palette-row' + (i === sel ? ' sel' : '')); row.setAttribute('role', 'option');
      row.append(el('span', 'palette-kind', it.kind), el('span', 'palette-label', it.label), el('span', 'palette-hint', it.hint || ''));
      row.addEventListener('mousemove', () => { if (sel !== i) { sel = i; markSel(); } });
      row.addEventListener('click', () => run(i));
      list.appendChild(row);
    });
    markSel();
    fit();
  }
  async function refresh(keep) {
    const mine = ++seq;
    let res = [];
    try { res = await window.palette.search(input.value); } catch { res = []; }
    if (mine !== seq) return;
    const was = keep && sel > 0 ? items[sel] : null;
    items = Array.isArray(res) ? res : [];
    const at = was ? items.findIndex((x) => x.kind === was.kind && x.label === was.label) : -1;
    sel = at >= 0 ? at : 0;
    draw();
  }
  function run(i) { if (items[i]) window.palette.run(items[i].i, input.value); }

  input.addEventListener('input', () => refresh());
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); markSel(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); markSel(); }
    else if (e.key === 'Enter' && items[sel]) { e.preventDefault(); run(sel); }
    else if (e.key === 'Tab' && items.length) { e.preventDefault(); sel = (sel + (e.shiftKey ? -1 : 1) + items.length) % items.length; markSel(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); window.palette.close(); } });

  window.palette.onShow(async () => {
    timers.forEach(clearTimeout); timers = [];
    input.value = ''; sel = 0;
    await applyTheme();
    await refresh();
    input.focus();
    // what the app was still loading arrives while this window is open
    timers = [setTimeout(() => refresh(true), 1200), setTimeout(() => refresh(true), 3500)];
  });
})();
