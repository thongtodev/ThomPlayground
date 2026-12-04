// Thơm on the Đêm Diễn stage: the bundled photos of the Thơm Lấp Lánh set (public/thom-kim-cuong/tiles).
// Each song gets its own photos, the same on every device and every replay: the two side screens
// of the stage and the result note all show Thơm singing that song. The side screens use the
// stage-size copies (public/thom-kim-cuong/stage, up to 720×960) so Thơm stays sharp on phones.
const COUNT = 24;
const id = (i) => 'tkc_' + String((i % COUNT) + 1).padStart(2, '0') + '.webp',
  src = (i) => '/thom-kim-cuong/tiles/' + id(i),
  stage = (i) => '/thom-kim-cuong/stage/' + id(i);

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

