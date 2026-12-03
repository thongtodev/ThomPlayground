// Vite dev/preview middleware: durable Admin edits for the bundled piano
// library (public/piano). Changes are written to disk, so they survive reloads
// and are seen by every browser that opens this dev server.
//
// Safety: only requests from this machine (loopback) are accepted unless
// PIANO_ADMIN_LAN=1, and every write needs the X-Piano-Admin header (forces a
// CORS preflight, so other sites cannot post here). Optimistic concurrency:
// each write names the version it was based on; a stale write gets HTTP 409.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Worker } from 'node:worker_threads';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateChart, finalizeChart, SCHEMA_VERSION } from '../audio-worker/chart.mjs';
import { validateSections } from '../src/features/piano/sections.js';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
// Loaded at run time from disk: Vite bundles this config, and the worker's own
// packages (mpg123-decoder, onnxruntime-web) live only in audio-worker/node_modules.
const workerModule = (name) => import(pathToFileURL(path.join(ROOT, 'audio-worker', name)).href);
const LIB = path.join(ROOT, 'public', 'piano');
const CACHE = path.join(ROOT, 'audio-worker', '.cache');
const PREFIX = '/__piano-admin/';
let queue = Promise.resolve();
const serial = (fn) => (queue = queue.then(fn, fn));
const jobs = new Map(); // id -> { state, started, error }

const readJson = (f, d = null) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return d;
  }
};
const writeJson = (f, data) => {
  const tmp = f + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, f);
};
const catalogFile = () => path.join(LIB, 'catalog.json');
const loadCatalog = () => readJson(catalogFile(), []);
function updateEntry(id, change) {
  const list = loadCatalog(),
    i = list.findIndex((s) => s.id === id);
  if (i < 0) throw httpError(404, 'Không tìm thấy bài');
  list[i] = { ...list[i], ...change, updatedAt: Date.now() };
  writeJson(catalogFile(), list);
  return list[i];
}
function httpError(status, message) {
  return Object.assign(Error(message), { status });
}
const validId = (id) => /^[0-9a-f]{64}$/.test(id);
const songDir = (id) => {
  if (!validId(id)) throw httpError(400, 'ID bài không hợp lệ');
  return path.join(LIB, id);
};

