// Seasonal stages, unlocked by what the player has done (the local result history):
// the concert night from the start, then the outdoor stage, the Christmas stage and the Tết stage.
// Every song counts once (its best result); the order of unlocking is not fixed.
// A goal never asks for more songs than the library has: with 3 playable songs, Tết asks for S on 3.

const RANK_ORDER = { S: 4, A: 3, B: 2, C: 1, D: 0 };

export const STAGES = Object.freeze([
  { id: 'concert', name: 'Đêm concert', need: null },
  { id: 'outdoor', name: 'Sân khấu ngoài trời', need: { text: (n) => 'Đạt hạng A trở lên ở ' + n + ' bài', count: 3, test: (r) => RANK_ORDER[r.rank] >= RANK_ORDER.A } },
  { id: 'christmas', name: 'Sân khấu Giáng sinh', need: { text: (n) => 'Trọn combo ' + n + ' bài', count: 1, test: (r) => r.fullCombo } },
  { id: 'tet', name: 'Sân khấu Tết', need: { text: (n) => 'Đạt hạng S ở ' + n + ' bài', count: 5, test: (r) => r.rank === 'S' } },
]);
export const DEFAULT_STAGE = 'concert';

/** Songs (distinct ids) with at least one result passing test. */
function songsWhere(history, test) {
  const ids = new Set();
  for (const r of history || []) if (r && r.id && test(r)) ids.add(r.id);
  return ids.size;
}

/**
 * Every stage with { unlocked, have, count, goal } from the history.
 * all: every stage open (Admin, dev build). songs: playable songs in the library (caps the goals).
 */
export function stageProgress(history, all = false, songs = Infinity) {
  return STAGES.map((s) => {
    if (!s.need || all) return { ...s, unlocked: true, have: 0, count: 0, goal: '' };
    const count = Math.max(1, Math.min(s.need.count, songs || 1)),
      have = songsWhere(history, s.need.test);
    return { ...s, unlocked: have >= count, have: Math.min(have, count), count, goal: s.need.text(count) };
  });
}

/** The stage to play on: the chosen one if it is unlocked, else the concert night. */
export function stageFor(history, chosen, all = false, songs = Infinity) {
  const s = stageProgress(history, all, songs).find((x) => x.id === chosen);
  return s?.unlocked ? s.id : DEFAULT_STAGE;
}

/** Stages unlocked by the newest result (in after, not in before). */
export function newlyUnlocked(before, after, songs = Infinity) {
  const was = new Set(stageProgress(before, false, songs).filter((s) => s.unlocked).map((s) => s.id));
  return stageProgress(after, false, songs).filter((s) => s.unlocked && !was.has(s.id));
}

/** Locked stages the newest result brought closer (have went up, still locked): the result says how close. */
export function stepsCloser(before, after, songs = Infinity) {
  const was = new Map(stageProgress(before, false, songs).map((s) => [s.id, s.have]));
  return stageProgress(after, false, songs).filter((s) => s.need && !s.unlocked && s.have > (was.get(s.id) ?? 0));
}
