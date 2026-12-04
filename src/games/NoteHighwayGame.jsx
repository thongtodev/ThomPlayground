import React, { useEffect, useMemo, useRef, useState } from 'react';
import HighwayStage, { LABEL } from '../features/note-highway/HighwayStage.jsx';
import { thomPhotos } from '../features/note-highway/thom.js';
import { asset, audioBytes, bestRecord, checkPlayable, getChart, listSongs, readHistory, saveHistory } from '../features/note-highway/repository.js';
import { GAME_ID, RANKS, RULES, SETTINGS_KEY } from '../features/note-highway/config.js';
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
const plain = (k) => LABEL[k].replace('!', '');
// Percentages read the Vietnamese way everywhere: 97,5%.
const pct = (n) => n.toLocaleString('vi-VN', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + '%';
/** A failure the player can read: our own message when it is written for players, else a plain line. */
function trouble(e, text, retry) {
  if (!e?.forPlayers) console.error('Note Highway:', e);
  return { text: e?.forPlayers ? e.message : text, retry: e?.forPlayers ? null : retry };
}

// The result note: a short line and Thơm's reaction, both by rank.
const KICKER = { S: 'Đêm diễn bùng nổ!', A: 'Đêm diễn tuyệt vời!', B: 'Đêm diễn tròn trịa!', C: 'Qua bài rồi nè!', D: 'Chưa tới hạng C' };
const REACTION = {
  S: 'Chú Thơm phải xin chữ ký chim cá luôn á!',
  A: 'Giữ nhịp ngọt ghê, chú Thơm hát sướng cả bài!',
  B: 'Ổn áp rồi nha, thêm chút nữa là lên hạng A!',
  C: 'Lần sau mình bắt nhịp chắc hơn chút là lên B nha!',
  D: 'Chú Thơm hát xong rồi, mình thử lại nha!',
};
/** "Còn 3,2% nữa là lên hạng A": how far the next rank is, or null at S. */
function toNextRank(accuracy) {
  const next = RANKS.findLast((r) => r.min > accuracy); // RANKS run S → D: the lowest rank above
  if (!next) return null;
  return { rank: next.rank, gap: pct(next.min - accuracy) };
}

/** How scoring works: on the song sheet, closed until asked. */
function ScoringHelp() {
  return (
    <details className="nh-help">
      <summary>Cách chấm điểm</summary>
      <ul>
        <li>
          Mỗi phím: <b>{plain('Perfect')}</b> 100, <b>{plain('Good')}</b> 70, <b>{plain('Bad')}</b> 10, <b>{plain('Miss')}</b> 0. Chạm vào chỗ không có phím là <b>{plain('Wrong')}</b>, bị trừ 25.
        </li>
        <li>Phím dài: giữ tay tới hết phím, cứ khoảng nửa giây được chấm thêm một lần.</li>
        <li>
          Combo đứt khi {plain('Miss').toLowerCase()} hoặc {plain('Wrong').toLowerCase()}.
        </li>
        <li>
          Hạng theo độ chính xác cả bài: <b>S</b> từ 90%, <b>A</b> từ 85%, <b>B</b> từ 70%, <b>C</b> từ 50%, dưới 50% là <b>D</b>.
        </li>
      </ul>
    </details>
  );
}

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
    [error, setError] = useState(null), // { text, retry } shown above the page content
    [settings, setSettings] = useState(readSettings),
    [refreshKey, retry] = useState(0);
  // Leaving the game leaves fullscreen too (same as UNO).
  useEffect(() => leaveFullscreen, []);
  const sheet = useRef(null);
  const ctx = useRef(null),
    ticket = useRef(0),
    decoded = useRef(new Map()); // song id → AudioBuffer (last two songs): replay starts at once

  useEffect(() => {
    let live = true;
    setLoading(true);
    listSongs()
      .then((rows) => live && (setSongs(rows), setError(null)))
      .catch((e) => live && setError(trouble(e, 'Chưa mở được thư viện nhạc. Chim cá kiểm tra mạng rồi thử lại nha!', () => retry((v) => v + 1))))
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
  const view = game ? 'stage' : result ? 'result' : picked ? 'sheet' : 'list';
  const lastSong = useRef(null), // id of the song last opened: the list returns focus to it
    lastView = useRef(view);
  useEffect(() => {
    const from = lastView.current;
    lastView.current = view;
    if (view === 'list') {
      if (from === 'list' || !lastSong.current) return;
      const row = document.querySelector('.nh-song[data-song="' + CSS.escape(lastSong.current) + '"]');
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      return;
    }
    const el = sheet.current;
    if (!el) return;
    el.scrollIntoView({ block: 'start', behavior: 'instant' });
    el.focus({ preventScroll: true });
  }, [view, result]);
  // "Chọn bài khác" (result, pause, rotate screen) goes back to the song list.
  const toList = () => {
    setGame(null);
    setResult(null);
    setPicked(null);
  };

  const rows = useMemo(() => {
    const q = fold(query).trim();
    // A → Z by title (Vietnamese order, case and accents aside), then by artist.
    return songs
      .filter((s) => !q || fold(s.title + ' ' + s.artist).includes(q))
      .sort((x, y) => BY_TITLE.compare(x.title, y.title) || BY_TITLE.compare(x.artist || '', y.artist || ''));
  }, [songs, query]);

  async function open(song) {
    const seq = ++ticket.current;
    lastSong.current = song.id;
    setError(null);
    setResult(null);
    setPicked({ song, loading: true });
    try {
      const c = await getChart(song);
      if (seq !== ticket.current) return;
      setPicked({ song, ...c });
    } catch (e) {
      if (seq === ticket.current) {
        setPicked(null);
        setError(trouble(e, 'Chưa mở được bản đồ nốt của bài ' + song.title + '. Thử lại nha!', () => open(song)));
      }
    }
  }

  async function play(target = picked) {
    if (!target?.chart) return;
    const seq = ++ticket.current,
      { song } = target;
    setError(null);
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
      if (seq === ticket.current) setError(trouble(e, 'Chưa tải được nhạc bài ' + song.title + '. Chim cá kiểm tra mạng rồi thử lại nha!', () => play(target)));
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
        summary: song.title + ' · Hạng ' + r.rank + ' · ' + pct(r.accuracy),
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
    const newBest = r.score > 0 && (!prev || r.score > prev.score);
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
        onBack={toList}
        onHome={onHome}
        onReplay={() => setGame({ ...game, key: Date.now() })}
        landscape={landscape}
      />
    );

  const best = picked?.song ? bestRecord(history, picked.song.id, picked.chartId) : null;
  return (
    <main className={'nh-library' + (view === 'list' ? '' : ' is-open')}>
      <header className="nh-library-head">
        <button className="back-link" onClick={onHome}>
          Trang chủ
        </button>
        <h1>Đêm Diễn Của Thơm</h1>
        {view === 'list' && (
          <>
            <p>Chọn một bài, chú Thơm lên hát, còn chim cá giữ nhịp tới nốt cuối cùng nha!</p>
            <figure className="nh-head-thom" aria-hidden="true">
              <img alt="" src="/thom-kim-cuong/tiles/tkc_12.webp" />
            </figure>
          </>
        )}
      </header>
      {error && (
        <section className="nh-error" role="alert">
          <p>
            <span>{error.text}</span>
          </p>
          {error.retry && <button onClick={error.retry}>Thử lại</button>}
        </section>
      )}

      {result ? (
        <section className={'nh-result rank-' + result.rank} aria-labelledby="nh-result-title" ref={sheet} tabIndex={-1}>
          <div className="nh-result-hero">
            <figure className="nh-thom-note">
              <img alt={'Chú Thơm, ' + REACTION[result.rank]} src={thomPhotos(result.song.id).main} />
              <figcaption>{REACTION[result.rank]}</figcaption>
            </figure>
            <div className="nh-result-head">
              <p className="nh-result-kicker">{KICKER[result.rank]}</p>
              <h2 id="nh-result-title">{result.song.title}</h2>
              <p className="nh-result-rank">
                Hạng <b>{result.rank}</b>
              </p>
              {(() => {
                const next = toNextRank(result.accuracy);
                return next && <p className="nh-next">Còn {next.gap} nữa là lên hạng {next.rank}</p>;
              })()}
              <p className="nh-badges">
                {result.newBest && <span className="nh-badge">Kỷ lục mới!</span>}
                {result.allPerfect && <span className="nh-badge ap">Toàn phím {plain('Perfect')}</span>}
                {result.fullCombo && !result.allPerfect && <span className="nh-badge fc">Trọn combo</span>}
              </p>
            </div>
          </div>
          <div className="nh-result-body">
          <dl className="nh-result-grid">
            <div>
              <dt>{dep[0].toLocaleUpperCase('vi-VN') + dep.slice(1)}</dt>
              <dd>
                <CountUp value={result.score} playSound={playSound} />
              </dd>
            </div>
            <div>
              <dt>Chính xác</dt>
              <dd>{pct(result.accuracy)}</dd>
            </div>
            <div>
              <dt>Combo cao nhất</dt>
              <dd>{result.maxCombo}</dd>
            </div>
          </dl>
          <p className="nh-judgements">
            {GRADE_KEYS.map((k) => (
              <span key={k} className={'grade-' + k}>
                {plain(k)} <b>{result[k]}</b>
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
            <button onClick={toList}>Chọn bài khác</button>
            {result.score > 0 && (
              <button onClick={() => onResultReady?.()}>
                <Icon name="trophy" size={16} /> {label('ranking', terminology)}
              </button>
            )}
          </div>
          </div>
        </section>
      ) : picked ? (
        <section className="nh-detail" aria-label={'Thông tin bài ' + picked.song.title} ref={sheet} tabIndex={-1}>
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
                <div>
                  <dt>{label('personalRecord', terminology)}</dt>
                  <dd>{best ? 'Hạng ' + best.rank + ' · ' + pct(best.accuracy) : 'Chưa chơi'}</dd>
                </div>
              </dl>
              <p className="nh-hint">Phím lao tới đâu, chim cá chạm theo nhịp tới đó nha! Gặp phím dài thì giữ chặt tay tới hết phím nhé. Chơi trên máy tính thì dùng D F J K, bấm Esc để tạm dừng.</p>
              <button className="nh-primary nh-play" disabled={Boolean(busy)} onClick={() => play()}>
                <Icon name="play" size={18} /> Chơi
              </button>
              <ScoringHelp />
              <label className="nh-toggle">
                <input type="checkbox" checked={settings.low} onChange={(e) => setSettings((s) => ({ ...s, low: e.target.checked }))} /> Đồ họa nhẹ (máy yếu)
              </label>
            </>
          )}
        </section>
      ) : (
        <>
          {songs.length > 0 && (
            <label className="nh-search">
              <span className="sr-only">Tìm bài hát</span>
              <input type="search" placeholder="Tìm bài hát" value={query} onChange={(e) => search(e.target.value)} />
            </label>
          )}
          {rows.length > 0 && (
          <ul className="nh-rows">
            {rows.map((s) => {
              const b = bestRecord(history, s.id);
              return (
                <li key={s.id}>
                  <button className="nh-song" data-song={s.id} disabled={!s.nh} onClick={() => open(s)}>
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
          )}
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
          <p>Đang tải nhạc: {busy.title}</p>
          {busy.progress > 0 && busy.progress < 1 && <small>{Math.round(busy.progress * 100)}%</small>}
        </div>
      )}
    </main>
  );
}
