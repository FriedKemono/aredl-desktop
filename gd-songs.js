// Geometry Dash's song folder: finding it, checking it, and putting a nong in it without losing the song that was there.
//
// How the game stores songs (Windows and Mac are the same):
//   - Newgrounds songs are plain files named <songID>.mp3 in the game's data folder, the one that also holds CCGameManager.dat.
//       Windows  %LOCALAPPDATA%\GeometryDash
//       Mac      ~/Library/Application Support/GeometryDash
//   - Replacing a song with a nong means putting a file with the same name (<songID>.mp3) there.
//   - The in-game option "Change custom songs location" can move the songs into the game's Resources folder instead,
//     so the folder can be chosen by hand. A hand-picked folder is only accepted if it already holds the game's save
//     files or song files (see `inspectFolder`).
//   - Music-library songs (IDs from 10,000,000) and the built-in level songs are not Newgrounds songs and are never touched.
//
// Nothing here talks to the network. main.js downloads the file and passes it in.

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const MAX_SONG_ID = 9999999;      // IDs from 10,000,000 belong to the game's own music library
const SAVE_FILES = ['CCGameManager.dat', 'CCLocalLevels.dat', 'CCGameManager2.dat', 'CCLocalLevels2.dat'];
const SONG_FILE = /^\d{1,7}\.(mp3|ogg)$/i;

const isSongId = (id) => Number.isInteger(id) && id >= 1 && id <= MAX_SONG_ID;

// Where the game keeps its data on this computer (null when the platform has no known place).
function candidateFolders(platform = process.platform, env = process.env, home = os.homedir()) {
  if (platform === 'win32') {
    const base = env.LOCALAPPDATA || (home ? path.join(home, 'AppData', 'Local') : '');
    return base ? [path.join(base, 'GeometryDash')] : [];
  }
  if (platform === 'darwin') return home ? [path.join(home, 'Library', 'Application Support', 'GeometryDash')] : [];
  return [];
}

// Is this folder the game's? It must exist and hold the game's save files, or at least one downloaded song.
function inspectFolder(dir) {
  const out = { ok: false, hasSave: false, songs: 0, reason: '' };
  if (typeof dir !== 'string' || !dir || !path.isAbsolute(dir)) { out.reason = 'No folder chosen.'; return out; }
  let names;
  try {
    if (!fs.statSync(dir).isDirectory()) { out.reason = 'That is not a folder.'; return out; }
    names = fs.readdirSync(dir);
  } catch { out.reason = 'The folder does not exist or cannot be read.'; return out; }
  out.hasSave = names.some(n => SAVE_FILES.includes(n));
  out.songs = names.filter(n => SONG_FILE.test(n)).length;
  out.ok = out.hasSave || out.songs > 0;
  if (!out.ok) out.reason = 'This does not look like Geometry Dash’s folder: it has no game save file and no downloaded songs.';
  return out;
}

// The first known place that checks out, or null.
function detectFolder(opts = {}) {
  for (const dir of candidateFolders(opts.platform, opts.env, opts.home)) if (inspectFolder(dir).ok) return dir;
  return null;
}

// What kind of audio is this? Only the first bytes are looked at (a failed download is often an HTML page).
function audioKind(buf) {
  if (!buf || buf.length < 4) return null;
  if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) return 'mp3';           // "ID3"
  if (buf[0] === 0xFF && (buf[1] & 0xE0) === 0xE0 && (buf[1] & 0x06) !== 0) return 'mp3'; // MPEG frame sync (layer bits not 00)
  if (buf.toString('latin1', 0, 4) === 'OggS') return 'ogg';
  if (buf.toString('latin1', 0, 4) === 'fLaC') return 'flac';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.length >= 12 && buf.toString('latin1', 8, 12) === 'WAVE') return 'wav';
  if (buf.length >= 12 && buf.toString('latin1', 4, 8) === 'ftyp') return 'm4a';
  return null;
}

// A name that is safe to use as a file name on both systems.
function safeFileName(text, fallback = 'song') {
  const s = String(text || '').replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '').slice(0, 120);
  return s || fallback;
}

