const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const P = require('../renderer/pure.js');

// Draws every kind of card, in every format, on a stand-in canvas that records where text is drawn, with deliberately overloaded
// content. Checks nothing throws and that all text stays between the top row and the bottom of the card.
function setup() {
  const src = fs.readFileSync(path.join(__dirname, '../renderer/card.js'), 'utf8')
    .replace('fx.openLevelCard = async', 'fx.__t = { drawLevel, drawProfile, drawList, drawRecap, levelData, profileData, listData }; fx.openLevelCard = async');
  const calls = [];
  let font = '10px x';
  const g = new Proxy({}, {
    get: (t, k) => {
      if (k === 'measureText') return (txt) => ({ width: String(txt).length * parseInt((/(\d+)px/.exec(font) || [0, 20])[1], 10) * 0.55 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      if (k === 'font') return font;
      return k in t ? t[k] : (...a) => { if (k === 'fillText') calls.push(a[2]); };
    },
    set: (t, k, v) => { if (k === 'font') font = v; t[k] = v; return true; },
  });
  const lv = (i, n) => ({ level_id: i, name: n, position: i, points: 1000 + i * 7 });
  const ctx = {
    window: {}, document: {}, Pure: P, onAccentFor: () => '#fff', songLabelOf: () => '', levelDifficulty: () => ({ diff: { name: 'Apocalyptic Demon', color: '#35113f' }, estimated: true }), toAlpha2: () => 'AU', uniqueVerifiers: () => [], personName: (p) => (p && p.name) || '',
    formatPoints: (p) => String(p / 10), fmtTier: String, levelWebUrl: (i) => 'https://aredl.net/' + i, humanizeKey: (k) => k, formatValue: String,
    state: { signedIn: true }, modeStore: { classic: { completedIds: new Set(['1', '3']) }, platformer: { completedIds: new Set() } },
    levelsOf: () => [lv(1, 'Alpha'), lv(2, 'Beta'), lv(3, 'Gamma Level With A Longer Name'), lv(4, 'Delta')], console,
  };
  ctx.window.fx = {};
  vm.createContext(ctx);
  ctx.fx = ctx.window.fx;
  vm.runInContext(src, ctx);
  return { T: ctx.window.fx.__t, g, calls, lv };
}
const pal = { bg: '#0a0a0c', text: '#fff', dim: '#bbb', faint: '#888', accent: '#f60', on: '#fff', font: 'P' };

function check(name, kind, make) {
  test(`the ${name} card stays on the card in every format`, () => {
    const { T, g, calls, lv } = setup();
    for (const format of ['wide', 'square', 'portrait']) {
      calls.length = 0;
      const o = P.cleanCardOptions({ format, completion: 'done', hardest: true, dates: true, song: true, blur: 30, flag: true, shade: 80, glow: true, frame: true }, kind);
      const canvas = { getContext: () => g };
      make(T, canvas, o, lv);
      const ys = calls.filter(Number.isFinite);
      assert.ok(ys.length > 5, `${format}: something was drawn`);
      assert.ok(Math.min(...ys) >= 60, `${format}: text above the card (${Math.min(...ys)})`);
      assert.ok(Math.max(...ys) <= canvas.height, `${format}: text below the card (${Math.max(...ys)})`);
    }
  });
}
const longName = 'Bloodbath With A Really Long Name That Needs Two Lines To Show Fully Here';
check('level', 'level', (T, c, o) => T.drawLevel(c, T.levelData({ name: longName, position: 12, points: 3456, edel_enjoyment: 87.6, level_id: 1, nlw_tier: 'Extreme', gddl_tier: 28.5, song: 1, tags: Array.from({ length: 12 }, (_, i) => 'Tag' + i) }, 'classic', { publisher: { name: 'Pub' } }), o, null, pal));
check('profile', 'profile', (T, c, o, lv) => T.drawProfile(c, T.profileData({ data: { global_name: 'SomePlayerWithAVeryLongDisplayName', clan: { name: 'Clan' }, rank: { extremes: 5, country_extremes: 2 } }, isMe: false, mode: 'classic', completed: [lv(3, 'Gamma'), lv(1, 'Alpha'), lv(2, 'Beta')], created: [lv(1, 'a')], packs: [1, 2] }, null, { naturalWidth: 160, naturalHeight: 120 }), o, null, pal, false));
check('list', 'list', (T, c, o) => T.drawList(c, T.listData({ name: 'To practise this month and beyond', items: Array.from({ length: 30 }, (_, i) => ({ level_id: i + 1, name: 'Level number ' + (i + 1), mode: 'classic' })) }), o, null, pal));
check('recap', 'recap', (T, c, o) => T.drawRecap(c, { year: 2025, mode: 'classic', count: 47, prev: 30, points: '1,234.5', hardest: 'Some Very Hard Level (tier 31)', attempts: 'Another (12,345)', busiest: 'Jul (9)', dates: '01/01/2025 → 30/12/2025', perMonth: [1, 2, 3, 4, 5, 9, 8, 7, 3, 2, 1, 2] }, o, null, pal));

test('a level without a tier is labelled as an estimate on its card, and the label stays on the card', () => {
  const { T, g, calls } = setup();
  const d = T.levelData({ name: 'Some Level', position: 40, level_id: 7 }, 'classic', null);
  assert.equal(d.estimated, true);
  assert.equal(d.difficulty.name, 'Apocalyptic Demon');
  const texts = [];
  const spy = new Proxy(g, { get: (t, k) => (k === 'fillText' ? (txt, x, y) => { texts.push(String(txt)); return t.fillText(txt, x, y); } : t[k]), set: (t, k, v) => { t[k] = v; return true; } });
  for (const format of ['wide', 'square', 'portrait']) {
    texts.length = 0;
    const canvas = { getContext: () => spy };
    T.drawLevel(canvas, d, P.cleanCardOptions({ format }, 'level'), null, pal);
    assert.ok(texts.some(t => /ESTIMATED DIFFICULTY/.test(t)), `${format}: the estimate is marked`);
    assert.ok(calls.filter(Number.isFinite).every(y => y <= canvas.height), `${format}: label on the card`);
  }
});
