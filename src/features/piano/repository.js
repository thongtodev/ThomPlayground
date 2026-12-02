// Player-side data access. Only published, visible songs and their serving map.
import { CLOUD, request, SUPABASE_URL } from '../../infrastructure/supabase/client.js';
import { SCHEMA_VERSION } from '../../../audio-worker/chart.mjs';

export const localLibrary =
  !CLOUD || import.meta.env.MODE === 'music' || import.meta.env.VITE_PIANO_LOCAL === 'true';
const canUseLocalPreview = import.meta.env.DEV && import.meta.env.VITE_PIANO_LOCAL !== 'false';

export const json = async (url) => {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw Error('Chú chưa mở được thư viện nhạc, chim cá thử lại nha!');
  return r.json();
};

const playable = (s) => s.visible !== false && Boolean(s.revision);

export async function bundledCatalog() {
  try {
    const songs = await json('/piano/catalog.json');
    if (!Array.isArray(songs)) throw Error();
    return songs.map((s) => ({ ...s, sections: s.sections || [], bundled: true }));
  } catch {
    throw Error('Không mở được thư viện nhạc đi kèm. Kiểm tra thư mục public/piano trong bản đã giải nén.');
  }
}

export async function listSongs() {
  if (localLibrary) return (await bundledCatalog()).filter(playable);
  try {
    const songs = await publishedSongs();
    if (songs.length || !canUseLocalPreview) return songs;
  } catch (e) {
    if (!canUseLocalPreview) throw Error('Không tải được danh sách bài từ Supabase. ' + e.message);
  }
  return (await bundledCatalog()).filter(playable);
}

async function publishedSongs() {
  const rows = [];
  for (let offset = 0; ; offset += 200) {
    const page = await request(
      '/rest/v1/piano_songs?metadata->>mode=eq.full-vocal&metadata->>generatorVersion=like.vocal-2*&select=id,metadata,revision,published_at&order=id&limit=200&offset=' +
        offset,
    );
    rows.push(
      ...page.map((x) => ({
        ...x.metadata,
        sections: x.metadata.sections || [],
        id: x.id,
        bundled: false,
        revision: x.revision,
        published_at: x.published_at,
      })),
    );
    if (page.length < 200) return rows;
  }
}

export async function asset(song, ext) {
  if (song.bundled) return '/piano/' + song.id + '/' + (ext === 'mp3' ? 'audio.mp3' : 'cover.jpg');
  const data = await request('/storage/v1/object/sign/piano-audio/' + song.id + '.' + ext, {
    method: 'POST',
    body: JSON.stringify({ expiresIn: 3600 }),
    extraHeaders: { 'Content-Type': 'application/json' },
  });
  return SUPABASE_URL + '/storage/v1' + data.signedURL;
}

/** The serving master map of a song (clock = start of the MP3). */
export async function getMap(song) {
  let chart;
  if (song.bundled) chart = await json('/piano/' + song.id + '/vocal.json?v=' + encodeURIComponent(song.revision || ''));
  else {
    const rows = await request(
      '/rest/v1/piano_beatmaps?select=chart&song_id=eq.' + song.id + '&revision=eq.' + song.revision + '&difficulty=eq.vocal',
    );
    if (!rows.length) throw Error('Phiên bản bài hát đã thay đổi. Vui lòng chọn lại bài.');
    chart = rows[0].chart;
  }
  if (chart?.schemaVersion !== SCHEMA_VERSION || chart.audioHash !== song.id)
    throw Error('Bài này đang được chú chuẩn bị lại phím, chim cá chọn bài khác nha!');
  return chart;
}

/** Version used to separate records: changes whenever the served map changes. */
export const recordRevision = (song, chart) => (song.bundled ? chart?.revision || song.revision : song.revision);
