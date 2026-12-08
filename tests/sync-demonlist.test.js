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
