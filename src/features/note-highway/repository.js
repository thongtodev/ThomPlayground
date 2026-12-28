// Player-side data for Note Highway.
// Songs, covers and MP3 bytes come from the Piano Tiles song library
// (features/piano/repository.js): the same list, the same signed Storage URLs and
// the same on-device audio cache, so an MP3 is never stored or downloaded twice.
// Charts are Note Highway's own, and a song is hidden from players until Admin publishes one:
//   * cloud: the published row of note_highway_charts (migrations/1.71.0-note-highway.sql);
//   * bundled library (public/piano): the version Admin published locally (public/piano/<id>/note-highway.json).
import { CLOUD, request } from '../../infrastructure/supabase/client.js';
import { listSongs as listLibrary, asset, audioBytes, localLibrary } from '../piano/repository.js';
import { validateChart } from './chart.js';
import { HISTORY_KEY, RULES } from './config.js';

export { asset, audioBytes, localLibrary };

const NOT_LIVE = 'Bài này chưa lên sân khấu, chim cá chọn bài khác nha!';
// Errors whose message is written for players (the game shows it as is; others get a plain line).
const forPlayers = (message) => Object.assign(Error(message), { forPlayers: true });

/** The songs players can pick: only those with a published chart. */
export async function listSongs() {
  return (await librarySongs()).filter((s) => s.nh);
}

/** The shared song library, each song marked with its published Note Highway chart (or none). */
async function librarySongs() {
  const songs = await listLibrary();
  const bundled = songs.filter((s) => s.bundled);
  const live = bundled.length ? await publishedLocal(bundled) : new Map();
  const local = (s) => ({ ...s, nh: live.has(s.id) ? { local: true, version: live.get(s.id) } : null });
  if (songs.every((s) => s.bundled) || !CLOUD) return songs.map(local);
  const rows = await publishedCharts();
  const bySong = new Map(rows.map((r) => [r.song_id, r]));
  return songs.map((s) =>
    s.bundled
      ? local(s)
      : bySong.has(s.id)
        ? {
            ...s,
            nh: {
              chartId: bySong.get(s.id).chart_id,
              version: bySong.get(s.id).chart_version,
              notes: bySong.get(s.id).total_notes,
              difficulty: Number(bySong.get(s.id).difficulty_score),
            },
          }
        : { ...s, nh: null },
  );
}

/**
 * Bundled songs with a published version: songId → version. Read from the dev/preview Admin server
 * in one call; a plain static build reads each song's note-highway.json instead.
 */
async function publishedLocal(songs) {
  const out = new Map();
  try {
    const res = await fetch('/__note-highway-admin/summary', { cache: 'no-store' });
    if (res.ok) {
      for (const r of (await res.json()).rows || []) if (r.status === 'published') out.set(r.song, r.version);
      return out;
    }
  } catch {}
  await Promise.all(
    songs.map(async (s) => {
      const store = await localStore(s.id);
      const v = store?.versions?.find((x) => x.status === 'published');
      if (v) out.set(s.id, v.version);
    }),
  );
  return out;
}

/**
 * A bundled song's chart versions. The dev/preview Admin server first: it reads the file as saved now
 * (the dev server does not serve a public file written after it started); then the static file.
 */
async function localStore(id) {
  for (const url of ['/__note-highway-admin/song/' + id, '/piano/' + id + '/note-highway.json']) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (res.ok && (res.headers.get('content-type') || '').includes('json')) return await res.json();
    } catch {}
  }
  return null;
}

/** Published charts; none while the Note Highway tables are not set up yet (migration 1.71.0 not run). */
async function publishedCharts() {
  try {
    return await request(
      '/rest/v1/note_highway_charts?status=eq.published&select=chart_id,song_id,chart_version,total_notes,difficulty_score,max_score&limit=1000',
    );
  } catch (e) {
    console.warn('Note Highway: chưa đọc được bản đồ đã phát hành.', e.message);
    return [];
  }
}

/** The published chart of a song: { chart, chartId, version, source }. */
export async function getChart(song) {
  if (song.bundled) {
    const store = await localStore(song.id);
    const live = store?.versions?.find((v) => v.status === 'published');
    if (!live?.chart) throw forPlayers(NOT_LIVE);
    return { chart: live.chart, chartId: 'local-' + song.id + '-v' + live.version, version: live.version, source: 'published' };
  }
  const rows = await request('/rest/v1/note_highway_charts?status=eq.published&song_id=eq.' + song.id + '&select=chart_id,chart_version,chart&limit=1');
  if (!rows.length) throw forPlayers(NOT_LIVE);
  return { chart: rows[0].chart, chartId: rows[0].chart_id, version: rows[0].chart_version, source: 'published' };
}

/** A chart must match the decoded MP3 before it can be played. */
export function checkPlayable(chart, song, durationMs) {
  const v = validateChart(chart, { audioHash: song.id, durationMs });
  if (!v.passed) {
    console.warn('Note Highway: chart does not match the audio', v.errors);
    throw forPlayers('Bản đồ của bài này chưa khớp với nhạc. Chim cá báo Admin tạo lại giúp chú nha!');
  }
  return v;
}

const read = (key, initial) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? initial;
  } catch {
    return initial;
  }
};
export const readHistory = () => read(HISTORY_KEY, []).filter((r) => r.rules === RULES);
export function saveHistory(entry) {
  const next = [entry, ...readHistory()].slice(0, 1000);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {}
  return next;
}
/** The run with the best accuracy (and so the best rank): the Fever bonus can make a lower rank score more. */
export function bestRun(history, songId, chartId = null) {
  let best = null;
  for (const r of history)
    if (r.id === songId && (!chartId || r.chartId === chartId) && (!best || r.accuracy > best.accuracy || (r.accuracy === best.accuracy && r.score > best.score))) best = r;
  return best;
}
/** Best run of a song on one chart (or across its charts when chartId is null). */
export function bestRecord(history, songId, chartId = null) {
  let best = null;
  for (const r of history) if (r.id === songId && (!chartId || r.chartId === chartId) && (!best || r.score > best.score)) best = r;
  return best;
}
