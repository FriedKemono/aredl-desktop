const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const gd = require('../gd-songs.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gdsongs-'));
const mp3 = (n = 64) => Buffer.concat([Buffer.from('ID3'), Buffer.alloc(n)]);

function setup() {
  const root = tmp(), dir = path.join(root, 'GeometryDash'), backup = path.join(root, 'backups'), src = path.join(root, 'nong.mp3');
  fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'CCGameManager.dat'), 'x'); fs.writeFileSync(src, mp3(200));
  return { root, dir, backup, src };
}

test('song IDs: only the Newgrounds range is accepted', () => {
  assert.equal(gd.isSongId(1), true); assert.equal(gd.isSongId(9999999), true);
  for (const bad of [0, -1, 10000000, 1.5, NaN, '5', null]) assert.equal(gd.isSongId(bad), false);
});

test('known folders per platform', () => {
  assert.deepEqual(gd.candidateFolders('win32', { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }, 'C:\\Users\\a').map(p => p.replace(/\\/g, '/')), ['C:/Users/a/AppData/Local/GeometryDash'].map(p => path.join('C:\\Users\\a\\AppData\\Local', 'GeometryDash').replace(/\\/g, '/')));
  assert.deepEqual(gd.candidateFolders('darwin', {}, '/Users/a'), [path.join('/Users/a', 'Library', 'Application Support', 'GeometryDash')]);
  assert.deepEqual(gd.candidateFolders('linux', {}, '/home/a'), []);
});

test('a folder is accepted only if it holds a save file or a song', () => {
  const { root, dir } = setup();
  assert.equal(gd.inspectFolder(dir).ok, true);
  const empty = path.join(root, 'empty'); fs.mkdirSync(empty);
  assert.equal(gd.inspectFolder(empty).ok, false);
  fs.writeFileSync(path.join(empty, '12345.mp3'), mp3());
  assert.deepEqual([gd.inspectFolder(empty).ok, gd.inspectFolder(empty).songs], [true, 1]);
  assert.equal(gd.inspectFolder(path.join(root, 'missing')).ok, false);
  assert.equal(gd.inspectFolder('relative/path').ok, false);
  assert.equal(gd.inspectFolder('').ok, false);
});

test('audio detection looks at the first bytes', () => {
  assert.equal(gd.audioKind(mp3()), 'mp3');
  assert.equal(gd.audioKind(Buffer.from([0xFF, 0xFB, 0x90, 0x00, 0, 0])), 'mp3');
  assert.equal(gd.audioKind(Buffer.from('OggS....')), 'ogg');
  assert.equal(gd.audioKind(Buffer.from('<!DOCTYPE html>')), null);
  assert.equal(gd.audioKind(Buffer.from([0xFF, 0xF8, 0, 0])), null); // layer bits 00 are not MPEG audio
  assert.equal(gd.audioKind(Buffer.alloc(2)), null);
});

test('file names are cleaned', () => {
  assert.equal(gd.safeFileName('A/B:C*?"<>|'), 'A B C');
  assert.equal(gd.safeFileName('..'), 'song');
  assert.equal(gd.safeFileName('  x  y  '), 'x y');
});

test('install backs up the old file, and undo puts it back', () => {
  const { dir, backup, src } = setup();
  backup; const b = path.join(path.dirname(backup), 'gd-backup');
  const target = path.join(dir, '555.mp3');
  fs.writeFileSync(target, Buffer.concat([mp3(10), Buffer.from('ORIGINAL')]));
  const original = fs.readFileSync(target);
  const r = gd.installSong({ dir, id: 555, srcFile: src, backupDir: b, label: 'A nong' });
  assert.equal(r.replaced, true);
  assert.deepEqual(fs.readFileSync(target), fs.readFileSync(src));
  assert.equal(gd.snapshotInfo(b).songId, 555);
  const res = gd.restoreSnapshot({ backupDir: b, roots: [dir] });
  assert.equal(res.songId, 555);
  assert.deepEqual(fs.readFileSync(target), original);
  assert.equal(gd.snapshotInfo(b), null);
  assert.equal(fs.readdirSync(dir).some(n => n.endsWith('.aredl-tmp')), false);
});

