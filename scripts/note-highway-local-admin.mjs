// Vite dev/preview middleware: Note Highway chart versions for the bundled library (public/piano).
// Each song keeps its own file public/piano/<id>/note-highway.json:
//   { versions: [{ version, status: draft|published|archived, chart, difficulty, createdAt, publishedAt }] }
// Players see a bundled song only while one version is published; unpublishing hides it and keeps every version.
// Piano Tiles files (beatmaps.json, draft.json, catalog.json) are never touched here.
// Same safety rules as scripts/piano-local-admin.mjs: loopback only (unless PIANO_ADMIN_LAN=1),
// every write needs the X-Piano-Admin header, and names the version count it was based on (409 if stale).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateChart, finalizeChart } from '../src/features/note-highway/chart.js';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const LIB = path.join(ROOT, 'public', 'piano');
const PREFIX = '/__note-highway-admin/';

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
const httpError = (status, message) => Object.assign(Error(message), { status });
const storeFile = (id) => {
  if (!/^[0-9a-f]{64}$/.test(id)) throw httpError(400, 'ID bài không hợp lệ');
  const dir = path.join(LIB, id);
  if (!fs.existsSync(dir)) throw httpError(404, 'Không tìm thấy bài');
  return path.join(dir, 'note-highway.json');
};
const loadStore = (id) => readJson(storeFile(id), { versions: [] });
const entryOf = (id) => readJson(path.join(LIB, 'catalog.json'), []).find((s) => s.id === id);

function body(req, limit = 4e6) {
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
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(httpError(400, 'JSON không hợp lệ'));
      }
    });
    req.on('error', reject);
  });
}

async function handle(req, res, url) {
  const [kind, id, action] = url.pathname.slice(PREFIX.length).split('/').filter(Boolean),
    send = (status, data) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(data));
    };
  if (kind === 'summary' && req.method === 'GET') {
    const rows = [];
    for (const dir of fs.readdirSync(LIB)) {
      if (!/^[0-9a-f]{64}$/.test(dir)) continue;
      const store = readJson(path.join(LIB, dir, 'note-highway.json'));
      for (const v of store?.versions || []) rows.push({ song: dir, version: v.version, status: v.status, publishedAt: v.publishedAt });
    }
    return send(200, { rows });
  }
  if (kind !== 'song' || !id) throw httpError(404, 'Không có API này');
  if (req.method === 'GET' && !action) return send(200, loadStore(id));
  if (req.method !== 'POST') throw httpError(405, 'Phương thức không hỗ trợ');
  const input = await body(req),
    store = loadStore(id);
  if (input.base !== store.versions.length) throw httpError(409, 'Bản đồ vừa được thay đổi ở phiên khác. Tải lại để xem bản mới.');
  const file = storeFile(id);
  if (action === 'save') {
    const entry = entryOf(id);
    if (!entry) throw httpError(404, 'Không tìm thấy bài');
    const chart = finalizeChart({ ...input.chart, source: 'admin' });
    const check = validateChart(chart, { audioHash: id, durationMs: entry.durationMs });
    if (!check.passed) throw httpError(422, 'Bản đồ chưa đạt kiểm tra: ' + check.errors.join('; '));
    const version = store.versions.reduce((m, v) => Math.max(m, v.version), 0) + 1;
    store.versions.push({ version, status: 'draft', chart, difficulty: Number(input.difficulty) || 0, createdAt: Date.now(), publishedAt: null });
    writeJson(file, store);
    return send(200, { version, store });
  }
  if (action === 'publish') {
    const target = store.versions.find((v) => v.version === input.version);
    if (!target) throw httpError(404, 'Không tìm thấy phiên bản');
    const entry = entryOf(id);
    const check = validateChart(target.chart, { audioHash: id, durationMs: entry?.durationMs });
    if (!check.passed) throw httpError(422, 'Bản đồ chưa đạt kiểm tra: ' + check.errors.join('; '));
    for (const v of store.versions) if (v.status === 'published') v.status = 'archived';
    target.status = 'published';
    target.publishedAt = Date.now();
    writeJson(file, store);
    return send(200, { store });
  }
  if (action === 'unpublish') {
    for (const v of store.versions) if (v.status === 'published') v.status = 'archived';
    writeJson(file, store);
    return send(200, { store });
  }
  throw httpError(404, 'Không có API này');
}

function middleware(req, res, next) {
  const url = new URL(req.url, 'http://local');
  if (!url.pathname.startsWith(PREFIX)) return next();
  const fail = (status, message) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: message }));
  };
  const loopback = /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress || '');
  if (!loopback && process.env.PIANO_ADMIN_LAN !== '1') return fail(403, 'Chỉnh sửa thư viện local chỉ được phép trên máy chạy dev server.');
  if (req.method !== 'GET' && req.headers['x-piano-admin'] !== '1') return fail(403, 'Thiếu xác nhận Admin');
  if (!fs.existsSync(LIB)) return fail(404, 'Chưa có thư viện public/piano');
  handle(req, res, url).catch((e) => fail(e.status || 500, e.message));
}

export default function noteHighwayLocalAdmin() {
  return {
    name: 'note-highway-local-admin',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
