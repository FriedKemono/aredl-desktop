# AREDL Desktop – developer guidelines

For people (and tools) working on the app. This folder is **not** part of the packaged app: `package.json → build.files` is a whitelist and does not list it, so it never reaches users.

| File | What it covers |
| --- | --- |
| [00-standing-rules.md](00-standing-rules.md) | The 16 standing rules for every change: packages and commands, versions, changelog, naming, platforms, wording, settings sync, request log |
| [01-project.md](01-project.md) | Files, the two processes, IPC, scripts, versions, shipping |
| [02-design-system.md](02-design-system.md) | Colours, themes, controls, components, z-index map, motion |
| [03-patterns.md](03-patterns.md) | How to add a tab, a setting, a modal, a menu item, a tour step, … |
| [04-data.md](04-data.md) | Settings, stores, export/import, Google Drive sync, API and picture sources |
| [05-writing.md](05-writing.md) | Wording rules for the UI, the changelog and descriptions |
| [06-checklist.md](06-checklist.md) | What to check before a change is delivered |
| [07-follow-existing.md](07-follow-existing.md) | How to model new content on what the app already does, and how to settle two parts that disagree |
| [08-nongs-jukebox-and-game-files.md](08-nongs-jukebox-and-game-files.md) | Nongs, the Song File Hub index, Jukebox's files and format, Geometry Dash's song folder, the Off/Safe/Risky setting, the one backup |
| [09-security-and-links.md](09-security-and-links.md) | Links open in the browser (only YouTube inside), new windows, IPC validation, secrets |
| [10-performance.md](10-performance.md) | Painting, layout, lists, start-up, timers and memory rules |
| [11-compatibility-and-release.md](11-compatibility-and-release.md) | Data from older versions, dependencies, building, shipping, Mac signing and updates |

The standing rules are numbered **1–16 in [00-standing-rules.md](00-standing-rules.md)**. Those are the only numbered rules: other files that say “rule 12” mean that list. Read it first; it covers packages and commands, versions, the changelog, file naming, both platforms, UI consistency, neutral wording, multi-select, settings sync, the request log, fix entries and “Show me”.

Project conventions that sit on top of those (each explained in the file named):

- **Windows and Mac are one code base**; platform differences go through `process.platform` / `body.mac-titlebar`, never separate files.
- **New UI copies existing UI**; model new content on the nearest existing feature (`07-follow-existing.md`).
- **No request that isn’t needed**: cache, derive from data already loaded, load only what is on screen (`04-data.md`).
- **Everything new on a level page has its transition**: `data-fx` and `data-fx-key`, and every write goes through `morphPanel()` (`03-patterns.md`, “Level page transitions”).
- **Existing settings apply to new content** (`07-follow-existing.md`, “Existing settings decide how new content looks and behaves”).
- **Links open in the browser, windows stay locked down, secrets stay out of files** (`09-security-and-links.md`).
- **Do not make the app slower** (`10-performance.md`) **or break data saved by older versions** (`11-compatibility-and-release.md`).
