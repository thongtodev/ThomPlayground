// Audio analysis for the vocal beatmap generator.
//
// 1. Separate a vocal stem (Spleeter 2-stems) from the full recording.
// 2. On the vocal stem: per-frame voice-band energy, spectral flux, pitch
//    (harmonic sum) and pitch salience; the same band energy of the
//    accompaniment gives a vocal-to-music ratio.
// 3. A voice classifier (YAMNet) on the vocal stem confirms singing/rap/speech,
//    so separation bleed (guitars, synth leads) is not mistaken for a singer.
// 4. Full-mix onset envelope + dynamic-programming beat tracker. The beat grid
//    only helps to choose and align notes; it never creates notes.
import { createFft, hann, resample, smooth } from './dsp.mjs';
import { yamnetVoice, YAMNET_RATE } from './vocal.mjs';
import { separateVocals, SEPARATION_RATE } from './separate.mjs';

export const FFT_SIZE = 2048;
const BAND_LO = 120,
  BAND_HI = 5000,
  F0_MIN_MIDI = 43, // 98 Hz
  F0_MAX_MIDI = 84, // 1047 Hz
  HARMONICS = 5;
const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);

export async function analyzeAudio(audio, { classifier = yamnetVoice, separator = separateVocals } = {}) {
  const sr = SEPARATION_RATE,
    left = audio.sampleRate === sr ? audio.left : resample(audio.left, audio.sampleRate, sr),
    right = audio.sampleRate === sr ? audio.right : resample(audio.right, audio.sampleRate, sr);
  const { vocal, accompaniment } = await separator(left, right);
  const N = FFT_SIZE,
    hop = N / 4,
    binHz = sr / N,
    lo = Math.ceil(BAND_LO / binHz),
    hi = Math.floor(BAND_HI / binHz),
    bands = hi - lo + 1,
    fluxHi = Math.floor(8000 / binHz),
    frames = Math.max(1, Math.floor((vocal.length - N) / hop) + 1),
    frameMs = (hop / sr) * 1000,
    timeOf = (f) => ((f * hop + N / 2) / sr) * 1000;
  const fft = createFft(N),
    win = hann(N),
    re = new Float64Array(N),
    im = new Float64Array(N);
  const V = new Float32Array(frames * bands),
    vocE = new Float32Array(frames),
    accE = new Float32Array(frames),
    mixFlux = new Float32Array(frames),
    prevMix = new Float32Array(fluxHi + 1);
  let vmax = 0;
  for (let f = 0; f < frames; f++) {
    const s = f * hop;
    // Z = vocal + i * accompaniment: one FFT gives both spectra.
    for (let i = 0; i < N; i++) {
      re[i] = vocal[s + i] * win[i];
      im[i] = accompaniment[s + i] * win[i];
    }
    fft(re, im);
    let ev = 0,
      ea = 0,
      flux = 0;
    for (let k = 1; k <= Math.max(hi, fluxHi); k++) {
      const zr = re[k],
        zi = im[k],
        nr = re[N - k],
        ni = im[N - k],
        vr = (zr + nr) / 2,
        vi = (zi - ni) / 2,
        ar = (zi + ni) / 2,
        ai = -(zr - nr) / 2;
      if (k <= fluxHi) {
        const log = Math.log1p(Math.hypot(vr + ar, vi + ai) * 20);
        flux += Math.max(0, log - prevMix[k]);
        prevMix[k] = log;
      }
      if (k >= lo && k <= hi) {
        const mv = Math.hypot(vr, vi);
        V[f * bands + k - lo] = mv;
        if (mv > vmax) vmax = mv;
        ev += mv * mv;
        ea += ar * ar + ai * ai;
      }
    }
    vocE[f] = ev;
    accE[f] = ea;
    mixFlux[f] = flux;
  }

  const floor = vmax * 3e-4 + 1e-9,
    vocFlux = new Float32Array(frames),
    pitch = new Float32Array(frames).fill(NaN),
    salience = new Float32Array(frames),
    cand = [];
  for (let m = F0_MIN_MIDI; m <= F0_MAX_MIDI; m += 0.5) cand.push(m);
  for (let f = 0; f < frames; f++) {
    let flux = 0,
      total = 0;
    for (let b = 0; b < bands; b++) {
      const v = V[f * bands + b];
      // Lag-2 difference is less sensitive to vibrato than lag-1.
      if (f > 1) flux += Math.max(0, Math.log(v + floor) - Math.log(V[(f - 2) * bands + b] + floor));
      total += v;
    }
    vocFlux[f] = flux;
    if (total <= 0) continue;
    let best = 0,
      bestM = NaN;
    for (const m of cand) {
      const f0 = midiHz(m);
      let sum = 0;
      for (let h = 1; h <= HARMONICS; h++) {
        const pos = (h * f0) / binHz - lo;
        if (pos < 0 || pos >= bands - 1) continue;
        const i = Math.floor(pos),
          t = pos - i;
        sum += (V[f * bands + i] * (1 - t) + V[f * bands + i + 1] * t) / Math.sqrt(h);
      }
      if (sum > best) {
        best = sum;
        bestM = m;
      }
    }
    pitch[f] = bestM;
    salience[f] = best / total;
  }
  const voice = await classifier(resample(vocal, sr, YAMNET_RATE));
  return {
    durationMs: audio.durationMs,
    frames,
    frameMs,
    timeOf,
    vocE,
    accE,
    vocFlux,
    mixFlux,
    pitch,
    salience,
    voice,
    beats: trackBeats(mixFlux, frameMs, timeOf),
  };
}

