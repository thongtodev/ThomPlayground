import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { NoteHighwayRun } from '../src/features/note-highway/engine.js';
import { fanchantOf } from '../src/features/note-highway/fanchant.js';
import { POINTS, WRONG_PENALTY, RANKS, rankFor, HIT_WINDOW_MS, GAME_ID } from '../src/features/note-highway/config.js';
import { validateChart, maxScoreOf, finalizeChart, shiftNotes, repairChart, chartUnits } from '../src/features/note-highway/chart.js';
import { generateChart } from '../src/features/note-highway/generator.js';
import { analyzeChart } from '../src/features/note-highway/difficulty.js';
import { scaleAt, depthAt, highwayLayout, project, laneAt, depthAtY, depthOf, FAR_SCALE } from '../src/features/note-highway/perspective.js';

const tap = (id, lane, atMs) => ({ id, lane, atMs, type: 'tap', durationMs: 0 });
const hold = (id, lane, atMs, durationMs) => ({ id, lane, atMs, type: 'hold', durationMs });
const slide = (id, lane, toLane, atMs, durationMs) => ({ id, lane, toLane, atMs, type: 'slide', durationMs });
const H = 'a'.repeat(64);
const chartOf = (notes, extra = {}) =>
  finalizeChart({ schemaVersion: 1, game: 'note_highway', generatorVersion: 't', songId: H, audioHash: H, durationMs: 60000, approachMs: 2000, hitWindowMs: 150, notes, ...extra });

/** A 60 s song: two sung phrases, an instrumental break between them, a long note now and then. */
function syntheticAnalysis() {
  const beats = Array.from({ length: 120 }, (_, i) => i * 500);
  const phrases = [
    [4000, 22000],
    [30000, 54000],
  ];
  const onsets = [];
  phrases.forEach(([a, b], k) => {
    for (let t = a, i = 0; t < b; t += 250, i++) {
      const long = i % 9 === 4;
      onsets.push([t, 0.45 + ((i * 37) % 50) / 100, k, 55 + ((i * 7) % 12), long ? 900 : 0, long && i % 18 === 4 ? 3 : 0]);
      if (long) t += 750;
    }
  });
  return { audioHash: H, durationMs: 60000, bpm: 120, beats, vocals: phrases, phrases, onsets };
}

test('scoring rule is the Piano Tiles one (Bad = 10, user decision) and ranks are D/C/B/A/S at 50/70/85/90', () => {
  assert.deepEqual(POINTS, { Perfect: 100, Good: 70, Bad: 10, Miss: 0 });
  assert.equal(WRONG_PENALTY, 25);
  assert.equal(HIT_WINDOW_MS, 150);
  assert.equal(GAME_ID, 'note-highway');
  assert.deepEqual(
    RANKS.map((r) => [r.rank, r.min]),
    [
      ['S', 90],
      ['A', 85],
      ['B', 70],
      ['C', 50],
      ['D', 0],
    ],
  );
  assert.deepEqual([rankFor(100), rankFor(90), rankFor(89.99), rankFor(85), rankFor(84.9), rankFor(70), rankFor(69.9), rankFor(50), rankFor(49.9), rankFor(0)], ['S', 'S', 'A', 'A', 'B', 'B', 'C', 'C', 'D', 'D']);
  // The server mirrors the same rule and thresholds.
  const sql = readFileSync(new URL('../migrations/1.71.0-note-highway.sql', import.meta.url), 'utf8');
  const s90 = readFileSync(new URL('../migrations/1.71.3-note-highway-rank-s90.sql', import.meta.url), 'utf8');
  const d50 = readFileSync(new URL('../migrations/1.71.4-note-highway-rank-d.sql', import.meta.url), 'utf8');
  assert.match(sql, /p \* 100 \+ g \* 70 \+ b \* 10 - 25 \* wrong/);
  assert.match(s90, /acc >= 90 then 'S' when acc >= 85 then 'A' when acc >= 70 then 'B' else 'C'/);
  for (const f of [sql, d50]) assert.match(f, /acc >= 90 then 'S' when acc >= 85 then 'A' when acc >= 70 then 'B' when acc >= 50 then 'C' else 'D'/);
  assert.match(sql, /piano_chart_units\(c\)/);
});

