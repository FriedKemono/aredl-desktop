const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, safeStorage, nativeImage, clipboard, shell, dialog, screen, session, globalShortcut, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');

// ---------------------------------------------------------------------------
// Single instance lock - without this, every launch (double-clicking the
// exe again, `npm start` while one is already running, etc.) spawns a brand
// new process with its own local server, tray icon and notification poller.
// Since the window hides to tray instead of quitting on close (so polling
// keeps working), those extra processes never went away on their own and
// just piled up. Now a second launch just focuses the existing window.
// ---------------------------------------------------------------------------
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

// Gives Windows a stable identity for this app, so pinning it to the taskbar,
// its right-click jump list and grouping all use the app's own name and icon
// instead of falling back to "Electron". (Deliberately not app.setName() -
// that would change the userData folder and lose the saved API key.)
const APP_ID = 'net.aredl.desktop.unofficial';
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

// Real on-disk path of a bundled file. Windows can't read icons out of app.asar, so anything the
// taskbar needs lives in app.asar.unpacked (see "asarUnpack" in package.json).
function unpackedPath(...parts) {
  const p = path.join(__dirname, ...parts);
  return app.isPackaged ? p.replace(/app\.asar(?!\.)/, 'app.asar.unpacked') : p;
}

// Tells the Windows taskbar who this window is: the icon, the name shown at the top of its right-click
// menu, and the command that pinning it should run. Without this, a window started from electron.exe
// (npm start) - or one whose exe lost its icon/name - shows up as "Electron" with the Electron icon, and
// pinning it pins electron.exe instead of this app. After this, the app describes itself.
function applyTaskbarIdentity(win) {
  if (process.platform !== 'win32') return;
  try {
    const portableExe = process.env.PORTABLE_EXECUTABLE_FILE; // set by the portable build: the file you double-clicked
    const relaunchCommand = portableExe
      ? `"${portableExe}"`
      : (app.isPackaged ? `"${process.execPath}"` : `"${process.execPath}" "${app.getAppPath()}"`);
    win.setAppDetails({
      appId: APP_ID,
      appIconPath: unpackedPath('assets', 'icon.ico'),
      appIconIndex: 0,
      relaunchCommand,
      relaunchDisplayName: 'AREDL Desktop',
    });
  } catch (err) {
    console.warn('Could not set the taskbar identity:', err && err.message);
  }
}

// ---------------------------------------------------------------------------
// API configuration
//
// levels, notifications, profile: confirmed working (levels + profile via
// live testing, notifications via a 401-without-auth check).
// changelog: confirmed working shape, reverse-engineered from a working
// Google Apps Script the user already had (paginated, ?page=N, {data: [...]}).
// There is no confirmed "who am I" endpoint - /users/@me does not appear to
// exist. See getMyProfile() below for how "My profile" is handled instead.
// ---------------------------------------------------------------------------
const API_BASE = 'https://api.aredl.net/v2/api';

// Classic levels live under /aredl/..., platformer ones under /arepl/... - the same endpoints otherwise.
const apiPrefix = (mode) => (mode === 'platformer' ? 'arepl' : 'aredl');
const Pure = require('./renderer/pure.js'); // small pure functions shared with the page and the tests
// Every answer an api: channel sends to a page has its tags as names (AREDL sends ids). What is saved on disk keeps the ids.
{
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) => handle(channel, typeof channel === 'string' && channel.startsWith('api:') ? async (...args) => { const out = Pure.normalizeTags(await fn(...args)); tagInfoChanged(); return out; } : fn);
}
const ENDPOINTS = {
  levels: (mode) => `${API_BASE}/${apiPrefix(mode)}/levels/?exclude_pending=false&exclude_removed=false`,
  levelDetail: (levelId, mode) => `${API_BASE}/${apiPrefix(mode)}/levels/${levelId}`, // confirmed by user
  levelCreators: (levelId, mode) => `${API_BASE}/${apiPrefix(mode)}/levels/${levelId}/creators`, // confirmed by user
  levelHistory: (levelId, mode) => `${API_BASE}/${apiPrefix(mode)}/levels/${levelId}/history`, // confirmed by user
  levelRecords: (levelId, page, mode) => `${API_BASE}/${apiPrefix(mode)}/levels/${levelId}/records?page=${page}&per_page=100`, // confirmed endpoint; 100 per page means fewer requests (the page shows 50 at a time either way)
  submissions: (mode) => `${API_BASE}/${apiPrefix(mode)}/submissions/@me`, // confirmed by user
  createSubmission: (mode) => `${API_BASE}/${apiPrefix(mode)}/submissions`, // POST, signed in (the form of the Submissions tab)
  submissionsQueue: (mode) => `${API_BASE}/${apiPrefix(mode)}/submissions/queue`, // how many submissions are waiting
  submissionQueue: (id, mode) => `${API_BASE}/${apiPrefix(mode)}/submissions/${id}/queue`, // confirmed by user
  notifications: `${API_BASE}/users/@me/notifications`, // one feed for the account, not per list
  profile: (id, mode) => `${API_BASE}/${apiPrefix(mode)}/profile/user/${id}`, // a player's profile: /{list}/profile/user/{id}
  changelog: (page, mode) => `${API_BASE}/${apiPrefix(mode)}/changelog?page=${page}`,
  packTiers: (mode) => `${API_BASE}/${apiPrefix(mode)}/pack-tiers`,
  levelPacks: (levelId, mode) => `${API_BASE}/${apiPrefix(mode)}/levels/${levelId}/packs`,
  customCopies: (levelId, mode) => `${API_BASE}/${apiPrefix(mode)}/levels/${levelId}/custom-copies`, // one level's custom copies (confirmed)
  leaderboard: (page, mode, per = 50, order = null, country = null) => `${API_BASE}/${apiPrefix(mode)}/leaderboard?page=${page}&per_page=${per}${order ? `&order=${order}` : ''}${country ? `&country_filter=${country}` : ''}`, // order: RawPoints | ExtremeCount | Hardest (TotalPoints is what the server uses when none is given); country: an ISO 3166-1 numeric code
  countries: (page, mode) => `${API_BASE}/${apiPrefix(mode)}/leaderboard/countries?page=${page}&per_page=50`,
  country: (id, mode) => `${API_BASE}/${apiPrefix(mode)}/profile/country/${encodeURIComponent(id)}`, // a country's profile: /{list}/profile/country/{id}
};

const NOTIFICATION_POLL_MS = 2 * 60 * 1000; // check every 2 minutes

const userDataDir = () => app.getPath('userData');
const credsPath = () => path.join(userDataDir(), 'credentials.bin');
const seenPath = () => path.join(userDataDir(), 'seen-notifications.json');
const meIdPath = () => path.join(userDataDir(), 'me-id.json');
const favouritesPath = () => path.join(userDataDir(), 'favourites.json');
const settingsPath = () => path.join(userDataDir(), 'settings.json');
const clearedNotifsPath = () => path.join(userDataDir(), 'cleared-notifications.json');

let mainWindow = null;
// a message to the app window; nothing happens (and nothing throws) when it is gone, e.g. a timer that fires while the app is closing
const sendToMain = (channel, data) => { try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, data); } catch { /* the window is closing */ } };
let tray = null;
let pollTimer = null;
let cachedApiKey = null; // decrypted, kept only in memory while running

// App preferences (theme, nav placement, ...) live in the app's data folder.
// localStorage can't be used for this: the renderer's origin includes a
// random port, so it would reset on every launch.
// (read from the disk once and kept: it is asked for many times a second while a video moves, and every write below goes through here or clears the copy)
let settingsCache = null;
function writeSafely(file, text) {
  const tmp = `${file}.saving`;
  fs.writeFileSync(tmp, text);
  try { fs.renameSync(tmp, file); } catch { fs.writeFileSync(file, text); fs.rmSync(tmp, { force: true }); } // (the swap can be refused, by antivirus for one)
}

function loadSettings() {
  if (!settingsCache) {
    try {
      const data = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
      settingsCache = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch {
      settingsCache = {};
    }
  }
  return { ...settingsCache };
}
function saveSettings(patch) {
  const merged = { ...loadSettings(), ...patch };
  writeSafely(settingsPath(), JSON.stringify(merged));
  settingsCache = merged;
  return { ...merged };
}

// ---------------------------------------------------------------------------
// Secret storage (OS keychain-backed via Electron's safeStorage)
// ---------------------------------------------------------------------------
function saveApiKey(key) {
  if (!safeStorage.isEncryptionAvailable()) {
    fs.writeFileSync(credsPath(), key, 'utf8');
    return;
  }
  const encrypted = safeStorage.encryptString(key);
  fs.writeFileSync(credsPath(), encrypted);
}

function loadApiKey() {
  if (cachedApiKey) return cachedApiKey;
  if (!fs.existsSync(credsPath())) return null;
  const raw = fs.readFileSync(credsPath());
  try {
    cachedApiKey = safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(raw)
      : raw.toString('utf8');
  } catch {
    cachedApiKey = null;
  }
  return cachedApiKey;
}

function clearApiKey() {
  cachedApiKey = null;
  if (fs.existsSync(credsPath())) fs.unlinkSync(credsPath());
  if (fs.existsSync(meIdPath())) fs.unlinkSync(meIdPath());
}

// ---------------------------------------------------------------------------
// "Who am I" - there's no confirmed identity endpoint, so we remember
// whatever ID has worked before (either the "@me" guess, or one the user
// pasted in manually via Settings) and reuse it.
// ---------------------------------------------------------------------------
function loadMyId() {
  try {
    return JSON.parse(fs.readFileSync(meIdPath(), 'utf8')).id || null;
  } catch {
    return null;
  }
}

function saveMyId(id) {
  fs.writeFileSync(meIdPath(), JSON.stringify({ id }));
}

// Many APIs like this issue JWT-style bearer tokens with the user's own id
// in the payload. We don't verify the signature (we don't have the secret,
// and don't need to - we're just reading a claim from our own token), so
// this is best-effort and wrapped in try/catch throughout.
function tryDecodeJwtId(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const json = Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const payload = JSON.parse(json);
    return payload.sub || payload.user_id || payload.uid || payload.id || null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Request log - so the user can see every API call this app makes, with
// timestamps, from Settings.
// ---------------------------------------------------------------------------
const requestLog = [];
const REQUEST_LOG_MAX = 500;

function logRequest(entry) {
  if (!entry.kind) entry.kind = 'api'; // 'api' = api.aredl.net, 'misc' = everything else (song lookups...)
  requestLog.push(entry);
  if (requestLog.length > REQUEST_LOG_MAX) requestLog.shift();
  sendToMain('requestLog:new', entry);
}

// What a response says about its own rate limit (when the server sends it): the limit, what is left, and how long to wait after a 429.
function rateInfo(res) {
  const h = res && res.headers;
  if (!h || typeof h.get !== 'function') return {};
  const n = (k) => { const v = h.get(k); return v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined; };
  return { rlLimit: n('x-ratelimit-limit'), rlRemaining: n('x-ratelimit-remaining'), retryAfter: n('retry-after') };
}

// Turns an error response into just the human-readable reason (e.g. "You are
// being rate limited") instead of dumping the status, URL and raw JSON.
function reasonFromErrorBody(text, status) {
  try {
    const j = JSON.parse(text);
    const reason = j.detail || j.message || j.error_description || (typeof j.error === 'string' ? j.error : null) || j.title;
    if (reason) return String(reason);
  } catch { /* not JSON - fall through */ }
  const plain = String(text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (plain && plain.length <= 160) return plain;
  return status ? `HTTP ${status}` : 'Request failed';
}

// ---------------------------------------------------------------------------
// API helper - attaches the API key whenever one is stored (this is also
// how the demon list gets per-user completion data: the same /levels/
// endpoint returns extra fields when called with auth).
// ---------------------------------------------------------------------------
const inFlight = new Map();
async function apiFetch(url, options = {}) {
  if ((options.method || 'GET') !== 'GET') return apiRequest(url, options);
  const id = `${options.requireAuth ? 1 : 0}|${loadApiKey() || ''}|${url}`;
  let pending = inFlight.get(id);
  if (!pending) { pending = apiRequest(url, options).finally(() => inFlight.delete(id)); inFlight.set(id, pending); }
  return JSON.parse(await pending);
}
async function apiRequest(url, { requireAuth = false, method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' };
  const key = loadApiKey();
  if (requireAuth && !key) throw new Error('Not signed in');
  if (key) headers.Authorization = `Bearer ${key}`;
  const init = { headers, signal: AbortSignal.timeout(45000) }; // (a stalled connection ends with an error instead of waiting for ever)
  if (method !== 'GET') {
    init.method = method;
    if (body !== undefined) { headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
  }
  const logMethod = method !== 'GET' ? { method } : {}; // only a request that changes something says its method in the log

  const startedAt = Date.now();
  let res, err;
  try {
    res = await fetch(url, init);
  } catch (networkErr) {
    err = networkErr;
  }

  if (err || !res.ok) {
    const text = res ? await res.text().catch(() => '') : '';
    const status = res ? res.status : null;
    logRequest({ url, status, ok: false, timestamp: startedAt, error: err ? err.message : text.slice(0, 200), ...logMethod, ...rateInfo(res) });
    if (err) throw err;
    const e = new Error(reasonFromErrorBody(text, status));
    e.status = status;
    throw e;
  }

  logRequest({ url, status: res.status, ok: true, timestamp: startedAt, ...logMethod, ...rateInfo(res) });
  if (method === 'GET') return res.text();
  const text = await res.text().catch(() => ''); // a request that changes something may answer with nothing
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}

// ---------------------------------------------------------------------------
// Notification polling -> native OS notifications
// ---------------------------------------------------------------------------
function loadSeenIds() {
  try {
    return new Set(JSON.parse(fs.readFileSync(seenPath(), 'utf8')));
  } catch {
    return new Set();
  }
}

function saveSeenIds(set) {
  fs.writeFileSync(seenPath(), JSON.stringify([...set].slice(-500)));
}

function idFor(item, index) {
  return String(item.id ?? item.notification_id ?? item.uuid ?? `${item.created_at || item.date || ''}-${index}`);
}

function textFor(item) {
  return item.message || item.title || item.body || item.text || 'New AREDL notification';
}

async function pollNotifications() {
  if (!loadApiKey()) return;
  try {
    const data = await apiFetch(ENDPOINTS.notifications, { requireAuth: true });
    const list = Array.isArray(data) ? data : (data.data || data.notifications || data.items || data.results || []);
    if (!Array.isArray(list) || !list.length) return;

    const seen = loadSeenIds();
    const fresh = list.filter((item, i) => !seen.has(idFor(item, i)));
    const isFirstRun = seen.size === 0;

    for (const [i, item] of list.entries()) seen.add(idFor(item, i));
    saveSeenIds(seen);

    if (isFirstRun) return; // don't blast old notifications as toasts on first sign-in

    for (const item of fresh) {
      const n = new Notification({
        title: 'AREDL',
        body: textFor(item),
        icon: path.join(__dirname, 'assets', 'icon.png'),
      });
      n.on('click', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.show();
          sendToMain('navigate', 'notifications');
        }
      });
      n.show();
    }

    if (fresh.length) sendToMain('notifications:new', fresh);
    for (const item of fresh.slice(0, 10)) hookEvent({ kind: 'account', change: String(textFor(item)) });
  } catch (err) {
    console.error('Notification poll failed:', err.message);
  }
}

function startPolling() {
  stopPolling();
  pollNotifications();
  pollTimer = setInterval(pollNotifications, NOTIFICATION_POLL_MS);
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

// ---------------------------------------------------------------------------
// Local static server - the renderer used to load via file://, but YouTube's
// embed permission check rejects the file:// origin outright for a lot of
// videos (this is the "Error 153" the user hit - it's an origin problem, not
// really "YouTube being broken"). A real http://127.0.0.1 origin fixes that
// for anything that doesn't specifically domain-restrict its embeds.
// ---------------------------------------------------------------------------
const MIME_TYPES = {
  '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
  '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.json': 'application/json',
};
let localServerPort = null;

// ---- a custom backdrop (an image, GIF or video the person chose) ----
const BG_TYPES = {
  '.png': ['image', 'image/png'], '.jpg': ['image', 'image/jpeg'], '.jpeg': ['image', 'image/jpeg'], '.webp': ['image', 'image/webp'], '.gif': ['image', 'image/gif'], '.avif': ['image', 'image/avif'], '.bmp': ['image', 'image/bmp'],
  '.mp4': ['video', 'video/mp4'], '.m4v': ['video', 'video/mp4'], '.webm': ['video', 'video/webm'], '.mov': ['video', 'video/quicktime'], '.ogv': ['video', 'video/ogg'],
};
const BG_MAX_BYTES = 500 * 1024 * 1024;
const customBgFile = () => { const ext = String(loadSettings().bgCustomExt || ''); return BG_TYPES[ext] ? path.join(app.getPath('userData'), `custom-bg${ext}`) : null; };
function serveCustomBg(req, res) {
  const file = customBgFile();
  let size = 0; try { size = file ? fs.statSync(file).size : 0; } catch { size = 0; }
  if (!size) { res.writeHead(404); res.end(); return; }
  const type = BG_TYPES[path.extname(file)][1];
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let start = 0, end = size - 1, code = 200;
  if (m && (m[1] || m[2])) { // a video asks for the part it needs
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); } else { start = Math.max(0, size - Number(m[2])); }
    if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return; }
    code = 206;
  }
  const head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Cache-Control': 'no-cache' };
  if (code === 206) head['Content-Range'] = `bytes ${start}-${end}/${size}`;
  res.writeHead(code, head);
  fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
}
const customBgInfo = () => { const s = loadSettings(), ok = !!customBgFile() && fs.existsSync(customBgFile()); return { on: ok && s.bgCustomOn === true, has: ok, type: ok ? (BG_TYPES[s.bgCustomExt] || [])[0] || null : null, name: ok ? String(s.bgCustomName || '') : '', ver: Number(s.bgCustomVer) || 0 }; };
ipcMain.handle('bg:info', async () => customBgInfo());
ipcMain.handle('bg:pickCustom', async () => {
  const r = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose a backdrop', properties: ['openFile'],
    filters: [{ name: 'Images, GIFs and videos', extensions: Object.keys(BG_TYPES).map(e => e.slice(1)) }],
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  const src = r.filePaths[0], ext = path.extname(src).toLowerCase();
  if (!BG_TYPES[ext]) return { ok: false, error: 'That kind of file can’t be used as a backdrop.' };
  let size = 0; try { size = fs.statSync(src).size; } catch { return { ok: false, error: 'That file couldn’t be read.' }; }
  if (size > BG_MAX_BYTES) return { ok: false, error: 'That file is larger than 500 MB.' };
  try {
    for (const e of Object.keys(BG_TYPES)) fs.rmSync(path.join(app.getPath('userData'), `custom-bg${e}`), { force: true });
    fs.copyFileSync(src, path.join(app.getPath('userData'), `custom-bg${ext}`));
  } catch (err) { return { ok: false, error: `That file couldn’t be copied (${err.message}).` }; }
  saveSettings({ bgCustomOn: true, bgCustomExt: ext, bgCustomName: path.basename(src).slice(0, 120), bgCustomVer: Date.now() });
  return { ok: true, ...customBgInfo() };
});
ipcMain.handle('bg:setCustomOn', async (_e, on) => { saveSettings({ bgCustomOn: !!on && !!customBgFile() }); return customBgInfo(); });
ipcMain.handle('bg:clearCustom', async () => {
  for (const e of Object.keys(BG_TYPES)) { try { fs.rmSync(path.join(app.getPath('userData'), `custom-bg${e}`), { force: true }); } catch { /* already gone */ } }
  saveSettings({ bgCustomOn: false, bgCustomExt: '', bgCustomName: '' });
  return customBgInfo();
});

function startLocalServer() {
  return new Promise((resolve) => {
    const rendererDir = path.join(__dirname, 'renderer');
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(req.url.split('?')[0]);
      if (urlPath === '/_bg/current') { serveCustomBg(req, res); return; }
      if (urlPath.startsWith('/_preview/')) { servePreview(req, res, urlPath.slice('/_preview/'.length)); return; }
      let filePath = path.join(rendererDir, urlPath === '/' ? 'index.html' : urlPath);
      if (!filePath.startsWith(rendererDir)) { res.writeHead(403); res.end(); return; }
      fs.readFile(filePath, (err, data) => {
        if (err) { res.writeHead(404); res.end('Not found'); return; }
        res.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream', 'Referrer-Policy': 'strict-origin-when-cross-origin' }); // (what YouTube's player asks pages to use)
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => {
      localServerPort = server.address().port;
      resolve();
    });
  });
}


// Links can now come from API data (e.g. a record's video_url), so only ever
// hand http(s) URLs to the OS - never file:, custom protocols, etc.
function openExternalSafe(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'http:' || u.protocol === 'https:') shell.openExternal(u.toString());
  } catch { /* malformed url - ignore */ }
}

// The renderer keeps its own back/forward history (see navBack/navForward in app.js);
// this just tells it when a mouse side button was pressed.
function sendNavCommand(dir) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('nav:cmd', dir);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1060,
    height: 740,
    minWidth: 720,
    minHeight: 480,
    backgroundColor: '#0a0a0c',
    icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    // Windows: hide the stock title bar and let the page draw its own, while
    // keeping the real window buttons (so snap layouts, double-click-to-maximise,
    // dragging and resizing all behave exactly as normal). Other platforms keep
    // their normal frame (Mac: see below).
    ...(process.platform === 'win32' ? {
      titleBarStyle: 'hidden',
      titleBarOverlay: { ...(loadSettings().overlay || { color: '#00000000', symbolColor: '#a1a1aa' }), height: 36 },
    } : {}),
    // Mac: the same idea - the page draws the title bar, and the Mac's red / yellow / green window buttons stay,
    // lined up in the middle of its 36px height.
    ...(process.platform === 'darwin' ? {
      titleBarStyle: 'hidden',
      trafficLightPosition: { x: 14, y: 12 },
    } : {}),
    webPreferences: { v8CacheOptions: 'bypassHeatCheck',
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  applyTaskbarIdentity(mainWindow);
  mainWindow.loadURL(`http://127.0.0.1:${localServerPort}/index.html`);

  // Mouse back/forward side buttons. On Windows they arrive as `app-command` events
  // on the window (the renderer also sees the raw button presses; it ignores a repeat).
  mainWindow.on('app-command', (_e, cmd) => {
    if (cmd === 'browser-backward') sendNavCommand('back');
    else if (cmd === 'browser-forward') sendNavCommand('forward');
  });

  // Never render external content inside the app - any link (target="_blank",
  // window.open, or a stray navigation) goes to the system default browser.
  // F11 toggles fullscreen (there is no menu bar, so no built-in shortcut).
  mainWindow.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      e.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
  });
  // If the page's process dies it is loaded again (not more than three times a minute). The window is drawn again when it comes back.
  const crashes = [];
  mainWindow.webContents.on('render-process-gone', (_e, d) => {
    logEvent('render-process-gone', `${d.reason} ${d.exitCode}`);
    const now = Date.now(); crashes.push(now);
    while (crashes.length && now - crashes[0] > 60000) crashes.shift();
    if (d.reason !== 'clean-exit' && crashes.length <= 3 && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reload();
  });
  mainWindow.on('unresponsive', () => logEvent('unresponsive'));
  mainWindow.on('responsive', () => logEvent('responsive'));
  mainWindow.on('restore', repaintMain);
  mainWindow.on('show', repaintMain);
  mainWindow.on('focus', repaintMain);
  // the idle screen takes the whole screen (title bar and window buttons included) and gives it back as it was found
  let idleFsWas = null;
  ipcMain.handle('window:idleFullscreen', async (_e, on) => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    if (on && (!mainWindow.isVisible() || mainWindow.isMinimized() || !mainWindow.isFocused())) return false; // never take the screen while another app is in use (on a Mac it would also move the window to its own space)
    if (on) { if (idleFsWas === null) { idleFsWas = mainWindow.isFullScreen(); if (!idleFsWas) mainWindow.setFullScreen(true); } }
    else if (idleFsWas !== null) { const was = idleFsWas; idleFsWas = null; if (!was && mainWindow.isFullScreen()) mainWindow.setFullScreen(false); }
    return true;
  });
  const sendFullscreen = (on) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('window:fullscreen', on);
  };
  mainWindow.on('enter-full-screen', () => sendFullscreen(true));
  mainWindow.on('leave-full-screen', () => sendFullscreen(false));

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`http://127.0.0.1:${localServerPort}`)) {
      e.preventDefault();
      openExternalSafe(url);
    }
  });

  mainWindow.on('close', (e) => {
    if (!app.isQuiting) {
      e.preventDefault();
      // closing the app's window (the X) also closes the videos: every player window goes, and the page is told so nothing keeps playing in it either
      pDestroyAll();
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('win:closed');
      mainWindow.hide();
    }
  });
  // a video that is playing carries on in the floating player while the app is minimised or tucked away, and comes back when the app does
  const tell = (name) => { if (!app.isQuiting && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(name); };
  pwFollowMainWindow(mainWindow);
  mainWindow.on('minimize', () => tell('win:away'));
  mainWindow.on('hide', () => tell('win:away'));
  mainWindow.on('restore', () => tell('win:back'));
  mainWindow.on('show', () => { tell('win:back'); setTimeout(pPrewarm, 2500); });
  mainWindow.on('restore', () => setTimeout(pPrewarm, 2500));
  mainWindow.webContents.once('did-finish-load', () => setTimeout(pPrewarm, 4000)); // once the app is up and quiet
}

