import test from 'node:test';
import assert from 'node:assert/strict';
import {ASSET_SLOTS} from '../src/models/assetSlotCatalog.js';
import {GAMES} from '../src/games/catalog.js';
import {createAssetService} from '../src/services/assetService.js';
import {createCloudAssetRepository} from '../src/repositories/cloudAssetRepository.js';
import {createLocalAssetRepository,ASSET_MAP_KEY,ASSET_TRANSFORMS_KEY} from '../src/repositories/localAssetRepository.js';
import {createProgressRepository,PROGRESS_STORAGE_KEY} from '../src/repositories/progressRepository.js';
import {createProgressService} from '../src/services/progressService.js';
import {DEFAULT_REWARDS} from '../src/models/achievementCatalog.js';
import {mergeConfig} from '../src/services/gameConfigService.js';
import {GALLERY_CATEGORIES} from '../src/galleryCategories.js';
import {ALBUM_REFERENCES} from '../src/models/gameSettingsSchema.js';

const memoryStorage=(initial={})=>{
 const data=new Map(Object.entries(initial));
 return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,String(value)),removeItem:key=>data.delete(key),dump:()=>Object.fromEntries(data)};
};
const createFakeAssetService=({assigned={},gallery=[],config={},repoChanges=[],renderer=async url=>url+'-cropped'}={})=>{
 const repository={
  getAssetRows:async()=>[{slot:'hero',url:'/original.webp',transform:{mode:'crop'}},{slot:'card-mines',url:'/raw.webp'}],
  getGallery:async()=>gallery,
  getAssignments:async()=>assigned,
  getAssignmentTransforms:async()=>({}),
  saveAssignment:async(...args)=>repoChanges.push(['assign',...args]),
  deleteImage:async id=>repoChanges.push(['delete',id]),
  updateImageCategory:async(...args)=>repoChanges.push(['category',...args]),
  uploadImage:async data=>{repoChanges.push(['upload',data]);return {...data,url:'/new.webp'};},
 };
 const service=createAssetService({repository,slots:ASSET_SLOTS,categories:GALLERY_CATEGORIES,defaultImage:'/default.webp',
  getGameConfig:async()=>config,renderSlotImage:renderer,compressImage:async()=>new Blob(['compressed']),makeImageId:()=> 'new-image'});
 return {service,repoChanges};
};

test('registry generates exactly one configurable home card slot per game',()=>{
 const slots=ASSET_SLOTS.filter(slot=>slot.id.startsWith('card-'));
 assert.equal(slots.length,GAMES.length);
 for(const game of GAMES){
  const card=slots.find(slot=>slot.id===`card-${game.id}`);
  assert.ok(card,`missing ${game.id}`);
  assert.equal(card.section,'Thẻ game');
 }
 assert.equal(new Set(ASSET_SLOTS.map(s=>s.id)).size,ASSET_SLOTS.length);
 const configured=GAMES.flatMap(g=>Object.values(g.bindings||{}).filter(b=>b.from==='album').map(b=>b.key));
 assert.deepEqual(ALBUM_REFERENCES.map(r=>r.key),configured);
});

test('asset service keeps assignment and crop behavior and validates slot/category',async()=>{
 const {service,repoChanges}=createFakeAssetService();
 assert.deepEqual(await service.loadAssets(),{hero:'/original.webp-cropped','card-mines':'/raw.webp-cropped'});
 assert.equal((await service.loadGallery())[0].id,'default-thom');
 await assert.rejects(()=>service.saveAssignment('invalid-slot','x'),/Vị trí ảnh/);
 await service.saveAssignment('card-mines','photo-1',{mode:'crop'});
 assert.deepEqual(repoChanges[0],['assign','card-mines','photo-1',{mode:'crop'}]);
 await assert.rejects(()=>service.updateImageCategory('x','invalid'),/Thư mục/);
 await assert.rejects(()=>service.updateImageCategory('default-thom','home'),/Ảnh mặc định/);
 await service.updateImageCategory('x','mines');
 await service.uploadImage({name:'abc.jpeg',type:'image/jpeg'},'invalid-category');
 assert.equal(repoChanges.at(-1)[1].category,'shared');
 assert.equal(repoChanges.at(-1)[1].name,'abc');
});

test('asset deletion is denied for default, assigned, UNO and every configured album reference',async()=>{
 const references=[
  ['puzzleAlbum','photo-1'],['onetAlbum','photo-2'],['minerAlbum','photo-3'],['jigsawAlbum','photo-4'],
 ];
 const gallery=[{id:'photo-5',url:'/uno-card.webp'}];
 const {service,repoChanges}=createFakeAssetService({assigned:{hero:'photo-6'},gallery,
  config:{unoAssets:{'uno-red':'/uno-card.webp'},...Object.fromEntries(references.map(([key,id])=>[key,[{id}]]))}});
 for(const id of ['default-thom','photo-6','photo-5','photo-1','photo-2','photo-3','photo-4']){
  await assert.rejects(()=>service.deleteImage(id),/xóa|bỏ ảnh/i,id);
 }
 assert.deepEqual(repoChanges,[], 'A rejected deletion may not reach storage');
 await service.deleteImage('unreferenced');
 assert.deepEqual(repoChanges,[['delete','unreferenced']]);
});

