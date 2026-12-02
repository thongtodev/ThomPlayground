/** IndexedDB image rows + localStorage slot mappings. No View or Supabase imports. */
export const IMAGE_DB_NAME='thom-assets-v2';
export const IMAGE_STORE_NAME='images';
export const ASSET_MAP_KEY='thom-assets-assignments-v2';
export const ASSET_TRANSFORMS_KEY='thom-assets-transforms-v15';

export function createLocalAssetRepository({
 storage=()=>globalThis.localStorage,
 indexedDb=()=>globalThis.indexedDB,
 encodeImage,
}={}){
 const parse=(key)=>{try{return JSON.parse(storage()?.getItem(key))||{};}catch{return {};}};
 const save=(key,value)=>storage().setItem(key,JSON.stringify(value));
 const getAssignments=()=>{
  const map=parse(ASSET_MAP_KEY);
  // Preserve pre-existing upgrade behavior for retired hammer icon.
  if(Object.hasOwn(map,'icon-hammer')){delete map['icon-hammer'];save(ASSET_MAP_KEY,map);}
  return map;
 };
 function openDb(){return new Promise((resolve,reject)=>{
  const req=indexedDb().open(IMAGE_DB_NAME,1);
  req.onupgradeneeded=()=>req.result.createObjectStore(IMAGE_STORE_NAME,{keyPath:'id'});
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
 });}
 async function dbAction(mode,operation,value){
  const db=await openDb();
  return new Promise((resolve,reject)=>{
   const tx=db.transaction(IMAGE_STORE_NAME,mode);
   const req=tx.objectStore(IMAGE_STORE_NAME)[operation](value);
   req.onsuccess=()=>resolve(req.result);
   req.onerror=()=>reject(req.error);
   tx.oncomplete=()=>db.close();
   tx.onerror=()=>{db.close();reject(tx.error);};
   tx.onabort=()=>{db.close();reject(tx.error);};
  });
 }
 async function getGallery(){return await dbAction('readonly','getAll');}
 async function getAssetRows(){
  const [gallery,map]=await Promise.all([getGallery(),getAssignments()]);
  const lookup=new Map(gallery.map(x=>[x.id,x.url]));
  const transforms=parse(ASSET_TRANSFORMS_KEY);
  return Object.entries(map).filter(([,id])=>lookup.has(id)).map(([slot,id])=>({slot,url:lookup.get(id),transform:transforms[slot]}));
 }
 function getAssignmentTransforms(){return parse(ASSET_TRANSFORMS_KEY);}
 async function saveAssignment(slot,id,transform){
  const map=getAssignments(),transforms=getAssignmentTransforms();
  if(!id||id==='default-thom')delete map[slot];else map[slot]=id;
  if(transform&&id&&id!=='default-thom')transforms[slot]=transform;else delete transforms[slot];
  save(ASSET_MAP_KEY,map);save(ASSET_TRANSFORMS_KEY,transforms);
 }
 async function deleteImage(id){await dbAction('readwrite','delete',id);}
 async function updateImageCategory(id,category){
  const image=await dbAction('readonly','get',id);
  if(!image)throw new Error('Không tìm thấy ảnh trong thư viện.');
  await dbAction('readwrite','put',{...image,category});
 }
 async function uploadImage({id,name,category,blob}){
  const url=await encodeImage(blob);
  await dbAction('readwrite','put',{id,name,url,category,createdAt:Date.now()});
  return {id,name,url,category};
 }
 return {getGallery,getAssetRows,getAssignments,getAssignmentTransforms,saveAssignment,deleteImage,updateImageCategory,uploadImage};
}
