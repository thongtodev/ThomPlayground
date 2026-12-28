// Canvas renderer of the 2.5D highway and the music stage around it.
// Everything is drawn from the time it is given (the audio clock), so the
// picture is the same at 30, 60 or 120 frames per second.
// The stage is a fans' concert for Thơm, not a neon club: an LED wall that pulses with the music
// and cheers the player's combo, Thơm's photos on the two upright side screens, warm follow-spots, a crowd waving lightsticks with the beat and
// two hand-lettered banners. No glows (DESIGN.md: no casino or neon cues).
import { highwayLayout, project, scaleAt, depthOf, depthAtY } from './perspective.js';
import { slideLaneAt } from '../../../audio-worker/chart.mjs';
import { COUNT_MS } from './config.js';

// The notebook's highlighters: pink, yellow, blue, lilac (solid, never glowing).
export const LANE_COLORS = ['#ff9ec7', '#ffe45c', '#8fd0ff', '#cdb0ff'];
const C = {
  road: 'rgba(10, 8, 26, 0.8)',
  roadEdge: 'rgba(255,255,255,0.55)',
  divider: 'rgba(255,255,255,0.16)',
  beatBar: 'rgba(255,255,255,0.10)',
  beatBarMain: 'rgba(255,255,255,0.2)',
  judge: '#ffffff',
  chord: '#ffe08a',
  missed: 'rgba(120,112,140,0.55)',
  missFlash: '#ffb877',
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
// Confetti from two cannons in the top corners, at a combo milestone and at the bow. It is drawn on
// its own layer (fx) above Thơm's photos, and falls beside the road, never over the notes.
const CONFETTI = ['#ffe45c', '#ff9ec7', '#8fd0ff', '#a6ec8a', '#cdb0ff'];
const CONFETTI_MS = 2000;
// Fever: the stage turns pink (the highlighter pink of the Fever bar), with yellow.
const FEVER_PINK = '#ff9ec7';
const FEVER_LAMPS = [FEVER_PINK, '#ffe45c'];
const mixRgb = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
// The crowd's countdown on the wall (before the song and after a pause): [left band, right band].
const COUNT = [
  ['Hô cùng nào!', '3…'],
  ['Hô cùng nào!', '2…'],
  ['Hô cùng nào!', '1…'],
  ['Chú Thơm', 'ơi!'],
];
// Fanchant: the crowd shouts one word per heart key hit.
const SHOUT = [
  ['Hô nào:', 'Quách!'],
  ['Quách…', 'Văn!'],
  ['Quách Văn', 'Thơm!'],
];
const HEART = '#ffffff'; // a white paper heart with an ink line: clear on every lane colour
const INK = '#3a2f96';
// The special stages dress their keys (drawNotes → dress). A plain key and a special one (a key of
// a chord, or the head of a hold or slide) look different:
//   Christmas: an ice key with a snowflake / a green gift with a red ribbon and bow;
//   Tết: a red lì xì with a gold frame and a hoa mai / a bánh chưng tied with bamboo strings;
//   outdoor: a concert ticket in the lane colour (a stub, a perforation, a star).
// Body colours [far end, near end, near end while held] (none: the lane colour).
const KEY_BODY = {
  christmas: [
    ['rgba(142,200,240,0.82)', 'rgba(214,240,255,0.95)', '#ffffff'], // ice (clear, pale)
    ['#1b6e3c', '#2fae63', '#7fdc9f'], // gift
  ],
  tet: [
    ['#a3101f', '#e0303b', '#ff6a5c'], // lì xì
    ['#24602a', '#4c9a3c', '#8bd07a'], // bánh chưng
  ],
};
const GOLD = '#ffd34d';
const RIBBON_RED = '#d42a3a';
const RIBBON_DARK = '#8e1424';
const RIBBON_LIGHT = '#ff6b78';
const ICE_INK = '#2b6cb0'; // the snowflake and the Perfect line on a pale ice key
const STRING = '#efe2b8'; // the bamboo strings of a bánh chưng
// The seasonal stages (stages.js): sky colours, then each draws its own decorations.
const SKIES = {
  concert: ['#0a0820', '#1d1146', '#07060f', 'rgba(255,95,168,0.22)', 'rgba(155,134,255,0.12)'],
  outdoor: ['#141038', '#4a2f6e', '#0c0a1a', 'rgba(255,150,96,0.55)', 'rgba(255,190,140,0.18)'],
  christmas: ['#06122c', '#14305a', '#05080f', 'rgba(140,200,255,0.2)', 'rgba(255,255,255,0.08)'],
  tet: ['#2a0610', '#5c1020', '#120409', 'rgba(255,190,60,0.26)', 'rgba(255,90,70,0.14)'],
};
/** The wall's cheer when the combo passes 25, 50, 75, then every 100 (the mascots jump with it). */
// The seasonal stages' pictures (public/note-highway/stages/): loaded once, drawn once they arrive.
const ART = {
  outdoor: ['outdoor-skyline', 'outdoor-truss', 'outdoor-string-lights', 'outdoor-speaker'],
  christmas: ['christmas-ornaments', 'christmas-tree'],
  tet: ['tet-peach-branch', 'tet-firecrackers', 'tet-banh-chung'],
};
const artCache = new Map();
function artImage(name) {
  if (!artCache.has(name)) {
    const img = new Image();
    img.src = '/note-highway/stages/' + name + '.webp';
    artCache.set(name, img.decode().then(() => img));
  }
  return artCache.get(name);
}
// The stage floor's colour (r, g, b) at the foot of the wall, per stage.
const FLOORS = { concert: [36, 20, 80], outdoor: [52, 30, 58], christmas: [18, 40, 70], tet: [72, 16, 28] };
const surface = (w, h) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));

