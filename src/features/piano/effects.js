// Canvas play effects for the piano board: hit bursts, floating grades,
// ripples on the hit line, combo banners and a short shake on a miss.
// Effects run on wall-clock time (ms) and never touch scoring.
export const GRADE_COLORS = {
  Perfect: '#f6cf67',
  Good: '#7fd3b4',
  Bad: '#8fb8ec',
  Miss: '#ef5a4f',
  Wrong: '#ef5a4f',
};
const CONFETTI = ['#f6cf67', '#ef765f', '#7fd3b4', '#b99be0', '#8fb8ec'];
/** The grade words players read (the same as Đêm Diễn's). */
export const GRADE_LABEL = { Perfect: 'Tuyệt!', Good: 'Tốt', Bad: 'Hơi lệch', Miss: 'Trượt', Wrong: 'Nhầm phím' };
const GRADE_TEXT = GRADE_LABEL;
const COMBO_STEPS = [10, 25, 50, 100, 150, 200, 300, 400, 500];

export function createEffects({ reduced = false } = {}) {
  const parts = [],
    ghosts = [],
    rings = [],
    texts = [],
    lanes = [],
    banners = [];
  let shakeUntil = 0,
    shakePower = 0,
    seed = 7;
  const lastSpark = [0, 0, 0, 0]; // wall time of the last hold spark per lane
  // Deterministic pseudo-random (no Math.random: stable visuals in tests).
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  function burst(x, y, color, count, scale, now) {
    for (let i = 0; i < (reduced ? Math.ceil(count / 3) : count); i++) {
      const a = -Math.PI / 2 + (rnd() - 0.5) * Math.PI * 1.3,
        v = (0.18 + rnd() * 0.42) * scale;
      parts.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        born: now,
        life: 420 + rnd() * 380,
        size: (2.5 + rnd() * 4) * (scale / 1.2),
        color: color || CONFETTI[Math.floor(rnd() * CONFETTI.length)],
        kind: rnd() < 0.22 ? 'note' : rnd() < 0.5 ? 'square' : 'spark',
        spin: (rnd() - 0.5) * 0.02,
      });
    }
  }

  return {
    /** A note was hit (tap, start of a hold) or finished (end of a hold). */
    hit(rect, lane, grade, m, now, { ghost = true } = {}) {
      const x = rect.x + rect.w / 2,
        // Centre of the key where it was hit (keys can be tapped anywhere on screen).
        y = Math.min(m.h - 4, rect.y + rect.h - (rect.head || m.head) / 2),
        color = GRADE_COLORS[grade] || GRADE_COLORS.Good,
        scale = Math.max(0.8, m.lane / 90);
      if (ghost) ghosts.push({ ...rect, born: now, life: 220 });
      if (grade === 'Bad') {
        // Bad is only just in time: a small dim ring, no burst.
        rings.push({ x, y, born: now, life: 300, color, max: m.lane * 0.5, alpha: 0.5 });
        lanes.push({ lane, born: now, life: 200, color, alpha: 0.5 });
      } else {
        rings.push({ x, y, born: now, life: 380, color, max: m.lane * 0.75 });
        lanes.push({ lane, born: now, life: 260, color });
        burst(x, y, grade === 'Perfect' ? null : color, grade === 'Perfect' ? 16 : 11, scale, now);
      }
      texts.push({ text: GRADE_TEXT[grade], x, y: Math.max(m.head * 0.5, y - m.head * 0.8), born: now, life: 650, color, size: m.lane * 0.2 });
    },
    miss(rect, lane, m, now) {
      lanes.push({ lane, born: now, life: 320, color: GRADE_COLORS.Miss });
      texts.push({ text: GRADE_LABEL.Miss, x: rect.x + rect.w / 2, y: m.h - m.head * 0.6, born: now, life: 600, color: GRADE_COLORS.Miss, size: m.lane * 0.18 });
      if (!reduced) {
        shakeUntil = now + 180;
        shakePower = Math.max(2, m.lane * 0.04);
      }
    },
    /** A hold or slide let go too early: its next checkpoint is lost. */
    dropped(lane, m, now) {
      lanes.push({ lane, born: now, life: 320, color: GRADE_COLORS.Miss });
      texts.push({ text: 'Thả sớm', x: lane * m.lane + m.lane / 2, y: m.hitY - m.head * 0.9, born: now, life: 900, color: GRADE_COLORS.Miss, size: m.lane * 0.16 });
    },
    /** Several Wrong taps in a row: a heart is lost. */
    spam(lane, m, now) {
      lanes.push({ lane, born: now, life: 420, color: GRADE_COLORS.Miss });
      texts.push({ text: 'Bấm loạn!', x: m.w / 2, y: m.hitY - m.head * 1.2, born: now, life: 900, color: GRADE_COLORS.Miss, size: m.lane * 0.2 });
      if (!reduced) {
        shakeUntil = now + 180;
        shakePower = Math.max(2, m.lane * 0.04);
      }
    },
    /** A tap on the wrong key (empty board or not the lowest key): the lane blinks red, "−25" shows the score lost. */
    wrong(lane, m, now) {
      lanes.push({ lane, born: now, life: 220, color: GRADE_COLORS.Miss });
      texts.push({ text: 'Nhầm −25', x: lane * m.lane + m.lane / 2, y: m.hitY - m.head * 0.5, born: now, life: 500, color: GRADE_COLORS.Wrong, size: m.lane * 0.15 });
    },
    /** A chord key pressed, waiting for its partner: a neutral glow, no grade yet. */
    glow(lane, now) {
      lanes.push({ lane, born: now, life: 240, color: '#ffffff', alpha: 0.6 });
    },
    /** Sparks while a hold is being held (rate capped by wall time, the same on 60 and 120 Hz screens). */
    holding(lane, m, now) {
      if (reduced || now - lastSpark[lane] < 16) return;
      lastSpark[lane] = now;
      if (rnd() > 0.45) return;
      burst(lane * m.lane + m.lane / 2 + (rnd() - 0.5) * m.lane * 0.5, m.hitY, GRADE_COLORS.Perfect, 1, Math.max(0.6, m.lane / 120), now);
    },
    combo(n, m, now) {
      if (!COMBO_STEPS.includes(n) && !(n > 500 && n % 100 === 0)) return;
      banners.push({ text: 'Combo ' + n + '!', born: now, life: 1100, size: Math.min(m.w * 0.13, 64) });
      if (!reduced) for (let l = 0; l < 4; l++) burst(l * m.lane + m.lane / 2, m.hitY, null, 6, Math.max(0.9, m.lane / 80), now);
    },
    /** Board offset for the miss shake. */
    offset(now) {
      if (now >= shakeUntil) return 0;
      return Math.sin(now / 16) * shakePower * ((shakeUntil - now) / 180);
    },
    /** Under the tiles: lane glow. */
    drawUnder(g, m, now) {
      for (let i = lanes.length - 1; i >= 0; i--) {
        const f = lanes[i],
          k = (now - f.born) / f.life;
        if (k >= 1) {
          lanes.splice(i, 1);
          continue;
        }
        const grad = g.createLinearGradient(0, m.hitY, 0, m.hitY - m.h * 0.55);
        grad.addColorStop(0, f.color);
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        g.globalAlpha = 0.45 * (f.alpha ?? 1) * (1 - k);
        g.fillStyle = grad;
        g.fillRect(f.lane * m.lane, m.hitY - m.h * 0.55, m.lane, m.h * 0.55 + m.head * 0.4);
      }
      g.globalAlpha = 1;
    },
    /** Over the tiles: ghosts, ripples, particles, texts, banners. */
    drawOver(g, m, now) {
      for (let i = ghosts.length - 1; i >= 0; i--) {
        const s = ghosts[i],
          k = (now - s.born) / s.life;
        if (k >= 1) {
          ghosts.splice(i, 1);
          continue;
        }
        const grow = 1 + k * 0.12;
        g.globalAlpha = 0.7 * (1 - k);
        g.fillStyle = '#d9d2e6';
        g.fillRect(s.x + (s.w * (1 - grow)) / 2, s.y + (s.h * (1 - grow)) / 2, s.w * grow, s.h * grow);
      }
      g.globalAlpha = 1;
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i],
          k = (now - r.born) / r.life;
        if (k >= 1) {
          rings.splice(i, 1);
          continue;
        }
        g.globalAlpha = (r.alpha ?? 1) * (1 - k);
        g.strokeStyle = r.color;
        g.lineWidth = Math.max(2, r.max * 0.08 * (1 - k));
        g.beginPath();
        g.ellipse(r.x, r.y, r.max * (0.25 + k), r.max * (0.12 + k * 0.45), 0, 0, Math.PI * 2);
        g.stroke();
      }
      g.globalAlpha = 1;
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i],
          age = now - p.born,
          k = age / p.life;
        if (k >= 1 || age < 0) {
          parts.splice(i, 1);
          continue;
        }
        const x = p.x + p.vx * age,
          y = p.y + p.vy * age + 0.0006 * age * age; // a little gravity
        g.globalAlpha = 1 - k * k;
        g.fillStyle = p.color;
        if (p.kind === 'note') {
          g.font = '700 ' + Math.round(p.size * 3.2) + 'px sans-serif';
          g.textAlign = 'center';
          g.fillText('♪', x, y);
        } else if (p.kind === 'square') {
          g.save();
          g.translate(x, y);
          g.rotate(p.spin * age);
          g.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
          g.restore();
        } else {
          g.beginPath();
          g.arc(x, y, p.size * (1 - k * 0.5) * 0.6, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.globalAlpha = 1;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (let i = texts.length - 1; i >= 0; i--) {
        const t = texts[i],
          k = (now - t.born) / t.life;
        if (k >= 1) {
          texts.splice(i, 1);
          continue;
        }
        const pop = k < 0.15 ? 0.7 + (k / 0.15) * 0.45 : 1.15 - Math.min(0.15, (k - 0.15) * 0.4);
        g.globalAlpha = k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1;
        g.font = '800 ' + Math.round(Math.max(13, t.size) * pop) + 'px system-ui, sans-serif';
        // A thick round outline: the word sits on lit bars and flashes of its own colour.
        g.lineJoin = 'round';
        g.lineWidth = Math.max(4, t.size * 0.32);
        g.strokeStyle = 'rgba(29,23,41,.88)';
        g.strokeText(t.text, t.x, t.y - k * t.size * 1.6);
        g.fillStyle = t.color;
        g.fillText(t.text, t.x, t.y - k * t.size * 1.6);
      }
      for (let i = banners.length - 1; i >= 0; i--) {
        const b = banners[i],
          k = (now - b.born) / b.life;
        if (k >= 1) {
          banners.splice(i, 1);
          continue;
        }
        const pop = k < 0.12 ? 0.5 + (k / 0.12) * 0.6 : 1.1 - Math.min(0.1, (k - 0.12) * 0.3);
        g.globalAlpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
        g.font = '900 ' + Math.round(b.size * pop) + 'px system-ui, sans-serif';
        g.lineWidth = Math.max(4, b.size * 0.14);
        g.strokeStyle = '#1d1729';
        g.strokeText(b.text, m.w / 2, m.h * 0.32);
        const grad = g.createLinearGradient(0, m.h * 0.32 - b.size / 2, 0, m.h * 0.32 + b.size / 2);
        grad.addColorStop(0, '#ffe7a3');
        grad.addColorStop(1, '#ef765f');
        g.fillStyle = grad;
        g.fillText(b.text, m.w / 2, m.h * 0.32);
      }
      g.globalAlpha = 1;
      g.textBaseline = 'alphabetic';
    },
    get busy() {
      return parts.length + ghosts.length + rings.length + texts.length + banners.length + lanes.length > 0;
    },
    clear() {
      parts.length = ghosts.length = rings.length = texts.length = lanes.length = banners.length = 0;
      shakeUntil = 0;
    },
  };
}
