// Jukebox (the Geode mod fleym.nongd) keeps its own copy of every nong and records which one is selected for each song.
//
//   <game folder>/geode/mods/fleym.nongd/
//       manifest/<songID>.json    one file per song (this is what is read, and in "Risky" what is edited)
//       nongs/<indexID>-<key>.mp3 the nong files Jukebox downloaded
//       settings.json, saved.json, indexes-cache/   (never touched by this app)
//
// A manifest looks like (one line of JSON):
//   { "default": { name, unique_id, artist, filename, path, offset },     the original song
//     "active": "<unique_id of the selected entry; the default's own id when the original is selected>",
//     "locals": [], "youtube": [],
//     "hosted": [ { name, unique_id, artist, path, filename, offset, url, index_id } ] }
//
// "filename" is optional: a song file written by an older Jukebox has no "filename" in default / hosted[] (the nong's file is then the last
// part of its "path", which is always inside nongs/). Such a file is read and edited the way it is, and entries added to it get no "filename" either.
//
// Reading is always allowed. Before anything is written, the folders and the manifest are checked against exactly this
// shape; if an update of Jukebox changed it (a field renamed, added or removed), nothing is written and the reason is shown.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const gd = require('./gd-songs');

const MOD_ID = 'fleym.nongd';
const MAX_MANIFEST_BYTES = 1024 * 1024;
const TOP_KEYS = { default: 'object', active: 'string', locals: 'array', youtube: 'array', hosted: 'array' };
const DEFAULT_KEYS = { name: 'string', unique_id: 'string', artist: 'string', filename: 'string?', path: 'string', offset: 'number' }; // 'type?': may be missing
const HOSTED_KEYS = { name: 'string', unique_id: 'string', artist: 'string', path: 'string', filename: 'string?', offset: 'number', url: 'string', index_id: 'string' };
const SAFE_PART = /^[A-Za-z0-9_-]{1,80}$/;

const jukeboxDir = (gdDir) => path.join(gdDir, 'geode', 'mods', MOD_ID);
const isDir = (d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };
const kindOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);

// The keys of `obj` must be exactly the keys of `spec`, each of the right type.
function shapeProblems(obj, spec, where) {
  const out = [];
  if (kindOf(obj) !== 'object') return [`${where} is not an object.`];
  for (const [k, spec1] of Object.entries(spec)) {
    const optional = spec1.endsWith('?'), t = optional ? spec1.slice(0, -1) : spec1;
    if (!(k in obj)) { if (!optional) out.push(`${where} no longer has “${k}”.`); }
    else if (kindOf(obj[k]) !== t) out.push(`${where}.${k} is no longer ${t === 'array' ? 'a list' : 'a ' + t}.`);
  }
  for (const k of Object.keys(obj)) if (!(k in spec)) out.push(`${where} has a new field “${k}”.`);
  return out;
}

function validateManifest(m) {
  const out = shapeProblems(m, TOP_KEYS, 'The song file');
  if (out.length) return out;
  out.push(...shapeProblems(m.default, DEFAULT_KEYS, 'default'));
  m.hosted.forEach((h, i) => out.push(...shapeProblems(h, HOSTED_KEYS, `hosted[${i}]`)));
  if (out.length) return out;
  const ids = [m.default.unique_id];
  for (const list of [m.locals, m.youtube, m.hosted]) for (const e of list) {
    if (kindOf(e) !== 'object' || typeof e.unique_id !== 'string') { out.push('An entry has no unique_id.'); return out; }
    ids.push(e.unique_id);
  }
  if (!ids.includes(m.active)) out.push('The selected entry is not in the list.');
  if (new Set(ids).size !== ids.length) out.push('Two entries share an ID.');
  return out;
}

// Is Jukebox there, and does its folder look the way this app expects?
function inspect(gdDir) {
  const dir = jukeboxDir(gdDir), out = { installed: false, dir, ok: false, problems: [] };
  if (typeof gdDir !== 'string' || !isDir(dir)) return out;
  out.installed = true;
  for (const sub of ['manifest', 'nongs']) if (!isDir(path.join(dir, sub))) out.problems.push(`Jukebox’s “${sub}” folder is missing.`);
  for (const f of ['settings.json', 'saved.json']) {
    try { const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); if (kindOf(j) !== 'object') out.problems.push(`${f} has an unexpected format.`); }
    catch { out.problems.push(`${f} is missing or cannot be read.`); }
  }
  out.ok = !out.problems.length;
  return out;
}

const manifestFile = (gdDir, songId) => path.join(jukeboxDir(gdDir), 'manifest', `${songId}.json`);

