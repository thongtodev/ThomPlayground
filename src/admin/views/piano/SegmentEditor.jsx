import React, { useEffect, useMemo, useRef, useState } from 'react';
import { verseErrors } from '../../../../audio-worker/chart.mjs';
import { suggestVerses } from '../../../../audio-worker/verse.mjs';

const HEIGHT = 132,
  LINES = 14; // band at the bottom with the sung lines
const VERSE_STYLE = [
  { name: 'Verse 1 · Star', fill: 'rgba(110,170,255,.28)', edge: '#7fb1ff' },
  { name: 'Verse 2 · Crown', fill: 'rgba(246,207,103,.28)', edge: '#f6cf67' },
];
const sec = (ms) => (ms / 1000).toFixed(3);
const clock = (ms) => {
  const s = Math.max(0, ms / 1000);
  return Math.floor(s / 60) + ':' + (s % 60).toFixed(2).padStart(5, '0');
};

/** Peaks (min/max per column) of the whole MP3 for the waveform. */
async function loadPeaks(src, columns = 1600) {
  const res = await fetch(src);
  if (!res.ok) throw Error('Không tải được MP3 để vẽ sóng âm');
  const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ctx = new Ctx(1, 1, 44100);
  const buffer = await ctx.decodeAudioData(await res.arrayBuffer());
  const data = buffer.getChannelData(0),
    step = Math.max(1, Math.floor(data.length / columns)),
    peaks = new Float32Array(columns * 2);
  for (let c = 0; c < columns; c++) {
    let lo = 0,
      hi = 0;
    for (let i = c * step, end = Math.min(data.length, i + step); i < end; i += 4) {
      const v = data[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    peaks[c * 2] = lo;
    peaks[c * 2 + 1] = hi;
  }
  return { peaks, durationMs: Math.round(buffer.duration * 1000) };
}

/**
 * Audio Segment Editor: the whole song as a waveform with the sung lines, and
 * the two verses as draggable ranges (edges or whole range). Millisecond inputs,
 * preview of each verse, AI suggestion. The MP3 is never cut.
 */
export default function SegmentEditor({ src, audio, stopAt, analysis, durationMs, verses, onChange, onApply, busy }) {
  const canvas = useRef(null),
    drag = useRef(null),
    [width, setWidth] = useState(800),
    [wave, setWave] = useState(null),
    [waveError, setWaveError] = useState(''),
    [snap, setSnap] = useState(true),
    [playhead, setPlayhead] = useState(0);
  const dur = durationMs || analysis?.durationMs || 1;
  const errors = useMemo(() => (verses ? verseErrors(verses, dur) : ['Chưa chọn đoạn']), [verses, dur]);

  useEffect(() => {
    let live = true;
    setWave(null);
    setWaveError('');
    if (src)
      loadPeaks(src)
        .then((w) => live && setWave(w))
        .catch((e) => live && setWaveError(e.message));
    return () => {
      live = false;
    };
  }, [src]);
  useEffect(() => {
    const el = canvas.current;
    const ro = new ResizeObserver(() => setWidth(Math.max(320, el.parentElement.clientWidth)));
    ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    let raf;
    const tick = () => {
      setPlayhead((audio.current?.currentTime || 0) * 1000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [audio]);

  const xOf = (t) => (t / dur) * width,
    tOf = (x) => Math.max(0, Math.min(dur, Math.round((x / width) * dur)));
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
    const mid = (HEIGHT - LINES) / 2,
      amp = mid - 4;
    if (wave) {
      const cols = wave.peaks.length / 2;
      g.fillStyle = 'rgba(214,207,224,.55)';
      for (let x = 0; x < width; x++) {
        const c = Math.min(cols - 1, Math.floor((x / width) * cols));
        const lo = wave.peaks[c * 2],
          hi = wave.peaks[c * 2 + 1];
        g.fillRect(x, mid - hi * amp, 1, Math.max(1, (hi - lo) * amp));
      }
    }
    // Sung lines (from the vocal analysis).
    g.fillStyle = 'rgba(168,217,197,.8)';
    for (const [a, b] of analysis?.phrases || []) g.fillRect(xOf(a), HEIGHT - LINES + 3, Math.max(1, xOf(b) - xOf(a)), LINES - 6);
    (verses || []).forEach(([a, b], i) => {
      const st = VERSE_STYLE[i];
      g.fillStyle = st.fill;
      g.fillRect(xOf(a), 0, xOf(b) - xOf(a), HEIGHT);
      g.fillStyle = st.edge;
      g.fillRect(xOf(a) - 1.5, 0, 3, HEIGHT);
      g.fillRect(xOf(b) - 1.5, 0, 3, HEIGHT);
      g.font = '600 12px sans-serif';
      g.fillText(st.name, xOf(a) + 5, 14);
    });
    g.fillStyle = '#ff5a4a';
    g.fillRect(xOf(playhead) - 1, 0, 2, HEIGHT);
  });

  // Snap to the start/end of a sung line nearby (hold Alt for free placement).
  const snapTime = (t, free) => {
    if (!snap || free || !analysis?.phrases) return t;
    // A verse starts a little before a line and ends a little after one.
    let best = t,
      dist = Math.max(150, Math.min(600, (8 / width) * dur));
    for (const [a, b] of analysis.phrases)
      for (const at of [a - 300, b + 300]) {
        const v = Math.max(0, Math.min(dur, at));
        if (Math.abs(v - t) < dist) {
          dist = Math.abs(v - t);
          best = v;
        }
      }
    return Math.round(best);
  };
  const setEdge = (i, k, t) => {
    const next = verses.map((v) => [...v]);
    next[i][k] = Math.round(t);
    // Never overlap: Verse 1 ends before Verse 2 starts.
    if (i === 0 && k === 1) next[0][1] = Math.min(next[0][1], next[1][0]);
    if (i === 1 && k === 0) next[1][0] = Math.max(next[1][0], next[0][1]);
    next[i][k] = Math.max(0, Math.min(dur, next[i][k]));
    onChange(next);
  };
  function pointerDown(e) {
    if (!verses) return;
    const r = canvas.current.getBoundingClientRect(),
      x = e.clientX - r.left;
    canvas.current.setPointerCapture(e.pointerId);
    for (let i = 0; i < 2; i++)
      for (let k = 0; k < 2; k++)
        if (Math.abs(xOf(verses[i][k]) - x) < 8) {
          drag.current = { kind: 'edge', i, k };
          return;
        }
    const inside = verses.findIndex(([a, b]) => x > xOf(a) && x < xOf(b));
    if (inside >= 0 && e.shiftKey) {
      drag.current = { kind: 'move', i: inside, x0: x, orig: verses.map((v) => [...v]) };
      return;
    }
    if (audio.current) audio.current.currentTime = tOf(x) / 1000;
    drag.current = { kind: 'seek' };
  }
  function pointerMove(e) {
    const dg = drag.current;
    if (!dg) return;
    const r = canvas.current.getBoundingClientRect(),
      x = e.clientX - r.left;
    if (dg.kind === 'seek') {
      if (audio.current) audio.current.currentTime = tOf(x) / 1000;
    } else if (dg.kind === 'edge') setEdge(dg.i, dg.k, snapTime(tOf(x), e.altKey));
    else if (dg.kind === 'move') {
      const [a, b] = dg.orig[dg.i],
        dt = Math.round(((x - dg.x0) / width) * dur),
        lo = dg.i === 1 ? dg.orig[0][1] : 0,
        hi = dg.i === 0 ? dg.orig[1][0] : dur,
        shift = Math.max(lo - a, Math.min(hi - b, dt));
      const next = dg.orig.map((v) => [...v]);
      next[dg.i] = [a + shift, b + shift];
      onChange(next);
    }
  }
  const pointerUp = () => (drag.current = null);
  const listen = async (i) => {
    const [a, b] = verses[i];
    audio.current.currentTime = a / 1000;
    stopAt.current = b;
    await audio.current.play().catch(() => {});
  };
  const now = Math.round(playhead);
  const linesIn = ([a, b]) => (analysis?.phrases || []).filter(([x, y]) => y > a && x < b).length,
    rate = ([a, b]) => ((analysis?.onsets || []).filter((o) => o[0] >= a && o[0] < b).length / Math.max(1, (b - a) / 1000)).toFixed(1);

  return (
    <section className="piano-segments" aria-label="Chia đoạn Verse">
      <div className="piano-chart-toolbar">
        <strong>Chia đoạn âm thanh</strong>
        <span>
          {clock(dur)} · {analysis ? analysis.phrases.length + ' câu hát · ' + (analysis.bpm || '?') + ' BPM' : 'chưa có phân tích giọng hát'}
        </span>
        <label className="piano-check">
          <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Bám đầu/cuối câu hát
        </label>
        <button
          disabled={!analysis || busy}
          onClick={() => {
            const s = suggestVerses(analysis);
            if (s) onChange(s);
          }}
          
        >
          Gợi ý AI
        </button>
      </div>
      <div className="piano-chart-canvas">
        <canvas
          ref={canvas}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onPointerCancel={pointerUp}
          aria-label="Sóng âm cả bài. Vùng xanh là Verse 1, vùng vàng là Verse 2, dải xanh lá dưới đáy là các câu hát."
        />
      </div>
      <p className="piano-hint">
        {waveError || (!wave && src ? 'Đang vẽ sóng âm… ' : '')}
        Kéo mép để chỉnh · Shift + kéo: dời cả đoạn · Alt: không bám câu hát
      </p>
      {verses && (
        <div className="piano-verse-rows">
          {verses.map((v, i) => (
            <fieldset key={i} className={'piano-section-row verse-' + (i + 1)}>
              <legend>{VERSE_STYLE[i].name}</legend>
              {[0, 1].map((k) => (
                <label key={k}>
                  {k ? 'Kết thúc' : 'Bắt đầu'} (giây)
                  <span className="piano-ms">
                    <button type="button" onClick={() => setEdge(i, k, v[k] - 10)} aria-label="Lùi 10 ms">
                      −10
                    </button>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      max={dur / 1000}
                      value={sec(v[k])}
                      onChange={(e) => setEdge(i, k, Math.round(Number(e.target.value) * 1000))}
                    />
                    <button type="button" onClick={() => setEdge(i, k, v[k] + 10)} aria-label="Tiến 10 ms">
                      +10
                    </button>
                  </span>
                  <button type="button" onClick={() => setEdge(i, k, now)}>
                    Lấy vị trí đang phát
                  </button>
                </label>
              ))}
              <span className="piano-hint">
                {((v[1] - v[0]) / 1000).toFixed(1)} s · {linesIn(v)} câu · {rate(v)} âm tiết/s
              </span>
              <button type="button" onClick={() => listen(i)}>
                Nghe {i ? 'Verse 2' : 'Verse 1'}
              </button>
            </fieldset>
          ))}
        </div>
      )}
      {verses && errors.length > 0 && (
        <p className="piano-quality bad" role="status">
          {errors.join('; ')}
        </p>
      )}
      <div className="piano-chart-actions">
        <button className="piano-primary" disabled={!analysis || !verses || errors.length > 0 || busy} onClick={() => onApply(verses)}>
          Dùng hai đoạn này
        </button>
      </div>
    </section>
  );
}
