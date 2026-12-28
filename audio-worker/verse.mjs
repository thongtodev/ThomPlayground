// Verse beatmaps from the vocal analysis summary. Pure JavaScript, so it runs
// in the worker and in the Admin page (instant re-generation after Admin moves
// a segment boundary).
//
// analysis = { version, audioHash, durationMs, bpm, beats, vocals, phrases,
//              onsets: [[t, strength, phrase, pitch|null, holdMs, glide], ...] }
//   t        syllable attack (ms, MP3 clock)
//   strength stress of the syllable (spectral flux × loudness)
//   phrase   index of the sung line
//   pitch    median pitch just after the attack (semitones) or null
//   holdMs   how long the vowel is sustained at a stable or gliding pitch (0 = short)
//   glide    pitch change over that sustain (semitones; a slide candidate)
//
// STAR (Verse 1) and CROWN (Verse 2) follow the same musical rules: keys only
// on sung syllables (main beat, then secondary beats), every key on the rhythm
// grid (sixteenths, or thirds in a line sung in triplets), denser where the
// singer is faster and where the song is at its strongest (music.mjs: quiet
// parts thinner, choruses denser, the bars before a chorus building up), holds
// on sustained vowels, nothing where nobody sings, constant fall speed. Crown keeps more secondary syllables, fast runs, harder lane
// moves, triples, Hold + Tap and more slides. When Verse 2 lacks the rhythm for
// a Crown challenge the generator says so instead of adding filler notes.
import {
  SCHEMA_VERSION,
  GENERATOR_VERSION,
  LANES,
  LEVELS,
  SAME_LANE_GAP_MS,
  finalizeChart,
  validateChart,
  verseErrors,
  packRevision,
  lanesOf,
  RAPID_GAP_MS,
} from './chart.mjs';

// Shortest verse the AI suggestion proposes (Admin may set any length).
const SUGGEST_MIN_MS = 8000;
import { analyzeDifficulty, compareChallenges } from './difficulty.mjs';
import { BEAT_LEAD_MS, lineFeel, pickShaped, snapToGrid, songShape } from './music.mjs';

export const STYLE = {
  star: {
    maxPerSecond: 3.0,
    keepAllRate: 1.3,
    thinning: 0.3,
    minGap: 230,
    weakCut: 0.22,
    quarter: false,
    holdMin: 480,
    holdMax: 2600,
    chordShare: 0.06,
    chordGap: 450,
    tripleShare: 0,
    slideGlide: 3,
    slideMax: 2,
    rapid: false,
    holdTap: false,
    approach: [2000, 2400],
    maxStep: 1,
  },
  crown: {
    maxPerSecond: 5.2,
    keepAllRate: 2.0,
    thinning: 0.62,
    minGap: 165,
    weakCut: 0.1,
    quarter: true,
    holdMin: 420,
    holdMax: 3200,
    chordShare: 0.13,
    chordGap: 360,
    tripleShare: 0.03,
    slideGlide: 1.5,
    slideMax: 10,
    rapid: true,
    holdTap: true,
    approach: [1600, 1900],
    maxStep: 2,
  },
};
const T = 0,
  S = 1,
  P = 2,
  PITCH = 3,
  HOLD = 4,
  GLIDE = 5;

