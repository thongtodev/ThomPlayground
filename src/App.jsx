import {TerminologyProvider,useTerminology} from './mvc/terminology/views/TerminologyProvider.jsx';
import {label,rankingUnit,displayGameText} from './mvc/terminology/controller/terminologyController.js';
import {GameEffects} from './effects/GameEffects.jsx';
import { MinerRewardDialog } from './components/MinerRewardDialog.jsx';
import GameHost from './core/game-registry/GameHost.jsx';
import {localRankings} from './gameRankings';
import { useSound } from './hooks/useSound';
import { resolveAlbum } from './albumUtils';
import { DEFAULT_IMAGE, CLOUD, verifyAdmin } from './assetStore';
import { youtubeEmbed } from './gameFeatures';
import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import LeaderboardPage, { LeaderboardResultModal } from './Leaderboard';
import { getPersonalBests } from './leaderboards';
import { getVisibleGames, getVisibleRewards } from './gameVisibility';
import Icon from './Icon';
import { useTheme, THEME_ORDER, THEME_LABELS } from './theme';
import { GAMES } from './games/catalog.js';
import {useAppRouter} from './app/router/useAppRouter.js';
import {usePlaygroundData} from './app/state/usePlaygroundData.js';
import {useGameSessionController} from './app/state/useGameSessionController.js';
import {useGameEvents} from './app/state/useGameEvents.js';
import { SiteIcon } from './components/GameUI.jsx';

// Screens unrelated to the home/game flow are loaded only when visited.
const Admin = React.lazy(() => import('./Admin.jsx'));
const AlbumsPage = React.lazy(() => import('./AlbumsPage.jsx'));

function IconButton({children,onClick,label,active=false}) { return <button className={`icon-button ${active?'active':''}`} onClick={onClick} aria-label={label} title={label}>{children}</button>; }

function ThemeButton() { const {preference,cycle}=useTheme(); const next=THEME_ORDER[(THEME_ORDER.indexOf(preference)+1)%THEME_ORDER.length]; const text=`Giao diện: ${THEME_LABELS[preference]}. Bấm để chuyển sang ${THEME_LABELS[next]}`; return <button className={`icon-button theme-button theme-${preference}`} onClick={cycle} aria-label={text} title={text}><Icon name={preference==='auto'?'theme-auto':preference==='dark'?'moon':'sun'} size={19}/></button>; }

function Header({onAlbums,onHome,sound,setSound,images,onCollection,onLeaderboard}) { const terminology=useTerminology(); return <header className="topbar"><button className="brand" onClick={onHome}><span className="brand-mark"><SiteIcon slot="logo" images={images} fallbackImage={DEFAULT_IMAGE}/></span><span><b>THƠM</b><small>PLAYGROUND</small></span></button><div className="top-actions"><button className="nav-home" aria-label="Trang chủ" onClick={onHome}><SiteIcon slot="home" images={images} fallback="home"/> <span>Trang chủ</span></button><button className="nav-home" aria-label={label('ranking',terminology)} onClick={onLeaderboard}><SiteIcon slot="trophy" images={images} fallback="trophy"/> <span>{label('ranking',terminology)}</span></button><button className="nav-home" aria-label="Thành tựu" title="Thành tựu" onClick={onCollection}><Icon name="medal" size={20}/> <span>Thành tựu</span></button><button className="nav-home" aria-label={label('collection',terminology)} title={label('collection',terminology)} onClick={()=>onAlbums()}><Icon name="gallery" size={18}/><span>{label('collection',terminology)}</span></button><ThemeButton/><IconButton label={sound?'Tắt âm thanh':'Bật âm thanh'} active={sound} onClick={()=>setSound(!sound)}><SiteIcon slot={sound?'sound-on':'sound-off'} images={images} fallback={sound?'volume':'volume-off'}/></IconButton></div></header>; }


