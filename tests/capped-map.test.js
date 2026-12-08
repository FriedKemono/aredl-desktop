const test = require('node:test');
const assert = require('node:assert/strict');
const { CappedMap } = require('../renderer/pure.js');

test('CappedMap keeps only the newest entries', () => {
  const m = new CappedMap(3);
  ['a', 'b', 'c', 'd', 'e'].forEach((k, i) => m.set(k, i));
  assert.deepEqual([...m.keys()], ['c', 'd', 'e']);
  assert.equal(m.get('a'), undefined);
});

test('setting a key again makes it the newest, and does not grow the map', () => {
  const m = new CappedMap(3);
  m.set('a', 1).set('b', 2).set('c', 3);
  m.set('a', 10);
  m.set('d', 4);
  assert.deepEqual([...m.keys()], ['c', 'a', 'd']);
  assert.equal(m.get('a'), 10);
  assert.equal(m.size, 3);
});

test('delete and clear still work', () => {
  const m = new CappedMap(2);
  m.set('a', 1); m.set('b', 2);
  assert.equal(m.delete('a'), true);
  assert.equal(m.size, 1);
  m.clear();
  assert.equal(m.size, 0);
});
