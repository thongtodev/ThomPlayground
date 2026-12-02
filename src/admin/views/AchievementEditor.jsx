import React,{useMemo,useState} from 'react';
import Icon from '../../Icon.jsx';
import SchemaField from './SchemaField.jsx';
import {ACHIEVEMENT_FIELDS,getAchievementFilterOptions,validateAdminSetting} from '../schema/settingsSchema.js';
import {DEFAULT_REWARDS} from '../../models/achievementCatalog.js';

/** Achievement definitions and all selectable games/metrics derive from models and Registry. */
export default function AchievementEditor({rewards=[],busy=false,onChange,onSave,onReset,createId}){
 const [filter,setFilter]=useState('all');
 const errors=useMemo(()=>validateAdminSetting('rewards',rewards),[rewards]);
 const blocked=Object.keys(errors).length>0;
 const filtered=rewards.filter(r=>filter==='all'||(filter==='global'?r.game==='all':r.game===filter));
 const update=(id,key,value)=>onChange(rewards.map(r=>r.id===id?{...r,[key]:value}:r));
 const create=()=>onChange([...rewards,{id:createId(),title:'Thành tựu mới',description:'Điều kiện mở khóa',game:['all','global'].includes(filter)?'all':filter,metric:'games_completed',target:1,icon:'medal',tier:'bronze'}]);
 return <section className="admin-feature-section">
  <div className="admin-feature-heading"><div><h2>Quản lý huy hiệu thành tựu</h2><p>Thiết lập tên huy hiệu, biểu tượng và điều kiện chinh phục. Thành tựu được chia theo từng trò chơi.</p></div><button className="secondary-button" disabled={busy} onClick={create}><Icon name="plus" size={16}/> Thêm huy hiệu</button></div>
  <div className="admin-reward-filter"><label>Hiển thị thành tựu của <select value={filter} onChange={e=>setFilter(e.target.value)}>{getAchievementFilterOptions().map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label></div>
  <div className="admin-reward-grid">{filtered.map(r=>{
   const index=rewards.indexOf(r);
   return <div className="admin-reward-edit" key={r.id}>
    <div className="admin-reward-head"><b><Icon name={r.icon||'medal'} size={18}/> {r.title}</b><button className="admin-logout" disabled={busy||r.id==='all-nine'} onClick={()=>onChange(rewards.filter(x=>x.id!==r.id))}>Xóa</button></div>
    {ACHIEVEMENT_FIELDS.map(field=><SchemaField key={field.key} field={field} record={r} value={r[field.key]} disabled={busy} error={errors[`${index}.${field.key}`]} onChange={value=>update(r.id,field.key,value)}/>)}
    {errors[`${index}.id`]&&<p className="admin-error" role="alert">{errors[`${index}.id`]}</p>}
   </div>;
  })}</div>
  {errors.value&&<p className="admin-error" role="alert">{errors.value}</p>}
  <div className="admin-feature-actions"><button className="primary-button" disabled={busy||blocked} onClick={()=>onSave(rewards)}>Lưu thành tựu</button><button className="secondary-button" disabled={busy} onClick={()=>onReset(DEFAULT_REWARDS)}>Khôi phục danh sách mặc định</button></div>
 </section>;
}
