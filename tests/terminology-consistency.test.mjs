import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resultMetricUnit,normalizeLegacyScoreText,displayGameText} from '../src/displayTerminology.js';
import {rankUnit,localRankings} from '../src/gameRankings.js';

const source=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');

test('ranking totals use precise units without touching scoring values',()=>{
 for(const game of ['mole','onet','miner','puzzle','jigsaw','simon','thom-diamond'])assert.equal(rankUnit(game),'dép');
 assert.equal(rankUnit('mines'),'mức');
 assert.equal(rankUnit('reaction'),'chế độ');
 assert.equal(rankUnit('tic'),'thử thách');
 assert.equal(rankUnit('connect4'),'thử thách');
 const rows=[{game_id:'thom-diamond',player_id:'player-1',player_name:'Tester',variant:'level-1',metric_kind:'score',metric_value:1234,created_at:'2026-11-01',details:{won:true}}];
 assert.equal(localRankings('thom-diamond',rows,[],'player-1')[0].score,1234);
 assert.equal(rows[0].metric_value,1234);
});

test('result metrics distinguish puzzle steps, jigsaw actions and leaderboard dép',()=>{
 assert.equal(resultMetricUnit('puzzle','steps'),'bước');
 assert.equal(resultMetricUnit('jigsaw','steps'),'thao tác');
 assert.equal(resultMetricUnit('thom-diamond','score'),'dép');
 assert.equal(resultMetricUnit('simon','score'),'vòng');
 assert.equal(resultMetricUnit('mines','time'),'giây');
 assert.equal(resultMetricUnit('reaction','reaction'),'ms');
});

test('legacy text conversion never damages natural wording or game identifiers',()=>{
 assert.equal(normalizeLegacyScoreText('1.200 điểm'),'1.200 dép');
 assert.equal(normalizeLegacyScoreText('Tổng điểm: 1200'),'Tổng dép: 1200');
 assert.equal(normalizeLegacyScoreText('Đã qua thời điểm bắt UNO.'),'Đã qua thời điểm bắt UNO.');
 assert.equal(normalizeLegacyScoreText('Không đúng thời điểm.'),'Không đúng thời điểm.');
 assert.equal(displayGameText('Level 02 · Khó','puzzle'),'Màn 02 · Khó');
 assert.equal(displayGameText('Hoàn thành một Level Ghép Thơm Đi!','puzzle'),'Hoàn thành một màn Ghép Thơm Đi!');
 assert.equal(displayGameText('Level 5 · 2.400 điểm','onet'),'Màn 5 · 2.400 dép');
 assert.equal(displayGameText('Classic · 30 giây','mole'),'Cổ điển · 30 giây');
 assert.equal(displayGameText('Speed Up','mole'),'Tăng tốc');
 assert.equal(displayGameText('Bomb Challenge','mole'),'Thử thách bom');
 assert.equal(displayGameText('Đã qua thời điểm bắt UNO.','uno'),'Đã qua thời điểm bắt UNO.');
});

test('display labels align across HUD, results, rankings and game catalogue',()=>{
 assert.match(source('Leaderboard.jsx'),/resultMetricUnit\(result\.gameId,result\.metricKind,terminology\)/);
 assert.match(source('games/ThomDiamondGame.jsx'),/unit\('dep',terminology\)/);
 assert.match(source('games/ThomDiamondGame.jsx'),/dep\.charAt\(0\)/);
 assert.match(source('GameAlbumEditor.jsx'),/label\('gameAlbum',terminology\)/);
 assert.match(source('games/catalog.js'),/JGKiD UNO/);
 assert.doesNotMatch(source('games/catalog.js'),/JGKiD Uno/);
});
