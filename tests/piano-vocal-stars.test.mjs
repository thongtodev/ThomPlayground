import test from "node:test";
import assert from "node:assert/strict";
import { PianoRun } from "../src/features/piano/engine.js";
import { earnedStars } from "../src/features/piano/stars.js";

test("vocal star thresholds use the full precision score percentage", () => {
  assert.deepEqual(
    [0, 59.99, 60, 79.99, 80, 94.99, 95, 100].map(earnedStars),
    [0, 0, 1, 1, 2, 2, 3, 3],
  );
});

test("a miss resets the combo and the next notes can build a new streak", () => {
  const notes = Array.from({ length: 202 }, (_, i) => ({
    id: i + 1,
    atMs: 500 * i,
    lane: i % 4,
    type: "tap",
    durationMs: 0,
  }));
  const run = new PianoRun({ notes, hitWindowMs: 155 });
  run.press(0, 0);
  run.advance(700);
  assert.equal(run.combo, 0);
  for (const note of notes.slice(2)) run.press(note.lane, note.atMs);
  const result = run.result();
  assert.equal(result.Miss, 1);
  assert.equal(result.maxCombo, 200);
  assert.equal(earnedStars(result.accuracy), 3);
});
