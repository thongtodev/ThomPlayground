import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {GAMES} from '../src/games/catalog.js';
import {PAGE_PATHS,parseLocation,gamePath,albumsPath,leaderboardPath} from '../src/app/router/routeModel.js';
import {commitNavigation} from '../src/app/router/historyController.js';

const loc=value=>new URL(value,'https://playground.example');
const source=path=>readFileSync(new URL(`../src/${path}`,import.meta.url),'utf8');

test('all registered games have a single direct URL and correctly reload without saved selection',()=>{
 assert.equal(GAMES.length,14);
 for(const game of GAMES){
  assert.equal(gamePath(game.id),`/games/${encodeURIComponent(game.id)}`);
  assert.deepEqual(parseLocation(loc(gamePath(game.id))),{route:'home',selected:game.id,albumTarget:''});
  assert.deepEqual(parseLocation(loc(`${gamePath(game.id)}/`)),{route:'home',selected:game.id,albumTarget:''});
 }
 assert.throws(()=>gamePath('unregistered-game'),/Registry/);
});

test('static pages, album anchors and leaderboard filters are URL-driven',()=>{
 for(const [route,path] of Object.entries(PAGE_PATHS)){
  assert.deepEqual(parseLocation(loc(path)),{route,selected:null,albumTarget:''});
 }
 assert.equal(albumsPath('thom-diamond'),'/albums#thom-diamond');
 assert.equal(parseLocation(loc(albumsPath('jigsaw'))).albumTarget,'jigsaw');
 assert.equal(leaderboardPath('onet'),'/leaderboard?game=onet');
 assert.deepEqual(parseLocation(loc(leaderboardPath('onet'))),{route:'leaderboard',selected:null,albumTarget:''});
 assert.equal(parseLocation(loc('/albums#foo%20bar')).albumTarget,'foo bar');
});

test('unknown or malformed game URLs fail closed without crashing the home screen',()=>{
 for(const path of ['/games/does-not-exist','/games/%F0%ZZ','/games/..%2Fadmin','/forgotten']){
  assert.deepEqual(parseLocation(loc(path)),{route:'home',selected:null,albumTarget:''});
 }
 assert.deepEqual(parseLocation(loc('/albums#%ZZ')),{route:'albums',selected:null,albumTarget:''});
});

test('Back/Forward is the sole owner of navigation and clears transient game state',()=>{
 const app=source('App.jsx');
 const router=source('app/router/useAppRouter.js');
 const session=source('app/state/useGameSessionController.js');
 assert.match(router,/window\.addEventListener\('popstate',sync\)/);
 assert.match(router,/window\.removeEventListener\('popstate',sync\)/);
 assert.match(router,/setLocation\(parseLocation\(window\.location\)\)/);
 assert.match(router,/handlerRef\.current\?\.\(\)/);
 assert.match(app,/sessionResetRef\.current=session\.resetNavigation/);
 assert.match(session,/setDiamondTest\(false\);setGameResult\(null\);setPendingGameResult\(null\)/);
 assert.match(session,/setPostResultPrompt\(null\);postResultActionsRef\.current=null/);
 assert.doesNotMatch(app,/window\.history\.|window\.addEventListener\('popstate'/);
 assert.doesNotMatch(app,/const \[selected,setSelected\]|const \[route,setRoute\]/);
});

test('hidden games use replace navigation, practice requires Admin verification and resets result state',()=>{
 const app=source('App.jsx');
 const router=source('app/router/useAppRouter.js');
 const session=source('app/state/useGameSessionController.js');
 const host=source('core/game-registry/GameHost.jsx');
 assert.match(app,/config\.gameAvailability\?\.\[selected\]===false\)router\.goHome\(\{replace:true\}\)/);
 assert.match(source('app/router/historyController.js'),/replace\?'replaceState':'pushState'/);
 assert.ok(app.indexOf('await verifyAdmin()')<app.indexOf('router.goGame(\'thom-diamond\')'));
 assert.ok(app.indexOf('router.goGame(\'thom-diamond\')')<app.indexOf('setDiamondTest(true)'));
 assert.match(session,/const restartGame=useCallback/);
 assert.match(host,/if \(isPractice\) \{/);
 for(const callback of ['onEvent','saveRecord','onResultReady'])assert.match(host,new RegExp(`props\\.${callback} = undefined`));
});

test('old saved records and progress remain on their original keys and only the data hook reads browser storage',()=>{
 const app=source('App.jsx');
 const data=source('app/state/usePlaygroundData.js');
 const events=source('app/state/useGameEvents.js');
 assert.match(data,/const STORE='thom-mini-hub-v1'/);
 assert.match(data,/getProgress/);
 assert.match(data,/migrateLocalLevelRecords/);
 assert.match(data,/reconcileProgress/);
 assert.match(events,/parseGameEvent/);
 assert.match(events,/trackEvent\(progressRef\.current,event,config\.rewards,visibleGameIds\)/);
 assert.doesNotMatch(app,/localStorage\.|sessionStorage\./);
});

test('history adapter pushes once, preserves query/hash and replaces hidden game URLs',()=>{
 const entries=['/'];let index=0;const updates=[];
 const browser={location:loc('/')};
 const update=(kind,path)=>{
  updates.push(kind);
  if(kind==='replace')entries[index]=path;
  else{entries.splice(index+1);entries.push(path);index+=1;}
  browser.location=loc(path);
 };
 browser.history={pushState:(_state,_unused,path)=>update('push',path),replaceState:(_state,_unused,path)=>update('replace',path)};
 assert.deepEqual(commitNavigation(browser,gamePath('puzzle')),{route:'home',selected:'puzzle',albumTarget:''});
 assert.deepEqual(commitNavigation(browser,gamePath('puzzle')),{route:'home',selected:'puzzle',albumTarget:''});
 assert.equal(updates.length,1,'same URL must not create duplicate history entries');
 commitNavigation(browser,albumsPath('puzzle'));
 assert.equal(browser.location.hash,'#puzzle');
 commitNavigation(browser,leaderboardPath('puzzle'));
 assert.equal(browser.location.search,'?game=puzzle');
 assert.equal(entries.length,4);
 commitNavigation(browser,PAGE_PATHS.home,{replace:true});
 assert.equal(updates.at(-1),'replace');
 assert.equal(entries.length,4);
 index-=1;browser.location=loc(entries[index]);
 assert.deepEqual(parseLocation(browser.location),{route:'albums',selected:null,albumTarget:'puzzle'});
});
