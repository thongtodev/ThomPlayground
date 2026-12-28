// Song shape and rhythm grid of the chart generators (audio-worker/music.mjs), and how Piano Tiles
// verses and Đêm Diễn charts use them: keys on the grid, quiet parts thinner, choruses denser,
// drum keys in the instrumental parts of Đêm Diễn only, the same amount of keys overall.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BEAT_LEAD_MS, MUSIC_VERSION, hitNear, lineFeel, pickShaped, scaledBudgets, snapToGrid, songShape } from '../audio-worker/music.mjs';
import { generatePack } from '../audio-worker/verse.mjs';
import { generateChart } from '../src/features/note-highway/generator.js';
import { analysisFixture } from './pianoFixtures.mjs';

const H = 'b'.repeat(64);
const BEAT = 500; // 120 BPM

/**
 * A song with a quiet verse (10–50 s) and a loud chorus (58–98 s), the same singing in both
 * (four syllables a second), a 10 s intro with drums and a quiet outro. With music data unless
 * `music` is false.
 */
function songFixture({ music = true, step = 250, count = 12, halfHits = true } = {}) {
  const beats = [],
    phrases = [],
    onsets = [];
  for (let t = 0; t <= 120000; t += BEAT) beats.push(t);
  const line = (start) => {
    const p = phrases.length;
    for (let i = 0; i < count; i++) onsets.push([start + i * step + 7, 3 + ((i * 7) % 5), p, 50 + (i % 4), i === count - 1 ? 600 : 0, 0]);
    phrases.push([start - 20, start + (count - 1) * step + 700]);
  };
  for (let s = 10000; s < 50000; s += 4000) line(s);
  for (let s = 58000; s < 98000; s += 4000) line(s);
  const a = { version: 2, audioHash: H, durationMs: 120000, bpm: 120, beats, vocals: [[9980, 50000], [57980, 98000]], phrases, onsets };
  if (!music) return a;
  const level = (t) => (t < 10000 ? 55 : t < 54000 ? 22 : t < 99000 ? 92 : 8);
  const hits = [];
  for (const t of beats) {
    const l = level(t);
    if (l > 10) hits.push([t - BEAT_LEAD_MS, Math.min(99, l + 5)]);
    if (l > 80 && halfHits) hits.push([t + BEAT / 2 - BEAT_LEAD_MS, 75]);
  }
  a.music = { v: MUSIC_VERSION, energy: beats.slice(0, -1).map(level), punch: beats.slice(0, -1).map((t) => Math.max(0, level(t) - 10)), hits };
  return a;
}

const onGrid = (t, beats) => Math.min(snapToGrid(t, beats).dist, snapToGrid(t, beats, true).dist) <= 1;
const perSecond = (notes, from, to) => notes.filter((n) => n.atMs >= from && n.atMs < to).length / ((to - from) / 1000);

test('keys go to the nearest sixteenth (or third of a beat in a triplet line), the beats moved to the attack', () => {
  const beats = [0, 500, 1000, 1500];
  assert.equal(BEAT_LEAD_MS, 10);
  assert.deepEqual(snapToGrid(130, beats), { t: 115, weight: 1, main: false, half: false, dist: 15 });
  assert.equal(snapToGrid(250, beats).half, true);
  assert.equal(snapToGrid(250, beats).t, 240);
  assert.equal(snapToGrid(480, beats).main, true);
  assert.equal(snapToGrid(480, beats).t, 490);
  assert.equal(snapToGrid(330, beats, true).t, 323);
  // Outside the beat grid nothing moves.
  assert.equal(snapToGrid(5000, beats).t, 5000);
  assert.equal(snapToGrid(300, []).t, 300);
});

test('a line sung in triplets is told apart from straight singing', () => {
  const beats = Array.from({ length: 20 }, (_, i) => i * 600);
  const thirds = Array.from({ length: 9 }, (_, i) => 1200 + i * 200 - BEAT_LEAD_MS + 4);
  const eighths = Array.from({ length: 9 }, (_, i) => 1200 + i * 300 - BEAT_LEAD_MS + 4);
  assert.equal(lineFeel(thirds, beats), 'triplet');
  assert.equal(lineFeel(eighths, beats), 'straight');
  assert.equal(lineFeel(thirds.slice(0, 3), beats), 'straight'); // too short to tell
});

test('song shape: the quiet verse is low, the chorus high, the last chorus the peak, the bars before it build up', () => {
  const shape = songShape(songFixture());
  assert.ok(shape.music);
  assert.equal(shape.at(30000).level, 'low');
  assert.ok(['high', 'peak'].includes(shape.at(70000).level));
  assert.equal(shape.at(90000).level, 'peak');
  assert.ok(shape.at(30000).scale < 1 && shape.at(90000).scale > 1);
  assert.ok(shape.bars.some((b) => b.build > 0 && b.end <= 60000), 'build-up before the chorus');
  // The scales average 1 over the sung bars (same difficulty overall).
  let w = 0,
    m = 0;
  for (const b of shape.bars) {
    w += b.sung;
    m += b.sung * b.scale;
  }
  assert.ok(Math.abs(m / w - 1) < 0.08, 'average scale ' + (m / w).toFixed(3));
});

