'use strict';
// The bot's slash commands, page buttons and menus. Replies are private and only the owner is answered.
const text = (content) => ({ type: 10, content });
const row = (...components) => ({ type: 1, components });
const button = (custom_id, label, style = 2, disabled = false) => ({ type: 2, style, label, custom_id, disabled });
const line = { type: 14 };
const md = (s) => String(s).replace(/[\\*_~`|[\]]/g, '\\$&').replace(/([@<])/g, '$1\u200b');
const card = (l, content) => text(content);
const divided = (items) => items.flatMap((x, n) => (n ? [line, x] : [x]));
// Discord timestamps: a date (d) is drawn the viewer's way, DD/MM/YYYY here; R is "3 days ago"
const stamp = (d, style) => { const t = Date.parse(/^\d{4}-\d\d-\d\d$/.test(d) ? `${d}T12:00:00Z` : d); return t ? `<t:${Math.floor(t / 1000)}:${style}>` : ''; };
const ago = (d) => stamp(d, 'R');
const box = (color, ...components) => [{ type: 17, accent_color: color, components }];
const videoOf = (d) => (d?.verifications || []).map(v => v?.video_url).find(u => /^https:\/\/\S+$/.test(u)) || '';
const BLUE = 0x3b82f6, YELLOW = 0xfacc15, GREEN = 0x4ade80;
const modeName = (m) => (m === 'platformer' ? 'Platformer' : 'Classic');

exports.create = (app) => {
  const { Pure } = app;
  const banner = async (mode, l) => { const url = l ? await app.image(mode, l) : ''; return url ? [{ type: 12, items: [{ media: { url } }] }] : []; };
  const songOf = async (mode, level) => Number(level.song ?? (await app.detail(mode, level.level_id))?.song) || 0;
  const find1 = async (mode, id) => (await app.levels(mode)).find(l => String(l.level_id) === String(id));
  const code = (x) => `${x.mode[0]}${x.l.level_id}`;
  const modeFrom = (c) => (c[0] === 'p' ? 'platformer' : 'classic');
  // opens a menu of the levels on this page, each with its picture, song, video and NONGs
  const optionsButton = (items) => button(`opts:${items.map(code).join(',')}`, '🧰 Level tools', 1);
  const facts = (l) => [`${typeof l.points === 'number' ? `${l.points / 10} pts` : ''}`, l.gddl_tier && `GDDL ${Math.round(l.gddl_tier * 10) / 10}`, l.nlw_tier && `NLW ${md(l.nlw_tier)}`, l.edel_enjoyment && `EDEL ${Math.round(l.edel_enjoyment * 10) / 10}`, l.two_player && '2 player'].filter(Boolean).join(' · ');
  const entry = (l, mode, extra = '', size = '###') => card(l, `${size} #${l.position ?? '—'} · ${md(l.name)}\n${[facts(l), mode === 'platformer' && 'Platformer'].filter(Boolean).join(' · ') || '—'}${extra}`);
  // one menu that opens a level's details
  const picker = (items) => row({ type: 3, custom_id: 'open', placeholder: 'Open a level…', options: items.map(({ l, mode }) => ({ label: `#${l.position ?? '—'} ${l.name}`.slice(0, 100), value: `${mode}:${l.level_id}` })) });
  // `size` items of a list, with previous / next buttons
  function paged(kind, items, page, size) {
    const pages = Math.max(1, Math.ceil(items.length / size)), p = Math.min(Math.max(0, page | 0), pages - 1);
    return { shown: items.slice(p * size, (p + 1) * size), nav: row(button(`${kind}:${p - 1}`, '◀ Previous', 2, p === 0), button('none', `Page ${p + 1} of ${pages}`, 2, true), button(`${kind}:${p + 1}`, 'Next ▶', 2, p >= pages - 1)) };
  }
  const bothLists = async () => ({ classic: await app.levels('classic'), platformer: await app.levels('platformer') });
  const locate = (lists, f) => {
    for (const mode of [f.mode || 'classic', f.mode === 'platformer' ? 'classic' : 'platformer']) { const l = lists[mode].find(x => String(x.level_id) === String(f.level_id)); if (l) return { l, mode }; }
    return { l: f, mode: f.mode || 'classic' };
  };

  async function listView(mode, page) {
    const levels = (await app.levels(mode)).filter(l => l.status !== 'Removed' && l.position != null).sort((a, b) => a.position - b.position);
    if (!levels.length) return box(BLUE, text('The list couldn’t be loaded.'));
    const { shown, nav } = paged(`list:${mode}`, levels, page, 5);
    return box(BLUE, text(`## ${modeName(mode)} Demon List · ${levels.length} levels`), ...(await banner(mode, shown[0])), ...divided(shown.map(l => entry(l, mode))), line, picker(shown.map(l => ({ l, mode }))), nav, row(optionsButton(shown.map(l => ({ l, mode })))));
  }
  async function followedView(page) {
    const following = app.following();
    if (!following.length) return box(YELLOW, text('You aren’t following any levels. Use /find to look one up.'));
    const lists = await bothLists(), all = following.map(f => locate(lists, f)).sort((a, b) => (a.l.position ?? 1e9) - (b.l.position ?? 1e9));
    const { shown, nav } = paged('followed', all, page, 5);
    return box(YELLOW, text(`## Followed levels · ${all.length}`), ...(await banner(shown[0].mode, shown[0].l)),
      ...divided(shown.map(({ l, mode }) => entry(l, mode, app.notices().filter(n => String(n.level_id) === String(l.level_id)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 1).map(n => `\n-# ${md(n.text)} ${ago(n.at)}`).join('')))),
      line, picker(shown), nav, ...(shown.length > 1 ? [row(optionsButton(shown))] : []));
  }
  async function levelView(mode, id, note) {
    const level = (await app.levels(mode)).find(l => String(l.level_id) === String(id));
    if (!level) return box(BLUE, text('That level isn’t on the list any more.'));
    const [detail, creators] = await Promise.all([app.detail(mode, id), app.creators(mode, id)]);
    const who = (u) => (typeof u === 'string' ? u : u?.global_name || u?.username || u?.name || '');
    const names = (Array.isArray(creators) ? creators : creators?.data || []).map(who).filter(Boolean);
    const followed = app.following().some(f => String(f.level_id) === String(id));
    const tags = Pure.tagNames(level.tags || []).join(', ');
    const updates = app.notices().filter(n => String(n.level_id) === String(id)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 5);
    const info = [
      `**Level ID** \`${level.level_id}\``,
      detail?.publisher && `**Publisher** ${md(who(detail.publisher))}`,
      names.length && `**Creators** ${md(names.slice(0, 8).join(', '))}${names.length > 8 ? ` +${names.length - 8}` : ''}`,
      tags && `**Tags** ${md(tags)}`,
      level.status && `**Status** ${md(level.status)}`,
    ].filter(Boolean).join('\n');
    const description = String(detail?.description || level.description || '').slice(0, 500);
    return box(followed ? YELLOW : GREEN, entry(level, mode, `\n-# ${modeName(mode)} list${followed ? ' · Following' : ''}`, '##'), ...(await banner(mode, level)), ...(description ? [line, text(`> ${md(description).replace(/\n/g, '\n> ')}`)] : []), line, text(info),
      ...(updates.length ? [line, text(`**Recent updates**\n${updates.map(n => `• ${md(n.text)} ${ago(n.at)}`).join('\n')}`)] : []),
      ...(note ? [text(`-# ${note}`)] : []),
      row(button(`video:${mode}:${id}`, '▶ Video', 1, !videoOf(detail)), button(`song:${mode}:${id}`, '🎶 Song info'), button(`nongs:${mode}:${id}`, '🎵 NONGs')),
      row(button(`lvl:${mode}:${id}`, '⚙ Options', 3), button('followed:0', 'Followed levels'),
        { type: 2, style: 5, label: 'Open on AREDL', url: Pure.webhookVars('follow', level, mode, '').link }));
  }
  async function nongView(mode, id) {
    const level = (await app.levels(mode)).find(l => String(l.level_id) === String(id));
    if (!level) return box(BLUE, text('That level isn’t on the list any more.'));
    const song = Number(level.song ?? (await app.detail(mode, id))?.song);
    const found = (await app.nongs(Number.isInteger(song) && song > 0 ? song : null, Number(level.level_id))).filter(e => e.key.length <= 100).slice(0, 10);
    const back = button(`open:${mode}:${id}`, 'Level details'), original = song > 0 ? [button(`orig:${song}`, '▶ Play original song', 3)] : [];
    if (!found.length) return box(BLUE, entry(level, mode), text('No NONGs are listed for this level.'), row(...original, back));
    return box(BLUE, entry(level, mode), ...(await banner(mode, level)), line,
      ...divided(found.map((e, n) => text(`**${n + 1} · ${md(e.name)}**\n-# ${md(e.artist || 'Unknown artist')}${e.forLevel ? ' · made for this level' : ''}`))),
      row({ type: 3, custom_id: 'play', placeholder: 'Play a NONG…', options: found.map((e, n) => ({ label: `${n + 1} · ${e.name}`.slice(0, 100), description: (e.artist || 'Unknown artist').slice(0, 100), value: e.key })) }), row(...original, back));
  }

  // the personal list: 100% completions (hardest first by GDDL tier), or the runs (newest first)
  async function personalView(view, page) {
    const runs = view === 'runs', lists = await bothLists();
    const startOf = (e) => (e.startPercent != null && Number(e.startPercent) < Number(e.percent ?? 100) ? Number(e.startPercent) : null);
    const done = (e) => (e.percent == null || Number(e.percent) >= 100) && startOf(e) == null;
    const rows = app.personal().filter(e => e && done(e) !== runs).map(e => {
      const mode = e.mode || 'classic', l = (lists[mode] || []).find(x => String(x.level_id) === String(e.level_id));
      const tier = Number((e.auto?.tier === false ? e.manual?.tier : l?.gddl_tier ?? e.snap?.gddl_tier) || 0) || 0;
      return { e, mode, l, tier, name: l?.name || e.snap?.name || e.manual?.name || 'Unknown level' };
    }).sort((a, b) => (runs ? String(b.e.date || '').localeCompare(String(a.e.date || '')) : b.tier - a.tier) || a.name.localeCompare(b.name));
    const tabs = row(button('pltab:completions', 'Completions', runs ? 2 : 1), button('pltab:runs', 'Runs', runs ? 1 : 2));
    const title = `## Personal list: ${runs ? 'runs' : 'completions'} · ${rows.length}`;
    if (!rows.length) return box(GREEN, text(title), text(runs ? 'No runs saved yet.' : 'No completions saved yet.'), tabs);
    const { shown, nav } = paged(`personal:${runs ? 'runs' : 'completions'}`, rows, page, 5);
    const first = Math.max(0, rows.indexOf(shown[0]));
    const open = [...new Map(shown.filter(x => x.l).map(x => [`${x.mode}:${x.l.level_id}`, x])).values()];
    return box(GREEN, text(title), ...(await banner(shown[0].mode, shown[0].l || shown[0].e)), ...divided(shown.map(({ e, mode, l, tier, name }, n) => {
      const start = startOf(e), video = /^https:\/\/[^\s)]+$/.test(e.video) ? `[Video](${e.video})` : '';
      return card(l, [`### ${runs ? '' : `${first + n + 1} · `}${md(name)}${runs ? ` · **${start != null ? `${start}–${Number(e.percent)}` : Number(e.percent ?? 100)}%**` : ''}`,
        [l?.position != null && `AREDL #${l.position}`, tier && `GDDL ${Math.round(tier * 10) / 10}`, mode === 'platformer' && 'Platformer'].filter(Boolean).join(' · '),
        [e.attempts != null && `${Number(e.attempts).toLocaleString('en-GB')} attempts`, !runs && e.completions > 1 && `${Number(e.completions)} completions`, stamp(e.date, 'd'), video].filter(Boolean).join(' · ')].filter(Boolean).join('\n'));
    })), line, ...(open.length ? [picker(open)] : []), tabs, nav, ...(open.length > 1 ? [row(optionsButton(open))] : []));
  }

  async function songView(mode, id) {
    const level = await find1(mode, id);
    if (!level) return box(BLUE, text('That level isn’t on the list any more.'));
    const song = await songOf(mode, level), info = song > 0 ? await app.songInfo(song) : null;
    const back = button(`open:${mode}:${id}`, 'Level details'), nongs = button(`nongs:${mode}:${id}`, '🎵 NONGs');
    if (!info) return box(BLUE, text(`## ${md(level.name)}: song\n${song < 0 ? 'This level uses an official Geometry Dash song.' : song ? `Song ID ${song}. The game server gave no details.` : 'No song is listed.'}`), row(nongs, back));
    const q = encodeURIComponent(`${info.name} ${info.artist}`.trim()), link = (label, url) => ({ type: 2, style: 5, label, url });
    return box(BLUE, text(`## ${md(info.name)}\n### ${md(info.artist || 'Unknown artist')}\n-# Song in ${md(level.name)}`), line,
      text(`**Song ID** \`${song}\`${info.size ? `\n**Size** ${md(info.size)} MB` : ''}`),
      row(link('Search Spotify', `https://open.spotify.com/search/${q}`), link('Search YouTube', `https://www.youtube.com/results?search_query=${q}`), link('Newgrounds', `https://www.newgrounds.com/audio/listen/${song}`)),
      row(button(`orig:${song}`, '▶ Play original song', 3), nongs, back));
  }
  async function imageView(mode, id) {
    const level = await find1(mode, id);
    return level ? box(BLUE, text(`## ${md(level.name)}`), ...(await banner(mode, level)), row(button(`open:${mode}:${id}`, 'Level details'))) : box(BLUE, text('That level isn’t on the list any more.'));
  }
  async function optionsView(codes) {
    const found = (await Promise.all([...new Set(codes.split(','))].map(async c => ({ mode: modeFrom(c), l: await find1(modeFrom(c), c.slice(1)) })))).filter(x => x.l);
    if (!found.length) return box(BLUE, text('Those levels aren’t on the list any more.'));
    return box(BLUE, text('## Level options'), row({ type: 3, custom_id: 'optpick', placeholder: 'Choose a level…', options: found.map(x => ({ label: `#${x.l.position ?? '—'} ${x.l.name}`.slice(0, 100), value: `${x.mode}:${x.l.level_id}` })) }));
  }
  async function actionsView(mode, id) {
    const level = await find1(mode, id);
    if (!level) return box(BLUE, text('That level isn’t on the list any more.'));
    const b = (kind, label) => button(`${kind}:${mode}:${id}`, label);
    return box(BLUE, entry(level, mode, '', '##'), line, row(b('image', '🖼 View image'), b('song', '🎶 Song info'), b('video', '▶ Video')), row(b('nongs', '🎵 NONGs'), b('open', 'Level details'), b('lvl', '⚙ Options')));
  }
  function settingsView(note) {
    const now = app.imageSetting();
    return box(BLUE, text('## Settings\n### Level pictures\n-# App: the picture the app uses for each level, including your per-level choices'),
      row({ type: 3, custom_id: 'setimg', options: [['app', 'Same as the app'], ['aredl', 'AREDL picture'], ['youtube', 'YouTube thumbnail']].map(([value, label]) => ({ value, label, default: value === now })) }),
      text('### Replies\n-# Private replies can be dismissed and only you see them. Normal messages can be seen by anyone in the channel; the bot keeps one of each panel and removes the older one.'),
      row({ type: 3, custom_id: 'setpriv', options: [['private', 'Private (dismissable)'], ['normal', 'Normal messages']].map(([value, label]) => ({ value, label, default: (value === 'private') === app.isPrivate() })) }), ...(note ? [text(`-# ${note}`)] : []));
  }

  const CHANGES = { placed: 'Placed', raised: 'Raised', lowered: 'Lowered', swapped: 'Swapped', pending: 'Pending', removed: 'Removed', movedtolegacy: 'Moved to legacy' };
  let changeCache = new Map(); // `${mode}:${page}` -> { at, list }, kept five minutes
  async function changePage(mode, n) {
    const key = `${mode}:${n}`, saved = changeCache.get(key);
    if (saved && Date.now() - saved.at < 300000) return saved.list;
    const data = await app.changelog(n, mode), list = Array.isArray(data) ? data : data?.data || [];
    changeCache.set(key, { at: Date.now(), list });
    return list;
  }
  function changeOf(e) {
    const action = e.action ?? e.cause?.action;
    const type = typeof action === 'string' ? action : action ? Object.keys(action)[0] : e.type || 'Change';
    const d = (action && typeof action === 'object' ? action[type] : e) || {};
    const what = { Placed: `placed at **#${d.new_position ?? '?'}**`, Raised: `moved up: #${d.old_position ?? '?'} → **#${d.new_position ?? '?'}**`, Lowered: `moved down: #${d.old_position ?? '?'} → **#${d.new_position ?? '?'}**`,
      Swapped: `swapped with ${md(d.other_level?.name || 'another level')}`, Pending: 'put on pending', Removed: 'removed from the list', MovedToLegacy: 'moved to the legacy list' }[type] || md(type);
    return { key: String(type).toLowerCase(), what, level: e.affected_level || {}, at: e.action_at || e.created_at || e.date };
  }
  async function changesView(mode, type, levelId, page) {
    page = Math.max(0, +page || 0);
    const found = [];
    let more = true;
    // filters are applied here, so older pages are read until this one is full (at most 10)
    for (let n = 1; more && n <= 10 && found.length <= (page + 1) * 8; n++) {
      const list = await changePage(mode, n);
      more = list.length >= 20;
      found.push(...list.map(changeOf).filter(c => (type === 'all' || c.key === type) && (levelId === '0' || String(c.level.level_id) === levelId)));
    }
    const shown = found.slice(page * 8, page * 8 + 8), id = (t, p) => `changes:${mode}:${t}:${levelId}:${p}`, other = mode === 'classic' ? 'platformer' : 'classic';
    const filters = [
      row({ type: 3, custom_id: `changetype:${mode}:${levelId}`, options: [['all', 'All changes'], ...Object.entries(CHANGES)].map(([value, label]) => ({ value, label, default: value === type })) }),
      row(button(id(type, page - 1), '◀ Newer', 2, page === 0), button('none', `Page ${page + 1}`, 2, true), button(id(type, page + 1), 'Older ▶', 2, found.length <= (page + 1) * 8),
        button(`changes:${other}:${type}:0:0`, `Show ${modeName(other)}`, 1), ...(levelId !== '0' ? [button(`changes:${mode}:${type}:0:0`, 'All levels')] : [])),
    ];
    const title = text(`## ${modeName(mode)} changelog\n-# ${type === 'all' ? 'All changes' : CHANGES[type]}${levelId !== '0' ? ' · one level' : ''}`);
    if (!shown.length) return box(BLUE, title, text('No matching changes in the newest 200.'), ...filters);
    return box(BLUE, title, ...(await banner(mode, shown[0].level.level_id ? shown[0].level : null)),
      ...divided(shown.map(c => text(`### ${md(c.level.name || 'Unknown level')}\n${c.what}\n-# ${stamp(c.at, 'd')} · ${ago(c.at)}`))), line, ...filters);
  }

  const statsButtons = (mode) => row(button(`statsimg:${mode}`, '🖼 As image', 1), button(`stats:${mode === 'classic' ? 'platformer' : 'classic'}`, `Show ${modeName(mode === 'classic' ? 'platformer' : 'classic')}`));
  async function statsView(mode) {
    const s = (await app.make({ kind: 'stats', mode })).stats;
    if (!s) return box(BLUE, text('The app window has to be running to work out stats.'));
    const n = (v) => Number(v).toLocaleString('en-GB');
    return box(GREEN, text(`## ${modeName(mode)} stats`), line,
      text(`### ${n(s.completions)} completions · ${n(s.runs)} runs\n**Points** ${n(s.points)}\n**Attempts** ${n(s.attempts)}${s.average != null ? `\n**Average tier** ${s.average}` : ''}`), line,
      text([s.hardest && `**Hardest** ${md(s.hardest)}`, s.most && `**Most attempts** ${md(s.most)}`, s.latest && `**Latest** ${md(s.latest)} · <t:${Math.floor(s.latestAt / 1000)}:d>`].filter(Boolean).join('\n') || 'No completions yet.'), statsButtons(mode));
  }
  // a level on the list that isn't in the completions, within the positions and tier asked for
  async function randomView(mode, from, to, tier) {
    const done = new Set(app.personal().filter(e => (e.percent == null || Number(e.percent) >= 100) && !(e.startPercent != null && Number(e.startPercent) < Number(e.percent ?? 100))).map(e => String(e.level_id)));
    const pool = (await app.levels(mode)).filter(l => l.status !== 'Removed' && l.position != null && !done.has(String(l.level_id)) && l.position >= (+from || 1) && (!+to || l.position <= +to) && (!+tier || (l.gddl_tier && l.gddl_tier <= +tier)));
    const again = button(`random:${mode}:${+from || 0}:${+to || 0}:${+tier || 0}`, '🎲 Another', 1);
    if (!pool.length) return box(BLUE, text('No unbeaten level matches that.'), row(again));
    const l = pool[Math.floor(Math.random() * pool.length)], id = l.level_id;
    return box(GREEN, entry(l, mode, `\n-# Random pick from ${pool.length} unbeaten levels`, '##'), ...(await banner(mode, l)), row(again, button(`newopen:${mode}:${id}`, 'Level details'), button(`lvl:${mode}:${id}`, '⚙ Options', 3)));
  }
  async function imageRequest(i) {
    const sub = i.data.options[0], get = (n) => sub.options?.find(o => o.name === n)?.value;
    const request = { kind: sub.name, mode: get('mode') || 'classic', year: get('year'), name: get('name'), target: get('id') };
    if (sub.name === 'level') {
      const value = String(get('level') || ''), picked = /^(classic|platformer):(\d+)$/.exec(value), hit = picked ? null : (await search(value))[0];
      request.mode = picked ? picked[1] : hit?.mode || 'classic';
      request.target = picked ? picked[2] : hit?.l.level_id;
    }
    return request;
  }

  async function search(query) {
    const lists = await bothLists();
    const pool = ['classic', 'platformer'].flatMap(mode => lists[mode].map(l => ({ name: l.name, position: l.position, l, mode })));
    return Pure.fuzzyLevels(pool, query, 5);
  }
  async function findView(query) {
    const found = await search(query);
    if (!found.length) return box(BLUE, text(`Nothing close to “${md(query)}”.`));
    return box(BLUE, text(`## Search: ${md(query)}`), ...(await banner(found[0].mode, found[0].l)), ...divided(found.map(x => entry(x.l, x.mode))), line, picker(found), ...(found.length > 1 ? [row(optionsButton(found))] : []));
  }
  async function submissionsView(page) {
    if (!app.signedIn()) return box(BLUE, text('Sign in to the app to see your submissions.'));
    const lists = await bothLists(), open = [], failed = [], counts = {};
    for (const mode of ['classic', 'platformer']) {
      let data;
      try { data = await app.submissions(mode); } catch { failed.push(modeName(mode)); continue; }
      for (const i of Array.isArray(data) ? data : data?.data || data?.submissions || data?.items || data?.results || []) {
        const status = String(i?.status || i?.state || 'pending');
        if (i && !['accepted', 'approved'].includes(status.toLowerCase())) { open.push({ i, mode, status }); counts[status] = (counts[status] || 0) + 1; }
      }
    }
    const warn = failed.length ? [text(`-# Couldn’t load ${failed.join(' and ')} submissions.`)] : [];
    if (!open.length) return box(GREEN, text('No submissions are waiting or denied.'), ...warn);
    open.sort((a, b) => (Date.parse(b.i.updated_at || b.i.created_at) || 0) - (Date.parse(a.i.updated_at || a.i.created_at) || 0));
    const { shown, nav } = paged('subs', open, page, 5);
    return box(BLUE, text(`## Submissions not accepted\n-# ${Object.entries(counts).map(([k, n]) => `${n} ${md(k)}`).join(' · ')}`), ...warn,
      ...(await banner(shown[0].mode, lists[shown[0].mode].find(x => String(x.level_id) === String(shown[0].i.level_id ?? shown[0].i.level?.level_id ?? shown[0].i.affected_level?.level_id)))),
      ...divided(await Promise.all(shown.map(async ({ i, mode, status }) => {
        const subId = i.id ?? i.submission_id ?? i.submissionId;
        const queue = subId != null && Pure.isWaitingSubmission(status) ? await app.queue(mode, subId) : null;
        const place = Pure.queuePosition(queue);
        const id = i.level_id ?? i.level?.level_id ?? i.affected_level?.level_id;
        const l = lists[mode].find(x => String(x.level_id) === String(id));
        const when = i.created_at || i.submitted_at || i.date, sent = when && `${stamp(when, 'd')} (${ago(when)})`, changed = ago(i.updated_at);
        const video = /^https:\/\/[^\s)]+$/.test(i.video_url) ? `[Video](${i.video_url})` : '';
        return card(l, [`### ${l ? `#${l.position} · ` : ''}${md(i.level?.name || i.level_name || i.affected_level?.name || l?.name || 'Unknown level')}`,
          place != null && `**Queue position #${place}**`,
          [md(status), mode === 'platformer' && 'Platformer', i.mobile && 'Mobile', video].filter(Boolean).join(' · '),
          [sent && `Sent ${sent}`, changed && `changed ${changed}`].filter(Boolean).join(' · '),
          typeof i.reviewer_notes === 'string' && i.reviewer_notes && `> ${md(i.reviewer_notes.slice(0, 250)).replace(/\n/g, '\n> ')}`].filter(Boolean).join('\n'));
      }))), line, nav, ...(() => { const x = shown.map(({ i, mode }) => ({ mode, l: lists[mode].find(v => String(v.level_id) === String(i.level_id ?? i.level?.level_id ?? i.affected_level?.level_id)) })).filter(v => v.l); return x.length > 1 ? [row(optionsButton(x))] : []; })());
  }

  // every message gets a Refresh button, which asks for the same view again
  const refreshable = (kind, args, fn) => async (...given) => {
    let out;
    try { out = await fn(...given); } catch { out = box(BLUE, text('That didn’t load. Press Refresh to try again.')); }
    out[0].components.push(row(button(`r:${kind}:${given.slice(0, args).join(':')}`.slice(0, 100), '🔄 Refresh')));
    return out;
  };
  listView = refreshable('list', 2, listView);
  followedView = refreshable('followed', 1, followedView);
  personalView = refreshable('personal', 2, personalView);
  submissionsView = refreshable('subs', 1, submissionsView);
  levelView = refreshable('open', 2, levelView);
  nongView = refreshable('nongs', 2, nongView);
  songView = refreshable('song', 2, songView);
  imageView = refreshable('image', 2, imageView);
  optionsView = refreshable('opts', 1, optionsView);
  actionsView = refreshable('actions', 2, actionsView);
  findView = refreshable('find', 1, findView);
  changesView = refreshable('changes', 4, changesView);
  const views = { list: (m, p) => listView(m, +p), followed: (p) => followedView(+p), personal: (v, p) => personalView(v, +p), subs: (p) => submissionsView(+p), open: (m, id) => levelView(m, id), nongs: (m, id) => nongView(m, id), song: (m, id) => songView(m, id), image: (m, id) => imageView(m, id), opts: (c) => optionsView(c), actions: (m, id) => actionsView(m, id), find: (...q) => findView(q.join(':')), changes: (...a) => changesView(...a) };

  const option = (name, description, more) => ({ type: 3, name, description, ...more });
  const modeOption = option('mode', 'Classic or platformer', { choices: [{ name: 'Classic', value: 'classic' }, { name: 'Platformer', value: 'platformer' }] });
  const nameOption = (d) => option('level', d, { required: true, autocomplete: true });
  const list = [
    { name: 'list', description: 'Browse the Demon List', options: [modeOption, { type: 4, name: 'page', description: 'Page number', min_value: 1 }] },
    { name: 'find', description: 'Search for a level; spelling can be rough', options: [nameOption('Level name')] },
    { name: 'follow', description: 'Follow a level', options: [nameOption('Level name')] },
    { name: 'unfollow', description: 'Stop following a level', options: [nameOption('Followed level')] },
    { name: 'nong', description: 'Find and play NONGs for a level', options: [nameOption('Level name')] },
    { name: 'personal', description: 'Your personal list: completions or runs', options: [option('show', 'Completions unless you pick runs', { choices: [{ name: 'Completions', value: 'completions' }, { name: 'Runs', value: 'runs' }] })] },
    { name: 'changelog', description: 'Recent changes to the list', options: [option('type', 'Only one kind of change', { choices: Object.entries(CHANGES).map(([value, name]) => ({ name, value })) }), modeOption, option('level', 'Only one level', { autocomplete: true })] },
    { name: 'stats', description: 'Stats from your personal list', options: [modeOption, { type: 5, name: 'image', description: 'Send the yearly recap card as a picture' }] },
    { name: 'random', description: 'A random level you haven’t beaten', options: [modeOption, { type: 4, name: 'from', description: 'Hardest position, e.g. 100', min_value: 1 }, { type: 4, name: 'to', description: 'Easiest position, e.g. 500', min_value: 1 }, { type: 4, name: 'max_tier', description: 'Highest GDDL tier', min_value: 1 }] },
    { name: 'image', description: 'The app’s export cards as pictures', options: [
      { type: 1, name: 'level', description: 'Level card', options: [nameOption('Level name')] },
      { type: 1, name: 'profile', description: 'Profile card, yours unless you give an ID', options: [option('id', 'Player’s profile ID'), modeOption] },
      { type: 1, name: 'recap', description: 'Personal list card: a year of completions', options: [{ type: 4, name: 'year', description: 'Year (newest if empty)' }, modeOption] },
      { type: 1, name: 'list', description: 'List card: favourites or one of your lists', options: [option('name', 'List (favourites if empty)', { autocomplete: true })] },
    ] },
    { name: 'settings', description: 'Change how the bot’s messages look' },
    { name: 'followed', description: 'Your followed levels' },
    { name: 'submissions', description: 'Your submissions that have not been accepted' },
  ].map(c => ({ ...c, integration_types: [0], contexts: [0, 1] }));

  async function setFollow(mode, id, follow) {
    const ok = await app.follow(id, mode, follow);
    return levelView(mode, id, ok ? (follow ? 'Now following.' : 'Unfollowed.') : 'That didn’t work. Check the app window is running.');
  }
  async function view(i) {
    if (i.type === 3) {
      const [kind, a, b, c] = i.data.custom_id.split(':');
      if (kind === 'r') { changeCache = new Map(); await app.refresh(...(['open', 'nongs', 'song', 'image', 'actions'].includes(a) ? [b, c] : [])); return views[a](...i.data.custom_id.split(':').slice(2)); }
      if (kind === 'open' && i.data.values) { const [mode, id] = i.data.values[0].split(':'); return levelView(mode, id); }
      if (kind === 'open') return levelView(a, b);
      if (kind === 'nongs') return nongView(a, b);
      if (kind === 'song') return songView(a, b);
      if (kind === 'image') return imageView(a, b);
      if (kind === 'opts') return optionsView(a);
      if (kind === 'optpick') { const [mode, id] = i.data.values[0].split(':'); return actionsView(mode, id); }
      if (kind === 'setimg') { app.setImage(i.data.values[0]); return settingsView('Saved.'); }
      if (kind === 'pltab') return personalView(a, 0);
      if (kind === 'personal') return personalView(a, +b);
      if (kind === 'changes') return changesView(a, b, c, i.data.custom_id.split(':')[4]);
      if (kind === 'changetype') return changesView(a, i.data.values[0], b, 0);
      if (kind === 'stats') return statsView(a);
      if (kind === 'random') return randomView(a, b, c, i.data.custom_id.split(':')[4]);
      if (kind === 'list') return listView(a, +b);
      if (kind === 'follow') return setFollow(a, b, c === '1');
      return kind === 'subs' ? submissionsView(+a) : followedView(+a);
    }
    const opt = (n) => i.data.options?.find(o => o.name === n)?.value;
    if (i.data.name === 'list') return listView(opt('mode') || 'classic', (opt('page') || 1) - 1);
    if (i.data.name === 'settings') return settingsView();
    if (i.data.name === 'stats') return statsView(opt('mode') || 'classic');
    if (i.data.name === 'random') return randomView(opt('mode') || 'classic', opt('from'), opt('to'), opt('max_tier'));
    if (i.data.name === 'changelog') {
      let mode = opt('mode') || 'classic', id = '0';
      const value = String(opt('level') || ''), picked = /^(classic|platformer):(\d+)$/.exec(value);
      if (picked) [, mode, id] = picked;
      else if (value) { const hit = (await search(value))[0]; if (!hit) return findView(value); mode = hit.mode; id = String(hit.l.level_id); }
      return changesView(mode, opt('type') || 'all', id, 0);
    }
    if (i.data.name === 'personal') return personalView(opt('show') || 'completions', 0);
    if (i.data.name === 'followed') return followedView(0);
    if (i.data.name === 'submissions') return submissionsView(0);
    // the level option is "mode:id" when picked from the suggestions, otherwise whatever was typed
    const value = String(opt('level') || ''), picked = /^(classic|platformer):(\d+)$/.exec(value);
        let mode, id;
    if (picked) [, mode, id] = picked;
    else {
      const found = await search(value);
      const exact = found.find(x => String(x.name).trim().toLowerCase() === value.trim().toLowerCase());
      const hit = exact || (i.data.name !== 'find' && found.length === 1 && found[0]);
      if (!hit) return findView(value); // not sure which one: let the person pick
      mode = hit.mode; id = hit.l.level_id;
    }
    if (i.data.name === 'nong') return nongView(mode, id);
    return i.data.name === 'find' ? levelView(mode, id) : setFollow(mode, id, i.data.name === 'follow');
  }

  const FAVS = [['favourited', 'Favourited'], ['looking', 'Planning to beat'], ['want', 'Want to beat'], ['progress', 'In progress'], ['hold', 'On hold'], ['dropped', 'Dropped']];
  // the level's Options panel: follow, favourite, lists. `show` opens one of the menus under the buttons.
  async function markView(mode, id, show, change = {}) {
    const level = await find1(mode, id);
    if (!level) return box(BLUE, text('That level isn’t on the list any more.'));
    const r = await app.make({ kind: 'mark', mode, target: id, ...change });
    if (!r.mark) return box(BLUE, text(r.error || 'The app window has to be running for this.'));
    const { fav, lists } = r.mark, followed = app.following().some(f => String(f.level_id) === String(id));
    const favName = FAVS.find(f => f[0] === fav)?.[1] || (fav !== 'none' ? 'Completed' : ''), inLists = lists.filter(l => l.has).map(l => md(l.name)).join(', ');
    const menu = [];
    if (show === 'fav') menu.push(row({ type: 3, custom_id: `favset:${mode}:${id}`, placeholder: 'Favourite as…', options: [...FAVS, ...(favName ? [['none', 'Remove from favourites']] : [])].map(([value, label]) => ({ value, label, default: value === fav })) }));
    if (show === 'list') {
      if (lists.length) menu.push(row({ type: 3, custom_id: `listset:${mode}:${id}`, placeholder: 'Add to (or remove from) a list…', options: lists.slice(0, 25).map(l => ({ value: l.id, label: l.name.slice(0, 100), description: l.has ? 'Added. Pick to remove.' : 'Pick to add.' })) }));
      menu.push(row(button(`newlist:${mode}:${id}`, '➕ New list', 3)));
    }
    return box(YELLOW, entry(level, mode, '', '##'), line,
      text(`**Following** ${followed ? 'Yes' : 'No'}\n**Favourite** ${favName || 'No'}\n**Lists** ${inLists || 'None'}`),
      row(button(`lfollow:${mode}:${id}:${followed ? 0 : 1}`, followed ? 'Unfollow' : 'Follow', followed ? 4 : 3), button(`favmenu:${mode}:${id}`, '⭐ Favourite'), button(`listmenu:${mode}:${id}`, '📂 Add to list'), button(`newopen:${mode}:${id}`, 'Level details')),
      ...menu);
  }
  async function marks(i, kind, a, b, c) {
    if (kind === 'lfollow') await app.follow(b, a, c === '1');
    const value = i.data.values?.[0];
    if (kind === 'favset') return markView(a, b, '', { fav: value });
    if (kind === 'listset') return markView(a, b, '', { list: value });
    return markView(a, b, kind === 'favmenu' ? 'fav' : kind === 'listmenu' ? 'list' : '');
  }

  // ---- messages, panels and sessions ----
  const API = 'https://discord.com/api/v10';
  const loading = (what = 'Loading…') => box(BLUE, text(`⏳ **${what}**`));
  const webhook = (i) => `${API}/webhooks/${i.application_id}/${i.token}`;
  const flags = () => 32768 | (app.isPrivate() ? 64 : 0);
  const respond = (i, body) => app.post(`${API}/interactions/${i.id}/${i.token}/callback`, body, 'Answered a Discord command');
  const edit = (i, body) => app.post(`${webhook(i)}/messages/@original`, body, 'Sent a Discord command reply', {}, 'PATCH');
  // A session ends 5 minutes after its last command. A message stays in the session it was made in.
  let current = null;
  const sessionOf = new Map();
  function sessionFor(i) {
    if (i.type !== 2 && sessionOf.has(i.message?.id)) return sessionOf.get(i.message.id);
    if (!current || (i.type === 2 && Date.now() - current.last > 5 * 60 * 1000)) current = { last: Date.now(), panels: new Map() };
    if (i.type === 2) current.last = Date.now();
    return current;
  }
  // With normal (not private) messages: one panel of each kind per session, the older one is deleted
  async function keep(session, type, message) {
    if (!message?.id) return;
    sessionOf.set(message.id, session);
    if (sessionOf.size > 500) sessionOf.delete(sessionOf.keys().next().value);
    for (const [t, m] of session.panels) if (m.id === message.id) session.panels.delete(t);
    const old = session.panels.get(type);
    session.panels.set(type, message);
    if (old && !app.isPrivate()) await app.remove(old);
  }
  const typeOf = (components) => { const j = JSON.stringify(components); return /"r:(\w+)/.exec(j)?.[1] || (/"lfollow:/.test(j) ? 'options' : /"random:/.test(j) ? 'random' : /"statsimg:/.test(j) ? 'stats' : /"setimg"/.test(j) ? 'settings' : 'message'); };
  async function paint(components) { // the side colour follows the picture the message shows
    const url = components[0].components.find(c => c.type === 12)?.items[0].media.url;
    const colour = url ? await app.colour(url).catch(() => null) : null;
    if (colour != null) components[0].accent_color = colour;
    return components;
  }
  const open = (i, components) => respond(i, { type: 4, data: { flags: flags(), allowed_mentions: { parse: [] }, components } });

  // says it is loading, sends the audio with an embed (Discord shows a player for it), then clears the loading panel
  async function play(i, session) {
    const original = i.data.custom_id.startsWith('orig:'); // ('again:<key>' is a NONG tried again)
    if (!(await open(i, loading('Loading the song…'))).ok) return;
    let file;
    try { if (!original) await app.refresh(); file = await (original ? app.original(Number(i.data.custom_id.slice(5))) : app.nongFile(i.data.values?.[0] ?? i.data.custom_id.slice(6))); }
    catch { file = { error: 'The song couldn’t be downloaded.' }; }
    const again = i.data.custom_id === 'play' ? `again:${i.data.values[0]}` : i.data.custom_id;
    const fail = async (message) => { const r = await edit(i, { components: box(BLUE, text(message), ...(again.length <= 100 ? [row(button(again, '🔄 Try again'))] : [])) }); await keep(session, 'audio', r.reply); };
    if (file.error) return fail(file.error);
    const limit = i.attachment_size_limit || 10 * 1024 * 1024;
    if (file.buf.length > limit) return fail(`**${md(file.name)}** is ${(file.buf.length / 1048576).toFixed(1)} MB, over Discord’s upload limit.${original ? `\nhttps://www.newgrounds.com/audio/listen/${Number(i.data.custom_id.slice(5))}` : ''}`);
    const form = new FormData();
    form.append('payload_json', JSON.stringify({ flags: app.isPrivate() ? 64 : 0, allowed_mentions: { parse: [] }, embeds: [{ title: `🎵 ${file.name}`.slice(0, 256), description: [file.artist && `by ${md(file.artist)}`, file.note].filter(Boolean).join('\n') || undefined, color: BLUE }] }));
    form.append('files[0]', new Blob([file.buf]), `${String(file.name).replace(/[^\w -]+/g, '').trim().slice(0, 60) || 'nong'}.${file.kind}`);
    const sent = await app.post(`${webhook(i)}?wait=true`, form, 'Sent a song to Discord');
    if (!sent.ok) return fail('Discord didn’t accept the file.');
    await app.post(`${webhook(i)}/messages/@original`, undefined, 'Cleared the loading message', {}, 'DELETE');
    await keep(session, 'audio', sent.reply);
  }
  // an export card from the app, sent as a picture with the card's own colour at the side
  async function sendImage(i, session, request) {
    const r = await app.make(request);
    const fail = async (message) => keep(session, 'card', (await edit(i, { components: box(BLUE, text(message)) })).reply);
    if (!r.png) return fail(r.error || 'The app window has to be running to make images.');
    const png = Buffer.from(r.png);
    if (png.length > (i.attachment_size_limit || 10 * 1024 * 1024)) return fail('The image is over Discord’s upload limit.');
    const form = new FormData();
    form.append('payload_json', JSON.stringify({ flags: 32768, attachments: [{ id: 0, filename: 'card.png' }], components: box(parseInt(String(r.colour).slice(1), 16) || BLUE, { type: 12, items: [{ media: { url: 'attachment://card.png' } }] }) }));
    form.append('files[0]', new Blob([png], { type: 'image/png' }), 'card.png');
    const sent = await edit(i, form);
    if (!sent.ok) return fail('Discord didn’t accept the image.');
    await keep(session, 'card', sent.reply);
  }
  async function video(i, session, mode, id) {
    if (!(await open(i, loading())).ok) return;
    const url = videoOf(await app.detail(mode, id)), level = await find1(mode, id);
    const vid = /(?:youtu\.be\/|[?&]v=|shorts\/|live\/)([\w-]{11})/.exec(url)?.[1];
    const components = url
      ? box(BLUE, text(`## ${md(level?.name || 'Level video')}`), ...(vid ? [{ type: 12, items: [{ media: { url: `https://img.youtube.com/vi/${vid}/hqdefault.jpg` } }] }] : []), row({ type: 2, style: 5, label: '▶ Watch the video', url }))
      : box(BLUE, text('No video is listed for this level.'));
    await keep(session, 'video', (await edit(i, { components: await paint(components) })).reply);
  }

  async function handle(i) {
    const mine = (i.user || i.member?.user)?.id === app.ownerId();
    if (i.type === 4) {
      const options = i.data.options?.[0]?.type === 1 ? i.data.options[0].options : i.data.options, focused = options?.find(o => o.focused);
      const typed = String(focused?.value || '');
      let choices = [];
      if (mine && focused?.name === 'name') choices = app.lists().filter(n => n.toLowerCase().includes(typed.toLowerCase())).map(n => ({ name: n.slice(0, 100), value: n.slice(0, 100) }));
      else if (mine) {
        let found = [];
        if (i.data.name === 'unfollow') { const lists = await bothLists(), own = app.following().map(f => locate(lists, f)).map(x => ({ ...x, name: x.l.name, position: x.l.position })); found = typed ? Pure.fuzzyLevels(own, typed, 25) : own; }
        else if (typed) found = await search(typed);
        choices = found.map(x => ({ name: `#${x.position ?? '—'} ${x.name}${x.mode === 'platformer' ? ' (Platformer)' : ''}`.slice(0, 100), value: `${x.mode}:${x.l.level_id}` }));
      }
      return respond(i, { type: 8, data: { choices: choices.slice(0, 25) } });
    }
    if (![2, 3, 5].includes(i.type)) return;
    if (!mine) return respond(i, { type: 4, data: { flags: 32768 | 64, components: box(BLUE, text('This bot only answers its owner.')) } });
    const session = sessionFor(i);
    const [kind, a, b, c] = String(i.data.custom_id || '').split(':');
    if (i.type === 3) {
      if (kind === 'play' || kind === 'orig' || kind === 'again') return play(i, session);
      if (kind === 'video') return video(i, session, a, b);
      if (kind === 'newlist') return respond(i, { type: 9, data: { custom_id: `mklist:${a}:${b}`, title: 'New list', components: [{ type: 18, label: 'List name', component: { type: 4, custom_id: 'name', style: 1, min_length: 1, max_length: 60 } }] } });
    }
    const imageWanted = kind === 'statsimg' || i.data.name === 'image' || (i.data.name === 'stats' && i.data.options?.some(o => o.name === 'image' && o.value));
    // These open a message of their own; other buttons and menus change the message they are on
    const fresh = i.type === 2 || ['opts', 'lvl', 'newopen', 'statsimg'].includes(kind);
    if (!(await respond(i, fresh ? { type: 4, data: { flags: flags(), components: loading() } } : { type: 6 })).ok) return;
    if (imageWanted) {
      const mode = kind === 'statsimg' ? a : i.data.options?.find(o => o.name === 'mode')?.value || 'classic';
      return sendImage(i, session, i.data.name === 'image' ? await imageRequest(i) : { kind: 'recap', mode });
    }
    let components;
    try {
      if (i.type === 5) components = await markView(a, b, '', { name: String(i.data.components?.[0]?.component?.value || '').trim() });
      else if (['lvl', 'lfollow', 'favmenu', 'favset', 'listmenu', 'listset'].includes(kind)) components = await marks(i, kind, a, b, c);
      else if (kind === 'newopen') components = await levelView(a, b);
      else if (kind === 'setpriv') { app.setPrivate(i.data.values[0] === 'private'); components = settingsView('Saved. New replies use this.'); }
      else components = await view(i);
    } catch { components = box(BLUE, text('The app couldn’t get that information.')); }
    let sent = await edit(i, { flags: 32768, allowed_mentions: { parse: [] }, components: await paint(components) });
    if (!sent.ok) sent = await edit(i, { flags: 32768, components: box(BLUE, text('Discord didn’t accept that message. Try the command again.')) });
    await keep(session, typeOf(components), sent.reply);
  }
  return { list, handle };
};
