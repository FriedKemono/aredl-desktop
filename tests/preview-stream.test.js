'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PreviewStream, FAR_AHEAD } = require('../preview-stream');

const tmp = () => path.join(os.tmpdir(), `aredl-preview-test-${process.pid}-${Math.random().toString(16).slice(2)}.mp3`);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const bytes = (n) => Buffer.from(Array.from({ length: n }, (_, i) => (i * 7 + 3) % 251));

// An origin that sends `body` in `chunks` pieces, `gap` ms apart (so the download visibly takes a while), and answers ranges when `ranges` is on.
function origin(body, { chunks = 10, gap = 60, ranges = true, cutAt = null } = {}) {
  const log = [];
  const server = http.createServer(async (req, res) => {
    const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
    log.push(req.headers.range || null);
    if (m && ranges) {
      const a = Number(m[1]), b = Math.min(Number(m[2]), body.length - 1);
      res.writeHead(206, { 'Content-Length': b - a + 1, 'Content-Range': `bytes ${a}-${b}/${body.length}` });
      res.end(body.subarray(a, b + 1));
      return;
    }
    res.writeHead(200, { 'Content-Length': body.length });
    const size = Math.ceil(body.length / chunks);
    for (let i = 0; i < body.length; i += size) {
      if (cutAt != null && i >= cutAt) { res.destroy(); return; }
      res.write(body.subarray(i, i + size));
      await sleep(gap);
    }
    res.end();
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, log, url: `http://127.0.0.1:${server.address().port}/song.mp3`, close: () => new Promise(r => server.close(r)) })));
}

// Starts a PreviewStream on an origin's download and a server that hands it out, like main.js does.
async function setup(body, originOpts, streamOpts = {}) {
  const o = await origin(body, originOpts);
  const file = tmp(), progress = [];
  const controller = new AbortController();
  const res = await fetch(o.url, { signal: controller.signal });
  const total = Number(res.headers.get('content-length'));
  const stream = new PreviewStream({
    file, total, contentType: 'audio/mpeg', maxBytes: streamOpts.maxBytes,
    fetchRange: streamOpts.noRanges ? null : async (a, b) => { const r = await fetch(o.url, { headers: { Range: `bytes=${a}-${b}` } }); return r.status === 206 ? r : null; },
    onProgress: (p) => progress.push(p),
  });
  const reader = res.body.getReader();
  const first = await reader.read();
  stream.start(reader, Buffer.from(first.value), controller);
  const player = http.createServer((req, rs) => stream.serve(req, rs));
  await new Promise(r => player.listen(0, '127.0.0.1', r));
  const get = (range) => fetch(`http://127.0.0.1:${player.address().port}/`, range ? { headers: { Range: range } } : {});
  const cleanup = async () => { stream.abort(); await stream.running; player.closeAllConnections(); await new Promise(r => player.close(r)); await o.close(); fs.rmSync(file, { force: true }); };
  return { o, stream, get, progress, file, cleanup, total };
}

test('the first bytes are served long before the download has finished', async () => {
  const body = bytes(400 * 1024);
  const t = await setup(body, { chunks: 10, gap: 80 });
  try {
    const started = Date.now();
    const r = await t.get();
    assert.equal(r.status, 200);
    assert.equal(Number(r.headers.get('content-length')), body.length); // the length is known at once, so the player can show it and seek
    const reader = r.body.getReader();
    const first = await reader.read();
    const sinceStart = Date.now() - started;
    assert.ok(first.value.length > 0);
    assert.ok(!t.stream.done, 'the download is still running when the first bytes arrive');
    assert.ok(sinceStart < 400, `the first bytes took ${sinceStart} ms`);
    let got = Buffer.from(first.value);
    for (;;) { const n = await reader.read(); if (n.done) break; got = Buffer.concat([got, Buffer.from(n.value)]); }
    assert.ok(got.equals(body), 'the whole file arrives intact');
    assert.ok(t.stream.done);
  } finally { await t.cleanup(); }
});

test('a range inside the downloaded part is answered at once, one just past it waits for the bytes', async () => {
  const body = bytes(300 * 1024);
  const t = await setup(body, { chunks: 6, gap: 150 }); // 50 KB every 150 ms
  try {
    assert.ok(await t.stream.ready(40 * 1024, 3000));
    const early = await t.get('bytes=1000-1999');
    assert.equal(early.status, 206);
    assert.equal(early.headers.get('content-range'), `bytes 1000-1999/${body.length}`);
    assert.ok(Buffer.from(await early.arrayBuffer()).equals(body.subarray(1000, 2000)));
    assert.ok(!t.stream.done);
    const from = t.stream.written + 20 * 1024; // a little ahead: not "far", so it waits for the download to get there
    assert.ok(from - t.stream.written < FAR_AHEAD);
    const late = await t.get(`bytes=${from}-${from + 999}`);
    assert.equal(late.status, 206);
    assert.ok(Buffer.from(await late.arrayBuffer()).equals(body.subarray(from, from + 1000)));
    assert.ok(t.o.log.every(x => x === null), 'nothing was asked of the origin but the one download');
  } finally { await t.cleanup(); }
});

