// A song that is listened to (a nong or the original song, see main.js `nong:preview` / `song:preview`) is written to a temporary file WHILE it
// downloads, and the local server hands the file to the player while it is still arriving, so playback starts after the first moments of the
// download instead of after the last byte.
//
// The player is told the whole length at once (the Content-Length of the download), so it can show the length and seek. A read of a place the
// download has not reached yet waits until the bytes are there. A read far ahead of the download (a seek, or a player looking at the end of an
// MP3 for its tags) does not wait for the whole file: it is answered by asking the origin for just that range (`fetchRange`, which main.js logs
// in Settings › Other requests), and falls back to waiting when the origin does not do ranges.
//
// This file needs neither the page nor Electron (it is tested on its own: tests/preview-stream.test.js).
'use strict';
const fs = require('fs');

const FAR_AHEAD = 256 * 1024; // a read this far past what is downloaded is "far ahead"
const CHUNK = 64 * 1024;
const REPORT_MS = 150; // progress is reported at most this often (and always at the end)

class PreviewStream {
  // file: where it is written. total: the length from the download's headers, or null when it is not known (then the first read waits for the
  // end). contentType: for the player. maxBytes: the most that is accepted. fetchRange(start, end): a Response for that range or null.
  // onProgress({ written, total, done, failed }): progress for the page.
  constructor({ file, total, contentType, maxBytes, fetchRange, onProgress }) {
    this.file = file;
    this.total = Number.isFinite(total) && total > 0 ? total : null;
    this.contentType = contentType || 'application/octet-stream';
    this.maxBytes = maxBytes || Infinity;
    this.fetchRange = fetchRange || null;
    this.onProgress = onProgress || null;
    this.written = 0;
    this.done = false;
    this.failed = null; // the reason, once the download broke off
    this.aborted = false;
    this.running = null; // resolves when the writing has stopped, whatever the reason (never rejects)
    this.reader = null;
    this.controller = null;
    this.waiters = new Set();
    this.lastReport = 0;
  }

  wake() { const list = [...this.waiters]; this.waiters.clear(); list.forEach(fn => fn()); }
  wait() { return new Promise(resolve => this.waiters.add(resolve)); }
  get over() { return this.done || !!this.failed || this.aborted; }

  report(force) {
    if (!this.onProgress) return;
    const now = Date.now();
    if (!force && now - this.lastReport < REPORT_MS) return;
    this.lastReport = now;
    try { this.onProgress({ written: this.written, total: this.total, done: this.done, failed: !!this.failed }); } catch { /* the page is gone */ }
  }

  // Starts writing: `first` is what was already read from `reader` (a web stream reader), `controller` the AbortController of the request.
  start(reader, first, controller) {
    this.reader = reader;
    this.controller = controller || null;
    this.running = this.run(first);
    return this.running;
  }

  async run(first) {
    let fh = null;
    try {
      fh = await fs.promises.open(this.file, 'w');
      const put = async (buf) => {
        if (this.written + buf.length > this.maxBytes) throw new Error('The file is larger than 150 MB, so it was not downloaded.');
        await fh.write(buf, 0, buf.length, this.written);
        this.written += buf.length;
        this.report(false);
        this.wake();
      };
      if (first && first.length) await put(first);
      while (!this.aborted) {
        const { done, value } = await this.reader.read();
        if (done) break;
        await put(Buffer.from(value));
      }
      if (!this.aborted) {
        if (this.total != null && this.written < this.total) throw new Error('The download ended early.');
        if (this.total == null) this.total = this.written;
        this.done = true;
      }
    } catch (err) {
      if (!this.aborted) this.failed = (err && err.message) || 'The download failed.';
    } finally {
      if (fh) await fh.close().catch(() => {});
      this.report(true);
      this.wake();
    }
  }