test('judgement: Perfect ≤ 50 ms, Good ≤ 99 ms, Bad inside the 150 ms window; Bad keeps the combo, Miss and Wrong break it', () => {
  const run = new NoteHighwayRun({ hitWindowMs: 150, notes: [tap(1, 0, 1000), tap(2, 1, 1400), tap(3, 2, 1800), tap(4, 3, 2200), tap(5, 0, 2600)] });
  run.press(0, 1040); // Perfect
  run.press(1, 1490); // Good
  assert.equal(run.combo, 2);
  run.press(2, 1930); // Bad: still a hit, the combo goes on
  assert.deepEqual([run.grades.get(3), run.combo], ['Bad', 3]);
  run.press(3, 2200);
  assert.equal(run.combo, 4);
  run.stray(2400); // Wrong: −25, the song goes on
  assert.equal(run.combo, 0);
  run.advance(3000); // note 5 never pressed: Miss, not Game Over
  const r = run.result();
  assert.deepEqual([r.Perfect, r.Good, r.Bad, r.Miss, r.Wrong], [2, 1, 1, 1, 1]);
  assert.equal(r.score, 100 + 70 + 10 + 100 + 0 - 25);
  assert.equal(r.maxScore, 500);
  assert.equal(r.rank, rankFor(r.accuracy));
  assert.equal(r.rules, 1);
  assert.deepEqual([r.hearts, r.bonus, r.keyScore], [0, 0, r.score]); // too short for a fanchant
});

test('live rank: accuracy over the keys judged so far (a flawless start is not D); the final rank is the whole song', () => {
  const notes = Array.from({ length: 20 }, (_, i) => tap(i + 1, i % 4, 1000 + i * 400));
  const run = new NoteHighwayRun({ hitWindowMs: 150, notes });
  assert.deepEqual([run.judged, run.livePercent], [0, 0]);
  for (let i = 0; i < 4; i++) run.press(i % 4, 1000 + i * 400); // four Perfects
  assert.equal(run.judged, 4);
  assert.equal(run.livePercent, 100);
  assert.equal(rankFor(run.percent), 'D'); // the whole-song share is still low…
  assert.equal(rankFor(run.livePercent), 'S'); // …but the gauge shows how the player is doing
  run.stray(2700); // Wrong is not a unit, it only costs points
  assert.equal(run.judged, 4);
  assert.equal(run.livePercent, 375 / 4);
  run.advance(20000); // the rest missed
  assert.equal(run.judged, 20);
  assert.equal(run.livePercent, run.percent);
  assert.equal(run.result().rank, 'D');
});

test('Full Combo allows Bad (combo never broken); Piano Tiles keeps its own rule', async () => {
  const notes = [tap(1, 0, 1000), tap(2, 1, 1400), tap(3, 2, 1800)];
  const run = new NoteHighwayRun({ hitWindowMs: 150, notes });
  run.press(0, 1000);
  run.press(1, 1530); // Bad
  run.press(2, 1800);
  const r = run.result();
  assert.deepEqual([r.maxCombo, r.fullCombo, r.allPerfect, r.score], [3, true, false, 210]);
  const missed = new NoteHighwayRun({ hitWindowMs: 150, notes });
  missed.press(0, 1000);
  missed.advance(2100);
  assert.equal(missed.result().fullCombo, false);
  const { PianoRun } = await import('../src/features/piano/engine.js');
  const piano = new PianoRun({ hitWindowMs: 150, notes });
  piano.press(0, 1000);
  piano.press(1, 1530);
  assert.equal(piano.combo, 0);
  const sql = readFileSync(new URL('../migrations/1.71.0-note-highway.sql', import.meta.url), 'utf8');
  const s90 = readFileSync(new URL('../migrations/1.71.3-note-highway-rank-s90.sql', import.meta.url), 'utf8');
  const d50 = readFileSync(new URL('../migrations/1.71.4-note-highway-rank-d.sql', import.meta.url), 'utf8');
  assert.match(sql, /fc := miss = 0 and wrong = 0;/);
});

