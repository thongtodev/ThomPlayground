import React, { useEffect, useState } from 'react';
import { request } from '../../infrastructure/supabase/client.js';
import { useTerminology } from '../../mvc/terminology/views/TerminologyProvider.jsx';
import { unit } from '../../mvc/terminology/controller/terminologyController.js';
export default function SongRanking({ song, level }) {
  const dep = unit('dep', useTerminology());
  const [order, setOrder] = useState('score'),
    [rows, setRows] = useState([]),
    [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setError('');
    request(
      '/rest/v1/piano_star_scores?select=player_name,score,accuracy,combo&song_id=eq.' +
        song.id +
        '&revision=eq.' +
        song.revision +
        '&stage_key=eq.' +
        level +
        '&order=' +
        order +
        '.desc,updated_at.asc&limit=20',
    )
      .then((r) => live && setRows(r))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [song.id, song.revision, level, order]);
  return (
    <section>
      <h3>Xếp hạng bài này</h3>
      <select
        value={order}
        onChange={(e) => setOrder(e.target.value)}
        aria-label="Xếp hạng theo"
      >
        <option value="score">Tổng {dep}</option>
        <option value="accuracy">Độ chính xác</option>
        <option value="combo">Combo cao nhất</option>
      </select>
      {error ? (
        <p>{error}</p>
      ) : rows.length ? (
        <ol>
          {rows.map((r, i) => (
            <li key={i}>
              {r.player_name} · {r.score} {dep} · {Number(r.accuracy).toFixed(1)}% ·
              Combo {r.combo}
            </li>
          ))}
        </ol>
      ) : (
        <p>Chưa có thành tích.</p>
      )}
    </section>
  );
}
