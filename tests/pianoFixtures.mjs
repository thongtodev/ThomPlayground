// Shared fixtures of the Piano Tiles tests (not a test file).
import { finalizeChart, GENERATOR_VERSION, SCHEMA_VERSION } from '../audio-worker/chart.mjs';

export const H = 'a'.repeat(64);
export const verseChart = (level, notes, extra = {}) =>
  finalizeChart({
    schemaVersion: SCHEMA_VERSION,
    generatorVersion: GENERATOR_VERSION,
    songId: H,
    audioHash: H,
    difficulty: level,
    verse: level === 'star' ? 1 : 2,
    durationMs: 120000,
    startMs: level === 'star' ? 10000 : 50000,
    endMs: level === 'star' ? 40000 : 80000,
    approachMs: 2000,
    hitWindowMs: 150,
    bpm: 120,
    beats: [],
    vocals: [],
    phrases: level === 'star' ? [[10500, 39000]] : [[50500, 79000]],
    notes,
    source: 'generator',
    ...extra,
  });

/** A synthetic vocal analysis: slow lines, then a dense rap-like part. */
export function analysisFixture(H = 'a'.repeat(64)) {
  const phrases = [],
    onsets = [],
    beats = [];
  for (let t = 0; t < 180000; t += 500) beats.push(t);
  const line = (start, count, step, holdLast = 900, glide = 0) => {
    const p = phrases.length;
    for (let i = 0; i < count; i++) {
      const t = start + i * step,
        last = i === count - 1;
      onsets.push([t, last ? 120 : 80 + ((i * 37) % 60), p, 55 + (i % 5), last ? holdLast : 0, last ? glide : 0]);
    }
    phrases.push([start - 20, start + (count - 1) * step + holdLast + 200]);
  };
  // Verse 1 area: slow singing 8–40 s.
  for (let s = 8000; s < 40000; s += 4000) line(s, 5, 500, 900, s === 16000 ? 4 : 0);
  // Gap, then a dense part 60–100 s (eighth notes and fast runs).
  for (let s = 60000; s < 100000; s += 4000) line(s, 12, 250, 600, s === 72000 ? -3 : 0);
  return { version: 1, audioHash: H, durationMs: 180000, bpm: 120, beats, vocals: [[7980, 40000], [59980, 100000]], phrases, onsets };
}

