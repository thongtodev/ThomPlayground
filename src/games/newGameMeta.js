/** Legacy API for the three newer games. Names come from the same Registry as the homepage. */
import {getGameDefinition} from '../core/game-registry/registry.js';
export const GAME_META=Object.fromEntries(['connect4','simon','jigsaw'].map(id=>[id,getGameDefinition(id)]));
export const difficultyName={easy:'Dễ',medium:'Trung bình',hard:'Khó'};
