const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const mod = require('../mod-install');

test('a wrong download changes nothing; a good one replaces the file and keeps a backup', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mod-')), bk = path.join(dir, 'bk'), file = path.join(dir, mod.FILE);
  const data = Buffer.from('PKnew'), rel = { size: 5, sha: crypto.createHash('sha256').update(data).digest('hex') };
  fs.writeFileSync(file, 'PKold');
  assert.throws(() => mod.write(dir, Buffer.from('PKbad'), rel, bk));
  assert.strictEqual(String(fs.readFileSync(file)), 'PKold');
  mod.write(dir, data, rel, bk);
  assert.strictEqual(String(fs.readFileSync(file)), 'PKnew');
  assert.strictEqual(String(fs.readFileSync(path.join(bk, mod.FILE))), 'PKold');
  mod.remove(dir, bk);
  assert.strictEqual(fs.existsSync(file), false);
});

test('only a checksummed release file from the mod repo is accepted', () => {
  const asset = { name: mod.FILE, size: 5, digest: `sha256:${'a'.repeat(64)}`, browser_download_url: `https://github.com/${mod.REPO}/releases/download/v1.0.0/${mod.FILE}` };
  assert.strictEqual(mod.parseRelease({ tag_name: 'v1.0.0', assets: [asset] }).version, '1.0.0');
  assert.strictEqual(mod.parseRelease({ assets: [{ ...asset, digest: null }] }), null);
  assert.strictEqual(mod.parseRelease({ assets: [{ ...asset, browser_download_url: 'https://example.com/x.geode' }] }), null);
});

test('launch arguments and the account lookup accept only exact, valid values', () => {
  assert.strictEqual(mod.launchArg('level', 128), '--geode:local.quicklaunch.level=128');
  assert.strictEqual(mod.launchArg('level', '1 --x'), null);
  assert.strictEqual(mod.launchArg('other', 1), null);
  assert.strictEqual(mod.parseAccountId('1:Robtop2:16:5|1:RobTop:16:71#2:0:10', 'robtop'), '71');
  assert.strictEqual(mod.parseAccountId('-1', 'x'), null);
});

test('a request is taken by the game, or removed when nothing takes it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'req-')), file = path.join(dir, 'local.quicklaunch.request');
  assert.strictEqual(await mod.sendRequest(dir, 'level', '128', 200), false);
  assert.deepStrictEqual(fs.readdirSync(dir), []);
  setTimeout(() => fs.rmSync(file), 150);
  assert.strictEqual(await mod.sendRequest(dir, 'level', '128', 2000), true);
});
