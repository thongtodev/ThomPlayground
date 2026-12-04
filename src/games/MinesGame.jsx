import {useRoundFeedback,useNearFinish,useOnetMotion,NewPhotoBadge,UnlockMarker,markNews,seePhoto} from '../effects/ProgressEffects';
import {useGameJuice, gameEffect, usePieceMotion, RewardReveal} from '../effects/GameEffects.jsx';
import { DEFAULT_IMAGE } from '../assetStore';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '../Icon';
import { loadGameSession, saveGameSession, clearGameSession, restoredPhase, resumePhase } from '../gameSessions';
import { fmtTime } from '../utils/gameFormatting.js';
import { GameIntro, GameFrame, SiteIcon } from '../components/GameUI.jsx';
import { GAMES } from './catalog.js';

const PRESETS={easy:[9,9,10],medium:[12,12,24],hard:[16,16,40],expert:[16,30,99]};
const LEVEL_NAMES={easy:'Dễ',medium:'Trung bình',hard:'Khó',expert:'Chuyên gia'};
// Touch: hold a cell this long to flag it (the "Cắm cờ" mode switch still works too).
const LONG_PRESS_MS=450;

function MinesGame({onHome,playSound,saveRecord,images,onEvent,onRestart}) { const savedRef=useRef(loadGameSession('mines'));const saved=savedRef.current;const resumeRef=useRef(resumePhase(saved));const [level,setLevel]=useState(()=>saved?.level||'easy'), [phase,setPhase]=useState(()=>restoredPhase(saved)), [mode,setMode]=useState(()=>saved?.mode||'open'), [board,setBoard]=useState(()=>saved?.board||[]), [seconds,setSeconds]=useState(()=>saved?.seconds||0), [flags,setFlags]=useState(()=>saved?.flags||0), [opened,setOpened]=useState(()=>saved?.opened||0), [first,setFirst]=useState(()=>saved?.first??true); const presets=PRESETS; const [rows,cols,mines]=presets[level]; const [timerStarted,setTimerStarted]=useState(()=>saved?.timerStarted||false);
 const [exploded,setExploded]=useState(-1),[notice,setNotice]=useState(''),[fit,setFit]=useState(false),[endShown,setEndShown]=useState(false);
 // Let the player see the board (exploded mine, wrong flags) for a moment before the end card covers it.
 useEffect(()=>{if(phase!=='won'&&phase!=='lost'){setEndShown(false);return;}const t=setTimeout(()=>setEndShown(true),phase==='lost'?1500:1000);return()=>clearTimeout(t);},[phase]);
 useRoundFeedback(phase);
 const lastCell=useRef(null),boardRef=useRef(board),secondsRef=useRef(seconds),pressRef=useRef(null),longPressAt=useRef(0),sessionRef=useRef(null);
 boardRef.current=board;secondsRef.current=seconds;
 useGameJuice('mines',{phase,board,lastCell:lastCell.current});
 useEffect(()=>{if(phase!=='paused'&&phase!=='ready'&&phase!=='won'&&phase!=='lost')resumeRef.current=phase;},[phase]);
 // Save the board when it (or the phase) changes, not on every clock tick. The clock value is read
 // from a ref, and flushed again when the page hides or the game unmounts, so a restore keeps the time.
 sessionRef.current=(phase==='playing'||phase==='paused')?()=>({level,phase:phase==='paused'?resumeRef.current:phase,resumePhase:resumeRef.current,mode,board,seconds:secondsRef.current,flags,opened,first,timerStarted}):null;
 useEffect(()=>{if(sessionRef.current)saveGameSession('mines',sessionRef.current());else clearGameSession('mines');},[level,phase,mode,board,flags,opened,first,timerStarted]);
 // Pause while the tab/app is hidden (same pattern as Đào Dép Đi!): the clock only runs in 'playing'.
 useEffect(()=>{
  const pause=()=>{setPhase(p=>p==='playing'?'paused':p);if(sessionRef.current)saveGameSession('mines',sessionRef.current());};
  const hidden=()=>{if(document.hidden)pause();};
  document.addEventListener('visibilitychange',hidden);window.addEventListener('pagehide',pause);
  return()=>{document.removeEventListener('visibilitychange',hidden);window.removeEventListener('pagehide',pause);if(sessionRef.current)saveGameSession('mines',sessionRef.current());clearTimeout(pressRef.current?.timer);};
 },[]);
 const start=useCallback(()=>{resumeRef.current='playing';const chosen=level==='expert'&&window.innerWidth<768?'hard':level;if(chosen!==level)setLevel(chosen);setNotice(chosen!==level?'Màn hình nhỏ: chơi mức Khó 16×16.':'');const [r,c]=presets[chosen];setBoard(Array.from({length:r*c},(_,i)=>({i,mine:false,open:false,flag:false,n:0})));setPhase('playing');setSeconds(0);setFlags(0);setOpened(0);setFirst(true);setMode('open');setTimerStarted(false);setExploded(-1);setFit(false);},[level]);
 useEffect(()=>{if(phase!=='playing'||!timerStarted)return;const t=setInterval(()=>setSeconds(s=>s+1),1000);return()=>clearInterval(t);},[phase,timerStarted]);
 const neighbors=(idx)=>{const r=Math.floor(idx/cols),c=idx%cols,out=[];for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++){if(!dr&&!dc)continue;const rr=r+dr,cc=c+dc;if(rr>=0&&rr<rows&&cc>=0&&cc<cols)out.push(rr*cols+cc);}return out;};
 const toggleFlag=idx=>{if(phase!=='playing')return;const b=boardRef.current.map(x=>({...x}));if(!b[idx]||b[idx].open)return;b[idx].flag=!b[idx].flag;boardRef.current=b;setFlags(b.filter(x=>x.flag).length);setBoard(b);playSound(360);};
 const reveal=(idx)=>{if(phase!=='playing')return;lastCell.current=idx;let b=board.map(x=>({...x}));if(b[idx]?.open||b[idx]?.flag)return;if(first){setTimerStarted(true);const safe=new Set([idx,...neighbors(idx)]);let placed=0;while(placed<mines){const p=Math.floor(Math.random()*b.length);if(!safe.has(p)&&!b[p].mine){b[p].mine=true;placed++;}}b=b.map(x=>({...x,n:x.mine?0:neighbors(x.i).filter(n=>b[n].mine).length}));setFirst(false);}
 if(b[idx].mine){
  // Correctly flagged mines stay flagged; every other mine is shown. Wrong flags are marked on render.
  b=b.map(x=>({...x,open:x.open||(x.mine&&!x.flag)}));setBoard(b);setExploded(idx);setPhase('lost');gameEffect({type:'lose',selector:'.mine-board'});
  onEvent({type:'mines_loss',level,seconds,result:{gameId:'mines',gameName:'Dò mìn',title:'Úi, dính mìn rồi!',summary:`Bạn đã chơi ${fmtTime(seconds)} ở mức ${LEVEL_NAMES[level]}.`,variant:level,variantLabel:LEVEL_NAMES[level],metricKind:'time',metricValue:seconds,metricLabel:fmtTime(seconds),eligible:false,details:{level,won:false}}});playSound('wrong');return;}
 const queue=[idx],seen=new Set();let add=0;while(queue.length){const p=queue.pop();if(seen.has(p))continue;seen.add(p);if(b[p].open||b[p].flag||b[p].mine)continue;b[p].open=true;add++;if(b[p].n===0)neighbors(p).forEach(n=>{if(!seen.has(n))queue.push(n);});}setBoard(b);setOpened(o=>o+add);playSound(520);
 if(b.filter(x=>!x.mine&&x.open).length===rows*cols-mines){
  setPhase('won');gameEffect({type:'win',selector:'.mine-board'});
  // saveRecord keeps one best per game id (shared code); the level goes into the label so the record says where it was set.
  saveRecord('mines',{label:`${fmtTime(seconds)} · ${LEVEL_NAMES[level]}`,value:seconds,kind:'time'});
  onEvent({type:'mines_win',level,completed:'mines',result:{gameId:'mines',gameName:'Dò mìn',title:'Thoát hiểm thành công!',summary:`Bạn đã mở hết ô an toàn trong ${fmtTime(seconds)}.`,variant:level,variantLabel:LEVEL_NAMES[level],metricKind:'time',metricValue:seconds,metricLabel:fmtTime(seconds),eligible:true,details:{level,won:true,seconds}}});}}
 // Touch long-press flags a cell; moving (scrolling the board) cancels it.
 const clearPress=()=>{clearTimeout(pressRef.current?.timer);pressRef.current=null;};
 const cellPointerDown=cell=>e=>{if(e.pointerType==='mouse'||phase!=='playing'||cell.open)return;clearPress();const press={x:e.clientX,y:e.clientY,id:e.pointerId};press.timer=setTimeout(()=>{pressRef.current=null;longPressAt.current=Date.now();toggleFlag(cell.i);navigator.vibrate?.(15);},LONG_PRESS_MS);pressRef.current=press;};
 const cellPointerMove=e=>{const press=pressRef.current;if(press&&press.id===e.pointerId&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>10)clearPress();};
 const cellClick=cell=>{if(Date.now()-longPressAt.current<400)return;if(mode==='flag'){toggleFlag(cell.i);return;}reveal(cell.i);};
 const cellContextMenu=cell=>e=>{e.preventDefault();const pending=Boolean(pressRef.current);clearPress();if(!pending&&Date.now()-longPressAt.current<1000)return;if(pending)longPressAt.current=Date.now();if(!cell.open)toggleFlag(cell.i);};
 const reset=()=>{clearPress();setPhase('ready');setBoard([]);setExploded(-1);setNotice('');};
 if(phase==='ready')return <GameIntro images={images} game={GAMES[0]} onBack={onHome} onStart={start}><div className="rules-list"><span><Icon name="target"/> Mở hết những ô an toàn, đừng để bom làm bạn giật mình!</span><span><Icon name="chart"/> Nhìn số để dò đường nha: số trong ô cho biết có bao nhiêu mìn quanh đó.</span><span><Icon name="flag"/> Ô này hơi đáng nghi ha? Cắm cờ đánh dấu trước nha chim cá!</span><span><Icon name="smartphone"/> Trên điện thoại: giữ ngón tay trên ô để cắm cờ, hoặc chuyển sang Cắm cờ.</span></div><label className="select-label">Độ khó<select value={level} onChange={e=>setLevel(e.target.value)}><option value="easy">Dễ · 9×9 · 10 mìn</option><option value="medium">Trung bình · 12×12 · 24 mìn</option><option value="hard">Khó · 16×16 · 40 mìn</option><option value="expert">Chuyên gia · 16×30 · 99 mìn</option></select></label></GameIntro>;
 const cellLabel=cell=>`Hàng ${Math.floor(cell.i/cols)+1}, cột ${cell.i%cols+1}${cell.open?(cell.mine?', mìn':cell.n?`, ${cell.n}`:', trống'):cell.flag?', cắm cờ':''}`;
 return <GameFrame game={GAMES[0]} images={images} onHome={onHome} onReset={reset} onRestart={onRestart} stats={[{label:'Mìn còn lại',value:mines-flags},{label:'Thời gian',value:fmtTime(seconds)},{label:'Ô đã mở',value:opened}]} controls={<button className="small-select" onClick={()=>setPhase('paused')}><SiteIcon slot="pause" images={images} fallback="pause"/> Tạm dừng</button>}><div className="mine-toolbar"><div className="mode-switch"><button className={mode==='open'?'selected':''} onClick={()=>setMode('open')}><Icon name="pointer" size={15}/> Mở ô</button><button className={mode==='flag'?'selected':''} onClick={()=>setMode('flag')}><SiteIcon slot="flag" images={images} fallback="flag"/> Cắm cờ</button></div>{cols>9&&<button type="button" className="mine-zoom-toggle" onClick={()=>setFit(v=>!v)} aria-pressed={fit}><Icon name={fit?'zoom-in':'zoom-out'} size={15}/> {fit?'Ô to':'Cả bàn'}</button>}<span className="level-chip">{LEVEL_NAMES[level]}</span></div>{notice&&<p className="mine-notice" role="status">{notice}</p>}<div className={`mine-board-scroll ${fit?'fit':''}`}><div className={`mine-board ${cols>12?'wide':''} ${phase==='playing'?'':'ended'}`} style={{'--cols':cols}}>{board.map(cell=>{const wrongFlag=phase==='lost'&&cell.flag&&!cell.mine;return <button key={cell.i} className={`mine-cell ${cell.open?'revealed':''} ${cell.mine&&cell.open?'bomb':''} ${cell.i===exploded?'exploded':''} ${cell.flag?'flagged':''} ${wrongFlag?'wrong-flag':''} ${cell.open&&!cell.mine&&cell.n?`n${cell.n}`:''}`} onPointerDown={cellPointerDown(cell)} onPointerMove={cellPointerMove} onPointerUp={clearPress} onPointerCancel={clearPress} onPointerLeave={clearPress} onContextMenu={cellContextMenu(cell)} onClick={()=>cellClick(cell)} aria-label={cellLabel(cell)}>{cell.open?(cell.mine?<img className="mine-icon" src={images.mines||DEFAULT_IMAGE} alt="Mìn"/>:cell.n||''):(cell.flag?<SiteIcon slot="flag" images={images} fallback="flag"/>:'')}</button>;})}</div></div>{phase==='paused'&&<div className="overlay"><div className="result-card"><span className="result-emoji"><Icon name="pause" size={36}/></span><h2>{saved?'Chim cá còn một ván đang đợi nè!':'Đang tạm dừng'}</h2><p>{saved?'Ván trước đã được lưu trên thiết bị này. Bạn có thể tiếp tục bất cứ lúc nào.':'Bàn chơi đã được che lại. Sẵn sàng tiếp tục chưa?'}</p><button className="primary-button" onClick={()=>setPhase(resumeRef.current)}>Tiếp tục chơi</button><button className="text-button" onClick={reset}>Chơi lại từ đầu</button></div></div>}{(phase==='won'||phase==='lost')&&endShown&&<div className="overlay"><div className="result-card fx-end-card"><span className="result-emoji"><Icon name={phase==='won'?'trophy':'bomb'} size={36}/></span><h2>{phase==='won'?'Thắng rồi nè!':'Úi, dính mìn rồi!'}</h2><p>{phase==='won'?`Mở hết ô an toàn trong ${fmtTime(seconds)}.`:'Thử ván mới nha!'}</p><button className="primary-button" onClick={start}>Thêm ván nữa nha!</button><button className="text-button" onClick={onHome}>Chọn game khác</button></div></div>}</GameFrame>; }

export { MinesGame };
