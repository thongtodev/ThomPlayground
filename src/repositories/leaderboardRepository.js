import {localRankings} from '../gameRankings.js';

export const LOCAL_BOARD_KEY='thom-local-leaderboards-v1';
const readJson=(storage,key,fallback)=>{
  try{return JSON.parse(storage()?.getItem(key))||fallback;}catch{return fallback;}
};

/** Two persistence adapters with the exact same public operations and data shapes. */
export function createLeaderboardRepository({cloud,request,storage=()=>globalThis.localStorage,dev=false,randomId,now=()=>new Date()}) {
  const rpc=(name,body)=>request(`/rest/v1/rpc/${name}`,{method:'POST',body:JSON.stringify(body),extraHeaders:{'Content-Type':'application/json'}});

  async function submit(payload){
    if(payload.game_id==='piano'&&payload.details?.rules!==4)throw Error('Phiên bản điểm không phù hợp');
    if(payload.game_id==='note-highway'&&payload.details?.rules!==1)throw Error('Phiên bản điểm không phù hợp');
    if(cloud){
      if(payload.game_id==='piano'){const d=payload.details;await rpc('piano_verse_score',{h:d.id,r:d.songRevision,v:d.verse,cr:d.rev,player:payload.player_id,nickname:payload.player_name,p:d.Perfect,g:d.Good,b:d.Bad,miss:d.Miss,wrong:d.Wrong,combo:d.maxCombo});return payload;}
      if(payload.game_id==='note-highway'){
        const d=payload.details,base={c:d.chartId,player:payload.player_id,nickname:payload.player_name,p:d.Perfect,g:d.Good,b:d.Bad,miss:d.Miss,wrong:d.Wrong};
        // Fever needs migration 1.71.6, hearts and the held-key combo 1.71.5; before them, the older functions.
        try{await rpc('note_highway_score',{...base,combo:d.maxCombo,hearts:d.hearts||0,fever:d.fever||0});}
        catch{try{await rpc('note_highway_score',{...base,combo:d.maxCombo,hearts:d.hearts||0});}
        catch{await rpc('note_highway_score',{...base,combo:Math.min(d.maxCombo,d.units??d.maxCombo)});}}
        return payload;
      }
      await request('/rest/v1/game_leaderboards',{method:'POST',body:JSON.stringify(payload),extraHeaders:{'Content-Type':'application/json',Prefer:'return=minimal'}});
      return payload;
    }
    if(!dev)throw new Error('Bảng xếp hạng online chưa được kết nối.');
    const rows=readJson(storage,LOCAL_BOARD_KEY,[]);
    rows.push({...payload,id:randomId(),created_at:now().toISOString()});
    storage()?.setItem(LOCAL_BOARD_KEY,JSON.stringify(rows));
    return payload;
  }

  async function loadGameRankings(gameId,album=[],viewer){
    if(cloud&&gameId==='piano')return rpc('piano_verse_ranking',{p_player:viewer});
    if(cloud&&gameId==='note-highway')return rpc('note_highway_ranking',{p_player:viewer});
    if(cloud)return rpc('ranking_summary',{p_game:gameId,p_player:viewer});
    return localRankings(gameId,readJson(storage,LOCAL_BOARD_KEY,[]).filter(r=>(gameId!=='piano'||r.details?.rules===4)&&(gameId!=='note-highway'||r.details?.rules===1)),album,viewer).map(({breakdown,...summary})=>summary);
  }

  async function loadRankingDetails(game,who,album=[],page=0){
    const offset=page*12;
    if(cloud&&game==='piano'){const rows=await request('/rest/v1/piano_verse_scores?select=score,verse,piano_songs!inner(metadata)&player_id=eq.'+encodeURIComponent(who)+'&order=score.desc,song_id,verse&limit=13&offset='+offset);return rows.map(r=>({variant:r.piano_songs.metadata.title+' · '+(Number(r.verse)===2?'Crown':'Star'),best:r.score}));}
    if(cloud&&game==='note-highway'){const rows=await request('/rest/v1/note_highway_scores?select=best_score,rank,piano_songs!inner(metadata)&player_id=eq.'+encodeURIComponent(who)+'&order=best_score.desc,song_id&limit=13&offset='+offset);return rows.map(r=>({variant:r.piano_songs.metadata.title+' · Hạng '+r.rank,best:r.best_score}));}
    if(cloud&&game==='jigsaw')return rpc('jigsaw_detail_page',{p_who:who,p_offset:offset});
    if(cloud)return rpc('ranking_detail_page',{p_game:game,p_who:who,p_offset:offset});
    const records=readJson(storage,LOCAL_BOARD_KEY,[]).filter(r=>r.game_id===game&&(game!=='piano'||r.details?.rules===4)&&(game!=='note-highway'||r.details?.rules===1)&&(r.player_id||'legacy:'+r.player_name.trim().toLowerCase())===who);
    const [player]=localRankings(game,records,album,who);
    const layouts=new Map();
    if(game==='jigsaw'){
      for(const r of records){
        if(r.metric_kind!=='steps'||!Number.isFinite(Number(r.metric_value))||r.metric_value<0)continue;
        const key=r.details?.layout==='board'?'board_best':'tray_best';
        const entry=layouts.get(r.variant)||{};
        entry[key]=Math.min(entry[key]??Infinity,Number(r.metric_value));layouts.set(r.variant,entry);
      }
    }
    const indices=new Map(album.map((img,i)=>[img.id,i]));
    const order=v=>(game==='onet'||game==='miner'||game==='thom-diamond')?Number(v.slice(6)):indices.get(v.replace(/-(easy|hard)$/,''))??({easy:1,medium:2,hard:3,expert:4}[v]||0);
    return Object.entries(player?.breakdown||{}).sort(([a],[b])=>order(a)-order(b)||a.localeCompare(b,'vi',{numeric:true}))
      .slice(offset,offset+13).map(([variant,best])=>({variant,best,...layouts.get(variant)}));
  }
  return {submit,loadGameRankings,loadRankingDetails};
}
