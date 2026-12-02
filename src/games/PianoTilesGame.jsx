import React, { useEffect, useMemo, useRef, useState } from 'react';
import { sliceStage, stageKey } from '../features/piano/sections.js';
import { earnedStars, starText } from '../features/piano/stars.js';
import SongRanking from '../features/piano/SongRanking.jsx';
import Stage from '../features/piano/Stage.jsx';
import { asset, getMap, listSongs, localLibrary, recordRevision } from '../features/piano/repository.js';
import Icon from '../Icon';
import { useTerminology } from '../mvc/terminology/views/TerminologyProvider.jsx';
import { label, unit } from '../mvc/terminology/controller/terminologyController.js';
import '../styles/piano.css';

const HISTORY_KEY = 'piano-history';
export const fold = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();
const read = (key, initial) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? initial;
  } catch {
    return initial;
  }
};
export const clock = (ms) => Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0');

function Cover({ song }) {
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
    <span className="piano-cover" aria-hidden="true">
      {url ? <img alt="" loading="lazy" src={url} /> : '♫'}
    </span>
  );
}

export default function PianoTilesGame({ onHome, saveRecord, onEvent, onResultReady }) {
  const terminology = useTerminology(),
    dep = unit('dep', terminology);
  const [songs, setSongs] = useState([]),
    [query, search] = useState(''),
    [history, setHistory] = useState(() => read(HISTORY_KEY, [])),
    [game, setGame] = useState(null),
    [result, setResult] = useState(null),
    [loadingSong, setLoadingSong] = useState(null),
    [error, setError] = useState(''),
    [refreshKey, retry] = useState(0),
    [loading, setLoading] = useState(true),
    [openParts, setOpenParts] = useState('');
  const ctx = useRef(null),
    ticket = useRef(0);

  useEffect(() => {
    let live = true;
    setLoading(true);
    const refresh = () =>
      listSongs()
        .then((rows) => {
          if (!live) return;
          setSongs(rows);
          setError('');
        })
        .catch((e) => live && setError(e.message))
        .finally(() => live && setLoading(false));
    refresh();
    const timer = setInterval(refresh, 60000);
    return () => {
      live = false;
      clearInterval(timer);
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

  const records = (id, rev, level) =>
    history.filter((r) => r.rules === 3 && r.id === id && r.level === level && r.rev === rev);
  const best = (id, rev, level) => records(id, rev, level).reduce((a, r) => (r.score > (a?.score ?? -1) ? r : a), null);
  const bestFor = (song, section = null) => best(song.id, recordRevision(song, null), stageKey(section));

  const rows = useMemo(() => {
    const q = fold(query).trim();
    return songs.filter((s) => !q || fold(s.title + ' ' + s.artist).includes(q));
  }, [songs, query]);

  async function start(song, section = null) {
    const seq = ++ticket.current;
    setError('');
    setResult(null);
    setLoadingSong({ song, section });
    try {
      const context = (ctx.current ||= new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }));
      context.resume().catch(() => {});
      const [master, buffer] = await Promise.all([
        getMap(song),
        asset(song, 'mp3').then(async (url) => {
          const res = await fetch(url);
          if (!res.ok) throw Error('Không tải được nhạc của bài này');
          return context.decodeAudioData(await res.arrayBuffer());
        }),
      ]);
      if (seq !== ticket.current) return;
      if (Math.abs(buffer.duration * 1000 - master.durationMs) > 300)
        throw Error('Phím của bài này chưa khớp với nhạc. Chim cá chọn bài khác giúp chú, và báo Admin tạo lại nha!');
      const map = sliceStage({ ...master, audioDurationMs: Math.round(buffer.duration * 1000) }, section);
      setGame({
        map,
        buffer,
        song: section ? { ...song, title: song.title + ' · ' + section.name } : song,
        base: song,
        section,
        rev: recordRevision(song, master),
        level: stageKey(section),
        key: Date.now(),
      });
    } catch (e) {
      if (seq === ticket.current) setError(e.message);
    } finally {
      if (seq === ticket.current) setLoadingSong(null);
    }
  }

  function finish(r) {
    if (r.failed) {
      // Out of hearts: no record, no leaderboard entry; show how far the player got.
      setResult({ ...r, failed: true, stars: 0, id: game.base.id, level: game.level, section: game.section, rev: game.rev, song: game.base, display: game.song.title, totalMs: game.map.durationMs });
      setGame(null);
      return;
    }
    const prev = best(game.base.id, game.rev, game.level);
    const entry = {
        rules: 3,
        stars: earnedStars(r.accuracy),
        newBest: !prev || r.score > prev.score,
        ...r,
        id: game.base.id,
        title: game.base.title,
        level: game.level,
        section: game.section,
        rev: game.rev,
        date: Date.now(),
      },
      next = [entry, ...history].slice(0, 2000);
    setHistory(next);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    saveRecord?.('piano-stars-' + entry.id + '-' + entry.level + '-' + entry.rev, {
      kind: 'score',
      value: r.score,
      label: r.score + ' ' + dep,
    });
    onEvent?.({
      type: 'piano_finish',
      completed: 'piano',
      songId: entry.id,
      libraryIds: songs.map((s) => s.id),
      difficulty: entry.level,
      stars: entry.stars,
      ...r,
      result: {
        gameName: 'JGKiD Piano Tiles',
        summary: game.song.title + ' · ' + entry.stars + ' sao · ' + r.accuracy.toFixed(1) + '%',
        gameId: 'piano',
        variant: ['stars', entry.id, entry.level, entry.rev].join('/'),
        metricKind: 'score',
        metricValue: r.score,
        variantLabel: game.song.title,
        metricLabel: r.score + ' ' + dep,
        eligible: r.score > 0 && (!game.base.bundled || (!import.meta.env.VITE_SUPABASE_URL && import.meta.env.DEV)),
        details: entry,
      },
    });
    setResult({ ...entry, song: game.base, display: game.song.title });
    setGame(null);
  }

  if (game)
    return (
      <Stage
        key={game.key}
        song={game.song}
        map={game.map}
        buffer={game.buffer}
        ctx={ctx.current}
        onFinish={finish}
        onBack={() => setGame(null)}
        onHome={onHome}
        onReplay={() => setGame({ ...game, key: Date.now() })}
      />
    );

  return (
    <main className="piano-library">
      <header className="piano-library-head">
        <button className="back-link" onClick={onHome}>
          Trang chủ
        </button>
        <span className="eyebrow">PIANO TILES · THƠM PLAYGROUND</span>
        <h1>JGKiD Piano Tiles</h1>
        <p>Chú Thơm hát tới câu nào, chim cá chạm phím đen theo câu đó nha! Phím nào rơi xuống trước thì chạm trước.{songs.length > 0 && ' ' + songs.length + ' bài.'}</p>
      </header>
      {result ? (
        <section className={'piano-result' + (result.failed ? ' failed' : '')} aria-label="Kết quả">
          {result.failed && (
            <p className="piano-result-failed">
              <span aria-hidden="true">💔</span> Hết tim mất rồi, mình thử lại nha! Chim cá trượt {result.Miss} phím ở {clock(result.reachedMs)} / {clock(result.totalMs)}.
            </p>
          )}
          {!result.failed && (
            <p className="piano-result-won">
              <Icon name="music" size={18} /> Xong bài rồi, chim cá ơi!
            </p>
          )}
          <h2>{result.display}</h2>
          <p className="piano-result-stars" aria-label={result.stars + ' trên 3 sao'}>
            {starText(result.stars)}
          </p>
          {result.newBest && !result.failed && <p className="piano-badge">Kỷ lục mới nè!</p>}
          <dl className="piano-result-grid">
            <div>
              <dt>Tổng {dep}</dt>
              <dd>{result.score}</dd>
            </div>
            <div>
              <dt>{result.failed ? 'Đã chơi' : 'Chính xác'}</dt>
              <dd>
                {result.failed
                  ? Math.min(100, Math.round((100 * result.reachedMs) / (result.totalMs || 1))) + '%'
                  : result.accuracy.toFixed(1) + '%'}
              </dd>
            </div>
            <div>
              <dt>Combo cao nhất</dt>
              <dd>{result.maxCombo}</dd>
            </div>
          </dl>
          <p className="piano-judgements">
            {['Perfect', 'Great', 'Good', 'Miss'].map((k) => (
              <span key={k} className={'grade-' + k}>
                {k} <b>{result[k]}</b>
              </span>
            ))}
          </p>
          <p className="piano-muted">
            {result.failed ? 'Lượt này không tính kỷ lục. ' : ''}
            {(() => {
              const record = best(result.id, result.rev, result.level)?.score ?? (result.failed ? null : result.score);
              return record === null ? 'Chưa có ' + label('personalRecord', terminology).toLocaleLowerCase('vi-VN') + ' cho bài này.' : label('personalRecord', terminology) + ': ' + record + ' ' + dep;
            })()}
          </p>
          <div className="piano-actions">
            <button className="piano-primary" onClick={() => start(result.song, result.section)}>
              Chơi lại
            </button>
            <button onClick={() => setResult(null)}>Chọn bài khác</button>
            {result.score > 0 && !result.failed && (
              <button onClick={() => onResultReady?.()}>
                <Icon name="trophy" size={16} /> {label('ranking', terminology)}
              </button>
            )}
          </div>
          {!result.song.bundled && <SongRanking song={result.song} level={result.level} />}
        </section>
      ) : (
        <>
          <label className="piano-search">
            <span className="sr-only">Tìm bài hát</span>
            <input
              type="search"
              placeholder="Tìm tên bài hoặc nghệ sĩ (gõ không dấu cũng được)"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <ul className="piano-rows">
            {rows.map((s) => {
              const record = bestFor(s);
              const sections = s.sections || [];
              return (
                <li className="piano-track" key={s.id}>
                  <button className="piano-song" disabled={Boolean(loadingSong)} onClick={() => start(s)}>
                    <Cover song={s} />
                    <span className="piano-song-text">
                      <strong>{s.title}</strong>
                      <small>{s.artist}</small>
                      <small>
                        {clock(s.durationMs)} ·{' '}
                        <span className="piano-stars" aria-label={(record?.stars || 0) + ' trên 3 sao'}>
                          {starText(record?.stars || 0)}
                        </span>
                        {record ? ' · ' + record.score + ' ' + dep : ''}
                      </small>
                    </span>
                  </button>
                  {sections.length > 0 && (
                    <div className="piano-parts">
                      <button
                        className="piano-parts-toggle"
                        aria-expanded={openParts === s.id}
                        onClick={() => setOpenParts(openParts === s.id ? '' : s.id)}
                      >
                        Chọn màn ({sections.length})
                      </button>
                      {openParts === s.id && (
                        <div className="piano-parts-list">
                          <button disabled={Boolean(loadingSong)} onClick={() => start(s)}>
                            Cả bài · {clock(s.durationMs)} · {starText(record?.stars || 0)}
                          </button>
                          {sections.map((part) => (
                            <button disabled={Boolean(loadingSong)} key={stageKey(part)} onClick={() => start(s, part)}>
                              {part.name} · {clock(part.endMs - part.startMs)} · {starText(bestFor(s, part)?.stars || 0)}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {loading && <p className="piano-muted">Đang mở thư viện nhạc…</p>}
          {!loading && !error && !songs.length && (
            <section className="piano-empty">
              <h2>{localLibrary ? 'Thư viện nhạc đang trống' : 'Chưa có bài hát được xuất bản'}</h2>
              <button onClick={() => retry((v) => v + 1)}>Tải lại thư viện</button>
            </section>
          )}
          {!loading && songs.length > 0 && !rows.length && (
            <section className="piano-empty">
              <p>Chú chưa tìm thấy bài nào khớp, chim cá thử gõ tên khác nha!</p>
              <button onClick={() => search('')}>Xóa tìm kiếm</button>
            </section>
          )}
        </>
      )}
      {loadingSong && (
        <div className="piano-loading" role="status" aria-live="polite">
          <span className="piano-spinner" aria-hidden="true" />
          <p>
            Đang mở {loadingSong.song.title}
            {loadingSong.section ? ' · ' + loadingSong.section.name : ''}…
          </p>
          <small>Nhạc và phím sẵn sàng là vào chơi liền nha!</small>
        </div>
      )}
      {error && (
        <section className="piano-empty" role="alert">
          <p>{error}</p>
          {!songs.length && <button onClick={() => retry((v) => v + 1)}>Thử lại</button>}
        </section>
      )}
    </main>
  );
}
