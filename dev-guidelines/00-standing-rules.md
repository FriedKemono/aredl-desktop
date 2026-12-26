# Standing rules

These 16 rules apply to **every** change, however small. They are the owner's standing instructions for how the app is changed and delivered. The other files in this folder explain *how* (patterns, design, data); this file is the list of things that must always be true. When a rule here and another file seem to disagree, this file wins, and the other file should be corrected.

Read this file first, then the file for the kind of change you are making (`README.md` has the map).

| # | Rule | Short form |
| --- | --- | --- |
| 1 | Package commands | Always give `npm install` and `npm run dist` with a package |
| 2 | Pushing updates | When pushing, also give `npm run ship` |
| 3 | Version numbering | Pushing means raising `version` in `package.json` |
| 4 | Changelog | Always update the changelog when changing the app |
| 5 | File naming | `aredl-desktop-VERSION.zip`, version with dots |
| 6 | Cross-platform | Everything works on Windows and Mac |
| 7 | UI consistency | New UI copies existing UI |
| 8 | Neutral descriptions | Facts only, never “I want” |
| 9 | Multi-select consistency | Level panel changes also go to multi-select |
| 10 | Changelog dates | `DD-MM-YYYY` |
| 11 | Guidelines first | Read `dev-guidelines/` (starting with `README.md`) before changing anything |
| 12 | New settings sync | Every new setting is in the sync spec |
| 13 | Request log | Every outside request appears in the request log |
| 14 | Fix entries | Only for fixes to features from a previous version; concise |
| 15 | Extract folder | The package extracts to a folder named `aredl-desktop` |
| 16 | “Show me” | Changelog items get a “Show me” button where applicable |

---

## Delivery rules (1, 2, 3, 5, 15)

### 1. Package commands

Every time a package is presented, the build steps are given with it, at the end of the reply:

```
npm install
npm run dist
```

- `npm install` installs the dependencies; `npm run dist` (`scripts/dist.js`) builds for the computer it runs on: the Windows installer and portable `.exe` on Windows, the `.dmg` and `.zip` on a Mac. Neither publishes anything.
- The steps are given even when the change is small and even when the person has built the app many times.
- If build code is included in a reply, the built package itself is delivered too, unless the only request is for the code.

### 2. Pushing updates

“Pushing” (or “shipping”) an update is something the person asks for explicitly. Only then, a third command is given after the two above:

```
npm install
npm run dist
npm run ship
```

- `npm run ship` (`scripts/ship.js`) commits, pushes, tags `v<version>` and starts the release build on GitHub. It refuses to run when `renderer/releases.js` has no entry for the version in `package.json`, so rules 3 and 4 must be done first.
- Without an explicit request to push, `npm run ship` is **not** mentioned, and the version is not raised (rule 3).
- Follow-up changes the person asks to keep “inside” a version that is not pushed yet stay in that version: no bump, same changelog entry (updated, not duplicated).

### 3. Version numbering

When an update is pushed:

1. Raise `version` in `package.json`. Patch for fixes and small additions (1.3.7 → 1.3.8); minor for a larger group of features (1.3.x → 1.4.0); the person may name the version outright, and then that number is used.
2. Add a matching entry at the top of `APP_RELEASES` in `renderer/releases.js` (rule 4).
3. The two must agree: `tests/releases.test.js` and `npm run ship` fail otherwise.
4. The file name of the package uses the same number (rule 5).

Changes that are not pushed (work in progress, review packages, changes kept inside the current unpushed version) do not raise the number.

### 5. File naming

A package is named **`aredl-desktop-VERSION.zip`**, with the version written with dots.

- Correct: `aredl-desktop-1.3.7.zip`
- Wrong: `aredl-desktop-1_3_7.zip`, `aredl-desktop-1.3.7-final.zip`, `aredl-desktop-v1.3.7.zip`, `aredl-desktop.zip`
- No suffix or prefix of any kind, even for a work-in-progress package.
- The number is the `version` in `package.json` of that package.

### 15. Extract folder

Unzipping the package must produce **one folder named exactly `aredl-desktop`** (not `aredl-desktop-1.3.7`, not the files loose in the current folder). Everything lives inside it, including `package.json`, so `npm install` runs from inside that folder.

How to build the zip correctly: put the project in a folder called `aredl-desktop` and zip that folder, from its parent.

```
zip -r aredl-desktop-VERSION.zip aredl-desktop -x "aredl-desktop/node_modules/*" "aredl-desktop/dist/*"
```

`node_modules/` and `dist/` are never part of a package. Hidden files that belong to the project (`.github/`, `.gitignore`) are.

---

## Change rules (4, 6, 7, 8, 9, 10, 14, 16)

### 4. Changelog

Every change to the app is recorded in `renderer/releases.js`. This one list feeds the in-app “What’s new” window, the notes on each GitHub release and the “update ready” prompt, so it must always be accurate.

