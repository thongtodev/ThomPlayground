// Beatmap format shared by the worker, the player and the Admin editor.
// Pure JavaScript: no Node or browser APIs.
//
// A song is one MP3 with two playable segments ("verse") of the same audio:
//   Verse 1 = STAR challenge   (chart.difficulty 'star',  verse 1)
//   Verse 2 = CROWN challenge  (chart.difficulty 'crown', verse 2)
// The MP3 is never cut: each chart stores its own startMs/endMs and every
// note time is on the MP3 clock (ms from the first sample).
//
// pack = { schemaVersion: 4, audioHash, revision, verses: [[s,e],[s,e]], star, crown }
// chart = {
//   schemaVersion: 4, generatorVersion, songId, audioHash,
//   difficulty: 'star'|'crown', verse: 1|2,
//   durationMs,            // real decoded duration of the whole MP3
//   startMs, endMs,        // the segment played by this chart
//   approachMs,            // fall time from above the top edge to the hit line (constant)
//   hitWindowMs,           // Bad window; Good/Perfect are fractions of it
//   bpm, beats: [ms...],   // beat grid inside the segment (alignment aid only)
//   vocals, phrases,       // sung/rapped lines inside the segment
//   notes: [{ id, lane, atMs, type, durationMs, toLane? }],
//      type 'tap'   one touch
//           'rapid' one touch inside a fast run (stream); played like a tap
//           'hold'  touch and keep the finger down (durationMs > 0)
//           'slide' touch, keep the finger down and move it from lane to toLane
//      notes sharing one atMs form a chord: Double (2 keys) or Triple (3 keys),
//      distinct lanes, same type (tap/hold) and same durationMs
//   revision,              // content hash; changes whenever notes/timing change
//   source: 'generator'|'admin', review: { needed, reasons: [] },
//   difficultyReport       // Chart Difficulty Analyzer output (informative)
// }
export const SCHEMA_VERSION = 4;
export const GENERATOR_VERSION = 'verse-3.0.0';
export const LANES = 4;
export const NOTE_TYPES = ['tap', 'rapid', 'hold', 'slide'];
export const SUSTAINED = new Set(['hold', 'slide']);
export const MIN_GAP_MS = 150; // any two consecutive beats
export const SAME_LANE_GAP_MS = 260; // consecutive notes in one lane (after hold end)
export const MIN_SUSTAIN_MS = 200;
export const RAPID_GAP_MS = 260; // keys this close (3 or more in a row) form a fast run
export const CHECKPOINT_MS = 500; // a hold/slide scores one unit per started 500 ms after its start
export const PHRASE_TOLERANCE_MS = 120;
export const VERSE_RANGE = [8000, 150000]; // playable segment length
export const LEVELS = {
  star: { verse: 1, name: 'Ngôi sao', chordMax: 2, beatsPer2s: 8, beatsPer1s: 4, holdTap: false, label: 'STAR' },
  crown: { verse: 2, name: 'Vương miện', chordMax: 3, beatsPer2s: 12, beatsPer1s: 7, holdTap: true, label: 'CROWN' },
};
export const levelOfVerse = (verse) => (verse === 2 ? 'crown' : 'star');
/** Fall-time presets offered in Admin (approachMs: lower = faster). */
export const SPEED_PRESETS = [
  ['Chậm', 2600],
  ['Vừa', 2000],
  ['Nhanh', 1600],
  ['Rất nhanh', 1300],
];
export const APPROACH_RANGE = [1200, 3200];

