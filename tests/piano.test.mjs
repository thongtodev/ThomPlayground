import test from 'node:test';
import assert from 'node:assert/strict';
import { PianoRun, gradeFor, POINTS, WRONG_PENALTY } from '../src/features/piano/engine.js';
import { boardMetrics, tileBounds, insideTile, HIT_LINE } from '../src/features/piano/tiles.js';
import { verseStage, leadInMs } from '../src/features/piano/verses.js';
import { noteUnits, chartUnits, checkpointTimes, GENERATOR_VERSION, validateChart } from '../audio-worker/chart.mjs';
import { analyzeAudio } from '../audio-worker/analysis.mjs';
import { generateSong } from '../audio-worker/generator.mjs';
import { BEAT_LEAD_MS } from '../audio-worker/music.mjs';
import { readId3 } from '../audio-worker/decode.mjs';

const tap = (id, lane, atMs) => ({ id, lane, atMs, type: 'tap', durationMs: 0 });
const hold = (id, lane, atMs, durationMs) => ({ id, lane, atMs, type: 'hold', durationMs });
const slide = (id, lane, toLane, atMs, durationMs) => ({ id, lane, toLane, atMs, type: 'slide', durationMs });

test('timing grades: Perfect / Good / Bad by distance from the beat; points 100 / 70 / 10 / 0', () => {
  assert.equal(gradeFor(0, 150), 'Perfect');
  assert.equal(gradeFor(-49, 150), 'Perfect');
  assert.equal(gradeFor(90, 150), 'Good');
  assert.equal(gradeFor(-140, 150), 'Bad');
  assert.equal(gradeFor(160, 150), null);
  assert.deepEqual(POINTS, { Perfect: 100, Good: 70, Bad: 10, Miss: 0 });
  assert.equal(WRONG_PENALTY, 25);
});

test('scoring units: Tap/Rapid 1 per key, Hold and Slide = start + one per 500 ms checkpoint', () => {
  assert.equal(noteUnits(tap(1, 0, 0)), 1);
  assert.equal(noteUnits({ ...tap(1, 0, 0), type: 'rapid' }), 1);
  assert.equal(noteUnits(hold(1, 0, 0, 400)), 2); // short hold: start + its end
  assert.equal(noteUnits(hold(1, 0, 0, 1000)), 3);
  assert.equal(noteUnits(slide(1, 0, 2, 0, 1600)), 4);
  assert.deepEqual(checkpointTimes(hold(1, 0, 1000, 1000)), [1500, 2000]);
  // A Double is 2 units, a Triple 3 (one per key).
  assert.equal(chartUnits([tap(1, 0, 0), tap(2, 2, 0), tap(3, 0, 500), tap(4, 1, 500), tap(5, 3, 500)]), 5);
});

test('taps score once, misses break the combo, MaxScore = units × 100', () => {
  const run = new PianoRun({ hitWindowMs: 150, notes: [tap(1, 0, 1000), tap(2, 1, 1300), tap(3, 2, 1600), tap(4, 3, 1900)] });
  assert.equal(run.press(0, 1010), 'hit');
  assert.equal(run.press(0, 1020), false); // no double scoring
  run.advance(1500); // note 2 missed
  assert.equal(run.combo, 0);
  assert.ok(run.missed.has(2));
  run.press(2, 1600);
  run.press(3, 1900);
  const r = run.result();
  assert.deepEqual([r.Perfect, r.Miss, r.maxCombo, r.score, r.maxScore, r.units], [3, 1, 2, 300, 400, 4]);
  assert.equal(r.accuracy, 75);
  assert.equal(r.fullCombo, false);
});

test('Wrong taps cost 25 each, break the combo, and the score never goes below 0', () => {
  const run = new PianoRun({ hitWindowMs: 150, notes: [tap(1, 0, 1000), tap(2, 1, 2000)] });
  run.stray(500);
  assert.equal(run.score, 0); // clamped at 0
  run.press(0, 1000);
  assert.equal(run.score, 75); // 100 − 25
  run.stray(1500);
  assert.equal(run.combo, 0);
  run.press(1, 2000);
  const r = run.result();
  assert.deepEqual([r.score, r.Wrong, r.Miss, r.maxCombo], [150, 2, 0, 1]);
  assert.equal(r.fullCombo, false); // a Wrong tap breaks Full Combo
  assert.equal(r.allPerfect, false);
});

