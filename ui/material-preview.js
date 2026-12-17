import { jumpLabel } from './jump-label.js';
import {esc} from './dom.js';
import {materialBindingTarget,environmentSubjectControlId} from '../src/material-subject-targets.js';
import {categoryBranchState} from './materials.js';
import {readingLabels} from './material-reading-labels.js';
import {canonicalPlaceContext} from '../src/place-identities.js';
import {regionIdsForPlace} from '../src/region-groups.js';
import {subjectScopeParent} from '../src/environment-directory.js';
import {isManualSlice,materialRegionPath,regionPath,materialScopedSwitchId,materialPackageId,assignedPlaceTypeCategory,resolveAutoPlaceTypeCategory,materialFragmentHasContent,MATERIAL_ANY_REGION_ID} from '../src/material-library.js';

// The local switch belongs to the actual place type, even if its text is inherited.
export function placeBindingPlan(entity,data,links,hasProse,settings={}) {
  const library=data.materialLibrary;
  const typeId=assignedPlaceTypeCategory(entity,library);
  const manual=links.filter(link=>!link.autoTypeOverride);
  const exceptions=links.filter(link=>link.autoTypeOverride && link.enabled===false);
  const result=(sourceId,show=true)=>{
    const override=exceptions.find(b=>b.categoryId===typeId) || exceptions.find(b=>b.categoryId===sourceId);
    const manualOff=manual.some(b=>b.enabled===false && (b.categoryId===typeId || b.categoryId===sourceId));
    return {manual,manualOff,extraOverrides:exceptions.filter(b=>b!==override),...(show || override ? {typeId,sourceId,override} : {})};
  };
  if (!typeId || hasProse) return result(undefined,false);
  const available=new Map(), paused=new Set(manual.filter(b=>b.enabled===false).map(b=>b.categoryId));
  for (const pkg of data.packages || []) {
    const f=library.fragments?.[pkg.materialFragmentId];
    if (!f || isManualSlice(f) || paused.has(f.id) ||
        settings.packages?.[pkg.id]===false || !materialFragmentHasContent(f,pkg,data)) continue;
    available.set(f.categoryId,available.get(f.categoryId) || !!f.ownBody);
  }
  const sourceId=paused.has(typeId) ? typeId : resolveAutoPlaceTypeCategory(entity,data,(id,own)=>own?available.get(id):available.has(id));
  return result(sourceId);
}

const climateSubjects=new WeakMap();
function climateSubjectOff(category,library,regionId,settings) {
  const source=library.fragments;
  if (!source) return false;
  if (!climateSubjects.has(source)) {
    const index=new Map();
    for (const f of Object.values(source)) {
      const parent=library.categories[f.categoryId];
      if (parent?.layer!=='TN') continue;
      if (!index.has(parent.id)) index.set(parent.id,new Map());
      index.get(parent.id).set(environmentSubjectControlId(parent,f),f.regionId);
    }
    climateSubjects.set(source,index);
  }
  const areas=new Set([MATERIAL_ANY_REGION_ID]);
  if(Array.isArray(regionId))for(const id of regionId)areas.add(id);
  else if (library.regions?.[regionId]) for (const region of materialRegionPath(library,regionId)) areas.add(region.id);
  let found=false;
  for(const [id,area] of climateSubjects.get(source).get(category.id) || []) {
    if (!areas.has(area)) continue;
    if (settings.groups?.[id]!==false) return false;
    found=true;
  }
  return found;
}