test('there is only ever one backup: a new change replaces the previous one', () => {
  const { dir, src } = setup(); const b = path.join(path.dirname(src), 'gd-backup');
  fs.writeFileSync(path.join(dir, '1.mp3'), mp3(7)); fs.writeFileSync(path.join(dir, '2.mp3'), mp3(9));
  gd.installSong({ dir, id: 1, srcFile: src, backupDir: b, label: 'one' });
  gd.installSong({ dir, id: 2, srcFile: src, backupDir: b, label: 'two' });
  assert.equal(gd.snapshotInfo(b).songId, 2);
  assert.deepEqual(fs.readdirSync(b).sort(), ['f0', 'info.json']);
  gd.restoreSnapshot({ backupDir: b, roots: [dir] });
  assert.equal(fs.readFileSync(path.join(dir, '2.mp3')).length, 12);          // song 2 is back
  assert.deepEqual(fs.readFileSync(path.join(dir, '1.mp3')), fs.readFileSync(src)); // song 1 stays changed: only the latest change is undone
});

test('a song the game had not downloaded is removed again on undo', () => {
  const { dir, src } = setup(); const b = path.join(path.dirname(src), 'gd-backup');
  const r = gd.installSong({ dir, id: 777, srcFile: src, backupDir: b });
  assert.equal(r.replaced, false);
  assert.equal(fs.existsSync(path.join(dir, '777.mp3')), true);
  gd.restoreSnapshot({ backupDir: b, roots: [dir] });
  assert.equal(fs.existsSync(path.join(dir, '777.mp3')), false);
});

test('undo refuses a backup that points outside the game folders', () => {
  const { root, dir, src } = setup(); const b = path.join(root, 'gd-backup');
  gd.installSong({ dir, id: 5, srcFile: src, backupDir: b });
  const info = JSON.parse(fs.readFileSync(path.join(b, 'info.json'), 'utf8')); info.files[0].path = path.join(root, 'elsewhere.txt');
  fs.writeFileSync(path.join(b, 'info.json'), JSON.stringify(info));
  assert.throws(() => gd.restoreSnapshot({ backupDir: b, roots: [dir] }), /outside the game folders/);
  assert.throws(() => gd.snapshot({ backupDir: path.join(root, 'not-the-backup'), files: [] }), /not the backup folder/);
});

test('nothing is written for a bad ID, a bad folder or a file that is not an mp3', () => {
  const { root, dir, src } = setup(); const b = path.join(root, 'gd-backup');
  assert.throws(() => gd.installSong({ dir, id: 10000001, srcFile: src, backupDir: b }), /Newgrounds/);
  assert.throws(() => gd.installSong({ dir, id: -3, srcFile: src, backupDir: b }), /Newgrounds/);
  const other = path.join(root, 'other'); fs.mkdirSync(other);
  assert.throws(() => gd.installSong({ dir: other, id: 5, srcFile: src, backupDir: b }), /does not look like/);
  const html = path.join(root, 'page.html'); fs.writeFileSync(html, '<html>error</html>');
  fs.writeFileSync(path.join(dir, '9.mp3'), mp3(5));
  assert.throws(() => gd.installSong({ dir, id: 9, srcFile: html, backupDir: b }), /not an mp3/);
  assert.equal(fs.readFileSync(path.join(dir, '9.mp3')).length, 8);
  assert.equal(fs.existsSync(b), false);
  assert.throws(() => gd.restoreSnapshot({ backupDir: b, roots: [dir] }), /no backup/);
});

// ---- starting the game ----
const touch = (file) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, 'x'); return file; };
// Steam's folders as the Windows client lays them out (the paths are the temporary folder's, so the test runs on any system)
function steamSetup({ installed = true } = {}) {
  const root = tmp(), steam = path.join(root, 'Steam'), lib2 = path.join(root, 'Games', 'SteamLibrary');
  fs.mkdirSync(path.join(steam, 'steamapps'), { recursive: true });
  fs.writeFileSync(path.join(steam, 'steamapps', 'libraryfolders.vdf'), `"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"${steam.replace(/\\/g, '\\\\')}"\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t"${lib2.replace(/\\/g, '\\\\')}"\n\t}\n}\n`);
  if (installed) {
    fs.mkdirSync(path.join(lib2, 'steamapps'), { recursive: true });
    fs.writeFileSync(path.join(lib2, 'steamapps', 'appmanifest_322170.acf'), '"AppState"\n{\n\t"appid"\t\t"322170"\n\t"installdir"\t\t"Geometry Dash"\n}\n');
    touch(path.join(lib2, 'steamapps', 'common', 'Geometry Dash', 'GeometryDash.exe'));
  }
  return { root, steam, lib2 };
}