// The menu of the tray icon (Windows, Linux) and of the Dock icon (Mac): the window, the command palette, the level picker, and the desktop notification switches.
// What a switch changes is saved here and told to the page (`settings:patched`).
function patchSetting(patch) {
  saveSettings(patch);
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('settings:patched', patch);
  refreshTrayMenu();
}
function runInApp(code) {
  if (showMainWindowHere()) { setTimeout(() => mainJs(code).catch(() => {}), 300); return; }
  createWindow(); // (a Mac keeps running with no window)
  if (mainWindow) mainWindow.webContents.once('did-finish-load', () => setTimeout(() => mainJs(code).catch(() => {}), 1200));
}
function trayMenu() {
  const s = loadSettings();
  const sw = (label, key) => ({ label, type: 'checkbox', checked: s[key] === true, click: (item) => patchSetting({ [key]: item.checked }) });
  return Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [] : [{ label: 'Open AREDL Desktop', click: () => { if (!showMainWindowHere()) createWindow(); } }]),
    { label: 'Command palette', click: () => onGlobalPalette() },
    { label: 'Pick a level for me', click: () => runInApp('window.fx && fx.openPicker && fx.openPicker()') },
    { type: 'separator' },
    { label: 'Desktop notifications', submenu: [sw('Followed levels', 'notifyFollowed'), sw('New levels', 'notifyNewLevels')] },
    ...(process.platform === 'darwin' ? [] : [{ type: 'separator' }, { label: 'Quit', click: () => { app.isQuiting = true; app.quit(); } }]),
  ]);
}
function refreshTrayMenu() {
  try {
    if (tray && !tray.isDestroyed()) tray.setContextMenu(trayMenu());
    if (process.platform === 'darwin' && app.dock) app.dock.setMenu(trayMenu());
  } catch { /* the menu stays as it was */ }
}
function createTray() {
  // Orange "A" on a transparent background (the full app icon is a black square,
  // which disappears into the dark tray flyout). One image per DPI scale so it
  // stays sharp at 100% / 150% / 200% / 300% display scaling.
  const icon = nativeImage.createEmpty();
  for (const [scaleFactor, size] of [[1, 16], [1.5, 24], [2, 32], [3, 48]]) {
    const file = path.join(__dirname, 'assets', `tray-${size}.png`);
    if (fs.existsSync(file)) icon.addRepresentation({ scaleFactor, buffer: fs.readFileSync(file) });
  }
  tray = new Tray(icon);
  tray.setToolTip('AREDL Desktop');
  refreshTrayMenu();
  tray.on('click', () => mainWindow && mainWindow.show());
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------
// Small JSON lists kept in the app's data folder (followed levels and the
// update notifications they produce). Only these names are allowed.
const STORE_NAMES = new Set(['following', 'follow-notifications', 'personal-list', 'custom-lists', 'saved-filters', 'thumb-overrides', 'personal-notes', 'rank-history']);
const storePath = (name) => path.join(userDataDir(), `${name}.json`);
ipcMain.handle('store:get', async (_e, name) => {
  if (!STORE_NAMES.has(name)) return [];
  try {
    const data = JSON.parse(fs.readFileSync(storePath(name), 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
});
ipcMain.handle('store:set', async (_e, name, data) => {
  if (!STORE_NAMES.has(name)) return false;
  writeSafely(storePath(name), JSON.stringify(Array.isArray(data) ? data : []));
  return true;
});

// ---- Song names ----
// Looked up only when the music button on a level is clicked, never in the background. The name comes from the song's
// Newgrounds page; the Geometry Dash server is asked at the same time as a backup (and for the artist if the page
// doesn't give one). Every successful lookup is remembered on disk, so each song is only ever fetched once.
const SONG_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const songCachePath = () => path.join(userDataDir(), 'song-names.json');
let songCache = null;
function loadSongCache() {
  if (songCache) return songCache;
  try {
    const data = JSON.parse(fs.readFileSync(songCachePath(), 'utf8'));
    songCache = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch { songCache = {}; }
  return songCache;
}
// (written a moment after the last change, off the main thread: looking up every song name used to rewrite the whole file, blocking, once per song)
let songCacheTimer = null;
function saveSongCache() {
  if (songCacheTimer) return;
  songCacheTimer = setTimeout(() => {
    songCacheTimer = null;
    if (songCache) fs.promises.writeFile(songCachePath(), JSON.stringify(songCache)).catch(() => { /* the name still shows this session */ });
  }, 1500);
}
app.on('will-quit', () => {
  if (!songCacheTimer) return;
  clearTimeout(songCacheTimer); songCacheTimer = null;
  try { if (songCache) fs.writeFileSync(songCachePath(), JSON.stringify(songCache)); } catch { /* not saved */ }
});
function decodeEntities(str) {
  return String(str)
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}
function metaContent(html, prop) {
  const a = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*?content=["']([^"']*)["']`, 'i').exec(html);
  if (a) return decodeEntities(a[1]);
  const b = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*?(?:property|name)=["']${prop}["']`, 'i').exec(html);
  return b ? decodeEntities(b[1]) : '';
}
// every request that isn't to the AREDL API is written to the log too (as 'misc'), so Settings shows everything the app sends
// `summarize(text)` (optional) turns the reply into one short line that is written to the log with the request, so the log also shows what came back.
async function miscFetch(url, options, what, summarize) {
  const startedAt = Date.now();
  let res;
  try { res = await fetch(url, { signal: AbortSignal.timeout(25000), ...options }); } // (the caller's own signal wins)
  catch (err) { logRequest({ kind: 'misc', what, url, status: null, ok: false, timestamp: startedAt, error: err.message }); throw err; }
  const redirected = !!options && options.redirect === 'manual' && res.status >= 300 && res.status < 400; // a redirect that was asked to be looked at, not followed
  let detail;
  if (typeof summarize === 'function' && res.ok) { try { detail = String(summarize(await res.clone().text()) || '').slice(0, 400) || undefined; } catch { detail = undefined; } }
  logRequest({ kind: 'misc', what, url, status: res.status, ok: res.ok || res.status === 404 || res.status === 304 || redirected, timestamp: startedAt, error: res.ok || res.status === 304 || redirected ? undefined : `HTTP ${res.status}`, detail, ...rateInfo(res) }); // (304 = a conditional request found nothing new)
  return res;
}
async function fetchNewgroundsSong(id) {
  const res = await miscFetch(`https://www.newgrounds.com/audio/listen/${id}`, {
    headers: { 'User-Agent': SONG_UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en-US,en;q=0.8' },
    redirect: 'follow',
    signal: AbortSignal.timeout(9000),
  }, `Looked up song ${id} on Newgrounds`);
  if (res.status === 404) throw new Error('That song is not on Newgrounds (removed?)');
  if (!res.ok) throw new Error(`Newgrounds answered ${res.status}`);
  const html = await res.text();
  let name = '', artist = '';
  // structured data first, when the page has it
  for (const mt of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = (o) => {
        if (!o || typeof o !== 'object') return;
        if (Array.isArray(o)) { o.forEach(walk); return; }
        if (!name && typeof o.name === 'string' && (o.byArtist || o.author || /Music|Audio/i.test(String(o['@type'] || '')))) {
          name = decodeEntities(o.name);
          const who = o.byArtist || o.author;
          artist = decodeEntities(typeof who === 'string' ? who : (who && who.name) || '');
        }
        Object.values(o).forEach(walk);
      };
      walk(JSON.parse(mt[1]));
    } catch { /* not JSON we can use */ }
  }
  if (!name) name = metaContent(html, 'og:title') || metaContent(html, 'twitter:title');
  if (!name) { const t = /<title[^>]*>([^<]*)<\/title>/i.exec(html); if (t) name = decodeEntities(t[1]); }
  name = name.replace(/\s*[-|–]\s*Newgrounds(\.com)?\s*$/i, '').replace(/\s+on Newgrounds\s*$/i, '').trim();
  if (!artist) artist = metaContent(html, 'og:audio:artist') || metaContent(html, 'music:musician_name') || metaContent(html, 'author');
  if (!name) throw new Error('Could not find the song name on its Newgrounds page');
  return { name, artist };
}
// Geometry Dash's own song lookup - the reply is "key~|~value~|~key~|~value...", with 2 = name and 4 = artist.
async function fetchGdSong(id) {
  const res = await miscFetch('https://www.boomlings.com/database/getGJSongInfo.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': '' },
    body: `songID=${id}&secret=Wmfd2893gb7`,
    signal: AbortSignal.timeout(7000),
  }, `Looked up song ${id} on the game server`, (t) => {
    const song = parseGdSong(t);
    return song ? `Received: ${song.name || 'no name'}${song.artist ? ` by ${song.artist}` : ''}` : `Received: no song (reply “${String(t).trim().slice(0, 40)}”)`;
  });
  const text = (await res.text()).trim();
  if (!res.ok || !text.includes('~|~')) throw new Error('The game server has no such song');
  return parseGdSong(text);
}
// the reply is "key~|~value~|~key~|~value...", with 2 = name and 4 = artist
function parseGdSong(text) {
  const t = String(text || '').trim();
  if (!t.includes('~|~')) return null;
  const parts = t.split('~|~'), map = {};
  for (let i = 0; i + 1 < parts.length; i += 2) map[parts[i]] = parts[i + 1];
  return { name: decodeEntities(map['2'] || ''), artist: decodeEntities(map['4'] || '') };
}
// every song name known so far, for showing on level cards without asking for anything
ipcMain.handle('song:getCache', async () => {
  const c = loadSongCache(), out = {};
  for (const [id, v] of Object.entries(c)) if (v && typeof v.name === 'string') out[id] = { name: v.name, artist: v.artist || '' };
  return out;
});
// Looks up many songs one after another, slowly (about one a second) so Newgrounds isn't hammered. Only runs when asked.
const songBulk = { running: false, stop: false, total: 0, done: 0, failed: 0, current: null, startedAt: 0 };
const sendSongProgress = () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('song:bulkProgress', { ...songBulk }); };
// Forget every saved song name (Settings › Song names). Not while the lookup of all names is running: it would save names again at once.
ipcMain.handle('song:forgetAll', (e) => {
  if (!fromApp(e)) return { ok: false };
  if (songBulk.running) return { ok: false, error: 'The lookup of all song names is running. Stop it first.' };
  const count = Object.keys(loadSongCache()).length;
  songCache = {};
  saveSongCache();
  return { ok: true, count };
});
ipcMain.handle('song:bulkStart', async (_e, ids) => {
  if (songBulk.running) return { ok: false, error: 'Already running.' };
  const cache = loadSongCache();
  const todo = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter(n => Number.isInteger(n) && n > 0 && n <= 1e9 && !cache[n]))].slice(0, 5000);
  Object.assign(songBulk, { running: true, stop: false, total: todo.length, done: 0, failed: 0, current: null, startedAt: Date.now() });
  sendSongProgress();
  (async () => {
    for (const id of todo) {
      if (songBulk.stop) break;
      songBulk.current = id;
      let ok = false;
      try { ok = (await lookupSong(id, false)).ok; } catch { ok = false; }
      songBulk.done++; if (!ok) songBulk.failed++;
      sendSongProgress();
      await new Promise(r => setTimeout(r, 1100));
    }
    songBulk.running = false; songBulk.current = null;
    sendSongProgress();
  })();
  return { ok: true, total: todo.length };
});
ipcMain.handle('song:bulkStop', async () => { songBulk.stop = true; sendSongProgress(); return true; });
ipcMain.handle('song:bulkStatus', async () => ({ ...songBulk }));
const songInflight = new Map();
async function lookupSong(id, force = false) {
  const cache = loadSongCache();
  if (cache[id] && !force) return { ok: true, id, ...cache[id] };
  // the game server (boomlings) is asked first; Newgrounds is only asked when it had no answer
  let name = '', artist = '', ngErr = null;
  try { const gd = await fetchGdSong(id); name = gd.name; artist = gd.artist; } catch { /* no answer from the game server */ }
  if (!name) {
    try { const ng = await fetchNewgroundsSong(id); name = ng.name; artist = ng.artist; } catch (err) { ngErr = err; }
  }
  if (!name) {
    if (cache[id]) return { ok: true, id, ...cache[id] }; // asked again and couldn't: the earlier answer still stands
    return { ok: false, id, error: ngErr ? ngErr.message : 'Song not found' };
  }
  cache[id] = { name, artist: artist || '' };
  saveSongCache();
  return { ok: true, id, ...cache[id] };
}
// Spotify: if the Spotify app is installed, search inside it (spotify:search:...); otherwise the search opens on the web.
// Only this fixed kind of link is ever built here - the renderer just sends the words to search for.
ipcMain.handle('song:openSpotify', async (_e, query) => {
  const q = String(query || '').trim().slice(0, 200);
  if (!q) return { ok: false };
  try {
    if (typeof app.getApplicationInfoForProtocol === 'function') {
      const info = await app.getApplicationInfoForProtocol('spotify:');
      if (info && (info.name || info.path)) {
        await shell.openExternal(`spotify:search:${encodeURIComponent(q)}`);
        return { ok: true, inApp: true };
      }
    }
  } catch { /* nothing is registered for spotify: links - use the web */ }
  openExternalSafe(`https://open.spotify.com/search/${encodeURIComponent(q)}`);
  return { ok: true, inApp: false };
});
ipcMain.handle('song:getInfo', async (_e, rawId, opts) => {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0 || id > 1e9) return { ok: false, error: 'Invalid song ID' };
  const force = !!(opts && opts.force);
  const key = `${id}:${force}`;
  if (!songInflight.has(key)) songInflight.set(key, lookupSong(id, force).finally(() => songInflight.delete(key)));
  try { return await songInflight.get(key); } catch (err) { return { ok: false, id, error: err.message || 'Lookup failed' }; }
});

// GD level details (Settings › GD level details): the level's own record from the game server (the same search the game uses for a level ID).
// One request per level, only when the page asks (and the page asks only while the setting is on); the answers are kept in memory for the session.
const gdLevelCache = new Map(), gdLevelInflight = new Map();
async function fetchGdLevel(id) {
  const res = await miscFetch('https://www.boomlings.com/database/getGJLevels21.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': '' },
    body: `str=${id}&type=0&page=0&total=0&gameVersion=22&binaryVersion=47&secret=Wmfd2893gb7`,
    signal: AbortSignal.timeout(8000),
  }, `Looked up level ${id} details on the game server`, (t) => {
    const got = Pure.parseGdLevel(String(t).trim(), id);
    return got ? `Received: ${Pure.describeGdLevel(got)}` : `Received: no level (reply “${String(t).trim().slice(0, 40)}”)`;
  });
  const text = (await res.text()).trim();
  if (!res.ok) throw new Error(`The game server answered ${res.status}`);
  const info = Pure.parseGdLevel(text, id);
  if (!info) throw new Error('The game server has no details for this level');
  return { ok: true, v: 2, id, ...info, raw: text.split('#')[0].split('|')[0].slice(0, 4000) }; // raw: the level’s own record, for the raw response box
}
ipcMain.handle('gd:getLevel', async (e, rawId, opts) => {
  if (!fromApp(e)) return { ok: false, error: 'Not allowed' };
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0 || id > 1e9) return { ok: false, error: 'Invalid level ID' };
  const force = !!(opts && opts.force);
  if (!force && gdLevelCache.has(id)) return gdLevelCache.get(id);
  if (!gdLevelInflight.has(id)) gdLevelInflight.set(id, LEVEL_LOADERS.gd(id, { force }).then((r) => { gdLevelCache.set(id, r); return r; }).finally(() => gdLevelInflight.delete(id)));
  try { return await gdLevelInflight.get(id); } catch (err) { return { ok: false, id, error: err.message || 'Lookup failed' }; }
});
ipcMain.handle('gd:forgetLevels', (e) => { if (!fromApp(e)) return false; gdLevelCache.clear(); return true; }); // Refresh: downloads and likes are asked for again

// ---- Export / import: settings, and the lists you keep (the rules live in settings-transfer.js) ----
// Never included: the account / API key (credentials.bin is never read here).
const transfer = require('./settings-transfer');
const readList = (file) => { try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(d) ? d : []; } catch { return []; } };
// the file each part lives in
const TRANSFER_FILES = {
  settings: settingsPath,
  favourites: favouritesPath,
  lists: () => storePath('custom-lists'),
  filters: () => storePath('saved-filters'),
  demonlist: () => storePath('thumb-overrides'),
  following: () => storePath('following'),
  followNotifications: () => storePath('follow-notifications'),
  personal: () => storePath('personal-list'),
  notes: () => storePath('personal-notes'),
  rankHistory: () => storePath('rank-history'),
  notifications: clearedNotifsPath,
};
const FILES_OF = { // which files each part of an import touches
  settings: ['settings'], favourites: ['favourites'], lists: ['lists'], filters: ['filters'], demonlist: ['demonlist'], following: ['following', 'followNotifications'], personal: ['personal'], notes: ['notes'], rankHistory: ['rankHistory'], notifications: ['notifications'],
};
// a custom backdrop small enough to ride along inside the Google Drive save file (see settings-transfer.js)
function backdropForSync() {
  try {
    const f = customBgFile();
    if (!f || !fs.existsSync(f) || fs.statSync(f).size > transfer.MAX_SYNC_BACKDROP) return undefined;
    return { ext: path.extname(f), name: String(loadSettings().bgCustomName || '').slice(0, 120), data: fs.readFileSync(f).toString('base64') };
  } catch { return undefined; }
}
function applySyncedBackdrop(bg) { // the file from the save file becomes this computer's custom backdrop (left alone when identical)
  const dir = app.getPath('userData'), target = path.join(dir, `custom-bg${bg.ext}`), bytes = Buffer.from(bg.data, 'base64');
  const same = (() => { try { return fs.existsSync(target) && fs.readFileSync(target).equals(bytes); } catch { return false; } })();
  if (same) return { bgCustomExt: bg.ext, bgCustomName: bg.name };
  for (const e of Object.keys(BG_TYPES)) fs.rmSync(path.join(dir, `custom-bg${e}`), { force: true });
  fs.writeFileSync(target, bytes);
  return { bgCustomExt: bg.ext, bgCustomName: bg.name, bgCustomVer: Date.now() };
}
function gatherTransferSources() {
  return {
    settings: { ...loadSettings(), bgCustomFile: backdropForSync() },
    favourites: readList(TRANSFER_FILES.favourites()),
    customLists: readList(TRANSFER_FILES.lists()),
    savedFilters: readList(TRANSFER_FILES.filters()),
    thumbOverrides: readList(TRANSFER_FILES.demonlist()),
    following: readList(TRANSFER_FILES.following()),
    followNotifications: readList(TRANSFER_FILES.followNotifications()),
    personal: readList(TRANSFER_FILES.personal()),
    notes: readList(TRANSFER_FILES.notes()),
    rankHistory: readList(TRANSFER_FILES.rankHistory()),
    clearedNotifications: readList(TRANSFER_FILES.notifications()),
  };
}
const pickSections = (list) => (Array.isArray(list) ? transfer.SECTION_IDS.filter(id => list.includes(id)) : []);
const countLine = (doc) => transfer.SECTIONS
  .filter(s => doc.sections.includes(s.id))
  .map(s => {
    const n = s.id === 'settings' ? Object.keys(doc.settings).length : s.id === 'following' ? (doc.data.following || []).length : (doc.data[s.id] || []).length;
    return { id: s.id, label: s.label, count: n };
  });

// A single custom list as one line of text (AREDL-LIST:...), for sharing; and back again (cleaned like any import)
const LIST_PREFIX = 'AREDL-LIST:';
ipcMain.handle('list:toText', async (_e, list) => {
  const c = transfer.cleanList('lists', [{ ...(list || {}), id: 'x' }]).items[0];
  if (!c) return { ok: false };
  return { ok: true, text: LIST_PREFIX + require('zlib').deflateSync(Buffer.from(JSON.stringify({ name: c.name, items: c.items }))).toString('base64url') };
});
ipcMain.handle('list:fromText', async (_e, input) => {
  const bad = { ok: false, error: "That doesn't look like a shared list. Paste the text exactly as it was copied." };
  if (typeof input !== 'string' || input.length > 4 * 1024 * 1024) return bad;
  let text = input.trim().replace(/^["'`]+|["'`]+$/g, '').replace(/\s+/g, '');
  if (text.startsWith(LIST_PREFIX)) text = text.slice(LIST_PREFIX.length);
  let data;
  try { data = JSON.parse(require('zlib').inflateSync(Buffer.from(text, 'base64url'), { maxOutputLength: 8 * 1024 * 1024 }).toString('utf8')); } catch { return bad; }
  const c = transfer.cleanList('lists', [{ id: 'x', name: data && data.name, items: data && data.items }]).items[0];
  return c && c.items.length ? { ok: true, list: { name: c.name, items: c.items, createdAt: c.createdAt } } : { ok: false, error: 'That list is empty or damaged.' };
});

// what there is here to export (for the "what to include" ticks)
ipcMain.handle('transfer:info', async () => {
  const c = transfer.countSources(gatherTransferSources());
  return transfer.SECTIONS.map(s => ({ id: s.id, label: s.label, about: s.about, noun: s.noun, count: c[s.id], extra: s.id === 'following' ? c.followNotices : 0 }));
});
function buildTransferDoc(sections) {
  const chosen = pickSections(sections);
  if (!chosen.length) return null;
  return transfer.buildExport(gatherTransferSources(), { platform: process.platform, appVersion: app.getVersion(), sections: chosen });
}
ipcMain.handle('transfer:exportText', async (_e, sections) => {
  const doc = buildTransferDoc(sections);
  if (!doc) return { ok: false, error: 'Tick at least one thing to include.' };
  const text = transfer.toText(doc);
  return { ok: true, text, included: countLine(doc), long: text.length > 150000 };
});
ipcMain.handle('transfer:exportFile', async (_e, sections) => {
  const doc = buildTransferDoc(sections);
  if (!doc) return { ok: false, error: 'Tick at least one thing to include.' };
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export',
    defaultPath: path.join(app.getPath('documents'), 'aredl-desktop-export.json'),
    filters: [{ name: 'AREDL Desktop export', extensions: ['json'] }],
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  try {
    fs.writeFileSync(filePath, transfer.toJson(doc), 'utf8');
    return { ok: true, path: filePath, included: countLine(doc) };
  } catch (err) {
    return { ok: false, error: `Couldn't save the file: ${err.message}` };
  }
});

// The page draws the title bar (36 px, scaled with the interface size), while the window buttons are the system's and have a fixed size: they are kept
// in the middle of the bar by moving them (Mac) or giving the button area the bar's height (Windows) whenever the interface size changes.
let uiZoomNow = 1;
const barHeight = () => Math.round(36 * uiZoomNow);
function placeWindowButtons() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    if (process.platform === 'darwin' && mainWindow.setWindowButtonPosition) mainWindow.setWindowButtonPosition({ x: 14, y: Math.max(0, Math.round(barHeight() / 2 - 6)) });
    else if (process.platform === 'win32' && mainWindow.setTitleBarOverlay) mainWindow.setTitleBarOverlay({ height: barHeight() });
  } catch { /* the buttons stay where they were */ }
}
// Interface size: the main window's content is scaled (the placement of the corner player already allows for the zoom factor).
ipcMain.handle('ui:zoom', (e, factor) => {
  if (!fromApp(e) || !mainWindow || mainWindow.isDestroyed()) return false;
  const f = Number(factor);
  if (!Number.isFinite(f)) return false;
  uiZoomNow = Math.min(1.6, Math.max(0.7, f));
  mainWindow.webContents.setZoomFactor(uiZoomNow);
  mwGeomCache = null;
  placeWindowButtons();
  return true;
});

// Level card (Export level card): the page draws the picture and sends the PNG bytes; main saves it or puts it on the clipboard.
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
function cardBuffer(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 64 || bytes.length > 40 * 1024 * 1024) return null;
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  return buf.subarray(0, 8).equals(PNG_SIGNATURE) ? buf : null;
}
ipcMain.handle('card:save', async (e, bytes, name) => {
  if (!fromApp(e)) return { ok: false };
  const buf = cardBuffer(bytes);
  if (!buf) return { ok: false, error: 'The picture could not be read.' };
  const safe = String(name || 'level-card').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().slice(0, 80) || 'level-card';
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Save level card',
    defaultPath: path.join(app.getPath('pictures'), `${safe}.png`),
    filters: [{ name: 'PNG image', extensions: ['png'] }],
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  try { fs.writeFileSync(filePath, buf); return { ok: true, path: filePath }; }
  catch (err) { return { ok: false, error: `Couldn’t save the file: ${err.message}` }; }
});
ipcMain.handle('card:copy', (e, bytes) => {
  if (!fromApp(e)) return false;
  const buf = cardBuffer(bytes);
  if (!buf) return false;
  const img = nativeImage.createFromBuffer(buf);
  if (img.isEmpty()) return false;
  clipboard.writeImage(img);
  return true;
});

// Importing is two steps: look inside (and show what is there to pick from), then apply what was picked.
let pendingImport = null;
const PENDING_MS = 30 * 60 * 1000;
function startTransferImport(text) {
  let plan;
  try {
    plan = transfer.planImport(transfer.parseTransfer(text), { platform: process.platform });
  } catch (err) {
    return { ok: false, error: err instanceof transfer.TransferError ? err.message : 'That could not be read.' };
  }
  const preview = transfer.describePlan(plan);
  if (!preview.sections.some(s => s.available)) {
    const why = preview.sections.flatMap(s => s.skipped).map(s => s.label);
    return { ok: false, error: why.length ? `Nothing in there can be used on this computer (${why.join(', ')}).` : 'There was nothing in there to import.' };
  }
  pendingImport = { plan, at: Date.now() };
  return { ok: true, preview };
}
ipcMain.handle('transfer:importText', async (_e, text) => startTransferImport(text));
ipcMain.handle('transfer:importFile', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Import',
    properties: ['openFile'],
    filters: [{ name: 'Export files', extensions: ['json', 'txt'] }, { name: 'All files', extensions: ['*'] }],
  });
  if (canceled || !filePaths || !filePaths[0]) return { ok: false, canceled: true };
  let text;
  try {
    if (fs.statSync(filePaths[0]).size > 12 * 1024 * 1024) return { ok: false, error: 'That file is far too big to be an export from this app.' };
    text = fs.readFileSync(filePaths[0], 'utf8');
  } catch (err) {
    return { ok: false, error: `Couldn't read that file: ${err.message}` };
  }
  return startTransferImport(text);
});
ipcMain.handle('transfer:importCancel', async () => { pendingImport = null; return true; });

// a copy of everything an import is about to change, so it can be undone
const importBackupDir = () => path.join(userDataDir(), 'import-backup');
function backupForImport(ids) {
  const dir = importBackupDir();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const manifest = {};
  for (const id of ids) {
    const file = TRANSFER_FILES[id]();
    const existed = fs.existsSync(file);
    manifest[id] = existed;
    if (existed) fs.copyFileSync(file, path.join(dir, id + '.json'));
  }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
}
function restoreImportBackup() {
  const dir = importBackupDir();
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  for (const [id, existed] of Object.entries(manifest)) {
    if (!TRANSFER_FILES[id]) continue;
    const file = TRANSFER_FILES[id]();
    if (existed) fs.copyFileSync(path.join(dir, id + '.json'), file); else fs.rmSync(file, { force: true });
  }
  fs.rmSync(dir, { recursive: true, force: true });
}
const syncOverlay = () => {
  const o = loadSettings().overlay;
  if (o && mainWindow && process.platform === 'win32' && mainWindow.setTitleBarOverlay) { try { mainWindow.setTitleBarOverlay({ ...o, height: barHeight() }); } catch { /* applied at the next start */ } }
};

ipcMain.handle('transfer:importApply', async (_e, opts) => {
  if (!pendingImport || Date.now() - pendingImport.at > PENDING_MS) { pendingImport = null; return { ok: false, error: 'That import is no longer open. Choose the file or text again.' }; }
  const { plan } = pendingImport;
  const mode = opts && opts.mode === 'replace' ? 'replace' : 'merge';
  const chosen = pickSections(opts && opts.sections).filter(id => plan.sections[id] && plan.sections[id].available); // only what is really in the file
  if (!chosen.length) return { ok: false, error: 'Tick at least one thing to import.' };
  const touched = [...new Set(chosen.flatMap(id => FILES_OF[id]))];
  const done = [];
  try {
    backupForImport(touched);
    for (const id of chosen) {
      const p = plan.sections[id];
      if (id === 'settings') {
        const { bgCustomFile, ...rest } = p.apply; // the custom backdrop file is written to disk, not into the settings
        let file = {};
        if (bgCustomFile) { try { file = applySyncedBackdrop(bgCustomFile); } catch (err) { console.warn('Custom backdrop from the backup could not be written:', err.message); } }
        saveSettings({ ...rest, ...file });
        done.push({ id, label: 'Settings', added: p.count, skipped: p.skipped.map(s => ({ label: s.label, reason: s.reason })), unknown: p.unknown });
      } else if (id === 'following') {
        const f = transfer.combine('following', readList(TRANSFER_FILES.following()), p.items, mode);
        const n = transfer.combine('followNotifications', readList(TRANSFER_FILES.followNotifications()), p.noticeItems, mode);
        fs.writeFileSync(TRANSFER_FILES.following(), JSON.stringify(f.list));
        fs.writeFileSync(TRANSFER_FILES.followNotifications(), JSON.stringify(n.list));
        done.push({ id, label: 'Followed levels', added: f.added, kept: f.kept, notices: n.added });
      } else {
        const kind = id; // favourites | personal | notifications
        const r = transfer.combine(kind, readList(TRANSFER_FILES[id]()), p.items, mode);
        fs.writeFileSync(TRANSFER_FILES[id](), JSON.stringify(r.list));
        done.push({ id, label: transfer.SECTIONS.find(s => s.id === id).label, added: r.added, kept: r.kept });
      }
    }
  } catch (err) {
    try { restoreImportBackup(); } catch { /* nothing more to do */ }
    return { ok: false, error: `The import couldn't be finished, so nothing was changed (${err.message}).` };
  }
  if (chosen.includes('settings')) syncOverlay();
  pendingImport = null;
  return { ok: true, mode, done, fromPlatform: plan.fromPlatform, fromVersion: plan.fromVersion, newerFormat: plan.newerFormat };
});
ipcMain.handle('transfer:undo', async () => {
  try {
    restoreImportBackup();
    syncOverlay();
    return { ok: true };
  } catch {
    return { ok: false, error: 'There is nothing to undo.' };
  }
});

