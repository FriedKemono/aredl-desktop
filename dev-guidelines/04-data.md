# Data, settings, sync and sources

## Where things live (user data folder)

| What | File |
| --- | --- |
| settings | `settings.json` (all keys, portable or not) |
| account / API key | `credentials.bin` (encrypted by the OS; **never** exported or synced) |
| favourites, lists, filters, following, personal list, picture overwrites … | `<store name>.json` via `getStore` / `setStore` |
| song names | the song cache (`song:getCache`) |
| custom backdrop | `custom-bg.<ext>` (served at `/_bg/current`, up to 500 MB) |
| saved level data | `level-data-<kind>.json` (kinds: `detail`, `creators`, `history`, `packs`, `copies`, `records`, `gd`); never exported or synced |
| sync state | `sync-state.json`; backups of anything a sync replaced: `sync-backups/` (latest 40) |

## Export / import and sync

`settings-transfer.js` is the single definition of what can leave the computer:

- `SPEC` = portable settings (each with a `check` that cleans a value; anything not listed is never exported).
- `SECTIONS` = the lists. Each has a cleaner (`CLEAN`), a key function (`KEY`, exported as `ITEM_KEY`) and a cap.
- Import plans are built by `planImport`; combining (add / replace / merge) by `combine`.

Object settings (for example `levelCard`, `navLayout`) clean each field in their `check`, and `null` is accepted where “back to the default” is a valid saved state.

Not everything is a setting: the video queue is in memory only, on purpose. New settings in this area: `uiScale`, `themeAuto`, and one options object per card kind (`levelCard`, `profileCard`, `listCard`, `recapCard`).

`sync.js` uses the same cleaners for the file in the Drive folder. Modes: `full`, `save` (this app replaces the folder), `load` (the folder replaces this app), `push` (background: only send changes; report what waits), `check` (look only, never write). `preview()` lists the differences without changing anything. A part is "really big" when it grew/shrank by ≥ 20 items and ≥ 50 %, or lost everything from 10+ items; the timer asks before saving those.

Timers (Settings → Sync): the save timer runs only when something changed locally (a local hash comparison, no request); the check timer is one small request and never uploads. Linked = one timer doing both.

## Google client

`drive.js` `client()`: the client built into the app (`drive-config.js` + `drive-config.local.js`) always wins. A client saved on the computer is only used when the app has none of its own, and is deleted at start-up when the built-in one exists.

## AREDL API

Base `https://api.aredl.net/v2/api/`, prefix `aredl` (Classic) or `arepl` (Platformer) — use `apiPrefix(mode)`. Endpoints are built in `ENDPOINTS` in `main.js`. Level ids in paths can be the internal id, the game level id, or the position; two-player versions use `_2p` after the game id.

- `pack-tiers`: tiers (`id, name, color, placement`) each with `packs` (`id, name, points, levels[]`); levels carry `level_id`, `two_player`, `position`, `points`, `status`, `completed_by_user`.
- `levels/{id}/records?page=N&per_page=100`: a level's records, 100 per request. The Records list loads up to 50 requests (5,000 records) on its own and shows 50 per page; a button loads the next 50 requests.
- `levels/{id}/packs`: `[{ id, name, tier: { id, name, color } }]`.
- Mutual victors (`records/mutual-victors`) is staff-only; not used.

## Saved level data

Every per-level request goes through `levelCached(kind, mode, id, extra, fetcher, opts)` in `main.js` (`LEVEL_LOADERS` has one loader per kind; the IPC handlers and the background download both use them). A saved answer younger than `levelCacheDays` (default 7, 0 = never) is returned without a request; otherwise it is asked for (`apiFetch` / `miscFetch`, so it is **logged as always**), saved, and returned. If asking fails the old answer is used (`staleOk`; the download passes `staleOk: false`). Keys include signed in or not, the list, the id and, for records, the page. Files are written a few seconds after the last change and when the app quits.

- Settings (all synced): `levelCache` (on unless switched off), `levelCacheDays`, `levelDlAuto`, `levelDlKinds` (`{ kind: bool }`; level details on unless switched off, the rest off). Settings › Level data.
- Download all (`levelDl:start`): one level at a time, only the chosen kinds, skipping what is saved, 350 ms after any level that had to be asked for, records paged until a short page, a pause and retry on 429, and a stop after repeated failures. Game server details are skipped while Settings › GD level details is off.
- Reload (Refresh window › Selected level’s data, and the Level info refresh for what is selected): `forgetLevelsData(levels)` clears the in-memory caches and calls `levelCache:forget` with both ids of each level (`level_id` and `id`); then the level is shown again.
- A cached answer makes no request, so it has no log entry. A new per-level request must be added as a loader in `LEVEL_LOADERS`, not called with `apiFetch` directly.

## GD level details

Settings › GD level details (`gdDetails`, synced, on unless switched off). A level's length, objects, downloads, likes, rate type and in-game description come from the **game server** (`gd:getLevel` in `main.js`: `getGJLevels21.php`, `str=<game level id>`, `type=0`, logged by `miscFetch`), parsed by `Pure.parseGdLevel`. **gdbrowser.com is never used for the data**, only for the rate pictures: `https://gdbrowser.com/assets/difficulties/demon-extreme[-featured|-epic|-legendary|-mythic].png` (Rated has no suffix); they are logged through `logPic` as “GD rate picture”.

- One request per level, only while the setting is on (`loadGdLevel` returns without asking when it is off); answers are kept for the session and Refresh clears them.
- The reply has no duration in seconds (key 57, the verification time, only comes with a full level download, which also counts as a download), so the length is shown as its name (Tiny … XL, Platformer).
- Key 45 (objects) stops at 65,535; that value is shown as “65,535+”.
- Shown by `renderGdZone`: `#panelGdZone` (level panel) and `#multiGdZone` (level range, for the level being viewed).

## Pictures

AREDL publishes level pictures in its public repository (`All-Rated-Extreme-Demon-List/Thumbnails`):

```
https://raw.githubusercontent.com/All-Rated-Extreme-Demon-List/Thumbnails/main/levels/full/<game level id>.webp    1920x1080
https://raw.githubusercontent.com/All-Rated-Extreme-Demon-List/Thumbnails/main/levels/cards/<game level id>.webp   1920x200 strip
https://raw.githubusercontent.com/All-Rated-Extreme-Demon-List/Thumbnails/main/packs/<pack id>.webp
```

One image per request; there is no bulk call. Use `cards` for banners and rows, `full` for the backdrop. A missing picture is a 404: remember it (`aredlMissing`) and fall back to YouTube (`https://img.youtube.com/vi/<id>/hqdefault.jpg`, which has black bars top and bottom). "Refresh level pictures" changes `thumbRev`, which is appended as `?r=` to AREDL picture URLs to bypass the browser's copy.

## Songs

`lookupSong(id)`: the game server (boomlings) is asked first; Newgrounds is asked only if that gave no name. The bulk lookup runs about one song per second and only when started.
