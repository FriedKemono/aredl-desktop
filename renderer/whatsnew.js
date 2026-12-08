// ---------------------------------------------------------------------------
// "What's new": the changelog window.
// Opens by itself once after an update (showing everything since the version you had), and the full
// history is always available from Settings > About > View changelog. The entries live in releases.js.
// ---------------------------------------------------------------------------
(() => {
  const TYPE_LABEL = { new: 'New', improved: 'Improved', fixed: 'Fixed' };
  const byId = (id) => document.getElementById(id);

  // 1.0.10 > 1.0.9
  const compare = (a, b) => {
    const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; }
    return 0;
  };

  // an item can point at something in the app (4th value in releases.js; the places are SPOTLIGHTS in tour.js)
  const hasSpot = (id) => typeof id === 'string' && typeof window.hasHighlight === 'function' && window.hasHighlight(id);
  const spotsOf = (releases) => [...new Set(releases.flatMap(r => r.items.map(i => i[3])).filter(hasSpot))];
  let offered = []; // the highlights the open window offers as a whole

  function releaseHtml(r) {
    const items = r.items.map(([type, text, title, spot]) =>
      `<li><span class="wn-tag wn-${escapeHtml(type)}">${escapeHtml(TYPE_LABEL[type] || type)}</span><span>${title ? `<strong class="wn-title">${escapeHtml(title)}</strong> ` : ''}${escapeHtml(text)}${hasSpot(spot) ? ` <button type="button" class="btn btn-ghost small-btn wn-show" data-spot="${escapeHtml(spot)}">Show me</button>` : ''}</span></li>`).join('');
    return `<section class="wn-release"><h4>Version ${escapeHtml(r.version)}${/^\d{2}-\d{2}-\d{4}$/.test(r.date || '') ? ` <small class="wn-date">${escapeHtml(r.date)}</small>` : ''}${r.title ? ` <small>${escapeHtml(r.title)}</small>` : ''}</h4><ul class="wn-list">${items}</ul></section>`;
  }

  function setOpen(open) {
    const m = byId('whatsNew');
    if (open) { m.hidden = false; requestAnimationFrame(() => m.classList.add('open')); }
    else { m.classList.remove('open'); setTimeout(() => { if (!m.classList.contains('open')) m.hidden = true; }, 180); }
  }
  let shown = null; // what the window holds now, so that it can come back after a "Show me"
  function show(releases, title, { offer = false, scroll = 0 } = {}) {
    shown = { releases, title, offer };
    offered = offer ? spotsOf(releases) : [];
    byId('whatsNewShow').hidden = !offered.length;
    byId('whatsNewTitle').textContent = title;
    byId('whatsNewBody').innerHTML = releases.map(releaseHtml).join('');
    byId('whatsNewBody').scrollTop = scroll;
    setOpen(true);
    byId('whatsNewOk').focus();
  }

  byId('whatsNewClose').addEventListener('click', () => setOpen(false));
  byId('whatsNewOk').addEventListener('click', () => setOpen(false));
  byId('whatsNew').addEventListener('mousedown', (e) => { if (e.target === byId('whatsNew')) setOpen(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !byId('whatsNew').hidden) setOpen(false); });
  byId('whatsNewBtn').addEventListener('click', () => show(APP_RELEASES, 'Changelog'));
  // "Show me": close the window, then point at the new thing with the tour's card
  // When the pointing is over (the card is closed, or it was the last one), the window opens again, where it was.
  const highlight = (ids) => {
    const back = shown, scroll = byId('whatsNewBody').scrollTop;
    const reopen = () => { if (back) show(back.releases, back.title, { offer: back.offer, scroll }); };
    setOpen(false);
    setTimeout(() => { if (!(window.startHighlights && window.startHighlights(ids, reopen))) reopen(); }, 260);
  };
  byId('whatsNewBody').addEventListener('click', (e) => { const b = e.target.closest('.wn-show'); if (b) highlight([b.dataset.spot]); });
  byId('whatsNewShow').addEventListener('click', () => highlight(offered));

  // After an update: show what's new since the version you last saw.
  async function maybeShowWhatsNew() {
    let current;
    try { current = await window.aredl.getAppVersion(); } catch { return; }
    const last = appSettings.lastSeenVersion;
    if (last === current) return;
    setSetting('lastSeenVersion', current);
    // A brand-new install gets the tour, not a list of changes it never had.
    if (!last && !appSettings.tourSeen) return;
    const releases = last
      ? APP_RELEASES.filter(r => compare(r.version, last) > 0 && compare(r.version, current) <= 0)
      : APP_RELEASES.filter(r => r.version === current); // updating from a version that didn't track this: just this one
    if (!releases.length) return;
    // don't talk over the tour; give the screen a moment to settle first
    setTimeout(() => {
      const tour = byId('tour');
      if (tour && !tour.hidden) return;
      show(releases, `What’s new in ${current}`, { offer: true });
    }, 1500);
  }

  if (window.appBooted) maybeShowWhatsNew();
  else window.addEventListener('aredl:ready', maybeShowWhatsNew, { once: true });
})();
