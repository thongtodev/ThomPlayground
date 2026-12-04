// Note Highway full-song chart generator. Pure JavaScript: runs in Admin, in the
// local player (bundled library) and in Node tests.
//
// Input: the audio analysis summary the Piano Tiles worker already produces for
// the whole MP3 (audio-worker/analysis.mjs, stored as analysis.json / piano_jobs.analysis):
//   { audioHash, durationMs, bpm, beats: [ms], vocals: [[s,e]], phrases: [[s,e]],
//     onsets: [[t, strength, phrase, pitch|null, holdMs, glide], ...] }
// Nothing is re-analysed and no note is random:
//   * sung/rapped syllables (onsets) give the notes, line by line, across the whole song;
//   * density follows the singer: fast lines keep more syllables, slow lines fewer;
//   * a sustained vowel (holdMs) becomes a Hold, a gliding one (glide) a Slide;
//   * three or more syllables ≤ 260 ms apart (rap, fast runs) become a Rapid stream;
//   * stressed, isolated syllables become Double/Triple chords (accents);
//   * instrumental breaks between sung lines (≥ 4 s) follow the beat grid at half density;
//   * silence before the first line and after the last one stays empty.
// One balanced chart per song (no difficulty levels). A new generation is a new chart version.
import { lanesOf, RAPID_GAP_MS, SAME_LANE_GAP_MS } from '../../../audio-worker/chart.mjs';
import { DEFAULT_APPROACH_MS, DENSITY, GAME_TYPE, HIT_WINDOW_MS, LANES, NH_GENERATOR_VERSION, NH_SCHEMA_VERSION } from './config.js';
import { finalizeChart, repairChart, validateChart } from './chart.js';
import { analyzeChart } from './difficulty.js';

export const STYLE = Object.freeze({
  maxPerSecond: 4.2, // ceiling of keys per second inside a sung line
  keepAllRate: 1.7, // lines slower than this keep every syllable
  thinning: 0.5, // share of the extra syllables kept above keepAllRate
  minGap: 185,
  weakCut: 0.14, // syllables weaker than this share of the line's strongest are skipped
  holdMin: 450,
  holdMax: 3200,
  chordShare: 0.09,
  chordGap: 380,
  tripleShare: 0.02,
  slideGlide: 2,
  slideShare: 0.05,
  maxStep: 2,
  breakMinMs: 4000, // instrumental gap long enough to follow the beat
  breakEveryBeats: 2,
  approach: [1700, 2300],
});
const T = 0,
  S = 1,
  P = 2,
  PITCH = 3,
  HOLD = 4,
  GLIDE = 5;