test('hold combo: +1 every 150 ms while held, on top of the checkpoints; letting go stops it; score unchanged', () => {
  const notes = [hold(1, 0, 1000, 1500), tap(2, 1, 3000)];
  const run = new NoteHighwayRun({ hitWindowMs: 150, notes });
  run.press(0, 1000);
  run.advance(1310); // ticks at 1150 and 1300
  assert.equal(run.combo, 3);
  run.advance(2500); // ticks up to 2500 (10 in all) + checkpoints at 1500, 2000, 2500
  assert.equal(run.combo, 1 + 10 + 3);
  run.release(0, 2500);
  run.press(1, 3000);
  const r = run.result();
  assert.equal(r.maxCombo, 15);
  assert.equal(r.score, 500); // start + 3 checkpoints + tap: ticks are not scored
  const early = new NoteHighwayRun({ hitWindowMs: 150, notes });
  early.press(0, 1000);
  early.advance(1310);
  early.release(0, 1310); // let go: no more ticks, the next checkpoint is a Miss
  early.advance(2600);
  assert.equal(early.maxCombo, 3);
});

test('fever: 25 Perfect fill the bar, the next 8 s count twice; Miss and Wrong drain it; a bonus, not accuracy', () => {
  // A tap every 200 ms for 20 s, in lane order.
  const notes = Array.from({ length: 100 }, (_, i) => tap(i + 1, i % 4, 1000 + i * 200));
  const run = new NoteHighwayRun({ hitWindowMs: 150, notes });
  run.hearts.clear(); // fever alone
  for (const n of notes.slice(0, 24)) run.press(n.lane, n.atMs);
  assert.equal(run.feverAt(), false);
  assert.equal(run.energy, 0.96);
  const n25 = notes[24];
  run.press(n25.lane, n25.atMs); // the 25th: full, Fever starts (this key is not doubled)
  assert.equal(run.feverAt(), true);
  assert.equal(run.fevers, 1);
  assert.equal(run.feverBonus, 0);
  for (const n of notes.slice(25, 35)) run.press(n.lane, n.atMs);
  assert.equal(run.feverBonus, 1000); // 10 Perfect counted twice
  run.stray(notes[35].atMs - 100); // a Wrong cuts the Fever by 10% (0.8 s)
  assert.equal(run.feverEnd, n25.atMs + 8000 - 800);
  run.advance(n25.atMs + 7300); // keys 36.. missed meanwhile, each cutting 0.8 s: Fever is over
  assert.equal(run.feverAt(), false);
  const r = run.result();
  assert.equal(r.fever, run.feverBonus);
  assert.equal(r.score, r.keyScore + r.fever);
  assert.equal(r.accuracy, (100 * r.keyScore) / r.maxScore);
  // Before Fever, a Miss takes 10 off the bar.
  const slow = new NoteHighwayRun({ hitWindowMs: 150, notes });
  slow.hearts.clear();
  for (const n of notes.slice(0, 5)) slow.press(n.lane, n.atMs);
  slow.advance(notes[5].atMs + 200); // key 6 missed
  assert.equal(slow.energy, 0.1);
});

