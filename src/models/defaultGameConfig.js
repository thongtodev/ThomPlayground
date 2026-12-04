import {GAMES} from '../games/catalog.js';
import {DEFAULT_REWARDS} from './achievementCatalog.js';
export const DEFAULT_CONFIG={rewards:DEFAULT_REWARDS,radio:{title:'Thơm Radio',youtubeUrl:'',enabled:true},puzzleAlbum:[],moleAppearance:{characterScale:125,boardWidth:680},noteHighway:{lockLandscape:true},onetAlbum:[],jigsawAlbum:[],minerAlbum:[],unoAssets:{},gameAvailability:Object.fromEntries(GAMES.map(game=>[game.id,true])),thomDiamondCrops:{},terminology:{}};
