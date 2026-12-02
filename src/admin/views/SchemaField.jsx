import React from 'react';
/** One accessible field renderer for all declarative admin forms. */
export default function SchemaField({field,value,onChange,error,disabled=false,record=null}){
 const id=`admin-${record?.id||'setting'}-${field.key}`;
 const locked=disabled||Boolean(field.readOnlyWhen?.(record));
 const invalid=Boolean(error);
 const shared={'aria-invalid':invalid||undefined,'aria-describedby':invalid?`${id}-error`:undefined,disabled:locked,id};
 let control;
 if(field.type==='checkbox')control=<input {...shared} type="checkbox" checked={Boolean(value)} onChange={e=>onChange(e.target.checked)}/>;
 else if(field.type==='select'){
  const options=typeof field.options==='function'?field.options():field.options;
  const allowed=options.some(([key])=>key===value);
  control=<select {...shared} value={value??''} onChange={e=>onChange(e.target.value)}>
   {!allowed&&value!=null&&<option value={value}>{value} (giá trị đang lưu)</option>}
   {options.map(([key,label])=><option key={key} value={key}>{label}</option>)}
  </select>;
 }else if(field.type==='range')control=<input {...shared} type="range" min={field.min} max={field.max} step={field.step} value={value??field.min} onChange={e=>onChange(Number(e.target.value))}/>;
 else control=<input {...shared} type={field.type==='url'?'url':field.type==='number'?'number':'text'} value={value??''} required={field.required} min={field.min} max={field.max} step={field.step} maxLength={field.maxLength} placeholder={field.placeholder} onChange={e=>onChange(field.type==='number'?(e.target.value===''?'':Number(e.target.value)):e.target.value)}/>;
 return <label htmlFor={id} className={field.type==='checkbox'?'admin-check':undefined}>
  {field.label} {field.suffix&&<b>{value}{field.suffix}</b>}
  {control}
  {invalid&&<small id={`${id}-error`} className="admin-error" role="alert">{error}</small>}
 </label>;
}
