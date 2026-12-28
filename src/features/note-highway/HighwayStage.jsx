import React, { useEffect, useRef, useState } from 'react';
import { NoteHighwayRun } from './engine.js';
import { createRenderer, cheerFor } from './renderer.js';
import { asset } from './repository.js';
import { laneAt } from './perspective.js';
import { RANKS, rankFor, COUNT_MS } from './config.js';
import { slideLaneAt, SUSTAINED } from '../../../audio-worker/chart.mjs';
import Icon from '../../Icon';
import { enterFullscreen, fullscreenSupported, isFullscreen, isPhone, onFullscreenChange, PORTRAIT_TOUCH, toggleFullscreen } from './fullscreen.js';
import { thomPhotos, sectionsOf, sidePhotos } from './thom.js';
import Mascots from './Mascots.jsx';
import { useTerminology } from '../../mvc/terminology/views/TerminologyProvider.jsx';
import { unit } from '../../mvc/terminology/controller/terminologyController.js';

const KEYS = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];
// After a pause the crowd counts back in ("3… 2… 1… Chú Thơm ơi!") while the keys roll up again.
const RESUME_PREROLL_MS = COUNT_MS;
const COUNT_WORDS = ['3', '2', '1', 'Chú Thơm ơi!'];
// Judgements in the players' language (the result note uses the same words).
export const LABEL = { Perfect: 'Tuyệt!', Good: 'Tốt', Bad: 'Hơi lệch', Miss: 'Trượt', Wrong: 'Nhầm phím' };
/** Keys whose points Fever doubles. */
const FEVER_GRADES = new Set(['Perfect', 'Good', 'Bad']);
// The live rank waits for a few keys: one early Miss must not read as a D.
const RANK_AFTER = 10;
/** Keys or fingers: a mouse or trackpad means a keyboard is at hand. */
const FINE = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;
// The bow at the end of a song, before the result (held still with reduced motion).
const BOW_MS = 1500;
const KEY_LETTERS = ['D', 'F', 'J', 'K'];
const GHOST_KEY = 'thom-note-highway-ghost-v1';
const GHOST_STEP = 2000;
/** The best run of this chart on this device: { score, line: score at the end of each 2 s }. */
function loadGhost(key) {
  try {
    const g = JSON.parse(localStorage.getItem(GHOST_KEY) || '{}')[key];
    return g && Array.isArray(g.line) ? g : null;
  } catch {
    return null;
  }
}
function saveGhost(key, ghost) {
  try {
    const all = JSON.parse(localStorage.getItem(GHOST_KEY) || '{}');
    all[key] = ghost;
    localStorage.setItem(GHOST_KEY, JSON.stringify(all));
  } catch {}
}
/** A small drawn arrow: up (ahead of the best run) or down (behind it). */
const Arrow = ({ up }) => (
  <svg viewBox="0 0 10 10" width="0.8em" height="0.8em" aria-hidden="true">
    <path d={up ? 'M5 1.5 9 8H1z' : 'M5 8.5 1 2h8z'} fill="currentColor" />
  </svg>
);
/** A heart sticker: one "fan cứu combo" in hand. */
const Heart = () => (
  <svg viewBox="0 0 20 18" width="18" height="16" aria-hidden="true">
    <path d="M10 17 2.2 9.6A4.8 4.8 0 0 1 10 3.3a4.8 4.8 0 0 1 7.8 6.3z" fill="#ff9ec7" stroke="#1a1030" strokeWidth="1.6" strokeLinejoin="round" />
  </svg>
);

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

/** Each heart key hit sends a few hearts up from the mascots (keyed so every hit plays again). */
function MascotLove({ love }) {
  if (!love) return null;
  return (
    <div key={love} className="nh-love" aria-hidden="true">
      {[0, 1].map((i) => (
        <span key={i} className={'nh-love-' + i}>
          <i>♥</i>
          <i>♥</i>
          <i>♥</i>
        </span>
      ))}
    </div>
  );
}

/** id → every key of its chord (notes sharing one beat). */
function chordPartners(notes) {
  const out = new Map(),
    byBeat = new Map();
  for (const n of notes) (byBeat.get(n.atMs) || byBeat.set(n.atMs, []).get(n.atMs)).push(n);
  for (const group of byBeat.values()) if (group.length > 1) for (const n of group) out.set(n.id, group);
  return out;
}

