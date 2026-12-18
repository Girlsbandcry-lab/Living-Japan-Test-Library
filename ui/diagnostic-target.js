import { jumpLabel } from './jump-label.js';
import {parseMaterialNumberQuery as shortNumber} from '../src/material-numbers.js';
import {esc} from './dom.js';
import {buildMaterialsModel} from './materials.js';
import {cardConditions, eventVenueGroups, materialBodyName} from './material-overview.js';
import {describeDate,fragmentConditionText} from './environment-condition-editor.js';
import {calendarShift} from '../src/material-calendar-axis.js';
import {fitsLocalCalendar} from '../src/world-calendar.js';
import {isManualSlice, materialCalendarFor, MATERIAL_ANY_REGION_ID, regionPath} from '../src/material-library.js';
import {tnActivationWords,tnNeedsKeyword} from '../src/tn-auto-regional.js';
import {regionalWakePath} from '../src/region-groups.js';
import {limitLabels,typeNames} from './material-editor-settings.js';
import {trialTransitionMinutes} from './material-trial-conditions.js';
import {sliceShortName} from './material-labels.js';
import {administrativePlaceReasons,ambiguousAreaMessage,diagnosticWording} from './diagnostic-reasons.js';
import {MATERIAL_LAYER_LABELS} from '../src/material-catalog.js';
import {interfaceMode} from '../src/ui-preferences.js';
import {normalizeSearchText} from '../src/search-text.js';
import {surfaceNameOf} from '../src/place-surface-names.js';
import {playerAdultVisibility} from '../src/player-adult-visibility.js';
import {exclusiveCalendarSpec,exclusiveEntryConditionText,mergePlaceExclusiveMaps} from '../src/place-exclusive-entries.js';
import {environmentBindingId} from '../src/material-subject-targets.js';
import {requiresEventVenue} from '../src/event-venues.js';

// LJ-R68-DIAGNOSTIC-TARGET: query the selected record. Never put the target into the story.
const scope='diagnostic-target';
const unique=values=>[...new Set(values.filter(Boolean))];
const label=(status,actual)=>({injected:actual?'已展开':'会带出',closed:'被关闭',empty:'没写正文'})[status];
const unknown='这份记录没有保留具体原因。';
const line=(key,value)=>value?'<div class="lj-diag-probe-line"><span>'+esc(key)+'</span><div>'+esc(value)+'</div></div>':'';
const button=(key,text)=>'<button type="button" class="lj-button" data-lj-probe="'+esc(key)+'">'+esc(text)+'</button>';
const choice=(key,row)=>'<button type="button" class="lj-diag-probe-item'+(row.slice?' is-slice':'')+'" data-lj-probe="'+esc(key)+'"><span>'+esc(row.name)+'</span><small>'+esc(row.path)+'</small></button>';
const note=text=>'<p>'+esc(text)+'</p>';

function fragmentsOf(model,node){
  return [node,...(node.sliceIds || []).map(id=>model.nodes.get(id))].filter(n=>n?.fragmentId)
    .map(n=>({entry:n,fragment:model.library.fragments[n.fragmentId]}));
}
function sliceName(node,entry,f,model,data){
  if (f.ownBody || f.id===node.environmentSubject?.base?.id) return materialBodyName(node.layer,Boolean(node.children.length));
  return sliceShortName(entry.name,f) || cardConditions(model.library,f,data).join(' · ') || entry.shortNumber;
}
function pieceTarget(subject,part,model,data){
  return {...subject,number:part.entry.shortNumber,slice:part.entry.packageId,
    name:sliceName(subject.node,part.entry,part.fragment,model,data),path:subject.path+' › '+subject.node.name};
}
function subjectTarget(node,model){
  const path=model.path(node).slice(0,-1).map(n=>n.name).join(' › ');
  return {node,library:model.library,parts:fragmentsOf(model,node),name:node.name,path,number:node.shortNumber};
}
// LJ-PILOT-WORD-PROBE · 检索、单片说明和当前预览共用本片有效词。
function partWords(category,f){
  if(category?.layer==='TN')return tnActivationWords(category,f);
  if(category?.layer==='EV')return f.activationKeywords ?? category.activationKeywords ?? [];
  return f.activationKeywords || [];
}
function materialTargets(model,data,query){
  const result=[],number=shortNumber(query),needle=normalizeSearchText(query);
  for(const node of model.search(number || needle)){
    if(!number && node.kind!=='material-subject' && !node.spatialKind && !node.fragmentId)continue;
    const subject=subjectTarget(node,model),parts=subject.parts;
    if(!number && !parts.length && (!node.spatialKind || node.spatialKind==='folder'))continue;
    if(!number || number===node.shortNumber)result.push(subject);
    for(const {entry,fragment:f} of parts) {
      if(entry===node || f.id===node.environmentSubject?.base?.id)continue;
      if(number ? number!==entry.shortNumber : ![entry.name,...partWords(model.library.categories[f.categoryId],f)].some(t=>t && normalizeSearchText(t).includes(needle)))continue;
      result.push(pieceTarget(subject,{entry,fragment:f},model,data));
    }
  }
  return result;
}