/** Checkpoints after the start of a hold/slide (the last one is its end). */
export const checkpointCount = (n) => (SUSTAINED.has(n.type) ? Math.max(1, Math.floor(n.durationMs / CHECKPOINT_MS)) : 0);
export function checkpointTimes(n) {
  const count = checkpointCount(n);
  return Array.from({ length: count }, (_, k) => Math.round(n.atMs + (n.durationMs * (k + 1)) / count));
}
/** Scoring units of a note: Tap/Rapid 1 per key, Hold/Slide start + checkpoints. */
export const noteUnits = (n) => 1 + checkpointCount(n);
export const chartUnits = (notes) => notes.reduce((s, n) => s + noteUnits(n), 0);
/** Lane (float) a slide expects the finger in at time t. */
export function slideLaneAt(n, t) {
  const p = Math.max(0, Math.min(1, (t - n.atMs) / Math.max(1, n.durationMs)));
  return n.lane + ((n.toLane ?? n.lane) - n.lane) * p;
}
/** Lanes a note occupies (a slide covers every lane on its path). */
export function lanesOf(n) {
  if (n.type !== 'slide') return [n.lane];
  const a = Math.min(n.lane, n.toLane),
    b = Math.max(n.lane, n.toLane);
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

/** Group notes that share one beat (chords). Notes must be sorted. */
export function noteGroups(notes) {
  const groups = [];
  for (const n of notes) {
    const last = groups.at(-1);
    if (last && last[0].atMs === n.atMs) last.push(n);
    else groups.push([n]);
  }
  return groups;
}

/** FNV-1a 32-bit hash, hex. Deterministic in every JS runtime. */
export function fnv(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
const hash2 = (body) => fnv(body) + fnv(body.split('').reverse().join(''));

/** Revision depends on everything that changes how the segment is played. */
export function chartRevision(chart) {
  const body = JSON.stringify([
    chart.generatorVersion,
    chart.audioHash,
    chart.difficulty,
    chart.durationMs,
    chart.startMs,
    chart.endMs,
    chart.approachMs,
    chart.hitWindowMs,
    chart.phrases,
    chart.notes.map((n) => [n.lane, n.atMs, n.type, n.durationMs, n.toLane ?? -1]),
  ]);
  return 'r' + hash2(body);
}
export const packRevision = (star, crown) => 'p' + hash2((star?.revision || '') + ':' + (crown?.revision || ''));

/** Clean one note (editor/generator input → stored shape). */
export function cleanNote(n, id) {
  const durationMs = Math.max(0, Math.round(n.durationMs || 0));
  let type = n.type;
  if (!NOTE_TYPES.includes(type)) type = durationMs > 0 ? 'hold' : 'tap';
  if (SUSTAINED.has(type) && !durationMs) type = 'tap';
  if (!SUSTAINED.has(type) && durationMs) type = 'hold';
  const out = { id, lane: n.lane, atMs: Math.round(n.atMs), type, durationMs: SUSTAINED.has(type) ? durationMs : 0 };
  if (type === 'slide') out.toLane = n.toLane;
  return out;
}

/** Re-number ids, sort and stamp the revision. Returns a new chart. */
export function finalizeChart(chart) {
  const notes = [...chart.notes]
    .sort((a, b) => a.atMs - b.atMs || a.lane - b.lane)
    .map((n, i) => cleanNote(n, i + 1));
  const out = { ...chart, notes };
  delete out.quality;
  out.revision = chartRevision(out);
  return out;
}

const insidePhrase = (phrases, a, b, tol) => phrases.some(([s, e]) => a >= s - tol && b <= e + tol);

/** The two segments: in order, inside the song, long enough, never overlapping (a gap is fine). */
export function verseErrors(verses, durationMs) {
  const errors = [];
  if (!Array.isArray(verses) || verses.length !== 2) return ['Cần đúng 2 Verse'];
  verses.forEach((v, i) => {
    const [s, e] = v || [];
    if (!Number.isInteger(s) || !Number.isInteger(e) || s < 0 || e > durationMs || s >= e)
      errors.push('Verse ' + (i + 1) + ': mốc nằm ngoài bài hoặc đầu ≥ cuối');
    else if (e - s < VERSE_RANGE[0] || e - s > VERSE_RANGE[1])
      errors.push('Verse ' + (i + 1) + ' cần dài ' + VERSE_RANGE[0] / 1000 + '–' + VERSE_RANGE[1] / 1000 + ' giây');
  });
  if (!errors.length && verses[1][0] < verses[0][1]) errors.push('Verse 2 phải bắt đầu sau khi Verse 1 kết thúc (không được chồng lên nhau)');
  return errors;
}

/**
 * Structural and playability checks of one segment chart. `expect` may carry
 * the real audio hash, duration and level. Returns { passed, errors, warnings, stats }.
 */
export function validateChart(chart, expect = {}) {
  const errors = [],
    warnings = [],
    add = (list, msg) => list.includes(msg) || list.push(msg);
  const level = LEVELS[chart?.difficulty];
  if (!chart || chart.schemaVersion !== SCHEMA_VERSION) add(errors, 'Sai phiên bản định dạng beatmap');
  if (!level) add(errors, 'Beatmap phải là Star hoặc Crown');
  else if (chart.verse !== level.verse) add(errors, 'Beatmap ' + level.label + ' phải thuộc Verse ' + level.verse);
  if (expect.level && chart?.difficulty !== expect.level) add(errors, 'Sai loại thử thách');
  if (expect.audioHash && chart?.audioHash !== expect.audioHash) add(errors, 'Beatmap không thuộc bản thu này');
  if (!(chart?.durationMs > 0)) add(errors, 'Thiếu thời lượng bản thu');
  if (expect.durationMs && Math.abs(chart.durationMs - expect.durationMs) > 250) add(errors, 'Thời lượng beatmap khác bản thu');
  const startMs = chart?.startMs,
    endMs = chart?.endMs;
  if (!Number.isInteger(startMs) || !Number.isInteger(endMs) || startMs < 0 || endMs > chart.durationMs || endMs - startMs < VERSE_RANGE[0] || endMs - startMs > VERSE_RANGE[1])
    add(errors, 'Đoạn Verse không hợp lệ');
  if (!(chart?.approachMs >= APPROACH_RANGE[0] && chart.approachMs <= APPROACH_RANGE[1])) add(errors, 'Tốc độ rơi không hợp lệ');
  if (!(chart?.hitWindowMs >= 80 && chart.hitWindowMs <= 250)) add(errors, 'Cửa sổ chấm điểm không hợp lệ');
  const phrases = Array.isArray(chart?.phrases) ? chart.phrases : [];
  let lastEnd = -Infinity;
  for (const p of phrases) {
    if (!Array.isArray(p) || !(p[0] >= 0) || !(p[1] > p[0]) || p[1] > chart.durationMs + 1 || p[0] < lastEnd) add(errors, 'Khoảng câu hát không hợp lệ');
    lastEnd = p?.[1] ?? lastEnd;
  }
  const notes = Array.isArray(chart?.notes) ? chart.notes : [];
  if (!notes.length) add(errors, 'Beatmap không có nốt');
  const chordMax = level?.chordMax ?? 2;
  const ids = new Set(),
    laneFree = Array(LANES).fill(-Infinity),
    lanes = Array(LANES).fill(0);
  const stats = { notes: notes.length, taps: 0, rapids: 0, holds: 0, slides: 0, doubles: 0, triples: 0, holdTaps: 0, units: 0 };
  let prev = null,
    group = null, // beat being read: { atMs, lanes, durationMs, type, size }
    sustain = null, // the hold/slide still sounding: { end, type, lanes }
    beatTimes = [];
  notes.forEach((n, i) => {
    const end = n.atMs + (n.durationMs || 0),
      sustained = SUSTAINED.has(n.type);
    if (
      !Number.isInteger(n.id) ||
      ids.has(n.id) ||
      !Number.isInteger(n.lane) ||
      n.lane < 0 ||
      n.lane >= LANES ||
      !Number.isInteger(n.atMs) ||
      !Number.isInteger(n.durationMs) ||
      !NOTE_TYPES.includes(n.type) ||
      (sustained ? n.durationMs < MIN_SUSTAIN_MS : n.durationMs !== 0)
    )
      add(errors, 'Nốt sai cấu trúc');
    if (n.type === 'slide' && (!Number.isInteger(n.toLane) || n.toLane < 0 || n.toLane >= LANES || n.toLane === n.lane))
      add(errors, 'Phím trượt cần làn đích khác làn đầu');
    if (n.type !== 'slide' && n.toLane !== undefined) add(errors, 'Nốt sai cấu trúc');
    if (n.atMs < startMs || end > endMs) add(errors, 'Nốt nằm ngoài đoạn Verse');
    if (prev && n.atMs < prev.atMs) add(errors, 'Nốt chưa sắp theo thời gian');
    if (group && n.atMs === group.atMs) {
      // Another key of a chord: other lane, same type and length, not more than chordMax.
      group.size++;
      if (group.size > chordMax) add(errors, (chordMax === 2 ? 'Phím đôi' : 'Hợp âm') + ' có quá ' + chordMax + ' phím');
      if (group.lanes.includes(n.lane)) add(errors, 'Hai phím cùng nhịp trùng làn');
      if (n.durationMs !== group.durationMs || n.type !== group.type) add(errors, 'Các phím cùng nhịp phải cùng loại và cùng độ dài');
      if (n.type === 'slide' || n.type === 'rapid') add(errors, 'Phím trượt và phím liên hoàn không đi thành hợp âm');
      group.lanes.push(n.lane);
    } else {
      if (group) {
        if (group.size === 2) stats.doubles++;
        if (group.size === 3) stats.triples++;
      }
      if (group && n.atMs - group.atMs < MIN_GAP_MS) add(errors, 'Hai nốt quá sát nhau');
      group = { atMs: n.atMs, lanes: [n.lane], durationMs: n.durationMs, type: n.type, size: 1 };
      beatTimes.push(n.atMs);
      if (sustain && n.atMs < sustain.end) {
        // Hold + Tap: only on Crown, a single tap in another lane while one hold sounds.
        const next = notes[i + 1];
        const chord = next && next.atMs === n.atMs;
        if (!level?.holdTap || sustain.type !== 'hold' || sustain.multi || sustained || chord) add(errors, 'Nốt mới đè lên nốt đang giữ');
        else stats.holdTaps++;
      }
    }
    if (n.atMs - Math.max(...lanesOf(n).map((l) => laneFree[l] ?? -Infinity)) < SAME_LANE_GAP_MS) add(errors, 'Hai nốt cùng làn quá sát');
    if (phrases.length && !insidePhrase(phrases, n.atMs, n.atMs, PHRASE_TOLERANCE_MS)) add(errors, 'Nốt nằm ngoài câu hát');
    if (sustained) {
      if (phrases.length && !insidePhrase(phrases, n.atMs, end, PHRASE_TOLERANCE_MS)) add(errors, 'Nốt giữ vượt ranh giới câu hát');
      if (group.size > 1 && sustain) sustain.multi = true;
      else if (!sustain || end > sustain.end) sustain = { end, type: n.type };
    }
    stats[{ tap: 'taps', rapid: 'rapids', hold: 'holds', slide: 'slides' }[n.type] || 'taps']++;
    for (const l of lanesOf(n)) laneFree[l] = Math.max(laneFree[l], end);
    lanes[n.lane] += 1;
    ids.add(n.id);
    prev = n;
  });
  if (group?.size === 2) stats.doubles++;
  if (group?.size === 3) stats.triples++;
  // Density per beat (a chord is one beat): mobile-playable, no impossible runs.
  let maxIn2s = 0,
    maxIn1s = 0;
  for (let i = 0, a = 0, b = 0; i < beatTimes.length; i++) {
    while (beatTimes[a] <= beatTimes[i] - 2000) a++;
    while (beatTimes[b] <= beatTimes[i] - 1000) b++;
    maxIn2s = Math.max(maxIn2s, i - a + 1);
    maxIn1s = Math.max(maxIn1s, i - b + 1);
  }
  if (level && (maxIn2s > level.beatsPer2s || maxIn1s > level.beatsPer1s)) add(errors, 'Mật độ nốt quá dày cho điện thoại');
  const voiced = phrases.reduce((s, [a, b]) => s + (b - a), 0);
  Object.assign(stats, {
    beats: beatTimes.length,
    chords: stats.doubles + stats.triples,
    units: chartUnits(notes),
    lanes,
    maxIn2s,
    maxIn1s,
    phrases: phrases.length,
    voicedMs: Math.round(voiced),
    notesPerVoicedSecond: voiced ? +((notes.length * 1000) / voiced).toFixed(2) : 0,
  });
  if (notes.length && Math.max(...lanes) > notes.length * 0.45) add(warnings, 'Phân làn lệch về một làn');
  return { passed: !errors.length, errors, warnings, stats };
}

/** Admin edit helper: move everything (notes, phrases) by deltaMs, inside the segment. */
export function shiftChart(chart, deltaMs) {
  const d = Math.round(deltaMs);
  const clampT = (t) => Math.max(chart.startMs ?? 0, Math.min(chart.endMs ?? chart.durationMs, t + d));
  return {
    ...chart,
    vocals: (chart.vocals || []).map(([a, b]) => [clampT(a), clampT(b)]),
    phrases: chart.phrases.map(([a, b]) => [clampT(a), clampT(b)]),
    notes: chart.notes.map((n) => ({ ...n, atMs: clampT(n.atMs) })),
  };
}
