// Canvas renderer of the 2.5D highway and the music stage around it.
// Everything is drawn from the time it is given (the audio clock), so the
// picture is the same at 30, 60 or 120 frames per second.
// The stage is a fans' concert for Thơm, not a neon club: an LED wall that pulses with the music
// and cheers the player's combo, Thơm's photos on the two upright side screens, warm follow-spots, a crowd waving lightsticks with the beat and
// two hand-lettered banners. No glows (DESIGN.md: no casino or neon cues).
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

// Lightstick and banner colours: the notebook's highlighter yellow and lilac, the hub's own.
const STICKS = ['#ffe45c', '#cdb0ff', '#ffe45c', '#ff9ec7'];
const BANNERS = ['Chú Thơm ơi!', 'Quách Văn Thơm'];
// The LED wall cheers these combos (then every 100): [left band, right band].
const CHEER_MS = 1800;
function cheerFor(before, now) {
  if (now <= before) return null;
  for (const m of [25, 50]) if (before < m && now >= m) return ['Combo', m + '!'];
  const hundred = Math.floor(now / 100) * 100;
  return hundred >= 100 && before < hundred ? ['Bùng nổ!', String(hundred)] : null;
}

/** Draws img to fill a w×h box (cropped), anchored at fy (0 top … 1 bottom) vertically. */
function fill(b, img, w, h, fy = 0.5) {
  const k = Math.max(w / img.width, h / img.height),
    iw = img.width * k,
    ih = img.height * k;
  b.drawImage(img, (w - iw) / 2, (h - ih) * fy, iw, ih);
}
/** Draws img whole inside a w×h box, centred. */
function fit(b, img, w, h) {
  const k = Math.min(w / img.width, h / img.height),
    iw = img.width * k,
    ih = img.height * k;
  b.drawImage(img, (w - iw) / 2, (h - ih) / 2, iw, ih);
}

/**
 * keys: letters drawn under the lanes (keyboard players), or null on touch screens.
 */
