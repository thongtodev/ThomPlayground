// Player-side data for Note Highway.
// Songs, covers and MP3 bytes come from the Piano Tiles song library
// (features/piano/repository.js): the same list, the same signed Storage URLs and
// the same on-device audio cache, so an MP3 is never stored or downloaded twice.
// Charts are Note Highway's own:
//   * cloud: the published row of note_highway_charts (migrations/1.71.0-note-highway.sql);
//   * bundled library (public/piano): the chart Admin published locally
//     (public/piano/<id>/note-highway.json), else one generated on the spot from
//     the song's analysis.json, the same generator Admin uses.
import { CLOUD, request } from '../../infrastructure/supabase/client.js';
import { listSongs as listLibrary, asset, audioBytes, json, localLibrary } from '../piano/repository.js';
import { generateChart } from './generator.js';
import { validateChart } from './chart.js';
import { HISTORY_KEY, RULES } from './config.js';

export { asset, audioBytes, localLibrary };

// Dev only (same switch as Piano Tiles' local preview): a cloud song whose analysis is also in
// the bundled library can be tried with a chart generated on the spot. It never reaches rankings.
const canUseLocalPreview = import.meta.env.DEV && import.meta.env.VITE_PIANO_LOCAL !== 'false';

/** The songs players can pick: the shared library, only the ones with a chart to play (hidden songs are left out). */
export async function listSongs() {
  return (await librarySongs()).filter((s) => s.nh);
}

/** The shared song library, each song marked with its Note Highway chart summary (or none). */
async function librarySongs() {
  const songs = await listLibrary();
  const hidden = await hiddenLocal();
  const local = (s) => ({ ...s, nh: hidden.has(s.id) ? null : { local: true } });
  if (songs.every((s) => s.bundled) || !CLOUD) return songs.map(local);
  const rows = await publishedCharts();
  const bySong = new Map(rows.map((r) => [r.song_id, r]));
  const preview = canUseLocalPreview ? new Set((await json('/piano/catalog.json').catch(() => [])).map((s) => s.id)) : new Set();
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
        : preview.has(s.id)
          ? { ...s, nh: { preview: true } }
          : { ...s, nh: null },
  );
}

/**
 * Bundled songs Admin hid (they had a published version, none is published now).
 * Read from the dev/preview Admin server; a plain static build has none.
 */
async function hiddenLocal() {
  try {
    const res = await fetch('/__note-highway-admin/summary', { cache: 'no-store' });
    if (!res.ok) return new Set();
    const by = new Map();
    for (const r of (await res.json()).rows || []) {
      const s = by.get(r.song) || { live: false, was: false };
      if (r.status === 'published') s.live = true;
      if (r.publishedAt) s.was = true;
      by.set(r.song, s);
    }
    return new Set([...by].filter(([, s]) => s.was && !s.live).map(([id]) => id));
  } catch {
    return new Set();
  }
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

/** The chart to play for a song: { chart, chartId, version, source }. */
export async function getChart(song) {
  if (song.bundled || song.nh?.preview) {
    const store = await json('/piano/' + song.id + '/note-highway.json').catch(() => null);
    const live = store?.versions?.find((v) => v.status === 'published');
    const source = song.bundled ? 'published' : 'preview';
    if (live?.chart) return { chart: live.chart, chartId: 'local-' + song.id + '-v' + live.version, version: live.version, source };
    const analysis = await json('/piano/' + song.id + '/analysis.json');
    const { chart } = generateChart(analysis);
    return { chart, chartId: 'local-' + song.id + '-' + chart.revision, version: 0, source: song.bundled ? 'generated' : 'preview' };
  }
  const rows = await request('/rest/v1/note_highway_charts?status=eq.published&song_id=eq.' + song.id + '&select=chart_id,chart_version,chart&limit=1');
  if (!rows.length) throw Error('Bài này chưa lên sân khấu, chim cá chọn bài khác nha!');
  return { chart: rows[0].chart, chartId: rows[0].chart_id, version: rows[0].chart_version, source: 'published' };
}

/** A chart must match the decoded MP3 before it can be played. */
export function checkPlayable(chart, song, durationMs) {
  const v = validateChart(chart, { audioHash: song.id, durationMs });
  if (!v.passed) throw Error('Bản đồ của bài này chưa khớp với nhạc (' + v.errors[0] + '). Báo Admin tạo lại giúp chú nha!');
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
/** Best run of a song on one chart (or across its charts when chartId is null). */
export function bestRecord(history, songId, chartId = null) {
  let best = null;
  for (const r of history) if (r.id === songId && (!chartId || r.chartId === chartId) && (!best || r.score > best.score)) best = r;
  return best;
}