function clipRanges(list, s, e, min = 150) {
  return (list || [])
    .map(([a, b], index) => ({ a: Math.max(a, s), b: Math.min(b, e), index }))
    .filter((r) => r.b - r.a >= min);
}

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
/** Pick playable syllables line by line. */
function selectNotes(analysis, lines, segment, style, level, shape) {
  const beats = analysis.beats || [],
    plans = [],
    chosen = [];
  for (const line of lines) {
    const { a: start, b: end, index } = line;
    // Line edges are found a little after the real attack: keep attacks just
    // before them, but never before the segment.
    const from = Math.max(segment[0], start - 100);
    const sung = analysis.onsets.filter((o) => o[P] === index && o[T] >= from && o[T] <= end - 40);
    // Players tap with the drums: every key goes to the nearest grid point (sixteenths, or thirds
    // when the line is sung in triplets). Star prefers the beat and the half beat.
    const triplet = lineFeel(sung.map((o) => o[T]), beats) === 'triplet',
      byTime = new Map();
    for (const o of sung) {
      const g = snapToGrid(o[T], beats, triplet),
        // far between two grid points: the singer is off the drums, the key is a weak choice
        weight = (g.main || g.half || style.quarter ? g.weight : g.weight * 0.7) * (g.dist > 60 ? 0.6 : 1),
        c = { t: Math.min(end - 40, Math.max(from, g.t)), strength: o[S], score: o[S] * weight, main: g.main, phrase: index, o };
      const twin = byTime.get(c.t); // two syllables on one grid point: the stronger one
      if (!twin || twin.strength < c.strength) byTime.set(c.t, c);
    }
    const cands = [...byTime.values()].sort((x, y) => x.t - y.t);
    // The entry of every line is playable: its first attack near the line start.
    let entry = cands.find((c) => c.t - start < 260);
    if (!entry && start === analysis.phrases[index][0])
      entry = { t: Math.min(end - 40, Math.max(from, snapToGrid(start + 20, beats).t)), strength: 1, score: Infinity, phrase: index, synthetic: true };
    if (entry) {
      entry.score = Infinity;
      if (!cands.includes(entry)) cands.unshift(entry);
    }
    // Fast singing → denser keys, slow singing → sparse keys; then the song's shape: quiet parts
    // thinner, choruses denser (never more keys than syllables, never past the ceiling).
    const scale = shape.at((start + end) / 2).scale,
      seconds = Math.max(0.25, (end - start) / 1000),
      rate = sung.length / seconds,
      base = rate <= style.keepAllRate ? rate : Math.min(style.maxPerSecond, style.keepAllRate + (rate - style.keepAllRate) * style.thinning);
    plans.push({ line, cands, scale, base: base * seconds, cap: Math.min(cands.length, style.maxPerSecond * 1.2 * seconds) });
  }
  // The keys move to where the song is strong; the verse keeps as many keys as before.
  const lists = pickShaped(plans, ({ line, cands, scale }, budget) => {
    const { b: end } = line,
      perSecond = style.maxPerSecond * Math.max(1, scale);
    const picked = [];
    const ok = (c) => picked.every((x) => Math.abs(x.t - c.t) >= style.minGap) && picked.filter((x) => Math.abs(x.t - c.t) < 1000).length < perSecond * 2 - 1;
    const top = Math.max(1e-9, ...cands.filter((c) => Number.isFinite(c.score)).map((c) => c.score));
    // Main-beat syllables first, then secondary ones (by stress).
    for (const c of [...cands].sort((x, y) => y.score - x.score || x.t - y.t)) {
      if (picked.length >= budget) break;
      if (Number.isFinite(c.score) && c.score < top * style.weakCut) continue;
      if (ok(c)) picked.push(c);
    }
    picked.sort((x, y) => x.t - y.t);
    return picked.map((c) => ({ ...c, end }));
  });
  for (const list of lists) chosen.push(...list);
  // Density limits across lines (per beat, mobile-playable).
  const out = [],
    { beatsPer2s, beatsPer1s } = LEVELS[level];
  for (const c of chosen) {
    if (c.t < segment[0] || c.t > segment[1] - 60) continue;
    if (out.length && c.t - out.at(-1).t < style.minGap) continue;
    if (out.filter((x) => c.t - x.t < 2000).length >= beatsPer2s - 1) continue;
    if (out.filter((x) => c.t - x.t < 1000).length >= beatsPer1s - 1) continue;
    out.push(c);
  }
  return out;
}

/** Sustained vowels become holds, never across the next key or the line/segment end. */
function assignHolds(notes, style, segmentEnd) {
  notes.forEach((n, i) => {
    if (!n.o) return;
    const next = notes[i + 1]?.t ?? Infinity,
      room = Math.min(next - 180, n.end - 30, segmentEnd - 30) - n.t,
      d = Math.min(n.o[HOLD], room, style.holdMax);
    if (n.o[HOLD] >= style.holdMin && d >= style.holdMin) {
      n.hold = Math.round(d / 10) * 10;
      n.glide = n.o[GLIDE] || 0;
    }
  });
}

