/** Read/write game settings without importing UI, models or auth implementation. */
export const GAME_SETTINGS_STORAGE_KEY='thom-game-features-v12';

export function createSettingsRepository({cloud,request,validSession,storage=()=>globalThis.localStorage,dev=false}) {
  async function readSettings(){
    if(cloud){
      const rows=await request('/rest/v1/game_settings?select=key,value');
      return Object.fromEntries(rows.map(r=>[r.key,r.value]));
    }
    try{return JSON.parse(storage()?.getItem(GAME_SETTINGS_STORAGE_KEY))||{};}catch{return null;}
  }
  async function writeSetting(key,value,{current}={}){
    if(cloud){
      const s=validSession();if(!s)throw new Error('Phiên đăng nhập hết hạn');
      await request('/rest/v1/game_settings?on_conflict=key',{method:'POST',token:s.access_token,body:JSON.stringify({key,value}),extraHeaders:{'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'}});
      return;
    }
    if(!dev)throw new Error('Cần kết nối Supabase để quản trị bản public');
    // Persist only known settings supplied by the service; never perform an implicit schema migration.
    const settings=current??await readSettings();
    storage()?.setItem(GAME_SETTINGS_STORAGE_KEY,JSON.stringify({...settings,[key]:value}));
  }
  return {readSettings,writeSetting};
}
