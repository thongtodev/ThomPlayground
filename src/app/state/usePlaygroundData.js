import {useCallback,useEffect,useRef,useState} from 'react';
import {DEFAULT_IMAGE,loadAssets,loadGallery} from '../../assetStore.js';
import {DEFAULT_CONFIG,getProgress,reconcileProgress,loadGameConfig} from '../../gameFeatures.js';
import {migrateLocalLevelRecords} from '../../levelLabels.js';
import {getPersonalHistory} from '../../personalHistory.js';

// Historical key and record shape are kept intact for existing players.
const STORE='thom-mini-hub-v1';
const readStore=()=>{try{return JSON.parse(localStorage.getItem(STORE))||{};}catch{return {};}};
const writeStore=patch=>{const previous=readStore();localStorage.setItem(STORE,JSON.stringify({...previous,...patch}));};

export function usePlaygroundData(){
 const [images,setImages]=useState({});
 const [sound,setSound]=useState(()=>readStore().sound??false);
 const [records,setRecords]=useState(()=>readStore().records||{});
 const [config,setConfig]=useState(DEFAULT_CONFIG);
 const [configReady,setConfigReady]=useState(false);
 const [configError,setConfigError]=useState(false);
 const [gallery,setGallery]=useState([]);
 const [progress,setProgress]=useState(getProgress);
 const progressRef=useRef(progress);
 useEffect(()=>writeStore({sound}),[sound]);
 const refreshAssets=useCallback(async()=>{
  const [a,c,g]=await Promise.allSettled([loadAssets(),loadGameConfig(),loadGallery()]);
  if(a.status==='fulfilled')setImages(a.value);
  if(g.status==='fulfilled')setGallery(g.value);
  if(c.status==='fulfilled'){
   if(g.status==='fulfilled')migrateLocalLevelRecords({puzzle:c.value.puzzleAlbum,jigsaw:c.value.jigsawAlbum});
   const updated=reconcileProgress(progressRef.current,c.value,getPersonalHistory());
   const total=updated.metrics.onet_total||0;
   if(total)setRecords(existing=>{
    const next={...existing,onet:{label:total.toLocaleString('vi-VN')+' dép',value:total,kind:'score'}};
    writeStore({records:next});return next;
   });
   progressRef.current=updated;setProgress(updated);setConfig(c.value);setConfigReady(true);setConfigError(false);
  }else{setConfigReady(false);setConfigError(true);console.warn('Không thể tải trạng thái trò chơi.',c.reason);}
 },[]);
 useEffect(()=>{refreshAssets();},[refreshAssets]);
 useEffect(()=>{const link=document.querySelector('link[rel=icon]');if(link)link.href=images['icon-logo']||DEFAULT_IMAGE;},[images]);
 const saveRecord=useCallback((id,record)=>{
  setRecords(old=>{
   const current=old[id];
   const better=!current||(record.kind==='time'?record.value<current.value:record.kind==='steps'?record.value<current.value:record.value>current.value);
   const next=better?{...old,[id]:record}:old;
   writeStore({records:next});return next;
  });
 },[]);
 return {images,sound,setSound,records,config,configReady,configError,gallery,progress,setProgress,progressRef,refreshAssets,saveRecord};
}