test('only a file named like the game’s program counts as the game', () => {
  const root = tmp(), exe = touch(path.join(root, 'GeometryDash.exe')), other = touch(path.join(root, 'notepad.exe'));
  assert.equal(gd.isGameProgram(exe, 'win32'), true);
  assert.equal(gd.isGameProgram(other, 'win32'), false);
  assert.equal(gd.isGameProgram(path.join(root, 'GeometryDash.exe.bak'), 'win32'), false);
  assert.equal(gd.isGameProgram(path.join(root, 'missing', 'GeometryDash.exe'), 'win32'), false);
  assert.equal(gd.isGameProgram('GeometryDash.exe', 'win32'), false); // not an absolute path
  assert.equal(gd.isGameProgram(exe, 'linux'), false);
  const app = path.join(root, 'Geometry Dash.app'); fs.mkdirSync(app);
  assert.equal(gd.isGameProgram(app, 'darwin'), true);
  assert.equal(gd.isGameProgram(exe, 'darwin'), false);
});

test('Steam files: library folders and the install folder name', () => {
  assert.deepEqual(gd.parseLibraryFolders('"0" { "path"\t\t"C:\\\\Program Files (x86)\\\\Steam" }\n"1" { "path" "D:\\\\Games\\\\SteamLibrary" }'), ['C:\\Program Files (x86)\\Steam', 'D:\\Games\\SteamLibrary']);
  assert.equal(gd.parseInstallDir('"AppState" { "installdir"\t\t"Geometry Dash" }'), 'Geometry Dash');
  for (const bad of ['"installdir" "..\\\\..\\\\x"', '"installdir" "a/b"', '"installdir" ".."', '', 'nothing']) assert.equal(gd.parseInstallDir(bad), null);
});

test('a game Steam has installed is started through Steam', async () => {
  const { steam, lib2 } = steamSetup();
  const found = await gd.findGame({ platform: 'win32', env: {}, home: '', steamPath: steam });
  assert.equal(found.via, 'steam');
  assert.equal(found.path, path.join(lib2, 'steamapps', 'common', 'Geometry Dash', 'GeometryDash.exe'));
});

test('Steam without the game is not used (its address would offer to install it)', async () => {
  const { steam } = steamSetup({ installed: false });
  assert.equal(await gd.findGame({ platform: 'win32', env: {}, home: '', steamPath: steam }), null);
});

test('a program chosen by hand comes first, a Steam manifest without the program does not count', async () => {
  const { root, steam, lib2 } = steamSetup();
  const mine = touch(path.join(root, 'Elsewhere', 'GeometryDash.exe'));
  assert.deepEqual(await gd.findGame({ platform: 'win32', env: {}, home: '', steamPath: steam, saved: mine }), { via: 'program', path: mine, chosen: true });
  fs.rmSync(path.join(lib2, 'steamapps', 'common'), { recursive: true });
  assert.equal(await gd.findGame({ platform: 'win32', env: {}, home: '', steamPath: steam }), null);
  // a saved path that no longer exists is ignored
  assert.equal(await gd.findGame({ platform: 'win32', env: {}, home: '', steamPath: steam, saved: path.join(root, 'gone', 'GeometryDash.exe') }), null);
});

test('an Epic Games install and the usual folders are found', async () => {
  const root = tmp(), game = touch(path.join(root, 'Epic Games', 'GeometryDash', 'GeometryDash.exe'));
  const manifests = path.join(root, 'ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests'); fs.mkdirSync(manifests, { recursive: true });
  fs.writeFileSync(path.join(manifests, 'other.item'), JSON.stringify({ DisplayName: 'Another game', InstallLocation: path.join(root, 'x'), LaunchExecutable: 'x.exe' }));
  fs.writeFileSync(path.join(manifests, 'broken.item'), '{not json');
  fs.writeFileSync(path.join(manifests, 'gd.item'), JSON.stringify({ DisplayName: 'Geometry Dash', InstallLocation: path.dirname(game), LaunchExecutable: 'GeometryDash.exe' }));
  const env = { ProgramData: path.join(root, 'ProgramData') };
  assert.deepEqual(await gd.findGame({ platform: 'win32', env, home: '', steamPath: '' }), { via: 'program', path: game });
  // the usual folder
  const pf = path.join(tmp(), 'Program Files'), exe = touch(path.join(pf, 'Geometry Dash', 'GeometryDash.exe'));
  assert.deepEqual(await gd.findGame({ platform: 'win32', env: { ProgramFiles: pf, ProgramData: path.join(root, 'none') }, home: '', steamPath: '' }), { via: 'program', path: exe });
  // the Mac app in the user's own Applications folder
  const home = tmp(), app = path.join(home, 'Applications', 'Geometry Dash.app'); fs.mkdirSync(app, { recursive: true });
  assert.deepEqual(await gd.findGame({ platform: 'darwin', env: {}, home }), { via: 'program', path: app });
});