// Is the game running? true / false, or null when that could not be found out (then nothing is blocked).
function gameRunning(platform = process.platform) {
  return new Promise((resolve) => {
    if (platform === 'win32') {
      execFile('tasklist', ['/FO', 'CSV', '/NH'], { timeout: 8000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
        if (err) return resolve(null);
        resolve(/"geometry\s?dash\.exe"/i.test(String(out)));
      });
    } else if (platform === 'darwin') {
      execFile('pgrep', ['-f', 'Geometry Dash.app/Contents/MacOS'], { timeout: 8000 }, (err) => {
        if (!err) return resolve(true);
        resolve(err.code === 1 ? false : null); // pgrep exits 1 when nothing matched
      });
    } else resolve(null);
  });
}

// ---- starting the game ----
// The game is started the way it is installed here, never through a Steam address when Steam does not have it (Steam would offer to
// install it instead). Looked at in this order: the program chosen by hand, a Steam install (started through Steam, which keeps the
// game's Steam features working), an Epic Games install, then the usual folders. When nothing is found main.js asks for the program once.
//   Windows  GeometryDash.exe        Mac  Geometry Dash.app
const STEAM_APP_ID = '322170';
const GAME_PROGRAM = { win32: /^geometry ?dash\.exe$/i, darwin: /^geometry dash\.app$/i };
const GAME_PROGRAM_NAME = { win32: 'GeometryDash.exe', darwin: 'Geometry Dash.app' };

// Is this the game's program (by name, and it exists)? Only such a file is ever started.
function isGameProgram(file, platform = process.platform) {
  if (typeof file !== 'string' || !file || !path.isAbsolute(file)) return false;
  const re = GAME_PROGRAM[platform];
  if (!re || !re.test(path.basename(file))) return false;
  try { const st = fs.statSync(file); return platform === 'darwin' ? st.isDirectory() : st.isFile(); } catch { return false; }
}

// "path" lines of Steam's libraryfolders.vdf (backslashes are doubled in the file)
function parseLibraryFolders(text) {
  const out = []; const re = /"path"\s+"([^"]+)"/gi; let m;
  while ((m = re.exec(String(text || '')))) out.push(m[1].replace(/\\\\/g, '\\'));
  return out;
}
// "installdir" of an appmanifest_<id>.acf: a plain folder name, nothing that leaves steamapps/common
function parseInstallDir(text) {
  const m = /"installdir"\s+"([^"]+)"/i.exec(String(text || ''));
  return m && !/[\\/]/.test(m[1]) && m[1] !== '..' && m[1] !== '.' ? m[1] : null;
}
const readText = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };

