/** Shared contract for settings persisted in game_settings; IDs match existing Supabase constraints. */
export const GAME_SETTING_KEYS = Object.freeze([
  'rewards','radio','puzzleAlbum','moleAppearance','gameAvailability',
  'onetAlbum','jigsawAlbum','minerAlbum','unoAssets','thomDiamondCrops','terminology','noteHighway',
]);
const settingIds=new Set(GAME_SETTING_KEYS);
export const isGameSettingKey=key=>settingIds.has(key);

/** Album foreign keys are discovered from Registry bindings, never maintained twice. */
import {GAMES} from '../games/catalog.js';
export const ALBUM_REFERENCES = Object.freeze(GAMES.flatMap(game=>
 Object.values(game.bindings||{})
  .filter(binding=>binding?.from==='album'&&binding.key)
  .map(binding=>({key:binding.key,label:`album ${game.name}`}))
));
