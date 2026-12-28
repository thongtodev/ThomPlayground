import React, { useEffect, useState } from 'react';
import { request } from '../../infrastructure/supabase/client.js';
import { useTerminology } from '../../mvc/terminology/views/TerminologyProvider.jsx';
import { unit } from '../../mvc/terminology/controller/terminologyController.js';
import { tierText } from './stars.js';

/** Ranking of one verse chart (Verse 1 stars / Verse 2 crowns). */
export default function SongRanking({ song, verse, rev }) {
  const dep = unit('dep', useTerminology());
  const [order, setOrder] = useState('score'),
    [rows, setRows] = useState([]),
    [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setError('');
    request(
      '/rest/v1/piano_verse_scores?select=player_name,score,accuracy,combo,tier,full_combo,all_perfect&song_id=eq.' +
        song.id +
        '&verse=eq.' +
        verse +
        '&chart_rev=eq.' +
        encodeURIComponent(rev) +
        '&order=' +
        order +
        '.desc,updated_at.asc&limit=20',
    )
      .then((r) => live && setRows(r))
      .catch(() => live && setError('Chú chưa tải được bảng xếp hạng, chim cá thử lại sau nha!'));
    return () => {
      live = false;
    };
  }, [song.id, verse, rev, order]);
  const level = verse === 2 ? 'crown' : 'star';
  return (
    <section className="piano-ranking">
      <h3>Xếp hạng {verse === 2 ? 'Crown' : 'Star'}</h3>
      <select value={order} onChange={(e) => setOrder(e.target.value)} aria-label="Xếp hạng theo">
        <option value="score">Tổng {dep}</option>
        <option value="accuracy">Độ chính xác</option>
        <option value="combo">Combo cao nhất</option>
      </select>
      {error ? (
        <p>{error}</p>
      ) : rows.length ? (
        <ol className="piano-ranking-list">
          {rows.map((r, i) => (
            <li key={i}>
              <span className="piano-ranking-name">{r.player_name}</span>
              <span className="piano-ranking-score">
                {Number(r.score).toLocaleString('vi-VN')} {dep} · {tierText(level, r.tier)}
              </span>
              <small>
                {Number(r.accuracy).toFixed(1)}% · Combo {r.combo}
                {r.all_perfect ? ' · Toàn phím Tuyệt' : r.full_combo ? ' · Trọn combo' : ''}
              </small>
            </li>
          ))}
        </ol>
      ) : (
        <p>Chưa có thành tích.</p>
      )}
    </section>
  );
}
