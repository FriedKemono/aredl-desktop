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

test('the submission queue: size, place, ETA from the server or from how the place moved', () => {
  assert.equal(Pure.queueTotal(39973), 39973);
  assert.equal(Pure.queueTotal({ total: 12 }), 12);
  assert.equal(Pure.queueTotal({ count: '7' }), 7);
  assert.equal(Pure.queueTotal([1, 2, 3]), 3);
  assert.equal(Pure.queueTotal({ nothing: 1 }), null);
  assert.equal(Pure.queueTotal(null), null);
  assert.equal(Pure.queuePosition({ position: 5 }), 5);
  assert.equal(Pure.queuePosition(9), 9);
  assert.equal(Pure.queuePosition({}), null);
  const now = 1e12;
  assert.equal(Pure.serverEta({ eta_seconds: 60 }, now), 60000);
  assert.equal(Pure.serverEta({ eta: new Date(now + 3600000).toISOString() }, now), 3600000);
  assert.equal(Pure.serverEta({ position: 3 }, now), null);
  // places seen over time: nothing to tell until the place went down over 10 minutes
  const H = 3600000;
  let list = Pure.addQueueSample(undefined, now, 1000);
  assert.equal(Pure.queueEta(list, now), null);
  list = Pure.addQueueSample(list, now + 5 * 60000, 990);
  assert.equal(Pure.queueEta(list, now + 5 * 60000), null); // under 10 minutes
  list = Pure.addQueueSample(list, now + H, 900); // 100 places in an hour
  assert.equal(Math.round(Pure.queueEta(list, now + H) / H), 9); // 900 left at 100 an hour
  assert.equal(Math.round(Pure.queueEta(list, now + 2 * H) / H), 8); // an hour later with no new sighting: 100 fewer to go
  assert.deepEqual(Pure.addQueueSample(list, now + 2 * H, 2000), [{ t: now + 2 * H, pos: 2000 }]); // a place that went up starts over
  assert.equal(Pure.queueEta(Pure.addQueueSample(Pure.addQueueSample(undefined, now, 50), now + H, 50), now + H), null); // not moving
  assert.equal(Pure.addQueueSample(Array.from({ length: 60 }, (_, i) => ({ t: i, pos: 1000 - i })), 100, 10).length, 24);
  assert.equal(Pure.formatEta(30 * 60000), 'under an hour');
  assert.equal(Pure.formatEta(5 * H), 'about 5 hours');
  assert.equal(Pure.formatEta(3 * 24 * H), 'about 3 days');
  assert.equal(Pure.formatEta(21 * 24 * H), 'about 3 weeks');
  assert.equal(Pure.formatEta(120 * 24 * H), 'about 4 months');
  assert.equal(Pure.isWaitingSubmission('Pending'), true);
  assert.equal(Pure.isWaitingSubmission('UnderReview'), true);
  assert.equal(Pure.isWaitingSubmission('Accepted'), false);
  assert.equal(Pure.isWaitingSubmission('Denied'), false);
});