// Jukebox's record for one song: { exists, ok, problems, data }.
function readSong(gdDir, songId) {
  if (!gd.isSongId(songId)) return { exists: false, ok: false, problems: ['Invalid song ID.'], data: null };
  const file = manifestFile(gdDir, songId);
  let text;
  try {
    if (fs.statSync(file).size > MAX_MANIFEST_BYTES) return { exists: true, ok: false, problems: ['The song file is unexpectedly large.'], data: null };
    text = fs.readFileSync(file, 'utf8');
  } catch (err) { return err.code === 'ENOENT' ? { exists: false, ok: false, problems: [], data: null } : { exists: true, ok: false, problems: ['The song file cannot be read.'], data: null }; }
  let data;
  try { data = JSON.parse(text); } catch { return { exists: true, ok: false, problems: ['The song file is not valid JSON.'], data: null }; }
  const problems = validateManifest(data);
  return { exists: true, ok: !problems.length, problems, data };
}

// The name of a nong's file inside nongs/: its "filename", or (older song files) the last part of its "path". Only a plain name is ever used,
// and always inside Jukebox's own nongs/ folder, never the stored path itself.
const SAFE_FILE = /^[A-Za-z0-9_.-]{1,200}$/;
function fileOf(e) {
  const name = typeof e.filename === 'string' && e.filename ? e.filename : (typeof e.path === 'string' ? e.path.split(/[\\/]/).pop() : '');
  return SAFE_FILE.test(name) && !/^\.+$/.test(name) ? name : null;
}

// What the page shows: the original, the selected entry and which nongs Jukebox already has.
function summarize(gdDir, data) {
  const dir = jukeboxDir(gdDir), d = data.default;
  const all = [...data.locals.map(e => ({ e, kind: 'local' })), ...data.youtube.map(e => ({ e, kind: 'youtube' })), ...data.hosted.map(e => ({ e, kind: 'hosted' }))];
  const sel = data.active === d.unique_id ? null : all.find(x => x.e.unique_id === data.active);
  return {
    original: { id: d.unique_id, name: d.name, artist: d.artist },
    active: data.active === d.unique_id ? { id: d.unique_id, name: d.name, artist: d.artist, isDefault: true, kind: 'default' }
      : { id: data.active, name: String(sel.e.name ?? ''), artist: String(sel.e.artist ?? ''), isDefault: false, kind: sel.kind },
    hosted: data.hosted.map(h => { const f = fileOf(h); return { id: h.unique_id, hasFile: !!f && fs.existsSync(path.join(dir, 'nongs', f)) }; }),
  };
}

function writeManifest(file, data) {
  const tmp = `${file}.aredl-tmp`;
  try { fs.writeFileSync(tmp, JSON.stringify(data)); fs.renameSync(tmp, file); } catch (err) { try { fs.unlinkSync(tmp); } catch { /* nothing to remove */ } throw err; }
}

// A record for a song Jukebox has not seen yet, in exactly the shape it writes itself (the original is the game's <songID>.mp3).
function freshSong(gdDir, songId, info) {
  const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
  const id = Array.from(crypto.randomBytes(16), b => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[b % 62]).join('');
  const name = clean(info && info.name, 200) || `Song ${songId}`;
  return { default: { name, unique_id: id, artist: clean(info && info.artist, 200), filename: `${songId}.mp3`, path: path.join(gdDir, `${songId}.mp3`), offset: 0 }, active: id, locals: [], youtube: [], hosted: [] };
}

// Shared checks for every write: Jukebox folder and this song's file must have exactly the expected shape.
// `create` ({ name, artist }) allows a missing song file to be made.
function writable(gdDir, songId, create) {
  if (!gd.isSongId(songId)) throw new Error('Invalid song ID.');
  const j = inspect(gdDir);
  if (!j.installed) throw new Error('Jukebox was not found.');
  if (!j.ok) throw new Error(`Jukebox’s folder is not the way this app expects (${j.problems[0]}), so nothing was changed.`);
  const r = readSong(gdDir, songId);
  if (!r.exists) {
    if (!create) throw new Error('Jukebox has no entry for this song yet.');
    const data = freshSong(gdDir, songId, create);
    if (validateManifest(data).length) throw new Error('A new Jukebox entry could not be made in the format this app knows.');
    return data;
  }
  if (!r.ok) throw new Error(`Jukebox’s file for this song is not the way this app expects (${r.problems[0]}), so nothing was changed.`);
  return r.data;
}