test('a read far ahead of the download asks the origin for just that part', async () => {
  const body = bytes(900 * 1024);
  const t = await setup(body, { chunks: 9, gap: 200 });
  try {
    assert.ok(await t.stream.ready(10 * 1024, 3000));
    const started = Date.now();
    const tail = await t.get(`bytes=${body.length - 128}-`); // what a player does to look for tags at the end of an MP3
    assert.equal(tail.status, 206);
    assert.ok(Buffer.from(await tail.arrayBuffer()).equals(body.subarray(body.length - 128)));
    assert.ok(Date.now() - started < 1000 && !t.stream.done, 'it did not wait for the whole download');
    assert.ok(t.o.log.some(x => x === `bytes=${body.length - 128}-${body.length - 1}`), `the origin saw ${JSON.stringify(t.o.log)}`);
  } finally { await t.cleanup(); }
});

test('an origin that does not do ranges: a far read waits for the download instead', async () => {
  const body = bytes(120 * 1024);
  const t = await setup(body, { chunks: 4, gap: 80, ranges: false });
  try {
    const tail = await t.get(`bytes=${body.length - 64}-`);
    assert.equal(tail.status, 206);
    assert.ok(Buffer.from(await tail.arrayBuffer()).equals(body.subarray(body.length - 64)));
  } finally { await t.cleanup(); }
});

test('bad ranges are refused and a suffix range works', async () => {
  const body = bytes(50 * 1024);
  const t = await setup(body, { chunks: 2, gap: 10 });
  try {
    assert.equal((await t.get(`bytes=${body.length + 5}-`)).status, 416);
    const suffix = await t.get('bytes=-100');
    assert.equal(suffix.status, 206);
    assert.ok(Buffer.from(await suffix.arrayBuffer()).equals(body.subarray(body.length - 100)));
  } finally { await t.cleanup(); }
});

test('progress is reported while it downloads and once more at the end', async () => {
  const body = bytes(200 * 1024);
  const t = await setup(body, { chunks: 8, gap: 100 });
  try {
    await t.stream.running;
    const p = t.progress;
    assert.ok(p.length >= 3, `${p.length} reports`);
    assert.ok(p.every((x, i) => i === 0 || x.written >= p[i - 1].written), 'it only grows');
    assert.ok(p.slice(0, -1).some(x => !x.done && x.written > 0 && x.written < body.length), 'partial progress was reported');
    assert.deepEqual(p[p.length - 1], { written: body.length, total: body.length, done: true, failed: false });
  } finally { await t.cleanup(); }
});

test('a download that breaks off fails: the player gets an error, not a short file', async () => {
  const body = bytes(200 * 1024);
  const t = await setup(body, { chunks: 10, gap: 40, cutAt: 100 * 1024 });
  try {
    const live = await t.get(); // asked while the download is still going: the response is cut short when the download breaks off
    assert.equal(live.status, 200);
    await assert.rejects(async () => { await live.arrayBuffer(); }, 'the body ends with an error, so the player reports it');
    await t.stream.running;
    assert.ok(t.stream.failed, 'marked as failed');
    assert.equal(t.progress[t.progress.length - 1].failed, true);
    assert.equal((await t.get()).status, 502); // and a later request is refused
    assert.equal(await t.stream.ready(body.length, 500), false);
  } finally { await t.cleanup(); }
});

test('a file over the limit is refused while it downloads', async () => {
  const body = bytes(200 * 1024);
  const t = await setup(body, { chunks: 10, gap: 10 }, { maxBytes: 80 * 1024 });
  try {
    await t.stream.running;
    assert.ok(/larger than/.test(t.stream.failed || ''));
    assert.ok(t.stream.written <= 80 * 1024);
  } finally { await t.cleanup(); }
});

test('stopping the download lets go of the file so it can be deleted', async () => {
  const body = bytes(400 * 1024);
  const t = await setup(body, { chunks: 10, gap: 200 });
  try {
    assert.ok(await t.stream.ready(30 * 1024, 3000));
    t.stream.abort();
    await t.stream.running;
    assert.ok(!t.stream.done && !t.stream.failed);
    fs.unlinkSync(t.file); // (on Windows this throws while the file is still open)
    assert.ok(!fs.existsSync(t.file));
    const r = await t.get();
    assert.equal(r.status, 410);
  } finally { await t.cleanup(); }
});

test('ready() gives up after the time it was given', async () => {
  const body = bytes(100 * 1024);
  const t = await setup(body, { chunks: 2, gap: 1500 });
  try {
    const started = Date.now();
    assert.equal(await t.stream.ready(body.length, 200), false);
    assert.ok(Date.now() - started < 1000);
  } finally { await t.cleanup(); }
});
