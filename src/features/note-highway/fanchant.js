// Fanchant: in the loudest, busiest parts of a song (the chorus, as near as the chart can tell)
// three keys in a row become hearts. Hit all three and the crowd shouts "Quách Văn Thơm!".
// The hearts come from the chart alone, so every device and every replay gets the same ones,
// and the server can trust the bonus bound (at most CHANTS × HEARTS_PER_CHANT hearts).
import { CHANTS, HEARTS_PER_CHANT } from './config.js';

const WINDOW_MS = 12000; // how far around a key its "busyness" is measured
const MIN_GAP = 180; // hearts are single keys with a clear gap before the next one
const MAX_GAP = 1100;
const APART_MS = 20000; // chants are at least this far apart

/**
 * Heart keys of a chart: Map note id → { chant, index } (chant 0..CHANTS-1, index 0..2).
 * Only single taps qualify (no hold, no chord); a chant is three of them in a row.
 */
export function fanchantOf(notes) {
  const sorted = [...notes].sort((a, b) => a.atMs - b.atMs || a.lane - b.lane);
  if (sorted.length < HEARTS_PER_CHANT * 4) return new Map();
  const end = sorted.at(-1).atMs;
  const beat = new Map();
  for (const n of sorted) beat.set(n.atMs, (beat.get(n.atMs) || 0) + 1);
  const single = (n) => n.type !== 'hold' && n.type !== 'slide' && !(n.durationMs > 0) && beat.get(n.atMs) === 1;
  // Busyness: keys within ±WINDOW_MS/2 (two pointers over the sorted keys).
  const busy = new Array(sorted.length);
  for (let i = 0, lo = 0, hi = 0; i < sorted.length; i++) {
    const t = sorted[i].atMs;
    while (sorted[lo].atMs < t - WINDOW_MS / 2) lo++;
    while (hi < sorted.length && sorted[hi].atMs <= t + WINDOW_MS / 2) hi++;
    busy[i] = hi - lo;
  }
  const runs = [];
  for (let i = 0; i + HEARTS_PER_CHANT <= sorted.length; i++) {
    const run = sorted.slice(i, i + HEARTS_PER_CHANT);
    if (run[0].atMs < end * 0.12 || !run.every(single)) continue;
    let ok = true;
    for (let k = 1; k < run.length && ok; k++) {
      const gap = run[k].atMs - run[k - 1].atMs;
      ok = gap >= MIN_GAP && gap <= MAX_GAP;
    }
    const next = sorted[i + HEARTS_PER_CHANT];
    if (ok && next && next.atMs - run.at(-1).atMs < MIN_GAP) ok = false;
    if (ok) runs.push({ run, busy: busy[i], at: run[0].atMs });
  }
  // The busiest runs first (earlier on a tie), kept apart from each other, then in song order.
  runs.sort((a, b) => b.busy - a.busy || a.at - b.at);
  const picked = [];
  for (const r of runs) {
    if (picked.length >= CHANTS) break;
    if (picked.every((p) => Math.abs(p.at - r.at) >= APART_MS)) picked.push(r);
  }
  picked.sort((a, b) => a.at - b.at);
  const hearts = new Map();
  picked.forEach((p, chant) => p.run.forEach((n, index) => hearts.set(n.id, { chant, index })));
  return hearts;
}