test('manual fever: a full bar waits for the player; a miss meanwhile drains it', () => {
  const notes = Array.from({ length: 60 }, (_, i) => tap(i + 1, i % 4, 1000 + i * 200));
  const run = new NoteHighwayRun({ hitWindowMs: 150, notes }, { manualFever: true });
  run.hearts.clear();
  for (const n of notes.slice(0, 25)) run.press(n.lane, n.atMs);
  assert.equal(run.feverAt(), false); // full, but not started
  assert.equal(run.ready, true);
  assert.equal(run.energy, 1);
  for (const n of notes.slice(25, 28)) run.press(n.lane, n.atMs); // still full, still waiting
  assert.equal(run.ready, true);
  assert.equal(run.ignite(notes[28].atMs - 50), true);
  assert.equal(run.feverAt(), true);
  assert.equal(run.fevers, 1);
  assert.equal(run.ignite(), false); // not twice
  run.press(notes[28].lane, notes[28].atMs);
  assert.equal(run.feverBonus, 100);
  // A miss while waiting: the bar drops below full and the call is off.
  const wait = new NoteHighwayRun({ hitWindowMs: 150, notes }, { manualFever: true });
  wait.hearts.clear();
  for (const n of notes.slice(0, 25)) wait.press(n.lane, n.atMs);
  wait.advance(notes[25].atMs + 200);
  assert.equal(wait.ready, false);
  assert.equal(wait.ignite(), false);
});

test('fan cứu combo: a whole fanchant earns a shield; the next Miss or Wrong keeps the combo but still counts', () => {
  const notes = [];
  let id = 1;
  for (let t = 1000; t < 60000; t += t > 25000 && t < 35000 ? 400 : 900) notes.push(tap(id++, id % 4, t));
  const hearts = [...fanchantOf(notes).keys()].map((k) => notes.find((n) => n.id === k)).sort((a, b) => a.atMs - b.atMs);
  const run = new NoteHighwayRun({ hitWindowMs: 150, notes });
  const lastHeart = hearts[2];
  for (const n of notes) {
    if (n.atMs > lastHeart.atMs) break;
    run.press(n.lane, n.atMs);
  }
  assert.equal(run.shields, 1);
  const combo = run.combo;
  run.stray(lastHeart.atMs + 100); // a Wrong: the shield keeps the combo
  assert.deepEqual([run.shields, run.saves, run.combo], [0, 1, combo]);
  assert.equal(run.counts.Wrong, 1);
  const next = notes.find((n) => n.atMs > lastHeart.atMs);
  run.advance(next.atMs + 300); // a Miss with no shield left: the combo breaks
  assert.equal(run.combo, 0);
  const r = run.result();
  assert.equal(r.saves, 1);
  assert.equal(r.fullCombo, false);
});

test('fan cứu combo: one shield covers one whole mistake (a missed Double, an unplayed hold, a dropped hold)', () => {
  const lead = [tap(1, 0, 1000), tap(2, 1, 1500), tap(3, 2, 2000), tap(4, 3, 2500)];
  const cases = {
    double: [tap(10, 0, 4000), tap(11, 3, 4000)],
    unplayedHold: [hold(10, 1, 4000, 1500)],
    droppedHold: [hold(10, 1, 4000, 1500)],
  };
  for (const [name, mistake] of Object.entries(cases)) {
    const notes = [...lead, ...mistake, tap(20, 2, 7000)];
    const run = new NoteHighwayRun({ hitWindowMs: 150, notes });
    run.hearts.clear();
    for (const n of lead) {
      run.press(n.lane, n.atMs);
      run.release(n.lane, n.atMs + 40);
    }
    run.shields = 1;
    if (name === 'droppedHold') {
      run.press(1, 4000, 'f');
      run.release(1, 4400, 'f');
    }
    run.advance(6000);
    assert.deepEqual([run.shields, run.saves], [0, 1], name);
    assert.ok(run.combo >= 4, name + ': combo kept, got ' + run.combo);
    run.press(2, 7000);
    assert.ok(run.combo >= 5, name + ': the combo carries on');
    assert.equal(run.result().fullCombo, false, name);
  }
});

