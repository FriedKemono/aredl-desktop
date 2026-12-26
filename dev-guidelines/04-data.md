# Data, settings, sync and sources

## Where things live (user data folder)

| What | File |
| --- | --- |
| settings | `settings.json` (all keys, portable or not) |
| account / API key | `credentials.bin` (encrypted by the OS; **never** exported or synced) |
| favourites, lists, filters, following, personal list, picture overwrites … | `<store name>.json` via `getStore` / `setStore` |
| song names | the song cache (`song:getCache`) |
| custom backdrop | `custom-bg.<ext>` (served at `/_bg/current`, up to 500 MB) |
| nong list (Song File Hub) | `nong-index.json` + `nong-index-meta.json` (ETag); never exported or synced |
| the one backup before the latest change to game / Jukebox files | `gd-backup/` (`f0`, `f1`… and `info.json`); never exported or synced |
| personal list notes, rank history | `personal-notes.json`, `rank-history.json` (stores; export / sync sections `notes` and `rankHistory`) |
| saved level data | `level-data-<kind>.json` (kinds: `detail`, `creators`, `history`, `packs`, `copies`, `records`, `gd`); never exported or synced |
| sync state | `sync-state.json`; backups of anything a sync replaced: `sync-backups/` (latest 40) |

## Export / import and sync

**Every setting travels** in an export file and in the Google Drive save: a new setting is added to `SPEC` in `settings-transfer.js` (rule 12). The only ones left out on purpose are the interface size (`uiScale`) and the top bar / side bar choice (`navTop`), because they depend on the screen and the computer. State that is not a preference (`tourSeen`, `lastSeenVersion`, `plLastVersion`, `perfNudgeSeen`, `rateLimitHits`, `rateLimitPeaks`, `subQueueSamples`, `recentLevels`, `thumbRev`) and the window position (`miniPlayer`, `overlay`) is not part of it either. A small custom backdrop file (`bgCustomFile`) travels with the settings in both.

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

- `profile/user/{id}`: a player’s profile (`ENDPOINTS.profile`; used by Profile, My profile and the “enter my ID” check).
- `leaderboard`: `page`, `per_page`, `order` (`TotalPoints` default, `RawPoints`, `ExtremeCount`, `Hardest`) and `country_filter` (ISO 3166-1 numeric code). Rows have `rank`, `raw_rank`, `extremes_rank`, `hardest_rank` and `country_` versions of each, `user` (`id`, `username`, `global_name`, `country`, Discord fields), `country`, `total_points`, `pack_points`, `hardest` (`id`, `name`, `level_id`, `two_player` or null), `extremes`, `clan`. See “Leaderboard sorting and country filter” in 03-patterns.md.
- `profile/country/{id}`: a country’s profile (`ENDPOINTS.country`; opened from the countries leaderboard or a flag).
- `submissions/queue`: how many submissions are waiting in the list.
- `POST submissions` (signed in): sends a record submission. Body: `level_id` (the level’s internal UUID), `mobile`, `video_url`, `mod_menu`, `custom_copy_id`, `raw_url`, `user_notes`; the staff-only fields (`submitted_by`, `priority`, `status`, `reviewer_notes`) are never sent. See “Submit a record” in 03-patterns.md.
- `pack-tiers`: tiers (`id, name, color, placement`) each with `packs` (`id, name, points, levels[]`); levels carry `level_id`, `two_player`, `position`, `points`, `status`, `completed_by_user`.
- `levels/{id}/records?page=N&per_page=100`: a level's records, 100 per request. The Records list loads up to 50 requests (5,000 records) on its own and shows 50 per page; a button loads the next 50 requests.
- `levels/{id}/packs`: `[{ id, name, tier: { id, name, color } }]`.
- Mutual victors (`records/mutual-victors`) is staff-only; not used.

## API quirks and missing data

- **Points are 10 times the real value.** The API’s `points` (levels, pack levels, submissions, leaderboard `total_points` and `pack_points`) is ten times what the AREDL site shows. Everything shown goes through `formatPoints()` in `app.js`, which divides by 10. Sums are added on the raw values and formatted once; never display a raw points value.
- **Country codes.** The API’s `country` is not always a plain two-letter code (records, for example). Flags and filters go through the conversion helpers (`toNumericCountry`, `ISO_NUMERIC_TO_ALPHA2`) so a numeric, two-letter or three-letter code all work; the leaderboard filter sends ISO 3166-1 numeric.
- **Endpoints that are not used.** `/users/@me` does not exist and is not called; the account feed is `users/@me/notifications`. An endpoint is added to `ENDPOINTS` in `main.js` only after the owner confirms it; unconfirmed ones are not guessed.
- **A field can be missing or null at any time.** A value that is `undefined`, `null` or `NaN` never reaches the screen as text (“74 levels — undefined”). Use a fallback (a dash or leave the part out), check a field before formatting it, and read every field through one mapping so a wrong guess is fixed in one place.
- **Every view that loads API data has a raw-response box** (`rawDetails`, `03-patterns.md`) so a field mapping can be checked against the real response.
- **Error and empty states.** A failed load says what happened and what can be done (`05-writing.md`) and keeps whatever was already shown; an empty list says what it would hold. Both look and read like the existing ones.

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

## Nongs and Geometry Dash's song folder

The full, detailed description (file formats, what was verified and what is assumed, every rule) is in [08-nongs-jukebox-and-game-files.md](08-nongs-jukebox-and-game-files.md); read it before changing anything here. Summary:

