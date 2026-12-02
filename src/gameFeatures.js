/** Public compatibility facade for game configuration and progress. */
import {normalizeTerminologyOverrides} from './mvc/terminology/model/terminologyModel.js';
import {CLOUD,request,IS_DEV} from './infrastructure/supabase/client.js';
import {validSession} from './services/adminAuthService.js';
import {createSettingsRepository} from './repositories/settingsRepository.js';
import {isGameSettingKey} from './models/gameSettingsSchema.js';
import {assertAdminSettingValid} from './admin/schema/settingsSchema.js';
import {createProgressRepository} from './repositories/progressRepository.js';
import {createProgressService} from './services/progressService.js';
import {mergeConfig} from './services/gameConfigService.js';
import {DEFAULT_CONFIG} from './models/defaultGameConfig.js';
import {DEFAULT_REWARDS,METRICS} from './models/achievementCatalog.js';
export {DEFAULT_REWARDS,METRICS,DEFAULT_CONFIG,mergeConfig};
const settingsRepository=createSettingsRepository({cloud:CLOUD,request,validSession,dev:IS_DEV});
const progressRepository=createProgressRepository();
const progressService=createProgressService({repository:progressRepository});
export const getProgress=progressRepository.getProgress;
export const trackEvent=progressService.trackEvent;
export const reconcileProgress=progressService.reconcileProgress;
export async function loadGameConfig(){
 const stored=await settingsRepository.readSettings();
 return stored===null?DEFAULT_CONFIG:mergeConfig(stored);
}
export async function saveGameSetting(key,value){
 if(!isGameSettingKey(key))throw new Error('Thiết lập không hợp lệ');
 if(key==='terminology')value=normalizeTerminologyOverrides(value,{strict:true});
 assertAdminSettingValid(key,value);
 // Legacy offline behavior merged normalized defaults before saving; keep it for old browsers.
 if(!CLOUD&&IS_DEV){const current=await loadGameConfig();await settingsRepository.writeSetting(key,value,{current});return;}
 await settingsRepository.writeSetting(key,value);
}
export {youtubeEmbed} from './core/validation/youtube.js';
