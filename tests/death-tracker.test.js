const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const D = require('../death-tracker.js');

// the shape the mod really writes (checked against a save: levels/<id>/metadata, general.dt, sessions/<n>.dt)
function makeMod() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dt-')), mod = path.join(root, 'geode', 'mods', D.MOD_ID), lv = path.join(mod, 'levels', '1642022');
  fs.mkdirSync(path.join(lv, 'sessions'), { recursive: true });
  fs.writeFileSync(path.join(mod, 'settings.json'), JSON.stringify({ 'save-path-new': 'C:\\Users\\someone\\elsewhere\\levels' }));
  fs.writeFileSync(path.join(lv, 'metadata'), JSON.stringify({ levelName: 'flappy hexagon', attempts: 166, realEndPercent: 100 }));
  const data = { deaths: { 2: 22, 10: 1, 57: 1, 101: 4, x: 2 }, runs: { '53-79': 3 }, newBests: [4, 8, 150], currentBest: 100 };
  fs.writeFileSync(path.join(lv, 'general.dt'), JSON.stringify(data));
  fs.writeFileSync(path.join(lv, 'sessions', '0.dt'), JSON.stringify({ lastPlayed: 1775477910, sessionStartDate: 0, data: { deaths: { 2: 15 }, newBests: [], currentBest: 48 } }));
  fs.writeFileSync(path.join(lv, 'sessions', '1775542805.dt'), JSON.stringify({ lastPlayed: 1775543425, sessionStartDate: 1775542805, data: { deaths: { 2: 7 }, newBests: [], currentBest: 57 } }));
  fs.writeFileSync(path.join(lv, 'sessions', 'notes.txt'), 'ignored');
  fs.mkdirSync(path.join(mod, 'levels', 'not-an-id'));
  return { root, mod, levels: path.join(mod, 'levels') };
}

test('the mod is found inside a game data folder, and is not found where it is not', () => {
  const m = makeMod();
  const found = D.inspect([os.tmpdir(), m.root]);
  assert.equal(found.installed, true);
  assert.equal(found.dir, m.mod);
  assert.equal(found.levelsDir, m.levels); // the mod's own save path is another computer's folder here, so the default one is used
  assert.equal(D.inspect([path.join(m.root, 'nothing'), '']).installed, false);
  assert.equal(D.inspect([]).installed, false);
});

test('only folders named by a level id count as levels', () => {
  const m = makeMod();
  assert.deepEqual(D.listLevels(m.levels), ['1642022']);
  assert.deepEqual(D.listLevels(path.join(m.root, 'missing')), []);
});

test('the older layout (counts per percent) is read, sessions keep their own counts', () => {
  const m = makeMod(), d = D.readLevel(m.levels, '1642022');
  assert.equal(d.name, 'flappy hexagon');
  assert.equal(d.attempts, 166);
  assert.deepEqual(d.general.f0, { 2: 22, 10: 1, 57: 1 }); // 101 % and a non-number are not percents
  assert.deepEqual(d.general.runs, [[53, 79, 3]]);
  assert.equal(d.general.total, 27);
  assert.deepEqual(d.general.newBests, [4, 8]);
  assert.deepEqual(d.sessions.map(s => s.start), [0, 1775542805]); // oldest first; only n.dt files are sessions
  assert.deepEqual(d.sessions[1].agg.f0, { 2: 7 });
});

