import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {getGameDefinition,createGameInstanceKey} from '../src/core/game-registry/registry.js';

const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('admin practice must authenticate before opening the isolated diamond run',()=>{
 const app=read('src/App.jsx');
 const entry=app.slice(app.indexOf('const openDiamondTest='),app.indexOf('const [selected'));
 assert.ok(entry.includes('await verifyAdmin()'));
 assert.ok(entry.indexOf('await verifyAdmin()')<entry.indexOf('setDiamondTest(true)'));
 assert.match(app,/<GameHost gameId=\{selected\} runKey=\{gameRunKey\} context=\{\{/);
 assert.match(app,/config,progress,gallery,sound,diamondTest/);
});

test('practice is registered and mounting changes component identity in both directions',()=>{
 assert.equal(getGameDefinition('thom-diamond')?.practiceMode,true);
 const normal=createGameInstanceKey('thom-diamond',3,{diamondTest:false});
 const practice=createGameInstanceKey('thom-diamond',3,{diamondTest:true});
 assert.notEqual(normal,practice,'entering or leaving practice must remount the game');
 assert.notEqual(practice,createGameInstanceKey('thom-diamond',4,{diamondTest:true}),'replay must remount');
 assert.equal(createGameInstanceKey('onet',3,{diamondTest:false}),createGameInstanceKey('onet',3,{diamondTest:true}),'unrelated games must not be remounted for practice state');
 const host=read('src/core/game-registry/GameHost.jsx');
 assert.match(host,/const instanceKey = createGameInstanceKey\(gameId, runKey, context\)/);
 assert.match(host,/props\.practice = isPractice/);
});

test('practice isolates progress and cannot persist boosters or achievements',()=>{
 const game=read('src/games/ThomDiamondGame.jsx');
 assert.match(game,/practice\?\{unlockedLevel:100,results:\{\}/);
 const win=game.slice(game.indexOf('const finishWin='),game.indexOf('// Invalid moves'));
 assert.ok(win.indexOf('if(practice)return;')>=0);
 assert.ok(win.indexOf('if(practice)return;')<win.indexOf('setProgress('));
 assert.ok(win.indexOf('if(practice)return;')<win.indexOf('onEvent?.'));
 for(const match of game.matchAll(/saveThomDiamondProgress\(next\)/g))assert.equal(game.slice(match.index-13,match.index),'if(!practice)');
 const host=read('src/core/game-registry/GameHost.jsx');
 assert.match(host,/props\.onShowRanking = isPractice \? null : onDiamondRanking/);
 for(const callback of ['onEvent','saveRecord','onResultReady']) {
  assert.match(host,new RegExp(`if \\(isPractice\\)[\\s\\S]*?props\\.${callback} = undefined`));
 }
});
