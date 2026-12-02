import React, { useEffect, useState } from 'react';
import { request } from '../../infrastructure/supabase/client.js';
import { validSession } from '../../assetStore.js';
const fields = [
  ['confidence', 'Độ tin cậy tối thiểu', 0.05, 0.95, 0.01],
  ['density', 'Hệ số mật độ nốt', 0.65, 1.25, 0.05],
  ['retry_limit', 'Số lần thử tối đa', 1, 6, 1],
];
export default function PianoSettings({ jobs }) {
  const [config, setConfig] = useState(null),
    [draft, setDraft] = useState(null),
    [msg, setMsg] = useState('');
  useEffect(() => {
    let live = true;
    const poll = () =>
      request('/rest/v1/piano_config?select=*', {
        token: validSession()?.access_token,
      })
        .then(([row]) => {
          if (live && row) {
            setConfig(row);
            setDraft((d) => d || row);
          }
        })
        .catch((e) => live && setMsg(e.message));
    poll();
    const id = setInterval(poll, 20000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, []);
  async function save(e) {
    e.preventDefault();
    try {
      await request('/rest/v1/piano_config?id=eq.true', {
        method: 'PATCH',
        token: validSession()?.access_token,
        body: JSON.stringify(
          Object.fromEntries(fields.map(([k]) => [k, Number(draft[k])])),
        ),
        extraHeaders: { 'Content-Type': 'application/json' },
      });
      setMsg('Đã lưu cấu hình cho job tiếp theo');
    } catch (err) {
      setMsg(err.message);
    }
  }
  return (
    <details>
      <summary>Worker và cấu hình xử lý</summary>
      {config && (
        <>
          <p>
            Generator {config.generator_version} · Worker{' '}
            {Date.now() - Date.parse(config.last_heartbeat) < 120000
              ? 'đang hoạt động'
              : 'chưa có tín hiệu gần đây'}
          </p>
          <p>
            {jobs.reduce(
              (total, j) => total + (j.report?.statistics?.length || 0),
              0,
            )}{' '}
            beatmap đã ghi nhận
          </p>
          <form onSubmit={save}>
            {fields.map(([key, label, min, max, step]) => (
              <label key={key}>
                {label}{' '}
                <input
                  required
                  type="number"
                  {...{ min, max, step }}
                  value={draft[key]}
                  onChange={(e) =>
                    setDraft({ ...draft, [key]: e.target.value })
                  }
                />
              </label>
            ))}
            <button>Lưu cấu hình</button>
          </form>
        </>
      )}
      <p>{msg}</p>
    </details>
  );
}
