// Note Highway: one place for the values other modules and the SQL mirror.
// Scoring and judgement come from the Piano Tiles engine (features/piano/engine.js),
// unchanged: Perfect ≤ 33% of the window, Good ≤ 66%, Bad ≤ 100% (hitWindowMs 150),
// Perfect 100, Good 70, Bad 10, Miss 0. The stage never calls stray(): a tap away from any key costs
// nothing in Đêm Diễn (Wrong −25 stays in the shared engine for Piano Tiles).
import { POINTS, WRONG_PENALTY } from '../piano/engine.js';

export { POINTS, WRONG_PENALTY };
export const GAME_ID = 'note-highway';
export const GAME_TYPE = 'note_highway';
export const NH_SCHEMA_VERSION = 1;
export const NH_GENERATOR_VERSION = 'nh-2.0.0';
export const LANES = 4;
export const HIT_WINDOW_MS = 150;
/** Time a note travels from the far end of the highway to the judgement line. */
export const APPROACH_RANGE = [1400, 3200];
export const DEFAULT_APPROACH_MS = 2000;
/** Notes in any 1 s / 2 s window (a chord counts once): mobile-playable ceilings. */
export const DENSITY = { per1s: 7, per2s: 12 };
export const CHORD_MAX = 2; // Doubles only: three keys at once is too hard on a phone

/**
 * Rank from the share of the maximum score (score / maxScore, %). Highest first.
 * Mirrored in migrations/1.71.0-note-highway.sql (note_highway_rank); change both together.
 */
export const RANKS = Object.freeze([
  { rank: 'S', min: 90 },
  { rank: 'A', min: 85 },
  { rank: 'B', min: 70 },
  { rank: 'C', min: 50 },
  { rank: 'D', min: 0 }, // C not reached
]);
export const rankFor = (percent) => (RANKS.find((r) => percent >= r.min) || RANKS.at(-1)).rank;

/** Version of the local result history entries (bump when scoring changes). */
export const RULES = 1;
export const HISTORY_KEY = 'thom-note-highway-history-v1';
export const SETTINGS_KEY = 'thom-note-highway-settings-v1';

/**
 * Holding a hold/slide key adds 1 to the combo every HOLD_TICK_MS while it is held (on top of the
 * 500 ms checkpoints), so a long slide shows the combo climbing. The SQL mirror bounds the combo by
 * units + Σ floor(durationMs / HOLD_TICK_MS) over the hold and slide keys
 * (migrations/1.71.5-note-highway-hold-combo-chant.sql).
 */
export const HOLD_TICK_MS = 150;
/** Fanchant: CHANTS runs of HEARTS_PER_CHANT heart keys; each heart hit adds HEART_BONUS to the score. */
export const CHANTS = 3;
export const HEARTS_PER_CHANT = 3;
export const HEART_BONUS = 100;
export const MAX_HEARTS = CHANTS * HEARTS_PER_CHANT;
/** The crowd's countdown on the LED wall: "3… 2… 1… Chú Thơm ơi!" (before the song and after a pause). */
export const COUNT_MS = 3200;
/**
 * Fever time: the bar on the right fills with good keys and drains with misses. Full (FEVER_FULL),
 * it starts FEVER_MS of Fever: every key's points count twice, while the bar runs down (a Miss or a
 * Wrong during Fever cuts it short by FEVER_LOSS of the bar). Then it starts again from empty.
 * The doubled points are a bonus on top of the accuracy score; rank and accuracy stay on the keys.
 * The SQL mirror bounds that bonus (migrations/1.71.6-note-highway-fever.sql).
 */
export const FEVER_FULL = 100;
export const FEVER_GAIN = Object.freeze({ Perfect: 4, Good: 3, Bad: 1, checkpoint: 1 });
export const FEVER_LOSS = 10;
export const FEVER_MS = 8000;
/** A whole fanchant (all its hearts hit) earns one "fan cứu combo": the next Miss or Wrong keeps the combo. */
export const SHIELDS_MAX = 2;
/** Fewest hit keys before the first Fever can start (FEVER_FULL / the best gain). */
export const FEVER_MIN_HITS = Math.ceil(FEVER_FULL / FEVER_GAIN.Perfect);
