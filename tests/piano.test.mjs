import test from 'node:test';
import assert from 'node:assert/strict';
import { PianoRun, gradeFor, tailGrade } from '../src/features/piano/engine.js';
import { boardMetrics, tileBounds, insideTile, HIT_LINE } from '../src/features/piano/tiles.js';
import { sliceStage, leadInMs } from '../src/features/piano/sections.js';
import { validateChart, finalizeChart, shiftChart, chartRevision, GENERATOR_VERSION } from '../audio-worker/chart.mjs';
import { analyzeAudio } from '../audio-worker/analysis.mjs';
import { generateChart } from '../audio-worker/generator.mjs';
import { readId3 } from '../audio-worker/decode.mjs';

const tap = (id, lane, atMs) => ({ id, lane, atMs, type: 'tap', durationMs: 0 });
const hold = (id, lane, atMs, durationMs) => ({ id, lane, atMs, type: 'hold', durationMs });

test('timing grades: Perfect / Great / Good by distance from the beat', () => {
  assert.equal(gradeFor(0, 150), 'Perfect');
  assert.equal(gradeFor(-49, 150), 'Perfect');
  assert.equal(gradeFor(90, 150), 'Great');
  assert.equal(gradeFor(-140, 150), 'Good');
  assert.equal(gradeFor(160, 150), null);
  assert.deepEqual([0.95, 0.8, 0.6, 0.3].map(tailGrade), ['Perfect', 'Great', 'Good', 'Miss']);
});

test('taps score once, misses break the combo and the run continues to the end', () => {
  const run = new PianoRun({ hitWindowMs: 150, notes: [tap(1, 0, 1000), tap(2, 1, 1300), tap(3, 2, 1600), tap(4, 3, 1900)] });
  assert.equal(run.press(0, 1010), 'hit');
  assert.equal(run.press(0, 1020), false); // no double scoring
  run.advance(1500); // note 2 missed
  assert.equal(run.combo, 0);
  assert.ok(run.missed.has(2));
  run.press(2, 1600);
  run.press(3, 1900);
  const r = run.result();
  assert.deepEqual([r.Perfect, r.Miss, r.maxCombo, r.score, r.maxScore], [3, 1, 2, 300, 400]);
  assert.equal(r.accuracy, 75);
});

test('no Miss is counted while a tile is still falling (before its window)', () => {
  const run = new PianoRun({ hitWindowMs: 150, notes: [tap(1, 0, 15000)] });
  for (let t = 13000; t <= 15100; t += 16) run.advance(t);
  assert.equal(run.counts.Miss, 0);
  run.advance(15151);
  assert.equal(run.counts.Miss, 1);
});

test('holds are judged on press and on release', () => {
  const map = { hitWindowMs: 150, notes: [hold(1, 0, 1000, 1000)] };
  const full = new PianoRun(map);
  full.press(0, 1000);
  for (let t = 1000; t <= 2500; t += 16) full.advance(t); // held past the tail
  full.release(0, 2500);
  assert.equal(full.counts.Perfect, 1);
  const lateHead = new PianoRun(map);
  lateHead.press(0, 1120); // Good press
  lateHead.release(0, 2000);
  assert.equal(lateHead.counts.Good, 1);
  const early = new PianoRun(map);
  early.press(0, 1000);
  early.release(0, 1300); // let go after 30 %
  assert.equal(early.counts.Miss, 1);
  const mostly = new PianoRun(map);
  mostly.press(0, 1000);
  mostly.release(0, 1800); // 80 % held
  assert.equal(mostly.counts.Great, 1);
});

test('pause in the middle of a hold: held time stops, the hold can be re-grabbed', () => {
  const run = new PianoRun({ hitWindowMs: 150, notes: [hold(1, 0, 1000, 1000)] });
  run.press(0, 1000);
  run.suspend(1500); // pause at 50 %
  // after resume the clock replays from 500 ms earlier: nothing is judged twice
  run.advance(1200);
  assert.equal(run.done.size, 0);
  assert.equal(run.press(0, 1500), 'regrab');
  run.advance(2100);
  assert.equal(run.counts.Perfect, 1);
  const lost = new PianoRun({ hitWindowMs: 150, notes: [hold(1, 0, 1000, 1000)] });
  lost.press(0, 1000);
  lost.suspend(1300);
  lost.advance(2100); // never re-grabbed: 30 % held
  assert.equal(lost.counts.Miss, 1);
});

