// Note Highway run: an adapter over the Piano Tiles judgement engine.
// features/piano/engine.js is used as it is (not modified): the same timing
// windows, chord grouping (keys sharing a beat, the weakest press counts, a
// missing key makes the beat Miss), Hold checkpoints every 500 ms with a 99 ms
// early-release allowance, Slide tolerance 0.8 lane, Wrong −25, and combo rules.
// What differs is the game around it: the whole song is played, there are no
// lives and no Game Over, and the result carries a D/C/B/A/S rank.
// Combo: a Bad is still a hit on the key, so it keeps (and adds to) the combo here;
// only Miss and Wrong break it. Full Combo = no Miss and no Wrong. (Piano Tiles keeps
// its own anti-spam rule where a Bad breaks the combo.)
// Two things are added on top:
//  * Holding a hold/slide adds 1 to the combo every HOLD_TICK_MS while it is held, so the
//    combo climbs the whole way along a long key (the score is unchanged: ticks are not units).
//  * Fanchant hearts (fanchant.js): each heart key hit adds HEART_BONUS to the score, on top of
//    the accuracy score. Accuracy and rank stay on the keys alone.
//  * Fever time (config.js FEVER_*): hits fill a bar, misses drain it; full, the next FEVER_MS
//    count every key's points twice (the extra is a bonus, like the hearts). With manualFever the
//    full bar waits (ready) until the player calls it (ignite); a miss meanwhile drains it again.
//  * Fan cứu combo: each whole fanchant earns a shield (up to SHIELDS_MAX); the next Miss or Wrong
//    uses it and the combo stays. It is not a hit: the Miss still counts (no Full Combo, no points).
import { PianoRun, GRADES, gradeFor, EARLY_MISS_MS, POINTS } from '../piano/engine.js';
import { rankFor, RULES, HOLD_TICK_MS, HEART_BONUS, HEARTS_PER_CHANT, FEVER_FULL, FEVER_GAIN, FEVER_LOSS, FEVER_MS, SHIELDS_MAX } from './config.js';
import { fanchantOf } from './fanchant.js';

export { GRADES, gradeFor, EARLY_MISS_MS };

