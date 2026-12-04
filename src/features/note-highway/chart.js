// Note Highway chart format. Pure JavaScript (player, Admin, Node tests).
// One chart covers the whole MP3: every note time is on the MP3 clock (ms from
// the first sample), there are no verses, segments, stars or crowns.
//
// chart = {
//   schemaVersion: 1, game: 'note_highway', generatorVersion,
//   songId, audioHash, durationMs,        // real decoded duration of the whole MP3
//   approachMs,                            // travel time from the far end to the judgement line
//   hitWindowMs,                           // Bad window (150); Good/Perfect are fractions of it
//   bpm, beats: [ms], phrases: [[s, e]],   // alignment aids (beat-reactive stage lights)
//   notes: [{ id, lane, atMs, type, durationMs, toLane? }],   same note shape as Piano Tiles:
//      'tap' | 'rapid' (tap inside a fast run) | 'hold' | 'slide' (lane → toLane)
//      notes sharing one atMs form a Double (2) or Triple (3) chord
//   revision, source: 'generator' | 'admin', difficultyReport, review: { needed, reasons }
// }
// Scoring units and checkpoints are the Piano Tiles rules (audio-worker/chart.mjs).
import { chartUnits, checkpointTimes, lanesOf, noteGroups, fnv, SUSTAINED, NOTE_TYPES, MIN_GAP_MS, SAME_LANE_GAP_MS, MIN_SUSTAIN_MS } from '../../../audio-worker/chart.mjs';
import { APPROACH_RANGE, CHORD_MAX, DENSITY, GAME_TYPE, HIT_WINDOW_MS, LANES, NH_SCHEMA_VERSION, POINTS } from './config.js';

export { chartUnits, checkpointTimes, lanesOf, noteGroups, SUSTAINED, NOTE_TYPES };
export const maxScoreOf = (notes) => chartUnits(notes) * POINTS.Perfect;

const hash2 = (body) => fnv(body) + fnv(body.split('').reverse().join(''));
export function chartRevision(chart) {
  return (
    'nh' +
    hash2(
      JSON.stringify([
        chart.generatorVersion,
        chart.audioHash,
        chart.durationMs,
        chart.approachMs,
        chart.hitWindowMs,
        chart.notes.map((n) => [n.lane, n.atMs, n.type, n.durationMs, n.toLane ?? -1]),
      ]),
    )
  );
}

/** Editor/generator input → stored shape. */
export function cleanNote(n, id) {
  const durationMs = Math.max(0, Math.round(Number(n.durationMs) || 0));
  let type = NOTE_TYPES.includes(n.type) ? n.type : durationMs > 0 ? 'hold' : 'tap';
  if (SUSTAINED.has(type) && !durationMs) type = 'tap';
  if (!SUSTAINED.has(type) && durationMs) type = 'hold';
  const out = { id, lane: Math.round(Number(n.lane)), atMs: Math.round(Number(n.atMs)), type, durationMs: SUSTAINED.has(type) ? durationMs : 0 };
  if (type === 'slide') out.toLane = Math.round(Number(n.toLane));
  return out;
}

/** Sort, re-number ids and stamp the revision. Returns a new chart. */
export function finalizeChart(chart) {
  const notes = [...chart.notes].sort((a, b) => a.atMs - b.atMs || a.lane - b.lane).map((n, i) => cleanNote(n, i + 1));
  const out = { ...chart, notes };
  out.revision = chartRevision(out);
  return out;
}

/**
 * Structural and playability checks. expect: { audioHash, durationMs }.
 * Returns { passed, errors, warnings, stats }.
 */