// ---- Sync between computers through a shared folder (the rules live in sync.js) ----
const { createSync } = require('./sync');
const { createDrive } = require('./drive');
// Every AREDL API key has its own save file: AREDL-Desktop-<first 16 characters of a SHA-256 of the key>.json.
// (A fingerprint rather than the key itself, so the key never appears in a file name in Google Drive.)
function syncFileName() {
  const key = loadApiKey();
  return key ? `AREDL-Desktop-${require('crypto').createHash('sha256').update(String(key)).digest('hex').slice(0, 16)}.json` : null;
}
const drive = createDrive({ userDataDir, safeStorage, openExternal: (u) => shell.openExternal(u), request: (url, options, what) => miscFetch(url, options, what), fileName: syncFileName, log: console });
const SYNC_FILES_OF = { settings: ['settings'], favourites: ['favourites'], lists: ['lists'], filters: ['filters'], demonlist: ['demonlist', 'settings'], personal: ['personal'], notes: ['notes'], rankHistory: ['rankHistory'], notifications: ['notifications'], following: ['following', 'followNotifications'] };
const writeJson = (file, data) => writeSafely(file, JSON.stringify(data));
const syncer = createSync({
  userDataDir,
  io: {
    source: gatherTransferSources,
    mtime: (id) => Math.max(0, ...(SYNC_FILES_OF[id] || []).map(k => { try { return fs.statSync(TRANSFER_FILES[k]()).mtimeMs; } catch { return 0; } })),
    apply: (id, payload) => {
      if (id === 'settings') {
        const { bgCustomFile, ...rest } = payload;
        let file = {};
        if (bgCustomFile) { try { file = applySyncedBackdrop(bgCustomFile); } catch (err) { console.warn('Custom backdrop from the save file could not be written:', err.message); } }
        writeJson(settingsPath(), { ...loadSettings(), ...rest, ...file }); settingsCache = null;
      }
      else if (id === 'following') { writeJson(TRANSFER_FILES.following(), payload.following); writeJson(TRANSFER_FILES.followNotifications(), payload.notices); }
      else if (id === 'demonlist') { // the pictures chosen per level, and the level buttons that are shown or hidden
        writeJson(TRANSFER_FILES.demonlist(), payload.overrides);
        if (Object.keys(payload.tools).length) { writeJson(settingsPath(), { ...loadSettings(), ...payload.tools }); settingsCache = null; }
      }
      else writeJson(TRANSFER_FILES[id](), payload);
    },
  },
  fileName: syncFileName,
  log: console,
});
// A sync with a Google Drive folder: fetch the save file first, sync as usual, then upload it again if it changed.
let syncBusyCount = 0;
async function safeSync(mode) {
  if (++syncBusyCount === 1) sendToMain('sync:busy', true); // (the status bar shows it if it lasts a moment)
  try { return await safeSyncRun(mode); }
  finally { if (--syncBusyCount === 0) sendToMain('sync:busy', false); }
}
async function safeSyncRun(mode) {
  try {
    if (!drive.active() || !syncFileName()) return syncer.syncNow(mode); // without a folder / a sign-in it says what is missing
    try { await drive.pull(); } catch (err) { return { ok: false, error: `Google Drive: ${err.message}` }; }
    const res = syncer.syncNow(mode);
    if (res.ok && mode !== 'check') { // 'check' only looks at the folder: nothing is uploaded
      try { const up = await drive.push(); if (up.uploaded) res.file = { name: up.name, folder: up.folder, modifiedTime: up.modifiedTime, size: up.size }; }
      catch (err) { syncer.reset(); return { ok: false, error: `Google Drive: the changes couldn’t be uploaded (${err.message}).` }; } // reset: nothing counts as saved
    }
    return res;
  } catch (err) { return { ok: false, error: `Sync failed: ${err.message}` }; }
}
ipcMain.handle('sync:status', async () => {
  const st = syncer.status(), d = drive.info();
  const out = { ...st, drive: d, folderName: d.folder ? d.folder.name : null, account: d.account };
  if (d.folder && !st.needsKey) {
    try { out.remoteFile = await Promise.race([drive.peek(), new Promise((_r, rej) => setTimeout(() => rej(new Error('Google Drive did not answer in time')), 8000))]); }
    catch (err) { out.remoteError = err.message; }
  }
  return out;
});
// ---- Google Drive (the rules live in drive.js) ----
const driveErr = (err) => ({ error: (err && err.message) || 'Something went wrong.' });
ipcMain.handle('drive:info', async () => drive.info());
ipcMain.handle('drive:setClient', async (_e, id, secret) => { drive.setClient(id, secret); return drive.info(); });
ipcMain.handle('drive:signIn', async () => { try { return await drive.signIn(); } catch (err) { return driveErr(err); } });
ipcMain.handle('drive:cancelSignIn', async () => { drive.cancelSignIn(); return true; });
ipcMain.handle('drive:signOut', async () => { try { const r = await drive.signOut(); syncer.disconnect(); return r; } catch (err) { return driveErr(err); } });
ipcMain.handle('drive:listFolders', async () => { try { return { folders: await drive.listFolders() }; } catch (err) { return driveErr(err); } });
ipcMain.handle('drive:connect', async (_e, opts) => {
  try {
    const mode = ['use', 'create'].includes(opts && opts.mode) ? opts.mode : null;
    if (!mode) return { error: 'Choose a folder.' };
    await drive.connect({ folderId: opts.folderId, name: opts.name, mode });
    syncer.setFolder(drive.cacheDir()); syncer.reset(); syncer.setEnabled(false); // automatic saving starts after the first Sync now
    return drive.info();
  } catch (err) { return driveErr(err); }
});
ipcMain.handle('sync:setEnabled', async (_e, on) => syncer.setEnabled(!!on));
ipcMain.handle('sync:setParts', async (_e, parts) => syncer.setParts(parts));
ipcMain.handle('sync:disconnect', async () => { drive.disconnect(); return syncer.disconnect(); });
// choice: 'save' = this app's data replaces the folder's; 'load' = the folder's data replaces this app's
// choice: 'save' = this app's data replaces the folder's save; 'load' = the folder's save replaces this app's data
ipcMain.handle('sync:preview', async () => { // what differs between this app and the folder's save; nothing is changed
  try {
    if (drive.active() && syncFileName()) { try { await drive.pull(); } catch (err) { return { ok: false, error: `Google Drive: ${err.message}` }; } }
    return syncer.preview();
  } catch (err) { return { ok: false, error: `Couldn’t compare: ${err.message}` }; }
});
ipcMain.handle('sync:now', async (_e, choice) => {
  if (choice !== 'save' && choice !== 'load') return { ok: false, error: 'Choose whether to save to the folder or to use its save.' };
  const first = !syncer.status().lastSyncAt;
  const res = await safeSync(choice);
  if (res.ok && first) syncer.setEnabled(true); // after the first Save / Use, changes made here are saved automatically
  if (res.ok && (res.pulled.length || res.merged.length)) res.reload = true; // something here changed: the page reloads to use it
  return res;
});
// ---- how often the app saves to Google Drive, and how often it looks for changes made on another computer ----
// Two separate timers (or one, when they are linked). Nothing is sent when there is nothing to send: a save run first
// checks, on this computer only, whether anything changed since the last save; a check is a single small request.
const SYNC_MINUTES = [0, 1, 2, 5, 10, 15, 30, 60]; // 0 = never on a timer (still on Sync now and when the app closes)
function syncIntervals() {
  const s = loadSettings(), ok = (v) => SYNC_MINUTES.includes(v);
  const save = ok(s.syncSaveMins) ? s.syncSaveMins : 5, linked = s.syncLinked !== false;
  return { save, check: linked ? save : (ok(s.syncCheckMins) ? s.syncCheckMins : 5), linked };
}
let lastWaiting = '', syncBusy = false;
async function backgroundSync(kind) { // kind: 'both' (linked), 'save' or 'check'
  const st = syncer.status();
  if (!st.enabled || !st.folder || syncBusy) return;
  if (kind !== 'check' && !syncer.hasLocalChanges()) { if (kind === 'save') return; } // nothing changed here: no request at all for a save
  syncBusy = true;
  try {
    if (kind !== 'check' && !(await confirmBigChange())) return; // a really big change waits for a yes
    const res = await safeSync(kind === 'check' ? 'check' : 'push'); // never brings anything here: what is waiting is reported for the person to sync on purpose
    const key = res.ok ? res.waiting.join(',') : '';
    if (res.ok && res.waiting.length && key !== lastWaiting && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('sync:waiting', res.waiting);
    if (kind !== 'save') lastWaiting = key;
  } finally { syncBusy = false; }
}
// A really big change (many levels added or most of a list gone) is not saved by the timer without asking first.
// Saying no leaves things as they are; the same change isn't asked about again until it changes further.
let bigDeclined = '', bigAsking = false;
async function confirmBigChange() {
  const big = syncer.bigChanges();
  if (!big.length) { bigDeclined = ''; return true; }
  const key = big.map(b => `${b.id}:${b.was}>${b.now}`).join(',');
  if (key === bigDeclined) return false;
  if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible() || mainWindow.isMinimized() || bigAsking) return false; // can't ask now: try again next time
  bigAsking = true;
  const label = (id) => (transfer.SECTIONS.find(x => x.id === id) || {}).label || id;
  const reqId = require('crypto').randomUUID();
  const answer = await new Promise((resolve) => {
    const done = (v) => { ipcMain.removeListener('sync:bigAnswer', on); clearTimeout(t); resolve(v); };
    const on = (_e, id, ok) => { if (id === reqId) done(!!ok); };
    const t = setTimeout(() => done(false), 10 * 60 * 1000);
    ipcMain.on('sync:bigAnswer', on);
    sendToMain('sync:bigChange', { id: reqId, changes: big.map(b => ({ label: label(b.id), was: b.was, now: b.now })) });
  });
  bigAsking = false;
  if (!answer) bigDeclined = key;
  return answer;
}
let syncTimers = [];
const syncNext = { save: null, check: null }; // when each timer runs next (shown as a countdown in Settings)
function startSyncTimer() {
  syncTimers.forEach(clearInterval); syncTimers = [];
  syncNext.save = syncNext.check = null;
  const { save, check, linked } = syncIntervals();
  const every = (key, mins, kind) => {
    syncNext[key] = Date.now() + mins * 60000;
    syncTimers.push(setInterval(() => { syncNext[key] = Date.now() + mins * 60000; backgroundSync(kind); }, mins * 60000));
  };
  if (linked) { if (save) { every('save', save, 'both'); syncNext.check = syncNext.save; syncTimers.push(setInterval(() => { syncNext.check = syncNext.save; }, 1000)); } return; }
  if (save) every('save', save, 'save');
  if (check) every('check', check, 'check');
}
ipcMain.handle('sync:getIntervals', async () => {
  let pending = false; try { pending = syncer.hasLocalChanges(); } catch { /* not connected */ }
  return { ...syncIntervals(), options: SYNC_MINUTES, nextSave: syncNext.save, nextCheck: syncNext.check, pending, now: Date.now() };
});
ipcMain.handle('sync:setIntervals', async (_e, v) => {
  const ok = (x) => SYNC_MINUTES.includes(x), cur = syncIntervals();
  const patch = { syncSaveMins: ok(v && v.save) ? v.save : cur.save, syncLinked: !(v && v.linked === false), syncCheckMins: ok(v && v.check) ? v.check : cur.check };
  saveSettings(patch);
  startSyncTimer();
  return syncIntervals();
});

// ---- Desktop notifications ----
// One helper shows them (for the page and for the new-levels check); a click brings the app forward and says where to go.
function showDesktopNotification({ title, body, tab, refresh, levelId, mode }) {
  if (!Notification.isSupported()) return false;
  const n = new Notification({ title: String(title || 'AREDL Desktop').slice(0, 90), body: String(body || '').slice(0, 280), icon: path.join(__dirname, 'assets', 'icon.png') });
  n.on('click', () => { showMainWindowHere(); if (mainWindow) mainWindow.webContents.send('notify:open', { tab: tab || null, refresh: !!refresh, levelId: levelId == null ? null : levelId, mode: mode || null }); });
  n.show();
  return true;
}
// Desktop notifications go through a small queue: ones that come within a few seconds of each other are shown as one. The test notification skips the wait.
// (The app still lists everything in its own tabs.)
let notifyBuffer = [], notifyTimer = null;
function flushNotifications() {
  const list = notifyBuffer; notifyBuffer = [];
  if (list.length) showDesktopNotification(Pure.groupNotifications(list));
}
function queueNotification(n, { force = false } = {}) {
  notifyBuffer.push(n);
  clearTimeout(notifyTimer);
  notifyTimer = setTimeout(flushNotifications, force ? 0 : 3000);
}
ipcMain.handle('notify:show', (e, p) => {
  if (!fromApp(e) || !p || typeof p !== 'object') return false;
  if (!p.force && mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()) return false; // the app is in front: it shows its own toast
  if (!Notification.isSupported()) return false;
  const levelId = typeof p.levelId === 'number' || (typeof p.levelId === 'string' && /^\d{1,12}$/.test(p.levelId)) ? p.levelId : null;
  queueNotification({ title: p.title, body: p.body, tab: p.tab === 'notifications' ? 'notifications' : null, levelId, mode: p.mode === 'platformer' ? 'platformer' : 'classic' }, { force: !!p.force });
  return true;
});
// Discord webhook (Notifications tab). The address is a secret: kept encrypted on this computer, never exported, synced or logged.
const hookFile = () => path.join(userDataDir(), 'webhook.bin');
const HOOK_URL = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+$/;
const loadHookUrl = () => { try { return safeStorage.decryptString(fs.readFileSync(hookFile())); } catch { return ''; } };
const botFile = () => path.join(userDataDir(), 'webhook-bot.bin');
const BOT_TOKEN = /^[\w-]{20,}\.[\w-]{4,}\.[\w-]{20,}$/;
const loadBotToken = () => { try { return safeStorage.decryptString(fs.readFileSync(botFile())); } catch { return ''; } };
const hookConfig = () => Pure.cleanWebhook(loadSettings().discordWebhook);
const hookReady = (c = hookConfig()) => (c.method === 'dm' ? !!(c.userId && loadBotToken()) : !!loadHookUrl());
const hookWants = (kind) => { const c = hookConfig(); return c.on && c.rules.some(r => r.on && r.kind === kind) && hookReady(c); };
// Something happened: every rule that asks for it sends its own message.
function hookEvent(event) {
  const c = hookConfig();
  if (!c.on || !hookReady(c)) return;
  for (const r of c.rules) if (Pure.ruleMatches(r, event)) sendWebhook(r, Pure.webhookVars(r.kind, hookLevel(event.level), event.mode, String(event.change || '').slice(0, 500), event.extra));
}
let watch = null;
function watchTick() {
  if (!watch) watch = require('./discord-watch').createWatch({
    file: () => path.join(userDataDir(), 'discord-watch.json'), Pure, wants: hookWants, signedIn: () => !!loadApiKey(),
    emit: async (e) => { // submissions only name the level: its place and picture come from the list
      if (e.levelId != null) { const l = (await savedLevels(e.mode).catch(() => [])).find(x => String(x.level_id) === String(e.levelId)); if (l) e.level = l; }
      hookEvent(e);
    },
    changelog: (page, mode) => apiFetch(ENDPOINTS.changelog(page, mode)), levels: (mode) => savedLevels(mode).catch(() => []),
    submissions: (mode) => apiFetch(ENDPOINTS.submissions(mode), { requireAuth: true }),
    queue: (id, mode) => apiFetch(ENDPOINTS.submissionQueue(id, mode)),
    rank: async (mode) => (loadMyId() ? (await apiFetch(ENDPOINTS.profile(loadMyId(), mode)))?.rank?.rank ?? null : null),
  });
  watch.tick();
}
setTimeout(watchTick, 30 * 1000);
setInterval(watchTick, 5 * 60 * 1000);
let hookChain = Promise.resolve();
// One logged request to Discord, tried again once after a 429. The logged address never holds a token or an ID.
async function discordPost(url, body, what, headers = {}, method = 'POST') {
  const logged = { kind: 'misc', what, url: 'https://discord.com/api/' };
  for (let attempt = 0; ; attempt++) {
    const timestamp = Date.now();
    try {
      const upload = body instanceof FormData; // (a file: fetch sets the multipart type itself)
      const res = await fetch(url, { method, headers: upload ? headers : { 'Content-Type': 'application/json', ...headers }, body: upload ? body : JSON.stringify(body), signal: AbortSignal.timeout(upload ? 180000 : 20000) });
      const reply = await res.json().catch(() => null);
      logRequest({ ...logged, status: res.status, ok: res.ok, timestamp, error: res.ok ? undefined : `HTTP ${res.status}`, ...rateInfo(res) });
      if (res.status === 429 && attempt === 0) { await new Promise(r => setTimeout(r, Math.min(10, Number(reply && reply.retry_after) || 2) * 1000)); continue; }
      return { ok: res.ok, status: res.status, reply };
    } catch {
      logRequest({ ...logged, status: null, ok: false, timestamp, error: 'No connection' });
      return { ok: false, status: null, reply: null };
    }
  }
}
function discordError(r) {
  if (r.status == null) return 'Discord couldn’t be reached.';
  if (r.status === 401) return 'Discord rejected the bot token or webhook address.';
  if (r.reply && r.reply.code === 50007) return 'The bot can’t message this user. They need to share a server with the bot and allow direct messages there.';
  return `Discord answered ${r.status}${r.reply && r.reply.message ? `: ${r.reply.message}` : ''}`;
}
async function postWebhook(rule, vars) {
  const cfg = hookConfig(), label = Pure.HOOK_TYPES[rule.kind];
  if (rule.picture !== 'none' && /^\d+$/.test(vars.level_id)) vars = { ...vars, image: await levelPicture(vars.mode.toLowerCase(), { level_id: vars.level_id }).catch(() => '') };
  const message = Pure.buildWebhook(cfg, rule, vars), box = message.components.at(-1);
  if (rule.autoColor && vars.image) box.accent_color = (await pictureColour(vars.image)) ?? box.accent_color;
  let r;
  if (cfg.method === 'dm') {
    const token = loadBotToken();
    if (!token || !cfg.userId) return { ok: false, error: 'A bot token and a user ID are both needed.' };
    const api = 'https://discord.com/api/v10', headers = { Authorization: `Bot ${token}`, 'User-Agent': `DiscordBot (https://aredl.net, ${app.getVersion()})` };
    const channel = await discordPost(`${api}/users/@me/channels`, { recipient_id: cfg.userId }, 'Opened the Discord direct message', headers);
    if (!channel.ok || !/^\d+$/.test(channel.reply && channel.reply.id)) return { ok: false, error: discordError(channel) };
    const { username, avatar_url, ...dm } = message; // a bot sends under its own name and picture
    r = await discordPost(`${api}/channels/${channel.reply.id}/messages`, dm, `Sent a Discord direct message (${label})`, headers);
  } else {
    const url = loadHookUrl();
    if (!url) return { ok: false, error: 'No webhook address is saved.' };
    r = await discordPost(`${url}?with_components=true`, message, `Sent a Discord webhook message (${label})`);
  }
  return r.ok ? { ok: true } : { ok: false, error: discordError(r) };
}
// One message at a time, so a batch doesn't run into Discord's rate limit.
function sendWebhook(rule, vars) {
  const sent = hookChain.then(() => postWebhook(rule, vars));
  hookChain = sent.then(() => new Promise(r => setTimeout(r, 500)), () => {});
  return sent;
}
const hookLevel = (v) => { const o = v && typeof v === 'object' ? v : {}; const out = {}; for (const k of ['name', 'position', 'level_id', 'points', 'gddl_tier', 'nlw_tier', 'edel_enjoyment']) if (typeof o[k] === 'number' || typeof o[k] === 'string') out[k] = typeof o[k] === 'string' ? o[k].slice(0, 100) : o[k]; return out; };
ipcMain.handle('webhook:hasUrl', (e) => fromApp(e) && !!loadHookUrl());
ipcMain.handle('webhook:setUrl', (e, url) => {
  if (!fromApp(e) || typeof url !== 'string') return { ok: false, error: 'Not allowed.' };
  if (!url.trim()) { fs.rmSync(hookFile(), { force: true }); return { ok: true }; }
  if (!HOOK_URL.test(url.trim())) return { ok: false, error: 'That isn’t a Discord webhook address.' };
  if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'This computer can’t encrypt the address, so it wasn’t saved.' };
  fs.writeFileSync(hookFile(), safeStorage.encryptString(url.trim()));
  return { ok: true };
});
// The invite link for the saved bot: a token starts with the bot's ID, written in base64.
ipcMain.handle('webhook:invite', (e) => {
  const id = fromApp(e) ? Buffer.from(loadBotToken().split('.')[0], 'base64').toString() : '';
  return /^\d{17,20}$/.test(id) ? `https://discord.com/oauth2/authorize?client_id=${id}&scope=bot+applications.commands&permissions=0` : '';
});
// Who a Discord user ID belongs to, shown under the box (needs the bot token).
ipcMain.handle('webhook:who', async (e, id) => {
  if (!fromApp(e) || !/^\d{17,20}$/.test(String(id))) return { error: 'A user ID is 17 to 20 digits.' };
  const token = loadBotToken();
  if (!token) return { error: 'Save the bot token to see who this is.' };
  const r = await discordPost(`https://discord.com/api/v10/users/${id}`, undefined, 'Looked up the Discord user', { Authorization: `Bot ${token}` }, 'GET');
  if (!r.ok || !r.reply) return { error: r.status === 404 ? 'No Discord user has that ID.' : discordError(r) };
  const u = r.reply;
  return { name: u.global_name || u.username, username: u.username, bot: !!u.bot,
    avatar: u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64` : `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(u.id) >> 22n) % 6n)}.png` };
});
ipcMain.handle('webhook:hasToken', (e) => fromApp(e) && !!loadBotToken());
ipcMain.handle('webhook:setToken', (e, token) => {
  if (!fromApp(e) || typeof token !== 'string') return { ok: false, error: 'Not allowed.' };
  if (!token.trim()) { fs.rmSync(botFile(), { force: true }); refreshBot(); botHost().release().catch(() => {}); return { ok: true }; }
  if (!BOT_TOKEN.test(token.trim())) return { ok: false, error: 'That isn’t a Discord bot token.' };
  if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'This computer can’t encrypt the token, so it wasn’t saved.' };
  fs.writeFileSync(botFile(), safeStorage.encryptString(token.trim()));
  refreshBot();
  return { ok: true };
});
ipcMain.handle('webhook:picture', async (e, p) => {
  if (!fromApp(e) || !p || !/^\d+$/.test(String(p.level_id))) return {};
  const url = await levelPicture(p.mode === 'platformer' ? 'platformer' : 'classic', { level_id: p.level_id }).catch(() => '');
  return { url, colour: url ? await pictureColour(url) : null };
});
ipcMain.handle('webhook:test', (e, p) => {
  const r = fromApp(e) && p && hookConfig().rules.find(x => x.id === p.id);
  return r ? sendWebhook(r, Pure.webhookVars(r.kind, hookLevel(p.level), p.mode, String(p.change || '').slice(0, 500), p.extra || {})) : { ok: false };
});
ipcMain.handle('webhook:follow', (e, items) => {
  if (!fromApp(e) || !Array.isArray(items)) return;
  for (const i of items.slice(0, 10)) if (i) hookEvent({ kind: 'followed', mode: i.mode, level: i.level, change: i.change });
});

// Slash commands, answered for the saved user ID only.
let bot = null, botKey = '', botState = 'off';
// The commands themselves are in discord-commands.js. Following is done by the window, which owns that list.
const botWaiting = new Map();
let botSeq = 0;
function botAsk(channel, data, wait) {
  if (!mainWindow || mainWindow.isDestroyed()) return Promise.resolve({});
  return new Promise((resolve) => {
    const id = ++botSeq;
    botWaiting.set(id, resolve);
    setTimeout(() => { botWaiting.delete(id); resolve({}); }, wait);
    mainWindow.webContents.send(channel, { id, ...data });
  });
}
const botFollow = (levelId, mode, follow) => botAsk('bot:follow', { levelId, mode, follow }, 30000).then(r => r.ok === true);
ipcMain.on('bot:followed', (e, p) => { const done = fromApp(e) && p && botWaiting.get(p.id); if (done) { botWaiting.delete(p.id); done(p); } });
// Answers the bot needs again and again are kept for a while (Refresh clears them).
const pictureChecks = new Map(), pictureColours = new Map(), botLists = new Map();
async function pictureExists(url) {
  const saved = pictureChecks.get(url);
  if (saved && Date.now() - saved.at < 6 * 3600000) return saved.ok;
  try {
    const res = await miscFetch(url, { method: 'HEAD', signal: AbortSignal.timeout(5000) }, 'Checked a level picture (Discord)');
    pictureChecks.set(url, { ok: res.ok, at: Date.now() });
    return res.ok;
  } catch { return false; } // no connection: asked again next time
}
// The saved list file is only read and parsed again once it has changed.
async function savedLevels(mode) {
  const file = levelsCacheFile(mode), { mtimeMs } = await fs.promises.stat(file), saved = botLists.get(mode);
  if (saved && saved.mtimeMs === mtimeMs) return saved.levels;
  const levels = JSON.parse(await fs.promises.readFile(file, 'utf8')).levels;
  if (Array.isArray(levels)) botLists.set(mode, { mtimeMs, levels });
  return levels;
}
// A level's picture as chosen with /settings; 'app' follows the app's setting and per-level choices
const levelPicture = async (mode, level) => { // the level's picture as set with /settings; 'app' follows the app's setting and per-level choices
    const id = String(level.level_id);
    if (!/^\d+$/.test(id)) return '';
    let source = loadSettings().discordImage || 'app';
    if (source === 'app') source = readList(storePath('thumb-overrides')).find(o => String(o.level_id) === id)?.source || (loadSettings().bgSource === 'aredl' ? 'aredl' : 'youtube');
    const aredl = `https://raw.githubusercontent.com/All-Rated-Extreme-Demon-List/Thumbnails/main/levels/full/${id}.webp`;
    const exists = pictureExists;
    if (source !== 'youtube' && await exists(aredl)) return aredl; // (a level without an AREDL picture gets the video's)
    const detail = await LEVEL_LOADERS.detail(mode, id).catch(() => null);
    const video = (detail?.verifications || []).map(v => /(?:youtu\.be\/|[?&]v=|shorts\/|live\/)([\w-]{11})/.exec(v?.video_url || '')?.[1]).find(Boolean);
    if (!video) return aredl;
    const big = `https://img.youtube.com/vi/${video}/maxresdefault.jpg`;
    return (await exists(big)) ? big : `https://img.youtube.com/vi/${video}/mqdefault.jpg`;
  };