- A new entry goes at the **top** of `APP_RELEASES`, for the version being worked on. If that version already has an entry (the work is kept inside an unpushed version), add to that entry or rewrite its item; do not create a second entry for the same version.
- Item format: `[type, text, title, spot]`
  - `type`: `'new'` (did not exist before), `'improved'` (existing behaviour got better), `'fixed'` (something was broken, see rule 14).
  - `text`: one to three sentences, plain and factual (rule 8).
  - `title`: very short, 1–4 words, shown in bold, no full stop. **Every** item has one, old items included.
  - `spot`: optional id of a spotlight for the “Show me” button (rule 16).
- A change that is reworked within the same version updates its existing item instead of adding a second one.
- Changes that are not visible to a user of the app (these guidelines, tests, internal refactors) do not get a user-facing changelog entry, because the changelog is shown to users. They are still named in the reply that delivers them.

### 6. Cross-platform compatibility

Windows and Mac are **one code base**. A change is not finished until it works on both.

- Differences go through `process.platform` in the main process and `body.mac-titlebar` (or the equivalent class) in CSS, never through separate files or copies.
- No hard-coded Windows paths (`C:\…`, backslashes) or Mac-only paths without a guard. Use `path.join`, `app.getPath(...)` and `os.homedir()`.
- Check keyboard shortcuts on both: `Ctrl` on Windows is `Cmd` on Mac (`CommandOrControl`).
- Check windows and title bars on both: the Mac has its own traffic-light buttons, and the real top-bar setting must look right there too.
- Anything the app writes, launches or opens (game folders, Steam, Geometry Dash, notifications, the tray or menu bar) is checked for what the other platform does.
- Features that cannot exist on one platform are hidden or explained there, never left as a broken button. The reply says so when that happens.
- Packaging touches both targets: a new run-time file is listed in `package.json → build.files` (renderer files are covered by `renderer/**/*`), which applies to both builds.

### 7. UI consistency

All new UI follows the design and styling of the existing UI, unless a change explicitly says otherwise.

- Use the components, classes, tokens and helpers in `02-design-system.md` and `07-follow-existing.md`. Do not invent a second style for something that already exists (a button, a chip, a dropdown, a dialog, a close button, a text box).
- Find the nearest existing feature and match its sizes, shapes, copy, hover/focus behaviour, empty states and plumbing.
- Colours use the tokens and `rgba(var(--ov), …)`, never fixed white or black. Check the Light theme and a dark one, the glass themes and Lite mode.
- Radii use the roundness tokens; sizes scale with the interface size setting; animations and blurs stop in Reduce motion and Lite mode.
- Existing settings that cover the kind of content being added apply to the new content (`07-follow-existing.md`, “Existing settings decide how new content looks and behaves”).
- When an exception is requested (“make this look different”), only the requested difference is made; everything else still follows the existing style.

### 8. Neutral descriptions

All descriptions and changelog entries are **factual and unbiased**. They describe what the change does and never mention what a person wanted, asked for or prefers.

| Do not write | Write instead |
| --- | --- |
| “Added a refresh button because I wanted one on every tab.” | “Every tab has a refresh button.” |
| “As requested, the song menu now…” | “The song menu now…” |
| “Fixed the annoying lag.” | “Scrolling in Settings no longer stutters while the Shader backdrop is on.” |
| “A much nicer way to filter.” | “Tags can be set to must have or must not have.” |

- Applies to changelog items, release titles, Settings descriptions, tooltips, popups, spotlight text, tour text, command-palette hints and code comments that describe behaviour.
- No judgement words (better, nicer, annoying, awesome, finally), no first or second person about the request, no apologies.
- Third person, present tense, concrete. Say what something is or does and, where it matters, what it costs (a request, a download).
- Wording style (sentence case, `’` and `“ ”`) is in `05-writing.md`.

### 9. Multi-select consistency

Whatever changes in the level panels (single level and range) also applies to the multi-select interface, unless the change says otherwise.

- Buttons, the song menu, pictures, packs, tags, raw API responses, GD level details, the follow button, transitions and caption-bar controls: if one has it, the other has it.
- The transition rules apply as well: new level-page elements carry `data-fx` / `data-fx-key` and are written through `morphPanel()` / `setPanelHtml()` (`03-patterns.md`, “Level page transitions”).
- The reply states where each change was made, so it is clear both places were touched; when something intentionally differs, it says why.

### 10. Changelog date format

All changelog dates are **`DD-MM-YYYY`** with leading zeros: `17-12-2026`, never `2026-12-17`, `12/17/2026` or `17 Dec 2026`. This covers `date:` in every `APP_RELEASES` entry (old ones included), dates written inside item text, and release notes generated from them. The date is the day the version was written or pushed.

### 14. Fix entries

A `fixed` item is added to the changelog **only if the fix is for a feature from a previous version**.

