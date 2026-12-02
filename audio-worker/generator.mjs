// Vocal beatmap generator.
//
// Question 1 – "where is somebody singing or rapping?"
//   Vocal-stem energy (relative to the song's own vocal level) and the vocal
//   to accompaniment ratio give frame-level voice activity. Runs are joined
//   into phrases (lines) split by breaths/pauses, and phrases into vocal
//   sections. The voice classifier rejects stem bleed (guitar solos, synths).
// Question 2 – "inside those lines, when should the player tap?"
//   Syllable attacks on the vocal stem (spectral flux + loudness rise). Every
//   line entry gets a note; stressed/louder syllables and syllables on the
//   beat grid are preferred; rap lines are thinned to a two-thumb rate.
//   Sustained, pitch-stable vowels become holds.
// Then lanes follow the melody (up = right, down = left), repeated lines reuse
// their earlier lane pattern, and the result is validated.
import {
  GENERATOR_VERSION,
  SCHEMA_VERSION,
  LANES,
  MIN_GAP_MS,
  SAME_LANE_GAP_MS,
  MAX_NOTES_PER_2S,
  finalizeChart,
  validateChart,
} from './chart.mjs';
import { percentile, smooth } from './dsp.mjs';

const P = {
  activeDb: -30, // vocal frame energy vs the song's loud vocal level (p95)
  ratioDb: -14, // vocal vs accompaniment, voice band
  dipDb: 17, // a breath is this far below the local vocal ceiling
  closeGapMs: 120, // fill tiny gaps inside a syllable stream (stop consonants)
  phraseGapMs: 200, // a pause this long ends a line
  sectionGapMs: 3000, // lines closer than this belong to one vocal section
  minPhraseMs: 180,
  minGap: 190, // preferred minimum spacing (validator allows 150)
  maxPerSecond: 4.2,
  keepAllRate: 1.3, // syllables/s below which every clear syllable is kept
  thinning: 0.33, // share of syllables kept above that rate
  holdMinMs: 460,
  holdMaxMs: 3200,
  snapMs: 32,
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

function nearestBeat(beats, t) {
  let lo = 0,
    hi = beats.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (beats[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
/** Beat and half-beat grid position. Returns { snap, weight }. */
function gridOf(beats, t) {
  if (beats.length < 2) return { snap: t, weight: 1 };
  const i = nearestBeat(beats, t),
    cands = [];
  for (const j of [i - 1, i]) {
    if (j < 0 || j + 1 >= beats.length) continue;
    const a = beats[j],
      b = beats[j + 1];
    cands.push([a, 1.6], [(a + b) / 2, 1.2], [b, 1.6]);
  }
  let best = null;
  for (const [g, w] of cands) if (!best || Math.abs(g - t) < Math.abs(best[0] - t)) best = [g, w];
  if (!best || Math.abs(best[0] - t) > P.snapMs) return { snap: t, weight: 1 };
  return { snap: Math.round(best[0]), weight: best[1] };
}

/** Choose playable notes per line. */
export function selectNotes(a, phrases, onsets) {
  const beats = a.beats.times,
    chosen = [];
  phrases.forEach(([start, end], p) => {
    const cands = onsets
      .filter((o) => o.phrase === p)
      .map((o) => {
        const g = gridOf(beats, o.t);
        return { ...o, t: Math.min(end - 40, Math.max(start, g.snap)), score: o.strength * g.weight };
      });
    // The entry of every line is always playable: earliest attack near the start.
    let entry = cands.find((c) => c.t - start < 260);
    if (!entry) entry = { t: start + 20, f: -1, phrase: p, strength: 1, score: Infinity, synthetic: true };
    entry.score = Infinity;
    if (!cands.includes(entry)) cands.unshift(entry);
    // How many taps this line deserves: slow lines keep nearly every syllable,
    // fast (rap) lines keep the main pulse only, so two thumbs can follow.
    const seconds = Math.max(0.25, (end - start) / 1000),
      syllableRate = cands.length / seconds,
      target =
        syllableRate <= P.keepAllRate
          ? syllableRate
          : Math.min(P.maxPerSecond, P.keepAllRate + (syllableRate - P.keepAllRate) * P.thinning),
      budget = Math.max(1, Math.round(target * seconds));
    const picked = [];
    const ok = (c) =>
      picked.every((x) => Math.abs(x.t - c.t) >= P.minGap) &&
      picked.filter((x) => Math.abs(x.t - c.t) < 1000).length < P.maxPerSecond * 2 - 1;
    // Weak attacks in a line are dropped (relative to the line's strongest).
    const top = Math.max(1e-9, ...cands.filter((c) => Number.isFinite(c.score)).map((c) => c.score));
    for (const c of [...cands].sort((x, y) => y.score - x.score || x.t - y.t)) {
      if (picked.length >= budget) break;
      if (Number.isFinite(c.score) && c.score < top * 0.18) continue;
      if (ok(c)) picked.push(c);
    }
    picked.sort((x, y) => x.t - y.t);
    for (const c of picked) chosen.push({ ...c, end });
  });
  // Global density limit (lines can be adjacent).
  const out = [];
  for (const c of chosen) {
    if (out.length && c.t - out.at(-1).t < P.minGap) continue;
    const recent = out.filter((x) => c.t - x.t < 2000).length;
    if (recent >= MAX_NOTES_PER_2S - 1) continue;
    out.push(c);
  }
  return out;
}

/** Sustained, pitch-stable vowels become holds. Never across the next note. */
export function assignHolds(a, notes, level) {
  const frameAt = (t) => Math.max(0, Math.min(a.frames - 1, Math.round((t - a.timeOf(0)) / a.frameMs)));
  notes.forEach((n, i) => {
    const next = notes[i + 1]?.t ?? Infinity,
      limit = Math.min(n.end - 30, next - 180, n.t + P.holdMaxMs),
      f0 = frameAt(n.t);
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
    const endT = Math.min(limit, a.timeOf(f)),
      duration = endT - n.t - 40;
    if (duration < P.holdMinMs || pitches.length < 8) return;
    const sorted = [...pitches].sort((x, y) => x - y),
      med = sorted[sorted.length >> 1],
      mad = [...pitches.map((x) => Math.abs(x - med))].sort((x, y) => x - y)[pitches.length >> 1];
    if (mad <= 1 && sal / count > 0.1) n.hold = Math.round(Math.min(duration, P.holdMaxMs) / 10) * 10;
  });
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

/** Melody-following lanes with phrase pattern reuse. Deterministic. */
export function assignLanes(a, notes, phrases, seed) {
  for (const n of notes) n.pitch = notePitch(a, n.t);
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
    sameRun = 0;
  const groups = [];
  for (const n of notes) {
    if (groups.at(-1)?.[0].phrase !== n.phrase) groups.push([]);
    groups.at(-1).push(n);
  }
  for (const group of groups) {
    const iois = group.slice(1).map((n, i) => n.t - group[i].t),
      contour = group
        .slice(1)
        .map((n, i) => (n.pitch == null || group[i].pitch == null ? 0 : Math.sign(Math.round(n.pitch - group[i].pitch))));
    // A repeated line (same rhythm and contour) reuses its earlier lane pattern.
    const twin = patterns.find(
      (p) =>
        iois.length >= 2 &&
        p.iois.length === iois.length &&
        p.iois.every((x, i) => Math.abs(x - iois[i]) < 90) &&
        p.contour.filter((c, i) => c === contour[i]).length >= contour.length * 0.6,
    );
    if (twin && group.every((n, i) => n.t - laneEnd[twin.lanes[i]] >= SAME_LANE_GAP_MS + 20 || i > 0)) {
      group.forEach((n, i) => place(n, twin.lanes[i]));
      lane = group.at(-1).lane;
      lastPitch = group.at(-1).pitch ?? lastPitch;
      sameRun = 0;
      patterns.push({ iois, contour, lanes: twin.lanes });
      continue;
    }
    for (const n of group) {
      let step;
      const d = n.pitch != null && lastPitch != null ? n.pitch - lastPitch : 0;
      if (Math.abs(d) >= 0.75) step = Math.sign(d) * (Math.abs(d) >= 5 ? 2 : 1);
      else {
        step = toggle; // repeated pitch: rock between two neighbouring lanes
        toggle = -toggle;
      }
      let target = lane + step;
      if (target < 0 || target >= LANES) target = lane - step;
      target = Math.max(0, Math.min(LANES - 1, target));
      if (target === lane && sameRun >= 1) target = lane + (lane < 2 ? 1 : -1);
      if (!usable(target, n)) {
        const order = [target, lane + toggle, lane - toggle, lane + 2, lane - 2, lane + 1, lane - 1, lane]
          .filter((l) => l >= 0 && l < LANES);
        target =
          order.find((l) => usable(l, n)) ??
          [0, 1, 2, 3].reduce((best, l) => (laneEnd[l] < laneEnd[best] ? l : best), 0);
      }
      sameRun = target === lane ? sameRun + 1 : 0;
      place(n, target);
      lane = target;
      if (n.pitch != null) lastPitch = n.pitch;
    }
    patterns.push({ iois, contour, lanes: group.map((n) => n.lane) });
  }
}

export function approachFor(notes, phrases) {
  const voiced = phrases.reduce((s, [a, b]) => s + b - a, 0) / 1000 || 1,
    rate = notes.length / voiced;
  return Math.max(1700, Math.min(2200, Math.round((2350 - 160 * rate) / 50) * 50));
}

/** Build the master chart (clock = start of the MP3). */
export function generateChart(a, audioHash) {
  const { phrases, vocals, level } = detectPhrases(a);
  const onsets = detectOnsets(a, phrases, level);
  const notes = selectNotes(a, phrases, onsets);
  assignHolds(a, notes, level);
  assignLanes(a, notes, phrases, parseInt(audioHash.slice(0, 8), 16) >>> 0);
  const chart = finalizeChart({
    schemaVersion: SCHEMA_VERSION,
    generatorVersion: GENERATOR_VERSION,
    songId: audioHash,
    audioHash,
    difficulty: 'vocal',
    durationMs: a.durationMs,
    startMs: 0,
    endMs: a.durationMs,
    approachMs: approachFor(notes, phrases),
    hitWindowMs: 150,
    bpm: a.beats.bpm,
    beats: a.beats.times,
    vocals,
    phrases,
    notes: notes.map((n) => ({ lane: n.lane, atMs: n.t, durationMs: n.hold || 0 })),
    source: 'generator',
  });
  const quality = validateChart(chart, { audioHash, durationMs: a.durationMs });
  const reasons = [...quality.errors];
  const voicedShare = quality.stats.voicedMs / a.durationMs;
  if (voicedShare < 0.08) reasons.push('Tín hiệu giọng hát quá yếu hoặc quá ngắn');
  if (chart.notes.length < Math.max(8, quality.stats.voicedMs / 2000)) reasons.push('Quá ít nốt nhận diện được từ giọng hát');
  chart.review = { needed: reasons.length > 0, reasons };
  return { chart, quality: { ...quality, passed: quality.passed && !reasons.length, reasons, voicedShare: +voicedShare.toFixed(3) } };
}