test('fanchant: three single taps in a row in the busiest part become hearts; each hit adds 100 to the score, not the accuracy', () => {
  const notes = [];
  let id = 1;
  for (let t = 1000; t < 60000; t += t > 25000 && t < 35000 ? 400 : 900) notes.push(tap(id++, id % 4, t));
  const hearts = fanchantOf(notes);
  assert.equal(hearts.size, 9); // 3 chants (at least 20 s apart) × 3
  assert.deepEqual(fanchantOf(notes), hearts); // the same chart always gets the same hearts
  const keys = [...hearts.keys()].map((k) => notes.find((n) => n.id === k)).sort((a, b) => a.atMs - b.atMs);
  assert.ok(keys.some((n) => n.atMs > 25000 && n.atMs < 35000)); // the busy part has one
  assert.ok(keys[0].atMs >= 60000 * 0.1); // not in the intro
  assert.deepEqual(keys.map((n) => hearts.get(n.id).chant), [0, 0, 0, 1, 1, 1, 2, 2, 2]);
  const first = keys;
  const run = new NoteHighwayRun({ hitWindowMs: 150, notes });
  for (const n of notes) if (n.id !== first[2].id) run.press(n.lane, n.atMs);
  run.advance(61000);
  const r = run.result();
  assert.deepEqual([r.hearts, r.bonus - r.fever, r.chants], [8, 800, 2]);
  assert.equal(r.score, r.keyScore + 800 + r.fever);
  assert.equal(r.accuracy, (100 * r.keyScore) / r.maxScore);
  assert.equal(run.chant.done, true); // the last chant was completed
});

test('double / triple: one unit per key, the beat takes the weakest press, a missing key makes it Miss', () => {
  const notes = [tap(1, 0, 1000), tap(2, 2, 1000), tap(3, 0, 2000), tap(4, 1, 2000), tap(5, 3, 2000)];
  assert.equal(chartUnits(notes), 5);
  const run = new NoteHighwayRun({ hitWindowMs: 150, notes });
  run.press(0, 1000);
  run.press(2, 1080); // Good: the Double counts as Good, Good
  run.press(0, 2000);
  run.press(1, 2000);
  run.advance(2400); // third key of the Triple never pressed
  assert.deepEqual([run.grades.get(1), run.grades.get(2)], ['Good', 'Good']);
  assert.deepEqual([run.grades.get(3), run.grades.get(4), run.grades.get(5)], ['Miss', 'Miss', 'Miss']);
});

test('hold: start plus a checkpoint every 500 ms; letting go early loses the rest, within 99 ms of the end is fine', () => {
  const map = { hitWindowMs: 150, notes: [hold(1, 0, 1000, 1000)] };
  const full = new NoteHighwayRun(map);
  full.press(0, 1000);
  for (let t = 1000; t <= 2100; t += 16) full.advance(t);
  full.release(0, 2100);
  assert.deepEqual([full.counts.Perfect, full.score, full.maxScore, full.rank], [3, 300, 300, 'S']);
  const early = new NoteHighwayRun(map);
  early.press(0, 1000);
  early.release(0, 1300);
  early.advance(2200);
  assert.deepEqual([early.counts.Perfect, early.counts.Miss], [1, 2]);
  const nearEnd = new NoteHighwayRun(map);
  nearEnd.press(0, 1000);
  nearEnd.release(0, 1920);
  nearEnd.advance(2200);
  assert.equal(nearEnd.counts.Perfect, 3);
});

test('slide: the finger follows the path with a 0.8 lane tolerance', () => {
  const map = { hitWindowMs: 150, notes: [slide(1, 0, 2, 1000, 1000)] };
  const good = new NoteHighwayRun(map);
  good.press(0, 1000, 'p', 0);
  good.move('p', 1.6); // 0.6 lane off at the halfway checkpoint (lane 1): inside 0.8
  good.advance(1500);
  good.move('p', 2);
  good.advance(2000);
  good.release(0, 2050, 'p');
  assert.deepEqual([good.counts.Perfect, good.counts.Miss], [3, 0]);
  const stuck = new NoteHighwayRun(map);
  stuck.press(0, 1000, 'p', 0);
  stuck.advance(2100);
  assert.deepEqual([stuck.counts.Perfect, stuck.counts.Miss], [1, 2]);
});