export function cheerFor(before, now) {
  if (now <= before) return null;
  for (const m of [25, 50, 75]) if (before < m && now >= m) return ['Combo', m + '!'];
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

/** A heart: centre (x, y), width w, height h (the path only). */
function heartPath(g, x, y, w, h) {
  g.beginPath();
  g.moveTo(x, y + h * 0.5);
  g.bezierCurveTo(x - w * 0.62, y + h * 0.02, x - w * 0.5, y - h * 0.62, x, y - h * 0.24);
  g.bezierCurveTo(x + w * 0.5, y - h * 0.62, x + w * 0.62, y + h * 0.02, x, y + h * 0.5);
  g.closePath();
}

/**
 * keys: letters drawn under the lanes (keyboard players), or null on touch screens.
 * theme: the stage (stages.js): concert, outdoor, christmas or tet.
 */
export function createRenderer(canvas, chart, { reduced = false, keys = null, theme = 'concert' } = {}) {
  if (!SKIES[theme]) theme = 'concert';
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
    curtain = null, // { rank, at: wall ms } once the song is over: the stage takes its bow
    shout = null, // { text, at: wall ms } while the crowd shouts the fanchant
    lastFevers = 0,
    lastSaves = 0,
    fever = 0, // 0..1: how far the stage has turned pink for Fever (eased in and out)
    lastWall = 0,
    seenChant = null,
    count = null, // { text, age } during the countdown
    deco = null, // the stage's decorations, drawn over the LED wall (string lights, garlands, peach branches)
    art = {}, // the stage's pictures, by name, once loaded
    confetti = [], // pieces in flight: { x, y, vx, vy, spin, c, at }
    fxDirty = false, // the fx layer still shows confetti and must be cleared
    low = false,
    hud = null, // the HTML score panel over the canvas, in CSS px: { right, bottom } (HighwayStage measures it)
    beatIndex = 0,
    lastBeat = -Infinity;
  const beats = chart.beats || [];
  if (typeof Image !== 'undefined')
    for (const name of ART[theme] || [])
      artImage(name)
        .then((img) => {
          art[name] = img;
          if (L) buildBackground();
        })
        .catch(() => {});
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
    const dpr = canvas.width / (canvas.clientWidth || canvas.width),
      // (30 CSS px at the edge: room for the Fever bar on the right, HighwayStage)
      s = portrait ? { x: Math.max(w * 0.02, 30 * dpr), w: w * 0.26 } : { x: Math.max(w * 0.03, 30 * dpr), w: w * 0.2 },
      short = h / dpr < 520,
      high = Math.max(top, (hud ? hud.bottom + 10 : 118) * dpr),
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
    // Night sky, warmer towards the stage (a flat band, no glow).
    const [top, mid, foot, warm, cool] = SKIES[theme],
      sky = b.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, top);
    sky.addColorStop(0.45, mid);
    sky.addColorStop(1, foot);
    b.fillStyle = sky;
    b.fillRect(0, 0, w, h);
    const band = b.createLinearGradient(0, S.horizon * 0.35, 0, S.horizon);
    band.addColorStop(0, 'rgba(0,0,0,0)');
    band.addColorStop(0.6, cool);
    band.addColorStop(1, warm);
    b.fillStyle = band;
    b.fillRect(0, 0, w, S.horizon);
    // LED dot wall behind the screens, fading towards the floor.
    const cell = Math.max(6, Math.round(w / 90));
    for (const d of leds) {
      const x = Math.round((d.x * w) / cell) * cell,
        y = Math.round((d.y * S.horizon) / cell) * cell;
      b.fillStyle = rgba(LANE_COLORS[d.c], d.a * 0.3 * (1 - d.y) ** 1.2);
      b.fillRect(x, y, cell * 0.5, cell * 0.5);
    }
    paintBackdrop(b);
    // The big screen is an LED wall (lit every frame by drawWall); the road runs in front of its middle.
    paintScreen(b, S.main, { field: false, tint: '#ffe45c' });
    // Low graphics draws no wall every frame: its lamps stand still, dimly lit, in the background.
    if (low) {
      const m = S.main,
        cell = Math.max(6, m.h / 13);
      for (let y = m.y; y < m.y + m.h - cell * 0.5; y += cell)
        for (let x = m.x; x < m.x + m.w - cell * 0.5; x += cell) {
          const k = Math.round((x - m.x) / cell) + Math.round((y - m.y) / cell);
          b.fillStyle = rgba(STICKS[k % 2], wallBehindRoad(cell, x, x + cell, y + cell) ? 0.03 : 0.16);
          b.fillRect(x + cell * 0.18, y + cell * 0.18, cell * 0.64, cell * 0.64);
        }
    }
    // A dark band at the top keeps the score and the pause button readable over the screens.
    const hud = b.createLinearGradient(0, 0, 0, h * 0.16);
    hud.addColorStop(0, 'rgba(7,6,15,0.7)');
    hud.addColorStop(1, 'rgba(7,6,15,0)');
    b.fillStyle = hud;
    b.fillRect(0, 0, w, h * 0.16);
    // Stage floor: a dark glossy plane with lines running to the vanishing point.
    const floor = b.createLinearGradient(0, S.horizon, 0, h);
    const [fr, fg, fb] = FLOORS[theme];
    floor.addColorStop(0, `rgba(${fr},${fg},${fb},0.95)`);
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
    fade.addColorStop(0, `rgba(${fr},${fg},${fb},0)`);
    fade.addColorStop(1, `rgba(${Math.round(fr * 0.85)},${Math.round(fg * 0.85)},${Math.round(fb * 0.85)},1)`);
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
      by = Math.max(h * 0.6, ...S.sides.map((s) => s.y + s.h + 10 * dpr)),
      // The outer corners belong to the mascots (Mascots.jsx, CSS width clamp(72px, 19vmin, 150px)).
      mascot = (Math.min(150, Math.max(72, 0.19 * (unit / dpr))) + 10) * dpr;
    for (const [side, text] of BANNERS.entries()) {
      const [left, right] = besideRoad(by + unit * 0.12),
        room = (side ? w - right : left) - mascot,
        bw = Math.min(room * 0.9, unit * 0.34, (h * 0.97 - by) / 0.34);
      if (bw < 72) continue;
      const bx = side ? right + (room - bw) / 2 : mascot + (room - bw) / 2;
      banners.push([bx, by, bw, text, side ? 0.05 : -0.06]);
    }
    // Without the crowd (low graphics) the banners go into the background; else they are held up
    // in front of the fans, every frame.
    if (low) for (const x of banners) paintBanner(b, ...x);
    bg = off;
    deco = buildDeco();
  }

  /** Behind the screens: what the sky of each stage holds. */
  function paintBackdrop(b) {
    const { w, cx } = L,
      r = seeded(7),
      unit = Math.min(w, L.h),
      m = S.main;
    if (theme === 'concert' || theme === 'tet') return;
    // Stars over the open sky (at dusk, outdoors, only the first few, high up).
    const dusk = theme === 'outdoor';
    for (let i = 0; i < (dusk ? 30 : 70); i++) {
      b.fillStyle = 'rgba(255,255,240,' + (0.3 + r() * 0.6) + ')';
      b.beginPath();
      b.arc(r() * w, r() * S.horizon * (dusk ? 0.35 : 0.8), unit * (0.002 + r() * 0.003), 0, Math.PI * 2);
      b.fill();
    }
    if (!dusk) return;
    // The town at the horizon, in the dusk's shade.
    const town = art['outdoor-skyline'];
    if (town) {
      const th = Math.round(Math.min(S.horizon * 0.5, unit * 0.45)),
        tw = (th * town.width) / town.height,
        t = surface(w, th),
        c = t.getContext('2d');
      for (let x = cx - tw / 2 - Math.ceil((cx - tw / 2) / tw) * tw; x < w; x += tw) c.drawImage(town, x, 0, tw, th);
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = 'rgba(30,18,58,0.5)';
      c.fillRect(0, 0, w, th);
      b.drawImage(t, 0, S.horizon - th);
    } else {
      let x = 0;
      while (x < w) {
        const bw = unit * (0.05 + r() * 0.07),
          bh = unit * (0.06 + r() * 0.16);
        b.fillStyle = '#0b0c22';
        b.fillRect(x, S.horizon - bh, bw + 1, bh);
        x += bw + unit * 0.004;
      }
    }
    // The stage's truss: its arch stands behind the wall, the two towers go down to the floor.
    const truss = art['outdoor-truss'];
    if (truss) {
      const tw = m.w * 1.22,
        k = tw / truss.width,
        x0 = cx - tw / 2,
        y0 = m.y - m.h * 0.02,
        y1 = y0 + truss.height * k * 0.95,
        line = Math.max(1.5, 34 * k);
      b.drawImage(truss, x0, y0, tw, truss.height * k);
      b.strokeStyle = 'rgb(196,192,222)';
      b.lineWidth = line;
      b.lineCap = 'round';
      for (const [u0, u1] of [
        [0.042, 0.121],
        [0.879, 0.958],
      ]) {
        const a = x0 + u0 * tw,
          z = x0 + u1 * tw,
          step = z - a;
        b.beginPath();
        b.moveTo(a, y1);
        b.lineTo(a, S.horizon);
        b.moveTo(z, y1);
        b.lineTo(z, S.horizon);
        for (let y = y1, k2 = 0; y < S.horizon; y += step, k2++) {
          b.moveTo(k2 % 2 ? z : a, y);
          b.lineTo(k2 % 2 ? a : z, Math.min(S.horizon, y + step));
        }
        b.stroke();
      }
    }
  }

  /**
   * The stage's decorations, from the pictures in public/note-highway/stages/: one transparent
   * layer drawn over the LED wall every frame. They keep to the top of the wall (above the words),
   * its outer edges and its foot, so the combo and the countdown stay readable.
   */
  function buildDeco() {
    if (theme === 'concert') return null;
    const m = S.main,
      off = surface(L.w, L.h),
      b = off.getContext('2d'),
      dpr = canvas.width / (canvas.clientWidth || canvas.width),
      gauge = 120 * dpr; // the score and rank gauge reach this far down
    // Draws img at (x, y) w×h, mirrored when flip.
    const put = (img, x, y, iw, ih, flip = false) => {
      if (!img) return;
      if (!flip) return b.drawImage(img, x, y, iw, ih);
      b.save();
      b.translate(x + iw, y);
      b.scale(-1, 1);
      b.drawImage(img, 0, 0, iw, ih);
      b.restore();
    };
    if (theme === 'outdoor') {
      // Festival string lights across the top, then a speaker at each foot of the wall.
      const lights = art['outdoor-string-lights'];
      if (lights) {
        const lh = m.h * 0.2,
          from = m.x - m.w * 0.08,
          to = m.x + m.w * 1.08,
          n = Math.max(1, Math.round((to - from) / ((lh * lights.width) / lights.height))),
          lw = (to - from) / n;
        for (let i = 0; i < n; i++) put(lights, from + i * lw, m.y + m.h * 0.02, lw, lh, i % 2 === 1);
      }
      const spk = art['outdoor-speaker'];
      if (spk) {
        const sh = m.h * 0.38,
          sw = (sh * spk.width) / spk.height,
          y = S.horizon + sh * 0.04 - sh;
        put(spk, m.x - sw * 0.55, y, sw, sh);
        put(spk, m.x + m.w - sw * 0.45, y, sw, sh, true);
      }
    } else if (theme === 'christmas') {
      // Hand-drawn ornaments on a string along the top of the wall.
      const orn = art['christmas-ornaments'];
      if (orn) {
        const oh = m.h * 0.24,
          n = Math.max(1, Math.round(m.w / ((oh * orn.width) / orn.height))),
          ow = m.w / n;
        for (let i = 0; i < n; i++) put(orn, m.x + i * ow, m.y + m.h * 0.01, ow, oh);
      }
      // A decorated tree with presents at each foot of the wall, below the score and rank gauge.
      const tree = art['christmas-tree'];
      if (tree) {
        const th = Math.max(0, Math.min(m.h * 0.56, S.horizon - gauge)),
          tw = (th * tree.width) / tree.height,
          y = S.horizon + th * 0.05 - th;
        put(tree, m.x - tw * 0.5, y, tw, th);
        put(tree, m.x + m.w - tw * 0.5, y, tw, th, true);
      }
    } else if (theme === 'tet') {
      // Peach branches (đào) from the top corners, strings of firecrackers down the wall's sides,
      // bánh chưng at its foot. A Vietnamese Tết: no lanterns.
      const peach = art['tet-peach-branch'];
      if (peach) {
        const ph = m.h * 0.36,
          pw = (ph * peach.width) / peach.height;
        put(peach, m.x - pw * 0.5, m.y, pw, ph);
        put(peach, m.x + m.w - pw * 0.5, m.y, pw, ph, true);
      }
      const pops = art['tet-firecrackers'];
      if (pops) {
        const fh = m.h * 0.66,
          fw = (fh * pops.width) / pops.height,
          y = Math.max(m.y + m.h * 0.2, gauge + 4 * dpr);
        put(pops, m.x - fw * 0.85, y, fw, fh);
        put(pops, m.x + m.w - fw * 0.15, y, fw, fh);
      }
      const cake = art['tet-banh-chung'];
      if (cake) {
        const ch = m.h * 0.3,
          cw = (ch * cake.width) / cake.height,
          y = S.horizon + ch * 0.06 - ch;
        put(cake, m.x + m.w * 0.01, y, cw, ch);
        put(cake, m.x + m.w * 0.99 - cw, y, cw, ch);
      }
    }
    return off;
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

  /** Behind the road the wall stays dark, so the far notes never sit on a lit lamp. */
  function wallBehindRoad(cell, x0, x1, y) {
    if (y < L.farY - cell) return false;
    const [l, r] = besideRoad(Math.max(y, L.farY + 1));
    return x1 > l - cell && x0 < r + cell;
  }

  function drawStage(t, wall) {
    g.drawImage(bg, 0, 0);
    if (low) {
      drawWall(t, wall, 0, false); // the combo and the bow, on the still wall
      return;
    }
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
      const [sr, sg, sb] = mixRgb([255, 236, 190], [255, 140, 196], fever);
      grad.addColorStop(0, `rgba(${sr},${sg},${sb},${0.1 + fever * 0.08 + pulse * 0.08})`);
      grad.addColorStop(1, `rgba(${sr},${sg},${sb},0)`);
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(ox, 0);
      g.lineTo(ox + Math.sin(ang - spread) * len, Math.cos(ang - spread) * len);
      g.lineTo(ox + Math.sin(ang + spread) * len, Math.cos(ang + spread) * len);
      g.closePath();
      g.fill();
    }
    if (!reduced) drawParticles(wall);
    drawCrowd(t, pulse);
    for (const x of banners) paintBanner(g, ...x);
  }

  /** Floating in the air: dust in the lights, snow at Christmas, peach petals at Tết, fireflies outdoors. */
  function drawParticles(wall) {
    const k = L.w / 900 + 0.6,
      s = wall / 1000;
    for (const p of particles) {
      if (theme === 'christmas' || theme === 'tet') {
        // Falling, swaying.
        const y = ((p.y + s * p.v * 1.6) % 1) * L.h * 0.8,
          x = p.x * L.w + Math.sin(s * 1.3 + p.x * 20) * 12 * k;
        if (theme === 'christmas') {
          g.fillStyle = `rgba(255,255,255,${0.5 + p.a * 0.5})`;
          g.beginPath();
          g.arc(x, y, p.r * k * 1.3, 0, Math.PI * 2);
          g.fill();
        } else {
          g.fillStyle = `rgba(255,170,205,${0.6 + p.a * 0.4})`;
          g.beginPath();
          g.ellipse(x, y, p.r * k * 2.2, p.r * k * 1.3, s * 2 + p.x * 9, 0, Math.PI * 2);
          g.fill();
        }
        continue;
      }
      const y = ((p.y - s * p.v) % 1 + 1) % 1;
      g.fillStyle = theme === 'outdoor' ? `rgba(255,236,150,${p.a * (0.4 + 0.3 * Math.sin(s * 3 + p.x * 40))})` : `rgba(255,255,255,${p.a * 0.35})`;
      g.beginPath();
      g.arc(p.x * L.w, y * L.h * 0.6, p.r * k, 0, Math.PI * 2);
      g.fill();
    }
  }

  /**
   * The big LED wall: a grid of lamps lit by a ring that spreads from the middle on every beat,
   * a slow sweep between beats, a tall equaliser along the bottom and, at a combo milestone, a cheer
   * in the two bands the road leaves free ("Combo" on the left, "50!" on the right).
   */
  function drawWall(t, wall, pulse, lit = true) {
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
    const behindRoad = (x0, x1, y) => wallBehindRoad(cell, x0, x1, y);
    if (lit)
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
        g.fillStyle = rgba(fever > 0.5 ? FEVER_LAMPS[(c + r) % 2] : STICKS[(c + r) % 2 ? 1 : 0], a);
        g.fillRect(m.x + c * cell + cell * 0.18, m.y + r * cell + cell * 0.18, cell * 0.64, cell * 0.64);
      }
    // Equaliser along the bottom of the wall.
    const bars = lit ? 32 : 0,
      bw = m.w / 32;
    for (let i = 0; i < bars; i++) {
      const wave = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(i * 1.7 + t / 170) * Math.sin(i * 0.6 + t / 410);
      const bh = m.h * 0.34 * (0.2 + 0.8 * wave) * (0.5 + 0.5 * pulse);
      const x = m.x + i * bw;
      g.fillStyle = rgba(LANE_COLORS[Math.floor((i / bars) * 4)], behindRoad(x, x + bw, m.y + m.h) ? 0.12 : 0.7);
      g.fillRect(x + bw * 0.15, m.y + m.h - bh, bw * 0.7, bh);
    }
    // The stage's decorations hang in front of the lamps, behind the words.
    if (deco) {
      g.restore();
      g.drawImage(deco, 0, 0);
      g.save();
      g.beginPath();
      g.rect(m.x, m.y, m.w, m.h);
      g.clip();
    }
    // The combo, in the bands either side of the road: always while it runs (2 or more), and a
    // big yellow cheer at a milestone. Left band starts clear of the score and rank gauge.
    const bowing = Boolean(curtain),
      shouting = !bowing && !count && shout && wall - shout.at < CHEER_MS,
      call = bowing ? null : count || (shouting ? { text: shout.text, age: (wall - shout.at) / CHEER_MS } : cheer && wall - cheer.at < CHEER_MS ? { text: cheer.text, age: (wall - cheer.at) / CHEER_MS } : null),
      cheering = bowing || Boolean(call),
      accent = shouting ? '#ff9ec7' : '#ffe45c',
      feverNow = fever > 0.5 && !bowing;
    if (cheering || lastCombo >= 2 || feverNow) {
      const age = bowing ? Math.min(0.2, (wall - curtain.at) / CHEER_MS) : call ? call.age : 1,
        fade = bowing ? Math.min(1, age * 8) : call ? Math.min(1, age * 8, Math.max(0.85, (1 - age) * 5)) : 0.85, // the resting combo stays readable
        text = bowing ? ['Hạng', curtain.rank] : call ? call.text : feverNow ? ['Fever ×2', String(lastCombo)] : ['Combo', String(lastCombo)],
        cssW = canvas.clientWidth || L.w,
        hudRight = (hud ? hud.right + 10 : 60 + Math.min(200, Math.max(110, 0.26 * cssW))) * (L.w / cssW),
        y = m.y + m.h * 0.45,
        [roadL, roadR] = besideRoad(Math.max(y, L.farY + 1)),
        bands = [
          [Math.max(m.x, hudRight), roadL],
          [roadR, m.x + m.w],
        ];
      g.globalAlpha = fade;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const minSize = 12 * (L.w / cssW);
      let lifted = false; // the left word did not fit its band: it sits small over the right one
      text.forEach((text, k) => {
        let [a, b] = bands[k],
          room = (b - a) * 0.86,
          size = m.h * (k ? (cheering ? 0.42 : 0.34) : cheering ? 0.26 : 0.2);
        g.font = `700 ${size}px "Playpen Sans", "Be Vietnam Pro", cursive`;
        let tw = g.measureText(text).width;
        if (!k && (room < 18 || (tw > room && (size * room) / tw < minSize))) {
          [a, b] = bands[1];
          room = (b - a) * 0.86;
          size = m.h * 0.16;
          g.font = `700 ${size}px "Playpen Sans", "Be Vietnam Pro", cursive`;
          tw = g.measureText(text).width;
          lifted = true;
        }
        if (room < 18) return;
        if (tw > room) size *= room / tw;
        g.font = `700 ${size}px "Playpen Sans", "Be Vietnam Pro", cursive`;
        const pop = reduced || !cheering ? 1 : 1 + 0.12 * Math.max(0, 1 - age * 6);
        g.save();
        g.translate((a + b) / 2, !k && lifted ? y - m.h * 0.3 : y);
        g.scale(pop, pop);
        g.fillStyle = 'rgba(0,0,0,0.6)';
        g.fillText(text, 0, size * 0.06);
        // A dark ink outline: the word stays readable over any photo or decoration on the wall.
        g.lineJoin = 'round';
        g.lineWidth = Math.max(2, size * 0.1);
        g.strokeStyle = 'rgba(14,10,34,0.9)';
        g.strokeText(text, 0, 0);
        g.fillStyle = k && cheering ? accent : !k && feverNow && !call ? FEVER_PINK : '#fafaf6';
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
        cheering = (curtain && curtain.rank !== 'D') || (!curtain && fever > 0.5),
        wave = reduced ? 0 : Math.sin(t / (cheering ? 120 : 260) + f.ph) * (cheering ? 0.5 : 0.35) + pulse * 0.15,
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
      g.fillStyle = fever > 0.5 && !curtain ? FEVER_LAMPS[f.c % 2] : STICKS[f.c];
      g.globalAlpha = 0.75 + pulse * 0.25;
      g.beginPath();
      g.arc(tx, ty, s * 0.17, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
    }
  }

  /** Two confetti cannons in the top corners, shooting in and down over the sides of the stage. */
  function launchConfetti(wall, colors = CONFETTI) {
    if (reduced || low) return;
    for (let side = 0; side < 2; side++)
      for (let i = 0; i < 34; i++) {
        const dir = side ? -1 : 1,
          k = (i * 0.618) % 1;
        confetti.push({
          x: L.w * (side ? 1.01 : -0.01),
          y: hudBand() + L.h * 0.06 * ((i * 0.37) % 1),
          vx: dir * L.w * (0.18 + 0.42 * k),
          vy: L.h * (0.05 + 0.25 * ((i * 0.73) % 1)),
          spin: (k - 0.5) * 18,
          c: colors[i % colors.length],
          at: wall + (i % 6) * 18,
        });
      }
  }

  /** Canvas px under the score, rank gauge and buttons: confetti never falls over them. */
  function hudBand() {
    const dpr = canvas.width / (canvas.clientWidth || canvas.width);
    return Math.min(L.h * 0.3, 112 * dpr);
  }

  /** Draws the confetti on the fx layer (a canvas over the side photos); clears it once they land. */
  function drawFx(c, wall) {
    if (!L || (!confetti.length && !fxDirty)) return;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, L.w, L.h);
    c.save();
    c.beginPath();
    c.rect(0, hudBand(), L.w, L.h);
    c.clip();
    confetti = confetti.filter((p) => wall - p.at < CONFETTI_MS);
    fxDirty = confetti.length > 0;
    const size = Math.max(4, Math.min(L.w, L.h) * 0.014);
    for (const p of confetti) {
      const a = (wall - p.at) / 1000;
      if (a < 0) continue;
      // Shot in from the corner, slowed by the air, then fluttering down beside the road.
      const x = p.x + p.vx * a * Math.exp(-a * 1.6) + Math.sin(a * 5 + p.spin) * size,
        y = p.y + p.vy * a + 0.22 * L.h * a * a,
        fade = Math.min(1, (CONFETTI_MS / 1000 - a) * 2.5);
      c.save();
      c.globalAlpha = Math.max(0, fade);
      c.translate(x, y);
      c.rotate(p.spin * a);
      c.scale(1, Math.cos(a * 9 + p.spin)); // a flat piece of paper turning over
      c.fillStyle = p.c;
      c.fillRect(-size / 2, -size * 0.3, size, size * 0.6);
      c.restore();
    }
    c.restore();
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
    if (fever > 0) {
      const wash = g.createLinearGradient(0, d.y, 0, a.y);
      wash.addColorStop(0, `rgba(255,140,196,${0.2 * fever})`);
      wash.addColorStop(1, 'rgba(255,140,196,0)');
      g.fillStyle = wash;
      g.fill();
    }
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
      g.fillStyle = fever > 0.5 ? (i % 4 === 0 ? 'rgba(255,158,199,0.42)' : 'rgba(255,158,199,0.2)') : i % 4 === 0 ? C.beatBarMain : C.beatBar;
      g.fillRect(l.x, l.y - 0.5, r.x - l.x, Math.max(1, l.p * 2));
    }
    // Lane dividers and neon edges, straight lines to the vanishing point.
    for (let k = 0; k <= 4; k++) {
      const x = k - 0.5,
        top = project(L, x, 1),
        bot = project(L, x, NEAR);
      const edge = k === 0 || k === 4;
      g.strokeStyle = edge ? rgba(LANE_COLORS[k === 0 ? 0 : 3], 0.9) : fever > 0.5 ? 'rgba(255,158,199,0.34)' : C.divider;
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
    // Keyboard players: the key of each lane, in its tile below the line.
    if (keys) {
      const size = Math.max(11, Math.round(Math.min(lw * 0.12, hh * 0.75)));
      g.font = `700 ${size}px "Be Vietnam Pro", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (let lane = 0; lane < 4; lane++) {
        const p = project(L, lane, zb);
        g.fillStyle = pressed.has(lane) ? '#ffffff' : 'rgba(246,242,255,0.8)';
        g.fillText(keys[lane], p.x, (y + p.y) / 2 + 1);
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

  /** The special stages' keys: lane l, depths lo (near) to hi (far), the Perfect line at mid.
   *  Returns what must be drawn over the key's outline, if anything. */
  function dress(l, lo, hi, mid, special, heart) {
    const at = (u, z) => project(L, l + (u - 0.5) * TILE_WIDTH, z),
      near = at(0.5, lo),
      // Sizes follow the key's width at its Perfect line (a key close to the camera is very wide at its near end).
      lw = laneWidthAt(at(0.5, Math.max(lo, Math.min(hi, mid))).p) * TILE_WIDTH,
      tall = Math.abs(near.y - at(0.5, hi).y),
      band = (u0, u1, z0, z1, color) => {
        pathOf([at(u0, z1), at(u1, z1), at(u1, z0), at(u0, z0)]);
        g.fillStyle = color;
        g.fill();
      },
      // A mark on the key face, centred on the Perfect line (the line is drawn over it).
      c = at(0.5, mid),
      rx = lw * 0.2,
      ry = Math.max(2, Math.min(rx, tall * 0.34));
    g.lineJoin = 'round';
    g.lineCap = 'round';
    if (theme === 'christmas' && !special) {
      // A block of ice: snow settled along the far edge, two glints, a hairline crack, a snowflake.
      const D = hi - lo;
      g.beginPath();
      for (const [u, z] of [[0.12, 0.18], [0.2, 0.18], [0.36, 0.72], [0.28, 0.72]]) {
        const p = at(u, lo + D * z);
        g.lineTo(p.x, p.y);
      }
      g.closePath();
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.fill();
      g.beginPath();
      for (const [u, z] of [[0.24, 0.18], [0.27, 0.18], [0.43, 0.72], [0.4, 0.72]]) {
        const p = at(u, lo + D * z);
        g.lineTo(p.x, p.y);
      }
      g.closePath();
      g.fill();
      g.beginPath();
      for (const [u, z] of [[0.86, 0.12], [0.78, 0.3], [0.84, 0.42], [0.76, 0.6]]) {
        const p = at(u, lo + D * z);
        g.lineTo(p.x, p.y);
      }
      g.lineWidth = Math.max(0.8, lw * 0.012);
      g.strokeStyle = 'rgba(43,108,176,0.45)';
      g.stroke();
      // Snow on the far edge, with a soft wavy hem.
      const d = D * 0.16,
        steps = 6;
      g.beginPath();
      let p = at(-0.01, hi + D * 0.02);
      g.moveTo(p.x, p.y);
      p = at(1.01, hi + D * 0.02);
      g.lineTo(p.x, p.y);
      for (let i = steps; i > 0; i--) {
        const cp = at((i - 0.5) / steps, hi - d * (i % 2 ? 1.6 : 1.1)),
          e = at((i - 1) / steps, hi - d * 0.55);
        g.quadraticCurveTo(cp.x, cp.y, e.x, e.y);
      }
      g.closePath();
      g.fillStyle = '#ffffff';
      g.fill();
      g.lineWidth = Math.max(0.8, lw * 0.012);
      g.strokeStyle = 'rgba(43,108,176,0.35)';
      g.stroke();
      if (!heart) snowflake(c.x, c.y, rx * 1.1, ry * 1.1);
    } else if (theme === 'christmas') {
      // A green gift in dotted paper: a red ribbon down and across (darker edges, a light stripe),
      // a bow of two curved loops and two V-cut tails on the far edge.
      const D = hi - lo;
      g.fillStyle = 'rgba(255,255,255,0.3)';
      for (const [u, z] of [[0.18, 0.25], [0.3, 0.75], [0.72, 0.25], [0.84, 0.75], [0.2, 0.75], [0.82, 0.25]]) {
        const p = at(u, lo + D * z),
          r = Math.max(1, lw * 0.025);
        g.beginPath();
        g.ellipse(p.x, p.y, r, Math.max(0.8, Math.min(r, tall * 0.05)), 0, 0, Math.PI * 2);
        g.fill();
      }
      const w = 0.075,
        dz = D * 0.1;
      band(0.5 - w, 0.5 + w, lo, hi, RIBBON_RED);
      band(0, 1, mid - dz, mid + dz, RIBBON_RED);
      band(0.5 - w * 0.25, 0.5 + w * 0.25, lo, hi, RIBBON_LIGHT);
      for (const e of [-w, w - 0.012]) band(0.5 + e, 0.5 + e + 0.012, lo, hi, RIBBON_DARK);
      // The bow sits over the key's outline: it is tied after it (drawNotes).
      return () => bow(at(0.5, hi), lw * 0.26, Math.max(3, Math.min(lw * 0.17, tall * 0.5)));
    } else if (theme === 'tet' && !special) {
      // A Vietnamese lì xì: a gold frame and a yellow hoa mai.
      const dz = (hi - lo) * 0.12;
      pathOf([at(0.09, hi - dz), at(0.91, hi - dz), at(0.91, lo + dz), at(0.09, lo + dz)]);
      g.lineWidth = Math.max(1, lw * 0.03);
      g.strokeStyle = GOLD;
      g.stroke();
      if (!heart) mai(c.x, c.y, rx, ry);
    } else if (theme === 'tet') {
      // A bánh chưng: a darker leaf edge and two bamboo strings each way.
      pathOf([at(0.05, hi), at(0.95, hi), at(0.95, lo), at(0.05, lo)]);
      g.lineWidth = Math.max(1, lw * 0.04);
      g.strokeStyle = '#1e5a24';
      g.stroke();
      const w = 0.035,
        dz = (hi - lo) * 0.035;
      for (const u of [0.34, 0.66]) band(u - w, u + w, lo, hi, STRING);
      for (const f of [0.3, 0.7]) {
        const z = lo + (hi - lo) * f;
        band(0, 1, z - dz, z + dz, STRING);
      }
    } else if (theme === 'outdoor') {
      // A concert ticket: a printed frame, a paler stub on the right behind a perforation with a
      // notch at both ends, a star and two printed lines.
      const u = 0.74,
        n = 7,
        dz = (hi - lo) * 0.14,
        ink = 'rgba(58,47,150,0.6)';
      band(u, 1, lo, hi, 'rgba(255,255,255,0.32)');
      pathOf([at(0.05, hi - dz), at(0.95, hi - dz), at(0.95, lo + dz), at(0.05, lo + dz)]);
      g.lineWidth = Math.max(1, lw * 0.018);
      g.strokeStyle = ink;
      g.stroke();
      for (let i = 0; i < n; i++) band(u - 0.012, u + 0.012, lo + ((hi - lo) * (i + 0.3)) / n, lo + ((hi - lo) * (i + 0.7)) / n, ink);
      for (const z of [hi, lo]) {
        const e = at(u, z),
          r = Math.max(2, lw * 0.08);
        g.beginPath();
        g.ellipse(e.x, e.y, r, Math.max(1.5, Math.min(r, tall * 0.2)), 0, 0, Math.PI * 2);
        g.fillStyle = C.road;
        g.fill();
      }
      // Printed lines: one above the Perfect line, one below it; a short one on the stub.
      const up = mid + (hi - mid) * 0.5,
        down = mid - (mid - lo) * 0.5,
        th = (hi - lo) * 0.022;
      band(0.4, 0.68, up - th, up + th, ink);
      band(0.42, 0.58, down - th, down + th, ink);
      band(0.8, 0.9, up - th, up + th, ink);
      if (!heart) {
        const sc = at(0.25, mid);
        star(sc.x, sc.y, lw * 0.15, Math.min(lw * 0.15, tall * 0.32));
      }
    }
  }
  function snowflake(x, y, rx, ry) {
    // Six arms, each with a V of two branches and a small tip; a hexagon at the heart.
    // A white underlay keeps the blue line crisp on the ice.
    const path = () => {
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 2,
          dx = Math.cos(a),
          dy = Math.sin(a);
        g.moveTo(x + dx * rx * 0.22, y + dy * ry * 0.22);
        g.lineTo(x + dx * rx, y + dy * ry);
        for (const [f, len] of [[0.5, 0.34], [0.76, 0.22]]) {
          const bx = x + dx * rx * f,
            by = y + dy * ry * f;
          for (const side of [-1, 1]) {
            const b = a + side * 0.75;
            g.moveTo(bx, by);
            g.lineTo(bx + Math.cos(b) * rx * len, by + Math.sin(b) * ry * len);
          }
        }
      }
      for (let i = 0; i <= 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 2;
        g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rx * 0.22, y + Math.sin(a) * ry * 0.22);
      }
    };
    const lw = Math.max(1.1, rx * 0.11);
    path();
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineWidth = lw * 2.4;
    g.stroke();
    path();
    g.strokeStyle = ICE_INK;
    g.lineWidth = lw;
    g.stroke();
  }
  function bow(k, bw, bh) {
    // Two tails with a V cut, two curved loops, a knot. Outlined in a darker red, not ink.
    g.lineWidth = Math.max(0.8, bw * 0.06);
    g.strokeStyle = RIBBON_DARK;
    g.fillStyle = RIBBON_RED;
    for (const side of [-1, 1]) {
      g.beginPath();
      g.moveTo(k.x - side * bw * 0.06, k.y);
      g.lineTo(k.x + side * bw * 0.42, k.y + bh * 0.95);
      g.lineTo(k.x + side * bw * 0.3, k.y + bh * 0.75);
      g.lineTo(k.x + side * bw * 0.2, k.y + bh * 1.0);
      g.lineTo(k.x + side * bw * 0.1, k.y + bh * 0.1);
      g.closePath();
      g.fill();
      g.stroke();
    }
    for (const side of [-1, 1]) {
      g.beginPath();
      g.moveTo(k.x, k.y);
      g.bezierCurveTo(k.x + side * bw * 0.15, k.y - bh * 1.3, k.x + side * bw * 1.15, k.y - bh * 1.25, k.x + side * bw * 0.95, k.y - bh * 0.2);
      g.bezierCurveTo(k.x + side * bw * 0.85, k.y + bh * 0.25, k.x + side * bw * 0.35, k.y + bh * 0.15, k.x, k.y);
      g.fill();
      g.stroke();
      // The fold inside the loop.
      g.beginPath();
      g.moveTo(k.x + side * bw * 0.12, k.y - bh * 0.15);
      g.quadraticCurveTo(k.x + side * bw * 0.55, k.y - bh * 0.75, k.x + side * bw * 0.72, k.y - bh * 0.3);
      g.stroke();
    }
    const kw = bw * 0.22,
      kh = bh * 0.55;
    rounded(g, k.x - kw / 2, k.y - kh * 0.6, kw, kh, kw * 0.35);
    g.fillStyle = RIBBON_LIGHT;
    g.fill();
    g.stroke();
  }
  function mai(x, y, rx, ry) {
    // Five round yellow petals with a brown outline, an orange heart.
    g.lineWidth = Math.max(1, rx * 0.08);
    g.strokeStyle = '#8a3d00';
    g.fillStyle = GOLD;
    for (let i = 0; i < 5; i++) {
      const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
      g.beginPath();
      g.ellipse(x + Math.cos(a) * rx * 0.55, y + Math.sin(a) * ry * 0.55, rx * 0.42, ry * 0.42, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    g.beginPath();
    g.ellipse(x, y, rx * 0.26, ry * 0.26, 0, 0, Math.PI * 2);
    g.fillStyle = '#e07b00';
    g.fill();
  }
  function star(x, y, rx, ry) {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2,
        r = i % 2 ? 0.45 : 1;
      g.lineTo(x + Math.cos(a) * rx * r, y + Math.sin(a) * ry * r);
    }
    g.closePath();
    g.fillStyle = '#fffaf0';
    g.fill();
    g.lineWidth = Math.max(1, rx * 0.12);
    g.strokeStyle = INK;
    g.stroke();
  }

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
        zLo = depthOf(at - TILE_MS, t, approachMs),
        zHi = depthOf(at + TILE_MS, t, approachMs),
        k = tile(headLane, zLo, zHi);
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
      const body = g.createLinearGradient(0, k.top, 0, k.bottom),
        special = Boolean(group) || n.durationMs > 0,
        own = !missed && KEY_BODY[theme]?.[special ? 1 : 0];
      body.addColorStop(0, own ? own[0] : rgba(missed ? '#3a3448' : base, missed ? 0.8 : 0.62));
      body.addColorStop(1, own ? own[lit ? 2 : 1] : missed ? base : lit ? C.held : base);
      g.fillStyle = body;
      g.fill();
      const after = !missed && theme !== 'concert' ? dress(headLane, Math.max(NEAR, zLo), Math.min(FAR, zHi), holding ? 0 : zHead, special, run.hearts?.has(n.id)) : null;
      pathOf(k.q); // the decorations drew paths of their own
      g.lineWidth = Math.max(1, laneWidthAt(k.p) * (group && !missed ? 0.05 : 0.025));
      g.strokeStyle = group && !missed ? C.chord : rgba('#ffffff', missed ? 0.25 : 0.7);
      g.stroke();
      after?.();
      if (!missed) {
        // Perfect line across the middle of the key.
        const m0 = project(L, headLane - TILE_WIDTH / 2, holding ? 0 : zHead),
          m1 = project(L, headLane + TILE_WIDTH / 2, holding ? 0 : zHead);
        g.fillStyle = theme === 'christmas' && !special ? ICE_INK : 'rgba(255,255,255,0.95)';
        g.fillRect(m0.x, m0.y - Math.max(1, m0.p * 1.5), m1.x - m0.x, Math.max(2, m0.p * 3));
        // A fanchant key carries a heart sticker, standing up from the key.
        if (run.hearts?.has(n.id)) {
          const hw = (m1.x - m0.x) * 0.42,
            hx = (m0.x + m1.x) / 2,
            hy = m0.y - hw * 0.28;
          heartPath(g, hx, hy, hw, hw * 0.9);
          g.fillStyle = HEART;
          g.fill();
          g.lineWidth = Math.max(1.5, hw * 0.1);
          g.strokeStyle = INK;
          g.stroke();
        }
      }
      g.globalAlpha = 1;
    }
  }

  function drawBursts(wall) {
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i],
        // A burst is stamped at the key event; after a main-thread hitch the frame clock can be earlier.
        age = Math.max(0, (wall - b.wall) / (reduced ? 260 : 420));
      if (age >= 1) {
        bursts.splice(i, 1);
        continue;
      }
      const c = project(L, b.lane, 0),
        lw = laneWidthAt(1),
        color = b.grade === 'Perfect' ? '#fff3b0' : b.grade === 'Good' ? '#7ff0c0' : b.grade === 'Bad' ? '#ffab5c' : '#ff9ec7';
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
    /** Draws the effects layer (confetti) on its own canvas context, the same size as the stage. */
    fx(c, wall) {
      drawFx(c, wall);
    },
    /** The song is over: the crowd cheers and the wall shows the rank until the result takes over. */
    bow(rank, wall) {
      curtain = { rank, at: wall };
      if (rank !== 'D') launchConfetti(wall); // a D: the crowd claps along, no cannons
    },
    /** The HTML score panel over the canvas, in CSS px from the canvas edge: { right, bottom } (or null). */
    setHud(box, rebuild = true) {
      const moved = !hud || !box || Math.abs(hud.bottom - box.bottom) > 2;
      hud = box;
      if (L && moved && rebuild) {
        buildBackground();
        layoutCrowd();
      }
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
      if (cheered) {
        cheer = { text: cheered, at: wall };
        launchConfetti(wall);
      }
      lastCombo = combo;
      // Fever starts: the wall calls it.
      const fevers = state.run?.fevers ?? 0;
      if (fevers > lastFevers && !curtain) {
        cheer = { text: ['Fever!', '×2'], at: wall };
        launchConfetti(wall, FEVER_LAMPS);
      }
      lastFevers = fevers;
      // A shield kept the combo: the crowd says so.
      const saves = state.run?.saves ?? 0;
      if (saves > lastSaves && !curtain) cheer = { text: ['Fan cứu', 'combo!'], at: wall };
      lastSaves = saves;
      const on = Boolean(state.run?.feverAt?.()) && !curtain,
        dt = Math.min(100, Math.max(0, wall - lastWall));
      lastWall = wall;
      fever = reduced ? (on ? 1 : 0) : on ? Math.min(1, fever + dt / 250) : Math.max(0, fever - dt / 600);
      // The countdown runs the COUNT_MS before goAt (the song's start, or where a pause left off).
      const left = (state.goAt ?? -Infinity) - t;
      if (left > 0 && left <= COUNT_MS && !curtain) {
        const step = Math.min(3, Math.floor(((COUNT_MS - left) * 4) / COUNT_MS)),
          into = (COUNT_MS - left) / (COUNT_MS / 4) - step;
        count = { text: COUNT[step], age: Math.min(0.9, into * 0.5), step };
      } else count = null;
      const chant = state.run?.chant;
      if (chant && chant !== seenChant) {
        seenChant = chant;
        if (chant.hit) {
          shout = { text: SHOUT[chant.index] || SHOUT[2], at: wall };
          if (chant.done) launchConfetti(wall);
        }
      }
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
