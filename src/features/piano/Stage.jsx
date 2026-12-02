import React, { useEffect, useRef, useState } from 'react';
import { PianoRun } from './engine.js';
import { earnedStars, STAR_THRESHOLDS } from './stars.js';
import StarRail from '../../components/StarRail.jsx';
import { boardMetrics, tileBounds as bounds, insideTile, laneGaps, offscreenMs } from './tiles.js';
import { leadInMs } from './sections.js';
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
};

export const HEARTS = 5;

/**
 * lives: misses allowed before the run ends (null = unlimited, e.g. Admin test play).
 * Audio latency is corrected automatically from the device (no player setting).
 */
export default function Stage({ song, map, ctx, buffer, onFinish, onBack, onHome, onReplay, lives = HEARTS }) {
  const canvas = useRef(null),
    controls = useRef(null),
    [paused, setPaused] = useState(false),
    [started, setStarted] = useState(false),
    [hud, setHud] = useState({ score: 0, combo: 0, pct: 0, rate: 0, misses: 0 });
  const correction = useRef(0);
  correction.current = Math.round(((ctx.outputLatency || 0) + (ctx.baseLatency || 0)) * 1000);

  useEffect(() => {
    const el = canvas.current,
      g = el.getContext('2d'),
      run = new PianoRun(map),
      owners = new Map(),
      missAt = new Map(),
      reduced = matchMedia('(prefers-reduced-motion: reduce)').matches,
      fx = createEffects({ reduced }),
      pressedLanes = new Set(),
      gaps = laneGaps(map.notes),
      tileBounds = (n, t, m) => bounds(n, t, m, gaps.get(n.id)),
      lead = leadInMs(map);
    // Tiles are tappable from the moment they appear until they fall off the board.
    run.early = Math.max(run.window, map.approachMs);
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
      wrong = 0,
      outOfHearts = false,
      metrics = boardMetrics(1, 1, map.approachMs);
    // Every judgement (taps, hold ends, misses) drives the board effects.
    run.onJudge = (note, grade, t) => {
      const wall = performance.now(),
        rect = tileBounds(note, Math.max(note.atMs, Math.min(t, note.atMs + run.late)), metrics);
      if (grade === 'Miss') {
        missAt.set(note.id, wall);
        fx.miss(rect, note.lane, metrics, wall);
        if (lives && run.counts.Miss >= lives) outOfHearts = true;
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
      onFinish({ ...run.result(), wrong });
    }
    /** Last heart lost: the run ends where it is (the rest of the song is not judged). */
    function fail(t) {
      if (stopped) return;
      stopped = true;
      active = false;
      cancelAnimationFrame(raf);
      stopSource();
      onFinish({ ...run.result(), wrong, failed: true, reachedMs: Math.max(0, Math.round(t)) });
    }
    function halt() {
      if (!active || stopped) return;
      position = clock();
      active = false;
      stopSource();
      run.suspend(position - correction.current);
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
      source.onended = () => {
        if (active && !stopped && clock() >= map.durationMs - 50) finish();
      };
      source.start(audioAtCtx, ((map.startMs || 0) + audioFrom) / 1000, Math.max(0.05, (map.durationMs - audioFrom) / 1000));
      active = true;
      first = 0;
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
          misses: run.counts.Miss,
          countdown: t < 0 ? Math.ceil(-t / 1000) : 0,
        });
      }
      if (outOfHearts) return fail(t);
      if (clock() >= map.durationMs + 350) return finish();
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
      const m = metrics,
        t = frozen ? position - correction.current : now();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, w, h);
      const shake = frozen ? 0 : fx.offset(wall);
      if (shake) g.translate(shake, 0);
      run.late = Math.max(run.window, offscreenMs(m));
      // Board: soft sky gradient with thin white lane lines.
      g.fillStyle = tileGradient(0, h, COLORS.skyTop, COLORS.skyBottom);
      g.fillRect(-10, 0, w + 20, h);
      for (let l = 0; l < 4; l++)
        if (pressedLanes.has(l)) {
          g.fillStyle = tileGradient(h, 0, COLORS.press, 'rgba(255,255,255,0)');
          g.fillRect(l * m.lane, 0, m.lane, h);
        }
      for (let l = 1; l < 4; l++) {
        g.fillStyle = COLORS.divider;
        g.fillRect(l * m.lane - Math.max(0.5, w / 800), 0, Math.max(1, w / 400), h);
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
        const flashing = missed && wall - (missAt.get(n.id) ?? -1e9) < 260,
          missColor = flashing ? COLORS.missFlash : COLORS.missed;
        if (n.durationMs > 0) {
          // A long black bar; while held it lights up and is consumed at the hit line.
          const bottom = hold ? Math.min(r.y + r.h, m.hitY + r.head / 2) : r.y + r.h,
            holding = hold && hold.since != null,
            top = r.y,
            bodyH = Math.max(r.head * 0.5, bottom - top);
          if (holding) {
            g.fillStyle = tileGradient(top, bottom, COLORS.heldTop, COLORS.heldBottom);
            g.fillRect(r.x, top, r.w, bodyH);
            if (!frozen) fx.holding(n.lane, m, wall);
          } else {
            g.fillStyle = missed ? missColor : COLORS.holdBody;
            g.fillRect(r.x, top, r.w, bodyH);
            if (!missed) {
              const sw = Math.max(3, r.w * 0.05);
              g.fillStyle = COLORS.holdStripe;
              g.fillRect(r.x + r.w / 2 - sw / 2, top + sw, sw, Math.max(0, bodyH - r.head - sw));
              g.beginPath();
              g.arc(r.x + r.w / 2, top + sw * 1.5, sw, 0, Math.PI * 2);
              g.fill();
            }
          }
          const headY = bottom - r.head;
          g.fillStyle = missed ? missColor : holding ? COLORS.heldBottom : COLORS.tile;
          g.fillRect(r.x, headY, r.w, r.head);
        } else {
          g.fillStyle = missed ? missColor : COLORS.tile;
          g.fillRect(r.x, r.y, r.w, r.h);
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
      // Same geometry as drawing, with slack below/above for thumbs near the line.
      const valid =
        target && (!point || insideTile(tileBounds(target, t, metrics), point.x, point.y, metrics.head * 0.35));
      const hit = valid && run.press(lane, t);
      owners.set(id, { lane, hit: Boolean(hit) });
      if (hit) {
        // Taps get their effect from onJudge; a hold lights up as soon as it is grabbed.
        if (hit === 'hit' && target.durationMs > 0)
          fx.hit(tileBounds(target, t, metrics), lane, run.holds.get(lane)?.pressGrade || 'Good', metrics, performance.now(), {
            ghost: false,
          });
        return;
      }
      // A tap on an empty part of the board, or on a key above one that is still
      // waiting, breaks the combo (no Miss is recorded).
      wrong++;
      run.stray(t);
      fx.wrong(lane, performance.now());
    }
    function up(id) {
      if (!owners.has(id)) return;
      const { lane, hit } = owners.get(id);
      owners.delete(id);
      if (![...owners.values()].some((o) => o.lane === lane)) pressedLanes.delete(lane);
      if (active && hit) run.release(lane, now());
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
    const keyboard = (e) => {
      const lane = KEYS.indexOf(e.code);
      if (lane < 0) return;
      e.preventDefault();
      if (e.type === 'keyup') up('k' + e.code);
      else if (!e.repeat) down('k' + e.code, lane, null);
    };
    const pauseKey = (e) => {
      if (e.code === 'Escape' || e.code === 'Space') {
        e.preventDefault();
        if (active) halt();
      }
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
    if (import.meta.env.DEV) window.__pianoStage = { run, map, now, active: () => active };
    el.addEventListener('pointerdown', pointerDown);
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

  // Star rail: the fill reaches the 3rd star at 95 % of the maximum score.
  const top = STAR_THRESHOLDS[2],
    stars = earnedStars(hud.rate),
    hearts = lives ? Math.max(0, lives - hud.misses) : null;
  return (
    <section className="piano-stage" aria-label={'Đang chơi ' + song.title}>
      <header className="piano-hud">
        <button className="piano-hud-pause" onClick={() => controls.current?.halt()} disabled={!started || paused} aria-label="Tạm dừng">
          <Icon name="pause" size={18} />
        </button>
        <div className="piano-hud-title">
          <strong>{song.title}</strong>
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
        className="piano-star-rail"
        progress={Math.min(100, (100 * hud.rate) / top)}
        label="Sao đang đạt"
        valueText={stars + ' trên 3 sao'}
        milestones={STAR_THRESHOLDS.map((need, i) => ({
          label: i + 1 + ' sao',
          caption: '',
          title: i + 1 + ' sao: gom đủ ' + need + '% số dép tối đa của bài',
          ariaLabel: i + 1 + ' sao' + (hud.rate >= need ? ' · đã đạt' : ''),
          reached: hud.rate >= need,
          position: (100 * need) / top,
        }))}
      />
      <div className="piano-hud-bar">
        <progress max="100" value={hud.pct} aria-label="Tiến độ bài" />
        <span className="piano-grade" role="status">
          {hud.countdown ? 'Chuẩn bị… ' + hud.countdown : ''}
        </span>
      </div>
      <canvas ref={canvas} aria-label="Bốn làn phím. Trên máy tính dùng D F J K." />
      {paused && (
        <div className="piano-overlay" role="dialog" aria-label="Tạm dừng">
          <h2>Tạm dừng</h2>
          <button className="piano-primary" onClick={() => controls.current?.play(true)}>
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

