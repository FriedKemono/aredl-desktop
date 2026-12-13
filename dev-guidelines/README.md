# AREDL Desktop – developer guidelines

For people (and tools) working on the app. This folder is **not** part of the packaged app: `package.json → build.files` is a whitelist and does not list it, so it never reaches users.

| File | What it covers |
| --- | --- |
| [01-project.md](01-project.md) | Files, the two processes, IPC, scripts, versions, shipping |
| [02-design-system.md](02-design-system.md) | Colours, themes, controls, components, z-index map, motion |
| [03-patterns.md](03-patterns.md) | How to add a tab, a setting, a modal, a menu item, a tour step, … |
| [04-data.md](04-data.md) | Settings, stores, export/import, Google Drive sync, API and picture sources |
| [05-writing.md](05-writing.md) | Wording rules for the UI, the changelog and descriptions |
| [06-checklist.md](06-checklist.md) | What to check before a change is delivered |
| [07-follow-existing.md](07-follow-existing.md) | How to model new content on what the app already does, and how to settle two parts that disagree |
| [08-nongs-jukebox-and-game-files.md](08-nongs-jukebox-and-game-files.md) | Nongs, the Song File Hub index, Jukebox's files and format, Geometry Dash's song folder, the Off/Safe/Risky setting, the one backup |

Rules that apply everywhere:

1. **Windows and Mac are one code base.** Every change must work on both. Platform differences go through `process.platform` / `body.mac-titlebar`, never separate files.
2. **New UI copies existing UI.** Use the components in `02-design-system.md`. Do not invent a second style for something that already exists. Model new content on the nearest existing feature (`07-follow-existing.md`).
3. **Multi-select matches single-level.** Whatever changes in the level panel (buttons, packs, pictures, raw responses) also applies to multi-select, unless a change says otherwise.
4. **No request that isn't needed.** Cache, derive from data already loaded, and load only what is on screen. See `04-data.md`.
5. **Neutral wording.** Descriptions and changelog text state facts. They never mention what a person wanted or asked for.
6. **Every update needs a version bump and a changelog entry.** See `01-project.md`.
7. **New settings are synced** (`SPEC` in `settings-transfer.js`) unless they only make sense on one computer. See `04-data.md`.
8. **Every outside request is shown in Settings › Request log**, including YouTube searches and any other web lookups (`miscFetch` / `logPic`). See `03-patterns.md`.
9. **Everything new on a level page has its transition.** Each new element of the level panel (single level or range) carries `data-fx` and `data-fx-key`, and every place that changes it goes through `morphPanel()`. See “Level page transitions” in `03-patterns.md`.
10. **Existing settings apply to new content.** Styling, behaviour and preferences that a setting covers also govern everything added or changed. See “Existing settings decide how new content looks and behaves” in `07-follow-existing.md`.
11. **Read this folder first.** Start with this file, then the one for the kind of change (design → `02-design-system.md`).