test('song shape without music data comes from the singing alone, and never breaks', () => {
  const shape = songShape(analysisFixture());
  assert.equal(shape.music, null);
  assert.ok(shape.bars.length > 10);
  assert.ok(['low', 'mid', 'high', 'peak'].includes(shape.at(30000).level));
  assert.deepEqual(songShape({ beats: [0, 500] }).at(100), { level: 'mid', scale: 1, intensity: 0.5, build: 0 });
  assert.deepEqual(songShape(null).bars, []);
});

test('budgets follow the shape and keep the total; a line that cannot grow leaves its share to the others', () => {
  const plans = [
    { base: 10, scale: 0.8, cap: 20 },
    { base: 10, scale: 1.2, cap: 11 },
    { base: 10, scale: 1.2, cap: 20 },
  ];
  const budgets = scaledBudgets(plans);
  assert.ok(Math.abs(budgets.reduce((s, b) => s + b, 0) - 30) <= 1);
  assert.equal(budgets[1], 11);
  assert.ok(budgets[0] < 10 && budgets[2] > budgets[0]);
  // pickShaped gives back keys the spacing rules took away.
  const picked = pickShaped(plans, (p, budget) => Array.from({ length: Math.min(budget, p.cap) }, (_, i) => i));
  assert.ok(picked.reduce((s, l) => s + l.length, 0) >= 30);
  assert.equal(hitNear([[100, 99], [400, 50]], 120), 1);
  assert.equal(hitNear([[100, 99], [400, 50]], 250), 0);
});

test('Đêm Diễn: every key on the grid, the chorus denser than the verse, drum keys in the intro', () => {
  const a = songFixture(),
    { chart, quality } = generateChart(a);
  assert.equal(quality.passed, true, quality.errors.join('; '));
  assert.ok(chart.notes.every((n) => onGrid(n.atMs, a.beats)), 'all keys on the grid');
  const verse = perSecond(chart.notes, 10000, 50000),
    chorus = perSecond(chart.notes, 58000, 98000);
  assert.ok(chorus > verse * 1.25, 'chorus ' + chorus.toFixed(2) + '/s vs verse ' + verse.toFixed(2) + '/s');
  const intro = chart.notes.filter((n) => n.atMs < 9500);
  assert.ok(intro.length >= 6, 'intro drum keys: ' + intro.length);
  assert.ok(intro.every((n) => a.music.hits.some(([t]) => Math.abs(t - n.atMs) <= 2)), 'intro keys on drum hits');
  // Same summary, same chart.
  assert.equal(generateChart(a).chart.revision, chart.revision);
});

test('Đêm Diễn: with the same slow singing in the verse and the chorus, the doubles go to the chorus', () => {
  // (no drums on the half beats: no chorus drum keys between the syllables, which leave no room for doubles)
  const { chart } = generateChart(songFixture({ step: 500, count: 6, halfHits: false }));
  const times = new Map();
  for (const n of chart.notes) times.set(n.atMs, (times.get(n.atMs) || 0) + 1);
  const doubles = [...times].filter(([, c]) => c > 1).map(([t]) => t);
  const inVerse = doubles.filter((t) => t >= 10000 && t < 50000).length,
    inChorus = doubles.filter((t) => t >= 58000 && t < 98000).length;
  assert.ok(inChorus > inVerse, 'doubles: chorus ' + inChorus + ', verse ' + inVerse);
});

test('Đêm Diễn without music data keeps the old rule: nothing before the first line', () => {
  const a = songFixture({ music: false }),
    { chart, quality } = generateChart(a);
  assert.equal(quality.passed, true, quality.errors.join('; '));
  assert.ok(chart.notes[0].atMs >= a.phrases[0][0] - 120);
  assert.ok(chart.notes.every((n) => onGrid(n.atMs, a.beats)));
});

test('Piano Tiles: keys only on the singing, on the grid, denser where the song is strong', () => {
  const a = songFixture(),
    { pack, quality } = generatePack(a, [[9000, 50500], [57000, 98500]]);
  assert.equal(quality.passed, true, quality.reasons.join('; '));
  for (const level of ['star', 'crown']) {
    const notes = pack[level].notes;
    assert.ok(notes.every((n) => onGrid(n.atMs, a.beats)), level + ' keys on the grid');
    assert.ok(notes.every((n) => a.phrases.some(([s, e]) => n.atMs >= s - 120 && n.atMs <= e + 120)), level + ' keys on the singing');
  }
  // A verse across the end of the quiet part and the start of the chorus: the same singing gets
  // more keys in the chorus, and the verse keeps about as many keys as without the shape.
  const across = [[34000, 74500], [78000, 98500]],
    shaped = generatePack(a, across).pack.star.notes,
    even = generatePack(songFixture({ music: false }), across).pack.star.notes;
  const quiet = perSecond(shaped, 34000, 50000),
    loud = perSecond(shaped, 58000, 74000);
  assert.ok(loud > quiet * 1.2, 'chorus ' + loud.toFixed(2) + '/s vs quiet ' + quiet.toFixed(2) + '/s');
  assert.ok(Math.abs(shaped.length - even.length) <= Math.max(2, even.length * 0.1), shaped.length + ' keys vs ' + even.length);
});