function placeTargets(entity,entries=[]){
  const name=surfaceNameOf(entity);
  const address=[entity.adminPath].flat().map(n=>typeof n==='string'?n:surfaceNameOf(n));
  const path=['地区',...address,entity.displayType || entity.type].filter(Boolean).join(' › ');
  return [{place:entity,name,path},...entries.map(exclusive=>({place:entity,exclusive,
    name:exclusive.title || exclusiveEntryConditionText(exclusive),path:'地点专属 › '+name,slice:'LJ_PEX_'+entity.id+'_'+exclusive.id}))];
}

function recordReason(evidence,kind,actual,storyState){
  if(evidence.conditionConflict)return evidence.conditionConflict;
  if(evidence.spatial){
    const {automatic,conflict,subject,conditions,conditionReason}=evidence.spatial;
    const route=automatic?'同类补充':'本处手挂';
    if(conflict)return route+' · '+conflict;
    const mismatch=conditionReason==='weather_excluded' || conditionReason?.endsWith('_mismatch') && !['region_mismatch','keyword_mismatch'].includes(conditionReason);
    const owner=mismatch?(subject?'整条条件':'本片条件'):'';
    const reason=({calendar_mismatch:'日期或日照时段不符',period_mismatch:'时段不符',season_mismatch:'季节不符'})[conditionReason] ||
      recordReason({reason:conditionReason,conditionReason,conditions},kind,actual,storyState);
    return [route,owner,reason].filter(Boolean).join(' · ');
  }
  const reason=evidence.reason;
  if (reason==='disabled')return '这条资料已停用。';
  if (reason==='binding_off')return '本处挂接已暂停。';
  if (reason==='empty_body')return '没有可用正文。';
  if (reason==='floating_session')return '场次浮动，未按日期自动带出。';
  if (reason==='matched')return '前置已满足，未记录后续取用原因。';
  if (!reason && !evidence.conditionReason) return unknown;
  const message=diagnosticWording({status:'unmet',kind,evidence,storyState,conditionReason:evidence.conditionReason}).reason;
  return actual?message.replaceAll('本轮','上轮').replaceAll('当前','当时'):message;
}

function placeReason(d,id,actual){
  const match=d.placeMatch || {};
  if(match.stopReason==='ex_disabled')return '未读取地点通道。';
  const replaced=match.displacedPlaces?.find(x=>x.id===id);
  if(replaced)return replaced.suppressionReason==='older_floor_place'?'较新的消息指定了其他地点。':'同条消息中后写的地点优先。';
  if(match.addressPrefixes?.some(x=>x.id===id))return '地址中还有更具体的地点，定位到了下级。';
  // LJ-R79-DIAGNOSTIC-PLACE
  if(match.ambiguousPlaceIds?.includes(id))return match.boardFolders?'同名地点待辨，请补充地域名或上级名。':administrativePlaceReasons.ambiguous_named_place;
  const rejected=match.administrativeRejections?.find(x=>x.id===id);
  const suppressed=match.suppressedMatches?.find(x=>x.id===id);
  const reason=rejected?.reason || suppressed?.suppressionReason;
  const trigger=rejected?.trigger || suppressed?.trigger;
  if(administrativePlaceReasons[reason]){
    const why=reason==='administrative_context_ambiguous' && ambiguousAreaMessage(match) || administrativePlaceReasons[reason];
    return (trigger?'文字匹配到「'+trigger+'」，':'文字与地点名匹配，')+why;
  }
  if(reason==='covered_by_full_name')return '这个名字是更完整地点名的一部分。';
  if(reason==='later_valid_place' && suppressed?.keptId)return '文字与地点名匹配，最终采用了另一个地点。';
  if(d.livingAreaExpansion?.sections?.some(s=>s.outputIds?.includes(id)))return '只列入周边或下辖名单，没有定位到这里。';
  if(match.directPlaceIds?.length)return (actual?'上轮':'这次')+'定位到其他地点。';
  if(match.activeAdministrativeContext)return '只定位到地区，没有定位到这里。';
  if(match.ambiguousAdministrativeContext)return ambiguousAreaMessage(match);
  return match.directPlaceIds?.length===0?'没有识别到具体地点。':unknown;
}

