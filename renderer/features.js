// ---------------------------------------------------------------------------
// Extra features, built on top of app.js (which loads first, so everything in it - $, state, levelsOf, showTab... - is
// available here):
//   * command palette (Ctrl/Cmd+K)        * "pick a level for me"          * points / rank "what if"
//   * stats for the personal list         * saved filters + EDEL range     * custom lists
//   * song names across the app           * the sync-folder settings
// ---------------------------------------------------------------------------
(function () {
  'use strict';
  const fx = (window.fx = {});

  // ---- tiny helpers --------------------------------------------------------
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
  const mouse = { x: 240, y: 200 };
  document.addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; }, { passive: true });
  const ICON_X = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/></svg>';
  const ICON_DL = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3.5v9M6.5 9.5L10 13l3.5-3.5M4 16.5h12"/></svg>';
  const ICON_PLAY = '<svg viewBox="0 0 20 20" fill="currentColor"><path d="M6.5 4.2v11.6a.6.6 0 0 0 .92.5l9-5.8a.6.6 0 0 0 0-1l-9-5.8a.6.6 0 0 0-.92.5z"/></svg>';
  const ICON_STOP = '<svg viewBox="0 0 20 20" fill="currentColor"><rect x="5" y="5" width="10" height="10" rx="1.8"/></svg>';
  const ICON_INFO = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10" cy="10" r="7.5"/><path d="M10 9.2v4.6"/><circle cx="10" cy="6.4" r=".5" fill="currentColor"/></svg>';
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const num = (v) => { const n = Number(v); return v === '' || v == null || !Number.isFinite(n) ? null : n; };
  async function bothLevels() { try { await Promise.all(MODES.map(m => ensureLevels(m))); } catch { /* use what is loaded */ } }
  const modeLabel = (m) => (m === 'platformer' ? 'Platformer' : 'Classic');
  const pts = (raw) => (raw == null ? '—' : Number(raw / 10).toLocaleString(undefined, { maximumFractionDigits: 1 }));

  // ---- a modal window (one at a time) -----------------------------------------
  let current = null;
  function openModal({ title, wide = false, onClose, persistent = false } = {}) {
    if (current) current.close();
    const overlay = el('div', 'fx-overlay');
    const box = el('div', 'fx-modal' + (wide ? ' wide' : ''));
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', title);
    const head = el('div', 'fx-head');
    head.appendChild(el('strong', null, title));
    const x = el('button', 'fx-x'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.innerHTML = ICON_X;
    head.appendChild(x);
    const body = el('div', 'fx-body');
    box.append(head, body); overlay.appendChild(box); document.body.appendChild(overlay);
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    let closed = false;
    function close() {
      if (closed) return; closed = true;
      document.removeEventListener('keydown', onKey, true);
      if (current === handle) current = null;
      overlay.classList.add('closing'); // fades out, then goes
      setTimeout(() => overlay.remove(), 150);
      if (onClose) onClose();
    }
    document.addEventListener('keydown', onKey, true);
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay && !persistent) close(); });
    // dropdowns inside popups use the app's own dropdown look
    new MutationObserver(() => body.querySelectorAll('select.fx-select:not([data-dd])').forEach(s => { if (s.parentNode) enhanceSelect(s); })).observe(body, { childList: true, subtree: true });
    x.addEventListener('click', close);
    const handle = { overlay, box, body, close };
    current = handle;
    return handle;
  }
  fx.closeModal = () => { if (current) current.close(); };
  // A window to choose one level from the lists (by name, position or ID); resolves with the level, or null
  fx.pickLevel = function pickLevel({ title = 'Choose a level', mode = null } = {}) { // mode: only that list's levels (both lists when left out)
    return new Promise((resolve) => {
      let picked = null;
      const m = openModal({ title, onClose: () => resolve(picked) });
      const input = el('input', 'fx-input'); input.type = 'text'; input.placeholder = 'Search by name, position or ID…'; input.setAttribute('aria-label', 'Search levels');
      const list = el('div', 'fx-pick-list'); m.body.append(input, list);
      const pool = () => (mode ? [...levelsOf(mode)] : [...levelsOf('classic'), ...levelsOf('platformer')]);
      const draw = () => {
        const q = input.value.trim().toLowerCase(), all = pool();
        if (!all.length) { list.replaceChildren(el('div', 'dim', 'The level list hasn’t loaded yet.')); return; }
        const hits = (q ? all.filter(l => (l.name || '').toLowerCase().includes(q) || String(l.level_id).includes(q) || (l.position != null && `#${l.position}` === q)) : all).slice(0, 40);
        list.replaceChildren(...(hits.length ? hits.map(l => {
          const b = el('button', 'pl-result'); b.type = 'button';
          b.append(el('span', 'pos', l.position != null ? `#${l.position}` : '—'), el('span', 'nm', l.name || '—'), el('span', 'id', String(l.level_id)));
          b.addEventListener('click', () => { picked = l; m.close(); });
          return b;
        }) : [el('div', 'dim', 'No level matches that.')]));
      };
      input.addEventListener('input', draw); draw(); setTimeout(() => input.focus(), 30);
      Promise.all((mode ? [mode] : ['classic', 'platformer']).map(m => ensureLevels(m))).then(() => { if (list.isConnected) draw(); }).catch(() => {});
    });
  };
  fx.openModal = openModal;

  // ---- Submit a record (Submissions tab, palette) -------------------------------------------------------------------------
  // The form of aredl.net’s record submission in a window. Checked by Pure.checkSubmission (the main process checks it again) and
  // sent with POST /{aredl|arepl}/submissions; the request shows in Settings › Request log like every other one.
  const CHEVRON = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l5 5 5-5"/></svg>';
  const GUIDELINES_URL = 'https://aredl.net/guidelines';
  fx.openSubmitRecord = function openSubmitRecord() {
    if (!state.signedIn) { showToast('Sign in from Settings to submit a record.'); return; }
    const f = { mode: tabModes.submissions === 'platformer' ? 'platformer' : 'classic', level: null };
    let sending = false, closeMenu = () => {};
    const m = openModal({ title: 'Record submission', wide: true, persistent: true, onClose: () => closeMenu() });
    const fields = {}; // name -> { input, label } (for the error mark)

    // how many submissions are waiting (asked once a minute at most per list, and logged like every request)
    const queueLine = el('div', 'fx-note small sub-queue'); queueLine.hidden = true;
    const queueCache = fx.submitQueueCache || (fx.submitQueueCache = new Map());
    const paintQueue = async () => {
      const mode = f.mode, hit = queueCache.get(mode);
      queueLine.hidden = true;
      let n = hit && Date.now() - hit.t < 60000 ? hit.n : undefined;
      if (n === undefined) {
        try { n = Pure.queueTotal(await window.aredl.getSubmissionsQueue(mode)); } catch { n = null; }
        queueCache.set(mode, { t: Date.now(), n });
      }
      if (mode !== f.mode || !queueLine.isConnected || n == null) return;
      queueLine.textContent = `There ${n === 1 ? 'is' : 'are'} currently ${n.toLocaleString('en-US')} ${n === 1 ? 'submission' : 'submissions'} in the queue.`;
      queueLine.hidden = false;
    };
    // Classic / Platformer
    const bar = el('div', 'fx-listbar'); bar.setAttribute('role', 'tablist');
    const chips = MODES.map(md => {
      const b = el('button', 'fx-listchip', modeLabel(md)); b.type = 'button'; b.setAttribute('role', 'tab');
      b.addEventListener('click', () => { if (sending || f.mode === md) return; f.mode = md; f.level = null; closeMenu(); paintMode(); paintLevel(); clearError(); paintQueue(); });
      bar.appendChild(b); return b;
    });
    const paintMode = () => chips.forEach((b, i) => { const on = MODES[i] === f.mode; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });

    const form = el('div', 'fx-form sub-form');
    const field = (name, label, required, wide, control) => {
      const row = el('div', 'fx-field' + (wide ? ' wide' : ''));
      const lab = el('span', 'fx-label', label);
      if (required) { const star = el('span', 'fx-req', '*'); star.setAttribute('aria-hidden', 'true'); lab.appendChild(star); }
      row.append(lab, control); form.appendChild(row);
      fields[name] = { control };
      return row;
    };
    const text = (name, ph, label, required, wide, mode) => {
      const inp = el('input', 'fx-input'); inp.type = 'text'; inp.placeholder = ph; inp.autocomplete = 'off'; inp.spellcheck = false;
      inp.setAttribute('aria-label', label); if (required) inp.setAttribute('aria-required', 'true');
      if (mode) inp.inputMode = mode;
      inp.addEventListener('input', clearError);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
      field(name, label, required, wide, inp); return inp;
    };
    const choice = (name, label, ph, options, wide) => {
      const sel = el('select', 'fx-select'); sel.setAttribute('aria-label', label); sel.setAttribute('aria-required', 'true');
      const first = el('option', null, ph); first.value = ''; first.hidden = true; first.selected = true; sel.appendChild(first); // the placeholder cannot be picked again
      options.forEach(o => { const opt = el('option', null, o); opt.value = o; sel.appendChild(opt); });
      sel.addEventListener('change', clearError);
      field(name, label, true, wide, sel); return sel;
    };

    // Level: a dropdown with a search box (the list of the chosen tab)
    const levelWrap = el('div', 'dd');
    const levelBtn = el('button', 'dd-btn'); levelBtn.type = 'button'; levelBtn.setAttribute('aria-haspopup', 'listbox'); levelBtn.setAttribute('aria-label', 'Level'); levelBtn.setAttribute('aria-required', 'true');
    levelBtn.innerHTML = `<span class="dd-label"></span>${CHEVRON}`;
    levelWrap.appendChild(levelBtn);
    const levelLabel = levelBtn.querySelector('.dd-label');
    const paintLevel = () => { levelLabel.textContent = f.level ? `${f.level.position != null ? `#${f.level.position}  ` : ''}${f.level.name || f.level.level_id}` : 'Select a level'; levelLabel.classList.toggle('placeholder', !f.level); };
    field('level', 'Level', true, true, levelWrap);
    fields.level.control = levelBtn; // (the error mark goes on the button)

    const video = text('video', 'Video link to your completion', 'Completion link', true, true);
    const device = choice('device', 'Device', 'Select a device', ['PC', 'Mobile']);
    const modMenu = choice('modMenu', 'Mod menu', 'Select a mod menu', Pure.MOD_MENUS);
    const customId = text('customId', 'ID of the level copy used', 'Custom ID', false, false, 'numeric');
    const rawUrl = text('rawUrl', 'Link to your raw footage', 'Raw footage', false, false);
    const notes = text('notes', 'Anything you’d like the staff to know', 'Additional notes', false, true);
    notes.maxLength = Pure.SUBMISSION_LIMITS.notes;

    // the level list
    levelBtn.addEventListener('click', () => (menu ? closeMenu() : openMenu()));
    let menu = null, menuCleanup = null;
    function openMenu() {
      if (sending) return;
      menu = el('div', 'dd-menu sub-level-menu');
      const search = el('input', 'fx-input'); search.type = 'text'; search.placeholder = 'Search by name, position or ID…'; search.autocomplete = 'off'; search.spellcheck = false; search.setAttribute('aria-label', 'Search levels');
      const list = el('div', 'sub-level-list'); list.setAttribute('role', 'listbox');
      const more = el('div', 'fx-hint sub-level-more');
      menu.append(search, list, more);
      const draw = () => {
        const q = search.value.trim().toLowerCase().replace(/^#/, ''), all = levelsOf(f.mode);
        if (!all.length) { list.replaceChildren(el('div', 'dim sub-level-empty', 'The level list hasn’t loaded yet.')); more.textContent = ''; return; }
        const hits = q ? all.filter(l => (l.name || '').toLowerCase().includes(q) || String(l.level_id).includes(q) || (l.position != null && String(l.position) === q)) : all;
        const shown = hits.slice(0, 50);
        list.replaceChildren(...(shown.length ? shown.map(l => {
          const b = el('button', 'pl-result' + (f.level && f.level.id === l.id ? ' selected' : '')); b.type = 'button'; b.setAttribute('role', 'option');
          b.append(el('span', 'pos', l.position != null ? `#${l.position}` : '—'), el('span', 'nm', l.name || '—'), el('span', 'id', String(l.level_id)));
          b.addEventListener('click', () => { f.level = l; paintLevel(); clearError(); closeMenu(); video.focus(); });
          return b;
        }) : [el('div', 'dim sub-level-empty', 'No level matches that.')]));
        more.textContent = hits.length > shown.length ? `Showing ${shown.length} of ${hits.length.toLocaleString()} levels. Type to narrow it down.` : '';
      };
      search.addEventListener('input', draw);
      search.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); const first = list.querySelector('.pl-result'); if (first) first.click(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); const first = list.querySelector('.pl-result'); if (first) first.focus(); }
      });
      list.addEventListener('keydown', (e) => {
        const items = [...list.querySelectorAll('.pl-result')], i = items.indexOf(document.activeElement);
        if (e.key === 'ArrowDown' && i >= 0) { e.preventDefault(); (items[i + 1] || items[i]).focus(); }
        else if (e.key === 'ArrowUp' && i >= 0) { e.preventDefault(); (items[i - 1] || search).focus(); }
      });
      document.body.appendChild(menu);
      levelBtn.classList.add('open');
      const r = levelBtn.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight, PAD = 10;
      menu.style.width = Math.min(Math.max(r.width, 360), vw - 2 * PAD) + 'px';
      draw();
      const below = vh - r.bottom - PAD - 6, above = r.top - PAD - 6, flip = below < 260 && above > below;
      menu.style.maxHeight = Math.max(160, Math.min(380, flip ? above : below)) + 'px';
      const mh = menu.offsetHeight;
      menu.classList.toggle('up', flip);
      menu.style.left = Math.min(Math.max(r.left, PAD), Math.max(PAD, vw - menu.offsetWidth - PAD)) + 'px';
      menu.style.top = Math.min(Math.max(flip ? r.top - mh - 6 : r.bottom + 6, PAD), Math.max(PAD, vh - mh - PAD)) + 'px';
      const outside = (e) => { if (menu && !menu.contains(e.target) && !levelBtn.contains(e.target)) closeMenu(); };
      const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); levelBtn.focus(); } }; // Esc closes the list, not the window
      document.addEventListener('mousedown', outside, true);
      window.addEventListener('keydown', onKey, true); // (the window sees the key before the modal’s own handler on the document)
      window.addEventListener('blur', closeMenu); window.addEventListener('resize', closeMenu);
      menuCleanup = () => { document.removeEventListener('mousedown', outside, true); window.removeEventListener('keydown', onKey, true); window.removeEventListener('blur', closeMenu); window.removeEventListener('resize', closeMenu); };
      if (!levelsOf(f.mode).length) ensureLevels(f.mode).then(() => { if (menu) draw(); }).catch(() => {});
      setTimeout(() => search.focus(), 20);
    }
    closeMenu = () => {
      if (!menu) return;
      const gone = menu; menu = null; levelBtn.classList.remove('open');
      if (menuCleanup) { menuCleanup(); menuCleanup = null; }
      gone.classList.add('closing'); setTimeout(() => gone.remove(), 140);
    };

    // errors and sending
    const err = el('div', 'sub-err'); err.setAttribute('role', 'alert'); err.hidden = true;
    function clearError() {
      err.hidden = true; err.textContent = '';
      Object.values(fields).forEach(x => x.control.classList.remove('bad'));
      form.querySelectorAll('.dd-btn.bad').forEach(b => b.classList.remove('bad'));
    }
    function showError(field, msg) {
      clearError();
      const c = fields[field] && fields[field].control;
      if (c) { c.classList.add('bad'); const dd = c.closest('.dd'); if (dd) dd.querySelector('.dd-btn').classList.add('bad'); if (!dd) c.focus(); }
      err.textContent = msg; err.hidden = false;
    }
    const guide = el('div', 'fx-hint sub-guide');
    guide.append('By submitting this record, you acknowledge that it follows the ');
    const link = el('a', null, 'submission guidelines'); link.href = GUIDELINES_URL; link.target = '_blank'; link.rel = 'noopener noreferrer';
    guide.append(link, '.');

    const actions = el('div', 'fx-row');
    const submit = el('button', 'btn small-btn', 'Submit record'); submit.type = 'button';
    const cancel = el('button', 'btn btn-ghost small-btn', 'Cancel'); cancel.type = 'button';
    cancel.addEventListener('click', () => { if (!sending) m.close(); });
    actions.append(submit, cancel);

    async function send() {
      if (sending) return;
      const input = { mode: f.mode, levelId: f.level ? f.level.id : '', videoUrl: video.value, device: device.value, modMenu: modMenu.value, customId: customId.value, rawUrl: rawUrl.value, notes: notes.value };
      const checked = Pure.checkSubmission(input);
      if (!checked.ok) { showError(checked.field, checked.error); return; }
      clearError(); sending = true; submit.disabled = true; cancel.disabled = true; submit.textContent = 'Submitting…';
      try {
        await window.aredl.createSubmission(input);
        showToast('Record submitted. A moderator will check it.');
        m.close();
        state.submissionsLoaded = false; // the list now has one more
        if (document.getElementById('tab-submissions').classList.contains('active')) loadSubmissions();
      } catch (e) {
        sending = false; submit.disabled = false; cancel.disabled = false; submit.textContent = 'Submit record';
        err.textContent = `The record couldn’t be submitted. ${errMsg(e)}`; err.hidden = false;
      }
    }
    submit.addEventListener('click', send);

    m.body.append(queueLine, bar, form, err, guide, actions);
    paintMode(); paintLevel(); paintQueue();
    if (!levelsOf(f.mode).length) ensureLevels(f.mode).catch(() => {});
    setTimeout(() => levelBtn.focus(), 30);
  };
  // A question with two buttons: resolves true for the confirming one, false for Cancel, Esc, the X or a click outside.
  fx.confirm = ({ title, body, confirmLabel = 'OK', danger = false }) => new Promise((resolve) => {
    let answered = false;
    const done = (v) => { if (!answered) { answered = true; resolve(v); } };
    const m = openModal({ title, onClose: () => done(false) });
    const p = el('p', 'confirm-text', body);
    const actions = el('div', 'confirm-actions');
    const no = el('button', 'btn btn-ghost small-btn', 'Cancel'); no.type = 'button';
    const yes = el('button', 'btn small-btn' + (danger ? ' danger' : ''), confirmLabel); yes.type = 'button';
    no.addEventListener('click', () => m.close());
    yes.addEventListener('click', () => { done(true); m.close(); });
    actions.append(yes, no);
    m.body.append(p, actions);
    no.focus();
  });

  // ---- a really big change is about to be saved to Google Drive by the timer: ask first ----------------------------
  async function askBigChange({ id, changes }) {
    for (let i = 0; i < 300 && current; i++) await new Promise(r => setTimeout(r, 1000)); // not on top of a dialog that is open
    let answered = false;
    const reply = (ok) => { if (answered) return; answered = true; window.aredl.syncBigAnswer(id, ok); };
    const m = openModal({ title: 'Save a big change?', onClose: () => reply(false) }); // closing it any way counts as “don’t save”
    m.body.appendChild(el('p', null, 'A lot has changed since the last save to Google Drive. Saving it replaces what is in the folder.'));
    const list = el('div', 'fx-list');
    for (const c of changes) {
      const row = el('div', 'fx-listrow');
      const name = el('div', 'fx-listname');
      name.appendChild(el('strong', null, c.label));
      name.appendChild(el('small', 'dim', `${c.was} → ${c.now} (${c.now >= c.was ? `${c.now - c.was} more` : `${c.was - c.now} fewer`})`));
      row.appendChild(name); list.appendChild(row);
    }
    m.body.appendChild(list);
    m.body.appendChild(el('p', 'dim', 'If you don’t save, the folder keeps what it has. You can still save any time with Sync now.'));
    const foot = el('div', 'fx-row');
    const save = el('button', 'btn small-btn', 'Save it'), keep = el('button', 'btn btn-ghost small-btn', 'Don’t save');
    save.addEventListener('click', () => { reply(true); m.close(); });
    keep.addEventListener('click', () => { reply(false); m.close(); });
    foot.append(save, keep); m.body.appendChild(foot);
  }
  window.aredl.onSyncBigChange((d) => askBigChange(d).catch(() => window.aredl.syncBigAnswer(d.id, false)));

  // ---- the level picture: the setting, a custom file, and the per-level overwrites -------------------------------
  function refreshBackdropSettings() {
    const sel = $('#bgSourceSelect');
    if (!sel) return;
    sel.value = customBg.on ? 'custom' : (appSettings.bgSource === 'aredl' ? 'aredl' : 'youtube');
    $('#bgCustomLine').hidden = !customBg.on && !customBg.has && sel.value !== 'custom';
    $('#bgCustomName').textContent = customBg.has ? `${customBg.name || 'A file'} (${customBg.type === 'video' ? 'video, plays silently on a loop' : 'image or GIF'}). A file of 8 MB or less is included in Google Drive sync.` : 'No file chosen. Images, GIFs and videos work; videos play silently on a loop. The shader still takes its colours from it. A file of 8 MB or less is included in Google Drive sync.';
    $('#bgCustomClear').hidden = !customBg.has;
    $('#bgCustomPick').textContent = customBg.has ? 'Choose another file…' : 'Choose file…';
    const n = thumbOverrides.size;
    $('#thumbOverrideNote').textContent = n ? `${n} level${n === 1 ? ' uses' : 's use'} a different picture than the one chosen above.` : 'No level uses a different picture than the one chosen above.';
  }
  fx.refreshBackdropSettings = refreshBackdropSettings;
  function pictureChanged() { // what the backdrop shows is worked out again
    adaptiveCache.clear(); shaderCache.clear(); bgShownVid = null;
    refreshPictures(); // (a level with its own picture keeps it; every other level shows the custom backdrop)
    refreshBackdropSettings();
  }
  $('#bgSourceSelect').addEventListener('change', async () => {
    const v = $('#bgSourceSelect').value;
    if (v === 'custom') {
      if (!customBg.has) { // nothing chosen yet: ask for the file first
        const r = await window.aredl.bgPickCustom();
        if (!r.ok) { if (r.error) showToast(r.error); refreshBackdropSettings(); $('#bgSourceSelect').value = appSettings.bgSource === 'aredl' ? 'aredl' : 'youtube'; return; }
        customBg = r;
      } else customBg = await window.aredl.bgSetCustomOn(true);
    } else {
      if (customBg.has) customBg = await window.aredl.bgSetCustomOn(false);
      setSetting('bgSource', v);
    }
    pictureChanged();
  });
  $('#bgCustomPick').addEventListener('click', async () => {
    const r = await window.aredl.bgPickCustom();
    if (!r.ok) { if (r.error) showToast(r.error); return; }
    customBg = r; pictureChanged();
  });
  $('#bgCustomClear').addEventListener('click', async () => { customBg = await window.aredl.bgClearCustom(); pictureChanged(); });
  $('#thumbOverridesBtn').addEventListener('click', () => openThumbOverrides());

  async function openThumbOverrides() {
    await bothLevels();
    const m = openModal({ title: 'Picture overwrites', wide: true, onClose: refreshBackdropSettings });
    const draw = () => {
      m.body.innerHTML = '';
      if (!thumbOverrides.size) { m.body.appendChild(el('p', 'dim', 'No level has its own picture. Right-click a level and choose a different picture to add one.')); return; }
      m.body.appendChild(el('p', 'dim', 'These levels use a different picture than the one chosen in Settings.'));
      const rows = [...thumbOverrides].map(([id, source]) => ({ id, source, level: anyLevel(id) }))
        .sort((a, b) => ((a.level && a.level.position) ?? 1e9) - ((b.level && b.level.position) ?? 1e9));
      const list = el('div', 'fx-list');
      for (const r of rows) {
        const row = el('div', 'fx-listrow');
        const name = el('div', 'fx-listname');
        name.appendChild(el('strong', null, r.level ? r.level.name : `Level ${r.id}`));
        name.appendChild(el('small', 'dim', `${r.level && r.level.position != null ? '#' + r.level.position + ' · ' : ''}${r.source === 'aredl' ? 'AREDL picture' : 'YouTube thumbnail'}`));
        const flip = el('button', 'btn btn-ghost small-btn', r.source === 'aredl' ? 'Use YouTube’s' : 'Use AREDL’s');
        const del = el('button', 'btn btn-ghost small-btn', 'Delete');
        flip.addEventListener('click', () => { thumbOverrides.set(r.id, r.source === 'aredl' ? 'youtube' : 'aredl'); saveThumbOverrides(); refreshPictures(); draw(); });
        del.addEventListener('click', () => { thumbOverrides.delete(r.id); saveThumbOverrides(); refreshPictures(); draw(); });
        row.append(name, flip, del);
        list.appendChild(row);
      }
      m.body.appendChild(list);
      const foot = el('div', 'fx-row');
      const clear = el('button', 'btn btn-ghost small-btn', 'Clear all');
      clear.addEventListener('click', () => {
        if (clear.dataset.sure !== '1') { clear.dataset.sure = '1'; clear.textContent = `Really clear all ${thumbOverrides.size}?`; setTimeout(() => { if (clear.isConnected) { clear.dataset.sure = ''; clear.textContent = 'Clear all'; } }, 4000); return; }
        thumbOverrides.clear(); saveThumbOverrides(); refreshPictures(); draw();
      });
      foot.appendChild(clear);
      m.body.appendChild(foot);
    };
    draw();
  }
  fx.openThumbOverrides = openThumbOverrides;

  // the picture a level uses as its backdrop, larger (what the setting, the level's own choice or a custom file gives)
  fx.openPictureView = async function (levelId, mode, name) {
    const m = openModal({ title: name || 'Backdrop picture', wide: true });
    m.body.appendChild(el('div', 'state', 'Loading the picture…'));
    const vidFor = async () => {
      let v = currentVidOfLevel(levelId);
      if (!v) { try { v = vidOfDetail(await fetchDetailCached(levelId, mode)); if (v) levelVidCache.set(String(levelId), v); } catch { v = null; } }
      return v;
    };
    let key = picKey(levelId, currentVidOfLevel(levelId));
    if (!key) key = picKey(levelId, await vidFor());
    const show = (k) => {
      m.body.innerHTML = '';
      if (!k) { m.body.appendChild(el('p', 'dim', 'This level has no picture: AREDL has none and its video is unknown.')); return; }
      const url = picUrl(k);
      const wrap = el('div', 'pic-view');
      let media;
      if (k === 'custom' && customBg.type === 'video') { media = el('video'); media.src = url; media.muted = true; media.loop = true; media.autoplay = true; media.controls = true; }
      else {
        media = el('img'); media.alt = name || 'Level picture';
        media.addEventListener('load', () => { if (picIsAredl(k)) logPic(url, true); });
        media.addEventListener('error', async () => { // AREDL has none for this level: YouTube's thumbnail instead
          if (picIsAredl(k)) { logPic(url, false); aredlMissing.add(k.slice(2)); show(await vidFor()); }
        });
        media.src = url;
      }
      wrap.appendChild(media);
      m.body.appendChild(wrap);
      const what = k === 'custom' ? 'Your own backdrop file.' : (picIsAredl(k) ? 'AREDL’s picture of the level.' : 'YouTube’s thumbnail of the level’s video.');
      m.body.appendChild(el('p', 'dim', what));
      if (k !== 'custom') { const a = el('a', 'linklike', 'Open the image in the browser'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; m.body.appendChild(a); }
    };
    show(key);
  };

  // a one-line question ("Name this list")
  function askName({ title, label, value = '', ok = 'Save' }) {
    return new Promise((resolve) => {
      let done = false;
      const m = openModal({ title, onClose: () => { if (!done) resolve(null); } });
      m.body.appendChild(el('label', 'fx-label', label));
      const input = el('input', 'fx-input'); input.type = 'text'; input.value = value; input.maxLength = 60; input.spellcheck = false;
      const row = el('div', 'fx-row');
      const go = el('button', 'btn small-btn', ok), cancel = el('button', 'btn btn-ghost small-btn', 'Cancel');
      row.append(go, cancel);
      m.body.append(input, row);
      const finish = (v) => { done = true; m.close(); resolve(v); };
      go.addEventListener('click', () => { const v = input.value.trim(); if (v) finish(v); else input.focus(); });
      cancel.addEventListener('click', () => finish(null));
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go.click(); });
      setTimeout(() => { input.focus(); input.select(); }, 30);
    });
  }

  // a toast with a button (the built-in one is text only)
  let toastTimer = null;
  function actionToast(text, label, onClick) {
    let t = document.getElementById('fxToast');
    if (!t) { t = el('div', 'fx-toast'); t.id = 'fxToast'; document.body.appendChild(t); }
    t.replaceChildren(el('span', null, text));
    if (label) { const b = el('button', 'btn small-btn', label); b.addEventListener('click', () => { t.classList.remove('show'); onClick(); }); t.appendChild(b); }
    const x = el('button', 'fx-x'); x.innerHTML = ICON_X; x.setAttribute('aria-label', 'Dismiss'); x.addEventListener('click', () => t.classList.remove('show')); t.appendChild(x);
    t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 20000);
  }
  fx.actionToast = actionToast;

  // ==========================================================================
  // Which levels have I beaten? (shared by "pick a level" and "what if")
  // ==========================================================================
  const SOURCES = [
    { id: 'personal',     label: 'Personal list',                         auth: false },
    { id: 'sub-accepted', label: 'Submissions (accepted)',                auth: true },
    { id: 'sub-all',      label: 'Submissions (accepted + pending)',   auth: true },
    { id: 'account',      label: 'Account (levels marked completed)', auth: true },
  ];
  const PENDING_LIKE = new Set(['pending', 'claimed', 'under consideration', 'under review']);
  const subsCache = new Map(); // mode -> items (kept for this session)
  async function submissionsFor(mode) {
    if (subsCache.has(mode)) return subsCache.get(mode);
    let arr = [];
    try {
      const data = await window.aredl.getSubmissions(mode);
      arr = Array.isArray(data) ? data : (data.data || data.submissions || data.items || data.results || []);
    } catch { arr = null; }
    if (arr) subsCache.set(mode, arr);
    return arr || [];
  }
  // -> Set of level ids (as strings) in `mode` that count as beaten under `source`
  async function beatenIds(source, mode) {
    const out = new Set();
    if (source === 'personal') {
      try { await loadPersonal(); } catch { /* none */ }
      personalList.filter(e => (e.mode || 'classic') === mode && plIsDone(e)).forEach(e => { const id = plResolve(e).jumpId ?? e.level_id; if (id != null) out.add(String(id)); });
    } else if (source === 'account') {
      await ensureLevels(mode);
      modeStore[mode].completedIds.forEach(id => out.add(String(id)));
    } else {
      const wantPending = source === 'sub-all';
      (await submissionsFor(mode)).forEach(item => {
        const st = String(subStatus(item)).toLowerCase(), id = subLevelId(item);
        if (id != null && (st === 'accepted' || st === 'approved' || (wantPending && PENDING_LIKE.has(st)))) out.add(String(id));
      });
    }
    return out;
  }
  fx.beatenIds = beatenIds;
  const sourceSelect = (selected) => {
    const sel = el('select', 'fx-select');
    SOURCES.forEach(s => { const o = el('option', null, s.label + (s.auth && !state.signedIn ? ' – sign in first' : '')); o.value = s.id; o.disabled = s.auth && !state.signedIn; sel.appendChild(o); });
    sel.value = SOURCES.find(s => s.id === selected && !(s.auth && !state.signedIn)) ? selected : 'personal';
    return sel;
  };

  // ==========================================================================
  // Command palette (Ctrl / Cmd + K)
  // ==========================================================================
  const players = { rows: [], loaded: false, loading: false };
  async function loadPlayers() {
    if (players.loaded || players.loading) return;
    players.loading = true;
    try {
      const seen = new Set();
      for (const page of [1, 2, 3]) {
        const d = await window.aredl.getLeaderboard(page, 'classic');
        (Array.isArray(d) ? d : (d.data || [])).forEach(r => { const u = r.user; if (u && u.id && !seen.has(u.id)) { seen.add(u.id); players.rows.push({ id: u.id, name: personName(u) || '', rank: r.rank }); } });
        if (page >= (d.pages || 1)) break;
      }
      players.loaded = true;
    } catch { /* offline: the palette still finds levels and tabs */ }
    players.loading = false;
  }
  const norm = (t) => String(t || '').toLowerCase();
  function paletteActions() {
    const tabs = [...document.querySelectorAll('.nav-btn[data-tab]')].map(b => ({ id: b.dataset.tab, label: (b.textContent || '').trim() })).filter(t => t.label);
    const items = tabs.map(t => ({ kind: 'Go to', label: t.label, hint: `Opens the ${t.label} tab`, keys: `open ${t.label} tab`, run: () => showTab(t.id) }));
    items.push({ kind: 'Action', label: 'Discord messages', hint: 'Settings › Discord bot', keys: 'discord webhook dm direct message bot notifications', run: () => { showTab('notifications'); fx.openWebhook(); } });
    items.push(
      { kind: 'Action', onlyWhenSearching: true, label: `API responses: ${appSettings.showRaw ? 'on' : 'off'}`, hint: `Click to turn the raw API response boxes ${appSettings.showRaw ? 'off' : 'on'}`, keys: 'show hide toggle turn on off raw api responses json debug developer', run: () => { const on = !appSettings.showRaw; setSetting('showRaw', on); applyRawVisibility(); showToast(on ? 'API responses are shown' : 'API responses are hidden'); } },
      // switches: each runs the real checkbox of its setting, so it does exactly what the checkbox does
      ...[
        ['idleOnToggle', 'Idle screen', () => appSettings.idleOn !== false, 'idle screen screensaver'],
        ['notifyFollowed', 'Desktop notifications for followed levels', () => appSettings.notifyFollowed === true, 'desktop notifications followed levels'],
        ['notifyNewLevels', 'Desktop notifications for new levels', () => appSettings.notifyNewLevels === true, 'desktop notifications new levels'],
        ['mediaKeys', 'Media keys', () => appSettings.mediaKeys !== false, 'media keys play pause next previous'],
        ['hoverSounds', 'Hover sounds', () => appSettings.hoverSounds === true, 'hover sounds tick sound audio click mouse'],
        ['vizOn', 'Music visualizer', () => appSettings.vizOn === true, 'music visualizer sound spectrum equalizer bars nong song audio'],
        ['showSongNames', 'Song names', () => appSettings.showSongNames !== false, 'show song names'],
        ['gdDetailsToggle', 'GD level details', () => appSettings.gdDetails !== false, 'gd level details length objects downloads likes rate description'],
        ['gdExtendedToggle', 'Extended level info', () => appSettings.gdExtended === true, 'extended level info creator stars copied from uploaded updated editor time'],
        ['reduceMotion', 'Reduced animations', () => !!appSettings.reduceMotion, 'reduce animations motion'],
        ['statusDockToggle', 'Status bar', () => appSettings.showStatusDock !== false, 'status bar downloads background minimised video indicator'],
        ['globalPaletteOn', 'Command palette from anywhere', () => appSettings.globalPaletteOn === true, 'global key command palette from anywhere'],
      ].map(([id, label, get, keys]) => {
        const on = get();
        return { kind: 'Action', onlyWhenSearching: true, label: `${label}: ${on ? 'on' : 'off'}`, hint: `Click to turn it ${on ? 'off' : 'on'}`, keys: `toggle turn on off ${keys}`,
          run: () => { const c = document.getElementById(id); if (!c) return; c.checked = !c.checked; c.dispatchEvent(new Event('change', { bubbles: true })); showToast(`${label} ${get() ? 'on' : 'off'}`); } };
      }),
      ...THEMES.map(t => ({ kind: 'Action', onlyWhenSearching: true, label: `Theme: ${t.name}`, hint: appSettings.theme === t.id ? 'The current theme' : 'Changes the colour scheme', keys: `theme ${t.name} colour color scheme`,
        run: () => { const card = document.querySelector(`[data-theme-id="${t.id}"]`); if (card) card.click(); } })),
      ...(typeof barLevel === 'function' && barLevel() ? [{ kind: 'Action', label: 'Level card', hint: `Makes a picture of ${barLevel().name} to copy or save`, keys: 'export level card image picture share png save', run: () => fx.openLevelCard(barLevel()) }] : []),
      { kind: 'Action', label: 'Submit a record', hint: 'Opens the form to submit a completion for a moderator to check · Submissions', keys: 'submit a record completion submission send video report new', run: () => { showTab('submissions'); fx.openSubmitRecord(); } },
      { kind: 'Action', label: 'Video queue', hint: 'The levels whose videos play one after another', keys: 'video queue playlist play next videos', run: () => fx.openQueue() },
      { kind: 'Action', label: 'Pick a level', hint: 'Rolls a random level to play, using your filters', keys: 'pick a random level to play dice roll next what should i play', run: () => fx.openPicker() },
      { kind: 'Action', label: 'Points what-if', hint: 'Opens the calculator for points and rank after beating a level', keys: 'open the points what-if calculator rank points calculator if', run: () => fx.openWhatIf() },
      { kind: 'Action', label: 'Personal list notes', hint: 'Opens the notes and day counters of the personal list', keys: 'personal list notes note day counter days add level', run: () => { showTab('personal'); fx.showNotes(true); } },
      { kind: 'Action', label: 'Personal list stats', hint: 'Shows charts and the yearly recap of the personal list', keys: 'show your personal list stats statistics charts recap', run: () => { showTab('personal'); fx.showStats(true); } },
      ...fx.statsTabs.filter(t => t[0] !== 'overview' && t[0] !== 'all').map(([id, name]) => ({ kind: 'Action', label: `Stats: ${name}`, hint: `Opens the ${name.toLowerCase()} tab of the personal list stats`, keys: `personal list stats statistics ${name.toLowerCase()} charts`, onlyWhenSearching: true, run: () => { showTab('personal'); fx.showStats(true, id); } })),
      { kind: 'Action', label: 'Google Drive sync', hint: 'Opens Sync now for the Google Drive folder', keys: 'sync with google drive now google drive sync', run: () => { showTab('settings'); setTimeout(() => { const b = $('#syncNowBtn'); if (b && !b.closest('[hidden]')) b.click(); else showToast('Choose a sync folder in Settings first'); }, 400); } },
      { kind: 'Action', label: 'Export and import', hint: 'Opens the export and import settings for settings, favourites and lists', keys: 'export or import your data backup export import', run: () => { showTab('settings'); setTimeout(() => { const s = $('#settingsSearch'); if (s) { s.value = 'export'; s.dispatchEvent(new Event('input')); } }, 300); } },
      { kind: 'Action', label: 'Saved filters', hint: 'Opens the saved filters menu in the Demon List', keys: 'apply or save a demon list filter filter preset', run: () => { showTab('list'); setTimeout(() => fx.openFiltersMenu(), 120); } },
    );
    (fx.lists || []).forEach(l => items.push({ kind: 'List', label: l.name, hint: `Opens this list · ${plural(l.items.length, 'level')}`, keys: `open the list ${l.name}`, run: () => fx.openList(l.id) }));
    (fx.filters || []).forEach(f => items.push({ kind: 'Filter', label: f.name, hint: `Applies this filter in the Demon List · ${modeLabel(f.mode)}`, keys: `apply the filter ${f.name}`, run: () => { showTab('list'); fx.applySavedFilter(f); } }));
    return items;
  }
  // the levels opened recently (appSettings.recentLevels, newest first), for when nothing is typed
  function recentItems() {
    const list = Array.isArray(appSettings.recentLevels) ? appSettings.recentLevels : [];
    return list.slice(0, 8).map(r => ({ kind: 'Recent', label: r.name, hint: `${r.position != null ? '#' + r.position + ' · ' : ''}opened recently`, keys: '', run: () => jumpToLevel(r.level_id, r.mode) }));
  }
  function paletteSearch(q) {
    const query = norm(q).trim();
    const acts = paletteActions();
    if (!query) return [...recentItems(), ...acts.filter(a => !a.onlyWhenSearching)]; // nothing typed: the levels opened recently, then the actions (not the switches and themes: those are found by typing)
    const out = [];
    const scoreText = (text, keys) => { const t = norm(text); if (t === query) return 100; if (t.startsWith(query)) return 80; if (t.includes(query)) return 55; if (keys && norm(keys).includes(query)) return 35; return 0; };
    acts.forEach(a => { const s = scoreText(a.label, a.keys); if (s) out.push({ ...a, score: s + 10 }); });
    // levels from both lists: by name, by ID, by "#position"
    const posQ = /^#?\d{1,4}$/.test(query) ? Number(query.replace('#', '')) : null;
    const lv = [];
    MODES.forEach(m => levelsOf(m).forEach(l => {
      let s = scoreText(l.name, '');
      if (!s && /^\d{3,}$/.test(query) && String(l.level_id).startsWith(query)) s = 60;
      if (!s && posQ != null && query.startsWith('#') && l.position === posQ) s = 90;
      if (!s && songLabelOf(l.song) && norm(songLabelOf(l.song)).includes(query)) s = 30;
      if (s) lv.push({ kind: 'Level', label: l.name, hint: `Opens this level in the Demon List · ${l.position != null ? '#' + l.position + ' · ' : ''}${modeLabel(m)}${s === 30 && l.song > 0 && songLabelOf(l.song) ? ' · ♪ ' + songLabelOf(l.song) : ''}`, score: s, run: () => jumpToLevel(l.level_id) });
    }));
    lv.sort((a, b) => b.score - a.score).slice(0, 40).forEach(x => out.push(x));
    players.rows.filter(p => norm(p.name).includes(query)).sort((a, b) => (norm(a.name).startsWith(query) ? 0 : 1) - (norm(b.name).startsWith(query) ? 0 : 1) || a.rank - b.rank).slice(0, 15)
      .forEach(p => out.push({ kind: 'Player', label: p.name, hint: `Opens this player’s profile · #${p.rank} on the leaderboard`, score: 50, run: () => { showTab('profile'); $('#profileLookup').value = p.id; lookupProfile(p.id); } }));
    deepSearch(query).forEach(x => out.push(x));
    return out.sort((a, b) => b.score - a.score).slice(0, 300);
  }
  // Anything that mentions the typed words: settings, submissions, personal list, notifications, changelogs, favourites, followed levels, lists, level descriptions.
  function snippet(text, q) {
    const t = String(text).replace(/\s+/g, ' '), i = t.toLowerCase().indexOf(q);
    if (i < 0) return '';
    return (i > 28 ? '…' : '') + t.slice(Math.max(0, i - 28), i + q.length + 36).trim() + (i + q.length + 36 < t.length ? '…' : '');
  }
  const flat = (o, depth = 0) => (o == null ? '' : typeof o === 'object' ? (depth > 3 ? '' : Object.values(o).map(v => flat(v, depth + 1)).join(' ')) : String(o));
  function deepSearch(q) {
    if (q.length < 2) return [];
    const out = [], seen = new Set();
    // `label` says what choosing the result does; `ctx` says where it is (the matched text is only used to decide that it matches)
    const add = (kind, label, text, run, base = 30, key = null, ctx = null) => {
      const t = norm(text);
      if (!t.includes(q)) return;
      const k = key || `${kind}:${label}`; if (seen.has(k)) return; seen.add(k);
      out.push({ kind, label: label || '(untitled)', hint: ctx != null ? ctx : snippet(text, q), score: base + (norm(label).includes(q) ? 12 : 0), run });
    };
    const cap = (n) => { let c = 0; return () => ++c <= n; };
    try { // settings: every option and card
      let ok = cap(25);
      document.querySelectorAll('#tab-settings .setting-line, #tab-settings > .settings-card, #tab-settings .api-logs > .settings-card').forEach(node => {
        if (node.matches('.api-logs .settings-card, .settings-card') && node.querySelector('.setting-line')) return;
        const label = (node.querySelector('.setting-label strong, h3') || {}).textContent || 'Setting', card = node.closest('.settings-card'), cname = card && card.querySelector('h3') ? card.querySelector('h3').textContent : '';
        const text = `${label} ${node.textContent}`;
        if (norm(text).includes(q) && ok()) add('Setting', label.trim(), text, () => { showTab('settings'); if (window.unfoldSettingsFor) unfoldSettingsFor(node); if (node.closest('.adv-only') && appSettings.showAdvanced !== true) showAdvancedSettings(true); setTimeout(() => { node.scrollIntoView({ block: 'center' }); node.classList.add('fx-flash'); setTimeout(() => node.classList.remove('fx-flash'), 1800); }, 250); }, 28, `set:${cname}:${label}`, `Opens this setting · Settings${cname ? ' › ' + cname.trim() : ''}`);
      });
    } catch { /* settings not drawn */ }
    try { let ok = cap(25); (typeof submissionsData !== 'undefined' ? submissionsData : []).forEach(it => { const text = flat(it); if (norm(text).includes(q) && ok()) add('Submission', subLevelName(it) || 'A level', text, () => { showTab('submissions'); const id = subLevelId(it); if (id != null) jumpToSubmission(id); }, 32, `sub:${subKey(it)}`, `Opens this submission in Submissions${it && it.status ? ' · ' + String(it.status) : ''}`); }); } catch { /* none */ }
    try { let ok = cap(25); personalList.forEach((e, i) => { const r = plResolve(e), text = `${r.name} ${flat(e)}`; if (norm(text).includes(q) && ok()) add('Personal', r.name || 'Level', text, () => { showTab('personal'); fx.showStats(false); if (fx.showNotes) fx.showNotes(false); setTimeout(() => plOpen(e), 150); }, 32, `pl:${i}`, `Opens this entry to edit · Personal list · ${plRunText(e)}`); }); } catch { /* none */ }
    try { let ok = cap(25); notifAll.forEach((n, i) => { const text = flat(n); if (norm(text).includes(q) && ok()) add('Notification', String(n.title || n.message || n.text || n.type || 'Notification').replace(/\s+/g, ' ').slice(0, 60), text, () => showTab('notifications'), 30, `n:${i}`, 'Opens the Notifications tab'); }); } catch { /* none */ }
    try { let ok = cap(25); state.favourites.forEach(f => { const text = flat(f); if (norm(text).includes(q) && ok()) add('Favourite', f.name || String(f.level_id), text, () => { fx.view = null; showTab('favourites'); renderFavourites(); }, 33, `fav:${f.level_id}`, 'Opens the Favourites tab'); }); } catch { /* none */ }
    try { let ok = cap(25); state.following.concat(followNotifs || []).forEach((f, i) => { const text = flat(f); if (norm(text).includes(q) && ok()) add('Followed', f.name || f.level_name || String(f.level_id), text, () => showTab('followed'), 28, `fo:${f.mode || ''}:${f.level_id != null ? f.level_id : i}`, 'Opens the Followed levels tab'); }); } catch { /* none */ }
    try { let ok = cap(25); (fx.lists || []).forEach(l => l.items.forEach(it => { if (norm(it.name).includes(q) && ok()) add('List item', it.name, `${it.name} in ${l.name}`, () => fx.openList(l.id), 32, `li:${l.id}:${it.level_id}`, `Opens the list ${l.name}`); })); } catch { /* none */ }
    try { let ok = cap(25); MODES.forEach(m => levelsOf(m).forEach(l => { const tx = levelText(l); if (tx.hay.includes(q) && !tx.name.includes(q) && ok()) add('Level', l.name, `${l.description || ''} ${(l.tags || []).join(' ')}`, () => jumpToLevel(l.level_id), 24, `lv:${l.level_id}`, `Opens this level · matched in its description or tags · ${l.position != null ? '#' + l.position + ' · ' : ''}${modeLabel(m)}`); })); } catch { /* none */ }
    try { let ok = cap(25); (window.searchPacks ? window.searchPacks(q) : []).forEach(p => { if (ok()) add('Pack', p.name || 'Pack', `${p.name} ${p.tier} ${p.level}`, () => { showTab('packs'); window.openPack(p.id, p.mode); }, p.exact ? 40 : 30, `pk:${p.mode}:${p.id}`, `Opens this pack · ${p.tier} tier · ${plural(p.count, 'level')} · ${modeLabel(p.mode)}${p.level ? ' · contains ' + p.level : ''}`); }); } catch { /* packs not loaded */ }
    return out;
  }
  // ---- everything the palette searches is loaded quietly in the background (a few seconds after start-up, and again when the palette opens),
  // so no page has to be opened once first. Each source asks only once; the Packs, Notifications, Submissions and Changelog pages reuse the answers.
  const prepared = new Set();
  function prepareSearch(onChange) {
    const run = (key, fn) => {
      if (prepared.has(key)) return null;
      prepared.add(key);
      let p; try { p = Promise.resolve(fn()); } catch { p = Promise.resolve(); }
      return p.catch(() => { prepared.delete(key); }).then(() => { if (onChange) onChange(); });
    };
    return Promise.allSettled([
      run('levels', bothLevels), run('players', loadPlayers), run('personal', loadPersonal), run('followed', () => loadFollowStores()),
      run('packs', () => (window.prefetchPacks ? window.prefetchPacks() : null)),
      state.signedIn ? run('notifications', prefetchNotifications) : null,
      state.signedIn && !state.submissionsLoaded ? run('submissions', loadSubmissions) : null,
    ].filter(Boolean));
  }
  fx.prepareSearch = prepareSearch;
  { const soon = () => setTimeout(() => prepareSearch(), 3000); if (window.appBooted) soon(); else window.addEventListener('aredl:ready', soon, { once: true }); }
  // After a result that opens a page of content is chosen, the page is searched for the text that matched: it is scrolled to and the spot is outlined for a moment.
  const FLASH_KINDS = new Set(['Submission', 'Notification', 'Favourite', 'Followed', 'List item', 'Level']);
  const FLASH_ROWS = '.submission-card, .notif-item, .change-entry, .fav-card, .completed-banner, .list-row, .pack-card, .pack-banner';
  function flashFound(query) {
    const qn = norm(query).trim();
    if (qn.length < 2) return;
    const shown = (e) => !!e && e.getClientRects().length > 0 && !e.closest('.fx-overlay, .sel-pop, .debug-info, [hidden]');
    const find = () => {
      const root = document.querySelector('.tab.active') || document.body;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.nodeValue || norm(n.nodeValue).indexOf(qn) < 0) continue;
        const p = n.parentElement;
        if (p && !/^(SCRIPT|STYLE|TEXTAREA)$/.test(p.tagName) && shown(p)) return p;
      }
      return [...root.querySelectorAll(FLASH_ROWS)].find(r => shown(r) && norm(r.textContent).includes(qn)) || null; // words that span several elements
    };
    let tries = 0;
    const tick = () => {
      const hit = find();
      if (!hit) { if (++tries < 14) setTimeout(tick, 200); return; }
      const target = hit.closest(FLASH_ROWS) || hit;
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      target.classList.add('fx-flash');
      setTimeout(() => target.classList.remove('fx-flash'), 1800);
    };
    setTimeout(tick, 300);
  }
  function openPalette(startQuery) {
    const start = typeof startQuery === 'string' ? startQuery.trim().slice(0, 120) : '';
    if (current && current.isPalette) {
      if (start) { const i = current.body.querySelector('.palette-input'); if (i) { i.value = start; i.dispatchEvent(new Event('input')); i.focus(); } return; }
      current.close(); return;
    }
    const m = openModal({ title: 'Command palette' });
    m.isPalette = true; m.box.classList.add('palette'); m.body.classList.add('palette-body');
    const input = el('input', 'fx-input palette-input'); input.type = 'text'; input.placeholder = 'Type a level, player, tab or action…'; input.spellcheck = false; input.setAttribute('aria-label', 'Search');
    const list = el('div', 'palette-list'); list.setAttribute('role', 'listbox');
    m.body.append(input, list, el('div', 'palette-foot', '↑ ↓ to move · Enter to open · Tab to cycle · Esc to close · ' + keyLabel(paletteKey()) + ' toggles'));
    const PAGE = 12; // rows shown at first; the rest appear as you go down
    let items = [], sel = 0, shown = PAGE;
    const markSel = () => { list.querySelectorAll('.palette-row').forEach((r, i) => r.classList.toggle('sel', i === sel)); const s = list.querySelector('.sel'); if (s) s.scrollIntoView({ block: 'nearest' }); };
    const draw = () => {
      list.replaceChildren();
      if (!items.length) { list.appendChild(el('div', 'palette-empty', input.value ? 'Nothing matches.' : 'Nothing to show yet.')); return; }
      shown = Math.min(items.length, Math.max(shown, sel + 1));
      items.slice(0, shown).forEach((it, i) => {
        const row = el('div', 'palette-row' + (i === sel ? ' sel' : '')); row.setAttribute('role', 'option');
        row.append(el('span', 'palette-kind', it.kind), el('span', 'palette-label', it.label), el('span', 'palette-hint', it.hint || ''));
        row.addEventListener('mousemove', () => { if (sel !== i) { sel = i; markSel(); } });
        row.addEventListener('click', () => run(it));
        list.appendChild(row);
      });
      if (shown < items.length) list.appendChild(el('div', 'palette-more', `▾ ${plural(items.length - shown, 'more result')} · keep going down to see them`));
      markSel();
    };
    const move = () => (sel < list.querySelectorAll('.palette-row').length ? markSel() : draw()); // rows are only rebuilt to show more of them
    const run = (it) => { const typed = input.value; m.close(); try { it.run(); } catch (err) { showToast(`That didn't work: ${errMsg(err)}`); return; } if (FLASH_KINDS.has(it.kind)) flashFound(typed); };
    const refresh = (keep) => { const was = keep && sel > 0 ? items[sel] : null; items = paletteSearch(input.value); const at = was ? items.findIndex(x => x.kind === was.kind && x.label === was.label && x.hint === was.hint) : -1; if (at >= 0) sel = at; else { sel = 0; shown = PAGE; } draw(); };
    input.addEventListener('input', () => { shown = PAGE; refresh(); });
    list.addEventListener('scroll', () => { if (shown < items.length && list.scrollTop + list.clientHeight >= list.scrollHeight - 4) { shown = Math.min(items.length, shown + PAGE); const top = list.scrollTop; draw(); list.scrollTop = top; } });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); move(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); move(); }
      else if (e.key === 'Enter' && items[sel]) { e.preventDefault(); run(items[sel]); }
      else if (e.key === 'Tab' && items.length) { e.preventDefault(); sel = (sel + (e.shiftKey ? -1 : 1) + items.length) % items.length; move(); } // Tab goes down the options (Shift+Tab up), round again at the ends
    });
    if (start) input.value = start;
    refresh(); setTimeout(() => { input.focus(); if (start) input.select(); }, 20);
    prepareSearch(() => { if (m.overlay.isConnected) refresh(true); }); // whatever is not loaded yet arrives while the palette is open
  }
  fx.openPalette = openPalette;
  // The palette in its own window (the global key; main.js): this page keeps the data. The window asks for the rows of a query and says which one was chosen.
  let remoteItems = [];
  fx.remoteSearch = (query) => {
    prepareSearch();
    remoteItems = paletteSearch(String(query || '').slice(0, 200)).slice(0, 40);
    return remoteItems.map((it, i) => ({ i, kind: it.kind, label: it.label, hint: it.hint || '' }));
  };
  fx.remoteRun = (i, typed) => {
    const it = remoteItems[i];
    if (!it) return false;
    try { it.run(); } catch (err) { showToast(`That didn't work: ${errMsg(err)}`); return false; }
    if (FLASH_KINDS.has(it.kind)) flashFound(String(typed || ''));
    return true;
  };
  // ---- the key that opens the palette (Settings > Command palette); stored as e.g. "`" or "Mod+k" (Mod = Ctrl, or Cmd on a Mac)
  // ---- highlighting text offers “Search in command palette” just underneath it ----
  (function selectionSearch() {
    let pop = null, timer = 0;
    const hide = () => { if (pop) { pop.remove(); pop = null; } };
    const insideOwn = (n) => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return !!e && !!e.closest('.sel-pop, .palette, input, textarea, [contenteditable=true]'); };
    function show() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const sel = window.getSelection();
        const text = sel ? sel.toString().replace(/\s+/g, ' ').trim() : '';
        if (!sel || sel.isCollapsed || text.length < 2 || insideOwn(sel.anchorNode) || insideOwn(sel.focusNode)) { hide(); return; }
        const rects = sel.getRangeAt(0).getClientRects(), r = rects.length ? rects[rects.length - 1] : sel.getRangeAt(0).getBoundingClientRect();
        if (!r || (!r.width && !r.height)) { hide(); return; }
        hide();
        pop = el('div', 'sel-pop'); pop.setAttribute('role', 'menu');
        const b = el('button', 'sel-pop-btn', 'Search in command palette'); b.type = 'button'; b.setAttribute('role', 'menuitem');
        b.addEventListener('mousedown', (e) => e.preventDefault()); // keeps the highlight until it is used
        b.addEventListener('click', () => { const q = text.slice(0, 120); hide(); sel.removeAllRanges(); openPalette(q); });
        pop.appendChild(b); document.body.appendChild(pop);
        const w = pop.offsetWidth, h = pop.offsetHeight;
        pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
        pop.style.top = Math.max(8, Math.min(r.bottom + 6, window.innerHeight - h - 8)) + 'px';
      }, 60);
    }
    document.addEventListener('mouseup', (e) => { if (e.target.closest && e.target.closest('.sel-pop')) return; show(); });
    document.addEventListener('keyup', (e) => { if (e.shiftKey || e.key === 'Shift') show(); });
    document.addEventListener('mousedown', (e) => { if (!(e.target.closest && e.target.closest('.sel-pop'))) hide(); }, true);
    document.addEventListener('scroll', hide, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
    window.addEventListener('blur', hide); window.addEventListener('resize', hide);
  })();
  const DEFAULT_PALETTE_KEY = '`';
  const paletteKey = () => (typeof appSettings.paletteKey === 'string' && appSettings.paletteKey ? appSettings.paletteKey : DEFAULT_PALETTE_KEY);
  const isMac = window.aredl && window.aredl.platform === 'darwin';
  const parseKey = (spec) => { const m = /^((?:(?:Mod|Alt|Shift)\+)*)(.+)$/.exec(spec) || [, '', DEFAULT_PALETTE_KEY]; return { mod: m[1].includes('Mod'), alt: m[1].includes('Alt'), shift: m[1].includes('Shift'), key: m[2].toLowerCase() }; };
  function keyLabel(spec) { const p = parseKey(spec); return [p.mod ? (isMac ? 'Cmd' : 'Ctrl') : '', p.alt ? 'Alt' : '', p.shift ? 'Shift' : '', p.key.length === 1 ? p.key.toUpperCase() : spec.split('+').pop()].filter(Boolean).join('+'); }
  function keyMatches(e, spec) {
    const p = parseKey(spec);
    if ((e.ctrlKey || e.metaKey) !== p.mod || e.altKey !== p.alt || e.shiftKey !== p.shift) return false;
    return e.key.toLowerCase() === p.key || (p.key === '`' && e.code === 'Backquote');
  }
  const typingIn = (t) => !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  let capturing = false;
  document.addEventListener('keydown', (e) => {
    if (capturing || e.repeat) return;
    const p = parseKey(paletteKey());
    if (typingIn(e.target) && !p.mod && !p.alt) return; // a plain key must not steal typing
    if (keyMatches(e, paletteKey())) { e.preventDefault(); openPalette(); }
  });
  function wirePaletteKey() {
    const btn = $('#paletteKeyBtn'), txt = $('#paletteKeyText'), reset = $('#paletteKeyReset');
    if (!btn) return;
    const show = () => { txt.textContent = keyLabel(paletteKey()); reset.hidden = paletteKey() === DEFAULT_PALETTE_KEY; };
    const stop = () => { capturing = false; btn.classList.remove('listening'); show(); document.removeEventListener('keydown', onKey, true); };
    function onKey(e) {
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { stop(); return; }
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
      const spec = [e.ctrlKey || e.metaKey ? 'Mod+' : '', e.altKey ? 'Alt+' : '', e.shiftKey ? 'Shift+' : ''].join('') + (e.key.length === 1 ? e.key.toLowerCase() : e.key);
      if (!/^(?:(?:Mod|Alt|Shift)\+){0,3}\S{1,12}$/.test(spec)) { showToast('That key can’t be used'); return; }
      setSetting('paletteKey', spec); stop(); showToast(`Command palette key: ${keyLabel(spec)}`);
    }
    btn.addEventListener('click', () => { if (capturing) { stop(); return; } capturing = true; btn.classList.add('listening'); txt.textContent = 'Press a key…'; document.addEventListener('keydown', onKey, true); });
    reset.addEventListener('click', () => { setSetting('paletteKey', DEFAULT_PALETTE_KEY); show(); });
    show();
  }

  // The key that opens the command palette from anywhere, also while the app is in the background: separate from the key above (that one only works inside the app).
  // Settings globalPaletteOn / globalPaletteKey; main.js registers it with the system.
  const DEFAULT_GLOBAL_KEY = 'Mod+Shift+k';
  const globalKey = () => (typeof appSettings.globalPaletteKey === 'string' && appSettings.globalPaletteKey ? appSettings.globalPaletteKey : DEFAULT_GLOBAL_KEY);
  async function applyGlobalShortcut() {
    try { const r = await window.aredl.applyGlobalShortcut(); if (r && r.ok === false) showToast(r.error || 'The global key could not be set', 4500); }
    catch { /* main.js could not be reached */ }
  }
  function wireGlobalKey() {
    const on = $('#globalPaletteOn'), btn = $('#globalKeyBtn'), txt = $('#globalKeyText'), reset = $('#globalKeyReset'), line = $('#globalKeyLine');
    if (!on || !btn) return;
    const note = line.previousElementSibling && line.previousElementSibling.querySelector('small');
    if (isMac && note) note.textContent = 'With the separate key below, AREDL Desktop comes forward with its command palette while it is in the background, minimised or hidden. The key above only works inside the app.';
    const show = () => { txt.textContent = keyLabel(globalKey()); reset.hidden = globalKey() === DEFAULT_GLOBAL_KEY; on.checked = appSettings.globalPaletteOn === true; line.classList.toggle('is-off', !on.checked); };
    let listening = false;
    const stop = () => { listening = false; capturing = false; btn.classList.remove('listening'); show(); document.removeEventListener('keydown', onKey, true); };
    function onKey(e) {
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { stop(); return; }
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
      const spec = [e.ctrlKey || e.metaKey ? 'Mod+' : '', e.altKey ? 'Alt+' : '', e.shiftKey ? 'Shift+' : ''].join('') + (e.key.length === 1 ? e.key.toLowerCase() : e.key);
      if (!Pure.toAccelerator(spec)) { showToast('The global key needs Ctrl / Cmd or Alt, and a letter, number or function key'); return; }
      setSetting('globalPaletteKey', spec); stop(); applyGlobalShortcut(); showToast(`Global key: ${keyLabel(spec)}`);
    }
    btn.addEventListener('click', () => { if (listening) { stop(); return; } listening = true; capturing = true; btn.classList.add('listening'); txt.textContent = 'Press a key…'; document.addEventListener('keydown', onKey, true); });
    reset.addEventListener('click', () => { setSetting('globalPaletteKey', DEFAULT_GLOBAL_KEY); show(); applyGlobalShortcut(); });
    on.addEventListener('change', () => { setSetting('globalPaletteOn', on.checked); show(); applyGlobalShortcut(); });
    show();
  }
  // main.js says the global key was pressed: the palette opens (or closes) over whatever the app was showing
  if (window.aredl && window.aredl.onGlobalPalette) window.aredl.onGlobalPalette(() => { if (fx.stopIdle) fx.stopIdle(); openPalette(); });

  // ==========================================================================
  // Pick a level for me
  // ==========================================================================
  const PICK_DEFAULT = { mode: 'classic', posMin: null, posMax: null, edelMin: null, edelMax: null, tags: {}, status: '__all__', hideBeaten: true, source: 'personal' };
  let lastPicked = null;
  fx.openPicker = async function openPicker() {
    const had = appSettings.pickFilter && typeof appSettings.pickFilter === 'object';
    const f = { ...PICK_DEFAULT, search: '', ...(had ? appSettings.pickFilter : {}) };
    if (!had || !MODES.includes(f.mode)) f.mode = tabModes.list; // closing and reopening keeps the list, filters and the level shown
    f.tags = { ...(f.tags || {}) };
    const m = openModal({ title: 'Pick a level', wide: true });
    m.body.appendChild(el('div', 'fx-note', 'Loading the lists…'));
    await bothLevels();
    if (!m.overlay.isConnected) return;
    const save = () => setSetting('pickFilter', { ...f });
    let matches = [], picked = (lastPicked && anyLevel(lastPicked)) || null, token = 0;

    const draw = () => {
      m.body.replaceChildren();
      const form = el('div', 'fx-form');
      // list
      const modeRow = el('div', 'fx-field'); modeRow.appendChild(el('span', 'fx-label', 'List'));
      const seg = el('div', 'fx-seg');
      MODES.forEach(md => { const b = el('button', 'fx-seg-btn' + (f.mode === md ? ' on' : ''), modeLabel(md)); b.type = 'button'; b.addEventListener('click', () => { if (f.mode !== md) { f.mode = md; f.tags = {}; f.status = '__all__'; save(); draw(); recompute(); } }); seg.appendChild(b); });
      modeRow.appendChild(seg); form.appendChild(modeRow);
      // ranges
      const range = (label, kMin, kMax, max, ph) => {
        const row = el('div', 'fx-field'); row.appendChild(el('span', 'fx-label', label));
        const a = el('input', 'fx-input small'); a.type = 'number'; a.min = 0; a.max = max; a.placeholder = ph[0]; a.value = f[kMin] ?? '';
        const b = el('input', 'fx-input small'); b.type = 'number'; b.min = 0; b.max = max; b.placeholder = ph[1]; b.value = f[kMax] ?? '';
        a.addEventListener('change', () => { f[kMin] = num(a.value); save(); recompute(); }); b.addEventListener('change', () => { f[kMax] = num(b.value); save(); recompute(); });
        row.append(a, el('span', 'fx-dash', '–'), b); return row;
      };
      if (fx.filters.length) { // any saved filter can be used here
        const row = el('div', 'fx-field wide'); row.appendChild(el('span', 'fx-label', 'Saved filter'));
        const sel = el('select', 'fx-select'); const none = el('option', null, 'None'); none.value = ''; sel.appendChild(none);
        fx.filters.forEach(sf => { const o = el('option', null, `${sf.name} (${modeLabel(sf.mode)})`); o.value = sf.id; sel.appendChild(o); });
        sel.value = fx.filters.some(sf => sf.id === f.savedId) ? f.savedId : '';
        sel.addEventListener('change', () => {
          const sf = fx.filters.find(x => x.id === sel.value); f.savedId = sel.value;
          if (sf) { f.mode = MODES.includes(sf.mode) ? sf.mode : f.mode; f.status = sf.status || '__all__'; f.tags = { ...(sf.tags || {}) }; f.edelMin = sf.edelMin ?? null; f.edelMax = sf.edelMax ?? null; f.search = sf.search || ''; }
          save(); draw(); recompute();
        });
        row.appendChild(sel); form.appendChild(row);
      }
      { const row = el('div', 'fx-field wide'); row.appendChild(el('span', 'fx-label', 'Search text (same syntax as the Demon List search)'));
        const inp = el('input', 'fx-input'); inp.type = 'text'; inp.value = f.search || ''; inp.spellcheck = false; inp.placeholder = 'Optional';
        inp.addEventListener('change', () => { f.search = inp.value; f.savedId = ''; save(); recompute(); });
        row.appendChild(inp); form.appendChild(row); }
      form.appendChild(range('Position', 'posMin', 'posMax', 5000, ['1', 'any']));
      form.appendChild(range('EDEL enjoyment', 'edelMin', 'edelMax', 100, ['0', '100']));
      // status
      const statuses = [...new Set(levelsOf(f.mode).map(l => levelStatusLabel(l)).filter(Boolean))];
      if (statuses.length > 1) {
        const row = el('div', 'fx-field'); row.appendChild(el('span', 'fx-label', 'Which part of the list'));
        const sel = el('select', 'fx-select'); const any = el('option', null, 'Anywhere'); any.value = '__all__'; sel.appendChild(any);
        statuses.forEach(s => { const o = el('option', null, s); o.value = s; sel.appendChild(o); });
        sel.value = statuses.includes(f.status) ? f.status : '__all__';
        sel.addEventListener('change', () => { f.status = sel.value; save(); recompute(); });
        row.appendChild(sel); form.appendChild(row);
      }
      // tags: click = must have (green), again = must not have (red), again = off
      const tags = [...new Set(levelsOf(f.mode).flatMap(l => (l.tags || []).map(t => String(t).toLowerCase())))].sort();
      if (tags.length) {
        const row = el('div', 'fx-field wide'); row.appendChild(el('span', 'fx-label', 'Tags  (click: must have · again: must not have · again: off)'));
        const chips = el('div', 'fx-chips');
        tags.forEach(t => {
          const c = el('button', 'fx-chip' + (f.tags[t] === 'include' ? ' inc' : f.tags[t] === 'exclude' ? ' exc' : ''), t); c.type = 'button';
          c.addEventListener('click', () => { const cur = f.tags[t]; if (!cur) f.tags[t] = 'include'; else if (cur === 'include') f.tags[t] = 'exclude'; else delete f.tags[t]; save(); c.className = 'fx-chip' + (f.tags[t] === 'include' ? ' inc' : f.tags[t] === 'exclude' ? ' exc' : ''); f.savedId = ''; recompute(); });
          chips.appendChild(c);
        });
        row.appendChild(chips); form.appendChild(row);
      }
      // levels I've beaten
      const beatRow = el('div', 'fx-field wide');
      const lab = el('label', 'fx-check'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = f.hideBeaten;
      lab.append(cb, document.createTextNode(' Leave out levels already beaten, according to'));
      const src = sourceSelect(f.source);
      f.source = src.value;
      cb.addEventListener('change', () => { f.hideBeaten = cb.checked; save(); recompute(); });
      src.addEventListener('change', () => { f.source = src.value; save(); recompute(); });
      beatRow.append(lab, src); form.appendChild(beatRow);
      m.body.appendChild(form);
      m.body.appendChild(el('div', 'fx-result', ''));
      renderResult();
    };

    const renderResult = () => {
      const box = m.body.querySelector('.fx-result'); if (!box) return;
      box.replaceChildren();
      box.appendChild(el('div', 'fx-count', matches.length ? `${plural(matches.length, 'level')} match` : 'No levels match these filters.'));
      if (!picked) return;
      const l = picked;
      const card = el('div', 'fx-pick');
      const top = el('div', 'fx-pick-top');
      top.appendChild(el('span', 'fx-pick-pos', l.position != null ? `#${l.position}` : (levelStatusLabel(l) || '—')));
      top.appendChild(el('span', 'fx-pick-name', l.name));
      card.appendChild(top);
      const meta = el('div', 'fx-pick-meta');
      if (l.points != null) meta.appendChild(el('span', 'fav-pill stat pts', '')).innerHTML = `<b>${escapeHtml(formatPoints(l.points))}</b><small>pts</small>`;
      if (l.edel_enjoyment != null) meta.appendChild(el('span', 'fav-pill stat edel', '')).innerHTML = `<small>EDEL</small><b>${escapeHtml(enjText(l))}</b>`;
      (l.tags || []).slice(0, 8).forEach(t => meta.appendChild(el('span', 'tag', t)));
      card.appendChild(meta);
      const song = l.song > 0 ? songLabelOf(l.song) : '';
      if (song) card.appendChild(el('div', 'fav-card-song', `♪ ${song}`));
      const row = el('div', 'fx-row');
      const again = el('button', 'btn small-btn', matches.length > 1 ? 'Another one' : 'Roll again'); again.addEventListener('click', roll);
      const key = (x) => (x.position != null ? x.position : 100000 - (x.points || 0) / 10);
      const near = (dir) => { // a harder (closer to #1) or easier level, picked from a few that match a little way off
        const k = key(l), pool = matches.filter(x => x !== l && (dir < 0 ? key(x) < k : key(x) > k)).sort((a, b) => (dir < 0 ? key(b) - key(a) : key(a) - key(b)));
        const skip = Math.min(2, pool.length - 1); // jumps a little further than the next level: the 3rd to 7th nearest (fewer when few match)
        return pool.slice(Math.max(0, skip), Math.max(0, skip) + 5);
      };
      const mk = (label, dir) => { const b = el('button', 'btn btn-ghost small-btn', label); b.disabled = !near(dir).length; b.addEventListener('click', () => { const p = near(dir); if (p.length) { picked = p[Math.floor(Math.random() * p.length)]; lastPicked = String(picked.level_id); renderResult(); } }); return b; };
      const harder = mk('↑ Harder', -1), easier = mk('↓ Easier', 1);
      const show = el('button', 'btn btn-ghost small-btn', 'Show in the Demon List'); show.addEventListener('click', () => { m.close(); jumpToLevel(l.level_id); });
      const fav = el('button', 'btn btn-ghost small-btn', isFavourite(l.level_id) ? '★ In favourites' : '☆ Favourite'); fav.addEventListener('click', async () => { await toggleFavourite(l); fav.textContent = isFavourite(l.level_id) ? '★ In favourites' : '☆ Favourite'; });
      const list = el('button', 'btn btn-ghost small-btn', 'Add to a list…'); list.addEventListener('click', () => { const r = list.getBoundingClientRect(); fx.openListsMenu(l, { x: r.left, y: r.bottom + 6 }); });
      row.append(again, harder, easier, show, fav, list); card.appendChild(row);
      box.appendChild(card);
    };

    const roll = () => {
      if (!matches.length) { picked = null; renderResult(); return; }
      let l = matches[Math.floor(Math.random() * matches.length)];
      if (matches.length > 1) for (let i = 0; i < 6 && lastPicked && String(l.level_id) === lastPicked; i++) l = matches[Math.floor(Math.random() * matches.length)];
      picked = l; lastPicked = String(l.level_id); renderResult();
    };

    const recompute = async () => {
      const mine = ++token;
      const beaten = f.hideBeaten ? await beatenIds(f.source, f.mode) : new Set();
      if (mine !== token || !m.overlay.isConnected) return;
      const inc = Object.keys(f.tags).filter(t => f.tags[t] === 'include'), exc = Object.keys(f.tags).filter(t => f.tags[t] === 'exclude');
      const sTerms = f.search && f.search.trim() ? searchTerms(f.search) : [];
      const savedF = fx.filters.find(x => x.id === f.savedId), ex = savedF ? Pure.cleanExtra(savedF.extra) : null; // the saved filter's other filters (two-player, points, …) apply too
      const exCtx = ex && Pure.extraCount(ex) ? { isFav: isFavourite, isFollow: isFollowing } : null;
      matches = levelsOf(f.mode).filter(l => {
        if (sTerms.length) { const tx = levelText(l); if (!sTerms.some(t => levelMatchesTerm(l, t, tx.hay, tx.name))) return false; }
        if (f.status !== '__all__' && levelStatusLabel(l) !== f.status) return false;
        if (f.posMin != null && (l.position == null || l.position < f.posMin)) return false;
        if (f.posMax != null && (l.position == null || l.position > f.posMax)) return false;
        if (f.edelMin != null || f.edelMax != null) { const e = l.edel_enjoyment; if (e == null || (f.edelMin != null && e < f.edelMin) || (f.edelMax != null && e > f.edelMax)) return false; }
        if (inc.length || exc.length) { const tl = (l.tags || []).map(t => String(t).toLowerCase()); if (inc.some(t => !tl.includes(t)) || exc.some(t => tl.includes(t))) return false; }
        if (exCtx && !Pure.levelExtraOk(l, ex, exCtx)) return false;
        if (beaten.has(String(l.level_id))) return false;
        return true;
      });
      const keep = picked && matches.find(x => String(x.level_id) === String(picked.level_id));
      if (keep) { picked = keep; renderResult(); } else roll(); // the level only changes when it no longer fits the filters
    };
    draw(); recompute();
  };

  // ==========================================================================
  // Points what-if
  // ==========================================================================
  // One entry per list, sorting and country (the leaderboard answers differently for each); 100 is the most a page can hold
  const lbBoards = new Map();
  const boardOf = (f) => { const k = `${f.mode}|${f.order}|${f.country ?? ''}`; if (!lbBoards.has(k)) lbBoards.set(k, { pages: 0, per: 100, count: 0, cache: new Map() }); return lbBoards.get(k); };
  async function lbPage(f, p) {
    const L = boardOf(f);
    if (L.cache.has(p)) return L.cache.get(p);
    const d = await window.aredl.getLeaderboard(p, f.mode, 100, f.order, f.country);
    const rows = Array.isArray(d) ? d : (d.data || []);
    if (d.pages) L.pages = d.pages; if (d.per_page) L.per = d.per_page; if (d.count != null) L.count = d.count;
    L.cache.set(p, rows);
    return rows;
  }
  // How many players score BETTER than `score` (rank = that + 1; for the score of a row and of a person see Pure.leaderboardScore / whatIfScore).
  // The board is sorted from the top, so this is a search over pages of 100: start in the middle, and every page tells which half to look in
  // next. It stops the moment a page's range contains the target. `hi` lets a second search (a better score is always nearer the top) start
  // from where the first ended. `f` holds the list (`mode`), the sorting (`order`) and the country (`country`, null = everyone).
  async function rankFor(score, f, hi) {
    const L = boardOf(f);
    const positionOf = (id) => { const l = levelOf(f.mode, id); return l && l.position != null ? Number(l.position) : null; };
    const scoreOf = (r) => Pure.leaderboardScore(r, f.order, positionOf);
    if (!L.pages) { const first = await lbPage(f, 1); if (!first.length) return L.count === 0 ? { rank: 1, of: 0, page: 1 } : null; if (!L.pages) L.pages = 1; }
    const total = L.count || L.per * L.pages;
    let lo = 1; hi = Math.min(hi || L.pages, L.pages);
    while (lo <= hi) {
      const mid = (lo + hi) >> 1, rows = await lbPage(f, mid);
      if (!rows.length) { hi = mid - 1; continue; }
      if (scoreOf(rows[rows.length - 1]) > score) { lo = mid + 1; continue; }          // everyone here is above: look lower down
      if (!(scoreOf(rows[0]) > score)) { hi = mid - 1; continue; }                     // nobody here is above: look nearer the top
      return { rank: (mid - 1) * L.per + rows.filter(r => scoreOf(r) > score).length + 1, of: total, page: mid };
    }
    return { rank: Math.min((lo - 1) * L.per, total) + 1, of: total, page: Math.max(1, Math.min(lo, L.pages)) };
  }
  // what the chosen source adds up to (in the tenths the API uses)
  async function baseTotal(source, mode) {
    const ids = await beatenIds(source, mode);
    let raw = 0, n = 0, best = null; // best: the smallest position (the hardest level) among the levels counted
    const seen = (l) => { if (l && l.position != null && (best == null || Number(l.position) < best)) best = Number(l.position); };
    if (source === 'personal') {
      personalList.filter(e => (e.mode || 'classic') === mode && plIsDone(e)).forEach(e => { const r = plResolve(e); if (r.pointsNum != null) { raw += r.pointsNum * 10; n++; } const id = r.jumpId ?? e.level_id; if (id != null) seen(levelOf(mode, id)); });
    } else {
      ids.forEach(id => { const l = levelOf(mode, id); if (l && l.points != null) { raw += l.points; n++; } seen(l); });
    }
    return { raw, n, ids, best };
  }
  // `start` (from the Leaderboard tab): the list, sorting and country the leaderboard is showing, so the rank is worked out the way that page is sorted.
  fx.openWhatIf = async function openWhatIf(start = {}) {
    const f = { mode: start.mode || tabModes.personal || 'classic', source: 'personal', extra: 0, picks: [], order: Pure.LB_ORDERS.some(o => o[0] === start.order) ? start.order : 'TotalPoints', country: Number.isInteger(start.country) ? start.country : null };
    const m = openModal({ title: 'Points what-if', wide: true });
    m.body.appendChild(el('div', 'fx-note', 'Loading…'));
    await bothLevels(); try { await loadPersonal(); } catch { /* none */ }
    if (!m.overlay.isConnected) return;
    let token = 0, beaten = new Set();
    const form = el('div', 'fx-form');
    const rowMode = el('div', 'fx-field'); rowMode.appendChild(el('span', 'fx-label', 'List'));
    const seg = el('div', 'fx-seg');
    const segBtns = MODES.map(md => { const b = el('button', 'fx-seg-btn' + (f.mode === md ? ' on' : ''), modeLabel(md)); b.type = 'button'; b.addEventListener('click', () => { f.mode = md; f.picks = []; segBtns.forEach((x, i) => x.classList.toggle('on', MODES[i] === md)); recalc(); }); seg.appendChild(b); return b; });
    rowMode.appendChild(seg);
    const rowOrder = el('div', 'fx-field'); rowOrder.appendChild(el('span', 'fx-label', 'Rank by'));
    const ord = el('select', 'fx-select');
    Pure.LB_ORDERS.forEach(([value, label]) => { const o = el('option', null, label); o.value = value; ord.appendChild(o); });
    ord.value = f.order; ord.addEventListener('change', () => { f.order = ord.value; recalc(); });
    rowOrder.appendChild(ord);
    const rowCountry = el('div', 'fx-field'); rowCountry.appendChild(el('span', 'fx-label', 'Country'));
    const cty = el('select', 'fx-select');
    const everyone = el('option', null, 'Everyone'); everyone.value = ''; cty.appendChild(everyone);
    Object.keys(ISO_NUMERIC_TO_ALPHA2).map(code => ({ code, name: countryName(code) })).filter(c => c.name).sort((a, b) => a.name.localeCompare(b.name))
      .forEach(c => { const o = el('option', null, c.name); o.value = c.code; cty.appendChild(o); });
    cty.value = f.country != null ? String(f.country) : '';
    cty.addEventListener('change', () => { f.country = cty.value ? Number(cty.value) : null; recalc(); });
    rowCountry.append(cty, el('span', 'fx-hint', 'only players from this country'));
    const rowSrc = el('div', 'fx-field'); rowSrc.appendChild(el('span', 'fx-label', 'Based on'));
    const src = sourceSelect('personal'); src.addEventListener('change', () => { f.source = src.value; recalc(); }); rowSrc.appendChild(src);
    const rowExtra = el('div', 'fx-field'); rowExtra.appendChild(el('span', 'fx-label', 'Extra points (packs…)'));
    const extra = el('input', 'fx-input small'); extra.type = 'number'; extra.min = 0; extra.step = '0.1'; extra.value = '0'; extra.addEventListener('change', () => { f.extra = Math.max(0, num(extra.value) || 0); recalc(); });
    const extraHint = el('span', 'fx-hint', 'points that don’t come from levels');
    rowExtra.append(extra, extraHint);
    const syncExtra = () => { // extra (pack) points only count towards total points
      const on = f.order === 'TotalPoints';
      extra.disabled = !on;
      extraHint.textContent = on ? 'points that don’t come from levels' : 'only counted when ranking by total points';
    };
    syncExtra();
    const rowAdd = el('div', 'fx-field wide'); rowAdd.appendChild(el('span', 'fx-label', 'After beating…'));
    const addWrap = el('div', 'fx-add');
    const search = el('input', 'fx-input'); search.type = 'text'; search.placeholder = 'Type a level name or position…'; search.spellcheck = false;
    const sugg = el('div', 'fx-sugg'); sugg.hidden = true;
    addWrap.append(search, sugg); rowAdd.appendChild(addWrap);
    const chips = el('div', 'fx-chips picks');
    form.append(rowMode, rowOrder, rowCountry, rowSrc, rowExtra, rowAdd, chips);
    const out = el('div', 'fx-whatif-out');
    m.body.replaceChildren(form, out, el('div', 'fx-note small', 'Points are added up from the levels in your chosen source, plus any extra points you enter (the real total can also include pack points). Ranks are worked out against the leaderboard sorted the same way, for everyone or one country. Extreme count counts every level in the chosen source, and Hardest uses the position of the hardest one.'));

    const drawChips = () => {
      chips.replaceChildren();
      f.picks.forEach(l => {
        const c = el('span', 'fx-chip pick' + (beaten.has(String(l.level_id)) ? ' dim' : ''), `${l.position != null ? '#' + l.position + ' ' : ''}${l.name} · +${pts(l.points)}${beaten.has(String(l.level_id)) ? ' (already counted)' : ''}`);
        const x = el('button', 'fx-chip-x'); x.type = 'button'; x.innerHTML = ICON_X; x.setAttribute('aria-label', 'Remove');
        x.addEventListener('click', () => { f.picks = f.picks.filter(p => p !== l); recalc(); }); c.appendChild(x); chips.appendChild(c);
      });
    };
    const showSugg = () => {
      const q = norm(search.value).trim();
      sugg.replaceChildren();
      if (!q) { sugg.hidden = true; return; }
      const posQ = /^#?\d+$/.test(q) ? Number(q.replace('#', '')) : null;
      const hits = levelsOf(f.mode).filter(l => !f.picks.includes(l) && !beaten.has(String(l.level_id)) && (norm(l.name).includes(q) || (posQ != null && l.position === posQ))).slice(0, 8);
      hits.forEach(l => { const r = el('button', 'fx-sugg-row'); r.type = 'button'; r.append(el('span', 'fx-sugg-pos', l.position != null ? `#${l.position}` : '—'), el('span', null, l.name), el('span', 'fx-sugg-pts', `+${pts(l.points)}`)); r.addEventListener('mousedown', (e) => { e.preventDefault(); f.picks.push(l); search.value = ''; sugg.hidden = true; recalc(); }); sugg.appendChild(r); });
      if (!hits.length) sugg.appendChild(el('div', 'fx-sugg-none', 'No unbeaten level matches.'));
      sugg.hidden = false;
    };
    search.addEventListener('input', showSugg); search.addEventListener('focus', showSugg); search.addEventListener('blur', () => setTimeout(() => { sugg.hidden = true; }, 120));

    const recalc = async () => {
      const mine = ++token;
      out.replaceChildren(el('div', 'fx-note', 'Working it out…'));
      let base, now, after;
      try {
        base = await baseTotal(f.source, f.mode); beaten = base.ids;
        if (mine !== token) return;
        drawChips();
        const gain = f.picks.filter(l => !beaten.has(String(l.level_id))).reduce((s, l) => s + (l.points || 0), 0);
        syncExtra();
        const extraRaw = f.order === 'TotalPoints' ? f.extra * 10 : 0;
        const nowRaw = base.raw + extraRaw, afterRaw = nowRaw + gain;
        const added = f.picks.filter(l => !beaten.has(String(l.level_id)));
        const bestAfter = added.reduce((b, l) => (l.position != null && (b == null || Number(l.position) < b) ? Number(l.position) : b), base.best);
        const me = (raw, count, best) => Pure.whatIfScore(f.order, { total: raw, raw: raw - extraRaw, count, best });
        now = await rankFor(me(nowRaw, base.n, base.best), f); after = added.length ? await rankFor(me(afterRaw, base.n + added.length, bestAfter), f, now ? now.page : undefined) : now;
        if (mine !== token) return;
        out.replaceChildren();
        const grid = el('div', 'fx-whatif-grid');
        const hardestName = (pos) => { const l = pos == null ? null : levelsOf(f.mode).find(x => Number(x.position) === pos); return l ? `#${pos} ${l.name}` : (pos != null ? `#${pos}` : 'none yet'); };
        const bigOf = (raw, count, best) => (f.order === 'ExtremeCount' ? plural(count, 'extreme') : f.order === 'Hardest' ? hardestName(best) : `${pts(f.order === 'RawPoints' ? raw - extraRaw : raw)} pts`);
        const tile = (title, big, rank, extraText) => { const t = el('div', 'fx-tile'); t.appendChild(el('div', 'fx-tile-title', title)); t.appendChild(el('div', 'fx-tile-big', big)); t.appendChild(el('div', 'fx-tile-sub', rank ? `Rank #${rank.rank.toLocaleString()} of ${Number(rank.of).toLocaleString()}` : 'Rank unavailable')); if (extraText) t.appendChild(el('div', 'fx-tile-sub dim', extraText)); return t; };
        const scopeText = `${Pure.LB_ORDERS.find(o => o[0] === f.order)[1].toLowerCase()}${f.country != null ? `, ${countryName(f.country) || `country ${f.country}`}` : ''}`;
        grid.appendChild(tile('Now', bigOf(nowRaw, base.n, base.best), now, plural(base.n, 'level') + (f.extra && f.order === 'TotalPoints' ? ` + ${f.extra} extra` : '') + ` · ${scopeText}`));
        const arrow = el('div', 'fx-arrow', '→'); grid.appendChild(arrow);
        const moved = now && after ? now.rank - after.rank : 0;
        const gainText = f.order === 'ExtremeCount' ? `+${plural(added.length, 'extreme')}` : f.order === 'Hardest' ? (bestAfter !== base.best ? `new hardest: ${hardestName(bestAfter)}` : 'hardest stays the same') : `+${pts(gain)} pts`;
        grid.appendChild(tile('After', bigOf(afterRaw, base.n + added.length, bestAfter), after, f.picks.length ? gainText + (moved > 0 ? ` · up ${plural(moved, 'place')}` : moved === 0 ? ' · same rank' : '') : 'pick a level above'));
        out.appendChild(grid);
        if (!now) out.appendChild(el('div', 'fx-note small', 'The leaderboard couldn’t be loaded, so there are no ranks. The points are still right.'));
      } catch (err) {
        if (mine === token) out.replaceChildren(el('div', 'fx-note', `Couldn’t work that out (${errMsg(err)}).`));
      }
    };
    recalc();
  };

  // ==========================================================================
  // Stats for the personal list
  // ==========================================================================
  let statsOn = false, statsYear = 'all', statsMonth = 'all', recapYear = null, statsTab = 'all';
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const STATS_TABS = [['all', 'All'], ['overview', 'Overview'], ['timeline', 'Timeline'], ['difficulty', 'Difficulty'], ['attempts', 'Attempts'], ['details', 'Details'], ['rank', 'Rank history'], ['recap', 'Yearly recap']];
  fx.statsTabs = STATS_TABS;
  const PALETTE = ['var(--accent)', '#60a5fa', '#4ade80', '#f472b6', '#a78bfa', '#facc15', '#2dd4bf', '#fb7185'];
  const sAvg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
  const sMedian = (a) => { if (!a.length) return null; const t = a.slice().sort((x, y) => x - y), m = t.length >> 1; return t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2; };
  const sSum = (a) => a.reduce((s, v) => s + v, 0);
  const sFmt = (n, dp = 0) => (n == null ? '—' : Number(n).toLocaleString(undefined, { maximumFractionDigits: dp }));
  const sPct = (n, of) => (of ? `${Math.round((n / of) * 100)}%` : '0%');
  const fmtD = (d) => (d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : '—');
  const dayDiff = (a, b) => Math.round((b - a) / 86400000);
  const spanText = (days) => { if (days == null) return '—'; if (days < 60) return plural(days, 'day'); const m = Math.round(days / 30.44); return m < 24 ? plural(m, 'month') : `${(m / 12).toFixed(1)} years`; };
  const physText = (v) => (v ? (/^[\d.]+$/.test(v) ? `${v} Phys` : v) : '');
  const sName = (x) => x.r.name || '—';
  // a level name that opens the level (the same [data-jump] links the rest of the app uses)
  const lvlLink = (x) => { const id = x.e.level_id ?? x.r.id, a = el('a', 'level-link', sName(x)); if (id != null) { a.href = '#'; a.dataset.jump = String(id); } return a; };
  const rich = (...parts) => { const s = el('span'); parts.forEach(p => s.appendChild(p instanceof Node ? p : document.createTextNode(String(p)))); return s; };
  const put = (parent, v) => { if (v instanceof Node) parent.appendChild(v); else parent.textContent = v; };
  const noteIf = (cond, text) => (cond ? el('div', 'fx-note small', text) : null);
  const copyMark = (node, text) => { node.classList.add('fx-copy'); if (text != null) node.dataset.copy = text; node.dataset.tip = node.dataset.tip || 'Click to copy'; return node; };

  // ---- axis scale: round numbers, a few guide lines ----
  function niceScale(max, want = 4) {
    if (!(max > 0)) return { max: 1, ticks: [0, 1] };
    const raw = max / want, mag = 10 ** Math.floor(Math.log10(raw)), norm = raw / mag;
    const step = Math.max(1, (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag), top = Math.ceil(max / step) * step, ticks = [];
    for (let v = 0; v <= top + step / 2; v += step) ticks.push(v);
    return { max: top, ticks };
  }
  const axisFmt = (v) => (v >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(+Number(v).toFixed(2)));

  // ---- charts ----
  // Rankings and shares of a whole: a bar per row (the name on the left, the value on the right)
  function bars(items, { max, fmt = (v) => v } = {}) { // items: [{label (text or node), value, tip}]
    const top = max || Math.max(1, ...items.map(i => i.value));
    const wrap = el('div', 'fx-bars');
    items.forEach(i => {
      const row = el('div', 'fx-bar-row'); if (i.tip) row.dataset.tip = i.tip;
      const label = el('span', 'fx-bar-label'); put(label, i.label); row.appendChild(label);
      const track = el('span', 'fx-bar-track'), fill = el('span', 'fx-bar-fill'); fill.style.width = `${Math.max(i.value ? 2 : 0, (i.value / top) * 100)}%`; track.appendChild(fill);
      row.append(track, el('span', 'fx-bar-val', fmt(i.value)));
      wrap.appendChild(copyMark(row, `${label.textContent}: ${fmt(i.value)}`));
    });
    return wrap;
  }
  // Values in order along a scale (years, tiers, ranges): columns with the numbers on the side, the names at the bottom and guide lines across
  // info(x): the small text after a level's name in the detail; rank(x): what the levels are ordered by (the hardest first by default)
  const infoDate = (x) => (x.date ? fmtD(x.date) : '—'), infoTier = (x) => (x.tier != null ? `tier ${fmtTier(x.tier)}` : '—');
  const infoWhen = (x) => `${infoDate(x)} · ${infoTier(x)}`, infoAtt = (x) => (x.attempts != null ? `${sFmt(x.attempts)} attempts` : '—'), infoPts = (x) => (x.points != null ? `${sFmt(x.points, 1)} pts` : '—');
  function columns(items, opts = {}) { // items: [{label, value, rows?, sub?, tip}]; sub: the item's own columns (a year's months), shown in place of its levels
    const { fmt = (v) => v.toLocaleString(), xTitle = '', yTitle = '', info = infoWhen, rank = (x) => (x.tier == null ? -1 : x.tier) } = opts;
    const sc = niceScale(Math.max(...items.map(i => i.value), 0)), chart = el('div', 'fx-chart' + (items.length > 18 ? ' dense' : ''));
    if (yTitle) chart.appendChild(el('div', 'fx-chart-ytitle', yTitle));
    const y = el('div', 'fx-chart-y'), plot = el('div', 'fx-chart-plot'), xs = el('div', 'fx-chart-x'), detail = el('div', 'fx-detail'), slots = [];
    detail.hidden = true;
    sc.ticks.forEach(t => {
      const lab = el('span', null, axisFmt(t)); lab.style.bottom = `${(t / sc.max) * 100}%`; y.appendChild(lab);
      const line = el('i', 'fx-grid' + (t === 0 ? ' base' : '')); line.style.bottom = `${(t / sc.max) * 100}%`; plot.appendChild(line);
    });
    const cols = el('div', 'fx-cols');
    let open = -1;
    const draw = () => { // the brace under the chart points up at the column; the levels it is made of sit inside it
      detail.replaceChildren();
      if (open < 0) { detail.hidden = true; return; }
      const it = items[open], rows = (it.rows || []).slice().sort((a, b) => rank(b) - rank(a) || sName(a).localeCompare(sName(b)));
      const pr = plot.getBoundingClientRect(), sr = slots[open].getBoundingClientRect(), W = Math.max(40, pr.width), t = Math.min(W - 24, Math.max(24, sr.left + sr.width / 2 - pr.left));
      const brace = el('div', 'fx-detail-brace');
      brace.innerHTML = `<svg viewBox="0 0 ${W.toFixed(0)} 16" preserveAspectRatio="none" aria-hidden="true"><path d="M0.75,16 C0.75,10 6,9 14,9 L${t - 16},9 C${t - 7},9 ${t - 5},3 ${t},0.75 C${t + 5},3 ${t + 7},9 ${t + 16},9 L${W - 14},9 C${W - 6},9 ${W - 0.75},10 ${W - 0.75},16"/></svg>`;
      const panel = el('div', 'fx-detail-panel'), head = el('div', 'fx-detail-head');
      head.appendChild(el('strong', null, it.sub ? `${it.label}: ${plural(rows.length, 'level')} · by month` : `${it.label}: ${plural(rows.length, 'level')}${xTitle ? ` · ${xTitle.toLowerCase()}` : ''}`));
      const acts = el('div', 'fx-stat-actions'), copy = el('button', 'btn btn-ghost small-btn', 'Copy'); copy.type = 'button';
      if (it.sub) copy.hidden = true; // the months have their own Copy
      copy.addEventListener('click', () => copyText(rows.map(x => `${sName(x)} — ${info(x)}`).join('\n'), `${rows.length} levels`));
      const close = el('button', 'fx-x'); close.type = 'button'; close.setAttribute('aria-label', 'Close');
      close.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/></svg>';
      close.addEventListener('click', () => { open = -1; mark(); draw(); });
      acts.append(copy, close); head.appendChild(acts);
      if (it.sub) { // a year opens a chart of its months; a month opens its levels
        acts.replaceChildren(close);
        panel.append(head, columns(it.sub, { ...opts, xTitle: 'Month' })); detail.append(brace, panel); detail.hidden = false; return;
      }
      const list = el('div', 'fx-detail-list');
      rows.slice(0, 150).forEach(x => { const r = el('div', 'fx-detail-row'); r.append(lvlLink(x), el('span', 'dim', info(x))); list.appendChild(r); });
      panel.append(head, list); if (rows.length > 150) panel.appendChild(el('div', 'fx-note small', `The first 150 of ${rows.length} are shown.`));
      detail.append(brace, panel); detail.hidden = false;
    };
    const mark = () => slots.forEach((s, k) => s.classList.toggle('sel', k === open));
    items.forEach((i, k) => {
      const slot = el('div', 'fx-slot'), bar = el('span', 'fx-col-bar' + (i.value ? '' : ' zero')), has = !!(i.rows && i.rows.length);
      if (i.value) { bar.style.height = `${(i.value / sc.max) * 100}%`; bar.appendChild(el('span', 'fx-col-val', fmt(i.value))); }
      slot.appendChild(bar); slot.dataset.tip = i.tip || `${i.label}: ${fmt(i.value)}${has ? ' · click for the levels' : ''}`;
      if (has) { slot.classList.add('has-detail'); slot.addEventListener('click', () => { open = open === k ? -1 : k; mark(); draw(); }); }
      slots.push(slot); cols.appendChild(slot); xs.appendChild(el('span', null, i.label));
    });
    plot.appendChild(cols); chart.append(y, plot, xs, detail);
    if (xTitle) chart.appendChild(el('div', 'fx-chart-xtitle', xTitle));
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (open >= 0 && chart.isConnected) draw(); }).observe(plot);
    return chart;
  }
  // Something that builds up over time: a line with dates under it and counts beside it
  function lineChart(dates, { yTitle = 'Levels', xTitle = 'Date' } = {}) { // dates: sorted Date objects, one per completion
    const W = 1000, H = 250, L = 54, R = 14, T = 22, B = 44, w = W - L - R, h = H - T - B, n = dates.length;
    const sc = niceScale(n), t0 = +dates[0], span = Math.max(1, +dates[n - 1] - t0);
    const X = (t) => L + ((t - t0) / span) * w, Y = (v) => T + (1 - v / sc.max) * h;
    const pts = [[X(t0), Y(0)]]; dates.forEach((d, i) => { pts.push([X(+d), Y(i)]); pts.push([X(+d), Y(i + 1)]); });
    const path = pts.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' L');
    const short = span < 120 * 86400000, tick = (t) => { const d = new Date(t); return short ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}` : `${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
    const grid = sc.ticks.map(v => `<line class="fx-line-grid${v === 0 ? ' base' : ''}" x1="${L}" y1="${Y(v).toFixed(1)}" x2="${W - R}" y2="${Y(v).toFixed(1)}"/><text x="${L - 8}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${axisFmt(v)}</text>`).join('');
    const xt = Array.from({ length: 6 }, (_, i) => { const t = t0 + (span * i) / 5, x = X(t); return `<line class="fx-line-tick" x1="${x.toFixed(1)}" y1="${T + h}" x2="${x.toFixed(1)}" y2="${T + h + 5}"/><text x="${x.toFixed(1)}" y="${T + h + 20}" text-anchor="${i === 0 ? 'start' : i === 5 ? 'end' : 'middle'}">${escapeHtml(tick(t))}</text>`; }).join('');
    const wrap = el('div', 'fx-line');
    wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Completions added up over time">${grid}<path class="fx-line-area" d="M${path} L${X(+dates[n - 1]).toFixed(1)},${Y(0).toFixed(1)} Z"/><path class="fx-line-path" d="M${path}"/>${xt}<text class="fx-line-title" x="${L}" y="12" text-anchor="start">${escapeHtml(yTitle)}</text><text class="fx-line-title" x="${W - R}" y="${H - 4}" text-anchor="end">${escapeHtml(xTitle)}</text></svg>`;
    return wrap;
  }
  // Parts of a whole (physics, video sites): a ring with a legend
  function donut(items, total) { // items: [{label, value, none?}]
    const R = 42, C = 2 * Math.PI * R; let off = 0;
    const wrap = el('div', 'fx-donut-wrap'), ring = el('div', 'fx-donut');
    const segs = items.map((i, k) => { const len = (i.value / total) * C, col = i.none ? 'var(--text-faint)' : PALETTE[k % PALETTE.length], s = `<circle r="${R}" cx="60" cy="60" fill="none" stroke="${col}" stroke-width="18" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 60 60)"/>`; off += len; return s; }).join('');
    ring.innerHTML = `<svg viewBox="0 0 120 120" role="img"><circle r="${R}" cx="60" cy="60" fill="none" stroke="var(--glass-hi)" stroke-width="18"/>${segs}<text x="60" y="58" text-anchor="middle" class="fx-donut-big">${total}</text><text x="60" y="73" text-anchor="middle" class="fx-donut-sub">levels</text></svg>`;
    const legend = el('div', 'fx-legend');
    items.forEach((i, k) => {
      const r = el('div', 'fx-legend-row'), sw = el('i', 'fx-swatch'); sw.style.background = i.none ? 'var(--text-faint)' : PALETTE[k % PALETTE.length];
      r.append(sw, el('span', 'fx-legend-name', i.label), el('span', 'fx-legend-val', `${i.value} · ${sPct(i.value, total)}`));
      legend.appendChild(copyMark(r, `${i.label}: ${i.value} (${sPct(i.value, total)})`));
    });
    wrap.append(ring, legend); return wrap;
  }
  function table(heads, rows, cols) { // cols: the grid template; a head starting with '>' is right aligned; cells are text or nodes
    const t = el('div', 'fx-table'); t.style.setProperty('--cols', cols);
    const line = (cells, cls) => { const r = el('div', 'fx-tr' + (cls ? ' ' + cls : '')); cells.forEach((c, i) => { const s = el('span', 'fx-td' + (heads[i].startsWith('>') ? ' num' : '')); put(s, c); r.appendChild(s); }); return r; };
    t.appendChild(line(heads.map(h => h.replace(/^>/, '')), 'head'));
    rows.forEach(r => { const row = line(r.cells, r.on ? 'on' : ''); copyMark(row); t.appendChild(row); });
    return t;
  }
  const kvList = (pairs) => { const lines = el('div', 'fx-recap'); pairs.forEach(([k, v]) => { const r = el('div', 'fx-recap-row'), val = el('span', 'fx-recap-v'); put(val, v); r.append(el('span', 'fx-recap-k', k), val); lines.appendChild(copyMark(r)); }); return lines; };
  const tilesOf = (list) => { const t = el('div', 'fx-tiles'); list.forEach(([big, small, sub]) => { const x = el('div', 'fx-tile'), b = el('div', 'fx-tile-big'); put(b, big); x.append(b, el('div', 'fx-tile-title', small)); if (sub) { const s = el('div', 'fx-tile-sub dim'); put(s, sub); x.appendChild(s); } t.appendChild(copyMark(x)); }); return t; };
  function secOf(title, ...kids) { const s = el('div', 'fx-stat-sec'), h = el('div', 'fx-stat-title'); h.appendChild(el('strong', null, title)); s.appendChild(h); kids.forEach(k => { if (k) s.appendChild(k instanceof Node ? k : el('div', 'fx-note small', k)); }); return s; }
  const grid2 = (...secs) => { const g = el('div', 'fx-stat-grid'); secs.forEach(s => g.appendChild(s)); return g; };

  // everything the tabs show is worked out from the entries the list already holds
  function statsData() {
    const entries = plEntries();
    const all = entries.filter(plIsDone).map(e => {
      const r = plResolve(e), date = plDate(e.date);
      return { e, r, date, attempts: num(e.attempts), tier: r.tier, points: r.pointsNum, clears: Number(e.completions ?? 1) || 1, phys: physText(plPhysicsOf(e)), version: e.version || '', video: e.video || '' };
    });
    const runs = entries.filter(e => !plIsDone(e));
    const allDated = all.filter(x => x.date), years = [...new Set(allDated.map(x => x.date.getFullYear()))].sort((a, b) => a - b);
    if (statsYear !== 'all' && !years.includes(Number(statsYear))) statsYear = 'all';
    if (recapYear == null || !years.includes(recapYear)) recapYear = years.length ? years[years.length - 1] : null;
    const filtered = statsYear !== 'all' || statsMonth !== 'all';
    const rows = !filtered ? all : all.filter(x => x.date && (statsYear === 'all' || x.date.getFullYear() === Number(statsYear)) && (statsMonth === 'all' || x.date.getMonth() === Number(statsMonth)));
    return { all, runs, years, rows, dated: rows.filter(x => x.date), allDated, filtered };
  }
  const periodWord = () => (statsYear === 'all' && statsMonth === 'all' ? 'all time' : statsMonth === 'all' ? String(statsYear) : statsYear === 'all' ? `${MONTHS_LONG[statsMonth]}, all years` : `${MONTHS_LONG[statsMonth]} ${statsYear}`);
  // one value per year, per month of a year, per day of a month: whichever the chosen period calls for
  function periodSeries(d, val) {
    const mk = (label, rows) => ({ label, rows, value: sSum(rows.map(val)) });
    if (statsYear === 'all') return { unit: 'year', items: d.years.map(y => { const inY = d.dated.filter(x => x.date.getFullYear() === y); return { ...mk(String(y), inY), sub: MONTHS.map((m, i) => mk(m, inY.filter(x => x.date.getMonth() === i))) }; }) };
    if (statsMonth === 'all') return { unit: 'month', items: MONTHS.map((m, i) => mk(m, d.dated.filter(x => x.date.getMonth() === i))) };
    const n = new Date(Number(statsYear), Number(statsMonth) + 1, 0).getDate();
    return { unit: 'day', items: Array.from({ length: n }, (_, i) => mk(String(i + 1), d.dated.filter(x => x.date.getDate() === i + 1))) };
  }
  // levels that were the hardest one beaten up to their date (several on one day: the hardest of that day)
  function hardestRecords(allDated) {
    const list = allDated.filter(x => x.tier != null).sort((a, b) => a.date - b.date);
    const out = []; let best = -Infinity;
    for (let i = 0; i < list.length;) {
      let j = i; while (j < list.length && +list[j].date === +list[i].date) j++;
      const day = list.slice(i, j), top = day.reduce((m, x) => (x.tier > m.tier ? x : m), day[0]);
      if (top.tier > best) { out.push(top); best = top.tier; }
      i = j;
    }
    return out;
  }
  const monthKey = (d) => d.getFullYear() * 12 + d.getMonth();
  function longestBreak(dated) {
    const s = dated.slice().sort((a, b) => a.date - b.date); let best = null;
    for (let i = 1; i < s.length; i++) { const d = dayDiff(s[i - 1].date, s[i].date); if (!best || d > best.days) best = { days: d, from: s[i - 1], to: s[i] }; }
    return best;
  }
  function bestMonthStreak(dated) {
    const ks = [...new Set(dated.map(x => monthKey(x.date)))].sort((a, b) => a - b); let best = 0, run = 0;
    ks.forEach((k, i) => { run = i && k === ks[i - 1] + 1 ? run + 1 : 1; best = Math.max(best, run); });
    return best;
  }
  const noRows = (title) => secOf(title, `No completions in ${periodWord()}.`);

  // ---- the tabs ----
  function tabOverview(d) {
    const { rows, dated } = d, box = el('div', 'fx-tabbody');
    const att = rows.filter(x => x.attempts != null), tiers = rows.filter(x => x.tier != null).map(x => x.tier);
    const hardest = rows.filter(x => x.tier != null).sort((a, b) => b.tier - a.tier)[0];
    const ds = dated.map(x => x.date).sort((a, b) => a - b);
    box.appendChild(tilesOf([
      [String(rows.length), 'Completions', d.runs.length && !d.filtered ? `+ ${plural(d.runs.length, 'run')} recorded` : `${sFmt(sSum(rows.map(x => x.clears)))} clears in total`],
      [sFmt(sSum(rows.map(x => x.points || 0)), 1), 'Points', rows.length ? `${sFmt(sAvg(rows.map(x => x.points || 0)), 1)} per level` : ''],
      [att.length ? sFmt(sSum(att.map(x => x.attempts))) : '—', 'Total attempts', att.length ? `${sFmt(sAvg(att.map(x => x.attempts)))} per level` : 'add attempts to see more'],
      [hardest ? lvlLink(hardest) : '—', 'Hardest (by tier)', hardest ? `tier ${fmtTier(hardest.tier)}` : 'no tiers yet'],
      [tiers.length ? sFmt(sAvg(tiers), 2) : '—', 'Average tier', tiers.length ? `median ${sFmt(sMedian(tiers), 2)}` : ''],
      [ds.length ? spanText(dayDiff(ds[0], ds[ds.length - 1])) : '—', 'Active span', ds.length ? `${fmtD(ds[0])} → ${fmtD(ds[ds.length - 1])}` : 'no dates yet'],
    ]));
    const withName = (x, tail) => (x ? rich(lvlLink(x), tail(x)) : '—');
    const byPos = rows.filter(x => x.r.position != null).sort((a, b) => a.r.position - b.r.position)[0];
    const easiest = rows.filter(x => x.tier != null).sort((a, b) => a.tier - b.tier)[0];
    const most = att.slice().sort((a, b) => b.attempts - a.attempts)[0], fewest = att.slice().sort((a, b) => a.attempts - b.attempts)[0];
    const topPts = rows.filter(x => x.points != null).sort((a, b) => b.points - a.points)[0];
    const last = dated.slice().sort((a, b) => b.date - a.date)[0], lastAll = d.allDated.slice().sort((a, b) => b.date - a.date)[0];
    box.appendChild(secOf('Highlights', rows.length ? kvList([
      ['Hardest by AREDL placement', withName(byPos, x => ` (Top ${x.r.position})`)],
      ['Easiest by tier', withName(easiest, x => ` (tier ${fmtTier(x.tier)})`)],
      ['Most attempts', withName(most, x => ` (${sFmt(x.attempts)})`)],
      ['Fewest attempts', withName(fewest, x => ` (${sFmt(x.attempts)})`)],
      ['Highest points', withName(topPts, x => ` (${sFmt(x.points, 2)})`)],
      ['Latest completion', withName(last, x => ` · ${fmtD(x.date)}`)],
      ['Since the last completion', lastAll ? spanText(Math.max(0, dayDiff(lastAll.date, new Date()))) : '—'],
      ['Completed more than once', `${rows.filter(x => x.clears > 1).length} of ${rows.length}`],
    ]) : `No completions in ${periodWord()}.`));
    const N = rows.length;
    const items = [['Date', rows.filter(x => x.date).length], ['Attempts', att.length], ['Tier', rows.filter(x => x.tier != null).length], ['Physics', rows.filter(x => x.phys).length], ['Version', rows.filter(x => x.version).length], ['Video', rows.filter(x => x.video).length]]
      .map(([label, n]) => ({ label, value: n, tip: `${label}: ${n} of ${N} entries (${sPct(n, N)}) · click to copy` }));
    if (N) box.appendChild(secOf('Data filled in', bars(items, { max: N, fmt: (v) => `${v} of ${N}` }), 'The charts in the other sections only count entries that have the value they chart.'));
    return box;
  }
  function tabTimeline(d) {
    const { dated, allDated } = d, box = el('div', 'fx-tabbody');
    if (!allDated.length) { box.appendChild(secOf('Timeline', 'None of your completions have a date yet.')); return box; }
    if (!dated.length) { box.appendChild(noRows('Timeline')); return box; }
    const byMonth = new Map(); dated.forEach(x => byMonth.set(monthKey(x.date), (byMonth.get(monthKey(x.date)) || 0) + 1));
    const ds = dated.map(x => x.date).sort((a, b) => a - b);
    const brk = longestBreak(dated), hardOnes = hardestRecords(allDated);
    const months = monthKey(ds[ds.length - 1]) - monthKey(ds[0]) + 1;
    const topMonth = [...byMonth.entries()].sort((a, b) => b[1] - a[1])[0];
    const sinceLast = Math.max(0, dayDiff(allDated.reduce((m, x) => (x.date > m ? x.date : m), allDated[0].date), new Date()));
    box.appendChild(tilesOf([
      [String(dated.length), 'Dated completions', periodWord()],
      [sFmt(dated.length / months, 1), 'Per month', `over ${plural(months, 'month')}`],
      [String(topMonth[1]), 'Busiest month', `${MONTHS[topMonth[0] % 12]} ${Math.floor(topMonth[0] / 12)}`],
      [brk ? spanText(brk.days) : '—', 'Longest break', brk ? `${fmtD(brk.from.date)} → ${fmtD(brk.to.date)}` : 'needs two dates'],
      [String(bestMonthStreak(dated)), 'Month streak', 'most months in a row with a completion'],
      [spanText(sinceLast), 'Since the last one', 'all time'],
    ]));
    const per = periodSeries(d, () => 1), cap = (s) => s[0].toUpperCase() + s.slice(1);
    box.appendChild(secOf(`Completions per ${per.unit}`, columns(per.items, { xTitle: cap(per.unit), yTitle: 'Levels' }), noteIf(d.rows.length > dated.length, `${plural(d.rows.length - dated.length, 'completion')} without a date aren’t counted here.`)));
    const pts = periodSeries(d, (x) => x.points || 0);
    if (pts.items.some(i => i.value)) box.appendChild(secOf(`Points per ${pts.unit}`, columns(pts.items, { xTitle: cap(pts.unit), yTitle: 'Points', fmt: (v) => sFmt(v, 1), info: infoPts, rank: (x) => x.points || 0 })));
    if (ds.length > 1) box.appendChild(secOf('Completions added up', lineChart(ds, { yTitle: 'Levels completed', xTitle: 'Date' })));
    const yRows = d.years.map(y => {
      const r = allDated.filter(x => x.date.getFullYear() === y), t = r.filter(x => x.tier != null), a = r.filter(x => x.attempts != null), h = t.slice().sort((p, q) => q.tier - p.tier)[0];
      return { on: String(y) === String(statsYear), cells: [String(y), String(r.length), sFmt(sSum(r.map(x => x.points || 0)), 1), a.length ? sFmt(sSum(a.map(x => x.attempts))) : '—', t.length ? sFmt(sAvg(t.map(x => x.tier)), 2) : '—', h ? rich(lvlLink(h), ` (${fmtTier(h.tier)})`) : '—'] };
    });
    box.appendChild(secOf('Year by year', table(['Year', '>Levels', '>Points', '>Attempts', '>Avg tier', 'Hardest'], yRows, '70px 70px 90px 100px 80px minmax(140px,1fr)'), 'Always shows every year; the selected year is highlighted.'));
    box.appendChild(grid2(
      secOf('By month of the year', columns(MONTHS.map((m, i) => { const r = dated.filter(x => x.date.getMonth() === i); return { label: m, value: r.length, rows: r }; }), { xTitle: 'Month', yTitle: 'Levels' })),
      secOf('By day of the week', columns(WEEKDAYS.map((w, i) => { const r = dated.filter(x => (x.date.getDay() + 6) % 7 === i); return { label: w, value: r.length, rows: r }; }), { xTitle: 'Day', yTitle: 'Levels' })),
    ));
    if (hardOnes.length) {
      const shown = hardOnes.slice(-12).reverse();
      box.appendChild(secOf('Hardest level so far, over time', table(['Date', 'Level', '>Tier', '>Days after the previous'], shown.map(x => { const prev = hardOnes[hardOnes.indexOf(x) - 1]; return { cells: [fmtD(x.date), lvlLink(x), fmtTier(x.tier), prev ? sFmt(dayDiff(prev.date, x.date)) : '—'] }; }), '100px minmax(140px,1fr) 80px 170px'),
        hardOnes.length > shown.length ? `The latest ${shown.length} of ${hardOnes.length} are shown.` : null));
    }
    return box;
  }
  function tabDifficulty(d) {
    const { rows } = d, box = el('div', 'fx-tabbody'), withTier = rows.filter(x => x.tier != null), tiers = withTier.map(x => x.tier);
    if (!rows.length) { box.appendChild(noRows('Difficulty')); return box; }
    box.appendChild(tilesOf([
      [tiers.length ? sFmt(sAvg(tiers), 2) : '—', 'Average tier'], [tiers.length ? sFmt(sMedian(tiers), 2) : '—', 'Median tier'],
      [tiers.length ? sFmt(Math.max(...tiers), 2) : '—', 'Highest tier'], [tiers.length ? sFmt(Math.min(...tiers), 2) : '—', 'Lowest tier'],
    ]));
    if (withTier.length) {
      const lo = Math.floor(Math.min(...tiers)), hi = Math.floor(Math.max(...tiers)), cnt = new Map(); withTier.forEach(x => cnt.set(Math.floor(x.tier), (cnt.get(Math.floor(x.tier)) || 0) + 1));
      const items = []; for (let t = lo; t <= hi; t++) items.push({ label: String(t), value: cnt.get(t) || 0, rows: withTier.filter(x => Math.floor(x.tier) === t) });
      box.appendChild(secOf('Levels by tier', columns(items, { xTitle: 'Tier', yTitle: 'Levels', info: (x) => `tier ${fmtTier(x.tier)} · ${x.r.placement}` }), noteIf(rows.length > withTier.length, `${plural(rows.length - withTier.length, 'level')} without a tier aren’t counted here.`)));
    }
    const groups = new Map(); rows.forEach(x => { const k = x.r.difficulty || 'No difficulty'; (groups.get(k) || groups.set(k, []).get(k)).push(x); });
    const order = (k) => { const i = DEMON_DIFFS.findIndex(df => df.name === k); return i < 0 ? -1 : i; };
    const dRows = [...groups.entries()].sort((a, b) => order(b[0]) - order(a[0])).map(([k, r]) => {
      const a = r.filter(x => x.attempts != null);
      const share = el('span', 'fx-share'), bar = el('span', 'fx-share-bar'); bar.style.width = `${(r.length / rows.length) * 100}%`; share.append(bar, el('span', null, sPct(r.length, rows.length)));
      return { cells: [k, String(r.length), share, sFmt(sSum(r.map(x => x.points || 0)), 1), a.length ? sFmt(sAvg(a.map(x => x.attempts))) : '—'] };
    });
    box.appendChild(secOf('By difficulty', table(['Difficulty', '>Levels', 'Share', '>Points', '>Avg attempts'], dRows, 'minmax(150px,1fr) 70px minmax(110px,1fr) 90px 120px')));
    const edges = [[1, 25, '1–25'], [26, 50, '26–50'], [51, 75, '51–75'], [76, 100, '76–100'], [101, 150, '101–150'], [151, 250, '151–250'], [251, 1e9, '251+']];
    const pItems = edges.map(([a, b, label]) => { const r = rows.filter(x => x.r.position != null && x.r.position >= a && x.r.position <= b); return { label, value: r.length, rows: r }; });
    const unplacedRows = rows.filter(x => x.r.position == null); if (unplacedRows.length) pItems.push({ label: 'None', value: unplacedRows.length, rows: unplacedRows, tip: `${plural(unplacedRows.length, 'level')} the list has no position for (legacy or removed)` });
    box.appendChild(secOf('By AREDL placement', columns(pItems, { xTitle: 'Placement (top …)', yTitle: 'Levels', info: (x) => (x.r.position != null ? `Top ${x.r.position}` : 'not placed'), rank: (x) => -(x.r.position == null ? 1e9 : x.r.position) })));
    const top = withTier.slice().sort((a, b) => b.tier - a.tier).slice(0, 10);
    box.appendChild(secOf('Ten hardest', top.length ? table(['#', 'Level', '>Tier', '>AREDL', '>Points', 'Date'], top.map((x, i) => ({ cells: [String(i + 1), lvlLink(x), fmtTier(x.tier), x.r.placement, x.r.points, x.date ? fmtD(x.date) : '—'] })), '40px minmax(140px,1fr) 80px 90px 90px 100px') : 'No levels with a tier.'));
    return box;
  }
  // attempts are counted in ranges that suit hard levels: under 1k, then 1–2.5k, 2.5–5k, 5–10k, 10–15k, 15–20k and one column per 10k after that
  function attemptRanges(max) {
    const r = [[0, 1000, '0–1k'], [1000, 2500, '1–2.5k'], [2500, 5000, '2.5–5k'], [5000, 10000, '5–10k'], [10000, 15000, '10–15k'], [15000, 20000, '15–20k']];
    for (let lo = 20000; lo <= max; lo += 10000) r.push([lo, lo + 10000, `${lo / 1000}–${(lo + 10000) / 1000}k`]);
    return r;
  }
  function tabAttempts(d) {
    const { rows } = d, box = el('div', 'fx-tabbody'), att = rows.filter(x => x.attempts != null);
    if (!att.length) { box.appendChild(secOf('Attempts', rows.length ? 'Add attempt counts to your entries to see them here.' : `No completions in ${periodWord()}.`)); return box; }
    const v = att.map(x => x.attempts), byMost = att.slice().sort((a, b) => b.attempts - a.attempts), byFewest = att.slice().reverse().sort((a, b) => a.attempts - b.attempts);
    box.appendChild(tilesOf([
      [sFmt(sSum(v)), 'Total attempts', `${plural(att.length, 'level')} with attempts`], [sFmt(sAvg(v)), 'Average', 'per level'], [sFmt(sMedian(v)), 'Median', 'half took fewer'],
      [sFmt(byMost[0].attempts), 'Most', lvlLink(byMost[0])], [sFmt(byFewest[0].attempts), 'Fewest', lvlLink(byFewest[0])],
    ]));
    const ranges = attemptRanges(byMost[0].attempts);
    box.appendChild(secOf('How many attempts levels took', columns(ranges.map(([a, b, label]) => { const r = att.filter(x => x.attempts >= a && x.attempts < b); return { label, value: r.length, rows: r }; }), { xTitle: 'Attempts', yTitle: 'Levels', info: infoAtt, rank: (x) => x.attempts }), noteIf(rows.length > att.length, `${plural(rows.length - att.length, 'completion')} without attempts aren’t counted in this tab.`)));
    const tg = [[1, 9, '1–9'], [10, 14, '10–14'], [15, 19, '15–19'], [20, 24, '20–24'], [25, 29, '25–29'], [30, 34, '30–34'], [35, 99, '35+']];
    const tItems = tg.map(([a, b, label]) => { const r = att.filter(x => x.tier != null && Math.floor(x.tier) >= a && Math.floor(x.tier) <= b); return { label, value: r.length ? Math.round(sAvg(r.map(x => x.attempts))) : 0, n: r.length, rows: r }; });
    if (tItems.some(i => i.n)) box.appendChild(secOf('Average attempts by tier', columns(tItems.map(i => ({ label: i.label, value: i.value, rows: i.rows, tip: `Tier ${i.label}: ${sFmt(i.value)} on average, ${plural(i.n, 'level')} · click for the levels` })), { xTitle: 'Tier', yTitle: 'Average attempts', info: (x) => `${infoAtt(x)} · ${infoTier(x)}`, rank: (x) => x.attempts }), 'Click a column to see the levels in the group.'));
    const per = periodSeries(d, (x) => x.attempts || 0), cap = per.unit[0].toUpperCase() + per.unit.slice(1);
    if (per.items.some(i => i.value)) box.appendChild(secOf(`Attempts per ${per.unit}`, columns(per.items, { xTitle: cap, yTitle: 'Attempts', info: (x) => `${infoAtt(x)} · ${infoDate(x)}`, rank: (x) => x.attempts || 0 })));
    const list = (arr) => bars(arr.slice(0, 10).map(x => ({ label: lvlLink(x), value: x.attempts, tip: `${sName(x)}${x.tier != null ? ` · tier ${fmtTier(x.tier)}` : ''} · click to copy` })), { fmt: (x) => x.toLocaleString(), max: Math.max(...arr.slice(0, 10).map(x => x.attempts)) });
    box.appendChild(grid2(secOf('Most attempts', list(byMost)), secOf('Fewest attempts', list(byFewest))));
    return box;
  }
  function tabDetails(d) {
    const { rows } = d, box = el('div', 'fx-tabbody');
    if (!rows.length) { box.appendChild(noRows('Details')); return box; }
    const count = (f, none) => { const m = new Map(); rows.forEach(x => { const k = f(x) || none; m.set(k, (m.get(k) || 0) + 1); }); return m; };
    const shares = (m, none) => [...m.entries()].sort((a, b) => (a[0] === none) - (b[0] === none) || b[1] - a[1]).map(([label, value]) => ({ label, value, none: label === none }));
    const verKey = (s) => s.split('.').map(n => Number(n) || 0), verCmp = (a, b) => { const x = verKey(a), y = verKey(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };
    const vm = count(x => x.version, 'Not set'), vRows = (k) => rows.filter(x => (x.version || 'Not set') === k), vItems = [...vm.keys()].filter(k => k !== 'Not set').sort(verCmp).map(k => ({ label: k, value: vm.get(k), rows: vRows(k) }));
    if (vm.has('Not set')) vItems.push({ label: 'Not set', value: vm.get('Not set'), rows: vRows('Not set') });
    const site = (u) => (!u ? 'No video' : /youtu/i.test(u) ? 'YouTube' : /medal\.tv/i.test(u) ? 'Medal' : /twitch\.tv/i.test(u) ? 'Twitch' : 'Other site');
    const multi = rows.filter(x => x.clears > 1).sort((a, b) => b.clears - a.clears);
    box.appendChild(grid2(
      secOf('Physics', donut(shares(count(x => x.phys, 'Not set'), 'Not set'), rows.length)),
      secOf('Videos', donut(shares(count(x => site(x.video), 'No video'), 'No video'), rows.length))));
    box.appendChild(secOf('Game version', columns(vItems, { xTitle: 'Version', yTitle: 'Levels' })));
    box.appendChild(secOf('Completed more than once', multi.length ? bars(multi.slice(0, 10).map(x => ({ label: lvlLink(x), value: x.clears, tip: `${sName(x)} · click to copy` })), { fmt: (x) => `${x}×` }) : 'Every level here has one completion.'));
    return box;
  }
  // for the Discord bot: the figures behind /stats, and the recap card's own export button pressed without showing the view
  fx.botStats = async (mode, recap, year) => {
    await loadPersonal(); await ensureLevels(mode);
    const keep = [tabModes.personal, statsYear, statsMonth, recapYear];
    tabModes.personal = mode; statsYear = 'all'; statsMonth = 'all'; recapYear = year || null;
    try {
      const d = statsData();
      if (recap) { [...tabRecap(d, mode).querySelectorAll('button')].find(b => b.textContent === 'Export as card')?.click(); return null; }
      const top = (list, f) => list.filter(x => x[f] != null).sort((a, b) => b[f] - a[f])[0];
      const hard = top(d.all, 'tier'), most = top(d.all, 'attempts'), last = d.allDated.slice().sort((a, b) => b.date - a.date)[0];
      const tiers = d.all.filter(x => x.tier != null);
      return { completions: d.all.length, runs: d.runs.length, points: Math.round(sSum(d.all.map(x => x.points || 0)) * 10) / 10, attempts: sSum(d.all.map(x => x.attempts || 0)),
        hardest: hard ? `${hard.r.name} (tier ${hard.r.tier})` : '', most: most ? `${most.r.name} (${most.attempts.toLocaleString('en-GB')})` : '', average: tiers.length ? Math.round(sAvg(tiers.map(x => x.tier)) * 100) / 100 : null,
        latest: last ? last.r.name : '', latestAt: last ? last.date.getTime() : null, years: d.years };
    } finally { [tabModes.personal, statsYear, statsMonth, recapYear] = keep; }
  };
  function tabRecap(d, mode) {
    const box = el('div', 'fx-tabbody');
    if (!d.years.length) { box.appendChild(secOf('Yearly recap', 'None of your completions have a date yet.')); return box; }
    const sec = el('div', 'fx-stat-sec recap'), h = el('div', 'fx-stat-title'); h.appendChild(el('strong', null, 'Yearly recap'));
    const act = el('div', 'fx-stat-actions');
    const sel = el('select', 'fx-select'); [...d.years].reverse().forEach(y => { const o = el('option', null, String(y)); o.value = String(y); sel.appendChild(o); });
    sel.value = String(recapYear); sel.addEventListener('change', () => { recapYear = Number(sel.value); renderStats(); }); act.appendChild(sel); h.appendChild(act); sec.appendChild(h);
    const inYear = d.allDated.filter(x => x.date.getFullYear() === recapYear), prev = d.allDated.filter(x => x.date.getFullYear() === recapYear - 1);
    const delta = (a, b, dp = 0) => (b == null || !prev.length ? '' : ` (${a >= b ? '+' : '−'}${sFmt(Math.abs(a - b), dp)} vs ${recapYear - 1})`);
    const ptsY = sSum(inYear.map(x => x.points || 0)), ptsP = sSum(prev.map(x => x.points || 0));
    const attY = inYear.filter(x => x.attempts != null), attP = prev.filter(x => x.attempts != null);
    const tierY = inYear.filter(x => x.tier != null), hy = tierY.slice().sort((a, b) => b.tier - a.tier)[0], ay = attY.slice().sort((a, b) => b.attempts - a.attempts)[0], fy = attY.slice().sort((a, b) => a.attempts - b.attempts)[0];
    const perMonth = MONTHS.map((_, i) => inYear.filter(x => x.date.getMonth() === i).length), best = Math.max(...perMonth);
    const ds = inYear.map(x => x.date).sort((a, b) => a - b), brk = longestBreak(inYear);
    const records = hardestRecords(d.allDated).filter(x => x.date.getFullYear() === recapYear);
    const hardLine = hy ? `${hy.r.name} (tier ${hy.r.tier})` : '', mostLine = ay ? `${ay.r.name} (${ay.attempts.toLocaleString()})` : '', busy = best ? `${MONTHS[perMonth.indexOf(best)]} (${best})` : '';
    sec.appendChild(kvList([
      ['Completions', `${inYear.length}${delta(inYear.length, prev.length)}`],
      ['Points earned', `${sFmt(ptsY, 1)}${delta(ptsY, ptsP, 1)}`],
      ['Total attempts', attY.length ? `${sFmt(sSum(attY.map(x => x.attempts)))}${attP.length ? delta(sSum(attY.map(x => x.attempts)), sSum(attP.map(x => x.attempts))) : ''}` : '—'],
      ['Average tier', tierY.length ? sFmt(sAvg(tierY.map(x => x.tier)), 2) : '—'],
      ['Hardest', hy ? rich(lvlLink(hy), ` (tier ${hy.r.tier})`) : '—'],
      ['Most attempts', ay ? rich(lvlLink(ay), ` (${ay.attempts.toLocaleString()})`) : '—'],
      ['Fewest attempts', fy ? rich(lvlLink(fy), ` (${fy.attempts.toLocaleString()})`) : '—'],
      ['Average attempts', attY.length ? sFmt(sAvg(attY.map(x => x.attempts))) : '—'],
      ['New hardest levels', String(records.length)],
      ['Busiest month', busy || '—'],
      ['Longest break', brk ? `${spanText(brk.days)} (${fmtD(brk.from.date)} → ${fmtD(brk.to.date)})` : '—'],
      ['First → last', ds.length ? `${fmtD(ds[0])} → ${fmtD(ds[ds.length - 1])}` : '—'],
    ]));
    sec.appendChild(columns(MONTHS.map((m, i) => ({ label: m, value: perMonth[i], rows: inYear.filter(x => x.date.getMonth() === i) })), { xTitle: 'Month', yTitle: 'Levels' }));
    const expo = el('button', 'btn btn-ghost small-btn', 'Export as card'); expo.type = 'button';
    expo.addEventListener('click', () => fx.openRecapCard({
      year: recapYear, mode, count: inYear.length, prev: prev.length ? prev.length : null, points: ptsY ? ptsY.toLocaleString(undefined, { maximumFractionDigits: 1 }) : '',
      hardest: hardLine, attempts: mostLine, busiest: busy,
      dates: ds.length ? `${fmtD(ds[0])} → ${fmtD(ds[ds.length - 1])}` : '', perMonth, picLevel: hy && hy.r.id ? { level: { level_id: hy.r.id, name: hy.r.name }, mode } : null,
    }));
    act.insertBefore(expo, sel);
    box.appendChild(sec);
    return box;
  }

  // ==========================================================================
  // Rank history: the leaderboard ranks of the signed-in player, saved once per list each time the app runs (store 'rank-history')
  // ==========================================================================
  let rankSamples = [], rankLoaded = false, rankLoading = null, rankOrder = 'TotalPoints', rankScope = 'global', rankSource = 'account', rankSourcePicked = false;
  function loadRankSamples() {
    if (rankLoaded) return Promise.resolve();
    if (!rankLoading) rankLoading = window.aredl.getStore('rank-history').then(v => { rankSamples = Array.isArray(v) ? v.filter(x => x && (x.source === 'account' || x.source === 'personal')) : []; }).catch(() => { rankSamples = []; }).then(() => { rankLoaded = true; });
    return rankLoading;
  }
  // Works out where a source's levels would rank for every sorting, over everyone and inside `country`: the same search the points what-if uses
  // (a few leaderboard pages of 100 per board, kept for the run; every request is in the request log). null when the source has no levels.
  async function computeRanks(mode, source, country) {
    const base = await baseTotal(source, mode);
    if (!base.n) return null;
    const ranks = {}; let any = false;
    for (const order of Pure.RANK_SORTINGS) {
      const score = Pure.whatIfScore(order, { total: base.raw, raw: base.raw, count: base.n, best: base.best });
      ranks[order] = { g: null, c: null };
      for (const scope of ['g', 'c']) {
        if (scope === 'c' && country == null) continue;
        try { const r = await rankFor(score, { mode, order, country: scope === 'c' ? country : null }); if (r && Number.isFinite(r.rank) && r.rank >= 1) { ranks[order][scope] = Math.round(r.rank); any = true; } } catch { /* this one stays empty */ }
      }
    }
    return any ? ranks : null;
  }
  let rankRunning = false;
  // every run: for both lists, the signed-in account's completions and the personal list are ranked for every sorting, over everyone and in the player's country
  fx.recordRank = async function recordRank() {
    if (rankRunning) return; rankRunning = true;
    const chip = (text) => { const draw = () => statusSet('rankhist', { icon: 'spin', text, sub: '' }); if (text) { lastBgStatus.set('rankhist', draw); draw(); } else { lastBgStatus.delete('rankhist'); statusSet('rankhist', null); } };
    try {
      await loadRankSamples(); await bothLevels(); try { await loadPersonal(); } catch { /* none */ }
      let country = null; // the account's country: from its profile when the app knows the id, otherwise the last one saved
      if (state.signedIn) { try { const pr = await window.aredl.getMyRank('classic'); country = pr ? toNumericCountry(pr.country) : null; } catch { /* no profile */ } }
      if (country == null) { const last = rankSamples.slice().reverse().find(x => x && x.country != null); country = last ? last.country : null; }
      chip('Saving rank history');
      const at = new Date().toISOString(), made = [];
      for (const mode of MODES) {
        for (const source of ['account', 'personal']) {
          if (source === 'account' && !state.signedIn) continue;
          try { const ranks = await computeRanks(mode, source, country); if (ranks) made.push({ mode, source, at, country, ranks }); } catch { /* skip this one */ }
        }
      }
      if (made.length) {
        rankSamples = rankSamples.concat(made).slice(-4000);
        try { await window.aredl.setStore('rank-history', rankSamples); } catch { /* the graph still has it for this run */ }
        if (statsOn) renderStats();
      }
    } finally { chip(null); rankRunning = false; }
  };
  { const soon = () => setTimeout(() => fx.recordRank(), 4000); if (window.appBooted) soon(); else window.addEventListener('aredl:ready', soon, { once: true }); }

  // a rank over time: the best rank (smallest number) is at the top; dots show each record and copy on click
  function rankChart(series) {
    const W = 1000, H = 250, L = 54, R = 14, T = 22, B = 44, w = W - L - R, h = H - T - B, n = series.length;
    const sc = Pure.rankScale(series.map(p => p.rank)), t0 = series[0].at, span = Math.max(1, series[n - 1].at - t0);
    const X = (t) => (n === 1 ? L + w / 2 : L + ((t - t0) / span) * w), Y = (v) => T + ((v - sc.min) / Math.max(1, sc.max - sc.min)) * h;
    const dateText = (ms) => { const d = new Date(ms); return `${fmtD(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    const short = span < 120 * 86400000, tick = (t) => { const d = new Date(t); return short ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}` : `${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
    const grid = sc.ticks.map(v => `<line class="fx-line-grid${v === sc.max ? ' base' : ''}" x1="${L}" y1="${Y(v).toFixed(1)}" x2="${W - R}" y2="${Y(v).toFixed(1)}"/><text x="${L - 8}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${sFmt(v)}</text>`).join('');
    const ticks = n === 1 ? [[t0, 'middle']] : Array.from({ length: 6 }, (_, i) => [t0 + (span * i) / 5, i === 0 ? 'start' : i === 5 ? 'end' : 'middle']);
    const xt = ticks.map(([t, anchor]) => `<line class="fx-line-tick" x1="${X(t).toFixed(1)}" y1="${T + h}" x2="${X(t).toFixed(1)}" y2="${T + h + 5}"/><text x="${X(t).toFixed(1)}" y="${T + h + 20}" text-anchor="${anchor}">${escapeHtml(n === 1 ? fmtD(new Date(t)) : tick(t))}</text>`).join('');
    const path = n > 1 ? `<path class="fx-line-path" d="M${series.map(p => `${X(p.at).toFixed(1)},${Y(p.rank).toFixed(1)}`).join(' L')}"/>` : '';
    const wrap = el('div', 'fx-line fx-rank');
    wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Leaderboard rank over time">${grid}${path}${xt}<text class="fx-line-title" x="${L}" y="12" text-anchor="start">Rank</text><text class="fx-line-title" x="${W - R}" y="${H - 4}" text-anchor="end">Date</text></svg>`;
    const dots = el('div', 'fx-rank-dots'), shown = n <= 150 ? series : series.slice(-1); // a long history is drawn as the line alone, plus the latest record
    shown.forEach(p => {
      const d = el('span', 'fx-rank-dot'); d.style.left = `${(X(p.at) / W) * 100}%`; d.style.top = `${(Y(p.rank) / H) * 100}%`;
      d.dataset.tip = `#${sFmt(p.rank)} · ${dateText(p.at)}`; dots.appendChild(copyMark(d, `#${p.rank} (${dateText(p.at)})`));
    });
    wrap.appendChild(dots);
    return wrap;
  }
  function tabRank() {
    const mode = tabModes.personal, box = el('div', 'fx-tabbody');
    if (!rankLoaded) { loadRankSamples().then(() => { if (statsOn) renderStats(); }); box.appendChild(secOf('Rank history', 'Loading…')); return box; }
    const inPeriod = (ms) => { if (statsYear === 'all' && statsMonth === 'all') return true; const t = new Date(ms); return (statsYear === 'all' || t.getFullYear() === Number(statsYear)) && (statsMonth === 'all' || t.getMonth() === Number(statsMonth)); };
    if (!rankSourcePicked) { rankSourcePicked = true; if (!state.signedIn) rankSource = 'personal'; } // without an account there are no completions to rank
    const mine = rankSamples.filter(x => x && (x.mode || 'classic') === mode);
    const country = mine.slice().reverse().find(x => x.country != null), countryName_ = country ? (countryName(country.country) || '') : '';
    const series = Pure.rankSeries(rankSamples, mode, rankSource, rankOrder, rankScope, inPeriod);
    const sec = secOf('Rank history'), head = sec.firstChild, act = el('div', 'fx-stat-actions');
    const pick = (label, opts, cur, set) => { const sel = el('select', 'fx-select'); sel.setAttribute('aria-label', label); opts.forEach(([v, t]) => { const o = el('option', null, t); o.value = v; sel.appendChild(o); }); sel.value = cur; sel.addEventListener('change', () => { set(sel.value); renderStats(); }); act.appendChild(sel); };
    pick('Based on', Pure.RANK_SOURCES, rankSource, (v) => { rankSource = v; rankSourcePicked = true; });
    pick('Sorting', Pure.LB_ORDERS, rankOrder, (v) => { rankOrder = v; });
    pick('Country', [['global', 'Over everyone'], ['country', countryName_ ? `In ${countryName_}` : 'In my country']], rankScope, (v) => { rankScope = v; });
    head.appendChild(act);
    if (!series.length) {
      sec.appendChild(el('div', 'fx-note small', mine.length
        ? 'No ranks were saved for this source, sorting and country in this period.'
        : `Nothing saved yet for the ${modeLabel(mode)} list. Each time the app runs, the rank of your completions and of your personal list is worked out against the leaderboard and saved here.`));
      box.appendChild(sec); return box;
    }
    const first = series[0], last = series[series.length - 1], best = series.reduce((b, p) => (p.rank < b.rank ? p : b), series[0]);
    const delta = first.rank - last.rank, when = (p) => fmtD(new Date(p.at));
    sec.appendChild(tilesOf([
      [`#${sFmt(last.rank)}`, 'Current rank', when(last)],
      [`#${sFmt(best.rank)}`, 'Best rank', when(best)],
      [series.length > 1 ? (delta === 0 ? 'No change' : `${delta > 0 ? '▲' : '▼'} ${sFmt(Math.abs(delta))}`) : '—', 'Change', series.length > 1 ? `since ${when(first)}` : 'needs two records'],
      [sFmt(series.length), 'Records', `${when(first)} → ${when(last)}`],
    ]));
    sec.appendChild(rankChart(series));
    if (series.length > 150) sec.appendChild(el('div', 'fx-note small', 'Dots are drawn for up to 150 records; the line shows all of them.'));
    box.appendChild(sec); return box;
  }
  function renderStats() {
    const box = $('#plStats'); if (!box) return;
    const keepScroll = box.closest('.tab') ? box.closest('.tab').scrollTop : 0;
    box.replaceChildren();
    const mode = tabModes.personal, d = statsData();
    const head = el('div', 'fx-stats-head');
    head.appendChild(el('strong', null, `${modeLabel(mode)} list – stats`));
    const act = el('div', 'fx-stat-actions');
    if (d.years.length && statsTab !== 'recap') { // the period: a year (or all), and a month of it (or all months)
      const pick = (label, opts, cur, set) => { const s = el('select', 'fx-select'); s.setAttribute('aria-label', label); opts.forEach(([v, t]) => { const o = el('option', null, t); o.value = v; s.appendChild(o); }); s.value = String(cur); s.addEventListener('change', () => { set(s.value); renderStats(); }); act.appendChild(s); };
      pick('Year', [['all', 'All years'], ...[...d.years].reverse().map(y => [String(y), String(y)])], statsYear, (v) => { statsYear = v; });
      pick('Month', [['all', 'All months'], ...MONTHS.map((m, i) => [String(i), m])], statsMonth, (v) => { statsMonth = v === 'all' ? 'all' : Number(v); });
    }
    head.appendChild(act); box.appendChild(head);
    if (!d.all.length && !d.runs.length && !rankSamples.length && rankLoaded) { box.appendChild(el('div', 'state', 'Nothing to chart yet: completed levels and runs in your personal list, and ranks saved when the app runs, will show up here.')); return; }
    const bar = el('div', 'fx-listbar fx-stat-tabs'); bar.setAttribute('role', 'tablist');
    STATS_TABS.forEach(([id, label]) => { const b = el('button', 'fx-listchip' + (statsTab === id ? ' on' : ''), label); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', statsTab === id ? 'true' : 'false'); b.addEventListener('click', () => { statsTab = id; renderStats(); }); bar.appendChild(b); });
    box.appendChild(bar);
    const builders = { overview: tabOverview, timeline: tabTimeline, difficulty: tabDifficulty, attempts: tabAttempts, details: tabDetails, rank: tabRank, recap: (x) => tabRecap(x, mode) };
    if (!d.all.length && statsTab !== 'overview' && statsTab !== 'all' && statsTab !== 'rank') { box.appendChild(secOf('Nothing here yet', 'Completed levels in your personal list will show up here.')); return; }
    builders.all = (x) => { // every tab one after the other, each under its heading
      const wrap = el('div', 'fx-tabbody fx-all');
      STATS_TABS.filter(t => t[0] !== 'all').forEach(([id, label]) => { wrap.appendChild(el('h3', 'fx-stat-heading', label)); wrap.appendChild(builders[id](x)); });
      return wrap;
    };
    box.appendChild(builders[statsTab](d));
    if (box.closest('.tab')) box.closest('.tab').scrollTop = keepScroll;
  }
  // a click on a number, a row or a chart column copies it (level names are links and open the level instead)
  (function statsCopy() {
    const box = $('#plStats'); if (!box) return;
    box.addEventListener('click', (e) => {
      const t = e.target.closest('.fx-copy');
      if (!t || e.target.closest('a')) return;
      const text = (t.dataset.copy || t.innerText).replace(/\s+/g, ' ').trim();
      if (text) copyText(text, `“${text.length > 48 ? text.slice(0, 47) + '…' : text}”`);
    });
  })();
  fx.showStats = function showStats(on, tab) {
    if (tab && STATS_TABS.some(t => t[0] === tab)) statsTab = tab;
    statsOn = on !== false && (on === true || !statsOn);
    if (statsOn && fx.showNotes) fx.showNotes(false); // the Notes page and the stats share the space of the list
    $('#tab-personal').classList.toggle('stats-mode', statsOn);
    $('#plStats').hidden = !statsOn;
    $('#plStatsBtn').classList.toggle('active', statsOn);
    if (statsOn) renderStats();
  };
  // keep the charts current when the list or its mode changes
  const baseRenderPersonal = renderPersonal;
  renderPersonal = function () { baseRenderPersonal.apply(this, arguments); if (statsOn) renderStats(); fx.dtRefresh(); }; // eslint-disable-line no-global-assign

  // ==========================================================================
  // Death Tracker (Geode mod elohmrow.death_tracker): its deaths per percent for a level, read from the game's data folder (read only, no requests)
  // ==========================================================================
  let dtIds = new Set(), dtAt = 0, dtBusy = false;
  fx.dtHas = (id) => id != null && dtIds.has(String(id)); // the skull buttons only exist for levels the mod has data for
  // which runs a level has, read in the background (again after a minute); the list is drawn again only when that changed
  const dtRunsOf = new Map(); let dtDraw = null;
  fx.dtInfo = (id) => {
    if (!fx.dtHas(id)) return null;
    const c = dtRunsOf.get(String(id)) || { at: 0, sig: '', data: null };
    if (Date.now() - c.at > 60000) {
      c.at = Date.now(); dtRunsOf.set(String(id), c);
      window.aredl.dtLevel(String(id)).then((d) => {
        const g = d && d.general, runs = g ? g.runs.map(([a, b]) => `${a}-${b}`) : [], f0 = g ? Object.keys(g.f0).map(Number) : [];
        const sig = `${runs}|${f0}`;
        if (sig === c.sig) return;
        c.sig = sig; c.data = { runs: new Set(runs), f0: new Set(f0) };
        clearTimeout(dtDraw); dtDraw = setTimeout(() => renderPersonal(), 100);
      }).catch(() => {});
    }
    return c.data;
  };
  // asks the main process which levels the mod has data for (at most every 20 s); the Personal list is drawn again when that changed
  fx.dtRefresh = async function dtRefresh(force) {
    if (dtBusy || (!force && Date.now() - dtAt < 20000)) return;
    dtBusy = true; dtAt = Date.now();
    try {
      const st = await window.aredl.dtStatus(), next = new Set((st && st.levels) || []);
      const changed = next.size !== dtIds.size || [...next].some(x => !dtIds.has(x));
      dtIds = next;
      if (changed) renderPersonal();
    } catch { /* no mod, no skull */ } finally { dtBusy = false; }
  };
  setTimeout(() => fx.dtRefresh(true), 3000);
  const dtWhen = (sec) => { if (!sec) return 'Before sessions were tracked'; const d = new Date(sec * 1000); return `${fmtD(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const dtDur = (sec) => { const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), x = sec % 60; return h ? `${h}h ${m}m ${x}s` : m ? `${m}m ${x}s` : `${x}s`; };
  const DT_CHEVRON = (dir) => `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${dir < 0 ? 'M12.5 4.5L7 10l5.5 5.5' : 'M7.5 4.5L13 10l-5.5 5.5'}"/></svg>`;
  // The window: a bar with the one session picker on top, then the mod's lists (attempts, playtime, From 0, Runs, To 100, Best runs) next to a
  // graph of the pass rate or the reach rate. The picker controls both. range: { from, to } when it was opened from a run: that run is marked.
  // the hover text shows up to 4 decimals (trailing zeros dropped); the chips keep one
  const dtPct4 = (v) => `${String(Number((v * 100).toFixed(4)))}%`;
  const dtPct = (v) => `${(v * 100).toFixed(v >= 0.995 || v === 0 ? 0 : 1)}%`;
  function dtGraph(agg, metric, source, range) {
    const box = el('div', 'fx-dt-graph'), rates = Pure.deathRates(agg, source), pts = rates.points;
    const key = metric === 'pass' ? 'pass' : 'reach', last = metric === 'pass' ? 99 : 100;
    if (!rates.total) { box.appendChild(el('div', 'fx-dt-empty', 'Nothing recorded for this choice')); return box; }
    const W = 700, H = 330, L = 50, R = 16, T = 18, B = 40, w = W - L - R, h = H - T - B;
    const X = (p) => L + (p / 100) * w, Y = (v) => T + (1 - v) * h;
    let grid = ''; [0, 0.25, 0.5, 0.75, 1].forEach(v => { grid += `<line class="fx-dt-gl${v === 0 ? ' base' : ''}" x1="${L}" y1="${Y(v).toFixed(1)}" x2="${W - R}" y2="${Y(v).toFixed(1)}"/><text x="${L - 8}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${Math.round(v * 100)}%</text>`; });
    [0, 25, 50, 75, 100].forEach(p => { grid += `<text x="${X(p).toFixed(1)}" y="${H - 14}" text-anchor="${p === 0 ? 'start' : p === 100 ? 'end' : 'middle'}">${p}%</text>`; });
    let d = '', area = '', run = [];
    const flush = () => { if (run.length > 1) { d += `M${run.map(q => `${X(q.p).toFixed(1)},${Y(q[key]).toFixed(1)}`).join(' L')} `; area += `M${X(run[0].p).toFixed(1)},${Y(0)} L${run.map(q => `${X(q.p).toFixed(1)},${Y(q[key]).toFixed(1)}`).join(' L')} L${X(run[run.length - 1].p).toFixed(1)},${Y(0)} Z `; } run = []; };
    pts.forEach(q => { if (q.p <= last && q[key] != null) run.push(q); else flush(); }); flush();
    let mark = ''; if (range) mark = `<rect class="fx-dt-range" x="${X(range.from).toFixed(1)}" y="${T}" width="${Math.max(3, X(range.to + 1) - X(range.from)).toFixed(1)}" height="${h}"/>`;
    const wrap = el('div', 'fx-dt-chart');
    wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${metric === 'pass' ? 'Pass rate' : 'Reach rate'} per percent">${mark}${grid}<path class="fx-dt-area" d="${area}"/><path class="fx-dt-line" d="${d}"/></svg>`;
    const guide = el('div', 'fx-dt-guide'), dot = el('div', 'fx-dt-dot'), tip = el('div', 'fx-dt-tip');
    wrap.append(guide, dot, tip);
    const hit = el('div', 'fx-dt-hit'); wrap.appendChild(hit);
    hit.addEventListener('mousemove', (e) => {
      const r = hit.getBoundingClientRect(), fx_ = (e.clientX - r.left) / r.width;
      const p = Math.max(0, Math.min(last, Math.round(fx_ * 100))), q = pts[p];
      if (!q || q[key] == null) { guide.style.opacity = dot.style.opacity = tip.style.opacity = 0; return; }
      const left = ((X(p) / W) * 100).toFixed(2) + '%', top = ((Y(q[key]) / H) * 100).toFixed(2) + '%';
      guide.style.left = left; dot.style.left = left; dot.style.top = top; guide.style.opacity = dot.style.opacity = tip.style.opacity = 1;
      tip.style.left = left; tip.style.top = top; tip.classList.toggle('flip', p > 62);
      tip.replaceChildren(el('b', null, `${p}%`), el('span', null, metric === 'pass'
        ? `${dtPct4(q.pass)} got past it · ${sFmt(q.reached - q.died)} of ${sFmt(q.reached)}`
        : `${dtPct4(q.reach)} got this far · ${sFmt(q.reached)} of ${sFmt(q.started)}`));
    });
    hit.addEventListener('mouseleave', () => { guide.style.opacity = dot.style.opacity = tip.style.opacity = 0; });
    box.appendChild(wrap);
    // what the graph says in a few chips: the hardest parts (pass), or where half / a quarter / a tenth of the attempts end (reach)
    const chips = el('div', 'fx-dt-chips');
    if (metric === 'pass') {
      pts.filter(q => q.pass != null && q.reached >= 10).sort((x, y) => x.pass - y.pass || y.reached - x.reached).slice(0, 6)
        .forEach(q => chips.appendChild(copyMark(el('span', 'fx-chip static', `${q.p}% · ${dtPct(q.pass)}`), `${q.p}% (${dtPct(q.pass)} pass rate, ${q.died} of ${q.reached} died)`)));
      if (chips.childNodes.length) box.append(el('div', 'fx-dt-label', 'Hardest parts (lowest pass rate)'), chips);
    } else {
      [[0.5, 50], [0.25, 75], [0.1, 90]].forEach(([lim, out]) => { const q = pts.find(x => x.reach != null && x.reach < lim); if (q) chips.appendChild(el('span', 'fx-chip static', `${out}% are out by ${Math.max(0, q.p - 1)}%`)); });
      if (chips.childNodes.length) box.append(el('div', 'fx-dt-label', 'How far attempts get'), chips);
    }
    box.appendChild(el('div', 'fx-note small', metric === 'pass'
      ? 'Pass rate: of the attempts that reached a percent, how many got past it. Low points are the hard parts.'
      : 'Reach rate: of the attempts that started at or before a percent, how many got at least that far.'));
    return box;
  }
  fx.openDeathTracker = async function openDeathTracker(id, range) {
    const m = openModal({ title: 'Death tracker', wide: true });
    m.overlay.querySelector('.fx-modal').classList.add('dt');
    m.body.appendChild(el('div', 'fx-note', 'Loading…'));
    let d = null;
    try { d = await window.aredl.dtLevel(String(id)); } catch { /* none */ }
    if (!m.overlay.isConnected) return;
    if (!d) { m.body.replaceChildren(el('div', 'fx-note', 'No Death Tracker data was found for this level.')); return; }
    const sessions = d.sessions.slice().reverse(); // newest first: 1/13 is the latest, like in the game
    let pick = -1;                                  // -1 = all sessions together
    let runsOpen = !!range, metric = 'pass', source = 'f0';
    const open = { f0: true, to100: true, best: true };
    const root = el('div', 'fx-dt'), bar = el('div', 'fx-dt-bar'), view = el('div', 'fx-dt-main');
    root.append(bar, view);
    m.body.replaceChildren(root);

    const step = (dir) => { const n = sessions.length + 1; pick = ((pick + 1 + dir + n) % n) - 1; draw(); }; // All, 1/n … n/n, All …
    const card = (title, key, body) => {
      const c = el('div', 'fx-stat-sec fx-dt-card'), h = el('button', 'fx-dt-cardhead'); h.type = 'button';
      const isOpen = key === 'runs' ? runsOpen : key ? open[key] !== false : true;
      h.append(el('span', 'fx-dt-caret', key ? (isOpen ? '▾' : '▸') : ''), el('span', null, title));
      if (key) { h.setAttribute('aria-expanded', String(isOpen)); h.addEventListener('click', () => { if (key === 'runs') runsOpen = !runsOpen; else open[key] = !isOpen; draw(); }); } else h.classList.add('static');
      c.appendChild(h); if (isOpen) c.appendChild(body); return c;
    };
    const rowsOf = (items, empty) => {
      const box = el('div', 'fx-dt-list'), top = Math.max(1, ...items.map(i => i[1]));
      if (!items.length) box.appendChild(el('div', 'fx-dt-empty', empty || 'Nothing recorded'));
      items.forEach(([label, n, cls]) => { const r = el('div', 'fx-dt-row' + (cls ? ` ${cls}` : '')); r.style.setProperty('--w', `${Math.max(3, (n / top) * 100).toFixed(1)}%`); r.append(el('span', 'fx-dt-pct', label), el('span', 'fx-dt-x', sFmt(n))); box.appendChild(r); });
      return box;
    };
    const kv = (rows) => { const b = el('div', 'fx-dt-kv'); rows.forEach(([k, v]) => { const r = el('div'); r.append(el('span', null, k), el('b', null, v)); b.appendChild(r); }); return b; };
    const seg = (items, cur, set) => { const g = el('div', 'fx-dt-seg'); items.forEach(([v, t]) => { const b = el('button', 'fx-listchip' + (cur === v ? ' on' : ''), t); b.type = 'button'; b.addEventListener('click', () => { set(v); draw(); }); g.appendChild(b); }); return g; };

    function draw() {
      const ses = pick >= 0 ? sessions[pick] : null, agg = ses ? ses.agg : d.general, nb = new Set(agg.newBests);
      // the bar: level on the left, the session picker in the middle (controls the lists and the graph), what is shown on the right
      bar.replaceChildren();
      const who = el('div', 'fx-dt-who'); who.append(el('b', null, d.name || `Level ${id}`), el('span', 'tag', `ID ${id}`));
      if (range) who.appendChild(el('span', 'tag', `Run ${range.from}–${range.to}%`));
      const prev = el('button', 'fx-x fx-dt-step'); prev.type = 'button'; prev.innerHTML = DT_CHEVRON(-1); prev.setAttribute('aria-label', 'Previous session'); prev.addEventListener('click', () => step(-1));
      const next = el('button', 'fx-x fx-dt-step'); next.type = 'button'; next.innerHTML = DT_CHEVRON(1); next.setAttribute('aria-label', 'Next session'); next.addEventListener('click', () => step(1));
      const mid = el('div', 'fx-dt-pickmid');
      mid.append(el('b', null, ses ? `${pick + 1}/${sessions.length}` : 'All'), el('span', 'dim', ses ? dtWhen(ses.start || ses.last) : (sessions.length ? `${sessions.length} ${sessions.length === 1 ? 'session' : 'sessions'} together` : 'No sessions')));
      const pill = el('div', 'fx-dt-pill'); pill.append(prev, mid, next);
      if (!sessions.length) { prev.disabled = true; next.disabled = true; }
      const meta = el('div', 'fx-dt-meta'); meta.append(el('b', null, sFmt(agg.total)), el('span', 'dim', 'attempts counted'));
      bar.append(who, pill, meta);

      // left: the mod's lists
      const left = el('div', 'fx-dt-lists'), colA = el('div', 'fx-dt-col'), colB = el('div', 'fx-dt-col');
      left.append(colA, colB);
      const pt = agg.playtime, sum = (o) => o.f0 + o.runs;
      colA.appendChild(card(ses ? 'Session attempts' : 'Attempts', null, ses ? kv([['attempts', sFmt(agg.total)]]) : kv([['gd', sFmt(d.attempts)], ['death tracker', sFmt(agg.total)]])));
      colB.appendChild(card(ses ? 'Session playtime' : 'Playtime', null, kv([['Overall', dtDur(sum(pt.general))], ['From 0', dtDur(pt.general.f0)], ['Runs', dtDur(pt.general.runs)], ['Paused time', dtDur(sum(pt.paused))], ['Dead time', dtDur(sum(pt.dead))]])));
      const f0 = Object.entries(agg.f0).map(([p, n]) => [Number(p), n]).sort((x, y) => x[0] - y[0]);
      colA.appendChild(card('From 0', 'f0', rowsOf(f0.map(([p, n]) => [`${p}%`, n, (nb.has(p) ? 'nb' : '') + (range && range.from === 0 && range.to === p ? ' hit' : '')]), 'No deaths from 0')));
      const label = (a, b) => (a === 0 && b === 100 ? '100%' : `${a}-${b}%`);   // a run from 0 to the end is "100%", like in the mod
      const runRows = agg.runs.map(([a, b, n], i) => [label(a, b), n, (i && agg.runs[i - 1][0] !== a ? 'gap ' : '') + (range && a === range.from && b === range.to ? 'hit' : '')]);
      colB.appendChild(card('Runs', 'runs', rowsOf(runRows, 'No runs recorded')));
      colA.appendChild(card('To 100', 'to100', rowsOf(agg.runs.filter(([, b]) => b === 100).map(([a, b, n]) => [label(a, b), n, '']), 'No runs to 100%')));
      const bestBy = new Map(); agg.runs.forEach(([a, b, n]) => { const cur = bestBy.get(a); if (!cur || b > cur[0]) bestBy.set(a, [b, n]); });
      colB.appendChild(card('Best runs', 'best', rowsOf([...bestBy.entries()].sort((x, y) => x[0] - y[0]).map(([a, [b, n]]) => [label(a, b), n, '']), 'No runs recorded')));

      // right: the graph
      const right = el('div', 'fx-stat-sec fx-dt-gpanel');
      const gh = el('div', 'fx-dt-gtitle'); gh.appendChild(el('b', null, 'Graph'));
      const ctl = el('div', 'fx-dt-gctl');
      ctl.append(seg([['pass', 'Pass rate'], ['reach', 'Reach rate']], metric, (v) => { metric = v; }), seg([['f0', 'From 0'], ['runs', 'Runs'], ['both', 'Both']], source, (v) => { source = v; }));
      right.append(gh, ctl, dtGraph(agg, metric, source, range));
      view.replaceChildren(left, right);
      if (range) {
        const exact = agg.runs.find(([a, b]) => a === range.from && b === range.to) || (range.from === 0 && agg.f0[range.to] ? [0, range.to, agg.f0[range.to]] : null);
        right.appendChild(el('div', 'fx-note small', exact ? `This run (${range.from}–${range.to}%) was recorded ×${sFmt(exact[2])} by the mod${ses ? ' in this session' : ''}; its range is shaded in the graph.` : `The mod has no run of exactly ${range.from}–${range.to}%${ses ? ' in this session' : ''}; its range is shaded in the graph.`));
        const hit = view.querySelector('.fx-dt-row.hit'); if (hit) hit.scrollIntoView({ block: 'center' });
      }
    }
    draw();
  };

  // ==========================================================================
  // Saved filters (+ the EDEL range filter they can use)
  // ==========================================================================
  fx.filters = [];
  const saveFilters = () => window.aredl.setStore('saved-filters', fx.filters).catch(() => showToast('Couldn’t save the filters'));
  fx.syncEdelInputs = function () {
    const a = $('#edelMin'), b = $('#edelMax');
    if (a) a.value = state.edelMin ?? '';
    if (b) b.value = state.edelMax ?? '';
  };
  function wireEdelInputs() {
    const apply = () => { state.edelMin = num($('#edelMin').value); state.edelMax = num($('#edelMax').value); updateTagFilterCount(); applyFilters(); };
    $('#edelMin').addEventListener('input', apply); $('#edelMax').addEventListener('input', apply);
  }
  // The other filters under the tag button (position, list points, GDDL tier, EDEL rating, two-player, raw footage, favourited, followed)
  const XNUM = { posMin: '#xPosMin', posMax: '#xPosMax', pointsMin: '#xPointsMin', pointsMax: '#xPointsMax', gddlMin: '#xGddlMin', gddlMax: '#xGddlMax' };
  const XSEL = { edel: '#xEdel', twoPlayer: '#xTwoPlayer', raw: '#xRaw', fav: '#xFav', follow: '#xFollow' };
  fx.syncExtraInputs = function () {
    for (const k of Object.keys(XNUM)) { const i = $(XNUM[k]); if (i) i.value = state.extra[k] ?? ''; }
    for (const k of Object.keys(XSEL)) { const i = $(XSEL[k]); if (i) i.value = state.extra[k]; }
  };
  function wireExtraInputs() {
    const apply = () => {
      const o = {};
      for (const k of Object.keys(XNUM)) o[k] = $(XNUM[k]).value;
      for (const k of Object.keys(XSEL)) o[k] = $(XSEL[k]).value;
      state.extra = Pure.cleanExtra(o); updateTagFilterCount(); applyFilters();
    };
    for (const k of Object.keys(XNUM)) $(XNUM[k]).addEventListener('input', apply);
    for (const k of Object.keys(XSEL)) $(XSEL[k]).addEventListener('change', apply);
  }
  const currentFilter = () => ({
    mode: tabModes.list, search: $('#search').value, status: $('#statusFilter').value, completedOnly: $('#completedOnly').checked,
    tags: { ...state.tagFilters }, edelMin: state.edelMin ?? null, edelMax: state.edelMax ?? null, extra: { ...state.extra }, sort: $('#sortBy').value,
  });
  fx.applySavedFilter = async function (f) {
    showTab('list');
    await switchListMode(f.mode);
    $('#search').value = f.search || ''; updateSearchClearBtn();
    if ([...$('#statusFilter').options].some(o => o.value === f.status)) $('#statusFilter').value = f.status; else $('#statusFilter').value = '__all__';
    $('#completedOnly').checked = !!f.completedOnly && state.signedIn;
    state.tagFilters = { ...f.tags }; state.edelMin = f.edelMin ?? null; state.edelMax = f.edelMax ?? null; state.extra = Pure.cleanExtra(f.extra);
    if ([...$('#sortBy').options].some(o => o.value === f.sort)) $('#sortBy').value = f.sort;
    fx.syncExtraInputs(); fx.syncEdelInputs(); renderTagFilterPanel(); updateTagFilterCount(); applyFilters();
    showToast(`Filter “${f.name}” applied`);
  };
  async function saveCurrentFilter() {
    const name = await askName({ title: 'Save this filter', label: 'Name it (for example “Platformer under 30 EDEL”)', ok: 'Save filter' });
    if (!name) return;
    const existing = fx.filters.find(f => norm(f.name) === norm(name));
    const rec = { ...currentFilter(), id: existing ? existing.id : uid(), name, createdAt: existing ? existing.createdAt : new Date().toISOString() };
    fx.filters = existing ? fx.filters.map(f => (f === existing ? rec : f)) : [...fx.filters, rec];
    await saveFilters(); showToast(`Saved “${name}”`);
  }
  function manageFilters() {
    const m = openModal({ title: 'Saved filters' });
    const draw = () => {
      m.body.replaceChildren();
      if (!fx.filters.length) { m.body.appendChild(el('div', 'fx-note', 'No saved filters yet.')); return; }
      fx.filters.forEach(f => {
        const row = el('div', 'fx-manage-row');
        const info = el('div', 'fx-manage-info'); info.append(el('strong', null, f.name), el('small', null, `${modeLabel(f.mode)}${f.search ? ' · “' + f.search + '”' : ''}${f.edelMin != null || f.edelMax != null ? ` · EDEL ${f.edelMin ?? 0}–${f.edelMax ?? 100}` : ''}${Object.keys(f.tags).length ? ' · ' + plural(Object.keys(f.tags).length, 'tag') : ''}${Pure.extraCount(f.extra) ? ' · ' + plural(Pure.extraCount(f.extra), 'more filter') : ''}`));
        const use = el('button', 'btn small-btn', 'Apply'); use.addEventListener('click', () => { m.close(); fx.applySavedFilter(f); });
        const ren = el('button', 'btn btn-ghost small-btn', 'Rename'); ren.addEventListener('click', async () => { const n = await askName({ title: 'Rename filter', label: 'New name', value: f.name, ok: 'Rename' }); if (n) { f.name = n; await saveFilters(); manageFilters(); } else manageFilters(); });
        const del = el('button', 'btn btn-ghost small-btn', 'Delete'); del.addEventListener('click', async () => { fx.filters = fx.filters.filter(x => x !== f); await saveFilters(); draw(); });
        row.append(info, use, ren, del); m.body.appendChild(row);
      });
    };
    draw();
  }
  fx.openFiltersMenu = function () {
    const r = $('#savedFiltersBtn').getBoundingClientRect();
    const items = [];
    if (fx.filters.length) { fx.filters.forEach(f => items.push({ label: f.name, onClick: () => fx.applySavedFilter(f) })); items.push({ separator: true }); }
    else items.push({ header: 'No saved filters yet', sub: 'Set up the search, tags and EDEL range you like, then save it.', dim: true });
    items.push({ label: 'Save the current filter…', onClick: saveCurrentFilter });
    if (fx.filters.length) items.push({ label: 'Manage saved filters…', onClick: manageFilters });
    showContextMenu(r.left, r.bottom + 6, items);
  };

  // ==========================================================================
  // Custom lists (named lists of levels, shown in the Favourites tab)
  // ==========================================================================
  fx.lists = [];
  fx.view = null; // id of the custom list shown in the Favourites tab (null = the favourites)
  const saveLists = () => window.aredl.setStore('custom-lists', fx.lists).catch(() => showToast('Couldn’t save the lists'));
  fx.activeList = () => (fx.view ? fx.lists.find(l => l.id === fx.view) || null : null);
  const levelRec = (l) => ({ level_id: l.level_id, name: l.name, mode: modeOfLevel(l) });
  const inList = (list, id) => list.items.some(i => String(i.level_id) === String(id));

  fx.renderListBar = function () {
    const bar = $('#favListBar'); if (!bar) return;
    bar.replaceChildren();
    if (!fx.lists.length && !fx.view) {
      const add = el('button', 'fx-listchip add', '+ New list'); add.addEventListener('click', () => fx.createList()); bar.appendChild(add);
      const imp = el('button', 'fx-listchip add', 'Import a list…'); imp.addEventListener('click', () => fx.importList()); bar.appendChild(imp);
      if (state.favourites.length) { const card = el('button', 'btn btn-ghost small-btn', 'Export card'); card.type = 'button'; card.addEventListener('click', () => fx.openListCard({ name: 'Favourites', items: state.favourites, fav: true })); bar.appendChild(card); }
      return;
    }
    const chip = (label, on, fn, count) => { const b = el('button', 'fx-listchip' + (on ? ' on' : '')); b.type = 'button'; b.appendChild(document.createTextNode(label)); if (count != null) b.appendChild(el('span', 'fx-listchip-n', String(count))); b.addEventListener('click', fn); bar.appendChild(b); return b; };
    chip('★ Favourites', !fx.view, () => fx.openList(null), state.favourites.length);
    fx.lists.forEach(l => chip(l.name, fx.view === l.id, () => fx.openList(l.id), l.items.length));
    const add = el('button', 'fx-listchip add', '+ New list'); add.addEventListener('click', () => fx.createList()); bar.appendChild(add);
    const imp = el('button', 'fx-listchip add', 'Import…'); imp.addEventListener('click', () => fx.importList()); bar.appendChild(imp);
    const active = fx.activeList();
    if (active) {
      const tools = el('span', 'fx-listtools');
      const ren = el('button', 'btn btn-ghost small-btn', 'Rename'); ren.addEventListener('click', async () => { const n = await askName({ title: 'Rename list', label: 'New name', value: active.name, ok: 'Rename' }); if (n) { active.name = n; await saveLists(); renderFavourites(); } });
      const sh = el('button', 'btn btn-ghost small-btn', 'Share as text'); sh.addEventListener('click', () => fx.shareList(active));
      const del = el('button', 'btn btn-ghost small-btn', 'Delete list');
      let armed = false; del.addEventListener('click', async () => { if (!armed) { armed = true; del.textContent = 'Click again to delete'; setTimeout(() => { armed = false; del.textContent = 'Delete list'; }, 3500); return; } fx.lists = fx.lists.filter(l => l !== active); fx.view = null; await saveLists(); renderFavourites(); showToast('List deleted'); });
      tools.append(ren, sh, del); bar.appendChild(tools);
    }
    const shown = active || { name: 'Favourites', items: state.favourites, fav: true };
    if (shown.items.length) {
      const card = el('button', 'btn btn-ghost small-btn', 'Export card'); card.type = 'button';
      card.addEventListener('click', () => fx.openListCard(shown));
      (active ? bar.querySelector('.fx-listtools') : bar).appendChild(card);
    }
  };
  fx.newList = async function (name, level) {
    const list = { id: uid(), name, items: [levelRec(level)], createdAt: new Date().toISOString() };
    fx.lists = [...fx.lists, list]; await saveLists(); renderFavourites();
  };
  fx.openList = function (id) { fx.view = id; showTab('favourites'); renderFavourites(); };
  fx.createList = async function (first) {
    const name = await askName({ title: 'New list', label: 'Name your list (for example “To practise”)', ok: 'Create list' });
    if (!name) return null;
    const list = { id: uid(), name, items: first ? [levelRec(first)] : [], createdAt: new Date().toISOString() };
    fx.lists = [...fx.lists, list]; await saveLists();
    if (!first) { fx.view = list.id; showTab('favourites'); }
    renderFavourites(); showToast(first ? `Added to “${name}”` : `List “${name}” created`);
    return list;
  };
  // every given level into a list the person picks (or a new one); levels that are already in it stay as they are
  fx.bulkAddToList = function (levels, x, y) {
    const addTo = async (list) => {
      const missing = levels.filter(l => !inList(list, l.level_id));
      if (!missing.length) { showToast(`All of them are already in “${list.name}”`); return; }
      list.items = [...list.items, ...missing.map(levelRec)];
      await saveLists(); renderFavourites(); showToast(`Added ${missing.length} to “${list.name}”`);
    };
    const items = fx.lists.map(l => ({ label: `${l.name} (${l.items.length})`, onClick: () => addTo(l) }));
    if (items.length) items.push({ separator: true });
    items.push({ label: 'New list…', onClick: async () => {
      const name = await askName({ title: 'New list', label: 'Name your list (for example “To practise”)', ok: 'Create list' });
      if (!name) return;
      const list = { id: uid(), name, items: levels.map(levelRec), createdAt: new Date().toISOString() };
      fx.lists = [...fx.lists, list]; await saveLists(); renderFavourites(); showToast(`Added ${levels.length} to “${name}”`);
    } });
    showContextMenu(x, y, items);
  };
  fx.toggleInList = async function (list, level) {
    if (inList(list, level.level_id)) list.items = list.items.filter(i => String(i.level_id) !== String(level.level_id));
    else list.items = [...list.items, levelRec(level)];
    await saveLists(); renderFavourites();
    showToast(inList(list, level.level_id) ? `Added to “${list.name}”` : `Removed from “${list.name}”`);
  };
  // the "add to a list" menu for a level (anchored at the mouse, or at a given point)
  fx.openListsMenu = function (level, at) {
    const x = at ? at.x : mouse.x, y = at ? at.y : mouse.y;
    const items = [];
    if (fx.lists.length) fx.lists.forEach(l => items.push({ label: `${inList(l, level.level_id) ? '✓ ' : ''}${l.name}`, onClick: () => fx.toggleInList(l, level) })); else items.push({ header: 'No lists yet', dim: true });
    items.push({ separator: true }, { label: 'New list…', onClick: () => fx.createList(level) });
    showContextMenu(x, y, items);
  };
  fx.shareList = async function (list) {
    const r = await window.aredl.listToText(list).catch(() => null);
    if (!r || !r.ok) { showToast('Couldn’t make the text'); return; }
    copyText(r.text, 'List text');
    actionToast(`Copied “${list.name}” as text. On the other computer: Favourites → Import…`, null);
  };
  fx.importList = function () {
    const m = openModal({ title: 'Import a list' });
    m.body.appendChild(el('label', 'fx-label', 'Paste the list text here'));
    const box = el('textarea', 'fx-textarea'); box.rows = 4; box.spellcheck = false; box.placeholder = 'AREDL-LIST:…';
    const msg = el('div', 'fx-note small');
    const row = el('div', 'fx-row'); const go = el('button', 'btn small-btn', 'Import list'), cancel = el('button', 'btn btn-ghost small-btn', 'Cancel'); row.append(go, cancel);
    m.body.append(box, msg, row);
    cancel.addEventListener('click', () => m.close());
    go.addEventListener('click', async () => {
      const r = await window.aredl.listFromText(box.value).catch(() => ({ ok: false, error: 'That could not be read.' }));
      if (!r.ok) { msg.textContent = r.error; return; }
      let name = r.list.name; if (fx.lists.some(l => norm(l.name) === norm(name))) name += ' (imported)';
      const list = { ...r.list, id: uid(), name }; fx.lists = [...fx.lists, list]; await saveLists(); fx.view = list.id; m.close(); showTab('favourites'); renderFavourites(); showToast(`Imported “${name}” (${plural(list.items.length, 'level')})`);
    });
    setTimeout(() => box.focus(), 30);
  };
  // the little "add to a list" button in a level's header, and removing a level from the list that is shown
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lists-menu]');
    if (b) {
      e.preventDefault();
      const level = anyLevel(b.dataset.listsMenu) || { level_id: b.dataset.listsMenu, name: b.dataset.listsName, _mode: b.dataset.listsMode };
      const r = b.getBoundingClientRect(); fx.openListsMenu(level, { x: r.left, y: r.bottom + 6 });
    }
  });
  document.addEventListener('click', (e) => { // captured, so the favourites "remove" handler never sees it
    const b = e.target.closest('[data-list-remove]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const list = fx.activeList();
    if (list) { list.items = list.items.filter(i => String(i.level_id) !== String(b.dataset.listRemove)); saveLists(); renderFavourites(); }
  }, true);

  // ==========================================================================
  // Song names across the app
  // ==========================================================================
  const distinctSongIds = () => { const s = new Set(); MODES.forEach(m => levelsOf(m).forEach(l => { if (l.song > 0) s.add(l.song); })); return [...s]; };
  fx.otherLevelsWithSong = (songId, thisLevelId) => {
    let n = 0;
    MODES.forEach(m => levelsOf(m).forEach(l => { if (String(l.song) === String(songId) && String(l.level_id) !== String(thisLevelId)) n++; }));
    return n;
  };
  // The “more” button beside a song ID: the other levels that use the song (both lists), a button to copy the ID and one to filter the list by it,
  // and beside them the nongs Song File Hub lists for the song (each can be saved to a file or put in Geometry Dash's song folder)
  fx.openSongLevels = async function (songId, thisLevelId) {
    const id = String(songId), idNum = Number(id), levelNum = Number(thisLevelId);
    const nongsOk = Number.isInteger(idNum) && idNum >= 1 && idNum <= 9999999; // library and built-in songs have no nongs to look up
    const m = openModal({ title: 'Song ' + id, wide: true });
    m.overlay.classList.add('center'); // the song menu sits in the middle of the window
    if (nongsOk) m.box.classList.add('xwide', 'songmenu');
    const name = songLabelOf(Number(id));
    const head = el('div', 'fx-row');
    head.appendChild(el('span', 'fx-count', name ? `♪ ${name}` : `Song ID ${id}`));
    const copy = el('button', 'btn btn-ghost small-btn', 'Copy ID'); copy.type = 'button';
    copy.addEventListener('click', () => copyText(id, 'Song ID'));
    head.appendChild(copy);
    m.body.appendChild(head);
    const cols = el('div', 'fx-songcols' + (nongsOk ? '' : ' single')), left = el('div', 'fx-songcol'), right = el('div', 'fx-songcol');
    cols.appendChild(left); if (nongsOk) cols.appendChild(right);
    m.body.appendChild(cols);
    if (nongsOk) fillNongs(m, right, idNum, Number.isInteger(levelNum) && levelNum > 0 ? levelNum : null);
    const box = el('div', 'fx-note', 'Loading the lists…'); left.appendChild(box);
    await bothLevels();
    if (!m.overlay.isConnected) return;
    const rows = [];
    MODES.forEach(md => levelsOf(md).forEach(l => { if (String(l.song) === id && String(l.level_id) !== String(thisLevelId)) rows.push({ l, md }); }));
    rows.sort((a, b) => (a.l.position ?? 1e9) - (b.l.position ?? 1e9) || (a.md < b.md ? -1 : 1));
    box.remove();
    if (!rows.length) { left.appendChild(el('div', 'fx-note', 'No other level on the lists uses this song.')); return; }
    left.appendChild(el('div', 'fx-count', `${plural(rows.length, 'other level')} with this song`));
    const list = el('div', 'fx-list');
    rows.forEach(({ l, md }) => {
      const r = el('button', 'fx-listrow'); r.type = 'button'; r.style.cursor = 'pointer'; r.style.textAlign = 'left'; r.style.color = 'inherit'; r.style.font = 'inherit';
      r.appendChild(el('span', 'fx-pick-pos', l.position != null ? `#${l.position}` : (levelStatusLabel(l) || '—')));
      r.appendChild(el('span', 'fx-pick-name', l.name));
      const where = el('span', 'dim', modeLabel(md)); where.style.marginLeft = 'auto'; r.appendChild(where);
      r.addEventListener('click', () => { m.close(); jumpToLevel(l.level_id, md); });
      list.appendChild(r);
    });
    left.appendChild(list);
    const foot = el('div', 'fx-row');
    const show = el('button', 'btn btn-ghost small-btn', 'Show them in the Demon List'); show.type = 'button';
    show.addEventListener('click', () => { m.close(); fx.showSongLevels(Number(id)); });
    foot.appendChild(show); left.appendChild(foot);
  };
  // The nong list of the song menu, laid out like Jukebox's: the selected song first, "Stored nongs" (the original and what Jukebox already
  // has), then "Download nongs". The original song is a row of its own. A button that cannot be used is greyed out with the reason on hover.
  // ---- listening to a nong (the play icon of the song menu) ----
  // One nong at a time: the app downloads it to a temporary file, plays it itself (never through Geometry Dash) and deletes the file as soon as the
  // playback stops: the stop button, the end of the song, another nong, or Stop in the status bar. It keeps playing when the song menu is closed.
  let listening = null; // { key, label, btn, audio, id, loading, stalled, cancelled, songId, levelId }
  // The song plays while it is still downloading: main reports how much has arrived (id -> { written, total, done, failed }), the seek bar draws
  // it as the lighter bar behind the played part. A report can come before the page knows the id, so they are kept by id.
  const previewProgress = new Map();
  const downloaded = (c) => { const p = c && c.id ? previewProgress.get(c.id) : null; return p ? (p.done ? 1 : p.total ? Math.min(1, p.written / p.total) : 0) : 0; };
  if (window.aredl && window.aredl.onPreviewProgress) window.aredl.onPreviewProgress((p) => {
    if (!p || typeof p.id !== 'string') return;
    previewProgress.set(p.id, p);
    const c = listening;
    if (!c || c.id !== p.id) return;
    if (p.failed && !p.done) { stopListening(); showToast('The download was interrupted', 4000); return; }
    listenChip();
  });
  // The volume of what is listened to: 0–100, kept (and synced) as the setting listenVolume. The slider is in the status bar chip.
  const listenVolume = () => { const v = Number(appSettings.listenVolume); return Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : 100; };
  const setListenVolume = (v) => { setSetting('listenVolume', v); if (listening && listening.audio) listening.audio.volume = v / 100; };
  const paintListen = (btn, state) => { // 'idle' | 'loading' | 'playing'
    btn.classList.toggle('playing', state === 'playing');
    btn.dataset.wheel = state === 'loading' ? '1' : ''; // the loading wheel (see watchBusyButtons)
    btn.innerHTML = state === 'playing' ? ICON_STOP : ICON_PLAY;
    const what = btn.dataset.orig === '1' ? 'the original song' : 'this nong';
    const tip = state === 'playing' ? 'Stop listening' : state === 'loading' ? 'Downloading… click to cancel' : `Listen to ${what}`;
    btn.dataset.tip = tip; btn.setAttribute('aria-label', tip);
  };
  // the status bar chip: what is playing, with Pause / Play and Stop
  function listenChip() {
    window.dispatchEvent(new Event('aredl:listen')); // (the music visualizer follows what is playing)
    if (typeof statusSet !== 'function') return;
    if (!listening) { statusSet('listen', null); if (typeof lastBgStatus !== 'undefined') lastBgStatus.delete('listen'); return; }
    const draw = () => {
      const c = listening;
      if (!c) return;
      const paused = !!(c.audio && c.audio.paused && !c.audio.ended);
      const buffering = !c.loading && !paused && !!c.stalled; // playback has caught up with the download (or is waiting after a skip)
      statusSet('listen', {
        icon: c.loading || buffering ? 'spin' : paused ? 'pause' : 'dot',
        text: c.loading ? `Downloading ${c.original ? 'the original song' : 'a nong'} to listen to` : paused ? 'Paused' : buffering ? `Buffering ${c.original ? 'the original song' : 'a nong'}` : `Listening to ${c.original ? 'the original song' : 'a nong'}`,
        sub: c.label, progress: null,
        volume: c.loading ? null : { value: listenVolume(), onChange: setListenVolume },
        seek: c.loading || !c.audio ? null : { pos: c.audio.currentTime, dur: c.audio.duration, buf: downloaded(c), onSeek: (t) => { const a = c.audio; if (a && listening === c) { try { a.currentTime = t; } catch { /* the file does not allow it */ } } } },
        buttons: c.loading ? [{ act: 'close', tip: 'Cancel' }] : [{ act: 'toggle', label: paused ? 'Play' : 'Pause' }, { act: 'back', label: 'Back', tip: 'Back to the song menu of this nong' }, { act: 'close', tip: 'Stop (the downloaded file is deleted)' }],
        onAct: (act) => {
          const cc = listening;
          if (!cc) return;
          if (act === 'close') stopListening();
          else if (act === 'toggle' && cc.audio) { if (cc.audio.paused) cc.audio.play().catch(() => {}); else cc.audio.pause(); }
          else if (act === 'back') { if (!document.querySelector('.songmenu')) fx.openSongLevels(cc.songId, cc.levelId); } // (it keeps playing; the menu is the one it was started from)
        },
      });
    };
    if (typeof lastBgStatus !== 'undefined') lastBgStatus.set('listen', draw);
    draw();
  }
  fx.listenAudio = () => (listening && listening.audio && !listening.loading ? listening.audio : null); // the element that is playing (the music visualizer listens to it)
  fx.listenActive = () => !!(listening && listening.audio); // (the media keys follow a nong that is playing, see syncMediaKeys)
  fx.listenToggle = () => { const c = listening; if (c && c.audio) { if (c.audio.paused) c.audio.play().catch(() => {}); else c.audio.pause(); } };
  function stopListening() {
    const cur = listening; if (!cur) return;
    listening = null; cur.cancelled = true;
    if (cur.audio) { try { cur.audio.pause(); cur.audio.removeAttribute('src'); cur.audio.load(); } catch { /* already stopped */ } } // lets go of the file so it can be deleted
    if (cur.id) { window.aredl.nongPreviewEnd(cur.id); previewProgress.delete(cur.id); }
    paintListen(cur.btn, 'idle');
    listenChip();
  }
  async function listenTo(item, btn, from = {}) {
    if (listening && listening.key === item.key) { stopListening(); return; } // a second click stops it (or cancels the download)
    stopListening();
    const cur = listening = { key: item.key, label: item.artist ? `${item.artist} - ${item.name}` : item.name, btn, audio: null, id: null, loading: true, cancelled: false, original: !!item.original, songId: from.songId, levelId: from.levelId };
    paintListen(btn, 'loading'); listenChip();
    const r = await (item.original ? window.aredl.songPreview(from.songId) : window.aredl.nongPreview(item.key)).catch(() => ({ ok: false, error: 'The download failed.' }));
    if (cur.cancelled) { if (r && r.id) window.aredl.nongPreviewEnd(r.id); return; } // stopped while it downloaded: the file goes straight away
    if (!r.ok) { listening = null; paintListen(cur.btn, 'idle'); listenChip(); showToast(r.error || 'The download failed', 4000); return; }
    cur.id = r.id; cur.loading = false;
    const fail = () => { if (listening === cur) { stopListening(); showToast('This file could not be played', 4000); } };
    const audio = cur.audio = new Audio(r.url);
    audio.volume = listenVolume() / 100;
    audio.addEventListener('ended', () => { if (listening === cur) stopListening(); });
    audio.addEventListener('error', fail);
    audio.addEventListener('pause', () => { if (listening === cur) listenChip(); });
    audio.addEventListener('play', () => { if (listening === cur) listenChip(); });
    audio.addEventListener('waiting', () => { if (listening === cur) { cur.stalled = true; listenChip(); } }); // (the download has not got this far yet)
    ['playing', 'canplay'].forEach(ev => audio.addEventListener(ev, () => { if (listening === cur && cur.stalled) { cur.stalled = false; listenChip(); } }));
    ['timeupdate', 'durationchange', 'loadedmetadata', 'seeked'].forEach(ev => audio.addEventListener(ev, () => { if (listening === cur) listenChip(); })); // (the position and length in the status bar)
    paintListen(cur.btn, 'playing'); listenChip();
    audio.play().catch(fail);
  }

  // What the song menu showed is kept for 6 hours after it was last opened (until the app closes), so opening it again does not reload it
  const nongMemo = new Map(), NONG_MEMO_MS = 6 * 3600000;
  async function fillNongs(m, col, songId, levelId) {
    const api = window.aredl;
    const bar = el('div', 'fx-nongbar'), q = el('input', 'fx-input');
    q.type = 'search'; q.placeholder = 'Search nongs…'; q.setAttribute('aria-label', 'Search nongs');
    const openBtn = el('button', 'btn btn-ghost small-btn', 'Open Geometry Dash'), undoBtn = el('button', 'btn btn-ghost small-btn', 'Undo last change');
    openBtn.type = 'button'; undoBtn.type = 'button';
    bar.append(q, openBtn, undoBtn);
    const jbLine = el('div', 'fx-note fx-warn'), listBox = el('div', 'fx-nonglist');
    jbLine.hidden = true;
    col.append(bar, jbLine, listBox);
    listBox.appendChild(el('div', 'fx-note', 'Loading…'));
    // the little “i” in the menu's top corner explains the buttons (it opens a popup over the menu, like the confirmations)
    const head = m.box.querySelector('.fx-head'), closeX = head && head.querySelector('.fx-x');
    if (closeX) {
      const infoBtn = el('button', 'fx-info'); infoBtn.type = 'button'; infoBtn.innerHTML = ICON_INFO;
      infoBtn.setAttribute('aria-label', 'How Jukebox works here'); infoBtn.dataset.tip = 'How Jukebox works here';
      head.insertBefore(infoBtn, closeX);
      infoBtn.addEventListener('click', () => { if (!m.box.querySelector('.fx-pop')) showInfo(); });
    }
    // A confirmation that sits over this menu without closing it
    const ask = ({ title, body, ok, single }) => new Promise((resolve) => {
      const pop = el('div', 'fx-pop'), card = el('div', 'fx-pop-card' + (single ? ' info' : ''));
      card.appendChild(el('strong', 'fx-pop-title', title));
      card.appendChild(typeof body === 'string' ? el('p', 'fx-pop-body', body) : body);
      const row = el('div', 'fx-row'), cancel = el('button', 'btn btn-ghost small-btn', 'Cancel'), go = el('button', 'btn small-btn', ok);
      cancel.type = 'button'; go.type = 'button';
      if (single) row.append(go); else row.append(cancel, go);
      card.appendChild(row); pop.appendChild(card);
      const done = (v) => { document.removeEventListener('keydown', onKey, true); pop.remove(); resolve(v); };
      const onKey = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); done(false); } };
      document.addEventListener('keydown', onKey, true);
      cancel.addEventListener('click', () => done(false)); go.addEventListener('click', () => done(single ? false : true));
      pop.addEventListener('mousedown', (ev) => { if (ev.target === pop) done(false); });
      m.box.appendChild(pop); go.focus();
    });
    // What the “i” button shows
    const showInfo = () => {
      const wrap = el('div', 'fx-pop-scroll');
      wrap.appendChild(el('p', 'fx-pop-body', 'Jukebox is a Geometry Dash mod that keeps its own copy of every nong and plays the one selected for each song. This menu reads Jukebox’s files again every 2 seconds, so a nong picked in the game shows as Selected here while the menu is open.'));
      const list = el('ul', 'fx-pop-list');
      [
        ['Download', 'The arrow saves the nong or the original song as a file wherever it is chosen. It works in every mode, also while the game is running.'],
        ['Listen', 'The play icon downloads the nong to a temporary file and plays it here in the app, never through Geometry Dash. It keeps playing when this menu is closed, and the status bar shows it with Pause and Stop. When the playback stops (the stop button, the end of the song, another nong or Stop in the status bar) the file is deleted. It works in every mode, also while the game is running.'],
        ['Download to GD', 'Shown when Geometry Dash file changes (Settings › Songs) is Safe or Risky, and hidden when it is Off. Safe saves the nong as the song’s .mp3 in the game folder, after backing up the file that was there. Risky adds the nong to Jukebox and selects it; without Jukebox it works like Safe. A nong Jukebox already has shows Select instead.'],
        ['Select', 'Risky only. Makes Jukebox play the original song or a nong it already has.'],
        ['Delete', 'Risky only. Removes a nong from Jukebox for this song and deletes its file unless another song uses it. If it was the selected one, the original song is selected again.'],
        ['Undo last change', 'Puts the files back the way they were before the latest change. Only one backup exists, so only the latest change can be undone.'],
        ['While Geometry Dash is running', 'The buttons that change files are greyed out, because the game has to be closed first. Download keeps working.'],
      ].forEach(([t, d]) => { const li = el('li'); li.append(el('strong', null, t), document.createTextNode(` ${d}`)); list.appendChild(li); });
      wrap.appendChild(list);
      ask({ title: 'How Jukebox works here', body: wrap, ok: 'Close', single: true });
    };
    const noJb = { installed: false };
    const memoKey = `${songId}|${levelId}`, kept = nongMemo.get(memoKey), memo = kept && Date.now() - kept.at < NONG_MEMO_MS ? kept : null;
    if (memo) memo.at = Date.now();
    const [res0, gd0, jb0, run0] = memo ? [memo.res, memo.gd, memo.jb, memo.running]
      : await Promise.all([api.nongLookup(songId, levelId), api.gdStatus().catch(() => null), api.jukeboxSong(songId).catch(() => noJb), api.gdRunning().catch(() => null)]);
    if (!m.overlay.isConnected) return;
    let gd = gd0, jb = jb0 || noJb, running = run0;
    const res = res0 && res0.ok ? res0 : { entries: [], total: 0, error: (res0 && res0.error) || 'The nong list could not be loaded.' };
    const mode = () => (gd && gd.tamper) || 'off';
    const folderOk = () => !!(gd && gd.ok);
    const usable = () => !!(jb.installed && jb.ok && jb.songOk);
    const riskyJb = () => mode() === 'risky' && !!jb.installed;
    const rowBtns = [], fixedBtns = [openBtn, undoBtn];
    let acting = false, lastSig = ''; // acting: an action is running (the 2-second check waits); lastSig: what the list was last drawn from
    const runOff = () => (running === true ? 'Geometry Dash is running. Close it to change files.' : '');
    const lock = (on) => [...rowBtns, ...fixedBtns].forEach(b => { b.disabled = on || b.dataset.off === '1'; b.classList.toggle('busy', on && b.dataset.busy === '1'); });
    const offTip = 'Turned off. Choose Safe or Risky in Settings › Songs › Geometry Dash file changes';
    const gate = (btn, reason) => { if (reason) { btn.disabled = true; btn.dataset.off = '1'; btn.dataset.tip = reason; } else { delete btn.dataset.off; btn.disabled = false; } return btn; };
    const selectReason = () => !folderOk() ? 'Set Geometry Dash’s folder in Settings › Songs first' : mode() === 'off' ? offTip : mode() !== 'risky' ? 'Changing Jukebox needs Risky in Settings › Songs › Geometry Dash file changes' : !usable() ? 'Jukebox’s file for this song is not usable' : '';

    // Run an action with the button marked busy; the label never changes, so the button never moves
    const busy = async (btn, fn) => { acting = true; btn.dataset.busy = '1'; lock(true); try { return await fn(); } finally { acting = false; delete btn.dataset.busy; lock(false); } };
    const refresh = async () => {
      [gd, jb, running] = await Promise.all([api.gdStatus().catch(() => gd), api.jukeboxSong(songId).catch(() => noJb), api.gdRunning().catch(() => null)]);
      jb = jb || noJb; render();
    };
    const gdText = (name) => {
      if (riskyJb()) return `“${name}” will be added to Jukebox and selected there for song ${songId}. The game’s own song file is not touched.${jb.hasSong ? '' : ' Jukebox has not seen this song yet, so an entry for it is created first.'} The files that change are backed up first. Geometry Dash must be closed.`;
      let t = `Song ${songId} will be replaced by “${name}”: it is saved as ${songId}.mp3 in Geometry Dash’s folder. The file that is there now is backed up first. Geometry Dash must be closed.`;
      if (jb.installed) t += usable() && !jb.active.isDefault ? ` Jukebox has “${jb.active.name}” selected for this song, so the game keeps playing that one until the original is selected in Jukebox.` : ' Jukebox will treat this file as the original song.';
      return t;
    };

    // One list row. item: { name, artist, original?, key?, forLevel?, selected?, inJb?, noIndex? }
    // A button that cannot apply to the row, or that the file-changes setting turns off, is not drawn. A button that applies but cannot be
    // used right now (folder not set, Geometry Dash running) is greyed out with the reason as its tip.
    function rowFor(item) {
      const row = el('div', 'fx-listrow fx-nongrow' + (item.forLevel ? ' forlevel' : '') + (item.selected ? ' selected' : ''));
      const label = el('div', 'fx-listname'), title = el('strong', null, item.name); title.title = item.name;
      label.appendChild(title); if (item.artist) label.appendChild(el('span', 'dim', item.artist));
      row.appendChild(label);
      if (item.original) row.appendChild(el('span', 'fx-chip pick', 'Original'));
      if (item.selected) row.appendChild(el('span', 'fx-chip pick', 'Selected'));
      const listed = !item.original && !item.noIndex;           // the nong is on Song File Hub, so it can be downloaded
      const ready = mode() === 'risky' && usable();              // Jukebox can be changed
      const stored = ready && !item.original && !!item.inJb;     // already downloaded: Jukebox has it
      const add = (btn) => { row.appendChild(btn); rowBtns.push(btn); return btn; };
      const button = (text, tip) => { const b = el('button', 'btn btn-ghost small-btn', text); b.type = 'button'; b.dataset.tip = tip; return b; };

      // Select: the original, or a nong Jukebox already has (Risky only)
      if (ready && !item.selected && (item.original || item.inJb)) {
        const use = button('Select', item.original ? 'Make Jukebox play the original song' : 'Make Jukebox play this nong');
        gate(use, selectReason() || runOff());
        use.addEventListener('click', async () => {
          if (!await ask({ title: 'Change what Jukebox uses?', body: `Jukebox will use ${item.original ? 'the original song' : `“${item.name}”`} for song ${songId}. Jukebox’s file for this song is backed up first. Geometry Dash must be closed.`, ok: 'Select' })) return;
          const r = await busy(use, () => api.jukeboxSelect(songId, item.original ? jb.original.id : item.key));
          if (r.ok) { showToast(item.original ? 'Jukebox now uses the original song' : `Jukebox now uses “${item.name}”`); await refresh(); } else showToast(r.error || 'Could not change Jukebox', 4500);
        });
        add(use);
      }
      // Download to GD: not with file changes Off, and not for a nong Jukebox already has (that one has Select)
      if (listed && mode() !== 'off' && !stored) {
        const toGd = button('Download to GD', riskyJb() ? `Add it to Jukebox and select it for song ${songId}` : `Put it in Geometry Dash as song ${songId}`);
        let off = '';
        if (!folderOk()) off = 'Set Geometry Dash’s folder in Settings › Songs first';
        else if (riskyJb() && (!jb.ok || (jb.hasSong && !jb.songOk))) off = 'Jukebox’s files are not in the format this app expects, so they will not be changed. Safe mode would replace the song file instead.';
        else off = runOff();
        gate(toGd, off);
        toGd.addEventListener('click', async () => {
          if (!await ask({ title: `Replace song ${songId}?`, body: gdText(item.name), ok: 'Download to GD' })) return;
          const sn = songNames.get(String(songId)), idle = toGd.textContent;
          toGd.textContent = 'Downloading…'; // greyed out with the loading wheel until it is done
          const r = await busy(toGd, () => api.nongDownload({ key: item.key, mode: 'gd', songId, songInfo: sn ? { name: sn.name, artist: sn.artist } : null }));
          toGd.textContent = idle;
          if (r.ok) { showToast(r.via === 'jukebox' ? `Jukebox now uses “${item.name}”` : `Song ${songId} is now “${item.name}”`, 3500); await refresh(); } else showToast(r.error || 'The download failed', 4500);
        });
        add(toGd);
      }
      // Delete: takes a downloaded nong out of Jukebox (Risky only)
      if (stored) {
        const del = button('Delete', 'Remove this nong from Jukebox');
        gate(del, selectReason() || runOff());
        del.addEventListener('click', async () => {
          if (!await ask({ title: 'Delete this nong?', body: `“${item.name}” is removed from Jukebox for song ${songId}, and its file is deleted unless another song uses it.${item.selected ? ' It is the selected one, so Jukebox goes back to the original song.' : ''} Jukebox’s files for this song are backed up first, and Undo last change brings the nong back. Geometry Dash must be closed.`, ok: 'Delete' })) return;
          const r = await busy(del, () => api.jukeboxDelete(songId, item.key, item.name));
          if (r.ok) { showToast(`Deleted “${item.name}” from Jukebox`); await refresh(); } else showToast(r.error || 'Could not delete the nong', 4500);
        });
        add(del);
      }
      // Listen: an icon that downloads the nong, plays it here and deletes the file when the playback stops. Always available (also while the game runs).
      // (the Original row listens to the song's own file, from the game server; its key is the song's id)
      if (listed || item.original) {
        const pv = el('button', 'btn btn-ghost small-btn nong-icon'); pv.type = 'button';
        const play = item.original ? { ...item, key: `original:${songId}` } : item;
        if (item.original) pv.dataset.orig = '1';
        const mine = listening && listening.key === play.key;
        if (mine) listening.btn = pv; // the list is redrawn when Jukebox or the game changes: the playing row keeps its stop button
        paintListen(pv, mine ? (listening.loading ? 'loading' : 'playing') : 'idle');
        pv.addEventListener('click', () => listenTo(play, pv, { songId, levelId }));
        row.appendChild(pv);
      }
      // The original song can be saved as a file too (from the game server, like Listen)
      if (item.original) {
        const dl = el('button', 'btn btn-ghost small-btn nong-icon'); dl.type = 'button'; dl.innerHTML = ICON_DL;
        dl.setAttribute('aria-label', 'Download the original song'); dl.dataset.tip = 'Download the original song as a file';
        dl.addEventListener('click', async () => {
          const r = await busy(dl, () => api.songDownload(songId, item.artist ? `${item.artist} - ${item.name}` : item.name));
          if (r.ok) showToast('Saved the song'); else if (!r.canceled) showToast(r.error || 'The download failed', 4000);
        });
        add(dl);
      }
      // Download: saves the nong as a file. An icon, always available (also while the game runs).
      if (listed) {
        const dl = el('button', 'btn btn-ghost small-btn nong-icon'); dl.type = 'button'; dl.innerHTML = ICON_DL;
        dl.setAttribute('aria-label', `Download “${item.name}”`); dl.dataset.tip = 'Download this nong as a file';
        dl.addEventListener('click', async () => {
          const r = await busy(dl, () => api.nongDownload({ key: item.key, mode: 'file' }));
          if (r.ok) showToast('Saved the nong'); else if (!r.canceled) showToast(r.error || 'The download failed', 4000);
        });
        add(dl);
      }
      return row;
    }

    function render() {
      const scrolled = listBox.scrollTop;
      listBox.replaceChildren(); rowBtns.length = 0;
      // the buttons above the list
      const b = gd && gd.backup;
      gate(openBtn, running === true ? 'Geometry Dash is already running.' : '');
      openBtn.dataset.tip = running === true ? 'Geometry Dash is already running.' : 'Start Geometry Dash';
      gate(undoBtn, !folderOk() ? 'Set Geometry Dash’s folder in Settings › Songs first' : mode() === 'off' ? offTip : !b ? 'Nothing to undo' : b.songId !== songId ? `The last change was to song ${b.songId}, so it can only be undone from that song’s menu or Settings › Songs` : runOff());
      if (b) undoBtn.dataset.tip = undoBtn.dataset.off === '1' ? undoBtn.dataset.tip : `Put the files back the way they were before “${b.label}”`;
      // a line only when Jukebox is there but cannot be used
      let warn = '';
      if (jb.installed && !jb.ok) warn = `Jukebox’s folder is not the way this app expects (${(jb.problems || [])[0] || 'unknown change'}), so it is not shown and will not be changed.`;
      else if (jb.installed && jb.hasSong && !jb.songOk) warn = `Jukebox’s file for this song is not in the format this app expects (${(jb.songProblems || [])[0] || 'unknown change'}), so it is not shown and will not be changed.`;
      jbLine.hidden = !warn; jbLine.textContent = warn;

      const needle = q.value.trim().toLowerCase(), match = (it) => !needle || `${it.name} ${it.artist || ''}`.toLowerCase().includes(needle);
      const hostedIds = new Set(usable() ? (jb.hosted || []).filter(h => h.hasFile).map(h => h.id) : []);
      const activeId = usable() && !jb.active.isDefault ? jb.active.id : null;
      const o = usable() && jb.original ? jb.original : null;
      const origItem = { original: true, name: o ? o.name : (songLabelOf(songId) || `Song ${songId}`), artist: o ? o.artist : '', selected: usable() && jb.active.isDefault };
      const nongs = res.entries.map(e => ({ key: e.key, name: e.name, artist: e.artist, forLevel: e.forLevel, selected: e.key === activeId, inJb: hostedIds.has(e.key) }));
      let active = null;
      if (activeId) active = nongs.find(n => n.selected) || { key: activeId, name: jb.active.name, artist: jb.active.artist, selected: true, inJb: true, noIndex: true };
      const section = (title, items) => { const f = items.filter(match); if (!f.length) return; listBox.appendChild(el('div', 'fx-count fx-nonghead', title)); f.forEach(it => listBox.appendChild(rowFor(it))); };
      if (usable()) {
        if (origItem.selected && match(origItem)) listBox.appendChild(rowFor(origItem));
        if (active && match(active)) listBox.appendChild(rowFor(active));
        section('Stored nongs', [...(origItem.selected ? [] : [origItem]), ...nongs.filter(n => n.inJb && !n.selected)]);
        section('Download nongs', nongs.filter(n => !n.inJb && !n.selected));
      } else {
        if (match(origItem)) listBox.appendChild(rowFor(origItem));
        section('Download nongs', nongs);
      }
      if (res.error) listBox.appendChild(el('div', 'fx-note', res.error));
      else if (!res.total) listBox.appendChild(el('div', 'fx-note', 'Song File Hub lists no nong for this song.'));
      else if (res.total > res.entries.length) listBox.appendChild(el('div', 'fx-note', `Showing the first ${res.entries.length} of ${res.total.toLocaleString()}. Search to narrow them down.`));
      listBox.scrollTop = scrolled; // a redraw (every 2 seconds, when something changed) keeps the place in the list
      lastSig = JSON.stringify([running, jb]);
      if (res0 && res0.ok) nongMemo.set(memoKey, { res: res0, gd, jb, running, at: Date.now() });
    }
    q.addEventListener('input', render);
    openBtn.addEventListener('click', async () => {
      const r = await busy(openBtn, () => api.gdLaunch());
      if (!r.ok) { if (!r.canceled) showToast(r.error || 'Could not start Geometry Dash', 4000); running = await api.gdRunning().catch(() => running); render(); return; }
      showToast('Starting Geometry Dash…', 2500); running = true; render();
      setTimeout(async () => { if (!m.overlay.isConnected) return; running = await api.gdRunning().catch(() => null); render(); }, 8000);
    });
    undoBtn.addEventListener('click', async () => {
      const b = gd && gd.backup; if (!b) return;
      if (!await ask({ title: 'Undo the last change?', body: `This puts ${b.kind === 'jukebox' ? 'Jukebox’s files' : 'the song file'} back the way ${b.kind === 'jukebox' ? 'they' : 'it'} was before “${b.label}”. Geometry Dash must be closed.`, ok: 'Undo' })) return;
      const r = await busy(undoBtn, () => api.gdUndo());
      if (r.ok) { showToast('The last change was undone'); await refresh(); } else showToast(r.error || 'Could not undo the change', 4500);
    });
    render();
    if (memo) refresh(); // the list is shown at once; what Jukebox and the game are doing is read again behind it
    // While the menu is open, what Jukebox has selected and whether the game is running are read again every 2 seconds, so a nong picked in the
    // game shows up here and the buttons grey out / come back as the game opens and closes. The list is only redrawn when something changed.
    let checking = false;
    const check = async () => {
      if (checking || acting || document.hidden) return;
      checking = true;
      try {
        const [j, r] = await Promise.all([api.jukeboxSong(songId).catch(() => null), api.gdRunning().catch(() => null)]);
        if (!m.overlay.isConnected || acting) return;
        const nextJb = j || jb, nextRunning = r === null ? running : r; // a failed read keeps what was shown
        if (JSON.stringify([nextRunning, nextJb]) === lastSig) return;
        jb = nextJb; running = nextRunning; render();
      } finally { checking = false; }
    };
    const timer = setInterval(() => { if (m.overlay.isConnected) check(); else clearInterval(timer); }, 2000);
  }

  fx.showSongLevels = async function (songId) {
    const counts = MODES.map(m => ({ m, n: levelsOf(m).filter(l => String(l.song) === String(songId)).length }));
    const best = counts.find(c => c.m === tabModes.list && c.n) || counts.slice().sort((a, b) => b.n - a.n)[0];
    showTab('list');
    await switchListMode(best.m);
    $('#statusFilter').value = '__all__'; $('#completedOnly').checked = false;
    state.tagFilters = {}; state.edelMin = state.edelMax = null; fx.syncEdelInputs(); renderTagFilterPanel(); updateTagFilterCount();
    $('#search').value = `song:${songId}`; updateSearchClearBtn(); applyFilters();
    const other = counts.find(c => c.m !== best.m && c.n);
    showToast(`${plural(best.n, 'level')} use this song${other ? ` (and ${other.n} in the ${modeLabel(other.m).toLowerCase()} list)` : ''}`);
  };
  async function refreshSongCache() {
    try { const c = await window.aredl.getSongCache(); Object.entries(c).forEach(([id, v]) => rememberSong(id, v)); } catch { /* none known yet */ }
  }
  const rerenderSongViews = () => { try { refreshSongStats(); } catch { /* not ready */ } try { applyFilters(); } catch { /* list not ready */ } try { renderFavourites(); } catch { /* not ready */ } };
  function songInfoText() {
    const ids = distinctSongIds();
    if (!ids.length) return 'Finds the names of all songs on the lists, about one per second so the game server isn’t hammered. It runs in the background and you can stop it any time. (Open the Demon List first so the lists are loaded.)';
    const known = ids.filter(id => songNames.has(String(id))).length;
    return `${known} of ${ids.length} song names are known. “Look up all song names” finds the rest, about one per second so the game server isn’t hammered. It runs in the background and you can stop it any time.`;
  }
  // Settings › Data loading › Level data: keeping what is loaded for a level, and downloading it for every level
  function wireLevelData() {
    const KINDS = [['detail', 'Level details'], ['creators', 'Creators'], ['history', 'History'], ['packs', 'Packs'], ['copies', 'Custom copies'], ['records', 'Records'], ['gd', 'Game server details']];
    const kindsOn = () => Object.assign({ detail: true }, appSettings.levelDlKinds || {}); // the level details unless switched off; the rest only when switched on
    const toggle = $('#levelCacheToggle'), days = $('#levelCacheDays'), info = $('#levelCacheInfo'), clear = $('#levelCacheClear');
    const box = $('#levelDlKinds'), start = $('#levelDlStart'), stop = $('#levelDlStop'), status = $('#levelDlStatus'), auto = $('#levelDlAuto');
    toggle.checked = appSettings.levelCache !== false;
    days.value = String(appSettings.levelCacheDays === undefined ? 7 : appSettings.levelCacheDays);
    auto.checked = appSettings.levelDlAuto === true;
    toggle.addEventListener('change', () => setSetting('levelCache', toggle.checked));
    days.addEventListener('change', () => setSetting('levelCacheDays', Number(days.value)));
    auto.addEventListener('change', () => setSetting('levelDlAuto', auto.checked));
    KINDS.forEach(([key, label]) => {
      const wrap = el('label', 'checkbox-wrap'), input = el('input'); input.type = 'checkbox'; input.checked = kindsOn()[key] === true;
      input.addEventListener('change', () => setSetting('levelDlKinds', Object.assign(kindsOn(), { [key]: input.checked })));
      wrap.append(input, document.createTextNode(` ${label}`)); box.appendChild(wrap);
    });
    async function refreshInfo() {
      let i = null; try { i = await window.aredl.levelCacheInfo(); } catch { i = null; }
      info.textContent = !i ? 'Not available.' : i.items ? `${i.items.toLocaleString()} saved answers, ${(i.bytes / 1048576).toFixed(1)} MB on this computer.` : 'Nothing is saved yet.';
    }
    clear.addEventListener('click', async () => {
      const ok = await fx.confirm({ title: 'Clear saved level data?', body: 'Everything saved about levels on this computer is deleted. Each level asks for its data again the next time it is opened.', confirmLabel: 'Clear', danger: true });
      if (!ok) return;
      await window.aredl.levelCacheClear().catch(() => null);
      detailCache.clear(); creatorsCache.clear(); creatorsDone.clear(); gdInfoCache.clear();
      await refreshInfo(); showToast('Saved level data cleared');
    });
    const tagExport = $('#levelTagExport');
    tagExport.addEventListener('click', async () => {
      tagExport.disabled = true; const label = tagExport.textContent; tagExport.textContent = 'Exporting…';
      const res = await window.aredl.levelTagsExport().catch(err => ({ ok: false, error: errMsg(err) }));
      tagExport.disabled = false; tagExport.textContent = label;
      if (res.canceled) return;
      if (!res.ok) { showToast(res.error || 'The tags could not be exported.'); return; }
      showToast(`Saved ${res.tags.toLocaleString('en-US')} tags${res.unresolved ? `, ${res.unresolved} without a name` : ''}`);
      refreshInfo();
    });
    // every level of both lists, as the requests will name them (the game level id is what the app asks with)
    async function startDownload() {
      await bothLevels();
      const levels = MODES.flatMap(m => levelsOf(m).filter(l => l.level_id != null).map(l => ({ id: l.level_id, mode: m, gd: l.level_id })));
      return window.aredl.levelDlStart({ levels, kinds: kindsOn() }).catch(err => ({ ok: false, error: errMsg(err) }));
    }
    start.addEventListener('click', async () => {
      start.disabled = true; status.textContent = 'Loading the level lists…';
      const res = await startDownload();
      if (!res.ok) { status.textContent = res.error || 'Could not start.'; start.disabled = false; }
    });
    stop.addEventListener('click', () => { stop.disabled = true; stop.textContent = 'Stopping…'; window.aredl.levelDlStop(); });
    // the time left as the main process measured it (a moving average, so it settles instead of jumping)
    const dlEta = (p) => {
      if (p.etaSecs == null) return 'estimating the time left…';
      const s = p.etaSecs;
      return s < 60 ? `about ${Math.max(1, s)} s left` : s < 3600 ? `about ${Math.round(s / 60)} min left` : `about ${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min left`;
    };
    const show = (p) => {
      if (!p) return;
      if (p.running) {
        start.hidden = true; stop.hidden = false; stop.disabled = false; stop.textContent = 'Stop';
        status.textContent = `Downloading… ${p.done.toLocaleString()} of ${p.total.toLocaleString()} levels${p.errors ? `, ${p.errors} failed` : ''}, ${dlEta(p)}${p.message ? `. ${p.message}` : '.'}`;
      } else {
        start.hidden = false; start.disabled = false; stop.hidden = true;
        if (p.total) { status.textContent = `${p.message || 'Done'} ${p.done.toLocaleString()} of ${p.total.toLocaleString()} levels${p.errors ? `, ${p.errors} failed` : ''} at ${new Date().toLocaleTimeString()}.`.replace(/^ /, ''); refreshInfo(); }
      }
    };
    window.aredl.onLevelDlProgress(show);
    window.aredl.levelDlStatus().then(p => { if (p && p.running) show(p); }).catch(() => {});
    refreshInfo();
    // in the background, a few seconds after start-up, when it is switched on
    setTimeout(() => { if (appSettings.levelDlAuto === true && appSettings.levelCache !== false) startDownload(); }, 10000);
  }
  // Settings › Songs › Geometry Dash folder: the place "Download to GD" writes to, how much the app may change there, and Jukebox.
  const TAMPER_TEXT = {
    off: 'Nothing in Geometry Dash’s or Jukebox’s folders is ever written, backed up or undone. Risk: none. Download (to a file you choose) and reading what Jukebox has selected still work.',
    safe: 'Download to GD puts the nong in the game’s song folder as the song’s ID plus .mp3, replacing that one file after backing it up. Jukebox is only read. Risk: low. One file changes and Undo puts it back. If Jukebox has another nong selected for that song, the game keeps playing that one, and Jukebox will treat the new file as the original.',
    risky: 'Works through Jukebox instead of the song file: Download to GD adds the nong to Jukebox and selects it (the game’s own song file is not touched; for a song Jukebox has not seen yet, an entry for it is created in the same format), and you can switch what Jukebox uses from the song menu. Before each change the app checks that Jukebox’s folders and that song’s file still have exactly the structure it knows, and writes nothing if an update changed it; the files are backed up first. Risk: moderate. It edits another mod’s data, so a Jukebox update that keeps the same field names but changes what they mean could not be noticed (Undo covers that). Without Jukebox this works like Safe.',
  };
  function wireGdFolder() {
    const info = $('#gdFolderInfo'), detect = $('#gdDetectBtn'), pick = $('#gdPickBtn'), open = $('#gdOpenBtn');
    const sel = $('#gdTamper'), tInfo = $('#gdTamperInfo'), jInfo = $('#gdJukeboxInfo'), bInfo = $('#gdBackupInfo'), undo = $('#gdUndoBtn');
    if (!info) return;
    const level = () => (['off', 'safe', 'risky'].includes(appSettings.gdTamper) ? appSettings.gdTamper : 'off');
    sel.value = level(); tInfo.textContent = TAMPER_TEXT[level()];
    const show = (s, note) => {
      let t;
      if (s.ok) t = `${s.source === 'detected' ? 'Found automatically: ' : 'In use: '}${s.dir} (${s.hasSave ? 'game save found' : 'no save file here'}, ${s.songs} downloaded ${s.songs === 1 ? 'song' : 'songs'}).`;
      else if (s.dir) t = `${s.reason || 'This folder cannot be used.'} (${s.dir})${s.suggested ? ` Geometry Dash’s usual folder was found at ${s.suggested}; use Find automatically to switch to it.` : ''}`;
      else t = 'Not set. Use Find automatically, or Choose folder if the songs are somewhere else. “Download to GD” in the song menu needs it.';
      info.textContent = (note ? note + ' ' : '') + t;
      open.disabled = !s.ok;
      const j = s.jukebox;
      jInfo.textContent = !s.ok ? 'Needs the Geometry Dash folder first.' : !j || !j.installed ? 'Not found in this folder. Without it the app only works with the song files.' : j.ok ? 'Found. Its folders have the structure this app expects, so what it has selected is shown in the song menu.' : `Found, but its folder is not the way this app expects (${(j.problems || [])[0] || 'unknown change'}). Nothing in it will be shown or changed.`;
      const b = s.backup;
      bInfo.textContent = b ? `${b.label || 'A change'} · ${b.kind === 'jukebox' ? 'Jukebox' : 'song file'}${b.songId ? ` · song ${b.songId}` : ''} · ${new Date(b.at).toLocaleString()}` : 'Nothing has been changed.';
      undo.disabled = !b || !s.ok || level() === 'off';
      undo.dataset.tip = level() === 'off' ? 'Turned off in the setting above' : 'Put the files back the way they were before the latest change';
    };
    const refresh = async (note) => { try { show(await window.aredl.gdStatus(), note); } catch { info.textContent = 'The folder could not be checked.'; } };
    detect.addEventListener('click', async () => { const s = await window.aredl.gdDetect(); show(s, s.notFound ? 'Geometry Dash’s usual folder was not found.' : ''); });
    pick.addEventListener('click', async () => { const s = await window.aredl.gdPick(); if (!s.canceled) show(s, s.rejected || ''); });
    open.addEventListener('click', () => { window.aredl.gdOpenFolder(); });
    sel.addEventListener('change', async () => { await setSetting('gdTamper', sel.value); tInfo.textContent = TAMPER_TEXT[level()]; refresh(); });
    let armed = null;
    undo.addEventListener('click', async () => {
      if (!armed) { undo.textContent = 'Click again to undo'; armed = setTimeout(() => { armed = null; undo.textContent = 'Undo last change'; }, 6000); return; }
      clearTimeout(armed); armed = null; undo.textContent = 'Undo last change';
      const r = await window.aredl.gdUndo();
      showToast(r.ok ? 'The last change was undone' : (r.error || 'Could not undo the change'), r.ok ? 2500 : 4500);
      refresh();
    });
    refresh();
  }
  function wireSongSettings() {
    const toggle = $('#showSongNames'), bulk = $('#songBulkBtn'), stop = $('#songBulkStopBtn'), info = $('#songBulkInfo'), forget = $('#songForgetBtn');
    toggle.checked = appSettings.showSongNames !== false;
    toggle.addEventListener('change', () => { setSetting('showSongNames', toggle.checked); songVersion++; rerenderSongViews(); });
    const eta = (p) => {
      const secs = (Date.now() - (p.startedAt || Date.now())) / 1000;
      if (!p.done || secs < 3) return 'estimating the time left…';
      const left = Math.round(((p.total - p.done) / (p.done / secs)));
      return left < 60 ? `about ${Math.max(1, left)} s left` : left < 3600 ? `about ${Math.round(left / 60)} min left` : `about ${Math.floor(left / 3600)} h ${Math.round((left % 3600) / 60)} min left`;
    };
    fx.songEta = eta;
    bulk.addEventListener('click', async () => {
      bulk.disabled = true; bulk.textContent = 'Starting…'; info.textContent = 'Starting the lookup…';
      await bothLevels();
      const ids = distinctSongIds();
      const res = await window.aredl.songBulkStart(ids).catch(err => ({ ok: false, error: errMsg(err) }));
      if (!res.ok) { info.textContent = res.error || 'Could not start.'; bulk.disabled = false; bulk.textContent = 'Look up all song names'; return; }
      if (!res.total) { info.textContent = `All ${ids.length} song names are already known.`; bulk.disabled = false; bulk.textContent = 'Look up all song names'; }
    });
    // forget every saved song name (they are looked up again when needed), after a question
    forget.addEventListener('click', async () => {
      let count = 0;
      try { count = Object.keys(await window.aredl.getSongCache()).length; } catch { count = 0; }
      if (!count) { showToast('No song names are saved'); return; }
      const ok = await fx.confirm({
        title: 'Forget all song names?',
        body: `The ${count.toLocaleString()} song name${count === 1 ? '' : 's'} saved on this computer will be deleted. Each one is looked up again when it is needed, or all at once with “Look up all song names”.`,
        confirmLabel: 'Forget all', danger: true,
      });
      if (!ok) return;
      const res = await window.aredl.songForgetAll().catch(err => ({ ok: false, error: errMsg(err) }));
      if (!res || !res.ok) { showToast((res && res.error) || 'Could not forget the song names'); return; }
      await refreshSongCache(); songVersion++; rerenderSongViews();
      info.textContent = `Forgot ${res.count.toLocaleString()} song name${res.count === 1 ? '' : 's'}.`;
      showToast(`Forgot ${res.count.toLocaleString()} song name${res.count === 1 ? '' : 's'}`);
    });
    stop.addEventListener('click', () => { stop.disabled = true; stop.textContent = 'Stopping…'; info.textContent = 'Stopping after the song being looked up…'; window.aredl.songBulkStop(); });
    let lastRefresh = 0;
    window.aredl.onSongBulkProgress(async (p) => {
      bulk.hidden = p.running; forget.hidden = p.running; stop.hidden = !p.running;
      if (p.running) { stop.disabled = !!p.stop; stop.textContent = p.stop ? 'Stopping…' : 'Stop'; }
      if (!p.running) { bulk.disabled = false; bulk.textContent = 'Look up all song names'; }
      if (p.running && p.stop) { info.textContent = 'Stopping after the song being looked up…'; }
      else if (p.running) {
        info.textContent = `Looking up song names… ${p.done} of ${p.total} done${p.failed ? ` (${p.failed} not found)` : ''}, ${eta(p)}.`;
        if (p.done - lastRefresh >= 15) { lastRefresh = p.done; await refreshSongCache(); }
      } else {
        lastRefresh = 0; await refreshSongCache(); rerenderSongViews();
        info.textContent = `Finished: ${p.done} looked up${p.failed ? `, ${p.failed} couldn’t be found` : ''}. ${songInfoText()}`;
      }
    });
    window.aredl.songBulkStatus().then(p => { if (p && p.running) { bulk.hidden = true; stop.hidden = false; info.textContent = `Looking up song names… ${p.done} of ${p.total} done, ${eta(p)}.`; } }).catch(() => {});
  }

  // ==========================================================================
  // Sync (settings card): a Google Drive folder, with one save file per AREDL API key
  // ==========================================================================
  const SYNC_REPORT_KEY = 'aredl-sync-report';
  let syncSections = [];
  const ago = (iso) => (Number.isFinite(Date.parse(iso)) ? formatRelativeTime(new Date(iso)) : ''); // (the same “x ago” as everywhere: Settings › Dates sets its precision)
  const partName = (id) => (syncSections.find(s => s.id === id) || { label: id }).label;
  function syncResultBox(kind, title, lines = []) {
    const box = $('#syncResult'); box.replaceChildren(); box.className = `transfer-result ${kind}`;
    box.appendChild(el('strong', null, title)); lines.forEach(t => box.appendChild(el('div', 'transfer-detail', t)));
    $('#syncResultLine').hidden = false;
  }
  function describeSync(res) {
    const names = (ids) => ids.map(partName).join(', ');
    const lines = [];
    if (res.mode === 'save') {
      if (res.pushed.length) lines.push(`Saved: ${names(res.pushed)}.`);
      if (res.file) lines.push(`File: ${res.file.name} in “${res.file.folder}”${res.file.modifiedTime ? `, ${ago(res.file.modifiedTime)}` : ''}.`);
      return { title: 'Saved to Google Drive.', lines };
    }
    if (res.pulled.length) lines.push(`Replaced from the save: ${names(res.pulled)}.`);
    if (res.unchanged) lines.push(`Already the same: ${res.unchanged} ${res.unchanged === 1 ? 'part' : 'parts'}.`);
    if (res.missing && res.missing.length) lines.push(`Not in the save, left as they are: ${names(res.missing)}.`);
    return { title: res.pulled.length ? 'Loaded from Google Drive.' : 'Nothing to change.', lines };
  }
  // the two timing dropdowns (shown once a folder is connected); linked = the check time follows the save time
  async function refreshSyncTiming(show) {
    for (const id of ['syncTimingSep', 'syncSaveLine', 'syncCheckLine', 'syncLinkLine', 'syncTimerLine']) $('#' + id).hidden = !show;
    if (!show) { clearInterval(syncClock); syncClock = null; return; }
    let iv; try { iv = await window.aredl.syncGetIntervals(); } catch { return; }
    syncTimes = { saveAt: iv.nextSave ? Date.now() + (iv.nextSave - iv.now) : null, checkAt: iv.nextCheck ? Date.now() + (iv.nextCheck - iv.now) : null, linked: iv.linked, pending: iv.pending, save: iv.save, check: iv.check };
    drawSyncClock();
    if (!syncClock) syncClock = setInterval(() => { if (!document.hidden && document.getElementById('tab-settings').classList.contains('active')) drawSyncClock(); }, 1000);
    $('#syncSaveSelect').value = String(iv.save);
    $('#syncCheckSelect').value = String(iv.linked ? iv.save : iv.check);
    $('#syncLinked').checked = iv.linked;
    setSelectDisabled($('#syncCheckSelect'), iv.linked);
    $('#syncCheckLine').classList.toggle('muted', iv.linked);
  }
  // a live countdown to the next save and the next check
  let syncClock = null, syncTimes = null;
  function drawSyncClock() {
    const t = syncTimes, box = $('#syncTimerText');
    if (!t || !box) return;
    const left = (at) => { const ms = Math.max(0, at - Date.now()), m = Math.floor(ms / 60000), sec = Math.floor(ms / 1000) % 60; return `${m}:${String(sec).padStart(2, '0')}`; };
    const save = t.saveAt ? `next save in ${left(t.saveAt)}${t.pending ? ' (changes are waiting to be saved)' : ' (nothing to save right now)'}` : 'saves when the app closes';
    const check = t.checkAt ? `next check in ${left(t.checkAt)}` : 'checks when the app starts';
    const txt = t.linked ? (t.saveAt ? `Save and check together: ${left(t.saveAt)} until the next run${t.pending ? ' (changes are waiting to be saved)' : ' (nothing to save right now)'}.` : 'Nothing runs on a timer; the app saves when it closes.') : `${save[0].toUpperCase() + save.slice(1)}; ${check}.`;
    if (box.textContent !== txt) box.textContent = txt; // (the page is laid out again only when the text changed)
    if (t.saveAt && Date.now() > t.saveAt + 1500) { syncTimes = null; refreshSyncTiming(true); } // a run happened: ask for the new times
    else if (t.checkAt && Date.now() > t.checkAt + 1500) { syncTimes = null; refreshSyncTiming(true); }
  }
  async function saveSyncTiming(from) {
    const linked = $('#syncLinked').checked;
    const save = Number($('#syncSaveSelect').value);
    let check = Number($('#syncCheckSelect').value);
    if (linked) check = save;
    else if (from === 'link') check = save; // unlinking starts both at the same time
    await window.aredl.syncSetIntervals({ save, check, linked }).catch(() => {});
    refreshSyncTiming(true);
  }
  async function refreshSync() {
    let st;
    try { st = await window.aredl.syncStatus(); } catch { return; }
    if (!syncSections.length) { try { syncSections = await window.aredl.transferInfo(); } catch { /* labels fall back to ids */ } }
    $('#syncMoreLine').hidden = !st.folder;
    $('#syncAuto').checked = st.enabled;
    await refreshSyncTiming(!!st.folder);
    const parts = $('#syncParts'); parts.replaceChildren();
    (syncSections.length ? syncSections : st.parts.map(id => ({ id, label: id, about: '' }))).forEach(sec => {
      const row = el('label', 'transfer-check'); const cb = el('input'); cb.type = 'checkbox'; cb.value = sec.id; cb.checked = st.parts.includes(sec.id);
      const t = el('span', 'transfer-check-text'); t.appendChild(el('b', null, sec.label)); if (sec.about) t.appendChild(el('small', null, sec.about)); row.append(cb, t); parts.appendChild(row);
    });
    driveUi(st);
    // one plain sentence about what is in the folder for this API key
    const t = $('#syncStatusText');
    if (!st.folder) t.textContent = 'No Google Drive folder connected yet.';
    else if (st.needsKey) t.textContent = 'Sign in with your AREDL API key first. Each API key has its own save file in the folder.';
    else if (st.remoteError) t.textContent = `The folder couldn’t be checked (${st.remoteError}).`;
    else if (st.remoteFile && st.remoteFile.exists) t.textContent = `Folder “${st.folderName}” has a save for this API key (${st.fileName}), last saved ${ago(st.remoteFile.modifiedTime)}.`;
    else t.textContent = `Folder “${st.folderName}” has no save for this API key yet. Sync now creates it as ${st.fileName}.`;
  }
  // ---- Google Drive: sign in, create a folder, or choose an existing one ----
  async function driveConnectAndReport(opts, okTitle, okLine) {
    const r = await window.aredl.driveConnect(opts).catch(err => ({ error: errMsg(err) }));
    if (r.error) { syncResultBox('error', r.error); return false; }
    $('#syncResultLine').hidden = true; await refreshSync();
    syncResultBox('ok', okTitle, [okLine]);
    return true;
  }
  async function driveChooseFolder() {
    const m = openModal({ title: 'Choose a Google Drive folder', wide: true });
    m.body.appendChild(el('div', 'fx-note', 'Loading folders…'));
    const r = await window.aredl.driveListFolders().catch(err => ({ error: errMsg(err) }));
    if (!m.overlay.isConnected) return;
    if (r.error) { m.body.replaceChildren(el('div', 'fx-note', `The folders couldn’t be loaded (${r.error}).`)); return; }
    const search = el('input', 'fx-input'); search.type = 'text'; search.placeholder = 'Filter folders…'; search.spellcheck = false;
    const list = el('div', 'fx-folder-list'), msg = el('div', 'fx-note small');
    const draw = () => {
      const q = norm(search.value).trim(); list.replaceChildren();
      const rows = r.folders.filter(f => !q || norm(f.name).includes(q));
      if (!rows.length) list.appendChild(el('div', 'fx-note', r.folders.length ? 'No folder matches.' : 'This Google Drive has no folders yet. Create a new one instead.'));
      rows.forEach(f => {
        const b = el('button', 'fx-folder-row'); b.type = 'button';
        b.append(el('span', 'fx-folder-name', f.name), f.hasSave ? el('span', 'fx-badge', 'Has your save') : el('span', 'fx-folder-date', ''), el('span', 'fx-folder-date', f.modifiedTime ? ago(f.modifiedTime) : ''));
        b.addEventListener('click', async () => {
          msg.textContent = `Connecting “${f.name}”…`;
          m.close();
          await driveConnectAndReport({ folderId: f.id, name: f.name, mode: 'use' }, `Folder “${f.name}” connected.`, f.hasSave ? 'It already has a save for this API key. Press “Sync now” to save this app to it, or to use it.' : 'It has no save for this API key yet. Press “Sync now” to save this app to it.');
        });
        list.appendChild(b);
      });
    };
    search.addEventListener('input', draw);
    m.body.replaceChildren(search, list, msg); draw();
  }
  async function driveUi(st) {
    const box = $('#driveBox'); if (!box) return;
    const d = st.drive || await window.aredl.driveInfo().catch(() => null);
    if (!d) return;
    box.replaceChildren();
    const btns = el('div', 'transfer-btns');
    const fail = (t) => syncResultBox('error', t);
    if (!d.signedIn) {
      if (!d.configured) {
        box.appendChild(el('div', 'fx-hint', 'Google needs an OAuth client for the app, made once in Google Cloud Console: create a project, turn on the Google Drive API, then create an OAuth client ID of type “Desktop app” and paste its ID and secret here. While the project is in Testing, the Google account has to be added as a test user.'));
        const a = el('a', 'linklike', 'Open Google Cloud Console credentials'); a.href = 'https://console.cloud.google.com/apis/credentials'; a.target = '_blank'; a.rel = 'noopener'; box.appendChild(a);
        const id = el('input', 'fx-input'); id.type = 'text'; id.placeholder = 'Client ID'; id.spellcheck = false;
        const sec = el('input', 'fx-input'); sec.type = 'password'; sec.placeholder = 'Client secret'; sec.spellcheck = false;
        const save = el('button', 'btn btn-ghost small-btn', 'Save');
        save.addEventListener('click', async () => { if (!id.value.trim() || !sec.value.trim()) { fail('Both the client ID and the secret are needed.'); return; } await window.aredl.driveSetClient(id.value, sec.value); refreshSync(); });
        btns.appendChild(save); box.append(id, sec, btns);
        return;
      }
      const go = el('button', 'btn small-btn', 'Connect a Google account'), cancel = el('button', 'btn btn-ghost small-btn', 'Cancel'); cancel.hidden = true;
      go.addEventListener('click', async () => {
        go.disabled = true; go.textContent = 'Waiting for Google in the browser…'; cancel.hidden = false;
        const r = await window.aredl.driveSignIn().catch(err => ({ error: errMsg(err) }));
        if (r && r.error && r.error !== 'Sign-in cancelled.') fail(r.error);
        refreshSync();
      });
      cancel.addEventListener('click', () => window.aredl.driveCancelSignIn());
      btns.append(go, cancel); box.appendChild(btns);
      return;
    }
    box.appendChild(el('div', 'fx-hint', `Signed in as ${d.account || 'a Google account'}.${d.folder ? ` Folder: “${d.folder.name}”.` : ' No folder connected yet.'}`));
    const mk = el('button', 'btn btn-ghost small-btn', 'Create a new folder…'), ex = el('button', 'btn btn-ghost small-btn', 'Choose an existing folder…'), out = el('button', 'btn btn-ghost small-btn', 'Sign out');
    mk.addEventListener('click', async () => {
      const name = await askName({ title: 'New Google Drive folder', label: 'Folder name', value: 'AREDL Desktop', ok: 'Create folder' });
      if (name) await driveConnectAndReport({ mode: 'create', name }, `Folder “${name}” created in Google Drive.`, 'It is empty. Press “Sync now” to save this app to it.');
    });
    ex.addEventListener('click', driveChooseFolder);
    out.addEventListener('click', async () => { await window.aredl.driveSignOut(); $('#syncResultLine').hidden = true; refreshSync(); });
    btns.append(mk, ex, out); box.appendChild(btns);
  }
  function wireSync() {
    $('#syncAuto').addEventListener('change', (e) => window.aredl.syncSetEnabled(e.target.checked));
    $('#syncSaveSelect').addEventListener('change', () => saveSyncTiming('save'));
    $('#syncCheckSelect').addEventListener('change', () => saveSyncTiming('check'));
    $('#syncLinked').addEventListener('change', () => saveSyncTiming('link'));
    $('#syncParts').addEventListener('change', () => window.aredl.syncSetParts([...$('#syncParts').querySelectorAll('input:checked')].map(i => i.value)));
    const runSync = async (choice) => {
      const btn = $('#syncNowBtn'); btn.disabled = true;
      try {
        flushSoftSettings();
        const res = await window.aredl.syncNow(choice);
        if (!res.ok) { syncResultBox('error', res.error || 'The sync failed.'); return; }
        if (res.reload) { try { sessionStorage.setItem(SYNC_REPORT_KEY, JSON.stringify(res)); } catch { /* fine */ } softPatch = null; clearTimeout(softTimer); softTimer = null; location.reload(); return; }
        const d = describeSync(res); syncResultBox('ok', d.title, d.lines); refreshSync();
      } catch (err) { syncResultBox('error', `The sync failed: ${errMsg(err)}`); } finally { btn.disabled = false; }
    };
    // The comparison as an outline: what the part is, then each kind of difference with its items as sub-points and what each button would do about it.
    function renderSyncChanges(box, res) {
      box.innerHTML = '';
      if (!res || !res.ok) { box.appendChild(el('p', 'dim', (res && res.error) || 'Couldn’t compare.')); return; }
      if (!res.parts.length) { box.appendChild(el('p', 'dim', 'This app and the folder’s save are the same. Nothing would change.')); return; }
      const total = (p) => p.onlyHere.length + p.onlyFolder.length + (p.changed || 0);
      box.appendChild(el('p', 'fx-hint', `${plural(res.parts.length, 'part')} differ between this app and the folder’s save. Nothing has been changed: this is only a comparison.`));
      const li = (text, cls) => el('li', cls || null, text);
      const sub = (items, more) => { const ul = el('ul', 'sync-sub'); items.slice(0, 10).forEach(t => ul.appendChild(li(t))); if (items.length > 10) ul.appendChild(li(`…and ${items.length - 10} more`, 'sync-more')); return ul; };
      const point = (head, items, effects) => { // one kind of difference: a heading, its items, then what each button does
        const row = li(null, 'sync-point'); row.appendChild(el('span', 'sync-point-head', head));
        if (items && items.length) row.appendChild(sub(items));
        const fx2 = el('ul', 'sync-sub sync-effects');
        effects.forEach(([who, what]) => { const e = li(null); e.append(el('b', null, who + ': '), document.createTextNode(what)); fx2.appendChild(e); });
        row.appendChild(fx2);
        return row;
      };
      for (const p of res.parts) {
        const one = (p.noun && p.noun[0]) || 'item', many = (p.noun && p.noun[1]) || 'items';
        const them = (n) => (n === 1 ? 'it' : 'them');
        const card = el('div', 'sync-change');
        const head = el('div', 'sync-change-head'); head.append(el('strong', null, p.label), el('span', 'sync-count', p.folderHasNone ? 'not in the folder' : plural(total(p), 'difference')));
        card.appendChild(head);
        if (p.about) card.appendChild(el('div', 'fx-hint', `This part holds ${p.about}.`));
        const ul = el('ul', 'sync-points');
        if (p.folderHasNone) ul.appendChild(point('The folder has no save of this part yet.', p.onlyHere, [['Save this app to the folder', 'creates it in the folder from what is here.'], ['Use the folder’s save', 'leaves this part here as it is, because the folder has nothing to bring.']]));
        else {
          if (p.onlyHere.length) ul.appendChild(point(`Only in this app: ${plural(p.onlyHere.length, one, many)}`, p.onlyHere, [['Save this app to the folder', `adds ${them(p.onlyHere.length)} to the folder.`], ['Use the folder’s save', `removes ${them(p.onlyHere.length)} from this app.`]]));
          if (p.onlyFolder.length) ul.appendChild(point(`Only in the folder: ${plural(p.onlyFolder.length, one, many)}`, p.onlyFolder, [['Use the folder’s save', `brings ${them(p.onlyFolder.length)} into this app.`], ['Save this app to the folder', `removes ${them(p.onlyFolder.length)} from the folder.`]]));
          if (p.changed) ul.appendChild(point(`In both, with different content: ${p.changed}`, p.changedNames && p.changedNames.length ? p.changedNames : null, [['Save this app to the folder', 'the folder gets the version from this app.'], ['Use the folder’s save', 'this app gets the version from the folder.']]));
        }
        card.appendChild(ul);
        box.appendChild(card);
      }
    }
    // Sync now: asks whether to save this app to the folder, or to use the folder's save to overwrite this app
    $('#syncNowBtn').addEventListener('click', async () => {
      const st = await window.aredl.syncStatus().catch(() => null);
      if (!st || !st.folder) { syncResultBox('error', 'Connect a Google Drive folder first (Google Drive folder, above).'); return; }
      if (st.needsKey) { syncResultBox('error', 'Sign in with your AREDL API key first. Each API key has its own save file in the folder.'); return; }
      const has = !!(st.remoteFile && st.remoteFile.exists);
      const m = openModal({ title: 'Sync now' });
      m.body.appendChild(el('div', 'fx-note', `Folder: Google Drive › ${st.folderName}`));
      m.body.appendChild(el('div', 'fx-note', has ? `It has a save for this API key, last saved ${ago(st.remoteFile.modifiedTime)}.` : 'It has no save for this API key yet.'));
      const row = el('div', 'fx-row');
      const save = el('button', 'btn small-btn', 'Save this app to the folder'), use = el('button', 'btn btn-ghost small-btn', 'Use the folder’s save'), cancel = el('button', 'btn btn-ghost small-btn', 'Cancel');
      use.disabled = !has; row.append(save, use, cancel); m.body.appendChild(row);
      // what would change, before choosing: a list of every difference between this app and the folder's save (nothing is applied)
      const listBtn = el('button', 'btn btn-ghost small-btn', 'List the changes'), changes = el('div', 'sync-changes');
      listBtn.addEventListener('click', async () => {
        listBtn.disabled = true; listBtn.textContent = 'Comparing…'; changes.innerHTML = '';
        try { renderSyncChanges(changes, await window.aredl.syncPreview()); } catch (err) { changes.appendChild(el('p', 'dim', `Couldn’t compare (${errMsg(err)}).`)); }
        listBtn.disabled = false; listBtn.textContent = 'List the changes again';
      });
      m.body.append(listBtn, changes);
      m.body.appendChild(el('div', 'fx-note small', has ? 'Saving replaces the folder’s save with this app’s data. Using the folder’s save replaces this app’s data with it, and the app reloads.' : 'Saving creates the save in the folder. Using the folder’s save is available once it exists.'));
      save.addEventListener('click', () => { m.close(); runSync('save'); });
      use.addEventListener('click', () => { m.close(); runSync('load'); });
      cancel.addEventListener('click', () => m.close());
    });
    try { // after the reload that applies what was brought in
      const saved = sessionStorage.getItem(SYNC_REPORT_KEY);
      if (saved) { sessionStorage.removeItem(SYNC_REPORT_KEY); const res = JSON.parse(saved); setTimeout(async () => { syncSections = await window.aredl.transferInfo().catch(() => []); showTab('settings'); const d = describeSync(res); syncResultBox('ok', d.title, d.lines); $('#syncResultLine').scrollIntoView({ block: 'center' }); }, 800); }
    } catch { /* no summary */ }
    window.aredl.onSyncWaiting((parts) => actionToast(`Changes from another computer are waiting (${parts.length} ${parts.length === 1 ? 'part' : 'parts'}).`, 'Sync now', () => { showTab('settings'); setTimeout(() => $('#syncNowBtn').click(), 350); }));
  }
  fx.onSettingsShown = () => { refreshSync(); refreshBackdropSettings(); $('#songBulkInfo').textContent = songInfoText(); };

  // ==========================================================================
  // The Demon List Refresh button: a popup with separate choices; a click outside it closes it (what is running carries on)
  // ==========================================================================
  fx.openRefreshPopup = function () {
    if (current && current.isRefresh) return;
    const m = openModal({ title: 'Refresh' }); m.isRefresh = true;
    const row = (title, about) => {
      const r = el('div', 'fx-refresh-row'), t = el('div', 'fx-refresh-text'), btn = el('button', 'btn small-btn', 'Refresh'), st = el('div', 'fx-hint', '');
      t.append(el('strong', null, title), el('div', 'fx-hint', about), st); r.append(t, btn); m.body.appendChild(r);
      return { btn, st };
    };
    const lv = row('Level info', 'Reloads the list and the selected level. Song names are left alone.');
    lv.btn.addEventListener('click', async () => {
      lv.btn.disabled = true; lv.btn.textContent = 'Refreshing…'; lv.st.textContent = '';
      try { await refreshLevelData(); lv.st.textContent = `Done at ${new Date().toLocaleTimeString()}.`; } catch (err) { lv.st.textContent = `Couldn’t refresh (${errMsg(err)}).`; }
      lv.btn.disabled = false; lv.btn.textContent = 'Refresh';
    });
    const sl = row('Selected level’s data', 'Asks again for everything kept about the selected level: its details, creators, history, packs, records and game server details. Every other level keeps what is saved, so they still open at once.');
    sl.btn.textContent = 'Reload';
    sl.btn.addEventListener('click', async () => {
      const levels = selectedLevelsNow();
      if (!levels.length) { sl.st.textContent = 'Select a level first.'; return; }
      sl.btn.disabled = true; sl.btn.textContent = 'Reloading…'; sl.st.textContent = '';
      try { await reloadLevelsData(levels); sl.st.textContent = `Done at ${new Date().toLocaleTimeString()}${levels.length > 1 ? ` for ${levels.length} levels` : ''}.`; } catch (err) { sl.st.textContent = `Couldn’t reload (${errMsg(err)}).`; }
      sl.btn.disabled = false; sl.btn.textContent = 'Reload';
    });
    const pc = row('Level pictures', 'Loads AREDL’s level pictures again, including levels that had none last time. The app keeps a picture after loading it once, so this is only needed when AREDL has added or changed pictures.');
    pc.btn.addEventListener('click', () => { refreshAredlPictures(); pc.st.textContent = `Done at ${new Date().toLocaleTimeString()}.`; });
    const sg = row('Song info', 'Looks up the selected level’s song again, then finds names for songs that are still unknown (about one a second; the game server is asked first and Newgrounds only if it has no answer). Level info is left alone.');
    const stopBtn = el('button', 'btn btn-ghost small-btn', 'Stop'); stopBtn.hidden = true; sg.btn.parentNode.appendChild(stopBtn);
    stopBtn.addEventListener('click', () => { stopBtn.disabled = true; stopBtn.textContent = 'Stopping…'; window.aredl.songBulkStop(); });
    const onProg = (p) => {
      if (!m.overlay.isConnected) return;
      if (p.running) { sg.btn.hidden = true; stopBtn.hidden = false; stopBtn.disabled = !!p.stop; stopBtn.textContent = p.stop ? 'Stopping…' : 'Stop'; sg.st.textContent = p.stop ? 'Stopping…' : `Looking up song names… ${p.done} of ${p.total}, ${fx.songEta ? fx.songEta(p) : ''}.`; }
      else { sg.btn.hidden = false; sg.btn.disabled = false; sg.btn.textContent = 'Refresh'; stopBtn.hidden = true; sg.st.textContent = `Done at ${new Date().toLocaleTimeString()}.`; }
    };
    window.aredl.onSongBulkProgress(onProg);
    sg.btn.addEventListener('click', async () => {
      sg.btn.disabled = true; sg.btn.textContent = 'Refreshing…'; sg.st.textContent = 'Looking up the selected song…';
      refreshEpoch++; // song menus ask again
      try {
        await bothLevels();
        const sel = state.multi.size >= 2 ? [...state.multi].map(id => state.levels.find(l => String(l.id) === String(id))) : [state.levels.find(l => String(l.id) === String(state.selectedId))];
        for (const l of sel.filter(x => x && x.song > 0)) { const r = await window.aredl.getSongInfo(l.song, { force: true }); if (r && r.ok) rememberSong(l.song, r); }
        await refreshSongCache(); rerenderSongViews();
        const res = await window.aredl.songBulkStart(distinctSongIds());
        if (!res.ok) sg.st.textContent = res.error || 'Couldn’t start.';
        else if (!res.total) sg.st.textContent = `Done at ${new Date().toLocaleTimeString()}. Every song name is already known.`;
      } catch (err) { sg.st.textContent = `Couldn’t refresh (${errMsg(err)}).`; }
      if (!sg.btn.hidden) { sg.btn.disabled = false; sg.btn.textContent = 'Refresh'; }
    });
  };

  // ==========================================================================
  // Start-up
  // ==========================================================================
  const asArray = (v) => (Array.isArray(v) ? v : []);
  async function init() {
    try { fx.filters = asArray(await window.aredl.getStore('saved-filters')).filter(f => f && typeof f.id === 'string' && typeof f.name === 'string'); } catch { fx.filters = []; }
    try { fx.lists = asArray(await window.aredl.getStore('custom-lists')).filter(l => l && typeof l.id === 'string' && typeof l.name === 'string').map(l => ({ ...l, items: asArray(l.items) })); } catch { fx.lists = []; }
    $('#pickBtn').addEventListener('click', () => fx.openPicker());
    const rb = $('#refreshBtn'); if (rb) { rb.addEventListener('click', (e) => { e.stopImmediatePropagation(); fx.openRefreshPopup(); }, true); }
    $('#savedFiltersBtn').addEventListener('click', () => fx.openFiltersMenu());
    $('#plStatsBtn').addEventListener('click', () => fx.showStats());
    $('#plWhatIfBtn').addEventListener('click', () => fx.openWhatIf());
    $('#lbWhatIfBtn').addEventListener('click', () => fx.openWhatIf(lbState.board === 'players' ? { mode: tabModes.leaderboard, order: lbState.order, country: lbState.country } : { mode: tabModes.leaderboard })); // (the sorting and country the leaderboard shows)
    wireEdelInputs(); wireExtraInputs(); wireSongSettings(); wireGdFolder(); wireLevelData(); wireSync(); wirePaletteKey(); wireGlobalKey();
    await refreshSongCache(); rerenderSongViews();
    fx.renderListBar();
  }
  init();
})();

