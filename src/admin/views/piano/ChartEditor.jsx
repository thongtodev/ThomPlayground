import React, { useEffect, useMemo, useRef, useState } from 'react';
import { validateChart, shiftChart, cleanNote, LANES, LEVELS, SPEED_PRESETS, APPROACH_RANGE } from '../../../../audio-worker/chart.mjs';

export const TYPE_NAMES = { tap: 'Chạm', rapid: 'Liên hoàn', hold: 'Giữ', slide: 'Trượt' };
const TYPE_COLORS = { tap: '#fffaf3', rapid: '#7fe3ff', hold: '#ef765f', slide: '#b99cff' };

const ROW = 40,
  PHRASE_ROW = 26,
  RULER = 22,
  HEIGHT = PHRASE_ROW + ROW * LANES + RULER;
const fmt = (ms) => (ms / 1000).toFixed(3);
let nextKey = 1;
const withKeys = (chart) => ({
  ...chart,
  notes: chart.notes.map((n) => ({ ...n, key: nextKey++ })),
  phrases: chart.phrases.map((p) => [...p]),
});
const sorted = (notes) => [...notes].sort((a, b) => a.atMs - b.atMs || a.lane - b.lane);
/** Strip editor-only fields and renumber; the server re-stamps the revision. */
export function exportChart(work) {
  return { ...work, notes: sorted(work.notes).map(({ key, ...n }, i) => cleanNote(n, i + 1)) };
}

/**
 * Notes of one verse chart. The chart prop is the starting point only (give the
 * editor a new key to load another one); every change is reported by onChange.
 */