test('stray taps break the combo without adding a Miss', () => {
  const run = new PianoRun({ hitWindowMs: 150, notes: [tap(1, 0, 1000), tap(2, 1, 2000)] });
  run.press(0, 1000);
  run.stray(1500);
  assert.equal(run.combo, 0);
  run.press(1, 2000);
  assert.deepEqual([run.counts.Miss, run.maxCombo], [0, 1]);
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
  // a missed tile keeps falling past the line
  assert.ok(tileBounds(n, 15300, m).y > on.y);
  // the same rectangle is used for touch
  assert.ok(insideTile(on, 150, 800 * HIT_LINE));
  assert.ok(!insideTile(on, 50, 800 * HIT_LINE));
  // constant speed: equal times give equal distances (no jumps between frames)
  const a = tileBounds(n, 14100, m).y - tileBounds(n, 14000, m).y,
    b = tileBounds(n, 14900, m).y - tileBounds(n, 14800, m).y;
  assert.ok(Math.abs(a - b) < 1e-9);
});

test('lead-in: songs that start singing at once get a get-ready fall; long intros play at once', () => {
  assert.equal(leadInMs({ approachMs: 2000, notes: [tap(1, 0, 300)] }), 2200);
  assert.equal(leadInMs({ approachMs: 2000, notes: [tap(1, 0, 15000)] }), 0);
  const total = 2000 + 400; // fall + ready beat seen before the first note at 0.1 s
  assert.ok(leadInMs({ approachMs: 2000, notes: [tap(1, 0, 100)] }) + 100 >= total);
});

const chartFixture = () =>
  finalizeChart({
    schemaVersion: 3,
    generatorVersion: GENERATOR_VERSION,
    songId: 'a'.repeat(64),
    audioHash: 'a'.repeat(64),
    difficulty: 'vocal',
    durationMs: 20000,
    startMs: 0,
    endMs: 20000,
    approachMs: 2000,
    hitWindowMs: 150,
    bpm: 100,
    beats: [],
    vocals: [[5000, 16000]],
    phrases: [
      [5000, 9000],
      [12000, 16000],
    ],
    notes: [
      { lane: 0, atMs: 5000, durationMs: 0 },
      { lane: 1, atMs: 5600, durationMs: 0 },
      { lane: 2, atMs: 6200, durationMs: 900 },
      { lane: 1, atMs: 12000, durationMs: 0 },
    ],
    source: 'generator',
  });

test('chart validation: recording, duration, phrases, holds, lanes and density', () => {
  const c = chartFixture();
  assert.equal(validateChart(c, { audioHash: c.audioHash, durationMs: 20000 }).passed, true);
  assert.equal(validateChart(c, { audioHash: 'b'.repeat(64) }).passed, false);
  assert.equal(validateChart(c, { durationMs: 25000 }).passed, false);
  const outside = { ...c, notes: [...c.notes, { id: 9, lane: 3, atMs: 10500, type: 'tap', durationMs: 0 }].sort((a, b) => a.atMs - b.atMs) };
  assert.match(validateChart(outside).errors.join(), /ngoài câu hát/);
  const longHold = { ...c, notes: c.notes.map((n) => (n.id === 3 ? { ...n, durationMs: 4000 } : n)) };
  assert.ok(validateChart(longHold).errors.some((e) => /giữ/.test(e)));
  const sameLane = { ...c, notes: c.notes.map((n) => (n.id === 2 ? { ...n, lane: 0, atMs: 5150 } : n)) };
  assert.match(validateChart(sameLane).errors.join(), /cùng làn/);
  const dense = finalizeChart({ ...c, phrases: [[0, 20000]], notes: Array.from({ length: 12 }, (_, i) => ({ lane: i % 4, atMs: 1000 + i * 155, durationMs: 0 })) });
  assert.match(validateChart(dense).errors.join(), /Mật độ/);
  // revisions change with the notes; shifting moves everything together
  const moved = finalizeChart(shiftChart(c, -40));
  assert.notEqual(moved.revision, c.revision);
  assert.deepEqual(moved.notes.map((n) => n.atMs), c.notes.map((n) => n.atMs - 40));
  assert.equal(chartRevision(c), c.revision);
});

test('a part keeps master notes, converts them to its own clock and clips holds at its end', () => {
  const c = chartFixture();
  const whole = sliceStage(c, null);
  assert.equal(whole.notes.length, 4);
  assert.equal(whole.startMs, 0);
  const verse = sliceStage(c, { name: 'Verse 1', startMs: 5500, endMs: 6800 });
  assert.deepEqual(verse.notes.map((n) => [n.atMs, n.durationMs, n.type]), [
    [100, 0, 'tap'],
    [700, 540, 'hold'],
  ]);
  assert.equal(verse.startMs, 5500);
  assert.equal(verse.durationMs, 1300);
  assert.deepEqual(verse.phrases, [[0, 1300]]);
});

