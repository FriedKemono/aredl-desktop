# Compatibility, dependencies and release

## Data from older versions

Files in the user data folder outlive the version that wrote them, and two computers that sync can run different versions (Windows and Mac are often a release apart). So:

- **Read defensively.** A setting may be missing (`appSettings.key` is `undefined` until it is saved), a store may be empty, and an entry may lack a field added later. Every new field has a default and is read with a fallback.
- **Never assume the shape.** `loadSettings()` returns `{}` for a missing or damaged `settings.json`, and keeps keys it does not know. A store entry from an older version is cleaned on load (the `CLEAN` functions in `settings-transfer.js`) rather than used as is.
- **Do not rename or remove a saved key or file without a migration** that reads the old one, writes the new one and keeps working if both exist. Dropping support for old data needs the owner’s approval.
- **Changing the shape of a synced setting or list** also changes `SPEC` / `CLEAN` and `sync.js`. An older app that does not know the new field must ignore it (anything not in `SPEC` is never imported) and must not lose the rest.
- **Windows-only and Mac-only settings** are skipped with a reason on the other platform and never break an import or sync.
- A change that affects what is saved says so in the reply, so the effect on existing users is clear.

## Dependencies

- The app has one run-time dependency (`electron-updater`) and two build-time ones (`electron`, `electron-builder`). Keep it that way unless there is a clear reason.
- A new package goes in `dependencies` only if it is used while the app runs, otherwise in `devDependencies`. Pin to a version that has existed for a while rather than the newest release.
- Every new package is mentioned in the reply with what it is for. Prefer a few lines of code over a package.
- `package.json → build.files` is a whitelist: a new run-time file outside `renderer/**/*` must be added there (`01-project.md`).

## Building and shipping

- `npm install` then `npm run dist` builds for the computer it runs on (`scripts/dist.js`): the installer and portable `.exe` on Windows, the `.dmg` and `.zip` on a Mac. It empties `dist/` first and retries once after a short wait, because antivirus can hold the installer open. It publishes nothing.
- `npm run ship` (`scripts/ship.js`) runs only after the version is raised and `renderer/releases.js` has an entry for it. It commits, pushes, tags `v<version>` and starts the release build. It connects an extracted zip (which has no `.git`) to the repository named in `package.json → build.publish` first.
- On GitHub (`.github/workflows/build.yml`): a push to the main branch builds the Windows `.exe` as a downloadable artifact; a tag `v*` builds and publishes the release (Windows first, the Mac files a few minutes later).
- The Google client comes from the repository secrets (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) and is written to `drive-config.local.js` during the build. That file is not committed.

## Mac specifics

- The Mac app has no paid Apple certificate. `scripts/adhoc-sign.js` (run after packing, only on a Mac) gives it a free ad-hoc signature, which Apple Silicon needs to start the app.
- `electron-updater` cannot update an app signed that way, so `mac-updater.js` does it: it asks GitHub for the newest release, downloads the Mac `.zip` in the background, asks “Restart now / Later” and swaps the app in when it quits. It checks 8 seconds after start-up and every 4 hours, and from Settings › About. If the app cannot replace itself (it runs from the disk image or an unwritable folder) it offers the download page.
- A Mac can only be built on a Mac or by the GitHub macOS runner; on Windows the Mac files come from GitHub after a tag is pushed.
- Mac-specific behaviour (title bar, traffic lights, `Cmd` shortcuts, trackpad swipes, paths) goes through `process.platform` and `body.mac-titlebar` (`00-standing-rules.md`, rule 6).

## Checklist

- [ ] Every new saved field has a default and is read with a fallback; nothing saved was renamed or removed without a migration.
- [ ] A synced change is in `SPEC` / `CLEAN` / `sync.js` and an older app ignores it safely.
- [ ] No new package without a stated reason; a new run-time file is in `build.files`.
- [ ] A change to packaging, signing or updating was checked for both Windows and Mac.
