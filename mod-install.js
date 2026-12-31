// Installs the Quick Launch Geode mod from its GitHub releases. It only ever touches one file in Geode's mods folder
// (plus its .tmp while writing), and replaces it only with a download whose size and SHA-256 match the release.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO = 'FriedKemono/quicklaunch';
const FILE = 'local.quicklaunch.geode';
const MAX = 30 * 1024 * 1024;
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function parseRelease(r) {
  const a = (r.assets || []).find(x => /\.geode$/i.test(x.name));
  const m = a && /^sha256:([0-9a-f]{64})$/i.exec(a.digest || '');
  if (!m || !(a.size > 0 && a.size <= MAX) || !String(a.browser_download_url).startsWith(`https://github.com/${REPO}/releases/download/`)) return null;
  return { version: String(r.tag_name).replace(/^v/, ''), url: a.browser_download_url, size: a.size, sha: m[1].toLowerCase() };
}
const modsDir = (program, platform = process.platform) => path.join(platform === 'darwin' ? path.join(program, 'Contents') : path.dirname(program), 'geode', 'mods');

// { exists, sha }; throws when something other than a normal file has the name
function inspect(dir) {
  const file = path.join(dir, FILE);
  let st; try { st = fs.lstatSync(file); } catch (e) { if (e.code === 'ENOENT') return { exists: false }; throw e; }
  if (!st.isFile()) throw new Error(`${FILE} in the mods folder is not a normal file, so it is left alone.`);
  return { exists: true, sha: sha(fs.readFileSync(file)) };
}
function backup(dir, backupDir) {
  if (!inspect(dir).exists) return;
  fs.mkdirSync(backupDir, { recursive: true });
  fs.copyFileSync(path.join(dir, FILE), path.join(backupDir, FILE));
}
function write(dir, data, rel, backupDir) {
  if (data.length !== rel.size || sha(data) !== rel.sha || data.subarray(0, 2).toString() !== 'PK') throw new Error('The download did not match the release. Nothing was changed.');
  backup(dir, backupDir);
  const file = path.join(dir, FILE), tmp = `${file}.tmp`;
  try {
    fs.rmSync(tmp, { force: true });
    fs.writeFileSync(tmp, data, { flag: 'wx', flush: true });
    if (sha(fs.readFileSync(tmp)) !== rel.sha) throw new Error('The file could not be written correctly. Nothing was changed.');
    fs.renameSync(tmp, file);
  } finally { fs.rmSync(tmp, { force: true }); }
}
function remove(dir, backupDir) { backup(dir, backupDir); fs.rmSync(path.join(dir, FILE), { force: true }); }

const launchArg = (kind, id) => (['level', 'profile'].includes(kind) && /^[1-9]\d{0,9}$/.test(String(id)) ? `--geode:local.quicklaunch.${kind}=${id}` : null);
// the account ID with exactly this name in a getGJUsers20 reply, else null
function parseAccountId(reply, name) {
  for (const user of String(reply).split('#')[0].split('|')) {
    const p = user.split(':'), m = {};
    for (let i = 0; i + 1 < p.length; i += 2) m[p[i]] = p[i + 1];
    if (String(m[1]).toLowerCase() === String(name).toLowerCase() && /^\d+$/.test(m[16])) return m[16];
  }
  return null;
}

// Hands a running game something to open. Resolves true when the mod takes the file, false when nothing did.
async function sendRequest(dir, kind, id, waitMs = 5000) {
  const file = path.join(dir, 'local.quicklaunch.request'), tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${kind} ${id}\n`);
  fs.renameSync(tmp, file);
  for (let waited = 0; waited < waitMs; waited += 100) {
    await new Promise(r => setTimeout(r, 100));
    if (!fs.existsSync(file)) return true;
  }
  fs.rmSync(file, { force: true });
  return false;
}

module.exports = { sendRequest, launchArg, parseAccountId, REPO, FILE, parseRelease, modsDir, inspect, write, remove };
