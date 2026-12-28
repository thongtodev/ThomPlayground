// Player-side data access. Only published, visible songs and their serving map.
import { CLOUD, request, SUPABASE_URL } from '../../infrastructure/supabase/client.js';
import { SCHEMA_VERSION } from '../../../audio-worker/chart.mjs';

export const SONG_MODE = 'verses';

const env = import.meta.env || {};
export const localLibrary = !CLOUD || env.MODE === 'music' || env.VITE_PIANO_LOCAL === 'true';
const canUseLocalPreview = env.DEV && env.VITE_PIANO_LOCAL !== 'false';

export const json = async (url) => {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw Error('Chú chưa mở được thư viện nhạc, chim cá thử lại nha!');
  return r.json().catch(() => {
    throw Error('Chú chưa mở được thư viện nhạc, chim cá thử lại nha!');
  });
};

const playable = (s) => s.visible !== false && Boolean(s.revision) && s.mode === SONG_MODE;

export async function bundledCatalog() {
  try {
    const songs = await json('/piano/catalog.json');
    if (!Array.isArray(songs)) throw Error();
    return songs.map((s) => ({ ...s, bundled: true }));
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
    if (!canUseLocalPreview) throw Error('Chú chưa tải được danh sách bài, chim cá kiểm tra mạng rồi thử lại nha!');
  }
  return (await bundledCatalog()).filter(playable);
}

async function publishedSongs() {
  const rows = [];
  for (let offset = 0; ; offset += 200) {
    const page = await request(
      '/rest/v1/piano_songs?metadata->>mode=eq.' + SONG_MODE + '&select=id,metadata,revision,published_at&order=id&limit=200&offset=' +
        offset,
    );
    rows.push(
      ...page.map((x) => ({
        ...x.metadata,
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

// MP3 bytes are kept in the browser's Cache Storage. A song id is the SHA-256
// of its MP3, so a cached file never goes stale; a new recording is a new id.
const AUDIO_CACHE = 'piano-audio-v1',
  AUDIO_CACHE_MAX = 25; // songs kept on the device

/**
 * The MP3 of a song as an ArrayBuffer: from the device cache when it was
 * played before, otherwise downloaded (onProgress(0..1) while it arrives).
 */
export async function audioBytes(song, onProgress) {
  const key = new URL('/piano-audio/' + song.id + '.mp3', location.origin).href;
  let cache = null;
  if (!song.bundled && typeof caches !== 'undefined') {
    try {
      cache = await caches.open(AUDIO_CACHE);
      const hit = await cache.match(key);
      if (hit) {
        onProgress?.(1);
        return await hit.arrayBuffer();
      }
    } catch {
      cache = null;
    }
  }
  const res = await fetch(await asset(song, 'mp3'));
  if (!res.ok) throw Error('Không tải được nhạc của bài này');
  const size = Number(res.headers.get('content-length')) || 0;
  let bytes;
  if (size && res.body && onProgress) {
    const reader = res.body.getReader(),
      out = new Uint8Array(size);
    let at = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > out.length) throw Error('Không tải được nhạc của bài này');
      out.set(value, at);
      at += value.length;
      onProgress(at / size);
    }
    bytes = out.buffer.slice(0, at);
  } else bytes = await res.arrayBuffer();
  if (cache)
    // decodeAudioData takes over the buffer it is given: the cache gets its own copy.
    cache
      .put(key, new Response(bytes.slice(0), { headers: { 'Content-Type': 'audio/mpeg' } }))
      .then(async () => {
        const keys = await cache.keys();
        for (const old of keys.slice(0, Math.max(0, keys.length - AUDIO_CACHE_MAX))) await cache.delete(old);
      })
      .catch(() => {});
  return bytes;
}

/** The two served verse charts of a song: { revision, star, crown }. */
export async function getPack(song) {
  let pack;
  if (song.bundled) pack = await json('/piano/' + song.id + '/beatmaps.json?v=' + encodeURIComponent(song.revision || ''));
  else {
    const rows = await request(
      '/rest/v1/piano_beatmaps?select=difficulty,chart&song_id=eq.' + song.id + '&revision=eq.' + song.revision + '&difficulty=in.(star,crown)',
    );
    const of = (d) => rows.find((r) => r.difficulty === d)?.chart;
    if (!of('star') || !of('crown')) throw Error('Phiên bản bài hát đã thay đổi. Vui lòng chọn lại bài.');
    pack = { schemaVersion: SCHEMA_VERSION, revision: song.revision, star: of('star'), crown: of('crown') };
  }
  for (const chart of [pack?.star, pack?.crown])
    if (chart?.schemaVersion !== SCHEMA_VERSION || chart.audioHash !== song.id)
      throw Error('Bài này đang được chú chuẩn bị lại phím, chim cá chọn bài khác nha!');
  return pack;
}
