// Admin data access for Note Highway charts. Songs, analysis and MP3 come from the
// Piano Tiles admin back-end (servingAdmin: the library players are served now);
// chart versions are Note Highway's own:
//  * local – public/piano/<id>/note-highway.json via scripts/note-highway-local-admin.mjs;
//  * cloud – note_highway_charts + note_highway_save / note_highway_publish (migrations/1.71.0-note-highway.sql).
// A version: { version, status: draft|published|archived, chart, difficulty, createdAt, publishedAt, chartId? }.
// Every song starts hidden; players see it only while one version is published (local and cloud alike).
// Hiding unpublishes (versions are kept); showing publishes a version again.
import { request } from '../../infrastructure/supabase/client.js';
import { validSession } from '../../services/adminAuthService.js';
import { servingAdmin } from '../piano/adminRepository.js';
import { finalizeChart, validateChart } from './chart.js';

const LOCAL = '/__note-highway-admin/song/';
async function local(path, body) {
  const res = await fetch(LOCAL + path, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    headers: body ? { 'X-Piano-Admin': '1', 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(Error(data.error || 'Lỗi máy chủ local (' + res.status + ')'), { status: res.status });
  return data;
}

function token() {
  const t = validSession()?.access_token;
  if (!t) throw Error('Vui lòng đăng nhập Admin');
  return t;
}
const rpc = (name, body) =>
  request('/rest/v1/rpc/' + name, { method: 'POST', token: token(), body: JSON.stringify(body), extraHeaders: { 'Content-Type': 'application/json' } });

/** Shown to players only while a version is published. */
const isShown = (s) => Boolean(s?.published);

/** rows [{ song, version, status, publishedAt }] → { songId: { versions, published, lastPublished } } */
function summarize(rows) {
  const out = {};
  for (const r of rows) {
    const s = (out[r.song] ||= { versions: 0, published: null, lastPublished: null, lastAt: 0 });
    s.versions++;
    if (r.status === 'published') s.published = r.version;
    const at = r.publishedAt ? Number(r.publishedAt) || Date.parse(r.publishedAt) : 0;
    if (at > s.lastAt) Object.assign(s, { lastAt: at, lastPublished: r.version });
  }
  return out;
}

function localCharts() {
  return {
    isShown,
    async summary() {
      const res = await fetch('/__note-highway-admin/summary', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw Error(data.error || 'Lỗi máy chủ local (' + res.status + ')');
      return summarize(data.rows || []);
    },
    async versions(song) {
      return (await local(song.id)).versions || [];
    },
    async save(song, versions, chart, difficulty) {
      const out = await local(song.id + '/save', { base: versions.length, chart, difficulty });
      return out.version;
    },
    publish: (song, versions, v) => local(song.id + '/publish', { base: versions.length, version: v.version }),
    unpublish: (song, versions) => local(song.id + '/unpublish', { base: versions.length }),
    hide: (song, versions) => local(song.id + '/unpublish', { base: versions.length }),
  };
}

function cloudCharts() {
  return {
    isShown,
    async summary() {
      const rows = await request('/rest/v1/note_highway_charts?select=song_id,chart_version,status,published_at&limit=10000', { token: token() });
      return summarize(rows.map((r) => ({ song: r.song_id, version: r.chart_version, status: r.status, publishedAt: r.published_at })));
    },
    async versions(song) {
      const rows = await request(
        '/rest/v1/note_highway_charts?select=chart_id,chart_version,status,chart,difficulty_score,created_at,published_at&song_id=eq.' +
          song.id +
          '&order=chart_version',
        { token: token() },
      );
      return rows.map((r) => ({
        chartId: r.chart_id,
        version: r.chart_version,
        status: r.status,
        chart: r.chart,
        difficulty: Number(r.difficulty_score),
        createdAt: Date.parse(r.created_at),
        publishedAt: r.published_at ? Date.parse(r.published_at) : null,
      }));
    },
    async save(song, versions, chart, difficulty) {
      const out = await rpc('note_highway_save', { h: song.id, c: chart, difficulty });
      return out.version;
    },
    publish: (song, versions, v) => rpc('note_highway_publish', { c: v.chartId }),
    unpublish: (song) => rpc('note_highway_unpublish', { h: song.id }),
    hide: (song) => rpc('note_highway_unpublish', { h: song.id }),
  };
}

/** { songs (Piano admin back-end), charts (Note Highway versions), kind, label, note } */
export async function noteHighwayAdmin() {
  const songs = await servingAdmin();
  return { songs, charts: songs.kind === 'cloud' ? cloudCharts() : localCharts(), kind: songs.kind, label: songs.label, note: songs.note };
}

/** Stamp and check a chart before it is saved. Throws with the validator's reasons. */
export function prepareForSave(chart, song) {
  const next = finalizeChart({ ...chart, source: 'admin', review: { needed: false, reasons: [] } });
  const check = validateChart(next, { audioHash: song.id, durationMs: song.durationMs });
  if (!check.passed) throw Error('Bản đồ chưa đạt kiểm tra: ' + check.errors.join('; '));
  return next;
}
