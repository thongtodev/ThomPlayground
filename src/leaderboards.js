import {randomId} from './uuid.js';
import {CLOUD,request,IS_DEV} from './infrastructure/supabase/client.js';
import {createLeaderboardRepository} from './repositories/leaderboardRepository.js';
import {createPlayerRecordsRepository} from './repositories/playerRecordsRepository.js';
import {createLeaderboardService} from './services/leaderboardService.js';

// Compatibility facade for game_leaderboards and personalHistory; consumers keep their existing imports.
export {savePersonalRun,getPersonalHistory} from './personalHistory.js';
const players=createPlayerRecordsRepository();
const rankings=createLeaderboardRepository({cloud:CLOUD,request,dev:IS_DEV,randomId});
const service=createLeaderboardService({repository:rankings,players});
export const {getPlayerName,setPlayerName,savePersonalBest,getPersonalBests,getPlayerId}=players;
export const {submitLeaderboardEntry,loadGameRankings,loadRankingDetails}=service;
