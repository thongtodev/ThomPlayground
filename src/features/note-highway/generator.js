// Note Highway full-song chart generator. Pure JavaScript: runs in Admin, in the
// local player (bundled library) and in Node tests.
//
// Input: the audio analysis summary the Piano Tiles worker already produces for
// the whole MP3 (audio-worker/analysis.mjs, stored as analysis.json / piano_jobs.analysis):
//   { audioHash, durationMs, bpm, beats: [ms], vocals: [[s,e]], phrases: [[s,e]],
//     onsets: [[t, strength, phrase, pitch|null, holdMs, glide], ...] }
// Nothing is re-analysed and no note is random:
//   * sung/rapped syllables (onsets) give the notes, line by line, across the whole song;
//   * every key sits on the rhythm grid (sixteenths, or thirds in a line sung in triplets);
//   * density follows the singer (fast lines keep more syllables, slow lines fewer) and the song's
//     shape (audio-worker/music.mjs): quiet parts thinner, choruses denser, the last big chorus
//     densest, the two bars before a chorus building up; the overall amount stays the same;
//   * a sustained vowel (holdMs) becomes a Hold (Đêm Diễn has no Slide keys);
//   * three or more syllables ≤ 260 ms apart (rap, fast runs) become a Rapid stream;
//   * stressed, isolated syllables become Double chords (accents; no Triples), mostly in choruses;
//   * instrumental parts (breaks between lines ≥ 4 s, and the intro and outro while the music is
//     playing) follow the drum hits, sparse when the music is quiet and busy when it is loud;
//   * in the choruses, strong drum hits between the sung keys get keys too (the last big chorus
//     on half beats as well), never during a held vowel: the strongest parts get busy;
//     summaries without music data keep the old rule: every other beat in the breaks only;
//   * silence before the music starts and after it stops stays empty.
// One balanced chart per song (no difficulty levels). A new generation is a new chart version.
import { RAPID_GAP_MS, SAME_LANE_GAP_MS } from '../../../audio-worker/chart.mjs';
import { BEAT_LEAD_MS, energyAt, hitNear, lineFeel, pickShaped, snapToGrid, songShape } from '../../../audio-worker/music.mjs';
import { CHORD_MAX, DEFAULT_APPROACH_MS, DENSITY, GAME_TYPE, HIT_WINDOW_MS, LANES, NH_GENERATOR_VERSION, NH_SCHEMA_VERSION } from './config.js';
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
  maxStep: 2,
  breakMinMs: 4000, // instrumental gap long enough to follow the beat
  breakEveryBeats: 2,
  introMinMs: 4000, // intro / outro with music long enough to get drum keys
  musicOn: 0.25, // music loudness (0..1) where the intro starts
  musicOff: 0.2, // and where the outro ends
  fillTrade: 0.5, // share of the chorus drum keys taken back from the sung keys (0: all extra)
  approach: [1700, 2300],
});
const T = 0,
  S = 1,
  P = 2,
  PITCH = 3,
  HOLD = 4,
  GLIDE = 5;

