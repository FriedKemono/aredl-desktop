// Hover sounds (Settings › Look & feel › Sounds): a soft tick when the pointer moves onto something that can be clicked.
// It is made with the Web Audio API (no sound files). New clickable things get it by matching HOVER_SOUND_SELECTOR.
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  // Everything that reacts to the pointer: settings rows, list rows, buttons, tabs, chips, menu items, cards and level links.
  const HOVER_SOUND_SELECTOR = [
    '.setting-line', '.list-row', 'button', '.btn', '.nav-btn', '.tab-btn', '.fx-listchip', '.fx-listrow', '.palette-row', '.dd-btn', '.dd-opt',
    '.ctx-item', '.checkbox-wrap', '.notif-item', '.change-entry', '.submission-card', '.fav-card', '.theme-card', '.completed-banner',
    '.pack-chip', '.settings-section', '.settings-card > h3', 'a[data-jump]', '.pl-result', '.fx-tile', '.fx-rank-dot', '.fx-pick', '.stat-tab', 'summary', '.seek-track', '[data-lb-country]',
  ].join(',');
  let ctx = null, last = null, lastAt = 0;
  const volume = () => { const v = Number(appSettings.hoverSoundVolume); return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 30; };
  const enabled = () => appSettings.hoverSounds === true;
  function audio() {
    if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  // one short tick: a quick falling blip; rows are a little lower than buttons
  function tick(low) {
    const v = volume();
    if (!v) return;
    const a = audio();
    if (!a || a.state !== 'running') return;
    const t = a.currentTime, o = a.createOscillator(), g = a.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(low ? 520 : 780, t);
    o.frequency.exponentialRampToValueAtTime(low ? 380 : 560, t + 0.05);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, (v / 100) * 0.16), t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    o.connect(g); g.connect(a.destination);
    o.start(t); o.stop(t + 0.07);
  }
  document.addEventListener('pointerover', (e) => {
    if (!enabled() || e.pointerType === 'touch' || !document.hasFocus()) return;
    const el = e.target.closest && e.target.closest(HOVER_SOUND_SELECTOR);
    if (!el || el === last || el.disabled || el.getAttribute('aria-disabled') === 'true' || el.hidden) return;
    if (last && last.contains(el) === false && el.contains(last)) { last = el; return; } // (moving out of a child onto its parent is not a new thing)
    last = el;
    const now = performance.now();
    if (now - lastAt < 45) return;
    lastAt = now;
    tick(el.matches('.setting-line,.list-row,.notif-item,.change-entry,.submission-card,.fav-card,.theme-card,.completed-banner,.fx-tile,.settings-section'));
  }, true);
  document.addEventListener('pointerout', (e) => { if (!e.relatedTarget) last = null; }, true);
  document.addEventListener('pointerdown', () => { if (enabled()) audio(); }, true); // (the sound may only start after a click, so the first one wakes it)

  function wire() {
    const on = $('#hoverSounds'), vol = $('#hoverSoundVolume'), out = $('#hoverSoundVolumeOut'), line = $('#hoverSoundVolumeLine');
    if (!on || !vol) return;
    const show = () => {
      on.checked = enabled();
      vol.value = volume();
      if (out) out.textContent = `${volume()}%`;
      if (line) line.classList.toggle('is-off', !on.checked);
      vol.dispatchEvent(new Event('hs-refresh'));
    };
    on.addEventListener('change', () => { setSetting('hoverSounds', on.checked); show(); if (on.checked) { audio(); tick(false); } });
    vol.addEventListener('input', () => { setSetting('hoverSoundVolume', Number(vol.value)); if (out) out.textContent = `${vol.value}%`; });
    vol.addEventListener('change', () => { if (enabled()) tick(false); }); // (the volume can be heard when the slider is let go)
    window.hoverSound = { refresh: show };
    show();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})();
