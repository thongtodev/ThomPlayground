// The shape of a song for the chart generators (Piano Tiles verses and Đêm Diễn): a rhythm grid to
// put keys on, how strong each beat is, where the music builds up and where it peaks.
// Pure JavaScript: the worker, the Admin page, the local player and the tests all run it.
//
// summarizeMusic() reads the frame-level analysis (worker side) and stores a few kB with the song:
//   music = { v, energy: [0..99 per beat], punch: [0..99 per beat], hits: [[t, 0..99], ...] }
//   energy  loudness of the whole recording in the voice band (vocals + accompaniment) over the beat
//   punch   rhythmic activity over the beat (onset strength of the full mix: drums, strums, stabs)
//   hits    strong rhythmic attacks of the full mix (drum hits), ms on the MP3 clock
// Everything else works from the stored summary. Summaries made before music existed still work:
// the shape then comes from the singing alone (syllable rate, stress, pitch, repeated lines).
import { percentile } from './dsp.mjs';

export const MUSIC_VERSION = 1;
const HIT_LATENCY_MS = 10; // flux peaks lag the physical attack slightly (as for the syllables)
// The beat tracker keeps the flux frame times, so its beats sit ~10 ms after the attacks the
// syllables and hits are corrected to (measured on the whole library: best match at −10 ms for
// every song). Keys put on the grid use the beats moved earlier by this much.
export const BEAT_LEAD_MS = 10;

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Worker side: per-beat energy and punch, and the strong attacks of the full mix. */
export function summarizeMusic(a, beats) {
  const n = a.frames,
    t0 = a.timeOf(0),
    frameOf = (t) => Math.max(0, Math.min(n - 1, Math.round((t - t0) / a.frameMs)));
  const energy = [],
    punch = [];
  for (let i = 0; i + 1 < beats.length; i++) {
    const f0 = frameOf(beats[i]),
      f1 = Math.max(f0 + 1, frameOf(beats[i + 1]));
    let e = 0,
      p = 0;
    for (let f = f0; f < f1; f++) {
      e += (a.vocE[f] || 0) + (a.accE[f] || 0);
      p += a.mixFlux[f] || 0;
    }
    energy.push(10 * Math.log10(e / (f1 - f0) + 1e-20));
    punch.push(p / (f1 - f0));
  }
  const eLo = percentile(energy, 0.1),
    eHi = percentile(energy, 0.95),
    pHi = percentile(punch, 0.95) || 1;
  // Attacks: local maxima of the mix onset envelope clearly above their neighbourhood.
  const flux = a.mixFlux,
    radius = Math.max(2, Math.round(45 / a.frameMs)),
    around = Math.round(250 / a.frameMs),
    all = Array.from(flux),
    floor = percentile(all, 0.5),
    top = percentile(all, 0.98) || 1,
    hits = [];
  let sum = 0,
    lo = 0,
    hi = -1;
  for (let f = 1; f < n - 1; f++) {
    while (hi < Math.min(n - 1, f + around)) sum += flux[++hi];
    while (lo < f - around) sum -= flux[lo++];
    const v = flux[f];
    if (v <= floor || v < (sum / (hi - lo + 1)) * 1.35) continue;
    let peak = true;
    for (let k = -radius; k <= radius && peak; k++) if (k && f + k >= 0 && f + k < n && flux[f + k] > v) peak = false;
    if (!peak) continue;
    const s = Math.round(clamp01(v / top) * 99);
    if (s >= 25) hits.push([Math.round(a.timeOf(f) - HIT_LATENCY_MS), s]);
  }
  return {
    v: MUSIC_VERSION,
    energy: energy.map((x) => Math.round(clamp01((x - eLo) / Math.max(1e-9, eHi - eLo)) * 99)),
    punch: punch.map((x) => Math.round(clamp01(x / pHi) * 99)),
    hits,
  };
}

