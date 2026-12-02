// One MP3 in, one master vocal beatmap out. Shared by the local importer and
// the Supabase queue worker.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { decodeMp3, digest, readId3 } from './decode.mjs';
import { analyzeAudio } from './analysis.mjs';
import { generateChart } from './generator.mjs';

const ARRAYS = ['vocE', 'accE', 'vocFlux', 'mixFlux', 'pitch', 'salience'];
const ANALYSIS_VERSION = 'a1';

function saveAnalysis(file, a) {
  const plain = { ...a, t0: a.timeOf(0), version: ANALYSIS_VERSION };
  delete plain.timeOf;
  for (const k of ARRAYS) plain[k] = Array.from(a[k], (x) => (Number.isFinite(x) ? +x.toPrecision(6) : null));
  writeFileSync(file, gzipSync(JSON.stringify(plain)));
}
function loadAnalysis(file) {
  const a = JSON.parse(gunzipSync(readFileSync(file)));
  if (a.version !== ANALYSIS_VERSION) return null;
  for (const k of ARRAYS) a[k] = Float32Array.from(a[k], (x) => (x === null ? NaN : x));
  a.timeOf = (f) => a.t0 + f * a.frameMs;
  return a;
}

/**
 * @param {Buffer} bytes MP3 bytes
 * @param {{cacheDir?: string, expectId?: string}} options
 */
export async function processMp3(bytes, { cacheDir, expectId } = {}) {
  const id = digest(bytes);
  if (expectId && expectId !== id) throw Error('SHA-256 của MP3 không khớp ID bài');
  const tags = readId3(bytes);
  let analysis = null;
  const cacheFile = cacheDir && join(cacheDir, id + '.json.gz');
  if (cacheFile && existsSync(cacheFile)) analysis = loadAnalysis(cacheFile);
  if (!analysis) {
    const audio = await decodeMp3(bytes);
    analysis = await analyzeAudio(audio);
    if (cacheFile) {
      mkdirSync(cacheDir, { recursive: true });
      saveAnalysis(cacheFile, analysis);
    }
  }
  const { chart, quality } = generateChart(analysis, id);
  return {
    id,
    tags,
    chart,
    quality,
    summary: { durationMs: analysis.durationMs, bpm: analysis.beats.bpm },
  };
}
