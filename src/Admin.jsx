import {GAMES} from './games/catalog.js';
import {randomId} from './uuid';
import {exportSupabaseBackup} from './backup';
import React,{Suspense,lazy,useEffect,useMemo,useRef,useState} from 'react';
import {ASSET_SLOTS,CLOUD,loadAssets,loadGallery,loadAssignments,loadAssignmentTransforms,saveAssignment,uploadImage,updateImageCategory,deleteImage,signIn,signOut,validSession,verifyAdmin} from './assetStore';
import CropModal from './CropModal';
import GameAlbumEditor from './GameAlbumEditor';
import {GALLERY_CATEGORIES,categoryForTab,filterGalleryByScope,groupGalleryByCategory} from './galleryCategories';
import {mergeConfig,loadGameConfig,saveGameSetting} from './gameFeatures';
import Icon from './Icon';
import {ADMIN_SECTIONS as SECTIONS,assetSlotTab as slotGroup,isAssetSection,getAlbumPanel} from './admin/schema/sections.js';
import SchemaSettingsForm from './admin/views/SchemaSettingsForm.jsx';
import AchievementEditor from './admin/views/AchievementEditor.jsx';
import GameAvailabilityEditor from './admin/views/GameAvailabilityEditor.jsx';
import './styles/admin-shell.css';
import './styles/admin-notebook.css';
// Panels used by one tab only: loaded on demand, so opening Admin stays light.
const PianoAdmin=lazy(()=>import('./admin/views/PianoAdmin.jsx'));
const NoteHighwayAdmin=lazy(()=>import('./admin/views/NoteHighwayAdmin.jsx'));
const TerminologyAdmin=lazy(()=>import('./mvc/terminology/views/TerminologyAdmin.jsx'));
const UnoAdminAssets=lazy(()=>import('./uno/AdminAssets'));
const StationAdmin=lazy(()=>import('./admin/views/StationAdmin.jsx'));
const ThomDiamondAdmin=lazy(()=>import('./ThomDiamondAdmin'));
const CropEditor=lazy(()=>import('./CropEditor'));
const TAB_KEY='admin-tab';
const NAV_GROUPS=[['Cài đặt chung',SECTIONS.filter(t=>!t.gameId)],['Trò chơi',SECTIONS.filter(t=>t.gameId)]];

