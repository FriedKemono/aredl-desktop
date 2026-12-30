'use strict';
// Looks for list moves and submission results for the Discord notification rules. The first look only remembers what is there.
const fs = require('fs');
function createWatch({ file, Pure, wants, emit, changelog, levels, submissions, queue, rank, signedIn }) {
  let busy = false;
  const read = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')) || {}; } catch { return {}; } };
  async function listChanges(state) {
    for (const mode of ['classic', 'platformer']) {
      const data = await changelog(1, mode), list = Array.isArray(data) ? data : data?.data || [];
      const key = (e) => String(e.id ?? JSON.stringify(e)), old = state.changes?.[mode];
      state.changes = { ...state.changes, [mode]: list.map(key) };
      if (!old) continue;
      const fresh = list.filter(e => !old.includes(key(e))).reverse().slice(-15);
      const all = fresh.length ? await levels(mode) : [];
      for (const e of fresh) {
        const action = e.action ?? e.cause?.action, type = typeof action === 'string' ? action : action ? Object.keys(action)[0] : e.type;
        const d = (action && typeof action === 'object' ? action[type] : e) || {};
        const kind = { placed: 'placed', raised: 'raised', lowered: 'lowered', swapped: 'swapped', removed: 'removed', movedtolegacy: 'legacy' }[String(type).toLowerCase()];
        if (!kind) continue;
        const l = e.affected_level || {}, found = all.find(x => String(x.level_id) === String(l.level_id)) || l;
        const position = d.new_position ?? d.upper_position ?? found.position, oldPosition = d.old_position;
        const change = { placed: `Placed at #${position}`, raised: `Moved up from #${oldPosition} to #${position}`, lowered: `Moved down from #${oldPosition} to #${position}`, swapped: `Swapped with ${d.other_level?.name || 'another level'}`, removed: 'Removed from the list', legacy: 'Moved to the legacy list' }[kind];
        emit({ kind, mode, position, oldPosition, change, level: { ...found, name: found.name || l.name, position }, extra: { old_position: oldPosition } });
      }
    }
  }
  async function results(state) {
    const first = !state.subs;
    state.subs = state.subs || {}; state.queued = state.queued || {}; state.waiting = state.waiting || []; state.ranks = state.ranks || {};
    for (const mode of ['classic', 'platformer']) {
      const data = await submissions(mode), list = Array.isArray(data) ? data : data?.data || data?.submissions || data?.items || data?.results || [];
      for (const s of list) {
        const id = String(s.id ?? s.submission_id), status = String(s.status || 'Pending'), before = state.subs[id];
        const levelId = s.level_id ?? s.level?.level_id ?? s.affected_level?.level_id;
        const level = { level_id: levelId, name: s.level?.name || s.level_name || s.affected_level?.name };
        const event = (kind, change, extra) => ({ kind, mode, level, levelId, change, extra: { status, reason: s.reviewer_notes || '', ...extra } });
        state.subs[id] = status;
        if (Pure.isWaitingSubmission(status) && wants('subQueue')) {
          const position = Pure.queuePosition(await queue(id, mode).catch(() => null)), previous = state.queued[id];
          if (position != null) {
            state.queued[id] = position;
            if (!first) emit({ ...event('subQueue', `Now #${position} in the queue`, { queue: position }), queue: position, previousQueue: previous });
          }
        } else delete state.queued[id];
        if (first || before === status) continue;
        if (/accept|approv/i.test(status)) state.waiting.push({ id, mode, at: Date.now(), oldRank: state.ranks[mode], event: event('subAccepted', 'Your submission was accepted') });
        else if (/den|reject/i.test(status)) emit(event('subDenied', 'Your submission was denied'));
        else if (/consider/i.test(status)) emit(event('subConsideration', 'Your submission is under consideration'));
      }
    }
    if (!wants('subAccepted')) { state.waiting = []; return; }
    for (const mode of ['classic', 'platformer']) {
      const now = await rank(mode).catch(() => null);
      // the leaderboard can take a while to count a new record, so an accepted one is held until the rank moves (30 minutes at most)
      const held = state.waiting.filter(w => w.mode === mode).filter((w) => {
        if (now != null && now === w.oldRank && Date.now() - w.at < 30 * 60 * 1000) return true;
        emit({ ...w.event, extra: { ...w.event.extra, old_rank: w.oldRank, rank: now } });
        return false;
      });
      state.waiting = [...state.waiting.filter(w => w.mode !== mode), ...held];
      if (!held.length && now != null) state.ranks[mode] = now;
    }
  }
  async function tick() {
    if (busy) return;
    busy = true;
    const state = read();
    try {
      if (['placed', 'raised', 'lowered', 'swapped', 'removed', 'legacy'].some(wants)) await listChanges(state); else delete state.changes;
      if (signedIn() && ['subAccepted', 'subDenied', 'subConsideration', 'subQueue'].some(wants)) await results(state); else delete state.subs;
    } catch (err) {
      console.warn('Discord notification check failed:', err && err.message);
    } finally {
      try { fs.writeFileSync(file(), JSON.stringify(state)); } catch { /* tried again next time */ }
      busy = false;
    }
  }
  return { tick };
}
module.exports = { createWatch };
