import React from 'react';
import Icon from '../../Icon.jsx';
import {GAMES} from '../../games/catalog.js';
/** Game IDs and labels are never duplicated in Admin. */
export default function GameAvailabilityEditor({availability={},busy=false,onToggle}){
 return <section className="admin-feature-section game-availability-admin"><h2>Bật / tắt trò chơi</h2><p>Game bị tắt sẽ ẩn khỏi trang chủ và không thể bắt đầu ván mới. Thành tích và ảnh đã lưu vẫn được giữ lại.</p>
  <div className="game-toggle-list">{GAMES.map(game=>{const enabled=availability[game.id]!==false;return <label key={game.id} className={`game-toggle-row ${enabled?'enabled':'disabled'}`}>
   <span className="game-toggle-icon"><Icon name={game.icon} size={25}/></span><span className="game-toggle-name"><b>{game.name}</b><small>{enabled?'Đang hiển thị':'Đã ẩn khỏi trang chủ'}</small></span>
   <input type="checkbox" role="switch" aria-label={`Bật / tắt ${game.name}`} checked={enabled} disabled={busy} onChange={e=>onToggle(game.id,e.target.checked)}/><span className="game-toggle-track" aria-hidden="true"/>
  </label>;})}</div>
 </section>;
}