test('Full Combo and All Perfect are reported separately', () => {
  const notes = [tap(1, 0, 1000), tap(2, 1, 1600)];
  const ap = new PianoRun({ hitWindowMs: 150, notes });
  ap.press(0, 1000);
  ap.press(1, 1600);
  assert.deepEqual([ap.result().fullCombo, ap.result().allPerfect], [true, true]);
  const fc = new PianoRun({ hitWindowMs: 150, notes });
  fc.press(0, 1000);
  fc.press(1, 1680); // Good
  assert.deepEqual([fc.result().fullCombo, fc.result().allPerfect], [true, false]);
});

test('no Miss is counted while a tile is still falling (before its window)', () => {
  const run = new PianoRun({ hitWindowMs: 150, notes: [tap(1, 0, 15000)] });
  for (let t = 13000; t <= 15100; t += 16) run.advance(t);
  assert.equal(run.counts.Miss, 0);
  run.advance(15151);
  assert.equal(run.counts.Miss, 1);
});

test('holds score the start and every checkpoint while the finger stays down', () => {
  const map = { hitWindowMs: 150, notes: [hold(1, 0, 1000, 1000)] };
  const full = new PianoRun(map);
  full.press(0, 1000);
  for (let t = 1000; t <= 2500; t += 16) full.advance(t);
  full.release(0, 2500);
  assert.deepEqual([full.counts.Perfect, full.score, full.maxScore], [3, 300, 300]);
  const lateHead = new PianoRun(map);
  lateHead.press(0, 1120); // Bad start
  lateHead.advance(2100);
  assert.deepEqual([lateHead.counts.Bad, lateHead.counts.Perfect], [1, 2]);
  const early = new PianoRun(map);
  early.press(0, 1000);
  early.release(0, 1300); // let go: both checkpoints are lost
  early.advance(2100);
  assert.deepEqual([early.counts.Perfect, early.counts.Miss, early.combo], [1, 2, 0]);
  const nearEnd = new PianoRun(map);
  nearEnd.press(0, 1000);
  nearEnd.release(0, 1950); // within the Good window of the end: held to the end
  nearEnd.advance(2100);
  assert.equal(nearEnd.counts.Perfect, 3);
  const missed = new PianoRun(map);
  missed.advance(1200); // never pressed: start and both checkpoints are Miss
  assert.equal(missed.counts.Miss, 3);
});

test('pause in the middle of a hold: checkpoints wait, the hold can be re-grabbed', () => {
  const run = new PianoRun({ hitWindowMs: 150, notes: [hold(1, 0, 1000, 1000)] });
  run.press(0, 1000);
  run.advance(1400);
  run.suspend();
  // after resume the clock replays from earlier: nothing is judged twice
  run.advance(1300);
  assert.equal(run.counts.Perfect, 1);
  assert.equal(run.press(0, 1420), 'regrab');
  run.advance(2100);
  assert.equal(run.counts.Perfect, 3);
  // Let go by the player (not a pause): the hold is over, pressing again is not a re-grab.
  const letGo = new PianoRun({ hitWindowMs: 150, notes: [hold(1, 0, 1000, 1000)] });
  letGo.press(0, 1000);
  letGo.release(0, 1200);
  assert.equal(letGo.press(0, 1300), false);
  letGo.advance(2100);
  assert.deepEqual([letGo.counts.Perfect, letGo.counts.Miss], [1, 2]);
  const lost = new PianoRun({ hitWindowMs: 150, notes: [hold(1, 0, 1000, 1000)] });
  lost.press(0, 1000);
  lost.suspend();
  lost.advance(2100); // never re-grabbed
  assert.deepEqual([lost.counts.Perfect, lost.counts.Miss], [1, 2]);
});

