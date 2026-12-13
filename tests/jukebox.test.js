const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const gd = require('../gd-songs.js');
const jb = require('../jukebox.js');

// A real manifest written by Jukebox (song 559803), with the user's folder swapped for a temp one.
const sampleFor = (gdDir) => ({
  default: { name: 'Realistik - ill Sharp Minor', unique_id: 'GYK5lnZG1mDCWZxy', artist: 'Rukkus', filename: '559803.mp3', path: path.join(gdDir, '559803.mp3'), offset: 0 },
  active: '6a2cd9a13d864a391962cbc9', locals: [], youtube: [],
  hosted: [{ name: 'Liekinheitin', unique_id: '6a2cd9a13d864a391962cbc9', artist: 'Linda Lampenius & Pete Parkkonen', path: path.join(gdDir, 'geode', 'mods', 'fleym.nongd', 'nongs', 'song-file-hub-index-6a2cd9a13d864a391962cbc9.mp3'), filename: 'song-file-hub-index-6a2cd9a13d864a391962cbc9.mp3', offset: 0, url: 'https://api.songfilehub.com/song/6a2cd9a13d864a391962cbc9?download=true&name=559803', index_id: 'song-file-hub-index' }],
});
const mp3 = (n = 64) => Buffer.concat([Buffer.from('ID3'), Buffer.alloc(n)]);

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jb-')), gdDir = path.join(root, 'GeometryDash'), j = jb.jukeboxDir(gdDir);
  fs.mkdirSync(path.join(j, 'manifest'), { recursive: true }); fs.mkdirSync(path.join(j, 'nongs'));
  fs.writeFileSync(path.join(gdDir, 'CCGameManager.dat'), 'x');
  fs.writeFileSync(path.join(j, 'settings.json'), '{}'); fs.writeFileSync(path.join(j, 'saved.json'), '{}');
  const manifest = path.join(j, 'manifest', '559803.json'); fs.writeFileSync(manifest, JSON.stringify(sampleFor(gdDir)));
  fs.writeFileSync(path.join(j, 'nongs', 'song-file-hub-index-6a2cd9a13d864a391962cbc9.mp3'), mp3(10));
  const src = path.join(root, 'new.mp3'); fs.writeFileSync(src, mp3(80));
  return { root, gdDir, j, manifest, src, backup: path.join(root, 'gd-backup') };
}
const nong = { key: '6aaaaaaaaaaaaaaaaaaaaaaa', name: 'New one', artist: 'Someone', url: 'https://api.songfilehub.com/song/6aaaaaaaaaaaaaaaaaaaaaaa?download=true&name=559803', offset: 3, indexId: 'song-file-hub-index' };

test('the real manifest is accepted and summarised', () => {
  const { gdDir } = setup();
  assert.deepEqual(jb.validateManifest(sampleFor(gdDir)), []);
  const r = jb.readSong(gdDir, 559803);
  assert.equal(r.ok, true);
  const s = jb.summarize(gdDir, r.data);
  assert.equal(s.original.name, 'Realistik - ill Sharp Minor');
  assert.deepEqual([s.active.isDefault, s.active.name], [false, 'Liekinheitin']);
  assert.deepEqual(s.hosted, [{ id: '6a2cd9a13d864a391962cbc9', hasFile: true }]);
});

test('Jukebox is found by its folder, and a folder that changed is flagged', () => {
  const { root, gdDir, j } = setup();
  assert.deepEqual([jb.inspect(gdDir).installed, jb.inspect(gdDir).ok], [true, true]);
  assert.equal(jb.inspect(path.join(root, 'nowhere')).installed, false);
  fs.rmSync(path.join(j, 'nongs'), { recursive: true });
  const i = jb.inspect(gdDir); assert.equal(i.ok, false); assert.match(i.problems[0], /“nongs” folder is missing/);
});

