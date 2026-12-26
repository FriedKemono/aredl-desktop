# Nongs, Jukebox and Geometry Dash's song files

Read this before touching anything about nongs, the song menu's nong table, `gd-songs.js`, `jukebox.js`, `nong-index.js`, the setting `gdTamper` / `gdSongsDir`, or the handlers `nong:*`, `gd:*`, `jukebox:*` in `main.js`.

Every statement below is tagged:

- **[verified]** seen in a real file from a real install (the owner's Windows machine: Jukebox's `settings.json`, `saved.json`, a song file `559803.json`, the two cached index files, and screenshots of the folders), or measured by downloading the real index.
- **[sourced]** taken from public documentation or source code found while researching, not re-checked on a real install.
- **[assumed]** not confirmed anywhere. The code is written so that being wrong here fails safely, and each assumption is listed again in section 12.

If a tag is missing, treat the statement as [assumed].

---

## 1. Vocabulary

- **Song ID**: the number Geometry Dash (GD) uses for a Newgrounds song, e.g. `559803`. A level's `song` field in the app is this number. Negative or zero values are GD's built-in level songs; IDs from `10000000` up belong to GD's own music library. Only `1`..`9999999` are ever replaced by this app (`gd-songs.js: isSongId`, `MAX_SONG_ID`).
- **Nong**: a replacement audio file for a song, made by someone else ("non-Newgrounds song").
- **Song File Hub (SFH)**: a website hosting nongs. Its nongs have a 24-character hexadecimal **key** (e.g. `6a2cd9a13d864a391962cbc9`). **[verified]**
- **Index**: a JSON file listing nongs from one source. This app uses SFH's index only. Jukebox uses two (section 4).
- **Jukebox**: the Geode mod `fleym.nongd` by Fleeym that lets the player choose which nong each song uses in-game. **[verified: folder name and manifest]**
- **GD folder**: the folder where GD keeps its data and downloaded songs (section 2). In the code it is `gdSongsDir` / `gd.dir`.
- **Manifest**: Jukebox's per-song JSON file (section 5). Not to be confused with the index's `manifest` field (a format version number, `1`).

## 2. How GD stores songs

- A Newgrounds song GD has downloaded is a plain file named `<songID>.mp3` in the GD folder, next to `CCGameManager.dat` and `CCLocalLevels.dat`. **[verified for Windows]**: Jukebox's manifest records `C:\Users\<name>\AppData\Local\GeometryDash\559803.mp3` as the original song's path.
- GD folder per platform (`gd-songs.js: candidateFolders`):
  - Windows: `%LOCALAPPDATA%\GeometryDash` **[verified]**
  - macOS: `~/Library/Application Support/GeometryDash` **[sourced]**, not confirmed on a real Mac.
- GD has an in-game option "Change custom songs location" that moves the songs into the game's own `Resources` folder. **[sourced]** The app therefore also lets the folder be chosen by hand.
- GD reads a song from `<songID>.mp3`; putting a different mp3 under that exact name makes GD play the different audio. This is the whole mechanism of "Safe" mode. **[sourced]** (the long-standing manual nong method)
- Built-in level songs and music-library songs are not this kind of file and are never touched.
- GD must be closed while files change: on Windows an open/playing file can be locked, and Jukebox rewrites its own manifests while running, which would undo an edit. The app refuses to write while GD runs (`gd-songs.js: gameRunning`: Windows `tasklist` looking for `GeometryDash.exe` / `Geometry Dash.exe`; macOS `pgrep -f "Geometry Dash.app/Contents/MacOS"`; if the check itself fails the answer is "unknown" and nothing is blocked).

## 3. What Jukebox does (concept)