async function pictureColour(url) {
  if (pictureColours.has(url)) return pictureColours.get(url);
  const r = await botAsk('bot:colour', { url }, 8000);
  const colour = /^#[0-9a-f]{6}$/i.test(r.colour) ? parseInt(r.colour.slice(1), 16) : null;
  if (colour != null) pictureColours.set(url, colour);
  return colour;
}
let commands = null;
async function botSong(songId) {
  const res = await miscFetch('https://www.boomlings.com/database/getGJSongInfo.php', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': '' }, body: `songID=${Number(songId)}&secret=Wmfd2893gb7`, signal: AbortSignal.timeout(8000) }, `Looked up song ${Number(songId)} on the game server (Discord)`);
  const text = res.ok ? (await res.text()).trim() : '', parts = text.split('~|~'), map = {};
  for (let i = 0; i + 1 < parts.length; i += 2) map[parts[i]] = parts[i + 1];
  return map['2'] ? { name: map['2'], artist: map['4'] || '', size: map['5'] || '', link: Pure.gdSongLink(text), raw: text } : null;
}
const botCommands = () => commands || (commands = require('./discord-commands').create({
  Pure, post: discordPost, ownerId: () => hookConfig().userId, signedIn: () => !!loadApiKey(), follow: botFollow,
  following: () => readList(storePath('following')), notices: () => readList(storePath('follow-notifications')),
  submissions: (mode) => apiFetch(ENDPOINTS.submissions(mode), { requireAuth: true }),
  levels: async (mode) => {
    try { const levels = await savedLevels(mode); if (Array.isArray(levels)) return levels; } catch { /* not saved yet */ }
    try { const d = await apiFetch(ENDPOINTS.levels(mode)); return Array.isArray(d) ? d : []; } catch { return []; }
  },
  personal: () => readList(storePath('personal-list')),
  imageSetting: () => loadSettings().discordImage || 'app',
  setImage: (v) => saveSettings({ discordImage: v }),
  image: levelPicture,
  songInfo: (songId) => botSong(songId).catch(() => null),
  // The original song, tried from three places: the game server's link, the song's Newgrounds page, then the copy in Geometry Dash's folder.
  original: async (songId) => {
    const tried = [];
    const download = async (url, from) => {
      const res = await miscFetch(url, { headers: { 'User-Agent': SONG_UA }, signal: AbortSignal.timeout(120000) }, `Original song download (song ${songId}, ${from}, for Discord)`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (Number(res.headers.get('content-length')) > NONG_MAX_BYTES) throw new Error('too large');
      const buf = Buffer.from(await res.arrayBuffer()), kind = gdSongs.audioKind(buf);
      if (!kind) throw new Error('not an audio file');
      return { buf, kind };
    };
    const song = await botSong(songId).catch(() => null);
    const named = { name: song?.name || `Song ${songId}`, artist: song?.artist || '' };
    // (the game server sometimes gives a plain http address: asked for over https)
    const fromServer = song?.link || Pure.gdSongLink(String(song?.raw || '').replace(/http(:|%3A)/gi, 'https$1'));
    try { if (!fromServer) throw new Error('no link'); return { ...(await download(fromServer, 'game server link')), ...named }; } catch (err) { tried.push(`game server: ${err.message}`); }
    try {
      const page = await miscFetch(`https://www.newgrounds.com/audio/listen/${songId}`, { headers: { 'User-Agent': SONG_UA, Accept: 'text/html' }, signal: AbortSignal.timeout(15000) }, `Looked for the file of song ${songId} on Newgrounds (Discord)`);
      if (!page.ok) throw new Error(`HTTP ${page.status}`);
      const link = /https:\/\/audio\.ngfiles\.com\/[^"'\\\s<>]+\.(?:mp3|ogg)(?:\?[^"'\\\s<>]*)?/i.exec((await page.text()).replace(/\\\//g, '/'));
      if (!link) throw new Error('no file on the page');
      return { ...(await download(link[0], 'Newgrounds')), ...named };
    } catch (err) { tried.push(`Newgrounds: ${err.message}`); }
    try {
      const info = gdFolderInfo();
      if (!info.ok) throw new Error('folder not set');
      const file = ['mp3', 'ogg'].map(x => path.join(info.dir, `${songId}.${x}`)).find(f => fs.existsSync(f));
      if (!file) throw new Error('not downloaded in the game');
      const buf = fs.readFileSync(file), kind = gdSongs.audioKind(buf);
      if (!kind) throw new Error('not an audio file');
      return { buf, kind, ...named, note: 'From your Geometry Dash folder. If you replaced this song, this is the replacement.' };
    } catch (err) { tried.push(`GD folder: ${err.message}`); }
    return { error: `Couldn’t get the original song.\n-# ${tried.join(' · ')}` };
  },
  refresh: async (mode, id) => { // the Refresh button: ask again instead of using saved copies
    nongIdxAt = 0;
    pictureChecks.clear(); pictureColours.clear();
    if (mode && id) await LEVEL_LOADERS.detail(mode, id, { force: true }).catch(() => {});
  },
  changelog: (page, mode) => apiFetch(ENDPOINTS.changelog(page, mode)),
  colour: pictureColour,
  isPrivate: () => loadSettings().discordPrivate !== false,
  setPrivate: (on) => saveSettings({ discordPrivate: !!on }),
  remove: (m) => discordPost(`https://discord.com/api/v10/channels/${m.channel_id}/messages/${m.id}`, undefined, 'Cleared an older Discord panel', { Authorization: `Bot ${loadBotToken()}` }, 'DELETE'),
  make: (request) => botAsk('bot:make', request, 90000),
  lists: () => readList(storePath('custom-lists')).map(l => String(l.name)),
  queue: (mode, id) => apiFetch(ENDPOINTS.submissionQueue(id, mode)).catch(() => null),
  nongs: async (songId, levelId) => nongIndex.lookup(await loadNongIndex(), songId, levelId).entries,
  nongFile: async (key) => { // listening only: kept in memory, nothing is written or installed
    const entry = (await loadNongIndex()).byKey.get(key);
    if (!entry || !nongIndex.isDownloadUrl(entry.url)) return { error: 'That NONG is not in the list any more.' };
    return { ...(await downloadNongBuffer(entry, 'to play it in Discord')), name: entry.name, artist: entry.artist };
  },
  detail: (mode, id) => LEVEL_LOADERS.detail(mode, id).catch(() => null),
  creators: (mode, id) => LEVEL_LOADERS.creators(mode, id).catch(() => []),
}));
let hostFile = null;
function botHost() {
  if (hostFile) return hostFile;
  const file = path.join(userDataDir(), 'bot-machine.json');
  let id;
  try { id = JSON.parse(fs.readFileSync(file, 'utf8')).id; } catch { /* first time */ }
  if (!id) { id = require('crypto').randomUUID(); fs.writeFileSync(file, JSON.stringify({ id })); }
  hostFile = require('./bot-host').createHost({ drive, me: { id, name: require('os').hostname() } });
  return hostFile;
}
const stopBot = (state) => { if (bot) bot.stop(); bot = null; botKey = ''; botState = state; };
const hostingOff = () => saveSettings({ discordWebhook: { ...hookConfig(), commands: false } });
let botBusy = Promise.resolve();
// Starts or stops the bot. Asked of Google Drive every time, so two computers never both host it.
function refreshBot(verify) {
  botBusy = botBusy.then(async () => {
    const c = hookConfig(), token = c.commands && c.userId ? loadBotToken() : '';
    if (!token) return stopBot('off');
    if (bot && token === botKey && verify !== true) return; // saving the message design doesn't ask Drive again
    let claim;
    try { claim = await botHost().claim(); } catch { return bot && token === botKey ? undefined : stopBot('unchecked'); }
    if (!claim.ok) { hostingOff(); return stopBot('elsewhere'); }
    if (bot && token === botKey) return;
    stopBot('off');
    botKey = token;
  bot = require('./discord-bot').createBot({
    token,
    onState: (s) => { botState = s; },
    onReady: (appId) => discordPost(`https://discord.com/api/v10/applications/${appId}/commands`, botCommands().list, 'Registered Discord slash commands', { Authorization: `Bot ${token}` }, 'PUT'),
    onInteraction: (i) => { botCommands().handle(i).catch(() => {}); },
  });
  }).catch(() => {});
  return botBusy;
}
setInterval(() => { if (app.isReady() && hookConfig().commands) refreshBot(true); }, 5 * 60 * 1000);
ipcMain.handle('webhook:host', async (e, on, force) => {
  if (!fromApp(e)) return { ok: false, error: 'Not allowed.' };
  try {
    if (!on) { hostingOff(); await refreshBot(); await botHost().release(); return { ok: true }; }
    if (!loadBotToken() || !hookConfig().userId) return { ok: false, error: 'Choose Direct message, then save a bot token and your user ID first.' };
    const claim = await botHost().claim(force === true);
    if (!claim.ok) return { ok: false, taken: true, error: `${String(claim.host.name || 'Another computer')} is already hosting the bot. Turn it off there first.` };
    saveSettings({ discordWebhook: { ...hookConfig(), commands: true } });
    await refreshBot();
    return { ok: true, unchecked: claim.unchecked };
  } catch (err) {
    return { ok: false, error: `Google Drive couldn’t be checked: ${err.message}` };
  }
});
app.on('will-quit', () => { if (bot) bot.stop(); });
ipcMain.handle('webhook:botState', (e) => (fromApp(e) ? botState : 'off'));

// New levels: every few minutes (Settings › Desktop notifications) both lists are asked for, in the background too. The ids of the last look are kept;
// the first look only remembers them, so nothing is announced for levels that were already there.
const levelWatchFile = () => path.join(userDataDir(), 'level-watch.json');
let levelWatchBusy = false, levelWatchLast = 0;
async function levelWatchTick() {
  const s = loadSettings();
  if (s.notifyNewLevels !== true || levelWatchBusy) return;
  const mins = [15, 30, 60, 120].includes(Number(s.newLevelsMins)) ? Number(s.newLevelsMins) : 30;
  if (Date.now() - levelWatchLast < mins * 60000) return;
  levelWatchBusy = true; levelWatchLast = Date.now();
  try {
    let store = {};
    try { const t = JSON.parse(fs.readFileSync(levelWatchFile(), 'utf8')); if (t && typeof t === 'object') store = t; } catch { store = {}; }
    const found = [];
    for (const mode of ['classic', 'platformer']) {
      const data = await apiFetch(ENDPOINTS.levels(mode));
      if (!Array.isArray(data) || !data.length) continue;
      fs.promises.writeFile(levelsCacheFile(mode), JSON.stringify({ hadKey: !!loadApiKey(), savedAt: Date.now(), levels: data })).catch(() => {});
      if (Array.isArray(store[mode])) { const fresh = Pure.newLevelsFrom(store[mode], data); if (fresh.length) found.push({ mode, fresh }); }
      store[mode] = data.map(l => String(l.id));
    }
    store.at = Date.now();
    fs.writeFileSync(levelWatchFile(), JSON.stringify(store));
    for (const f of found) {
      if (s.notifyNewLevels === true) queueNotification({ ...Pure.describeNewLevels(f.fresh, f.mode), tab: 'list', refresh: true });
    }
  } catch (err) {
    console.warn('New levels check failed:', err && err.message);
  } finally { levelWatchBusy = false; }
}
setInterval(levelWatchTick, 60 * 1000);
setTimeout(levelWatchTick, 20 * 1000);

// ---- Global key: opens the command palette from anywhere (Settings › Command palette) ----
let globalAccel = '';
// On a Mac the window comes to the space the person is on, as it is, instead of taking them to the space it was last on (the desktop). It joins all spaces
// only while it is being shown; `skipTransformProcessType` keeps the app a normal app (no Dock icon changes). Over another app's full-screen space this cannot work:
// macOS then still switches to the window's own space.
function showMainWindowHere() {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (process.platform !== 'darwin') return showMainWindow();
  try { mainWindow.setVisibleOnAllWorkspaces(true, { skipTransformProcessType: true }); } catch { /* not supported: it still comes forward */ }
  const shown = showMainWindow();
  setTimeout(() => { try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setVisibleOnAllWorkspaces(false, { skipTransformProcessType: true }); } catch { /* nothing to undo */ } }, 800);
  return shown;
}
function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show(); mainWindow.focus();
  return true;
}
// The global key: when the app is in front, its own palette opens (or closes). When it is not (in the background, minimised or hidden), the palette opens in its own
// small window on the display the pointer is on, and the app only comes forward once a result is chosen (not on a Mac: there the app comes forward with its own palette).
// The page keeps the data: the window asks it for the rows.
const PAL_W = 680, PAL_MIN_H = 110, PAL_START_H = 520, PAL_MAX_H = 600; // (it opens tall and shrinks to its rows)
let paletteWin = null, paletteShownAt = 0, paletteLoaded = false;
const paletteAlive = () => !!paletteWin && !paletteWin.isDestroyed();
const fromPalette = (e) => paletteAlive() && e.sender === paletteWin.webContents;
const mainJs = (code) => (mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.executeJavaScript(code, true) : Promise.resolve(null));
function ensurePaletteWindow() {
  if (paletteAlive()) return paletteWin;
  paletteLoaded = false;
  const w = new BrowserWindow({
    width: PAL_W, height: PAL_MIN_H, show: false, transparent: true, backgroundColor: '#00000000', frame: false, resizable: false, minimizable: false, maximizable: false,
    fullscreenable: false, hasShadow: false, skipTaskbar: true, alwaysOnTop: true, title: 'Command palette',
    webPreferences: { preload: path.join(__dirname, 'palette-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  paletteWin = w;
  w.setMenuBarVisibility(false);
  w.setAlwaysOnTop(true, 'screen-saver');
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.once('did-finish-load', () => { paletteLoaded = true; });
  w.on('blur', () => { if (Date.now() - paletteShownAt > 400) hidePaletteWindow(); }); // a click anywhere else closes it
  w.on('closed', () => { paletteWin = null; paletteLoaded = false; });
  w.loadFile(path.join(__dirname, 'renderer', 'palette.html'));
  return w;
}
function hidePaletteWindow() { if (paletteAlive() && paletteWin.isVisible()) paletteWin.hide(); }
function showPaletteWindow() {
  const w = ensurePaletteWindow();
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()); // the display that is active: the one the pointer is on
  const startH = Math.min(PAL_START_H, display.workArea.height);
  const at = Pure.palettePlacement(display.workArea, PAL_W, startH);
  w.setBounds({ x: at.x, y: at.y, width: PAL_W, height: startH });
  const go = () => { if (!paletteAlive()) return; paletteShownAt = Date.now(); w.show(); w.focus(); w.webContents.send('pal:show'); };
  if (paletteLoaded) go(); else w.webContents.once('did-finish-load', () => setTimeout(go, 50));
  mainJs('window.fx && fx.prepareSearch ? (fx.prepareSearch(), true) : false').catch(() => {}); // what the palette searches is loaded in the background
}
ipcMain.handle('pal:theme', async (e) => {
  if (!fromPalette(e)) return null;
  try {
    return await mainJs(`(() => {
      const names = new Set();
      for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules; } catch { continue; } for (const r of rules) { if (r.style) for (const n of r.style) if (n.startsWith('--')) names.add(n); } }
      for (const el of [document.documentElement, document.body]) for (const n of el.style) if (n.startsWith('--')) names.add(n);
      const cs = getComputedStyle(document.body), vars = {};
      names.forEach((n) => { vars[n] = cs.getPropertyValue(n).trim(); });
      return { htmlClass: document.documentElement.className, bodyClass: document.body.className, vars };
    })()`);
  } catch { return null; }
});
ipcMain.handle('pal:search', async (e, q) => {
  if (!fromPalette(e)) return [];
  try { const r = await mainJs(`(window.fx && fx.remoteSearch) ? fx.remoteSearch(${JSON.stringify(String(q || '').slice(0, 200))}) : []`); return Array.isArray(r) ? r : []; } catch { return []; }
});
ipcMain.handle('pal:run', async (e, i, typed) => {
  if (!fromPalette(e)) return false;
  hidePaletteWindow();
  if (!showMainWindow()) return false;
  await new Promise((r) => setTimeout(r, 120)); // (the window is up before the result opens its page)
  try { return !!(await mainJs(`(window.fx && fx.remoteRun) ? fx.remoteRun(${JSON.stringify(Number(i) || 0)}, ${JSON.stringify(String(typed || '').slice(0, 200))}) : false`)); } catch { return false; }
});
ipcMain.on('pal:close', (e) => { if (fromPalette(e)) hidePaletteWindow(); });
ipcMain.on('pal:resize', (e, h) => {
  if (!fromPalette(e) || !paletteWin.isVisible()) return;
  const b = paletteWin.getBounds(), wa = screen.getDisplayMatching(b).workArea;
  const height = Math.max(PAL_MIN_H, Math.min(PAL_MAX_H, Math.round(Number(h) || PAL_MIN_H), wa.y + wa.height - b.y));
  if (height !== b.height) paletteWin.setBounds({ x: b.x, y: b.y, width: PAL_W, height });
});
function onGlobalPalette() {
  if (paletteAlive() && paletteWin.isVisible()) { hidePaletteWindow(); return; } // the key again closes it
  const inFront = !!mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized() && mainWindow.isFocused();
  if (inFront) { mainWindow.webContents.send('palette:global'); return; } // in the app: its own palette, as with the in-app key
  // The palette window is not used on a Mac: it cannot appear over another app's full-screen space there, so it would be missing exactly when it is wanted.
  // The app comes forward with its own palette instead.
  if (process.platform !== 'darwin' && mainWindow && !mainWindow.isDestroyed()) { showPaletteWindow(); return; }
  if (showMainWindowHere()) { mainWindow.webContents.send('palette:global'); return; }
  createWindow(); // (a Mac keeps running with no window: the app opens, with its palette)
  if (mainWindow) mainWindow.webContents.once('did-finish-load', () => setTimeout(() => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('palette:global'); }, 800));
}
function applyGlobalShortcut() {
  const s = loadSettings();
  const wanted = s.globalPaletteOn === true ? Pure.toAccelerator(typeof s.globalPaletteKey === 'string' && s.globalPaletteKey ? s.globalPaletteKey : 'Mod+Shift+k') : null;
  if (globalAccel && globalAccel !== wanted) { try { globalShortcut.unregister(globalAccel); } catch { /* gone already */ } globalAccel = ''; }
  if (s.globalPaletteOn !== true) return { ok: true };
  if (!wanted) return { ok: false, error: 'That key can’t be used as a global key.' };
  if (globalAccel === wanted) return { ok: true };
  let ok = false;
  try { ok = globalShortcut.register(wanted, onGlobalPalette); } catch { ok = false; }
  if (!ok) return { ok: false, error: 'That key is already used by another app, or the system does not allow it. Choose another one.' };
  globalAccel = wanted;
  return { ok: true };
}
ipcMain.handle('shortcut:apply', (e) => (fromApp(e) ? applyGlobalShortcut() : { ok: false }));

// ---- Media keys ----
// Only while a video is closed with "keep playing" (the page says so with `media:active`), so the keys stay with other apps the rest of the time.
// Play/pause toggles it; next and previous move through the results of Find Video. Off with Settings › Videos › Media keys.
const MEDIA_KEYS = { MediaPlayPause: 'toggle', MediaNextTrack: 'next', MediaPreviousTrack: 'previous' };
let mediaRegistered = false;
ipcMain.handle('media:active', (e, on) => {
  if (!fromApp(e)) return false;
  const want = !!on && loadSettings().mediaKeys !== false;
  if (want === mediaRegistered) return true;
  for (const key of Object.keys(MEDIA_KEYS)) {
    try {
      if (want) globalShortcut.register(key, () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('media:key', MEDIA_KEYS[key]); });
      else globalShortcut.unregister(key);
    } catch { /* another app has the key: it stays with it */ }
  }
  mediaRegistered = want;
  return true;
});
app.on('will-quit', () => { try { globalShortcut.unregisterAll(); } catch { /* quitting anyway */ } });

ipcMain.handle('settings:get', async () => loadSettings());
ipcMain.handle('settings:set', async (_e, patch) => { const r = saveSettings(patch && typeof patch === 'object' ? patch : {}); refreshTrayMenu(); if (patch && patch.discordWebhook) refreshBot(); return r; });

// Recolours the native window buttons to match the current theme.
ipcMain.handle('window:setOverlay', async (_e, { color, symbolColor } = {}) => {
  if (!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(color || '') || !/^#[0-9a-f]{6}$/i.test(symbolColor || '')) return;
  saveSettings({ overlay: { color, symbolColor } });
  if (mainWindow && process.platform === 'win32' && mainWindow.setTitleBarOverlay) {
    mainWindow.setTitleBarOverlay({ color, symbolColor, height: barHeight() });
  }
});

// ---------------------------------------------------------------------------
// Nongs (Song File Hub) and Geometry Dash's song folder.
//  - The list of nongs is one file (nong-index.js), downloaded when a song menu is opened and kept in the user data folder.
//    When it is older than 12 hours the next song menu asks again with the saved ETag, so "nothing new" costs a tiny reply.
//  - "Download" saves a nong wherever the person chooses. "Download to GD" puts it in the game's song folder as <songID>.mp3
//    after saving the song that was there (gd-songs.js does the checks). Every request is written to the request log by miscFetch.
//  - The folder is the setting `gdSongsDir` (found automatically, or chosen by hand). It is not synced: it is a path on this computer.
// ---------------------------------------------------------------------------
const gdSongs = require('./gd-songs');
const modInstall = require('./mod-install');
const deathTracker = require('./death-tracker');
const { PreviewStream } = require('./preview-stream');
const nongIndex = require('./nong-index');
const NONG_FRESH_MS = 12 * 60 * 60 * 1000, NONG_MAX_BYTES = 150 * 1024 * 1024;
const nongFile = () => path.join(userDataDir(), 'nong-index.json');
const nongMetaFile = () => path.join(userDataDir(), 'nong-index-meta.json');
const gdBackupDir = () => path.join(userDataDir(), gdSongs.BACKUP_DIR_NAME);
let nongIdx = null, nongIdxAt = 0, nongLoading = null;
function readNongMeta() { try { const m = JSON.parse(fs.readFileSync(nongMetaFile(), 'utf8')); return m && typeof m === 'object' ? m : {}; } catch { return {}; } }
function loadNongIndex() {
  if (nongIdx && Date.now() - nongIdxAt < NONG_FRESH_MS) return Promise.resolve(nongIdx);
  if (nongLoading) return nongLoading;
  nongLoading = (async () => {
    const haveFile = fs.existsSync(nongFile());
    if (!nongIdx && haveFile) { try { nongIdx = nongIndex.buildIndex(JSON.parse(fs.readFileSync(nongFile(), 'utf8'))); } catch { nongIdx = null; } } // a saved copy is usable at once (and offline)
    const meta = readNongMeta();
    const headers = nongIdx && meta.etag ? { 'If-None-Match': meta.etag } : {};
    let res = null;
    try { res = await miscFetch(nongIndex.INDEX_URL, { headers, signal: AbortSignal.timeout(120000) }, 'Song File Hub nong list'); }
    catch (err) { if (!nongIdx) throw err; } // offline: the saved copy is used
    if (res && res.status === 200) {
      const text = await res.text();
      const idx = nongIndex.buildIndex(JSON.parse(text)); // throws before anything is saved if the file is not what is expected
      const tmp = nongFile() + '.tmp'; fs.writeFileSync(tmp, text); fs.renameSync(tmp, nongFile());
      writeJson(nongMetaFile(), { etag: res.headers.get('etag') || null, savedAt: Date.now() });
      nongIdx = idx;
    } else if (res && res.status !== 304 && !nongIdx) throw new Error(`Song File Hub list: HTTP ${res.status}`);
    nongIdxAt = Date.now();
    return nongIdx;
  })().finally(() => { nongLoading = null; });
  return nongLoading;
}
const jukebox = require('./jukebox');
const TAMPER_MODES = ['off', 'safe', 'risky'];
const tamperMode = () => { const m = loadSettings().gdTamper; return TAMPER_MODES.includes(m) ? m : 'off'; }; // "Off" until the person turns it on
const backupInfo = () => gdSongs.snapshotInfo(gdBackupDir());
const gdFolderInfo = () => {
  const saved = typeof loadSettings().gdSongsDir === 'string' ? loadSettings().gdSongsDir : '';
  let dir = saved, source = 'saved', check = saved ? gdSongs.inspectFolder(saved) : null;
  const extra = () => ({ tamper: tamperMode(), backup: backupInfo() });
  if (!check || !check.ok) { // nothing saved, or the saved folder is gone: look in the known place
    const found = gdSongs.detectFolder();
    if (found && !saved) { saveSettings({ gdSongsDir: found }); dir = found; source = 'detected'; check = gdSongs.inspectFolder(found); }
    else if (found) return { dir: saved, ok: false, reason: check ? check.reason : '', suggested: found, ...extra() };
  }
  const ok = !!(check && check.ok), jb = ok ? jukebox.inspect(dir) : { installed: false, ok: false, problems: [] };
  return { dir: dir || '', ok, source, hasSave: !!(check && check.hasSave), songs: check ? check.songs : 0, reason: check && !check.ok ? check.reason : '', jukebox: { installed: jb.installed, ok: jb.ok, problems: jb.problems }, ...extra() };
};
ipcMain.handle('gd:status', async () => gdFolderInfo());
ipcMain.handle('gd:detect', async () => {
  const found = gdSongs.detectFolder();
  if (!found) return { ...gdFolderInfo(), notFound: true };
  saveSettings({ gdSongsDir: found });
  return gdFolderInfo();
});
ipcMain.handle('gd:pick', async () => {
  const start = loadSettings().gdSongsDir || gdSongs.candidateFolders()[0] || app.getPath('home');
  const r = await dialog.showOpenDialog(mainWindow, { title: 'Choose Geometry Dash’s folder', defaultPath: start, properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return { ...gdFolderInfo(), canceled: true };
  const check = gdSongs.inspectFolder(r.filePaths[0]);
  if (!check.ok) return { ...gdFolderInfo(), rejected: check.reason };
  saveSettings({ gdSongsDir: r.filePaths[0] });
  return gdFolderInfo();
});
// Death Tracker (Geode mod elohmrow.death_tracker): read only, from the game's data folder (the saved one, then the known places). Nothing is requested online.
// Nothing of it works unless the mod is installed in the game that is found. Where the game is, is asked again every 30 seconds.
let dtGame = null, dtGameAt = 0;
const dtInspect = async () => {
  const { gdProgram, gdSongsDir } = loadSettings();
  if (!dtGame || Date.now() - dtGameAt > 30000) { dtGame = gdSongs.findGame({ saved: typeof gdProgram === 'string' ? gdProgram : '' }).catch(() => null); dtGameAt = Date.now(); }
  if (!deathTracker.modPresent((await dtGame)?.path)) return { installed: false, hasLevels: false, dir: '' };
  return deathTracker.inspect([typeof gdSongsDir === 'string' ? gdSongsDir : '', ...gdSongs.candidateFolders()]);
};
ipcMain.handle('dt:status', async () => {
  const i = await dtInspect();
  return { installed: i.installed, dir: i.dir, levels: i.installed && i.hasLevels ? deathTracker.listLevels(i.levelsDir) : [] };
});
ipcMain.handle('dt:level', async (_e, id) => { const i = await dtInspect(); return i.installed && i.hasLevels ? deathTracker.readLevel(i.levelsDir, id) : null; });
ipcMain.handle('gd:openFolder', async () => { const i = gdFolderInfo(); if (i.ok) shell.openPath(i.dir); return i.ok; });
// Is Geometry Dash running? true / false / null (unknown). And: start it, but only when it is not already running.
// It is started the way it is installed here (gdSongs.findGame): through Steam when Steam has it, otherwise its program is started
// directly. When the program cannot be found, the person chooses it once (setting gdProgram, a path on this computer: not synced).
const GD_STEAM_URL = `steam://rungameid/${gdSongs.STEAM_APP_ID}`; // Steam's launch address for Geometry Dash
function startGameProgram(file) {
  return new Promise((resolve) => {
    if (process.platform === 'darwin') { // an .app is opened by the system
      shell.openPath(file).then((err) => resolve(err ? { ok: false, error: 'Could not start Geometry Dash.' } : { ok: true, via: 'program' }), () => resolve({ ok: false, error: 'Could not start Geometry Dash.' }));
      return;
    }
    try {
      // started from its own folder (the game looks for its files there), apart from this app, so closing the app does not close the game
      const child = require('child_process').spawn(file, [], { cwd: path.dirname(file), detached: true, stdio: 'ignore' });
      child.once('error', () => resolve({ ok: false, error: 'Could not start Geometry Dash.' }));
      child.once('spawn', () => { child.unref(); resolve({ ok: true, via: 'program' }); });
    } catch { resolve({ ok: false, error: 'Could not start Geometry Dash.' }); }
  });
}
ipcMain.handle('gd:running', async () => gdSongs.gameRunning());
ipcMain.handle('gd:launch', async () => {
  try {
    if (await gdSongs.gameRunning() === true) return { ok: false, error: 'Geometry Dash is already running.' };
    const saved = typeof loadSettings().gdProgram === 'string' ? loadSettings().gdProgram : '';
    let found = await gdSongs.findGame({ saved });
    if (!found) { // nowhere it is usually installed: ask once, and remember the answer
      const mac = process.platform === 'darwin', name = gdSongs.GAME_PROGRAM_NAME[process.platform] || 'Geometry Dash';
      const r = await dialog.showOpenDialog(mainWindow, {
        title: `Choose Geometry Dash’s program (${name})`,
        properties: ['openFile'],
        filters: [mac ? { name: 'Geometry Dash', extensions: ['app'] } : { name: 'Geometry Dash', extensions: ['exe'] }],
      });
      if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true, error: 'Choose Geometry Dash’s program to start it.' };
      if (!gdSongs.isGameProgram(r.filePaths[0])) return { ok: false, error: `That is not Geometry Dash’s program. It is called ${name}.` };
      saveSettings({ gdProgram: r.filePaths[0] });
      found = { via: 'program', path: r.filePaths[0] };
    }
    if (found.via === 'steam') { await shell.openExternal(GD_STEAM_URL); return { ok: true, via: 'steam' }; }
    return await startGameProgram(found.path);
  } catch { return { ok: false, error: 'Could not start Geometry Dash.' }; }
});
// Quick Launch mod (Settings › Installs). See mod-install.js.
let modRel = null, modRelAt = 0, modBusy = false;
async function modRelease(force) {
  if (!force && modRel && Date.now() - modRelAt < 600000) return modRel;
  try {
    const res = await miscFetch(`https://api.github.com/repos/${modInstall.REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'AREDL-Desktop' } }, 'Checked the latest Quick Launch release');
    modRel = res.ok ? modInstall.parseRelease(await res.json()) : null;
  } catch { modRel = null; }
  modRelAt = Date.now();
  return modRel;
}
// the mods folder, or the reason nothing may be changed
async function modTarget() {
  if (tamperMode() === 'off') return { blocked: 'Geometry Dash file changes are turned off (Settings › Songs).' };
  const { gdProgram } = loadSettings();
  const found = await gdSongs.findGame({ saved: typeof gdProgram === 'string' ? gdProgram : '' });
  if (!found) return { blocked: 'Geometry Dash was not found.' };
  const dir = modInstall.modsDir(found.path);
  if (!fs.existsSync(dir)) return { blocked: 'Geode was not found. Install Geode and start the game once.' };
  return { dir };
}
const modClosed = async () => { if (await gdSongs.gameRunning() !== false) throw new Error('Close Geometry Dash first, then try again.'); };
ipcMain.handle('mod:status', async () => {
  try {
    const t = await modTarget();
    if (t.blocked) return { blocked: t.blocked, installed: false };
    const have = modInstall.inspect(t.dir), rel = await modRelease();
    return { installed: have.exists, latest: rel?.version || null, current: !!rel && have.sha === rel.sha };
  } catch (err) { return { blocked: err.message }; }
});
ipcMain.handle('mod:action', async (e, action) => {
  if (!['install', 'update', 'fix', 'uninstall'].includes(action)) return { ok: false, error: 'Invalid request.' };
  if (modBusy) return { ok: false, error: 'Another change is still running.' };
  modBusy = true;
  try {
    const t = await modTarget();
    if (t.blocked) throw new Error(t.blocked);
    await modClosed();
    const backupDir = path.join(app.getPath('userData'), 'quicklaunch-backup');
    if (action === 'uninstall') { modInstall.remove(t.dir, backupDir); return { ok: true }; }
    if (action === 'install' && modInstall.inspect(t.dir).exists) return { ok: false, error: 'Quick Launch is already installed. Nothing was changed.' };
    const rel = await modRelease(true);
    if (!rel) throw new Error('The latest release could not be read from GitHub.');
    const res = await miscFetch(rel.url, { signal: AbortSignal.timeout(180000) }, `Downloaded Quick Launch ${rel.version}`);
    if (!res.ok) throw new Error('The download failed. Nothing was changed.');
    const parts = []; let got = 0;
    for await (const chunk of res.body) {
      got += chunk.length;
      if (got > rel.size) throw new Error('The download did not match the release. Nothing was changed.');
      parts.push(chunk);
      if (!e.sender.isDestroyed()) e.sender.send('mod:progress', Math.round(got / rel.size * 100));
    }
    await modClosed(); // it may have been started during the download
    modInstall.write(t.dir, Buffer.concat(parts), rel, backupDir);
    return { ok: true };
  } catch (err) { return { ok: false, error: err.code ? `The file could not be changed (${err.code}).` : err.message }; }
  finally { modBusy = false; }
});
// The Open buttons on level and profile pages: start the game with something for Quick Launch to show
const gdFound = () => { const { gdProgram } = loadSettings(); return gdSongs.findGame({ saved: typeof gdProgram === 'string' ? gdProgram : '' }); };
const modPresent = (found) => { try { return !!found && modInstall.inspect(modInstall.modsDir(found.path)).exists; } catch { return false; } };
ipcMain.handle('mod:installed', async () => { try { return modPresent(await gdFound()); } catch { return false; } });
async function gdAccountId(names) {
  for (const name of [...new Set(names.filter(n => typeof n === 'string' && n.trim() && n.length <= 40))].slice(0, 2)) {
    const res = await miscFetch('https://www.boomlings.com/database/getGJUsers20.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': '' },
      body: new URLSearchParams({ str: name, secret: 'Wmfd2893gb7' }).toString(),
      signal: AbortSignal.timeout(8000),
    }, 'Looked up a player on the game server');
    const id = res.ok && modInstall.parseAccountId((await res.text()).trim(), name);
    if (id) return id;
  }
  return null;
}
const spawnGame = (file, args) => new Promise((resolve) => {
  const child = require('child_process').spawn(file, args, { cwd: path.dirname(file), detached: true, stdio: 'ignore' });
  child.once('error', () => resolve({ ok: false, error: 'Could not start Geometry Dash.' }));
  child.once('spawn', () => { child.unref(); resolve({ ok: true }); });
});
ipcMain.handle('mod:open', async (_e, req) => {
  try {
    const found = await gdFound();
    if (!modPresent(found)) return { ok: false, error: 'Install Quick Launch first (Settings › Installs).' };
    const running = await gdSongs.gameRunning() === true;
    if (running && tamperMode() === 'off') return { ok: false, error: 'To open while the game runs, set Geometry Dash file changes to Safe or Risky (Settings › Songs).' };
    let { kind, id } = req || {};
    if (kind === 'profile') {
      id = await gdAccountId(Array.isArray(req.names) ? req.names : []);
      if (!id) return { ok: false, error: 'No Geometry Dash account with this player’s name was found.' };
    }
    const arg = modInstall.launchArg(kind, id);
    if (!arg) return { ok: false, error: 'This cannot be opened in Geometry Dash.' };
    if (running) {
      if (await modInstall.sendRequest(modInstall.modsDir(found.path), kind, id)) return { ok: true, sent: true };
      return { ok: false, error: 'The game did not respond. Update Quick Launch in Settings › Installs, restart Geometry Dash and try again.' };
    }
    if (found.via === 'steam') {
      const steam = process.platform === 'win32' ? await gdSongs.steamRegistryPath() : '';
      const exe = steam && path.join(steam, 'steam.exe');
      if (exe && fs.existsSync(exe)) return await spawnGame(exe, ['-applaunch', String(gdSongs.STEAM_APP_ID), arg]);
      await shell.openExternal(`steam://run/${gdSongs.STEAM_APP_ID}//${arg}/`); // Steam asks before using the argument
      return { ok: true };
    }
    if (process.platform === 'darwin') {
      return await new Promise((resolve) => require('child_process').execFile('open', ['-a', found.path, '--args', arg], (err) => resolve(err ? { ok: false, error: 'Could not start Geometry Dash.' } : { ok: true })));
    }
    return await spawnGame(found.path, [arg]);
  } catch { return { ok: false, error: 'Could not start Geometry Dash.' }; }
});
// Reading Jukebox is allowed at every level. { installed, ok, problems, hasSong, songOk, songProblems, original, active, hosted }
ipcMain.handle('jukebox:song', async (_e, songId) => {
  try {
    const i = gdFolderInfo();
    if (!i.ok) return { installed: false };
    const j = jukebox.inspect(i.dir);
    if (!j.installed) return { installed: false };
    const r = jukebox.readSong(i.dir, songId);
    return { installed: true, ok: j.ok, problems: j.problems, hasSong: r.exists, songOk: r.ok, songProblems: r.problems, ...(r.ok ? jukebox.summarize(i.dir, r.data) : {}) };
  } catch (err) { return { installed: false, error: err.message }; }
});
// Puts the files back the way they were before the latest change this app made.
ipcMain.handle('gd:undo', async () => {
  try {
    if (tamperMode() === 'off') return { ok: false, error: 'Changes to Geometry Dash files are turned off in Settings.' };
    const i = gdFolderInfo();
    if (!i.ok) return { ok: false, error: i.reason || 'Geometry Dash’s folder is not set.' };
    if (await gdSongs.gameRunning() === true) return { ok: false, error: 'Close Geometry Dash first, then try again.' };
    return { ok: true, ...gdSongs.restoreSnapshot({ backupDir: gdBackupDir(), roots: [i.dir] }) };
  } catch (err) { return { ok: false, error: err.message }; }
});
// Risky only: choose which entry Jukebox uses for a song (the original, or a nong it already has).
ipcMain.handle('jukebox:select', async (_e, songId, uniqueId) => {
  try {
    if (tamperMode() !== 'risky') return { ok: false, error: 'Changing Jukebox needs “Risky” in Settings › Geometry Dash file changes.' };
    if (typeof uniqueId !== 'string' || uniqueId.length > 100) return { ok: false, error: 'Invalid request.' };
    const i = gdFolderInfo();
    if (!i.ok) return { ok: false, error: i.reason || 'Geometry Dash’s folder is not set.' };
    if (await gdSongs.gameRunning() === true) return { ok: false, error: 'Close Geometry Dash first, then try again.' };
    jukebox.selectEntry({ gdDir: i.dir, songId, uniqueId, backupDir: gdBackupDir(), label: 'Changed the selected song in Jukebox' });
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message }; }
});
// Risky only: remove a nong Jukebox already has for a song (its entry, and its file when no other song uses it).
ipcMain.handle('jukebox:delete', async (_e, songId, uniqueId, name) => {
  try {
    if (tamperMode() !== 'risky') return { ok: false, error: 'Deleting from Jukebox needs “Risky” in Settings › Geometry Dash file changes.' };
    if (typeof uniqueId !== 'string' || uniqueId.length > 100) return { ok: false, error: 'Invalid request.' };
    const i = gdFolderInfo();
    if (!i.ok) return { ok: false, error: i.reason || 'Geometry Dash’s folder is not set.' };
    if (await gdSongs.gameRunning() === true) return { ok: false, error: 'Close Geometry Dash first, then try again.' };
    const label = `Deleted “${String(typeof name === 'string' ? name : '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120) || 'a nong'}” from Jukebox`;
    return { ok: true, ...jukebox.removeNong({ gdDir: i.dir, songId, uniqueId, backupDir: gdBackupDir(), label }) };
  } catch (err) { return { ok: false, error: err.message }; }
});
ipcMain.handle('nong:lookup', async (_e, songId, levelId) => {
  try {
    const sid = Number.isInteger(songId) ? songId : null, lid = Number.isInteger(levelId) ? levelId : null;
    if (sid == null && lid == null) return { ok: false, error: 'No song.' };
    const idx = await loadNongIndex();
    return { ok: true, ...nongIndex.lookup(idx, sid, lid), updated: idx.updated, indexCount: idx.count };
  } catch (err) { return { ok: false, error: err.message || 'Could not load the nong list.' }; }
});
// Downloads one nong from Song File Hub into memory (logged in Settings › Other requests as `what`). { buf, kind } or { error }.
async function downloadNongBuffer(entry, what) {
  const res = await miscFetch(entry.url, { signal: AbortSignal.timeout(180000) }, `Song File Hub nong download (${what})`);
  if (!res.ok) return { error: `Song File Hub answered HTTP ${res.status}.` };
  const len = Number(res.headers.get('content-length'));
  if (Number.isFinite(len) && len > NONG_MAX_BYTES) return { error: 'The file is larger than 150 MB, so it was not downloaded.' };
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length || buf.length > NONG_MAX_BYTES) return { error: 'The download was empty or too large.' };
  const kind = gdSongs.audioKind(buf);
  if (!kind) return { error: 'Song File Hub did not send an audio file, so nothing was saved.' };
  return { buf, kind };
}

// Listening to a nong: it is downloaded to a temporary file, played by the app itself (never through Geometry Dash or Jukebox), and the file
// is deleted as soon as the playback stops (nong:preview-end). Every file is also removed when the app quits, and any left over from an
// earlier run when it starts. The file is played WHILE it downloads (preview-stream.js): the page is told as soon as the first part is on disk.
const PREVIEW_PREFIX = 'aredl-preview-';
const PREVIEW_HEAD_START = 64 * 1024; // how much is on disk before the player is started (a few seconds of a normal song)
const previews = new Map(); // id -> file: downloaded to be listened to and not deleted yet
const previewStreams = new Map(); // id -> PreviewStream (the download and what the player is handed)
async function removePreviewFile(file) { // the player may still hold the file for a moment, so a failed delete is tried again
  for (let i = 0; i < 8; i++) {
    try { fs.unlinkSync(file); return true; } catch (e) { if (e.code === 'ENOENT') return true; await new Promise(r => setTimeout(r, 250)); }
  }
  return false;
}
try { for (const f of fs.readdirSync(app.getPath('temp'))) if (f.startsWith(PREVIEW_PREFIX)) { try { fs.unlinkSync(path.join(app.getPath('temp'), f)); } catch { /* in use */ } } } catch { /* no temp folder to look in */ }
app.on('will-quit', () => { for (const st of previewStreams.values()) st.abort(); previewStreams.clear(); for (const f of previews.values()) { try { fs.unlinkSync(f); } catch { /* already gone */ } } previews.clear(); });
// The page is served from http://127.0.0.1, so it cannot open a file:// address: the player gets the file from the local server instead (only a file
// downloaded for listening, by its random id; ranges are answered so the player can seek, and what has not arrived yet is waited for).
const PREVIEW_TYPES = { mp3: 'audio/mpeg', ogg: 'audio/ogg', flac: 'audio/flac', wav: 'audio/wav', m4a: 'audio/mp4' };
function servePreview(req, res, id) {
  const stream = /^[0-9a-f]{16}$/.test(id) ? previewStreams.get(id) : null;
  if (!stream) { res.writeHead(404); res.end(); return; }
  stream.serve(req, res);
}
// Starts listening to a download that was answered (`res`, already logged): the first bytes decide whether it is audio, the rest is written to a
// temporary file while it arrives, and this answers { ok, id, url } as soon as PREVIEW_HEAD_START is on disk. `fetchRange(start, end)` asks the
// origin for one range (logged by the caller's wording) for a player that jumps ahead of the download. A download without a known length is
// answered when it is complete, as before.
async function openPreviewStream(res, controller, { notAudio, fetchRange }) {
  const len = Number(res.headers.get('content-length')), encoded = res.headers.get('content-encoding');
  const total = Number.isFinite(len) && len > 0 && (!encoded || encoded === 'identity') ? len : null;
  if (total != null && total > NONG_MAX_BYTES) { controller.abort(); return { ok: false, error: 'The file is larger than 150 MB, so it was not downloaded.' }; }
  if (!res.body) return { ok: false, error: 'The download was empty or too large.' };
  const reader = res.body.getReader();
  let head = Buffer.alloc(0);
  while (head.length < 16) { // enough to tell what kind of file it is
    const { done, value } = await reader.read();
    if (done) break;
    head = Buffer.concat([head, Buffer.from(value)]);
  }
  if (!head.length) return { ok: false, error: 'The download was empty or too large.' };
  const kind = gdSongs.audioKind(head);
  if (!kind) { controller.abort(); try { await reader.cancel(); } catch { /* already over */ } return { ok: false, error: notAudio }; }
  const id = require('crypto').randomBytes(8).toString('hex'), file = path.join(app.getPath('temp'), `${PREVIEW_PREFIX}${id}.${kind}`);
  const stream = new PreviewStream({
    file, total, contentType: PREVIEW_TYPES[kind], maxBytes: NONG_MAX_BYTES,
    fetchRange: total != null ? fetchRange : null,
    onProgress: (p) => sendToMain('nong:preview-progress', { id, ...p }), // (the seek bar shows how much has downloaded)
  });
  previews.set(id, file); previewStreams.set(id, stream);
  stream.start(reader, head, controller);
  const ok = await stream.ready(total != null ? Math.min(total, PREVIEW_HEAD_START) : Infinity, total != null ? 20000 : 0);
  if (!ok) {
    const why = stream.failed || (stream.aborted ? 'The download was stopped.' : 'The download was too slow to start.');
    stream.abort(); await stream.running; previewStreams.delete(id);
    if (await removePreviewFile(file)) previews.delete(id);
    return { ok: false, error: why };
  }
  return { ok: true, id, url: `http://127.0.0.1:${localServerPort}/_preview/${id}`, total };
}
// The signal of a listening download: it can be stopped from outside, and gives up after 3 minutes like the other downloads.
function previewAbort() { const controller = new AbortController(); return { controller, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(180000)]) }; }
ipcMain.handle('nong:preview', async (_e, key) => {
  try {
    if (typeof key !== 'string' || key.length > 100) return { ok: false, error: 'Invalid request.' };
    const idx = await loadNongIndex(), entry = idx.byKey.get(key);
    if (!entry || !nongIndex.isDownloadUrl(entry.url)) return { ok: false, error: 'That nong is not in the list any more.' };
    const { controller, signal } = previewAbort();
    const res = await miscFetch(entry.url, { signal }, 'Song File Hub nong download (to listen to it)');
    if (!res.ok) { controller.abort(); return { ok: false, error: `Song File Hub answered HTTP ${res.status}.` }; }
    return await openPreviewStream(res, controller, {
      notAudio: 'Song File Hub did not send an audio file, so nothing was saved.',
      fetchRange: async (start, end) => { // the player jumped ahead of the download (a seek): only that part is asked for
        const r = await miscFetch(entry.url, { headers: { Range: `bytes=${start}-${end}` }, signal: AbortSignal.timeout(30000) }, 'Song File Hub nong download (to listen to it, skipping ahead)');
        if (r.status === 206 && Number(r.headers.get('content-length')) === end - start + 1) return r;
        try { await r.body.cancel(); } catch { /* nothing to cancel */ }
        return null;
      },
    });
  } catch (err) { return { ok: false, error: err.message || 'The download failed.' }; }
});
// Listening to the ORIGINAL song of a song menu (the Original row): the game server's record of the song has the link of its file. The record is
// asked for, then the file is downloaded to a temporary file and played the way a nong is (see nong:preview); both requests are logged.
ipcMain.handle('song:preview', async (_e, rawId) => {
  try {
    const songId = Number(rawId);
    if (!Number.isInteger(songId) || songId < 1 || songId > 9999999) return { ok: false, error: 'This song has no file to listen to.' };
    const info = await miscFetch('https://www.boomlings.com/database/getGJSongInfo.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': '' },
      body: `songID=${songId}&secret=Wmfd2893gb7`,
      signal: AbortSignal.timeout(8000),
    }, `Looked up song ${songId} on the game server (to listen to it)`, (t) => (Pure.gdSongLink(t) ? 'Received: the link of the song file' : `Received: no link (reply “${String(t).trim().slice(0, 40)}”)`));
    const link = info.ok ? Pure.gdSongLink(await info.text()) : null;
    if (!link) return { ok: false, error: 'The game server has no file for this song.' };
    const { controller, signal } = previewAbort();
    const res = await miscFetch(link, { signal }, `Original song download (song ${songId}, to listen to it)`);
    if (!res.ok) { controller.abort(); return { ok: false, error: `The song’s file could not be downloaded (HTTP ${res.status}).` }; }
    return await openPreviewStream(res, controller, {
      notAudio: 'The song’s link did not give an audio file.',
      fetchRange: async (start, end) => { // the player jumped ahead of the download (a seek): only that part is asked for
        const r = await miscFetch(link, { headers: { Range: `bytes=${start}-${end}` }, signal: AbortSignal.timeout(30000) }, `Original song download (song ${songId}, to listen to it, skipping ahead)`);
        if (r.status === 206 && Number(r.headers.get('content-length')) === end - start + 1) return r;
        try { await r.body.cancel(); } catch { /* nothing to cancel */ }
        return null;
      },
    });
  } catch (err) { return { ok: false, error: err.message || 'The download failed.' }; }
});
// Saving the original song of a song menu as a file the person chooses
ipcMain.handle('song:download', async (_e, rawId, name) => {
  try {
    const songId = Number(rawId);
    if (!gdSongs.isSongId(songId)) return { ok: false, error: 'This song has no file to download.' };
    const base = gdSongs.safeFileName(typeof name === 'string' && name ? name.slice(0, 150) : `Song ${songId}`);
    const r = await dialog.showSaveDialog(mainWindow, { title: 'Save song', defaultPath: path.join(app.getPath('downloads'), `${base}.mp3`), filters: [{ name: 'Audio', extensions: ['mp3', 'ogg'] }, { name: 'All files', extensions: ['*'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    const info = await miscFetch('https://www.boomlings.com/database/getGJSongInfo.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': '' },
      body: `songID=${songId}&secret=Wmfd2893gb7`,
      signal: AbortSignal.timeout(8000),
    }, `Looked up song ${songId} on the game server (to download it)`, (t) => (Pure.gdSongLink(t) ? 'Received: the link of the song file' : 'Received: no link'));
    const link = info.ok ? Pure.gdSongLink(await info.text()) : null;
    if (!link) return { ok: false, error: 'The game server has no file for this song.' };
    const res = await miscFetch(link, { signal: AbortSignal.timeout(180000) }, `Original song download (song ${songId}, to a file)`);
    if (!res.ok) return { ok: false, error: `The song’s file could not be downloaded (HTTP ${res.status}).` };
    if (Number(res.headers.get('content-length')) > NONG_MAX_BYTES) return { ok: false, error: 'The file is too large.' };
    const buf = Buffer.from(await res.arrayBuffer()), kind = buf.length <= NONG_MAX_BYTES && gdSongs.audioKind(buf);
    if (!kind) return { ok: false, error: 'The song’s link did not give an audio file.' };
    fs.writeFileSync(kind === 'mp3' ? r.filePath : r.filePath.replace(/\.mp3$/i, `.${kind}`), buf);
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message || 'The download failed.' }; }
});
ipcMain.handle('nong:preview-end', async (_e, id) => {
  const file = typeof id === 'string' ? previews.get(id) : null;
  const stream = typeof id === 'string' ? previewStreams.get(id) : null;
  if (stream) { stream.abort(); await stream.running; previewStreams.delete(id); } // (stops the download and lets go of the file, so it can be deleted)
  if (file && await removePreviewFile(file)) previews.delete(id);
  return { ok: true };
});

// mode 'file': save wherever the person picks. mode 'gd': into the game's song folder as <songId>.mp3.
ipcMain.handle('nong:download', async (_e, req) => {
  let tmp = null;
  try {
    const { key, mode } = req || {}, songId = req && req.songId;
    if (typeof key !== 'string' || key.length > 100 || (mode !== 'file' && mode !== 'gd')) return { ok: false, error: 'Invalid request.' };
    const idx = await loadNongIndex(), entry = idx.byKey.get(key);
    if (!entry || !nongIndex.isDownloadUrl(entry.url)) return { ok: false, error: 'That nong is not in the list any more.' };
    let dest = null, gd = null;
    let viaJukebox = false;
    if (mode === 'gd') {
      const level = tamperMode();
      if (level === 'off') return { ok: false, error: 'Changes to Geometry Dash files are turned off. Choose Safe or Risky in Settings › Songs.' };
      if (!gdSongs.isSongId(songId)) return { ok: false, error: 'This song is not one the game downloads from Newgrounds, so it cannot be replaced.' };
      gd = gdFolderInfo();
      if (!gd.ok) return { ok: false, error: gd.reason || 'Set Geometry Dash’s folder in Settings first.' };
      if (await gdSongs.gameRunning() === true) return { ok: false, error: 'Close Geometry Dash first, then try again.' };
      viaJukebox = level === 'risky' && !!(gd.jukebox && gd.jukebox.installed); // Risky with Jukebox: go through Jukebox, never around it
      if (viaJukebox) { const j = jukebox.inspect(gd.dir), r = jukebox.readSong(gd.dir, songId); if (!j.ok || (r.exists && !r.ok)) return { ok: false, error: !j.ok ? `Jukebox’s folder is not the way this app expects (${j.problems[0]}), so nothing was changed.` : `Jukebox’s file for this song is not the way this app expects (${r.problems[0]}), so nothing was changed.` }; } // a song Jukebox has not seen yet is fine: its entry is made below
    } else {
      const base = gdSongs.safeFileName(`${entry.artist ? entry.artist + ' - ' : ''}${entry.name}`);
      const r = await dialog.showSaveDialog(mainWindow, { title: 'Save nong', defaultPath: path.join(app.getPath('downloads'), `${base}.mp3`), filters: [{ name: 'Audio', extensions: ['mp3', 'ogg', 'wav', 'flac', 'm4a'] }, { name: 'All files', extensions: ['*'] }] });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      dest = r.filePath;
    }
    const dl = await downloadNongBuffer(entry, mode === 'gd' ? 'to Geometry Dash' : 'to a file');
    if (dl.error) return { ok: false, error: dl.error };
    const { buf, kind } = dl;
    if (mode === 'file') {
      if (kind !== 'mp3' && /\.mp3$/i.test(dest)) dest = dest.replace(/\.mp3$/i, `.${kind}`);
      fs.writeFileSync(dest, buf);
      return { ok: true, path: dest, kind };
    }
    if (kind !== 'mp3') return { ok: false, error: `This nong is a .${kind} file. Geometry Dash only reads Newgrounds songs as mp3, so it was not put in the game folder. Use Download instead.` };
    tmp = path.join(app.getPath('temp'), `aredl-nong-${Date.now()}.mp3`);
    fs.writeFileSync(tmp, buf);
    const label = `${entry.artist ? entry.artist + ' - ' : ''}${entry.name}`;
    if (viaJukebox) {
      jukebox.installNong({ gdDir: gd.dir, songId, nong: { key, name: entry.name, artist: entry.artist, url: entry.url, offset: entry.offset, indexId: idx.id }, srcFile: tmp, backupDir: gdBackupDir(), label, create: { name: req.songInfo && req.songInfo.name, artist: req.songInfo && req.songInfo.artist } });
      return { ok: true, via: 'jukebox', kind };
    }
    const out = gdSongs.installSong({ dir: gd.dir, id: songId, srcFile: tmp, backupDir: gdBackupDir(), label });
    return { ok: true, via: 'file', replaced: out.replaced, target: out.target, kind };
  } catch (err) { return { ok: false, error: err.message || 'The download failed.' }; }
  finally { if (tmp) { try { fs.unlinkSync(tmp); } catch { /* already gone */ } } }
});

// ---------------------------------------------------------------------------
// Level data kept on this computer. Every per-level request (details, creators, history, packs, custom copies, records, the game server's details)
// goes through levelCached(): a saved answer that is not too old is returned without asking again, and everything that is asked is logged as always
// (apiFetch / miscFetch). One file per kind in the user data folder. Settings: levelCache (on unless switched off), levelCacheDays (0 = never expires).
// ---------------------------------------------------------------------------
const LEVEL_KINDS = ['detail', 'creators', 'history', 'packs', 'copies', 'records', 'gd'];
const levelStore = {}; // kind -> { items: Map(key -> { t, v }), loaded, dirty, timer }
const levelStoreFile = (kind) => path.join(app.getPath('userData'), `level-data-${kind}.json`);
function lsOf(kind) {
  const s = levelStore[kind] || (levelStore[kind] = { items: new Map(), loaded: false, dirty: false, timer: null });
  if (!s.loaded) {
    s.loaded = true;
    try {
      const j = JSON.parse(fs.readFileSync(levelStoreFile(kind), 'utf8'));
      // (answers far past their expiry are dropped as they are read: an old one is only kept as a fallback for a failed request, and the file never grew smaller before)
      const days = loadSettings().levelCacheDays === undefined ? 7 : Number(loadSettings().levelCacheDays), oldest = days > 0 ? Date.now() - Math.max(days * 5, 30) * 86400000 : 0;
      for (const [k, v] of Object.entries((j && j.items) || {})) if (v && typeof v.t === 'number' && 'v' in v && v.t >= oldest) s.items.set(k, v);
    } catch { /* nothing saved yet */ }
  }
  return s;
}
function lsWrite(kind, sync) {
  const s = lsOf(kind);
  s.dirty = false;
  const file = levelStoreFile(kind), tmp = `${file}.tmp`, text = JSON.stringify({ v: 1, items: Object.fromEntries(s.items) });
  if (sync) { try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); } catch { /* it is only a cache */ } return; }
  fs.promises.writeFile(tmp, text).then(() => fs.promises.rename(tmp, file)).catch(() => {});
}
function lsDirty(kind) { // written a few seconds after the last change, so a burst of answers is one write
  const s = lsOf(kind); s.dirty = true;
  // (the whole file is written each time, so while thousands of levels are being downloaded it waits longer between writes)
  if (!s.timer) s.timer = setTimeout(() => { s.timer = null; if (s.dirty) lsWrite(kind, false); }, levelDl.running ? 20000 : 3000);
}
function lsFlushAll() { for (const k of Object.keys(levelStore)) { const s = levelStore[k]; if (s.timer) { clearTimeout(s.timer); s.timer = null; } if (s.dirty) lsWrite(k, true); } }
app.on('will-quit', lsFlushAll);