test('any change to the format is reported with the reason', () => {
  const { gdDir } = setup(), m = () => sampleFor(gdDir);
  let x = m(); x.extra = 1; assert.match(jb.validateManifest(x)[0], /new field “extra”/);
  x = m(); delete x.active; assert.match(jb.validateManifest(x)[0], /no longer has “active”/);
  x = m(); x.default.offset = '0'; assert.match(jb.validateManifest(x)[0], /default\.offset is no longer a number/);
  x = m(); x.hosted[0].index = 1; assert.match(jb.validateManifest(x)[0], /hosted\[0\] has a new field “index”/);
  x = m(); x.hosted = {}; assert.match(jb.validateManifest(x)[0], /no longer a list/);
  x = m(); x.active = 'nope'; assert.match(jb.validateManifest(x)[0], /not in the list/);
  assert.match(jb.validateManifest([])[0], /not an object/);
});

test('installing a nong backs up, adds the file and the entry, and selects it; undo restores both', () => {
  const { gdDir, j, manifest, src, backup } = setup();
  const before = fs.readFileSync(manifest, 'utf8');
  jb.installNong({ gdDir, songId: 559803, nong, srcFile: src, backupDir: backup, label: 'New one' });
  const after = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  assert.equal(after.active, nong.key);
  assert.equal(after.hosted.length, 2);
  assert.deepEqual(Object.keys(after.hosted[1]), ['name', 'unique_id', 'artist', 'path', 'filename', 'offset', 'url', 'index_id']);
  assert.equal(after.hosted[1].filename, `song-file-hub-index-${nong.key}.mp3`);
  assert.equal(after.hosted[1].path, path.join(j, 'nongs', after.hosted[1].filename));
  assert.deepEqual(jb.validateManifest(after), []);
  assert.deepEqual(fs.readFileSync(path.join(j, 'nongs', after.hosted[1].filename)), fs.readFileSync(src));
  assert.equal(gd.snapshotInfo(backup).kind, 'jukebox');
  gd.restoreSnapshot({ backupDir: backup, roots: [j] });
  assert.equal(fs.readFileSync(manifest, 'utf8'), before);
  assert.equal(fs.existsSync(path.join(j, 'nongs', `song-file-hub-index-${nong.key}.mp3`)), false);
});

test('selecting the original or an installed nong only changes "active"', () => {
  const { gdDir, manifest, backup } = setup();
  jb.selectEntry({ gdDir, songId: 559803, uniqueId: 'GYK5lnZG1mDCWZxy', backupDir: backup, label: 'x' });
  const m = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  assert.equal(m.active, 'GYK5lnZG1mDCWZxy'); assert.equal(m.hosted.length, 1);
  assert.throws(() => jb.selectEntry({ gdDir, songId: 559803, uniqueId: 'missing', backupDir: backup }), /does not have that nong/);
});

test('nothing is written when Jukebox changed, the song has no entry, or the file is not an mp3', () => {
  const { gdDir, j, manifest, src, backup, root } = setup();
  assert.throws(() => jb.installNong({ gdDir, songId: 111, nong, srcFile: src, backupDir: backup }), /no entry for this song yet/);
  const html = path.join(root, 'x.html'); fs.writeFileSync(html, '<html></html>');
  assert.throws(() => jb.installNong({ gdDir, songId: 559803, nong, srcFile: html, backupDir: backup }), /not an mp3/);
  assert.throws(() => jb.installNong({ gdDir, songId: 559803, nong: { ...nong, key: '../evil' }, srcFile: src, backupDir: backup }), /cannot be added/);
  const m = JSON.parse(fs.readFileSync(manifest, 'utf8')); m.renamed = true; fs.writeFileSync(manifest, JSON.stringify(m));
  const snapshotOfFile = fs.readFileSync(manifest, 'utf8');
  assert.throws(() => jb.installNong({ gdDir, songId: 559803, nong, srcFile: src, backupDir: backup }), /not the way this app expects/);
  assert.equal(fs.readFileSync(manifest, 'utf8'), snapshotOfFile);
  assert.equal(fs.existsSync(backup), false);
  fs.writeFileSync(path.join(j, 'saved.json'), '[]');
  assert.throws(() => jb.selectEntry({ gdDir, songId: 559803, uniqueId: 'GYK5lnZG1mDCWZxy', backupDir: backup }), /folder is not the way this app expects/);
});

