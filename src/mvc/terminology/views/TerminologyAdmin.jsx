import React,{useEffect,useMemo,useState} from 'react';
import {createTerminology,DEFAULT_TERMINOLOGY,editableTerminologySections,normalizeTerminologyOverrides} from '../model/terminologyModel.js';
import {rankingUnit,resultUnit,rankingRule,stageLabel} from '../controller/terminologyController.js';

const toDraft=overrides=>Object.fromEntries(editableTerminologySections.map(section=>[
  section,{...DEFAULT_TERMINOLOGY[section],...overrides?.[section]}
]));

/** View: render forms only; Model validates; Controller renders preview. */
export default function TerminologyAdmin({value={},busy=false,onSave}) {
  const [draft,setDraft]=useState(()=>toDraft(value));
  const [changed,setChanged]=useState(false);
  useEffect(()=>{setDraft(toDraft(value));setChanged(false);},[value]);
  const error=useMemo(()=>{
    try {normalizeTerminologyOverrides(draft,{strict:true});return '';} catch(e){return e.message;}
  },[draft]);
  const preview=useMemo(()=>createTerminology(draft),[draft]);
  const edit=(section,key,next)=>{
    setDraft(prev=>({...prev,[section]:{...prev[section],[key]:next}}));
    setChanged(true);
  };
  const reset=()=>{setDraft(toDraft({}));setChanged(true);};
  const save=()=>{if(!error)onSave(normalizeTerminologyOverrides(draft,{strict:true}));};
  return <section className="admin-feature-section terminology-admin" aria-labelledby="terminology-admin-title">
    <div className="admin-feature-heading"><div><h2 id="terminology-admin-title">Quản lý thuật ngữ & đơn vị</h2>
      <p>Sửa tại đây, lưu một lần và áp dụng cho bảng xếp hạng, kết quả, lịch sử và những giao diện đã nối với bộ thuật ngữ chung. Không đổi dữ liệu gốc hoặc luật chơi.</p></div></div>
    <div className="terminology-preview" aria-live="polite">
      <b>Xem trước</b><span>{preview.labels.ranking}</span>
      <span>{rankingRule('puzzle',preview)}</span>
      <span>{stageLabel(2,preview,{padding:2})}: 250 {rankingUnit('puzzle',preview)} · 21 {resultUnit('puzzle','steps',preview)}</span>
    </div>
    {editableTerminologySections.map(section=><details key={section} className="terminology-group" open={section==='units'||undefined}>
      <summary>{DEFAULT_TERMINOLOGY.editor.sections[section].title} <small>({Object.keys(DEFAULT_TERMINOLOGY[section]).length} mục)</small></summary>
      <p>{DEFAULT_TERMINOLOGY.editor.sections[section].description}</p>
      <div className="terminology-fields">
        {Object.keys(DEFAULT_TERMINOLOGY[section]).map(key=><label key={key} className="terminology-field">
          <span className="terminology-field-key"><b>{key}</b>{DEFAULT_TERMINOLOGY.editor.hints[key]&&<small>{DEFAULT_TERMINOLOGY.editor.hints[key]}</small>}</span>
          {section==='rankingRules'?
          <textarea value={draft[section][key]??''} rows={2} maxLength={500} onChange={e=>edit(section,key,e.target.value)}/>:
          <input type="text" value={draft[section][key]??''} maxLength={section==='units'?40:100} onChange={e=>edit(section,key,e.target.value)}/>}
        </label>)}
      </div>
    </details>)}
    {error&&<p role="alert" className="admin-error">{error}</p>}
    <div className="terminology-actions">
      <button type="button" className="primary-button" disabled={busy||!changed||!!error} onClick={save}>Lưu thuật ngữ</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={reset}>Đặt lại mặc định</button>
    </div>
  </section>;
}
