// Level preview: holding the pointer on a level name (any a[data-jump] link) for about a second opens a small card with the level's
// YouTube picture behind it, its description, tags and packs. Settings › Level pages › Level previews switches it off.
// The details and packs come from the same cached loaders the level page uses (so they are in the request log), the picture goes through logPic.
(function levelPreview() {
  const DELAY = 1000;
  let timer = null, link = null, pop = null, token = 0;

  const hide = () => {
    clearTimeout(timer); timer = null; link = null; token++;
    if (pop) { const p = pop; pop = null; p.classList.remove('on'); setTimeout(() => p.remove(), 140); }
  };
  function place() {
    if (!pop || !link || !link.isConnected) return;
    const r = link.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight, m = 10;
    let left = Math.min(Math.max(m, r.left), window.innerWidth - w - m), top = r.bottom + 8;
    if (top + h > window.innerHeight - m) top = Math.max(m, r.top - h - 8);
    pop.style.left = `${left}px`; pop.style.top = `${top}px`;
  }
  const short = (t, n) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };

  async function show(a) {
    if (typeof levelPreviewOn === 'function' && !levelPreviewOn()) return;
    const level = anyLevel(a.dataset.jump);
    if (!level || !a.isConnected) return;
    const my = ++token;
    pop = document.createElement('div'); pop.className = 'lvl-preview'; pop.setAttribute('role', 'tooltip');
    const bg = document.createElement('div'); bg.className = 'lvl-preview-bg';
    const body = document.createElement('div'); body.className = 'lvl-preview-body';
    const facts = [level.position != null ? `Top ${level.position}` : null, level.points != null ? `${level.points} pts` : null, level.gddl_tier != null ? `tier ${fmtTier(level.gddl_tier)}` : null].filter(Boolean).join(' · ');
    const title = document.createElement('div'); title.className = 'lvl-preview-title'; title.textContent = level.name || '—';
    body.appendChild(title);
    if (facts) { const f = document.createElement('div'); f.className = 'lvl-preview-facts'; f.textContent = facts; body.appendChild(f); }
    if (level.description) { const d = document.createElement('div'); d.className = 'lvl-preview-desc'; d.textContent = short(level.description, 240); body.appendChild(d); }
    const tags = (level.tags || []);
    if (tags.length) { const t = document.createElement('div'); t.className = 'lvl-preview-chips'; tags.slice(0, 8).forEach(x => { const c = document.createElement('span'); c.className = 'tag'; c.textContent = x; t.appendChild(c); }); body.appendChild(t); }
    const packsRow = document.createElement('div'); packsRow.className = 'lvl-preview-chips'; packsRow.hidden = true; body.appendChild(packsRow);
    pop.append(bg, body); document.body.appendChild(pop); place();
    requestAnimationFrame(() => { if (pop && my === token) pop.classList.add('on'); });
    const mode = modeOfLevel(level);
    // the picture (the level's video comes from its details)
    fetchLevelDetailData(level).then((data) => {
      if (my !== token) return;
      const video = findYoutubeUrl(data), vid = video ? youtubeThumbId(video) : null;
      if (vid) levelVidCache.set(String(level.level_id), vid);
      const key = customBg.on ? vid : picKey(level.level_id, vid);
      if (!key || key === 'custom') return;
      const url = picUrl(key, picIsAredl(key) ? 'cards' : 'full'), img = new Image();
      img.onload = () => { logPic(url, true); if (my === token) { bg.style.backgroundImage = `url("${url}")`; bg.classList.add('on'); } };
      img.onerror = () => logPic(url, false);
      img.src = url;
    }).catch(() => { /* a preview without a picture */ });
    // the packs the level is in
    if (typeof packsOfLevel === 'function') packsOfLevel(level.level_id, mode).then((list) => {
      if (my !== token || !list.length) return;
      list.slice(0, 4).forEach(p => { const c = document.createElement('span'); c.className = 'tag'; if (p.tier && p.tier.color) c.style.background = p.tier.color; c.textContent = p.name; packsRow.appendChild(c); });
      if (list.length > 4) { const c = document.createElement('span'); c.className = 'tag'; c.textContent = `+${list.length - 4} more`; packsRow.appendChild(c); }
      packsRow.hidden = false; place();
    }).catch(() => { /* no packs shown */ });
  }

  document.addEventListener('mouseover', (e) => {
    const a = e.target.closest && e.target.closest('a[data-jump]');
    if (!a || a === link) return;
    hide();
    if (typeof levelPreviewOn === 'function' && !levelPreviewOn()) return;
    link = a; timer = setTimeout(() => { timer = null; show(a); }, DELAY);
  });
  document.addEventListener('mouseout', (e) => {
    const a = e.target.closest && e.target.closest('a[data-jump]');
    if (a && a === link && !a.contains(e.relatedTarget)) hide();
  });
  ['mousedown', 'keydown', 'wheel', 'blur'].forEach(ev => window.addEventListener(ev, hide, true));
  document.addEventListener('scroll', hide, true);
})();