test('chart validation: structure, chord size, windows, duration and the dynamic max score', () => {
  const ok = chartOf([tap(1, 0, 1000), tap(2, 1, 1000), hold(3, 2, 2000, 1000), hold(4, 0, 4000, 1000), tap(5, 3, 6000)]);
  // No Slide (arrow) keys in Đêm Diễn.
  const arrow = validateChart(chartOf([slide(1, 0, 3, 4000, 1000)]));
  assert.equal(arrow.passed, false);
  assert.match(arrow.errors.join('; '), /không dùng phím trượt/);
  const v = validateChart(ok, { audioHash: H, durationMs: 60000 });
  assert.equal(v.passed, true, v.errors.join('; '));
  assert.equal(v.stats.units, 2 + 3 + 3 + 1);
  assert.equal(v.stats.maxScore, 900);
  assert.equal(maxScoreOf(ok.notes), 900);
  assert.equal(analyzeChart(ok).maxScore, 900);
  const quad = chartOf([tap(1, 0, 1000), tap(2, 1, 1000), tap(3, 2, 1000), tap(4, 3, 1000)]);
  assert.equal(validateChart(quad).passed, false);
  // No Triples: three keys at once is refused.
  const triple = validateChart(chartOf([tap(1, 0, 1000), tap(2, 1, 1000), tap(3, 2, 1000)]));
  assert.equal(triple.passed, false);
  assert.match(triple.errors.join('; '), /quá 2 phím/);
  assert.equal(validateChart(chartOf([tap(1, 0, 1000)], { hitWindowMs: 200 })).passed, false);
  assert.equal(validateChart(chartOf([tap(1, 0, 61000)])).passed, false);
  assert.equal(validateChart(ok, { audioHash: 'b'.repeat(64) }).passed, false);
  assert.equal(validateChart(ok, { durationMs: 90000 }).passed, false);
  // Repair drops only the offending notes.
  const fixed = repairChart(chartOf([tap(1, 0, 1000), tap(2, 0, 1050), tap(3, 2, 3000)]));
  assert.equal(validateChart(fixed).passed, true);
  assert.equal(fixed.notes.length, 2);
  // Shifting keeps notes inside the song.
  assert.equal(shiftNotes(ok, -5000).notes[0].atMs, 0);
});

test('generator: one whole-song chart (no verses, no difficulty tiers) that passes validation and is deterministic', () => {
  const a = syntheticAnalysis();
  const { chart, quality } = generateChart(a);
  assert.equal(quality.passed, true, quality.reasons.concat(quality.errors).join('; '));
  assert.equal(chart.game, 'note_highway');
  assert.equal(chart.hitWindowMs, 150);
  assert.equal(chart.durationMs, 60000);
  for (const k of ['verse', 'verses', 'difficulty', 'startMs', 'endMs', 'stars', 'crowns']) assert.equal(k in chart, false, k);
  // Covers both sung phrases and the instrumental break between them.
  assert.ok(chart.notes[0].atMs < 6000);
  assert.ok(chart.notes.at(-1).atMs > 50000);
  assert.ok(chart.notes.some((n) => n.atMs > 22500 && n.atMs < 29500), 'break notes');
  assert.ok(chart.notes.some((n) => n.type === 'hold'));
  assert.ok(chart.approachMs >= 1400 && chart.approachMs <= 3200);
  assert.equal(generateChart(a).chart.revision, chart.revision);
  assert.equal(chart.difficultyReport.maxScore, chartUnits(chart.notes) * 100);
});