/** Lead-in before the first audio sample: room for the crowd's countdown, and the first note travels the whole highway. */
export const leadIn = (chart) => Math.max(COUNT_MS + 400, chart.approachMs + 700 - (chart.notes[0]?.atMs ?? Infinity));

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
      <b className={'nh-rank-letter ' + (ready ? 'rank-' + rank : 'is-wait')}>{ready ? rank : '…'}</b>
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
export default function HighwayStage({ song, chart, ctx, buffer, onFinish, onBack, onHome, onReplay, autoplay = false, low: lowInitial = false, onLowChange, title, landscape = false, theme = 'concert', manualFever = false }) {
  const canvas = useRef(null),
    fxCanvas = useRef(null), // confetti, over Thơm's photos
    controls = useRef(null),
    [paused, setPaused] = useState(false),
    [started, setStarted] = useState(false),
    [low, setLow] = useState(lowInitial),
    [full, setFull] = useState(isFullscreen),
    [sides, setSides] = useState([]), // side screens in CSS px, from the renderer's layout
    [judgeTop, setJudgeTop] = useState(null), // CSS px: the judgement word sits just above the keys
    [upright, setUpright] = useState(() => landscape && matchMedia(PORTRAIT_TOUCH).matches),
    [part, setPart] = useState({ now: 0, was: null }), // part of the song: Thơm's side photos change with it
    [bowing, setBowing] = useState(false),
    [left, setLeft] = useState(0), // ms of the song left, shown in the pause card
    [hud, setHud] = useState({ score: 0, combo: 0, pct: 0, percent: 0, judged: 0, countdown: '', judge: null, judgeKey: 0, love: 0, hop: 0, energy: 0, fever: false, ready: false, shields: 0, ghost: null, say: '' });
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
    toggleFullscreen(landscape && isPhone()).then(setFull);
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
      fx = fxCanvas.current,
      fxCtx = fx.getContext('2d'),
      run = new NoteHighwayRun(chart, { manualFever: manualFever && !autoplay }),
      ghostKey = song.id + ':' + (chart.revision ?? chart.notes.length),
      ghost = autoplay ? null : loadGhost(ghostKey),
      line = [], // this run's score every GHOST_STEP ms (saved if it beats the best)
      reduced = matchMedia('(prefers-reduced-motion: reduce)').matches,
      // Keyboard players see D F J K under the lanes; touch screens do not.
      R = createRenderer(el, chart, { reduced, theme, keys: matchMedia('(pointer: fine)').matches ? KEY_LETTERS : null }),
      parts = sectionsOf(chart.notes, chart.durationMs),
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
      shownAt = -Infinity, // feedbackAt of the judgement word on screen
      gaps = [], // the last frame gaps in ms (adaptive low graphics)
      lastWall = 0,
      firstAt = chart.notes.reduce((m, n) => Math.min(m, n.atMs), Infinity),
      lastEnd = chart.notes.reduce((m, n) => Math.max(m, n.atMs + (n.durationMs || 0)), 0),
      goAt = -correction, // game time the music starts (or starts again after a pause): the countdown ends there
      shownPart = 0,
      seenChant = null,
      love = 0,
      hop = 0, // the mascots jump when this goes up: a combo milestone or a fanchant heart
      lastCombo = 0,
      // What a screen reader hears while playing: combo milestones, a lost combo, Fever, a new rank.
      say = '',
      wasFever = false,
      wasReady = false,
      lastSaves = 0,
      lastShields = 0,
      saidRank = null;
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
      if (active) position = clock(); // where the song ended (the frame loop or the MP3's own end)
      stopped = true;
      active = false;
      cancelAnimationFrame(raf);
      stopSource();
      run.advance(Infinity);
      const result = { ...run.result(), completed: true };
      if (!autoplay && result.score > (ghost?.score ?? -1)) saveGhost(ghostKey, { score: result.score, line });
      // The bow: for a moment the crowd cheers and the wall shows the rank, then the result note.
      // (Reduced motion: the same moment, held still: no confetti, no waving.)
      const from = performance.now(),
        t0 = position - correction,
        none = [Infinity, Infinity, Infinity, Infinity];
      R.bow(result.rank, from);
      setBowing(true);
      setHud((h) => ({ ...h, judge: null, countdown: '' }));
      const bow = (wall) => {
        try {
          R.draw(t0 + (wall - from), { notes: chart.notes, approachMs: chart.approachMs, run, missAt, partner, wall, pressed, nextOff: none, window: run.window });
          R.fx(fxCtx, wall);
        } catch (e) {
          console.error(e);
        }
        if (wall - from >= BOW_MS) return onFinish?.(result);
        raf = requestAnimationFrame(bow);
      };
      raf = requestAnimationFrame(bow);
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
      setLeft(Math.max(0, chart.durationMs - Math.max(0, position)));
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
      if (resume) goAt = position - correction;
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
      shownAt = run.feedbackAt; // the word from before the pause stays gone
      gaps.length = 0;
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
      // One bad frame must never stop the loop: the music would play on under a frozen stage.
      try {
        paint(false, wall);
      } catch (e) {
        console.error(e);
      }
      // Adaptive quality: half of the last 120 frames slow (under ~38 fps) switches to low graphics.
      if (lastWall && !lowRef.current) {
        gaps.push(wall - lastWall);
        if (gaps.length > 120) gaps.shift();
        if (gaps.length === 120 && gaps.filter((g) => g > 26).length >= 60) {
          gaps.length = 0;
          setLow(true);
          onLowChange?.(true, 'auto');
        }
      }
      lastWall = wall;
      // Thơm's side photos change with each part of the song.
      let k = 0;
      while (k + 1 < parts.length && parts[k + 1] <= t) k++;
      if (k !== shownPart) {
        const was = shownPart;
        shownPart = k;
        setPart({ now: k, was });
        for (const src of sidePhotos(song.id, k + 1)) new Image().src = src; // the next pair, ready in time
      }
      if (run.chant && run.chant !== seenChant) {
        seenChant = run.chant;
        if (run.chant.hit) {
          love++;
          hop++;
        }
      }
      if (cheerFor(lastCombo, run.combo)) {
        hop++;
        say = 'Combo ' + run.combo;
      } else if (lastCombo >= 10 && run.combo === 0) say = 'Mất combo ' + lastCombo;
      lastCombo = run.combo;
      const feverNow = run.feverAt();
      if (feverNow && !wasFever) say = 'Fever: điểm nhân đôi';
      wasFever = feverNow;
      if (run.manualFever && run.ready && !wasReady) say = FINE ? 'Fever sẵn sàng: bấm Space' : 'Fever sẵn sàng: chạm vào thanh Fever';
      wasReady = run.manualFever && run.ready;
      if (run.shields > lastShields) say = 'Có fan cứu combo';
      lastShields = run.shields;
      if (run.saves > lastSaves) say = 'Fan cứu combo!';
      lastSaves = run.saves;
      if (t >= 0 && t >= run.last) line[Math.floor(t / GHOST_STEP)] = run.total; // not during the rewound resume count-in
      if (run.judged >= RANK_AFTER) {
        const rank = rankFor(run.livePercent);
        if (rank !== saidRank) {
          if (saidRank) say = 'Hạng ' + rank;
          saidRank = rank;
        }
      }
      const left = goAt - t,
        countdown = left > 0 && left <= COUNT_MS ? COUNT_WORDS[Math.min(3, Math.floor(((COUNT_MS - left) * 4) / COUNT_MS))] : '';
      const fresh = run.feedbackAt !== shownAt;
      if (t - lastHud >= 90 || fresh) {
        if (fresh) {
          shownAt = run.feedbackAt;
          if (run.feedback) judgeKey++;
        }
        lastHud = t;
        setHud({
          score: run.total,
          combo: run.combo,
          pct: Math.min(100, Math.max(0, (100 * t) / chart.durationMs)),
          percent: run.livePercent,
          judged: run.judged,
          countdown,
          judge: run.feedback && t >= run.feedbackAt && t - run.feedbackAt < 600 ? run.feedback : null,
          x2: run.feedbackX2,
          judgeKey,
          love,
          hop,
          energy: run.energy,
          fever: feverNow,
          ready: run.manualFever && run.ready,
          shields: run.shields,
          ghost: ghostAt(t),
          // A long instrumental intro: how long until the first key (the road would look broken otherwise).
          intro: firstAt > 6000 && t >= goAt && firstAt - t > chart.approachMs + 1000 ? Math.ceil((firstAt - t) / 1000) : 0,
          // The last key is behind us and the music plays on: the player may go to the result.
          outro: t > lastEnd + 2500,
          say,
        });
      }
      if (clock() >= chart.durationMs + 350) return finish();
      raf = requestAnimationFrame(frame);
    }
    /** Ahead of (+) or behind (−) the best run at the same moment of the song, or null. */
    function ghostAt(t) {
      // Compared at the last completed mark only: the same run as the best reads exactly 0 (it lags up to one mark).
      if (!ghost) return null;
      const k = Math.floor(t / GHOST_STEP) - 1,
        last = ghost.line.length ? ghost.line[ghost.line.length - 1] : ghost.score,
        theirs = k >= ghost.line.length ? last : ghost.line[k];
      return k >= 0 && line[k] != null && theirs != null ? line[k] - theirs : null;
    }
    function paint(frozen, wall = performance.now()) {
      const t = frozen ? position - correction : now();
      const nextOff = [0, 1, 2, 3].map((l) => {
        const n = run.lanes[l][run.index[l]];
        return n ? Math.abs(t - n.atMs) : Infinity;
      });
      R.draw(t, { notes: chart.notes, approachMs: chart.approachMs, run, missAt, partner, wall, pressed, nextOff, window: run.window, goAt });
      R.fx(fxCtx, wall);
    }

    // The moment of an input event on the song clock: the handler can run late behind a slow frame.
    const at = (stamp) => now() - (stamp ? Math.min(100, Math.max(0, performance.now() - stamp)) : 0);
    function down(id, lane, x, stamp) {
      if (!active || owners.has(id) || autoplay) return;
      const t = at(stamp);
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
      // A tap that matches no key only lights its lane: no points lost, the combo goes on.
      // Guessing is still costly: a tap just before a key's window loses that key (earlyMiss above).
    }
    function up(id, stamp) {
      if (!owners.has(id)) return;
      const { lane, hit } = owners.get(id);
      owners.delete(id);
      if (![...owners.values()].some((o) => o.lane === lane)) pressed.delete(lane);
      if (!active || !hit) return void run.contacts.delete(id);
      run.release(lane, at(stamp), id);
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
      down('p' + e.pointerId, Math.max(0, Math.min(3, Math.round(x))), Math.max(-0.5, Math.min(3.5, x)), e.timeStamp);
    };
    const pointerMove = (e) => {
      if (!owners.has('p' + e.pointerId)) return;
      run.move('p' + e.pointerId, Math.max(-0.5, Math.min(3.5, laneOfPoint(point(e)))));
    };
    const pointerUp = (e) => up('p' + e.pointerId, e.timeStamp);
    const keyboard = (e) => {
      if (e.code === 'Space' && run.manualFever && active) {
        e.preventDefault();
        if (e.type === 'keydown' && !e.repeat) ignite();
        return;
      }
      const lane = KEYS.indexOf(e.code);
      if (lane < 0) return;
      e.preventDefault();
      if (e.type === 'keyup') up('k' + e.code, e.timeStamp);
      else if (!e.repeat) down('k' + e.code, lane, lane, e.timeStamp);
    };
    // Esc or P pauses (not Space: a thumb resting on it between D F J K would stop the song).
    const pauseKey = (e) => {
      if (e.code !== 'Escape' && e.code !== 'KeyP') return;
      if (active) {
        e.preventDefault();
        halt();
      } else if (everStarted && !stopped && !blockedRef.current) {
        // From the pause menu the same key carries on (with the usual pre-roll).
        e.preventDefault();
        play(true);
      }
    };
    function ignite() {
      if (!active) return;
      const t = now();
      run.advance(t);
      run.ignite(t);
    }
    const visibility = () => document.hidden && halt();
    const interruption = () => ctx.state !== 'running' && halt();
    /** The HTML score panel over the canvas, in CSS px from the canvas's top left: { right, bottom } or null. */
    function hudBox(r = el.getBoundingClientRect()) {
      const boxes = [...(el.parentElement?.querySelectorAll('.nh-score, .nh-rank-track, .nh-right') || [])].map((n) => n.getBoundingClientRect()).filter((b) => b.height),
        score = el.parentElement?.querySelector('.nh-score')?.getBoundingClientRect();
      return boxes.length && score?.height ? { right: score.right - r.left, bottom: Math.max(...boxes.map((b) => b.bottom)) - r.top } : null;
    }
    const placeSides = (k) => setSides(R.sides.map((s) => ({ left: s.x * k, top: s.y * k, width: s.w * k, height: s.h * k })));
    function fit() {
      const r = el.getBoundingClientRect(),
        d = Math.min(lowRef.current ? 1.25 : 2, window.devicePixelRatio || 1);
      el.width = Math.max(1, Math.round(r.width * d));
      el.height = Math.max(1, Math.round(r.height * d));
      fx.width = el.width;
      fx.height = el.height;
      // Thơm's side photos and the LED wall words keep clear of the real score panel (it grows with the screen and the notch).
      R.setHud(hudBox(r), false);
      R.resize(el.width, el.height);
      const k = r.width / el.width; // canvas px → CSS px
      placeSides(k);
      const touch = !matchMedia('(pointer: fine)').matches,
        L = R.layout,
        barBottom = (L.judgeY + L.half * 0.085) * k, // the bar is 0.34 lane wide (renderer drawReceptors)
        gap = Math.min(22, r.height * 0.05);
      // Keys: just under the bar, where no note is still coming. Touch: the thumbs cover the space under the
      // bar and the last stretch above it is where a tap is timed, so the word goes up the road, where notes are still small.
      setJudgeTop(Math.round(touch ? Math.max(16, (L.farY + (L.judgeY - L.farY) * 0.3) * k) : Math.min(r.height - 16, barBottom + gap)));
      if (!active) paint(true);
    }
    const resize = new ResizeObserver(fit);
    resize.observe(el);
    // The right column grows when the 'Fan cứu' chip shows: the photos move down with it
    // (only when its bottom moves; the stage is rebuilt, the canvas keeps its size).
    const hudWatch = new ResizeObserver(() => {
      R.setHud(hudBox());
      placeSides(el.getBoundingClientRect().width / el.width);
    });
    const hudRight = el.parentElement?.querySelector('.nh-right');
    if (hudRight) hudWatch.observe(hudRight);
    controls.current = {
      ignite,
      play,
      halt,
      finish,
      // First start, once the phone is turned sideways (a later turn leaves the pause menu to the player).
      begin: () => !everStarted && play(false),
      setLow(v) {
        R.setLow(v);
        fit();
      },
    };
    if (import.meta.env.DEV) window.__noteHighway = { run, chart, now, active: () => active, autoplay, ignite, ghostKey };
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
    setBowing(false);
    setPart({ now: 0, was: null });
    if (!blockedRef.current) play(false);
    return () => {
      stopped = true;
      active = false;
      stopSource();
      cancelAnimationFrame(raf);
      resize.disconnect();
      hudWatch.disconnect();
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
  }, [chart, ctx, buffer, autoplay, manualFever]);

  useEffect(() => {
    controls.current?.setLow(low);
  }, [low]);

  const toggleLow = () => {
    const v = !low;
    setLow(v);
    onLowChange?.(v, 'manual');
  };

  return (
    <section className={'nh-stage' + (low ? ' nh-low' : '') + (hud.fever ? ' is-fever' : '')} aria-label={'Đang chơi ' + song.title} style={judgeTop == null ? undefined : { '--nh-judge-top': judgeTop + 'px' }}>
      <canvas ref={canvas} aria-label={FINE ? 'Bốn làn nốt. Bấm D F J K khi nốt chạm thanh phím.' : 'Bốn làn nốt. Chạm vào làn khi nốt chạm thanh phím.'} />
      {sides.map((box, i) => (
        <div key={i} className={'nh-side nh-side-' + i} style={box} aria-hidden="true">
          {part.was != null && <img key={'was' + part.was} alt="" decoding="async" src={sidePhotos(song.id, part.was)[i]} />}
          <img key={part.now} className={part.was != null ? 'is-new' : ''} alt="" decoding="async" src={sidePhotos(song.id, part.now)[i]} />
        </div>
      ))}
      {/* Christmas: a garland over the top of each of Thơm's photos. */}
      {theme === 'christmas' &&
        sides.map((box, i) => (
          <img
            key={'garland' + i}
            className="nh-side-garland"
            alt=""
            aria-hidden="true"
            decoding="async"
            src="/note-highway/stages/christmas-garland.webp"
            style={{ left: box.left - box.width * 0.1, top: box.top - box.width * 0.07, width: box.width * 1.2 }}
          />
        ))}
      <canvas ref={fxCanvas} className="nh-fx" aria-hidden="true" />
      <Mascots
        mood={bowing ? 'cheer' : paused && started ? 'sleep' : hud.hop ? 'happy' : 'idle'}
        beat={hud.hop}
        theme={theme}
      />
      <MascotLove love={hud.love} />
      <div className="nh-progress" aria-hidden="true">
        <span style={{ width: hud.pct + '%' }} />
      </div>
      <header className="nh-hud">
        <div className="nh-score">
          <small>
            {scoreLabel}
            {hud.fever && <em className="nh-x2"> ×2</em>}
            {hud.ghost != null && (
              <span className={'nh-ghost ' + (hud.ghost >= 0 ? 'is-up' : 'is-down')} title="So với kỷ lục của bạn" aria-hidden="true">
                <Arrow up={hud.ghost >= 0} />
                {Math.abs(hud.ghost).toLocaleString('vi-VN')}
              </span>
            )}
          </small>
          <b>{hud.score.toLocaleString('vi-VN')}</b>
          <RankGauge percent={hud.percent} ready={hud.judged >= RANK_AFTER} />
        </div>
        <div className="nh-song">
          <strong>{title || song.title}</strong>
          <small>{song.artist}</small>
        </div>
        <div className="nh-right">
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
        {/* Fever: fills with good keys, drains with misses; full, every key counts twice for a while. */}
        {(() => {
          const cls = 'nh-fever' + (hud.fever ? ' is-on' : hud.ready ? ' is-ready' : hud.energy >= 0.8 ? ' is-near' : ''),
            inner = (
              <>
                <b>{hud.fever ? 'Fever ×2' : hud.ready ? (FINE ? 'Space: Fever!' : 'Chạm: Fever!') : 'Fever'}</b>
                <span className="nh-fever-track">
                  <span className="nh-fever-fill" style={{ width: Math.round(hud.energy * 100) + '%' }} />
                </span>
              </>
            );
          // Manual Fever: the full bar is the button that starts it (keyboard: Space).
          return manualFever && !autoplay ? (
            <button
              className={cls + ' nh-fever-button'}
              disabled={!hud.ready}
              aria-label={hud.ready ? 'Vào Fever' : 'Thanh Fever'}
              onClick={(e) => {
                e.currentTarget.blur();
                controls.current?.ignite();
              }}
            >
              {inner}
            </button>
          ) : (
            <div className={cls} aria-hidden="true">
              {inner}
            </div>
          );
        })()}
        {hud.shields > 0 && (
          <div className="nh-shields" role="img" aria-label={'Fan cứu combo: ' + hud.shields}>
            {Array.from({ length: hud.shields }, (_, i) => (
              <Heart key={i} />
            ))}
            <b>Fan cứu</b>
          </div>
        )}
        </div>
      </header>
      {hud.judge && (
        <div key={hud.judgeKey} className={'nh-judge grade-' + hud.judge} aria-hidden="true">
          {LABEL[hud.judge]}
          {hud.x2 && FEVER_GRADES.has(hud.judge) && <em className="nh-judge-x2"> ×2</em>}
        </div>
      )}
      {/* The countdown is on the LED wall; screen readers hear it here. */}
      <p className="sr-only" role="status">
        {hud.countdown || hud.say}
      </p>
      {hud.intro > 0 && !paused && (
        <p className="nh-cue" aria-hidden="true">
          Nhạc dạo · phím đầu tiên sau <b>{hud.intro}</b> giây
        </p>
      )}
      {hud.outro && !paused && !bowing && (
        <button type="button" className="nh-end" onClick={() => controls.current?.finish()}>
          Xem kết quả
        </button>
      )}
      {autoplay && <p className="nh-autoplay">Tự chơi · xem trước</p>}
      {paused && !upright && (
        <div className="nh-overlay" role="dialog" aria-modal="true" aria-labelledby="nh-pause-title" ref={pauseBox}>
          <div className="nh-pause-card">
            <h2 id="nh-pause-title">Tạm dừng</h2>
            {left > 0 && (
              <p className="nh-pause-left">
                Còn {Math.floor(left / 60000)}:{String(Math.floor(left / 1000) % 60).padStart(2, '0')} nữa là hết bài
              </p>
            )}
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
          <h2 id="nh-rotate-title">Chim cá xoay ngang máy nha!</h2>
          <p>Đêm Diễn chơi màn hình ngang, bốn làn phím rộng hơn và dễ chạm hơn. Xoay máy xong là chú Thơm lên hát liền.</p>
          <p className="nh-rotate-lock">Xoay rồi mà màn hình vẫn đứng yên? Máy đang khóa xoay đó: vuốt mở bảng cài đặt nhanh, tắt khóa xoay rồi xoay ngang nha!</p>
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
