import React, { useEffect, useRef, useState } from 'react';
import { NoteHighwayRun } from './engine.js';
import { createRenderer } from './renderer.js';
import { asset } from './repository.js';
import { laneAt } from './perspective.js';
import { RANKS, rankFor } from './config.js';
import { slideLaneAt, SUSTAINED } from '../../../audio-worker/chart.mjs';
import Icon from '../../Icon';
import { enterFullscreen, fullscreenSupported, isFullscreen, onFullscreenChange, PORTRAIT_TOUCH, toggleFullscreen } from './fullscreen.js';

const KEYS = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];
const RESUME_PREROLL_MS = 1000;
const LABEL = { Perfect: 'PERFECT', Good: 'GOOD', Bad: 'BAD', Miss: 'MISS', Wrong: 'WRONG' };

/** id → every key of its chord (notes sharing one beat). */
function chordPartners(notes) {
  const out = new Map(),
    byBeat = new Map();
  for (const n of notes) (byBeat.get(n.atMs) || byBeat.set(n.atMs, []).get(n.atMs)).push(n);
  for (const group of byBeat.values()) if (group.length > 1) for (const n of group) out.set(n.id, group);
  return out;
}

/** Lead-in before the first audio sample so the first note travels the whole highway. */
export const leadIn = (chart) => Math.max(1500, chart.approachMs + 700 - (chart.notes[0]?.atMs ?? Infinity));

// Where an accuracy sits on the gauge: the rank marks are spread evenly (S 90 and A 85 sit close
// on a plain 0–100 scale), the bar moving linearly between two marks.
const KNOTS = [
  [0, 0],
  [50, 22],
  [70, 46],
  [85, 70],
  [90, 92],
  [100, 100],
];
export function gaugeAt(percent) {
  const p = Math.min(100, Math.max(0, percent));
  for (let i = 1; i < KNOTS.length; i++) {
    const [a, x] = KNOTS[i - 1],
      [b, y] = KNOTS[i];
    if (p <= b) return x + ((p - a) / (b - a)) * (y - x);
  }
  return 100;
}

export function RankGauge({ percent }) {
  const rank = rankFor(percent),
    marks = [...RANKS].reverse();
  return (
    <div className="nh-rank" role="img" aria-label={'Hạng hiện tại ' + rank}>
      <b className={'nh-rank-letter rank-' + rank}>{rank}</b>
      <span className="nh-rank-track">
        <i style={{ width: gaugeAt(percent) + '%' }} />
        {marks.slice(1).map((m) => (
          <em key={m.rank} style={{ left: gaugeAt(m.min) + '%' }} className={percent >= m.min ? 'on' : ''}>
            {m.rank}
          </em>
        ))}
      </span>
    </div>
  );
}

/**
 * The play screen. chart: a Note Highway chart; buffer: the decoded MP3; ctx: its AudioContext.
 * autoplay: the stage plays itself (Admin preview). low: low graphics mode (also switched on
 * automatically when frames get slow). landscape: a phone held upright cannot play (Admin setting
 * noteHighway.lockLandscape): the song waits, or pauses, behind a "turn your phone" screen.
 */
