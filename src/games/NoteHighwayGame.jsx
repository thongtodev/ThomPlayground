import React, { useEffect, useMemo, useRef, useState } from 'react';
import HighwayStage from '../features/note-highway/HighwayStage.jsx';
import { asset, audioBytes, bestRecord, checkPlayable, getChart, listSongs, readHistory, saveHistory } from '../features/note-highway/repository.js';
import { GAME_ID, RULES, SETTINGS_KEY } from '../features/note-highway/config.js';
import { enterFullscreen, isTouchDevice, leaveFullscreen } from '../features/note-highway/fullscreen.js';
import Icon from '../Icon';
import { gameEffect, CountUp } from '../effects/GameEffects.jsx';
import { useTerminology } from '../mvc/terminology/views/TerminologyProvider.jsx';
import { label, unit } from '../mvc/terminology/controller/terminologyController.js';
import '../styles/note-highway.css';

const BY_TITLE = new Intl.Collator('vi', { sensitivity: 'base', numeric: true });
const fold = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();
const clock = (ms) => Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0');
const GRADE_KEYS = ['Perfect', 'Good', 'Bad', 'Miss', 'Wrong'];

function readSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
    if (typeof s.low === 'boolean') return s;
  } catch {}
  // First visit: weak devices start in low graphics.
  const weak = (navigator.deviceMemory && navigator.deviceMemory <= 3) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4);
  return { low: Boolean(weak) };
}

