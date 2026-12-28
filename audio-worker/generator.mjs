// Vocal analysis for the verse beatmaps.
//
// Question 1 – "where is somebody singing or rapping?"
//   Vocal-stem energy (relative to the song's own vocal level) and the vocal
//   to accompaniment ratio give frame-level voice activity. Runs are joined
//   into phrases (lines) split by breaths/pauses, and phrases into vocal
//   sections. The voice classifier rejects stem bleed (guitar solos, synths).
// Question 2 – "inside those lines, where are the syllables?"
//   Syllable attacks on the vocal stem (spectral flux + loudness rise), with
//   their stress, pitch, how long the vowel is sustained and whether its pitch
//   glides. This summary (a few kB) is stored with the song; the Star and
//   Crown charts are built from it by verse.mjs, in the worker or in Admin.
import { generatePack } from './verse.mjs';
import { percentile, smooth } from './dsp.mjs';
import { summarizeMusic } from './music.mjs';

// 2: adds `music` (per-beat energy and punch, drum hits: music.mjs) for the song shape.
export const ANALYSIS_VERSION = 2;
const P = {
  activeDb: -30, // vocal frame energy vs the song's loud vocal level (p95)
  ratioDb: -14, // vocal vs accompaniment, voice band
  dipDb: 17, // a breath is this far below the local vocal ceiling
  closeGapMs: 120, // fill tiny gaps inside a syllable stream (stop consonants)
  phraseGapMs: 200, // a pause this long ends a line
  sectionGapMs: 3000, // lines closer than this belong to one vocal section
  minPhraseMs: 180,
  holdMinMs: 400, // shortest sustain reported (each level has its own minimum)
  holdMaxMs: 3200,
  latencyMs: 12, // flux peaks lag the physical attack slightly
};

const db = (x) => 10 * Math.log10(x + 1e-20);

export function detectPhrases(a) {
  const n = a.frames,
    ref = percentile(Array.from(a.vocE).filter((x) => x > 0), 0.95) || 1;
  const eDb = Float32Array.from(a.vocE, (x) => db(x / ref)),
    ratio = smooth(Float32Array.from(a.vocE, (x, i) => db(x / (a.accE[i] + 1e-20))), 4),
    level = smooth(eDb, 2);
  // Local ceiling (loudest vocal level within ±1.2 s): breaths between lines
  // are deep dips relative to it even when reverb keeps the absolute level up.
  const reach = Math.round(1200 / a.frameMs),
    top = new Float32Array(n);
  for (let f = 0; f < n; f += 4) {
    let m = -Infinity;
    for (let k = Math.max(0, f - reach); k <= Math.min(n - 1, f + reach); k += 2) m = Math.max(m, level[k]);
    top.fill(m, f, Math.min(n, f + 4));
  }
  const active = new Uint8Array(n);
  for (let f = 0; f < n; f++)
    active[f] = level[f] > Math.max(P.activeDb, top[f] - P.dipDb) && ratio[f] > P.ratioDb ? 1 : 0;
  // Close short gaps (consonants, vibrato dips).
  const close = Math.round(P.closeGapMs / a.frameMs);
  for (let f = 0; f < n; ) {
    if (active[f]) {
      f++;
      continue;
    }
    let g = f;
    while (g < n && !active[g]) g++;
    if (f > 0 && g < n && g - f <= close) active.fill(1, f, g);
    f = g;
  }
  const runs = [];
  for (let f = 0; f < n; ) {
    if (!active[f]) {
      f++;
      continue;
    }
    let g = f;
    while (g < n && active[g]) g++;
    runs.push([f, g - 1]);
    f = g;
  }
  // Merge runs into lines; split on pauses >= phraseGapMs.
  const lines = [];
  for (const [s, e] of runs) {
    const start = a.timeOf(s) - a.frameMs / 2,
      end = a.timeOf(e) + a.frameMs / 2,
      last = lines.at(-1);
    if (last && start - last.end < P.phraseGapMs) last.end = end;
    else lines.push({ start, end });
  }
  const voiceAt = (ms) => {
    const v = a.voice,
      i = Math.round((ms - v.centerMs) / v.hopMs);
    return v.voice[Math.max(0, Math.min(v.voice.length - 1, i))] ?? 0;
  };
  const kept = [];
  for (const l of lines) {
    if (l.end - l.start < P.minPhraseMs) continue;
    let voice = 0,
      count = 0,
      peak = -Infinity;
    for (let t = l.start; t <= l.end; t += 240) {
      voice = Math.max(voice, voiceAt(t));
      count++;
    }
    const f0 = Math.max(0, Math.round((l.start - a.timeOf(0)) / a.frameMs)),
      f1 = Math.min(n - 1, Math.round((l.end - a.timeOf(0)) / a.frameMs));
    for (let f = f0; f <= f1; f++) peak = Math.max(peak, level[f]);
    l.voice = voice;
    l.peakDb = peak;
    // A line must sound like a voice to the classifier, unless it is clearly
    // the loudest thing in the vocal stem and short (classifier windows are ~1 s).
    if (voice >= 0.12 || (voice >= 0.05 && peak > -12 && l.end - l.start < 1500)) kept.push(l);
  }
  const phrases = kept.map((l) => [Math.max(0, Math.round(l.start)), Math.min(a.durationMs, Math.round(l.end))]);
  const vocals = [];
  for (const [s, e] of phrases) {
    const last = vocals.at(-1);
    if (last && s - last[1] < P.sectionGapMs) last[1] = e;
    else vocals.push([s, e]);
  }
  return { phrases, vocals, eDb, level, kept };
}

