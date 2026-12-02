import {request as defaultRequest} from '../infrastructure/supabase/client.js';

/** Session format and key intentionally unchanged for legacy Admin sessions. */
export const ADMIN_SESSION_KEY='thom-admin-session-v2';

export function createAdminAuthService({request,storage=()=>globalThis.sessionStorage,now=()=>Date.now()}) {
  function getSession() {try{return JSON.parse(storage()?.getItem(ADMIN_SESSION_KEY));}catch{return null;}}
  function signOut() {storage()?.removeItem(ADMIN_SESSION_KEY);}
  function validSession(){const s=getSession();return s && s.expires_at>now()+10000?s:null;}
  async function signIn(email,password){
    const result=await request('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email,password}),extraHeaders:{'Content-Type':'application/json'}});
    const session={access_token:result.access_token,expires_at:now()+result.expires_in*1000,email:result.user?.email};
    const allowed=await request('/rest/v1/rpc/is_game_admin',{method:'POST',token:session.access_token,body:'{}',extraHeaders:{'Content-Type':'application/json'}});
    if(allowed!==true)throw new Error('Tài khoản này không có quyền quản trị.');
    storage()?.setItem(ADMIN_SESSION_KEY,JSON.stringify(session));
    return session;
  }
  async function verifyAdmin(){
    const s=validSession();if(!s)return false;
    try{return (await request('/rest/v1/rpc/is_game_admin',{method:'POST',token:s.access_token,body:'{}',extraHeaders:{'Content-Type':'application/json'}}))===true;}
    catch{return false;}
  }
  return {getSession,signOut,validSession,signIn,verifyAdmin};
}

const auth = createAdminAuthService({request:defaultRequest});
export const {getSession,signOut,validSession,signIn,verifyAdmin}=auth;
