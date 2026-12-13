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
  assert.deepEqual(Pure.describeFollowNotices([{ level_name: 'A', text: 'moved up', level_id: 7, mode: 'platformer' }]), { title: 'A', body: 'moved up', levelId: 7, mode: 'platformer' });
  const two = Pure.describeFollowNotices([{ level_name: 'A', text: 'x', level_id: 7 }, { level_name: 'A', text: 'y', level_id: 7 }]);
  assert.equal(two.levelId, 7); // two updates about one level: a click opens that level
  assert.equal(Pure.describeFollowNotices([{ level_name: 'A', level_id: 1 }, { level_name: 'B', level_id: 2 }]).levelId, undefined);
  assert.equal(Pure.describeNewLevels([{ name: 'S', position: 1, level_id: 55 }], 'classic').levelId, 55);
  assert.equal(Pure.describeNewLevels([{ name: 'S', level_id: 1 }, { name: 'T', level_id: 2 }], 'classic').levelId, undefined);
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

test('groupNotifications makes one notification of a burst', () => {
  const one = { title: 'A', body: 'b', tab: 'list', levelId: 3 };
  assert.equal(Pure.groupNotifications([one]), one);
  const g = Pure.groupNotifications([{ title: 'A', tab: 'list', refresh: true }, { title: 'B', tab: 'list' }, { title: 'C', tab: 'list' }, { title: 'D', tab: 'list' }]);
  assert.equal(g.title, '4 notifications');
  assert.equal(g.body, 'A\nB\nC\nand 1 more');
  assert.equal(g.tab, 'list');
  assert.equal(g.refresh, true);
  assert.equal(Pure.groupNotifications([{ title: 'A', tab: 'list' }, { title: 'B', tab: 'notifications' }]).tab, null);
});

test('cleanCardOptions keeps valid options and falls back to the defaults for the rest', () => {
  assert.deepEqual(Pure.cleanCardOptions(null), Pure.CARD_DEFAULTS);
  assert.deepEqual(Pure.cleanCardOptions([1]), Pure.CARD_DEFAULTS);
  const o = Pure.cleanCardOptions({ format: 'square', colour: 'teal', completion: 'both', song: true, tags: 'yes', extra: 1 });
  assert.equal(o.format, 'square');
  assert.equal(o.colour, 'app');
  assert.equal(o.completion, 'both');
  assert.equal(o.song, true);
  assert.equal(o.tags, true);
  assert.equal('extra' in o, false);
});

test('wrapLines wraps to the width and ends the last line with an ellipsis when words are left', () => {
  const m = (t) => t.length * 10;
  assert.deepEqual(Pure.wrapLines('The Very Long Name Of A Level That Wraps Around', 200, m, 2), ['The Very Long Name', 'Of A Level That Wra…']);
  assert.deepEqual(Pure.wrapLines('Short', 200, m, 2), ['Short']);
  assert.deepEqual(Pure.wrapLines('Supercalifragilisticexpialidocious', 100, m, 2), ['Supercali…']);
  assert.deepEqual(Pure.wrapLines('', 100, m, 2), []);
});

test('card options are cleaned per kind', () => {
  assert.equal(Pure.cleanCardOptions({ avatar: false, completion: 'both' }, 'profile').avatar, false);
  assert.equal('completion' in Pure.cleanCardOptions({ completion: 'both' }, 'profile'), false);
  assert.equal(Pure.cleanCardOptions({ completion: 'both' }, 'list').completion, 'off'); // lists only offer off and done
  assert.equal(Pure.cleanCardOptions({ chart: false }, 'recap').chart, false);
  assert.equal(Pure.cleanCardOptions({ format: 'tall' }, 'recap').format, 'wide');
  assert.deepEqual(Pure.cleanCardOptions({}, 'nonsense'), Pure.CARD_DEFAULTS);
});

test('parseGdLevel reads the facts of a level from the game server’s reply', () => {
  const desc = Buffer.from('Good luck').toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  const reply = `1:128:2:Name:3:${desc}:10:1208129:14:130684:15:4:18:10:19:1500:42:3:45:70000#1:1#x#0:0:10#hash`;
  const got = Pure.parseGdLevel(reply, 128), want = { length: 4, objects: 70000, downloads: 1208129, likes: 130684, rate: 'mythic', description: 'Good luck' };
  assert.deepEqual(Object.fromEntries(Object.keys(want).map(k => [k, got[k]])), want); // the extended facts (creator, coins, song …) have their own empty defaults
  assert.equal(Pure.parseGdLevel(reply, 129), null, 'a reply for a different level is no answer');
  assert.equal(Pure.parseGdLevel('-1', 128), null);
  assert.equal(Pure.parseGdLevel('', 128), null);
});
test('gdRateOf picks the highest rate; formatGdCount groups digits and marks the object cap', () => {
  assert.equal(Pure.gdRateOf({ stars: 10, feature: 4, epic: 2 }), 'legendary');
  assert.equal(Pure.gdRateOf({ stars: 10, feature: 4 }), 'featured');
  assert.equal(Pure.gdRateOf({ stars: 10 }), 'rated');
  assert.equal(Pure.gdRateOf({ stars: 0 }), null);
  assert.deepEqual(Object.keys(Pure.GD_RATES), ['rated', 'featured', 'epic', 'legendary', 'mythic']);
  assert.equal(Pure.formatGdCount(1234567), '1,234,567');
  assert.equal(Pure.formatGdCount(65535, { cap: Pure.GD_OBJECT_CAP }), '65,535+');
  assert.equal(Pure.formatGdCount(NaN), '—');
});

