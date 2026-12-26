'use strict';
// What the Discord bot asks the window for: stats from the personal list, and the app's own export cards as PNGs.
(() => {
  async function make({ kind, mode, target: id, year, name, fav, list }) {
    if (kind === 'stats') return { stats: await fx.botStats(mode) };
    if (kind === 'mark') {
      await ensureLevels(mode); await loadFavourites();
      const level = levelsOf(mode).find(l => String(l.level_id) === String(id));
      if (!level) return { error: 'That level isn’t on the list.' };
      const saved = () => state.favourites.find(f => String(f.level_id) === String(id));
      if (fav) {
        if ((fav === 'none') === !!saved()) await toggleFavourite(level);
        if (fav !== 'none') await setFavLabel(id, fav);
      }
      const target = list && fx.lists.find(l => l.id === list);
      if (target) await fx.toggleInList(target, level);
      if (name) await fx.newList(name.slice(0, 60), level);
      return { mark: { fav: saved() ? saved().label || 'favourited' : 'none', lists: fx.lists.map(l => ({ id: l.id, name: l.name, has: l.items.some(x => String(x.level_id) === String(id)) })) } };
    }
    let open;
    if (kind === 'level') {
      await ensureLevels(mode);
      const level = levelsOf(mode).find(l => String(l.level_id) === String(id));
      if (!level) return { error: 'That level isn’t on the list.' };
      open = () => fx.openLevelCard(level);
    } else if (kind === 'recap') {
      open = () => fx.botStats(mode, true, year);
    } else if (kind === 'list') {
      await loadFavourites();
      const list = name ? fx.lists.find(l => l.name.toLowerCase() === name.toLowerCase()) : { name: 'Favourites', items: state.favourites, fav: true };
      if (!list || !list.items.length) return { error: list ? 'That list is empty.' : 'There is no list with that name.' };
      open = () => fx.openListCard(list);
    } else {
      await ensureLevels(mode);
      const data = id ? await window.aredl.getProfile(id, mode) : await window.aredl.getMyProfile(mode);
      if (!data || !(data.username || data.global_name)) return { error: id ? 'No player was found with that ID.' : 'Sign in to the app to make your own profile card.' };
      const keep = [state.profileInfo, state.profileRecordVideos];
      const mine = !id ? levelsOf(mode).filter(l => modeStore[mode].completedIds.has(String(l.level_id))).sort((a, b) => a.position - b.position) : [];
      const info = { data, isMe: !id, mode, completed: mine.length ? mine : extractOtherCompletedLevels(data), created: levelsOf(mode).filter(l => String(l.publisher_id) === String(data.id)), packs: Array.isArray(data.packs) ? data.packs : [] };
      open = async () => { state.profileInfo = info; try { await fx.openProfileCard(); } finally { [state.profileInfo, state.profileRecordVideos] = keep; } };
    }
    return (await fx.botCard(open)) || { error: kind === 'recap' ? 'There are no dated completions for that year.' : 'The image couldn’t be made.' };
  }
  let chain = Promise.resolve(); // one at a time: making a card borrows parts of the window's state
  window.aredl.onBotMake((p) => {
    chain = chain.then(async () => {
      let out;
      try { out = await make(p); } catch { out = { error: 'The app couldn’t make that.' }; }
      window.aredl.botFollowed({ id: p.id, ...out, request: undefined });
    });
  });
})();
