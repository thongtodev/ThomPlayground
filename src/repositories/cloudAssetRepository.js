/** Supabase image rows and storage. No View or browser storage imports. */
export function createCloudAssetRepository({request,validSession,supabaseUrl}){
 const token=()=>{
  const session=validSession();
  if(!session)throw new Error('Vui lòng đăng nhập lại.');
  return session.access_token;
 };
 const getAssetRows=async()=>{
  const rows=await request('/rest/v1/game_assets?select=slot,image_id,transform,game_images(image_url)');
  return rows.filter(x=>x.game_images?.image_url).map(x=>({slot:x.slot,url:x.game_images.image_url,transform:x.transform}));
 };
 const getGallery=async()=>{
  const rows=await request('/rest/v1/game_images?select=id,name,image_url,created_at,category&order=created_at.desc');
  return rows.map(x=>({id:x.id,name:x.name,url:x.image_url,category:x.category||'shared',builtIn:false}));
 };
 const getAssignments=async()=>{
  const rows=await request('/rest/v1/game_assets?select=slot,image_id');
  return Object.fromEntries(rows.map(x=>[x.slot,x.image_id]));
 };
 const getAssignmentTransforms=async()=>{
  const rows=await request('/rest/v1/game_assets?select=slot,transform');
  return Object.fromEntries(rows.filter(x=>x.transform).map(x=>[x.slot,x.transform]));
 };
 async function saveAssignment(slot,id,transform){
  const accessToken=token();
  if(!id||id==='default-thom'){
   await request(`/rest/v1/game_assets?slot=eq.${encodeURIComponent(slot)}`,{method:'DELETE',token:accessToken});
   return;
  }
  await request('/rest/v1/game_assets?on_conflict=slot',{
   method:'POST',token:accessToken,body:JSON.stringify({slot,image_id:id,transform}),
   extraHeaders:{'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},
  });
 }
 async function deleteImage(id){
  const accessToken=token();
  const rows=await request(`/rest/v1/game_images?id=eq.${encodeURIComponent(id)}&select=storage_path`,{token:accessToken});
  await request(`/rest/v1/game_images?id=eq.${encodeURIComponent(id)}`,{method:'DELETE',token:accessToken});
  if(rows?.[0]?.storage_path){
   await request(`/storage/v1/object/game-images/${rows[0].storage_path}`,{method:'DELETE',token:accessToken});
  }
 }
 async function updateImageCategory(id,category){
  await request(`/rest/v1/game_images?id=eq.${encodeURIComponent(id)}`,{
   method:'PATCH',token:token(),body:JSON.stringify({category}),
   extraHeaders:{'Content-Type':'application/json',Prefer:'return=minimal'},
  });
 }
 async function uploadImage({id,name,category,blob}){
  const accessToken=validSession()?.access_token;
  if(!accessToken)throw new Error('Vui lòng đăng nhập để tải ảnh.');
  const path=`${id}.webp`;
  await request(`/storage/v1/object/game-images/${path}`,{
   method:'POST',token:accessToken,body:blob,
   extraHeaders:{'Content-Type':'image/webp','x-upsert':'false'},
  });
  const url=`${supabaseUrl}/storage/v1/object/public/game-images/${path}`;
  try{
   await request('/rest/v1/game_images',{
    method:'POST',token:accessToken,
    body:JSON.stringify({id,name,image_url:url,storage_path:path,category}),
    extraHeaders:{'Content-Type':'application/json',Prefer:'return=minimal'},
   });
  }catch(error){
   await request(`/storage/v1/object/game-images/${path}`,{method:'DELETE',token:accessToken}).catch(()=>{});
   throw error;
  }
  return {id,name,url,category};
 }
 return {getAssetRows,getGallery,getAssignments,getAssignmentTransforms,saveAssignment,deleteImage,updateImageCategory,uploadImage};
}