/** Ellis-style dynamic-programming beat tracker on the mix onset envelope. */
export function trackBeats(env, frameMs, timeOf) {
  const n = env.length,
    e = smooth(env, 1),
    mean = e.reduce((a, b) => a + b, 0) / Math.max(1, n);
  let sd = 0;
  for (const x of e) sd += (x - mean) ** 2;
  sd = Math.sqrt(sd / Math.max(1, n)) || 1;
  const o = Float32Array.from(e, (x) => Math.max(0, (x - mean) / sd));
  let bestLag = 0,
    bestScore = -Infinity;
  const minLag = Math.round(60000 / 180 / frameMs),
    maxLag = Math.round(60000 / 60 / frameMs);
  for (let lag = minLag; lag <= maxLag; lag++) {
    let acc = 0;
    for (let i = lag; i < n; i++) acc += o[i] * o[i - lag];
    const bpm = 60000 / (lag * frameMs),
      w = Math.exp(-0.5 * (Math.log2(bpm / 100) / 0.9) ** 2);
    if ((acc / (n - lag)) * w > bestScore) {
      bestScore = (acc / (n - lag)) * w;
      bestLag = lag;
    }
  }
  const period = bestLag,
    score = new Float32Array(n),
    back = new Int32Array(n).fill(-1);
  for (let t = 0; t < n; t++) {
    let best = 0,
      arg = -1;
    for (let tau = Math.max(0, t - 2 * period); tau <= t - Math.round(period / 2); tau++) {
      const s = score[tau] - 100 * Math.log((t - tau) / period) ** 2;
      if (arg < 0 || s > best) {
        best = s;
        arg = tau;
      }
    }
    score[t] = o[t] + (arg >= 0 ? Math.max(0, best) : 0);
    back[t] = arg >= 0 && best > 0 ? arg : -1;
  }
  let t = 0;
  for (let i = Math.max(0, n - period); i < n; i++) if (score[i] > score[t]) t = i;
  const times = [];
  while (t >= 0) {
    times.push(Math.round(timeOf(t)));
    t = back[t];
  }
  times.reverse();
  return { bpm: Math.round(60000 / (period * frameMs)), periodMs: period * frameMs, times };
}
