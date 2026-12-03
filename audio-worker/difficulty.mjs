// Chart Difficulty Analyzer. Pure JavaScript (worker, Admin and tests).
// Difficulty is never judged by the note count alone: speed, bursts, lane
// movement, simultaneous keys, holds, slides and rhythm all count.
import { noteGroups, chartUnits, SUSTAINED, RAPID_GAP_MS } from './chart.mjs';

const round = (x, d = 2) => +x.toFixed(d);
const clamp01 = (x) => Math.max(0, Math.min(1, x));
export const DIFFICULTY_LABELS = [
  [25, 'Dễ'],
  [45, 'Vừa'],
  [65, 'Khó'],
  [Infinity, 'Rất khó'],
];
export const difficultyLabel = (score) => DIFFICULTY_LABELS.find(([max]) => score < max)[1];

/** Metrics of one segment chart. */
export function analyzeDifficulty(chart) {
  const notes = chart.notes || [],
    groups = noteGroups(notes),
    beats = groups.map((g) => g[0].atMs),
    seconds = Math.max(1, ((chart.endMs ?? 0) - (chart.startMs ?? 0)) / 1000);
  const gaps = beats.slice(1).map((t, i) => t - beats[i]);
  // Bursts: most beats in any 1-second window; streams: runs of short gaps.
  let burst = 0,
    stream = 1,
    longestStream = gaps.length ? 1 : 0;
  for (let i = 0, a = 0; i < beats.length; i++) {
    while (beats[a] <= beats[i] - 1000) a++;
    burst = Math.max(burst, i - a + 1);
  }
  for (const g of gaps) {
    stream = g <= RAPID_GAP_MS ? stream + 1 : 1;
    longestStream = Math.max(longestStream, stream);
  }
  // Lane switching between consecutive beats (lowest key of a chord).
  const laneOf = (g) => Math.min(...g.map((n) => n.lane));
  const moves = groups.slice(1).map((g, i) => Math.abs(laneOf(g) - laneOf(groups[i])));
  const laneSwitching = moves.length ? moves.reduce((s, x) => s + x, 0) / moves.length : 0,
    bigJumps = moves.length ? moves.filter((x) => x >= 2).length / moves.length : 0;
  const doubles = groups.filter((g) => g.length === 2).length,
    triples = groups.filter((g) => g.length === 3).length;
  // Taps that fall while a hold is sounding (Hold + Tap).
  let holdTaps = 0;
  for (const g of groups) if (notes.some((h) => h.type === 'hold' && h.atMs < g[0].atMs && h.atMs + h.durationMs > g[0].atMs)) holdTaps++;
  const holds = notes.filter((n) => n.type === 'hold'),
    slides = notes.filter((n) => n.type === 'slide'),
    sustainMs = notes.filter((n) => SUSTAINED.has(n.type)).reduce((s, n) => s + n.durationMs, 0);
  const holdComplexity = holds.length ? clamp01((holds.length / Math.max(1, groups.length)) * 3) * 0.6 + clamp01(holdTaps / Math.max(1, holds.length)) * 0.4 : 0;
  const slideComplexity = slides.length
    ? clamp01((slides.length / Math.max(1, groups.length)) * 8) * 0.6 + clamp01(slides.reduce((s, n) => s + Math.abs(n.toLane - n.lane), 0) / slides.length / 3) * 0.4
    : 0;
  // Rhythm: share of beats off the main beat grid, and variety of gaps.
  const grid = chart.beats || [];
  const onBeat = (t) => grid.some((b) => Math.abs(b - t) <= 45);
  const offbeat = grid.length > 1 && beats.length ? beats.filter((t) => !onBeat(t)).length / beats.length : 0;
  const buckets = new Map();
  for (const g of gaps) buckets.set(Math.round(g / 60), (buckets.get(Math.round(g / 60)) || 0) + 1);
  let entropy = 0;
  for (const c of buckets.values()) {
    const p = c / gaps.length;
    entropy -= p * Math.log2(p);
  }
  const rhythmComplexity = clamp01(offbeat * 0.6 + clamp01(entropy / 5) * 0.4);
  const nps = notes.length / seconds,
    minGap = gaps.length ? Math.min(...gaps) : 0,
    avgGap = gaps.length ? gaps.reduce((s, g) => s + g, 0) / gaps.length : 0;
  const parts = {
    speed: clamp01(nps / 4.5) * 28,
    burst: clamp01((burst - 2) / 5) * 14,
    gap: clamp01((450 - (minGap || 450)) / 300) * 8,
    lanes: clamp01(laneSwitching / 1.6) * 8 + bigJumps * 4,
    simultaneous: clamp01(((doubles + 2 * triples + 1.5 * holdTaps) / Math.max(1, groups.length)) * 5) * 12,
    hold: holdComplexity * 7,
    slide: slideComplexity * 9,
    rhythm: rhythmComplexity * 10,
  };
  const score = Math.round(Object.values(parts).reduce((s, x) => s + x, 0));
  return {
    totalNotes: notes.length,
    beats: groups.length,
    units: chartUnits(notes),
    seconds: round(seconds, 1),
    notesPerSecond: round(nps),
    averageGapMs: Math.round(avgGap),
    minimumGapMs: Math.round(minGap),
    burstDensity: burst,
    longestStream,
    laneSwitching: round(laneSwitching),
    bigJumpShare: round(bigJumps),
    simultaneous: { doubles, triples, holdTaps },
    holdComplexity: round(holdComplexity),
    slideComplexity: round(slideComplexity),
    rhythmComplexity: round(rhythmComplexity),
    offbeatShare: round(offbeat),
    sustainShare: round(sustainMs / 1000 / seconds),
    holds: holds.length,
    slides: slides.length,
    parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, round(v, 1)])),
    difficultyScore: Math.min(100, score),
    label: difficultyLabel(Math.min(100, score)),
  };
}

/**
 * Star vs Crown: the Crown chart must ask more than the Star chart, but
 * never an impossible run. Returns warnings for Admin (does not block).
 */
export function compareChallenges(star, crown) {
  const warnings = [];
  if (!star || !crown) return warnings;
  if (crown.difficultyScore < star.difficultyScore + 8)
    warnings.push(
      'Verse 2 chưa đủ nhịp cho Crown (độ khó ' + crown.difficultyScore + ', Star ' + star.difficultyScore + '): chọn đoạn hát dày hơn.',
    );
  if (crown.longestStream > 16) warnings.push('Verse 2 có chuỗi liên hoàn dài ' + crown.longestStream + ' phím');
  if (star.difficultyScore > 55) warnings.push('Verse 1 hơi khó cho Star');
  return warnings;
}