function missingConditionWord({node,library,parts:all,slice},parts,d){
  const pipe=d.materialPipeline,cat=library?.categories[node.categoryId];
  if(cat?.layer!=='TN' || !parts.length || !Array.isArray(pipe?.keywordMatches) || !Array.isArray(pipe.evaluated))return '';
  const paths=(pipe.contexts || []).filter(c=>!c.attachedOnly).map(c=>c.regionIds ??
    (library.regions[c.climateRegionId]?regionPath(library,c.climateRegionId).map(r=>r.id):[]));
  if(!paths.length)paths.push([]);
  if(!parts.every(({fragment:f})=>paths.every(ids=>tnNeedsKeyword(cat,f,regionalWakePath(library,f.regionId,ids)))))return '';
  const hits=new Map(pipe.keywordMatches.filter(m=>m.layer==='TN').map(m=>[m.categoryId,m]));
  function read({fragment:f}){
    const id=f.subjectId || (f.activationKeywords?node.control.id:cat.id);
    const hit=hits.get(id) || (!f.activationKeywords && hits.get(cat.id));
    if(!hit)return;
    const words=partWords(cat,f);
    return (hit.natureKeywords || [hit.trigger]).find(word=>words.includes(word));
  }
  if(parts.some(read))return '';
  if(slice && hits.size)for(const part of all){
    const other=read(part);
    if(other)return '读到「'+other+'」，这个词对应其他切片。';
  }
  if(!d.channels?.TN?.entries?.length)return '';
  const piece=slice?'本片':'本条';
  return parts.some(({fragment})=>partWords(cat,fragment).length)
    ? '这次没有读到'+piece+'对应的激活词。' : piece+'还没有可用的激活词。';
}

