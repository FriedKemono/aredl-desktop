# Design system

All styles live in `renderer/styles.css`. Colours come from CSS variables; never hard-code a colour that a theme could change.

## Tokens (`:root`)

| Variable | Use |
| --- | --- |
| `--bg`, `--bg2`, `--panel` | page, raised surface, card/panel background |
| `--border` | every 1px outline |
| `--text`, `--text-dim`, `--text-faint` | primary, secondary, tertiary text |
| `--accent`, `--on-accent` | highlight colour and the text on top of it |
| `--accent-soft`, `--accent-soft2` | translucent accent (hover, active backgrounds) |
| `--glass`, `--glass-hi` | translucent fill (`bg2` at 55% / 74%) used by **every** card and control in every theme, not only the glass themes; hover on controls goes from `--glass` to `--glass-hi` |
| `--ctl-h` | height of standard controls (36px) |
| `--radius` | corner radius of cards and large panels (14px; set in the glass pass, so it applies in every theme) |
| `--font`, `--mono` | Poppins / UI font stack, monospace |

Themes are the `THEMES` array in `app.js` (Default, AMOLED, Midnight, Ocean, Forest, Violet, Glass, Adaptive Glass, Crimson). A theme sets the variables above on the root. **Adaptive Glass** recolours `--accent` from the current level's picture; anything accent-coloured must use the variable so it follows. The player and floating player copy the root/body inline style so they look the same.

Every theme paints cards and controls with `--glass`, so the blurred level backdrop shows through. The “Frosted-glass pass” block in `styles.css` lists them: cards (`.settings-card`, `.profile-card`, `.submission-card`, `.notif-item`, `.pack-banner`, …) get `background: var(--glass)` plus `box-shadow: inset 0 1px 0 rgba(255,255,255,.04)`; controls (`input[type=text]`, `select`, `.btn-ghost`, `.refresh-btn`, `.filter-pill`, `.icon-tool`, `.tag`, `.fx-input`, …) get `background-color: var(--glass)`. A new card, pill or input must be added to those lists, otherwise it shows as an opaque box. `body.glassy` (the glass themes) only adds the extra frosting on top.

`body.lite` (Lite mode) turns off blur/shadows. Do not add new blur outside the existing glass rules.

## Controls

