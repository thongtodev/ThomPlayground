// Difficulty Analyzer for a whole-song Note Highway chart. The metrics and the
// weighting are the Piano Tiles Chart Difficulty Analyzer (audio-worker/difficulty.mjs),
// measured over the part of the song that has notes (first note → last note end).
// It informs Admin; it never creates difficulty levels.
import { analyzeDifficulty, difficultyLabel } from '../../../audio-worker/difficulty.mjs';
import { chartUnits } from '../../../audio-worker/chart.mjs';
import { POINTS } from './config.js';

export { difficultyLabel };

export function analyzeChart(chart) {
  const notes = chart.notes || [];
  const startMs = notes.length ? notes[0].atMs : 0,
    endMs = notes.length ? Math.max(...notes.map((n) => n.atMs + n.durationMs)) : 0;
  const r = analyzeDifficulty({ ...chart, startMs, endMs: Math.max(endMs, startMs + 1000) });
  const units = chartUnits(notes);
  return {
    ...r,
    scoringOpportunities: units,
    maxScore: units * POINTS.Perfect,
    playableFromMs: startMs,
    playableToMs: endMs,
    coverage: chart.durationMs ? +((endMs - startMs) / chart.durationMs).toFixed(3) : 0,
  };
}
