import {GAMES} from '../../games/catalog.js';

// URL routes are the source of truth. Neither a selected game nor a page is
// persisted separately in localStorage, which would break browser Back/Forward.
export const PAGE_PATHS=Object.freeze({home:'/',admin:'/admin',albums:'/albums',collection:'/collection',leaderboard:'/leaderboard'});
const pageByPath=new Map(Object.entries(PAGE_PATHS).map(([page,path])=>[path,page]));
const decode=value=>{try{return decodeURIComponent(value);}catch{return null;}};
const allowedGameIds=new Set(GAMES.map(game=>game.id));

export function parseLocation(location){
 const pathname=location?.pathname||'/';
 const match=/^\/games\/([^/]+)\/?$/.exec(pathname);
 const gameId=match?decode(match[1]):null;
 const selected=gameId&&allowedGameIds.has(gameId)?gameId:null;
 const route=selected?'home':pageByPath.get(pathname)||'home';
 const albumTarget=route==='albums'?decode((location?.hash||'').replace(/^#/,''))||'':'';
 return {route,selected,albumTarget};
}

export const gamePath=gameId=>{
 if(!allowedGameIds.has(gameId))throw new Error(`Game Registry chưa đăng ký: ${gameId}`);
 return `/games/${encodeURIComponent(gameId)}`;
};
export const albumsPath=(gameId='')=>PAGE_PATHS.albums+(gameId?'#'+encodeURIComponent(gameId):'');
export const leaderboardPath=(gameId='')=>PAGE_PATHS.leaderboard+(gameId?'?game='+encodeURIComponent(gameId):'');
