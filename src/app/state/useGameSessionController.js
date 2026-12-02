import {useCallback,useEffect,useRef,useState} from 'react';
import {useResultDelay} from '../../effects/GameEffects.jsx';
import {isNewRecord} from '../../effects/effectRules.js';
import {getGameResultDelay,supportsNextLevel} from '../../core/game-registry/registry.js';
import {getResultMode} from '../../core/events/eventContracts.js';
import {getPersonalBests,savePersonalBest,savePersonalRun} from '../../leaderboards.js';

// Transient session/UI state: no storage writes except completed game results.
// Navigation resets dialogs and practice mode, but never destroys saved progress.
export function useGameSessionController({route,selected}){
 const [diamondTest,setDiamondTest]=useState(false);
 const [gameRunKey,setGameRunKey]=useState(0);
 const [unlockToast,setUnlockToast]=useState([]);
 const [gameResult,setGameResult]=useState(null);
 const [pendingGameResult,setPendingGameResult]=useState(null);
 const [postResultPrompt,setPostResultPrompt]=useState(null);
 const postResultActionsRef=useRef(null);
 const visibleGameResult=useResultDelay(gameResult);
 const resetNavigation=useCallback(()=>{
  setDiamondTest(false);setGameResult(null);setPendingGameResult(null);
  setPostResultPrompt(null);postResultActionsRef.current=null;
 },[]);
 const acceptEventResult=useCallback(event=>{
  if(!event.result)return;
  savePersonalRun(event.result);
  const previousBest=getPersonalBests(event.result.gameId).find(x=>x.variant===(event.result.variant||'default'));
  const personalBest=event.result.eligible?savePersonalBest(event.result):null;
  const result={...event.result,personalBest,isNewBest:isNewRecord(event.result,previousBest)};
  if(getResultMode(event)==='deferred'){
   setPendingGameResult(event.rewardPhoto?{...result,rewardPhoto:event.rewardPhoto}:result);
  }else{setPendingGameResult(null);setGameResult(result);}
 },[]);
 useEffect(()=>{
  const delay=getGameResultDelay(selected);
  if(!delay||route!=='home'||pendingGameResult?.gameId!==selected)return;
  const timer=setTimeout(()=>{setGameResult(pendingGameResult);setPendingGameResult(null);},delay);
  return ()=>clearTimeout(timer);
 },[pendingGameResult,selected,route]);
 const showPendingGameResult=useCallback(fallbackResult=>{
  const result=pendingGameResult||fallbackResult;
  if(result){
   if(!pendingGameResult&&fallbackResult){
    savePersonalRun(fallbackResult);
    const personalBest=fallbackResult.eligible?savePersonalBest(fallbackResult):null;
    setGameResult({...fallbackResult,personalBest});
   }else setGameResult(result);
  }
  setPendingGameResult(null);
 },[pendingGameResult]);
 const runAgain=useCallback(reset=>{setGameResult(null);setUnlockToast([]);if(typeof reset==='function')reset();},[]);
 const restartGame=useCallback(()=>{
  const id=gameResult?.gameId;
  setGameResult(null);setPostResultPrompt(null);postResultActionsRef.current=null;setUnlockToast([]);
  if(id)setGameRunKey(v=>v+1);
 },[gameResult]);
 const closeLeaderboardResult=useCallback(()=>{
  const result=gameResult;setGameResult(null);
  if(result&&supportsNextLevel(result.gameId)){
   setPostResultPrompt({gameId:result.gameId,gameName:result.gameName,message:postResultActionsRef.current?.message,nextLabel:postResultActionsRef.current?.nextLabel||'Chơi màn tiếp theo'});
  }else setPostResultPrompt(null);
 },[gameResult]);
 const choosePostResultAction=useCallback((action,onHome)=>{
  const actions=postResultActionsRef.current;
  setPostResultPrompt(null);
  if(action==='next'&&typeof actions?.next==='function')actions.next();
  else if(action==='choose'&&typeof actions?.choose==='function')actions.choose();
  else if(action==='home')onHome();
 },[]);
 return {diamondTest,setDiamondTest,gameRunKey,unlockToast,setUnlockToast,gameResult,setGameResult,
  pendingGameResult,postResultPrompt,postResultActionsRef,visibleGameResult,
  resetNavigation,acceptEventResult,showPendingGameResult,runAgain,restartGame,closeLeaderboardResult,choosePostResultAction};
}
