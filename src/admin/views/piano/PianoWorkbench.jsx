import React, { useCallback, useEffect, useRef, useState } from 'react';
import ChartEditor from './ChartEditor.jsx';
import Stage from '../../../features/piano/Stage.jsx';
import { sliceStage, validateSections } from '../../../features/piano/sections.js';
import { starText, earnedStars } from '../../../features/piano/stars.js';

const sec = (ms) => (ms == null ? '' : (ms / 1000).toFixed(3));
const clock = (ms) => {
  const s = Math.max(0, ms / 1000);
  return Math.floor(s / 60) + ':' + (s % 60).toFixed(1).padStart(4, '0');
};

function AudioBar({ audio, src, durationMs, stopAt }) {
  const [t, setT] = useState(0),
    [playing, setPlaying] = useState(false);
  useEffect(() => {
    let raf;
    const tick = () => {
      const el = audio.current;
      if (el) {
        setT(el.currentTime * 1000);
        setPlaying(!el.paused);
        if (stopAt.current != null && el.currentTime * 1000 >= stopAt.current) {
          el.pause();
          stopAt.current = null;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [audio, stopAt]);
  const seek = (ms) => {
    if (audio.current) audio.current.currentTime = Math.max(0, Math.min(durationMs, ms) / 1000);
  };
  return (
    <div className="piano-audio-bar">
      <audio ref={audio} src={src} preload="auto" />
      <button
        className="piano-primary"
        onClick={() => {
          stopAt.current = null;
          audio.current.paused ? audio.current.play() : audio.current.pause();
        }}
      >
        {playing ? 'Tạm dừng' : 'Phát'}
      </button>
      <button onClick={() => seek(t - 5000)} aria-label="Lùi 5 giây">
        −5s
      </button>
      <button onClick={() => seek(t + 5000)} aria-label="Tiến 5 giây">
        +5s
      </button>
      <input
        type="range"
        min="0"
        max={durationMs}
        step="10"
        value={Math.round(t)}
        onChange={(e) => seek(Number(e.target.value))}
        aria-label="Vị trí phát"
      />
      <output>
        {clock(t)} / {clock(durationMs)}
      </output>
    </div>
  );
}

function SectionsEditor({ entry, chart, audio, stopAt, onSave, busy }) {
  const [rows, setRows] = useState(entry.sections || []),
    [msg, setMsg] = useState('');
  useEffect(() => setRows(entry.sections || []), [entry]);
  const edit = (i, patch) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const now = () => Math.round((audio.current?.currentTime || 0) * 1000);
  const listen = async (row) => {
    try {
      sliceStage(chart, row);
      audio.current.currentTime = row.startMs / 1000;
      stopAt.current = row.endMs;
      await audio.current.play();
    } catch (e) {
      setMsg(e.message);
    }
  };
  return (
    <section className="piano-sections">
      <h4>Chia màn</h4>
      <p className="piano-hint">Bài chưa chia vẫn chơi nguyên bài. Đổi tên màn giữ kỷ lục; đổi mốc đầu/cuối tách bảng điểm mới.</p>
      {rows.map((row, i) => (
        <fieldset key={i} className="piano-section-row">
          <legend>Màn {i + 1}</legend>
          <label>
            Tên
            <input value={row.name} maxLength={80} onChange={(e) => edit(i, { name: e.target.value })} />
          </label>
          {[
            ['startMs', 'Bắt đầu'],
            ['endMs', 'Kết thúc'],
          ].map(([k, l]) => (
            <label key={k}>
              {l} (giây)
              <input
                type="number"
                step="0.001"
                min="0"
                max={chart.durationMs / 1000}
                value={sec(row[k])}
                onChange={(e) => edit(i, { [k]: Math.round(Number(e.target.value) * 1000) })}
              />
              <button type="button" onClick={() => edit(i, { [k]: now() })}>
                Lấy vị trí đang phát
              </button>
            </label>
          ))}
          <span className="piano-hint">
            {(() => {
              try {
                return sliceStage(chart, row).notes.length + ' nốt';
              } catch (e) {
                return e.message;
              }
            })()}
          </span>
          <button type="button" onClick={() => listen(row)}>
            Nghe đoạn này
          </button>
          <button type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
            Xóa màn
          </button>
        </fieldset>
      ))}
      <div className="piano-chart-actions">
        <button
          type="button"
          onClick={() => {
            const start = now();
            setRows([...rows, { name: rows.length ? 'Màn ' + (rows.length + 1) : 'Verse 1', startMs: start, endMs: Math.min(chart.durationMs, start + 30000) }]);
          }}
        >
          Thêm màn từ vị trí đang phát
        </button>
        <button
          className="piano-primary"
          disabled={busy}
          onClick={async () => {
            try {
              const clean = validateSections(rows, chart);
              await onSave(clean);
              setMsg('Đã lưu các màn.');
            } catch (e) {
              setMsg(e.message);
            }
          }}
        >
          Lưu các màn
        </button>
      </div>
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}

export default function PianoWorkbench({ admin, song, onChanged }) {
  const [state, setState] = useState(null),
    [msg, setMsg] = useState(''),
    [busy, setBusy] = useState(''),
    [viewDraft, setViewDraft] = useState(false),
    [src, setSrc] = useState(''),
    [test, setTest] = useState(null),
    [testResult, setTestResult] = useState(null);
  const audio = useRef(null),
    stopAt = useRef(null),
    testCtx = useRef(null),
    buffer = useRef(null),
    current = useRef(song);
  current.current = song;
  // Reload only when another song is opened: list refreshes (polling, saves)
  // give a new song object for the same song and must not reset the editor.
  const load = useCallback(async () => {
    const d = await admin.open(current.current);
    setState(d);
    return d;
  }, [admin]);
  useEffect(() => {
    setState(null);
    setViewDraft(false);
    setMsg('');
    load().catch((e) => setMsg(e.message));
    admin
      .audioUrl(song)
      .then(setSrc)
      .catch((e) => setMsg(e.message));
    buffer.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin, song.id, load]);
  useEffect(() => () => testCtx.current?.close(), []);
  if (!state) return <p className="piano-hint">{msg || 'Đang mở bài…'}</p>;
  const { entry, published, draft } = state;
  const chart = viewDraft && draft ? draft : published;
  const run = async (label, fn, ok) => {
    setBusy(label);
    setMsg('');
    try {
      const r = await fn();
      const d = await load();
      onChanged?.(d.entry);
      setMsg(typeof ok === 'function' ? ok(r) : ok);
      return r;
    } catch (e) {
      setMsg(e.status === 409 ? e.message : 'Không lưu được: ' + e.message);
      if (e.status === 409) await load().catch(() => {});
    } finally {
      setBusy('');
    }
  };
  async function testPlay(c) {
    try {
      testCtx.current ||= new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      testCtx.current.resume().catch(() => {});
      if (!buffer.current) {
        setBusy('Đang tải âm thanh…');
        const res = await fetch(src);
        buffer.current = await testCtx.current.decodeAudioData(await res.arrayBuffer());
      }
      setTestResult(null);
      setTest({ map: sliceStage({ ...c, audioDurationMs: Math.round(buffer.current.duration * 1000) }, null), key: Date.now() });
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy('');
    }
  }
  return (
    <div className="piano-workbench">
      <form
        className="piano-meta"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          run(
            'meta',
            () =>
              admin.saveMeta(entry, entry.updatedAt ?? null, {
                title: f.get('title'),
                artist: f.get('artist'),
                album: f.get('album'),
                visible: f.get('visible') === 'on',
              }),
            'Đã lưu thông tin bài.',
          );
        }}
        key={entry.updatedAt + ':' + entry.revision}
      >
        <label>
          Tên bài
          <input name="title" defaultValue={entry.title} maxLength={300} required />
        </label>
        <label>
          Nghệ sĩ
          <input name="artist" defaultValue={entry.artist} maxLength={300} required />
        </label>
        <label>
          Album
          <input name="album" defaultValue={entry.album || ''} maxLength={300} />
        </label>
        <label className="piano-check">
          <input type="checkbox" name="visible" defaultChecked={entry.visible !== false} disabled={!entry.revision} /> Hiển thị cho người
          chơi
        </label>
        <button className="piano-primary" disabled={Boolean(busy)}>
          Lưu thông tin
        </button>
      </form>
      <p className="piano-hint">
        {entry.revision ? 'Beatmap đang phục vụ: ' + (published?.source === 'admin' ? 'đã chỉnh tay' : 'tự tạo') + ' · ' + (published?.generatorVersion || '') : 'Chưa có beatmap đạt kiểm tra (người chơi chưa thấy bài này).'}
        {entry.review?.length > 0 && ' · Cần rà soát: ' + entry.review.join('; ')}
      </p>
      <AudioBar audio={audio} src={src} durationMs={(published || draft)?.durationMs || entry.durationMs} stopAt={stopAt} />
      {draft && (
        <section className="piano-draft">
          <strong>Bản nháp từ bộ sinh {draft.generatorVersion}</strong> · {draft.notes.length} nốt ·{' '}
          {draft.quality?.passed === false ? 'chưa đạt: ' + (draft.quality.reasons || []).join('; ') : 'đạt kiểm tra'}
          <div className="piano-chart-actions">
            <button onClick={() => setViewDraft(!viewDraft)}>{viewDraft ? 'Xem bản đang phục vụ' : 'Xem/sửa bản nháp'}</button>
            <button
              className="piano-primary"
              disabled={Boolean(busy) || draft.quality?.passed === false}
              onClick={() =>
                run('publish', () => admin.publishDraft(entry, draft.revision), 'Đã xuất bản bản nháp. Kỷ lục được tách theo phiên bản mới.').then(() =>
                  setViewDraft(false),
                )
              }
            >
              Xuất bản bản nháp
            </button>
            <button disabled={Boolean(busy)} onClick={() => run('discard', () => admin.discardDraft(entry), 'Đã bỏ bản nháp.').then(() => setViewDraft(false))}>
              Bỏ bản nháp
            </button>
          </div>
        </section>
      )}
      <div className="piano-chart-actions">
        <button
          disabled={Boolean(busy)}
          onClick={() =>
            run(
              'regen',
              () => admin.regenerate(entry),
              (r) =>
                admin.kind === 'cloud'
                  ? 'Đã đưa vào hàng đợi worker. Bản mới sẽ hiện khi worker xử lý xong.'
                  : r?.status === 'published'
                    ? 'Đã tạo lại và xuất bản (đạt kiểm tra).'
                    : r?.status === 'draft-after-manual-edit'
                      ? 'Đã tạo bản nháp mới. Bản chỉnh tay vẫn đang phục vụ cho đến khi bạn xuất bản bản nháp.'
                      : 'Bản mới chưa đạt kiểm tra, đã lưu làm bản nháp để rà soát.',
            )
          }
        >
          {busy === 'regen' ? 'Đang tạo lại beatmap (có thể mất 1–2 phút)…' : 'Tạo lại beatmap từ âm thanh gốc'}
        </button>
      </div>
      {chart ? (
        <ChartEditor
          key={chart.revision + (viewDraft ? ':draft' : '')}
          chart={chart}
          audio={audio}
          label={viewDraft ? 'Bản nháp' : 'Beatmap đang phục vụ'}
          saving={busy === 'chart'}
          onSave={(c) =>
            run(
              'chart',
              () => admin.saveChart(entry, viewDraft ? draft.revision : published?.revision, c, viewDraft ? 'draft' : 'published'),
              (r) =>
                'Đã lưu beatmap chỉnh tay và đưa vào phục vụ.' +
                (r?.droppedSections ? ' ' + r.droppedSections + ' màn không còn nốt đã bị bỏ.' : ''),
            ).then(() => setViewDraft(false))
          }
          onTestPlay={testPlay}
        />
      ) : (
        <p className="piano-hint">Chưa có beatmap.</p>
      )}
      {published && (
        <SectionsEditor
          entry={entry}
          chart={published}
          audio={audio}
          stopAt={stopAt}
          busy={Boolean(busy)}
          onSave={(sections) => run('sections', () => admin.saveSections(entry, entry.updatedAt ?? null, sections), 'Đã lưu các màn.')}
        />
      )}
      {busy && busy.length > 12 && <p role="status">{busy}</p>}
      {msg && (
        <p role="status" className="piano-admin-msg">
          {msg}
        </p>
      )}
      {testResult && (
        <p role="status" className="piano-admin-msg">
          Chơi thử: {testResult.score} điểm · {testResult.accuracy.toFixed(1)}% · {starText(earnedStars(testResult.accuracy))} · Perfect {testResult.Perfect} · Great{' '}
          {testResult.Great} · Good {testResult.Good} · Miss {testResult.Miss}
        </p>
      )}
      {test && (
        <Stage
          key={test.key}
          song={{ title: 'Chơi thử · ' + entry.title }}
          map={test.map}
          buffer={buffer.current}
          ctx={testCtx.current}
          lives={null}
          onFinish={(r) => {
            setTestResult(r);
            setTest(null);
          }}
          onBack={() => setTest(null)}
          onHome={() => setTest(null)}
          onReplay={() => setTest({ ...test, key: Date.now() })}
        />
      )}
    </div>
  );
}