test('tags arrive as ids or whole tags and are shown as names, in the usual order', () => {
  const cube = '568dec20-9ed6-4709-9017-c60aafde0069', v21 = '8ef590da-0cb1-4da8-89c3-b7318067d2da', xl = '264239a1-9478-4560-a1f6-d68e7e43575c';
  assert.deepEqual(Pure.tagNames([cube, xl, v21]), ['2.1', 'XL', 'Cube']);
  assert.deepEqual(Pure.tagNames([cube.toUpperCase(), 'Wave', 'wave']), ['Cube', 'Wave']); // a name stays; a repeat is dropped
  assert.deepEqual(Pure.tagNames(['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']), []); // an id nobody knows is not shown as a code
  assert.deepEqual(Pure.tagNames([{ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Brand New', category: 'Other' }, cube]), ['Cube', 'Brand New']);
  assert.deepEqual(Pure.tagNames(['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']), ['Brand New']); // learned from the whole tag
  assert.deepEqual(Pure.tagNames(null), []);
  // a whole answer: only lists called tags change, and the original is left alone
  const raw = { levels: [{ name: 'A', tags: [cube, v21], nested: { tags: [xl] } }, { name: 'B', tags: ['Cube'] }], tags: undefined };
  const out = Pure.normalizeTags(raw);
  assert.deepEqual(out.levels[0].tags, ['2.1', 'Cube']);
  assert.deepEqual(out.levels[0].nested.tags, ['XL']);
  assert.equal(out.levels[1], raw.levels[1]); // nothing to change: the same object
  assert.deepEqual(raw.levels[0].tags, [cube, v21]);
  const list = [{ tags: [] }];
  assert.equal(Pure.normalizeTags(list), list);
  assert.equal(Pure.normalizeTags('text'), 'text');
  assert.equal(Pure.TAG_ROWS.length, 66);
  assert.equal(new Set(Pure.TAG_ROWS.map(r => r[0])).size, 66);
});

test('gdSongLink takes the https link of the song file from the game server record', () => {
  const rec = (link) => `1~|~123~|~2~|~Song~|~4~|~Artist~|~5~|~7.2~|~10~|~${link}`;
  assert.equal(Pure.gdSongLink(rec('https%3A%2F%2Faudio.ngfiles.com%2F1%2F123_song.mp3')), 'https://audio.ngfiles.com/1/123_song.mp3');
  assert.equal(Pure.gdSongLink(rec('https://geometrydashfiles.b-cdn.net/music/123.ogg')), 'https://geometrydashfiles.b-cdn.net/music/123.ogg');
  assert.equal(Pure.gdSongLink(rec('http%3A%2F%2Fexample.com%2Fa.mp3')), null); // not https
  assert.equal(Pure.gdSongLink(rec('https%3A%2F%2Flocalhost%2Fa.mp3')), null);
  assert.equal(Pure.gdSongLink(rec('https%3A%2F%2F127.0.0.1%2Fa.mp3')), null);
  assert.equal(Pure.gdSongLink(rec('https%3A%2F%2Fuser%3Apw%40example.com%2Fa.mp3')), null);
  assert.equal(Pure.gdSongLink(rec('')), null);
  assert.equal(Pure.gdSongLink('-1'), null);
  assert.equal(Pure.gdSongLink(null), null);
});

test('clockText writes a time as m:ss, h:mm:ss from an hour, and --:-- when the length is not known', () => {
  assert.equal(Pure.clockText(0), '0:00');
  assert.equal(Pure.clockText(75.9), '1:15');
  assert.equal(Pure.clockText(3725), '1:02:05');
  assert.equal(Pure.clockText(NaN), '--:--');
  assert.equal(Pure.clockText(Infinity), '--:--');
  assert.equal(Pure.clockText(-3), '--:--');
});

test('vizBands spaces the bars on a log scale inside the chosen range and stays inside the analyser', () => {
  const full = Pure.vizBands(32, 48000, 2048, 'full');
  assert.equal(full.length, 32);
  full.forEach(([a, b], i) => { assert.ok(a >= 0 && b >= a && b <= 1023); if (i) assert.ok(a >= full[i - 1][0]); });
  assert.ok(full[31][0] > full[0][1] * 10); // the highs are far above the bass
  const bass = Pure.vizBands(8, 44100, 2048, 'bass');
  assert.ok(bass[7][1] <= Math.ceil(250 / (44100 / 2048)) + 1); // nothing above about 250 Hz
  assert.equal(Pure.vizBands(0, 44100, 2048, 'nope').length, 1); // a bad count or range still gives something usable
});

test('vizBands never gives a bar less than one bin, so the low bars do not repeat each other', () => {
  for (const sr of [44100, 48000]) {
    for (const n of [16, 64, 128]) {
      const b = Pure.vizBands(n, sr, 2048, 'full');
      const first = b.slice(0, 12).map(x => x.join('-'));
      assert.equal(new Set(first).size, first.length, `${n} bars at ${sr}: the first bars repeat`);
      b.forEach(([x, y], i) => { assert.ok(y >= x); if (i) assert.equal(x, b[i - 1][1] + 1, `${n} bars at ${sr}: bar ${i} does not follow bar ${i - 1}`); }); // each bin belongs to one bar
    }
  }
});

test('vizBands accepts a [lowest, highest] range and falls back for a bad one', () => {
  const custom = Pure.vizBands(32, 48000, 2048, [100, 4000]);
  const hz = 48000 / 2048;
  assert.equal(custom.length, 32);
  assert.ok(custom[0][0] >= Math.floor(100 / hz) && custom[31][1] <= Math.ceil(4000 / hz));
  assert.deepEqual(Pure.vizBands(32, 48000, 2048, [NaN, 4000]), Pure.vizBands(32, 48000, 2048, 'full'));
  assert.deepEqual(Pure.vizBands(32, 48000, 2048, [1, 2, 3]), Pure.vizBands(32, 48000, 2048, 'full'));
});

test('vizDetectRange finds the pitches the sound uses and stays inside the full range', () => {
  const hz = 48000 / 2048;
  const spectrum = (from, to, level = 150) => Float32Array.from({ length: 1024 }, (_, k) => (k * hz >= from && k * hz <= to ? level : 0));
  const r = Pure.vizDetectRange(spectrum(60, 8000), 48000, 2048);
  assert.ok(r[0] > 40 && r[0] < 80, `lowest ${r[0]}`); // (a bin is about 23 Hz wide)
  assert.ok(r[1] >= 8000 && r[1] < 10000, `highest ${r[1]}`);
  const wide = Pure.vizDetectRange(spectrum(0, 24000), 48000, 2048);
  assert.ok(wide[0] >= 30 && wide[1] <= 16000);
  assert.equal(Pure.vizDetectRange(new Float32Array(1024), 48000, 2048), null); // silence: no answer
  assert.equal(Pure.vizDetectRange(spectrum(60, 8000, 20), 48000, 2048), null); // too quiet to tell
  const tone = Pure.vizDetectRange(spectrum(1000, 1100), 48000, 2048); // one tone is opened up to at least two octaves
  assert.ok(tone[1] / tone[0] >= 3.99 && tone[0] >= 30 && tone[1] <= 16000);
  const low = Pure.vizDetectRange(spectrum(30, 120), 48000, 2048), top = Pure.vizDetectRange(spectrum(9000, 16000), 48000, 2048);
  assert.ok(low[0] >= 30 && low[1] / low[0] >= 3.99);
  assert.ok(top[1] <= 16000 && top[1] / top[0] >= 3.99);
});

test('vizDetectRange ignores a single stray bin and quiet bins next to loud ones', () => {
  const hz = 48000 / 2048;
  const levels = Float32Array.from({ length: 1024 }, (_, k) => (k * hz >= 100 && k * hz <= 3000 ? 160 : 0));
  levels[Math.round(15000 / hz)] = 200; // a lone spike far above the rest
  levels[Math.round(35 / hz)] = 200; // and one far below
  const r = Pure.vizDetectRange(levels, 48000, 2048);
  assert.ok(r[0] > 60 && r[1] < 5000, `${r}`);
  const faint = Float32Array.from({ length: 1024 }, (_, k) => (k * hz < 1000 ? 200 : k * hz < 6000 ? 30 : 0)); // 30 is under a third of 200
  assert.ok(Pure.vizDetectRange(faint, 48000, 2048)[1] < 1500);
});

test('vizEaseRange moves from the current range towards the target on a log scale', () => {
  assert.deepEqual(Pure.vizEaseRange([30, 16000], [60, 4000], 0), [30, 16000]);
  const full = Pure.vizEaseRange([30, 16000], [60, 4000], 1);
  assert.ok(Math.abs(full[0] - 60) < 1e-9 && Math.abs(full[1] - 4000) < 1e-9);
  const half = Pure.vizEaseRange([100, 10000], [400, 2500], 0.5);
  assert.ok(Math.abs(half[0] - 200) < 1e-9 && Math.abs(half[1] - 5000) < 1e-9); // the geometric middle
  assert.deepEqual(Pure.vizEaseRange([30, 16000], [60, 4000], 5), Pure.vizEaseRange([30, 16000], [60, 4000], 1)); // k stays between 0 and 1
});

test('vizLevel takes the loudest bin of a bar, applies the sensitivity and stays between 0 and 1', () => {
  const bytes = new Uint8Array([0, 0, 128, 255, 10]);
  assert.equal(Pure.vizLevel(bytes, [0, 1], 100, 0), 0);
  assert.ok(Pure.vizLevel(bytes, [1, 3], 100, 0) <= 1);
  assert.equal(Pure.vizLevel(bytes, [3, 3], 400, 1), 1);
  assert.ok(Pure.vizLevel(bytes, [2, 2], 200, 0.5) > Pure.vizLevel(bytes, [2, 2], 100, 0.5));
});

test('leaderboardRank picks the rank that matches the sorting, over everyone or inside the country', () => {
  const row = { rank: 1, raw_rank: 2, extremes_rank: 3, hardest_rank: 4, country_rank: 5, country_raw_rank: 6, country_extremes_rank: 7, country_hardest_rank: 8 };
  assert.deepEqual(Pure.LB_ORDERS.map(o => o[0]), ['TotalPoints', 'RawPoints', 'ExtremeCount', 'Hardest']);
  assert.deepEqual(Pure.LB_ORDERS.map(o => Pure.leaderboardRank(row, o[0], false)), [1, 2, 3, 4]);
  assert.deepEqual(Pure.LB_ORDERS.map(o => Pure.leaderboardRank(row, o[0], true)), [5, 6, 7, 8]);
  assert.equal(Pure.leaderboardRank(row, 'Nope', false), 1); // an unknown sorting reads as total points
  assert.equal(Pure.leaderboardRank({}, 'Hardest', false), 0); // a missing rank is 0, never NaN
  assert.equal(Pure.leaderboardRank(null, 'Hardest', true), 0);
});

test('leaderboardScore and whatIfScore compare a row and a person the same way for every sorting', () => {
  const pos = (id) => ({ a: 1, b: 40 }[id] ?? null);
  const row = { total_points: 5000, pack_points: 700, extremes: 12, hardest: { level_id: 'b' } };
  assert.equal(Pure.leaderboardScore(row, 'TotalPoints', pos), 5000);
  assert.equal(Pure.leaderboardScore(row, 'RawPoints', pos), 4300);
  assert.equal(Pure.leaderboardScore(row, 'ExtremeCount', pos), 12);
  assert.equal(Pure.leaderboardScore(row, 'Hardest', pos), -40);
  assert.equal(Pure.leaderboardScore({ hardest: null }, 'Hardest', pos), -Infinity);
  assert.equal(Pure.leaderboardScore({ hardest: { level_id: 'zzz' } }, 'Hardest', pos), -Infinity); // a level that is not known
  assert.equal(Pure.leaderboardScore(null, 'TotalPoints', pos), -Infinity);
  const mine = { total: 5200, raw: 4500, count: 13, best: 1 };
  assert.deepEqual(['TotalPoints', 'RawPoints', 'ExtremeCount', 'Hardest'].map(o => Pure.whatIfScore(o, mine)), [5200, 4500, 13, -1]);
  assert.equal(Pure.whatIfScore('Hardest', { best: null }), -Infinity);
  assert.ok(Pure.whatIfScore('Hardest', mine) > Pure.leaderboardScore(row, 'Hardest', pos)); // a harder level (smaller position) scores higher
});

test('rankSeries picks one list, sorting and scope in time order, and rankScale puts the best rank on top with whole numbers', () => {
  const mk = (at, mode, g, c, source = 'account') => ({ mode, source, at, country: 36, ranks: { TotalPoints: { g, c }, RawPoints: { g: null, c: null }, ExtremeCount: { g: null, c: null }, Hardest: { g: null, c: null } } });
  const samples = [mk('2026-03-01T00:00:00.000Z', 'classic', 30, 4), mk('2026-01-01T00:00:00.000Z', 'classic', 40, null), mk('2026-02-01T00:00:00.000Z', 'platformer', 9, 1)];
  assert.deepEqual(Pure.rankSeries(samples, 'classic', 'account', 'TotalPoints', 'global').map(p => p.rank), [40, 30]);
  assert.deepEqual(Pure.rankSeries(samples, 'classic', 'account', 'TotalPoints', 'country').map(p => p.rank), [4]); // a record without a country rank is left out
  assert.deepEqual(Pure.rankSeries(samples, 'classic', 'account', 'RawPoints', 'global'), []);
  assert.deepEqual(Pure.rankSeries([mk('2026-04-01T00:00:00.000Z', 'classic', 11, 2, 'personal')], 'classic', 'account', 'TotalPoints', 'global'), []); // another source is another line
  assert.deepEqual(Pure.rankSeries([mk('2026-04-01T00:00:00.000Z', 'classic', 11, 2, 'personal')], 'classic', 'personal', 'TotalPoints', 'global').map(p => p.rank), [11]);
  assert.deepEqual(Pure.rankSeries(samples, 'classic', 'account', 'TotalPoints', 'global', (ms) => ms >= Date.parse('2026-02-15')).map(p => p.rank), [30]);
  assert.deepEqual(Pure.rankSeries(null, 'classic', 'account', 'TotalPoints', 'global'), []);
  const sc = Pure.rankScale([12, 15, 9]);
  assert.ok(sc.min >= 1 && sc.min <= 9 && sc.max >= 15);
  assert.ok(sc.ticks.every(Number.isInteger) && sc.ticks.length >= 2 && sc.ticks[0] === sc.min && sc.ticks[sc.ticks.length - 1] === sc.max);
  assert.ok(Pure.rankScale([1, 1]).min === 1 && Pure.rankScale([1, 1]).max > 1); // rank 1 alone still has a range, and never goes below 1
});

test('deathRates: reach is how many got to a percent, pass is how many got past it once there', () => {
  const agg = { f0: { 0: 2, 1: 1, 100: 1 }, runs: [[0, 100, 1], [76, 100, 2]] };
  const both = Pure.deathRates(agg, 'both'), at = (r, p) => r.points[p];
  assert.equal(both.total, 7);
  assert.deepEqual([at(both, 0).started, at(both, 0).reached, at(both, 0).died], [5, 5, 2]);
  assert.equal(at(both, 0).pass, 0.6);                     // 3 of the 5 that reached 0 % got past it
  assert.equal(at(both, 1).reach, 0.6);                    // 3 of 5 got to 1 %
  assert.equal(at(both, 76).started, 7);                   // the two runs that began at 76 % count from there on
  assert.equal(at(both, 100).pass, null);                  // nothing to pass at the end
  const f0 = Pure.deathRates(agg, 'f0');
  assert.deepEqual([at(f0, 1).started, at(f0, 1).reached, at(f0, 1).pass], [4, 2, 0.5]);
  assert.equal(Pure.deathRates(agg, 'runs').total, 3);
  assert.equal(Pure.deathRates(null, 'both').total, 0);
});

test('addNoteClick keeps every click of a note, oldest first, and only the newest NOTE_HISTORY_MAX', () => {
  const n = { days: 1 };
  Pure.addNoteClick(n, 1, '2026-12-17T10:00:00.000Z');
  n.days = 0; Pure.addNoteClick(n, -1, '2026-12-17T11:00:00.000Z');
  assert.deepEqual(n.history, [{ at: '2026-12-17T10:00:00.000Z', d: 1, days: 1 }, { at: '2026-12-17T11:00:00.000Z', d: -1, days: 0 }]);
  for (let i = 0; i < Pure.NOTE_HISTORY_MAX + 5; i++) Pure.addNoteClick(n, 1, '2026-12-18T00:00:00.000Z');
  assert.equal(n.history.length, Pure.NOTE_HISTORY_MAX);
  assert.equal(n.history[0].d, 1);
});

test('matchRange reads the same range forms as pos: in the search box', () => {
  assert.equal(Pure.matchRange(50, '50'), true);
  assert.equal(Pure.matchRange(50, '1-75'), true);
  assert.equal(Pure.matchRange(80, '1-75'), false);
  assert.equal(Pure.matchRange(150, '>150'), false);
  assert.equal(Pure.matchRange(150, '<=150'), true);
  assert.equal(Pure.matchRange(12.5, '>=12.5'), true);
  assert.equal(Pure.matchRange(null, '1-75'), false);
  assert.equal(Pure.matchRange(5, 'abc'), null);
});

test('levelExtraOk applies the extra list filters; points are the displayed ones (the API sends ten times)', () => {
  const lv = { level_id: 1, position: 40, points: 3505, gddl_tier: 28.4, edel_enjoyment: 81, is_edel_pending: false, two_player: true, requires_raw_footage: false };
  const ctx = { isFav: (id) => id === 1, isFollow: () => false };
  const ok = (o) => Pure.levelExtraOk(lv, Pure.cleanExtra(o), ctx);
  assert.equal(ok({}), true);
  assert.equal(ok({ pointsMin: 350, pointsMax: 351 }), true);
  assert.equal(ok({ pointsMin: 400 }), false);
  assert.equal(ok({ posMin: 1, posMax: 39 }), false);
  assert.equal(ok({ gddlMin: 28 }), true);
  assert.equal(ok({ edel: 'rated' }), true);
  assert.equal(ok({ edel: 'pending' }), false);
  assert.equal(ok({ twoPlayer: 'yes', raw: 'no' }), true);
  assert.equal(ok({ raw: 'yes' }), false);
  assert.equal(ok({ fav: 'yes' }), true);
  assert.equal(ok({ follow: 'yes' }), false);
  assert.equal(Pure.levelExtraOk({ level_id: 2, position: 5 }, Pure.cleanExtra({ gddlMin: 1 }), ctx), false); // no GDDL tier: does not pass a tier filter
  assert.equal(Pure.extraCount(Pure.cleanExtra({ posMin: 1, posMax: 9, edel: 'rated', raw: 'bogus' })), 2);
  assert.deepEqual(Pure.cleanExtra({ pointsMin: -3, edel: 'x' }), Pure.EXTRA_DEFAULT);
});

test('a tag learns its description from a whole tag and keeps it by name', () => {
  const v = Pure.tagInfoVersion();
  Pure.tagNames([{ id: '11111111-2222-3333-4444-555555555555', name: 'Test Tag', description: ' Needs  testing ', category: 'Gameplay' }]);
  assert.equal(Pure.tagInfoOf('test tag').description, 'Needs  testing');
  assert.ok(Pure.tagInfoVersion() > v);
  const v2 = Pure.tagInfoVersion();
  Pure.tagNames([{ name: 'Test Tag', description: 'Needs  testing' }]);
  assert.equal(Pure.tagInfoVersion(), v2); // nothing new
  Pure.loadTagInfo([{ name: 'Saved One', description: 'From the file' }, { nope: true }]);
  assert.equal(Pure.tagInfoOf('SAVED ONE').description, 'From the file');
  assert.equal(Pure.tagInfoOf('unknown'), null);
});
