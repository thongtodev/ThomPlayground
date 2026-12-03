import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ChartEditor from './ChartEditor.jsx';
import SegmentEditor from './SegmentEditor.jsx';
import Stage from '../../../features/piano/Stage.jsx';
import { verseStage } from '../../../features/piano/verses.js';
import { earnedTier, tierText } from '../../../features/piano/stars.js';
import { SCHEMA_VERSION } from '../../../../audio-worker/chart.mjs';
import { generatePack, generateVerseChart, suggestVerses, validatePack } from '../../../../audio-worker/verse.mjs';
import { analyzeDifficulty, compareChallenges } from '../../../../audio-worker/difficulty.mjs';

const clock = (ms) => {
  const s = Math.max(0, ms / 1000);
  return Math.floor(s / 60) + ':' + (s % 60).toFixed(1).padStart(4, '0');
};
const LEVEL_TABS = [
  ['star', 'Verse 1 · Star'],
  ['crown', 'Verse 2 · Crown'],
];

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
      <input type="range" min="0" max={durationMs} step="10" value={Math.round(t)} onChange={(e) => seek(Number(e.target.value))} aria-label="Vị trí phát" />
      <output>
        {clock(t)} / {clock(durationMs)}
      </output>
    </div>
  );
}

const METRICS = [
  ['totalNotes', 'Tổng số phím'],
  ['units', 'Lượt chấm'],
  ['notesPerSecond', 'Phím mỗi giây'],
  ['averageGapMs', 'Khoảng cách trung bình (ms)'],
  ['minimumGapMs', 'Khoảng cách ngắn nhất (ms)'],
  ['burstDensity', 'Dồn dập nhất (nhịp/giây)'],
  ['longestStream', 'Chuỗi liên hoàn dài nhất'],
  ['laneSwitching', 'Đổi làn trung bình'],
  [(d) => d.simultaneous.doubles + ' / ' + d.simultaneous.triples + ' / ' + d.simultaneous.holdTaps, 'Đôi / Ba / Giữ + chạm'],
  ['holdComplexity', 'Độ phức tạp phím giữ'],
  ['slideComplexity', 'Độ phức tạp phím trượt'],
  ['rhythmComplexity', 'Độ phức tạp nhịp'],
  [(d) => d.difficultyScore + ' · ' + d.label, 'Độ khó (0–100)'],
];

