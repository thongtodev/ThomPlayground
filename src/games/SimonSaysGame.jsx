import {useRoundFeedback,useNearFinish,useOnetMotion,NewPhotoBadge,UnlockMarker,markNews,seePhoto} from '../effects/ProgressEffects';
import {useGameJuice, gameEffect, usePieceMotion, RewardReveal} from '../effects/GameEffects.jsx';
import React, { useEffect, useRef, useState } from 'react';
import Icon from '../Icon';
import { loadGameSession, saveGameSession, clearGameSession, restoredPhase, resumePhase } from '../gameSessions';
import { DEFAULT_IMAGE } from '../assetStore';
import { GAME_META, difficultyName } from './newGameMeta.js';
import { Intro, Frame } from '../components/NewGameUI.jsx';

function SimonSaysGame({onHome,images={},playSound=()=>{},onEvent=()=>{},onRestart}){
 const savedRef=useRef(loadGameSession('simon'));const saved=savedRef.current;const resumeRef=useRef(resumePhase(saved,'playback'));
 const [phase,setPhase]=useState(()=>restoredPhase(saved)),[difficulty,setDifficulty]=useState(()=>saved?.difficulty||'easy'),[sequence,setSequence]=useState(()=>saved?.sequence||[]),[playIndex,setPlayIndex]=useState(()=>saved?.playIndex||0),[active,setActive]=useState(-1),[wrong,setWrong]=useState(-1),[inputIndex,setInputIndex]=useState(()=>saved?.inputIndex||0),[lives,setLives]=useState(()=>saved?.lives??3),[round,setRound]=useState(()=>saved?.round||0),[completedRounds,setCompletedRounds]=useState(()=>saved?.completedRounds||0),[won,setWon]=useState(false);
 useRoundFeedback(phase);
 useGameJuice('simon',{phase,active,wrong,completed:completedRounds});
 const finished=useRef(false),inputLock=useRef(false),feedbackTimer=useRef(null),inputRef=useRef(inputIndex);
 // The step being answered, read at tap time: fast taps never see a stale value.
 useEffect(()=>{inputRef.current=inputIndex;},[inputIndex]);
 useEffect(()=>{if(phase!=='paused'&&phase!=='ready'&&phase!=='result')resumeRef.current=phase;},[phase]);
 useEffect(()=>{if(['playback','input','paused'].includes(phase))saveGameSession('simon',{phase:phase==='paused'?resumeRef.current:phase,resumePhase:resumeRef.current,difficulty,sequence,playIndex,inputIndex,lives,round,completedRounds});else clearGameSession('simon');},[phase,difficulty,sequence,playIndex,inputIndex,lives,round,completedRounds]);
 const settings={easy:{target:10,speed:1200,lives:3},medium:{target:15,speed:800,lives:2},hard:{target:20,speed:500,lives:1}}[difficulty];
 const clearFeedback=()=>{if(feedbackTimer.current){clearTimeout(feedbackTimer.current);feedbackTimer.current=null;}};
 useEffect(()=>()=>clearFeedback(),[]);
 const begin=()=>{resumeRef.current='playback';clearFeedback();finished.current=false;inputLock.current=false;setSequence([Math.floor(Math.random()*4)]);setPlayIndex(0);setInputIndex(0);setLives(settings.lives);setRound(1);setCompletedRounds(0);setActive(-1);setWrong(-1);setWon(false);setPhase('playback');};
 const finish=(success,remainingLives=lives,scoreOverride=success?settings.target:completedRounds)=>{if(finished.current)return;clearFeedback();finished.current=true;setWon(success);setPhase('result');setActive(-1);setWrong(-1);const score=scoreOverride;setCompletedRounds(score);onEvent({type:'simon_finish',score,won:success,difficulty,completed:success?'simon':undefined,result:{gameId:'simon',gameName:GAME_META.simon.name,title:success?'Chim cá nhớ đỉnh quá ta!':'Hết lượt mất rồi!',summary:`${difficultyName[difficulty]} · Hoàn thành ${score}/${settings.target} vòng · Còn ${remainingLives} mạng.`,variant:difficulty,variantLabel:difficultyName[difficulty],metricKind:'score',metricValue:score,metricLabel:`${score} vòng`,eligible:true,details:{difficulty,score,target:settings.target,lives:remainingLives,success}}});gameEffect({type:success?'win':'lose',selector:'.simon-pad'});};
 const loseLife=()=>{if(finished.current)return;clearFeedback();if(lives<=1){setLives(0);finish(false,0);return;}gameEffect({type:'message',selector:'.simon-status',label:'Sai rồi! Xem lại nha',duration:1400});setLives(v=>v-1);setInputIndex(0);setPlayIndex(0);setActive(-1);setWrong(-1);setPhase('playback');playSound(260,.12);};
 useEffect(()=>{if(phase!=='playback')return;if(playIndex>=sequence.length){setActive(-1);setInputIndex(0);setPhase('input');return;}const item=sequence[playIndex];setActive(item);playSound([390,490,590,720][item],.1);const off=setTimeout(()=>setActive(-1),Math.max(110,settings.speed*.42));const next=setTimeout(()=>setPlayIndex(i=>i+1),settings.speed);return()=>{clearTimeout(off);clearTimeout(next);};},[phase,playIndex,sequence,settings.speed,playSound]);
 useEffect(()=>{inputLock.current=false;},[phase]);
 // Every tap is answered at once (fast repeats included). After the last step of a
 // round, a short pause and a "Vòng X" cue before chú Thơm plays the next one.
 const press=index=>{
  if(phase!=='input'||inputLock.current||finished.current)return;
  const at=inputRef.current;clearFeedback();
  if(sequence[at]!==index){inputLock.current=true;setActive(-1);setWrong(index);playSound(180,.14);feedbackTimer.current=setTimeout(()=>{feedbackTimer.current=null;setWrong(-1);loseLife();},450);return;}
  setWrong(-1);setActive(index);playSound([390,490,590,720][index],.08);
  const next=at+1;inputRef.current=next;setInputIndex(next);
  if(next<sequence.length){feedbackTimer.current=setTimeout(()=>{feedbackTimer.current=null;setActive(-1);},220);return;}
  inputLock.current=true;
  feedbackTimer.current=setTimeout(()=>{
   feedbackTimer.current=null;setActive(-1);
   if(sequence.length>=settings.target){finish(true,lives,settings.target);return;}
   gameEffect({type:'pop',selector:'.simon-status',label:`Vòng ${sequence.length+1}`,duration:900});
   setCompletedRounds(sequence.length);setSequence(old=>[...old,Math.floor(Math.random()*4)]);setRound(sequence.length+1);setPlayIndex(0);setInputIndex(0);inputRef.current=0;setPhase('playback');
  },750);
 };
 if(phase==='ready')return <Intro game={GAME_META.simon} onHome={onHome} onStart={begin} images={images}><div className="new-game-rules"><span><Icon name="eye"/> Nhìn thật kỹ 4 biểu cảm của chú Thơm lần lượt phát sáng.</span><span><Icon name="hand"/> Chạm lại các hình theo đúng thứ tự vừa xuất hiện.</span><span><Icon name="layers"/> Mỗi vòng lại thêm một tín hiệu mới, thử thách trí nhớ của bạn hơn một chút.</span><span><Icon name="heart"/> Trả lời sai sẽ mất một mạng, nên nhớ tập trung nhé!</span></div><label className="new-game-select">Độ khó<select value={difficulty} onChange={e=>setDifficulty(e.target.value)}><option value="easy">Dễ · 10 tín hiệu · 3 mạng</option><option value="medium">Trung bình · 15 tín hiệu · 2 mạng</option><option value="hard">Khó · 20 tín hiệu · 1 mạng</option></select></label><p className="simon-response-note">Cứ từ từ nhớ nha, chú đợi được mà. Không giới hạn thời gian trả lời đâu!</p></Intro>;
 if(phase==='result')return <Frame game={GAME_META.simon} onHome={onHome} onReset={begin} onRestart={onRestart} stats={[{label:'Vòng hoàn thành',value:completedRounds},{label:'Mạng còn lại',value:lives},{label:'Mục tiêu',value:settings.target}]}><div className="simon-result">{won&&<div className="simon-finish-sequence" aria-hidden="true">{[1,2,3,4].map((i)=><img key={i} src={images[`simon-${i}`]||DEFAULT_IMAGE} alt="" style={{animationDelay:`${(i-1)*.12}s`}}/>)}</div>}<div className="simon-result-icon"><Icon name={won?'trophy':'brain'} size={42}/></div><h2>{won?'Xuất sắc! Bạn đã nhớ hết!':'Cố gắng thêm lần nữa nhé!'}</h2><p>Bạn đã hoàn thành {completedRounds}/{settings.target} vòng ở mức {difficultyName[difficulty]}.</p><button className="primary-button" onClick={begin}>Thêm ván nữa nha!</button></div></Frame>;
 return <Frame game={GAME_META.simon} onHome={onHome} onReset={begin} onRestart={onRestart} stats={[{label:'Vòng',value:`${round}/${settings.target}`},{label:'Mạng',value:'♥ '.repeat(lives).trim()||'0'},{label:'Đã nhớ',value:`${inputIndex}/${sequence.length}`}]} controls={<span className="level-chip">{difficultyName[difficulty]}</span>}>
  <div className={`simon-status ${phase}`} role="status"><b>{phase==='playback'?'Nhìn chú làm trước nha!':'Lặp lại tín hiệu'}</b><small>{phase==='playback'?'Chim cá xem thôi, chưa chạm nhé.':`Tín hiệu ${inputIndex+1} / ${sequence.length}`}</small></div>
  <div className="simon-progress" role="progressbar" aria-label="Số vòng hoàn thành" aria-valuenow={completedRounds} aria-valuemin={0} aria-valuemax={settings.target}><span style={{width:`${completedRounds/settings.target*100}%`}}/></div><div className="simon-life-feedback" aria-hidden="true">{Array.from({length:settings.lives},(_,i)=><span key={i} className={i>=lives?"lost":""}>♥</span>)}</div>
  <div className="simon-pad" aria-label="Bốn nút ghi nhớ">{[0,1,2,3].map(index=>{const src=images[`simon-${index+1}`]||DEFAULT_IMAGE;return <button key={index} type="button" className={`simon-pad-button simon-color-${index+1} ${active===index?'lit':''} ${wrong===index?'wrong':''}`} disabled={phase!=='input'} onClick={()=>press(index)} aria-label={`Biểu cảm ${index+1}`}><img className="simon-pad-image" src={src} alt="" draggable="false"/></button>;})}</div>
  <p className="simon-hint">{phase==='playback'?'Nhìn thật kỹ nhé, chú Thơm đang bật mí thứ tự đó!':'Tới chim cá nè! Chạm lại đúng thứ tự chú vừa làm nha.'}</p>
  {phase==='paused'&&<div className="overlay"><div className="result-card"><span className="result-emoji"><Icon name="save" size={36}/></span><h2>Chim cá còn một ván đang đợi nè!</h2><p>Chuỗi tín hiệu, vòng chơi và số mạng đã được lưu.</p><button className="primary-button" onClick={()=>setPhase(resumeRef.current)}>Chơi tiếp ván trước</button><button className="text-button" onClick={begin}>Chơi ván mới</button></div></div>}
 </Frame>;
}

export { SimonSaysGame };