export function diagnosticTargetReasons(target,record,recordKind,rows){
  const d=record?.diagnostics || {},pipe=d.materialPipeline || {},actual=recordKind==='actual';
  const {place,node,slice,exclusive}=target;
  const parts=target.parts?.filter(p=>!slice || p.entry.packageId===slice) || [];
  const number=slice ? parts[0]?.entry.shortNumber : target.number;
  const ids=new Set(place?[slice || 'place:'+place.id]:parts.map(p=>p.entry.packageId));
  const result=[];
  const add=(key,value)=>result.push([key,value]);
  const switches=d.switchSnapshot;
  if(switches?.masterEnabled===false || d.reason==='master_off' || d.placeMatch?.stopReason==='master_disabled')return [['被关闭','提示注入总开关已关闭。']];
  if(record?.status==='macro_not_expanded')return [['未展开','上轮未展开背景资料。']];
  if(record?.status==='macro_dropped')return [['未确认送出','背景已展开，但在待发内容里没找到这段原文。']];
  if(!record || d.detailLevel==='basic')return [['记录不足',unknown]];
  if(place && !exclusive){
    for(const ev of pipe.evaluated || [])if(ev.entityId===place.id && ev.attached && ev.base && ['IN','EX'].includes(ev.layer) && ev.conditionsMatched)
      ids.add(ev.packageId);
  }
  for(const row of rows){
    const owner=place && !exclusive && row.placeId===place.id && ['place','expansion'].includes(row.kind);
    const inGroup=row.affectedIds?.some(id=>ids.has(id));
    if(!owner && !ids.has(row.id) && !inGroup && !(number && row.numberRefs?.includes(number)))continue;
    const title=owner?row.kind==='place'?'地点正文':'地点展开':inGroup?row.name:row.name!==target.name?row.name:'';
    add(label(row.status,actual),[title,row.source,row.reason,row.editionLabel,row.pausedBinding && '本处手挂已暂停'].filter(Boolean).join(' · '));
  }
  if(place){
    const evidence=exclusive && d.placeExclusiveEntries?.evaluated?.find(row=>row.packageId===slice);
    if(!result.length){
      const direct=d.placeMatch?.directPlaceIds ?? d.livingAreaExpansion?.directPlaceIds;
      if(!evidence && (direct?.includes(place.id) || d.placeMatch?.activeAdministrativeContext?.id===place.id))
        return [['已定位',exclusive?'已定位到这里，未记录这条专属切片的取用原因。':'已定位到这里，未记录具体的正文取用原因。']];
      const reason=evidence?recordReason(evidence,'exclusive',actual,d.restoredStoryState):placeReason(d,place.id,actual);
      add(reason===unknown?'记录不足':'未带出',reason);
    }
    return result;
  }
  if(result.length)return result;
  if(!parts.length && number)return [['未带出',d.proseEditions?'这次没有记录到本目录下符合条件的资料。':unknown]];
  if(switches?.layers?.[node.layer]===false)return [['被关闭',MATERIAL_LAYER_LABELS[node.layer]+'通道已关闭。']];
  const matches=[...(pipe.evaluated || []),...(pipe.spatialMisses || [])].filter(row=>ids.has(row.packageId));
  const reasons=unique(matches.map(row=>{
    if(!actual && node.layer==='EV' && row.conditionReason==='calendar_mismatch'){
      const f=parts.find(p=>p.entry.packageId===row.packageId)?.fragment;
      const c=f?.calendar, date=d.restoredStoryState?.date;
      if(d.restoredStoryState && !date?.day && c?.start?.day)return '这次没有读到具体日期。';
      if(c?.start?.day>0 && c.end?.day>0 && c.start.month===date?.month && c.end.month===date.month &&
        c.end.day>=c.start.day && !c.additionalDates?.length && !c.japanSolarTerm && !f.eventPreview?.planning){
        if(date.day<c.start.day-(c.leadDays || 0))return c.leadDays?'还没到节前预热期。':'会期还没开始。';
        if(date.day>c.end.day && !c.tailDays)return '会期已结束。';
      }
    }
    if(row.conditionReason || !row.blocker)return recordReason(row,'material',actual,d.restoredStoryState);
    return row.blocker==='binding_off'?'本处挂接已暂停。':'记录到停用开关，未确认其他条件全部符合。';
  }));
  if(reasons.length)return reasons.map(text=>['未带出',text]);
  if(d.duplicatesRemoved?.some(row=>ids.has(row.packageId || row.id || row)))return [['未带出','相同正文已经展开。']];
  if(!actual && d.restoredStoryState?.realmId && parts.length && parts.every(p=>!fitsLocalCalendar(d.restoredStoryState,p.fragment,node)))
    return [['未带出','当前地点使用的历法与这篇资料不同。']];
  if(recordKind==='preview'){
    const missing=missingConditionWord(target,parts,d);
    if(missing)return [['未带出',missing]];
  }
  const scoped=parts.some(p=>isManualSlice(p.fragment));
  const paused=pipe.pausedBindings?.find(row=>parts.some(p=>row.targetId===p.fragment.id || row.targetId===environmentBindingId(p.fragment)));
  if(paused)add('来源暂停',paused.source==='automatic'?'本处自动补充已关闭。':'本处手动挂接已暂停。');
  if(!actual && pipe.contexts && ['EX','IN'].includes(node.layer)){
    const local=pipe.contexts.find(c=>!c.attachedOnly && !c.climateOnly);
    if(!local)add('未带出','没有定位到可使用该分类的具体地点。');
    else if(scoped && parts.length===1)add('仅手动挂接','本地点没有生效的单片挂接。');
    else if(local.hasAuthoredBody && local.materialTypeId===node.categoryId)add('自动补充','此处已有独立正文，通用资料需要手动挂接。');
    else if(local.materialTypeId!==node.categoryId)add('未带出','没有记录到该分类的自动补充或有效手挂。');
  }
  if(!actual && pipe.evaluated && parts.length && parts.every(p=>requiresEventVenue(p.fragment,node.layer)))
    add('未带出','没有记录到符合指定地区或场所的取用来源。');
  return result.length?result:[['记录不足',unknown]];
}

