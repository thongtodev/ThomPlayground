import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from '../../Icon.jsx';
import PianoSettings from './PianoSettings.jsx';
import PianoWorkbench from './piano/PianoWorkbench.jsx';
import { servingAdmin } from '../../features/piano/adminRepository.js';
import { request, SUPABASE_URL } from '../../infrastructure/supabase/client.js';
import { validSession } from '../../services/adminAuthService.js';
import '../../styles/piano.css';
import '../../styles/piano-admin.css';

const fold = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();
const FILTERS = {
  all: ['Tất cả', () => true],
  visible: ['Đang hiện', (s) => s.visible !== false && s.revision],
  hidden: ['Đang ẩn', (s) => s.visible === false || !s.revision],
  review: ['Cần rà soát', (s) => s.review?.length > 0 || !s.revision],
  draft: ['Có bản nháp', (s) => Boolean(s.draft)],
};

function adminToken() {
  const token = validSession()?.access_token;
  if (!token) throw Error('Vui lòng đăng nhập Admin');
  return token;
}
function cloudUpload(file, id, onProgress) {
  const token = adminToken();
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', SUPABASE_URL + '/storage/v1/object/piano-audio/' + id + '.mp3');
    xhr.setRequestHeader('Authorization', 'Bearer ' + token);
    xhr.setRequestHeader('apikey', import.meta.env.VITE_SUPABASE_ANON_KEY);
    xhr.setRequestHeader('Content-Type', 'audio/mpeg');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded * 100) / e.total));
    xhr.onerror = () => reject(Error('Mất kết nối khi tải MP3'));
    xhr.onload = () =>
      xhr.status < 300 || (/duplicate|already exists/i.test(xhr.responseText) && [400, 409].includes(xhr.status))
        ? resolve()
        : reject(Error('Upload HTTP ' + xhr.status));
    xhr.send(file);
  });
}
async function sha256(file) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('');
}

export default function PianoAdmin() {
  const [admin, setAdmin] = useState(null),
    [songs, setSongs] = useState([]),
    [selected, setSelected] = useState(''),
    [query, setQuery] = useState(''),
    [filter, setFilter] = useState('all'),
    [msg, setMsg] = useState(''),
    [uploading, setUploading] = useState(false);
  useEffect(() => {
    servingAdmin()
      .then(setAdmin)
      .catch((e) => setMsg(e.message));
  }, []);
  const load = useCallback(async () => {
    if (!admin) return;
    setSongs(await admin.list());
  }, [admin]);
  useEffect(() => {
    if (!admin) return;
    const poll = () => load().catch((e) => setMsg(e.message));
    poll();
    const timer = setInterval(poll, admin.kind === 'cloud' ? 10000 : 30000);
    return () => clearInterval(timer);
  }, [admin, load]);
  const rows = useMemo(() => {
    const q = fold(query).trim(),
      test = FILTERS[filter][1];
    return songs
      .filter((s) => test(s) && (!q || fold(s.title + ' ' + s.artist + ' ' + s.id).includes(q)))
      .sort((a, b) => String(a.title).localeCompare(String(b.title), 'vi'));
  }, [songs, query, filter]);
  const song = songs.find((s) => s.id === selected);

  async function upload(list) {
    setUploading(true);
    const errors = [];
    for (const file of list) {
      try {
        if (!/\.mp3$/i.test(file.name) || file.size > 50 * 1024 * 1024) throw Error('Cần MP3 tối đa 50 MB');
        if (admin.kind === 'local') {
          setMsg(file.name + ' · đang phân tích (1–2 phút)…');
          const r = await admin.upload(file);
          setMsg(file.name + ' · ' + (r.status === 'published' ? 'đã xuất bản' : 'cần rà soát'));
        } else {
          const hash = await sha256(file);
          await cloudUpload(file, hash, (p) => setMsg(file.name + ' · ' + p + '%'));
          await request('/rest/v1/rpc/piano_manage', {
            method: 'POST',
            token: adminToken(),
            body: JSON.stringify({ action: 'queue', h: hash, filename: file.name }),
            extraHeaders: { 'Content-Type': 'application/json' },
          });
        }
      } catch (e) {
        errors.push(file.name + ' · ' + e.message);
      }
    }
    setUploading(false);
    setMsg(errors.join(' · ') || (admin.kind === 'cloud' ? 'Đã gửi vào hàng đợi worker' : 'Đã thêm bài'));
    await load().catch((e) => setMsg(e.message));
  }

  if (!admin) return <section className="admin-feature-section piano-admin">{msg || 'Đang mở thư viện nhạc…'}</section>;
  const counts = Object.fromEntries(Object.entries(FILTERS).map(([k, [, f]]) => [k, songs.filter(f).length]));
  return (
    <section className="admin-feature-section piano-admin">
      <h2>JGKiD Piano Tiles · Thư viện nhạc</h2>
      <p className="piano-hint">
        Nguồn đang phục vụ người chơi: <b>{admin.label}</b>
        {admin.note ? ' · ' + admin.note : ''}. {songs.length} bài · {counts.visible} đang hiện · {counts.review} cần rà soát ·{' '}
        {counts.draft} có bản nháp.
      </p>
      <div className="piano-admin-tools">
        <input type="search" placeholder="Tìm tên bài, nghệ sĩ (không dấu được)" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Tìm bài" />
        <div className="piano-chips" role="group" aria-label="Lọc bài">
          {Object.entries(FILTERS).map(([k, [label]]) => (
            <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {label} ({counts[k]})
            </button>
          ))}
        </div>
        <label className={'admin-upload piano-upload' + (uploading ? ' disabled' : '')}>
          <Icon name="upload" size={16} /> {uploading ? 'Đang tải lên…' : 'Thêm MP3'}
          <input
            type="file"
            accept=".mp3,audio/mpeg"
            multiple
            disabled={uploading}
            onChange={(e) => {
              upload([...e.target.files]);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {msg && <p role="status">{msg}</p>}
      <div className="piano-admin-layout">
        <ul className="piano-admin-list">
          {rows.map((s) => (
            <li key={s.id}>
              <button aria-current={s.id === selected} onClick={() => setSelected(s.id)}>
                <strong>{s.title}</strong>
                <small>
                  {s.artist} · {s.visible === false || !s.revision ? 'ẩn' : 'hiện'}
                  {s.manual ? ' · chỉnh tay' : ''}
                  {s.draft ? ' · có nháp' : ''}
                  {s.review?.length ? ' · cần rà soát' : ''}
                  {s.sections?.length ? ' · ' + s.sections.length + ' màn' : ''}
                  {s.jobState && s.jobState !== 'published' ? ' · ' + s.jobState : ''}
                </small>
              </button>
            </li>
          ))}
          {!rows.length && <li className="piano-hint">Không có bài phù hợp.</li>}
        </ul>
        <div className="piano-admin-detail">
          {song ? (
            <>
              <h3>{song.title}</h3>
              <PianoWorkbench
                key={song.id}
                admin={admin}
                song={song}
                onChanged={(entry) => setSongs((list) => list.map((s) => (s.id === entry.id ? { ...s, ...entry } : s)))}
              />
            </>
          ) : (
            <p className="piano-hint">Chọn một bài để nghe, chia màn, xem và sửa beatmap.</p>
          )}
        </div>
      </div>
      {admin.kind === 'cloud' && <PianoSettings jobs={songs} />}
    </section>
  );
}
