import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {GAMES} from '../src/games/catalog.js';
import {ASSET_SLOTS} from '../src/models/assetSlotCatalog.js';
import {DEFAULT_CONFIG} from '../src/models/defaultGameConfig.js';
import {ADMIN_SECTIONS,ALBUM_PANELS,assetSlotTab,getAdminSection,isAssetSection} from '../src/admin/schema/sections.js';
import {ADMIN_FIELD_SCHEMAS,ACHIEVEMENT_FIELDS,validateAdminSetting,assertAdminSettingValid} from '../src/admin/schema/settingsSchema.js';
import {youtubeEmbed} from '../src/core/validation/youtube.js';
const source=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');

test('C2: one Admin navigation entry per registered game, with no orphan slot',()=>{
 assert.equal(new Set(ADMIN_SECTIONS.map(s=>s.id)).size,ADMIN_SECTIONS.length);
 for(const game of GAMES){
  const tab=game.id==='uno'?'JGKiD UNO ASSETS':game.id==='thom-diamond'?'Thơm Lấp Lánh':game.name;
  assert.ok(getAdminSection(tab),`tab for ${game.id}`);
  assert.equal(assetSlotTab(`card-${game.id}`),tab);
  assert.ok(isAssetSection(tab));
 }
 for(const slot of ASSET_SLOTS)assert.ok(getAdminSection(assetSlotTab(slot)),`orphan ${slot.id}`);
 assert.equal(assetSlotTab('icon-bomb'),'Tặng dép');
 assert.equal(assetSlotTab('icon-trophy'),'Trang chủ');
 assert.equal(assetSlotTab('icon-miner'),'Đào Dép Đi!');
});

test('C2: album editor bindings come from Game Registry',()=>{
 const bound=GAMES.filter(game=>game.bindings?.album?.key);
 assert.equal(ALBUM_PANELS.length,bound.length);
 for(const game of bound)assert.deepEqual(ALBUM_PANELS.find(p=>p.gameId===game.id)?.settingKey,game.bindings.album.key);
 assert.match(source('Admin.jsx'),/<GameAlbumEditor game=\{albumPanel\.gameId\}/);
 assert.doesNotMatch(source('Admin.jsx'),/GameAlbumEditor game="(miner|puzzle|onet|jigsaw)"/);
});

test('C2: all legacy valid settings pass schema, invalid input is rejected before persistence',()=>{
 for(const key of ['radio','moleAppearance','rewards','gameAvailability'])assert.deepEqual(validateAdminSetting(key,DEFAULT_CONFIG[key]),{},key);
 assert.ok(validateAdminSetting('radio',{enabled:true,title:'',youtubeUrl:'https://attacker.test/?watch=abc'}).title);
 assert.ok(validateAdminSetting('radio',{enabled:true,title:'Radio',youtubeUrl:'https://attacker.test/?watch=abc'}).youtubeUrl);
 assert.ok(validateAdminSetting('radio',{enabled:true,title:'Radio',youtubeUrl:'',admin:true}).value);
 assert.ok(validateAdminSetting('moleAppearance',{characterScale:181,boardWidth:680}).characterScale);
 assert.ok(validateAdminSetting('moleAppearance',{characterScale:125,boardWidth:682}).boardWidth);
 assert.ok(validateAdminSetting('gameAvailability',{bogus:true}).bogus);
 assert.ok(validateAdminSetting('gameAvailability',{mines:'yes'}).mines);
 assert.throws(()=>assertAdminSettingValid('radio',{enabled:true,title:'',youtubeUrl:''}),/chưa hợp lệ/);
});

test('C2: achievements cannot be saved with duplicated IDs or invalid metrics, with visible field schema',()=>{
 assert.ok(ACHIEVEMENT_FIELDS.some(f=>f.key==='game'&&typeof f.options==='function'));
 assert.ok(ACHIEVEMENT_FIELDS.some(f=>f.key==='metric'&&typeof f.options==='function'));
 const duplicate=[{...DEFAULT_CONFIG.rewards[0]},{...DEFAULT_CONFIG.rewards[0]}];
 assert.ok(validateAdminSetting('rewards',duplicate)['1.id']);
 assert.ok(validateAdminSetting('rewards',[{...DEFAULT_CONFIG.rewards[0],metric:'not-real'}])['0.metric']);
 assert.ok(validateAdminSetting('rewards',[{...DEFAULT_CONFIG.rewards[0],target:0}])['0.target']);
 assert.ok(validateAdminSetting('rewards',[{...DEFAULT_CONFIG.rewards[0],game:'not-real'}])['0.game']);
 assert.ok(ADMIN_FIELD_SCHEMAS.radio.fields.every(f=>f.key));
});

test('C2: both Admin and settings facade use the same validator; server auth remains mandatory',()=>{
 const facade=source('gameFeatures.js');
 const panel=source('admin/views/SchemaSettingsForm.jsx');
 const achievement=source('admin/views/AchievementEditor.jsx');
 const repo=source('repositories/settingsRepository.js');
 assert.match(facade,/assertAdminSettingValid\(key,value\)/);
 assert.match(panel,/validateAdminSetting\(settingKey,value\)/);
 assert.match(achievement,/validateAdminSetting\('rewards',rewards\)/);
 assert.match(repo,/const s=validSession\(\);if\(!s\)throw new Error/);
 assert.match(repo,/if\(!dev\)throw new Error\('Cần kết nối Supabase/);
 assert.equal(youtubeEmbed('https://evil.test/watch?v=dQw4w9WgXcQ'),'');
});
