// learnRateLimit lives in the page script (renderer/app.js), so its source is cut out and run here with a stand-in for the settings.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
const grab = (start, end) => { const a = src.indexOf(start); assert.ok(a >= 0, `missing: ${start}`); return src.slice(a, src.indexOf(end, a)); };
const code = grab('const LOG_PLACES = [', 'function logRowHtml') + grab('function ratePeaks()', 'function logRowHtml');

function load() {
  const ctx = { appSettings: {}, setSetting(k, v) { ctx.appSettings[k] = v; }, URL };
  const { learnRateLimit } = new Function('ctx', `with (ctx) { ${code}; return { learnRateLimit }; }`)(ctx);
  return { ctx, learnRateLimit };
}
const t0 = Date.parse('2026-11-29T10:00:00Z');
const mk = (ms, status, url = 'https://api.aredl.net/v2/api/aredl/levels') => ({ url, status, timestamp: new Date(t0 + ms).toISOString() });

test('a 429 keeps the number of requests that went through as the limit', () => {
  const { ctx, learnRateLimit } = load();
  const log = []; for (let i = 0; i < 30; i++) log.push(mk(i * 1000, 200));
  const hit = mk(31000, 429); log.push(hit);
  learnRateLimit(hit, log);
  assert.equal(ctx.appSettings.rateLimitHits.aredl.count, 30);
  assert.equal(ctx.appSettings.rateLimitHits.aredl.unit, 'minute');
});
test('the same answer is not counted twice, and a later 429 replaces the number (lower or higher)', () => {
  const { ctx, learnRateLimit } = load();
  const log = [mk(0, 200), mk(1000, 200), mk(2000, 200)];
  const a = mk(3000, 429); log.push(a); learnRateLimit(a, log);
  assert.equal(ctx.appSettings.rateLimitHits.aredl.count, 3);
  const before = JSON.stringify(ctx.appSettings.rateLimitHits); learnRateLimit(a, log);
  assert.equal(JSON.stringify(ctx.appSettings.rateLimitHits), before);
  const later = [mk(200000, 200), mk(201000, 429)]; learnRateLimit(later[1], log.concat(later));
  assert.equal(ctx.appSettings.rateLimitHits.aredl.count, 1);
});
test('a 429 with nothing before it saves nothing', () => {
  const { ctx, learnRateLimit } = load();
  const lone = mk(0, 429, 'https://www.youtube.com/results'); learnRateLimit(lone, [lone]);
  assert.equal(ctx.appSettings.rateLimitHits, undefined);
});
