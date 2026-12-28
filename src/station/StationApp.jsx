import React,{useCallback,useEffect,useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {CATEGORIES,CATEGORY_BY_ID,FIRST_YEAR,LAST_YEAR,MILESTONES,TRACKS,destination,filterTracks,trackLinks} from './stationCatalog.js';
import {formatAgo,formatCount,formatDay,formatGain,formatShort,isStale,loadFocus,loadLatest} from './stationStats.js';
import {youtubeId} from './youtubeId.js';
import crownUrl from './assets/crown.webp';

// Thơm Station: a little prince in a denim crown and feather wings, with reggae red, gold and green.
const PAGE=30;
const YEAR_PREVIEW=4;
const TABS=[{id:'dang-cay',name:'Đang cày'},{id:'kho-bai',name:'Kho bài'},{id:'theo-nam',name:'Theo năm'}];
const PLATFORM={youtube:{name:'YouTube',unit:'lượt xem',listen:'Xem trên YouTube',pattern:/youtube|youtu\.be/i},spotify:{name:'Spotify',unit:'lượt nghe',listen:'Nghe trên Spotify',pattern:/spotify/i}};
const RASTA=['#e2574c','#f2c53d','#3fae5a'];
const SORTS=['newest','oldest','az'];
const Out=()=><svg className="st-out-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 16 16 8M10 8h6v6"/></svg>;
const Arrow=()=><svg className="st-out-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 7l5 5-5 5"/></svg>;
const LINK_ORDER=[/youtube|youtu\.be/i,/spotify/i,/apple/i,/soundcloud/i];
const linkRank=link=>{const i=LINK_ORDER.findIndex(pattern=>pattern.test(link.label+' '+link.url));return i<0?LINK_ORDER.length:i;};
const linkFor=(track,platform)=>trackLinks(track).find(link=>PLATFORM[platform].pattern.test(link.label+' '+link.url));
const HOSTS=[[/youtube|youtu\.be/i,'YouTube'],[/spotify/i,'Spotify'],[/apple/i,'Apple Music'],[/soundcloud/i,'SoundCloud']];
// Platform name first; links that only search the platform say so.
function linkLabel(link){
 const name=HOSTS.find(([pattern])=>pattern.test(link.url))?.[1]||link.label;
 return /^tìm/i.test(link.label)?`${name} (tìm)`:/re-up/i.test(link.label)?`${name} (re-up)`:name;
}
const videoOf=track=>{const link=linkFor(track,'youtube');return link?youtubeId(link.url):null;};
const yearX=year=>44+(year-FIRST_YEAR)*(1096/(LAST_YEAR-FIRST_YEAR));
const scrollBehavior=()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';

// The hash holds the tab, and for Kho bài also the search: #kho-bai?q=…&nhom=…&xep=…
function readHash(){
 const [id,query='']=window.location.hash.slice(1).split('?');
 const tab=TABS.some(t=>t.id===id)?id:'dang-cay';
 const params=new URLSearchParams(query);
 const nhom=params.get('nhom');
 const xep=params.get('xep');
 const nam=params.has('nam')&&Number.isFinite(Number(params.get('nam')))?Number(params.get('nam')):null;
 return {tab,year:nam,library:{query:params.get('q')||'',category:CATEGORIES.some(c=>c.id===nhom)?nhom:'all',sort:SORTS.includes(xep)?xep:'newest'}};
}
const here=()=>window.location.pathname+window.location.search;
const tabUrl=(id,library)=>id==='dang-cay'?here():id==='kho-bai'&&library?libraryUrl(library):`${here()}#${id}`;
function libraryUrl({query,category,sort}){
 const params=new URLSearchParams();
 if(query)params.set('q',query);
 if(category!=='all')params.set('nhom',category);
 if(sort!=='newest')params.set('xep',sort);
 const text=params.toString();
 return `${here()}#kho-bai${text?`?${text}`:''}`;
}

function Crown({className}){return <span className={`st-crown ${className||''}`} aria-hidden="true"><img src={crownUrl} alt="" width="480" height="329"/></span>;}

// A round four-hole sewing button: raised rim, dished centre, sometimes sewn on with two parallel stitches.
function SewButton({color,thread,empty,...place}){
 const id=useId().replace(/:/g,'');
 if(empty)return <svg className="st-sew" viewBox="0 0 40 40" aria-hidden="true" {...place}><circle cx="20" cy="20" r="16" className="st-sew-hole"/></svg>;
 return <svg className="st-sew" viewBox="0 0 40 40" aria-hidden="true" {...place}>
  <defs>
   <radialGradient id={`${id}a`} cx=".32" cy=".26" r=".9"><stop offset="0" stopColor="#fff" stopOpacity=".75"/><stop offset=".3" stopColor="#fff" stopOpacity=".12"/><stop offset="1" stopColor="#000" stopOpacity=".16"/></radialGradient>
   <radialGradient id={`${id}b`} cx=".5" cy=".35" r=".7"><stop offset="0" stopColor="#000" stopOpacity=".16"/><stop offset=".7" stopColor="#000" stopOpacity="0"/><stop offset="1" stopColor="#fff" stopOpacity=".35"/></radialGradient>
  </defs>
  <circle cx="20" cy="21" r="17" fill="#000" opacity=".12"/>
  <circle cx="20" cy="20" r="17" fill={color}/><circle cx="20" cy="20" r="17" fill={`url(#${id}a)`}/>
  <circle cx="20" cy="20" r="11" fill={color}/><circle cx="20" cy="20" r="11" fill={`url(#${id}b)`}/>
  <g fill="rgba(40,30,60,.45)"><circle cx="16.2" cy="16.2" r="1.9"/><circle cx="23.8" cy="16.2" r="1.9"/><circle cx="16.2" cy="23.8" r="1.9"/><circle cx="23.8" cy="23.8" r="1.9"/></g>
  {thread&&<path d="M16.2 16.2 23.8 16.2M16.2 23.8 23.8 23.8" stroke={thread} strokeWidth="2" strokeLinecap="round"/>}
  <ellipse cx="12.5" cy="10.5" rx="4.6" ry="2.2" fill="#fff" opacity=".7" transform="rotate(-35 12.5 10.5)"/>
 </svg>;
}

// "dưới 1%" rather than a 0% next to a sewn button.
const percent=(count,target)=>{const share=Math.min(1,count/target);return share>0&&share<.01?'dưới 1%':`${Math.round(share*100)}%`;};
// Progress toward the target, as buttons sewn on in red, gold and green; empty holes for what is left.
function Sewn({count,target,n=12}){
 const share=count==null?0:Math.min(1,count/target);
 const done=count>0?Math.max(1,Math.min(n,Math.round(share*n))):0;
 return <div className="st-sewn" style={{'--n':n}} role="img" aria-label={count==null?'Chưa có số':`Đạt ${percent(count,target)} mục tiêu`}>
  {Array.from({length:n},(_,i)=><SewButton key={i} color={RASTA[i%3]} empty={i>=done}/>)}
 </div>;
}

// Feather wings, drawn once: rows of feathers fanned along a raised arm.
const WING=(()=>{
 const q=(a,b,c,u)=>(1-u)*(1-u)*a+2*(1-u)*u*b+u*u*c;
 const arm=t=>[q(0,-170,-430,t),q(0,-200,-270,t)];
 const rows=[[18,.04,1,90,330,46,10,100,2,6],[16,0,.96,60,210,40,6,92,1,0],[13,0,.9,40,120,32,4,80,0,-6],[11,0,.82,30,62,18,2,66,0,-12]];
 const feathers=[];
 for(const [n,t0,t1,l0,l1,w,a0,a1,shade,dy] of rows)for(let i=n-1;i>=0;i--){
  const u=i/(n-1),[x,y]=arm(t0+(t1-t0)*u),l=l0+(l1-l0)*Math.pow(u,1.3);
  feathers.push({x:x.toFixed(1),y:(y+dy).toFixed(1),a:(a0+(a1-a0)*Math.pow(u,1.15)).toFixed(1),shade,
   d:`M0 0 C ${w} ${(l*.22).toFixed(1)}, ${(w*.75).toFixed(1)} ${(l*.82).toFixed(1)}, 0 ${l.toFixed(1)} C ${(-w*.55).toFixed(1)} ${(l*.85).toFixed(1)}, ${-w} ${(l*.3).toFixed(1)}, 0 0Z`,
   q:`M0 0 Q ${(w*.1).toFixed(1)} ${(l*.5).toFixed(1)} 0 ${(l*.96).toFixed(1)}`});
 }
 return feathers;
})();
function Wing(){return <>{WING.map((f,i)=><g key={i} transform={`translate(${f.x} ${f.y}) rotate(${f.a})`}><path d={f.d} fill={`url(#st-plume${f.shade})`} className="st-feather"/><path d={f.q} className="st-quill"/></g>)}<path d="M0 -6 Q -170 -206 -430 -276" className="st-wing-arm"/></>;}
function Wings(){
 return <svg className="st-wings" viewBox="-760 -330 1520 560" aria-hidden="true">
  <defs>
   <linearGradient id="st-plume0" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff"/><stop offset="1" stopColor="#eef4fc"/></linearGradient>
   <linearGradient id="st-plume1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff"/><stop offset="1" stopColor="#dfe9f7"/></linearGradient>
   <linearGradient id="st-plume2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff"/><stop offset=".75" stopColor="#d3e0f2"/><stop offset="1" stopColor="#9fb6da"/></linearGradient>
  </defs>
  <g transform="translate(-50 0)"><Wing/></g><g transform="translate(50 0) scale(-1 1)"><Wing/></g>
 </svg>;
}

// The song's YouTube picture, whole (16:9); songs without a video get a denim tile with the crown.
const SIZES={large:['maxresdefault','sddefault','hqdefault'],small:['mqdefault']};
function Cover({track,large}){
 const id=videoOf(track);
 const sizes=SIZES[large?'large':'small'];
 const [step,setStep]=useState(0);
 if(!id||step>=sizes.length)return <span className="st-cover is-empty" aria-hidden="true"><Crown/></span>;
 return <span className="st-cover"><img src={`https://i.ytimg.com/vi/${id}/${sizes[step]}.jpg`} alt="" loading={large?'eager':'lazy'} decoding="async" onError={()=>setStep(value=>value+1)}/></span>;
}

function PinEntry({entry,big}){
 const platform=PLATFORM[entry.platform];
 const left=entry.count==null?null:entry.target-entry.count;
 const stale=isStale(entry.platform,entry.countedAt);
 const gains=[[entry.gain24,'trong 24 giờ'],[entry.gain7,'trong 7 ngày']].filter(([value])=>value!=null);
 return <div className={`st-entry is-${entry.platform}${big?' is-big':''}`}>
  <p className={`st-entry-head${stale?' is-stale':''}`}><b>{platform.name}</b><span>{entry.count==null?'Chưa có số'
   :entry.platform==='spotify'?`admin nhập ngày ${formatDay(entry.countedAt)}`:`cập nhật ${formatAgo(entry.countedAt)}`}{stale&&' · số có thể đã cũ'}</span></p>
  <p className="st-big"><span className="st-num">{formatCount(entry.count)}</span><small>{platform.unit}</small></p>
  <Sewn count={entry.count} target={entry.target} n={big?12:10}/>
  <p className="st-goal">{left==null?<span>Mục tiêu {formatShort(entry.target)}</span>
   :left>0?<><span>Đạt <b className="st-num">{percent(entry.count,entry.target)}</b> · còn <b className="st-num">{formatCount(left)}</b> nữa</span><span>Mục tiêu {formatShort(entry.target)}</span></>
   :<span>Đã vượt mục tiêu {formatShort(entry.target)}</span>}</p>
  {gains.length>0&&<p className="st-gain st-num">{gains.map(([value,label])=><span key={label} className={value<0?'is-down':undefined}>{formatGain(value)} {label}</span>)}</p>}
 </div>;
}

// Listen buttons for a pinned song, in one row: YouTube first, then Spotify.
function ListenButtons({track}){
 const links=['youtube','spotify'].map(platform=>({platform,link:linkFor(track,platform)})).filter(item=>item.link);
 if(!links.length)return null;
 return <div className="st-btns">{links.map(({platform,link})=><a key={platform} className={`st-btn is-${platform}`} href={link.url} target="_blank" rel="noopener noreferrer">{/^tìm/i.test(link.label)?`Tìm trên ${PLATFORM[platform].name}`:PLATFORM[platform].listen}<span className="st-sr"> (mở tab mới)</span> <Out/></a>)}</div>;
}

function Lead({song}){
 const {track,entries}=song;
 const [first,...more]=entries;
 return <div className="st-lead-wrap">
  <Wings/>
  <article className="st-card st-lead">
   <div className="st-lead-cover"><Cover track={track} large/><span className="st-badge"><Crown/>ưu tiên cày</span></div>
   <div className="st-lead-body">
    <h2 id="st-lead-title" tabIndex={-1}>{track.title}</h2>
    <p className="st-artist">{track.artist}</p>
    <PinEntry entry={first} big/>
    <ListenButtons track={track}/>
    {more.length>0&&<div className="st-lead-more">{more.map(entry=><PinEntry key={entry.platform} entry={entry}/>)}</div>}
    <p className="st-help">Mục tiêu do admin đặt cho đợt cày. Số tăng so với lúc 24 giờ và 7 ngày trước.</p>
   </div>
  </article>
 </div>;
}

function MoreRow({song}){
 const {track,entries}=song;
 return <li className="st-more-row">
  <Cover track={track}/>
  <div className="st-more-main">
   <h3>{track.title}</h3>
   <p className="st-artist">{track.artist}</p>
   <div className="st-more-entries">{entries.map(entry=><PinEntry key={entry.platform} entry={entry}/>)}</div>
   <ListenButtons track={track}/>
  </div>
 </li>;
}

// Same shape as the lead card, so nothing jumps when the numbers arrive.
function LeadSkeleton(){
 return <div className="st-lead-wrap" role="status">
  <span className="st-sr">Đang tải số liệu…</span>
  <div className="st-card st-lead is-skeleton" aria-hidden="true">
   <div className="st-lead-cover"><span className="st-cover is-empty"><Crown/></span></div>
   <div className="st-lead-body">
    <span className="st-bone is-title"/><span className="st-bone is-line"/>
    <span className="st-bone is-number"/>
    <div className="st-sewn" style={{'--n':12}}>{Array.from({length:12},(_,i)=><SewButton key={i} empty/>)}</div>
    <span className="st-bone is-line"/><span className="st-bone is-button"/>
   </div>
  </div>
 </div>;
}

function FocusBoard({state,songs,onBrowse,onRetry}){
 if(state==='loading')return <LeadSkeleton/>;
 if(state==='error')return <div className="st-card st-note" role="alert"><p>Chưa tải được số liệu. Kiểm tra mạng rồi thử lại. Các bài vẫn mở được trong Kho bài.</p><div className="st-btns"><button type="button" className="st-btn" onClick={onRetry}>Thử lại</button><button type="button" className="st-btn is-line" onClick={onBrowse}>Mở Kho bài</button></div></div>;
 if(!songs.length)return <div className="st-card st-note"><p>Hiện chưa có bài nào cần cày. Khi admin ghim bài, số liệu sẽ hiện ở đây.</p><button type="button" className="st-btn" onClick={onBrowse}>Tìm bài trong kho</button></div>;
 const [first,...rest]=songs;
 return <>
  <Lead song={first}/>
  {rest.length>0&&<section className="st-sec" aria-labelledby="st-more-title">
   <h2 id="st-more-title" className="st-sec-title"><SewButton color={RASTA[0]} thread="#fff"/>cũng đang cày</h2>
   <ol className="st-shirt">{rest.map(song=><MoreRow key={song.track.id} song={song}/>)}</ol>
  </section>}
 </>;
}

function NewShelf({pinned}){
 const recent=useMemo(()=>filterTracks({sort:'newest'}).filter(track=>videoOf(track)&&!pinned.has(track.id)).slice(0,6),[pinned]);
 return <section className="st-sec" aria-labelledby="st-new-title">
  <h2 id="st-new-title" className="st-sec-title"><SewButton color={RASTA[2]} thread="#fff"/>mới trong kho</h2>
  <ul className="st-shelf">{recent.map(track=>{const target=destination(track);const category=CATEGORY_BY_ID[track.category]||CATEGORIES[0];return <li key={track.id} style={{'--c':category.label}}>
   <a href={target?.url} target="_blank" rel="noopener noreferrer"><Cover track={track}/><b>{track.title}</b><small>{track.year||'Chưa rõ năm'} · {category.name}<span className="st-sr"> (mở tab mới)</span></small></a>
  </li>;})}</ul>
 </section>;
}

function SongRow({track,views,spotlight,heading:Heading='h3'}){
 const ref=useRef(null);
 // The picked song is brought into view and takes the focus, so the next Tab goes on from there.
 useEffect(()=>{if(!spotlight)return;ref.current?.scrollIntoView({behavior:scrollBehavior(),block:'center'});ref.current?.querySelector('.st-row-title')?.focus({preventScroll:true});},[spotlight]);
 const links=[...trackLinks(track)].sort((a,b)=>linkRank(a)-linkRank(b));
 const category=CATEGORY_BY_ID[track.category]||CATEGORIES[0];
 return <li ref={ref} className={`st-row${spotlight?' is-spotlight':''}`}>
  <Cover track={track}/>
  <div className="st-row-main">
   <Heading className="st-row-title" tabIndex={-1}>{track.title}</Heading>
   <p className="st-artist">{track.artist}</p>
   <p className="st-row-meta"><span className="st-dot" style={{background:category.label}} aria-hidden="true"/>{track.year||'Chưa rõ năm'} · {category.name}{views?.youtube&&<> · <span className="st-num">{formatShort(views.youtube.count)}</span> lượt xem</>}</p>
  </div>
  <ul className="st-row-links" aria-label={`Nghe ${track.title} ở`}>{links.map(link=><li key={link.url}><a href={link.url} target="_blank" rel="noopener noreferrer">{linkLabel(link)}<span className="st-sr"> (mở tab mới)</span></a></li>)}</ul>
 </li>;
}

const countBy=list=>list.reduce((all,track)=>({...all,[track.category]:(all[track.category]||0)+1}),{all:list.length});

function Library({latest,initial,onState}){
 const [query,setQuery]=useState(initial.query);
 const [category,setCategory]=useState(initial.category);
 const [sort,setSort]=useState(initial.sort);
 const [limit,setLimit]=useState(initial.limit||PAGE);
 const [spotlight,setSpotlight]=useState(null);
 const [picked,setPicked]=useState('');
 const inputRef=useRef(null),allRef=useRef(null),listRef=useRef(null),grown=useRef(null);
 const shown=useMemo(()=>filterTracks({query,category,sort}),[query,category,sort]);
 const counts=useMemo(()=>countBy(filterTracks({query})),[query]);
 // A new search, filter or sort starts from the first page (not on mount: the kept pages stay).
 const key=`${query}|${category}|${sort}`,lastKey=useRef(key);
 useEffect(()=>{if(lastKey.current===key)return;lastKey.current=key;setLimit(PAGE);setPicked('');},[key]);
 useEffect(()=>onState({query,category,sort,limit}),[query,category,sort,limit,onState]);
 // After 'Xem thêm', the first new song takes the focus (the button has moved far down).
 useEffect(()=>{if(grown.current==null)return;listRef.current?.children[grown.current]?.querySelector('.st-row-title')?.focus();grown.current=null;},[limit]);
 useEffect(()=>{if(!spotlight)return undefined;const timer=setTimeout(()=>setSpotlight(null),4000);return ()=>clearTimeout(timer);},[spotlight]);
 // Picks within what is shown now, so the search and the filter stay as they are.
 const random=()=>{
  if(!shown.length)return;
  const index=Math.floor(Math.random()*shown.length);
  const pick=shown[index];
  setLimit(value=>Math.max(value,Math.ceil((index+1)/PAGE)*PAGE));setSpotlight(pick.id);setPicked(`Đã chọn: ${pick.title}`);
 };
 const term=query.trim();
 return <>
  <div className="st-card st-tools-card">
   <div className="st-tools">
    <label className="st-search">
     <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>
     <span className="st-sr">Tìm bài</span>
     <input ref={inputRef} type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Tên bài, nghệ sĩ, năm…" autoComplete="off"/>
    </label>
    <label className="st-sort"><span className="st-sort-label">Sắp xếp</span>
     <select value={sort} onChange={event=>setSort(event.target.value)}><option value="newest">Mới nhất</option><option value="oldest">Cũ nhất</option><option value="az">Tên A–Z</option></select>
    </label>
    <button type="button" className="st-btn is-line" onClick={random} disabled={!shown.length}>Chọn ngẫu nhiên</button>
   </div>
   <div className="st-chips" role="group" aria-label="Lọc theo nhóm">
    {[{id:'all',name:'Tất cả',label:'#ffffff'},...CATEGORIES].map(c=><button key={c.id} ref={c.id==='all'?allRef:undefined} type="button" aria-pressed={category===c.id} onClick={()=>setCategory(c.id)}>
     {c.id!=='all'&&<span className="st-dot" style={{background:c.label}} aria-hidden="true"/>}{c.name}<small>{counts[c.id]||0}</small>
    </button>)}
   </div>
  </div>
  <p className="st-count" role="status">{shown.length===TRACKS.length?`${TRACKS.length} bài`:`${shown.length} / ${TRACKS.length} bài`}</p>
  <p className="st-sr" role="status">{picked}</p>
  {shown.length
   ?<ul className="st-list" ref={listRef}>{shown.slice(0,limit).map(track=><SongRow key={track.id} track={track} views={latest.get(track.id)} spotlight={spotlight===track.id} heading="h2"/>)}</ul>
   :<div className="st-card st-empty">
    <p>Không thấy bài nào khớp{term&&<> “{term}”</>}{category!=='all'&&<> trong {CATEGORY_BY_ID[category]?.name}</>}.</p>
    <div className="st-empty-actions">
     {query&&<button type="button" className="st-btn is-line" onClick={()=>{setQuery('');inputRef.current?.focus();}}>Xóa chữ tìm</button>}
     {category!=='all'&&<button type="button" className="st-btn is-line" onClick={()=>{setCategory('all');requestAnimationFrame(()=>allRef.current?.focus());}}>Bỏ lọc nhóm</button>}
    </div>
   </div>}
  {shown.length>limit&&<button type="button" className="st-btn is-line st-more" onClick={()=>{grown.current=limit;setLimit(value=>value+PAGE);}}>Xem thêm {Math.min(PAGE,shown.length-limit)} bài</button>}
 </>;
}

function YearGroup({year,tracks,latest,open,onToggle}){
 const visible=open?tracks:tracks.slice(0,YEAR_PREVIEW);
 const ref=useRef(null);
 const toggle=()=>{
  onToggle();
  // Collapsing a long year: bring its heading back so the reader keeps their place.
  if(open)requestAnimationFrame(()=>{const box=ref.current?.getBoundingClientRect();if(box&&box.top<0)ref.current.scrollIntoView({block:'start'});});
 };
 return <section ref={ref} id={`nam-${year}`} data-year={year} className="st-year" aria-labelledby={`nam-${year}-title`}>
  <h2 id={`nam-${year}-title`} tabIndex={-1}>{year||'Chưa rõ năm'} <small>{tracks.length} bài</small></h2>
  <ul className="st-list">{visible.map(track=><SongRow key={track.id} track={track} views={latest.get(track.id)}/>)}</ul>
  {tracks.length>YEAR_PREVIEW&&<button type="button" className="st-btn is-line st-year-toggle" aria-expanded={open} onClick={toggle}>{open?`Thu gọn năm ${year||'chưa rõ'}`:`Xem cả ${tracks.length} bài ${year?`năm ${year}`:'chưa rõ năm'}`}</button>}
 </section>;
}

const MILESTONE_YEARS=new Set(MILESTONES.map(m=>m.year));
const nearMilestone=year=>MILESTONE_YEARS.has(year-1)||MILESTONE_YEARS.has(year)||MILESTONE_YEARS.has(year+1);

function Years({latest,initialYear}){
 const groups=useMemo(()=>{
  const map=new Map();
  for(const track of filterTracks({sort:'newest'})){const key=track.year||0;if(!map.has(key))map.set(key,[]);map.get(key).push(track);}
  return [...map.entries()];
 },[]);
 const [open,setOpen]=useState(()=>new Set());
 const toggle=year=>setOpen(current=>{const next=new Set(current);if(next.has(year))next.delete(year);else next.add(year);return next;});
 const [current,setCurrent]=useState(null);
 const barRef=useRef(null);
 const jump=(year,smooth=true)=>{
  const target=document.getElementById(`nam-${year}`);
  if(!target)return;
  target.scrollIntoView({behavior:smooth?scrollBehavior():'auto',block:'start'});
  target.querySelector('h2')?.focus({preventScroll:true});
  history.replaceState(null,'',`${here()}#theo-nam?nam=${year}`);
 };
 useEffect(()=>{if(initialYear!=null)jump(initialYear,false);},[]);// eslint-disable-line react-hooks/exhaustive-deps
 // Marks the year being read in the year bar.
 useEffect(()=>{
  const sections=[...document.querySelectorAll('.st-year')];
  const onScroll=()=>{
   // Just under the sticky year bar: a year jumped to is the one marked, on short screens too.
   const line=(barRef.current?.getBoundingClientRect().bottom??0)+48;
   let found=null;
   for(const section of sections){if(section.getBoundingClientRect().top<=line)found=section.dataset.year;}
   setCurrent(found);
  };
  onScroll();
  window.addEventListener('scroll',onScroll,{passive:true});
  return ()=>window.removeEventListener('scroll',onScroll);
 },[groups]);
 // Which ends of the year bar have more years past them (the fade goes on that side only).
 useEffect(()=>{
  const bar=barRef.current;
  if(!bar)return undefined;
  const edges=()=>{bar.dataset.start=String(bar.scrollLeft<=1);bar.dataset.end=String(bar.scrollLeft>=bar.scrollWidth-bar.clientWidth-1);};
  edges();
  bar.addEventListener('scroll',edges,{passive:true});
  window.addEventListener('resize',edges);
  return ()=>{bar.removeEventListener('scroll',edges);window.removeEventListener('resize',edges);};
 },[]);
 useEffect(()=>{
  const chip=barRef.current?.querySelector('[aria-current="true"]');
  const bar=barRef.current;
  if(chip&&bar)bar.scrollTo({left:chip.offsetLeft-bar.clientWidth/2+chip.offsetWidth/2,behavior:'auto'});
 },[current]);
 return <>
  <div className="st-card st-timeline-card">
   <div className="st-timeline-track">
    <svg viewBox="0 0 1184 190" aria-hidden="true">
     <path d="M30 110 H 1160" className="st-seam"/>
     <path d="M30 110 H 1160" className="st-seam-stitch"/>
     {Array.from({length:LAST_YEAR-FIRST_YEAR+1},(_,i)=>FIRST_YEAR+i).map(y=><g key={y}>
      <path d={`M${yearX(y)} 100v20`} className="st-tick-line"/>
      {(y-FIRST_YEAR)%2===0&&y!==LAST_YEAR&&!nearMilestone(y)&&<text x={yearX(y)} y="146" textAnchor="middle" className="st-tick">{y}</text>}
     </g>)}
     {MILESTONES.map(m=><SewButton key={m.year} color={RASTA[1]} thread="#2d4c84" x={yearX(m.year)-17} y={93} width={34} height={34}/>)}
    </svg>
    {MILESTONES.map((m,i)=><button key={m.year} type="button" className={`st-knot${i%2?' is-below':''}${i===0?' is-start':''}${i===MILESTONES.length-1?' is-end':''}`}
     style={{left:`${yearX(m.year)/1184*100}%`}} onClick={()=>jump(m.year)}>
     <b>{m.year} · {m.title}</b>{m.note&&<small>{m.note}</small>}
    </button>)}
   </div>
   <ol className="st-milestones">{MILESTONES.map(m=><li key={m.year}><button type="button" onClick={()=>jump(m.year)}><SewButton color={RASTA[1]} thread="#2d4c84"/><span><b>{m.year} · {m.title}</b>{m.note&&<small>{m.note}</small>}</span></button></li>)}</ol>
  </div>
  <nav className="st-yearbar" aria-label="Nhảy tới năm">
   <div className="st-yearbar-scroll" ref={barRef}>
    {groups.map(([year])=><button key={year} type="button" aria-current={String(year)===current?'true':undefined} onClick={()=>jump(year)}>{year||'Chưa rõ'}</button>)}
   </div>
  </nav>
  {groups.map(([year,tracks])=><YearGroup key={year} year={year} tracks={tracks} latest={latest} open={open.has(year)} onToggle={()=>toggle(year)}/>)}
 </>;
}

// A few loose buttons in the wide margins only, never near the header or the content.
const FLOATS=[['#e2574c','#fff',2.5,34,46],['#f2c53d','#2d4c84',95,46,40],['#3fae5a','#fff',3.5,72,40],['#8ec6ef','#fff',94.5,82,50]];
const FEATHER_X=[2,9,91,96,5,94];
function Decor(){
 // Pause the drifting decor while the tab is hidden.
 useEffect(()=>{
  const onVisible=()=>document.documentElement.classList.toggle('st-hidden',document.hidden);
  document.addEventListener('visibilitychange',onVisible);
  return ()=>document.removeEventListener('visibilitychange',onVisible);
 },[]);
 return <div className="st-decor" aria-hidden="true">
  {FLOATS.map(([color,thread,x,y,size],i)=><div key={i} className="st-float" style={{left:`${x}%`,top:`${y}%`,width:size,'--t':`${7+i*1.3}s`,'--r':`${i%2?-12:12}deg`}}><SewButton color={color} thread={thread}/></div>)}
  <div className="st-feathers">{FEATHER_X.map((x,i)=><svg key={i} viewBox="-12 -40 24 44" style={{left:`${x}%`,'--s':`${14+(i*7)%14}px`,'--d':`${15+(i*5)%9}s`,'--delay':`-${i*2.6}s`}}><path d="M0 0 C 9 -10, 7 -34, 0 -40 C -6 -32, -9 -10, 0 0Z" fill="#fff"/><path d="M0 2 Q 1.5 -20 0 -38" stroke="#b9cbe4" strokeWidth="1" fill="none"/></svg>)}</div>
 </div>;
}

// The banner wordmark flies into the navbar as you scroll: it rides the page up, shrinking and sliding
// toward the logo slot, and docks there once it reaches the bar. The bar's own background fades in only
// as the wordmark arrives. Scroll-linked, so it never moves on its own. Only Đang cày has the banner;
// the other tabs open with the logo already docked.
function useFlyingBrand(tab){
 const flyRef=useRef(null),slotRef=useRef(null),bannerRef=useRef(null),navRef=useRef(null);
 useLayoutEffect(()=>{
  const fly=flyRef.current,slot=slotRef.current,nav=navRef.current;
  if(!fly||!slot||!nav)return undefined;
  let m=null,frame=0;
  const update=()=>{
   frame=0;
   if(!m)return;
   const y=window.scrollY;
   const p=m.c0==null?1:Math.min(1,Math.max(0,y/Math.max(1,m.c0-m.c1)));
   const scale=1+(m.k-1)*Math.min(1,p/.7); // docked size before it reaches the tabs
   const centre=p<1?m.c0-y:m.c1;
   const x=m.x0==null?m.x1:m.x0+(m.x1-m.x0)*p;
   fly.style.transform=`translate(${x.toFixed(2)}px,${(centre-m.h*scale/2).toFixed(2)}px) scale(${scale.toFixed(4)})`;
   fly.style.setProperty('--p',p.toFixed(3));
   fly.classList.toggle('is-docked',p>=1);
   nav.style.setProperty('--nav',Math.min(1,Math.max(0,(p-.9)/.1)).toFixed(3));
  };
  const measure=()=>{
   fly.style.transform='none';
   const k=parseFloat(getComputedStyle(fly).getPropertyValue('--k'))||.25;
   const w=fly.offsetWidth,h=fly.offsetHeight;
   slot.style.width=`${w*k}px`;slot.style.height=`${h*k}px`;
   const t=slot.getBoundingClientRect();
   const banner=bannerRef.current;
   if(banner){
    banner.style.height=`${h}px`;
    const b=banner.getBoundingClientRect();
    m={k,h,x0:b.left,c0:b.top+window.scrollY+h/2,x1:t.left,c1:t.top+t.height/2};
   }else m={k,h,x0:null,c0:null,x1:t.left,c1:t.top+t.height/2};
   update();
  };
  const onScroll=()=>{if(!frame)frame=requestAnimationFrame(update);};
  measure();
  document.fonts?.ready.then(measure);
  window.addEventListener('scroll',onScroll,{passive:true});
  window.addEventListener('resize',measure);
  return ()=>{cancelAnimationFrame(frame);window.removeEventListener('scroll',onScroll);window.removeEventListener('resize',measure);};
 },[tab]);
 return {flyRef,slotRef,bannerRef,navRef};
}

function ToTop(){
 const [shown,setShown]=useState(false);
 useEffect(()=>{
  const onScroll=()=>setShown(window.scrollY>1200);
  onScroll();
  window.addEventListener('scroll',onScroll,{passive:true});
  return ()=>window.removeEventListener('scroll',onScroll);
 },[]);
 if(!shown)return null;
 return <button type="button" className="st-totop" onClick={()=>{window.scrollTo({top:0,behavior:scrollBehavior()});document.getElementById('st-panel')?.focus({preventScroll:true});}}>
  <svg className="st-out-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V6M7 11l5-5 5 5"/></svg>Lên đầu
 </button>;
}

export default function StationApp(){
 const [route,setRoute]=useState(readHash);
 // Reduced motion: no banner, so the logo starts docked in the bar.
 const [still]=useState(()=>Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches));
 const tab=route.tab;
 const [focus,setFocus]=useState({state:'loading',songs:[]});
 const [latest,setLatest]=useState(()=>new Map());
 const tabRefs=useRef({});
 const scrolls=useRef({});
 const restore=useRef(null);

 // Back and Forward move between tabs; each tab keeps its own scroll position.
 useEffect(()=>{
  const onNav=()=>{
   const id=window.location.hash.slice(1).split('?')[0];
   if(id&&!TABS.some(t=>t.id===id))return; // an anchor inside the page, not a tab
   const next=readHash();
   // A Kho bài link with another search replaces the kept one.
   if(next.tab==='kho-bai'&&['query','category','sort'].some(k=>library.current[k]!==next.library[k]))library.current=next.library;
   setRoute(current=>{
    if(current.tab===next.tab)return current;
    scrolls.current[current.tab]=window.scrollY;
    restore.current=next.tab;
    return next;
   });
  };
  window.addEventListener('hashchange',onNav);
  window.addEventListener('popstate',onNav);
  return ()=>{window.removeEventListener('hashchange',onNav);window.removeEventListener('popstate',onNav);};
 },[]);
 useLayoutEffect(()=>{
  if(restore.current!==tab)return;
  restore.current=null;
  window.scrollTo({top:scrolls.current[tab]||0});
 },[tab]);

 const live=useRef(0);
 const load=useCallback(()=>{
  const run=++live.current;
  setFocus(current=>({...current,state:'loading'}));
  loadFocus().then(songs=>run===live.current&&setFocus({state:'ready',songs}),()=>run===live.current&&setFocus({state:'error',songs:[]}));
 },[]);
 useEffect(()=>{load();return ()=>{live.current++;};},[load]);
 // After 'Thử lại', the focus goes to what loaded (or back to the button if it failed again).
 const retried=useRef(false);
 const retry=()=>{retried.current=true;load();};
 useEffect(()=>{
  if(!retried.current||focus.state==='loading')return;
  retried.current=false;
  requestAnimationFrame(()=>(document.getElementById('st-lead-title')||document.querySelector('#st-panel .st-note .st-btn'))?.focus());
 },[focus.state]);
 useEffect(()=>{
  let on=true;
  loadLatest().then(map=>on&&setLatest(map),()=>{});
  return ()=>{on=false;};
 },[]);

 const choose=(id,{replace=false}={})=>{
  if(id===tab)return;
  scrolls.current[tab]=window.scrollY;
  restore.current=id;
  history[replace?'replaceState':'pushState'](null,'',tabUrl(id,library.current));
  // A shared year link jumps once, not on every return to Theo năm.
  setRoute(current=>({...current,tab:id,year:null}));
 };
 // Kho bài's search, filter, sort and pages live here, so they survive a trip to another tab.
 const library=useRef(route.library);
 const onLibrary=useCallback(state=>{
  library.current=state;
  if(!window.location.hash.startsWith('#kho-bai'))return;
  const url=libraryUrl(state);
  if(url!==here()+window.location.hash)history.replaceState(null,'',url);
 },[]);
 const onTabKey=event=>{
  const index=TABS.findIndex(t=>t.id===tab);
  const next={ArrowRight:index+1,ArrowLeft:index-1,Home:0,End:TABS.length-1}[event.key];
  if(next==null)return;
  event.preventDefault();
  const id=TABS[(next+TABS.length)%TABS.length].id;
  choose(id,{replace:true});tabRefs.current[id]?.focus();
 };
 const {flyRef,slotRef,bannerRef,navRef}=useFlyingBrand(tab);
 const heading=TABS.find(t=>t.id===tab).name;
 useEffect(()=>{document.title=tab==='dang-cay'?'Thơm Station · bài đang cày của JGKiD và Da LAB':`${heading} · Thơm Station`;},[tab,heading]);
 const pinned=useMemo(()=>new Set(focus.songs.map(song=>song.track.id)),[focus.songs]);
 const intro={
  'dang-cay':'Bài cả nhà đang cùng cày. Bấm là mở thẳng YouTube, Spotify.',
  'kho-bai':`${TRACKS.length} bài của JGKiD và Da LAB. Tìm, lọc, rồi mở bài trên nền tảng chính thức.`,
  'theo-nam':`Từ ${FIRST_YEAR} tới ${LAST_YEAR}. Bấm một mốc hoặc một năm để nhảy tới.`,
 }[tab];

 return <div className={`st-page is-${tab}${still?' is-still':''}`}>
  <a className="st-skip" href="#st-panel" onClick={event=>{event.preventDefault();document.getElementById('st-panel')?.focus();}}>Tới nội dung</a>
  <div className="st-rasta" aria-hidden="true"/>
  <svg width="0" height="0" className="st-defs" aria-hidden="true"><filter id="st-rough"><feTurbulence type="fractalNoise" baseFrequency=".04 .5" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="9"/></filter></svg>
  <Decor/>
  <header className="st-nav" ref={navRef}>
   <span className="st-brand" ref={flyRef} aria-hidden="true">
    <svg className="st-flag" viewBox="0 0 560 58" preserveAspectRatio="none" aria-hidden="true"><rect x="4" y="6" width="190" height="46" fill="#e2483d"/><rect x="186" y="4" width="190" height="50" fill="#f4c430"/><rect x="368" y="8" width="188" height="44" fill="#2f9e4f"/></svg>
    <Crown/><span>Thơm Station</span>
   </span>
   <div className="st-nav-bar">
    <a className="st-brand-slot" href="/station/" aria-label="Thơm Station, về Đang cày" onClick={event=>{if(event.metaKey||event.ctrlKey||event.shiftKey||event.button)return;event.preventDefault();if(tab==='dang-cay')window.scrollTo({top:0,behavior:scrollBehavior()});else{scrolls.current['dang-cay']=0;choose('dang-cay');}}}><span className="st-brand-mark" ref={slotRef}/></a>
    <div className="st-tabs" role="tablist" aria-label="Thơm Station">
     {TABS.map(t=><button key={t.id} ref={node=>{tabRefs.current[t.id]=node;}} type="button" role="tab" id={`tab-${t.id}`} aria-selected={tab===t.id} aria-controls="st-panel" tabIndex={tab===t.id?0:-1} onClick={()=>choose(t.id)} onKeyDown={onTabKey}>{t.name}</button>)}
    </div>
   </div>
  </header>
  <div className="st-wrap">

   <main id="st-main"><div id="st-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={-1}>
    {tab==='dang-cay'&&!still&&<div className="st-banner" ref={bannerRef} aria-hidden="true"/>}
    <div className="st-hero">
     <h1>{heading}</h1>
     <p>{intro}{tab==='dang-cay'&&import.meta.env.DEV&&new URLSearchParams(location.search).has('demo')&&<b className="st-demo"> Số minh họa để xem thử, không phải số thật.</b>}</p>
    </div>
    {tab==='dang-cay'&&<><FocusBoard state={focus.state} songs={focus.songs} onBrowse={()=>choose('kho-bai')} onRetry={retry}/>{focus.state!=='loading'&&<NewShelf pinned={pinned}/>}</>}
    {tab==='kho-bai'&&<Library latest={latest} initial={library.current} onState={onLibrary}/>}
    {tab==='theo-nam'&&<Years latest={latest} initialYear={route.year}/>}
   </div></main>
  </div>
  <ToTop/>

  <footer className="st-footer">
   <div className="st-wrap">
    <div className="st-rasta is-short" aria-hidden="true"/>
    <p className="st-legal">Station không phát và không lưu nhạc: mọi nút nghe đều mở nền tảng chính thức. Bản quyền âm nhạc thuộc về nghệ sĩ, hãng phát hành và các chủ sở hữu tương ứng. Đây là kho tra cứu phi thương mại do người hâm mộ thực hiện, không phải trang chính thức của JGKiD hay Da LAB. Số lượt xem YouTube lấy tự động mỗi giờ; số lượt nghe Spotify do admin nhập tay mỗi ngày.</p>
    <a href="/">Sang Thơm Playground <Arrow/></a>
   </div>
  </footer>
 </div>;
}
