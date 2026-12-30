// ---------------------------------------------------------------------------
// Level panel transitions (window.PanelFx).
//
// A change to the level panel (another level opens, the details or the history arrive, a range of levels steps to the next level) is made inside
// PanelFx.run(root, mutate). The panel is measured, `mutate` changes it, the panel is measured again, and every item that carries `data-fx` is
// animated from how it was to how it is now. The page itself is already in its final layout from the first frame, so nothing is measured
// while it moves and every size is known before it starts.
//
// Roles (the value of `data-fx`; `data-fx-key` names the item, the same key in both states is the same item):
//   text   text or a short group of text. Different text: the old text fades out where it was, the new one fades in where it is.
//          The same text: it glides to its new place and, when its font size differs, scales to the new size.
//   move   a block that glides to its new place. New: fades in. Gone: fades out where it was.
//   box    like move, and a box with its own look (border, background): when its size changes, the look grows or shrinks smoothly.
//   row    like move; the vertical dividers between its `.stat-plain` boxes are matched with the dividers of the other state (see facts).
//   facts  like box; its dividers slide sideways to their new places. A divider that has no partner slides out of / into the closest one.
//          Dividers never change height or move up or down.
//   chips  a container whose children are tags. A tag in both states glides. The tags that are in only one state are matched in order:
//          the box of the old tag moves and resizes into the new one, its text fades. Tags left over fade out / in.
//
// What fades out is not a copy made by hand: before the change the whole panel is cloned (same classes, same place, same scroll), put over the
// panel, and only the nodes that are going away are shown. They keep every style they had.
// Off with Reduce animations, Lite mode and the system's reduced-motion setting.
// ---------------------------------------------------------------------------
(function () {
  'use strict';
  const EASE = 'cubic-bezier(.2,.8,.2,1)';
  const T = { move: 340, out: 150, in: 240, inDelay: 100, enter: 260, exit: 180 };
  let depth = 0; // a change made inside another change is part of it
  let stopRunning = null, lastRun = 0; // the animation still playing, and when the last change was made
  const crisp = (v) => Math.round(v * (window.devicePixelRatio || 1)) / (window.devicePixelRatio || 1); // whole screen pixels, so 1px lines stay 1px

  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const rectOf = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; };
  function quiet() {
    const b = document.body;
    return b.classList.contains('no-motion') || b.classList.contains('lite') || !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  // ---- measuring ----
  // Every item under `root` with a role: { key, role, el, rect, text, fs, inline, opacity, parent, group, xs }.
  function scan(root) {
    const list = [], map = new Map(), byEl = new Map(), seen = Object.create(null);
    const add = (el, role, rawKey, extra) => {
      const r = rectOf(el);
      if (!(r.w > 0 || r.h > 0)) return; // not on screen (hidden, or nothing in it)
      let key = rawKey;
      if (seen[key] === undefined) seen[key] = 0; else key = `${rawKey}~${++seen[key]}`;
      const cs = getComputedStyle(el);
      const e = Object.assign({ key, role, el, rect: r, text: norm(el.textContent), fs: parseFloat(cs.fontSize) || 0, inline: cs.display === 'inline', opacity: parseFloat(cs.opacity), parent: null, ghost: null }, extra);
      list.push(e); map.set(key, e); byEl.set(el, e);
    };
    root.querySelectorAll('[data-fx]').forEach((el, i) => {
      const role = el.getAttribute('data-fx');
      const key = el.getAttribute('data-fx-key') || `auto:${role}:${i}`;
      if (role === 'chips') {
        [...el.children].forEach((c) => add(c, 'chip', `chip:${key}:${norm(c.textContent).toLowerCase()}`, { group: key, from: el }));
      } else if (role === 'row') {
        const boxes = [...el.children].filter(c => c.classList.contains('stat-plain') && !c.hidden);
        add(el, role, key, { xs: boxes.slice(0, -1).map(c => c.getBoundingClientRect().right) }); // (the last box's edge is the grid's own)
      } else {
        add(el, role, key, null);
      }
    });
    // the closest item above each one (a chip: above its container); what moves is measured against it
    list.forEach((e) => {
      for (let p = (e.from || e.el).parentElement; p && p !== root; p = p.parentElement) {
        const pe = byEl.get(p);
        if (pe) { e.parent = pe.key; break; }
      }
    });
    return { list, map, byEl };
  }

  function snapshot(root, ghosts) {
    const s = scan(root);
    s.rootRect = rectOf(root);
    s.scrollTop = root.scrollTop;
    s.clone = null;
    if (ghosts && s.list.length) {
      const all = root.querySelectorAll('*');
      const clone = root.cloneNode(true);
      const cl = clone.querySelectorAll('*');
      if (cl.length === all.length) {
        const index = new Map();
        all.forEach((n, i) => index.set(n, i));
        s.list.forEach((e) => { const i = index.get(e.el); if (i !== undefined) e.ghost = cl[i]; });
        cl.forEach((n) => { // a picture of the old panel: nothing in it loads, plays or answers to an id
          n.removeAttribute('id');
          if (n.classList.contains('fx-bare')) n.classList.remove('fx-bare');
          if (n.classList.contains('fx-divs')) n.classList.remove('fx-divs');
          if (n.hasAttribute('src')) n.removeAttribute('src');
          if (n.hasAttribute('srcset')) n.removeAttribute('srcset');
        });
        clone.querySelectorAll('.fx-div').forEach(n => n.remove()); // (lines of a change that is still running)
        clone.querySelectorAll('tbody').forEach((tb) => { while (tb.rows.length > 20) tb.deleteRow(-1); }); // (rows far below the fold are never seen fading)
        s.clone = clone;
      }
    }
    return s;
  }

  // ---- animating ----
  function animate(root, before, after) {
    const anims = [];
    const cleanups = [];
    const play = (el, frames, opts) => { try { const a = el.animate(frames, opts); anims.push(a); return a; } catch { return null; } };
    const layout = !!root.offsetParent && root.offsetParent === root.parentElement;
    let oldLayer = null, underLayer = null;

    // Two layers sit beside the panel, exactly over it: the picture of the old panel (above) and the looks of boxes that change size (below).
    const layers = [];
    const syncScroll = () => layers.forEach(l => l.sync());
    const makeLayer = (z, hidden, scrolls) => {
      const w = document.createElement('div');
      w.setAttribute('aria-hidden', 'true');
      w.style.cssText = `position:absolute;left:${root.offsetLeft}px;top:${root.offsetTop}px;width:${root.clientWidth}px;height:${root.clientHeight}px;overflow:hidden;pointer-events:none;z-index:${z};${hidden ? 'visibility:hidden;' : ''}`;
      let content = w;
      if (!scrolls) { // (nothing sticks in this one, so its contents are simply moved up by the scroll)
        content = document.createElement('div');
        content.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:0;';
        w.appendChild(content);
      }
      const layer = { box: w, content, sync: () => { if (scrolls) w.scrollTop = root.scrollTop; else content.style.transform = `translateY(${-root.scrollTop}px)`; } };
      layers.push(layer);
      root.after(w);
      if (layers.length === 1) root.addEventListener('scroll', syncScroll, { passive: true });
      cleanups.push(() => { w.remove(); const i = layers.indexOf(layer); if (i >= 0) layers.splice(i, 1); if (!layers.length) root.removeEventListener('scroll', syncScroll); });
      return layer;
    };
    const layerOld = () => {
      if (oldLayer || !layout || !before.clone) return oldLayer;
      oldLayer = makeLayer(2, true, true);
      while (before.clone.firstChild) oldLayer.content.appendChild(before.clone.firstChild);
      oldLayer.box.scrollTop = before.scrollTop; // (as it was when the picture was taken)
      return oldLayer;
    };
    const layerUnder = () => {
      if (underLayer || !layout) return underLayer;
      underLayer = makeLayer(0, false, false);
      underLayer.sync();
      return underLayer;
    };

    // how far an item has to travel (measured against its parent when that is moving too, so nothing is counted twice)
    const travel = (a, b) => {
      const pa = a.parent ? after.map.get(a.parent) : null, pb = b.parent ? before.map.get(b.parent) : null;
      if (pa && pb && a.parent === b.parent) return { dx: (b.rect.l - pb.rect.l) - (a.rect.l - pa.rect.l), dy: (b.rect.t - pb.rect.t) - (a.rect.t - pa.rect.t) };
      return { dx: b.rect.l - a.rect.l, dy: b.rect.t - a.rect.t };
    };
    const fadeIn = (el, delay = 0, duration = T.enter) => play(el, [{ opacity: 0 }, { opacity: 1 }], { duration, delay, easing: 'ease-out', fill: 'backwards' });
    const ghostOf = (b) => { // the old item, shown where it was, fading away
      if (!b.ghost || !layerOld()) return null;
      b.ghost.style.visibility = 'visible';
      return play(b.ghost, [{ opacity: Math.max(0.05, b.opacity || 1) }, { opacity: 0 }], { duration: b.role === 'text' ? T.out : T.exit, easing: 'ease-in', fill: 'forwards' });
    };
    const glide = (a, dx, dy, scale) => {
      if (a.inline) return; // (a line of text cannot be moved, only faded)
      const from = `translate(${crisp(dx)}px, ${crisp(dy)}px)${scale && scale !== 1 ? ` scale(${scale})` : ''}`;
      if (scale && scale !== 1) { // (the origin is set on the element: it cannot be added to like a transform)
        const prev = a.el.style.transformOrigin;
        a.el.style.transformOrigin = '0 0';
        cleanups.push(() => { a.el.style.transformOrigin = prev; });
      }
      play(a.el, [{ transform: from }, { transform: 'translate(0px, 0px) scale(1)' }], { duration: T.move, easing: EASE, composite: 'add' });
    };
    const bare = (el) => { // the box's own look is hidden while a copy of it changes size underneath
      el._fxBare = (el._fxBare || 0) + 1;
      el.classList.add('fx-bare');
      cleanups.push(() => { if (--el._fxBare <= 0) el.classList.remove('fx-bare'); });
    };
    const toLayer = (rect, snap) => ({ l: rect.l - snap.rootRect.l, t: rect.t - snap.rootRect.t + snap.scrollTop, w: rect.w, h: rect.h });

    // a box whose size changes: its look is drawn again under the panel and grows or shrinks from the old size to the new one
    const reshape = (a, b) => {
      const under = layerUnder();
      if (!under) return;
      const cs = getComputedStyle(a.el);
      if (cs.backdropFilter && cs.backdropFilter !== 'none') return; // (a frosted box cannot be drawn twice without a visible jump when the copy goes)
      const s = document.createElement('div');
      ['backgroundColor', 'backgroundImage', 'boxShadow', 'borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius',
        'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderTopStyle', 'borderRightStyle', 'borderBottomStyle', 'borderLeftStyle',
        'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor'].forEach((p) => { s.style[p] = cs[p]; });
      const f = toLayer(b.rect, before), t = toLayer(a.rect, after);
      s.style.position = 'absolute'; s.style.boxSizing = 'border-box';
      under.content.appendChild(s);
      const px = (r) => ({ left: `${r.l}px`, top: `${r.t}px`, width: `${r.w}px`, height: `${r.h}px` });
      play(s, [px(f), px(t)], { duration: T.move, easing: EASE, fill: 'both' });
      bare(a.el);
    };

    // the vertical dividers of the level info: matched with the old ones, they only ever slide sideways
    const slideDividers = (grid, gridBefore) => {
      const rows = after.list.filter(r => r.role === 'row' && r.parent === grid.key);
      if (!rows.length) return;
      const lines = [];
      const line = (x, row, from, fade) => {
        const el = document.createElement('i');
        el.className = 'fx-div';
        el.style.left = `${x - grid.rect.l - grid.el.clientLeft}px`;
        el.style.top = `${row.rect.t - grid.rect.t - grid.el.clientTop}px`;
        el.style.height = `${row.rect.h}px`;
        grid.el.appendChild(el);
        lines.push(el);
        const at = x - grid.rect.l - grid.el.clientLeft;
        const frames = [{ left: `${crisp(at + from)}px`, opacity: fade ? 0 : 1 }, { left: `${crisp(at)}px`, opacity: 1 }];
        play(el, frames, { duration: T.move, easing: EASE, fill: 'backwards' });
      };
      rows.forEach((ra) => {
        const rb = gridBefore ? before.map.get(ra.key) : null;
        if (!rb || rb.parent !== gridBefore.key) { ra.xs.forEach(x => line(x, ra, 0, true)); return; } // a new row: its dividers fade in
        const oldXs = rb.xs.map(x => x - gridBefore.rect.l), newXs = ra.xs.map(x => x - grid.rect.l);
        const m = window.Pure.matchDividers(oldXs, newXs);
        m.pairs.forEach(([i, j]) => line(ra.xs[j], ra, oldXs[i] - newXs[j], false));
        m.enter.forEach(({ index, from }) => line(ra.xs[index], ra, from == null ? 0 : from - newXs[index], true));
        m.exit.forEach(({ index, to }) => { // an old divider with no partner: slides into the closest new one and fades there
          const x = oldXs[index];
          const el = document.createElement('i');
          el.className = 'fx-div';
          el.style.left = `${x - grid.el.clientLeft}px`;
          el.style.top = `${ra.rect.t - grid.rect.t - grid.el.clientTop}px`;
          el.style.height = `${ra.rect.h}px`;
          grid.el.appendChild(el);
          lines.push(el);
          play(el, [{ left: `${crisp(x - grid.el.clientLeft)}px`, opacity: 1 }, { left: `${crisp((to == null ? x : to) - grid.el.clientLeft)}px`, opacity: 0 }], { duration: T.move, easing: EASE, fill: 'forwards' });
        });
      });
      grid.el._fxDivs = (grid.el._fxDivs || 0) + 1;
      grid.el.classList.add('fx-divs');
      cleanups.push(() => { lines.forEach(l => l.remove()); if (--grid.el._fxDivs <= 0) grid.el.classList.remove('fx-divs'); });
    };

    // ---- items that are there after the change ----
    after.list.forEach((a) => {
      if (a.role === 'chip') return;
      if (a.parent && !before.map.has(a.parent)) return; // its parent appears as a whole
      const b = before.map.get(a.key);
      if (!b || b.role !== a.role) { fadeIn(a.el); return; }
      if (a.role === 'text' && a.text !== b.text) { // different text: one fades out where it was, the other in where it is
        ghostOf(b);
        fadeIn(a.el, T.inDelay, T.in);
        return;
      }
      const { dx, dy } = travel(a, b);
      const scale = a.role === 'text' && a.fs && b.fs && Math.abs(a.fs - b.fs) > 0.3 ? b.fs / a.fs : 1;
      if ((Math.abs(dx) >= 1.5 || Math.abs(dy) >= 1.5 || scale !== 1) && Math.abs(dx) < 1500 && Math.abs(dy) < 1500) glide(a, dx, dy, scale);
      else if (b.opacity < 0.97 && a.opacity >= 0.97) play(a.el, [{ opacity: b.opacity }, { opacity: 1 }], { duration: T.in, easing: 'ease-out' }); // (it was still fading in)
      if ((a.role === 'box' || a.role === 'facts') && (Math.abs(a.rect.w - b.rect.w) >= 1.5 || Math.abs(a.rect.h - b.rect.h) >= 1.5)) reshape(a, b);
      if (a.role === 'facts') slideDividers(a, b);
    });
    // a grid that is new has no old one to slide from: the whole grid fades in with its own dividers
    // ---- items that were there before the change and are gone ----
    before.list.forEach((b) => {
      if (b.role === 'chip' || after.map.has(b.key)) return;
      if (b.parent && !after.map.has(b.parent)) return; // it goes with its parent
      ghostOf(b);
    });

    // ---- tags ----
    const groups = new Map();
    const bucket = (name) => { if (!groups.has(name)) groups.set(name, { old: [], now: [] }); return groups.get(name); };
    before.list.forEach(e => { if (e.role === 'chip') bucket(e.group).old.push(e); });
    after.list.forEach(e => { if (e.role === 'chip') bucket(e.group).now.push(e); });
    groups.forEach((g) => {
      const plan = window.Pure.pairChips(g.old.map(e => e.key), g.now.map(e => e.key));
      plan.shared.forEach(([i, j]) => {
        const a = g.now[j], b = g.old[i], { dx, dy } = travel(a, b);
        if ((Math.abs(dx) >= 1.5 || Math.abs(dy) >= 1.5) && Math.abs(dx) < 1500 && Math.abs(dy) < 1500) glide(a, dx, dy, 1);
      });
      plan.enter.forEach(j => fadeIn(g.now[j].el));
      const shown = [...plan.exit.map(i => g.old[i]), ...plan.morph.map(([i]) => g.old[i])];
      if (shown.length && layerOld()) {
        // every tag that is shown from the old panel stands where it stood, so none of them shifts when another one leaves the row
        shown.forEach((b) => {
          if (!b.ghost) return;
          const p = toLayer(b.rect, before), st = b.ghost.style;
          st.position = 'absolute'; st.left = `${p.l}px`; st.top = `${p.t}px`; st.width = `${p.w}px`; st.height = `${p.h}px`; st.margin = '0'; st.boxSizing = 'border-box'; st.whiteSpace = 'nowrap';
        });
        plan.exit.forEach(i => ghostOf(g.old[i]));
        plan.morph.forEach(([i, j]) => {
          const b = g.old[i], a = g.now[j];
          if (!b.ghost) { fadeIn(a.el); return; }
          const f = toLayer(b.rect, before), t = toLayer(a.rect, after);
          b.ghost.style.visibility = 'visible';
          const px = (r) => ({ left: `${r.l}px`, top: `${r.t}px`, width: `${r.w}px`, height: `${r.h}px` });
          const d = T.move + 40;
          play(b.ghost, [px(f), px(t)], { duration: T.move, easing: EASE, fill: 'forwards' }); // the old tag's box becomes the new tag's box ...
          play(b.ghost, [{ color: getComputedStyle(b.ghost).color }, { color: 'transparent' }], { duration: Math.round(d * 0.4), easing: 'ease-in', fill: 'forwards' }); // ... its text goes first
          play(b.ghost, [{ opacity: 1 }, { opacity: 1, offset: 0.65 }, { opacity: 0 }], { duration: d, easing: 'linear', fill: 'forwards' }); // ... and the new tag takes over
          play(a.el, [{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 1 }], { duration: d, easing: 'linear', fill: 'backwards' });
        });
      } else {
        plan.morph.forEach(([, j]) => fadeIn(g.now[j].el));
      }
    });

    // ---- done ----
    if (!anims.length && !cleanups.length) return;
    let finished = false;
    const finish = () => { if (finished) return; finished = true; cleanups.forEach((fn) => { try { fn(); } catch { /* it is only a picture */ } }); };
    stopRunning = () => { anims.forEach(a => { try { a.cancel(); } catch { /* already over */ } }); finish(); };
    Promise.all(anims.map(a => a.finished.catch(() => {}))).then(finish);
    setTimeout(finish, 1500);
  }

  // Runs `mutate` (which changes the panel) and animates the change. A change made inside another one is part of it.
  // opts.afterMutate runs once the panel is changed and before it is measured (the layout touches that depend on the new content).
  // opts.ghosts: false for small changes that need no old picture (nothing fades out), which makes them much cheaper.
  function run(root, mutate, opts = {}) {
    if (depth > 0 || !root || !root.isConnected || !root.animate || !root.offsetWidth || quiet()) {
      depth++;
      try { mutate(); } finally { depth--; }
      return;
    }
    let before = null;
    const rapid = performance.now() - lastRun < 160;
    lastRun = performance.now();
    try { before = snapshot(root, opts.ghosts !== false && !rapid); } catch (err) { console.warn('[panel-fx]', err); before = null; }
    // (measured first, mid-movement, so the new animation starts from what is on screen)
    if (stopRunning) { stopRunning(); stopRunning = null; }
    depth++;
    try { mutate(); } finally { depth--; }
    if (!before) return;
    try {
      if (opts.afterMutate) opts.afterMutate();
      if (root.scrollTop !== before.scrollTop) root.scrollTop = before.scrollTop; // the scroll stays where it was (the browser keeps it as far as the new content is long enough)
      animate(root, before, snapshot(root, false));
    } catch (err) { console.warn('[panel-fx]', err); }
  }

  window.PanelFx = { run, busy: () => depth > 0 };
})();
