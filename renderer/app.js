async function attachSubmissionBg(item, i) {
  const levelId = subLevelId(item);
  if (!levelId) return;
  try {
    const css = await bannerPicCss(levelId, async () => {
      let detail = detailCache.get(levelId);
      if (!detail) {
        detail = await window.aredl.getLevelDetail(levelId, subMode(item));
        detailCache.set(levelId, detail);
      }
      return vidOfDetail(detail);
    }, 'cards', 'aredl'); // submissions start from AREDL's picture (YouTube's when AREDL has none)
    if (!css || submissionsSorted[i] !== item) return;
    const card = document.getElementById(`sub-${i}`);
    if (card) {
      card.classList.add('has-bg');
      card.style.setProperty('--bg-thumb', css);
    }
  } catch {
    // no original video available - leave the card with its plain background
  }
}

// If anything throws during top-level script execution, show it instead of
// silently leaving a blank/non-functional app - this is exactly the failure
// mode a missing element or a typo'd id causes, and it's otherwise invisible.
window.addEventListener('error', (e) => {
  let banner = document.getElementById('fatalErrorBanner');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'fatalErrorBanner';
    banner.style.cssText = 'position:fixed;bottom:0;left:0;right:0;z-index:9999;background:#7f1d1d;color:#fff;font:12px/1.5 monospace;padding:10px 44px 10px 14px;max-height:40vh;overflow:auto;white-space:pre-wrap;';
    const x = document.createElement('button');
    x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Close this message');
    x.style.cssText = 'float:right;position:sticky;top:0;margin:-4px -34px 0 8px;width:26px;height:26px;border:0;border-radius:50%;background:rgba(255,255,255,.18);color:#fff;font:14px/26px sans-serif;cursor:pointer;';
    x.addEventListener('click', () => banner.remove()); // closed: the next error opens it again
    banner.appendChild(x);
    banner.appendChild(document.createElement('span')).className = 'fatal-text';
    document.body.appendChild(banner);
  }
  banner.querySelector('.fatal-text').textContent += `Script error: ${e.message} (${e.filename}:${e.lineno})\n`;
});

const $ = (sel) => document.querySelector(sel);
// Windows and Mac both let the page draw the title bar, so the top bar of tabs can live right in it (the real window
// buttons stay: Windows' on the right, the Mac's red / yellow / green ones on the left).
if (window.aredl.platform === 'win32') document.body.classList.add('custom-titlebar', 'top-bar-capable');
else if (window.aredl.platform === 'darwin') document.body.classList.add('custom-titlebar', 'top-bar-capable', 'mac-titlebar');
// F11 fullscreen: main.js tells us when it changes so the title bar can drop its drag area
window.aredl.onFullscreenChange((on) => {
  document.body.classList.toggle('fullscreen', on);
  if (typeof updateNavCompact === 'function') updateNavCompact();
});

// Pause every embedded YouTube player. Switching tabs or hiding the window
// are the only triggers - scrolling a player out of view is fine to ignore.
function pauseVideosIn(root) {
  root.querySelectorAll('iframe.yt-player').forEach(f => {
    try { f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: '' }), '*'); } catch { /* not loaded yet */ }
  });
}
function pauseAllVideos() { pauseVideosIn(document); }
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseAllVideos(); });

const escapeHtml = (str) => str == null ? '' : String(str).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// "Full API response" boxes. They used to pretty-print and escape the whole response every time a
// page loaded - megabytes of text nobody had asked to see. Now the text is only built when the box is opened.
const CappedMap = Pure.CappedMap; // a Map that keeps only the newest entries, so a long session doesn't pile up in memory
const rawJsonStore = new Map();
let rawJsonSeq = 0;
function rawDetails(summaryHtml, data, attrs = '') {
  const id = String(++rawJsonSeq);
  rawJsonStore.set(id, data);
  if (rawJsonStore.size > 100) rawJsonStore.delete(rawJsonStore.keys().next().value); // boxes nobody opens don't pile up
  return `<details class="debug-info"${attrs} data-raw="${id}"><summary>${summaryHtml}</summary><div class="raw-json"></div></details>`;
}
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (!(d instanceof HTMLDetailsElement) || !d.open || !d.dataset.raw) return;
  const box = d.querySelector('.raw-json');
  if (!box || box.dataset.filled) return;
  const data = rawJsonStore.get(d.dataset.raw);
  box.textContent = data === undefined ? '(no longer available - reload this view)' : JSON.stringify(data, null, 2);
  box.dataset.filled = '1';
  rawJsonStore.delete(d.dataset.raw);
}, true);

// Electron wraps errors thrown in the main process as
// "Error invoking remote method 'x': Error: <message>" - strip that so the UI
// only ever shows the actual reason.
function errMsg(err) {
  let m = String((err && err.message) || err || '');
  m = m.replace(/^Error invoking remote method '[^']*':\s*/, '');
  while (/^\w*Error:\s*/.test(m)) m = m.replace(/^\w*Error:\s*/, '');
  return m || 'Unknown error';
}

// ---------------------------------------------------------------------------
// Toast + clipboard
// ---------------------------------------------------------------------------
let toastTimer = null;
function showToast(text, ms = 1600) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
async function copyText(text, label, { silent = false } = {}) {
  const value = String(text);
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.style.cssText = 'position:fixed;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch { /* nothing more we can do */ }
    ta.remove();
  }
  if (!silent) showToast(`${label || 'Copied'} copied`);
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------
// A page that swaps its content for a loading note keeps its height until the new content is in, then eases to the new height.
// (It used to collapse to the size of the note, and everything jumped when the content arrived.)
function holdTab(from) { return holdHeight(from && from.closest ? from.closest('.tab') : null); }
function holdHeight(tab) {
  if (!tab) return () => {};
  const held = tab.offsetHeight;
  if (!(held > 0)) return () => {};
  clearTimeout(tab._easeTimer);
  tab.style.transition = 'none'; tab.style.minHeight = `${held}px`;
  let done = false, safety = 0;
  const release = () => {
    if (done) return; done = true; clearTimeout(safety);
    requestAnimationFrame(() => {
      const quiet = document.body.classList.contains('no-motion') || document.body.classList.contains('lite') || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      tab.style.minHeight = '';
      const natural = tab.offsetHeight;
      if (quiet || natural >= held - 1) { tab.style.transition = ''; return; }
      tab.style.minHeight = `${held}px`; void tab.offsetHeight; // (shorter than before: shrink to it instead of snapping)
      tab.style.transition = 'min-height .26s cubic-bezier(.2,.8,.2,1)';
      tab.style.minHeight = `${natural}px`;
      tab._easeTimer = setTimeout(() => { tab.style.minHeight = ''; tab.style.transition = ''; }, 300);
    });
  };
  safety = setTimeout(release, 8000);
  return release;
}
// ...for the loaders that show a `.state` note: the height is given back when the note is hidden (loaded) or turns into an error
function holdUntilLoaded(stateEl) {
  const release = holdTab(stateEl);
  const obs = new MutationObserver(() => {
    if (stateEl.style.display === 'none' || stateEl.classList.contains('error')) { obs.disconnect(); release(); }
  });
  obs.observe(stateEl, { attributes: true, attributeFilter: ['style', 'class'] });
  setTimeout(() => obs.disconnect(), 9000);
  return release;
}

let listTabScroll = null; // where the Demon List and its level panel were scrolled to when another tab was opened
function showTab(name) {
  const leaving = document.body.dataset.tab;
  if (leaving === 'list' && name !== 'list') {
    const l = document.getElementById('list'), d = document.getElementById('detailInner');
    if (l && d && l.clientHeight) listTabScroll = { list: l.scrollTop, detail: d.scrollTop };
  }
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === `tab-${name}`));
  if (name !== 'list') abortRecords(); // stop fetching records for a level you're no longer looking at
  else renderRecordsFooter();
  document.body.dataset.tab = name;
  if (name === 'list' && leaving !== 'list' && listTabScroll) { // (a hidden tab forgets its scroll: it is put back, as far as the content is long enough)
    const put = () => { const l = document.getElementById('list'), d = document.getElementById('detailInner'); if (l && listTabScroll) l.scrollTop = listTabScroll.list; if (d && listTabScroll) d.scrollTop = listTabScroll.detail; };
    put(); requestAnimationFrame(put);
  }
  if (name === 'settings' && window.refreshTransferChoices) window.refreshTransferChoices();
  if (name === 'settings' && window.fx && fx.onSettingsShown) fx.onSettingsShown();
  if (name !== leaving && name === 'list') window.viewFx?.tab(name); // (before the players are laid out)
  pauseAllVideos(); // whatever was playing on the tab we're leaving is no longer visible
  try { [...docks].forEach(d => d.layout()); } catch { /* players not set up yet */ } // hide / move players now, not a frame later
  if (name === 'changelog' && !state.changelogLoaded) loadChangelog(true);
  if (name === 'notifications' && !state.notifLoaded) loadNotifications();
  if (name === 'submissions' && !state.submissionsLoaded) loadSubmissions();
  if (name === 'settings') loadApiLog();
  if (name === 'favourites') renderFavourites();
  if (name === 'followed') renderFollowed();
  if (name === 'personal') loadPersonal().then(renderPersonal);
  if (name === 'list' || name === 'submissions') requestAnimationFrame(redockIdleSlots);
  if (name === 'leaderboard' && !lbState.data) loadLeaderboard(1);
  if (name === 'packs' && typeof loadPacksPage === 'function') loadPacksPage();
  if (name === 'profile' && !state.profileOpenedOnce) {
    state.profileOpenedOnce = true;
    if (state.signedIn) $('#myProfileBtn').click();
  }
  try { updateNavIndicators(true); } catch { /* top bar not set up yet */ }
  if (name !== leaving && name !== 'list') window.viewFx?.tab(name);
  pushNavState();
}
document.querySelectorAll('.nav-btn').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
window.aredl.onNavigate((tab) => showTab(tab));


// ---------------------------------------------------------------------------
// Mouse back/forward navigation. A history entry records WHERE you are:
//   - which tab
//   - Demon List:   which level is selected
//   - Profile:      which profile is being viewed ('__me__' or a player id)
//   - Submissions:  which submission is open
// Pushes are debounced so one action that touches several of these (e.g.
// jumpToLevel = switch tab + select level) is a single entry. main.js wires
// the mouse's side buttons to the same window.history.
//
// Rule that keeps this safe: pushNavState() must be called synchronously at
// the START of a navigation (never from an async completion), because
// popstate restores run with restoringNavState=true and only synchronous
// calls are suppressed - a late push would wipe out the forward history.
// ---------------------------------------------------------------------------
let restoringNavState = false;
let navPushTimer = null;

function currentNavSnapshot() {
  const tab = document.querySelector('.nav-btn.active')?.dataset.tab || 'list';
  return {
    tab,
    mode: tabModes[tab] ?? null, // the Classic / Platformer / All choice on this page
    board: tab === 'leaderboard' ? lbState.board : null,
    lbOrder: tab === 'leaderboard' ? lbState.order : null,
    lbCountry: tab === 'leaderboard' ? lbState.country : null,
    country: tab === 'profile' ? (state.currentCountryId ?? null) : null,
    levelId: tab === 'list' ? (state.selectedId ?? null) : null,
    range: tab === 'list' && state.multi.size >= 2 ? [...state.multi] : null,
    profile: tab === 'profile' ? (state.currentProfileId ?? null) : null,
    submission: tab === 'submissions' ? (state.openSubmissionKey ?? null) : null,
  };
}
const rangeKey = (r) => (r || []).map(String).sort().join(',');
function sameNav(a, b) {
  if (!a || !b) return false;
  return a.tab === b.tab
    && (a.mode ?? null) === (b.mode ?? null)
    && (a.board ?? null) === (b.board ?? null)
    && (a.lbOrder ?? null) === (b.lbOrder ?? null)
    && (a.lbCountry ?? null) === (b.lbCountry ?? null)
    && (a.country ?? null) === (b.country ?? null)
    && rangeKey(a.range) === rangeKey(b.range)
    && (a.levelId ?? null) === (b.levelId ?? null)
    && (a.profile ?? null) === (b.profile ?? null)
    && (a.submission ?? null) === (b.submission ?? null);
}
// The app keeps its own history list rather than the browser's, so back/forward
// (mouse side buttons, Alt+Left/Right) behave the same however the OS delivers them.
const navStack = [{ tab: 'list', mode: 'classic', levelId: null, profile: null, submission: null }];
let navIndex = 0;

function recordNav() {
  const snap = currentNavSnapshot();
  if (sameNav(navStack[navIndex], snap)) return;
  navStack.splice(navIndex + 1); // anything "forward" of here is discarded
  navStack.push(snap);
  navIndex = navStack.length - 1;
  if (navStack.length > 200) { navStack.shift(); navIndex--; }
}
function pushNavState() {
  if (restoringNavState) return;
  clearTimeout(navPushTimer);
  navPushTimer = setTimeout(recordNav, 80);
}

function restoreProfileView(profileId) {
  if (!profileId) return;
  // Already showing exactly this profile? Nothing to reload.
  if (profileId === state.currentProfileId && document.querySelector('#profileContent .profile-page')) return;
  if (profileId === '__me__') {
    $('#myProfileBtn').click();
  } else {
    $('#profileLookup').value = profileId;
    lookupProfile(profileId);
  }
}
function restoreSubmissionView(key) {
  const idx = key == null ? -1 : submissionsSorted.findIndex(it => subKey(it) === key);
  if (idx === -1) { setOpenSubmission(null); return; }
  setOpenSubmission(idx);
  document.getElementById(`sub-${idx}`)?.scrollIntoView({ block: 'nearest' });
}

function restoreRange(nav) {
  const ids = nav.range.map(String).filter(id => state.levels.some(l => String(l.id) === id));
  if (ids.length < 2) return false;
  const view = state.levels.find(l => String(l.id) === String(nav.levelId)) || state.levels.find(l => String(l.id) === ids[0]);
  state.multi = new Set(ids);
  state.multiViewId = view.id;
  state.selectedId = view.id;
  renderMultiSelection();
  markRangeCards();
  return true;
}
function restoreNav(nav) {
  restoringNavState = true;
  try {
    showTab(nav.tab);
    if (nav.tab === 'list' && nav.mode && nav.mode !== tabModes.list) switchListMode(nav.mode); // synchronous when that list is already loaded
    // every other page remembers its own Classic / Platformer / All choice too
    if (nav.tab !== 'list' && nav.mode && tabModes[nav.tab] !== undefined && nav.mode !== tabModes[nav.tab]) {
      setTabMode(nav.tab, nav.mode, { push: false, quiet: nav.tab === 'profile' }); // (the profile reloads below)
      if (nav.tab === 'profile') { state.currentProfileId = null; state.currentCountryId = null; } // force that reload
    }
    if (nav.tab === 'leaderboard') { // the board, the sorting and the country filter that entry had
      const order = nav.lbOrder || 'TotalPoints', country = nav.lbCountry ?? null;
      const viewChanged = order !== lbState.order || country !== lbState.country;
      if (viewChanged) { lbState.order = order; lbState.country = country; }
      if (nav.board && nav.board !== lbState.board) setLbBoard(nav.board, { push: false }); // (loads the list as it is now set)
      else if (viewChanged) { lbState.data = null; lbSyncControls(); loadLeaderboard(1); }
    }
    if (nav.tab === 'list' && nav.range && nav.range.length >= 2 && restoreRange(nav)) {
      // level range restored (which level of it was on screen, too)
    } else if (nav.tab === 'list' && nav.levelId != null) {
      const level = state.levels.find(l => String(l.id) === String(nav.levelId));
      if (level) {
        selectLevel(level);
        scrollListNearest(level.id);
      }
    } else if (nav.tab === 'profile') {
      if (nav.country != null) { if (String(state.currentCountryId) !== String(nav.country)) lookupCountry(nav.country); }
      else restoreProfileView(nav.profile ?? null);
    } else if (nav.tab === 'submissions') {
      restoreSubmissionView(nav.submission ?? null);
    }
  } finally {
    restoringNavState = false;
  }
}
function navBack() {
  clearTimeout(navPushTimer);
  if (!restoringNavState) recordNav(); // make sure "where I am now" is on the list before leaving it
  if (navIndex > 0) { navIndex--; restoreNav(navStack[navIndex]); }
}
function navForward() {
  clearTimeout(navPushTimer);
  if (!restoringNavState) recordNav();
  if (navIndex < navStack.length - 1) { navIndex++; restoreNav(navStack[navIndex]); }
}
let lastNavCmd = 0;
function navCommand(dir) {
  const now = Date.now();
  if (now - lastNavCmd < 350) return; // the OS command and the raw mouse click can both arrive
  lastNavCmd = now;
  if (dir === 'back') navBack(); else navForward();
}
window.aredl.onNavCmd(navCommand);
window.addEventListener('mouseup', (e) => {
  if (e.button === 3 || e.button === 4) { e.preventDefault(); navCommand(e.button === 3 ? 'back' : 'forward'); }
});
window.addEventListener('auxclick', (e) => { if (e.button === 3 || e.button === 4) e.preventDefault(); });
window.addEventListener('keydown', (e) => {
  if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) {
    e.preventDefault();
    navCommand(e.key === 'ArrowLeft' ? 'back' : 'forward');
  }
});
// Mac: a two-finger swipe on the trackpad goes back (fingers to the right) or forward (fingers to the left), like Chrome. A swipe arrives as a stream of
// wheel events (and a tail of them while it coasts), so one gesture is the events with no pause of SWIPE_GAP ms between them. It goes back / forward once,
// as soon as the fingers have moved SWIPE_DISTANCE px sideways and clearly more sideways than up or down; nothing more happens until the next gesture.
// A swipe that is moving something sideways (a list or a strip that can still scroll that way), that starts in a text box, or that happens while a window
// (a dialog) is open is left alone. The first events of a swipe often drift up or down a little, so only the total movement decides, never one event.
if (window.aredl.platform === 'darwin') {
  const SWIPE_DISTANCE = 80, SWIPE_GAP = 160;
  let swipe = null;
  const canScrollSideways = (node, dx) => { // is there something under the fingers that this sideways movement still scrolls?
    for (let n = node; n && n.nodeType === 1; n = n.parentElement) {
      if (n.scrollWidth <= n.clientWidth + 1) continue;
      const ox = getComputedStyle(n).overflowX;
      if (ox !== 'auto' && ox !== 'scroll') continue;
      if (dx < 0 ? n.scrollLeft > 0 : n.scrollLeft + n.clientWidth < n.scrollWidth - 1) return true;
    }
    return false;
  };
  window.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) return; // a pinch or a zoom
    if (!swipe || e.timeStamp - swipe.last > SWIPE_GAP) {
      const t = e.target, typing = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
      swipe = { x: 0, y: 0, done: false, last: e.timeStamp, blocked: !!(typing || document.querySelector('.fx-overlay, .modal-backdrop:not([hidden])')) };
    }
    swipe.last = e.timeStamp;
    if (swipe.blocked || swipe.done) return;
    if (e.deltaX && canScrollSideways(e.target, e.deltaX)) { swipe.blocked = true; return; } // it is scrolling something: not a page swipe
    swipe.x += e.webkitDirectionInvertedFromDevice === false ? e.deltaX : -e.deltaX; // x > 0: the fingers move right (with "natural" scrolling the wheel is the other way round)
    swipe.y += Math.abs(e.deltaY);
    if (Math.abs(swipe.x) >= SWIPE_DISTANCE && Math.abs(swipe.x) > swipe.y * 2) { swipe.done = true; navCommand(swipe.x > 0 ? 'back' : 'forward'); }
  }, { capture: true, passive: true });
}


// <details> snaps open/closed with no transition of its own - animate the
// height ourselves so it eases like the other dropdowns.
document.addEventListener('click', (e) => {
  const summary = e.target.closest('details > summary');
  if (!summary) return;
  e.preventDefault();
  const details = summary.parentElement;
  if (details._animating) return;
  const closing = details.open;
  const from = details.offsetHeight;
  let to;
  if (closing) {
    to = 0; // stays open (it already is) while it animates down to 0, then we close it
  } else {
    details.open = true;
    to = details.offsetHeight;
  }
  details._animating = true;
  details.style.overflow = 'hidden';
  const anim = details.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: 200, easing: 'ease' });
  anim.onfinish = () => { if (closing) details.open = false; details.style.overflow = ''; details._animating = false; };
});

// Jump from a level name mentioned in the changelog/history straight to that
// row in the Demon List tab, instead of opening a browser.
async function jumpToLevel(levelId, hintMode) {
  pushNavState(); // synchronously, at the start (see the note above)
  let found = anyLevel(levelId);
  if (!found) { // maybe it's in a list that hasn't loaded yet
    await Promise.all(MODES.filter(m => !modeStore[m].loaded).map(ensureLevels));
    found = anyLevel(levelId);
  }
  const mode = (found && found._mode) || hintMode || tabModes.list;
  showTab('list');
  if (mode !== tabModes.list) await switchListMode(mode);
  $('#statusFilter').value = '__all__';
  $('#search').value = '';
  updateSearchClearBtn();
  const level = state.levels.find(l => String(l.level_id) === String(levelId));
  if (level) selectLevel(level); // sets state.selectedId before the render below
  applyFilters(); // rebuilds the list (now correctly marking it selected) and scrolls it into view
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-fav-remove], .icon-tool:not([data-jump]), .copyable, [data-follow-opt], .fav-label, [data-profile-video]')) return;
  const link = e.target.closest('[data-jump]');
  if (link) {
    e.preventDefault();
    // ctrl/cmd+click anywhere outside the list builds the level range instead of jumping
    if (e.ctrlKey || e.metaKey) addToLevelRange(link.dataset.jump);
    else jumpToLevel(link.dataset.jump);
  }
});

function addToLevelRange(levelId) {
  const level = state.levels.find(l => String(l.level_id) === String(levelId));
  if (!level) { showToast('The level list isn\'t loaded yet'); return; }
  toggleMultiSelect(level);
  markRangeCards();
  const n = state.multi.size;
  showToast(n >= 2 ? `Level range: ${n} levels (see it in the Demon List)` : 'Selected - ctrl+click another level to start a level range');
}

// Cards outside the list (favourites / followed) get an outline while in the current level range.
function markRangeCards() {
  document.querySelectorAll('.fav-card[data-level-id], .follow-card[data-level-id]').forEach(card => {
    const l = state.levels.find(x => String(x.level_id) === card.dataset.levelId);
    card.classList.toggle('in-range', !!l && state.multi.size >= 2 && state.multi.has(String(l.id)));
  });
}

// Decimal places in "3.25 days ago" - Settings > App preferences > Dates (0-2).
function formatRelativeTime(date) {
  const dp = Math.min(2, Math.max(0, Number.isFinite(appSettings.dateDp) ? appSettings.dateDp : 2));
  const diffSec = (Date.now() - date.getTime()) / 1000;
  if (diffSec < 60) return 'just now';
  const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
  for (const [name, secs] of units) {
    const raw = diffSec / secs;
    if (raw < 1) continue;
    const txt = (dp === 0 ? Math.floor(raw) : raw).toFixed(dp);
    return `${txt} ${name}${Number(txt) === 1 ? '' : 's'} ago`;
  }
  return 'just now';
}

// ---------------------------------------------------------------------------
// "Show raw API responses" preference - hides every .debug-info element
// (raw JSON <details> blocks, the level-count/completion-field line) when off.
// ---------------------------------------------------------------------------
// Preferences are kept in the app's data folder (settings.json, via main.js),
// not localStorage - the renderer's origin has a random port, so localStorage
// would be wiped on every launch.
let appSettings = {};
// Sliders fire dozens of times a second while you drag them; writing settings.json on every tick is wasted work,
// so these keys are gathered up and written once the handle settles (everything else is still saved straight away).
const SOFT_SETTING_KEYS = new Set(['recentLevels', 'radius', 'bgBlur', 'bgBright', 'adaptiveTint', 'dateDp', 'shaderSpeed', 'shaderIntensity', 'listenVolume', 'vizHeight', 'vizBars', 'vizGap', 'vizSens', 'vizSmooth', 'vizOpacity', 'vizCustom']);
let softPatch = null, softTimer = null;
function flushSoftSettings() {
  clearTimeout(softTimer); softTimer = null;
  if (!softPatch) return;
  const patch = softPatch; softPatch = null;
  try { Promise.resolve(window.aredl.setSettings(patch)).catch(() => {}); } catch { /* keep the in-memory value for this session */ }
}
window.addEventListener('beforeunload', flushSoftSettings);
window.addEventListener('pagehide', flushSoftSettings);
window.addEventListener('blur', flushSoftSettings);
async function setSetting(key, value) {
  appSettings[key] = value;
  if (SOFT_SETTING_KEYS.has(key)) {
    softPatch = Object.assign(softPatch || {}, { [key]: value });
    clearTimeout(softTimer);
    softTimer = setTimeout(flushSoftSettings, 160);
    return;
  }
  try { await window.aredl.setSettings({ [key]: value }); } catch { /* keep the in-memory value for this session */ }
}

function applyRawVisibility() {
  const show = !!appSettings.showRaw;
  document.body.classList.toggle('hide-debug-info', !show);
  $('#showRawToggle').checked = show;
}
$('#logByPlace').addEventListener('change', () => { setSetting('logByPlace', $('#logByPlace').checked); renderApiLog(); });
$('#showRawToggle').addEventListener('change', () => {
  setSetting('showRaw', $('#showRawToggle').checked);
  applyRawVisibility();
});
applyRawVisibility();

// Settings › GD level details: on unless switched off. Nothing is requested from the game server while it is off.
const gdDetailsOn = () => appSettings.gdDetails !== false;
const levelPreviewOn = () => appSettings.levelPreview !== false; // the preview that opens when a level name is hovered for a moment
$('#levelPreviewToggle').addEventListener('change', () => { setSetting('levelPreview', $('#levelPreviewToggle').checked); });
// Settings › Extended level info: off unless switched on. It only adds to the GD level details card (the same reply), so it asks for nothing more.
const gdExtendedOn = () => appSettings.gdExtended === true;
$('#gdExtendedToggle').addEventListener('change', () => {
  setSetting('gdExtended', $('#gdExtendedToggle').checked);
  refreshGdZones();
});
$('#gdDetailsToggle').addEventListener('change', () => {
  setSetting('gdDetails', $('#gdDetailsToggle').checked);
  refreshGdZones();
});

// Settings › Advanced: the developer options and the request log are shown only while this is on (off by default).
function applyAdvancedVisibility() {
  const show = appSettings.showAdvanced === true;
  document.querySelectorAll('#tab-settings .adv-only').forEach(n => { n.hidden = !show; });
  if (window.refreshSettingsCounts) window.refreshSettingsCounts();
  const t = document.getElementById('showAdvanced');
  if (t) t.checked = show;
  const tab = document.getElementById('tab-settings');
  if (show && tab && tab.classList.contains('active') && typeof renderApiLog === 'function') { try { apiLogListsDirty = true; apiLogFull = true; renderApiLog(); } catch { /* the log is drawn when Settings is next opened */ } }
}
function showAdvancedSettings(on) { setSetting('showAdvanced', !!on); applyAdvancedVisibility(); }
$('#showAdvanced').addEventListener('change', () => { showAdvancedSettings($('#showAdvanced').checked); });
applyAdvancedVisibility();

// ---------------------------------------------------------------------------
// Themes (Settings > Visual). Each theme is a full set of the colour variables
// styles.css is built on. To add one, append an entry here.
// ---------------------------------------------------------------------------
const THEMES = [
  { id: 'default',  name: 'Default',  bg: '#0a0a0c', bg2: '#111114', panel: '#16161a', border: '#26262c', text: '#f2f2f4', dim: '#b3b3b8', faint: '#898993', accent: '#ff6f00', on: '#1a0d00' },
  { id: 'amoled',   name: 'AMOLED',   bg: '#000000', bg2: '#050505', panel: '#0d0d0d', border: '#1d1d1d', text: '#f2f2f4', dim: '#acacb2', faint: '#84848e', accent: '#ff6f00', on: '#1a0d00' },
  { id: 'midnight', name: 'Midnight', bg: '#070a12', bg2: '#0c111c', panel: '#111827', border: '#1f2a3d', text: '#eef2ff', dim: '#aab4c8', faint: '#808ca6', accent: '#3b82f6', on: '#04122e' },
  { id: 'ocean',    name: 'Ocean',    bg: '#07100f', bg2: '#0c1716', panel: '#112120', border: '#1d3634', text: '#e9f7f5', dim: '#a8bfbc', faint: '#739794', accent: '#14b8a6', on: '#021a17' },
  { id: 'forest',   name: 'Forest',   bg: '#08100c', bg2: '#0d1712', panel: '#121e18', border: '#203429', text: '#ecf6ef', dim: '#a7bcb1', faint: '#749681', accent: '#22c55e', on: '#04180b' },
  { id: 'violet',   name: 'Violet',   bg: '#0b0912', bg2: '#110e1b', panel: '#171324', border: '#2a2340', text: '#f1eefc', dim: '#b4aeca', faint: '#8d86a8', accent: '#a855f7', on: '#14041f' },
  { id: 'glass',    name: 'Glass',    bg: '#090b13', bg2: '#10131d', panel: '#171b28', border: 'rgba(255,255,255,.22)', text: '#f7f8ff', dim: '#b9c2da', faint: '#929cb7', accent: '#7dd3fc', on: '#04121c', glass: true },
  { id: 'adaptive', name: 'Adaptive Glass', bg: '#090b13', bg2: '#10131d', panel: '#171b28', border: 'rgba(255,255,255,.22)', text: '#f7f8ff', dim: '#b9c2da', faint: '#8d98b4', accent: '#7dd3fc', on: '#0b0e16', glass: true, adaptive: true },
  { id: 'light',    name: 'Light',    bg: '#f2f2f6', bg2: '#ffffff', panel: '#ffffff', border: '#d8d8e0', text: '#17171c', dim: '#55555f', faint: '#7b7b87', accent: '#d45500', on: '#ffffff', light: true },
  { id: 'crimson',  name: 'Crimson',  bg: '#0e0809', bg2: '#150c0e', panel: '#1b1012', border: '#33191d', text: '#f6eced', dim: '#bfacaf', faint: '#9e8186', accent: '#ef4444', on: '#1f0505' },
];

function hexToRgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function renderThemePicker(activeId) {
  $('#themePicker').innerHTML = THEMES.map(t => `
    <button class="theme-card ${t.id === activeId ? 'active' : ''}" data-theme-id="${t.id}">
      <span class="theme-preview" style="background:${t.bg};border-color:${t.border}">
        <i class="tp-side" style="background:${t.bg2};border-color:${t.border}"></i>
        <i class="tp-card" style="background:${t.panel};border-color:${t.border}"></i>
        <i class="tp-line" style="background:${t.text}"></i>
        <i class="tp-accent" style="background:${t.accent}"></i>
      </span>
      <span class="theme-name"><i class="theme-dot" style="background:${t.accent}"></i>${escapeHtml(t.name)}</span>
    </button>`).join('');
}

// The theme to show: the picked one, or with “Match the system” the Light theme in light mode (and the picked one, or Default if that is Light, in dark mode).
const systemLight = window.matchMedia('(prefers-color-scheme: light)');
function themeToApply() {
  const picked = appSettings.theme || 'default';
  if (!appSettings.themeAuto) return picked;
  return systemLight.matches ? 'light' : (picked === 'light' ? 'default' : picked);
}
systemLight.addEventListener('change', () => { if (appSettings.themeAuto) applyTheme(themeToApply()); });
function applyTheme(id) {
  const t = THEMES.find(x => x.id === id) || THEMES[0];
  const root = document.documentElement.style;
  root.setProperty('--bg', t.bg);
  root.setProperty('--bg2', t.bg2);
  root.setProperty('--panel', t.panel);
  root.setProperty('--border', t.border);
  root.setProperty('--text', t.text);
  root.setProperty('--text-dim', t.dim);
  root.setProperty('--text-faint', t.faint);
  root.setProperty('--accent', t.accent);
  root.setProperty('--on-accent', t.on);
  root.setProperty('--accent-soft', hexToRgba(t.accent, 0.14));
  root.setProperty('--accent-soft2', hexToRgba(t.accent, 0.28));
  root.setProperty('--ov', t.light ? '0,0,0' : '255,255,255');
  document.documentElement.style.colorScheme = t.light ? 'light' : 'dark';
  document.body.classList.toggle('light', !!t.light);
  document.body.classList.toggle('glassy', !!t.glass);
  state.adaptive = !!t.adaptive;
  document.body.classList.toggle('adaptive', state.adaptive);
  applyGlassTint();
  updateAdaptiveControls();
  applyBgBlur();
  applyAppearance();
  if (state.adaptive) { if (currentBgVid == null && adaptiveStartKey()) setPageBackground(null); else adaptAccent(currentBgVid); }
  renderThemePicker(t.id);
  // keep the native window buttons in step with the title bar colour
  try { window.aredl.setTitleBarOverlay({ color: '#00000000', symbolColor: t.dim }); } catch { /* not on Windows */ }
}

$('#themePicker').addEventListener('click', (e) => {
  const card = e.target.closest('[data-theme-id]');
  if (!card) return;
  setSetting('theme', card.dataset.themeId);
  applyTheme(themeToApply());
});

// ---------------------------------------------------------------------------
// Navigation placement (Settings > Display). The very same tab buttons are
// moved between the side bar and the title bar, so everything they do keeps working.
// ---------------------------------------------------------------------------
const NAV_BTNS = [...document.querySelectorAll('.nav-btn')];
// wrap each tab's text in a span so it can collapse to just the icon
NAV_BTNS.forEach(b => {
  [...b.childNodes].forEach(n => {
    if (n.nodeType === 3 && n.textContent.trim()) {
      const span = document.createElement('span');
      span.className = 'nav-label';
      span.textContent = n.textContent.trim();
      n.replaceWith(span);
    } else if (n.nodeType === 3) {
      n.remove();
    }
  });
});
function navLabel(btn) {
  const l = btn.querySelector('.nav-label');
  return l ? l.textContent.trim() : '';
}
const navBtnOf = (tab) => NAV_BTNS.find(b => b.dataset.tab === tab);

// Which tabs sit on the left / right of the top bar. Unknown or new tabs go to the left.
const MENU_TOKEN = '__menu__'; // where the ⋯ menu button sits among the tabs
function currentNavLayout() {
  const tabs = NAV_BTNS.map(b => b.dataset.tab);
  const saved = appSettings.navLayout;
  let left = [], right = [], menu = [];
  const known = (t) => tabs.includes(t) || t === MENU_TOKEN;
  if (saved && Array.isArray(saved.left) && Array.isArray(saved.right)) {
    left = saved.left.filter(known);
    right = saved.right.filter(known);
    menu = (Array.isArray(saved.menu) ? saved.menu : []).filter(t => tabs.includes(t));
  } else {
    right = ['settings'];
  }
  right = right.filter(t => !menu.includes(t));
  left = left.filter(t => !right.includes(t) && !menu.includes(t));
  tabs.forEach(t => { if (!left.includes(t) && !right.includes(t) && !menu.includes(t)) left.push(t); });
  // exactly one menu button; if it was never placed it goes at the end of the left side (where it always was)
  const once = (arr) => arr.filter((t, i) => t !== MENU_TOKEN || arr.indexOf(t) === i);
  left = once(left); right = once(right);
  if (left.includes(MENU_TOKEN)) right = right.filter(t => t !== MENU_TOKEN);
  if (!left.includes(MENU_TOKEN) && !right.includes(MENU_TOKEN)) left.push(MENU_TOKEN);
  return { left, right, menu };
}
function saveNavLayout() {
  // direct children only: the menu button's own dropdown holds tabs too
  const names = (zone) => [...zone.children].map(c => c.classList.contains('nav-btn') ? c.dataset.tab : (c.id === 'navMore' ? MENU_TOKEN : null)).filter(Boolean);
  // with the menu button switched off its tabs sit in the bar, so keep remembering which ones were in the menu
  const menu = appSettings.navMenu ? [...$('#topNavMenu').children].filter(c => c.classList.contains('nav-btn')).map(c => c.dataset.tab) : ((appSettings.navLayout && appSettings.navLayout.menu) || []);
  setSetting('navLayout', { left: names($('#topNavLeft')), right: names($('#topNavRight')), menu });
}

function applyNavPlacement() {
  const top = !!appSettings.navTop && document.body.classList.contains('top-bar-capable');
  document.body.classList.toggle('nav-top', top);
  $('#navTopOptions').hidden = !top;
  if (!top) setNavEditing(false);
  const sidebar = document.querySelector('.sidebar');
  const spacer = sidebar.querySelector('.sidebar-spacer');
  const status = $('#signinStatus');
  if (top) {
    const { left, right, menu } = currentNavLayout();
    const menuOn = !!appSettings.navMenu;
    const place = (t, zone) => {
      if (t === MENU_TOKEN) { zone.appendChild($('#navMore')); return; }
      const b = navBtnOf(t); b.title = navLabel(b); zone.appendChild(b);
    };
    (menuOn ? left : left.concat(menu)).forEach(t => place(t, $('#topNavLeft')));
    right.forEach(t => place(t, $('#topNavRight')));
    if (menuOn) menu.forEach(t => place(t, $('#topNavMenu')));
    $('#navMore').classList.remove('side');
    $('#topStatus').appendChild(status);
  } else {
    NAV_BTNS.forEach(b => {
      b.removeAttribute('title');
      if (b.dataset.tab !== 'settings') sidebar.insertBefore(b, spacer);
    });
    if (appSettings.navMenu) { // the menu button also works with the tabs in the side bar: it sits above Settings, its tabs open beside it
      const more = $('#navMore');
      more.classList.add('side');
      sidebar.insertBefore(more, spacer);
      currentNavLayout().menu.filter(t => t !== 'settings').forEach(t => { const b = navBtnOf(t); if (b) $('#topNavMenu').appendChild(b); });
    } else {
      $('#navMore').classList.remove('side');
      $('#topNav').insertBefore($('#navMore'), $('#topNavRight')); // the menu button goes home (and stays hidden)
    }
    sidebar.appendChild(navBtnOf('settings'));
    sidebar.appendChild(status);
  }
  // reordering only exists for the top bar: the side bar is a plain list of tabs
  const reorder = $('#navReorderBtn');
  reorder.disabled = !top;
  reorder.title = top ? '' : 'Turn on “Tabs in the top bar” to reorder tabs';
  updateNavCompact();
  syncNavMore();
}
$('#navTopToggle').addEventListener('change', () => {
  setSetting('navTop', $('#navTopToggle').checked);
  applyNavPlacement();
});
// ---- version + manual update check (Settings > About) ----
window.aredl.getAppVersion().then(v => { $('#appVersion').textContent = v; }).catch(() => {});
$('#updateCheckBtn').addEventListener('click', async () => {
  const btn = $('#updateCheckBtn'), out = $('#updateStatus');
  btn.disabled = true; out.textContent = 'Checking…';
  try {
    const r = await window.aredl.checkForUpdates();
    out.textContent = {
      available: `Version ${r.version} found - downloading it now. You'll be asked to restart when it's ready.`,
      'up-to-date': "You're on the latest version.",
      portable: "The portable version can't update itself. Install the Setup version to get automatic updates.",
      dev: "Updates only work in the installed app, not when running from source.",
      manual: `Version ${r.version} is available, but this copy can't update itself where it is. Move AREDL Desktop into your Applications folder, or download it from the releases page.`,
      error: `Couldn't check for updates (${r.message || 'unknown error'}).`,
    }[r.status] || 'Done.';
  } catch { out.textContent = "Couldn't check for updates."; }
  btn.disabled = false;
});
// side bar: right-click a tab to tuck it into the menu button, or bring it back out
document.addEventListener('contextmenu', (e) => {
  const b = e.target.closest && e.target.closest('.sidebar .nav-btn, .nav-more.side .nav-more-panel .nav-btn');
  if (!b || document.body.classList.contains('nav-top') || !appSettings.navMenu || b.dataset.tab === 'settings') return;
  e.preventDefault();
  const inMenu = !!b.closest('#topNavMenu');
  showContextMenu(e.clientX, e.clientY, [{ label: inMenu ? 'Move out of the menu' : 'Move into the menu', onClick: () => {
    const { left, right, menu } = currentNavLayout();
    const next = inMenu ? menu.filter(t => t !== b.dataset.tab) : menu.concat(b.dataset.tab);
    setSetting('navLayout', { left, right, menu: next });
    applyNavPlacement();
  } }]);
});
$('#navMenuToggle').addEventListener('change', () => {
  setSetting('navMenu', $('#navMenuToggle').checked);
  applyNavPlacement();
});

// ---- Top bar: the menu button (tabs tucked into a dropdown) ----
const navMoreEl = $('#navMore');
const navMoreBtn = $('#navMoreBtn');
const navMoreOutside = (e) => { if (!navMoreEl.contains(e.target) && !(e.target.closest && e.target.closest('.tour-block, .tour-card'))) closeNavMore(); }; // (the tour keeps it open while it shows it)
function setNavMore(open) {
  navMoreEl.classList.toggle('open', open);
  navMoreBtn.setAttribute('aria-expanded', String(open));
  document[open ? 'addEventListener' : 'removeEventListener']('mousedown', navMoreOutside, true);
  if (open) { // open towards the left if it would run off the right edge of the window
    const panel = $('#topNavMenu');
    panel.classList.remove('flip');
    if (panel.getBoundingClientRect().right > window.innerWidth - 8) panel.classList.add('flip');
  }
}
function closeNavMore() { if (navMoreEl.classList.contains('open')) setNavMore(false); }
function syncNavMore() {
  const on = !!appSettings.navMenu; // in the top bar, or beside the side bar's tabs
  navMoreEl.hidden = !on;
  if (!on) closeNavMore();
  updateNavIndicators(false);
}
navMoreBtn.addEventListener('click', () => {
  if (document.body.classList.contains('nav-editing')) return;
  setNavMore(!navMoreEl.classList.contains('open'));
});
$('#topNavMenu').addEventListener('click', (e) => {
  if (e.target.closest('.nav-btn') && !document.body.classList.contains('nav-editing')) closeNavMore();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeNavMore(); });

// ---- Top bar: highlight pills that glide to the selected / hovered tab ----
const topNavEl = $('#topNav');
const navInd = { active: $('#navActiveInd'), hover: $('#navHoverInd') };
let navHoverEl = null;
let navSwitchedAt = 0;
// position inside the bar from layout offsets, so a tab that is mid-"press" (scaled down) doesn't skew it
function navOffsetIn(el, root) {
  let x = 0, y = 0, n = el;
  while (n && n !== root) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}
function navIndPlace(ind, el, animate) {
  if (!el || !el.offsetWidth) { ind.classList.remove('on'); return; }
  const r = navOffsetIn(el, topNavEl);
  const snap = !animate || !ind.classList.contains('on'); // first appearance (or a layout change) jumps, a tab change glides
  if (snap) ind.style.transition = 'none';
  ind.style.transform = `translate(${r.x}px,${r.y}px)`;
  ind.style.width = r.w + 'px';
  ind.style.height = r.h + 'px';
  if (snap) { void ind.offsetWidth; ind.style.transition = ''; }
  ind.classList.add('on');
}
function updateNavIndicators(animate) {
  const body = document.body;
  const live = body.classList.contains('nav-top') && !body.classList.contains('nav-editing');
  let target = null;
  if (live) {
    const b = document.querySelector('.nav-btn.active');
    target = b ? (b.closest('#topNavMenu') ? navMoreBtn : b) : null; // a tab inside the menu lights up the menu button
  }
  navMoreBtn.classList.toggle('has-active', !!target && target === navMoreBtn);
  if (animate) navSwitchedAt = Date.now();
  navIndPlace(navInd.active, target, animate);
  if (live && navHoverEl && navHoverEl.isConnected) navIndPlace(navInd.hover, navHoverEl, animate);
  else navInd.hover.classList.remove('on');
}
topNavEl.addEventListener('mouseover', (e) => {
  if (document.body.classList.contains('nav-editing')) return;
  if (e.target.closest('#topNavMenu')) { navHoverEl = null; navInd.hover.classList.remove('on'); return; }
  const el = e.target.closest('.nav-btn, .nav-more-btn');
  if (!el) return;
  navHoverEl = el;
  navIndPlace(navInd.hover, el, true);
});
topNavEl.addEventListener('mouseleave', () => { navHoverEl = null; navInd.hover.classList.remove('on'); });
// tabs change size / shift while names expand and collapse: follow them every frame, without sliding
const navResizeObserver = new ResizeObserver(() => updateNavIndicators(Date.now() - navSwitchedAt < 450));
[topNavEl, $('#topNavLeft'), $('#topNavRight'), navMoreEl, ...NAV_BTNS].forEach(el => navResizeObserver.observe(el));

// "Icons only" mode: tabs show just their icon and expand when hovered.
// Setting: off | always | fullscreen (icons only while in fullscreen).
function updateNavCompact() {
  const mode = appSettings.navCompact || 'off';
  const on = mode === 'always' || (mode === 'fullscreen' && document.body.classList.contains('fullscreen'));
  document.body.classList.toggle('nav-compact', on);
}
$('#navCompactSelect').addEventListener('change', () => {
  setSetting('navCompact', $('#navCompactSelect').value);
  updateNavCompact();
});

// ---- Reordering the top bar ----
// Pointer-based (not the browser's drag-and-drop, which is unreliable in a window with a custom title bar):
// press a tab, drag it, and a line shows exactly where it will land. Nothing moves until you let go.
const navDrag = { item: null, pointerId: null, startX: 0, startY: 0, started: false, ghost: null, marker: null, offX: 0, offY: 0, target: null };
const navIsEditing = () => document.body.classList.contains('nav-editing');
const navKids = (zone, skip) => [...zone.children].filter(c => (c.classList.contains('nav-btn') || c.id === 'navMore') && c !== skip);

function setNavEditing(on) {
  // only the top bar can be reordered: in the side bar nothing becomes draggable
  if (on && !document.body.classList.contains('nav-top')) on = false;
  if (!on) navDragEnd(false);
  document.body.classList.toggle('nav-editing', on);
  NAV_BTNS.forEach(b => { b.draggable = false; });
  $('#navMoreBtn').draggable = false;
  if (on) closeNavMore();
  $('#navEditHint').textContent = appSettings.navMenu
    ? 'Drag a tab to move it: to the other side, or onto the ⋯ menu button. You can drag the ⋯ button too.'
    : 'Drag a tab to move it to a new spot, on the left or the right side.';
  $('#navReorderBtn').textContent = on ? 'Done' : 'Reorder tabs';
  syncNavMore();
}
function finishNavEditing() { setNavEditing(false); showToast('Top bar saved'); }
$('#navReorderBtn').addEventListener('click', () => { if (navIsEditing()) finishNavEditing(); else setNavEditing(true); });
$('#navEditDone').addEventListener('click', finishNavEditing);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !navIsEditing()) return;
  if (navDrag.item && navDrag.started) navDragEnd(false); // first Escape just cancels the move in progress
  else setNavEditing(false);
});
// while editing, clicking a tab must not navigate
document.addEventListener('click', (e) => {
  if (navIsEditing() && e.target.closest('.top-nav .nav-btn')) {
    e.stopPropagation();
    e.preventDefault();
  }
}, true);

// where would the dragged item land if it were dropped at this point? { zone, before } or null
function navFindTarget(item, x, y) {
  const menuOn = !!appSettings.navMenu && !navMoreEl.hidden;
  // dropping a tab right onto the ⋯ button files it at the end of the menu
  if (menuOn && item.id !== 'navMore') {
    const r = navMoreBtn.getBoundingClientRect();
    if (x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 6 && y <= r.bottom + 6) return { zone: $('#topNavMenu'), before: null };
  }
  const zones = [$('#topNavLeft'), $('#topNavRight')];
  if (menuOn && item.id !== 'navMore') zones.push($('#topNavMenu')); // the menu button can't go inside its own menu
  let best = null, bestD = Infinity;
  zones.forEach(z => {
    const r = z.getBoundingClientRect();
    const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    if (d < bestD) { bestD = d; best = z; }
  });
  if (!best || bestD > 120) return null; // too far from any zone: letting go here changes nothing
  const vertical = best.dataset.axis === 'y'; // the menu is a vertical list
  const before = navKids(best, item).find(c => {
    const r = c.getBoundingClientRect();
    return vertical ? y < r.top + r.height / 2 : x < r.left + r.width / 2;
  }) || null;
  return { zone: best, before };
}
function navShowMarker(t) {
  const m = navDrag.marker;
  document.querySelectorAll('.top-zone').forEach(z => z.classList.toggle('drag-over', !!t && z === t.zone));
  if (!t) { m.style.display = 'none'; return; }
  const kids = navKids(t.zone, navDrag.item);
  const zr = t.zone.getBoundingClientRect();
  const ref = t.before ? t.before.getBoundingClientRect() : (kids.length ? kids[kids.length - 1].getBoundingClientRect() : null);
  let x, y, w, h;
  if (t.zone.dataset.axis === 'y') {
    w = zr.width - 12; h = 3; x = zr.left + 6;
    y = !ref ? zr.top + 8 : (t.before ? ref.top - 2 : ref.bottom + 1);
  } else {
    w = 3; h = Math.max(20, zr.height - 8); y = zr.top + 4;
    x = !ref ? zr.left + 8 : (t.before ? ref.left - 2 : ref.right + 1);
  }
  Object.assign(m.style, { display: 'block', left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
}
function navDragStart(e) {
  const item = navDrag.item;
  const tipEl = document.getElementById('tip'); if (tipEl) tipEl.classList.remove('show'); // a tooltip already showing goes away as the drag starts
  navDrag.started = true;
  const src = item.id === 'navMore' ? navMoreBtn : item; // the ⋯ button is dragged as just the button
  const r = src.getBoundingClientRect();
  navDrag.offX = navDrag.startX - r.left; navDrag.offY = navDrag.startY - r.top;
  const ghost = document.createElement('div');
  ghost.className = 'top-nav nav-ghost';
  const clone = src.cloneNode(true);
  clone.removeAttribute('id'); clone.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
  ghost.appendChild(clone);
  document.body.appendChild(ghost);
  navDrag.ghost = ghost;
  const m = document.createElement('i');
  m.className = 'nav-drop-marker';
  document.body.appendChild(m);
  navDrag.marker = m;
  item.classList.add('dragging');
  document.body.classList.add('nav-dragging');
}
function navDragMove(x, y) {
  navDrag.ghost.style.transform = `translate(${x - navDrag.offX}px,${y - navDrag.offY}px)`;
  navDrag.target = navFindTarget(navDrag.item, x, y);
  navShowMarker(navDrag.target);
}
// drop = true: put the item where the line is. drop = false: cancel (or just clean up)
function navDragEnd(drop) {
  const item = navDrag.item;
  if (!item) return;
  const t = navDrag.target;
  try { if (navDrag.pointerId != null) item.releasePointerCapture(navDrag.pointerId); } catch { /* already released */ }
  if (navDrag.ghost) navDrag.ghost.remove();
  if (navDrag.marker) navDrag.marker.remove();
  item.classList.remove('dragging');
  document.body.classList.remove('nav-dragging');
  document.querySelectorAll('.top-zone').forEach(z => z.classList.remove('drag-over'));
  Object.assign(navDrag, { item: null, pointerId: null, started: false, ghost: null, marker: null, target: null });
  if (drop && t && !(t.before === item)) {
    if (t.before) t.zone.insertBefore(item, t.before); else t.zone.appendChild(item);
    saveNavLayout();
    syncNavMore();
    updateNavIndicators(false);
  }
}
document.addEventListener('pointerdown', (e) => {
  if (!navIsEditing() || e.button !== 0 || navDrag.item) return;
  const tab = e.target.closest && e.target.closest('.top-nav .nav-btn');
  const mb = !tab && e.target.closest && e.target.closest('.top-nav .nav-more-btn');
  const item = tab || (mb && mb.closest('.nav-more'));
  if (!item) return;
  e.preventDefault();
  Object.assign(navDrag, { item, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, started: false });
  try { item.setPointerCapture(e.pointerId); } catch { /* fine without it */ }
});
document.addEventListener('pointermove', (e) => {
  if (!navDrag.item || e.pointerId !== navDrag.pointerId) return;
  if (!navDrag.started) {
    if (Math.hypot(e.clientX - navDrag.startX, e.clientY - navDrag.startY) < 5) return; // a click isn't a drag
    navDragStart(e);
  }
  navDragMove(e.clientX, e.clientY);
});
document.addEventListener('pointerup', (e) => {
  if (!navDrag.item || e.pointerId !== navDrag.pointerId) return;
  navDragEnd(navDrag.started);
});
document.addEventListener('pointercancel', () => navDragEnd(false));
window.addEventListener('blur', () => navDragEnd(false));

// ---- Settings search: type to narrow the settings page down to the cards / options that match ----
(function settingsSearch() {
  const root = $('#tab-settings'), input = $('#settingsSearch'), clear = $('#settingsSearchClear'), none = $('#settingsNoResults');
  const countEl = document.createElement('span'); countEl.className = 'settings-found'; countEl.id = 'settingsFound'; // “N settings found” beside the box
  input.closest('.settings-search').after(countEl);
  const norm = (t) => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const unavailable = (el) => el.hidden || !!el.closest('[hidden]'); // options the app itself is hiding right now stay hidden
  function run() {
    const q = norm(input.value), terms = q ? q.split(' ') : [];
    clear.hidden = !q;
    const match = (text) => { const t = norm(text); return terms.every(w => t.includes(w)); };
    const cards = [...root.querySelectorAll(':scope > .settings-card, :scope > .api-logs > .settings-card')];
    const heads = [...root.querySelectorAll(':scope > .settings-section')];
    root.classList.toggle('searching', terms.length > 0); // while searching, folded categories show what matches
    root.querySelectorAll('.search-hide,.search-hit').forEach(el => el.classList.remove('search-hide', 'search-hit'));
    countEl.textContent = '';
    if (!terms.length) { none.hidden = true; return; }
    const shown = new Set();
    cards.forEach(card => {
      const title = card.querySelector(':scope > h3');
      const lines = [...card.querySelectorAll('.setting-line')].filter(l => !unavailable(l));
      let visible;
      if (lines.length) {
        if (title && match(title.textContent)) visible = true; // the card's own name matches: keep all of it
        else {
          visible = false;
          lines.forEach(l => { if (match(l.textContent)) { visible = true; l.classList.add('search-hit'); } else l.classList.add('search-hide'); });
        }
      } else {
        visible = !unavailable(card) && match(`${card.textContent} ${card.dataset.search || ''}`);
      }
      if (visible) shown.add(card); else card.classList.add('search-hide');
      if (visible) card.querySelectorAll('.setting-lines').forEach(box => { // a sub-category title stays only while a line under it shows
        let sep = null, any = false;
        const close = () => { if (sep && !any) sep.classList.add('search-hide'); };
        box.querySelectorAll('.setting-sep, .setting-line').forEach(n => {
          if (n.classList.contains('setting-sep')) { close(); sep = n; any = false; }
          else if (!n.classList.contains('search-hide') && !unavailable(n)) any = true;
        });
        close();
      });
    });
    // a section heading stays only while some card under it is still showing
    heads.forEach(hd => {
      let any = false;
      for (let n = hd.nextElementSibling; n && !n.classList.contains('settings-section'); n = n.nextElementSibling) if (shown.has(n) || (n.classList.contains('api-logs') && [...n.children].some(c => shown.has(c)))) any = true;
      if (!any) hd.classList.add('search-hide');
    });
    none.hidden = shown.size > 0;
    if (!shown.size) none.textContent = `No settings match “${input.value.trim()}”. Try a shorter or different word.`;
    else { const n = root.querySelectorAll('.search-hit').length; countEl.textContent = n ? `${n} ${n === 1 ? 'setting' : 'settings'} found` : ''; }
  }
  let timer = null;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 70); });
  clear.addEventListener('click', () => { input.value = ''; run(); input.focus(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && input.value) { input.value = ''; run(); e.stopPropagation(); } });
  // options can appear / disappear while you search (a toggle that reveals more settings), so look again after any change
  root.addEventListener('change', () => setTimeout(run, 0));
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && root.classList.contains('active')) { e.preventDefault(); input.focus(); input.select(); }
    else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && root.classList.contains('active') && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '') && !document.querySelector('.fx-overlay')) { e.preventDefault(); input.focus(); input.select(); }
  });
})();

// ---- Settings categories fold: click a heading to hide or show the cards under it ----
// Folding with an animation: the items shrink to nothing (or grow back); `commit` then sets the class that hides or shows them for good.
// Without motion (Reduce animations, Lite mode) it is instant.
function animateFold(items, fold, commit) {
  items.forEach(el => { if (el._fa) { el._fa.cancel(); el._fa = null; el.style.overflow = ''; } });
  const still = document.body.classList.contains('no-motion') || document.body.classList.contains('lite');
  if (still || !items.length) { commit(); return; }
  const timing = { duration: 240, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' };
  const clean = (list) => list.forEach(el => { if (el._fa) el._fa.cancel(); el._fa = null; el.style.overflow = ''; });
  if (fold) {
    const vis = items.filter(el => el.offsetHeight > 0);
    if (!vis.length) { commit(); return; }
    let left = vis.length;
    vis.forEach(el => {
      const h = el.offsetHeight, mb = getComputedStyle(el).marginBottom;
      el.style.overflow = 'hidden';
      const a = el._fa = el.animate([{ height: h + 'px', opacity: 1, marginBottom: mb }, { height: '0px', opacity: 0, marginBottom: '0px' }], timing);
      a.onfinish = () => { if (--left === 0) { commit(); clean(vis); } };
    });
    return;
  }
  commit();
  items.forEach(el => {
    const h = el.offsetHeight;
    if (!h) return;
    const mb = getComputedStyle(el).marginBottom;
    el.style.overflow = 'hidden';
    const a = el._fa = el.animate([{ height: '0px', opacity: 0, marginBottom: '0px' }, { height: h + 'px', opacity: 1, marginBottom: mb }], timing);
    a.onfinish = () => clean([el]);
  });
}
(function settingsFold() {
  const root = $('#tab-settings');
  const heads = [...root.querySelectorAll(':scope > .settings-section')];
  const under = (hd) => { const out = []; for (let n = hd.nextElementSibling; n && !n.classList.contains('settings-section'); n = n.nextElementSibling) out.push(n); return out; };
  const chipOf = new Map(); // heading -> its tab under the search box
  function setFolded(hd, folded, animate = false) {
    hd.classList.toggle('folded', folded);
    hd.setAttribute('aria-expanded', folded ? 'false' : 'true');
    const items = under(hd);
    animateFold(animate ? items : [], folded, () => items.forEach(n => n.classList.toggle('section-folded', folded)));
  }
  // Tabs under the search box, like the Personal list stats: All, then one per category. A category tab shows only that category.
  const nameOf = (hd) => hd.querySelector('.ss-label').textContent;
  let allChip = null;
  function showCat(name, save = true) {
    const all = name === 'All';
    heads.forEach(h => { setFolded(h, !all && nameOf(h) !== name); const c = chipOf.get(h); if (c) c.classList.toggle('on', !all && nameOf(h) === name); });
    if (allChip) allChip.classList.toggle('on', all);
    root.dataset.stab = all ? 'All' : name;
    if (save) setSetting('settingsTab', name);
  }
  const countOf = (hd) => under(hd).reduce((n, c) => n + [...c.querySelectorAll('.setting-line')].filter(l => !l.hidden && !l.closest('[hidden]')).length, 0);
  // saved folds (the first time: only Account is open, so the categories read as a list); called once the settings are loaded
  window.applySettingsFolds = () => {
    const saved = appSettings.settingsTab;
    showCat(saved === 'All' || heads.some(h => nameOf(h) === saved) ? saved : 'Account', false);
    refreshCounts();
  };
  function refreshCounts() {
    heads.forEach(hd => {
      const n = countOf(hd), b = hd.querySelector('.ss-count'), chip = chipOf.get(hd);
      if (b) { b.textContent = n ? String(n) : ''; b.hidden = !n; }
      if (chip) { let c = chip.querySelector('.badge'); if (!c) { c = document.createElement('span'); c.className = 'badge'; chip.append(' ', c); } c.textContent = n ? String(n) : ''; c.hidden = !n; }
    });
  }
  window.refreshSettingsCounts = refreshCounts;
  heads.forEach(hd => {
    const label = document.createElement('span');
    label.className = 'ss-label'; label.textContent = hd.textContent;
    hd.textContent = '';
    const chev = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chev.setAttribute('viewBox', '0 0 20 20'); chev.setAttribute('fill', 'none'); chev.setAttribute('stroke', 'currentColor');
    chev.setAttribute('stroke-width', '2.4'); chev.setAttribute('stroke-linecap', 'round'); chev.setAttribute('stroke-linejoin', 'round'); chev.setAttribute('aria-hidden', 'true');
    chev.classList.add('ss-chev');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M5 7.5l5 5 5-5');
    chev.appendChild(path);
    const count = document.createElement('span'); count.className = 'ss-count badge'; count.hidden = true;
    hd.append(chev, label, count);
    hd.setAttribute('role', 'button'); hd.setAttribute('tabindex', '0'); hd.setAttribute('aria-expanded', 'true');
    hd.addEventListener('click', () => setFolded(hd, !hd.classList.contains('folded'), true));
    hd.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFolded(hd, !hd.classList.contains('folded'), true); } });
  });
  // The small heading of each group folds too (its rows are the card's other children, so rows added later fold with it)
  const cardHead = new Map();
  function setCardFolded(card, h, folded, animate = false) {
    h.classList.toggle('folded', folded);
    h.setAttribute('aria-expanded', folded ? 'false' : 'true');
    const items = [...card.children].filter(c => c !== h);
    animateFold(animate ? items : [], folded, () => card.classList.toggle('card-folded', folded));
  }
  root.querySelectorAll('.settings-card > h3').forEach(h => {
    const card = h.parentElement;
    const chev = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chev.setAttribute('viewBox', '0 0 20 20'); chev.setAttribute('fill', 'none'); chev.setAttribute('stroke', 'currentColor');
    chev.setAttribute('stroke-width', '2.4'); chev.setAttribute('stroke-linecap', 'round'); chev.setAttribute('stroke-linejoin', 'round'); chev.setAttribute('aria-hidden', 'true');
    chev.classList.add('card-chev');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', 'M5 7.5l5 5 5-5'); chev.appendChild(path);
    h.prepend(chev);
    h.setAttribute('role', 'button'); h.setAttribute('tabindex', '0'); h.setAttribute('aria-expanded', 'true');
    const toggle = () => setCardFolded(card, h, !card.classList.contains('card-folded'), true);
    h.addEventListener('click', toggle);
    h.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    cardHead.set(card, h);
  });
  // a row of chips under the search box: one per category, to open it and go there
  const jump = document.createElement('div'); jump.className = 'fx-listbar settings-jump'; jump.id = 'settingsJump';
  heads.forEach(hd => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'fx-listchip'; b.textContent = nameOf(hd);
    b.addEventListener('click', () => { showCat(nameOf(hd)); root.scrollIntoView({ block: 'start' }); });
    chipOf.set(hd, b);
    jump.appendChild(b);
  });
  allChip = document.createElement('button'); allChip.type = 'button'; allChip.className = 'fx-listchip'; allChip.textContent = 'All';
  allChip.addEventListener('click', () => { showCat('All'); root.scrollIntoView({ block: 'start' }); });
  jump.prepend(allChip);
  const searchBox = root.querySelector('.settings-search'), searchInput = $('#settingsSearch');
  if (searchBox) searchBox.after(jump);
  if (searchInput) searchInput.addEventListener('input', () => { jump.hidden = !!searchInput.value.trim(); });
  // something inside a folded category has to be shown (a command palette result, a tour step): its category opens first
  window.unfoldSettingsFor = (el) => {
    if (!el || !el.closest) return;
    const card = el.closest('.settings-card.card-folded');
    if (card && cardHead.has(card)) setCardFolded(card, cardHead.get(card), false); // (a folded group opens)
    const top = el.closest('#tab-settings > *');
    if (!top || !top.classList.contains('section-folded')) return;
    for (let n = top.previousElementSibling; n; n = n.previousElementSibling) {
      if (n.classList.contains('settings-section')) { showCat(nameOf(n), false); return; } // (its tab opens)
    }
  };
})();

// ---- Export / import: settings and the lists you keep (the checking happens in the main process: settings-transfer.js) ----
(function transferUi() {
  const REPORT_KEY = 'aredl-import-report';
  const resultLine = $('#transferResultLine'), result = $('#transferResult');
  const pasteLine = $('#importPasteLine'), pasteBox = $('#importPasteBox');
  const previewLine = $('#importPreviewLine'), preview = $('#importPreview');
  const checksBox = $('#exportChecks');
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const plural = (n, noun) => `${n} ${noun[n === 1 ? 0 : 1]}`;
  const countText = (c, sec) => (c ? plural(c, sec.noun) : 'none yet');

  function show(kind, title, details = [], extra) { // kind: ok | error
    result.replaceChildren();
    result.className = `transfer-result ${kind}`;
    result.appendChild(el('strong', null, title));
    details.forEach(d => result.appendChild(el('div', 'transfer-detail', d)));
    if (extra) result.appendChild(extra);
    resultLine.hidden = false;
  }
  const hidePreview = () => { previewLine.hidden = true; preview.replaceChildren(); };
  // A tick-box row: bold name, how many, and a line about it
  function checkRow(id, sec, text, { checked, disabled, name = 'part' } = {}) {
    const row = el('label', 'checkbox-wrap transfer-check' + (disabled ? ' off' : ''));
    const box = el('input'); box.type = 'checkbox'; box.value = id; box.checked = !!checked && !disabled; box.disabled = !!disabled; box.name = name;
    const body = el('span', 'transfer-check-text');
    body.appendChild(el('b', null, sec.label));
    body.appendChild(el('span', 'transfer-count', ` – ${text}`));
    if (sec.about) body.appendChild(el('small', null, sec.about));
    row.append(box, body);
    return row;
  }

  // ---- export: what is there to take, and what is ticked ----
  async function loadChoices() {
    let info;
    try { info = await window.aredl.transferInfo(); } catch { return; }
    const ticked = new Set([...checksBox.querySelectorAll('input:checked')].map(i => i.value));
    const first = !checksBox.children.length;
    checksBox.replaceChildren(...info.map(sec => {
      const extra = sec.extra ? ` and ${plural(sec.extra, ['update notice', 'update notices'])}` : '';
      return checkRow(sec.id, sec, `${countText(sec.count, sec)}${sec.count ? extra : ''}`, { checked: first ? sec.id === 'settings' : ticked.has(sec.id), disabled: !sec.count });
    }));
  }
  window.refreshTransferChoices = loadChoices; // called whenever Settings is opened, so the numbers are current
  const chosenForExport = () => [...checksBox.querySelectorAll('input:checked')].map(i => i.value);
  const describeIncluded = (list) => list.map(s => `${s.label} (${s.count})`).join(', ');
  const busy = (btn, on) => { btn.disabled = on; };

  $('#exportFileBtn').addEventListener('click', async (e) => {
    flushSoftSettings(); const btn = e.currentTarget; busy(btn, true);
    try {
      const sections = chosenForExport();
      if (!sections.length) { show('error', 'Tick at least one thing to include.'); return; }
      const res = await window.aredl.exportTransferFile(sections);
      if (res.canceled) return;
      if (res.ok) show('ok', 'Saved to a file.', [`Included: ${describeIncluded(res.included)}`, res.path]); else show('error', res.error || 'The export failed.');
    } catch (err) { show('error', `The export failed: ${err.message}`); } finally { busy(btn, false); }
  });
  $('#exportTextBtn').addEventListener('click', async (e) => {
    flushSoftSettings(); const btn = e.currentTarget; busy(btn, true);
    try {
      const sections = chosenForExport();
      if (!sections.length) { show('error', 'Tick at least one thing to include.'); return; }
      const res = await window.aredl.exportTransferText(sections);
      if (!res.ok) { show('error', res.error || 'The export failed.'); return; }
      let copied = true;
      try { await navigator.clipboard.writeText(res.text); } catch { copied = false; }
      const text = el('textarea', 'transfer-text');
      text.readOnly = true; text.rows = 3; text.value = res.text; text.spellcheck = false;
      text.addEventListener('focus', () => text.select());
      const notes = [`Included: ${describeIncluded(res.included)}`, 'On the other computer: Settings → Export & import → Paste text… and paste it in.'];
      if (res.long) notes.push('That is a long piece of text – for this much, saving to a file is more reliable.');
      show('ok', copied ? 'Copied as text.' : 'Here it is as text (copying didn’t work – select it below).', notes, text);
    } catch (err) { show('error', `The export failed: ${err.message}`); } finally { busy(btn, false); }
  });

  // ---- import: look inside, pick, apply ----
  function showPreview(p) {
    preview.replaceChildren();
    const from = [p.fromPlatform, p.fromVersion && `app ${p.fromVersion}`].filter(Boolean).join(', ');
    preview.appendChild(el('strong', null, from ? `Found in this file (exported from ${from}):` : 'Found in this file:'));
    const list = el('div', 'transfer-checks');
    const lists = p.sections.filter(s => s.id !== 'settings' && s.available);
    p.sections.forEach(sec => {
      if (!sec.available) { // settings that are all of a kind this computer doesn't have
        const row = el('div', 'transfer-detail');
        row.textContent = `${sec.label}: nothing here can be used on this computer – ${sec.skipped.map(s => `${s.label} (${s.reason})`).join('; ')}.`;
        list.appendChild(row);
        return;
      }
      const extra = sec.notices ? ` and ${plural(sec.notices, ['update notice', 'update notices'])}` : '';
      const row = checkRow(sec.id, { ...sec, about: sec.about }, `${plural(sec.count, sec.noun)}${extra}`, { checked: true, name: 'importPart' });
      if (sec.skipped.length) {
        const body = row.querySelector('.transfer-check-text');
        body.appendChild(el('small', 'transfer-skip', `${plural(sec.skipped.length, ['setting', 'settings'])} can’t be used on this computer and will be skipped: ${sec.skipped.map(s => `${s.label} (${s.reason})`).join('; ')}.`));
      }
      list.appendChild(row);
    });
    preview.appendChild(list);
    if (p.newerFormat) preview.appendChild(el('div', 'transfer-detail', 'This export was made by a newer version of the app; everything this version understands can be imported.'));
    if (lists.length) {
      const mode = el('div', 'transfer-mode');
      mode.appendChild(el('strong', null, 'For the lists:'));
      [['merge', 'Add to what I have', 'keeps everything you have now and adds what is new'], ['replace', 'Replace what I have', 'swaps your current lists for the imported ones']].forEach(([val, name, hint], i) => {
        const lab = el('label', 'checkbox-wrap transfer-check');
        const radio = el('input'); radio.type = 'radio'; radio.name = 'importMode'; radio.value = val; radio.checked = i === 0;
        const t = el('span', 'transfer-check-text'); t.appendChild(el('b', null, name)); t.appendChild(el('small', null, hint));
        lab.append(radio, t);
        mode.appendChild(lab);
      });
      preview.appendChild(mode);
    }
    const buttons = el('div', 'transfer-btns');
    const go = el('button', 'btn small-btn', 'Import selected');
    const cancel = el('button', 'btn btn-ghost small-btn', 'Cancel');
    buttons.append(go, cancel);
    preview.appendChild(buttons);
    const sync = () => { go.disabled = !preview.querySelector('input[name="importPart"]:checked'); };
    preview.addEventListener('change', sync); sync();
    cancel.addEventListener('click', () => { hidePreview(); window.aredl.cancelTransferImport().catch(() => {}); });
    go.addEventListener('click', async () => {
      const sections = [...preview.querySelectorAll('input[name="importPart"]:checked')].map(i => i.value);
      const modeEl = preview.querySelector('input[name="importMode"]:checked');
      go.disabled = true; cancel.disabled = true;
      flushSoftSettings();
      let res;
      try { res = await window.aredl.applyTransferImport({ sections, mode: modeEl ? modeEl.value : 'merge' }); } catch (err) { res = { ok: false, error: err.message }; }
      if (!res.ok) { hidePreview(); show('error', res.error || 'The import failed.'); return; }
      try { sessionStorage.setItem(REPORT_KEY, JSON.stringify(res)); } catch { /* the page still reloads, just without the summary */ }
      reloadToApply();
    });
    previewLine.hidden = false;
    previewLine.scrollIntoView({ block: 'nearest' });
  }
  // the page is reloaded so everything is applied exactly as it is at start-up; edits still waiting to be saved are dropped first
  function reloadToApply() {
    softPatch = null; clearTimeout(softTimer); softTimer = null;
    location.reload();
  }
  async function afterLookup(res) {
    if (res.canceled) return;
    resultLine.hidden = true;
    if (!res.ok) { hidePreview(); show('error', res.error || 'That could not be imported.'); return; }
    pasteLine.hidden = true;
    showPreview(res.preview);
  }
  $('#importFileBtn').addEventListener('click', async (e) => {
    const btn = e.currentTarget; busy(btn, true);
    try { await afterLookup(await window.aredl.importTransferFile()); }
    catch (err) { show('error', `The import failed: ${err.message}`); } finally { busy(btn, false); }
  });
  $('#importTextBtn').addEventListener('click', () => { pasteLine.hidden = !pasteLine.hidden; if (!pasteLine.hidden) pasteBox.focus(); });
  $('#importPasteCancel').addEventListener('click', () => { pasteLine.hidden = true; pasteBox.value = ''; });
  $('#importPasteGo').addEventListener('click', async (e) => {
    const btn = e.currentTarget; busy(btn, true);
    try { await afterLookup(await window.aredl.importTransferText(pasteBox.value)); }
    catch (err) { show('error', `The import failed: ${err.message}`); } finally { busy(btn, false); }
  });

  // ---- what an import did (shown after the reload that applies it) ----
  function showReport(rep) {
    const lines = [];
    if (rep.fromPlatform || rep.fromVersion) lines.push(`Exported from ${[rep.fromPlatform, rep.fromVersion && `app ${rep.fromVersion}`].filter(Boolean).join(', ')}.`);
    rep.done.forEach(d => {
      if (d.id === 'settings') {
        lines.push(`Settings: ${plural(d.added, ['setting', 'settings'])} applied.`);
        if (d.skipped.length) lines.push(`Skipped ${plural(d.skipped.length, ['setting', 'settings'])}:`, ...d.skipped.map(s => `• ${s.label} – ${s.reason}`));
        if (d.unknown) lines.push(`${plural(d.unknown, ['setting', 'settings'])} from a different version of the app ${d.unknown === 1 ? 'was' : 'were'} ignored.`);
      } else if (rep.mode === 'replace') {
        lines.push(`${d.label}: replaced with ${d.added}${d.id === 'following' && d.notices != null ? ` (and ${plural(d.notices, ['update notice', 'update notices'])})` : ''}.`);
      } else {
        lines.push(`${d.label}: ${d.added} added${d.kept ? `, ${d.kept} already there` : ''}${d.id === 'following' && d.notices ? `, ${plural(d.notices, ['update notice', 'update notices'])} added` : ''}.`);
      }
    });
    const undo = el('button', 'btn btn-ghost small-btn', 'Undo this import');
    undo.addEventListener('click', async () => {
      undo.disabled = true;
      const res = await window.aredl.undoTransferImport().catch(() => ({ ok: false, error: 'Could not undo.' }));
      if (res.ok) reloadToApply(); else { undo.disabled = false; show('error', res.error || 'Could not undo.'); }
    });
    show('ok', 'Import finished.', lines, undo);
  }
  try {
    const saved = sessionStorage.getItem(REPORT_KEY);
    if (saved) {
      sessionStorage.removeItem(REPORT_KEY);
      const rep = JSON.parse(saved);
      setTimeout(() => { showTab('settings'); showReport(rep); resultLine.scrollIntoView({ block: 'center' }); }, 700);
    }
  } catch { /* no summary - everything is applied anyway */ }
  setTimeout(loadChoices, 1200);
})();

$('#videoLeaveSelect').addEventListener('change', () => setSetting('videoOnLeave', $('#videoLeaveSelect').value));
$('#favSortBy').addEventListener('change', () => { setSetting('favSort', $('#favSortBy').value); renderFavourites(); });

$('#dateDpSlider').addEventListener('input', () => {
  const v = Number($('#dateDpSlider').value);
  $('#dateDpOut').textContent = `${v} dp`;
  setSetting('dateDp', v);
  // refresh anything already showing "x ago"
  try { if (changelogEntries.length) renderChangelog(); } catch { /* not loaded yet */ }
  try { renderFollowed(); } catch { /* not loaded yet */ }
  try { renderPersonal(); } catch { /* not loaded yet */ }
  try { if (clearedNotifIds) renderNotifications(); } catch { /* not loaded yet */ }
  try { if (state.submissionsLoaded) renderSubmissions(); } catch { /* not loaded yet */ }
  try { if (document.querySelector('#historyTable, .history-table')) renderHistoryTable(); } catch { /* no history open */ }
});

// ---------------------------------------------------------------------------
// Customisation settings
// ---------------------------------------------------------------------------
const themeNow = () => THEMES.find(x => x.id === (appSettings.theme || 'default')) || THEMES[0];
const validHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

function applyAccentOverride() {
  const picker = document.getElementById('accentCustom');
  const t = themeNow();
  if (!state.adaptive && validHex(appSettings.accentCustom)) setAccentColour(appSettings.accentCustom, appSettings.accentCustom);
  if (picker) {
    picker.value = (!state.adaptive && validHex(appSettings.accentCustom)) ? appSettings.accentCustom : t.accent;
    picker.disabled = !!state.adaptive;
    $('#accentReset').disabled = !!state.adaptive || !validHex(appSettings.accentCustom);
  }
}
$('#accentCustom').addEventListener('input', () => { appSettings.accentCustom = $('#accentCustom').value; applyAccentOverride(); });
$('#accentCustom').addEventListener('change', () => setSetting('accentCustom', $('#accentCustom').value));
$('#accentReset').addEventListener('click', () => { setSetting('accentCustom', null); applyTheme(themeToApply()); });

function applyRadius() {
  const v = Number.isFinite(appSettings.radius) ? appSettings.radius : 14;
  document.body.style.setProperty('--radius', v + 'px');
  $('#radiusSlider').value = v;
  $('#radiusOut').textContent = v + 'px';
}
$('#radiusSlider').addEventListener('input', () => { setSetting('radius', Number($('#radiusSlider').value)); applyRadius(); });
$('#themeAuto').addEventListener('change', () => { setSetting('themeAuto', $('#themeAuto').checked); applyTheme(themeToApply()); });

// Interface size: everything in the window scaled (70–160%). The window itself keeps its size; other windows (corner player, search) stay at 100%.
const UI_SCALE_MIN = 70, UI_SCALE_MAX = 160;
function uiScaleNow() { const v = Number(appSettings.uiScale); return Number.isFinite(v) ? Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, Math.round(v))) : 100; }
function applyUiScale() {
  const v = uiScaleNow();
  $('#uiScaleSlider').value = v;
  $('#uiScaleOut').textContent = v + '%';
  document.documentElement.style.setProperty('--ui-zoom', String(v / 100)); // lets the title bar keep the system's window buttons clear
  try { window.aredl.setZoom(v / 100); } catch { /* the window keeps its size */ }
}
// The size is applied when the slider is let go, not while it is dragged: rescaling the window under the pointer makes the slider impossible to steer.
$('#uiScaleSlider').addEventListener('input', () => { $('#uiScaleOut').textContent = $('#uiScaleSlider').value + '%'; });
$('#uiScaleSlider').addEventListener('change', () => { setSetting('uiScale', Number($('#uiScaleSlider').value)); applyUiScale(); });
document.addEventListener('keydown', (e) => { // Ctrl/Cmd and + or − change the size, 0 sets it back
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const step = (e.key === '+' || e.key === '=') ? 5 : e.key === '-' || e.key === '_' ? -5 : e.key === '0' ? 0 : null;
  if (step === null) return;
  e.preventDefault();
  setSetting('uiScale', step === 0 ? 100 : Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, uiScaleNow() + step)));
  applyUiScale();
});

function applyDensity() {
  document.body.classList.toggle('compact', appSettings.density === 'compact');
  $('#densitySelect').value = appSettings.density === 'compact' ? 'compact' : 'comfortable';
  relayoutList(); // rows are a different height now
}
$('#densitySelect').addEventListener('change', () => { setSetting('density', $('#densitySelect').value); applyDensity(); });
function applyListThumbs() { // pictures behind the Demon List's rows
  const on = appSettings.listThumbs === true;
  $('#listThumbsToggle').checked = on;
  document.body.classList.toggle('list-thumbs', on);
}
$('#listThumbsToggle').addEventListener('change', () => { setSetting('listThumbs', $('#listThumbsToggle').checked); applyListThumbs(); if (typeof renderList === 'function') renderList(); });

function applyMotion() {
  document.body.classList.toggle('no-motion', !!appSettings.reduceMotion);
  $('#reduceMotion').checked = !!appSettings.reduceMotion;
}
$('#reduceMotion').addEventListener('change', () => { setSetting('reduceMotion', $('#reduceMotion').checked); applyMotion(); });

// ---- Performance: Lite mode, and an offer of it when the app looks slow ----
function applyPerf() {
  document.body.classList.toggle('lite', appSettings.perf === 'lite');
  $('#perfSelect').value = appSettings.perf === 'lite' ? 'lite' : 'standard';
  applyBgToggles(); // the shader backdrop can't run in Lite mode
}
$('#perfSelect').addEventListener('change', () => { setSetting('perf', $('#perfSelect').value); applyPerf(); });

// Watch how long frames take while the list is being scrolled. If it's clearly struggling, offer Lite mode once.
let slowFrames = 0, lastScrollFrame = 0;
function noteScrollFrame() {
  const now = performance.now();
  const gap = now - lastScrollFrame;
  lastScrollFrame = now;
  if (appSettings.perf === 'lite' || appSettings.perfNudgeSeen || gap > 150) return; // a pause between scrolls isn't slowness
  if (gap > 45) slowFrames++;                                                         // slower than ~22 frames a second
  if (slowFrames >= 30) offerLiteMode();
}
function offerLiteMode() {
  slowFrames = -Infinity;
  setSetting('perfNudgeSeen', true);
  const el = document.createElement('div');
  el.className = 'perf-nudge';
  el.setAttribute('role', 'alert');
  el.innerHTML = `<div class="perf-text"><b>Running slowly?</b><span>Lite mode turns off blur, shadows and animations to speed things up. You can change it any time in Settings → Appearance.</span></div>
    <div class="perf-actions"><button class="btn small-btn" type="button" data-act="yes">Switch to Lite mode</button><button class="btn btn-ghost small-btn" type="button" data-act="no">No thanks</button></div>`;
  document.body.appendChild(el);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'yes') { setSetting('perf', 'lite'); applyPerf(); }
    el.remove();
  });
}

// backdrop brightness (unset = the theme's own default) + show / drift toggles
const bgBrightDefault = () => document.body.classList.contains('glassy') ? 50 : 32;
function applyBgBright() {
  const custom = Number.isFinite(appSettings.bgBright) ? appSettings.bgBright : null;
  if (custom == null) document.body.style.removeProperty('--bg-bright');
  else document.body.style.setProperty('--bg-bright', String(custom / 100));
  const slider = document.getElementById('bgBrightSlider');
  const eff = custom == null ? bgBrightDefault() : custom;
  slider.dataset.default = String(bgBrightDefault());
  slider.value = eff;
  $('#bgBrightOut').textContent = `${eff}%`;
  $('#bgBrightReset').disabled = custom == null;
  try { shaderKick(); } catch { /* shader not set up yet */ }
}
$('#bgBrightSlider').addEventListener('input', () => {
  const v = Number($('#bgBrightSlider').value);
  setSetting('bgBright', v === bgBrightDefault() ? null : v);
  applyBgBright();
});
$('#bgBrightReset').addEventListener('click', () => { setSetting('bgBright', null); applyBgBright(); });
const BG_STYLE_NOTE = 'Image is a blurred picture of the level you last looked at. Shader turns that picture’s colours into soft floating bubbles.';
function applyBgToggles() {
  const show = appSettings.bgShow !== false;
  const lite = appSettings.perf === 'lite';
  const shaderOn = appSettings.bgStyle === 'shader' && !lite; // Lite mode can't run the shader
  const drift = shaderOn ? true : appSettings.bgDrift !== false; // the shader is always moving
  document.body.classList.toggle('no-bg', !show);
  document.body.classList.toggle('no-drift', !drift);
  document.body.classList.toggle('bg-shader', shaderOn);
  $('#bgShow').checked = show;
  $('#bgDrift').checked = drift;
  $('#bgDrift').disabled = !show || shaderOn;
  $('#bgDrift').closest('label').title = shaderOn ? 'Always on with the shader backdrop' : '';
  const style = $('#bgStyleSelect');
  [...style.options].find(o => o.value === 'shader').disabled = lite; // greyed out in Lite mode
  style.value = shaderOn ? 'shader' : 'image';
  $('#bgStyleNote').textContent = lite ? 'Shader isn’t available in Lite mode.' : BG_STYLE_NOTE;
  $('#shaderOptions').hidden = !shaderOn;
  if (shaderOn) shaderSetVid(currentBgVid);
  shaderKick();
}
$('#bgStyleSelect').addEventListener('change', () => { setSetting('bgStyle', $('#bgStyleSelect').value); applyBgToggles(); });
$('#bgShow').addEventListener('change', () => { setSetting('bgShow', $('#bgShow').checked); applyBgToggles(); });
$('#bgDrift').addEventListener('change', () => { setSetting('bgDrift', $('#bgDrift').checked); applyBgToggles(); });

$('#startTabSelect').addEventListener('change', () => setSetting('startTab', $('#startTabSelect').value));
$('#followMinsSelect').addEventListener('change', () => { setSetting('followMins', Number($('#followMinsSelect').value)); restartFollowTimer(); renderFollowed(); });

function applyAppearance() {
  applyUiScale();
  applyAccentOverride();
  applyRadius();
  if (window.hoverSound) hoverSound.refresh();
  if (window.musicViz) musicViz.refresh();
  applyDensity();
  applyListThumbs();
  applyMotion();
  applyPerf();
  applyBgBright();
  applyBgToggles();
  applyShaderTuning();
  applyToolsState();
}

async function initSettings() {
  try { appSettings = (await window.aredl.getSettings()) || {}; } catch { appSettings = {}; }
  await loadThumbOverrides();
  thumbRev = Number(appSettings.thumbRev) || 0;
  try { customBg = await window.aredl.bgInfo(); } catch { /* no custom backdrop */ }
  if (customBg.on) setPageBackground(null); // a chosen backdrop shows from the start, before any level is opened
  applyRawVisibility();
  $('#gdDetailsToggle').checked = gdDetailsOn();
  $('#levelPreviewToggle').checked = levelPreviewOn();
  $('#gdExtendedToggle').checked = gdExtendedOn();
  $('#statusDockToggle').checked = appSettings.showStatusDock !== false;
  applyAdvancedVisibility();
  $('#adaptiveTint').value = Number.isFinite(appSettings.adaptiveTint) ? appSettings.adaptiveTint : 30;
  $('#adaptiveMethod').value = appSettings.adaptiveMethod === 'vivid' ? 'vivid' : 'gamma';
  $('#videoLeaveSelect').value = appSettings.videoOnLeave || 'popup';
  $('#logByPlace').checked = appSettings.logByPlace === true;
  $('#idleOnToggle').checked = appSettings.idleOn !== false;
  $('#idleSecsSelect').value = String(Math.max(30, Number(appSettings.idleSecs) || 120));
  setSelectDisabled($('#idleSecsSelect'), appSettings.idleOn === false);
  $('#startTabSelect').value = appSettings.startTab || 'list';
  $('#plSort').value = appSettings.plSort || 'hardest';
  $('#plProgressSort').value = appSettings.plProgressSort || 'run';
  $('#followMinsSelect').value = String(Number.isFinite(appSettings.followMins) ? appSettings.followMins : 2);
  const dpNow = Number.isFinite(appSettings.dateDp) ? appSettings.dateDp : 2;
  $('#dateDpSlider').value = dpNow;
  $('#dateDpOut').textContent = `${dpNow} dp`;
  $('#favSortBy').value = appSettings.favSort || 'category';
  $('#navNoTitlebar').hidden = document.body.classList.contains('top-bar-capable');
  $('#themeAuto').checked = !!appSettings.themeAuto;
  renderToolPicker();
  refreshLevelTools();
  applyTheme(themeToApply());
  if (document.body.classList.contains('top-bar-capable')) {
    $('#navTopWrap').hidden = false;
    $('#navTopToggle').checked = !!appSettings.navTop;
    $('#navMenuToggle').checked = !!appSettings.navMenu;
    $('#navCompactSelect').value = appSettings.navCompact || 'off';
  }
  applyNavPlacement();
  if (window.applySettingsFolds) window.applySettingsFolds();
  document.documentElement.classList.remove('booting');
}

// goes up only when SONG info is refreshed on purpose (the Refresh popup in the Demon List); a song name is looked up
// again only if this went up since it was last looked up. Refreshing level info never touches it.
let refreshEpoch = 0;
function wireRefreshButton(id, fn) {
  const btn = document.getElementById(id);
  if (!btn) return;
  btn.addEventListener('click', async () => {
    btn.classList.add('spinning');
    try { await fn(); } finally { setTimeout(() => btn.classList.remove('spinning'), 500); }
  });
}
// ---------------------------------------------------------------------------
// Classic / Platformer
// Two separate lists (AREDL "classic", AREPL "platformer") live in one app. Each has its own level list and
// completions; every tab that can show either has a dropdown, and every dropdown starts on Classic.
// state.levels / completedIds / completionField always mean "the Demon List tab's current list".
// ---------------------------------------------------------------------------
const MODES = ['classic', 'platformer'];
const modeLabel = (m) => (m === 'platformer' ? 'Platformer' : 'Classic');
const modeStore = Object.fromEntries(MODES.map(m => [m, { levels: [], completedIds: new Set(), completionField: null, loaded: false, loading: null }]));
const tabModes = { list: 'classic', favourites: 'all', followed: 'classic', personal: 'classic', profile: 'classic', submissions: 'all', changelog: 'classic', leaderboard: 'classic', packs: 'classic' }; // 'all' = both lists together (only Favourites and Submissions offer it)
const levelsOf = (mode) => modeStore[mode || 'classic'].levels;
// A level by its id. It was a search through the whole list every time, and screens that show many levels (favourites, profiles, records) asked for each one;
// now the ids are indexed once per list (rebuilt when the list is replaced or changes length).
const levelIndexByMode = {};
function levelOf(mode, levelId) {
  const list = levelsOf(mode), key = mode || 'classic';
  let c = levelIndexByMode[key];
  if (!c || c.list !== list || c.len !== list.length) {
    const map = new Map();
    for (const l of list) { const k = String(l.level_id); if (!map.has(k)) map.set(k, l); }
    c = levelIndexByMode[key] = { list, len: list.length, map };
  }
  return c.map.get(String(levelId));
}
const anyLevel = (levelId) => levelOf('classic', levelId) || levelOf('platformer', levelId); // a level id only ever belongs to one list
const modeOfLevel = (l) => (l && (l._mode || l.mode)) || 'classic';
function tagMode(levels, mode) { // remember which list a level came from, without it showing up in JSON dumps
  levels.forEach(l => Object.defineProperty(l, '_mode', { value: mode, enumerable: false, configurable: true }));
  return levels;
}

const state = {
  filtered: [], openId: null,
  signedIn: false,
  changelogLoaded: false, notifLoaded: false, submissionsLoaded: false,
};
Object.defineProperties(state, {
  levels:          { get: () => modeStore[tabModes.list].levels,          set: (v) => { modeStore[tabModes.list].levels = v; } },
  completedIds:    { get: () => modeStore[tabModes.list].completedIds,    set: (v) => { modeStore[tabModes.list].completedIds = v; } },
  completionField: { get: () => modeStore[tabModes.list].completionField, set: (v) => { modeStore[tabModes.list].completionField = v; } },
});

// ---------------------------------------------------------------------------
// Auth / sign-in
//
// There's no confirmed "who am I" endpoint, so sign-in only verifies the key
// (against /users/@me/notifications, which is confirmed to require auth) and
// stores it. Per-user data comes from two places instead:
//   - completed levels: the /aredl/levels/ endpoint itself returns extra
//     fields when called with auth - see extractCompletedFromLevels() below.
//   - "my profile": a best-effort guess (getMyProfile in main.js), with a
//     manual fallback if the guess doesn't resolve.
// ---------------------------------------------------------------------------
async function refreshAuthStatus() {
  const status = await window.aredl.authStatus();
  state.signedIn = status.signedIn;
  $('#signinStatus').textContent = state.signedIn ? 'Signed in' : 'Not signed in';
  $('#signInBtn').hidden = state.signedIn;
  $('#signOutBtn').hidden = !state.signedIn;
  $('#apiKeyInput').hidden = state.signedIn;
  $('#completedFilterWrap').hidden = !state.signedIn;
}

const KNOWN_LEVEL_FIELDS = new Set([
  'id', 'name', 'position', 'publisher_id', 'points', 'status', 'requires_raw_footage',
  'level_id', 'two_player', 'tags', 'description', 'song', 'edel_enjoyment',
  'is_edel_pending', 'gddl_tier', 'nlw_tier',
]);

// Auth-fetched /aredl/levels/ responses include extra per-user fields not
// present in the public response. We don't know the exact field name, so we
// detect it: look at fields beyond the known public schema, and treat either
// an all-boolean field, or a field that's sometimes null/sometimes not, as
// the completion indicator.
function extractCompleted(levels, store) {
  store.completedIds = new Set();
  store.completionField = null;
  if (!state.signedIn || !levels.length) return;

  const sample = levels.slice(0, 30);
  const extraKeys = new Set();
  sample.forEach(l => Object.keys(l).forEach(k => { if (!KNOWN_LEVEL_FIELDS.has(k)) extraKeys.add(k); }));
  if (!extraKeys.size) return;

  for (const key of extraKeys) {
    const values = sample.map(l => l[key]);
    if (values.every(v => typeof v === 'boolean')) {
      store.completionField = key;
      levels.forEach(l => { if (l[key]) store.completedIds.add(String(l.level_id)); });
      return;
    }
  }
  for (const key of extraKeys) {
    const values = sample.map(l => l[key]);
    const hasNull = values.some(v => v === null || v === undefined);
    const hasNonNull = values.some(v => v !== null && v !== undefined);
    if (hasNull && hasNonNull) {
      store.completionField = key;
      levels.forEach(l => { if (l[key] != null) store.completedIds.add(String(l.level_id)); });
      return;
    }
  }
}


function setModeLevels(mode, data) {
  const st = modeStore[mode];
  st.levels = tagMode(data, mode);
  st.loaded = true;
  extractCompleted(data, st);
}
// Load a list in the background (for tabs that need the other list's levels without showing it).
function ensureLevels(mode) {
  const st = modeStore[mode];
  if (st.loaded) return Promise.resolve(st.levels);
  if (!st.loading) {
    st.loading = window.aredl.getLevels(mode)
      .then(data => { if (Array.isArray(data) && data.length) setModeLevels(mode, data); return st.levels; })
      .catch(() => st.levels)
      .finally(() => { st.loading = null; });
  }
  return st.loading;
}
// After signing in or out, completions differ: refetch whichever list isn't the one on screen.
function reloadOtherLists() {
  MODES.filter(m => m !== tabModes.list).forEach(m => { modeStore[m].loaded = false; ensureLevels(m).then(() => { renderFavourites(); renderFollowed(); renderPersonal(); }); });
}

$('#apiKeyInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#signInBtn').click(); });
let signingIn = false;
$('#signInBtn').addEventListener('click', async () => {
  if (signingIn) return;
  signingIn = true;
  const key = $('#apiKeyInput').value;
  const msg = $('#signinMsg');
  msg.textContent = 'Verifying…';
  msg.className = 'msg';
  try {
    await window.aredl.signIn(key);
    msg.textContent = 'Signed in successfully.';
    msg.className = 'msg ok';
    $('#apiKeyInput').value = '';
    await refreshAuthStatus();
    await loadLevels(); // refetch with auth so completion fields come through
    reloadOtherLists();
  } catch (err) {
    msg.textContent = errMsg(err) || 'Sign in failed.';
    msg.className = 'msg err';
  } finally {
    signingIn = false;
  }
});

$('#signOutBtn').addEventListener('click', async () => {
  await window.aredl.signOut();
  await refreshAuthStatus();
  await loadLevels();
  reloadOtherLists();
});

// ---------------------------------------------------------------------------
// API request log
// ---------------------------------------------------------------------------
let apiLogListsDirty = true; // the request log lists need drawing again
let apiLog = [];   // requests to api.aredl.net
let miscLog = [];  // everything else the app contacts (song names...)

// The request log lives in Settings › Advanced: nothing of it is drawn while that is switched off (it used to be built in full for nothing).
const requestLogShown = () => appSettings.showAdvanced === true;
let apiLogFull = true; // the lists are drawn from scratch (otherwise only the requests that arrived since are added)
let logSeq = 0;
const logDrawn = { api: 0, misc: 0 };
const setHtmlIfChanged = (box, html) => { if (box.dataset.html !== html) { box.dataset.html = html; box.innerHTML = html; } }; // (an unchanged block is left alone, so nothing is laid out again)

// keep the requests/min figure moving while Settings is open and the log is showing
setInterval(() => {
  const tab = document.getElementById('tab-settings');
  if (tab && tab.classList.contains('active') && !document.hidden && requestLogShown()) renderApiLog();
}, 5000);

// A level written in a URL (its game id, an internal id, or a game id with _2p) -> its name.
// (the log asks this for every row, so the lookups come from an index that is rebuilt only when a level list changes)
let nameIndex = null;
function levelIndex() {
  const lists = ['classic', 'platformer'].map(m => { try { return levelsOf(m); } catch { return []; } });
  const stamp = lists.map(l => `${l.length}`).join('/');
  if (nameIndex && nameIndex.lists[0] === lists[0] && nameIndex.lists[1] === lists[1] && nameIndex.stamp === stamp) return nameIndex;
  const byRef = new Map(), songs = new Map();
  lists.forEach(list => list.forEach(l => {
    if (l.level_id != null && !byRef.has(String(l.level_id))) byRef.set(String(l.level_id), l);
    if (l.id != null && !byRef.has(String(l.id))) byRef.set(String(l.id), l);
    if (l.song != null) { const k = String(l.song); if (!songs.has(k)) songs.set(k, new Set()); songs.get(k).add(l.name); }
  }));
  nameIndex = { lists, stamp, byRef, songs };
  return nameIndex;
}
function levelNameFromRef(ref) {
  let raw = String(ref);
  try { raw = decodeURIComponent(raw); } catch { /* keep it as written */ }
  const two = /_2p$/i.test(raw), id = raw.replace(/_2p$/i, '');
  const l = levelIndex().byRef.get(id);
  return l ? `${l.name}${two ? ' (2P)' : ''}` : `level ${id}`;
}
// A song id -> the levels that use it ("Level A", "Level A and Level B", "Level A and 3 more").
function levelNamesForSong(songId) {
  const names = [...(levelIndex().songs.get(String(songId)) || [])];
  if (!names.length) return '';
  return names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names[0]} and ${names.length - 1} more`;
}

// Plain-English reason for a request, worked out from its URL (using the already-loaded lists for names).
function describeRequest(url, method) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const p = u.pathname.replace(/^\/v2\/api/, '').replace(/\/+$/, '');
  const q = u.searchParams;
  const nameOf = levelNameFromRef;
  const page = q.get('page') ? ` (page ${q.get('page')})` : '';
  let m;
  const list = /^\/arepl\//.test(p) ? 'platformer ' : '';
  if (/^\/(?:aredl|arepl)\/levels$/.test(p)) return `Loaded the ${list}level list`;
  if ((m = p.match(/^\/(?:aredl|arepl)\/levels\/([^/]+)\/records$/))) return `Loaded ${nameOf(m[1])} records${page}`;
  if ((m = p.match(/^\/(?:aredl|arepl)\/levels\/([^/]+)\/history$/))) return `Loaded ${nameOf(m[1])} position history`;
  if ((m = p.match(/^\/(?:aredl|arepl)\/levels\/([^/]+)\/custom-copies$/))) return `Loaded ${nameOf(m[1])} custom copies`;
  if ((m = p.match(/^\/(?:aredl|arepl)\/levels\/([^/]+)\/packs$/))) return `Loaded the packs ${nameOf(m[1])} is in`;
  if ((m = p.match(/^\/(?:aredl|arepl)\/levels\/([^/]+)\/creators$/))) return `Loaded ${nameOf(m[1])} creators`;
  if ((m = p.match(/^\/(?:aredl|arepl)\/levels\/([^/]+)$/))) return `Loaded ${nameOf(m[1])}`;
  if (/^\/(?:aredl|arepl)\/changelog$/.test(p)) return `Loaded the ${list}changelog${page}`;
  if (/^\/(?:aredl|arepl)\/leaderboard\/countries$/.test(p)) return `Loaded the ${list}countries leaderboard${page}`;
  if (/^\/(?:aredl|arepl)\/leaderboard$/.test(p)) {
    const by = { RawPoints: 'raw points', ExtremeCount: 'extreme count', Hardest: 'hardest level' }[q.get('order')];
    const cc = q.get('country_filter');
    let cn = ''; try { cn = cc ? countryName(cc) : ''; } catch { /* the country names are not loaded yet */ }
    return `Loaded the ${list}leaderboard${by ? ` sorted by ${by}` : ''}${cc ? ` for ${cn || `country ${cc}`}` : ''}${page}`;
  }
  if (/^\/(?:aredl|arepl)\/profile\/country\//.test(p)) return `Loaded a ${list}country`; // (before the general profile line below)
  if (method === 'POST' && /^\/(?:aredl|arepl)\/submissions$/.test(p)) return `Submitted a ${list}record`;
  if (/^\/(?:aredl|arepl)\/submissions\/queue$/.test(p)) return `Loaded the ${list}submission queue size`;
  if (/^\/(?:aredl|arepl)\/submissions\/@me$/.test(p)) return 'Loaded your submissions';
  if (/^\/(?:aredl|arepl)\/submissions\/[^/]+\/queue$/.test(p)) return 'Loaded a submission’s queue position';
  if (/^\/(?:aredl|arepl)\/profile\//.test(p)) return 'Loaded a profile';
  if (/notifications/.test(p)) return 'Loaded your notifications';
  if (/@me/.test(p)) return 'Checked your account';
  return `Loaded ${p || '/'}`;
}

// Plain-English reason for a request that isn't to the AREDL API. One about a song says which level it is for, one about a level picture names the level.
function describeMisc(e) {
  let text = e.what;
  if (!text) { try { text = `Contacted ${new URL(e.url).hostname}`; } catch { return 'Request'; } }
  let m;
  if ((m = text.match(/song (\d+)/))) { const lv = levelNamesForSong(m[1]); if (lv) text = text.replace(`song ${m[1]}`, `song ${m[1]} (${lv})`); }
  if ((m = text.match(/level (\d+) details/))) { const nm = levelNameFromRef(m[1]); if (!/^level /.test(nm)) text = text.replace(`level ${m[1]} details`, `${nm} details`); }
  if (/^AREDL level picture/.test(text) && (m = String(e.url).match(/\/(?:levels|cards|full|thumbs?)\/([^/.?]+)\.[a-z]+/i))) {
    const nm = levelNameFromRef(m[1]);
    if (!/^level /.test(nm)) text = `AREDL level picture · ${nm}`;
  }
  return text;
}

// ---- Where each request goes, and what its service says about limits (only what the services publish; "Not published" otherwise) ----
const LOG_PLACES = [
  { id: 'aredl', name: 'AREDL API', hosts: ['api.aredl.net'], limit: null, note: 'Not published' },
  { id: 'pics', name: 'Level pictures (GitHub)', hosts: ['raw.githubusercontent.com'], limit: null, note: 'Not published' },
  { id: 'newgrounds', name: 'Newgrounds', hosts: ['www.newgrounds.com', 'newgrounds.com'], limit: null, note: 'Not published' },
  { id: 'gd', name: 'Geometry Dash server', hosts: ['www.boomlings.com', 'boomlings.com'], limit: null, note: 'Not published' },
  { id: 'youtube', name: 'YouTube search', hosts: ['www.youtube.com', 'youtube.com'], limit: null, note: 'Not published' },
  { id: 'ytpics', name: 'YouTube thumbnails', hosts: ['img.youtube.com'], limit: null, note: 'Not published' },
  { id: 'flags', name: 'Country flags', hosts: ['flagcdn.com'], limit: null, note: 'Not published' },
  { id: 'discord', name: 'Discord webhook', hosts: ['discord.com'], limit: null, note: 'Not published' },
  { id: 'google', name: 'Google Drive sync', hosts: ['www.googleapis.com', 'oauth2.googleapis.com', 'accounts.google.com'], limit: { count: 12000, ms: 60000, unit: 'minute' }, note: '12,000 per minute' },
  { id: 'github', name: 'GitHub (updates)', hosts: ['api.github.com', 'github.com'], limit: { count: 60, ms: 3600000, unit: 'hour', onlyHost: 'api.github.com' }, note: '60 per hour' },
];
const placeCache = new Map(); // address -> place (the log is looked through often; parsing every address again each time was slow)
function placeOf(e) {
  const hit = placeCache.get(e.url);
  if (hit) return hit;
  let host = '';
  try { host = new URL(e.url).hostname; } catch { /* no url */ }
  const place = LOG_PLACES.find(p => p.hosts.includes(host)) || { id: `host:${host}`, name: host || 'Other', hosts: [host], limit: null, note: 'Not published' };
  if (placeCache.size > 3000) placeCache.clear();
  placeCache.set(e.url, place);
  return place;
}

// When a place answers 429 (too many requests), the number of its requests that went through in that period (a minute, or the place's own published period) is kept as its limit.
// It is saved (appSettings.rateLimitHits) until it is cleared, and replaced when a later 429 finds a higher or lower number.
// The most requests in a minute that went through without a 429, per place, kept between sessions (appSettings.rateLimitPeaks; stays on this computer).
function ratePeaks() {
  const h = appSettings.rateLimitPeaks;
  return h && typeof h === 'object' && !Array.isArray(h) ? h : {};
}
function rateHits() {
  const h = appSettings.rateLimitHits;
  return h && typeof h === 'object' && !Array.isArray(h) ? h : {};
}
function learnRateLimit(entry, all) {
  if (!entry || entry.status !== 429) return;
  const t = new Date(entry.timestamp).getTime();
  if (!Number.isFinite(t)) return;
  const p = placeOf(entry);
  const prev = rateHits()[p.id];
  if (prev && prev.at >= t) return; // this answer has been counted already
  const win = p.limit ? p.limit.ms : 60000;
  const hostOf = (e) => { try { return new URL(e.url).hostname; } catch { return ''; } };
  const count = all.filter(e => e !== entry && e.status !== 429 && placeOf(e).id === p.id
    && t - new Date(e.timestamp).getTime() >= 0 && t - new Date(e.timestamp).getTime() <= win
    && (!p.limit || !p.limit.onlyHost || hostOf(e) === p.limit.onlyHost)).length;
  if (count < 1) return; // nothing went through before it, so there is no number to keep
  const next = Object.assign({}, rateHits(), { [p.id]: { count, unit: p.limit ? p.limit.unit : 'minute', at: t } });
  setSetting('rateLimitHits', next);
}

function logRowHtml(e, reason) {
  return `<div class="api-log-row ${e.ok ? '' : 'err'}">
        <span class="api-log-time">${escapeHtml(new Date(e.timestamp).toLocaleTimeString())}</span>
        <span class="api-log-status">${escapeHtml(e.status ?? 'ERR')}</span>
        <span class="api-log-body">
          <span class="api-log-reason">${escapeHtml(reason)}</span>
          ${e.detail ? `<span class="api-log-detail">${escapeHtml(e.detail)}</span>` : ''}
          <span class="api-log-url">${escapeHtml(e.url)}</span>
        </span>
      </div>`;
}
const failedCount = (list) => list.filter(e => !e.ok).length;

// the most requests in a minute that went through, per place, kept between sessions: updated when Settings opens even while the log is not showing
function updateRatePeaks(all, ts) {
  const hits = rateHits(), peaks = ratePeaks(), newPeaks = {};
  LOG_PLACES.forEach(p => {
    if (p.limit || hits[p.id]) return;
    const mine = all.filter(e => placeOf(e).id === p.id);
    if (!mine.length || mine.some(e => e.rlLimit != null)) return;
    const sess = Pure.peakPerMinute(mine, ts), kept = peaks[p.id] && Number.isFinite(peaks[p.id].count) ? peaks[p.id].count : 0;
    if (sess > kept) newPeaks[p.id] = { count: sess, at: Date.now() };
  });
  if (Object.keys(newPeaks).length) setSetting('rateLimitPeaks', Object.assign({}, peaks, newPeaks));
}
function renderApiLog() {
  const now = Date.now();
  const ts = (e) => (e._t !== undefined ? e._t : (e._t = new Date(e.timestamp).getTime()));
  const all = apiLog.concat(miscLog); // the figures on the top card count both logs together
  if (!requestLogShown()) { apiLogListsDirty = true; apiLogFull = true; return; }
  const rate = document.getElementById('apiRate');
  const byPlace = appSettings.logByPlace === true;
  const stat = (list) => ({
    min: list.filter(e => now - ts(e) <= 60000).length,
    avg5: list.filter(e => now - ts(e) <= 300000).length / 5,
    total: list.length,
    limited: list.filter(e => e.status === 429).length,
  });
  if (rate) {
    if (!byPlace) {
      const t = stat(all);
      setHtmlIfChanged(rate, `<span class="rate-pill strong">${t.min} requests/min</span>
        <span class="rate-pill">${t.avg5.toFixed(1)}/min avg (5 min)</span>
        <span class="rate-pill">${t.total} this session</span>
        ${t.limited ? `<span class="rate-pill warn">${t.limited} rate-limited (429)</span>` : ''}`);
    } else {
      const groups = new Map();
      all.forEach(e => { const p = placeOf(e); if (!groups.has(p.id)) groups.set(p.id, { place: p, list: [] }); groups.get(p.id).list.push(e); });
      setHtmlIfChanged(rate, groups.size ? [...groups.values()].sort((a, b) => b.list.length - a.list.length).map(({ place, list }) => {
        const t = stat(list);
        return `<div class="rate-place${t.limited ? ' warn' : ''}"><span class="rate-place-name">${escapeHtml(place.name)}</span>
          <span class="rate-place-now"><b>${t.min}</b>/min</span>
          <span class="rate-place-sub">${t.avg5.toFixed(1)}/min avg · ${t.total} this session${t.limited ? ` · ${t.limited} rate-limited` : ''}</span></div>`;
      }).join('') : '<span class="dim">No requests yet.</span>');
    }
  }
  renderRateLimits(all, now, ts);
  const sum = (list) => `${list.length} this session${failedCount(list) ? ` · ${failedCount(list)} failed` : ''}`;
  const capA = document.getElementById('apiLogCount'), capM = document.getElementById('miscLogCount');
  if (capA) capA.textContent = sum(apiLog);
  if (capM) capM.textContent = sum(miscLog);
  if (!apiLogListsDirty) return; // (the figures above are redrawn now and then; the lists only when a request was added)
  const full = apiLogFull;
  apiLogListsDirty = false; apiLogFull = false;
  drawLogList($('#apiLogList'), apiLog, 'api', full, e => describeRequest(e.url, e.method) || 'Request', '<div class="dim">No requests yet.</div>');
  drawLogList($('#miscLogList'), miscLog, 'misc', full, describeMisc, '<div class="dim">Nothing yet. Game server lookups, song names, YouTube searches and thumbnails, and level pictures show up here.</div>');
}
// One of the two lists. Drawn from scratch when asked (opening Settings, switching the log on); otherwise only the requests that arrived since are put on top.
function drawLogList(box, list, key, full, describe, emptyHtml) {
  const rows = (entries) => entries.map(e => logRowHtml(e, describe(e))).join('');
  if (full || !list.length || !box.querySelector('.api-log-row')) {
    box.innerHTML = list.length ? rows(list.slice().reverse()) : emptyHtml;
  } else {
    const fresh = list.filter(e => e._n > logDrawn[key]);
    if (!fresh.length) return;
    box.insertAdjacentHTML('afterbegin', rows(fresh.reverse()));
    while (box.children.length > list.length) box.lastElementChild.remove();
  }
  logDrawn[key] = list.length ? list[list.length - 1]._n || 0 : 0;
}

// The note under the figures: each place the app contacts, the limit its service publishes (or the one found by hitting it), and this app's current rate against it.
function renderRateLimits(all, now, ts) {
  const box = document.getElementById('rateLimits');
  if (!box) return;
  const places = LOG_PLACES.slice();
  all.forEach(e => { const p = placeOf(e); if (!places.some(x => x.id === p.id)) places.push(p); });
  const hits = rateHits();
  const peaks = ratePeaks(), newPeaks = {};
  const hostOf = (e) => { try { return new URL(e.url).hostname; } catch { return ''; } };
  const rows = places.map(p => {
    const mine = all.filter(e => placeOf(e).id === p.id);
    const perMin = mine.filter(e => now - ts(e) <= 60000).length;
    const hit = hits[p.id] && Number.isFinite(hits[p.id].count) ? hits[p.id] : null;
    // a limit found by hitting it replaces the published one (or "Not published") for that place
    const eff = hit ? { count: hit.count, unit: hit.unit === 'hour' ? 'hour' : 'minute', ms: hit.unit === 'hour' ? 3600000 : 60000, onlyHost: p.limit && p.limit.onlyHost } : p.limit;
    let limitText = p.note, limitSub = '', usage = '', orange = !!hit;
    if (hit) {
      limitText = `${eff.count.toLocaleString()} per ${eff.unit}`;
      limitSub = `Found by hitting the limit · ${new Date(hit.at).toLocaleString()}`;
    }
    if (eff) {
      const counted = mine.filter(e => now - ts(e) <= eff.ms && (!eff.onlyHost || hostOf(e) === eff.onlyHost));
      usage = `${counted.length} of ${eff.count.toLocaleString()} this ${eff.unit}`;
    } else {
      // no published figure: show what the server itself reported with its latest answer, if it sent one
      const seen = mine.slice().reverse().find(e => e.rlLimit != null);
      if (seen) { limitText = `${seen.rlLimit.toLocaleString()} (reported by the server)`; usage = seen.rlRemaining != null ? `${seen.rlRemaining.toLocaleString()} left at ${new Date(seen.timestamp).toLocaleTimeString()}` : ''; }
      else {
        // no limit found: it is above the most requests that went through in a minute so far (a dash while there are none)
        const sess = Pure.peakPerMinute(mine, ts), kept = peaks[p.id] && Number.isFinite(peaks[p.id].count) ? peaks[p.id].count : 0;
        if (sess > kept) newPeaks[p.id] = { count: sess, at: Date.now() };
        const peak = Math.max(sess, kept);
        limitText = peak ? `>${peak.toLocaleString()}` : '—';
        limitSub = peak ? 'Not hit yet' : '';
        orange = true;
      }
    }
    const waited = mine.slice().reverse().find(e => e.status === 429 && e.retryAfter != null);
    return `<div class="rl-row${mine.length ? '' : ' idle'}">
      <span class="rl-name">${escapeHtml(p.name)}</span>
      <span class="rl-limit${orange ? ' found' : ''}">${escapeHtml(limitText)}${limitSub ? `<small>${escapeHtml(limitSub)}</small>` : ''}</span>
      <span class="rl-now"><b>${perMin}</b>/min${usage ? ` · ${escapeHtml(usage)}` : ''}${waited ? ` · asked to wait ${waited.retryAfter}s` : ''}</span>
    </div>`;
  }).join('');
  if (Object.keys(newPeaks).length) setSetting('rateLimitPeaks', Object.assign({}, peaks, newPeaks));
  const any = Object.keys(hits).length > 0 || Object.keys(peaks).length > 0 || Object.keys(newPeaks).length > 0;
  setHtmlIfChanged(box, `<div class="rl-titlebar"><div class="rl-title">Rate limits</div>
      <button type="button" class="btn btn-ghost small-btn" data-rl-clear data-tip="Forget the limits found by hitting them"${any ? '' : ' disabled'}>Clear found limits</button></div>
    <div class="rl-head"><span>Place</span><span>Limit</span><span>This app now</span></div>${rows}
    <div class="rl-key"><i></i><span>Orange: a limit found by using the app. A number is what went through in that period when the place answered 429 (too many requests); “>” is the most that went through in a minute so far without one (kept between sessions); a dash means no requests yet. They stay on this computer until cleared; a found number also changes with a later 429.</span></div>
    <p class="dim rl-foot">Only limits the services publish are listed otherwise: Google Drive’s and GitHub’s. The AREDL API, Newgrounds, YouTube and the game server don’t publish one, so the app keeps its own requests few and spaced out. “Reported by the server” shows a limit a response itself declared.</p>`);
}
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-rl-clear]');
  if (!btn || btn.disabled) return;
  setSetting('rateLimitHits', {});
  setSetting('rateLimitPeaks', {});
  renderApiLog();
});

async function loadApiLog() {
  const all = await window.aredl.getRequestLog();
  apiLog = all.filter(e => e.kind !== 'misc');
  miscLog = all.filter(e => e.kind === 'misc');
  all.forEach(e => { e._n = ++logSeq; });
  all.filter(e => e.status === 429).sort((x, y) => new Date(x.timestamp) - new Date(y.timestamp)).forEach(e => learnRateLimit(e, all));
  apiLogListsDirty = true; apiLogFull = true;
  if (requestLogShown()) renderApiLog();
  else updateRatePeaks(all, (e) => new Date(e.timestamp).getTime());
}
window.aredl.onNewRequestLog((entry) => {
  const target = entry.kind === 'misc' ? miscLog : apiLog;
  entry._n = ++logSeq;
  target.push(entry);
  if (target.length > 500) target.shift();
  if (entry.status === 429) learnRateLimit(entry, apiLog.concat(miscLog));
  apiLogListsDirty = true;
  scheduleApiLogRender();
});
// A request arrived: the log is drawn again only while Settings is open, and at most a few times a second (it used to be redrawn in full
// for every request, wherever the person was). Opening Settings draws it from scratch (loadApiLog).
let apiLogTimer = 0;
function scheduleApiLogRender() {
  const tab = document.getElementById('tab-settings');
  if (!tab || !tab.classList.contains('active') || apiLogTimer || !requestLogShown()) return;
  apiLogTimer = setTimeout(() => { apiLogTimer = 0; renderApiLog(); }, 1000);
}

// ---------------------------------------------------------------------------
// Demon list
// ---------------------------------------------------------------------------
async function loadLevels() {
  const mode = tabModes.list;
  const stateEl = $('#listState');
  holdUntilLoaded(stateEl);
  stateEl.style.display = 'block';
  stateEl.className = 'state';
  stateEl.innerHTML = '<div class="spinner"></div>Fetching live data…';
  $('#countLabel').textContent = 'Loading…';
  let liveDone = false;
  try {
    const live = window.aredl.getLevels(mode); // start the real request first...
    if (!state.levels.length && window.aredl.getCachedLevels) {
      // ...and meanwhile show the list saved last time, so the app is usable straight away
      window.aredl.getCachedLevels(mode).then(saved => {
        if (liveDone || mode !== tabModes.list || !Array.isArray(saved) || !saved.length) return;
        setModeLevels(mode, saved);
        populateStatusFilter(saved);
        renderTagFilterPanel();
        applyFilters();
        $('#countLabel').textContent += ' · updating…';
      }).catch(() => {});
    }
    const data = await live;
    liveDone = true;
    if (!Array.isArray(data) || !data.length) throw new Error('Empty response');
    setModeLevels(mode, data);
    if (mode !== tabModes.list) return; // you switched lists while this loaded: it's stored, nothing to draw
    populateStatusFilter(data);
    renderTagFilterPanel();
    applyFilters();
    $('#listRawZone').innerHTML = `${rawDetails(`Full API response (${data.length.toLocaleString()} levels)`, data)}`;
  } catch (err) {
    liveDone = true;
    if (mode !== tabModes.list) return;
    if (state.levels.length) { // offline, but the saved list is on screen: keep it
      stateEl.style.display = 'none';
      $('#countLabel').textContent = $('#countLabel').textContent.replace(' · updating…', '') + ' · offline, showing the last saved list';
      return;
    }
    stateEl.className = 'state error';
    stateEl.innerHTML = `Couldn't load the list (${escapeHtml(errMsg(err))}). <button class="linklike" id="retryList">Retry</button>`;
    $('#countLabel').textContent = 'Failed to load';
    document.getElementById('retryList')?.addEventListener('click', loadLevels);
  }
}

// Switch the Demon List tab between the classic and platformer lists.
async function switchListMode(mode) {
  if (!MODES.includes(mode)) return;
  $('#listMode').value = mode;
  if (mode === tabModes.list) return;
  abortRecords();
  tabModes.list = mode;
  // nothing from the other list stays selected
  state.selectedId = null; state.detailLoaded = null; state.multiShownId = null; state.multiViewId = null;
  state.multi.clear();
  multiRecordsCache.clear(); multiHistoryCache.clear();
  state.tagFilters = {}; state.edelMin = state.edelMax = null; state.extra = Pure.cleanExtra(null); if (window.fx) { fx.syncEdelInputs(); fx.syncExtraInputs(); } updateTagFilterCount();
  $('#recordsCol').hidden = true;
  $('#detailInner').innerHTML = '<div class="detail-placeholder">Select a level on the left to see its details.</div>';
  markRangeCards();
  const st = modeStore[mode];
  if (st.loaded && st.levels.length) {
    populateStatusFilter(st.levels);
    renderTagFilterPanel();
    applyFilters();
    $('#listRawZone').innerHTML = '';
    $('#listState').style.display = 'none';
  } else {
    $('#listLayout').hidden = true;
    await loadLevels();
  }
  pushNavState();
}
$('#listMode').addEventListener('change', () => switchListMode($('#listMode').value));

function populateStatusFilter(data) {
  const statuses = [...new Set(data.map(l => l.status).filter(Boolean))];
  const previous = $('#statusFilter').value; // keep what you picked when the list reloads
  $('#statusFilter').innerHTML = `<option value="__all__">All statuses</option>` +
    statuses.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
  $('#statusFilter').value = statuses.includes(previous) ? previous : '__all__'; // starts on All statuses
}

// Search syntax (also explained in the "i" popup next to the search box):
//   text            contains, in the name / tags / description
//   "name"          the whole level name must equal it (capitals ignored)
//   a || b          either part
//   id:123  song:123  tag:wave  tag:"high cps"  pos:50  pos:1-75  pos:>150  status:extended
//   points:>=300  edel:60-90  edel:none  edel:pending  gddl:20-25  nlw:text  2p:yes  raw:no  fav:yes  followed:no  desc:text
//                   filters - everything in one `||` part must match (filters AND text)
// An unclosed quote (still typing) is treated as plain text.
const SEARCH_FILTER_RE = /\b(id|song|tag|pos|status|points|edel|gddl|nlw|2p|raw|favourite|favorite|fav|followed|follow|desc)\s*:\s*("[^"]*"|\S+)/gi;
function searchTerms(raw) {
  return String(raw).replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'").split('||').map(piece => {
    const filters = [];
    const rest = piece.replace(SEARCH_FILTER_RE, (_m, key, val) => {
      filters.push({ key: key.toLowerCase(), val: val.replace(/^"|"$/g, '').trim().toLowerCase() });
      return ' ';
    }).trim();
    let text = '', exact = false, nameHas = false;
    if (rest.length >= 2 && rest.startsWith('"') && rest.endsWith('"')) {
      text = rest.slice(1, -1).trim().toLowerCase();
      exact = !!text;
    } else if (rest.length >= 2 && rest.startsWith("'") && rest.endsWith("'")) {
      text = rest.slice(1, -1).trim().toLowerCase();
      nameHas = !!text;
    } else {
      text = rest.replace(/["]/g, '').trim().toLowerCase();
    }
    return (text || filters.length) ? { text, exact, nameHas, filters } : null;
  }).filter(Boolean);
}
// Plain text matching (used by the records search, which has no filters).
function matchesAnyTerm(haystack, terms, exactValue = haystack) {
  return terms.some(t => t.text && (t.exact ? exactValue.trim() === t.text : t.nameHas ? exactValue.includes(t.text) : haystack.includes(t.text)));
}

function levelFilterOk(l, f) {
  const v = f.val;
  if (!v) return true;
  switch (f.key) {
    case 'id': return String(l.level_id ?? '').includes(v);
    case 'song': return l.song != null && (/^\d+$/.test(v) ? String(l.song).includes(v) : songLabelOf(l.song).toLowerCase().includes(v)); // a number = song ID; words = the song's name / artist (if known)
    case 'tag': return (l.tags || []).some(t => String(t).toLowerCase().includes(v));
    case 'status': {
      const st = String(l.status || '').toLowerCase();
      const p = l.position;
      if (v === 'main' || v === 'mainlist') return st === 'mainlist' && (p == null || p <= 150);
      if (v.startsWith('ext')) return st === 'mainlist' && p != null && p > 150;
      return st.includes(v.replace(/\s+/g, ''));
    }
    case 'pos': {
      const m = v.match(/^(<=|>=|<|>)?\s*(\d+)(?:\s*-\s*(\d+))?$/);
      if (!m || l.position == null) return false;
      const p = l.position;
      if (m[3]) return p >= +m[2] && p <= +m[3];
      const n = +m[2];
      switch (m[1]) { case '<': return p < n; case '<=': return p <= n; case '>': return p > n; case '>=': return p >= n; default: return p === n; }
    }
    case 'points': return Pure.matchRange(l.points == null ? null : l.points / 10, v) === true; // the list shows the API's points divided by 10
    case 'edel':
      if (v === 'none' || v === 'unrated') return l.edel_enjoyment == null && l.is_edel_pending !== true;
      if (v === 'pending') return l.is_edel_pending === true;
      return Pure.matchRange(l.edel_enjoyment, v) === true;
    case 'gddl': return Pure.matchRange(l.gddl_tier === '' ? null : l.gddl_tier, v) === true;
    case 'nlw': return String(l.nlw_tier || '').toLowerCase().includes(v);
    case '2p': { const b = yesNoOf(v); return b != null && (l.two_player === true) === b; }
    case 'raw': { const b = yesNoOf(v); return b != null && (l.requires_raw_footage === true) === b; }
    case 'fav': case 'favourite': case 'favorite': { const b = yesNoOf(v); return b != null && isFavourite(l.level_id) === b; }
    case 'follow': case 'followed': { const b = yesNoOf(v); return b != null && isFollowing(l.level_id) === b; }
    case 'desc': return String(l.description || '').toLowerCase().includes(v);
    default: return true;
  }
}
const yesNoOf = (v) => (/^(y|yes|true|1)$/.test(v) ? true : /^(n|no|false|0)$/.test(v) ? false : null);
// Song names the app already knows (looked up from the song menu, or in bulk from Settings): id -> { name, artist }
const songNames = new Map();
let songVersion = 0; // goes up whenever a song becomes known, so cached search text is rebuilt
// The game's own songs (https://boomlings.dev/reference/songs), by Server ID. A level that uses one has a NEGATIVE song id:
// -1 is the first official song (Server ID 0), -2 the next one, and so on. Change OFFICIAL_SONG_OFFSET if the numbering ever differs.
const OFFICIAL_SONGS = new Map([
  [-1, 'Practice: Stay Inside Me', 'OcularNebula'],
  [0, 'Stereo Madness', 'Foreverbound'],
  [1, 'Back on Track', 'DJVI'],
  [2, 'Polargeist', 'Step'],
  [3, 'Dry Out', 'DJVI'],
  [4, 'Base after Base', 'DJVI'],
  [5, 'Cant Let Go', 'DJVI'],
  [6, 'Jumper', 'Waterflame'],
  [7, 'Time Machine', 'Waterflame'],
  [8, 'Cycles', 'DJVI'],
  [9, 'xStep', 'DJVI'],
  [10, 'Clutterfunk', 'Waterflame'],
  [11, 'Theory of Everything', 'DJ-Nate'],
  [12, 'Electroman Adventures', 'Waterflame'],
  [13, 'Clubstep', 'DJ-Nate'],
  [14, 'Electrodynamix', 'DJ-Nate'],
  [15, 'Hexagon Force', 'Waterflame'],
  [16, 'Blast Processing', 'Waterflame'],
  [17, 'Theory of Everything 2', 'DJ-Nate'],
  [18, 'Geometrical Dominator', 'Waterflame'],
  [19, 'Deadlocked', 'F-777'],
  [20, 'Fingerdash', 'MDK'],
  [21, 'Dash', 'MDK'],
  [22, 'Explorers', 'Hinkik'],
  [23, 'The Seven Seas', 'F-777'],
  [24, 'Viking Arena', 'F-777'],
  [25, 'Airborne Robots', 'F-777'],
  [26, 'Secret', 'RobTop'],
  [27, 'Payload', 'Dex Arson'],
  [28, 'Beast Mode', 'Dex Arson'],
  [29, 'Machina', 'Dex Arson'],
  [30, 'Years', 'Dex Arson'],
  [31, 'Frontlines', 'Dex Arson'],
  [32, 'Space Pirates', 'Waterflame'],
  [33, 'Striker', 'Waterflame'],
  [34, 'Embers', 'Dex Arson'],
  [35, 'Round 1', 'Dex Arson'],
  [36, 'Monster Dance Off', 'F-777'],
  [37, 'Press Start', 'MDK'],
  [38, 'Nock Em', 'Bossfight'],
  [39, 'Power Trip', 'Boom Kitty'],
].map(([i, name, artist]) => [i, [name, artist]]));
const OFFICIAL_SONG_OFFSET = 1;
function officialSong(id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n >= 0) return null;
  const s = OFFICIAL_SONGS.get(-n - OFFICIAL_SONG_OFFSET);
  return s ? { name: s[0], artist: s[1] } : null;
}
function rememberSong(id, info) { if (info && info.name) { songNames.set(String(id), { name: info.name, artist: info.artist || '' }); songVersion++; queueSongStats(); } }
// the Song box in a level's details follows along when a name becomes known (no need to leave the tab and come back)
let songStatsQueued = false;
function refreshSongStats() {
  const changed = [];
  document.querySelectorAll('[data-song-stat]').forEach(el => {
    const html = songHtmlFor({ song: el.dataset.songStat === '' ? null : Number(el.dataset.songStat), level_id: el.dataset.songLevel || null });
    if (el.innerHTML !== html) changed.push([el, html]);
  });
  if (changed.length) morphPanel(() => { changed.forEach(([el, html]) => { el.innerHTML = html; }); }, { ghosts: false });
}
function queueSongStats() { if (songStatsQueued) return; songStatsQueued = true; requestAnimationFrame(() => { songStatsQueued = false; refreshSongStats(); }); }
function songLabelOf(id) {
  if (id == null || appSettings.showSongNames === false) return '';
  if (Number(id) < 0) { const o = officialSong(id); return o ? `${o.name} – ${o.artist}` : ''; }
  const s = songNames.get(String(id));
  return s ? (s.artist ? `${s.name} – ${s.artist}` : s.name) : '';
}
const songLineHtml = (level) => { const t = level && level.song > 0 ? songLabelOf(level.song) : ''; return t ? `<div class="fav-card-song" title="Song">♪ ${escapeHtml(t)}</div>` : ''; };
const levelTextCache = new WeakMap(); // level -> { hay, name } (lowercase), built once instead of on every keystroke
function levelText(l) {
  let t = levelTextCache.get(l);
  if (!t || t.sv !== songVersion) { t = { sv: songVersion, hay: (l.name + ' ' + (l.tags || []).join(' ') + ' ' + (l.description || '') + ' ' + (l.song > 0 ? songLabelOf(l.song) : '')).toLowerCase(), name: String(l.name).toLowerCase() }; levelTextCache.set(l, t); }
  return t;
}
const NAME_COLLATOR = new Intl.Collator(); // same ordering as localeCompare, without re-creating a collator for every comparison
function levelMatchesTerm(l, t, hay, nameLower) {
  if (t.text) {
    if (t.exact) { if (nameLower.trim() !== t.text) return false; }
    else if (t.nameHas) { if (!nameLower.includes(t.text)) return false; }
    else if (!hay.includes(t.text)) return false;
  }
  return t.filters.every(f => levelFilterOk(l, f));
}

function applyFilters() {
  const terms = searchTerms($('#search').value);
  const status = $('#statusFilter').value;
  const completedOnly = $('#completedOnly').checked;
  const includeTags = Object.entries(state.tagFilters).filter(([, m]) => m === 'include').map(([k]) => k);
  const excludeTags = Object.entries(state.tagFilters).filter(([, m]) => m === 'exclude').map(([k]) => k);
  const extraOn = Pure.extraCount(state.extra) > 0;
  const extraCtx = extraOn ? (() => { const fav = new Set(state.favourites.map(f => String(f.level_id))), fol = new Set(state.following.map(f => String(f.level_id))); return { isFav: (id) => fav.has(String(id)), isFollow: (id) => fol.has(String(id)) }; })() : null;
  let list = state.levels.filter(l => {
    if (status !== '__all__' && l.status !== status) return false;
    if (completedOnly && !state.completedIds.has(String(l.level_id))) return false;
    if (includeTags.length || excludeTags.length) {
      const tagsLower = (l.tags || []).map(t => String(t).toLowerCase());
      if (includeTags.some(t => !tagsLower.includes(t))) return false;
      if (excludeTags.some(t => tagsLower.includes(t))) return false;
    }
    if (state.edelMin != null || state.edelMax != null) { // EDEL enjoyment range (levels without a rating don't pass)
      const e = l.edel_enjoyment;
      if (e == null || (state.edelMin != null && e < state.edelMin) || (state.edelMax != null && e > state.edelMax)) return false;
    }
    if (extraOn && !Pure.levelExtraOk(l, state.extra, extraCtx)) return false;
    if (!terms.length) return true;
    const text = levelText(l);
    return terms.some(t => levelMatchesTerm(l, t, text.hay, text.name));
  });
  const sort = $('#sortBy').value;
  const byChosenSort = (a, b) => {
    if (sort === 'points') return (b.points || 0) - (a.points || 0);
    if (sort === 'name') return NAME_COLLATOR.compare(a.name, b.name);
    return (a.position || 0) - (b.position || 0);
  };
  list = list.slice().sort((a, b) => {
    if (status === '__all__') {
      const g = statusGroupRank(a.status) - statusGroupRank(b.status);
      if (g !== 0) return g;
    }
    return byChosenSort(a, b);
  });
  state.filtered = list;
  renderList();
  scrollListToSelected();
  requestAnimationFrame(scrollListToSelected); // once more after layout settles (e.g. the tab only just became visible)
}

// Centre the selected row inside the list. The list only draws the rows you can see (see renderList), so
// this works from the row's computed position rather than from the row itself.
function scrollListToSelected() {
  if (state.selectedId == null) return;
  const list = $('#list');
  const i = listV.byId.get(String(state.selectedId));
  if (i == null || !list || !list.clientHeight) return; // not in this list, or the list isn't visible
  const target = listV.tops[i] + listV.rowH / 2 - list.clientHeight / 2;
  list.scrollTop = Math.max(0, Math.min(target, listV.total - list.clientHeight));
  paintListWindow();
  updateStickyLabel();
}
// Scroll just enough to bring a level's row into view (no-op when it already is).
function scrollListNearest(id) {
  const list = $('#list');
  const i = listV.byId.get(String(id));
  if (i == null || !list || !list.clientHeight) return;
  const top = listV.tops[i], bottom = top + listV.rowH;
  if (top < list.scrollTop) list.scrollTop = top;
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  paintListWindow();
  updateStickyLabel();
}

// ---------------------------------------------------------------------------
// Tag filter (tri-state: neutral -> must-have (green) -> must-not-have (red))
// ---------------------------------------------------------------------------
const ALL_TAGS = [
  '2.2', '2.1', '2.0', '1.9PS', '1.9', '1.8', '1.6PS', '1.6',
  'Medium', 'Long', 'XL', 'XXL', 'XXL+', 'NONG',
  '2P', 'Circles', 'Clicksync', 'Fast-Paced', 'Timings', 'Chokepoints', 'Unbalanced', 'Learny', 'Memory',
  'High CPS', 'Gimmicky', 'Flow', 'Slow-Paced', 'Bossfight', 'Mirror', 'Nerve Control', 'Cube', 'Ship',
  'Ball', 'UFO', 'Wave', 'Robot', 'Spider', 'Old Swing', 'New Swing', 'Duals', 'Overall',
];
state.tagFilters = {}; // lowercase tag -> 'include' | 'exclude'
state.extra = Pure.cleanExtra(null); // the other filters under the tag button: position, list points, GDDL tier, EDEL rating, two-player, raw footage, favourited, followed

// Tag descriptions: the main process learns them from the whole tags that level details carry and keeps them; hovering a tag shows its description.
const tagTip = (name) => { const i = Pure.tagInfoOf(name); return i ? i.description : ''; };
const tagTitleAttr = (name) => { const d = tagTip(name); return d ? ` title="${escapeHtml(d)}"` : ''; };
function applyTagTips(root) {
  (root || document).querySelectorAll('.tag-pill[data-tag], .tag-pill[data-apply-tag]').forEach(el => {
    const d = tagTip(el.dataset.tag || el.dataset.applyTag);
    if (d && el.dataset.tip !== d) el.dataset.tip = d;
  });
  updateTagInfoRow();
}
async function refreshTagInfo() {
  try { Pure.loadTagInfo(await window.aredl.getTagInfo()); } catch { /* the tags just have no description yet */ }
  applyTagTips();
}
function updateTagInfoRow() {
  const row = $('#tagInfoRow'); if (!row) return;
  const missing = panelTags().filter(t => !Pure.tagInfoOf(t)).length;
  row.hidden = missing === 0 && !$('#tagInfoLoad').disabled;
  if (!$('#tagInfoLoad').disabled) $('#tagInfoStatus').textContent = missing ? `${missing} ${missing === 1 ? 'tag has' : 'tags have'} no description yet. Hover a tag to read it.` : '';
}

// Classic shows the full known tag set; another list shows the tags its levels actually have.
function panelTags() {
  const present = new Map();
  state.levels.forEach(l => (l.tags || []).forEach(t => { const k = String(t).toLowerCase(); if (!present.has(k)) present.set(k, String(t)); }));
  const known = new Set(ALL_TAGS.map(t => t.toLowerCase()));
  const out = ALL_TAGS.filter(t => tabModes.list === 'classic' || present.has(t.toLowerCase()));
  [...present.entries()].filter(([k]) => !known.has(k)).sort(([a], [b]) => a.localeCompare(b)).forEach(([, label]) => out.push(label));
  return out.length ? out : ALL_TAGS;
}
function renderTagFilterPanel() {
  $('#tagFilterPills').innerHTML = panelTags().map(t => {
    const key = t.toLowerCase();
    const mode = state.tagFilters[key] || '';
    return `<span class="tag-pill ${mode}" data-tag="${escapeHtml(key)}"${tagTitleAttr(t)}>${escapeHtml(t)}</span>`;
  }).join('');
  updateTagInfoRow();
}
renderTagFilterPanel();

$('#tagInfoLoad').addEventListener('click', async () => {
  const btn = $('#tagInfoLoad'), status = $('#tagInfoStatus');
  btn.disabled = true; btn.textContent = 'Loading…'; $('#tagInfoRow').hidden = false; status.textContent = 'Reading descriptions from a few levels. This takes a moment.';
  let r = null;
  try { r = await window.aredl.loadTagDescriptions(); } catch (err) { r = { ok: false, error: errMsg(err) }; }
  btn.disabled = false; btn.textContent = 'Load descriptions';
  await refreshTagInfo();
  if (!r || !r.ok) showToast(r && r.busy ? 'Descriptions are already loading' : `Couldn’t load the descriptions${r && r.error ? `: ${r.error}` : ''}`);
  else if (r.missing) showToast(`${r.missing} ${r.missing === 1 ? 'tag still has' : 'tags still have'} no description`);
  else showToast('Every tag has a description now');
});
if (window.aredl.onTagInfo) window.aredl.onTagInfo(() => refreshTagInfo());
refreshTagInfo();

function updateTagFilterCount() {
  const n = Object.keys(state.tagFilters).length + (state.edelMin != null || state.edelMax != null ? 1 : 0) + Pure.extraCount(state.extra);
  const badge = $('#tagFilterCount');
  badge.hidden = n === 0;
  badge.textContent = n;
}

$('#tagFilterBtn').addEventListener('click', () => $('#tagFilterCollapse').classList.toggle('open'));

// The filter window floats over the page and is dragged by its title bar.
(function floatingFilters() {
  const win = $('#tagFilterCollapse'), head = $('#tagFilterHead');
  document.body.appendChild(win); // outside the tab, so a moving tab does not move it
  let pos = null, from = null;
  const place = (x, y) => {
    pos = { x: Math.max(8, Math.min(x, innerWidth - win.offsetWidth - 8)), y: Math.max(8, Math.min(y, innerHeight - 60)) };
    win.style.left = `${pos.x}px`; win.style.top = `${pos.y}px`;
  };
  new MutationObserver(() => {
    if (!win.classList.contains('open')) return;
    const b = $('#tagFilterBtn').getBoundingClientRect();
    place(pos ? pos.x : b.left, pos ? pos.y : b.bottom + 8);
  }).observe(win, { attributeFilter: ['class'] });
  head.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('button')) return;
    from = { x: e.clientX - pos.x, y: e.clientY - pos.y };
    head.setPointerCapture(e.pointerId);
  });
  head.addEventListener('pointermove', e => { if (from) place(e.clientX - from.x, e.clientY - from.y); });
  ['pointerup', 'pointercancel'].forEach(t => head.addEventListener(t, () => { from = null; }));
  addEventListener('resize', () => { if (pos && win.classList.contains('open')) place(pos.x, pos.y); });
  const close = () => { win.classList.remove('open'); $('#tagFilterBtn').focus(); };
  $('#tagFilterClose').addEventListener('click', close);
  win.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
})();

$('#tagFilterClear').addEventListener('click', () => {
  state.tagFilters = {};
  state.edelMin = state.edelMax = null; state.extra = Pure.cleanExtra(null); if (window.fx) { fx.syncEdelInputs(); fx.syncExtraInputs(); }
  renderTagFilterPanel();
  updateTagFilterCount();
  applyFilters();
});

$('#tagFilterPills').addEventListener('click', (e) => {
  const pill = e.target.closest('.tag-pill');
  if (!pill) return;
  cycleTagFilter(pill.dataset.tag);
});

function cycleTagFilter(key) {
  const current = state.tagFilters[key];
  const next = current === undefined ? 'include' : (current === 'include' ? 'exclude' : undefined);
  if (next === undefined) delete state.tagFilters[key];
  else state.tagFilters[key] = next;
  renderTagFilterPanel();
  updateTagFilterCount();
  document.querySelectorAll(`.video-tags .tag-pill[data-apply-tag="${CSS.escape(key)}"]`).forEach(el => {
    el.classList.remove('include', 'exclude');
    if (state.tagFilters[key]) el.classList.add(state.tagFilters[key]);
  });
  applyFilters();
}

// Tag chips under the video: apply the filter, but never force the panel
// open if the user hasn't opened it themselves.
document.addEventListener('click', (e) => {
  const chip = e.target.closest('.video-tags .tag-pill[data-apply-tag]');
  if (chip) cycleTagFilter(chip.dataset.applyTag);
});

const STATUS_GROUP_ORDER = { MainList: 0, Legacy: 1, Pending: 2, Removed: 3 };
function statusGroupRank(s) { return STATUS_GROUP_ORDER[s] ?? 99; }

// One floating section label (never stacks up): it appears only once that section's own
// header has scrolled off the top of the list.
function updateStickyLabel() {
  const list = document.getElementById('list');
  const label = document.getElementById('listStickyLabel');
  if (!list || !label) return;
  const st = list.scrollTop;
  let cur = null;
  for (const d of listV.dividers) {
    if (d.top - st <= 4) cur = d; else break;
  }
  const show = cur && cur.top + listV.divH - st <= 0; // that section's own header has scrolled off the top
  if (show) label.firstElementChild.textContent = cur.text;
  label.classList.toggle('show', !!show);
  list.classList.toggle('has-sticky', !!show);
}
// the list's scroll position decides which rows exist: redraw the window (at most once per frame)
let listScrollRaf = 0;
document.getElementById('list').addEventListener('scroll', () => {
  if (listScrollRaf) return;
  listScrollRaf = requestAnimationFrame(() => { listScrollRaf = 0; paintListWindow(); updateStickyLabel(); noteScrollFrame(); });
}, { passive: true });

// ---------------------------------------------------------------------------
// The Demon List draws only the rows you can see.
// Every row has the same height, so where each one sits is just arithmetic. The list holds a tall empty
// "spacer" (so the scrollbar is the right size) and a small "window" of real rows positioned inside it, rebuilt
// as you scroll. Drawing ~1,500 rows made scrolling, filtering and every redraw slow on weaker computers.
// ---------------------------------------------------------------------------
const listV = { items: [], tops: [], total: 0, rowH: 40, divH: 38, start: -1, end: -1, byId: new Map(), dividers: [], needsMeasure: false };
const LIST_BUFFER_PX = 700; // how far above / below the visible part rows are kept ready
const LIST_REFRESH_PX = 250; // rebuild once the visible part gets this close to the edge of the drawn rows

// AREDL's picture behind each row of the Demon List (Settings → Display). Only the rows that are drawn ask for a picture, and a level
// AREDL has none for is found out once and left alone.
const rowThumbSeen = new Set();
function queueRowThumb(id) {
  if (rowThumbSeen.has(id)) return;
  rowThumbSeen.add(id);
  const u = picUrl(`a:${id}`, 'cards'), im = new Image();
  im.onload = () => logPic(u, true);
  im.onerror = () => { logPic(u, false); aredlMissing.add(String(id)); document.querySelectorAll(`.list-row[data-level-id="${CSS.escape(String(id))}"]`).forEach(r => { r.classList.remove('has-thumb'); r.style.removeProperty('--row-thumb'); }); };
  im.src = u;
}
function listRowHtml(l, favIds, followIds) {
  const isFav = favIds.has(String(l.level_id)), isFollow = followIds.has(String(l.level_id));
  const completed = state.completedIds.has(String(l.level_id));
  const selected = isRowSelected(l.id);
  const hasPosition = l.position != null;
  const rankLabel = hasPosition ? `#${l.position}` : ((l.status === 'Pending' || l.status === 'Removed') ? '—' : (l.status || 'Legacy'));
  const thumb = appSettings.listThumbs === true && l.level_id != null && !aredlMissing.has(String(l.level_id));
  if (thumb) queueRowThumb(String(l.level_id));
  return `<div class="list-row ${completed ? 'completed' : ''} ${selected ? 'selected' : ''} ${l.status === 'Removed' ? 'removed' : ''} ${isFav ? 'favourite' : ''} ${isFollow ? 'followed' : ''}${thumb ? ' has-thumb' : ''}"${thumb ? ` style="--row-thumb:url(${picUrl(`a:${l.level_id}`, 'cards')});"` : ''}
         data-id="${l.id}" data-level-id="${l.level_id}">
      <span class="rank-mini${hasPosition ? '' : (rankLabel === '—' ? ' rank-mini-dash' : ' rank-mini-status')}">${escapeHtml(rankLabel)}</span>
      <span class="name-mini">${escapeHtml(l.name)}</span>
      ${isFollow ? bellSvg('follow-mini') : ''}
      ${isFav ? starSvg('fav-mini') : ''}
      ${completed ? '<span class="check-mini">✓</span>' : ''}
    </div>`;
}
const listItemH = (it) => (it.divider != null ? listV.divH : listV.rowH);

// Measure a real row and divider (their heights follow the density setting). Returns false while the list is hidden.
function measureListMetrics() {
  const list = $('#list');
  const spacer = list.firstElementChild;
  if (!list.clientHeight || !spacer) return false;
  const probe = document.createElement('div');
  probe.className = 'list-window';
  probe.style.visibility = 'hidden';
  probe.innerHTML = '<div class="list-divider"><span>X</span></div><div class="list-row"><span class="rank-mini">#1</span><span class="name-mini">X</span></div>';
  spacer.appendChild(probe);
  const full = (el) => { const cs = getComputedStyle(el); return el.getBoundingClientRect().height + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom); };
  const d = full(probe.firstElementChild), r = full(probe.lastElementChild);
  probe.remove();
  if (d > 0 && r > 0) { listV.divH = d; listV.rowH = r; return true; }
  return false;
}
function layoutListItems() {
  const { items, tops } = listV;
  tops.length = items.length;
  let y = 0;
  for (let i = 0; i < items.length; i++) { tops[i] = y; y += listItemH(items[i]); }
  listV.total = y;
  listV.dividers = [];
  items.forEach((it, i) => { if (it.divider != null) listV.dividers.push({ top: tops[i], text: it.divider }); });
  const spacer = $('#list').firstElementChild;
  if (spacer) spacer.style.height = y + 'px';
}
// index of the first item whose bottom edge is below y
function listIndexAt(y) {
  const { items, tops } = listV;
  let lo = 0, hi = items.length - 1, ans = items.length;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (tops[mid] + listItemH(items[mid]) > y) { ans = mid; hi = mid - 1; } else lo = mid + 1;
  }
  return ans;
}
function paintListWindow(force) {
  const list = $('#list');
  const win = list && list.querySelector('.list-window');
  if (!win) return;
  const { items, tops } = listV;
  if (!items.length) { win.innerHTML = ''; listV.start = listV.end = -1; return; }
  const vh = list.clientHeight || 640, st = list.scrollTop;
  if (!force && listV.start >= 0) {
    const winTop = tops[listV.start];
    const winBottom = listV.end < items.length ? tops[listV.end] : listV.total;
    const okTop = listV.start === 0 || st - winTop > LIST_REFRESH_PX;
    const okBottom = listV.end >= items.length || winBottom - (st + vh) > LIST_REFRESH_PX;
    if (okTop && okBottom) return; // still well inside the rows that are drawn
  }
  const start = Math.min(listIndexAt(st - LIST_BUFFER_PX), items.length - 1);
  let end = start;
  while (end < items.length && tops[end] < st + vh + LIST_BUFFER_PX) end++;
  const favIds = new Set(state.favourites.map(f => String(f.level_id)));
  const followIds = new Set(state.following.map(f => String(f.level_id)));
  let html = '';
  for (let i = start; i < end; i++) {
    const it = items[i];
    html += it.divider != null ? `<div class="list-divider"><span>${escapeHtml(it.divider)}</span></div>` : listRowHtml(it.level, favIds, followIds);
  }
  win.innerHTML = html;
  win.style.top = tops[start] + 'px';
  listV.start = start;
  listV.end = end;
}
// The list got taller / shorter / different row height (density) / was hidden and has just appeared: redo the arithmetic.
function relayoutList() {
  const list = $('#list');
  const spacer = list && list.firstElementChild;
  if (!spacer || !spacer.classList.contains('list-spacer')) return;
  const keep = listV.items[listIndexAt(list.scrollTop)]; // stay on the same row
  listV.needsMeasure = !measureListMetrics();
  layoutListItems();
  const i = keep ? listV.items.indexOf(keep) : 0;
  list.scrollTop = listV.tops[Math.max(0, i)] || 0;
  paintListWindow(true);
  updateStickyLabel();
}
if (typeof ResizeObserver === 'function') {
  new ResizeObserver(() => {
    if (!$('#list').clientHeight) return;
    if (listV.needsMeasure) relayoutList(); else paintListWindow(true); // a taller window shows more rows
  }).observe(document.getElementById('list'));
}

function renderList() {
  $('#listState').style.display = 'none';
  $('#listLayout').hidden = false;
  let label = `${state.filtered.length.toLocaleString()} shown · ${state.levels.length.toLocaleString()} total`;
  if (state.signedIn) {
    label += state.completionField
      ? ` · completed via \`${state.completionField}\` (${state.completedIds.size} done)`
      : ` · couldn't detect a completion field in the level data`;
  }
  $('#countLabel').textContent = label;

  const showAll = $('#statusFilter').value === '__all__';
  const sortMode = $('#sortBy').value;
  let prevStatus = null;
  let extendedShown = false;
  // the flat list of what goes in the list: section headers and levels, in order
  const items = [];
  state.filtered.forEach(l => {
    if (showAll && l.status !== prevStatus) {
      items.push({ divider: l.status || 'Other' });
      prevStatus = l.status;
    }
    if (sortMode === 'position' && l.status === 'MainList' && l.position === 151 && !extendedShown) {
      items.push({ divider: 'Extended List' });
      extendedShown = true;
    }
    items.push({ level: l });
  });
  const list = $('#list');
  const previousScroll = list.scrollTop;
  list.innerHTML = '<div class="list-spacer"><div class="list-window"></div></div>';
  listV.items = items;
  listV.byId = new Map();
  items.forEach((it, i) => { if (it.level) listV.byId.set(String(it.level.id), i); });
  listV.needsMeasure = !measureListMetrics();
  listV.start = listV.end = -1;
  layoutListItems();
  list.scrollTop = Math.min(previousScroll, Math.max(0, listV.total - list.clientHeight));
  paintListWindow(true);
  updateStickyLabel();
}


// ---------------------------------------------------------------------------
// Favourites - stored in the app's own data folder (see favourites:* in
// main.js). We keep the level_id plus a name snapshot, but always prefer the
// live name/position from state.levels when it's loaded.
// ---------------------------------------------------------------------------
state.favourites = []; // [{ level_id, name }]
state.multi = new Set(); // level `id`s selected with ctrl+click (multi-select view is active at 2+)

// "MainList" covers two lists on the site: the top 150 and the Extended List below it.
function levelStatusLabel(l) {
  if (!l || !l.status) return '';
  if (l.status === 'MainList') return (l.position != null && l.position > 150) ? 'Extended List' : 'Main List';
  return l.status;
}

// What a favourite is "for". New favourites start as Favourited; completed levels
// show a green Completed pill instead of the picker.
const FAV_LABELS = [
  { key: 'favourited', name: 'Favourited',      color: '#fbbf24' },
  { key: 'looking',    name: 'Planning to beat', color: '#3b82f6' },
  { key: 'want',       name: 'Want to beat',     color: '#06b6d4' },
  { key: 'progress',   name: 'In progress',     color: '#a855f7' },
  { key: 'hold',       name: 'On hold',         color: '#94a3b8' },
  { key: 'dropped',    name: 'Dropped',         color: '#ef4444' },
];
const STATUS_COLORS = { 'Main List': 'var(--accent)', 'Extended List': '#38bdf8', 'Legacy': '#c2410c', 'Pending': '#eab308', 'Removed': '#ef4444' };
// "! Completed": a level that was beaten but is not accepted on the list yet. It sits in the Completed group with a "!" (and keeps its picker) until the list
// really counts it as completed, and then it shows the plain "✓ Completed".
const FAV_BEATEN = { key: 'completed', name: 'Completed', color: '#4ade80' };
const favLabelOf = (key) => FAV_LABELS.find(x => x.key === key) || (key === FAV_BEATEN.key ? FAV_BEATEN : FAV_LABELS[0]);

async function setFavLabel(levelId, key) {
  const f = state.favourites.find(x => String(x.level_id) === String(levelId));
  if (!f) return;
  f.label = key;
  renderFavourites();
  try { await window.aredl.setFavourites(state.favourites); }
  catch (err) { showToast(`Couldn't save favourites: ${errMsg(err)}`); }
}

// Toggle a row's favourite / followed state live, adding its icon if the row was drawn without one.
function setRowFlag(row, flag, on) {
  row.classList.toggle(flag, on);
  if (!on) return;
  const sel = flag === 'favourite' ? '.fav-mini' : '.follow-mini';
  if (!row.querySelector(sel)) row.insertAdjacentHTML('beforeend', flag === 'favourite' ? starSvg('fav-mini') : bellSvg('follow-mini'));
}
function isFavourite(levelId) {
  return state.favourites.some(f => String(f.level_id) === String(levelId));
}

async function toggleFavourite(level) {
  if (level.level_id == null) return;
  if (isFavourite(level.level_id)) {
    state.favourites = state.favourites.filter(f => String(f.level_id) !== String(level.level_id));
  } else {
    state.favourites = [...state.favourites, { level_id: level.level_id, name: level.name, label: 'favourited', mode: modeOfLevel(level) }];
  }
  const nowFav = isFavourite(level.level_id);
  document.querySelectorAll(`.list-row[data-level-id="${CSS.escape(String(level.level_id))}"]`)
    .forEach(r => setRowFlag(r, 'favourite', nowFav));
  renderFavourites();
  showToast(nowFav ? 'Added to favourites' : 'Removed from favourites');
  try { await window.aredl.setFavourites(state.favourites); }
  catch (err) { showToast(`Couldn't save favourites: ${errMsg(err)}`); }
}

let favChip = ''; // the one category being shown, or '' for all
document.getElementById('favSearch').addEventListener('input', () => renderFavourites());
document.getElementById('favChips').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-chip]');
  if (chip) { favChip = chip.dataset.chip; renderFavourites(); }
});
function renderFavourites() {
  const el = document.getElementById('favList');
  if (!el) return;
  const mode = tabModes.favourites; // all | classic | platformer
  const customList = window.fx ? fx.activeList() : null; // one of your own lists is being shown instead of the favourites
  const source = customList ? customList.items.map(i => ({ level_id: i.level_id, name: i.name, mode: i.mode, label: 'favourited' })) : state.favourites;
  const inMode = source.filter(f => mode === 'all' || (f.mode || 'classic') === mode);
  const categoryOf = (f) => (modeStore[f.mode || 'classic'].completedIds.has(String(f.level_id)) || (!customList && f.label === FAV_BEATEN.key) ? 'completed' : favLabelOf(f.label || 'favourited').key);
  const counts = new Map();
  if (!customList) inMode.forEach(f => counts.set(categoryOf(f), (counts.get(categoryOf(f)) || 0) + 1));
  if (favChip && !counts.has(favChip)) favChip = ''; // its last level left, or one of your lists is showing
  const chip = (key, name, color, n) => `<button type="button" class="fav-chip${favChip === key ? ' on' : ''}" data-chip="${key}" aria-pressed="${favChip === key}" style="--c:${color}">${key ? '<i class="dot"></i>' : ''}${escapeHtml(name)}<span>${n}</span></button>`;
  $('#favChips').innerHTML = counts.size < 2 ? '' : chip('', 'All', 'var(--accent)', inMode.length)
    + ['completed', ...FAV_LABELS.map(x => x.key)].filter(k => counts.has(k)).map(k => chip(k, k === 'completed' ? 'Completed' : favLabelOf(k).name, k === 'completed' ? '#4ade80' : favLabelOf(k).color, counts.get(k))).join('');
  const find = $('#favSearch').value.trim().toLowerCase();
  const nameOf = (f) => levelOf(f.mode || 'classic', f.level_id)?.name || f.name || '';
  const mine = inMode.filter(f => (!favChip || categoryOf(f) === favChip) && (!find || nameOf(f).toLowerCase().includes(find) || String(f.level_id) === find));
  $('#favCount').textContent = mine.length ? `(${mine.length})` : '';
  const sortSelect = $('#favSortBy'); // your own lists are always in position order
  (sortSelect.closest('.dd') || sortSelect).style.display = customList ? 'none' : '';
  if (window.fx) fx.renderListBar();
  if (!mine.length) {
    if (inMode.length) { el.innerHTML = '<div class="state">Nothing matches that search.</div>'; return; }
    el.innerHTML = customList
      ? `<div class="state">${source.length ? `No ${mode} levels in this list.` : 'This list is empty. Right-click a level and choose “Add to a list…”.'}</div>`
      : `<div class="state">No ${mode === 'platformer' ? 'platformer ' : mode === 'classic' ? 'classic ' : ''}favourites yet. Right-click a level in the Demon List to add one.</div>`;
    return;
  }
  const rows = mine.map(f => {
    const fm = f.mode || 'classic';
    const live = levelOf(fm, f.level_id);
    return {
      live, mode: fm,
      level_id: f.level_id,
      name: (live && live.name) || f.name || `Level ${f.level_id}`,
      position: live ? live.position : null,
      status: live ? levelStatusLabel(live) : null,
      label: f.label || 'favourited',
    };
  }).sort((a, b) => {
    if (a.position == null && b.position == null) return NAME_COLLATOR.compare(a.name, b.name);
    if (a.position == null) return 1;
    if (b.position == null) return -1;
    return (a.position - b.position) || (a.mode === b.mode ? 0 : a.mode === 'platformer' ? 1 : -1);
  });
  const cardOf = (r) => {
    const l = r.live;
    const hasPos = r.position != null;
    const pills = [];
    const accepted = modeStore[r.mode].completedIds.has(String(r.level_id)); // the list counts it as completed
    const pending = !accepted && !customList && r.label === FAV_BEATEN.key;  // beaten, not accepted yet
    const completed = accepted || pending;
    const lab = favLabelOf(r.label);
    if (mode === 'all' && r.mode === 'platformer') pills.push(`<span class="fav-pill status">Platformer</span>`); // (the All view mixes both lists)
    if (r.status) pills.push(`<span class="fav-pill status">${escapeHtml(r.status)}</span>`);
    if (accepted) pills.push(`<span class="fav-pill done">✓ Completed</span>`);
    else if (!customList) pills.push(`<button class="fav-pill fav-label" data-fav-label="${escapeHtml(r.level_id)}" style="--c:${lab.color}" title="${pending ? 'Beaten, but not accepted on the list yet. Click to change' : 'Change what this favourite is for'}"><i class="dot"></i>${escapeHtml(pending ? '! Completed' : lab.name)}<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l5 5 5-5"/></svg></button>`);
    if (l && l.points != null) pills.push(`<span class="fav-pill stat pts" title="Points"><b>${escapeHtml(formatPoints(l.points))}</b><small>pts</small></span>`);
    if (l && l.edel_enjoyment != null) pills.push(`<span class="fav-pill stat edel" title="EDEL enjoyment rating"><small>EDEL</small><b>${escapeHtml(enjText(l))}</b></span>`);
    const pubName = l && l.publisher_id != null ? publisherNames.get(String(l.publisher_id)) : null;
    return `<div class="fav-card${completed ? ' completed' : ''}" style="--c:${completed ? '#4ade80' : lab.color}" data-level-id="${escapeHtml(r.level_id)}" data-jump="${escapeHtml(r.level_id)}">
      <button class="fav-remove" data-fav-remove="${escapeHtml(r.level_id)}"${customList ? ` data-list-remove="${escapeHtml(r.level_id)}"` : ''} title="${customList ? 'Remove from this list' : 'Remove from favourites'}" aria-label="${customList ? 'Remove from this list' : 'Remove from favourites'}">${customList ? '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/></svg>' : starSvg('fav-star')}</button>
      <div class="fav-card-rank${hasPos ? '' : ' status'}">${escapeHtml(hasPos ? `#${r.position}` : (r.status || '—'))}</div>
      <div class="fav-card-name">${escapeHtml(r.name)}</div>
      ${pubName ? `<div class="fav-card-by">by ${escapeHtml(pubName)}</div>` : ''}
      ${songLineHtml(l)}
      ${pills.length ? `<div class="fav-pills">${pills.join('')}</div>` : ''}
      <div class="fav-card-foot">
        <span class="fav-card-id copyable" data-copy="${escapeHtml(r.level_id)}" data-copy-label="Level ID" title="Click to copy">ID ${escapeHtml(r.level_id)}</span>
        ${levelToolsHtml({ level_id: r.level_id, name: r.name, mode: r.mode }, { only: ['copy', 'youtube', 'list'], end: true })}
      </div>
    </div>`;
  };

  // Sorting by list or category groups the cards under coloured headers.
  const sortMode = customList ? 'position' : (appSettings.favSort || 'category');
  const isDone = (r) => modeStore[r.mode].completedIds.has(String(r.level_id)) || (!customList && r.label === FAV_BEATEN.key);
  const groupBy = (keyOf, nameOf, colorOf, order) => {
    const by = new Map();
    rows.forEach(r => { const k = keyOf(r); if (!by.has(k)) by.set(k, []); by.get(k).push(r); });
    const rank = (k) => { const i = order.indexOf(k); return i < 0 ? 99 : i; };
    return [...by.entries()].sort((a, b) => rank(a[0]) - rank(b[0])).map(([k, list]) => ({ name: nameOf(k), color: colorOf(k), rows: list }));
  };
  let groups = [{ name: null, rows }];
  if (sortMode === 'list') {
    groups = groupBy(r => r.status || 'Not loaded', k => k, k => STATUS_COLORS[k] || '#94a3b8', ['Main List', 'Extended List', 'Legacy', 'Pending', 'Removed']);
  } else if (sortMode === 'category' && !favChip) {
    groups = groupBy(r => isDone(r) ? 'completed' : favLabelOf(r.label).key,
      k => k === 'completed' ? 'Completed' : favLabelOf(k).name,
      k => k === 'completed' ? '#4ade80' : favLabelOf(k).color,
      ['completed', ...FAV_LABELS.map(x => x.key)]);
  }
  el.innerHTML = groups.map(g =>
    (g.name ? `<div class="fav-group-head" style="--c:${g.color}"><i class="dot"></i>${escapeHtml(g.name)}<span class="count">${g.rows.length}</span></div>` : '')
    + g.rows.map(cardOf).join('')).join('');
  markRangeCards();
}

// The label pill opens a small menu of options.
document.addEventListener('click', (e) => {
  const pill = e.target.closest('[data-fav-label]');
  if (!pill) return;
  const id = pill.dataset.favLabel;
  const cur = (state.favourites.find(x => String(x.level_id) === String(id)) || {}).label || 'favourited';
  const r = pill.getBoundingClientRect();
  showContextMenu(r.left, r.bottom + 6, [...FAV_LABELS, FAV_BEATEN].map(o => ({
    label: o.key === FAV_BEATEN.key ? '! Completed' : o.name, color: o.color, checked: o.key === cur, onClick: () => setFavLabel(id, o.key),
  })));
});

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-fav-remove]');
  if (!btn) return;
  const f = state.favourites.find(x => String(x.level_id) === btn.dataset.favRemove);
  toggleFavourite(anyLevel(btn.dataset.favRemove) || f || { level_id: btn.dataset.favRemove, name: '' });
});

async function loadFavourites() {
  try { state.favourites = await window.aredl.getFavourites(); }
  catch { state.favourites = []; }
  { const ids = new Set(state.favourites.map(f => String(f.level_id))); document.querySelectorAll('.list-row[data-level-id]').forEach(r => setRowFlag(r, 'favourite', ids.has(r.dataset.levelId))); }
  renderFavourites();
}

// ---------------------------------------------------------------------------
// Following levels
//
// A followed level is checked (via its position history) every 2 minutes while
// the app is running, and once at startup. New history entries become
// notifications - shown in the Notifications tab - if the matching option is on
// for that level. Stored in the app's data folder: following.json holds the
// levels + their options + how far we've already looked; follow-notifications.json
// holds the notifications produced.
// ---------------------------------------------------------------------------
const FOLLOW_OPTIONS = [
  { key: 'movedUp',      label: 'Level moves up' },
  { key: 'movedDown',    label: 'Level moves down' },
  { key: 'otherAbove',   label: 'Other levels placed / moved above it' },
  { key: 'otherBelow',   label: 'Other levels moved below it' },
  { key: 'statusChange', label: 'Placed, pending, removed or legacy' },
];
const FOLLOW_DEFAULTS = { movedUp: true, movedDown: true, otherAbove: false, otherBelow: false, statusChange: true };
let followTimer = null;
const followMinutes = () => (Number.isFinite(appSettings.followMins) ? appSettings.followMins : 2);
function restartFollowTimer() {
  clearInterval(followTimer);
  const m = followMinutes();
  followNextAt = m > 0 ? Date.now() + m * 60000 : 0;
  if (m > 0) followTimer = setInterval(() => { followNextAt = Date.now() + m * 60000; checkFollowed(); }, m * 60000);
  drawFollowTimer();
}
let followNextAt = 0;
function drawFollowTimer() {
  const box = document.getElementById('followTimer');
  const m = followMinutes(), left = Math.max(0, followNextAt - Date.now());
  const off = m <= 0 || !followNextAt, secs = Math.ceil(left / 1000);
  const done = followChecking ? 100 : off ? 0 : Math.min(100, 100 - left / (m * 600));
  box.classList.toggle('checking', followChecking);
  $('#followTimerLabel').textContent = followChecking ? 'Now' : off ? 'Automatic checks' : 'Next check in';
  $('#followTimerTime').textContent = followChecking ? 'Checking…' : off ? 'Off' : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  $('#followTimerFill').style.width = `${done}%`;
  box.querySelector('.follow-bar').setAttribute('aria-valuenow', Math.round(done));
}
setInterval(() => { if (!document.hidden && $('#tab-followed').classList.contains('active')) drawFollowTimer(); }, 1000);

state.following = [];   // [{ level_id, name, notify:{...}, lastSeenAt, lastChange }]
let followNotifs = [];  // [{ id, level_id, level_name, category, text, at }]
let followLoaded = false;
let followChecking = false;

async function loadFollowStores() {
  if (followLoaded) return;
  try { state.following = await window.aredl.getStore('following'); } catch { state.following = []; }
  try { followNotifs = await window.aredl.getStore('follow-notifications'); } catch { followNotifs = []; }
  followLoaded = true;
}
async function saveFollowing() {
  try { await window.aredl.setStore('following', state.following); }
  catch (err) { showToast(`Couldn't save: ${errMsg(err)}`); }
}
async function saveFollowNotifs() {
  followNotifs = followNotifs.slice(0, 300);
  try { await window.aredl.setStore('follow-notifications', followNotifs); } catch { /* keep in memory */ }
}

function isFollowing(levelId) {
  return state.following.some(f => String(f.level_id) === String(levelId));
}

function historyList(data) {
  return Array.isArray(data) ? data : (data.data || data.items || data.history || data.results || []);
}

function syncFollowButtons(levelId) {
  const on = isFollowing(levelId);
  document.querySelectorAll(`.list-row[data-level-id="${CSS.escape(String(levelId))}"]`).forEach(r => setRowFlag(r, 'followed', on));
  document.querySelectorAll(`[data-follow-toggle="${CSS.escape(String(levelId))}"]`).forEach(b => {
    b.classList.toggle('active', on);
    b.dataset.tip = on ? 'Unfollow level' : 'Follow level';
  });
}

// The side colour of a Discord bot message, from the picture it shows
window.aredl.onBotColour(async ({ id, url }) => {
  const level = /\/levels\/full\/(\d+)\.webp/.exec(url), video = /img\.youtube\.com\/vi\/([\w-]{11})\//.exec(url);
  const key = level ? `a:${level[1]}` : video && video[1];
  const colours = key ? await thumbnailColours(key).catch(() => null) : null;
  window.aredl.botFollowed({ id, colour: colours && colours.accent });
});

// Follow / unfollow asked for through the Discord bot
window.aredl.onBotFollow(async ({ id, levelId, mode, follow }) => {
  let ok = false;
  try {
    await ensureLevels(mode);
    await loadFollowStores();
    const level = levelOf(mode, levelId) || state.following.find(f => String(f.level_id) === String(levelId));
    if (level && isFollowing(level.level_id) !== follow) await toggleFollow(level);
    ok = !!level && isFollowing(level.level_id) === follow;
  } catch { /* reported as not done */ }
  window.aredl.botFollowed({ id, ok });
});

const followPending = new Set(); // a second press while the first is still asking would add the level twice
async function toggleFollow(level) {
  const key = String(level.level_id);
  if (level.level_id == null || followPending.has(key)) return;
  followPending.add(key);
  try { await changeFollow(level); } finally { followPending.delete(key); }
}
async function changeFollow(level) {
  await loadFollowStores();
  if (isFollowing(level.level_id)) {
    state.following = state.following.filter(f => String(f.level_id) !== String(level.level_id));
    await saveFollowing();
    syncFollowButtons(level.level_id);
    renderFollowed();
    showToast('Unfollowed level');
    return;
  }
  // Baseline: only changes from now on should notify, so remember the newest
  // history entry that already exists.
  let newest = null;
  try {
    const list = historyList(await window.aredl.getLevelHistory(level.level_id, modeOfLevel(level)));
    list.forEach(e => { const d = entryDate(e); if (d && (!newest || d > newest)) newest = d; });
  } catch { /* fall back to "now" below */ }
  const baseline = (newest || new Date()).toISOString();
  state.following = [...state.following, {
    level_id: level.level_id, name: level.name, mode: modeOfLevel(level), notify: { ...FOLLOW_DEFAULTS },
    lastSeenAt: baseline, lastChange: newest ? newest.toISOString() : null,
  }];
  await saveFollowing();
  syncFollowButtons(level.level_id);
  renderFollowed();
  showToast('Following level');
}

// Which option a history entry falls under (null = never notify for it).
function followCategory(entry) {
  const type = String(actionTypeOf(entry) || '');
  switch (type) {
    case 'Raised': return 'movedUp';
    case 'Lowered': return 'movedDown';
    case 'Swapped': return typeof entry.position_diff === 'number' ? (entry.position_diff < 0 ? 'movedUp' : (entry.position_diff > 0 ? 'movedDown' : null)) : null;
    case 'Placed': case 'Pending': case 'Removed': case 'MovedToLegacy': return 'statusChange';
    case 'OtherLowered': case 'OtherMovedDown': return 'otherBelow';
    default: return type.startsWith('Other') ? 'otherAbove' : null;
  }
}

function followText(entry) {
  const type = String(actionTypeOf(entry) || '');
  const pos = historyPosition(entry);
  const diff = typeof entry.position_diff === 'number' ? entry.position_diff : null;
  const from = (pos != null && diff != null && diff !== 0) ? pos - diff : null;
  const move = (verb) => `${verb}${pos != null ? ` to #${pos}` : ''}${from != null ? ` (from #${from})` : ''}`;
  const ref = entry.cause && typeof entry.cause === 'object' ? entry.cause : (entry.affected_level || findLevelRefDeep(entry));
  const other = (ref && ref.name) || 'Another level';
  const now = pos != null ? ` - now #${pos}` : '';
  switch (type) {
    case 'Raised': return move('moved up');
    case 'Lowered': return move('moved down');
    case 'Swapped': return move(diff != null && diff < 0 ? 'moved up (swap)' : 'moved down (swap)');
    case 'Placed': return `placed${pos != null ? ` at #${pos}` : ''}`;
    case 'Pending': return 'put on pending';
    case 'Removed': return 'removed from the list';
    case 'MovedToLegacy': return 'moved to the legacy list';
    case 'OtherPlaced': return `${other} was placed above${now}`;
    case 'OtherRaised': case 'OtherMovedUp': return `${other} was moved above${now}`;
    case 'OtherLowered': case 'OtherMovedDown': return `${other} was moved below${now}`;
    case 'OtherRemoved': return `${other} was removed${now}`;
    case 'OtherMovedToLegacy': return `${other} was moved to legacy${now}`;
    case 'OtherSwapped': return `${other} swapped positions${now}`;
    case 'OtherPending': return `${other} was put on pending${now}`;
    default: return type || 'updated';
  }
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function checkFollowed({ manual = false } = {}) {
  await loadFollowStores();
  if (followChecking) return;
  followChecking = true;
  const btn = $('#followCheckBtn');
  if (btn) btn.classList.add('spinning');
  drawFollowTimer();
  let added = 0;
  try {
    const due = state.following.filter(f => Object.values(f.notify || {}).some(Boolean));
    for (const f of due) {
      const wanted = Object.values(f.notify || {}).some(Boolean);
      if (!wanted || !isFollowing(f.level_id)) continue;
      try {
        const list = historyList(await window.aredl.getLevelHistory(f.level_id, f.mode || 'classic'));
        const since = f.lastSeenAt ? new Date(f.lastSeenAt) : new Date(0);
        const fresh = list.map(e => ({ e, d: entryDate(e) })).filter(x => x.d && x.d > since).sort((a, b) => a.d - b.d);
        for (const { e, d } of fresh) {
          const cat = followCategory(e);
          if (cat && f.notify[cat]) {
            const cause = e.cause && typeof e.cause === 'object' ? (e.cause.level_id ?? e.cause.id ?? '') : '';
            const id = `${f.level_id}|${d.toISOString()}|${actionTypeOf(e)}|${cause}`;
            if (!followNotifs.some(n => n.id === id)) {
              followNotifs.unshift({ id, level_id: f.level_id, mode: f.mode || 'classic', level_name: f.name, category: cat, text: followText(e), at: d.toISOString() });
              added++;
            }
          }
        }
        if (fresh.length) {
          f.lastSeenAt = fresh[fresh.length - 1].d.toISOString();
          f.lastChange = f.lastSeenAt;
        }
      } catch (err) {
        if (manual) showToast(`Couldn't check ${f.name}: ${errMsg(err)}`);
      }
      if (f !== due[due.length - 1]) await sleep(400); // be gentle with the API
    }
    await saveFollowing();
    if (added) {
      await saveFollowNotifs();
      bumpNotifBadge(added);
      if (appSettings.notifyFollowed === true && !document.hasFocus()) window.aredl.desktopNotify({ ...Pure.describeFollowNotices(followNotifs.slice(0, added)), tab: 'notifications' }).catch(() => {}); // (in the background: the toast below would not be seen)
      window.aredl.webhookFollow(followNotifs.slice(0, added).reverse().map(n => ({ mode: n.mode, change: n.text, level: levelsOf(n.mode).find(l => String(l.level_id) === String(n.level_id)) || { name: n.level_name, level_id: n.level_id } }))).catch(() => {});
      showToast(`${added} new update${added === 1 ? '' : 's'} on followed levels`);
      if (document.getElementById('tab-notifications').classList.contains('active')) renderNotifications();
    } else if (manual) {
      showToast('No new changes');
    }
  } finally {
    followChecking = false;
    if (btn) btn.classList.remove('spinning');
    renderFollowed();
  }
}

async function startFollowing() {
  await loadFollowStores();
  renderFollowed();
  checkFollowed();                              // once when the app opens
  restartFollowTimer(); // then on the interval from Settings while it's running
}

function renderFollowed() {
  const el = document.getElementById('followList');
  if (!el) return;
  const mode = tabModes.followed;
  const mine = state.following.filter(f => (f.mode || 'classic') === mode);
  $('#followCount').textContent = mine.length ? `(${mine.length})` : '';
  if (!mine.length) {
    el.innerHTML = `<div class="state">You're not following any ${mode === 'platformer' ? 'platformer ' : ''}levels yet. Right-click a level in the Demon List and choose Follow level.</div>`;
    return;
  }
  const find = $('#followSearch').value.trim().toLowerCase(), order = $('#followSort').value;
  const byPosition = (a, b) => (a.position ?? 1e9) - (b.position ?? 1e9) || NAME_COLLATOR.compare(a.name, b.name);
  const rows = mine.map(f => {
    const live = levelOf(mode, f.level_id);
    return { f, live, name: (live && live.name) || f.name || `Level ${f.level_id}`, position: live ? live.position : null, status: live ? levelStatusLabel(live) : '' };
  }).filter(r => !find || r.name.toLowerCase().includes(find))
    .sort(order === 'name' ? (a, b) => NAME_COLLATOR.compare(a.name, b.name) : order === 'changed' ? (a, b) => new Date(b.f.lastChange || 0) - new Date(a.f.lastChange || 0) || byPosition(a, b) : byPosition);
  drawFollowTimer();
  el.innerHTML = rows.map(({ f, name, position, status }) => {
    const hasPos = position != null;
    return `<div class="follow-card" data-level-id="${escapeHtml(f.level_id)}">
      <div class="follow-head">
        <span class="fav-card-rank${hasPos ? '' : ' status'}">${escapeHtml(hasPos ? `#${position}` : (status || '—'))}</span>
        <a href="#" class="follow-name" data-jump="${escapeHtml(f.level_id)}">${escapeHtml(name)}</a>
        <span class="follow-actions">
          ${levelToolsHtml({ level_id: f.level_id, name, mode: f.mode || 'classic' }, { end: true })}
          <button class="icon-tool follow-btn active" data-tip="Unfollow level" data-follow-toggle="${escapeHtml(f.level_id)}" aria-label="Unfollow level"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 8a4.5 4.5 0 0 1 9 0c0 4 1.5 5 1.5 5H4s1.5-1 1.5-5Z"/><path d="M8.5 16a1.7 1.7 0 0 0 3 0"/></svg></button>
        </span>
      </div>
      <div class="follow-meta">${f.lastChange ? `Last change ${escapeHtml(formatRelativeTime(new Date(f.lastChange)))}` : 'No changes recorded yet'}</div>
      <div class="follow-label">Notify me when…</div>
      <div class="follow-opts">${FOLLOW_OPTIONS.map(o => `<button class="opt-pill${f.notify && f.notify[o.key] ? ' active' : ''}" data-follow-opt="${o.key}" data-follow-level="${escapeHtml(f.level_id)}">${escapeHtml(o.label)}</button>`).join('')}</div>
    </div>`;
  }).join('');
  markRangeCards();
}

document.addEventListener('click', async (e) => {
  const tog = e.target.closest('[data-follow-toggle]');
  if (tog) {
    const id = tog.dataset.followToggle;
    const level = anyLevel(id) || (state.following.find(f => String(f.level_id) === id)) || { level_id: id, name: '' };
    toggleFollow(level);
    return;
  }
  const opt = e.target.closest('[data-follow-opt]');
  if (opt) {
    const f = state.following.find(x => String(x.level_id) === opt.dataset.followLevel);
    if (!f) return;
    if (!Object.values(f.notify || {}).some(Boolean)) f.lastSeenAt = new Date().toISOString();
    f.notify = { ...(f.notify || {}), [opt.dataset.followOpt]: !(f.notify && f.notify[opt.dataset.followOpt]) };
    opt.classList.toggle('active', !!f.notify[opt.dataset.followOpt]);
    saveFollowing();
  }
});
$('#followSearch').addEventListener('input', () => renderFollowed());
$('#followSort').addEventListener('change', () => renderFollowed());
$('#followCheckBtn').addEventListener('click', () => { restartFollowTimer(); checkFollowed({ manual: true }); }); // the countdown starts again

// ---------------------------------------------------------------------------
// Personal list - your own hardest-levels sheet
//
// Each entry is one level from the list plus what only you know: attempts, physics,
// version, clears, date, video. A few columns can be filled in from the level list
// (name, ID, AREDL placement, GDDL tier); each of those has its own Auto switch in the
// form, and with Auto off the value you typed is kept instead. "Days since" and the
// "#" rank (hardest first, by tier) are always worked out. Stored in personal-list.json.
// ---------------------------------------------------------------------------
let personalList = [];
let personalLoaded = false;
let plEditingId = null;      // entry being edited (null = adding)
let plPicked = null;         // the level chosen in the form (a state.levels object or a snapshot)
let plDeleteArmed = false;

async function loadPersonal() {
  if (personalLoaded) return;
  try { const stored = await window.aredl.getStore('personal-list'); personalList = Array.isArray(stored) ? stored : []; } catch { personalList = []; }
  personalLoaded = true;
}
async function savePersonal() {
  try { await window.aredl.setStore('personal-list', personalList); return true; }
  catch (err) { showToast(`Couldn't save: ${errMsg(err)}`); return false; }
}

const plLive = (e) => levelOf(e.mode || 'classic', e.level_id);
// the entries belonging to the list shown in this tab (classic / platformer)
const plEntries = () => personalList.filter(e => (e.mode || 'classic') === tabModes.personal);
let plMode = 'classic'; // which list the open Add / Edit window is for
const plSnap = (l) => ({ name: l.name, level_id: l.level_id, position: l.position ?? null, gddl_tier: l.gddl_tier ?? null, status: l.status || null, points: l.points ?? null });

// A run is "53-79" (from 53% to 79%), or just "79" / "100" (from the start). 20-100 is a completion
// that began at 20%. Returns { start, end } (start is null for a plain percentage) or null if invalid.
function plParseRun(text) {
  const t = String(text ?? '').trim().replace(/%/g, '').trim();
  if (!t) return { start: null, end: 100 };
  let m = t.match(/^(\d{1,3})\s*[-\u2013\u2014]\s*(\d{1,3})$/);
  if (m) {
    const start = Number(m[1]), end = Number(m[2]);
    return end >= 1 && end <= 100 && start < end ? { start, end } : null;
  }
  m = t.match(/^\d{1,3}$/);
  if (m) {
    const end = Number(t);
    return end >= 1 && end <= 100 ? { start: null, end } : null;
  }
  return null;
}
// A plain 100% is a completion. Anything under 100, or a run with a start (like 20-100), is a run.
const plIsDone = (e) => (e.percent == null || Number(e.percent) >= 100) && plStartOf(e) == null;
const plIsRun = (run) => !!run && (run.end < 100 || run.start != null);
const plStartOf = (e) => (e.startPercent != null && Number(e.startPercent) < Number(e.percent ?? 100) ? Number(e.startPercent) : null);
const plRunText = (e) => (plStartOf(e) != null ? `${plStartOf(e)}\u2013${Number(e.percent)}%` : `${Number(e.percent ?? 100)}%`);
const plRunInput = (e) => (plStartOf(e) != null ? `${plStartOf(e)}-${Number(e.percent)}` : String(e.percent ?? 100));

// the values an entry shows: from the live list when that field is on Auto, else what you typed
function plResolve(e) {
  const live = plLive(e);
  const sn = live ? plSnap(live) : (e.snap || {});
  const auto = e.auto || {}, man = e.manual || {};
  const placementAuto = sn.position != null ? `Top ${sn.position}` : (sn.status ? (levelStatusLabel({ status: sn.status, position: null }) || '—') : '—');
  const tierRaw = auto.tier === false ? man.tier : sn.gddl_tier;
  const tierNum = tierRaw === '' || tierRaw == null || Number.isNaN(Number(tierRaw)) ? null : Number(tierRaw);
  const pointsNum = auto.points === false
    ? (Number.isNaN(parseFloat(String(man.points || '').replace(/,/g, ''))) ? null : parseFloat(String(man.points).replace(/,/g, '')))
    : (sn.points != null ? sn.points / 10 : null);
  // the AREDL placement as a number (from the list, or from what you typed when that field is off Auto): #1 is an Infinite Demon
  const topNum = auto.placement === false ? (parseInt(String(man.placement || '').replace(/\D/g, ''), 10) || null) : (sn.position ?? null);
  return {
    difficulty: plDiffAuto(e) ? plAutoDifficulty(tierNum, topNum, e.mode || 'classic') : (e.difficulty || ''),
    name: auto.name === false ? (man.name || '') : (sn.name || e.snap?.name || ''),
    id: auto.id === false ? (man.id || '') : (sn.level_id ?? e.level_id ?? ''),
    placement: auto.placement === false ? (man.placement || '—') : placementAuto,
    tier: tierNum,
    pointsNum,
    points: pointsNum != null ? pointsNum.toLocaleString(undefined, { maximumFractionDigits: 2 }) : '—',
    position: sn.position ?? null,
    jumpId: sn.level_id ?? e.level_id ?? null,
  };
}

const plDate = (iso) => {
  if (!iso) return null;
  const [y, m, d] = String(iso).split('-').map(Number);
  return y ? new Date(y, (m || 1) - 1, d || 1) : null;
};
const plFmtDate = (iso) => { const d = plDate(iso); return d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : '—'; };
const plDaysSince = (iso) => { const d = plDate(iso); return d ? Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000)) : null; };
// the same decimal precision as every other "x ago" (Settings > Dates): 0 = whole days, 1-2 = 12.4 / 12.37 days
function plDaysText(iso) {
  const d = plDate(iso);
  if (!d) return '';
  const dp = Math.min(2, Math.max(0, Number.isFinite(appSettings.dateDp) ? appSettings.dateDp : 2));
  const raw = Math.max(0, (Date.now() - d.getTime()) / 86400000);
  const txt = (dp === 0 ? Math.floor(raw) : raw).toFixed(dp);
  return `${txt} ${Number(txt) === 1 ? 'Day' : 'Days'}`;
}

function plSorted() {
  const rows = plEntries().filter(plIsDone).map(e => ({ e, r: plResolve(e) }));
  const byTier = (a, b) => (b.r.tier ?? -1) - (a.r.tier ?? -1) || a.r.name.localeCompare(b.r.name);
  // "#" is always the rank by tier, whatever the display order
  const ranked = rows.slice().sort(byTier);
  ranked.forEach((row, i) => { row.rank = i + 1; });
  // (H): at the date it was beaten, nothing you'd beaten before was harder. Levels beaten the same
  // day are compared with each other, so only the hardest of that day counts.
  const dated = rows.filter(x => x.e.date && x.r.tier != null).sort((a, b) => String(a.e.date).localeCompare(String(b.e.date)));
  let hardestSoFar = -Infinity;
  for (let i = 0; i < dated.length;) {
    let j = i;
    while (j < dated.length && dated[j].e.date === dated[i].e.date) j++;
    const dayMax = Math.max(...dated.slice(i, j).map(x => x.r.tier));
    dated.slice(i, j).forEach(x => { x.hardest = x.r.tier === dayMax && x.r.tier > hardestSoFar; });
    hardestSoFar = Math.max(hardestSoFar, dayMax);
    i = j;
  }
  const mode = appSettings.plSort || 'hardest';
  const sorters = {
    hardest: byTier,
    placement: (a, b) => (a.r.position ?? 1e9) - (b.r.position ?? 1e9) || byLevelKey(a, b),
    date: (a, b) => String(b.e.date || '').localeCompare(String(a.e.date || '')),
    attempts: (a, b) => (b.e.attempts ?? -1) - (a.e.attempts ?? -1),
    name: (a, b) => a.r.name.localeCompare(b.r.name),
  };
  return rows.sort(sorters[mode] || byTier);
}
// Runs (anything that isn't a plain completion), in the chosen order
// A run can be moved into its level's 100% row (entry.inLevel); it then shows only there. If the level has no 100% run (any more), the run shows in the Runs list again.
const plOpenRuns = new Set(); // level keys whose 100% row is open
async function plMoveRuns(ids, into) {
  let n = 0;
  personalList.forEach(e => { if (ids.includes(e.id) && !!e.inLevel !== into) { if (into) e.inLevel = true; else delete e.inLevel; n++; } });
  if (!n) return;
  if (!(await savePersonal())) return;
  renderPersonal();
  showToast(into ? `${n === 1 ? 'Run' : n + ' runs'} moved into the level` : `${n === 1 ? 'Run' : n + ' runs'} moved out`);
}
const plLevelKey = (x) => String(x.e.level_id ?? x.r.id ?? x.r.name ?? '');
const byLevelKey = (a, b) => plLevelKey(a).localeCompare(plLevelKey(b));
// The fewest runs that, between them, contain every % from 1 to 100. They may overlap, and they don't
// have to add up to 100 - 0-44, 39-59, 55-86 and 80-100 is 4 runs. A plain "79" counts as 0-79.
// Returns null when some % isn't in any run yet (then the level isn't "in runs").
function plRunsNeeded(entries) {
  const ranges = entries.map(e => [plStartOf(e) ?? 0, Number(e.percent)]);
  let covered = 0, count = 0;
  while (covered < 100) {
    let best = covered;
    for (const [start, end] of ranges) if (start <= covered + 1 && end > best) best = end;
    if (best === covered) return null; // a gap nothing reaches across
    covered = best;
    count++;
  }
  return count;
}
const plRunSize = (e) => Number(e.percent) - (plStartOf(e) ?? 0); // 50-90 is a 40% run, a plain 39 is 39%
function plProgressRows() {
  const rows = plEntries().filter(e => !plIsDone(e)).map(e => ({ e, r: plResolve(e) }));
  const byName = (a, b) => a.r.name.localeCompare(b.r.name);
  const sorters = {
    run: (a, b) => plRunSize(b.e) - plRunSize(a.e) || Number(b.e.percent) - Number(a.e.percent),
    furthest: (a, b) => Number(b.e.percent) - Number(a.e.percent) || plRunSize(b.e) - plRunSize(a.e),
    // a level's runs stay together, in the order you made them: 0-44, 39-59, 55-86, 80-100
    placement: (a, b) => (a.r.position ?? 1e9) - (b.r.position ?? 1e9) || byLevelKey(a, b) || Number(a.e.percent) - Number(b.e.percent) || (plStartOf(a.e) ?? 0) - (plStartOf(b.e) ?? 0),
    tier: (a, b) => (b.r.tier ?? -1) - (a.r.tier ?? -1),
    attempts: (a, b) => (b.e.attempts ?? -1) - (a.e.attempts ?? -1),
    recent: (a, b) => String(b.e.date || '').localeCompare(String(a.e.date || '')),
    name: byName,
  };
  const sort = sorters[appSettings.plProgressSort] || sorters.run;
  return rows.sort((a, b) => sort(a, b) || byName(a, b));
}

// Average / median / min / max / total of every column that is a number, laid out under the
// same columns as the list so each figure sits beneath what it describes.
function plStatsHtml(done) {
  const nums = (f) => done.map(f).filter(v => v != null && !Number.isNaN(v));
  const trim = (n, dp) => String(parseFloat(n.toFixed(dp)));
  const none = [[], String, false];
  // columns, in grid order from "Tier" onwards: [values, formatter, whether a total makes sense].
  // Date, physics, version and days since have no statistics, so they are dashes.
  const cols = [
    [nums(x => x.r.tier), n => fmtTier(n), false],                                                  // tier
    [nums(x => x.r.position), n => `Top ${Math.round(n)}`, false],                                     // AREDL placement
    [nums(x => x.r.pointsNum), n => n.toLocaleString(undefined, { maximumFractionDigits: 2 }), true],  // points
    [nums(x => x.e.attempts), n => Math.round(n).toLocaleString(), true],                              // attempts
    [nums(x => x.e.completions ?? 1), n => trim(n, 1), true],                                          // completions
    none, none, none,                                                                                  // date, version, days since
  ];
  const stat = (arr, kind) => {
    if (!arr.length) return null;
    const sorted = arr.slice().sort((a, b) => a - b);
    const sum = arr.reduce((a, b) => a + b, 0);
    if (kind === 'Average') return sum / arr.length;
    if (kind === 'Median') return sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
    if (kind === 'Min') return sorted[0];
    if (kind === 'Max') return sorted[sorted.length - 1];
    return sum;
  };
  const rows = ['Average', 'Median', 'Min', 'Max', 'Total'].map(kind => {
    const cells = cols.map(([arr, fmt, canTotal]) => {
      if (kind === 'Total' && !canTotal) return '<span class="pl-cell">—</span>';
      const v = stat(arr, kind);
      return `<span class="pl-cell">${v == null ? '—' : escapeHtml(fmt(v))}</span>`;
    }).join('');
    // blank under #, the label under Level, a dash under Difficulty, then the columns, then two blanks (ID, actions)
    return `<div class="pl-row pl-stat"><span></span><span class="pl-stat-label">${kind}</span><span class="pl-cell">—</span>${cells}<span></span><span></span><span></span></div>`;
  }).join('');
  return `<div class="pl-section-title">Statistics <span class="dim-count">(${done.length} completed)</span></div>${rows}`;
}

// Does the Death Tracker data hold this run? A run from 0 is a death (or the completion) at that % from 0.
function plDtHasRun(id, from, to) {
  const d = window.fx && fx.dtInfo ? fx.dtInfo(id) : null;
  return !!d && (d.runs.has(`${from}-${to}`) || (from === 0 && d.f0.has(to)));
}
const plCheck = (cls, tip) => `<svg class="pl-check ${cls}" viewBox="0 0 20 20" role="img" aria-label="${escapeHtml(tip)}" data-tip="${escapeHtml(tip)}"><circle cx="10" cy="10" r="8.25"/><path d="M6.3 10.3l2.6 2.6 4.9-5.3"/></svg>`;
const plRunCheck = (e, r) => (plDtHasRun(r.id, plStartOf(e) ?? 0, Number(e.percent)) ? plCheck('ok', 'Green: this run is recorded in Death Tracker') : '');

// Your submissions, for the Validity column: level id -> accepted or not. Asked for at most every 5 minutes per list.
const plSubs = {};
function plSubmissionsOf(mode) {
  if (!state.signedIn) return null;
  const s = plSubs[mode] || (plSubs[mode] = { at: 0, map: null });
  if (Date.now() - s.at > 300000) {
    s.at = Date.now();
    window.aredl.getSubmissions(mode).then((data) => {
      const map = new Map();
      (Array.isArray(data) ? data : (data?.data || data?.submissions || data?.items || data?.results || [])).forEach((it) => {
        const id = String(subLevelId(it));
        map.set(id, map.get(id) || /accept|approv/i.test(subStatus(it)));
      });
      s.map = map; renderPersonal();
    }).catch(() => {});
  }
  return s.map;
}
function plValidityHtml(e, r) {
  const mode = tabModes.personal, id = String(r.id), subs = plSubmissionsOf(mode);
  const accepted = state.signedIn && (modeStore[mode].completedIds.has(id) || subs?.get(id) === true);
  const sub = accepted ? plCheck('ok', 'Submission — green: accepted')
    : subs?.has(id) ? plCheck('wait', 'Submission — yellow: submitted, not accepted')
      : plCheck('none', !state.signedIn ? 'Submission — hollow: sign in to check' : !subs ? 'Submission — hollow: not loaded' : 'Submission — hollow: none found');
  const dt = plDtHasRun(r.id, 0, 100) ? plCheck('ok', 'Death Tracker — green: the completion is recorded') : plCheck('none', 'Death Tracker — hollow: no completion recorded');
  return `<span class="pl-cell pl-validity">${sub}${dt}</span>`;
}

// the play and edit buttons of an entry (in a row, and in the runs inside a level)
function plActionButtons(e, r) {
  // the Death Tracker skull: only for a level the mod has data for; a run passes the % it covers
  const dtBtn = (window.fx && fx.dtHas && fx.dtHas(r.id))
    ? `<button type="button" class="icon-tool${plDtHasRun(r.id, plIsDone(e) ? 0 : plStartOf(e) ?? 0, plIsDone(e) ? 100 : Number(e.percent)) ? ' dt-has' : ''}" data-pl-dt="${escapeHtml(String(r.id))}"${plIsDone(e) ? '' : ` data-pl-dt-from="${plStartOf(e) ?? 0}" data-pl-dt-to="${Number(e.percent)}"`} data-tip="Deaths from the Death Tracker mod" aria-label="Show the Death Tracker data"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 9.2a6.5 6.2 0 0 1 13 0c0 1.9-.8 3.2-2 4v2.3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-2.3c-1.2-.8-2-2.1-2-4z"/><circle cx="7.3" cy="9.4" r="1.5" fill="currentColor" stroke="none"/><circle cx="12.7" cy="9.4" r="1.5" fill="currentColor" stroke="none"/><path d="M10 11.6l-.8 1.5h1.6zM8.2 16.3v-2M10 16.3v-1.6M11.8 16.3v-2"/></svg></button>`
    : '';
  return `${dtBtn}${e.video ? `<button type="button" class="icon-tool" data-pl-video="${escapeHtml(e.video)}" data-pl-title="${escapeHtml(r.name || 'Video')}" data-tip="Play in the miniplayer (Ctrl-click: open in the browser)" aria-label="Play the video in the miniplayer"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="15" height="10" rx="3"/><path d="M8.5 7.8v4.4l3.8-2.2z" fill="currentColor"/></svg></button>` : ''}<button class="icon-tool" data-pl-edit="${escapeHtml(e.id)}" data-tip="Edit" aria-label="Edit"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16l1-4 8.5-8.5a1.6 1.6 0 0 1 2.3 2.3L7.3 14.3 4 16Z"/></svg></button>`;
}

function renderPersonal() {
  const el = document.getElementById('plTable');
  if (!el) return;
  const done = plSorted();
  const allRuns = plProgressRows();
  const doneKeys = new Set(done.map(plLevelKey));
  const isNested = (x) => x.e.inLevel === true && doneKeys.has(plLevelKey(x)); // shown inside its level's 100% row
  const progress = allRuns.filter(x => !isNested(x)); // the Runs list
  const nestedByKey = new Map(), looseByKey = new Map();
  allRuns.forEach(x => { const m = isNested(x) ? nestedByKey : looseByKey, k = plLevelKey(x); m.set(k, [...(m.get(k) || []), x]); });
  const byRunOrder = (a, b) => (plStartOf(a.e) ?? 0) - (plStartOf(b.e) ?? 0) || Number(a.e.percent) - Number(b.e.percent);
  const totalPts = done.reduce((sum, x) => sum + (x.r.pointsNum || 0), 0);
  $('#plCount').textContent = plEntries().length
    ? `(${done.length}${totalPts ? ` · ${totalPts.toLocaleString(undefined, { maximumFractionDigits: 2 })} pts` : ''})`
    : '';
  if (!plEntries().length) {
    el.innerHTML = `<div class="state">Nothing in your ${tabModes.personal === 'platformer' ? 'platformer ' : ''}list yet. Press <b>+ Add level</b> to start it.</div>`;
    $('#plProgressWrap').hidden = true;
    return;
  }
  // a stat you can click to copy (same hover + cursor as the level ID in the list)
  const cell = (label, html, raw, extra = '') => (raw == null || raw === '' || raw === '—'
    ? `<span class="pl-cell mono${extra}">—</span>`
    : `<span class="pl-cell mono copyable${extra}" data-copy="${escapeHtml(String(raw))}" data-copy-label="${escapeHtml(label)}" title="Click to copy">${html}</span>`);
  const rowHtml = ({ e, r, rank, hardest }, inProgress) => {
    const days = plDaysSince(e.date);
    const cls = !inProgress ? (rank === 1 ? ' rank1' : rank === 2 ? ' rank2' : rank === 3 ? ' rank3' : '') : '';
    const tag = rank === 1 ? 'CH' : (hardest ? 'H' : '');
    // (H) / (CH) sits beside the number rather than under it, so no row is taller than another
    const first = inProgress
      ? `<span class="pl-pct">${plRunCheck(e, r)}<b>${plRunText(e)}</b></span>`
      : `<span class="pl-rank"><span class="pl-rank-wrap"><b class="rank-badge">${rank}</b>${tag ? `<span class="pl-rank-tag">(${tag})</span>` : ''}</span></span>`;
    const dayText = days != null ? plDaysText(e.date) : '';
    const key = plLevelKey({ e, r }), nested = inProgress ? [] : (nestedByKey.get(key) || []);
    const isOpen = nested.length && plOpenRuns.has(key);
    const toggle = nested.length ? ` data-pl-toggle="${escapeHtml(key)}" tabindex="0" role="button" aria-expanded="${isOpen ? 'true' : 'false'}"` : '';
    const chev = '<svg class="sub-chevron" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l5 5 5-5"/></svg>';
    const nameExtras = nested.length ? `<span class="pl-sub-runs">${nested.length} ${nested.length === 1 ? 'run' : 'runs'}</span>${chev}` : '';
    return `<div class="pl-row${cls}${inProgress ? ' progress' : ''}${nested.length ? ' has-runs' : ''}${isOpen ? ' open' : ''}"${toggle}${inProgress ? ` style="--from:${plStartOf(e) ?? 0}%;--pct:${Number(e.percent)}%"` : ''}>
      ${first}
      <span class="pl-name">${r.jumpId != null ? `<a href="#" class="level-link" data-jump="${escapeHtml(String(r.jumpId))}">${escapeHtml(r.name || '—')}</a>` : escapeHtml(r.name || '—')}${nameExtras}</span>
      <span class="pl-cell">${r.difficulty ? `<span class="pl-diff" style="--c:${PL_DIFFS[r.difficulty] || '#555'}">${escapeHtml(r.difficulty)}</span>` : '—'}</span>
      ${cell('Tier', r.tier != null ? fmtTier(r.tier) : '', r.tier != null ? fmtTier(r.tier) : '')}
      ${cell('AREDL placement', escapeHtml(r.placement), r.placement)}
      ${cell('Points', escapeHtml(r.points), r.points)}
      ${cell('Attempts', e.attempts != null ? Number(e.attempts).toLocaleString() : '', e.attempts != null ? e.attempts : '')}
      ${inProgress ? '' : cell('Completions', String(e.completions ?? 1), e.completions ?? 1)}
      ${cell('Date', plFmtDate(e.date), e.date ? plFmtDate(e.date) : '')}
      ${cell('Version', escapeHtml(e.version || ''), e.version || '')}
      ${cell('Days since', escapeHtml(dayText), dayText, ' dim')}
      ${cell('Level ID', escapeHtml(String(r.id || '')), String(r.id || ''), ' dim')}
      ${inProgress ? '' : plValidityHtml(e, r)}
      <span class="pl-actions-cell">
        ${plActionButtons(e, r)}
      </span>
    </div>`;
  };
  // Sorted by AREDL placement, each level gets a small heading: its name, and how many runs it has
  const runsByLevel = new Map();
  allRuns.forEach(x => { const k = plLevelKey(x); runsByLevel.set(k, [...(runsByLevel.get(k) || []), x.e]); });
  // the runs moved into a level: they open under its 100% row, as a submission opens (no difficulty, tier or points: the level has them)
  const runsPanel = (x) => {
    const key = plLevelKey(x), list = (nestedByKey.get(key) || []).slice().sort(byRunOrder);
    if (!list.length) return '';
    const items = list.map(({ e, r }) => `<div class="pl-run-row">
        <b class="pl-run-pct">${plRunCheck(e, r)}${plRunText(e)}</b>
        <span class="pl-run-bar" style="--from:${plStartOf(e) ?? 0}%;--pct:${Number(e.percent)}%"><i></i></span>
        <span class="pl-run-cell">${e.attempts != null ? Number(e.attempts).toLocaleString() : '—'}</span>
        <span class="pl-run-cell">${e.date ? plFmtDate(e.date) : '—'}</span>
        <span class="pl-run-actions">${plActionButtons(e, r)}</span>
      </div>`).join('');
    return `<div class="collapse pl-runs-collapse${plOpenRuns.has(key) ? ' open' : ''}"><div class="collapse-inner"><div class="pl-runs-body">
      <div class="pl-runs-head"><span class="pl-runs-title">Runs in this level</span><span>Attempts</span><span>Date</span><span class="pl-run-actions">${list.length > 1 ? `<button type="button" class="btn btn-ghost small-btn" data-pl-move-out-all="${escapeHtml(key)}" data-tip="Show all of this level’s runs in the Runs list again">Move all out</button>` : ''}</span></div>${items}</div></div></div>`;
  };
  const rowWithRuns = (x, inProgress) => rowHtml(x, inProgress) + (inProgress ? '' : runsPanel(x));
  const withSubheads = (rows, inProgress, sortMode) => {
    if (sortMode !== 'placement') return rows.map(x => rowWithRuns(x, inProgress)).join('');
    let last = null;
    return rows.map(x => {
      const key = plLevelKey(x);
      let sub = '';
      if (key !== last) {
        last = key;
        const logged = runsByLevel.get(key) || [];
        const n = plRunsNeeded(logged);
        const badge = n
          ? `<span class="pl-sub-runs" title="Fewest runs that together contain every % (${logged.length} logged)">${n} ${n === 1 ? 'run' : 'runs'}</span>`
          : `<span class="pl-sub-runs none" title="${logged.length ? 'These runs don\'t contain every % yet' : 'No runs logged for this level'}">None</span>`;
        sub = `<div class="pl-subhead"><b>${escapeHtml(x.r.name || '—')}</b>${x.r.placement ? `<span class="pl-sub-pos">${escapeHtml(x.r.placement)}</span>` : ''}${badge}</div>`;
      }
      return sub + rowWithRuns(x, inProgress);
    }).join('');
  };
  const head = (first, inProgress) => `<div class="pl-row pl-head">${[first, 'Level', 'Difficulty', 'Tier', 'AREDL', 'Points', 'Attempts', inProgress ? null : 'Completions', 'Date', 'Version', 'Days since', 'ID', inProgress ? null : 'Validity', ''].filter(t => t !== null).map(t => `<span>${t}</span>`).join('')}</div>`;
  el.innerHTML = done.length ? head('#') + withSubheads(done, false, appSettings.plSort) + plStatsHtml(done) : '<div class="state">No completed levels yet.</div>';
  // levels you have progress on (under 100%) sit below, on their own
  const wrap = $('#plProgressWrap');
  wrap.hidden = !progress.length;
  $('#plProgressCount').textContent = `(${progress.length})`;
  $('#plMoveAllIn').hidden = !progress.some(x => doneKeys.has(plLevelKey(x))); // only while some run could still go into its level
  $('#plProgress').innerHTML = progress.length ? head('Run', true) + withSubheads(progress, true, appSettings.plProgressSort) : '';
}

// The Demon difficulties: the tiers each one covers, and its colour. One table for the personal list and for a level's Difficulty.
const DEMON_DIFFS = [
  { name: 'Bizarre Demon', lo: 20, hi: 21, color: '#a63a1b' }, { name: 'Brutal Demon', lo: 22, hi: 22, color: '#9a3216' },
  { name: 'Extreme Demon', lo: 23, hi: 23, color: '#8e2d13' }, { name: 'Radical Demon', lo: 24, hi: 25, color: '#832810' },
  { name: 'Supreme Demon', lo: 26, hi: 27, color: '#78230d' }, { name: 'Ultimate Demon', lo: 28, hi: 28, color: '#6a1f0b' },
  { name: 'Horrendous Demon', lo: 29, hi: 30, color: '#5b1a09' }, { name: 'Inhumane Demon', lo: 31, hi: 32, color: '#4b0e10' },
  { name: 'Slaughter Demon', lo: 33, hi: 34, color: '#3f0f24' }, { name: 'Apocalyptic Demon', lo: 35, hi: 36, color: '#35113f' },
  { name: 'Divine Demon', lo: 37, hi: 38, color: '#2a0f4a' }, { name: 'Silent Demon', lo: 39, hi: null, color: '#1b0a30' },
  { name: 'Infinite Demon', lo: null, hi: null, top: 1, color: '#000000' },
];
// Example levels of each tier (Tier 21 to 39), shown when a difficulty is opened in the difficulties window
const DIFF_EXAMPLES = {
  21: ['Cataclysm', 'HyperSonic', 'Incipient', 'Maths', 'STRATUS'],
  22: ['Crowd Control', 'Cupid', 'HURRICANE', 'Retention', 'sunburn'],
  23: ['Concaved Memories', 'Glide', 'Maybe Possibly Thing', 'Niflheim', 'U235'],
  24: ['Bloodbath', 'Conical Depression', 'Prismatic Haze', 'Triple Six', 'burn to dust'],
  25: ['Artifice', 'Blade of Justice', 'Phobos', 'Sakupen Hell', 'hot rod'],
  26: ['Anoxysm', 'Athanatos', 'Carnage Mode', 'SPEEDRUN', 'SubSonic'],
  27: ['Black Blizzard', 'DMG CTRL', 'Surge of the Shield', 'Void Wave', 'Ziroikabi'],
  28: ['Artificial Ascent', 'Bausha Vortex', 'Crystal', 'Edelweiss', 'Killbot'],
  29: ['Chromatic Haze', 'Erebus', 'Kuzureta', 'Nightshade', 'Timor'],
  30: ['Cybernetic Crescent', 'Shmarley Ville', 'Sink', 'Sonic Wave', 'Yatagarasu'],
  31: ['AKIRA', 'Arctic Lights', 'Nhelv', 'Plasma Pulse Finale', 'Spectrum Cyclone'],
  32: ['Bloodlust', 'Congregation', 'Fog', 'Sazerix', 'Sigma'],
  33: ['Cognition', 'Coral Cave', 'RUST', 'Ragnarok', 'The Rupture'],
  34: ['ConClusion', 'Hard Machine', 'NEUTRA', 'Renevant', 'Sky Shredder'],
  35: ['Critical Heat', 'Oblivion', 'Tartarus', 'The Golden', 'Verdant Landscape'],
  36: ['Collapse', 'Edge of Destiny', 'Midnight', 'The Yangire', 'walter white'],
  37: ['COMBUSTION', 'MINUSdry', 'Saul Goodman', 'Solar Flare', 'poocubed'],
  38: ['Abyss of Darkness', 'Deimos', 'Kyouki', 'Menace', 'Slaughterhouse'],
  39: ['Acheron', 'Anathema', 'Nullscapes', 'Tidal Wave', 'andromeda'],
};
// the tiers of a difficulty that have examples, as [tier, names]
const diffExamples = (d) => Object.keys(DIFF_EXAMPLES).map(Number).filter(t => d.lo != null && t >= d.lo && (d.hi == null || t <= d.hi)).sort((a, b) => a - b).map(t => [t, DIFF_EXAMPLES[t]]);
const PL_DIFFS = Object.fromEntries(DEMON_DIFFS.map(d => [d.name, d.color]));
const diffTierText = (d) => (d.top ? `Top ${d.top}` : d.hi == null ? `Tiers ${d.lo}+` : d.lo === d.hi ? `Tier ${d.lo}` : `Tiers ${d.lo}\u2013${d.hi}`);
// Which difficulty a level is: its tier rounded to the nearest whole number, and the #1 of the classic list is an Infinite Demon whatever its tier.
// Below Tier 20 there is none.
function demonDiffFor(tier, position, mode = 'classic') {
  if (position === 1 && mode !== 'platformer') return DEMON_DIFFS[DEMON_DIFFS.length - 1];
  if (tier == null || tier === '' || !Number.isFinite(Number(tier))) return null;
  const t = Math.round(Number(tier));
  return DEMON_DIFFS.find(d => d.lo != null && t >= d.lo && (d.hi == null || t <= d.hi)) || null;
}
// A level's difficulty for its info and its card. A level with no GDDL tier has none of its own, so it takes the difficulty of the nearest level below it
// (the next position down) that has a tier; that one is an estimate. Returns { diff, estimated }.
function levelDifficulty(level, mode = 'classic') {
  const own = demonDiffFor(level.gddl_tier, level.position, mode);
  if (own) return { diff: own, estimated: false };
  if ((level.gddl_tier != null && level.gddl_tier !== '') || level.position == null) return { diff: null, estimated: false };
  let below = null;
  for (const l of levelsOf(mode)) {
    if (l.position == null || l.position <= level.position || l.gddl_tier == null || l.gddl_tier === '') continue;
    if (!below || l.position < below.position) below = l;
  }
  const d = below ? demonDiffFor(below.gddl_tier, below.position, mode) : null;
  return d ? { diff: d, estimated: true } : { diff: null, estimated: false };
}
const plAutoDifficulty = (tier, position, mode) => { const d = demonDiffFor(tier, position, mode); return d ? d.name : ''; };
// An entry made before Auto existed keeps the difficulty it has; one with none, and every new one, is on Auto.
const plDiffAuto = (e) => (e.auto && typeof e.auto.difficulty === 'boolean' ? e.auto.difficulty : !e.difficulty);
const plPhysicsOf = (e) => (e.auto && e.auto.physics === true ? e.version : e.physics) || '';

// ---- the app's own date picker (no browser one) ----
let calOpen = false;
let calPop = null;
function closeCalendar() {
  if (!calPop) return;
  const pop = calPop;
  calPop = null;
  calOpen = false;
  pop.classList.add('closing');
  setTimeout(() => pop.remove(), 140);
  document.removeEventListener('mousedown', calOutside, true);
  document.removeEventListener('keydown', calKey, true);
  window.removeEventListener('blur', closeCalendar);
}
const calOutside = (e) => { if (calPop && !calPop.contains(e.target) && !e.target.closest('#plDateBtn')) closeCalendar(); };
const calKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeCalendar(); } };

function openCalendar(anchor, iso, onPick) {
  closeCalendar();
  const sel = iso ? plDate(iso) : null;
  const today = new Date();
  let vy = (sel || today).getFullYear(), vm = (sel || today).getMonth(), view = 'days';
  const pop = document.createElement('div');
  pop.className = 'cal-pop';
  document.body.appendChild(pop);
  calPop = pop;
  calOpen = true;
  const pad = (n) => String(n).padStart(2, '0');
  const isoOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
  const monthName = (m, long = true) => new Date(2000, m, 1).toLocaleString(undefined, { month: long ? 'long' : 'short' });

  const render = () => {
    if (view === 'days') {
      const lead = (new Date(vy, vm, 1).getDay() + 6) % 7; // weeks start on Monday
      const dim = new Date(vy, vm + 1, 0).getDate();
      const wk = [...Array(7)].map((_, i) => new Date(2024, 0, 1 + i).toLocaleString(undefined, { weekday: 'short' }).slice(0, 2));
      const todayIso = isoOf(today.getFullYear(), today.getMonth(), today.getDate());
      let cells = '';
      for (let i = 0; i < lead; i++) cells += '<span></span>';
      for (let d = 1; d <= dim; d++) {
        const cur = isoOf(vy, vm, d);
        cells += `<button type="button" class="cal-day${iso === cur ? ' sel' : ''}${cur === todayIso ? ' today' : ''}" data-day="${cur}">${d}</button>`;
      }
      pop.innerHTML = `<div class="cal-head"><button type="button" class="cal-nav" data-cal="prev">‹</button><button type="button" class="cal-title" data-cal="months">${escapeHtml(monthName(vm))} ${vy}</button><button type="button" class="cal-nav" data-cal="next">›</button></div>
        <div class="cal-week">${wk.map(w => `<span>${escapeHtml(w)}</span>`).join('')}</div>
        <div class="cal-grid">${cells}</div>
        <div class="cal-foot"><button type="button" class="cal-link" data-cal="today">Today</button><button type="button" class="cal-link" data-cal="clear">Clear</button></div>`;
    } else {
      pop.innerHTML = `<div class="cal-head"><button type="button" class="cal-nav" data-cal="prevyear">‹</button><button type="button" class="cal-title" data-cal="days">${vy}</button><button type="button" class="cal-nav" data-cal="nextyear">›</button></div>
        <div class="cal-months">${[...Array(12)].map((_, m) => `<button type="button" class="cal-month${m === vm ? ' sel' : ''}" data-month="${m}">${escapeHtml(monthName(m, false))}</button>`).join('')}</div>`;
    }
  };
  const place = () => {
    const r = anchor.getBoundingClientRect();
    const w = pop.offsetWidth, hgt = pop.offsetHeight, PAD = 10;
    const below = window.innerHeight - r.bottom - PAD, above = r.top - PAD;
    const flip = hgt > below && above > below;
    pop.style.left = Math.min(Math.max(r.left, PAD), Math.max(PAD, window.innerWidth - w - PAD)) + 'px';
    pop.style.top = Math.min(Math.max(flip ? r.top - hgt - 6 : r.bottom + 6, PAD), Math.max(PAD, window.innerHeight - hgt - PAD)) + 'px';
    pop.classList.toggle('up', flip);
  };
  pop.addEventListener('click', (e) => {
    const day = e.target.closest('[data-day]');
    if (day) { onPick(day.dataset.day); closeCalendar(); return; }
    const mo = e.target.closest('[data-month]');
    if (mo) { vm = Number(mo.dataset.month); view = 'days'; render(); return; }
    const c = e.target.closest('[data-cal]');
    if (!c) return;
    switch (c.dataset.cal) {
      case 'prev': vm--; if (vm < 0) { vm = 11; vy--; } break;
      case 'next': vm++; if (vm > 11) { vm = 0; vy++; } break;
      case 'months': view = 'months'; break;
      case 'days': view = 'days'; break;
      case 'prevyear': vy--; break;
      case 'nextyear': vy++; break;
      case 'today': onPick(isoOf(today.getFullYear(), today.getMonth(), today.getDate())); closeCalendar(); return;
      case 'clear': onPick(''); closeCalendar(); return;
    }
    render();
  });
  render();
  place();
  document.addEventListener('mousedown', calOutside, true);
  document.addEventListener('keydown', calKey, true);
  window.addEventListener('blur', closeCalendar);
}
function plSetDate(iso) {
  plInput('Date').value = iso || '';
  const [y, m, d] = iso ? String(iso).split('-') : ['', '', ''];
  plInput('Day').value = d || '';
  plInput('Month').value = m || '';
  plInput('Year').value = y || '';
}
// rebuild the ISO date from the three boxes (empty unless it's a real date)
function plSegChanged() {
  const d = Number(plInput('Day').value), m = Number(plInput('Month').value), y = Number(plInput('Year').value);
  let iso = '';
  if (plInput('Day').value && plInput('Month').value && plInput('Year').value.length === 4) {
    const t = new Date(y, m - 1, d);
    if (t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d) iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  plInput('Date').value = iso;
  plInput('Day').parentElement.classList.toggle('bad', !iso && !!(plInput('Day').value || plInput('Month').value || plInput('Year').value));
}
['Day', 'Month', 'Year'].forEach((K, idx, all) => {
  const inp = plInput(K);
  const max = K === 'Year' ? 9999 : (K === 'Month' ? 12 : 31), len = K === 'Year' ? 4 : 2;
  inp.addEventListener('input', () => {
    inp.value = inp.value.replace(/\D/g, '').slice(0, len);
    // a number that can't get any bigger jumps to the next box
    if (idx < 2 && (inp.value.length === len || (inp.value.length === 1 && Number(inp.value) * 10 > max))) plInput(all[idx + 1]).focus();
    plSegChanged();
  });
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Backspace' && !inp.value && idx > 0) { e.preventDefault(); plInput(all[idx - 1]).focus(); }
    else if (e.key === 'ArrowLeft' && inp.selectionStart === 0 && idx > 0) { e.preventDefault(); plInput(all[idx - 1]).focus(); }
    else if (e.key === 'ArrowRight' && inp.selectionStart === inp.value.length && idx < 2) { e.preventDefault(); plInput(all[idx + 1]).focus(); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const cur = Number(inp.value) || (K === 'Year' ? new Date().getFullYear() : 0);
      const next = Math.min(max, Math.max(K === 'Year' ? 1000 : 1, cur + (e.key === 'ArrowUp' ? 1 : -1)));
      inp.value = String(next).padStart(len, '0');
      plSegChanged();
    }
  });
  inp.addEventListener('focus', () => inp.select());
  inp.addEventListener('blur', () => { if (K !== 'Year' && inp.value.length === 1) { inp.value = inp.value.padStart(2, '0'); plSegChanged(); } });
});
$('#plDateBtn').addEventListener('click', () => {
  if (calPop) { closeCalendar(); return; }
  openCalendar($('#plDateField'), plInput('Date').value, plSetDate);
});

// ---- add / edit form ----
const PL_AUTO = [['Name', 'name'], ['Id', 'id'], ['Placement', 'placement'], ['Tier', 'tier'], ['Points', 'points']];
function plInput(k) { return document.getElementById('pl' + k); } // (a declaration, so the date boxes below can use it at load time)

// what each Auto field would be, from the picked level
function plAutoValues(l) {
  if (!l) return { name: '', id: '', placement: '', tier: '', points: '' };
  return {
    name: l.name || '',
    id: l.level_id != null ? String(l.level_id) : '',
    placement: l.position != null ? `Top ${l.position}` : (l.status ? levelStatusLabel({ status: l.status, position: null }) : ''),
    tier: l.gddl_tier != null ? fmtTier(l.gddl_tier) : '',
    points: l.points != null ? formatPoints(l.points) : '',
  };
}
// fields on Auto show the list's value (and are locked); fields off Auto keep what you typed
function plSyncAuto() {
  const vals = plAutoValues(plPicked);
  PL_AUTO.forEach(([K, k]) => {
    const on = plInput('Auto' + K).checked;
    const inp = plInput(K);
    if (on) inp.value = vals[k];
    inp.disabled = on;
  });
  plSyncDifficulty();
}
// Difficulty on Auto follows the tier and AREDL placement shown in the form (whether those are the list's or typed), and is locked
function plSyncDifficulty() {
  const on = plInput('AutoDifficulty').checked;
  const sel = plInput('Difficulty');
  if (on) {
    const tier = parseFloat(String(plInput('Tier').value).replace(',', '.'));
    const top = (String(plInput('Placement').value).match(/^\s*top\s*(\d+)\s*$/i) || [])[1];
    sel.value = plAutoDifficulty(Number.isFinite(tier) ? tier : null, top ? Number(top) : null, plMode);
  }
  sel.disabled = on;
  const btn = sel.closest('.dd') && sel.closest('.dd').querySelector('.dd-btn');
  if (btn) btn.disabled = on;
}
// Physics follows the Version box (with "Phys" shown after it) while its Auto switch is on
function plSyncPhysics() {
  const on = plInput('AutoPhysics').checked;
  const inp = plInput('Physics');
  if (on) inp.value = plInput('Version').value.trim();
  inp.disabled = on;
}
// Under 100%: it isn't completed, so Completions is blanked and the date is the date of the run
function plSyncPercent() {
  const run = plParseRun(plInput('Percent').value);
  const partial = plIsRun(run);
  plInput('Percent').classList.toggle('bad', !run);
  const clears = plInput('Clears');
  clears.disabled = partial;
  if (partial) clears.value = ''; else if (!clears.value) clears.value = '1';
  $('#plDateLabel').textContent = partial ? 'Date of run' : 'Date completed';
}
function plRenderChosen() {
  const el = $('#plChosen');
  el.innerHTML = plPicked
    ? `<span class="pos">${plPicked.position != null ? `#${plPicked.position}` : '—'}</span><strong>${escapeHtml(plPicked.name || '')}</strong><span class="id">${escapeHtml(String(plPicked.level_id ?? ''))}</span>`
    : '<span class="dim">No level chosen yet - search above.</span>';
}
function plRenderResults() {
  const box = $('#plLevelResults');
  const q = $('#plLevelSearch').value.trim().toLowerCase();
  const pool = levelsOf(plMode);
  if (!pool.length) {
    box.innerHTML = '<div class="dim" style="padding:10px;">The level list hasn\'t loaded yet.</div>'; box.hidden = false;
    ensureLevels(plMode).then(() => { if (levelsOf(plMode).length) plRenderResults(); }); // try again once it arrives
    return;
  }
  const list = (q ? pool.filter(l => (l.name || '').toLowerCase().includes(q) || String(l.level_id).includes(q)) : pool).slice(0, 8);
  box.innerHTML = list.length
    ? list.map(l => `<button type="button" class="pl-result" data-pl-pick="${escapeHtml(String(l.level_id))}"><span class="pos">${l.position != null ? `#${l.position}` : '—'}</span><span class="nm">${escapeHtml(l.name)}</span><span class="id">${escapeHtml(String(l.level_id))}</span></button>`).join('')
    : '<div class="dim" style="padding:10px;">No level matches that.</div>';
  box.hidden = false;
}
function plPick(l) {
  plPicked = l;
  $('#plLevelSearch').value = '';
  $('#plLevelResults').hidden = true;
  plRenderChosen();
  plSyncAuto();
}

function plOpen(entry) {
  plEditingId = entry ? entry.id : null;
  plDeleteArmed = false;
  plMode = entry ? (entry.mode || 'classic') : tabModes.personal;
  $('#plModalTitle').textContent = `${entry ? 'Edit entry' : 'Add level'}${plMode === 'platformer' ? ' · Platformer' : ''}`;
  if (!levelsOf(plMode).length) ensureLevels(plMode);
  const del = $('#plDelete');
  del.hidden = !entry;
  del.textContent = 'Delete';
  const live = entry ? plLive(entry) : null;
  plPicked = entry ? (live || entry.snap || { name: entry.snap?.name, level_id: entry.level_id }) : null;
  const auto = (entry && entry.auto) || {}, man = (entry && entry.manual) || {};
  PL_AUTO.forEach(([K, k]) => {
    plInput('Auto' + K).checked = auto[k] !== false;
    plInput(K).value = auto[k] === false ? (man[k] ?? '') : '';
  });
  plInput('AutoDifficulty').checked = entry ? plDiffAuto(entry) : true;
  plInput('Difficulty').value = entry && !plDiffAuto(entry) ? (entry.difficulty || '') : '';
  plInput('Attempts').value = entry?.attempts ?? '';
  plInput('Version').value = entry?.version || appSettings.plLastVersion || '';
  plInput('AutoPhysics').checked = entry ? (entry.auto && entry.auto.physics === true) : true;
  plInput('Physics').value = entry && !(entry.auto && entry.auto.physics === true) ? (entry.physics || '') : '';
  plSyncPhysics();
  plInput('Percent').value = entry ? plRunInput(entry) : 100;
  plInput('Clears').value = entry?.completions ?? 1;
  plSyncPercent();
  plSetDate(entry ? (entry.date || '') : new Date().toISOString().slice(0, 10));
  plInput('Video').value = entry?.video || '';
  $('#plLevelSearch').value = '';
  $('#plLevelResults').hidden = true;
  plRenderChosen();
  plSyncAuto();
  const m = $('#plModal');
  m.hidden = false;
  requestAnimationFrame(() => { m.classList.add('open'); if (!entry) $('#plLevelSearch').focus(); });
}
function plClose() {
  const m = $('#plModal');
  m.classList.remove('open');
  setTimeout(() => { if (!m.classList.contains('open')) m.hidden = true; }, 180);
}

async function plSave() {
  const auto = {}, manual = {};
  PL_AUTO.forEach(([K, k]) => {
    auto[k] = plInput('Auto' + K).checked;
    if (!auto[k]) manual[k] = plInput(K).value.trim();
  });
  auto.physics = plInput('AutoPhysics').checked; // Physics follows Version
  auto.difficulty = plInput('AutoDifficulty').checked; // Difficulty follows the tier (and #1)
  if ((plInput('Day').value || plInput('Month').value || plInput('Year').value) && !plInput('Date').value) { showToast('That date isn\'t complete or valid'); return; }
  const run = plParseRun(plInput('Percent').value);
  if (!run) { showToast('Progress should be like 100, 79 or a run such as 53-79'); return; }
  if (!plPicked && auto.name !== false) { showToast('Choose a level first'); return; }
  if (auto.name === false && !manual.name) { showToast('Type a name or switch Auto back on'); return; }
  const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
  const entry = {
    id: plEditingId || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)),
    mode: plMode,
    level_id: plPicked?.level_id ?? (manual.id || null),
    snap: plPicked ? plSnap(plPicked) : { name: manual.name },
    auto, manual,
    difficulty: auto.difficulty ? '' : plInput('Difficulty').value.trim(),
    attempts: num(plInput('Attempts').value) != null ? Math.max(0, Math.round(num(plInput('Attempts').value))) : null,
    physics: plInput('AutoPhysics').checked ? plInput('Version').value.trim() : plInput('Physics').value.trim(),
    version: plInput('Version').value.trim(),
    completions: plIsRun(run) ? null : Math.max(1, num(plInput('Clears').value) || 1),
    percent: run.end,
    startPercent: run.start,
    date: plInput('Date').value || '',
    video: plInput('Video').value.trim(),
  };
  // a level has one 100% run: more completions of it are counted in Completions
  if (!plIsRun(run)) {
    const key = plLevelKey({ e: entry, r: plResolve(entry) });
    if (personalList.some(x => x.id !== entry.id && (x.mode || 'classic') === plMode && plIsDone(x) && plLevelKey({ e: x, r: plResolve(x) }) === key)) { showToast('This level already has a 100% run. Edit it, or raise its Completions.'); return; }
  }
  const i = personalList.findIndex(x => x.id === entry.id);
  if (i >= 0) personalList[i] = entry; else personalList.push(entry);
  // remember the last physics / version typed, as the starting point for the next entry
  if (entry.version) setSetting('plLastVersion', entry.version);
  if (!(await savePersonal())) return; // the toast already says why; keep the window open so nothing is lost
  renderPersonal();
  plClose();
  showToast(i >= 0 ? 'Entry updated' : 'Level added');
}

function plCsv() {
  const q = (v) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const head = ['#', 'Level', 'Difficulty', 'Tier', 'AREDL Placement', 'Points', 'Attempts', 'Completions', 'Progress %', 'Date', 'Physics', 'Version', 'Days Since', 'ID', 'Video'];
  const line = (rank, { e, r }, completions, progress) => [
    rank, r.name, r.difficulty, r.tier != null ? fmtTier(r.tier) : '', r.placement, r.points, e.attempts ?? '',
    completions, progress, plFmtDate(e.date), plPhysicsOf(e), e.version, plDaysSince(e.date) ?? '', r.id, e.video,
  ].map(q).join(',');
  const lines = [head.join(',')];
  // "#" is the hardest-first rank, with (CH) for the current hardest and (H) for "was the hardest when beaten"
  plSorted().forEach(row => lines.push(line(`${row.rank}${row.rank === 1 ? ' (CH)' : (row.hardest ? ' (H)' : '')}`, row, row.e.completions ?? 1, 100)));
  plProgressRows().forEach(row => lines.push(line('', row, '', plRunInput(row.e))));
  return lines.join('\n');
}

$('#plAddBtn').addEventListener('click', async () => { await loadPersonal(); plOpen(null); });
$('#plCopyBtn').addEventListener('click', () => { if (!plEntries().length) { showToast('Nothing to copy yet'); return; } copyText(plCsv(), 'List as CSV'); });
$('#plSort').addEventListener('change', () => { setSetting('plSort', $('#plSort').value); renderPersonal(); });
$('#plMoveAllIn').addEventListener('click', () => {
  const doneKeys = new Set(plSorted().map(plLevelKey)), rows = plProgressRows().filter(x => !x.e.inLevel && doneKeys.has(plLevelKey(x)));
  rows.forEach(x => plOpenRuns.add(plLevelKey(x)));
  plMoveRuns(rows.map(x => x.e.id), true);
});
$('#plProgressSort').addEventListener('change', () => { setSetting('plProgressSort', $('#plProgressSort').value); renderPersonal(); });
$('#plModalClose').addEventListener('click', plClose);
$('#plCancel').addEventListener('click', plClose);
$('#plSave').addEventListener('click', plSave);
$('#plModal').addEventListener('mousedown', (e) => { if (e.target === $('#plModal')) plClose(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#plModal').hidden && !calOpen) plClose(); });
$('#plModal').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  const t = e.target;
  if (t.tagName === 'INPUT' && t.type !== 'checkbox' && t.id !== 'plLevelSearch') { e.preventDefault(); plSave(); }
});
$('#plLevelSearch').addEventListener('input', plRenderResults);
$('#plLevelSearch').addEventListener('focus', plRenderResults);
// a click anywhere outside the search box and its results closes the results
document.addEventListener('mousedown', (e) => { const box = $('#plLevelResults'); if (!box.hidden && !(e.target.closest && e.target.closest('.pl-picker-box'))) box.hidden = true; }, true);
$('#plLevelResults').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pl-pick]');
  if (!b) return;
  const l = levelOf(plMode, b.dataset.plPick);
  if (l) plPick(l);
});
PL_AUTO.forEach(([K]) => plInput('Auto' + K).addEventListener('change', plSyncAuto));
plInput('AutoDifficulty').addEventListener('change', plSyncDifficulty);
['Tier', 'Placement'].forEach(K => plInput(K).addEventListener('input', plSyncDifficulty)); // a tier or placement you type moves an Auto difficulty too
plInput('AutoPhysics').addEventListener('change', plSyncPhysics);
plInput('Percent').addEventListener('input', plSyncPercent);
plInput('Version').addEventListener('input', plSyncPhysics);
$('#plDelete').addEventListener('click', async () => {
  if (!plDeleteArmed) { plDeleteArmed = true; $('#plDelete').textContent = 'Click again to delete'; return; }
  personalList = personalList.filter(x => x.id !== plEditingId);
  await savePersonal();
  renderPersonal();
  plClose();
  showToast('Entry deleted');
});
// Both tables (completed + in progress) share the same behaviour:
//  - the pencil opens the entry for editing
//  - click a stat to copy it; the figure itself briefly reads "Copied"
function plBindTable(el) {
  el.addEventListener('click', (e) => {
    const idsOf = (key, nested) => plProgressRows().filter(x => plLevelKey(x) === key && (x.e.inLevel === true) === nested).map(x => x.e.id);
    const mv = e.target.closest('[data-pl-move-out], [data-pl-move-out-all]');
    if (mv) {
      if (mv.dataset.plMoveOut) plMoveRuns([mv.dataset.plMoveOut], false);
      else if (mv.dataset.plMoveOutAll) plMoveRuns(idsOf(mv.dataset.plMoveOutAll, true), false);
      return;
    }
    const tog = e.target.closest('.pl-row[data-pl-toggle]');
    if (tog && !e.target.closest('a, button, .copyable')) { plToggleRuns(tog); return; }
    const editBtn = e.target.closest('button[data-pl-edit]');
    if (editBtn) {
      const entry = personalList.find(x => x.id === editBtn.dataset.plEdit);
      if (entry) plOpen(entry);
      return;
    }
    const cellEl = e.target.closest('.pl-cell.copyable');
    if (!cellEl || cellEl._copying) return;
    copyText(cellEl.dataset.copy, cellEl.dataset.copyLabel, { silent: true });
    cellEl._copying = true;
    const original = cellEl.innerHTML;
    cellEl.textContent = 'Copied';
    cellEl.classList.add('copied');
    setTimeout(() => { cellEl.innerHTML = original; cellEl.classList.remove('copied'); cellEl._copying = false; }, 900);
  });
}
// the 100% row of a level with runs opens and closes, like a submission
function plToggleRuns(row) {
  const key = row.dataset.plToggle, open = !plOpenRuns.has(key);
  if (open) plOpenRuns.add(key); else plOpenRuns.delete(key);
  row.classList.toggle('open', open); row.setAttribute('aria-expanded', open ? 'true' : 'false');
  const panel = row.nextElementSibling; if (panel && panel.classList.contains('pl-runs-collapse')) panel.classList.toggle('open', open);
}
$('#plTable').addEventListener('keydown', (e) => { const row = e.target.closest && e.target.closest('.pl-row[data-pl-toggle]'); if (row && e.target === row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); plToggleRuns(row); } });
plBindTable($('#plTable'));
plBindTable($('#plProgress'));

// ---------------------------------------------------------------------------
// Leaderboard (/aredl/leaderboard) - one page at a time, 50 players per page
// ---------------------------------------------------------------------------
// board: players | countries. order: how the players are sorted (Pure.LB_ORDERS). country: the ISO 3166-1 numeric code the players are filtered by, or null.
// Order and country are kept when the Classic / Platformer dropdown changes, and they are part of what Back / forward return to.
const lbState = { page: 1, data: null, loading: false, error: null, board: 'players', order: 'TotalPoints', country: null, seq: 0 };

async function loadLeaderboard(page = lbState.page) {
  const release = holdTab($('#lbTable')); // the page keeps its height while the rows are swapped
  const token = ++lbState.seq; // a newer choice (page, sorting, country, board) makes an older answer unwanted
  lbState.loading = true;
  lbState.error = null;
  renderLeaderboard();
  let data = null, failure = null;
  try {
    data = lbState.board === 'countries'
      ? await window.aredl.getCountries(page, tabModes.leaderboard)
      : await window.aredl.getLeaderboard(page, tabModes.leaderboard, 50, lbState.order, lbState.country);
  } catch (err) {
    failure = err;
  }
  if (token !== lbState.seq) { release(); return; } // (the newer load draws the page)
  if (failure) {
    lbState.error = errMsg(failure);
  } else {
    lbState.data = data;
    if (page !== lbState.page) $('.lb-scroll').scrollTop = 0; // a new page starts at its top
    lbState.page = page;
    const raw = $('#lbRawZone'); if (raw) raw.innerHTML = lbState.data ? rawDetails(`Full API response (${lbState.board === 'countries' ? 'countries' : 'players'}${lbState.board === 'players' ? `, ${Pure.LB_ORDERS.find(o => o[0] === lbState.order)[1].toLowerCase()}${lbState.country != null ? `, country ${lbState.country}` : ''}` : ''}, page ${page})`, lbState.data) : '';
  }
  lbState.loading = false;
  renderLeaderboard();
  release();
}

function renderLeaderboard() {
  const table = $('#lbTable');
  const d = lbState.data;
  lbSyncControls();
  table.classList.toggle('loading', lbState.loading && !!d);
  if (!d) { $('#lbPager').innerHTML = ''; $('#lbCount').textContent = ''; $('#lbInfo').textContent = ''; }
  if (lbState.loading && !d) { table.innerHTML = '<div class="state"><div class="spinner"></div>Loading…</div>'; return; }
  if (lbState.error && !d) { table.innerHTML = `<div class="state error">Couldn't load the leaderboard (${escapeHtml(lbState.error)}).</div>`; return; }
  if (!d) return;
  if (lbState.board === 'countries') return renderCountriesBoard(d);
  const all = Array.isArray(d) ? d : (d.data || d.items || []);
  const q = ($('#lbSearch').value || '').trim().toLowerCase();
  const rows = q ? all.filter(r => (personName(r.user) || '').toLowerCase().includes(q) || String(r.user && r.user.username || '').toLowerCase().includes(q)) : all;
  const pages = d.pages || 1, per = d.per_page || all.length || 50;
  $('#lbCount').textContent = d.count != null ? `(${Number(d.count).toLocaleString()} players)` : '';
  const when = d.last_refreshed && new Date(d.last_refreshed).getFullYear() > 1971 ? ` · updated ${formatRelativeTime(new Date(d.last_refreshed))}` : '';
  $('#lbInfo').textContent = `Page ${lbState.page} of ${pages}${when}${lbState.error ? ` · ${lbState.error}` : ''}`;

  const hardestName = (h) => (h && typeof h === 'object') ? (h.name || (h.level && h.level.name) || '') : (h || '');
  const clanLabel = (c) => (c && typeof c === 'object') ? (c.tag || c.name || c.global_name || '') : (c || '');
  const head = ['#', 'Player', 'Points', 'Pack points', 'Extremes', 'Hardest', 'Clan', 'Other ranks'];
  const body = rows.map(r => {
    const u = r.user || {};
    const rank = Pure.leaderboardRank(r, lbState.order, lbState.country != null); // the rank of the chosen sorting (inside the country while one is filtered on)
    const cls = rank === 1 ? ' rank1' : rank === 2 ? ' rank2' : rank === 3 ? ' rank3' : '';
    const av = avatarUrl(u);
    const clan = clanLabel(r.clan);
    return `<div class="lb-row${cls}">
      <span class="lb-rank"><b class="rank-badge">${rank || '—'}</b></span>
      <span class="lb-player">
        ${av ? `<img class="lb-avatar" src="${escapeHtml(av)}" alt="" loading="lazy">` : '<span class="lb-avatar ph"></span>'}
        <span class="lb-flag">${lbFlagHtml(r.country ?? u.country)}</span>
        <a href="#" class="level-link" data-lookup-publisher="${escapeHtml(String(u.id || ''))}">${escapeHtml(personName(u) || 'Unknown')}</a>
      </span>
      <span class="lb-num strong">${escapeHtml(formatPoints(r.total_points))}</span>
      <span class="lb-num dim">${escapeHtml(formatPoints(r.pack_points))}</span>
      <span class="lb-num">${Number(r.extremes || 0).toLocaleString()}</span>
      <span class="lb-text">${escapeHtml(hardestName(r.hardest) || '—')}</span>
      <span class="lb-text">${clan ? `<span class="lb-clan">${escapeHtml(clan)}</span>` : '—'}</span>
      <span class="lb-ranks">
        <span class="fav-pill" data-tip="Extremes rank">E ${r.extremes_rank || '—'}</span>
        <span class="fav-pill" data-tip="Raw rank">R ${r.raw_rank || '—'}</span>
        <span class="fav-pill" data-tip="Hardest rank">H ${r.hardest_rank || '—'}</span>
        ${r.country_rank ? `<span class="fav-pill" data-tip="Rank in their country">C ${r.country_rank}</span>` : ''}
      </span>
    </div>`;
  }).join('');
  table.innerHTML = `<div class="lb-row lb-head">${head.map(t => `<span>${t}</span>`).join('')}</div>${body || `<div class="state">${all.length || lbState.country == null ? 'No players match.' : 'No players from this country in this list.'}</div>`}`;

  renderLbPager(pages, per);
}

// First / previous / page box / next / last - shared by the players and countries boards.
function setLbBoard(value, { push = true } = {}) {
  lbState.board = value;
  lbState.data = null;
  const sel = document.getElementById('lbBoard');
  if (sel && sel.value !== value) sel.value = value;
  $('#lbSearch').placeholder = value === 'countries' ? 'Search countries' : 'Search this page';
  lbSyncControls();
  loadLeaderboard(1);
  if (push) pushNavState();
}
// The sorting and the country filter apply to the players board only: the sorting dropdown and the filter row are shown there and nowhere else.
function lbSyncControls() {
  // the list, board and sorting menus live in the panel under the title
  const bar0 = document.getElementById('lbBar');
  const menus = ['leaderboardMode', 'lbBoard', 'lbOrder'].map(id => document.getElementById(id)).filter(Boolean).map(el => el.closest('.dd') || el);
  if (bar0 && menus.some(el => el.parentElement !== bar0)) bar0.prepend(...menus);
  const players = lbState.board === 'players';
  const order = document.getElementById('lbOrder');
  if (order) {
    if (order.value !== lbState.order) order.value = lbState.order;
    const dd = order.closest('.dd'); if (dd) dd.style.display = players ? '' : 'none';
  }
  const on = players && lbState.country != null;
  const bar = document.getElementById('lbFilters');
  if (!bar) return;
  bar.hidden = !on;
  if (on) $('#lbCountryChip').innerHTML = `${countryFlagHtml(lbState.country, 16)}<span>${escapeHtml(countryName(lbState.country) || `Country ${lbState.country}`)}</span>`;
}
// Sort the players another way and / or filter them by one country (null = everyone); both start the list again from page 1.
function setLbView({ order = lbState.order, country = lbState.country } = {}, { push = true } = {}) {
  const nextOrder = Pure.LB_ORDERS.some(o => o[0] === order) ? order : 'TotalPoints';
  const nextCountry = Number.isInteger(country) && country > 0 ? country : null;
  const changed = nextOrder !== lbState.order || nextCountry !== lbState.country;
  lbState.order = nextOrder;
  lbState.country = nextCountry;
  lbSyncControls();
  if (!changed) return;
  lbState.data = null;
  loadLeaderboard(1);
  if (push) pushNavState();
}
// A country as the number the leaderboard filters by (ISO 3166-1 numeric); the lists send it as that number, but a letter code is turned into one too.
function toNumericCountry(code) {
  if (code == null || code === '') return null;
  const s = String(code).trim();
  if (/^\d+$/.test(s)) { const n = Number(s); return n > 0 && n < 1000 ? n : null; }
  const a2 = toAlpha2(s);
  const hit = a2 && Object.keys(ISO_NUMERIC_TO_ALPHA2).find(k => ISO_NUMERIC_TO_ALPHA2[k] === a2);
  return hit ? Number(hit) : null;
}
// A player's flag on the leaderboard: it filters the list by that country (the countries board and other pages still open the country's page).
function lbFlagHtml(code) {
  const flag = countryFlagHtml(code, 18);
  const num = toNumericCountry(code);
  if (!flag || num == null) return flag;
  return `<a href="#" class="flag-link" data-lb-country="${num}" title="Show only players from this country">${flag}</a>`;
}
// A page-number box: only digits can be typed, and the number is held between 1 and the last page while typing
// (typing a 9 in a 6-page list gives 6). An empty box is fine until it is left or Enter is pressed.
function clampPageBox(input, max) {
  if (!input) return;
  const digits = String(input.value).replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '');
  if (!digits) { input.value = ''; return; }
  const n = Math.min(Number(digits), Math.max(1, max || 1));
  const next = String(Math.max(1, n));
  if (input.value !== next) { const atEnd = input.selectionStart === input.value.length; input.value = next; if (atEnd) input.setSelectionRange(next.length, next.length); }
}
function renderLbPager(pages, per) {
  const p = lbState.page;
  $('#lbPager').innerHTML = pages > 1
    ? `<button class="btn btn-ghost" data-lb-page="1" ${p <= 1 ? 'disabled' : ''} title="First page" aria-label="First page">«</button>
       <button class="btn btn-ghost" data-lb-page="${p - 1}" ${p <= 1 ? 'disabled' : ''}>‹ Previous</button>
       <span class="lb-page-info">Page
         <input class="lb-page-input" id="lbPageInput" type="text" inputmode="numeric" autocomplete="off" value="${p}" aria-label="Go to page">
         / ${pages} · ${per} per page</span>
       <button class="btn btn-ghost" id="lbGoBtn" title="Go to that page">Go</button>
       <button class="btn btn-ghost" data-lb-page="${p + 1}" ${p >= pages ? 'disabled' : ''}>Next ›</button>
       <button class="btn btn-ghost" data-lb-page="${pages}" ${p >= pages ? 'disabled' : ''} title="Last page" aria-label="Last page">»</button>`
    : '';
  lbState.pages = pages;
}


// The countries board (/leaderboard/countries). Its columns come from the numbers each row carries.
const COUNTRY_SKIP_KEYS = new Set(['rank', 'country', 'country_code', 'id', 'name', 'country_name', 'position']);
function renderCountriesBoard(d) {
  const table = $('#lbTable');
  const all = Array.isArray(d) ? d : (d.data || d.items || d.countries || []);
  const q = ($('#lbSearch').value || '').trim().toLowerCase();
  const codeOf = (r) => r.country ?? r.country_code ?? r.id ?? null;
  const nameOf = (r) => r.name || r.country_name || countryName(codeOf(r)) || (codeOf(r) != null ? `Country ${codeOf(r)}` : '—');
  const rows = q ? all.filter(r => nameOf(r).toLowerCase().includes(q)) : all;
  const pages = d.pages || 1, per = d.per_page || all.length || 50;
  $('#lbCount').textContent = `(${Number(d.count ?? all.length).toLocaleString()} countries)`;
  $('#lbInfo').textContent = pages > 1 ? `Page ${lbState.page} of ${pages}` : '';
  // numeric columns, taken from the first row that has them
  const sample = all.find(r => r && typeof r === 'object') || {};
  const cols = Object.entries(sample).filter(([k, v]) => typeof v === 'number' && !COUNTRY_SKIP_KEYS.has(k)).map(([k]) => k).slice(0, 6);
  const grid = `grid-template-columns:56px minmax(150px,1.6fr) repeat(${Math.max(cols.length, 1)}, minmax(64px,1fr));`;
  // points are stored in tenths (like the players board); counts such as players or extremes are shown as they are
  const numCell = (k, v) => (/point/i.test(k) ? formatPoints(v) : Number(v).toLocaleString());
  const head = ['#', 'Country', ...cols.map(humanizeKey)];
  const body = rows.map((r, i) => {
    const rank = r.rank ?? ((lbState.page - 1) * per + all.indexOf(r) + 1); // its place, not its row among the search results
    const cls = rank === 1 ? ' rank1' : rank === 2 ? ' rank2' : rank === 3 ? ' rank3' : '';
    const code = codeOf(r);
    return `<div class="lb-row${cls}" style="${grid}">
      <span class="lb-rank"><b class="rank-badge">${escapeHtml(String(rank))}</b></span>
      <span class="lb-player">
        <span class="lb-flag">${countryFlagHtml(code, 22)}</span>
        <a href="#" class="level-link" data-country="${escapeHtml(String(code))}">${escapeHtml(nameOf(r))}</a>
      </span>
      ${cols.map((k, ci) => `<span class="lb-num${ci === 0 ? ' strong' : ' dim'}">${escapeHtml(numCell(k, r[k]))}</span>`).join('')}
    </div>`;
  }).join('');
  table.innerHTML = `<div class="lb-row lb-head" style="${grid}">${head.map(t => `<span>${escapeHtml(t)}</span>`).join('')}</div>${body || '<div class="state">No countries match.</div>'}`;
  renderLbPager(pages, per);
}
let lbTyping = 0; // one redraw per frame however fast the typing
$('#lbSearch').addEventListener('input', () => { cancelAnimationFrame(lbTyping); lbTyping = requestAnimationFrame(renderLeaderboard); });
$('#lbCountryClear').addEventListener('click', () => setLbView({ country: null }));
$('#lbRefreshBtn').addEventListener('click', () => loadLeaderboard(lbState.page));
$('#lbPager').addEventListener('click', (e) => {
  const b = e.target.closest('[data-lb-page]');
  if (b && !b.disabled) loadLeaderboard(Number(b.dataset.lbPage));
  else if (e.target.closest('#lbGoBtn')) lbGoToTyped();
});
$('#lbPager').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'lbPageInput') lbGoToTyped(); });
$('#lbPager').addEventListener('input', (e) => { if (e.target.id === 'lbPageInput') clampPageBox(e.target, lbState.pages); });
$('#lbPager').addEventListener('focusout', (e) => { if (e.target.id === 'lbPageInput' && !e.target.value) e.target.value = lbState.page; }); // left empty: back to the current page
function lbGoToTyped() {
  const n = Math.round(Number($('#lbPageInput').value));
  if (!Number.isFinite(n)) return;
  const page = Math.min(Math.max(n, 1), lbState.pages || n);
  if (page !== lbState.page) loadLeaderboard(page); else $('#lbPageInput').value = page;
}

// ---------------------------------------------------------------------------
// Context menu
//
// To add an option to the right-click menu on levels, push one more item
// onto the array returned by levelMenuItems() below:
//   { label: 'Text shown', onClick: () => { ... } }
// Optional: `danger: true` for a red item, and `separator: true` (alone) for
// a divider line. To give a different kind of thing its own menu, build an
// items array the same way and call showContextMenu(x, y, items).
// ---------------------------------------------------------------------------
// Where a level lives on the website. (Platformer levels are on the platformer side of the site - change here if that path moves.)
const levelWebUrl = (id, mode) => (mode === 'platformer' ? `https://aredl.net/platformer/list/${id}` : `https://aredl.net/list/${id}`);
function levelMenuItems(level) {
  const fav = isFavourite(level.level_id);
  return [
    { label: 'Copy AREDL link', onClick: () => copyText(levelWebUrl(level.level_id, modeOfLevel(level)), 'AREDL link') },
    { label: 'Copy level ID', onClick: () => copyText(level.level_id, 'Level ID') },
    { label: 'Open in AREDL', onClick: () => window.open(levelWebUrl(level.level_id, modeOfLevel(level)), '_blank', 'noopener') },
    { label: 'Search on YouTube', onClick: () => window.open(youtubeSearchUrl(level.name), '_blank', 'noopener') },
    { label: 'Add to video queue', onClick: () => window.fx && fx.queueAdd([level]) },
    { label: 'Export level card…', onClick: () => window.fx && fx.openLevelCard(level) },
    { separator: true },
    { label: fav ? 'Remove from favourites' : 'Add to favourites', onClick: () => toggleFavourite(level) },
    { label: isFollowing(level.level_id) ? 'Unfollow level' : 'Follow level', onClick: () => toggleFollow(level) },
    { label: 'Add to a list…', onClick: () => window.fx && fx.openListsMenu(level) },
    { separator: true },
    ...pictureMenuItems(level),
  ];
}
// the picture this level uses as its backdrop: switch it for this level, or go back to the setting
function pictureMenuItems(level) {
  const own = thumbOverrides.has(String(level.level_id)), now = thumbSourceOf(level.level_id);
  const aredl = { label: 'Use AREDL’s picture for this level', onClick: () => setThumbOverride(level, 'aredl') };
  const yt = { label: 'Use YouTube’s picture for this level', onClick: () => setThumbOverride(level, 'youtube') };
  // with a custom backdrop the default is that file, so both pictures are offered; otherwise the one that is not in use
  const items = customBg.on ? (own ? [thumbOverrides.get(String(level.level_id)) === 'aredl' ? yt : aredl] : [aredl, yt]) : [now === 'aredl' ? yt : aredl];
  if (own) items.push({ label: customBg.on ? 'Use the custom backdrop for this level' : 'Use the default picture for this level', onClick: () => setThumbOverride(level, null) });
  return items;
}

// The tour pins its demo menu: scrolling, resizing, losing focus or a stray click then leave it open until the tour closes it.
let ctxPinned = false;
window.pinContextMenu = (on) => { ctxPinned = !!on; };
function hideContextMenuSoft() { if (!ctxPinned) hideContextMenu(); }
function hideContextMenu() {
  const m = document.getElementById('ctxMenu');
  if (!m) return;
  m.id = ''; // free the id right away; the old menu just finishes its closing animation
  m.classList.add('closing');
  setTimeout(() => m.remove(), 140);
}

function showContextMenu(x, y, items, opts = {}) {
  // `instant` swaps the open menu for a new one in place, with no closing / opening animation (used when a menu's contents update)
  if (opts.instant) { const old = document.getElementById('ctxMenu'); if (old) old.remove(); } else hideContextMenu();
  const menu = document.createElement('div');
  menu.id = 'ctxMenu';
  menu.className = 'ctx-menu' + (opts.instant ? ' no-anim' : '');
  if (opts.owner) menu.dataset.owner = opts.owner;
  items.forEach(item => {
    if (item.header) { // a line of text, not a button
      const head = document.createElement('div');
      head.className = 'ctx-head' + (item.dim ? ' dim' : '');
      const strong = document.createElement('strong');
      strong.textContent = item.header;
      head.appendChild(strong);
      if (item.sub) { const sub = document.createElement('small'); sub.textContent = item.sub; head.appendChild(sub); }
      menu.appendChild(head);
      return;
    }
    if (item.separator) {
      const sep = document.createElement('div');
      sep.className = 'ctx-sep';
      menu.appendChild(sep);
      return;
    }
    const btn = document.createElement('button');
    btn.className = 'ctx-item' + (item.danger ? ' danger' : '');
    if (item.color) {
      const dot = document.createElement('i');
      dot.className = 'ctx-dot';
      dot.style.background = item.color;
      btn.appendChild(dot);
    }
    btn.appendChild(document.createTextNode(item.label));
    if (item.checked) {
      const tick = document.createElement('span');
      tick.className = 'ctx-tick';
      tick.textContent = '✓';
      btn.appendChild(tick);
    }
    if (item.disabled) btn.disabled = true;
    btn.addEventListener('click', () => {
      if (item.keepOpen) { item.onClick(); return; }
      hideContextMenu();
      item.onClick();
    });
    menu.appendChild(btn);
  });
  document.body.appendChild(menu);
  // keep it fully on screen
  menu.style.maxHeight = (window.innerHeight - 20) + 'px';
  const r = { width: menu.offsetWidth, height: menu.offsetHeight }; // layout size, not the animated (scaled) box
  menu.style.left = Math.max(10, Math.min(x, window.innerWidth - r.width - 10)) + 'px';
  menu.style.top = Math.max(10, Math.min(y, window.innerHeight - r.height - 10)) + 'px';
}

// ---- The music button on a level: search the song on YouTube / Spotify, or open it on Newgrounds ----
// Nothing is fetched until the button is clicked; the name is then looked up once and remembered.
const songInfoCache = new CappedMap(3000); // song id -> { info: { name, artist } or null, error, epoch (the refresh count it was looked up at) }
let songMenuToken = 0;
// the words to search for: name + artist, without the stray " - " that titles like "Artist - Song" carry
const songSearchWords = (info) => [info.name, info.artist].filter(Boolean).join(' ').replace(/\s+[-–—|]+\s+/g, ' ').replace(/\s+/g, ' ').trim();
const songNgUrl = (id) => `https://www.newgrounds.com/audio/listen/${id}`;
let songMenuLevelId = null; // the level whose music button opened the menu (to count the OTHER levels that use the song)
function songMenuItems(id, info, { retry } = {}) {
  const open = (url) => () => window.open(url, '_blank', 'noopener');
  const q = info ? encodeURIComponent(songSearchWords(info)) : '';
  const ng = { label: 'Open in Newgrounds', onClick: open(songNgUrl(id)) };
  const others = window.fx ? fx.otherLevelsWithSong(id, songMenuLevelId) : 0;
  const othersItem = others ? [{ label: `Other levels with this song (${others})`, onClick: () => fx.showSongLevels(id) }] : [];
  if (info === 'loading') return [
    { header: 'Looking up the song…', dim: true },
    { label: 'Search on YouTube', disabled: true, onClick() {} },
    { label: 'Search on Spotify', disabled: true, onClick() {} },
    ng,
    ...othersItem,
  ];
  if (!info) return [
    { header: 'Couldn’t get the song name', sub: retry && retry.error ? retry.error : 'Check your connection and try again', dim: true },
    { label: 'Try again', onClick: retry.run },
    ng,
    ...othersItem,
    { separator: true },
    { label: 'Copy song ID', onClick: () => copyText(id, 'Song ID') },
  ];
  return [
    { header: info.name, sub: info.artist ? `by ${info.artist}` : '' },
    { separator: true },
    { label: 'Search on YouTube', onClick: open(`https://www.youtube.com/results?search_query=${q}`) },
    { label: 'Search on Spotify', onClick: () => { window.aredl.openSpotifySearch(songSearchWords(info)).catch(() => {}); } }, // opens the Spotify app if it's installed, the website if not
    ng,
    ...othersItem,
    { separator: true },
    { label: 'Copy song name', onClick: () => copyText(info.name, 'Song name') },
    { label: 'Copy song ID', onClick: () => copyText(id, 'Song ID') },
  ];
}
// A song never changes, so each one is looked up once and the answer (or the failure) is kept. It is only looked
// up again when a Refresh has happened since, or when you press "Try again".
async function openSongMenu(btn, { force = false } = {}) {
  const id = btn.dataset.songMenu;
  songMenuLevelId = btn.dataset.songLevel || null;
  const r = btn.getBoundingClientRect();
  const x = r.left, y = r.bottom + 6;
  const token = ++songMenuToken, owner = `song:${token}`;
  const show = (items, instant) => showContextMenu(x, y, items, { owner, instant });
  const stillOpen = () => { const m = document.getElementById('ctxMenu'); return !!m && m.dataset.owner === owner; };
  const retry = (error) => ({ retry: { run: () => { openSongMenu(btn, { force: true }); }, error } });
  const entry = songInfoCache.get(id);
  if (entry && entry.epoch === refreshEpoch && !force) { // answered since the last refresh: nothing to fetch
    show(songMenuItems(id, entry.info, retry(entry.error)));
    return;
  }
  const epoch = refreshEpoch;
  const recheck = force || !!entry; // after a refresh (or "Try again") ask again instead of trusting what was saved
  show(songMenuItems(id, 'loading'));
  let res;
  try { res = await window.aredl.getSongInfo(Number(id), { force: recheck }); } catch (err) { res = { ok: false, error: err.message }; }
  // remember the answer even if the menu was closed while it loaded
  songInfoCache.set(id, res && res.ok
    ? { info: { name: res.name, artist: res.artist }, epoch }
    : { info: null, error: res && res.error, epoch });
  if (res && res.ok) rememberSong(id, { name: res.name, artist: res.artist }); // now known everywhere: cards, search
  if (!stillOpen()) return; // closed (or replaced) while it was loading
  const done = songInfoCache.get(id);
  show(songMenuItems(id, done.info, retry(done.error)), true);
}
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-song-menu]');
  if (btn) { e.preventDefault(); openSongMenu(btn); }
});
// the “more” button beside the song ID in a level's Song box (single level and multi-select): the song menu (other levels with that song, and nongs)
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-song-id]');
  if (!b) return;
  e.preventDefault();
  if (window.fx && fx.openSongLevels) fx.openSongLevels(b.dataset.songId, b.dataset.songLevel || null);
});
// "Load name" in a level's Song box
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-song-load]');
  if (!b) return;
  e.preventDefault();
  const id = b.dataset.songLoad;
  b.disabled = true; b.textContent = 'Loading…';
  let res;
  try { res = await window.aredl.getSongInfo(Number(id), {}); } catch (err) { res = { ok: false, error: err.message }; }
  if (res && res.ok) {
    songInfoCache.set(id, { info: { name: res.name, artist: res.artist }, epoch: refreshEpoch });
    rememberSong(id, { name: res.name, artist: res.artist }); // redraws the Song box, favourites and search
  } else if (b.isConnected) {
    b.disabled = false; b.textContent = 'Try again';
    b.title = (res && res.error) || 'The name couldn’t be found';
  }
});

document.addEventListener('contextmenu', (e) => {
  const row = e.target.closest('.list-row, .fav-card, .follow-card');
  if (!row) { hideContextMenuSoft(); return; }
  const level = anyLevel(row.dataset.levelId);
  const levelId = row.dataset.levelId;
  e.preventDefault();
  // Favourites can still be managed before/without the full list being loaded.
  const saved = state.favourites.find(f => String(f.level_id) === String(levelId)) || state.following.find(f => String(f.level_id) === String(levelId)) || {};
  const target = level || { level_id: levelId, name: saved.name || '', mode: saved.mode || 'classic' };
  showContextMenu(e.clientX, e.clientY, levelMenuItems(target));
});
document.addEventListener('mousedown', (e) => { if (!e.target.closest('#ctxMenu') && !e.target.closest('#tour')) hideContextMenuSoft(); }); // (clicking the tour's own card or dimmed area must not dismiss the demo menu)
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideContextMenu(); });
window.addEventListener('blur', () => { if (!document.getElementById('tour')) hideContextMenuSoft(); }); // (during the tour a player window coming back can take the focus for a moment: that must not close the demo menu)
window.addEventListener('resize', hideContextMenuSoft);
document.addEventListener('scroll', hideContextMenuSoft, true);

// Click-to-copy values (Level ID, Song ID in the level info block)
document.addEventListener('click', (e) => {
  const el = e.target.closest('.copyable');
  if (el && !el.classList.contains('pl-cell')) copyText(el.dataset.copy, el.dataset.copyLabel);
});

$('#list').addEventListener('click', (e) => {
  const row = e.target.closest('.list-row');
  if (!row) return;
  const level = state.levels.find(l => String(l.id) === row.dataset.id);
  if (!level) return;
  if (e.ctrlKey || e.metaKey) toggleMultiSelect(level);
  else selectLevel(level);
});

document.addEventListener('click', (e) => {
  const link = e.target.closest('[data-lookup-publisher]');
  if (link) {
    e.preventDefault();
    const from = link.closest('#tab-list') ? tabModes.list : link.closest('#tab-leaderboard') ? tabModes.leaderboard : null;
    if (from) setProfileMode(from);
    showTab('profile');
    $('#profileLookup').value = link.dataset.lookupPublisher;
    lookupProfile(link.dataset.lookupPublisher);
  }
  const lbFlag = e.target.closest('[data-lb-country]'); // a flag on the players board: show only that country's players
  if (lbFlag) { e.preventDefault(); setLbView({ country: Number(lbFlag.dataset.lbCountry) }); return; }
  const country = e.target.closest('[data-country]'); // a flag or country name: open that country in the profile
  if (country) {
    e.preventDefault();
    const from = country.closest('#tab-leaderboard') ? tabModes.leaderboard : null;
    if (from) setProfileMode(from);
    openCountry(country.dataset.country);
  }
});

// The blurred backdrop follows the last level you looked at and stays put
// while you move between tabs. It only changes when a new level's video loads.
// ---- Adaptive Glass: the accent colour follows the backdrop ----
let currentBgVid = null;

// ---- where a level's picture comes from ----
// YouTube's thumbnail of its video, AREDL's own picture of the level (published by AREDL, for every level), or one custom file.
// A picture is named by a key: a YouTube id, 'a:<level id>' for AREDL's, or 'custom'.
const AREDL_THUMBS = 'https://raw.githubusercontent.com/All-Rated-Extreme-Demon-List/Thumbnails/main';
const GD_RATE_PICS = 'https://gdbrowser.com/assets/difficulties/'; // the rate pictures (only pictures come from there; the details come from the game server)
let thumbOverrides = new Map();   // level id -> 'youtube' | 'aredl' (chosen for one level; wins over the setting)
let thumbRev = 0;                 // changes when "refresh level pictures" is used, so AREDL's pictures are fetched again
const picLogged = new Set();      // pictures already written to the request log this session (the browser keeps them after the first load)
function logPic(url, ok) { if (!(url.startsWith(AREDL_THUMBS) || url.startsWith(GD_RATE_PICS) || url.startsWith('https://img.youtube.com/vi/')) || picLogged.has(url)) return; picLogged.add(url); try { window.aredl.logPicRequest(url, ok); } catch { /* the log is optional */ } }
function refreshAredlPictures() { // AREDL's pictures are loaded again, including levels that had none last time
  thumbRev = Date.now(); setSetting('thumbRev', thumbRev);
  aredlMissing.clear(); picLogged.clear(); adaptiveCache.clear(); shaderCache.clear();
  refreshPictures();
}
const aredlMissing = new Set();   // level ids AREDL has no picture for (found out by one failed load, never asked for again)
const picFallback = new Map();    // 'a:<id>' -> the YouTube id to show if AREDL has no picture
let customBg = { on: false, has: false, type: null, name: '', ver: 0 }; // the custom backdrop file (an image, GIF or video)
const thumbDefault = () => (appSettings && appSettings.bgSource === 'aredl' ? 'aredl' : 'youtube');
const thumbSourceOf = (levelId) => thumbOverrides.get(String(levelId)) || thumbDefault();
const picIsAredl = (key) => typeof key === 'string' && key.startsWith('a:');
function picKey(levelId, vid) { // the picture to use for a level (null = none)
  if (customBg.on && !(levelId != null && thumbOverrides.has(String(levelId)))) return 'custom'; // a picture chosen for this level wins over the custom backdrop
  if (levelId != null && thumbSourceOf(levelId) === 'aredl' && !aredlMissing.has(String(levelId))) { const k = `a:${levelId}`; if (vid) picFallback.set(k, vid); return k; }
  return vid || null;
}
function picUrl(key, kind = 'full') { // kind: 'full' (the whole picture) or 'cards' (AREDL's wide strip, made for banners)
  if (key === 'custom') return `/_bg/current?v=${customBg.ver}`;
  if (picIsAredl(key)) return `${AREDL_THUMBS}/levels/${kind}/${encodeURIComponent(key.slice(2))}.webp${thumbRev ? `?r=${thumbRev}` : ''}`;
  return `https://img.youtube.com/vi/${key}/hqdefault.jpg`;
}
// loads a picture and hands over something that can be drawn (a custom video gives one frame of itself)
function withPic(key, onOk, onFail) {
  if (key === 'custom' && customBg.type === 'video') {
    const v = document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.playsInline = true;
    v.onloadeddata = () => { try { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); } catch { onOk(v, v.videoWidth, v.videoHeight); } };
    v.onseeked = () => onOk(v, v.videoWidth, v.videoHeight);
    v.onerror = () => onFail();
    v.src = picUrl(key);
    return;
  }
  const img = new Image();
  img.crossOrigin = 'anonymous';
  const url = picUrl(key);
  img.onload = () => { if (key !== 'custom') logPic(url, true); onOk(img, img.width, img.height); }; // AREDL’s and YouTube’s pictures are written to the request log
  img.onerror = () => { if (key !== 'custom') logPic(url, false); onFail(); };
  img.src = url;
}
// the CSS background for a banner (profile / submission): AREDL's strip, else YouTube's thumbnail of the video
async function bannerPicCss(levelId, getVid, kind = 'cards', prefer = null) {
  // a choice made for this level wins; otherwise `prefer` (a page that always starts from AREDL's picture), otherwise the setting
  const src = thumbOverrides.get(String(levelId)) || prefer || thumbDefault();
  if (src === 'aredl' && !aredlMissing.has(String(levelId))) {
    const key = `a:${levelId}`;
    const ok = await new Promise(res => { const u = picUrl(key, kind), i = new Image(); i.onload = () => { logPic(u, true); res(true); }; i.onerror = () => { logPic(u, false); res(false); }; i.src = u; });
    if (ok) return `url(${picUrl(key, kind)})`;
    aredlMissing.add(String(levelId));
  }
  const vid = await getVid();
  return vid ? `url(${picUrl(vid)})` : null;
}
async function loadThumbOverrides() {
  try {
    const list = await window.aredl.getStore('thumb-overrides');
    thumbOverrides = new Map((Array.isArray(list) ? list : []).filter(o => o && o.level_id != null && (o.source === 'aredl' || o.source === 'youtube')).map(o => [String(o.level_id), o.source]));
  } catch { thumbOverrides = new Map(); }
}
function saveThumbOverrides() {
  const list = [...thumbOverrides].map(([id, source]) => { const l = anyLevel(id); return { level_id: Number(id) || id, mode: l ? modeOfLevel(l) : 'classic', source }; });
  window.aredl.setStore('thumb-overrides', list).catch(() => {});
}
// after a choice (or an import / sync) changes: what is on screen is drawn again from the right picture
function refreshPictures() {
  bgShownVid = null;
  const sel = state.selectedId != null ? state.levels.find(l => l.id === state.selectedId) : null;
  if (sel && document.getElementById('tab-list').classList.contains('active')) setPageBackground(picKey(sel.level_id, currentVidOfLevel(sel.level_id)));
  else if (customBg.on || currentBgVid === 'custom') setPageBackground(null); // the custom backdrop (or none) when no level is open
  if (typeof refreshProfileBanners === 'function') refreshProfileBanners();
}
const levelVidCache = new Map(); // level id -> YouTube id of its video (known once its detail was looked at)
const currentVidOfLevel = (levelId) => levelVidCache.get(String(levelId)) || null;
function setThumbOverride(level, source) { // source: 'youtube' | 'aredl' | null (back to the setting)
  if (source) thumbOverrides.set(String(level.level_id), source); else thumbOverrides.delete(String(level.level_id));
  saveThumbOverrides();
  refreshPictures();
  showToast(source ? `${level.name} now uses ${source === 'aredl' ? 'AREDL’s' : 'YouTube’s'} picture.` : `${level.name} uses the ${customBg.on ? 'custom backdrop' : 'default picture'}.`);
}
const adaptiveCache = new CappedMap(300);
const ADAPTIVE_DEFAULT = '#7dd3fc';

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}
function hslToHex(h, s, l) {
  const f = (n) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return '#' + [f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, '0')).join('');
}
const srgbToLin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const linToSrgb = (v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)));
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

// Reads the thumbnail and works out two colours: `accent` (theme colour) and `tint` (what the glass leans towards).
//  gamma: average of the whole picture done in linear light (the physically right way to mix colours),
//         then toned down so it never gets garish
//  vivid: the single punchiest colour in the picture (the original method)
function thumbnailColours(vid) {
  const method = appSettings.adaptiveMethod === 'vivid' ? 'vivid' : 'gamma';
  const key = `${method}:${vid}`;
  if (adaptiveCache.has(key)) return Promise.resolve(adaptiveCache.get(key));
  return new Promise(resolve => {
    withPic(vid, (img) => {
      try {
        const c = document.createElement('canvas');
        c.width = 48; c.height = 36;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(img, 0, 0, 48, 36);
        const d = g.getImageData(0, 0, 48, 36).data;
        let out = null;
        if (method === 'vivid') {
          let rs = 0, gs = 0, bs = 0, wsum = 0;
          for (let i = 0; i < d.length; i += 4) {
            const [, sat, lum] = rgbToHsl(d[i], d[i + 1], d[i + 2]);
            if (lum < 0.08 || lum > 0.95) continue;
            const w = sat * Math.min(lum, 1 - lum) * 2;
            rs += d[i] * w; gs += d[i + 1] * w; bs += d[i + 2] * w; wsum += w;
          }
          if (wsum >= 0.5) {
            let [h, sat, lum] = rgbToHsl(rs / wsum, gs / wsum, bs / wsum);
            const hex = hslToHex(h, Math.max(sat, 0.62), clamp(lum, 0.6, 0.72));
            out = { accent: hex, tint: hex };
          }
        } else {
          let lr = 0, lg = 0, lb = 0, n = 0;
          for (let i = 0; i < d.length; i += 4) { lr += srgbToLin(d[i]); lg += srgbToLin(d[i + 1]); lb += srgbToLin(d[i + 2]); n++; }
          const [h, sat, lum] = rgbToHsl(linToSrgb(lr / n), linToSrgb(lg / n), linToSrgb(lb / n));
          // toned down: moderate saturation, and a lightness that's readable but never glaring
          out = {
            accent: hslToHex(h, clamp(sat * 0.9, 0.34, 0.6), clamp(lum + 0.22, 0.58, 0.68)),
            tint: hslToHex(h, clamp(sat, 0.3, 0.62), clamp(lum + 0.1, 0.3, 0.46)),
          };
        }
        if (out) adaptiveCache.set(key, out);
        resolve(out);
      } catch { resolve(null); } // image not readable (cross-origin) - keep the default
    }, () => resolve(null));
  });
}
// text colour that reads on top of the accent colour
function onAccentFor(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return lum > 0.58 ? '#0b0e16' : '#ffffff';
}
function setAccentColour(accent, tint) {
  const root = document.documentElement.style;
  root.setProperty('--accent', accent);
  root.setProperty('--accent-soft', hexToRgba(accent, 0.14));
  root.setProperty('--accent-soft2', hexToRgba(accent, 0.28));
  root.setProperty('--on-accent', onAccentFor(accent));
  root.setProperty('--tint', tint || accent);
}
async function adaptAccent(vid) {
  if (!state.adaptive) return;
  if (!vid) { setAccentColour(ADAPTIVE_DEFAULT, ADAPTIVE_DEFAULT); return; }
  const cols = await thumbnailColours(vid);
  if (state.adaptive && vid === currentBgVid) setAccentColour(cols ? cols.accent : ADAPTIVE_DEFAULT, cols ? cols.tint : ADAPTIVE_DEFAULT);
}

// "Glass tint" slider (0-100) -> how much of the backdrop colour the glass mixes in (0-45%)
// Background blur: unset = the theme's own default (60px, 54px on the Glass themes).
function bgBlurDefault() { return document.body.classList.contains('glassy') ? 54 : 60; }
function applyBgBlur() {
  const custom = Number.isFinite(appSettings.bgBlur) ? appSettings.bgBlur : null;
  if (custom == null) document.body.style.removeProperty('--bg-blur');
  else document.body.style.setProperty('--bg-blur', custom + 'px');
  const slider = document.getElementById('bgBlurSlider');
  if (!slider) return;
  const eff = custom == null ? bgBlurDefault() : custom;
  slider.dataset.default = String(bgBlurDefault());
  slider.value = eff;
  $('#bgBlurOut').textContent = `${eff}px`;
  $('#bgBlurReset').disabled = custom == null;
  try { shaderKick(); } catch { /* shader not set up yet */ }
}
$('#bgBlurSlider').addEventListener('input', () => {
  const v = Number($('#bgBlurSlider').value);
  setSetting('bgBlur', v === bgBlurDefault() ? null : v);
  applyBgBlur();
});
$('#bgBlurReset').addEventListener('click', () => { setSetting('bgBlur', null); applyBgBlur(); });

function applyGlassTint() {
  const v = Number.isFinite(appSettings.adaptiveTint) ? appSettings.adaptiveTint : 30;
  document.body.style.setProperty('--glass-tint', (v * 0.45).toFixed(1) + '%');
  const out = document.getElementById('adaptiveTintOut');
  if (out) out.textContent = `${v}%`;
}
function setSelectDisabled(sel, disabled) {
  sel.disabled = disabled;
  const btn = sel.parentElement && sel.parentElement.querySelector('.dd-btn');
  if (btn) btn.disabled = disabled;
}
// Adaptive Glass starts with the picture and colours of one chosen level, until a level is opened (the setting `adaptiveStartLevel`)
function adaptiveStartKey() {
  const s = appSettings.adaptiveStartLevel;
  if (!state.adaptive || !s || typeof s !== 'object') return null;
  return picKey(s.level_id, s.vid || levelVidCache.get(String(s.level_id)) || null);
}
function applyAdaptiveStart() { // after the choice (or the theme) changed: shown again unless a level is open on the list
  if (!state.adaptive) return;
  if (state.selectedId != null && document.getElementById('tab-list').classList.contains('active')) return;
  bgShownVid = null; setPageBackground(null);
}
function renderAdaptiveStart() {
  const s = appSettings.adaptiveStartLevel, has = !!(s && typeof s === 'object');
  $('#adaptiveStartNote').textContent = has
    ? `Adaptive Glass starts with the picture and colours of ${s.name || `level ${s.level_id}`}, until you open a level.`
    : 'The level whose picture and colours Adaptive Glass starts with, until you open a level. With none chosen it starts on a plain blue.';
  $('#adaptiveStartPick').textContent = has ? 'Change level…' : 'Choose level…';
  $('#adaptiveStartClear').hidden = !has;
}
$('#adaptiveStartPick').addEventListener('click', async () => {
  const l = await fx.pickLevel({ title: 'Adaptive Glass starting level' });
  if (!l) return;
  let vid = levelVidCache.get(String(l.level_id)) || null;
  if (!vid) { try { const data = await fetchLevelDetailData(l), url = findYoutubeUrl(data); vid = url ? youtubeThumbId(url) : null; if (vid) levelVidCache.set(String(l.level_id), vid); } catch { /* the picture comes from AREDL, or the colours stay the default */ } }
  setSetting('adaptiveStartLevel', { level_id: l.level_id, mode: modeOfLevel(l), name: l.name || '', vid: vid || '' });
  renderAdaptiveStart(); applyAdaptiveStart();
  showToast(`Adaptive Glass starts with ${l.name || 'that level'}`);
});
$('#adaptiveStartClear').addEventListener('click', () => { setSetting('adaptiveStartLevel', null); renderAdaptiveStart(); if (state.adaptive && !adaptiveStartKey() && currentBgVid != null && !(state.selectedId != null)) { bgShownVid = null; setPageBackground(null); } });
// The Adaptive Glass controls only do anything while that theme is selected.
function updateAdaptiveControls() {
  const on = !!state.adaptive;
  $('#adaptiveStartPick').disabled = !on; $('#adaptiveStartClear').disabled = !on;
  renderAdaptiveStart();
  const box = document.getElementById('adaptiveCard');
  if (!box) return;
  box.classList.toggle('disabled', !on);
  $('#adaptiveTint').disabled = !on;
  setSelectDisabled($('#adaptiveMethod'), !on);
}
$('#adaptiveTint').addEventListener('input', () => {
  setSetting('adaptiveTint', Number($('#adaptiveTint').value));
  applyGlassTint();
});
$('#adaptiveMethod').addEventListener('change', () => {
  setSetting('adaptiveMethod', $('#adaptiveMethod').value);
  adaptAccent(currentBgVid);
});

let bgFront = 0, bgToken = 0, bgShownVid = null;
// ---------------------------------------------------------------------------
// Shader backdrop: soft floating colour bubbles built from the level's picture.
// The picture is cut into 8 x 6 = 48 regions. Each region's colour is averaged (in linear light, like the accent
// colour is) and becomes one bubble that starts where its region was and drifts slowly around that spot, so the
// whole thing still looks like the picture, just melted. It's drawn very small and stretched up by the browser,
// so it costs very little - and it stops entirely when hidden, switched off, or in Lite mode.
// ---------------------------------------------------------------------------
const SHADER_COLS = 8, SHADER_ROWS = 6, SHADER_N = SHADER_COLS * SHADER_ROWS, SHADER_SCALE = 6;
const shaderCache = new CappedMap(300); // video id -> 48 [r,g,b]
// While anything is being scrolled the animated backdrop holds still (it carries on the moment scrolling stops):
// redrawing a blurred, moving layer behind a scrolling page is what made long pages like Settings stutter.
let scrollingNow = false, scrollTimer = null;
document.addEventListener('scroll', () => {
  if (!scrollingNow) { scrollingNow = true; document.body.classList.add('is-scrolling'); }
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => { scrollingNow = false; document.body.classList.remove('is-scrolling'); shaderKick(); }, 160);
}, { capture: true, passive: true });
const shader = { cv: null, ctx: null, raf: 0, last: 0, vid: undefined, token: 0, from: null, to: null, cur: null, fadeStart: 0, bubbles: null,
  clock: 0, speed: 1, intensity: 1, dirty: true };
const SHADER_MARGIN = 90; // the canvas reaches this many px past every edge, so the blur never fades out at the window's edges
const SHADER_FADE_MS = 1500;
const shaderSpeedNow = () => (Number.isFinite(appSettings.shaderSpeed) ? appSettings.shaderSpeed : 100);
const shaderIntensityNow = () => (Number.isFinite(appSettings.shaderIntensity) ? appSettings.shaderIntensity : 100);
// the Shader speed / intensity sliders (Settings > Background)
function applyShaderTuning() {
  const sp = shaderSpeedNow(), it = shaderIntensityNow();
  shader.speed = sp / 100; shader.intensity = it / 100;
  document.body.style.setProperty('--sh-int', String(it / 100));
  const set = (id, v, def, reset) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.dataset.default = String(def);
    el.value = v;
    $('#' + id.replace('Slider', 'Out')).textContent = `${v}%`;
    $('#' + reset).disabled = v === def;
  };
  set('shaderSpeedSlider', sp, 100, 'shaderSpeedReset');
  set('shaderIntensitySlider', it, 100, 'shaderIntensityReset');
  shaderKick();
}
function shaderKick() { shader.dirty = true; shaderSync(); } // something changed: draw again (and wake up if it had gone idle)
$('#shaderSpeedSlider').addEventListener('input', () => { setSetting('shaderSpeed', Number($('#shaderSpeedSlider').value)); applyShaderTuning(); });
$('#shaderIntensitySlider').addEventListener('input', () => { setSetting('shaderIntensity', Number($('#shaderIntensitySlider').value)); applyShaderTuning(); });
$('#shaderSpeedReset').addEventListener('click', () => { setSetting('shaderSpeed', 100); applyShaderTuning(); });
$('#shaderIntensityReset').addEventListener('click', () => { setSetting('shaderIntensity', 100); applyShaderTuning(); });

function hslToRgbArr(h, s, l) { // h 0-360, s/l 0-1 -> [r,g,b] 0-255
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}
// what shows before a level has been looked at (or if its picture can't be read): a warm ember wash
function shaderDefaultColours() {
  const out = [];
  // no level picked yet: a warm ember glow (deep rose-red through to orange), the same family as the app's orange accent
  for (let i = 0; i < SHADER_N; i++) { const c = i % SHADER_COLS, r = Math.floor(i / SHADER_COLS); out.push(...hslToRgbArr((350 + ((c * 9 + r * 14) % 48)) % 360, 0.82, 0.48 + 0.08 * (((c + r) % 3) / 2))); }
  return out;
}
function shaderRegions(vid) {
  if (shaderCache.has(vid)) return Promise.resolve(shaderCache.get(vid));
  return new Promise(resolve => {
    withPic(vid, (img, iw, ih) => {
      try {
        const B = 6, W = SHADER_COLS * B, H = SHADER_ROWS * B; // 48 x 36 pixels: six per region, side to side
        const cv = document.createElement('canvas');
        cv.width = W; cv.height = H;
        const g = cv.getContext('2d', { willReadFrequently: true });
        // YouTube thumbnails have black bars top and bottom: sample only the picture itself
        if (/^[\w-]{11}$/.test(vid) && !picIsAredl(vid) && vid !== 'custom') g.drawImage(img, 0, ih * 0.125, iw, ih * 0.75, 0, 0, W, H); // (AREDL's pictures and a custom file have no bars)
        else g.drawImage(img, 0, 0, iw, ih, 0, 0, W, H);
        const d = g.getImageData(0, 0, W, H).data;
        const out = [];
        for (let r = 0; r < SHADER_ROWS; r++) for (let q = 0; q < SHADER_COLS; q++) {
          let lr = 0, lg = 0, lb = 0;
          for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) {
            const i = ((r * B + y) * W + q * B + x) * 4;
            lr += srgbToLin(d[i]); lg += srgbToLin(d[i + 1]); lb += srgbToLin(d[i + 2]);
          }
          out.push(linToSrgb(lr / (B * B)), linToSrgb(lg / (B * B)), linToSrgb(lb / (B * B)));
        }
        shaderCache.set(vid, out);
        resolve(out);
      } catch { resolve(null); } // a picture the browser won't let us read
    }, () => resolve(null));
  });
}
function shaderEnsure() {
  if (!shader.cv) {
    shader.cv = document.getElementById('shaderBg'); shader.ctx = shader.cv.getContext('2d');
    shader.off = document.createElement('canvas'); shader.offCtx = shader.off.getContext('2d'); // the bubbles are drawn here, then copied across with the blur / colour filter
  }
  if (!shader.cur) { const d = shaderDefaultColours(); shader.cur = Float32Array.from(d); shader.from = Float32Array.from(d); shader.to = Float32Array.from(d); shader.fadeStart = -1e9; }
  if (!shader.bubbles) {
    const rnd = (i, k) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
    shader.bubbles = Array.from({ length: SHADER_N }, (_, i) => ({
      bx: ((i % SHADER_COLS) + 0.5) / SHADER_COLS, by: (Math.floor(i / SHADER_COLS) + 0.5) / SHADER_ROWS,
      ax: 0.05 + 0.07 * rnd(i, 1), ay: 0.05 + 0.07 * rnd(i, 2),
      wx: 0.05 + 0.08 * rnd(i, 3), wy: 0.05 + 0.08 * rnd(i, 4), wr: 0.04 + 0.06 * rnd(i, 5),
      px: rnd(i, 6) * 6.283, py: rnd(i, 7) * 6.283, pr: rnd(i, 8) * 6.283,
    }));
  }
}
function shaderResize() {
  if (!shader.cv) return;
  const w = Math.max(32, Math.round((window.innerWidth + SHADER_MARGIN * 2) / SHADER_SCALE));
  const h = Math.max(24, Math.round((window.innerHeight + SHADER_MARGIN * 2) / SHADER_SCALE));
  shader.cv.width = shader.off.width = w;
  shader.cv.height = shader.off.height = h;
  shader.dirty = true;
}
// a new level: blend from the colours on screen to its colours
function shaderSetVid(vid) {
  vid = vid || null;
  if (vid === shader.vid) return;
  shader.vid = vid;
  const token = ++shader.token;
  shaderEnsure();
  const apply = (regions) => {
    if (token !== shader.token) return; // you've already moved on to another level
    shader.from = Float32Array.from(shader.cur);
    shader.to = Float32Array.from(regions || shaderDefaultColours());
    shader.fadeStart = performance.now();
    shaderKick();
  };
  if (!vid) apply(null); else shaderRegions(vid).then(apply);
}
function shaderFrame(now) {
  const fading = now - shader.fadeStart < SHADER_FADE_MS;
  // nothing is moving and nothing is changing colour (speed 0): stop the loop altogether until something changes
  if (!fading && !shader.dirty && shader.speed === 0) { shader.raf = 0; shader.last = 0; return; }
  shader.raf = requestAnimationFrame(shaderFrame);
  if (scrollingNow) return; // hold still while scrolling
  if (document.body.classList.contains('unfocused') && !fading && !shader.dirty) return; // and while another app is in front (it still draws a change of level, and the first frame)
  // Settings is a long page of text: the backdrop holds still there as well (it still draws when something changes, and while one of the
  // backdrop sliders is being used, so the change can be seen)
  if (document.body.dataset.tab === 'settings' && !fading && !shader.dirty) { const a = document.activeElement; if (!(a && a.type === 'range' && /^(shader|bg)/.test(a.id))) return; }
  if (!shader.dirty && now - shader.last < 40) return; // 25 frames a second is plenty for something this slow
  const dt = shader.last ? Math.min(0.2, (now - shader.last) / 1000) : 0;
  shader.last = now;
  shader.dirty = false;
  shader.clock += dt * shader.speed; // time only advances at the chosen speed, so changing it never makes the bubbles jump
  const { offCtx: ctx, off: cv, cur, from, to, bubbles } = shader;
  const k = Math.min(1, (now - shader.fadeStart) / SHADER_FADE_MS), e = k * k * (3 - 2 * k);
  for (let i = 0; i < cur.length; i++) cur[i] = from[i] + (to[i] - from[i]) * e;
  const W = cv.width, H = cv.height, t = shader.clock;
  const alpha = Math.min(1, 0.85 * shader.intensity); // intensity: how strongly the bubbles cover the dark base
  let mr = 0, mg = 0, mb = 0;
  for (let i = 0; i < SHADER_N; i++) { mr += cur[i * 3]; mg += cur[i * 3 + 1]; mb += cur[i * 3 + 2]; }
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = `rgb(${Math.round(mr / SHADER_N * 0.6)},${Math.round(mg / SHADER_N * 0.6)},${Math.round(mb / SHADER_N * 0.6)})`;
  ctx.fillRect(0, 0, W, H);
  const mx = SHADER_MARGIN / SHADER_SCALE, vw = W - mx * 2, vh = H - mx * 2; // bubbles are laid out over the visible part
  const R = Math.max(vw, vh) * 0.19;
  for (let i = 0; i < SHADER_N; i++) {
    const b = bubbles[i];
    const x = mx + (b.bx + b.ax * Math.sin(t * b.wx + b.px)) * vw, y = mx + (b.by + b.ay * Math.cos(t * b.wy + b.py)) * vh;
    const r = R * (1 + 0.14 * Math.sin(t * b.wr + b.pr));
    const c = `${Math.round(cur[i * 3])},${Math.round(cur[i * 3 + 1])},${Math.round(cur[i * 3 + 2])}`;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${c},${alpha.toFixed(3)})`);
    g.addColorStop(1, `rgba(${c},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // blur, brightness and saturation are applied here, on this small canvas, once per frame. As a CSS filter on the
  // screen-sized canvas the graphics card had to blur a whole window's worth of pixels on every frame (and every
  // scroll), which is what made busy pages like Settings stutter.
  const vctx = shader.ctx;
  vctx.globalCompositeOperation = 'source-over';
  vctx.filter = shaderFilter();
  vctx.drawImage(shader.off, 0, 0);
  vctx.filter = 'none';
}
function shaderFilter() {
  const glass = document.body.classList.contains('glassy');
  const blurCss = (Number.isFinite(appSettings.bgBlur) ? appSettings.bgBlur : bgBlurDefault()) * 0.5;
  const bright = (Number.isFinite(appSettings.bgBright) ? appSettings.bgBright : bgBrightDefault()) / 100;
  const sat = (glass ? 1.5 : 1.1) * shader.intensity;
  const b = blurCss / SHADER_SCALE; // the canvas is drawn at 1/SHADER_SCALE of real size
  return `${b >= 0.3 ? `blur(${b.toFixed(2)}px) ` : ''}brightness(${bright}) saturate(${sat.toFixed(3)})`;
}
// run only while it can actually be seen
function shaderSync() {
  const want = document.body.classList.contains('bg-shader') && !document.body.classList.contains('no-bg') && !document.hidden;
  if (want && !shader.raf) { shaderEnsure(); shaderResize(); shader.raf = requestAnimationFrame(shaderFrame); }
  else if (!want && shader.raf) { cancelAnimationFrame(shader.raf); shader.raf = 0; }
}
document.addEventListener('visibilitychange', shaderSync);
// While another window is in front, the drifting backdrop and the shader stand still (they use the graphics card for nothing there)
const markFocus = () => document.body.classList.toggle('unfocused', !document.hasFocus());
window.addEventListener('focus', markFocus); window.addEventListener('blur', markFocus); markFocus();
window.addEventListener('resize', () => { if (shader.cv && document.body.classList.contains('bg-shader')) { shaderResize(); shaderSync(); } });

function setPageBackground(vid) {
  if (customBg.on && !vid) vid = 'custom'; // the one chosen backdrop, unless a level has its own picture chosen (picKey decides)
  if (!vid) vid = adaptiveStartKey(); // Adaptive Glass with no level open: the starting level's picture
  currentBgVid = vid || null;
  if (document.body.classList.contains('bg-shader')) shaderSetVid(currentBgVid);
  adaptAccent(currentBgVid);
  const layers = [document.getElementById('pageBg'), document.getElementById('pageBg2')];
  if (!layers[0] || !layers[1]) return;
  if (!vid) {
    bgToken++;
    bgShownVid = null;
    layers.forEach(l => { l.classList.remove('on'); l.querySelectorAll('video').forEach(v => v.remove()); });
    return;
  }
  const shownKey = vid === 'custom' ? `custom:${customBg.ver}` : vid;
  if (shownKey === bgShownVid) return; // already showing this picture
  const token = ++bgToken;
  const show = (apply) => {
    const next = layers[1 - bgFront], prev = layers[bgFront];
    next.querySelectorAll('video').forEach(v => v.remove());
    apply(next);
    next.classList.add('on');
    prev.classList.remove('on');
    prev.querySelectorAll('video').forEach(v => { try { v.pause(); } catch { /* going away */ } });
    bgFront = 1 - bgFront;
    bgShownVid = shownKey;
  };
  if (vid === 'custom' && customBg.type === 'video') { // a looping, silent video behind everything
    const v = document.createElement('video');
    v.muted = true; v.loop = true; v.autoplay = true; v.playsInline = true; v.preload = 'auto';
    v.onloadeddata = () => { if (token !== bgToken) return; show((layer) => { layer.style.backgroundImage = 'none'; layer.appendChild(v); }); v.play().catch(() => {}); };
    v.src = picUrl('custom');
    return;
  }
  const url = picUrl(vid);
  // load the picture first, then fade it in over the old one - no blank flash while it downloads
  const img = new Image();
  img.onload = () => {
    if (picIsAredl(vid)) logPic(url, true);
    if (token !== bgToken) return; // a newer level was chosen meanwhile
    show((layer) => { layer.style.backgroundImage = `url(${url})`; });
  };
  img.onerror = () => { // AREDL has no picture
    if (picIsAredl(vid)) logPic(url, false); // (AREDL has no picture for this level: its YouTube one is used instead, and AREDL isn't asked again)
    if (token !== bgToken || !picIsAredl(vid)) return;
    aredlMissing.add(vid.slice(2));
    setPageBackground(picFallback.get(vid) || null);
  };
  img.src = url;
}

const STAR_PATH = 'M10 2.2l2.4 5 5.4.7-4 3.8 1 5.4L10 14.5 5.2 17.1l1-5.4-4-3.8 5.4-.7z';
function bellSvg(cls) {
  return `<svg class="${cls}" viewBox="0 0 20 20" stroke-linejoin="round" stroke-linecap="round"><path d="M5.5 8a4.5 4.5 0 0 1 9 0c0 4 1.5 5 1.5 5H4s1.5-1 1.5-5Z"/><path d="M8.5 16a1.7 1.7 0 0 0 3 0" fill="none"/></svg>`;
}
function starSvg(cls) {
  return `<svg class="${cls}" viewBox="0 0 20 20" stroke-linejoin="round"><path d="${STAR_PATH}"/></svg>`;
}

// Icon buttons next to the level name: copy / open the AREDL page, search YouTube.
// The video area is the same element in the single-level view and the level-range
// view: entering a range just switches it to "multi" in place, so an iframe that is
// already playing isn't torn down and reloaded (that was the lag spike).
function videoStageHtml(multi) {
  return `<div class="video-stage${multi ? ' multi' : ''}" id="videoStage">
    <div class="video-bar" id="videoBar">
      <button type="button" class="vbar-search" data-video-suffix aria-haspopup="true" aria-expanded="false" aria-label="Search with a suffix" data-tip="Search with your own suffix"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="8.5" cy="8.5" r="5.5"/><path d="M13 13l4 4"/></svg></button>
      <button type="button" class="vbar-btn" data-find-video data-tip="Search YouTube for a video of this level and play the first that works, in the video player">Find Video</button>
      <button type="button" class="vbar-btn" data-next-result hidden data-tip="Play the next search result in the same place">Next result</button>
      <button type="button" class="vbar-btn" data-queue-open data-tip="Open the video queue: levels whose videos play one after another">Queue</button>
      <button type="button" class="vbar-btn" data-popout data-tip="Move the playing video to the corner player" disabled>Popout</button>
    </div>
    <button class="multi-nav" data-multi-nav="-1" title="Previous level" aria-label="Previous level">&lt;</button>
    <div id="panelVideoZone"${multi ? ' class="multi-video-zone"' : ''}></div>
    <button class="multi-nav" data-multi-nav="1" title="Next level" aria-label="Next level">&gt;</button>
    <div class="multi-caption" id="multiCaption"></div>
    ${multi ? '' : '<div class="level-packs" id="levelPacks" data-fx="text" data-fx-key="packs" hidden></div>'}
  </div>`;
}

// ---- Changing what the level panel shows: everything tweens ----
// Every change to the level panel is made inside morphPanel(). The engine (panel-fx.js) measures the panel, lets the change happen, lays the new content
// out completely (fitLevelFacts, placeVideoBar) and only then animates each item from how it was to how it is, so every size is known before anything moves.
// What moves and how is declared in the markup: data-fx="text|move|box|row|facts|chips" and data-fx-key (see dev-guidelines/03-patterns.md, “Level page transitions”).
function morphPanel(mutate, opts = {}) {
  PanelFx.run(document.getElementById('detailInner'), mutate, { afterMutate: () => { fitLevelFacts(); placeVideoBar(); }, ghosts: opts.ghosts });
}
// Writes html into a zone of the level panel with the transition.
function setPanelHtml(zone, html) { morphPanel(() => { zone.innerHTML = html; }, { ghosts: !!zone.firstElementChild }); } // (an empty zone has nothing to fade out, so the old panel is not copied)
// The loaded details of a level go in above the history
function insertLevelDetails(raw) {
  const rawZone = document.getElementById('panelHistoryZone');
  if (!rawZone) return;
  morphPanel(() => rawZone.insertAdjacentHTML('beforebegin', raw), { ghosts: false }); // (only something new is added)
}

// What stands in the video's place while a level loads: the same box the video will fill, so the page below it does not move when the video arrives.
const videoSkeletonHtml = () => '<div class="video-slot video-skeleton" aria-hidden="true"><div class="spinner"></div></div>';

function youtubeSearchUrl(name) {
  return 'https://www.youtube.com/results?search_query=' + String(name || '').trim().split(/\s+/).map(encodeURIComponent).join('+') + '+gd';
}
const toolIcon = (d) => `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
// Every button that can sit beside a level's name, in the order they appear. The ids are Pure.LEVEL_TOOL_IDS; the setting
// hiddenTools lists the ones switched off (Settings › Level buttons). Each has its own icon: no two look alike.
// The Open button (level titles and profiles): starts Geometry Dash on this page through the Quick Launch mod
let quickLaunchReady = false;
const OPEN_TIP = () => (quickLaunchReady ? 'Open in Geometry Dash' : 'Install Quick Launch to use this (Settings › Installs)');
function openGdHtml(kind, id, extra = '') {
  return `<button type="button" class="btn btn-ghost small-btn ${extra}" data-gd-open="${kind}" data-gd-id="${escapeHtml(String(id))}" data-tip="${escapeHtml(OPEN_TIP())}"${quickLaunchReady ? '' : ' disabled'}>Open</button>`;
}
async function refreshOpenButtons() {
  try { quickLaunchReady = await window.aredl.modInstalled(); } catch { quickLaunchReady = false; }
  document.querySelectorAll('[data-gd-open]').forEach(b => { b.disabled = !quickLaunchReady; b.dataset.tip = OPEN_TIP(); });
}
refreshOpenButtons();
window.addEventListener('focus', refreshOpenButtons);
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-gd-open]');
  if (!b || b.disabled) return;
  e.preventDefault(); e.stopPropagation();
  b.disabled = true;
  const kind = b.dataset.gdOpen, data = state.profileInfo?.data;
  let r;
  try { r = await window.aredl.modOpen({ kind, id: b.dataset.gdId, names: kind === 'profile' ? [data?.global_name, data?.username] : undefined }); } catch { r = null; }
  showToast(r?.ok ? (r.sent ? 'Sent to Geometry Dash.' : 'Starting Geometry Dash…') : (r?.error || 'Could not start Geometry Dash.'), r?.ok ? 1600 : 4000);
  refreshOpenButtons();
}, true);

const LEVEL_TOOLS = [
  { id: 'follow',  name: 'Follow level',          icon: '<path d="M5.5 8a4.5 4.5 0 0 1 9 0c0 4 1.5 5 1.5 5H4s1.5-1 1.5-5Z"/><path d="M8.5 16a1.7 1.7 0 0 0 3 0"/>' },
  { id: 'picture', name: 'View backdrop picture', icon: '<rect x="2.8" y="4" width="14.4" height="12" rx="2.4"/><circle cx="7.4" cy="8.4" r="1.4"/><path d="M3.5 14.5l4-3.7 3 2.6 2.2-2 3.8 3.6"/>' },
  { id: 'card',    name: 'Export level card',     icon: '<path d="M10 12.5V3.5"/><path d="M6.6 6.8 10 3.4l3.4 3.4"/><path d="M4 11.5v3.8A1.7 1.7 0 0 0 5.7 17h8.6a1.7 1.7 0 0 0 1.7-1.7v-3.8"/>' },
  { id: 'queue',   name: 'Add to video queue',    icon: '<path d="M3 5.5h8M3 9.5h8M3 13.5h4.5"/><path d="M13.5 8.2v7.2l5-3.6z" fill="currentColor"/>' },
  { id: 'copy',    name: 'Copy AREDL link',       icon: '<path d="M8.5 11.5a3.2 3.2 0 0 0 4.5 0l2.6-2.6a3.2 3.2 0 0 0-4.5-4.5l-.9.9"/><path d="M11.5 8.5a3.2 3.2 0 0 0-4.5 0l-2.6 2.6a3.2 3.2 0 0 0 4.5 4.5l.9-.9"/>' },
  { id: 'open',    name: 'Open in AREDL',         icon: '<path d="M11 4h5v5"/><path d="M16 4l-7 7"/><path d="M14 11.5V15a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3.5"/>' },
  { id: 'youtube', name: 'Search on YouTube',     icon: '<rect x="2.5" y="5" width="15" height="10" rx="3"/><path d="M8.5 7.8v4.4l3.8-2.2z" fill="currentColor"/>' },
  { id: 'song',    name: 'Song options',          icon: '<path d="M8 15V5.2l8-1.7V13"/><circle cx="6" cy="15" r="2"/><circle cx="14" cy="13" r="2"/>' },
  { id: 'list',    name: 'Add to a list',         icon: '<path d="M3.5 5.5h9M3.5 10h9M3.5 14.5h5"/><path d="M15.5 11.5v6M12.5 14.5h6"/>' },
];
const hiddenToolIds = () => (Array.isArray(appSettings.hiddenTools) ? appSettings.hiddenTools : []);
// The button row beside a level's name. Options: follow / song (the buttons that need them), only: [ids] for a shorter row
// (the Favourites cards), end: true when the row sits at the right end of its container, so that the arrow stays on the outer
// edge whether the row is open or folded. Every place that shows the row calls this, so a change here is a change everywhere.
function levelToolsHtml(level, opts = {}) {
  const { follow = false, song = false, only = null, end = false, fxKey = '' } = opts;
  const id = level.level_id;
  const ids = id != null ? escapeHtml(String(id)) : '';
  const mode = modeOfLevel(level);
  const hidden = hiddenToolIds();
  const yt = youtubeSearchUrl(level.name);
  const button = {
    follow: () => follow && id != null ? `<button class="icon-tool follow-btn${isFollowing(id) ? ' active' : ''}" data-tip="${isFollowing(id) ? 'Unfollow level' : 'Follow level'}" data-follow-toggle="${ids}" aria-label="Follow level">@</button>` : '',
    picture: () => id != null ? `<button class="icon-tool" data-tip="View backdrop picture" data-view-pic="${ids}" data-view-mode="${mode}" data-view-name="${escapeHtml(level.name || '')}" aria-label="View backdrop picture">@</button>` : '',
    card: () => id != null ? `<button class="icon-tool" data-tip="Export level card" data-level-card="${ids}" data-card-mode="${mode}" aria-label="Export level card">@</button>` : '',
    queue: () => id != null ? `<button class="icon-tool" data-tip="Add to video queue" data-queue-add="${ids}" data-queue-mode="${mode}" aria-label="Add to video queue">@</button>` : '',
    copy: () => id != null ? `<button class="icon-tool" data-tip="Copy AREDL link" data-copy-aredl="${ids}" data-copy-mode="${mode}" aria-label="Copy AREDL link">@</button>` : '',
    open: () => id != null ? `<a class="icon-tool" data-tip="Open in AREDL" href="${escapeHtml(levelWebUrl(id, mode))}" target="_blank" rel="noopener" aria-label="Open in AREDL">@</a>` : '',
    youtube: () => `<a class="icon-tool" data-tip="Search on YouTube" href="${escapeHtml(yt)}" target="_blank" rel="noopener" aria-label="Search on YouTube">@</a>`,
    // the song's name is only looked up when this is clicked (see openSongMenu)
    song: () => song && Number(level.song) > 0 ? `<button class="icon-tool" data-tip="Song options" data-song-menu="${escapeHtml(String(level.song))}" data-song-level="${ids}" aria-label="Song options" aria-haspopup="menu">@</button>` : '',
    list: () => id != null && (only || song) ? `<button class="icon-tool" data-tip="Add to a list" data-lists-menu="${ids}" data-lists-mode="${mode}" data-lists-name="${escapeHtml(level.name || '')}" aria-label="Add to a list">@</button>` : '',
  };
  const items = LEVEL_TOOLS
    .filter(t => !hidden.includes(t.id) && (!only || only.includes(t.id)))
    .map(t => button[t.id]().replace('>@<', `>${toolIcon(t.icon)}<`))
    .filter(Boolean);
  if (!items.length) return '';
  const expanded = appSettings.toolsExpanded !== false;
  // what is needed to build the row again when the hidden buttons change (refreshLevelTools)
  const again = escapeHtml(JSON.stringify({ l: { level_id: id, name: level.name, mode, song: level.song }, o: { follow, song, only, end, fxKey } }));
  return `<span class="title-tools${end ? ' end' : ''}" data-tools="${again}"${fxKey ? ` data-fx="move" data-fx-key="${escapeHtml(fxKey)}"` : ''}>
    <button class="icon-tool tools-toggle" data-tools-toggle data-tip="Show / hide buttons" aria-label="Show or hide the buttons" aria-expanded="${expanded}">${toolIcon('<path d="M12 5l-5 5 5 5"/>')}</button>
    <span class="tools-items">
    ${items.join('\n    ')}
    </span>
  </span>`;
}
// Builds every visible row of buttons again (after the person shows or hides a button in Settings, or settings arrive from sync).
function refreshLevelTools() {
  document.querySelectorAll('.title-tools[data-tools]').forEach((n) => {
    try { const { l, o } = JSON.parse(n.dataset.tools); n.outerHTML = levelToolsHtml(l, o); } catch { /* leave it as it is */ }
  });
}
// Settings › Level buttons: the real buttons, each a switch. Clicking one shows or hides it everywhere; it does not do what the button does.
function renderToolPicker() {
  const box = $('#toolPicker');
  const hidden = hiddenToolIds();
  box.innerHTML = LEVEL_TOOLS.map(t => `<button type="button" class="tool-pick" data-tool-pick="${t.id}" aria-pressed="${!hidden.includes(t.id)}" data-tip="${escapeHtml(hidden.includes(t.id) ? 'Hidden. Click to show it.' : 'Shown. Click to hide it.')}">${toolIcon(t.icon)}<span>${escapeHtml(t.name)}</span></button>`).join('');
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tool-pick]');
  if (!b) return;
  const hidden = new Set(hiddenToolIds());
  if (hidden.has(b.dataset.toolPick)) hidden.delete(b.dataset.toolPick); else hidden.add(b.dataset.toolPick);
  setSetting('hiddenTools', [...hidden]);
  renderToolPicker();
  refreshLevelTools();
});
// The row of buttons next to a level's name can be folded away to just its arrow. One choice for every level
// and card, remembered between sessions; expanded unless you fold it.
let toolsAnimTimer = null;
function applyToolsState() {
  const expanded = appSettings.toolsExpanded !== false;
  document.body.classList.toggle('tools-collapsed', !expanded);
  document.querySelectorAll('[data-tools-toggle]').forEach(b => b.setAttribute('aria-expanded', String(expanded)));
}
document.addEventListener('click', async (e) => {
  const qa = e.target.closest('[data-queue-add]');
  if (qa) { e.preventDefault(); fx.queueAdd([{ level_id: qa.dataset.queueAdd, mode: qa.dataset.queueMode, name: (levelsOf(qa.dataset.queueMode).find(l => String(l.level_id) === qa.dataset.queueAdd) || {}).name }]); return; }
  if (e.target.closest('[data-queue-open]')) { e.preventDefault(); fx.openQueue(); }
});
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-profile-card]')) { e.preventDefault(); fx.openProfileCard(); return; }
  if (e.target.closest('[data-profile-compare]')) { e.preventDefault(); fx.openCompare(); }
});
document.addEventListener('click', (e) => {
  const c = e.target.closest('[data-level-card]');
  if (c) { e.preventDefault(); fx.openLevelCard({ level_id: c.dataset.levelCard, mode: c.dataset.cardMode }); }
});
document.addEventListener('click', (e) => {
  const v = e.target.closest('[data-view-pic]');
  if (v) { e.preventDefault(); fx.openPictureView(v.dataset.viewPic, v.dataset.viewMode, v.dataset.viewName); }
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tools-toggle]');
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  setSetting('toolsExpanded', appSettings.toolsExpanded === false);
  document.body.classList.add('tools-anim');
  clearTimeout(toolsAnimTimer);
  toolsAnimTimer = setTimeout(() => document.body.classList.remove('tools-anim'), 320);
  applyToolsState();
}, true);
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-copy-aredl]');
  if (btn) copyText(levelWebUrl(btn.dataset.copyAredl, btn.dataset.copyMode), 'AREDL link');
});

// The number copies on click; the ↗ stays a separate link to Newgrounds.
// A level the list has no song for takes it from the game server's level reply (gdSongs, filled when that reply arrives; see loadGdLevel).
const gdSongs = new Map(); // level id -> { id } (a custom song's ID, or a negative ID for one of the game's own songs)
function adoptGdSong(levelId, r) {
  if (levelId == null || !r || !r.ok || r.songId == null) return false;
  const key = String(levelId), cur = gdSongs.get(key);
  if (cur && cur.id === r.songId) return false;
  gdSongs.set(key, { id: r.songId });
  if (r.songId > 0 && r.songName && !songNames.has(String(r.songId))) { songNames.set(String(r.songId), { name: r.songName, artist: r.songArtist || '' }); songVersion++; } // (the reply names it: no lookup needed)
  return true;
}
function songHtmlFor(level) {
  if (level.song == null) { const g = gdSongs.get(String(level.level_id)); if (g) level = { ...level, song: g.id }; }
  return songHtmlOfLevel(level);
}
function songHtmlOfLevel(level) {
  if (level.song == null) return '—';
  if (level.song < 0) {
    const o = officialSong(level.song);
    return o ? `<span class="song-main" title="One of the game’s own songs">${escapeHtml(o.name)}</span><span class="song-known song-line">${escapeHtml(o.artist)}</span>` : 'DEFAULT';
  }
  const known = songLabelOf(level.song);
  // not looked up yet: a button right here loads the name (it also fills in everywhere else the song shows)
  const loadBtn = !known && appSettings.showSongNames !== false ? `<button type="button" class="song-load" data-song-load="${escapeHtml(level.song)}" title="Look up this song’s name">Load name</button>` : '';
  // the number and its link stay on the first line; the name goes under them, at most two lines, the whole of it in the tooltip
  return `<span class="song-main"><span class="song-id copyable" data-copy="${escapeHtml(level.song)}" data-copy-label="Song ID" title="Click to copy">${escapeHtml(level.song)}</span> <a class="song-link" href="https://www.newgrounds.com/audio/listen/${level.song}" target="_blank" rel="noopener" title="Open on Newgrounds">↗</a> <button type="button" class="song-more" data-song-id="${escapeHtml(level.song)}" data-song-level="${escapeHtml(level.level_id ?? '')}" data-tip="Other levels with the same song, and nongs." aria-label="More: other levels with the same song, and nongs" aria-haspopup="dialog">more</button></span>${known ? `<span class="song-known song-line" data-tip="${escapeHtml(known)}">${escapeHtml(known)}</span>` : (loadBtn ? `<span class="song-line">${loadBtn}</span>` : '')}`;
}
function levelIdHtmlFor(level, multi = false) {
  const id = level.level_id == null ? '—' : `<span class="copyable" data-copy="${escapeHtml(level.level_id)}" data-copy-label="Level ID" title="Click to copy">${escapeHtml(level.level_id)}</span>`;
  // under the ID: the level's custom copies (see ccFillSlots). A single level loads them by itself; in multi-select a button loads them.
  return `${id}<div class="cc-slot" data-cc-level="${escapeHtml(level.id)}" data-cc-mode="${tabModes.list === 'platformer' ? 'platformer' : 'classic'}"${multi ? ' data-cc-multi' : ''}></div>`;
}

// ---- A level's Difficulty (in its info, beside the GDDL tier) ----
// Closed it is just the name, with no colour; opened it lists every difficulty with the tiers it covers, each in its own colour.
const diffInfoFor = (level) => levelDifficulty(level, tabModes.list === 'platformer' ? 'platformer' : 'classic');
const diffLabelFor = (level) => (diffInfoFor(level).estimated ? 'Estimated Difficulty' : 'Difficulty');
function diffCellHtml(level) {
  const { diff: d, estimated } = diffInfoFor(level);
  return d
    ? `<span class="diff-name"${estimated ? ' data-tip="Estimated from the next level down that has a GDDL tier"' : ''}>${escapeHtml(d.name)}</span><button type="button" class="diff-eye" data-diff="${escapeHtml(d.name)}"${estimated ? ' data-est="1"' : ''} data-tip="All difficulties" aria-label="Show all difficulties"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg></button>`
    : '';
}
// The eye opens a window (the same kind as a pack’s) listing every difficulty with the tiers it covers, each in its own colour, with the level’s own on top.
// The rows only give information: nothing in the list can be chosen.
function openDiffModal(name, estimated = false) {
  const cur = DEMON_DIFFS.find(d => d.name === name);
  const m = fx.openModal({ title: 'Difficulties', wide: true });
  m.body.innerHTML = `
    ${cur ? `<div class="pack-view-top" style="--pack-bg:${cur.color};">
      <span class="pack-tier">${escapeHtml(cur.name)}</span>
      <span class="pack-view-stat"><strong>${escapeHtml(diffTierText(cur))}</strong></span>
      <span class="pack-view-stat">${estimated ? 'estimated from the level below' : 'this level’s difficulty'}</span>
    </div>` : ''}
    <div class="pack-level-list diff-list">${DEMON_DIFFS.map(d => {
      const eg = diffExamples(d), open = eg.length && d.name === name;
      return `<div class="diff-item"><div class="completed-banner diff-row${d.name === name ? ' current' : ''}${eg.length ? ' has-eg' : ''}${open ? ' open' : ''}" style="--c:${d.color};"${eg.length ? ` role="button" tabindex="0" aria-expanded="${open ? 'true' : 'false'}" data-diff-toggle` : ''}>
        <span class="c-rank">${escapeHtml(diffTierText(d))}</span>
        <div class="c-main"><div class="c-name">${escapeHtml(d.name)}</div></div>
        ${eg.length ? '<svg class="diff-chev" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l5 5 5-5"/></svg>' : ''}
      </div>${eg.length ? `<div class="diff-eg"${open ? '' : ' hidden'}>${eg.map(([t, names]) => `<div class="diff-eg-line"><span class="diff-eg-tier">Tier ${t}</span><span class="diff-eg-names">${names.map(escapeHtml).join(', ')}</span></div>`).join('')}</div>` : ''}</div>`;
    }).join('')}</div>`;
}
// a difficulty row with examples opens and closes its list of levels
function toggleDiffRow(row) {
  const eg = row.parentElement.querySelector('.diff-eg');
  if (!eg) return;
  const open = eg.hidden;
  eg.hidden = !open; row.classList.toggle('open', open); row.setAttribute('aria-expanded', open ? 'true' : 'false');
}
document.addEventListener('click', (e) => { const row = e.target.closest('[data-diff-toggle]'); if (row) toggleDiffRow(row); });
document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-diff-toggle]')) { e.preventDefault(); toggleDiffRow(e.target); } });
document.addEventListener('click', (e) => {
  const eye = e.target.closest('.diff-eye');
  if (eye) openDiffModal(eye.dataset.diff, eye.dataset.est === '1');
});

// ---- Custom copies (LDMs, bugfixes, ...): one request per level (GET levels/{id}/custom-copies). A single level's panel asks for them when it opens;
// in multi-select a "Load custom copies" button asks. "View custom copies" shows up under the ID only when the level has some ----
const ccCache = new CappedMap(200); // `${mode}:${level id}` -> { list, loading, failedAt }
const CC_TYPE_COLORS = { BUGFIX: '#4ade80', LDM: '#38bdf8', 'GLOBED COPY': '#c084fc', OTHER: '#a1a1aa' };
const ccKey = (mode, levelId) => `${mode}:${levelId}`;
// One entry of the list (fields: id, level_id, copy_id, added_by, id_type, status, description, created_at) -> a copy.
// id_type is Bugfix | GlobedCopy | Ldm | Other; status is Published | Allowed | Banned.
function ccNormalize(o) {
  if (!o || typeof o !== 'object') return null;
  const copyId = o.copy_id == null || o.copy_id === '' ? null : String(o.copy_id);
  const types = [].concat(o.id_type ?? []).filter(t => typeof t === 'string' && t)
    .map(t => t.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toUpperCase());
  const status = String(o.status ?? '').trim();
  return { id: copyId, types, banned: /^banned$/i.test(status), status, notes: String(o.description ?? '').trim(), createdAt: o.created_at || null, raw: o };
}
function loadCustomCopies(level, mode) {
  const key = ccKey(mode, level.id);
  const c = ccCache.get(key);
  if (c && (c.loading || c.list || (c.failedAt && Date.now() - c.failedAt < 120000))) return Promise.resolve(c);
  const entry = { list: null, loading: true, failedAt: 0 };
  ccCache.set(key, entry);
  ccFillSlots();
  return window.aredl.getCustomCopies(level.id, mode)
    .then(raw => {
      const arr = Array.isArray(raw) ? raw : (raw && (raw.data || raw.items || raw.results)) || [];
      entry.list = arr.map(ccNormalize).filter(Boolean);
    })
    .catch(err => { entry.failedAt = Date.now(); console.warn('[custom copies]', err); }) // (not shown; tried again later)
    .then(() => { entry.loading = false; ccFillSlots(); return entry; });
}
function ccFillSlots() {
  document.querySelectorAll('.cc-slot').forEach(slot => {
    const c = ccCache.get(ccKey(slot.dataset.ccMode || 'classic', slot.dataset.ccLevel));
    const multi = slot.hasAttribute('data-cc-multi');
    let html = '';
    if (c && c.loading) html = '<span class="cc-note">Loading custom copies…</span>';
    else if (c && c.list) html = c.list.length ? '<button type="button" class="cc-btn" data-cc-open>View custom copies</button>' : (multi ? '<span class="cc-note">No custom copies</span>' : '');
    else if (multi) html = `<button type="button" class="cc-btn" data-cc-load>${c && c.failedAt ? 'Retry custom copies' : 'Load custom copies'}</button>`;
    if (slot.innerHTML !== html) morphPanel(() => { slot.innerHTML = html; }, { ghosts: false });
  });
}
// the single-level panel loads on its own; multi-select only shows what a button has loaded
function ccRefresh(level, multi) {
  if (!multi && level) loadCustomCopies(level, tabModes.list === 'platformer' ? 'platformer' : 'classic');
  ccFillSlots();
}
function ccOpen(level, mode) {
  const c = ccCache.get(ccKey(mode, level.id));
  const list = (c && c.list) || [];
  if (!list.length) return;
  const fmtDate = (v) => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.toLocaleDateString() : ''; };
  const card = (c) => `<div class="cc-card${c.banned ? ' banned' : ''}">
      <div class="cc-head">
        ${c.types.map(t => `<span class="cc-type" style="--c:${CC_TYPE_COLORS[t] || '#a1a1aa'}">${escapeHtml(t)}</span>`).join('')}
        ${c.id ? `<span class="cc-id copyable" data-copy="${escapeHtml(c.id)}" data-copy-label="Copy ID" title="Click to copy">ID: ${escapeHtml(c.id)}</span>` : ''}
        ${c.banned ? '<span class="cc-banned">BANNED</span>' : (c.status ? `<span class="cc-status">${escapeHtml(c.status.toUpperCase())}</span>` : '')}
      </div>
      <div class="cc-notes"><b>Notes:</b> ${escapeHtml(c.notes || 'No description provided.')}</div>
      ${fmtDate(c.createdAt) ? `<div class="cc-date">Added ${escapeHtml(fmtDate(c.createdAt))}</div>` : ''}
    </div>`;
  const section = (title, items) => (items.length ? `<div class="cc-section">${title}</div>${items.map(card).join('')}` : '');
  const m = fx.openModal({ title: 'Custom Copies', wide: true });
  m.body.innerHTML = `<p class="cc-intro">Custom copies of <b>${escapeHtml(level.name)}</b> that list staff have already reviewed. A copy that isn’t listed as allowed needs to be approved by list staff on Discord before it is used for a submission.</p>`
    + section('Allowed copies', list.filter(c => !c.banned)) + section('Banned copies', list.filter(c => c.banned))
    + rawDetails('Full API response', list.map(c => c.raw));
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-cc-open], [data-cc-load]');
  if (!b) return;
  const slot = b.closest('.cc-slot');
  if (!slot) return;
  const mode = slot.dataset.ccMode || 'classic';
  const level = levelsOf(mode).find(l => String(l.id) === String(slot.dataset.ccLevel));
  if (!level) return;
  if (b.hasAttribute('data-cc-load')) loadCustomCopies(level, mode); else ccOpen(level, mode);
});

// ---- "Find video": for a video YouTube won't play here. Searches YouTube for the level's name + a suffix ("gd" unless another one is given) in the background and tries the first ten
// results in the page's own video player (the slot that was there), the next one when a video can't be played either ----
const DEFAULT_VIDEO_SUFFIX = 'gd';
let findVideoBusy = false;
// Put `vid` where the level's video player is: the slot is replaced and a player is made on the new one (the old player is closed).
function mountFoundVideo(vid, name, returnTo, target) {
  const wrap = document.createElement('div');
  wrap.innerHTML = slotHtml(vid);
  const el = wrap.firstElementChild;
  const zone = target.zone && target.zone.isConnected ? target.zone : null;
  const old = zone ? zone.querySelector('.video-slot') : (target.slot && target.slot.isConnected ? target.slot : null);
  if (old) old.replaceWith(el); else if (zone) zone.replaceChildren(el); else return null;
  // the players that were on the replaced slot go (one popped out into the corner carries on)
  [...docks].forEach(x => { if (!x.standalone && x.mode !== 'corner' && old && (x.slot === old || x.origin === old)) x.destroy(); });
  const d = dockPlay({ vid, slot: el, title: name, onReturn: returnTo, autoplay: true });
  d.found = true;
  return { d, slot: el };
}
const videoDefaultSuffix = () => { const v = appSettings.videoSuffixDefault; return typeof v === 'string' && v.trim() ? v.trim() : DEFAULT_VIDEO_SUFFIX; };
// The results of the last search, so "Next result" can move on to the next one.
let foundSession = null; // { ids, i, name, returnTo, target, slot }
// Tries session.ids from `from` on in the page's player: the first that plays (or is closed by the person) stops it. Returns whether one did.
async function runFoundResults(session, from, say) {
  const { ids } = session;
  for (let i = from; i < ids.length; i++) {
    say(`Trying video ${i + 1} of ${ids.length}…`);
    const m = mountFoundVideo(ids[i], session.name, session.returnTo, session.target);
    if (!m) { showToast('The video player is no longer on screen'); return true; }
    const d = m.d; session.target.slot = m.slot; session.slot = m.slot; session.i = i;
    // it plays, or YouTube says it can't within a few seconds (or the player was closed: then it stops here)
    const ok = await new Promise((resolve) => {
      const t0 = Date.now();
      const tick = setInterval(() => {
        if (!docks.has(d) || !m.slot.isConnected) { clearInterval(tick); resolve(true); }
        else if (d.error) { clearInterval(tick); resolve(false); }
        else if (d.playing || Date.now() - t0 > 7000) { clearInterval(tick); resolve(true); }
      }, 200);
    });
    if (ok) return true;
  }
  showToast(from === 0 ? `None of the first ${ids.length} results could be played here` : 'No more results could be played here');
  return false;
}
async function findVideoFor(name, btn, returnTo = null, { suffix = null, slot = null, zone = null } = {}) {
  if (findVideoBusy || (btn && btn.disabled)) return;
  const sfx = suffix == null ? videoDefaultSuffix() : suffix;
  findVideoBusy = true;
  const label = btn ? btn.textContent : '';
  const say = (t) => { if (btn && btn.isConnected) btn.textContent = t; };
  const reset = () => { findVideoBusy = false; if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = label; delete btn.dataset.busy; } updateVideoBar(); };
  if (btn) { btn.disabled = true; btn.dataset.busy = '1'; }
  say('Searching…');
  let ids = [];
  try { ids = ((await window.aredl.searchYouTube(`${name} ${sfx}`.trim())) || {}).ids || []; }
  catch (err) { showToast(`Couldn't search YouTube: ${errMsg(err)}`); reset(); return; }
  ids = ids.slice(0, 10);
  if (!ids.length) { showToast('No video was found for that level'); reset(); return; }
  foundSession = { ids, i: -1, name, returnTo, target: { slot, zone }, slot: null };
  await runFoundResults(foundSession, 0, say);
  reset();
}
// "Next result": the next of the last search's results, in the same place.
async function nextFoundResult() {
  const s = foundSession;
  if (!s || findVideoBusy || !s.slot || !s.slot.isConnected) return;
  if (s.i + 1 >= s.ids.length) { showToast('That was the last result'); return; }
  const btn = document.querySelector('[data-next-result]');
  findVideoBusy = true;
  if (btn) btn.disabled = true;
  try { await runFoundResults(s, s.i + 1, (t) => { if (btn && btn.isConnected) btn.textContent = t; }); }
  finally { findVideoBusy = false; if (btn && btn.isConnected) btn.disabled = false; updateVideoBar(); }
}

// ---- Search with a suffix: the magnifier beside Find Video opens a menu. Its text is added after the level's name as the YouTube search; saved suffixes are kept in the videoSuffixSaves setting ----
function videoSuffixSaves() {
  const v = appSettings.videoSuffixSaves;
  return Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.trim()) : [];
}
let suffixPop = null;
function closeSuffixPop() {
  if (!suffixPop) return;
  const p = suffixPop; suffixPop = null;
  p.el.remove(); p.anchor.setAttribute('aria-expanded', 'false');
  document.removeEventListener('mousedown', p.onDown, true);
  document.removeEventListener('keydown', p.onKey, true);
  window.removeEventListener('scroll', p.onScroll, true);
  window.removeEventListener('resize', closeSuffixPop);
}
function openSuffixPop(anchor) {
  if (suffixPop && suffixPop.anchor === anchor) { closeSuffixPop(); return; }
  closeSuffixPop();
  const level = barLevel();
  if (!level) return;
  const el = document.createElement('div');
  el.className = 'suffix-pop';
  el.setAttribute('role', 'dialog');
  el.innerHTML = `<div class="suffix-title">Search with a suffix</div>
    <p class="suffix-help">The text in the box is added after the level’s name as a YouTube search, for example “${escapeHtml(level.name)} ${escapeHtml(videoDefaultSuffix())}”. The first result that can be played is shown in the video player.</p>
    <div class="suffix-row"><input type="text" class="suffix-input" maxlength="60" spellcheck="false" autocomplete="off" aria-label="Search suffix" value="${escapeHtml(videoDefaultSuffix())}"><button type="button" class="btn btn-ghost small-btn" data-suffix-save>Save</button></div>
    <div class="suffix-default"></div>
    <div class="suffix-saves-wrap" hidden><div class="suffix-saves-label">Saved</div><div class="suffix-saves"></div></div>
    <button type="button" class="btn suffix-go" data-suffix-go>Search</button>`;
  document.body.appendChild(el);
  const input = el.querySelector('.suffix-input');
  const saveBtn = el.querySelector('[data-suffix-save]');
  const refresh = () => {
    const saves = videoSuffixSaves();
    const cur = input.value.trim();
    el.querySelector('.suffix-saves-wrap').hidden = !saves.length;
    const def = videoDefaultSuffix();
    el.querySelector('.suffix-default').innerHTML = `Find Video uses <b>${escapeHtml(def)}</b>. Star a saved suffix to change that.`;
    el.querySelector('.suffix-saves').innerHTML = saves.map(t => `<span class="suffix-chip"><button type="button" class="suffix-star${t === def ? ' on' : ''}" data-suffix-star="${escapeHtml(t)}" aria-label="${t === def ? 'Stop using this suffix by default' : 'Use this suffix by default'}" data-tip="${t === def ? 'Default for Find Video (click to reset)' : 'Make this the default for Find Video'}">${t === def ? '★' : '☆'}</button><button type="button" class="suffix-use" data-suffix-use="${escapeHtml(t)}" data-tip="Search with this suffix">${escapeHtml(t)}</button><button type="button" class="suffix-del" data-suffix-del="${escapeHtml(t)}" aria-label="Remove saved suffix ${escapeHtml(t)}" data-tip="Remove">×</button></span>`).join('');
    const dup = saves.some(t => t.toLowerCase() === cur.toLowerCase());
    saveBtn.disabled = !cur;
    saveBtn.dataset.tip = !cur ? 'Type a suffix first' : dup ? 'Already saved: search with it' : 'Save this suffix and search with it';
  };
  const go = () => {
    const suffix = input.value.trim();
    const bar = document.querySelector('[data-find-video]');
    closeSuffixPop();
    findVideoFor(level.name, bar, () => jumpToLevel(level.level_id, modeOfLevel(level)), { suffix, zone: document.getElementById('panelVideoZone') });
  };
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-suffix-go]')) { go(); return; }
    if (e.target.closest('[data-suffix-save]')) {
      const cur = input.value.trim();
      const saves = videoSuffixSaves();
      if (!cur) return;
      if (!saves.some(t => t.toLowerCase() === cur.toLowerCase())) setSetting('videoSuffixSaves', [...saves, cur].slice(-20));
      go(); return; // saving also searches
    }
    const use = e.target.closest('[data-suffix-use]');
    if (use) { input.value = use.dataset.suffixUse; go(); return; } // a saved suffix searches straight away
    const star = e.target.closest('[data-suffix-star]');
    if (star) { setSetting('videoSuffixDefault', star.dataset.suffixStar === videoDefaultSuffix() ? '' : star.dataset.suffixStar); refresh(); return; }
    const del = e.target.closest('[data-suffix-del]');
    if (del) { setSetting('videoSuffixSaves', videoSuffixSaves().filter(t => t !== del.dataset.suffixDel)); refresh(); }
  });
  input.addEventListener('input', refresh);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  refresh();
  // under the magnifier, its right edge level with the bar's; above it when there is no room below
  const ar = anchor.getBoundingClientRect(), barR = (document.getElementById('videoBar') || anchor).getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight;
  let left = Math.min(barR.right - w, window.innerWidth - w - 12);
  left = Math.max(12, left);
  let top = ar.bottom + 8;
  if (top + h > window.innerHeight - 12) top = Math.max(12, ar.top - h - 8);
  el.style.left = left + 'px'; el.style.top = top + 'px';
  anchor.setAttribute('aria-expanded', 'true');
  const onDown = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target) && !(e.target.closest && e.target.closest('.tour-block, .tour-card'))) closeSuffixPop(); }; // (the tour keeps it open while it shows it)
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeSuffixPop(); anchor.focus(); } };
  const onScroll = (e) => { if (!el.contains(e.target)) closeSuffixPop(); };
  document.addEventListener('mousedown', onDown, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', closeSuffixPop);
  suffixPop = { el, anchor, onDown, onKey, onScroll };
  input.focus(); input.select();
}
// The level the bar above the video is about: the selected one, or the one on show in a range.
function barLevel() {
  const id = state.multi.size >= 2 ? state.multiViewId : state.selectedId;
  return state.levels.find(l => String(l.id) === String(id)) || null;
}
document.addEventListener('click', (e) => {
  const find = e.target.closest('[data-find-video]');
  if (find && !find.disabled) {
    const level = barLevel();
    if (level) findVideoFor(level.name, find, () => jumpToLevel(level.level_id, modeOfLevel(level)), { zone: document.getElementById('panelVideoZone') });
    return;
  }
  const nxt = e.target.closest('[data-next-result]');
  if (nxt && !nxt.disabled) { nextFoundResult(); return; }
  const sfx = e.target.closest('[data-video-suffix]');
  if (sfx) { openSuffixPop(sfx); return; }
  const pop = e.target.closest('[data-popout]');
  if (pop && !pop.disabled) popOutNow();
});
// The video that can be popped out: the page's own while it plays, or one that was closed with “keep playing” and is still going.
function popTarget() {
  if (currentDock && currentDock.mode !== 'corner' && currentDock.isPlaying() && !currentDock.standalone) return currentDock;
  return [...docks].find(d => d.mode === 'hidden' && d.isPlaying() && d.host === 'window' && (d.userHidden || d.standalone)) || null;
}
function popOutNow() {
  const d = popTarget();
  if (!d) return;
  if (d.host === 'window') { d.popOut(); return; }
  // a player inside the page can't leave it: a corner player of its own carries on from the same moment
  const ctx = d.slot && d.slot._ctx;
  miniPlay({ vid: d.vid, title: d.title, time: d.liveTime(), returnTo: ctx && ctx.onReturn ? ctx.onReturn : null });
}
// Popout is on while there is a video to pop out.
function updateVideoBar() {
  const can = !!popTarget();
  document.querySelectorAll('[data-popout]').forEach(b => { b.disabled = !can; });
  // "Next result" while the found video's place is on screen and results are left
  const f = foundSession, more = !!(f && f.slot && f.slot.isConnected && f.i + 1 < f.ids.length);
  document.querySelectorAll('[data-next-result]').forEach(b => { if (b.hidden === more) b.hidden = !more; if (more && !b.dataset.busy && !b.disabled) { const t = `Next result (${f.i + 2}/${f.ids.length})`; if (b.textContent !== t) b.textContent = t; } }); // (only when it changed: every change makes the page re-measure)
  updateMiniBadge();
}
// ---- The badge for a minimised player: shown while a video keeps playing with the player closed ----
function minimisedDock() { return [...docks].find(d => d.mode === 'hidden' && d.host === 'window' && d.userHidden) || null; }
// Media keys (main.js registers them only while this says there is a minimised video): play/pause toggles it, next and previous move through the results of Find Video.
let mediaWanted = null;
function syncMediaKeys(d) {
  const want = !!d && appSettings.mediaKeys !== false;
  if (want === mediaWanted) return;
  mediaWanted = want;
  window.aredl.mediaActive(want).catch(() => {});
}
async function stepMinimisedResult(d, dir) {
  const s = foundSession;
  if (!s || !d.found || findVideoBusy || d.vid !== s.ids[s.i]) { showToast('There are no search results to move through'); return; }
  findVideoBusy = true;
  try {
    for (let i = s.i + dir; i >= 0 && i < s.ids.length; i += dir) {
      d.load(s.ids[i], true, 0); s.i = i;
      const ok = await new Promise((resolve) => {
        const t0 = Date.now();
        const tick = setInterval(() => {
          if (!docks.has(d)) { clearInterval(tick); resolve(true); }
          else if (d.error) { clearInterval(tick); resolve(false); }
          else if (d.playing || Date.now() - t0 > 7000) { clearInterval(tick); resolve(true); }
        }, 200);
      });
      if (ok) return;
    }
    showToast(dir > 0 ? 'That was the last result' : 'That was the first result');
  } finally { findVideoBusy = false; updateVideoBar(); }
}
if (window.aredl.onMediaKey) window.aredl.onMediaKey((key) => {
  const qd = window.fx && fx.queueDock ? fx.queueDock() : null; // the video queue's player
  if (qd && key !== 'toggle') { fx.queueStep(key === 'next' ? 1 : -1); return; }
  const d = qd || minimisedDock();
  if (!d) { if (key === 'toggle' && window.fx && fx.listenToggle) fx.listenToggle(); return; } // no video: play / pause a nong that is being listened to
  if (key === 'toggle') d.command(d.isPlaying() ? 'pauseVideo' : 'playVideo');
  else stepMinimisedResult(d, key === 'next' ? 1 : -1);
  setTimeout(updateVideoBar, 150);
});
// ---- The status bar: what is going on in the background ----
// Chips side by side at the bottom of the window, each popping up when its thing starts and down when it ends: a minimised video (playing or paused),
// the level data download, the song name lookup, a Google Drive sync. Settings › Appearance › Status bar switches it all off.
const statusChips = new Map(); // key -> { el, sig, actions, leaving }
const statusOn = () => appSettings.showStatusDock !== false;
const statusDockEl = () => document.getElementById('statusDock');
// spec: { icon: 'dot' | 'pause' | 'spin', text, sub, progress (0..1, or null for none), buttons: [{ act, label, tip }], onAct(act) }, or null to take the chip away
// Text of a chip that is wider than its room scrolls back and forth (a chip never grows past its width)
function setMarquee(node, str) {
  let m = node.firstElementChild;
  if (!m) { node.textContent = ''; m = document.createElement('span'); m.className = 'mq'; node.appendChild(m); }
  m.textContent = str;
  requestAnimationFrame(() => {
    const d = Math.ceil(m.offsetWidth - node.clientWidth);
    if (d > 2) { node.style.setProperty('--d', `${d}px`); node.style.setProperty('--t', `${(d / 28 + 3).toFixed(1)}s`); node.classList.add('marq'); } else node.classList.remove('marq');
  });
}
function statusSet(key, spec, opts = {}) {
  const dock = statusDockEl();
  if (!dock) return;
  let c = statusChips.get(key);
  if (!spec || !statusOn()) {
    if (!c || c.leaving) return;
    c.leaving = true;
    const el = c.el, gone = () => { el.remove(); if (statusChips.get(key) === c) statusChips.delete(key); };
    if (document.body.classList.contains('no-motion') || c.el.classList.contains('pending')) gone();
    else { el.classList.add('leaving'); setTimeout(gone, 240); }
    return;
  }
  if (c && c.leaving) { c.el.remove(); statusChips.delete(key); c = null; } // (it came back while going away: a fresh one pops up)
  if (!c) {
    const el = document.createElement('div');
    el.className = 'status-chip' + (opts.pending ? ' pending' : '');
    el.dataset.st = key;
    el.innerHTML = '<span class="status-ico"></span><span class="status-text"></span><span class="status-sub"></span><span class="status-bar"><i></i></span><span class="status-seek" hidden></span><span class="status-vol" hidden></span><span class="status-btns" style="display:contents"></span>';
    dock.appendChild(el);
    c = { el, sig: '', actions: spec.onAct || null, leaving: false, btnSig: '' };
    statusChips.set(key, c);
  }
  c.actions = spec.onAct || null;
  const el = c.el, q = (sel) => el.querySelector(sel);
  const ico = q('.status-ico'), text = q('.status-text'), sub = q('.status-sub'), bar = q('.status-bar');
  const cls = `status-ico ${spec.icon || 'dot'}`;
  if (ico.className !== cls) ico.className = cls;
  if (text.textContent !== (spec.text || '') || !text.firstElementChild) setMarquee(text, spec.text || '');
  const sb = spec.sub || '';
  if (sub.textContent !== sb || !sub.firstElementChild) setMarquee(sub, sb);
  sub.hidden = !sb;
  const hasBar = typeof spec.progress === 'number';
  if (bar.hidden === hasBar) bar.hidden = !hasBar;
  if (hasBar) { const w = `${Math.round(Math.min(1, Math.max(0, spec.progress)) * 100)}%`, i = bar.firstElementChild; if (i.style.width !== w) i.style.width = w; }
  // a seek bar (the time so far, a bar to click or drag, the length): built once, so redrawing the chip never interrupts a drag
  const seek = q('.status-seek');
  if (spec.seek) {
    c.seekChange = spec.seek.onSeek || null;
    if (seek.hidden) { seek.hidden = false; seek.innerHTML = seekHtml(); }
    paintSeek(seek, Number(spec.seek.pos), Number(spec.seek.dur), Number(spec.seek.buf));
  } else if (!seek.hidden) { seek.hidden = true; seek.innerHTML = ''; delete seek.dataset.drag; c.seekChange = null; }
  // a volume control (a speaker button that opens a slider above it): built once, so redrawing the chip never closes it
  const vol = q('.status-vol');
  if (spec.volume) {
    c.volChange = spec.volume.onChange || null;
    if (vol.hidden) { vol.hidden = false; vol.innerHTML = volumeHtml(); }
    const v = Math.min(100, Math.max(0, Math.round(Number(spec.volume.value))));
    if (!vol.dataset.drag) paintVolume(vol, v); // (not while it is being dragged)
  } else if (!vol.hidden) { vol.hidden = true; vol.innerHTML = ''; vol.classList.remove('open'); c.volChange = null; }
  const bsig = (spec.buttons || []).map(b => `${b.act}:${b.label || ''}`).join('|');
  if (bsig !== c.btnSig) { // (the buttons are rebuilt only when they change, e.g. Pause to Play)
    c.btnSig = bsig;
    q('.status-btns').innerHTML = (spec.buttons || []).map(b => b.act === 'close'
      ? `<button type="button" class="status-x" data-act="close" aria-label="${escapeHtml(b.tip || 'Stop')}" data-tip="${escapeHtml(b.tip || 'Stop')}"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/></svg></button>`
      : `<button type="button" class="btn btn-ghost small-btn" data-act="${escapeHtml(b.act)}"${b.tip ? ` data-tip="${escapeHtml(b.tip)}"` : ''}>${escapeHtml(b.label)}</button>`).join('');
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('#statusDock [data-act]');
  if (!b) return;
  const c = statusChips.get(b.closest('.status-chip').dataset.st);
  if (c && c.actions) c.actions(b.dataset.act);
});
// ---- The seek bar of a status chip (a nong that is playing): the time so far, a bar to click or drag, and the length ----
// A click or a drag on the bar skips to that place when it is let go; the arrow keys skip 5 s (Shift: 15 s), Page Up / Page Down 30 s, Home and End go to the ends.
// A file whose length is not known cannot be skipped through: the bar is greyed out and cannot be used.
function seekHtml() {
  return '<span class="seek-cur">0:00</span><span class="seek-track" role="slider" tabindex="0" aria-label="Position in the song" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0" data-tip="Click or drag to skip to a place in the song"><span class="seek-buf"></span><span class="seek-fill"></span><span class="seek-thumb"></span></span><span class="seek-dur">--:--</span>';
}
function paintSeek(seek, pos, dur, buf) { // buf: 0..1, how much of the song has downloaded (the lighter bar behind the played part)
  const track = seek.querySelector('.seek-track'), cur = seek.querySelector('.seek-cur'), len = seek.querySelector('.seek-dur');
  if (!track) return;
  track.style.setProperty('--b', `${((Number.isFinite(buf) ? Math.min(1, Math.max(0, buf)) : 0) * 100).toFixed(2)}%`); // (also while it is dragged)
  const ok = Number.isFinite(dur) && dur > 0;
  seek.dataset.dur = ok ? String(dur) : '0';
  if (seek.dataset.drag) return; // (while it is dragged the bar follows the pointer, not the song)
  const p = ok && Number.isFinite(pos) ? Math.min(1, Math.max(0, pos / dur)) : 0;
  seek.dataset.pos = String(ok && Number.isFinite(pos) ? pos : 0);
  seek.classList.toggle('disabled', !ok);
  track.setAttribute('aria-disabled', ok ? 'false' : 'true');
  track.tabIndex = ok ? 0 : -1;
  track.style.setProperty('--p', `${(p * 100).toFixed(2)}%`);
  track.setAttribute('aria-valuemax', String(Math.round(ok ? dur : 0)));
  track.setAttribute('aria-valuenow', String(Math.round(ok && Number.isFinite(pos) ? pos : 0)));
  const tip = ok ? 'Click or drag to skip to a place in the song' : 'The length of this file is not known, so it cannot be skipped through';
  if (track.dataset.tip !== tip) track.dataset.tip = tip;
  const a = Pure.clockText(ok && Number.isFinite(pos) ? pos : 0), b = Pure.clockText(ok ? dur : NaN);
  if (cur.textContent !== a) cur.textContent = a;
  if (len.textContent !== b) len.textContent = b;
}
function seekCommit(seek, seconds) {
  const c = statusChips.get(seek.closest('.status-chip').dataset.st), dur = Number(seek.dataset.dur);
  if (!dur) return;
  const t = Math.min(dur, Math.max(0, seconds));
  paintSeek(seek, t, dur); // (it moves at once; the song's own position follows a moment later)
  if (c && c.seekChange) c.seekChange(t);
}
const seekFromPointer = (track, e) => { const r = track.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
document.addEventListener('pointerdown', (e) => {
  const track = e.target.closest && e.target.closest('#statusDock .seek-track');
  if (!track || e.button !== 0) return;
  const seek = track.closest('.status-seek'), dur = Number(seek.dataset.dur);
  e.preventDefault();
  if (!dur) return; // (greyed out: nothing to do)
  track.focus({ preventScroll: true });
  track.setPointerCapture(e.pointerId);
  const show = (ev) => {
    const f = seekFromPointer(track, ev);
    track.style.setProperty('--p', `${(f * 100).toFixed(2)}%`);
    seek.querySelector('.seek-cur').textContent = Pure.clockText(f * dur);
    return f;
  };
  seek.dataset.drag = '1'; seek.classList.add('dragging');
  let f = show(e);
  const move = (ev) => { f = show(ev); };
  const end = (commit) => {
    track.removeEventListener('pointermove', move); track.removeEventListener('pointerup', up); track.removeEventListener('pointercancel', cancel);
    delete seek.dataset.drag; seek.classList.remove('dragging');
    if (commit) seekCommit(seek, f * dur);
  };
  const up = () => end(true), cancel = () => end(false);
  track.addEventListener('pointermove', move); track.addEventListener('pointerup', up); track.addEventListener('pointercancel', cancel);
});
document.addEventListener('keydown', (e) => {
  const track = e.target.closest && e.target.closest('#statusDock .seek-track');
  if (!track) return;
  const seek = track.closest('.status-seek'), dur = Number(seek.dataset.dur), pos = Number(seek.dataset.pos) || 0;
  if (!dur) return;
  const step = e.shiftKey ? 15 : 5;
  const next = { ArrowRight: pos + step, ArrowUp: pos + step, PageUp: pos + 30, ArrowLeft: pos - step, ArrowDown: pos - step, PageDown: pos - 30, Home: 0, End: dur }[e.key];
  if (next === undefined) return;
  e.preventDefault(); seekCommit(seek, next);
});
// ---- The volume control of a status chip: a speaker button; a click opens a slider above it ----
const VOL_ICON = {
  muted: '<path d="M3.5 8v4h3l4 3.2V4.8L6.5 8z" fill="currentColor"/><path d="M13.4 8l4 4M17.4 8l-4 4" fill="none"/>',
  low: '<path d="M3.5 8v4h3l4 3.2V4.8L6.5 8z" fill="currentColor"/><path d="M13.2 7.6a3.6 3.6 0 0 1 0 4.8" fill="none"/>',
  high: '<path d="M3.5 8v4h3l4 3.2V4.8L6.5 8z" fill="currentColor"/><path d="M13.2 7.6a3.6 3.6 0 0 1 0 4.8M15.5 5.4a6.6 6.6 0 0 1 0 9.2" fill="none"/>',
};
const volumeKind = (v) => (v <= 0 ? 'muted' : v < 50 ? 'low' : 'high');
function volumeHtml() {
  return `<button type="button" class="status-vbtn" data-vol-toggle aria-haspopup="true" aria-expanded="false" aria-label="Volume" data-tip="Volume"><svg viewBox="0 0 20 20" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"></svg></button>`
    + `<span class="vol-pop" role="group" aria-label="Volume" hidden><output class="vol-out">100</output><span class="vol-track" role="slider" tabindex="0" aria-orientation="vertical" aria-label="Volume" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><span class="vol-fill"></span><span class="vol-thumb"></span></span></span>`;
}
function paintVolume(vol, v) {
  const track = vol.querySelector('.vol-track'), out = vol.querySelector('.vol-out'), btn = vol.querySelector('.status-vbtn');
  track.style.setProperty('--v', `${v}%`);
  track.setAttribute('aria-valuenow', String(v));
  vol.dataset.v = String(v);
  out.textContent = String(v);
  const svg = btn.querySelector('svg'), kind = volumeKind(v);
  if (svg.dataset.k !== kind) { svg.dataset.k = kind; svg.innerHTML = VOL_ICON[kind]; }
  const tip = v <= 0 ? 'Volume (muted)' : `Volume (${v}%)`;
  btn.dataset.tip = tip; btn.setAttribute('aria-label', tip);
}
function closeVolumePops(except) {
  document.querySelectorAll('#statusDock .status-vol.open').forEach((vol) => {
    if (vol === except) return;
    vol.classList.remove('open');
    const pop = vol.querySelector('.vol-pop'), btn = vol.querySelector('.status-vbtn');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    if (pop) { if (document.body.classList.contains('no-motion') || document.body.classList.contains('lite')) pop.hidden = true; else { pop.classList.add('closing'); setTimeout(() => { if (!vol.classList.contains('open')) { pop.hidden = true; pop.classList.remove('closing'); } }, 150); } }
  });
}
function setVolumeFromUser(vol, v) {
  const c = statusChips.get(vol.closest('.status-chip').dataset.st);
  v = Math.min(100, Math.max(0, Math.round(v)));
  if (Number(vol.dataset.v) === v) return;
  paintVolume(vol, v);
  if (c && c.volChange) c.volChange(v);
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('#statusDock [data-vol-toggle]');
  if (!t) { if (!e.target.closest('#statusDock .vol-pop')) closeVolumePops(null); return; }
  const vol = t.closest('.status-vol'), pop = vol.querySelector('.vol-pop');
  if (vol.classList.contains('open')) { closeVolumePops(null); return; }
  closeVolumePops(vol);
  pop.classList.remove('closing'); pop.hidden = false;
  vol.classList.add('open'); t.setAttribute('aria-expanded', 'true');
  vol.querySelector('.vol-track').focus({ preventScroll: true });
});
// dragging the slider (a plain bar: the top is 100)
const volFromPointer = (track, e) => { const r = track.getBoundingClientRect(); return 100 * (r.bottom - e.clientY) / r.height; };
document.addEventListener('pointerdown', (e) => {
  const track = e.target.closest && e.target.closest('#statusDock .vol-track');
  if (!track || e.button !== 0) return;
  const vol = track.closest('.status-vol');
  e.preventDefault(); track.focus({ preventScroll: true });
  vol.dataset.drag = '1'; track.setPointerCapture(e.pointerId);
  setVolumeFromUser(vol, volFromPointer(track, e));
  const move = (ev) => setVolumeFromUser(vol, volFromPointer(track, ev));
  const up = () => { delete vol.dataset.drag; track.removeEventListener('pointermove', move); track.removeEventListener('pointerup', up); track.removeEventListener('pointercancel', up); };
  track.addEventListener('pointermove', move); track.addEventListener('pointerup', up); track.addEventListener('pointercancel', up);
});
document.addEventListener('keydown', (e) => {
  const track = e.target.closest && e.target.closest('#statusDock .vol-track');
  if (!track) return;
  const vol = track.closest('.status-vol'), v = Number(vol.dataset.v), step = e.shiftKey ? 10 : 5;
  const next = { ArrowUp: v + step, ArrowRight: v + step, PageUp: v + 10, ArrowDown: v - step, ArrowLeft: v - step, PageDown: v - 10, Home: 0, End: 100 }[e.key];
  if (next === undefined) return;
  e.preventDefault(); setVolumeFromUser(vol, next);
});
document.addEventListener('wheel', (e) => { // the wheel over the button or the slider changes the volume by 5
  const vol = e.target.closest && e.target.closest('#statusDock .status-vol');
  if (!vol) return;
  e.preventDefault();
  setVolumeFromUser(vol, Number(vol.dataset.v) + (e.deltaY < 0 ? 5 : -5));
}, { passive: false });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.querySelector('#statusDock .status-vol.open')) { closeVolumePops(null); e.stopPropagation(); } }, true);
function renderStatusDockSetting() {
  if (!statusOn()) { [...statusChips.keys()].forEach(k => statusSet(k, null)); return; }
  updateMiniBadge(); // (the others come back with their next progress message)
  lastBgStatus.forEach(fn => fn());
}
const lastBgStatus = new Map(); // what to draw again when the bar is switched back on
$('#statusDockToggle').addEventListener('change', () => { setSetting('showStatusDock', $('#statusDockToggle').checked); renderStatusDockSetting(); });

// a time left, as short text
const statusEta = (secs) => (secs == null ? '' : secs < 60 ? `about ${Math.max(1, secs)} s left` : secs < 3600 ? `about ${Math.round(secs / 60)} min left` : `about ${Math.floor(secs / 3600)} h ${Math.round((secs % 3600) / 60)} min left`);
// the level data download
function statusLevelDl(p) {
  const draw = () => {
    if (!p || !p.running) { statusSet('leveldl', null); return; }
    statusSet('leveldl', {
      icon: 'spin', text: 'Downloading level data', progress: p.total ? p.done / p.total : null,
      sub: `${p.done.toLocaleString()} of ${p.total.toLocaleString()}${p.etaSecs != null ? ` · ${statusEta(p.etaSecs)}` : ''}${p.message ? ` · ${p.message}` : ''}`,
      buttons: [{ act: 'close', tip: 'Stop the download' }],
      onAct: () => window.aredl.levelDlStop(),
    });
  };
  if (p && p.running) lastBgStatus.set('leveldl', draw); else lastBgStatus.delete('leveldl');
  draw();
}
if (window.aredl.onLevelDlProgress) window.aredl.onLevelDlProgress(statusLevelDl);
if (window.aredl.levelDlStatus) window.aredl.levelDlStatus().then(statusLevelDl).catch(() => {});
// the song name lookup
function statusSongBulk(p) {
  const draw = () => {
    if (!p || !p.running) { statusSet('songdl', null); return; }
    const secs = p.done >= 3 && p.startedAt ? Math.round(((p.total - p.done) * (Date.now() - p.startedAt)) / p.done / 1000) : null;
    statusSet('songdl', {
      icon: 'spin', text: 'Looking up song names', progress: p.total ? p.done / p.total : null,
      sub: `${p.done.toLocaleString()} of ${p.total.toLocaleString()}${secs != null ? ` · ${statusEta(secs)}` : ''}`,
      buttons: [{ act: 'close', tip: 'Stop the lookup' }],
      onAct: () => window.aredl.songBulkStop(),
    });
  };
  if (p && p.running) lastBgStatus.set('songdl', draw); else lastBgStatus.delete('songdl');
  draw();
}
if (window.aredl.onSongBulkProgress) window.aredl.onSongBulkProgress(statusSongBulk);
if (window.aredl.songBulkStatus) window.aredl.songBulkStatus().then(statusSongBulk).catch(() => {});
// an update that is being downloaded (Windows: electron-updater, Mac: mac-updater.js; main.js sends the progress)
const fmtMB = (n) => `${(n / 1048576).toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;
function statusUpdate(p) {
  const draw = () => {
    if (!p || p.state !== 'downloading') { statusSet('update', null); return; }
    const pct = typeof p.percent === 'number' ? p.percent : null;
    const secs = p.bytesPerSecond > 0 && p.total > p.transferred ? Math.round((p.total - p.transferred) / p.bytesPerSecond) : null;
    statusSet('update', {
      icon: 'spin', text: `Downloading update${p.version ? ` ${p.version}` : ''}`, progress: pct,
      sub: pct == null ? 'Starting…' : `${Math.floor(pct * 100)}% · ${fmtMB(p.transferred)} of ${fmtMB(p.total)}${secs != null ? ` · ${statusEta(secs)}` : ''}`,
    });
  };
  if (p && p.state === 'downloading') lastBgStatus.set('update', draw); else lastBgStatus.delete('update');
  draw();
}
if (window.aredl.onUpdateProgress) window.aredl.onUpdateProgress(statusUpdate);
if (window.aredl.getUpdateStatus) window.aredl.getUpdateStatus().then(statusUpdate).catch(() => {});
// a Google Drive sync (shown only when it lasts a moment, so the quick background ones don't flash)
let syncChipTimer = 0;
if (window.aredl.onSyncBusy) window.aredl.onSyncBusy((busy) => {
  clearTimeout(syncChipTimer);
  if (busy) syncChipTimer = setTimeout(() => statusSet('sync', { icon: 'spin', text: 'Syncing with Google Drive', progress: null }), 700);
  else statusSet('sync', null);
});

// the minimised video (the chip is also what a minimising player glides into, see keepPlaying)
function videoChipSpec(d) {
  const playing = d.isPlaying();
  return {
    icon: playing ? 'dot' : 'pause', text: playing ? 'Playing in the background' : 'Paused', sub: d.title || 'Video', progress: null,
    buttons: [{ act: 'toggle', label: playing ? 'Pause' : 'Play' }, { act: 'show', label: 'Show', tip: 'Bring the player back' }, { act: 'close', tip: 'Stop the video' }],
    onAct: (act) => {
      const dd = minimisedDock();
      if (!dd) return;
      if (act === 'toggle') dd.command(dd.isPlaying() ? 'pauseVideo' : 'playVideo');
      else if (act === 'show') dd.popOut();
      else if (act === 'close') dd.destroy();
      setTimeout(updateVideoBar, 150);
    },
  };
}
function updateMiniBadge() {
  const d = minimisedDock();
  syncMediaKeys(d || (window.fx && fx.queueDock ? fx.queueDock() : null) || (window.fx && fx.listenActive && fx.listenActive() ? true : null)); // (a nong that is playing counts too)
  if (!d) { statusSet('video', null); return; }
  statusSet('video', videoChipSpec(d));
}
setInterval(() => { if (!document.hidden) updateVideoBar(); }, 400);
function gddlText(level) { return level.gddl_tier != null ? fmtTier(level.gddl_tier) : '—'; }
function enjText(level) { return level.edel_enjoyment != null ? Math.round(level.edel_enjoyment) + '%' : '—'; }

// ---- Level names inside descriptions become links (checked against the loaded lists only) ----
// Both lists are searched (the list on screen wins when a name exists in both). A level written "NAME (CREATOR)" is found by NAME:
// anything in brackets, in the level's own name and after a name in a description, is never looked at.
let levelIndexCache = { sig: null };
const stripBrackets = (str) => String(str).replace(/\s*[(\[{][^)\]}]*[)\]}]/g, ' ').replace(/\s+/g, ' ').trim();
function levelNameIndex() {
  const lists = MODES.map(m => levelsOf(m));
  const sig = lists.map(l => `${l.length}`).join(':') + ':' + tabModes.list;
  if (levelIndexCache.sig === sig && levelIndexCache.lists && lists.every((l, i) => l === levelIndexCache.lists[i])) return levelIndexCache;
  const norm = (str) => String(str).toLowerCase().replace(/[‘’´`]/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/\s+/g, ' ');
  const map = new Map();
  let maxWords = 1;
  // the list on screen first, so that it wins a tie; within a list the hardest level wins
  const order = [...MODES].sort((a, b) => (a === tabModes.list ? -1 : 0) - (b === tabModes.list ? -1 : 0));
  const seenFrom = new Map();
  for (const m of order) {
    for (const l of levelsOf(m)) {
      const key = norm(stripBrackets(l.name) || l.name);
      if (key.length < 3) continue;
      const prev = map.get(key);
      if (!prev || (seenFrom.get(key) === m && (l.position ?? 1e9) < (prev.position ?? 1e9))) { map.set(key, l); seenFrom.set(key, m); }
      maxWords = Math.max(maxWords, key.split(' ').length);
    }
  }
  levelIndexCache = { sig, lists, map, norm, maxWords: Math.min(maxWords, 7) };
  return levelIndexCache;
}
const LINK_STOPWORDS = new Set(['this', 'that', 'with', 'from', 'have', 'level', 'levels', 'list', 'video', 'verified', 'verification', 'first', 'second', 'third', 'hard', 'easy', 'best', 'good', 'long', 'last', 'part', 'game', 'song', 'music', 'demon', 'extreme', 'insane', 'free', 'full', 'time', 'life', 'world', 'road', 'sequel', 'remake', 'official']);
function linkifyLevels(text, selfLevelId) {
  const idx = levelNameIndex();
  text = String(text);
  if (!idx.map || !idx.map.size) return escapeHtml(text);
  const tokens = [];
  // words split on spaces and on / \ | + & , ; … → – —  ("Fog/Shimmer" -> Fog, Shimmer; "NAME/…" -> NAME); a name that itself holds one of
  // these is still found, because several tokens are joined back together when matching
  const re = /[^\s/\\|+&,;…→–—<>]+/g;
  let m;
  while ((m = re.exec(text))) tokens.push({ start: m.index, end: m.index + m[0].length });
  let out = '', cursor = 0, i = 0;
  while (i < tokens.length) {
    let hit = null;
    for (let n = Math.min(idx.maxWords, tokens.length - i); n >= 1 && !hit; n--) {
      const raw = text.slice(tokens[i].start, tokens[i + n - 1].end);
      if (/[(\[{)\]}]/.test(raw.replace(/^[(\[{]+|[)\]}]+$/g, ''))) continue; // a bracket in the middle of the words: not a name
      let key = idx.norm(raw);
      let extra = 0;
      let level = idx.map.get(key);
      if (!level && /'s$/.test(key)) { key = key.replace(/'s$/, ''); level = idx.map.get(key); extra = 2; } // "Fog's"
      if (!level || String(level.level_id) === String(selfLevelId)) continue;
      const bare = raw.replace(/^[^\p{L}\p{N}]+/u, '');
      // a single word must be Capitalised and not an everyday word, to keep false links down
      if (n === 1 && (LINK_STOPWORDS.has(key) || !/^\p{Lu}/u.test(bare))) continue;
      const lead = raw.length - bare.length;
      const trail = (raw.match(/[^\p{L}\p{N}]+$/u) || [''])[0].length;
      hit = { level, from: tokens[i].start + lead, to: tokens[i + n - 1].end - trail - extra, n };
    }
    if (hit) {
      out += escapeHtml(text.slice(cursor, hit.from))
        + `<a href="#" class="level-link" data-jump="${escapeHtml(String(hit.level.level_id))}">${escapeHtml(text.slice(hit.from, hit.to))}</a>`;
      cursor = hit.to;
      i += hit.n;
      // "NAME (CREATOR)": the bracket after a name is skipped, whatever is inside it
      const br = /^\s*[(\[{][^)\]}]*[)\]}]/.exec(text.slice(cursor));
      if (br) { const end = cursor + br[0].length; out += escapeHtml(text.slice(cursor, end)); cursor = end; while (i < tokens.length && tokens[i].start < end) i++; }
    } else {
      i++;
    }
  }
  return out + escapeHtml(text.slice(cursor));
}

// ---- GD level details (Settings › GD level details) ----
// Length, objects, downloads, likes, rate type and the in-game description, from the game server: one request per level, only while the setting is on,
// kept for the session (Refresh asks again). The rate picture is the only thing loaded from gdbrowser.com.
const gdInfoCache = new CappedMap(300);   // game level id -> the answer
const gdInflight = new Map();    // game level id -> the request on its way
let gdSeq = 0;                   // tells a newer drawing of a zone from the one a late answer belongs to
function loadGdLevel(id) {
  const key = String(id);
  if (!gdDetailsOn()) return Promise.resolve({ ok: false, off: true }); // never asked while the setting is off
  if (gdInfoCache.has(key)) return Promise.resolve(gdInfoCache.get(key));
  if (!gdInflight.has(key)) {
    gdInflight.set(key, Promise.resolve(window.aredl.getGdLevel(key)).catch(() => ({ ok: false })).then((r) => {
      if (r && r.ok) { gdInfoCache.set(key, r); adoptGdSong(key, r); }
      return r;
    }).finally(() => gdInflight.delete(key)));
  }
  return gdInflight.get(key);
}
function gdRatePicUrl(rate) { return `${GD_RATE_PICS}demon-extreme${rate === 'rated' ? '' : '-' + rate}.png`; }
// The card is the same whatever it shows: only its text differs (`loading` fills it with placeholders, so it keeps its shape while the reply is on its way).
function gdDetailsHtml(info, { loading = false, descMin = 0 } = {}) {
  const rate = !loading && info.rate ? Pure.GD_RATES[info.rate] : null;
  const rateHtml = loading
    ? '<span class="gd-rate gd-unrated" data-fx="text" data-fx-key="gd:rate">…</span>'
    : rate
      ? `<span class="gd-rate" style="--rc:${rate.color}" data-fx="text" data-fx-key="gd:rate"><img class="gd-rate-pic" data-gd-rate="${info.rate}" alt="" hidden><span class="gd-rate-name">${escapeHtml(rate.label)}</span></span>`
      : '<span class="gd-rate gd-unrated" data-fx="text" data-fx-key="gd:rate">Not rated</span>';
  const length = !loading && info.length != null ? Pure.GD_LENGTHS[info.length] : '';
  const stat = (key, label, value) => `<div class="gd-stat"><div class="stat-label">${label}</div><div class="gd-value" data-fx="text" data-fx-key="gd:${key}">${value}</div></div>`;
  const ok = !loading;
  const coins = ok ? (info.coins > 0 ? `${info.coins} · ${info.coinsVerified ? 'verified' : 'unverified'}` : 'None') : '—';
  const unit = ok && info.length === 5 ? 'moons' : 'stars';
  const ext = gdExtendedOn() ? `<div class="gd-stats gd-ext">
      ${stat('creator', 'Creator', ok ? escapeHtml(info.creator) || '—' : '—')}
      ${stat('stars', 'Stars', ok && info.stars > 0 ? `${info.stars} ${unit}` : '—')}
      ${stat('copied', 'Copied from', ok ? (info.copiedFrom > 0 ? `<span class="copyable" data-copy="${info.copiedFrom}" data-copy-label="Level ID" title="Click to copy">${info.copiedFrom}</span>` : 'Original') : '—')}
      ${stat('uploaded', 'Uploaded', ok && info.uploaded ? `${escapeHtml(info.uploaded)} ago` : '—')}
      ${stat('updated', 'Updated', ok && info.updated ? `${escapeHtml(info.updated)} ago` : '—')}
      ${stat('editor', 'Editor time', ok ? Pure.formatEditorTime(info.editorTime) || '—' : '—')}
    </div>` : '';
  const desc = loading ? 'Loading…' : info.description ? escapeHtml(info.description) : 'No in-game description.';
  const descCls = loading || info.description ? '' : ' gd-desc-empty';
  return `<div class="gd-details"${loading ? '' : ' data-gd-full'} data-fx="box" data-fx-key="gd">
    <div class="gd-head"><span class="gd-title">GD level details</span>${rateHtml}</div>
    <div class="gd-stats">
      ${stat('length', 'Length', loading ? '—' : escapeHtml(length) || '—')}
      ${stat('objects', 'Objects', !loading && info.objects > 0 ? Pure.formatGdCount(info.objects, { cap: Pure.GD_OBJECT_CAP }) : '—')}
      ${stat('downloads', 'Downloads', loading ? '—' : Pure.formatGdCount(info.downloads))}
      ${stat('likes', 'Likes', loading ? '—' : Pure.formatGdCount(info.likes))}
      ${stat('coins', 'Coins', coins)}
      ${stat('version', 'Game version', ok ? Pure.formatGdVersion(info.gameVersion) || '—' : '—')}
    </div>
    ${ext}
    <p class="gd-desc${descCls}" data-fx="text" data-fx-key="gd:desc"${loading && descMin > 0 ? ` style="min-height:${Math.round(descMin)}px"` : ''}>${desc}</p>
    ${loading ? '' : rawDetails('Game server reply', { reply: info.raw || '', parsed: Object.fromEntries(Object.entries(info).filter(([k]) => k !== 'raw' && k !== 'ok')) })}
  </div>`;
}
function gdNoteHtml(text, retry) {
  return `<div class="gd-details" data-fx="box" data-fx-key="gd"><div class="gd-head"><span class="gd-title">GD level details</span>${retry ? '<button type="button" class="btn btn-ghost small-btn" data-gd-retry>Try again</button>' : ''}</div><div class="gd-note">${escapeHtml(text)}</div></div>`;
}
// the rate picture appears once it has loaded; a missing one just leaves the rate's name
function hydrateGdPics(root) {
  root.querySelectorAll('img[data-gd-rate]').forEach((img) => {
    const url = gdRatePicUrl(img.dataset.gdRate);
    img.onload = () => { logPic(url, true); morphPanel(() => { img.hidden = false; }, { ghosts: false }); };
    img.onerror = () => { logPic(url, false); };
    img.src = url;
  });
}
// Fills (or empties) one zone of the panel for a level. A zone that already shows that level is left alone unless `force` is set.
// A card that is already there stays while the next level's reply is on its way (its text then fades to the new text); after a moment it shows placeholders.
function renderGdZone(zoneId, level, { force = false } = {}) {
  const zone = document.getElementById(zoneId);
  if (!zone) return;
  if (!gdDetailsOn() || !level || level.level_id == null) {
    morphPanel(() => { zone.innerHTML = ''; delete zone.dataset.gdLevel; delete zone.dataset.gdState; });
    return;
  }
  const id = String(level.level_id);
  if (!force && zone.dataset.gdLevel === id && zone.dataset.gdState) return;
  const seq = ++gdSeq;
  zone.dataset.gdLevel = id;
  zone.dataset.gdSeq = String(seq);
  const show = (r) => morphPanel(() => {
    zone.dataset.gdState = r && r.ok ? 'done' : 'failed';
    zone.innerHTML = r && r.ok ? gdDetailsHtml(r) : gdNoteHtml('The details couldn’t be loaded from the game server.', true);
    if (r && r.ok) { hydrateGdPics(zone); if (adoptGdSong(level.level_id, r) || gdSongs.has(String(level.level_id))) refreshSongStats(); } // (a song the list lacks fills the Song box above, in the same change)
  });
  if (gdInfoCache.has(id)) { show(gdInfoCache.get(id)); return; }
  const had = !!zone.querySelector('.gd-details[data-gd-full]');
  const descH = had ? (zone.querySelector('.gd-desc') || {}).offsetHeight || 0 : 0;
  zone.dataset.gdState = 'loading';
  const placeholders = () => morphPanel(() => { zone.innerHTML = gdDetailsHtml(null, { loading: true, descMin: descH }); });
  let timer = 0;
  if (had) timer = setTimeout(() => { if (zone.isConnected && zone.dataset.gdSeq === String(seq) && zone.dataset.gdState === 'loading') placeholders(); }, 160);
  else placeholders();
  loadGdLevel(id).then((r) => {
    clearTimeout(timer);
    if (!document.body.contains(zone) || zone.dataset.gdSeq !== String(seq) || !gdDetailsOn()) return;
    show(r);
  });
}
// draws the zones of whatever is open again (the setting changed, Try again, Refresh)
function refreshGdZones(opts = { force: true }) {
  const single = document.getElementById('panelGdZone');
  if (single) {
    const level = state.multi.size < 2 && state.selectedId != null ? state.levels.find(l => String(l.id) === String(state.selectedId)) : null;
    renderGdZone('panelGdZone', level, opts);
  }
  const multi = document.getElementById('multiGdZone');
  if (multi) renderGdZone('multiGdZone', state.multi.size >= 2 ? viewedMultiLevel() : null, opts);
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-gd-retry]')) refreshGdZones(); });

// Shows the single-level panel. (The video itself lives in the video dock, outside
// this panel, so re-rendering the panel never restarts it.)
function applyDetailHtml(html) {
  morphPanel(() => { $('#detailInner').innerHTML = html; }); // (blocks in both levels glide, new ones fade in, old ones fade out)
}

// One box of the level info grid; a box with nothing to show is left out (the Song box is always shown).
function factHtml(label, has, valueHtml, { attrs = '', cls = '', slot = '' } = {}) {
  if (!has) return '';
  const fx = (part) => (slot ? ` data-fx="text" data-fx-key="fact:${slot}:${part}"` : '');
  return `<div class="stat-plain${cls === 'fact-song' ? ' fact-song' : ''}"><div class="stat-label"${fx('label')}>${label}</div><div class="stat-value${cls && cls !== 'fact-song' ? ' ' + cls : ''}"${attrs ? ' ' + attrs : ''}${fx('value')}>${valueHtml}</div></div>`;
}
// The level info is always two rows: Level ID, List Points and Edel Enjoyment on top; Song, NLW Tier, GDDL Tier and Difficulty below (Song is always in the bottom row).
function factRowHtml(boxes, rowKey = '') {
  const html = boxes.join('');
  return html ? `<div class="fact-row"${rowKey ? ` data-fx="row" data-fx-key="row:${rowKey}"` : ''}>${html}</div>` : '';
}
// ---- Level panel layout touches ----
// 1) The text in a level info box grows (up to 30px) while it still fits its box on one line and the rows do not get taller, so a short value fills its box
//    and a long one stays at the normal size. It differs from level to level.
function fitLevelFacts() {
  document.querySelectorAll('#detailInner .level-facts').forEach((grid) => {
    if (!grid.offsetWidth) return;
    const sig = `${grid.offsetWidth}|${grid.querySelectorAll('.stat-plain:not([hidden])').length}|${grid.textContent}`;
    if (grid._fitSig === sig) return; // (nothing that decides the sizes has changed since the last fit)
    const vals = [...grid.querySelectorAll('.fact-row > .stat-plain:not([hidden]) > .stat-value')];
    const rows = [...grid.querySelectorAll(':scope > .fact-row')];
    vals.forEach(v => { v.style.fontSize = ''; });
    if (!vals.length) return;
    const tallest = () => Math.max(...rows.map(r => r.getBoundingClientRect().height));
    const base = tallest();
    vals.forEach((v) => {
      const b = parseFloat(getComputedStyle(v).fontSize) || 16;
      const fits = (px) => {
        v.style.fontSize = px + 'px'; v.style.whiteSpace = 'nowrap'; v.style.flexWrap = 'nowrap';
        const ok = v.scrollWidth <= v.clientWidth && tallest() <= base + 0.5;
        v.style.whiteSpace = ''; v.style.flexWrap = '';
        return ok;
      };
      if (!fits(b)) { v.style.fontSize = ''; return; }
      let lo = b, hi = Math.max(b, 30);
      while (hi - lo > 0.5) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
      v.style.fontSize = lo > b ? Math.floor(lo * 2) / 2 + 'px' : '';
    });
    grid._fitSig = sig;
  });
}
// 2) The video bar sits beside the video's top-right corner while the panel is wide enough, above the video (compact) when it is not.
function placeVideoBar() {
  const stage = document.getElementById('videoStage'), bar = document.getElementById('videoBar');
  if (!stage || !bar) return;
  const used = stage.classList.contains('multi') ? 728 : Math.min(640, stage.clientWidth);
  bar.classList.toggle('above', stage.clientWidth < used + 12 + Math.max(190, bar.offsetWidth));
}
let detailLayoutQueued = false;
function queueDetailLayout() {
  if (detailLayoutQueued) return;
  detailLayoutQueued = true;
  requestAnimationFrame(() => { detailLayoutQueued = false; placeVideoBar(); fitLevelFacts(); });
}
(function watchDetailLayout() {
  const root = document.getElementById('detailInner');
  if (!root) return;
  new MutationObserver(queueDetailLayout).observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
  if (window.ResizeObserver) new ResizeObserver(queueDetailLayout).observe(root);
  window.addEventListener('resize', queueDetailLayout);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(queueDetailLayout);
})();
// The levels the person opened, newest first (kept on this computer, not synced): the command palette lists them when nothing is typed. A level that the app
// selects by itself before any click or key (the first one at start) is not counted.
let userInteracted = false;
['mousedown', 'keydown'].forEach(ev => window.addEventListener(ev, () => { userInteracted = true; }, { capture: true, once: true }));
function noteRecentLevel(level) {
  if (!userInteracted || !level || level.level_id == null) return;
  const mode = modeOfLevel(level);
  const list = (Array.isArray(appSettings.recentLevels) ? appSettings.recentLevels : []).filter(r => !(String(r.level_id) === String(level.level_id) && r.mode === mode));
  list.unshift({ level_id: level.level_id, mode, name: String(level.name || '').slice(0, 80), position: level.position ?? null });
  setSetting('recentLevels', list.slice(0, 10));
}
function selectLevel(level, { force = false } = {}) {
  // Clicking the level that's already open (and fully shown) does nothing - no re-fetching.
  const stageNow = document.getElementById('videoStage');
  if (!force && state.multi.size < 2 && String(state.selectedId) === String(level.id)
      && state.detailLoaded === level.id && stageNow && !stageNow.classList.contains('multi')) return;
  noteRecentLevel(level);
  try { window.aredl.playerWarm(); } catch { /* the video just starts a little later */ } // a video usually follows: its connection and player window get ready now
  state.detailLoaded = null;
  state.multiShownId = null;
  state.multi.clear(); // a normal selection always leaves multi-select
  markRangeCards();
  multiRecordsCache.clear(); // records/history are only kept while a multi-selection is active
  multiHistoryCache.clear();
  state.selectedId = level.id;
  document.querySelectorAll('.list-row').forEach(r => r.classList.toggle('selected', r.dataset.id === String(level.id)));

  const gddl = gddlText(level);
  const enj = level.edel_enjoyment != null ? Math.round(level.edel_enjoyment) + '%' : '—';
  const desc = level.description ? linkifyLevels(level.description, level.level_id) : 'No description available.';
  // The number copies on click; the ↗ stays a separate link to Newgrounds.
  const songHtml = songHtmlFor(level);
  const levelIdHtml = levelIdHtmlFor(level);
  const diffHtml = diffCellHtml(level);

  const detailHtml = `
    <h2 class="detail-title">${level.position != null ? `<span class="title-pos" data-fx="text" data-fx-key="title:pos">#${level.position}</span><span class="title-divider" data-fx="move" data-fx-key="title:divider"></span>` : ''}<span class="title-name" data-fx="text" data-fx-key="title:name">${escapeHtml(level.name)}</span>${levelToolsHtml(level, { follow: true, song: true, fxKey: 'title:tools' })}<span class="wheel title-wheel" id="detailWheel" role="status" aria-label="Updating this level" aria-hidden="true"></span>${openGdHtml('level', level.level_id, 'title-open')}</h2>
    <div class="detail-inner">
      ${videoStageHtml(false)}
      <p class="detail-desc" data-fx="text" data-fx-key="desc">${desc}</p>
      <div class="video-tags" data-fx="chips" data-fx-key="tags">${(level.tags || []).map(t => {
        const key = t.toLowerCase();
        const mode = state.tagFilters[key] || '';
        return `<span class="tag-pill ${mode}" data-apply-tag="${escapeHtml(key)}"${tagTitleAttr(t)}>${escapeHtml(t)}</span>`;
      }).join('')}</div>
      <div class="stat-plain-grid level-facts" data-fx="facts" data-fx-key="facts">
        ${factRowHtml([
          factHtml('Level ID', level.level_id != null, levelIdHtml, { slot: 'id' }),
          factHtml('List Points', level.points != null, formatPoints(level.points), { slot: 'points' }),
          factHtml('Edel Enjoyment', level.edel_enjoyment != null, enj, { slot: 'enj' }),
        ], 'top')}
        ${factRowHtml([
          factHtml('Song', true, songHtml, { attrs: `data-song-stat="${escapeHtml(level.song ?? '')}" data-song-level="${escapeHtml(level.level_id ?? '')}"`, cls: 'fact-song', slot: 'song' }),
          factHtml('NLW Tier', !!level.nlw_tier, escapeHtml(level.nlw_tier || ''), { slot: 'nlw' }),
          factHtml('GDDL Tier', level.gddl_tier != null, gddl, { slot: 'gddl' }),
          factHtml(diffLabelFor(level), !!diffHtml, diffHtml, { cls: 'diff-value', slot: 'diff' }),
        ], 'bottom')}
      </div>
      <div id="panelGdZone"></div>
      <div id="panelCreditsZone"></div>
      <div id="panelHistoryZone" data-fx="text" data-fx-key="history"></div>
    </div>
  `;
  // One change for the whole panel: whatever is known at once (the saved details, the game server's saved reply, the credits) is part of it, so everything
  // is laid out in its final size before anything moves. The GD card stays where it is (only its text changes), and the credits keep their height while they load.
  const commit = () => {
    if (String(state.selectedId) !== String(level.id) || state.multi.size >= 2) return; // another level was chosen while this one was gathered
    const gdOld = document.getElementById('panelGdZone');
    const gdKeep = gdOld && gdOld.querySelector('.gd-details[data-gd-full]') ? gdOld : null;
    const creditsH = (document.getElementById('panelCreditsZone') || {}).offsetHeight || 0;
    morphPanel(() => {
      $('#detailInner').innerHTML = detailHtml;
      if (gdKeep) { const fresh = document.getElementById('panelGdZone'); if (fresh) fresh.replaceWith(gdKeep); }
      renderGdZone('panelGdZone', level);
      ccRefresh(level, false);
      loadLevelDetail(level);
      const cz = document.getElementById('panelCreditsZone');
      if (cz && !cz.firstElementChild) holdZone(cz, creditsH);
      loadLevelHistory(level);
    });
    // asked again only when the level stays open for a moment: stepping through levels quickly makes no requests for the ones passed over
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => { if (String(state.selectedId) === String(level.id) && state.multi.size < 2) refreshLevelInBackground(level); }, 600);
  };
  // A level whose data is all known opens at once. Otherwise the open level stays for a moment while the data is fetched together (at most 0.45s), so the new one
  // appears complete in one transition instead of arriving piece by piece. The first level of a blank panel just opens (its pieces fade in as they arrive).
  if (!document.getElementById('videoStage') || levelDataReady(level)) commit();
  else Promise.race([prefetchLevel(level), new Promise(r => setTimeout(r, 450))]).then(commit);
  loadLevelRecords(level);
  pushNavState();
}


// ---------------------------------------------------------------------------
// Multi-select (ctrl/cmd + click in the Demon List)
//
// With 2+ levels selected the detail panel becomes a summary of the whole
// group instead of one level: position range, merged tags, total points,
// average enjoyment and every publisher. Dropping back to 1 level (or a
// plain click) returns to the normal single-level view.
// ---------------------------------------------------------------------------
const publisherNames = new Map(); // publisher id -> display name
let multiToken = 0;                // invalidates in-flight work when the selection changes

function rememberPublisher(data) {
  const pub = data && data.publisher;
  const id = (pub && typeof pub === 'object' && pub.id) || data?.publisher_id;
  const name = personName(pub);
  if (id != null && name) publisherNames.set(String(id), name);
  uniqueVerifiers(data).forEach(v => { if (v.id) publisherNames.set(String(v.id), personName(v)); });
}

function isRowSelected(id) {
  return state.multi.size >= 2 ? state.multi.has(String(id)) : String(id) === String(state.selectedId);
}

function toggleMultiSelect(level) {
  const id = String(level.id);
  // Starting a multi-selection: the level that's already open counts as the first pick.
  if (!state.multi.size && state.selectedId != null) {
    state.multi.add(String(state.selectedId));
    state.multiViewId = state.selectedId; // keep showing the level that was already open
  }
  if (state.multi.has(id)) state.multi.delete(id);
  else state.multi.add(id);

  if (state.multi.size < 2) {
    // Back to (at most) one level: show it normally.
    const only = state.multi.size === 1 ? [...state.multi][0] : id;
    const target = state.levels.find(l => String(l.id) === String(only));
    if (target) selectLevel(target);
    return;
  }
  renderMultiSelection();
  markRangeCards();
}

let multiOrder = [];   // the selected level objects, in list order
let multiViewSeq = 0;  // invalidates in-flight video loads when the viewed level changes
const multiRecordsCache = new Map(); // level_id -> records, kept only while 2+ levels are selected
const multiHistoryCache = new Map(); // level_id -> position history, same lifetime

function updateMultiCaption(i) {
  const l = multiOrder[i];
  const el = document.getElementById('multiCaption');
  if (!l || !el) return;
  morphPanel(() => {
    el.innerHTML = `${l.position != null ? `<span class="multi-caption-pos" data-fx="text" data-fx-key="cap:pos">#${l.position}</span>` : ''}<span class="multi-caption-name" data-fx="text" data-fx-key="cap:name">${escapeHtml(l.name)}</span>${levelToolsHtml(l, { follow: true, song: true, end: true, fxKey: 'cap:tools' })}<span class="multi-caption-count" data-fx="text" data-fx-key="cap:count">${i + 1} / ${multiOrder.length}</span>${openGdHtml('level', l.level_id, 'title-open')}`;
  });
}

// Show one level of the selection in the video area; the background and the
// records column follow it. Details/records are fetched once per level and
// reused while the multi-selection lasts.
function showMultiLevel(i) {
  const n = multiOrder.length;
  if (!n) return;
  i = ((i % n) + n) % n;
  const level = multiOrder[i];
  state.multiViewId = level.id;
  state.multiShownId = level.id;
  state.selectedId = level.id;
  pushNavState(); // each level you step to in a range is its own back/forward step
  const seq = ++multiViewSeq;
  morphPanel(() => { updateMultiCaption(i); updateMultiViewedUiNow(); }); // (one change: everything of the new level fades or glides together)

  // Records and position history are not fetched automatically in a level
  // range - a button loads them. Anything already loaded this session shows straight away.
  if (multiRecordsCache.has(level.level_id)) loadLevelRecords(level);
  else showRecordsLoadButton();
  const historyZone = document.getElementById('panelHistoryZone');
  if (multiHistoryCache.has(level.level_id)) loadLevelHistory(level);
  else if (historyZone) setPanelHtml(historyZone, `<div class="section-label">Position History</div><button class="btn btn-ghost" data-multi-load="history">Load position history</button>`);

  const zone = document.getElementById('panelVideoZone');
  const cached = detailCache.get(level.level_id);
  if (cached) { renderLevelDetail(cached); return; }
  if (zone) { delete zone.dataset.level; zone.innerHTML = videoSkeletonHtml(); }
  window.aredl.getLevelDetail(level.level_id, modeOfLevel(level)).then(data => {
    detailCache.set(level.level_id, data);
    rememberPublisher(data);
    if (seq === multiViewSeq && state.multi.size >= 2) { renderLevelDetail(data); renderMultiCredits(); }
  }).catch(err => {
    if (seq !== multiViewSeq || state.multi.size < 2) return;
    const z = document.getElementById('panelVideoZone');
    if (z) z.innerHTML = `<div class="dim" style="padding:14px;">Couldn't load the video (${escapeHtml(errMsg(err))}).</div>`;
  });
}

function showRecordsLoadButton() {
  abortRecords();
  recState = null;
  $('#recordsMore').innerHTML = '';
  $('#recordsCol').hidden = false;
  recordsData = [];
  recordsFiltered = [];
  $('#recordsCount').textContent = '';
  $('#recordsSearch').value = '';
  $('#recordsPager').innerHTML = '';
  $('#recordsRawZone').innerHTML = '';
  $('#recordsList').innerHTML = '<div class="load-on-demand"><button class="btn btn-ghost" data-multi-load="records">Load records</button></div>';
}

function viewedMultiLevel() {
  return multiOrder.find(l => String(l.id) === String(state.multiViewId)) || null;
}

// Publishers of every level in the range (the one for the level being viewed is bold),
// with the viewed level's verifier(s) underneath.
let multiCredit = { ids: [], settled: false, creatorsSettled: false, token: 0 };
function renderMultiCredits() {
  const zone = document.getElementById('multiCreditsZone');
  if (!zone || multiCredit.token !== multiToken) return;
  const cur = viewedMultiLevel();
  const curPub = cur && cur.publisher_id != null ? String(cur.publisher_id) : null;
  const rows = [];
  if (multiCredit.ids.length) {
    const links = multiCredit.ids.map(id =>
      `<a href="#" class="pub-link${id === curPub ? ' current' : ''}" data-lookup-publisher="${escapeHtml(id)}">${escapeHtml(publisherNames.get(id) || (multiCredit.settled ? `Publisher ${id}` : 'Loading…'))}</a>`);
    rows.push([multiCredit.ids.length > 1 ? 'Publishers' : 'Publisher', links.join(', ')]);
  }
  // every verifier across the range (same as the publishers); the viewed level's are bold
  const people = new Map();
  const mine = new Set();
  multiOrder.forEach(l => {
    const d = detailCache.get(l.level_id);
    if (!d) return;
    uniqueVerifiers(d).forEach(v => {
      const k = String(v.id || personName(v));
      if (!people.has(k)) people.set(k, v);
      if (cur && l.level_id === cur.level_id) mine.add(k);
    });
  });
  const pending = !multiCredit.settled && multiOrder.some(l => !detailCache.has(l.level_id));
  if (people.size) {
    const links = [...people.entries()].map(([k, v]) => personLinkHtml(v, { current: mine.has(k) }));
    rows.push([people.size > 1 ? 'Verifiers' : 'Verifier', links.join(', ') + (pending ? ' …' : '')]);
  } else if (pending) {
    rows.push(['Verifier', 'Loading…']);
  }
  // every creator across the range, right under the verifiers and treated the same: the viewed level's are bold
  const creatorPeople = new Map();
  const creatorMine = new Set();
  multiOrder.forEach(l => {
    const list = creatorsDone.get(l.level_id);
    if (!list) return;
    list.forEach(c => {
      const k = String(c.id ?? personName(c));
      if (!creatorPeople.has(k)) creatorPeople.set(k, c);
      if (cur && l.level_id === cur.level_id) creatorMine.add(k);
    });
  });
  const creatorsPending = !multiCredit.creatorsSettled && multiOrder.some(l => !creatorsDone.has(l.level_id));
  if (creatorPeople.size) {
    const links = [...creatorPeople.entries()].map(([k, c]) => creatorLinkHtml(c, { current: creatorMine.has(k) }));
    rows.push([creatorPeople.size > 1 ? 'Creators' : 'Creator', links.join(', ') + (creatorsPending ? ' …' : '')]);
  } else if (creatorsPending) {
    rows.push(['Creator', 'Loading…']);
  }
  setPanelHtml(zone, creditsHtml(rows));
}

function markCurrentPublisher() { renderMultiCredits(); }

// Everything in the summary that depends on the level currently being viewed:
// its own stats, the individual numbers in brackets, which tags it has, and
// which publisher is its own.
function updateMultiViewedUiNow() {
  const level = viewedMultiLevel();
  if (!level || !document.querySelector('.multi-video-zone')) return;
  const set = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
  set('multiDesc', level.description ? linkifyLevels(level.description, level.level_id) : 'No description available.');
  set('multiLevelId', levelIdHtmlFor(level, true));
  set('multiPointsIndiv', `(${formatPoints(level.points)})`);
  set('multiEnjIndiv', `(${enjText(level)})`);
  set('multiSong', songHtmlFor(level));
  { const se = document.getElementById('multiSong'); if (se) { se.dataset.songStat = level.song == null ? '' : String(level.song); se.dataset.songLevel = level.level_id == null ? '' : String(level.level_id); } }
  set('multiNlw', escapeHtml(level.nlw_tier || ''));
  set('multiGddl', level.gddl_tier != null ? escapeHtml(gddlText(level)) : '');
  set('multiDiff', diffCellHtml(level));
  set('multiDiffLabel', diffLabelFor(level));
  // a box with nothing to show is hidden for this level (the Song box never is)
  const showFact = (id, has) => { const box = document.getElementById(id) && document.getElementById(id).closest('.stat-plain'); if (box) box.hidden = !has; };
  showFact('multiLevelId', level.level_id != null);
  showFact('multiNlw', !!level.nlw_tier);
  showFact('multiGddl', level.gddl_tier != null);
  showFact('multiDiff', !!document.getElementById('multiDiff').innerHTML);
  renderGdZone('multiGdZone', level);
  ccRefresh(level, true);
  const own = new Set((level.tags || []).map(t => String(t).toLowerCase()));
  document.querySelectorAll('#multiTags .tag-pill').forEach(el => el.classList.toggle('in-level', own.has(el.dataset.applyTag)));
  markCurrentPublisher(level);
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-multi-load]');
  if (!btn || state.multi.size < 2) return;
  const level = viewedMultiLevel();
  if (!level) return;
  if (btn.dataset.multiLoad === 'records') loadLevelRecords(level);
  else if (btn.dataset.multiLoad === 'history') loadLevelHistory(level);
});

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-multi-nav]');
  if (!btn || state.multi.size < 2) return;
  const cur = multiOrder.findIndex(l => String(l.id) === String(state.multiViewId));
  showMultiLevel((cur < 0 ? 0 : cur) + Number(btn.dataset.multiNav));
});

function renderMultiSelection() {
  const levels = [...state.multi].map(id => state.levels.find(l => String(l.id) === id)).filter(Boolean)
    .sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9) || NAME_COLLATOR.compare(a.name, b.name));
  if (levels.length < 2) { state.multi.clear(); return; }
  const token = ++multiToken;
  multiOrder = levels;

  document.querySelectorAll('.list-row').forEach(r => r.classList.toggle('selected', state.multi.has(r.dataset.id)));

  const positions = levels.map(l => l.position).filter(p => p != null);
  const lo = positions.length ? Math.min(...positions) : null;
  const hi = positions.length ? Math.max(...positions) : null;
  const range = lo == null ? '—' : (lo === hi ? `#${lo}` : `#${lo}-#${hi}`);

  const totalPoints = levels.reduce((sum, l) => sum + (l.points || 0), 0);
  const enjoyments = levels.map(l => l.edel_enjoyment).filter(v => v != null);
  const enj = enjoyments.length ? Math.round(enjoyments.reduce((a, b) => a + b, 0) / enjoyments.length) + '%' : '—';

  // Every tag across the group, deduped case-insensitively, known tags in their usual order.
  const tagMap = new Map();
  levels.forEach(l => (l.tags || []).forEach(t => { if (!tagMap.has(String(t).toLowerCase())) tagMap.set(String(t).toLowerCase(), String(t)); }));
  const orderOf = (key) => { const i = ALL_TAGS.findIndex(t => t.toLowerCase() === key); return i === -1 ? 1e6 : i; };
  const tagsHtml = [...tagMap.entries()].sort((a, b) => orderOf(a[0]) - orderOf(b[0]) || a[1].localeCompare(b[1])).map(([key, label]) =>
    `<span class="tag-pill ${state.tagFilters[key] || ''}" data-apply-tag="${escapeHtml(key)}"${tagTitleAttr(label)}>${escapeHtml(label)}</span>`).join('');

  const publisherIds = [...new Set(levels.map(l => l.publisher_id).filter(v => v != null).map(String))];
  const countText = `${levels.length} levels selected`;

  let viewIdx = levels.findIndex(l => String(l.id) === String(state.multiViewId));
  const stageEl = document.getElementById('videoStage');
  const panelExists = !!(stageEl && stageEl.classList.contains('multi'));

  if (!panelExists) {
    const titleHtml = `<h2 class="detail-title"><span class="title-pos" id="multiRange" data-fx="text" data-fx-key="title:pos">${escapeHtml(range)}</span><span class="title-divider" data-fx="move" data-fx-key="title:divider"></span><span class="title-name" data-fx="text" data-fx-key="title:name">Level Range</span><span class="multi-badge" id="multiCount" data-fx="text" data-fx-key="title:badge">${escapeHtml(countText)}</span></h2>`;
    const restHtml = `
        <p class="detail-desc" id="multiDesc" data-fx="text" data-fx-key="desc"></p>
        <div class="video-tags" id="multiTags" data-fx="chips" data-fx-key="tags">${tagsHtml}</div>
        <div class="multi-actions" id="multiActions">
          <button type="button" class="btn btn-ghost small-btn" data-multi-act="fav" data-tip="Add every selected level to your favourites">Favourite all</button>
          <button type="button" class="btn btn-ghost small-btn" data-multi-act="follow" data-tip="Follow every selected level">Follow all</button>
          <button type="button" class="btn btn-ghost small-btn" data-multi-act="list" data-tip="Add every selected level to one of your lists">Add all to a list…</button>
          <button type="button" class="btn btn-ghost small-btn" data-multi-act="queue" data-tip="Add the videos of every selected level to the video queue">Queue all videos</button>
        </div>
        <div class="stat-plain-grid level-facts" data-fx="facts" data-fx-key="facts">
          <div class="fact-row" data-fx="row" data-fx-key="row:top">
            <div class="stat-plain"><div class="stat-label" data-fx="text" data-fx-key="fact:id:label">Level ID</div><div class="stat-value" id="multiLevelId" data-fx="text" data-fx-key="fact:id:value">—</div></div>
            <div class="stat-plain"><div class="stat-label" data-fx="text" data-fx-key="fact:points:label">Combined List Points</div><div class="stat-value" data-fx="text" data-fx-key="fact:points:value"><span id="multiPoints">${formatPoints(totalPoints)}</span> <span class="stat-indiv" id="multiPointsIndiv"></span></div></div>
            <div class="stat-plain"><div class="stat-label" data-fx="text" data-fx-key="fact:enj:label">Average EDEL Enjoyment</div><div class="stat-value" data-fx="text" data-fx-key="fact:enj:value"><span id="multiEnj">${enj}</span> <span class="stat-indiv" id="multiEnjIndiv"></span></div></div>
          </div>
          <div class="fact-row" data-fx="row" data-fx-key="row:bottom">
            <div class="stat-plain fact-song"><div class="stat-label" data-fx="text" data-fx-key="fact:song:label">Song</div><div class="stat-value" id="multiSong" data-fx="text" data-fx-key="fact:song:value">—</div></div>
            <div class="stat-plain"><div class="stat-label" data-fx="text" data-fx-key="fact:nlw:label">NLW Tier</div><div class="stat-value" id="multiNlw" data-fx="text" data-fx-key="fact:nlw:value">—</div></div>
            <div class="stat-plain"><div class="stat-label" data-fx="text" data-fx-key="fact:gddl:label">GDDL Tier</div><div class="stat-value" id="multiGddl" data-fx="text" data-fx-key="fact:gddl:value">—</div></div>
            <div class="stat-plain"><div class="stat-label" id="multiDiffLabel" data-fx="text" data-fx-key="fact:diff:label">Difficulty</div><div class="stat-value diff-value" id="multiDiff" data-fx="text" data-fx-key="fact:diff:value">—</div></div>
          </div>
        </div>
        <div id="multiGdZone"></div>
        <div id="multiCreditsZone"></div>
        <div id="multiPacksZone" class="multi-packs-zone" data-fx="text" data-fx-key="multipacks"></div>
        <div id="panelHistoryZone" data-fx="text" data-fx-key="history"></div>`;
    const oldTitle = document.querySelector('#detailInner > .detail-title');
    if (stageEl && oldTitle) {
      // Turn the open single-level panel into the range panel in place: swap the
      // title and everything under the video, but keep the video element itself.
      morphPanel(() => {
        oldTitle.outerHTML = titleHtml;
        const inner = stageEl.parentElement;
        [...inner.children].forEach(ch => { if (ch !== stageEl) ch.remove(); });
        inner.insertAdjacentHTML('beforeend', restHtml);
        stageEl.classList.add('multi');
        stageEl.querySelector('#panelVideoZone').classList.add('multi-video-zone');
      });
    } else {
      applyDetailHtml(`${titleHtml}<div class="detail-inner">${videoStageHtml(true)}${restHtml}</div>`);
    }
  } else {
    // Panel already showing: refresh just the summary so the video doesn't restart.
    morphPanel(() => {
      $('#multiRange').textContent = range;
      $('#multiCount').textContent = countText;
      $('#multiTags').innerHTML = tagsHtml;
      $('#multiPoints').textContent = formatPoints(totalPoints);
      $('#multiEnj').textContent = enj;
    });
  }
  { const eb = document.getElementById('multiEnj') && document.getElementById('multiEnj').closest('.stat-plain'); if (eb) eb.hidden = enj === '—'; }
  if (typeof renderMultiPacks === 'function') renderMultiPacks();

  let settled = false; // true once every lookup has finished (so unresolved ids show a plain label)
  let creatorsSettled = false;
  const renderPublishers = () => { multiCredit = { ids: publisherIds, settled, creatorsSettled, token }; renderMultiCredits(); };
  renderPublishers();

  // The bulk list only has publisher ids; names come from a level's detail
  // record. One request per publisher we don't already know (3 at a time,
  // to stay friendly to the API's rate limit).
  const todo = levels.filter(l => !detailCache.has(l.level_id));
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const level = todo[next++];
      if (token !== multiToken) return;
      try {
        let data = detailCache.get(level.level_id);
        if (!data) { data = await window.aredl.getLevelDetail(level.level_id, modeOfLevel(level)); detailCache.set(level.level_id, data); }
        rememberPublisher(data);
      } catch { /* leave the id as a fallback label */ }
      renderPublishers();
      await sleep(120);
    }
  };
  Promise.all([worker(), worker(), worker()]).then(() => {
    settled = true; // anything still unresolved falls back to "Publisher <id>" (still clickable)
    renderPublishers();
  });
  // Creators: loaded automatically for every level in the range, each one asked for only once (a level that was
  // looked at before, or is already being fetched, isn't requested again). 2 at a time, like the publishers.
  const creatorTodo = levels.filter(l => !creatorsDone.has(l.level_id));
  let nextCreator = 0;
  const creatorWorker = async () => {
    while (nextCreator < creatorTodo.length) {
      const level = creatorTodo[nextCreator++];
      if (token !== multiToken) return;
      await fetchCreators(level);
      renderPublishers();
      await sleep(120);
    }
  };
  Promise.all([creatorWorker(), creatorWorker()]).then(() => { creatorsSettled = true; renderPublishers(); });

  const wantIdx = viewIdx < 0 ? 0 : viewIdx;
  if (!panelExists || viewIdx < 0 || String(levels[wantIdx].id) !== String(state.multiShownId)) showMultiLevel(wantIdx);
  else morphPanel(() => { updateMultiCaption(viewIdx); updateMultiViewedUiNow(); });
  pushNavState();
}

// ---------------------------------------------------------------------------
// A level that is opened shows what is saved, then is asked for again in the background: whatever changed (usually the position history) is put in
// place without a reload, the video keeps playing, and the saved copy is replaced. The wheel beside the level's name shows while this runs.
// (With “Keep level data” off everything was just asked for, so there is nothing to refresh.)
// ---------------------------------------------------------------------------
let levelRefreshSeq = 0, refreshTimer = 0;
async function refreshLevelInBackground(level) {
  if (!level || level.level_id == null || appSettings.levelCache === false) return;
  const seq = ++levelRefreshSeq, id = level.level_id, mode = modeOfLevel(level), hKey = historyKey(level);
  const wheel = (on) => { const w = document.getElementById('detailWheel'); if (w) w.classList.toggle('on', on); };
  const here = () => seq === levelRefreshSeq && String(state.selectedId) === String(level.id) && state.multi.size < 2;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  wheel(true);
  try {
    const api = window.aredl;
    const [detail, history, creators] = await Promise.all([
      api.getLevelDetail(id, mode, true).catch(() => null),
      api.getLevelHistory(id, mode, true).catch(() => null),
      api.getLevelCreators(id, mode, true).catch(() => null),
    ]);
    if (!here()) return;
    // the details: the credits and the raw box are updated in place; the video is only touched when the video itself changed
    if (detail) {
      const old = detailCache.get(id);
      detailCache.set(id, detail);
      if (old && !same(old, detail)) {
        rememberPublisher(detail);
        if (findYoutubeUrl(old) !== findYoutubeUrl(detail)) insertLevelDetails(renderLevelDetail(detail));
        else {
          renderPanelCredits(detail);
          const hz = document.getElementById('panelHistoryZone'), prev = hz && hz.previousElementSibling; // the box with the full response sits just above the history
          if (prev && prev.matches('details.debug-info[data-raw]')) {
            const wasOpen = prev.open; prev.remove();
            insertLevelDetails(rawDetails('Full API response for this level', detail));
            if (wasOpen && hz.previousElementSibling) hz.previousElementSibling.open = true;
          }
        }
      }
    }
    const people = creators ? normalizeCreators(creators) : null;
    if (people && !same(creatorsDone.get(id), people)) {
      creatorsDone.set(id, people); creatorsCache.set(id, Promise.resolve(people));
      if (detailCache.has(id)) renderPanelCredits(detailCache.get(id));
    }
    if (history && !same(historyCache.get(hKey), history)) {
      historyCache.set(hKey, history);
      const zone = document.getElementById('panelHistoryZone');
      if (zone && here()) { const g = $('#historyGroup'), h = $('#historyHideOther'); drawHistory(history, (html) => setPanelHtml(zone, html), [g && g.checked, h && h.checked]); }
    }
  } finally { if (seq === levelRefreshSeq) wheel(false); }
}

// ---------------------------------------------------------------------------
// Level detail (confirmed: GET /aredl/levels/{level_id} returns the full
// record including a verification video link and resolved publisher/
// verifier/creator names, not just the IDs the bulk list gives you).
// ---------------------------------------------------------------------------
const detailCache = new CappedMap(400); // level_id -> resolved detail JSON
const detailInflight = new Map();
const historyCache = new CappedMap(200); // `${mode}:${level id}` -> the position history (kept so a level opens complete)
const historyInflight = new Map();
const historyKey = (level) => `${modeOfLevel(level)}:${level.level_id}`;
function fetchLevelDetailData(level) {
  const id = level.level_id;
  if (detailCache.has(id)) return Promise.resolve(detailCache.get(id));
  if (!detailInflight.has(id)) detailInflight.set(id, Promise.resolve(window.aredl.getLevelDetail(id, modeOfLevel(level))).then((d) => { detailCache.set(id, d); return d; }).finally(() => detailInflight.delete(id)));
  return detailInflight.get(id);
}
function fetchLevelHistory(level) {
  const key = historyKey(level);
  if (historyCache.has(key)) return Promise.resolve(historyCache.get(key));
  if (!historyInflight.has(key)) historyInflight.set(key, Promise.resolve(window.aredl.getLevelHistory(level.level_id, modeOfLevel(level))).then((d) => { historyCache.set(key, d); return d; }).finally(() => historyInflight.delete(key)));
  return historyInflight.get(key);
}
// Everything a level shows besides what the list already has: the details, the creators, the position history and the game server's reply.
function levelDataReady(level) {
  return detailCache.has(level.level_id) && creatorsDone.has(level.level_id) && historyCache.has(historyKey(level))
    && (!gdDetailsOn() || level.level_id == null || gdInfoCache.has(String(level.level_id)));
}
function prefetchLevel(level) {
  const jobs = [fetchLevelDetailData(level).then(() => fetchCreators(level)), fetchLevelHistory(level)];
  if (gdDetailsOn() && level.level_id != null) jobs.push(loadGdLevel(level.level_id));
  return Promise.all(jobs.map(j => Promise.resolve(j).catch(() => null)));
}

function findYoutubeUrl(obj, seen = new Set()) {
  if (!obj || typeof obj !== 'object' || seen.has(obj)) return null;
  seen.add(obj);
  for (const v of Object.values(obj)) {
    if (typeof v === 'string' && /youtu\.?be/i.test(v)) return v;
    if (v && typeof v === 'object') {
      const found = findYoutubeUrl(v, seen);
      if (found) return found;
    }
  }
  return null;
}

// Medal clips: a link to a clip (medal.tv/clips/ID, /clip/ID/HASH, /games/GAME/clips/ID, ...) has the clip's id, and sometimes a second part;
// Medal's own embed address is medal.tv/clip/ID[/HASH]
function findMedalUrl(obj, seen = new Set()) {
  if (!obj || typeof obj !== 'object' || seen.has(obj)) return null;
  seen.add(obj);
  for (const v of Object.values(obj)) {
    if (typeof v === 'string' && /medal\.tv/i.test(v) && medalParts(v)) return v;
    if (v && typeof v === 'object') {
      const found = findMedalUrl(v, seen);
      if (found) return found;
    }
  }
  return null;
}
function medalParts(url) {
  const m = String(url).match(/medal\.tv\/(?:[a-z]{2}\/)?(?:games\/[^/?#]+\/|u(?:sers)?\/[^/?#]+\/)?clips?\/([\w-]{3,60})(?:\/([\w-]{3,60}))?/i)
    || String(url).match(/medal\.tv\/?\?[^#]*contentId=([\w-]{3,60})/i);
  return m ? { id: m[1], hash: m[2] || '' } : null;
}

// Twitch: a record's video is a VOD (twitch.tv/videos/ID, also /CHANNEL/video/ID and /CHANNEL/v/ID, with an optional t= / time= position) or, in older
// data, a clip (clips.twitch.tv/SLUG, twitch.tv/CHANNEL/clip/SLUG)
function findTwitchUrl(obj, seen = new Set()) {
  if (!obj || typeof obj !== 'object' || seen.has(obj)) return null;
  seen.add(obj);
  for (const v of Object.values(obj)) {
    if (typeof v === 'string' && /twitch\.tv/i.test(v) && twitchParts(v)) return v;
    if (v && typeof v === 'object') {
      const found = findTwitchUrl(v, seen);
      if (found) return found;
    }
  }
  return null;
}
function twitchParts(url) {
  const s = String(url);
  const time = (s.match(/[?&](?:t|time)=([\dhms]{1,20})(?:&|#|$)/i) || [])[1] || '';
  let m = s.match(/twitch\.tv\/(?:[\w-]+\/)?(?:videos?|v)\/(\d{3,15})/i) || s.match(/player\.twitch\.tv\/?\?[^#]*video=v?(\d{3,15})/i);
  if (m) return { kind: 'video', id: m[1], time };
  m = s.match(/clips\.twitch\.tv\/(?:embed\?clip=)?([\w-]{3,100})/i) || s.match(/twitch\.tv\/[\w-]+\/clip\/([\w-]{3,100})/i);
  return m ? { kind: 'clip', id: m[1], time: '' } : null;
}

function youtubeThumbId(url) {
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{6,})/i);
  return m ? m[1] : null;
}

// everyone who verified the level (the API lists them under `verifications[].submitted_by`)
// ---- Creators: GET /levels/{level_id}/creators (one request per level, remembered for the session) ----
const creatorsCache = new CappedMap(600); // level_id -> Promise (in flight or done): a level is only ever asked once
const creatorsDone = new CappedMap(600);  // level_id -> the people, once known (for drawing without waiting)
function normalizeCreators(resp) {
  const arr = Array.isArray(resp) ? resp : (resp && (resp.creators || resp.data || resp.items || resp.results)) || [];
  return arr.map(x => (x && typeof x === 'object' && x.user && typeof x.user === 'object') ? x.user : x)
    .map(x => (typeof x === 'string' ? { name: x } : x))
    .filter(x => x && typeof x === 'object' && personName(x));
}
function fetchCreators(level) {
  const id = level.level_id;
  if (creatorsCache.has(id)) return creatorsCache.get(id);
  const p = window.aredl.getLevelCreators(id, modeOfLevel(level))
    .then(resp => { const list = normalizeCreators(resp); creatorsDone.set(id, list); return list; })
    .catch(() => { creatorsCache.delete(id); return null; }); // a failure can be retried later
  creatorsCache.set(id, p);
  return p;
}
const creatorLinkHtml = (c, opts) => (c.id != null ? personLinkHtml(c, opts) : escapeHtml(personName(c)));

function uniqueVerifiers(data) {
  const out = [];
  const seen = new Set();
  (Array.isArray(data && data.verifications) ? data.verifications : []).forEach(v => {
    const who = v && v.submitted_by;
    if (!who || typeof who !== 'object') return;
    const key = who.id || personName(who);
    if (key && !seen.has(key)) { seen.add(key); out.push(who); }
  });
  return out;
}
function personLinkHtml(p, { current = false } = {}) {
  const name = personName(p);
  if (!name) return '';
  if (!p.id) return escapeHtml(name);
  return `<a href="#" class="pub-link${current ? ' current' : ''}" data-lookup-publisher="${escapeHtml(String(p.id))}">${escapeHtml(name)}</a>`;
}

function personName(v) {
  if (!v) return null;
  if (typeof v === 'string') return v;
  if (typeof v === 'object') return v.global_name || v.username || v.name || null;
  return null;
}

function looksLikeLevelObj(o) {
  return o && typeof o === 'object' && ('level_id' in o || 'gddl_tier' in o || 'nlw_tier' in o);
}

// Recursively hunts for a name-shaped field anywhere in an object, skipping
// anything that looks like level data rather than player data - same idea as
// findYoutubeUrl above (a pattern search rather than a fixed field list),
// since the exact shape of records/history entries was never confirmed.
function findPersonNameDeep(obj, seen = new Set(), depth = 0) {
  if (!obj || typeof obj !== 'object' || seen.has(obj) || depth > 4) return null;
  seen.add(obj);
  if (!looksLikeLevelObj(obj)) {
    const direct = personName(obj);
    if (direct) return direct;
  }
  for (const v of Object.values(obj)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && !looksLikeLevelObj(v)) {
      const found = findPersonNameDeep(v, seen, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

// Same idea, hunting for a { name, level_id } pair - used when a history
// entry doesn't match the confirmed changelog shape.
function findLevelRefDeep(obj, seen = new Set(), depth = 0) {
  if (!obj || typeof obj !== 'object' || seen.has(obj) || depth > 4) return null;
  seen.add(obj);
  if (typeof obj.name === 'string' && obj.level_id != null) return { name: obj.name, level_id: obj.level_id };
  for (const v of Object.values(obj)) {
    if (v && typeof v === 'object') {
      const found = findLevelRefDeep(v, seen, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Video player
//
// The video is played by a window of its own (main.js, renderer/mini.html) ALL the time. A page only holds an empty "slot" where the video
// should appear, and the window is laid exactly over that slot while it is on screen ("docked": it can't be moved and has no controls of its
// own), so the video looks like part of the page; it follows the page when it scrolls. When a playing video's slot goes away (you changed tab,
// opened another level or submission, minimised the app) the same window pops out: it glides to the corner, goes on top of everything and can
// be moved and resized there. Nothing is handed over or reloaded, so there is no delay and the sound never cuts. (Or the video is hidden /
// paused / stopped instead, per Settings > Videos.)
//
// A native window can't sit under the page's own elements, so when something of the page is above the video (a menu, the command palette, a
// message...) the window steps aside and the slot shows the video's picture until it is out of the way again.
//
// At most one video has a player: a level's video gets YouTube's own (paused) player when nothing else is playing; while another video plays,
// the slot shows a play button instead, and pressing it takes the player over.
// ---------------------------------------------------------------------------
const docks = new Set();
let currentDock = null;                       // the dock that belongs to the page's current video slot
let dockLoopRunning = false;
let floatCtx = null;                          // set while the video is popped out into the corner: { vid, dock, auto, live }

function slotHtml(vid) {
  return `<div class=\"video-slot\" data-vid=\"${escapeHtml(vid)}\" style=\"--thumb:url(https://img.youtube.com/vi/${escapeHtml(vid)}/hqdefault.jpg)\">
    <span class=\"slot-away-msg\">Playing in the corner player</span>
    <span class=\"slot-error\"></span>
  </div>`;
}
// 'live' = the player is on it, 'away' = its video is popped out into the corner, 'idle' = no player (one is put on it as soon as it is on screen)
function setSlotState(slot, st) {
  if (!slot) return;
  slot.classList.toggle('away', st === 'away');
  slot.classList.toggle('idle', st === 'idle');
}

// Where a video is played: with “Move it to a corner player” it is a window of its own (so it can pop out); with any other choice it is an
// iframe inside the page itself, so menus, the command palette and messages are drawn above it like above any other element.
const dockHostKind = () => ((appSettings.videoOnLeave || 'popup') === 'popup' ? 'window' : 'page');
function applyPlayerState(d, st) { // YouTube's reports (from a player window, or from the iframe in the page)
  d.heardAt = Date.now(); // (the player is alive: it loaded)
  if (typeof st.time === 'number') { d.time = st.time; d.timeAt = Date.now(); }
  if (typeof st.error === 'number') { d.error = st.error; return; }
  if (typeof st.state === 'number') {
    const was = d.playing;
    d.stateKnown = true;
    d.playing = st.state === 1 || st.state === 3;
    if (d.playing && !was) onDockStartedPlaying(d);
    if (st.state === 0 && d.queueRun && window.fx && fx.queueEnded) fx.queueEnded(d); // ended: the video queue plays the next one
  }
}
window.aredl.onPlayerState((st) => {
  const d = [...docks].find(x => x.id === st.id && x.host === 'window');
  if (d) applyPlayerState(d, st);
});
document.addEventListener('fullscreenchange', () => { // a player in the page goes full screen (or comes back): no transform or clip of the page's layout is on it meanwhile
  for (const d of docks) {
    if (d.host !== 'page' || !d.el) continue;
    const fs = document.fullscreenElement === d.frame;
    d.el.classList.toggle('fs', fs);
    if (!fs) d.lastKey = ''; // placed again on the next frame
  }
});
window.addEventListener('message', (e) => { // ...from an iframe in the page
  for (const d of docks) if (d.host === 'page' && d.frame && e.source === d.frame.contentWindow) { d.pageMessage(e.data); return; }
});
// A video started playing: one at a time. A popped-out / hidden player disappears at once; one still on a page just pauses.
function onDockStartedPlaying(d) {
  [...docks].forEach(o => {
    if (o === d) return;
    if (o.mode === 'corner' || !o.slot || (o.mode === 'hidden' && o.isPlaying())) o.destroy();
    else if (o.isPlaying()) o.command('pauseVideo');
  });
}
window.aredl.onPlayerReturn((r) => { // "Back to the level" on the popped-out player: the video's page opens, and the player docks over its video there
  const d = [...docks].find(x => x.id === r.id && x.mode === 'corner');
  if (!d) return;
  d.auto = false; d.manual = false; d.wantBack = Date.now();
  if (d.onReturn) { try { d.onReturn(); } catch { /* the page could not be opened */ } }
});
window.aredl.onPlayerHide((r) => { const d = [...docks].find(x => x.id === r.id); if (d) d.keepPlaying(); }); // “Close the player, keep playing”
// the app's window was closed (the X): every video goes with it, and nothing starts again until the window is back
let appClosed = false;
window.aredl.onWindowClosed(() => { appClosed = true; [...docks].forEach(d => d.destroy(false, true)); });
window.aredl.onPlayerClosed((r) => { const d = [...docks].find(x => x.id === r.id); if (d) d.destroy(false, true); }); // the person closed the player
// the app is minimised or tucked into the tray while a video plays: the video carries on in the corner
window.aredl.onWindowAway(() => {
  if ((appSettings.videoOnLeave || 'popup') !== 'popup') return; // the corner player is only used when the setting “Move it to a corner player” is on
  const d = Pure.pickAwayDock([...docks]); // (a player closed with “keep playing” stays closed)
  if (d) d.toCorner(true);
});
// ...and when the app is back, a video that was on its level's page goes back to it (one that was in the corner stays there)
window.aredl.onWindowBack(() => {
  if (appClosed) { appClosed = false; requestAnimationFrame(redockIdleSlots); } // the window is back: each page's video gets a fresh, paused player
  const d = [...docks].find(x => x.mode === 'corner' && x.auto);
  if (d) d.auto = false; // (layout docks it again if its page is showing)
});

let dockSeq = 0;
// ---- A minimised player ("Close the player, keep playing") ----
// It glides into the status bar and turns into its chip, when the bar is on and nothing else is showing in it yet. Otherwise (the chip then just pops up) it shrinks
// into the Popout button when that button is on screen, or drops down below the app (half its size).
const MINIMISE_MS = 380; // (the same time in main.js)
function minimiseTarget(dock) {
  if (dock && statusOn() && statusChips.size === 0) {
    statusSet('video', videoChipSpec(dock), { pending: true }); // (in place but hidden, to measure where the video is to go; shown when it arrives, see afterMinimise)
    const c = statusChips.get('video');
    if (c) { const r = c.el.getBoundingClientRect(); if (r.width > 20 && r.height > 10) return { pill: { left: r.left, top: r.top, width: r.width, height: r.height } }; }
  }
  const btn = document.querySelector('[data-popout]');
  const scroller = document.getElementById('detailInner');
  if (btn && scroller && btn.offsetWidth > 0) {
    const r = btn.getBoundingClientRect(), sc = scroller.getBoundingClientRect();
    const title = scroller.querySelector('.detail-title');
    const top = Math.max(sc.top, title ? title.getBoundingClientRect().bottom : 0);
    const bottom = Math.min(sc.bottom, window.innerHeight), right = Math.min(sc.right, window.innerWidth);
    if (r.top >= top - 1 && r.bottom <= bottom + 1 && r.left >= sc.left - 1 && r.right <= right + 1) {
      return { button: { left: r.left, top: r.top, width: r.width, height: r.height } };
    }
  }
  return { down: true };
}
function afterMinimise(target, still = false) {
  updateVideoBar(); // (Popout is on from now: there is a video to bring back)
  if (target.pill) { // the chip takes over as the video arrives (at once with Reduce motion)
    setTimeout(() => {
      const c = statusChips.get('video');
      if (!c || !c.el.classList.contains('pending')) return;
      c.el.classList.remove('pending');
      if (!still) c.el.classList.add('morph-in');
    }, still ? 0 : MINIMISE_MS - 90);
  } else if (target.button) {
    setTimeout(() => {
      const b = document.querySelector('[data-popout]');
      if (!b) return;
      b.classList.remove('vbar-pulse'); void b.offsetWidth; b.classList.add('vbar-pulse');
      setTimeout(() => b.classList.remove('vbar-pulse'), 1000);
    }, still ? 0 : MINIMISE_MS - 60);
  } else {
    setTimeout(() => showToast(`Video minimised. It keeps playing (sound only). Use ${statusOn() ? 'the status bar below or ' : ''}Popout on a level’s page to bring it back.`, 7000), still ? 0 : 200);
  }
}

class VideoDock {
  constructor() {
    this.id = ++dockSeq;
    this.error = 0; // YouTube's reason for not being able to play the video (its error code), once it says
    this.vid = null; this.slot = null; this.origin = null; this.clipParents = [];
    this.title = ''; this.onReturn = null;
    this.playing = false; this.stateKnown = false; this.assumePlaying = false; this.paused = false;
    this.mode = 'hidden'; // 'docked' (over its page's slot), 'corner' (popped out) or 'hidden' (out of sight, maybe still playing)
    this.time = 0; this.timeAt = 0; this.leaveSince = 0; this.parked = false;
    this.auto = false; this.cornerSince = 0; this.wantBack = 0;
    this.lastKey = ''; this.cover = 'none'; this.coverVotes = 0; this.frameNo = 0; this.lastRect = null;
    this.host = dockHostKind(); // 'window' (a player window of its own) or 'page' (an iframe inside the page); fixed for the life of this player
    this.el = null; this.frame = null; this.pingTimer = 0; this.pageHostName = 'www.youtube.com'; this.triedNoCookie = false; this.pageArgs = null;
    docks.add(this);
    if (!dockLoopRunning) { dockLoopRunning = true; requestAnimationFrame(dockLoop); }
  }

  // where the video is now, from the last report YouTube sent
  liveTime() { return (this.time || 0) + (this.isPlaying() && this.timeAt ? (Date.now() - this.timeAt) / 1000 : 0); }
  // Counts as "playing" once YouTube says so (until it has said anything: only if we asked for autoplay).
  isPlaying() { return this.stateKnown ? this.playing : this.assumePlaying; }
  command(func, args) {
    if (this.host === 'page') this.pagePost({ event: 'command', func, args: args === undefined ? '' : args });
    else window.aredl.playerCmd(this.id, func, args);
  }

  // ---- a player inside the page (any setting but “Move it to a corner player”) ----
  pageLoad(vid, autoplay, time) {
    this.pageDestroy();
    const el = document.getElementById('dockTemplate').content.firstElementChild.cloneNode(true);
    el.classList.add('page');
    this.el = el; this.frame = el.querySelector('iframe');
    this.pageHostName = 'www.youtube.com'; this.triedNoCookie = false; this.pageArgs = { autoplay: !!autoplay, time: Number(time) || 0 };
    this.frame.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    this.frame.addEventListener('load', () => { if (!el.querySelector('iframe').getAttribute('src')) return; el.classList.add('ready'); /* (an empty frame "loads" too) */ this.pagePost({ event: 'listening', id: 1, channel: 'widget' }); clearInterval(this.pingTimer); this.pingTimer = setInterval(() => this.pagePost({ event: 'listening', id: 1, channel: 'widget' }), 3000); });
    document.body.appendChild(el);
    setTimeout(() => el.classList.add('ready'), 4000); // (shown anyway if the page never reports being loaded)
    this.pageSrc();
  }
  pageSrc() {
    const a = this.pageArgs, start = a.time > 1 ? `&start=${Math.floor(a.time)}` : '';
    this.frame.src = `https://${this.pageHostName}/embed/${encodeURIComponent(this.vid)}?origin=${encodeURIComponent(location.origin)}${a.autoplay ? '&autoplay=1' : ''}${start}&enablejsapi=1`;
  }
  pagePost(obj) { try { this.frame.contentWindow.postMessage(JSON.stringify(obj), '*'); } catch { /* not ready */ } }
  pageMessage(data) { // what YouTube's player says: where it is, whether it plays, why it can't
    let d = data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return; } }
    if (!d) return;
    this.heardAt = Date.now(); // only a message from YouTube shows that the player really started
    let state = null, time = null;
    if (d.event === 'infoDelivery' && d.info) {
      if (typeof d.info.currentTime === 'number') time = d.info.currentTime;
      if (typeof d.info.playerState === 'number' && d.info.playerState !== -1) state = d.info.playerState;
    } else if (d.event === 'onStateChange' && typeof d.info === 'number' && d.info !== -1) state = d.info;
    if (d.event === 'onError' && typeof d.info === 'number') {
      if ((d.info === 152 || d.info === 153) && !this.triedNoCookie) { this.triedNoCookie = true; this.pageHostName = 'www.youtube-nocookie.com'; this.pageSrc(); return; } // once more through YouTube’s other embed address
      applyPlayerState(this, { error: d.info });
      return;
    }
    if (state != null || time != null) applyPlayerState(this, { state, time });
  }
  pageDestroy() { clearInterval(this.pingTimer); this.pingTimer = 0; if (this.el) this.el.remove(); this.el = null; this.frame = null; }
  // over its page's video: the iframe is laid over the slot (a fixed element below the menus, so they cover it), cut where the slot is scrolled out of view
  pagePlace(t) {
    const el = this.el;
    if (!el) return;
    const c = t.clip;
    const key = [t.left, t.top, t.width, t.height, c.top, c.right, c.bottom, c.left].join(',');
    if (key !== this.lastKey) {
      this.lastKey = key;
      el.style.width = t.width + 'px'; el.style.height = t.height + 'px';
      el.style.transform = `translate3d(${t.left}px, ${t.top}px, 0)`;
      el.style.clipPath = (c.top || c.right || c.bottom || c.left) ? `inset(${c.top}px ${c.right}px ${c.bottom}px ${c.left}px)` : 'none';
    }
    if (el.classList.contains('off')) el.classList.remove('off');
  }

  // A video that has said nothing a few seconds after it was asked for did not load (a slow or dropped connection, a page that never started).
  // It is asked for again, twice at most, instead of staying blank until the level is left and opened again.
  watchLoad(vid, autoplay, time, tries = 0) {
    clearTimeout(this.watchTimer);
    const since = Date.now();
    this.watchTimer = setTimeout(() => {
      if (!docks.has(this) || this.vid !== vid || this.error || (this.heardAt || 0) >= since) return;
      if (tries >= 2) return;
      this.watchLoad(vid, autoplay, this.liveTime() || time, tries + 1);
      if (this.host === 'page') { this.pageLoad(vid, autoplay, this.liveTime() || time); if (tries === 1) { this.pageHostName = 'www.youtube-nocookie.com'; this.triedNoCookie = true; this.pageSrc(); } this.lastKey = ''; } // (the second try goes through YouTube’s other embed address)
      else window.aredl.playerLoad({
        id: this.id, vid, rebuild: true, time: this.liveTime() || time, autoplay: !!autoplay, title: this.title,
        rootCss: document.documentElement.style.cssText, bodyCss: document.body.style.cssText, bodyClass: [...document.body.classList].filter(c => c !== 'nav-editing').join(' '),
      }).catch(() => {});
    }, tries ? 8000 : 7000);
  }
  load(vid, autoplay, time = 0) {
    this.vid = vid; this.error = 0;
    this.playing = false; this.stateKnown = false; this.assumePlaying = !!autoplay; this.paused = false;
    this.time = time; this.timeAt = Date.now(); this.lastKey = '';
    this.watchLoad(vid, autoplay, time);
    if (this.host === 'page') { this.pageLoad(vid, autoplay, time); return; }
    window.aredl.playerLoad({
      id: this.id, vid, time, autoplay: !!autoplay, title: this.title,
      rootCss: document.documentElement.style.cssText, bodyCss: document.body.style.cssText, bodyClass: [...document.body.classList].filter(c => c !== 'nav-editing').join(' '),
    }).catch(() => {});
  }
  attach(slot, ctx) {
    this.slot = slot;
    this.origin = slot;
    slot._ctx = ctx;
    this.title = ctx.title || '';
    this.onReturn = ctx.onReturn || null;
    this.clipParents = [];
    for (let p = slot.parentElement; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') this.clipParents.push(p);
    }
    this.parked = false; this.lastKey = '';
    setSlotState(slot, this.mode === 'corner' ? 'away' : 'live');
  }
  // The page moved on to another video. This video keeps its slot (so it comes back to it if you return to that page) and, if it is
  // playing, pops out into the corner at once.
  park() { this.parked = true; this.leaveSince = Date.now() - 1000; }
  destroy(replacing = false, fromWindow = false) {
    clearTimeout(this.watchTimer);
    if (!docks.has(this)) return;
    docks.delete(this);
    if (floatCtx && floatCtx.dock === this) floatCtx = null;
    if (currentDock === this) currentDock = null;
    if (this.host === 'page') this.pageDestroy();
    else if (!replacing && !fromWindow) window.aredl.playerClose(this.id);
    // the slot that showed this video gets a player again as soon as it is on screen
    let any = false;
    [this.origin, this.slot].forEach(sl => { if (sl && sl.isConnected) { setSlotState(sl, 'idle'); any = true; } });
    if (any) requestAnimationFrame(redockIdleSlots);
  }

  // YouTube says the video can't be played here (the uploader switched embedding off, it is private, ...): the window steps aside and the
  // slot says why, with a link to watch it on YouTube
  showError() {
    this.hide();
    const slot = this.slot;
    if (!slot || !slot.isConnected || slot.classList.contains('err')) return;
    const why = this.error === 100 ? 'This video was removed or is private.'
      : (this.error === 101 || this.error === 150) ? 'The uploader doesn’t allow this video to be played outside YouTube.'
      : (this.error === 152 || this.error === 153) ? 'YouTube wouldn’t play this video here (player configuration error).'
      : 'This video couldn’t be played here.';
    const box = slot.querySelector('.slot-error');
    if (!box) return;
    box.textContent = '';
    const msg = document.createElement('span'), a = document.createElement('a');
    msg.textContent = `${why} (YouTube error ${this.error})`;
    a.href = `https://www.youtube.com/watch?v=${encodeURIComponent(this.vid)}`; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Watch on YouTube ↗';
    box.append(msg, a);
    const name = (slot._ctx && slot._ctx.title) || this.title || '';
    if (name) { // look for another video of the level
      const find = document.createElement('button');
      find.type = 'button'; find.className = 'btn btn-ghost slot-find'; find.textContent = 'Find video';
      find.addEventListener('click', () => findVideoFor(name, find, (slot._ctx && slot._ctx.onReturn) || null, { slot }));
      box.append(find);
    }
    slot.classList.add('err');
  }

  // The Popout button: the video goes to the corner player now, and stays there until it is sent back (it doesn't dock itself when its page is on screen)
  popOut() {
    if (this.host !== 'window' || !this.vid || !docks.has(this)) return;
    this.userHidden = false;
    if (this.mode === 'corner') return;
    this.mode = 'corner'; this.auto = false; this.manual = !this.standalone; this.cornerSince = Date.now(); this.wantBack = 0; this.lastKey = '';
    floatCtx = { vid: this.vid, dock: this, auto: false, live: true };
    if (this.slot) setSlotState(this.slot, 'away');
    [...docks].forEach(o => { if (o !== this && o.mode === 'corner') o.destroy(); }); // one popped-out player at a time
    window.aredl.playerCorner({ id: this.id, instant: false, force: true });
  }
  // "Close the player, keep playing": the window goes out of sight and the video carries on (sound only). It stays so until Popout brings it back
  // or, for a level's video, until that level's page is on screen again.
  keepPlaying() {
    if (this.host !== 'window' || !docks.has(this)) return;
    this.userHidden = true; this.auto = false; this.manual = false; this.wantBack = 0;
    if (floatCtx && floatCtx.dock === this) floatCtx = null;
    this.mode = 'corner'; // (so hide() below isn't skipped)
    // It animates away only when it is going to stay away (a video of its own page's slot on screen would dock straight back): into the Popout button when
    // that is on screen, otherwise down below the app. main.js runs the move; the page adds the pulse on the button or the notice.
    const stays = this.standalone || !this.measure(0.04);
    const target = stays && !document.hidden ? minimiseTarget(this) : null;
    const still = document.body.classList.contains('no-motion'); // Reduce motion: no glide, the player just goes
    this.hide(target && !still ? { minimise: target } : undefined);
    if (target) afterMinimise(target, still);
  }
  // popped out: the player window glides to the corner and goes on top of everything
  toCorner(auto = false) {
    if ((appSettings.videoOnLeave || 'popup') !== 'popup') return; // only with the setting “Move it to a corner player”
    if (this.host !== 'window' || this.mode === 'corner' || !this.vid || !docks.has(this)) return;
    this.mode = 'corner'; this.auto = !!auto; this.cornerSince = Date.now(); this.wantBack = 0; this.lastKey = '';
    floatCtx = { vid: this.vid, dock: this, auto: !!auto, live: true };
    if (this.slot) setSlotState(this.slot, 'away');
    [...docks].forEach(o => { if (o !== this && o.mode === 'corner') o.destroy(); }); // one popped-out player at a time
    window.aredl.playerCorner({ id: this.id, instant: !!auto });
  }
  // back over its page's video (the player window glides there from the corner)
  dockBack() {
    if (this.mode !== 'corner') return;
    this.mode = 'hidden'; this.auto = false; this.wantBack = 0; this.lastKey = '';
    if (floatCtx && floatCtx.dock === this) floatCtx = null;
    if (this.slot) setSlotState(this.slot, 'live');
    this.layout();
  }
  hide(opts) {
    if (this.mode === 'hidden') return;
    this.mode = 'hidden'; this.lastKey = '';
    if (this.slot) setSlotState(this.slot, 'live');
    if (this.host === 'page') { if (this.el) this.el.classList.add('off'); this.lastKey = ''; return; }
    window.aredl.playerPlace({ id: this.id, mode: 'hidden', minimise: opts && opts.minimise ? opts.minimise : undefined });
  }

  // where the video goes over its page's slot (with how much of it is out of view), or null when too little of the slot is showing
  // dx / dy move the video from where it is now to where it is expected to be when the window gets there (see predict()). The parts that clip it
  // (the scrolling area, the sticky title) stay where they are, so the crop is worked out for that same moment as the position.
  measure(minVis, dx = 0, dy = 0) {
    const slot = this.slot;
    if (!(slot && slot.isConnected)) return null;
    const tab = slot.closest('.tab');
    const r0 = slot.getBoundingClientRect();
    if (!((!tab || tab.classList.contains('active')) && r0.width > 40 && r0.height > 20)) return null;
    const r = dx || dy ? { left: r0.left + dx, top: r0.top + dy, right: r0.right + dx, bottom: r0.bottom + dy, width: r0.width, height: r0.height } : r0;
    let top = r.top, left = r.left, right = r.right, bottom = r.bottom;
    for (const p of this.clipParents) {
      const pr = p.getBoundingClientRect();
      top = Math.max(top, pr.top); left = Math.max(left, pr.left);
      right = Math.min(right, pr.right); bottom = Math.min(bottom, pr.bottom);
    }
    const title = slot.closest('.detail-scroll') && slot.closest('.detail-scroll').querySelector('.detail-title');
    if (title) top = Math.max(top, title.getBoundingClientRect().bottom); // the sticky title covers the top
    const vis = (Math.max(0, bottom - top) * Math.max(0, right - left)) / (r.width * r.height);
    if (vis < minVis) return null;
    return { left: r.left, top: r.top, width: r.width, height: r.height, clip: { top: Math.max(0, top - r.top), right: Math.max(0, r.right - right), bottom: Math.max(0, r.bottom - bottom), left: Math.max(0, left - r.left) } };
  }
  // The player is a window of its own: where the page is measured, the window is moved a moment later (the message, the system moving it), so while the page
  // scrolls the video trailed behind it. So the position sent is where the video is going to be, from how fast it is moving now: about two frames ahead.
  // Standing still (or changing direction) sends the plain position at once, so nothing overshoots.
  predict(raw) {
    const now = performance.now(), last = this.lastMeas;
    this.lastMeas = { left: raw.left, top: raw.top, t: now };
    if (!last) return raw;
    const dt = Math.max(8, now - last.t);
    if (dt > 100) return raw;
    const mx = raw.left - last.left, my = raw.top - last.top;
    if (Math.abs(mx) < 0.5 && Math.abs(my) < 0.5) return raw;
    const LEAD_MS = 34, MAX = 90;
    const dx = Math.max(-MAX, Math.min(MAX, mx / dt * LEAD_MS)), dy = Math.max(-MAX, Math.min(MAX, my / dt * LEAD_MS));
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return raw;
    return this.measure(0.04, Math.round(dx), Math.round(dy)) || raw;
  }
  // Is something of the page above the video? (A native window can't be under it, so the window steps aside while that is so; for the pack
  // window it only dims, so a video that plays behind it carries on where it is.)
  updateCover(t) {
    const c = t.clip, vx = t.left + c.left, vy = t.top + c.top, vw = t.width - c.left - c.right, vh = t.height - c.top - c.bottom;
    let state = 'none';
    outer: for (const fy of [0.1, 0.5, 0.9]) {
      for (const fx of [0.06, 0.28, 0.5, 0.72, 0.94]) {
        const el = document.elementFromPoint(vx + vw * fx, vy + vh * fy);
        if (!el || this.slot.contains(el)) continue;
        if (el.closest('.keeps-video')) state = 'dim';
        else { state = 'covered'; break outer; }
      }
    }
    if (state === this.cover) this.coverVotes = 0;
    else if (++this.coverVotes >= 2 || this.mode !== 'docked') { this.cover = state; this.coverVotes = 0; }
  }

  layout() {
    if (!this.vid || !docks.has(this)) return;
    if (this.standalone) return; // opened from a record or found for a level: it stays where it is until it is closed
    if (window.viewFx?.resizing && this.mode === 'docked' && this.host !== 'page') { this.hide(); return; } // a separate video window trails a resize
    if (window.viewFx?.holding) { // the Demon List is still sliding in
      if (this.mode !== 'corner') { this.hide(); return; }
      if (!this.manual && !this.auto) return;
    }
    if (this.userHidden && this.mode !== 'docked') { // closed with “keep playing”: it stays out of sight until its page is showing again
      if (this.measure(0.04)) this.userHidden = false;
      else { if (this.mode !== 'hidden') this.hide(); return; }
    }
    this.frameNo++;
    if (this.error && this.mode !== 'corner') { this.showError(); return; }
    if (this.host === 'page' && this.frame && document.fullscreenElement === this.frame) return; // full screen: the browser lays the player out, nothing moves it
    if (this.host !== dockHostKind()) return; // (the setting just changed: dockLoop swaps this player for one of the other kind)
    const leave = appSettings.videoOnLeave || 'popup'; // popup | background | pause | stop
    const slot = this.slot;
    const slotInDom = !!(slot && slot.isConnected);
    const tab = slotInDom ? slot.closest('.tab') : null;
    const pageActive = slotInDom && (!tab || tab.classList.contains('active'));
    if (this.mode === 'corner') { this.layoutCorner(leave); return; }

    let target = this.measure(0.04);
    if (target) { // on its page
      this.leaveSince = 0; this.paused = false; this.parked = false;
      if (this.host === 'page') { this.mode = 'docked'; setSlotState(slot, 'live'); this.pagePlace(target); return; }
      const onScreen = target; // (what is above the video is checked where it is now, not where it is going)
      target = this.predict(target); // (the window lags the page a little: it is sent where the video is about to be)
      // While the page scrolls the video is moving; checking what is above it (several hit-tests) every other frame would slow the position
      // updates down, so it is checked less often then (and as before when the video stands still). The video stays visible and follows the page.
      const lr = this.lastRect, moving = !!lr && (Math.abs(lr.left - target.left) > 0.5 || Math.abs(lr.top - target.top) > 0.5);
      if (this.mode !== 'docked' || this.frameNo % (moving ? 6 : 2) === 0) this.updateCover(onScreen);
      this.mode = 'docked';
      setSlotState(slot, 'live');
      const c = target.clip;
      const key = [target.left, target.top, target.width, target.height, c.top, c.right, c.bottom, c.left].map(Math.round).join(',') + this.cover;
      if (key !== this.lastKey) {
        this.lastKey = key;
        this.lastRect = { left: target.left, top: target.top, width: target.width, height: target.height };
        window.aredl.playerPlace({ id: this.id, mode: 'docked', rect: target, covered: this.cover === 'covered', dim: this.cover === 'dim' });
      }
      return;
    }

    // not showing: 'tab' = its page is gone (another tab, another level); 'scroll' = still on its page, scrolled out of view
    const reason = pageActive ? 'scroll' : 'tab';
    const tabHidden = slotInDom && !pageActive; // switched tab: the slot is still there but hidden - no reason to wait
    // (a slot that vanished from the page can just be a quick re-render, so that case still gets the short wait below)
    if (!this.isPlaying()) { // nothing to carry on with
      if (!slotInDom) { this.destroy(); return; }
      this.hide();
      return;
    }
    if (leave === 'popup') {
      if (reason === 'scroll' && !this.parked) { this.hide(); return; } // scrolled away on its own page: it stays there, hidden but playing
      if (!this.leaveSince) this.leaveSince = Date.now();
      if (tabHidden || this.parked || Date.now() - this.leaveSince > 120) this.toCorner(false); // ignore a quick re-render of the page
      return;
    }
    // sound only / pause / stop: there is no corner player, so it is hidden in the very frame it leaves its page
    if (reason === 'tab') { // leaving the page (switching tab / level) is what pause and stop are for - scrolling is not
      if (leave === 'stop') { this.destroy(); return; }
      if (leave === 'pause' && !this.paused) { this.command('pauseVideo'); this.paused = true; }
    }
    this.hide();
  }
  // a popped-out video comes back over its page when that is on screen again, or when the setting no longer asks for a corner player
  layoutCorner(leave) {
    if (leave !== 'popup') {
      if (this.measure(0.04)) this.dockBack();
      else if (leave === 'stop') this.destroy();
      else { if (leave === 'pause' && !this.paused) { this.command('pauseVideo'); this.paused = true; } this.hide(); }
      return;
    }
    if (this.auto) return; // one sent away because the app was minimised comes back with the app
    if (this.manual && !this.wantBack) return; // popped out with the Popout button: it stays until “Back to the level”
    if (this.wantBack) {
      if (this.measure(0.04)) this.dockBack();
      else if (Date.now() - this.wantBack > 4000) this.wantBack = 0;
      return;
    }
    if (Date.now() - this.cornerSince > 500 && this.measure(0.5)) this.dockBack();
  }
}

// The setting changed between “Move it to a corner player” and the others: every player is replaced by one of the right kind, which carries on from
// the same moment (a video that was popped out and has no page to return to is closed).
let lastHostKind = null;
function retargetDocks() {
  const want = dockHostKind();
  [...docks].forEach(d => {
    if (d.host === want || d.standalone) return; // (a player opened from a record is always a window of its own)
    const slot = d.slot && d.slot.isConnected ? d.slot : (d.origin && d.origin.isConnected ? d.origin : null);
    const ctx = slot && slot._ctx, vid = d.vid, playing = d.isPlaying(), time = d.liveTime();
    d.destroy();
    if (slot && ctx && vid) dockPlay({ vid, slot, title: ctx.title, onReturn: ctx.onReturn, autoplay: playing, time });
  });
}
function dockLoop() {
  if (!docks.size) { dockLoopRunning = false; return; }
  const kind = dockHostKind();
  if (lastHostKind === null) lastHostKind = kind; else if (kind !== lastHostKind) { lastHostKind = kind; retargetDocks(); }
  [...docks].forEach(d => d.layout());
  requestAnimationFrame(dockLoop);
}

// Show `vid` in `slot`: a video that already has a player moves to this slot; otherwise it gets one (YouTube's own, paused unless asked to play).
function dockPlay({ vid, slot, title = '', onReturn = null, autoplay = false, time = 0 }) {
  const ctx = { title, onReturn };
  let d = [...docks].find(x => x.vid === vid && !x.standalone);
  if (d) {
    d.attach(slot, ctx); // that video already has a player (maybe popped out): bring it to this slot
    if (autoplay && !d.isPlaying()) { d.assumePlaying = true; d.command('playVideo'); }
  } else {
    d = new VideoDock();
    d.title = title; d.onReturn = onReturn;
    d.load(vid, autoplay, time);
    d.attach(slot, ctx);
  }
  // the page's previous player: kept only while it's playing (or popped out); an idle one is closed
  const prev = currentDock;
  if (prev && prev !== d) {
    if (prev.isPlaying() || prev.mode === 'corner') prev.park(); else prev.destroy();
  }
  currentDock = d;
  return d;
}

// Play a record's video in the corner player, with no page behind it (`vid` for YouTube, `medal` = { id, hash } for a Medal clip, `twitch` = { kind, id, time }). It is a window of its
// own whatever the “when a video isn't on screen” setting is: the person asked for it. One such player at a time; it stays until it is closed.
function miniPlay({ vid = null, medal = null, twitch = null, title = '', time = 0, returnTo = null, found = false }) {
  [...docks].forEach(d => { if (d.standalone || d.mode === 'corner') d.destroy(); });
  [...docks].forEach(d => { if (d.isPlaying()) { d.command('pauseVideo'); d.paused = true; } }); // (a video on a level's page doesn't keep playing beside it)
  const d = new VideoDock();
  d.host = 'window'; d.standalone = true; d.title = title; d.found = found; d.onReturn = returnTo; // (the return target: the page it was started from; the video is not docked there)
  d.vid = medal ? 'medal:' + medal.id : twitch ? 'twitch:' + twitch.id : vid;
  d.mode = 'corner'; d.auto = false; d.cornerSince = Date.now();
  window.aredl.playerLoad({
    id: d.id, kind: medal ? 'medal' : twitch ? 'twitch' : 'youtube', vid: (medal || twitch) ? undefined : vid, mid: medal ? medal.id : undefined, mhash: medal ? medal.hash : undefined,
    tkind: twitch ? twitch.kind : undefined, tid: twitch ? twitch.id : undefined, ttime: twitch ? twitch.time : undefined,
    standalone: true, canReturn: !!returnTo, time: Math.max(0, Number(time) || 0), autoplay: true, title,
    rootCss: document.documentElement.style.cssText, bodyCss: document.body.style.cssText, bodyClass: [...document.body.classList].filter(c => c !== 'nav-editing').join(' '),
  }).catch(() => {}).then(() => window.aredl.playerCorner({ id: d.id, instant: true, force: true }));
  return d;
}

// Another video in the same corner player (the video queue's next one), without closing and opening the window.
function miniReload(d, { vid, title = '' }) {
  d.vid = vid; d.title = title; d.error = 0; d.playing = false; d.stateKnown = false; d.assumePlaying = true; d.paused = false; d.time = 0; d.timeAt = Date.now();
  window.aredl.playerLoad({
    id: d.id, vid, time: 0, autoplay: true, title, standalone: true, canReturn: false,
    rootCss: document.documentElement.style.cssText, bodyCss: document.body.style.cssText, bodyClass: [...document.body.classList].filter(c => c !== 'nav-editing').join(' '),
  }).catch(() => {});
}

// Back on a tab whose video slot lost its player (it was idle and got closed, or another video took over):
// give it a fresh, paused YouTube player again instead of leaving a bare thumbnail.
function redockIdleSlots() {
  if (appClosed) return;
  document.querySelectorAll('.tab.active .video-slot.idle').forEach(slot => {
    const ctx = slot._ctx;
    if (!ctx) return;
    const inClosedCard = slot.closest('.submission-card') && !slot.closest('.submission-card.open');
    if (inClosedCard) return;
    dockPlay({ vid: slot.dataset.vid, slot, title: ctx.title, onReturn: ctx.onReturn });
  });
}

// Show a level's video (or a link if it can't be embedded) in the page's video zone.
function playVideo(url, ctx = {}) {
  const zone = document.getElementById('panelVideoZone');
  if (!zone) return;
  const vid = url ? youtubeThumbId(url) : null;
  // a level with no (embeddable) video leaves whatever is playing alone - it carries on in the corner
  if (!url) { morphPanel(() => { zone.innerHTML = ''; }); if (currentDock) { currentDock.park(); currentDock = null; } return; }
  if (!vid) {
    morphPanel(() => { zone.innerHTML = `<a class="video-fallback" href="${escapeHtml(url)}" target="_blank" rel="noopener">▶ Watch on YouTube ↗</a>`; });
    if (currentDock) { currentDock.park(); currentDock = null; }
    return;
  }
  zone.innerHTML = slotHtml(vid);
  dockPlay({ vid, slot: zone.firstElementChild, title: ctx.title || '', onReturn: ctx.onReturn || null });
}

function renderLevelDetail(data) {
  const video = findYoutubeUrl(data);
  const vid = video ? youtubeThumbId(video) : null;
  if (vid) levelVidCache.set(String(data.level_id), vid);
  setPageBackground(picKey(data.level_id, vid));

  // The verification video is the one thing allowed to render inside the
  // app rather than opening externally, per the user - everything else
  // still opens in the system browser via main.js's setWindowOpenHandler.
  const listed = state.levels.find(l => String(l.level_id) === String(data.level_id));
  state.detailLoaded = listed ? listed.id : null;
  playVideo(video, { title: (listed && listed.name) || data.name || '', onReturn: () => jumpToLevel(data.level_id) });
  if (typeof showLevelPacks === 'function') showLevelPacks(data.level_id, (listed && modeOfLevel(listed)) || tabModes.list);

  renderPanelCredits(data);
  if (!creatorsDone.has(data.level_id)) { // ask for the creators once; the row appears (under Verifier) when they arrive
    fetchCreators(listed || { level_id: data.level_id }).then(() => {
      const zone = document.getElementById('panelCreditsZone');
      if (zone && String(zone.dataset.levelId) === String(data.level_id)) renderPanelCredits(data);
    });
  }

  return `${rawDetails(`Full API response for this level`, data)}`;
}

// The rows of the credits (Publisher, Verifier(s), Creator(s)): [label, html]. Each row is keyed by what it is, whether the label is singular or plural.
function creditsHtml(rows) {
  if (!rows.length) return '';
  return `<div class="credits-list">${rows.map(([k, v]) => {
    const kind = String(k).toLowerCase().replace(/s$/, '');
    return `<div class="credit-row" data-fx="move" data-fx-key="credit:${kind}"><span class="credit-label" data-fx="text" data-fx-key="credit:${kind}:label">${escapeHtml(k)}</span><span class="credit-value" data-fx="text" data-fx-key="credit:${kind}:value">${v}</span></div>`;
  }).join('')}</div>`;
}
// A zone that is empty while its content loads keeps the height the last one had, so what is below it does not move twice. The next write into it lets go.
function holdZone(zone, px) {
  if (!zone || !(px > 0)) return;
  zone.style.minHeight = `${Math.round(px)}px`;
  clearTimeout(zone._holdTimer);
  zone._holdTimer = setTimeout(() => { if (zone.isConnected && zone.style.minHeight) morphPanel(() => { zone.style.minHeight = ''; }, { ghosts: false }); }, 4000);
}
const releaseZone = (zone) => { if (zone && zone.style.minHeight) { clearTimeout(zone._holdTimer); zone.style.minHeight = ''; } };

// Publisher, Verifier(s), then Creator(s) - names are links to that player's profile.
function renderPanelCredits(data) {
  const creditsZone = document.getElementById('panelCreditsZone');
  if (!creditsZone) return;
  creditsZone.dataset.levelId = data.level_id;
  const publisher = personName(data.publisher);
  const verifier = personName(data.verifier);
  const rows = [];
  const publisherObj = data.publisher && typeof data.publisher === 'object' ? data.publisher : null;
  const verifiers = uniqueVerifiers(data);
  // names are text with a dotted underline (click = open that player's profile)
  if (publisher) rows.push(['Publisher', publisherObj && publisherObj.id != null ? personLinkHtml(publisherObj) : escapeHtml(publisher)]);
  if (verifiers.length) rows.push([verifiers.length > 1 ? 'Verifiers' : 'Verifier', verifiers.map(v => personLinkHtml(v)).join(', ')]);
  else if (verifier) rows.push(['Verifier', escapeHtml(verifier)]);
  const creators = creatorsDone.get(data.level_id) || [];
  const named = Array.isArray(data.creators) ? data.creators.map(personName).filter(Boolean) : []; // names the level record itself carries
  if (creators.length) rows.push([creators.length > 1 ? 'Creators' : 'Creator', creators.map(c => creatorLinkHtml(c)).join(', ')]);
  else if (named.length) rows.push([named.length > 1 ? 'Creators' : 'Creator', escapeHtml(named.join(', '))]);
  morphPanel(() => { releaseZone(creditsZone); creditsZone.innerHTML = creditsHtml(rows); });
}

async function loadLevelDetail(level) {
  const cached = detailCache.get(level.level_id);
  if (cached) {
    rememberPublisher(cached);
    insertLevelDetails(renderLevelDetail(cached));
    return;
  }

  const videoZone = document.getElementById('panelVideoZone');
  if (videoZone) videoZone.innerHTML = videoSkeletonHtml();
  try {
    const data = await fetchLevelDetailData(level);
    rememberPublisher(data);
    if (state.selectedId === level.id && state.multi.size < 2) {
      insertLevelDetails(renderLevelDetail(data));
    }
  } catch (err) {
    if (state.selectedId === level.id && state.multi.size < 2) {
      const zone = document.getElementById('panelVideoZone');
      if (zone) zone.innerHTML = `<div class="dim">Couldn't load full details (${escapeHtml(errMsg(err))}).</div>`;
    }
  }
}

let searchDebounce = null;
// the "i" popup
function setSearchHelp(open) {
  const m = $('#searchHelp');
  if (open) { m.hidden = false; requestAnimationFrame(() => m.classList.add('open')); }
  else { m.classList.remove('open'); setTimeout(() => { if (!m.classList.contains('open')) m.hidden = true; }, 180); }
}
$('#searchInfoBtn').addEventListener('click', () => setSearchHelp(true));
$('#searchHelpClose').addEventListener('click', () => setSearchHelp(false));
$('#searchHelp').addEventListener('mousedown', (e) => { if (e.target === $('#searchHelp')) setSearchHelp(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#searchHelp').hidden) setSearchHelp(false); });

function updateSearchClearBtn() { $('#searchClearBtn').hidden = !$('#search').value; }
function clearSearch() {
  $('#search').value = '';
  clearTimeout(searchDebounce);
  updateSearchClearBtn();
  applyFilters();
  $('#search').focus();
}
$('#search').addEventListener('input', () => {
  updateSearchClearBtn();
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(applyFilters, 160);
});
$('#search').addEventListener('keydown', (e) => {
  if (e.key === 'Delete' && $('#search').value) {
    e.preventDefault();
    clearSearch();
  }
});
$('#searchClearBtn').addEventListener('click', clearSearch);
$('#statusFilter').addEventListener('change', applyFilters);
$('#sortBy').addEventListener('change', applyFilters);
$('#completedOnly').addEventListener('change', applyFilters);
// Reloads the list and whatever is selected. (The Refresh button opens a popup with this as one of its two choices; see features.js.)
// The level (or levels) that are selected now: the Demon List's selection or the level range.
function selectedLevelsNow() {
  const list = state.multi.size >= 2 ? [...state.multi].map(id => state.levels.find(l => String(l.id) === String(id))) : [state.levels.find(l => String(l.id) === String(state.selectedId))];
  return list.filter(Boolean);
}
// Forgets what is kept about these levels (saved on this computer by the main process, and in memory here), so the next look asks again.
async function forgetLevelsData(levels) {
  const ids = [];
  for (const l of levels) {
    ids.push(l.level_id, l.id);
    detailCache.delete(l.level_id); creatorsCache.delete(l.level_id); creatorsDone.delete(l.level_id); historyCache.delete(historyKey(l));
    multiRecordsCache.delete(l.level_id); multiHistoryCache.delete(l.level_id);
    gdInfoCache.delete(l.level_id); gdInfoCache.delete(String(l.level_id)); gdInfoCache.delete(Number(l.level_id));
  }
  try { await window.aredl.levelCacheForget(ids.filter(x => x != null).map(String)); } catch { /* it is only saved data */ }
}
// Reload (in the Refresh window): the selected level(s) ask for all their data again and are shown again.
async function reloadLevelsData(levels) {
  await forgetLevelsData(levels);
  if (state.multi.size >= 2) { renderMultiSelection(); refreshGdZones(); return; }
  if (levels[0]) selectLevel(levels[0], { force: true });
}
async function refreshLevelData() {
  gdInfoCache.clear(); try { window.aredl.forgetGdLevels(); } catch { /* the main process keeps its answers a little longer */ }
  await forgetLevelsData(selectedLevelsNow()); // what is saved about the selected level is asked for again too
  const selectedId = state.selectedId;
  const wasMulti = state.multi.size >= 2;
  await loadLevels();
  if (wasMulti) { renderMultiSelection(); refreshGdZones(); return; }
  if (selectedId != null) {
    const level = state.levels.find(l => String(l.id) === String(selectedId));
    if (level) selectLevel(level, { force: true });
  }
}

// ---------------------------------------------------------------------------
// Records side panel (confirmed: GET /aredl/levels/{level_id}/records)
// ---------------------------------------------------------------------------
let recordsData = [];
let recordsFiltered = [];
let recordsPage = 1;
const RECORDS_PER_PAGE = 50;

function toAlpha2(code) {
  if (!code) return null;
  const s = String(code).trim();
  if (/^\d+$/.test(s)) return ISO_NUMERIC_TO_ALPHA2[String(Number(s))] || null;
  if (s.length === 3) return ISO_ALPHA3_TO_ALPHA2[s.toUpperCase()] || null;
  if (s.length === 2) return s.toUpperCase();
  return null;
}
// Windows' emoji font doesn't compose the regional-indicator pairs into an
// actual flag glyph - it just shows the two letters - so this renders a real
// flag image instead, which works regardless of OS/font support.
function countryFlagHtml(code, size = 16) {
  if (code === 0 || code === '0') return `<span class="flag-unknown" title="No country set">?</span>`;
  const alpha2 = toAlpha2(code);
  if (!alpha2) return '';
  const h = Math.round(size * 0.75);
  const lower = alpha2.toLowerCase();
  // flagcdn.com only serves a fixed set of WxH combos (16x12, 20x15, ...) -
  // 18x14 isn't one of them, so every request was 404ing. /w40/ is one of
  // their documented presets; the display size is controlled separately via
  // the width/height attributes below instead of the fetched image's size.
  return `<img class="flag-img" src="https://flagcdn.com/w40/${lower}.png" width="${size}" height="${h}" alt="${alpha2}" title="${alpha2}" onerror="this.outerHTML='<span class=&quot;record-flag-code&quot;>${alpha2}</span>'">`;
}
function recordName(r) {
  return personName(r.submitted_by) || personName(r.player) || personName(r.user) || personName(r.holder) || personName(r.profile)
    || personName(r) || r.username || r.name || findPersonNameDeep(r) || 'Unknown';
}
function extractCountryValue(obj) {
  if (!obj || typeof obj !== 'object') return null;
  for (const key of ['country', 'country_code', 'countryCode', 'nationality', 'nation', 'iso_code', 'location']) {
    const v = obj[key];
    if (v == null) continue;
    if (typeof v === 'string' || typeof v === 'number') return v;
    if (typeof v === 'object') {
      const nested = v.code || v.iso || v.iso2 || v.alpha2 || v.alpha_2 || v.id || v.name;
      if (nested) return nested;
    }
  }
  return null;
}
function findCountryDeep(obj, seen = new Set(), depth = 0) {
  if (!obj || typeof obj !== 'object' || seen.has(obj) || depth > 4) return null;
  seen.add(obj);
  for (const [key, v] of Object.entries(obj)) {
    if (typeof v === 'string' && /country|nation|iso.?code/i.test(key) && v.length <= 3) return v;
    if (v && typeof v === 'object') {
      const found = findCountryDeep(v, seen, depth + 1);
      if (found) return found;
    }
  }
  return null;
}
function recordCountry(r) {
  return extractCountryValue(r.submitted_by) || extractCountryValue(r)
    || extractCountryValue(r.player) || extractCountryValue(r.user)
    || extractCountryValue(r.holder) || extractCountryValue(r.profile)
    || findCountryDeep(r)
    || null;
}
function recordDate(r) { return r.achieved_at || r.created_at || r.date || r.completed_at || null; }
function recordPlayerId(r) {
  return (r.submitted_by && r.submitted_by.id)
    || (r.player && r.player.id) || (r.user && r.user.id) || (r.holder && r.holder.id) || (r.profile && r.profile.id)
    || r.player_id || r.user_id || r.holder_id || r.profile_id || null;
}

// The play button of a record is the video site's own mark, in white (YouTube, Medal or Twitch), and grows a little under the pointer.
const RECORD_ICONS = {
  youtube: '<svg class="ico-yt" viewBox="0 0 28 20" aria-hidden="true"><path fill-rule="evenodd" d="M6 0h16a6 6 0 0 1 6 6v8a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6V6a6 6 0 0 1 6-6zm5.2 5.6v8.8l7.4-4.4z"/></svg>',
  medal: '<svg class="ico-medal" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20V5h3.6L12 12.4 17.4 5H21v15h-3.4v-9.2l-4.3 5.9h-2.6l-4.3-5.9V20z"/></svg>',
  twitch: '<svg class="ico-twitch" viewBox="0 0 2400 2800" aria-hidden="true"><path d="M500,0L0,500v1800h600v500l500-500h400l900-900V0H500z M2200,1300l-400,400h-400l-350,350v-350H600V200h1600v1100z"/><rect x="1700" y="550" width="200" height="600"/><rect x="1150" y="550" width="200" height="600"/></svg>',
};
const RECORD_SITES = { youtube: 'YouTube', medal: 'Medal', twitch: 'Twitch' };
// which site a record's video is on, and its link (YouTube first; a record has one video, so only one of them is ever found)
function recordVideo(r) {
  const yt = findYoutubeUrl(r); if (yt) return { kind: 'youtube', url: yt };
  const md = findMedalUrl(r); if (md) return { kind: 'medal', url: md };
  const tw = findTwitchUrl(r); if (tw) return { kind: 'twitch', url: tw };
  return null;
}
// The play button of a record (and of a completion on a profile): a menu with the two ways to watch it. `v` is { kind, url } (recordVideo).
function miniPlayArgs(v) { // what the miniplayer needs for a video of a known site, or null
  if (v.kind === 'youtube') { const vid = youtubeThumbId(v.url); return vid ? { vid } : null; }
  if (v.kind === 'medal') { const medal = medalParts(v.url); return medal ? { medal } : null; }
  const twitch = twitchParts(v.url); return twitch ? { twitch } : null;
}
// Plays a video in the miniplayer; one the miniplayer cannot play (an unknown site) opens in the browser instead.
function playInMiniplayer(v, title) {
  const play = miniPlayArgs(v);
  if (!play) { window.open(v.url, '_blank', 'noopener,noreferrer'); return; }
  const nav = currentNavSnapshot();
  miniPlay({ ...play, title, returnTo: () => restoreNav(nav) });
}
function videoMenu(btn, v, title) {
  const play = miniPlayArgs(v);
  const rc = btn.getBoundingClientRect();
  showContextMenu(rc.left, rc.bottom + 4, [
    { label: 'Open in browser', onClick: () => window.open(v.url, '_blank', 'noopener,noreferrer') },
    { label: 'Play in miniplayer', disabled: !play, onClick: () => { const nav = currentNavSnapshot(); miniPlay({ ...play, title, returnTo: () => restoreNav(nav) }); } },
  ]);
}
function recordVideoMenu(btn, r) {
  const v = recordVideo(r);
  if (v) videoMenu(btn, v, recordName(r));
}

$('#recordsList').addEventListener('click', (e) => {
  const row = e.target.closest('.record-row');
  if (!row) return;
  const r = recordsFiltered[Number(row.dataset.recordIdx)];
  const playBtn = e.target.closest('.record-play[data-rec-video]');
  if (playBtn) { e.stopPropagation(); if (r) recordVideoMenu(playBtn, r); return; }
  const id = r && recordPlayerId(r);
  if (!id) return;
  showTab('profile');
  $('#profileLookup').value = id;
  lookupProfile(id);
});

// Records are fetched one page at a time (100 per request) and shown as they arrive. Leaving the level
// (or the tab) stops the fetching; the first 50 requests (5,000 records) load
// automatically and a button loads more. The list shows 50 records per page either way.
let recState = null;
function abortRecords() {
  if (recState) { recState.token++; recState.loading = false; }
}
function renderRecordsFooter() {
  const el = document.getElementById('recordsMore');
  if (!el) return;
  const st = recState;
  if (!st) { el.innerHTML = ''; return; }
  const n = st.data.length.toLocaleString();
  if (st.loading) el.innerHTML = `<div class="records-loading"><div class="spinner mini"></div>Loading… ${n} so far</div>`;
  else if (st.error) el.innerHTML = `<div class="dim" style="margin-bottom:8px;">Couldn't load more (${escapeHtml(st.error)}).</div><button class="btn btn-ghost" data-records-more>Retry</button>`;
  else if (!st.complete) el.innerHTML = `<button class="btn btn-ghost" data-records-more>Load more records (${n} loaded)</button>`;
  else el.innerHTML = '';
}
function renderRecordsRaw() {
  const rawZone = document.getElementById('recordsRawZone');
  if (!rawZone) return;
  rawZone.innerHTML = recordsData.length
    ? `${rawDetails(`Full API response`, recordsData)}`
    : '';
}

async function pumpRecords(st, batch = 50) {
  if (st.loading || st.complete) return;
  st.loading = true;
  st.error = null;
  const token = ++st.token;
  if (recState === st) { renderRecordsFooter(); if (!st.data.length) renderRecordsPage(); }
  let pages = 0;
  try {
    while (!st.complete && pages < batch) {
      const data = await window.aredl.getLevelRecordsPage(st.levelId, st.nextPage, st.mode);
      if (st.token !== token) return; // you left - stop here, no more requests
      const items = Array.isArray(data) ? data : (data.data || data.records || data.items || []);
      if (!items.length) { st.complete = true; break; }
      const firstId = items[0] && items[0].id;
      if (st.nextPage > 1 && firstId != null && firstId === st.lastFirstId) { st.complete = true; break; }
      st.lastFirstId = firstId;
      if (st.pageSize == null) st.pageSize = items.length;
      const oldLength = st.data.length;
      for (const it of items) st.data.push(it);
      st.nextPage++;
      pages++;
      if (items.length < st.pageSize) st.complete = true;
      if (recState === st) recordsGrew(st, oldLength);
      if (!st.complete && pages < batch) await new Promise(r => setTimeout(r, 8)); // (saved pages arrive at once: the page gets time to draw between them)
    }
  } catch (err) {
    if (st.token !== token) return;
    st.error = errMsg(err);
  }
  if (st.token !== token) return;
  st.loading = false;
  if (recState === st) { applyRecordsFilter({ keepPage: true }); renderRecordsFooter(); renderRecordsRaw(); }
}

document.addEventListener('click', (e) => {
  if (e.target.closest('[data-records-more]') && recState) pumpRecords(recState);
});

async function loadLevelRecords(level) {
  abortRecords();
  $('#recordsCol').hidden = false;
  $('#recordsPager').innerHTML = ''; delete $('#recordsPager').dataset.total;
  $('#recordsSearch').value = '';
  const inRange = state.multi.size >= 2;
  let st = inRange ? multiRecordsCache.get(level.level_id) : null; // a level range keeps what it already loaded
  if (!st) {
    st = { levelId: level.level_id, mode: modeOfLevel(level), data: [], nextPage: 1, complete: false, loading: false, error: null, pageSize: null, lastFirstId: null, token: 0 };
    if (inRange) multiRecordsCache.set(level.level_id, st);
  }
  recState = st;
  recordsData = st.data;
  // The first page is asked for once the level panel has finished changing (about 0.35 s), so the two do not compete for the same frames;
  // the list shows its loading spinner meanwhile. Moving on to another level before that cancels it (abortRecords).
  const first = !st.data.length && !st.complete && !st.loading;
  if (first) st.loading = true;
  applyRecordsFilter();
  renderRecordsFooter();
  renderRecordsRaw();
  if (first) {
    const t0 = st.token, quiet = document.body.classList.contains('no-motion') || document.body.classList.contains('lite');
    setTimeout(() => { if (st.token !== t0 || recState !== st) return; st.loading = false; pumpRecords(st); }, quiet ? 0 : 340);
  }
}
function applyRecordsFilter({ keepPage = false } = {}) {
  const terms = searchTerms($('#recordsSearch').value);
  recordsFiltered = terms.length ? recordsData.filter(r => matchesAnyTerm(recordName(r).toLowerCase(), terms)) : recordsData.slice();
  if (!keepPage) recordsPage = 1;
  const more = recState && !recState.complete ? '+' : '';
  // "Records (123)" - or "(12 of 123)" while the records search is narrowing it
  $('#recordsCount').textContent = terms.length
    ? `(${recordsFiltered.length.toLocaleString()} of ${recordsData.length.toLocaleString()}${more})`
    : `(${recordsData.length.toLocaleString()}${more})`;
  renderRecordsPage();
}

// The page buttons under the records. (Redrawn only when the number of pages changed while more records load, so a page number being typed is not wiped.)
function drawRecordsPager(totalPages) {
  const pager = $('#recordsPager');
  pager.dataset.total = String(totalPages);
  pager.innerHTML = totalPages > 1
    ? `<button ${recordsPage <= 1 ? 'disabled' : ''} data-page="prev">Previous</button>
       <span class="records-page-info">Page <input class="lb-page-input records-page-input" id="recordsPageInput" data-pages="${totalPages}" type="text" inputmode="numeric" autocomplete="off" value="${recordsPage}" aria-label="Go to page"> / ${totalPages}</span>
       <button ${recordsPage >= totalPages ? 'disabled' : ''} data-page="next">Next</button>`
    : '';
}
// More records arrived while the list is open. Rows of a page that was already full do not change, so then only the count, the page buttons and
// the footer are redrawn. (Every row used to be drawn again after each of up to 50 pages, which made the app stutter right after a level opened.)
function recordsGrew(st, oldLength) {
  const searching = searchTerms($('#recordsSearch').value).length > 0;
  const pageEnd = recordsPage * RECORDS_PER_PAGE;
  if (searching || oldLength < pageEnd) { applyRecordsFilter({ keepPage: true }); renderRecordsFooter(); return; }
  recordsFiltered = recordsData.slice(); // (the same as the data while nothing is searched)
  const more = st && !st.complete ? '+' : '';
  $('#recordsCount').textContent = `(${recordsData.length.toLocaleString()}${more})`;
  const pages = Math.max(1, Math.ceil(recordsFiltered.length / RECORDS_PER_PAGE));
  if ($('#recordsPager').dataset.total !== String(pages)) drawRecordsPager(pages);
  renderRecordsFooter();
}
let recListRelease = null;
function renderRecordsPage() {
  const totalPages = Math.max(1, Math.ceil(recordsFiltered.length / RECORDS_PER_PAGE));
  recordsPage = Math.min(recordsPage, totalPages);
  const start = (recordsPage - 1) * RECORDS_PER_PAGE;
  const pageItems = recordsFiltered.slice(start, start + RECORDS_PER_PAGE);
  // while the records load, the list keeps the height of the rows it had (it used to fall to the size of the spinner and jump back)
  const recList = $('#recordsList'), recLoading = !pageItems.length && !!(recState && recState.loading);
  if (recLoading && !recListRelease && recList.offsetHeight > 120) recListRelease = holdHeight(recList);

  recList.innerHTML = pageItems.length
    ? pageItems.map((r, i) => {
        const countryRaw = recordCountry(r);
        const flagDisplay = countryFlagHtml(countryRaw, 18);
        const date = recordDate(r);
        const video = recordVideo(r);
        return `<div class="record-row" data-record-idx="${start + i}">
          <span class="record-flag">${flagDisplay}</span>
          <div class="record-main">
            <div class="record-name">${escapeHtml(recordName(r))}</div>
            ${date ? `<div class="record-date">${escapeHtml(new Date(date).toLocaleDateString())}</div>` : ''}
          </div>
          ${video
            ? `<button class=\"record-play rp\" type=\"button\" data-rec-video=\"${video.kind}\" data-tip=\"Watch on ${RECORD_SITES[video.kind]}\" aria-label=\"Watch on ${RECORD_SITES[video.kind]}\">${RECORD_ICONS[video.kind]}</button>`
            : `<span class=\"record-play\" style=\"opacity:.3;\">▶</span>`}
        </div>`;
      }).join('')
    : (recState && recState.loading
        ? '<div class="spinner" style="margin:20px auto;"></div>'
        : '<div class="dim" style="padding:14px;text-align:center;">No records found.</div>');

  if (!recLoading && recListRelease) { recListRelease(); recListRelease = null; }

  drawRecordsPager(totalPages);

  if (!(recState && recState.loading)) renderRecordsRaw();
}

$('#recordsPager').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-page]');
  if (!btn || btn.disabled) return;
  recordsPage += btn.dataset.page === 'next' ? 1 : -1;
  renderRecordsPage();
});

function recordsGoToTyped() {
  const box = $('#recordsPageInput');
  if (!box) return;
  const n = Math.round(Number(box.value));
  const pages = Math.max(1, Number(box.dataset.pages) || 1);
  if (!Number.isFinite(n) || !box.value) { box.value = recordsPage; return; }
  const page = Math.min(Math.max(n, 1), pages);
  if (page !== recordsPage) { recordsPage = page; renderRecordsPage(); } else box.value = page;
}
$('#recordsPager').addEventListener('input', (e) => { if (e.target.id === 'recordsPageInput') clampPageBox(e.target, Number(e.target.dataset.pages) || 1); });
$('#recordsPager').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'recordsPageInput') recordsGoToTyped(); });
$('#recordsPager').addEventListener('focusout', (e) => { if (e.target.id === 'recordsPageInput') recordsGoToTyped(); }); // leaving the box goes to the page typed
let recordsSearchDebounce = null;
$('#recordsSearch').addEventListener('input', () => {
  clearTimeout(recordsSearchDebounce);
  recordsSearchDebounce = setTimeout(applyRecordsFilter, 150);
});

// ---------------------------------------------------------------------------
// Changelog
//
// Confirmed shape (from a working Apps Script the user already had):
//   GET /aredl/changelog?page=N  ->  { data: [ ...20 per page... ] }
//   entry.action is either the plain string "Pending", or an object like
//     { Raised: { old_position, new_position } }, { Placed: { new_position } },
//     { Lowered: { old_position, new_position } },
//     { Swapped: { other_level: {...}, upper_position, lower_position } }
//   entry.affected_level = { name, level_id, ... }
//   entry.created_at = ISO date string
// "Removed" wasn't in that script but is handled defensively in case it
// exists as its own action type.
// ---------------------------------------------------------------------------
const CHANGELOG_PAGE_SIZE = 20;

const ACTION_COLORS = {
  placed:  '#3b82f6',
  raised:  '#22c55e',
  lowered: '#f87171',
  swapped: '#fb923c',
  pending: '#eab308',
  removed: '#991b1b',
  movedtolegacy: '#9a3412', // close to Removed, but warmer so the two read as different
};

function actionTypeOf(entry) {
  for (const src of [entry, entry && entry.cause, entry && entry.reason]) {
    if (!src || typeof src !== 'object') continue;
    if (typeof src.action === 'string') return src.action;
    if (src.action && typeof src.action === 'object') return Object.keys(src.action)[0];
  }
  return (entry && (entry.type || entry.event_type || entry.action_type || entry.cause_type || entry.event)) || null;
}
function actionDataOf(entry) {
  for (const src of [entry, entry && entry.cause, entry && entry.reason]) {
    if (!src || typeof src !== 'object') continue;
    if (src.action && typeof src.action === 'object') {
      const type = Object.keys(src.action)[0];
      return src.action[type];
    }
  }
  // Flat shape (e.g. { action: "OtherPlaced", other_level: {...} }) - the
  // relevant fields are siblings on the entry itself, not nested.
  return entry;
}

// The API names its timestamp field differently per endpoint (action_at on
// the history / list-changes responses, created_at elsewhere).
function entryDate(e) {
  const raw = e && (e.action_at || e.created_at || e.date || e.timestamp || e.at || e.updated_at);
  const d = raw ? new Date(raw) : null;
  return d && !isNaN(d) ? d : null;
}
function dateCellHtml(d) {
  if (!d) return '—';
  return `${escapeHtml(d.toLocaleDateString())}<span class="rel">${escapeHtml(formatRelativeTime(d))}</span>`;
}

function levelLinkHtml(name, levelId) {
  const label = escapeHtml(name || 'Unknown level');
  return levelId
    ? `<a href="#" class="level-link" data-jump="${escapeHtml(String(levelId))}">${label}</a>`
    : `<strong>${label}</strong>`;
}

// entry.affected_level / entry.action.Swapped.other_level are the real field
// names confirmed by the user's working Apps Script - used as-is, with
// fallbackName only for the position-history view where affected_level is
// implicitly "this level" and may be omitted by the API.
function describeChange(entry, fallbackName) {
  const type = actionTypeOf(entry) || 'Unknown';
  const d = actionDataOf(entry) || {};
  const lvl = entry.affected_level || {};
  const nameHtml = levelLinkHtml(lvl.name || fallbackName, lvl.level_id);
  switch (type) {
    case 'Placed':  return `${nameHtml} placed at #${d.new_position ?? '?'}`;
    case 'Raised':  return `${nameHtml} moved up: #${d.old_position ?? '?'} → #${d.new_position ?? '?'}`;
    case 'Lowered': return `${nameHtml} moved down: #${d.old_position ?? '?'} → #${d.new_position ?? '?'}`;
    case 'Swapped': {
      const other = d.other_level || {};
      const otherHtml = levelLinkHtml(other.name || 'another level', other.level_id);
      const pos = d.upper_position ?? d.lower_position;
      return `${nameHtml} swapped with ${otherHtml}${pos != null ? ` → #${pos}` : ''}`;
    }
    case 'Pending': return `${nameHtml} put on pending`;
    case 'Removed': return `${nameHtml} removed from the list`;
    case 'MovedToLegacy': return `${nameHtml} moved to the legacy list`;
    default:        return `${nameHtml} — ${escapeHtml(type)}`;
  }
}

let changelogPage = 1;
let changelogEntries = [];
let changelogHasMore = true;
let changelogRun = 0, changelogBusy = false; // a newer load replaces an older one; "Load more" waits for its own

async function loadChangelog(reset) {
  if (!reset && changelogBusy) return;
  const run = ++changelogRun;
  changelogBusy = true;
  const el = $('#changelogState');
  holdUntilLoaded(el);
  if (reset) {
    changelogPage = 1;
    changelogEntries = [];
    changelogHasMore = true;
    $('#changelogList').innerHTML = '';
  }
  el.style.display = 'block';
  el.className = 'state';
  el.innerHTML = '<div class="spinner"></div>Loading changelog…';
  try {
    const data = await window.aredl.getChangelog(changelogPage, tabModes.changelog);
    if (run !== changelogRun) return; // the list was switched or refreshed meanwhile
    const list = Array.isArray(data) ? data : (data.data || []);
    if (reset && !list.length) throw new Error('Empty response');
    // new changes push older ones onto the next page, so the same one can arrive twice
    const seen = new Set(changelogEntries.map(e => JSON.stringify(e)));
    changelogEntries = changelogEntries.concat(list.filter(e => !seen.has(JSON.stringify(e))));
    changelogHasMore = list.length >= CHANGELOG_PAGE_SIZE;
    state.changelogLoaded = true;
    el.style.display = 'none';
    renderChangelog();
    $('#changelogRawZone').innerHTML = `${rawDetails(`Full API response (${changelogEntries.length.toLocaleString()} entries loaded)`, changelogEntries)}`;
  } catch (err) {
    if (run !== changelogRun) return;
    if (!reset) changelogPage--; // ask for the same page again next time
    el.className = 'state error';
    el.innerHTML = `Couldn't load the changelog (${escapeHtml(errMsg(err))}).`;
  } finally {
    if (run === changelogRun) changelogBusy = false;
  }
}

const changelogFilter = new Set(); // action types currently being shown (empty = show everything)
const CHANGE_LABELS = { movedtolegacy: 'Legacy' };

function renderChangelog() {
  const typeKey = (entry) => String(actionTypeOf(entry) || '').toLowerCase();
  const find = $('#changelogSearch').value.trim().toLowerCase();
  const names = (e) => `${e.affected_level?.name || ''} ${actionDataOf(e)?.other_level?.name || ''}`.toLowerCase();
  const shown = changelogEntries.filter(e => (!changelogFilter.size || changelogFilter.has(typeKey(e))) && (!find || names(e).includes(find)));
  document.querySelectorAll('[data-changelog-filter]').forEach(b => { b.dataset.count = changelogEntries.filter(e => typeKey(e) === b.dataset.changelogFilter).length || ''; });
  const dayName = (d) => {
    if (!d) return 'Unknown date';
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
    return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  };
  let lastDay = null;

  document.querySelectorAll('[data-changelog-filter]').forEach(b => b.classList.toggle('active', changelogFilter.has(b.dataset.changelogFilter)));
  $('#changelogLegend').classList.toggle('filtering', changelogFilter.size > 0);
  $('#changelogFilterClear').hidden = !changelogFilter.size;

  const rows = shown.map(entry => {
    const type = typeKey(entry);
    const hex = ACTION_COLORS[type] || '#8b8b93';
    const label = CHANGE_LABELS[type] || String(actionTypeOf(entry) || '—');
    const created = entryDate(entry);
    const day = dayName(created), head = day !== lastDay ? `<div class="change-day">${escapeHtml(day)}</div>` : '';
    lastDay = day;
    return `${head}<div class="change-entry" style="--c:${hex}">
      <span class="change-type">${escapeHtml(label)}</span>
      <span class="change-main">${describeChange(entry)}</span>
      <span class="change-date">
        ${created ? escapeHtml(created.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })) : ''}
        ${created ? `<span class="rel">${escapeHtml(formatRelativeTime(created))}</span>` : ''}
      </span>
    </div>`;
  }).join('');

  const info = changelogFilter.size || find
    ? `<div class="changelog-info">${shown.length ? `Showing ${shown.length.toLocaleString()} of ${changelogEntries.length.toLocaleString()} loaded entries` : `No matching entries in the ${changelogEntries.length.toLocaleString()} loaded so far`}</div>`
    : '';
  const loadMore = changelogHasMore ? `<button class="btn btn-ghost" id="loadMoreChangelog" style="margin-top:6px;">Load more</button>` : '';
  $('#changelogList').innerHTML = info + rows + loadMore;
  document.getElementById('loadMoreChangelog')?.addEventListener('click', () => {
    if (changelogBusy) return;
    changelogPage++;
    loadChangelog(false);
  });
}

$('#changelogSearch').addEventListener('input', () => renderChangelog());
// Clicking the coloured pills at the top filters the changelog by that kind of change.
$('#changelogLegend').addEventListener('click', (e) => {
  if (e.target.closest('#changelogFilterClear')) { changelogFilter.clear(); renderChangelog(); return; }
  const pill = e.target.closest('[data-changelog-filter]');
  if (!pill) return;
  const key = pill.dataset.changelogFilter;
  if (changelogFilter.has(key)) changelogFilter.delete(key); else changelogFilter.add(key);
  renderChangelog();
});
wireRefreshButton('changelogRefreshBtn', () => loadChangelog(true));

// ---------------------------------------------------------------------------
// Position history for a single level (confirmed endpoint). Exact per-row
// "resulting position" and "change" fields aren't confirmed, so those columns
// show the API's own value if present and "—" otherwise rather than a
// computed guess. Cause/Date are fully real (same action/affected_level
// shape the changelog uses).
// ---------------------------------------------------------------------------
let historyRaw = [];

function historyPosition(entry) {
  return entry.position ?? entry.resulting_position ?? entry.new_level_position ?? entry.new_position ?? null;
}
function historyChangeHtml(delta) {
  if (delta == null || delta === 0) return '—';
  const down = delta > 0; // position number went up -> rank got worse
  return `<span style="color:${down ? '#f87171' : '#4ade80'};font-weight:700;">${down ? '↓' : '↑'} ${Math.abs(delta)}</span>`;
}

// Passive framing for the history table ("X was placed above") vs the
// changelog's own active framing ("X placed at #N") - same real fields when
// the entry matches the confirmed changelog shape. When it doesn't (the
// history endpoint's exact shape was never independently verified), this
// falls back to a deep search for a level reference and/or a plain
// human-readable reason string, rather than printing a confusing
// "Unknown level — Unknown" for every row.
function describeHistoryCause(entry, fallbackName) {
  const type = actionTypeOf(entry);
  const d = actionDataOf(entry) || {};
  let lvl = entry.affected_level || d.affected_level || d.other_level || d.level || entry.level || entry.other_level || null;
  if (!lvl) lvl = findLevelRefDeep(d) || findLevelRefDeep(entry);

  const rawReason = (typeof entry.cause === 'string' ? entry.cause : null)
    || (typeof entry.reason === 'string' ? entry.reason : null)
    || (typeof entry.description === 'string' ? entry.description : null);
  const newPos = d.new_position ?? d.position ?? entry.new_position ?? entry.position;
  const otherHtml = levelLinkHtml((lvl && lvl.name) || fallbackName, lvl && lvl.level_id);

  switch (type) {
    // This level's own events - no need to name it, the table is already
    // scoped to it.
    case 'Placed':  return `Placed at #${newPos ?? '?'}`;
    case 'Raised':  return `Moved up to #${newPos ?? '?'}`;
    case 'Lowered': return `Moved down to #${newPos ?? '?'}`;
    case 'Swapped': {
      const other = d.other_level || {};
      return `Swapped with ${levelLinkHtml(other.name || 'another level', other.level_id)}`;
    }
    case 'Pending': return `Put on pending`;
    case 'Removed': return `Removed from the list`;
    case 'MovedToLegacy': return `Moved to the legacy list`;
    // Events caused by a *different* level, confirmed real type names.
    case 'OtherPlaced':    return `${otherHtml} was placed above`;
    case 'OtherMovedUp':
    case 'OtherRaised':    return `${otherHtml} was moved above`;
    case 'OtherMovedDown':
    case 'OtherLowered':   return `${otherHtml} was moved below`;
    case 'OtherRemoved':   return `${otherHtml} was removed`;
    case 'OtherMovedToLegacy': return `${otherHtml} was moved to legacy`;
    case 'OtherSwapped':   return `${otherHtml} swapped positions`;
    case 'OtherPending':   return `${otherHtml} was put on pending`;
    default:
      if (rawReason) return escapeHtml(rawReason);
      if (lvl) return `${otherHtml} — updated`;
      return type ? `— ${escapeHtml(type)}` : '—';
  }
}

function renderHistoryTable() {
  const group = $('#historyGroup')?.checked;
  const hideOther = $('#historyHideOther')?.checked;

  // historyRaw is newest-first. Each entry's "change" isn't a field the API
  // gives us directly (never confirmed to exist) - it's the difference
  // between this entry's resolved position and the *next* (older) entry's,
  // i.e. what actually happened at that point in time.
  let rows = historyRaw.map((entry, i) => {
    const pos = historyPosition(entry);
    const olderPos = i + 1 < historyRaw.length ? historyPosition(historyRaw[i + 1]) : null;
    const delta = typeof entry.position_diff === 'number' ? entry.position_diff
      : ((pos != null && olderPos != null) ? (pos - olderPos) : null);
    return { entry, pos, delta };
  });
  if (hideOther) rows = rows.filter(r => !String(actionTypeOf(r.entry) || '').startsWith('Other'));

  const built = [];
  if (group) {
    let i = 0;
    while (i < rows.length) {
      const type = actionTypeOf(rows[i].entry);
      let j = i;
      while (j + 1 < rows.length && actionTypeOf(rows[j + 1].entry) === type) j++;
      if (j > i) {
        const sum = rows.slice(i, j + 1).reduce((s, r) => s + (r.delta || 0), 0);
        built.push({ grouped: true, type, rows: rows.slice(i, j + 1), sumDelta: sum });
      } else {
        built.push(rows[i]);
      }
      i = j + 1;
    }
  } else {
    built.push(...rows);
  }

  const body = built.map(row => {
    if (row.grouped) {
      const first = row.rows[0].entry;
      const dateHtml = dateCellHtml(entryDate(first));
      const verb = {
        Placed: 'were placed', Raised: 'were raised', Lowered: 'were lowered',
        Pending: 'were put on pending', Removed: 'were removed', MovedToLegacy: 'were moved to legacy',
        OtherPlaced: 'were placed above', OtherMovedUp: 'were moved above', OtherRaised: 'were moved above',
        OtherMovedDown: 'were moved below', OtherLowered: 'were moved below',
        OtherRemoved: 'were removed', OtherSwapped: 'swapped positions', OtherPending: 'were put on pending',
      }[row.type] || (row.type ? `— ${row.type}` : '— updated');
      return `<tr>
        <td>${row.rows[0].pos != null ? '#' + row.rows[0].pos : '—'}</td>
        <td>${historyChangeHtml(row.sumDelta)}</td>
        <td><strong>${row.rows.length} levels</strong> ${escapeHtml(verb)}</td>
        <td class="hist-date">${dateHtml}</td>
      </tr>`;
    }
    const dateHtml = dateCellHtml(entryDate(row.entry));
    return `<tr>
      <td>${row.pos != null ? '#' + row.pos : '—'}</td>
      <td>${historyChangeHtml(row.delta)}</td>
      <td>${describeHistoryCause(row.entry)}</td>
      <td class="hist-date">${dateHtml}</td>
    </tr>`;
  }).join('');

  $('#historyTableBody').innerHTML = body || `<tr><td colspan="4" class="dim" style="text-align:center;padding:16px;">Nothing matches these filters.</td></tr>`;

  const rawZone = document.getElementById('historyRawZone');
  if (rawZone) {
    rawZone.innerHTML = `${rawDetails(`Full API response`, historyRaw)}`;
  }
}

// Draws the position history (the table and its two checkboxes) with `put(html)`; `keep` = [group, hideOther] puts the checkboxes back the way they were.
function drawHistory(data, put, keep) {
  const list = Array.isArray(data) ? data : (data.data || data.history || data.items || []);
  if (!list.length) {
    put(`<div class="section-label">Position History</div><div class="dim">No history recorded.</div>`);
    return;
  }
  historyRaw = list;
  put(`
    <div class="section-label">Position History</div>
    <div class="history-controls">
      <label><input type="checkbox" id="historyGroup"> Group similar entries</label>
      <label><input type="checkbox" id="historyHideOther"> Hide other levels' placements</label>
    </div>
    <table class="history-table">
      <thead><tr><th>Position</th><th>Change</th><th>Cause</th><th>Date</th></tr></thead>
      <tbody id="historyTableBody"></tbody>
    </table>
    <div id="historyRawZone" style="margin-top:8px;"></div>`);
  if (keep) { $('#historyGroup').checked = !!keep[0]; $('#historyHideOther').checked = !!keep[1]; }
  $('#historyGroup').addEventListener('change', renderHistoryTable);
  $('#historyHideOther').addEventListener('change', renderHistoryTable);
  renderHistoryTable();
}
async function loadLevelHistory(level) {
  const zone = document.getElementById('panelHistoryZone');
  if (!zone) return;
  const spinnerHtml = `<div class="section-label">Position History</div><div class="spinner" style="margin:10px auto;"></div>`;
  // (a quick answer replaces nothing but the old history; the spinner only shows when the answer takes a moment, or at once when it was asked for with a button)
  let spin = 0;
  if (state.multi.size >= 2) setPanelHtml(zone, spinnerHtml);
  else { if (zone.innerHTML) setPanelHtml(zone, ''); spin = setTimeout(() => { if (zone.isConnected && !zone.firstElementChild) setPanelHtml(zone, spinnerHtml); }, 250); }
  const put = (html) => { clearTimeout(spin); setPanelHtml(zone, html); };
  try {
    const cachedHistory = state.multi.size >= 2 ? multiHistoryCache.get(level.level_id) : null;
    const data = cachedHistory || (state.multi.size < 2 && historyCache.get(historyKey(level))) || await fetchLevelHistory(level);
    if (state.selectedId !== level.id) { clearTimeout(spin); return; } // selection changed while this was in flight
    if (!cachedHistory && state.multi.size >= 2) multiHistoryCache.set(level.level_id, data);
    drawHistory(data, put);
  } catch (err) {
    if (state.selectedId === level.id) put(`<div class="section-label">Position History</div><div class="dim">Couldn't load history (${escapeHtml(errMsg(err))}).</div>`);
    else clearTimeout(spin);
  }
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------
function humanizeKey(k) {
  return k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

// No confirmed field for this - checked defensively across a few likely
// names. Returns true/false when found, null when the data genuinely
// doesn't distinguish game modes (in which case the Platformer tab says so
// honestly instead of silently pretending to filter).

function formatValue(v) {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return cleanNum(v, 6).toLocaleString();
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return new Date(v).toLocaleString();
  return String(v);
}

function avatarUrl(data) {
  if (data.discord_id && data.discord_avatar) {
    return `https://cdn.discordapp.com/avatars/${data.discord_id}/${data.discord_avatar}.png?size=128`;
  }
  return null;
}

// The API's raw `points` field is 10x what the site actually displays.
function formatPoints(p) {
  return ((p || 0) / 10).toLocaleString(undefined, { maximumFractionDigits: 2 });
}
// Numbers with a decimal that is only floating-point noise (12.000000000000002, 0.30000000000000004) are cleaned up.
const cleanNum = (v, dp = 6) => { const n = Number(v); return Number.isFinite(n) ? parseFloat(n.toFixed(dp)) : n; };
// Tiers: a whole number stays whole; anything else always has exactly two decimals (12.5 -> 12.50, 12.345 -> 12.35).
function fmtTier(v) {
  if (v == null || v === '') return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  const c = parseFloat(n.toFixed(2));
  return Number.isInteger(c) ? String(c) : c.toFixed(2);
}

function findLevelArrayDeep(obj, seen = new Set(), depth = 0) {
  if (!obj || typeof obj !== 'object' || seen.has(obj) || depth > 4) return null;
  seen.add(obj);
  for (const key of ['records', 'completed', 'completed_levels', 'beaten', 'beaten_levels', 'classic_records', 'demons']) {
    const v = obj[key];
    if (Array.isArray(v) && v.length && typeof v[0] === 'object') return v;
  }
  for (const v of Object.values(obj)) {
    if (Array.isArray(v) && v.length && typeof v[0] === 'object') {
      const sample = v[0];
      if ('level_id' in sample || 'position' in sample || (sample.level && typeof sample.level === 'object')) return v;
    }
  }
  for (const v of Object.values(obj)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const found = findLevelArrayDeep(v, seen, depth + 1);
      if (found) return found;
    }
  }
  return null;
}
// Only ever hand http(s) URLs from the API to a link.
function safeHttpUrl(u) {
  return (typeof u === 'string' && /^https?:\/\//i.test(u.trim())) ? u.trim() : null;
}

function extractOtherCompletedLevels(data) {
  const arr = findLevelArrayDeep(data);
  state.profileRecordVideos = new Map(); // level_id -> completion video url (their record, not a submission of yours)
  if (!arr) return [];
  return arr
    .map(item => {
      const lid = item.level_id ?? (item.level && item.level.level_id) ?? null;
      const iid = item.id ?? (item.level && item.level.id) ?? null;
      const level = levelsOf(tabModes.profile).find(l => (lid != null && String(l.level_id) === String(lid)) || (iid != null && String(l.id) === String(iid)));
      if (level && !item.hide_video) {
        const url = safeHttpUrl(item.video_url);
        if (url) state.profileRecordVideos.set(String(level.level_id), url);
      }
      return level;
    })
    .filter(Boolean)
    .sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9));
}

function packBannerHtml(p) {
  const tierName = p.tier && p.tier.name;
  const tierColor = p.tier && p.tier.color; // a colour or gradient from the API: used as an accent, never behind the text
  return `<div class="pack-banner pack-card"${p.id ? ` data-pack-id="${escapeHtml(p.id)}" data-pack-mode="${escapeHtml(tabModes.profile)}" tabindex="0" title="View this pack"` : ''}${tierColor ? ` style="--pack-bg:${escapeHtml(tierColor)};"` : ''}>
    <div class="pack-name">${escapeHtml(p.name || 'Pack')}</div>
    ${tierName ? `<div class="pack-tier">${escapeHtml(tierName)}</div>` : ''}
  </div>`;
}

function renderProfile(data, { isMe }) {
  $('#profileState').style.display = 'none';
  const displayName = data.global_name || data.username || (isMe ? 'You' : 'Player');
  const avatar = avatarUrl(data);
  const initials = displayName.slice(0, 2).toUpperCase();
  const flag = data.country != null && data.country !== 0 && data.country !== '0'
    ? `<a href="#" class="flag-link" data-country="${escapeHtml(String(data.country))}" title="Open this country">${countryFlagHtml(data.country, 18)}</a>`
    : countryFlagHtml(data.country, 18);
  const pm = tabModes.profile; // the list this profile is shown for

  // For "me" the auth'd /levels/ response's own completion markers are used
  // (richer/guaranteed-fresh). For anyone else, the profile response itself
  // turns out to carry a completed-records array too - just under a field
  // name that has to be guessed at, same as everywhere else in this app.
  state.profileRecordVideos = new Map();
  const completedLevels = isMe
    ? levelsOf(pm).filter(l => modeStore[pm].completedIds.has(String(l.level_id))).sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9))
    : extractOtherCompletedLevels(data);
  const packs = Array.isArray(data.packs) ? data.packs : [];
  state.profilePacks = packs;
  const createdLevels = levelsOf(pm).filter(l => String(l.publisher_id) === String(data.id));
  state.profileInfo = { data, isMe, mode: pm, completed: completedLevels, created: createdLevels, packs }; // for the profile card and Compare with me
  const levelPoints = completedLevels.length ? completedLevels.reduce((sum, l) => sum + (l.points || 0), 0) : null;
  const sent = (key) => [data[key], data.rank?.[key]].find(v => typeof v === 'number'); // points the site itself sends

  const rankObj = (data.rank && typeof data.rank === 'object') ? data.rank : null;
  const globalRankRows = [];
  const countryRankRows = [];
  if (rankObj) {
    Object.entries(rankObj).forEach(([k, v]) => {
      if (/points/i.test(k)) return; // shown above, not as a "#" rank
      const isRank = /rank/i.test(k); // `extremes` is how many are completed, not a place
      const row = `<div class="profile-rank-row"><span>${escapeHtml(isRank ? humanizeKey(k) : `${humanizeKey(k)} completed`)}</span><span>${isRank ? '#' : ''}${escapeHtml(formatValue(v))}</span></div>`;
      (k.toLowerCase().includes('country') ? countryRankRows : globalRankRows).push(row);
    });
  }
  const clanLabel = data.clan ? (typeof data.clan === 'string' ? data.clan : (data.clan.name || 'Member')) : 'None';

  $('#profileContent').innerHTML = `
    <div class="profile-page" id="profilePage">
      <div class="profile-layout">
        <div class="profile-side">
          ${avatar ? `<img class="profile-avatar" src="${avatar}" alt="">` : `<div class="profile-avatar-fallback">${escapeHtml(initials)}</div>`}
          <div class="profile-name">${flag}<span>${escapeHtml(displayName)}</span></div>
          <div class="profile-clan">CLAN: ${escapeHtml(clanLabel.toUpperCase())}</div>
          <div class="profile-actions"><button type="button" class="btn btn-ghost small-btn" data-profile-card>Export card</button>${openGdHtml('profile', data.id)}${!isMe && state.signedIn ? '<button type="button" class="btn btn-ghost small-btn" data-profile-compare>Compare with me</button>' : ''}</div>
          <p class="profile-bio">${data.description ? escapeHtml(data.description) : "This user hasn't provided a description yet."}</p>
          <div class="profile-point-trio">
            <div class="stat"><div class="stat-label">Level Points</div><div class="stat-value">${levelPoints != null ? formatPoints(levelPoints) : '—'}</div></div>
            <div class="stat"><div class="stat-label">Total Points</div><div class="stat-value">${(sent('total_points') ?? levelPoints) != null ? formatPoints(sent('total_points') ?? levelPoints) : '—'}</div></div>
            <div class="stat"><div class="stat-label">Pack Points</div><div class="stat-value">${sent('pack_points') != null ? formatPoints(sent('pack_points')) : '—'}</div></div>
          </div>
          ${globalRankRows.length ? `<div class="profile-rank-section"><h4>🌐 Global Rankings</h4>${globalRankRows.join('')}</div>` : ''}
          ${countryRankRows.length ? `<div class="profile-rank-section"><h4>📍 Country Rankings</h4>${countryRankRows.join('')}</div>` : ''}
        </div>
        <div class="profile-main">
          <div class="profile-main-tabs">
            <span class="active" data-ptab="completed">Completed (${completedLevels.length})</span>
            <span data-ptab="created">Created (${createdLevels.length})</span>
            <span data-ptab="packs">Packs (${packs.length})</span>
          </div>
          <div class="profile-search" id="profileSearchWrap"><input id="profileSearch" type="text" placeholder="Search levels" autocomplete="off"></div>
          <div id="profileTabContent"></div>
          ${rawDetails(`Raw API response`, data, ` style="margin-top:16px;"`)}
        </div>
      </div>
    </div>`;

  state.profileCompleted = completedLevels;
  state.profileCreated = createdLevels;
  renderProfileTab('completed');

  document.querySelectorAll('#profileContent [data-ptab]').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('#profileContent [data-ptab]').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      renderProfileTab(tab.dataset.ptab);
    });
  });

  let profileSearchTimer = null;
  $('#profileSearch').addEventListener('input', () => {
    clearTimeout(profileSearchTimer);
    profileSearchTimer = setTimeout(() => {
      const activePtab = document.querySelector('#profileContent [data-ptab].active');
      renderProfileTab(activePtab ? activePtab.dataset.ptab : 'completed');
    }, 140);
  });

}

// Someone with hundreds of completions used to trigger hundreds of
// simultaneous level-detail requests (one per banner) the moment the profile
// rendered. Now a banner only fetches its background once it's near the
// scrolling area, so a long profile loads a handful at a time.
let bannerObserver = null;
function observeBannerBackgrounds(levels) {
  if (bannerObserver) bannerObserver.disconnect();
  const byId = new Map(levels.map(l => [String(l.level_id), l]));
  const root = document.querySelector('#profileContent .profile-main');
  bannerObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      bannerObserver.unobserve(entry.target);
      const level = byId.get(entry.target.dataset.jump);
      if (level) attachCompletedBannerBg(level);
    }
  }, { root, rootMargin: '300px 0px' });
  document.querySelectorAll('#profileTabContent .completed-banner').forEach(el => bannerObserver.observe(el));
}

function renderProfileTab(which) {
  const zone = document.getElementById('profileTabContent');
  if (!zone) return;
  if (which === 'packs') {
    const packs = state.profilePacks || [];
    if (bannerObserver) bannerObserver.disconnect();
    $('#profileSearchWrap').hidden = true;
    zone.innerHTML = packs.length ? `<div class="pack-grid">${packs.map(packBannerHtml).join('')}</div>` : '<div class="dim">Nothing found.</div>';
    return;
  }
  $('#profileSearchWrap').hidden = false;
  const levels = (which === 'created' ? state.profileCreated : state.profileCompleted) || [];
  const q = ($('#profileSearch') || {}).value || '';
  const terms = searchTerms(q);
  const shown = terms.length
    ? levels.filter(l => {
        const hay = (l.name + ' ' + (l.tags || []).join(' ') + ' ' + (l.description || '')).toLowerCase();
        return terms.some(t => levelMatchesTerm(l, t, hay, String(l.name).toLowerCase()));
      })
    : levels;
  zone.innerHTML = shown.length ? shown.map(l => completedBannerHtml(l, which)).join('') : `<div class="dim">${terms.length ? 'No levels match that search.' : 'Nothing found.'}</div>`;
  observeBannerBackgrounds(shown);
}

const YT_PLAY_ICON = '<svg viewBox="0 0 68 48" aria-hidden="true"><path fill="#fff" fill-rule="evenodd" d="M66.5 7.7a8.5 8.5 0 0 0-6-6C55.3.3 34 .3 34 .3S12.7.3 7.5 1.7a8.5 8.5 0 0 0-6 6C0 13 0 24 0 24s0 11 1.5 16.3a8.5 8.5 0 0 0 6 6C12.7 47.7 34 47.7 34 47.7s21.3 0 26.5-1.4a8.5 8.5 0 0 0 6-6C68 35 68 24 68 24s0-11-1.5-16.3zM45 24 27 14v20z"/></svg>';
const OPEN_ICON = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 4.5 13 10l-5.5 5.5"/></svg>';
function completedBannerHtml(l, kind = 'completed') {
  const isMe = state.currentProfileId === '__me__';
  let play;
  if (kind === 'created') {
    // A published level has no "completion video" - keep a neutral icon;
    // clicking the banner (or this) just opens the level in the list.
    play = `<div class="c-play c-open" title="View this level">${OPEN_ICON}</div>`;
  } else if (isMe) {
    play = `<button type="button" class="c-play" data-play-submission="${l.level_id}" title="Open your submission" aria-label="Open your submission">${YT_PLAY_ICON}</button>`;
  } else {
    const video = state.profileRecordVideos && state.profileRecordVideos.get(String(l.level_id));
    const site = video ? recordVideo({ video_url: video }) : null; // YouTube, Medal or Twitch, from the link
    if (site) {
      // the same two ways to watch as in the Records list, with the site's own mark
      play = `<button type="button" class="c-play c-video" data-profile-video="${l.level_id}" data-tip="Watch their completion on ${RECORD_SITES[site.kind]}" aria-label="Watch their completion on ${RECORD_SITES[site.kind]}" aria-haspopup="menu">${RECORD_ICONS[site.kind]}</button>`;
    } else if (video) {
      // a link to a site the app does not know: it can only open in the browser
      play = `<a class="c-play c-open" href="${escapeHtml(video)}" target="_blank" rel="noopener" title="Watch their completion in your browser" aria-label="Watch their completion" onclick="event.stopPropagation()">${OPEN_ICON}</a>`;
    } else {
      play = `<div class="c-play c-play-none" title="No completion video available" onclick="event.stopPropagation()">${YT_PLAY_ICON}</div>`;
    }
  }
  return `<div class="completed-banner" id="cbanner-${l.level_id}" data-jump="${l.level_id}">
    <span class="c-rank">${l.position != null ? '#' + l.position : (l.status || 'Legacy')}</span>
    <div class="c-main">
      <div class="c-name">${escapeHtml(l.name)}</div>
      <div class="c-meta">${formatPoints(l.points)} points</div>
    </div>
    ${play}
  </div>`;
}

// A submission's stable identity (its position in the list changes with the sort).
function subKey(item) {
  return String(item.id ?? subLevelId(item) ?? '');
}

// Exactly one submission is open at a time (or none), which is what lets
// back/forward restore "the submission you had open". Closing a card also
// tears its player down - otherwise a video keeps playing, hidden, after
// you collapse it or navigate away.
function setOpenSubmission(idx, { autoplay = false } = {}) {
  document.querySelectorAll('.submission-card.open').forEach(card => {
    card.classList.remove('open');
    pauseVideosIn(card); // stop the video right away even though the card eases shut
  });
  if (idx == null) {
    state.openSubmissionKey = null;
  } else {
    const card = document.getElementById(`sub-${idx}`);
    if (!card) return;
    card.classList.add('open');
    loadSubmissionBody(idx, { autoplay });
    state.openSubmissionKey = subKey(submissionsSorted[idx]);
  }
  pushNavState();
}

async function jumpToSubmission(levelId) {
  showTab('submissions');
  if (!state.submissionsLoaded) await loadSubmissions();
  const idx = submissionsSorted.findIndex(item => String(subLevelId(item)) === String(levelId));
  if (idx === -1) return;
  const card = document.getElementById(`sub-${idx}`);
  if (!card) return;
  setOpenSubmission(idx, { autoplay: true });
  card.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// the Personal list's skull button: the Death Tracker data of the level (of the run's range when it sits on a run)
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-pl-dt]');
  if (!b || !window.fx || !fx.openDeathTracker) return;
  fx.openDeathTracker(b.dataset.plDt, b.dataset.plDtTo != null ? { from: Number(b.dataset.plDtFrom), to: Number(b.dataset.plDtTo) } : null);
});

// the Personal list's video button: the miniplayer (Ctrl / Cmd / middle click: the browser)
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-pl-video]');
  if (!b) return;
  const url = b.dataset.plVideo;
  const v = recordVideo({ video_url: url });
  if (e.ctrlKey || e.metaKey || !v) { window.open(url, '_blank', 'noopener,noreferrer'); return; }
  playInMiniplayer(v, b.dataset.plTitle || 'Video');
});
document.addEventListener('auxclick', (e) => {
  const b = e.target.closest('[data-pl-video]');
  if (b && e.button === 1) window.open(b.dataset.plVideo, '_blank', 'noopener,noreferrer');
});
document.addEventListener('click', (e) => {
  const vb = e.target.closest('[data-profile-video]');
  if (!vb) return;
  e.stopPropagation();
  const url = state.profileRecordVideos && state.profileRecordVideos.get(String(vb.dataset.profileVideo));
  const v = url ? recordVideo({ video_url: url }) : null;
  if (!v) return;
  const level = anyLevel(vb.dataset.profileVideo);
  videoMenu(vb, v, level ? level.name : 'Completion');
});
document.addEventListener('click', (e) => {
  const playBtn = e.target.closest('[data-play-submission]');
  if (!playBtn) return;
  e.stopPropagation(); // don't also trigger the banner's own data-jump navigation
  jumpToSubmission(playBtn.dataset.playSubmission);
});

async function fetchDetailCached(levelId, mode = 'classic') {
  let detail = detailCache.get(levelId); // a level id only ever belongs to one list, so the id alone is a safe key
  if (!detail) {
    detail = await window.aredl.getLevelDetail(levelId, mode);
    detailCache.set(levelId, detail);
  }
  return detail;
}

const vidOfDetail = (detail) => { const url = findYoutubeUrl(detail); return url ? youtubeThumbId(url) : null; };
async function attachCompletedBannerBg(level) {
  try {
    const css = await bannerPicCss(level.level_id, async () => vidOfDetail(await fetchDetailCached(level.level_id, modeOfLevel(level))));
    if (!css) return;
    const el = document.getElementById(`cbanner-${level.level_id}`);
    if (el) {
      el.classList.add('has-bg');
      el.style.setProperty('--bg-thumb', css);
    }
  } catch { /* leave it with the plain background */ }
}

function refreshProfileBanners() { // the profile's banners after the picture source changed
  document.querySelectorAll('#profileTabContent .completed-banner').forEach(el => { const l = anyLevel(String(el.dataset.jump)); if (l) attachCompletedBannerBg(l); });
}

async function lookupProfile(id) {
  state.currentCountryId = null;
  state.currentProfileId = id;
  pushNavState();
  const el = $('#profileState');
  holdUntilLoaded(el);
  el.style.display = 'block';
  el.className = 'state';
  el.innerHTML = '<div class="spinner"></div>Loading profile…';
  $('#profileContent').innerHTML = '';
  try {
    await ensureLevels(tabModes.profile);
    const data = await window.aredl.getProfile(id, tabModes.profile);
    if (state.currentProfileId !== id) return; // you navigated elsewhere while this loaded
    renderProfile(data, { isMe: false });
  } catch (err) {
    if (state.currentProfileId !== id) return;
    el.className = 'state error';
    el.innerHTML = `Couldn't load that profile (${escapeHtml(errMsg(err))}).`;
  }
}

$('#profileLookup').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#profileLookupBtn').click(); });
$('#profileLookupBtn').addEventListener('click', () => {
  const id = $('#profileLookup').value.trim();
  if (id) lookupProfile(id);
});

function setProfileMode(mode) { tabModes.profile = mode; const sel = $('#profileMode'); if (sel) sel.value = mode; }
// the dropdown changed: show the same person (or country) again, from the other list
function profileModeChanged() {
  if (state.currentCountryId != null) return lookupCountry(state.currentCountryId);
  if (state.currentProfileId === '__me__') return $('#myProfileBtn').click();
  if (state.currentProfileId) return lookupProfile(state.currentProfileId);
}

// ---- A country, from /aredl/profile/country/{id} or /arepl/profile/country/{id} ----
const countryName = (code) => {
  const a2 = toAlpha2(code);
  if (!a2) return '';
  try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(a2) || a2; } catch { return a2; }
};
function openCountry(id) {
  showTab('profile');
  lookupCountry(id);
}
async function lookupCountry(id) {
  state.currentCountryId = id;
  state.currentProfileId = null;
  const el = $('#profileState');
  holdUntilLoaded(el);
  el.style.display = 'block';
  el.className = 'state';
  el.innerHTML = '<div class="spinner"></div>Loading country…';
  $('#profileContent').innerHTML = '';
  try {
    const data = await window.aredl.getCountry(id, tabModes.profile);
    if (state.currentCountryId !== id) return; // you went elsewhere while this loaded
    renderCountry(data, id);
  } catch (err) {
    if (state.currentCountryId !== id) return;
    el.className = 'state error';
    el.innerHTML = `Couldn't load that country (${escapeHtml(errMsg(err))}).`;
  }
}
// The shape of this response isn't documented anywhere this app can see, so the page is built from whatever is
// there: the numbers become stats, lists of players become a table, lists of levels become level links - and the
// raw response is always one click away at the bottom.
function renderCountry(data, id) {
  $('#profileState').style.display = 'none';
  const root = (data && typeof data === 'object') ? data : { value: data };
  const code = root.country ?? root.id ?? id;
  const name = root.name || root.country_name || countryName(code) || `Country ${id}`;
  const scalar = (v) => typeof v === 'number' || (typeof v === 'string' && v !== '' && v.length <= 40 && !/^https?:/i.test(v));
  const stats = [];
  const walk = (obj, prefix) => Object.entries(obj).forEach(([k, v]) => {
    if (['id', 'country', 'name', 'country_name'].includes(k) && !prefix) return;
    if (scalar(v)) stats.push([prefix ? `${prefix} ${humanizeKey(k)}` : humanizeKey(k), v]);
    else if (v && typeof v === 'object' && !Array.isArray(v) && !prefix) walk(v, humanizeKey(k));
  });
  walk(root, '');
  const lists = Object.entries(root).filter(([, v]) => Array.isArray(v) && v.length && typeof v[0] === 'object');
  const listHtml = lists.map(([key, arr]) => {
    const rows = arr.slice(0, 200).map((item, i) => {
      const u = item.user && typeof item.user === 'object' ? item.user : item;
      const lvl = item.level && typeof item.level === 'object' ? item.level : item;
      const pid = u.id ?? item.user_id ?? null;
      const pname = personName(u) || u.name || '';
      const lid = lvl.level_id ?? item.level_id ?? null;
      const pts = item.total_points ?? item.points ?? item.level_points ?? lvl.points ?? null;
      const rank = item.rank ?? item.country_rank ?? item.position ?? lvl.position ?? i + 1;
      const label = pname || lvl.name || item.name || '—';
      const link = pid && pname
        ? `<a href="#" class="level-link" data-lookup-publisher="${escapeHtml(String(pid))}">${escapeHtml(label)}</a>`
        : (lid != null ? `<a href="#" class="level-link" data-jump="${escapeHtml(String(lid))}">${escapeHtml(label)}</a>` : `<span>${escapeHtml(label)}</span>`);
      const av = pname ? avatarUrl(u) : null;
      return `<div class="country-row"><span class="country-rank">#${escapeHtml(String(rank))}</span>${av ? `<img class="lb-avatar" src="${escapeHtml(av)}" alt="" loading="lazy">` : ''}<span class="country-name">${link}</span><span class="country-pts">${pts != null ? escapeHtml(formatPoints(pts)) : ''}</span></div>`;
    }).join('');
    return `<div class="country-section"><h4>${escapeHtml(humanizeKey(key))} <span class="dim-count">(${arr.length.toLocaleString()})</span></h4>${rows}</div>`;
  }).join('');
  $('#profileContent').innerHTML = `
    <div class="profile-page country-page">
      <div class="country-head">
        <span class="country-flag">${countryFlagHtml(code, 40)}</span>
        <div><div class="country-title">${escapeHtml(name)}</div><div class="country-sub">${modeLabel(tabModes.profile)} list</div></div>
      </div>
      ${stats.length ? `<div class="country-stats">${stats.map(([k, v]) => `<div class="stat"><div class="stat-label">${escapeHtml(k)}</div><div class="stat-value">${escapeHtml(typeof v === 'number' ? (/point/i.test(k) ? formatPoints(v) : v.toLocaleString()) : String(v))}</div></div>`).join('')}</div>` : ''}
      ${listHtml || '<div class="dim" style="margin-top:14px;">This country has nothing more to show.</div>'}
      ${rawDetails('Raw API response', data, ' style="margin-top:16px;"')}
    </div>`;
}

wireRefreshButton('profileRefreshBtn', async () => {
  if (state.currentCountryId != null) return lookupCountry(state.currentCountryId);
  if (state.currentProfileId === '__me__') return $('#myProfileBtn').click();
  if (state.currentProfileId) return lookupProfile(state.currentProfileId);
});
wireRefreshButton('submissionsRefreshBtn', loadSubmissions);
$('#submitRecordBtn').addEventListener('click', () => fx.openSubmitRecord());
wireRefreshButton('notifRefreshBtn', loadNotifications);
wireRefreshButton('settingsRefreshBtn', async () => { await refreshAuthStatus(); await loadApiLog(); });

$('#myProfileBtn').addEventListener('click', async () => {
  if (!state.signedIn) {
    showTab('settings');
    return;
  }
  state.currentCountryId = null;
  state.currentProfileId = '__me__';
  pushNavState();
  const el = $('#profileState');
  holdUntilLoaded(el);
  el.style.display = 'block';
  el.className = 'state';
  el.innerHTML = '<div class="spinner"></div>Loading your profile…';
  $('#profileContent').innerHTML = '';
  try {
    await ensureLevels(tabModes.profile);
    const data = await window.aredl.getMyProfile(tabModes.profile);
    if (state.currentProfileId !== '__me__') return; // you navigated elsewhere while this loaded
    renderProfile(data, { isMe: true });
  } catch (err) {
    if (state.currentProfileId !== '__me__') return;
    el.className = 'state error';
    el.innerHTML = `
      Couldn't auto-detect your profile (${escapeHtml(errMsg(err))}).
      Paste your own publisher ID below (the same kind of ID used in level publisher links) and it'll be remembered from then on.
      <div class="signin-row" style="margin-top:10px;max-width:420px;">
        <input id="myIdInput" type="text" placeholder="Your publisher ID">
        <button class="btn" id="myIdSaveBtn">Save</button>
      </div>`;
    document.getElementById('myIdSaveBtn').onclick = async () => {
      const id = document.getElementById('myIdInput').value.trim();
      if (!id) return;
      try {
        const data = await window.aredl.setMyId(id);
        renderProfile(data, { isMe: true });
      } catch (e2) {
        el.className = 'state error';
        el.innerHTML = `Couldn't verify that ID (${escapeHtml(errMsg(e2))}).`;
      }
    };
  }
});

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------
// Same id rule main.js uses when it polls for new notifications.
function notifId(item, index) {
  return String(item.id ?? item.notification_id ?? item.uuid ?? `${item.created_at || item.date || ''}-${index}`);
}
let notifAll = [];           // everything the API returned, in order
let clearedNotifIds = null;  // Set of ids hidden by the user (saved in the app's data folder)
const NOTIF_TYPE_COLORS = { failure: '#f87171', success: '#22c55e', info: '#3b82f6', warning: '#eab308' };

async function saveClearedNotifs() {
  try { await window.aredl.setClearedNotifications([...clearedNotifIds]); }
  catch (err) { showToast(`Couldn't save: ${errMsg(err)}`); }
}

function bumpNotifBadge(n) {
  if ($('#tab-notifications').classList.contains('active')) return;
  const badge = $('#notifBadge');
  badge.hidden = false;
  badge.textContent = (parseInt(badge.textContent || '0', 10) || 0) + n;
}

// API notifications and local "followed level" updates are shown as one list, newest first.
// Level names inside a notification become links to that level. Names are matched against both lists, longest first
// (so "Sonic Wave" wins over "Sonic"), on word boundaries; a level id the notification carries is used too.
let notifLevelNameCache = { key: '', list: [] };
function notifLevelNames() {
  const key = MODES.map(m => levelsOf(m).length).join(':');
  if (notifLevelNameCache.key !== key) {
    const list = [];
    MODES.forEach(m => levelsOf(m).forEach(l => { if (l.name && String(l.name).length >= 3) list.push({ name: String(l.name), id: l.level_id }); }));
    list.sort((a, b) => b.name.length - a.name.length);
    notifLevelNameCache = { key, list };
  }
  return notifLevelNameCache.list;
}
function linkLevelNames(text, hint) {
  text = String(text);
  const marks = [];
  const word = /[A-Za-z0-9]/;
  const overlaps = (s, e) => marks.some(m => s < m.end && e > m.start);
  const add = (name, id) => {
    for (let from = 0; ;) {
      const i = text.indexOf(name, from);
      if (i < 0) break;
      const end = i + name.length;
      if (!(i > 0 && word.test(text[i - 1])) && !(end < text.length && word.test(text[end])) && !overlaps(i, end)) marks.push({ start: i, end, id });
      from = end;
    }
  };
  if (hint && hint.name && hint.id != null) add(String(hint.name), hint.id);
  notifLevelNames().forEach(n => add(n.name, n.id));
  marks.sort((a, b) => a.start - b.start);
  let html = '', pos = 0;
  marks.forEach(m => {
    html += escapeHtml(text.slice(pos, m.start)) + `<a href="#" class="level-link" data-jump="${escapeHtml(String(m.id))}">${escapeHtml(text.slice(m.start, m.end))}</a>`;
    pos = m.end;
  });
  html += escapeHtml(text.slice(pos));
  if (!marks.length && hint && hint.id != null) html += ` <a href="#" class="level-link" data-jump="${escapeHtml(String(hint.id))}">Open level</a>`;
  return html;
}
let notifChip = '', notifShown = []; // the one kind being shown ('' = all), and the ids on screen
function renderNotifications() {
  const el = $('#notifState');
  const api = notifAll.map((item, i) => ({ item, id: notifId(item, i) })).filter(n => !clearedNotifIds.has(n.id)).map(({ item, id }) => ({
    id,
    text: item.content || item.message || item.title || item.body || JSON.stringify(item),
    type: item.notification_type || null,
    hex: item.notification_type ? (NOTIF_TYPE_COLORS[String(item.notification_type).toLowerCase()] || '#8b8b93') : null,
    date: entryDate(item),
    levelId: item.level_id ?? (item.level && item.level.level_id) ?? (item.data && item.data.level_id) ?? (item.metadata && item.metadata.level_id) ?? null,
    local: false,
  }));
  const followed = followNotifs.map(n => ({
    id: `f:${n.id}`,
    text: `${n.level_name}: ${n.text}`,
    type: 'followed',
    hex: 'var(--accent)',
    date: n.at ? new Date(n.at) : null,
    levelId: n.level_id, levelName: n.level_name,
    local: true,
  }));
  const all = [...followed, ...api].sort((a, b) => (b.date ? b.date.getTime() : 0) - (a.date ? a.date.getTime() : 0));

  const kindOf = (n) => String(n.type || 'other').toLowerCase();
  const label = (k) => (k === 'failure' ? 'Failed' : k.charAt(0).toUpperCase() + k.slice(1));
  const kinds = new Map();
  all.forEach(n => kinds.set(kindOf(n), { n: (kinds.get(kindOf(n))?.n || 0) + 1, hex: n.hex || '#8b8b93' }));
  if (notifChip && !kinds.has(notifChip)) notifChip = '';
  const chip = (key, name, color, count) => `<button type="button" class="fav-chip${notifChip === key ? ' on' : ''}" data-chip="${escapeHtml(key)}" aria-pressed="${notifChip === key}" style="--c:${color}">${key ? '<i class="dot"></i>' : ''}${escapeHtml(name)}<span>${count}</span></button>`;
  $('#notifChips').innerHTML = kinds.size < 2 ? '' : chip('', 'All', 'var(--accent)', all.length) + [...kinds].map(([k, v]) => chip(k, label(k), v.hex, v.n)).join('');
  const shown = all.filter(n => !notifChip || kindOf(n) === notifChip);
  notifShown = shown.map(n => n.id);
  $('#notifCount').textContent = shown.length ? `(${shown.length})` : '';
  $('#notifClearAllBtn').hidden = !shown.length;
  disarmClear();
  if (!all.length) {
    $('#notifList').innerHTML = '';
    el.className = 'state';
    el.style.display = 'block';
    el.textContent = state.signedIn ? 'No notifications.' : 'No notifications yet. Sign in from Settings to also see your account notifications.';
    return;
  }
  el.style.display = 'none';
  let lastDay = null;
  $('#notifList').innerHTML = shown.map(n => {
    let day = 'Earlier';
    if (n.date) {
      const ago = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(n.date).setHours(0, 0, 0, 0)) / 86400000);
      day = ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : n.date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    }
    const head = day !== lastDay ? `<div class="change-day">${escapeHtml(day)}</div>` : '';
    lastDay = day;
    return `${head}<div class="notif-item notif-row" style="--c:${n.hex || 'var(--accent)'}">
      <span class="tag notif-kind">${escapeHtml(label(kindOf(n)))}</span>
      <span class="notif-text">${linkLevelNames(n.text, { id: n.levelId, name: n.levelName })}</span>
      <span class="date">${n.date ? `${escapeHtml(n.date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}<br>${escapeHtml(formatRelativeTime(n.date))}` : ''}</span>
      <button class="notif-clear" data-notif-clear="${escapeHtml(n.id)}" title="Clear this notification" aria-label="Clear this notification"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 5l10 10M15 5L5 15"/></svg></button>
    </div>`;
  }).join('');
}

// The command palette reads the notifications quietly in the background (no badge reset, no spinner); opening the tab within
// two minutes reuses that answer instead of asking again.
let notifPrefetch = null;
async function prefetchNotifications() {
  if (state.notifLoaded || notifPrefetch) return;
  try {
    if (!clearedNotifIds) { try { clearedNotifIds = new Set((await window.aredl.getClearedNotifications()).map(String)); } catch { clearedNotifIds = new Set(); } }
    await loadFollowStores();
    if (!state.signedIn) return;
    const data = await window.aredl.getNotifications();
    notifAll = Array.isArray(data) ? data : (data.data || data.notifications || data.items || data.results || []);
    notifPrefetch = { at: Date.now(), data };
  } catch { /* the palette just has no notifications to search */ }
}
async function loadNotifications() {
  const el = $('#notifState');
  holdUntilLoaded(el);
  el.style.display = 'block';
  el.className = 'state';
  el.innerHTML = '<div class="spinner"></div>Loading…';
  try {
    if (!clearedNotifIds) {
      try { clearedNotifIds = new Set((await window.aredl.getClearedNotifications()).map(String)); }
      catch { clearedNotifIds = new Set(); }
    }
    await loadFollowStores();
    const badge = $('#notifBadge');
    badge.hidden = true; // you're looking at them now
    badge.textContent = '0';
    if (!state.signedIn) {
      notifAll = [];
      state.notifLoaded = true;
      $('#notifRawZone').innerHTML = '';
      renderNotifications();
      return;
    }
    const data = notifPrefetch && Date.now() - notifPrefetch.at < 120000 ? notifPrefetch.data : await window.aredl.getNotifications();
    notifPrefetch = null;
    notifAll = Array.isArray(data) ? data : (data.data || data.notifications || data.items || data.results || []);
    state.notifLoaded = true;
    $('#notifRawZone').innerHTML = notifAll.length
      ? `${rawDetails(`Full API response`, data)}`
      : '';
    renderNotifications();
  } catch (err) {
    // account notifications failed - still show the followed-level updates we have locally
    notifAll = [];
    renderNotifications();
    if (!followNotifs.length) {
      el.style.display = 'block';
      el.className = 'state error';
      el.innerHTML = `Couldn't load notifications (${escapeHtml(errMsg(err))}).`;
    }
  }
}

$('#notifList').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-notif-clear]');
  if (!btn || !clearedNotifIds) return;
  const id = btn.dataset.notifClear;
  if (id.startsWith('f:')) {
    followNotifs = followNotifs.filter(n => `f:${n.id}` !== id);
    saveFollowNotifs();
  } else {
    clearedNotifIds.add(id);
    saveClearedNotifs();
  }
  renderNotifications();
});

$('#notifChips').addEventListener('click', (e) => {
  const c = e.target.closest('[data-chip]');
  if (c) { notifChip = c.dataset.chip; renderNotifications(); }
});

let clearArmed = null; // the first press only arms the button: clearing can't be undone
function disarmClear() {
  clearTimeout(clearArmed); clearArmed = null;
  $('#notifClearAllBtn span').textContent = notifChip ? 'Clear these' : 'Clear all';
}
$('#notifClearAllBtn').addEventListener('click', () => {
  if (!clearedNotifIds) return;
  if (!clearArmed) {
    clearArmed = setTimeout(disarmClear, 4000);
    $('#notifClearAllBtn span').textContent = `Clear ${notifShown.length}? Press again`;
    return;
  }
  const gone = new Set(notifShown);
  gone.forEach(id => { if (!id.startsWith('f:')) clearedNotifIds.add(id); });
  saveClearedNotifs();
  followNotifs = followNotifs.filter(n => !gone.has(`f:${n.id}`));
  saveFollowNotifs();
  renderNotifications();
  showToast('Notifications cleared');
});

window.aredl.onNewNotifications(() => {
  state.notifLoaded = false; // refetch next time the tab is opened
  notifPrefetch = null;
  if ($('#tab-notifications').classList.contains('active')) loadNotifications();
  else bumpNotifBadge(1);
});

// ---------------------------------------------------------------------------
// Submissions (confirmed endpoint: GET /aredl/submissions/@me, auth required)
//
// Field names below are best-effort guesses (unverified shape). Each card's
// background uses the *original level's* video thumbnail (fetched via the
// same getLevelDetail/detailCache used by the Demon List tab), while the
// expanded body embeds the *submitted* video - these are two different
// videos per the user's clarification.
// ---------------------------------------------------------------------------
const SUBMISSION_STATUS_COLORS = {
  pending: '#eab308',
  claimed: '#3b82f6',
  'under consideration': '#fb923c',
  denied: '#f87171', rejected: '#f87171',
  accepted: '#22c55e', approved: '#22c55e',
  'under review': '#a78bfa',
};

function subLevelId(item) {
  return item.level_id ?? (item.level && item.level.level_id) ?? (item.affected_level && item.affected_level.level_id) ?? null;
}
function subLevelName(item) {
  return personName(item.level) || item.level_name || (item.affected_level && item.affected_level.name) || 'Unknown level';
}
function subStatus(item) { return item.status || item.state || 'pending'; }
function subCreated(item) { return item.created_at || item.submitted_at || item.date || null; }
function subUpdated(item) { return item.updated_at || item.last_changed || item.changed_at || subCreated(item); }
function subQueuePosition(item) { return (item._queue ? Pure.queuePosition(item._queue) : null) ?? item.queue_position ?? null; }

let submissionsData = [];
let submissionsSorted = [];

function submissionLevelPosition(item) {
  const levelId = subLevelId(item);
  const level = levelId != null ? levelOf(subMode(item), levelId) : null; // its own list, not the Demon List's
  return level && level.position != null ? level.position : 1e9;
}

const subStatusRank = (item) => (Pure.isWaitingSubmission(subStatus(item)) ? 0 : /accept|approv/i.test(subStatus(item)) ? 2 : 1);
let subChip = '', subLoadRun = 0; // the one status shown ('' = all); the newest load wins
function sortSubmissions(list, mode) {
  const arr = list.slice();
  if (mode === 'submitted') arr.sort((a, b) => new Date(subCreated(b) || 0) - new Date(subCreated(a) || 0));
  else if (mode === 'position') arr.sort((a, b) => (subQueuePosition(a) ?? 1e9) - (subQueuePosition(b) ?? 1e9));
  else if (mode === 'status') arr.sort((a, b) => subStatusRank(a) - subStatusRank(b) || String(subStatus(a)).localeCompare(String(subStatus(b))) || (submissionLevelPosition(a) - submissionLevelPosition(b)));
  else arr.sort((a, b) => new Date(subUpdated(b) || 0) - new Date(subUpdated(a) || 0)); // 'changed' (default)
  return arr;
}

async function loadSubmissions() {
  const el = $('#submissionsState');
  const run = ++subLoadRun;
  if (!state.signedIn) {
    submissionsData = []; submissionsSorted = [];
    $('#submissionsList').innerHTML = ''; $('#subChips').innerHTML = ''; $('#subCount').textContent = '';
    el.style.display = 'block';
    el.textContent = 'Sign in from Settings to see your submissions.';
    return;
  }
  holdUntilLoaded(el);
  el.style.display = 'block';
  el.className = 'state';
  el.innerHTML = '<div class="spinner"></div>Loading…';
  try {
    const wanted = modesFor(tabModes.submissions);
    await Promise.all(wanted.map(ensureLevels)); // names / positions come from the lists
    const parts = await Promise.all(wanted.map(m => window.aredl.getSubmissions(m).then(data => ({ m, data })).catch(error => ({ m, error }))));
    if (run !== subLoadRun) return;
    if (parts.every(x => x.error)) throw parts[0].error; // in the All view one list failing still shows the other
    submissionsData = [];
    parts.forEach(({ m, data }) => {
      if (data === undefined) return;
      const arr = Array.isArray(data) ? data : (data.data || data.submissions || data.items || data.results || []);
      arr.forEach(item => {
        if (item && typeof item === 'object') Object.defineProperty(item, '_mode', { value: m, enumerable: false, configurable: true });
        submissionsData.push(item);
      });
    });
    state.submissionsLoaded = true;
    el.style.display = 'none';
    $('#submissionsRawZone').innerHTML = `${rawDetails(`Full API response (${submissionsData.length.toLocaleString()} submissions)`, submissionsData)}`;
    if (!submissionsData.length) {
      el.style.display = 'block';
      el.textContent = 'No submissions.';
      $('#submissionsList').innerHTML = ''; $('#subChips').innerHTML = ''; $('#subCount').textContent = '';
      return;
    }
    renderSubmissions();
  } catch (err) {
    if (run !== subLoadRun) return;
    el.className = 'state error';
    el.innerHTML = `Couldn't load submissions (${escapeHtml(errMsg(err))}).`;
  }
}

// which list a submission belongs to (it's tagged when loaded; a single-list view knows anyway)
const subMode = (item) => (item && item._mode) || (tabModes.submissions === 'all' ? 'classic' : tabModes.submissions);
function renderSubmissions() {
  const counts = new Map();
  submissionsData.forEach(x => counts.set(String(subStatus(x)), (counts.get(String(subStatus(x))) || 0) + 1));
  if (subChip && !counts.has(subChip)) subChip = '';
  const words = (t) => String(t).replace(/([a-z])([A-Z])/g, '$1 $2');
  const chip = (key, label, color, n) => `<button type="button" class="fav-chip${subChip === key ? ' on' : ''}" data-chip="${escapeHtml(key)}" aria-pressed="${subChip === key}" style="--c:${color}">${key ? '<i class="dot"></i>' : ''}${escapeHtml(label)}<span>${n}</span></button>`;
  $('#subChips').innerHTML = counts.size < 2 ? '' : chip('', 'All', 'var(--accent)', submissionsData.length)
    + [...counts].map(([k, n]) => chip(k, words(k), SUBMISSION_STATUS_COLORS[k.toLowerCase()] || '#8b8b93', n)).join('');
  submissionsSorted = sortSubmissions(submissionsData, $('#submissionsSortBy').value).filter(x => !subChip || String(subStatus(x)) === subChip);
  $('#subCount').textContent = `(${submissionsSorted.length})`;
  state.openSubmissionKey = null; // the list is rebuilt with every card closed
  $('#submissionsList').innerHTML = submissionsSorted.map((item, i) => {
    const name = subLevelName(item);
    const status = subStatus(item);
    const hex = SUBMISSION_STATUS_COLORS[String(status).toLowerCase()] || '#8b8b93';
    const created = subCreated(item);
    const levelId = subLevelId(item);
    const im = subMode(item);
    const listedLevel = levelId != null ? levelOf(im, levelId) : null;
    const positionPrefix = listedLevel && listedLevel.position != null
      ? `<span class="title-pos">#${listedLevel.position}</span><span class="title-divider"></span>`
      : '';
    return `<div class="submission-card" id="sub-${i}" style="--c:${hex}">
      <div class="submission-head" data-toggle-sub="${i}">
        <div class="submission-main">
          <strong>${positionPrefix}${escapeHtml(name)}${listedLevel ? `<button class="icon-tool sub-jump" data-jump="${escapeHtml(String(listedLevel.level_id))}" data-tip="Show in Demon List" aria-label="Show in Demon List"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h12M4 10h12M4 14h7"/></svg></button>` : ''}</strong>
          <div class="submission-meta">
            <span class="tag status-tag">${escapeHtml(String(status).replace(/([a-z])([A-Z])/g, '$1 $2'))}</span>
            ${tabModes.submissions === 'all' && im === 'platformer' ? '<span class="tag">Platformer</span>' : ''}
            ${Pure.isWaitingSubmission(status) ? `<span class="tag" id="seta-${i}">ETA …</span>` : ''}
            ${created ? `<span class="dim-inline">${escapeHtml(new Date(created).toLocaleDateString())} · ${escapeHtml(formatRelativeTime(new Date(created)))}</span>` : ''}
          </div>
          ${/den|reject/i.test(status) && item.reviewer_notes ? `<div class="sub-reason">${escapeHtml(String(item.reviewer_notes))}</div>` : ''}
        </div>
        ${Pure.isWaitingSubmission(status) ? `<div class="sub-queue" id="squeue-${i}"><b>…</b><small>in queue</small></div>` : ''}
        <svg class="sub-chevron" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l5 5 5-5"/></svg>
      </div>
      <div class="collapse" id="sub-collapse-${i}"><div class="collapse-inner"><div class="submission-body" id="sub-body-${i}"></div></div></div>
    </div>`;
  }).join('');

  const waits = submissionsSorted.map((item, i) => {
    attachSubmissionBg(item, i);
    return attachSubmissionQueue(item, i);
  });
  // "Queue position" can only be sorted once the positions have arrived
  const shown = submissionsSorted;
  if ($('#submissionsSortBy').value === 'position') Promise.all(waits).then(() => {
    if (shown === submissionsSorted && sortSubmissions(shown, 'position').some((x, i) => x !== shown[i])) renderSubmissions();
  });
}
$('#subChips').addEventListener('click', (e) => {
  const c = e.target.closest('[data-chip]');
  if (c) { subChip = c.dataset.chip; renderSubmissions(); }
});

// Confirmed endpoint: GET /aredl/submissions/{submissionID}/queue
// The ETA of a submission that is still waiting: the server's own, when its answer has one; otherwise worked out from how fast the place has moved while
// the app watched it (the places are kept per submission in the setting subQueueSamples, which stays on this computer).
let subSamples = null, subSamplesTimer = null;
function saveSubSamples() {
  clearTimeout(subSamplesTimer);
  subSamplesTimer = setTimeout(() => setSetting('subQueueSamples', subSamples), 600);
}
async function attachSubmissionQueue(item, i) {
  const id = item.id ?? item.submission_id ?? item.submissionId;
  const el = document.getElementById(`squeue-${i}`);
  const etaEl = () => document.getElementById(`seta-${i}`);
  if (!Pure.isWaitingSubmission(subStatus(item))) return; // finished ones have no place in the queue
  if (id == null) { el?.remove(); etaEl()?.remove(); return; }
  try {
    const data = item._queue || await window.aredl.getSubmissionQueue(id, subMode(item));
    Object.defineProperty(item, '_queue', { value: data, writable: true, configurable: true });
    if (submissionsSorted[i] !== item) return;
    const pos = Pure.queuePosition(data);
    const el2 = document.getElementById(`squeue-${i}`);
    if (!el2) return;
    if (pos != null) el2.innerHTML = `<b>#${escapeHtml(String(pos))}</b><small>in queue</small>`;
    else el2.remove();
    const eta = etaEl();
    if (!eta) return;
    if (pos == null) { eta.remove(); return; }
    if (!subSamples) subSamples = (appSettings.subQueueSamples && typeof appSettings.subQueueSamples === 'object') ? { ...appSettings.subQueueSamples } : {};
    const key = String(id), now = Date.now();
    subSamples[key] = Pure.addQueueSample(subSamples[key], now, pos);
    const live = new Set(submissionsData.map(x => String(x.id ?? x.submission_id ?? x.submissionId)));
    Object.keys(subSamples).forEach(k => { if (!live.has(k)) delete subSamples[k]; }); // only what is still waiting is kept
    saveSubSamples();
    const server = Pure.serverEta(data, now);
    const ms = server != null ? server : Pure.queueEta(subSamples[key], now);
    if (ms != null) {
      eta.textContent = `ETA ${Pure.formatEta(ms)}`;
      eta.setAttribute('data-tip', server != null ? 'Estimated by AREDL' : 'Estimated from how fast this submission’s place has moved while the app was open');
    } else {
      eta.textContent = 'ETA: measuring';
      eta.setAttribute('data-tip', 'Worked out from how fast the place moves. It needs the place to go down over at least 10 minutes while the app is open, so refresh this list later.');
    }
  } catch {
    document.getElementById(`squeue-${i}`)?.remove();
    etaEl()?.remove();
  }
}

// Lazily resolve each card's background to the *original level's* video
// thumbnail (not the submitted video), reusing the same detail cache the
// Demon List tab uses so a level only gets fetched once either way.
async function attachSubmissionBg(item, i) {
  const levelId = subLevelId(item);
  if (!levelId) return;
  try {
    let detail = detailCache.get(levelId);
    if (!detail) {
      detail = await window.aredl.getLevelDetail(levelId, subMode(item));
      detailCache.set(levelId, detail);
    }
    const css = await bannerPicCss(levelId, async () => vidOfDetail(detail));
    if (!css) return;
    const card = document.getElementById(`sub-${i}`);
    if (card) {
      card.classList.add('has-bg');
      card.style.setProperty('--bg-thumb', css);
    }
  } catch {
    // no original video available - leave the card with its plain background
  }
}

// What the expanded part of a submission shows, from the fields the API gives (anything missing or empty is left out)
function submissionDetailsHtml(item) {
  const lvl = item.level && typeof item.level === 'object' ? item.level : null;
  const by = item.submitted_by && typeof item.submitted_by === 'object' ? item.submitted_by : null;
  const rev = item.reviewer && typeof item.reviewer === 'object' ? item.reviewer : null;
  const words = (t) => { const x = String(t).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim().toLowerCase(); return x.charAt(0).toUpperCase() + x.slice(1); };
  const when = (v) => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? `${escapeHtml(d.toLocaleString())} <small>${escapeHtml(formatRelativeTime(d))}</small>` : ''; };
  const field = (label, value, wide) => (value ? `<div class="stat-plain${wide ? ' wide' : ''}"><div class="stat-label">${escapeHtml(label)}</div><div class="stat-value">${value}</div></div>` : '');
  const link = (url, text) => (/^https?:\/\//i.test(String(url || '')) ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(text)} ↗</a>` : '');

  const fields = [];
  if (lvl) {
    const bits = [];
    if (lvl.position != null) bits.push(`#${escapeHtml(lvl.position)}`);
    if (lvl.points != null) bits.push(`${escapeHtml(formatPoints(lvl.points))} points`);
    fields.push(field('Level', `${escapeHtml(personName(lvl) || '')}${bits.length ? ` <small>${bits.join(' · ')}</small>` : ''}`));
    if (lvl.status) fields.push(field('Level status', escapeHtml(words(lvl.status))));
    if (lvl.level_id != null) fields.push(field('Level ID', escapeHtml(lvl.level_id)));
    if (lvl.two_player) fields.push(field('Players', '2 players'));
    if (lvl.requires_raw_footage) fields.push(field('Raw footage', 'Required for this level'));
  }
  if (by) {
    const name = by.global_name || by.username || '';
    const handle = by.username && by.username !== name ? ` <small>@${escapeHtml(by.username)}</small>` : '';
    fields.push(field('Submitted by', `${by.country != null ? countryFlagHtml(by.country, 16) : ''}${escapeHtml(name)}${handle}`));
  }
  fields.push(field('Status', escapeHtml(words(subStatus(item)))));
  if (item.mobile != null) fields.push(field('Platform', item.mobile ? 'Mobile' : 'PC'));
  if (item.mod_menu) fields.push(field('Mod menu', escapeHtml(item.mod_menu)));
  if (item.custom_copy_id != null && item.custom_copy_id !== '') fields.push(field('Custom copy ID', escapeHtml(item.custom_copy_id)));
  const prioAt = item.priority_at ? new Date(item.priority_at) : null;
  if (item.priority) fields.push(field('Priority', `Yes${prioAt && !isNaN(prioAt) ? ` <small>since ${escapeHtml(prioAt.toLocaleDateString())}</small>` : ''}`));
  if (item.locked) fields.push(field('Locked', 'Yes <small>cannot be edited</small>'));
  const hiddenRev = !rev || rev.id === '00000000-0000-0000-0000-000000000000' || rev.username === 'Hidden user';
  if (!hiddenRev) fields.push(field('Reviewed by', escapeHtml(personName(rev) || '')));
  fields.push(field('Raw footage link', link(item.raw_url, 'Open')));
  fields.push(field('Submitted', when(subCreated(item))));
  if (subUpdated(item) && subUpdated(item) !== subCreated(item)) fields.push(field('Last changed', when(subUpdated(item))));

  const note = (label, text) => (text && String(text).trim() ? field(label, escapeHtml(String(text).trim()), true).replace('class="stat-value"', 'class="stat-value sub-note"') : '');
  const notes = note('Submitter’s notes', item.user_notes) + note('Reviewer’s notes', item.reviewer_notes);
  return `<div class="section-label">Details</div><div class="stat-plain-grid sub-details">${fields.join('')}${notes}</div>`;
}

function loadSubmissionBody(i, opts = {}) {
  const item = submissionsSorted[i];
  const body = document.getElementById(`sub-body-${i}`);
  if (!body || !item) return;
  if (body.dataset.loaded && !opts.autoplay) {
    // already built - just make sure its video has a player again
    const again = body.querySelector('.video-slot');
    if (again && again._ctx) dockPlay({ vid: again.dataset.vid, slot: again, title: again._ctx.title, onReturn: again._ctx.onReturn });
    return;
  }
  body.dataset.loaded = '1';

  const video = findYoutubeUrl(item);
  const vid = video ? youtubeThumbId(video) : null;
  let html = '';
  if (video) {
    html += `<div class="section-label">Submitted video</div>`;
    html += vid
      ? slotHtml(vid)
      : `<a class="video-fallback" href="${escapeHtml(video)}" target="_blank" rel="noopener">▶ Watch on YouTube ↗</a>`;
  } else {
    html += `<div class="dim">No video found on this submission.</div>`;
  }

  html += submissionDetailsHtml(item);
  html += `${rawDetails(`Full submission data`, item)}`;
  body.innerHTML = html;

  const slot = body.querySelector('.video-slot');
  if (slot) {
    const title = subLevelName(item);
    const onReturn = () => { // found again by the submission itself: sorting or filtering may have moved it
      showTab('submissions');
      if (!submissionsSorted.includes(item)) { subChip = ''; renderSubmissions(); }
      const j = submissionsSorted.indexOf(item);
      if (j >= 0) { setOpenSubmission(j); document.getElementById(`sub-${j}`)?.scrollIntoView({ block: 'center' }); }
    };
    dockPlay({ vid: slot.dataset.vid, slot, title, onReturn, autoplay: !!opts.autoplay });
  }
}

document.addEventListener('click', (e) => {
  if (e.target.closest('[data-jump]')) return; // the jump button inside a submission shouldn't also open it
  const head = e.target.closest('[data-toggle-sub]');
  if (!head) return;
  const i = Number(head.dataset.toggleSub);
  const card = document.getElementById(`sub-${i}`);
  if (!card) return;
  setOpenSubmission(card.classList.contains('open') ? null : i);
});

$('#submissionsSortBy').addEventListener('change', () => {
  if (state.submissionsLoaded) renderSubmissions();
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Animated dropdowns. Native <select> popups can't be animated, so each select
// is kept (it still holds the value and fires "change") but is shown through a
// button + menu that expands and contracts.
// ---------------------------------------------------------------------------
function enhanceSelect(sel) {
  if (sel.dataset.dd) return;
  sel.dataset.dd = '1';
  const wrap = document.createElement('div');
  wrap.className = 'dd';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'dd-btn';
  btn.innerHTML = '<span class="dd-label"></span><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l5 5 5-5"/></svg>';
  sel.parentNode.insertBefore(wrap, sel);
  wrap.appendChild(btn);
  wrap.appendChild(sel);
  sel.style.display = 'none';

  const label = btn.querySelector('.dd-label');
  const dotFor = (o) => (o && o.dataset.color ? `<i class="dd-dot" style="background:${escapeHtml(o.dataset.color)}"></i>` : '');
  const refresh = () => { const o = sel.options[sel.selectedIndex]; label.innerHTML = dotFor(o) + escapeHtml(o ? o.textContent : ''); };
  // setting select.value from code should update the button too
  const desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  Object.defineProperty(sel, 'value', { configurable: true, get() { return desc.get.call(sel); }, set(v) { desc.set.call(sel, v); refresh(); } });
  new MutationObserver(refresh).observe(sel, { childList: true, subtree: true, characterData: true });
  sel.addEventListener('change', refresh);
  refresh();

  let menu = null;
  const outside = (e) => { if (menu && !menu.contains(e.target) && !btn.contains(e.target)) close(); };
  function close() {
    if (!menu) return;
    const m = menu;
    menu = null;
    btn.classList.remove('open');
    m.classList.add('closing');
    setTimeout(() => m.remove(), 140);
    document.removeEventListener('mousedown', outside, true);
    window.removeEventListener('blur', close);
    window.removeEventListener('resize', close);
  }
  function open() {
    menu = document.createElement('div');
    menu.className = 'dd-menu';
    [...sel.options].forEach(o => {
      if (o.hidden) return;
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'dd-item' + (o.value === sel.value ? ' selected' : '') + (o.disabled ? ' disabled' : '');
      item.textContent = o.textContent;
      if (o.disabled) { item.setAttribute('aria-disabled', 'true'); item.tabIndex = -1; menu.appendChild(item); return; } // greyed out, not pickable
      if (o.dataset.color) { item.classList.add('colored'); item.style.setProperty('--c', o.dataset.color); }
      item.addEventListener('click', () => {
        sel.value = o.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        close();
      });
      menu.appendChild(item);
    });
    document.body.appendChild(menu);
    const r = btn.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight, PAD = 10;
    menu.style.minWidth = r.width + 'px';
    menu.style.maxWidth = (vw - 2 * PAD) + 'px';
    menu.style.maxHeight = (vh - 2 * PAD) + 'px';
    let mr = { width: menu.offsetWidth, height: menu.offsetHeight }; // layout size - getBoundingClientRect would be scaled by the opening animation
    const spaceBelow = vh - r.bottom - PAD - 6, spaceAbove = r.top - PAD - 6;
    const flip = mr.height > spaceBelow && spaceAbove > spaceBelow;
    menu.style.maxHeight = Math.max(120, Math.min(vh - 2 * PAD, flip ? spaceAbove : spaceBelow)) + 'px';
    mr = { width: menu.offsetWidth, height: menu.offsetHeight };
    const left = Math.min(Math.max(r.left, PAD), Math.max(PAD, vw - mr.width - PAD));
    const top = flip ? r.top - mr.height - 6 : r.bottom + 6;
    menu.style.left = left + 'px';
    menu.style.top = Math.min(Math.max(top, PAD), Math.max(PAD, vh - mr.height - PAD)) + 'px';
    menu.classList.toggle('up', flip);
    btn.classList.add('open');
    menu.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
    document.addEventListener('mousedown', outside, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
  }
  btn.addEventListener('click', () => (menu ? close() : open()));
  btn.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
}
// ---- Classic / Platformer dropdowns (every one starts on Classic) ----
const modeHandlers = {}; // page -> what to do when its dropdown changes
function addModeSelect(tab, onChange, { all = false } = {}) {
  const row = document.querySelector(`#tab-${tab} .tab-title-row`);
  if (!row) return null;
  let actions = row.querySelector('.title-actions');
  if (!actions) { // a header with a lone button: wrap it so the dropdown can sit beside it
    actions = document.createElement('div');
    actions.className = 'title-actions';
    [...row.children].filter(c => c.tagName !== 'H2').forEach(c => actions.appendChild(c));
    row.appendChild(actions);
  }
  const sel = document.createElement('select');
  sel.className = 'mode-select';
  sel.id = `${tab}Mode`;
  sel.setAttribute('aria-label', 'Which list');
  sel.innerHTML = `${all ? '<option value="all">All</option>' : ''}<option value="classic">Classic</option><option value="platformer">Platformer</option>`;
  sel.value = tabModes[tab];
  actions.insertBefore(sel, actions.firstChild);
  modeHandlers[tab] = onChange;
  sel.addEventListener('change', () => setTabMode(tab, sel.value));
  return sel;
}
// Change a page's list (from its dropdown, or from back / forward).
function setTabMode(tab, mode, { push = true, quiet = false } = {}) {
  tabModes[tab] = mode;
  const sel = document.getElementById(`${tab}Mode`);
  if (sel && sel.value !== mode) sel.value = mode;
  if (!quiet && modeHandlers[tab]) modeHandlers[tab](mode);
  if (push) pushNavState(); // so Back returns to the list you had before
}
const modesFor = (mode) => (mode === 'all' ? MODES : [mode]);
// draw now, and again once that list's levels have arrived (names / positions come from them)
const withLevels = (mode, draw) => { draw(); if (!modeStore[mode].loaded) ensureLevels(mode).then(draw); };
addModeSelect('favourites', (m) => modesFor(m).forEach(x => withLevels(x, renderFavourites)), { all: true });
addModeSelect('followed', (m) => withLevels(m, renderFollowed));
addModeSelect('personal', (m) => withLevels(m, renderPersonal));
addModeSelect('submissions', (m) => { state.submissionsLoaded = false; modesFor(m).forEach(ensureLevels); loadSubmissions(); }, { all: true });
addModeSelect('changelog', () => loadChangelog(true));
addModeSelect('profile', () => profileModeChanged());
addModeSelect('leaderboard', () => { lbState.data = null; loadLeaderboard(1); });
{ // Players / Countries, next to the Classic / Platformer one
  const first = $('#leaderboardMode');
  const board = document.createElement('select');
  board.className = 'mode-select';
  board.id = 'lbBoard';
  board.setAttribute('aria-label', 'Which leaderboard');
  board.innerHTML = '<option value="players">Players</option><option value="countries">Countries</option>';
  first.after(board);
  board.addEventListener('change', () => setLbBoard(board.value));
  const order = document.createElement('select'); // how the players are sorted (not used by the countries board)
  order.className = 'mode-select';
  order.id = 'lbOrder';
  order.setAttribute('aria-label', 'Sort the leaderboard by');
  order.innerHTML = Pure.LB_ORDERS.map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
  order.value = lbState.order;
  board.after(order);
  order.addEventListener('change', () => setLbView({ order: order.value }));
}

document.querySelectorAll('select').forEach(enhanceSelect);
// a dropdown made later (a chart's period choice, a window, a list) gets the same custom look as the ones above
new MutationObserver((muts) => {
  for (const m of muts) m.addedNodes.forEach(n => {
    if (n.nodeType !== 1) return;
    if (n.matches('select:not([data-dd])')) enhanceSelect(n);
    n.querySelectorAll('select:not([data-dd])').forEach(enhanceSelect);
  });
}).observe(document.body, { childList: true, subtree: true });

// ---------------------------------------------------------------------------
// Sliders: a filled rail, a round handle, a value bubble while you hover/drag, and
// - when there are only a few steps (like 0-1-2) - a dot for every step. A slider with a
// data-default gets a small mark where the default sits.
// ---------------------------------------------------------------------------
function enhanceSlider(inp) {
  if (inp.dataset.sl) return;
  inp.dataset.sl = '1';
  inp.removeAttribute('list');
  const wrap = document.createElement('div');
  wrap.className = 'slider';
  inp.parentNode.insertBefore(wrap, inp);
  // rail = the line the handle's centre travels along; the visible track pokes out past both ends
  const rail = document.createElement('div');
  rail.className = 'slider-rail';
  rail.innerHTML = '<div class="slider-track"></div><div class="slider-fill"></div>';
  const fill = rail.querySelector('.slider-fill');
  const bubble = document.createElement('div');
  bubble.className = 'slider-bubble';
  wrap.appendChild(rail);
  wrap.appendChild(inp);
  wrap.appendChild(bubble);

  const min = Number(inp.min) || 0, max = Number(inp.max) || 100, step = Number(inp.step) || 1;
  const steps = Math.round((max - min) / step);
  const few = steps <= 6; // few options: a dot and a label at every step
  const dots = [], ticks = [];
  if (few) {
    wrap.classList.add('has-ticks');
    for (let i = 0; i <= steps; i++) {
      const d = document.createElement('i');
      d.className = 'slider-dot';
      d.style.left = (i / steps * 100) + '%';
      rail.appendChild(d);
      dots.push(d);
      const t = document.createElement('span');
      t.className = 'slider-tick';
      t.style.left = `calc(11px + (100% - 22px) * ${i / steps})`;
      t.textContent = String(min + i * step);
      wrap.appendChild(t);
      ticks.push(t);
    }
  }
  const mark = document.createElement('i');
  mark.className = 'slider-default';
  mark.dataset.tip = 'Default';
  rail.appendChild(mark);

  const refresh = () => {
    const val = Number(inp.value);
    const pct = (val - min) / (max - min);
    fill.style.width = `calc(8px + ${pct * 100}%)`;
    dots.forEach((d, i) => d.classList.toggle('on', i / steps <= pct + 1e-6));
    ticks.forEach((t, i) => t.classList.toggle('on', Math.abs(i / steps - pct) < 1e-6));
    bubble.textContent = inp.value + (inp.dataset.suffix || '');
    bubble.style.left = `calc(11px + (100% - 22px) * ${pct})`;
    bubble.style.display = few ? 'none' : '';
    const def = inp.dataset.default;
    mark.style.display = def !== undefined && def !== '' ? 'block' : 'none';
    if (mark.style.display === 'block') mark.style.left = ((Number(def) - min) / (max - min) * 100) + '%';
    wrap.classList.toggle('disabled', inp.disabled);
    // the value pill keeps a fixed size; sitting on the default just tones it down (the mark on the slider shows where it is)
    const out = inp.closest('.slider-wrap') && inp.closest('.slider-wrap').querySelector('output');
    if (out) out.classList.toggle('is-default', def !== undefined && def !== '' && Number(inp.value) === Number(def));
  };
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  Object.defineProperty(inp, 'value', { configurable: true, get() { return desc.get.call(inp); }, set(v) { desc.set.call(inp, v); refresh(); } });
  inp.addEventListener('input', refresh);
  inp.addEventListener('pointerdown', () => wrap.classList.add('dragging'));
  window.addEventListener('pointerup', () => wrap.classList.remove('dragging'));
  new MutationObserver(refresh).observe(inp, { attributes: true, attributeFilter: ['disabled', 'data-default'] });
  inp._refresh = refresh;
  refresh();
}
document.querySelectorAll('input[type=range]').forEach(enhanceSlider);

// ---------------------------------------------------------------------------
// Tooltips. Any element's `title` attribute is turned into data-tip (the browser's
// own grey tooltip never appears) and shown in a themed bubble after a short hover.
// ---------------------------------------------------------------------------
(function initTooltips() {
  const tip = document.createElement('div');
  tip.id = 'tip';
  document.body.appendChild(tip);
  const convert = (root) => {
    if (!root || root.nodeType !== 1) return;
    const fix = (el) => { const t = el.getAttribute('title'); if (t != null) { if (t) el.dataset.tip = t; el.removeAttribute('title'); } };
    fix(root);
    root.querySelectorAll('[title]').forEach(fix);
  };
  convert(document.body);
  new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'attributes') convert(m.target);
      else m.addedNodes.forEach(convert);
    }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] });

  let target = null, timer = null;
  const hide = () => { clearTimeout(timer); target = null; tip.classList.remove('show'); };
  const show = (el) => {
    const text = el.dataset.tip;
    if (!text || !el.isConnected || (typeof navDrag !== 'undefined' && navDrag.item)) return; // none while a tab is being dragged
    tip.textContent = text;
    tip.style.maxWidth = '280px';
    tip.classList.add('show');
    const r = el.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    let left = r.left + r.width / 2 - tr.width / 2;
    left = Math.min(Math.max(left, 8), window.innerWidth - tr.width - 8);
    let top = r.bottom + 8;
    if (top + tr.height > window.innerHeight - 8) top = r.top - tr.height - 8;
    tip.style.left = left + 'px';
    tip.style.top = Math.max(8, top) + 'px';
  };
  document.addEventListener('mouseover', (e) => {
    if (typeof navDrag !== 'undefined' && navDrag.item) { hide(); return; }
    const el = e.target.closest && e.target.closest('[data-tip]');
    if (el === target) return;
    hide();
    if (!el || e.target.closest('a[data-jump]')) return; // a level name has its own preview: no tip over it
    target = el;
    timer = setTimeout(() => show(el), 350);
  });
  document.addEventListener('mousedown', hide, true);
  document.addEventListener('scroll', hide, true);
  window.addEventListener('blur', hide);
})();

// ---- a loading wheel on a button that is working in the background ----
// A button that is disabled while something runs (its label ends in “…”, or it is marked data-busy / data-wheel) shows a small wheel until it is
// enabled again. One watcher covers every button, so a new one only has to disable itself (and say “Loading…”, or set data-busy).
function btnWheel(btn, on) {
  const w = btn.querySelector(':scope > .btn-wheel');
  if (on && !w) { const s = document.createElement('span'); s.className = 'wheel btn-wheel'; s.setAttribute('aria-hidden', 'true'); btn.prepend(s); }
  else if (!on && w) w.remove();
}
(function watchBusyButtons() {
  const sync = (b) => btnWheel(b, b.dataset.wheel === '1' || (b.disabled && b.dataset.off !== '1' && (b.dataset.busy === '1' || /…\s*$/.test(b.textContent))));
  const owner = (n) => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return e && e.closest ? e.closest('button.btn') : null; };
  new MutationObserver((muts) => { const seen = new Set(); for (const m of muts) { const b = owner(m.target); if (b && !seen.has(b)) { seen.add(b); sync(b); } } })
    .observe(document.body, { subtree: true, attributes: true, attributeFilter: ['disabled', 'data-busy', 'data-wheel', 'data-off'], childList: true, characterData: true });
})();

// ---- the title bar's icon and "logged in" text: shown or hidden. While reordering tabs each gets an on/off switch. ----
function applyTitlebarToggles() {
  document.body.classList.toggle('tb-hide-icon', appSettings.tbShowIcon === false);
  document.body.classList.toggle('tb-hide-status', appSettings.tbShowStatus === false);
  document.querySelectorAll('.tb-switch').forEach(sw => { sw.querySelector('input').checked = appSettings[sw.dataset.tb === 'icon' ? 'tbShowIcon' : 'tbShowStatus'] !== false; });
}
(function titlebarSwitches() {
  const inner = document.querySelector('.titlebar-inner');
  const mk = (which, label, before) => { // the app's own toggle: a checkbox in a label, as in Settings
    const l = document.createElement('label');
    l.className = 'checkbox-wrap tb-switch'; l.dataset.tb = which;
    l.innerHTML = `<input type="checkbox"> ${label}`;
    l.querySelector('input').addEventListener('change', (e) => { setSetting(which === 'icon' ? 'tbShowIcon' : 'tbShowStatus', e.target.checked); applyTitlebarToggles(); });
    l.addEventListener('click', (e) => e.stopPropagation());
    inner.insertBefore(l, before);
  };
  mk('icon', 'Logo and name', document.querySelector('.titlebar-icon'));
  mk('status', 'Logged in', document.getElementById('topStatus'));
})();

(async function init() {
  await initSettings();
  applyTitlebarToggles();
  if (appSettings.startTab && appSettings.startTab !== 'list') showTab(appSettings.startTab);
  await refreshAuthStatus();
  window.appBooted = true; // settings are loaded: tour.js (loaded after this file) starts the first-open tour from this signal
  window.dispatchEvent(new Event('aredl:ready'));
  await loadLevels();
  startFollowing();
  // the platformer list loads quietly in the background, so favourites / personal list / notifications can use it
  ensureLevels('platformer').then(() => { renderFavourites(); renderFollowed(); renderPersonal(); });
})();

loadFavourites();

// ---- Bulk actions on the selected levels (the level range panel) ----
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-multi-act]');
  if (!b || multiOrder.length < 2) return;
  const levels = multiOrder.filter(l => l.level_id != null);
  const act = b.dataset.multiAct;
  if (act === 'queue') { fx.queueAdd(levels); return; }
  if (act === 'list') { const r = b.getBoundingClientRect(); fx.bulkAddToList(levels, r.left, r.bottom + 6); return; }
  if (act === 'fav') {
    const missing = levels.filter(l => !isFavourite(l.level_id));
    if (!missing.length) { showToast('All of them are already favourites'); return; }
    state.favourites = [...state.favourites, ...missing.map(l => ({ level_id: l.level_id, name: l.name, label: 'favourited', mode: modeOfLevel(l) }))];
    missing.forEach(l => document.querySelectorAll(`.list-row[data-level-id="${CSS.escape(String(l.level_id))}"]`).forEach(r => setRowFlag(r, 'favourite', true)));
    renderFavourites();
    showToast(`Added ${missing.length} to favourites`);
    try { await window.aredl.setFavourites(state.favourites); } catch (err) { showToast(`Couldn't save favourites: ${errMsg(err)}`); }
    return;
  }
  if (act === 'follow') {
    await loadFollowStores();
    const missing = levels.filter(l => !isFollowing(l.level_id));
    if (!missing.length) { showToast('You already follow all of them'); return; }
    if (missing.length > 10 && !(await fx.confirm({ title: `Follow ${missing.length} levels?`, body: 'Each level is checked for its latest change first, so this takes a moment.', confirmLabel: 'Follow all' }))) return;
    b.disabled = true;
    for (const l of missing) await toggleFollow(l); // one after another, so the requests stay gentle
    b.disabled = false;
    showToast(`Following ${missing.length} more level${missing.length === 1 ? '' : 's'}`);
  }
});
