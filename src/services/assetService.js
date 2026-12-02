import {ALBUM_REFERENCES} from '../models/gameSettingsSchema.js';
/** Orchestrates image transformations and reference safety; repository is swappable. */
export function createAssetService({repository,slots,categories,defaultImage,renderSlotImage,getGameConfig,compressImage,makeImageId}){
 const slotIds=new Set(slots.map(slot=>slot.id));
 const categoryIds=new Set(categories.map(category=>category.id));
 const preset={id:'default-thom',name:'Ảnh chú Thơm (mặc định)',url:defaultImage,category:'shared',builtIn:true};
 async function loadAssets(){
  const rows=await repository.getAssetRows();
  const pairs=await Promise.all(rows.map(async row=>{
   try{return [row.slot,await renderSlotImage(row.url,row.transform)];}
   catch(error){console.warn('Không thể áp dụng crop cho',row.slot,error);return [row.slot,row.url];}
  }));
  return Object.fromEntries(pairs);
 }
 const loadGallery=async()=>[preset,...await repository.getGallery()];
 const loadAssignments=()=>repository.getAssignments();
 const loadAssignmentTransforms=()=>repository.getAssignmentTransforms();
 async function saveAssignment(slot,id,transform=null){
  if(!slotIds.has(slot))throw new Error('Vị trí ảnh không hợp lệ.');
  await repository.saveAssignment(slot,id,transform);
 }
 async function deleteImage(id){
  if(id===preset.id)throw new Error('Không thể xóa ảnh mặc định.');
  const assigned=await loadAssignments();
  if(Object.values(assigned).includes(id))throw new Error('Ảnh đang được sử dụng. Hãy đổi ảnh ở các vị trí liên quan trước khi xóa.');
  const [cfg,gallery]=await Promise.all([getGameConfig(),loadGallery()]);
  const current=gallery.find(im=>im.id===id);
  if(Object.values(cfg.unoAssets||{}).includes(current?.url))throw new Error('Ảnh đang dùng cho bộ bài UNO. Hãy đổi ảnh lá bài trước khi xóa.');
  for(const {key,label} of ALBUM_REFERENCES){
   if(cfg[key]?.some(entry=>entry.id===id))throw new Error(`Ảnh đang thuộc ${label}. Hãy bỏ ảnh khỏi album trước khi xóa.`);
  }
  await repository.deleteImage(id);
 }
 async function updateImageCategory(id,category){
  if(!categoryIds.has(category))throw new Error('Thư mục ảnh không hợp lệ.');
  if(id===preset.id)throw new Error('Ảnh mặc định không thể chuyển thư mục.');
  await repository.updateImageCategory(id,category);
 }
 async function uploadImage(file,category='shared'){
  const imageCategory=categoryIds.has(category)?category:'shared';
  const blob=await compressImage(file);
  const id=makeImageId();
  const name=file.name.replace(/\.[^.]+$/,'').slice(0,80)||'Ảnh chú Thơm';
  return repository.uploadImage({id,name,category:imageCategory,blob});
 }
 return {loadAssets,loadGallery,loadAssignments,loadAssignmentTransforms,saveAssignment,deleteImage,updateImageCategory,uploadImage};
}
