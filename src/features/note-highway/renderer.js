// Canvas renderer of the 2.5D highway and the music stage around it.
// Everything is drawn from the time it is given (the audio clock), so the
// picture is the same at 30, 60 or 120 frames per second.
import { highwayLayout, project, scaleAt, depthOf, depthAtY } from './perspective.js';
import { slideLaneAt } from '../../../audio-worker/chart.mjs';

export const LANE_COLORS = ['#ff5fa8', '#ffc94a', '#45d6ff', '#9b86ff'];
const C = {
  road: 'rgba(10, 8, 26, 0.8)',
  roadEdge: 'rgba(255,255,255,0.55)',
  divider: 'rgba(255,255,255,0.16)',
  beatBar: 'rgba(255,255,255,0.10)',
  beatBarMain: 'rgba(255,255,255,0.2)',
  judge: '#ffffff',
  chord: '#ffe08a',
  missed: 'rgba(120,112,140,0.55)',
  missFlash: '#ff5468',
  held: '#fff4c4',
};
const FAR = 1.04; // notes are drawn from just beyond the far end
// A note is a key (tile) spanning its lane, TILE_MS before and after its beat: while the key
// still covers the judgement line a tap is at least Good (gradeFor: Good ≤ 99 ms), and the
// bright line across its middle is the Perfect moment.
const TILE_MS = 99;
const TILE_WIDTH = 0.94; // share of the lane
// Notes are kept until they leave the bottom of the screen (missed notes). That depth comes from the
// layout (depthAtY of the screen bottom) and always stays before the projection's singular depth
// −1/K, where the perspective scale would become infinite and flip.
const NEAR_LIMIT = -0.14;

function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function rounded(g, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
/** Deterministic pseudo-random (LED wall, particles): same stage on every device. */
function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0) / 4294967296;
}

