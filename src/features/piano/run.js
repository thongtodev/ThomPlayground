// Piano Tiles' run. A Bad ("Hơi lệch") is early or late but still a hit: it keeps the combo, and a
// Full Combo ("Trọn combo") only needs no Miss and no Wrong. engine.js keeps the shared rules
// (Đêm Diễn's NoteHighwayRun does the same in its own run); the server agrees from
// migrations/1.71.7-piano-bad-keeps-combo.sql.
import { PianoRun } from './engine.js';

export class TilesRun extends PianoRun {
  unit(note, grade, t, kind) {
    const before = this.combo;
    super.unit(note, grade, t, kind);
    if (grade === 'Bad') {
      this.combo = before + 1;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
    }
  }
  result() {
    const r = super.result(),
      c = this.counts;
    return { ...r, fullCombo: c.Miss === 0 && c.Wrong === 0 && c.Perfect + c.Good + c.Bad === this.units };
  }
}