| Control | Markup / class |
| --- | --- |
| Button | `.btn` (filled accent, fully rounded, 13px / 700, **36px high** like every other control, filled or ghost), `.btn.btn-ghost` (panel + border), `.small-btn` (30px high, 12px text; the size for buttons in dialogs, prompts and settings rows), `.refresh-btn` (a tab’s Refresh), danger confirm button `.confirm-actions .btn.danger` (red, only for destructive questions) |
| Icon button | `.btn.btn-ghost.icon-btn` |
| Toggle | `<label class="checkbox-wrap"><input type="checkbox"> Label</label>`. Every checkbox in the app (also bare `label > input[type=checkbox]`) is drawn as a **pill with a small round dot** and the label text: dim outline when off, accent-soft background, accent border and filled dot when on, 45% opacity when disabled. The real `<input>` is hidden. There is no tick-box and no sliding switch; never style a checkbox on its own. |
| Dropdown | **Always the custom dropdown, never the system one.** Write a plain `<select>` (class `fx-select` inside windows and charts): `enhanceSelect` turns it into the `.dd-btn` pill (36px, 13px / 500, chevron that turns accent when open) with the `.dd-menu` list (14px radius, 5px padding; items `.dd-item` 13px / 500, 9px radius, accent-soft on hover, accent text when selected). Selects that exist at load are converted once; a select added later, anywhere on the page, is converted by a page-wide observer, so no code has to call it. In a settings row the button is at least 250px wide. Setting `.value` from code updates it. `setSelectDisabled(sel, bool)` disables it. A new view must be checked for a native dropdown popup (there must be none). The only native control left is the OS colour picker for the custom accent (`input[type=color]`). |
| Slider | `input[type=range]` with its value beside it (`.slider-wrap output`: monospace, 12px, accent colour, right aligned). A slider row in settings uses `.setting-line.slider-line` (label above, slider below, max 520px) |
| Text input | every text, password and number box is a 36px pill (`.fx-input`, `.pl-input`, search boxes, the filter bar’s number boxes); `.fx-input` has an accent border and 3px `--accent-soft` ring on focus. Only a `<textarea>` keeps rounded corners (12px) |
| Close button | `.fx-x` (28px round, 14px SVG cross) for every window, notice and clear/dismiss button (`.notif-clear`, `.status-x`, `.settings-search-clear` share its size and hover). Never a ✕ text character |
| Info button | `.fx-info` (28px round, 17px SVG circled “i”, same hover as `.fx-x`) inserted before a window's close button; it opens a popup that explains the window (`ask()` with `single: true` in the song menu). Not a tooltip: the text is a few lines |
| Dialog buttons | in every dialog, prompt, notice and inline form: `.btn.small-btn` for the main action first, then `.btn-ghost.small-btn` for Cancel / Later / No, left-aligned in the row (`.confirm-actions`, `.upd-actions`, `.wn-foot`, `.pl-actions`, `.fx-row`, `.transfer-btns`); a destructive extra (Delete in the Add level window) sits at the far end. `danger` is only the red confirm button of `fx.confirm`; Delete / Forget / Clear buttons elsewhere are plain ghost buttons |
| Level tool buttons | `.title-tools` > `.icon-tool` (one pill with thin dividers; they fold away behind the arrow) built by `levelToolsHtml()` |
| Chips / pills | `.tag` (level tags, 10.5px, fully rounded), `.filter-pill` (30px, coloured by `--c`; active = 16% of that colour), `.opt-pill` (30px) (selectable, round dot like the toggle), `.tag-pill` (tag filter, include = green, exclude = red), `.fx-listchip` (30px, like `.filter-pill`; list picker and tab pills; `.on` = accent-soft, `.add` = dashed border), `.pack-chip` (a pack a level is in, tier colour dot via `--pack-bg`), `.upd-kind` (New / Improved / Fixed label in the update notice) |
| Tooltip | `data-tip="text"` on any element: a small pill (11.5px / 600) on `--bg` with a border, drawn by the app itself (`#tip`, z-index 10020); native `title=` tooltips are turned off. A level name (`a[data-jump]`) never shows a tip, since it has the level preview; do not put `data-tip` on it, and a `data-tip` on something that contains level names is ignored while the pointer is over one. Never use `title=` for new tooltips. Suppressed while a tab is dragged. Near a screen edge, flip the pill (see `.fav-card .icon-tool[data-tip]::after`). |

## Every other element

The controls above plus these make up every element of the app. A new element copies the row that matches it; if none matches, add a row here with it.

| Element | Spec |
| --- | --- |
| Tab title and description | `.tab-header h2` (19px) with a `.dim` description (13px) under it. No back or close button in a tab's own view: the button that opened a view (Stats, What if…) toggles it. |
| Section heading | `.settings-section` and `.fx-stat-heading`: 11.5px / 800, uppercase, 0.12em spacing, `--text-dim`, a fading rule after it. One style for any heading that divides a page; Settings sections fold when clicked. |
| Card | `.settings-card`, `.fx-stat-sec`, `.profile-card`, …: `--glass` fill (`--panel` without glass), 1px `--border`, `--radius` (14px), padding 18 × 20 (settings) or 14 × 16 (stats). Title: `h3` 15px / 700. |
| Stat tile | `.fx-tile` (14px radius, 12 × 14 padding): title 11px / 700 uppercase, value 19px / 800, sub line 12px `--text-dim`. A value or sub line may be a level link. |
| Tab pills | `.fx-listchip` (30px, 12.5px / 600) in a `.fx-listbar`; `.on` = accent-soft fill. Used for list pickers, stats tabs, the jump row under the Settings search (`.settings-jump`). |
| Table | `.fx-table`: header 11px / 700 uppercase `--text-dim`; rows 12.5px with a 1px top rule; numbers right aligned (a head starting with `>`); a row copies on click. |
| Rows of facts | `.fx-recap` (`kvList`): label left in `--text-dim`, value right in bold, a rule between rows; two columns when wide. |
| Charts | see “Personal list stats”: columns with axes, guide lines and a click-to-open detail; line; donut with legend; bars for rankings only. Colours: `--accent`, then the data palette in `PALETTE`; grey (`--text-faint`) for “none / not set”. |
| Level link | `<a href="#" class="level-link" data-jump="ID">`: bold, dashed underline, opens the level (Ctrl / Cmd-click adds it to the range). Holding the pointer on it opens the level preview. Every level name that can be opened is one. |
| Level preview | `.lvl-preview` (340px, `--radius`, z-index 10015): the level’s picture dimmed behind the text, name 15px / 700, facts 12px, description (4 lines), tags and packs as `.tag`. Setting `levelPreview`. |
| Tags | `.tag` (10.5px pill) for a level’s tags and packs; `.tag-pill` (12px / 600) for the tag filter; `.pack-chip` for a pack that can be opened; `.badge` (10px / 800 accent pill) for counts. |
| Empty and loading states | `.state` (13.5px `--text-dim`, 40px padding; `.error` red) for a whole view; `.fx-note` (13px) and `.fx-note.small` / `.fx-hint` (11.5px) for a line under a control or chart. Say what is missing and what fills it. |
| Scrollbar | 10px wide, transparent track, `--border` thumb with 6px radius. Do not restyle per view. |
| Detail panel | the brace-and-panel under a clicked chart column: `.fx-detail` (a curly brace pointing up at the column, then a `.fx-detail-panel` with the column’s title, Copy and close, and a list of level links with their values). |
| Expandable row | a card or row that opens to show more (a submission, a personal-list level with runs): the head is clickable and says so with `.sub-chevron` (18px, `--text-dim`, turns 180° and accent when open), the body is a `.collapse` (animated 0fr → 1fr) holding a bordered `--glass` panel. Only the head toggles; links, buttons and copyable cells inside it keep their own click. |
| Copyable value | `.fx-copy` (stats) or `.copyable` with `data-copy`: pointer cursor, accent on hover, copies on click (a link inside it still follows). |