function nearestIndex(sorted, t) {
  let lo = 0,
    hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
/** Main beat, half or quarter beat nearest t (snapped only when close). */
function gridOf(beats, t) {
  if (beats.length < 2) return { snap: t, weight: 1, main: false };
  const i = nearestIndex(beats, t),
    cands = [];
  for (const j of [i - 1, i]) {
    if (j < 0 || j + 1 >= beats.length) continue;
    const a = beats[j],
      b = beats[j + 1];
    cands.push([a, 1.6, true], [(a + b) / 2, 1.2, false], [b, 1.6, true], [a + (b - a) / 4, 1, false], [a + (3 * (b - a)) / 4, 1, false]);
  }
  let best = null;
  for (const c of cands) if (!best || Math.abs(c[0] - t) < Math.abs(best[0] - t)) best = c;
  if (!best || Math.abs(best[0] - t) > 28) return { snap: t, weight: 1, main: false };
  return { snap: Math.round(best[0]), weight: best[1], main: best[2] };
}

/** Playable syllables of every sung line. */
function selectSung(analysis, style) {
  const beats = analysis.beats || [],
    phrases = analysis.phrases || [],
    chosen = [];
  phrases.forEach(([start, end], index) => {
    const from = Math.max(0, start - 100);
    const cands = (analysis.onsets || [])
      .filter((o) => o[P] === index && o[T] >= from && o[T] <= end - 40)
      .map((o) => {
        const g = gridOf(beats, o[T]);
        return { t: Math.min(end - 40, Math.max(from, g.snap)), strength: o[S], score: o[S] * g.weight, phrase: index, o, end };
      });
    let entry = cands.find((c) => c.t - start < 260);
    if (entry) entry.score = Infinity;
    const seconds = Math.max(0.25, (end - start) / 1000),
      rate = cands.length / seconds,
      target = rate <= style.keepAllRate ? rate : Math.min(style.maxPerSecond, style.keepAllRate + (rate - style.keepAllRate) * style.thinning),
      budget = Math.max(1, Math.round(target * seconds));
    const top = Math.max(1e-9, ...cands.filter((c) => Number.isFinite(c.score)).map((c) => c.score));
    const picked = [];
    for (const c of [...cands].sort((x, y) => y.score - x.score || x.t - y.t)) {
      if (picked.length >= budget) break;
      if (Number.isFinite(c.score) && c.score < top * style.weakCut) continue;
      if (picked.every((x) => Math.abs(x.t - c.t) >= style.minGap)) picked.push(c);
    }
    picked.sort((x, y) => x.t - y.t);
    chosen.push(...picked);
  });
  return chosen;
}

/** Instrumental breaks between sung lines: every other beat, a little softer. */
function selectBreaks(analysis, style) {
  const beats = analysis.beats || [],
    phrases = analysis.phrases || [],
    out = [];
  for (let i = 0; i + 1 < phrases.length; i++) {
    const a = phrases[i][1] + 450,
      b = phrases[i + 1][0] - 450;
    if (b - a < style.breakMinMs - 900) continue;
    const inside = beats.filter((t) => t >= a && t <= b);
    inside.forEach((t, k) => {
      if (k % style.breakEveryBeats === 0) out.push({ t: Math.round(t), strength: 0.5, score: 0.5, phrase: -1 - i, beat: true, end: b + 300 });
    });
  }
  return out;
}

/** Density limits per beat across the whole song. */
function limitDensity(notes, style) {
  const out = [];
  for (const c of notes) {
    if (out.length && c.t - out.at(-1).t < style.minGap) continue;
    if (out.filter((x) => c.t - x.t < 2000).length >= DENSITY.per2s - 2) continue;
    if (out.filter((x) => c.t - x.t < 1000).length >= DENSITY.per1s - 2) continue;
    out.push(c);
  }
  return out;
}

function assignHolds(notes, style, durationMs) {
  notes.forEach((n, i) => {
    if (!n.o) return;
    const next = notes[i + 1]?.t ?? Infinity,
      room = Math.min(next - 180, n.end - 30, durationMs - 30) - n.t,
      d = Math.min(n.o[HOLD], room, style.holdMax);
    if (n.o[HOLD] >= style.holdMin && d >= style.holdMin) {
      n.hold = Math.round(d / 10) * 10;
      n.glide = n.o[GLIDE] || 0;
    }
  });
}

function markRuns(notes) {
  let run = [];
  const flush = () => {
    if (run.length >= 3) for (const n of run) if (!n.hold) n.rapid = run;
    run = [];
  };
  notes.forEach((n, i) => {
    const prev = notes[i - 1];
    if (prev && prev.phrase === n.phrase && n.t - prev.t <= RAPID_GAP_MS && !prev.hold) run.push(n);
    else {
      flush();
      run = [n];
    }
  });
  flush();
}

/** Lanes follow the melody: up the highway when the pitch rises, a repeated line reuses its pattern. */
function assignLanes(notes, style, seed) {
  const laneEnd = Array(LANES).fill(-Infinity),
    patterns = [];
  const usable = (l, n) => n.t - laneEnd[l] >= SAME_LANE_GAP_MS + 20;
  const place = (n, l) => {
    n.lane = l;
    laneEnd[l] = n.t + (n.hold || 0);
  };
  let lane = seed % LANES,
    toggle = seed & 4 ? 1 : -1,
    lastPitch = null,
    sameRun = 0,
    climb = 1;
  const groups = [];
  for (const n of notes) {
    if (groups.at(-1)?.[0].phrase !== n.phrase) groups.push([]);
    groups.at(-1).push(n);
  }
  for (const group of groups) {
    const iois = group.slice(1).map((n, i) => n.t - group[i].t),
      contour = group.slice(1).map((n, i) => (n.o?.[PITCH] == null || group[i].o?.[PITCH] == null ? 0 : Math.sign(Math.round(n.o[PITCH] - group[i].o[PITCH]))));
    const twin = patterns.find(
      (p) =>
        iois.length >= 2 &&
        p.iois.length === iois.length &&
        p.iois.every((x, i) => Math.abs(x - iois[i]) < 90) &&
        p.contour.filter((c, i) => c === contour[i]).length >= contour.length * 0.6,
    );
    if (twin && group.every((n, i) => usable(twin.lanes[i], n))) {
      group.forEach((n, i) => place(n, twin.lanes[i]));
      lane = group.at(-1).lane;
      lastPitch = group.at(-1).o?.[PITCH] ?? lastPitch;
      patterns.push({ iois, contour, lanes: twin.lanes });
      continue;
    }
    for (const n of group) {
      const pitch = n.o?.[PITCH] ?? null,
        d = pitch != null && lastPitch != null ? pitch - lastPitch : 0;
      let step;
      if (n.rapid) {
        if (Math.abs(d) >= 0.75) climb = Math.sign(d);
        step = Math.abs(d) >= 0.75 || n.rapid.length >= 5 ? climb : toggle;
        if (lane + step < 0 || lane + step >= LANES) climb = -climb;
        toggle = -toggle;
      } else if (n.beat) {
        step = toggle * (sameRun % 2 ? 2 : 1);
        toggle = -toggle;
      } else if (Math.abs(d) >= 0.75) step = Math.sign(d) * Math.min(style.maxStep, Math.abs(d) >= 5 ? 2 : 1);
      else {
        step = toggle;
        toggle = -toggle;
      }
      let target = lane + step;
      if (target < 0 || target >= LANES) target = lane - step;
      target = Math.max(0, Math.min(LANES - 1, target));
      if (target === lane && sameRun >= 1) target = lane + (lane < 2 ? 1 : -1);
      if (!usable(target, n)) {
        const order = [target, lane + toggle, lane - toggle, lane + 1, lane - 1, lane + 2, lane - 2, lane].filter((l) => l >= 0 && l < LANES);
        target = order.find((l) => usable(l, n)) ?? [0, 1, 2, 3].reduce((best, l) => (laneEnd[l] < laneEnd[best] ? l : best), 0);
      }
      sameRun = target === lane ? sameRun + 1 : 0;
      place(n, target);
      lane = target;
      if (pitch != null) lastPitch = pitch;
    }
    patterns.push({ iois, contour, lanes: group.map((n) => n.lane) });
  }
}

const endOf = (n) => n.t + (n.hold || 0);
const pathOf = (n) => lanesOf({ type: n.slideTo != null ? 'slide' : 'tap', lane: n.lane, toLane: n.slideTo });
function laneFree(all, lane, from, to, self) {
  const clear = (x) => endOf(x) <= from - SAME_LANE_GAP_MS - 20 || x.t >= to + SAME_LANE_GAP_MS + 20;
  return all.every((x) => x === self || x.lane !== lane || clear(x)) && all.every((x) => x === self || x.slideTo == null || !pathOf(x).includes(lane) || clear(x));
}

function assignSlides(notes, style) {
  const cands = notes.filter((n) => n.hold && !n.chord && Math.abs(n.glide || 0) >= style.slideGlide).sort((a, b) => Math.abs(b.glide) - Math.abs(a.glide));
  const cap = Math.max(1, Math.round(notes.length * style.slideShare));
  let count = 0;
  for (const n of cands) {
    if (count >= cap) break;
    const dir = Math.sign(n.glide),
      dist = Math.abs(n.glide) >= 5 ? 2 : 1;
    let to = n.lane + dir * dist;
    if (to < 0 || to >= LANES) to = n.lane + dir;
    if (to < 0 || to >= LANES) to = n.lane - dir;
    if (to < 0 || to >= LANES || to === n.lane) continue;
    const path = lanesOf({ type: 'slide', lane: n.lane, toLane: to });
    if (!path.every((l) => l === n.lane || laneFree(notes, l, n.t, endOf(n), n))) continue;
    n.slideTo = to;
    count++;
  }
}

/** Accents: Doubles on stressed isolated syllables, the strongest become Triples. */
function assignChords(notes, style) {
  const sorted = [...notes].sort((x, y) => x.t - y.t);
  const isolated = sorted.filter((n, i) => {
    const prev = sorted[i - 1],
      next = sorted[i + 1];
    return n.slideTo == null && !n.rapid && (!prev || n.t - endOf(prev) >= style.chordGap) && (!next || next.t - endOf(n) >= Math.min(style.chordGap, 260) || (!n.hold && next.t - n.t >= style.chordGap));
  });
  if (!isolated.length) return;
  const strength = (n) => (Number.isFinite(n.score) ? n.score : n.strength || 0);
  const ranked = [...isolated].sort((x, y) => strength(y) - strength(x) || x.t - y.t);
  const budget = Math.max(1, Math.floor(sorted.length * style.chordShare)),
    triples = Math.floor(sorted.length * style.tripleShare),
    cut = strength(ranked[Math.min(ranked.length - 1, Math.floor(ranked.length * 0.45))]),
    chosen = [];
  const perPhrase = new Map();
  for (const n of ranked) {
    if (chosen.length >= budget) break;
    if (strength(n) < cut && chosen.length) break;
    if ((perPhrase.get(n.phrase) || 0) >= 2) continue;
    if (chosen.some((c) => Math.abs(c.t - n.t) < 1800)) continue;
    const order = [n.lane + 2, n.lane - 2, 3 - n.lane, n.lane + 1, n.lane - 1, n.lane + 3, n.lane - 3].filter((l, i, all) => l >= 0 && l < LANES && l !== n.lane && all.indexOf(l) === i);
    const want = chosen.filter((c) => c.size === 3).length < triples ? 3 : 2,
      mates = [];
    for (const l of order) {
      if (mates.length + 1 >= want) break;
      if (laneFree(notes, l, n.t, endOf(n), n)) mates.push(l);
    }
    if (!mates.length) continue;
    chosen.push({ t: n.t, size: mates.length + 1 });
    perPhrase.set(n.phrase, (perPhrase.get(n.phrase) || 0) + 1);
    n.chord = true;
    for (const l of mates) notes.push({ t: n.t, lane: l, phrase: n.phrase, hold: n.hold || 0, chord: true });
  }
}

/** During a long held vowel: taps on the main beats in another lane (Hold + Tap). */
function assignHoldTaps(notes, analysis) {
  const beats = analysis.beats || [];
  for (const n of [...notes]) {
    if (!n.hold || n.slideTo != null || n.chord || n.hold < 1100) continue;
    const inside = beats.filter((b) => b > n.t + 380 && b < endOf(n) - 220).slice(0, 2);
    for (const b of inside) {
      if (notes.some((x) => x !== n && Math.abs(x.t - b) < 220)) continue;
      const lane = [n.lane + 2, n.lane - 2, n.lane + 3, n.lane - 3, n.lane + 1, n.lane - 1].filter((l) => l >= 0 && l < LANES).find((l) => laneFree(notes, l, b, b, null));
      if (lane != null) notes.push({ t: Math.round(b), lane, phrase: n.phrase, hold: 0, holdTap: true });
    }
  }
}

function approachFor(notes, analysis, style) {
  const voiced = (analysis.phrases || []).reduce((s, [a, b]) => s + b - a, 0) / 1000 || 1,
    rate = notes.length / voiced,
    [lo, hi] = style.approach;
  return Math.max(lo, Math.min(hi, Math.round((hi - 130 * rate) / 50) * 50)) || DEFAULT_APPROACH_MS;
}

/**
 * The whole-song chart of one MP3. Returns { chart, quality }.
 * quality: { passed, errors, warnings, reasons, stats, coverage }.
 */
export function generateChart(analysis, { style = STYLE } = {}) {
  if (!analysis?.audioHash || !(analysis.durationMs > 0)) throw Error('Thiếu dữ liệu phân tích âm thanh của bài');
  let notes = [...selectSung(analysis, style), ...selectBreaks(analysis, style)].sort((a, b) => a.t - b.t);
  notes = limitDensity(notes, style);
  assignHolds(notes, style, analysis.durationMs);
  markRuns(notes);
  assignLanes(notes, style, parseInt(analysis.audioHash.slice(0, 8), 16));
  assignSlides(notes, style);
  assignChords(notes, style);
  assignHoldTaps(notes, analysis);
  let chart = finalizeChart({
    schemaVersion: NH_SCHEMA_VERSION,
    game: GAME_TYPE,
    generatorVersion: NH_GENERATOR_VERSION,
    songId: analysis.audioHash,
    audioHash: analysis.audioHash,
    durationMs: analysis.durationMs,
    approachMs: approachFor(notes, analysis, style),
    hitWindowMs: HIT_WINDOW_MS,
    bpm: analysis.bpm || 0,
    beats: analysis.beats || [],
    phrases: analysis.phrases || [],
    notes: notes.map((n) => {
      const type = n.slideTo != null && !n.chord ? 'slide' : n.hold ? 'hold' : n.rapid && !n.chord ? 'rapid' : 'tap';
      return { lane: n.lane, atMs: n.t, durationMs: type === 'hold' || type === 'slide' ? n.hold : 0, type, ...(type === 'slide' ? { toLane: n.slideTo } : {}) };
    }),
    source: 'generator',
  });
  chart = repairChart(chart);
  const quality = validateChart(chart, { audioHash: analysis.audioHash, durationMs: analysis.durationMs });
  chart.difficultyReport = analyzeChart(chart);
  const reasons = [...quality.errors];
  const sung = (analysis.phrases || []).reduce((s, [a, b]) => s + b - a, 0);
  if (sung < analysis.durationMs * 0.15) reasons.push('Bài gần như không có giọng hát: chart cần Admin kiểm tra');
  if (chart.notes.length < Math.max(20, analysis.durationMs / 6000)) reasons.push('Quá ít nốt nhận diện được từ bài hát');
  const covered = chart.notes.length ? (chart.notes.at(-1).atMs - chart.notes[0].atMs) / analysis.durationMs : 0;
  chart.review = { needed: reasons.length > 0, reasons };
  return { chart, quality: { ...quality, passed: quality.passed && !reasons.length, reasons, coverage: +covered.toFixed(3) } };
}