export default function ChartEditor({ chart, audio, label, readOnly, onChange, onTestPlay }) {
  const [work, setWork] = useState(() => withKeys(chart)),
    [undo, setUndo] = useState([]),
    [selected, setSelected] = useState(null), // { kind: 'note', key } | { kind: 'phrase', index }
    [view, setView] = useState({ start: Math.max(0, (chart.startMs ?? chart.phrases[0]?.[0] ?? 0) - 1000), length: 8000 }),
    [snap, setSnap] = useState('half'),
    [shift, setShift] = useState(0),
    [playhead, setPlayhead] = useState(0),
    [width, setWidth] = useState(800);
  const canvas = useRef(null),
    drag = useRef(null),
    viewRef = useRef(view);
  viewRef.current = view;
  const level = LEVELS[chart.difficulty] || LEVELS.star;
  const quality = useMemo(() => validateChart(exportChart(work), { audioHash: chart.audioHash, durationMs: chart.durationMs }), [work, chart]);
  // Report edits only: not the chart we were given (React StrictMode runs this
  // effect twice on mount, so a "first run" flag would report a false change).
  const sent = useRef(work);
  useEffect(() => {
    if (work === sent.current) return;
    sent.current = work;
    onChange?.(exportChart(work));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [work]);
  const change = (fn) => {
    if (readOnly) return;
    setUndo((u) => [...u.slice(-49), work]);
    setWork((w) => fn(w));
  };
  const beats = chart.beats || [];
  const snapTime = (t) => {
    if (snap === 'off' || beats.length < 2) return Math.round(t / 5) * 5;
    let best = t,
      dist = Infinity;
    for (let i = 0; i < beats.length - 1; i++) {
      if (beats[i + 1] < t - 2000) continue;
      if (beats[i] > t + 2000) break;
      const grid = snap === 'beat' ? [beats[i]] : [beats[i], (beats[i] + beats[i + 1]) / 2];
      for (const g of grid)
        if (Math.abs(g - t) < dist) {
          dist = Math.abs(g - t);
          best = g;
        }
    }
    return Math.round(dist < 120 ? best : t);
  };

  // Playhead follows the audio element.
  useEffect(() => {
    let raf;
    const tick = () => {
      const t = (audio.current?.currentTime || 0) * 1000;
      setPlayhead(t);
      const v = viewRef.current;
      if (audio.current && !audio.current.paused && (t > v.start + v.length * 0.85 || t < v.start))
        setView({ ...v, start: Math.max(0, t - v.length * 0.15) });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [audio]);
  useEffect(() => {
    const el = canvas.current;
    const ro = new ResizeObserver(() => setWidth(Math.max(320, el.parentElement.clientWidth)));
    ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, []);

  const xOf = (t) => ((t - view.start) / view.length) * width,
    tOf = (x) => view.start + (x / width) * view.length;
  // Draw.
  useEffect(() => {
    const el = canvas.current,
      d = Math.min(2, window.devicePixelRatio || 1);
    el.width = width * d;
    el.height = HEIGHT * d;
    el.style.width = width + 'px';
    el.style.height = HEIGHT + 'px';
    const g = el.getContext('2d');
    g.setTransform(d, 0, 0, d, 0, 0);
    g.fillStyle = '#1d1729';
    g.fillRect(0, 0, width, HEIGHT);
    // Outside the verse segment: dimmed.
    g.fillStyle = 'rgba(0,0,0,.45)';
    if (chart.startMs != null) g.fillRect(0, 0, Math.max(0, xOf(chart.startMs)), HEIGHT - RULER);
    if (chart.endMs != null) g.fillRect(xOf(chart.endMs), 0, Math.max(0, width - xOf(chart.endMs)), HEIGHT - RULER);
    for (const [a, b] of chart.vocals || []) {
      g.fillStyle = 'rgba(169,200,237,.08)';
      g.fillRect(xOf(a), 0, xOf(b) - xOf(a), HEIGHT - RULER);
    }
    work.phrases.forEach(([a, b], i) => {
      const sel = selected?.kind === 'phrase' && selected.index === i;
      g.fillStyle = sel ? 'rgba(246,207,103,.55)' : 'rgba(168,217,197,.35)';
      g.fillRect(xOf(a), 2, Math.max(2, xOf(b) - xOf(a)), PHRASE_ROW - 4);
      g.fillStyle = 'rgba(168,217,197,.07)';
      g.fillRect(xOf(a), PHRASE_ROW, Math.max(1, xOf(b) - xOf(a)), ROW * LANES);
    });
    g.strokeStyle = 'rgba(255,255,255,.08)';
    for (const b of beats) {
      if (b < view.start || b > view.start + view.length) continue;
      g.beginPath();
      g.moveTo(xOf(b) + 0.5, PHRASE_ROW);
      g.lineTo(xOf(b) + 0.5, PHRASE_ROW + ROW * LANES);
      g.stroke();
    }
    for (let l = 0; l <= LANES; l++) {
      g.fillStyle = 'rgba(255,255,255,.14)';
      g.fillRect(0, PHRASE_ROW + l * ROW, width, 1);
    }
    const beatsOf = new Map();
    for (const n of work.notes) (beatsOf.get(n.atMs) || beatsOf.set(n.atMs, []).get(n.atMs)).push(n);
    for (const [at, group] of beatsOf) {
      if (group.length < 2 || xOf(at) < -10 || xOf(at) > width + 10) continue;
      const lanes = group.map((n) => n.lane);
      g.fillStyle = '#ffcf4a';
      g.fillRect(xOf(at) - 1, PHRASE_ROW + Math.min(...lanes) * ROW + ROW / 2, 3, (Math.max(...lanes) - Math.min(...lanes)) * ROW);
    }
    for (const n of work.notes) {
      const x = xOf(n.atMs),
        w = Math.max(8, n.durationMs ? xOf(n.atMs + n.durationMs) - x : 8);
      if (x + w < 0 || x > width) continue;
      const sel = selected?.kind === 'note' && selected.key === n.key;
      if (n.type === 'slide' && n.toLane != null) {
        // Slide: a line from the start lane to the lane it ends in.
        g.strokeStyle = sel ? '#f6cf67' : TYPE_COLORS.slide;
        g.lineWidth = 6;
        g.beginPath();
        g.moveTo(x, PHRASE_ROW + n.lane * ROW + ROW / 2);
        g.lineTo(x + w - 4, PHRASE_ROW + n.toLane * ROW + ROW / 2);
        g.stroke();
        g.lineWidth = 1;
      }
      g.fillStyle = sel ? '#f6cf67' : TYPE_COLORS[n.type] || TYPE_COLORS.tap;
      g.fillRect(x - 4, PHRASE_ROW + n.lane * ROW + 6, n.type === 'slide' ? 10 : w, ROW - 12);
      if (n.type === 'hold') {
        g.fillStyle = '#1d1729';
        g.fillRect(x + w - 8, PHRASE_ROW + n.lane * ROW + 12, 3, ROW - 24);
      }
    }
    g.fillStyle = '#2a2240';
    g.fillRect(0, HEIGHT - RULER, width, RULER);
    g.fillStyle = '#d6cfe0';
    g.font = '11px sans-serif';
    const step = view.length > 16000 ? 2000 : 1000;
    for (let t = Math.ceil(view.start / step) * step; t < view.start + view.length; t += step) {
      g.fillRect(xOf(t), HEIGHT - RULER, 1, 6);
      g.fillText((t / 1000).toFixed(0) + 's', xOf(t) + 3, HEIGHT - 6);
    }
    g.fillStyle = '#ff5a4a';
    g.fillRect(xOf(playhead) - 1, 0, 2, HEIGHT);
  });

  function hit(x, y) {
    if (y >= HEIGHT - RULER) return { zone: 'ruler' };
    if (y < PHRASE_ROW) {
      const t = tOf(x);
      const index = work.phrases.findIndex(([a, b]) => t >= a - 40 && t <= b + 40);
      if (index < 0) return { zone: 'phrase-empty', t };
      const [a, b] = work.phrases[index];
      const edge = Math.abs(xOf(a) - x) < 8 ? 'start' : Math.abs(xOf(b) - x) < 8 ? 'end' : null;
      return { zone: 'phrase', index, edge };
    }
    const lane = Math.min(LANES - 1, Math.floor((y - PHRASE_ROW) / ROW));
    for (const n of [...work.notes].reverse()) {
      if (n.lane !== lane) continue;
      const x0 = xOf(n.atMs) - 4,
        x1 = x0 + Math.max(8, n.durationMs ? xOf(n.atMs + n.durationMs) - xOf(n.atMs) : 8);
      if (x >= x0 - 3 && x <= x1 + 3) return { zone: 'note', note: n, edge: n.durationMs && x > x1 - 10 ? 'end' : null, lane };
    }
    return { zone: 'lane', lane, t: tOf(x) };
  }
  function pointerDown(e) {
    const r = canvas.current.getBoundingClientRect(),
      x = e.clientX - r.left,
      y = e.clientY - r.top,
      h = hit(x, y);
    canvas.current.setPointerCapture(e.pointerId);
    if (h.zone === 'ruler') {
      if (audio.current) audio.current.currentTime = Math.max(0, tOf(x) / 1000);
      drag.current = { kind: 'seek' };
      return;
    }
    if (h.zone === 'note') {
      setSelected({ kind: 'note', key: h.note.key });
      if (!readOnly) {
        setUndo((u) => [...u.slice(-49), work]);
        drag.current = { kind: h.edge ? 'resize' : 'move', key: h.note.key, x0: x, y0: y, orig: { ...h.note } };
      }
      return;
    }
    if (h.zone === 'phrase') {
      setSelected({ kind: 'phrase', index: h.index });
      if (h.edge && !readOnly) {
        setUndo((u) => [...u.slice(-49), work]);
        drag.current = { kind: 'phrase', index: h.index, edge: h.edge };
      }
      return;
    }
    if (h.zone === 'lane' && !readOnly) {
      const at = Math.max(chart.startMs ?? 0, Math.min((chart.endMs ?? chart.durationMs) - 60, snapTime(h.t)));
      const n = { key: nextKey++, lane: h.lane, atMs: at, durationMs: 0, type: 'tap' };
      change((w) => ({ ...w, notes: [...w.notes, n] }));
      setSelected({ kind: 'note', key: n.key });
      return;
    }
    setSelected(null);
  }
  function pointerMove(e) {
    const dg = drag.current;
    if (!dg) return;
    const r = canvas.current.getBoundingClientRect(),
      x = e.clientX - r.left,
      y = e.clientY - r.top,
      dt = ((x - (dg.x0 ?? x)) / width) * view.length;
    if (dg.kind === 'seek') {
      if (audio.current) audio.current.currentTime = Math.max(0, tOf(x) / 1000);
    } else if (dg.kind === 'move') {
      const lane = Math.max(0, Math.min(LANES - 1, dg.orig.lane + Math.round((y - dg.y0) / ROW)));
      setWork((w) => ({
        ...w,
        notes: w.notes.map((n) => (n.key === dg.key ? { ...n, atMs: Math.max(0, snapTime(dg.orig.atMs + dt)), lane } : n)),
      }));
    } else if (dg.kind === 'resize') {
      setWork((w) => ({
        ...w,
        notes: w.notes.map((n) => {
          if (n.key !== dg.key) return n;
          const d = Math.round(Math.max(0, dg.orig.durationMs + dt) / 10) * 10;
          return d < 200
            ? { ...n, durationMs: 0, type: n.type === 'rapid' ? 'rapid' : 'tap', toLane: undefined }
            : { ...n, durationMs: d, type: n.type === 'slide' ? 'slide' : 'hold' };
        }),
      }));
    } else if (dg.kind === 'phrase') {
      const t = Math.round(Math.max(0, Math.min(chart.durationMs, tOf(x))));
      setWork((w) => ({
        ...w,
        phrases: w.phrases.map((p, i) =>
          i !== dg.index ? p : dg.edge === 'start' ? [Math.min(t, p[1] - 50), p[1]] : [p[0], Math.max(t, p[0] + 50)],
        ),
      }));
    }
  }
  const pointerUp = () => (drag.current = null);

  const note = selected?.kind === 'note' ? work.notes.find((n) => n.key === selected.key) : null;
  const phrase = selected?.kind === 'phrase' ? work.phrases[selected.index] : null;
  const editNote = (patch) => change((w) => ({ ...w, notes: w.notes.map((n) => (n.key === note.key ? { ...n, ...patch } : n)) }));
  // A chord moves and resizes as one: its keys share the beat, the type and the length.
  const mates = note ? work.notes.filter((n) => n.key !== note.key && n.atMs === note.atMs) : [];
  const editChord = (patch) => {
    const keys = new Set([note.key, ...mates.map((m) => m.key)]);
    change((w) => ({ ...w, notes: w.notes.map((n) => (keys.has(n.key) ? { ...n, ...patch } : n)) }));
  };
  const freeLane = note
    ? [note.lane + 2, note.lane - 2, 3 - note.lane, note.lane + 1, note.lane - 1, note.lane + 3, note.lane - 3].find(
        (l) =>
          l >= 0 &&
          l < LANES &&
          l !== note.lane &&
          !mates.some((m) => m.lane === l) &&
          !work.notes.some((n) => n.lane === l && Math.abs(n.atMs - note.atMs) < 300),
      )
    : null;
  const setType = (type) => {
    const durationMs = type === 'hold' || type === 'slide' ? note.durationMs || 600 : 0;
    const toLane = type === 'slide' ? (note.toLane ?? (note.lane < 2 ? note.lane + 1 : note.lane - 1)) : undefined;
    if (type === 'slide' || type === 'rapid') {
      // Slides and fast-run keys are single keys.
      const keys = new Set(mates.map((m) => m.key));
      change((w) => ({
        ...w,
        notes: w.notes.filter((n) => !keys.has(n.key)).map((n) => (n.key === note.key ? { ...n, type, durationMs, toLane } : n)),
      }));
    } else editChord({ type, durationMs, toLane: undefined });
  };
  const addChord = () => {
    const n = { key: nextKey++, lane: freeLane, atMs: note.atMs, durationMs: note.durationMs, type: note.type };
    change((w) => ({ ...w, notes: [...w.notes, n] }));
  };
  const speed = work.approachMs;
  const editPhrase = (p) =>
    change((w) => ({ ...w, phrases: w.phrases.map((x, i) => (i === selected.index ? p : x)).sort((a, b) => a[0] - b[0]) }));
  const now = Math.round(playhead);
  useEffect(() => {
    const key = (e) => {
      if (readOnly || ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
      if (!note) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        change((w) => ({ ...w, notes: w.notes.filter((n) => n.key !== note.key) }));
        setSelected(null);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        editNote({ atMs: Math.max(0, note.atMs + (e.key === 'ArrowLeft' ? -10 : 10)) });
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        editNote({ lane: Math.max(0, Math.min(LANES - 1, note.lane + (e.key === 'ArrowUp' ? -1 : 1))) });
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  return (
    <section className="piano-chart-editor" aria-label="Beatmap">
      <div className="piano-chart-toolbar">
        <strong>{label}</strong>
        <span>
          {work.notes.length} phím · {quality.stats.units} lượt chấm · {quality.stats.holds} giữ · {quality.stats.slides} trượt ·{' '}
          {quality.stats.rapids} liên hoàn · {quality.stats.doubles} đôi · {quality.stats.triples} ba · {work.phrases.length} câu
        </span>
        <button onClick={() => setView((v) => ({ ...v, length: Math.max(2000, v.length / 1.5) }))}>Phóng to</button>
        <button onClick={() => setView((v) => ({ ...v, length: Math.min(60000, v.length * 1.5) }))}>Thu nhỏ</button>
        <button onClick={() => setView((v) => ({ ...v, start: Math.max(0, v.start - v.length * 0.5) }))}>◀</button>
        <button onClick={() => setView((v) => ({ ...v, start: Math.min(chart.durationMs - 1000, v.start + v.length * 0.5) }))}>▶</button>
        <label>
          Bám nhịp
          <select value={snap} onChange={(e) => setSnap(e.target.value)}>
            <option value="half">Nửa phách</option>
            <option value="beat">Phách</option>
            <option value="off">Tự do (5 ms)</option>
          </select>
        </label>
      </div>
      <div className="piano-chart-canvas">
        <canvas
          ref={canvas}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onPointerCancel={pointerUp}
          aria-label="Dòng thời gian beatmap: hàng trên là câu hát, bốn hàng dưới là làn, thước thời gian ở đáy"
        />
      </div>
      <p className="piano-hint">←/→ 10 ms · ↑/↓ đổi làn · Delete xóa</p>
      {!readOnly && note && (
        <fieldset className="piano-inspector">
          <legend>Nốt đang chọn</legend>
          <label>
            Thời điểm chạm (giây)
            <input
              type="number"
              step="0.001"
              value={fmt(note.atMs)}
              onChange={(e) => editChord({ atMs: Math.max(0, Math.round(Number(e.target.value) * 1000)) })}
            />
          </label>
          <button onClick={() => editChord({ atMs: now })}>Đặt vào vị trí đang phát</button>
          <label>
            Làn
            <select value={note.lane} onChange={(e) => editNote({ lane: Number(e.target.value) })}>
              {[0, 1, 2, 3].map((l) => (
                <option key={l} value={l}>
                  {l + 1}
                </option>
              ))}
            </select>
          </label>
          <label>
            Độ dài giữ (ms, 0 = nốt chạm)
            <input
              type="number"
              step="10"
              min="0"
              value={note.durationMs}
              onChange={(e) => {
                const d = Math.max(0, Math.round(Number(e.target.value)));
                editChord(d ? { durationMs: d, type: note.type === 'slide' ? 'slide' : 'hold' } : { durationMs: 0, type: note.type === 'rapid' ? 'rapid' : 'tap', toLane: undefined });
              }}
            />
          </label>
          <label>
            Loại phím
            <select value={note.type} onChange={(e) => setType(e.target.value)}>
              {Object.entries(TYPE_NAMES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {note.type === 'slide' && (
            <label>
              Trượt tới làn
              <select value={note.toLane} onChange={(e) => editNote({ toLane: Number(e.target.value) })}>
                {[0, 1, 2, 3]
                  .filter((l) => l !== note.lane)
                  .map((l) => (
                    <option key={l} value={l}>
                      {l + 1}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {mates.length > 0 && (
            <button onClick={() => change((w) => ({ ...w, notes: w.notes.filter((n) => n.key !== mates.at(-1).key) }))}>
              Bớt một phím cùng nhịp ({mates.length + 1} → {mates.length})
            </button>
          )}
          {(note.type === 'tap' || note.type === 'hold') && mates.length + 1 < level.chordMax && (
            <button disabled={freeLane == null} onClick={addChord} >
              {mates.length ? 'Thêm phím thứ ba (Triple)' : 'Thêm phím đôi (Double)'}
            </button>
          )}
          <button
            onClick={() => {
              change((w) => ({ ...w, notes: w.notes.filter((n) => n.key !== note.key) }));
              setSelected(null);
            }}
          >
            Xóa nốt
          </button>
        </fieldset>
      )}
      {!readOnly && phrase && (
        <fieldset className="piano-inspector">
          <legend>Câu hát đang chọn</legend>
          {[0, 1].map((k) => (
            <label key={k}>
              {k ? 'Kết thúc' : 'Bắt đầu'} (giây)
              <input
                type="number"
                step="0.001"
                value={fmt(phrase[k])}
                onChange={(e) => {
                  const v = Math.round(Number(e.target.value) * 1000);
                  editPhrase(k ? [phrase[0], v] : [v, phrase[1]]);
                }}
              />
              <button onClick={() => editPhrase(k ? [phrase[0], now] : [now, phrase[1]])}>Lấy vị trí đang phát</button>
            </label>
          ))}
          <button
            onClick={() => {
              change((w) => ({ ...w, phrases: w.phrases.filter((_, i) => i !== selected.index) }));
              setSelected(null);
            }}
          >
            Xóa câu (các nốt trong câu cần xóa hoặc chuyển)
          </button>
        </fieldset>
      )}
      {!readOnly && (
        <div className="piano-chart-actions">
          <label className="piano-speed">
            Tốc độ rơi
            <select
              value={SPEED_PRESETS.some(([, ms]) => ms === speed) ? speed : 'custom'}
              onChange={(e) => e.target.value !== 'custom' && change((w) => ({ ...w, approachMs: Number(e.target.value) }))}
            >
              {SPEED_PRESETS.map(([name, ms]) => (
                <option key={ms} value={ms}>
                  {name} · {(ms / 1000).toFixed(1)} giây
                </option>
              ))}
              {!SPEED_PRESETS.some(([, ms]) => ms === speed) && <option value="custom">Tùy chỉnh · {(speed / 1000).toFixed(2)} giây</option>}
            </select>
          </label>
          <label>
            Chỉnh tay <b>{speed} ms</b>
            <input
              type="range"
              min={APPROACH_RANGE[0]}
              max={APPROACH_RANGE[1]}
              step="50"
              value={speed}
              aria-valuetext={(speed / 1000).toFixed(2) + " giây"}
              onChange={(e) => change((w) => ({ ...w, approachMs: Number(e.target.value) }))}
            />
          </label>
          <button
            onClick={() =>
              change((w) => ({
                ...w,
                phrases: [...w.phrases, [now, Math.min(chart.durationMs, now + 2000)]].sort((a, b) => a[0] - b[0]),
              }))
            }
          >
            Thêm câu tại vị trí đang phát
          </button>
          <label>
            Dịch toàn bộ map (ms, âm = sớm hơn)
            <input type="number" step="5" value={shift} onChange={(e) => setShift(Number(e.target.value))} />
          </label>
          <button disabled={!shift} onClick={() => change((w) => shiftChart(w, shift))}>
            Dịch {shift > 0 ? 'muộn' : 'sớm'} {Math.abs(shift)} ms
          </button>
          <button disabled={!undo.length} onClick={() => {
            setWork(undo.at(-1));
            setUndo((u) => u.slice(0, -1));
          }}>
            Hoàn tác
          </button>
        </div>
      )}
      <div className={'piano-quality ' + (quality.passed ? 'ok' : 'bad')} role="status">
        {quality.passed ? 'Đạt kiểm tra tự động' : 'Chưa đạt: ' + quality.errors.join('; ')}
        {quality.warnings.length > 0 && ' · ' + quality.warnings.join('; ')}
      </div>
      {onTestPlay && (
        <div className="piano-chart-actions">
          <button onClick={() => onTestPlay(exportChart(work))}>Chơi thử đoạn này</button>
        </div>
      )}
    </section>
  );
}
