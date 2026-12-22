import {esc} from './dom.js';
import {eventVenueGroups,overviewFor} from './material-overview.js';
import {materialCalendarFor,fragmentConditionConflict,materialHasDateTrigger} from '../src/material-library.js';
import {trialTransitionMinutes} from './material-trial-conditions.js';
import {activeConditionRow} from '../src/material-conditions.js';
import {lookupVenue,venueBranch} from '../src/venue-links.js';
import {canonicalPlaceContext} from '../src/place-identities.js';
import {isHiddenPlace} from '../src/place-hidden.js';
import {bindingsByCategory,bindingsByPlace} from '../src/reading-data.js';
import {environmentBindingState,environmentBindingId,materialKeywordTargets} from '../src/material-subject-targets.js';
import {fitsLocalCalendar,hasWorldCalendar} from '../src/world-calendar.js';
import {availableCalendarViews,calendarLabel,materialCalendarChoices} from '../src/calendar-scopes.js';
import {tnActivationWords,tnNeedsKeyword} from '../src/tn-auto-regional.js';
import {natureOccurrenceFor} from '../src/tn-nature-keywords.js';
import {createSmartTextScanner} from '../src/smart-name-folding.js';

// LJ-R67-TRIAL: look up only actual links. A place's automatic exception is not an attachment.
export function trialAttachments(ui,f,categoryId,spatial,byRequest,settings) {
  const data=ui.engine.data,lib=data.materialLibrary;
  const byTarget=bindingsByCategory(data),byPlace=bindingsByPlace(data),rows=new Map();
  const targets=spatial ? [!f.ownBody && f.id,!byRequest && categoryId] : [environmentBindingId(f)];
  for(const id of targets.filter(Boolean)){
    if(!lib.bindings){
      for(const place of ui.reader?.boundPlacesForCategory?.(id) || [])if(place.enabled!==false)rows.set(place.id,place);
    }
    for(const [placeId,enabled] of byTarget.get(id) || []){
      if(!enabled || rows.has(placeId))continue;
      if(!spatial){
        const state=environmentBindingState(byPlace.get(placeId),f,lib);
        if(!state.attached || state.paused)continue;
      }
      rows.set(placeId,canonicalPlaceContext(placeId,data) || lib.places?.[placeId] || {id:placeId});
    }
  }
  const hidden=settings?.hiddenPlaceIds;
  return [...rows.values()].filter(row=>!hidden || !isHiddenPlace(row,hidden,data));
}

export function trialVenues(data,f) {
  const preview=f.eventPreview;
  if(!preview?.venueScopes?.length && !preview?.placeNames?.length)return;
  const typed=Boolean(f.venueTypeIds?.length), sites=new Map();
  let text,problem,search=false;
  function add(rule,name){
    const match=lookupVenue(data,rule,name,f.regionId);
    if(match.status==='ambiguous'){
      problem='有同名地点，请先在词条中选择具体地点';
      return;
    }
    if(match.id && (name || !typed)){
      sites.set(match.id,match);
      return;
    }
    if(typed){search=true;return;}
    const label=name || rule.area?.at(-1);
    const district=rule.areaId && lookupVenue(data,rule).row;
    const adminPath=district?venueBranch(data,district).area:rule.area || [];
    if(label)text ||= {name:label,adminPath,...(district && {adminNodeId:district.id}),trialVenue:true};
  }
  for(const rule of eventVenueGroups([f])){
    const anchors=rule.anchors.filter(name=>!rule.areaNames?.includes(name));
    const names=anchors.length?anchors:rule.names;
    if(rule.areaId && lookupVenue(data,rule).status==='missing'){
      problem='关联地区已失效，请重新选择地区';
      continue;
    }
    if(!names.length)add(rule,'');
    for(const name of names)add(rule,name);
  }
  return {sites:[...sites.values()],text,problem,search};
}

// LJ-R62-MATERIAL-TRIAL
export function appendTrialWord(input,word) {
  if (!input || input.readOnly || input.disabled) return {note:'当前输入框不可用'};
  const before=input.value;
  if(before.includes(word)) return {existing:true,note:'输入中已有「'+word+'」'};
  const added=(before && !before.endsWith('\n')?'\n':'')+word;
  const update=value=>{
    input.value=value;
    input.dispatchEvent(new input.ownerDocument.defaultView.Event('input',{bubbles:true}));
  };
  update(before+added);
  return {note:'已追加「'+word+'」',undo(){
    if(!input.value.startsWith(before+added))return false;
    update(before+input.value.slice(before.length+added.length));
    return true;
  }};
}

