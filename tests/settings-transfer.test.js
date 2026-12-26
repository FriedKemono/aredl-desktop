const test = require('node:test');
const assert = require('node:assert/strict');
const { SPEC } = require('../settings-transfer.js');

test('the new settings are synced and check their values', () => {
  assert.equal(SPEC.showAdvanced.check(true), true);
  assert.equal(SPEC.showAdvanced.check('yes'), undefined);
  assert.deepEqual(SPEC.videoSuffixSaves.check([' gd ', 'GD', 'showcase', 5, '']), ['gd', 'showcase']);
  assert.equal(SPEC.videoSuffixSaves.check('x'), undefined);
  assert.equal(SPEC.videoSuffixDefault.check('  trailer '), 'trailer');
  assert.equal(SPEC.globalPaletteOn.check(false), false);
  assert.equal(SPEC.globalPaletteKey.check('Mod+Shift+k'), 'Mod+Shift+k');
  assert.equal(SPEC.globalPaletteKey.check('two words'), undefined);
  assert.equal(SPEC.notifyFollowed.check(true), true);
  assert.equal(SPEC.notifyNewLevels.check(true), true);
  assert.equal(SPEC.newLevelsMins.check(60), 60);
  assert.equal(SPEC.newLevelsMins.check(7), undefined);
  assert.equal(SPEC.mediaKeys.check(false), false);
});

test('what was measured on one computer is not synced', () => {
  assert.equal(SPEC.rateLimitHits, undefined);
  assert.equal(SPEC.rateLimitPeaks, undefined);
  assert.equal(SPEC.subQueueSamples, undefined); // measured on this computer
  assert.equal(SPEC.recentLevels, undefined); // what was opened on this computer
});

test('the level card options are synced, cleaned, and can be reset', () => {
  assert.equal(SPEC.levelCard.check(null), null);
  assert.equal(SPEC.levelCard.check('x'), undefined);
  assert.equal(SPEC.levelCard.check({ format: 'portrait', bad: 1 }).format, 'portrait');
  assert.equal('bad' in SPEC.levelCard.check({ bad: 1 }), false);
});

test('the other cards’ options and the theme setting are synced and checked', () => {
  for (const k of ['profileCard', 'listCard', 'recapCard']) { assert.equal(SPEC[k].check(null), null); assert.equal(SPEC[k].check(7), undefined); }
  assert.equal(SPEC.profileCard.check({ avatar: false }).avatar, false);
  assert.equal(SPEC.radius.check(40), 28); // out of range values are brought to the nearest limit
  assert.equal(SPEC.radius.check(2), 4);
  assert.equal(SPEC.radius.check('big'), undefined);
  assert.equal(SPEC.themeAuto.check(true), true);
});

test('level data settings are portable and cleaned', () => {
  const T = require('../settings-transfer.js');
  for (const k of ['levelCache', 'levelCacheDays', 'levelDlAuto', 'levelDlKinds']) assert.ok(T.SPEC[k], `${k} is in SPEC`);
  assert.equal(T.SPEC.levelCache.check(false), false);
  assert.equal(T.SPEC.levelCache.check('no'), undefined);
  for (const d of [0, 1, 7, 30]) assert.equal(T.SPEC.levelCacheDays.check(d), d);
  assert.equal(T.SPEC.levelCacheDays.check(5), undefined);
  assert.deepEqual(T.SPEC.levelDlKinds.check({ detail: true, records: false, bad: 'x' }), { detail: true, records: false });
  assert.deepEqual(T.SPEC.levelDlKinds.check('nope'), {});
});

test('every setting is in backups and the Drive save except the interface size and the top bar / side bar choice', () => {
  const T = require('../settings-transfer.js');
  assert.equal('uiScale' in T.SPEC, false);
  assert.equal('navTop' in T.SPEC, false);
  for (const k of ['hardwareAcceleration', 'syncSaveMins', 'syncCheckMins', 'syncLinked', 'levelPreview', 'gdDetails', 'theme', 'navLayout']) assert.ok(T.SPEC[k], `${k} is in SPEC`);
  assert.equal(T.SPEC.syncSaveMins.check(15), 15);
  assert.equal(T.SPEC.syncSaveMins.check(7), undefined);
  const doc = T.buildExport({ settings: { uiScale: 120, navTop: true, theme: 'ocean', hardwareAcceleration: false } }, { platform: 'win32', appVersion: '1.3.0', sections: ['settings'] });
  assert.deepEqual(doc.settings, { theme: 'ocean', hardwareAcceleration: false });
});

test('a small custom backdrop file travels in the backup file and comes back on import', () => {
  const T = require('../settings-transfer.js');
  const bg = { ext: '.png', name: 'a.png', data: Buffer.from('hello').toString('base64') };
  const doc = T.buildExport({ settings: { bgCustomOn: true, bgCustomFile: bg } }, { platform: 'win32', appVersion: '1.3.0', sections: ['settings'] });
  assert.deepEqual(doc.settings.bgCustomFile, bg);
  const plan = T.planImport(JSON.parse(JSON.stringify(doc)), { platform: 'darwin' });
  assert.deepEqual(plan.sections.settings.apply.bgCustomFile, bg);
  const bad = T.planImport({ 'aredl-desktop-settings': 2, settings: { bgCustomFile: { ext: '.exe', data: 'AAAA' } } }, { platform: 'win32' });
  assert.equal(bad.sections.settings.apply.bgCustomFile, undefined);
});

