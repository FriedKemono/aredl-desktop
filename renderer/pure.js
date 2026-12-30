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


  // ---- The submission queue ----
  // The size of the queue from GET /{aredl|arepl}/submissions/queue: a bare number, or an object / list holding it. null when there is none.
  function queueTotal(data) {
    const n = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : (typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : null));
    if (data == null) return null;
    if (Array.isArray(data)) return data.length;
    const direct = n(data);
    if (direct != null) return direct;
    if (typeof data !== 'object') return null;
    for (const k of ['total', 'count', 'queue_size', 'size', 'length', 'queue', 'amount', 'levels', 'submissions']) {
      const v = n(data[k]); if (v != null) return v;
      if (Array.isArray(data[k])) return data[k].length;
    }
    return null;
  }
  // The queue place of one submission (GET …/submissions/{id}/queue): a number, or an object holding it.
  function queuePosition(data) {
    if (typeof data === 'number') return Number.isFinite(data) ? data : null;
    if (!data || typeof data !== 'object') return null;
    const v = data.position ?? data.queue_position ?? data.rank ?? null;
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  }
  // An ETA the server itself gives for a submission, in milliseconds from now: an end date or a number of seconds. null when it gives none.
  function serverEta(data, now) {
    if (!data || typeof data !== 'object') return null;
    for (const k of ['eta_seconds', 'estimated_seconds']) { const v = data[k]; if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v * 1000; }
    for (const k of ['eta', 'estimated_at', 'estimated_completion', 'estimated_time']) {
      const v = data[k];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v * 1000;
      if (typeof v === 'string') { const t = Date.parse(v); if (Number.isFinite(t)) return Math.max(0, t - now); }
    }
    return null;
  }
  const ETA_MIN_SPAN = 10 * 60 * 1000, ETA_KEEP = 24;
  // Adds what was seen now to the saved places of one submission ([{ t, pos }], oldest first). A place that stays the same is only kept once more
  // (so the span between the first and the last sighting grows); a place that went up (the list was re-ordered) starts the record again.
  function addQueueSample(samples, t, pos) {
    const list = Array.isArray(samples) ? samples.filter(x => x && Number.isFinite(x.t) && Number.isFinite(x.pos)) : [];
    if (!Number.isFinite(pos) || pos < 0) return list;
    const last = list[list.length - 1];
    if (last && pos > last.pos) return [{ t, pos }];
    if (last && pos === last.pos && list.length >= 2 && list[list.length - 2].pos === pos) list[list.length - 1] = { t, pos };
    else list.push({ t, pos });
    return list.slice(-ETA_KEEP);
  }
  // How long until a submission is reached, in milliseconds, from how fast its place moved while the app watched it. null while there is not enough to tell
  // (the place has to have gone down over at least 10 minutes).
  function queueEta(samples, now) {
    const list = Array.isArray(samples) ? samples : [];
    if (list.length < 2) return null;
    const first = list[0], last = list[list.length - 1];
    const span = last.t - first.t, moved = first.pos - last.pos;
    if (!(span >= ETA_MIN_SPAN) || !(moved > 0)) return null;
    const left = last.pos - (now - last.t) * (moved / span); // the place now, as far as the pace goes
    return Math.max(0, left) / (moved / span);
  }
  // “about 3 days”, “about 2 hours”, “under an hour”
  function formatEta(ms) {
    if (!Number.isFinite(ms) || ms < 0) return '';
    const h = ms / 3600000;
    if (h < 1) return 'under an hour';
    if (h < 36) { const n = Math.max(1, Math.round(h)); return `about ${n} hour${n === 1 ? '' : 's'}`; }
    const d = h / 24;
    if (d < 14) { const n = Math.round(d); return `about ${n} days`; }
    if (d < 60) { const n = Math.round(d / 7); return `about ${n} weeks`; }
    if (d < 700) { const n = Math.round(d / 30.4); return `about ${n} month${n === 1 ? '' : 's'}`; }
    const y = Math.round(d / 36.5) / 10;
    return `about ${y} years`;
  }
  // A submission still waiting for a decision (an accepted or a denied one has no ETA).
  const isWaitingSubmission = (status) => !/^(accepted|approved|denied|rejected)$/i.test(String(status || '').trim());


  // ---- Tags ----
  // AREDL sends the tags of a level as ids (a level detail sends the whole tag). This is every tag id the lists use: [id, name, list, category].
  // Found with Settings › Saved level data › Export tags… (14-12-2026). A tag that is not here is learned when an answer carries its name.
  const TAG_ROWS = [
    ['87f40027-6d99-42aa-8d47-e98b1872f310', "Ball", 'classic', 'Gamemode'],
    ['568dec20-9ed6-4709-9017-c60aafde0069', "Cube", 'classic', 'Gamemode'],
    ['3a5dfa33-4c60-491a-8ddf-d00f29b226b0', "New Swing", 'classic', 'Gamemode'],
    ['27edddcc-6e12-4004-a11c-562d93a601da', "Old Swing", 'classic', 'Gamemode'],
    ['d2ebd1b6-b698-4720-8a13-c254d5d5dd72', "Overall", 'classic', 'Gamemode'],
    ['697f3149-218c-4037-9419-679fbe35c346', "Robot", 'classic', 'Gamemode'],
    ['52c89b81-c65a-4bfe-99ac-c45249dbb727', "Ship", 'classic', 'Gamemode'],
    ['fa159193-0edf-47cf-915d-0163167e4221', "Spider", 'classic', 'Gamemode'],
    ['39d5a01b-54a7-49c3-a4a9-9093531cf29e', "UFO", 'classic', 'Gamemode'],
    ['7323b68e-e5c6-4ebc-a660-9241cc50df85', "Wave", 'classic', 'Gamemode'],
    ['c36ac33d-5ab3-474d-b9a8-c59e095afd63', "Bossfight", 'classic', 'Gameplay'],
    ['79f98946-eaaa-4fd0-ba65-e73055007701', "Chokepoints", 'classic', 'Gameplay'],
    ['ea3f89d3-d9d7-422a-b5c0-2f1639074a69', "Clicksync", 'classic', 'Gameplay'],
    ['ceef3cf5-9449-4736-93e5-bc5f267a1ffc', "Duals", 'classic', 'Gameplay'],
    ['a5120814-7f23-46b9-97d0-18e9ccd57bff', "Fast-Paced", 'classic', 'Gameplay'],
    ['a062e9a5-58de-4405-b285-1fd35e87e117', "Flow", 'classic', 'Gameplay'],
    ['0ccb4d72-a68f-48fe-acce-7b1363c55698', "Gimmicky", 'classic', 'Gameplay'],
    ['422128dd-9512-40ad-958c-3dd5a8582b3e', "High CPS", 'classic', 'Gameplay'],
    ['161c9e2f-c8b6-4cde-8b76-d02a87f552d6', "Learny", 'classic', 'Gameplay'],
    ['bd88fca4-20a8-4b9f-bffd-4d8b17e33659', "Memory", 'classic', 'Gameplay'],
    ['4f701477-e832-46a1-9606-1af349cd2ffd', "Mirror", 'classic', 'Gameplay'],
    ['ea20e1e4-2954-4511-ad58-6082931302bf', "Nerve Control", 'classic', 'Gameplay'],
    ['41e31113-f4df-4947-8565-e4118c264da7', "Slow-Paced", 'classic', 'Gameplay'],
    ['ad96cde2-cf5e-4cd6-85fb-cc9a42fdd243', "Timings", 'classic', 'Gameplay'],
    ['1126a7d5-658a-4b03-91cb-698160156bbc', "Unbalanced", 'classic', 'Gameplay'],
    ['f962bff4-a4dd-44f1-91c2-47e34f554284', "Long", 'classic', 'Length'],
    ['2f0b395c-56de-4adc-8fa5-4680e4782144', "Medium", 'classic', 'Length'],
    ['264239a1-9478-4560-a1f6-d68e7e43575c', "XL", 'classic', 'Length'],
    ['4a3d5e09-ff20-4fbf-82ce-d3cef30e0a95', "XXL", 'classic', 'Length'],
    ['be260501-9f43-4c3c-89cc-f1564bd88472', "XXL+", 'classic', 'Length'],
    ['4e2d5e89-a95f-4804-b9b0-d9e02977b2f6', "2P", 'classic', 'Other'],
    ['be797d3e-4a2d-48e6-bf06-cbeb5272026d', "Circles", 'classic', 'Other'],
    ['fbd44034-9db7-46bf-b283-2daa384b6af0', "NONG", 'classic', 'Other'],
    ['5aace2c9-4185-4eb4-914f-d9ce70346571', "1.6", 'classic', 'Version'],
    ['1fe1dad9-7bc2-4c77-8893-e140c44fa758', "1.6PS", 'classic', 'Version'],
    ['206af27b-81cd-483e-b9a2-f92ac90093b4', "1.8", 'classic', 'Version'],
    ['bcefd2cb-11d9-4916-9264-b761cacb7767', "1.9", 'classic', 'Version'],
    ['0ae927de-47a2-4a77-921c-20324a546b2c', "1.9PS", 'classic', 'Version'],
    ['1c9bb55a-37b8-4b17-81d8-cc3ec60bb56c', "2.0", 'classic', 'Version'],
    ['8ef590da-0cb1-4da8-89c3-b7318067d2da', "2.1", 'classic', 'Version'],
    ['cb2c6069-1491-4560-acae-4af73a133683', "2.2", 'classic', 'Version'],
    ['e91cff05-d18d-4dfa-a7c1-d4f97258d721', "Ball", 'platformer', 'Gamemode'],
    ['03983ba4-4b78-48ab-bc95-267cf59c85db', "Cube", 'platformer', 'Gamemode'],
    ['b8087aa2-91e5-4b16-992f-b0e849e3f67e', "Jetpack", 'platformer', 'Gamemode'],
    ['f750383b-4db3-4e33-ab4a-007da87972c3', "Overall", 'platformer', 'Gamemode'],
    ['15ae9150-0db3-4343-ab9a-1058ee4b2b8d', "Robot", 'platformer', 'Gamemode'],
    ['3bf6611e-78ff-4b2c-bb8b-11eefbab54f5', "UFO", 'platformer', 'Gamemode'],
    ['69c15652-d581-4ba4-9c25-81885dc54525', "Autoscroll", 'platformer', 'Gameplay'],
    ['0acdcb12-1bf0-4ca1-8347-277e6068f5c2', "Cycle-Based", 'platformer', 'Gameplay'],
    ['4b66e2e3-cd8a-4898-b3cd-b1e01948d935', "Dashtech", 'platformer', 'Gameplay'],
    ['d7530810-ab85-43bd-a2cf-611e49efd885', "Deathless", 'platformer', 'Gameplay'],
    ['fde9f941-b048-40a7-9257-fa23387c414d', "Fast-Paced", 'platformer', 'Gameplay'],
    ['d7b21a2d-e044-4d74-b4fb-4ac8a5bf6115', "Fixed Hitboxes", 'platformer', 'Gameplay'],
    ['9c7f0bf1-25c7-4e94-a6e5-56c084290ae9', "Gimmicky", 'platformer', 'Gameplay'],
    ['b26509b5-1f38-49f9-b46a-07a0e8a3472d', "Low-Gravity", 'platformer', 'Gameplay'],
    ['4329e275-b1c2-432c-bf54-349e98416d74', "Memory", 'platformer', 'Gameplay'],
    ['a32148a5-7084-425d-8f7b-be4f29c90b6e', "Minigame", 'platformer', 'Gameplay'],
    ['351b8ac3-d818-44d4-a060-6643d4728616', "Needle", 'platformer', 'Gameplay'],
    ['f4d5e115-243a-48f4-94a5-0124f1bd2f59', "Orbs", 'platformer', 'Gameplay'],
    ['c81e990e-1ea6-4387-9cbf-31327b4b044b', "Slopetech", 'platformer', 'Gameplay'],
    ['16210dec-23c7-4feb-95a1-1da4bc714fa1', "Slow-Paced", 'platformer', 'Gameplay'],
    ['15dc7a35-3e04-4e34-b5b0-36d3c6a4fbcd', "Speedrun", 'platformer', 'Gameplay'],
    ['4199e939-b510-4713-8982-3ed487fcfeda', "XXL", 'platformer', 'Length'],
    ['a75a4d39-1167-4359-9f3b-7a41074c3070', "2P", 'platformer', 'Other'],
    ['4ba3ccc9-5b2c-4355-9dac-91f5de409229', "NONG", 'platformer', 'Other'],
    ['b3395c14-eb4d-4ff8-b6dc-851e6a4a6c1d', "2.2", 'platformer', 'Version'],
  ];
  // The order tags are shown in (versions, lengths, the rest, the game modes); anything else comes after, alphabetically.
  const TAG_ORDER = ["2.2", "2.1", "2.0", "1.9PS", "1.9", "1.8", "1.6PS", "1.6", "Medium", "Long", "XL", "XXL", "XXL+", "NONG", "2P", "Circles", "Clicksync", "Fast-Paced", "Timings", "Chokepoints", "Unbalanced", "Learny", "Memory", "High CPS", "Gimmicky", "Flow", "Slow-Paced", "Bossfight", "Mirror", "Nerve Control", "Cube", "Ship", "Ball", "UFO", "Wave", "Robot", "Spider", "Old Swing", "New Swing", "Duals", "Overall", "Autoscroll", "Cycle-Based", "Dashtech", "Deathless", "Fixed Hitboxes", "Jetpack", "Low-Gravity", "Minigame", "Needle", "Orbs", "Slopetech", "Speedrun"];
  const TAG_NAMES = new Map(TAG_ROWS.map(r => [r[0], r[1]]));
  const TAG_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const tagRank = (name) => { const i = TAG_ORDER.indexOf(name); return i === -1 ? 1e6 : i; };
  // The description of a tag comes with the whole tag (a level detail sends it), never with an id, so it is learned the first time a whole tag goes
  // by and kept by name (lower case). The main process saves what was learned (tag-info.json) and the page loads it, so a tag can show its description
  // when it is hovered. `tagInfoVersion()` goes up whenever something new or changed was learned.
  const TAG_INFO = new Map();
  let tagInfoVer = 0;
  function noteTagInfo(t) {
    const desc = typeof t.description === 'string' ? t.description.trim().slice(0, 600) : '';
    if (!desc || !t.name) return;
    const key = String(t.name).toLowerCase(), cur = TAG_INFO.get(key);
    if (cur && cur.description === desc) return;
    TAG_INFO.set(key, { name: String(t.name), description: desc, category: typeof t.category === 'string' ? t.category.slice(0, 60) : null });
    tagInfoVer++;
  }
  const tagInfoOf = (name) => TAG_INFO.get(String(name == null ? '' : name).toLowerCase()) || null;
  const tagInfoList = () => [...TAG_INFO.values()];
  const tagInfoVersion = () => tagInfoVer;
  // Loads a saved list ([{ name, description, category }]); anything that is not shaped like that is skipped.
  function loadTagInfo(list) {
    for (const i of Array.isArray(list) ? list.slice(0, 2000) : []) if (i && typeof i.name === 'string') noteTagInfo(i);
  }
  // A list of tags (ids, whole tags or names) as a list of names, in the usual order. An id that is not known yet is left out.
  function tagNames(tags) {
    const out = [], seen = new Set();
    for (const t of Array.isArray(tags) ? tags : []) {
      let name = null;
      if (typeof t === 'string') name = TAG_ID_RE.test(t) ? (TAG_NAMES.get(t.toLowerCase()) || TAG_NAMES.get(t) || null) : t;
      else if (t && typeof t === 'object' && typeof t.name === 'string') { name = t.name; if (typeof t.id === 'string' && TAG_ID_RE.test(t.id) && !TAG_NAMES.has(t.id)) TAG_NAMES.set(t.id, t.name); noteTagInfo(t); }
      if (name && !seen.has(name.toLowerCase())) { seen.add(name.toLowerCase()); out.push(name); }
    }
    return out.sort((a, b) => tagRank(a) - tagRank(b) || a.localeCompare(b));
  }
  // An answer of the API with every list called "tags" turned into names. Returns the same object when nothing changed; nothing is changed in place
  // (what is saved on disk keeps the ids).
  function normalizeTags(data) {
    if (!data || typeof data !== 'object') return data;
    if (Array.isArray(data)) {
      let copy = null;
      for (let i = 0; i < data.length; i++) { const v = normalizeTags(data[i]); if (v !== data[i]) { if (!copy) copy = data.slice(); copy[i] = v; } }
      return copy || data;
    }
    if (Object.getPrototypeOf(data) !== Object.prototype) return data;
    let copy = null;
    for (const k of Object.keys(data)) {
      const cur = data[k];
      const v = k === 'tags' && Array.isArray(cur) ? (cur.some(t => typeof t === 'object' || (typeof t === 'string' && TAG_ID_RE.test(t))) ? tagNames(cur) : cur) : normalizeTags(cur);
      if (v !== cur) { if (!copy) copy = { ...data }; copy[k] = v; }
    }
    return copy || data;
  }


  // The link of a song's audio file in the game server's record of it (getGJSongInfo: "key~|~value~|~…", key 10 is the link, percent-encoded).
  // Only an https address of a named host is accepted; anything else is null.
  function gdSongLink(text) {
    const t = String(text || '').trim();
    if (!t.includes('~|~')) return null;
    const parts = t.split('~|~'), map = {};
    for (let i = 0; i + 1 < parts.length; i += 2) map[parts[i]] = parts[i + 1];
    let link = String(map['10'] || '').trim();
    if (!link) return null;
    try { if (!/^https?:\/\//i.test(link)) link = decodeURIComponent(link); } catch { return null; }
    try {
      const u = new URL(link);
      if (u.protocol !== 'https:' || u.username || u.password || !/[a-z]/i.test(u.hostname) || !u.hostname.includes('.') || u.hostname.toLowerCase() === 'localhost') return null;
      return u.toString();
    } catch { return null; }
  }


  // A time in seconds as m:ss (h:mm:ss from an hour). Not a finite number (a file whose length is not known) is "--:--".
  function clockText(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '--:--';
    const t = Math.floor(sec), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60;
    const two = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${two(m)}:${two(x)}` : `${m}:${two(x)}`;
  }

  // The music visualizer: the part of the sound each bar shows. `range` is a name from VIZ_RANGES or a [lowest, highest] pair in Hz (the
  // automatic range). The bars are spaced evenly on a logarithmic scale, so the bass is not squeezed into the first bar, except that no bar
  // is narrower than one analyser bin: at the low end a log scale gives many bars less than one bin each, which then all show the same
  // value. There the bars follow the bins one by one and the log spacing takes over higher up. Each bar gets the first and last bin it covers.
  const VIZ_RANGES = { full: [30, 16000], bass: [30, 250], voice: [100, 4000], treble: [2000, 16000] };
  function vizBands(count, sampleRate, fftSize, range) {
    const n = Math.max(1, Math.min(512, Math.round(count) || 1));
    const bins = Math.floor(fftSize / 2), hz = sampleRate / fftSize; // the width of one bin
    const custom = Array.isArray(range) && range.length === 2 && range.every(Number.isFinite);
    const r = custom ? range : (VIZ_RANGES[range] || VIZ_RANGES.full);
    const lo = Math.max(r[0], hz), hi = Math.max(lo + hz, Math.min(r[1], sampleRate / 2 - hz));
    const step = Math.min(hz, (hi - lo) / n); // the narrowest a bar may be
    const edge = (i) => Math.max(lo * Math.pow(hi / lo, i / n), lo + i * step);
    const out = [];
    for (let i = 0; i < n; i++) {
      let a = Math.ceil(edge(i) / hz), b = Math.ceil(edge(i + 1) / hz) - 1; // the bins whose centre lies inside the bar
      a = Math.min(bins - 1, Math.max(0, a)); b = Math.min(bins - 1, Math.max(a, b));
      out.push([a, b]);
    }
    return out;
  }
  // The automatic range: the lowest and highest pitch (Hz) in which the sound has something to show, from the analyser's byte values (0..255)
  // of the last moments. A bin counts when it is within about a third of the loudest bin (and above a floor), and has a neighbour that counts
  // too, so one stray bin does not stretch the range. The result is padded a little, at least two octaves wide, and stays inside the full range.
  // Null when the sound is too quiet to tell (a pause, a silent start): the caller keeps the range it had.
  const VIZ_AUTO = { quiet: 40, floor: 28, share: 0.3, pad: 1.15, minRatio: 4 };
  function vizDetectRange(levels, sampleRate, fftSize) {
    const hz = sampleRate / fftSize, full = VIZ_RANGES.full;
    const lo = Math.max(full[0], hz), hi = Math.min(full[1], sampleRate / 2 - hz);
    const first = Math.max(1, Math.ceil(lo / hz)), last = Math.min(levels.length - 1, Math.floor(hi / hz));
    if (!(last > first + 2)) return null;
    let peak = 0;
    for (let k = first; k <= last; k++) if (levels[k] > peak) peak = levels[k];
    if (peak < VIZ_AUTO.quiet) return null;
    const need = Math.max(VIZ_AUTO.floor, peak * VIZ_AUTO.share);
    const on = (k) => k >= first && k <= last && levels[k] >= need;
    let a = -1, b = -1;
    for (let k = first; k <= last && a < 0; k++) if (on(k) && (on(k + 1) || on(k - 1))) a = k;
    for (let k = last; k >= first && b < 0; k--) if (on(k) && (on(k + 1) || on(k - 1))) b = k;
    if (a < 0 || b < 0 || b < a) return null;
    let from = Math.max(lo, a * hz / VIZ_AUTO.pad), to = Math.min(hi, (b + 1) * hz * VIZ_AUTO.pad);
    if (to / from < VIZ_AUTO.minRatio) { // a very narrow sound (a single tone): open it up around its middle
      const mid = Math.sqrt(from * to), half = Math.sqrt(VIZ_AUTO.minRatio);
      from = mid / half; to = mid * half;
      if (from < lo) { from = lo; to = Math.min(hi, lo * VIZ_AUTO.minRatio); }
      if (to > hi) { to = hi; from = Math.max(lo, hi / VIZ_AUTO.minRatio); }
    }
    return [from, to];
  }
  // A step from the range the bars have now towards the detected one (k 0..1, the share of the way), on a logarithmic scale, so the bars
  // glide to a new range instead of jumping.
  function vizEaseRange(current, target, k) {
    const t = Math.min(1, Math.max(0, k));
    return [0, 1].map(i => current[i] * Math.pow(target[i] / current[i], t));
  }
  // The height of one bar, 0..1, from the analyser's byte values (0..255) over its bins: the loudest bin of the bar, the sensitivity (a share, 100 = normal)
  // and a small lift towards the highs, which carry less energy than the bass.
  function vizLevel(bytes, band, sens, pos) {
    let m = 0;
    for (let k = band[0]; k <= band[1]; k++) if (bytes[k] > m) m = bytes[k];
    const tilt = 0.85 + 0.65 * Math.min(1, Math.max(0, pos));
    return Math.min(1, Math.max(0, (m / 255) * tilt * (sens / 100)));
  }

  // The leaderboard's sort choices (the `order` of /leaderboard: [value, label]) and the rank each one shows in the # column, as [over everyone,
  // inside the country that is filtered on]. A row carries all of these ranks; the one that matches the sorting is the one that reads 1, 2, 3 …
  const LB_ORDERS = [['TotalPoints', 'Total points'], ['RawPoints', 'Raw points'], ['ExtremeCount', 'Extreme count'], ['Hardest', 'Hardest']];
  const LB_RANK_KEYS = {
    TotalPoints: ['rank', 'country_rank'], RawPoints: ['raw_rank', 'country_raw_rank'],
    ExtremeCount: ['extremes_rank', 'country_extremes_rank'], Hardest: ['hardest_rank', 'country_hardest_rank'],
  };
  function leaderboardRank(row, order, inCountry) {
    const keys = LB_RANK_KEYS[order] || LB_RANK_KEYS.TotalPoints;
    const v = row && row[keys[inCountry ? 1 : 0]];
    return Number.isFinite(v) ? v : 0;
  }

  // ---- Rank history: where the player's completions (or personal list) would stand on the leaderboard, kept as one record per list and source each run ----
  // A record: { mode, source ('account' | 'personal'), at (ISO), country (ISO 3166-1 numeric or null), ranks: { TotalPoints: { g, c }, RawPoints, ExtremeCount, Hardest } }
  // `g` is the rank over everyone, `c` the rank inside the player's own country; either is null when it could not be worked out.
  const RANK_SORTINGS = LB_ORDERS.map(o => o[0]);
  const RANK_SOURCES = [['account', 'Completions'], ['personal', 'Personal list']];
  // The points to draw for one list, source, sorting and scope ('global' over everyone, 'country' inside the player's country): [{ at (ms), rank }], oldest first.
  // `within(ms)` may leave samples out (the Stats year and month choice).
  function rankSeries(samples, mode, source, order, scope, within) {
    const key = scope === 'country' ? 'c' : 'g';
    return (Array.isArray(samples) ? samples : [])
      .filter(s => s && (s.mode || 'classic') === mode && s.source === source && s.ranks && s.ranks[order] && Number.isFinite(s.ranks[order][key]))
      .map(s => ({ at: Date.parse(s.at), rank: s.ranks[order][key], country: s.country ?? null }))
      .filter(p => Number.isFinite(p.at) && (!within || within(p.at)))
      .sort((a, b) => a.at - b.at);
  }
  // Axis for a rank chart: whole numbers with a few guide lines; the best rank (smallest) is at the top.
  function rankScale(values, want = 4) {
    const lo = Math.min(...values), hi = Math.max(...values), pad = Math.max(1, Math.ceil((hi - lo) * 0.12));
    const top = Math.max(1, lo - pad), bottom = hi + pad, span = Math.max(1, bottom - top);
    const raw = span / want, mag = 10 ** Math.floor(Math.log10(raw)), norm = raw / mag;
    const step = Math.max(1, (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag);
    const first = Math.max(1, Math.floor(top / step) * step), ticks = [];
    for (let v = first; v < bottom + step; v += step) { ticks.push(v); if (v >= bottom) break; }
    if (ticks[0] === 0) ticks[0] = 1;
    return { min: ticks[0], max: ticks[ticks.length - 1], ticks: ticks.length > 1 ? ticks : [ticks[0], ticks[0] + 1].map(v => v) };
  }

  // ---- Death Tracker graphs: how often an attempt gets to a percent (reach) and gets past it once there (pass) ----
  // agg: { f0: { percent: deaths }, runs: [[from, to, count]…] } as the Death Tracker reader returns it. source: 'f0' (attempts from 0), 'runs' or 'both'.
  // Each attempt covers the percents from where it started to where it ended; one that ends before 100 died at its last percent.
  // reach(p) = attempts that got to p / attempts that started at or before p;  pass(p) = 1 - deaths at p / attempts that got to p (not defined at 100).
  function deathRates(agg, source) {
    const startDiff = new Array(102).fill(0), reachDiff = new Array(102).fill(0), died = new Array(101).fill(0);
    let total = 0;
    const add = (a, b, n) => { if (!(n > 0) || a > b) return; startDiff[a] += n; reachDiff[a] += n; reachDiff[b + 1] -= n; if (b < 100) died[b] += n; total += n; };
    if (source !== 'runs') Object.entries((agg && agg.f0) || {}).forEach(([p, n]) => { const x = Number(p); if (x >= 0 && x <= 100) add(0, x, n); });
    if (source !== 'f0') ((agg && agg.runs) || []).forEach(([a, b, n]) => { if (a >= 0 && b <= 100) add(a, b, n); });
    const out = [];
    let started = 0, reached = 0;
    for (let p = 0; p <= 100; p++) {
      started += startDiff[p]; reached += reachDiff[p];
      out.push({ p, started, reached, died: died[p], reach: started > 0 ? reached / started : null, pass: p < 100 && reached > 0 ? 1 - died[p] / reached : null });
    }
    return { total, points: out };
  }

  // What the points what-if compares, per sorting, so a rank can be worked out against any way of sorting the leaderboard. Bigger is better:
  // total points, raw points (without pack points), extreme count, and for Hardest the negated position of the hardest level (a smaller position
  // is harder; nothing completed, or a level whose position is not known, is -Infinity). `positionOf(levelId)` gives a level's position or null.
  function leaderboardScore(row, order, positionOf) {
    if (!row) return -Infinity;
    if (order === 'RawPoints') return (row.total_points || 0) - (row.pack_points || 0);
    if (order === 'ExtremeCount') return row.extremes || 0;
    if (order === 'Hardest') { const p = row.hardest && positionOf ? positionOf(row.hardest.level_id) : null; return Number.isFinite(p) ? -p : -Infinity; }
    return row.total_points || 0;
  }
  // The same for the levels a person has: `total` (points in tenths, with extra points), `raw` (without them), `count` of levels, `best` position or null.
  function whatIfScore(order, mine) {
    if (order === 'RawPoints') return mine.raw;
    if (order === 'ExtremeCount') return mine.count;
    if (order === 'Hardest') return Number.isFinite(mine.best) ? -mine.best : -Infinity;
    return mine.total;
  }

  // ---- More list filters ----
  // Does a number fit a range written like the search box writes it: 5, 1-75, >150, <=20 (the same form as pos:). null when the text is not a range.
  function matchRange(value, text) {
    const m = String(text == null ? '' : text).trim().match(/^(<=|>=|<|>)?\s*(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?$/);
    if (!m) return null;
    if (value == null || value === '' || !Number.isFinite(Number(value))) return false;
    const v = Number(value), a = Number(m[2]);
    if (m[3] != null) return v >= a && v <= Number(m[3]);
    switch (m[1]) { case '<': return v < a; case '<=': return v <= a; case '>': return v > a; case '>=': return v >= a; default: return v === a; }
  }
  // The filters of the list that sit under the tag button, besides the tags and the EDEL range. Everything starts open ('any' / null).
  // Points are the points the list shows (the API sends ten times that).
  const EXTRA_DEFAULT = { posMin: null, posMax: null, pointsMin: null, pointsMax: null, gddlMin: null, gddlMax: null, edel: 'any', twoPlayer: 'any', raw: 'any', fav: 'any', follow: 'any' };
  const EXTRA_EDEL = ['any', 'rated', 'unrated', 'pending'], EXTRA_YESNO = ['any', 'yes', 'no'];
  function cleanExtra(x) {
    const o = x && typeof x === 'object' ? x : {};
    const num = (v, max) => (v !== '' && v != null && Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.min(max, Number(v)) : null);
    const pick = (v, list) => (list.includes(v) ? v : 'any');
    return {
      posMin: num(o.posMin, 100000), posMax: num(o.posMax, 100000), pointsMin: num(o.pointsMin, 100000), pointsMax: num(o.pointsMax, 100000),
      gddlMin: num(o.gddlMin, 100), gddlMax: num(o.gddlMax, 100), edel: pick(o.edel, EXTRA_EDEL),
      twoPlayer: pick(o.twoPlayer, EXTRA_YESNO), raw: pick(o.raw, EXTRA_YESNO), fav: pick(o.fav, EXTRA_YESNO), follow: pick(o.follow, EXTRA_YESNO),
    };
  }
  // How many of the filters are set (a from / to pair is one filter).
  function extraCount(x) {
    if (!x) return 0;
    const pair = (a, b) => (a != null || b != null ? 1 : 0);
    return pair(x.posMin, x.posMax) + pair(x.pointsMin, x.pointsMax) + pair(x.gddlMin, x.gddlMax)
      + (x.edel && x.edel !== 'any' ? 1 : 0) + (x.twoPlayer !== 'any' ? 1 : 0) + (x.raw !== 'any' ? 1 : 0) + (x.fav !== 'any' ? 1 : 0) + (x.follow !== 'any' ? 1 : 0);
  }
  // Does a level pass the filters? `ctx.isFav(id)` and `ctx.isFollow(id)` answer for favourites and followed levels.
  function levelExtraOk(l, x, ctx) {
    if (!x || !extraCount(x)) return true;
    const within = (v, lo, hi) => (lo == null && hi == null) || (v != null && Number.isFinite(v) && (lo == null || v >= lo) && (hi == null || v <= hi));
    if (!within(l.position == null ? null : Number(l.position), x.posMin, x.posMax)) return false;
    if (!within(l.points == null ? null : Number(l.points) / 10, x.pointsMin, x.pointsMax)) return false;
    if (!within(l.gddl_tier == null || l.gddl_tier === '' ? null : Number(l.gddl_tier), x.gddlMin, x.gddlMax)) return false;
    if (x.edel === 'rated' && l.edel_enjoyment == null) return false;
    if (x.edel === 'unrated' && (l.edel_enjoyment != null || l.is_edel_pending === true)) return false;
    if (x.edel === 'pending' && l.is_edel_pending !== true) return false;
    const yn = (mode, v) => mode === 'any' || (mode === 'yes') === v;
    if (!yn(x.twoPlayer, l.two_player === true)) return false;
    if (!yn(x.raw, l.requires_raw_footage === true)) return false;
    if (x.fav !== 'any' && !yn(x.fav, !!(ctx && ctx.isFav && ctx.isFav(l.level_id)))) return false;
    if (x.follow !== 'any' && !yn(x.follow, !!(ctx && ctx.isFollow && ctx.isFollow(l.level_id)))) return false;
    return true;
  }

  // The click history of a note on the Personal list's Notes page: every + and − is kept as { at, d (1 or -1), days (the counter after the click) },
  // oldest first, and only the newest NOTE_HISTORY_MAX are kept. Notes saved before the history existed simply have none yet.
  const NOTE_HISTORY_MAX = 500;
  function addNoteClick(note, dir, at) {
    const list = Array.isArray(note.history) ? note.history : [];
    list.push({ at, d: dir > 0 ? 1 : -1, days: note.days });
    note.history = list.length > NOTE_HISTORY_MAX ? list.slice(-NOTE_HISTORY_MAX) : list;
    return note.history;
  }

  // Discord webhook messages (Components V2). The main process sends what buildWebhook returns; the editor's preview draws the same object.
  // Each notification is a rule: what sets it off (its kind), an optional range of places, and its own message.
  const rule = (group, label, color, title, body, more = {}) => ({ group, label, color, title, body, ...more });
  const list = { range: true, hasMode: true };
  const HOOK_KINDS = {
    placed: rule('List', 'Level placed', '#4ade80', 'New on the list: {level}', '**{level}** was placed at **#{position}** ({mode}).', list),
    raised: rule('List', 'Level moves up', '#22c55e', '{level} moved up', '**#{old_position}** → **#{position}**', list),
    lowered: rule('List', 'Level moves down', '#f87171', '{level} moved down', '**#{old_position}** → **#{position}**', list),
    swapped: rule('List', 'Levels swapped', '#fb923c', '{level}', '{change}', list),
    removed: rule('List', 'Level removed', '#991b1b', '{level} was removed', '{change}', list),
    legacy: rule('List', 'Moved to legacy', '#9a3412', '{level} moved to legacy', '{change}', list),
    subAccepted: rule('Submissions', 'Submission accepted', '#4ade80', 'Accepted: {level}', 'Your leaderboard rank: **#{old_rank}** → **#{rank}**'),
    subDenied: rule('Submissions', 'Submission denied', '#f87171', 'Denied: {level}', '{reason}'),
    subConsideration: rule('Submissions', 'Under consideration', '#94a3b8', '{level}', '{change}'),
    subQueue: rule('Submissions', 'Queue position reached', '#facc15', '{level}', 'You are **#{queue}** in the queue.', { queueLimit: true }),
    followed: rule('Other', 'Followed level changes', '#facc15', '{level}', '{change}\nNow at **#{position}**.'),
    account: rule('Other', 'AREDL notification', '#3b82f6', 'AREDL notification', '{change}', { plain: true }),
  };
  const HOOK_TYPES = Object.fromEntries(Object.entries(HOOK_KINDS).map(([k, v]) => [k, v.label]));
  const HOOK_VARS = ['level', 'position', 'old_position', 'rank', 'old_rank', 'queue', 'status', 'reason', 'level_id', 'mode', 'type', 'change', 'points', 'gddl', 'nlw', 'edel', 'link', 'date', 'time'];
  function hookRule(kind, from) {
    const d = HOOK_KINDS[kind], t = from || {}, s = (x, y, n) => (typeof x === 'string' ? x.slice(0, n) : y), b = (x, y) => (typeof x === 'boolean' ? x : y);
    const place = (v) => (Number.isInteger(+v) && +v > 0 ? +v : null);
    return {
      id: /^[\w-]{1,24}$/.test(t.id) ? t.id : `${kind}-${Math.random().toString(36).slice(2, 8)}`, kind, on: b(t.on, true),
      from: place(t.from), to: place(t.to) ?? (d.queueLimit ? 10 : null), mode: ['classic', 'platformer'].includes(t.mode) ? t.mode : 'any',
      color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : d.color, autoColor: b(t.autoColor, true),
      above: s(t.above, '', 400), title: s(t.title, d.title, 256), body: s(t.body, d.body, 2900), footer: s(t.footer, '{type} • {date}', 400),
      picture: t.picture === 'none' || (t.picture == null && d.plain) ? 'none' : 'large', divider: b(t.divider, true), button: b(t.button, !d.plain), buttonLabel: s(t.buttonLabel, 'Open on AREDL', 80),
    };
  }
  function cleanWebhook(v) {
    const o = v && typeof v === 'object' ? v : {}, s = (x, d, n) => (typeof x === 'string' ? x.slice(0, n) : d), b = (x, d) => (typeof x === 'boolean' ? x : d);
    const old = o.types || {}; // settings saved before there were rules
    const rules = Array.isArray(o.rules) ? o.rules : [['placed', old.newLevel], ['followed', old.follow], ['account', old.account]]
      .filter(([k, t]) => (t ? t.on !== false : k !== 'account')).map(([k, t]) => ({ ...t, id: k, kind: k }));
    return {
      on: b(o.on, false), commands: b(o.commands, false), method: o.method === 'dm' ? 'dm' : 'webhook', userId: /^\d{17,20}$/.test(o.userId) ? o.userId : '',
      pings: b(o.pings, false), name: s(o.name, 'AREDL', 80), avatar: s(o.avatar, '', 500),
      rules: rules.filter(r => r && Object.hasOwn(HOOK_KINDS, r.kind)).slice(0, 30).map(r => hookRule(r.kind, r)),
    };
  }
  // does this thing that happened set the rule off?
  function ruleMatches(r, e) {
    if (!r.on || r.kind !== e.kind) return false;
    const kind = HOOK_KINDS[r.kind];
    if (kind.queueLimit) return e.queue <= r.to && !(e.previousQueue <= r.to);
    if (kind.hasMode && r.mode !== 'any' && r.mode !== (e.mode || 'classic')) return false;
    if (!kind.range || (r.from == null && r.to == null)) return true;
    return [e.position, e.oldPosition].some(p => p != null && p >= (r.from || 1) && p <= (r.to || Infinity));
  }
  function webhookVars(type, level, mode, change, extra = {}, now = Date.now()) {
    const l = level || {}, has = (x) => (x == null || x === '' ? '—' : String(x)), id = /^\d+$/.test(String(l.level_id)) ? String(l.level_id) : '';
    return {
      old_position: has(extra.old_position), rank: has(extra.rank), old_rank: has(extra.old_rank), queue: has(extra.queue), status: has(extra.status), reason: has(extra.reason),
      level: has(l.name), position: has(l.position), level_id: id || '—', mode: mode === 'platformer' ? 'Platformer' : 'Classic', type: HOOK_TYPES[type] || '', change: change || '',
      points: typeof l.points === 'number' ? String(l.points / 10) : '—', gddl: has(l.gddl_tier), nlw: has(l.nlw_tier), edel: has(l.edel_enjoyment),
      link: `https://aredl.net/${mode === 'platformer' ? 'platformer/' : ''}list${id ? `/${id}` : ''}`,
      date: `<t:${Math.floor(now / 1000)}:d>`, time: `<t:${Math.floor(now / 1000)}:R>`,
    };
  }
  function buildWebhook(config, t, vars) {
    const c = cleanWebhook(config);
    // values from outside can't add formatting or pings; the link and the time stay as they are
    const safe = (k, v) => (k === 'link' || k === 'time' || k === 'date' ? v : String(v).replace(/[\\*_~`|[\]]/g, '\\$&').replace(/([@<])/g, '$1\u200b'));
    const fill = (str, n, raw) => str.replace(/\{(\w+)\}/g, (m, k) => (HOOK_VARS.includes(k) ? (raw ? String(vars[k]) : safe(k, vars[k])) : m)).trim().slice(0, n);
    const text = (content) => ({ type: 10, content });
    const title = fill(t.title, 256), body = fill(t.body, 2900), footer = fill(t.footer, 400), above = fill(t.above, 400);
    const main = [title && `### ${title}`, body].filter(Boolean).map(text);
    const picture = vars.image || `https://raw.githubusercontent.com/All-Rated-Extreme-Demon-List/Thumbnails/main/levels/full/${vars.level_id}.webp`;
    const box = [...main];
    if (t.picture !== 'none' && /^\d+$/.test(vars.level_id)) box.push({ type: 12, items: [{ media: { url: picture } }] });
    if (footer) { if (t.divider && box.length) box.push({ type: 14 }); box.push(text(`-# ${footer}`)); }
    if (t.button && t.buttonLabel.trim()) box.push({ type: 1, components: [{ type: 2, style: 5, label: fill(t.buttonLabel, 80, true), url: vars.link }] });
    if (!box.length) box.push(text(title || HOOK_TYPES[t.kind]));
    const out = { flags: 32768, allowed_mentions: { parse: c.pings ? ['everyone', 'roles', 'users'] : [] }, components: [...(above ? [text(above)] : []), { type: 17, accent_color: parseInt(t.color.slice(1), 16), components: box }] };
    if (c.name.trim()) out.username = c.name.trim();
    if (/^https:\/\/\S+$/.test(c.avatar)) out.avatar_url = c.avatar;
    return out;
  }

  // Level search that forgives spelling: exact, start, part, initials, then how few letters differ (from the whole name or one of its words).
  function typoDistance(a, b) {
    let two = [], prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) {
        row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], two[j - 2] + 1);
      }
      two = prev; prev = row;
    }
    return prev[b.length];
  }
  function fuzzyLevels(levels, query, limit = 8) {
    const clean = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const spaced = clean(query), q = spaced.replace(/ /g, '');
    if (!q) return [];
    const near = (t) => 1 - typoDistance(q, t) / Math.max(q.length, t.length);
    return (levels || []).map((level) => {
      const words = clean(level.name).split(' '), n = words.join('');
      let score = n === q ? 100 : n.startsWith(q) ? 90 : n.includes(q) ? 80 : q.length > 1 && words.map(w => w[0]).join('') === q ? 75 : 0;
      if (!score) { const best = Math.max(near(n), ...words.map(w => near(w) * 0.95), near(n.slice(0, q.length)) * 0.9); if (best >= 0.6) score = best * 70; }
      return { level, score };
    }).filter(x => x.score).sort((a, b) => b.score - a.score || (a.level.position ?? 1e9) - (b.level.position ?? 1e9)).slice(0, limit).map(x => x.level);
  }

  return { fuzzyLevels, HOOK_KINDS, hookRule, ruleMatches, HOOK_TYPES, HOOK_VARS, cleanWebhook, webhookVars, buildWebhook, LB_ORDERS, RANK_SORTINGS, RANK_SOURCES, deathRates, rankSeries, rankScale, leaderboardRank, leaderboardScore, whatIfScore, clockText, vizBands, vizLevel, vizDetectRange, vizEaseRange, VIZ_RANGES, CappedMap, peakPerMinute, palettePlacement, pickAwayDock, toAccelerator, newLevelsFrom, describeNewLevels, describeFollowNotices, groupNotifications, parseReleaseNotes, CARD_DEFAULTS, CARD_KINDS, CARD_BLUR, CARD_RANGES, CARD_PRESETS, cleanCardOptions, wrapLines, LEVEL_TOOL_IDS, GD_LENGTHS, GD_OBJECT_CAP, GD_RATES, gdRateOf, parseGdLevel, describeGdLevel, formatGdCount, matchDividers, pairChips, formatGdVersion, formatEditorTime, MOD_MENUS, SUBMISSION_DEVICES, SUBMISSION_LIMITS, isWebUrl, checkSubmission, queueTotal, queuePosition, serverEta, addQueueSample, queueEta, formatEta, isWaitingSubmission, TAG_ROWS, TAG_ORDER, tagNames, normalizeTags, gdSongLink, NOTE_HISTORY_MAX, addNoteClick, tagInfoOf, tagInfoList, tagInfoVersion, loadTagInfo, matchRange, EXTRA_DEFAULT, cleanExtra, extraCount, levelExtraOk };
});