test('slides: the finger must follow the path from the start lane to the target lane', () => {
  const map = { hitWindowMs: 150, notes: [slide(1, 0, 2, 1000, 1000)] };
  const good = new PianoRun(map);
  assert.equal(good.press(0, 1000, 'p1', 0.1), 'hit');
  good.move('p1', 1.0);
  good.advance(1500); // halfway: lane 1 expected
  good.move('p1', 2.1);
  good.advance(2000);
  good.release(0, 2050, 'p1');
  assert.deepEqual([good.counts.Perfect, good.counts.Miss], [3, 0]);
  const stuck = new PianoRun(map);
  stuck.press(0, 1000, 'p1', 0);
  stuck.advance(2100); // never moved
  assert.deepEqual([stuck.counts.Perfect, stuck.counts.Miss], [1, 2]); // only the start: the finger stayed in lane 1
  // Keyboard: pressing the next keys on the path joins the slide (not a Wrong tap).
  const keys = new PianoRun(map);
  keys.press(0, 1000);
  assert.equal(keys.press(1, 1400), 'slide');
  keys.advance(1500);
  assert.equal(keys.press(2, 1900), 'slide');
  keys.advance(2000);
  assert.deepEqual([keys.counts.Perfect, keys.counts.Wrong], [3, 0]);
  // A slide whose checkpoint was lost cannot be joined again.
  const left = new PianoRun({ hitWindowMs: 150, notes: [slide(1, 0, 2, 1000, 1500)] });
  left.press(0, 1000, 'p1', 0);
  left.release(0, 1100, 'p1');
  left.advance(1600); // first checkpoint lost
  assert.equal(left.press(1, 1700, 'p2', 1), false);
  left.advance(2600);
  assert.deepEqual([left.counts.Perfect, left.counts.Miss], [1, 3]);
});

test('letting go on time: a slide lifted just before or at its end, and a hold lifted right after a checkpoint, keep those checkpoints', () => {
  const map = { hitWindowMs: 150, notes: [slide(1, 0, 2, 1000, 1000)] };
  for (const liftAt of [1960, 2000, 2015]) {
    const run = new PianoRun(map);
    run.press(0, 1000, 'p1', 0.1);
    run.move('p1', 1.0);
    run.advance(1500);
    run.move('p1', 2.0);
    run.release(0, liftAt, 'p1'); // no frame ran between the end and the lift
    run.advance(2200);
    assert.deepEqual([run.counts.Perfect, run.counts.Miss], [3, 0], 'slide lifted at ' + liftAt);
  }
  // A hold let go 5 ms after its middle checkpoint, before any frame scored it: that checkpoint is Perfect.
  const held = new PianoRun({ hitWindowMs: 150, notes: [hold(1, 0, 1000, 1000)] });
  held.press(0, 1000);
  held.release(0, 1505);
  held.advance(2100);
  assert.deepEqual([held.counts.Perfect, held.counts.Miss], [2, 1]);
});

test('tiles enter from above the top edge and reach the hit line on the beat', () => {
  const m = boardMetrics(400, 800, 2000),
    n = tap(1, 1, 15000);
  const spawn = tileBounds(n, 13000, m);
  assert.ok(spawn.y + spawn.h <= 0.001, 'fully above the top edge when it appears');
  const half = tileBounds(n, 14000, m);
  assert.ok(half.y > 0 && half.y < m.hitY);
  const on = tileBounds(n, 15000, m);
  assert.ok(Math.abs(on.y + on.h / 2 - 800 * HIT_LINE) < 0.001);
  assert.ok(tileBounds(n, 15300, m).y > on.y);
  assert.ok(insideTile(on, 150, 800 * HIT_LINE));
  assert.ok(!insideTile(on, 50, 800 * HIT_LINE));
  // constant speed: equal times give equal distances (no jumps between frames)
  const a = tileBounds(n, 14100, m).y - tileBounds(n, 14000, m).y,
    b = tileBounds(n, 14900, m).y - tileBounds(n, 14800, m).y;
  assert.ok(Math.abs(a - b) < 1e-9);
});

test('a verse plays on its own clock and starts the MP3 at its segment', () => {
  const chart = {
    startMs: 30000,
    endMs: 60000,
    durationMs: 200000,
    approachMs: 2000,
    notes: [tap(1, 0, 30500), hold(2, 1, 40000, 800)],
    phrases: [[30200, 45000]],
    vocals: [[30000, 50000]],
    beats: [30000, 30500],
  };
  const map = verseStage(chart, 200010);
  assert.deepEqual(map.notes.map((n) => n.atMs), [500, 10000]);
  assert.deepEqual([map.startMs, map.durationMs, map.audioDurationMs], [30000, 30000, 200010]);
  assert.deepEqual(map.phrases, [[200, 15000]]);
  assert.equal(chart.notes[0].atMs, 30500, 'the stored chart is not changed');
});

