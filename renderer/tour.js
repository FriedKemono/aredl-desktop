// ---------------------------------------------------------------------------
// Guided tour
// Runs once on first open (and again for anyone who hasn't seen this version of it), and can be
// replayed from Settings > About. Each step can switch tab, prepare something (select a level, open
// the right-click menu), and spotlight an element with a small card explaining it.
// Uses globals from app.js: showTab, state, appSettings, setSetting, selectLevel, hideContextMenu...
// ---------------------------------------------------------------------------
(() => {
  const TOUR_VERSION = 3; // raise this to show the tour again to everyone after adding big new features

  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const q = (sel) => document.querySelector(sel);
  const navTop = () => document.body.classList.contains('nav-top');

  // Keep trying until fn() gives something (elements that appear after async loading), or give up.
  async function waitFor(fn, ms = 2500) {
    const t0 = Date.now();
    for (;;) {
      let v = null;
      try { v = fn(); } catch { v = null; }
      if (v) return v;
      if (Date.now() - t0 > ms) return null;
      await sleep(80);
    }
  }

  // ---- the steps ------------------------------------------------------------------------------
  // title/body may be functions (evaluated when the step is shown). target may be an element, a CSS
  // selector, a function returning either, or an array (the spotlight then covers all of them).
  const STEPS = [
    {
      id: 'welcome',
      title: 'Welcome to AREDL Desktop',
      body: 'A quick tour of what the app can do. Use the buttons or <kbd>←</kbd> <kbd>→</kbd>, and <kbd>Esc</kbd> to skip. You can replay it any time from <b>Settings → About</b>.<span class="tour-rec">We recommend taking this tour: it only takes a minute and shows features that are easy to miss.</span>',
    },
    {
      id: 'tabs',
      tab: 'list',
      target: () => (navTop() ? q('#topNav') : q('.sidebar')),
      side: () => (navTop() ? 'bottom' : 'right'),
      title: 'Your tabs',
      body: () => 'Everything lives in these tabs: the <b>Demon List</b>, your <b>Favourites</b>, <b>Personal list</b>, <b>Followed levels</b>, the <b>Leaderboard</b>, <b>Packs</b>, your <b>Profile</b> and <b>Settings</b>.'
        + (navTop() && q('#navMore') && !q('#navMore').hidden ? ' Tabs you tuck away sit behind the <b>⋯</b> button.' : ''),
    },
    {
      id: 'list',
      tab: 'list',
      needsLevels: true,
      before: async () => {
        await waitFor(() => q('#list .list-row'));
        if (state.selectedId == null && state.filtered && state.filtered[0] && typeof selectLevel === 'function') selectLevel(state.filtered[0]);
      },
      target: '.list-col',
      side: 'right',
      title: 'The list',
      body: 'Click a level to open its video, details and records on the right. When you’re signed in with your API key, levels you’ve beaten get a ✓.',
    },
    {
      id: 'modes',
      tab: 'list',
      target: '.mode-bar',
      side: 'right',
      title: 'Classic and Platformer',
      body: 'This dropdown under the list switches between the <b>Classic</b> and <b>Platformer</b> lists. Favourites, Followed levels, the Personal list, Profile, Submissions, Changelog and the Leaderboard (which also has a Countries board) have the same dropdown. They start on Classic, except Favourites and Submissions, which also have an <b>All</b> option and start on it.',
    },
    {
      id: 'search',
      tab: 'list',
      target: '.search-wrap',
      side: 'bottom',
      title: 'Search and filters',
      body: 'Type a level name, or mix in filters: <code>pos:1-75</code>, <code>tag:wave</code>, <code>status:legacy</code>, <code>id:…</code>. Use <code>||</code> for “or” and quotes for an exact name. Click the <b>i</b> for the full guide.',
    },
    {
      id: 'filters',
      tab: 'list',
      target: () => ['#tagFilterBtn', '#statusFilter', '#sortBy', '#refreshBtn'].map(q).filter(Boolean),
      side: 'bottom',
      title: 'Narrow it down',
      body: 'The <b>tag</b> button includes or excludes tags (green = must have, red = must not). The status menu starts on <b>All statuses</b>, and you can sort by position, points or A–Z.',
    },
    {
      id: 'savedfilters',
      tab: 'list',
      target: '#savedFiltersBtn',
      side: 'bottom',
      title: 'Saved filters',
      body: 'Save the current search, tags, status and enjoyment range under a name, then apply it again in one click. Saved filters also show up in the command palette and in <b>Pick a level</b>.',
    },
    {
      id: 'pick',
      tab: 'list',
      target: '#pickBtn',
      side: 'bottom',
      title: 'Pick a level',
      body: 'Rolls a random level that matches your filters, with an option to leave out levels you’ve already beaten. <b>Harder</b> and <b>Easier</b> move a little way up or down the list from the level shown.',
    },
    {
      id: 'palette',
      noScroll: true,
      before: async () => { // the real palette opens, so it is what gets highlighted
        if (window.fx && fx.openPalette) { fx.openPalette(); await sleep(350); const i = q('.palette-input'); if (i) i.blur(); }
      },
      after: () => { if (window.fx && fx.closeModal) fx.closeModal(); },
      target: () => q('.palette'),
      side: 'bottom',
      title: 'Command palette',
      body: () => 'Press <kbd>' + ((typeof appSettings !== 'undefined' && appSettings.paletteKey) || '`') + '</kbd> to open the command palette from anywhere (the key can be changed in Settings). Type a level, player, tab or action and press <kbd>Enter</kbd>. Highlighting any text offers a “Search in command palette” popup that opens it with that text. <kbd>Tab</kbd> steps down through the results and <kbd>Shift</kbd> + <kbd>Tab</kbd> back up.',
    },
    {
      id: 'packs',
      before: async () => { // a Packs tab that is tucked into the menu button: the menu opens, so the tab can be seen
        const b = q('.nav-btn[data-tab="packs"]');
        if (b && b.closest('#topNavMenu') && typeof setNavMore === 'function') { setNavMore(true); await sleep(200); }
      },
      after: () => { if (typeof closeNavMore === 'function') closeNavMore(); },
      target: () => { // the Packs tab; the whole tab bar if that tab is tucked away or squeezed out of view
        const b = q('.nav-btn[data-tab="packs"]'), r = b && b.getBoundingClientRect();
        return r && r.width > 0 && r.height > 0 ? b : (navTop() ? q('#topNav') : q('.sidebar'));
      },
      side: () => (navTop() ? 'bottom' : 'right'),
      title: 'Packs',
      body: 'Every pack in one place, with search. A pack opens to its levels, and the packs a level belongs to are shown under its video. Packs on a profile can be opened too.',
    },
    {
      id: 'tools',
      tab: 'list',
      needsLevels: true,
      before: () => waitFor(() => q('#detailInner .detail-title .title-tools'), 3000),
      target: '#detailInner .detail-title .title-tools',
      side: 'bottom',
      title: 'Buttons by the level name',
      body: 'The <b>bell</b> follows the level, the <b>link</b> copies its AREDL address, the <b>arrow</b> opens it on AREDL, and the <b>play</b> button searches it on YouTube.',
    },
    {
      id: 'findvideo',
      tab: 'list',
      needsLevels: true,
      noScroll: true, // (scrolling closes the menu)
      before: async () => { // the real search menu opens, so it is what gets highlighted
        const d = q('#detailInner');
        if (d) d.scrollTop = 0;
        const btn = await waitFor(() => { const b = q('#videoBar .vbar-search'); return b && b.offsetWidth > 0 ? b : null; }, 3000);
        if (btn && typeof openSuffixPop === 'function') { openSuffixPop(btn); await sleep(250); }
      },
      after: () => { if (typeof closeSuffixPop === 'function') closeSuffixPop(); },
      target: () => [q('#videoBar'), q('.suffix-pop')].filter(Boolean),
      side: 'left',
      title: 'Find a video',
      body: '<b>Find Video</b> searches YouTube for the level and plays the first video that works, in the level’s own player. The <b>magnifier</b> opens this menu: the text in the box is added after the level’s name as the search (<b>gd</b> by default). <b>Search</b> uses it, <b>Save</b> keeps it and searches, and clicking a saved suffix searches straight away. <b>Popout</b> moves the playing video to the corner player.',
    },
    {
      id: 'songmenu',
      tab: 'list',
      needsLevels: true,
      noScroll: true,
      when: () => (state.levels || []).some(l => Number(l.song) >= 1 && Number(l.song) <= 9999999),
      // the real song menu opens (the “more” button beside a song ID does the same): the song of the level that is open, or the first level that has one
      before: async () => {
        await waitFor(() => q('#list .list-row'));
        if (state.selectedId == null && state.filtered && state.filtered[0] && typeof selectLevel === 'function') selectLevel(state.filtered[0]);
        const usable = (l) => l && Number(l.song) >= 1 && Number(l.song) <= 9999999;
        const open = state.selectedId != null ? (state.levels || []).find(l => l.id === state.selectedId) : null;
        const l = usable(open) ? open : (state.levels || []).find(usable);
        if (l && typeof fx !== 'undefined' && fx.openSongLevels) fx.openSongLevels(l.song, l.level_id);
        await waitFor(() => q('.fx-modal.songmenu') || q('.fx-modal'), 4000);
        await sleep(250);
      },
      after: () => { if (typeof fx !== 'undefined' && fx.closeModal) fx.closeModal(); },
      target: () => q('.fx-modal.songmenu') || q('.fx-modal'),
      side: 'bottom',
      title: 'The song menu',
      body: 'The <b>more</b> button beside a song’s ID, in the level info, opens this menu. On the left are the other levels that use the song; on the right are its <b>nongs</b>, which can be saved as a file or, depending on <b>Geometry Dash file changes</b> in Settings, put in the game. <b>Open Geometry Dash</b> starts the game, and the <b>i</b> explains every button.',
    },
    {
      id: 'rightclick',
      tab: 'list',
      needsLevels: true,
      noScroll: true,
      before: async () => {
        if (window.pinContextMenu) pinContextMenu(true); // nothing but the tour closes the demo menu
        if (q('#ctxMenu') && typeof hideContextMenu === 'function') hideContextMenu(); // (a re-run of the step, after a resize, opens it fresh)
        const row = await waitFor(() => q('#list .list-row'));
        if (!row) return;
        const box = q('#list').getBoundingClientRect(), rr = row.getBoundingClientRect();
        if (rr.top < box.top || rr.bottom > box.bottom) { row.scrollIntoView({ block: 'nearest' }); await sleep(300); } // (only when it is not already in view)
        const r = row.getBoundingClientRect();
        const x = r.left + Math.min(70, r.width / 2), y = r.top + r.height / 2;
        const open = () => row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y }));
        for (let i = 0; i < 3 && !q('#ctxMenu'); i++) { open(); await waitFor(() => q('#ctxMenu'), 500); }
        // still nothing: open the same menu directly
        if (!q('#ctxMenu') && typeof showContextMenu === 'function' && typeof levelMenuItems === 'function' && typeof anyLevel === 'function') {
          const level = anyLevel(row.dataset.levelId);
          if (level) showContextMenu(x, y, levelMenuItems(level));
        }
        await sleep(150);
      },
      after: () => { if (window.pinContextMenu) pinContextMenu(false); if (typeof hideContextMenu === 'function') hideContextMenu(); },
      target: '#ctxMenu',
      side: 'right',
      title: 'Right-click for more',
      body: 'Right-click any level, in the list, Favourites or Followed, to copy its link or ID, open it, search YouTube, <b>add it to Favourites</b> (and pick a category) or <b>follow</b> it.',
    },
    {
      id: 'multi',
      tab: 'list',
      needsLevels: true,
      target: '.list-col',
      side: 'right',
      title: 'Select several levels',
      body: 'Hold <kbd>Ctrl</kbd> (<kbd>⌘</kbd> on Mac) and click more levels to pick them together. With two or more selected, the right side becomes a level range you can flip through with the arrows.',
    },
    {
      id: 'favourites',
      tab: 'favourites',
      target: '#tab-favourites .tab-title-row',
      side: 'bottom',
      title: 'Favourites',
      body: 'Your favourited levels, grouped by <b>category</b> to start with: Completed, Planning to beat, Want to beat, In progress, On hold and Dropped. You can also sort by position or by list. Add one by right-clicking a level in the Demon List.',
    },
    {
      id: 'followed',
      tab: 'followed',
      target: '#tab-followed .tab-title-row',
      side: 'bottom',
      title: 'Followed levels',
      body: 'Follow a level and the app checks it in the background (every 2 minutes by default, changeable in Settings). When it moves, changes status, or something near it changes, you get a notification, and it appears in the <b>Notifications</b> tab.',
    },
    {
      id: 'personal',
      tab: 'personal',
      target: ['#tab-personal .tab-title-row', '#plStatsBtn'],
      side: 'bottom',
      title: 'Personal list',
      body: 'Your own hardest list, with attempts, physics, version, date and video for every level you’ve beaten. You can also log partial runs like <code>53-79</code>: they get their own list, and a level shows how few runs cover every % from 1 to 100. Click a stat to copy it, or export everything as CSV. The <b>Stats</b> button opens charts and tables, all on one page or split into tabs: overview, timeline, difficulty, attempts, details and a yearly recap.',
    },
    {
      id: 'topbar',
      tab: 'settings',
      navOptions: true, // the options under "Tabs in the top bar" only exist once it's on: show them for these steps
      when: () => !!q('#navTopWrap') && !q('#navTopWrap').hidden,
      target: '#navCard',
      side: 'left',
      title: 'Tabs in the top bar',
      body: 'Prefer the tabs along the top? Turn on <b>Tabs in the top bar</b>. You can show full names, or just icons that expand when you hover them. <i>These options normally appear once it’s on; we’re showing them for the tour.</i>',
    },
    {
      id: 'menubutton',
      tab: 'settings',
      navOptions: true,
      when: () => !!q('#navTopWrap') && !q('#navTopWrap').hidden,
      target: () => { const t = q('#navMenuToggle'); return t && t.closest('.setting-line'); },
      side: 'left',
      title: 'The ⋯ menu button',
      body: 'Switch on <b>Use a menu button</b> to add a small <b>⋯</b> button to the bar. Tabs you drop into it fold away into a dropdown, so the bar never gets crowded.',
    },
    {
      id: 'reorder',
      tab: 'settings',
      navOptions: true,
      when: () => !!q('#navTopWrap') && !q('#navTopWrap').hidden,
      target: '#navReorderBtn',
      side: 'left',
      title: 'Reorder your tabs',
      body: 'Press <b>Reorder tabs</b>, then drag tabs along the bar, to the other side, or into the <b>⋯</b> menu to keep the bar tidy. Press <b>Done</b> when you’re happy.',
    },
    {
      id: 'adaptive',
      tab: 'settings',
      target: '[data-theme-id="adaptive"]',
      side: 'right',
      title: 'Adaptive Glass',
      body: 'A see-through theme that picks up its colours from the level you’re looking at, so the backdrop and accent colour change as you browse. Pick it here, then fine-tune the tint in the Adaptive Glass card.',
    },
    {
      id: 'more',
      tab: 'settings',
      title: 'Lots more to customise',
      body: 'Settings goes much further than this tour: accent colour, corner roundness, list density, backdrop blur and brightness, how videos behave, how often things refresh, and more. Have a poke around, nothing here can break anything.',
    },
    {
      id: 'discord',
      tab: 'settings',
      target: '#discordCard h3',
      side: 'bottom',
      title: 'Discord bot',
      body: 'Your own Discord bot can message you about new and followed levels, and answer commands while the app is open. <b>How to set up a bot</b> in this category walks you through it.',
    },
    {
      id: 'done',
      title: 'That’s it!',
      body: 'You’re all set. If you ever want a refresher, go to <b>Settings → About</b> and press <b>Replay tour</b>.',
    },
  ];

  // ---- the overlay ---------------------------------------------------------------------------
  let root = null, spot = null, card = null;
  let active = false, index = 0, startTab = 'list', goSeq = 0, resizeTimer = 0;

  // ---- update highlights --------------------------------------------------------------------------
  // A changelog item can point at one of these (4th value, releases.js). The What's new window then offers
  // "Show me", and the same card and spotlight as the tour point at the new thing. Same fields as a tour step.
  // Every id used in releases.js must exist here (tests/releases.test.js checks it).
  // the play button of the Original row in the open song menu
  const originalPlay = () => { const row = [...document.querySelectorAll('.fx-modal.songmenu .fx-nongrow')].find(r => [...r.querySelectorAll('.fx-chip')].some(c => c.textContent === 'Original')); return row ? row.querySelector('.nong-icon') : null; };
  const SPOTLIGHTS = {
    'installs': {
      tab: 'settings',
      target: '#installsCard h3',
      side: 'bottom',
      title: 'Installs',
      body: 'Install, update, fix or uninstall the Quick Launch mod here.',
    },
    'discord-webhook': {
      tab: 'settings',
      target: '#discordCard h3',
      side: 'bottom',
      title: 'Discord bot',
      body: 'Set up a bot, choose what it sends and design each message here, with a live preview.',
    },
    'diff-examples': {
      tab: 'list',
      needsLevels: true,
      before: async () => {
        await waitFor(() => q('#list .list-row'));
        if (state.selectedId == null && state.filtered && state.filtered[0] && typeof selectLevel === 'function') selectLevel(state.filtered[0]);
        await waitFor(() => q('#detailInner .diff-eye'), 3000);
      },
      target: () => q('#detailInner .diff-eye') || q('#detailInner .level-facts'),
      side: 'bottom',
      title: 'Difficulty examples',
      body: 'The eye beside a level’s difficulty opens the list of difficulties. Click one to see example levels of its tiers.',
    },
    'adaptive-start': {
      tab: 'settings',
      target: '#adaptiveStartRow',
      side: 'left',
      title: 'Starting level',
      body: 'Choose the level whose picture and colours Adaptive Glass starts with, until you open a level. It only applies while the Adaptive Glass theme is selected.',
    },
    'original-song-play': {
      tab: 'list',
      needsLevels: true,
      noScroll: true,
      when: () => (state.levels || []).some(l => Number(l.song) >= 1 && Number(l.song) <= 9999999),
      before: async () => {
        await waitFor(() => q('#list .list-row'));
        if (state.selectedId == null && state.filtered && state.filtered[0] && typeof selectLevel === 'function') selectLevel(state.filtered[0]);
        const usable = (l) => l && Number(l.song) >= 1 && Number(l.song) <= 9999999;
        const open = state.selectedId != null ? (state.levels || []).find(l => l.id === state.selectedId) : null;
        const l = usable(open) ? open : (state.levels || []).find(usable);
        if (l && typeof fx !== 'undefined' && fx.openSongLevels) fx.openSongLevels(l.song, l.level_id);
        await waitFor(() => originalPlay(), 6000);
        await sleep(250);
      },
      after: () => { if (typeof fx !== 'undefined' && fx.closeModal) fx.closeModal(); },
      target: () => originalPlay() || q('.fx-modal.songmenu') || q('.fx-modal'),
      side: 'left',
      title: 'Listen to the original song',
      body: 'The <b>Original</b> row of the song menu has a play button too. It downloads the song’s own file, plays it here, and deletes the file when the playback stops.',
    },
    'export-tags': {
      tab: 'settings',
      // the button needs raw responses on, and that switch needs advanced settings on: the first of the three that shows is pointed at
      target: () => (appSettings.showAdvanced !== true ? document.getElementById('showAdvanced')?.closest('label')
        : appSettings.showRaw !== true ? document.getElementById('showRawToggle')?.closest('label') : '#levelTagExport'),
      side: 'left',
      title: 'Export tags',
      body: 'This button saves a file with every tag id found in the saved level lists, together with its name and category. It is only shown while <b>Show raw API responses</b> is on.',
    },
    'submit-record': {
      tab: 'submissions',
      target: '#submitRecordBtn',
      side: 'bottom',
      title: 'Submit a record',
      body: 'This button opens the record submission form: the level, the completion link, the device and the mod menu. A moderator checks the record, and it then shows in this list.',
    },
    'submission-eta': {
      tab: 'submissions',
      before: async () => { await waitFor(() => q('#submissionsList .submission-card') || q('#submissionsState'), 4000); },
      target: () => q('#submissionsList [id^="seta-"]') || q('#submissionsList .submission-card') || q('#submissionsState') || q('#submitRecordBtn'),
      side: 'bottom',
      title: 'Submission ETA',
      body: 'A submission that is still waiting shows an ETA beside its queue place. It starts as “measuring” and becomes an estimate once the place has moved while the app was open.',
    },
    'level-runs': {
      tab: 'personal',
      target: () => q('#plMoveAllIn:not([hidden])') || q('#plTable .pl-row.has-runs') || q('#plTable .pl-row:not(.pl-head)') || q('#plTable'),
      side: 'bottom',
      title: 'Runs inside a level',
      body: 'A level with a 100% run can hold its runs. <b>Move all in</b>, in the Runs heading, puts every run whose level has a 100% row there; click the level’s row to open them, and <b>Move all out</b> brings them back.',
    },
    'level-preview': {
      tab: 'settings',
      target: '#previewCard',
      side: 'left',
      title: 'Level previews',
      body: 'Hold the pointer on a level name for about a second to see a preview with the level’s picture, its description, tags and packs. This setting switches it off.',
    },
    'settings-groups': {
      tab: 'settings',
      target: '#settingsJump',
      side: 'bottom',
      title: 'Settings groups',
      body: 'Each button opens a category of settings and goes to it. The search box finds a single setting.',
    },
    'gd-folder': {
      tab: 'settings',
      target: ['#gdFolderCard', '#gdFolderInfo'],
      side: 'left',
      title: 'Geometry Dash folder',
      body: 'The app finds Geometry Dash’s song folder by itself. <b>Geometry Dash file changes</b> sets how much it may change there (Off, Safe or Risky) and describes the risk of each; <b>Undo last change</b> reverses the latest one. The <b>more</b> button beside a song ID opens its nongs.',
    },
    'song-menu': {
      tab: 'list',
      needsLevels: true,
      when: () => (state.levels || []).some(l => Number(l.song) >= 1 && Number(l.song) <= 9999999),
      // the real song menu opens (the “more” button beside a song ID does the same), so its “i” button is what gets highlighted
      before: async () => {
        await waitFor(() => q('#list .list-row'));
        const l = (state.levels || []).find(x => Number(x.song) >= 1 && Number(x.song) <= 9999999);
        if (l && typeof fx !== 'undefined' && fx.openSongLevels) fx.openSongLevels(l.song, l.level_id);
        await waitFor(() => q('.fx-modal .fx-info'), 4000);
      },
      target: () => q('.fx-modal .fx-info') || q('.fx-modal'),
      side: 'bottom',
      title: 'Nongs in the song menu',
      body: 'The <b>more</b> button beside a song ID lists its nongs. The <b>i</b> in the corner explains the buttons: <b>Download</b> (arrow) saves a file, <b>Listen</b> (play) plays it, with Pause and Stop in the status bar, and deletes the temporary file afterwards, and depending on <b>Geometry Dash file changes</b> there are <b>Download to GD</b>, <b>Select</b> and <b>Delete</b>. What Jukebox has selected updates every 2 seconds.',
      after: () => { if (typeof fx !== 'undefined' && fx.closeModal) fx.closeModal(); },
    },
    'death-tracker': {
      tab: 'personal',
      target: ['#plTable [data-pl-dt]', '#plTable', '#tab-personal .tab-title-row'],
      side: 'bottom',
      title: 'Death Tracker skull',
      body: 'When the Geode mod <b>Death Tracker</b> is installed and has data for a level, a <b>skull</b> button appears on that level’s row and on its runs. It opens a large window with a session picker at the top (All, then each session), the mod’s attempts, playtime and From 0, Runs, To 100 and Best runs lists, and a graph of the pass rate or reach rate. On a run, that run is marked in the Runs list and in the graph. The data is read from the game’s folder (read only).',
    },
    'personal-notes': {
      tab: 'personal',
      target: ['#plNotesBtn', '#tab-personal .tab-title-row'],
      side: 'bottom',
      title: 'Personal list notes',
      body: 'The <b>Notes</b> button opens a page where a level from the list gets free notes and a day counter. The + adds a day (and asks first if one was already added today), the − always asks, and the time of the last click is shown under the counter.',
      before: async () => { if (typeof fx !== 'undefined' && fx.showNotes) fx.showNotes(true); await new Promise(r => setTimeout(r, 120)); },
      after: () => { if (typeof fx !== 'undefined' && fx.showNotes) fx.showNotes(false); },
    },
    'more-filters': {
      tab: 'list',
      target: ['#extraFilters', '#tagFilterPanel', '#tagFilterBtn'],
      side: 'bottom',
      title: 'More filters',
      body: 'Under the <b>tag</b> button: ranges for position, list points and GDDL tier, plus EDEL rating, two-player, raw footage required, favourited and followed. They combine with the tags, the search box and the status menu, and a saved filter keeps them.',
      before: async () => { const c = document.getElementById('tagFilterCollapse'); if (c && !c.classList.contains('open')) { c.dataset.spotOpened = '1'; c.classList.add('open'); } await new Promise(r => setTimeout(r, 300)); },
      after: () => { const c = document.getElementById('tagFilterCollapse'); if (c && c.dataset.spotOpened) { delete c.dataset.spotOpened; c.classList.remove('open'); } },
    },
    'search-keys': {
      tab: 'list',
      target: ['.search-wrap'],
      side: 'bottom',
      title: 'Search keys',
      body: 'Besides <code>pos:</code>, <code>tag:</code> and <code>status:</code>, the search box understands <code>points:</code>, <code>edel:</code>, <code>gddl:</code>, <code>nlw:</code>, <code>2p:</code>, <code>raw:</code>, <code>fav:</code>, <code>followed:</code> and <code>desc:</code>. The <b>i</b> button lists them all.',
    },
    'tag-descriptions': {
      tab: 'list',
      target: ['#tagFilterPills .tag-pill', '#tagFilterBtn'],
      side: 'bottom',
      title: 'Tag descriptions',
      body: 'Hover a tag to read its description. It works in the tag filter, under a level’s video and in the multi-select. <b>Load descriptions</b> in the tag filter reads the ones that are still missing.',
      before: async () => { const c = document.getElementById('tagFilterCollapse'); if (c && !c.classList.contains('open')) { c.dataset.spotOpened = '1'; c.classList.add('open'); } await new Promise(r => setTimeout(r, 300)); },
      after: () => { const c = document.getElementById('tagFilterCollapse'); if (c && c.dataset.spotOpened) { delete c.dataset.spotOpened; c.classList.remove('open'); } },
    },
    'notes-history': {
      tab: 'personal',
      target: ['#plNotes .pl-hist-toggle', '#plNotes .pl-day-row', '#plNotesBtn', '#tab-personal .tab-title-row'],
      side: 'bottom',
      title: 'Notes click history',
      body: 'Under each counter, the <b>History</b> button lists every click of the + and −: the sign, the day the counter went to, and the date and time. The newest clicks come first, and the list holds the latest 500 clicks of a note.',
      before: async () => { if (typeof fx !== 'undefined' && fx.showNotes) fx.showNotes(true); await new Promise(r => setTimeout(r, 120)); },
      after: () => { if (typeof fx !== 'undefined' && fx.showNotes) fx.showNotes(false); },
    },
    'rank-history': {
      tab: 'personal',
      target: ['#plStats .fx-stat-sec', '#plStatsBtn', '#tab-personal .tab-title-row'],
      side: 'bottom',
      title: 'Rank history',
      body: 'Each time the app runs, the leaderboard rank of your completions and of your personal list is saved. The Rank history tab of the stats draws it as a graph, for any sorting and over everyone or inside your country.',
      before: async () => { if (typeof fx !== 'undefined' && fx.showStats) fx.showStats(true, 'rank'); await new Promise(r => setTimeout(r, 160)); },
      after: () => { if (typeof fx !== 'undefined' && fx.showStats) fx.showStats(false); },
    },
    'pl-stats': {
      tab: 'personal',
      target: ['#plStatsBtn', '#tab-personal .tab-title-row'],
      side: 'bottom',
      title: 'Personal list stats',
      body: 'The <b>Stats</b> button opens an All page with every section under its heading, or one tab at a time (overview, timeline, difficulty, attempts, details, rank history, yearly recap), with a period choice for one year or all.',
      before: async () => { if (typeof fx !== 'undefined' && fx.showStats) fx.showStats(true); await new Promise(r => setTimeout(r, 120)); },
      after: () => { if (typeof fx !== 'undefined' && fx.showStats) fx.showStats(false); },
    },
    'fav-completed': {
      tab: 'favourites',
      target: () => q('#tab-favourites .fav-pill.fav-label') || q('#tab-favourites .tab-title-row'),
      side: 'bottom',
      title: 'Beaten, not accepted yet',
      body: 'On a favourite that is not completed, open its label menu and choose <b>! Completed</b>. It moves to the Completed group with a “!” until the list counts it as completed.',
    },
    'song-id-copy': {
      tab: 'list',
      needsLevels: true,
      when: () => (state.levels || []).some(l => Number(l.song) > 0),
      before: async () => {
        await waitFor(() => q('#list .list-row'));
        const l = (state.filtered || []).find(x => Number(x.song) > 0) || (state.levels || []).find(x => Number(x.song) > 0);
        if (l && typeof selectLevel === 'function') selectLevel(l, { force: true });
        await waitFor(() => q('#detailInner .song-id'), 3000);
      },
      target: () => q('#detailInner .song-id'),
      side: 'bottom',
      title: 'Song ID',
      body: 'Clicking the song’s number copies it. The <b>more</b> button beside it opens the song menu.',
    },
    'level-card': {
      tab: 'list',
      needsLevels: true,
      before: async () => {
        await waitFor(() => q('#list .list-row'));
        if (state.selectedId == null && state.filtered && state.filtered[0] && typeof selectLevel === 'function') selectLevel(state.filtered[0]);
        await waitFor(() => q('#detailInner .detail-title .title-tools'), 3000);
      },
      // with the buttons folded away the button is not there to point at: show the row's arrow instead
      target: () => { const b = q('#detailInner .detail-title [data-level-card]'); return b && b.offsetParent ? b : q('#detailInner .detail-title .title-tools'); },
      side: 'bottom',
      title: 'Level cards',
      body: 'This button makes a picture of the level to copy or save, and you pick what it shows: the picture, position, points, tiers, tags, whether you completed it and more. It is also in a level’s right-click menu.',
    },
    'video-queue': {
      tab: 'list',
      needsLevels: true,
      before: async () => {
        await waitFor(() => q('#list .list-row'));
        if (state.selectedId == null && state.filtered && state.filtered[0] && typeof selectLevel === 'function') selectLevel(state.filtered[0]);
        await waitFor(() => q('#detailInner .detail-title .title-tools'), 3000);
      },
      target: () => { const b = q('#detailInner .detail-title [data-queue-add]'); return b && b.offsetParent ? b : q('#detailInner .detail-title .title-tools'); },
      side: 'bottom',
      title: 'Video queue',
      body: 'This button adds the level’s video to the <b>video queue</b>. The queue plays one video after another in the corner player, and Next and Previous on your media keys move through it. <b>Queue</b> in the video bar opens it.',
    },
    'profile-card': {
      tab: 'profile',
      when: () => !!state.signedIn,
      before: async () => { await waitFor(() => q('#profileContent [data-profile-card]'), 6000); },
      target: () => q('#profileContent .profile-actions'),
      side: 'right',
      title: 'Profile cards and comparing',
      body: '<b>Export card</b> makes a picture of this profile to copy or save. On another player’s profile, <b>Compare with me</b> shows which levels they have beaten that you have not, and the other way round.',
    },
    'level-buttons': {
      tab: 'settings',
      target: () => { const p = q('#toolPicker'); return p && p.closest('.settings-card'); },
      side: 'left',
      title: 'Level buttons',
      body: 'Every button that can sit beside a level’s name is listed here. <b>Click one to show or hide it</b> everywhere; clicking it here does not use it.',
    },
    'gd-details': {
      tab: 'settings',
      target: () => { const t = q('#gdDetailsToggle'); return t && t.closest('.settings-card'); },
      side: 'left',
      title: 'GD level details',
      body: 'Shows a level’s <b>length, objects, downloads, likes, rate type and in-game description</b> under its facts. Turn it off here and nothing is requested from the game server.',
    },
    'gd-extended': {
      tab: 'settings',
      target: () => { const t = q('#gdExtendedToggle'); return t && t.closest('.settings-card'); },
      side: 'left',
      title: 'Extended level info',
      body: 'Adds the level’s <b>creator, stars, copied-from level, upload and update times and editor time</b> to the GD level details card. It needs GD level details to be on.',
    },
    'level-download': {
      tab: 'settings',
      target: () => { const b = q('#levelDlStart'); return b && b.closest('.setting-line'); },
      side: 'left',
      title: 'Download all level data',
      body: 'Downloads the chosen data for every level, one level at a time. While it runs, the line next to <b>Stop</b> shows how many levels are done and <b>about how long is left</b>.',
    },
    'sync-timing': {
      tab: 'settings',
      target: () => { const l = q('#syncSaveLine'); return l && l.offsetParent ? l.parentElement : q('#syncDriveLine'); },
      side: 'left',
      title: 'Sync timing',
      body: 'Once a Google Drive folder is chosen, the save, check, link and timer options sit side by side here.',
    },
    'settings-card-groups': {
      tab: 'settings',
      target: () => { const c = q('#bgStyleSelect'); return c && c.closest('.settings-card'); },
      side: 'left',
      title: 'Settings groups',
      body: 'The Background card is split into <b>Backdrop</b>, <b>Blur and brightness</b> and <b>Pictures</b>. Appearance and Command palette have labelled groups too.',
    },
    'nong-volume': {
      tab: 'settings',
      target: () => { const v = q('#statusDock .status-vol:not([hidden])'); return v ? v.closest('.status-chip') : (q('#statusDockToggle') && q('#statusDockToggle').closest('.setting-line')); },
      side: 'left',
      title: 'Volume and Back',
      body: 'While a nong from the song menu plays, its chip in the status bar has a speaker button that opens a volume slider, and a Back button that returns to the song menu. The status bar setting is shown here.',
    },
    'leaderboard-sort': {
      tab: 'leaderboard',
      before: async () => {
        if (lbState.board !== 'players') setLbBoard('players', { push: false });
        await waitFor(() => { const o = q('#lbOrder'); const dd = o && o.closest('.dd'); return dd && dd.offsetParent; }, 1500);
      },
      target: () => { const o = q('#lbOrder'); return (o && o.closest('.dd')) || q('#tab-leaderboard .title-actions'); },
      side: 'bottom',
      title: 'Sort the leaderboard',
      body: 'This dropdown sorts the players by total points, raw points, extreme count or hardest level. The # column shows the rank for the chosen sorting.',
    },
    'leaderboard-whatif': {
      tab: 'leaderboard',
      target: () => q('#lbWhatIfBtn'),
      side: 'bottom',
      title: 'What if… on the leaderboard',
      body: 'Opens the points what-if with the list, sorting and country that the leaderboard is showing. Rank by and Country can be changed in the window.',
    },
    'leaderboard-country': {
      tab: 'leaderboard',
      before: async () => {
        if (lbState.board !== 'players') setLbBoard('players', { push: false });
        await waitFor(() => q('#lbTable .lb-row:not(.lb-head) .lb-flag'), 3000);
      },
      target: () => q('#lbTable .lb-row:not(.lb-head) .lb-flag') || q('#lbTable'),
      side: 'right',
      title: 'Filter by country',
      body: 'Click a player’s flag to show only the players from that country. The Clear country filter button at the top of the list removes the filter.',
    },
    'music-visualizer': {
      tab: 'settings',
      target: () => q('#vizCard'),
      side: 'left',
      title: 'Music visualizer',
      body: 'Draws the sound of a nong or original song that is being listened to along the bottom of the app. It is off by default. The style, size, colour and response are set here.',
    },
    'nong-seek': {
      tab: 'settings',
      target: () => { const v = q('#statusDock .status-seek:not([hidden])'); return v ? v.closest('.status-chip') : (q('#statusDockToggle') && q('#statusDockToggle').closest('.setting-line')); },
      side: 'left',
      title: 'Seek bar',
      body: 'While a nong from the song menu plays, its chip in the status bar has a bar with the time so far and the length of the song. Click or drag it to skip to another place. The lighter bar behind the played part shows how much of the song has downloaded. The status bar setting is shown here.',
    },
    'hover-sounds': {
      tab: 'settings',
      target: () => { const t = q('#hoverSounds'); return t && t.closest('.setting-line'); },
      side: 'left',
      title: 'Hover sounds',
      body: 'Turn this on for a soft tick when the pointer moves onto something clickable. The volume is the slider below it.',
    },
    'update-progress': {
      tab: 'settings',
      target: () => { const t = q('#statusDockToggle'); return t && t.closest('.setting-line'); },
      side: 'left',
      title: 'Update download',
      body: 'While an update downloads, the status bar shows its progress, size and time left. Switch the bar off here.',
    },
    'corner-roundness': {
      tab: 'settings',
      target: () => { const t = q('#radiusSlider'); return t && t.closest('.setting-line'); },
      side: 'left',
      title: 'Corner roundness',
      body: 'This slider now changes the corners of every card, box and panel in the app, including newer windows and lists.',
    },
    'status-bar': {
      tab: 'settings',
      target: () => { const t = q('#statusDockToggle'); return t && t.closest('.setting-line'); },
      side: 'left',
      title: 'Status bar',
      body: 'While something runs in the background (a download, a sync, a minimised video) a small bar pops up at the bottom of the window. Switch it off here.',
    },
    'level-buttons': {
      tab: 'settings',
      target: () => { const t = q('#toolPicker'); return t && t.closest('.settings-card'); },
      side: 'left',
      title: 'Level buttons',
      body: 'Click a button to show or hide it everywhere. Which ones are hidden is saved with the <b>Demonlist settings</b> in the Google Drive save.',
    },
    'ui-size': {
      tab: 'settings',
      target: () => { const s = q('#uiScaleSlider'); return s && s.closest('.setting-line'); },
      side: 'left',
      title: 'Interface size',
      body: 'Makes everything in the window larger or smaller. <b>Ctrl</b> or <b>Cmd</b> with <b>+</b> and <b>−</b> does the same, and <b>0</b> sets it back to 100%.',
    },
    'theme-system': {
      tab: 'settings',
      target: () => { const s = q('#themeAuto'); return s && s.closest('.settings-card'); },
      side: 'left',
      title: 'Light theme',
      body: 'There is now a <b>Light</b> theme in the picker. <b>Match the system</b> uses it while the computer is in light mode and your chosen theme while it is in dark mode.',
    },
  };
  let activeSteps = STEPS; // the tour, or the highlights being shown
  let highlightMode = false;

  function build() {
    root = document.createElement('div');
    root.id = 'tour';
    root.hidden = true;
    root.innerHTML = `
      <div class="tour-block"></div>
      <div class="tour-spot"></div>
      <div class="tour-card" role="dialog" aria-live="polite" aria-label="App tour">
        <div class="tour-meta"><span class="tour-count"></span></div>
        <div class="tour-progress"><i></i></div>
        <div class="tour-text"><h3></h3><p></p></div>
        <div class="tour-actions">
          <button class="linklike tour-skip" type="button">Skip tour</button>
          <span class="tour-spacer"></span>
          <button class="btn btn-ghost tour-back" type="button">Back</button>
          <button class="btn tour-next" type="button">Next</button>
        </div>
      </div>`;
    document.body.appendChild(root);
    spot = root.querySelector('.tour-spot');
    card = root.querySelector('.tour-card');
    root.querySelector('.tour-next').addEventListener('click', () => next());
    root.querySelector('.tour-back').addEventListener('click', () => back());
    root.querySelector('.tour-skip').addEventListener('click', () => finish());
  }

  const resolve = (t) => (typeof t === 'function' ? resolve(t()) : (typeof t === 'string' ? q(t) : t));
  function targetRect(target) {
    const list = (Array.isArray(target) ? target : [target]).map(resolve).flat().filter(Boolean);
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    list.forEach(e => {
      const rc = e.getBoundingClientRect();
      if (rc.width <= 0 || rc.height <= 0) return;
      l = Math.min(l, rc.left); t = Math.min(t, rc.top); r = Math.max(r, rc.right); b = Math.max(b, rc.bottom);
    });
    return Number.isFinite(l) ? { left: l, top: t, right: r, bottom: b, width: r - l, height: b - t } : null;
  }

  // Put the spotlight on the rectangle (or dim everything when there is none), then place the card beside it.
  function place(rect, sidePref) {
    const pad = 8, gap = 16, margin = 12;
    const vw = window.innerWidth, vh = window.innerHeight;
    const cw = card.offsetWidth, ch = card.offsetHeight;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));

    if (!rect) {
      spot.style.left = vw / 2 + 'px'; spot.style.top = vh * 0.42 + 'px';
      spot.style.width = '0px'; spot.style.height = '0px';
      card.style.left = Math.round((vw - cw) / 2) + 'px';
      card.style.top = Math.round(Math.max(margin, vh * 0.42 - ch / 2)) + 'px';
      return;
    }
    const sx = clamp(rect.left - pad, 4, vw - 8), sy = clamp(rect.top - pad, 4, vh - 8);
    const sr = clamp(rect.right + pad, sx + 8, vw - 4), sb = clamp(rect.bottom + pad, sy + 8, vh - 4);
    spot.style.left = sx + 'px'; spot.style.top = sy + 'px';
    spot.style.width = (sr - sx) + 'px'; spot.style.height = (sb - sy) + 'px';

    const cx = (sx + sr) / 2, cy = (sy + sb) / 2;
    const fits = (x, y) => x >= margin && y >= margin && x + cw <= vw - margin && y + ch <= vh - margin;
    const spots = {
      bottom: [cx - cw / 2, sb + gap],
      top: [cx - cw / 2, sy - ch - gap],
      right: [sr + gap, cy - ch / 2],
      left: [sx - cw - gap, cy - ch / 2],
    };
    const order = [sidePref, 'bottom', 'top', 'right', 'left'].filter((s, i, a) => s && a.indexOf(s) === i);
    let pos = null;
    for (const s of order) {
      let [x, y] = spots[s];
      // slide along the edge so it stays on screen
      if (s === 'bottom' || s === 'top') x = clamp(x, margin, vw - cw - margin); else y = clamp(y, margin, vh - ch - margin);
      if (fits(x, y)) { pos = [x, y]; break; }
    }
    if (!pos) pos = [clamp(vw - cw - margin, margin, vw), clamp(vh - ch - margin, margin, vh)]; // target fills the window: tuck the card in the corner
    card.style.left = Math.round(pos[0]) + 'px';
    card.style.top = Math.round(pos[1]) + 'px';
  }

  function setText(step, i) {
    const val = (v) => (typeof v === 'function' ? v() : v);
    card.querySelector('h3').textContent = val(step.title);
    card.querySelector('p').innerHTML = val(step.body);
    const visible = visibleSteps();
    const pos = visible.indexOf(i);
    card.querySelector('.tour-count').textContent = `${pos + 1} of ${visible.length}`;
    card.querySelector('.tour-progress i').style.width = `${((pos + 1) / visible.length) * 100}%`;
    const first = pos === 0, last = pos === visible.length - 1;
    card.querySelector('.tour-back').hidden = first;
    card.querySelector('.tour-skip').hidden = last;
    card.querySelector('.tour-next').textContent = highlightMode ? (last ? 'Done' : 'Next') : (first ? 'Start tour' : (last ? 'Finish' : 'Next'));
    card.querySelector('.tour-skip').textContent = highlightMode ? 'Skip' : 'Skip tour';
    card.classList.remove('swap'); void card.offsetWidth; card.classList.add('swap'); // little fade for the new text
  }

  // Steps that make no sense right now (no level data yet, tab-bar options this platform lacks) are skipped.
  const stepOk = (s) => !(s.needsLevels && !(state.levels && state.levels.length)) && !(s.when && !s.when());
  function visibleSteps() { return activeSteps.map((s, i) => i).filter(i => stepOk(activeSteps[i])); }

  // "Tabs in the top bar" options are hidden until that setting is on. For the steps that explain them they are
  // revealed temporarily (the setting itself is never touched) and put back as soon as the tour moves on.
  let navOptionsForced = false;
  function forceNavOptions(on) {
    const box = q('#navTopOptions');
    if (!box) return;
    if (on) { navOptionsForced = true; box.hidden = false; }
    else if (navOptionsForced) { navOptionsForced = false; box.hidden = !document.body.classList.contains('nav-top'); }
  }

  async function show(i) {
    const seq = ++goSeq;
    const step = activeSteps[i];
    index = i;
    setText(step, i);
    forceNavOptions(!!step.navOptions);
    if (step.tab && !q(`#tab-${step.tab}.active`)) {
      showTab(step.tab);
      await sleep(380); // the tab fades in; measure after it has settled
    }
    if (step.before) { try { await step.before(); } catch { /* a step that can't prepare still shows */ } }
    if (seq !== goSeq || !active) return;

    let target = step.target;
    if (target && !step.noScroll) {
      const el = await waitFor(() => [].concat(resolve(target)).flat().find(Boolean), 1500);
      if (el && window.unfoldSettingsFor) unfoldSettingsFor(el); // (a setting inside a folded category opens it)
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center', inline: 'nearest' });
      await sleep(60);
    } else if (target) {
      await waitFor(() => [].concat(resolve(target)).flat().find(Boolean), 1500);
    }
    if (seq !== goSeq || !active) return;
    const side = typeof step.side === 'function' ? step.side() : step.side;
    place(target ? targetRect(target) : null, side);
    // layout can still shift a little (images, async content): measure once more
    setTimeout(() => { if (active && seq === goSeq) place(target ? targetRect(target) : null, side); }, 350);
  }

  async function go(delta) {
    const visible = visibleSteps();
    const at = visible.indexOf(index);
    const to = visible[at + delta];
    const cur = activeSteps[index];
    if (cur && cur.after) { try { cur.after(); } catch { /* ignore */ } }
    if (to === undefined) { if (delta > 0) finish(); return; }
    await show(to);
  }
  const next = () => go(1);
  const back = () => go(-1);

  let onHighlightDone = null; // what to do when the highlights end (the What's new window opens again)
  function finish() {
    if (!active) return;
    active = false;
    const done = highlightMode ? onHighlightDone : null;
    onHighlightDone = null;
    goSeq++;
    const cur = activeSteps[index];
    if (cur && cur.after) { try { cur.after(); } catch { /* ignore */ } }
    if (typeof hideContextMenu === 'function') hideContextMenu();
    forceNavOptions(false);
    root.hidden = true;
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    if (startTab && !q(`#tab-${startTab}.active`)) showTab(startTab);
    if (!highlightMode && typeof setSetting === 'function') setSetting('tourSeen', TOUR_VERSION);
    activeSteps = STEPS; highlightMode = false;
    if (done) setTimeout(done, 250);
  }

  function onKey(e) {
    if (!active) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(); }
    else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); next(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); back(); }
  }
  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (active) show(index); }, 200); // re-run the step (the right-click menu closes on resize)
  }

  function startTour() {
    if (active) return;
    activeSteps = STEPS; highlightMode = false;
    launch();
  }
  // the highlights for the given ids (see SPOTLIGHTS); false when there is nothing to show
  function startHighlights(ids, done) {
    const list = (ids || []).map(id => SPOTLIGHTS[id]).filter(Boolean);
    if (active || !list.length) return false;
    activeSteps = list; highlightMode = true; onHighlightDone = typeof done === 'function' ? done : null;
    launch();
    return true;
  }
  function launch() {
    if (!root) build();
    const current = q('.tab.active');
    startTab = current ? current.id.replace(/^tab-/, '') : 'list';
    active = true;
    root.hidden = false;
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    show(visibleSteps()[0]);
    root.querySelector('.tour-next').focus();
  }

  // First open: wait for the list to arrive (so the list steps have something to show; gives up after
  // 8s if offline), let the screen settle, then start - once per tour version.
  async function maybeStartTour() {
    if ((appSettings.tourSeen || 0) >= TOUR_VERSION) return;
    await waitFor(() => state.levels && state.levels.length, 8000);
    await sleep(700);
    if (!document.hidden && !active) startTour();
  }

  window.startTour = startTour;
  window.startHighlights = startHighlights;
  window.hasHighlight = (id) => !!SPOTLIGHTS[id];
  // start once the app has loaded its settings, whichever of app.js / this file finished first
  if (window.appBooted) maybeStartTour();
  else window.addEventListener('aredl:ready', maybeStartTour, { once: true });
  const replay = document.getElementById('tourReplayBtn');
  if (replay) replay.addEventListener('click', startTour);
})();
