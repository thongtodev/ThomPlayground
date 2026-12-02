import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {GAMES} from '../src/games/catalog.js';
import {getGameDefinition,hasGame,supportsNextLevel,validateGameRegistry} from '../src/core/game-registry/registry.js';
import {GAME_EVENT_DEFINITIONS,GAME_EVENT_VERSION,parseGameEvent,validateGameEvent,getResultMode} from '../src/core/events/eventContracts.js';
import {applyEventMetrics} from '../src/core/events/metricReducers.js';

const gameIds = GAMES.map(g=>g.id);
const fresh=()=>({metrics:{},puzzleCollection:{},jigsawCollection:{}});

test('registry is unique, complete, and every Vite game module exists',()=>{
 assert.equal(gameIds.length,13);
 assert.deepEqual(validateGameRegistry().errors,[]);
 for (const game of GAMES){
  assert.equal(hasGame(game.id),true);
  assert.equal(getGameDefinition(game.id),game);
  const file=new URL(`../src/games/${game.entry}.jsx`,import.meta.url);
  assert.equal(existsSync(file),true,`${game.id} must have a module`);
  const source=readFileSync(file,'utf8');
  assert.match(source,new RegExp(`(?:function|export (?:default )?function) ${game.entry}\\(`));
  assert.equal(supportsNextLevel(game.id),game.nextLevel===true);
 }
 assert.equal(getGameDefinition('unknown'),null);
 assert.equal(hasGame('unknown'),false);
});

test('registry rejects duplicated game identifiers, invalid modules and bindings',()=>{
 assert.ok(validateGameRegistry([...GAMES,GAMES[0]]).errors.some(e=>e.includes('trùng')));
 assert.ok(validateGameRegistry([{id:'abc',name:'ABC',entry:'../bad',bindings:{assets:{from:'network',key:'foo'}}}]).errors.length>=2);
});

test('app mounts a single GameHost and Vite discovers the entry modules dynamically',()=>{
 const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
 const host=readFileSync(new URL('../src/core/game-registry/GameHost.jsx',import.meta.url),'utf8');
 assert.match(app,/<GameHost gameId=\{selected\}/);
 assert.doesNotMatch(app,/selected==='(?:mines|mole|tic|reaction|puzzle|onet|connect4|simon|jigsaw|miner|uno|thom-diamond)'&&<\w+Game/);
 assert.match(host,/import\.meta\.glob\('\.\.\/\.\.\/games\/\*Game\.jsx'\)/);
 for(const key of ['appearance','album','puzzleProgress','jigsawProgress','assets','adminCrops']){
  assert.ok(GAMES.some(g=>Object.hasOwn(g.bindings||{},key)),`binding ${key}`);
 }
 assert.match(host,/postResultActionsRef:shared\.postResultActionsRef/);
 assert.match(host,/onRestart:shared\.onRestart/);
 assert.match(host,/definition\.practiceMode/);
});

test('all registered events belong to an existing game',()=>{
 assert.equal(GAME_EVENT_VERSION,1);
 for(const [type,definition] of Object.entries(GAME_EVENT_DEFINITIONS)){
  assert.ok(hasGame(definition.gameId),`${type} must reference a registered game`);
  const payload=Object.fromEntries((definition.required??[]).map(key=>[key,key==='won'?true:key==='imageId'?'image-01':1]));
  if(type==='tic_finish'||type==='connect4_finish')payload.mode='ai';
  if(type==='simon_finish')payload.difficulty='easy';
  const value={type,...payload};
  assert.deepEqual(validateGameEvent(value).errors,[],type);
  assert.equal(parseGameEvent(value).event,value,'parser must not rewrite event data');
 }
});

test('contract rejects unknown type, missing required fields and cross-game result injection',()=>{
 assert.equal(parseGameEvent({type:'new_unknown_event'}).ok,false);
 assert.equal(parseGameEvent({type:'onet_win',score:2600}).ok,false);
 assert.equal(parseGameEvent({type:'uno_win',completed:'mines'}).ok,false);
 const good={type:'mines_win',level:'easy',completed:'mines',result:{gameId:'mines',metricKind:'time',metricValue:15,variant:'easy',eligible:true}};
 assert.equal(parseGameEvent(good).ok,true);
 assert.equal(parseGameEvent({...good,result:{...good.result,gameId:'mole'}}).ok,false);
 assert.equal(parseGameEvent({...good,result:{...good.result,metricValue:NaN}}).ok,false);
});

test('central result policy preserves photo-review and miner reward flows',()=>{
 for(const type of ['puzzle_level_win','onet_win','jigsaw_level_win','thom_diamond_level_win'])assert.equal(getResultMode({type}),'deferred');
 assert.equal(getResultMode({type:'miner_finish',won:true}),'deferred');
 assert.equal(getResultMode({type:'miner_finish',won:false}),'immediate');
 assert.equal(getResultMode({type:'mole_finish'}),'immediate');
 assert.deepEqual(GAMES.filter(g=>g.nextLevel).map(g=>g.id),['puzzle','onet','jigsaw','miner']);
});

test('metric reducers preserve wins, streak, speed, stars and score without storage side effects',()=>{
 let progress=fresh();
 const events=[
  {type:'mines_win',level:'hard'},
  {type:'mole_finish',score:300},{type:'mole_finish',score:120},
  {type:'tic_finish',mode:'ai',won:true},{type:'tic_finish',mode:'ai',won:true},
  {type:'reaction_finish',best:199},
  {type:'onet_win',level:10,score:3000,total:9000,noHint:true,collected:3},
  {type:'miner_finish',won:true,level:10,stars:3},
  {type:'connect4_finish',mode:'ai',won:true},
  {type:'simon_finish',won:true,difficulty:'hard',score:20},
  {type:'thom_diamond_level_win',levelCount:8,perfectCount:4},
  {type:'uno_win'},
 ];
 for(const event of events)progress=applyEventMetrics(progress,event);
 const m=progress.metrics;
 assert.equal(m.mines_wins,1);assert.equal(m.mines_hard_wins,1);
 assert.equal(m.mole_best,300);assert.equal(m.tic_ai_wins,2);assert.equal(m.tic_streak,2);
 assert.equal(m.reaction_under_200,1);assert.equal(m.reaction_under_300,1);
 assert.equal(m.onet_wins,1);assert.equal(m.onet_level_10,1);assert.equal(m.onet_best,3000);assert.equal(m.onet_total,9000);
 assert.equal(m.miner_wins,1);assert.equal(m.miner_level_10,1);assert.equal(m.miner_three_stars,1);
 assert.equal(m.connect4_wins,1);assert.equal(m.connect4_ai_wins,1);
 assert.equal(m.simon_wins,1);assert.equal(m.simon_hard_wins,1);
 assert.equal(m.diamond_levels,8);assert.equal(m.diamond_perfect,4);
 applyEventMetrics(progress,{type:'tic_finish',mode:'ai',won:false});
 assert.equal(progress.metrics._tic_current_streak,0);
 applyEventMetrics(progress,{type:'reaction_finish',best:NaN});
 assert.equal(progress.metrics.reaction_under_200,1);
});