const uid=()=>randomId();
const CUTOUT_SLOTS = new Set(['mole','mole-bomb','miner-character','miner-slipper','miner-pair','miner-gold','miner-mic','miner-rock','miner-boulder','miner-clock','miner-magnet','miner-boost']);
function isTransparentSlot(slot){return CUTOUT_SLOTS.has(slot)||slot.startsWith('icon-');}
export default function Admin({onHome,onUpdated,onDiamondTest}){
 const [auth,setAuth]=useState(CLOUD?'checking':import.meta.env.DEV?'ok':'disabled');
 const choiceRef=useRef(null);
 const [exporting,setExporting]=useState(false),[backupStatus,setBackupStatus]=useState('');
 const exportBusy=useRef(false);
 async function exportBackup(){if(exportBusy.current)return;exportBusy.current=true;setExporting(true);setError('');setNotice('');try{const result=await exportSupabaseBackup(setBackupStatus);setNotice(`Đã tạo bản sao lưu: ${result.rows} bản ghi và ${result.images} ảnh. Kiểm tra tệp tải xuống của trình duyệt.`);}catch(e){setError(e.message);}finally{exportBusy.current=false;setExporting(false);setBackupStatus('');}}
 const [session,setSession]=useState(()=>validSession());
 const [email,setEmail]=useState(''),[password,setPassword]=useState('');
 const [tab,setTab]=useState(()=>{const saved=sessionStorage.getItem(TAB_KEY);return SECTIONS.some(t=>t.id===saved)?saved:'Quản lý game';}),[gallery,setGallery]=useState([]),[assignments,setAssignments]=useState({}),[transforms,setTransforms]=useState({}),[preview,setPreview]=useState({}),[config,setConfig]=useState(null);
 const [cropImage,setCropImage]=useState(null),[chosenImage,setChosenImage]=useState(null),[galleryFilter,setGalleryFilter]=useState('all'),[galleryScope,setGalleryScope]=useState('current');
 const [navOpen,setNavOpen]=useState(false);
 const [slot,setSlot]=useState(()=>ASSET_SLOTS.find(s=>slotGroup(s.id)===tab)?.id||'hero'),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(''),[bulkSelectedIds,setBulkSelectedIds]=useState([]);
 useEffect(()=>{if(!CLOUD)return;let active=true;verifyAdmin().then(ok=>{if(active)setAuth(ok?'ok':'login');});return()=>{active=false;};},[session]);
 useEffect(()=>{if(chosenImage&&!cropImage)choiceRef.current?.scrollIntoView({behavior:'smooth',block:'center'});},[chosenImage,cropImage]);
 // Keep the chosen entry visible in the (scrollable) navigation strip.
 useEffect(()=>{const nav=document.querySelector('.adm-sidebar .admin-game-nav'),item=nav?.querySelector('.selected');if(!item)return;const n=nav.getBoundingClientRect(),i=item.getBoundingClientRect();if(i.left<n.left||i.right>n.right)nav.scrollLeft+=i.left-n.left-(n.width-i.width)/2;if(i.top<n.top||i.bottom>n.bottom)nav.scrollTop+=i.top-n.top-(n.height-i.height)/2;},[tab,auth]);
 useEffect(()=>{if(!navOpen)return;const onKey=e=>{if(e.key==='Escape')setNavOpen(false);};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);},[navOpen]);
 const slots=useMemo(()=>ASSET_SLOTS.filter(s=>slotGroup(s.id)===tab),[tab]);
 const current=gallery.find(x=>x.id===assignments[slot])||(slot.startsWith('icon-')?null:gallery.find(x=>x.id==='default-thom'));
 const selected=ASSET_SLOTS.find(x=>x.id===slot);
 const isAssets=isAssetSection(tab);
 const albumPanel=getAlbumPanel(tab);
 const imageUsages=useMemo(()=>{
  const map={};const add=(id,label)=>{if(!id||id==='default-thom')return;(map[id]??=[]).push(label);};
  for(const [slotId,id] of Object.entries(assignments)){
   const item=ASSET_SLOTS.find(x=>x.id===slotId);
   if(item)add(id,`${slotGroup(slotId)||item.section} · ${item.label}${transforms[slotId]?.mode==='crop'?' (crop)':''}`);
  }
  for(const entry of config?.puzzleAlbum||[])add(entry.id,'Ghép Thơm Đi! · Bộ ảnh riêng'+(entry.transform?' (crop)':''));
  for(const entry of config?.onetAlbum||[])add(entry.id,'Nối Thơm Đi! · Bộ ảnh riêng'+(entry.transform?' (crop)':''));
  for(const entry of config?.minerAlbum||[])add(entry.id,'Đào Dép Đi! · Bộ sưu tập');
  for(const entry of config?.jigsawAlbum||[])add(entry.id,'Mảnh Ghép Nhà Thơm · Bộ ảnh riêng'+(entry.transform?' (crop)':''));
  return map;
 },[assignments,transforms,config]);
 const usagesOf=im=>imageUsages[im.id]||[];
 const currentGalleryCategory=categoryForTab(tab);
 const galleryGroups=useMemo(()=>{const scoped=filterGalleryByScope(gallery,galleryScope,currentGalleryCategory);const filtered=scoped.filter(im=>galleryFilter==='all'||(galleryFilter==='used'?usagesOf(im).length>0:usagesOf(im).length===0));return groupGalleryByCategory(filtered);},[gallery,galleryScope,currentGalleryCategory,galleryFilter,imageUsages]);
 const deletableGalleryImages=useMemo(()=>galleryGroups.flatMap(group=>group.images).filter(im=>!im.builtIn&&usagesOf(im).length===0),[galleryGroups,imageUsages]);
 const selectedDeletableImages=useMemo(()=>deletableGalleryImages.filter(im=>bulkSelectedIds.includes(im.id)),[deletableGalleryImages,bulkSelectedIds]);
 const toggleBulkImage=id=>setBulkSelectedIds(ids=>ids.includes(id)?ids.filter(x=>x!==id):[...ids,id]);
 const toggleSelectAllDeletable=()=>setBulkSelectedIds(ids=>deletableGalleryImages.length>0&&deletableGalleryImages.every(im=>ids.includes(im.id))?ids.filter(id=>!deletableGalleryImages.some(im=>im.id===id)):[...new Set([...ids,...deletableGalleryImages.map(im=>im.id)])]);
 const removeSelected=()=>{
  const targets=selectedDeletableImages;
  if(!targets.length)return;
  const names=targets.slice(0,4).map(im=>im.name).join(', ')+(targets.length>4?` và ${targets.length-4} ảnh khác`:'');
  if(!window.confirm(`Bạn chắc chắn muốn xóa ${targets.length} ảnh chưa được sử dụng?\n${names}\n\nẢnh đang gắn với vị trí hoặc bộ sưu tập sẽ không bị xóa.`))return;
  run(async()=>{
   for(const im of targets)await deleteImage(im.id);
   setBulkSelectedIds([]);
   if(chosenImage&&targets.some(im=>im.id===chosenImage.id))setChosenImage(null);
  },`Đã xóa ${targets.length} ảnh.`);
 };

 async function refresh(){const [g,a,t,p,c]=await Promise.all([loadGallery(),loadAssignments(),loadAssignmentTransforms(),loadAssets(),loadGameConfig()]);setGallery(g);setAssignments(a);setTransforms(t);setPreview(p);setConfig(c);}
 useEffect(()=>{if(auth==='ok')refresh().catch(e=>setError(e.message));},[auth]);
 async function run(fn,success){setBusy(true);setError('');setNotice('');try{await fn();await refresh();await onUpdated();setNotice(success||'Đã lưu thay đổi.');}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function login(e){e.preventDefault();setBusy(true);setError('');try{const s=await signIn(email,password);setSession(s);setAuth('ok');setPassword('');}catch(e){setError(e.message);}finally{setBusy(false);}}
 const upload=e=>{const fs=Array.from(e.target.files||[]);e.target.value='';if(fs.length){const category=categoryForTab(tab);run(async()=>{for(const f of fs)await uploadImage(f,category);},`Đã tải lên ${fs.length} ảnh vào mục ${tab}.`);}};
 const remove=im=>{const usages=usagesOf(im);if(usages.length){setError(`Ảnh đang được dùng tại: ${usages.join('; ')}. Hãy thay ảnh tại các mục này trước khi xóa.`);return;}if(window.confirm(`Xóa ảnh “${im.name}”?`))run(async()=>{await deleteImage(im.id);if(chosenImage?.id===im.id)setChosenImage(null);},'Đã xóa ảnh.');};
 const chooseTab=t=>{setTab(t);setNavOpen(false);sessionStorage.setItem(TAB_KEY,t);const content=document.querySelector('.admin-content');if(content&&content.getBoundingClientRect().top<0)content.scrollIntoView({block:'start',behavior:'smooth'});setSlot(ASSET_SLOTS.find(s=>slotGroup(s.id)===t)?.id||'hero');setGalleryScope('current');setGalleryFilter('all');setBulkSelectedIds([]);setCropImage(null);setChosenImage(null);setError('');setNotice('');};
 const chooseSlot=id=>{setSlot(id);setCropImage(null);setChosenImage(null);};
 const keepOriginal=()=>{if(!chosenImage)return;const im=chosenImage;run(async()=>{await saveAssignment(slot,im.id);setChosenImage(null);},'Đã dùng ảnh gốc, không tạo ảnh mới.');};
 const section=SECTIONS.find(x=>x.id===tab);
 const logout=()=>{signOut();setSession(null);setAuth('login');};
 if(auth==='checking')return <div className="adm adm-auth"><p className="admin-loading" role="status">Đang tải quản trị…</p></div>;
 if(auth==='disabled')return <div className="adm adm-auth"><section className="admin-login"><div className="admin-logo"><Icon name="settings" size={26}/></div><h1>Đăng nhập quản trị</h1><p>Chưa kết nối được hệ thống quản trị. Vui lòng liên hệ người quản lý website.</p><button className="adm-link" onClick={onHome}><Icon name="home" size={16}/> Trang chủ</button></section></div>;
 if(auth==='login')return <div className="adm adm-auth"><section className="admin-login"><div className="admin-logo"><Icon name="settings" size={26}/></div><h1>Đăng nhập quản trị</h1><p>Dùng tài khoản quản trị của Thơm Playground.</p><form onSubmit={login}><label>Email<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Mật khẩu<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label><button className="primary-button" disabled={busy}>{busy?'Đang đăng nhập…':'Đăng nhập'}</button></form>{error&&<p className="admin-error" role="alert">{error}</p>}<button className="adm-link" onClick={onHome}><Icon name="home" size={16}/> Trang chủ</button></section></div>;
 return <div className={`adm ${navOpen?'nav-open':''}`}>
 <aside className="adm-sidebar" id="adm-sidebar">
  <div className="adm-brand"><span className="adm-brand-mark"><Icon name="settings" size={18}/></span><span><b>Thơm Admin</b><small>Quản lý nội dung</small></span><button type="button" className="adm-icon-button adm-close" aria-label="Đóng menu" onClick={()=>setNavOpen(false)}><Icon name="close" size={18}/></button></div>
  <nav className="admin-game-nav" aria-label="Chọn trò chơi hoặc khu vực quản lý">{NAV_GROUPS.map(([label,items])=><div className="admin-nav-group" key={label}><span className="admin-nav-label">{label}</span>{items.map(t=><button type="button" aria-current={tab===t.id?'page':undefined} className={`admin-game-nav-item ${tab===t.id?'selected':''}`} key={t.id} onClick={()=>chooseTab(t.id)}><span className="admin-game-nav-icon"><Icon name={t.icon} size={19}/></span><span>{t.label}</span></button>)}</div>)}</nav>
  <div className="adm-sidebar-foot"><button type="button" className="adm-link" onClick={onHome}><Icon name="home" size={17}/> Về trang chủ</button>{CLOUD&&<button type="button" className="adm-link" onClick={logout}><Icon name="log-out" size={17}/> Đăng xuất</button>}</div>
 </aside>
 <div className="adm-scrim" aria-hidden="true" onClick={()=>setNavOpen(false)}/>
 <main className="adm-main admin-content">
 <header className="adm-pagehead"><button type="button" className="adm-icon-button adm-menu" aria-label="Mở menu quản trị" aria-controls="adm-sidebar" aria-expanded={navOpen} onClick={()=>setNavOpen(true)}><Icon name="menu" size={20}/></button><span className="adm-pagehead-icon"><Icon name={section?.icon||'settings'} size={22}/></span><div className="adm-pagehead-copy"><h1>{tab}</h1><p>{section?.desc}</p></div>{isAssets&&<span className="adm-pill">{slots.length} vị trí tùy chỉnh</span>}</header>
 <div className="adm-body">
 {error&&<p className="admin-error" role="alert">{error}</p>}{notice&&<p className="admin-success" role="status"><Icon name="check" size={15}/> {notice}</p>}<Suspense fallback={<p className="admin-loading" role="status">Đang mở mục quản lý…</p>}>
 {tab==='Thuật ngữ & đơn vị'&&config&&<TerminologyAdmin value={config.terminology} busy={busy} onSave={next=>run(()=>saveGameSetting('terminology',next),'Đã lưu thuật ngữ chung.')} />}
 {tab==='Quản lý game'&&CLOUD&&<section className="admin-feature-section"><h2>Sao lưu dữ liệu</h2><p>Tải dữ liệu ứng dụng và toàn bộ ảnh trong game-images thành một tệp JSON. Không gồm tài khoản đăng nhập, mật khẩu hoặc tiến độ trên thiết bị. Hạn chế chỉnh sửa ảnh trong lúc xuất.</p><button type="button" className="secondary-button" disabled={busy||exporting} onClick={exportBackup}>{exporting?'Đang xuất…':'Xuất bản sao lưu'}</button>{backupStatus&&<p role="status">{backupStatus}</p>}</section>}
 {tab==='Quản lý game'&&config&&<GameAvailabilityEditor availability={config.gameAvailability} busy={busy} onToggle={(id,enabled)=>{const game=GAMES.find(g=>g.id===id);if(!game)return;const next={...config.gameAvailability,[id]:enabled};run(()=>saveGameSetting('gameAvailability',next),enabled?`Đã bật ${game.name}.`:`Đã tắt ${game.name}.`);}}/>}
 {['Thơm Lấp Lánh','JGKiD UNO ASSETS'].includes(tab)&&<button className="secondary-button" onClick={()=>{chooseSlot(tab==='Thơm Lấp Lánh'?'card-thom-diamond':'card-uno');const group=document.querySelector('.admin-slot-group');if(group)group.open=true;document.querySelector('.admin-layout')?.scrollIntoView({behavior:'smooth',block:'start'});}}>Đổi ảnh đại diện trang chủ</button>}
 {tab==='Thơm Lấp Lánh'&&<section className="admin-feature-section"><h2>Chơi thử dành cho admin</h2><p>Mở đủ 100 màn, không ghi dép, sao, thành tựu hoặc trừ đạo cụ thật.</p><button className="primary-button" disabled={busy} onClick={()=>run(onDiamondTest,'Đã mở chế độ thử.')}>Mở 100 màn để thử</button></section>}
 {tab==='Phím Đàn Nhà Thơm'&&<PianoAdmin/>}
 {tab==='Thơm Station'&&<StationAdmin/>}
 {tab==='Đêm Diễn Của Thơm'&&config&&<SchemaSettingsForm settingKey="noteHighway" value={config.noteHighway} busy={busy} onChange={next=>setConfig(c=>({...c,noteHighway:next}))} onSave={next=>run(()=>saveGameSetting('noteHighway',next),'Đã lưu cài đặt Đêm Diễn Của Thơm.')}/>}
 {tab==='Đêm Diễn Của Thơm'&&<NoteHighwayAdmin/>}
 {tab==='Thơm Lấp Lánh'&&config&&<ThomDiamondAdmin value={config.thomDiamondCrops||{}} busy={busy} onSave={async next=>{setBusy(true);setError('');setNotice('');try{await saveGameSetting('thomDiamondCrops',next);await refresh();await onUpdated();setNotice('Đã lưu vùng hiển thị ảnh Thơm Lấp Lánh. Ảnh gốc vẫn được giữ nguyên.');}catch(e){setError(e.message);throw e;}finally{setBusy(false);}}}/>}
 {albumPanel&&config&&<GameAlbumEditor game={albumPanel.gameId} value={config[albumPanel.settingKey]} gallery={gallery} busy={busy} onChange={next=>setConfig(c=>({...c,[albumPanel.settingKey]:next}))} onSave={next=>run(()=>saveGameSetting(albumPanel.settingKey,next),albumPanel.success)}/>}
 {tab==='JGKiD UNO ASSETS'&&config&&<UnoAdminAssets value={config.unoAssets} gallery={gallery} busy={busy} onChange={value=>setConfig(c=>({...c,unoAssets:value}))} onSave={value=>run(()=>saveGameSetting('unoAssets',value),'Đã lưu bộ bài UNO')}/>}
 {tab==='Tặng dép'&&config&&<SchemaSettingsForm settingKey="moleAppearance" value={config.moleAppearance} busy={busy} onChange={next=>setConfig(c=>({...c,moleAppearance:next}))} onSave={next=>run(()=>saveGameSetting('moleAppearance',next),'Đã lưu kích thước Tặng dép.')}/>}
 {isAssets&&<div className="admin-layout"><aside className="admin-sidebar"><h2>Chọn vị trí cần thay ảnh</h2>{[['Ảnh hiển thị',slots.filter(s=>!s.id.startsWith('icon-'))],['Icon / biểu tượng',slots.filter(s=>s.id.startsWith('icon-'))]].map(([label,group])=>group.length>0&&<details className="admin-slot-group" key={label}><summary><span>{label}</span><small>{group.length} mục</small></summary><div className="admin-slot-group-content">{group.map(s=><button key={s.id} className={`admin-slot ${slot===s.id?'chosen':''}`} onClick={()=>chooseSlot(s.id)}><span>{s.label}</span><small>{assignments[s.id]?'Đã chọn':'Mặc định'}</small></button>)}</div></details>)}</aside><section className="admin-workspace">
 <div className="admin-preview-block"><div className="admin-preview-image">{slot==='icon-slipper'&&!current?<img src="/assets/slipper-cursor.png" alt="Con trỏ dép mặc định"/>:current?<img src={preview[slot]||current.url} alt="Ảnh đang dùng"/>:<span className="admin-icon-default"><Icon name="sparkles" size={44}/><small>Icon mặc định</small></span>}</div><div className="admin-preview-copy"><div className="eyebrow">VỊ TRÍ ĐANG CHỈNH</div><h2>{selected?.label}</h2><p>{selected?.hint}</p><div className="admin-current">Đang dùng: <strong>{current?.name||(slot==='icon-slipper'?'Con trỏ dép mặc định':'Biểu tượng mặc định')}</strong>{transforms[slot]?.mode==='crop'&&<span className="admin-crop-tag"> · Có chỉnh crop riêng</span>}</div>{assignments[slot]&&current&&<button className="secondary-button" disabled={busy} onClick={()=>{setChosenImage(current);setCropImage(current);}}><Icon name="scissors" size={16}/> Chỉnh vùng đang dùng</button>} <button className="secondary-button" disabled={busy||!assignments[slot]} onClick={()=>run(()=>saveAssignment(slot,'default-thom'),'Đã khôi phục mặc định.')}><Icon name="rotate" size={16}/> Khôi phục mặc định</button></div></div>
 {chosenImage&&!cropImage&&<section ref={choiceRef} className="admin-choice-panel" aria-label="Chọn cách sử dụng ảnh"><div className="admin-choice-top"><div className="admin-choice-thumbnail"><img src={chosenImage.url} alt={chosenImage.name}/></div><div><div className="eyebrow">ẢNH ĐÃ CHỌN</div><h3>{chosenImage.name}</h3><p>Dùng trực tiếp ảnh gốc hoặc chỉnh vùng hiển thị riêng cho <b>{selected?.label}</b>. Không tạo bản sao trong thư viện.</p>{usagesOf(chosenImage).length>0&&<div className="admin-usage-note"><strong>Ảnh này đang được dùng tại:</strong>{usagesOf(chosenImage).map(u=><span key={u}>{u}</span>)}</div>}</div></div><div className="admin-choice-actions"><button className="primary-button" disabled={busy} onClick={keepOriginal}><Icon name="check" size={16}/> Giữ nguyên ảnh</button><button className="secondary-button" disabled={busy} onClick={()=>setCropImage(chosenImage)}><Icon name="scissors" size={16}/> Crop / chỉnh viền</button><button className="text-button" onClick={()=>setChosenImage(null)}>Bỏ chọn</button></div><p className="admin-choice-note">Giữ nguyên: sử dụng chính ảnh đã chọn. Crop: chỉ lưu vùng hiển thị cho vị trí này, không thêm ảnh vào thư viện.</p></section>}
 {cropImage&&<CropModal onClose={()=>setCropImage(null)}><CropEditor key={`${cropImage.id}-${slot}`} image={cropImage} slot={slot} initialTransform={assignments[slot]===cropImage.id?transforms[slot]:null} busy={busy} onCancel={()=>setCropImage(null)} onSaved={async()=>{await refresh();await onUpdated();setCropImage(null);setChosenImage(null);setNotice('Đã lưu vùng hiển thị cho vị trí này. Thư viện ảnh không thay đổi.');}}/></CropModal>}
 <div className="admin-library-heading"><div><h2>Thư viện ảnh · {tab}</h2><p>Ảnh tải lên tại mục này sẽ được lưu trong thư viện riêng của {tab}. Có thể xem ảnh dùng chung hoặc ảnh của game khác khi cần.</p></div><label className="admin-upload"><Icon name="upload" size={16}/> Tải ảnh vào {tab}<input type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={upload} disabled={busy}/></label></div>
 <div className="admin-gallery-scopes" role="group" aria-label="Phạm vi thư viện ảnh">{[['current',`Ảnh ${tab}`],['shared','Ảnh dùng chung'],['all','Tất cả game']].map(([key,label])=><button key={key} type="button" className={galleryScope===key?'active':''} aria-pressed={galleryScope===key} onClick={()=>{setGalleryScope(key);setBulkSelectedIds([]);}}>{label}</button>)}</div>
 <div className="admin-gallery-filters" role="group" aria-label="Lọc ảnh theo trạng thái">{[['all','Tất cả'],['used','Đang dùng'],['unused','Chưa dùng']].map(([key,label])=><button key={key} type="button" className={galleryFilter===key?'active':''} aria-pressed={galleryFilter===key} onClick={()=>{setGalleryFilter(key);setBulkSelectedIds([]);}}>{label}</button>)}</div><div className="admin-bulk-toolbar"><label className="admin-bulk-select-all"><input type="checkbox" checked={deletableGalleryImages.length>0&&deletableGalleryImages.every(im=>bulkSelectedIds.includes(im.id))} disabled={busy||deletableGalleryImages.length===0} onChange={toggleSelectAllDeletable}/><span>Chọn tất cả ảnh chưa dùng ({deletableGalleryImages.length})</span></label><span className="admin-bulk-count">Đã chọn <b>{selectedDeletableImages.length}</b> ảnh</span><button type="button" className="admin-bulk-delete" disabled={busy||selectedDeletableImages.length===0} onClick={removeSelected}><Icon name="trash" size={15}/> Xóa ảnh đã chọn</button></div><p className="admin-file-note">PNG, JPG, WebP · Tối đa 10 MB/ảnh. Tặng dép nên chọn PNG/WebP đã tách nền.</p>
 <div className="admin-gallery-groups">{galleryGroups.map(group=><details className="admin-gallery-group" key={group.id}><summary><span>{group.label}</span><span className="admin-gallery-group-count">{group.images.length} ảnh</span></summary><div className="admin-gallery">{group.images.map(im=><div key={im.id} className={`admin-image-card ${chosenImage?.id===im.id?'active':''}`}><label className={`admin-image-bulk-check ${im.builtIn||usagesOf(im).length>0?'disabled':''}`} title={im.builtIn?'Ảnh mặc định không thể xóa':usagesOf(im).length?'Ảnh đang được sử dụng, không thể xóa':'Chọn ảnh để xóa'}><input type="checkbox" checked={bulkSelectedIds.includes(im.id)} disabled={busy||im.builtIn||usagesOf(im).length>0} onChange={()=>toggleBulkImage(im.id)}/><span>Chọn</span></label><button className="admin-image-select" disabled={busy} aria-pressed={chosenImage?.id===im.id} onClick={()=>{setChosenImage(im);setCropImage(null);}}><span className="admin-thumb"><img src={im.url} loading="lazy" alt={im.name}/></span><span className="admin-image-title">{im.name}</span><span className="admin-image-state">{chosenImage?.id===im.id?<><Icon name="check" size={13}/> Đã chọn · chọn cách sử dụng</>:current?.id===im.id?'Đang dùng tại mục này':'Chọn ảnh'}</span>{usagesOf(im).length>0&&<span className="admin-image-usages"><strong>Đang sử dụng ({usagesOf(im).length})</strong>{usagesOf(im).map(u=><span key={u}>{u}</span>)}</span>}</button>{!im.builtIn&&<label className="admin-image-category-control"><span>Thư mục</span><select aria-label={`Thư mục của ảnh ${im.name}`} value={im.category||'shared'} disabled={busy} onChange={e=>{const next=e.target.value;run(()=>updateImageCategory(im.id,next),`Đã chuyển ảnh vào ${GALLERY_CATEGORIES.find(x=>x.id===next)?.label||'thư mục'}.`);}}>{GALLERY_CATEGORIES.map(category=><option key={category.id} value={category.id}>{category.label}</option>)}</select></label>} {!im.builtIn&&<button className="admin-image-delete" aria-label={usagesOf(im).length?`Ảnh ${im.name} đang được dùng, không thể xóa`:`Xóa ${im.name}`} title={usagesOf(im).length?'Đang được sử dụng, hãy thay ảnh trước khi xóa':'Xóa ảnh'} disabled={busy||usagesOf(im).length>0} onClick={()=>remove(im)}><Icon name="trash" size={15}/></button>}</div>)}</div></details>)}{galleryGroups.length===0&&<p className="admin-gallery-empty">Chưa có ảnh trong mục này. Tải ảnh tại đây để lưu đúng thư viện {tab}.</p>}</div>
 </section></div>}
 {tab==='Thành tựu'&&config&&<AchievementEditor rewards={config.rewards} busy={busy} createId={uid} onChange={next=>setConfig(c=>({...c,rewards:next}))} onSave={next=>run(()=>saveGameSetting('rewards',next),'Đã lưu các thành tựu.')} onReset={defaults=>setConfig(c=>({...c,rewards:mergeConfig({...c,rewards:defaults}).rewards}))}/>}
 {tab==='Thơm Radio'&&config&&<SchemaSettingsForm settingKey="radio" value={config.radio} busy={busy} onChange={next=>setConfig(c=>({...c,radio:next}))} onSave={next=>run(()=>saveGameSetting('radio',next),'Đã lưu Thơm Radio.')}/>}
 </Suspense></div>
 </main>
 </div>;
}
