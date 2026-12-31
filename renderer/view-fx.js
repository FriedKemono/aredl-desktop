// Items come in one by one on every tab switch, and new content does the same on a view switch
// (sub-tabs, filters, pages, packs, profiles). Level changes in the Demon List are panel-fx.js's job.
// Off with Reduce motion, Lite mode, the system setting and while the tour is open.
(() => {
  const SWITCHERS = '.fx-listchip,#plListBtn,#plStatsBtn,#plNotesBtn,[data-ptab],.records-pager button,[data-pack-id],[data-lookup-publisher],[data-country],.filter-pill,.fav-chip,' +
    '.pl-seg button,.lb-pager button,.mode-bar button,.mode-select button,.dd-menu > *,#myProfileBtn,button[class*="back"]';
  // Always one item each. #detailInner stays whole, so it never competes with the level transitions inside it.
  const WHOLE = '#detailInner,.list-row,.lb-row,.country-row,.completed-banner,.pack-banner,.pack-card,.settings-card,' +
    '.record-row,.fav-card,.follow-card,.submission-card,.notif-item,.pl-row,.video-slot,.dd-item,.ctx-item';
  const LEAF = /^(BUTTON|INPUT|TEXTAREA|SELECT|A|H1|H2|H3|H4|P|LABEL|TABLE|IMG|svg|CANVAS)$/;
  const STEP = 24, DURATION = 240, MAX_STEPS = 18;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const running = new Map(); // element -> its animation
  // started: what an item shows -> when it began, so a redraw carries on instead of starting over.
  const page = { started: new Map(), next: 0 };
  const POPUPS = '.fx-overlay,.fx-pop,.ctx-menu,.dd-menu,.sel-pop,.cal-pop,.suffix-pop,.vol-pop';
  let until = 0, tabSwitch = false;

  const off = () => reduced.matches || document.body.classList.contains('no-motion') || document.body.classList.contains('lite') ||
    document.getElementById('tour')?.hidden === false;
  const begin = (isTab) => { tabSwitch = isTab; page.started.clear(); page.next = 0; until = performance.now() + (isTab ? 10000 : 1500); }; // (records can take a while to load)
  const stop = () => { until = 0; };

  // A card or row is one item; a plain wrapper is stepped into.
  function collect(el, out, depth = 0) {
    if (!(el instanceof Element) || out.length >= 60) return;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || s.position === 'fixed') return;
    let whole = el.matches(WHOLE) || LEAF.test(el.tagName);
    if (!whole && !el.querySelector(WHOLE)) {
      whole = depth >= 6 || !el.children.length || s.backgroundColor !== 'rgba(0, 0, 0, 0)' || parseFloat(s.borderTopWidth) > 0 ||
        [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    }
    if (!whole && s.display !== 'inline') { [...el.children].forEach(c => collect(c, out, depth + 1)); return; }
    const r = el.getBoundingClientRect();
    if (r.width && r.height && r.top < innerHeight && r.bottom > 0) out.push(el);
  }

  function play(items, scope = page, step = STEP) {
    const now = performance.now();
    // Pack cards come in as a diagonal wave: down the first column, each row following on to the side, sliding in from the right.
    const cards = items.filter(el => el.matches('.pack-card')).map(el => ({ el, r: el.getBoundingClientRect() }));
    const places = (side) => [...new Set(cards.map(c => Math.round(c.r[side])))].sort((a, b) => a - b);
    const rows = places('top'), cols = places('left');
    const wave = new Map(cards.map(c => { const col = cols.indexOf(Math.round(c.r.left)); return [c.el, { col, delay: rows.indexOf(Math.round(c.r.top)) * 45 + col * 70 }]; }));
    items.forEach(el => {
      // a redrawn list row is the same row even when its classes have changed
      const key = el.dataset.levelId ? `row:${el.dataset.levelId}` : `${el.tagName}|${el.id}|${el.className}|${el.textContent.slice(0, 120)}`;
      let at = scope.started.get(key);
      const card = wave.get(el);
      if (at === undefined && card) { at = now + card.delay; scope.started.set(key, at); }
      if (at === undefined) {
        at = Math.min(Math.max(now, scope.next), now + (step === STEP ? MAX_STEPS : 40) * step);
        scope.next = at + step;
        scope.started.set(key, at);
      }
      if (now - at >= DURATION) return;
      // A video stays where it is (its player is placed over it), so it only fades.
      const still = !window.viewFx.holding && (el.matches('.video-slot') || el.querySelector('.video-slot'));
      const a = el.animate(
        [{ opacity: 0, ...(still ? {} : { translate: card && card.col ? '18px 0' : '0 9px' }) }, { opacity: 1, ...(still ? {} : { translate: '0 0' }) }],
        { duration: DURATION, delay: at - now, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
      running.set(el, a);
      a.onfinish = a.oncancel = () => { if (running.get(el) === a) running.delete(el); };
    });
  }

  const moving = (el) => { for (; el; el = el.parentElement) if (running.has(el)) return true; return false; };

  const observer = new MutationObserver(records => {
    if (performance.now() > until || off()) return;
    const added = new Set();
    for (const r of records) {
      if (r.type === 'attributes') { if (!r.target.hidden && r.oldValue !== null) added.add(r.target); }
      else r.addedNodes.forEach(n => { if (n instanceof Element) added.add(n); });
    }
    const items = [];
    added.forEach(n => {
      if (!n.isConnected || !n.closest('.tab.active') || moving(n) || n.closest('#detailInner')) return;
      if (!tabSwitch && n.closest('#tab-list') && !n.closest('#recordsList')) return;
      for (let p = n.parentElement; p; p = p.parentElement) if (added.has(p)) return;
      collect(n, items);
    });
    play(items);
  });
  document.querySelectorAll('section.tab').forEach(tab =>
    observer.observe(tab, { childList: true, subtree: true, attributeFilter: ['hidden'], attributeOldValue: true }));

  // Records arrive after their level does: rows that fill an empty or loading list come in one by one, however long it took.
  const records = document.getElementById('recordsList');
  if (records) {
    let had = !!records.querySelector('.record-row');
    new MutationObserver(() => {
      const items = [...records.querySelectorAll('.record-row')];
      const fresh = !had && items.length;
      had = !!items.length;
      if (!fresh || off() || moving(items[0])) return;
      play(items.filter(el => { const r = el.getBoundingClientRect(); return r.height && r.top < innerHeight; }), { started: new Map(), next: 0 });
    }).observe(records, { childList: true });
  }

  addEventListener('click', e => { if (e.target.closest?.(SWITCHERS)) begin(false); else stop(); }, true);
  addEventListener('keydown', e => { if (e.key === 'Enter') begin(false); else if (e.key.startsWith('Arrow')) stop(); }, true);
  // Scrolling and typing redraw lists too; those redraws do not animate.
  ['wheel', 'touchstart', 'input'].forEach(t => addEventListener(t, stop, { capture: true, passive: true }));

  // Sub-views that are swapped by showing and hiding rather than redrawing.
  addEventListener('click', e => {
    const b = e.target.closest?.('#plListBtn,#plStatsBtn,#plNotesBtn,#settingsJump .fx-listchip,.fx-stat-tabs .fx-listchip');
    if (!b) return;
    const inSettings = !!b.closest('#settingsJump'), inStats = !!b.closest('.fx-stat-tabs');
    requestAnimationFrame(() => {
      if (off()) return;
      const bar = inStats ? document.querySelector('.fx-stat-tabs') : null;
      const parts = inStats ? [] : [...document.querySelectorAll(inSettings ? '#tab-settings > :not(.tab-header)' : '#tab-personal > :not(.tab-header)')];
      for (let n = bar?.nextElementSibling; n; n = n.nextElementSibling) parts.push(n);
      const items = [];
      parts.forEach(p => { if (!p.contains(b) && !moving(p)) collect(p, items); });
      play(items);
    });
  }, true);

  // Menus and popups: their rows come in one by one, including rows that are loaded after they open.
  function popup(root) {
    const scope = { started: new Map(), next: 0 };
    const run = (nodes) => {
      if (off() || !root.isConnected) return;
      const items = [];
      nodes.forEach(n => { if (n.isConnected && !moving(n)) collect(n, items); });
      play(items, scope);
    };
    const box = root.querySelector('.fx-modal,.fx-pop-card') || root;
    requestAnimationFrame(() => run([...box.children]));
    new MutationObserver(records => run(records.flatMap(r => [...r.addedNodes].filter(n => n instanceof Element))))
      .observe(box, { childList: true, subtree: true });
  }
  new MutationObserver(records => records.forEach(r => r.addedNodes.forEach(n => { if (n instanceof Element && n.matches(POPUPS)) popup(n); })))
    .observe(document.body, { childList: true });

  // While the window is being resized nothing animates, and docked videos wait (app.js) until it has its new size.
  let settled = 0;
  addEventListener('resize', () => {
    stop();
    window.viewFx.resizing = true;
    clearTimeout(settled);
    settled = setTimeout(() => { window.viewFx.resizing = false; }, 180);
  });

  window.viewFx = {
    resizing: false,
    holding: false, // true while the Demon List slides in; its video is placed once it has arrived
    tab(name) {
      [...running.values()].forEach(a => a.cancel());
      running.clear();
      stop();
      this.holding = false;
      if (off()) return;
      begin(true);
      if (name === 'list') { this.demonList(); return; }
      const items = [];
      [...document.getElementById(`tab-${name}`)?.children || []].forEach(c => collect(c, items));
      play(items);
    },
    // Top, list, level and records all start at once; rows then follow one another inside their own column.
    demonList() {
      this.holding = true;
      const part = (selector) => document.querySelector(`#tab-list ${selector}`);
      [['.tab-header'], ['.list-side', 16], ['#recordsCol']].forEach(([selector, step]) => {
        const items = [], el = part(selector);
        if (el) collect(el, items);
        page.next = 0;
        play(items, page, step);
      });
      // The level panel moves as one, so it never competes with the level transitions inside it.
      const detail = part('.detail-col');
      if (detail?.offsetParent) { page.next = 0; play([detail]); }
      const release = () => { this.holding = false; };
      const moving = running.get(detail);
      if (moving) moving.finished.then(release, release); else release();
    },
  };
})();
