// Scoring for one run. Pure logic: time is passed in (ms on the map clock).
//
// Every key is worth scoring units: Tap/Rapid 1 per key (a Double is 2, a
// Triple 3), Hold and Slide 1 for the start + 1 per checkpoint.
//   MaxScore = units × 100
//   Score    = max(0, 100·Perfect + 70·Good + 10·Bad − 25·Wrong), capped at MaxScore
//   A Bad or a Miss breaks the combo.
//
// A chord (Double/Triple) is one beat: it scores only when every key is
// pressed together (within the timing window of the first press). A missing
// key turns the whole beat into Miss.
import { checkpointTimes, chartUnits, slideLaneAt, SUSTAINED } from '../../../audio-worker/chart.mjs';

export const POINTS = { Perfect: 100, Good: 70, Bad: 10, Miss: 0 };
export const WRONG_PENALTY = 25;
// Tapping at random: this many Wrong taps within SPAM_MS cost one heart.
export const SPAM_WRONGS = 3;
export const SPAM_MS = 1000;
// A tap up to this long before a key becomes tappable loses the key (Miss).
export const EARLY_MISS_MS = 100;
export const GRADES = ['Perfect', 'Good', 'Bad', 'Miss'];
const SLIDE_TOLERANCE = 0.8; // lanes between the finger and the slide path

export function gradeFor(errorMs, windowMs) {
  const e = Math.abs(errorMs);
  if (e <= windowMs * 0.33) return 'Perfect';
  if (e <= windowMs * 0.66) return 'Good';
  if (e <= windowMs) return 'Bad';
  return null;
}