/** Syllable attack candidates inside lines. */
export function detectOnsets(a, phrases, level) {
  const n = a.frames,
    rise = new Float32Array(n);
  for (let f = 3; f < n; f++) rise[f] = Math.max(0, level[f] - level[f - 3]);
  const flux = a.vocFlux,
    inPhrase = (t) => phrases.findIndex(([s, e]) => t >= s - 60 && t <= e);
  const fluxActive = [],
    riseActive = [];
  for (let f = 0; f < n; f++)
    if (inPhrase(a.timeOf(f)) >= 0) {
      fluxActive.push(flux[f]);
      riseActive.push(rise[f]);
    }
  const fs = percentile(fluxActive, 0.75) || 1,
    rs = percentile(riseActive, 0.9) || 1;
  const nov = Float32Array.from(flux, (x, f) => x / fs + (0.6 * rise[f]) / rs);
  const out = [];
  const back = Math.round(250 / a.frameMs),
    ahead = Math.round(80 / a.frameMs),
    radius = Math.max(2, Math.round(50 / a.frameMs));
  for (let f = 1; f < n - 1; f++) {
    const t = a.timeOf(f) - P.latencyMs,
      p = inPhrase(t);
    if (p < 0) continue;
    let isMax = true;
    for (let k = -radius; k <= radius && isMax; k++)
      if (k && f + k >= 0 && f + k < n && nov[f + k] > nov[f]) isMax = false;
    if (!isMax) continue;
    let mean = 0,
      c = 0;
    for (let k = Math.max(0, f - back); k <= Math.min(n - 1, f + ahead); k++) {
      mean += nov[k];
      c++;
    }
    mean /= c;
    if (nov[f] < mean * 1.25 + 0.35) continue;
    // Loudness just after the attack: stressed syllables are louder.
    let loud = -Infinity;
    for (let k = f; k < Math.min(n, f + Math.round(120 / a.frameMs)); k++) loud = Math.max(loud, level[k]);
    if (loud < P.activeDb + 4) continue;
    out.push({ t, f, phrase: p, strength: nov[f] * (1 + Math.max(0, loud + 20) / 20) });
  }
  return out;
}

function notePitch(a, t) {
  const f0 = Math.max(0, Math.round((t - a.timeOf(0)) / a.frameMs) + 2),
    ps = [];
  for (let f = f0; f < Math.min(a.frames, f0 + Math.round(140 / a.frameMs)); f++)
    if (Number.isFinite(a.pitch[f]) && a.salience[f] > 0.08) ps.push(a.pitch[f]);
  if (!ps.length) return null;
  ps.sort((x, y) => x - y);
  return ps[ps.length >> 1];
}


const median = (xs) => {
  const s = [...xs].sort((x, y) => x - y);
  return s[s.length >> 1];
};