let levelNetCount = 0; // how many answers had to be asked for (the background download paces itself by this)
// kind, list mode, the id used in the request, an optional extra (a records page), and the function that really asks.
// opts: force = ask again whatever is saved; staleOk = (default) give an old saved answer if asking fails.
async function levelCached(kind, mode, id, extra, fetcher, opts = {}) {
  const st = loadSettings();
  if (st.levelCache === false) { levelNetCount++; return fetcher(); }
  const store = lsOf(kind);
  const key = `${loadApiKey() ? 'k' : 'n'}:${mode === 'platformer' ? 'p' : 'c'}:${id}${extra == null ? '' : `:${extra}`}`; // (signed in or not: what the API returns can differ)
  const hit = store.items.get(key);
  const days = st.levelCacheDays === undefined ? 7 : Number(st.levelCacheDays);
  if (hit && !opts.force && (!opts.valid || opts.valid(hit.v)) && (!(days > 0) || Date.now() - hit.t < days * 86400000)) return hit.v;
  if (hit && opts.force && opts.maxAgeMs && Date.now() - hit.t < opts.maxAgeMs && (!opts.valid || opts.valid(hit.v))) return hit.v; // (asked again a moment ago: no need to ask twice)
  levelNetCount++;
  try {
    const v = await fetcher();
    store.items.set(key, { t: Date.now(), v }); lsDirty(kind);
    return v;
  } catch (err) {
    if (hit && opts.staleOk !== false) return hit.v;
    throw err;
  }
}
const LEVEL_LOADERS = {
  detail: (mode, id, o) => levelCached('detail', mode, id, null, () => apiFetch(ENDPOINTS.levelDetail(id, mode)), o),
  creators: (mode, id, o) => levelCached('creators', mode, id, null, () => apiFetch(ENDPOINTS.levelCreators(id, mode)), o),
  history: (mode, id, o) => levelCached('history', mode, id, null, () => apiFetch(ENDPOINTS.levelHistory(id, mode)), o),
  packs: (mode, id, o) => levelCached('packs', mode, id, null, () => apiFetch(ENDPOINTS.levelPacks(encodeURIComponent(id), mode)), o),
  copies: (mode, id, o) => {
    const sid = String(id == null ? '' : id);
    if (!/^[\w-]{1,64}$/.test(sid)) throw new Error('Invalid level');
    return levelCached('copies', mode, sid, null, () => apiFetch(ENDPOINTS.customCopies(encodeURIComponent(sid), mode)), o);
  },
  recordsPage: (mode, id, page, o) => levelCached('records', mode, id, page || 1, () => apiFetch(ENDPOINTS.levelRecords(id, page || 1, mode)), o),
  gd: (gdId, o) => levelCached('gd', 'classic', gdId, null, () => fetchGdLevel(gdId), { ...o, valid: (v) => v && v.v >= 2 }), // (a reply saved before coins, versions and the rest were read is asked for again)
};
// forgets everything saved about levels (by any id the app uses for them), so the next look asks again
function levelForget(ids) {
  const want = new Set((Array.isArray(ids) ? ids : []).map(String).filter(Boolean).slice(0, 200));
  let n = 0;
  if (!want.size) return 0;
  for (const kind of LEVEL_KINDS) {
    const s = lsOf(kind);
    for (const key of [...s.items.keys()]) if (want.has(key.split(':')[2])) { s.items.delete(key); n++; s.dirty = true; }
    if (s.dirty) lsDirty(kind);
  }
  for (const gid of want) { const g = Number(gid); if (Number.isInteger(g)) gdLevelCache.delete(g); }
  return n;
}
function levelCacheInfo() {
  let items = 0, bytes = 0;
  const kinds = {};
  for (const kind of LEVEL_KINDS) {
    const s = lsOf(kind); kinds[kind] = s.items.size; items += s.items.size;
    try { bytes += fs.statSync(levelStoreFile(kind)).size; } catch { /* not written yet */ }
  }
  return { items, bytes, kinds };
}