test('lead-in: verses that start singing at once get a get-ready fall; long intros play at once', () => {
  assert.equal(leadInMs({ approachMs: 2000, notes: [tap(1, 0, 300)] }), 2200);
  assert.equal(leadInMs({ approachMs: 2000, notes: [tap(1, 0, 15000)] }), 0);
});

test('keys are judged only within ±150 ms: a tap earlier is Wrong, a key past the window is Miss', () => {
  const map = { hitWindowMs: 150, earlyMs: 2000, lateMs: 600, notes: [tap(1, 0, 5000), tap(2, 1, 5300), tap(3, 2, 5600), hold(4, 3, 5900, 1000)] };
  const run = new PianoRun(map);
  assert.equal(run.press(0, 3500), false); // on screen but far from the beat: not a hit (Stage counts it Wrong)
  assert.equal(run.press(0, 4840), false); // 160 ms early
  assert.equal(run.press(0, 4860), 'hit'); // 140 ms early: Bad
  assert.equal(run.grades.get(1), 'Bad');
  assert.equal(run.press(1, 5310), 'hit');
  assert.equal(run.grades.get(2), 'Perfect');
  run.advance(5749); // 149 ms after the beat: still waiting
  assert.equal(run.counts.Miss, 0);
  run.advance(5751); // past the window: Miss at once, no more tapping
  assert.equal(run.counts.Miss, 1);
  assert.equal(run.press(2, 5760), false);
  const late = new PianoRun(map);
  late.advance(6051);
  assert.equal(late.counts.Miss, 6); // 3 taps + hold start + 2 checkpoints
});

test('tapping just before the window loses the key; Bad breaks the combo', async () => {
  const { EARLY_MISS_MS, POINTS } = await import('../src/features/piano/engine.js');
  assert.deepEqual([EARLY_MISS_MS, POINTS.Bad], [100, 10]);
  const run = new PianoRun({ hitWindowMs: 150, notes: [tap(1, 0, 5000), tap(2, 0, 6000), tap(3, 1, 7000), tap(4, 2, 7000)] });
  assert.equal(run.earlyMiss(0, 4700), false, 'too early: only a Wrong tap');
  assert.equal(run.earlyMiss(0, 4800), true, '200 ms early: the key is lost');
  assert.deepEqual([run.counts.Miss, run.index[0]], [1, 1]);
  assert.equal(run.press(0, 5000), false, 'the lost key cannot be tapped any more');
  assert.equal(run.earlyMiss(0, 5860), false, 'inside the window: a normal tap');
  assert.equal(run.press(0, 5860), 'hit');
  assert.deepEqual([run.grades.get(2), run.combo], ['Bad', 0], 'Bad breaks the combo');
  assert.equal(run.points, 10);
  // A chord: one key tapped too early loses the whole beat.
  assert.equal(run.earlyMiss(1, 6800), true);
  assert.deepEqual([run.grades.get(3), run.grades.get(4), run.counts.Miss], ['Miss', 'Miss', 3]);
  const r = run.result();
  assert.equal(r.fullCombo, false);
  // Fast run in one lane: a late tap on a key never loses the next one.
  const fast = new PianoRun({ hitWindowMs: 150, notes: [tap(1, 0, 1000), tap(2, 0, 1200)] });
  fast.press(0, 1000);
  assert.equal(fast.earlyMiss(0, 1100), false);
  assert.equal(fast.counts.Miss, 0);
  // Full Combo needs no Bad.
  const bad = new PianoRun({ hitWindowMs: 150, notes: [tap(1, 0, 1000)] });
  bad.press(0, 1140);
  assert.equal(bad.result().fullCombo, false);
});