// --- Generator on a synthetic recording with known syllables -----------------
const SR = 44100;
function synth() {
  const seconds = 22,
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
  // Two sung lines: 6.0–9.6 s and 13.0–16.4 s; syllables every 0.5 s, one long vowel.
  const syllables = [];
  for (const [start, count] of [
    [6.0, 7],
    [13.0, 6],
  ])
    for (let s = 0; s < count; s++) syllables.push({ at: start + s * 0.5, len: s === count - 1 ? 1.1 : 0.36, f0: 220 + 30 * (s % 3) });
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

test('generator: notes only where somebody sings, aligned to the syllables, deterministic and valid', async () => {
  const { vocal, music, syllables, durationMs } = synth();
  const left = new Float32Array(vocal.length),
    right = new Float32Array(vocal.length);
  for (let i = 0; i < left.length; i++) left[i] = right[i] = vocal[i] + music[i];
  const separator = async () => ({ vocal, accompaniment: music });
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
  const a = await analyzeAudio({ sampleRate: SR, left, right, durationMs }, { separator, classifier });
  const id = 'c'.repeat(64);
  const { chart, quality } = generateChart(a, id);
  assert.equal(quality.passed, true, JSON.stringify(quality));
  // Q1: lines found where the vocal is; the 6 s intro and the 9.6–13 s break have no notes.
  assert.equal(chart.phrases.length, 2);
  assert.ok(Math.abs(chart.phrases[0][0] - 6000) < 80 && Math.abs(chart.phrases[1][0] - 13000) < 80, JSON.stringify(chart.phrases));
  assert.ok(chart.notes.every((n) => (n.atMs > 5900 && n.atMs < 10800) || (n.atMs > 12900 && n.atMs < 17600)));
  // Q2: every note sits on a sung syllable (±40 ms) and both line entries are playable.
  for (const n of chart.notes)
    assert.ok(syllables.some((s) => Math.abs(s.at * 1000 - n.atMs) <= 40), 'note ' + n.atMs + ' not on a syllable');
  assert.ok(chart.notes.some((n) => Math.abs(n.atMs - 6000) <= 40));
  assert.ok(chart.notes.some((n) => Math.abs(n.atMs - 13000) <= 40));
  // The long final vowels become holds; drums never do.
  assert.ok(chart.notes.some((n) => n.type === 'hold' && n.atMs > 8500 && n.atMs < 9200), JSON.stringify(chart.notes));
  assert.ok(chart.notes.length <= syllables.length);
  // Lanes are not a single column; same input → same output.
  assert.ok(new Set(chart.notes.map((n) => n.lane)).size >= 2);
  assert.deepEqual(generateChart(a, id).chart, chart);
  assert.equal(chart.audioHash, id);
  assert.equal(chart.durationMs, durationMs);
  assert.equal(chart.generatorVersion, GENERATOR_VERSION);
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
  const { chart, quality } = generateChart(a, 'd'.repeat(64));
  assert.equal(quality.passed, false);
  assert.equal(chart.review.needed, true);
  assert.equal(chart.notes.length, 0);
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

test('keys can be tapped while on screen: Good when early or late, Miss only after leaving the board', () => {
  const map = { hitWindowMs: 150, earlyMs: 2000, lateMs: 600, notes: [tap(1, 0, 5000), tap(2, 1, 5000), tap(3, 2, 5000), hold(4, 3, 5000, 1000)] };
  const run = new PianoRun(map);
  assert.equal(run.press(0, 2900), false); // not on screen yet
  assert.equal(run.press(0, 3500), 'hit'); // visible, far from the beat
  assert.equal(run.grades.get(1), 'Good');
  assert.equal(run.press(1, 5010), 'hit');
  assert.equal(run.grades.get(2), 'Perfect');
  run.advance(5550); // still on the board: no Miss yet
  assert.equal(run.counts.Miss, 0);
  assert.equal(run.press(2, 5550), 'hit');
  assert.equal(run.grades.get(3), 'Good');
  // A hold grabbed early only counts held time from its beat.
  assert.equal(run.press(3, 4200), 'hit');
  run.advance(6100);
  assert.equal(run.grades.get(4), 'Good'); // press grade Good, held to the end
  const late = new PianoRun(map);
  late.advance(5599);
  assert.equal(late.counts.Miss, 0);
  late.advance(5601);
  assert.equal(late.counts.Miss, 4);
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
  assert.equal(c.h, m.head); // a lone key keeps the full tall shape
  assert.ok(m.head >= 100 * 1.5 || m.head === 800 * 0.22);
  assert.ok(offscreenMs(m) > 150);
});

test('keys are played in falling order; keys falling together can be tapped in any order', () => {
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
  run.release(3, 7500);
  assert.deepEqual([run.counts.Perfect, run.counts.Miss], [5, 0]);
  // A lower key that was missed no longer blocks the ones above it.
  const r2 = new PianoRun(map);
  r2.advance(5601);
  assert.equal(r2.counts.Miss, 1);
  assert.equal(r2.press(1, 5610), 'hit');
});