- `nong-index.js` reads the Song File Hub list (one JSON file from the Auto Nong index repository, about 10 MB, 1.7 MB on the wire). `main.js` downloads it when a song menu (click a song ID) is opened, keeps it in the user data folder, and asks again only after 12 hours, with the saved ETag (a 304 reply is logged as a normal answer). Download links are only used if they point at `api.songfilehub.com` over https, and the page never sends a link: it sends the entry key.
- `gd-songs.js` knows the game's folder (`%LOCALAPPDATA%\GeometryDash` on Windows, `~/Library/Application Support/GeometryDash` on Mac; the songs are `<songID>.mp3` next to `CCGameManager.dat`). A folder is only accepted if it holds a save file or a song file. Only Newgrounds-range IDs (1 to 9,999,999) are replaced; only mp3 files are put in the folder (the first bytes are checked); files are written beside the target and renamed over it; nothing is written while the game is running.
- **The one backup**: before any change to game or Jukebox files, `snapshot()` empties `gd-backup/` and copies the files about to change into it (and notes which did not exist). `restoreSnapshot()` puts them back, refusing any path outside the game / Jukebox folders. Never keep more than this one backup.
- `jukebox.js` reads and edits Jukebox (`fleym.nongd`): `<game folder>/geode/mods/fleym.nongd/manifest/<songID>.json` (`default`, `active`, `locals`, `youtube`, `hosted[]`) and `nongs/<indexID>-<key>.mp3`. Before any write the folders and that song's file must have **exactly** the known keys and types (`validateManifest`); any new, missing or retyped field stops the write and is shown as the reason. Reading is allowed at every level. If Jukebox changes its format, update `TOP_KEYS` / `DEFAULT_KEYS` / `HOSTED_KEYS` and the test fixture together.
- The setting `gdTamper` (`off` / `safe` / `risky`, default off) decides what may be written: Off nothing (also no undo), Safe the song's `.mp3` only, Risky works through Jukebox's manifest and nong files (add and select, select, delete) and never touches `<songID>.mp3` (a missing song file is created by `freshSong`; without Jukebox it behaves as Safe). It is in `SPEC` (synced). `gdSongsDir` is a path on this computer, so it is **not** in `SPEC` on purpose.
- Every request goes through `miscFetch` (Settings › Other requests): the list, and each nong download.

## Level data: shown from what is saved, then refreshed in the background
Opening a level (`selectLevel` → `commit`) shows what is saved as before, then `refreshLevelInBackground` asks again for the details, the creators and the position history with `refresh = true` (`api:getLevel…(id, mode, true)` → `LEVEL_LOADERS.x(mode, id, REFRESH_OPTS)`: `force` plus `maxAgeMs` 60 s, so a copy saved less than a minute ago is not asked for again). What differs from the renderer's copy is put in place without clearing anything: the credits and the raw-response box (the video is only re-rendered when its link changed), the history table (`drawHistory`, keeping its two checkboxes). The saved copy is replaced by the main process. Skipped when “Keep level data” is off (everything was just asked for). Records, packs, custom copies and the game server's reply are not refreshed this way. Each request is logged like any other (`apiFetch`).

## Tags

AREDL sends a level’s tags as ids in the lists (and whole tags `{ id, list_id, name, description, category }` in a level detail). `Pure.TAG_ROWS` (`renderer/pure.js`) is the table of every id with its name, list and category (made with Settings › Saved level data › Export tags…, 14-12-2026). In `main.js`, every `api:` channel passes its answer through `Pure.normalizeTags`, so the pages only ever see tag **names** (`level.tags` is a list of strings, in the order of `Pure.TAG_ORDER`); what is saved on disk (`levels-cache*.json`, the level store) keeps what the API sent. An id that is not in the table is left out until an answer carries the whole tag (the table then learns it for the session). When AREDL adds a tag, export again and add its row; add the name to `TAG_ORDER` (and `ALL_TAGS` in `app.js` for Classic) to place it. The Export tags button is shown only while Show raw API responses is on (`.debug-info`).

### Tag descriptions (hover text)

A description only arrives with a **whole** tag (a level detail), never with an id. `Pure.tagNames` learns it by name (`TAG_INFO`, read with `Pure.tagInfoOf(name)`; `tagInfoVersion()` goes up when something new was learned). In `main.js` the `api:` wrapper calls `tagInfoChanged()`, which saves what was learned to `tag-info.json` and sends `tags:updated` to the page; `tags:info` returns the saved list (and, once per run, reads the whole tags in the saved level details). The page loads it with `refreshTagInfo()` (`app.js`) and every tag chip carries `title="${description}"` (`tagTitleAttr(name)`, which the tooltip system turns into `data-tip`) or gets it from `applyTagTips()`. New tag chips anywhere must use `tagTitleAttr`. No request is made just for descriptions; the only one is the **Load descriptions** button in the tag panel (`tags:loadDescriptions`: up to 60 level details, 150 ms apart, through `LEVEL_LOADERS.detail`, so each shows in the request log).

### List filters under the tag button

`state.extra` (`Pure.cleanExtra`, `Pure.extraCount`, `Pure.levelExtraOk(level, extra, { isFav, isFollow })`) holds the position, list points (the displayed points, i.e. the API’s ÷ 10), GDDL tier, EDEL rating (`any` / `rated` / `unrated` / `pending`), two-player, raw footage, favourited and followed filters. They are applied in `applyFilters()` together with the tags, the EDEL range, the search box and the status menu, counted by `updateTagFilterCount()`, reset by Clear all and when the list changes, kept in a saved filter as `extra` (cleaned in `CLEAN.filters`) and applied by **Pick a level** through the saved filter. The search box has matching keys (`points:`, `edel:`, `gddl:`, `nlw:`, `2p:`, `raw:`, `fav:`, `followed:`, `desc:`) in `levelFilterOk`; `Pure.matchRange` reads the `5`, `1-75`, `>150`, `<=20` forms. A new filter is added in all of these places and in the search guide in `index.html`.
