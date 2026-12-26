# Security, links and secrets

Rules for anything that opens a window, a link, a file or a network connection, or that handles the API key.

## Links and windows: nothing opens inside the app except the YouTube player

- Every link that leaves the app opens in the **default browser**. Nothing external is ever shown inside an app window; the only outside content shown in the app is the YouTube player (embed).
- The main window enforces this in `main.js`: `setWindowOpenHandler` denies the new window and hands the address to `openExternalSafe(url)`, and `will-navigate` cancels any navigation away from the local server (`http://127.0.0.1:<port>`) and does the same.
- `openExternalSafe` only passes `http:` and `https:` addresses to `shell.openExternal`. Other protocols are never opened from a link the page or an API supplied. A fixed address the app builds itself (for example a Spotify search) is the one exception, and it falls back to the web address when the app is not installed.
- New links in the page are normal `<a href target="_blank" rel="noopener">` elements or go through `openExternalSafe` in a handler; never `window.open` to an inside window and never `location.href = …` to an outside address.
- Every other `BrowserWindow` the app creates (the command palette, the corner player, the card window, a new one of any kind) also denies `window.open` and cancels `will-navigate` (`preventDefault`), as the palette and player windows already do.
- The new window of a feature that must show outside content (none exist today) needs the owner's explicit approval before it is built.

## New windows

Copy the existing `webPreferences` exactly: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and a preload that exposes only the functions the window needs (`preload.js`, `mini-preload.js`, `palette-preload.js`). Do not turn any of the three off to make something easier. `backgroundThrottling: false` is only for a window that must keep playing while hidden (the corner player).

## The bridge (IPC)

- The page can call only what `preload.js` exposes. Adding a call: handler in `main.js` (`ipcMain.handle`), wrapper in the preload, use in the page (`01-project.md`).
- **Validate every argument in the handler**: type, range, length, allowed values. Treat what the page sends as untrusted, because it also renders data from outside (API text, song names, descriptions).
- **The page sends keys and IDs, never paths or URLs.** The main process works out the file or address from them. For files this is a hard rule (`08-nongs-jukebox-and-game-files.md`, section 13); it applies everywhere.
- Escape everything that comes from the API or the web before it goes into HTML (`escapeHtml`), including names, notes, descriptions and error text.

## Secrets

- The API key lives only in `credentials.bin`, encrypted with the OS (`safeStorage`). It is never exported, synced, written to the request log, shown in an error message or put in a changelog or description.
- The Google client secret is in `drive-config.local.js`, which is in `.gitignore`. It reaches builds through the repository secrets (`.github/workflows/build.yml`). Never write a real secret into any other file, test or guideline.
- A saved client on the computer must never override the built-in one (`04-data.md`, “Google client”).
- Nothing the app reads from the web is run as code or trusted as a path.

## Checklist for a change that touches this area

- [ ] No link opens inside an app window (external links use `openExternalSafe` or a normal link).
- [ ] Any new window has `contextIsolation`, `sandbox`, `nodeIntegration: false`, and denies new windows and navigation.
- [ ] Every new IPC handler validates its arguments; the page sends no paths or URLs.
- [ ] Text from the API or web is escaped before it is put in HTML.
- [ ] No secret is exported, synced, logged or written to a file that is committed.
