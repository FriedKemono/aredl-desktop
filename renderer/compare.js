// ---------------------------------------------------------------------------
// Compare with me: from another player's profile, how their completions line up with yours (same list as the profile).
// Uses what the profile already loaded (state.profileInfo) and your own completions; nothing is requested.
// ---------------------------------------------------------------------------
(function () {
  'use strict';
  const fx = window.fx;
  const esc = escapeHtml;
  const byPosition = (a, b) => (a.position ?? 1e9) - (b.position ?? 1e9) || String(a.name).localeCompare(String(b.name));
  const MAX_ROWS = 150;

  fx.openCompare = function () {
    const info = state.profileInfo;
    if (!info || info.isMe) return;
    if (!state.signedIn) { showToast('Sign in (Settings › Account) to compare'); return; }
    const mode = info.mode;
    const mine = levelsOf(mode).filter(l => modeStore[mode].completedIds.has(String(l.level_id))).sort(byPosition);
    const theirs = [...info.completed].sort(byPosition);
    const ids = (list) => new Set(list.map(l => String(l.level_id)));
    const mineIds = ids(mine), theirIds = ids(theirs);
    const sets = {
      they: theirs.filter(l => !mineIds.has(String(l.level_id))),
      you: mine.filter(l => !theirIds.has(String(l.level_id))),
      both: mine.filter(l => theirIds.has(String(l.level_id))),
    };
    const name = info.data.global_name || info.data.username || 'Player';
    const total = (list) => list.reduce((s, l) => s + (l.points || 0), 0);
    const mp = total(mine), tp = total(theirs);

    const m = fx.openModal({ title: `You and ${name}`, wide: true });
    const cell = (a, b, fmt) => [fmt(a), fmt(b), a > b ? 1 : b > a ? 2 : 0];
    const rows = [
      ['Completions', ...cell(mine.length, theirs.length, (v) => String(v))],
      ['Level points', ...(tp ? cell(mp, tp, (v) => formatPoints(v)) : [formatPoints(mp), '—', 0])],
      ['Hardest', mine[0] ? mine[0].name : '—', theirs[0] ? theirs[0].name : '—', 0],
      ['On both lists', String(sets.both.length), String(sets.both.length), 0],
    ];
    const grid = document.createElement('div');
    grid.className = 'cmp-grid';
    grid.innerHTML = `<span></span><strong class="v">You</strong><strong class="v">${esc(name)}</strong>${rows.map(([k, a, b, lead]) =>
      `<span class="k">${esc(k)}</span><span class="v${lead === 1 ? ' lead' : ''}">${esc(a)}</span><span class="v${lead === 2 ? ' lead' : ''}">${esc(b)}</span>`).join('')}`;
    m.body.appendChild(grid);

    const tabs = document.createElement('div');
    tabs.className = 'fx-row cmp-tabs';
    const list = document.createElement('div');
    list.className = 'pack-level-list';
    const note = document.createElement('div');
    note.className = 'fx-hint';
    const TABS = [['they', `${name} has, you don’t`], ['you', 'You have, they don’t'], ['both', 'Both']];
    let current = sets.they.length || !sets.you.length ? 'they' : 'you';
    const rowHtml = (l) => `<div class="completed-banner pack-level" data-jump="${esc(l.level_id)}">
      <span class="c-rank">${l.position != null ? `#${esc(l.position)}` : '—'}</span>
      <div class="c-main"><div class="c-name">${esc(l.name)}</div><div class="c-meta">${l.points != null ? `${formatPoints(l.points)} points` : ''}</div></div></div>`;
    const draw = () => {
      tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.tab === current));
      const items = sets[current];
      list.innerHTML = items.slice(0, MAX_ROWS).map(rowHtml).join('') || '<div class="dim">Nothing here.</div>';
      note.textContent = items.length > MAX_ROWS ? `Showing the first ${MAX_ROWS} of ${items.length}.` : (items.length ? 'Click a level to open it.' : '');
      list.scrollTop = 0;
    };
    TABS.forEach(([key, label]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'fx-listchip'; b.dataset.tab = key;
      b.append(document.createTextNode(label));
      const n = document.createElement('span'); n.className = 'fx-listchip-n'; n.textContent = String(sets[key].length); b.appendChild(n);
      b.addEventListener('click', () => { current = key; draw(); });
      tabs.appendChild(b);
    });
    m.body.append(tabs, list, note);
    m.body.addEventListener('click', (e) => { if (e.target.closest('[data-jump]')) m.close(); }); // the page navigates (its own handler); the window closes
    draw();
  };
})();