test('a key on a phone board can be tapped while it covers half of the target frame', async () => {
  const { boardMetrics } = await import('../src/features/piano/tiles.js');
  const m = boardMetrics(390, 700, 2150),
    half = m.head / 2 / m.speed;
  assert.ok(half > 200 && half < 260, String(half));
  const run = new PianoRun({ hitWindowMs: 150, notes: [tap(1, 0, 5000), tap(2, 1, 6000), tap(3, 2, 7000)] });
  run.fitTile(half);
  assert.equal(run.early, Math.round(half));
  // Half of the key in the frame, 220 ms early: Bad, not Miss.
  assert.equal(run.earlyMiss(0, 4780), false);
  assert.equal(run.press(0, 4780), 'hit');
  assert.equal(run.grades.get(1), 'Bad');
  // Perfect and Good keep their timing.
  run.press(1, 6040);
  assert.equal(run.grades.get(2), 'Perfect');
  // Before half of the key is in the frame: the key is lost.
  assert.equal(run.earlyMiss(2, 7000 - Math.round(half) - 50), true);
  assert.equal(run.grades.get(3), 'Miss');
  // Late side: Miss once the key has fallen past half of the frame.
  const late = new PianoRun({ hitWindowMs: 150, notes: [tap(1, 0, 5000)] });
  late.fitTile(half);
  late.advance(5200);
  assert.equal(late.counts.Miss, 0);
  late.advance(5000 + Math.round(half) + 1);
  assert.equal(late.counts.Miss, 1);
});

test('random tapping: 3 Wrong taps within a second cost a heart', async () => {
  const { SPAM_WRONGS, SPAM_MS } = await import('../src/features/piano/engine.js');
  assert.deepEqual([SPAM_WRONGS, SPAM_MS], [3, 1000]);
  const run = new PianoRun({ hitWindowMs: 150, notes: [tap(1, 0, 5000)] });
  assert.deepEqual([run.stray(100), run.stray(400), run.stray(900)], [false, false, true]);
  assert.deepEqual([run.stray(1000), run.stray(1300)], [false, false], 'counting starts again after a heart');
  assert.equal(run.stray(2400), false, 'slow mistakes are only Wrong');
  assert.equal(run.counts.Wrong, 6);
});

test('a Double or Triple scores only when every key is pressed together', () => {
  const chord = (more = []) => ({ hitWindowMs: 150, notes: [tap(1, 0, 1000), tap(2, 2, 1000), ...more, tap(9, 1, 2000)] });
  // Both keys: one beat, graded by the weaker press.
  let run = new PianoRun(chord());
  assert.equal(run.press(0, 1000), 'hit');
  assert.equal(run.counts.Perfect, 0, 'waits for the other key');
  assert.equal(run.waiting(1), true);
  run.press(2, 1080);
  assert.deepEqual([run.grades.get(1), run.grades.get(2), run.counts.Good, run.combo], ['Good', 'Good', 2, 2]);
  // One key only: the whole beat is Miss, the other key cannot be tapped later.
  run = new PianoRun(chord());
  run.press(0, 1000);
  run.advance(1200);
  assert.deepEqual([run.counts.Miss, run.counts.Perfect, run.score], [2, 0, 0]);
  assert.equal(run.press(2, 1210), false);
  // Keys too far apart are not "together".
  run = new PianoRun(chord());
  run.press(0, 900);
  run.press(2, 1100);
  assert.equal(run.counts.Miss, 2);
  // A double hold: checkpoints count once both keys are down.
  run = new PianoRun({ hitWindowMs: 150, notes: [hold(1, 0, 1000, 1000), hold(2, 3, 1000, 1000)] });
  run.press(0, 1000);
  run.press(3, 1020);
  run.advance(2001);
  assert.deepEqual([run.counts.Perfect, run.counts.Miss], [6, 0]);
  run = new PianoRun({ hitWindowMs: 150, notes: [hold(1, 0, 1000, 1000), hold(2, 3, 1000, 1000)] });
  run.press(0, 1000);
  run.advance(2001);
  assert.deepEqual([run.counts.Perfect, run.counts.Miss], [0, 6]);
});

test('a key is shortened when the next key of its lane is close', async () => {
  const { laneGaps, offscreenMs } = await import('../src/features/piano/tiles.js');
  const m = boardMetrics(400, 800, 2000);
  const notes = [tap(1, 0, 5000), tap(2, 0, 5280), tap(3, 1, 5000)];
  const gaps = laneGaps(notes);
  const a = tileBounds(notes[0], 5000, m, gaps.get(1)),
    b = tileBounds(notes[1], 5000, m, gaps.get(2)),
    c = tileBounds(notes[2], 5000, m, gaps.get(3));
  assert.ok(b.y + b.h <= a.y, 'keys of one lane never overlap');
  assert.equal(c.h, m.head);
  assert.ok(offscreenMs(m) > 150);
});

