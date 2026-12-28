import React,{useEffect,useMemo,useState} from 'react';
import {CLOUD,request} from '../../infrastructure/supabase/client.js';
import {validSession} from '../../services/adminAuthService.js';
import {TRACKS,normalize,trackLinks} from '../../station/stationCatalog.js';
import {formatCount,formatDay} from '../../station/stationStats.js';

/** Thơm Station "Đang cày": pin songs, set targets, type the daily Spotify count (the Spotify API has none). */
const PLATFORMS={youtube:{name:'YouTube',pattern:/youtube|youtu\.be/i},spotify:{name:'Spotify',pattern:/open\.spotify\.com\/(track|album)/i}};
const byId=new Map(TRACKS.map(track=>[track.id,track]));
const hasPlatform=(track,platform)=>trackLinks(track).some(link=>PLATFORMS[platform].pattern.test(link.url));
const json={'Content-Type':'application/json'};
const call=(path,options={})=>request(path,{...options,token:validSession()?.access_token});
// One Spotify row per Vietnam calendar day: typing again the same day replaces it.
const todayNoonVN=()=>{const day=new Date(Date.now()+7*3600e3).toISOString().slice(0,10);return `${day}T05:00:00.000Z`;};

export default function StationAdmin(){
 const [pins,setPins]=useState([]);
 const [latest,setLatest]=useState({});
 const [state,setState]=useState(CLOUD?'loading':'offline');
 const [message,setMessage]=useState('');
 const [busy,setBusy]=useState(false);
 const [query,setQuery]=useState('');
 const [trackId,setTrackId]=useState('');
 const [platform,setPlatform]=useState('youtube');
 const [target,setTarget]=useState('1000000');
 const [spotify,setSpotify]=useState({});

 const reload=async()=>{
  const [focus,rows]=await Promise.all([
   call('/rest/v1/station_focus?select=track_id,platform,target,position&order=position.asc'),
   call('/rest/v1/station_latest?select=track_id,platform,count,counted_at'),
  ]);
  setPins(focus);
  setLatest(Object.fromEntries(rows.map(row=>[`${row.track_id}|${row.platform}`,row])));
  setState('ready');
 };
 useEffect(()=>{if(CLOUD)reload().catch(error=>{setState('error');setMessage(error.message);});},[]);

 const run=async(work,done)=>{
  setBusy(true);setMessage('');
  try{await work();await reload();setMessage(done);}catch(error){setMessage(`Chưa lưu được: ${error.message}`);}
  finally{setBusy(false);}
 };
 const matches=useMemo(()=>{
  const needle=normalize(query.trim());
  return TRACKS.filter(track=>!needle||normalize(`${track.title} ${track.artist} ${track.year}`).includes(needle)).slice(0,40);
 },[query]);
 const picked=byId.get(trackId);
 const addPin=event=>{
  event.preventDefault();
  const value=Number(target);
  if(!picked||!hasPlatform(picked,platform)||!(value>0))return;
  const position=pins.length?Math.max(...pins.map(pin=>pin.position))+1:0;
  run(()=>call('/rest/v1/station_focus',{method:'POST',body:JSON.stringify({track_id:picked.id,platform,target:value,position}),extraHeaders:{...json,Prefer:'resolution=merge-duplicates'}}),
   `Đã ghim ${picked.title} (${PLATFORMS[platform].name}).`);
 };
 const where=pin=>`track_id=eq.${encodeURIComponent(pin.track_id)}&platform=eq.${pin.platform}`;
 const remove=pin=>run(()=>call(`/rest/v1/station_focus?${where(pin)}`,{method:'DELETE'}),`Đã bỏ ghim ${byId.get(pin.track_id)?.title||pin.track_id}.`);
 const saveTarget=(pin,value)=>{const n=Number(value);if(n>0&&n!==pin.target)run(()=>call(`/rest/v1/station_focus?${where(pin)}`,{method:'PATCH',body:JSON.stringify({target:n,updated_at:new Date().toISOString()}),extraHeaders:json}),'Đã đổi mục tiêu.');};
 const move=(index,step)=>{
  const other=pins[index+step];if(!other)return;
  const pin=pins[index];
  run(async()=>{
   await call(`/rest/v1/station_focus?${where(pin)}`,{method:'PATCH',body:JSON.stringify({position:other.position===pin.position?pin.position+step:other.position}),extraHeaders:json});
   await call(`/rest/v1/station_focus?${where(other)}`,{method:'PATCH',body:JSON.stringify({position:pin.position}),extraHeaders:json});
  },'Đã đổi thứ tự.');
 };
 const saveSpotify=pin=>{
  const count=Number(String(spotify[pin.track_id]||'').replace(/[^\d]/g,''));
  if(!Number.isFinite(count)||count<=0)return;
  run(()=>call('/rest/v1/station_counts',{method:'POST',body:JSON.stringify({track_id:pin.track_id,platform:'spotify',counted_at:todayNoonVN(),count,source:'manual'}),extraHeaders:{...json,Prefer:'resolution=merge-duplicates'}}),
   `Đã lưu ${formatCount(count)} lượt nghe Spotify cho ${byId.get(pin.track_id)?.title}.`).then(()=>setSpotify(values=>({...values,[pin.track_id]:''})));
 };

 if(state==='offline')return <section className="admin-feature-section"><h2>Thơm Station · Đang cày</h2><p>Cần kết nối Supabase để ghim bài và nhập số liệu.</p></section>;
 return <>
  <section className="admin-feature-section">
   <h2>Bài đang cày</h2>
   <p>Thứ tự ở đây là thứ tự trên trang. Số YouTube tự cập nhật mỗi giờ. Số Spotify cần nhập tay mỗi ngày, chép từ app Spotify.</p>
   {state==='loading'&&<p role="status">Đang tải…</p>}
   {state==='ready'&&!pins.length&&<p>Chưa ghim bài nào.</p>}
   {pins.length>0&&<ol className="station-admin-list">{pins.map((pin,index)=>{
    const track=byId.get(pin.track_id);
    const last=latest[`${pin.track_id}|${pin.platform}`];
    return <li key={`${pin.track_id}|${pin.platform}`} className="station-admin-row">
     <div><b>{track?.title||pin.track_id}</b> · {PLATFORMS[pin.platform].name}
      <small>{last?`${formatCount(last.count)} · ${pin.platform==='spotify'?`nhập ngày ${formatDay(last.counted_at)}`:`lấy lúc ${new Date(last.counted_at).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}`}`:'Chưa có số'}</small></div>
     <label>Mục tiêu <input type="number" min="1" step="1" defaultValue={pin.target} disabled={busy} onBlur={event=>saveTarget(pin,event.target.value)}/></label>
     {pin.platform==='spotify'&&<label>Lượt nghe hôm nay <input inputMode="numeric" placeholder="vd 1204880" value={spotify[pin.track_id]||''} disabled={busy} onChange={event=>setSpotify(values=>({...values,[pin.track_id]:event.target.value}))}/>
      <button type="button" className="primary-button" disabled={busy||!spotify[pin.track_id]} onClick={()=>saveSpotify(pin)}>Lưu số</button></label>}
     <span className="station-admin-actions">
      <button type="button" className="secondary-button" disabled={busy||index===0} onClick={()=>move(index,-1)} aria-label={`Đưa ${track?.title} lên`}>Lên</button>
      <button type="button" className="secondary-button" disabled={busy||index===pins.length-1} onClick={()=>move(index,1)} aria-label={`Đưa ${track?.title} xuống`}>Xuống</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={()=>remove(pin)}>Bỏ ghim</button>
     </span>
    </li>;
   })}</ol>}
  </section>
  <section className="admin-feature-section">
   <h2>Ghim thêm bài</h2>
   <form className="station-admin-form" onSubmit={addPin}>
    <label>Tìm bài <input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Tên bài, nghệ sĩ, năm"/></label>
    <label>Bài <select value={trackId} onChange={event=>setTrackId(event.target.value)} required>
     <option value="">Chọn bài…</option>
     {matches.map(track=><option key={track.id} value={track.id}>{track.title} · {track.year||'?'}</option>)}
    </select></label>
    <label>Nền tảng <select value={platform} onChange={event=>setPlatform(event.target.value)}>
     {Object.entries(PLATFORMS).map(([id,p])=><option key={id} value={id} disabled={picked&&!hasPlatform(picked,id)}>{p.name}{picked&&!hasPlatform(picked,id)?' (bài này chưa có link)':''}</option>)}
    </select></label>
    <label>Mục tiêu <input type="number" min="1" step="1" value={target} onChange={event=>setTarget(event.target.value)} required/></label>
    <button type="submit" className="primary-button" disabled={busy||!picked||!hasPlatform(picked,platform)}>Ghim bài</button>
   </form>
  </section>
  {message&&<p role="status" className="station-admin-message">{message}</p>}
 </>;
}
