// Thơm Station · "Đang cày" numbers. Read-only for visitors; counts are never invented:
// no row means "chưa có số", and a gain needs a real earlier count.
import {CLOUD,request} from '../infrastructure/supabase/client.js';
import {TRACKS} from './stationCatalog.js';

export const STATS_ONLINE=CLOUD;
const HOUR=3600e3;
const byId=new Map(TRACKS.map(track=>[track.id,track]));

// The gain since the newest count that is about `hours` old: 2 hours early for late runs, and not much
// older either (6 hours for a day, a day for a week), so a few skipped days never pass for "24 giờ".
export function gainOver(rows,hours){
 if(rows.length<2)return null;
 const last=rows[rows.length-1];
 const at=Date.parse(last.counted_at);
 const edge=at-(hours-2)*HOUR,oldest=at-(hours+(hours>24?24:6))*HOUR;
 for(let i=rows.length-2;i>=0;i--){
  const t=Date.parse(rows[i].counted_at);
  if(t<=edge)return t>=oldest?last.count-rows[i].count:null;
 }
 return null;
}

export function summarize(focus,counts){
 const series=new Map();
 for(const row of counts){const key=`${row.track_id}|${row.platform}`;if(!series.has(key))series.set(key,[]);series.get(key).push(row);}
 const songs=new Map();
 for(const pin of focus){
  const track=byId.get(pin.track_id);if(!track)continue;
  const rows=(series.get(`${pin.track_id}|${pin.platform}`)||[]).sort((a,b)=>a.counted_at.localeCompare(b.counted_at));
  const last=rows[rows.length-1];
  const entry={platform:pin.platform,target:pin.target,count:last?.count??null,countedAt:last?.counted_at??null,gain24:gainOver(rows,24),gain7:gainOver(rows,168)};
  const song=songs.get(track.id)||{track,position:pin.position,entries:[]};
  song.position=Math.min(song.position,pin.position);
  song.entries.push(entry);
  songs.set(track.id,song);
 }
 for(const song of songs.values())song.entries.sort((a,b)=>a.platform.localeCompare(b.platform)).reverse(); // YouTube first
 return [...songs.values()].sort((a,b)=>a.position-b.position);
}

export async function loadFocus(){
 if(import.meta.env?.DEV&&new URLSearchParams(location.search).has('demo'))return (await import('./stationDemo.js')).demoFocus();
 if(!CLOUD)return [];
 const focus=await request('/rest/v1/station_focus?select=track_id,platform,target,position&order=position.asc');
 if(!focus.length)return [];
 const ids=[...new Set(focus.map(pin=>pin.track_id))].map(id=>`"${id}"`).join(',');
 const since=new Date(Date.now()-8*24*HOUR).toISOString();
 const counts=await request(`/rest/v1/station_counts?select=track_id,platform,count,counted_at&track_id=in.(${encodeURIComponent(ids)})&counted_at=gte.${encodeURIComponent(since)}&order=counted_at.asc`);
 return summarize(focus,counts);
}

export async function loadLatest(){
 if(!CLOUD)return new Map();
 const rows=await request('/rest/v1/station_latest?select=track_id,platform,count,counted_at');
 const latest=new Map();
 for(const row of rows){const entry=latest.get(row.track_id)||{};entry[row.platform]={count:row.count,countedAt:row.counted_at};latest.set(row.track_id,entry);}
 return latest;
}

const full=new Intl.NumberFormat('vi-VN');
export const formatCount=value=>value==null?'–':full.format(value);
// 1.204.880 → "1,2 triệu"; 742.310 → "742 nghìn". Used where space is short.
export function formatShort(value){
 if(value==null)return '–';
 if(value>=1e9)return `${(value/1e9).toLocaleString('vi-VN',{maximumFractionDigits:1})} tỷ`;
 if(value>=1e6)return `${(value/1e6).toLocaleString('vi-VN',{maximumFractionDigits:1})} triệu`;
 if(value>=1e4)return `${Math.round(value/1e3).toLocaleString('vi-VN')} nghìn`;
 return full.format(value);
}
export const formatGain=value=>value==null?null:`${value>=0?'+':'−'}${full.format(Math.abs(value))}`;
// "17/12" in Vietnam time, written by hand: some browsers print "17-12".
export function formatDay(iso){
 if(!iso)return '';
 const parts=new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'2-digit',timeZone:'Asia/Ho_Chi_Minh'}).formatToParts(new Date(iso));
 const get=type=>parts.find(part=>part.type===type)?.value||'';
 return `${get('day')}/${get('month')}`;
}
// Counts older than this are flagged as possibly stale: YouTube runs hourly, Spotify is typed in daily.
export const STALE_AFTER={youtube:3*HOUR,spotify:2*24*HOUR};
export const isStale=(platform,iso,now=Date.now())=>Boolean(iso)&&now-Date.parse(iso)>(STALE_AFTER[platform]??Infinity);
export function formatAgo(iso,now=Date.now()){
 if(!iso)return '';
 const minutes=Math.max(0,Math.round((now-Date.parse(iso))/60000));
 if(minutes<60)return `${minutes} phút trước`;
 const hours=Math.round(minutes/60);
 if(hours<48)return `${hours} giờ trước`;
 return `ngày ${formatDay(iso)}`;
}
