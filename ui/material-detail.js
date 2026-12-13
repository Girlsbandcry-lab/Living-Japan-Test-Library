import { jumpLabel } from './jump-label.js';
import {isManualSlice, materialScopedSwitchId, materialCategoryControls, materialFragmentPath, materialRegionPath, fragmentConditionReview} from '../src/material-library.js';
import {draftCalendars} from './material-editor-data.js';
import {spatialMaterialCategory} from '../src/spatial-place-types.js';
import {materialBodyName,overviewFor,cardConditions,eventAreaNames,eventVenueGroups,materialWakeText,eventWakeText,materialEmissionText,eventLeadText,eventLeadSummary} from './material-overview.js';
import {conditionBadge,sliceShortName} from './material-labels.js';
import {materialCountButtons} from './material-counts.js';
import {renderDrillButton} from './drill-button.js';
import {numberBadge,materialEditions,sourceLabel} from './material-editions.js';
import {isSelfCreatedMaterial} from '../src/material-numbers.js';
import {inheritedEventScope} from './material-event-scope.js';
import {venueLabels} from './material-venue-picker.js';
import {regionSelection,regionMember} from '../src/region-groups.js';
import {memberList} from './region-member-picker.js';
import {isEventAreaRule} from '../src/event-venues.js';
import {calendarName,inheritedTransition,limitBadges,typeNames,worldName} from './material-editor-settings.js';