test('keys are played in falling order; keys falling together can be tapped in any order; Hold + Tap', () => {
  const map = { hitWindowMs: 150, earlyMs: 2000, lateMs: 600, notes: [tap(1, 0, 5000), tap(2, 1, 5600), tap(3, 2, 5650), hold(4, 3, 6500, 1000), tap(5, 0, 6800)] };
  const run = new PianoRun(map);
  assert.equal(run.press(1, 4900), false, 'the upper key waits for the lower one');
  assert.equal(run.done.size, 0);
  assert.equal(run.press(0, 5000), 'hit');
  assert.equal(run.press(2, 5640), 'hit', 'keys 50 ms apart: either first');
  assert.equal(run.press(1, 5640), 'hit');
  assert.equal(run.press(3, 6500), 'hit');
  // While the hold is held, the other thumb plays the next key.
  assert.equal(run.press(0, 6800), 'hit');
  run.advance(7500);
  run.release(3, 7500);
  assert.deepEqual([run.counts.Perfect, run.counts.Miss], [7, 0]);
  const r2 = new PianoRun(map);
  r2.advance(5601);
  assert.equal(r2.counts.Miss, 1);
  assert.equal(r2.press(1, 5610), 'hit');
});

test('a key tapped on time is not Wrong when an older key of another lane is already past its Good window', () => {
  const run = new PianoRun({ hitWindowMs: 150, notes: [tap(1, 0, 1000), tap(2, 1, 1200)] });
  assert.equal(run.target(1, 1050), null, 'the older key can still be played well: falling order');
  assert.equal(run.press(1, 1200), 'hit');
  assert.deepEqual([run.grades.get(1), run.grades.get(2), run.counts.Miss, run.combo], ['Miss', 'Perfect', 1, 1]);
  assert.equal(run.press(0, 1210), false, 'the skipped key is lost');
  // An older chord is lost as a whole; an older hold loses its checkpoints too.
  const chord = new PianoRun({ hitWindowMs: 150, notes: [tap(1, 0, 1000), tap(2, 2, 1000), hold(3, 1, 1050, 1000), tap(4, 3, 1200)] });
  chord.fitTile(230);
  assert.equal(chord.press(3, 1200), 'hit');
  assert.deepEqual([chord.grades.get(1), chord.grades.get(2), chord.grades.get(3), chord.grades.get(4)], ['Miss', 'Miss', 'Miss', 'Perfect']);
  assert.equal(chord.counts.Miss, 5); // 2 chord keys + hold start + 2 checkpoints
  // A guess just before the window of a key skips nothing while the older key can still be played.
  const early = new PianoRun({ hitWindowMs: 150, notes: [tap(1, 0, 1000), tap(2, 1, 1300)] });
  assert.equal(early.earlyMiss(1, 1060), false);
  assert.equal(early.counts.Miss, 0);
});

test('a second finger in a held lane does not break the hold when it lifts', () => {
  const run = new PianoRun({ hitWindowMs: 150, notes: [hold(1, 0, 1000, 1000)] });
  assert.equal(run.press(0, 1000, 'a', 0), 'hit');
  assert.equal(run.press(0, 1200, 'b', 0.1), 'regrab');
  assert.equal(run.release(0, 1300, 'b'), null, 'the first finger is still down');
  run.advance(2001);
  assert.deepEqual([run.counts.Perfect, run.counts.Miss], [3, 0]);
  // The last finger lifting early breaks it, reported at once.
  const early = new PianoRun({ hitWindowMs: 150, notes: [hold(1, 0, 1000, 1000)] });
  early.press(0, 1000, 'a', 0);
  early.press(0, 1100, 'b', 0);
  assert.equal(early.release(0, 1200, 'b'), null);
  assert.equal(early.release(0, 1300, 'a')?.id, 1);
  assert.equal(early.release(0, 1310, 'a'), null, 'reported once');
  early.advance(2100);
  assert.deepEqual([early.counts.Perfect, early.counts.Miss], [1, 2]);
});

