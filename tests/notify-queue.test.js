// The notification queue lives in main.js, so its source is cut out and run here with a fake clock, fake timers and a fake notification.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Pure = require('../renderer/pure.js');

const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const a = src.indexOf('let notifyBuffer = [], notifyTimer = null;');
const endMark = 'notifyTimer = setTimeout(flushNotifications, force ? 0 : 3000);\n}';
const b = src.indexOf(endMark, a) + endMark.length;
assert.ok(a > 0 && b > a, 'the queue code was not found in main.js');
const code = src.slice(a, b);

function load() {
  const ctx = { shown: [], timers: [] };
  ctx.Pure = Pure;
  ctx.showDesktopNotification = (n) => ctx.shown.push(n);
  ctx.setTimeout = (fn, ms) => { const t = { fn, ms }; ctx.timers.push(t); return t; };
  ctx.clearTimeout = (t) => { const i = ctx.timers.indexOf(t); if (i >= 0) ctx.timers.splice(i, 1); };
  const api = new Function('ctx', `with (ctx) { ${code}; return { queueNotification, flushNotifications }; }`)(ctx);
  return { ctx, api };
}
const run = (ctx) => { const t = ctx.timers.shift(); if (t) t.fn(); };

test('notifications that come close together are shown as one', () => {
  const { ctx, api } = load();
  api.queueNotification({ title: 'A', tab: 'list' });
  api.queueNotification({ title: 'B', tab: 'list' });
  assert.equal(ctx.shown.length, 0);
  assert.equal(ctx.timers.length, 1);   // one timer: the second one restarted it
  assert.equal(ctx.timers[0].ms, 3000);
  run(ctx);
  assert.equal(ctx.shown.length, 1);
  assert.equal(ctx.shown[0].title, '2 notifications');
});

test('a single notification is shown as it is', () => {
  const { ctx, api } = load();
  api.queueNotification({ title: 'Only', body: 'b', levelId: 5 });
  run(ctx);
  assert.deepEqual(ctx.shown, [{ title: 'Only', body: 'b', levelId: 5 }]);
});

test('the test notification skips the wait', () => {
  const { ctx, api } = load();
  api.queueNotification({ title: 'Test' }, { force: true });
  assert.equal(ctx.timers[0].ms, 0);
  run(ctx);
  assert.equal(ctx.shown.length, 1);
  assert.equal(ctx.shown[0].title, 'Test');
});