function body(req, limit = 2e6) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(httpError(413, 'Dữ liệu quá lớn'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function runGenerator(file) {
  return new Promise((resolve, reject) => {
    const w = new Worker(path.join(ROOT, 'audio-worker', 'import.mjs'), { workerData: { file, cacheDir: CACHE } });
    w.once('message', (m) => (m.error ? reject(Error(m.error)) : resolve(m)));
    w.once('error', reject);
    w.once('exit', (code) => code && reject(Error('Bộ sinh dừng với mã ' + code)));
  });
}

async function regenerate(id, file, entryOverride) {
  const { applyResult } = await workerModule('import.mjs');
  jobs.set(id, { state: 'running', started: Date.now() });
  try {
    const result = await runGenerator(file);
    return await serial(() => {
      const list = loadCatalog(),
        entry = entryOverride ?? list.find((s) => s.id === result.id);
      const { entry: next, status } = applyResult(LIB, entry, result, file);
      const i = list.findIndex((s) => s.id === next.id);
      next.updatedAt = Date.now();
      if (i < 0) list.push(next);
      else list[i] = next;
      writeJson(catalogFile(), list);
      jobs.set(result.id, { state: 'done', status, finished: Date.now() });
      return { status, entry: next, quality: result.quality };
    });
  } catch (e) {
    jobs.set(id, { state: 'failed', error: e.message, finished: Date.now() });
    throw e;
  }
}

async function handle(req, res, url) {
  const parts = url.pathname.slice(PREFIX.length).split('/').filter(Boolean),
    send = (status, data) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(data));
    };
  if (parts[0] === 'library' && req.method === 'GET') {
    return send(200, { songs: loadCatalog(), jobs: Object.fromEntries(jobs) });
  }
  if (parts[0] === 'song' && parts[1] && req.method === 'GET') {
    const dir = songDir(parts[1]),
      entry = loadCatalog().find((s) => s.id === parts[1]);
    if (!entry) throw httpError(404, 'Không tìm thấy bài');
    return send(200, {
      entry,
      published: readJson(path.join(dir, 'vocal.json')),
      draft: readJson(path.join(dir, 'draft.json')),
      job: jobs.get(parts[1]) || null,
    });
  }
  if (req.method !== 'POST') throw httpError(405, 'Phương thức không hỗ trợ');
  if (parts[0] === 'upload') {
    const bytes = await body(req, 60 * 1024 * 1024);
    if (bytes.length < 1000) throw httpError(400, 'Cần tệp MP3');
    const tmp = path.join(os.tmpdir(), 'piano-upload-' + Date.now() + '.mp3');
    fs.writeFileSync(tmp, bytes);
    const name = decodeURIComponent(String(req.headers['x-filename'] || 'upload.mp3'));
    try {
      const { digest } = await workerModule('decode.mjs');
      const id = digest(bytes);
      if (loadCatalog().some((s) => s.id === id)) throw httpError(409, 'Bài này đã có trong thư viện');
      const r = await regenerate(id, tmp, { title: name.replace(/\.mp3$/i, ''), visible: true });
      return send(200, r);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
  const id = parts[1],
    dir = songDir(id),
    data = parts[2] === 'regenerate' ? {} : JSON.parse((await body(req)).toString('utf8') || '{}');
  if (parts[0] !== 'song') throw httpError(404, 'Không có API này');
  switch (parts[2]) {
    case 'meta':
      return send(
        200,
        await serial(() => {
          const entry = loadCatalog().find((s) => s.id === id);
          if (!entry) throw httpError(404, 'Không tìm thấy bài');
          if ((entry.updatedAt || 0) !== data.base) throw httpError(409, 'Bài vừa được sửa ở phiên khác. Tải lại để xem bản mới.');
          const change = {};
          for (const k of ['title', 'artist', 'album']) {
            if (typeof data[k] !== 'string') continue;
            const v = data[k].trim();
            if ((k !== 'album' && !v) || v.length > 300) throw httpError(400, 'Tên bài/nghệ sĩ cần 1–300 ký tự');
            change[k] = v;
          }
          if (typeof data.visible === 'boolean') {
            if (data.visible && !entry.revision) throw httpError(400, 'Bài chưa có beatmap đạt kiểm tra nên chưa thể hiện.');
            change.visible = data.visible;
          }
          return { entry: updateEntry(id, change) };
        }),
      );
    case 'sections':
      return send(
        200,
        await serial(() => {
          const entry = loadCatalog().find((s) => s.id === id);
          if ((entry?.updatedAt || 0) !== data.base) throw httpError(409, 'Bài vừa được sửa ở phiên khác. Tải lại để xem bản mới.');
          const chart = readJson(path.join(dir, 'vocal.json'));
          if (!chart) throw httpError(400, 'Bài chưa có beatmap đang phục vụ');
          let sections;
          try {
            sections = validateSections(Array.isArray(data.sections) ? data.sections : [], chart);
          } catch (e) {
            throw httpError(400, e.message);
          }
          return { entry: updateEntry(id, { sections }) };
        }),
      );
    case 'chart':
      return send(
        200,
        await serial(() => {
          const entry = loadCatalog().find((s) => s.id === id),
            current = readJson(path.join(dir, 'vocal.json')),
            base = data.from === 'draft' ? readJson(path.join(dir, 'draft.json')) : current;
          if (!entry) throw httpError(404, 'Không tìm thấy bài');
          if ((base?.revision || null) !== (data.baseRevision || null))
            throw httpError(409, 'Beatmap vừa được thay đổi ở phiên khác. Tải lại để xem bản mới.');
          const durationMs = (current || base)?.durationMs;
          const chart = finalizeChart({
            ...data.chart,
            schemaVersion: SCHEMA_VERSION,
            songId: id,
            audioHash: id,
            durationMs,
            source: 'admin',
            review: { needed: false, reasons: [] },
          });
          delete chart.quality;
          const quality = validateChart(chart, { audioHash: id, durationMs });
          if (!quality.passed) throw httpError(400, 'Beatmap chưa đạt kiểm tra: ' + quality.errors.join('; '));
          writeJson(path.join(dir, 'vocal.json'), chart);
          if (data.from === 'draft') fs.rmSync(path.join(dir, 'draft.json'), { force: true });
          const sections = (entry.sections || []).filter((s) => {
            try {
              validateSections([s], chart);
              return true;
            } catch {
              return false;
            }
          });
          return {
            entry: updateEntry(id, {
              revision: chart.revision,
              manual: true,
              review: [],
              draft: fs.existsSync(path.join(dir, 'draft.json')) ? entry.draft : null,
              sections,
              generatorVersion: chart.generatorVersion,
            }),
            chart,
            quality,
            droppedSections: (entry.sections || []).length - sections.length,
          };
        }),
      );
    case 'publish-draft':
      return send(
        200,
        await serial(() => {
          const draft = readJson(path.join(dir, 'draft.json')),
            entry = loadCatalog().find((s) => s.id === id);
          if (!draft || draft.revision !== data.draftRevision) throw httpError(409, 'Bản nháp đã thay đổi. Tải lại để xem bản mới.');
          const { quality: _q, ...chart } = draft;
          const quality = validateChart(chart, { audioHash: id, durationMs: chart.durationMs });
          if (!quality.passed) throw httpError(400, 'Bản nháp chưa đạt kiểm tra: ' + quality.errors.join('; '));
          writeJson(path.join(dir, 'vocal.json'), { ...chart, review: { needed: false, reasons: [] } });
          fs.rmSync(path.join(dir, 'draft.json'), { force: true });
          return {
            entry: updateEntry(id, {
              revision: chart.revision,
              manual: chart.source === 'admin',
              draft: null,
              review: [],
              visible: entry?.visible !== false,
              generatorVersion: chart.generatorVersion,
            }),
          };
        }),
      );
    case 'discard-draft':
      return send(
        200,
        await serial(() => {
          fs.rmSync(path.join(dir, 'draft.json'), { force: true });
          return { entry: updateEntry(id, { draft: null }) };
        }),
      );
    case 'regenerate': {
      if (jobs.get(id)?.state === 'running') throw httpError(409, 'Bài này đang được tạo lại');
      const file = path.join(dir, 'audio.mp3');
      if (!fs.existsSync(file)) throw httpError(404, 'Thiếu MP3 của bài');
      return send(200, await regenerate(id, file));
    }
    default:
      throw httpError(404, 'Không có API này');
  }
}

function middleware(req, res, next) {
  const url = new URL(req.url, 'http://local');
  if (!url.pathname.startsWith(PREFIX)) return next();
  const remote = req.socket.remoteAddress || '';
  const loopback = /^(::1|127\.|::ffff:127\.)/.test(remote);
  const fail = (status, message) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: message }));
  };
  if (!loopback && process.env.PIANO_ADMIN_LAN !== '1')
    return fail(403, 'Chỉnh sửa thư viện local chỉ được phép trên máy chạy dev server.');
  if (req.method !== 'GET' && req.headers['x-piano-admin'] !== '1') return fail(403, 'Thiếu xác nhận Admin');
  if (!fs.existsSync(LIB)) return fail(404, 'Chưa có thư viện public/piano');
  handle(req, res, url).catch((e) => fail(e.status || 500, e.message));
}

export default function pianoLocalAdmin() {
  return {
    name: 'piano-local-admin',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
