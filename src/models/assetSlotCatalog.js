/** Stable slot IDs live here; game card slots are derived from the registry. */
import {GAMES} from '../games/catalog.js';
export const DEFAULT_IMAGE='/assets/thom-avatar.png';
const EXTRA_SLOTS = [
  {id:'icon-miner',label:'Biểu tượng Đào Dép Đi!',section:'Đào Dép Đi!',hint:'Ảnh PNG/WebP rõ chủ thể; nên dùng nền trong suốt'},
  {id:'miner-character',label:'Nhân vật chú Thơm',section:'Đào Dép Đi!',hint:'Ảnh PNG/WebP rõ chủ thể; nên dùng nền trong suốt'},
  {id:'miner-slipper',label:'Dép thường',section:'Đào Dép Đi!',hint:'Ảnh PNG/WebP rõ chủ thể; nên dùng nền trong suốt'},
  {id:'miner-pair',label:'Dép đôi',section:'Đào Dép Đi!',hint:'Ảnh PNG/WebP rõ chủ thể; nên dùng nền trong suốt'},
  {id:'miner-gold',label:'Dép vàng',section:'Đào Dép Đi!',hint:'Ảnh PNG/WebP rõ chủ thể; nên dùng nền trong suốt'},
  {id:'miner-mic',label:'Micro',section:'Đào Dép Đi!',hint:'Ảnh PNG/WebP rõ chủ thể; nên dùng nền trong suốt'},
  {id:'miner-rock',label:'Đá nhỏ',section:'Đào Dép Đi!',hint:'Ảnh PNG/WebP rõ chủ thể; nên dùng nền trong suốt'},
  {id:'miner-boulder',label:'Đá lớn',section:'Đào Dép Đi!',hint:'Ảnh PNG/WebP rõ chủ thể; nên dùng nền trong suốt'},
  {id:'miner-clock',label:'Đồng hồ',section:'Đào Dép Đi!',hint:'Ảnh PNG/WebP rõ chủ thể; nên dùng nền trong suốt'},
  {id:'miner-magnet',label:'Nam châm',section:'Đào Dép Đi!',hint:'Ảnh PNG/WebP rõ chủ thể; nên dùng nền trong suốt'},
  {id:'miner-boost',label:'Dép đặc biệt (tăng lực)',section:'Đào Dép Đi!',hint:'Ảnh PNG/WebP rõ chủ thể; nên dùng nền trong suốt'},
  {id:'hero', label:'Banner trang chủ', section:'Trang chủ', hint:'Ảnh hiển thị bên phải banner trang chủ, ưu tiên ảnh nền trong suốt'},
  {id:'connect4-red', label:'Quân Đỏ', section:'Bốn Quân Nhà Thơm', hint:'Ảnh chân dung tròn, viền đỏ; hiển thị trong quân cờ'},
  {id:'connect4-yellow', label:'Quân Vàng', section:'Bốn Quân Nhà Thơm', hint:'Ảnh biểu cảm khác quân Đỏ, viền vàng; hiển thị trong quân cờ'},
  {id:'simon-1', label:'Biểu cảm 1 · Nắng', section:'Nhớ Lời Thơm', hint:'Ảnh vuông hoặc chân dung, dùng cho nút ghi nhớ số 1'},
  {id:'simon-2', label:'Biểu cảm 2 · Hoa', section:'Nhớ Lời Thơm', hint:'Ảnh vuông hoặc chân dung, dùng cho nút ghi nhớ số 2'},
  {id:'simon-3', label:'Biểu cảm 3 · Tim', section:'Nhớ Lời Thơm', hint:'Ảnh vuông hoặc chân dung, dùng cho nút ghi nhớ số 3'},
  {id:'simon-4', label:'Biểu cảm 4 · Nhạc', section:'Nhớ Lời Thơm', hint:'Ảnh vuông hoặc chân dung, dùng cho nút ghi nhớ số 4'},
  {id:'mines', label:'Mìn / sticker bất ngờ', section:'Dò mìn', hint:'Hiển thị khi người chơi mở trúng mìn'},
  {id:'mole', label:'Chú Thơm (đã tách nền)', section:'Tặng dép', hint:'Dùng PNG/WebP trong suốt; khung lỗ có viền, nhân vật không có nền'},
  {id:'tic-x', label:'Quân X', section:'Thơm X Thơm O', hint:'Ảnh quân X dùng cho cả 3×3 và 10×10; không làm giãn ô'},
  {id:'tic-o', label:'Quân O', section:'Thơm X Thơm O', hint:'Ảnh quân O dùng cho cả 3×3 và 10×10; không làm giãn ô'},
  {id:'reaction-bomb', label:'Bẫy bom phản xạ', section:'Nhanh Tay Bắt Thơm', hint:'Ảnh bẫy cần tránh chạm trong thử thách phản xạ'},
  {id:'reaction', label:'Tín hiệu BẤM NGAY', section:'Nhanh Tay Bắt Thơm', hint:'Ảnh xuất hiện khi được phép chạm'},
  {id:'puzzle-1', label:'Ảnh ghép số 1 (dự phòng)', section:'Ghép Thơm Đi!', hint:'Nên dùng ảnh vuông tối thiểu 1000 × 1000'},
  {id:'puzzle-2', label:'Ảnh ghép số 2 (dự phòng)', section:'Ghép Thơm Đi!', hint:'Nên dùng ảnh vuông tối thiểu 1000 × 1000'},
  {id:'puzzle-3', label:'Ảnh ghép số 3 (dự phòng)', section:'Ghép Thơm Đi!', hint:'Nên dùng ảnh vuông tối thiểu 1000 × 1000'},
  ...[
   ['logo','Logo'],['home','Trang chủ'],['connect4','Bốn Quân Nhà Thơm'],['simon','Nhớ Lời Thơm'],['jigsaw','Mảnh Ghép Nhà Thơm'],['sound-on','Bật âm thanh'],['sound-off','Tắt âm thanh'],
   ['mines','Dò mìn'],['mole','Tặng dép'],['tic','Thơm X Thơm O'],['reaction','Nhanh Tay Bắt Thơm'],['puzzle','Ghép Thơm Đi!'],['onet','Nối Thơm Đi!'],
   ['bomb','Bom Tặng dép'],['slipper','Con trỏ dép'],['trophy','Thành tựu'],['gallery','Bộ sưu tập'],['radio','Thơm Radio'],['flag','Cắm cờ'],
   ['play','Bắt đầu'],['pause','Tạm dừng'],['reset','Chơi lại'],['lock','Khóa ảnh'],['micro','Micro']
  ].map(([id,label])=>({id:`icon-${id}`,label:`Icon · ${label}`,section:'Icon / Biểu tượng',hint:'PNG/WebP nền trong suốt, hiển thị thay cho icon mặc định'})),
];

export const ASSET_SLOTS = [
 ...GAMES.map(game=>({id:`card-${game.id}`,label:`Thẻ ${game.name}`,section:'Thẻ game',hint:`Ảnh đại diện ${game.name} trên trang chủ`})),
 ...EXTRA_SLOTS,
];