Rules that apply to every element:

1. Hover, focus, selected and disabled look the same as the matching element above (hover: border to `--accent-soft2`; selected: accent-soft fill, accent text; disabled: 45–50% opacity).
2. Nothing uses the system look: no native dropdown list, no `title=` tooltip, no `alert` / `confirm` / `prompt` (use `fx.confirm`, `fx.openModal`, toasts). The only exception is the OS colour picker.
3. Anything with a number or a level name can be copied or opened by a click, and says so in its tip (`data-tip`) unless it is a level link.
4. Anything clickable is reachable by keyboard (`tabindex="0"`, Enter / Space) and has an accessible label when it is only an icon.
5. Colours come from the tokens (`rgba(var(--ov),…)` for overlays); check the Light theme.

- **List rows in windows** (`.fx-listrow`): the favourite-card look, `--glass` with an 8% accent tint; a clickable row (`button.fx-listrow`) goes to `--glass-hi` and an `--accent-soft2` border on hover; a selected row is `--accent-soft` with an `--accent` border. Never a flat `--bg2`.

## Settings

The Settings tab is a stack of **sections**; each section is an `<h3 class="settings-section">` (uppercase 11.5px label with a fading rule) followed by one or more cards. Sections in order: Account, App preferences, Backup, Sync & songs, Advanced, About. A card is `.settings-card` (glass fill, `--radius`, 18px / 20px padding, max 560px wide) with an `<h3>` (15px) and optionally a `<p class="dim">` intro. Inside, each option is a row (rows have no divider line, 16px vertical padding and rounded corners that show on hover; the label is on the left, the control on the right): Headings fold their cards when clicked (`settingsFold` in `app.js`); code that jumps to a setting inside a folded section calls `unfoldSettingsFor(el)` first. Bulk downloads (Level data, Song name lookup) belong in the **Data loading** section above Backup.

```html
<div class="setting-lines">
  <div class="setting-line">
    <div class="setting-label"><strong>Name</strong><small>One or two sentences of what it does.</small></div>
    <!-- the control: select, checkbox-wrap, button(s) -->
  </div>
</div>
```

- A labelled divider inside a card is `<div class="setting-sep"><span>Title</span></div>` (uppercase 11px, fading rule).
- A row that only matters while another switch is on gets `.is-off` when that switch is off (45% opacity, no clicks), e.g. “Check for new levels” under New levels.
- Developer-only cards and rows carry `.adv-only` (hidden until Show advanced settings is on).
- A toggle row has the explanation in `<small>` and the **pill toggle** (`checkbox-wrap`) as its control, so the label text appears twice (name on the left, pill on the right) — this is the existing pattern; keep it.
- Settings are searchable (the settings search and the command palette read `.setting-line`), so labels must be meaningful on their own.

## Themes (dark and light)

A theme is an entry in `THEMES` (`app.js`) with the colours in the token table; `light: true` marks a light one. `applyTheme` sets the tokens, `--ov`, `color-scheme` and the class `body.light`. `themeToApply()` decides which theme is on (the picked one, or with “Match the system” the Light theme in light mode). Rules that keep every theme working:

