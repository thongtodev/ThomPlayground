/** One declarative contract for Admin inputs and for writes made by services. */
import {GAMES} from '../../games/catalog.js';
import {METRICS} from '../../models/achievementCatalog.js';
import {youtubeEmbed} from '../../core/validation/youtube.js';

export const ADMIN_FIELD_SCHEMAS=Object.freeze({
 moleAppearance:{
  title:'Hiển thị bàn Tặng dép',
  note:'Chú Thơm có thể trồi cao và tràn sang ô bên cạnh mà không bị cắt đầu. Kích thước từng lỗ vẫn cố định; trên điện thoại bàn tự thu theo màn hình.',
  submitLabel:'Lưu kích thước',success:'Đã lưu kích thước Tặng dép.',className:'mole-appearance-settings',fields:[
   {key:'characterScale',label:'Kích thước chú Thơm',type:'range',min:70,max:180,step:5,suffix:'%'},
   {key:'boardWidth',label:'Độ rộng bàn chơi',type:'range',min:400,max:900,step:20,suffix:'px'},
  ]
 },
 radio:{
  title:'Cài đặt Thơm Radio',
  note:'Nhúng video hoặc playlist YouTube chính thức. Trình phát vẫn hiện khi người dùng chơi game.',
  submitLabel:'Lưu playlist',success:'Đã lưu Thơm Radio.',className:'radio-settings',fields:[
   {key:'enabled',label:'Bật trình phát nhạc',type:'checkbox'},
   {key:'title',label:'Tên trình phát',type:'text',required:true,maxLength:70},
   {key:'youtubeUrl',label:'URL video hoặc playlist YouTube',type:'url',maxLength:1000,placeholder:'https://www.youtube.com/playlist?list=...',validate:'youtube'},
  ]
 },
 noteHighway:{
  title:'Màn chơi Đêm Diễn Của Thơm',
  note:'Khi bật, điện thoại và máy tính bảng phải xoay ngang mới chơi được: game tự mở toàn màn hình và xoay ngang nếu máy cho phép, còn không thì nhắc người chơi xoay máy. Máy tính không bị ảnh hưởng.',
  submitLabel:'Lưu cài đặt màn chơi',success:'Đã lưu cài đặt Đêm Diễn Của Thơm.',className:'note-highway-settings',fields:[
   {key:'lockLandscape',label:'Khóa màn hình ngang trên điện thoại',type:'checkbox'},
  ]
 }
});

export const ACHIEVEMENT_FIELDS=Object.freeze([
 {key:'title',label:'Tên thành tựu',type:'text',required:true,maxLength:70},
 {key:'description',label:'Mô tả',type:'text',required:true,maxLength:140},
 {key:'icon',label:'Biểu tượng',type:'select',options:[['medal','Huy chương'],['brain','Bộ não'],['grid','Bàn lưới'],['trophy','Cúp'],['star','Ngôi sao'],['crown','Vương miện'],['gem','Kim cương'],['flame','Ngọn lửa'],['zap','Tia chớp'],['puzzle','Mảnh ghép'],['bomb','Bom'],['slipper','Dép'],['flag','Cờ'],['target','Mục tiêu'],['link','Kết nối'],['rocket','Tên lửa'],['book','Sách'],['eye','Đôi mắt'],['sparkles','Lấp lánh'],['tic','X O'],['connect4','Bốn quân']]},
 {key:'tier',label:'Hạng huy hiệu',type:'select',options:[['bronze','Đồng'],['silver','Bạc'],['gold','Vàng'],['legendary','Kim cương']]},
 {key:'game',label:'Trò chơi',type:'select',options:()=>[...GAMES.map(game=>[game.id,game.name]),['all','Toàn hệ thống']]},
 {key:'metric',label:'Điều kiện',type:'select',options:()=>METRICS},
 {key:'target',label:'Mốc đạt',type:'number',required:true,min:1,max:100000,step:1,readOnlyWhen:r=>r.id==='all-nine'}
]);

