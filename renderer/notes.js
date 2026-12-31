// ---------------------------------------------------------------------------
// Personal list › Notes: a level from the list with free notes under it and a day counter (store 'personal-notes').
// The + adds a day and asks first when a day was already added today; the − always asks. The time of the last click is shown under the counter,
// and every click is kept in the note's click history (a History button under the counter opens it).
// Modelled on the Stats view (a button in the Personal list header toggles it; it follows the Classic / Platformer choice of the tab).
// ---------------------------------------------------------------------------
(function () {
  'use strict';
  const fx = window.fx;
  const STORE = 'personal-notes', MAX_TEXT = 20000;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const ICON_PLUS = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11"/></svg>';
  const ICON_MINUS = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4.5 10h11"/></svg>';
  const ICON_X = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/></svg>';
  const modeLabel = (m) => (m === 'platformer' ? 'Platformer' : 'Classic');
  const keyOf = (n) => `${n.mode}:${n.level_id}`;
  const isoNow = () => new Date().toISOString();

  const HIST_STEP = 20, openHist = new Map(); // note key -> how many history rows are shown (only while the page is open; not saved)
  let showArchived = false, notes = [], loaded = false, loading = null, on = false, saveTimer = null;

  function load() {
    if (loaded) return Promise.resolve();
    if (!loading) loading = window.aredl.getStore(STORE).then(v => { notes = Array.isArray(v) ? v : []; }).catch(() => { notes = []; }).then(() => { loaded = true; });
    return loading;
  }
  async function flush() {
    clearTimeout(saveTimer); saveTimer = null;
    try { await window.aredl.setStore(STORE, notes); return true; }
    catch (err) { showToast(`Couldn’t save the notes: ${errMsg(err)}`); return false; }
  }
  const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 400); };
  window.addEventListener('pagehide', () => { if (saveTimer) flush(); });

  // ---- what the cards say ----
  const sameDay = (iso) => !!iso && new Date(iso).toDateString() === new Date().toDateString();
  const two = (v) => String(v).padStart(2, '0');
  const clock = (iso) => { const d = new Date(iso); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
  const dateText = (iso) => { const d = new Date(iso); return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`; };
  const lastText = (n) => (n.lastAt ? `Last clicked: ${dateText(n.lastAt)} at ${clock(n.lastAt)} · ${formatRelativeTime(new Date(n.lastAt))}` : 'Last clicked: never');
  const liveOf = (n) => { try { return levelOf(n.mode, n.level_id); } catch { return null; } };
  const nameOf = (n) => (liveOf(n) && liveOf(n).name) || n.name || `Level ${n.level_id}`;

  function dayBox(n) {
    const box = el('div', 'pl-day-row'), pill = el('div', 'pl-day');
    const minus = el('button', 'fx-x pl-day-btn'); minus.type = 'button'; minus.dataset.day = '-1'; minus.innerHTML = ICON_MINUS; minus.setAttribute('aria-label', 'Remove a day');
    const plus = el('button', 'fx-x pl-day-btn'); plus.type = 'button'; plus.dataset.day = '1'; plus.innerHTML = ICON_PLUS; plus.setAttribute('aria-label', 'Add a day');
    minus.dataset.tip = n.days > 0 ? 'Remove a day (asks first)' : 'The counter is already at 0'; minus.disabled = n.days <= 0;
    plus.dataset.tip = sameDay(n.lastPlusAt) ? 'A day was already added today (asks first)' : 'Add a day';
    const val = el('div', 'pl-day-val'); val.append(el('span', 'pl-day-label', 'Day'), el('b', 'pl-day-num', String(n.days)));
    pill.append(minus, val, plus);
    box.append(pill, el('div', 'fx-hint pl-day-last', lastText(n)));
    const hist = Array.isArray(n.history) ? n.history : [], key = keyOf(n), shown = hist.length ? openHist.get(key) : undefined;
    const tog = el('button', 'btn small-btn pl-hist-toggle', `History (${hist.length})`); tog.type = 'button'; tog.dataset.hist = 'toggle';
    tog.disabled = !hist.length; tog.setAttribute('aria-expanded', String(shown != null));
    tog.dataset.tip = !hist.length ? 'No clicks recorded yet' : (shown != null ? 'Hide the click history' : 'Show every click of the + and −');
    box.appendChild(tog);
    if (shown != null) box.appendChild(histList(hist, shown));
    return box;
  }
  function histList(hist, shown) {
    const list = el('div', 'pl-hist'); list.setAttribute('role', 'list');
    const rows = hist.slice().reverse(); // newest first
    rows.slice(0, shown).forEach(h => {
      const r = el('div', 'pl-hist-row'); r.setAttribute('role', 'listitem');
      r.append(el('span', 'tag pl-hist-d', h.d > 0 ? '+1' : '−1'), el('b', 'pl-hist-days', `Day ${h.days}`), el('span', 'fx-hint', `${dateText(h.at)} at ${clock(h.at)} · ${formatRelativeTime(new Date(h.at))}`));
      list.appendChild(r);
    });
    if (rows.length > shown) { const more = el('button', 'btn small-btn pl-hist-more', `Show more (${rows.length - shown} left)`); more.type = 'button'; more.dataset.hist = 'more'; list.appendChild(more); }
    return list;
  }
  // redraws the counter, last-click line and history of one card; `focus` is the button to put the keyboard focus back on
  function refreshDay(key, focus) {
    const n = find(key), c = cardOf(key); if (!n || !c) return;
    const old = c.querySelector('.pl-day-row'); if (old) old.replaceWith(dayBox(n));
    if (focus) { const b = c.querySelector(focus); if (b && !b.disabled) b.focus(); }
  }
  // ---- Death Tracker: read only. It never adds a day, it just says whether the latest session has one ----
  const tracked = new Map(); // level id -> promise of the mod's data; read again each time Notes is opened
  const trackerOf = (id) => { if (!tracked.has(String(id))) tracked.set(String(id), window.aredl.dtLevel(id).catch(() => null)); return tracked.get(String(id)); };
  const lastSession = (d) => (d?.sessions || []).reduce((best, x) => ((x.last || x.start) > (best ? best.last || best.start : 0) ? x : best), null);
  const loggedOn = (n, date) => [n.lastPlusAt, ...(n.history || []).filter(h => h.d > 0).map(h => h.at)].some(at => at && new Date(at).toDateString() === date.toDateString());
  const duration = (secs) => (secs >= 3600 ? `${Math.floor(secs / 3600)}h ${Math.floor(secs / 60) % 60}m` : `${Math.floor(secs / 60)}m`);
  const stat = (label, value) => { const d = el('div', 'pl-dt-stat'); d.append(el('span', null, label), el('b', null, value)); return d; };
  const badge = (logged) => el('span', `pl-dt-badge${logged ? ' ok' : ''}`, logged ? 'Logged' : 'Not logged');
  async function paintTracker(n, into) {
    const d = await trackerOf(n.level_id), ses = lastSession(d);
    if (!d) { into.replaceChildren(); return null; }
    const at = ses ? new Date((ses.last || ses.start) * 1000) : null;
    const bests = d.general?.newBests || [], time = ses?.agg?.playtime?.general;
    into.replaceChildren(
      stat('Last session', at ? `${dateText(at)} ${clock(at)}` : 'None yet'),
      stat('Played', time ? duration(time.f0 + time.runs) : '—'),
      stat('Attempts', (d.attempts || 0).toLocaleString('en-GB')),
      stat('Best', bests.length ? `${Math.max(...bests)}%` : '—'),
      ...(at ? [badge(loggedOn(n, at))] : []),
    );
    return at ? { n, at } : null;
  }
  // the newest session of all the noted levels, above the cards
  async function paintLast(banner, results) {
    const newest = (await Promise.all(results)).filter(Boolean).sort((a, b) => b.at - a.at)[0];
    if (!banner.isConnected) return;
    if (!newest) {
      const s = await window.aredl.dtStatus().catch(() => null);
      banner.replaceChildren(...(s?.installed ? [stat('Last session', 'No sessions for these levels yet')] : [])); // without the mod there is no panel at all
      return;
    }
    banner.replaceChildren(stat('Last session', formatRelativeTime(newest.at)), stat('Level', nameOf(newest.n)), stat('When', `${dateText(newest.at)} ${clock(newest.at)}`), badge(loggedOn(newest.n, newest.at)));
  }

  function card(n) {
    const c = el('div', 'fx-stat-sec pl-note'); c.dataset.noteKey = keyOf(n);
    const head = el('div', 'pl-note-head'), a = el('a', 'level-link', nameOf(n)); a.href = '#'; a.dataset.jump = String(n.level_id);
    head.appendChild(a);
    const live = liveOf(n); if (live && live.position != null) head.appendChild(el('span', 'tag', `#${live.position}`));
    const rm = el('button', 'fx-x pl-note-remove'); rm.type = 'button'; rm.innerHTML = ICON_X; rm.setAttribute('aria-label', `Remove the notes for ${nameOf(n)}`); rm.dataset.tip = 'Remove this level from Notes'; rm.dataset.remove = '1';
    const ar = el('button', 'btn small-btn pl-note-archive', n.archived ? 'Restore' : 'Archive'); ar.type = 'button'; ar.dataset.archive = '1';
    ar.dataset.tip = n.archived ? 'Put this level back in Notes' : 'Hide this level and keep its notes, days and history';
    head.append(ar, rm);
    const ta = el('textarea', 'fx-textarea pl-note-text'); ta.rows = 4; ta.maxLength = MAX_TEXT; ta.placeholder = 'Notes…'; ta.value = n.text || ''; ta.setAttribute('aria-label', `Notes for ${nameOf(n)}`);
    c.append(head, el('div', 'pl-dt'), ta, dayBox(n));
    return c;
  }
  const find = (key) => notes.find(n => keyOf(n) === key);
  const cardOf = (key) => [...document.querySelectorAll('#plNotes .pl-note')].find(c => c.dataset.noteKey === key);

  function render() {
    const box = document.getElementById('plNotes'); if (!box) return;
    const tab = box.closest('.tab'), keep = tab ? tab.scrollTop : 0, mode = tabModes.personal;
    box.replaceChildren();
    const head = el('div', 'fx-stats-head'); head.appendChild(el('strong', null, `${modeLabel(mode)} list – notes`));
    const act = el('div', 'fx-stat-actions'), add = el('button', 'btn small-btn', '+ Add note'); add.type = 'button'; add.id = 'plNotesAdd'; act.appendChild(add); head.appendChild(act); box.appendChild(head);
    const all = notes.filter(n => n.mode === mode), archived = all.filter(n => n.archived);
    const list = all.filter(n => !n.archived).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    if (!list.length) { box.appendChild(el('div', 'state', `No ${mode === 'platformer' ? 'platformer ' : ''}notes yet. Press + Add note to choose a level, then write notes and count days under it.`)); }
    else {
      const banner = el('div', 'pl-dt pl-dt-banner'), wrap = el('div', 'pl-notes-list'), results = [];
      list.forEach(n => { const c = card(n); wrap.appendChild(c); results.push(paintTracker(n, c.querySelector('.pl-dt'))); });
      box.append(banner, wrap);
      paintLast(banner, results);
    }
    if (archived.length) {
      const tog = el('button', 'btn btn-ghost small-btn', `${showArchived ? 'Hide' : 'Show'} archived (${archived.length})`); tog.type = 'button'; tog.id = 'plNotesArchived';
      box.appendChild(tog);
      if (showArchived) {
        const wrap = el('div', 'pl-notes-list');
        archived.forEach(n => { const c = card(n); wrap.appendChild(c); paintTracker(n, c.querySelector('.pl-dt')); });
        box.appendChild(wrap);
      }
    }
    if (tab) tab.scrollTop = keep;
  }

  // ---- actions ----
  async function addLevel() {
    const mode = tabModes.personal;
    const l = await fx.pickLevel({ title: `Add a ${modeLabel(mode).toLowerCase()} level to Notes`, mode });
    if (!l) return;
    await load();
    const existing = notes.find(n => n.mode === mode && String(n.level_id) === String(l.level_id));
    if (existing && existing.archived) { await setArchived(keyOf(existing), false); return; }
    if (existing) { showToast(`“${nameOf(existing)}” is already in Notes`); const c = cardOf(keyOf(existing)); if (c) c.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    const at = isoNow();
    notes.push({ level_id: l.level_id, mode, name: l.name || '', text: '', days: 0, lastAt: null, lastPlusAt: null, history: [], createdAt: at, updatedAt: at });
    await flush(); render();
    const c = cardOf(`${mode}:${l.level_id}`); if (c) { c.scrollIntoView({ block: 'center' }); const t = c.querySelector('textarea'); if (t) t.focus(); }
  }
  async function setArchived(key, value) {
    const n = find(key); if (!n) return;
    if (value) n.archived = true; else delete n.archived;
    n.updatedAt = isoNow(); await flush(); render();
    showToast(value ? `Archived “${nameOf(n)}”` : `Restored “${nameOf(n)}”`);
  }
  async function removeNote(key) {
    const n = find(key); if (!n) return;
    const ok = await fx.confirm({ title: 'Remove from Notes?', body: `The notes, the day counter and the click history for “${nameOf(n)}” will be deleted. This can’t be undone. To keep them, cancel and use Archive instead.`, confirmLabel: 'Remove', danger: true });
    if (!ok) return;
    notes = notes.filter(x => keyOf(x) !== key); openHist.delete(key); await flush(); render();
  }
  async function bump(key, dir) {
    let n = find(key); if (!n) return;
    if (dir > 0) {
      if (sameDay(n.lastPlusAt)) {
        const ok = await fx.confirm({ title: 'Already added today', body: `A day was already added to “${nameOf(n)}” today at ${clock(n.lastPlusAt)}. Add another one?`, confirmLabel: 'Add a day' });
        if (!ok) return;
      }
      n = find(key); if (!n) return;
      const at = isoNow(); n.days = Math.min(99999, (n.days || 0) + 1); n.lastPlusAt = n.lastAt = at; Pure.addNoteClick(n, 1, at);
    } else {
      if (n.days <= 0) return;
      const ok = await fx.confirm({ title: 'Remove a day?', body: `Take one day off “${nameOf(n)}”? The counter goes from ${n.days} to ${n.days - 1}.`, confirmLabel: 'Remove a day' });
      if (!ok) return;
      n = find(key); if (!n || n.days <= 0) return;
      const at = isoNow(); n.days -= 1; n.lastAt = at; Pure.addNoteClick(n, -1, at);
    }
    n.updatedAt = isoNow();
    await flush();
    refreshDay(key);
    const banner = document.querySelector('#plNotes .pl-dt-banner'), c = cardOf(key); // "Logged" may have changed
    if (c && banner) { await paintTracker(n, c.querySelector('.pl-dt')); paintLast(banner, notes.filter(x => x.mode === tabModes.personal && !x.archived).map(x => paintTracker(x, cardOf(keyOf(x))?.querySelector('.pl-dt') || el('div')))); }
  }

  fx.showNotes = function showNotes(want) {
    on = want !== false && (want === true || !on);
    if (on && fx.showStats) fx.showStats(false);
    document.getElementById('tab-personal').classList.toggle('notes-mode', on);
    document.getElementById('plNotes').hidden = !on;
    document.getElementById('plNotesBtn').classList.toggle('active', on);
    if (on) { tracked.clear(); load().then(() => { if (on) render(); }); }
  };
  document.getElementById('plNotesBtn').addEventListener('click', () => fx.showNotes());
  document.getElementById('plListBtn').addEventListener('click', () => { fx.showNotes(false); fx.showStats(false); });

  const box = document.getElementById('plNotes');
  box.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t || !box.contains(t)) return;
    const c = t.closest('.pl-note');
    if (t.id === 'plNotesAdd') addLevel();
    else if (t.id === 'plNotesArchived') { showArchived = !showArchived; render(); }
    else if (c && t.dataset.archive) setArchived(c.dataset.noteKey, !find(c.dataset.noteKey)?.archived);
    else if (c && t.dataset.remove) removeNote(c.dataset.noteKey);
    else if (c && t.dataset.day && !t.disabled) bump(c.dataset.noteKey, Number(t.dataset.day));
    else if (c && t.dataset.hist && !t.disabled) {
      const key = c.dataset.noteKey;
      if (t.dataset.hist === 'toggle') { if (openHist.has(key)) openHist.delete(key); else openHist.set(key, HIST_STEP); refreshDay(key, '.pl-hist-toggle'); }
      else { openHist.set(key, (openHist.get(key) || HIST_STEP) + HIST_STEP); refreshDay(key, '.pl-hist-more'); }
    }
  });
  box.addEventListener('input', (e) => {
    const ta = e.target.closest('.pl-note-text'), c = ta && ta.closest('.pl-note'), n = c && find(c.dataset.noteKey);
    if (!n) return;
    n.text = ta.value.slice(0, MAX_TEXT); n.updatedAt = isoNow(); saveSoon();
  });
  box.addEventListener('focusout', (e) => { if (e.target.closest && e.target.closest('.pl-note-text') && saveTimer) flush(); });

  // the Classic / Platformer choice of the tab, and a list that finished loading, redraw the notes like they redraw the stats
  const baseRenderPersonal = renderPersonal;
  renderPersonal = function () { baseRenderPersonal.apply(this, arguments); if (on && loaded && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('#plNotes'))) render(); }; // eslint-disable-line no-global-assign
})();
