import { jumpLabel } from './jump-label.js';
import {isManualSlice, materialScopedSwitchId, materialCategoryControls, materialFragmentPath, materialRegionPath, fragmentConditionReview} from '../src/material-library.js';
import {draftCalendars} from './material-editor-data.js';
import {spatialMaterialCategory} from '../src/spatial-place-types.js';
import {materialBodyName,overviewFor,cardConditions,sliceClockSummary,eventAreaNames,eventVenueGroups,eventReferenceMatches,materialWakeText,eventWakeText,materialEmissionText,eventLeadText,eventLeadSummary} from './material-overview.js';
import {conditionBadge,sliceShortName} from './material-labels.js';
import {materialCountButtons} from './material-counts.js';
import {renderDrillButton} from './drill-button.js';
import {numberBadge,materialEditions,sourceLabel} from './material-editions.js';
import {isSelfCreatedMaterial} from '../src/material-numbers.js';
import {inheritedEventScope} from './material-event-scope.js';
import {venueLabels} from './material-venue-picker.js';
import {regionSelection,regionMember} from '../src/region-groups.js';
import {directoryBranch,subjectScopeParent,folderLead} from '../src/environment-directory.js';
import {memberList} from './region-member-picker.js';
import {isEventAreaRule,requiresEventVenue} from '../src/event-venues.js';
import {calendarName,inheritedTransition,limitBadges,limitLabels,typeNames} from './material-editor-settings.js';

// LJ-R62-DETAIL — one subject owns its original prose slots on every surface.
export const isDirectory = node => node.kind === 'layer' ||
  node.kind === 'material-category' && (!node.spatialKind || node.spatialKind === 'folder' || node.children.length > 0);
const count = text => Array.from(String(text || '').trim()).length;
export function materialSummary(node,model,settings,ui,records={}) {
  const data = ui.engine.data, lib = model.library, cat = lib?.categories[node.categoryId];
  const folder = isDirectory(node);
  const spatial = node.spatialKind && spatialMaterialCategory(lib.categories,node.categoryId);
  const entries = (node.sliceIds || []).map(id=>model.nodes.get(id)).filter(Boolean);
  const baseId = node.environmentSubject?.base?.id;
  function piece(entry) {
    if (!entry?.packageId) return null;
    const p = entry.package, fragment = lib?.fragments[entry.fragmentId] || {};
    const variant = ui.engine.editableVariantsForPackage(p.id)[0];
    const record = records[variant?.slotKey || 'P/'+p.id] || data.materialTextRecords?.['P/'+p.id];
    const original = variant?.body || p.body || fragment.body || '';
    const body = record?.body ?? original;
    const ref = p.sharedBodyRef || fragment.sharedBodyRef;
    const chars = record ? count(body) : count(body) || ref?.charCount || 0;
    const hasText = Boolean(chars || !record && (ref?.hasText || p.hasBody));
    const shared = data.sharedMaterials?.fragments?.[fragment.id];
    const source = p.userSlotId || isSelfCreatedMaterial(lib,fragment) ? '自建' : record ? '本地改稿' :
      shared?.bundledSource || fragment.bundledSource || fragment.officialJapanEvent ? '官方内置' :
      data.boardMaterials?.fragments?.[fragment.id] || p.regionPackId || fragment.regionPackId ? '地区包' :
      ref || shared ? '作者包' : '官方内置';
    const title = sliceShortName(entry.name.startsWith(node.name+'·') ? entry.name.slice(node.name.length+1) : entry.name,fragment);
    const byRequest=isManualSlice(fragment);
    const on=byRequest ? settings.groups[materialScopedSwitchId(p.id)]!==false : settings.packages[p.id]!==false;
    return {entry,fragment,title,body,record,original,chars,hasText,source,on,byRequest};
  }
  const base = piece(baseId ? entries.find(n=>n.fragmentId===baseId) : node);
  const slices = entries.filter(e=>e.fragmentId!==baseId).map(piece).filter(Boolean);
  const baseChars = base?.chars || 0;
  const chars = slices.reduce((sum,row)=>sum+row.chars,baseChars);
  const structure = [base?.hasText && materialBodyName(node.layer,folder),slices.length && slices.length+' 条条件切片'].filter(Boolean).join(' + ');
  const enabled = node.control.kind === 'package' ? settings.packages[node.control.id] !== false : settings.groups[node.control.id] !== false;
  const path = model.path(node.id);
  let blockedBy = !settings.masterEnabled ? '自动扫描' : settings.layers[node.layer] === false ? path[0]?.name+'通道' :
    path.slice(0,-1).reverse().find(n=>settings.groups[n.control.id]===false)?.name;
  if (!blockedBy && cat) {
    const sample = node.environmentSubject && (base || slices[0])?.fragment;
    const controls = materialCategoryControls(lib,cat,sample?.regionId,sample ? materialFragmentPath(lib,sample) : undefined);
    const paused = controls.reverse().find(id=>id!==node.control.id && settings.groups[id]===false);
    if (paused) blockedBy = data.controlGroups?.find(g=>g.controlGroupId===paused)?.label || cat.name;
  }
  const flags = [];
  if (!enabled) flags.push('已停用');
  if (blockedBy) flags.push('上级已停用');
  if (base?.hasText && !base.on) flags.push(folder?'泛类已停':'正文已停');
  const stopped=slices.filter(p=>!p.on).length;
  if (slices.length && slices.length===stopped) flags.push('切片全停');
  const tag = spatial?.effectiveExpansionTag || '';
  const tagProviderId = spatial?.expansionTagSourceId;
  const tagOrigin = spatial?.expansionTag?.trim() ? '自定' : tagProviderId && tagProviderId!==cat.id ? '继承' : '默认';
  return {folder,base,slices,stopped,chars,baseChars,flags,structure,enabled,blockedBy,tag,tagOrigin,tagProviderId,cat,
    priorityWords:spatial?.effectivePriorityKeywords || [],
    skipUserInput:settings.skipUserLocationInput,
    missing:[base,...slices].filter(p=>p?.hasText && !p.chars).map(p=>p.entry.packageId)};
}