function describe(target,model,data,state){
  if(!target.place && !target.parts?.length)return '';
  if(target.place){
    if(!target.exclusive)return '';
    const spec=exclusiveCalendarSpec(data,{...target.exclusive,placeId:target.place.id});
    return line('专属条件',limitLabels(target.exclusive.conditions,null,spec).join(' · ') || exclusiveEntryConditionText(target.exclusive,{calendarSpec:spec}))+
      line('场内触发词',target.exclusive.activationKeywords?.join('、'));
  }
  const {node,parts,slice}=target;
  const selected=slice?parts.find(part=>part.entry.packageId===slice):parts.find(p=>p.entry===node || p.fragment.id===node.environmentSubject?.base?.id) || (parts.length===1?parts[0]:null);
  const items=selected?[selected]:parts;
  const spatial=node.spatialKind;
  const category=model.library.categories[node.categoryId];
  const common=spatial?category:items.find(p=>p.fragment.subjectConditions || p.fragment.subjectCalendar)?.fragment;
  const realm=items[0].fragment.realmId || category?.realmId;
  const spec=state && Object.hasOwn(state,'calendarSpec') && (!realm || realm===(state.realmId || state.calendarSpec?.realmId || 'gregorian'))
    ? state.calendarSpec : materialCalendarFor(data,items[0].fragment,category);
  const inherited=limitLabels(common?.subjectConditions,common?.subjectCalendar,spec);
  const local=selected && (!spatial || slice || selected.entry===node) && selected.fragment;
  const transition=local && trialTransitionMinutes(node.layer,local,model.library);
  const extra=local?fragmentConditionText(model.library,local,{asParts:true,calendarSpec:spec}):[];
  if(local && inherited.length){
    const keepRegion=local.regionId && local.regionId!==MATERIAL_ANY_REGION_ID;
    extra.splice(keepRegion?1:0,extra.length,...limitLabels(local.conditions,local.calendar,spec));
  }
  const wordParts=slice?items:parts;
  const keywords=gated=>unique(wordParts.flatMap(({fragment:f})=>
    Boolean(f.keywordGate ?? category?.keywordGate)===gated?partWords(category,f):[]));
  const words=spatial?line('独立激活词',unique(category?.activationKeywords || []).join('、')):
    line('独立激活词',keywords(false).join('、'))+line('需满足前提的激活词',keywords(true).join('、'));
  const venues=eventVenueGroups(items.map(p=>p.fragment));
  const areas=venues.filter(rule=>!rule.names.length && !rule.anchors.length);
  const sites=items.some(p=>requiresEventVenue(p.fragment,node.layer)) && !areas.length ? venues.flatMap(rule=>rule.anchors.length?rule.anchors:rule.names):[];
  const categories=typeNames(model.library,unique(items.flatMap(p=>p.fragment.venueTypeIds || [])));
  const calendar=selected?.fragment.calendar;
  let lead='';
  if(calendar?.leadDays && calendar.start?.day>0 && !calendar.additionalDates?.length && !calendar.japanSolarTerm){
    const from=calendarShift({...calendar.start,year:state?.date?.year},-calendar.leadDays,spec);
    if(from)lead=describeDate(from,spec)+'起';
  }
  return line('适用范围',unique(areas.map(rule=>rule.area.join(' › '))).join('、'))+line('指定地点',unique(sites).join('、'))+
    line('场所分类',categories.join('、'))+line('整条条件',inherited.join(' · '))+
    line(slice?'本片条件':'适用条件',extra.join(' · '))+
    line('时段衔接',transition?transition+' 分钟':'')+line('节前预热',lead)+
    words+
    (spatial && selected && slice?line('场内触发词',selected.fragment.activationKeywords?.join('、')):'')+
    (spatial && selected && slice ? line('适用地点',isManualSlice(selected.fragment)?'仅手动挂接':'同类自动'):'')+
    (isManualSlice(selected?.fragment)?line('挂接备注',selected.fragment.scopeNote):'');
}