// The background download of every level's data: one level at a time, the chosen kinds, slowly (so the API's limit is never the problem).
const levelDl = { running: false, stop: false, done: 0, total: 0, errors: 0, kinds: [], message: '', startedAt: 0, etaSecs: null };
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
let levelDlSentAt = 0;
function levelDlSend(force) {
  const now = Date.now();
  if (!force && now - levelDlSentAt < 300) return;
  levelDlSentAt = now;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('levelDl:progress', { ...levelDl });
}
async function levelDlRun(list, kinds) {
  Object.assign(levelDl, { running: true, stop: false, done: 0, total: list.length, errors: 0, kinds, message: '', startedAt: Date.now(), etaSecs: null });
  levelDlSend(true);
  let failsInARow = 0, pauses = 0;
  // time left: a moving average of the time one level takes (levels already saved are quick, ones that are asked for are slow, so a plain average would be wrong for a long time), without the waits for a rate limit
  let pausedMs = 0, avgMs = 0, lastTick = Date.now();
  const once = async (fn) => { // one request; a rate limit waits and tries again
    for (let attempt = 0; ; attempt++) {
      try { const r = await fn(); failsInARow = 0; return r; }
      catch (err) {
        if (err && err.status === 404) return null; // this level has no such data
        if (err && err.status === 429 && attempt < 2 && !levelDl.stop) { pauses++; levelDl.message = 'The API asked for a pause; waiting a little…'; levelDlSend(true); const w = 30000 * (attempt + 1); pausedMs += w; await sleepMs(w); continue; }
        levelDl.errors++; failsInARow++;
        return null;
      }
    }
  };
  for (const l of list) {
    if (levelDl.stop || failsInARow >= 8 || pauses >= 6) break;
    levelDl.message = '';
    const before = levelNetCount, o = { staleOk: false };
    for (const kind of kinds) {
      if (levelDl.stop) break;
      if (kind === 'gd') { if (l.gd > 0 && loadSettings().gdDetails !== false) await once(() => LEVEL_LOADERS.gd(l.gd, o)); } // (nothing is asked of the game server while GD level details are off)
      else if (kind === 'records') {
        for (let page = 1; page <= 50 && !levelDl.stop; page++) {
          const data = await once(() => LEVEL_LOADERS.recordsPage(l.mode, l.id, page, o));
          const items = Array.isArray(data) ? data : (data && (data.data || data.records || data.items)) || [];
          if (items.length < 100) break; // a short page is the last one
        }
      } else await once(() => LEVEL_LOADERS[kind](l.mode, l.id, o));
    }
    levelDl.done++;
    if (levelNetCount > before) await sleepMs(350); // only levels that had to be asked for are slowed down
    const tick = Date.now(), took = Math.max(0, tick - lastTick - pausedMs);
    lastTick = tick; pausedMs = 0;
    avgMs = levelDl.done === 1 ? took : avgMs * 0.94 + took * 0.06;
    levelDl.etaSecs = levelDl.done >= 3 && tick - levelDl.startedAt >= 3000 ? Math.round(((levelDl.total - levelDl.done) * avgMs) / 1000) : null;
    levelDlSend(false);
  }
  levelDl.etaSecs = null;
  levelDl.running = false;
  levelDl.message = failsInARow >= 8 ? 'Stopped: the requests kept failing.' : pauses >= 6 ? 'Stopped: the API kept asking for a pause. Try again later.' : levelDl.stop ? 'Stopped.' : '';
  levelDlSend(true);
}
ipcMain.handle('levelCache:info', (e) => (fromApp(e) ? levelCacheInfo() : null));
ipcMain.handle('levelCache:clear', (e) => {
  if (!fromApp(e)) return false;
  for (const kind of LEVEL_KINDS) { const s = lsOf(kind); s.items.clear(); s.dirty = false; if (s.timer) { clearTimeout(s.timer); s.timer = null; } try { fs.unlinkSync(levelStoreFile(kind)); } catch { /* nothing saved */ } }
  gdLevelCache.clear();
  return true;
});
ipcMain.handle('levelCache:forget', (e, ids) => (fromApp(e) ? levelForget(ids) : 0));
ipcMain.handle('levelDl:start', (e, payload) => {
  if (!fromApp(e)) return { ok: false, error: 'Not allowed' };
  if (levelDl.running) return { ok: false, error: 'It is already running' };
  if (loadSettings().levelCache === false) return { ok: false, error: 'Turn on “Keep level data” first' };
  const kinds = LEVEL_KINDS.filter((k) => payload && payload.kinds && payload.kinds[k] === true);
  const list = ((payload && payload.levels) || []).slice(0, 6000)
    .filter((l) => l && /^[\w-]{1,64}$/.test(String(l.id)) && (l.mode === 'classic' || l.mode === 'platformer'))
    .map((l) => ({ id: String(l.id), mode: l.mode, gd: Number(l.gd) > 0 ? Number(l.gd) : 0 }));
  if (!kinds.length) return { ok: false, error: 'Choose what to download first' };
  if (!list.length) return { ok: false, error: 'The level lists are not loaded yet' };
  levelDlRun(list, kinds).catch(() => { levelDl.running = false; levelDlSend(true); });
  return { ok: true, total: list.length };
});
// ---- Tag descriptions ----
// A tag's description only comes with the whole tag (a level detail carries it). Pure.tagNames learns it whenever a whole tag goes by; what was
// learned is kept in tag-info.json and sent to the page, which shows it when a tag is hovered. No request is made for this on its own:
// the descriptions come from level details the app loads anyway, from the saved level data, and from "Load descriptions" in the tag panel.
const tagInfoPath = () => path.join(userDataDir(), 'tag-info.json');
let tagInfoFileRead = false, tagInfoScanned = false, tagInfoSent = 0, tagInfoTimer = null, tagLoadBusy = false;
function readTagInfoFile() {
  if (tagInfoFileRead) return;
  tagInfoFileRead = true;
  try { Pure.loadTagInfo(JSON.parse(fs.readFileSync(tagInfoPath(), 'utf8'))); } catch { /* none saved yet */ }
  tagInfoSent = Pure.tagInfoVersion();
}
function tagInfoChanged() {
  if (!tagInfoFileRead) readTagInfoFile();
  if (Pure.tagInfoVersion() === tagInfoSent) return;
  tagInfoSent = Pure.tagInfoVersion();
  clearTimeout(tagInfoTimer);
  tagInfoTimer = setTimeout(() => {
    try { fs.writeFileSync(tagInfoPath(), JSON.stringify(Pure.tagInfoList())); } catch { /* the next change saves it */ }
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('tags:updated');
  }, 600);
}
ipcMain.handle('tags:info', async (e) => {
  if (!fromApp(e)) return [];
  readTagInfoFile();
  if (!tagInfoScanned) { // the level details already saved on disk carry whole tags
    tagInfoScanned = true;
    try { for (const [, item] of lsOf('detail').items) { const d = item && item.v; if (d && Array.isArray(d.tags)) Pure.tagNames(d.tags); } } catch { /* saved data not readable */ }
    tagInfoChanged();
  }
  return Pure.tagInfoList();
});
// Asks for level details (slowly, a few at a time, each one shown in the request log) until every tag of the saved lists has a description,
// choosing the levels that carry the most tags still missing one. Only when the button in the tag panel is pressed.
ipcMain.handle('tags:loadDescriptions', async (e) => {
  if (!fromApp(e)) return { ok: false };
  if (tagLoadBusy) return { ok: false, busy: true };
  tagLoadBusy = true;
  try {
    readTagInfoFile();
    const levels = [];
    for (const mode of ['classic', 'platformer']) {
      let list = [];
      try { const c = JSON.parse(await fs.promises.readFile(levelsCacheFile(mode), 'utf8')); if (c && Array.isArray(c.levels)) list = c.levels; } catch { /* not saved */ }
      for (const l of list) {
        if (!l || typeof l !== 'object' || !Array.isArray(l.tags) || l.level_id == null) continue;
        const names = [...new Set(l.tags.flatMap(t => Pure.tagNames([t])))];
        if (names.length) levels.push({ mode, id: l.level_id, names });
      }
    }
    const need = () => new Set(levels.flatMap(l => l.names).filter(n => !Pure.tagInfoOf(n)));
    const used = new Set();
    let requests = 0, dry = 0;
    while (need().size && requests < 60 && dry < 6) {
      const want = need();
      let best = null, bestN = 0;
      for (const l of levels) {
        if (used.has(`${l.mode}:${l.id}`)) continue;
        const n = l.names.filter(x => want.has(x)).length;
        if (n > bestN) { best = l; bestN = n; }
      }
      if (!best) break;
      used.add(`${best.mode}:${best.id}`);
      requests++;
      const before = want.size;
      try { const d = await LEVEL_LOADERS.detail(best.mode, best.id); if (d && Array.isArray(d.tags)) Pure.tagNames(d.tags); } catch { /* the next level is tried */ }
      dry = need().size < before ? 0 : dry + 1;
      await new Promise(r => setTimeout(r, 150));
    }
    tagInfoChanged();
    return { ok: true, requests, missing: need().size, known: Pure.tagInfoList().length };
  } finally { tagLoadBusy = false; }
});
// Settings › Saved level data › Export tags: a file listing every tag id of the saved level lists with its name and category.
// The names come from saved level details; for any id still without one, a level that has it is asked for (one at a time, slowly; the
// requests show in the request log). It also holds a sample of a list entry and of a detail answer, to show how the data is shaped.
ipcMain.handle('levelData:exportTags', async (e) => {
  if (!fromApp(e)) return { ok: false, error: 'Not allowed' };
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export tags',
    defaultPath: path.join(app.getPath('documents'), 'aredl-tags.json'),
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  try {
    const tags = new Map(); // id -> { id, list_id, name, description, category }
    const noteTag = (t) => {
      if (t && typeof t === 'object' && typeof t.id === 'string' && typeof t.name === 'string' && !tags.has(t.id)) {
        tags.set(t.id, { id: t.id, list_id: t.list_id ?? null, name: t.name, description: t.description ?? null, category: t.category ?? null });
        return true;
      }
      return false;
    };
    const idOf = (t) => (typeof t === 'string' ? t : (t && typeof t.id === 'string' ? t.id : null));
    const levels = []; // { mode, id (the game level id, as the detail request asks), tagIds }
    let sampleListLevel = null;
    for (const mode of ['classic', 'platformer']) {
      let list = [];
      try { const c = JSON.parse(await fs.promises.readFile(levelsCacheFile(mode), 'utf8')); if (c && Array.isArray(c.levels)) list = c.levels; } catch { /* not saved */ }
      for (const l of list) {
        if (!l || typeof l !== 'object') continue;
        if (!sampleListLevel && Array.isArray(l.tags) && l.tags.length) sampleListLevel = { mode, level: l };
        (Array.isArray(l.tags) ? l.tags : []).forEach(noteTag);
        const tagIds = (Array.isArray(l.tags) ? l.tags : []).map(idOf).filter(Boolean);
        if (tagIds.length && l.level_id != null) levels.push({ mode, id: l.level_id, tagIds });
      }
    }
    let sampleDetail = null;
    for (const [, item] of lsOf('detail').items) {
      const d = item && item.v;
      if (d && Array.isArray(d.tags)) { if (!sampleDetail && d.tags.length) sampleDetail = d; d.tags.forEach(noteTag); }
    }
    const wanted = new Set(levels.flatMap(l => l.tagIds));
    const missing = () => [...wanted].filter(id => !tags.has(id));
    let requests = 0, dry = 0;
    const used = new Set();
    while (missing().length && requests < 80 && dry < 6) {
      const need = new Set(missing());
      let best = null, bestN = 0;
      for (const l of levels) {
        if (used.has(`${l.mode}:${l.id}`)) continue;
        const n = l.tagIds.filter(id => need.has(id)).length;
        if (n > bestN) { best = l; bestN = n; }
      }
      if (!best) break;
      used.add(`${best.mode}:${best.id}`);
      requests++;
      let before = tags.size;
      try {
        const d = await LEVEL_LOADERS.detail(best.mode, best.id);
        if (d && Array.isArray(d.tags)) { if (!sampleDetail && d.tags.length) sampleDetail = d; d.tags.forEach(noteTag); }
      } catch { /* the next level is tried */ }
      dry = tags.size > before ? 0 : dry + 1;
      await new Promise(r => setTimeout(r, 150));
    }
    const out = {
      app: app.getVersion(),
      exportedAt: new Date().toISOString(),
      tags: [...tags.values()].sort((a, b) => String(a.list_id).localeCompare(String(b.list_id)) || String(a.category).localeCompare(String(b.category)) || a.name.localeCompare(b.name, undefined, { numeric: true })),
      unresolvedTagIds: missing(),
      requestsMade: requests,
      sample: { listEntry: sampleListLevel, detail: sampleDetail },
    };
    fs.writeFileSync(filePath, JSON.stringify(out, null, 2), 'utf8');
    return { ok: true, path: filePath, tags: out.tags.length, unresolved: out.unresolvedTagIds.length, requests };
  } catch (err) {
    return { ok: false, error: `Couldn’t save the file: ${err.message}` };
  }
});
ipcMain.handle('levelDl:stop', (e) => { if (!fromApp(e)) return false; levelDl.stop = true; return true; });
ipcMain.handle('levelDl:status', (e) => (fromApp(e) ? { ...levelDl } : null));

// The last level list is kept on disk so the next start-up can show it instantly while the live one loads.
// (It's only reused when you're signed in the same way as when it was saved, so ticks never leak between accounts.)
const levelsCacheFile = (mode) => path.join(app.getPath('userData'), mode === 'platformer' ? 'levels-cache-platformer.json' : 'levels-cache.json');
ipcMain.handle('api:getLevels', async (_e, mode) => {
  const data = await apiFetch(ENDPOINTS.levels(mode));
  fs.promises.writeFile(levelsCacheFile(mode), JSON.stringify({ hadKey: !!loadApiKey(), savedAt: Date.now(), levels: data })).catch(() => {});
  return data;
});
ipcMain.handle('api:getCachedLevels', async (_e, mode) => {
  try {
    const c = JSON.parse(await fs.promises.readFile(levelsCacheFile(mode), 'utf8'));
    return c && c.hadKey === !!loadApiKey() && Array.isArray(c.levels) ? c.levels : null;
  } catch { return null; }
});

ipcMain.handle('api:getChangelog', async (_e, page, mode) => apiFetch(ENDPOINTS.changelog(page || 1, mode)));

ipcMain.handle('api:getPackTiers', async (_e, mode) => apiFetch(ENDPOINTS.packTiers(mode)));
ipcMain.handle('api:getLevelPacks', async (_e, levelId, mode) => LEVEL_LOADERS.packs(mode, levelId));
ipcMain.handle('api:getCustomCopies', async (_e, levelId, mode) => LEVEL_LOADERS.copies(mode, levelId));

