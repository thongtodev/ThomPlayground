// Supabase queue worker: claims a job, downloads the stored MP3, analyses the
// vocals and generates Verse 1 (Star) and Verse 2 (Crown) beatmaps (generator
// verse-3.x), then publishes them, or hands them to Admin review when they fail
// the automatic checks. Needs only Node.js 22 plus the
// models (node audio-worker/fetch-models.mjs). The service-role key stays here.
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { setTimeout as sleep } from 'node:timers/promises';
import { digest } from './decode.mjs';

if (!isMainThread) {
  const { processMp3 } = await import('./pipeline.mjs');
  try {
    parentPort.postMessage({ stage: 'generating' });
    const r = await processMp3(await readFile(workerData.path), { expectId: workerData.h, cacheDir: workerData.cacheDir, verses: workerData.verses });
    parentPort.postMessage({ stage: 'validating' });
    parentPort.postMessage({ result: r });
  } catch (e) {
    parentPort.postMessage({ error: e.message });
  }
} else {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, ''),
    key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw Error('Missing worker environment (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)');
  if (/[^\x21-\x7e]/.test(url + key)) throw Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY still hold placeholder text: paste the real values.');
  async function api(path, body, method, contentType) {
    const res = await fetch(url + path, {
      method: method || (body ? 'POST' : 'GET'),
      headers: {
        apikey: key,
        Authorization: 'Bearer ' + key,
        'Content-Type': contentType || 'application/json',
        ...(contentType ? { 'x-upsert': 'true' } : {}),
      },
      body: contentType ? body : body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) throw Error('HTTP ' + res.status + ' ' + (await res.text()).slice(0, 180));
    return res;
  }
  const rpc = async (name, body) =>
    (await api('/rest/v1/rpc/piano_' + name, body)).text().then((t) => (t ? JSON.parse(t) : null));
  // Progress on the console: one line per stage, one result line per song.
  const stamp = () => new Date().toLocaleTimeString('vi-VN', { hour12: false });
  const say = (text) => console.log('[' + stamp() + '] ' + text);
  const secs = (from) => Math.round((Date.now() - from) / 1000) + ' s';
  const STAGES = { generating: 'đang phân tích giọng hát và tạo beatmap…', validating: 'đang kiểm tra và xuất bản…' };
  const tally = { published: 0, review: 0, failed: 0, retry: 0 };
  async function queued() {
    try {
      return (await (await api('/rest/v1/piano_jobs?select=id&state=eq.queued')).json()).length;
    } catch {
      return null;
    }
  }
  async function work(job, n) {
    const h = job.id,
      t = job.lease,
      began = Date.now(),
      name = (job.filename || h.slice(0, 12)).replace(/_spotdown.*|\.mp3$/gi, ''),
      tag = '[' + n + (total ? '/' + total : '') + '] ' + name,
      dir = await mkdtemp(join(tmpdir(), 'piano-')),
      path = join(dir, 'input.mp3');
    say(tag + ' · đang tải MP3…');
    let worker,
      permanent = false;
    const step = async (stage, detail) => {
      if (!(await rpc('step', { h, t, stage, detail }))) throw Error('Lease expired');
    };
    const heartbeat = setInterval(() => step('heartbeat').catch(() => worker?.terminate()), 20000);
    try {
      const bytes = Buffer.from(await (await api('/storage/v1/object/authenticated/piano-audio/' + h + '.mp3')).arrayBuffer());
      if (digest(bytes) !== h) {
        permanent = true;
        throw Error('Hash mismatch');
      }
      await writeFile(path, bytes);
      // Segments an Admin chose stay where they are when the audio is analysed again.
      const verses = Array.isArray(job.overrides?.verses) ? job.overrides.verses : null;
      worker = new Worker(new URL(import.meta.url), { workerData: { path, h, cacheDir: process.env.PIANO_CACHE_DIR, verses } });
      const result = await new Promise((resolve, reject) => {
        let order = Promise.resolve();
        worker.on('message', (m) => {
          order = order
            .then(() => (m.stage ? (say(tag + ' · ' + STAGES[m.stage]), step(m.stage)) : m.error ? ((permanent = true), reject(Error(m.error))) : resolve(m.result)))
            .catch(reject);
        });
        worker.on('error', (e) => {
          permanent = true;
          reject(e);
        });
        worker.on('exit', (code) => code && reject(Error('Worker stopped')));
      });
      const { pack, analysis, quality, tags } = result;
      const meta = {
        mode: 'verses',
        id: h,
        title: tags.title || job.filename.replace(/_spotdown.*|\.mp3$/gi, ''),
        artist: tags.artist || 'JGKiD',
        album: tags.album || '',
        cover: Boolean(tags.cover),
        durationMs: analysis.durationMs,
        bpm: analysis.bpm,
        generatorVersion: pack?.star.generatorVersion || 'verse-3',
      };
      const charts = pack ? [pack.star, pack.crown] : [];
      if (tags.cover) await api('/storage/v1/object/piano-audio/' + h + '.jpg', Buffer.from(tags.cover.bytes), 'POST', tags.cover.mime || 'image/jpeg');
      if (!quality.passed || !pack) {
        await rpc('reject_verses', { h, t, meta, charts, quality, analysis });
        tally.review++;
        say(tag + ' · ⚠ cần Admin rà soát (' + secs(began) + '): ' + (quality.reasons || quality.errors || []).join('; '));
        return;
      }
      await rpc('publish_verses', { h, t, meta, charts, quality, analysis });
      tally.published++;
      say(tag + ' · ✓ đã xuất bản (' + secs(began) + ') · Star ' + pack.star.notes.length + ' phím · Crown ' + pack.crown.notes.length + ' phím' +
        (quality.warnings?.length ? ' · lưu ý: ' + quality.warnings.join('; ') : ''));
    } catch (e) {
      tally[permanent ? 'failed' : 'retry']++;
      say(tag + ' · ✗ ' + (permanent ? 'lỗi' : 'lỗi, sẽ thử lại') + ': ' + e.message);
      await step(permanent ? 'failed' : 'retry', e.message).catch(() => {});
    } finally {
      clearInterval(heartbeat);
      await worker?.terminate();
      await rm(dir, { recursive: true, force: true });
    }
  }
  // --once: one job then exit. --drain: work until the queue is empty, then exit.
  const once = process.argv.includes('--once'),
    drain = process.argv.includes('--drain');
  const total = await queued();
  say('Worker Piano đã chạy · ' + (total == null ? '' : total + ' bài trong hàng đợi · ') + (drain ? 'tự dừng khi hết hàng đợi' : once ? 'xử lý 1 bài' : 'chờ bài mới (Ctrl+C để dừng)'));
  let n = 0,
    idle = false;
  do {
    try {
      const [job] = await rpc('claim', {});
      if (job) {
        idle = false;
        await work(job, ++n);
        continue;
      }
    } catch (e) {
      if (once) throw e;
      say('✗ Không lấy được việc từ Supabase: ' + e.message);
    }
    if (drain) break;
    if (!once && !idle) {
      idle = true;
      say('Hàng đợi trống, đang chờ bài mới…');
    }
    if (!once) await sleep(4000);
  } while (!once);
  say(
    'Xong ' + n + ' bài · ' + tally.published + ' xuất bản · ' + tally.review + ' cần rà soát · ' + tally.failed + ' lỗi' +
      (tally.retry ? ' · ' + tally.retry + ' sẽ thử lại' : ''),
  );
}
