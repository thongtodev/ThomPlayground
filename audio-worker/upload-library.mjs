// Upload the local library (public/piano) to Supabase and queue every song for the worker.
// Usage (in audio-worker/, with SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env):
//   node --env-file=.env upload-library.mjs
//   PIANO_CACHE_DIR=.cache node --env-file=.env index.mjs --drain
// Re-runnable: audio is upserted, jobs are re-queued, titles/sections come from catalog.json.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest } from './decode.mjs';

const LIBRARY = fileURLToPath(new URL('../public/piano/', import.meta.url));
const url = process.env.SUPABASE_URL?.replace(/\/$/, ''),
  key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw Error('Cần SUPABASE_URL và SUPABASE_SERVICE_ROLE_KEY trong audio-worker/.env');
if (!/^https:\/\/[\w.-]+$/.test(url)) throw Error('SUPABASE_URL chưa đúng (dạng https://xxxx.supabase.co, không có dấu < >).');
if (!/^(eyJ[\w-]+\.[\w-]+\.[\w-]+|sb_secret_[\w-]+)$/.test(key))
  throw Error('SUPABASE_SERVICE_ROLE_KEY chưa đúng: dán key thật (bắt đầu bằng eyJ… hoặc sb_secret_…), không giữ chữ mẫu trong < >.');

const headers = { apikey: key, Authorization: 'Bearer ' + key };
async function call(path, init) {
  const res = await fetch(url + path, { ...init, headers: { ...headers, ...init.headers }, signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw Error(path.split('?')[0] + ' → HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
}

const catalog = JSON.parse(await readFile(join(LIBRARY, 'catalog.json'), 'utf8'));
let done = 0;
for (const song of catalog) {
  const bytes = await readFile(join(LIBRARY, song.id, 'audio.mp3'));
  if (digest(bytes) !== song.id) throw Error('Sai mã bài: ' + song.title);
  await call('/storage/v1/object/piano-audio/' + song.id + '.mp3', {
    method: 'POST',
    headers: { 'Content-Type': 'audio/mpeg', 'x-upsert': 'true' },
    body: bytes,
  });
  await call('/rest/v1/piano_jobs?on_conflict=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({
      id: song.id,
      filename: song.title + '.mp3',
      overrides: { title: song.title, artist: song.artist, album: song.album || '', sections: song.sections || [] },
      rights: 'allowed',
      state: 'queued',
      attempts: 0,
      error: null,
      lease: null,
      expires_at: null,
      ready_at: new Date().toISOString(),
    }),
  });
  console.log(++done + '/' + catalog.length + ' ' + song.title);
}
console.log('Đã tải lên và xếp hàng ' + done + ' bài. Chạy worker để tạo phím: PIANO_CACHE_DIR=.cache node --env-file=.env index.mjs --drain');