test('card backdrop options: picture source, blur range and the profile flag', () => {
  for (const kind of ['level', 'profile', 'list', 'recap']) {
    const d = Pure.cleanCardOptions(null, kind);
    assert.equal(d.pictureSource, 'level'); assert.equal(d.blur, 0);
    assert.equal(Pure.cleanCardOptions({ pictureSource: 'youtube', blur: 12 }, kind).pictureSource, 'youtube');
    assert.equal(Pure.cleanCardOptions({ pictureSource: 'custom' }, kind).pictureSource, 'level');
    assert.equal(Pure.cleanCardOptions({ blur: 12.6 }, kind).blur, 13);
    assert.equal(Pure.cleanCardOptions({ blur: 500 }, kind).blur, Pure.CARD_BLUR.max);
    assert.equal(Pure.cleanCardOptions({ blur: -5 }, kind).blur, Pure.CARD_BLUR.min);
    assert.equal(Pure.cleanCardOptions({ blur: '20' }, kind).blur, 0);
    assert.equal(Pure.cleanCardOptions({ blur: true }, kind).blur, 0);
  }
  assert.equal(Pure.cleanCardOptions(null, 'profile').flag, true);
  assert.equal(Pure.cleanCardOptions({ flag: false }, 'profile').flag, false);
  assert.equal('flag' in Pure.cleanCardOptions({ flag: false }, 'level'), false);
});

test('describeGdLevel gives one line of what the game server sent', () => {
  const desc = Buffer.from('Good luck').toString('base64');
  const info = Pure.parseGdLevel(`1:128:2:Name:3:${desc}:10:1208129:14:130684:15:4:18:10:19:1500:42:3:45:65535#x`, 128);
  assert.equal(Pure.describeGdLevel(info), 'XL · 65,535+ objects · 1,208,129 downloads · 130,684 likes · Mythic · “Good luck”');
  assert.equal(Pure.describeGdLevel(null), '');
  assert.match(Pure.describeGdLevel({ length: null, objects: 0, downloads: 5, likes: 1, rate: null, description: '' }), /^5 downloads · 1 likes · Not rated$/);
});