// Where Steam is installed (Windows: the registry says; the usual folders as a fallback)
function steamRegistryPath() {
  return new Promise((resolve) => {
    execFile('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { timeout: 5000, windowsHide: true }, (err, out) => {
      if (err) return resolve('');
      const m = /SteamPath\s+REG_SZ\s+(.+)/i.exec(String(out));
      resolve(m ? m[1].trim().replace(/\//g, '\\') : '');
    });
  });
}
async function steamRoots(platform, env, home, steamPath) {
  const roots = [];
  if (platform === 'win32') {
    const reg = steamPath !== undefined ? steamPath : await steamRegistryPath();
    if (reg) roots.push(reg);
    for (const base of [env['ProgramFiles(x86)'], env.ProgramFiles]) if (base) roots.push(path.join(base, 'Steam'));
  } else if (platform === 'darwin' && home) roots.push(path.join(home, 'Library', 'Application Support', 'Steam'));
  return [...new Set(roots)];
}

// The game's program inside a Steam library, when Steam has it installed (its appmanifest exists and the program is there)
async function steamInstall(platform, env, home, steamPath) {
  const libraries = new Set();
  for (const root of await steamRoots(platform, env, home, steamPath)) {
    libraries.add(root);
    parseLibraryFolders(readText(path.join(root, 'steamapps', 'libraryfolders.vdf'))).forEach(l => libraries.add(l));
  }
  for (const lib of libraries) {
    const dir = parseInstallDir(readText(path.join(lib, 'steamapps', `appmanifest_${STEAM_APP_ID}.acf`)));
    if (!dir) continue;
    const base = path.join(lib, 'steamapps', 'common', dir);
    const names = platform === 'darwin' ? ['Geometry Dash.app'] : ['GeometryDash.exe', 'Geometry Dash.exe'];
    for (const n of names) if (isGameProgram(path.join(base, n), platform)) return path.join(base, n);
  }
  return null;
}

// Epic Games (Windows): its launcher keeps one .item file per installed game with the folder and the program
function epicInstall(platform, env) {
  if (platform !== 'win32') return null;
  const dir = path.join(env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  let names; try { names = fs.readdirSync(dir).filter(n => /\.item$/i.test(n)); } catch { return null; }
  for (const n of names) {
    let j; try { j = JSON.parse(readText(path.join(dir, n))); } catch { continue; }
    if (!j || typeof j.InstallLocation !== 'string' || typeof j.LaunchExecutable !== 'string') continue;
    if (!/geometry ?dash/i.test(`${j.DisplayName || ''} ${j.AppName || ''}`)) continue;
    const file = path.join(j.InstallLocation, j.LaunchExecutable);
    if (isGameProgram(file, platform)) return file;
  }
  return null;
}

// The usual places a copy that is neither Steam's nor Epic's is kept
function commonPrograms(platform, env, home) {
  if (platform === 'win32') {
    const bases = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs')].filter(Boolean);
    return [...bases.map(b => path.join(b, 'Geometry Dash', 'GeometryDash.exe')), 'C:\\Games\\Geometry Dash\\GeometryDash.exe'];
  }
  if (platform === 'darwin') return ['/Applications/Geometry Dash.app', home && path.join(home, 'Applications', 'Geometry Dash.app')].filter(Boolean);
  return [];
}

// How to start the game on this computer: { via: 'steam' } (a Steam install), { via: 'program', path } or null (not found).
async function findGame(opts = {}) {
  const platform = opts.platform || process.platform, env = opts.env || process.env, home = opts.home !== undefined ? opts.home : os.homedir();
  if (opts.saved && isGameProgram(opts.saved, platform)) return { via: 'program', path: opts.saved, chosen: true };
  const steam = await steamInstall(platform, env, home, opts.steamPath);
  if (steam) return { via: 'steam', path: steam };
  const epic = epicInstall(platform, env);
  if (epic) return { via: 'program', path: epic };
  for (const file of commonPrograms(platform, env, home)) if (isGameProgram(file, platform)) return { via: 'program', path: file };
  return null;
}

// ---- the one backup ----
// Before the app changes anything in the game's or Jukebox's files, it copies those files into `backupDir` (a folder named
// "gd-backup") after emptying it, so there is only ever one backup: the state just before the latest change.
// Undoing puts those files back (or removes the ones that did not exist before) and empties the folder.
const BACKUP_DIR_NAME = 'gd-backup';
const inside = (root, file) => { const rel = path.relative(root, file); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel); };
function clearBackup(backupDir) {
  if (path.basename(backupDir) !== BACKUP_DIR_NAME) throw new Error('Refusing to empty a folder that is not the backup folder.');
  fs.rmSync(backupDir, { recursive: true, force: true });
}
function snapshot({ backupDir, files, label, songId, kind }) {
  clearBackup(backupDir);
  fs.mkdirSync(backupDir, { recursive: true });
  const list = files.map((file, n) => {
    const existed = fs.existsSync(file);
    if (existed) {
      const copy = path.join(backupDir, `f${n}`);
      fs.copyFileSync(file, copy);
      if (fs.statSync(copy).size !== fs.statSync(file).size) throw new Error('The backup could not be made, so nothing was changed.');
    }
    return { path: file, existed, n };
  });
  fs.writeFileSync(path.join(backupDir, 'info.json'), JSON.stringify({ at: Date.now(), label: String(label || '').slice(0, 200), songId: songId ?? null, kind: kind || 'song', files: list }));
  return list;
}
function snapshotInfo(backupDir) {
  try {
    const i = JSON.parse(fs.readFileSync(path.join(backupDir, 'info.json'), 'utf8'));
    if (!i || !Array.isArray(i.files)) return null;
    return { at: Number(i.at) || 0, label: String(i.label || ''), songId: Number.isInteger(i.songId) ? i.songId : null, kind: i.kind === 'jukebox' ? 'jukebox' : 'song', files: i.files.length };
  } catch { return null; }
}
// roots: the folders the backed-up files are allowed to be in (a damaged info file must not be able to point elsewhere).
function restoreSnapshot({ backupDir, roots }) {
  let info;
  try { info = JSON.parse(fs.readFileSync(path.join(backupDir, 'info.json'), 'utf8')); } catch { throw new Error('There is no backup to go back to.'); }
  if (!info || !Array.isArray(info.files) || !info.files.length) throw new Error('There is no backup to go back to.');
  for (const f of info.files) {
    if (!f || typeof f.path !== 'string' || !roots.some(r => inside(r, f.path))) throw new Error('The backup refers to a file outside the game folders, so it was not used.');
    if (f.existed && !fs.existsSync(path.join(backupDir, `f${f.n}`))) throw new Error('A file in the backup is missing, so nothing was changed.');
  }
  for (const f of info.files) {
    if (f.existed) {
      const tmp = `${f.path}.aredl-tmp`;
      try { fs.copyFileSync(path.join(backupDir, `f${f.n}`), tmp); fs.renameSync(tmp, f.path); } catch (err) { try { fs.unlinkSync(tmp); } catch { /* nothing to remove */ } throw err; }
    } else { try { fs.unlinkSync(f.path); } catch (err) { if (err.code !== 'ENOENT') throw err; } }
  }
  clearBackup(backupDir);
  return { files: info.files.length, label: String(info.label || ''), songId: Number.isInteger(info.songId) ? info.songId : null };
}

const isMp3File = (file) => {
  const head = Buffer.alloc(16);
  const fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, head, 0, 16, 0); } finally { fs.closeSync(fd); }
  return audioKind(head) === 'mp3';
};

