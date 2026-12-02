import {useCallback,useEffect,useRef,useState} from 'react';
import {PAGE_PATHS,parseLocation,gamePath,albumsPath,leaderboardPath} from './routeModel.js';
import {commitNavigation} from './historyController.js';

// Router owns browser history and mirrors the current URL into React state.
// onNavigate clears transient result/practice UI; it is also invoked on popstate.
export function useAppRouter({onNavigate}={}){
 const [location,setLocation]=useState(()=>parseLocation(window.location));
 const handlerRef=useRef(onNavigate);
 handlerRef.current=onNavigate;
 const sync=useCallback(()=>{
  setLocation(parseLocation(window.location));
  handlerRef.current?.();
 },[]);
 useEffect(()=>{
  window.addEventListener('popstate',sync);
  return ()=>window.removeEventListener('popstate',sync);
 },[sync]);
 const navigate=useCallback((path,{replace=false,scroll=false}={})=>{
  commitNavigation(window,path,{replace});
  sync();
  if(scroll)window.scrollTo?.(0,0);
 },[sync]);
 const goHome=useCallback((options)=>navigate(PAGE_PATHS.home,options),[navigate]);
 const goAlbums=useCallback((gameId='')=>navigate(albumsPath(typeof gameId==='string'?gameId:'')),[navigate]);
 const goCollection=useCallback(()=>navigate(PAGE_PATHS.collection),[navigate]);
 const goLeaderboard=useCallback((gameId='')=>navigate(leaderboardPath(typeof gameId==='string'?gameId:''),{scroll:true}),[navigate]);
 const goGame=useCallback(gameId=>navigate(gamePath(gameId)),[navigate]);
 return {...location,navigate,goHome,goAlbums,goCollection,goLeaderboard,goGame};
}
