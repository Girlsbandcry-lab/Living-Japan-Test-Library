import {materialCategoryControls, materialRegionPath, environmentEditRealm} from '../src/material-library.js';
import {spatialMaterialCategory} from '../src/spatial-place-types.js';
import {tnWakeMode} from '../src/tn-auto-regional.js';
import {fragmentConditionText} from './environment-condition-editor.js';

// LJ-R62-DETAIL — one subject owns its original prose slots on every surface.
export const isDirectory = node => node.kind === 'layer' || node.kind === 'material-region' ||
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
    const source = record || p.userSlotId ? '本地改稿' :
      shared?.bundledSource || fragment.bundledSource || fragment.officialJapanEvent ? '官方内置' :
      data.boardMaterials?.fragments?.[fragment.id] || p.regionPackId || fragment.regionPackId ? '地区包' :
      ref || shared ? '作者包' : '官方内置';
    const title = entry.name.startsWith(node.name+'·') ? entry.name.slice(node.name.length+1) : entry.name;
    return {entry,fragment,title,body,record,original,chars,hasText,source,on:settings.packages[p.id] !== false};
  }
  const base = piece(baseId ? entries.find(n=>n.fragmentId===baseId) : node);
  const slices = entries.filter(e=>e.fragmentId!==baseId).map(piece).filter(Boolean);
  const baseChars = base?.chars || 0;
  const chars = slices.reduce((sum,row)=>sum+row.chars,baseChars);
  const structure = [base?.hasText && (folder?'泛类兜底':'常设基底'),slices.length && slices.length+' 条条件切片'].filter(Boolean).join(' + ');
  const enabled = node.control.kind === 'package' ? settings.packages[node.control.id] !== false : settings.groups[node.control.id] !== false;
  const path = model.path(node.id);
  let blockedBy = !settings.masterEnabled ? '自动扫描' : settings.layers[node.layer] === false ? path[0]?.name+'通道' :
    path.slice(0,-1).reverse().find(n=>settings.groups[n.control.id]===false)?.name;
  if (!blockedBy && cat) {
    const controls = materialCategoryControls(lib,cat,node.layer==='TN'?node.regionId:'');
    const paused = controls.reverse().find(id=>id!==node.control.id && settings.groups[id]===false);
    if (paused) blockedBy = data.controlGroups?.find(g=>g.controlGroupId===paused)?.label || cat.name;
  }
  const flags = [];
  if (!enabled) flags.push('已停用');
  if (blockedBy) flags.push('上级已停用');
  if (base?.hasText && !base.on) flags.push(folder?'兜底已停':'基底已停');
  if (slices.length && slices.every(s=>!s.on)) flags.push('切片全停');
  const tag = spatial?.effectiveExpansionTag || '';
  const tagOrigin = spatial?.expansionTag?.trim() ? '自定' : spatial?.authoredExpansionTag ? '继承' : '默认';
  const wake = node.environmentSubject && node.layer==='TN' ?
    (tnWakeMode(cat,node.regionId,materialRegionPath(lib,node.regionId).map(r=>r.id))==='auto_regional'?'随地区时令':'提词／关联唤醒') : '';
  return {folder,base,slices,chars,baseChars,flags,structure,enabled,blockedBy,tag,tagOrigin,cat,wake,
    missing:[base,...slices].filter(p=>p?.hasText && !p.chars).map(p=>p.entry.packageId)};
}

