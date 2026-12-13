# Follow how the app already does it

Rule 2 in the README says new UI copies existing UI. This file is how to do that, for UI, behaviour and code. Before building something new, find the part of the app that already does the nearest thing and make the new content work the same way.

## Before building

1. **Find the closest existing feature.** Another tab, window, setting, list, chart or button that does a similar job. Open its code and its rendered look. `03-patterns.md` has the recipes; the code is the final word.
2. **Reuse its building blocks** instead of writing new ones: the same helper (`el`, `fx.confirm`, `fx.openModal`, `bars`, `columns`, `table`, `tilesOf`, `secOf`, `kvList`, `grid2` …), the same classes, the same tokens. If a helper almost fits, extend the helper so both uses share it.
3. **Match the details, not just the look:**
   - sizes and shapes (control height, radius, font size and weight),
   - copy: wording, sentence case, `’` apostrophes, how empty states and notes are phrased,
   - behaviour: hover, focus, click, keyboard, what happens when there is no data,
   - plumbing: the request log, sync, the command palette, the tour, the changelog “Show me” (`06-checklist.md`).
4. **Check the other place.** Where the same thing exists in two spots (single level and multi-select, Windows and Mac, a tab and its palette entry), change both.

## When two parts of the app already disagree

Do not pick the one you like. Count how many places use each variant, for the same kind of thing (a Cancel button, a close button, a text box, a chip), and follow the one with more occurrences. A shared helper counts once per place that calls it. If the counts are close, follow the written standard in `02-design-system.md`. Then update the minority places and write the decision down in `02-design-system.md` so it stays settled.

Decisions made this way (1.3.0):

| Same function | Standard |
| --- | --- |
| Regular button | `.btn` is 36px high, filled or ghost |
| Button in a dialog, prompt, notice or inline form | `.small-btn`, main action first, then the ghost dismiss button, left-aligned |
| Button in a settings row | `.btn.btn-ghost.small-btn` |
| Delete / Forget / Clear button | plain ghost; `danger` only on the red confirm button of `fx.confirm` |
| Close or dismiss button | `.fx-x` (round, 28px, SVG cross), never a ✕ character |
| Text, password or number box | 36px pill (a textarea keeps 12px corners) |
| Filter or list chip | 30px (`.filter-pill`, `.fx-listchip`) |
| Dropdown | the custom dropdown (`enhanceSelect`), for every `<select>`, including ones added later |
| Level name | an `a[data-jump]` link with the level preview and no tip |

## Existing settings decide how new content looks and behaves

Every addition or change (a window, list, card, chart, button, animation, text, request) is checked against the settings that already cover its kind of content, and obeys them. A setting is not only for the screens that existed when it was made. Before delivering, go through Settings and ask for each one: “does this new content fall under it?”

| Setting | What new content has to follow |
| --- | --- |
| Theme, accent colour, Adaptive Glass | colours from the tokens (`--accent`, `--ov`, `--glass`…), never fixed colours; check the Light theme |
| Corner roundness (`--radius`) | cards, boxes and panels use `var(--radius)`, `var(--radius-md)` (about 86%) or `var(--radius-sm)` (about 72%), never a fixed px radius; controls stay pills |
| Interface size, list density | sizes in a way that scales; rows of the Demon List follow density |
| Reduce motion, Lite mode | every animation or blur is stopped by `body.no-motion` / `body.lite` |
| Level picture, list pictures, picture overwrites | any level picture goes through `picKey` / `picUrl` / `thumbSourceOf` |
| Song names | any song name goes through `songLabelOf` (falls back to the ID) |
| Relative time precision | any “x ago” goes through `formatRelativeTime` |
| Raw API responses | every view that loads API data has a `rawDetails` box |
| Level buttons, level previews | level buttons come from `levelToolsHtml`; level names are `a[data-jump]` |
| Keep level data, GD level details, extended info | per-level requests go through `levelCached`; the game server is only asked while GD level details is on |
| Status bar | anything that runs in the background is a chip made with `statusSet`; it disappears when the bar is off |
| Media keys, Videos when you leave | new audio or video follows them |
| Hover sounds | every new clickable thing (row, card, button, menu item) matches `HOVER_SOUND_SELECTOR` in `hover-sound.js` |
| Request log | every outside request is logged (`miscFetch` / `logPic` / `logRequest`) |
| Backups and sync | new settings are in `SPEC` |

When a setting’s description (Settings text, `index.html`) says what it covers, the new content is added to that coverage and the description is kept true.

## New content checklist

- [ ] Named the existing feature it was modelled on (in the change notes).
- [ ] Uses the existing helpers and classes; any new class is built from the same tokens as its nearest neighbour.
- [ ] Looks right next to its neighbours at the same screen size and in the Light theme.
- [ ] Empty, one-item and many-item cases look and read like the existing ones.
- [ ] Everything that existing features of its kind do (palette entry, tour, spotlight, sync, request log) is done.
- [ ] Every existing setting that covers this kind of content was checked and is obeyed (table above).