/**
 * How long the vowel after an attack is sustained, and how much its pitch
 * moves meanwhile. A stable pitch → hold; a steady glide → slide candidate.
 */
export function measureSustain(a, level, t, lineEnd) {
  const frameAt = (ms) => Math.max(0, Math.min(a.frames - 1, Math.round((ms - a.timeOf(0)) / a.frameMs)));
  const limit = Math.min(lineEnd - 30, t + P.holdMaxMs),
    f0 = frameAt(t);
  let peak = -Infinity,
    attack = 0;
  for (let f = f0; f < Math.min(a.frames, f0 + Math.round(150 / a.frameMs)); f++) peak = Math.max(peak, level[f]);
  for (let f = Math.max(0, f0 - 2); f < Math.min(a.frames, f0 + 3); f++) attack = Math.max(attack, a.vocFlux[f]);
  let f = f0 + Math.round(60 / a.frameMs);
  const pitches = [];
  let sal = 0,
    count = 0;
  for (; f < a.frames && a.timeOf(f) < limit; f++) {
    if (level[f] < Math.max(P.activeDb + 2, peak - 10)) break;
    if (a.vocFlux[f] > 0 && f > f0 + Math.round(120 / a.frameMs)) {
      // A strong new attack means a new syllable: the vowel ended.
      let m = 0;
      for (let k = f - 8; k < f; k++) m += a.vocFlux[Math.max(0, k)];
      if (a.vocFlux[f] > (m / 8) * 2.6 && a.vocFlux[f] > attack * 0.25) break;
    }
    if (Number.isFinite(a.pitch[f])) pitches.push(a.pitch[f]);
    sal += a.salience[f];
    count++;
  }
  const duration = Math.min(limit, a.timeOf(f)) - t - 40;
  if (duration < P.holdMinMs || pitches.length < 8 || sal / count <= 0.1) return { holdMs: 0, glide: 0 };
  // Pitch stability around a straight line (a glide is a steady line too).
  const third = Math.max(2, Math.floor(pitches.length / 3)),
    first = median(pitches.slice(0, third)),
    last = median(pitches.slice(-third)),
    glide = last - first;
  const residual = median(pitches.map((p, i) => Math.abs(p - (first + (glide * i) / Math.max(1, pitches.length - 1)))));
  if (residual > 1) return { holdMs: 0, glide: 0 };
  return { holdMs: Math.round(Math.min(duration, P.holdMaxMs) / 10) * 10, glide: Math.abs(glide) >= 1 ? +glide.toFixed(1) : 0 };
}

/** The compact vocal analysis kept with the song (input of verse.mjs). */
export function summarizeVocals(a, audioHash) {
  const { phrases, vocals, level } = detectPhrases(a);
  const onsets = detectOnsets(a, phrases, level).map((o) => {
    const pitch = notePitch(a, o.t),
      { holdMs, glide } = measureSustain(a, level, o.t, phrases[o.phrase][1]);
    return [Math.round(o.t), +o.strength.toFixed(3), o.phrase, pitch == null ? null : +pitch.toFixed(2), holdMs, glide];
  });
  const beats = Array.from(a.beats.times, (b) => Math.round(b));
  return {
    version: ANALYSIS_VERSION,
    audioHash,
    durationMs: a.durationMs,
    bpm: a.beats.bpm,
    beats,
    vocals,
    phrases,
    onsets,
    music: summarizeMusic(a, beats),
  };
}

/**
 * Analysis summary + both verse charts. `verses` keeps the segments an Admin
 * chose (re-generation); without it the AI suggestion is used.
 */
export function generateSong(a, audioHash, verses = null) {
  const analysis = summarizeVocals(a, audioHash);
  const { pack, quality } = generatePack(analysis, verses);
  const voicedMs = analysis.phrases.reduce((s, [x, y]) => s + y - x, 0),
    voicedShare = voicedMs / a.durationMs,
    reasons = [...quality.reasons];
  if (voicedShare < 0.08) reasons.push('Tín hiệu giọng hát quá yếu hoặc quá ngắn');
  return {
    analysis,
    pack,
    quality: { ...quality, passed: quality.passed && !reasons.length, reasons: [...new Set(reasons)], voicedShare: +voicedShare.toFixed(3) },
  };
}
