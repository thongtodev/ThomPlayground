import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createSupabaseRestClient,normalizeSupabaseUrl} from '../src/infrastructure/supabase/restClient.js';
import {createAdminAuthService,ADMIN_SESSION_KEY} from '../src/services/adminAuthService.js';
import {createSettingsRepository,GAME_SETTINGS_STORAGE_KEY} from '../src/repositories/settingsRepository.js';
import {createLeaderboardRepository,LOCAL_BOARD_KEY} from '../src/repositories/leaderboardRepository.js';
import {createPlayerRecordsRepository,PLAYER_NAME_KEY,PLAYER_RECORDS_KEY,PLAYER_ID_KEY} from '../src/repositories/playerRecordsRepository.js';
import {createLeaderboardService} from '../src/services/leaderboardService.js';

const storage = initial => {
  const map = new Map(Object.entries(initial || {}));
  return {
    getItem:k=>map.get(k)??null,
    setItem:(k,v)=>map.set(k,String(v)),
    removeItem:k=>map.delete(k),
    snapshot:()=>Object.fromEntries(map),
  };
};
const id='00000000-0000-4000-8000-000000000001';

// Network is mocked; production endpoints and JSON formats are asserted exactly.
test('HTTP adapter preserves Supabase headers, JSON/plain responses, 204, errors and storage URLs',async()=>{
  const calls=[];
  const responses=[
    {ok:true,status:200,text:async()=>'{"ok":true}'},
    {ok:true,status:204},
    {ok:true,status:200,text:async()=> 'plain'},
    {ok:false,status:401,text:async()=>'{"message":"denied"}'},
    {ok:true,blob:async()=>new Blob(['image'])},
  ];
  const api=createSupabaseRestClient({url:'https://example.supabase.co/rest/v1/',anonKey:'anon',fetchImpl:async(...args)=>{calls.push(args);return responses.shift();}});
  assert.equal(normalizeSupabaseUrl(' https://example.supabase.co/auth/v1/ '),'https://example.supabase.co');
  assert.deepEqual(await api.request('/rest/v1/game_settings?select=key,value'),{ok:true});
  assert.equal(await api.request('/rest/v1/game_settings',{method:'DELETE',token:'admin'}),null);
  assert.equal(await api.request('/rest/v1/rpc/a'), 'plain');
  await assert.rejects(()=>api.request('/rest/v1/rpc/a'),/denied/);
  const blob=await api.downloadStorageFile('a b/f.webp','admin');
  assert.equal(await blob.text(),'image');
  assert.equal(calls[0][0],'https://example.supabase.co/rest/v1/game_settings?select=key,value');
  assert.equal(calls[0][1].headers.Authorization,'Bearer anon');
  assert.equal(calls[1][1].headers.Authorization,'Bearer admin');
  assert.equal(calls[4][0],'https://example.supabase.co/storage/v1/object/authenticated/game-images/a%20b/f.webp');
});

test('Admin authentication keeps token key and checks permissions before persisting',async()=>{
  const cache=storage();
  const calls=[];
  const request=async(path,opts)=>{
    calls.push([path,opts]);
    return path.includes('token?')?{access_token:'secret',expires_in:3600,user:{email:'admin@game.test'}}:true;
  };
  const auth=createAdminAuthService({request,storage:()=>cache,now:()=>100000});
  assert.equal(auth.validSession(),null);
  const session=await auth.signIn('admin@game.test','pw');
  assert.equal(session.expires_at,3700000);
  assert.equal(JSON.parse(cache.getItem(ADMIN_SESSION_KEY)).access_token,'secret');
  assert.equal(await auth.verifyAdmin(),true);
  assert.equal(calls[1][0],'/rest/v1/rpc/is_game_admin');
  assert.equal(calls[1][1].token,'secret');
  auth.signOut();
  assert.equal(auth.getSession(),null);
  const rejected=createAdminAuthService({request:async path=>path.includes('token?')?{access_token:'x',expires_in:100,user:{}}:false,storage:()=>cache,now:()=>0});
  await assert.rejects(()=>rejected.signIn('no','pw'),/không có quyền/);
  assert.equal(cache.getItem(ADMIN_SESSION_KEY),null);
});

test('settings repository preserves remote query, upsert and local storage key',async()=>{
  const requests=[];
  const remote=createSettingsRepository({cloud:true,request:async(...args)=>{requests.push(args);return args[0].includes('select=')?[{key:'terminology',value:{units:{dep:'lá'}}}]:null;},validSession:()=>({access_token:'jwt'})});
  assert.deepEqual(await remote.readSettings(),{terminology:{units:{dep:'lá'}}});
  await remote.writeSetting('terminology',{units:{dep:'dép'}});
  assert.deepEqual(JSON.parse(requests[1][1].body),{key:'terminology',value:{units:{dep:'dép'}}});
  assert.equal(requests[1][1].token,'jwt');
  const denied=createSettingsRepository({cloud:true,request:()=>{throw new Error('network must not be called');},validSession:()=>null});
  await assert.rejects(()=>denied.writeSetting('radio',{}),/Phiên đăng nhập/);
  const cache=storage({[GAME_SETTINGS_STORAGE_KEY]:JSON.stringify({radio:{a:1}})});
  const local=createSettingsRepository({cloud:false,storage:()=>cache,dev:true});
  assert.deepEqual(await local.readSettings(),{radio:{a:1}});
  await local.writeSetting('terminology',{units:{dep:'lá'}});
  assert.deepEqual(JSON.parse(cache.getItem(GAME_SETTINGS_STORAGE_KEY)),{radio:{a:1},terminology:{units:{dep:'lá'}}});
  const pub=createSettingsRepository({cloud:false,dev:false,storage:()=>cache});
  await assert.rejects(()=>pub.writeSetting('radio',{}),/Supabase/);
});

