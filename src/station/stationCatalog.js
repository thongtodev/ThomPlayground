// Thơm Station is a reference shelf: it only links out to official platforms, never plays audio.
import tracks from './catalog.json';

export const CATEGORIES=Object.freeze([
 {id:'dsp',name:'JGKiD',label:'#e2483d',ink:'#ffffff'},
 {id:'dalab',name:'Da LAB',label:'#2f9e4f',ink:'#ffffff'},
 {id:'underground',name:'Underground',label:'#f4c430',ink:'#1c2945'},
 {id:'soundcloud',name:'SoundCloud',label:'#4a6ea8',ink:'#ffffff'},
]);
export const CATEGORY_BY_ID=Object.freeze(Object.fromEntries(CATEGORIES.map(c=>[c.id,c])));

// Turning points of the career: a button is sewn on the timeline at each of these years.
export const MILESTONES=Object.freeze([
 {year:2011,title:'Ghé Thăm',note:'bài sớm nhất trong kho'},
 {year:2016,title:'Chạy Trốn Mặt Trời',note:'JGKiD bay solo'},
 {year:2018,title:'Rối Người',note:''},
 {year:2024,title:'M∞N',note:'album có “Con Cá Con Chim”'},
 {year:2026,title:'Anh Trai Vượt Ngàn Chông Gai',note:'lên sóng chương trình truyền hình'},
]);
export const FIRST_YEAR=2011, LAST_YEAR=2026;

const isHttps=url=>/^https:\/\//i.test(String(url||''));
export const normalize=value=>String(value??'').normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[đĐ]/g,'d').toLowerCase();

export function trackLinks(track){
 const links=(track.links||[]).filter(link=>link?.label&&isHttps(link.url));
 if(isHttps(track.primary)&&!links.some(link=>link.url===track.primary))links.unshift({label:'Liên kết chính',url:track.primary});
 return links;
}

// Where a click on the record goes: YouTube first, SoundCloud for SoundCloud uploads, else the primary link.
export function destination(track){
 const links=trackLinks(track);
 const match=pattern=>links.find(link=>pattern.test(link.label+' '+link.url));
 if(track.category==='soundcloud'){const sc=match(/soundcloud/i);if(sc)return sc;}
 return match(/youtube|youtu\.be/i)||links.find(link=>link.url===track.primary)||links[0]||null;
}

// Songs with no year go last in both orders.
const sortKey=(track,oldest)=>track.date||(track.year?String(track.year):oldest?'9999':'0');
// Title, artist and year match anywhere. The notes nobody sees on the page match only from 3 letters,
// at the start of a word, so results never look unrelated.
function matches(track,needle){
 if(normalize([track.title,track.artist,track.year].join(' ')).includes(needle))return true;
 if(needle.length<3)return false;
 return normalize([track.meta,track.detail].join(' ')).split(/[^a-z0-9]+/).some(word=>word.startsWith(needle));
}
export function filterTracks({query='',category='all',year=null,sort='newest'}={}){
 const needle=normalize(query.trim());
 const list=tracks.filter(track=>(category==='all'||track.category===category)
  &&(year==null||track.year===year)
  &&(!needle||matches(track,needle)));
 return list.sort((a,b)=>sort==='az'?a.title.localeCompare(b.title,'vi')
  :sort==='oldest'?sortKey(a,true).localeCompare(sortKey(b,true)):sortKey(b).localeCompare(sortKey(a)));
}

export const TRACKS=tracks;
export const COUNTS=Object.freeze(tracks.reduce((counts,track)=>({...counts,[track.category]:(counts[track.category]||0)+1}),{all:tracks.length}));