export class NoteHighwayRun extends PianoRun {
  constructor(map, { manualFever = false } = {}) {
    super(map);
    this.manualFever = manualFever;
    this.shields = 0; // "fan cứu combo" in hand
    this.saves = 0; // combos kept by a shield
    this.savedAt = -Infinity;
    this.shieldKey = null; // beat of the key the last shield covered
    this.hearts = fanchantOf(map.notes); // note id -> { chant, index }
    this.heartHits = 0;
    this.chants = 0; // chants with all their hearts hit
    // The latest heart judged: { chant, index, hit, at, done } (the stage shows the crowd's shout).
    this.chant = null;
    this.chantHits = new Map(); // chant -> hearts hit
    this.charge = 0; // the Fever bar, 0..FEVER_FULL (while Fever runs, see energy)
    this.feverEnd = -Infinity; // game time the current Fever ends
    this.feverBonus = 0; // the doubled points
    this.fevers = 0;
    this.feedbackX2 = false; // the latest judgement word was a doubled key
  }
  /** Is Fever on at time t (default: the run's clock)? */
  feverAt(t = this.last) {
    return t < this.feverEnd;
  }
  /** The Fever bar now, 0..1: filling, or running down while Fever is on. */
  get energy() {
    return this.feverAt() ? Math.max(0, (this.feverEnd - this.last) / FEVER_MS) : this.charge / FEVER_FULL;
  }
  /** A hit or a miss moves the bar (a Miss or Wrong during Fever cuts it short). */
  fever(t, gain) {
    if (this.feverAt(t)) {
      if (gain < 0) this.feverEnd -= (FEVER_MS * -gain) / FEVER_FULL;
      return;
    }
    this.charge = Math.min(FEVER_FULL, Math.max(0, this.charge + gain));
    if (this.charge >= FEVER_FULL && !this.manualFever) this.ignite(t);
  }
  /** A full bar waiting for the player (manualFever). */
  get ready() {
    return this.charge >= FEVER_FULL && !this.feverAt();
  }
  /** Starts Fever when the bar is full; returns whether it started. */
  ignite(t = this.last) {
    if (!this.ready) return false;
    this.charge = 0;
    // From the run's own clock: a Space during the resume count-in (rewound clock) still gets all of FEVER_MS.
    this.feverEnd = Math.max(t, this.last) + FEVER_MS;
    this.fevers++;
    return true;
  }
  /**
   * After the engine broke the combo: a shield, if there is one, puts it back. One shield covers one
   * mistake: a missed Double is two Miss units and a hold is its start plus every checkpoint, so the
   * units of the same key (key = its beat, shared by chord partners) are covered by the shield they used.
   */
  keep(before, t, key = null) {
    if (this.combo !== 0 || before === 0) return;
    if (key != null && key === this.shieldKey) {
      this.combo = before;
      return;
    }
    if (this.shields === 0) return;
    this.shields--;
    this.saves++;
    this.savedAt = t;
    this.shieldKey = key;
    this.combo = before;
  }
  unit(note, grade, t, kind) {
    const before = this.combo,
      start = kind === 'start' || kind === undefined;
    const doubled = this.feverAt(t) && POINTS[grade] > 0;
    if (doubled) this.feverBonus += POINTS[grade];
    // The judgement word shows ×2 only for a key that was doubled (not the one that fills the bar).
    if (start || grade === 'Miss') this.feedbackX2 = start && doubled;
    if (grade === 'Miss') {
      if (start) this.fever(t, -FEVER_LOSS);
    } else this.fever(t, start ? FEVER_GAIN[grade] : FEVER_GAIN.checkpoint);
    super.unit(note, grade, t, kind);
    if (grade === 'Bad') {
      this.combo = before + 1;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
    }
    if (grade === 'Miss') this.keep(before, t, note.atMs);
    const heart = start ? this.hearts.get(note.id) : null;
    if (heart) {
      const hit = grade !== 'Miss';
      if (hit) {
        this.heartHits++;
        this.chantHits.set(heart.chant, (this.chantHits.get(heart.chant) || 0) + 1);
      }
      const done = this.chantHits.get(heart.chant) === HEARTS_PER_CHANT;
      if (done && hit) {
        this.chants++;
        this.shields = Math.min(SHIELDS_MAX, this.shields + 1);
      }
      this.chant = { ...heart, hit, at: t, done: done && hit };
    }
  }
  /** A tap on no key: Wrong, which also drains the Fever bar. */
  stray(t) {
    this.fever(t, -FEVER_LOSS);
    const before = this.combo,
      out = super.stray(t);
    this.keep(before, t);
    return out;
  }
  /** Combo ticks along held hold/slide keys, then the engine's own clock (checkpoints, misses). */
  advance(t) {
    if (t >= this.last)
      for (const h of this.holds.values()) {
        if (h.chord || h.broken) continue;
        const n = h.note,
          total = Math.floor((n.durationMs || 0) / HOLD_TICK_MS);
        h.ticks ??= 0;
        while (h.ticks < total && n.atMs + (h.ticks + 1) * HOLD_TICK_MS <= t) {
          const at = n.atMs + ++h.ticks * HOLD_TICK_MS;
          if (!this.held(h, at)) continue;
          this.combo++;
          this.maxCombo = Math.max(this.maxCombo, this.combo);
        }
      }
    super.advance(t);
  }
  /** Fanchant and Fever bonus so far (added to the score, not to the accuracy). */
  get bonus() {
    return this.heartHits * HEART_BONUS + this.feverBonus;
  }
  /** Score with the fanchant bonus: what the player sees. */
  get total() {
    return this.score + this.bonus;
  }
  /** Share of the whole song's maximum score (0–100): the final accuracy once every key is judged. */
  get percent() {
    return (100 * this.score) / (this.maxScore || 1);
  }
  /** Units judged so far (Perfect, Good, Bad or Miss; a Wrong tap is not a unit). */
  get judged() {
    const c = this.counts;
    return c.Perfect + c.Good + c.Bad + c.Miss;
  }
  /** Accuracy over the keys judged so far (0–100): the live rank gauge. A flawless start reads 100, not D. */
  get livePercent() {
    const max = (this.judged * this.maxScore) / (this.units || 1);
    return max ? Math.min(100, Math.max(0, (100 * this.score) / max)) : 0;
  }
  get rank() {
    return rankFor(this.percent);
  }
  result() {
    const r = super.result();
    const c = this.counts;
    return {
      ...r,
      score: r.score + this.bonus, // accuracy (and rank) stay on the keys alone
      keyScore: r.score,
      bonus: this.bonus,
      hearts: this.heartHits,
      fever: this.feverBonus,
      fevers: this.fevers,
      saves: this.saves,
      heartsMax: this.hearts.size,
      chants: this.chants,
      fullCombo: c.Miss === 0 && c.Wrong === 0 && c.Perfect + c.Good + c.Bad === this.units,
      rank: rankFor(r.accuracy),
      rules: RULES,
    };
  }
}
