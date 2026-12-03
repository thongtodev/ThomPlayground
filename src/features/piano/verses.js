// A verse is played on its own clock: 0 = the first sample of the segment.
// The MP3 is not cut; the stage starts the audio at chart.startMs.
export function verseStage(chart, audioDurationMs = chart.durationMs) {
  const s = chart.startMs,
    e = chart.endMs;
  const shift = (list) => (list || []).map(([a, b]) => [a - s, b - s]);
  return {
    ...chart,
    notes: chart.notes.map((n) => ({ ...n, atMs: n.atMs - s })),
    phrases: shift(chart.phrases),
    vocals: shift(chart.vocals),
    beats: (chart.beats || []).map((b) => b - s),
    startMs: s,
    endMs: e,
    durationMs: e - s,
    audioDurationMs,
  };
}

/**
 * Pre-roll before the clock reaches 0 (start of the segment audio): the first
 * key must be seen entering from the top edge for a full fall plus a short
 * get-ready beat. Returns 0 when the intro is already long enough.
 */
export function leadInMs(map, readyMs = 500) {
  const first = map.notes[0]?.atMs ?? Infinity;
  return Math.max(0, Math.round(map.approachMs + readyMs - first));
}