export function createRenderer(canvas, chart, { reduced = false, keys = null } = {}) {
  const g = canvas.getContext('2d');
  let L = null,
    NEAR = -0.05,
    S = null, // stage screens
    cover = null, // the song's cover image, once loaded
    crowd = [], // lightsticks, from the layout
    cheer = null, // { text: [left, right], at: wall ms } while the LED wall cheers a combo
    lastCombo = 0,
    bg = null,
    banners = [], // [x, y, width, text, tilt] of the fan banners, from the layout
    low = false,
    beatIndex = 0,
    lastBeat = -Infinity;
  const beats = chart.beats || [];
  const bursts = []; // { lane, grade, wall }
  const rnd = seeded(parseInt(String(chart.audioHash || '1').slice(0, 8), 16));
  const particles = Array.from({ length: 36 }, () => ({ x: rnd(), y: rnd(), r: 0.6 + rnd() * 1.8, v: 0.02 + rnd() * 0.05, a: 0.25 + rnd() * 0.5 }));
  const fans = Array.from({ length: 120 }, () => ({ x: rnd(), y: rnd(), c: Math.floor(rnd() * STICKS.length), ph: rnd() * 6.28, len: 0.7 + rnd() * 0.5 }));
  const leds = Array.from({ length: 320 }, () => ({ x: rnd(), y: rnd(), c: Math.floor(rnd() * 4), a: 0.2 + rnd() * 0.6 }));

  /** Screens of the stage set, from the layout: a big LED screen behind the far end of the road, smaller tilted ones on the sides. */
  function screensOf() {
    const { w, h, cx, farY, portrait } = L;
    const top = h * 0.025,
      bottom = farY + h * (portrait ? 0.16 : 0.3),
      mw = portrait ? w * 0.84 : Math.min(w * 0.5, (bottom - top) * 2.4);
    const main = { x: cx - mw / 2, y: top, w: mw, h: bottom - top, skew: 0 };
    // Side screens stand upright and face the player (3:4, the photos' own shape), wholly in view:
    // below the score and buttons (about 118 CSS px), clear of the road. On a short landscape
    // phone they reach further down (the banners go under them) so Thơm is big enough to see.
    // The photos themselves are <img> elements over the canvas (HighwayStage), sharp at any DPR.
    const s = portrait ? { x: w * 0.02, w: w * 0.26 } : { x: w * 0.03, w: w * 0.2 },
      dpr = canvas.width / (canvas.clientWidth || canvas.width),
      short = h / dpr < 520,
      high = Math.max(top, 118 * dpr),
      low = h * (short && !portrait ? 0.74 : 0.57),
      beside = besideRoad(low)[0] - s.x - w * 0.02;
    let sh = low - high,
      sw = Math.min(sh * 0.75, s.w, beside);
    sh = sw / 0.75;
    const y = high + (low - high - sh) / 2;
    const sides =
      sw < 40
        ? []
        : [
            { x: s.x, y, w: sw, h: sh, skew: 0 },
            { x: w - s.x - sw, y, w: sw, h: sh, skew: 0 },
          ];
    return { main, sides, horizon: bottom };
  }

  /**
   * One screen: the photo is always shown whole (never cropped: no face cut off), in the middle
   * of the screen over a dimmed backdrop (the song's cover on the big screen, the same photo on a side one).
   * clear: the photo at full brightness, no night tint or LED rows (the side screens).
   * Without images: a colour field.
   */
  function paintScreen(b, s, { photo = null, backdrop = null, clear = false, field = true, alpha = 0.6, tint = LANE_COLORS[3] }) {
    b.save();
    b.setTransform(1, s.skew / s.w, 0, 1, s.x, s.y);
    b.fillStyle = '#0b0918';
    b.fillRect(-4, -4, s.w + 8, s.h + 8);
    b.beginPath();
    b.rect(0, 0, s.w, s.h);
    b.clip();
    b.imageSmoothingEnabled = true;
    b.imageSmoothingQuality = 'high';
    if (backdrop) {
      b.globalAlpha = clear ? 0.3 : alpha * 0.45;
      fill(b, backdrop, s.w, s.h);
      b.globalAlpha = 1;
    }
    if (photo) {
      b.globalAlpha = clear ? 1 : Math.min(1, alpha + 0.3);
      fit(b, photo, s.w, s.h);
      b.globalAlpha = 1;
    } else if (!backdrop && field) {
      const f = b.createLinearGradient(0, 0, s.w, s.h);
      LANE_COLORS.forEach((c, i) => f.addColorStop(i / 3, rgba(c, alpha * 0.55)));
      b.fillStyle = f;
      b.fillRect(0, 0, s.w, s.h);
    }
    // Night tint towards the bottom and the fine LED rows of a stage screen; a clear screen shows its photo as it is.
    if (clear) {
      b.restore();
      return frame(b, s, tint);
    }
    const shade = b.createLinearGradient(0, 0, 0, s.h);
    shade.addColorStop(0, 'rgba(10,6,30,0)');
    shade.addColorStop(1, 'rgba(10,6,30,0.55)');
    b.fillStyle = shade;
    b.fillRect(0, 0, s.w, s.h);
    b.fillStyle = 'rgba(0,0,0,0.16)';
    for (let y = 0; y < s.h; y += 3) b.fillRect(0, y, s.w, 1);
    b.restore();
    frame(b, s, tint);
  }
  /** The screen's metal frame (no glow). */
  function frame(b, s, tint) {
    b.save();
    b.setTransform(1, s.skew / s.w, 0, 1, s.x, s.y);
    b.strokeStyle = rgba(tint, 0.6);
    b.lineWidth = 2;
    b.strokeRect(0, 0, s.w, s.h);
    b.restore();
  }

  /** A fan banner: a sheet of paper lettered by hand, held up over the crowd. */
  function paintBanner(b, x, y, w, text, tilt) {
    const h = w * 0.34;
    b.save();
    b.translate(x + w / 2, y + h / 2);
    b.rotate(tilt);
    b.fillStyle = 'rgba(0,0,0,0.35)';
    b.fillRect(-w / 2 + 2, -h / 2 + 5, w, h);
    b.fillStyle = '#fafaf6';
    b.fillRect(-w / 2, -h / 2, w, h);
    // Two poles.
    b.fillStyle = '#2a2240';
    b.fillRect(-w / 2 + w * 0.08, h / 2, Math.max(2, w * 0.02), h * 0.9);
    b.fillRect(w / 2 - w * 0.1, h / 2, Math.max(2, w * 0.02), h * 0.9);
    // Highlighter stroke under the words, then the words in ink.
    let size = h * 0.5;
    b.font = `700 ${size}px "Playpen Sans", "Be Vietnam Pro", cursive`;
    const tw = Math.min(b.measureText(text).width, w * 0.86);
    if (b.measureText(text).width > w * 0.86) {
      size *= (w * 0.86) / b.measureText(text).width;
      b.font = `700 ${size}px "Playpen Sans", "Be Vietnam Pro", cursive`;
    }
    b.fillStyle = 'rgba(255,228,92,0.85)';
    b.fillRect(-tw / 2, size * 0.12, tw, size * 0.34);
    b.fillStyle = '#3a2f96';
    b.textAlign = 'center';
    b.textBaseline = 'middle';
    b.fillText(text, 0, 0, w * 0.9);
    b.restore();
  }

  /** Free floor beside the road at height y: [left end, right start] in pixels. */
  function besideRoad(y) {
    const z = Math.max(NEAR, depthAtY(L, y));
    return [project(L, -0.5, z).x, project(L, 3.5, z).x];
  }

  /** The crowd stands on the floor beside the road, lower rows nearer (bigger). */
  function layoutCrowd() {
    const { w, h } = L,
      top = h * 0.72,
      unit = Math.min(w, h);
    crowd = [];
    for (const f of fans) {
      const y = top + f.y * (h * 1.02 - top),
        near = (y - top) / (h - top),
        [left, right] = besideRoad(y),
        margin = unit * 0.03,
        x = f.x * w;
      if (x > left - margin && x < right + margin) continue;
      if (S.sides.some((s) => x > s.x - margin && x < s.x + s.w + margin && y - unit * 0.12 < s.y + s.h)) continue;
      crowd.push({ ...f, px: x, py: y, s: unit * (0.05 + near * 0.05) });
    }
    crowd.sort((a, b) => a.py - b.py);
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
    // The big screen: Thơm over the dimmed cover.
    // The big screen is an LED wall (lit every frame by drawWall); the road runs in front of its middle.
    paintScreen(b, S.main, { field: false, tint: '#ffe45c' });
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
    // Warm light pool of the follow-spot on the road.
    const pool = b.createRadialGradient(cx, L.judgeY, 0, cx, L.judgeY, L.half * 1.4);
    pool.addColorStop(0, 'rgba(255,228,170,0.14)');
    pool.addColorStop(1, 'rgba(0,0,0,0)');
    b.fillStyle = pool;
    b.fillRect(0, S.horizon, w, h - S.horizon);
    // Two fan banners over the crowd, under the side screens, where the floor beside the road has room.
    banners = [];
    const unit = Math.min(w, h),
      dpr = canvas.width / (canvas.clientWidth || canvas.width),
      by = Math.max(h * 0.6, ...S.sides.map((s) => s.y + s.h + 10 * dpr));
    for (const [side, text] of BANNERS.entries()) {
      const [left, right] = besideRoad(by + unit * 0.12),
        room = side ? w - right : left,
        bw = Math.min(room * 0.78, unit * 0.34, (h * 0.97 - by) / 0.34);
      if (bw < 72) continue;
      const bx = side ? right + (room - bw) / 2 : (room - bw) / 2;
      banners.push([bx, by, bw, text, side ? 0.05 : -0.06]);
    }
    // Without the crowd (low graphics) the banners go into the background; else they are held up
    // in front of the fans, every frame.
    if (low) for (const x of banners) paintBanner(b, ...x);
    bg = off;
  }

  function resize(w, h) {
    L = highwayLayout(w, h);
    NEAR = Math.max(NEAR_LIMIT, depthAtY(L, L.h * 1.04));
    buildBackground();
    layoutCrowd();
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
    const pulse = Math.exp(-(t - lastBeat) / 220);
    drawWall(t, wall, pulse);
    // Two warm follow-spots from the rig, crossing on the big screen.
    const sway = reduced ? 0 : Math.sin(wall / 2600) * 0.08;
    for (let i = 0; i < 2; i++) {
      const ox = L.w * (i ? 0.9 : 0.1),
        ang = (i ? -0.62 : 0.62) + (i ? -sway : sway),
        len = L.h * 1.1,
        spread = 0.07;
      const grad = g.createLinearGradient(ox, 0, ox + Math.sin(ang) * len, Math.cos(ang) * len);
      grad.addColorStop(0, `rgba(255,236,190,${0.1 + pulse * 0.08})`);
      grad.addColorStop(1, 'rgba(255,236,190,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(ox, 0);
      g.lineTo(ox + Math.sin(ang - spread) * len, Math.cos(ang - spread) * len);
      g.lineTo(ox + Math.sin(ang + spread) * len, Math.cos(ang + spread) * len);
      g.closePath();
      g.fill();
    }
    if (!reduced) {
      for (const p of particles) {
        const y = ((p.y - (wall / 1000) * p.v) % 1 + 1) % 1;
        g.fillStyle = `rgba(255,255,255,${p.a * 0.35})`;
        g.beginPath();
        g.arc(p.x * L.w, y * L.h * 0.6, p.r * (L.w / 900 + 0.6), 0, Math.PI * 2);
        g.fill();
      }
    }
    drawCrowd(t, pulse);
    for (const x of banners) paintBanner(g, ...x);
  }

  /**
   * The big LED wall: a grid of lamps lit by a ring that spreads from the middle on every beat,
   * a slow sweep between beats, a tall equaliser along the bottom and, at a combo milestone, a cheer
   * in the two bands the road leaves free ("Combo" on the left, "50!" on the right).
   */
  function drawWall(t, wall, pulse) {
    const m = S.main,
      cell = Math.max(6, m.h / 13),
      cols = Math.ceil(m.w / cell),
      rows = Math.ceil(m.h / cell),
      since = Math.max(0, t - lastBeat),
      ring = reduced ? -1 : since / 60; // ring radius in lamps, growing after each beat
    g.save();
    g.beginPath();
    g.rect(m.x, m.y, m.w, m.h);
    g.clip();
    // Behind the road the wall stays dark, so the far notes never sit on a lit lamp.
    const behindRoad = (x0, x1, y) => {
      if (y < L.farY - cell) return false;
      const [l, r] = besideRoad(Math.max(y, L.farY + 1));
      return x1 > l - cell && x0 < r + cell;
    };
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const dx = c - cols / 2,
          dy = (r - rows / 2) * 1.4,
          d = Math.sqrt(dx * dx + dy * dy),
          onRing = ring >= 0 ? Math.max(0, 1 - Math.abs(d - ring) / 1.6) * Math.exp(-since / 520) : 0,
          sweep = reduced ? 0.12 : 0.1 + 0.1 * Math.sin(c * 0.45 - t / 260 + r * 0.2),
          lamp = Math.min(0.9, sweep + onRing * 0.75 + pulse * 0.08),
          x = m.x + c * cell,
          a = behindRoad(x, x + cell, m.y + (r + 1) * cell) ? lamp * 0.18 : lamp;
        g.fillStyle = rgba(STICKS[(c + r) % 2 ? 1 : 0], a);
        g.fillRect(m.x + c * cell + cell * 0.18, m.y + r * cell + cell * 0.18, cell * 0.64, cell * 0.64);
      }
    // Equaliser along the bottom of the wall.
    const bars = 32,
      bw = m.w / bars;
    for (let i = 0; i < bars; i++) {
      const wave = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(i * 1.7 + t / 170) * Math.sin(i * 0.6 + t / 410);
      const bh = m.h * 0.34 * (0.2 + 0.8 * wave) * (0.5 + 0.5 * pulse);
      const x = m.x + i * bw;
      g.fillStyle = rgba(LANE_COLORS[Math.floor((i / bars) * 4)], behindRoad(x, x + bw, m.y + m.h) ? 0.12 : 0.7);
      g.fillRect(x + bw * 0.15, m.y + m.h - bh, bw * 0.7, bh);
    }
    // The combo, in the bands either side of the road: always while it runs (2 or more), and a
    // big yellow cheer at a milestone. Left band starts clear of the score and rank gauge.
    const cheering = cheer && wall - cheer.at < CHEER_MS;
    if (cheering || lastCombo >= 2) {
      const age = cheering ? (wall - cheer.at) / CHEER_MS : 1,
        fade = cheering ? Math.min(1, age * 8, Math.max(0.55, (1 - age) * 5)) : 0.55,
        text = cheering ? cheer.text : ['Combo', String(lastCombo)],
        cssW = canvas.clientWidth || L.w,
        hudRight = (60 + Math.min(200, Math.max(110, 0.26 * cssW))) * (L.w / cssW),
        y = m.y + m.h * 0.45,
        [roadL, roadR] = besideRoad(Math.max(y, L.farY + 1)),
        bands = [
          [Math.max(m.x, hudRight), roadL],
          [roadR, m.x + m.w],
        ];
      g.globalAlpha = fade;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      text.forEach((text, k) => {
        const [a, b] = bands[k],
          room = (b - a) * 0.86;
        if (room < 18) return;
        let size = m.h * (k ? (cheering ? 0.42 : 0.34) : cheering ? 0.26 : 0.2);
        g.font = `700 ${size}px "Playpen Sans", "Be Vietnam Pro", cursive`;
        const tw = g.measureText(text).width;
        if (tw > room) size *= room / tw;
        g.font = `700 ${size}px "Playpen Sans", "Be Vietnam Pro", cursive`;
        const pop = reduced || !cheering ? 1 : 1 + 0.12 * Math.max(0, 1 - age * 6);
        g.save();
        g.translate((a + b) / 2, y);
        g.scale(pop, pop);
        g.fillStyle = 'rgba(0,0,0,0.6)';
        g.fillText(text, 0, size * 0.06);
        g.fillStyle = k && cheering ? '#ffe45c' : '#fafaf6';
        g.fillText(text, 0, 0);
        g.restore();
      });
      g.globalAlpha = 1;
    }
    g.restore();
  }

  /** Fans beside the road: a head and a raised lightstick each, waving on the beat. */
  function drawCrowd(t, pulse) {
    for (const f of crowd) {
      const s = f.s,
        // Each fan waves at the song's tempo, a little out of step with the next one.
        wave = reduced ? 0 : Math.sin(t / 260 + f.ph) * 0.35 + pulse * 0.15,
        hx = f.px,
        hy = f.py;
      g.fillStyle = '#120d26';
      g.beginPath();
      g.arc(hx, hy, s * 0.32, 0, Math.PI * 2);
      g.fill();
      g.fillRect(hx - s * 0.45, hy + s * 0.22, s * 0.9, s);
      const len = s * f.len,
        bx = hx + s * 0.3,
        by = hy - s * 0.05,
        tx = bx + Math.sin(wave) * len,
        ty = by - Math.cos(wave) * len;
      g.strokeStyle = '#3a3157';
      g.lineWidth = Math.max(1.5, s * 0.07);
      g.beginPath();
      g.moveTo(bx, by);
      g.lineTo(tx, ty);
      g.stroke();
      g.fillStyle = STICKS[f.c];
      g.globalAlpha = 0.75 + pulse * 0.25;
      g.beginPath();
      g.arc(tx, ty, s * 0.17, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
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
      g.beginPath();
      g.moveTo(top.x, top.y);
      g.lineTo(bot.x, bot.y);
      g.stroke();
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
    g.stroke();
    // The line itself, where a note must be.
    const l = project(L, -0.5, 0),
      r = project(L, 3.5, 0);
    g.fillStyle = C.judge;
    g.fillRect(l.x, y - 1, r.x - l.x, 2);
    // Keyboard players: the key of each lane, under its tile.
    if (keys) {
      const size = Math.max(12, Math.round(lw * 0.12));
      g.font = `700 ${size}px "Be Vietnam Pro", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'top';
      for (let lane = 0; lane < 4; lane++) {
        const p = project(L, lane, zb);
        g.fillStyle = pressed.has(lane) ? '#ffffff' : 'rgba(246,242,255,0.78)';
        g.fillText(keys[lane], p.x, p.y + size * 0.35);
      }
    }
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
      g.fill();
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
      const was = low;
      low = Boolean(v);
      if (L && was !== low) buildBackground(); // the banners move between the background and the frame
    },
    /** The song's cover, shown on the stage screens (the stage works without it). */
    setCover(img) {
      cover = img;
      if (L) buildBackground();
    },
    /** The side screens in canvas pixels: { x, y, w, h } each (HighwayStage puts Thơm's photos there). */
    get sides() {
      return S?.sides || [];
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
      const wall = state.wall,
        combo = state.run?.combo ?? 0,
        cheered = cheerFor(lastCombo, combo);
      if (cheered) cheer = { text: cheered, at: wall };
      lastCombo = combo;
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
