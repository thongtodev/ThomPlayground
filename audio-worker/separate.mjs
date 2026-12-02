// Vocal stem separation with Spleeter 2-stems (ONNX). Input: stereo 44.1 kHz.
// STFT 4096/1024 (Hann), magnitudes of the first 1024 bins in 512-frame
// segments, both stem networks, then a ratio mask on the complex spectrum.
import * as ort from 'onnxruntime-web/wasm';
import { readFileSync, existsSync } from 'node:fs';
import { createFft, hann } from './dsp.mjs';
ort.env.wasm.numThreads = 1;

export const SEPARATION_RATE = 44100;
const N = 4096,
  H = 1024,
  F = 1024,
  T = 512;
let sessions;
function load() {
  const file = (name) => new URL('./model/spleeter/' + name, import.meta.url);
  if (!existsSync(file('vocals.onnx')))
    throw Error('Thiếu mô hình tách giọng. Chạy: node audio-worker/fetch-models.mjs');
  sessions ??= Promise.all(
    ['vocals.onnx', 'accompaniment.onnx'].map((name) =>
      ort.InferenceSession.create(readFileSync(file(name)), { executionProviders: ['wasm'] }),
    ),
  );
  return sessions;
}

/** Returns mono vocal and mono accompaniment signals (same length as input). */
export async function separateVocals(left, right) {
  const [vocModel, accModel] = await load();
  const length = left.length,
    frames = Math.ceil(length / H) + 1,
    fft = createFft(N),
    win = hann(N),
    re = new Float64Array(N),
    im = new Float64Array(N),
    vocal = new Float32Array(length + N),
    norm = new Float32Array(length + N);
  for (let start = 0; start < frames; start += T) {
    const count = Math.min(T, frames - start),
      specL = new Float32Array(count * F * 2),
      specR = new Float32Array(count * F * 2),
      input = new Float32Array(2 * T * F);
    for (let t = 0; t < count; t++) {
      const s = (start + t) * H - N / 2;
      for (let i = 0; i < N; i++) {
        const j = s + i,
          inside = j >= 0 && j < length;
        re[i] = inside ? left[j] * win[i] : 0;
        im[i] = inside ? right[j] * win[i] : 0;
      }
      fft(re, im);
      for (let k = 0; k < F; k++) {
        const zr = re[k],
          zi = im[k],
          nr = re[(N - k) % N],
          ni = im[(N - k) % N],
          lr = (zr + nr) / 2,
          li = (zi - ni) / 2,
          rr = (zi + ni) / 2,
          ri = -(zr - nr) / 2,
          o = (t * F + k) * 2;
        specL[o] = lr;
        specL[o + 1] = li;
        specR[o] = rr;
        specR[o + 1] = ri;
        input[t * F + k] = Math.hypot(lr, li);
        input[T * F + t * F + k] = Math.hypot(rr, ri);
      }
    }
    const x = new ort.Tensor('float32', input, [2, 1, T, F]);
    const [{ y: v }, { y: a }] = [await vocModel.run({ x }), await accModel.run({ x })];
    const vd = v.data,
      ad = a.data;
    for (let t = 0; t < count; t++) {
      re.fill(0);
      im.fill(0);
      for (let k = 0; k < F; k++) {
        const ml = mask(vd[t * F + k], ad[t * F + k]),
          mr = mask(vd[T * F + t * F + k], ad[T * F + t * F + k]),
          o = (t * F + k) * 2,
          lr = specL[o] * ml,
          li = specL[o + 1] * ml,
          rr = specR[o] * mr,
          ri = specR[o + 1] * mr;
        // Z = L + iR, rebuilt with Hermitian symmetry for both real channels.
        re[k] = lr - ri;
        im[k] = li + rr;
        if (k) {
          re[N - k] = lr + ri;
          im[N - k] = -li + rr;
        }
      }
      fft(re, im, true);
      const s = (start + t) * H - N / 2;
      for (let i = 0; i < N; i++) {
        const j = s + i;
        if (j < 0 || j >= length) continue;
        vocal[j] += ((re[i] + im[i]) / 2) * win[i];
        norm[j] += win[i] * win[i];
      }
    }
  }
  const outVocal = new Float32Array(length),
    accompaniment = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    outVocal[i] = norm[i] > 1e-6 ? vocal[i] / norm[i] : 0;
    accompaniment[i] = (left[i] + right[i]) / 2 - outVocal[i];
  }
  return { vocal: outVocal, accompaniment };
}
function mask(v, a) {
  const v2 = v * v;
  return (v2 + 5e-11) / (v2 + a * a + 1e-10);
}
