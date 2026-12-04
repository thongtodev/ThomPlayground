// Admin · Note Highway charts. Songs, analysis and MP3 are the Piano Tiles library;
// this panel only makes, checks, edits and publishes Note Highway's own whole-song charts.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../Icon.jsx';
import HighwayStage from '../../features/note-highway/HighwayStage.jsx';
import { noteHighwayAdmin, prepareForSave } from '../../features/note-highway/adminRepository.js';
import { generateChart } from '../../features/note-highway/generator.js';
import { finalizeChart, repairChart, shiftNotes, validateChart } from '../../features/note-highway/chart.js';
import { analyzeChart } from '../../features/note-highway/difficulty.js';
import { APPROACH_RANGE, LANES, rankFor } from '../../features/note-highway/config.js';
import '../../styles/note-highway.css';
import '../../styles/note-highway-admin.css';

const fold = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();
const clock = (ms) => {
  const s = Math.max(0, ms) / 1000;
  return Math.floor(s / 60) + ':' + (s % 60).toFixed(2).padStart(5, '0');
};
const STATUS = { draft: 'Bản nháp', published: 'Đang phát hành', archived: 'Đã lưu trữ' };
const TYPES = [
  ['tap', 'Chạm'],
  ['rapid', 'Liên hoàn'],
  ['hold', 'Giữ'],
  ['slide', 'Trượt'],
];
const PAGE = 40;
// What players see for a song: one switch, shown or hidden (the rule per back-end is charts.isShown).
const STATES = {
  all: 'Tất cả',
  live: 'Đang hiện',
  hidden: 'Đang ẩn',
};

