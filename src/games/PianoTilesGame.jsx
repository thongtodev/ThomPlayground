import React, { useEffect, useMemo, useRef, useState } from 'react';
import { verseStage } from '../features/piano/verses.js';
import { earnedTier, tierText, tierName } from '../features/piano/stars.js';
import { HISTORY_KEY, RULES, bestRecord, verse2Unlocked } from '../features/piano/records.js';
import SongRanking from '../features/piano/SongRanking.jsx';
import Stage from '../features/piano/Stage.jsx';
import { asset, audioBytes, getPack, listSongs, localLibrary } from '../features/piano/repository.js';
import Icon from '../Icon';
import { gameEffect, ResultStars, CountUp } from '../effects/GameEffects.jsx';
import { GRADE_LABEL } from '../features/piano/effects.js';
import { useTerminology } from '../mvc/terminology/views/TerminologyProvider.jsx';
import { label, unit } from '../mvc/terminology/controller/terminologyController.js';
import '../styles/piano.css';

const OLD_HISTORY_KEY = 'piano-history'; // whole-song records from before the verse challenges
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

export const VERSES = [
  { verse: 1, level: 'star', name: 'Star', title: 'Thử thách Ngôi sao' },
  { verse: 2, level: 'crown', name: 'Crown', title: 'Thử thách Vương miện' },
];
const GRADE_KEYS = ['Perfect', 'Good', 'Bad', 'Miss', 'Wrong'];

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

