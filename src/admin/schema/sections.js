/** Admin navigation and asset placement come from the same registry as the playable games. */
import {GAMES} from '../../games/catalog.js';
import {ASSET_SLOTS} from '../../models/assetSlotCatalog.js';

const SPECIAL_GAME_TABS=Object.freeze({uno:'JGKiD UNO ASSETS','thom-diamond':'Thơm Lấp Lánh'});
export const gameAdminTab=game=>SPECIAL_GAME_TABS[game.id]||game.name;
const GAME_DESCRIPTIONS={
 uno:'Ảnh đại diện trang chủ và bộ 108 lá bài',
 miner:'Nhân vật, các loại dép, đá và vật phẩm hỗ trợ',
 'thom-diamond':'Ảnh đại diện, chơi thử 100 màn và căn chỉnh 24 quân',
 mines:'Ảnh thẻ game, hình mìn và biểu tượng cắm cờ',
 mole:'Ảnh chú Thơm tách nền, bom, con trỏ dép và ảnh thẻ game',
 tic:'Ảnh thẻ game, quân X và quân O dùng chung cho hai bàn cờ',
 reaction:'Ảnh thẻ game và tín hiệu BẤM NGAY',
 puzzle:'Album ảnh ghép riêng; mỗi ván tự chọn ngẫu nhiên một ảnh',
 onet:'Quản lý bộ sưu tập ảnh; mỗi bàn chơi chọn ngẫu nhiên tối đa 24 ảnh',
 connect4:'Ảnh thẻ game và hai bộ quân Đỏ, Vàng',
 simon:'Bốn biểu cảm dùng cho bốn nút ghi nhớ',
 jigsaw:'Album ảnh riêng cho các màn ghép hình',
 'note-highway':'Tạo, kiểm tra, sửa và phát hành bản đồ nốt cho từng bài'
};
const SYSTEM_SECTIONS=[
 {id:'Thuật ngữ & đơn vị',icon:'edit',label:'Thuật ngữ & đơn vị',desc:'Đổi tên hiển thị và đơn vị tại một nơi, không sửa mã game',assets:false},
 {id:'Quản lý game',icon:'gamepad',label:'Quản lý game',desc:'Bật hoặc tắt từng trò chơi trên website',assets:false},
 {id:'Trang chủ',icon:'home',label:'Trang chủ',desc:'Banner, logo và các biểu tượng dùng chung'},
 {id:'Thành tựu',icon:'medal',label:'Thành tựu',desc:'Huy hiệu và điều kiện chinh phục',assets:false},
 {id:'Thơm Radio',icon:'music',label:'Thơm Radio',desc:'Playlist và trình phát nhạc',assets:false},
 {id:'Thơm Station',icon:'music',label:'Thơm Station',desc:'Ghim bài đang cày, đặt mục tiêu và nhập số Spotify mỗi ngày',assets:false}
];
const gameSection=game=>({id:gameAdminTab(game),gameId:game.id,icon:game.icon,label:gameAdminTab(game),desc:GAME_DESCRIPTIONS[game.id]||`Ảnh thẻ game và biểu tượng của ${game.name}`,assets:true});
// Preserve the familiar admin navigation order; future games append automatically.
const preferred=['uno','miner','thom-diamond'];
export const ADMIN_SECTIONS=Object.freeze([
 ...preferred.map(id=>GAMES.find(g=>g.id===id)).filter(Boolean).map(gameSection),
 ...SYSTEM_SECTIONS.slice(0,3),
 ...GAMES.filter(g=>!preferred.includes(g.id)).map(gameSection),
 ...SYSTEM_SECTIONS.slice(3)
]);
const sectionIds=new Set(ADMIN_SECTIONS.map(s=>s.id));
if(sectionIds.size!==ADMIN_SECTIONS.length)throw new Error('Trùng ID trong Admin sections');
const gameById=new Map(GAMES.map(g=>[g.id,g]));
const specialIcons=Object.freeze({'icon-bomb':'mole','icon-slipper':'mole','icon-flag':'mines'});
const homeIcons=new Set(['logo','home','sound-on','sound-off','trophy','gallery','radio','play','pause','reset','lock','micro']);
/** Group per slot metadata; only shared icons need explicit ownership exceptions. */
export function assetSlotTab(slot){
 const entry=typeof slot==='string'?ASSET_SLOTS.find(s=>s.id===slot):slot;
 if(!entry)return null;
 if(entry.id.startsWith('card-')){
  const game=gameById.get(entry.id.slice(5));return game?gameAdminTab(game):entry.section;
 }
 if(entry.id.startsWith('icon-')){
  const icon=entry.id.slice(5);
  const game=gameById.get(icon);if(game)return gameAdminTab(game);
  if(specialIcons[entry.id])return gameAdminTab(gameById.get(specialIcons[entry.id]));
  if(homeIcons.has(icon))return 'Trang chủ';
 }
 return entry.section;
}
export const getAdminSection=tab=>ADMIN_SECTIONS.find(section=>section.id===tab);
export const isAssetSection=tab=>getAdminSection(tab)?.assets!==false;

/** An album panel is described by a Registry binding; there is no game-by-game JSX switch. */
export const ALBUM_PANELS=Object.freeze(GAMES.filter(g=>g.bindings?.album?.key).map(game=>({
 tab:gameAdminTab(game),gameId:game.id,settingKey:game.bindings.album.key,
 success:`Đã lưu bộ ảnh ${game.name}.`
})));
export const getAlbumPanel=tab=>ALBUM_PANELS.find(panel=>panel.tab===tab)||null;
