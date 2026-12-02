import React, { useEffect, useMemo, useRef, useState } from 'react';
import { validateChart, shiftChart, LANES } from '../../../../audio-worker/chart.mjs';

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
  return {
    ...work,
    notes: sorted(work.notes).map(({ key, ...n }, i) => ({
      ...n,
      id: i + 1,
      type: n.durationMs > 0 ? 'hold' : 'tap',
      durationMs: Math.max(0, Math.round(n.durationMs)),
      atMs: Math.round(n.atMs),
    })),
  };
}

export default function ChartEditor({ chart, audio, label, readOnly, onSave, onTestPlay, saving }) {
  const [work, setWork] = useState(() => withKeys(chart)),
    [undo, setUndo] = useState([]),
    [selected, setSelected] = useState(null), // { kind: 'note', key } | { kind: 'phrase', index }
    [view, setView] = useState({ start: Math.max(0, (chart.phrases[0]?.[0] ?? 0) - 1500), length: 8000 }),
    [snap, setSnap] = useState('half'),
    [shift, setShift] = useState(0),
    [playhead, setPlayhead] = useState(0),
    [width, setWidth] = useState(800);
  const canvas = useRef(null),
    drag = useRef(null),
    viewRef = useRef(view);
  viewRef.current = view;
  useEffect(() => {
    setWork(withKeys(chart));
    setUndo([]);
    setSelected(null);
  }, [chart]);
  const dirty = undo.length > 0;
  const quality = useMemo(() => validateChart(exportChart(work), { audioHash: chart.audioHash, durationMs: chart.durationMs }), [work, chart]);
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
    for (const n of work.notes) {
      const x = xOf(n.atMs),
        w = Math.max(8, n.durationMs ? xOf(n.atMs + n.durationMs) - x : 8);
      if (x + w < 0 || x > width) continue;
      const sel = selected?.kind === 'note' && selected.key === n.key;
      g.fillStyle = sel ? '#f6cf67' : n.durationMs ? '#ef765f' : '#fffaf3';
      g.fillRect(x - 4, PHRASE_ROW + n.lane * ROW + 6, w, ROW - 12);
      if (n.durationMs) {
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
      const n = { key: nextKey++, lane: h.lane, atMs: snapTime(h.t), durationMs: 0, type: 'tap' };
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
          return { ...n, durationMs: d < 200 ? 0 : d };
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
          {work.notes.length} nốt · {work.notes.filter((n) => n.durationMs > 0).length} nốt giữ · {work.phrases.length} câu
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
      <p className="piano-hint">
        Chạm thước thời gian để tua. Chạm chỗ trống trên một làn để thêm nốt. Kéo nốt để dời thời điểm/làn, kéo mép phải nốt
        giữ để đổi độ dài. Phím ←/→ dời 10 ms, ↑/↓ đổi làn, Delete xóa.
      </p>
      {!readOnly && note && (
        <fieldset className="piano-inspector">
          <legend>Nốt đang chọn</legend>
          <label>
            Thời điểm chạm (giây)
            <input
              type="number"
              step="0.001"
              value={fmt(note.atMs)}
              onChange={(e) => editNote({ atMs: Math.max(0, Math.round(Number(e.target.value) * 1000)) })}
            />
          </label>
          <button onClick={() => editNote({ atMs: now })}>Đặt vào vị trí đang phát</button>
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
                editNote({ durationMs: d });
              }}
            />
          </label>
          <button onClick={() => editNote({ durationMs: note.durationMs ? 0 : 600 })}>
            {note.durationMs ? 'Đổi thành nốt chạm' : 'Đổi thành nốt giữ'}
          </button>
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
        {quality.warnings.length > 0 && ' · Lưu ý: ' + quality.warnings.join('; ')} · tối đa {quality.stats.maxIn2s} nốt/2 giây
      </div>
      <div className="piano-chart-actions">
        <button onClick={() => onTestPlay(exportChart(work))}>Chơi thử {dirty ? 'bản đang sửa' : ''}</button>
        {!readOnly && (
          <button className="piano-primary" disabled={!dirty || !quality.passed || saving} onClick={() => onSave(exportChart(work))}>
            {saving ? 'Đang lưu…' : 'Lưu beatmap'}
          </button>
        )}
      </div>
    </section>
  );
}
