// The Song File Hub nong index: one JSON file that lists every nong (name, artist, the song IDs it replaces, the levels it is verified for, a download link).
// This module only reads that file; main.js downloads and caches it.

const INDEX_URL = 'https://raw.githubusercontent.com/FlafyDev/auto-nong-indexes/v2/sfh-index.min.json';
const DOWNLOAD_HOST = 'api.songfilehub.com';
const MAX_RESULTS = 300;

// A link from the index is only used if it points at Song File Hub's own download host over https.
function isDownloadUrl(u) {
  try { const x = new URL(u); return x.protocol === 'https:' && x.hostname === DOWNLOAD_HOST && !x.username && !x.password; } catch { return false; }
}

function buildIndex(json) {
  if (!json || typeof json !== 'object' || !json.nongs || typeof json.nongs !== 'object') throw new Error('The nong index has an unexpected format.');
  const byKey = new Map(), bySong = new Map(), byLevel = new Map();
  const add = (map, id, key) => { let a = map.get(id); if (!a) map.set(id, a = []); a.push(key); };
  for (const group of Object.values(json.nongs)) {
    if (!group || typeof group !== 'object') continue;
    for (const [key, v] of Object.entries(group)) {
      if (!v || typeof v !== 'object' || typeof v.name !== 'string' || !isDownloadUrl(v.url)) continue;
      const songs = (Array.isArray(v.songs) ? v.songs : []).filter(Number.isInteger);
      const levels = (Array.isArray(v.verifiedLevelIDs) ? v.verifiedLevelIDs : []).filter(Number.isInteger);
      byKey.set(key, { key, name: v.name, artist: typeof v.artist === 'string' ? v.artist : '', offset: Number.isFinite(v.startOffset) ? v.startOffset : 0, url: v.url, songs, levels });
      songs.forEach(id => add(bySong, id, key));
      levels.forEach(id => add(byLevel, id, key));
    }
  }
  return { id: typeof json.id === 'string' ? json.id : '', updated: Number(json.lastUpdate) || 0, count: byKey.size, byKey, bySong, byLevel };
}

// The nongs for a song, plus any verified for this level (they may list a different song ID). Level matches come first.
function lookup(index, songId, levelId) {
  const seen = new Set(), out = [];
  const take = (keys, forLevel) => (keys || []).forEach(k => {
    if (seen.has(k)) return;
    seen.add(k);
    const e = index.byKey.get(k);
    if (e) out.push({ key: e.key, name: e.name, artist: e.artist, offset: e.offset, songs: e.songs, forLevel, forSong: e.songs.includes(songId) });
  });
  if (Number.isInteger(levelId)) take(index.byLevel.get(levelId), true);
  if (Number.isInteger(songId)) take(index.bySong.get(songId), false);
  out.sort((a, b) => (b.forLevel - a.forLevel) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return { total: out.length, entries: out.slice(0, MAX_RESULTS) };
}

module.exports = { INDEX_URL, DOWNLOAD_HOST, MAX_RESULTS, isDownloadUrl, buildIndex, lookup };