function Cover({ song, className = 'nh-cover' }) {
  const [url, set] = useState('');
  useEffect(() => {
    let live = true;
    set('');
    if (song.cover)
      asset(song, 'jpg')
        .then((x) => live && set(x))
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [song.id, song.bundled, song.cover]);
  return (
    <span className={className} aria-hidden="true">
      {url ? <img alt="" loading="lazy" src={url} /> : <Icon name="music" size={22} />}
    </span>
  );
}

export default function NoteHighwayGame({ onHome, saveRecord, onEvent, onResultReady, playSound, stageSettings }) {
  const landscape = stageSettings?.lockLandscape !== false; // Admin: Đêm Diễn Của Thơm → khóa màn hình ngang
  const terminology = useTerminology(),
    dep = unit('dep', terminology);
  const [songs, setSongs] = useState([]),
    [query, search] = useState(''),
    [history, setHistory] = useState(readHistory),
    [picked, setPicked] = useState(null), // { song, chart, chartId, version, source } once its chart is known
    [game, setGame] = useState(null),
    [result, setResult] = useState(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(null), // { title, progress }
    [error, setError] = useState(''),
    [settings, setSettings] = useState(readSettings),
    [refreshKey, retry] = useState(0);
  // Leaving the game leaves fullscreen too (same as UNO).
  useEffect(() => leaveFullscreen, []);
  const ctx = useRef(null),
    ticket = useRef(0),
    decoded = useRef(new Map()); // song id → AudioBuffer (last two songs): replay starts at once

  useEffect(() => {
    let live = true;
    setLoading(true);
    listSongs()
      .then((rows) => live && (setSongs(rows), setError('')))
      .catch((e) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [refreshKey]);
  useEffect(
    () => () => {
      ticket.current++;
      ctx.current?.close();
      ctx.current = null;
    },
    [],
  );
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {}
  }, [settings]);

  const rows = useMemo(() => {
    const q = fold(query).trim();
    // A → Z by title (Vietnamese order, case and accents aside), then by artist.
    return songs
      .filter((s) => !q || fold(s.title + ' ' + s.artist).includes(q))
      .sort((x, y) => BY_TITLE.compare(x.title, y.title) || BY_TITLE.compare(x.artist || '', y.artist || ''));
  }, [songs, query]);

  async function open(song) {
    const seq = ++ticket.current;
    setError('');
    setResult(null);
    setPicked({ song, loading: true });
    try {
      const c = await getChart(song);
      if (seq !== ticket.current) return;
      setPicked({ song, ...c });
    } catch (e) {
      if (seq === ticket.current) {
        setPicked(null);
        setError(e.message);
      }
    }
  }

  async function play(target = picked) {
    if (!target?.chart) return;
    const seq = ++ticket.current,
      { song } = target;
    setError('');
    setResult(null);
    // Still inside the tap: phones go fullscreen and sideways before the song loads.
    if (landscape && isTouchDevice()) enterFullscreen(true);
    const context = (ctx.current ||= new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }));
    context.resume().catch(() => {});
    try {
      let buffer = decoded.current.get(song.id);
      if (!buffer) {
        setBusy({ title: song.title, progress: 0 });
        const bytes = await audioBytes(song, (p) => seq === ticket.current && setBusy((b) => (b ? { ...b, progress: p } : b)));
        buffer = await context.decodeAudioData(bytes);
        if (seq !== ticket.current) return;
        decoded.current.delete(song.id);
        decoded.current.set(song.id, buffer);
        while (decoded.current.size > 2) decoded.current.delete(decoded.current.keys().next().value);
      }
      checkPlayable(target.chart, song, Math.round(buffer.duration * 1000));
      setGame({ ...target, buffer, key: Date.now() });
    } catch (e) {
      if (seq === ticket.current) setError(e.message);
    } finally {
      if (seq === ticket.current) setBusy(null);
    }
  }

  function finish(r) {
    const { song, chartId, version } = game,
      prev = bestRecord(history, song.id, chartId);
    const entry = { ...r, rules: RULES, id: song.id, title: song.title, chartId, version, chartRevision: game.chart.revision, date: Date.now() };
    setHistory(saveHistory(entry));
    saveRecord?.('note-highway-' + song.id + '-' + chartId, { kind: 'score', value: r.score, label: r.score + ' ' + dep });
    onEvent?.({
      type: 'note_highway_finish',
      songId: song.id,
      score: r.score,
      accuracy: r.accuracy,
      maxCombo: r.maxCombo,
      rank: r.rank,
      completed: GAME_ID,
      result: {
        gameName: 'Đêm Diễn Của Thơm',
        summary: song.title + ' · Hạng ' + r.rank + ' · ' + r.accuracy.toFixed(1) + '%',
        gameId: GAME_ID,
        variant: song.id + '/' + chartId,
        metricKind: 'score',
        metricValue: r.score,
        variantLabel: song.title,
        metricLabel: r.score + ' ' + dep,
        // Online records only on a chart Admin published.
        eligible: r.score > 0 && (!song.bundled || (!import.meta.env.VITE_SUPABASE_URL && import.meta.env.DEV)),
        details: entry,
      },
    });
    const newBest = !prev || r.score > prev.score;
    gameEffect(r.rank === 'D' ? { type: 'lose', selector: '.nh-result' } : { type: 'win' });
    if (newBest && r.rank !== 'D') setTimeout(() => playSound?.('record'), 700);
    setResult({ ...entry, song, newBest, prevBest: prev });
    setGame(null);
  }

  if (game)
    return (
      <HighwayStage
        key={game.key}
        song={game.song}
        chart={game.chart}
        buffer={game.buffer}
        ctx={ctx.current}
        low={settings.low}
        onLowChange={(low) => setSettings((s) => ({ ...s, low }))}
        onFinish={finish}
        onBack={() => setGame(null)}
        onHome={onHome}
        onReplay={() => setGame({ ...game, key: Date.now() })}
        landscape={landscape}
      />
    );

  const best = picked?.song ? bestRecord(history, picked.song.id, picked.chartId) : null;
  return (
    <main className="nh-library">
      <header className="nh-library-head">
        <button className="back-link" onClick={onHome}>
          Trang chủ
        </button>
        <span className="eyebrow">NOTE HIGHWAY · THƠM PLAYGROUND</span>
        <h1>Đêm Diễn Của Thơm</h1>
        <p>Chọn một bài, chú Thơm lên hát, còn chim cá giữ nhịp tới nốt cuối cùng nha!</p>
      </header>

      {result ? (
        <section className={'nh-result rank-' + result.rank} aria-label="Kết quả">
          <Cover song={result.song} className="nh-result-cover" />
          <p className="nh-result-kicker">Xong cả bài!</p>
          <h2>{result.song.title}</h2>
          <div className="nh-result-rank" aria-label={'Hạng ' + result.rank}>
            {result.rank}
          </div>
          <p className="nh-badges">
            {result.newBest && <span className="nh-badge">Kỷ lục mới!</span>}
            {result.allPerfect && <span className="nh-badge ap">All Perfect</span>}
            {result.fullCombo && !result.allPerfect && <span className="nh-badge fc">Full Combo</span>}
          </p>
          <dl className="nh-result-grid">
            <div>
              <dt>{dep[0].toLocaleUpperCase('vi-VN') + dep.slice(1)}</dt>
              <dd>
                <CountUp value={result.score} playSound={playSound} />
              </dd>
            </div>
            <div>
              <dt>Chính xác</dt>
              <dd>{result.accuracy.toFixed(1)}%</dd>
            </div>
            <div>
              <dt>Combo cao nhất</dt>
              <dd>{result.maxCombo}</dd>
            </div>
          </dl>
          <p className="nh-judgements">
            {GRADE_KEYS.map((k) => (
              <span key={k} className={'grade-' + k}>
                {k} <b>{result[k]}</b>
              </span>
            ))}
          </p>
          {result.prevBest && !result.newBest && (
            <p className="nh-muted">
              {label('personalRecord', terminology)}: {result.prevBest.score} {dep} · Hạng {result.prevBest.rank}
            </p>
          )}
          <div className="nh-actions">
            <button className="nh-primary" onClick={() => play({ ...picked, song: result.song })}>
              Chơi lại
            </button>
            <button onClick={() => setResult(null)}>Chọn bài khác</button>
            {result.score > 0 && (
              <button onClick={() => onResultReady?.()}>
                <Icon name="trophy" size={16} /> {label('ranking', terminology)}
              </button>
            )}
          </div>
        </section>
      ) : picked ? (
        <section className="nh-detail" aria-label={'Thông tin bài ' + picked.song.title}>
          <button className="text-button nh-detail-back" onClick={() => setPicked(null)}>
            ← Danh sách bài
          </button>
          <div className="nh-detail-head">
            <Cover song={picked.song} className="nh-detail-cover" />
            <div>
              <h2>{picked.song.title}</h2>
              <p>{picked.song.artist}</p>
            </div>
          </div>
          {picked.loading ? (
            <p className="nh-muted">Đang chuẩn bị bản đồ nốt…</p>
          ) : (
            <>
              <dl className="nh-facts">
                <div>
                  <dt>Thời lượng</dt>
                  <dd>{clock(picked.chart.durationMs)}</dd>
                </div>
              </dl>
              {best && (
                <p className="nh-muted">
                  {label('personalRecord', terminology)}: {best.score} {dep} · Hạng {best.rank} · {best.accuracy.toFixed(1)}%
                </p>
              )}
              <button className="nh-primary nh-play" disabled={Boolean(busy)} onClick={() => play()}>
                <Icon name="play" size={18} /> Chơi
              </button>
              <p className="nh-hint">Phím lao tới đâu, chim cá chạm theo nhịp tới đó nha! Gặp phím dài thì giữ chặt tay tới hết phím nhé. Chơi trên máy tính thì dùng D F J K nhé!</p>
              <label className="nh-toggle">
                <input type="checkbox" checked={settings.low} onChange={(e) => setSettings((s) => ({ ...s, low: e.target.checked }))} /> Đồ họa nhẹ (máy yếu)
              </label>
            </>
          )}
        </section>
      ) : (
        <>
          <label className="nh-search">
            <span className="sr-only">Tìm bài hát</span>
            <input type="search" placeholder="Tìm bài hát" value={query} onChange={(e) => search(e.target.value)} />
          </label>
          <ul className="nh-rows">
            {rows.map((s) => {
              const b = bestRecord(history, s.id);
              return (
                <li key={s.id}>
                  <button className="nh-song" disabled={!s.nh} onClick={() => open(s)}>
                    <Cover song={s} />
                    <span className="nh-song-text">
                      <strong>{s.title}</strong>
                      <small>{s.artist}</small>
                    </span>
                    <span className="nh-song-meta">
                      {s.nh ? (b ? <b className={'rank-' + b.rank}>{b.rank}</b> : <small>{clock(s.durationMs)}</small>) : <small>Chưa có bản đồ</small>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {loading && <p className="nh-muted">Đang mở thư viện nhạc…</p>}
          {!loading && songs.length > 0 && !songs.some((s) => s.nh) && (
            <p className="nh-muted">Chưa có bài nào lên sân khấu. Chim cá chờ Admin phát hành bản đồ nha!</p>
          )}
          {!loading && !error && !songs.length && (
            <section className="nh-empty">
              <h2>Sân khấu đang chuẩn bị</h2>
              <p>Chú Thơm chưa chọn xong bài cho đêm diễn, chim cá ghé lại sau nha!</p>
              <button onClick={() => retry((v) => v + 1)}>Tải lại</button>
            </section>
          )}
          {!loading && songs.length > 0 && !rows.length && (
            <section className="nh-empty">
              <p>Không tìm thấy bài nào.</p>
              <button onClick={() => search('')}>Xóa tìm kiếm</button>
            </section>
          )}
        </>
      )}
      {busy && (
        <div className="nh-loading" role="status" aria-live="polite">
          <span className="nh-spinner" aria-hidden="true" />
          <p>{busy.title}</p>
          {busy.progress > 0 && busy.progress < 1 && <small>{Math.round(busy.progress * 100)}%</small>}
        </div>
      )}
      {error && (
        <section className="nh-empty" role="alert">
          <p>{error}</p>
          {!songs.length && <button onClick={() => retry((v) => v + 1)}>Thử lại</button>}
        </section>
      )}
    </main>
  );
}