export function placeBindingStatus(target,links,library,settings,regionId) {
  const piece=target?.fragmentIds?.length && library.fragments[target.fragmentIds[0]];
  const category=piece ? library.categories[piece.categoryId] : target;
  if (!category) return {localOff:false,globalOff:true,reason:'未找到词条'};
  const weather=category.layer==='TN';
  const environment=weather || category.layer==='EV';
  const fragment=environment && piece;
  const localOff=Boolean(target.spatialSlice && links.some(b=>!b.autoTypeOverride && b.categoryId===category.id && b.enabled===false));
  const gate=categoryBranchState(library,category,weather ? fragment?.regionId || (Array.isArray(regionId)?regionId.at(-1):regionId) || '' : '',settings,fragment);
  const subjectOff=fragment ? settings.groups?.[environmentSubjectControlId(category,fragment)]===false :
    weather && climateSubjectOff(category,library,regionId,settings);
  const globalOff=Boolean(!gate.effective || subjectOff || pausedBindingSlice(target,settings));
  const reason=localOff ? '本处主体已停' : !gate.effective ? gate.reasons[0] :
    subjectOff ? '词条页主体已停' : globalOff ? '词条页切片已停' : '';
  return {localOff,globalOff,reason};
}

export function pausedBindingSlice(target,settings) {
  if (!target?.spatialSlice) return false;
  const id=materialPackageId(target.id);
  return isManualSlice(target) ? settings.groups?.[materialScopedSwitchId(id)]===false : settings.packages?.[id]===false;
}

// LJ-R12-MATERIAL-PREVIEW: read the selected category tree, then show each effective text once.
export function previewRegionIds(entity,data) {
  return regionIdsForPlace(data,canonicalPlaceContext(entity,data) || entity);
}
export function previewClimateRegion(entity,data) {
  return previewRegionIds(entity,data).at(-1) || '';
}

export function materialPreviewVersions(engine,categoryId,records={},scope='subtree',settings = {}) {
  const data=engine.data, lib=data.materialLibrary;
  const target = materialBindingTarget(lib,categoryId);
  if (!target) return [];
  const pieces=target.fragmentIds && new Set(target.fragmentIds);
  const children=new Map(), family=new Set(), queue=pieces ? [] : [categoryId];
  if (!pieces) for (const cat of Object.values(lib.categories)) {
    if (!children.has(cat.parentId)) children.set(cat.parentId,[]);
    children.get(cat.parentId).push(cat.id);
  }
  for (const id of queue) {
    if (family.has(id)) continue;
    family.add(id);
    if (scope === 'subtree') queue.push(...(children.get(id) || []));
  }
  const rows=[];
  for (const pkg of data.packages) {
    const frag=lib.fragments[pkg.materialFragmentId];
    if (!frag || (pieces ? !pieces.has(frag.id) : !family.has(subjectScopeParent(frag))) || scope === 'base' && !frag.ownBody) continue;
    for (const v of engine.editableVariantsForPackage(pkg)) {
      const override=records[v.slotKey], body=String(override?.body ?? v.body ?? '');
      const pending=!override && !body.trim() && (pkg.sharedBodyRef?.hasText || pkg.hasBody);
      if (!body.trim() && !pending) continue;
      const region=frag.regionId===MATERIAL_ANY_REGION_ID?'不限地域':lib.regions[frag.regionId]?.name || '地域待指定';
      const category=lib.categories[frag.categoryId], spatial=['IN','EX'].includes(category.layer);
      const title=frag.ownBody?category.name+' · 本篇正文':frag.sliceLabel ?? frag.title;
      const optional=isManualSlice(frag);
      const paused=settings.layers?.[pkg.layer]===false || pkg.controlGroupIds?.some(id=>settings.groups?.[id]===false) ||
        (optional ? settings.groups?.[materialScopedSwitchId(pkg.id)]===false : settings.packages?.[pkg.id]===false);
      const labels=readingLabels(data,frag);
      const segment=v.calendarSegmentId?v.label:'';
      rows.push({packageId:pkg.id,slotKey:v.slotKey,title:[title,segment].filter(Boolean).join(' · '),regionId:frag.regionId,region,body,
        ...(spatial && !frag.ownBody && {sliceId:frag.id}),...(optional && {optional:true}),paused,
        pending:Boolean(pending),labels,segment,conditions:labels.conditions || region,
        showSubject:!target.spatialSlice && labels.name!==target.name});
    }
  }
  return rows;
}