// The five reference songs of the spec (needs the bundled library in public/piano, not in git).
const LIB = new URL('../public/piano/', import.meta.url);
const catalog = existsSync(new URL('catalog.json', LIB)) ? JSON.parse(readFileSync(new URL('catalog.json', LIB), 'utf8')) : null;
const SONGS = [
  ['chậm', 'Trò Chơi Thua Cuộc'],
  ['nhanh', 'Trên Cao Nhìn Xuống'],
  ['rap', 'SKYLINE (M∞N Version)'],
  ['nhiều đoạn nghỉ', 'Xin đừng ôm anh'],
  ['nhiều hold và hợp âm', 'THĂNG HOA'],
];
for (const [kind, title] of SONGS) {
  const song = catalog?.find((s) => s.title === title);
  test('generator on a real song (' + kind + '): ' + title, { skip: !song && 'public/piano library not present' }, () => {
    const analysis = JSON.parse(readFileSync(new URL(song.id + '/analysis.json', LIB), 'utf8'));
    const { chart, quality } = generateChart(analysis);
    assert.equal(quality.passed, true, quality.reasons.concat(quality.errors).join('; '));
    assert.ok(quality.coverage >= 0.6, 'coverage ' + quality.coverage);
    assert.ok(chart.notes.length >= 100);
    assert.ok(Math.abs(chart.durationMs - song.durationMs) <= 300);
    assert.ok(chart.notes.at(-1).atMs + chart.notes.at(-1).durationMs <= chart.durationMs);
    const s = quality.stats;
    assert.ok(s.maxIn1s <= 7 && s.maxIn2s <= 12, 'density');
    assert.equal(s.triples, 0, 'no Triple chords');
    assert.equal(s.slides, 0, 'no Slide (arrow) keys');
    if (kind === 'nhanh') assert.ok(s.rapids > 0);
    if (kind === 'nhiều hold và hợp âm') assert.ok(s.holds > 20 && s.chords > 0);
  });
}

test('2.5D perspective: notes grow towards the judgement line and touch maps back to the lane', () => {
  assert.equal(scaleAt(0), 1);
  assert.ok(Math.abs(scaleAt(1) - FAR_SCALE) < 1e-9);
  assert.ok(Math.abs(depthAt(scaleAt(0.37)) - 0.37) < 1e-9);
  assert.equal(depthOf(3000, 1000, 2000), 1);
  for (const [w, h] of [
    [390, 844],
    [1280, 720],
  ]) {
    const L = highwayLayout(w, h);
    assert.ok(Math.abs(project(L, 0, 1).y - L.farY) < 1e-6);
    assert.equal(project(L, 0, 0).y, L.judgeY);
    for (const z of [0, 0.3, 0.8])
      for (let lane = 0; lane < 4; lane++) {
        const p = project(L, lane, z);
        assert.ok(Math.abs(laneAt(L, p.x, p.y) - lane) < 1e-6);
        assert.ok(Math.abs(depthAtY(L, p.y) - z) < 1e-6);
      }
    // The bottom of the screen lies before the projection's singular depth −1/K: lane edges
    // drawn down to it never flip (regression: a fixed near depth of −0.32 crossed them).
    const singular = -1 / (1 / FAR_SCALE - 1), bottom = depthAtY(L, h * 1.04);
    assert.ok(bottom > singular && bottom < 0);
    assert.ok(project(L, -0.5, bottom).y > L.judgeY && project(L, -0.5, bottom).x < project(L, -0.5, 0).x);
    // Equal time steps cover more screen near the line than far away (perspective speed-up).
    assert.ok(project(L, 0, 0).y - project(L, 0, 0.1).y > project(L, 0, 0.9).y - project(L, 0, 1).y);
  }
});

