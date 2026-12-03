// Admin data access for the piano library. Two back-ends with one interface:
//  * local  – the bundled library in public/piano, written by the dev/preview
//             server middleware (scripts/piano-local-admin.mjs);
//  * cloud  – Supabase tables/RPCs (migrations/1.70.28 … 1.70.30-piano-verses.sql).
// A song is served as a pack: { revision, verses, star (Verse 1), crown (Verse 2) }.
// Admin saves both charts as a draft and makes it live with publishDraft.
// The back-end follows the configuration players are using right now.
import { CLOUD, request, SUPABASE_URL } from '../../infrastructure/supabase/client.js';
import { validSession } from '../../services/adminAuthService.js';
import { localLibrary } from './repository.js';
import { finalizeChart, SCHEMA_VERSION } from '../../../audio-worker/chart.mjs';
import { validatePack } from '../../../audio-worker/verse.mjs';

const LOCAL = '/__piano-admin/';
async function local(path, { method = 'GET', body, raw, headers = {} } = {}) {
  const res = await fetch(LOCAL + path, {
    method,
    cache: 'no-store',
    headers: method === 'GET' ? {} : { 'X-Piano-Admin': '1', 'Content-Type': raw ? 'audio/mpeg' : 'application/json', ...headers },
    body: raw || (body === undefined ? undefined : JSON.stringify(body)),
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
  request('/rest/v1/rpc/' + name, {
    method: 'POST',
    token: token(),
    body: JSON.stringify(body),
    extraHeaders: { 'Content-Type': 'application/json' },
  });

export function createLocalAdmin() {
  return {
    kind: 'local',
    label: 'Thư viện đi kèm dự án (public/piano)',
    async list() {
      const { songs } = await local('library');
      return songs.map((s) => ({ ...s, bundled: true }));
    },
    async open(song) {
      const d = await local('song/' + song.id);
      return { entry: { ...d.entry, bundled: true }, published: d.published, draft: d.draft, analysis: d.analysis, job: d.job };
    },
    audioUrl: async (song) => '/piano/' + song.id + '/audio.mp3',
    saveMeta: (song, base, change) => local('song/' + song.id + '/meta', { method: 'POST', body: { base, ...change } }),
    /** base: revision of the pack the edit started from (draft, else published). */
    saveDraft: (song, base, { star, crown }) => local('song/' + song.id + '/draft', { method: 'POST', body: { base, star, crown } }),
    publishDraft: (song, draftRevision) => local('song/' + song.id + '/publish-draft', { method: 'POST', body: { draftRevision } }),
    discardDraft: (song) => local('song/' + song.id + '/discard-draft', { method: 'POST', body: {} }),
    regenerate: (song) => local('song/' + song.id + '/regenerate', { method: 'POST' }),
    upload: (file) =>
      local('upload', { method: 'POST', raw: file, headers: { 'X-Filename': encodeURIComponent(file.name) } }),
  };
}

export function createCloudAdmin() {
  const packOf = async (id, revision) => {
    if (!revision) return null;
    const rows = await request(
      '/rest/v1/piano_beatmaps?select=difficulty,chart&song_id=eq.' + id + '&revision=eq.' + revision + '&difficulty=in.(star,crown)',
      { token: token() },
    );
    const star = rows.find((r) => r.difficulty === 'star')?.chart,
      crown = rows.find((r) => r.difficulty === 'crown')?.chart;
    if (!star || !crown) return null;
    return { schemaVersion: SCHEMA_VERSION, audioHash: id, revision, verses: [[star.startMs, star.endMs], [crown.startMs, crown.endMs]], star, crown };
  };
  return {
    kind: 'cloud',
    label: 'Supabase',
    async list() {
      const rows = await rpc('piano_admin_songs', {});
      return rows.map((r) => ({
        ...r.metadata,
        id: r.id,
        revision: r.revision,
        visible: r.visible,
        manual: r.manual,
        draft: r.draft_revision,
        review: r.review || [],
        updatedAt: r.updated_at,
        jobState: r.state,
        jobError: r.error,
        rights: r.rights,
        bundled: false,
      }));
    },
    async open(song) {
      const [published, draft, job] = await Promise.all([
        packOf(song.id, song.revision),
        packOf(song.id, song.draft),
        request('/rest/v1/piano_jobs?select=analysis&id=eq.' + song.id, { token: token() }),
      ]);
      return { entry: song, published, draft, analysis: job[0]?.analysis || null };
    },
    async audioUrl(song) {
      const { signedURL } = await rpc_sign(song.id);
      return SUPABASE_URL + '/storage/v1' + signedURL;
    },
    saveMeta: (song, base, change) =>
      rpc('piano_admin_meta', { h: song.id, base, edits: pick(change, ['title', 'artist', 'album']), show: change.visible ?? null }),
    async saveDraft(song, base, { star, crown }) {
      const stamp = (c) => finalizeChart({ ...c, source: 'admin', review: { needed: false, reasons: [] } });
      const pack = { schemaVersion: SCHEMA_VERSION, audioHash: song.id, star: stamp(star), crown: stamp(crown) };
      const check = validatePack(pack, { audioHash: song.id, durationMs: song.durationMs });
      if (!check.passed) throw Error('Beatmap chưa đạt kiểm tra: ' + check.errors.join('; '));
      return rpc('piano_save_verses', { h: song.id, base, charts: [pack.star, pack.crown] });
    },
    publishDraft: (song) => rpc('piano_publish_draft', { h: song.id, d: song.draft }),
    discardDraft: (song) => rpc('piano_discard_draft', { h: song.id, d: song.draft }),
    regenerate: (song) => rpc('piano_manage', { h: song.id, action: 'retry', filename: '' }),
    upload: null, // handled by the queue panel (Storage upload + piano_manage 'queue')
  };
  function rpc_sign(id) {
    return request('/storage/v1/object/sign/piano-audio/' + id + '.mp3', {
      method: 'POST',
      token: token(),
      body: JSON.stringify({ expiresIn: 3600 }),
      extraHeaders: { 'Content-Type': 'application/json' },
    });
  }
}
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => typeof o[k] === 'string').map((k) => [k, o[k]]));

/** The library players are served right now. */
export async function servingAdmin() {
  if (localLibrary || !CLOUD) return createLocalAdmin();
  const cloud = createCloudAdmin();
  if (import.meta.env.DEV && import.meta.env.VITE_PIANO_LOCAL !== 'false') {
    // Players fall back to the bundled library while Supabase has no songs.
    try {
      const rows = await cloud.list();
      if (!rows.length) return { ...createLocalAdmin(), note: 'Supabase chưa có bài; người chơi đang dùng thư viện đi kèm.' };
    } catch {
      return { ...createLocalAdmin(), note: 'Chưa đọc được Supabase; người chơi đang dùng thư viện đi kèm.' };
    }
  }
  return cloud;
}