- **Never write white or black hairlines or hover tints as `rgba(255,255,255,…)`.** Use `rgba(var(--ov),…)`: `--ov` is `255,255,255` on dark themes and `0,0,0` on light ones. Plain white is only for things on top of a picture or a coloured chip (tier dots, pack chips, the idle screen).
- Text that sits on a darkened picture (`.has-bg` banners, the profile page, the video slot) keeps light text in every theme; `body.light` re-sets `--text`, `--text-dim`, `--text-faint` and `--border` on those containers, so a new picture-backed container is added to that rule.
- The blurred page backdrop is washed out on light themes (`body.light .page-bg`).
- Colours come from the tokens; a new hard-coded hex needs a reason (see the colour exceptions below). Other windows (corner player, search) get the tokens, `--ov` and the body classes copied from the main window, so they follow the theme without their own code.

## Components

- **Modal:** `fx.openModal({ title, wide, persistent, onClose })` returns `{ body, box, overlay, close }`. Build the content with `el()` helpers; rows use `.fx-row`, notes `.fx-note` / `.fx-hint`, lists `.fx-list` > `.fx-listrow`. Only one modal is open at a time.
- **Context menu:** `showContextMenu(x, y, items)`; item = `{ label, onClick, disabled?, danger? }` or `{ separator: true }`. Level menus are built by `levelMenuItems()`.
- **Toast:** `showToast(text)` (pill-ish box on `--panel`, accent-soft border, bottom centre, 28px up); with a button `fx.actionToast(text, label, onClick)`. A long notice takes a duration: `showToast(text, ms)`.
- **Question window:** `fx.confirm(...)` — body text `.confirm-text`, buttons left-aligned in `.confirm-actions` (the action first, then Cancel ghost; `danger: true` makes the action red).
- **Level card window:** `.card-preview` (12px radius, `--glass` fill, canvas at most 42vh high) over a one-line `.fx-hint` note, then option groups: a `.fx-label` heading and an `.fx-row` of pill toggles and `.card-choice` dropdowns (label above, `select.fx-select`), and a `.card-actions` row (Copy image `.btn`, Save as PNG… `.btn-ghost`, Reset options `.btn-ghost.small-btn`). The image itself has its own look, described in 03-patterns.md.
- **Compare window:** `.cmp-grid` (three columns, `--radius`, glass fill; the higher value gets `.lead`, accent), then `.fx-listchip` tabs (`.cmp-tabs`) and the shared `.pack-level-list` rows.
- **Level buttons row:** one pill (`.title-tools`) with thin dividers, an arrow first and the buttons after it; `.title-tools.end` mirrors it for the right end of a container. In Settings the same icons are switches, `.tool-pick` (a pill: icon and name, accent-soft when shown, struck through and dim when hidden).
- **Profile actions:** `.profile-actions`, a centred row of `.btn.btn-ghost.small-btn` under the clan line. **Bulk actions:** `.multi-actions`, a wrapped row of the same buttons under the level range’s tags.
- **Queue window:** `.queue-list` of `.fx-manage-row`; the row that is playing gets `.playing` (accent-soft fill, 10px radius).
- **“Show me” button:** `.wn-show` (`.btn.btn-ghost.small-btn`) sits at the end of a changelog item in the What’s new window; the window’s footer holds Got it (filled) and Show me what’s new (ghost), left-aligned with an 8px gap.
- **Update notice / list window:** `.upd-list` of `.upd-item` cards (glass fill, 10px radius, bold title, `.upd-kind` label); `.pack-view-top` + `.pack-level-list` is the shared look for windows that list levels (pack view, difficulty list, last shown levels).
- **Seek bar of a status chip:** `.status-seek` (time so far in `--mono` 11px, a 120px `.seek-track` with a 4px rail, `--accent` fill and a round thumb that shows on hover, focus or drag, the length); greyed out (`.disabled`, 45%) when the length is not known. Used by the Listen chip.
- **Floating bars at the bottom:** `.idle-offer` (idle screen result) and the status bar `#statusDock` (chips for a minimised or paused video, downloads, a sync) are rounded pills on `--panel`, fixed to the bottom centre / right, 20–22px from the edge. Chips sit side by side and pop up / down from the bottom.
- **Banner rows:** `.completed-banner` (a level; `--bg-thumb` is its picture, class `has-bg`), `.pack-banner` / `.pack-card` (a pack; `--pack-bg` is the tier colour), `.submission-card`.
- **GD level details card:** `.gd-details` (glass fill, `--radius`, 14px / 18px padding) under a level’s facts: `.gd-head` (accent uppercase `.gd-title`, the rate on the right), `.gd-stats` (four `.gd-stat` columns with thin dividers, `.stat-label` over a 17px `.gd-value`), `.gd-desc` after a top border. The rate name has the rate’s colour as its text outline (`-webkit-text-stroke` with `paint-order: stroke fill`, colour from `Pure.GD_RATES`).
- **Raw API response box:** `rawDetails(summary, data)` returns a `<details class="debug-info">`. Hidden unless "Show raw API responses" is on. Add one to every view that loads API data.
- **Command palette rows:** `{ kind, label, hint, run }`: `label` is the short name, `hint` says what choosing it does — see `05-writing.md`.

