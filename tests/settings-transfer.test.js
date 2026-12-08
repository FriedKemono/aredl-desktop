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
  assert.equal(SPEC.hardwareAcceleration, undefined); // a graphics setting is for the computer it is on
  assert.equal(SPEC.recentLevels, undefined); // what was opened on this computer
});

test('the level card options are synced, cleaned, and can be reset', () => {
  assert.equal(SPEC.levelCard.check(null), null);
  assert.equal(SPEC.levelCard.check('x'), undefined);
  assert.equal(SPEC.levelCard.check({ format: 'portrait', bad: 1 }).format, 'portrait');
  assert.equal('bad' in SPEC.levelCard.check({ bad: 1 }), false);
});

test('the other cards’ options, the interface size and the theme setting are synced and checked', () => {
  for (const k of ['profileCard', 'listCard', 'recapCard']) { assert.equal(SPEC[k].check(null), null); assert.equal(SPEC[k].check(7), undefined); }
  assert.equal(SPEC.profileCard.check({ avatar: false }).avatar, false);
  assert.equal(SPEC.uiScale.check(120), 120);
  assert.equal(SPEC.uiScale.check(30), 70); // out of range values are brought to the nearest limit
  assert.equal(SPEC.uiScale.check('big'), undefined);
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
