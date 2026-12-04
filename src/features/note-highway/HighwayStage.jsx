import React, { useEffect, useRef, useState } from 'react';
import { NoteHighwayRun } from './engine.js';
import { createRenderer } from './renderer.js';
import { asset } from './repository.js';
import { laneAt } from './perspective.js';
import { RANKS, rankFor } from './config.js';
import { slideLaneAt, SUSTAINED } from '../../../audio-worker/chart.mjs';
import Icon from '../../Icon';
import { enterFullscreen, fullscreenSupported, isFullscreen, onFullscreenChange, PORTRAIT_TOUCH, toggleFullscreen } from './fullscreen.js';
import { thomPhotos } from './thom.js';
import { useTerminology } from '../../mvc/terminology/views/TerminologyProvider.jsx';
import { unit } from '../../mvc/terminology/controller/terminologyController.js';

const KEYS = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];
const RESUME_PREROLL_MS = 1000;
// Judgements in the players' language (the result note uses the same words).
export const LABEL = { Perfect: 'Tuyệt!', Good: 'Tốt', Bad: 'Hơi lệch', Miss: 'Trượt', Wrong: 'Nhầm phím' };
// The live rank waits for a few keys: one early Miss must not read as a D.
const RANK_AFTER = 10;
const KEY_LETTERS = ['D', 'F', 'J', 'K'];

/** Focus goes into an open dialog, Tab stays inside it. */
function useDialogFocus(open, box) {
  useEffect(() => {
    if (!open || !box.current) return;
    const el = box.current,
      items = () => [...el.querySelectorAll('button:not(:disabled)')];
    items()[0]?.focus({ preventScroll: true });
    const trap = (e) => {
      if (e.key !== 'Tab') return;
      const list = items();
      if (!list.length) return;
      const first = list[0],
        last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    el.addEventListener('keydown', trap);
    return () => el.removeEventListener('keydown', trap);
  }, [open, box]);
}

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

/** percent: accuracy over the keys judged so far; ready: enough keys judged to show a rank. */
export function RankGauge({ percent, ready = true }) {
  const rank = rankFor(percent),
    marks = [...RANKS].reverse();
  return (
    <div className="nh-rank" role="img" aria-label={ready ? 'Hạng hiện tại ' + rank : 'Hạng hiện tại: đang tính'}>
      <b className={'nh-rank-letter ' + (ready ? 'rank-' + rank : 'is-wait')}>{ready ? rank : '–'}</b>
      <span className="nh-rank-track">
        <i style={{ width: (ready ? gaugeAt(percent) : 0) + '%' }} />
        {marks.slice(1).map((m) => (
          <em key={m.rank} style={{ left: gaugeAt(m.min) + '%' }} className={ready && percent >= m.min ? 'on' : ''}>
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
    [sides, setSides] = useState([]), // side screens in CSS px, from the renderer's layout
    [upright, setUpright] = useState(() => landscape && matchMedia(PORTRAIT_TOUCH).matches),
    [hud, setHud] = useState({ score: 0, combo: 0, pct: 0, percent: 0, judged: 0, countdown: 0, judge: null, judgeKey: 0 });
  const terminology = useTerminology(),
    dep = unit('dep', terminology),
    scoreLabel = dep[0].toLocaleUpperCase('vi-VN') + dep.slice(1);
  const pauseBox = useRef(null),
    rotateBox = useRef(null);
  // A phone turned upright mid-song shows only the rotate screen, never both dialogs.
  useDialogFocus(paused && !upright, pauseBox);
  useDialogFocus(upright, rotateBox);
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
      // Keyboard players see D F J K under the lanes; touch screens do not.
      R = createRenderer(el, chart, { reduced, keys: matchMedia('(pointer: fine)').matches ? KEY_LETTERS : null }),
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
    // Thơm on the two side screens (the big screen is the LED wall).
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
          percent: run.livePercent,
          judged: run.judged,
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
    // Esc or P pauses (not Space: a thumb resting on it between D F J K would stop the song).
    const pauseKey = (e) => {
      if ((e.code === 'Escape' || e.code === 'KeyP') && active) {
        e.preventDefault();
        halt();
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
      const k = r.width / el.width; // canvas px → CSS px
      setSides(R.sides.map((s) => ({ left: s.x * k, top: s.y * k, width: s.w * k, height: s.h * k })));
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
      {sides.map((box, i) => (
        <div key={i} className={'nh-side nh-side-' + i} style={box} aria-hidden="true">
          <img alt="" decoding="async" src={thomPhotos(song.id).sides[i]} />
        </div>
      ))}
      <div className="nh-progress" aria-hidden="true">
        <span style={{ width: hud.pct + '%' }} />
      </div>
      <header className="nh-hud">
        <div className="nh-score">
          <small>{scoreLabel}</small>
          <b>{hud.score.toLocaleString('vi-VN')}</b>
          <RankGauge percent={hud.percent} ready={hud.judged >= RANK_AFTER} />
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
        <div key={hud.judgeKey} className={'nh-judge grade-' + hud.judge} aria-hidden="true">
          {LABEL[hud.judge]}
        </div>
      )}
      {hud.countdown > 0 && (
        <div className="nh-countdown" role="status">
          {hud.countdown}
        </div>
      )}
      {autoplay && <p className="nh-autoplay">Tự chơi · xem trước</p>}
      {paused && !upright && (
        <div className="nh-overlay" role="dialog" aria-modal="true" aria-labelledby="nh-pause-title" ref={pauseBox}>
          <div className="nh-pause-card">
            <h2 id="nh-pause-title">Tạm dừng</h2>
            <button className="nh-primary" onClick={() => controls.current?.play(true)}>
              <Icon name="play" size={18} /> Tiếp tục
            </button>
            <div className="nh-pause-row">
              <button onClick={onReplay}>Chơi lại từ đầu</button>
              <button onClick={onBack}>Chọn bài khác</button>
            </div>
            <div className="nh-pause-quiet">
              {onHome && <button onClick={onHome}>Trang chủ</button>}
              <button aria-pressed={low} onClick={toggleLow}>
                Đồ họa nhẹ: {low ? 'Bật' : 'Tắt'}
              </button>
              {fullscreenSupported() && <button onClick={fullscreen}>{full ? 'Thoát toàn màn hình' : 'Toàn màn hình'}</button>}
            </div>
          </div>
        </div>
      )}
      {upright && (
        <div className="nh-rotate" role="dialog" aria-modal="true" aria-labelledby="nh-rotate-title" ref={rotateBox}>
          <div className="nh-rotate-art" aria-hidden="true">
            <img className="nh-rotate-thom" alt="" src={thomPhotos(song.id).main} />
            <div className="nh-rotate-phone">
              <span />
            </div>
          </div>
          <h2 id="nh-rotate-title">Chim cá xoay ngang điện thoại nha!</h2>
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