- If the bug is in something that is new in the version being written (not yet released), fix it without an entry and let the feature’s own `new` item describe it as it ships.
- Fix descriptions are **concise**: one short sentence saying what was wrong or what now works. No story of how it was found.
- Fixes to a feature that shipped earlier: `['fixed', 'Rank history now works out the rank against the leaderboard instead of reading it from the profile.', 'Rank history', 'rank-history']`.
- A feature that is reworked within its own first version updates its own item (rule 4) rather than gaining a `fixed` line.

### 16. “Show me” in the changelog

Changelog items get a **“Show me”** button wherever one applies.

- It applies when the change added something the person can click or open: a button, a setting, a tab, a window, a menu item, a new place on a level page. It does not apply to things with nowhere to point (a speed-up, an invisible fix).
- To add it: give the item a 4th value, the id of a spotlight, and add that spotlight to `SPOTLIGHTS` in `tour.js` (fields as a tour step: `tab`, `target`, `side`, `title`, `body`, `before`, `needsLevels`). Keep the body to about two sentences; the changelog text is the full description. Wording follows rule 8.
- The spotlight must point at the real element, on both platforms and in both the single-level and multi-select view where relevant.
- `tests/releases.test.js` fails when an id has no spotlight, so check by hand that every `spot` id exists in `SPOTLIGHTS`.
- Details: `03-patterns.md`, “Update highlights (“Show me”)”.

---

## Process and data rules (11, 12, 13)

### 11. Guidelines first

Before making any change:

1. Read `dev-guidelines/README.md`.
2. Read this file.
3. Read the file for the kind of change: design → `02-design-system.md`, a new tab / setting / modal / menu item → `03-patterns.md`, stores / sync / API → `04-data.md`, wording → `05-writing.md`, songs / game files → `08-nongs-jukebox-and-game-files.md`.
4. Read `07-follow-existing.md` and find the closest existing feature before building anything new.
5. Finish with `06-checklist.md`.

When a change creates a new convention or settles a disagreement, the decision is written into the matching file here so it stays settled. The folder is **not shipped to users** (`package.json → build.files` is a whitelist that does not list it), so editing it never needs a version bump or a changelog entry.

### 12. New settings sync

Every new setting is added to the sync and export spec (`SPEC` in `settings-transfer.js`) unless it only makes sense on one computer.

- Each `SPEC` entry has a `check` that cleans an imported value; anything not listed is never exported or synced.
- The setting is wired on start and on change, has a Settings description (rule 8) and a command-palette entry.
- Left out on purpose: values that depend on the screen or computer (`uiScale`, `navTop`, paths such as `gdSongsDir`), measured values (`rateLimitHits`, peaks), state that is not a preference (`tourSeen`, `lastSeenVersion`, …) and window positions.
- The API key is **never** exported or synced.
- New lists the person keeps need a store, a transfer section and a sync part (`04-data.md`).
- Settings that exist on only one platform must be handled safely when imported on the other.
- When a setting is meant to stay local, the reply says why it was left out of `SPEC`.

### 13. Request log

Every request the app makes to the outside is shown in the request log in Settings (the **Request log** card, with **Other requests** for non-AREDL hosts).

- AREDL API calls are logged by the main process automatically through the normal API helpers.
- Everything else goes through `miscFetch(url, options, what)`: YouTube searches and connections (`yt:search`, `warmVideo()`), song lookups (the game server first, Newgrounds only if that fails), Google Drive, the GD level details lookup, update checks, gdbrowser rate images and any other web look-up.
- Pictures the page loads itself report through `logPic(url, ok)`; avatars through `logPicRequest`.
- A request’s log line names what it is for (`describeRequest` / `describeMisc`) and, where a level or song is involved, which one.
- No hidden requests. If a feature can reach the web in any way, it is logged, and it appears under the right place in the log (`LOG_PLACES`).
- Requests are also kept to a minimum: cache, derive from loaded data, load only what is on screen, never before it is shown (`04-data.md`).

---

## Delivering a change

1. Read the guidelines (rule 11).
2. Make the change on both platforms (6), matching existing UI (7), including multi-select (9), with new settings synced (12) and every request logged (13).
3. Pushing? Raise the version (3) and write the changelog entry with a short bold title, a `DD-MM-YYYY` date, neutral text and “Show me” where it applies (4, 8, 10, 14, 16). Not pushing? Keep the version and update the unpushed entry if the app changed.
4. Syntax-check every changed `.js` file (`node --check`). Deliveries are checked by syntax only; the tests are not run as part of a delivery (`npm test` stays available to run locally).
5. Build the package: folder `aredl-desktop`, zip named `aredl-desktop-VERSION.zip` (5, 15).
6. Present the package and end the reply with the build steps: `npm install` and `npm run dist` (1), plus `npm run ship` only if pushing (2).
7. Name, in the reply, the existing feature the change was modelled on and what was touched on each platform and in multi-select.
