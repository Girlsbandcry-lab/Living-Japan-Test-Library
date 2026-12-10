import {esc} from './dom.js';
import {materialBindingTarget} from '../src/material-subject-targets.js';
import {fragmentConditionText} from './material-editor.js';
import {canonicalPlaceContext,personalPlaceRecord} from '../src/place-identities.js';
import {inferClimateRegion,materialRegionPath,MATERIAL_ANY_REGION_ID} from '../src/material-library.js';

// LJ-R12-MATERIAL-PREVIEW: read the selected category tree, then show each effective text once.
export function previewClimateRegion(entity,data) {
  const saved=personalPlaceRecord(entity,data,'climateRegionId');
  return (saved ? saved.climateRegionId : inferClimateRegion(canonicalPlaceContext(entity,data) || entity,data.materialLibrary,data)) || '';
}

export function materialPreviewVersions(engine,categoryId,records={},scope='subtree',settings = {}) {
  const data=engine.data, lib=data.materialLibrary;
  const target = materialBindingTarget(lib,categoryId);
  if (!target) return [];
  const children=new Map(), family=new Set(), queue=[target.fragmentIds ? target.parentId : categoryId];
  for (const cat of Object.values(lib.categories)) {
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
    if (!frag || !family.has(frag.categoryId) || target.fragmentIds && frag.subjectId!==target.id && frag.id!==target.id || scope === 'base' && !frag.ownBody) continue;
    for (const v of engine.editableVariantsForPackage(pkg)) {
      const override=records[v.slotKey], body=String(override?.body ?? v.body ?? '');
      const pending=!override && !body.trim() && (pkg.sharedBodyRef?.hasText || pkg.hasBody);
      if (!body.trim() && !pending) continue;
      const region=frag.regionId===MATERIAL_ANY_REGION_ID?'不限地域':lib.regions[frag.regionId]?.name || '地域待指定';
      const title=frag.ownBody?lib.categories[frag.categoryId].name+' · 本篇正文':frag.title;
      rows.push({packageId:pkg.id,slotKey:v.slotKey,title:v.calendarSegmentId?title+' · '+v.label:title,regionId:frag.regionId,region,body,
        ...(frag.scopeNote && frag.defaultEnabled === false && {optional:true,enabled:settings.packages?.[pkg.id] ?? false}),
        pending:Boolean(pending),conditions:fragmentConditionText(lib,frag,{data})});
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

export async function togglePreviewSlice(ui,id) {
  const settings = ui.bridge.store.read().livingJapanSettings || {};
  await ui.bridge.session.runtime.saveSettings({...settings,packages:{...settings.packages,[id]:!settings.packages?.[id]}});
}

export function renderMaterialPreview(preview,regionIds,action,library) {
  if (preview.loading) return '<p class="lj-place-note" role="status">正在读取正文…</p>';
  if (preview.error) return '<div class="lj-material-empty" role="alert"><p>'+esc(preview.error)+'</p>'+action('retry-preview','重新读取')+'</div>';
  const rows=preview.rows || [];
  if (!rows.length) return '<p class="lj-material-empty lj-material-preview-body">本分类与下级分类还没有填写正文。</p>';
  const priority = new Map();
  for (const id of regionIds.filter(Boolean)) {
    const chain = library?.regions[id] ? materialRegionPath(library, id).map(region => region.id).reverse() : [id];
    chain.forEach((region, depth) => priority.set(region, Math.min(priority.get(region) ?? Infinity, depth)));
  }
  priority.set(MATERIAL_ANY_REGION_ID, Infinity);
  const main = rows.filter(row => priority.has(row.regionId)).sort((a, b) => priority.get(a.regionId) - priority.get(b.regionId));
  const others = rows.filter(row => !priority.has(row.regionId));
  // LJ-PREVIEW-TYPESET: show each original title and condition without squeezing the reading column.
  const articles = entries => entries.map(row => {
    const conditions = row.conditions.split(' · ');
    if (!row.conditions.includes(row.region)) conditions.unshift(row.region);
    const metadata = conditions.map(part => `<span>${esc(part)}</span>`).join(' ');
    const edit = action('edit-material', '编辑 ↗', `class="lj-preview-edit" data-package-id="${esc(row.packageId)}" data-slot-key="${esc(row.slotKey)}" title="在词条页编辑此段" aria-label="在词条页编辑：${esc(row.title)}"`);
    const toggle = row.optional ? action('toggle-slice',row.enabled ? '关闭默认取用' : '开启默认取用',`data-package-id="${esc(row.packageId)}" aria-pressed="${row.enabled}"`) : '';
    return `<article class="lj-preview-fragment" data-preview-slot="${esc(row.slotKey)}"><h4 class="lj-preview-title">${esc(row.title)}</h4>${edit}<div class="lj-preview-conditions">${metadata}${toggle}</div><p class="lj-material-preview-body">${esc(row.body)}</p></article>`;
  }).join('');
  return `<div class="lj-material-preview-list">${articles(main)}${others.length && main.length ? '<details><summary>其他地域（'+others.length+' 段）</summary>'+articles(others)+'</details>' : articles(others)}</div>`;
}