test('player records maintain local IDs, best-only behavior, layouts and name cleaning',()=>{
  const cache=storage();
  const players=createPlayerRecordsRepository({storage:()=>cache,randomId:()=>id,now:()=>new Date('2026-11-16T00:00:00.000Z')});
  assert.equal(players.getPlayerId(),id);
  assert.equal(cache.getItem(PLAYER_ID_KEY),id);
  assert.equal(players.setPlayerName(' <A> Nam '),'A Nam');
  assert.equal(cache.getItem(PLAYER_NAME_KEY),'A Nam');
  players.savePersonalBest({gameId:'puzzle',variant:'easy',metricKind:'steps',metricValue:12});
  players.savePersonalBest({gameId:'puzzle',variant:'easy',metricKind:'steps',metricValue:20});
  assert.equal(players.getPersonalBests('puzzle')[0].metricValue,12);
  players.savePersonalBest({gameId:'jigsaw',variant:'img',metricKind:'steps',metricValue:14,details:{layout:'board'}});
  players.savePersonalBest({gameId:'jigsaw',variant:'img',metricKind:'steps',metricValue:9,details:{layout:'tray'}});
  assert.equal(Object.keys(JSON.parse(cache.getItem(PLAYER_RECORDS_KEY))).length,3);
});

test('leaderboard service validates input and repository preserves local rankings',async()=>{
  const cache=storage();
  const players=createPlayerRecordsRepository({storage:()=>cache,randomId:()=>id});
  const repo=createLeaderboardRepository({cloud:false,dev:true,storage:()=>cache,randomId:()=>id,now:()=>new Date('2026-11-16T00:00:00Z')});
  const service=createLeaderboardService({repository:repo,players});
  await assert.rejects(()=>service.submitLeaderboardEntry({gameId:'mole',metricKind:'score',metricValue:300},'a'),/Tên cần/);
  await assert.rejects(()=>service.submitLeaderboardEntry({gameId:'mole',metricKind:'invalid',metricValue:300},'Nam'),/Kiểu thành tích/);
  await assert.rejects(()=>service.submitLeaderboardEntry({gameId:'mole',metricKind:'score',metricValue:Infinity},'Nam'),/Thành tích/);
  const payload=await service.submitLeaderboardEntry({gameId:'mole',variant:'classic-30',metricKind:'score',metricValue:300,metricLabel:'300 dép'},'Nam');
  assert.equal(payload.player_id,id);
  assert.equal(payload.metric_value,300);
  assert.equal(payload.metric_label,'300 dép');
  const rows=JSON.parse(cache.getItem(LOCAL_BOARD_KEY));
  assert.equal(rows.length,1);
  assert.equal(rows[0].created_at,'2026-11-16T00:00:00.000Z');
  assert.equal((await service.loadGameRankings('mole')).length,1);
  const pubRepo=createLeaderboardRepository({cloud:false,dev:false,storage:()=>cache,randomId:()=>id});
  await assert.rejects(()=>pubRepo.submit(payload),/online/);
});

test('online leaderboard repository retains RPC names, payloads and details paging',async()=>{
  const calls=[];
  const repo=createLeaderboardRepository({cloud:true,request:async(...args)=>{calls.push(args);return [];}});
  const payload={game_id:'puzzle',player_id:id};
  await repo.submit(payload);
  await repo.loadGameRankings('puzzle',[],id);
  await repo.loadRankingDetails('jigsaw',id,[],2);
  await repo.loadRankingDetails('onet',id,[],1);
  assert.equal(calls[0][0],'/rest/v1/game_leaderboards');
  assert.equal(calls[1][0],'/rest/v1/rpc/ranking_summary');
  assert.deepEqual(JSON.parse(calls[1][1].body),{p_game:'puzzle',p_player:id});
  assert.equal(calls[2][0],'/rest/v1/rpc/jigsaw_detail_page');
  assert.deepEqual(JSON.parse(calls[2][1].body),{p_who:id,p_offset:24});
  assert.equal(calls[3][0],'/rest/v1/rpc/ranking_detail_page');
  assert.deepEqual(JSON.parse(calls[3][1].body),{p_game:'onet',p_who:id,p_offset:12});
});

test('legacy facades keep exports and low-level transport is not imported by View',()=>{
  const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
  const assets=read('../src/assetStore.js');
  const features=read('../src/gameFeatures.js');
  const ranking=read('../src/leaderboards.js');
  const settingsRepo=read('../src/repositories/settingsRepository.js');
  assert.match(assets,/export \{CLOUD,request,downloadStorageFile,getSession,signOut,signIn,verifyAdmin,validSession\}/);
  assert.match(features,/settingsRepository\.readSettings\(\)/);
  assert.match(ranking,/createLeaderboardRepository/);
  assert.doesNotMatch(features,/from ['"]\.\/assetStore/);
  assert.doesNotMatch(settingsRepo,/assetStore|Admin\.jsx|gameFeatures\.js/);
});