// ---------------------------------------------------------------------------
// Idle screen: after a set time without use, random level thumbnails (YouTube's) fade in full screen, one after another, drifting slowly.
// It is a layer over the app and changes nothing under it, so any movement, click, scroll or key press removes it at once and the app
// is exactly as it was (a click or key that ends it is not also passed on to the app).
// ---------------------------------------------------------------------------
(() => {
  const SHOW_MS = 10000;        // how long each picture stays before the next one fades in
  const el = document.createElement('div');
  el.className = 'idle-saver'; el.hidden = true;
  el.innerHTML = '<div class="idle-layer"></div><div class="idle-layer"></div><div class="idle-cap"></div><div class="idle-cap"></div>';
  document.body.appendChild(el);
  const layers = [...el.querySelectorAll('.idle-layer')], caps = [...el.querySelectorAll('.idle-cap')], levelOf = [null, null];
  const offer = document.createElement('div'); // what comes up after the idle screen: view the level that was on screen
  offer.className = 'idle-offer'; offer.hidden = true;
  document.body.appendChild(offer);
  let offerTimer = 0;
  const shown = [];            // the levels that were put on screen, newest first (at most 10, each once)
  // a list in the same style as a pack's window: one row per level, with AREDL's picture behind it; clicking a row goes to that level
  function openLastShown() {
    const rows = shown.map(l => {
      const rank = l.position != null ? `#${l.position}` : (l.status || 'Legacy');
      return `<div class="completed-banner pack-level" data-jump="${escapeHtml(l.level_id)}" data-pack-level="${escapeHtml(l.level_id)}">
        <span class="c-rank">${escapeHtml(rank)}</span>
        <div class="c-main"><div class="c-name">${escapeHtml(l.name)}</div><div class="c-meta">${formatPoints(l.points)} points</div></div>
      </div>`;
    }).join('');
    const m = fx.openModal({ title: 'Last 10 shown', wide: true });
    m.body.innerHTML = `<div class="pack-view-top"><span class="pack-view-stat"><strong>${shown.length}</strong> ${shown.length === 1 ? 'level' : 'levels'}, newest first</span></div>
      <div class="pack-level-list">${rows || '<div class="dim">Nothing has been shown yet.</div>'}</div>`;
    if (typeof attachLevelPictures === 'function') attachLevelPictures(m.body);
    m.body.addEventListener('click', (e) => { if (e.target.closest('[data-jump]')) m.close(); }); // the page navigates (its own handler); the window closes
  }
  const hideOffer = () => { clearTimeout(offerTimer); offer.hidden = true; };
  function showOffer(level) {
    if (!level) return;
    offer.textContent = '';
    const msg = document.createElement('span'), name = document.createElement('b'), btn = document.createElement('button');
    name.textContent = level.name || 'this level';
    msg.append('View ', name, ' in the list?');
    btn.className = 'btn'; btn.textContent = 'View';
    btn.title = 'Ctrl+click adds it to multi-select instead';
    btn.addEventListener('click', (ev) => { hideOffer(); if (ev.ctrlKey || ev.metaKey) addToLevelRange(level.level_id); else jumpToLevel(level.level_id, modeOfLevel(level)); });
    const lastBtn = document.createElement('button');
    lastBtn.className = 'btn btn-ghost'; lastBtn.textContent = 'View last 10';
    lastBtn.title = 'The levels that were on screen, newest first';
    lastBtn.addEventListener('click', () => { hideOffer(); openLastShown(); });
    offer.append(msg, btn, lastBtn);
    offer.hidden = false;
    clearTimeout(offerTimer);
    offerTimer = setTimeout(() => { if (!offer.matches(':hover')) hideOffer(); }, 9000);
  }
  // it stays for a while; while the mouse is over it, it stays until it is clicked or the mouse leaves it (clicking elsewhere does nothing to it)
  offer.addEventListener('mouseenter', () => clearTimeout(offerTimer));
  offer.addEventListener('mouseleave', () => { clearTimeout(offerTimer); offerTimer = setTimeout(hideOffer, 2500); });
  let lastActive = Date.now(), running = false, starting = false, swallowUntil = 0, runId = 0, lastX = null, lastY = null, front = 0;
  const recent = [];            // the last few levels shown, so the same one doesn't come back at once

  const enabled = () => appSettings.idleOn !== false;
  const idleMs = () => Math.max(30, Number(appSettings.idleSecs) || 120) * 1000;
  const videoPlaying = () => { try { return !!(floatCtx || [...docks].some(d => d.isPlaying())); } catch { return false; } };

  function stop() {
    if (!running) return;
    const seen = levelOf[front];
    running = false; runId++;
    clearTimeout(cursorTimer); el.classList.remove('hide-cursor');
    el.classList.remove('on'); el.hidden = true; // straight away, no fade out
    layers.forEach(l => { l.classList.remove('show'); l.style.backgroundImage = ''; });
    caps.forEach(c => c.classList.remove('show'));
    window.aredl.idleFullscreen(false).catch(() => {}); // the window goes back to how it was
    if (!document.hidden) showOffer(seen);
  }
  const activity = (e) => {
    if (Date.now() < graceUntil) return;
    const press = !!e && ['mousedown', 'pointerdown', 'keydown', 'touchstart'].includes(e.type);
    if (running && !press) {
      if (e && (e.type === 'wheel' || e.type === 'touchmove')) e.preventDefault();
      if (e && e.type === 'mousemove') { // the mouse stays visible, and goes away after 3 seconds without moving
        const moved = lastX == null || Math.abs(e.clientX - lastX) + Math.abs(e.clientY - lastY) >= 1;
        lastX = e.clientX; lastY = e.clientY; pointerIn = true;
        if (moved) wakeCursor();
      }
      return;
    } // only pressing a button ends it: moving or scrolling doesn't
    if (e && e.type === 'mousemove') { // a mouse that merely sits still can still report a move after the page changes: only real movement counts
      const moved = lastX == null || Math.abs(e.clientX - lastX) + Math.abs(e.clientY - lastY) >= 3;
      lastX = e.clientX; lastY = e.clientY;
      if (!moved) return;
    }
    if (!running && e && Date.now() < swallowUntil && ['mousedown', 'touchstart', 'mouseup', 'click', 'keyup', 'pointerup'].includes(e.type)) { e.stopPropagation(); e.preventDefault(); return; } // the rest of the press that ended it
    const was = running;
    lastActive = Date.now();
    if (was) { stop(); if (press) { swallowUntil = Date.now() + 600; e.stopPropagation(); e.preventDefault(); } }
  };
  ['mousemove', 'mousedown', 'pointerdown', 'mouseup', 'click', 'wheel', 'keydown', 'keyup', 'touchstart', 'touchmove', 'contextmenu'].forEach(t => window.addEventListener(t, activity, { capture: true, passive: false }));
  window.addEventListener('focus', () => { lastActive = Date.now(); });
  document.addEventListener('visibilitychange', () => { lastActive = Date.now(); if (document.hidden) stop(); });

  async function pickPicture() { // a random level's YouTube thumbnail: { src, level }
    const pool = (state.levels || []).filter(l => l && l.level_id != null && l.status !== 'Removed');
    for (let tries = 0; tries < 14 && pool.length; tries++) {
      const l = pool[Math.floor(Math.random() * pool.length)];
      if (recent.includes(l.level_id)) continue;
      let vid = levelVidCache.get(String(l.level_id)) || null;
      if (!vid) { try { vid = vidOfDetail(await fetchDetailCached(l.level_id, modeOfLevel(l))); } catch { vid = null; } }
      if (!vid) continue;
      for (const q of ['maxresdefault', 'hqdefault']) {
        const src = `https://img.youtube.com/vi/${vid}/${q}.jpg`;
        const ok = await new Promise(res => { const i = new Image(); i.onload = () => res(i.naturalWidth > 200); i.onerror = () => res(false); i.src = src; });
        if (ok) { recent.push(l.level_id); if (recent.length > 12) recent.shift(); return { src, level: l }; }
      }
    }
    return null;
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  function caption(i, level) {
    levelOf[i] = level;
    const at = shown.findIndex(x => String(x.level_id) === String(level.level_id));
    if (at !== -1) shown.splice(at, 1);
    shown.unshift(level); if (shown.length > 10) shown.pop();
    caps[i].textContent = level.name || '';
    if (level.position != null) { const p = document.createElement('small'); p.textContent = `#${level.position}`; caps[i].append(p); }
  }
  function show(layer, src) {
    const zoomIn = Math.random() < 0.65, s0 = zoomIn ? rnd(1.02, 1.06) : rnd(1.12, 1.18), s1 = zoomIn ? rnd(1.12, 1.18) : rnd(1.02, 1.06);
    const dir = () => (Math.random() < 0.5 ? -1 : 1) * rnd(1.5, 4);
    layer.style.cssText = `background-image:url(${src});--s0:${s0};--s1:${s1};--x0:${dir()}%;--y0:${dir() / 2}%;--x1:${dir()}%;--y1:${dir() / 2}%;`;
    layer.classList.remove('show'); void layer.offsetWidth; layer.classList.add('show'); // (restarts its drift)
  }
  let graceUntil = 0, cursorTimer = 0, pointerIn = true;
  const wakeCursor = () => { // visible now; hidden after 3 seconds without moving (only while the mouse is over the app)
    el.classList.remove('hide-cursor');
    clearTimeout(cursorTimer);
    cursorTimer = setTimeout(() => { if (running && pointerIn) el.classList.add('hide-cursor'); }, 3000);
  };
  document.documentElement.addEventListener('mouseleave', () => { pointerIn = false; clearTimeout(cursorTimer); el.classList.remove('hide-cursor'); });
  document.documentElement.addEventListener('mouseenter', () => { pointerIn = true; if (running) wakeCursor(); });
  async function start(preview) {
    const id = ++runId;
    starting = true;
    const first = await pickPicture();
    starting = false;
    if (id !== runId) return;
    if (!first) { lastActive = Date.now() - idleMs() + 15000; if (preview) showToast('No level picture could be found right now.'); return; } // nothing to show yet: try again a bit later
    if (!preview && Date.now() - lastActive < idleMs()) return;
    if (preview) graceUntil = Date.now() + 1500; // used again while the first picture was being found
    running = true; el.hidden = false; void el.offsetWidth; el.classList.add('on');
    window.aredl.idleFullscreen(true).then((ok) => { if (ok === false) stop(); }).catch(() => {}); // the whole screen, title bar included (not when the app is not in front: then it stops again)
    wakeCursor();
    front = 0; show(layers[0], first.src); caption(0, first.level); caps[0].classList.add('show');
    let next = pickPicture();
    while (id === runId) {
      await new Promise(r => setTimeout(r, SHOW_MS));
      if (id !== runId) return;
      const pic = await next;
      if (id !== runId) return;
      if (pic) {
        const back = 1 - front;
        show(layers[back], pic.src);
        caption(back, pic.level); caps[back].classList.add('show'); caps[front].classList.remove('show');
        layers[front].classList.remove('show');
        front = back;
      }
      next = pickPicture(); // the one after is found and loaded while this one is on screen
    }
  }
  setInterval(() => {
    if (running || starting || !enabled() || document.hidden || !document.hasFocus()) return; // only while the app is the one in use: it takes the whole screen
    if (Date.now() - lastActive < idleMs() || videoPlaying()) return;
    start();
  }, 1000);

  window.addEventListener('blur', () => { if (running) stop(); }); // the person went to another app: the screen is theirs again
  fx.stopIdle = () => { lastActive = Date.now(); stop(); };
  const pv = document.getElementById('idlePreviewBtn');
  if (pv) pv.addEventListener('click', () => { if (!running && !starting) start(true); });
  const on = document.getElementById('idleOnToggle'), secs = document.getElementById('idleSecsSelect');
  if (on) on.addEventListener('change', () => { setSetting('idleOn', on.checked); setSelectDisabled(secs, !on.checked); lastActive = Date.now(); });
  if (secs) secs.addEventListener('change', () => { setSetting('idleSecs', Math.max(30, Number(secs.value) || 120)); lastActive = Date.now(); });
})();
