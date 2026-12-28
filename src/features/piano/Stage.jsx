import React, { useEffect, useRef, useState } from 'react';
import { TilesRun } from './run.js';
import { thresholdsOf, tierName, earnedCrowns } from './stars.js';
import StarRail from '../../components/StarRail.jsx';
import { boardMetrics, tileBounds as bounds, insideTile, laneGaps } from './tiles.js';
import { leadInMs } from './verses.js';
import { slideLaneAt } from '../../../audio-worker/chart.mjs';
import { createEffects } from './effects.js';
import Icon from '../../Icon';

const KEYS = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];
const RESUME_PREROLL_MS = 1000;
const COLORS = {
  skyTop: '#62d3ec',
  skyBottom: '#a787ec',
  divider: 'rgba(255,255,255,.55)',
  tile: '#050507',
  tileEdge: '#1c1a24',
  holdBody: '#14121b',
  holdStripe: '#f6cf67',
  heldTop: '#ffe7a3',
  heldBottom: '#f2a35e',
  missFlash: '#e5484d',
  missed: 'rgba(60,52,78,.45)',
  beatLine: 'rgba(255,255,255,.7)',
  press: 'rgba(255,255,255,.28)',
  chord: '#ffcf4a',
  slide: '#2c1d4f',
  slideEdge: '#b99cff',
  rapid: '#7fe3ff',
  target: 'rgba(255,255,255,.18)',
  targetEdge: 'rgba(255,255,255,.75)',
  targetPerfect: 'rgba(246,207,103,.55)',
  targetGood: 'rgba(127,211,180,.32)',
};

export const HEARTS = 5;

/** id → every key of its chord (notes sharing one beat: Double or Triple). */
export function chordPartners(notes) {
  const out = new Map(),
    byBeat = new Map();
  for (const n of notes) (byBeat.get(n.atMs) || byBeat.set(n.atMs, []).get(n.atMs)).push(n);
  for (const group of byBeat.values()) if (group.length > 1) for (const n of group) out.set(n.id, group);
  return out;
}

/**
 * lives: missed beats allowed before the run ends (a missed chord costs one heart) (null = unlimited, e.g. Admin test play).
 * Audio latency is corrected automatically from the device (no player setting).
 */
const INTRO_MS = 2500; // get-ready time when a stage follows another one (Verse 1 → Verse 2)