function Home({onChoose,records,images,onLeaderboard,progress,albums,games}) {
 const terminology=useTerminology();
 const [expanded,setExpanded]=useState(false);
 const totals=useMemo(()=>{
  const rows=getPersonalBests().map(b=>({game_id:b.gameId,variant:b.variant,metric_kind:b.metricKind,metric_value:b.metricValue,player_id:'local',details:{scoreVersion:2,...b.details}}));
  for(const game of games.filter(g=>g.homeCollectionKey)){
   for(const [id,item] of Object.entries(progress[game.homeCollectionKey]||{})){
    for(const mode of ['easy','hard'])if(item[mode])rows.push({game_id:game.id,variant:id+'-'+mode,metric_kind:'steps',metric_value:1,player_id:'local'});
   }
  }
  return games.flatMap(g=>{
   const [rank]=localRankings(g.id,rows,albums[g.id]||[],'local');
   const featuredTotal=g.homeTotalMetric&&progress.metrics[g.homeTotalMetric];
   const score=featuredTotal||rank?.score;
   if(score!=null)return [{game:g,label:score.toLocaleString('vi-VN')+' '+rankingUnit(g.id,terminology)}];
   if(albums[g.id])return [];
   const old=displayGameText(records?.[g.id]?.label,g.id,{model:terminology});
   return old?[{game:g,label:'Kỷ lục: '+old}]:[];
  });
 },[records,progress,albums,games,terminology]);
 return <main className="home-page"><section className="hero"><div className="hero-copy"><div className="hero-title-row"><h1>Một chút vui,<br/><em>cả ngày thơm!</em></h1></div><p>Ghé chơi vài phút, thử tài phản xạ, đấu trí và khám phá các trò chơi nhỏ xinh cùng chú Thơm nhé.</p>{games.length>0&&<button className="primary-button" onClick={()=>onChoose(games[0].id)}><Icon name="play" size={17}/> Chơi ngay</button>}<div className="hero-foot"><span><Icon name="gamepad" size={14}/> {games.length} trò chơi</span><span><Icon name="clock" size={14}/> Chơi miễn phí</span></div></div><div className="hero-image"><img src={images.hero||DEFAULT_IMAGE} alt="Ảnh banner Thơm Playground"/></div></section>
  <section className="section-heading"><div><h2>Hôm nay chơi gì?</h2></div><span className="section-count">{String(games.length).padStart(2,'0')} GAMES <Icon name="sparkles" size={15}/></span></section>
  <section className="game-grid">{games.length===0&&<p className="no-games-message">Các trò chơi đang tạm đóng. Hẹn bạn quay lại nhé!</p>}{games.map(g=><button key={g.id} className={`game-card ${g.color}`} onClick={()=>onChoose(g.id)}><div className="game-card-head"><div className="game-icon">{<img src={images[`card-${g.id}`]||(g.cardImageFallback||DEFAULT_IMAGE)} alt="" loading="lazy"/>}</div><div className="game-card-title"><h3><span className="game-name">{g.name}</span></h3><span className="game-en">{g.en}</span></div></div><div className="game-card-info"><p>{g.desc}</p><div className="card-meta"><span>{g.level}</span><span><Icon name="clock" size={13}/> {g.time}</span></div></div></button>)}</section>
  {totals.length>0&&<section className="home-records"><h2>Thành tích của bạn</h2><p>Thành tích trên thiết bị này</p>
   <div id="home-record-list">{(expanded?totals:totals.slice(0,3)).map(({game,label})=><button type="button" key={game.id} onClick={()=>onLeaderboard(game.id)} className="home-record-row"><Icon name={game.icon} size={20}/><span>{game.name}</span><strong>{label}</strong></button>)}</div>
   {totals.length>3&&<button type="button" className="home-record-more" aria-expanded={expanded} aria-controls="home-record-list" onClick={()=>setExpanded(!expanded)}>{expanded?'Thu gọn':`Xem thêm ${totals.length-3} trò`}</button>}
  </section>}
  <a className="home-station" href="/station/"><Icon name="music" size={22}/><span><b>Sang Thơm Station</b><small>Bài cả nhà đang cày và kho bài của JGKiD, Da LAB</small></span><span className="home-station-arrow" aria-hidden="true"><Icon name="arrow-right" size={22}/></span></a>
  <footer className="footer"><span>THƠM PLAYGROUND <b><Icon name="sparkles" size={12}/></b> BY CHAYSOCUNGQUACHVANTHOM</span></footer></main>; }

