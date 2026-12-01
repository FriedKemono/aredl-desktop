// Small pure functions with no access to the page or to Electron, shared by the app (window.Pure), main.js (require) and the tests (tests/).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Pure = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // The most requests in `list` (entries with a status) that went through (not 429) inside any 60 seconds. `ts` turns an entry into milliseconds.
  function peakPerMinute(list, ts) {
    const times = list.filter(e => e.status !== 429).map(ts).filter(Number.isFinite).sort((a, b) => a - b);
    let best = 0, lo = 0;
    for (let i = 0; i < times.length; i++) { while (times[i] - times[lo] > 60000) lo++; best = Math.max(best, i - lo + 1); }
    return best;
  }

  // ---- Global key: "Mod+Alt+Shift+key" (the form the app saves keys in) -> an Electron accelerator, or null when it can't be a global key ----
  const NAMED_KEYS = { arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left', arrowright: 'Right', ' ': 'Space', enter: 'Enter', tab: 'Tab', backspace: 'Backspace', delete: 'Delete', insert: 'Insert', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown' };
  function toAccelerator(spec) {
    const m = /^((?:(?:Mod|Alt|Shift)\+)*)(.+)$/.exec(String(spec || ''));
    if (!m) return null;
    const mod = m[1].includes('Mod'), alt = m[1].includes('Alt'), shift = m[1].includes('Shift');
    if (!mod && !alt) return null; // a key for the whole computer needs Ctrl / Cmd or Alt, so it never takes over typing
    let key = m[2];
    if (key === '+') key = 'Plus';
    else if (NAMED_KEYS[key.toLowerCase()]) key = NAMED_KEYS[key.toLowerCase()];
    else if (/^f([1-9]|1\d|2[0-4])$/i.test(key)) key = key.toUpperCase();
    else if (/^[A-Za-z0-9]$/.test(key)) key = key.toUpperCase();
    else if (!/^[`\-=\[\];',./\\]$/.test(key)) return null;
    return [mod ? 'CommandOrControl' : '', alt ? 'Alt' : '', shift ? 'Shift' : '', key].filter(Boolean).join('+');
  }

  // ---- Command palette window ----
  // Where it goes on a display (`wa`: its work area): centred across it, a little below the top, and always inside it.
  function palettePlacement(wa, w, h) {
    const x = Math.round(wa.x + (wa.width - w) / 2);
    const y = Math.round(wa.y + wa.height * 0.14);
    return { x: Math.max(wa.x, Math.min(x, wa.x + wa.width - w)), y: Math.max(wa.y, Math.min(y, wa.y + wa.height - h)) };
  }
  // The player that moves to the floating player when the app is minimised: one playing on its page. One that was closed with "keep playing" stays closed.
  function pickAwayDock(docks) {
    return docks.find(d => d.mode !== 'corner' && !d.userHidden && d.isPlaying()) || null;
  }

  // ---- Desktop notifications ----
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  // Levels in `levels` that were not in the earlier list of ids (an array or Set of ids).
  function newLevelsFrom(prevIds, levels) {
    const seen = prevIds instanceof Set ? prevIds : new Set((prevIds || []).map(String));
    return (levels || []).filter(l => l && l.id != null && !seen.has(String(l.id)));
  }
  function describeNewLevels(levels, mode) {
    const n = levels.length;
    const shown = levels.slice(0, 3).map(l => `${l.name || 'A level'}${l.position != null ? ` (#${l.position})` : ''}`);
    return {
      title: `${plural(n, 'new ' + (mode === 'platformer' ? 'platformer level' : 'level'), 'new ' + (mode === 'platformer' ? 'platformer levels' : 'levels'))} on the list`,
      body: shown.join(', ') + (n > shown.length ? `, and ${n - shown.length} more` : ''),
    };
  }
  // The updates on followed levels found by one check ({ level_name, text }) as one notification.
  function describeFollowNotices(items) {
    if (items.length === 1) return { title: items[0].level_name || 'Followed level', body: items[0].text || '' };
    return {
      title: `${items.length} updates on followed levels`,
      body: items.slice(0, 3).map(i => `${i.level_name || 'Level'}: ${i.text || ''}`).join('\n') + (items.length > 3 ? `\nand ${items.length - 3} more` : ''),
    };
  }

  // ---- Update notice: the release notes of an update (the GitHub release's text: markdown, or the HTML made from it) as a heading and entries ----
  const stripTags = (s) => String(s).replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;/g, "'").replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  function splitEntry(text) {
    const m = /^(.+?)\s*\((New|Improved|Fixed)\)\s*(.*)$/i.exec(text);
    return m ? { title: m[1].trim(), kind: m[2].toLowerCase(), text: m[3].trim() } : { title: '', kind: '', text: text.trim() };
  }
  function parseReleaseNotes(raw) {
    const s = Array.isArray(raw) ? raw.map(n => (n && n.note) || n || '').join('\n') : String(raw || '');
    const items = [];
    if (/<li[\s>]/i.test(s)) {
      for (const m of s.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) { const t = stripTags(m[1]); if (t) items.push(splitEntry(t)); }
    } else {
      for (const line of s.split(/\r?\n/)) { const m = /^\s*[-*]\s+(.*)$/.exec(line); if (m && stripTags(m[1])) items.push(splitEntry(stripTags(m[1]))); }
    }
    const h = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(s) || /(?:^|\n)\s*#{1,3}\s*(.+)/.exec(s);
    return { heading: h ? stripTags(h[1]) : '', items, plain: stripTags(s).slice(0, 900) };
  }

  return { peakPerMinute, palettePlacement, pickAwayDock, toAccelerator, newLevelsFrom, describeNewLevels, describeFollowNotices, parseReleaseNotes };
});
