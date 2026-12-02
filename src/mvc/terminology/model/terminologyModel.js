import defaults from './terms.vi.json' with {type:'json'};

/**
 * Model: stable vocabulary identifiers + validated presentation overrides.
 * Game IDs, metric kinds, scoring rules and stored run records are NOT mutable here.
 * Only known string leaves can be overridden by Administrators.
 */
export const DEFAULT_TERMINOLOGY = defaults;
const EDITABLE_SECTIONS = Object.keys(defaults.editor.sections);
const MAX_LENGTH = {units:40,labels:100,difficulties:80,modes:100,rankingRules:500};
const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

export function normalizeTerminologyOverrides(value, {strict=false}={}) {
  if (!plain(value)) {
    if (strict) throw new Error('Thiết lập thuật ngữ phải là đối tượng.');
    return {};
  }
  const normalized={};
  for (const [section,fields] of Object.entries(value)) {
    if (!EDITABLE_SECTIONS.includes(section) || !plain(fields)) {
      if (strict) throw new Error(`Nhóm thuật ngữ không hợp lệ: ${section}`);
      continue;
    }
    for (const [key,label] of Object.entries(fields)) {
      if (!Object.hasOwn(defaults[section],key) || typeof label !== 'string' ||
          !label.trim() || label.length>MAX_LENGTH[section] || /[<>\u0000-\u001f\u007f]/.test(label)) {
        if (strict) throw new Error(`Giá trị thuật ngữ không hợp lệ: ${section}.${key}`);
        continue;
      }
      const trimmed=label.trim();
      if (trimmed!==defaults[section][key]) (normalized[section]??={})[key]=trimmed;
    }
  }
  return normalized;
}

export function createTerminology(overrides={}) {
  const allowed=normalizeTerminologyOverrides(overrides);
  return {
    ...defaults,
    ...Object.fromEntries(EDITABLE_SECTIONS.map(section=>[section,{...defaults[section],...allowed[section]}])),
  };
}

export function setTerminologyValue(overrides,section,key,text) {
  if (!EDITABLE_SECTIONS.includes(section)||!Object.hasOwn(defaults[section],key)) throw new Error('Khóa thuật ngữ không tồn tại.');
  const next={...normalizeTerminologyOverrides(overrides),[section]:{...overrides?.[section],[key]:text}};
  return normalizeTerminologyOverrides(next,{strict:true});
}

export const editableTerminologySections=Object.freeze(EDITABLE_SECTIONS);