function Collection({onHome,config,progress,games=GAMES}){
 const terminology=useTerminology();
 const unlocked=progress.unlocked||{};
 const visibleRewards=getVisibleRewards(config.rewards,games,GAMES);
 const groups=[...games.map(g=>({id:g.id,title:g.name,icon:g.icon,rewards:visibleRewards.filter(r=>r.game===g.id)})).filter(group=>group.rewards.length),...(games.length?[{id:'global',title:'Thử thách chung',icon:'trophy',rewards:visibleRewards.filter(r=>r.game==='all')}]:[])].filter(group=>group.rewards.length);
 const earned=visibleRewards.filter(r=>unlocked[r.id]).length;
 return <main className="collection-page"><button className="back-link" onClick={onHome}>Trang chủ</button>
  <div className="collection-heading achievement-page-heading"><span className="eyebrow">THƠM PLAYGROUND</span><h1><Icon name="medal" size={34}/> Thành tựu</h1><div className="achievement-total"><strong>{earned}</strong><span>/ {visibleRewards.length} huy hiệu đã đạt</span></div></div>
  <div className="collection-achievement-groups">{groups.map(group=><section className="collection-achievement-group" key={group.id}><div className="collection-achievement-heading"><span className="collection-achievement-icon"><Icon name={group.icon} size={22}/></span><h2>{group.title}</h2><small>{group.rewards.filter(r=>unlocked[r.id]).length}/{group.rewards.length}</small></div><div className="achievement-grid">{group.rewards.map(r=>{const ok=Boolean(unlocked[r.id]),current=progress.metrics?.[r.metric]||0,pct=Math.min(100,100*current/Math.max(1,r.target));const tier=r.tier||'bronze';return <article className={`achievement-card ${ok?'earned':''} tier-${tier}`} key={r.id}><div className="achievement-emblem" style={{'--achievement-progress':`${pct}%`}}><div className="achievement-emblem-inner"><span><Icon name={r.icon||group.icon||'medal'} size={27}/></span></div><i><Icon name={ok?'check':'sparkles'} size={12}/></i></div><div className="achievement-card-copy"><div className="achievement-card-meta"><span className={`achievement-tier tier-label-${tier}`}>{({bronze:'ĐỒNG',silver:'BẠC',gold:'VÀNG',legendary:'KIM CƯƠNG'})[tier]||'HUY HIỆU'}</span><span className={ok?'achievement-status earned':'achievement-status'}>{ok?'ĐÃ ĐẠT':'ĐANG THỬ THÁCH'}</span></div><h3>{r.title}</h3><p>{displayGameText(r.description,r.game,{model:terminology})}</p><div className="achievement-progress-track"><span style={{width:`${pct}%`}}/></div><small>{Math.min(current,r.target).toLocaleString('vi-VN')} / {Number(r.target).toLocaleString('vi-VN')}</small></div></article>;})}</div></section>)}</div>
 </main>;
}

function RadioPlayer({radio,images}){
 const [open,setOpen]=useState(false),[audioOn,setAudioOn]=useState(false),[iframeReady,setIframeReady]=useState(false);
 const iframeRef=useRef(null),embed=youtubeEmbed(radio?.youtubeUrl||'');
 const playerUrl=useMemo(()=>{
  if(!embed)return '';
  const url=new URL(embed);
  url.searchParams.set('autoplay','1');
  url.searchParams.set('mute','1');
  url.searchParams.set('playsinline','1');
  url.searchParams.set('enablejsapi','1');
  url.searchParams.set('origin',window.location.origin);
  return url.toString();
 },[embed]);
 useEffect(()=>{
  if(!radio?.enabled||!embed)return;
  const unlock=(event)=>{if(event.target?.closest?.('.radio-volume'))return;setAudioOn(true);};
  window.addEventListener('pointerdown',unlock,{once:true});
  window.addEventListener('keydown',unlock,{once:true});
  return()=>{window.removeEventListener('pointerdown',unlock);window.removeEventListener('keydown',unlock);};
 },[radio?.enabled,embed]);
 useEffect(()=>{
  if(!iframeReady||!iframeRef.current?.contentWindow)return;
  const command=(func)=>iframeRef.current?.contentWindow?.postMessage(JSON.stringify({event:'command',func,args:[]}),'*');
  if(audioOn){command('unMute');command('playVideo');}
  else command('mute');
 },[audioOn,iframeReady,playerUrl]);
 if(!radio?.enabled||!embed)return null;
 const toggleAudio=()=>setAudioOn(value=>!value);
 return <aside className={`radio-player ${open?'expanded':'compact'}`} aria-label="Trình phát nhạc">
  <div className="radio-controls">
   <button className="radio-toggle" onClick={()=>setOpen(o=>!o)} aria-expanded={open} aria-label={open?'Thu gọn trình phát nhạc':'Mở trình phát nhạc'}>
    <SiteIcon slot="radio" images={images} fallback="music"/><span>{radio.title||'Thơm Radio'}</span><small>{audioOn?'Đang bật tiếng':'Tự phát · Chạm để bật tiếng'}</small><b><Icon name={open?'chevron-down':'chevron-up'} size={16}/></b>
   </button>
   <button type="button" className="radio-volume" onClick={toggleAudio} aria-label={audioOn?'Tắt tiếng nhạc':'Bật tiếng nhạc'} title={audioOn?'Tắt tiếng nhạc':'Bật tiếng nhạc'}><Icon name={audioOn?'volume-2':'volume-x'} size={18}/></button>
  </div>
  <div className={`radio-video ${open?'':'collapsed'}`} aria-hidden={!open}>
   <iframe ref={iframeRef} title={radio.title||'Thơm Radio'} src={playerUrl} onLoad={()=>setIframeReady(true)} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>
  </div>
 </aside>;
}

