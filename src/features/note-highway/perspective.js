// 2.5D highway geometry. Pure math, shared by the renderer, the input mapping and tests.
//
// depth z = (note time − now) / approachMs: 1 at the far end of the highway,
// 0 on the judgement line, < 0 past it. A true perspective: scale p(z) = 1 / (1 + K·z),
// so a note grows and speeds up as it comes closer, and lane edges are straight
// lines meeting at the vanishing point. Positions depend only on the audio clock
// (the caller passes the time), never on the frame count.
export const FAR_SCALE = 0.13; // size of a note at the far end relative to the judgement line
const K = 1 / FAR_SCALE - 1;

export const scaleAt = (z) => 1 / (1 + K * z);
/** Inverse of scaleAt (used by input mapping and tests). */
export const depthAt = (p) => (1 / p - 1) / K;

/**
 * Layout of the highway inside a w × h canvas.
 * judgeY: y of the judgement line; half: half width of the highway at that line;
 * vy: vanishing point (the road's edges meet there); cx: centre.
 */
export function highwayLayout(w, h) {
  const portrait = h > w * 1.15;
  const judgeY = h * (portrait ? 0.8 : 0.82);
  const half = Math.min(w * (portrait ? 0.48 : 0.3), h * 0.62);
  const farY = h * (portrait ? 0.15 : 0.12);
  // farY = vy + (judgeY − vy)·FAR_SCALE  →  vy
  const vy = (farY - judgeY * FAR_SCALE) / (1 - FAR_SCALE);
  return { w, h, cx: w / 2, judgeY, half, vy, farY, lanes: 4, portrait };
}

/** Screen point of lane position x (float lane: −0.5 left edge … 3.5 right edge) at depth z. */
export function project(L, x, z) {
  const p = scaleAt(z);
  return { x: L.cx + ((x + 0.5) / L.lanes - 0.5) * 2 * L.half * p, y: L.vy + (L.judgeY - L.vy) * p, p };
}

/** Depth at a screen y (inverse of project's y). */
export function depthAtY(L, y) {
  const p = (y - L.vy) / (L.judgeY - L.vy);
  return p > 0 ? depthAt(p) : Infinity;
}

/** Float lane under a screen point (−0.5 … 3.5 inside the highway). */
export function laneAt(L, sx, sy) {
  const p = Math.max(0.05, (sy - L.vy) / (L.judgeY - L.vy));
  return ((sx - L.cx) / (2 * L.half * p) + 0.5) * L.lanes - 0.5;
}

/** Depth of a note time at clock t. */
export const depthOf = (atMs, t, approachMs) => (atMs - t) / approachMs;
