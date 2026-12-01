const test = require('node:test');
const assert = require('node:assert/strict');
const Pure = require('../renderer/pure.js');

test('peakPerMinute counts the most requests that went through inside any 60 seconds', () => {
  const ts = (e) => e.t;
  assert.equal(Pure.peakPerMinute([{ t: 0 }, { t: 1000 }, { t: 30000 }, { t: 61000 }, { t: 200000, status: 429 }], ts), 3);
  assert.equal(Pure.peakPerMinute([], ts), 0);
  assert.equal(Pure.peakPerMinute([{ t: 0, status: 429 }], ts), 0);
});

test('toAccelerator turns the saved key form into an Electron accelerator', () => {
  assert.equal(Pure.toAccelerator('Mod+Shift+k'), 'CommandOrControl+Shift+K');
  assert.equal(Pure.toAccelerator('Alt+ArrowUp'), 'Alt+Up');
  assert.equal(Pure.toAccelerator('Mod+F5'), 'CommandOrControl+F5');
  assert.equal(Pure.toAccelerator('Mod+`'), 'CommandOrControl+`');
  assert.equal(Pure.toAccelerator('Mod+ '), 'CommandOrControl+Space');
});
test('toAccelerator refuses keys that would take over typing or that cannot be global', () => {
  assert.equal(Pure.toAccelerator('k'), null);
  assert.equal(Pure.toAccelerator('Shift+k'), null);
  assert.equal(Pure.toAccelerator('Mod+Escape'), null);
  assert.equal(Pure.toAccelerator(''), null);
});

test('newLevelsFrom finds the levels that were not in the earlier list', () => {
  const fresh = Pure.newLevelsFrom(['1', '2'], [{ id: 1 }, { id: 2 }, { id: 3, name: 'C' }, { id: null }, null]);
  assert.deepEqual(fresh.map(l => l.id), [3]);
  assert.equal(Pure.newLevelsFrom(new Set(['3']), [{ id: 3 }]).length, 0);
});
test('describeNewLevels and describeFollowNotices write short notifications', () => {
  const one = Pure.describeNewLevels([{ name: 'Sunset', position: 12 }], 'classic');
  assert.equal(one.title, '1 new level on the list');
  assert.equal(one.body, 'Sunset (#12)');
  const many = Pure.describeNewLevels([1, 2, 3, 4, 5].map(i => ({ name: 'L' + i })), 'platformer');
  assert.equal(many.title, '5 new platformer levels on the list');
  assert.equal(many.body, 'L1, L2, L3, and 2 more');
  assert.deepEqual(Pure.describeFollowNotices([{ level_name: 'A', text: 'moved up' }]), { title: 'A', body: 'moved up' });
  const f = Pure.describeFollowNotices([1, 2, 3, 4].map(i => ({ level_name: 'L' + i, text: 't' + i })));
  assert.equal(f.title, '4 updates on followed levels');
  assert.equal(f.body.split('\n').length, 4);
});

test('parseReleaseNotes reads the markdown of a release', () => {
  const md = "## What's new in 1.2.1 - Search\n\n- **Search with a suffix (New)** A magnifier opens a menu.\n- **Find Video (Improved)** Plays in the page.\n- plain line\n";
  const r = Pure.parseReleaseNotes(md);
  assert.equal(r.heading, "What's new in 1.2.1 - Search");
  assert.equal(r.items.length, 3);
  assert.deepEqual(r.items[0], { title: 'Search with a suffix', kind: 'new', text: 'A magnifier opens a menu.' });
  assert.equal(r.items[2].title, '');
});
test('parseReleaseNotes reads the HTML GitHub makes from it, and a list of notes', () => {
  const html = "<h2>What&#39;s new in 1.2.1</h2><ul><li><strong>Fix (Fixed)</strong> It works &amp; stays.</li></ul>";
  const r = Pure.parseReleaseNotes(html);
  assert.equal(r.heading, "What's new in 1.2.1");
  assert.deepEqual(r.items, [{ title: 'Fix', kind: 'fixed', text: 'It works & stays.' }]);
  assert.equal(Pure.parseReleaseNotes([{ note: '- a' }, { note: '- b' }]).items.length, 2);
  assert.equal(Pure.parseReleaseNotes('').items.length, 0);
});

test('palettePlacement keeps the palette window centred and inside the display it opens on', () => {
  const wa = { x: 0, y: 0, width: 1920, height: 1040 };
  assert.deepEqual(Pure.palettePlacement(wa, 680, 110), { x: 620, y: 146 });
  const second = { x: 1920, y: -200, width: 1280, height: 720 }; // a display to the right and higher up
  const at = Pure.palettePlacement(second, 680, 110);
  assert.equal(at.x, 1920 + 300);
  assert.ok(at.y >= second.y && at.y + 110 <= second.y + second.height);
  const small = { x: 0, y: 0, width: 500, height: 300 }; // too small: never outside it
  const s = Pure.palettePlacement(small, 680, 110);
  assert.ok(s.x >= 0 && s.y + 110 <= 300);
});

test('pickAwayDock leaves a player that was closed with "keep playing" closed', () => {
  const d = (o) => Object.assign({ mode: 'docked', userHidden: false, isPlaying: () => true }, o);
  const onPage = d({ id: 'page' }), minimised = d({ id: 'min', mode: 'hidden', userHidden: true }), corner = d({ id: 'corner', mode: 'corner' }), paused = d({ id: 'paused', isPlaying: () => false });
  assert.equal(Pure.pickAwayDock([minimised]), null);
  assert.equal(Pure.pickAwayDock([minimised, onPage]).id, 'page');
  assert.equal(Pure.pickAwayDock([corner, paused]), null);
  assert.equal(Pure.pickAwayDock([]), null);
});
