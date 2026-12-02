// Beatmap format shared by the worker, the player and the Admin editor.
// Pure JavaScript: no Node or browser APIs.
//
// chart = {
//   schemaVersion: 3, generatorVersion, songId, audioHash, difficulty: 'vocal',
//   durationMs,            // real decoded duration of the MP3
//   startMs: 0, endMs,     // master map: clock starts at the beginning of the MP3
//   approachMs,            // fall time from above the top edge to the hit line
//   hitWindowMs,           // Good window; Great/Perfect are fractions of it
//   bpm, beats: [ms...],   // beat grid (alignment aid only)
//   vocals: [[a,b]...],    // sections where somebody sings or raps
//   phrases: [[a,b]...],   // sung/rapped lines inside the vocal sections
//   notes: [{ id, lane, atMs, type: 'tap'|'hold', durationMs }],
//   revision,              // content hash; changes whenever notes/timing change
//   source: 'generator'|'admin', review: { needed, reasons: [] }
// }
export const SCHEMA_VERSION = 3;
export const GENERATOR_VERSION = 'vocal-2.0.0';
export const LANES = 4;
export const MIN_GAP_MS = 150; // any two consecutive notes
export const SAME_LANE_GAP_MS = 260; // consecutive notes in one lane (after hold end)
export const MAX_NOTES_PER_2S = 10;
export const PHRASE_TOLERANCE_MS = 120;

