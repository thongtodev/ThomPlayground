/** One stable local progress key across releases (no destructive migration). */
export const PROGRESS_STORAGE_KEY='thom-progress-v12';
export function createProgressRepository({storage=()=>globalThis.localStorage}={}){
 function getProgress(){
  try{
   const p=JSON.parse(storage()?.getItem(PROGRESS_STORAGE_KEY))||{};
   const unlocked={...(p.unlocked||{})};
   delete unlocked['all-six'];
   return {...p,metrics:p.metrics||{},completed:p.completed||[],unlocked,puzzleCollection:p.puzzleCollection||{},jigsawCollection:p.jigsawCollection||{}};
  }catch{return {metrics:{},completed:[],unlocked:{},puzzleCollection:{},jigsawCollection:{}};}
 }
 const saveProgress=progress=>storage().setItem(PROGRESS_STORAGE_KEY,JSON.stringify(progress));
 return {getProgress,saveProgress};
}
