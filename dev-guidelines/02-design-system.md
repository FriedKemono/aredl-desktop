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
| Button | `.btn` (filled accent, fully rounded, 13px / 700), `.btn.btn-ghost` (panel + border), `.small-btn` (30px high, 12px text), `.refresh-btn` (a tab’s Refresh), danger confirm button `.confirm-actions .btn.danger` (red, only for destructive questions) |
| Icon button | `.btn.btn-ghost.icon-btn` |
| Toggle | `<label class="checkbox-wrap"><input type="checkbox"> Label</label>`. Every checkbox in the app (also bare `label > input[type=checkbox]`) is drawn as a **pill with a small round dot** and the label text: dim outline when off, accent-soft background, accent border and filled dot when on, 45% opacity when disabled. The real `<input>` is hidden. There is no tick-box and no sliding switch; never style a checkbox on its own. |
| Dropdown | a plain `<select>`; every `select` in the page is replaced by the custom dropdown at load (`enhanceSelect`: `.dd-btn` pill, 36px, chevron that turns accent when open; menu `.dd-menu`, 14px radius). In a settings row the button is at least 250px wide. Setting `.value` from code updates it. `setSelectDisabled(sel, bool)` disables it. |
| Slider | `input[type=range]` with its value beside it (`.slider-wrap output`: monospace, 12px, accent colour, right aligned). A slider row in settings uses `.setting-line.slider-line` (label above, slider below, max 520px) |
| Text input | `.fx-input` in dialogs (36px, 12px radius, accent border and 3px `--accent-soft` ring on focus); page-level inputs and search boxes (`.search-wrap`) are pills. Time and number fields follow the same height |
| Level tool buttons | `.title-tools` > `.icon-tool` (one pill with thin dividers; they fold away behind the arrow) built by `levelToolsHtml()` |
| Chips / pills | `.tag` (level tags, 10.5px, fully rounded), `.filter-pill` (30px, coloured by `--c`; active = 16% of that colour), `.opt-pill` (selectable, round dot like the toggle), `.tag-pill` (tag filter, include = green, exclude = red), `.fx-listchip` (list picker; `.on` = accent-soft, `.add` = dashed border), `.pack-chip` (a pack a level is in, tier colour dot via `--pack-bg`), `.upd-kind` (New / Improved / Fixed label in the update notice) |
| Tooltip | `data-tip="text"` on any element: a small pill (11.5px / 600) on `--bg` with a border, drawn by the app itself (`#tip`, z-index 10020); native `title=` tooltips are turned off. Never use `title=` for new tooltips. Suppressed while a tab is dragged. Near a screen edge, flip the pill (see `.fav-card .icon-tool[data-tip]::after`). |

## Settings