// the newer layout: deaths with units (1,000,000 per percent) and times; sessions are time ranges
function makeNewMod() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dt-')), mod = path.join(root, 'geode', 'mods', D.MOD_ID), lv = path.join(mod, 'levels', '97183213');
  fs.mkdirSync(path.join(lv, 'sessions'), { recursive: true });
  fs.writeFileSync(path.join(lv, 'metadata'), JSON.stringify({ levelName: 'ADOMANIA', attempts: 26191, realEndPercent: 100 }));
  const occ = (...t) => t.map(x => (Array.isArray(x) ? { runEndTimestamp: x[0], cheated: true } : { runEndTimestamp: x, cheated: false }));
  const general = {
    deaths: { entries: [
      { endUnits: 571572, deaths: 3, occurrences: occ(100, 150, 900) },          // 0 %  (571,572 units)
      { endUnits: 1999999, deaths: 1, occurrences: occ(120) },                    // 1 %
      { endUnits: 100000000, deaths: 1, occurrences: occ(950) },                  // 100 %
    ] },
    runs: { entries: [
      { startUnits: 76000000, endUnits: 100000000, deaths: 2, occurrences: occ(130, [140]) }, // one cheated run
      { startUnits: 0, endUnits: 17400000, deaths: 1, occurrences: occ(920) },
    ] },
    newBests: [2.974676, 100],
    playtimeGeneral: { playtimeF0: 21812873933000, playtimeRuns: 10715202197000 },
    playtimePaused: { playtimeF0: 1996328482100, playtimeRuns: 1408236337400 },
    playtimeDead: { playtimeF0: 734458308200, playtimeRuns: 823072510000 },
  };
  fs.writeFileSync(path.join(lv, 'general.dt'), JSON.stringify(general));
  const empty = { deaths: { entries: [] }, runs: { entries: [] }, newBests: [2.5], playtimeGeneral: { playtimeF0: 5e9, playtimeRuns: 1e9 }, playtimePaused: {}, playtimeDead: {} };
  fs.writeFileSync(path.join(lv, 'sessions', '90.dt'), JSON.stringify({ lastPlayed: 200, sessionStartDate: 90, timeRanges: [{ start: 90, end: 200 }], data: empty }));
  fs.writeFileSync(path.join(lv, 'sessions', '900.dt'), JSON.stringify({ lastPlayed: 1000, sessionStartDate: 900, timeRanges: [{ start: 900, end: 960 }], data: empty }));
  return path.join(mod, 'levels');
}

test('the newer layout is counted like the mod counts it: percents from units, cheated deaths left out, sessions from their time ranges', () => {
  const d = D.readLevel(makeNewMod(), '97183213');
  assert.equal(d.name, 'ADOMANIA');
  assert.equal(d.attempts, 26191);
  assert.deepEqual(d.general.f0, { 0: 3, 1: 1, 100: 1 });
  assert.deepEqual(d.general.runs, [[0, 17, 1], [76, 100, 1]]);       // the cheated run is not counted
  assert.equal(d.general.total, 5 + 2);
  assert.deepEqual(d.general.newBests, [2, 100]);                       // 2.97 -> 2
  assert.deepEqual(d.general.playtime.general, { f0: 21812, runs: 10715 }); // nanoseconds -> seconds
  assert.equal(d.sessions.length, 2);
  const [early, late] = d.sessions;
  assert.equal(early.agg.total, 4);                                      // 100, 150, 120 and the run at 130
  assert.deepEqual(early.agg.f0, { 0: 2, 1: 1 });
  assert.deepEqual(early.agg.runs, [[76, 100, 1]]);
  assert.deepEqual(late.agg.f0, { 0: 1, 100: 1 });
  assert.deepEqual(late.agg.runs, [[0, 17, 1]]);
  assert.equal(early.agg.total + late.agg.total, d.general.total);
  assert.deepEqual(late.agg.newBests, [2]);
  assert.deepEqual(late.agg.playtime.general, { f0: 5, runs: 1 });
});

test('ids that could leave the levels folder, and levels that do not exist, give nothing', () => {
  const m = makeMod();
  assert.equal(D.readLevel(m.levels, '../1642022'), null);
  assert.equal(D.readLevel(m.levels, '1642022/../1642022'), null);
  assert.equal(D.readLevel(m.levels, '99'), null);
  assert.equal(D.readLevel('', '1642022'), null);
  assert.equal(D.isLevelId('12a'), false);
});

test('the mod counts as installed only with its package beside the game', () => {
  const game = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-'));
  const program = path.join(game, 'GeometryDash.exe');
  assert.equal(D.modPresent(program, 'win32'), false);
  fs.mkdirSync(path.join(game, 'geode', 'mods'), { recursive: true });
  fs.writeFileSync(path.join(game, 'geode', 'mods', `${D.MOD_ID}.geode`), '');
  assert.equal(D.modPresent(program, 'win32'), true);
  assert.equal(D.modPresent('', 'win32'), false);
  fs.rmSync(game, { recursive: true, force: true });
});
