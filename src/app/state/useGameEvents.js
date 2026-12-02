import {useCallback} from 'react';
import {parseGameEvent} from '../../core/events/eventContracts.js';
import {trackEvent} from '../../gameFeatures.js';

// The events gateway is independent of the UI rendering tree.
export function useGameEvents({config,visibleGameIds,progressRef,setProgress,onUnlocked,onResult}){
 return useCallback(rawEvent=>{
  const parsed=parseGameEvent(rawEvent);
  if(!parsed.ok){console.error('Game event bị từ chối:',parsed.errors);return;}
  const event=parsed.event;
  const tracked=trackEvent(progressRef.current,event,config.rewards,visibleGameIds);
  progressRef.current=tracked.progress;
  setProgress(tracked.progress);
  if(tracked.unlockedNow.length)onUnlocked(tracked.unlockedNow.map(item=>item.title));
  if(event.result)onResult(event);
 },[config.rewards,visibleGameIds,progressRef,setProgress,onUnlocked,onResult]);
}
