import {useTerminology} from './mvc/terminology/views/TerminologyProvider.jsx';
import {label,unit} from './mvc/terminology/controller/terminologyController.js';
import {displayGameText,resultMetricUnit} from './displayTerminology.js';
import {ResultEffects,ResultStars,CountUp} from './effects/GameEffects.jsx';
import {isCelebration} from './effects/effectRules.js';
import RankedBoard from './RankedBoard';
import {levelLabel} from './levelLabels';
import React, {useEffect, useState} from 'react';
import {createPortal} from 'react-dom';
import Icon from './Icon';
import {getPlayerName, getPersonalHistory, setPlayerName, submitLeaderboardEntry} from './leaderboards';

const asDepText = (value,gameId,model) => displayGameText(value,gameId,{model});
const resultText=(game,value,model)=>asDepText(value,game,model);
const formatDate = value => {
  try { return new Date(value).toLocaleString('vi-VN', {day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}); } catch { return ''; }
};

export function LeaderboardResultModal({playSound,onViewAlbum,albums,result,onClose,onRestart,onOpenBoard}) {
  const terminology=useTerminology();
  const [name,setName] = useState(getPlayerName());
  const [sending,setSending] = useState(false);
  const [sent,setSent] = useState(false);
  const [message,setMessage] = useState('');
  const [recentRuns,setRecentRuns] = useState([]);
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousOverscroll = document.body.style.overscrollBehavior;
    const appRoot = document.querySelector('.app-shell');
    const previousInert = appRoot?.inert ?? false;
    const previousAriaHidden = appRoot?.getAttribute('aria-hidden');
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
    if (appRoot) { appRoot.inert = true; appRoot.setAttribute('aria-hidden', 'true'); }
    const handleKeyDown = event => { if (event.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.overscrollBehavior = previousOverscroll;
      if (appRoot) {
        appRoot.inert = previousInert;
        if (previousAriaHidden === null) appRoot.removeAttribute('aria-hidden');
        else appRoot.setAttribute('aria-hidden', previousAriaHidden);
      }
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);
  useEffect(() => { setRecentRuns(getPersonalHistory(result.gameId,result.variant).slice(0,3)); }, [result.gameId,result.variant]);
  const submit = async event => {
    event.preventDefault();
    if (!result.eligible || sending || sent) return;
    setSending(true);setMessage('');
    try {
      await submitLeaderboardEntry(result,name);
      setName(getPlayerName());setSent(true);setMessage('Đã ghi nhận kỷ lục của bạn!');
    } catch(error) { setMessage(error.message || 'Chưa gửi được kỷ lục.'); }
    finally { setSending(false); }
  };
  const share = async () => {
    const text = `${result.gameName} · ${resultText(result.gameId,result.summary,terminology)} — Thơm Playground`;
    try {
      if (navigator.share) await navigator.share({title:'Kỷ lục Thơm Playground',text,url:location.href});
      else { await navigator.clipboard.writeText(text);setMessage('Đã sao chép kết quả để chia sẻ.'); }
    } catch {}
  };
  return createPortal(<div className="overlay leaderboard-overlay" role="dialog" aria-modal="true" aria-label={`Kết quả và ${label('ranking',terminology)}`} onClick={onClose}>
    <div className={`result-card leaderboard-result-card ${isCelebration(result)?'is-win':'is-loss'}`} onClick={event=>event.stopPropagation()}>
      <button type="button" className="close-modal leaderboard-result-close" onClick={onClose} aria-label="Đóng kết quả"><Icon name="close" size={18}/></button>
      <ResultEffects result={result} playSound={playSound}/>{result.gameId==='mole'&&result.metricValue>0&&<div className="game-loot" aria-hidden="true">{[0,1,2,3,4].map(i=><img key={i} src="/assets/slipper-cursor.png" alt="" style={{'--start-x':`${(i-2)*42}px`,animationDelay:`${i*.05}s`}}/>)}</div>}{!['tic','connect4'].includes(result.gameId)&&<div className="game-result-count"><CountUp value={result.metricValue} playSound={playSound}/><small> {resultMetricUnit(result.gameId,result.metricKind,terminology)}</small></div>}<div className="leaderboard-result-scroll"><div className="leaderboard-result-top"><span className={`leaderboard-result-icon fx-result-icon ${isCelebration(result)?'':'is-loss'}`}><Icon name={isCelebration(result)?'trophy':'rotate'} size={38}/></span>{Number(result.details?.stars)>0&&<ResultStars count={result.details.stars} playSound={playSound}/>}<span className="eyebrow">{result.gameName}</span><h2>{result.title || 'Ván chơi kết thúc!'}</h2><p>{resultText(result.gameId,result.summary,terminology)}</p>{onViewAlbum&&<button type="button" className="primary-button miner-view-album" onClick={onViewAlbum}><Icon name="gallery" size={20}/> Xem bộ sưu tập</button>}</div>
      <div className="leaderboard-personal-best"><span><small>{label('personalRecord',terminology)}</small><b>{resultText(result.gameId,result.personalBest?.metricLabel || (result.eligible ? result.metricLabel : 'Chưa có'),terminology)}</b></span><span className="leaderboard-personal-badge"><Icon name="star" size={13}/> Cá nhân</span></div>
      {result.eligible ? <form className="leaderboard-submit-form" onSubmit={submit}>
        <label htmlFor="leaderboard-player-name">Tên của bạn</label>
        <input id="leaderboard-player-name" value={name} onChange={e=>setName(e.target.value)} maxLength={24} minLength={2} placeholder="Nhập tên hiển thị" required/>
        <button className="primary-button" type="submit" disabled={sending||sent||name.trim().length<2}>{sent?<><Icon name="check" size={16}/> Đã gửi kỷ lục</>:sending?'Đang gửi…':<><Icon name="trophy" size={16}/> Gửi kỷ lục</>}</button>
      </form> : <div className="leaderboard-ineligible">Ván này chưa đủ điều kiện ghi bảng xếp hạng. Bạn vẫn có thể xem bàn chơi và thử lại.</div>}
      {message&&<p className={`leaderboard-message ${sent?'success':''}`} role="status">{message}</p>}
      {recentRuns.length>0&&<section className="leaderboard-result-history"><b>Ván gần đây của bạn</b>{recentRuns.map(run=><div key={run.id}><span>{formatDate(run.playedAt)}</span><strong>{asDepText(run.metricLabel,run.gameId,terminology)}</strong></div>)}</section>}
      <div className="leaderboard-result-board"><RankedBoard game={result.gameId} album={albums[result.gameId]} revision={sent?1:0}/><button className="secondary-button" type="button" onClick={onOpenBoard}>{`Xem ${label('ranking',terminology).toLocaleLowerCase('vi-VN')}`}</button></div>
      </div>
      <div className="leaderboard-result-actions"><button type="button" className="secondary-button" onClick={onClose}>Xem bàn</button><button type="button" className="secondary-button" onClick={share}>Chia sẻ</button><button type="button" className="primary-button" onClick={onRestart}><Icon name="rotate" size={16}/> Ván mới</button></div>
    </div>
  </div>, document.body);
}

export default function LeaderboardPage({games,onHome,albums,onetTotal}) {
  const terminology=useTerminology();
  const requested=new URLSearchParams(window.location.search).get('game');
  const [choice,setGameId]=useState(requested);
  const game=games.find(item=>item.id===choice)||games[0];
  const gameId=game?.id;
  const history=getPersonalHistory(gameId).filter(run=>!albums[gameId]||levelLabel(albums[gameId],run.variant,terminology));
  return <main className="leaderboard-page">
    <button className="back-link" onClick={onHome}>Trang chủ</button>
    <div className="leaderboard-page-heading"><span className="eyebrow">THƠM PLAYGROUND</span><h1><Icon name="trophy" size={34}/> {label('ranking',terminology)}</h1></div>
    {!games.length?<section className="leaderboard-page-card"><div className="leaderboard-empty"><span><Icon name="gamepad" size={26}/></span><b>Chưa có trò chơi đang mở</b></div></section>:<section className="leaderboard-page-card">
      <div className="leaderboard-page-filters"><label>Trò chơi<select value={gameId} onChange={e=>setGameId(e.target.value)}>{games.map(item=><option value={item.id} key={item.id}>{item.name}</option>)}</select></label></div>
      <RankedBoard key={gameId} game={gameId} album={albums[gameId]}/>
      <section className="personal-records-section">
        <div className="personal-records-heading"><div><small>THÀNH TÍCH CỦA BẠN</small><h2>{gameId==='onet'?'Tổng cá nhân: '+onetTotal.toLocaleString('vi-VN')+' '+unit('dep',terminology):'Lịch sử từng ván'}</h2><p>{history.length} ván đã lưu trên thiết bị này</p></div><span><Icon name="book" size={24}/></span></div>
        {!history.length?<div className="leaderboard-empty"><span><Icon name="target" size={24}/></span><b>Chưa có lịch sử ván chơi</b><small>Kết quả các ván hoàn thành sẽ xuất hiện tại đây.</small></div>:<div className="personal-history-list">{history.slice(0,50).map((run,index)=><article className="personal-history-row" key={run.id||`${run.playedAt}-${index}`}><div className="personal-history-index">{index+1}</div><div className="personal-history-copy"><b>{asDepText(run.title,run.gameId,terminology)}</b><small>{albums[run.gameId]?levelLabel(albums[run.gameId],run.variant,terminology):asDepText(run.variantLabel,run.gameId,terminology)} · {formatDate(run.playedAt)}</small>{run.summary&&<p>{asDepText(run.summary,run.gameId,terminology)}</p>}</div><strong className={run.eligible?'':'not-ranked'}>{asDepText(run.metricLabel,run.gameId,terminology)}</strong></article>)}</div>}
      </section>
    </section>}
  </main>;
}
