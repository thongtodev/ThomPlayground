import React,{useMemo} from 'react';
import SchemaField from './SchemaField.jsx';
import {ADMIN_FIELD_SCHEMAS,validateAdminSetting} from '../schema/settingsSchema.js';
import {youtubeEmbed} from '../../core/validation/youtube.js';

/** Value is owned by Admin; schema controls labels, constraints, inputs and saving. */
export default function SchemaSettingsForm({settingKey,value,onChange,onSave,busy=false}){
 const schema=ADMIN_FIELD_SCHEMAS[settingKey];
 const errors=useMemo(()=>validateAdminSetting(settingKey,value),[settingKey,value]);
 if(!schema)return null;
 const blocked=Object.keys(errors).length>0;
 const preview=settingKey==='radio'&&value?.youtubeUrl?youtubeEmbed(value.youtubeUrl):'';
 return <section className={`admin-feature-section ${schema.className||''}`}>
  <h2>{schema.title}</h2>
  {schema.note&&<p>{schema.note}</p>}
  <div className={settingKey==='moleAppearance'?'mole-setting-grid':undefined}>
   {schema.fields.map(field=><SchemaField key={field.key} field={field} value={value?.[field.key]} error={errors[field.key]} disabled={busy} onChange={next=>onChange({...value,[field.key]:next})}/>)}
  </div>
  {preview&&<iframe className="admin-radio-preview" title="Xem trước playlist" src={preview} allow="encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin"/>}
  {errors.value&&<p className="admin-error" role="alert">{errors.value}</p>}
  <button className="primary-button" disabled={busy||blocked} onClick={()=>onSave(value)}>{schema.submitLabel}</button>
 </section>;
}
