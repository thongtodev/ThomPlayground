import {normalizeTerminologyOverrides} from '../mvc/terminology/model/terminologyModel.js';
import {normalizeLegacyScoreText,displayGameText} from '../displayTerminology.js';
import {normalizeAlbum} from '../albumUtils.js';
import {getVisibleGames} from '../gameVisibility.js';
import {GAMES} from '../games/catalog.js';
import {DEFAULT_REWARDS,previousRewardDescriptions,allGamesGoal} from '../models/achievementCatalog.js';
import {DEFAULT_CONFIG} from '../models/defaultGameConfig.js';
const activeGameIds=availability=>getVisibleGames(GAMES,availability).map(game=>game.id);
export const mergeConfig=c=>{
 const availability={...DEFAULT_CONFIG.gameAvailability,...c?.gameAvailability};delete availability['guess-who'];
 const active=activeGameIds(availability);
 const existing=Array.isArray(c?.rewards)?c.rewards:DEFAULT_REWARDS;
 const rewards=existing.filter(r=>r.id!=='all-five').map(r=>{const {imageId,...clean}=r;const migratedId=clean.id==='all-six'?'all-nine':clean.id;const preset=DEFAULT_REWARDS.find(x=>x.id===migratedId);return {...(preset||{}),...clean,description:normalizeLegacyScoreText(String(clean.description||preset?.description||'')),title:normalizeLegacyScoreText(String(clean.title||preset?.title||'')),id:migratedId,icon:clean.icon||preset?.icon||'medal',tier:clean.tier||preset?.tier||'bronze'};});
 // Add new-game achievements to an existing Supabase project without replacing customized rewards.
 for(const r of DEFAULT_REWARDS.filter(r=>['onet','connect4','simon','jigsaw','miner','thom-diamond'].includes(r.game)||r.id==='all-nine'))if(!rewards.some(x=>x.id===r.id))rewards.push({...r});
 for(const r of DEFAULT_REWARDS.filter(r=>r.id.startsWith('puzzle-collector-')))if(!rewards.some(x=>x.id===r.id))rewards.push({...r});
 for(const reward of rewards){
  const preset=DEFAULT_REWARDS.find(item=>item.id===reward.id);
  if(reward.game==='thom-diamond'){
   reward.description=reward.description.replace(/Thơm Kim Cương/gi,'Thơm Lấp Lánh');
   reward.title=reward.title.replace(/Thơm Kim Cương/gi,'Thơm Lấp Lánh');
   if(reward.id==='diamond-master'&&reward.title==='Chinh phục Kim Cương')reward.title=preset.title;
  }
  if(preset&&reward.game===preset.game&&reward.metric===preset.metric&&Number(reward.target)===preset.target&&reward.description===previousRewardDescriptions[reward.id]){
   reward.description=preset.description;
  }
  // Legacy Supabase wording is adjusted only for the view model; no writes to saved settings.
  if(['puzzle','jigsaw','onet','miner'].includes(reward.game)){reward.title=displayGameText(reward.title,reward.game);reward.description=displayGameText(reward.description,reward.game);}
  if(reward.id==='all-nine')Object.assign(reward,allGamesGoal(active.length));
  if(reward.id==='connect4-master'&&reward.metric==='connect4_wins')Object.assign(reward,{metric:preset.metric,description:preset.description,target:10});
  if(reward.id==='jigsaw-first'&&reward.description.includes('Dễ'))reward.description=preset.description;
  if(reward.id==='mole-500'&&reward.title==='Vua combo')reward.title=preset.title;
  if(reward.id==='onet-score'&&Number(reward.target)===4000){reward.target=preset.target;reward.description=preset.description;}
  if(reward.id==='onet-five'&&reward.title==='Nửa đường chinh phục')reward.title=preset.title;
  if(reward.id==='puzzle-3'&&reward.title==='Mảnh ghép đầu tiên')reward.title=preset.title;
  if(reward.id==='jigsaw-first'&&reward.title==='Mảnh ghép đầu tiên')reward.title=preset.title;
  if(preset&&['puzzle-collector-15','puzzle-collector-30','onet-collector-10','onet-collector-30','onet-collector-60'].includes(reward.id)&&reward.title===preset.title.replace(' Đi!',''))reward.title=preset.title;
  if(reward.id==='onet-score'&&reward.tier==='gold')reward.tier='silver';
 }
 const hardPuzzleReward=rewards.find(r=>r.id==='puzzle-4');if(hardPuzzleReward&&hardPuzzleReward.metric==='puzzle_4_wins'){hardPuzzleReward.metric='puzzle_5_wins';if(hardPuzzleReward.description==='Hoàn thành xếp hình 4×4')hardPuzzleReward.description=DEFAULT_REWARDS.find(r=>r.id==='puzzle-4').description;}
 return {...DEFAULT_CONFIG,...c,rewards,radio:{...DEFAULT_CONFIG.radio,...c?.radio},noteHighway:{...DEFAULT_CONFIG.noteHighway,...c?.noteHighway},puzzleAlbum:normalizeAlbum(c?.puzzleAlbum),onetAlbum:normalizeAlbum(c?.onetAlbum),jigsawAlbum:normalizeAlbum(c?.jigsawAlbum),minerAlbum:normalizeAlbum(c?.minerAlbum,10),moleAppearance:{...DEFAULT_CONFIG.moleAppearance,...c?.moleAppearance},gameAvailability:availability,thomDiamondCrops:c?.thomDiamondCrops||{},terminology:normalizeTerminologyOverrides(c?.terminology||{})};
};
