import test from 'node:test';
import assert from 'node:assert/strict';
import { validateChart, verseErrors } from '../audio-worker/chart.mjs';
import { generatePack, generateVerseChart, repairChart, suggestVerses, validatePack } from '../audio-worker/verse.mjs';
import { analyzeDifficulty, compareChallenges } from '../audio-worker/difficulty.mjs';
import { earnedStars, earnedCrowns, earnedTier, STAR_THRESHOLDS, CROWN_THRESHOLDS } from '../src/features/piano/stars.js';
import { bestRecord, verse2Unlocked, RULES } from '../src/features/piano/records.js';
import { analysisFixture, verseChart } from './pianoFixtures.mjs';

const n = (lane, atMs, type = 'tap', durationMs = 0, toLane) => ({ lane, atMs, type, durationMs, ...(toLane != null ? { toLane } : {}) });

test('validator: segment, key types, chords per challenge, Hold + Tap only on Crown', () => {
  const star = verseChart('star', [n(0, 11000), n(1, 11600), n(2, 12200, 'hold', 900), n(1, 14000, 'slide', 800, 3), n(0, 16000), n(3, 16000)]);
  assert.equal(validateChart(star).passed, true, validateChart(star).errors.join());
  assert.equal(validateChart(star).stats.doubles, 1);
  assert.equal(validateChart(star).stats.slides, 1);
  // outside the verse segment
  assert.match(validateChart(verseChart('star', [n(0, 9000)])).errors.join(), /ngoài đoạn Verse/);
  // Triple: Crown only
  const triple = [n(0, 52000), n(1, 52000), n(3, 52000)];
  assert.match(validateChart(verseChart('star', [n(0, 12000), n(1, 12000), n(3, 12000)])).errors.join(), /quá 2 phím/);
  assert.equal(validateChart(verseChart('crown', triple)).passed, true);
  assert.match(validateChart(verseChart('crown', [...triple.map((x) => ({ ...x, atMs: 53000 })), n(2, 53000)])).errors.join(), /quá 3 phím/);
  // chords of different types or slides in chords are rejected
  assert.match(validateChart(verseChart('crown', [n(0, 52000), n(2, 52000, 'hold', 600)])).errors.join(), /cùng loại/);
  // slide needs another target lane; a slide covers every lane on its path
  assert.match(validateChart(verseChart('crown', [n(1, 52000, 'slide', 600, 1)])).errors.join(), /làn đích/);
  assert.match(validateChart(verseChart('crown', [n(0, 52000, 'slide', 800, 2), n(1, 52900)])).errors.join(), /cùng làn/);
  // Hold + Tap: one tap in another lane during a hold, on Crown only
  const holdTap = [n(0, 52000, 'hold', 1200), n(3, 52500)];
  assert.equal(validateChart(verseChart('crown', holdTap)).passed, true, validateChart(verseChart('crown', holdTap)).errors.join());
  assert.equal(validateChart(verseChart('crown', holdTap)).stats.holdTaps, 1);
  assert.match(validateChart(verseChart('star', holdTap.map((x) => ({ ...x, atMs: x.atMs - 40000 })))).errors.join(), /đè lên nốt đang giữ/);
  assert.match(validateChart(verseChart('crown', [n(0, 52000, 'slide', 1200, 1), n(3, 52500)])).errors.join(), /đè lên/);
  // impossible runs: too dense for a phone
  const dense = Array.from({ length: 9 }, (_, i) => n(i % 4, 12000 + i * 151));
  assert.match(validateChart(verseChart('star', dense)).errors.join(), /Mật độ/);
  // the level must match the verse
  assert.match(validateChart({ ...star, verse: 2 }).errors.join(), /Verse 1/);
});