export class PianoRun {
  constructor(map) {
    this.map = map;
    this.window = map.hitWindowMs || 150;
    // A key is judged only within the timing window around its beat. A tap
    // earlier is a Wrong tap (the key keeps waiting); a key not tapped by the
    // end of the window is a Miss.
    this.early = this.window;
    this.late = this.window;
    this.wrongBurst = []; // times of recent Wrong taps (spam check)
    this.lanes = Array.from({ length: 4 }, (_, i) => map.notes.filter((n) => n.lane === i));
    // Chords: note id -> every note of its beat (only for beats of 2+ keys).
    this.chordOf = new Map();
    const byTime = new Map();
    for (const n of map.notes) byTime.set(n.atMs, [...(byTime.get(n.atMs) || []), n]);
    for (const g of byTime.values()) if (g.length > 1) for (const n of g) this.chordOf.set(n.id, g);
    this.pending = new Map(); // chord beat (atMs) -> { notes, presses: Map id -> { grade, t, lane }, deadline }
    this.index = [0, 0, 0, 0];
    this.units = chartUnits(map.notes);
    this.holds = new Map(); // start lane -> { note, pressGrade, since, cps, next, full }
    this.contacts = new Map(); // finger/key id -> lane position (float, 0 = centre of lane 1)
    this.done = new Set();
    this.missed = new Set();
    this.grades = new Map();
    this.combo = 0;
    this.maxCombo = 0;
    this.points = 0;
    this.counts = { Perfect: 0, Good: 0, Bad: 0, Miss: 0, Wrong: 0 };
    this.feedback = '';
    this.feedbackAt = -Infinity;
    this.last = -Infinity;
  }
  get maxScore() {
    return this.units * POINTS.Perfect;
  }
  get score() {
    return Math.min(this.maxScore, Math.max(0, this.points - WRONG_PENALTY * this.counts.Wrong));
  }
  /** One scoring unit. kind: 'start' | 'checkpoint'. */
  unit(note, grade, t, kind = 'start') {
    this.points += POINTS[grade];
    this.counts[grade]++;
    this.combo = grade === 'Miss' || grade === 'Bad' ? 0 : this.combo + 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    if (kind === 'start' || grade === 'Miss') {
      this.feedback = grade;
      this.feedbackAt = t;
    }
    this.onJudge?.(note, grade, t, kind);
  }
  /** A tap note, or the start of a hold/slide that was never pressed. */
  judge(note, grade, t = this.last) {
    if (this.done.has(note.id)) return;
    this.grades.set(note.id, grade);
    this.unit(note, grade, t);
    if (grade === 'Miss') {
      this.missed.add(note.id);
      // An unplayed hold/slide loses its checkpoints too.
      for (const cp of checkpointTimes(note)) this.unit(note, 'Miss', cp, 'checkpoint');
    }
    this.done.add(note.id);
  }
  /** Is the hold/slide being played at time t? */
  held(h, t) {
    if (h.full) return true;
    if (h.broken) return false;
    if (h.note.type !== 'slide') return h.since != null;
    // A slide follows the finger: any finger on the path (keyboard: any key held there).
    const want = slideLaneAt(h.note, t);
    for (const x of this.contacts.values()) if (Math.abs(x - want) <= SLIDE_TOLERANCE) return true;
    return false;
  }
  /** Move the clock forward: score checkpoints, miss notes that passed the window. */
  advance(t) {
    if (t < this.last) return;
    this.last = t;
    // (Deleting the current entry while iterating a Map is safe.)
    for (const c of this.pending.values()) if (t > c.deadline) this.failChord(c);
    for (const [lane, h] of this.holds) {
      if (h.chord) continue; // a chord hold scores once every key of its beat is down
      while (h.next < h.cps.length && h.cps[h.next] <= t) {
        const cp = h.cps[h.next++],
          ok = this.held(h, cp);
        // A checkpoint lost is the end of that hold/slide: the rest cannot be won back.
        if (!ok) h.broken = true;
        this.unit(h.note, ok ? 'Perfect' : 'Miss', cp, 'checkpoint');
      }
      if (h.next >= h.cps.length) {
        this.holds.delete(lane);
        this.done.add(h.note.id);
      }
    }
    for (let l = 0; l < 4; l++) {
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
    if (h && !h.broken) return h.note;
    const n = this.lanes[lane][this.index[lane]];
    return n && t >= n.atMs - this.early && t <= n.atMs + this.late && this.inOrder(n, t) ? n : null;
  }
  /**
   * Keys are played in falling order: n can be tapped unless an older key of
   * another lane (more than a Good window before it) is still waiting and can
   * still be played well. An older key already past its Good window does not
   * block n: tapping n loses it (see skipOlder).
   */
  inOrder(n, t) {
    const near = this.window * 0.66;
    for (let l = 0; l < 4; l++) {
      const m = this.lanes[l][this.index[l]];
      if (m && m !== n && n.atMs > m.atMs + near && t <= m.atMs + near) return false;
    }
    return true;
  }
  /** n is tapped: older keys of other lanes past their Good window are Miss. */
  skipOlder(n, t) {
    const near = this.window * 0.66;
    for (let l = 0; l < 4; l++) {
      let m;
      while ((m = this.lanes[l][this.index[l]]) && m !== n && n.atMs > m.atMs + near && t > m.atMs + near) {
        const chord = this.chordOf.get(m.id);
        if (chord) this.failChord({ notes: chord, deadline: t });
        else {
          this.index[l]++;
          this.judge(m, 'Miss', t);
        }
      }
    }
  }
  /**
   * A tap in a lane shortly before its key's timing window (guessing, or tapping
   * at random): the key is lost (Miss). Never inside the window of the key before
   * it in the same lane, so fast runs stay safe. Returns true when a key was lost.
   */
  earlyMiss(lane, t) {
    this.advance(t);
    const h = this.holds.get(lane);
    if (h && !h.broken) return false;
    const i = this.index[lane],
      n = this.lanes[lane][i],
      prev = this.lanes[lane][i - 1];
    if (!n || t >= n.atMs - this.early || t < n.atMs - this.early - EARLY_MISS_MS) return false;
    if (!this.inOrder(n, t)) return false;
    if (prev && t <= prev.atMs + prev.durationMs + this.late) return false;
    const chord = this.chordOf.get(n.id);
    if (chord) this.failChord({ notes: chord, deadline: t });
    else {
      this.index[lane]++;
      this.judge(n, 'Miss', t);
    }
    return true;
  }
  /**
   * The board shows keys taller than the timing window: a key can be tapped (Bad
   * outside the window) while it covers at least half of the target frame.
   * halfTileMs: time for a key to fall half its height.
   */
  fitTile(halfTileMs) {
    this.early = this.late = Math.max(this.window, Math.round(halfTileMs) || 0);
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
  /** A slide in progress near this lane (a finger joining it is not a wrong tap). */
  slideNear(x, t) {
    for (const h of this.holds.values())
      if (h.note.type === 'slide' && !h.broken && t >= h.note.atMs - this.window && Math.abs(slideLaneAt(h.note, t) - x) <= 1) return h;
    return null;
  }
  /**
   * Finger/key down. Returns 'hit' | 'regrab' | 'slide' | false.
   * id: the finger or key; x: its lane position (float), defaults to the lane.
   */
  press(lane, t, id = 'L' + lane, x = lane) {
    this.advance(t);
    const h = this.holds.get(lane);
    if (h && !h.broken) {
      // Re-grab a hold after a pause (a hold let go by the player is over).
      if (h.since == null) h.since = t;
      this.contacts.set(id, x);
      return 'regrab';
    }
    const n = this.lanes[lane][this.index[lane]];
    // Only the lowest waiting key (or one falling together with it) can be tapped.
    if (!n || this.target(lane, t) !== n) {
      if (this.slideNear(x, t)) {
        this.contacts.set(id, x);
        return 'slide';
      }
      return false;
    }
    this.skipOlder(n, t);
    const grade = gradeFor(n.atMs - t, this.window) || 'Bad';
    this.index[lane]++;
    this.contacts.set(id, x);
    const chord = this.chordOf.get(n.id);
    if (chord) {
      let c = this.pending.get(n.atMs);
      if (!c) this.pending.set(n.atMs, (c = { notes: chord, presses: new Map(), deadline: t + this.window }));
      c.presses.set(n.id, { grade, t, lane });
      if (SUSTAINED.has(n.type))
        this.holds.set(lane, { note: n, pressGrade: grade, since: Math.max(t, n.atMs), cps: checkpointTimes(n), next: 0, full: false, chord: true });
      if (c.presses.size === chord.length) this.completeChord(c, t);
      return 'hit';
    }
    if (SUSTAINED.has(n.type)) {
      // The start scores now; checkpoints are scored while the finger stays down.
      this.grades.set(n.id, grade);
      this.unit(n, grade, t);
      this.holds.set(lane, { note: n, pressGrade: grade, since: Math.max(t, n.atMs), cps: checkpointTimes(n), next: 0, full: false });
    } else this.judge(n, grade, t);
    return 'hit';
  }
  /** Every key of a chord is down: the beat scores with its weakest press. */
  completeChord(c, t) {
    this.pending.delete(c.notes[0].atMs);
    const order = GRADES.slice(0, 3),
      grade = order[Math.max(...[...c.presses.values()].map((p) => order.indexOf(p.grade)))];
    for (const n of c.notes) {
      const h = this.holds.get(n.lane);
      if (h && h.note === n) {
        h.chord = false;
        h.pressGrade = grade;
        this.grades.set(n.id, grade);
        this.unit(n, grade, t);
      } else this.judge(n, grade, t);
    }
  }
  /** A chord played with keys missing: the whole beat is Miss. */
  failChord(c) {
    this.pending.delete(c.notes[0].atMs);
    const t = c.deadline;
    for (const n of c.notes) {
      for (const [lane, h] of this.holds) if (h.note === n) this.holds.delete(lane);
      // Keys not pressed yet can no longer be tapped.
      const l = this.lanes[n.lane];
      if (l[this.index[n.lane]] === n) this.index[n.lane]++;
      this.judge(n, 'Miss', t);
    }
  }
  /** Is this key pressed and waiting for the other keys of its chord? */
  waiting(id) {
    const c = this.chordOf.get(id);
    return Boolean(c && this.pending.get(c[0].atMs)?.presses.has(id));
  }
  /** Finger slides on the board (lane position as a float). */
  move(id, x) {
    if (this.contacts.has(id)) this.contacts.set(id, x);
  }
  /**
   * Finger lifted. A hold let go before its end is over (broken). Another
   * finger still down in the lane keeps the hold going. Returns the hold's
   * note when this release broke it (null otherwise).
   */
  release(lane, t, id = 'L' + lane) {
    const h = this.holds.get(lane);
    if (!h) {
      this.contacts.delete(id);
      return null;
    }
    // Checkpoints reached while this finger was still down count first (not only once a frame ran).
    this.advance(t);
    const x = this.contacts.get(id);
    this.contacts.delete(id);
    if (this.holds.get(lane) !== h) return null; // that was its last checkpoint: the key is done
    if (h.note.type !== 'slide') {
      for (const other of this.contacts.values()) if (Math.abs(other - lane) < 0.5) return null;
    }
    const wasBroken = h.broken;
    const end = h.note.atMs + h.note.durationMs;
    // Letting go within the Good window before the end counts as holding to the end
    // (a slide: when the lifted finger, or another one, is on the end of its path).
    const onEnd = h.note.type !== 'slide' || (x != null && Math.abs(x - slideLaneAt(h.note, end)) <= SLIDE_TOLERANCE) || this.held(h, end);
    if (end - t <= this.window * 0.66 && onEnd) h.full = true;
    if (h.note.type !== 'slide') {
      h.since = null;
      // Let go before the end: the hold is over, pressing again does not count.
      // (A slide ends when no finger is left on its path at a checkpoint: on a
      // keyboard the next key on the path takes over from the previous one.)
      if (!h.full) h.broken = true;
    }
    this.advance(t);
    return h.broken && !wasBroken ? h.note : null;
  }
  /** Pause: stop counting held time but keep holds open so they can be re-grabbed (not broken). */
  suspend() {
    for (const h of this.holds.values()) h.since = null;
    this.contacts.clear();
  }
  /** A tap that matched no key: Wrong (−25, breaks the combo). */
  stray(t) {
    this.counts.Wrong++;
    this.combo = 0;
    this.feedback = 'Wrong';
    this.feedbackAt = t;
    // Returns true when this tap completes a burst of Wrong taps (costs a heart).
    this.wrongBurst = this.wrongBurst.filter((x) => t - x < SPAM_MS);
    this.wrongBurst.push(t);
    if (this.wrongBurst.length < SPAM_WRONGS) return false;
    this.wrongBurst = [];
    return true;
  }
  result() {
    const c = this.counts,
      score = this.score;
    return {
      score,
      maxScore: this.maxScore,
      accuracy: (100 * score) / (this.maxScore || 1),
      maxCombo: this.maxCombo,
      notes: this.map.notes.length,
      units: this.units,
      Perfect: c.Perfect,
      Good: c.Good,
      Bad: c.Bad,
      Miss: c.Miss,
      Wrong: c.Wrong,
      fullCombo: c.Miss === 0 && c.Bad === 0 && c.Wrong === 0 && c.Perfect + c.Good === this.units,
      allPerfect: c.Perfect === this.units && c.Wrong === 0,
    };
  }
}