## Personal list stats

`fx.showStats(on, tab)` (`features.js`) opens the Stats view of the Personal list. Its tabs are `.fx-listchip` pills (`STATS_TABS`: All, Overview, Timeline, Difficulty, Attempts, Details, Rank history, Yearly recap); All stacks every tab under a `.fx-stat-heading`. Two dropdowns in `.fx-stats-head` (Year, Month) limit the charts to a year, a month of a year, or a month across all years; `periodSeries()` picks per year, per month or per day to suit.

Pick the chart by the data: **`columns`** for values in order along a scale (years, months, tiers, ranges: numbers on the side, names at the bottom, dashed guide lines across, a small grey stub for an empty place, columns capped at 64px wide); **`lineChart`** for something that builds up over time; **`donut`** for parts of a whole (physics, video sites); **`bars`** only for rankings of named things and progress rows; **`table`** when several numbers belong to one row. Other blocks: `tilesOf` (`.fx-tiles`), `secOf` (`.fx-stat-sec`), `kvList` (`.fx-recap`), `grid2`. A click on a column opens its detail (a brace pointing at the column and the levels it is made of: give each chart item `rows` and the chart `info(x)` / `rank(x)`). Level names are `lvlLink(x)` (an `a[data-jump]`, so they open the level and get the hover preview); numbers, rows and columns are `copyMark`ed and copy on click (`.fx-copy`). Everything is worked out from `plEntries()` / `plResolve()` in `statsData()`; nothing is requested. A new chart is a new `secOf` in a tab function; a new tab is an entry in `STATS_TABS` plus a builder in `renderStats` (its palette entry comes from `fx.statsTabs`).

Attempt ranges (`attemptRanges`) suit hard levels: 0–1k, 1–2.5k, 2.5–5k, 5–10k, 10–15k, 15–20k, then one column per 10k up to the highest.

## Layout rules

- Tabs: `<section class="tab" id="tab-NAME">` with a `.tab-header` (title row, then optional description) and content below.
- Lists with many rows are virtualised (`listV`); only visible rows exist.
- Spacing is mostly multiples of 4px (6px gaps between small controls, 8–14px between rows and cards).
- **Radius:** cards and large panels `--radius` (14px); level/profile banners 12px; stat boxes and raw JSON 12px; context menu and list rows 10px; **every control (buttons, inputs, selects, toggles, tags, tooltips, side-bar tabs) is a full pill, `999px`**. Square-cornered small controls only exist in the unglassed base rules and are overridden by the pill rules; do not copy them.
- **Type:** Poppins (`--font`) at 14px base. Tab titles `h2` 19px; card titles `h3` 15px; setting names 13.5px / 600; setting descriptions 12px in `--text-faint`; control text 13px; tags and chips 10.5–12.5px; numbers and codes use `--mono`.
- **Shadows:** menus and dropdowns `0 10–12px 32–34px rgba(0,0,0,.55–.6)`; modals `0 24px 70px rgba(0,0,0,.6)`; toasts and tooltips smaller. Cards have only the inset highlight, no drop shadow.
- **Dim states:** disabled controls 45–50% opacity; hover on controls moves the border to `--accent-soft2`; selected = `--accent-soft` fill + `--accent` border + `--accent` text.
- **Colour exceptions** that are allowed to be fixed: include / exclude green and red (`#4ade80`, `#f87171`), danger red (`#dc2626`), the gold of the favourite star and followed marker, difficulty and tier colours (data), the idle screen’s black.