export function detailMarkup({node,model,summary:s,ui,author,desktop,esc,switchHTML,canRestore,custom,places,folded}) {
  const {folder,base,slices,enabled,blockedBy,flags,cat,wake}=s;
  const env = node.environmentSubject, lib=model.library, data=ui.engine.data;
  const button=(action,label,attrs='',cls='')=>`<button type="button" class="lj-button ${cls}" data-detail-action="${action}" ${attrs}>${label}</button>`;
  const chip=(text,cls='')=>text?`<span class="lj-mat-chip ${cls}">${esc(text)}</span>`:'';
  const path=model.path(node.id);
  const crumbs=path.slice(0,-1).map(p=>button('enter',esc(p.name),'data-id="'+esc(p.id)+'"','lj-detail-ancestor')).join(' › ');
  const wholeBoard=node.layer==='TN' && folder && node.parentId==='layer:TN';
  const id=node.regionId || node.bodyRegionId || '@any';
  const fragment=base?.fragment || slices[0]?.fragment || {regionId:id};
  const region = wholeBoard ? '全板块' : id==='@any' ? '不限地域' : lib?.regions[id]?.name || id;
  const realm=cat ? environmentEditRealm(data,fragment,cat) : null;
  const calendar=realm?.calendarSpec?.name || (realm?.realmId && realm.realmId!=='gregorian' ? realm.realmId : '公历');
  const sources = env ? [base,...slices].filter(Boolean).map(p=>p.fragment) : [];
  const words = sources.some(f=>Object.hasOwn(f,'activationKeywords')) ?
    [...new Set(sources.flatMap(f=>f.activationKeywords || []))] : cat?.activationKeywords ?? [];
  const activation = wake || (node.spatialKind?'命中场所':env ? ([base,...slices].some(p=>p?.fragment.dateTrigger)?'按日期唤醒':'提词／关联唤醒'):'');
  const canEdit=author && Boolean(cat) && node.kind!=='material-region';
  const inactive=!enabled || Boolean(blockedBy);
  const top=`<header class="lj-mat-head">
    <nav class="lj-mat-crumbs">${desktop?'':button('back','← 列表')}${crumbs}</nav>
    <div class="lj-mat-line"><h2>${esc(node.name)}</h2>
      <div class="lj-mat-tools">${switchHTML(node,enabled,'branch')}
      ${flags.map(label=>chip(label,'paused')).join('') || chip('已启用','active')}
      ${canEdit?button('edit',folder?'✎ 编辑目录':'✎ 编辑词条','','is-accent'):author && node.kind==='material-region' && id!=='@any'?button('calendar','设置地区历法','','is-accent'):''}
      ${custom?button('delete','删除','','is-danger'):canRestore?button('restore','恢复原厂'):''}</div></div>
    <div class="lj-mat-meta">${chip(path[0]?.name)}${chip(folder?'目录':node.type)}
      ${cat?chip(region)+(wholeBoard?'':chip(calendar)):''}${chip(activation)}
      ${words.map(word=>chip('独立词 · '+word)).join('')}
      ${s.tag?chip('展开归纳签 · '+s.tag+'（'+s.tagOrigin+'）','tag'):''}
      ${blockedBy?chip('停用来源 · '+blockedBy,'paused'):''}</div>
    ${cat && node.kind!=='material-region'?`<details class="lj-mat-places"><summary>已挂 ${places.length} 处地点</summary>
      ${places.map(p=>button('place',esc(p.name)+(p.enabled?'':'（已停）')+' ↗','data-id="'+esc(p.id)+'" data-region="'+esc(p.regionCode||'')+'"')).join('')}</details>`:''}
  </header>`;
  const bodyCard=(part,index)=>{
    const isBase=index===-1, f=part.fragment;
    const title=isBase ? (folder?'泛类兜底正文':'常设基底正文') : part.title;
    const toggle= !isBase || folder || slices.length || !part.on;
    const compare=author && part.record && !ui.materialEditor.isUserFragment?.(f.id) && !custom;
    const conditions=isBase && !env ? '' : fragmentConditionText(lib,f,{data});
    const scoped=f.scopeNote && f.defaultEnabled===false;
    const keywords= !env && !isBase ? f.activationKeywords || [] : [];
    return `<section class="lj-detail-card lj-mat-card" ${isBase?'data-base-card':'data-slice-card="'+esc(f.id)+'"'} data-package-id="${esc(part.entry.packageId)}">
      <header class="lj-detail-card-head"><div class="lj-detail-card-title"><strong>${esc(title)}</strong>${chip(part.chars+'字')+chip(part.source,part.record?'tag':'')}</div>
      <div class="lj-detail-card-tools">
      ${toggle ? switchHTML(part.entry,part.on,'body',inactive) : ''}
      ${inactive ? chip(isBase?'随词条总开关停用':'随主体停用','paused'):!part.on?chip('已停用','paused'):''}
      ${compare?button('restore-body','恢复原厂'):''}
      ${!isBase && author ? button('up','↑','aria-label="上移切片" '+(index?'':'disabled'))+button('down','↓','aria-label="下移切片" '+(index===slices.length-1?'disabled':''))+button('edit-slice','✎ 编辑'):''}
      </div></header>
      ${conditions || keywords.length || scoped ? `<div class="lj-mat-meta">${scoped?chip('按需选挂','tag')+chip(f.scopeNote):''}${conditions.split(' · ').filter(t=>t && !t.startsWith('特定挂载') && !(keywords.length && t==='通用')).map(t=>chip(t)).join('')}${keywords.map(w=>chip('场内词 · '+w,'tag')).join('')}</div>`:''}
      <div class="lj-mat-body" ${!isBase && folded?'hidden':''}>${esc(part.body || '暂无正文')}</div>
      ${compare?`<details class="lj-mat-compare"><summary>对照原文</summary><div class="lj-mat-body">${esc(part.original || '原文为空')}</div></details>`:''}
    </section>`;
  };
  const emptyTitle=folder?'未设泛类兜底正文':'未设常设基底'+(slices.length?'（直接按下方条件切片触发）':'');
  const baseCard=base?.hasText || base?.record ? bodyCard(base,-1) :
    `<div class="lj-mat-empty">${emptyTitle} ${canEdit?button('base',folder?'＋ 补写泛类兜底':'＋ 补写常设基底'):''}</div>`;
  const sections=`<div class="lj-mat-line lj-mat-slices"><strong>条件切片（共 ${slices.length} 条）</strong>
    <div class="lj-mat-tools">${slices.length>6?button('fold',folded?'全部展开':'折叠正文'):''}${canEdit?button('add-slice','＋ 新增条件切片','','is-accent'):''}</div></div>`;
  const directory=folder ? `<div class="lj-mat-line lj-mat-children">${button('enter','下辖 '+node.children.length+' 项 ›','data-id="'+esc(node.id)+'"')}</div>` : '';
  return `<article class="lj-detail lj-mat-detail" data-material-detail="${esc(node.id)}">${top}${directory}${node.spatialKind || env || node.packageId?baseCard+sections+slices.map(bodyCard).join(''):''}</article>`;
}