test('the Adaptive Glass starting level is synced, cleaned and can be cleared', () => {
  const T = require('../settings-transfer.js');
  const c = T.SPEC.adaptiveStartLevel.check;
  assert.deepEqual(c({ level_id: 123, mode: 'platformer', name: 'A', vid: 'abcdefghijk', extra: 1 }), { level_id: 123, mode: 'platformer', name: 'A', vid: 'abcdefghijk' });
  assert.equal(c(null), null);
  assert.equal(c('x'), undefined);
  assert.equal(c({ level_id: null }), undefined);
  assert.equal(c({ level_id: 5, mode: 'weird', vid: '<script>' }).vid, '');
  assert.equal(c({ level_id: 5, mode: 'weird' }).mode, 'classic');
});

test('the nong volume is a whole number from 0 to 100', () => {
  assert.equal(SPEC.listenVolume.check(40), 40);
  assert.equal(SPEC.listenVolume.check(140), 100);
  assert.equal(SPEC.listenVolume.check(-5), 0);
  assert.equal(SPEC.listenVolume.check('loud'), undefined);
});

test('hover sound settings are checked', () => {
  assert.equal(SPEC.hoverSounds.check(true), true);
  assert.equal(SPEC.hoverSounds.check('yes'), undefined);
  assert.equal(SPEC.hoverSoundVolume.check(250), 100);
});

test('the music visualizer options are checked and kept inside their ranges', () => {
  assert.equal(SPEC.vizOn.check(true), true);
  assert.equal(SPEC.vizOn.check('yes'), undefined);
  assert.equal(SPEC.vizStyle.check('mirror'), 'mirror');
  assert.equal(SPEC.vizStyle.check('spiral'), undefined);
  assert.equal(SPEC.vizHeight.check(9000), 400);
  assert.equal(SPEC.vizBars.check(2), 16);
  assert.equal(SPEC.vizSens.check(1), 25);
  assert.equal(SPEC.vizSmooth.check(120), 95);
  assert.equal(SPEC.vizOpacity.check(0), 5);
  assert.equal(SPEC.vizColor.check('rainbow'), 'rainbow');
  assert.equal(SPEC.vizCustom.check('#FF6F00'), '#ff6f00');
  assert.equal(SPEC.vizCustom.check('orange'), undefined);
  assert.equal(SPEC.vizRange.check('bass'), 'bass');
  assert.equal(SPEC.vizRange.check('auto'), 'auto');
  assert.equal(SPEC.vizRange.check('wide'), undefined);
  assert.equal(SPEC.vizFps.check(30), 30);
  assert.equal(SPEC.vizFps.check(45), undefined);
});

test('notes and rank history are cleaned, exported, imported and combined like the other lists', () => {
  const t = require('../settings-transfer.js');
  const notes = [
    { level_id: 77, mode: 'classic', name: 'A', text: 'hello', days: 4.6, lastAt: '2026-12-15T10:00:00.000Z', lastPlusAt: 'nope' },
    { level_id: 77, mode: 'classic', name: 'dup', text: 'x', days: 1 },                       // the same level and list again: dropped
    { level_id: 77, mode: 'platformer', name: 'B', text: 5, days: -3 },                         // another list is another note
    { name: 'no level' },
  ];
  const clean = t.cleanList('notes', notes);
  assert.equal(clean.items.length, 2);
  assert.equal(clean.items[0].days, 5);
  assert.equal(clean.items[0].lastPlusAt, null);
  assert.equal(clean.items[1].days, 0);
  assert.equal(clean.items[1].text, '5');
  const withHist = t.cleanList('notes', [{ level_id: 5, mode: 'classic', days: 2, history: [{ at: '2026-12-15T10:00:00Z', d: 1, days: 1 }, { at: 'nope', d: 1, days: 2 }, { at: '2026-12-16T10:00:00Z', d: 2, days: 3 }, { at: '2026-12-17T10:00:00Z', d: -1, days: 0.4 }] }]).items[0];
  assert.deepEqual(withHist.history, [{ at: '2026-12-15T10:00:00.000Z', d: 1, days: 1 }, { at: '2026-12-17T10:00:00.000Z', d: -1, days: 0 }]); // a bad date and a bad sign are dropped
  assert.deepEqual(clean.items[0].history, []);                                                                                                       // an older note has no history yet
  const ranks = (g) => ({ TotalPoints: { g, c: null }, RawPoints: { g: null, c: null }, ExtremeCount: { g: null, c: null }, Hardest: { g: null, c: null } });
  const hist = [{ mode: 'classic', source: 'account', at: '2026-02-01T00:00:00Z', ranks: ranks(5) }, { mode: 'classic', source: 'personal', at: '2026-01-01T00:00:00Z', ranks: ranks(9), country: 36 }, { mode: 'classic', source: 'account', at: 'bad', ranks: ranks(1) }, { mode: 'classic', source: 'account', at: '2026-03-01T00:00:00Z', ranks: ranks(0) }, { mode: 'classic', at: '2026-04-01T00:00:00Z', ranks: ranks(3) }];
  assert.equal(t.cleanList('rankHistory', hist).items.length, 2); // a bad date, a record with no usable rank and one with no source are dropped
  const doc = t.buildExport({ settings: {}, notes, rankHistory: hist }, { platform: 'win32', appVersion: '1.3.7', sections: ['notes', 'rankHistory'] });
  assert.equal(doc.data.notes.length, 2);
  const plan = t.planImport(t.parseTransfer(t.toJson(doc)), { platform: 'darwin' });
  assert.equal(plan.sections.notes.count, 2);
  assert.equal(plan.sections.rankHistory.count, 2);
  assert.ok(t.SECTION_IDS.includes('notes') && t.SECTION_IDS.includes('rankHistory'));
  const merged = t.combine('rankHistory', t.cleanList('rankHistory', [hist[0]]).items, plan.sections.rankHistory.items, 'merge').list;
  assert.deepEqual(merged.map(r => r.ranks.TotalPoints.g), [9, 5]); // oldest first, nothing twice
});