export function createRenderer(canvas, chart, { reduced = false } = {}) {
  const g = canvas.getContext('2d');
  let L = null,
    NEAR = -0.05,
    S = null, // stage screens
    cover = null, // the song's cover image, once loaded
    bg = null,
    low = false,
    beatIndex = 0,
    lastBeat = -Infinity;
  const beats = chart.beats || [];
  const bursts = []; // { lane, grade, wall }
  const rnd = seeded(parseInt(String(chart.audioHash || '1').slice(0, 8), 16));
  const particles = Array.from({ length: 36 }, () => ({ x: rnd(), y: rnd(), r: 0.6 + rnd() * 1.8, v: 0.02 + rnd() * 0.05, a: 0.25 + rnd() * 0.5 }));
  const shards = Array.from({ length: 14 }, () => ({ x: rnd(), y: rnd(), r: 0.012 + rnd() * 0.03, v: 0.01 + rnd() * 0.025, a: rnd() * 6.28, spin: (rnd() - 0.5) * 0.6, ph: rnd() * 6.28, c: Math.floor(rnd() * 4) }));
  const leds = Array.from({ length: 320 }, () => ({ x: rnd(), y: rnd(), c: Math.floor(rnd() * 4), a: 0.2 + rnd() * 0.6 }));

  /** Screens of the stage set, from the layout: a big LED screen behind the far end of the road, smaller tilted ones on the sides. */
  function screensOf() {
    const { w, h, cx, farY, portrait } = L;
    const top = h * 0.025,
      bottom = farY + h * (portrait ? 0.16 : 0.3),
      mw = portrait ? w * 0.84 : Math.min(w * 0.44, (bottom - top) * 1.9);
    const main = { x: cx - mw / 2, y: top, w: mw, h: bottom - top, skew: 0 };
    const side = portrait
      ? [{ x: -w * 0.05, y: h * 0.2, w: w * 0.3, skew: w * 0.035 }]
      : [{ x: w * 0.03, y: h * 0.2, w: w * 0.19, skew: w * 0.022 }];
    const sides = side.flatMap((s) => {
      const sh = s.w * 0.6;
      return [
        { ...s, h: sh },
        { x: w - s.x - s.w, y: s.y + s.skew, w: s.w, h: sh, skew: -s.skew },
      ];
    });
    return { main, sides, horizon: bottom };
  }

  /** One screen: the song's cover (or a colour field), tinted, with scanlines and a lit frame. */
  function paintScreen(b, s, alpha, tint) {
    b.save();
    b.setTransform(1, s.skew / s.w, 0, 1, s.x, s.y);
    b.fillStyle = 'rgba(6,5,16,0.92)';
    b.fillRect(-5, -5, s.w + 10, s.h + 10);
    b.beginPath();
    b.rect(0, 0, s.w, s.h);
    b.clip();
    if (cover) {
      const k = Math.max(s.w / cover.width, s.h / cover.height),
        iw = cover.width * k,
        ih = cover.height * k;
      b.globalAlpha = alpha;
      b.drawImage(cover, (s.w - iw) / 2, (s.h - ih) / 2, iw, ih);
      b.globalAlpha = 1;
    } else {
      const f = b.createLinearGradient(0, 0, s.w, s.h);
      LANE_COLORS.forEach((c, i) => f.addColorStop(i / 3, rgba(c, alpha * 0.55)));
      b.fillStyle = f;
      b.fillRect(0, 0, s.w, s.h);
    }
    const shade = b.createLinearGradient(0, 0, 0, s.h);
    shade.addColorStop(0, rgba(tint, 0.18));
    shade.addColorStop(1, 'rgba(10,6,30,0.72)');
    b.fillStyle = shade;
    b.fillRect(0, 0, s.w, s.h);
    b.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < s.h; y += 3) b.fillRect(0, y, s.w, 1);
    b.restore();
    b.save();
    b.setTransform(1, s.skew / s.w, 0, 1, s.x, s.y);
    b.strokeStyle = rgba(tint, 0.75);
    b.lineWidth = 2;
    b.shadowColor = tint;
    b.shadowBlur = 12;
    b.strokeRect(0, 0, s.w, s.h);
    b.restore();
  }

  function buildBackground() {
    const { w, h, cx } = L;
    const off = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const b = off.getContext('2d');
    S = screensOf();
    // Night sky with a warm glow behind the stage.
    const sky = b.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#0a0820');
    sky.addColorStop(0.45, '#1d1146');
    sky.addColorStop(1, '#07060f');
    b.fillStyle = sky;
    b.fillRect(0, 0, w, h);
    const glow = b.createRadialGradient(cx, S.horizon, 0, cx, S.horizon, Math.max(w, h) * 0.65);
    glow.addColorStop(0, 'rgba(255,95,168,0.22)');
    glow.addColorStop(0.45, 'rgba(155,134,255,0.12)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    b.fillStyle = glow;
    b.fillRect(0, 0, w, h);
    // LED dot wall behind the screens, fading towards the floor.
    const cell = Math.max(6, Math.round(w / 90));
    for (const d of leds) {
      const x = Math.round((d.x * w) / cell) * cell,
        y = Math.round((d.y * S.horizon) / cell) * cell;
      b.fillStyle = rgba(LANE_COLORS[d.c], d.a * 0.3 * (1 - d.y) ** 1.2);
      b.fillRect(x, y, cell * 0.5, cell * 0.5);
    }
    for (const [i, s] of S.sides.entries()) paintScreen(b, s, 0.42, LANE_COLORS[[0, 2, 3, 1][i % 4]]);
    paintScreen(b, S.main, 0.62, LANE_COLORS[3]);
    // A dark band at the top keeps the score and the pause button readable over the screens.
    const hud = b.createLinearGradient(0, 0, 0, h * 0.16);
    hud.addColorStop(0, 'rgba(7,6,15,0.7)');
    hud.addColorStop(1, 'rgba(7,6,15,0)');
    b.fillStyle = hud;
    b.fillRect(0, 0, w, h * 0.16);
    // Stage floor: a dark glossy plane with lines running to the vanishing point.
    const floor = b.createLinearGradient(0, S.horizon, 0, h);
    floor.addColorStop(0, 'rgba(36,20,80,0.95)');
    floor.addColorStop(1, '#06050d');
    b.fillStyle = floor;
    b.fillRect(0, S.horizon, w, h - S.horizon);
    // Reflection of the big screen on the floor.
    b.save();
    b.beginPath();
    b.rect(0, S.horizon, w, h - S.horizon);
    b.clip();
    b.globalAlpha = 0.16;
    b.setTransform(1, 0, 0, -0.55, 0, S.horizon * 1.55);
    b.drawImage(off, S.main.x, S.main.y, S.main.w, S.main.h, S.main.x, S.main.y, S.main.w, S.main.h);
    b.restore();
    // The reflection fades into the floor instead of ending on an edge.
    const reflH = S.main.h * 0.55,
      fade = b.createLinearGradient(0, S.horizon, 0, S.horizon + reflH);
    fade.addColorStop(0, 'rgba(34,19,76,0)');
    fade.addColorStop(1, 'rgba(30,17,68,1)');
    b.fillStyle = fade;
    b.fillRect(S.main.x - 2, S.horizon, S.main.w + 4, reflH + 1);
    b.strokeStyle = 'rgba(155,134,255,0.13)';
    b.lineWidth = 1;
    for (let k = -14; k <= 14; k++) {
      const x = cx + (k / 14) * w * 1.6;
      b.beginPath();
      b.moveTo(cx + ((x - cx) * (S.horizon - L.vy)) / (h * 1.2 - L.vy), S.horizon);
      b.lineTo(x, h * 1.2);
      b.stroke();
    }
    for (let i = 1; i <= 6; i++) {
      const y = S.horizon + (h - S.horizon) * (i / 6) ** 1.8;
      b.fillStyle = 'rgba(155,134,255,0.08)';
      b.fillRect(0, y, w, 1);
    }
    // Soft light pool under the judgement line.
    const pool = b.createRadialGradient(cx, L.judgeY, 0, cx, L.judgeY, L.half * 1.4);
    pool.addColorStop(0, 'rgba(155,134,255,0.2)');
    pool.addColorStop(1, 'rgba(0,0,0,0)');
    b.fillStyle = pool;
    b.fillRect(0, S.horizon, w, h - S.horizon);
    bg = off;
  }

  function resize(w, h) {
    L = highwayLayout(w, h);
    NEAR = Math.max(NEAR_LIMIT, depthAtY(L, L.h * 1.04));
    buildBackground();
  }

  function laneWidthAt(p) {
    return ((2 * L.half) / L.lanes) * p;
  }

  /** Road outline (trapezoid) from the far end to the bottom of the screen. */
  function road() {
    const zBottom = NEAR;
    const a = project(L, -0.5, 1),
      b = project(L, 3.5, 1),
      c = project(L, 3.5, zBottom),
      d = project(L, -0.5, zBottom);
    return [a, b, c, d];
  }

  function drawStage(t, wall) {
    g.drawImage(bg, 0, 0);
    if (low) return;
    const pulse = Math.exp(-(t - lastBeat) / 220),
      m = S.main;
    // The big screen breathes with the beat and shows a little equaliser.
    g.save();
    g.beginPath();
    g.rect(m.x, m.y, m.w, m.h);
    g.clip();
    if (pulse > 0.02) {
      g.fillStyle = `rgba(255,255,255,${0.08 * pulse})`;
      g.fillRect(m.x, m.y, m.w, m.h);
    }
    const bars = 28,
      bw = m.w / bars;
    for (let i = 0; i < bars; i++) {
      const wave = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(i * 1.7 + t / 170) * Math.sin(i * 0.6 + t / 410);
      const bh = m.h * 0.2 * (0.2 + 0.8 * wave) * (0.55 + 0.45 * pulse);
      g.fillStyle = rgba(LANE_COLORS[Math.floor((i / bars) * 4)], 0.55);
      g.fillRect(m.x + i * bw + bw * 0.18, m.y + m.h - bh, bw * 0.64, bh);
    }
    g.restore();
    // Light beams from the top corners.
    const sway = reduced ? 0 : Math.sin(wall / 2400) * 0.18;
    for (let i = 0; i < 4; i++) {
      const left = i < 2,
        ox = left ? L.w * (0.04 + i * 0.1) : L.w * (0.96 - (i - 2) * 0.1),
        ang = (left ? 0.55 : -0.55) + (left ? sway : -sway) + (i % 2 ? 0.12 : -0.08),
        len = L.h * 1.1,
        spread = 0.08;
      const grad = g.createLinearGradient(ox, 0, ox + Math.sin(ang) * len, Math.cos(ang) * len);
      grad.addColorStop(0, rgba(LANE_COLORS[i], 0.12 + pulse * 0.16));
      grad.addColorStop(1, rgba(LANE_COLORS[i], 0));
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(ox, 0);
      g.lineTo(ox + Math.sin(ang - spread) * len, Math.cos(ang - spread) * len);
      g.lineTo(ox + Math.sin(ang + spread) * len, Math.cos(ang + spread) * len);
      g.closePath();
      g.fill();
    }
    // Floating glass shards in the lane colours.
    const unit = Math.min(L.w, L.h);
    for (const s of shards) {
      const y = reduced ? s.y : (((s.y - (wall / 1000) * s.v) % 1) + 1) % 1,
        x = s.x * L.w + (reduced ? 0 : Math.sin(wall / 1900 + s.ph) * unit * 0.015),
        r = s.r * unit * (1 + pulse * 0.08),
        a = reduced ? s.a : s.a + (wall / 1000) * s.spin;
      g.save();
      g.translate(x, y * L.h);
      g.rotate(a);
      g.beginPath();
      g.moveTo(0, -r);
      g.lineTo(r * 0.87, r * 0.5);
      g.lineTo(-r * 0.87, r * 0.5);
      g.closePath();
      g.fillStyle = rgba(LANE_COLORS[s.c], 0.16 + pulse * 0.1);
      g.fill();
      g.strokeStyle = rgba(LANE_COLORS[s.c], 0.55);
      g.lineWidth = 1;
      g.stroke();
      g.restore();
    }
    if (!reduced) {
      for (const p of particles) {
        const y = ((p.y - (wall / 1000) * p.v) % 1 + 1) % 1;
        g.fillStyle = `rgba(255,255,255,${p.a * 0.5})`;
        g.beginPath();
        g.arc(p.x * L.w, y * L.h * 0.9, p.r * (L.w / 900 + 0.6), 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  function drawRoad(t, pressed, approachMs) {
    const [a, b, c, d] = road();
    g.fillStyle = C.road;
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.lineTo(c.x, c.y);
    g.lineTo(d.x, d.y);
    g.closePath();
    g.fill();
    // Pressed lanes light up along their length.
    for (const lane of pressed) {
      const p0 = project(L, lane - 0.5, 0.9),
        p1 = project(L, lane + 0.5, 0.9),
        p2 = project(L, lane + 0.5, -0.05),
        p3 = project(L, lane - 0.5, -0.05);
      const grad = g.createLinearGradient(0, p2.y, 0, p0.y);
      grad.addColorStop(0, rgba(LANE_COLORS[lane], 0.34));
      grad.addColorStop(1, rgba(LANE_COLORS[lane], 0));
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(p0.x, p0.y);
      g.lineTo(p1.x, p1.y);
      g.lineTo(p2.x, p2.y);
      g.lineTo(p3.x, p3.y);
      g.closePath();
      g.fill();
    }
    // Beat bars travel down the road with the music.
    for (let i = beatIndex; i < beats.length; i++) {
      const z = depthOf(beats[i], t, approachMs);
      if (z > 1) break;
      if (z < -0.05) continue;
      if (low && i % 2) continue;
      const l = project(L, -0.5, z),
        r = project(L, 3.5, z);
      g.fillStyle = i % 4 === 0 ? C.beatBarMain : C.beatBar;
      g.fillRect(l.x, l.y - 0.5, r.x - l.x, Math.max(1, l.p * 2));
    }
    // Lane dividers and neon edges, straight lines to the vanishing point.
    for (let k = 0; k <= 4; k++) {
      const x = k - 0.5,
        top = project(L, x, 1),
        bot = project(L, x, NEAR);
      const edge = k === 0 || k === 4;
      g.strokeStyle = edge ? rgba(LANE_COLORS[k === 0 ? 0 : 3], 0.9) : C.divider;
      g.lineWidth = edge ? Math.max(2, L.w / 380) : Math.max(1, L.w / 900);
      if (edge && !low) {
        g.shadowColor = LANE_COLORS[k === 0 ? 0 : 3];
        g.shadowBlur = 14;
      }
      g.beginPath();
      g.moveTo(top.x, top.y);
      g.lineTo(bot.x, bot.y);
      g.stroke();
      g.shadowBlur = 0;
    }
  }

  function drawReceptors(pressed, nextOff, window) {
    // The judgement bar: one lit tile per lane, joined in a glowing frame.
    const y = L.judgeY,
      lw = laneWidthAt(1),
      hh = lw * 0.17,
      zt = depthAtY(L, y - hh),
      zb = depthAtY(L, y + hh);
    const quad = (x0, x1) => [project(L, x0, zt), project(L, x1, zt), project(L, x1, zb), project(L, x0, zb)];
    const path = (q) => {
      g.beginPath();
      g.moveTo(q[0].x, q[0].y);
      for (let i = 1; i < 4; i++) g.lineTo(q[i].x, q[i].y);
      g.closePath();
    };
    path(quad(-0.5, 3.5));
    g.fillStyle = 'rgba(8,6,22,0.72)';
    g.fill();
    for (let lane = 0; lane < 4; lane++) {
      const down = pressed.has(lane),
        off = nextOff[lane];
      // A tile lights while a tap now would land in the Perfect / Good window.
      const ready = off <= window * 0.33 ? 0.4 : off <= window * 0.66 ? 0.2 : 0;
      const q = quad(lane - 0.46, lane + 0.46);
      path(q);
      const fill = g.createLinearGradient(0, q[0].y, 0, q[3].y);
      fill.addColorStop(0, rgba(LANE_COLORS[lane], down ? 0.75 : 0.12 + ready));
      fill.addColorStop(1, rgba(LANE_COLORS[lane], down ? 0.35 : 0.04 + ready / 2));
      g.fillStyle = fill;
      g.fill();
      g.lineWidth = Math.max(1.5, lw * 0.022);
      g.strokeStyle = rgba(LANE_COLORS[lane], down ? 1 : 0.6);
      g.stroke();
    }
    path(quad(-0.5, 3.5));
    g.lineWidth = Math.max(2, lw * 0.03);
    g.strokeStyle = 'rgba(226,214,255,0.9)';
    if (!low) {
      g.shadowColor = '#b9a6ff';
      g.shadowBlur = 16;
    }
    g.stroke();
    g.shadowBlur = 0;
    // The line itself, where a note must be.
    const l = project(L, -0.5, 0),
      r = project(L, 3.5, 0);
    g.fillStyle = C.judge;
    g.fillRect(l.x, y - 1, r.x - l.x, 2);
  }

  /** A key in its lane between two depths (clamped to the drawable range); null when off screen. */
  function tile(lane, zLo, zHi) {
    zLo = Math.max(NEAR, zLo);
    zHi = Math.min(FAR, zHi);
    if (zHi <= zLo) return null;
    const x0 = lane - TILE_WIDTH / 2,
      x1 = lane + TILE_WIDTH / 2,
      q = [project(L, x0, zHi), project(L, x1, zHi), project(L, x1, zLo), project(L, x0, zLo)];
    return { q, top: q[0].y, bottom: q[3].y, p: q[3].p };
  }
  function pathOf(q) {
    g.beginPath();
    g.moveTo(q[0].x, q[0].y);
    for (let i = 1; i < q.length; i++) g.lineTo(q[i].x, q[i].y);
    g.closePath();
  }
  function drawTail(n, zHead, zEnd, color, alpha) {
    // Hold body: a quad between head and end, slightly narrower than the head.
    // A slide bends with its path: the lane at each depth is the lane expected at that time.
    const steps = n.type === 'slide' ? 14 : 1,
      left = [],
      right = [];
    for (let i = 0; i <= steps; i++) {
      const z = zHead + ((zEnd - zHead) * i) / steps,
        x = n.type === 'slide' ? slideLaneAt(n, timeAtZ(z)) : n.lane;
      left.push(project(L, x - 0.36, z));
      right.push(project(L, x + 0.36, z));
    }
    g.fillStyle = rgba(color, alpha);
    g.beginPath();
    left.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    for (let i = right.length - 1; i >= 0; i--) g.lineTo(right[i].x, right[i].y);
    g.closePath();
    g.fill();
  }
  let timeAtZ = () => 0;

  function drawNotes(t, state) {
    const { notes, approachMs, run, missAt, partner, wall } = state;
    timeAtZ = (z) => t + z * approachMs;
    // Back to front: far notes first.
    let lo = 0;
    while (lo < notes.length && depthOf(notes[lo].atMs + notes[lo].durationMs, t, approachMs) < NEAR) lo++;
    let hi = lo;
    while (hi < notes.length && depthOf(notes[hi].atMs, t, approachMs) <= FAR) hi++;
    const chordsDrawn = new Set();
    for (let i = hi - 1; i >= lo; i--) {
      const n = notes[i],
        done = run.done.has(n.id),
        missed = run.missed.has(n.id),
        hold = run.holds.get(n.lane)?.note === n ? run.holds.get(n.lane) : null;
      if (done && !missed && !hold) continue;
      const zHead = Math.max(NEAR, depthOf(n.atMs, t, approachMs)),
        zEnd = Math.min(FAR, depthOf(n.atMs + n.durationMs, t, approachMs)),
        fade = Math.max(0, Math.min(1, (FAR - zHead) / 0.14)),
        flashing = missed && wall - (missAt.get(n.id) ?? -1e9) < 260,
        base = missed ? (flashing ? C.missFlash : '#78708c') : LANE_COLORS[n.lane],
        holding = hold && run.held(hold, t),
        letGo = Boolean(hold) && !holding && t > n.atMs;
      g.globalAlpha = fade * (missed ? 0.75 : 1);
      if (n.durationMs > 0) {
        const head = holding ? Math.max(0, zHead) : zHead;
        if (zEnd > head) drawTail(n, head, zEnd, letGo ? '#78708c' : n.type === 'slide' ? '#c9b8ff' : base, holding ? 0.85 : 0.5);
        if (n.type === 'slide' && zEnd <= FAR) {
          // Arrow where the slide ends.
          const e = project(L, n.toLane, zEnd),
            k = laneWidthAt(e.p) * 0.18,
            dir = Math.sign(n.toLane - n.lane);
          g.fillStyle = '#fff';
          g.beginPath();
          g.moveTo(e.x + dir * k, e.y);
          g.lineTo(e.x - dir * k * 0.6, e.y - k * 0.7);
          g.lineTo(e.x - dir * k * 0.6, e.y + k * 0.7);
          g.fill();
        }
      }
      const headLane = n.type === 'slide' && holding ? slideLaneAt(n, t) : n.lane;
      const at = holding ? t : n.atMs,
        k = tile(headLane, depthOf(at - TILE_MS, t, approachMs), depthOf(at + TILE_MS, t, approachMs));
      if (!k) {
        g.globalAlpha = 1;
        continue;
      }
      const group = partner.get(n.id);
      if (group && !missed && !chordsDrawn.has(n.atMs)) {
        // Keys of one beat are joined by a gold bar at the Perfect line.
        chordsDrawn.add(n.atMs);
        const lanes = group.map((x) => x.lane),
          a = project(L, Math.min(...lanes), zHead),
          b = project(L, Math.max(...lanes), zHead),
          th = Math.max(3, laneWidthAt(a.p) * 0.06);
        g.fillStyle = rgba(C.chord, 0.8);
        g.fillRect(a.x, a.y - th / 2, b.x - a.x, th);
      }
      // The key: lane colour, brighter towards its lower edge (the side that meets the line).
      const lit = holding || run.waiting(n.id);
      pathOf(k.q);
      const body = g.createLinearGradient(0, k.top, 0, k.bottom);
      body.addColorStop(0, rgba(missed ? '#3a3448' : base, missed ? 0.8 : 0.62));
      body.addColorStop(1, missed ? base : lit ? C.held : base);
      g.fillStyle = body;
      if (!low && !missed) {
        g.shadowColor = base;
        g.shadowBlur = 12 * k.p;
      }
      g.fill();
      g.shadowBlur = 0;
      g.lineWidth = Math.max(1, laneWidthAt(k.p) * (group && !missed ? 0.05 : 0.025));
      g.strokeStyle = group && !missed ? C.chord : rgba('#ffffff', missed ? 0.25 : 0.7);
      g.stroke();
      if (!missed) {
        // Perfect line across the middle of the key.
        const m0 = project(L, headLane - TILE_WIDTH / 2, holding ? 0 : zHead),
          m1 = project(L, headLane + TILE_WIDTH / 2, holding ? 0 : zHead);
        g.fillStyle = 'rgba(255,255,255,0.95)';
        g.fillRect(m0.x, m0.y - Math.max(1, m0.p * 1.5), m1.x - m0.x, Math.max(2, m0.p * 3));
      }
      if (n.type === 'rapid' && !missed) {
        // Stream keys carry two chevrons.
        const c = project(L, headLane, zHead),
          u = laneWidthAt(c.p) * 0.16;
        g.strokeStyle = 'rgba(10,8,26,.85)';
        g.lineWidth = Math.max(1.2, u * 0.35);
        for (const dy of [-0.9, 0.9]) {
          const y = c.y + dy * Math.min(u, (k.bottom - k.top) * 0.22);
          g.beginPath();
          g.moveTo(c.x - u * 1.4, y + u * 0.45);
          g.lineTo(c.x, y - u * 0.45);
          g.lineTo(c.x + u * 1.4, y + u * 0.45);
          g.stroke();
        }
      }
      g.globalAlpha = 1;
    }
  }

  function drawBursts(wall) {
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i],
        age = (wall - b.wall) / (reduced ? 260 : 420);
      if (age >= 1) {
        bursts.splice(i, 1);
        continue;
      }
      const c = project(L, b.lane, 0),
        lw = laneWidthAt(1),
        color = b.grade === 'Perfect' ? '#fff3b0' : b.grade === 'Good' ? '#7ff0c0' : b.grade === 'Bad' ? '#ffab5c' : b.grade === 'Wrong' ? '#ff5468' : '#ff5468';
      g.globalAlpha = 1 - age;
      g.strokeStyle = color;
      g.lineWidth = Math.max(2, lw * 0.05) * (1 - age);
      g.beginPath();
      g.ellipse(c.x, c.y, lw * (0.3 + age * 0.55), lw * (0.12 + age * 0.22), 0, 0, Math.PI * 2);
      g.stroke();
      if (!low && !reduced && (b.grade === 'Perfect' || b.grade === 'Good')) {
        for (let k = 0; k < 8; k++) {
          const ang = (k / 8) * Math.PI * 2 + b.lane,
            d0 = lw * (0.2 + age * 0.5),
            d1 = d0 + lw * 0.16;
          g.beginPath();
          g.moveTo(c.x + Math.cos(ang) * d0, c.y + Math.sin(ang) * d0 * 0.45);
          g.lineTo(c.x + Math.cos(ang) * d1, c.y + Math.sin(ang) * d1 * 0.45);
          g.stroke();
        }
      }
      g.globalAlpha = 1;
    }
  }

  return {
    resize,
    get layout() {
      return L;
    },
    setLow(v) {
      low = Boolean(v);
    },
    /** The song's cover, shown on the stage screens (the stage works without it). */
    setCover(img) {
      cover = img;
      if (L) buildBackground();
    },
    burst(lane, grade, wall) {
      bursts.push({ lane, grade, wall });
      if (bursts.length > 24) bursts.shift();
    },
    clearBursts() {
      bursts.length = 0;
    },
    draw(t, state) {
      if (!L) return;
      while (beatIndex < beats.length && beats[beatIndex] <= t) lastBeat = beats[beatIndex++];
      while (beatIndex > 0 && beats[beatIndex - 1] > t) beatIndex--; // rewound (resume pre-roll)
      const wall = state.wall;
      g.setTransform(1, 0, 0, 1, 0, 0);
      drawStage(t, wall);
      drawRoad(t, state.pressed, state.approachMs);
      drawReceptors(state.pressed, state.nextOff, state.window);
      drawNotes(t, state);
      drawBursts(wall);
    },
  };
}

export { scaleAt };