function App(){
 const sessionResetRef=useRef(()=>{});
 const router=useAppRouter({onNavigate:()=>sessionResetRef.current()});
 const {route,selected,albumTarget}=router;
 const session=useGameSessionController({route,selected});
 sessionResetRef.current=session.resetNavigation;
 const {
  diamondTest,setDiamondTest,gameRunKey,unlockToast,setUnlockToast,
  gameResult,setGameResult,pendingGameResult,postResultPrompt,postResultActionsRef,
  visibleGameResult,acceptEventResult,showPendingGameResult,runAgain,
  restartGame,closeLeaderboardResult,choosePostResultAction
 }=session;
 const {
  images,sound,setSound,records,config,configReady,configError,
  gallery,progress,setProgress,progressRef,refreshAssets,saveRecord
 }=usePlaygroundData();
 const playSound=useSound(sound);
 const albums=useMemo(()=>({puzzle:resolveAlbum(config.puzzleAlbum,gallery),jigsaw:resolveAlbum(config.jigsawAlbum,gallery)}),[config,gallery]);
 const availableGames=useMemo(()=>getVisibleGames(GAMES,config.gameAvailability),[config.gameAvailability]);
 const visibleGameIds=useMemo(()=>availableGames.map(game=>game.id),[availableGames]);
 const onEvent=useGameEvents({config,visibleGameIds,progressRef,setProgress,onUnlocked:setUnlockToast,onResult:acceptEventResult});

 const onHome=router.goHome;
 const onAlbums=router.goAlbums;
 const onCollection=router.goCollection;
 const onLeaderboard=(gameId=selected)=>router.goLeaderboard(gameId);
 const chooseGame=id=>{
  if(configReady&&config.gameAvailability?.[id]!==false&&availableGames.some(game=>game.id===id))router.goGame(id);
 };
 const openDiamondTest=async()=>{
  if(!(CLOUD?await verifyAdmin():import.meta.env.DEV))throw new Error('Vui lòng đăng nhập bằng tài khoản admin.');
  router.goGame('thom-diamond');
  setDiamondTest(true);
 };
 useEffect(()=>{
  if(selected&&configReady&&config.gameAvailability?.[selected]===false)router.goHome({replace:true});
 },[selected,configReady,config.gameAvailability,router.goHome]);
 return <TerminologyProvider overrides={config.terminology}><div className={`app-shell ${route!=='admin'?'nb-world ':''}${selected&&route==='home'?'game-active':''}`}>{route!=='admin'&&<Header onAlbums={onAlbums} onHome={onHome} sound={sound} setSound={setSound} images={images} onCollection={onCollection} onLeaderboard={()=>onLeaderboard()}/>}<Suspense fallback={<main className="home-page" role="status">Đang tải trang…</main>}>{route==='admin'?<Admin onHome={onHome} onUpdated={refreshAssets} onDiamondTest={openDiamondTest}/>:route==='albums'?(configReady?<AlbumsPage key={albumTarget} target={albumTarget} games={availableGames} config={config} gallery={gallery} progress={progress} onHome={onHome}/>:<main className="collection-page">Đang tải bộ sưu tập…</main>):route==='collection'?(!configReady?<main className="home-page"><p>Đang tải thành tựu…</p></main>:<Collection onHome={onHome} config={config} progress={progress} games={availableGames}/>):route==='leaderboard'?(!configReady?<main className="home-page"><p>Đang tải bảng xếp hạng…</p></main>:<LeaderboardPage games={availableGames.filter(game=>game.id!=='uno')} onetTotal={progress.metrics.onet_total||0} albums={albums} onHome={onHome}/>):!configReady?<main className="home-page"><section className="no-games-message">{configError?<><p>Chưa tải được danh sách trò chơi.</p><button className="secondary-button" onClick={refreshAssets}>Thử lại</button></>:<p>Đang tải trò chơi…</p>}</section></main>:!selected?<Home onChoose={chooseGame} games={availableGames} records={records} images={images} progress={progress} albums={albums} onLeaderboard={onLeaderboard}/> :<GameHost gameId={selected} runKey={gameRunKey} context={{
  config,progress,gallery,sound,diamondTest,
  onHome,images,playSound,saveRecord,onEvent,onRestart:runAgain,onAlbums,
  onResultReady:showPendingGameResult,postResultActionsRef,
  onToggleSound:()=>setSound(v=>!v),onExitPractice:()=>setDiamondTest(false),
  onDiamondRanking:pendingGameResult?.gameId===selected?()=>showPendingGameResult():null
 }}/>}</Suspense>{route==='home'&&gameResult?.rewardPhoto&&<MinerRewardDialog onAlbums={onAlbums} photo={gameResult.rewardPhoto} level={gameResult.details.level} onContinue={()=>setGameResult(current=>current&&({...current,rewardPhoto:null}))}/>}
 {route==='home'&&visibleGameResult&&!gameResult.rewardPhoto&&<LeaderboardResultModal playSound={playSound} onViewAlbum={gameResult.gameId==='miner'&&gameResult.details?.won?()=>onAlbums('miner'):undefined} albums={albums} result={gameResult} onClose={closeLeaderboardResult} onRestart={restartGame} onOpenBoard={()=>onLeaderboard()}/>}
 {route==='home'&&postResultPrompt&&<div className="overlay post-result-choice-overlay" role="dialog" aria-modal="true" aria-label="Chọn lượt chơi tiếp theo"><div className="result-card post-result-choice-card"><span className="result-emoji"><Icon name="gamepad-2" size={36}/></span><h2>Chơi tiếp nhé?</h2><p>{postResultPrompt.message||<>Bạn vừa hoàn thành <b>{postResultPrompt.gameName}</b>. Bạn muốn thử thách ở màn tiếp theo hay chọn một màn khác?</>}</p><div className="post-result-choice-actions"><button type="button" className="primary-button" onClick={()=>choosePostResultAction('next',onHome)}>{postResultPrompt.nextLabel}</button><button type="button" className="secondary-button" onClick={()=>choosePostResultAction('choose',onHome)}>Chọn màn khác</button><button type="button" className="text-button" onClick={()=>choosePostResultAction('home',onHome)}>Về trang chủ</button></div></div></div>}
 <GameEffects playSound={playSound} scope={`${route}-${selected}-${gameRunKey}`}/>{route!=='admin'&&!(route==='home'&&(selected==='piano'||selected==='note-highway'))&&<RadioPlayer radio={config.radio} images={images}/>}{unlockToast.length>0&&<div className="unlock-toast" role="status"><span><Icon name="trophy" size={16}/> Mở khóa thành tựu!</span><b>{unlockToast.join(", ")}</b><button onClick={()=>{setUnlockToast([]);onCollection();}}>Xem thành tựu</button><button aria-label="Đóng thông báo" onClick={()=>setUnlockToast([])}><Icon name="close" size={16}/></button></div>}{route!=='admin'&&<div className="global-footer">THƠM PLAYGROUND <span><Icon name="sparkles" size={12}/></span> CHƠI VUI NHÉ!</div>}</div></TerminologyProvider>;
}

export default App;
