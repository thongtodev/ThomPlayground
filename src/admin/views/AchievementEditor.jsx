import React,{useMemo,useState} from 'react';
import Icon from '../../Icon.jsx';
import SchemaField from './SchemaField.jsx';
import {ACHIEVEMENT_FIELDS,getAchievementFilterOptions,validateAdminSetting} from '../schema/settingsSchema.js';
import {DEFAULT_REWARDS} from '../../models/achievementCatalog.js';
import {GAMES} from '../../games/catalog.js';

const TIERS={bronze:'Đồng',silver:'Bạc',gold:'Vàng',legendary:'Kim cương'};
const gameName=id=>id==='all'?'Toàn hệ thống':GAMES.find(g=>g.id===id)?.name||id;

/** Achievement definitions and all selectable games/metrics derive from models and Registry.
 *  Each badge is a compact row; its form opens on demand (invalid badges open by themselves). */
export default function AchievementEditor({rewards=[],busy=false,onChange,onSave,onReset,createId}){
 const [filter,setFilter]=useState('all'),[query,setQuery]=useState(''),[opened,setOpened]=useState(()=>new Set());
 const errors=useMemo(()=>validateAdminSetting('rewards',rewards),[rewards]);
 const blocked=Object.keys(errors).length>0;
 const needle=query.trim().toLocaleLowerCase('vi-VN');
 const filtered=rewards.filter(r=>(filter==='all'||(filter==='global'?r.game==='all':r.game===filter))&&(!needle||`${r.title} ${r.description}`.toLocaleLowerCase('vi-VN').includes(needle)));
 const update=(id,key,value)=>onChange(rewards.map(r=>r.id===id?{...r,[key]:value}:r));
 const toggle=(id,open)=>setOpened(s=>{const next=new Set(s);open?next.add(id):next.delete(id);return next;});
 const create=()=>{const id=createId();toggle(id,true);setQuery('');onChange([...rewards,{id,title:'Thành tựu mới',description:'Điều kiện mở khóa',game:['all','global'].includes(filter)?'all':filter,metric:'games_completed',target:1,icon:'medal',tier:'bronze'}]);};
 const invalid=index=>Object.keys(errors).some(k=>k.startsWith(index+'.'));
 return <section className="admin-feature-section">
  <div className="admin-feature-heading"><div><h2>Quản lý huy hiệu thành tựu</h2><p>Thiết lập tên huy hiệu, biểu tượng và điều kiện chinh phục. Bấm vào một huy hiệu để chỉnh.</p></div><button className="secondary-button" disabled={busy} onClick={create}><Icon name="plus" size={16}/> Thêm huy hiệu</button></div>
  <div className="admin-reward-filter"><label>Hiển thị thành tựu của <select value={filter} onChange={e=>setFilter(e.target.value)}>{getAchievementFilterOptions().map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label>Tìm <input type="search" value={query} placeholder="Tên hoặc mô tả" onChange={e=>setQuery(e.target.value)}/></label><span>{filtered.length} / {rewards.length} huy hiệu</span></div>
  <div className="admin-reward-list">{filtered.map(r=>{
   const index=rewards.indexOf(r),bad=invalid(index);
   return <details className={`admin-reward-item ${bad?'invalid':''}`} key={r.id} open={bad||opened.has(r.id)} onToggle={e=>toggle(r.id,e.currentTarget.open)}>
    <summary><Icon name={r.icon||'medal'} size={18}/><b>{r.title}</b><small>{gameName(r.game)} · {TIERS[r.tier]||r.tier} · mốc {r.target}</small></summary>
    <div className="admin-reward-body admin-reward-edit">
     {ACHIEVEMENT_FIELDS.map(field=><SchemaField key={field.key} field={field} record={r} value={r[field.key]} disabled={busy} error={errors[`${index}.${field.key}`]} onChange={value=>update(r.id,field.key,value)}/>)}
     {errors[`${index}.id`]&&<p className="admin-error" role="alert">{errors[`${index}.id`]}</p>}
     <div className="admin-reward-actions"><button className="admin-logout" disabled={busy||r.id==='all-nine'} onClick={()=>onChange(rewards.filter(x=>x.id!==r.id))}>Xóa huy hiệu</button></div>
    </div>
   </details>;
  })}{filtered.length===0&&<p className="admin-gallery-empty">Không có huy hiệu khớp bộ lọc.</p>}</div>
  {errors.value&&<p className="admin-error" role="alert">{errors.value}</p>}
  <div className="admin-feature-actions admin-sticky-actions"><button className="primary-button" disabled={busy||blocked} onClick={()=>onSave(rewards)}>Lưu thành tựu</button><button className="secondary-button" disabled={busy} onClick={()=>onReset(DEFAULT_REWARDS)}>Khôi phục danh sách mặc định</button>{blocked&&<span className="admin-error">Còn huy hiệu chưa hợp lệ (viền đỏ).</span>}</div>
 </section>;
}