export default function PianoTilesGame({ onHome, saveRecord, onEvent, onResultReady, playSound }) {
  const terminology = useTerminology(),
    dep = unit('dep', terminology);
  const [songs, setSongs] = useState([]),
    [query, search] = useState(''),
    [history, setHistory] = useState(() => read(HISTORY_KEY, [])),
    [revs, setRevs] = useState({}), // song id → { 1: star chart revision, 2: crown chart revision } once opened
    [game, setGame] = useState(null),
    [result, setResult] = useState(null),
    [loadingSong, setLoadingSong] = useState(null),
    [error, setError] = useState(''),
    [refreshKey, retry] = useState(0),
    [loading, setLoading] = useState(true);
  const ctx = useRef(null),
    ticket = useRef(0),
    // Decoded audio + charts of the last songs played: a replay starts at once.
    loaded = useRef(new Map()),
    // Win/lose effect for the result about to show (fired once it is on screen).
    outcome = useRef(null);
  const LOADED_MAX = 2;

  useEffect(() => {
    // Whole-song records are not comparable with the verse challenges.
    localStorage.removeItem(OLD_HISTORY_KEY);
  }, []);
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
  useEffect(() => {
    if (!result || !outcome.current) return;
    const type = outcome.current;
    outcome.current = null;
    gameEffect(type === 'win' ? { type: 'win' } : { type: 'lose', selector: '.piano-result' });
    // A new record sparkles after the stars have landed.
    if (result.newBest && !result.failed && result.tier > 0) {
      const t = setTimeout(() => playSound?.('record'), 600 + result.tier * 280);
      return () => clearTimeout(t);
    }
  }, [result]);
  useEffect(
    () => () => {
      ticket.current++;
      ctx.current?.close();
      ctx.current = null;
    },
    [],
  );

  // Best of a verse: for the served chart once known, else across its versions.
  const bestFor = (id, verse) => bestRecord(history, id, verse, revs[id]?.[verse] ?? null);

  const rows = useMemo(() => {
    const q = fold(query).trim();
    return songs.filter((s) => !q || fold(s.title + ' ' + s.artist).includes(q));
  }, [songs, query]);

  function stageFor(song, pack, buffer, verse, extra = {}) {
    const spec = VERSES[verse - 1],
      chart = verse === 1 ? pack.star : pack.crown;
    return {
      map: verseStage(chart, Math.round(buffer.duration * 1000)),
      buffer,
      pack,
      song: { ...song, title: song.title + ' · ' + spec.name },
      base: song,
      verse,
      level: spec.level,
      rev: chart.revision,
      songRevision: pack.revision,
      key: Date.now(),
      ...extra,
    };
  }

  async function start(song, verse) {
    const seq = ++ticket.current,
      spec = VERSES[verse - 1];
    setError('');
    setResult(null);
    if (verse === 2 && !verse2Unlocked(history, song.id)) {
      setError('Đạt 3★ ở Star để mở Crown nha!');
      return;
    }
    const context = (ctx.current ||= new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }));
    context.resume().catch(() => {});
    const kept = loaded.current.get(song.id);
    if (kept && kept.revision === song.revision) {
      setRevs((r) => ({ ...r, [song.id]: { 1: kept.pack.star.revision, 2: kept.pack.crown.revision } }));
      setGame(stageFor(song, kept.pack, kept.buffer, verse));
      return;
    }
    setLoadingSong({ song, spec, progress: 0 });
    try {
      const [pack, buffer] = await Promise.all([
        getPack(song),
        audioBytes(song, (p) => seq === ticket.current && setLoadingSong((l) => (l ? { ...l, progress: p } : l))).then((bytes) =>
          context.decodeAudioData(bytes),
        ),
      ]);
      if (seq !== ticket.current) return;
      if ([pack.star, pack.crown].some((c) => Math.abs(buffer.duration * 1000 - c.durationMs) > 300))
        throw Error('Phím của bài này chưa khớp với nhạc. Chim cá chọn bài khác giúp chú, và báo Admin tạo lại nha!');
      loaded.current.delete(song.id);
      loaded.current.set(song.id, { revision: song.revision, pack, buffer });
      while (loaded.current.size > LOADED_MAX) loaded.current.delete(loaded.current.keys().next().value);
      setRevs((r) => ({ ...r, [song.id]: { 1: pack.star.revision, 2: pack.crown.revision } }));
      setGame(stageFor(song, pack, buffer, verse));
    } catch (e) {
      if (seq === ticket.current) setError(e.message);
    } finally {
      if (seq === ticket.current) setLoadingSong(null);
    }
  }

  function finish(r) {
    const common = { id: game.base.id, verse: game.verse, level: game.level, rev: game.rev, song: game.base, display: game.song.title };
    if (r.failed) {
      // Out of hearts: no record, no leaderboard entry; show how far the player got.
      outcome.current = 'lose';
      setResult({ ...r, ...common, tier: 0, totalMs: game.map.durationMs });
      setGame(null);
      return;
    }
    const prev = bestRecord(history, game.base.id, game.verse, game.rev),
      wasOpen = verse2Unlocked(history, game.base.id);
    const entry = {
        rules: RULES,
        ...r,
        tier: earnedTier(game.level, r),
        id: game.base.id,
        title: game.base.title,
        verse: game.verse,
        level: game.level,
        rev: game.rev,
        songRevision: game.songRevision,
        date: Date.now(),
      },
      next = [entry, ...history].slice(0, 2000);
    setHistory(next);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    saveRecord?.('piano-verse-' + entry.id + '-' + entry.verse + '-' + entry.rev, {
      kind: 'score',
      value: r.score,
      label: r.score + ' ' + dep,
    });
    onEvent?.({
      type: 'piano_finish',
      songId: entry.id,
      libraryIds: songs.map((s) => s.id),
      difficulty: entry.level,
      verse: entry.verse,
      stars: entry.verse === 1 ? entry.tier : 0,
      crowns: entry.verse === 2 ? entry.tier : 0,
      ...r,
      // r.completed = the verse was played to its end; the hub's "completed" is the game id.
      segmentCompleted: r.completed,
      completed: 'piano',
      result: {
        gameName: 'Phím Đàn Nhà Thơm',
        summary: game.song.title + ' · ' + entry.tier + ' ' + tierName(game.level) + ' · ' + r.accuracy.toFixed(1) + '%',
        gameId: 'piano',
        variant: ['verse', entry.id, entry.verse, entry.rev].join('/'),
        metricKind: 'score',
        metricValue: r.score,
        variantLabel: game.song.title,
        metricLabel: r.score + ' ' + dep,
        eligible: r.score > 0 && (!game.base.bundled || (!import.meta.env.VITE_SUPABASE_URL && import.meta.env.DEV)),
        details: entry,
      },
    });
    if (game.verse === 1 && entry.tier >= 3) {
      // 3★: straight on to Crown. Celebrated once here; the Crown run has its own result.
      gameEffect({ type: 'win' });
      setResult(null);
      setGame(
        stageFor(game.base, game.pack, game.buffer, 2, {
          intro: (wasOpen ? '' : 'Mở khóa! ') + '★★★ · Vào Crown',
          before: { score: entry.score, tier: entry.tier, newBest: !prev || r.score > prev.score },
        }),
      );
      return;
    }
    outcome.current = entry.tier >= 1 ? 'win' : 'lose';
    setResult({
      ...entry,
      ...common,
      before: game.before || null,
      newBest: !prev || r.score > prev.score,
    });
    setGame(null);
  }

  if (game)
    return (
      <Stage
        key={game.key}
        song={game.song}
        map={game.map}
        level={game.level}
        buffer={game.buffer}
        ctx={ctx.current}
        onFinish={finish}
        onBack={() => setGame(null)}
        onHome={onHome}
        onReplay={() => setGame({ ...game, intro: '', key: Date.now() })}
        intro={game.intro}
      />
    );

  const best = result && !result.failed ? bestFor(result.id, result.verse) : null;
  return (
    <main className="piano-library">
      <header className="piano-library-head">
        <button className="back-link" onClick={onHome}>
          Trang chủ
        </button>
        <span className="eyebrow">PIANO TILES · THƠM PLAYGROUND</span>
        <h1>Phím Đàn Nhà Thơm</h1>
        {songs.length > 0 && <p>{songs.length} bài</p>}
      </header>
      {result ? (
        <section className={'piano-result' + (result.failed ? ' failed' : '') + (result.level === 'crown' ? ' crown' : '')} aria-label="Kết quả">
          {result.failed && (
            <p className="piano-result-failed">
              <span aria-hidden="true">💔</span> Hết tim rồi, thử lại nha! · {clock(result.reachedMs)} / {clock(result.totalMs)}
            </p>
          )}
          {!result.failed && (
            <p className="piano-result-won">
              <Icon name="music" size={18} /> Xong {VERSES[result.verse - 1].name}!
            </p>
          )}
          <h2>{result.display}</h2>
          <div className="piano-result-stars">
            <ResultStars
              count={result.tier}
              symbol={result.level === 'crown' ? '♛' : '★'}
              playSound={playSound}
              label={result.tier + ' trên 3 ' + tierName(result.level)}
            />
          </div>
          <p className="piano-badges">
            {result.newBest && !result.failed && <span className="piano-badge">Kỷ lục mới!</span>}
            {result.allPerfect && <span className="piano-badge ap">Toàn phím Tuyệt</span>}
            {result.fullCombo && !result.allPerfect && <span className="piano-badge fc">Trọn combo</span>}
          </p>
          <dl className="piano-result-grid">
            <div>
              <dt>{dep[0].toLocaleUpperCase('vi-VN') + dep.slice(1)}</dt>
              <dd>
                <CountUp value={result.score} playSound={playSound} />
              </dd>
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
              <dt>Combo</dt>
              <dd>{result.maxCombo}</dd>
            </div>
          </dl>
          <p className="piano-judgements">
            {GRADE_KEYS.map((k) => (
              <span key={k} className={'grade-' + k}>
                {GRADE_LABEL[k].replace('!', '')} <b>{result[k]}</b>
              </span>
            ))}
          </p>
          {result.before && <p className="piano-muted">Star: {result.before.score} {dep} · ★★★</p>}
          {(result.failed || best) && (
            <p className="piano-muted">
              {result.failed
                ? 'Không tính kỷ lục'
                : label('personalRecord', terminology) + ': ' + best.score + ' ' + dep + ' · ' + tierText(result.level, best.tier)}
            </p>
          )}
          <div className="piano-actions">
            <button className="piano-primary" onClick={() => start(result.song, result.verse)}>
              Chơi lại
            </button>
            {result.verse === 1 && verse2Unlocked(history, result.id) && (
              <button onClick={() => start(result.song, 2)}>Chơi Crown</button>
            )}
            <button onClick={() => setResult(null)}>Chọn bài khác</button>
            {result.score > 0 && !result.failed && (
              <button onClick={() => onResultReady?.()}>
                <Icon name="trophy" size={16} /> {label('ranking', terminology)}
              </button>
            )}
          </div>
          {!result.song.bundled && <SongRanking song={result.song} verse={result.verse} rev={result.rev} />}
        </section>
      ) : (
        <>
          <label className="piano-search">
            <span className="sr-only">Tìm bài hát</span>
            <input
              type="search"
              placeholder="Tìm bài hát"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <ul className="piano-rows">
            {rows.map((s) => {
              const open = verse2Unlocked(history, s.id),
                v1 = bestFor(s.id, 1),
                v2 = bestFor(s.id, 2);
              return (
                <li className="piano-track" key={s.id}>
                  <button className="piano-song" disabled={Boolean(loadingSong)} onClick={() => start(s, 1)}>
                    <Cover song={s} />
                    <span className="piano-song-text">
                      <strong>{s.title}</strong>
                      <small>{s.artist}</small>
                      <small>{clock(s.durationMs)}</small>
                    </span>
                  </button>
                  <div className="piano-verses">
                    <button className="piano-verse star" disabled={Boolean(loadingSong)} onClick={() => start(s, 1)}>
                      <span>Star{v1 ? ' · ' + v1.score + ' ' + dep : ''}</span>
                      <b aria-label={(v1?.tier || 0) + ' trên 3 sao'}>{tierText('star', v1?.tier || 0)}</b>
                    </button>
                    <button
                      className={'piano-verse crown' + (open ? '' : ' locked')}
                      disabled={Boolean(loadingSong)}
                      aria-disabled={!open}
                      title={open ? undefined : 'Cần 3★ ở Star'}
                      onClick={() => start(s, 2)}
                    >
                      <span>
                        {open ? 'Crown' : '🔒 Crown'}
                        {v2 ? ' · ' + v2.score + ' ' + dep : ''}
                      </span>
                      <b aria-label={(v2?.tier || 0) + ' trên 3 vương miện'}>{tierText('crown', v2?.tier || 0)}</b>
                    </button>
                  </div>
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
              <p>Không tìm thấy bài nào.</p>
              <button onClick={() => search('')}>Xóa tìm kiếm</button>
            </section>
          )}
        </>
      )}
      {loadingSong && (
        <div className="piano-loading" role="status" aria-live="polite">
          <span className="piano-spinner" aria-hidden="true" />
          <p>
            {loadingSong.song.title} · {loadingSong.spec.name}
          </p>
          {loadingSong.progress > 0 && loadingSong.progress < 1 && <small>{Math.round(loadingSong.progress * 100)}%</small>}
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