export default function Stage({ song, map, ctx, buffer, onFinish, onBack, onHome, onReplay, lives = HEARTS, level = 'star', intro = '' }) {
  const canvas = useRef(null),
    resumeButton = useRef(null),
    controls = useRef(null),
    [paused, setPaused] = useState(false),
    [started, setStarted] = useState(false),
    [hud, setHud] = useState({ score: 0, combo: 0, pct: 0, rate: 0, misses: 0, wrong: 0 });
  const correction = useRef(0);
  correction.current = Math.round(((ctx.outputLatency || 0) + (ctx.baseLatency || 0)) * 1000);
  // The pause menu takes the focus, so Enter/Space and screen readers start on 'Tiếp tục'.
  useEffect(() => {
    if (paused) resumeButton.current?.focus();
  }, [paused]);

  useEffect(() => {
    const el = canvas.current,
      g = el.getContext('2d'),
      run = new TilesRun(map),
      owners = new Map(),
      missAt = new Map(),
      // Chords (Double/Triple): keys sharing one beat are drawn joined by a gold bar.
      partner = chordPartners(map.notes),
      reduced = matchMedia('(prefers-reduced-motion: reduce)').matches,
      fx = createEffects({ reduced }),
      pressedLanes = new Set(),
      gaps = laneGaps(map.notes),
      tileBounds = (n, t, m) => bounds(n, t, m, gaps.get(n.id)),
      lead = Math.max(leadInMs(map), intro ? INTRO_MS : 0);
    // Tiles are tappable from the moment they appear until they fall off the board.
    let source = null,
      raf = 0,
      active = false,
      stopped = false,
      // Game clock (ms of the stage; 0 = first audio sample of the stage).
      position = -lead,
      ctxAt = 0,
      basePos = 0,
      first = 0,
      lastHud = -Infinity,
      outOfHearts = false,
      heartsLost = 0, // missed beats: both keys of a missed chord cost one heart
      dropped = new Set(), // holds/slides let go before their end
      sky = null, // cached board gradients { h, fill, press }
      metrics = boardMetrics(1, 1, map.approachMs);
    // Every judgement (taps, hold ends, misses) drives the board effects.
    run.onJudge = (note, grade, t, kind) => {
      const wall = performance.now();
      if (kind === 'checkpoint') {
        // Holds and slides score while held. Letting go too early shows once per
        // hold; holding to the very end shows a Perfect at the end of the key.
        const end = note.atMs + note.durationMs;
        if (grade === 'Miss') {
          // A hold/slide never touched already shows "Miss" for its start.
          if (run.missed.has(note.id)) return;
          if (!dropped.has(note.id)) {
            dropped.add(note.id);
            fx.dropped(note.type === 'slide' ? Math.round(slideLaneAt(note, t)) : note.lane, metrics, wall);
          }
          return;
        }
        fx.combo(run.combo, metrics, wall);
        if (t >= end - 1 && !dropped.has(note.id)) {
          const lane = note.type === 'slide' ? note.toLane : note.lane;
          fx.hit(tileBounds({ ...note, lane, durationMs: 0, atMs: end }, end, metrics), lane, 'Perfect', metrics, wall, { ghost: false });
        }
        return;
      }
      const rect = tileBounds(note, Math.max(note.atMs, Math.min(t, note.atMs + run.late)), metrics);
      if (grade === 'Miss') {
        missAt.set(note.id, wall);
        fx.miss(rect, note.lane, metrics, wall);
        // A missed beat costs one heart, however many keys it has.
        const group = partner.get(note.id) || [note];
        if (!group.some((m) => m !== note && run.missed.has(m.id))) heartsLost++;
        if (lives && heartsLost >= lives) outOfHearts = true;
      } else {
        fx.hit(rect, note.lane, grade, metrics, wall, { ghost: note.durationMs === 0 });
        fx.combo(run.combo, metrics, wall);
      }
    };
    const clock = () => (active ? basePos + (ctx.currentTime - ctxAt) * 1000 : position);
    const now = () => clock() - correction.current;

    function stopSource() {
      if (!source) return;
      source.onended = null;
      try {
        source.stop();
      } catch {}
      source.disconnect();
      source = null;
    }
    function finish() {
      if (stopped) return;
      stopped = true;
      active = false;
      cancelAnimationFrame(raf);
      stopSource();
      run.advance(Infinity);
      onFinish({ ...run.result(), completed: true });
    }
    /** Last heart lost: the run ends where it is (the rest of the song is not judged). */
    function fail(t) {
      if (stopped) return;
      stopped = true;
      active = false;
      cancelAnimationFrame(raf);
      stopSource();
      onFinish({ ...run.result(), failed: true, completed: false, reachedMs: Math.max(0, Math.round(t)) });
    }
    function halt() {
      if (!active || stopped) return;
      position = clock();
      active = false;
      stopSource();
      run.suspend();
      owners.clear();
      pressedLanes.clear();
      fx.clear();
      cancelAnimationFrame(raf);
      draw(true);
      setPaused(true);
    }
    async function play(resume = false) {
      if (active || stopped) return;
      try {
        await ctx.resume();
      } catch {}
      if (active || stopped) return;
      if (document.hidden || ctx.state !== 'running') {
        setPaused(true);
        return;
      }
      if (position >= map.durationMs) return finish();
      const pre = resume ? RESUME_PREROLL_MS : 0,
        startCtx = ctx.currentTime + 0.08;
      basePos = position - pre;
      ctxAt = startCtx;
      // Audio starts when the game clock reaches max(position, 0).
      const audioFrom = Math.max(0, position),
        audioAtCtx = startCtx + (audioFrom - basePos) / 1000;
      source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      // The frame loop ends the verse on the corrected clock, after the last key's late window
      // (with Bluetooth earbuds the sound is heard later than it is rendered). This is a fallback.
      source.onended = () => setTimeout(() => active && !stopped && finish(), run.late + 400);
      source.start(audioAtCtx, ((map.startMs || 0) + audioFrom) / 1000, Math.max(0.05, (map.durationMs - audioFrom) / 1000));
      active = true;
      first = 0;
      // The HUD throttle runs on the game clock, which a resume rewinds by the pre-roll.
      lastHud = -Infinity;
      setPaused(false);
      setStarted(true);
      raf = requestAnimationFrame(frame);
    }
    function frame() {
      if (!active) return;
      const t = now();
      run.advance(t);
      draw(false);
      if (t - lastHud >= 90 || run.feedbackAt > lastHud) {
        lastHud = t;
        setHud({
          score: run.score,
          combo: run.combo,
          pct: Math.min(100, Math.max(0, (100 * t) / map.durationMs)),
          rate: (100 * run.score) / (run.maxScore || 1),
          misses: heartsLost,
          wrong: run.counts.Wrong,
          miss: run.counts.Miss,
          bad: run.counts.Bad,
          units: run.units,
          countdown: t < 0 ? Math.ceil(-t / 1000) : 0,
        });
      }
      if (outOfHearts) return fail(t);
      if (t >= map.durationMs + run.late + 50) return finish();
      raf = requestAnimationFrame(frame);
    }
    function tileGradient(top, bottom, a, b) {
      const grad = g.createLinearGradient(0, top, 0, bottom);
      grad.addColorStop(0, a);
      grad.addColorStop(1, b);
      return grad;
    }
    function draw(frozen) {
      const w = el.width,
        h = el.height,
        wall = performance.now();
      metrics = boardMetrics(w, h, map.approachMs);
      run.fitTile(metrics.head / 2 / metrics.speed);
      const m = metrics,
        t = frozen ? position - correction.current : now();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, w, h);
      const shake = frozen ? 0 : fx.offset(wall);
      if (shake) g.translate(shake, 0);
      // Board: soft sky gradient with thin white lane lines (gradients kept until the size changes).
      if (!sky || sky.h !== h) sky = { h, fill: tileGradient(0, h, COLORS.skyTop, COLORS.skyBottom), press: tileGradient(h, 0, COLORS.press, 'rgba(255,255,255,0)') };
      g.fillStyle = sky.fill;
      g.fillRect(-10, 0, w + 20, h);
      for (let l = 0; l < 4; l++)
        if (pressedLanes.has(l)) {
          g.fillStyle = sky.press;
          g.fillRect(l * m.lane, 0, m.lane, h);
        }
      for (let l = 1; l < 4; l++) {
        g.fillStyle = COLORS.divider;
        g.fillRect(l * m.lane - Math.max(0.5, w / 800), 0, Math.max(1, w / 400), h);
      }
      // Target frame in every lane: a key is on the beat when it fills its frame.
      // The frame lights up gold while a tap now would be Perfect, green for Good.
      {
        const top = m.hitY - m.head / 2,
          inset = Math.max(2, m.lane * 0.05),
          edge = Math.max(2, m.lane * 0.03);
        for (let l = 0; l < 4; l++) {
          const next = run.lanes[l][run.index[l]],
            off = next ? Math.abs(t - next.atMs) : Infinity,
            x = l * m.lane + inset,
            bw = m.lane - inset * 2;
          g.fillStyle = off <= run.window * 0.33 ? COLORS.targetPerfect : off <= run.window * 0.66 ? COLORS.targetGood : COLORS.target;
          g.fillRect(x, top, bw, m.head);
          g.strokeStyle = COLORS.targetEdge;
          g.lineWidth = edge;
          g.strokeRect(x + edge / 2, top + edge / 2, bw - edge, m.head - edge);
        }
      }
      if (!frozen) fx.drawUnder(g, m, wall);
      // Notes that already left the bottom are skipped once and for all.
      const offscreen = (n) => tileBounds(n, t, m).y > h;
      while (first < map.notes.length && offscreen(map.notes[first])) first++;
      for (let i = first; i < map.notes.length; i++) {
        const n = map.notes[i];
        if (n.atMs - map.approachMs > t) break;
        const done = run.done.has(n.id),
          missed = run.missed.has(n.id),
          hold = run.holds.get(n.lane)?.note === n ? run.holds.get(n.lane) : null;
        if (done && !missed) continue; // hit notes vanish into the hit effect
        const r = tileBounds(n, t, m);
        if (r.y > h || r.y + r.h < 0) continue;
        const group = partner.get(n.id);
        if (group && n.lane === Math.min(...group.map((x) => x.lane)) && !missed && !group.some((x) => run.done.has(x.id) && !run.missed.has(x.id))) {
          // Joining bar at head height, drawn once (from the left key), under every key of the chord.
          const right = group.reduce((x, y) => (y.lane > x.lane ? y : x)),
            q = tileBounds(right, t, m),
            y = r.y + r.h - Math.min(r.h, r.head) / 2,
            bar = Math.max(4, r.head * 0.16);
          g.fillStyle = COLORS.chord;
          g.fillRect(r.x + r.w / 2, y - bar / 2, q.x - r.x, bar);
        }
        const flashing = missed && wall - (missAt.get(n.id) ?? -1e9) < 260,
          missColor = flashing ? COLORS.missFlash : COLORS.missed,
          holding = hold && run.held(hold, t),
          // Pressed, then let go before the end: the rest of the key greys out.
          letGo = Boolean(hold) && !holding && !frozen && t > n.atMs;
        if (n.type === 'slide') {
          // A slide: a purple ribbon from the start key to the lane it ends in.
          // While played, the head rides the hit line along the ribbon.
          const centreY = (time) => m.hitY + (t - time) * m.speed,
            centreX = (time) => (slideLaneAt(n, time) + 0.5) * m.lane,
            from = hold ? Math.max(t, n.atMs) : n.atMs,
            end = n.atMs + n.durationMs;
          g.lineCap = 'round';
          g.lineWidth = r.w * 0.42;
          g.strokeStyle = missed ? missColor : holding ? COLORS.heldBottom : letGo ? COLORS.missed : COLORS.slideEdge;
          g.beginPath();
          g.moveTo(centreX(from), centreY(from));
          g.lineTo(centreX(end), centreY(end));
          g.stroke();
          g.lineWidth = r.w * 0.26;
          g.strokeStyle = missed ? missColor : holding ? COLORS.heldTop : letGo ? COLORS.missed : COLORS.slide;
          g.stroke();
          g.lineCap = 'butt';
          // Arrow at the far end shows where the finger goes.
          const ex = centreX(end),
            ey = centreY(end),
            dir = Math.sign(n.toLane - n.lane),
            k = r.w * 0.16;
          g.fillStyle = missed ? missColor : '#fff';
          g.beginPath();
          g.moveTo(ex + dir * k, ey);
          g.lineTo(ex - dir * k * 0.6, ey - k);
          g.lineTo(ex - dir * k * 0.6, ey + k);
          g.fill();
          const hx = centreX(from) - r.w / 2,
            hy = centreY(from) - r.head / 2;
          g.fillStyle = missed ? missColor : holding ? COLORS.heldBottom : COLORS.slide;
          g.fillRect(hx, hy, r.w, r.head);
          if (!missed) {
            g.strokeStyle = COLORS.slideEdge;
            g.lineWidth = Math.max(2, r.w * 0.04);
            g.strokeRect(hx + 1, hy + 1, r.w - 2, r.head - 2);
          }
          if (holding && !frozen) fx.holding(Math.round(slideLaneAt(n, t)), m, wall);
        } else if (n.durationMs > 0) {
          // A long black bar; while held it lights up and is consumed at the hit line.
          const bottom = hold ? Math.min(r.y + r.h, m.hitY + r.head / 2) : r.y + r.h,
            top = r.y,
            bodyH = Math.max(r.head * 0.5, bottom - top);
          if (holding) {
            g.fillStyle = tileGradient(top, bottom, COLORS.heldTop, COLORS.heldBottom);
            g.fillRect(r.x, top, r.w, bodyH);
            if (!frozen) fx.holding(n.lane, m, wall);
          } else {
            g.fillStyle = missed ? missColor : letGo ? COLORS.missed : COLORS.holdBody;
            g.fillRect(r.x, top, r.w, bodyH);
            if (!missed && !letGo) {
              const sw = Math.max(3, r.w * 0.05);
              g.fillStyle = COLORS.holdStripe;
              g.fillRect(r.x + r.w / 2 - sw / 2, top + sw, sw, Math.max(0, bodyH - r.head - sw));
              g.beginPath();
              g.arc(r.x + r.w / 2, top + sw * 1.5, sw, 0, Math.PI * 2);
              g.fill();
            }
          }
          const headY = bottom - r.head;
          g.fillStyle = missed ? missColor : holding ? COLORS.heldBottom : letGo ? COLORS.missed : COLORS.tile;
          g.fillRect(r.x, headY, r.w, r.head);
        } else {
          // A chord key already pressed lights up while it waits for the other key(s).
          g.fillStyle = missed ? missColor : run.waiting(n.id) ? COLORS.heldBottom : COLORS.tile;
          g.fillRect(r.x, r.y, r.w, r.h);
          if (n.type === 'rapid' && !missed) {
            // Fast run: a bright edge on every key of the stream.
            g.fillStyle = COLORS.rapid;
            g.fillRect(r.x, r.y, r.w, Math.max(3, r.h * 0.1));
          }
        }
        if (group && !missed) {
          // Gold rim marks every key of a chord.
          const rim = Math.max(2, r.w * 0.04),
            headTop = r.y + r.h - Math.min(r.h, r.head);
          g.strokeStyle = COLORS.chord;
          g.lineWidth = rim;
          g.strokeRect(r.x + rim / 2, headTop + rim / 2, r.w - rim, Math.min(r.h, r.head) - rim);
        }
      }
      // Hit line with a soft glow, then the effects on top.
      const lineH = Math.max(1, h / 450);
      g.fillStyle = COLORS.beatLine;
      g.fillRect(0, m.hitY + m.head / 2 - lineH / 2, w, lineH);
      if (!frozen) fx.drawOver(g, m, wall);
      if (!coarse) {
        g.fillStyle = 'rgba(255,255,255,.85)';
        g.textAlign = 'center';
        g.font = '700 ' + Math.round(Math.min(h * 0.028, m.lane * 0.22)) + 'px sans-serif';
        KEYS.forEach((k, l) => g.fillText(k.slice(-1), m.lane * (l + 0.5), h - Math.max(10, h * 0.03)));
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
    const coarse = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;

    function down(id, lane, point) {
      if (!active || owners.has(id)) return;
      const t = now();
      run.advance(t);
      pressedLanes.add(lane);
      const target = run.target(lane, t);
      // Tapping just before a key's window loses the key (Miss): no Bad for random tapping.
      if (!target && run.earlyMiss(lane, t)) {
        owners.set(id, { lane, hit: false });
        return;
      }
      // Same geometry as drawing, with slack below/above for thumbs near the line.
      // A hold already in progress in this lane (re-grabbed after a pause, while
      // the resume pre-roll redraws it higher up) takes a touch anywhere in its lane.
      // Below the target frames (the strip down to the screen edge) any touch in the lane
      // counts while its key is in time: thumbs rest low, and the lane lights up there.
      const valid =
        target &&
        (!point ||
          (run.holds.has(lane) && !run.holds.get(lane).broken) ||
          point.y >= metrics.hitY ||
          insideTile(tileBounds(target, t, metrics), point.x, point.y, metrics.head * 0.35));
      // Finger position in lanes (float) so slides can follow it.
      const x = point ? point.x / metrics.lane - 0.5 : lane;
      let hit = valid && run.press(lane, t, id, x);
      if (!hit && run.slideNear(x, t)) {
        // A finger joining a slide in progress (keyboard: the next key on its path).
        run.contacts.set(id, x);
        hit = 'slide';
      }
      owners.set(id, { lane, hit: Boolean(hit) });
      if (hit) {
        // Keys (and hold starts) get their effect from onJudge. A chord key pressed
        // while waiting for its partner shows no grade yet, only a soft glow.
        if (hit === 'hit' && run.waiting(target.id)) fx.glow(lane, performance.now());
        return;
      }
      // Before the first key has come onto the board a tap does nothing.
      const firstKey = map.notes[0];
      if (firstKey && tileBounds(firstKey, t, metrics).y + tileBounds(firstKey, t, metrics).h <= 0) return;
      // A tap on an empty part of the board, or on a key above one that is still
      // waiting: Wrong (−25 and the combo breaks).
      const spam = run.stray(t);
      fx.wrong(lane, metrics, performance.now());
      // Random tapping: a burst of Wrong taps costs a heart.
      if (spam && lives) {
        heartsLost++;
        fx.spam(lane, metrics, performance.now());
        if (heartsLost >= lives) outOfHearts = true;
      }
    }
    function up(id) {
      if (!owners.has(id)) return;
      const { lane, hit } = owners.get(id);
      owners.delete(id);
      if (![...owners.values()].some((o) => o.lane === lane)) pressedLanes.delete(lane);
      if (!active || !hit) return void run.contacts.delete(id);
      // Another finger still down in this lane keeps a hold going (engine checks contacts).
      const broke = run.release(lane, now(), id);
      if (broke && !dropped.has(broke.id)) {
        // Let go early: shown at once, not at the next checkpoint.
        dropped.add(broke.id);
        fx.dropped(broke.lane, metrics, performance.now());
      }
    }
    const laneOf = (e) => {
      const r = el.getBoundingClientRect();
      return Math.min(3, Math.max(0, Math.floor((4 * (e.clientX - r.left)) / r.width)));
    };
    const pointerDown = (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {}
      const r = el.getBoundingClientRect();
      down('p' + e.pointerId, laneOf(e), {
        x: ((e.clientX - r.left) * el.width) / r.width,
        y: ((e.clientY - r.top) * el.height) / r.height,
      });
    };
    const pointerUp = (e) => up('p' + e.pointerId);
    const pointerMove = (e) => {
      if (!owners.has('p' + e.pointerId)) return;
      const r = el.getBoundingClientRect();
      run.move('p' + e.pointerId, (4 * (e.clientX - r.left)) / r.width - 0.5);
    };
    const keyboard = (e) => {
      const lane = KEYS.indexOf(e.code);
      if (lane < 0) return;
      e.preventDefault();
      if (e.type === 'keyup') up('k' + e.code);
      else if (!e.repeat) down('k' + e.code, lane, null);
    };
    const pauseKey = (e) => {
      if (!active || (e.code !== 'Escape' && e.code !== 'Space')) return;
      e.preventDefault();
      halt();
    };
    const visibility = () => document.hidden && halt();
    const interruption = () => ctx.state !== 'running' && halt();
    const resize = new ResizeObserver(() => {
      const r = el.getBoundingClientRect(),
        d = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.max(1, Math.round(r.width * d));
      el.height = Math.max(1, Math.round(r.height * d));
      if (!active) draw(true);
    });
    resize.observe(el);
    controls.current = { play, halt };
    // Read-only view for the browser smoke test (scripts/piano-e2e.mjs); dev server only.
    if (import.meta.env.DEV) window.__pianoStage = { run, map, now, active: () => active, heartsLost: () => heartsLost };
    el.addEventListener('pointerdown', pointerDown);
    el.addEventListener('pointermove', pointerMove);
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, pointerUp);
    window.addEventListener('blur', halt);
    window.addEventListener('pagehide', halt);
    window.addEventListener('keydown', keyboard);
    window.addEventListener('keyup', keyboard);
    window.addEventListener('keydown', pauseKey);
    document.addEventListener('visibilitychange', visibility);
    ctx.addEventListener('statechange', interruption);
    setPaused(false);
    setStarted(false);
    play(false);
    return () => {
      stopped = true;
      active = false;
      stopSource();
      cancelAnimationFrame(raf);
      resize.disconnect();
      el.removeEventListener('pointerdown', pointerDown);
      el.removeEventListener('pointermove', pointerMove);
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.removeEventListener(ev, pointerUp);
      window.removeEventListener('blur', halt);
      window.removeEventListener('pagehide', halt);
      window.removeEventListener('keydown', keyboard);
      window.removeEventListener('keyup', keyboard);
      window.removeEventListener('keydown', pauseKey);
      document.removeEventListener('visibilitychange', visibility);
      ctx.removeEventListener('statechange', interruption);
    };
  }, [map, ctx, buffer]);

  // Tier rail (stars on Verse 1, crowns on Verse 2): full at the 3rd threshold.
  const thresholds = thresholdsOf(level),
    top = thresholds[2],
    // Crowns (75/88/95) start the rail at 50 % so the 2nd and 3rd do not overlap on a phone.
    floor = level === 'crown' ? 50 : 0,
    name = tierName(level),
    // Crowns: the 3rd also needs a clean run (the same rule as the result, stars.js earnedCrowns).
    tiers =
      level === 'crown'
        ? earnedCrowns({ accuracy: hud.rate, units: hud.units, Miss: hud.miss || 0, Wrong: hud.wrong || 0, Bad: hud.bad || 0, completed: true })
        : thresholds.filter((need) => hud.rate >= need).length,
    hearts = lives ? Math.max(0, lives - hud.misses) : null;
  return (
    <section className="piano-stage" aria-label={'Đang chơi ' + song.title}>
      <header className="piano-hud">
        <button className="piano-hud-pause" onClick={() => controls.current?.halt()} disabled={!started || paused} aria-label="Tạm dừng">
          <Icon name="pause" size={18} />
        </button>
        <div className="piano-hud-title">
          <span className="piano-hud-name">
            <strong>{song.baseTitle || song.title}</strong>
            {song.verseName && <span className="piano-hud-verse">{song.verseName}</span>}
          </span>
          {hearts !== null && (
            <span className="piano-hearts" role="img" aria-label={'Còn ' + hearts + ' trên ' + lives + ' trái tim'}>
              {Array.from({ length: lives }, (_, i) => (
                <i key={i + ':' + (i === hearts ? hud.misses : '')} className={i < hearts ? 'full' : i === hearts ? 'lost' : 'empty'}>
                  ♥
                </i>
              ))}
            </span>
          )}
        </div>
        <div className="piano-hud-score" aria-live="off">
          <b>{hud.score}</b>
          <small key={hud.combo} className={hud.combo > 1 ? 'piano-combo' : undefined}>{hud.combo > 1 ? 'Combo ' + hud.combo : ' '}</small>
        </div>
      </header>
      <StarRail
        className={'piano-star-rail' + (level === 'crown' ? ' crown' : '')}
        icon={level === 'crown' ? 'crown' : 'star'}
        progress={Math.max(0, Math.min(100, (100 * (hud.rate - floor)) / (top - floor)))}
        label={level === 'crown' ? 'Vương miện đang đạt' : 'Sao đang đạt'}
        valueText={tiers + ' trên 3 ' + name}
        milestones={thresholds.map((need, i) => ({
          label: i + 1 + ' ' + name,
          caption: '',
          title: i + 1 + ' ' + name + ': ' + need + '%',
          ariaLabel: i + 1 + ' ' + name + (i < tiers ? ' · đã đạt' : ''),
          reached: i < tiers,
          position: (100 * (need - floor)) / (top - floor),
        }))}
      />
      <div className="piano-hud-bar">
        <progress max="100" value={hud.pct} aria-label="Tiến độ bài" />
        <span className="piano-grade" role="status">
          {hud.countdown ? 'Chuẩn bị… ' + hud.countdown : ''}
        </span>
      </div>
      <canvas ref={canvas} aria-label="Bốn làn phím. Trên máy tính dùng D F J K." />
      {intro && hud.countdown > 0 && (
        <div className="piano-intro" role="status">
          {intro}
        </div>
      )}
      {paused && (
        <div className="piano-overlay" role="dialog" aria-modal="true" aria-label="Tạm dừng">
          <h2>Tạm dừng</h2>
          <button className="piano-primary" ref={resumeButton} onClick={() => controls.current?.play(true)}>
            Tiếp tục
          </button>
          <button onClick={onReplay}>Chơi lại</button>
          <button onClick={onBack}>Chọn bài khác</button>
          <button onClick={onHome}>Trang chủ</button>
          {document.fullscreenEnabled && (
            <button
              onClick={(e) =>
                e.currentTarget.closest('.piano-stage').requestFullscreen?.().catch(() => {})
              }
            >
              Toàn màn hình
            </button>
          )}
        </div>
      )}
    </section>
  );
}

