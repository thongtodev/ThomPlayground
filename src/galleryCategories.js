import {GAMES} from './games/catalog.js';
/** Only games with a persisted gallery category opt in. New categories require SQL constraint support. */
const galleryGames=GAMES.filter(game=>game.galleryCategory===true);
export const GALLERY_CATEGORIES = [
 {id:'home',label:'Trang chủ'},
 ...galleryGames.map(game=>({id:game.id,label:game.name})),
 {id:'shared',label:'Ảnh dùng chung / Chưa phân loại'},
];
export const TAB_TO_GALLERY_CATEGORY=Object.fromEntries([
 ['Trang chủ','home'],
 ...galleryGames.map(game=>[game.name,game.id]),
]);

export function categoryForTab(tab) {
  return TAB_TO_GALLERY_CATEGORY[tab] || 'shared';
}

export function categoryLabel(category) {
  return GALLERY_CATEGORIES.find(item => item.id === (category || 'shared'))?.label || 'Ảnh dùng chung / Chưa phân loại';
}

export function filterGalleryByScope(gallery, scope, currentCategory) {
  if (scope === 'all') return gallery;
  const wanted = scope === 'shared' ? 'shared' : currentCategory;
  return gallery.filter(image => (image.category || 'shared') === wanted);
}

export function groupGalleryByCategory(gallery) {
  return GALLERY_CATEGORIES
    .map(category => ({ ...category, images: gallery.filter(image => (image.category || 'shared') === category.id) }))
    .filter(group => group.images.length > 0);
}
