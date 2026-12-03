// Rebuild the local (bundled) piano library: vocal analysis + Verse 1 (Star)
// and Verse 2 (Crown) beatmaps per song.
//
//   node audio-worker/import.mjs <source> [out=public/piano] [--jobs 3]
//        [--cache dir] [--only id1,id2] [--report reports/beatmaps.json]
//
// <source> may be the library itself (folders named by SHA-256 containing
// audio.mp3) and/or a folder of loose .mp3 files (new songs).
// Files per song: audio.mp3, cover.jpg, analysis.json (vocal summary, Admin
// re-generates charts from it), beatmaps.json (served pack), draft.json.
// Rules per song:
//  * the published pack was edited by Admin (source 'admin') → the new pack is
//    stored as draft.json for preview; the published pack is kept;
//  * otherwise a pack that passes validation is published as beatmaps.json;
//  * a pack that fails is stored as draft.json and the song is listed for
//    review (not served to players until Admin publishes it).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { processMp3 } from './pipeline.mjs';
import { digest } from './decode.mjs';
export { digest };

const OBSOLETE = ['easy.json', 'normal.json', 'hard.json', 'vocal.json'];

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}
function writeJsonAtomic(file, data) {
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

export function inventory(source) {
  const items = [];
  for (const name of fs.readdirSync(source).sort()) {
    const full = path.join(source, name);
    if (fs.statSync(full).isDirectory() && fs.existsSync(path.join(full, 'audio.mp3')))
      items.push({ file: path.join(full, 'audio.mp3'), expectId: /^[0-9a-f]{64}$/.test(name) ? name : null, label: name });
    else if (/\.mp3$/i.test(name)) items.push({ file: full, expectId: null, label: name });
  }
  return items;
}

/** Apply one generator result to the library folder and catalog entry. */
export function applyResult(out, entry, result, sourceFile) {
  const { id, tags, pack, analysis, quality } = result,
    dest = path.join(out, id);
  fs.mkdirSync(dest, { recursive: true });
  const audio = path.join(dest, 'audio.mp3');
  if (path.resolve(sourceFile) !== path.resolve(audio) && !fs.existsSync(audio)) fs.copyFileSync(sourceFile, audio);
  if (tags.cover && !fs.existsSync(path.join(dest, 'cover.jpg')))
    fs.writeFileSync(path.join(dest, 'cover.jpg'), Buffer.from(tags.cover.bytes));
  for (const f of OBSOLETE) fs.rmSync(path.join(dest, f), { force: true });
  writeJsonAtomic(path.join(dest, 'analysis.json'), analysis);
  const publishedFile = path.join(dest, 'beatmaps.json'),
    draftFile = path.join(dest, 'draft.json'),
    previous = readJson(publishedFile, null),
    manual = previous?.schemaVersion === 4 && [previous.star, previous.crown].some((c) => c?.source === 'admin');
  let status;
  if (!pack) {
    fs.rmSync(draftFile, { force: true });
    if (!manual) fs.rmSync(publishedFile, { force: true });
    status = 'review';
  } else if (manual) {
    writeJsonAtomic(draftFile, { ...pack, quality });
    status = 'draft-after-manual-edit';
  } else if (quality.passed) {
    writeJsonAtomic(publishedFile, pack);
    fs.rmSync(draftFile, { force: true });
    status = 'published';
  } else {
    writeJsonAtomic(draftFile, { ...pack, quality });
    fs.rmSync(publishedFile, { force: true });
    status = 'review';
  }
  const published = readJson(publishedFile, null);
  const next = {
    id,
    title: entry?.title || tags.title || path.basename(sourceFile).replace(/_spotdown.*|\.mp3$/gi, ''),
    artist: entry?.artist || tags.artist || 'JGKiD',
    album: entry?.album ?? tags.album ?? '',
    cover: fs.existsSync(path.join(dest, 'cover.jpg')),
    durationMs: analysis.durationMs,
    bpm: analysis.bpm,
    mode: 'verses',
    revision: published?.revision || null,
    verses: published?.verses || null,
    generatorVersion: published?.star.generatorVersion || pack?.star.generatorVersion || null,
    manual: Boolean(published && [published.star, published.crown].some((c) => c?.source === 'admin')),
    draft: fs.existsSync(draftFile) ? pack.revision : null,
    review: quality.passed ? [] : quality.reasons,
    warnings: quality.warnings || [],
    visible: published ? entry?.visible !== false : false,
    verseOverride: entry?.verseOverride || null,
    updatedAt: entry?.updatedAt || 0,
  };
  return { entry: next, status };
}

async function main() {
  const args = process.argv.slice(2),
    flag = (name, fallback) => {
      const i = args.indexOf(name);
      if (i < 0) return fallback;
      const v = args[i + 1];
      args.splice(i, 2);
      return v;
    };
  const jobs = Math.max(1, Number(flag('--jobs', Math.min(3, os.cpus().length - 1)))),
    cacheDir = flag('--cache', null),
    only = flag('--only', '')?.split(',').filter(Boolean),
    reportFile = flag('--report', 'reports/beatmaps.json');
  const [source, out = 'public/piano'] = args;
  if (!source) throw Error('Cách dùng: node audio-worker/import.mjs <thư mục MP3 hoặc public/piano> [thư mục xuất]');
  fs.mkdirSync(out, { recursive: true });
  let items = inventory(source);
  // Duplicate recordings (same SHA-256) keep one ID.
  const catalogFile = path.join(out, 'catalog.json'),
    catalog = new Map(readJson(catalogFile, []).map((s) => [s.id, s]));
  if (only?.length) items = items.filter((x) => only.includes(x.expectId) || only.includes(x.label));
  console.log(`Tìm thấy ${items.length} MP3 trong ${source}`);
  const report = [],
    seen = new Map(),
    started = Date.now();
  let next = 0;
  async function runOne(item) {
    const t0 = Date.now();
    const bytes = fs.readFileSync(item.file),
      id = digest(bytes);
    if (item.expectId && item.expectId !== id) return { label: item.label, status: 'hash-mismatch', id };
    if (seen.has(id)) return { label: item.label, status: 'duplicate', id, duplicateOf: seen.get(id) };
    seen.set(id, item.label);
    const result = await new Promise((resolve, reject) => {
      const verses = catalog.get(id)?.verseOverride || null; // segments Admin chose
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { file: item.file, cacheDir, verses } });
      w.once('message', (m) => (m.error ? reject(Error(m.error)) : resolve(m)));
      w.once('error', reject);
      w.once('exit', (code) => code && reject(Error('Worker exit ' + code)));
    });
    const { entry, status } = applyResult(out, catalog.get(id), result, item.file);
    catalog.set(id, entry);
    writeJsonAtomic(catalogFile, [...catalog.values()]);
    const { pack, analysis, quality } = result,
      side = (level) =>
        pack && {
          segment: [pack[level].startMs, pack[level].endMs],
          notes: pack[level].notes.length,
          approachMs: pack[level].approachMs,
          stats: quality[level]?.stats,
          difficulty: pack[level].difficultyReport?.difficultyScore,
          label: pack[level].difficultyReport?.label,
        };
    return {
      label: item.label,
      id,
      title: entry.title,
      status,
      seconds: +((Date.now() - t0) / 1000).toFixed(1),
      durationMs: analysis.durationMs,
      bpm: analysis.bpm,
      phrases: analysis.phrases.length,
      onsets: analysis.onsets.length,
      voicedShare: quality.voicedShare,
      notes: pack ? pack.star.notes.length + pack.crown.notes.length : 0,
      star: side('star'),
      crown: side('crown'),
      errors: quality.errors,
      reasons: quality.reasons,
      warnings: quality.warnings,
      revision: pack?.revision || null,
    };
  }
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      while (next < items.length) {
        const item = items[next++];
        try {
          const row = await runOne(item);
          report.push(row);
          console.log(`[${report.length}/${items.length}] ${row.status} · ${row.title || row.label} · ${row.notes ?? "-"} nốt · ${row.seconds ?? "-"}s`);
        } catch (e) {
          report.push({ label: item.label, status: 'failed', error: e.message });
          console.log(`[${report.length}/${items.length}] failed · ${item.label} · ${e.message}`);
        }
      }
    }),
  );
  const count = (s) => report.filter((r) => r.status === s).length;
  const summary = {
    generatedAt: new Date().toISOString(),
    minutes: +((Date.now() - started) / 60000).toFixed(1),
    mp3Found: items.length,
    regenerated: report.filter((r) => r.notes != null).length,
    published: count('published'),
    draftAfterManualEdit: count('draft-after-manual-edit'),
    review: count('review'),
    duplicates: count('duplicate'),
    hashMismatch: count('hash-mismatch'),
    failed: count('failed'),
  };
  fs.mkdirSync(path.dirname(reportFile), { recursive: true });
  fs.writeFileSync(reportFile, JSON.stringify({ summary, songs: report.sort((a, b) => String(a.title).localeCompare(String(b.title), 'vi')) }, null, 2));
  console.log(JSON.stringify(summary, null, 2));
}

if (!isMainThread) {
  try {
    const bytes = fs.readFileSync(workerData.file);
    const r = await processMp3(bytes, { cacheDir: workerData.cacheDir, verses: workerData.verses || null });
    parentPort.postMessage(r);
  } catch (e) {
    parentPort.postMessage({ error: e.message });
  }
} else if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