// Adds a nong to Jukebox (its mp3 into nongs/, an entry in the song's file) and selects it. The game's own <songID>.mp3 is never touched.
// When Jukebox has no file for the song and `create` is given, one is made (undo removes it again).
function installNong({ gdDir, songId, nong, srcFile, backupDir, label, create }) {
  const data = writable(gdDir, songId, create);
  if (!nong || !SAFE_PART.test(nong.key || '') || !SAFE_PART.test(nong.indexId || '')) throw new Error('This nong cannot be added to Jukebox.');
  if (!gd.isMp3File(srcFile)) throw new Error('The downloaded file is not an mp3, so Jukebox was not changed.');
  const dir = jukeboxDir(gdDir), filename = `${nong.indexId}-${nong.key}.mp3`, nongPath = path.join(dir, 'nongs', filename), file = manifestFile(gdDir, songId);
  const entry = { name: String(nong.name), unique_id: nong.key, artist: String(nong.artist || ''), path: nongPath, filename, offset: Number.isFinite(nong.offset) ? nong.offset : 0, url: String(nong.url), index_id: nong.indexId };
  if (!('filename' in data.default)) delete entry.filename; // a song file written by an older Jukebox has no filename: the entry matches it
  const i = data.hosted.findIndex(h => h.unique_id === nong.key);
  if (i >= 0) data.hosted[i] = entry; else data.hosted.push(entry);
  data.active = nong.key;
  if (validateManifest(data).length) throw new Error('The change would not match Jukebox’s format, so nothing was changed.');
  gd.snapshot({ backupDir, files: [file, nongPath], label, songId, kind: 'jukebox' });
  const tmp = `${nongPath}.aredl-tmp`;
  try {
    fs.copyFileSync(srcFile, tmp); fs.renameSync(tmp, nongPath);
    writeManifest(file, data);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch { /* nothing to remove */ }
    try { gd.restoreSnapshot({ backupDir, roots: [dir] }); } catch { /* the backup stays for a manual undo */ }
    throw err;
  }
  return { file, nongPath };
}

// Selects an entry Jukebox already has (the original, or a nong whose file is there).
function selectEntry({ gdDir, songId, uniqueId, backupDir, label }) {
  const data = writable(gdDir, songId);
  const dir = jukeboxDir(gdDir);
  if (uniqueId !== data.default.unique_id) {
    const h = data.hosted.find(x => x.unique_id === uniqueId);
    if (!h) throw new Error('Jukebox does not have that nong for this song.');
    const f = fileOf(h);
    if (!f || !fs.existsSync(path.join(dir, 'nongs', f))) throw new Error('Jukebox’s file for that nong is missing, so it cannot be selected.');
  }
  data.active = uniqueId;
  if (validateManifest(data).length) throw new Error('The change would not match Jukebox’s format, so nothing was changed.');
  const file = manifestFile(gdDir, songId);
  gd.snapshot({ backupDir, files: [file], label, songId, kind: 'jukebox' });
  writeManifest(file, data);
  return { file };
}

// Does any other song's file in Jukebox's manifest folder mention this nong file? (Two songs can share one file, so it is only deleted when none does.)
// A file that cannot be read counts as "yes": the nong file is kept when there is any doubt.
function usedByOtherSong(gdDir, songId, filename) {
  const folder = path.join(jukeboxDir(gdDir), 'manifest');
  let names;
  try { names = fs.readdirSync(folder); } catch { return true; }
  for (const n of names) {
    if (!/\.json$/i.test(n) || n === `${songId}.json`) continue;
    try {
      const f = path.join(folder, n);
      if (fs.statSync(f).size > MAX_MANIFEST_BYTES) return true;
      if (fs.readFileSync(f, 'utf8').includes(filename)) return true;
    } catch { return true; }
  }
  return false;
}

// Removes a nong Jukebox already has for a song: its entry in the song's file and, when no other song uses it, its mp3 in nongs/.
// When the nong was the selected one, the original is selected again. The game's own <songID>.mp3 is never touched.
function removeNong({ gdDir, songId, uniqueId, backupDir, label }) {
  const data = writable(gdDir, songId);
  const i = data.hosted.findIndex(h => h.unique_id === uniqueId);
  if (i < 0) throw new Error('Jukebox does not have that nong for this song.');
  const entry = data.hosted[i], dir = jukeboxDir(gdDir), file = manifestFile(gdDir, songId);
  data.hosted.splice(i, 1);
  if (data.active === uniqueId) data.active = data.default.unique_id;
  if (validateManifest(data).length) throw new Error('The change would not match Jukebox’s format, so nothing was changed.');
  let nongPath = null; // only a plain file name, and always inside nongs/ (fileOf), never the stored path itself
  const name = fileOf(entry);
  if (name) {
    const candidate = path.join(dir, 'nongs', name);
    let isFile = false; try { isFile = fs.statSync(candidate).isFile(); } catch { /* not there */ }
    if (isFile && !usedByOtherSong(gdDir, songId, name)) nongPath = candidate;
  }
  gd.snapshot({ backupDir, files: nongPath ? [file, nongPath] : [file], label, songId, kind: 'jukebox' });
  try {
    writeManifest(file, data);
    if (nongPath) fs.unlinkSync(nongPath);
  } catch (err) {
    try { gd.restoreSnapshot({ backupDir, roots: [dir] }); } catch { /* the backup stays for a manual undo */ }
    throw err;
  }
  return { file, deletedFile: !!nongPath };
}

module.exports = { MOD_ID, fileOf, jukeboxDir, validateManifest, inspect, readSong, summarize, installNong, selectEntry, removeNong };