// LJ-PILOT-NATURE-TRIAL · 条件词只在沙盘中模拟，整条与单片都先检查此片允许的词。
function trialKeywords(engine,layer,cat,parts,input,settings) {
  const choices=new Map();
  const gated=parts.filter(p=>p.fragment.keywordGate ?? cat?.keywordGate);
  if(!gated.length)return choices;
  const nature=layer==='TN';
  const entry=input?.value && engine.collectChannelEntries([{is_user:true,mes:input.value}],
    layer,0,'preview',settings,false,nature?'TN:nature':layer)[0];
  const text=entry && (nature?engine.maskTrafficDurationForTimeChannel(entry.text):entry.text);
  const scanner=text && createSmartTextScanner([text]);
  const allowNature=nature && scanner ? natureOccurrenceFor(materialKeywordTargets(engine.data.materialLibrary)
    .filter(row=>row.layer==='TN' && row.keywordGate).flatMap(row=>row.activationKeywords || []),scanner) : undefined;
  for(const part of gated){
    const f=part.fragment;
    const find=words=>scanner && engine.findTriggerDetailed(text,words,scanner,undefined,allowNature);
    const words=nature?tnActivationWords(cat,f):f.eventPreview?.leadOnly?[]:f.activationKeywords ?? cat?.activationKeywords ?? [];
    const links=f.keywordSliceIds ?? cat?.keywordSliceIds ?? {};
    const specific=nature?words.filter(word=>Object.hasOwn(links,word)):[];
    const exact=find(specific), hit=exact || find(words);
    const word=hit?.trigger || specific[0] || words[0];
    const rank=exact?0:hit?1:nature && !word && tnNeedsKeyword(cat,f)?3:2;
    choices.set(part,{word,hit,rank});
  }
  return choices;
}

export function trialSelection(ui,{node,summary:s,piece},settings,doc) {
  const data=ui.engine.data;
  const parts=piece?[piece]:[s.base,...s.slices].filter(Boolean);
  const target={name:node.name,ids:parts.map(p=>p.entry.packageId)};
  const spatial=['IN','EX'].includes(node.layer);
  const transition=f=>trialTransitionMinutes(node.layer,f,data.materialLibrary);
  const conflict=p=>fragmentConditionConflict(p.fragment,s.cat || node,materialCalendarFor(data,p.fragment,s.cat),transition(p.fragment));
  const enabled=parts.filter(p=>p.on && p.hasText);
  const input=settings.skipUserLocationInput?null:doc?.getElementById('send_textarea');
  const cat=s.cat || data.materialLibrary.categories[node.categoryId];
  const choices=!spatial && trialKeywords(ui.engine,node.layer,cat,enabled,input,settings);
  if(choices?.size && !piece)enabled.sort((a,b)=>{
    const x=choices.get(a),y=choices.get(b);
    return (x?.rank ?? 2)-(y?.rank ?? 2) || (y?.hit?.end || 0)-(x?.hit?.end || 0);
  });
  const part=enabled.find(p=>!p.byRequest && !p.fragment.eventPreview?.leadOnly && !conflict(p)) ||
    enabled.find(p=>!conflict(p)) || enabled[0] || parts.find(p=>p.byRequest) || parts[0];
  if(!part?.hasText)
    return {...target,repair:!s.blockedBy,stop:s.blockedBy?s.blockedBy+'已停用':'没有可用正文'};
  if(!s.enabled || s.blockedBy || !part.on)target.stop=s.blockedBy?s.blockedBy+'已停用':'已停用';
  // A shared term can span calendars. Validate it against the chosen place below.
  const error=hasWorldCalendar(data)?'':conflict(part);
  if(error && spatial)return {...target,error,repair:true};
  if(error)Object.assign(target,{error,repair:true});
  const minutes=transition(part.fragment);
  const f=activeConditionRow(spatial ? {...part.fragment,subjectConditions:s.cat?.subjectConditions,subjectCalendar:s.cat?.subjectCalendar} :
    minutes?{...part.fragment,trialTransition:minutes}:part.fragment);
  const info=overviewFor(node,s,data.materialLibrary,data);
  const choice=choices && choices.get(part);
  const words=!spatial && f.activationKeywords?.length?f.activationKeywords:info.words;
  const alias=words.filter(w=>w!==node.name && node.name.includes(w)).sort((a,b)=>b.length-a.length)[0];
  const word=choice ? choice.word : words.find(w=>input?.value?.includes(w)) || alias || words.find(w=>w===node.name) || words[0];
  const spec=materialCalendarFor(data,f,s.cat);
  // LJ-R77-RETIRED: a saved month table can describe old dates but cannot open a live trial.
  const realmId=f.realmId || s.cat?.realmId;
  if(realmId && (realmId!=='gregorian' || hasWorldCalendar(data))){
    const fits=local=>fitsLocalCalendar(local,f,s.cat);
    const view=availableCalendarViews(data).find(fits);
    const name=calendarLabel(spec);
    if(!view)return {...target,error:'原历法「'+name+'」已停用，原条件已保留。请改选历法。',repair:true};
    if(!spatial && f.regionId && f.regionId!=='@any' && !materialCalendarChoices(data,f.regionId).some(fits)){
      return {...target,error:'适用地区没有使用「'+name+'」。请改选地区或当地历法。',repair:true};
    }
    target.calendarView=view;
  }
  const bound=trialAttachments(ui,f,node.categoryId,spatial,part.byRequest,settings);
  const venues=!spatial && trialVenues(data,f);
  const place=venues?venues.sites.find(site=>site.row)?.row || venues.text:
    bound.find(p=>p.id===ui.state?.selected?.id) || bound[0];
  const localWord=spatial && part!==s.base && f.activationKeywords?.[0];
  const linkedOnly=choice ? node.layer==='EV' && !materialHasDateTrigger(f,'EV') && !venues && !f.venueTypeIds?.length :
    !spatial && info.modes.every(mode=>mode==='提词／关联');
  const simulatedWord=choice && node.layer==='TN' ? (tnNeedsKeyword(cat,f)?word || '':'') :
    !spatial && word && (f.eventPreview?.planning?.floatingSession || !place && linkedOnly) ? word : '';
  const note=[part.byRequest && '仅手动挂接，须在已挂本片的地点',localWord && '场内触发词「'+localWord+'」'].filter(Boolean).join(' · ') ||
    (spatial?'按所在地点试算':'按片段条件试算');
  const conditional=spatial || venues || place || f.calendar || f.eventPreview?.planning || f.venueTypeIds?.length ||
    [f.conditions,f.subjectConditions,f.subjectCalendar].some(rule=>Object.values(rule || {}).some(value=>Array.isArray(value)?value.length:Boolean(value)));
  if(choice){
    target.conditionWord=word || '';
    if(choice.hit)Object.assign(target,{word,inputNote:'草稿提到「'+word+'」'});
  }else if(!target.stop && word && !part.byRequest && !f.eventPreview?.leadOnly && !(spatial && piece && piece!==s.base)){
    const added=settings.skipUserLocationInput?{note:'当前设置不读取用户输入'}:appendTrialWord(input,word);
    if(added.undo || added.existing){
      const ordinary=[s.base,...s.slices].filter(p=>p?.hasText && !p.byRequest && !p.fragment.eventPreview?.leadOnly);
      const standalone=part===s.base || f.environmentRole==='base' || ordinary.length===1 && f.environmentRole!=='slice' && !spatial;
      Object.assign(target,{word,undo:added.undo,inputNote:added.note,standalone});
      if(!conditional)return {...target,inputTrial:true};
    }else if(!conditional)return {...target,stop:added.note};
    else target.inputNote=added.note;
  }
  return {...target,fragment:f,spec,place,venues,localWord,simulatedWord,linkedOnly,note,byRequest:part.byRequest};
}

