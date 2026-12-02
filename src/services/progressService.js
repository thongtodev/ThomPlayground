/** Event metrics, achievements and migration. Does not own browser storage. */
import {applyEventMetrics} from '../core/events/metricReducers.js';
import {getVisibleGames} from '../gameVisibility.js';
import {GAMES} from '../games/catalog.js';
import {migrateOnetScores,totalOnetScore} from '../onetRewards.js';
import {countCollectedPuzzleImages,countCollectedJigsawImages} from '../puzzleProgress.js';
const activeGameIds=availability=>getVisibleGames(GAMES,availability).map(game=>game.id);
export function createProgressService({repository,now=()=>new Date(),storage=()=>globalThis.localStorage}){
 const saveProgress=repository.saveProgress;
function trackEvent(old,event,rewards,activeIds=activeGameIds()){
 const p={...old,metrics:{...(old.metrics||{})},completed:[...(old.completed||[])],unlocked:{...(old.unlocked||{})},puzzleCollection:{...(old.puzzleCollection||{})},jigsawCollection:{...(old.jigsawCollection||{})}};
 applyEventMetrics(p,event);
 if(event.completed&& !p.completed.includes(event.completed))p.completed.push(event.completed);
 p.metrics.games_completed=p.completed.length;
 p.metrics.active_games_completed=activeIds.filter(id=>p.completed.includes(id)).length;
 if(p.metrics.active_games_completed<activeIds.length||!activeIds.length)delete p.unlocked['all-nine'];
 const unlockedNow=[];
 for(const r of rewards){if(r.id==='all-nine'&&(!activeIds.length||p.metrics.active_games_completed!==activeIds.length))continue;if((p.metrics[r.metric]||0)>=(r.id==='all-nine'?activeIds.length:Number(r.target))&&!p.unlocked[r.id]){p.unlocked[r.id]=now().toISOString();unlockedNow.push(r);}}
 saveProgress(p);return {progress:p,unlockedNow};
}
function reconcileProgress(old,config,history){
 const p={...old,metrics:{...old.metrics},unlocked:{...old.unlocked}};
 if(!p.revisedAchievements){
  // Each old finish event counted a zero even when all taps were missed.
  const invalidRuns=history.filter(run=>run.gameId==='reaction'&&run.details?.validRounds===0&&run.details?.best===0).length;
  if(invalidRuns){
   for(const limit of [200,300]){
    const metric='reaction_under_'+limit;
    p.metrics[metric]=Math.max(0,(p.metrics[metric]||0)-invalidRuns);
    if(!p.metrics[metric])delete p.unlocked['reaction-'+limit];
   }
  }
  const aiWins=history.filter(run=>run.gameId==='connect4'&&run.eligible&&run.details?.mode==='ai');
  p.metrics.connect4_ai_wins=aiWins.length;
  if(aiWins.length<10)delete p.unlocked['connect4-master'];
  const simon=history.filter(run=>run.gameId==='simon');
  p.metrics.simon_best=Math.max(p.metrics.simon_best||0,...simon.map(run=>Number(run.metricValue)||0));
  p.metrics.simon_medium_wins=simon.filter(run=>run.details?.success&&run.details?.difficulty==='medium').length;
  for(const key of ['puzzleCollection','jigsawCollection']){
   p[key]=Object.fromEntries(Object.entries(p[key]||{}).map(([id,{name,...record}])=>[id,record]));
  }
  p.revisedAchievements=true;
 }
 p.metrics.puzzle_images_collected=countCollectedPuzzleImages(p.puzzleCollection);
 p.metrics.jigsaw_images_collected=countCollectedJigsawImages(p.jigsawCollection);
 try{
  const saved=migrateOnetScores();
  p.metrics.onet_best=Math.max(0,...Object.values(saved.best));
  p.metrics.onet_total=totalOnetScore(saved.best);
  for(const level of [5,10,15,20])if(saved.best[level])p.metrics['onet_level_'+level]=Math.max(1,p.metrics['onet_level_'+level]||0);
  if(Array.isArray(saved?.collection))p.metrics.onet_images_collected=new Set(saved.collection.filter(Boolean)).size;
  if(Object.keys(saved?.best||{}).some(level=>Number(level)>=8))p.metrics.onet_level_8=Math.max(1,p.metrics.onet_level_8||0);
 }catch{}
 try{
  const results=JSON.parse(storage().getItem('thom-kim-cuong-progress-v1'))?.results||{};
  const wins=Object.values(results).filter(r=>r?.stars>0);
  p.metrics.diamond_levels=Math.max(p.metrics.diamond_levels||0,wins.length);
  p.metrics.diamond_perfect=Math.max(p.metrics.diamond_perfect||0,wins.filter(r=>r.stars===3).length);
 }catch{}
 const active=activeGameIds(config.gameAvailability);
 return trackEvent(p,{},config.rewards,active).progress;
}
 return {trackEvent,reconcileProgress};
}
