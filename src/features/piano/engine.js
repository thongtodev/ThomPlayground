// Scoring for one run. Pure logic: time is passed in (ms on the map clock).
export const POINTS = { Perfect: 100, Great: 70, Good: 40, Miss: 0 };
const ORDER = ['Perfect', 'Great', 'Good', 'Miss'];
const worse = (a, b) => (ORDER.indexOf(a) > ORDER.indexOf(b) ? a : b);

export function gradeFor(errorMs, windowMs) {
  const e = Math.abs(errorMs);
  if (e <= windowMs * 0.33) return 'Perfect';
  if (e <= windowMs * 0.66) return 'Great';
  if (e <= windowMs) return 'Good';
  return null;
}
/** Tail of a hold: share of the body that was actually held. */
export function tailGrade(fraction) {
  if (fraction >= 0.9) return 'Perfect';
  if (fraction >= 0.75) return 'Great';
  if (fraction >= 0.5) return 'Good';
  return 'Miss';
}

export class PianoRun {
  constructor(map) {
    this.map = map;
    this.window = map.hitWindowMs || 150;
    // A tile can be tapped as soon as it is on screen (earlyMs before its beat)
    // and until it leaves the bottom (lateMs after). Outside the timing window
    // such a tap scores Good. Defaults: the timing window only.
    this.early = Math.max(this.window, map.earlyMs || 0);
    this.late = Math.max(this.window, map.lateMs || 0);
    this.lanes = Array.from({ length: 4 }, (_, i) => map.notes.filter((n) => n.lane === i));
    this.index = [0, 0, 0, 0];
    this.holds = new Map(); // lane -> { note, pressGrade, heldMs, since }
    this.done = new Set();
    this.missed = new Set();
    this.grades = new Map();
    this.combo = 0;
    this.maxCombo = 0;
    this.score = 0;
    this.counts = { Perfect: 0, Great: 0, Good: 0, Miss: 0 };
    this.feedback = '';
    this.feedbackAt = -Infinity;
    this.last = -Infinity;
  }
  get maxScore() {
    return this.map.notes.length * POINTS.Perfect;
  }
  judge(note, grade, t = this.last) {
    if (this.done.has(note.id)) return;
    this.done.add(note.id);
    this.grades.set(note.id, grade);
    if (grade === 'Miss') this.missed.add(note.id);
    this.score += POINTS[grade];
    this.counts[grade]++;
    this.combo = grade === 'Miss' ? 0 : this.combo + 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.feedback = grade;
    this.feedbackAt = t;
    this.onJudge?.(note, grade, t);
  }
  finishHold(lane, t) {
    const h = this.holds.get(lane);
    if (!h) return;
    const d = Math.max(1, h.note.durationMs),
      fraction = Math.min(1, h.heldMs / d);
    this.holds.delete(lane);
    this.judge(h.note, worse(h.pressGrade, tailGrade(fraction)), t);
  }
  /** Move the clock forward: complete holds, miss notes that passed the window. */
  advance(t) {
    if (t < this.last) return;
    this.last = t;
    for (let l = 0; l < 4; l++) {
      const h = this.holds.get(l);
      if (h) {
        const end = h.note.atMs + h.note.durationMs;
        if (t >= end) {
          if (h.since != null) h.heldMs += end - h.since;
          h.since = null;
          this.finishHold(l, end);
        }
      }
      const lane = this.lanes[l];
      while (this.index[l] < lane.length && lane[this.index[l]].atMs + this.late < t) {
        const n = lane[this.index[l]++];
        this.judge(n, 'Miss', n.atMs + this.late);
      }
    }
  }
  /** The note a touch in this lane would hit right now (or null). */
  target(lane, t) {
    const h = this.holds.get(lane);
    if (h) return h.note;
    const n = this.lanes[lane][this.index[lane]];
    return n && t >= n.atMs - this.early && t <= n.atMs + this.late && n.atMs <= this.lowest() + this.window * 0.66 ? n : null;
  }
  /** Beat of the lowest key still waiting to be tapped: keys are played in falling order. */
  lowest() {
    let at = Infinity;
    for (let l = 0; l < 4; l++) {
      const n = this.lanes[l][this.index[l]];
      if (n && n.atMs < at) at = n.atMs;
    }
    return at;
  }
  /** Returns 'hit' | 'regrab' | false. */
  press(lane, t) {
    this.advance(t);
    const h = this.holds.get(lane);
    if (h) {
      // Re-grab a hold after a pause.
      if (h.since == null) h.since = t;
      return 'regrab';
    }
    const n = this.lanes[lane][this.index[lane]];
    // Only the lowest waiting key (or one falling together with it) can be tapped.
    if (!n || this.target(lane, t) !== n) return false;
    const grade = gradeFor(n.atMs - t, this.window) || 'Good';
    if (!grade) return false;
    this.index[lane]++;
    if (n.type === 'hold') {
      // Held time counts from the beat, even when the hold was grabbed early.
      this.holds.set(lane, { note: n, pressGrade: grade, heldMs: 0, since: Math.max(t, n.atMs) });
      this.feedback = grade;
      this.feedbackAt = t;
    } else this.judge(n, grade, t);
    return 'hit';
  }
  /** Finger lifted: the hold is judged now (released at or before its end). */
  release(lane, t) {
    const h = this.holds.get(lane);
    if (!h || h.since == null) return;
    const end = h.note.atMs + h.note.durationMs,
      until = Math.min(t, end);
    h.heldMs += Math.max(0, until - h.since);
    h.since = null;
    // Letting go within the Great window before the end counts as holding to the end.
    if (end - t <= this.window * 0.66) h.heldMs = h.note.durationMs;
    this.finishHold(lane, t);
  }
  /** Pause: stop counting held time but keep holds open so they can be re-grabbed. */
  suspend(t) {
    for (const h of this.holds.values())
      if (h.since != null) {
        h.heldMs += Math.max(0, Math.min(t, h.note.atMs + h.note.durationMs) - h.since);
        h.since = null;
      }
  }
  /** A tap that matched no note breaks the combo (no Miss is recorded). */
  stray(t) {
    this.combo = 0;
    this.feedback = 'Trượt';
    this.feedbackAt = t;
  }
  result() {
    const accuracy = (100 * this.score) / (this.maxScore || 1);
    return {
      score: this.score,
      maxScore: this.maxScore,
      accuracy,
      maxCombo: this.maxCombo,
      notes: this.map.notes.length,
      ...this.counts,
    };
  }
}