/** FNV-1a 32-bit hash, hex. Deterministic in every JS runtime. */
export function fnv(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Revision depends on everything that changes how the song is played. */
export function chartRevision(chart) {
  const body = JSON.stringify([
    chart.generatorVersion,
    chart.audioHash,
    chart.durationMs,
    chart.approachMs,
    chart.hitWindowMs,
    chart.phrases,
    chart.notes.map((n) => [n.lane, n.atMs, n.type, n.durationMs]),
  ]);
  return 'r' + fnv(body) + fnv(body.split('').reverse().join(''));
}

/** Re-number ids, sort and stamp the revision. Returns a new chart. */
export function finalizeChart(chart) {
  const notes = [...chart.notes]
    .sort((a, b) => a.atMs - b.atMs || a.lane - b.lane)
    .map((n, i) => ({
      id: i + 1,
      lane: n.lane,
      atMs: Math.round(n.atMs),
      type: n.durationMs > 0 ? 'hold' : 'tap',
      durationMs: n.durationMs > 0 ? Math.round(n.durationMs) : 0,
    }));
  const out = { ...chart, notes };
  out.revision = chartRevision(out);
  return out;
}

const insidePhrase = (phrases, a, b, tol) =>
  phrases.some(([s, e]) => a >= s - tol && b <= e + tol);

/**
 * Structural and playability checks. `expect` may carry the real audio hash
 * and duration. Returns { passed, errors, warnings, stats }.
 */
export function validateChart(chart, expect = {}) {
  const errors = [],
    warnings = [],
    add = (list, msg) => list.includes(msg) || list.push(msg);
  if (!chart || chart.schemaVersion !== SCHEMA_VERSION) add(errors, 'Sai phiên bản định dạng beatmap');
  if (expect.audioHash && chart?.audioHash !== expect.audioHash) add(errors, 'Beatmap không thuộc bản thu này');
  if (!(chart?.durationMs > 0)) add(errors, 'Thiếu thời lượng bản thu');
  if (expect.durationMs && Math.abs(chart.durationMs - expect.durationMs) > 250)
    add(errors, 'Thời lượng beatmap khác bản thu');
  if (!(chart?.approachMs >= 1200 && chart.approachMs <= 3200)) add(errors, 'Tốc độ rơi không hợp lệ');
  if (!(chart?.hitWindowMs >= 80 && chart.hitWindowMs <= 250)) add(errors, 'Cửa sổ chấm điểm không hợp lệ');
  const phrases = Array.isArray(chart?.phrases) ? chart.phrases : [];
  let lastEnd = -Infinity;
  for (const p of phrases) {
    if (!Array.isArray(p) || !(p[0] >= 0) || !(p[1] > p[0]) || p[1] > chart.durationMs + 1 || p[0] < lastEnd)
      add(errors, 'Khoảng câu hát không hợp lệ');
    lastEnd = p?.[1] ?? lastEnd;
  }
  const notes = Array.isArray(chart?.notes) ? chart.notes : [];
  if (!notes.length) add(errors, 'Beatmap không có nốt');
  const ids = new Set(),
    laneFree = Array(LANES).fill(-Infinity),
    lanes = Array(LANES).fill(0);
  let prev = null,
    windowStart = 0,
    maxIn2s = 0,
    holds = 0;
  notes.forEach((n, i) => {
    const end = n.atMs + n.durationMs;
    if (
      !Number.isInteger(n.id) ||
      ids.has(n.id) ||
      !Number.isInteger(n.lane) ||
      n.lane < 0 ||
      n.lane >= LANES ||
      !Number.isInteger(n.atMs) ||
      !Number.isInteger(n.durationMs) ||
      n.durationMs < 0 ||
      !['tap', 'hold'].includes(n.type) ||
      (n.type === 'hold') !== n.durationMs > 0
    )
      add(errors, 'Nốt sai cấu trúc');
    if (n.atMs < 0 || end > chart.durationMs) add(errors, 'Nốt nằm ngoài bản thu');
    if (prev && n.atMs < prev.atMs) add(errors, 'Nốt chưa sắp theo thời gian');
    if (prev && n.atMs - prev.atMs < MIN_GAP_MS) add(errors, 'Hai nốt quá sát nhau');
    if (prev && n.atMs < prev.atMs + prev.durationMs) add(errors, 'Nốt mới đè lên nốt đang giữ');
    if (n.atMs - laneFree[n.lane] < SAME_LANE_GAP_MS) add(errors, 'Hai nốt cùng làn quá sát');
    if (phrases.length && !insidePhrase(phrases, n.atMs, n.atMs, PHRASE_TOLERANCE_MS))
      add(errors, 'Nốt nằm ngoài câu hát');
    if (n.type === 'hold') {
      holds++;
      if (phrases.length && !insidePhrase(phrases, n.atMs, end, PHRASE_TOLERANCE_MS))
        add(errors, 'Nốt giữ vượt ranh giới câu hát');
    }
    laneFree[n.lane] = end;
    lanes[n.lane] += 1;
    ids.add(n.id);
    while (notes[windowStart].atMs <= n.atMs - 2000) windowStart++;
    maxIn2s = Math.max(maxIn2s, i - windowStart + 1);
    prev = n;
  });
  if (maxIn2s > MAX_NOTES_PER_2S) add(errors, 'Mật độ nốt quá dày cho điện thoại');
  const voiced = phrases.reduce((s, [a, b]) => s + (b - a), 0);
  const stats = {
    notes: notes.length,
    holds,
    lanes,
    maxIn2s,
    phrases: phrases.length,
    voicedMs: Math.round(voiced),
    notesPerVoicedSecond: voiced ? +((notes.length * 1000) / voiced).toFixed(2) : 0,
  };
  if (notes.length && Math.max(...lanes) > notes.length * 0.45) add(warnings, 'Phân làn lệch về một làn');
  return { passed: !errors.length, errors, warnings, stats };
}

/** Admin edit helpers keep the chart valid where they can. */
export function shiftChart(chart, deltaMs) {
  const d = Math.round(deltaMs);
  const clampT = (t) => Math.max(0, Math.min(chart.durationMs, t + d));
  return {
    ...chart,
    vocals: (chart.vocals || []).map(([a, b]) => [clampT(a), clampT(b)]),
    phrases: chart.phrases.map(([a, b]) => [clampT(a), clampT(b)]),
    notes: chart.notes.map((n) => ({ ...n, atMs: clampT(n.atMs) })),
  };
}
