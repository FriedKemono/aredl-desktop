const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const load = () => {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../renderer/releases.js'), 'utf8') + '\nthis.R = APP_RELEASES;', ctx);
  return ctx.R;
};

test('every changelog item that points at something in the app points at a spotlight that exists', () => {
  const tour = fs.readFileSync(path.join(__dirname, '../renderer/tour.js'), 'utf8');
  const spots = load().flatMap(r => r.items.map(i => i[3])).filter(Boolean);
  assert.ok(spots.length > 0);
  for (const id of spots) assert.ok(tour.includes(`'${id}': {`), `no spotlight "${id}" in tour.js`);
});

test('changelog dates are DD-MM-YYYY and versions match package.json at the top', () => {
  const rel = load();
  rel.forEach(r => { if (r.date !== undefined) assert.match(r.date, /^\d{2}-\d{2}-\d{4}$/); });
  assert.ok(rel[0].date, 'the newest entry needs a date');
  assert.equal(rel[0].version, require('../package.json').version);
});

test('there is a Light theme and the interface scale stays inside the window’s limits', () => {
  const app = fs.readFileSync(path.join(__dirname, '../renderer/app.js'), 'utf8');
  assert.match(app, /id: 'light'[^\n]*light: true/);
  assert.match(app, /UI_SCALE_MIN = 70, UI_SCALE_MAX = 160/);
  assert.match(fs.readFileSync(path.join(__dirname, '../main.js'), 'utf8'), /Math\.min\(1\.6, Math\.max\(0\.7/);
});

test('every level button has an id in Pure.LEVEL_TOOL_IDS, an icon and its markup, and the setting keeps only known ids', () => {
  const Pure = require('../renderer/pure.js');
  const app = fs.readFileSync(path.join(__dirname, '../renderer/app.js'), 'utf8');
  const ids = [...app.matchAll(/\{ id: '(\w+)',\s+name: '[^']+',\s+icon: '/g)].map(m => m[1]);
  assert.deepEqual(ids, Pure.LEVEL_TOOL_IDS);
  ids.forEach(id => assert.ok(app.includes(`\n    ${id}: () =>`), `no markup for the "${id}" button`));
  const { SPEC } = require('../settings-transfer.js');
  assert.deepEqual(SPEC.hiddenTools.check(['card', 'nope', 'card', 'queue']), ['card', 'queue']);
  assert.equal(SPEC.hiddenTools.check('card'), undefined);
});