function beatIndex(beats, t) {
  let lo = 0,
    hi = beats.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (beats[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * The grid point nearest t: straight sixteenths (beat, half beat, quarters) or, in a line sung in
 * triplets, thirds of the beat. Players tap with the drums, so every key sits on the grid.
 * Returns { t, weight, main, half, dist } (weight: beat 1.6, half beat 1.2, other points 1).
 * Outside the beat grid t is kept as it is.
 */
export function snapToGrid(t, beats, triplet = false) {
  const lead = BEAT_LEAD_MS;
  if (!beats || beats.length < 2 || t < beats[0] - lead - 40 || t > beats.at(-1) - lead + 40) return { t: Math.round(t), weight: 1, main: false, half: false, dist: 0 };
  const i = Math.min(beats.length - 2, beatIndex(beats, t + lead)),
    a = beats[i] - lead,
    b = beats[i + 1] - lead,
    parts = triplet ? 3 : 4,
    k = Math.max(0, Math.min(parts, Math.round(((t - a) / (b - a)) * parts))),
    at = Math.round(a + ((b - a) * k) / parts),
    main = k === 0 || k === parts,
    half = !triplet && k === 2;
  return { t: at, weight: main ? 1.6 : half ? 1.2 : 1, main, half, dist: Math.abs(at - t) };
}

/** 'triplet' when a line's syllables sit clearly closer to thirds of the beat than to sixteenths. */
export function lineFeel(times, beats) {
  if (!beats || beats.length < 2 || times.length < 4) return 'straight';
  let straight = 0,
    triplet = 0;
  for (const t of times) {
    straight += snapToGrid(t, beats, false).dist;
    triplet += snapToGrid(t, beats, true).dist;
  }
  // Sixteenths are the finer grid, so they fit random timing better: thirds must win clearly.
  return triplet < straight * 0.7 ? 'triplet' : 'straight';
}

const LEVEL_SCALE = { low: 0.8, mid: 1, high: 1.2, peak: 1.32 };
const BUILD_TOP = 1.22;

/** Lines that come back (chorus lines): same rhythm and melody shape, three times or more. */
function repeatedLines(analysis) {
  const byLine = new Map();
  for (const o of analysis.onsets || []) {
    if (!byLine.has(o[2])) byLine.set(o[2], []);
    byLine.get(o[2]).push(o);
  }
  const shapes = [...byLine.entries()].map(([line, os]) => ({
    line,
    iois: os.slice(1).map((o, i) => o[0] - os[i][0]),
    contour: os.slice(1).map((o, i) => (o[3] == null || os[i][3] == null ? 0 : Math.sign(Math.round(o[3] - os[i][3])))),
  }));
  const twins = (p, q) =>
    p.iois.length >= 3 &&
    Math.abs(p.iois.length - q.iois.length) <= 1 &&
    p.iois.slice(0, Math.min(p.iois.length, q.iois.length)).filter((x, i) => Math.abs(x - q.iois[i]) < 90).length >= Math.min(p.iois.length, q.iois.length) * 0.7 &&
    p.contour.slice(0, Math.min(p.contour.length, q.contour.length)).filter((c, i) => c === q.contour[i]).length >= Math.min(p.contour.length, q.contour.length) * 0.6;
  const out = new Set();
  for (const p of shapes) if (shapes.filter((q) => q !== p && twins(p, q)).length >= 2) out.add(p.line);
  return out;
}

const FLAT = Object.freeze({ level: 'mid', scale: 1, intensity: 0.5, build: 0 });

/**
 * Song shape from the stored summary: bars of four beats with a level (low / mid / high / peak, the
 * last big chorus), a density scale for the keys (low parts thinner, choruses denser, the bars just
 * before a chorus building up) and an intensity 0..1. The scales average 1 over the sung bars, so a
 * song keeps its overall difficulty: the keys move to where the music is.
 * Returns { at(t), bars, music }.
 */
export function songShape(analysis) {
  const beats = analysis?.beats || [];
  const flat = { at: () => FLAT, bars: [], music: null };
  if (beats.length < 9) return flat;
  const nb = beats.length - 1,
    music = analysis.music?.v === MUSIC_VERSION && analysis.music.energy?.length === nb ? analysis.music : null,
    phrases = analysis.phrases || [],
    onsets = analysis.onsets || [];
  // Singing per beat: syllables, stress and pitch.
  const count = new Float32Array(nb),
    stress = new Float32Array(nb),
    pitchSum = new Float32Array(nb),
    pitchN = new Float32Array(nb),
    sung = new Float32Array(nb);
  const repeats = repeatedLines(analysis),
    chorus = new Float32Array(nb);
  for (const o of onsets) {
    if (o[0] < beats[0] || o[0] >= beats[nb]) continue;
    const i = beatIndex(beats, o[0]);
    count[i]++;
    stress[i] += o[1];
    if (o[3] != null) {
      pitchSum[i] += o[3];
      pitchN[i]++;
    }
    if (repeats.has(o[2])) chorus[i] = 1;
  }
  for (const [s, e] of phrases)
    for (let i = Math.max(0, beatIndex(beats, s)); i < nb && beats[i] < e; i++) {
      const overlap = Math.min(e, beats[i + 1]) - Math.max(s, beats[i]);
      if (overlap > 0) sung[i] += overlap / (beats[i + 1] - beats[i]);
    }
  const sungIdx = [...sung.keys()].filter((i) => sung[i] > 0.3);
  const rank = (values) => {
    if (!values.length) return () => 0.5;
    const lo = percentile(values, 0.1),
      hi = percentile(values, 0.9);
    return (x) => clamp01((x - lo) / Math.max(1e-9, hi - lo));
  };
  const rateN = rank(sungIdx.map((i) => count[i])),
    stressN = rank(sungIdx.filter((i) => count[i]).map((i) => stress[i] / count[i])),
    pitched = sungIdx.filter((i) => pitchN[i]),
    pitchR = rank(pitched.map((i) => pitchSum[i] / pitchN[i]));
  const raw = new Float32Array(nb);
  for (let i = 0; i < nb; i++) {
    const s = sung[i] > 0.3;
    const voice = s
      ? 0.4 * rateN(count[i]) + 0.3 * (count[i] ? stressN(stress[i] / count[i]) : 0) + 0.3 * (pitchN[i] ? pitchR(pitchSum[i] / pitchN[i]) : 0.5) + 0.12 * chorus[i]
      : 0;
    raw[i] = music ? (s ? 0.4 * (music.energy[i] / 99) + 0.3 * (music.punch[i] / 99) + 0.3 * voice : 0.55 * (music.energy[i] / 99) + 0.45 * (music.punch[i] / 99)) : voice;
  }
  // Bar lines: the beat phase where lines start and the music hits hardest.
  let phase = 0,
    bestPhase = -Infinity;
  for (let p = 0; p < 4; p++) {
    let s = 0;
    for (let i = p; i < nb; i += 4) s += music ? music.punch[i] / 99 : 0;
    for (const [start] of phrases) {
      const i = beatIndex(beats, start + 150);
      if (Math.abs(beats[i] - start) < 260 && (i - p) % 4 === 0) s += 1;
    }
    if (s > bestPhase) {
      bestPhase = s;
      phase = p;
    }
  }
  const bars = [];
  if (phase > 0) bars.push({ from: 0, to: phase });
  for (let i = phase; i < nb; i += 4) bars.push({ from: i, to: Math.min(nb, i + 4) });
  for (const bar of bars) {
    let v = 0,
      s = 0;
    for (let i = bar.from; i < bar.to; i++) {
      v += raw[i];
      s += sung[i];
    }
    bar.value = v / (bar.to - bar.from);
    bar.sung = s / (bar.to - bar.from);
    bar.start = beats[bar.from];
    bar.end = beats[bar.to];
  }
  // Smooth over neighbouring bars (median of 3, then mean of 3), then rank within the song.
  const med = bars.map((_, i) => {
    const w = [bars[i - 1], bars[i], bars[i + 1]].filter(Boolean).map((b) => b.value).sort((x, y) => x - y);
    return w[Math.floor(w.length / 2)];
  });
  const smooth = med.map((_, i) => {
    const w = [med[i - 1], med[i], med[i + 1]].filter((x) => x != null);
    return w.reduce((x, y) => x + y, 0) / w.length;
  });
  const active = bars.map((b, i) => i).filter((i) => bars[i].sung > 0.15 || (music && smooth[i] > 0.12));
  const sorted = active.map((i) => smooth[i]).sort((x, y) => x - y);
  const rankOf = (x) => {
    if (sorted.length < 2) return 0.5;
    let k = 0;
    while (k < sorted.length && sorted[k] < x) k++;
    return k / (sorted.length - 1);
  };
  bars.forEach((b, i) => {
    b.intensity = +clamp01(rankOf(smooth[i])).toFixed(3);
    b.level = b.intensity < 0.33 ? 'low' : b.intensity < 0.68 ? 'mid' : 'high';
  });
  // A single bar unlike both its neighbours joins them (parts are at least two bars), at the ends too.
  for (let i = 1; i + 1 < bars.length; i++) if (bars[i - 1].level === bars[i + 1].level && bars[i].level !== bars[i - 1].level) bars[i].level = bars[i - 1].level;
  if (bars.length > 2 && bars[1].level === bars[2].level) bars[0].level = bars[1].level;
  if (bars.length > 2 && bars.at(-2).level === bars.at(-3).level) bars.at(-1).level = bars.at(-2).level;
  // The last big chorus (a high run of 4+ bars in the second half) is the peak.
  const runs = [];
  bars.forEach((b, i) => {
    if (b.level !== 'high') return;
    if (runs.length && runs.at(-1).to === i) runs.at(-1).to = i + 1;
    else runs.push({ from: i, to: i + 1 });
  });
  const last = runs.filter((r) => r.to - r.from >= 4 && bars[r.from].start >= beats[0] + (beats[nb] - beats[0]) * 0.45).at(-1);
  if (last) for (let i = last.from; i < last.to; i++) bars[i].level = 'peak';
  // The two bars before a chorus build up to it.
  bars.forEach((b) => (b.build = 0));
  for (const r of runs) {
    for (let k = 1; k <= 2; k++) {
      const b = bars[r.from - k];
      if (!b || b.level === 'high' || b.level === 'peak') break;
      b.build = k === 1 ? 1 : 0.5;
    }
  }
  for (const b of bars) {
    const base = LEVEL_SCALE[b.level];
    b.scale = b.build ? base + (Math.max(base, BUILD_TOP) - base) * b.build : base;
  }
  // Same overall density as before: the scales average 1 over the sung bars.
  let w = 0,
    m = 0;
  for (const b of bars) {
    w += b.sung;
    m += b.sung * b.scale;
  }
  const norm = w > 0 ? m / w : 1;
  for (const b of bars) b.scale = +Math.max(0.72, Math.min(1.38, b.scale / norm)).toFixed(3);
  const at = (t) => {
    if (t < bars[0].start || t >= bars.at(-1).end) return FLAT;
    let lo = 0,
      hi = bars.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (bars[mid].start <= t) lo = mid;
      else hi = mid - 1;
    }
    const b = bars[lo];
    return { level: b.level, scale: b.scale, intensity: b.intensity, build: b.build };
  };
  return { at, bars, music };
}

/**
 * Key budgets of the lines of a song (or verse) scaled by its shape, keeping the same total:
 * plans = [{ base, scale, cap }] (keys before the shape, the line's density scale, most keys the
 * line can take). A line that cannot grow (every syllable already kept) leaves its share to the
 * others, so quiet parts get thinner, strong parts denser, and the song as a whole stays as hard.
 */
export function scaledBudgets(plans, extra = 0) {
  const total = plans.reduce((s, p) => s + Math.min(p.cap, p.base), 0) + extra,
    sum = (f) => plans.reduce((s, p) => s + Math.min(p.cap, p.base * p.scale * f), 0);
  let lo = 0.5,
    hi = 4;
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2;
    if (sum(mid) < total) lo = mid;
    else hi = mid;
  }
  return plans.map((p) => Math.max(1, Math.round(Math.min(p.cap, p.base * p.scale * hi))));
}

/**
 * Picks keys line by line with budgets from scaledBudgets, as many keys in all as the same lines
 * with no shape (scale 1) would get: the keys move from the quiet parts to the strong ones, the song
 * stays as hard. What the spacing rules take away in the dense parts is given back (and what the
 * rounding adds is taken back).
 * pick(plan, budget) → keys of one line (plan.scale may loosen its spacing rules).
 * give: keys to leave out on the whole (added elsewhere instead).
 */
export function pickShaped(plans, pick, give = 0) {
  const count = (lists) => lists.reduce((s, l) => s + l.length, 0);
  // The same lines with no shape: how many keys they get.
  const flat = plans.map((p) => ({ ...p, scale: 1 })).map((p) => ({ ...p, cap: Math.min(p.cap, pick(p, Infinity).length) }));
  const even = count(flat.map((p) => pick(p, Math.max(1, Math.round(Math.min(p.cap, p.base)))))) - give;
  // A line can take no more keys than its spacing rules allow, whatever the budget.
  plans = plans.map((p) => ({ ...p, cap: Math.min(p.cap, pick(p, Infinity).length) }));
  const all = (budgets) => plans.map((p, k) => pick(plans[k], budgets[k]));
  let extra = even - plans.reduce((s, p) => s + Math.min(p.cap, p.base), 0),
    best = all(scaledBudgets(plans, extra));
  for (let k = 0; k < 6 && Math.abs(even - count(best)) > 1; k++) {
    const diff = even - count(best);
    extra += diff * 1.3;
    const next = all(scaledBudgets(plans, extra));
    if (Math.abs(even - count(next)) >= Math.abs(diff)) break;
    best = next;
  }
  return best;
}

/** Strongest drum hit within ±window ms of t (0..1), from the stored hits. */
export function hitNear(hits, t, window = 45) {
  if (!hits?.length) return 0;
  let lo = 0,
    hi = hits.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (hits[mid][0] < t - window) lo = mid + 1;
    else hi = mid;
  }
  let best = 0;
  for (let i = lo; i < hits.length && hits[i][0] <= t + window; i++) best = Math.max(best, hits[i][1] / 99);
  return best;
}

/** Loudness of the music around t (0..1), or null without music data. */
export function energyAt(analysis, t) {
  const beats = analysis?.beats || [],
    music = analysis?.music;
  if (music?.v !== MUSIC_VERSION || beats.length < 2 || t < beats[0] || t >= beats.at(-1)) return null;
  return music.energy[Math.min(music.energy.length - 1, beatIndex(beats, t))] / 99;
}
