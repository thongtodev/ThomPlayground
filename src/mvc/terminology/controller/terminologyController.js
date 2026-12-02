import {DEFAULT_TERMINOLOGY} from '../model/terminologyModel.js';

/** Controller: all presentation decisions based on a single Model. */
const t=(model=DEFAULT_TERMINOLOGY)=>model||DEFAULT_TERMINOLOGY;
const escapeRegExp=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
export const term=(section,key,model)=>t(model)[section]?.[key]??'';
export const unit=(key,model)=>term('units',key,model)||key;
export const label=(key,model)=>term('labels',key,model)||key;
export function rankingRule(gameId,model){
  const text=term('rankingRules',gameId,model),old=DEFAULT_TERMINOLOGY.units.dep,current=unit('dep',model);
  return old===current?text:text.replace(new RegExp(`(?<![\\p{L}])${escapeRegExp(old)}(?![\\p{L}])`,'giu'),current);
}
export function rankingUnit(gameId,model) {
  return unit(t(model).games[gameId]?.rankingUnit||'dep',model);
}
export function resultUnit(gameId,metricKind,model) {
  const config=t(model);
  const id=config.games[gameId]?.resultUnits?.[metricKind]||config.metricUnits[metricKind]||'dep';
  return unit(id,model);
}
export function difficultyLabel(value,model) {return term('difficulties',value,model)||value;}
export function modeLabel(value,model) {return term('modes',value,model)||value;}
export function stageLabel(stage,model,{padding=0}={}) {
  const prefix=label('stage',model);
  if (stage===null||stage===undefined||stage==='')return label('defaultStage',model);
  const n=typeof stage==='number'?String(stage).padStart(padding,'0'):String(stage);
  return `${prefix} ${n}`;
}
export function variantLabel(gameId,variant,model) {
  if (!variant)return '';
  if (gameId==='thom-diamond'||gameId==='onet'||gameId==='miner') {
    const match=/^level-(\d+)$/.exec(variant);
    if (match)return stageLabel(match[1],model);
  }
  if (gameId==='reaction')return modeLabel(variant,model);
  if (gameId==='mole') {
    const parts=/^(classic|speed|traps)-(\d+)$/.exec(variant);
    if(parts)return `${modeLabel(parts[1],model)} · ${parts[2]} ${unit('time',model)}`;
  }
  const difficulty=term('difficulties',variant,model);
  if (difficulty)return difficulty;
  return String(variant).split('-').map(part=>term('difficulties',part,model)||modeLabel(part,model)).join(' · ');
}
/** Handle historical numeric score strings only, not normal Vietnamese prose. */
export function normalizeLegacyScoreText(value,model) {
  if(typeof value!=='string')return value;
  const config=t(model),scoreWord=unit('dep',model);
  let text=value;
  // Both legacy "điểm" and the shipped canonical "dép" may be present in
  // saved run labels. Restrict replacement to numerical scores/headings.
  const oldWords=new Set([config.legacy.scoreWord,DEFAULT_TERMINOLOGY.units.dep]);
  for (const oldWord of oldWords) {
    if (oldWord.toLocaleLowerCase('vi-VN')===scoreWord.toLocaleLowerCase('vi-VN'))continue;
    const old=escapeRegExp(oldWord);
    text=text
      .replace(new RegExp(`(\\d[\\d.,]*)[ \\t]+${old}(?=$|[^\\p{L}])`,'giu'),`$1 ${scoreWord}`)
      .replace(new RegExp(`(^|[^\\p{L}])([Tt]ổng|[Kk]ỷ lục|[Ss]ố)[ \\t]+${old}(?=[ \\t]*[:：]?[ \\t]*\\d)`,'gu'),`$1$2 ${scoreWord}`);
  }
  return text;
}
export function displayGameText(value,gameId,{score=false,model}={}) {
  if(typeof value!=='string')return value;
  const config=t(model),game=config.games[gameId],legacy=config.legacy;
  let text=value;
  if(game?.hasStages) {
    const original=new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(legacy.stageWord)}(?![\\p{L}\\p{N}])`,'giu');
    text=text.replace(original,(_match,offset)=>offset===0?label('stage',model):unit('stage',model));
    if (label('stage',model)!==DEFAULT_TERMINOLOGY.labels.stage) {
      text=text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(DEFAULT_TERMINOLOGY.labels.stage)}(?![\\p{L}\\p{N}])`,'giu'),(_match,offset)=>offset===0?label('stage',model):label('stage',model).toLocaleLowerCase('vi-VN'));
    }
  }
  if(score||game?.hasScores)text=normalizeLegacyScoreText(text,model);
  if(gameId==='mole'){
    for (const [old,mode] of Object.entries(legacy.modeAliases))text=text.replace(new RegExp(escapeRegExp(old),'gi'),modeLabel(mode,model));
    // The historical labels in saved results used the original localized modes.
    for (const [key,old] of Object.entries(DEFAULT_TERMINOLOGY.modes)) {
      const next=modeLabel(key,model);
      if (next!==old)text=text.replace(new RegExp(`(?<![\\p{L}])${escapeRegExp(old)}(?![\\p{L}])`,'giu'),next);
    }
  }
  for(const [old,newText] of Object.entries(legacy.aliases)) {
    const escaped=escapeRegExp(old);
    text=text.replace(new RegExp(escaped,'gi'),newText);
  }
  return text;
}

export function secondaryRankingLabel(game,value,model) {
  const fmt=n=>Number(n).toLocaleString('vi-VN',{maximumFractionDigits:2});
  if(game==='mines')return `${fmt(value)} ${unit('time',model)} ${label('secondaryTime',model)}`;
  if(game==='reaction')return `${fmt(value)} ${unit('reaction',model)} ${label('secondaryReaction',model)}`;
  if(game==='tic'||game==='connect4')return value?`${label('winningStreak',model)} ${fmt(value)} ${label('winningStreakSuffix',model)}`:label('noWinningStreak',model);
  return '';
}
