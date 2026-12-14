// The music visualizer: draws the sound of what Listen plays (a nong or an original song, see features.js) along the bottom of the app.
// Settings › Songs › Music visualizer. It is off by default. Nothing is requested: the sound is analysed with the Web Audio API
// (an AnalyserNode on the audio element that already plays), and the audio element is only routed through it once the visualizer is on and
// something is playing, so with it off the sound takes the same path as before.
// Frequency range "Auto" (the default) listens to the first seconds of a song, finds which pitches it really uses and spreads every bar across them
// (Pure.vizDetectRange). The range is set once: after those seconds it stays the same until another song starts.
(function () {
  'use strict';
  const body = document.body;
  const canvas = document.getElementById('vizCanvas');
  if (!canvas) return;
  const g = canvas.getContext('2d');

  const DEFAULTS = { vizOn: false, vizStyle: 'bars', vizHeight: 120, vizBars: 64, vizGap: 30, vizSens: 100, vizSmooth: 75, vizOpacity: 55, vizColor: 'accent', vizCustom: '#ff6f00', vizRange: 'auto', vizPeaks: false, vizGlow: false, vizFps: 60 };
  const STYLES = ['bars', 'rounded', 'mirror', 'segments', 'line', 'area'];
  const COLORS = ['accent', 'gradient', 'rainbow', 'custom'];
  const RANGES = ['auto', 'full', 'bass', 'voice', 'treble'];
  const num = (k, min, max) => { const v = Number(appSettings[k]); return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : DEFAULTS[k]; };
  const pick = (k, list) => (list.includes(appSettings[k]) ? appSettings[k] : DEFAULTS[k]);
  const noMotion = () => body.classList.contains('no-motion');
  const lite = () => body.classList.contains('lite');

  // every option, read from the settings each frame so a change shows at once
  function cfg() {
    return {
      on: appSettings.vizOn === true,
      style: pick('vizStyle', STYLES),
      height: Math.round(num('vizHeight', 40, 400)),
      bars: Math.round(num('vizBars', 16, 256)),
      gap: num('vizGap', 0, 80) / 100,
      sens: num('vizSens', 25, 400),
      smooth: num('vizSmooth', 0, 95) / 100,
      opacity: num('vizOpacity', 5, 100) / 100,
      color: pick('vizColor', COLORS),
      custom: /^#[0-9a-f]{6}$/i.test(appSettings.vizCustom || '') ? appSettings.vizCustom : DEFAULTS.vizCustom,
      range: pick('vizRange', RANGES),
      peaks: appSettings.vizPeaks === true,
      glow: appSettings.vizGlow === true && !lite(), // (no glow in Lite mode)
      fps: Number(appSettings.vizFps) === 30 ? 30 : 60,
    };
  }

  // ---- colours ----
  const parseRgb = (v) => {
    let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
    if (m) { let h = m[1]; if (h.length === 3) h = h.split('').map(x => x + x).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); }
    m = /^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i.exec(v);
    return m ? [+m[1], +m[2], +m[3]] : null;
  };
  const rgbStr = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;
  function shiftHue(c, deg) { // a neighbouring hue, a little lighter
    const r = c[0] / 255, gr = c[1] / 255, b = c[2] / 255, mx = Math.max(r, gr, b), mn = Math.min(r, gr, b), d = mx - mn;
    let h = 0, s = 0, l = (mx + mn) / 2;
    if (d) {
      s = d / (1 - Math.abs(2 * l - 1));
      h = mx === r ? ((gr - b) / d + 6) % 6 : mx === gr ? (b - r) / d + 2 : (r - gr) / d + 4;
      h *= 60;
    }
    h = (h + deg + 360) % 360; s = Math.max(s, 0.55); l = Math.min(0.72, l + 0.08);
    const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
    return [f(0), f(8), f(4)];
  }
  let accentAt = -1e9, accentRgb = [255, 111, 0]; // the theme's accent (Adaptive Glass changes it), looked at twice a second at most
  function accent() {
    const now = performance.now();
    if (now - accentAt > 500) { accentAt = now; accentRgb = parseRgb(getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()) || accentRgb; }
    return accentRgb;
  }
  const baseOf = (c) => (c.color === 'custom' ? (parseRgb(c.custom) || accentRgb) : accent());
  function paintOf(c, base, W, H) {
    if (c.color === 'rainbow') {
      const gr = g.createLinearGradient(0, 0, W, 0);
      for (let s = 0; s <= 10; s++) gr.addColorStop(s / 10, `hsl(${Math.round(s / 10 * 300)} 85% 60%)`);
      return gr;
    }
    if (c.color === 'gradient') {
      const gr = g.createLinearGradient(0, H, 0, 0);
      gr.addColorStop(0, rgbStr(base)); gr.addColorStop(1, rgbStr(shiftHue(base, 55)));
      return gr;
    }
    return rgbStr(base);
  }

  // ---- the audio graph: audio element -> analyser -> speakers ----
  let actx = null, analyser = null, freq = null, seen = null; // seen: the loudest value each bin showed while the automatic range was being learned
  const sources = new WeakMap(); // an audio element can only be turned into a source once
  let attached = null, attaching = false, failed = null;
  function graph() {
    if (actx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      actx = new AC();
      analyser = actx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.minDecibels = -90; analyser.maxDecibels = -20;
      analyser.connect(actx.destination);
      freq = new Uint8Array(analyser.frequencyBinCount);
      seen = new Float32Array(analyser.frequencyBinCount);
      actx.addEventListener('statechange', () => { if (attached && actx.state !== 'running') actx.resume().catch(() => {}); }); // (the sound must never stay stuck behind a paused context)
      return true;
    } catch { actx = null; return false; }
  }
  const playing = () => (window.fx && fx.listenAudio ? fx.listenAudio() : null);
  async function attach(audio) {
    if (!graph()) return false;
    if (actx.state !== 'running') { try { await actx.resume(); } catch { /* checked below */ } }
    if (actx.state !== 'running') return false; // never route a sound through a context that is not running: it would go silent
    if (audio !== playing()) return false;
    try {
      let src = sources.get(audio);
      if (!src) { src = actx.createMediaElementSource(audio); sources.set(audio, src); }
      if (attached && attached !== audio) { const old = sources.get(attached); try { old && old.disconnect(); } catch { /* already gone */ } }
      src.connect(analyser);
      attached = audio;
      return true;
    } catch { return false; }
  }

  // ---- drawing ----
  const bandCache = { key: '', bands: [] };
  const bandsFor = (n, range) => { // `range` is a name or a [lowest, highest] pair in Hz
    const key = `${n}|${Array.isArray(range) ? `${Math.round(range[0])}-${Math.round(range[1])}` : range}|${actx.sampleRate}`;
    if (bandCache.key !== key) { bandCache.key = key; bandCache.bands = Pure.vizBands(n, actx.sampleRate, analyser.fftSize, range); }
    return bandCache.bands;
  };
  // The automatic range is set once per song. While the first seconds of sound are heard (LEARN_SECONDS of sound that is really playing; a silent
  // start or a pause does not count), every bin keeps the loudest value it showed, the range is read from that ten times a second and the bars
  // glide to it. When the time is up the range is locked: it never changes again until another song starts, and the bars only finish the glide.
  // Before anything is known, and after a silence, the bars keep the range they had (the full range at the start).
  const AUTO_START = Pure.VIZ_RANGES.full, LEARN_SECONDS = 8, HEARD_LEVEL = 40;
  let autoRange = AUTO_START.slice(), autoTarget = null, autoLocked = false, autoHeard = 0, autoSrc = '', autoAudio = null, autoWait = 0;
  function followRange(dt, audio) {
    if (!autoLocked) {
      let loudest = 0;
      for (let k = 0; k < freq.length; k++) { const v = freq[k]; if (v > seen[k]) seen[k] = v; if (v > loudest) loudest = v; }
      if (!audio.paused && loudest >= HEARD_LEVEL) autoHeard += dt; // only sound that is playing counts as time spent learning
      autoWait += dt;
      if (autoWait >= 0.1) {
        autoWait = 0;
        const found = Pure.vizDetectRange(seen, actx.sampleRate, analyser.fftSize);
        if (found) autoTarget = found;
      }
      if (autoHeard >= LEARN_SECONDS && autoTarget) autoLocked = true; // set: nothing is learned from here on
    }
    if (autoTarget) autoRange = Pure.vizEaseRange(autoRange, autoTarget, 1 - Math.exp(-dt * 6)); // glide (the same speed whatever the frame rate)
  }
  // another song: what the last one showed no longer counts, and the range is learned again
  function newSong(audio) {
    autoAudio = audio; autoSrc = audio.currentSrc;
    seen.fill(0); autoTarget = null; autoLocked = false; autoHeard = 0; autoWait = 0;
  }
  const vals = new Float32Array(256), peaks = new Float32Array(256);
  let cssW = 0, dpr = 1;
  function fit(c) {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cssW = Math.max(1, Math.round(window.innerWidth));
    const w = Math.round(cssW * dpr), h = Math.round(c.height * dpr);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const hs = `${c.height}px`;
    if (canvas.style.height !== hs) canvas.style.height = hs;
  }

  function draw(c, dt, audio) {
    const W = cssW, H = c.height, n = c.bars;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    analyser.smoothingTimeConstant = c.smooth;
    analyser.getByteFrequencyData(freq);
    if (c.range === 'auto') followRange(dt, audio);
    const bands = bandsFor(n, c.range === 'auto' ? autoRange : c.range);
    let max = 0;
    for (let i = 0; i < n; i++) {
      const v = Pure.vizLevel(freq, bands[i], c.sens, n > 1 ? i / (n - 1) : 0);
      vals[i] = v; if (v > max) max = v;
      peaks[i] = Math.max(v, peaks[i] - dt * 0.45); // a peak cap falls slowly
    }
    const base = baseOf(c), paint = paintOf(c, base, W, H);
    g.fillStyle = paint; g.strokeStyle = paint; g.lineWidth = 2; g.lineJoin = 'round'; g.lineCap = 'round';
    if (c.glow) { g.shadowColor = rgbStr(base); g.shadowBlur = 14; } else g.shadowBlur = 0;
    const slot = W / n, bw = Math.max(1, slot * (1 - c.gap)), off = (slot - bw) / 2;

    if (c.style === 'line' || c.style === 'area') {
      const pts = [];
      for (let i = 0; i < n; i++) pts.push([n > 1 ? i / (n - 1) * W : W / 2, H - 1 - vals[i] * (H - 3)]);
      const line = new Path2D();
      line.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < n - 1; i++) line.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
      line.lineTo(pts[n - 1][0], pts[n - 1][1]);
      if (c.style === 'area') {
        const area = new Path2D(line);
        area.lineTo(W, H); area.lineTo(0, H); area.closePath();
        g.globalAlpha = 0.5; g.fill(area); g.globalAlpha = 1;
      }
      g.stroke(line);
      return max;
    }

    g.beginPath();
    if (c.style === 'segments') {
      const step = 8, seg = 6;
      for (let i = 0; i < n; i++) {
        const x = i * slot + off, lit = Math.floor(vals[i] * H / step);
        for (let k = 0; k < lit; k++) g.rect(x, H - (k + 1) * step + (step - seg), bw, seg);
        if (c.peaks) { const pk = Math.floor(peaks[i] * H / step); if (pk >= lit && pk > 0) g.rect(x, H - (pk + 1) * step + (step - seg), bw, seg); }
      }
    } else if (c.style === 'mirror') {
      const mid = H / 2;
      for (let i = 0; i < n; i++) {
        const x = i * slot + off, h = vals[i] * mid;
        if (h >= 0.5) g.roundRect(x, mid - h, bw, h * 2, Math.min(bw / 2, h));
        if (c.peaks) { const p = peaks[i] * mid; if (p > h + 3) { g.rect(x, mid - p - 3, bw, 2); g.rect(x, mid + p + 1, bw, 2); } }
      }
    } else {
      const round = c.style === 'rounded';
      for (let i = 0; i < n; i++) {
        const x = i * slot + off, h = vals[i] * H;
        if (h >= 1) { if (round) { const r = Math.min(bw / 2, h / 2); g.roundRect(x, H - h, bw, h, [r, r, 0, 0]); } else g.rect(x, H - h, bw, h); }
        if (c.peaks) { const p = peaks[i] * H; if (p > h + 3) g.rect(x, H - p - 3, bw, 2); }
      }
    }
    g.fill();
    return max;
  }

  // ---- showing, hiding and the loop ----
  let shown = false, hideTimer = 0, raf = 0, last = 0, quiet = 0;
  function show(c) {
    if (!shown) { clearTimeout(hideTimer); canvas.hidden = false; void canvas.offsetWidth; shown = true; }
    canvas.style.opacity = String(c.opacity);
  }
  function hide() {
    if (!shown) return;
    shown = false;
    canvas.style.opacity = '0';
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { if (!shown) { canvas.hidden = true; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); } }, noMotion() ? 0 : 320);
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  function frame(t) {
    raf = 0;
    const c = cfg(), audio = playing();
    if (!c.on || noMotion() || !audio || failed === audio) { hide(); return; }
    if (attached !== audio) { // the first frame of a song: the sound is routed through the analyser (a moment)
      if (!attaching) { attaching = true; attach(audio).then((ok) => { attaching = false; if (!ok) failed = audio; kick(); }); }
      return;
    }
    const gap = 1000 / c.fps;
    if (t - last < gap - 3) { kick(); return; }
    const dt = Math.min(0.1, Math.max(0, (t - last) / 1000)); last = t;
    if (audio !== autoAudio || audio.currentSrc !== autoSrc) newSong(audio); // another song
    fit(c); show(c);
    const max = draw(c, dt, audio);
    if (audio.paused && max < 0.01) quiet++; else quiet = 0;
    if (quiet > 24) return; // paused and silent: the loop rests until something plays (the 'aredl:listen' event starts it again)
    kick();
  }
  window.addEventListener('aredl:listen', () => { if (appSettings.vizOn !== true && !shown) return; quiet = 0; kick(); }); // (nothing to do while it is off)
  window.addEventListener('resize', () => { if (shown) kick(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });

  // ---- the settings ----
  const $ = (id) => document.getElementById(id);
  const SLIDERS = [['vizHeight', 'vizHeightOut', 'px'], ['vizBars', 'vizBarsOut', ''], ['vizGap', 'vizGapOut', '%'], ['vizOpacity', 'vizOpacityOut', '%'], ['vizSens', 'vizSensOut', '%'], ['vizSmooth', 'vizSmoothOut', '%']];
  const SELECTS = ['vizStyle', 'vizColor', 'vizRange', 'vizFps'];
  const TOGGLES = ['vizOn', 'vizPeaks', 'vizGlow'];
  function showSettings() {
    if (!$('vizOn')) return;
    const c = cfg();
    $('vizOn').checked = c.on;
    $('vizPeaks').checked = c.peaks;
    $('vizGlow').checked = appSettings.vizGlow === true;
    SELECTS.forEach(id => { const v = String(id === 'vizFps' ? c.fps : id === 'vizStyle' ? c.style : id === 'vizColor' ? c.color : c.range); if ($(id).value !== v) $(id).value = v; });
    SLIDERS.forEach(([id, out, suf]) => {
      const key = id, v = Math.round(num(key, Number($(id).min), Number($(id).max)));
      if (Number($(id).value) !== v) $(id).value = v;
      if ($(out)) $(out).textContent = `${v}${suf}`;
    });
    if ($('vizCustom').value !== c.custom) $('vizCustom').value = c.custom;
    document.querySelectorAll('#vizCard .viz-opt').forEach(row => row.classList.toggle('is-off', !c.on)); // (the options rest while it is off)
    const bars = c.style !== 'line' && c.style !== 'area';
    $('vizGapLine').classList.toggle('is-off', !c.on || !bars);
    $('vizPeaksLine').classList.toggle('is-off', !c.on || !bars);
    $('vizCustomLine').classList.toggle('is-off', !c.on || c.color !== 'custom');
    $('vizGlowLine').classList.toggle('is-off', !c.on || lite());
    const gl = $('vizGlowLine').querySelector('small');
    if (gl) gl.textContent = lite() ? 'A soft glow around what is drawn. Not available in Lite mode.' : 'A soft glow around what is drawn. Not used in Lite mode.';
  }
  function wire() {
    if (!$('vizOn')) return;
    TOGGLES.forEach(id => $(id).addEventListener('change', () => { setSetting(id, $(id).checked); showSettings(); kick(); }));
    SELECTS.forEach(id => $(id).addEventListener('change', () => { const v = $(id).value; setSetting(id, id === 'vizFps' ? Number(v) : v); showSettings(); kick(); }));
    SLIDERS.forEach(([id, out, suf]) => $(id).addEventListener('input', () => { const v = Number($(id).value); setSetting(id, v); if ($(out)) $(out).textContent = `${v}${suf}`; kick(); }));
    $('vizCustom').addEventListener('input', () => { appSettings.vizCustom = $('vizCustom').value; kick(); });
    $('vizCustom').addEventListener('change', () => setSetting('vizCustom', $('vizCustom').value));
    $('vizReset').addEventListener('click', () => { Object.keys(DEFAULTS).filter(k => k !== 'vizOn').forEach(k => setSetting(k, DEFAULTS[k])); showSettings(); kick(); });
    let modes = `${noMotion()}${lite()}`;
    new MutationObserver(() => { const now = `${noMotion()}${lite()}`; if (now === modes) return; modes = now; showSettings(); kick(); }).observe(body, { attributes: true, attributeFilter: ['class'] }); // (Reduce motion and Lite mode)
    showSettings();
  }
  window.musicViz = { refresh: () => { showSettings(); kick(); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})();
