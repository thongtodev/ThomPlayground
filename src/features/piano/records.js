// Personal records per song and verse (kept on this device). A best is never
// replaced by a lower result: every field keeps its own best.
import { levelOfVerse } from '../../../audio-worker/chart.mjs';

export const HISTORY_KEY = 'piano-verse-history';
export const RULES = 4;

export function verseRecords(history, songId, verse, rev) {
  return history.filter((r) => r.rules === RULES && r.id === songId && r.verse === verse && (rev == null || r.rev === rev));
}

/** Best of every field for one verse chart revision (null = never finished). */
export function bestRecord(history, songId, verse, rev) {
  const rows = verseRecords(history, songId, verse, rev).filter((r) => !r.failed);
  if (!rows.length) return null;
  const top = rows.reduce((a, r) => (r.score > a.score ? r : a));
  return {
    score: top.score,
    accuracy: Math.max(...rows.map((r) => r.accuracy)),
    tier: Math.max(...rows.map((r) => r.tier || 0)),
    maxCombo: Math.max(...rows.map((r) => r.maxCombo || 0)),
    fullCombo: rows.some((r) => r.fullCombo),
    allPerfect: rows.some((r) => r.allPerfect),
    Perfect: top.Perfect,
    Good: top.Good,
    Bad: top.Bad,
    Miss: top.Miss,
    Wrong: top.Wrong,
    plays: rows.length,
    level: levelOfVerse(verse),
  };
}

/** Verse 2 opens once Verse 1 of the song has 3 stars (any version of its map). */
export const verse2Unlocked = (history, songId) => verseRecords(history, songId, 1).some((r) => !r.failed && r.tier >= 3);