test('verses: inside the song, long enough, in order, never overlapping (a gap is fine)', () => {
  assert.deepEqual(verseErrors([[0, 30000], [30000, 60000]], 100000), []);
  assert.deepEqual(verseErrors([[0, 30000], [45000, 60000]], 100000), []);
  assert.match(verseErrors([[0, 30000], [29000, 60000]], 100000).join(), /không được chồng/);
  // Any length: a very short or a very long verse is fine.
  assert.deepEqual(verseErrors([[0, 1000], [30000, 100000]], 100000), []);
  assert.match(verseErrors([[5000, 5000], [30000, 60000]], 100000).join(), /đầu ≥ cuối/);
  assert.match(verseErrors([[0, 30000], [60000, 120000]], 100000).join(), /ngoài bài/);
  assert.match(verseErrors([[0, 30000]], 100000).join(), /2 Verse/);
});

test('stars 50/75/90 %, crowns 75/88/95 % and 3 crowns need a nearly clean, completed run', () => {
  assert.deepEqual(STAR_THRESHOLDS, [50, 75, 90]);
  assert.deepEqual(CROWN_THRESHOLDS, [75, 88, 95]);
  assert.deepEqual([49.9, 50, 75, 89.9, 90].map(earnedStars), [0, 1, 2, 2, 3]);
  const clean = { accuracy: 96, units: 200, Miss: 1, Wrong: 1, Bad: 4, completed: true };
  assert.equal(earnedCrowns(clean), 3);
  assert.equal(earnedCrowns({ ...clean, Miss: 2 }), 2); // Miss + Wrong 3 > 1 % of 200
  assert.equal(earnedCrowns({ ...clean, Bad: 5 }), 2); // Bad 5 > 2 %
  assert.equal(earnedCrowns({ ...clean, completed: false }), 2);
  assert.equal(earnedCrowns({ ...clean, accuracy: 88 }), 2);
  assert.equal(earnedCrowns({ ...clean, accuracy: 74 }), 0);
  assert.equal(earnedTier('crown', { ...clean, failed: true }), 0);
  assert.equal(earnedTier('star', { accuracy: 91 }), 3);
});

test('records: a best is never replaced by a lower result; Verse 2 opens with 3 stars on Verse 1', () => {
  const rec = (o) => ({ rules: RULES, id: 's1', verse: 1, rev: 'r1', score: 0, accuracy: 0, tier: 0, maxCombo: 0, ...o });
  const history = [
    rec({ score: 900, accuracy: 90, tier: 3, maxCombo: 40, Perfect: 8, fullCombo: true }),
    rec({ score: 950, accuracy: 95, tier: 3, maxCombo: 20, Perfect: 9 }),
    rec({ score: 500, accuracy: 50, tier: 1, maxCombo: 60, allPerfect: false }),
    rec({ score: 999, rev: 'r0' }), // another version of the map
    rec({ score: 0, failed: true }),
  ];
  const best = bestRecord(history, 's1', 1, 'r1');
  assert.deepEqual([best.score, best.accuracy, best.tier, best.maxCombo, best.fullCombo, best.Perfect, best.plays], [950, 95, 3, 60, true, 9, 3]);
  assert.equal(bestRecord(history, 's1', 2, 'r1'), null);
  assert.equal(verse2Unlocked(history, 's1'), true);
  assert.equal(verse2Unlocked([rec({ tier: 2 })], 's1'), false);
  assert.equal(verse2Unlocked([rec({ tier: 3, failed: true })], 's1'), false);
  assert.equal(verse2Unlocked([{ ...rec({ tier: 3 }), rules: 3 }], 's1'), false, 'old whole-song records do not count');
});

test('AI suggestion: Verse 1 at the first sung line, Verse 2 later, never overlapping', () => {
  const a = analysisFixture();
  const v = suggestVerses(a);
  assert.ok(v, 'two segments found');
  assert.deepEqual(verseErrors(v, a.durationMs), []);
  assert.ok(v[0][0] <= 8000 && v[0][0] >= 6000, JSON.stringify(v));
  assert.ok(v[1][0] >= 58000, 'Verse 2 is the dense part: ' + JSON.stringify(v));
  assert.equal(suggestVerses({ ...a, phrases: [], onsets: [] }), null);
});