## z-index map

| Layer | z-index |
| --- | --- |
| inside a tab (sticky headers, result lists, the tab menu panel) | 3–30 |
| video player in the page (`#dockTemplate`) | 950 |
| menu button list beside the side bar | 5000 |
| music visualizer (`#vizCanvas`, along the bottom, never takes clicks) | 8000 |
| status bar (`.status-dock`), Lite mode offer (`.perf-nudge`) | 9000 |
| classic toast `#toast` | 10000 |
| dropdown menus (`.dd-menu`), context menu (`.ctx-menu`), search-suffix pop (`.suffix-pop`) | 10001 |
| search help popup (`.modal-backdrop`) | 10003 |
| idle screen offer (`.idle-offer`), the reorder hint bar before it is raised | 10005 |
| tab drag ghost / drop marker | 10006 |
| dropdown / context / calendar menus raised above a modal (`.dd-menu, .ctx-menu, .cal-pop`), modals (`.fx-overlay`) | 10010 |
| level preview (`.lvl-preview`) | 10015 |
| tooltips (`#tip`; its base rule says 10002 but a later rule sets 10020), toasts (`.fx-toast`) | 10020 |
| tour (`#tour`) | 100000 |
| **corner player** (`.video-dock.mini`, only inside the corner player window) | 2147483000 |
| reorder bar (Done button and text) | 2147483600 |
| idle screen (`.idle-saver`, covers everything while it shows) | 2147483647 |

The corner player is its own window (see 03-patterns.md), always above every other window; inside the app nothing is drawn for it. Do not add anything above 100000 except these. A new popup that must work inside a modal belongs on the 10010 line (add it to the `.dd-menu,.ctx-menu,.cal-pop` rule).

## Motion

Popups fade/scale in (`fxFadeIn`, `fxPopIn`, ~0.16–0.2s, `cubic-bezier(.2,.8,.2,1)`) and out again (`fxFadeOut`, `fxPopOut`, 0.15s, class `closing`). Dropdowns/context menus use `ddIn` / `ddOut`. Hover and state changes on controls take 0.12s. Keep new motion in that range. Tab switches and view switches bring items in one by one (`renderer/view-fx.js`); a tab has no CSS entrance animation of its own. A new kind of switcher goes in its `SWITCHERS`, a new kind of card or row in `WHOLE`. `#detailInner` is one item there, and level changes stay with `panel-fx.js`. Three switches turn it down: `prefers-reduced-motion` and **Reduce motion** (`body.no-motion`) stop animation, **Lite mode** (`body.lite`) also removes blur and shadows; every new animation must be covered by these.

The level panel’s own transitions (text fades, glides, tag and divider moves) are described in 03-patterns.md, “Level page transitions”: 0.15–0.34s, the same easing, off in the same three cases.

## Disabled buttons and loading wheels
- A button that cannot be used right now is `disabled`: **`.btn:disabled` greys it out** (opacity, no colour, `not-allowed`, no hover tint) and it cannot be clicked. Its `data-tip` says why. Never rely on `disabled` alone looking different: the global rule is what does it, so a new kind of button must be a `.btn` (or add the same look).
- A button that works in the background and stays disabled until it is done shows a **loading wheel** (`.wheel`): `watchBusyButtons` in `app.js` puts one inside any `button.btn` that is disabled and says “…” at the end of its label (“Loading…”, “Downloading…”), or is marked `data-busy="1"` or `data-wheel="1"` (the last one for a button that is not disabled, like the Listen icon while it downloads). The wheel needs no markup; icon buttons (`.nong-icon`) hide their icon while it shows.
- The wheel beside a level's name (`#detailWheel`, `.title-wheel`, right of the name and its buttons) shows while the level's data is asked for again (`refreshLevelInBackground`). It always takes its space (`visibility`), so nothing moves when it shows.

## Keyboard and screen readers

- Everything that can be clicked can also be reached and used with the keyboard: real `<button>` / `<a>` elements, or an element with `role`, `tabindex="0"` and Enter/Space handling.
- A button that is only an icon has a `data-tip` and an `aria-label`.
- `Esc` closes the topmost popup, menu or modal and returns focus to what opened it.
- Focus is visible on every control (the existing focus styles; do not remove outlines).
- Keyboard shortcuts use `Ctrl` on Windows and `Cmd` on Mac (`CommandOrControl`) and do not take over typing in a text box.