- Jukebox does **not** rename or overwrite `<songID>.mp3`. It keeps its own copy of every nong it knows and **redirects** GD to the file of the nong the player selected for that song. **[sourced]** (Jukebox's README/changelog)
- Consequence for Safe mode **[derived]**: if Jukebox is installed and has a nong selected for a song, replacing `<songID>.mp3` changes nothing audible, because GD is being redirected to Jukebox's copy. It also changes what Jukebox presents as the "original" song, because Jukebox's `default` entry points at `<songID>.mp3`.
- Reported history **[sourced, not re-verified]**: Jukebox 3.x supports index sources again including Song File Hub; per-song JSON manifests were introduced around 3.8.0.
- Jukebox creates a song's manifest lazily, when the song is first handled in-game. **[assumed]** (this is why a song can have no manifest yet)

## 4. Jukebox's folder

Jukebox's save folder is inside the GD folder **[verified]**:

```
<GD folder>/geode/mods/fleym.nongd/
    settings.json        Jukebox's settings
    saved.json           Jukebox's cache/state
    manifest/            one <songID>.json per song          <- read always, edited only in Risky
    nongs/               the audio files                      <- files added only in Risky
    indexes-cache/       cached copies of the index files
```

Also visible in the Geode mods folder **[sourced]**: `<GD install>/geode/mods/fleym.nongd.geode` (the installed mod package). The app does **not** use this; it detects Jukebox by the save folder above (`jukebox.js: inspect`).

`settings.json` **[verified]** (one real example, keys in this order):
`downloads` (object, empty), `indexes` (array of `{url, userAdded, enabled}`), `download-timeout` (60), `fix-empty-size` (true), `old-label-display` (false), `visual-title` ({}), `experimental-title` ({}), `autocomplete-metadata` (false), `request-timeout` (60), `clear-cache` ({}).
The two default index URLs are
`https://raw.githubusercontent.com/FlafyDev/auto-nong-indexes/v2/auto-nong-index.min.json` and
`https://raw.githubusercontent.com/FlafyDev/auto-nong-indexes/v2/sfh-index.min.json`.

`saved.json` **[verified]**: `failed-load` (bool), `cached-index-names` (`{"auto-nong-index": "Auto Nong", "song-file-hub-index": "Song File Hub"}`), `show-tutorial` (bool), `cached-index-etag` (index URL → ETag string).

`indexes-cache/` **[verified]**: files named by a hash (`<hex>.json`, e.g. `f280f31dabeea4.json` = the Song File Hub index, 9.58 MB; `d78c7002e0351013.json` = the Auto Nong index, 57 KB). Same format as section 6. This app never reads or writes them.

`nongs/` **[verified from a screenshot and the manifest]**:
- Nongs from an index are named `<index id>-<nong key>.mp3`, e.g. `song-file-hub-index-6a2cd9a13d864a391962cbc9.mp3`. The key is the same key the SFH index uses, so a file on disk can be matched to an index entry exactly.
- Other files in this folder have random 16-character names (e.g. `7xVtKIASYfzBSWvl`) and carry audio tags. **[assumed]** these are locally added or YouTube-sourced nongs, named by their `unique_id`. This app does not touch them.

The app only ever **writes** to `manifest/<songID>.json` and `nongs/<index id>-<key>.mp3` (both only in Risky). `settings.json`, `saved.json` and `indexes-cache/` are never written; the first two are only parsed to check that they are still JSON objects.

## 5. The song manifest `manifest/<songID>.json`

One line of compact JSON (no whitespace). **[verified]** Real example for song `559803` (paths shortened):

```json
{"default":{"name":"Realistik - ill Sharp Minor","unique_id":"GYK5lnZG1mDCWZxy","artist":"Rukkus","filename":"559803.mp3","path":"C:\\Users\\<name>\\AppData\\Local\\GeometryDash\\559803.mp3","offset":0},
 "active":"6a2cd9a13d864a391962cbc9",
 "locals":[],
 "youtube":[],
 "hosted":[{"name":"Liekinheitin","unique_id":"6a2cd9a13d864a391962cbc9","artist":"Linda Lampenius & Pete Parkkonen","path":"C:\\Users\\<name>\\AppData\\Local\\GeometryDash\\geode\\mods\\fleym.nongd\\nongs\\song-file-hub-index-6a2cd9a13d864a391962cbc9.mp3","filename":"song-file-hub-index-6a2cd9a13d864a391962cbc9.mp3","offset":0,"url":"https://api.songfilehub.com/song/6a2cd9a13d864a391962cbc9?download=true&name=559803","index_id":"song-file-hub-index"}]}
```

(The real file is a single line; it is wrapped here only for reading.)

Fields **[verified]** unless noted:

| Field | Type | Meaning |
| --- | --- | --- |
| `default` | object | The original song GD had. |
| `default.name`, `default.artist` | string | Shown by Jukebox. For an original, taken from the song's Newgrounds info. |
| `default.unique_id` | string | 16 random letters/digits (`[A-Za-z0-9]{16}` in every sample). Identifies the original within this file. |
| `default.filename` | string, **optional** | `<songID>.mp3`. Missing in a file written by an older Jukebox (see below) |
| `default.path` | string | Absolute path of `<songID>.mp3` in the GD folder, in the OS's own separators. |
| `default.offset` | number | Start offset in milliseconds **[assumed unit]**; `0` in the sample. |
| `active` | string | The `unique_id` of the entry Jukebox plays for this song. In the sample it is the hosted nong's id. **[assumed]** it equals `default.unique_id` while the original is selected (section 12, item 1). |
| `locals`, `youtube` | array | Entries added from a local file / YouTube. Empty in the sample; their inner shape is **not known**, so the app never edits them and only requires each to be an object with a string `unique_id`. |
| `hosted` | array | Entries downloaded from an index. Each has exactly: `name`, `unique_id` (= the index key), `artist`, `path` (absolute path in `nongs/`), `filename` (**optional**, see below), `offset`, `url`, `index_id` (the index's `id`, e.g. `song-file-hub-index`). |

Key order in the sample: `default, active, locals, youtube, hosted`; inside a hosted entry: `name, unique_id, artist, path, filename, offset, url, index_id`. The app writes new entries in this order and writes the file with `JSON.stringify` (compact, same style).

**Older song files (no `filename`)** **[verified: a real file of song 1266014, Tidal Wave, from the owner's computer]**: a song file written by an older Jukebox has no `filename` in `default` or in `hosted[]`; everything else is the same, and one Jukebox folder can hold both kinds (the older file was never rewritten). `filename` is therefore optional (a present `filename` must still be a string). `jukebox.js: fileOf(entry)` gives a nong's file name: its `filename`, otherwise the last part of its `path` (split on `\` and `/`, since the path was written on Windows); only a plain name, never `.`/`..`, is used, and always inside Jukebox's own `nongs/` folder, never the stored path. Entries added to such a file get no `filename` (`'filename' in data.default` decides), so the file keeps its shape; a brand-new song file is written with `filename`, like the current Jukebox does. **[assumed]** Jukebox accepts both shapes while loading (it loaded the older file in the owner's game); that it keeps reading an older file after this app edits it is not verified.

## 6. The index file (shared by the app and Jukebox)

- URL used by the app (`nong-index.js: INDEX_URL`): `https://raw.githubusercontent.com/FlafyDev/auto-nong-indexes/v2/sfh-index.min.json`. It is the same file Jukebox lists as its second default index. **[verified]**
- One HTTP request fetches all of it. Measured **[verified]**: 9,583,129 bytes (about 1.65 MB gzip-compressed on the wire), served with an `ETag` and `cache-control: max-age=300`. A request carrying `If-None-Match` gets a tiny `304`.
- Top level **[verified]**: `manifest` (1), `name`, `id` (`song-file-hub-index`), `description`, `lastUpdate` (unix seconds), `links`, `features`, `nongs`.
- `nongs` has two groups, `youtube` and `hosted`. In the SFH index `youtube` is empty and `hosted` holds **39,533** entries (measured on 09-12-2026). The Auto Nong index is the reverse: `hosted` empty, `youtube` has 370 entries shaped `{name, artist, startOffset, ytID, songs}`. The app does not use the Auto Nong index.
- A hosted entry, keyed by its 24-hex key **[verified]**:
  `{ "name", "artist", "startOffset" (number), "url", "songs": [songIDs], "verifiedLevelIDs": [levelIDs] }`.
  - `url` has the form `https://api.songfilehub.com/song/<key>?download=true&name=<songID>`. A direct request returns the audio file with no login or key. **[verified by the owner in a browser]**
  - `songs`: the GD song IDs this nong can replace (usually one).
  - `verifiedLevelIDs`: levels the nong was verified for. Empty for most entries; 10,592 distinct levels have at least one; the most on one level is 16. **[verified, measured]**
- Looking up "the nongs for a song/level" is a local search of this file (`nong-index.js: lookup`): entries verified for the level come first (`forLevel`), then entries whose `songs` contain the song ID; sorted by name; at most 300 returned (`MAX_RESULTS`), with `total` giving the real count (one song, 493898, has 360).
- A community mirror API (`sfh-mirror`, `/api/v1/get_songs_for_level/<id>`) is documented online **[sourced]** but did not respond for the owner and is **not used**.

## 7. What the app does (module map)

| File | Role |
| --- | --- |
| `nong-index.js` | Parses the index into lookup maps; keeps only entries whose `url` is `https` on host `api.songfilehub.com` with no credentials (`isDownloadUrl`); `lookup()` returns entries **without** their URL. |
| `gd-songs.js` | GD folder detection and validation, audio-type detection by first bytes, the **one backup** (`snapshot`, `snapshotInfo`, `restoreSnapshot`), Safe-mode install (`installSong`), game-running check. |
| `jukebox.js` | Detects and validates Jukebox's folder, reads/validates/summarises manifests, and in Risky installs a nong (`installNong`, may create a manifest via `freshSong`), selects an existing entry (`selectEntry`) or removes one (`removeNong`: its entry, and its mp3 in `nongs/` unless another song's manifest mentions the same file name). |
| `main.js` (section "Nongs (Song File Hub) and Geometry Dash's song folder") | IPC: `nong:lookup`, `nong:download`, `gd:status`, `gd:detect`, `gd:pick`, `gd:openFolder`, `gd:running`, `gd:launch`, `gd:undo`, `jukebox:song`, `jukebox:select`, `jukebox:delete`, `nong:preview`, `song:preview`, `nong:preview-end` (and the event `nong:preview-progress`). Downloads and caches the index. |
| `preload.js` | `nongLookup`, `nongDownload`, `gdStatus`, `gdDetect`, `gdPick`, `gdOpenFolder`, `gdRunning`, `gdLaunch`, `gdUndo`, `jukeboxSong`, `jukeboxSelect`, `jukeboxDelete`, `nongPreview`, `songPreview`, `nongPreviewEnd`, `onPreviewProgress`. |
| `renderer/features.js` | `fx.openSongLevels` (the song menu; opened by clicking a song ID), `fillNongs` (the nong table), `wireGdFolder` (Settings › Sync & songs › Geometry Dash folder card). |
| `tests/gd-songs.test.js`, `tests/jukebox.test.js`, `tests/nong-index.test.js` | Cover everything above. `tests/jukebox.test.js` embeds the real manifest from section 5 as its fixture. |

User data written by the app (all in Electron's `userData`; never exported, never synced): `nong-index.json` (+ `.tmp` while writing), `nong-index-meta.json` (`{etag, savedAt}`), `gd-backup/` (section 10).

### The index download (`loadNongIndex`)
Runs only when a song menu is opened. If the in-memory copy is under 12 hours old it makes no request. Otherwise it loads the saved file (so it works offline), then asks GitHub with `If-None-Match` (only when a saved copy exists): `200` replaces the saved file after parsing succeeds; `304` keeps it (`miscFetch` logs `304` as a normal answer). Request timeout 120 s. If the network fails and a saved copy exists, the saved copy is used.

### The download (`nong:download`)
- The page sends only `{key, mode, songId, songInfo}`; **never a URL**. The URL comes from the index entry in the main process and must pass `isDownloadUrl`.
- `mode: 'file'` asks where to save first (save dialog), then downloads, then writes the file with its detected extension.
- `mode: 'gd'` runs the checks for the current level of file changes (section 8), downloads to a temp file, checks it is a real mp3, applies it, deletes the temp file.
- Download limits: 180 s timeout, 150 MB maximum, must be non-empty, first bytes must identify audio (`audioKind`: mp3 `ID3` or MPEG frame sync; ogg `OggS`; flac `fLaC`; wav `RIFF…WAVE`; m4a `ftyp`). Anything else (for example an HTML error page) is rejected and nothing is written.
- Only **mp3** may be put in the GD folder or in Jukebox. Other formats can still be saved with plain Download.
- Every request is logged through `miscFetch` (Settings › Other requests): "Song File Hub nong list" and "Song File Hub nong download (to a file | to Geometry Dash)".

## 8. The setting `gdTamper`: Off / Safe / Risky

Stored in settings as `gdTamper` (`'off' | 'safe' | 'risky'`), validated in `settings-transfer.js` `SPEC` (so it **is** synced). Missing or invalid means **off**. `gdSongsDir` (the folder path) is **not** in `SPEC` on purpose: it is a path on this computer.

| | Off (default) | Safe | Risky |
| --- | --- | --- | --- |
| Reads Jukebox's files (shows what is selected) | yes | yes | yes |
| Plain "Download" to a file the user picks | yes | yes | yes |
| Writes `<songID>.mp3` in the GD folder | **never** | yes | **never** (works through Jukebox) |
| Writes Jukebox's manifest / `nongs/` | **never** | **never** | yes |
| Backup and Undo | none, Undo blocked | yes | yes |
| Risk | none | low: one file; Undo restores it. If Jukebox has another nong selected for the song the new file is not heard, and Jukebox then treats it as the original. | moderate: edits another mod's data. Format changes are detected; a change of *meaning* with identical field names cannot be. Undo is the safety net. |

Rules in `nong:download` (`mode:'gd'`), in this order: level is `off` → refuse; song ID not 1..9999999 → refuse; GD folder not valid → refuse; GD running → refuse. Then:
- **safe**: `installSong` (replace `<songID>.mp3`). The confirmation text warns when Jukebox is installed and has another nong selected.
- **risky and Jukebox installed**: `installNong` through Jukebox only. If Jukebox's folder fails its checks, or the song's manifest exists but fails validation, refuse (never fall back to Safe silently). If the song has **no** manifest, one is created (`freshSong`) from the song's name/artist the app already knows (`songInfo`, or `Song <id>` / empty artist), with a random 16-letter/digit `unique_id`, `filename`/`path` of `<songID>.mp3` in the GD folder, `offset` 0, empty `locals`/`youtube`/`hosted`. The game's own `<songID>.mp3` is **not** touched.
- **risky and Jukebox not installed**: behaves like Safe.

`jukebox:select` (switch the selected entry to the original or to a nong already in `hosted` whose file exists), `jukebox:delete` (remove a `hosted` entry and, when no other song uses it, its file; when the entry was selected, `active` goes back to the original) and `gd:undo` follow the same guards; `jukebox:select` and `jukebox:delete` need `risky`, `gd:undo` needs not `off`.

## 9. The structure check (how a Jukebox update is detected)

Before **every** Jukebox write (`jukebox.js: writable`):
1. `inspect(gdDir)`: `<GD folder>/geode/mods/fleym.nongd` exists, contains the directories `manifest/` and `nongs/`, and `settings.json` and `saved.json` each parse as a JSON **object**. Otherwise: stop, with the first problem as the reason.
2. The song's manifest (if it exists) passes `validateManifest`:
   - the top-level keys are **exactly** `default, active, locals, youtube, hosted` with types object, string, array, array, array; a missing, extra, or differently-typed key is a problem;
   - `default` has **exactly** `name, unique_id, artist, path, offset` plus, optionally, `filename` (strings, offset a number);
   - every `hosted[i]` has **exactly** `name, unique_id, artist, path, offset, url, index_id` plus, optionally, `filename`, with the same types;
   - every entry in `locals`/`youtube`/`hosted` is an object with a string `unique_id`; all ids (including `default.unique_id`) are unique; `active` equals one of them.
3. After the change is built in memory it is validated again; only then is anything written.

Any problem aborts the whole operation with a message naming the first problem (for example `default.offset is no longer a number.` or `The song file has a new field “x”.`). Reading never aborts for these reasons except that an invalid file is not summarised (the song menu says so).

This strictness is deliberate: any Jukebox update that renames, adds, removes or retypes a field switches the app to read-only for that song until the constants (`TOP_KEYS`, `DEFAULT_KEYS`, `HOSTED_KEYS` in `jukebox.js`) and the test fixture are updated together. Do not loosen the check to make something "just work".

## 10. The one backup

- Location: `<userData>/gd-backup/`. Only **one** backup exists at any time. Before every change, `snapshot()` empties the folder (it refuses to empty any folder whose name is not exactly `gd-backup`) and copies in the files about to change as `f0`, `f1`, … plus `info.json` = `{at, label, songId, kind: 'song' | 'jukebox', files: [{path, existed, n}]}`.
- Files recorded: Safe → `<songID>.mp3`. Risky → the song's manifest and the nong file in `nongs/` (either may not exist yet; `existed:false` makes Undo delete the file it created).
- `restoreSnapshot()` validates first (every path must lie inside an allowed root: the GD folder, or Jukebox's folder for Jukebox changes; every backed-up copy must exist), then copies each file back through a temp name and renames, deletes files that did not exist before, then empties the backup.
- Consequences to keep: Undo reverses only the **latest** change; a second change replaces the backup, so the first change's original is gone (this was the explicit design: no growth in size).
- Writes are atomic per file: write to `<name>.aredl-tmp` beside the target, then rename. A failure leaves the old file in place. A failed Jukebox write tries to roll back from the backup automatically.

## 11. The song menu (UI behaviour)

- Opened by the **more** button beside a song ID (`.song-more`, `data-song-id`; tip “Other levels with the same song, and nongs.”) (`fx.openSongLevels(songId, levelId)`); the window is centred (`.fx-overlay.center`) and has a fixed height (`.songmenu`); two columns, left = other levels using the song, right = the nong list (right column only for IDs 1..9999999). The nong list is `fillNongs` in `renderer/features.js`.
- **Layout copies Jukebox's in-game nong menu** (layout only; not its checkboxes or look): a search box, then sections of rows. With a usable Jukebox: the **selected** song first (no heading), then **Stored nongs** (the original, if it is not the selected one, plus the nongs Jukebox already has), then **Download nongs** (everything else from the index). Without a usable Jukebox: the original row, then **Download nongs**. The menu keeps text to a minimum: no explanatory notes; the only text lines are a warning when Jukebox is installed but unreadable and a "showing the first 300 of N" line when the list is capped.
- **The original song is a row in the list** with an **Original** chip. Its name/artist come from Jukebox's `default` when that file is valid, otherwise from the app's own song names, otherwise `Song <id>`. It has no download buttons (the original comes from Newgrounds); it has **Select** when Jukebox is usable and Risky is on, and the **Selected** chip while Jukebox plays it.
- Nong rows: name and artist; an **accent outline + faint accent fill** when verified for the clicked level (there is deliberately no "This level" tag); a **Selected** chip on the one Jukebox uses. Buttons, in this order (all `.btn-ghost.small-btn`):
  - **Select**: only in Risky with a usable Jukebox, on the original and on nongs Jukebox already has (not on the selected one). The label is just “Select”.
  - **Download to GD**: not shown with file changes **Off**; not shown for a nong Jukebox already has when Risky works through Jukebox (that row has Select instead). In **Safe** it is always shown (a nong put in the song file cannot be recognised afterwards, so there is no “already downloaded” state); in Risky without Jukebox it behaves like Safe.
  - **Delete**: only in Risky with a usable Jukebox, on a nong Jukebox already has (also the selected one). Asks first (`ask()`); the files are backed up, so Undo last change brings the nong back.
  - **Download**: an icon button (`.nong-icon`, arrow, aria-label “Download “name””) that saves the nong as a file. Always available: every mode, also while Geometry Dash runs. Not drawn for the original or a nong that is not on Song File Hub.
  - **Listen**: an icon button (`.nong-icon`, play / stop, before Download) on the same rows as Download. `nong:preview` downloads the nong into a temporary file (`<temp>/aredl-preview-<id>.<kind>`, **while it plays**, see “Streaming playback” below; the request is logged in Settings › Other requests as “to listen to it”) and returns `http://127.0.0.1:<port>/_preview/<id>` as soon as the first part is on disk: **the page is served from `http://127.0.0.1`, so it cannot open a `file://` address** (that was why the first version always said it could not be played) and the local server (`servePreview` → `PreviewStream.serve`, with ranges so the player can seek) hands the file out, only by the random id of a file in `previews`. The renderer plays it with an `Audio` element (never through Geometry Dash or Jukebox), and `nong:preview-end` **deletes the file as soon as the playback stops**: the stop button (a second click on the same button), the end of the song, another nong's Listen, Stop in the status bar, or a click while it still downloads (the file is deleted when it arrives). Only one nong plays at a time. The playback state lives at module level in `features.js` (`listening`, `listenTo`, `stopListening`), so **it keeps playing when the song menu is closed**; the **status bar chip** (`statusSet('listen', …)`, registered in `lastBgStatus` so it comes back when the bar is switched on) shows Downloading… / Listening / Paused with Pause·Play and Stop. The audio element is emptied before the delete so Windows lets go of the file, and a failed delete is tried again; every leftover is removed when the app quits and at the next start. Always available: every mode, also while Geometry Dash runs (not in `rowBtns`, so another action does not lock it). The playing row keeps its stop button when the list is redrawn.
  - **Seek bar and visualizer:** the Listen chip also has a seek bar (position and length of the audio element; see `03-patterns.md`, status chip extras) and, when Settings › Songs › Music visualizer is on, the sound is drawn along the bottom of the app (`renderer/music-viz.js`, see “Music visualizer” in `03-patterns.md`). Both read the same `audio` element in `listening`; neither requests anything.
  - **Listen to the original song**: the **Original** row has the same play / stop icon (`pv.dataset.orig = '1'`, listening key `original:<songId>`). `song:preview` asks the game server for the song's record (`getGJSongInfo`, logged), takes the file link from key 10 (`Pure.gdSongLink`: https only, a named host, no credentials), downloads it through `miscFetch` (“Original song download … to listen to it”, logged, 150 MB limit, must be audio) into the same temporary `previews` store, and from there everything is the same as for a nong: one at a time, deleted when the playback stops, status bar chip (“Listening to the original song”). A song the server has no file for answers with a toast.
  - **Streaming playback (`preview-stream.js`, tested in `tests/preview-stream.test.js`):** a song is played while it downloads, so it starts after its first moments instead of after the last byte. `openPreviewStream` (main.js) reads the first 16 bytes to check that it is audio (`gdSongs.audioKind`), then `PreviewStream` writes the rest to the temporary file in the background and the page is answered once `PREVIEW_HEAD_START` (64 KB) is on disk. The player is told the whole length at once (the response's `Content-Length`), so it shows the length and can seek; a read of a place the download has not reached yet **waits** for the bytes. A read **far ahead** of the download (more than `FAR_AHEAD`, 256 KB: a seek, or the player looking at the end of an MP3 for its tags, which would otherwise hold playback back until the download ended) is answered by asking the origin for just that range (`fetchRange`, a `Range` request through `miscFetch`, logged as “… skipping ahead”), and falls back to waiting when the origin does not answer `206`. A download whose length is not known (no `Content-Length`, or compressed) is answered when it is complete, as before. A download that breaks off marks the stream failed: responses in flight are cut (the player reports an error) and the page stops with a toast. `nong:preview-end` aborts the download and waits for the file to be closed before deleting it (Windows). Progress goes to the page as `nong:preview-progress` (`{ id, written, total, done, failed }`, at most every 150 ms): `features.js` keeps it by id (`previewProgress`; a report can arrive before the page knows the id) and passes `buf` to the seek bar; the chip reads “Buffering” while the audio element is `waiting`.
- Above the list: the search box, **Open Geometry Dash** and **Undo last change**.
  - **Open Geometry Dash** starts the game the way it is installed (`gd-songs.js: findGame`): the program chosen by hand (setting `gdProgram`, a path on this computer, not in `SPEC`), a Steam install (appmanifest 322170 present; started with `steam://rungameid/322170`), an Epic install, then the usual folders. Steam's address is never used when Steam does not have the game, because Steam would offer to install it. When nothing is found a file dialog asks for `GeometryDash.exe` / `Geometry Dash.app` once; only a file with that name is ever started. `gd:launch` checks `gameRunning()` first and refuses if the game is already running. This is not a web request, so it is not in the request log.
- **The “i” button** (`.fx-info`, beside the window's close button) opens a popup over the menu (`ask()` with `single: true`) that explains Download, Download to GD, Select, Delete, Undo and the greyed-out buttons. It is created before the lists load, so it works while they load. When a button's behaviour changes, change that text (`showInfo` in `fillNongs`) too.
- **The menu follows the game.** While it is open, `check()` in `fillNongs` calls `jukebox:song` and `gd:running` every 2 seconds (skipped while an action runs or the window is hidden) and redraws only when what was drawn from (`[running, jb]`) changed; the list keeps its scroll position. A failed read keeps what is shown. Both reads are local (files and the process list), so nothing goes to the request log. It stops when the window is gone.
- **Which buttons are drawn and which are greyed out.** A button that cannot apply to a row, or that the file-changes setting turns off (Download to GD with Off; Select and Delete outside Risky), is **not drawn**. A button that applies but cannot be used right now is **greyed out with the reason as its tooltip** and never left clickable (`gate()` in `fillNongs`; `lock()` keeps `data-off` buttons disabled while another action runs). Reasons implemented: folder not set; Jukebox's file not usable; Undo with nothing to undo, with file changes Off, or for another song; **Geometry Dash is running** (Download to GD, Select, Delete, Undo and Open; Download is the exception).
- **Confirmations are a popup over the menu** (`ask()`), with the full explanation and Cancel / confirm buttons; Esc and clicking outside cancel it. It is used before Download to GD, Select, Delete and Undo. Do not use `fx.confirm` here (opening another modal closes the song menu) and do not use a "click again" button (the label change moved the button and people did not realise a second click was needed).
- While an action runs, the button keeps its label and shows a busy style (`.busy`), so it never moves; a toast announces the start ("Downloading …") and another the result.
- After any change the menu re-reads the folder status, Jukebox's file and the running state, and re-renders (`refresh()`).

## 12. Open assumptions (the places most likely to be wrong)

1. **`active` for the original.** Only a sample where a hosted nong is selected exists. Selecting the original writes `active = default.unique_id`. If Jukebox encodes "original selected" differently, selecting the original through the app would misbehave. First thing to check when a manifest with the original selected is available.
2. **A manifest created by the app.** It is built in exactly the sample's shape, but Jukebox might expect extra runtime state or regenerate the default's name/artist. Not tested against a real Jukebox. Undo removes it.
3. **macOS paths** (GD folder and Jukebox's save folder). If Jukebox lives elsewhere on a Mac it is simply "not found" and Risky behaves like Safe.
4. `offset` unit and the inner shape of `locals` / `youtube` entries.
5. Whether GD (or Jukebox) accepts every mp3 SFH serves; only the first bytes are checked.
6. **[assumed]** Jukebox saves a song's manifest as soon as a nong is selected in the game, so the menu's 2-second reads see it.
7. **[assumed]** Deleting a nong: Jukebox is fine with a `hosted` entry and its file disappearing while the game is closed, and with `active` going back to the original's `unique_id` (same assumption as item 1). Two songs sharing one nong file is possible, so the file is only deleted when no other manifest in `manifest/` mentions its name.

## 13. Rules for changes here

1. Never add a write path (Delete included) that skips the folder check, the mp3 check, the game-running check, the structure check or the backup. Never write to `settings.json`, `saved.json`, `indexes-cache/`, or the `locals`/`youtube` entries.
2. Never let the page supply a URL or a file path for these operations. The page sends keys and IDs; the main process resolves them.
3. Keep exactly one backup.
4. Anything new that contacts the network goes through `miscFetch` so it appears in Settings › Other requests.
5. If a real Jukebox file disagrees with section 5, fix `jukebox.js` constants, the fixture in `tests/jukebox.test.js`, and this file together, and re-tag the statement **[verified]**.
6. Greyed-out buttons must always carry the reason in `data-tip`. A button that the file-changes setting turns off, or that can never apply to a row, is not drawn at all (section 11).
7. The tests in this area (`npm test`, run locally; deliveries are checked by syntax only) use temporary folders only and never touch a real GD install.