/** Playable syllables of every sung line, on the rhythm grid, as dense as the song is strong there. */
function selectSung(analysis, style, shape, give = 0) {
  const beats = analysis.beats || [],
    phrases = analysis.phrases || [],
    plans = [],
    chosen = [];
  phrases.forEach(([start, end], index) => {
    const from = Math.max(0, start - 100);
    const sung = (analysis.onsets || []).filter((o) => o[P] === index && o[T] >= from && o[T] <= end - 40);
    const triplet = lineFeel(sung.map((o) => o[T]), beats) === 'triplet',
      byTime = new Map();
    for (const o of sung) {
      const g = snapToGrid(o[T], beats, triplet),
        weight = g.weight * (g.dist > 60 ? 0.6 : 1), // far between two grid points: a weak choice
        c = { t: Math.min(end - 40, Math.max(from, g.t)), strength: o[S], score: o[S] * weight, phrase: index, o, end };
      const twin = byTime.get(c.t); // two syllables on one grid point: the stronger one
      if (!twin || twin.strength < c.strength) byTime.set(c.t, c);
    }
    const cands = [...byTime.values()].sort((x, y) => x.t - y.t);
    let entry = cands.find((c) => c.t - start < 260);
    if (entry) entry.score = Infinity;
    const seconds = Math.max(0.25, (end - start) / 1000),
      rate = sung.length / seconds,
      base = rate <= style.keepAllRate ? rate : Math.min(style.maxPerSecond, style.keepAllRate + (rate - style.keepAllRate) * style.thinning);
    plans.push({ cands, scale: shape.at((start + end) / 2).scale, base: base * seconds, cap: Math.min(cands.length, style.maxPerSecond * 1.2 * seconds) });
  });
  // The keys move to where the song is strong; the song keeps as many keys as before.
  const lists = pickShaped(plans, ({ cands }, budget) => {
    const top = Math.max(1e-9, ...cands.filter((c) => Number.isFinite(c.score)).map((c) => c.score));
    const picked = [];
    for (const c of [...cands].sort((x, y) => y.score - x.score || x.t - y.t)) {
      if (picked.length >= budget) break;
      if (Number.isFinite(c.score) && c.score < top * style.weakCut) continue;
      if (picked.every((x) => Math.abs(x.t - c.t) >= style.minGap)) picked.push(c);
    }
    return picked.sort((x, y) => x.t - y.t);
  }, give);
  for (const list of lists) chosen.push(...list);
  return chosen;
}

/** Instrumental parts with no singing: [from, to, id] (breaks; with music data the intro and outro too). */
function instrumentalParts(analysis, style, withMusic) {
  const beats = analysis.beats || [],
    phrases = analysis.phrases || [],
    parts = [];
  for (let i = 0; i + 1 < phrases.length; i++) {
    const a = phrases[i][1] + 450,
      b = phrases[i + 1][0] - 450;
    if (b - a >= style.breakMinMs - 900) parts.push([a, b, -1 - i]);
  }
  if (!withMusic || !phrases.length || beats.length < 2) return parts;
  // Intro: from where the music gets going to just before the first line.
  const on = beats.find((t) => (energyAt(analysis, t) ?? 0) >= style.musicOn),
    first = phrases[0][0] - 450;
  if (on != null && first - on >= style.introMinMs - 900) parts.push([Math.max(on, 1500), first, -1000]);
  // Outro: from just after the last line until the music fades, never in the last two seconds.
  const after = phrases.at(-1)[1] + 450;
  let off = after;
  for (const t of beats) if (t > after && (energyAt(analysis, t) ?? 0) >= style.musicOff) off = t;
  off = Math.min(off, analysis.durationMs - 2000);
  if (off - after >= style.introMinMs - 900) parts.push([after, off, -1001]);
  return parts.sort((x, y) => x[0] - y[0]);
}

// Drum keys of an instrumental part, by how strong the music is there: which grid points may take a
// key, how strong the drum hit there must be, and the fewest beats between two keys.
const DRUMS = {
  low: { half: Infinity, beat: 0.45, every: 2 },
  mid: { half: Infinity, beat: 0.35, every: 1 },
  high: { half: 0.5, beat: 0.3, every: 0.5 },
  peak: { half: 0.4, beat: 0.3, every: 0.5 },
};

/**
 * Instrumental parts: with music data, keys on the beats (and half beats when the music is loud)
 * where the drums hit; quiet parts sparse, loud parts busy. A part the drums leave nearly empty
 * gets every other beat. Without music data: every other beat in the breaks, a little softer.
 */
