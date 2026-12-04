import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/thomDiamondEngine.js',import.meta.url),'utf8');
const data=JSON.parse(readFileSync(new URL('../src/data/thomDiamondLevels.json',import.meta.url),'utf8'));
const body=source.replace(/^import levelData.*\r?\n/m,'').replace(/^export /gm,'');
const engine=new Function('levelData',body+'\nreturn {createLevelState,applyBooster,swapAndResolve,resolveBoard,comboBlast};')(data);
const board=()=>Array.from({length:49},(_,i)=>({speaker:0,dust:0,piece:{id:i+1,tile:`tile-${i}`,special:null,direction:null,prop:false,ice:0,lock:0}}));
const level={tileSet:Array.from({length:49},(_,i)=>`spawn-${i}`),activeTileCount:49,specialsEnabled:[],exitColumns:[2,3,4]};
const objective=(special)=>({type:'ACTIVATE_SPECIAL',special,current:0,target:100});
const state=(b,objectives=[])=>({board:b,objectives,score:0,movesLeft:20,phase:'playing',boosters:{hammer:2,swap:1}});
const current=(r,s)=>r.objectives.find(o=>o.special===s).current;
function seeded(run){const previous=Math.random;let seed=17022;Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);try{return run();}finally{Math.random=previous;}}

test('hammer cannot destroy any microphone or consume anything in all delivery levels',()=>seeded(()=>{
 for(const l of data.levels.filter(l=>l.props)){
  const before=engine.createLevelState(l),snapshot=structuredClone(before);
  for(const [i,c] of before.board.entries())if(c.piece?.prop){
   assert.equal(engine.applyBooster(before,'hammer',i,l),before,`level ${l.id}`);
   assert.deepEqual(before,snapshot);
  }
 }
}));

test('hammer below a microphone can still deliver it through its exit',()=>seeded(()=>{
 const b=board();b[37].piece={...b[37].piece,tile:null,prop:true};
 const result=engine.applyBooster(state(b,[{type:'DELIVER',target:1,current:0}]),'hammer',44,level);
 assert.equal(result.objectives[0].current,1);assert.equal(result.phase,'won');
 assert.equal(result.boosters.hammer,1);assert.equal(result.movesLeft,20);
 assert.equal(result.board.some(c=>c.piece?.prop),false);
}));

test('rainbow plus normal tile triggers a rocket and a downstream bomb exactly once',()=>seeded(()=>{
 const b=board();b[0].piece.special='rainbow';b[1].piece.tile='target';
 b[15].piece={...b[15].piece,tile:'target',special:'rocket',direction:'h'};
 b[20].piece.special='bomb';
 const result=engine.swapAndResolve(state(b,['RAINBOW','ROCKET','BOMB','ANY_SPECIAL','SPECIAL_COMBO'].map(objective)),0,1,level);
 assert.equal(result.ok,true);
 for(const type of ['RAINBOW','ROCKET','BOMB'])assert.equal(current(result.state,type),1);
 assert.equal(current(result.state,'ANY_SPECIAL'),3);assert.equal(current(result.state,'SPECIAL_COMBO'),0);
 const impact=result.summary.events.find(e=>e.type==='special');
 assert.equal(impact.combo,false);assert.ok(impact.indices.includes(27),'downstream bomb expands impact');
 const clear=result.summary.events.find(e=>e.type==='clear');
 assert.equal(clear.board[15].piece,null);assert.equal(clear.board[20].piece,null);
 assert.equal(result.state.movesLeft,19);
}));

test('rainbow plus plane targets the plane type regardless of argument order',()=>{
 const b=board();b[0].piece={...b[0].piece,special:'plane',tile:'plane-type'};
 b[1].piece={...b[1].piece,special:'rainbow',tile:'rainbow-base'};
 b[10].piece.tile='plane-type';b[11].piece.tile='rainbow-base';
 const a=[...engine.comboBlast(b,0,1,level)].sort((a,b)=>a-b);
 const reverse=[...engine.comboBlast(b,1,0,level)].sort((a,b)=>a-b);
 assert.deepEqual(a,reverse);assert.ok(a.includes(10));assert.ok(!a.includes(11));
});

test('rainbow plane swap works in either selection direction through public engine',()=>seeded(()=>{
 for(const [from,to] of [[0,1],[1,0]]){
  const b=board();b[0].piece={...b[0].piece,special:'rainbow',tile:'rainbow-base'};
  b[1].piece={...b[1].piece,special:'plane',tile:'plane-type'};
  b[10].piece.tile='plane-type';b[11].piece.tile='rainbow-base';
  const r=engine.swapAndResolve(state(b,[objective('SPECIAL_COMBO')]),from,to,level);
  const clear=r.summary.events.find(e=>e.type==='clear');
  assert.equal(clear.board[10].piece,null);assert.equal(clear.board[11].piece.tile,'rainbow-base');
  assert.equal(current(r.state,'SPECIAL_COMBO'),1);
 }
}));

test('a matched standalone rocket never completes the level 15 combo objective',()=>seeded(()=>{
 const b=board();for(const i of [21,22,23])b[i].piece.tile='match';b[22].piece.special='rocket';
 const combo=data.levels.find(l=>l.id===15).objectives.find(o=>o.special==='SPECIAL_COMBO');
 const result=engine.resolveBoard(b,[{...combo,current:0},objective('ROCKET')],level);
 assert.equal(current(result,'SPECIAL_COMBO'),0);assert.equal(current(result,'ROCKET'),1);
}));

test('two special sources count as one combo, not two',()=>seeded(()=>{
 const b=board();b[0].piece.special='rocket';b[1].piece.special='rocket';
 const result=engine.swapAndResolve(state(b,[objective('SPECIAL_COMBO'),objective('ROCKET')]),0,1,level);
 assert.equal(current(result.state,'SPECIAL_COMBO'),1);assert.equal(current(result.state,'ROCKET'),2);
 assert.equal(result.summary.events.find(e=>e.type==='special').combo,true);
}));

test('cyclic overlapping rocket blasts activate each special once',()=>seeded(()=>{
 const b=board();b[0].piece.special='rainbow';b[1].piece.tile='target';
 for(const i of [15,16])b[i].piece={...b[i].piece,special:'rocket',direction:'h',tile:'target'};
 const r=engine.swapAndResolve(state(b,[objective('ROCKET')]),0,1,level);
 assert.equal(current(r.state,'ROCKET'),2);assert.equal(r.summary.activated,3);
}));