// Puts `srcFile` (an mp3) in the game folder as <id>.mp3 ("Safe" level).
//  - the folder must pass inspectFolder, the ID must be a Newgrounds-range ID, the file must really be an mp3;
//  - the file that is there now is backed up first (the one backup);
//  - the new file is written beside the target and renamed over it, so a failure leaves the old song in place.
// When there is no <id>.mp3 yet the file is simply created (and undoing removes it again).
function installSong({ dir, id, srcFile, backupDir, label }) {
  if (!isSongId(id)) throw new Error('This song ID is not one the game downloads from Newgrounds, so it cannot be replaced.');
  const check = inspectFolder(dir);
  if (!check.ok) throw new Error(check.reason);
  if (!isMp3File(srcFile)) throw new Error('The downloaded file is not an mp3, so it was not put in the game folder.');
  const target = path.join(dir, `${id}.mp3`), existed = fs.existsSync(target);
  snapshot({ backupDir, files: [target], label, songId: id, kind: 'song' });
  const tmp = `${target}.aredl-tmp`;
  try { fs.copyFileSync(srcFile, tmp); fs.renameSync(tmp, target); } catch (err) { try { fs.unlinkSync(tmp); } catch { /* nothing to remove */ } throw err; }
  return { target, replaced: existed };
}

module.exports = { steamRegistryPath, MAX_SONG_ID, BACKUP_DIR_NAME, STEAM_APP_ID, GAME_PROGRAM_NAME, isSongId, candidateFolders, inspectFolder, detectFolder, audioKind, isMp3File, safeFileName, gameRunning, isGameProgram, parseLibraryFolders, parseInstallDir, findGame, snapshot, snapshotInfo, restoreSnapshot, installSong };
