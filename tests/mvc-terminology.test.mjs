import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  DEFAULT_TERMINOLOGY,createTerminology,normalizeTerminologyOverrides,setTerminologyValue
} from '../src/mvc/terminology/model/terminologyModel.js';
import {
  unit,label,rankingUnit,resultUnit,rankingRule,stageLabel,variantLabel,
  displayGameText,normalizeLegacyScoreText,secondaryRankingLabel
} from '../src/mvc/terminology/controller/terminologyController.js';
const source=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');

test('MVC Model is one source of truth for every game score/rank/result unit',()=>{
  assert.equal(Object.keys(DEFAULT_TERMINOLOGY.games).length,13);
  for(const [id,game] of Object.entries(DEFAULT_TERMINOLOGY.games)){
    assert.equal(rankingUnit(id),unit(game.rankingUnit));
    for(const [kind,key] of Object.entries(game.resultUnits))assert.equal(resultUnit(id,kind),unit(key));
  }
  assert.equal(rankingUnit('puzzle'),'dép');
  assert.equal(resultUnit('puzzle','steps'),'bước');
  assert.equal(resultUnit('jigsaw','steps'),'thao tác');
  assert.equal(resultUnit('simon','score'),'vòng');
  assert.equal(resultUnit('reaction','reaction'),'ms');
  assert.equal(rankingUnit('piano'),'dép');
});

test('editing one model unit consistently updates rankings, game results, rules and historic scores',()=>{
  const model=createTerminology({units:{dep:'lá',step:'nước',action:'lượt'},labels:{ranking:'Bảng kỷ lục',stage:'Vòng'}});
  assert.equal(rankingUnit('mole',model),'lá');
  assert.equal(rankingUnit('simon',model),'lá');
  assert.equal(resultUnit('puzzle','steps',model),'nước');
  assert.equal(resultUnit('jigsaw','steps',model),'lượt');
  assert.equal(label('ranking',model),'Bảng kỷ lục');
  assert.equal(stageLabel(2,model,{padding:2}),'Vòng 02');
  assert.equal(variantLabel('miner','level-10',model),'Vòng 10');
  assert.equal(displayGameText('Level 04 · 2.400 điểm','puzzle',{model}),'Vòng 04 · 2.400 lá');
  assert.equal(displayGameText('Màn 04 · 2.400 dép','onet',{model}),'Vòng 04 · 2.400 lá');
  assert.match(rankingRule('puzzle',model),/100 lá, Khó 250 lá/);
  assert.equal(displayGameText('Classic · 300 dép','mole',{model}),'Cổ điển · 300 lá');
  assert.equal(secondaryRankingLabel('mines',21,model),'21 giây tổng');
  assert.equal(normalizeLegacyScoreText('thời điểm 1.200 điểm',model),'thời điểm 1.200 lá');
});

test('legacy text migrates in the view without changing stored IDs or normal words',()=>{
  const original={gameId:'puzzle',variant:'level-2',metricKind:'steps',metricValue:7,metricLabel:'7 bước',summary:'Đến thời điểm này có 1.200 điểm'};
  const snapshot=structuredClone(original);
  assert.equal(displayGameText(original.summary,original.gameId),'Đến thời điểm này có 1.200 dép');
  assert.equal(displayGameText('Classic · Speed Up · Bomb Challenge','mole'),'Cổ điển · Tăng tốc · Thử thách bom');
  assert.equal(displayGameText('Đã qua thời điểm bắt UNO.','uno'),'Đã qua thời điểm bắt UNO.');
  assert.deepEqual(original,snapshot);
});

test('Admin overrides have a known schema, no HTML, no prototype pollution and never change scoring IDs',()=>{
  assert.deepEqual(normalizeTerminologyOverrides({units:{dep:'  dép  '}}),{});
  assert.deepEqual(normalizeTerminologyOverrides({unknown:'value',games:{mole:{rankingUnit:'win'}},units:{dep:'đồng'}}),{units:{dep:'đồng'}});
  assert.throws(()=>normalizeTerminologyOverrides({units:{dep:'<script>hi</script>'}},{strict:true}),/không hợp lệ/);
  assert.throws(()=>normalizeTerminologyOverrides({units:{unknown:'hi'}},{strict:true}),/không hợp lệ/);
  assert.throws(()=>normalizeTerminologyOverrides({games:{mole:{rankingUnit:'win'}}},{strict:true}),/không hợp lệ/);
  assert.throws(()=>normalizeTerminologyOverrides(JSON.parse('{"__proto__":[] }'),{strict:true}),/không hợp lệ/);
  assert.deepEqual(setTerminologyValue({},'units','dep','lá'),{units:{dep:'lá'}});
  assert.equal(createTerminology({units:{dep:'lá'}}).games.mole.rankingUnit,'dep');
});

test('Admin is connected end-to-end with versioned Supabase constraint migration',()=>{
  assert.match(source('src/Admin.jsx'),/TerminologyAdmin value=\{config\.terminology\}/);
  assert.match(source('src/Admin.jsx'),/saveGameSetting\('terminology',next\)/);
  assert.match(source('src/App.jsx'),/TerminologyProvider overrides=\{config\.terminology\}/);
  assert.match(source('src/services/gameConfigService.js'),/terminology:normalizeTerminologyOverrides\(c\?\.terminology\|\|\{\}\)/);
  assert.match(source('migrations/1.70.15.sql'),/'terminology'/);
  assert.match(source('supabase.sql'),/'terminology'/);
  assert.match(source('src/Leaderboard.jsx'),/resultMetricUnit\(result\.gameId,result\.metricKind,terminology\)/);
  assert.match(source('src/RankedBoard.jsx'),/rankingUnit\(game,terminology\)/);
});