test('a song Jukebox has not seen gets a new entry in the same format; the game file is never touched; undo removes it', () => {
  const { gdDir, j, src, backup } = setup();
  const song = path.join(gdDir, '4242.mp3'); fs.writeFileSync(song, mp3(7));
  const before = fs.readFileSync(song);
  assert.throws(() => jb.installNong({ gdDir, songId: 4242, nong, srcFile: src, backupDir: backup }), /no entry for this song yet/);
  jb.installNong({ gdDir, songId: 4242, nong, srcFile: src, backupDir: backup, label: 'x', create: { name: 'Known name', artist: 'Known artist' } });
  const file = path.join(j, 'manifest', '4242.json'), m = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(jb.validateManifest(m), []);
  assert.deepEqual(Object.keys(m), ['default', 'active', 'locals', 'youtube', 'hosted']);
  assert.deepEqual([m.default.name, m.default.artist, m.default.filename, m.default.path, m.active], ['Known name', 'Known artist', '4242.mp3', song, nong.key]);
  assert.match(m.default.unique_id, /^[A-Za-z0-9]{16}$/);
  assert.deepEqual(fs.readFileSync(song), before);
  gd.restoreSnapshot({ backupDir: backup, roots: [j] });
  assert.equal(fs.existsSync(file), false);
  assert.equal(fs.existsSync(path.join(j, 'nongs', `song-file-hub-index-${nong.key}.mp3`)), false);
  jb.installNong({ gdDir, songId: 4243, nong, srcFile: src, backupDir: backup, create: {} });
  assert.equal(JSON.parse(fs.readFileSync(path.join(j, 'manifest', '4243.json'), 'utf8')).default.name, 'Song 4243');
});

test('deleting a nong removes its entry and file, selects the original again, and undo brings both back', () => {
  const { gdDir, j, manifest, backup } = setup();
  const before = fs.readFileSync(manifest, 'utf8'), file = path.join(j, 'nongs', 'song-file-hub-index-6a2cd9a13d864a391962cbc9.mp3');
  const r = jb.removeNong({ gdDir, songId: 559803, uniqueId: '6a2cd9a13d864a391962cbc9', backupDir: backup, label: 'x' });
  assert.equal(r.deletedFile, true);
  const after = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  assert.deepEqual([after.hosted.length, after.active], [0, 'GYK5lnZG1mDCWZxy']);
  assert.deepEqual(jb.validateManifest(after), []);
  assert.equal(fs.existsSync(file), false);
  assert.equal(gd.snapshotInfo(backup).kind, 'jukebox');
  gd.restoreSnapshot({ backupDir: backup, roots: [j] });
  assert.equal(fs.readFileSync(manifest, 'utf8'), before);
  assert.equal(fs.existsSync(file), true);
});

test('a nong file that another song also uses is kept when one song deletes its entry', () => {
  const { gdDir, j, manifest, backup } = setup();
  fs.writeFileSync(path.join(j, 'manifest', '111.json'), fs.readFileSync(manifest, 'utf8'));
  const file = path.join(j, 'nongs', 'song-file-hub-index-6a2cd9a13d864a391962cbc9.mp3');
  const r = jb.removeNong({ gdDir, songId: 559803, uniqueId: '6a2cd9a13d864a391962cbc9', backupDir: backup, label: 'x' });
  assert.equal(r.deletedFile, false);
  assert.equal(fs.existsSync(file), true);
  assert.equal(JSON.parse(fs.readFileSync(manifest, 'utf8')).hosted.length, 0);
});

test('deleting refuses a nong Jukebox does not have and writes nothing', () => {
  const { gdDir, manifest, backup } = setup();
  const before = fs.readFileSync(manifest, 'utf8');
  assert.throws(() => jb.removeNong({ gdDir, songId: 559803, uniqueId: 'missing', backupDir: backup }), /does not have that nong/);
  assert.throws(() => jb.removeNong({ gdDir, songId: 111, uniqueId: 'x', backupDir: backup }), /no entry for this song yet/);
  assert.equal(fs.readFileSync(manifest, 'utf8'), before);
  assert.equal(fs.existsSync(backup), false);
});