export default function NoteHighwayAdmin() {
  const [admin, setAdmin] = useState(null),
    [songs, setSongs] = useState([]),
    [query, setQuery] = useState(''),
    [song, setSong] = useState(null),
    [analysis, setAnalysis] = useState(null),
    [versions, setVersions] = useState([]),
    [chart, setChart] = useState(null),
    [origin, setOrigin] = useState(''),
    [dirty, setDirty] = useState(false),
    [audioUrl, setAudioUrl] = useState(''),
    [page, setPage] = useState(0),
    [msg, setMsg] = useState(''),
    [busy, setBusy] = useState(''),
    [play, setPlay] = useState(null),
    [summary, setSummary] = useState({}),
    [filter, setFilter] = useState('all'),
    [opened, setOpened] = useState(null); // version number shown in the editor (null: not saved)
  const audio = useRef(null),
    ctx = useRef(null),
    buffers = useRef(new Map());

  useEffect(() => {
    noteHighwayAdmin()
      .then(async (a) => {
        setAdmin(a);
        setSongs(await a.songs.list());
        setSummary(await a.charts.summary().catch(() => ({})));
      })
      .catch((e) => setMsg(e.message));
  }, []);

  const stateOf = (s) => (admin?.charts.isShown(s) ? 'live' : 'hidden');
  const rows = useMemo(() => {
    const q = fold(query).trim();
    return songs.filter((s) => (!q || fold(s.title + ' ' + (s.artist || '')).includes(q)) && (filter === 'all' || stateOf(summary[s.id]) === filter));
  }, [songs, query, filter, summary, admin]);

  const check = useMemo(() => (chart && song ? validateChart(chart, { audioHash: song.id, durationMs: song.durationMs }) : null), [chart, song]);
  const report = useMemo(() => (chart?.notes.length ? analyzeChart(chart) : null), [chart]);
  const live = versions.find((v) => v.status === 'published');
  const lastLive = live ? null : versions.filter((v) => v.publishedAt).sort((a, b) => b.publishedAt - a.publishedAt)[0];
  const shown = song ? stateOf(summary[song.id]) === 'live' : false;
  const back = lastLive || versions[versions.length - 1]; // what "Hiện bài" publishes
  const openedVersion = versions.find((v) => v.version === opened);

  async function task(label, fn) {
    setBusy(label);
    setMsg('');
    try {
      await fn();
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy('');
    }
  }

  function edit(next, why = '') {
    setChart(finalizeChart(next));
    setDirty(true);
    if (why) setMsg(why);
  }

  function choose(s) {
    if (dirty && !confirm('Bản đồ đang sửa chưa lưu. Bỏ thay đổi và mở bài khác?')) return;
    task('Đang mở bài…', async () => {
      setSong(s);
      setChart(null);
      setDirty(false);
      setPage(0);
      setAnalysis(null);
      const [opened, list, url] = await Promise.all([admin.songs.open(s), admin.charts.versions(s), admin.songs.audioUrl(s)]);
      setAnalysis(opened.analysis);
      setVersions(list);
      setAudioUrl(url);
      const start = list.find((v) => v.status === 'published') || list[list.length - 1];
      setOpened(start?.version ?? null);
      if (start) {
        setChart(start.chart);
        setOrigin('Phiên bản ' + start.version + ' · ' + STATUS[start.status]);
      } else if (opened.analysis) {
        setChart(generateChart(opened.analysis).chart);
        setOrigin('Vừa tạo từ phân tích (chưa lưu)');
        setDirty(true);
      } else setOrigin('');
    });
  }

  function regenerate() {
    if (!analysis) return setMsg('Bài này chưa có dữ liệu phân tích âm thanh. Hãy chạy lại phân tích ở mục Phím Đàn Nhà Thơm.');
    if (dirty && !confirm('Tạo lại sẽ thay toàn bộ nốt đang sửa. Tiếp tục?')) return;
    const { chart: next, quality } = generateChart(analysis);
    setChart(next);
    setDirty(true);
    setOpened(null);
    setOrigin('Vừa tạo từ phân tích (chưa lưu)');
    setMsg(quality.passed ? 'Đã tạo bản đồ mới cho cả bài.' : 'Đã tạo, nhưng cần xem lại: ' + quality.reasons.join('; '));
  }

  async function refreshVersions() {
    // Both at once, so the song list and the status bar change together.
    const [list, next] = await Promise.all([admin.charts.versions(song), admin.charts.summary().catch(() => summary)]);
    setVersions(list);
    setSummary(next);
    return list;
  }

  function save() {
    task('Đang lưu…', async () => {
      const ready = prepareForSave(chart, song);
      const version = await admin.charts.save(song, versions, ready, report?.difficultyScore ?? 0);
      await refreshVersions();
      setChart(ready);
      setDirty(false);
      setOpened(version);
      setOrigin('Phiên bản ' + version + ' · Bản nháp');
      setMsg('Đã lưu bản nháp phiên bản ' + version + '. Người chơi chưa thấy cho tới khi phát hành.');
    });
  }

  function publish(v) {
    const roll = live && v.version < live.version;
    if (!confirm((roll ? 'Quay lại phiên bản ' : 'Phát hành phiên bản ') + v.version + ' cho người chơi?')) return;
    task('Đang phát hành…', async () => {
      await admin.charts.publish(song, versions, v);
      await refreshVersions();
      setMsg('Phiên bản ' + v.version + ' đang được phát hành.' + (roll ? ' (đã quay lại bản cũ)' : ''));
    });
  }

  /** Save the chart in the editor (when changed) and make it the live version, in one step. */
  function saveAndPublish() {
    const target = dirty || !openedVersion ? 'mới' : openedVersion.version;
    if (!confirm('Phát hành phiên bản ' + target + ' của bài này cho người chơi?')) return;
    task('Đang phát hành…', async () => {
      let version = opened;
      if (dirty || !openedVersion) {
        const ready = prepareForSave(chart, song);
        version = await admin.charts.save(song, versions, ready, report?.difficultyScore ?? 0);
        setChart(ready);
        setDirty(false);
        setOpened(version);
      }
      const list = await admin.charts.versions(song);
      await admin.charts.publish(song, list, list.find((v) => v.version === version));
      await refreshVersions();
      setOrigin('Phiên bản ' + version + ' · Đang phát hành');
      setMsg('Đã phát hành phiên bản ' + version + '. Người chơi thấy bài này ngay bây giờ.');
    });
  }

  function hide() {
    if (!confirm('Ẩn bài này khỏi Đêm Diễn Của Thơm? Bản đồ vẫn được giữ, hiện lại lúc nào cũng được.')) return;
    task('Đang ẩn…', async () => {
      await admin.charts.hide(song, versions);
      await refreshVersions();
      setMsg('Đã ẩn bài. Người chơi không thấy bài này nữa.');
    });
  }

  /**
   * Show the song: a song is shown only while a version is published, so publish the last one
   * players had, else the newest saved one, else the chart in the editor.
   */
  function show() {
    if (!back) return saveAndPublish();
    task('Đang hiện…', async () => {
      await admin.charts.publish(song, versions, back);
      await refreshVersions();
      setMsg('Đã hiện bài với phiên bản ' + back.version + '.');
    });
  }

  function open(v) {
    if (dirty && !confirm('Bỏ thay đổi đang sửa để mở phiên bản ' + v.version + '?')) return;
    setChart(v.chart);
    setDirty(false);
    setOpened(v.version);
    setOrigin('Phiên bản ' + v.version + ' · ' + STATUS[v.status]);
  }

  async function stage(autoplay) {
    task('Đang tải nhạc…', async () => {
      const context = (ctx.current ||= new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }));
      await context.resume().catch(() => {});
      let buffer = buffers.current.get(song.id);
      if (!buffer) {
        const bytes = await (await fetch(audioUrl)).arrayBuffer();
        buffer = await context.decodeAudioData(bytes);
        buffers.current.clear();
        buffers.current.set(song.id, buffer);
      }
      audio.current?.pause();
      setPlay({ autoplay, buffer, key: Date.now() });
    });
  }

  const now = () => Math.round((audio.current?.currentTime || 0) * 1000);
  const seek = (ms) => {
    if (!audio.current) return;
    audio.current.currentTime = Math.max(0, ms - 500) / 1000;
  };
  function addNote() {
    const at = now();
    edit({ ...chart, notes: [...chart.notes, { lane: 0, atMs: at, type: 'tap', durationMs: 0 }] }, 'Đã thêm nốt Chạm tại ' + clock(at) + '.');
    setPage(Math.floor(chart.notes.filter((n) => n.atMs < at).length / PAGE));
  }
  function change(id, patch) {
    edit({
      ...chart,
      notes: chart.notes.map((n) => {
        if (n.id !== id) return n;
        const next = { ...n, ...patch };
        if ((next.type === 'hold' || next.type === 'slide') && !next.durationMs) next.durationMs = 600;
        if (next.type === 'tap' || next.type === 'rapid') next.durationMs = 0;
        if (next.type === 'slide' && (next.toLane === undefined || next.toLane === next.lane)) next.toLane = next.lane < LANES - 1 ? next.lane + 1 : next.lane - 1;
        if (next.type !== 'slide') delete next.toLane;
        return next;
      }),
    });
  }
  const remove = (id) => edit({ ...chart, notes: chart.notes.filter((n) => n.id !== id) });
  const pageNotes = chart ? chart.notes.slice(page * PAGE, page * PAGE + PAGE) : [];
  const pages = chart ? Math.max(1, Math.ceil(chart.notes.length / PAGE)) : 1;

  if (play && chart)
    return (
      <HighwayStage
        key={play.key}
        song={song}
        chart={chart}
        buffer={play.buffer}
        ctx={ctx.current}
        autoplay={play.autoplay}
        title={(play.autoplay ? 'Xem trước · ' : 'Chơi thử · ') + song.title}
        onFinish={(r) => {
          setPlay(null);
          setMsg('Kết thúc ' + (play.autoplay ? 'xem trước' : 'chơi thử') + ': ' + r.score + ' / ' + (report?.maxScore ?? '?') + ' điểm · ' + r.accuracy.toFixed(1) + '% · Hạng ' + rankFor(r.accuracy) + '. Không ghi kỷ lục.');
        }}
        onBack={() => setPlay(null)}
        onHome={() => setPlay(null)}
        onReplay={() => setPlay((p) => ({ ...p, key: Date.now() }))}
      />
    );

  return (
    <section className="nha">
      <header className="nha-head">
        <h2>Đêm Diễn Của Thơm · Bản đồ nốt</h2>
        <p>
          Dùng chung thư viện bài và MP3 với Phím Đàn Nhà Thơm. Mỗi bài có một bản đồ trọn bài riêng; chỉ phiên bản đang phát hành được người chơi thấy.
          {admin && <> Nguồn: {admin.label}.</>}
          {admin?.note && <> {admin.note}</>}
        </p>
      </header>
      {msg && (
        <p className="nha-msg" role="status">
          {msg}
        </p>
      )}
      {busy && (
        <p className="nha-msg" role="status">
          {busy}
        </p>
      )}
      <div className="nha-layout">
        <aside className="nha-songs">
          <label>
            <span className="nha-sr">Tìm bài</span>
            <input type="search" placeholder="Tìm bài hát…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <label>
            <span className="nha-sr">Lọc theo trạng thái</span>
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              {Object.entries(STATES).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                  {k !== 'all' && ' (' + songs.filter((s) => stateOf(summary[s.id]) === k).length + ')'}
                </option>
              ))}
            </select>
          </label>
          <ul>
            {rows.map((s) => (
              <li key={s.id}>
                <button type="button" aria-current={song?.id === s.id ? 'true' : undefined} onClick={() => choose(s)} disabled={Boolean(busy)}>
                  <strong>{s.title}</strong>
                  <small>{s.artist || 'JGKiD'}</small>
                  <span className={'nha-chip is-' + stateOf(summary[s.id])}>{STATES[stateOf(summary[s.id])]}</span>
                </button>
              </li>
            ))}
            {!rows.length && <li className="nha-empty">{admin ? 'Không có bài phù hợp.' : 'Đang tải thư viện…'}</li>}
          </ul>
        </aside>

        <div className="nha-main">
          {!song && <p className="nha-empty">Chọn một bài ở cột trái để tạo hoặc sửa bản đồ.</p>}
          {song && (
            <>
              <div className="nha-song-head">
                <div>
                  <h3>{song.title}</h3>
                  <p>
                    {song.artist || 'JGKiD'} · {clock(song.durationMs || 0)} · {origin || 'Chưa có bản đồ'}
                    {dirty && <b className="nha-dirty"> · chưa lưu</b>}
                  </p>
                </div>
                {audioUrl && <audio ref={audio} src={audioUrl} controls preload="none" />}
              </div>

              <div className={'nha-live is-' + (shown ? 'live' : 'hidden')}>
                <span>
                  {shown
                    ? 'Đang hiện cho người chơi · phiên bản ' + live?.version
                    : 'Đang ẩn · ' + (lastLive ? 'người chơi không thấy bài này' : 'chưa phát hành, người chơi chưa thấy bài này')}
                </span>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={shown ? hide : show}
                  disabled={Boolean(busy) || (!shown && !back && !chart?.notes.length)}
                >
                  {shown ? 'Ẩn bài' : back ? 'Hiện bài (phiên bản ' + back.version + ')' : 'Phát hành'}
                </button>
              </div>

              <div className="nha-actions">
                <button type="button" className="secondary-button" onClick={regenerate} disabled={Boolean(busy)}>
                  <Icon name="reset" size={16} /> {chart ? 'Tạo lại từ phân tích' : 'Tạo bản đồ'}
                </button>
                <button type="button" className="secondary-button" onClick={() => stage(true)} disabled={!chart?.notes.length || !audioUrl || Boolean(busy)}>
                  <Icon name="play" size={16} /> Xem trước cả bài
                </button>
                <button type="button" className="secondary-button" onClick={() => stage(false)} disabled={!chart?.notes.length || !audioUrl || Boolean(busy)}>
                  <Icon name="music" size={16} /> Chơi thử
                </button>
                <button type="button" className="secondary-button" onClick={save} disabled={!chart || !check?.passed || !dirty || Boolean(busy)}>
                  Lưu bản nháp
                </button>
                <button
                  type="button"
                  className="primary-button"
                  onClick={saveAndPublish}
                  disabled={!chart || !check?.passed || Boolean(busy) || (!dirty && openedVersion?.status === 'published')}
                >
                  {!dirty && openedVersion?.status === 'published' ? 'Đang phát hành' : 'Lưu & phát hành'}
                </button>
              </div>

              {chart && check && (
                <div className={'nha-check ' + (check.passed ? 'ok' : 'bad')}>
                  <strong>{check.passed ? 'Đạt kiểm tra' : 'Chưa đạt kiểm tra'}</strong>
                  {check.errors.length > 0 && (
                    <ul>
                      {check.errors.map((e) => (
                        <li key={e}>{e}</li>
                      ))}
                    </ul>
                  )}
                  {check.warnings.length > 0 && <p>Lưu ý: {check.warnings.join('; ')}</p>}
                  {!check.passed && (
                    <button type="button" className="secondary-button" onClick={() => edit(repairChart(chart), 'Đã bỏ các nốt gây lỗi.')}>
                      Tự sửa (bỏ nốt gây lỗi)
                    </button>
                  )}
                </div>
              )}

              {chart && report && (
                <dl className="nha-stats">
                  <div>
                    <dt>Số nốt</dt>
                    <dd>{report.totalNotes}</dd>
                  </div>
                  <div>
                    <dt>Lượt tính điểm</dt>
                    <dd>{report.scoringOpportunities}</dd>
                  </div>
                  <div>
                    <dt>Điểm tối đa</dt>
                    <dd>{report.maxScore.toLocaleString('vi-VN')}</dd>
                  </div>
                  <div>
                    <dt>Độ khó</dt>
                    <dd>
                      {report.difficultyScore} · {report.label}
                    </dd>
                  </div>
                  <div>
                    <dt>Nốt / giây</dt>
                    <dd>{report.notesPerSecond}</dd>
                  </div>
                  <div>
                    <dt>Phủ bài</dt>
                    <dd>{Math.round(report.coverage * 100)}%</dd>
                  </div>
                  <div>
                    <dt>Đôi / Ba</dt>
                    <dd>
                      {report.simultaneous.doubles} / {report.simultaneous.triples}
                    </dd>
                  </div>
                  <div>
                    <dt>Giữ / Trượt / Liên hoàn</dt>
                    <dd>
                      {check.stats.holds} / {check.stats.slides} / {check.stats.rapids}
                    </dd>
                  </div>
                  <div>
                    <dt>Dày nhất (1s / 2s)</dt>
                    <dd>
                      {check.stats.maxIn1s} / {check.stats.maxIn2s}
                    </dd>
                  </div>
                </dl>
              )}

              {chart && (
                <div className="nha-tools">
                  <label>
                    Tốc độ nốt (ms bay tới vạch)
                    <input
                      type="number"
                      min={APPROACH_RANGE[0]}
                      max={APPROACH_RANGE[1]}
                      step={50}
                      value={chart.approachMs}
                      onChange={(e) => edit({ ...chart, approachMs: Math.round(Number(e.target.value)) || chart.approachMs })}
                    />
                  </label>
                  <span className="nha-shift">
                    Lệch cả bài:
                    {[-50, -10, 10, 50].map((d) => (
                      <button key={d} type="button" className="secondary-button" onClick={() => edit(shiftNotes(chart, d), 'Đã dời mọi nốt ' + d + 'ms.')}>
                        {d > 0 ? '+' : ''}
                        {d}ms
                      </button>
                    ))}
                  </span>
                  <button type="button" className="secondary-button" onClick={addNote} disabled={!audioUrl}>
                    + Thêm nốt tại vị trí nhạc
                  </button>
                </div>
              )}

              {chart && (
                <div className="nha-table-wrap">
                  <table className="nha-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Thời điểm (ms)</th>
                        <th>Làn</th>
                        <th>Loại</th>
                        <th>Dài (ms)</th>
                        <th>Tới làn</th>
                        <th aria-label="Thao tác" />
                      </tr>
                    </thead>
                    <tbody>
                      {pageNotes.map((n) => (
                        <tr key={n.id}>
                          <td>
                            <button type="button" className="nha-seek" title="Nghe đoạn này" onClick={() => seek(n.atMs)}>
                              {n.id}
                            </button>
                          </td>
                          <td>
                            <input
                              key={n.atMs}
                              type="number"
                              step={10}
                              defaultValue={n.atMs}
                              onBlur={(e) => Number(e.target.value) !== n.atMs && change(n.id, { atMs: Number(e.target.value) })}
                              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                              aria-label={'Thời điểm nốt ' + n.id}
                            />
                            <small>{clock(n.atMs)}</small>
                          </td>
                          <td>
                            <select value={n.lane} onChange={(e) => change(n.id, { lane: Number(e.target.value) })} aria-label={'Làn nốt ' + n.id}>
                              {Array.from({ length: LANES }, (_, i) => (
                                <option key={i} value={i}>
                                  {i + 1}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <select value={n.type} onChange={(e) => change(n.id, { type: e.target.value })} aria-label={'Loại nốt ' + n.id}>
                              {TYPES.map(([v, l]) => (
                                <option key={v} value={v}>
                                  {l}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <input
                              type="number"
                              step={50}
                              min={0}
                              key={n.durationMs}
                              defaultValue={n.durationMs}
                              disabled={n.type === 'tap' || n.type === 'rapid'}
                              onBlur={(e) => Number(e.target.value) !== n.durationMs && change(n.id, { durationMs: Number(e.target.value) })}
                              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                              aria-label={'Độ dài nốt ' + n.id}
                            />
                          </td>
                          <td>
                            {n.type === 'slide' ? (
                              <select value={n.toLane} onChange={(e) => change(n.id, { toLane: Number(e.target.value) })} aria-label={'Làn đích nốt ' + n.id}>
                                {Array.from({ length: LANES }, (_, i) => (
                                  <option key={i} value={i} disabled={i === n.lane}>
                                    {i + 1}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td>
                            <button type="button" className="nha-remove" onClick={() => remove(n.id)} aria-label={'Xóa nốt ' + n.id}>
                              <Icon name="close" size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="nha-pager">
                    <button type="button" className="secondary-button" disabled={page === 0} onClick={() => setPage(page - 1)}>
                      Trước
                    </button>
                    <span>
                      Trang {page + 1} / {pages}
                    </span>
                    <button type="button" className="secondary-button" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
                      Sau
                    </button>
                  </div>
                </div>
              )}

              <section className="nha-versions">
                <h3>Phiên bản</h3>
                {!versions.length && <p className="nha-empty">Chưa lưu phiên bản nào. Người chơi chưa thấy bài này trong Đêm Diễn Của Thơm.</p>}
                <ol>
                  {[...versions].reverse().map((v) => (
                    <li key={v.version} className={'is-' + v.status}>
                      <span>
                        <b>Phiên bản {v.version}</b> · {STATUS[v.status]} · {v.chart?.notes?.length ?? 0} nốt
                        <small> · lưu {new Date(v.createdAt).toLocaleString('vi-VN')}</small>
                      </span>
                      <span className="nha-version-actions">
                        <button type="button" className="secondary-button" onClick={() => open(v)}>
                          Mở để sửa
                        </button>
                        {v.status !== 'published' && (
                          <button type="button" className="secondary-button" onClick={() => publish(v)} disabled={Boolean(busy)}>
                            {live && v.version < live.version ? 'Quay lại bản này' : 'Phát hành'}
                          </button>
                        )}
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