// The "Find video" button on a video that can't be shown here: the first video results (up to 10) of YouTube's own search page for the text (no account
// or key needed). Returns their ids, best match first.
ipcMain.handle('yt:search', async (e, query) => {
  if (!fromApp(e)) return { ids: [] };
  const q = String(query || '').trim().slice(0, 150);
  if (!q) return { ids: [] };
  const res = await miscFetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAQ%3D%3D`, { // (sp: videos only; listed in Settings → Other requests)
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: 'CONSENT=YES+cb; SOCS=CAI', // (so the cookie notice page doesn't come instead of the results)
    },
  }, `Searched YouTube for “${q}”`);
  if (!res.ok) throw new Error(`YouTube search failed (${res.status})`);
  const html = await res.text();
  const ids = [];
  const re = /"videoRenderer":\{"videoId":"([\w-]{11})"/g;
  let m;
  while ((m = re.exec(html)) && ids.length < 10) if (!ids.includes(m[1])) ids.push(m[1]);
  return { ids };
});
const LEADERBOARD_ORDERS = Pure.LB_ORDERS.map(o => o[0]).filter(o => o !== 'TotalPoints'); // (TotalPoints is the server's default, so it is left out of the request)
ipcMain.handle('api:getLeaderboard', async (_e, page, mode, per, order, country) => {
  const o = LEADERBOARD_ORDERS.includes(order) ? order : null;
  const c = Number.isInteger(country) && country > 0 && country < 1000 ? country : null;
  return apiFetch(ENDPOINTS.leaderboard(page || 1, mode, [50, 100].includes(Number(per)) ? Number(per) : 50, o, c));
});
ipcMain.handle('api:getCountries', async (_e, page, mode) => apiFetch(ENDPOINTS.countries(page || 1, mode)));
ipcMain.handle('api:getCountry', async (_e, id, mode) => apiFetch(ENDPOINTS.country(id, mode)));

ipcMain.handle('api:getProfile', async (_e, id, mode) => apiFetch(ENDPOINTS.profile(id, mode)));

// `refresh` (the background update of a level that is open): ask the server again and replace the saved copy, unless it was saved less than a minute ago.
const REFRESH_OPTS = { force: true, maxAgeMs: 60 * 1000 };
ipcMain.handle('api:getLevelDetail', async (_e, levelId, mode, refresh) => LEVEL_LOADERS.detail(mode, levelId, refresh ? REFRESH_OPTS : undefined));

ipcMain.handle('api:getLevelCreators', async (_e, levelId, mode, refresh) => LEVEL_LOADERS.creators(mode, levelId, refresh ? REFRESH_OPTS : undefined));
ipcMain.handle('api:getLevelHistory', async (_e, levelId, mode, refresh) => LEVEL_LOADERS.history(mode, levelId, refresh ? REFRESH_OPTS : undefined));

// One page of records at a time - the renderer drives the paging so it can show
// records as they arrive, stop when you leave, and load more on request.
ipcMain.handle('api:getLevelRecordsPage', async (_e, levelId, page, mode) => LEVEL_LOADERS.recordsPage(mode, levelId, page));

ipcMain.handle('api:getLevelRecords', async (_e, levelId, mode) => {
  let all = [];
  let page = 1;
  let pageSize = null;
  let lastFirstId = null;
  for (;;) {
    const data = await apiFetch(ENDPOINTS.levelRecords(levelId, page, mode));
    const pageItems = Array.isArray(data) ? data : (data.data || data.records || data.items || []);
    if (!pageItems.length) break;
    if (pageSize == null) pageSize = pageItems.length;
    // Defence in depth: if the API ever hands back the same page again,
    // stop rather than appending duplicates until the sanity cap.
    const firstId = pageItems[0] && pageItems[0].id;
    if (page > 1 && firstId != null && firstId === lastFirstId) break;
    lastFirstId = firstId;
    all = all.concat(pageItems);
    if (pageItems.length < pageSize) break; // short page - no more pages follow
    page++;
    if (page > 50) break; // sanity cap
  }
  return all;
});

ipcMain.handle('api:getSubmissionQueue', async (_e, submissionId, mode) => apiFetch(ENDPOINTS.submissionQueue(submissionId, mode), { requireAuth: true }));

ipcMain.handle('api:getRequestLog', async () => requestLog);
// the page loads AREDL's level pictures itself (from the public thumbnails repository); each first load is written to the log
ipcMain.on('log:pic', (_e, url, ok) => {
  if (typeof url !== 'string' || url.length > 300) return;
  const what = url.startsWith('https://raw.githubusercontent.com/All-Rated-Extreme-Demon-List/Thumbnails/') ? 'AREDL level picture'
    : url.startsWith('https://cdn.discordapp.com/avatars/') ? 'Player avatar (for a profile card)'
    : url.startsWith('https://gdbrowser.com/assets/difficulties/') ? 'GD rate picture'
    : url.startsWith('https://img.youtube.com/vi/') ? 'YouTube thumbnail'
    : /^https:\/\/flagcdn\.com\/w\d+\/[a-z]{2}\.png$/.test(url) ? 'Country flag (for a profile card)' : null;
  if (!what) return;
  logRequest({ kind: 'misc', what, url, status: ok ? 200 : 404, ok: true, timestamp: Date.now() });
});

ipcMain.handle('api:getSubmissionsQueue', async (_e, mode) => apiFetch(ENDPOINTS.submissionsQueue(mode === 'platformer' ? 'platformer' : 'classic')));
ipcMain.handle('api:getSubmissions', async (_e, mode) => apiFetch(ENDPOINTS.submissions(mode), { requireAuth: true }));
// Sends a record submission. The page checks the form first; the same check runs here before anything leaves the computer.
ipcMain.handle('api:createSubmission', async (_e, input) => {
  const checked = Pure.checkSubmission(input);
  if (!checked.ok) throw new Error(checked.error);
  return apiFetch(ENDPOINTS.createSubmission(checked.mode), { requireAuth: true, method: 'POST', body: checked.body });
});

// "My profile": there's no confirmed identity endpoint. We try, in order:
// a remembered id (manually entered, or previously resolved), then the bare
// /users/@me (never actually tested before - only its /notifications
// sub-route was confirmed to require auth), then bail out with a clear
// error so the UI can ask for a manual ID.
ipcMain.handle('api:getMyProfile', async (_e, mode) => {
  const key = loadApiKey();
  if (!key) throw new Error('Not signed in');

  const id = loadMyId();
  if (id) return apiFetch(ENDPOINTS.profile(id, mode));

  const data = await apiFetch(`${API_BASE}/users/@me`);
  if (data && data.id) {
    saveMyId(data.id);
    if (mode === 'platformer') return apiFetch(ENDPOINTS.profile(data.id, mode)); // the id works for both lists
  }
  return data;
});

// The ranks for the Personal list stats' rank history: the signed-in player's profile for one list. It is only asked for when the player's id is already
// known (saved by My profile), so nothing is requested that could not work. The request is logged like every API call.
ipcMain.handle('api:getMyRank', async (_e, mode) => {
  if (!loadApiKey()) return null;
  const id = loadMyId();
  if (!id) return null;
  return apiFetch(ENDPOINTS.profile(id, mode === 'platformer' ? 'platformer' : 'classic'));
});

ipcMain.handle('auth:setMyId', async (_e, id) => {
  const trimmed = String(id || '').trim();
  if (!trimmed) throw new Error('ID is empty');
  const data = await apiFetch(ENDPOINTS.profile(trimmed)); // verify it resolves
  saveMyId(trimmed);
  return data;
});

// Favourited levels live in the app's own data folder (userData), not in
// localStorage - the renderer's origin includes a random port, so
// localStorage wouldn't survive a restart.
ipcMain.handle('favourites:get', async () => {
  try {
    const data = JSON.parse(fs.readFileSync(favouritesPath(), 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
});

ipcMain.handle('favourites:set', async (_e, list) => {
  const clean = (Array.isArray(list) ? list : [])
    .filter(f => f && f.level_id != null)
    .map(f => ({ level_id: f.level_id, name: String(f.name || ''), label: String(f.label || 'favourited').slice(0, 24), mode: f.mode === 'platformer' ? 'platformer' : 'classic' }));
  writeSafely(favouritesPath(), JSON.stringify(clean));
  return clean;
});

// Notifications the user has cleared. The API has no confirmed "dismiss"
// endpoint, so clearing is local: these ids are just hidden in this app.
ipcMain.handle('notifications:getCleared', async () => {
  try {
    const data = JSON.parse(fs.readFileSync(clearedNotifsPath(), 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
});

ipcMain.handle('notifications:setCleared', async (_e, ids) => {
  const clean = (Array.isArray(ids) ? ids : []).map(String).slice(-2000);
  writeSafely(clearedNotifsPath(), JSON.stringify(clean));
  return clean;
});

ipcMain.handle('api:getNotifications', async () => apiFetch(ENDPOINTS.notifications, { requireAuth: true }));

ipcMain.handle('auth:getStatus', async () => ({ signedIn: !!loadApiKey() }));

ipcMain.handle('auth:setKey', async (_e, key) => {
  const trimmed = String(key || '').trim();
  if (!trimmed) throw new Error('API key is empty');
  // Verify against the one endpoint we know for certain requires auth.
  const headers = { Accept: 'application/json', Authorization: `Bearer ${trimmed}` };
  const res = await fetch(ENDPOINTS.notifications, { headers, signal: AbortSignal.timeout(30000) });
  if (!res.ok) {
    throw new Error(`Key rejected by server (HTTP ${res.status}). Double check it was copied correctly.`);
  }
  saveApiKey(trimmed);
  cachedApiKey = trimmed;
  fs.writeFileSync(seenPath(), '[]');

  if (!loadMyId()) {
    const decoded = tryDecodeJwtId(trimmed);
    if (decoded) {
      try {
        await apiFetch(ENDPOINTS.profile(decoded)); // make sure it actually resolves
        saveMyId(decoded);
      } catch {
        // decoded something, but it doesn't resolve to a real profile - ignore,
        // the manual-entry fallback in the UI still covers this.
      }
    }
  }

  startPolling();
  return { signedIn: true };
});

ipcMain.handle('auth:clear', async () => {
  clearApiKey();
  stopPolling();
  return { signedIn: false };
});

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// Automatic updates (installed version only)
// The installer build checks GitHub Releases (see "publish" in package.json), downloads a newer version
// quietly in the background, and asks to restart. Running from source (npm start) and the portable .exe
// can't update themselves, so they skip all of this.
// ---------------------------------------------------------------------------
let autoUpdater = null;
// Mac: electron-updater can't be used (it needs a paid Apple certificate), so mac-updater.js does the same job
let macUpdater = null;
// An update that has been downloaded: the page shows it with its changelog (extras.js) and asks to restart. Without a window the system dialog is used instead.
let pendingUpdate = null; // { version, notes, install }
function offerUpdate(u) {
  pendingUpdate = u;
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  mainWindow.webContents.send('update:ready', { version: u.version, notes: u.notes });
  return true;
}
ipcMain.handle('update:pending', (e) => (fromApp(e) && pendingUpdate ? { version: pendingUpdate.version, notes: pendingUpdate.notes } : null));
ipcMain.handle('update:install', (e) => {
  if (!fromApp(e) || !pendingUpdate) return false;
  const u = pendingUpdate; pendingUpdate = null;
  u.install();
  return true;
});
// The update that is being downloaded, for the status bar (Windows: electron-updater's progress; Mac: mac-updater.js). null = nothing is downloading.
// { state: 'downloading', version, percent (0..1, or null when the size is not known yet), transferred, total, bytesPerSecond }
let updateProgress = null, updateProgressAt = 0;
function sendUpdateProgress(p, force = false) {
  const now = Date.now();
  if (p && !force && updateProgress && now - updateProgressAt < 250) { updateProgress = p; return; } // (the bar does not need more than a few updates a second)
  updateProgress = p; updateProgressAt = now;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update:progress', p);
}
ipcMain.handle('update:status', (e) => (fromApp(e) ? updateProgress : null));
// electron-builder removes the "build" section from the package.json inside the packaged app, so the repository is
// read from "repository" (kept in the package) and only then from "build.publish" (present when run from source)
function updateRepo() {
  const pkg = require('./package.json');
  const repoUrl = String((pkg.repository && pkg.repository.url) || pkg.repository || '');
  const fromUrl = /github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i.exec(repoUrl);
  const pub = (pkg.build || {}).publish || {};
  return { owner: fromUrl ? fromUrl[1] : pub.owner, repo: fromUrl ? fromUrl[2] : pub.repo };
}
function setupMacUpdates() {
  const { owner, repo } = updateRepo();
  macUpdater = require('./mac-updater').createMacUpdater({ app, dialog, shell, getWindow: () => mainWindow, owner, repo, offer: offerUpdate, onProgress: sendUpdateProgress, fetchImpl: (url, options, what) => miscFetch(url, options, what || 'Checked GitHub for an update') }); // every request is listed in Settings → Other requests
  return macUpdater.start();
}
function setupAutoUpdate() {
  if (process.platform === 'darwin') return setupMacUpdates();
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE) return false;
  try { ({ autoUpdater } = require('electron-updater')); } catch (err) { console.warn('Auto-update unavailable:', err && err.message); return false; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true; // if you ignore the prompt, it installs the next time you Quit
  // electron-updater makes its own requests, so they are written to the request log here (Settings › Other requests) and the download is shown in the status bar
  const { owner, repo } = updateRepo(), site = owner && repo ? `https://github.com/${owner}/${repo}` : 'https://github.com';
  let checkStarted = 0, dlStarted = 0;
  autoUpdater.on('checking-for-update', () => { checkStarted = Date.now(); });
  autoUpdater.on('update-not-available', () => { logRequest({ kind: 'misc', what: 'Checked GitHub for an update', url: `${site}/releases`, status: 200, ok: true, timestamp: checkStarted || Date.now(), detail: 'No newer version' }); });
  autoUpdater.on('update-available', (info) => {
    logRequest({ kind: 'misc', what: 'Checked GitHub for an update', url: `${site}/releases`, status: 200, ok: true, timestamp: checkStarted || Date.now(), detail: `Version ${info && info.version} is available` });
    dlStarted = Date.now();
    sendUpdateProgress({ state: 'downloading', version: info && info.version, percent: null, transferred: 0, total: 0, bytesPerSecond: 0 }, true);
  });
  autoUpdater.on('download-progress', (p) => {
    if (!dlStarted) dlStarted = Date.now();
    const total = Number(p && p.total) || 0, transferred = Number(p && p.transferred) || 0;
    sendUpdateProgress({ state: 'downloading', version: updateProgress && updateProgress.version, percent: total ? Math.min(1, Math.max(0, transferred / total)) : null, transferred, total, bytesPerSecond: Number(p && p.bytesPerSecond) || 0 });
  });
  autoUpdater.on('error', (err) => {
    console.warn('Update check failed:', err && err.message);
    if (updateProgress) logRequest({ kind: 'misc', what: 'Downloaded the update', url: `${site}/releases`, status: null, ok: false, timestamp: dlStarted || Date.now(), error: String((err && err.message) || err).split('\n')[0].slice(0, 160) });
    sendUpdateProgress(null, true);
  });
  autoUpdater.on('update-downloaded', async (info) => {
    logRequest({ kind: 'misc', what: 'Downloaded the update', url: `${site}/releases`, status: 200, ok: true, timestamp: dlStarted || Date.now(), detail: `Version ${info && info.version}` });
    sendUpdateProgress(null, true);
    if (offerUpdate({ version: info.version, notes: info.releaseNotes, install: () => { app.isQuiting = true; autoUpdater.quitAndInstall(); } })) return;
    // the release notes (from renderer/releases.js) travel with the update; show them as plain text
    const raw = Array.isArray(info.releaseNotes) ? info.releaseNotes.map(n => n && n.note).join('\n') : String(info.releaseNotes || '');
    const notes = raw.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\*\*/g, '').trim().slice(0, 900);
    const { response } = await dialog.showMessageBox(mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined, {
      type: 'info',
      buttons: ['Restart now', 'Later'],
      defaultId: 0,
      cancelId: 1,
      title: 'Update ready',
      message: `AREDL Desktop ${info.version} is ready to install.`,
      detail: (notes ? `${notes}\n\n` : '') + 'Restart to finish updating. If you choose Later, it installs the next time you quit the app.',
    });
    if (response === 0) { app.isQuiting = true; autoUpdater.quitAndInstall(); }
  });
  const check = () => autoUpdater.checkForUpdates().catch(() => {}); // offline / no release yet: stay quiet
  setTimeout(check, 8000);                 // shortly after start-up
  setInterval(check, 4 * 60 * 60 * 1000);  // and every 4 hours while it's running
  return true;
}
ipcMain.handle('app:version', () => app.getVersion());

// ---- Display problems ----
// Hardware acceleration can be turned off (Settings › Display problems) when the window turns grey or blank. It has to be decided before the app is ready, so it is
// read from the settings file at once. It stays on this computer (it is not synced).
if (loadSettings().hardwareAcceleration === false) app.disableHardwareAcceleration();

// A short log of what went wrong with the display or the page (crashes, a stuck page, the graphics process), kept in the data folder.
const eventLogPath = () => path.join(userDataDir(), 'events.log');
function logEvent(kind, detail) {
  try {
    const file = eventLogPath();
    try { if (fs.statSync(file).size > 200 * 1024) fs.writeFileSync(file, fs.readFileSync(file, 'utf8').slice(-100 * 1024)); } catch { /* no log yet */ }
    fs.appendFileSync(file, `${new Date().toISOString()} ${kind}${detail ? ' ' + String(detail).slice(0, 300) : ''}\n`);
  } catch { /* logging must never break the app */ }
}
// Asks the window to draw itself again: a window that was hidden, minimised or locked away, or whose graphics process restarted, can come back grey.
function repaintMain() { try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.invalidate(); } catch { /* closing */ } }
app.on('child-process-gone', (_e, d) => { logEvent('child-process-gone', `${d.type} ${d.reason} ${d.exitCode}`); if (d.type === 'GPU') setTimeout(repaintMain, 800); });
ipcMain.handle('app:relaunch', (e) => { if (!fromApp(e)) return false; app.relaunch(); app.isQuiting = true; app.quit(); return true; });
ipcMain.handle('app:showEventLog', (e) => { if (!fromApp(e)) return false; try { fs.appendFileSync(eventLogPath(), ''); shell.showItemInFolder(eventLogPath()); return true; } catch { return false; } });
ipcMain.handle('update:check', async () => {
  if (process.platform === 'darwin') return macUpdater && app.isPackaged ? macUpdater.check(true) : { status: 'dev' };
  if (!autoUpdater) return { status: process.env.PORTABLE_EXECUTABLE_FILE ? 'portable' : 'dev' };
  try {
    const r = await autoUpdater.checkForUpdates();
    return r && r.isUpdateAvailable ? { status: 'available', version: r.updateInfo.version } : { status: 'up-to-date' };
  } catch (err) {
    return { status: 'error', message: String((err && err.message) || err).split('\n')[0].slice(0, 160) };
  }
});

app.whenReady().then(async () => {
  // Windows / Linux: no menu bar. A Mac always has one at the top of the screen, and without it copy / paste / quit shortcuts don't work.
  Menu.setApplicationMenu(process.platform === 'darwin'
    ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }])
    : null);
  if (syncer.status().enabled) await Promise.race([safeSync('full'), new Promise(r => setTimeout(r, 7000))]); // pull what the other computer changed BEFORE the window reads any data (but never wait long for the network)
  startSyncTimer();
  await startLocalServer();
  // YouTube's embedded player refuses to play ("Error 153", a player configuration error) when the request doesn't say which page it is embedded
  // in (the HTTP Referer header). Pages that send it get the video; so the app's own address is added whenever a request for an embed lacks it.
  try {
    session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube.com/embed/*', 'https://www.youtube-nocookie.com/embed/*'] }, (details, cb) => {
      const h = details.requestHeaders;
      if (!Object.keys(h).some(k => k.toLowerCase() === 'referer')) h.Referer = `http://127.0.0.1:${localServerPort}/`;
      cb({ requestHeaders: h });
    });
  } catch { /* the embed just goes without it */ }
  createWindow();
  if (process.platform !== 'darwin') createTray(); // on a Mac the Dock icon does that job: closing the window keeps the app running, clicking the Dock icon brings it back
  setupAutoUpdate();
  applyGlobalShortcut();
  refreshTrayMenu(); // (also the Dock menu on a Mac)
  powerMonitor.on('resume', () => { logEvent('resume'); setTimeout(repaintMain, 500); }); // after sleep the window can come back grey
  powerMonitor.on('unlock-screen', () => setTimeout(repaintMain, 500));
  if (loadApiKey()) startPolling();
  refreshBot();

  app.on('second-instance', () => {
    if (mainWindow) {
      mainWindow.show();
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else mainWindow.show();
  });
});

app.on('window-all-closed', () => {
  // Keep running in the tray so notification polling continues even with
  // the window closed. Quit explicitly via the tray menu.
});


// ---------------------------------------------------------------------------
// The video players. Every video the app shows is played by a window of its own (renderer/mini.html), so it is always YouTube's own player
// and nothing is ever handed over, reloaded or muted and unmuted (so there is no delay and no cut in the sound):
//   - On its page a player is "docked": its window is laid exactly over the page's video, can't be moved, has no controls of its own (it is
//     YouTube's own player, with YouTube's own thumbnail and play button), follows the page when it scrolls and the app when it moves, and
//     belongs to the app's window (so it never covers other apps). When something of the app has to be above the video (a menu, the command
//     palette...) the app says so and the window steps aside (or, for the pack window, only dims) while the page shows the picture under it.
//   - When the page of a playing video goes away (another tab or level, the app minimised) its window is "popped out": it glides to the corner,
//     goes on top of everything (other apps too), and can be moved and resized there.
//   - Moving and resizing are done here: the cursor is read every few milliseconds and the window follows it, so there is no message to the
//     page between the pointer and the window to make it lag.
// ---------------------------------------------------------------------------
let spareP = null;          // a player window made ahead of time (see pPrewarm), taken by the next video that needs one
const players = new Map();   // id → { id, win, mode, rect, covered, dim, vis, owned, ready, key, lkey, load, gliding, glideEnd }
let miniWidth = 0, miniGesture = null;
const MINI_PAD = 48;             // room around the player inside its window in the corner: the grips and the shadow are drawn there (it is see-through)
const MINI_MIN = 220, MINI_MAX = 900;
const clampNum = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
const miniHeight = (w) => Math.round(w * 9 / 16);
function stopMiniGesture() { if (miniGesture) { clearInterval(miniGesture.timer); miniGesture = null; } }
const unionRect = (a, b) => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };
function miniBoundsOf(r) { return { x: Math.round(r.x - MINI_PAD), y: Math.round(r.y - MINI_PAD), width: Math.round(r.w + MINI_PAD * 2), height: Math.round(r.h + MINI_PAD * 2) }; }
// The corner player (popping out, gliding, the masked swap) exists only while Settings › Videos › “Move it to a corner player” is chosen.
const cornerOn = () => (loadSettings().videoOnLeave || 'popup') === 'popup';
const pAlive = (P) => !!P && !!P.win && !P.win.isDestroyed();
const pSend = (P, ch, d) => { if (pAlive(P)) P.win.webContents.send(ch, d); };
const toApp = (channel, data) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, data); };
const playerOf = (e) => { for (const P of [...players.values(), spareP]) if (pAlive(P) && e.sender === P.win.webContents) return P; return null; };
const fromApp = (e) => !!mainWindow && !mainWindow.isDestroyed() && e.sender === mainWindow.webContents;

// The window is always "on screen" (a page of a window that was never shown counts as hidden, and YouTube then often won't play in it):
// out of sight it is fully see-through and click-through. `vis` is how opaque it is (0 to 1).
function pSetVis(P, vis) {
  if (!pAlive(P)) return;
  if (P.swapping && vis > 0) return; // see pSwapBegin: it is revealed when the page says its new layout is on screen
  if (vis !== P.vis) { clearInterval(P.fadeTimer); P.vis = vis; P.win.setOpacity(vis); P.win.setIgnoreMouseEvents(vis < 1); }
  if (!P.win.isVisible()) P.win.showInactive();
}
// Coming into view (a video appearing over its page, a player popping out or in): the window fades in quickly instead of appearing at once.
// Going out of view stays immediate, so a menu or message that needs the space is never covered. Off with “Reduce animations” and in Lite mode.
function pFadeIn(P, vis, ms = 150) {
  if (!pAlive(P)) return;
  if (P.swapping) return; // (revealed by pSwapEnd)
  const st = loadSettings();
  if (P.vis >= vis || P.vis < 0 || st.reduceMotion || st.perf === 'lite') { pSetVis(P, vis); return; }
  clearInterval(P.fadeTimer);
  const from = Math.max(P.vis, 0), t0 = Date.now();
  P.vis = vis; // (the state it is heading for: the callers and pSetVis see the final value)
  P.win.setIgnoreMouseEvents(vis < 1);
  if (from === 0) P.win.setOpacity(0);
  if (!P.win.isVisible()) P.win.showInactive();
  const step = () => {
    if (!pAlive(P)) { clearInterval(P.fadeTimer); return; }
    const k = Math.min(1, (Date.now() - t0) / ms);
    P.win.setOpacity(from + (vis - from) * (k * (2 - k)));
    if (k >= 1) clearInterval(P.fadeTimer);
  };
  P.fadeTimer = setInterval(step, 16);
  step();
}
// Docked, the window belongs to the app's window (it stays above it but under other apps, and goes with it); popped out, it belongs to nobody.
function pOwn(P, on) {
  if (!pAlive(P) || on === P.owned) return;
  if (on && mainWindow && !mainWindow.isDestroyed()) {
    P.owned = true;
    P.win.setAlwaysOnTop(false);
    if (process.platform === 'darwin') P.win.setVisibleOnAllWorkspaces(false);
    P.win.setParentWindow(mainWindow);
  } else {
    P.owned = false;
    P.win.setParentWindow(null);
    P.win.setAlwaysOnTop(true, 'screen-saver'); // above full-screen windows and other apps
    if (process.platform === 'darwin') P.win.setVisibleOnAllWorkspaces(true);
  }
}
// The window and its page are different processes: when a window is moved or resized, the OS shows it at once but the page draws its new layout a
// frame or two later, so for that moment the old layout shows in the new window, displaced by however far the window's origin moved. That is the
// short jump at the start and end of a glide. So during that swap only (never while scrolling) the window is see-through, and it is shown again
// when the page reports (mini:placed) that the new layout has been drawn.
function pSwapBegin(P) { if (!pAlive(P)) return; clearTimeout(P.swapTimer); P.swapping = false; pSetVis(P, 0); P.swapping = true; }
function pSwapEnd(P) {
  if (!P) return;
  clearTimeout(P.swapTimer); P.onAck = null;
  if (!P.swapping) return;
  P.swapping = false;
  if (!pAlive(P)) return;
  if (P.mode === 'corner') pFadeIn(P, 1, 110); else if (P.mode === 'docked') { if (P.covered) pSetVis(P, 0); else pFadeIn(P, P.dim ? 0.5 : 1, 110); }
}
function pAwaitPlaced(P, fn) { // fn runs when the page says its layout is drawn (or after a short wait, so it can never stay hidden)
  clearTimeout(P.swapTimer);
  const run = () => { if (P.onAck !== run) return; P.onAck = null; clearTimeout(P.swapTimer); fn(); };
  P.onAck = run;
  P.swapTimer = setTimeout(run, 250);
}
// A player glides between two places on the screen without its window being resized on every frame (which is what makes it stutter):
// the window is made big enough to cover both places, the page moves the player inside it with a transform (done by the graphics card,
// so it is smooth), and when it has arrived the window is put on its final place by `done`.
function pGlide(P, from, to, ms, done, opt = {}) {
  const win = P.win;
  P.gliding = true;
  const u = unionRect(from, to), ox = u.x - MINI_PAD, oy = u.y - MINI_PAD;
  const rel = (r) => ({ x: r.x - ox, y: r.y - oy, w: r.w, h: r.h });
  const finish = () => { if (P.glideEnd !== finish) return; P.glideEnd = null; P.gliding = false; if (!win.isDestroyed()) done(); };
  P.glideEnd = finish;
  const nb = miniBoundsOf(u);
  // The player is told first how to sit in the bigger window (ww/wh: the size it is about to get). fromClip/toClip: the part of the video that is
  // scrolled out of view at either end, so a partly visible video glides as the whole video with that part revealed or covered.
  pSwapBegin(P);
  win.webContents.send('mini:glide', { from: rel(from), to: rel(to), ms, ww: nb.width, wh: nb.height, fromClip: opt.fromClip || null, toClip: opt.toClip || null, toDocked: !!opt.toDocked, fade: !!opt.fade, ghost: !!opt.ghost, ack: true });
  win.setBounds(nb);
  pAwaitPlaced(P, () => {
    if (P.glideEnd !== finish || win.isDestroyed()) return;
    pSwapEnd(P); // (the swap is over: it is visible at the start of the glide, exactly where the video was)
    win.webContents.send('mini:glideGo');
    setTimeout(finish, ms + 700); // never stay stuck
  });
}
const miniPrefs = () => { const v = loadSettings().miniPlayer; return v && typeof v === 'object' ? v : {}; };
// width travels with the settings; the position (sx, sy: where the player's top-left corner is on the screen) stays on this computer
const saveMiniPrefs = (patch) => { try { saveSettings({ miniPlayer: { x: null, y: null, ...miniPrefs(), ...patch } }); } catch { /* not saved this time */ } };
// the player's rectangle put inside the screen it is on; with snap, it sticks to an edge or corner it was let go close to
function miniFit(x, y, w, h, snap) {
  const wa = screen.getDisplayNearestPoint({ x: Math.round(x + w / 2), y: Math.round(y + h / 2) }).workArea;
  const SNAP = 26, M = 16;
  let nx = clampNum(x, wa.x, wa.x + wa.width - w), ny = clampNum(y, wa.y, wa.y + wa.height - h);
  if (snap) {
    if (nx - wa.x < SNAP) nx = wa.x + M; else if (wa.x + wa.width - (nx + w) < SNAP) nx = wa.x + wa.width - w - M;
    if (ny - wa.y < SNAP) ny = wa.y + M; else if (wa.y + wa.height - (ny + h) < SNAP) ny = wa.y + wa.height - h - M;
  }
  return { x: Math.round(nx), y: Math.round(ny) };
}
// where the corner player goes: the last place it was put; otherwise the bottom-right of the app (or of its screen when the app is minimised or hidden)
function miniPlace() {
  const saved = miniPrefs();
  const w = clampNum(Math.round(Number(miniWidth || saved.width) || 340), MINI_MIN, MINI_MAX), h = miniHeight(w);
  miniWidth = w;
  const mw = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  let pt = { x: 0, y: 0 };
  if (Number.isFinite(saved.sx) && Number.isFinite(saved.sy)) pt = { x: saved.sx, y: saved.sy };
  else if (mw && mw.isVisible() && !mw.isMinimized()) { const cb = mw.getContentBounds(); pt = { x: cb.x + cb.width - w - 16, y: cb.y + cb.height - h - 16 }; }
  else if (mw) { const wa = screen.getDisplayMatching(mw.getBounds()).workArea; pt = { x: wa.x + wa.width - w - 16, y: wa.y + wa.height - h - 16 }; }
  return { w, h, at: miniFit(pt.x, pt.y, w, h, false) };
}
const pwCornerRect = () => { const { w, h, at } = miniPlace(); return { x: at.x, y: at.y, w, h }; };
const validVid = (v) => typeof v === 'string' && /^[\w-]{6,20}$/.test(v);
const validMedalPart = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{3,60}$/.test(v);

