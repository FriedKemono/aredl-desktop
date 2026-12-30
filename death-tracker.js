// Reads the data of the Geode mod "Death Tracker" (elohmrow.death_tracker). Read only: nothing here writes, and nothing talks to the network.
//
// Where it keeps things (plain JSON, checked against a real save):
//   <GD data folder>/geode/mods/elohmrow.death_tracker/          Windows  %LOCALAPPDATA%\GeometryDash\geode\mods\elohmrow.death_tracker
//     settings.json        "save-path-new": the folder the levels are saved in (when moved)         Mac  ~/Library/Application Support/GeometryDash/geode/mods/…
//     levels/<GD level id>/
//       metadata           { levelName, attempts (the game's), realEndPercent, … }
//       general.dt         two layouts, both read here:
//                            new  { deaths: { entries: [{ endUnits, deaths, occurrences: [{ runEndTimestamp, cheated }] }] },
//                                   runs:   { entries: [{ startUnits, endUnits, deaths, occurrences: [{ runStartTimestamp, runEndTimestamp, cheated }] }] },
//                                   newBests: [percent (decimal)…], playtimeGeneral / playtimePaused / playtimeDead: { playtimeF0, playtimeRuns } (nanoseconds) }
//                                 units: 1,000,000 per percent (100,000,000 = 100 %); a death at 571,572 units is "0 %". Deaths marked cheated are not counted.
//                            old  { deaths: { "<percent>": count }, runs: { "<a-b>": count }, newBests: [percent…], currentBest, playtime* }
//       sessions/<n>.dt    { lastPlayed, sessionStartDate (unix seconds; 0 = the data from before sessions), timeRanges: [{ start, end }], data: { newBests, playtime* … } }
//                          In the new layout a session holds no deaths itself: its deaths and runs are the ones of general.dt whose time lies in its timeRanges.
//                          (Checked against a real save: general 4,749 attempts = 2,186 from 0 + 2,628 in runs − 65 cheated; one session 739 = 327 + 412.)


const fs = require('fs');
const path = require('path');

const MOD_ID = 'elohmrow.death_tracker';
const MAX_FILE = 24 * 1024 * 1024, MAX_SESSIONS = 400, MAX_ENTRIES = 60000;
const isLevelId = (id) => /^\d{1,10}$/.test(String(id));

// Is the mod itself there? Its save folder stays behind after uninstalling, so only Geode's package beside the game counts.
function modPresent(program, platform = process.platform) {
  if (typeof program !== 'string' || !program) return false;
  const base = platform === 'darwin' ? path.join(program, 'Contents') : path.dirname(program);
  return fs.existsSync(path.join(base, 'geode', 'mods', `${MOD_ID}.geode`));
}

// the mod's folder inside each place the game keeps its data
function modFolders(gdDirs) {
  return [...new Set((gdDirs || []).filter(d => typeof d === 'string' && d).map(d => path.join(d, 'geode', 'mods', MOD_ID)))];
}

function readJson(file) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > MAX_FILE) return null;
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    return v && typeof v === 'object' ? v : null;
  } catch { return null; }
}
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

// The first mod folder that exists -> { installed, dir, levelsDir }. The mod's own "save-path-new" setting wins when that folder exists.
function inspect(gdDirs) {
  for (const dir of modFolders(gdDirs)) {
    if (!isDir(dir)) continue;
    const s = readJson(path.join(dir, 'settings.json'));
    const custom = s && typeof s['save-path-new'] === 'string' && path.isAbsolute(s['save-path-new']) ? s['save-path-new'] : '';
    const levelsDir = custom && isDir(custom) ? custom : path.join(dir, 'levels');
    return { installed: true, dir, levelsDir, hasLevels: isDir(levelsDir) };
  }
  return { installed: false, dir: '', levelsDir: '', hasLevels: false };
}

// the level ids that have data (a folder named by the id, with at least a general.dt or a session)
function listLevels(levelsDir) {
  let names = [];
  try { names = fs.readdirSync(levelsDir); } catch { return []; }
  return names.filter(n => isLevelId(n) && isDir(path.join(levelsDir, n))).filter(n => {
    const d = path.join(levelsDir, n);
    return fs.existsSync(path.join(d, 'general.dt')) || isDir(path.join(d, 'sessions'));
  });
}

const UNITS_PER_PERCENT = 1000000;
const pct = (u) => Math.max(0, Math.min(100, Math.floor(Number(u) / UNITS_PER_PERCENT)));
const num = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
const seconds = (ns) => Math.floor(num(ns) / 1e9); // whole seconds, rounded down like the mod shows them
const occurrencesOf = (e) => (e && Array.isArray(e.occurrences) ? e.occurrences : []);
const playtimeOf = (d) => {
  const one = (o) => ({ f0: seconds(o && o.playtimeF0), runs: seconds(o && o.playtimeRuns) });
  return { general: one(d && d.playtimeGeneral), paused: one(d && d.playtimePaused), dead: one(d && d.playtimeDead) };
};