export function createDiagnosticTarget(ui){
  const catalog=ui.bridge.catalog;
  let query='',timer,version=0,selected,model,modelData,visibility,readingOnly,exclusiveMap;
  let record,recordKind,rows,places=[],terms=[],slices=[],more,count=24,loading=false,error='';
  function stop(){
    version++; clearTimeout(timer);
    if(loading)catalog.cancelSearch?.(scope);
    loading=false;
  }
  function reset(){
    stop();query='';selected=more=model=exclusiveMap=null;terms=[];places=[];slices=[];count=24;error='';
  }
  function contents(){
    if(selected){
      const reasons=diagnosticTargetReasons(selected,record,recordKind,rows);
      const {node,place,parts=[]}=selected;
      const description=describe(selected,model,ui.engine.data,record?.diagnostics?.restoredStoryState);
      const heading='<div class="lj-diag-probe-head"><h3>'+esc(selected.name)+'</h3>'+button('list','换个目标')+'</div>';
      const details=line('归属',[selected.path,selected.number].filter(Boolean).join(' · '))+reasons.map(r=>line(...r)).join('');
      const live=description && recordKind==='actual'?'<small>以下为现在的设置</small>':'';
      const owner=selected.exclusive?'<button class="lj-button" data-lj-diag-place="'+esc(place.id)+'" data-diag-destination="exclusive" data-diag-entry="'+esc(selected.exclusive.id)+'">'+jumpLabel('diagnostic','region','查看专属切片')+'</button>':button('open',place?jumpLabel('diagnostic','region','查看地点'):jumpLabel('diagnostic','package','查看词条'));
      const actions=owner+button('calendar','打开日历');
      const pieces=selected.slice?[]:parts.filter(p=>p.entry!==node && p.fragment.id!==node.environmentSubject?.base?.id);
      const children=pieces.length?'<div class="lj-diag-probe-head"><h3>条件切片 · '+pieces.length+'</h3></div>'+
        pieces.map(({entry,fragment},i)=>choice('piece:'+entry.packageId,{slice:true,
          name:'#'+(i+1)+' '+sliceName(node,entry,fragment,model,ui.engine.data),
          path:unique(diagnosticTargetReasons({...selected,slice:entry.packageId},record,recordKind,rows).map(([state])=>state)).join(' · ')})).join(''):'';
      return heading+details+live+description+'<div class="lj-diag-probe-actions">'+actions+'</div>'+children;
    }
    if(!query.trim())return note('输入目标名称、别名或编号。查找不会改变这次结果。');
    const output=[],lookup=normalizeSearchText(query);
    const hits=[...terms,...places,...slices].sort((a,b)=>Number(normalizeSearchText(b.name)===lookup)-Number(normalizeSearchText(a.name)===lookup));
    for(const row of hits.slice(0,count))output.push(choice('select:'+row.key,row));
    if(hits.length>count || more)output.push(button('more','显示更多'));
    if(error)output.push(note(error));
    if(loading)output.push(note('正在查找地点…'));
    return output.join('') || note('没有找到符合的目标。');
  }
  function syncModel(){
    const permitted=playerAdultVisibility(ui),simple=interfaceMode(ui)==='simple';
    if(modelData!==ui.engine.data || permitted!==visibility || simple!==readingOnly){
      const previous=selected?.node && simple===readingOnly && permitted.showPlaces===visibility.showPlaces && selected;
      const needle=query;
      reset();modelData=ui.engine.data;visibility=permitted;readingOnly=simple;
      if(previous){
        model=buildMaterialsModel(ui.engine,{readingOnly,visibility});
        query=needle;
        terms=materialTargets(model,modelData,query.trim()).map((t,i)=>({...t,key:'t'+i}));
        const subject=terms.find(t=>t.node.id===previous.node.id && !t.slice);
        selected=terms.find(t=>t.node.id===previous.node.id && t.slice===previous.slice);
        const part=!selected && subject?.parts.find(p=>p.entry.packageId===previous.slice);
        if(part)selected=pieceTarget(subject,part,model,modelData);
      }
    }
  }
  function focusMaterial({nodeId,fragmentId}){
    reset();
    syncModel();
    model=buildMaterialsModel(ui.engine,{readingOnly,visibility});
    const node=model.nodes.get(nodeId);
    if(!node)return false;
    const subject=subjectTarget(node,model);
    const part=fragmentId && subject.parts.find(p=>p.fragment.id===fragmentId);
    if(fragmentId && !part)return false;
    selected=part?pieceTarget(subject,part,model,modelData):subject;
    query=selected.number || selected.name;
    terms=[{...subject,key:'t0'}];
    if(part)terms.push({...selected,key:'t1'});
    return true;
  }
  function html(current,kind,items){
    record=current;recordKind=kind;rows=items;
    syncModel();
    return '<section class="lj-diag-probe"><div class="lj-diag-probe-bar">'+button('back','← 返回结果')+
      '<strong>查未激活原因</strong><input type="search" data-lj-probe-query autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="查找目标" placeholder="输入名称、别名或编号" value="'+esc(query)+'"></div>'+
      '<div class="lj-diag-probe-scroll">'+contents()+'</div></section>';
  }
  function repaint(root,top=false){
    const panel=root.querySelector('.lj-diag-probe-scroll');
    panel.innerHTML=contents();
    if(top)panel.scrollTop=0;
  }
  function input(field){
    const root=field.closest('.lj-diag-probe');
    stop();query=field.value;selected=more=null;places=[];terms=[];slices=[];count=24;error='';
    const needle=normalizeSearchText(query.trim());
    if(!needle){repaint(root,true);return;}
    const stamp=version,valid=()=>stamp===version && root.isConnected;
    loading=true;
    repaint(root,true);
    timer=setTimeout(async()=>{
      if(!valid())return;
      model ||= buildMaterialsModel(ui.engine,{readingOnly,visibility});
      terms=materialTargets(model,modelData,query.trim()).map((t,i)=>({...t,key:'t'+i}));
      if(shortNumber(query)){loading=false;repaint(root);return;}
      repaint(root);
      function fail(){
        if(!valid())return;
        loading=false;error='地点暂时无法查询。';repaint(root);
      }
      function receive(page,index=0){
        if(!valid())return;
        loading=false;
        for(const item of page.items || []){
          const entity=item.entity || item;
          if(!visibility.acceptsPlace(entity) || !surfaceNameOf(entity))continue;
          const [row]=placeTargets(entity);
          places.push({...row,key:'p'+places.length});
        }
        more=index+1<page.pages?async()=>{
          try{receive(await catalog.textSearchPage(page.queryId,{page:index+1,pageSize:page.pageSize}),index+1);}
          catch{fail();}
        }:null;
        repaint(root);
      }
      try{
        if(!exclusiveMap){
          const store=ui.bridge.store.read();
          exclusiveMap=mergePlaceExclusiveMaps(modelData.authorPlaceExclusiveEntries || modelData.placeExclusiveEntries,store.placeExclusiveEntries,store.placeExclusiveOrder);
        }
        for(const [id,list] of Object.entries(exclusiveMap)){
          const matching=list.filter(x=>[x.title,...(x.activationKeywords || [])].some(word=>word && normalizeSearchText(word).includes(needle)));
          if(!matching.length)continue;
          const entity=catalog.get(id) || await catalog.resolve(id);
          if(!valid())return;
          if(!entity || !visibility.acceptsPlace(entity))continue;
          for(const row of placeTargets(entity,matching).slice(1))slices.push({...row,key:'s'+slices.length});
        }
        await catalog.startTextSearch(query.trim(),{requestScope:scope,regionCode:'00',regionFilter:visibility.regionFilter,pageSize:24,
          onUpdate({type,result}){if(type==='complete')receive(result);else if(type==='error')fail();}});
      }catch{fail();}
    },160);
  }
  async function action(element){
    const root=element.closest('.lj-diag-probe');
    const key=element.dataset.ljProbe;
    if(key==='open'){
      if(selected.place)await ui.locateRegion(selected.place);
      else await ui.locateMaterialNode(selected.slice || selected.node.id);
      return;
    }
    if(key==='calendar'){
      [...element.ownerDocument.querySelectorAll('[data-story-peek-toggle]')].find(e=>e.getClientRects().length)?.click();
      return;
    }
    if(key==='more'){
      count+=24;
      if(count>terms.length+places.length+slices.length && more){element.disabled=true;await more();}
      else repaint(root);
      return;
    }
    if(key==='list'){
      selected=null;root.querySelector('input').focus();
    }else if(key.startsWith('select:')){
      selected=[...terms,...places,...slices].find(row=>row.key===key.slice(7));
    }else if(key.startsWith('piece:')){
      const part=selected.parts.find(p=>p.entry.packageId===key.slice(6));
      if(!part)return;
      selected=pieceTarget(selected,part,model,modelData);
    }
    repaint(root,true);
  }
  return {html,input,action,reset,focusMaterial};
}