/** Fast runs (Crown): three or more syllables ≤ RAPID_GAP_MS apart inside one line. */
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

/** Melody-following lanes; Star moves by neighbours, Crown jumps and climbs (further in choruses). */
function assignLanes(notes, style, seed, shape) {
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
    // A repeated line (same rhythm and contour) reuses its earlier lane pattern.
    const twin = patterns.find(
      (p) =>
        iois.length >= 2 &&
        p.iois.length === iois.length &&
        p.iois.every((x, i) => Math.abs(x - iois[i]) < 90) &&
        p.contour.filter((c, i) => c === contour[i]).length >= contour.length * 0.6,
    );
    if (twin && usable(twin.lanes[0], group[0])) {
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
      if (n.rapid && style.rapid) {
        // Fast runs: a staircase along a rising/falling melody, else alternating.
        if (Math.abs(d) >= 0.75) climb = Math.sign(d);
        step = Math.abs(d) >= 0.75 || n.rapid.length >= 5 ? climb : toggle;
        if (lane + step < 0 || lane + step >= LANES) climb = -climb;
        toggle = -toggle;
      } else if (Math.abs(d) >= 0.75) {
        const wide = ['high', 'peak'].includes(shape.at(n.t).level);
        step = Math.sign(d) * Math.min(style.maxStep, Math.abs(d) >= (wide ? 3 : 5) ? 2 : 1);
      }
      else {
        step = toggle; // repeated pitch: rock between two neighbouring lanes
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
  return all.every((x) => x === self || x.lane !== lane || endOf(x) <= from - SAME_LANE_GAP_MS - 20 || x.t >= to + SAME_LANE_GAP_MS + 20) &&
    all.every((x) => x === self || x.slideTo == null || !pathOf(x).includes(lane) || endOf(x) <= from - SAME_LANE_GAP_MS - 20 || x.t >= to + SAME_LANE_GAP_MS + 20);
}

/** Holds whose pitch glides become slides (the finger follows the melody). */
function assignSlides(notes, style) {
  const cands = notes.filter((n) => n.hold && !n.chord && Math.abs(n.glide || 0) >= style.slideGlide).sort((a, b) => Math.abs(b.glide) - Math.abs(a.glide));
  let count = 0;
  for (const n of cands) {
    if (count >= style.slideMax) break;
    const dir = Math.sign(n.glide),
      dist = style.maxStep > 1 && Math.abs(n.glide) >= 5 ? 2 : 1;
    let to = n.lane + dir * dist;
    if (to < 0 || to >= LANES) to = n.lane + dir;
    if (to < 0 || to >= LANES || to === n.lane) continue;
    const path = lanesOf({ type: 'slide', lane: n.lane, toLane: to });
    if (!path.every((l) => l === n.lane || laneFree(notes, l, n.t, endOf(n), n))) continue;
    n.slideTo = to;
    count++;
  }
}

/** Doubles on stressed, isolated syllables (mostly in the strong parts); Crown upgrades the strongest to Triples. */
function assignChords(notes, style, level, shape) {
  const sorted = [...notes].sort((x, y) => x.t - y.t);
  const isolated = sorted.filter((n, i) => {
    const prev = sorted[i - 1],
      next = sorted[i + 1];
    return n.slideTo == null && !n.rapid && (!prev || n.t - endOf(prev) >= style.chordGap) && (!next || next.t - endOf(n) >= Math.min(style.chordGap, 260) || (!n.hold && next.t - n.t >= style.chordGap));
  });
  if (!isolated.length) return;
  const strength = (n) => (Number.isFinite(n.score) ? n.score : n.strength || 0) * (0.55 + 0.9 * shape.at(n.t).intensity);
  const ranked = [...isolated].sort((x, y) => strength(y) - strength(x) || x.t - y.t);
  const budget = Math.max(1, Math.floor(sorted.length * style.chordShare)),
    triples = Math.floor(sorted.length * style.tripleShare),
    cut = strength(ranked[Math.min(ranked.length - 1, Math.floor(ranked.length * 0.4))]),
    spacing = level === 'crown' ? 1800 : 3200,
    chosen = [];
  const phrasesUsed = new Map();
  for (const n of ranked) {
    if (chosen.length >= budget) break;
    if (strength(n) < cut && chosen.length) break;
    if ((phrasesUsed.get(n.phrase) || 0) >= (level === 'crown' ? 2 : 1)) continue;
    if (chosen.some((c) => Math.abs(c.t - n.t) < spacing)) continue;
    const order = [n.lane + 2, n.lane - 2, 3 - n.lane, n.lane + 1, n.lane - 1, n.lane + 3, n.lane - 3].filter(
      (l, i, all) => l >= 0 && l < LANES && l !== n.lane && all.indexOf(l) === i,
    );
    const mates = [];
    const want = chosen.filter((c) => c.size === 3).length < triples ? 3 : 2;
    for (const l of order) {
      if (mates.length + 1 >= want) break;
      if (laneFree(notes, l, n.t, endOf(n), n)) mates.push(l);
    }
    if (!mates.length) continue;
    chosen.push({ t: n.t, size: mates.length + 1 });
    phrasesUsed.set(n.phrase, (phrasesUsed.get(n.phrase) || 0) + 1);
    n.chord = true;
    for (const l of mates) notes.push({ t: n.t, lane: l, phrase: n.phrase, hold: n.hold || 0, chord: true, mateOf: n });
  }
}

/** Crown: during a long held vowel, taps on the main beats in another lane (Hold + Tap). */
function assignHoldTaps(notes, analysis, segment) {
  const beats = analysis.beats || [],
    added = [];
  for (const n of [...notes]) {
    if (!n.hold || n.slideTo != null || n.chord || n.hold < 1000) continue;
    const inside = beats.map((b) => b - BEAT_LEAD_MS).filter((b) => b > n.t + 350 && b < endOf(n) - 200 && b < segment[1] - 100).slice(0, 2);
    for (const b of inside) {
      if (notes.some((x) => x !== n && Math.abs(x.t - b) < 200)) continue;
      const lanes = [n.lane + 2, n.lane - 2, n.lane + 3, n.lane - 3, n.lane + 1, n.lane - 1].filter((l) => l >= 0 && l < LANES);
      const lane = lanes.find((l) => laneFree(notes, l, b, b, null));
      if (lane == null) continue;
      const tap = { t: b, lane, phrase: n.phrase, hold: 0, holdTap: true };
      notes.push(tap);
      added.push(tap);
    }
  }
  return added.length;
}

function approachFor(notes, lines, style) {
  const voiced = lines.reduce((s, l) => s + l.b - l.a, 0) / 1000 || 1,
    rate = notes.length / voiced,
    [lo, hi] = style.approach;
  return Math.max(lo, Math.min(hi, Math.round((hi - 140 * rate) / 50) * 50));
}

/** Drop the notes that break a playability rule, earliest first (safety net). */
export function repairChart(chart) {
  const base = validateChart({ ...chart, notes: [] }).errors.filter((e) => e !== 'Beatmap không có nốt');
  if (base.length) return chart;
  const fails = (k) => !validateChart({ ...chart, notes: chart.notes.slice(0, k) }).passed;
  for (let guard = 0; guard < 300 && chart.notes.length && fails(chart.notes.length); guard++) {
    let lo = 1,
      hi = chart.notes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (fails(mid)) hi = mid;
      else lo = mid + 1;
    }
    const bad = chart.notes[lo - 1];
    // A broken chord loses its extra key; anything else is removed.
    chart = finalizeChart({ ...chart, notes: chart.notes.filter((n) => n !== bad) });
  }
  return chart;
}

/** One segment chart: STAR for Verse 1, CROWN for Verse 2. */
export function generateVerseChart(analysis, segment, level) {
  const style = STYLE[level],
    { verse } = LEVELS[level],
    [s, e] = segment,
    lines = clipRanges(analysis.phrases, s, e),
    shape = songShape(analysis);
  const notes = selectNotes(analysis, lines, segment, style, level, shape);
  assignHolds(notes, style, e);
  if (style.rapid) markRuns(notes);
  assignLanes(notes, style, parseInt(analysis.audioHash.slice(0, 8), 16) + verse, shape);
  assignSlides(notes, style);
  assignChords(notes, style, level, shape);
  if (style.holdTap) assignHoldTaps(notes, analysis, segment);
  const approachMs = approachFor(notes, lines, style);
  let chart = finalizeChart({
    schemaVersion: SCHEMA_VERSION,
    generatorVersion: GENERATOR_VERSION,
    songId: analysis.audioHash,
    audioHash: analysis.audioHash,
    difficulty: level,
    verse,
    durationMs: analysis.durationMs,
    startMs: s,
    endMs: e,
    approachMs,
    hitWindowMs: 150,
    bpm: analysis.bpm,
    beats: (analysis.beats || []).filter((b) => b >= s && b < e),
    vocals: clipRanges(analysis.vocals, s, e, 1).map((r) => [r.a, r.b]),
    phrases: lines.map((r) => [r.a, r.b]),
    notes: notes.map((n) => {
      const type = n.slideTo != null && !n.chord ? 'slide' : n.hold ? 'hold' : n.rapid && !n.chord ? 'rapid' : 'tap';
      return { lane: n.lane, atMs: n.t, durationMs: n.hold || 0, type, ...(type === 'slide' ? { toLane: n.slideTo } : {}) };
    }),
    source: 'generator',
  });
  chart = repairChart(chart);
  const quality = validateChart(chart, { audioHash: analysis.audioHash, durationMs: analysis.durationMs, level });
  const reasons = [...quality.errors],
    voicedShare = quality.stats.voicedMs / Math.max(1, e - s);
  if (voicedShare < 0.2) reasons.push((verse === 2 ? 'Crown' : 'Star') + ': đoạn này gần như không có giọng hát');
  if (chart.notes.length < Math.max(6, quality.stats.voicedMs / 2500)) reasons.push((verse === 2 ? 'Crown' : 'Star') + ': quá ít nốt nhận diện được từ giọng hát');
  chart.difficultyReport = analyzeDifficulty(chart);
  chart.review = { needed: reasons.length > 0, reasons };
  return { chart, quality: { ...quality, passed: quality.passed && !reasons.length, reasons, voicedShare: +voicedShare.toFixed(3) } };
}

/** Onsets per second inside [s, e], weighted by stress. */
function rhythmDensity(analysis, s, e) {
  const inside = analysis.onsets.filter((o) => o[T] >= s && o[T] < e);
  return inside.length / Math.max(1, (e - s) / 1000);
}

/**
 * AI suggestion of the two segments from the vocal analysis. Verse 1 starts at
 * the first sung line; Verse 2 is the densest later window (often the chorus
 * or the rap). Ends fall on the longest breath between lines. Admin decides.
 */
export function suggestVerses(analysis, { minMs = 25000, maxMs = 60000, aimMs = 40000 } = {}) {
  const ph = analysis.phrases || [],
    dur = analysis.durationMs;
  if (!ph.length) return null;
  const windowFrom = (i, floor, min = minMs, max = maxMs) => {
    const start = Math.max(floor, ph[i][0] - 1200, 0);
    if (ph[i][0] < floor) return null;
    let best = null;
    for (let j = i; j < ph.length; j++) {
      const span = ph[j][1] - start;
      if (span > max) break;
      if (span < min) continue;
      const gap = (ph[j + 1]?.[0] ?? dur) - ph[j][1],
        rank = Math.min(gap, 4000) - Math.abs(span - aimMs) / 20;
      if (!best || rank > best.rank) best = { j, rank };
    }
    if (!best) {
      // Short song or a long line: take what fits.
      let j = i;
      while (j + 1 < ph.length && ph[j + 1][1] - start <= max) j++;
      if (ph[j][1] - start < SUGGEST_MIN_MS) return null;
      best = { j };
    }
    const after = ph[best.j + 1]?.[0] ?? dur;
    const end = Math.min(dur, ph[best.j][1] + 600, Math.max(ph[best.j][1] + 80, after - 100));
    return [Math.round(start), Math.round(end)];
  };
  for (const [min, max] of [
    [minMs, maxMs],
    [18000, 35000],
    [SUGGEST_MIN_MS, 25000],
  ]) {
    const v1 = windowFrom(0, 0, min, max);
    if (!v1) continue;
    let best = null;
    for (let i = 1; i < ph.length; i++) {
      if (ph[i][0] - 1200 < v1[1] && ph[i][0] < v1[1] + 1) continue;
      const v2 = windowFrom(i, v1[1], min, max);
      if (!v2) continue;
      const sectionStart = i > 0 && ph[i][0] - ph[i - 1][1] >= 1500;
      const rank = rhythmDensity(analysis, v2[0], v2[1]) * (sectionStart ? 1.1 : 1);
      if (!best || rank > best.rank) best = { v2, rank };
    }
    if (best) return [v1, best.v2];
  }
  return null;
}

/** Both challenges of a song. verses default to the AI suggestion. */
export function generatePack(analysis, verses = null) {
  const chosen = verses || suggestVerses(analysis);
  if (!chosen) {
    return {
      pack: null,
      quality: { passed: false, errors: [], reasons: ['Không tìm được hai đoạn có giọng hát để làm Star và Crown'], warnings: [] },
    };
  }
  const errs = verseErrors(chosen, analysis.durationMs);
  if (errs.length) return { pack: null, quality: { passed: false, errors: errs, reasons: errs, warnings: [] } };
  const star = generateVerseChart(analysis, chosen[0], 'star'),
    crown = generateVerseChart(analysis, chosen[1], 'crown');
  const warnings = [...star.quality.warnings, ...crown.quality.warnings, ...compareChallenges(star.chart.difficultyReport, crown.chart.difficultyReport)];
  const pack = {
    schemaVersion: SCHEMA_VERSION,
    audioHash: analysis.audioHash,
    verses: chosen,
    star: star.chart,
    crown: crown.chart,
  };
  pack.revision = packRevision(pack.star, pack.crown);
  const reasons = [...star.quality.reasons, ...crown.quality.reasons];
  return {
    pack,
    quality: {
      passed: star.quality.passed && crown.quality.passed,
      errors: [...star.quality.errors, ...crown.quality.errors],
      reasons,
      warnings: [...new Set(warnings)],
      suggested: !verses,
      star: { stats: star.quality.stats, difficulty: star.chart.difficultyReport, voicedShare: star.quality.voicedShare },
      crown: { stats: crown.quality.stats, difficulty: crown.chart.difficultyReport, voicedShare: crown.quality.voicedShare },
    },
  };
}

/** Validate a whole pack (Admin save, worker, local library). */
export function validatePack(pack, expect = {}) {
  const errors = [],
    warnings = [];
  if (!pack || pack.schemaVersion !== SCHEMA_VERSION) return { passed: false, errors: ['Sai phiên bản định dạng'], warnings };
  const star = validateChart(pack.star, { ...expect, level: 'star' }),
    crown = validateChart(pack.crown, { ...expect, level: 'crown' });
  errors.push(...star.errors.map((e) => 'Star: ' + e), ...crown.errors.map((e) => 'Crown: ' + e));
  errors.push(...verseErrors([[pack.star?.startMs, pack.star?.endMs], [pack.crown?.startMs, pack.crown?.endMs]], pack.star?.durationMs));
  if (pack.star && pack.crown) warnings.push(...compareChallenges(analyzeDifficulty(pack.star), analyzeDifficulty(pack.crown)));
  return { passed: !errors.length, errors, warnings, star, crown };
}