// What one block of data (the whole level, or one session) holds, counted the way the mod counts it (deaths marked cheated are left out):
// { f0: { percent: count }, runs: [[from, to, count]…] (sorted), total, newBests: [percent…], playtime }
// `within(ts)` keeps only what happened at those times (a session's time ranges); null keeps everything.
function aggregate(d, within) {
  const out = { f0: {}, runs: [], total: 0, newBests: [], playtime: playtimeOf(d) };
  if (!d || typeof d !== 'object') return out;
  const runs = new Map();
  const addRun = (a, b, n) => { if (n > 0) { const k = a * 1000 + b; runs.set(k, (runs.get(k) || 0) + n); out.total += n; } };
  if (d.deaths && Array.isArray(d.deaths.entries)) {
    for (const e of d.deaths.entries.slice(0, MAX_ENTRIES)) {
      const p = pct(e && e.endUnits);
      for (const o of occurrencesOf(e)) if (o && !o.cheated && (!within || within(o.runEndTimestamp))) { out.f0[p] = (out.f0[p] || 0) + 1; out.total++; }
    }
    const rs = d.runs && Array.isArray(d.runs.entries) ? d.runs.entries : [];
    for (const e of rs.slice(0, MAX_ENTRIES)) {
      const a = pct(e && e.startUnits), b = pct(e && e.endUnits);
      let n = 0; for (const o of occurrencesOf(e)) if (o && !o.cheated && (!within || within(o.runEndTimestamp))) n++;
      addRun(a, b, n);
    }
  } else if (d.deaths && typeof d.deaths === 'object') { // the older layout: counts, no times (a session keeps its own counts)
    for (const [k, v] of Object.entries(d.deaths)) { const p = Number(k); if (Number.isInteger(p) && p >= 0 && p <= 100 && num(v)) { out.f0[p] = Math.round(v); out.total += Math.round(v); } }
    for (const [k, v] of Object.entries(d.runs && typeof d.runs === 'object' ? d.runs : {})) {
      const m = /^\s*(\d{1,3})\s*[-–]\s*(\d{1,3})\s*%?\s*$/.exec(k);
      if (m && Number(m[1]) <= 100 && Number(m[2]) <= 100) addRun(Number(m[1]), Number(m[2]), Math.round(num(v)));
    }
  }
  out.runs = [...runs.entries()].map(([k, n]) => [Math.floor(k / 1000), k % 1000, n]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  out.newBests = (Array.isArray(d.newBests) ? d.newBests : []).filter(p => Number.isFinite(p) && p >= 0 && p <= 100).map(Math.floor).slice(0, 500);
  return out;
}

// everything the mod knows about one level, or null
function readLevel(levelsDir, id) {
  if (!isLevelId(id) || !levelsDir) return null;
  const dir = path.join(levelsDir, String(id));
  if (path.dirname(dir) !== path.resolve(levelsDir) && path.dirname(dir) !== levelsDir) return null;
  if (!isDir(dir)) return null;
  const meta = readJson(path.join(dir, 'metadata')) || {};
  const generalRaw = readJson(path.join(dir, 'general.dt'));
  let files = [];
  try { files = fs.readdirSync(path.join(dir, 'sessions')).filter(f => /^\d{1,12}\.dt$/.test(f)).slice(0, MAX_SESSIONS); } catch { /* no sessions */ }
  const sessions = files.map(f => {
    const s = readJson(path.join(dir, 'sessions', f));
    if (!s) return null;
    const start = Number.isFinite(s.sessionStartDate) ? s.sessionStartDate : 0, last = Number.isFinite(s.lastPlayed) ? s.lastPlayed : 0;
    let ranges = (Array.isArray(s.timeRanges) ? s.timeRanges : []).filter(r => r && Number.isFinite(r.start) && Number.isFinite(r.end)).map(r => [r.start, r.end]);
    if (!ranges.length && start) ranges = [[start, last || start]];
    const sd = s.data && typeof s.data === 'object' ? s.data : {};
    // the new layout keeps no deaths in a session: they are the general ones that happened inside its time ranges
    const fromGeneral = generalRaw && generalRaw.deaths && Array.isArray(generalRaw.deaths.entries) && sd.deaths && Array.isArray(sd.deaths.entries) && start;
    let agg;
    if (fromGeneral) {
      const within = (t) => ranges.some(([a, b]) => t >= a && t <= b);
      agg = aggregate({ ...generalRaw, newBests: sd.newBests, playtimeGeneral: sd.playtimeGeneral, playtimePaused: sd.playtimePaused, playtimeDead: sd.playtimeDead }, within);
    } else agg = aggregate(sd, null);
    return { start, last, ranges, agg };
  }).filter(Boolean).sort((a, b) => (a.start || a.last) - (b.start || b.last));
  return {
    id: String(id),
    name: typeof meta.levelName === 'string' ? meta.levelName.slice(0, 120) : '',
    attempts: Math.round(num(meta.attempts)),            // the game's own attempt count
    endPercent: Number.isFinite(meta.realEndPercent) ? Math.max(1, Math.min(100, Math.round(meta.realEndPercent))) : 100,
    general: aggregate(generalRaw, null),
    sessions,
  };
}

module.exports = { MOD_ID, modPresent, modFolders, inspect, listLevels, readLevel, aggregate, isLevelId, UNITS_PER_PERCENT };
