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
});

test('what was measured on one computer is not synced', () => {
  assert.equal(SPEC.rateLimitHits, undefined);
  assert.equal(SPEC.rateLimitPeaks, undefined);
  assert.equal(SPEC.hardwareAcceleration, undefined); // a graphics setting is for the computer it is on
});