const isRecord=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const gameIds=new Set(GAMES.map(g=>g.id));
const metricIds=new Set(METRICS.map(([id])=>id));
const tierIds=new Set(ACHIEVEMENT_FIELDS.find(f=>f.key==='tier').options.map(([id])=>id));
const safeString=(value,max)=>typeof value==='string'&&value.length<=max;

/** Returns field-specific error messages. Never edits or silently coerces persisted values. */
export function validateField(field,value){
 if(field.type==='checkbox')return typeof value==='boolean'?'':'Phải là giá trị bật hoặc tắt.';
 if(field.type==='range'||field.type==='number'){
  if(typeof value!=='number'||!Number.isFinite(value)||!Number.isInteger(value))return 'Vui lòng nhập số nguyên hợp lệ.';
  if(value<field.min||value>field.max)return `Giá trị phải từ ${field.min} đến ${field.max}.`;
  if(field.step&&((value-field.min)%field.step!==0))return `Giá trị phải theo bước ${field.step}.`;
  return '';
 }
 if(field.type==='select'){
  const options=typeof field.options==='function'?field.options():field.options;
  return options.some(([id])=>id===value)?'':'Lựa chọn không hợp lệ.';
 }
 if(!safeString(value,field.maxLength??1000))return `Nội dung vượt quá ${field.maxLength??1000} ký tự.`;
 if(field.required&&!value.trim())return 'Không được để trống.';
 if(field.validate==='youtube'&&value.trim()&&!youtubeEmbed(value.trim()))return 'Đường dẫn YouTube chưa hợp lệ.';
 return '';
}

export function validateAdminSetting(key,value){
 const errors={};
 if(key==='moleAppearance'||key==='radio'||key==='noteHighway'){
  const schema=ADMIN_FIELD_SCHEMAS[key];
  if(!isRecord(value))return {value:'Dữ liệu cấu hình không hợp lệ.'};
  for(const field of schema.fields){const err=validateField(field,value[field.key]);if(err)errors[field.key]=err;}
  if(Object.keys(value).some(k=>!schema.fields.some(field=>field.key===k)))errors.value='Có trường cấu hình không được đăng ký.';
 } else if(key==='gameAvailability'){
  if(!isRecord(value))return {value:'Dữ liệu bật/tắt game không hợp lệ.'};
  for(const [id,enabled] of Object.entries(value))if(!gameIds.has(id)||typeof enabled!=='boolean')errors[id]=`Trạng thái game ${id} không hợp lệ.`;
 } else if(key==='rewards'){
  if(!Array.isArray(value))return {value:'Danh sách thành tựu không hợp lệ.'};
  const seen=new Set();
  for(const [index,reward] of value.entries()){
   if(!isRecord(reward)){errors[index]='Thành tựu không hợp lệ.';continue;}
   if(typeof reward.id!=='string'||!reward.id.trim()||reward.id.length>128||seen.has(reward.id))errors[`${index}.id`]='ID thành tựu trống, trùng hoặc quá dài.';
   seen.add(reward.id);
   for(const field of ACHIEVEMENT_FIELDS){
    const err=validateField(field,reward[field.key]);if(err)errors[`${index}.${field.key}`]=err;
   }
   if(!/^[a-z0-9-]{1,48}$/.test(reward.icon||''))errors[`${index}.icon`]='Tên icon không hợp lệ.';
   if(!gameIds.has(reward.game)&&reward.game!=='all')errors[`${index}.game`]='Game chưa được đăng ký.';
   if(!metricIds.has(reward.metric))errors[`${index}.metric`]='Chỉ số chưa được đăng ký.';
   if(!tierIds.has(reward.tier))errors[`${index}.tier`]='Hạng huy hiệu không hợp lệ.';
  }
 }
 // Other settings have specialized editors and validators; do not alter legacy payloads here.
 return errors;
}
export function assertAdminSettingValid(key,value){
 const errors=validateAdminSetting(key,value);
 if(Object.keys(errors).length)throw new Error(`Cấu hình ${key} chưa hợp lệ: ${Object.values(errors)[0]}`);
 return value;
}

export const getAchievementFilterOptions=()=>[['all','Tất cả trò chơi'],...GAMES.map(game=>[game.id,game.name]),['global','Toàn hệ thống']];