The Settings tab is a stack of **sections**; each section is an `<h3 class="settings-section">` (uppercase 11.5px label with a fading rule) followed by one or more cards. Sections in order: Account, App preferences, Backup, Sync & songs, Advanced, About. A card is `.settings-card` (glass fill, `--radius`, 18px / 20px padding, max 560px wide) with an `<h3>` (15px) and optionally a `<p class="dim">` intro. Inside, each option is a row (rows are separated by a 1px top border, 16px vertical padding; the label is on the left, the control on the right): Headings fold their cards when clicked (`settingsFold` in `app.js`); code that jumps to a setting inside a folded section calls `unfoldSettingsFor(el)` first. Bulk downloads (Level data, Song name lookup) belong in the **Data loading** section above Backup.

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
- **Question window:** `fx.confirm(...)` — body text `.confirm-text`, buttons right-aligned in `.confirm-actions` (Cancel ghost, then the action; `danger: true` makes the action red).
- **Level card window:** `.card-preview` (12px radius, `--glass` fill, canvas at most 42vh high) over a one-line `.fx-hint` note, then option groups: a `.fx-label` heading and an `.fx-row` of pill toggles and `.card-choice` dropdowns (label above, `select.fx-select`), and a `.card-actions` row (Copy image `.btn`, Save as PNG… `.btn-ghost`, Reset options `.btn-ghost.small-btn`). The image itself has its own look, described in 03-patterns.md.
- **Compare window:** `.cmp-grid` (three columns, `--radius`, glass fill; the higher value gets `.lead`, accent), then `.fx-listchip` tabs (`.cmp-tabs`) and the shared `.pack-level-list` rows.
- **Level buttons row:** one pill (`.title-tools`) with thin dividers, an arrow first and the buttons after it; `.title-tools.end` mirrors it for the right end of a container. In Settings the same icons are switches, `.tool-pick` (a pill: icon and name, accent-soft when shown, struck through and dim when hidden).
- **Profile actions:** `.profile-actions`, a centred row of `.btn.btn-ghost.small-btn` under the clan line. **Bulk actions:** `.multi-actions`, a wrapped row of the same buttons under the level range’s tags.
- **Queue window:** `.queue-list` of `.fx-manage-row`; the row that is playing gets `.playing` (accent-soft fill, 10px radius).
- **“Show me” button:** `.wn-show` (`.btn.btn-ghost.small-btn`) sits at the end of a changelog item in the What’s new window; the window’s footer holds Show me what’s new (ghost) and Got it (filled), right-aligned with an 8px gap.
- **Update notice / list window:** `.upd-list` of `.upd-item` cards (glass fill, 10px radius, bold title, `.upd-kind` label); `.pack-view-top` + `.pack-level-list` is the shared look for windows that list levels (pack view, difficulty list, last shown levels).
- **Floating bars at the bottom:** `.idle-offer` (idle screen result) and the status bar `#statusDock` (chips for a minimised or paused video, downloads, a sync) are rounded pills on `--panel`, fixed to the bottom centre / right, 20–22px from the edge. Chips sit side by side and pop up / down from the bottom.
- **Banner rows:** `.completed-banner` (a level; `--bg-thumb` is its picture, class `has-bg`), `.pack-banner` / `.pack-card` (a pack; `--pack-bg` is the tier colour), `.submission-card`.
- **GD level details card:** `.gd-details` (glass fill, `--radius`, 14px / 18px padding) under a level’s facts: `.gd-head` (accent uppercase `.gd-title`, the rate on the right), `.gd-stats` (four `.gd-stat` columns with thin dividers, `.stat-label` over a 17px `.gd-value`), `.gd-desc` after a top border. The rate name has the rate’s colour as its text outline (`-webkit-text-stroke` with `paint-order: stroke fill`, colour from `Pure.GD_RATES`).
- **Raw API response box:** `rawDetails(summary, data)` returns a `<details class="debug-info">`. Hidden unless "Show raw API responses" is on. Add one to every view that loads API data.
- **Command palette rows:** `{ kind, label, hint, run }`: `label` is the short name, `hint` says what choosing it does — see `05-writing.md`.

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
| status bar (`.status-dock`), Lite mode offer (`.perf-nudge`) | 9000 |
| classic toast `#toast` | 10000 |
| dropdown menus (`.dd-menu`), context menu (`.ctx-menu`), search-suffix pop (`.suffix-pop`) | 10001 |
| search help popup (`.modal-backdrop`) | 10003 |
| idle screen offer (`.idle-offer`), the reorder hint bar before it is raised | 10005 |
| tab drag ghost / drop marker | 10006 |
| dropdown / context / calendar menus raised above a modal (`.dd-menu, .ctx-menu, .cal-pop`), modals (`.fx-overlay`) | 10010 |
| tooltips (`#tip`; its base rule says 10002 but a later rule sets 10020), toasts (`.fx-toast`) | 10020 |
| tour (`#tour`) | 100000 |
| **corner player** (`.video-dock.mini`, only inside the corner player window) | 2147483000 |
| reorder bar (Done button and text) | 2147483600 |
| idle screen (`.idle-saver`, covers everything while it shows) | 2147483647 |

The corner player is its own window (see 03-patterns.md), always above every other window; inside the app nothing is drawn for it. Do not add anything above 100000 except these. A new popup that must work inside a modal belongs on the 10010 line (add it to the `.dd-menu,.ctx-menu,.cal-pop` rule).

## Motion

Popups fade/scale in (`fxFadeIn`, `fxPopIn`, ~0.16–0.2s, `cubic-bezier(.2,.8,.2,1)`) and out again (`fxFadeOut`, `fxPopOut`, 0.15s, class `closing`). Dropdowns/context menus use `ddIn` / `ddOut`. Hover and state changes on controls take 0.12s. Keep new motion in that range. Three switches turn it down: `prefers-reduced-motion` and **Reduce motion** (`body.no-motion`) stop animation, **Lite mode** (`body.lite`) also removes blur and shadows; every new animation must be covered by these.

The level panel’s own transitions (text fades, glides, tag and divider moves) are described in 03-patterns.md, “Level page transitions”: 0.15–0.34s, the same easing, off in the same three cases.