// where the visible part of a docked video is on the screen (and how the player sits inside that part, for a video partly scrolled out of view).
// Everything is rounded once, to whole pixels, from the video's own corner: the window and the video inside it then always agree, so the video
// doesn't shift by a pixel from one frame to the next while the page scrolls.
// Where the app window's content is, and its zoom: asked of the system at most every 250 ms (and again when the window moves or changes size), not on every
// frame of a scroll (each ask is a call into the system).
let mwGeomCache = null;
function mwGeom(mw) {
  const now = Date.now();
  if (!mwGeomCache || mwGeomCache.mw !== mw || now - mwGeomCache.at > 250) mwGeomCache = { mw, at: now, shown: mw.isVisible() && !mw.isMinimized(), cb: mw.getContentBounds(), z: mw.webContents.getZoomFactor() || 1 };
  return mwGeomCache;
}
// A video that is docked over its page stays see-through until its player reports it has something to show (or a few seconds pass), so the page's own
// picture of the video stays in view and the player fades in over it, rather than a black window appearing first.
function pInit(P) {
  P.waitReveal = true;
  clearTimeout(P.revealTimer);
  P.revealTimer = setTimeout(() => pReveal(P), 3500);
  pSend(P, 'mini:init', { ...P.load, id: P.id });
}
function pReveal(P) {
  if (!pAlive(P) || !P.waitReveal) return;
  P.waitReveal = false; clearTimeout(P.revealTimer);
  if (P.mode === 'docked') pApplyDocked(P);
}
function pDockedGeometry(P) {
  const mw = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  if (!mw || !P.rect) return null;
  const { cb, z, shown } = mwGeom(mw);
  if (!shown) return null;
  const r = P.rect, c = r.clip;
  const cx = Math.round(cb.x + r.left * z), cy = Math.round(cb.y + r.top * z);
  const cw = Math.round(r.width * z), ch = Math.round(r.height * z);
  const x0 = Math.max(cx, Math.round(cb.x + (r.left + c.left) * z)), y0 = Math.max(cy, Math.round(cb.y + (r.top + c.top) * z));
  const x1 = Math.min(cx + cw, Math.round(cb.x + (r.left + r.width - c.right) * z)), y1 = Math.min(cy + ch, Math.round(cb.y + (r.top + r.height - c.bottom) * z));
  if (x1 - x0 < 8 || y1 - y0 < 8) return null;
  return { vis: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, ox: x0 - cx, oy: y0 - cy, w: cw, h: ch };
}
function pApplyDocked(P) {
  if (!pAlive(P) || P.mode !== 'docked' || P.gliding || P.fs) return;
  const g = pDockedGeometry(P);
  if (!g || P.covered) { pSetVis(P, 0); P.key = ''; P.bnds = null; P.lkey = ''; return; }
  const bKey = `${g.vis.x},${g.vis.y},${g.vis.w},${g.vis.h}`;
  const lKey = `${g.ox},${g.oy},${g.w},${g.h},${g.vis.w},${g.vis.h}`; // (the player is placed as a share of the window, so the window's size counts too)
  pOwn(P, true);
  // Scrolling mostly only moves the window (or changes the part of it in view at the bottom or right), and then the player isn't told anything.
  // When how the video sits inside the window changes too, the player is told before the window changes size and applies it in that same frame.
  const known = P.bnds || null; // the size this function last gave the window (unknown after anything else changed it)
  if (lKey !== P.lkey) {
    const b = known ? { width: known.w, height: known.h } : P.win.getBounds();
    const resizing = b.width !== g.vis.w || b.height !== g.vis.h;
    P.lkey = lKey;
    pSend(P, 'mini:place', { mode: 'docked', ox: g.ox, oy: g.oy, w: g.w, h: g.h, vw: g.vis.w, vh: g.vis.h, ww: resizing ? g.vis.w : 0, wh: resizing ? g.vis.h : 0, ack: !!P.swapping });
  }
  if (bKey !== P.key) {
    P.key = bKey;
    if (known && known.w === g.vis.w && known.h === g.vis.h) P.win.setPosition(g.vis.x, g.vis.y); // only moved: no resize for the system or the page to deal with
    else P.win.setBounds({ x: g.vis.x, y: g.vis.y, width: g.vis.w, height: g.vis.h });
    P.bnds = { w: g.vis.w, h: g.vis.h };
  }
  if (P.waitReveal) { pSetVis(P, 0); return; } // (in place, but not shown yet: see pInit)
  if (P.vis <= 0) pFadeIn(P, P.dim ? 0.5 : 1, 220); else pSetVis(P, P.dim ? 0.5 : 1); // (a video appearing over its page fades in)
}
// Popping in and out has no glide: the player disappears at once, its size, place and layout are changed while nothing is visible, and it comes back with a
// short fade when the page says the new layout is drawn (pSwapBegin / pAwaitPlaced / pSwapEnd). Moving a window while it is resized and its page re-laid out
// could never be made to look right; this cannot show a half-done state.
function pToDocked(P) { // over the page's video
  const was = P.mode;
  P.mode = 'docked'; P.key = ''; P.bnds = null; P.lkey = '';
  const g = pDockedGeometry(P);
  if (!g || P.covered) { pSetVis(P, 0); return; }
  if (was === 'corner' && P.vis > 0 && cornerOn()) { // (with the setting off the video is simply put over its page)
    stopMiniGesture();
    pSwapBegin(P);
    pApplyDocked(P);
    pAwaitPlaced(P, () => pSwapEnd(P));
  } else pApplyDocked(P);
}
function pToCorner(P, instant) { // popped out: gone from the page's video at once, then in the corner (also when the app is minimised: it just appears there)
  if (!pAlive(P)) return;
  // one popped-out player at a time
  for (const o of [...players.values()]) if (o !== P && o.mode === 'corner') pDestroy(o, true);
  const to = pwCornerRect();
  const mw = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  const away = !mw || mw.isMinimized() || !mw.isVisible();
  const wasShown = P.mode === 'docked' && P.vis > 0 && !instant && !away;
  if (wasShown) pSwapBegin(P); else pSwapEnd(P); // (what is on screen goes at once)
  P.mode = 'corner'; P.key = ''; P.bnds = null; P.lkey = ''; P.glideEnd = null; P.gliding = false; P.dim = false; P.covered = false;
  pOwn(P, false);
  if (!wasShown) { if (P.vis <= 0) pFadeIn(P, 1, 180); else pSetVis(P, 1); }
  P.win.showInactive();
  const nb = miniBoundsOf(to);
  pSend(P, 'mini:place', { mode: 'corner', ww: nb.width, wh: nb.height, ack: wasShown }); // the player is told first and applies it in the frame the window gets its final size
  P.win.setBounds(nb);
  if (wasShown) pAwaitPlaced(P, () => pSwapEnd(P));
}
// "Close the player, keep playing": the player shrinks into the page's Popout button (`m.button`, in the page's pixels), or, when that button isn't on screen
// (`m.down`), drops down below the app at half its size, fading out. The controls, the grips and the video itself disappear at once (`ghost`): only the box with the
// video's picture moves, so nothing scaled shows. It is only for the animation: afterwards the window is hidden and the video plays on.
const MINIMISE_MS = 380; // (the same time in app.js)
function pMinimise(P, m) {
  if (!pAlive(P) || P.mode !== 'corner' || P.gliding || P.fs || !m || typeof m !== 'object') return false;
  const mw = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  if (!mw || !mw.isVisible() || mw.isMinimized()) return false;
  const b = P.win.getBounds();
  const from = { x: b.x + MINI_PAD, y: b.y + MINI_PAD, w: b.width - MINI_PAD * 2, h: b.height - MINI_PAD * 2 };
  if (from.w < 40 || from.h < 20) return false;
  let to;
  // `pill`: the status bar's chip (in the page's pixels): the player is squeezed into exactly its box, and the chip takes over as it arrives
  const pl = m.pill && typeof m.pill === 'object' ? { left: Number(m.pill.left), top: Number(m.pill.top), width: Number(m.pill.width), height: Number(m.pill.height) } : null;
  const bt = m.button && typeof m.button === 'object' ? { left: Number(m.button.left), top: Number(m.button.top), width: Number(m.button.width), height: Number(m.button.height) } : null;
  if (pl && Object.values(pl).every(Number.isFinite) && pl.width > 20 && pl.height > 10) {
    const cb = mw.getContentBounds(), z = mw.webContents.getZoomFactor() || 1;
    to = { x: Math.round(cb.x + pl.left * z), y: Math.round(cb.y + pl.top * z), w: Math.round(pl.width * z), h: Math.round(pl.height * z) };
  } else if (bt && Object.values(bt).every(Number.isFinite) && bt.width > 0 && bt.height > 0) {
    const cb = mw.getContentBounds(), z = mw.webContents.getZoomFactor() || 1;
    const w = Math.max(28, Math.round(bt.width * z)), h = Math.max(16, Math.round(w * from.h / from.w));
    to = { x: Math.round(cb.x + (bt.left + bt.width / 2) * z - w / 2), y: Math.round(cb.y + (bt.top + bt.height / 2) * z - h / 2), w, h };
  } else if (m.down === true) {
    const w = Math.round(from.w / 2), h = Math.round(from.h / 2), mb = mw.getBounds();
    to = { x: from.x + Math.round((from.w - w) / 2), y: Math.max(from.y + from.h, mb.y + mb.height) + 24, w, h };
  } else return false;
  stopMiniGesture();
  pSetVis(P, 1);
  pGlide(P, from, to, MINIMISE_MS, () => {
    if (!pAlive(P)) return;
    const nb = miniBoundsOf(pwCornerRect()); // (the window goes back to its own size and place, see-through, so nothing big is left on the screen)
    pSend(P, 'mini:place', { mode: 'corner', ww: nb.width, wh: nb.height });
    P.win.setBounds(nb);
    pHide(P);
  }, { fade: true, ghost: true });
  return true;
}
function pHide(P) {
  if (!pAlive(P)) return;
  P.mode = 'hidden'; P.key = ''; P.bnds = null; P.lkey = '';
  pSetVis(P, 0);
}
function pDestroy(P, quiet) { // the window goes; it is taken out of the list first so its 'closed' event isn't taken for the person closing it
  if (!P) return;
  players.delete(P.id);
  if (miniGesture && miniGesture.P === P) stopMiniGesture();
  P.glideEnd = null; P.gliding = false; clearTimeout(P.swapTimer); clearInterval(P.fadeTimer); clearTimeout(P.revealTimer); P.onAck = null;
  const w = P.win; P.win = null;
  if (w && !w.isDestroyed()) w.destroy();
  if (quiet) return;
}
// Full screen for a player window (YouTube's full-screen button). The window is only as big as the video and can't be made a full-screen window of
// the system (it is see-through, has no frame and belongs to the app), so it is made as big as the screen it is on and put on top of everything;
// the page's full-screen player then fills it. When full screen ends, the window goes back to where it was.
function pFullscreen(P, on) {
  if (!pAlive(P)) return;
  if (on) {
    if (P.fs) return;
    const b = P.win.getBounds();
    P.fs = { bounds: b, mode: P.mode };
    stopMiniGesture();
    pOwn(P, false); // (not the app's own window any more: it covers the whole screen, other apps included)
    P.vis = -1; pSetVis(P, 1); // visible and clickable
    P.win.setBounds(screen.getDisplayMatching(b).bounds);
    P.win.setAlwaysOnTop(true, 'screen-saver');
    P.win.focus();
  } else {
    const f = P.fs;
    if (!f) return;
    P.fs = null;
    P.win.setBounds(f.bounds);
    P.key = ''; P.bnds = null; P.lkey = '';
    if (P.mode === 'docked') { P.vis = -1; pApplyDocked(P); }
    else if (P.mode === 'corner') pSend(P, 'mini:place', { mode: 'corner', ww: f.bounds.width, wh: f.bounds.height });
  }
}
function pBuild() {
  const { w, h, at } = miniPlace();
  const win = new BrowserWindow({
    width: w + MINI_PAD * 2, height: h + MINI_PAD * 2, x: at.x - MINI_PAD, y: at.y - MINI_PAD, show: false, transparent: true, backgroundColor: '#00000000',
    frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, hasShadow: false,
    skipTaskbar: true, alwaysOnTop: true, title: 'AREDL Desktop', focusable: true,
    webPreferences: { preload: path.join(__dirname, 'mini-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  const P = { id: 0, spare: true, win, mode: 'hidden', rect: null, covered: false, dim: false, vis: 1, owned: false, ready: false, key: '', lkey: '', load: null, gliding: false, glideEnd: null };
  win.setSkipTaskbar(true);
  win.setMenuBarVisibility(false);
  win.setOpacity(0); win.setIgnoreMouseEvents(true); P.vis = 0; win.showInactive(); // on screen but see-through, so the page counts as visible and the video plays
  win.setAlwaysOnTop(true, 'screen-saver');
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // the player's own "Watch on YouTube" links open in the default browser; nothing else may leave this window
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/((www\.|m\.)?youtube\.com|youtu\.be)\//i.test(url)) openExternalSafe(url);
    return { action: 'deny' };
  });
  win.webContents.on('enter-html-full-screen', () => pFullscreen(P, true));
  win.webContents.on('leave-html-full-screen', () => pFullscreen(P, false));
  // scrolling the wheel over a docked video scrolls the page under it (with the same kind of scroll: notched wheel or trackpad, and its speed)
  const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
  win.webContents.on('input-event', (_e, input) => {
    try {
      if (input.type !== 'mouseWheel' || P.mode !== 'docked' || P.fs || !mainWindow || mainWindow.isDestroyed()) return;
      const b = win.getBounds(), cb = mainWindow.getContentBounds(), z = mainWindow.webContents.getZoomFactor() || 1;
      mainWindow.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round((b.x + input.x - cb.x) / z), y: Math.round((b.y + input.y - cb.y) / z), deltaX: input.deltaX || 0, deltaY: input.deltaY || 0, wheelTicksX: num(input.wheelTicksX), wheelTicksY: num(input.wheelTicksY), accelerationRatioX: num(input.accelerationRatioX, 1), accelerationRatioY: num(input.accelerationRatioY, 1), hasPreciseScrollingDeltas: input.hasPreciseScrollingDeltas === true, canScroll: true });
    } catch { /* the page just doesn't scroll */ }
  });
  win.on('closed', () => {
    if (spareP === P) spareP = null;
    if (!P.spare && players.get(P.id) === P) { players.delete(P.id); if (miniGesture && miniGesture.P === P) stopMiniGesture(); P.win = null; toApp('player:closed', { id: P.id }); }
  });
  win.loadURL(`http://127.0.0.1:${localServerPort}/mini.html`);
  return P;
}
// A video needs a player window: the one made ahead of time (already loaded) when there is one, otherwise a new one.
function pCreate(id) {
  let P = spareP; spareP = null;
  const adopted = pAlive(P);
  if (!adopted) P = pBuild();
  P.spare = false; P.id = id;
  players.set(id, P);
  if (adopted) { const { w, h, at } = miniPlace(); P.win.setBounds(miniBoundsOf({ x: at.x, y: at.y, w, h })); }
  setTimeout(pPrewarm, 1500); // the next video gets one too
  return P;
}
// Makes the next player window now, out of sight, so a video starts without waiting for a window to be made and its page to load.
// Only while the corner player is the chosen way to play videos and the app is on screen; no request is made by it.
function pPrewarm() {
  if (pAlive(spareP)) { if (!cornerOn()) pDropSpare(); return; }
  if (!cornerOn() || !localServerPort || app.isQuiting) return;
  if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible() || mainWindow.isMinimized()) return;
  spareP = pBuild();
}
function pDropSpare() { const P = spareP; spareP = null; if (P && P.win && !P.win.isDestroyed()) P.win.destroy(); }
// Opening a level: a video usually follows, so the connection to YouTube is opened now (the page and the player then start faster) and the
// next player window is made. It is written to the request log; at most once every few minutes.
let lastVideoWarm = 0;
function warmVideo() {
  pPrewarm();
  if (Date.now() - lastVideoWarm < 4 * 60 * 1000) return;
  lastVideoWarm = Date.now();
  try {
    session.defaultSession.preconnect({ url: 'https://www.youtube.com', numSockets: 2 });
    logRequest({ kind: 'misc', what: 'Opened a connection to YouTube ahead of a video', url: 'https://www.youtube.com/', status: 200, ok: true, timestamp: Date.now() });
  } catch { /* the video just connects when it is asked for */ }
}
ipcMain.on('player:warm', (e) => { if (fromApp(e)) warmVideo(); });

// the app: load a video (its window is made if it hasn't one yet), place the window, pop out, send a command to YouTube, close
ipcMain.handle('player:load', async (e, o) => {
  if (!fromApp(e) || !o || !Number.isInteger(o.id)) return false;
  // a Medal clip or a Twitch video (played through their own embed addresses) instead of a YouTube video
  const kind = o.kind === 'medal' ? 'medal' : o.kind === 'twitch' ? 'twitch' : 'youtube';
  const tclip = kind === 'twitch' && o.tkind === 'clip';
  const ttime = typeof o.ttime === 'string' && /^[\dhms]{1,20}$/.test(o.ttime) ? o.ttime : '';
  const ap = o.autoplay === true;
  if (kind === 'medal' ? !(validMedalPart(o.mid) && (!o.mhash || validMedalPart(o.mhash)))
    : kind === 'twitch' ? !(typeof o.tid === 'string' && (tclip ? /^[\w-]{3,100}$/ : /^\d{3,15}$/).test(o.tid))
    : !validVid(o.vid)) return false;
  // Twitch only plays inside a page that names itself in `parent`: the player windows are served from 127.0.0.1, which Twitch accepts for that
  const url = kind === 'medal' ? `https://medal.tv/clip/${o.mid}${o.mhash ? '/' + o.mhash : ''}`
    : kind === 'twitch' ? (tclip ? `https://clips.twitch.tv/embed?clip=${o.tid}&parent=127.0.0.1&autoplay=${ap}&muted=false`
      : `https://player.twitch.tv/?video=v${o.tid}&parent=127.0.0.1&autoplay=${ap}&muted=false${ttime ? '&time=' + ttime : ''}`)
    : '';
  const load = {
    kind, standalone: o.standalone === true, canReturn: o.canReturn === true, url,
    vid: kind === 'medal' ? o.mid : kind === 'twitch' ? o.tid : o.vid, time: Math.max(0, Number(o.time) || 0), autoplay: o.autoplay === true, title: String(o.title || '').slice(0, 300), pad: MINI_PAD,
    rootCss: String(o.rootCss || '').slice(0, 20000), bodyCss: String(o.bodyCss || '').slice(0, 20000), bodyClass: String(o.bodyClass || '').slice(0, 2000),
  };
  let P = players.get(o.id);
  // a retry: a player window that never started, or has crashed, is replaced rather than asked again
  if (pAlive(P) && o.rebuild === true && (!P.ready || P.win.webContents.isCrashed())) { pDestroy(P, true); P = null; }
  if (!pAlive(P)) P = pCreate(o.id);
  P.load = load;
  if (P.ready) pInit(P);
  return true;
});
ipcMain.on('player:place', (e, p) => {
  const P = p && players.get(p.id);
  if (!fromApp(e) || !pAlive(P) || P.fs) return; // (a player in full screen stays as it is)
  if (p.mode === 'docked') {
    const r = p.rect || {}, c = r.clip || {};
    const v = [r.left, r.top, r.width, r.height, c.top, c.right, c.bottom, c.left].map(Number);
    if (!v.every(Number.isFinite) || v[2] < 40 || v[3] < 20 || v[2] > 4000 || v[3] > 4000) return;
    P.rect = { left: v[0], top: v[1], width: v[2], height: v[3], clip: { top: Math.max(0, v[4]), right: Math.max(0, v[5]), bottom: Math.max(0, v[6]), left: Math.max(0, v[7]) } };
    P.covered = p.covered === true; P.dim = p.dim === true;
    if (P.mode !== 'docked') pToDocked(P); else pApplyDocked(P);
  } else if (p.mode === 'hidden') {
    if (P.mode !== 'hidden' && !(p.minimise && pMinimise(P, p.minimise))) pHide(P);
  }
});
ipcMain.on('player:corner', (e, o) => { const P = o && players.get(o.id); if (fromApp(e) && pAlive(P) && !P.fs && P.mode !== 'corner' && (cornerOn() || o.force === true)) pToCorner(P, o.instant === true); });
ipcMain.on('player:cmd', (e, c) => {
  const P = c && players.get(c.id);
  if (!fromApp(e) || !pAlive(P) || typeof c.func !== 'string' || c.func.length > 40) return;
  pSend(P, 'mini:cmd', { func: c.func, args: c.args === undefined ? '' : c.args });
});
ipcMain.on('player:close', (e, id) => { if (fromApp(e)) pDestroy(players.get(id)); });

// the windows
ipcMain.on('mini:ready', (e) => { // its page has loaded: it gets the video to show
  const P = playerOf(e);
  if (!P) return;
  P.ready = true;
  if (P.load) pInit(P);
  P.key = ''; P.bnds = null; P.lkey = '';
  if (P.mode === 'docked') pApplyDocked(P); else if (P.mode === 'corner') pSend(P, 'mini:place', { mode: 'corner' });
});
ipcMain.on('mini:state', (e, st) => {
  const P = playerOf(e);
  if (P && st && typeof st === 'object') toApp('player:state', { id: P.id, state: typeof st.state === 'number' ? st.state : null, time: typeof st.time === 'number' ? st.time : null, error: typeof st.error === 'number' ? st.error : null });
});
ipcMain.on('mini:revealed', (e) => { const P = playerOf(e); if (P) pReveal(P); });
ipcMain.on('mini:placed', (e) => { const P = playerOf(e); if (P && P.onAck) P.onAck(); });
ipcMain.on('mini:glideDone', (e) => { const P = playerOf(e); if (P && P.glideEnd) P.glideEnd(); });
// Moving and resizing (popped out only): the page says when the pointer went down on the bar or a grip and when it came up; in between the window follows the cursor.
ipcMain.on('mini:gesture', (e, g) => {
  const P = playerOf(e);
  if (!P || P.mode !== 'corner' || !g || (g.kind !== 'move' && g.kind !== 'resize')) return;
  stopMiniGesture();
  if (P.gliding) return; // (a glide only lasts a moment)
  const win = P.win, c0 = screen.getCursorScreenPoint(), b0 = win.getBounds();
  const w0 = miniWidth, h0 = miniHeight(w0), left0 = b0.x + MINI_PAD, top0 = b0.y + MINI_PAD;
  let tick;
  if (g.kind === 'move') {
    const W = w0 + MINI_PAD * 2, H = h0 + MINI_PAD * 2;
    let lx = null, ly = null;
    tick = () => {
      const p = screen.getCursorScreenPoint(), x = left0 - MINI_PAD + p.x - c0.x, y = top0 - MINI_PAD + p.y - c0.y;
      if (x === lx && y === ly) return;
      lx = x; ly = y;
      win.setBounds({ x, y, width: W, height: H }); // the size is given every time, so it can't drift when crossing screens with a different scale
    };
  } else {
    const edge = String(g.edge || '');
    if (!/^(tl|tr|bl|br|t|b|l|r)$/.test(edge)) return;
    const sx = edge.includes('l') ? -1 : edge.includes('r') ? 1 : 0, sy = edge.includes('t') ? -1 : edge.includes('b') ? 1 : 0; // which way is "outwards"
    const wa = screen.getDisplayNearestPoint({ x: Math.round(left0 + w0 / 2), y: Math.round(top0 + h0 / 2) }).workArea;
    let lw = 0;
    tick = () => {
      const p = screen.getCursorScreenPoint();
      const byX = (p.x - c0.x) * sx, byY = (p.y - c0.y) * sy * (16 / 9); // a 16:9 picture grows with both pulls
      const grow = !sy ? byX : !sx ? byY : (Math.abs(byX) >= Math.abs(byY) ? byX : byY);
      const roomX = sx < 0 ? left0 + w0 - wa.x - 8 : wa.x + wa.width - 8 - left0; // the most room there is on the side it grows towards
      const roomY = (sy < 0 ? top0 + h0 - wa.y - 8 : wa.y + wa.height - 8 - top0) * 16 / 9;
      const w = Math.round(clampNum(w0 + grow, MINI_MIN, Math.max(MINI_MIN, Math.min(MINI_MAX, roomX, roomY))));
      if (w === lw) return;
      lw = w;
      const h = miniHeight(w);
      miniWidth = w;
      win.setBounds({ x: (sx < 0 ? left0 + w0 - w : left0) - MINI_PAD, y: (sy < 0 ? top0 + h0 - h : top0) - MINI_PAD, width: w + MINI_PAD * 2, height: h + MINI_PAD * 2 });
    };
  }
  miniGesture = { kind: g.kind, P, timer: setInterval(() => { if (!pAlive(P)) stopMiniGesture(); else tick(); }, 8) };
});
ipcMain.on('mini:gestureEnd', (e) => {
  const P = playerOf(e);
  if (!P || P.mode !== 'corner') return;
  const kind = miniGesture && miniGesture.kind;
  stopMiniGesture();
  const b = P.win.getBounds(), w = miniWidth, h = miniHeight(w);
  const at = miniFit(b.x + MINI_PAD, b.y + MINI_PAD, w, h, kind === 'move'); // kept on a screen; sticks to an edge only if let go very close to it
  if (at.x !== b.x + MINI_PAD || at.y !== b.y + MINI_PAD || b.width !== w + MINI_PAD * 2) P.win.setBounds({ x: at.x - MINI_PAD, y: at.y - MINI_PAD, width: w + MINI_PAD * 2, height: h + MINI_PAD * 2 });
  saveMiniPrefs({ width: w, sx: at.x, sy: at.y });
});
// "Close the player, keep playing": the window goes out of sight and the video carries on (sound only); the app decides how it comes back
ipcMain.on('mini:hide-keep', (e) => { const P = playerOf(e); if (P) toApp('player:hide', { id: P.id }); });
ipcMain.on('mini:close-self', (e) => { const P = playerOf(e); if (!P) return; const id = P.id; pDestroy(P); toApp('player:closed', { id }); });
// "Back to the level": the app opens the video's page, and the player docks over its video there
ipcMain.on('mini:return', (e) => {
  const P = playerOf(e);
  if (!P) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show(); mainWindow.focus();
  }
  toApp('player:return', { id: P.id });
});
// docked videos follow the app when it is moved, resized or brought back
function pwFollowMainWindow(mw) {
  ['move', 'resize', 'maximize', 'unmaximize', 'restore', 'minimize', 'show', 'hide', 'enter-full-screen', 'leave-full-screen'].forEach((ev) => mw.on(ev, () => { mwGeomCache = null; }));
  ['move', 'resize', 'maximize', 'unmaximize', 'restore', 'show', 'enter-full-screen', 'leave-full-screen'].forEach(ev => mw.on(ev, () => { for (const P of players.values()) { P.key = ''; P.bnds = null; P.lkey = ''; pApplyDocked(P); } }));
  mw.on('closed', () => { pDestroyAll(); if (paletteAlive()) paletteWin.destroy(); }); // (a hidden palette window must not outlive the app window)
}
function pDestroyAll() { [...players.values()].forEach(P => pDestroy(P, true)); pDropSpare(); }

let quitSynced = false;
app.on('before-quit', (e) => {
  app.isQuiting = true;
  pDestroyAll();
  stopPolling();
  if (macUpdater) macUpdater.onQuit(); // an update you chose "Later" for goes in as the app quits
  try {
    if (syncer.status().enabled && !quitSynced) {
      quitSynced = true;
      if (drive.active()) { e.preventDefault(); Promise.race([safeSync('push'), new Promise(r => setTimeout(r, 8000))]).catch(() => {}).finally(() => app.quit()); } // the upload needs a moment: quit once it is done
      else syncer.syncNow('push');
    }
  } catch { /* quitting anyway */ }
});