export async function loadMaterialPreview(ui,categoryId,scope) {
  const collect=()=>{
    const saved = ui.bridge.store.read();
    return materialPreviewVersions(ui.engine,categoryId,ui.engine.normalizeTextOverrides(saved.livingJapanTextOverrides).records,scope,saved.livingJapanSettings);
  };
  const rows=collect(), ids=[...new Set(rows.filter(row=>row.pending).map(row=>row.packageId))];
  if (!ids.length) return rows;
  await ui.bridge.session.ensureBodies(ids);
  const loaded=collect();
  if (loaded.some(row=>row.pending)) throw new Error('部分词条正文尚未读到，请重新读取。');
  return loaded;
}

export function renderMaterialPreview(preview,regionIds,action,library,selection) {
  if (preview.loading) return '<p class="lj-place-note" role="status">正在读取正文…</p>';
  if (preview.error) return '<div class="lj-material-empty" role="alert"><p>'+esc(preview.error)+'</p>'+action('retry-preview','重新读取')+'</div>';
  const rows=preview.rows || [];
  if (!rows.length) return '<p class="lj-material-empty lj-material-preview-body">本分类与下级分类还没有填写正文。</p>';
  const priority = new Map();
  for (const id of regionIds.filter(Boolean)) {
    const chain = regionIds.length===1 && !library?.regions[id]?.scopeKind && library?.regions[id] ? regionPath(library, id).map(region => region.id).reverse() : [id];
    chain.forEach((region, depth) => priority.set(region, Math.min(priority.get(region) ?? Infinity, depth)));
  }
  priority.set(MATERIAL_ANY_REGION_ID, Infinity);
  const main = rows.filter(row => priority.has(row.regionId)).sort((a, b) => priority.get(a.regionId) - priority.get(b.regionId));
  const others = rows.filter(row => !priority.has(row.regionId));
  // LJ-PREVIEW-TYPESET: show each original title and condition without squeezing the reading column.
  const article = row => {
    const part=row.labels;
    const title=part?[part.caption,row.segment].filter(Boolean).join(' · '):row.title;
    const caption=title?'<span>'+esc(title)+'</span>':'';
    const badges=part?.badges ?? esc(row.conditions);
    const editTitle=part?[part.name,title,part.conditions].filter(Boolean).join(' · '):row.title;
    const edit = action('edit-material', jumpLabel('region','package','编辑词条'), `class="lj-preview-edit" data-package-id="${esc(row.packageId)}" data-slot-key="${esc(row.slotKey)}" title="在词条页编辑此段" aria-label="在词条页编辑：${esc(editTitle)}"`);
    const toggle = row.sliceId && selection ? selection(row.sliceId) : '';
    const state=row.paused?'<span class="lj-preview-paused">词条页已暂停</span>':'';
    return `<article class="lj-preview-fragment" data-preview-slot="${esc(row.slotKey)}"><h4 class="lj-preview-title">${caption}${badges}</h4>${edit}<div class="lj-preview-conditions">${state}${toggle}</div><p class="lj-material-preview-body">${esc(row.body)}</p></article>`;
  };
  const articles = entries => {
    const groups=new Map();
    for(const row of entries){
      const id=row.labels?.key ?? row.slotKey;
      if(!groups.has(id))groups.set(id,[]);
      groups.get(id).push(row);
    }
    return [...groups.values()].map(group=>{
      group.sort((a,b)=>b.labels?.own-a.labels?.own);
      const {name,region,common}=group[0].labels || {};
      const subject=(groups.size>1 || group[0].showSubject) && name?'<span>'+esc(name)+'</span>':'';
      const heading=subject+(region?'<span>'+esc(region)+'</span>':'')+(common || '');
      return (heading?'<div class="lj-preview-subject">'+heading+'</div>':'')+group.map(article).join('');
    }).join('');
  };
  return `<div class="lj-material-preview-list">${articles(main)}${others.length && main.length ? '<details><summary>其他地域（'+others.length+' 段）</summary>'+articles(others)+'</details>' : articles(others)}</div>`;
}
