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
    const out = {
      title: `${plural(n, 'new ' + (mode === 'platformer' ? 'platformer level' : 'level'), 'new ' + (mode === 'platformer' ? 'platformer levels' : 'levels'))} on the list`,
      body: shown.join(', ') + (n > shown.length ? `, and ${n - shown.length} more` : ''),
    };
    if (n === 1 && levels[0].level_id != null) { out.levelId = levels[0].level_id; out.mode = mode === 'platformer' ? 'platformer' : 'classic'; } // one level: a click opens it
    return out;
  }
  // The updates on followed levels found by one check ({ level_name, text }) as one notification.
  function describeFollowNotices(items) {
    const sameLevel = items.length > 0 && items.every(i => i.level_id != null && String(i.level_id) === String(items[0].level_id));
    const out = items.length === 1
      ? { title: items[0].level_name || 'Followed level', body: items[0].text || '' }
      : {
        title: `${items.length} updates on followed levels`,
        body: items.slice(0, 3).map(i => `${i.level_name || 'Level'}: ${i.text || ''}`).join('\n') + (items.length > 3 ? `\nand ${items.length - 3} more` : ''),
      };
    if (sameLevel) { out.levelId = items[0].level_id; out.mode = items[0].mode === 'platformer' ? 'platformer' : 'classic'; } // all about one level: a click opens it
    return out;
  }
  // Notifications that came close together ({ title, body, tab, refresh, levelId, mode }) as one.
  function groupNotifications(list) {
    if (list.length === 1) return list[0];
    const tabs = new Set(list.map(n => n.tab || ''));
    return {
      title: `${list.length} notifications`,
      body: list.slice(0, 3).map(n => n.title).join('\n') + (list.length > 3 ? `\nand ${list.length - 3} more` : ''),
      tab: tabs.size === 1 && [...tabs][0] ? [...tabs][0] : null,
      refresh: list.some(n => n.refresh),
    };
  }

  // The buttons that can sit beside a level's name (app.js LEVEL_TOOLS has their icons and texts); the setting hiddenTools lists the ones switched off.
  const LEVEL_TOOL_IDS = ['follow', 'picture', 'card', 'queue', 'copy', 'open', 'youtube', 'song', 'list'];

  // The options of the cards (level, profile, list and recap). Anything missing or wrong falls back to its default, so a half-written value from a sync file is safe.
  const CARD_FORMATS = ['wide', 'square', 'portrait'];
  const CARD_PICTURES = ['level', 'youtube']; // the backdrop: the level’s own picture (AREDL’s, else its video’s) or its YouTube thumbnail
  const CARD_RANGES = { blur: { min: 0, max: 40 }, shade: { min: 0, max: 100 } }; // blur: px on a 1600 px wide card; shade: how dark the picture is made (50 = as before)
  const CARD_BLUR = CARD_RANGES.blur;
  // the card's theme colour: the app's, one taken from the picture, the level's difficulty colour (level cards), a fixed one, or one of the person's own
  const CARD_PRESETS = { red: '#ef4444', orange: '#ff6f00', yellow: '#facc15', green: '#4ade80', cyan: '#22d3ee', blue: '#3b82f6', purple: '#a855f7', pink: '#ec4899' };
  const CARD_COLOURS = ['app', 'level', ...Object.keys(CARD_PRESETS), 'custom'];
  const CARD_COLOURS_LEVEL = ['app', 'level', 'difficulty', ...Object.keys(CARD_PRESETS), 'custom'];       // the blur of the backdrop picture, in px on a 1600 px wide card
  const CARD_KINDS = {
    level: {
      defaults: { format: 'wide', colour: 'app', completion: 'done', picture: true, pictureSource: 'level', blur: 0, shade: 50, glow: true, frame: false, customColour: '#ff6f00', position: true, difficulty: true, points: true, enjoyment: true, levelId: true, nlw: true, gddl: true, song: false, tags: true, publisher: true, verifiers: false, link: false, brand: true },
      choices: { format: CARD_FORMATS, colour: CARD_COLOURS_LEVEL, pictureSource: CARD_PICTURES, completion: ['off', 'done', 'both'] },
    },
    profile: {
      defaults: { format: 'wide', colour: 'app', picture: true, pictureSource: 'level', blur: 0, shade: 50, glow: true, frame: false, customColour: '#ff6f00', avatar: true, flag: true, rank: true, points: true, completions: true, created: true, packs: false, hardest: true, topLevels: true, brand: true },
      choices: { format: CARD_FORMATS, colour: CARD_COLOURS, pictureSource: CARD_PICTURES },
    },
    list: {
      defaults: { format: 'wide', colour: 'app', completion: 'off', picture: true, pictureSource: 'level', blur: 0, shade: 50, glow: true, frame: false, customColour: '#ff6f00', positions: true, points: true, summary: true, brand: true },
      choices: { format: CARD_FORMATS, colour: CARD_COLOURS, pictureSource: CARD_PICTURES, completion: ['off', 'done'] },
    },
    recap: {
      defaults: { format: 'wide', colour: 'app', picture: true, pictureSource: 'level', blur: 0, shade: 50, glow: true, frame: false, customColour: '#ff6f00', chart: true, points: true, hardest: true, attempts: true, busiest: true, dates: false, brand: true },
      choices: { format: CARD_FORMATS, colour: CARD_COLOURS, pictureSource: CARD_PICTURES },
    },
  };
  const CARD_DEFAULTS = CARD_KINDS.level.defaults;
  function cleanCardOptions(v, kind) {
    const spec = CARD_KINDS[kind || 'level'] || CARD_KINDS.level;
    const out = Object.assign({}, spec.defaults);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
    for (const k of Object.keys(spec.defaults)) {
      if (spec.choices[k]) { if (spec.choices[k].includes(v[k])) out[k] = v[k]; }
      else if (CARD_RANGES[k]) { const n = v[k]; if (typeof n === 'number' && Number.isFinite(n)) out[k] = Math.min(CARD_RANGES[k].max, Math.max(CARD_RANGES[k].min, Math.round(n))); }
      else if (k === 'customColour') { if (typeof v[k] === 'string' && /^#[0-9a-f]{6}$/i.test(v[k])) out[k] = v[k].toLowerCase(); }
      else if (typeof v[k] === 'boolean') out[k] = v[k];
    }
    return out;
  }
  // Cuts `text` into at most `maxLines` lines no wider than `width`; `measure(text)` gives a width. When words are left over, the last line ends in an ellipsis.
  function wrapLines(text, width, measure, maxLines) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let i = 0;
    while (i < words.length && lines.length < maxLines) {
      let line = words[i++];
      while (i < words.length && measure(line + ' ' + words[i]) <= width) line += ' ' + words[i++];
      lines.push(line);
    }
    const cut = (t) => { // too wide: shorten it and end with an ellipsis
      if (measure(t) <= width) return t;
      let x = t; while (x.length > 1 && measure(x + '…') > width) x = x.slice(0, -1);
      return x.trimEnd() + '…';
    };
    const rest = words.slice(i).join(' ');
    return lines.map((l, k) => cut(k === lines.length - 1 && rest ? l + ' ' + rest : l));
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

  // ---- GD level details: the game server's level reply (getGJLevels21) -> the few facts the level panel shows ----
  // The reply is "levels#creators#songs#page#hash"; a level is "key:value:key:value…" (1 id, 3 description in base64, 10 downloads, 14 likes, 15 length 0-5,
  // 18 stars, 19 feature score, 42 epic rating 0-3, 45 objects). Key 45 stops counting at 65535 in the reply, so that figure means "at least".
  const GD_LENGTHS = ['Tiny', 'Short', 'Medium', 'Long', 'XL', 'Platformer'];
  const GD_OBJECT_CAP = 65535;
  // rate type -> its name and the colour of its outline (difficulty colours are data, so they are fixed)
  const GD_RATES = {
    rated:     { label: 'Rated',     color: '#94a3b8' },
    featured:  { label: 'Featured',  color: '#facc15' },
    epic:      { label: 'Epic',      color: '#f97316' },
    legendary: { label: 'Legendary', color: '#c084fc' },
    mythic:    { label: 'Mythic',    color: '#38bdf8' },
  };
  function gdRateOf(info) {
    const epic = Number(info && info.epic) || 0;
    if (epic >= 3) return 'mythic';
    if (epic === 2) return 'legendary';
    if (epic === 1) return 'epic';
    if ((Number(info && info.feature) || 0) > 0) return 'featured';
    if ((Number(info && info.stars) || 0) > 0) return 'rated';
    return null; // not rated
  }
  function gdDescription(b64) {
    try {
      const s = String(b64 || '').replace(/-/g, '+').replace(/_/g, '/');
      const text = typeof Buffer !== 'undefined' ? Buffer.from(s, 'base64').toString('utf8') : decodeURIComponent(escape(atob(s)));
      return text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, 300);
    } catch { return ''; }
  }
  function parseGdLevel(text, wantedId) {
    const first = String(text || '').split('#')[0].split('|')[0];
    if (!first || first.startsWith('-')) return null;
    const parts = first.split(':'), map = {};
    for (let i = 0; i + 1 < parts.length; i += 2) map[parts[i]] = parts[i + 1];
    const num = (k) => { const n = parseInt(map[k], 10); return Number.isFinite(n) ? n : 0; };
    if (!map['1'] || (wantedId != null && String(num('1')) !== String(wantedId))) return null; // a different level than the one asked for is no answer
    const info = { epic: num('42'), feature: num('19'), stars: num('18') };
    const length = num('15');
    const sections = String(text || '').split('#');
    // the creators section is "playerID:username:accountID|…" (the level's key 6 is the player ID); the songs section is "1~|~id~|~2~|~name~|~4~|~artist~|~…~:~…"
    const creator = ((sections[1] || '').split('|').map(c => c.split(':')).find(c => c[0] === map['6']) || [])[1] || '';
    const songs = (sections[2] || '').split('~:~').map((s) => { const p = s.split('~|~'), m = {}; for (let i = 0; i + 1 < p.length; i += 2) m[p[i]] = p[i + 1]; return m; });
    const custom = num('35'), track = map['12'] === undefined || map['12'] === '' ? null : num('12');
    const songInfo = custom > 0 ? songs.find(m => m['1'] === String(custom)) : null;
    return {
      length: length >= 0 && length < GD_LENGTHS.length ? length : null,
      objects: num('45'),
      downloads: num('10'),
      likes: num('14'),
      rate: gdRateOf(info),
      description: gdDescription(map['3']),
      coins: num('37'),
      coinsVerified: num('38') > 0,
      gameVersion: num('13'),
      stars: info.stars,
      creator: creator.trim().slice(0, 40),
      copiedFrom: num('30'),
      uploaded: String(map['28'] || '').trim().slice(0, 30),
      updated: String(map['29'] || '').trim().slice(0, 30),
      editorTime: num('46'),
      // the song: a custom song's ID (with its name and artist when the reply has them), or one of the game's own songs by its negative ID (the numbering the list uses: -1 is the first)
      songId: custom > 0 ? custom : (track != null && track >= 0 ? -(track + 1) : null),
      songName: songInfo && songInfo['2'] ? String(songInfo['2']).trim().slice(0, 120) : '',
      songArtist: songInfo && songInfo['4'] ? String(songInfo['4']).trim().slice(0, 80) : '',
    };
  }
  // how the game labels its versions: 21 -> "2.1", 22 -> "2.2"; the oldest ones were numbered differently
  function formatGdVersion(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return null;
    if (n >= 18) return (n / 10).toFixed(1);
    if (n === 11) return '1.7';
    if (n === 10) return '1.6';
    return 'Pre-1.6';
  }
  // seconds in the editor -> "45s", "12m", "3h 20m", "4d 5h"
  function formatEditorTime(s) {
    const n = Math.floor(Number(s));
    if (!Number.isFinite(n) || n <= 0) return null;
    if (n < 60) return `${n}s`;
    if (n < 3600) return `${Math.floor(n / 60)}m`;
    if (n < 86400) return `${Math.floor(n / 3600)}h ${Math.floor((n % 3600) / 60)}m`;
    return `${Math.floor(n / 86400)}d ${Math.floor((n % 86400) / 3600)}h`;
  }
  // 1234567 -> "1,234,567"; the object count at its cap -> "65,535+"
  function formatGdCount(n, { cap } = {}) {
    const v = Number(n);
    if (!Number.isFinite(v)) return '—';
    const t = Math.trunc(v).toLocaleString('en-US');
    return cap != null && v >= cap ? t + '+' : t;
  }

  // one line saying what a game-server level reply held (written to the request log beside the request)
  function describeGdLevel(info) {
    if (!info) return '';
    const parts = [];
    if (info.length != null) parts.push(GD_LENGTHS[info.length]);
    if (info.objects > 0) parts.push(`${formatGdCount(info.objects, { cap: GD_OBJECT_CAP })} objects`);
    parts.push(`${formatGdCount(info.downloads)} downloads`, `${formatGdCount(info.likes)} likes`, info.rate ? GD_RATES[info.rate].label : 'Not rated');
    if (info.coins > 0) parts.push(`${info.coins} coin${info.coins === 1 ? '' : 's'}`);
    if (info.description) parts.push(`“${info.description.length > 60 ? info.description.slice(0, 59).trimEnd() + '…' : info.description}”`);
    return parts.join(' · ');
  }

  // A Map that keeps only the newest `max` entries (setting a key again makes it the newest), so what the app has looked at in a long session doesn't pile up in memory.
  class CappedMap extends Map {
    constructor(max) { super(); this.max = max; }
    set(k, v) {
      if (this.has(k)) this.delete(k);
      super.set(k, v);
      while (this.size > this.max) this.delete(this.keys().next().value);
      return this;
    }
  }

  // ---- Level panel transitions (renderer/panel-fx.js): the matching rules, kept here so they can be tested ----
  // Dividers of one row of the level info, as x positions. Each divider of the shorter list is matched with one of the longer list, keeping the order and the
  // total distance as small as it can be. A divider with no match slides to (or out of) the closest one on the other side, and only ever moves sideways.
  // Returns { pairs: [[oldIndex, newIndex]], enter: [{ index, from }], exit: [{ index, to }] }; from / to are the x of the closest divider on the other side (null when that side has none).
  function matchDividers(oldXs, newXs) {
    const O = (oldXs || []).map(Number), N = (newXs || []).map(Number);
    const near = (list, x) => (list.length ? list.reduce((best, v) => (Math.abs(v - x) < Math.abs(best - x) ? v : best), list[0]) : null);
    const swap = O.length > N.length; // the shorter list is always matched completely
    const A = swap ? N : O, B = swap ? O : N; // A is the shorter one
    const n = A.length, m = B.length;
    const cost = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(Infinity));
    for (let j = 0; j <= m; j++) cost[0][j] = 0;
    for (let i = 1; i <= n; i++) for (let j = i; j <= m; j++) cost[i][j] = Math.min(cost[i][j - 1], cost[i - 1][j - 1] + Math.abs(A[i - 1] - B[j - 1]));
    const used = new Array(m).fill(-1); // B index -> A index
    for (let i = n, j = m; i > 0 && j > 0;) {
      if (cost[i][j] === cost[i][j - 1]) j--;
      else { used[j - 1] = i - 1; i--; j--; }
    }
    const pairs = [], enter = [], exit = [];
    for (let j = 0; j < m; j++) {
      if (used[j] >= 0) pairs.push(swap ? [j, used[j]] : [used[j], j]);
      else if (swap) exit.push({ index: j, to: near(N, O[j]) });
      else enter.push({ index: j, from: near(O, N[j]) });
    }
    pairs.sort((a, b) => a[0] - b[0]);
    return { pairs, enter, exit };
  }

  // The tags of two levels. A tag in both stays (and only moves). The tags in only one of them are matched in order: a tag of the first level
  // turns into the tag of the second (its text changes and its size follows). Any left over fade out (first level) or fade in (second level).
  // Returns { shared: [[oldIndex, newIndex]], morph: [[oldIndex, newIndex]], exit: [oldIndex], enter: [newIndex] }.
  function pairChips(oldKeys, newKeys) {
    const O = oldKeys || [], N = newKeys || [];
    const shared = [], oldLeft = [], newTaken = new Set();
    O.forEach((k, i) => { const j = N.indexOf(k); if (j >= 0 && !newTaken.has(j)) { shared.push([i, j]); newTaken.add(j); } else oldLeft.push(i); });
    const newLeft = N.map((_, j) => j).filter(j => !newTaken.has(j));
    const morph = [], k = Math.min(oldLeft.length, newLeft.length);
    for (let q = 0; q < k; q++) morph.push([oldLeft[q], newLeft[q]]);
    return { shared, morph, exit: oldLeft.slice(k), enter: newLeft.slice(k) };
  }


  // ---- A record submission (the Submit a record window; the main process checks it again before it is sent) ----
  // The mod menu choices of the submission form, in the order the form lists them.
  const MOD_MENUS = ['None', 'Mega Hack v9', 'Mega Hack v8', 'Mega Hack v7', 'Mega Hack v6', 'QOLMod', 'Eclipse', 'iCreate', 'Prism Menu', 'GDHM', 'GDH', 'Other (specify in notes)'];
  const SUBMISSION_DEVICES = ['PC', 'Mobile'];
  const SUBMISSION_LIMITS = { url: 2048, notes: 2000, customId: 2147483647 };
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function isWebUrl(v) {
    if (typeof v !== 'string' || v.length > SUBMISSION_LIMITS.url || /\s/.test(v)) return false;
    try { const u = new URL(v); return (u.protocol === 'https:' || u.protocol === 'http:') && !!u.hostname && u.hostname.includes('.'); } catch { return false; }
  }
  // Checks the form and builds the body of POST /{aredl|arepl}/submissions.
  // input: { mode, levelId (the level's internal id), videoUrl, device ('PC' | 'Mobile'), modMenu, customId, rawUrl, notes }
  // Returns { ok: true, mode, body } or { ok: false, field, error } (the first problem, in the order of the form).
  function checkSubmission(input) {
    const i = input && typeof input === 'object' ? input : {};
    const str = (v) => (typeof v === 'string' ? v.trim() : '');
    const bad = (field, error) => ({ ok: false, field, error });
    const mode = i.mode === 'platformer' ? 'platformer' : (i.mode === 'classic' ? 'classic' : null);
    if (!mode) return bad('mode', 'Choose Classic or Platformer.');
    const levelId = str(i.levelId);
    if (!UUID_RE.test(levelId)) return bad('level', 'Choose the level of the completion.');
    const videoUrl = str(i.videoUrl);
    if (!videoUrl) return bad('video', 'Add the link to the completion video.');
    if (!isWebUrl(videoUrl)) return bad('video', 'The completion link has to be a web address (https://…).');
    if (!SUBMISSION_DEVICES.includes(i.device)) return bad('device', 'Choose the device the level was completed on.');
    if (!MOD_MENUS.includes(i.modMenu)) return bad('modMenu', 'Choose the mod menu that was used.');
    const customRaw = str(i.customId);
    let customId = null;
    if (customRaw) {
      if (!/^\d{1,10}$/.test(customRaw) || Number(customRaw) < 1 || Number(customRaw) > SUBMISSION_LIMITS.customId) return bad('customId', 'The custom ID is the number of the level copy, such as 12345678.');
      customId = Number(customRaw);
    }
    const rawUrl = str(i.rawUrl);
    if (rawUrl && !isWebUrl(rawUrl)) return bad('rawUrl', 'The raw footage link has to be a web address (https://…).');
    const notes = str(i.notes);
    if (notes.length > SUBMISSION_LIMITS.notes) return bad('notes', `The notes can be up to ${SUBMISSION_LIMITS.notes.toLocaleString('en-US')} characters.`);
    if (i.modMenu === 'Other (specify in notes)' && !notes) return bad('notes', 'Name the mod menu in the additional notes.');
    return {
      ok: true, mode,
      body: {
        level_id: levelId,
        mobile: i.device === 'Mobile',
        video_url: videoUrl,
        mod_menu: i.modMenu,
        custom_copy_id: customId,
        raw_url: rawUrl || null,
        user_notes: notes || null,
      },
    };
  }

  return { CappedMap, peakPerMinute, palettePlacement, pickAwayDock, toAccelerator, newLevelsFrom, describeNewLevels, describeFollowNotices, groupNotifications, parseReleaseNotes, CARD_DEFAULTS, CARD_KINDS, CARD_BLUR, CARD_RANGES, CARD_PRESETS, cleanCardOptions, wrapLines, LEVEL_TOOL_IDS, GD_LENGTHS, GD_OBJECT_CAP, GD_RATES, gdRateOf, parseGdLevel, describeGdLevel, formatGdCount, matchDividers, pairChips, formatGdVersion, formatEditorTime, MOD_MENUS, SUBMISSION_DEVICES, SUBMISSION_LIMITS, isWebUrl, checkSubmission };
});
