import React, {useEffect, useRef} from 'react';
import Icon from '../Icon.jsx';
import {RewardReveal} from '../effects/GameEffects.jsx';

export function MinerRewardDialog({photo,level,onContinue,onAlbums}){
 const dialog=useRef(null);
 useEffect(()=>{
  const el=dialog.current,overflow=document.body.style.overflow;
  el.showModal();document.body.style.overflow='hidden';
  return ()=>{el.close();document.body.style.overflow=overflow;};
 },[]);
 return <dialog className="miner-album-dialog miner-reward-dialog" ref={dialog} aria-labelledby="miner-reward-title"
   onCancel={e=>{e.preventDefault();onContinue();}}>
  <div className="miner-collection"><header><div><small>Đào Dép Đi! · Màn {level}</small><h2 id="miner-reward-title">Thêm một chú Thơm vào bộ sưu tập của chim cá nè!</h2></div>
   <button className="miner-album-close" aria-label="Đóng ảnh và xem thành tích" onClick={onContinue}><Icon name="close" size={18}/></button></header>
   <button type="button" className="primary-button miner-view-album" onClick={()=>onAlbums('miner')}><Icon name="gallery" size={20}/> Xem bộ sưu tập</button>
   <RewardReveal/><img src={photo.url} alt={`Hình thưởng Màn ${level}`}/>
   <button type="button" className="secondary-button" onClick={onContinue}>Xem thành tích</button>
  </div>
 </dialog>;
}
