// Settings › Installs: the Quick Launch mod card. Nothing is requested until the card is on screen.
(() => {
  const card = document.getElementById('installsCard');
  const text = card.querySelector('#modState'), bar = card.querySelector('progress');
  const btn = Object.fromEntries(['install', 'update', 'fix', 'uninstall'].map(a => [a, card.querySelector(`[data-mod="${a}"]`)]));
  let busy = false;
  const INFO = (v, verb) => `${verb} Quick Launch ${v} from github.com/FriedKemono/quicklaunch.\n\nWhat it does: opens a level or profile that is given when Geometry Dash starts.\nWhat changes: one file, local.quicklaunch.geode, in Geode’s mods folder. Save data is not touched. A replaced copy is backed up first.\n\nRisks:\n• A mod runs code inside the game.\n• A Geometry Dash or Geode update can stop it working or cause crashes until the mod is updated. Uninstall removes it.`;
  async function refresh(note) {
    const s = await window.aredl.modStatus();
    const has = !!s.installed, latest = s.latest;
    btn.install.hidden = has; btn.update.hidden = !(has && latest && !s.current); btn.fix.hidden = btn.uninstall.hidden = !has;
    for (const [a, b] of Object.entries(btn)) b.disabled = busy || !!s.blocked || (a !== 'uninstall' && !latest);
    text.textContent = note || s.blocked || (!latest ? 'The latest release could not be read from GitHub.' : !has ? `Not installed. Latest version: ${latest}.` : s.current ? `Installed and up to date (${latest}).` : `The installed file differs from the latest release (${latest}).`);
  }
  async function act(action) {
    const s = await window.aredl.modStatus();
    const remove = action === 'uninstall';
    if (busy) return;
    if (action === 'install' && s.installed) return refresh('Quick Launch is already installed. Nothing was changed.');
    if (s.blocked || (!remove && !s.latest)) return refresh();
    const verb = { install: 'Install', update: 'Update', fix: 'Fix', uninstall: 'Uninstall' }[action];
    const ok = await fx.confirm({ title: `${verb} Quick Launch?`, confirmLabel: verb, danger: remove, body: remove ? 'The mod file is removed from Geode’s mods folder. A backup copy is kept by the app.' : INFO(s.latest, action === 'fix' ? 'Downloads a fresh copy of' : `${verb}s`) });
    if (!ok || busy) return;
    busy = true; Object.values(btn).forEach(b => { b.disabled = true; });
    bar.hidden = remove; bar.value = 0; text.textContent = remove ? 'Removing…' : 'Downloading…';
    let r;
    try { r = await window.aredl.modAction(action); } catch { r = { ok: false, error: 'Something went wrong. Try again.' }; }
    busy = false; bar.hidden = true;
    refreshOpenButtons();
    await refresh(r.ok ? (remove ? 'Quick Launch is uninstalled.' : 'Done. It loads the next time Geometry Dash starts.') : r.error);
  }
  for (const [a, b] of Object.entries(btn)) b.addEventListener('click', () => act(a));
  window.aredl.onModProgress(p => { bar.value = p; });
  new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && !busy) refresh(); }).observe(card);
})();
