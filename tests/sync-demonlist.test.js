const test = require('node:test');
const assert = require('node:assert/strict');
const { payloadOf, cleanRemote } = require('../sync.js');

const src = {
  settings: { theme: 'amoled', hiddenTools: ['song', 'queue', 'nonsense'], toolsExpanded: false },
  thumbOverrides: [{ level_id: 5, mode: 'classic', source: 'youtube' }],
};

test('the level buttons travel with the Demonlist settings, not the general settings', () => {
  const demon = payloadOf('demonlist', src);
  assert.deepEqual(demon.tools, { hiddenTools: ['song', 'queue'], toolsExpanded: false });
  assert.equal(demon.overrides.length, 1);
  const general = payloadOf('settings', src);
  assert.equal(general.theme, 'amoled');
  assert.ok(!('hiddenTools' in general) && !('toolsExpanded' in general));
});

test('a Demonlist block saved by an older version (just the list) is still read', () => {
  const old = cleanRemote('demonlist', [{ level_id: 7, mode: 'classic', source: 'aredl' }]);
  assert.equal(old.overrides.length, 1);
  assert.deepEqual(old.tools, {});
});

test('a damaged Demonlist block is cleaned, not trusted', () => {
  const bad = cleanRemote('demonlist', { overrides: 'x', tools: { hiddenTools: 'no', toolsExpanded: 3, other: 1 } });
  assert.deepEqual(bad.overrides, []);
  assert.deepEqual(bad.tools, {});
});

test('the general settings block ignores the level buttons if a file carries them', () => {
  const s = cleanRemote('settings', { theme: 'ocean', hiddenTools: ['song'] });
  assert.deepEqual(s, { theme: 'ocean' });
});

test('notes and rank history travel in the save file and are read back cleaned', () => {
  const ranks = { TotalPoints: { g: 8, c: null }, RawPoints: { g: null, c: null }, ExtremeCount: { g: null, c: null }, Hardest: { g: null, c: null } };
  const both = { notes: [{ level_id: 3, mode: 'classic', name: 'X', text: 't', days: 2 }], rankHistory: [{ mode: 'classic', source: 'account', at: '2026-01-01T00:00:00Z', ranks }] };
  assert.equal(payloadOf('notes', both).length, 1);
  assert.equal(payloadOf('rankHistory', both)[0].at, '2026-01-01T00:00:00.000Z');
  assert.equal(cleanRemote('notes', [{ level_id: 3, days: 'x' }, 'junk'])[0].days, 0);
  assert.deepEqual(cleanRemote('rankHistory', 'junk'), []);
});

test('rank history of two computers is merged when both changed, and the sync state adds the new parts once', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { createSync } = require('../sync.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aredl-sync-')), folder = path.join(dir, 'drive');
  fs.mkdirSync(folder);
  const sample = (at, g) => ({ mode: 'classic', source: 'account', at, ranks: { TotalPoints: { g, c: null }, RawPoints: { g: null, c: null }, ExtremeCount: { g: null, c: null }, Hardest: { g: null, c: null } } });
  // a state file from before the parts existed: the choice is kept and the new parts join it
  fs.writeFileSync(path.join(dir, 'sync-state.json'), JSON.stringify({ folder, enabled: true, parts: ['personal'], hashes: {} }));
  let local = [sample('2026-01-01T00:00:00Z', 9)], store = { rankHistory: local };
  const io = { source: () => ({ settings: {}, rankHistory: store.rankHistory }), mtime: () => 1, apply: (id, p) => { if (id === 'rankHistory') store.rankHistory = p; } };
  const s = createSync({ userDataDir: () => dir, io, fileName: () => 'f.json', log: { warn() {} } });
  assert.deepEqual(s.status().parts.sort(), ['notes', 'personal', 'rankHistory']);
  s.setParts(['rankHistory']);
  s.syncNow('full');                                   // the folder gets the first record
  const file = path.join(folder, 'f.json'), doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  doc.sections.rankHistory = { updatedAt: new Date(Date.now() + 1000).toISOString(), data: [sample('2026-01-01T00:00:00.000Z', 9), sample('2026-02-01T00:00:00.000Z', 7)] }; // the other computer added one
  fs.writeFileSync(file, JSON.stringify(doc));
  store.rankHistory = [...store.rankHistory, sample('2026-03-01T00:00:00Z', 5)];  // and this one added another
  const r = s.syncNow('full');
  assert.deepEqual(r.merged, ['rankHistory']);
  assert.deepEqual(store.rankHistory.map(x => x.ranks.TotalPoints.g), [9, 7, 5]);
});
