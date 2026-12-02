import test from 'node:test';
import assert from 'node:assert/strict';
import { readFeatureSource as readFileSync } from './sourceHelpers.mjs';
const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const session=readFileSync(new URL('../src/app/state/useGameSessionController.js',import.meta.url),'utf8');
const newer=readFileSync(new URL('../src/NewGames.jsx',import.meta.url),'utf8');
const onet=readFileSync(new URL('../src/OnetGame.jsx',import.meta.url),'utf8');
test('global replay clears result and achievement notifications before resetting the game',()=>{
 assert.match(session,/const runAgain=useCallback\(reset=>\{setGameResult\(null\);setUnlockToast\(\[\]\);if\(typeof reset==='function'\)reset\(\);\},\[\]\)/);
 assert.match(session,/const restartGame=useCallback\(\(\)=>\{[\s\S]*?const id=gameResult\?\.gameId;[\s\S]*?setGameResult\(null\);[\s\S]*?setUnlockToast\(\[\]\);/);
});
test('all legacy game bottom replay buttons use the shared handler',()=>{
 assert.match(app,/function GameFrame\(\{game,onHome,onReset,onRestart/);
 assert.match(app,/onClick=\{\(\)=>onRestart\?onRestart\(onReset\):onReset\?\.\(\)\}/);
 assert.match(app, /onRestart:runAgain/);
 const host=readFileSync(new URL('../src/core/game-registry/GameHost.jsx',import.meta.url),'utf8');
 assert.match(host,/onRestart:shared\.onRestart/);
 assert.match(host,/<Component key=\{instanceKey\}/);
});
test('new-game Frame replay buttons use the shared handler',()=>{
 assert.match(newer,/function Frame\(\{game,onHome,onReset,onRestart/);
 assert.match(newer,/onClick=\{\(\)=>onRestart\?onRestart\(onReset\):onReset\?\.\(\)\}/);
 assert.match(newer,/onHome=\{onHome\} onReset=\{reset\} onRestart=\{onRestart\}/);
});
test('Onet bottom replay clears notifications and restarts the current level',()=>{
 assert.match(onet,/onClick=\{\(\)=>onRestart\?onRestart\(\(\)=>start\(level\)\):start\(level\)\}/);
});
