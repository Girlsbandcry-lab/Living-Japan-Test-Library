import {fragmentConditionReview,isManualSlice,materialCalendarFor} from '../src/material-library.js';
import {environmentSliceTitle,environmentSubjectName,isEnvironmentBase} from '../src/environment-material-subjects.js';
import {environmentSubjectKey} from '../src/material-subject-targets.js';
import {materialNumber} from '../src/material-numbers.js';
import {limitLabels} from './material-editor-settings.js';
import {conditionBadge,sliceShortName} from './material-labels.js';
import {cardConditions,materialBodyName} from './material-overview.js';
import {trialTransitionMinutes} from './material-trial-conditions.js';
import {esc} from './dom.js';

// LJ-R75-READING-LABELS: display only. The binding and its search key retain their source identity.
function sliceName(f,name,environment){
  const label=sliceShortName(environment?environmentSliceTitle(f,name):f.title,f);
  return !f.sliceLabel && (label==='依条件显示' || label===name)?'':label;
}
function localTerms(data,f){
  return cardConditions(data.materialLibrary,f,data).slice(1)
    .filter(text=>!['不限时间和天气','不限地区、日期、时段和天气'].includes(text));
}
function unnamedTitle(lib,f,terms){
  const time=terms.find(t=>t.includes(':')) || terms[0];
  const word=f.activationKeywords?.[0];
  return [time?.replace(/(\d\d:\d\d)\s*至\s*(\d\d:\d\d)/u,'$1–$2'),word && '场内词 · '+word].filter(Boolean).join(' · ')
    || '切片 '+(materialNumber(lib,f) || f.id);
}

export function bindingDisplayName(target,lib){
  if(!target.spatialSlice)return target.name;
  const f=lib.fragments[target.id];
  return sliceName(f,lib.categories[f.categoryId].name,false) || unnamedTitle(lib,f,localTerms({materialLibrary:lib},f));
}

export function readingLabels(data,f){
  const lib=data.materialLibrary, cat=lib.categories[f.categoryId];
  const env=cat.layer==='TN' || cat.layer==='EV';
  const own=env?isEnvironmentBase(f):Boolean(f.ownBody);
  const name=env?environmentSubjectName(cat,f):cat.name;
  const key=env?environmentSubjectKey(cat,f):cat.id;
  const spec=materialCalendarFor(data,f,cat);
  const {subjectConditions,subjectCalendar}=env?f:cat;
  const limits=limitLabels(subjectConditions,subjectCalendar,spec);
  const common=limits.map((text,i)=>{
    const badge=conditionBadge(text,{conditions:subjectConditions},spec);
    return i?badge:'<span class="lj-reading-first-limit"><small title="主体条件 '+esc(limits.join('、'))+'">整条</small>'+badge+'</span>';
  }).join('');
  const alias=own?materialBodyName(cat.layer):sliceName(f,name,env);
  const terms=localTerms(data,f);
  if(f.eventPreview?.leadOnly)terms.push('仅预热期');
  const badges=terms.map(text=>conditionBadge(text,f,spec));
  if(!env && !own){
    if(isManualSlice(f)){
      const note=['仅手动挂接',f.scopeNote].filter(Boolean).join(' ');
      terms.push(note);
      badges.push('<span class="lj-condition-tag">'+esc(note)+'</span>');
    }
    if(f.activationKeywords?.length){
      const words=f.activationKeywords.join('、');
      terms.push('场内触发词：'+words);
      badges.push('<span class="lj-condition-tag" title="场内触发词：'+esc(words)+'">场内词 · '+esc(words)+'</span>');
    }
  }
  const review=!own && fragmentConditionReview(f,cat,spec,trialTransitionMinutes(cat.layer,f,lib));
  if(review?.reason)badges.push('<span class="lj-reading-conflict" title="'+esc(review.reason)+'">'+esc(review.shortReason || review.reason)+'</span>');
  else if(review?.time && f.conditions?.startTime && review.time!==f.conditions.startTime+'–'+f.conditions.endTime)
    badges.push(conditionBadge('生效 '+review.time));
  const region=f.regionId!=='@any' && lib.regions?.[f.regionId]?.name;
  const caption=alias || (!badges.length?unnamedTitle(lib,f,terms):common?'本片':'');
  return {key,own,name,region,common,caption,badges:badges.join(''),conditions:[...limits,...terms].join(' · ')};
}
