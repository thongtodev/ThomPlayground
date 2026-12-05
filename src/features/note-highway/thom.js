// Thơm on the Đêm Diễn stage: the bundled photos of the Thơm Lấp Lánh set (public/thom-kim-cuong/tiles).
// Each song gets its own photos, the same on every device and every replay: the two side screens
// of the stage and the result note all show Thơm singing that song. The side screens use the
// stage-size copies (public/thom-kim-cuong/stage, up to 720×960) so Thơm stays sharp on phones.
const COUNT = 24;
const id = (i) => 'tkc_' + String((i % COUNT) + 1).padStart(2, '0') + '.webp',
  src = (i) => '/thom-kim-cuong/tiles/' + id(i),
  // The side screens skip photos that are not stage-like (tkc_23: a shop's sponsor backdrop).
  STAGE_POOL = Array.from({ length: COUNT }, (_, i) => i).filter((i) => i !== 22),
  stage = (i) => '/thom-kim-cuong/stage/' + id(STAGE_POOL[i % STAGE_POOL.length]);

function hash(text) {
  let h = 2166136261;
  for (const ch of String(text || '')) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return h >>> 0;
}

/** Photos for one song: main (result note, rotate screen) and sides (the stage's side screens, sharp). */
export function thomPhotos(songId) {
  const i = hash(songId) % COUNT;
  return { main: src(i), sides: [stage(i + 7), stage(i + 15)] };
}

const SECTION_GAP_MS = 1800; // a pause in the keys this long starts a new part of the song
const SECTION_MIN_MS = 14000; // parts shorter than this join the next one
const SECTION_MAX_MS = 40000; // a long part is cut in two so the photos keep changing

/**
 * Start times (ms) of the parts of a song, read from its keys: a new part after a pause in the
 * keys (verse → chorus), short parts merged, long ones split. The first part starts at 0.
 */
export function sectionsOf(notes, durationMs) {
  const at = [...new Set((notes || []).map((n) => n.atMs))].sort((a, b) => a - b),
    cuts = [0];
  for (let i = 1; i < at.length; i++)
    if (at[i] - at[i - 1] >= SECTION_GAP_MS && at[i] - cuts.at(-1) >= SECTION_MIN_MS && (durationMs || Infinity) - at[i] >= SECTION_MIN_MS / 2) cuts.push(at[i] - 300);
  const out = [];
  cuts.forEach((c, i) => {
    const end = cuts[i + 1] ?? durationMs ?? c;
    out.push(c);
    const parts = Math.ceil((end - c) / SECTION_MAX_MS);
    for (let k = 1; k < parts; k++) out.push(Math.round(c + ((end - c) * k) / parts));
  });
  return out;
}

/** The side photos for part k of a song: a new pair of stage photos each part (they cycle after 12 parts). */
export function sidePhotos(songId, k) {
  const i = hash(songId) % COUNT,
    step = 2 * (k % 12);
  return [stage(i + 7 + step), stage(i + 8 + step)];
}