function selectBreaks(analysis, style, shape) {
  const beats = analysis.beats || [],
    hits = shape.music?.hits,
    out = [];
  for (const [a, b, id] of instrumentalParts(analysis, style, Boolean(hits))) {
    const inside = beats.map((t, i) => [t - BEAT_LEAD_MS, i]).filter(([t]) => t >= a && t <= b);
    const every = () => inside.filter((_, k) => k % style.breakEveryBeats === 0).map(([t]) => ({ t: Math.round(t), strength: 0.5, score: 0.5, phrase: id, beat: true, end: b + 300 }));
    if (!hits) {
      out.push(...every());
      continue;
    }
    const picked = [];
    let last = -Infinity; // beat position of the last key (in beats)
    for (const [t, i] of inside) {
      const next = beats[i + 1] - BEAT_LEAD_MS;
      for (const [at, pos, isHalf] of [[t, i, false], ...(next && next <= b ? [[(t + next) / 2, i + 0.5, true]] : [])]) {
        const rule = DRUMS[shape.at(at).level],
          s = hitNear(hits, at),
          need = isHalf ? rule.half : rule.beat;
        if (s < need || pos - last < rule.every) continue;
        picked.push({ t: Math.round(at), strength: 1 + 4 * s, score: 1 + 4 * s, phrase: id, beat: true, drum: true, end: b + 300 });
        last = pos;
      }
    }
    out.push(...(picked.length * 4 >= inside.length ? picked : every()));
  }
  return out;
}

/**
 * Choruses: keys on the strong drum hits in the room between the sung keys (half a beat clear in
 * the last big chorus, most of a beat elsewhere; never during a held vowel), so the strongest parts
 * get busy. Needs music data.
 */