test('Star and Crown: same rules, Crown denser and harder but playable; no notes where nobody sings', () => {
  const a = analysisFixture();
  const { pack, quality } = generatePack(a);
  assert.equal(quality.passed, true, JSON.stringify(quality.reasons));
  const { star, crown } = pack;
  for (const c of [star, crown]) {
    assert.equal(validateChart(c).passed, true, validateChart(c).errors.join());
    assert.ok(c.notes.every((x) => a.phrases.some(([s, e]) => x.atMs >= s - 120 && x.atMs <= e + 120)), 'only inside sung lines');
  }
  const ds = analyzeDifficulty(star),
    dc = analyzeDifficulty(crown);
  assert.ok(dc.difficultyScore > ds.difficultyScore + 8, ds.difficultyScore + ' vs ' + dc.difficultyScore);
  assert.ok(dc.notesPerSecond > ds.notesPerSecond);
  assert.ok(crown.notes.some((x) => x.type === 'rapid'), 'fast runs on Crown');
  assert.ok(!star.notes.some((x) => x.type === 'rapid'), 'no fast runs on Star');
  assert.ok(dc.minimumGapMs >= 150, 'no impossible runs');
  assert.ok(star.approachMs > crown.approachMs, 'Crown falls faster (constant within the verse)');
  assert.deepEqual(validatePack(pack).errors, []);
  // Determinism and per-challenge regeneration.
  assert.deepEqual(generatePack(a).pack, pack);
  assert.deepEqual(generateVerseChart(a, pack.verses[1], 'crown').chart, crown);
});

test('a Verse 2 without enough rhythm gets a warning for Admin instead of filler notes', () => {
  const a = analysisFixture();
  // Both verses on slow singing: Crown cannot be much harder.
  const { pack, quality } = generatePack(a, [[7000, 22000], [23500, 40000]]);
  assert.ok(pack);
  assert.ok(quality.warnings.some((w) => /chưa đủ nhịp/.test(w)), JSON.stringify(quality.warnings));
  // Keys stay on the singer's syllables (no invented rhythm).
  const times = new Set(a.onsets.map((o) => o[0]));
  const near = (t) => [...times].some((x) => Math.abs(x - t) <= 40) || a.beats.includes(t);
  assert.ok(pack.crown.notes.every((x) => near(x.atMs)));
  assert.ok(compareChallenges(analyzeDifficulty(pack.star), analyzeDifficulty(pack.crown)).length > 0);
});

test('difficulty analyzer reports every metric and does not judge by note count alone', () => {
  const slow = verseChart('crown', Array.from({ length: 20 }, (_, i) => n(i % 2, 51000 + i * 1000)));
  const fewButHard = verseChart(
    'crown',
    [n(0, 51000), n(1, 51000), n(3, 51000), n(0, 51600, 'slide', 800, 3), n(1, 52800), n(3, 52980, 'rapid'), n(1, 53160, 'rapid'), n(2, 53340, 'rapid')],
  );
  const d = analyzeDifficulty(fewButHard);
  for (const k of ['totalNotes', 'notesPerSecond', 'averageGapMs', 'minimumGapMs', 'burstDensity', 'laneSwitching', 'simultaneous', 'holdComplexity', 'slideComplexity', 'rhythmComplexity', 'difficultyScore'])
    assert.ok(k in d, k);
  assert.ok(fewButHard.notes.length < slow.notes.length);
  assert.ok(d.difficultyScore > analyzeDifficulty(slow).difficultyScore - 10, 'complexity counts, not only the count');
  assert.equal(d.simultaneous.triples, 1);
});

test('repair drops only the notes that break a rule', () => {
  const bad = verseChart('star', [n(0, 11000), n(0, 11100), n(1, 12000)]);
  assert.equal(validateChart(bad).passed, false);
  const fixed = repairChart(bad);
  assert.equal(validateChart(fixed).passed, true);
  assert.equal(fixed.notes.length, 2);
});
