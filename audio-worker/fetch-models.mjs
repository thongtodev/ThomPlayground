// Downloads the Spleeter 2-stem ONNX models (MIT licence, Deezer; ONNX export
// by k2-fsa/sherpa-onnx) into model/spleeter and verifies the archive hash.
// Run once: node audio-worker/fetch-models.mjs
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const URL_ =
  'https://github.com/k2-fsa/sherpa-onnx/releases/download/source-separation-models/sherpa-onnx-spleeter-2stems.tar.bz2';
const SHA256 = 'e26401d9c1801f43c0229731d78d32c2e80085e3aceedeb25f29d2de5fa68ca2';
const dest = new URL('./model/spleeter/', import.meta.url);

if (existsSync(new URL('vocals.onnx', dest)) && existsSync(new URL('accompaniment.onnx', dest))) {
  console.log('Spleeter models already present');
} else {
  const res = await fetch(URL_);
  if (!res.ok) throw Error('Download failed: HTTP ' + res.status);
  const bytes = Buffer.from(await res.arrayBuffer());
  const hash = createHash('sha256').update(bytes).digest('hex');
  if (hash !== SHA256) throw Error('Checksum mismatch: ' + hash);
  const work = join(tmpdir(), 'spleeter-' + process.pid);
  mkdirSync(work, { recursive: true });
  const archive = join(work, 'models.tar.bz2');
  writeFileSync(archive, bytes);
  execFileSync('tar', ['xjf', 'models.tar.bz2'], { cwd: work });
  mkdirSync(dest, { recursive: true });
  for (const name of ['vocals.onnx', 'accompaniment.onnx']) {
    const { copyFileSync } = await import('node:fs');
    copyFileSync(join(work, 'sherpa-onnx-spleeter-2stems', name), new URL(name, dest));
  }
  rmSync(work, { recursive: true, force: true });
  console.log('Spleeter models installed');
}
