import {readFileSync, existsSync} from 'node:fs';
import {GAMES} from '../src/games/catalog.js';
import {validateGameRegistry} from '../src/core/game-registry/registry.js';
import {GAME_EVENT_DEFINITIONS} from '../src/core/events/eventContracts.js';

const failures=[...validateGameRegistry().errors];
const allIds=new Set(GAMES.map(g=>g.id));
const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const host=readFileSync(new URL('../src/core/game-registry/GameHost.jsx',import.meta.url),'utf8');
for(const game of GAMES){
 const modulePath=new URL(`../src/games/${game.entry}.jsx`,import.meta.url);
 if(!existsSync(modulePath)){failures.push(`${game.id}: không có ${game.entry}.jsx`);continue;}
 const source=readFileSync(modulePath,'utf8');
 for(const pattern of [/\bonEvent\?\.?\s*\(\s*\{\s*type:\s*'([^']+)'/g,/\beventRef\.current\s*\(\s*\{\s*type:\s*'([^']+)'/g]){
  for(const match of source.matchAll(pattern)){
   if(!GAME_EVENT_DEFINITIONS[match[1]])failures.push(`${game.id}: chưa đăng ký event ${match[1]}`);
   else if(GAME_EVENT_DEFINITIONS[match[1]].gameId!==game.id)failures.push(`${game.id}: event ${match[1]} khai báo gameId sai`);
  }
 }
}
for(const [type,definition] of Object.entries(GAME_EVENT_DEFINITIONS)){
 if(!allIds.has(definition.gameId))failures.push(`event ${type}: chưa đăng ký game ${definition.gameId}`);
}
if(!app.includes('<GameHost gameId={selected}'))failures.push('App phải sử dụng GameHost');
// Phase C1: URL navigation and transient state must be mediated by controllers.
for(const path of ['app/router/routeModel.js','app/router/useAppRouter.js',
 'app/router/historyController.js','app/state/useGameSessionController.js','app/state/usePlaygroundData.js','app/state/useGameEvents.js']){
 if(!existsSync(new URL(`../src/${path}`,import.meta.url)))failures.push(`C1: thiếu ${path}`);
}
if(/window\.history\.|window\.addEventListener\('popstate'/.test(app))failures.push('App không được tự đồng bộ URL/history');
if(/localStorage\.|sessionStorage\./.test(app))failures.push('App không được truy cập browser storage trực tiếp');
if(/useState\(getGameIdFromPath\)|setRoute\(|setSelected\(/.test(app))failures.push('App giữ hai nguồn navigation state');
if(!app.includes('useAppRouter(')||!app.includes('useGameSessionController('))failures.push('App chưa sử dụng App Router / Session Controller');

if(/from ['"]\.\/games\/\w+Game\.jsx['"]/.test(app))failures.push('App import trực tiếp game; dùng GameHost');
if(!host.includes('import.meta.glob'))failures.push('GameHost chưa tự khám phá modules');
// Phase B boundaries: storage adapters are isolated; game logic never imports the asset facade.
const sourceOf=path=>readFileSync(new URL(`../src/${path}`,import.meta.url),'utf8');
const features=sourceOf('gameFeatures.js');
const boards=sourceOf('leaderboards.js');
const assets=sourceOf('assetStore.js');
if(features.includes("from './assetStore'"))failures.push('gameFeatures không được phụ thuộc vào assetStore');
if(!features.includes('createSettingsRepository'))failures.push('gameFeatures chưa sử dụng SettingsRepository');
if(!boards.includes('createLeaderboardRepository'))failures.push('leaderboards chưa sử dụng LeaderboardRepository');
if(!assets.includes('services/adminAuthService.js'))failures.push('assetStore còn triển khai logic đăng nhập Admin');
for(const path of ['repositories/settingsRepository.js','repositories/leaderboardRepository.js','repositories/playerRecordsRepository.js',
 'services/leaderboardService.js','services/adminAuthService.js','infrastructure/supabase/restClient.js']){
 const source=sourceOf(path);
 if(/from ['"][^'"]*(?:App|Admin|\.jsx|assetStore)/.test(source))failures.push(`${path}: phụ thuộc ngược UI/asset facade`);
 if(/localStorage\.|sessionStorage\./.test(source))failures.push(`${path}: truy cập storage toàn cục thay vì injection`);
}
// Phase B2: facades must not own browser database operations or achievement rules.
if(/indexedDB\.|localStorage\./.test(assets))failures.push('assetStore phải dùng repository, không truy cập DB trực tiếp');
if(!assets.includes('createLocalAssetRepository')||!assets.includes('createCloudAssetRepository'))failures.push('assetStore chưa kết nối hai AssetRepository');
if(!features.includes('createProgressRepository')||!features.includes('createProgressService'))failures.push('gameFeatures chưa dùng ProgressService');
for(const path of [
 'repositories/localAssetRepository.js','repositories/cloudAssetRepository.js','repositories/progressRepository.js',
 'services/assetService.js','services/progressService.js','services/gameConfigService.js',
 'models/assetSlotCatalog.js','models/achievementCatalog.js'
]){
 const source=sourceOf(path);
 if(/from ['"][^'"]*(?:App|Admin|\.jsx|assetStore|gameFeatures)/.test(source))failures.push(`${path}: phụ thuộc ngược View/facade`);
}
if(!sourceOf('models/assetSlotCatalog.js').includes('GAMES.map'))failures.push('Card slots chưa sinh từ Game Registry');

// Phase C2: Admin navigation, gallery categories, fields and write validation are data-driven.
const c2Admin=sourceOf('Admin.jsx');
const c2Sections=sourceOf('admin/schema/sections.js');
const c2Schema=sourceOf('admin/schema/settingsSchema.js');
const c2Settings=sourceOf('gameFeatures.js');
const c2Gallery=sourceOf('galleryCategories.js');
for(const path of ['admin/views/SchemaField.jsx','admin/views/SchemaSettingsForm.jsx','admin/views/AchievementEditor.jsx','admin/views/GameAvailabilityEditor.jsx','core/validation/youtube.js']){
 if(!existsSync(new URL(`../src/${path}`,import.meta.url)))failures.push(`C2: thiếu ${path}`);
}
if(!c2Admin.includes('SchemaSettingsForm')||!c2Admin.includes('AchievementEditor')||!c2Admin.includes('GameAvailabilityEditor'))failures.push('C2: Admin chưa sử dụng form theo schema');
if(/const GROUP_BY_SLOT|const SECTIONS\s*=/.test(c2Admin))failures.push('C2: Admin còn khai báo danh mục/slot hardcode');
if(!c2Sections.includes('GAMES.filter(')||!c2Sections.includes('ASSET_SLOTS'))failures.push('C2: Section không tạo từ Registry và Asset Slots');
if(!c2Schema.includes('validateAdminSetting')||!c2Settings.includes('assertAdminSettingValid(key,value)'))failures.push('C2: cấu hình chưa xác thực trước khi lưu');
if(!c2Gallery.includes('GAMES.filter(game=>game.galleryCategory===true)'))failures.push('C2: gallery vẫn khai báo game lặp');
if(failures.length){console.error(failures.join('\n'));process.exitCode=1;}
else console.log(`OK: ${GAMES.length} trò chơi, ${Object.keys(GAME_EVENT_DEFINITIONS).length} event, C1/C2 boundaries.`);