function selectFills(analysis, style, shape, keys) {
  const beats = analysis.beats || [],
    hits = shape.music?.hits,
    phrases = analysis.phrases || [];
  if (!hits || beats.length < 2) return [];
  const parts = instrumentalParts(analysis, style, true),
    busy = keys.map((k) => [k.t, k.t + (k.o?.[HOLD] >= style.holdMin ? k.o[HOLD] : 0)]),
    out = [];
  const sungNear = (t, clear) => busy.some(([a, b]) => a - clear < t && t < b + clear);
  let last = -Infinity;
  for (let i = 0; i + 1 < beats.length; i++) {
    const t0 = beats[i] - BEAT_LEAD_MS,
      len = beats[i + 1] - beats[i];
    for (const [at, isHalf] of [[t0, false], [t0 + len / 2, true]]) {
      const { level } = shape.at(at);
      if (level !== 'high' && level !== 'peak') continue;
      if (isHalf && level !== 'peak') continue;
      const s = hitNear(hits, at);
      if (s < (isHalf ? 0.55 : level === 'peak' ? 0.4 : 0.45) || at - last < len * 0.95) continue;
      if (parts.some(([a, b]) => at >= a - 300 && at <= b + 300) || sungNear(at, Math.max(style.minGap + 15, len * (level === 'peak' ? 0.45 : 0.7)))) continue;
      let phrase = 0; // the line it belongs to: the last one started before it
      while (phrase + 1 < phrases.length && phrases[phrase + 1][0] <= at) phrase++;
      out.push({ t: Math.round(at), strength: 1 + 4 * s, score: 1 + 4 * s, phrase, beat: true, drum: true, end: Math.round(at) + 300 });
      last = at;
    }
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

/** Lanes follow the melody: up the highway when the pitch rises (further in choruses), a repeated line reuses its pattern. */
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
      } else if (Math.abs(d) >= 0.75) {
        const wide = ['high', 'peak'].includes(shape.at(n.t).level);
        step = Math.sign(d) * Math.min(style.maxStep, Math.abs(d) >= (wide ? 3 : 5) ? 2 : 1);
      } else {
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
function laneFree(all, lane, from, to, self) {
  const clear = (x) => endOf(x) <= from - SAME_LANE_GAP_MS - 20 || x.t >= to + SAME_LANE_GAP_MS + 20;
  return all.every((x) => x === self || x.lane !== lane || clear(x));
}

/** Accents: Doubles on stressed isolated syllables (and drum hits), mostly where the song is strongest. */
function assignChords(notes, style, shape) {
  const sorted = [...notes].sort((x, y) => x.t - y.t);
  const isolated = sorted.filter((n, i) => {
    const prev = sorted[i - 1],
      next = sorted[i + 1];
    return !n.rapid && (!prev || n.t - endOf(prev) >= style.chordGap) && (!next || next.t - endOf(n) >= Math.min(style.chordGap, 260) || (!n.hold && next.t - n.t >= style.chordGap));
  });
  if (!isolated.length) return;
  const strength = (n) => (Number.isFinite(n.score) ? n.score : n.strength || 0) * (0.55 + 0.9 * shape.at(n.t).intensity);
  const ranked = [...isolated].sort((x, y) => strength(y) - strength(x) || x.t - y.t);
  const budget = Math.max(1, Math.floor(sorted.length * style.chordShare)),
    cut = strength(ranked[Math.min(ranked.length - 1, Math.floor(ranked.length * 0.45))]),
    chosen = [];
  const perPhrase = new Map();
  for (const n of ranked) {
    if (chosen.length >= budget) break;
    if (strength(n) < cut && chosen.length) break;
    if ((perPhrase.get(n.phrase) || 0) >= 2) continue;
    if (chosen.some((c) => Math.abs(c.t - n.t) < 1800)) continue;
    const order = [n.lane + 2, n.lane - 2, 3 - n.lane, n.lane + 1, n.lane - 1, n.lane + 3, n.lane - 3].filter((l, i, all) => l >= 0 && l < LANES && l !== n.lane && all.indexOf(l) === i);
    const mates = [];
    for (const l of order) {
      if (mates.length + 1 >= CHORD_MAX) break;
      if (laneFree(notes, l, n.t, endOf(n), n)) mates.push(l);
    }
    if (!mates.length) continue;
    chosen.push({ t: n.t, size: mates.length + 1 });
    perPhrase.set(n.phrase, (perPhrase.get(n.phrase) || 0) + 1);
    n.chord = true;
    for (const l of mates) notes.push({ t: n.t, lane: l, phrase: n.phrase, hold: n.hold || 0, chord: true });
  }
}

/**
 * During a long held vowel: taps on the main beats in another lane (Hold + Tap). In the choruses
 * shorter holds qualify too and the taps follow the drum hits, up to four per hold.
 */
function assignHoldTaps(notes, analysis, shape) {
  const beats = analysis.beats || [],
    hits = shape.music?.hits;
  for (const n of [...notes]) {
    const strong = Boolean(hits) && ['high', 'peak'].includes(shape.at(n.t).level);
    if (!n.hold || n.chord || n.hold < (strong ? 700 : 1100)) continue;
    let inside = beats.map((b) => b - BEAT_LEAD_MS).filter((b) => b > n.t + 380 && b < endOf(n) - 220);
    if (strong) {
      const drums = inside.filter((b) => hitNear(hits, b) >= 0.35);
      inside = (drums.length ? drums : inside).slice(0, 4);
    } else inside = inside.slice(0, 2);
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
  const shape = songShape(analysis);
  // Chorus drum keys go in the room the sung keys leave; part of them is taken back from the sung keys.
  const trial = selectFills(analysis, style, shape, selectSung(analysis, style, shape)),
    sungKeys = selectSung(analysis, style, shape, Math.round(trial.length * style.fillTrade)),
    fills = selectFills(analysis, style, shape, sungKeys);
  let notes = [...sungKeys, ...fills, ...selectBreaks(analysis, style, shape)].sort((a, b) => a.t - b.t);
  notes = limitDensity(notes, style);
  assignHolds(notes, style, analysis.durationMs);
  markRuns(notes);
  assignLanes(notes, style, parseInt(analysis.audioHash.slice(0, 8), 16), shape);
  assignChords(notes, style, shape);
  assignHoldTaps(notes, analysis, shape);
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
      const type = n.hold ? 'hold' : n.rapid && !n.chord ? 'rapid' : 'tap';
      return { lane: n.lane, atMs: n.t, durationMs: type === 'hold' ? n.hold : 0, type };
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