  // Resolves once `bytes` are on disk (or the download is over); false when it broke off, or `ms` ran out first.
  async ready(bytes, ms) {
    const deadline = ms ? Date.now() + ms : Infinity;
    while (this.written < bytes && !this.over) {
      if (deadline === Infinity) { await this.wait(); continue; }
      const left = deadline - Date.now();
      if (left <= 0) break;
      let timer;
      await Promise.race([this.wait(), new Promise(resolve => { timer = setTimeout(resolve, left); })]);
      clearTimeout(timer);
    }
    return !this.failed && !this.aborted && (this.written >= bytes || this.done);
  }

  // Stops the download (the page stopped listening). The file is only closed, never deleted, here.
  abort() {
    this.aborted = true;
    try { if (this.controller) this.controller.abort(); } catch { /* already over */ }
    try { if (this.reader) this.reader.cancel().catch(() => {}); } catch { /* already over */ }
    this.wake();
  }

  // The answer to one request of the player (ranges are answered so it can seek).
  async serve(req, res) {
    let closed = false;
    const gone = new Promise(resolve => res.once('close', () => { closed = true; resolve(); }));
    res.on('error', () => {});
    let fh = null;
    try {
      while (this.total == null && !this.over && !closed) await Promise.race([this.wait(), gone]); // (a length that is not known: after the end)
      if (closed) return;
      if (this.failed || this.aborted || this.total == null) { res.writeHead(this.aborted ? 410 : 502); res.end(); return; }
      const size = this.total;
      let start = 0, end = size - 1, status = 200;
      const m = /^bytes=(\d*)-(\d*)$/.exec((req.headers && req.headers.range) || '');
      if (m && (m[1] !== '' || m[2] !== '')) {
        if (m[1] === '') start = Math.max(0, size - Number(m[2]));
        else { start = Number(m[1]); if (m[2] !== '') end = Math.min(end, Number(m[2])); }
        if (!(start <= end) || start >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return; }
        status = 206;
      }
      const head = { 'Content-Type': this.contentType, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Cache-Control': 'no-store' };
      if (status === 206) head['Content-Range'] = `bytes ${start}-${end}/${size}`;

      if (this.fetchRange && !this.done && start > this.written + FAR_AHEAD) { // far ahead of the download: just that part, from the origin
        const part = await this.fetchRange(start, end).catch(() => null);
        if (closed) { if (part && part.body) part.body.cancel().catch(() => {}); return; }
        if (part && part.body) {
          res.writeHead(status, head);
          const reader = part.body.getReader();
          try {
            while (!closed) {
              const { done, value } = await reader.read();
              if (done) break;
              if (!res.write(Buffer.from(value))) await Promise.race([new Promise(resolve => res.once('drain', resolve)), gone]);
            }
          } finally { reader.cancel().catch(() => {}); }
          if (closed) return;
          res.end();
          return;
        }
      }

      res.writeHead(status, head);
      fh = await fs.promises.open(this.file, 'r');
      const buf = Buffer.allocUnsafe(CHUNK);
      let pos = start;
      while (pos <= end && !closed) {
        if (pos >= this.written) { // the download has not got here yet
          if (this.over) break;
          await Promise.race([this.wait(), gone]);
          continue;
        }
        const want = Math.min(CHUNK, end - pos + 1, this.written - pos);
        const { bytesRead } = await fh.read(buf, 0, want, pos);
        if (!bytesRead) break;
        pos += bytesRead;
        if (!res.write(Buffer.from(buf.subarray(0, bytesRead)))) await Promise.race([new Promise(resolve => res.once('drain', resolve)), gone]);
      }
      if (closed) return;
      if (pos > end) res.end(); else res.destroy(); // (a download that broke off: the player gets an error, not a silent stop)
    } catch {
      if (!closed) { if (res.headersSent) res.destroy(); else { try { res.writeHead(500); res.end(); } catch { /* gone */ } } }
    } finally {
      if (fh) await fh.close().catch(() => {});
    }
  }
}

module.exports = { PreviewStream, FAR_AHEAD };
