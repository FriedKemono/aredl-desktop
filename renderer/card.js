// ---------------------------------------------------------------------------
// Cards: shareable pictures that can be copied or saved as a PNG. One drawing and window system, four kinds:
//   level (Export level card), profile (a player), list (favourites or a custom list), recap (a year of the Personal list).
// A window (openCardWindow) has a live preview and options for what the card shows; the options of each kind are a synced
// setting (levelCard, profileCard, listCard, recapCard) cleaned by Pure.cleanCardOptions. Drawing is one canvas, so the
// preview and the exported file are the same picture. Loaded after features.js (fx.openModal) and the globals of app.js.
// ---------------------------------------------------------------------------
(function () {
  'use strict';
  const fx = window.fx;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

  const SIZES = { wide: [1600, 900], square: [1080, 1080], portrait: [1080, 1350] };
  const FORMAT_LABELS = { wide: 'Wide (16:9)', square: 'Square (1:1)', portrait: 'Portrait (4:5)' };
  const COMPLETION_LABELS = { off: 'Not shown', done: 'Only on completed levels', both: 'Completed or not completed' };
  const GREEN = '#4ade80'; // the “completed” colour, the same green as an included tag filter

  // ---- colour helpers (the app's colours are #rrggbb) ----
  const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const rgba = (hex, a) => { const [r, g, b] = rgb(hex); return `rgba(${r},${g},${b},${a})`; };
  const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };

  let fontsReady = null;
  function loadFonts() {
    if (!fontsReady) fontsReady = Promise.all(['500', '600', '700', '800'].map(w => document.fonts.load(`${w} 40px Poppins`).catch(() => null))).catch(() => null);
    return fontsReady;
  }
  // A card is always dark (its text sits on a darkened picture), whatever theme the app is in; only the accent follows the app.
  function palette(accent) {
    const cs = getComputedStyle(document.documentElement);
    const accentNow = cs.getPropertyValue('--accent').trim();
    let a = isHex(accent) ? accent : (isHex(accentNow) ? accentNow : '#ff6f00');
    const [r, g2, b] = rgb(a), lum = (0.2126 * r + 0.7152 * g2 + 0.0722 * b) / 255;
    if (lum < 0.25) a = mix(a, '#ffffff', 0.45 - lum); // a very dark colour (some difficulty colours) is lightened so it can be seen on the card
    return { bg: '#0a0a0c', text: '#f2f2f4', dim: '#b3b3b8', faint: '#898993', accent: a, on: onAccentFor(a), font: "Poppins, 'Segoe UI', system-ui, -apple-system, sans-serif" };
  }

  // ---- drawing basics ----
  function roundRectPath(g, x, y, w, h, r) {
    g.beginPath();
    if (g.roundRect) { g.roundRect(x, y, w, h, r); return; }
    r = Math.min(r, w / 2, h / 2);
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  function spaced(g, px) { try { g.letterSpacing = `${px}px`; } catch { /* older engines draw it without the spacing */ } }
  function tick(g, x, y, size, width, colour) { // a check mark with its left end at x and its middle line at y
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + size * 0.38, y + size * 0.4); g.lineTo(x + size, y - size * 0.45);
    g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = colour; g.stroke();
  }

  // The canvas, its size and the drawing helpers every kind shares. Everything is sized from one unit `u`.
  function scene(canvas, o, pal) {
    const [W, H] = SIZES[o.format] || SIZES.wide;
    canvas.width = W; canvas.height = H;
    const g = canvas.getContext('2d');
    const u = o.format === 'wide' ? 1 : 0.92;
    const pad = Math.round(80 * u);
    const font = (weight, px) => `${weight} ${Math.round(px * u)}px ${pal.font}`;
    const textW = (t, weight, px, ls = 0) => { g.font = font(weight, px); spaced(g, ls * u); const w = g.measureText(t).width; spaced(g, 0); return w; };
    g.textBaseline = 'alphabetic';
    const c = { g, W, H, u, pad, maxW: W - pad * 2, pal, o, font, textW, glass: 'rgba(255,255,255,0.10)', glassLine: 'rgba(255,255,255,0.20)' };
    c.room = H - pad - (pad + 86 * u + 28 * u); // the height below the top row
    // a rounded label: glass, outlined or filled; `dot` or `check` puts an icon first. Returns its width.
    c.pillWidth = (text, { weight = 600, px = 24, padX = 24, dot, check, ls = 0 } = {}) => textW(text, weight, px, ls) + padX * u * 2 + (dot ? 26 * u : check ? 34 * u : 0);
    c.pill = (x, y, h, text, opt) => {
      const { weight = 600, px = 24, padX = 24, fill, stroke, color, dot, check, ls = 0 } = opt;
      const hh = h * u, w = c.pillWidth(text, opt);
      roundRectPath(g, x, y, w, hh, hh / 2);
      if (fill) { g.fillStyle = fill; g.fill(); }
      if (stroke) { g.lineWidth = 2 * u; g.strokeStyle = stroke; g.stroke(); }
      let cx = x + padX * u;
      if (dot) { g.beginPath(); g.arc(cx + 8 * u, y + hh / 2, 8 * u, 0, Math.PI * 2); g.fillStyle = dot; g.fill(); cx += 26 * u; }
      if (check) { tick(g, cx + 2 * u, y + hh / 2 + 1 * u, 20 * u, 4 * u, color); cx += 34 * u; }
      g.font = font(weight, px); g.fillStyle = color; spaced(g, ls * u);
      g.fillText(text, cx, y + hh / 2 + px * u * 0.35);
      spaced(g, 0);
      return w;
    };
    return c;
  }

  // the picture, cropped to fill the whole card (YouTube's 4:3 thumbnail has black bars above and below that are cut off).
  // `m` makes the picture that much bigger on every side, so a blur does not fade out at the card's edges.
  function drawCover(g, pic, W, H, m = 0) {
    let sx = 0, sy = 0, sw = pic.w, sh = pic.h;
    const yt = !String(pic.key).startsWith('a:') && pic.key !== 'custom';
    if (yt && Math.abs(sw / sh - 4 / 3) < 0.05) { sy = sh * 0.125; sh = sh * 0.75; }
    const dw = W + m * 2, dh = H + m * 2;
    const sr = sw / sh, dr = dw / dh;
    if (sr > dr) { const nw = sh * dr; sx += (sw - nw) / 2; sw = nw; }
    else { const nh = sw / dr; sy += (sh - nh) * 0.35; sh = nh; }
    g.drawImage(pic.img, sx, sy, sw, sh, -m, -m, dw, dh);
  }
  // the blur setting is in px on a 1600 px wide card; other sizes scale with the card
  const blurPx = (o, W) => Math.max(0, Number(o.blur) || 0) * (W / 1600);
  // how strongly the picture is darkened: 50 is the usual look, 0 leaves the picture bright, 100 nearly black
  const shadeFactor = (o) => { const v = Number.isFinite(o.shade) ? o.shade : 50; return v <= 50 ? 0.3 + 0.7 * v / 50 : 1 + (v - 50) / 50 * 0.5; };
  function background(c, pic) {
    const { g, W, H, pal, o, u } = c;
    const k = shadeFactor(o), al = (a) => Math.min(1, a * k);
    g.fillStyle = pal.bg; g.fillRect(0, 0, W, H);
    if (pic) {
      const px = blurPx(o, W);
      if (px > 0 && 'filter' in g) { g.filter = `blur(${px}px)`; drawCover(g, pic, W, H, Math.ceil(px * 2)); g.filter = 'none'; }
      else drawCover(g, pic, W, H);
      const v = g.createLinearGradient(0, 0, 0, H);
      v.addColorStop(0, rgba(pal.bg, al(0.6))); v.addColorStop(0.26, rgba(pal.bg, al(0.08))); v.addColorStop(0.58, rgba(pal.bg, al(0.8))); v.addColorStop(1, rgba(pal.bg, Math.max(al(0.97), 0.55)));
      g.fillStyle = v; g.fillRect(0, 0, W, H);
      if (o.format === 'wide') {
        const l = g.createLinearGradient(0, 0, W * 0.8, 0);
        l.addColorStop(0, rgba(pal.bg, al(0.65))); l.addColorStop(1, rgba(pal.bg, 0));
        g.fillStyle = l; g.fillRect(0, 0, W, H);
      }
      if (o.glow) { // a soft glow of the theme colour from the top right
        const r = g.createRadialGradient(W * 0.9, H * 0.04, 0, W * 0.9, H * 0.04, W * 0.6);
        r.addColorStop(0, rgba(pal.accent, 0.22)); r.addColorStop(1, rgba(pal.accent, 0));
        g.fillStyle = r; g.fillRect(0, 0, W, H);
      }
    } else {
      const d = g.createLinearGradient(0, 0, W, H);
      d.addColorStop(0, mix(pal.bg, pal.accent, 0.16)); d.addColorStop(1, pal.bg);
      g.fillStyle = d; g.fillRect(0, 0, W, H);
      if (o.glow) {
        const r = g.createRadialGradient(W * 0.88, H * 0.06, 0, W * 0.88, H * 0.06, W * 0.7);
        r.addColorStop(0, rgba(pal.accent, 0.26)); r.addColorStop(1, rgba(pal.accent, 0));
        g.fillStyle = r; g.fillRect(0, 0, W, H);
      }
    }
    if (o.frame) { // a thin frame in the theme colour around the card
      const w = 8 * u;
      roundRectPath(g, w / 2, w / 2, W - w, H - w, 26 * u); g.lineWidth = w; g.strokeStyle = rgba(pal.accent, 0.85); g.stroke();
    }
  }

  // The top row: labels from the left (`accent: true` = the big filled one, a position such as “#12” or a year) and one label at the right
  // (`done` = green with a tick). Every label has the same height and sits on the same line.
  function topRow(c, left, right) {
    const { g, pad, u, pal } = c;
    const h = 76 * u, gap = 14 * u;
    // the filled label: a “#” drawn smaller and softer than the number after it
    const rank = (x, text) => {
      const hash = text.startsWith('#'), num = hash ? text.slice(1) : text;
      const hashW = hash ? c.textW('#', 800, 34) + 4 * u : 0, numW = c.textW(num, 800, 54), padX = 32 * u;
      const w = hashW + numW + padX * 2;
      roundRectPath(g, x, pad, w, h, h / 2); g.fillStyle = pal.accent; g.fill();
      const base = pad + h / 2 + 54 * u * 0.35;
      if (hash) { g.font = c.font(800, 34); g.fillStyle = rgba(pal.on, 0.6); g.fillText('#', x + padX, base - 2 * u); }
      g.font = c.font(800, 54); g.fillStyle = pal.on; g.fillText(num, x + padX + hashW, base);
      return w;
    };
    // the other labels: glass, small spaced capitals
    const label = (x, y, text, opt) => c.pill(x, y, 76, String(text).toUpperCase(), Object.assign({ weight: 700, px: 22, padX: 30, ls: 3 }, opt));
    let x = pad;
    left.forEach((it) => {
      if (it.accent) x += rank(x, it.text) + gap;
      else x += label(x, pad, it.text, { fill: c.glass, stroke: c.glassLine, color: pal.text, dot: pal.accent }) + gap;
    });
    if (right) {
      const opt = right.done
        ? { fill: rgba(GREEN, 0.18), stroke: GREEN, color: GREEN, check: true }
        : { fill: c.glass, stroke: c.glassLine, color: pal.dim };
      const text = String(right.text).toUpperCase();
      const full = Object.assign({ weight: 700, px: 22, padX: 30, ls: 3 }, opt);
      c.pill(c.W - pad - c.pillWidth(text, full), pad, 76, text, full);
    }
  }

  // The bottom block is a list of blocks { h, gap, draw(y) } laid out from the top down, then drawn so that its end sits on the
  // bottom margin. `build(squeeze)` makes the list; if it is too tall for the card it is built again with a higher squeeze
  // (0 = everything, 1 = tags in one row and no summary, 2 = no tags, 3 = no tags and no names under the title).
  function layout(c, build) {
    const heightOf = (bl) => bl.reduce((t, b, i) => t + b.h + (i < bl.length - 1 ? b.gap : 0), 0);
    let blocks = build(0);
    for (let squeeze = 1; heightOf(blocks) > c.room && squeeze <= 3; squeeze++) blocks = build(squeeze);
    let y = c.H - c.pad - heightOf(blocks);
    blocks.forEach((b) => { b.draw(y); y += b.h + b.gap; });
  }
  const blocker = (c) => { const blocks = []; return { blocks, add: (h, gap, draw) => blocks.push({ h: h * c.u, gap: gap * c.u, draw }) }; };

  // ---- blocks ----
  function labelBlock(c, add, text, dotColour) { // small spaced capitals with a dot (cut to one line)
    const { g, u, pad, pal, font } = c;
    const shown = Pure.wrapLines(String(text).toUpperCase(), c.maxW - 44 * u, (t) => c.textW(t, 700, 25, 4), 1)[0] || '';
    add(34, 16, (y) => {
      g.beginPath(); g.arc(pad + 10 * u, y + 17 * u, 10 * u, 0, Math.PI * 2); g.fillStyle = dotColour || pal.accent; g.fill();
      g.lineWidth = 2.5 * u; g.strokeStyle = 'rgba(255,255,255,0.7)'; g.stroke();
      g.font = font(700, 25); g.fillStyle = pal.dim; spaced(g, 4 * u);
      g.fillText(shown, pad + 32 * u, y + 26 * u); spaced(g, 0);
    });
  }
  // the title: the largest size at which it fits in two lines without being cut
  function nameBlock(c, add, text) {
    const { g, u, pad, pal, font, maxW } = c;
    let size = c.o.format === 'wide' ? 108 : 100, lines = [];
    const measure = (t) => { g.font = font(800, size); return g.measureText(t).width; };
    for (; size >= 56; size -= 4) {
      lines = Pure.wrapLines(text, maxW, measure, 2);
      if (!lines.length || !lines[lines.length - 1].endsWith('…')) break;
    }
    if (size < 56) { size = 56; lines = Pure.wrapLines(text, maxW, measure, 2); }
    const lineH = size * 1.08;
    add(lineH * lines.length, 16, (y) => {
      g.font = font(800, size); g.fillStyle = pal.text;
      g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 18 * u; g.shadowOffsetY = 3 * u;
      lines.forEach((l, i) => g.fillText(l, pad, y + (lineH * i + size * 0.84) * u));
      g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0;
    });
  }
  function lineBlock(c, add, text, gap = 24) {
    const { g, pad, pal, font, u } = c;
    const line = Pure.wrapLines(text, c.maxW, (t) => c.textW(t, 500, 28), 1)[0];
    if (!line) return;
    add(36, gap, (y) => { g.font = font(500, 28); g.fillStyle = pal.dim; g.fillText(line, pad, y + 28 * u); });
  }
  // a music note (two beamed notes) in a box of `sz` px whose top left is (x, y)
  function noteIcon(g, x, y, sz, colour) {
    g.save(); g.fillStyle = colour; g.strokeStyle = colour; g.lineWidth = sz * 0.1; g.lineCap = 'butt';
    const head = (cx, cy) => { g.beginPath(); g.ellipse(x + cx * sz, y + cy * sz, sz * 0.17, sz * 0.13, -0.45, 0, Math.PI * 2); g.fill(); };
    head(0.2, 0.84); head(0.8, 0.72);
    g.beginPath(); g.moveTo(x + 0.34 * sz, y + 0.8 * sz); g.lineTo(x + 0.34 * sz, y + 0.1 * sz); g.moveTo(x + 0.94 * sz, y + 0.68 * sz); g.lineTo(x + 0.94 * sz, y - 0.02 * sz); g.stroke();
    g.beginPath(); g.moveTo(x + 0.3 * sz, y + 0.06 * sz); g.lineTo(x + 0.98 * sz, y - 0.06 * sz); g.lineTo(x + 0.98 * sz, y + 0.16 * sz); g.lineTo(x + 0.3 * sz, y + 0.28 * sz); g.closePath(); g.fill();
    g.restore();
  }
  function songBlock(c, add, text) { // no box: a music note in the theme colour, then the song's name
    const { g, u, pad, pal, font } = c;
    const iconW = 34 * u, gap = 16 * u;
    const line = Pure.wrapLines(String(text), c.maxW - iconW - gap, (t) => c.textW(t, 600, 28), 1)[0];
    if (!line) return;
    add(38, 22, (y) => {
      noteIcon(g, pad, y + 5 * u, 30 * u, pal.accent);
      g.font = font(600, 28); g.fillStyle = pal.text; g.fillText(line, pad + iconW + gap, y + 29 * u);
    });
  }
  function pillsBlock(c, add, items, maxRows) { // glass pills in up to maxRows rows, “+N” for what does not fit
    const { g, u, pad, pal, font } = c;
    const rows = []; let row = [], rw = 0, shown = 0;
    const gap = 12 * u, th = 46 * u;
    for (const t of items) {
      const w = c.textW(t, 600, 21) + 36 * u;
      if (rw + w > c.maxW && row.length) { rows.push(row); row = []; rw = 0; if (rows.length === maxRows) break; }
      row.push({ t, w }); rw += w + gap; shown++;
    }
    if (row.length && rows.length < maxRows) rows.push(row);
    if (!rows.length) return;
    if (shown < items.length) { const more = `+${items.length - shown}`; rows[rows.length - 1].push({ t: more, w: c.textW(more, 600, 21) + 36 * u }); }
    add((th / u) * rows.length + 12 * (rows.length - 1), 26, (y) => {
      rows.forEach((r, ri) => {
        let x = pad; const yy = y + ri * (th + gap);
        r.forEach(({ t, w }) => {
          roundRectPath(g, x, yy, w, th, th / 2); g.fillStyle = c.glass; g.fill(); g.lineWidth = 2 * u; g.strokeStyle = c.glassLine; g.stroke();
          g.font = font(600, 21); g.fillStyle = pal.text; g.fillText(t, x + 18 * u, yy + th / 2 + 7.5 * u);
          x += w + gap;
        });
      });
    });
  }
  function tilesHeight(c, tiles) { // how tall tilesBlock is (so a list can fit its rows around it)
    if (!tiles.length) return 0;
    return tilesLayout(c, tiles).height;
  }
  function tilesLayout(c, tiles) {
    const u = c.u, tileH = 112 * u, gapT = 16 * u, padT = 28 * u, maxTile = (c.o.format === 'wide' ? 620 : 560) * u;
    const sized = tiles.map(([label, value]) => {
      const v = Pure.wrapLines(String(value), maxTile - padT * 2, (t) => c.textW(t, 700, 44), 1)[0] || '';
      return { label, value: v, w: Math.max(c.textW(label.toUpperCase(), 600, 15, 3), c.textW(v, 700, 44)) + padT * 2 };
    });
    const rows = []; let row = [], rw = 0;
    for (const t of sized) { if (rw + t.w > c.maxW && row.length) { rows.push(row); row = []; rw = 0; } row.push(t); rw += t.w + gapT; }
    if (row.length) rows.push(row);
    return { rows, tileH, gapT, padT, height: tileH * rows.length + gapT * (rows.length - 1) };
  }
  function tilesBlock(c, add, tiles) { // label over value, wrapped into rows
    if (!tiles.length) return;
    const { g, u, pad, pal, font } = c;
    const L = tilesLayout(c, tiles);
    add(L.height / u, 30, (y) => {
      L.rows.forEach((r, ri) => {
        let x = pad; const yy = y + ri * (L.tileH + L.gapT);
        r.forEach((t) => {
          roundRectPath(g, x, yy, t.w, L.tileH, 22 * u); g.fillStyle = 'rgba(255,255,255,0.09)'; g.fill(); g.lineWidth = 2 * u; g.strokeStyle = 'rgba(255,255,255,0.18)'; g.stroke();
          g.font = font(600, 15); g.fillStyle = pal.dim; spaced(g, 3 * u); g.fillText(t.label.toUpperCase(), x + L.padT, yy + 36 * u); spaced(g, 0);
          g.font = font(700, 44); g.fillStyle = pal.text; g.fillText(t.value, x + L.padT, yy + 87 * u);
          x += t.w + L.gapT;
        });
      });
    });
  }
  function footerBlock(c, add, { link, brand }) {
    if (!link && !brand) return;
    const { g, u, pad, pal, font, W } = c;
    add(30, 0, (y) => {
      if (link) { g.font = font(500, 22); g.fillStyle = pal.faint; g.fillText(link, pad, y + 22 * u); }
      if (brand) {
        const t = 'AREDL Desktop';
        g.font = font(600, 22); const w = g.measureText(t).width;
        g.fillStyle = pal.dim; g.fillText(t, W - pad - w, y + 22 * u);
        g.beginPath(); g.arc(W - pad - w - 16 * u, y + 15 * u, 6 * u, 0, Math.PI * 2); g.fillStyle = pal.accent; g.fill();
      }
    });
  }
  const modeLabel = (mode) => (mode === 'platformer' ? 'Platformer list' : 'Classic list');
  const signedIn = () => state.signedIn === true; // `state` is app.js’s top-level object
  const completionLabel = (completed, setting) => (completed == null || setting === 'off' || (!completed && setting !== 'both') ? null : { text: completed ? 'Completed' : 'Not completed', done: completed });

  // ====================== level ======================
  function levelData(level, mode, detail) {
    const song = level.song == null ? '' : (songLabelOf(level.song) || (Number(level.song) > 0 ? `Song ${level.song}` : ''));
    let verifiers = [];
    if (detail) {
      verifiers = uniqueVerifiers(detail).map(personName).filter(Boolean);
      if (!verifiers.length) { const one = personName(detail.verifier); if (one) verifiers = [one]; }
    }
    const diff = levelDifficulty(level, mode); // a level with no tier takes the difficulty of the level below it, marked as an estimate
    return {
      name: level.name || 'Level', position: level.position, mode,
      difficulty: diff.diff, estimated: diff.estimated, points: level.points != null ? formatPoints(level.points) : '',
      enjoyment: level.edel_enjoyment != null ? Math.round(level.edel_enjoyment) + '%' : '',
      levelId: level.level_id != null ? String(level.level_id) : '', nlw: level.nlw_tier || '',
      gddl: level.gddl_tier != null && Number.isFinite(Number(level.gddl_tier)) ? Number(level.gddl_tier).toFixed(2) : (level.gddl_tier != null ? fmtTier(level.gddl_tier) : ''), song,
      tags: Array.isArray(level.tags) ? level.tags.filter(Boolean) : [],
      publisher: detail ? personName(detail.publisher) || '' : '', verifiers,
      completed: signedIn() ? modeStore[mode].completedIds.has(String(level.level_id)) : null,
      link: level.level_id != null ? levelWebUrl(level.level_id, mode).replace(/^https?:\/\//, '') : '',
    };
  }
  function drawLevel(canvas, d, o, pic, pal) {
    const c = scene(canvas, o, pal);
    background(c, pic);
    topRow(c, [...(o.position && d.position != null ? [{ text: `#${d.position}`, accent: true }] : []), { text: modeLabel(d.mode) }], completionLabel(d.completed, o.completion));
    layout(c, (squeeze) => {
      const { blocks, add } = blocker(c);
      if (o.difficulty && d.difficulty) labelBlock(c, add, d.estimated ? `Estimated difficulty · ${d.difficulty.name}` : d.difficulty.name, d.difficulty.color);
      nameBlock(c, add, d.name);
      const by = [];
      if (squeeze < 3 && o.publisher && d.publisher) by.push(`Published by ${d.publisher}`);
      if (squeeze < 3 && o.verifiers && d.verifiers.length) by.push(`Verified by ${d.verifiers.slice(0, 3).join(', ')}${d.verifiers.length > 3 ? ` +${d.verifiers.length - 3}` : ''}`);
      if (by.length) lineBlock(c, add, by.join('  ·  '));
      if (squeeze < 3 && o.song && d.song) songBlock(c, add, d.song);
      if (squeeze < 2 && o.tags && d.tags.length) pillsBlock(c, add, d.tags, squeeze ? 1 : 2);
      const tiles = [];
      if (o.points && d.points) tiles.push(['List points', d.points]);
      if (o.enjoyment && d.enjoyment) tiles.push(['Edel enjoyment', d.enjoyment]);
      if (o.levelId && d.levelId) tiles.push(['Level ID', d.levelId]);
      if (o.nlw && d.nlw) tiles.push(['NLW tier', d.nlw]);
      if (o.gddl && d.gddl) tiles.push(['GDDL tier', d.gddl]);
      tilesBlock(c, add, tiles);
      footerBlock(c, add, { link: o.link && d.link, brand: o.brand });
      return blocks;
    });
  }

  // ====================== profile ======================
  function profileData(info, avatarImg, flagImg) {
    const data = info.data;
    const name = data.global_name || data.username || (info.isMe ? 'You' : 'Player');
    const sorted = [...info.completed].sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9));
    const points = info.completed.reduce((s, l) => s + (l.points || 0), 0);
    const ranks = [];
    if (data.rank && typeof data.rank === 'object') Object.entries(data.rank).forEach(([k, v]) => { if (v != null && v !== '') ranks.push({ label: /rank/i.test(k) ? humanizeKey(k) : `${humanizeKey(k)} completed`, value: `${/rank/i.test(k) ? '#' : ''}${formatValue(v)}`, country: k.toLowerCase().includes('country') }); });
    const clan = data.clan ? (typeof data.clan === 'string' ? data.clan : (data.clan.name || '')) : '';
    return {
      name, initials: name.slice(0, 2).toUpperCase(), avatarImg, flagImg: flagImg || null, clan, mode: info.mode,
      points: points > 0 ? formatPoints(points) : '', completions: String(info.completed.length), created: String(info.created.length), packs: String(info.packs.length),
      hardest: sorted[0] ? sorted[0].name : '', top: sorted.slice(0, 3).map(l => (l.position != null ? `#${l.position}  ${l.name}` : l.name)),
      globalRank: ranks.find(r => !r.country) || null, ranks,
    };
  }
  function drawProfile(canvas, d, o, pic, pal, safe) {
    const c = scene(canvas, o, pal);
    background(c, pic);
    topRow(c, [...(o.rank && d.globalRank ? [{ text: d.globalRank.value, accent: true }] : []), { text: modeLabel(d.mode) }]);
    layout(c, (squeeze) => {
      const { blocks, add } = blocker(c);
      const { g, u, pad } = c;
      // the avatar (a circle) beside the name and clan
      const D = 148 * u, gapA = 28 * u, hasAvatar = o.avatar;
      const nx = pad + (hasAvatar ? D + gapA : 0);
      // the country’s flag after the name (a picture: the flag emoji is drawn as two letters on Windows)
      const hasFlag = !!(o.flag && d.flagImg && !safe);
      const flagRatio = hasFlag && d.flagImg.naturalWidth && d.flagImg.naturalHeight ? Math.min(1.6, Math.max(0.75, d.flagImg.naturalWidth / d.flagImg.naturalHeight)) : 4 / 3;
      const flagRoom = (sz) => (hasFlag ? sz * u * 0.6 * flagRatio + 26 * u : 0);
      let size = 88; const nameW = c.W - pad - nx;
      for (; size > 44; size -= 4) if (c.textW(d.name, 800, size) + flagRoom(size) <= nameW) break;
      add(148, 26, (y) => {
        if (hasAvatar) {
          g.save(); g.beginPath(); g.arc(pad + D / 2, y + D / 2, D / 2, 0, Math.PI * 2); g.clip();
          if (d.avatarImg && !safe) g.drawImage(d.avatarImg, pad, y, D, D);
          else { g.fillStyle = pal.accent; g.fillRect(pad, y, D, D); g.font = c.font(800, 56); g.fillStyle = pal.on; const w = g.measureText(d.initials).width; g.fillText(d.initials, pad + (D - w) / 2, y + D / 2 + 20 * u); }
          g.restore();
          g.beginPath(); g.arc(pad + D / 2, y + D / 2, D / 2, 0, Math.PI * 2); g.lineWidth = 3 * u; g.strokeStyle = 'rgba(255,255,255,0.35)'; g.stroke();
        }
        const nm = Pure.wrapLines(d.name, nameW - flagRoom(size), (t) => c.textW(t, 800, size), 1)[0] || '';
        const base = y + (d.clan ? 70 : 92) * u;
        g.font = c.font(800, size); g.fillStyle = pal.text; g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 18 * u; g.shadowOffsetY = 3 * u;
        g.fillText(nm, nx, base);
        g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0;
        if (hasFlag) {
          const fh = size * u * 0.6, fw = fh * flagRatio, fxx = nx + c.textW(nm, 800, size) + 26 * u, fyy = base - size * u * 0.34 - fh / 2;
          g.save(); roundRectPath(g, fxx, fyy, fw, fh, 8 * u); g.clip(); g.drawImage(d.flagImg, fxx, fyy, fw, fh); g.restore();
          roundRectPath(g, fxx, fyy, fw, fh, 8 * u); g.lineWidth = 2 * u; g.strokeStyle = 'rgba(255,255,255,0.35)'; g.stroke();
        }
        if (d.clan) { g.font = c.font(700, 24); g.fillStyle = pal.dim; spaced(g, 4 * u); g.fillText(`CLAN: ${d.clan.toUpperCase()}`, nx, y + 118 * u); spaced(g, 0); }
      });
      if (squeeze < 2 && o.topLevels && d.top.length) pillsBlock(c, add, d.top, 1);
      const tiles = [];
      if (o.points && d.points) tiles.push(['Level points', d.points]);
      if (o.completions) tiles.push(['Completions', d.completions]);
      if (o.created) tiles.push(['Created', d.created]);
      if (o.packs) tiles.push(['Packs', d.packs]);
      if (o.hardest && d.hardest) tiles.push(['Hardest', d.hardest]);
      if (o.rank) d.ranks.filter(r => r.country).slice(0, 1).forEach(r => tiles.push([r.label, r.value]));
      tilesBlock(c, add, squeeze ? tiles.slice(0, 4) : tiles);
      footerBlock(c, add, { brand: o.brand });
      return blocks;
    });
  }

  // ====================== list ======================
  function listData(list) {
    const items = list.items.map((it) => {
      const mode = it.mode === 'platformer' ? 'platformer' : 'classic';
      const level = levelsOf(mode).find(l => String(l.level_id) === String(it.level_id));
      return { level, level_id: it.level_id, mode, name: (level && level.name) || it.name || 'Level', position: level ? level.position : null, points: level && level.points != null ? level.points : null,
        completed: signedIn() ? modeStore[mode].completedIds.has(String(it.level_id)) : null };
    }).sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9) || a.name.localeCompare(b.name));
    const total = items.reduce((s, x) => s + (x.points || 0), 0);
    return { name: list.name, fav: !!list.fav, items, total, done: items.filter(x => x.completed).length, top: (items.find(x => x.level) || {}).level || null };
  }
  function drawList(canvas, d, o, pic, pal) {
    const c = scene(canvas, o, pal);
    background(c, pic);
    topRow(c, [{ text: d.fav ? 'Favourites' : 'Custom list' }], { text: `${d.items.length} level${d.items.length === 1 ? '' : 's'}` });
    layout(c, (squeeze) => {
      const { blocks, add } = blocker(c);
      const { g, u, pad, pal: p, font } = c;
      nameBlock(c, add, d.name);
      const tiles = [];
      if (squeeze < 1 && o.summary) {
        tiles.push(['Levels', String(d.items.length)]);
        if (o.points && d.total) tiles.push(['Total points', formatPoints(d.total)]);
        if (o.completion === 'done' && signedIn()) tiles.push(['Completed', `${d.done} / ${d.items.length}`]);
      }
      // the rows take the room that the title, the summary and the footer leave
      const rowH = 64 * u, nameBlk = blocks[blocks.length - 1];
      const used = nameBlk.h + nameBlk.gap + (tiles.length ? tilesHeight(c, tiles) + 30 * u : 0) + (o.brand ? 30 * u : 0) + 24 * u;
      let n = Math.max(1, Math.min(12, Math.floor((c.room - used) / rowH)));
      let more = 0, shownItems = d.items;
      if (d.items.length > n) { n = Math.max(1, n - 1); more = d.items.length - n; shownItems = d.items.slice(0, n); } else n = d.items.length;
      const rows = more ? n + 1 : n;
      if (rows > 0) add((rows * rowH) / u, 22, (y) => {
        const h = rows * rowH;
        roundRectPath(g, pad, y, c.maxW, h, 26 * u); g.fillStyle = 'rgba(255,255,255,0.07)'; g.fill(); g.lineWidth = 2 * u; g.strokeStyle = 'rgba(255,255,255,0.16)'; g.stroke();
        shownItems.forEach((it, i) => {
          const yy = y + i * rowH, mid = yy + rowH / 2;
          if (i > 0) { g.beginPath(); g.moveTo(pad + 26 * u, yy); g.lineTo(pad + c.maxW - 26 * u, yy); g.lineWidth = 1.5 * u; g.strokeStyle = 'rgba(255,255,255,0.12)'; g.stroke(); }
          let x = pad + 28 * u;
          if (o.positions) { g.font = font(800, 28); g.fillStyle = p.accent; g.fillText(it.position != null ? `#${it.position}` : '—', x, mid + 10 * u); x += 118 * u; }
          let right = pad + c.maxW - 28 * u;
          if (o.points && it.points != null) { const t = formatPoints(it.points); g.font = font(600, 26); g.fillStyle = p.dim; const w = g.measureText(t).width; g.fillText(t, right - w, mid + 9 * u); right -= w + 18 * u; }
          if (o.completion === 'done' && it.completed) { tick(g, right - 26 * u, mid + 2 * u, 24 * u, 4 * u, GREEN); right -= 44 * u; }
          const nm = Pure.wrapLines(it.name, right - x - 10 * u, (t) => c.textW(t, 700, 30), 1)[0] || '';
          g.font = font(700, 30); g.fillStyle = p.text; g.fillText(nm, x, mid + 10 * u);
        });
        if (more) { g.font = font(600, 26); g.fillStyle = p.dim; g.fillText(`+ ${more} more`, pad + 28 * u, y + (rows - 0.5) * rowH + 9 * u); }
      });
      tilesBlock(c, add, tiles);
      footerBlock(c, add, { brand: o.brand });
      return blocks;
    });
  }

  // ====================== recap ======================
  const MONTH_LETTERS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function drawRecap(canvas, d, o, pic, pal) {
    const c = scene(canvas, o, pal);
    background(c, pic);
    topRow(c, [{ text: String(d.year), accent: true }, { text: modeLabel(d.mode) }]);
    layout(c, (squeeze) => {
      const { blocks, add } = blocker(c);
      const { g, u, pad, pal: p, font } = c;
      labelBlock(c, add, 'Year in review');
      nameBlock(c, add, `${d.count} level${d.count === 1 ? '' : 's'} completed`);
      if (d.prev != null && squeeze < 1) lineBlock(c, add, `${d.count >= d.prev ? '+' : ''}${d.count - d.prev} compared with ${d.year - 1}`, 22);
      if (o.chart && squeeze < 3) { // the chart is the last thing to go
        const chartH = 170 * u, max = Math.max(1, ...d.perMonth), gap = 14 * u, bw = (c.maxW - gap * 11) / 12, peak = d.perMonth.indexOf(Math.max(...d.perMonth));
        add(chartH / u + 30, 28, (y) => {
          d.perMonth.forEach((v, i) => {
            const x = pad + i * (bw + gap), bh = Math.max(v ? 8 * u : 3 * u, ((chartH - 26 * u) * v) / max), by = y + chartH - 26 * u - bh;
            roundRectPath(g, x, by, bw, bh, Math.min(10 * u, bw / 2)); g.fillStyle = v ? (i === peak ? p.accent : rgba(p.accent, 0.5)) : 'rgba(255,255,255,0.14)'; g.fill();
            g.font = font(600, 15); g.fillStyle = p.dim; const t = MONTH_LETTERS[i], w = g.measureText(t).width; g.fillText(t, x + (bw - w) / 2, y + chartH + 6 * u);
            if (v) { g.font = font(700, 17); g.fillStyle = p.text; const s = String(v), sw = g.measureText(s).width; g.fillText(s, x + (bw - sw) / 2, by - 8 * u); }
          });
        });
      }
      const tiles = [];
      if (o.points && d.points) tiles.push(['Points earned', d.points]);
      if (o.hardest && d.hardest) tiles.push(['Hardest', d.hardest]);
      if (o.attempts && d.attempts) tiles.push(['Most attempts', d.attempts]);
      if (o.busiest && d.busiest) tiles.push(['Busiest month', d.busiest]);
      if (o.dates && d.dates) tiles.push(['First to last', d.dates]);
      tilesBlock(c, add, squeeze >= 2 ? tiles.slice(0, 3) : squeeze === 1 ? tiles.slice(0, 4) : tiles);
      footerBlock(c, add, { brand: o.brand });
      return blocks;
    });
  }

  function toBytes(canvas) {
    return new Promise((resolve, reject) => {
      try { canvas.toBlob(async (blob) => { if (!blob) { reject(new Error('empty')); return; } resolve(new Uint8Array(await blob.arrayBuffer())); }, 'image/png'); }
      catch (err) { reject(err); }
    });
  }

  // ====================== loading what the web provides ======================
  const detailMemo = new Map();
  function levelDetail(level, mode) { // the level's detail (publisher, verifiers, video): once per level, from the app's own cache
    const key = `${mode}:${level.level_id}`;
    if (!detailMemo.has(key)) detailMemo.set(key, fetchDetailCached(level.level_id, mode).catch(() => null));
    if (detailMemo.size > 300) detailMemo.delete(detailMemo.keys().next().value); // (a long session doesn't keep every level it made a picture of)
    return detailMemo.get(key);
  }
  const tryPic = (key) => new Promise(res => withPic(key, (img, w, h) => res({ img, w, h, key }), () => res(null)));
  // loads a picture by its address, written to the request log either way; null when it fails
  const loadPic = (url, key) => new Promise((res) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => { logPic(url, true); res({ img, w: img.width, h: img.height, key }); };
    img.onerror = () => { logPic(url, false); res(null); };
    img.src = url;
  });
  const bust = (url) => `${url}${url.includes('?') ? '&' : '?'}r=${Date.now()}`; // a new address, so a picture that failed is asked for again and not taken from the cache
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  // The thumbnail of the level's video: its large one (1280×720, no black bars) when it has one, else the standard one. When both fail it is asked for
  // once more after a moment (a failed picture is often a passing network problem); `fresh` asks for new copies from the start.
  async function youtubePicture(level, mode, fresh) {
    const id = level.level_id;
    let vid = currentVidOfLevel(id);
    if (!vid) { const dd = await levelDetail(level, mode); vid = dd ? vidOfDetail(dd) : null; if (vid) levelVidCache.set(String(id), vid); }
    if (!vid) return null;
    const base = `https://img.youtube.com/vi/${encodeURIComponent(vid)}/`;
    const get = (file, again) => loadPic(again ? bust(base + file) : base + file, vid);
    const first = await get('maxresdefault.jpg', fresh) || await get('hqdefault.jpg', fresh);
    if (first) return first;
    await wait(600);
    return get('hqdefault.jpg', true);
  }
  async function aredlPicture(id, fresh) {
    const key = `a:${id}`, url = picUrl(key);
    return fresh ? loadPic(bust(url), key) : tryPic(key);
  }
  // a level's picture. `source` 'level' = the same order as the backdrop (AREDL’s, then YouTube’s); 'youtube' = its video's thumbnail first
  // (AREDL’s picture when the level has no known video). Never the custom backdrop. `fresh` = reload it, do not trust what failed before.
  async function levelPicture(level, mode, source, fresh = false) {
    const id = level.level_id;
    if (fresh) aredlMissing.delete(String(id));
    if (source === 'youtube') { const yt = await youtubePicture(level, mode, fresh); if (yt) return yt; }
    if (thumbSourceOf(id) === 'aredl' || source === 'youtube') {
      if (!aredlMissing.has(String(id))) {
        const pic = await aredlPicture(id, fresh);
        if (pic) return pic;
        aredlMissing.add(String(id));
      }
    }
    return source === 'youtube' ? null : youtubePicture(level, mode, fresh);
  }
  function loadAvatar(url) { // a picture from outside the app (an avatar, a flag), written to the request log; null when it can't be loaded
    return new Promise((res) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => { try { window.aredl.logPicRequest(url, true); } catch { /* optional */ } res(img); };
      img.onerror = () => { try { window.aredl.logPicRequest(url, false); } catch { /* optional */ } res(null); };
      img.src = url;
    });
  }
  const flagUrlOf = (data) => { // the player's country as a flag picture (country: an ISO code, a number or nothing)
    const code = data && data.country;
    if (code == null || code === '' || code === 0 || code === '0') return null;
    const a2 = typeof toAlpha2 === 'function' ? toAlpha2(code) : null; // app.js
    return a2 && /^[A-Za-z]{2}$/.test(a2) ? `https://flagcdn.com/w160/${a2.toLowerCase()}.png` : null;
  };

  // ====================== the window ======================
  // def: { kind, title, setting, picLevel: {level, mode}|null, colourLabel, groups: [{ title, controls: [...] }], load(o) -> data, draw(canvas, data, o, pic, pal, safe), filename, reopen() }
  // a control is { type: 'toggle', key, label }, { type: 'choice', key, labels, label, disabled?: bool, note?: string } or { type: 'slider', key, label, min, max, suffix }
  const PICTURE_SOURCES = { level: 'The level’s own picture', youtube: 'YouTube thumbnail' };
  let capture = null; // set while the Discord bot asks for a card: the opener hands over its definition instead of opening
  fx.botCard = async function (open) {
    let def = null;
    capture = (d) => { def = d; };
    try { await open(); } finally { capture = null; }
    if (!def) return null;
    const o = Pure.cleanCardOptions(appSettings[def.setting], def.kind); // the same saved options as the card window
    await loadFonts();
    const data = await def.load(o), pl = (typeof def.picLevel === 'function' ? def.picLevel() : def.picLevel) || null;
    const pic = (o.picture || o.colour === 'level') && pl ? await levelPicture(pl.level, pl.mode, o.pictureSource) : null;
    let accent = null;
    if (o.colour === 'level') accent = pic ? (await thumbnailColours(pic.key))?.accent : null;
    else if (o.colour === 'difficulty') accent = data?.difficulty?.color;
    else if (o.colour === 'custom') accent = o.customColour;
    else accent = Pure.CARD_PRESETS[o.colour];
    const canvas = el('canvas'), pal = palette(accent);
    def.draw(canvas, data, o, o.picture ? pic : null, pal, false);
    try { return { png: await toBytes(canvas), colour: pal.accent }; }
    catch { def.draw(canvas, data, { ...o, picture: false }, null, pal, true); return { png: await toBytes(canvas), colour: pal.accent }; }
  };
  function openCardWindow(def) {
    if (capture) { capture(def); return; }
    let o = Pure.cleanCardOptions(appSettings[def.setting], def.kind);
    const m = fx.openModal({ title: def.title, wide: true });
    const frame = el('div', 'card-preview');
    const canvas = el('canvas');
    frame.appendChild(canvas);
    const note = el('div', 'fx-hint card-note', 'Preparing the card…');
    m.body.append(frame, note);

    const pics = {}; // the picture for each level and source, loaded once
    let fresh = false; // set while the picture is being reloaded
    const picOf = () => (typeof def.picLevel === 'function' ? def.picLevel() : def.picLevel) || null; // (a card can let the person choose which level's picture it uses)
    const loadPicture = (source) => {
      const pl = picOf(), k = `${pl ? `${pl.mode}:${pl.level.level_id}` : ''}|${source}`;
      if (!pics[k]) pics[k] = pl ? levelPicture(pl.level, pl.mode, source, fresh) : Promise.resolve(null);
      return pics[k];
    };
    let seq = 0;
    async function redraw() {
      const mine = ++seq;
      await loadFonts();
      const data = await def.load(o);
      const pic = (o.picture || o.colour === 'level') ? await loadPicture(o.pictureSource) : null;
      let accent = null; // the theme colour; null = the app's
      if (o.colour === 'level') { if (pic) { const cols = await thumbnailColours(pic.key); accent = cols && cols.accent; } }
      else if (o.colour === 'difficulty') accent = data && data.difficulty ? data.difficulty.color : null;
      else if (o.colour === 'custom') accent = o.customColour;
      else if (Pure.CARD_PRESETS[o.colour]) accent = Pure.CARD_PRESETS[o.colour];
      if (mine !== seq) return;
      const [W, H] = SIZES[o.format] || SIZES.wide;
      frame.style.setProperty('--ar', String(W / H));
      def.draw(canvas, data, o, o.picture ? pic : null, palette(accent), false);
      const ownPic = pic && String(pic.key).startsWith('a:');
      const hasPic = !!picOf();
      note.textContent = hasPic && o.picture && !pic ? 'There is no picture for this one (AREDL has none and its video is unknown, or it did not load), so the card uses a plain background. “Reload picture” tries again.'
        : hasPic && o.picture && o.pictureSource === 'youtube' && ownPic ? 'No YouTube video is known for this level, so AREDL’s picture is used.'
        : 'The preview is the picture that is copied or saved.';
      def.data = data;
    }
    const change = (key, value) => { o = Pure.cleanCardOptions(Object.assign({}, o, { [key]: value }), def.kind); setSetting(def.setting, o); syncOff(); redraw(); };

    // controls that only matter while another one is on are dimmed (the same .is-off as in Settings)
    const dependents = [];
    const syncOff = () => dependents.forEach(({ node, on }) => node.classList.toggle('is-off', !on(o)));

    const addToggle = (row, key, label) => {
      const wrap = el('label', 'checkbox-wrap');
      const input = el('input'); input.type = 'checkbox'; input.checked = o[key] === true;
      wrap.append(input, document.createTextNode(` ${label}`));
      input.addEventListener('change', () => change(key, input.checked));
      row.appendChild(wrap);
    };
    const addChoice = (grid, ctl) => {
      const wrap = el('div', 'card-choice');
      wrap.appendChild(el('span', 'fx-hint', ctl.label));
      const sel = el('select', 'fx-select');
      Object.entries(ctl.labels).forEach(([v, text]) => { const op = el('option', null, text); op.value = v; sel.appendChild(op); });
      sel.value = o[ctl.key];
      sel.addEventListener('change', () => change(ctl.key, sel.value));
      wrap.appendChild(sel); grid.appendChild(wrap);
      if (ctl.disabled) setTimeout(() => setSelectDisabled(sel, true), 0); // after the dropdown has been built
      if (ctl.needs) dependents.push({ node: wrap, on: ctl.needs });
    };
    const addColour = (grid, ctl) => { // the app's round colour picker
      const wrap = el('div', 'card-choice');
      wrap.appendChild(el('span', 'fx-hint', ctl.label));
      const input = el('input'); input.type = 'color'; input.value = o[ctl.key];
      wrap.appendChild(input); grid.appendChild(wrap);
      let pending = false;
      input.addEventListener('input', () => { // shows at once while choosing; saved when the picker closes
        if (pending) return; pending = true;
        requestAnimationFrame(() => { pending = false; o = Pure.cleanCardOptions(Object.assign({}, o, { [ctl.key]: input.value }), def.kind); redraw(); });
      });
      input.addEventListener('change', () => change(ctl.key, input.value));
      if (ctl.needs) dependents.push({ node: wrap, on: ctl.needs });
    };
    const addSlider = (grid, ctl) => {
      const wrap = el('div', 'card-choice card-slider');
      wrap.appendChild(el('span', 'fx-hint', ctl.label));
      const line = el('div', 'slider-wrap');
      const input = el('input'); input.type = 'range'; input.min = String(ctl.min); input.max = String(ctl.max); input.step = '1'; input.dataset.default = String(Pure.CARD_KINDS[def.kind].defaults[ctl.key] ?? ctl.min);
      input.value = String(o[ctl.key]);
      const out = el('output');
      const show = () => { out.textContent = Number(input.value) === ctl.min ? (ctl.off || 'Off') : `${input.value} ${ctl.suffix}`; };
      line.append(input, out); wrap.appendChild(line); grid.appendChild(wrap);
      if (typeof enhanceSlider === 'function') enhanceSlider(input); // the app's own slider look
      show();
      // dragging shows the card at once; the value is saved when the handle is let go
      let pending = false;
      input.addEventListener('input', () => {
        show();
        if (pending) return; pending = true;
        requestAnimationFrame(() => { pending = false; o = Pure.cleanCardOptions(Object.assign({}, o, { [ctl.key]: Number(input.value) }), def.kind); redraw(); });
      });
      input.addEventListener('change', () => change(ctl.key, Number(input.value)));
      if (ctl.needs) dependents.push({ node: wrap, on: ctl.needs });
    };
    const THEME_LABELS = { app: 'The app’s accent colour', level: def.colourLabel || 'Auto, from the picture', difficulty: 'The level’s difficulty colour', red: 'Red', orange: 'Orange', yellow: 'Yellow', green: 'Green', cyan: 'Cyan', blue: 'Blue', purple: 'Purple', pink: 'Pink', custom: 'My own colour' };
    const themeLabels = Object.fromEntries(Pure.CARD_KINDS[def.kind].choices.colour.map(k => [k, THEME_LABELS[k]]));
    const look = { title: 'Look', controls: [
      { type: 'choice', key: 'format', labels: FORMAT_LABELS, label: 'Format' },
      { type: 'choice', key: 'colour', labels: themeLabels, label: 'Theme colour' },
      { type: 'colour', key: 'customColour', label: 'My colour', needs: (v) => v.colour === 'custom' },
      { type: 'toggle', key: 'picture', label: def.pictureLabel || 'Backdrop picture' },
      { type: 'choice', key: 'pictureSource', labels: PICTURE_SOURCES, label: 'Picture source', needs: (v) => v.picture === true },
      { type: 'slider', key: 'blur', label: 'Picture blur', min: Pure.CARD_RANGES.blur.min, max: Pure.CARD_RANGES.blur.max, suffix: 'px', needs: (v) => v.picture === true },
      { type: 'slider', key: 'shade', label: 'Picture darkness', min: Pure.CARD_RANGES.shade.min, max: Pure.CARD_RANGES.shade.max, suffix: '%', off: 'Light', needs: (v) => v.picture === true },
      { type: 'toggle', key: 'glow', label: 'Theme glow' },
      { type: 'toggle', key: 'frame', label: 'Theme frame' },
    ] };
    [look, ...def.groups].forEach((grp) => {
      const box = el('div', 'card-group');
      box.appendChild(el('div', 'card-group-title', grp.title));
      const grid = el('div', 'card-grid'), row = el('div', 'fx-row');
      grp.controls.forEach((ctl) => (ctl.type === 'custom' ? ctl.build(box, () => redraw()) : ctl.type === 'toggle' ? addToggle(row, ctl.key, ctl.label) : ctl.type === 'slider' ? addSlider(grid, ctl) : ctl.type === 'colour' ? addColour(grid, ctl) : addChoice(grid, ctl)));
      if (grid.children.length) box.appendChild(grid);
      if (row.children.length) box.appendChild(row);
      if (grp.note) box.appendChild(el('div', 'fx-hint', grp.note));
      m.body.appendChild(box);
    });
    syncOff();

    const actions = el('div', 'fx-row card-actions');
    const copyBtn = el('button', 'btn', 'Copy image'), saveBtn = el('button', 'btn btn-ghost', 'Save as PNG…'), reloadBtn = el('button', 'btn btn-ghost', 'Reload picture'), resetBtn = el('button', 'btn btn-ghost small-btn', 'Reset options');
    copyBtn.type = saveBtn.type = reloadBtn.type = resetBtn.type = 'button';
    reloadBtn.dataset.tip = 'Asks for the level’s picture again, in case it did not load';
    actions.append(copyBtn, saveBtn);
    if (def.picLevel) actions.appendChild(reloadBtn); // (a function: the picture can change with the choice)
    actions.appendChild(resetBtn);
    m.body.appendChild(actions);

    // the finished picture as PNG bytes; if a picture's site does not allow reading it back, the card is made without its pictures
    async function exportBytes() {
      await redraw();
      try { return { bytes: await toBytes(canvas), plain: false }; }
      catch {
        def.draw(canvas, def.data, Object.assign({}, o, { picture: false }), null, palette(null), true);
        const out = { bytes: await toBytes(canvas), plain: true };
        redraw();
        return out;
      }
    }
    const busy = (on) => { copyBtn.disabled = saveBtn.disabled = on; };
    copyBtn.addEventListener('click', async () => {
      busy(true);
      try {
        const { bytes, plain } = await exportBytes();
        const ok = await window.aredl.copyLevelCard(bytes);
        showToast(ok ? (plain ? 'Card copied (without the pictures)' : 'Card copied') : 'The card could not be copied');
      } catch { showToast('The card could not be made'); }
      busy(false);
    });
    saveBtn.addEventListener('click', async () => {
      busy(true);
      try {
        const { bytes, plain } = await exportBytes();
        const r = await window.aredl.saveLevelCard(bytes, def.filename());
        if (r && r.ok) showToast(plain ? 'Card saved (without the pictures)' : 'Card saved');
        else if (r && r.error) showToast(r.error);
      } catch { showToast('The card could not be made'); }
      busy(false);
    });
    reloadBtn.addEventListener('click', async () => {
      reloadBtn.disabled = true; note.textContent = 'Loading the picture again…';
      Object.keys(pics).forEach((k) => delete pics[k]);
      fresh = true;
      try { await redraw(); } finally { fresh = false; reloadBtn.disabled = false; }
    });
    resetBtn.addEventListener('click', () => { // only display options, so no question (a question window would also close this one)
      setSetting(def.setting, null);
      def.reopen();
    });
    redraw();
  }

  // ====================== the four kinds ======================
  const doneNote = () => (signedIn() ? '' : 'Sign in (Settings › Account) to show what you have completed.');

  fx.openLevelCard = async function (given) {
    const mode = modeOfLevel(given);
    try { await ensureLevels(mode); } catch { /* use what is loaded */ }
    const level = levelsOf(mode).find(l => String(l.level_id) === String(given.level_id)) || given;
    if (level.level_id == null) { showToast('This level has no ID to make a card from'); return; }
    openCardWindow({
      kind: 'level', title: 'Level card', setting: 'levelCard', picLevel: { level, mode }, colourLabel: 'Taken from the level’s picture', pictureLabel: 'Level picture',
      groups: [
        { title: 'Details', controls: [['position', 'Position'], ['difficulty', 'Difficulty'], ['points', 'List points'], ['enjoyment', 'Edel enjoyment'], ['levelId', 'Level ID'], ['nlw', 'NLW tier'], ['gddl', 'GDDL tier'], ['song', 'Song'], ['tags', 'Tags'], ['publisher', 'Publisher'], ['verifiers', 'Verifiers']].map(([key, label]) => ({ type: 'toggle', key, label })) },
        { title: 'Completion', note: doneNote(), controls: [{ type: 'choice', key: 'completion', labels: COMPLETION_LABELS, label: 'Completion badge', disabled: !signedIn() }] },
        { title: 'Extras', controls: [{ type: 'toggle', key: 'link', label: 'AREDL link' }, { type: 'toggle', key: 'brand', label: 'AREDL Desktop mark' }] },
      ],
      load: async (o) => levelData(level, mode, (o.publisher || o.verifiers) ? await levelDetail(level, mode) : null),
      draw: drawLevel, filename: () => `${level.name || 'level'} - level card`, reopen: () => fx.openLevelCard(given),
    });
  };

  fx.openProfileCard = async function () {
    const info = state.profileInfo;
    if (!info) { showToast('Open a profile first'); return; }
    const sorted = [...info.completed].sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9));
    const url = avatarUrl(info.data);
    const flagUrl = flagUrlOf(info.data);
    let avatar, flag; // loaded once, when their option is on
    openCardWindow({
      kind: 'profile', title: 'Profile card', setting: 'profileCard', picLevel: sorted[0] ? { level: sorted[0], mode: info.mode } : null,
      colourLabel: 'Taken from their hardest level’s picture', pictureLabel: 'Hardest level’s picture',
      groups: [
        { title: 'Details', controls: [['avatar', 'Avatar'], ['flag', 'Country flag'], ['rank', 'Rank'], ['points', 'Level points'], ['completions', 'Completions'], ['created', 'Created levels'], ['packs', 'Packs'], ['hardest', 'Hardest level'], ['topLevels', 'Three hardest levels']].map(([key, label]) => ({ type: 'toggle', key, label })) },
        { title: 'Extras', controls: [{ type: 'toggle', key: 'brand', label: 'AREDL Desktop mark' }] },
      ],
      load: async (o) => { if (o.avatar && url && avatar === undefined) avatar = await loadAvatar(url); if (o.flag && flagUrl && flag === undefined) flag = await loadAvatar(flagUrl); return profileData(info, o.avatar ? avatar || null : null, o.flag ? flag || null : null); },
      draw: drawProfile, filename: () => `${info.data.global_name || info.data.username || 'player'} - profile card`, reopen: () => fx.openProfileCard(),
    });
  };

  fx.openListCard = async function (list) {
    if (!list || !list.items || !list.items.length) { showToast('Add a level to the list first'); return; }
    try { await Promise.all([...new Set(list.items.map(i => (i.mode === 'platformer' ? 'platformer' : 'classic')))].map(mode => ensureLevels(mode))); } catch { /* use what is loaded */ }
    const full = listData(list);
    // Which levels the card shows and which level's picture is its backdrop. Chosen here, kept until the app is closed (a list's levels are its own, so it is not a setting).
    const memory = fx._listCardPicks || (fx._listCardPicks = new Map());
    const memKey = list.fav ? 'favourites' : `list:${list.name}`;
    const picks = memory.get(memKey) || { hidden: new Set(), bg: '' };
    memory.set(memKey, picks);
    const keyOf = (x) => `${x.mode}:${x.level_id}`;
    const known = new Set(full.items.map(keyOf));
    [...picks.hidden].forEach(k => { if (!known.has(k)) picks.hidden.delete(k); }); // (a level that is no longer in the list)
    if (picks.bg && !known.has(picks.bg)) picks.bg = '';
    if (picks.hidden.size >= full.items.length) picks.hidden.clear();
    const shown = () => listData({ ...list, items: list.items.filter(it => !picks.hidden.has(`${it.mode === 'platformer' ? 'platformer' : 'classic'}:${it.level_id}`)) });
    const backdrop = () => { // the chosen level, or the hardest one that is shown
      const pick = full.items.find(x => keyOf(x) === picks.bg && x.level);
      if (pick) return { level: pick.level, mode: pick.mode };
      const top = shown().top;
      return top ? { level: top, mode: modeOfLevel(top) } : null;
    };
    const levelsControl = {
      type: 'custom',
      build: (box, redraw) => {
        const tools = el('div', 'fx-row');
        const all = el('button', 'btn btn-ghost small-btn', 'Show all'), none = el('button', 'btn btn-ghost small-btn', 'Show only the backdrop level');
        all.type = none.type = 'button';
        const listBox = el('div', 'card-levels');
        const boxes = [];
        const limit = () => { // keeps at least one level on the card
          const count = full.items.length - picks.hidden.size;
          boxes.forEach(({ input, key }) => { input.disabled = count <= 1 && !picks.hidden.has(key); });
        };
        full.items.forEach((it) => {
          const key = keyOf(it), wrap = el('label', 'checkbox-wrap card-level');
          const input = el('input'); input.type = 'checkbox'; input.checked = !picks.hidden.has(key);
          wrap.append(input, el('span', 'card-level-pos', it.position != null ? `#${it.position}` : '—'), el('span', 'card-level-name', it.name));
          input.addEventListener('change', () => { if (input.checked) picks.hidden.delete(key); else picks.hidden.add(key); limit(); redraw(); });
          boxes.push({ input, key }); listBox.appendChild(wrap);
        });
        all.addEventListener('click', () => { picks.hidden.clear(); boxes.forEach(b => { b.input.checked = true; }); limit(); redraw(); });
        none.addEventListener('click', () => { // only the level whose picture is the backdrop (the hardest shown one when none is chosen)
          const keep = backdrop(); if (!keep) return;
          const kk = `${keep.mode}:${keep.level.level_id}`;
          picks.hidden = new Set(full.items.map(keyOf).filter(k => k !== kk));
          boxes.forEach(b => { b.input.checked = b.key === kk; }); limit(); redraw();
        });
        tools.append(all, none);
        const choice = el('div', 'card-choice');
        choice.appendChild(el('span', 'fx-hint', 'Backdrop level'));
        const sel = el('select', 'fx-select');
        const auto = el('option', null, 'The hardest level shown'); auto.value = ''; sel.appendChild(auto);
        full.items.filter(x => x.level).forEach((it) => { const op = el('option', null, `${it.position != null ? `#${it.position} ` : ''}${it.name}`); op.value = keyOf(it); sel.appendChild(op); });
        sel.value = picks.bg;
        sel.addEventListener('change', () => { picks.bg = sel.value; redraw(); });
        box.append(tools, listBox, choice);
        limit();
      },
    };
    openCardWindow({
      kind: 'list', title: 'List card', setting: 'listCard', picLevel: backdrop,
      colourLabel: 'Taken from the backdrop level’s picture', pictureLabel: 'Backdrop level’s picture',
      groups: [
        { title: 'Levels', controls: [levelsControl] },
        { title: 'Details', controls: [{ type: 'toggle', key: 'positions', label: 'Positions' }, { type: 'toggle', key: 'points', label: 'List points' }, { type: 'toggle', key: 'summary', label: 'Summary tiles' }] },
        { title: 'Completion', note: doneNote(), controls: [{ type: 'choice', key: 'completion', labels: { off: 'Not shown', done: 'Tick the completed levels' }, label: 'Completed levels', disabled: !signedIn() }] },
        { title: 'Extras', controls: [{ type: 'toggle', key: 'brand', label: 'AREDL Desktop mark' }] },
      ],
      load: async () => shown(), draw: drawList, filename: () => `${list.name} - list card`, reopen: () => fx.openListCard(list),
    });
  };

  // `r`: { year, mode, count, prev, points, hardest, attempts, busiest, dates, perMonth[12], picLevel } from the Personal list stats
  fx.openRecapCard = function (r) {
    openCardWindow({
      kind: 'recap', title: 'Recap card', setting: 'recapCard', picLevel: r.picLevel || null,
      colourLabel: 'Taken from the hardest level’s picture', pictureLabel: 'Hardest level’s picture',
      groups: [
        { title: 'Details', controls: [['chart', 'Completions per month'], ['points', 'Points earned'], ['hardest', 'Hardest level'], ['attempts', 'Most attempts'], ['busiest', 'Busiest month'], ['dates', 'First to last date']].map(([key, label]) => ({ type: 'toggle', key, label })) },
        { title: 'Extras', controls: [{ type: 'toggle', key: 'brand', label: 'AREDL Desktop mark' }] },
      ],
      load: async () => r, draw: drawRecap, filename: () => `${r.year} recap - card`, reopen: () => fx.openRecapCard(r),
    });
  };
})();
