import React, { useEffect, useMemo, useRef, useState } from 'react';
import HighwayStage, { LABEL } from '../features/note-highway/HighwayStage.jsx';
import { thomPhotos } from '../features/note-highway/thom.js';
import { asset, audioBytes, bestRecord, bestRun, checkPlayable, getChart, listSongs, readHistory, saveHistory } from '../features/note-highway/repository.js';
import { GAME_ID, RANKS, RULES, SETTINGS_KEY, HEART_BONUS, FEVER_MS } from '../features/note-highway/config.js';
import { STAGES, stageProgress, stageFor, newlyUnlocked, stepsCloser } from '../features/note-highway/stages.js';
import { validSession, verifyAdmin } from '../services/adminAuthService.js';
import { enterFullscreen, isPhone, isTouchDevice, leaveFullscreen, PORTRAIT_TOUCH } from '../features/note-highway/fullscreen.js';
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
// No Nhầm phím in Đêm Diễn: a tap away from any key costs nothing.
const GRADE_KEYS = ['Perfect', 'Good', 'Bad', 'Miss'];
const plain = (k) => LABEL[k].replace('!', '');
// Percentages read the Vietnamese way everywhere: 97,5%. Cut, not rounded: 89,96% must not read 90,0% with rank A.
const pct = (n) => (Math.floor(n * 10 + 1e-6) / 10).toLocaleString('vi-VN', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + '%';
/** A failure the player can read: our own message when it is written for players, else a plain line. */
function trouble(e, text, retry) {
  if (!e?.forPlayers) console.error('Note Highway:', e);
  return { text: e?.forPlayers ? e.message : text, retry: e?.forPlayers ? null : retry };
}

// The result note: a short line and Thơm's reaction, both by rank.
const KICKER = { S: 'Đêm diễn bùng nổ!', A: 'Đêm diễn tuyệt vời!', B: 'Đêm diễn tròn trịa!', C: 'Qua bài rồi nè!', D: 'Hát trọn bài cùng chú Thơm!' };
const REACTION = {
  S: 'Chú Thơm phải xin chữ ký chim cá luôn á!',
  A: 'Giữ nhịp ngọt ghê, chú Thơm hát sướng cả bài!',
  B: 'Ổn áp rồi nha, giữ nhịp chắc thêm là lên hạng A!',
  C: 'Lần sau mình bắt nhịp chắc hơn chút là lên B nha!',
  D: 'Chú Thơm hát xong rồi, mình thử lại nha!',
};
/** Thơm's line for a result: "chút xíu nữa" only when the next rank really is close (3% or less). */
function reactionFor(r) {
  const next = RANKS.findLast((x) => x.min > r.accuracy);
  if (next && r.rank !== 'D' && next.min - r.accuracy <= 3) return 'Chút xíu nữa là lên hạng ' + next.rank + ' rồi, chơi lại liền nha!';
  return REACTION[r.rank];
}
/** "+700 dép" kept on one line. */
const bonus = (n, dep) => <b className="nh-nowrap">+{n.toLocaleString('vi-VN')} {dep}</b>;
/** The sheet's how-to line for this device: keys on a computer, fingers on a touch screen. */
const FINE = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;
/** "Còn 3,2% nữa là lên hạng A": how far the next rank is, or null at S. */
function toNextRank(accuracy) {
  const next = RANKS.findLast((r) => r.min > accuracy); // RANKS run S → D: the lowest rank above
  if (!next) return null;
  return { rank: next.rank, gap: pct(Math.max(0.1, Math.ceil((next.min - accuracy) * 10 - 1e-6) / 10)) };
}

/** How scoring works: on the song sheet, closed until asked. (The heart keys are not explained: a surprise in the song.) */
function ScoringHelp({ dep }) {
  return (
    <details className="nh-help">
      <summary>Cách chấm điểm</summary>
      <ul>
        <li>
          Điểm tính bằng {dep}. Mỗi phím: <b>{plain('Perfect')}</b> 100, <b>{plain('Good')}</b> 70, <b>{plain('Bad')}</b> 10, <b>{plain('Miss')}</b> 0. Chạm vào chỗ không có phím thì không sao, nhưng chạm sớm ngay trước một phím là mất phím đó, nên đừng bấm đoán nha.
        </li>
        <li>Phím dài: giữ tay tới hết phím, cứ khoảng nửa giây được chấm thêm một lần. Giữ càng lâu, combo càng tăng.</li>
        <li>
          Combo đứt khi {plain('Miss').toLowerCase()}.
        </li>
        <li>
          <b>Fever</b>: bấm trúng là thanh bên phải đầy dần, {plain('Miss').toLowerCase()} thì bị trừ. Đầy thanh là vào Fever {FEVER_MS / 1000} giây (chọn "Tự bấm vào Fever" thì vào lúc bạn muốn), điểm mỗi phím <b>×2</b>. Phần nhân đôi là điểm thưởng, không tính vào độ chính xác.
        </li>
        <li>
          Hạng theo độ chính xác cả bài: <b>S</b> từ 90%, <b>A</b> từ 85%, <b>B</b> từ 70%, <b>C</b> từ 50%, dưới 50% là <b>D</b>. Hạng trong lúc chơi hiện sau 10 phím đầu.
        </li>
      </ul>
    </details>
  );
}

/** The seasonal stages: the unlocked ones can be picked, the locked ones say what opens them. */
function StagePicker({ history, chosen, onPick, all, songs }) {
  const stages = stageProgress(history, all, songs);
  return (
    <fieldset className="nh-stages">
      <legend>Sân khấu</legend>
      {all && <p className="nh-stages-note">Admin: mọi sân khấu mở sẵn để thử.</p>}
      <div className="nh-stage-list">
        {stages.map((s) => (
          <label key={s.id} className={'nh-stage-chip theme-' + s.id + (s.unlocked ? '' : ' is-locked')}>
            {/* A locked stage stays reachable (Tab, screen readers) so its goal can be read; it just cannot be picked. */}
            <input
              type="radio"
              name="nh-stage"
              value={s.id}
              checked={chosen === s.id}
              aria-disabled={!s.unlocked || undefined}
              aria-describedby={s.unlocked ? undefined : 'nh-goal-' + s.id}
              onChange={() => s.unlocked && onPick(s.id)}
            />
            <span className="nh-stage-swatch" aria-hidden="true" />
            <span className="nh-stage-text">
              <b>
                <span>{s.name}</span>
              </b>
              {!s.unlocked && (
                <small id={'nh-goal-' + s.id}>
                  <Icon name="lock" size={12} /> {s.goal} ({s.have}/{s.count})
                </small>
              )}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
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
      <img alt="" loading="lazy" className={url ? '' : 'is-thom'} src={url || thomPhotos(song.id).main} />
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
    // Admin (signed in on this tab) and the dev build can try every stage without unlocking it.
    [allStages, setAllStages] = useState(import.meta.env.DEV),
    [refreshKey, retry] = useState(0);
  useEffect(() => {
    let live = true;
    if (!import.meta.env.DEV && validSession()) verifyAdmin().then((ok) => live && setAllStages(ok));
    return () => {
      live = false;
    };
  }, []);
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
  // R on the result plays the song again (the "Chơi lại" button says so).
  useEffect(() => {
    if (view !== 'result') return;
    const onKey = (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 'r') return;
      if (e.target.closest?.('input, textarea')) return;
      e.preventDefault();
      document.querySelector('.nh-result .nh-replay')?.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view]);
  // "Chọn bài khác" (result, pause, rotate screen) goes back to the song list.
  const toList = () => {
    setGame(null);
    setResult(null);
    setPicked(null);
  };

  const playable = songs.filter((s) => s.nh).length || Infinity; // caps the stage goals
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
        setError(trouble(e, 'Chưa mở được bài ' + song.title + '. Thử lại nha!', () => open(song)));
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
    // Touch screens play full screen; only phones are also turned sideways.
    if (landscape && isTouchDevice()) enterFullscreen(isPhone());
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

  /** Stop waiting for a song's music: the sheet comes back as it was. */
  function cancelLoad() {
    ticket.current++;
    setBusy(null);
    leaveFullscreen();
  }

  function finish(r) {
    const { song, chartId, version } = game,
      prev = bestRecord(history, song.id, chartId);
    const entry = { ...r, rules: RULES, id: song.id, title: song.title, chartId, version, chartRevision: game.chart.revision, date: Date.now() };
    const after = saveHistory(entry);
    setHistory(after);
    saveRecord?.('note-highway-' + song.id + '-' + chartId, { kind: 'score', value: r.score, label: r.score.toLocaleString('vi-VN') + ' ' + dep });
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
        metricLabel: r.score.toLocaleString('vi-VN') + ' ' + dep,
        // Online records only on a chart Admin published.
        eligible: r.score > 0 && (!song.bundled || (!import.meta.env.VITE_SUPABASE_URL && import.meta.env.DEV)),
        details: entry,
      },
    });
    // A D is still a whole song sung with Thơm: no lose effect, and a record only counts from C up.
    const newBest = r.score > 0 && r.rank !== 'D' && (!prev || r.score > prev.score);
    if (r.rank !== 'D') gameEffect({ type: 'win' });
    if (newBest) setTimeout(() => playSound?.('record'), 700);
    setResult({ ...entry, song, newBest, prevBest: prev, unlocked: newlyUnlocked(history, after, playable), closer: allStages ? [] : stepsCloser(history, after, playable) });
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
        theme={stageFor(history, settings.stage, allStages, playable)}
        manualFever={Boolean(settings.feverManual)}
      />
    );

  // A failure is shown where the player acted: the top of the list, under Play, or above the result's buttons.
  const errorBox = error && (
    <section className="nh-error" role="alert">
      <p>
        <span>{error.text}</span>
      </p>
      {error.retry && <button onClick={error.retry}>Thử lại</button>}
    </section>
  );
  const stageName = (id) => STAGES.find((x) => x.id === id).name;
  const best = picked?.song ? bestRun(history, picked.song.id, picked.chartId) : null,
    stage = stageFor(history, settings.stage, allStages, playable),
    upright = typeof matchMedia === 'function' && matchMedia(PORTRAIT_TOUCH).matches;
  return (
    <main className={'nh-library' + (view === 'list' ? '' : ' is-open')}>
      <header className="nh-library-head">
        {/* Inside a song the frame's own back link leads to the list; the app bar still has Trang chủ. */}
        {view === 'list' && (
          <button className="back-link" onClick={onHome}>
            Trang chủ
          </button>
        )}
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
      {view === 'list' && errorBox}

      {result ? (
        <section className={'nh-result rank-' + result.rank} aria-labelledby="nh-result-title nh-result-song" aria-describedby="nh-result-rank nh-result-acc" ref={sheet} tabIndex={-1}>
          <div className="nh-result-hero">
            <figure className="nh-thom-note">
              <img alt={'Chú Thơm, ' + reactionFor(result)} src={thomPhotos(result.song.id).main} />
              <figcaption>{reactionFor(result)}</figcaption>
            </figure>
            <div className="nh-result-head">
              <h2 id="nh-result-title" className="nh-result-kicker">
                {KICKER[result.rank]}
              </h2>
              <p id="nh-result-song" className="nh-result-song" title={result.song.title}>
                {result.song.title}
              </p>
              <p id="nh-result-rank" className="nh-result-rank">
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
              <dd id="nh-result-acc">{pct(result.accuracy)}</dd>
            </div>
            <div>
              <dt>Combo cao nhất</dt>
              <dd>{result.maxCombo}</dd>
            </div>
          </dl>
          {result.heartsMax > 0 && (
            <p className="nh-fanchant">
              <span aria-hidden="true">♥</span> Hô tên chú Thơm: trúng <b>{result.hearts}</b>/{result.heartsMax} tim
              {result.hearts > 0 && <> · thưởng {bonus(result.hearts * HEART_BONUS, dep)}</>}
            </p>
          )}
          {result.fevers > 0 && (
            <p className="nh-fever-note">
              <b>Fever ×2</b>: {result.fevers} lần · thưởng {bonus(result.fever, dep)}
            </p>
          )}
          {result.saves > 0 && (
            <p className="nh-fever-note">
              <b>Fan cứu combo</b>: {result.saves} lần
            </p>
          )}
          {result.unlocked?.length > 0 && (
            <p className="nh-unlocked" role="status">
              Mở khóa sân khấu mới: <mark>{result.unlocked.map((s) => s.name).join(', ')}</mark>. Chọn ở trang bài hát nha!
            </p>
          )}
          {result.closer?.map((s) => (
            <p key={s.id} className="nh-closer">
              Sắp mở <b>{s.name}</b>: {s.goal.charAt(0).toLowerCase() + s.goal.slice(1)} · đã có <b>{s.have}/{s.count}</b>
            </p>
          ))}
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
          {errorBox}
          <div className="nh-actions">
            <button className="nh-primary nh-replay" aria-keyshortcuts="R" onClick={() => play({ ...picked, song: result.song })}>
              Chơi lại{stage !== 'concert' && <span className="nh-play-stage"> · {stageName(stage)}</span>}
            </button>
            <button onClick={() => setResult(null)}>Đổi sân khấu</button>
            <button onClick={toList}>Chọn bài khác</button>
            {result.score > 0 && (
              <button className="nh-ranking" onClick={() => onResultReady?.()}>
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
              <h2 title={picked.song.title}>{picked.song.title}</h2>
              <p>{picked.song.artist}</p>
            </div>
          </div>
          {picked.loading ? (
            <p className="nh-muted">Đang chuẩn bị bài…</p>
          ) : (
            <div className="nh-detail-cols">
              {/* Read top to bottom: facts, stage, Play. On a phone held sideways a grid puts Play on the left, the stages on the right. */}
              <dl className="nh-facts">
                <div>
                  <dt>Thời lượng</dt>
                  <dd>{clock(picked.chart.durationMs)}</dd>
                </div>
                <div>
                  <dt>{label('personalRecord', terminology)}</dt>
                  <dd>{best ? <><span className="nh-nowrap">Hạng {best.rank}</span> <small>{pct(best.accuracy)}</small></> : <span className="nh-nowrap">Chưa chơi</span>}</dd>
                </div>
              </dl>
              <StagePicker history={history} all={allStages} songs={playable} chosen={stage} onPick={(id) => setSettings((s) => ({ ...s, stage: id }))} />
              <button className="nh-primary nh-play" disabled={Boolean(busy)} onClick={() => play()}>
                <Icon name="play" size={18} />
                <span>
                  Chơi{stage !== 'concert' && <span className="nh-play-stage"> · {stageName(stage)}</span>}
                </span>
              </button>
              {errorBox}
              <p className="nh-hint">
                {FINE
                  ? 'Phím lao tới đâu, chim cá bấm D F J K theo nhịp tới đó nha! Gặp phím dài thì giữ phím tới hết. Bấm Esc để tạm dừng.'
                  : 'Phím lao tới đâu, chim cá chạm theo nhịp tới đó nha! Gặp phím dài thì giữ chặt tay tới hết phím nhé.'}
              </p>
              {landscape && upright && (
                <p className="nh-hint nh-rotate-tip">Đêm Diễn chơi màn hình ngang. Nếu máy đang khóa xoay, chim cá mở bảng cài đặt nhanh tắt khóa xoay trước nha!</p>
              )}
              <ScoringHelp dep={dep} />
              <label className="nh-toggle nh-toggle-fever">
                <input type="checkbox" checked={Boolean(settings.feverManual)} onChange={(e) => setSettings((s) => ({ ...s, feverManual: e.target.checked }))} />
                <span>
                  Tự bấm vào Fever
                  <small>{FINE ? 'Đầy thanh thì bấm Space lúc bạn muốn' : 'Đầy thanh thì chạm vào thanh Fever lúc bạn muốn'}</small>
                </span>
              </label>
              <label className="nh-toggle">
                <input type="checkbox" checked={settings.low} onChange={(e) => setSettings((s) => ({ ...s, low: e.target.checked }))} /> Đồ họa nhẹ (máy yếu)
              </label>
            </div>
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
              const b = bestRun(history, s.id);
              return (
                <li key={s.id}>
                  <button className="nh-song" data-song={s.id} disabled={!s.nh} onClick={() => open(s)}>
                    <Cover song={s} />
                    <span className="nh-song-text">
                      <strong title={s.title}>{s.title}</strong>
                      <small>{s.artist}</small>
                    </span>
                    <span className="nh-song-meta">
                      {s.nh ? (b ? <b className={'rank-' + b.rank}>{b.rank}</b> : <small>{clock(s.durationMs)}</small>) : <small>Sắp lên sân khấu</small>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          )}
          {loading && <p className="nh-muted">Đang mở thư viện nhạc…</p>}
          {!loading && songs.length > 0 && !songs.some((s) => s.nh) && (
            <p className="nh-muted">Chưa có bài nào lên sân khấu. Chim cá chờ chút nha!</p>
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
          <button className="nh-loading-cancel" onClick={cancelLoad}>
            Hủy
          </button>
        </div>
      )}
    </main>
  );
}
