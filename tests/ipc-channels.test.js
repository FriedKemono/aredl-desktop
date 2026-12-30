// Every channel the window can call needs a handler in the main process: a removed block of code passes a syntax check.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('each channel in preload.js has a handler in main.js', () => {
  const sources = fs.readdirSync(path.join(__dirname, '..')).filter(f => f.endsWith('.js') && !f.includes('preload')).map(read).join('\n');
  const handled = new Set([...sources.matchAll(/ipcMain\.(?:handle|on)\(\s*'([^']+)'/g)].map(m => m[1]));
  const called = [...read('preload.js').matchAll(/ipcRenderer\.(?:invoke|send)\(\s*'([^']+)'/g)].map(m => m[1]);
  assert.deepEqual([...new Set(called)].filter(c => !handled.has(c)), []);
});
