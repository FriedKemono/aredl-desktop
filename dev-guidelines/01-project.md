# Project

## Layout

```
main.js              Electron main process: windows, tray, IPC handlers, API calls, local file server, song lookups, floating player
preload.js           the only bridge the page has: window.aredl.* (contextIsolation on)
mini-preload.js      the same for the corner player window: window.aredlMini.*
settings-transfer.js what can be exported/imported and synced: SPEC (settings), SECTIONS (lists), cleaning, combining
sync.js              Google Drive sync engine (what changed, merge rules, backups, preview)
drive.js             Google Drive access (sign-in, folder, upload/download)
drive-config.js      built-in Google client; drive-config.local.js holds the secret (never commit real secrets elsewhere)
mac-updater.js       update checks on Mac
renderer/
  index.html         all markup (tabs, settings, templates)
  styles.css         all styles (one file)
  app.js             the app: state, tabs, list, level panel, profile, records, settings wiring
  features.js        extras: modals (fx.openModal), command palette, pick a level, filters, lists, sync UI, refresh popup
  packs.js           Packs tab, pack view, packs of a level
  card.js            the cards (level, profile, list, recap): canvas drawing and their window
  death-tracker.js   (main process) reads the Geode mod Death Tracker's files, read only
  notes.js           Personal list › Notes page (notes and a day counter per level)
  compare.js         Compare with me (a profile against your own completions)
  queue.js           the video queue (plays in the corner player)
  extras.js          desktop notification settings and click handling, Display problems settings, the update notice
  panel-fx.js        the level panel transition engine (window.PanelFx): measures the panel, runs a change, animates it (see 03-patterns.md)
  pure.js            pure functions with no page or Electron needed (also loaded by the tests): rate peaks, notification grouping, release-note parsing, …
  tour.js            the guided tour
  whatsnew.js        the "What's new" window
  releases.js        changelog (APP_RELEASES)
  mini.html/.js      the corner player window (always a window of its own)
  palette.html/.js   the command palette window used by the global key (not on a Mac)
palette-preload.js   the bridge for the palette window
tests/               `npm test` (node --test): pure.js, settings-transfer.js, the notification queue, rate limits, the changelog, the card layouts
scripts/             dist.js, ship.js, publish-release.js, release-notes.js, adhoc-sign.js
```

Renderer scripts are plain scripts (not modules) loaded in this order: `countries.js, releases.js, pure.js, panel-fx.js, app.js, features.js, packs.js, extras.js, card.js, compare.js, notes.js, queue.js, tour.js, whatsnew.js`. Top-level `const`/`let`/`function` in one are visible to the later ones. Code that runs at load time may only use things defined earlier.

## Two processes

- **Main** owns anything that touches the disk, the network (except images), the OS, windows and secrets.
- **Renderer** owns the UI. It never reads files or calls APIs itself. It calls `window.aredl.something()`.

Player windows: `pPrewarm()` in `main.js` keeps one spare, hidden player window ready (only while the corner player is chosen); `pCreate(id)` takes it, so a video does not wait for a window. `warmVideo()` (called when a level is opened) also opens the YouTube connection and writes it to the request log.

Adding a call: handler in `main.js` (`ipcMain.handle('area:name', …)`), a wrapper in `preload.js`, use it in the renderer. Validate every argument in the handler (type, range, length). Events from main to the page use `webContents.send` and `ipcRenderer.on` wrappers in `preload.js`.

The page is served from a local server (`http://127.0.0.1:<port>`), not `file://`. That keeps embeds working and lets canvases read same-origin pictures (the custom backdrop is served at `/_bg/current`).

## Scripts and versions

- `npm install`, `npm run dist` builds the installers.
- `npm run ship` bumps nothing by itself: it expects the version in `package.json` to be new and a changelog entry for it in `renderer/releases.js`, then builds and publishes.
- **Pushing an update:** bump `version` in `package.json` **and** add the entry at the top of `renderer/releases.js`. `scripts/release-notes.js` turns that entry into the release notes.
- Package files delivered for review are named `aredl-desktop-VERSION.zip` (version with dots, no suffix).
- `package.json → build.files` is a whitelist. A new file the app needs at run time **must be added there** (renderer files are covered by `renderer/**/*`).

## Changelog format (`renderer/releases.js`)

```js
{
  version: '1.1.3',
  date: '21-11-2026',            // DD-MM-YYYY
  title: 'Short headline for the release',
  items: [
    ['new' | 'improved' | 'fixed', 'One or two factual sentences.', 'Very short title'],
  ],
}
```

Every item has a very short title (1–4 words). The title shows in bold before the text in "What's new" and in the release notes.

## Installs (Quick Launch mod)
`mod-install.js` (file handling), `renderer/installs.js` (Settings › Installs), handlers `mod:*` in `main.js`. Releases come from FriedKemono/quicklaunch. Only `local.quicklaunch.geode` is ever written, after a size and SHA-256 check, with a backup in the data folder; refused while the game runs or with `gdTamper` off. The Open buttons (`openGdHtml` in `renderer/app.js`, `mod:open`) launch the game with `--geode:local.quicklaunch.level|profile=ID`; profiles look up the account ID by player name on the game server. If the game is running, `sendRequest` writes `local.quicklaunch.request` in the mods folder instead (needs `gdTamper` not off; mod 1.0.1 or later).