export default function HighwayStage({ song, chart, ctx, buffer, onFinish, onBack, onHome, onReplay, autoplay = false, low: lowInitial = false, onLowChange, title, landscape = false }) {
  const canvas = useRef(null),
    controls = useRef(null),
    [paused, setPaused] = useState(false),
    [started, setStarted] = useState(false),
    [low, setLow] = useState(lowInitial),
    [full, setFull] = useState(isFullscreen),
    [upright, setUpright] = useState(() => landscape && matchMedia(PORTRAIT_TOUCH).matches),
    [hud, setHud] = useState({ score: 0, combo: 0, pct: 0, percent: 0, countdown: 0, judge: null, judgeKey: 0 });
  const lowRef = useRef(low);
  lowRef.current = low;
  const blockedRef = useRef(upright);
  blockedRef.current = upright;
  useEffect(() => onFullscreenChange(setFull), []);
  const fullscreen = (e) => {
    e.currentTarget.blur(); // keep Space / Enter for the game, not this button
    toggleFullscreen(landscape).then(setFull);
  };
  // Phones held upright cannot play when Admin locks landscape: pause, and start once turned sideways.
  useEffect(() => {
    if (!landscape) return;
    const mq = matchMedia(PORTRAIT_TOUCH);
    const sync = () => {
      blockedRef.current = mq.matches;
      setUpright(mq.matches);
      if (mq.matches) controls.current?.halt();
      else controls.current?.begin();
    };
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [landscape]);

  useEffect(() => {
    const el = canvas.current,
      run = new NoteHighwayRun(chart),
      reduced = matchMedia('(prefers-reduced-motion: reduce)').matches,
      R = createRenderer(el, chart, { reduced }),
      owners = new Map(),
      pressed = new Set(),
      missAt = new Map(),
      partner = chordPartners(chart.notes),
      correction = Math.round(((ctx.outputLatency || 0) + (ctx.baseLatency || 0)) * 1000),
      lead = leadIn(chart),
      bot = { next: 0, down: new Map() }; // autoplay: lane → { note, id }
    R.setLow(lowRef.current);
    // The song's cover lights the stage screens (same image and cache as the song list).
    if (song.cover)
      asset(song, 'jpg')
        .then((url) => {
          const img = new Image();
          img.onload = () => R.setCover(img);
          img.src = url;
        })
        .catch(() => {});
    let source = null,
      raf = 0,
      active = false,
      stopped = false,
      everStarted = false,
      position = -lead, // game clock (ms on the MP3 clock; negative = lead-in)
      ctxAt = 0,
      basePos = 0,
      lastHud = -Infinity,
      judgeKey = 0,
      slow = 0, // consecutive slow frames (adaptive low graphics)
      lastWall = 0;
    run.onJudge = (note, grade, t, kind) => {
      const wall = performance.now();
      if (grade === 'Miss') {
        if (kind === 'start') missAt.set(note.id, wall);
        return;
      }
      if (kind === 'start') R.burst(note.lane, grade, wall);
      else if (t >= note.atMs + note.durationMs - 1) R.burst(note.type === 'slide' ? note.toLane : note.lane, 'Perfect', wall);
    };
    const clock = () => (active ? basePos + (ctx.currentTime - ctxAt) * 1000 : position);
    const now = () => clock() - correction;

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
      onFinish?.({ ...run.result(), completed: true });
    }
    function halt() {
      if (!active || stopped) return;
      position = clock();
      active = false;
      stopSource();
      run.suspend();
      owners.clear();
      pressed.clear();
      bot.down.clear();
      R.clearBursts();
      cancelAnimationFrame(raf);
      paint(true);
      setPaused(true);
    }
    async function play(resume = false) {
      if (active || stopped || blockedRef.current) return;
      try {
        await ctx.resume();
      } catch {}
      if (active || stopped) return;
      if (document.hidden || ctx.state !== 'running') {
        setPaused(true);
        return;
      }
      if (position >= chart.durationMs) return finish();
      const pre = resume ? RESUME_PREROLL_MS : 0,
        startCtx = ctx.currentTime + 0.08;
      basePos = position - pre;
      ctxAt = startCtx;
      const audioFrom = Math.max(0, position),
        audioAtCtx = startCtx + (audioFrom - basePos) / 1000;
      source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.onended = () => {
        if (active && !stopped && clock() >= chart.durationMs - 50) finish();
      };
      // The whole MP3, from where the clock is to its end: never cut, never two sources.
      source.start(audioAtCtx, audioFrom / 1000);
      active = true;
      lastHud = -Infinity;
      lastWall = 0;
      setPaused(false);
      setStarted(true);
      everStarted = true;
      raf = requestAnimationFrame(frame);
    }
    function autoplayTo(t) {
      // Presses every key exactly on its beat (Admin preview and the browser test).
      for (const [lane, d] of bot.down) {
        const n = d.note,
          end = n.atMs + n.durationMs;
        if (n.type === 'slide') run.move(d.id, slideLaneAt(n, Math.min(t, end)));
        if (t >= end) {
          // Score the last checkpoint with the finger still down, then lift it (as a player does).
          run.advance(end);
          run.release(lane, end, d.id);
          bot.down.delete(lane);
        }
      }
      while (bot.next < chart.notes.length && chart.notes[bot.next].atMs <= t) {
        const n = chart.notes[bot.next++];
        if (run.done.has(n.id)) continue;
        const id = 'bot' + n.id;
        if (run.press(n.lane, n.atMs, id, n.lane) && SUSTAINED.has(n.type)) bot.down.set(n.lane, { note: n, id });
        else run.contacts.delete(id);
      }
    }
    function frame(wall) {
      if (!active) return;
      const t = now();
      if (autoplay) autoplayTo(t);
      run.advance(t);
      paint(false, wall);
      // Adaptive quality: ~1.5 s of slow frames switches to low graphics.
      if (lastWall && !lowRef.current) {
        slow = wall - lastWall > 26 ? slow + 1 : Math.max(0, slow - 2);
        if (slow > 90) {
          setLow(true);
          onLowChange?.(true, 'auto');
        }
      }
      lastWall = wall;
      if (t - lastHud >= 90 || run.feedbackAt > lastHud) {
        if (run.feedbackAt > lastHud && run.feedback) judgeKey++;
        lastHud = t;
        setHud({
          score: run.score,
          combo: run.combo,
          pct: Math.min(100, Math.max(0, (100 * t) / chart.durationMs)),
          percent: run.percent,
          countdown: t < 0 ? Math.ceil(-t / 1000) : 0,
          judge: run.feedback && t - run.feedbackAt < 600 ? run.feedback : null,
          judgeKey,
        });
      }
      if (clock() >= chart.durationMs + 350) return finish();
      raf = requestAnimationFrame(frame);
    }
    function paint(frozen, wall = performance.now()) {
      const t = frozen ? position - correction : now();
      const nextOff = [0, 1, 2, 3].map((l) => {
        const n = run.lanes[l][run.index[l]];
        return n ? Math.abs(t - n.atMs) : Infinity;
      });
      R.draw(t, { notes: chart.notes, approachMs: chart.approachMs, run, missAt, partner, wall, pressed, nextOff, window: run.window });
    }

    function down(id, lane, x) {
      if (!active || owners.has(id) || autoplay) return;
      const t = now();
      run.advance(t);
      pressed.add(lane);
      const target = run.target(lane, t);
      // A tap just before a key's window loses the key (the Piano Tiles anti-guessing rule).
      if (!target && run.earlyMiss(lane, t)) {
        owners.set(id, { lane, hit: false });
        return;
      }
      let hit = target && run.press(lane, t, id, x);
      if (!hit && run.slideNear(x, t)) {
        run.contacts.set(id, x);
        hit = 'slide';
      }
      owners.set(id, { lane, hit: Boolean(hit) });
      if (hit) return;
      // A tap that matches no key: Wrong (−25, combo breaks). The music never stops.
      run.stray(t);
      R.burst(lane, 'Wrong', performance.now());
    }
    function up(id) {
      if (!owners.has(id)) return;
      const { lane, hit } = owners.get(id);
      owners.delete(id);
      if (![...owners.values()].some((o) => o.lane === lane)) pressed.delete(lane);
      if (!active || !hit) return void run.contacts.delete(id);
      run.release(lane, now(), id);
    }
    const point = (e) => {
      const r = el.getBoundingClientRect();
      return { x: ((e.clientX - r.left) * el.width) / r.width, y: ((e.clientY - r.top) * el.height) / r.height };
    };
    const laneOfPoint = (p) => {
      // Touches are read on the judgement line's band: the lane under the finger,
      // measured where the highway is (fat fingers outside the edge count for the edge lane).
      const L = R.layout,
        y = Math.max(L.judgeY - L.h * 0.25, p.y);
      return laneAt(L, p.x, y);
    };
    const pointerDown = (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {}
      const x = laneOfPoint(point(e));
      down('p' + e.pointerId, Math.max(0, Math.min(3, Math.round(x))), Math.max(-0.5, Math.min(3.5, x)));
    };
    const pointerMove = (e) => {
      if (!owners.has('p' + e.pointerId)) return;
      run.move('p' + e.pointerId, Math.max(-0.5, Math.min(3.5, laneOfPoint(point(e)))));
    };
    const pointerUp = (e) => up('p' + e.pointerId);
    const keyboard = (e) => {
      const lane = KEYS.indexOf(e.code);
      if (lane < 0) return;
      e.preventDefault();
      if (e.type === 'keyup') up('k' + e.code);
      else if (!e.repeat) down('k' + e.code, lane, lane);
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
        d = Math.min(lowRef.current ? 1.25 : 2, window.devicePixelRatio || 1);
      el.width = Math.max(1, Math.round(r.width * d));
      el.height = Math.max(1, Math.round(r.height * d));
      R.resize(el.width, el.height);
      if (!active) paint(true);
    });
    resize.observe(el);
    controls.current = {
      play,
      halt,
      // First start, once the phone is turned sideways (a later turn leaves the pause menu to the player).
      begin: () => !everStarted && play(false),
      setLow(v) {
        R.setLow(v);
        if (!active) paint(true);
      },
    };
    if (import.meta.env.DEV) window.__noteHighway = { run, chart, now, active: () => active, autoplay };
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
    if (!blockedRef.current) play(false);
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
      if (import.meta.env.DEV && window.__noteHighway?.run === run) delete window.__noteHighway;
    };
  }, [chart, ctx, buffer, autoplay]);

  useEffect(() => {
    controls.current?.setLow(low);
  }, [low]);

  const toggleLow = () => {
    setLow((v) => {
      onLowChange?.(!v, 'manual');
      return !v;
    });
  };

  return (
    <section className={'nh-stage' + (low ? ' nh-low' : '')} aria-label={'Đang chơi ' + song.title}>
      <canvas ref={canvas} aria-label="Bốn làn nốt. Trên máy tính dùng phím D F J K." />
      <div className="nh-progress" aria-hidden="true">
        <span style={{ width: hud.pct + '%' }} />
      </div>
      <header className="nh-hud">
        <div className="nh-score">
          <small>SCORE</small>
          <b>{hud.score.toLocaleString('vi-VN')}</b>
          <RankGauge percent={hud.percent} />
        </div>
        <div className="nh-song">
          <strong>{title || song.title}</strong>
          <small>{song.artist}</small>
        </div>
        <div className="nh-tools">
          {fullscreenSupported() && (
            <button className="nh-tool" onClick={fullscreen} aria-label={full ? 'Thoát toàn màn hình' : 'Toàn màn hình'} aria-pressed={full}>
              <Icon name={full ? 'minimize' : 'maximize'} size={20} />
            </button>
          )}
          <button className="nh-tool nh-pause" onClick={() => controls.current?.halt()} disabled={!started || paused} aria-label="Tạm dừng">
            <Icon name="pause" size={20} />
          </button>
        </div>
      </header>
      <div className={'nh-combo' + (hud.combo > 1 ? ' on' : '')} aria-hidden={hud.combo < 2}>
        <small>COMBO</small>
        <b key={hud.combo}>{hud.combo}</b>
      </div>
      {hud.judge && (
        <div key={hud.judgeKey} className={'nh-judge grade-' + hud.judge} role="status">
          {LABEL[hud.judge]}
        </div>
      )}
      {hud.countdown > 0 && (
        <div className="nh-countdown" role="status">
          {hud.countdown}
        </div>
      )}
      {autoplay && <p className="nh-autoplay">Tự chơi · xem trước</p>}
      {paused && (
        <div className="nh-overlay" role="dialog" aria-label="Tạm dừng">
          <h2>Tạm dừng</h2>
          <button className="nh-primary" onClick={() => controls.current?.play(true)}>
            Tiếp tục
          </button>
          <button onClick={onReplay}>Chơi lại từ đầu</button>
          <button onClick={onBack}>Chọn bài khác</button>
          {onHome && <button onClick={onHome}>Trang chủ</button>}
          <button aria-pressed={low} onClick={toggleLow}>
            Đồ họa nhẹ: {low ? 'Bật' : 'Tắt'}
          </button>
          {fullscreenSupported() && <button onClick={fullscreen}>{full ? 'Thoát toàn màn hình' : 'Toàn màn hình'}</button>}
        </div>
      )}
      {upright && (
        <div className="nh-rotate" role="dialog" aria-label="Xoay ngang điện thoại">
          <div className="nh-rotate-phone" aria-hidden="true">
            <span />
          </div>
          <h2>Chim cá xoay ngang điện thoại nha!</h2>
          <p>Đêm Diễn chơi màn hình ngang, bốn làn phím rộng hơn và dễ chạm hơn. Xoay máy xong là chú Thơm lên hát liền.</p>
          {fullscreenSupported() && !full && (
            <button className="nh-primary" onClick={() => enterFullscreen(true).then(setFull)}>
              Mở toàn màn hình
            </button>
          )}
          <button onClick={onBack}>Chọn bài khác</button>
        </div>
      )}
    </section>
  );
}