// LJ-PILOT-SCOPE-ORIGIN · 个人改稿不等于改过范围，新加切片也不代表整条另设。
export function ownRegionSource(ui,category,entry) {
  const saved=ui.bridge.store.read().materialLibrary;
  const piece=entry && ([entry.base,...entry.slices.map(s=>s.fragment)].find(f=>f && !f.subjectSourceId));
  if (entry ? !piece || saved?.fragments?.[piece.id]?.regionId : saved?.categories?.[category.id]?.authorRegionId) return '个人单设';
  const row=piece || category;
  if (row.materialSource && !row.materialSource.bundled || ui.engine.data.boardMaterials?.[entry?'fragments':'categories']?.[row.id])
    return '资料包预填';
  return entry?'内置预填':'内置预设';
}

export function scopeCounts({inherited,total}) {
  return total?['跟随本层 '+inherited+' 条','下级另管 '+(total-inherited)+' 条']:[];
}

export function detailMarkup({node,model,summary:s,ui,author,desktop,esc,switchHTML,canRestore,custom,places,folded,counts,scope,canUndo}) {
  const {folder,base,slices,enabled,blockedBy,flags,cat}=s;
  const env = node.environmentSubject, lib=model.library, data=ui.engine.data;
  const bodyName=materialBodyName(node.layer,folder);
  const button=(action,label,attrs='',cls='')=>`<button type="button" class="lj-button ${cls}" data-detail-action="${action}" ${attrs}>${label}</button>`;
  const chip=(text,cls='')=>text?`<span class="lj-mat-chip ${cls}">${esc(text)}</span>`:'';
  const path=model.path(node.id);
  const environment=env || folder && cat && ['TN','EV'].includes(node.layer);
  const id=node.regionId || node.bodyRegionId || '@any';
  const parts=[base,...slices].filter(Boolean);
  const inherited=parts.map(({fragment})=>fragment.eventPreview?.localScope
    ? {...fragment,eventPreview:inheritedEventScope(fragment.eventPreview),venueTypeIds:fragment.eventPreview.defaultVenueTypeIds || []} : fragment);
  const f=inherited[0] || {regionId:id};
  const pathName=id!=='@any' && lib?.regions[id] ? materialRegionPath(lib,id).filter(r=>r.id!=='jp'||id==='jp').map(r=>r.name).join(' › ') : '';
  const selection=environment && regionSelection(data,id);
  const scopeFolder=environment && folder;
  const scopeBranch=scopeFolder && directoryBranch(lib,cat.id);
  const scopeTotals=scopeBranch?scopeCounts(scopeBranch):[];
  const crumbs=path.slice(0,-1)
    .map(p=>button('enter',esc(p.name),'data-id="'+esc(p.id)+'"','lj-detail-ancestor')).join('<span>›</span>');
  const members=selection?.memberIds || [], direct=selection?.mode==='direct';
  const region=id==='@any' ? '不限地区' : selection?.mode==='group' ? (lib.regions[id]?.name || id)+(members.length?'':' · 缺少成员') :
    direct && !members.length ? '指定地区 · 缺少成员' :
    direct && members.length>1 ? '指定地区·'+members.length :
    direct && members.length===1 && regionMember(data,members[0]).available ? regionMember(data,members[0]).path : pathName || id;
  const {current:realm,choices=[],saved,scopeText}=cat ? draftCalendars(data,{
    category:cat,regionId:id,sample:f,subject:{slices:inherited},spatial:!environment
  }) : {};
  const spec=realm?.calendarSpec;
  const unavailable=env && !folder && realm?.inactive;
  const calendar=realm?.inactive ? realm.label : scopeText || (choices.length>1 && !saved ? '各按当地历法' : calendarName(spec,realm?.calendarBase,realm?.realmId));
  const info=overviewFor(node,s,lib,data);
  const {words,headings,eventRules=[]}=info;
  const headingLabel=node.spatialKind?'手挂与通用标题':'发送给正文 AI 的标题';
  const modes=folder && node.layer==='TN' ? counts.modes : info.modes;
  const canEdit=author && Boolean(cat);
  const inactive=!enabled || Boolean(blockedBy);
  const event=node.layer==='EV' && !folder;
  const own=Boolean(env || node.packageId || slices.length || (!folder && node.spatialKind));
  const list=(id,label,content,cls='')=>`<details class="lj-mat-more ${cls}" data-overview="${esc(id)}"><summary>${esc(label)}</summary><div class="lj-mat-meta">${content}</div></details>`;
  const placeLink=count=>count?button('places',jumpLabel('package','region','已挂 '+count+' 处'),'aria-label="查看已挂接的 '+count+' 处地点"','lj-mat-places'):'';
  const field=(label,value,cls='')=>value?`<div class="lj-mat-fact ${cls}"><dt>${label}</dt><dd>${value}</dd></div>`:'';
  const venues=env?eventVenueGroups(inherited):[];
  const venueLabel=env && venueLabels(ui,f.regionId);
  const areas=venues.filter(isEventAreaRule);
  // LJ-PILOT-EVENT-READ · 同一组只合并相同的提示，不推断地点与别名的配对。
  const fixVenues=canEdit && event?button('edit-venues','去关联','', 'lj-mat-venue-fix'):'';
  const venueRows=(groups,local='')=>{
    if(!groups.length)return local?'<div class="lj-mat-scope">仅本片 · 不限场馆</div>':'';
    const lines=groups.map(group=>{
      const {area,anchors,names,areaNames}=group;
      const geographic=eventAreaNames(area,anchors,areaNames);
      const entire=isEventAreaRule(group);
      const regionLabel=entire?'整区生效':event?'场馆地区':'所在地区';
      const places=anchors.filter(a=>!geographic.includes(a));
      const shared=places.filter(name=>names.includes(name));
      const extra=names.filter(name=>!places.includes(name));
      const labeled=entries=>entries.map(name=>venueLabel(group,name)).join(' ');
      const sameArea=!local && !entire && area.length && areas.length<=3 &&
        areas.some(g=>g.areaId===group.areaId && g.area.join(' › ')===area.join(' › '));
      const where=(local || !entire && area.length && !sameArea || areas.length>3) &&
        field((local?'仅本片 · ':'')+regionLabel,area.length?venueLabel(group,''):'不限地区','strong');
      const fields=[
        field(event?'举办地点':'适用地点',labeled(places.filter(name=>!shared.includes(name))),'lj-mat-named'),
        field(event?'兼作当地名':'两栏共用',labeled(shared),'lj-mat-named'),
        field('地域识别名',esc(geographic.join('、'))),
        field('当地识别名',labeled(extra),'lj-mat-named'),
      ].filter(Boolean).join('');
      if(!fields && !where)return '';
      return '<section class="lj-mat-venue"><dl class="lj-mat-facts">'+(where || '')+fields+'</dl></section>';
    }).filter(Boolean);
    const entries=lines.length>3?list('venues'+local,'展开 '+lines.length+' 组地点与识别名',lines.join(''),'lj-mat-venues'):lines.join('');
    if(local)return entries;
    return '<div class="lj-mat-venue-bar"><span data-venue-summary></span>'+fixVenues+'</div>'+entries;
  };
  const lead=event ? eventLeadSummary(parts) : [];
  const leadBadge=text=>chip(text,text.includes('暂无可用正文')?'paused':'');
  const schedule=(lead.length===1 ? info.schedule.replace(/(?: · )?预热\d+天/gu,'') : info.schedule).replaceAll(' 至 ','–');
  const settings=env?f:cat;
  const preview=event && f.eventPreview;
  const transition=settings?.transitionMinutes ?? inheritedTransition(lib?.categories,env?subjectScopeParent(f):cat?.id);
  const showTransition=node.layer==='TN' && (settings?.transitionMinutes!=null || transition>0) &&
    (scopeBranch?.pieces || inherited).some(row=>row.environmentRole!=='base' && row.conditions?.startTime && row.conditions.endTime);
  const types=ids=>typeNames(lib,ids).map(t=>chip(t,'lj-mat-kind')).join('');
  const conditions=settings?.subjectConditions;
  const limits=limitBadges(conditions,settings?.subjectCalendar,spec);
  const group=selection?.mode==='group';
  const links=group && author && ui.manageRegionGroup ? button('manage-region',jumpLabel('package','region','管理组合'),'data-region-id="'+esc(id)+'"','lj-mat-places') : '';
  const showMembers=group || direct && members.length>1;
  const summary=showMembers ? memberList(data,members) : '';
  const groups=(group && members.length || members.length>3) ? list('regions','成员 '+members.length+' 处',summary) : summary;
  const wakeText=mode=>mode==='命中场所' ? (!base?.hasText && slices.length && slices.length===info.scoped ? '仅手动挂接':'按地点分类补充') :
    mode==='提词／关联' && !words.length ? '手动挂接' : materialWakeText(mode);
  const owner=environment && !node.explicitScope && path.slice(0,-1).find(n=>n.categoryId && (!node.scopeProviderId || n.categoryId===node.scopeProviderId));
  const from=(owner,label)=>owner?button('scope-source',esc(label),'data-id="'+esc(owner.id)+'"','lj-mat-source-link'):esc(label);
  const source=environment && (node.explicitScope?ownRegionSource(ui,cat,env):
    owner?from(owner,'沿用「'+owner.name+'」'):'默认');
  const modeText=event?eventWakeText(s,info):modes.map(wakeText).join('、');
  const sliceFacts=slices.map(({fragment:f})=>{
    const conditions=cardConditions(lib,f,data);
    if (!f.regionId || f.regionId===id || f.regionId==='@any')conditions.shift();
    if (event && f.calendar?.start && info.schedule) {
      const date=cardConditions(lib,{regionId:f.regionId,calendar:{start:f.calendar.start,end:f.calendar.end,additionalDates:f.calendar.additionalDates,leadDays:f.calendar.leadDays}},data);
      return conditions.filter(label=>!date.includes(label));
    }
    return conditions;
  });
  const sliceClock=sliceClockSummary(node.layer,slices.map(part=>part.fragment));
  const commonText=limits && limitLabels(conditions,settings?.subjectCalendar,spec).join(' ');
  const regionText=direct && members.length===1 && regionMember(data,members[0]).available ?
    '<span data-region-trail="'+esc(members[0])+'">'+esc(region)+'</span>' : esc(region);
  const applicability=environment && field(group?'地区组合':'适用地区',
    regionText+(scopeFolder?'<span class="lj-mat-scope-from"> · '+source+'</span>':''),'strong');
  const wholeText=areas.length>3?areas.length+' 个地区':areas.map(g=>venueLabel(g,'')).join('、');
  const wholeArea=areas.length && field('整区生效',wholeText,'strong');
  const timing=sliceClock && conditionBadge(sliceClock,slices[0].fragment,spec);
  const keywords=list=>list.map(word=>chip(word,'keyword')).join(' ');
  const keys=keywords(words);
  const directWords=node.layer==='TN' && limits && base?.hasText && base.on && !inactive && !unavailable && !s.skipUserInput &&
    (f.ownBody || f.standingBody || f.environmentRole==='base' || !slices.length && f.environmentRole!=='slice')
    ? words.filter(word=>(f.activationKeywords || cat.activationKeywords)?.includes(word) && !(f.keywordGate ?? cat.keywordGate)) : [];
  const otherWords=directWords.length && words.filter(word=>!directWords.includes(word));
  const inRegion=id==='@any'?'不限地区':group?'在「'+regionText+'」':direct && members.length>1?'在指定地区':'在'+regionText;
  const wordsInSentence=items=>items.map(word=>chip(word,'keyword')).join('或');
  const phrase=items=>items.length<=3 && items.join('').length<=30 ? wordsInSentence(items) :
    wordsInSentence(items.slice(0,1))+'等 '+items.length+' 个词';
  function windowLabel(scope,dates) {
    const c=scope || {}, labels=limitLabels(c,dates,spec);
    const months=c.months;
    if (months?.length>=3 && months.every((m,i)=>!i || +m===+months[i-1]+1)) {
      const name=m=>spec?.months?.[m-1]?.name || m+'月';
      const at=labels.indexOf(months.map(name).join('、'));
      if(at>=0)labels[at]=name(months[0])+'至'+name(months.at(-1));
    }
    if (c.weatherTypes?.length>1) {
      const start=labels.length-c.weatherTypes.length-(c.excludedWeatherTypes?.length || 0);
      const values=labels.splice(start,c.weatherTypes.length);
      labels.splice(start,0,values.join('／'));
    }
    return labels.map(label=>label.replace(' 至 ',c.endTime<c.startTime && label.startsWith(c.startTime+' ')?'至次日':'至')).join(' · ');
  }
  function conditionalWords() {
    if (!words.length) return '';
    const links=f.keywordSliceIds ?? cat.keywordSliceIds ?? {};
    const grouped=new Map();
    for (const word of words) {
      const ids=links[word];
      const key=Object.hasOwn(links,word)?JSON.stringify(ids):'';
      if (!grouped.has(key))grouped.set(key,{words:[],ids:key?ids:null});
      grouped.get(key).words.push(word);
    }
    const short=words.length<=3 && words.join('').length<=30;
    if (grouped.size===1 && grouped.has('') && short)
      return info.requiresKeyword || singleEvent?'':field('需满足前提的激活词',keys,'wide');
    const pieces=new Map(slices.map(p=>[p.fragment.id,p]));
    const rows=Array.from(grouped.values(),group=>{
      const targets=group.ids?.map(id=>pieces.get(id)).filter(Boolean);
      const text=!targets?(event?'按活动条件':'整条按条件选取'):!targets.length?'尚未指定切片':
        targets.map(({fragment:p,title,on,entry})=>{
          const name=sliceShortName(title,p) || entry.shortNumber;
          const when=windowLabel(p.conditions,p.calendar);
          return '<span>'+esc(name)+(on===false?'（已暂停）':'')+(when?'<small>'+esc(when)+'</small>':'')+'</span>';
        }).join('');
      return '<div><strong>'+esc(group.words.join('、'))+'</strong>'+text+'</div>';
    }).join('');
    return field('需满足前提的激活词',list('activation','查看 '+words.length+' 个激活词'+
      (grouped.has('') && grouped.size===1?'':'和对应切片'),rows,'lj-mat-word-links'),'word-list sentence');
  }
  function strictMeaning(){
    const links=f.keywordSliceIds ?? cat.keywordSliceIds ?? {};
    const enabledWords=words.filter(word=>!Object.hasOwn(links,word) || links[word].some(id=>slices.some(p=>p.fragment.id===id)));
    if (!enabledWords.length) return words.length?'激活词尚未指定切片，暂不带出。':'还没填激活词，暂不带出。';
    const ids=new Set(enabledWords.flatMap(word=>Object.hasOwn(links,word)?links[word]:parts.map(p=>p.fragment.id)));
    const targets=parts.filter(p=>ids.has(p.fragment.id));
    const common=windowLabel(conditions,settings?.subjectCalendar);
    const windows=[...new Set(targets.map(({fragment:p})=>windowLabel(p.conditions,p.calendar)))];
    const same=windows.length===1;
    const when=[common,same && windows[0]].filter(Boolean).join(' · ');
    const sample=enabledWords.length>3?enabledWords.filter(word=>Object.hasOwn(links,word))[0] || enabledWords[0]:enabledWords[0];
    const mention=enabledWords.length>3 ? wordsInSentence([sample])+'等词':phrase(enabledWords);
    const pieces=targets.map(p=>p.fragment.conditions || {});
    const by=[pieces.some(c=>c.startDate || c.months?.length || c.seasons?.length || c.weekdays?.length) && '日期',
      pieces.some(c=>c.startTime) && '时段',pieces.some(c=>c.weatherTypes?.length || c.excludedWeatherTypes?.length) && '天气'].filter(Boolean);
    const choose=by.length>1?by.slice(0,-1).join('、')+'和'+by.at(-1):by[0] || '各片条件';
    const limit=when?chip(when,'period')+'，':'';
    const action=same?'才会带出对应内容':'按'+choose+'选取对应切片';
    return (inactive?'启用后，':'')+inRegion+'，'+limit+'提到'+mention+'时，'+action+'。';
  }
  const commonLimits=limits && field(node.layer==='TN'?'整条条件':event?'额外生效限制':'适用限制',limits,env?'limits':'wide');
  const locations=modes.includes('场馆与会期') || modes.includes('场馆关联');
  const automatic=modes.includes('按日期') && !requiresEventVenue(f);
  const typesOnly=f.venueTypeIds?.length && !locations && !areas.length;
  const placeClause=[
    areas.length && (areas.length<=3?'在'+wholeText+'全区':'在指定的'+wholeText),
    locations && '到下列举办地点',
    typesOnly && '到'+types(f.venueTypeIds)+'这类场所',
  ].filter(Boolean).join('或');
  // 只有同一份活动正文可以把会期与直接提及合成一句。分别受限制的切片保留各自的判断。
  const singleEvent=event && !unavailable && base?.hasText && !slices.length && f.environmentRole==='base' &&
    !preview?.localScope && !preview?.leadOnly && !f.pendingCondition;
  const keywordLine=info.keywordGate ? conditionalWords() : directWords.length ? field('独立激活词','本轮你直接提到'+keywords(directWords)+'可带出正文'+
    (slices.length?'，切片仍按条件':'')+'。'+(otherWords.length?'其他激活词 '+keywords(otherWords):''),'sentence direct') :
    keys && field('独立激活词',keys,'wide');
  const eventLine=()=>{
    const date=schedule && chip(schedule.replace(/^会期限定 · /u,''),'period');
    const prefix=inactive || !base.on?'启用后，':'';
    const dateRange=id==='@any'?'不限地区，':group?'「'+regionText+'」范围内':direct && members.length>1?'指定地区内':regionText+'范围内';
    const wake=automatic?dateRange+(date?'自动带出':'按日期自动带出'):placeClause?placeClause+'，可带出活动正文':'手动挂到地点后，按条件带出';
    const during=date?date+'，':'';
    const gated=info.keywordGate && words.length;
    const duringWords=words.length && !s.skipUserInput && base.on && !inactive;
    if (gated && duringWords) {
      const calendarScope=date?(f.calendar?.leadDays?'会期或预热期间':'会期内'):'';
      const where=requiresEventVenue(f) && placeClause?'在上述范围内':inRegion;
      const restricted=[where,calendarScope,limits && '符合下列条件'].filter(Boolean).join('，');
      const simple=!automatic && !placeClause;
      const text=simple?[inRegion,date,limits && '符合下列条件'].filter(Boolean).join('，'):restricted;
      return [
        !simple && field('带出方式',prefix+during+wake+'。','sentence meaning'),
        field('需满足前提的激活词',text+'，提到'+phrase(words)+'时'+(simple?'会':'也可')+'带出。','sentence direct'),
        commonLimits, keywordLine,
      ].filter(Boolean).join('');
    }
    const mention=keys && duringWords ?
      '本轮你直接提到'+keys+(limits?'，可跳过上述限制。':date?'，会期外也可带出。':'也可带出。') : keys;
    return [
      field('带出方式',prefix+during+wake+'。','sentence meaning'),
      commonLimits,
      mention && field(gated?'需满足前提的激活词':'独立激活词',mention,gated?'wide':'sentence direct'),
    ].filter(Boolean).join('');
  };
  const localWeather=env && !unavailable && node.layer==='TN' && modes.length===1 && ['地区自动','不限地域 · 自动'].includes(modes[0]);
  const spatial=Boolean(node.spatialKind);
  const ordinary=spatial && !folder && modes.length===1 && modeText==='按地点分类补充';
  const impact=singleEvent ? eventLine() : info.requiresKeyword && !unavailable ? [
    field('带出方式',strictMeaning(),'sentence meaning'),
    keywordLine,
    modes.filter(m=>m.startsWith('指定') || m==='整区生效').map(m=>field('场所',esc(m))).join(''),
  ].filter(Boolean).join('') : localWeather ? [
    field('带出方式',inRegion+'，'+
      (inactive?'启用后':'')+'按条件自动带出'+(!base?.hasText && slices.length?'切片':'')+'。','sentence meaning'),
    commonLimits, keywordLine,
  ].filter(Boolean).join('') : [
    !event && applicability,
    schedule && field('会期',chip(schedule.replace(/^会期限定 · /u,''),'period'),'strong'),
    event && wholeArea,
    unavailable ? field('带出方式','<span class="lj-mat-conflict">'+
      (realm.elsewhere?'当地未使用「'+esc(realm.name)+'」':'「'+esc(realm.name)+'」已停用')+'，暂不带出。</span>','sentence meaning') :
    !scopeFolder && modeText && field('带出方式',event ?
      modeText.split(' · ').map(phrase=>'<span class="lj-mode-clause">'+esc(phrase)+'</span>').join('') :
      ordinary?'同类地点没有独立正文时，按条件补充。':esc(modeText==='地区自动'?'按地区自动匹配':modeText),ordinary?'sentence meaning':'meaning'),
    timing && field('切片时段',timing,'hours'),
    commonLimits,
    keywordLine,
  ].filter(Boolean).join('');
  const areaFacts=[
    event && !(singleEvent && automatic) && '<span>'+(group?'地区组合「'+regionText+'」':regionText)+'</span>',
    !folder && source && '<span>'+source+'</span>',
    scopeFolder && modeText && '<span>'+esc(modeText)+'</span>',
    showMembers && groups,
    !unavailable && calendar && '<span'+(realm?.inactive?' class="lj-mat-conflict"':'')+'>'+esc(calendar)+'</span>',
    links,
  ].filter(Boolean);
  function leadFact(){
    if(node.layer!=='EV' || !cat)return '';
    const local=folder ? cat.eventLeadDays : f.eventLeadDays;
    const inherited=folderLead(lib,folder?cat.parentId:subjectScopeParent(f));
    const from=local==null && inherited.providerId ? lib.categories[inherited.providerId]?.name : '';
    const source=from && (folder || !owner || owner.categoryId!==inherited.providerId)?'沿用「'+esc(from)+'」 · ':'';
    if (folder) {
      if (local==null && !from) return '';
      const days=local ?? inherited.days;
      return field('节前预热',source+(days?days+' 天':'不预热'),'warmup');
    }
    if (lead.length===1) return field('会前',source+leadBadge(lead[0]),'warmup');
    if (f.calendar?.start && (local===0 || from && !inherited.days)) return field('会前',source+'不预热','warmup');
    return '';
  }
  const facts=[
    environment && field('范围来源',areaFacts.join(''),'scope'),
    !environment && saved && (choices.length>1 || realm?.inactive) && field('日期依据',esc(calendar)),
    leadFact(),
    env && !(singleEvent && typesOnly) && field(singleEvent && placeClause?'同时限于':'适用场所类别',types(f.venueTypeIds)),
    showTransition && field('切片时段衔接',esc((settings?.transitionMinutes==null?'继承 · ':'')+(transition?transition+' 分钟':'准时切换'))),
    !event && wholeArea,
    eventRules.length && field('附加条件',esc(eventRules.join(' ／ ')),'wide'),
    info.emission && cat.semanticEmission && cat.semanticEmission!=='auto' && field('AI 识别目录',esc(materialEmissionText(cat))),
    info.badge && field('图标缩略字',esc(info.badge)),
  ].filter(Boolean).join('');
  const sameReference=preview && eventReferenceMatches(preview,conditions);
  const times=preview?.startTime && preview.endTime && !sameReference.time && preview.startTime+' 至 '+preview.endTime;
  const weather=preview?.weatherTypes?.length && !sameReference.weather && preview.weatherTypes;
  const reference=(times || weather) && field(times?(weather?'时段与天气参考':'时段参考'):'天气参考',[
    times && conditionBadge(times,{},spec),
    weather && limitBadges({weatherTypes:weather},null,spec)
  ].filter(Boolean).join(' '),'wide reference');
  const defaultTitle=headings.length===1 && headings[0]===(event?'展示全名 · '+node.name:
    spatial?'按分类名合并 · '+(s.tag || node.name):'隐藏标题');
  const tagOwner=path.slice(0,-1).find(n=>n.categoryId===s.tagProviderId);
  const tagSourceName=lib.categories[s.tagProviderId]?.name || '上级';
  const tagText=s.tagOrigin==='继承' ? (s.tag===tagSourceName?'':esc(s.tag)+' · ')+from(tagOwner,'沿用「'+tagSourceName+'」') :
    s.tagOrigin==='自定'?esc(s.tag)+'（自定）':s.tagProviderId?esc(s.tag):'';
  const names=[
    s.tag && tagText && field('归纳签',tagText,'lj-mat-sign'),
    s.priorityWords?.length && field('点名提权',list('priority',s.priorityWords.slice(0,2).join('、')+
      (s.priorityWords.length>2?' 等 '+s.priorityWords.length+' 词':''),esc(s.priorityWords.join('、'))+
      '<span>只调整这类地点在附近名单中的顺序。</span>'),'lj-mat-sign'),
    !defaultTitle && headings.length && field(headingLabel,esc(headings.join('、'))),
  ].filter(Boolean).join('');
  const jump=(id,text)=>button('jump',text+' ↓','data-anchor="'+id+'"','lj-mat-jump');
  const trial=ui.tryMaterial?button('try','试算'):'';
  const top=`<header class="lj-mat-head">
    <nav class="lj-mat-crumbs">${desktop?'':button('back','← 列表','','lj-nav-back-accent')}<div class="lj-mat-path">${crumbs}</div></nav>
    <div class="lj-mat-line"><h2>${esc(node.name)}</h2>
      ${blockedBy?chip('停用来源 · '+blockedBy,'paused'):''}
      <div class="lj-mat-tools">${folder?renderDrillButton(node.children.length || (author?null:0),'data-material-enter="'+esc(node.id)+'"',node.children.length?'下辖':'目录'):''}
      ${canEdit?button('edit',folder?'✎ 编辑目录':'✎ 编辑词条'):''}
      ${custom?button('delete','删除','','is-danger'):canRestore?button('restore',scopeFolder?'恢复目录设置':'恢复整条'):''}
      <span class="lj-material-switch-cell">${enabled && blockedBy?'随上级停':scope}${switchHTML(node,enabled,'branch',false,blockedBy)}</span></div></div>
    ${impact?'<dl class="lj-mat-facts lj-mat-lead'+(event?' lj-mat-event':'')+'">'+impact+'</dl>':''}
    ${scopeTotals.length?'<div class="lj-mat-scope-counts">'+scopeTotals.map(text=>'<span>'+text+'</span>').join(' · ')+'</div>':''}
    ${facts?'<dl class="lj-mat-facts lj-mat-origin">'+facts+'</dl>':''}
    ${env && venues.length?'<div class="lj-mat-venue-list">'+venueRows(venues)+'</div>':''}
    ${reference?'<dl class="lj-mat-facts lj-mat-origin lj-mat-reference">'+reference+'</dl>':''}
    <div class="lj-mat-meta">
      ${names?'<dl class="lj-mat-facts lj-mat-origin lj-mat-names">'+names+'</dl>':''}
      ${folder?materialCountButtons(counts,esc(node.id)):''}
      ${base?.hasText?jump('base',bodyName+' '+base.chars+'字'):''}
      ${slices.length?jump('slices','切片 '+slices.length+' 条 · '+(s.chars-s.baseChars)+'字'):''}
      ${places.assigned?button('classified',jumpLabel('package','region','用作分类 '+places.assigned+' 处'),'','lj-mat-places'):''}
      ${placeLink(places.rows.size)}
      ${numberBadge(node.shortNumber)}
      ${materialEditions(ui,node,parts,cat)}
      ${flags.filter(label=>label!=='上级已停用').map(label=>chip(label,'paused')).join('')}</div>
    ${own && parts.length && trial?'<div class="lj-mat-trial">'+trial+'<span data-trial-context></span><output data-trial-outcome>'+ (inactive?(enabled?'上级已停用':'本条已停用')+' · 不带出':'')+'</output></div>':''}
  </header>`;
  const bodyCard=(part,index)=>{
    const isBase=index===-1, f=part.fragment;
    const title=isBase ? bodyName : event && part.title===node.name && !Object.hasOwn(f,'sliceLabel') ? '' : sliceShortName(part.title,f);
    const toggle= !isBase || folder || slices.length || !part.on;
    const compare=author && part.source==='本地改稿' && !ui.materialEditor?.isUserFragment?.(f.id) && !custom;
    const conditions=isBase ? [] : sliceFacts[index];
    const hidden=!isBase && folded.has(f.id);
    const spatial=!isBase && ['IN','EX'].includes(node.layer);
    const scoped=spatial && isManualSlice(f);
    const mode=spatial ? scoped?'仅手动挂接':'同类自动' : '';
    const keywords= !env && !isBase ? f.activationKeywords || [] : [];
    const badges=conditions.filter(t=>t && t!==sliceClock && !['不限时间和天气','不限地区、日期、时段和天气','通用'].includes(t));
    const leadOnly=event && f.eventPreview?.leadOnly;
    const review=author && !isBase && cat && fragmentConditionReview(f,cat,spec,f.transitionMinutes ?? transition);
    const issue=review?.reason?'<span class="lj-mat-conflict" title="'+esc(review.reason)+'">⚠ '+esc(review.shortReason || review.reason)+'</span>':'';
    const conditional=(leadOnly?chip('仅预热期','lj-mat-kind'):'')+badges.map(t=>conditionBadge(t,f,spec)).join('')+
      chip(mode,scoped?'lj-mat-kind':'')+
      issue;
    const local=Boolean(event && f.eventPreview?.localScope);
    const scopeWords=local?[...typeNames(lib,f.venueTypeIds),...eventVenueGroups([f]).flatMap(g=>[...g.area,...g.anchors,...g.names])]:[];
    const baseLimits=isBase && env && limitBadges(f.conditions,{dayPart:f.calendar?.dayPart,timeWindows:f.calendar?.timeWindows},spec);
    const match=isBase?'':' data-match="'+esc([title,part.entry.shortNumber,leadOnly?'预热切片 仅预热期':'',commonText,...conditions,...keywords,...scopeWords,mode,scoped?f.scopeNote:''].join(' '))+'"';
    const preview=!isBase && part.body?'<span class="lj-mat-teaser" aria-hidden="true">'+esc(String(part.body).trim().slice(0,180))+'</span>':'';
    const caption=isBase?'<div class="lj-detail-card-title"><strong>'+esc(title)+'</strong><small>'+part.chars+'字 · '+esc(sourceLabel(part))+'</small></div>':
      '<button type="button" class="lj-mat-caption" data-detail-action="fold-one" aria-expanded="'+!hidden+'">'+
      '<span class="lj-mat-labels"><small class="lj-mat-order">#'+(index+1)+'</small>'+(title?'<strong>'+esc(title)+'</strong>':'')+conditional+
      (event && f.calendar?.start && !conditional && !title?chip('会期内'):'')+'</span>'+preview+'</button>';
    const move=!isBase && author ? button('up','↑','aria-label="上移切片" '+(index?'':'disabled'))+button('down','↓','aria-label="下移切片" '+(index===slices.length-1?'disabled':'')):'';
    const secondary=!isBase?trial+move:'';
    // LJ-PILOT-SLICE-NUMBER · 顺序留在片头，固定编号跟来源放在文末。
    const manualCount=spatial && !places.counts.get(f.id)?'<small class="lj-mat-manual-count">本片手挂 0 处</small>':'';
    const byline=isBase?'':'<footer class="lj-mat-byline">'+(scoped?'':manualCount)+'<small class="lj-mat-source">'+esc(sourceLabel(part))+'</small>'+numberBadge(part.entry.shortNumber,'lj-mat-source')+'</footer>';
    return `<section class="lj-detail-card lj-mat-card${!part.on?' is-paused':inactive?' is-upstream-paused':''}"${match} ${isBase?'data-base-card':'data-slice-card="'+esc(f.id)+'"'} data-package-id="${esc(part.entry.packageId)}">
      <header class="lj-detail-card-head">${caption}
      <div class="lj-detail-card-tools">
      ${isBase?'':placeLink(places.counts.get(f.id)) || (scoped?manualCount:'')}
      ${compare?button('restore-body','恢复本段原文'):''}
      ${secondary?'<span class="lj-mat-aux">'+secondary+'</span>':''}
      ${isBase?'':'<small>'+part.chars+'字</small>'}
      ${!isBase && author?button('edit-slice','✎','aria-label="编辑切片" title="编辑切片"'):''}
      ${toggle ? switchHTML(part.entry,part.on,'body',inactive) : ''}
      </div></header>
      ${keywords.length?chip('场内触发词：'+keywords.join('、'),'lj-mat-kind lj-slice-words'):''}
      ${scoped && f.scopeNote?'<div class="lj-mat-local">挂接备注 · '+esc(f.scopeNote)+'</div>':''}
      ${baseLimits?'<div class="lj-mat-scope">仅此正文的限制 '+baseLimits+'</div>':''}
      ${local && f.venueTypeIds?.length?'<div class="lj-mat-scope">仅本片适用 '+types(f.venueTypeIds)+'</div>':''}
      ${local && (!f.venueTypeIds?.length || eventVenueGroups([f]).length)?venueRows(eventVenueGroups([f]),f.id):''}
      ${lead.length>1 ? leadBadge(eventLeadText(part)):''}
      <div class="lj-mat-body" ${hidden?'hidden':''}>${esc(part.body || '暂无正文')}</div>
      ${byline}
      ${compare?`<details class="lj-mat-compare"><summary>对照原文</summary><div class="lj-mat-body">${esc(part.original || '原文为空')}</div></details>`:''}
    </section>`;
  };
  const emptyTitle=slices.length?'未设'+bodyName+'，按下方切片匹配':'未设'+bodyName;
  const baseCard=base?.hasText || base?.record ? bodyCard(base,-1) :
    `<div class="lj-mat-empty">${emptyTitle} ${canEdit?button('base','＋ 补写'+bodyName):''}</div>`;
  const find=slices.length>1 || canUndo?`<div class="lj-mat-search-row"><input type="search" data-card-search autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="查找当前词条的切片" placeholder="查找短名、条件、触发词或 #37"><output data-card-result aria-live="polite"></output>
    ${button('slices-on','开启匹配','hidden')+button('slices-off','关闭匹配','hidden')+(canUndo?button('undo-slices','撤销批量操作',inactive?'disabled':''):'')}</div>`:'';
  const sections=`<div class="lj-mat-slice-anchor"></div><div class="lj-mat-slice-tools"><div class="lj-mat-line lj-mat-slices"><strong>条件切片（共 ${slices.length} 条）</strong>
    ${s.stopped?chip('已关 '+s.stopped+' 条','paused'):''}
    <div class="lj-mat-tools">${slices.length?button('fold',slices.every(p=>folded.has(p.fragment.id))?'全部展开':'全部收起'):''}${canEdit?button('add-slice','＋ 加切片'):''}</div></div>${find}</div>`;
  return `<article class="lj-detail lj-mat-detail${inactive?' is-paused':''}" data-material-detail="${esc(node.id)}">${top}${own?baseCard+(slices.length || canEdit?sections:'')+slices.map(bodyCard).join(''):''}</article>`;
}