test('card theme colours: difficulty only on level cards, own colour must be a hex colour, darkness is a range', () => {
  assert.equal(Pure.cleanCardOptions({ colour: 'difficulty' }, 'level').colour, 'difficulty');
  for (const kind of ['profile', 'list', 'recap']) assert.equal(Pure.cleanCardOptions({ colour: 'difficulty' }, kind).colour, 'app');
  for (const c of ['app', 'level', 'red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'pink', 'custom']) assert.equal(Pure.cleanCardOptions({ colour: c }, 'profile').colour, c);
  assert.equal(Pure.cleanCardOptions({ customColour: '#12AbEf' }, 'level').customColour, '#12abef');
  assert.equal(Pure.cleanCardOptions({ customColour: 'blue' }, 'level').customColour, '#ff6f00');
  assert.equal(Pure.cleanCardOptions({ shade: 250 }, 'recap').shade, 100);
  assert.equal(Pure.cleanCardOptions({ shade: -4 }, 'recap').shade, 0);
  assert.equal(Pure.cleanCardOptions(null, 'list').shade, 50);
  assert.equal(Pure.cleanCardOptions({ glow: false, frame: true }, 'list').frame, true);
  for (const v of Object.values(Pure.CARD_PRESETS)) assert.match(v, /^#[0-9a-f]{6}$/);
});

test('matchDividers keeps order, moves dividers sideways and sends extras to the closest one', () => {
  const m = Pure.matchDividers([100, 200, 300], [210, 300]);
  assert.deepEqual(m.pairs, [[1, 0], [2, 1]]);
  assert.deepEqual(m.exit, [{ index: 0, to: 210 }]);
  assert.deepEqual(Pure.matchDividers([300], [100, 310]).enter, [{ index: 0, from: 300 }]);
  assert.deepEqual(Pure.matchDividers([], [100]).enter, [{ index: 0, from: null }]);
});

test('pairChips keeps shared tags and turns the others into each other in order', () => {
  assert.deepEqual(Pure.pairChips(['a', 'b', 'c'], ['b', 'x', 'y', 'z']), { shared: [[1, 0]], morph: [[0, 1], [2, 2]], exit: [], enter: [3] });
  assert.deepEqual(Pure.pairChips(['a', 'b'], ['b']), { shared: [[1, 0]], morph: [], exit: [0], enter: [] });
});

test('parseGdLevel reads the creator, coins, version, dates, editor time and song of a level reply', () => {
  const level = ['1:123', '3:' + Buffer.from('hi').toString('base64'), '6:77', '13:22', '18:10', '28:1 year', '29:2 months', '30:99', '35:555', '37:3', '38:1', '46:3700'].join(':');
  const got = Pure.parseGdLevel(`${level}#77:Bob:5#1~|~555~|~2~|~Cool Song~|~4~|~Artist X#1:0:10#hash`, 123);
  assert.equal(got.creator, 'Bob');
  assert.equal(got.coins, 3);
  assert.equal(got.coinsVerified, true);
  assert.equal(got.copiedFrom, 99);
  assert.equal(got.uploaded, '1 year');
  assert.deepEqual([got.songId, got.songName, got.songArtist], [555, 'Cool Song', 'Artist X']);
  assert.equal(Pure.parseGdLevel('1:5:12:3:35:0', 5).songId, -4); // one of the game's own songs (track 3) is the list's ID -4
  assert.equal(Pure.formatGdVersion(22), '2.2');
  assert.equal(Pure.formatEditorTime(3700), '1h 1m');
});

test('checkSubmission builds the body of a record submission and names the first problem', () => {
  const good = { mode: 'classic', levelId: '3f2b8c1e-5a4d-4e7f-9b21-0c6d8e1a2f34', videoUrl: ' https://www.youtube.com/watch?v=abc ', device: 'Mobile', modMenu: 'Eclipse', customId: '', rawUrl: '', notes: '' };
  const ok = Pure.checkSubmission(good);
  assert.equal(ok.ok, true);
  assert.equal(ok.mode, 'classic');
  assert.deepEqual(ok.body, { level_id: good.levelId, mobile: true, video_url: 'https://www.youtube.com/watch?v=abc', mod_menu: 'Eclipse', custom_copy_id: null, raw_url: null, user_notes: null });
  const full = Pure.checkSubmission({ ...good, mode: 'platformer', device: 'PC', customId: '12345678', rawUrl: 'https://example.com/raw', notes: ' note ' });
  assert.equal(full.mode, 'platformer');
  assert.deepEqual([full.body.mobile, full.body.custom_copy_id, full.body.raw_url, full.body.user_notes], [false, 12345678, 'https://example.com/raw', 'note']);
  // each required part, in the order of the form
  assert.equal(Pure.checkSubmission({ ...good, mode: '' }).field, 'mode');
  assert.equal(Pure.checkSubmission({ ...good, levelId: '' }).field, 'level');
  assert.equal(Pure.checkSubmission({ ...good, levelId: '12345' }).field, 'level'); // the game’s ID is not the level’s internal ID
  assert.equal(Pure.checkSubmission({ ...good, videoUrl: '' }).field, 'video');
  assert.equal(Pure.checkSubmission({ ...good, videoUrl: 'not a link' }).field, 'video');
  assert.equal(Pure.checkSubmission({ ...good, videoUrl: 'javascript:alert(1)' }).field, 'video');
  assert.equal(Pure.checkSubmission({ ...good, device: '' }).field, 'device');
  assert.equal(Pure.checkSubmission({ ...good, modMenu: '' }).field, 'modMenu');
  assert.equal(Pure.checkSubmission({ ...good, modMenu: 'Something else' }).field, 'modMenu');
  // the optional parts are checked only when filled in
  assert.equal(Pure.checkSubmission({ ...good, customId: '12ab' }).field, 'customId');
  assert.equal(Pure.checkSubmission({ ...good, customId: '0' }).field, 'customId');
  assert.equal(Pure.checkSubmission({ ...good, customId: '2147483648' }).field, 'customId');
  assert.equal(Pure.checkSubmission({ ...good, rawUrl: 'ftp://example.com/x' }).field, 'rawUrl');
  assert.equal(Pure.checkSubmission({ ...good, notes: 'x'.repeat(2001) }).field, 'notes');
  // “Other” asks for the menu’s name in the notes
  assert.equal(Pure.checkSubmission({ ...good, modMenu: 'Other (specify in notes)' }).field, 'notes');
  assert.equal(Pure.checkSubmission({ ...good, modMenu: 'Other (specify in notes)', notes: 'Some menu' }).ok, true);
  assert.equal(Pure.checkSubmission(null).ok, false);
  assert.equal(Pure.MOD_MENUS[0], 'None');
  assert.equal(Pure.MOD_MENUS.length, 12);
});
