// ---------------------------------------------------------------------------
// Video queue: levels whose videos play one after another in the corner player.
// The queue lives only while the app is open. A level is added from its buttons, its right-click menu or the multi-select
// bar; the window (fx.openQueue) plays, reorders and clears it. Next and Previous on the media keys move through it, and
// the next video starts when one ends. A level whose video cannot be found or played is skipped.
// ---------------------------------------------------------------------------
(function () {
  'use strict';
  const fx = window.fx;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const q = { items: [], index: -1, ui: null, advancedAt: 0 };
  const same = (a, b) => String(a.level_id) === String(b.level_id) && a.mode === b.mode;
  const queueDock = () => [...docks].find(d => d.queueRun) || null;
  fx.queueDock = queueDock;
  const changed = () => { if (q.ui) q.ui(); };

  async function vidOf(item) { // the YouTube video of a level: the one already known, else from its detail (one request)
    if (item.vid) return item.vid;
    let vid = currentVidOfLevel(item.level_id);
    if (!vid) {
      const dd = await fetchDetailCached(item.level_id, item.mode).catch(() => null);
      vid = dd ? vidOfDetail(dd) : null;
      if (vid) levelVidCache.set(String(item.level_id), vid);
    }
    item.vid = vid || null;
    return item.vid;
  }

  fx.queueAdd = function (levels) {
    let added = 0;
    levels.forEach((l) => {
      if (l.level_id == null) return;
      const item = { level_id: l.level_id, name: l.name || 'Level', mode: modeOfLevel(l) };
      if (q.items.some(x => same(x, item))) return;
      q.items.push(item); added++;
    });
    changed();
    const total = q.items.length;
    const text = added ? `Added ${added === 1 ? 'a level' : `${added} levels`} to the video queue (${total})` : 'Already in the video queue';
    fx.actionToast(text, 'Open', () => fx.openQueue());
    return added;
  };

  // plays item `i`; when it has no video it moves on in the same direction (stops at the ends)
  async function play(i, dir = 1) {
    if (i < 0 || i >= q.items.length) { showToast(dir > 0 ? 'That was the last video in the queue' : 'That is the first video in the queue'); changed(); return false; }
    const item = q.items[i];
    q.index = i; changed();
    const vid = await vidOf(item);
    if (q.index !== i) return false; // another one was chosen meanwhile
    if (!vid) { showToast(`No YouTube video found for “${item.name}”`); return play(i + dir, dir); }
    let d = queueDock();
    if (d && docks.has(d)) miniReload(d, { vid, title: item.name });
    else { d = miniPlay({ vid, title: item.name }); }
    d.queueRun = true;
    q.advancedAt = Date.now();
    if (typeof updateMiniBadge === 'function') updateMiniBadge();
    changed();
    return true;
  }
  fx.queuePlay = (i) => play(i, 1);
  fx.queueStep = (dir) => play((q.index < 0 ? (dir > 0 ? 0 : q.items.length - 1) : q.index + dir), dir);
  fx.queueEnded = (d) => { // the player says its video finished
    if (!d.queueRun || Date.now() - q.advancedAt < 3000) return; // (a stale message from the video before)
    q.advancedAt = Date.now();
    if (q.index + 1 < q.items.length) play(q.index + 1, 1); else { showToast('That was the last video in the queue'); changed(); }
  };

  fx.openQueue = function () {
    let draw = null;
    const m = fx.openModal({ title: 'Video queue', wide: true, onClose: () => { if (q.ui === draw) q.ui = null; } });
    const top = el('div', 'fx-row');
    const playAll = el('button', 'btn', 'Play from the start'), clear = el('button', 'btn btn-ghost', 'Clear the queue');
    playAll.type = clear.type = 'button';
    top.append(playAll, clear);
    const hint = el('div', 'fx-hint', 'Videos play one after another in the corner player. Next and Previous on your media keys move through the queue.');
    const list = el('div', 'pack-level-list queue-list');
    m.body.append(top, hint, list);
    draw = () => {
      list.replaceChildren();
      playAll.disabled = clear.disabled = !q.items.length;
      if (!q.items.length) { list.appendChild(el('div', 'dim', 'The queue is empty. Add levels with the queue button next to a level’s name, its right-click menu, or “Queue all videos” when several are selected.')); return; }
      const playing = queueDock() ? q.index : -1;
      q.items.forEach((it, i) => {
        const row = el('div', 'fx-manage-row' + (i === playing ? ' playing' : ''));
        const lvl = levelsOf(it.mode).find(l => String(l.level_id) === String(it.level_id));
        const info = el('div', 'fx-manage-info');
        info.append(el('strong', null, `${i + 1}. ${it.name}`), el('small', null, `${i === playing ? 'Playing now · ' : ''}${lvl && lvl.position != null ? `#${lvl.position} · ` : ''}${it.mode === 'platformer' ? 'Platformer' : 'Classic'}`));
        const btn = (label, tip, fn, dis) => { const b = el('button', 'btn btn-ghost small-btn', label); b.type = 'button'; b.dataset.tip = tip; b.disabled = !!dis; b.addEventListener('click', fn); return b; };
        row.append(info,
          btn('Play', 'Play this one now', () => play(i, 1)),
          btn('↑', 'Move up', () => { [q.items[i - 1], q.items[i]] = [q.items[i], q.items[i - 1]]; if (q.index === i) q.index = i - 1; else if (q.index === i - 1) q.index = i; draw(); }, i === 0),
          btn('↓', 'Move down', () => { [q.items[i + 1], q.items[i]] = [q.items[i], q.items[i + 1]]; if (q.index === i) q.index = i + 1; else if (q.index === i + 1) q.index = i; draw(); }, i === q.items.length - 1),
          btn('Remove', 'Take it out of the queue', () => { q.items.splice(i, 1); if (q.index === i) q.index = -1; else if (q.index > i) q.index--; draw(); }));
        list.appendChild(row);
      });
    };
    playAll.addEventListener('click', () => play(0, 1));
    clear.addEventListener('click', () => { q.items = []; q.index = -1; draw(); });
    q.ui = draw;
    draw();
  };
})();