// --- Generator on a synthetic recording with known syllables -----------------
const SR = 44100;
function synth() {
  const seconds = 34,
    n = SR * seconds,
    vocal = new Float32Array(n),
    music = new Float32Array(n);
  // Accompaniment all the way: chords + kick every 500 ms (BPM 120).
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    music[i] = 0.08 * Math.sin(2 * Math.PI * 110 * t) + 0.05 * Math.sin(2 * Math.PI * 164.8 * t);
    const k = t % 0.5;
    if (k < 0.05) music[i] += 0.3 * Math.sin(2 * Math.PI * 60 * k) * (1 - k / 0.05);
  }
  // Four sung lines with a long final vowel; the last two are faster.
  const syllables = [];
  for (const [start, count, step] of [
    [3.0, 7, 0.5],
    [9.0, 6, 0.5],
    [19.0, 8, 0.375],
    [25.0, 8, 0.375],
  ])
    for (let s = 0; s < count; s++) syllables.push({ at: start + s * step, len: s === count - 1 ? 1.1 : step * 0.72, f0: 220 + 30 * (s % 3) });
  for (const syl of syllables) {
    const a = Math.round(syl.at * SR),
      len = Math.round(syl.len * SR);
    for (let i = 0; i < len; i++) {
      const t = i / SR,
        env = Math.min(1, t / 0.012) * Math.min(1, (syl.len - t) / 0.04);
      let x = 0;
      for (let h = 1; h <= 6; h++) x += Math.sin(2 * Math.PI * syl.f0 * h * t) / h;
      vocal[a + i] += 0.25 * env * x;
    }
  }
  return { vocal, music, syllables, durationMs: seconds * 1000 };
}
// Voice classifier stub: "voice" where the vocal stem is loud (0.48 s hop).
const classifier = async (pcm16) => {
  const voice = [];
  for (let o = 0; o + 15600 <= pcm16.length; o += 7680) {
    let e = 0;
    for (let i = o; i < o + 15600; i++) e += pcm16[i] * pcm16[i];
    voice.push(e / 15600 > 1e-4 ? 0.9 : 0.01);
  }
  return { voice, rap: voice.map(() => 0), music: voice.map(() => 0.5), hopMs: 480, centerMs: 487.5 };
};

test('generator: two verses, notes only where somebody sings, on the syllables, deterministic and valid', async () => {
  const { vocal, music, syllables, durationMs } = synth();
  const left = new Float32Array(vocal.length),
    right = new Float32Array(vocal.length);
  for (let i = 0; i < left.length; i++) left[i] = right[i] = vocal[i] + music[i];
  const a = await analyzeAudio({ sampleRate: SR, left, right, durationMs }, { separator: async () => ({ vocal, accompaniment: music }), classifier });
  const id = 'c'.repeat(64);
  const { analysis, pack, quality } = generateSong(a, id);
  assert.equal(quality.passed, true, JSON.stringify(quality.reasons));
  // Q1: four lines found where the vocal is.
  assert.equal(analysis.phrases.length, 4, JSON.stringify(analysis.phrases));
  assert.ok(Math.abs(analysis.phrases[0][0] - 3000) < 80 && Math.abs(analysis.phrases[2][0] - 19000) < 80);
  // Two segments of the same MP3, in order, no overlap.
  const [v1, v2] = pack.verses;
  assert.ok(v1[1] <= v2[0], JSON.stringify(pack.verses));
  assert.ok(v1[0] <= 3000 && v1[1] >= 12000 && v2[0] >= 12600 && v2[0] <= 19000 && v2[1] >= 28000, JSON.stringify(pack.verses));
  assert.deepEqual([pack.star.difficulty, pack.star.verse, pack.crown.difficulty, pack.crown.verse], ['star', 1, 'crown', 2]);
  for (const chart of [pack.star, pack.crown]) {
    assert.equal(validateChart(chart).passed, true, validateChart(chart).errors.join());
    assert.ok(chart.notes.every((n) => n.atMs >= chart.startMs && n.atMs + n.durationMs <= chart.endMs));
    // Q2: every note sits on a sung syllable (±40 ms), or on a main beat during a held vowel (Hold + Tap;
    // the beats are moved to the attack, like the syllables).
    for (const n of chart.notes)
      assert.ok(
        syllables.some((s) => Math.abs(s.at * 1000 - n.atMs) <= 40) || (chart.difficulty === 'crown' && chart.beats.some((b) => Math.abs(b - BEAT_LEAD_MS - n.atMs) <= 1)),
        chart.difficulty + ' note ' + n.atMs + ' not on a syllable',
      );
    assert.equal(chart.audioHash, id);
    assert.equal(chart.durationMs, durationMs);
    assert.equal(chart.generatorVersion, GENERATOR_VERSION);
  }
  // The long final vowel of a line becomes a hold.
  assert.ok(pack.star.notes.some((n) => (n.type === 'hold' || n.type === 'slide') && n.atMs > 5500 && n.atMs < 6300), JSON.stringify(pack.star.notes));
  assert.ok(new Set(pack.star.notes.map((n) => n.lane)).size >= 2);
  // Same input → same output.
  assert.deepEqual(generateSong(a, id).pack, pack);
});

