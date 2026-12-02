import {randomId as defaultRandomId} from '../uuid.js';
export const PLAYER_NAME_KEY='thom-player-name-v1';
export const PLAYER_RECORDS_KEY='thom-personal-records-v1';
export const PLAYER_ID_KEY='thom-player-id-v1';

/** Browser identity and personal bests share an injectable storage port. */
export function createPlayerRecordsRepository({storage=()=>globalThis.localStorage,randomId=defaultRandomId,now=()=>new Date() }={}){
  const readJson=(key,fallback)=>{try{return JSON.parse(storage()?.getItem(key))||fallback;}catch{return fallback;}};
  const getPlayerName=()=>{try{return storage()?.getItem(PLAYER_NAME_KEY)||'';}catch{return '';}};
  const setPlayerName=value=>{
    const clean=String(value||'').replace(/[<>\u0000-\u001f]/g,'').trim().slice(0,24);
    try{storage()?.setItem(PLAYER_NAME_KEY,clean);}catch{}
    return clean;
  };
  const isLowerBetter=kind=>['time','steps','reaction'].includes(kind);
  const isBetter=(kind,next,current)=>current==null||(isLowerBetter(kind)?Number(next)<Number(current):Number(next)>Number(current));
  function savePersonalBest(entry){
    const all=readJson(PLAYER_RECORDS_KEY,{});
    const layoutKey=entry.gameId==='jigsaw'&&entry.details?.layout==='board'?':board':'';
    const key=`${entry.gameId}:${entry.variant||'default'}`+layoutKey;
    const previous=all[key];
    if(isBetter(entry.metricKind,entry.metricValue,previous?.metricValue)){
      all[key]={gameId:entry.gameId,variant:entry.variant||'default',variantLabel:entry.variantLabel||'Mặc định',metricKind:entry.metricKind,
        metricValue:Number(entry.metricValue),metricLabel:entry.metricLabel,details:entry.details,achievedAt:now().toISOString()};
      try{storage()?.setItem(PLAYER_RECORDS_KEY,JSON.stringify(all));}catch{}
    }
    return all[key]||null;
  }
  const getPersonalBests=gameId=>Object.values(readJson(PLAYER_RECORDS_KEY,{})).filter(item=>!gameId||item.gameId===gameId);
  function getPlayerId(){
    let id=storage().getItem(PLAYER_ID_KEY);
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id||'')){
      id=randomId();storage().setItem(PLAYER_ID_KEY,id);
    }
    return id;
  }
  return {getPlayerName,setPlayerName,savePersonalBest,getPersonalBests,getPlayerId};
}