/** Chart Difficulty Analyzer: Star and Crown side by side. */
function DifficultyPanel({ star, crown }) {
  const s = useMemo(() => star && analyzeDifficulty(star), [star]),
    c = useMemo(() => crown && analyzeDifficulty(crown), [crown]);
  const warnings = compareChallenges(s, c);
  const cell = (d, k) => (!d ? '–' : typeof k === 'function' ? k(d) : d[k]);
  return (
    <section className="piano-analyzer" aria-label="Phân tích độ khó">
      <details>
        <summary>
          Độ khó: Star {s ? s.difficultyScore : '–'} · Crown {c ? c.difficultyScore : '–'}
        </summary>
      <table>
        <thead>
          <tr>
            <th>Chỉ số</th>
            <th>Verse 1 · Star</th>
            <th>Verse 2 · Crown</th>
          </tr>
        </thead>
        <tbody>
          {METRICS.map(([k, name]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>{cell(s, k)}</td>
              <td>{cell(c, k)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </details>
      {warnings.length > 0 && (
        <ul className="piano-warnings">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Beatmap Validator: both charts and the segments. */
function ValidatorPanel({ quality }) {
  const rows = [
    ['Verse 1 · Star', quality.star],
    ['Verse 2 · Crown', quality.crown],
  ];
  return (
    <section className={'piano-validator ' + (quality.passed ? 'ok' : 'bad')} aria-label="Kiểm tra beatmap" role="status">
      <h4>{quality.passed ? '✓ Đạt kiểm tra' : 'Chưa đạt kiểm tra'}</h4>
      {(!quality.passed || rows.some(([, q]) => q?.warnings?.length)) && (
        <ul>
          {rows
            .filter(([, q]) => !q?.passed || q.warnings?.length)
            .map(([name, q]) => (
              <li key={name}>
                <b>{name}:</b> {[...(q?.passed ? [] : q?.errors || ['chưa có']), ...(q?.warnings || [])].join('; ')}
              </li>
            ))}
          {quality.errors
            .filter((e) => !/^Verse \d: /.test(e))
            .map((e) => (
              <li key={e}>{e}</li>
            ))}
        </ul>
      )}
    </section>
  );
}

export default function PianoWorkbench({ admin, song, onChanged }) {
  const [state, setState] = useState(null),
    [msg, setMsg] = useState(''),
    [busy, setBusy] = useState(''),
    [src, setSrc] = useState(''),
    [work, setWork] = useState(null), // { star, crown } being edited
    [verses, setVerses] = useState(null),
    [dirty, setDirty] = useState(false),
    [gen, setGen] = useState(0), // reloads the note editor
    [tab, setTab] = useState('star'),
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
  const load = useCallback(
    async (reset = true) => {
      const d = await admin.open(current.current);
      setState(d);
      if (reset) {
        const base = d.draft || d.published;
        setWork(base ? { star: base.star, crown: base.crown } : null);
        setVerses(base?.verses || (d.analysis && suggestVerses(d.analysis)) || null);
        setDirty(false);
        setGen((g) => g + 1);
      }
      return d;
    },
    [admin],
  );
  useEffect(() => {
    setState(null);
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
  const quality = useMemo(
    () =>
      work
        ? validatePack({ schemaVersion: SCHEMA_VERSION, star: work.star, crown: work.crown }, { audioHash: song.id, durationMs: work.star.durationMs })
        : null,
    [work, song.id],
  );
  if (!state) return <p className="piano-hint">{msg || 'Đang mở bài…'}</p>;
  const { entry, published, draft, analysis } = state;
  const base = draft || published;
  const run = async (label, fn, ok) => {
    setBusy(label);
    setMsg('');
    try {
      const r = await fn();
      const d = await load(label !== 'meta');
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
  // Generate Star / Generate Crown / both, from the vocal analysis, in the browser.
  function generate(level) {
    if (!analysis) return setMsg('Chưa có phân tích giọng hát.');
    try {
      if (level === 'both') {
        const { pack, quality: q } = generatePack(analysis, verses);
        if (!pack) throw Error(q.reasons.join('; '));
        setWork({ star: pack.star, crown: pack.crown });
        setMsg('Đã tạo lại Star và Crown.' + (q.warnings.length ? ' ' + q.warnings.join('; ') : ''));
      } else {
        const i = level === 'star' ? 0 : 1,
          { chart, quality: q } = generateVerseChart(analysis, verses[i], level);
        setWork((w) => ({ ...w, [level]: chart }));
        setTab(level);
        setMsg('Đã tạo lại ' + (level === 'star' ? 'Star (Verse 1)' : 'Crown (Verse 2)') + '.' + (q.reasons.length ? ' ' + q.reasons.join('; ') : ''));
      }
      setDirty(true);
      setGen((g) => g + 1);
    } catch (e) {
      setMsg(e.message);
    }
  }
  async function testPlay(chart) {
    try {
      testCtx.current ||= new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      testCtx.current.resume().catch(() => {});
      if (!buffer.current) {
        setBusy('Đang tải âm thanh…');
        const res = await fetch(src);
        buffer.current = await testCtx.current.decodeAudioData(await res.arrayBuffer());
      }
      setTestResult(null);
      setTest({ map: verseStage(chart, Math.round(buffer.current.duration * 1000)), level: chart.difficulty, key: Date.now() });
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy('');
    }
  }
  const segmentsChanged = work && verses && (verses[0][0] !== work.star.startMs || verses[0][1] !== work.star.endMs || verses[1][0] !== work.crown.startMs || verses[1][1] !== work.crown.endMs);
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
          <input type="checkbox" name="visible" defaultChecked={entry.visible !== false} disabled={!entry.revision} /> Hiển thị cho người chơi
        </label>
        <button className="piano-primary" disabled={Boolean(busy)}>
          Lưu thông tin
        </button>
      </form>
      <p className="piano-hint">
        {published ? (published.star.source === 'admin' || published.crown.source === 'admin' ? 'Đã chỉnh tay' : 'Tự tạo') : 'Chưa xuất bản'}
        {draft && ' · có bản nháp'}
        {entry.review?.length > 0 && ' · Cần rà soát: ' + entry.review.join('; ')}
      </p>
      <AudioBar audio={audio} src={src} durationMs={analysis?.durationMs || base?.star.durationMs || entry.durationMs} stopAt={stopAt} />
      <SegmentEditor
        src={src}
        audio={audio}
        stopAt={stopAt}
        analysis={analysis}
        durationMs={analysis?.durationMs || base?.star.durationMs || entry.durationMs}
        verses={verses}
        onChange={setVerses}
        onApply={() => generate('both')}
        busy={Boolean(busy)}
      />
      {segmentsChanged && <p className="piano-hint">Mốc đã đổi, chưa tạo lại beatmap.</p>}
      <div className="piano-chart-actions piano-level-actions">
        <button disabled={!analysis || !verses || Boolean(busy)} onClick={() => generate('star')}>
          Tạo Star (Verse 1)
        </button>
        <button disabled={!analysis || !verses || Boolean(busy)} onClick={() => generate('crown')}>
          Tạo Crown (Verse 2)
        </button>
        <button
          disabled={Boolean(busy)}
          onClick={() =>
            run(
              'regen',
              () => admin.regenerate(entry),
              (r) =>
                admin.kind === 'cloud'
                  ? 'Đã đưa vào hàng đợi.'
                  : r?.status === 'published'
                    ? 'Đã tạo lại và xuất bản.'
                    : r?.status === 'draft-after-manual-edit'
                      ? 'Đã tạo bản nháp mới.'
                      : 'Bản mới chưa đạt, đã lưu làm bản nháp.',
            )
          }
        >
          {busy === 'regen' ? 'Đang phân tích…' : 'Tạo lại từ âm thanh'}
        </button>
      </div>
      {work ? (
        <>
          <div className="piano-tabs" role="tablist" aria-label="Thử thách">
            {LEVEL_TABS.map(([k, name]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
                {name} · {work[k].notes.length} phím
              </button>
            ))}
          </div>
          <ChartEditor
            key={gen + ':' + tab}
            chart={work[tab]}
            audio={audio}
            label={(tab === 'star' ? 'Verse 1 · Star' : 'Verse 2 · Crown') + (draft && !dirty ? ' (bản nháp)' : '')}
            onChange={(c) => {
              setWork((w) => ({ ...w, [tab]: c }));
              setDirty(true);
            }}
            onTestPlay={testPlay}
          />
          {quality && <ValidatorPanel quality={quality} />}
          <DifficultyPanel star={work.star} crown={work.crown} />
          <div className="piano-chart-actions piano-publish-actions">
            <button
              className="piano-primary"
              disabled={!dirty || !quality?.passed || Boolean(busy)}
              onClick={() => run('draft', () => admin.saveDraft(entry, base?.revision ?? null, work), 'Đã lưu bản nháp.')}
            >
              {busy === 'draft' ? 'Đang lưu…' : 'Lưu bản nháp'}
            </button>
            <button
              className="piano-primary"
              disabled={!draft || dirty || Boolean(busy) || draft.quality?.passed === false}
              onClick={() => run('publish', () => admin.publishDraft(entry, draft.revision), 'Đã xuất bản.')}
            >
              Xuất bản
            </button>
            {dirty && (
              <button disabled={Boolean(busy)} onClick={() => load().then(() => setMsg('Đã bỏ thay đổi.'))}>
                Bỏ thay đổi
              </button>
            )}
            {draft && !dirty && (
              <button disabled={Boolean(busy)} onClick={() => run('discard', () => admin.discardDraft(entry), 'Đã bỏ bản nháp.')}>
                Bỏ bản nháp
              </button>
            )}
          </div>
        </>
      ) : (
        <p className="piano-hint">
          Chưa có beatmap.
        </p>
      )}
      {busy && busy.length > 12 && <p role="status">{busy}</p>}
      {msg && (
        <p role="status" className="piano-admin-msg">
          {msg}
        </p>
      )}
      {testResult && (
        <p role="status" className="piano-admin-msg">
          Chơi thử {testResult.level === 'crown' ? 'Crown' : 'Star'}: {testResult.score} dép · {testResult.accuracy.toFixed(1)}% ·{' '}
          {tierText(testResult.level, earnedTier(testResult.level, testResult))} · Perfect {testResult.Perfect} · Good {testResult.Good} · Bad {testResult.Bad} · Miss{' '}
          {testResult.Miss} · Wrong {testResult.Wrong}
          {testResult.allPerfect ? ' · All Perfect' : testResult.fullCombo ? ' · Full Combo' : ''}
        </p>
      )}
      {test && (
        <Stage
          key={test.key}
          song={{ title: 'Chơi thử · ' + entry.title + ' · ' + (test.level === 'crown' ? 'Verse 2' : 'Verse 1') }}
          map={test.map}
          level={test.level}
          buffer={buffer.current}
          ctx={testCtx.current}
          lives={null}
          onFinish={(r) => {
            setTestResult({ ...r, level: test.level });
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

