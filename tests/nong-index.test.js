const test = require('node:test');
const assert = require('node:assert/strict');
const nong = require('../nong-index.js');

const U = (id) => `https://api.songfilehub.com/song/${id}?download=true`;
const sample = () => ({
  lastUpdate: 1796797290,
  nongs: {
    youtube: {},
    hosted: {
      a1: { name: 'Beta', artist: 'X', startOffset: 0, url: U('a1'), songs: [100, 200], verifiedLevelIDs: [11] },
      a2: { name: 'alpha', artist: 'Y', startOffset: 5, url: U('a2'), songs: [100], verifiedLevelIDs: [] },
      a3: { name: 'Gamma', artist: 'Z', startOffset: 0, url: U('a3'), songs: [300], verifiedLevelIDs: [11] },
      bad1: { name: 'Evil', artist: '', url: 'https://evil.example/x.mp3', songs: [100], verifiedLevelIDs: [11] },
      bad2: { name: 'Http', artist: '', url: 'http://api.songfilehub.com/x', songs: [100], verifiedLevelIDs: [] },
      bad3: { artist: 'no name', url: U('b3'), songs: [100] },
    },
  },
});

test('only links on Song File Hub’s own host over https are kept', () => {
  assert.equal(nong.isDownloadUrl(U('x')), true);
  for (const u of ['http://api.songfilehub.com/x', 'https://api.songfilehub.com.evil.com/x', 'https://user:pw@api.songfilehub.com/x', 'javascript:alert(1)', '', null]) assert.equal(nong.isDownloadUrl(u), false);
  assert.equal(nong.buildIndex(sample()).count, 3);
});

test('lookup: level matches first, then song matches by name, no duplicates', () => {
  const idx = nong.buildIndex(sample());
  const r = nong.lookup(idx, 100, 11);
  assert.deepEqual(r.entries.map(e => e.key), ['a1', 'a3', 'a2']);
  assert.deepEqual(r.entries.map(e => e.forLevel), [true, true, false]);
  assert.equal(r.entries[1].forSong, false);       // a3 is verified for the level but lists another song ID
  assert.deepEqual(nong.lookup(idx, 100, null).entries.map(e => e.key), ['a2', 'a1']);
  assert.equal(nong.lookup(idx, 999, 998).total, 0);
});

test('entries never carry the download link', () => {
  const r = nong.lookup(nong.buildIndex(sample()), 100, null);
  assert.ok(r.entries.every(e => !('url' in e)));
});

test('an unexpected file is rejected', () => {
  assert.throws(() => nong.buildIndex({}), /unexpected format/);
  assert.throws(() => nong.buildIndex(null), /unexpected format/);
});