// A real manifest written by an older Jukebox (song 1266014, Tidal Wave): default and hosted[] have no "filename"; the nong's file is the end of its path.
const oldSampleFor = () => ({
  default: { name: 'Tidal Wave(Shiawase VIP rmx)', unique_id: 'YA1b6lszDiEfWqtb', artist: 'RunoNG', path: 'C:\\Users\\samue\\AppData\\Local\\GeometryDash\\1266014.mp3', offset: 0 },
  active: '64f54c6ceba5efcdadf78b9c', locals: [], youtube: [],
  hosted: [{ name: 'Shiawase (VIP)', unique_id: '64f54c6ceba5efcdadf78b9c', artist: 'Dion Timmer', path: 'C:\\Users\\samue\\AppData\\Local\\GeometryDash\\geode\\mods\\fleym.nongd\\nongs\\song-file-hub-index-64f54c6ceba5efcdadf78b9c.mp3', offset: 0, url: 'https://api.songfilehub.com/song/64f54c6ceba5efcdadf78b9c?download=true&name=1266014', index_id: 'song-file-hub-index' }],
});
function setupOld() {
  const t = setup();
  t.old = path.join(t.j, 'manifest', '1266014.json'); fs.writeFileSync(t.old, JSON.stringify(oldSampleFor()));
  t.oldNong = path.join(t.j, 'nongs', 'song-file-hub-index-64f54c6ceba5efcdadf78b9c.mp3'); fs.writeFileSync(t.oldNong, mp3(10));
  return t;
}

test('a song file without “filename” (older Jukebox) is accepted and its nong file is found from the path', () => {
  const { gdDir } = setupOld();
  assert.deepEqual(jb.validateManifest(oldSampleFor()), []);
  const r = jb.readSong(gdDir, 1266014);
  assert.equal(r.ok, true);
  const s = jb.summarize(gdDir, r.data);
  assert.deepEqual([s.original.name, s.active.name], ['Tidal Wave(Shiawase VIP rmx)', 'Shiawase (VIP)']);
  assert.deepEqual(s.hosted, [{ id: '64f54c6ceba5efcdadf78b9c', hasFile: true }]);
  assert.equal(jb.fileOf({ path: 'C:\\a\\b\\x-1.mp3' }), 'x-1.mp3');
  assert.equal(jb.fileOf({ path: '/a/b/..' }), null);
  assert.equal(jb.fileOf({ filename: '../x.mp3', path: '' }), null);
  const bad = oldSampleFor(); bad.default.filename = 5;
  assert.match(jb.validateManifest(bad)[0], /default\.filename is no longer a string/);
});

test('selecting, installing and deleting work on a song file without “filename” and keep its shape', () => {
  const { gdDir, old, oldNong, src, backup } = setupOld();
  const read = () => JSON.parse(fs.readFileSync(old, 'utf8'));
  jb.selectEntry({ gdDir, songId: 1266014, uniqueId: 'YA1b6lszDiEfWqtb', backupDir: backup, label: 'x' });
  assert.equal(read().active, 'YA1b6lszDiEfWqtb');
  jb.selectEntry({ gdDir, songId: 1266014, uniqueId: '64f54c6ceba5efcdadf78b9c', backupDir: backup, label: 'x' });
  assert.equal(read().active, '64f54c6ceba5efcdadf78b9c');
  jb.installNong({ gdDir, songId: 1266014, nong: { ...nong, url: nong.url.replace('559803', '1266014') }, srcFile: src, backupDir: backup, label: 'x' });
  let m = read();
  assert.equal(m.hosted.length, 2);
  assert.equal(m.active, nong.key);
  assert.equal('filename' in m.hosted[1], false);
  assert.deepEqual(jb.validateManifest(m), []);
  const r = jb.removeNong({ gdDir, songId: 1266014, uniqueId: '64f54c6ceba5efcdadf78b9c', backupDir: backup, label: 'x' });
  assert.equal(r.deletedFile, true);
  assert.equal(fs.existsSync(oldNong), false);
  m = read();
  assert.deepEqual([m.hosted.length, m.active], [1, nong.key]);
});
