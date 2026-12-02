/** Updates an already-cloned progress draft. No storage writes or unlock side effects. */
import {recordPuzzleLevelCompletion,countCollectedPuzzleImages,recordJigsawLevelCompletion,countCollectedJigsawImages} from '../../puzzleProgress.js';

export function applyEventMetrics(progress,event={}) {
 const p=progress;
 const increment=k=>{p.metrics[k]=(p.metrics[k]||0)+1;};
 const max=(k,v)=>{p.metrics[k]=Math.max(p.metrics[k]||0,v);};
 switch(event.type){
 case 'piano_finish':
  if(event.score>0){p.pianoCleared={...(p.pianoCleared||{}),[event.songId]:true};max('piano_unique',Object.keys(p.pianoCleared).length);increment('piano_runs');if(event.libraryIds?.length&&event.libraryIds.every(id=>p.pianoCleared[id]))max('piano_library',1);}
  max('piano_perfect',event.Perfect||0);max('piano_combo',event.maxCombo);max('piano_accuracy',event.accuracy);if(event.stars===3)increment('piano_three_stars');break;
 case 'mines_win':
  increment('mines_wins');if(['hard','expert'].includes(event.level))increment('mines_hard_wins');break;
 case 'mole_finish': max('mole_best',event.score);break;
 case 'tic_finish':
  if(event.mode==='ai'&&event.won){increment('tic_ai_wins');max('tic_streak',(p.metrics._tic_current_streak||0)+1);p.metrics._tic_current_streak=(p.metrics._tic_current_streak||0)+1;}
  else if(event.mode==='ai')p.metrics._tic_current_streak=0;
  break;
 case 'reaction_finish':
  if(Number.isFinite(event.best)&&event.best>0){if(event.best<300)increment('reaction_under_300');if(event.best<200)increment('reaction_under_200');}break;
 case 'puzzle_win':
  if(event.n===3)increment('puzzle_3_wins');if(event.n===4)increment('puzzle_4_wins');break;
 case 'puzzle_level_win':
  if(event.difficulty==='easy'||event.n===3)increment('puzzle_3_wins');
  if(event.n===4)increment('puzzle_4_wins');
  if(event.difficulty==='hard'||event.n===5)increment('puzzle_5_wins');
  p.puzzleCollection=recordPuzzleLevelCompletion(p.puzzleCollection,event);
  p.metrics.puzzle_images_collected=countCollectedPuzzleImages(p.puzzleCollection);break;
 case 'onet_win':
  max('onet_images_collected',event.collected||0);increment('onet_wins');max('onet_total',event.total||0);
  if(event.level===15)increment('onet_level_15');if(event.level===20)increment('onet_level_20');
  if(event.level>=5)increment('onet_level_5');if(event.level>=8)increment('onet_level_8');
  if(event.level===10)increment('onet_level_10');if(event.noHint)increment('onet_no_hint');max('onet_best',event.score);break;
 case 'miner_finish':
  if(event.won){increment('miner_wins');if(event.level===10)increment('miner_level_10');if(event.stars===3)increment('miner_three_stars');}break;
 case 'connect4_finish':
  if(event.won){increment('connect4_wins');if(event.mode==='ai')increment('connect4_ai_wins');}break;
 case 'simon_finish':
  max('simon_best',event.score||0);
  if(event.won){increment('simon_wins');if(event.difficulty==='medium')increment('simon_medium_wins');if(event.difficulty==='easy')increment('simon_easy_wins');if(event.difficulty==='hard')increment('simon_hard_wins');}break;
 case 'jigsaw_finish':
  increment('jigsaw_wins');if(event.size===5)increment('jigsaw_hard_wins');break;
 case 'jigsaw_level_win':
  increment('jigsaw_wins');if(event.difficulty==='hard'||event.n===5)increment('jigsaw_hard_wins');
  p.jigsawCollection=recordJigsawLevelCompletion(p.jigsawCollection,event);
  p.metrics.jigsaw_images_collected=countCollectedJigsawImages(p.jigsawCollection);break;
 case 'thom_diamond_level_win':
  max('diamond_levels',event.levelCount);max('diamond_perfect',event.perfectCount);break;
 default: break; // wins without metrics (UNO) and losses still update completion if supplied
 }
 return p;
}
