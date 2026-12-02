/** Domain validation and payload mapping, independent of the transport adapter. */
export function createLeaderboardService({repository,players}) {
  async function submitLeaderboardEntry(entry,playerName){
    const name=players.setPlayerName(playerName);
    if(name.length<2)throw new Error('Tên cần có ít nhất 2 ký tự.');
    const payload={
      game_id:entry.gameId,player_id:players.getPlayerId(),variant:String(entry.variant||'default').slice(0,100),
      variant_label:String(entry.variantLabel||'Mặc định').slice(0,80),player_name:name,
      metric_kind:entry.metricKind,metric_value:Number(entry.metricValue),
      metric_label:String(entry.metricLabel||entry.metricValue).slice(0,60),
      details:entry.details&&typeof entry.details==='object'?entry.details:{},
    };
    if(!Number.isFinite(payload.metric_value)||payload.metric_value<0||payload.metric_value>1000000000)throw new Error('Thành tích không hợp lệ.');
    if(!['score','time','steps','reaction','wins'].includes(payload.metric_kind))throw new Error('Kiểu thành tích không hợp lệ.');
    return repository.submit(payload);
  }
  const loadGameRankings=(gameId,album=[],viewer=players.getPlayerId())=>repository.loadGameRankings(gameId,album,viewer);
  const loadRankingDetails=(game,who,album=[],page=0)=>repository.loadRankingDetails(game,who,album,page);
  return {submitLeaderboardEntry,loadGameRankings,loadRankingDetails};
}