export function validateChart(chart, expect = {}) {
  const errors = [],
    warnings = [],
    add = (list, msg) => list.includes(msg) || list.push(msg);
  if (!chart || chart.schemaVersion !== NH_SCHEMA_VERSION || chart.game !== GAME_TYPE) add(errors, 'Sai định dạng chart Note Highway');
  if (expect.audioHash && chart?.audioHash !== expect.audioHash) add(errors, 'Chart không thuộc bản thu này');
  if (!(chart?.durationMs > 0)) add(errors, 'Thiếu thời lượng bản thu');
  if (expect.durationMs && Math.abs(chart.durationMs - expect.durationMs) > 300) add(errors, 'Thời lượng chart khác bản thu');
  if (!(chart?.approachMs >= APPROACH_RANGE[0] && chart.approachMs <= APPROACH_RANGE[1])) add(errors, 'Tốc độ chạy nốt không hợp lệ');
  if (chart?.hitWindowMs !== HIT_WINDOW_MS) add(errors, 'Cửa sổ chấm điểm phải là ' + HIT_WINDOW_MS + 'ms');
  const notes = Array.isArray(chart?.notes) ? chart.notes : [];
  if (!notes.length) add(errors, 'Chart không có nốt');
  const ids = new Set(),
    laneFree = Array(LANES).fill(-Infinity),
    perLane = Array(LANES).fill(0),
    stats = { notes: notes.length, taps: 0, rapids: 0, holds: 0, slides: 0, doubles: 0, triples: 0, holdTaps: 0 };
  let prev = null,
    group = null,
    sustain = null;
  const beatTimes = [];
  const closeGroup = () => {
    if (group?.size === 2) stats.doubles++;
    if (group?.size === 3) stats.triples++;
  };
  notes.forEach((n, i) => {
    const sustained = SUSTAINED.has(n.type),
      end = n.atMs + (n.durationMs || 0);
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
      add(errors, 'Nốt trượt cần làn đích khác làn đầu');
    if (n.type !== 'slide' && n.toLane !== undefined) add(errors, 'Nốt sai cấu trúc');
    if (n.atMs < 0 || end > chart.durationMs) add(errors, 'Nốt nằm ngoài bài hát');
    if (prev && n.atMs < prev.atMs) add(errors, 'Nốt chưa sắp theo thời gian');
    if (group && n.atMs === group.atMs) {
      group.size++;
      if (group.size > CHORD_MAX) add(errors, 'Hợp âm có quá ' + CHORD_MAX + ' phím');
      if (group.lanes.includes(n.lane)) add(errors, 'Hai phím cùng nhịp trùng làn');
      if (n.durationMs !== group.durationMs || n.type !== group.type) add(errors, 'Các phím cùng nhịp phải cùng loại và cùng độ dài');
      if (n.type === 'slide' || n.type === 'rapid') add(errors, 'Nốt trượt và nốt liên hoàn không đi thành hợp âm');
      group.lanes.push(n.lane);
    } else {
      closeGroup();
      if (group && n.atMs - group.atMs < MIN_GAP_MS) add(errors, 'Hai nhịp quá sát nhau (< ' + MIN_GAP_MS + 'ms)');
      group = { atMs: n.atMs, lanes: [n.lane], durationMs: n.durationMs, type: n.type, size: 1 };
      beatTimes.push(n.atMs);
      if (sustain && n.atMs < sustain.end) {
        // Hold + Tap: a single tap in another lane while one plain hold sounds.
        const chord = notes[i + 1]?.atMs === n.atMs;
        if (sustain.type !== 'hold' || sustain.multi || sustained || chord) add(errors, 'Nốt mới đè lên nốt đang giữ');
        else stats.holdTaps++;
      }
    }
    if (n.atMs - Math.max(...lanesOf(n).map((l) => laneFree[l] ?? -Infinity)) < SAME_LANE_GAP_MS) add(errors, 'Hai nốt cùng làn quá sát');
    if (sustained) {
      if (group.size > 1 && sustain) sustain.multi = true;
      else if (!sustain || end > sustain.end) sustain = { end, type: n.type };
    }
    stats[{ tap: 'taps', rapid: 'rapids', hold: 'holds', slide: 'slides' }[n.type] || 'taps']++;
    for (const l of lanesOf(n)) if (l >= 0 && l < LANES) laneFree[l] = Math.max(laneFree[l], end);
    if (n.lane >= 0 && n.lane < LANES) perLane[n.lane]++;
    ids.add(n.id);
    prev = n;
  });
  closeGroup();
  let maxIn2s = 0,
    maxIn1s = 0;
  for (let i = 0, a = 0, b = 0; i < beatTimes.length; i++) {
    while (beatTimes[a] <= beatTimes[i] - 2000) a++;
    while (beatTimes[b] <= beatTimes[i] - 1000) b++;
    maxIn2s = Math.max(maxIn2s, i - a + 1);
    maxIn1s = Math.max(maxIn1s, i - b + 1);
  }
  if (maxIn2s > DENSITY.per2s || maxIn1s > DENSITY.per1s) add(errors, 'Mật độ nốt quá dày cho điện thoại');
  const units = chartUnits(notes);
  Object.assign(stats, { beats: beatTimes.length, chords: stats.doubles + stats.triples, units, maxScore: units * POINTS.Perfect, lanes: perLane, maxIn1s, maxIn2s });
  if (notes.length) {
    if (Math.max(...perLane) > notes.length * 0.45) add(warnings, 'Phân làn lệch về một làn');
    const first = notes[0].atMs,
      last = notes.at(-1).atMs + notes.at(-1).durationMs;
    if (chart.durationMs > 0 && (last - first) / chart.durationMs < 0.5) add(warnings, 'Nốt chỉ phủ dưới một nửa bài hát');
  }
  return { passed: !errors.length, errors, warnings, stats };
}

/** Admin helper: every note moved by deltaMs, kept inside the song. */
export function shiftNotes(chart, deltaMs) {
  const d = Math.round(deltaMs);
  return { ...chart, notes: chart.notes.map((n) => ({ ...n, atMs: Math.max(0, Math.min(chart.durationMs - (n.durationMs || 0), n.atMs + d)) })) };
}

/** Drop notes that break a playability rule, earliest offender first (safety net after generation or editing). */
export function repairChart(chart) {
  const base = validateChart({ ...chart, notes: [] }).errors.filter((e) => e !== 'Chart không có nốt');
  if (base.length) return chart;
  const fails = (k) => !validateChart({ ...chart, notes: chart.notes.slice(0, k) }).passed;
  for (let guard = 0; guard < 400 && chart.notes.length && fails(chart.notes.length); guard++) {
    let lo = 1,
      hi = chart.notes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (fails(mid)) hi = mid;
      else lo = mid + 1;
    }
    const bad = chart.notes[lo - 1];
    chart = finalizeChart({ ...chart, notes: chart.notes.filter((n) => n !== bad) });
  }
  return chart;
}
