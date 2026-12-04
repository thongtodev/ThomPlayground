// Note Highway run: an adapter over the Piano Tiles judgement engine.
// features/piano/engine.js is used as it is (not modified): the same timing
// windows, chord grouping (keys sharing a beat, the weakest press counts, a
// missing key makes the beat Miss), Hold checkpoints every 500 ms with a 99 ms
// early-release allowance, Slide tolerance 0.8 lane, Wrong −25, and combo rules.
// What differs is the game around it: the whole song is played, there are no
// hearts and no Game Over, and the result carries a D/C/B/A/S rank.
// Combo: a Bad is still a hit on the key, so it keeps (and adds to) the combo here;
// only Miss and Wrong break it. Full Combo = no Miss and no Wrong. (Piano Tiles keeps
// its own anti-spam rule where a Bad breaks the combo.)
import { PianoRun, GRADES, gradeFor, EARLY_MISS_MS } from '../piano/engine.js';
import { rankFor, RULES } from './config.js';

export { GRADES, gradeFor, EARLY_MISS_MS };

export class NoteHighwayRun extends PianoRun {
  unit(note, grade, t, kind) {
    const before = this.combo;
    super.unit(note, grade, t, kind);
    if (grade === 'Bad') {
      this.combo = before + 1;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
    }
  }
  /** Share of the maximum score so far (0–100): drives the rank gauge. */
  get percent() {
    return (100 * this.score) / (this.maxScore || 1);
  }
  get rank() {
    return rankFor(this.percent);
  }
  result() {
    const r = super.result();
    const c = this.counts;
    return { ...r, fullCombo: c.Miss === 0 && c.Wrong === 0 && c.Perfect + c.Good + c.Bad === this.units, rank: rankFor(r.accuracy), rules: RULES };
  }
}