const compactParagraphs=value=>String(value || '').replace(/\n(?:[ \t]*\r?\n)+/gu,'\n');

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
    const title = entry.name.startsWith(node.name+'·') ? entry.name.slice(node.name.length+1) : entry.name;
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
  const tagOrigin = spatial?.expansionTag?.trim() ? '自定' : spatial?.authoredExpansionTag ? '继承' : '默认';
  return {folder,base,slices,stopped,chars,baseChars,flags,structure,enabled,blockedBy,tag,tagOrigin,cat,
    missing:[base,...slices].filter(p=>p?.hasText && !p.chars).map(p=>p.entry.packageId)};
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
  const provider=lib?.categories[node.scopeProviderId];
  const scopeSource=node.separateScope?'单独设置':node.explicitScope ? (folder?'本目录设置':'本条设置') :
    provider?'继承自「'+provider.name+'」':'默认不限地区';
  const crumbs=path.slice(0,-1)
    .map(p=>button('enter',esc(p.name),'data-id="'+esc(p.id)+'"','lj-detail-ancestor')).join('<span>›</span>');
  const members=selection?.memberIds || [], direct=selection?.mode==='direct';
  const region=id==='@any' ? '不限地区' : selection?.mode==='group' ? (lib.regions[id]?.name || id)+(members.length?'':' · 缺少成员') :
    direct && !members.length ? '指定地区 · 缺少成员' :
    direct && members.length>1 ? '指定地区·'+members.length :
    direct && members.length===1 && regionMember(data,members[0]).available ? regionMember(data,members[0]).path : pathName || id;
  const {current:realm,choices=[],saved}=cat ? draftCalendars(data,{
    category:cat,regionId:id,sample:f,subject:{slices:inherited},spatial:!environment
  }) : {};
  const spec=realm?.calendarSpec;
  const calendar=realm?.inactive ? realm.label : choices.length>1 && !saved ? '各按当地历法' : calendarName(spec,realm?.calendarBase);
  const info=overviewFor(node,s,lib,data);
  const {words,headings,eventRules=[]}=info;
  const headingLabel=node.layer==='TN'?'关联参考标题':'发送给正文 AI 的标题';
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
  const venueRows=(groups,local='')=>{
    if(!groups.length)return local?'<div class="lj-mat-scope">仅本片 · 不限场馆</div>':'';
    const lines=groups.map(group=>{
      const {area,anchors,names,areaNames}=group;
      const labeled=entries=>entries.map(name=>venueLabel(group,name)).join(' ');
      const geographic=eventAreaNames(area,anchors,areaNames);
      const entire=isEventAreaRule({area,anchors,names});
      const regionLabel=entire?'整区生效':event?'场馆所在地区':'地点所在地区';
      const fields=[
        (local || !entire && area.length || areas.length>3) && field((local?'仅本片 · ':'')+regionLabel,area.length?venueLabel(group,''):'不限地区','strong'),
        field(event?'举办地点':'适用地点',labeled(anchors.filter(a=>!geographic.includes(a)))),
        field('地域识别名',esc(geographic.join('、'))),
        field('当地识别名',labeled(names)),
      ].filter(Boolean).join('');
      return fields?'<dl class="lj-mat-facts lj-mat-venue">'+fields+'</dl>':'';
    }).join('');
    return groups.length>3?list('venues'+local,'展开 '+groups.length+' 组地点与识别名',lines,'lj-mat-venues'):lines;
  };
  const lead=event ? eventLeadSummary(parts) : [];
  const leadBadge=text=>chip(text,text.includes('暂无可用正文')?'paused':'');
  const schedule=lead.length===1 ? info.schedule.replace(/(?: · )?预热\d+天/gu,'') : info.schedule;
  const settings=env?f:cat;
  const preview=event && f.eventPreview;
  const times=preview?.startTime && preview?.endTime && preview.startTime+' 至 '+preview.endTime;
  const transition=settings?.transitionMinutes ?? inheritedTransition(lib?.categories,cat?.id);
  const types=ids=>typeNames(lib,ids).map(t=>chip(t,'tag')).join('');
  const limits=limitBadges(settings?.subjectConditions,settings?.subjectCalendar,spec);
  const group=selection?.mode==='group';
  const links=group && author && ui.manageRegionGroup ? button('manage-region',jumpLabel('package','region','管理组合'),'data-region-id="'+esc(id)+'"','lj-mat-places') : '';
  const showMembers=group || direct && members.length>1;
  const summary=showMembers ? memberList(data,members) : '';
  const groups=members.length>3 ? list('regions','查看 '+members.length+' 处',summary) : summary;
  const wakeText=mode=>mode==='命中场所' ? (!base?.hasText && slices.length && slices.length===info.scoped ? '仅手动挂接':'按地点分类补充') :
    mode==='提词／关联' && !words.length ? '手动挂接' : materialWakeText(mode);
  const facts=[
    environment && field('适用地区',[esc(worldName(ui)),direct && members.length===1 && regionMember(data,members[0]).available ?
      '<span data-region-trail="'+esc(members[0])+'">'+esc(region)+'</span>' : esc(region),esc(calendar)].join(' · '),'strong'),
    environment && field('范围来源',esc(scopeSource)),
    !environment && saved && (choices.length>1 || realm?.inactive) && field('日期依据',esc(calendar)),
    showMembers && field(group?'组合成员':'指定地区',groups+links,members.length>3?'':'wide'),
    env && field('适用场所类别',types(f.venueTypeIds)),
    node.layer==='TN' && cat && (settings?.transitionMinutes!=null || transition) && field('时段衔接',esc((settings?.transitionMinutes==null?'继承 · ':'')+(transition?transition+' 分钟':'准时切换'))),
    areas.length && field('整区生效',areas.length>3?areas.length+' 个地区':areas.map(g=>venueLabel(g,'')).join(' '),'strong'),
    (info.schedule || lead.length) && field('会期',esc(schedule)+(lead.length===1?' '+leadBadge(lead[0]):''),'strong'),
    limits && field(node.layer==='TN'?'共同环境条件':event?'额外生效限制':'适用限制',limits,'wide'),
    eventRules.length && field('附加条件',esc(eventRules.join(' ／ ')),'wide'),
    modes.length && field('带出方式',esc(event?eventWakeText(s,info):modes.map(wakeText).join('、'))),
    info.emission && field('AI 识别目录',esc(materialEmissionText(cat))),
    info.badge && field('图标缩略字',esc(info.badge)),
    words.length && field('独立激活词',esc(words.join('、')),'wide'),
    (times || preview?.weatherTypes?.length) && field('活动参考',[
      times && '举办时段 '+conditionBadge(times,{},spec),
      preview.weatherTypes?.length && '天气 '+limitBadges({weatherTypes:preview.weatherTypes},null,spec)
    ].filter(Boolean).join(' ')+'<span>不限制带出</span>','wide reference'),
  ].filter(Boolean).join('');
  const names=[
    s.tag && field('展开归纳标签',esc(s.tag+'（'+s.tagOrigin+'）'),'tag'),
    headings.length && field(headingLabel,esc(headings.join('、'))),
  ].filter(Boolean).join('');
  const jump=(id,text)=>button('jump',text+' ↓','data-anchor="'+id+'"','lj-mat-jump');
  const trial=ui.tryMaterial?button('try','试算'):'';
  const top=`<header class="lj-mat-head">
    <nav class="lj-mat-crumbs">${desktop?'':button('back','← 列表','','lj-nav-back-accent')}<div class="lj-mat-path">${crumbs}</div></nav>
    <div class="lj-mat-line"><h2>${esc(node.name)}</h2>
      <div class="lj-mat-tools">${folder?renderDrillButton(node.children.length || (author?null:0),'data-material-enter="'+esc(node.id)+'"',node.children.length?'下辖':'目录'):''}
      <span class="lj-material-switch-cell">${scope}${switchHTML(node,enabled,'branch')}</span>
      ${own && parts.length ? trial:''}
      ${canEdit?button('edit',folder?'✎ 编辑目录':'✎ 编辑词条','','is-accent'):''}
      ${custom?button('delete','删除','','is-danger'):canRestore?button('restore','恢复原厂'):''}</div></div>
    <div class="lj-mat-meta">${folder?materialCountButtons(counts,esc(node.id)):''}
      ${base?.hasText?jump('base',bodyName+' '+base.chars+'字'):''}
      ${slices.length?jump('slices','切片 '+slices.length+' 条 · '+(s.chars-s.baseChars)+'字'):''}
      ${places.assigned?button('classified',jumpLabel('package','region','用作分类 '+places.assigned+' 处'),'','lj-mat-places'):''}
      ${placeLink(places.rows.size)}
      ${numberBadge(node.shortNumber)}
      ${materialEditions(ui,node,parts,cat)}
      ${flags.map(label=>chip(label,'paused')).join('')}
      ${blockedBy?chip('停用来源 · '+blockedBy,'paused'):''}</div>
    ${facts?'<dl class="lj-mat-facts">'+facts+'</dl>':''}
    ${env?venueRows(venues):''}
    ${names?'<dl class="lj-mat-facts">'+names+'</dl>':''}
  </header>`;
  const sliceFacts=slices.map(({fragment:f})=>{
    const conditions=cardConditions(lib,f,data);
    if (!f.regionId || f.regionId===id || f.regionId==='@any')conditions.shift();
    if (event && f.calendar?.start && info.schedule) {
      const date=cardConditions(lib,{regionId:f.regionId,calendar:{start:f.calendar.start,end:f.calendar.end,additionalDates:f.calendar.additionalDates,leadDays:f.calendar.leadDays}},data);
      return conditions.filter(label=>!date.includes(label));
    }
    return conditions;
  });
  const sameTimes=slices.length>1?sliceFacts[0].filter(label=>/^\d\d:\d\d 至 \d\d:\d\d$/u.test(label) && sliceFacts.every(row=>row.includes(label))):[];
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
    const badges=conditions.filter(t=>t && !sameTimes.includes(t) && !['不限时间和天气','不限地区、日期、时段和天气','通用'].includes(t));
    const leadOnly=event && f.eventPreview?.leadOnly;
    const review=author && !isBase && cat && fragmentConditionReview(f,cat,spec,f.transitionMinutes ?? transition);
    const issue=review?.reason?'<span class="lj-mat-conflict" title="'+esc(review.reason)+'">⚠ '+esc(review.shortReason || review.reason)+'</span>':'';
    const conditional=(leadOnly?chip('仅预热期','tag'):'')+badges.map(t=>conditionBadge(t,f,spec)).join('')+
      chip(mode,scoped?'tag':'')+
      (keywords.length?chip('场内触发词：'+keywords.join('、'),'tag lj-slice-words'):'')+
      issue;
    const local=Boolean(event && f.eventPreview?.localScope);
    const scopeWords=local?[...typeNames(lib,f.venueTypeIds),...eventVenueGroups([f]).flatMap(g=>[...g.area,...g.anchors,...g.names])]:[];
    const baseLimits=isBase && env && limitBadges(f.conditions,{dayPart:f.calendar?.dayPart,timeWindows:f.calendar?.timeWindows},spec);
    const match=isBase?'':' data-match="'+esc([title,part.entry.shortNumber,leadOnly?'预热切片 仅预热期':'',...conditions,...keywords,...scopeWords,mode,scoped?f.scopeNote:''].join(' '))+'" data-old-title="'+esc(f.title)+'"';
    const caption=isBase?'<div class="lj-detail-card-title"><strong>'+esc(title)+'</strong><small>'+part.chars+'字 · '+esc(sourceLabel(part))+'</small></div>':'<div class="lj-mat-labels"><button type="button" class="lj-mat-caption" data-detail-action="fold-one" aria-expanded="'+!hidden+'">'+
      '<small class="lj-mat-order">#'+(index+1)+'</small>'+(title?'<strong>'+esc(title)+'</strong>':'')+'</button>'+conditional+
      (event && f.calendar?.start && !conditional && !title?chip('会期内'):'')+'</div>';
    return `<section class="lj-detail-card lj-mat-card"${match} ${isBase?'data-base-card':'data-slice-card="'+esc(f.id)+'"'} data-package-id="${esc(part.entry.packageId)}">
      <header class="lj-detail-card-head">${caption}
      <div class="lj-detail-card-tools">
      ${isBase?'':numberBadge(part.entry.shortNumber,'lj-mat-source')+'<small>'+part.chars+'字</small><small class="lj-mat-source">'+esc(sourceLabel(part))+'</small>'}
      ${isBase?'':placeLink(places.counts.get(f.id)) || (spatial?'<small class="lj-mat-manual-count">本片手挂 0 处</small>':'')}
      ${toggle ? switchHTML(part.entry,part.on,'body',inactive) : ''}
      ${inactive ? chip(isBase?'随词条总开关停用':'随主体停用','paused'):!part.on?chip('已停用','paused'):''}
      ${compare?button('restore-body','恢复原厂'):''}
      ${!isBase?trial:''}
      ${!isBase && author ? button('up','↑','aria-label="上移切片" '+(index?'':'disabled'))+button('down','↓','aria-label="下移切片" '+(index===slices.length-1?'disabled':''))+button('edit-slice','✎<span> 编辑</span>','aria-label="编辑切片"'):''}
      </div></header>
      ${scoped && f.scopeNote?'<div class="lj-mat-local">挂接备注 · '+esc(f.scopeNote)+'</div>':''}
      ${baseLimits?'<div class="lj-mat-scope">仅此正文的限制 '+baseLimits+'</div>':''}
      ${local && f.venueTypeIds?.length?'<div class="lj-mat-scope">仅本片适用 '+types(f.venueTypeIds)+'</div>':''}
      ${local && (!f.venueTypeIds?.length || eventVenueGroups([f]).length)?venueRows(eventVenueGroups([f]),f.id):''}
      ${lead.length>1 ? leadBadge(eventLeadText(part)):''}
      <div class="lj-mat-body" ${hidden?'hidden':''}>${esc(compactParagraphs(part.body) || '暂无正文')}</div>
      ${compare?`<details class="lj-mat-compare"><summary>对照原文</summary><div class="lj-mat-body">${esc(compactParagraphs(part.original) || '原文为空')}</div></details>`:''}
    </section>`;
  };
  const emptyTitle='未设'+bodyName+(slices.length?'（按下方条件切片触发）':'');
  const baseCard=base?.hasText || base?.record ? bodyCard(base,-1) :
    `<div class="lj-mat-empty">${emptyTitle} ${canEdit?button('base','＋ 补写'+bodyName):''}</div>`;
  const find=slices.length>1 || canUndo?`<div class="lj-mat-search-row"><input type="search" data-card-search autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="查找当前词条的切片" placeholder="查找短名、条件、触发词或 #37"><output data-card-result aria-live="polite"></output>
    ${button('slices-on','开启匹配','hidden')+button('slices-off','关闭匹配','hidden')+(canUndo?button('undo-slices','撤销批量操作',inactive?'disabled':''):'')}</div>`:'';
  const sections=`<div class="lj-mat-slice-anchor"></div><div class="lj-mat-slice-tools"><div class="lj-mat-line lj-mat-slices"><strong>条件切片（共 ${slices.length} 条）</strong>
    ${sameTimes.map(t=>conditionBadge(t,slices[0].fragment,spec)).join('')}${s.stopped?chip('已关 '+s.stopped+' 条','paused'):''}
    <div class="lj-mat-tools">${slices.length?button('fold',slices.every(p=>folded.has(p.fragment.id))?'全部展开':'折叠正文'):''}${canEdit?button('add-slice','＋ 新增条件切片','','is-accent'):''}</div></div>${find}</div>`;
  return `<article class="lj-detail lj-mat-detail" data-material-detail="${esc(node.id)}">${top}${own?baseCard+(slices.length || canEdit?sections:'')+slices.map(bodyCard).join(''):''}</article>`;
}
