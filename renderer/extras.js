// Desktop notifications (their settings and what a click on one does) and the update notice.
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);

  // ---- Settings › Desktop notifications ----
  const LEVEL_CHECK_MINS = [15, 30, 60, 120];
  function wireNotifySettings() {
    const f = $('#notifyFollowed'), n = $('#notifyNewLevels'), m = $('#newLevelsMins'), line = $('#newLevelsMinsLine'), test = $('#notifyTest');
    if (!f || !n || !m) return;
    const show = () => {
      f.checked = appSettings.notifyFollowed === true;
      n.checked = appSettings.notifyNewLevels === true;
      m.value = String(LEVEL_CHECK_MINS.includes(appSettings.newLevelsMins) ? appSettings.newLevelsMins : 30);
      line.classList.toggle('is-off', !n.checked);
    };
    // media keys (Settings › Videos)
    const media = $('#mediaKeys');
    const showMedia = () => { if (media) media.checked = appSettings.mediaKeys !== false; };
    if (media) media.addEventListener('change', () => { setSetting('mediaKeys', media.checked).then(() => { mediaWanted = null; updateVideoBar(); }); }); // (the keys are registered, or let go, at once)
    window.refreshExtrasUi = () => { show(); showMedia(); }; // settings changed by the tray menu
    f.addEventListener('change', () => setSetting('notifyFollowed', f.checked));
    n.addEventListener('change', () => { setSetting('notifyNewLevels', n.checked); show(); });
    m.addEventListener('change', () => setSetting('newLevelsMins', Number(m.value)));
    test.addEventListener('click', async () => {
      let ok = false;
      try { ok = await window.aredl.desktopNotify({ title: 'AREDL Desktop', body: 'Desktop notifications are working.', force: true }); } catch { ok = false; }
      if (!ok) showToast('This system does not show desktop notifications');
    });
    show(); showMedia();
  }

  // ---- Settings › Display problems ----
  function wireDisplaySettings() {
    const hw = $('#hwAccel'), log = $('#openEventLog');
    if (!hw) return;
    hw.checked = appSettings.hardwareAcceleration !== false;
    hw.addEventListener('change', async () => {
      const want = hw.checked;
      const ok = await window.fx.confirm({ title: 'Restart AREDL Desktop?', body: `Hardware acceleration will be turned ${want ? 'on' : 'off'}. This only applies after a restart.`, confirmLabel: 'Restart now' });
      if (!ok) { hw.checked = !want; return; }
      await Promise.resolve(setSetting('hardwareAcceleration', want));
      setTimeout(() => window.aredl.relaunch().catch(() => {}), 300); // (the setting is written first: the app reads it when it starts)
    });
    log.addEventListener('click', () => window.aredl.showEventLog().then((shown) => { if (!shown) showToast('There is no event log yet'); }).catch(() => {}));
  }

  // A click on a desktop notification brings the app forward (main.js) and says where to go.
  if (window.aredl && window.aredl.onNotifyOpen) {
    window.aredl.onNotifyOpen(async (p) => {
      if (!p) return;
      if (p.refresh && typeof loadLevels === 'function') { try { await loadLevels(); } catch { /* the list shows what it had */ } } // new levels: the list is read again so they are there
      if (p.levelId != null && typeof jumpToLevel === 'function') jumpToLevel(p.levelId, p.mode || 'classic'); // about one level: it opens
      else if (p.tab) showTab(p.tab);
    });
  }
  // a setting changed in the main process (the tray menu's switches)
  if (window.aredl && window.aredl.onSettingsPatched) {
    window.aredl.onSettingsPatched((patch) => { Object.assign(appSettings, patch || {}); if (window.refreshExtrasUi) window.refreshExtrasUi(); });
  }

  // ---- Update notice: what the downloaded update contains, before it is installed ----
  let shownVersion = null;
  function showUpdateNotice(u) {
    if (!u || !u.version || shownVersion === u.version) return;
    if (document.querySelector('.fx-overlay')) { setTimeout(() => showUpdateNotice(u), 8000); return; } // not over another window
    shownVersion = u.version;
    const notes = Pure.parseReleaseNotes(u.notes);
    const m = window.fx.openModal({ title: 'Update ready', onClose: () => { shownVersion = null; } });
    const sub = document.createElement('p'); sub.className = 'upd-sub';
    sub.textContent = `AREDL Desktop ${u.version} has been downloaded and is ready to install.`;
    m.body.appendChild(sub);
    if (notes.heading) { const h = document.createElement('div'); h.className = 'upd-heading'; h.textContent = notes.heading; m.body.appendChild(h); }
    if (notes.items.length) {
      const ul = document.createElement('ul'); ul.className = 'upd-list';
      notes.items.forEach((it) => {
        const li = document.createElement('li'); li.className = 'upd-item';
        if (it.title) {
          const b = document.createElement('b'); b.textContent = it.title; li.appendChild(b);
          if (it.kind) { const k = document.createElement('span'); k.className = 'upd-kind'; k.textContent = it.kind; li.appendChild(k); }
          li.appendChild(document.createElement('br'));
        }
        li.appendChild(document.createTextNode(it.text));
        ul.appendChild(li);
      });
      m.body.appendChild(ul);
    } else if (notes.plain) {
      const p = document.createElement('p'); p.className = 'upd-sub'; p.textContent = notes.plain; m.body.appendChild(p);
    }
    const actions = document.createElement('div'); actions.className = 'upd-actions';
    const later = document.createElement('button'); later.type = 'button'; later.className = 'btn btn-ghost small-btn'; later.textContent = 'Later';
    const go = document.createElement('button'); go.type = 'button'; go.className = 'btn small-btn'; go.textContent = 'Restart now';
    later.addEventListener('click', () => m.close());
    go.addEventListener('click', () => { go.disabled = true; go.textContent = 'Restarting…'; window.aredl.installUpdate().catch(() => {}); });
    actions.append(go, later);
    m.body.appendChild(actions);
    const foot = document.createElement('p'); foot.className = 'upd-foot';
    foot.textContent = 'If you choose Later, it installs the next time you quit the app.';
    m.body.appendChild(foot);
    go.focus();
  }
  if (window.aredl && window.aredl.onUpdateReady) window.aredl.onUpdateReady(showUpdateNotice);

  // starts once app.js has loaded the settings (it sets window.appBooted); this file is loaded after it, so it may already be true
  function initExtras() {
    wireNotifySettings();
    wireDisplaySettings();
    if (window.aredl && window.aredl.getPendingUpdate) window.aredl.getPendingUpdate().then(showUpdateNotice).catch(() => {}); // an update that finished downloading before the window was ready
  }
  if (window.appBooted) initExtras();
  else { const t = setInterval(() => { if (window.appBooted) { clearInterval(t); initExtras(); } }, 100); }
})();