test('cloud asset adapter preserves Supabase upsert and removes orphan upload on row failure',async()=>{
 const calls=[];
 const repository=createCloudAssetRepository({validSession:()=>({access_token:'jwt'}),supabaseUrl:'https://supabase.example',
  request:async(path,options={})=>{
   calls.push([path,options]);
   if(path==='/rest/v1/game_images'&&options.method==='POST')throw new Error('database rejected');
   return null;
  }});
 await repository.saveAssignment('hero','image-1',{x:1});
 assert.deepEqual(JSON.parse(calls[0][1].body),{slot:'hero',image_id:'image-1',transform:{x:1}});
 assert.equal(calls[0][1].token,'jwt');
 await assert.rejects(()=>repository.uploadImage({id:'image-1',name:'a',category:'home',blob:new Blob(['a'])}),/database rejected/);
 assert.equal(calls[1][0],'/storage/v1/object/game-images/image-1.webp');
 assert.equal(calls[2][0],'/rest/v1/game_images');
 assert.equal(calls[3][0],'/storage/v1/object/game-images/image-1.webp');
 assert.equal(calls[3][1].method,'DELETE');
});

test('local asset adapter preserves existing assignment and crop storage keys',async()=>{
 const storage=memoryStorage({[ASSET_MAP_KEY]:JSON.stringify({'icon-hammer':'retired','hero':'img-1'}),[ASSET_TRANSFORMS_KEY]:JSON.stringify({hero:{mode:'crop'}})});
 const adapter=createLocalAssetRepository({storage:()=>storage,indexedDb:()=>{throw new Error('indexeddb should not be called');},encodeImage:async()=>''});
 assert.deepEqual(adapter.getAssignments(),{hero:'img-1'});
 assert.deepEqual(adapter.getAssignmentTransforms(),{hero:{mode:'crop'}});
 await adapter.saveAssignment('hero','default-thom');
 assert.deepEqual(JSON.parse(storage.getItem(ASSET_MAP_KEY)),{});
 assert.deepEqual(JSON.parse(storage.getItem(ASSET_TRANSFORMS_KEY)),{});
});

test('progress storage retains legacy key, normalizes corrupt rows and does not rewrite on read',()=>{
 const storage=memoryStorage({[PROGRESS_STORAGE_KEY]:JSON.stringify({metrics:{mines_wins:3},unlocked:{'all-six':'old',badge:'yes'}})});
 const repo=createProgressRepository({storage:()=>storage});
 const original=storage.getItem(PROGRESS_STORAGE_KEY);
 const progress=repo.getProgress();
 assert.equal(progress.metrics.mines_wins,3);
 assert.ok(!('all-six' in progress.unlocked));
 assert.deepEqual(progress.puzzleCollection,{});
 assert.equal(storage.getItem(PROGRESS_STORAGE_KEY),original);
 repo.saveProgress({...progress,completed:['mines']});
 assert.equal(JSON.parse(storage.getItem(PROGRESS_STORAGE_KEY)).completed[0],'mines');
 assert.deepEqual(createProgressRepository({storage:()=>memoryStorage({[PROGRESS_STORAGE_KEY]:'{broken'})}).getProgress().metrics,{});
});

test('achievement service grants one reward without mutating caller or changing thresholds',()=>{
 const saved=[];
 const service=createProgressService({repository:{saveProgress:row=>saved.push(row)},now:()=>new Date('2026-11-16T00:00:00Z')});
 const old={metrics:{},completed:[],unlocked:{},puzzleCollection:{},jigsawCollection:{}};
 const mole=DEFAULT_REWARDS.find(reward=>reward.id==='mole-300');
 const first=service.trackEvent(old,{type:'mole_finish',score:350},[mole],['mole']);
 assert.equal(first.progress.metrics.mole_best,350);
 assert.equal(first.unlockedNow[0].id,'mole-300');
 assert.equal(first.progress.unlocked['mole-300'],'2026-11-16T00:00:00.000Z');
 assert.deepEqual(old.metrics,{});
 const second=service.trackEvent(first.progress,{type:'mole_finish',score:250},[mole],['mole']);
 assert.equal(second.progress.metrics.mole_best,350);
 assert.equal(second.unlockedNow.length,0);
 assert.equal(saved.length,2);
 const gameSettings=mergeConfig({rewards:[mole]});
 assert.equal(gameSettings.rewards.find(r=>r.id==='mole-300').target,300);
});