test('generator sends a recording with no clear voice to Admin review instead of inventing notes', async () => {
  const n = SR * 12,
    music = Float32Array.from({ length: n }, (_, i) => 0.1 * Math.sin((2 * Math.PI * 220 * i) / SR)),
    silent = new Float32Array(n);
  const a = await analyzeAudio(
    { sampleRate: SR, left: music, right: music, durationMs: 12000 },
    {
      separator: async () => ({ vocal: silent, accompaniment: music }),
      classifier: async () => ({ voice: Array(20).fill(0.01), rap: [], music: [], hopMs: 480, centerMs: 487.5 }),
    },
  );
  const { pack, quality } = generateSong(a, 'd'.repeat(64));
  assert.equal(quality.passed, false);
  assert.equal(pack, null);
  assert.ok(quality.reasons.length > 0);
});

test('ID3 reader returns title, artist, album and the embedded cover', () => {
  const frame = (id, payload) => {
    const b = Buffer.alloc(10);
    b.write(id, 0, 'latin1');
    b.writeUInt32BE(payload.length, 4);
    return Buffer.concat([b, payload]);
  };
  const text = (s) => Buffer.concat([Buffer.from([3]), Buffer.from(s, 'utf8')]);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const apic = Buffer.concat([Buffer.from([0]), Buffer.from('image/jpeg\0', 'latin1'), Buffer.from([3, 0]), jpeg]);
  const body = Buffer.concat([frame('TIT2', text('Cây bàng')), frame('TPE1', text('JGKiD (Da LAB)')), frame('TALB', text('')), frame('APIC', apic)]);
  const head = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, (body.length >> 7) & 0x7f, body.length & 0x7f]);
  const tags = readId3(Buffer.concat([head, body]));
  assert.equal(tags.title, 'Cây bàng');
  assert.equal(tags.artist, 'JGKiD (Da LAB)');
  assert.deepEqual([...tags.cover.bytes], [...jpeg]);
});

test('Piano Tiles: a Bad ("Hơi lệch") keeps the combo and the Full Combo; a Miss or a Wrong still breaks it', async () => {
  const { TilesRun } = await import('../src/features/piano/run.js');
  const { readFileSync } = await import('node:fs');
  const notes = [tap(1, 0, 1000), tap(2, 1, 1400), tap(3, 2, 1800)];
  const run = new TilesRun({ hitWindowMs: 150, notes });
  run.press(0, 1000);
  run.press(1, 1540); // Bad
  assert.equal(run.counts.Bad, 1);
  assert.equal(run.combo, 2);
  run.press(2, 1800);
  const r = run.result();
  assert.deepEqual([r.maxCombo, r.fullCombo, r.allPerfect, r.score], [3, true, false, 210]);
  const missed = new TilesRun({ hitWindowMs: 150, notes });
  missed.press(0, 1000);
  missed.advance(1700);
  assert.equal(missed.combo, 0);
  assert.equal(missed.result().fullCombo, false);
  const wrong = new TilesRun({ hitWindowMs: 150, notes });
  wrong.press(0, 1000);
  wrong.stray(1200);
  assert.equal(wrong.combo, 0);
  // The shared engine keeps its rule (Đêm Diễn and the admin tools use it as they are).
  const base = new PianoRun({ hitWindowMs: 150, notes });
  base.press(0, 1000);
  base.press(1, 1540);
  assert.equal(base.combo, 0);
  const sql = readFileSync(new URL('../migrations/1.71.7-piano-bad-keeps-combo.sql', import.meta.url), 'utf8');
  assert.match(sql, /fc := miss = 0 and wrong = 0;/);
  assert.match(sql, /set full_combo = true\s+where not full_combo and miss = 0 and wrong = 0/);
});
