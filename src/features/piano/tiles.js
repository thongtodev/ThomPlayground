// Board geometry. Drawing and touch hit-testing use these same functions.
export const HIT_LINE = 0.8; // share of the board height: a tile is "on the beat" here
const GAP_PX = 4; // free space kept between two tiles of the same lane

export function boardMetrics(w, h, approachMs) {
  const lane = w / 4,
    hitY = h * HIT_LINE,
    // Classic tall black keys (about 1.6 × the lane width).
    head = Math.max(40, Math.min(h * 0.22, lane * 1.6)),
    // A tile spawns fully above the top edge and its head reaches the hit line
    // exactly approachMs later.
    speed = (hitY + head) / approachMs;
  return { lane, head, hitY, speed, w, h };
}

/**
 * Time a note stays tappable after its beat: until its head has fallen off the
 * bottom of the board.
 */
export const offscreenMs = (m) => (m.h - m.hitY + m.head / 2) / m.speed;

/**
 * Gap (ms) to the nearest note of the same lane, before or after; a tile is
 * shortened so that it never touches its neighbours. Returns a Map id → ms.
 */
export function laneGaps(notes) {
  const gaps = new Map(),
    last = [null, null, null, null];
  for (const n of notes) {
    const prev = last[n.lane];
    gaps.set(n.id, Infinity);
    if (prev) {
      const gap = n.atMs - (prev.atMs + (prev.durationMs || 0));
      gaps.set(n.id, Math.min(gaps.get(n.id), gap));
      gaps.set(prev.id, Math.min(gaps.get(prev.id), gap));
    }
    last[n.lane] = n;
  }
  return gaps;
}

/** Rectangle of a note at map time t. y grows downwards. gapMs: see laneGaps. */
export function tileBounds(note, t, m, gapMs = Infinity) {
  const head = Math.max(m.head * 0.4, Math.min(m.head, gapMs * m.speed - GAP_PX)),
    centre = m.hitY + (t - note.atMs) * m.speed,
    tail = note.durationMs > 0 ? note.durationMs * m.speed : 0,
    inset = Math.max(1, m.lane * 0.012); // full-width keys, hairline gap at the dividers
  return {
    x: note.lane * m.lane + inset,
    y: centre - head / 2 - tail,
    w: m.lane - inset * 2,
    h: head + tail,
    head,
  };
}

/** Touch accepted on a tile, with a little slack for thumbs. */
export function insideTile(rect, x, y, slack = 0) {
  return x >= rect.x - 4 && x <= rect.x + rect.w + 4 && y >= rect.y - slack && y <= rect.y + rect.h + slack;
}

/** First visible moment of a note (it enters from above the top edge). */
export const appearsAt = (note, approachMs) => note.atMs - approachMs;