export {suggestedConditions} from './material-trial-conditions.js';

export function trialNotice(target,record,sandbox) {
  if(!target)return '';
  const pipe=record?.diagnostics?.materialPipeline;
  const match=row=>target.ids.includes(row.packageId);
  const hit=record?.packageIds?.some(id=>target.ids.includes(id));
  const row=pipe?.selected?.find(match) || pipe?.evaluated?.find(match);
  const route=row?.directKeyword?'独立激活词':row?.phaseStage==='before'?'节前预热':row?.typeReference?'分类自动补充':
    row?.attached?'手动挂接':row?.calendar?'会期':row?.regional?'地区条件':'';
  const conditional=target.conditionWord!==undefined;
  const note=sandbox ? (target.simulatedWord?(conditional?'按片段条件 · 模拟提到「'+target.simulatedWord+'」':'按片段条件·模拟提及名称'):target.fragment?target.note:'未读取草稿') : target.inputNote || target.note;
  const outcome=target.stop || target.error || (!record?'试算中…':hit?[route,'已带出'].filter(Boolean).join('·'):target.area?.hidden?'已屏蔽，本次不带出':target.area?.reason || '未带出，检查地点和条件');
  const label=note?.includes('「'+target.name+'」')?'':target.name;
  const invite=sandbox && !conditional && target.word ? '也可使用独立激活词「'+target.word+'」'+(target.standalone?'带出此片段正文':'唤醒词条，切片仍需符合条件'):'';
  const message=[label,note,outcome,sandbox && !target.word && target.inputNote].filter(Boolean).join(' · ');
  return `<div role="status" class="lj-cal-material${hit?' is-hit':''}"><span>${esc(message)}</span>${target.undo?'<button type="button" class="lj-button" data-story-peek-action="undo-word">撤销追加</button>':''}${invite?'<span class="lj-cal-word-hint" title="'+esc(target.inputNote)+'">'+esc(invite)+'</span>':''}</div>`;
}