test('Note Highway is its own game: registry, events, rankings and Piano Tiles are untouched', async () => {
  const { GAMES } = await import('../src/games/catalog.js');
  const ids = GAMES.map((g) => g.id);
  assert.ok(ids.includes('piano') && ids.includes('note-highway'));
  assert.equal(GAMES.at(-1).entry, 'NoteHighwayGame');
  const contracts = readFileSync(new URL('../src/core/events/eventContracts.js', import.meta.url), 'utf8');
  assert.match(contracts, /note_highway_finish:\{gameId:"note-highway"/);
  const game = readFileSync(new URL('../src/games/NoteHighwayGame.jsx', import.meta.url), 'utf8');
  // No Piano Tiles verses, stars, crowns or lives (Đêm Diễn's hearts are fanchant keys, a bonus, never lives).
  assert.doesNotMatch(game, /verse|stars|crowns|lives|game over/i);
  assert.doesNotMatch(game, /heartss*(<=|<|===|-=|--)/);
  assert.match(game, /from '\.\.\/features\/note-highway\/repository\.js'/);
  // Song list and MP3 bytes come from the Piano Tiles library (no second store).
  const repo = readFileSync(new URL('../src/features/note-highway/repository.js', import.meta.url), 'utf8');
  assert.match(repo, /from '\.\.\/piano\/repository\.js'/);
  assert.doesNotMatch(repo, /caches\.open|indexedDB/);
});

test('seasonal stages: concert from the start; outdoor 3 songs at A+, Christmas 1 full combo, Tết 5 songs at S', async () => {
  const { stageProgress, stageFor, newlyUnlocked } = await import('../src/features/note-highway/stages.js');
  const r = (id, rank, fullCombo = false) => ({ id, rank, fullCombo });
  const open = (h) => stageProgress(h).filter((s) => s.unlocked).map((s) => s.id);
  assert.deepEqual(open([]), ['concert']);
  const two = [r('a', 'A'), r('a', 'S'), r('b', 'S')]; // the same song twice counts once
  assert.deepEqual(open(two), ['concert']);
  const three = [...two, r('c', 'A', true)];
  assert.deepEqual(open(three), ['concert', 'outdoor', 'christmas']);
  assert.deepEqual(newlyUnlocked(two, three).map((s) => s.id), ['outdoor', 'christmas']);
  assert.equal(stageFor(two, 'tet'), 'concert'); // locked: back to the concert night
  // A goal never asks for more songs than the library has: with 3 songs, Tết needs S on 3.
  const tet3 = stageProgress(three.map((x) => ({ ...x, rank: 'S' })), false, 3).find((s) => s.id === 'tet');
  assert.deepEqual([tet3.unlocked, tet3.count, tet3.goal], [true, 3, 'Đạt hạng S ở 3 bài']);
  const five = ['a', 'b', 'c', 'd', 'e'].map((id) => r(id, 'S'));
  assert.equal(stageFor(five, 'tet'), 'tet');
  assert.deepEqual(stageProgress(two).find((s) => s.id === 'outdoor'), { ...stageProgress(two)[1], have: 2, count: 3, unlocked: false });
});

test('side photos follow the parts of the song: a new part after a pause in the keys, long parts split', async () => {
  const { sectionsOf, sidePhotos } = await import('../src/features/note-highway/thom.js');
  const at = (from, to, step) => Array.from({ length: Math.ceil((to - from) / step) }, (_, i) => ({ atMs: from + i * step }));
  const notes = [...at(1000, 30000, 500), ...at(33000, 90000, 400), ...at(95000, 180000, 500)];
  const parts = sectionsOf(notes, 185000);
  assert.equal(parts[0], 0);
  assert.ok(parts.includes(32700) && parts.includes(94700)); // just before the keys come back
  assert.ok(parts.every((p, i) => !i || p - parts[i - 1] <= 40000)); // never more than 40 s on one pair
  assert.notDeepEqual(sidePhotos('x', 0), sidePhotos('x', 1));
  assert.deepEqual(sidePhotos('x', 3), sidePhotos('x', 3));
});
