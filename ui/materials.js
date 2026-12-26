import {paintMemberPaths} from './region-member-picker.js';
import {jumpLabel} from './jump-label.js';
import {areaWeatherRows} from './area-weather.js';
import {areaActions} from './area-materials.js';
import {currentVenueScopes} from '../src/venue-links.js';
import {bindingTargets,classifiedPlaces,linkedPlaces} from './material-place-links.js';
import {createSearchPageIndex} from '../src/search-page-index.js';
import {materialNumber,parseMaterialNumberQuery} from '../src/material-numbers.js';
import { addEnvironmentTree } from './environment-material-tree.js';
import {isEnvironmentDirectory} from '../src/material-subject-targets.js';
import {hiddenSubjectSlices} from '../src/material-subject-edit.js';
import {redundantSpatialTag} from '../src/spatial-material-subject.js';
import {subjectRuleKey} from '../src/environment-subject-rules.js';
import {materialCalendarFor} from '../src/material-library.js';
import {limitLabels} from './material-editor-settings.js';
import { packageDisplayName } from '../src/place-metadata.js';
import { MATERIAL_LAYER_LABELS, tnDirectoryCompare } from '../src/material-catalog.js';
import {directPlaceAreas,regionSelection,regionMember} from '../src/region-groups.js';
import {calendarPlaceLabel} from '../src/calendar-scopes.js';
import {isManualSlice,  materialScopedSwitchId, environmentSubjectControlId, materialPackageId, materialFragmentHasContent, isPlaceBodyPackage, materialGroupId, materialLayerGroupId, materialCategoryNodeId, materialCategoryControls, materialRegionGroupId, materialRegionPath, categoryPath, materialFragmentPath, MATERIAL_ANY_REGION_ID } from '../src/material-library.js';
import { readingData,readingSliceName } from '../src/reading-data.js';
import { spatialPlaceTypeIndex,spatialMaterialCategory } from '../src/spatial-place-types.js';
import { canonicalPlaceContext, placeParentContexts } from '../src/place-identities.js';
import { normalizeSearchText, tokenizeSearchQuery, prepareSearchFields, matchesPreparedSearchFields } from '../src/search-text.js';
import { unassignedPlaceLabel } from './place-heading.js';
import {overviewFor,sliceMatcher,materialWakeText} from './material-overview.js';
import {createMaterialCounts,filterMaterialSubjects,materialCountButtons} from './material-counts.js';
import {createBreadcrumbScroll} from './browse.js';
import {drillSlotKindForCounts,renderDrillSlot} from './drill-button.js';
import { materialReceiptDialog } from './material-receipts.js';
import {canEditRegionCalendar,openRealmCalendarEditor} from './realm-calendar-editor.js';
import {isDirectory, materialSummary, detailMarkup, ownRegionSource} from './material-detail.js';
import {refreshVenueLinks} from './material-venue-picker.js';
import {playerAdultVisibility} from '../src/player-adult-visibility.js';
import {createAdultMaterialAccess} from '../src/material-adult-access.js';
import { interfaceMode } from './interface-mode.js';
import {showChange} from './guide-feedback.js';
import {chooseCreation} from './creation-menu.js';

// LJ-EXT-MATERIALS
const layerNames = MATERIAL_LAYER_LABELS;
const materialTabGroups = [['TN', 'EV'], ['IN', 'EX']];
const isSpatialLayer = layer => layer === 'IN' || layer === 'EX';
const nameFields = row => {
  if (!row) return [];
  if (row.nameSurfaceVersion === 1) return [row.name, row.label, row.displayName, ...(row.searchAliases || [])].filter(Boolean);
  return [row.name, row.label, row.displayName, row.shortName, row.activationName,
    ...(row.fullNames || []), ...(row.aliases || []), ...(row.searchAliases || []), ...(row.chainSearchOnlyNames || [])].filter(Boolean);
};

export function buildMaterialsModel(engine, { readingOnly = false, showEmptySpatial = false, visibility } = {}) {
  const data = engine.data;
  const nodes = new Map(), packageNodes = new Map();
  const library = data.materialLibrary;
  const restrict = readingOnly && visibility?.showPlaces === false;
  const acceptsFragment = restrict ? createAdultMaterialAccess(data,{adultPlacesMode:'hidden'}) : null;
  const acceptsCategory = category => !restrict || visibility.acceptsPlace({typeId:category.id});
  const controls = new Map(data.controlGroups.map(group => [group.controlGroupId, group]));
  const places = new Map(data.places.map(place => [place.placeId, place]));
  const parentNames = entity => {
    const fields = [], seen = new Set(), pending = placeParentContexts(entity, data);
    while (pending.length) {
      const parent = pending.pop();
      if (seen.has(parent.id)) continue;
      seen.add(parent.id); fields.push(...nameFields(parent));
      pending.push(...placeParentContexts(parent, data));
    }
    return fields;
  };
  const register = node => { nodes.set(node.id, node); return node; };
  const roots = materialTabGroups.flat().filter(layer => data.layerOrder.includes(layer)).map(layer => register({ id: 'layer:' + layer, name: layerNames[layer], layer, kind: 'layer', type: '词条通道', parentId: null, children: [], control: { kind: 'group', id: materialLayerGroupId(layer) }, terms: [layerNames[layer], MATERIAL_LAYER_LABELS[layer]] }));
  if (library) {
    const spatial = spatialPlaceTypeIndex(library.categories);
    addEnvironmentTree(data,nodes,packageNodes,readingOnly,acceptsFragment);
    for (const category of Object.values(library.categories).filter(category => isSpatialLayer(category.layer))) {
      if (!acceptsCategory(category)) continue;
      const spatialKind = spatial.byId.get(category.id)?.spatialKind || (category.spatialKind==='folder'?'folder':'material_tag');
      register({ id:materialCategoryNodeId(category.id), name:category.name, layer:category.layer, categoryId:category.id, regionId:'', kind:'material-category', spatialKind, type:'分类词条', parentId:category.parentId ? materialCategoryNodeId(category.parentId) : 'layer:'+category.layer, children:[], control:{kind:'group',id:materialGroupId(category.id)}, terms:[...nameFields(category),spatialMaterialCategory(library.categories,category.id)?.effectiveExpansionTag,...(category.activationKeywords || [])] });
    }
  }
  for (const group of data.controlGroups.filter(group => group.kind === 'administrative')) {
    const admin = data.adminNodes.find(node => node.id === group.adminNodeId) || {};
    register({ id: 'admin:' + group.controlGroupId, name: group.label, layer: group.layer, kind: 'administrative', type: '行政分支', parentId: group.parentControlGroupId ? 'admin:' + group.parentControlGroupId : 'layer:' + group.layer, children: [], control: { kind: 'group', id: group.controlGroupId }, terms: [group.label, admin.nameJa, ...((data.placeNameAliases?.administrativeNames || {})[group.label] || []), ...((data.placeNameAliases?.administrativeNames || {})[admin.nameJa] || [])] });
  }
  for (const item of data.packages) {
    if (item.materialAnchor) continue;
    if (item.materialFragmentId && library) {
      const fragment = library.fragments[item.materialFragmentId];
      if (!fragment) continue;
      const category = library.categories[fragment.categoryId];
      if (category && (!acceptsCategory(category) || (acceptsFragment && !acceptsFragment(fragment,category)))) continue;
      if (!isSpatialLayer(category?.layer)) {
        if (!packageNodes.has(item.id) && category) {
          const chain=materialFragmentPath(library,fragment).reverse().map(row=>materialCategoryNodeId(row.id));
          const parentId=chain.find(id=>nodes.has(id)) || 'layer:'+category.layer;
          const empty = register({id:'package:'+item.id,kind:'package',layer:category.layer,name:fragment.title || category.name,
            type:'词条片段',categoryId:category.id,regionId:fragment.regionId,packageId:item.id,package:item,fragmentId:fragment.id,
            emptyEnvironmentEntry:true,parentId,children:[],control:{kind:'package',id:item.id},terms:[category.name]});
          packageNodes.set(item.id,empty);
        }
        continue;
      }
      if (fragment.ownBody) {
        const node = nodes.get(materialCategoryNodeId(fragment.categoryId));
        if (node) {
          Object.assign(node, { packageId: item.id, package: item, fragmentId: fragment.id, bodyRegionId: fragment.regionId });
          packageNodes.set(item.id, node);
        }
        continue;
      }
      const node = register({ id: 'package:' + item.id, name: fragment.title, layer: item.layer, kind: 'package', type: '词条片段', parentId: materialCategoryNodeId(fragment.categoryId), children: [], packageId: item.id, package: item, fragmentId: fragment.id, categoryId: fragment.categoryId, regionId: fragment.regionId, control: { kind: 'package', id: item.id }, terms: [fragment.title, ...nameFields(fragment), ...nameFields(category)], contextTerms: materialRegionPath(library, fragment.regionId).flatMap(nameFields) });
      packageNodes.set(item.id, node);
      if (category?.layer === 'IN' || category?.layer === 'EX') {
        const owner = nodes.get(node.parentId);
        (owner.sliceIds ||= []).push(node.id);
        node.spatialSlice = true;
        if (isManualSlice(fragment)) node.scoped=true;
      }
      continue;
    }
    const group = controls.get(item.uiGroupId);
    let parentId = item.administrativeControlGroupIds?.length ? 'admin:' + item.administrativeControlGroupIds.at(-1) : 'layer:' + item.layer;
    if (!nodes.has(parentId)) parentId = 'layer:' + item.layer;
    if (group?.mode !== 'singleton') {
      const viewId = 'group:' + item.layer + ':' + parentId + ':' + item.uiGroupId;
      if (!nodes.has(viewId)) register({ id: viewId, name: data.placeMetadata?.groupNames?.[item.uiGroupId] || group?.label || item.parentGroup || item.uiGroupId, layer: item.layer, kind: 'group', type: '词条组', parentId, children: [], control: { kind: 'group', id: item.uiGroupId }, terms: [group?.label || item.parentGroup || item.uiGroupId, data.placeMetadata?.groupNames?.[item.uiGroupId]] });
      parentId = viewId;
    }
    const presentation = engine.getPlacePresentation(item);
    const place = places.get(item.placeId), canonical = canonicalPlaceContext(item.canonicalPlaceId || item.placeId, data);
    if (restrict && (!visibility.acceptsPlace(place) || !visibility.acceptsPlace(canonical))) continue;
    const node = register({ id: 'package:' + item.id, name: packageDisplayName(item, data), layer: item.layer, kind: 'package', type: (presentation.typeLabels || []).join('／') || (item.placeKind === 'station' ? '站点正文' : '正文'), parentId, children: [], packageId: item.id, package: item, control: { kind: 'package', id: item.id }, terms: [...nameFields(item), packageDisplayName(item, data), ...(item.fullTriggers || []), ...(item.aliasTriggers || []), ...nameFields(place), ...nameFields(canonical), ...(presentation.searchTerms || []), ...((data.placeNameAliases?.objects || {})[item.sourceObjectId] || [])], contextTerms: [...parentNames(place), ...parentNames(canonical)] });
    packageNodes.set(item.id, node);
  }
  for (const node of nodes.values()) {
    node.canOwnBody = Boolean(node.packageId || node.bodyControls?.length);
    node.bodyControl = node.scoped ? {kind:'group',id:materialScopedSwitchId(node.packageId)} : node.packageId ? { kind: 'package', id: node.packageId } : null;
    node.branchControl = node.control.kind !== 'package' ? node.control : null;
  }
  const path = id => { const result = [], visited = new Set(); let node = nodes.get(typeof id === 'string' ? id : id.id); while (node && !visited.has(node.id)) { visited.add(node.id); result.unshift(node); node = nodes.get(node.parentId); } return result; };
  const readableNodes = new Set();
  if (readingOnly) for (const node of packageNodes.values()) {
    if (!materialFragmentHasContent(library?.fragments[node.fragmentId], node.package, data)) continue;
    const subject = node.spatialSlice || node.subjectSlice ? nodes.get(node.parentId) : node;
    subject.hasDirectProse = true;
    if (!isPlaceBodyPackage(node.package)) {
      for (const parent of path(node.id)) readableNodes.add(parent.id);
    }
  }
  const termNodes = new Set();
  for (const node of nodes.values()) {
    if (node.spatialSlice || node.subjectSlice || node.emptyEnvironmentEntry) continue;
    const revealEmpty = showEmptySpatial && isSpatialLayer(node.layer) && node.kind === 'material-category';
    const weatherHeading = node.layer === 'TN' && node.kind === 'material-category' && node.parentId === 'layer:TN';
    if (readingOnly && node.kind !== 'layer' && !weatherHeading && !revealEmpty && !readableNodes.has(node.id)) continue;
    if (['layer','material-category','material-subject'].includes(node.kind) || (node.package && !isPlaceBodyPackage(node.package))) {
      for (const parent of path(node.id)) termNodes.add(parent.id);
    }
  }
  for (const node of nodes.values()) {
    if (node.parentId && termNodes.has(node.id)) nodes.get(node.parentId)?.children.push(node.id);
  }
  if (library) {
    const compare=tnDirectoryCompare(library,id=>{
      const node=nodes.get(id),subject=node.environmentSubject;
      return {categoryId:node.categoryId,directory:isDirectory(node),fragment:subject?.base || subject?.slices[0]?.fragment};
    });
    for (const node of nodes.values()) if (node.layer==='TN' && node.children.length>1) node.children.sort(compare);
  }
  const counting = new Set();
  const countDescendantProse = id => {
    const n = nodes.get(id);
    if (!n || counting.has(id)) return 0;
    if (n.descendantProseCount !== undefined) return n.descendantProseCount;
    counting.add(id);
    let total = 0;
    for (const cid of [...n.children, ...(n.sliceIds || [])]) {
      const child = nodes.get(cid);
      if (!child) continue;
      if (child.package && (child.package.hasBody || child.package.body || child.package.sharedBodyRef?.hasText)) {
        total += 1;
      }
      total += countDescendantProse(cid);
    }
    counting.delete(id);
    n.descendantProseCount = total;
    return total;
  };
  for (const node of nodes.values()) countDescendantProse(node.id);
  const byNumber=new Map();
  function indexNumber(number,node) {
    if (!byNumber.has(number)) byNumber.set(number,[]);
    const options=byNumber.get(number);
    if (!options.includes(node)) options.push(node);
  }
  for (const node of nodes.values()) {
    if (!termNodes.has(node.id) || !node.categoryId) continue;
    const subject=node.environmentSubject, cat=library.categories[node.categoryId];
    const number=subject ? materialNumber(library,subject.base || subject.slices[0]?.fragment,'T') :
      materialNumber(library,cat,isSpatialLayer(node.layer)?'C':'D');
    if (!number) continue;
    node.shortNumber=number;
    indexNumber(number,node);
    let ordinal=0;
    for (const id of node.sliceIds || []) {
      const child=nodes.get(id);
      if (!child || child.fragmentId===subject?.base?.id) continue;
      const f=library.fragments[child.fragmentId];
      ordinal++;
      child.shortNumber=materialNumber(library,f,'S');
      if (Object.hasOwn(f,'sliceLabel')) {
        child.name=String(f.sliceLabel ?? '').trim();
        child.switchName='第'+ordinal+'片'+(child.name?'「'+child.name+'」':'');
      }
      if (child.shortNumber) indexNumber(child.shortNumber,node);
    }
  }
  const searchDocuments = () => [...nodes.values()].filter(node => termNodes.has(node.id)).map(node => {
    const extras=[];
    for (const id of node.sliceIds || []) {
      const entry=nodes.get(id), f=library?.fragments[entry.fragmentId];
      const words=f?.activationKeywords ?? (node.layer==='TN' || node.layer==='EV' ? library.categories[node.categoryId]?.activationKeywords : null);
      extras.push(entry.name,...(words || []));
      if (f?.eventPreview) {
        extras.push(...(f.eventPreview.placeNames || []));
        const written=f.eventPreview.venueScopes || [];
        const current=currentVenueScopes(f,data);
        for(const group of current===written?written:[...written,...current]) extras.push(...(group.area || []),...(group.anchors || []),...(group.names || []));
      }
    }
    return {node,fields:prepareSearchFields([node.name,...node.terms,node.type,...extras]),
      context:prepareSearchFields([...(node.contextTerms || []),...path(node.id).slice(0,-1).flatMap(parent=>[parent.name,...parent.terms])])};
  });
  let queryKey = '', result = [], candidates;
  const model = { roots, nodes, packageNodes, termNodes, path, library, search(query) {
    const exact=parseMaterialNumberQuery(query);
    if (exact) return byNumber.get(exact) || [];
    const key = normalizeSearchText(query);
    if (key !== queryKey) {
      const tokens = tokenizeSearchQuery(key);
      result = [];
      if (tokens.length) {
        candidates ||= createSearchPageIndex(searchDocuments());
        for (const row of candidates({tokens})) if (matchesPreparedSearchFields(row.fields,tokens,row.context)) result.push(row.node);
      }
      queryKey = key;
    }
    return result;
  } };
  return model;
}

const controlFor = (node, scope) => scope === 'national' ? {kind:'group',id:materialGroupId(node.categoryId)} : scope === 'body' ? node.bodyControl || (node.packageId ? { kind: 'package', id: node.packageId } : null) : node.control;
const controlValue = (settings, control) => !control || (control.kind === 'layer' ? settings.layers : control.kind === 'package' ? settings.packages : settings.groups)[control.id] !== false;
const selectionControls = (nodes, scope) => nodes.flatMap(node =>
  scope === 'body' && node.bodyControls ? node.bodyControls : [controlFor(node,scope)]).filter(Boolean);

function setSelectionControls(settings, controls, enabled) {
  const next = {...settings};
  for (const control of controls) {
    const field = control.kind === 'layer' ? 'layers' : control.kind === 'package' ? 'packages' : 'groups';
    if (next[field] === settings[field]) next[field] = {...settings[field]};
    next[field][control.id] = Boolean(enabled);
  }
  return next;
}

export function applyMaterialSelection(settings, selectedNodes, enabled, scope = 'branch') {
  return setSelectionControls(settings, selectionControls(selectedNodes, scope), enabled);
}

export const materialBodySelection = nodes => nodes.filter(node => node.packageId || node.bodyControls?.length);

export function materialState(node, settings, model, scope = 'branch') {
  const category = node.layer === 'TN' && model.library?.categories[node.categoryId];
  const subject=node.subjectSlice ? model.nodes.get(node.parentId) : node;
  const sample=subject.environmentSubject?.base || subject.environmentSubject?.slices[0]?.fragment;
  const path = category && sample
    ? [...categorySteps(model.library,category,sample.regionId,materialFragmentPath(model.library,sample)),subject] : model.path(node.id);
  return stateAlongPath(node,settings,path,scope,node.spatialSlice || node.subjectSlice || model.termNodes.has(node.id) || isPlaceBodyPackage(node.package));
}

const groupStep=(id,name)=>({control:{kind:'group',id},name});
export function placeBodyState(data,item,settings) {
  const controls=readingData(data).controls, path=[], seen=new Set();
  const group=controls.get(item.uiGroupId);
  for(let admin=controls.get(item.administrativeControlGroupIds?.at(-1)); admin?.kind==='administrative' && !seen.has(admin.controlGroupId); admin=controls.get(admin.parentControlGroupId)) {
    seen.add(admin.controlGroupId);
    path.unshift(groupStep(admin.controlGroupId,admin.label));
  }
  if(group?.mode!=='singleton')path.push(groupStep(item.uiGroupId,data.placeMetadata?.groupNames?.[item.uiGroupId] || group?.label || item.parentGroup || item.uiGroupId));
  const node={kind:'package',layer:item.layer,name:packageDisplayName(item,data),package:item,packageId:item.id,control:{kind:'package',id:item.id}};
  path.unshift({...groupStep(materialLayerGroupId(item.layer),MATERIAL_LAYER_LABELS[item.layer]),kind:'layer'});
  return stateAlongPath(node,settings,path,'body');
}

// LJ-TN-SCOPE-LABEL · 只有未指定范围的天气一级目录显示「全板块」，主动选不限也算已设置。
function weatherHeadingLabel(library,category) {
  return category.layer==='TN' && !category.parentId && !category.authorRegionId &&
    isEnvironmentDirectory(library,category.id) ? '全板块' : '';
}

function categorySteps(library,category,regionId,chain=categoryPath(library,category.id)) {
  const path=[groupStep(materialLayerGroupId(category.layer),MATERIAL_LAYER_LABELS[category.layer])];
  const names=new Map(chain.map(c=>{
    const label=weatherHeadingLabel(library,c);
    return [materialGroupId(c.id),label ? c.name+'（'+label+'）' : c.name];
  }));
  if(category.layer==='TN' && regionId) {
    for(const region of materialRegionPath(library,regionId)) {
      names.set(materialRegionGroupId(region.id),region.name);
      for(const c of chain) names.set(materialGroupId(c.id,region.id),region.name+' · '+c.name);
    }
  }
  for(const id of materialCategoryControls(library,category,regionId,chain)) path.push(groupStep(id,names.get(id) || category.name));
  return path;
}
export function categoryBranchState(library,category,regionId,settings,fragment) {
  const path=categorySteps(library,category,regionId,fragment ? materialFragmentPath(library,fragment) : undefined);
  const node={...path.at(-1),layer:category.layer};
  return stateAlongPath(node,settings,path,'branch');
}
export function fragmentBodyState(library,fragment,item,settings) {
  const category=library.categories[fragment.categoryId];
  const path=categorySteps(library,category,category.layer==='TN'?fragment.regionId:'',materialFragmentPath(library,fragment));
  if (category.layer==='TN' || category.layer==='EV') path.push(groupStep(environmentSubjectControlId(category,fragment),category.name));
  const node=fragment.ownBody ? {...path.at(-1),kind:'material-category',name:category.name} :
    {kind:'package',name:readingSliceName(library,fragment,fragment.title),control:{kind:'package',id:item.id}};
  Object.assign(node,{layer:category.layer,package:item,packageId:item.id,bodyControl:{kind:'package',id:item.id}});
  return stateAlongPath(node,settings,path,'body');
}

function stateAlongPath(node, settings, path, scope, includeLayer=true) {
  const bodyOn = node.bodyControls ? node.bodyControls.some(control => controlValue(settings,control)) : controlValue(settings,controlFor(node,'body')), branchOn = controlValue(settings, node.branchControl || (node.control.kind !== 'package' ? node.control : null));
  const reasons = [];
  if (!settings.masterEnabled) reasons.push('自动扫描已关闭');
  if (settings.layers[node.layer] === false) reasons.push(layerNames[node.layer] + '全局取用已暂停');
  for (const part of path) {
    if(part.kind==='layer' && !includeLayer)continue;
    const branch = part.branchControl || (part.control.kind !== 'package' ? part.control : null);
    if (branch && !controlValue(settings, branch)) reasons.push(part.name + '整组已暂停');
  }
  if ((scope === 'body' || node.kind === 'package') && (node.packageId || node.bodyControls?.length) && !bodyOn) reasons.push((node.name || node.shortNumber) + '本篇正文已关闭');
  if (isPlaceBodyPackage(node.package) && settings.namedPlaceBodiesEnabled === false) reasons.push('具名地点正文已暂停');
  if (node.package) {
    for (const id of node.package.controlGroupIds || []) {
      if (settings.groups[id] !== false || path.some(part => part.control.id === id)) continue;
      reasons.push('共享对象开关已暂停');
    }
  }
  return { own: scope === 'national' ? controlValue(settings,controlFor(node,scope)) : scope === 'body' || node.kind === 'package' ? bodyOn : branchOn, bodyOn, branchOn, effective: reasons.length === 0, reasons: [...new Set(reasons)] };
}

export function materialPage(rows, offset = 0, pageSize = 24) {
  const size = Math.min(48, Math.max(1, pageSize));
  const start = Math.min(Math.max(0, offset), Math.max(0, Math.floor((rows.length - 1) / size) * size));
  return { rows: rows.slice(start, start + size), offset: start, total: rows.length, hasPrevious: start > 0, hasNext: start + size < rows.length, pageSize: size };
}

export function mountMaterials(ui) {
  const receipts = materialReceiptDialog(ui);
  const desktop = ui.layout === 'desktop';
  const doc = document, select = id => doc.getElementById(id);
  const esc = ui.esc || (value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]));
  const list = select(desktop ? 'pkg10List' : 'packageList');
  if (!list) return { render() {}, locate() {} };
  const root = list.closest(desktop ? '#ljPackagesPage' : '[data-page-root]') || list.parentElement.parentElement;
  const placeReturn = doc.createElement('div'); placeReturn.className = 'lj-place-material-return'; placeReturn.hidden = true;
  placeReturn.innerHTML = '<button type="button" class="lj-nav-back-accent" data-material-action="return-place">↖ 返回地点编辑</button><span>词条单独保存，地点草稿已保留。</span>';
  const roots = select(desktop ? 'pkg10Roots' : 'packageRoots');
  const crumbs = select(desktop ? 'pkg10Crumbs' : 'packageCrumbs');
  const currentSwitch = select(desktop ? 'pkg10CurrentSwitch' : 'packageCurrentSwitch');
  const effective = select(desktop ? 'pkg10Effective' : 'packageEffective');
  const sibling = select(desktop ? 'pkg10SiblingSelect' : 'packageSibling');
  const back = select(desktop ? 'pkg10Back' : 'packageBack');
  const modified = select(desktop ? 'pkg10ModifiedOnly' : 'packageModifiedOnly');
  sibling.closest('label').remove();
  crumbs.hidden=false;
  crumbs.classList.add('lj-mat-path');
  const branch=desktop ? currentSwitch.closest('.pkg10-current') : doc.createElement('span');
  if (!desktop) {
    const nav=back.closest('.rowline'), other=effective.closest('.rowline');
    nav.classList.add('lj-material-navigation');
    branch.className='lj-material-current-branch';
    branch.append(effective,doc.createElement('b'),currentSwitch);
    nav.append(branch);
    other.remove();
  }
  const pathScroll=createBreadcrumbScroll(crumbs);
  const changeOption=modified?.closest('label');
  const state = ui.state.materials ||= { currentId: 'layer:TN', query: '', offset: 0, multi: false, selected: [], modified: false, drill: false, source: null, searchBase: null, highlighted: null };
  let model, modelData, readingOnly, showEmptySpatial, visibility, busy = false, composing = false, paintTimer = null, focusRequest = 0;
  let independentSearch = null;
  const independentScope = 'materials-unassigned';
  function cancelPendingPaint() { clearTimeout(paintTimer); paintTimer = null; }
  window.addEventListener('pagehide', cancelPendingPaint, { once: true });
  const pageSize = desktop ? 48 : 24;
  if (!select('ljMaterialsStyle')) { const style = doc.createElement('link'); style.id = 'ljMaterialsStyle'; style.rel = 'stylesheet'; style.href = new URL('./materials.css', import.meta.url).href; doc.head.append(style); }
  const searchBar = doc.createElement('div'); searchBar.className = desktop ? 'pkg10-searchfield lj-material-search' : 'mv-search lj-material-search';
  searchBar.innerHTML = '<span aria-hidden="true">⌕</span><input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="search" aria-label="搜索词条名称或类型" placeholder="搜索词条或未分区地点"><button type="button" data-clear-ready="true" data-material-action="clear" aria-label="退出词条搜索">×</button>';
  const head = desktop ? root.querySelector('.loc10-pagehead') : roots;
  const searchRow = doc.createElement('div'); searchRow.className = 'lj-material-searchrow';
  searchRow.append(searchBar);
  if (desktop) head.prepend(searchRow);
  else head?.after(searchRow);
  const input = searchBar.querySelector('input'); input.value = state.query;
  // LJ-R81-TERM-FILTER
  const filterNames={total:'有正文',closed:'已关闭',partial:'部分停用',empty:'无正文'};
  const statusFilter=doc.createElement('button'),menu=doc.createElement('div');
  statusFilter.type='button';
  statusFilter.className='lj-mat-filter lj-list-filter';
  const filterCount=desktop && doc.createElement('span');
  const branchName=desktop && doc.createElement('span');
  searchRow.append(statusFilter);
  if(desktop){
    filterCount.className='lj-term-filter-count';
    branchName.className='lj-current-directory';
    branch.prepend(branchName);
    searchRow.append(filterCount,branch);
  }
  menu.className='lj-term-filter-menu lj-list-menu';
  menu.id='lj-term-filter-menu';
  menu.popover='auto';
  menu.setAttribute('role','group');
  menu.setAttribute('aria-label','筛选词条');
  menu.innerHTML='<small>当前目录</small>'+Object.entries({'':'全部',...filterNames}).map(([key,label])=>
    '<button type="button" data-term-filter="'+key+'">'+label+'</button>').join('');
  if(changeOption){
    const scope=doc.createElement('small');
    scope.textContent='四类词条';
    changeOption.prepend(scope);
    menu.append(changeOption);
  }
  root.append(menu);
  statusFilter.popoverTargetElement=menu;
  statusFilter.setAttribute('aria-controls',menu.id);
  statusFilter.setAttribute('aria-expanded','false');
  menu.addEventListener('beforetoggle',event=>{
    const open=event.newState==='open';
    statusFilter.setAttribute('aria-expanded',String(open));
    if(!open)return;
    const rect=statusFilter.getBoundingClientRect(),win=doc.defaultView;
    menu.style.right=Math.max(6,Math.min(win.innerWidth-rect.right,win.innerWidth-172))+'px';
    menu.style.top=(rect.bottom+3)+'px';
    menu.style.maxHeight=Math.max(0,win.innerHeight-rect.bottom-10)+'px';
  });
  function closeFilter(){
    if(menu.matches(':popover-open')){menu.hidePopover();statusFilter.focus({preventScroll:true});}
  }
  const toolbar = doc.createElement('div'); toolbar.className = 'lj-selectbar lj-material-tools';
  list.before(toolbar);
  // LJ-R81-CREATE-HERE
  const add=doc.createElement('button');
  add.type='button';
  add.className='lj-button lj-material-add';
  add.dataset.materialAction='add';
  add.textContent='＋ 新建';
  add.hidden=true;
  add.setAttribute('aria-haspopup','dialog');
  add.setAttribute('aria-expanded','false');
  const context = desktop && root.querySelector('.pkg10-context');
  const receiptButton=doc.createElement('button');
  receiptButton.type='button';
  receiptButton.className='lj-button';
  receiptButton.dataset.materialAction='receipts';
  receiptButton.textContent='词条收稿';
  if(desktop) head.append(receiptButton,add);
  else statusFilter.after(add);
  const panel=doc.createElement('section'); panel.className='lj-mat-panel'; panel.setAttribute('aria-label','词条详情与编辑');
  const footer = doc.createElement('div'); footer.className = 'lj-selectbar lj-material-pages'; list.after(footer);
  if (desktop) {
    const workspace = doc.createElement('div'); workspace.className = 'pkg10-workspace lj-live-materials';
    const manager = doc.createElement('section'); manager.className = 'pkg10-manager';
    context.classList.add('lj-material-identity');
    const table = list.closest('.pkg10-table');
    context.before(workspace);
    toolbar.prepend(context);
    manager.append(toolbar, list, footer); workspace.append(manager,panel); table?.remove();
  } else { panel.hidden=true; root.append(panel); }
  // LJ-PAPER-TERMS: use the visible catalog, including its per-channel permissions and empty folders.
  const directory = doc.createElement('nav');
  directory.className='lj-term-tree';
  directory.setAttribute('aria-label','词条目录');
  directory.innerHTML='<header><strong>目录</strong><button type="button" data-tree-all></button></header><div class="lj-term-branches"></div>';
  const treeBody=directory.lastElementChild, treeAll=directory.querySelector('[data-tree-all]');
  const expanded=new Set();
  let treePath,treeIndex,treeRoot,treeMenu;
  if(desktop){
    const manager=list.closest('.pkg10-manager');
    manager.before(directory);
    back.classList.remove('lj-nav-back-accent');
    back.classList.add('lj-tree-up');
  } else {
    treeMenu=doc.createElement('button');
    treeMenu.type='button';
    treeMenu.className='lj-button lj-tree-entry';
    treeMenu.textContent='目录';
    directory.popover='auto';
    directory.id='lj-term-tree';
    treeMenu.popoverTargetElement=directory;
    treeMenu.setAttribute('aria-haspopup','true');
    root.append(directory);
  }
  function directories(node){
    return node.children.map(id=>model.nodes.get(id)).filter(child=>child && isDirectory(child));
  }
  function renderTree(path,normal){
    if (!normal) {
      if(treeMenu && directory.matches(':popover-open'))directory.hidePopover();
      if(desktop)directory.hidden=true;
      if(treeMenu)treeMenu.hidden=true;
      return;
    }
    directory.hidden=false;
    if(treeMenu)treeMenu.hidden=false;
    const current=path.at(-1), heading=path[0], moved=treePath!==current.id || treeIndex!==model;
    if(moved){
      for(const n of path)expanded.add(n.id);
      treePath=current.id;
      treeIndex=model;
    }
    treeRoot=heading;
    let canExpand=false;
    const settings=projectedSettings || ui.engine.normalizeSettings(ui.bridge.store.read().livingJapanSettings);
    function branchHTML(node,depth){
      const kids=directories(node), has=kids.length>0, open=expanded.has(node.id);
      if(has && !open)canExpand=true;
      const key=esc(node.id), title=esc(node.name);
      const twist=has?'<button type="button" data-tree-toggle="'+key+'" aria-expanded="'+open+'" aria-label="'+(open?'收起':'展开')+title+'">›</button>':'<i aria-hidden="true">·</i>';
      const silent=!materialState(node,settings,model).branchOn;
      return '<div class="lj-term-leaf'+(silent?' is-own-off':'')+'" data-depth="'+depth+'" style="--level:'+Math.min(depth,4)+'">'+twist+
        '<button type="button" data-tree-open="'+key+'" title="'+title+'" '+(node.id===current.id?'aria-current="page"':'')+'><span>'+title+'</span><small>'+(silent?'<span class="lj-branch-off" title="已停用">停</span> ':'')+node.children.length+'</small></button></div>'+
        (open && has ? '<div class="lj-term-limb" style="--level:'+Math.min(depth,3)+'">'+kids.map(k=>branchHTML(k,depth+1)).join('')+'</div>':'');
    }
    const top=treeBody.scrollTop;
    treeBody.innerHTML=branchHTML(heading,0);
    treeAll.textContent=canExpand?'全部展开':'全部收起';
    treeAll.dataset.treeAll=canExpand?'expand':'collapse';
    treeAll.hidden=!directories(heading).length;
    treeBody.scrollTop=top;
    if(moved && desktop)treeBody.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});
  }
  directory.addEventListener('click',async event=>{
    const button=event.target.closest('button') || event.target.closest('.lj-term-leaf')?.querySelector('[data-tree-open]');
    if(!button || button.disabled || !treeRoot)return;
    const {treeOpen,treeAll,treeToggle}=button.dataset;
    if(treeOpen){
      if(treeMenu)directory.hidePopover();
      await enter(treeOpen);
      return;
    }
    if(treeAll){
      const visit=node=>{
        if(treeAll==='expand')expanded.add(node.id);else expanded.delete(node.id);
        directories(node).forEach(visit);
      };
      visit(treeRoot);
    }
    if(treeToggle){
      if(expanded.has(treeToggle))expanded.delete(treeToggle); else expanded.add(treeToggle);
    }
    renderTree(model.path(state.currentId),true);
    ui.materialEditor?.refreshContext?.();
    if(treeToggle)treeBody.querySelector('[data-tree-toggle="'+CSS.escape(treeToggle)+'"]')?.focus({preventScroll:true});
  });
  directory.addEventListener('toggle',event=>{
    if(event.newState==='open')treeBody.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});
  });
  const calendar=doc.createElement('button');
  calendar.className='lj-button lj-region-calendar-entry';
  calendar.type='button';
  calendar.dataset.materialAction='realm-calendar';
  calendar.setAttribute('aria-label','地区与历法');
  calendar.setAttribute('aria-haspopup','dialog');
  calendar.innerHTML=jumpLabel('package','region','<span>地区与</span>历法');
  if(desktop)receiptButton.before(calendar);
  // LJ-PILOT-CALENDAR-PATH · 搜索看选中的资料，填写时从原来的草稿进出。
  const calendarOwner=()=>selectedNode() || (!['search','modified'].includes(mode()) ? model.nodes.get(state.currentId) : null);
  function syncCalendar(){
    const form=panel.querySelector('[data-material-editor]');
    const setup=form?.querySelector('[data-me-calendar]');
    const relevant=mode()!=='area' && placeReturn.hidden;
    calendar.hidden=!(canEditRegionCalendar(ui) && relevant);
    calendar.disabled=form ? !setup || setup.disabled : isSpatialLayer(calendarOwner()?.layer);
    calendar.title=!calendar.disabled?'设置地区与历法':setup?'先选适用地区或组合':'天气与环境、节庆与活动使用地区与历法';
    if(setup)setup.hidden=desktop && !calendar.hidden;
  }
  if (modified) modified.checked = state.modified;
  function exitArea() {
    if (!state.weatherArea) return;
    state.weatherArea=null;state.query='';input.value='';
  }
  function getModel() {
    const simple = interfaceMode(ui) === 'simple';
    const revealEmpty = simple && Boolean(state.showEmptySpatial);
    const currentVisibility = playerAdultVisibility(ui);
    if (modelData !== ui.engine.data || readingOnly !== simple || showEmptySpatial !== revealEmpty || visibility !== currentVisibility) {
      visibility = currentVisibility;
      modelData = ui.engine.data; readingOnly = simple; showEmptySpatial = revealEmpty;
      model = buildMaterialsModel(ui.engine, { readingOnly, showEmptySpatial, visibility });
    }
    // LJ-R72-AREA-FILTER: a saved filter can outlive its group or point.
    const scope=state.weatherArea;
    if(scope?.target?.groupId){
      const id=scope.target.groupId,sel=regionSelection(modelData,id);
      if(sel.mode!=='group' || !sel.memberIds.length){
        exitArea();
        Object.assign(state,{offset:0,source:null,searchBase:null,drill:false,highlighted:null});
      }else{
        scope.target.name=scope.name=model.library.regions[id].name;
        if(scope.members.length!==sel.memberIds.length || sel.memberIds.some((key,i)=>scope.members[i].id!==key)){
          scope.members=sel.memberIds.map(key=>regionMember(modelData,key));
          scope.batch=null;scope.pick=null;scope.filter='';
          state.highlighted=null;state.offset=0;
          if(!sel.memberIds.includes(scope.entity.id)){
            const first=scope.members[0];
            scope.entity=first;scope.path=[first];scope.labels=first.path.split(' › ');
            environment.groupScope(id,first.id).then(next=>{
              if(scope===state.weatherArea && scope.entity.id===first.id){Object.assign(scope,next);render();}
            }).catch(e=>ui.notify(e.message,'error'));
          }
        }
      }
    }
    if (scope?.groupId || scope?.memberId) {
      const owner=scope.groupId ? model.library.regions[scope.groupId] : regionMember(modelData,scope.memberId);
      const exists=scope.groupId ? owner && regionSelection(modelData,scope.groupId).mode==='group' :
        directPlaceAreas(modelData,scope.memberId).length>0;
      if (exists) {
        if (owner.name && owner.name!==scope.name) state.weatherArea={...scope,name:owner.name};
      } else {
        exitArea();
        Object.assign(state,{offset:0,source:null,searchBase:null,drill:false,highlighted:null});
      }
    }
    if (!model.termNodes.has(state.currentId)) state.currentId = model.path(state.currentId).reverse().find(node => model.termNodes.has(node.id))?.id || model.roots[0].id;
    const here=model.nodes.get(state.currentId);
    if(here && !isDirectory(here)) state.currentId=here.parentId;
    return model;
  }
  const positions=new Map();
  function mode() { return state.drill ? 'normal' : state.weatherArea ? 'area' : state.query ? 'search' : state.modified ? 'modified' : state.filter ? 'status' : 'normal'; }
  function currentTop() {return !desktop && root.classList.contains('lj-mat-single') ? savedListTop : list.scrollTop;}
  function snapshot() {
    const {currentId,offset,modified,highlighted,drill,source,query,filter,multi,selected}=state;
    return {currentId,offset,modified,highlighted,drill,source,query,filter,multi,selected,weatherArea:state.weatherArea,scrollTop:currentTop(),
      panelTop:panel.scrollTop,sliceQuery,folded:[...folded]};
  }
  function restoreSnapshot(original,{retainDetail=desktop}={}) {
    const {scrollTop,panelTop,folded:previous,sliceQuery:query,...values}=original;
    Object.assign(state,{weatherArea:null},values);
    if (!retainDetail) state.highlighted=null;
    input.value=state.query;
    sliceQuery=query || '';
    folded.clear();
    for(const id of previous || [])folded.add(id);
    savedListTop=scrollTop;
    render();
    list.scrollTop=scrollTop;
    panel.scrollTop=panelTop || 0;
    pathScroll.sync();
  }
  function overrideMap(snapshot) { return ui.engine.normalizeTextOverrides((snapshot || ui.bridge.store.read()).livingJapanTextOverrides).records || {}; }
  function savedPackages() { return new Set(Object.values(overrideMap()).map(record => record.packageId)); }
  function updateIndependentSearch() {
    const catalog = ui.bridge.catalog;
    const query = mode() === 'search' && !state.multi && catalog?.unassignedId && !parseMaterialNumberQuery(state.query) ? state.query : '';
    const revision = catalog?.rankingRevision?.();
    if (independentSearch?.query === query && independentSearch.revision === revision && independentSearch.visibility === visibility) return;
    if (!query) {
      if (independentSearch) void catalog.cancelSearch?.(independentScope);
      independentSearch = null;
      return;
    }
    const request = independentSearch = {query, revision, visibility, rows:[]};
    const isCurrent = () => independentSearch === request && state.query === query && mode() === 'search' && !state.multi;
    const reportError = error => {
      if (isCurrent() && ui.state.page === 'package') ui.notify(error.message, 'error');
    };
    const receive = async result => {
      const take = page => page.items.flatMap(({entity}) => entity?.unassigned
        ? [{id:entity.id, kind:'unassigned-place', entity}] : []);
      const rows = take(result);
      for (let page = 1; isCurrent() && page < result.pages; page++) {
        rows.push(...take(await catalog.textSearchPage(result.queryId,{page, pageSize})));
      }
      if (!isCurrent()) return;
      request.rows = rows;
      if (ui.state.page === 'package') render();
    };
    void catalog.loadIndex().then(() => isCurrent() && catalog.startTextSearch(query, {
      directoryId:catalog.unassignedId, regionFilter:visibility?.regionFilter, requestScope:independentScope, pageSize,
      onUpdate(event) {
        if (!isCurrent()) return;
        if (event.type === 'complete') void receive(event.result).catch(reportError);
        if (event.type === 'error') reportError(new Error(event.result.message));
      },
    })).catch(reportError);
  }

  function groupMaterials({groupId,memberId,layer,role},query) {
    const rows=[];
    const ids=new Set(memberId ? directPlaceAreas(ui.engine.data,memberId).map(area=>area.id) : [groupId]);
    const spatial=new Set(Object.values(model.library.fragments).filter(f=>ids.has(f.regionId)).map(f=>f.categoryId));
    const candidates=query ? model.search(query) : model.nodes.values();
    for(const node of candidates){
      if((layer && node.layer!==layer) || !model.termNodes.has(node.id))continue;
      if(role==='folder') {
        if((node.layer==='TN' || node.layer==='EV') && node.kind==='material-category' && ids.has(node.regionId)) rows.push(node);
        continue;
      }
      if(node.environmentSubject && ids.has(node.regionId))rows.push(node);
      else if((node.layer==='IN' || node.layer==='EX') && node.kind==='material-category' && spatial.has(node.categoryId))rows.push(node);
    }
    return rows;
  }
  const environment=areaActions({ui,state,root,list,panel,searchRow,input,desktop,modelOf:()=>model,detail:detailState,read,edit,render,snapshot,restore:restoreSnapshot,pageSize,focusCard:pointAtCard,allowNavigation,
    markup(node){return detailMarkup({node,model,...detailState(node),custom:false,canRestore:false,ui,author:false,desktop,esc,switchHTML:()=>'',places:linkedPlaces(ui.reader,{sliceIds:[]}),folded,scope:''});}
  });
  function rows(saved, personalFragments, snapshot,controls) {
    const currentMode = mode();
    if (currentMode === 'area') return state.weatherArea.groupId || state.weatherArea.memberId
      ? groupMaterials(state.weatherArea,state.query) : areaWeatherRows(model,state.weatherArea,state.query,controls);
    if (currentMode === 'search') {
      const places = !state.multi && independentSearch?.query === state.query ? independentSearch.rows : [];
      return [...places, ...model.search(state.query)];
    }
    if (currentMode==='status') return filterMaterialSubjects(model,model.nodes.get(state.currentId),state.filter,countsFor);
    if (currentMode === 'modified') {
      saved ??= savedPackages();
      personalFragments ??= ui.bridge.store.read().materialLibrary?.fragments || {};
      const subjects = new Set();
      for (const node of model.packageNodes.values()) {
        if (!saved.has(node.packageId) && !personalFragment(node, personalFragments)) continue;
        const subject = node.spatialSlice || node.subjectSlice ? model.nodes.get(node.parentId) : node;
        if (model.termNodes.has(subject.id) || !readingOnly && node.emptyEnvironmentEntry) subjects.add(subject);
      }
      const raw=(snapshot || ui.bridge.store.read()).materialLibrary;
      if(!Object.keys(raw?.categories || {}).length)return [...subjects];
      for (const node of model.nodes.values()) {
        if (!model.termNodes.has(node.id) || !changedOwner(node,raw)) continue;
        subjects.add(node);
      }
      return [...subjects];
    }
    return model.nodes.get(state.currentId).children.map(id=>model.nodes.get(id));
  }
  const button = (text, action, attributes = '') => {
    let cls = 'lj-button', rest = String(attributes || '');
    rest = rest.replace(/\bclass="([^"]*)"/g, (_, c) => { cls += ' ' + c; return ''; }).trim();
    return `<button type="button" class="${cls.trim()}" data-material-action="${action}"${rest ? ' ' + rest : ''}>${text}</button>`;
  };
  function scopeLabel(node,scope) {
    if (scope==='body') return '正文';
    if (!isDirectory(node)) return '本条';
    if (node.layer==='TN' && node.parentId==='layer:TN') return weatherHeadingLabel(model.library,model.library.categories[node.categoryId]);
    return '整组';
  }
  // LJ-PILOT-READ · 组与整条用三态，单篇和单片沿用原开关入口。
  const switchHTML = (node,on,scope,disabled=false,upstream='') => scope==='body'
    ? `<button type="button" class="lj-button lj-mat-pause" data-material-toggle="${esc(node.id)}" data-material-scope="body" aria-pressed="${on}" aria-label="${on?'暂停':'启用'}${esc(node.switchName || node.name)}" ${disabled?'disabled title="上级已停用"':''}>${on?'暂停':'启用'}</button>`
    : `<button type="button" role="switch" aria-checked="${on}" class="${desktop?'pkg10-switch':'switch'} lj-paper-switch ${on?'on':''}${on && (disabled || upstream)?' is-inherited':''}" ${on && upstream?'title="随上级停 · '+esc(upstream)+'"':''} data-material-toggle="${esc(node.id)}" data-material-scope="${scope}" aria-pressed="${on}" aria-label="${esc(node.name)}${scopeLabel(node,scope)}开关" ${disabled?'disabled':''}></button>`;
  const textState = (node,settings) => materialState(node,settings,model);
  if (effective) effective.classList.add('lj-effective-pill');
  function syncEffectiveBadge(current, status, currentMode) {
    if (!effective) return;
    if (currentMode !== 'normal') {
      effective.textContent = currentMode==='area' ? (state.weatherArea.groupId?'引用这个组合':'按适用范围') : currentMode==='status'?'当前目录':'全库跨地域检索';
      effective.title = '';
      effective.classList.remove('is-ok', 'is-paused');
      delete effective.dataset.materialReason;
      effective.removeAttribute('role');
      effective.removeAttribute('tabindex');
      return;
    }
    const label = !status.branchOn ? '已停用' : status.effective ? '已启用' : '随上级停用';
    effective.textContent = label;
    effective.title = status.reasons.length ? `${status.reasons.join('；')}（点击查看详情）` : '当前分支与上级开关均允许取用';
    effective.classList.toggle('is-ok', status.effective);
    effective.classList.toggle('is-paused', !status.effective);
    if (!status.effective) {
      effective.dataset.materialReason = current.id;
      effective.setAttribute('role', 'button');
      effective.setAttribute('tabindex', '0');
    } else {
      delete effective.dataset.materialReason;
      effective.removeAttribute('role');
      effective.removeAttribute('tabindex');
    }
  }

  function nodeRegionBadge(node) {
    const library = ui.engine.data.materialLibrary;
    if (!library) return '';
    const regionId=node.regionId || node.bodyRegionId;
    if (!regionId || regionId===MATERIAL_ANY_REGION_ID) return node.separateScope || node.showEventRegion ? '不限地区' : '';
    const area=library.regions?.[regionId];
    if (area?.scopeKind==='direct' && area.memberIds?.length>1) return '指定地区·'+area.memberIds.length;
    return calendarPlaceLabel(ui.engine.data,area) || '地区待指定';
  }

  function personalFragment(node,fragments) {
    return Boolean(node.package?.userSlotId || node.fragmentId && Object.hasOwn(fragments,node.fragmentId));
  }
  function proseSource(entries,fragments) {
    if(entries.some(p=>p.record && p.source!=='自建'))return 'override';
    if(entries.some(p=>p.source==='自建' || personalFragment(p.entry,fragments)))return 'personal';
    if(entries.some(p=>p.entry.package.sharedBodyRef?.hasText))return 'shared';
    return 'builtin';
  }
  function ownsCategorySettings(node) {
    return !node.environmentSubject || model.nodes.get(materialCategoryNodeId(node.categoryId))?.kind!=='material-category';
  }
  function changedOwner(node,raw){
    const row=raw?.categories?.[node.categoryId];
    if(!row)return false;
    if(['IN','EX'].includes(node.layer) && Object.keys(row).every(k=>k==='id' ||
       k==='spatialSourceOnly' && row.spatialSourceOnly || k==='expansionTag' && redundantSpatialTag(ui.engine.data,node.categoryId,row)))return false;
    const subject=node.environmentSubject;
    const piece=subject?.base || subject?.slices[0]?.fragment;
    if(piece && row.subjectRules?.[subjectRuleKey(model.library.categories[node.categoryId],piece)])return true;
    if(row.subjectRules && Object.keys(row).every(k=>k==='id' || k==='subjectRules'))return false;
    if(subject && row.hiddenSliceIds?.length && hiddenSubjectSlices(ui.engine.data,raw,node.categoryId,
      [subject.base?.id,...subject.slices.map(s=>s.fragment.id)].filter(Boolean)).length)return true;
    if(!ownsCategorySettings(node))return false;
    if(node.layer==='TN' && row.regionWakeModes && !Object.hasOwn(row.regionWakeModes,node.regionId) && !row.environmentKind)return false;
    if(!subject && ['TN','EV'].includes(node.layer))return Object.keys(row).some(k=>!['id','hiddenSliceIds','regionWakeModes','subjectRules'].includes(k));
    return true;
  }
  let countsFor;
  const summary=(node,settings,records)=>materialSummary(node,model,settings,ui,records);
  let drillSlot='';
  function rowHTML(node,settings,records,personalFragments,raw) {
    const s=summary(node,settings,records), {folder,base,chars,structure,enabled,flags,tag}=s;
    const counts=countsFor(node),info=overviewFor(node,s,model.library,modelData);
    const multi=state.multi && mode()==='search', selected=state.selected.includes(node.id);
    const groupView=mode()==='area' && state.weatherArea.groupId && state.weatherArea.groupId===node.regionId;
    const ancestry=environment.trail(node) ?? (mode()==='normal'?'':model.path(node.id).slice(groupView && state.weatherArea.layer?1:0,-1).map(part=>part.name).join(' › '));
    const showScope=node.showEventRegion || node.separateScope || node.explicitScope && !node.parentScopeId ||
      folder && node.explicitScope || mode()!=='normal' && node.environmentSubject;
    const area=groupView?'':mode()==='area' || showScope ? nodeRegionBadge(node) : '';
    const region=[node.separateScope && ownRegionSource(ui,s.cat,node.environmentSubject),area!==node.name && area].filter(Boolean).join('·');
    const modes=folder && node.layer==='TN'?counts.modes:info.modes;
    // LJ-R75-LIST-SCAN · Keep the name clear and show exceptions next to the summary.
    const sameArea=folder && area===node.name && modes.length===1 && modes[0]==='地区自动' && mode()==='normal';
    // LJ-PILOT-LIST · 主名与动作共一行。副行说最有区分度的条件，片数只数各片自身。
    const spatial=isSpatialLayer(node.layer);
    const total=s.slices.length, manualOnly=!base?.hasText && total && total===info.scoped;
    function cue(){
      if(folder)return sameArea?'':modes.filter(m=>m!=='命中场所' && !(m==='提词／关联' && spatial && info.words.length)).map(materialWakeText).join(' / ');
      if(!base?.hasText && !total)return '';
      if(spatial){
        if(modes.includes('街景素材'))return '街景素材';
        return manualOnly?'仅手挂':'分类补充';
      }
      if(node.layer==='EV'){
        if(modes.includes('按日期') && modes.every(m=>m==='按日期'||m==='提词／关联'))return '按日期';
        if(info.schedule)return '会期';
        if(modes.includes('地区关联'))return '地区关联';
        if(modes.includes('场馆关联') || modes.includes('类别关联'))return '场所关联';
      }
      if(node.layer==='TN'){
        if(info.requiresKeyword)return info.words.length?'按条件提词':'缺激活词';
        if(modes.includes('地区自动'))return '地区自动';
        if(modes.includes('指定范围自动'))return '范围自动';
        if(modes.includes('不限地域 · 自动'))return '全局自动';
      }
      return info.words.length?(info.keywordGate?'按条件提词':'提及／手挂'):'手动挂接';
    }
    const wake=cue();
    const common=base?.fragment || s.slices[0]?.fragment;
    const sharedTime=node.layer==='TN' && !folder && (common?.subjectConditions || common?.subjectCalendar)
      ? limitLabels(common.subjectConditions || {},common.subjectCalendar,materialCalendarFor(modelData,common,s.cat)).join(' · ').replaceAll(' 至 ','–') : '';
    const preview=[
      folder && structure,
      tag && (s.tagOrigin==='自定' || folder && s.tagProviderId===node.categoryId) && '归纳签 · '+tag,
      !manualOnly && info.scoped && '仅手挂'+info.scoped+'片',info.keywordSlices && '场内词'+info.keywordSlices+'片',
      info.words.length && (spatial || node.layer==='TN' && wake.endsWith('自动')) && (info.keywordGate?'条件词':'独立激活词')+info.words.length,
      info.badge && '图标 '+info.badge].filter(Boolean);
    const parts=[base,...s.slices].filter(Boolean);
    const source=proseSource(parts,personalFragments);
    const key=esc(node.id);
    const stamp=(txt,description,style)=>'<span class="lj-row-badge '+style+'" title="'+esc(description)+'" aria-label="'+esc(description)+'">'+esc(txt)+'</span>';
    const marker=source==='override' || (source!=='personal' && changedOwner(node,raw))?stamp('改','有本地修改','is-draft'):source!=='personal'?'':parts.every(p=>p.source==='自建')?stamp('自','自建','is-created'):
      parts.some(p=>p.source==='自建')?stamp('含自','含自建片','is-created'):'';
    const badge=folder?'':chars ? '<span class="lj-material-prose-tag" data-prose-src="'+source+'">'+chars+'字</span>' : '<span class="lj-material-prose-tag is-empty">空 · 0字</span>';
    const liveCount=(s.stopped?total-s.stopped+'/':'')+total;
    const pieceMark=total && !folder?stamp(base?.hasText?'正文+'+liveCount+'片':'片'+liveCount,
      (!enabled || s.blockedBy?'原设置 · ':'')+(base?.hasText?'含正文，':'')+total+' 条条件切片'+(s.stopped?'，已关 '+s.stopped+' 片':''),s.stopped?'is-limited':'is-slices'):'';
    const action=multi?'data-material-pick':'data-material-read';
    const pick=multi?`<input class="lj-material-pick" type="checkbox" data-material-pick="${key}" ${selected?'checked':''} aria-label="选择${esc(node.name)}">`:environment.batchCheck(node);
    const switchLabel=!multi && enabled && s.blockedBy?'随上级停':scopeLabel(node,'branch');
    const switches=`<span class="lj-material-switch-cell" data-switch-cell="${folder?'branch':'body'}">${switchLabel?'<span>'+switchLabel+'</span>':''}${multi?`<small data-multi-branch>${enabled?'开':'关'}</small>`:switchHTML(node,enabled,'branch',false,s.blockedBy)}</span>`;
    const emptyFolder=folder && !node.children.length && !readingOnly;
    const drill=multi?'':renderDrillSlot(emptyFolder?null:folder?node.children.length:0,'data-material-enter="'+key+'"',drillSlot,emptyFolder?'目录':'下辖');
    const directory=folder && !multi;
    const title=`<span class="lj-material-title-line">${folder?'<span class="lj-material-folder" aria-hidden="true"></span>':''}<span class="${desktop?'pkg10-name':'lj-name'}">${esc(node.name)}</span></span>`;
    const flagsHere=flags.filter(f=>(f!=='上级已停用' || !enabled || multi) && (folder || f!=='切片全停')).map(f=>'<span class="lj-material-paused">'+esc(f)+'</span>').join('');
    const how=wake?'<span class="lj-material-wake">'+esc(wake)+'</span>':'';
    const hours=sharedTime?'<span class="lj-material-hours">'+esc(sharedTime)+'</span>':'';
    const date=info.schedule?'<span class="lj-material-date">'+esc((wake==='会期'?info.schedule.replace(/^会期限定 · /u,''):info.schedule).replaceAll(' 至 ','–'))+'</span>':'';
    const areaLabel=region?'<span class="lj-material-region-pill">'+esc(region)+'</span>':'';
    const summaryText=preview.length?'<span class="lj-meta-text" '+(folder && base?.hasText?'data-fallback-body="'+esc(base.entry.packageId)+'"':'')+'>'+preview.map(esc).join(' · ')+'</span>':'';
    const marks=folder?'':'<span class="lj-material-marks">'+badge+marker+pieceMark+'</span>';
    const facts=how+date+hours+areaLabel+summaryText+flagsHere+marks;
    const details=facts?'<span class="lj-meta'+(folder?'':' lj-scan')+'">'+facts+'</span>':'';
    const trail=ancestry?'<span class="lj-material-list-condition">'+esc(ancestry)+'</span>':'';
    const leaf=!folder && !multi;
    const noteId=leaf?'lj-row-'+encodeURIComponent(node.id):'';
    const cls=[desktop?'pkg10-row':'lj-row','lj-material-row',directory && 'is-directory',leaf && 'is-article',!enabled && 'is-own-off',s.blockedBy && 'is-upstream-paused',(selected || state.highlighted===node.id) && 'selected'].filter(Boolean).join(' ');
    return `<article class="${cls}" data-material-node="${key}" ${s.missing.length?'data-await-count':''}>
      <div class="${desktop?'pkg10-namecell':'lj-material-name'}">${pick}<div class="lj-material-summary">
        <button type="button" class="${desktop?'pkg10-open':'lj-namebutton'}" ${action}="${key}" ${leaf?'aria-describedby="'+noteId+'"':''}>${title}${multi?details+trail:''}</button>
      </div></div>
      <div class="lj-material-actions">${environment.row(node)??(switches+drill)}</div>
      ${directory?`<div class="lj-mat-counts">
        ${materialCountButtons(counts,key,true)}
        ${details || trail?`<button type="button" class="lj-mat-note" data-material-note="${key}">${details}${trail}</button>`:''}
      </div>`:''}
      ${leaf?`<span class="lj-mat-note" id="${noteId}" data-material-note="${key}">${details}${trail}</span>`:''}
    </article>`;
  }

  function independentPlaceRow(entity) {
    const placement = unassignedPlaceLabel(entity.unassigned);
    const name = '<span class="lj-material-title-line"><span class="' + (desktop ? 'pkg10-name' : 'lj-name')
      + '">' + esc(entity.name) + '</span><span class="lj-material-region-pill">未分区</span></span>';
    const info = '<span class="lj-meta"><span class="lj-meta-text">' + esc(placement) + '</span></span>';
    const open = '<button type="button" class="' + (desktop ? 'pkg10-open' : 'lj-namebutton')
      + '" data-material-unassigned="' + esc(entity.id) + '">' + name + info + '</button>';
    return desktop ? '<article class="pkg10-row lj-material-row"><div class="pkg10-namecell">' + open + '</div></article>'
      : '<article class="lj-row lj-material-row"><div class="lj-material-name">' + open + '</div></article>';
  }

  function patchSwitchStates() { render(); }

  function patchSelectionInPlace() {
    const allRows = rows();
    const validIds = new Set(allRows.filter(node=>node.kind!=='unassigned-place').map(node => node.id));
    const selected = state.selected.filter(id => validIds.has(id));
    list.querySelectorAll('[data-material-node]').forEach(rowEl => {
      const id = rowEl.dataset.materialNode;
      const isSel = selected.includes(id);
      rowEl.classList.toggle('selected', isSel || state.highlighted === id);
      const cb = rowEl.querySelector('input[data-material-pick]');
      if (cb) cb.checked = isSel;
    });
    const selCounter = toolbar.querySelector('[data-selected-count]');
    if (selCounter) selCounter.textContent = `已选 ${selected.length} 项`;
    const clearSelection = toolbar.querySelector('[data-material-action="none"]');
    if (clearSelection) clearSelection.dataset.clearReady = String(selected.length > 0);
    toolbar.querySelectorAll('[data-material-action="bulk-on"],[data-material-action="bulk-off"]').forEach(btn => {
      btn.disabled = !selected.length || busy;
    });
  }

  function render() {
    cancelPendingPaint();
    placeReturn.hidden = !ui.canReturnToPlace?.();
    const previousScroll = currentTop();
    getModel();
    updateIndependentSearch();
    const stored = ui.bridge.store.read();
    const settings = projectedSettings || ui.engine.normalizeSettings(stored.livingJapanSettings), current = model.nodes.get(state.currentId), path = model.path(current.id), currentMode = mode();
    const records = overrideMap(stored), saved = new Set(Object.values(records).map(r => r.packageId));
    const personalFragments = stored.materialLibrary?.fragments || {};
    countsFor=createMaterialCounts(model,settings,modelData,records);
    const allRows = environment.enabled()?environment.rows(model,settings):rows(saved,personalFragments,stored,settings);
    const page = materialPage(allRows, state.offset, pageSize); state.offset = page.offset;
    // LJ-R75-SEARCH-SCOPE：全库结果保留原目录供返回，不突出其中一类。
    const acrossLayers=currentMode==='search' || currentMode==='modified' || (currentMode==='area' && state.weatherArea.memberId);
    const selectedLayer=acrossLayers ? null : path[0].id;
    const tabGroups=materialTabGroups.map((layers, i) => {
      const tabs = model.roots.filter(node => layers.includes(node.layer));
      if (!tabs.length) return '';
      return `<div class="lj-material-tab-group" role="group" aria-label="${i ? '地点分类' : '环境与活动'}">` + tabs.map(node =>
        `<button type="button" class="${desktop ? 'pkg10-root ' : ''}${node.id === selectedLayer ? 'on ' : ''}${materialState(node, settings, model).branchOn ? 'enabled' : ''}" aria-pressed="${node.id === selectedLayer}" data-layer="${esc(node.layer)}" data-material-enter="${esc(node.id)}"><span><i></i>${esc(node.name)}</span></button>`).join('') + '</div>';
    }).filter(Boolean);
    const showKey=tabGroups.length===2;
    roots.classList.toggle('lj-channel-pair',showKey);
    roots.innerHTML=tabGroups.join('<span class="lj-channel-key"><span>← 地区<span>时令</span></span><span><span>地点</span>分类 →</span></span>');
    roots.hidden=currentMode==='area';
    const picked=currentMode==='modified'?'modified':currentMode==='status'?state.filter:'';
    statusFilter.hidden=currentMode==='search'||currentMode==='area';
    if(statusFilter.hidden && menu.matches(':popover-open'))menu.hidePopover();
    statusFilter.textContent=picked==='modified'?'只看更改':filterNames[picked] || '全部';
    statusFilter.setAttribute('aria-label','筛选词条，'+statusFilter.textContent);
    statusFilter.classList.toggle('is-filtered',Boolean(picked));
    for(const option of menu.querySelectorAll('[data-term-filter]')){
      option.setAttribute('aria-pressed',String(option.dataset.termFilter===picked));
    }
    const areaLayer=state.weatherArea?.memberId?'直接指定':layerNames[state.weatherArea?.layer || 'TN'];
    const areaObject=state.weatherArea?.role==='folder'?'目录':'词条';
    const fromGroup=currentMode==='area' && state.weatherArea.groupId;
    input.placeholder=fromGroup?'搜索引用这个组合的'+areaObject:currentMode==='area'?(state.weatherArea.memberId?'搜索直接指定此地点的'+areaObject:'在适用的'+areaLayer+areaObject+'中搜索'):'搜索词条或未分区地点';
    const normal=currentMode==='normal';
    const withinDirectory=currentMode==='status';
    renderTree(path,normal || withinDirectory || environment.enabled());
    if(desktop){
      filterCount.hidden=!withinDirectory && !environment.enabled();
      filterCount.textContent=withinDirectory?allRows.length+' 项':'';
    }
    const title=currentMode==='area' ? areaLayer+' › '+esc(state.weatherArea.name) : currentMode==='search'?'四类词条 · 搜索结果':currentMode==='modified'?'四类词条':'';
    crumbs.innerHTML=title ? '<b>'+title+'</b>' : path.map((n,i)=>i===path.length-1?'<b>'+esc(n.name)+'</b>':
      '<button type="button" class="lj-detail-ancestor" data-material-enter="'+esc(n.id)+'">'+esc(n.name)+'</button><span>›</span>').join('');
    back.disabled=normal && !current.parentId && !state.source;
    back.textContent='← '+(!normal?'退出筛选':state.source?'返回结果':'上一级');
    back.setAttribute('aria-label',back.textContent);
    const status = textState(current, settings); currentSwitch.classList.toggle('on', status.branchOn); currentSwitch.setAttribute('aria-pressed', String(status.branchOn)); currentSwitch.disabled = false;
    currentSwitch.classList.add('lj-paper-switch');
    currentSwitch.classList.toggle('is-inherited',status.branchOn && !status.effective);
    currentSwitch.setAttribute('role','switch');
    currentSwitch.ariaChecked=String(status.branchOn);
    syncEffectiveBadge(current, status, currentMode);
    currentSwitch.hidden = currentMode !== 'normal';
    branch.hidden=currentSwitch.hidden;
    if(desktop)branchName.textContent=branchName.title=current.name;
    const scope=scopeLabel(current,'branch'), caption=branch.querySelector('b');
    caption.textContent=status.effective ? scope : '';
    caption.hidden=!caption.textContent;
    currentSwitch.setAttribute('aria-label',current.name+scope+'开关');
    const selected = state.selected.filter(id => allRows.filter(node=>node.kind!=='unassigned-place').some(node => node.id === id));
    const authorMode = interfaceMode(ui) !== 'simple';
    const canAdd=authorMode && model.library && isDirectory(current);
    toolbar.innerHTML = currentMode === 'search'
      ? (state.multi
        ? `<span data-selected-count>已选 ${selected.length} 项</span>${button('全选', 'all')}${button('清空', 'none', `data-clear-ready="${Boolean(selected.length)}"`)}${button('开启所选', 'bulk-on', `class="lj-button is-accent" ${selected.length && !busy ? '' : 'disabled'}`)}${button('关闭所选', 'bulk-off', selected.length && !busy ? '' : 'disabled')}${button('完成', 'multi')}`
        : `<span>全库 · ${allRows.length} 项匹配</span>${button('批量开关', 'multi', 'class="lj-button is-accent"')}`)
      : normal || (desktop && (withinDirectory || environment.enabled())) ? '' : `<span>${currentMode==='area'?areaObject+' · ':''}${allRows.length} 项</span>`;
    add.hidden=!canAdd || currentMode==='area' || (!desktop && currentMode==='search');
    add.disabled=!normal;
    add.toggleAttribute('data-unavailable',!normal);
    add.title=normal?'':'返回目录后新建';
    let levelCount;
    if(normal){
      const folders=allRows.filter(isDirectory).length,leaves=allRows.length-folders;
      const count=doc.createElement('span');
      count.className='lj-material-level-count';
      count.textContent=[folders && folders+' 个目录',leaves && leaves+(isSpatialLayer(current.layer)?' 个分类':' 条词条')].filter(Boolean).join(' · ') || '空目录';
      if(desktop)levelCount=count;else toolbar.append(count);
    }
    if(!desktop)toolbar.append(calendar);
    receiptButton.hidden=!(authorMode && currentMode!=='area' && ui.bridge.sharedMaterials);
    if(!desktop && !receiptButton.hidden)toolbar.append(receiptButton);
    if (!authorMode && isSpatialLayer(current.layer) && currentMode === 'normal') {
      toolbar.insertAdjacentHTML('beforeend', `<label class="lj-material-empty-filter"><input type="checkbox" data-show-empty-spatial ${showEmptySpatial ? 'checked' : ''}>显示空分类</label>`);
    }

    if(desktop) toolbar.prepend(back,context);
    else toolbar.prepend(treeMenu);
    toolbar.prepend(placeReturn);
    environment.paint(authorMode,crumbs,back,allRows);
    pathScroll.sync(title || current.id);
    const emptyMarkup = currentMode === 'modified'
      ? `<div class="lj-empty lj-modified-empty"><strong>尚未保存任何词条修改稿</strong><p>已开启「只看更改」筛选，未改动的内置词条已隐藏。</p>${button('取消「只看更改」', 'clear-modified', 'class="lj-button primary" data-clear-ready="true"')}</div>`
      : '<div class="lj-empty">' + (withinDirectory?'本目录下没有符合筛选的词条。':fromGroup?'没有匹配的'+areaObject+'。':currentMode === 'search' ? '没有匹配的词条名称或分类。' :
        normal && canAdd?'可在「'+esc(current.name)+'」中新增。':'当前层暂无直接内容。') + '</div>';
    drillSlot=drillSlotKindForCounts(page.rows.map(row=>!readingOnly && isDirectory(row)?row.children.length || 1:row.children?.length || 0));
    list.innerHTML = page.rows.map(node => {
      if (node.kind === 'unassigned-place') return independentPlaceRow(node.entity);
      return rowHTML(node,settings,records,personalFragments,stored.materialLibrary);
    }).join('') || emptyMarkup;
    if(environment.enabled() && !allRows.length)environment.showEmpty();
    const unread=[...list.querySelectorAll('[data-await-count]')];
    if(unread.length && ui.bridge.session.ensureBodies){
      const pending=unread.map(el=>[el,model.nodes.get(el.dataset.materialNode)]);
      void ui.bridge.session.ensureBodies(pending.flatMap(([,n])=>summary(n,settings,records).missing)).then(()=>{
        for(const [el,n] of pending) if(el.isConnected)el.outerHTML=rowHTML(n,settings,records,personalFragments,stored.materialLibrary);
        ui.materialEditor?.refreshContext?.();
      }).catch(error=>ui.notify(error.message,'error'));
    }
    // LJ-PILOT-GROUP-READ · 按组合反查时，横版右栏与结果行一起到位。单栏仍先看名单。
    if((fromGroup || environment.picking()) && !page.rows.some(node=>node.id===state.highlighted))state.highlighted=null;
    paintDetail(selectedNode());
    if(fromGroup && desktop && !state.highlighted && page.rows.length && !ui.materialEditor?.isOpen?.()){
      void read(page.rows[0].id).catch(error=>ui.notify(error.message,'error'));
    }
    footer.innerHTML = `<span>${page.total ? page.offset + 1 : 0}–${Math.min(page.offset + pageSize, page.total)} / ${page.total}</span>${button('上一页', 'prev', page.hasPrevious ? '' : 'disabled')}${button('下一页', 'next', page.hasNext ? '' : 'disabled')}`;
    if(levelCount)footer.prepend(levelCount);
    const count = desktop && select('pkg10ListCount'); if (count) count.textContent = allRows.filter(node=>node.kind!=='unassigned-place').filter(node => !materialState(node,settings,model).own).length + ' 项已停用';
    searchBar.querySelector('button').hidden = !state.query;
    if (modified) {
      modified.checked = picked==='modified';
      const hasAnyChanges = saved.size > 0 || Object.keys(personalFragments).length > 0 || Object.keys(stored.materialLibrary?.categories || {}).length > 0;
      changeOption.hidden = !authorMode && !state.modified && !hasAnyChanges;
    }
    list.scrollTop = previousScroll;
    ui.materialEditor?.refreshContext?.((id,creating)=>{
      const current=model.nodes.get(id);
      if(!current)return;
      const info=summary(current,settings,records);
      return creating && !info.enabled?current.name:info.blockedBy;
    });
    pathScroll.sync();
  }
  async function allowNavigation(){
    if(ui.materialEditor?.isOpen?.() && !await ui.materialEditor.leave())return false;
    return !ui.reader || await ui.reader.close();
  }
  async function enter(id,rootTab=false) {
    if (!model.termNodes.has(id) || !isDirectory(model.nodes.get(id)) || !await allowNavigation())return;
    if(environment.enabled() && model.nodes.get(id).layer==='TN')return environment.filterAt(id);
    const previous=state.currentId, currentMode=mode();
    if (currentMode==='normal')positions.set(previous,{offset:state.offset,top:currentTop()});
    else if(!rootTab) state.source={...snapshot(),mode:currentMode};
    exitArea();
    if(rootTab) {
      Object.assign(state,{source:null,searchBase:null,modified:false,query:'',filter:'',multi:false,selected:[],weatherArea:null});
      input.value='';
    }
    const returning=!rootTab && model.path(previous).some(n=>n.id===id);
    const saved=returning && positions.get(id);
    origin=null;
    state.currentId=id; state.offset=saved?.offset || 0; state.drill=Boolean(state.query || state.modified || state.filter);
    state.highlighted=null; render(); list.scrollTop=saved?.top || 0;
  }
  function returnSource() {
    if (state.source) return restoreSnapshot(state.source);
    exitArea();
    if (state.query) {input.value='';queryChanged();return;}
    if (state.searchBase) {
      const base=state.searchBase;state.searchBase=null;
      return restoreSnapshot(base);
    }
    state.modified=false;state.drill=false;state.filter='';state.offset=0;state.highlighted=null;render();
  }
  async function filterAt(id,which) {
    if (!await allowNavigation())return;
    if (!which) return returnSource();
    if(!['status','modified'].includes(mode()) || id!==state.currentId)state.source={...snapshot(),mode:mode()};
    const changes=which==='modified';
    Object.assign(state,{currentId:id,filter:changes?'':which,weatherArea:null,modified:changes,query:'',multi:false,selected:[],highlighted:null,offset:0,drill:false});
    input.value='';
    render();list.scrollTop=0;
  }
  function queryChanged() {
    const value = input.value.trim();
    if (value === state.query) return;
    cancelPendingPaint();
    if (mode()==='area') {
      Object.assign(state,{query:value,highlighted:environment.picking()?state.highlighted:null,offset:0});
      if(environment.enabled()){
        render();list.scrollTop=0;return;
      }
      paintTimer=setTimeout(()=>{render();list.scrollTop=0;},120);
      return;
    }
    if (!value) {
      const original=state.searchBase;state.searchBase=null;
      if (original)return restoreSnapshot(original);
      Object.assign(state,{query:'',multi:false,selected:[],drill:false,source:null,highlighted:null});
      render();list.scrollTop=0;return;
    }
    if (!state.query) state.searchBase = snapshot();
    if (value !== state.query) state.selected = [];
    state.highlighted=null; state.query = value; state.offset = 0; state.source = null; state.drill = false;
    paintTimer = setTimeout(() => { render(); list.scrollTop = 0; }, 120);
  }
  // LJ-039: preserve the latest click while earlier writes settle.
  let saveQueue = Promise.resolve(), projectedSettings = null, pendingWrites = 0;
  root.addEventListener('change', async event => {
    const target = event.target;
    if (target.matches('[data-show-empty-spatial]')) {
      state.showEmptySpatial = target.checked;
      state.offset = 0;
      render(); toolbar.querySelector('[data-show-empty-spatial]')?.focus({preventScroll:true});
    }
  });
  let lastBulk=null;
  async function save(nodes, value, scope = 'branch',bulk=null) {
    if (!nodes.length) return;
    getModel();
    const prior=projectedSettings || ui.engine.normalizeSettings(ui.bridge.store.read().livingJapanSettings);
    const controls=selectionControls(nodes,scope).filter(c=>controlValue(prior,c)!==value);
    if (!controls.length) return;
    const focused=doc.activeElement?.matches(':focus-visible') && doc.activeElement;
    const origin=focused && (focused===currentSwitch ? branch : focused.closest('.lj-mat-panel,.lj-material-row'));
    const optimistic=setSelectionControls(prior,controls,value);
    projectedSettings=optimistic;pendingWrites++;busy=true;
    patchSwitchStates();
    saveQueue=saveQueue.then(async()=>{
      try {
        await ui.bridge.session.runtime.saveSettings(optimistic,controls);
        await ui.bridge.session.refresh();
        if (bulk) lastBulk=bulk.undo ? null : {owner:bulk.owner,value,ids:nodes.map(n=>n.id)};
        ui.notify((bulk?.undo?'已撤销本次批量修改 · ':value?'已开启':'已停用')+(bulk?controls.length+' 条切片':nodes.length===1 ? nodes[0].switchName || nodes[0].name : controls.length+' 项'));
      } catch (error) {
        ui.notify(error.message, 'error');
      } finally {
        busy=--pendingWrites>0;
        if(!busy)projectedSettings=null;
        patchSwitchStates();
        patchSelectionInPlace();
        if (!busy && nodes.length===1 && materialState(nodes[0],ui.engine.normalizeSettings(ui.bridge.store.read().livingJapanSettings),model,scope).own===value) {
          const id=CSS.escape(nodes[0].id);
          const changed=panel.querySelector('[data-material-toggle="'+id+'"][data-material-scope="'+scope+'"]');
          const row=list.querySelector('[data-material-node="'+id+'"]');
          showChange(changed?.closest('.lj-detail-card-head,.lj-mat-line') || row || (state.currentId===nodes[0].id ? branch : null));
          if(origin && doc.activeElement===doc.body) {
            const button=origin===branch?currentSwitch:origin===panel?changed:row?.querySelector('[data-material-toggle]');
            button?.focus({preventScroll:true});
          }
        }
        ui.reader?.render?.();
      }
    });
    return saveQueue;
  }
  async function bulkSlices(node,s,action) {
    if (busy || !s.enabled || s.blockedBy) return;
    const undo=action==='undo-slices';
    if (undo ? lastBulk?.owner!==node.id : !sliceQuery.trim())return;
    const turnOn=undo ? !lastBulk.value : action==='slices-on';
    const ids=undo ? new Set(lastBulk.ids) : new Set(Array.from(panel.querySelectorAll('[data-slice-card]:not([hidden])'),el=>el.dataset.sliceCard));
    const selected=s.slices.filter(p=>p.on!==turnOn && ids.has(undo?p.entry.id:p.fragment.id));
    if (!selected.length) {
      if(undo){lastBulk=null;paintDetail(node);}
      return;
    }
    return save(selected.map(p=>p.entry),turnOn,'body',{owner:node.id,undo});
  }
  function detailState(node) {
    const store=ui.bridge.store.read();
    const settings=projectedSettings || ui.engine.normalizeSettings(store.livingJapanSettings);
    const s=summary(node,settings,overrideMap(store));
    const categoryOwner=ownsCategorySettings(node);
    const custom=!readingOnly && categoryOwner && ui.materialEditor?.isUserCategory?.(node.categoryId);
    const canRestore=!readingOnly && !custom && Boolean(changedOwner(node,store.materialLibrary) ||
      [s.base,...s.slices].some(p=>p && (p.record || store.materialLibrary?.fragments?.[p.fragment.id])));
    return {summary:s,custom,canRestore,counts:countsFor(node)};
  }
  let detailVersion=0;
  const folded=new Set();
  let sliceQuery='', savedListTop=0;
  function filterCards(){
    const input=panel.querySelector('[data-card-search]');
    if(!input)return;
    const matches=sliceMatcher(input.value);
    const cards=[...panel.querySelectorAll('[data-slice-card]')].filter((card,i)=>{
      card.hidden=Boolean(matches && !matches(card.dataset.match,i+1));
      return !card.hidden;
    });
    const visible=cards.length;
    for(const [i,card] of cards.entries()){
      const up=card.querySelector('[data-detail-action=up]'),down=card.querySelector('[data-detail-action=down]');
      if(up)up.disabled=i===0;
      if(down)down.disabled=i===visible-1;
    }
    const output=panel.querySelector('[data-card-result]');
    output.textContent=matches?visible+' 条匹配':'';
    for (const action of ['slices-on','slices-off']) {
      const btn=panel.querySelector('[data-detail-action="'+action+'"]');
      if(!btn)continue;
      btn.hidden=!matches;
      btn.disabled=busy || !cards.some(card=>card.querySelector('[data-material-toggle]:not(:disabled)[aria-pressed="'+(action==='slices-off')+'"]'));
    }
    const fold=panel.querySelector('[data-detail-action="fold"]');
    if(!fold)return;
    fold.disabled=!visible;
    fold.textContent=panel.querySelector('[data-slice-card]:not([hidden]) .lj-mat-body:not([hidden])')?'全部收起':'全部展开';
  }
  panel.addEventListener('input',event=>{
    if(!event.target.matches('[data-card-search]'))return;
    sliceQuery=event.target.value;
    filterCards();
    // 搜索只改变当前主体显示的卡片，保留左侧搜索、排序与开关。
    const start=panel.querySelector('.lj-mat-slice-anchor');
    if(start.getBoundingClientRect().top<panel.getBoundingClientRect().top){
      panel.scrollTop+=start.getBoundingClientRect().top-panel.getBoundingClientRect().top;
    }
  });
  panel.addEventListener('keydown',event=>{
    if(!event.target.matches('[data-card-search]')||event.isComposing)return;
    if(event.key==='Escape') {
      event.stopPropagation();event.preventDefault();
      sliceQuery=event.target.value='';filterCards();
    } else if (event.key==='Enter'){
      event.preventDefault();
      const card=panel.querySelector('[data-slice-card]:not([hidden])');
      if(!card)return;
      const name=card.querySelector('.lj-mat-caption');
      if(card.querySelector('.lj-mat-body').hidden)name.click();
      pointAtCard(card.dataset.sliceCard);name.focus({preventScroll:true});
    }
  });
  function pointAtCard(id){
    if(!id)return;
    const card=panel.querySelector('[data-slice-card="'+CSS.escape(id)+'"]');
    if(!card)return;
    const input=panel.querySelector('[data-card-search]');
    if(card.hidden && input){sliceQuery=input.value='';filterCards();}
    panel.querySelector('[data-slice-focus]')?.removeAttribute('data-slice-focus');
    card.setAttribute('data-slice-focus','');
    const exact=(sliceQuery || state.query || '').trim().toUpperCase()===card.querySelector('.lj-mat-byline [data-number]')?.dataset.number;
    card.querySelector('.lj-mat-caption').scrollIntoView({block:exact?'center':'nearest',behavior:'instant'});
  }
  function displayPanel(show) {
    const wasSingle=root.classList.contains('lj-mat-single');
    if(!desktop && !wasSingle && show)savedListTop=list.scrollTop;
    if (!desktop) root.classList.toggle('lj-mat-single',show);
    panel.hidden=!desktop && !show;
    if(!desktop && !show){
      if(statusFilter.nextElementSibling!==add)statusFilter.after(add);
      if(wasSingle)list.scrollTop=savedListTop;
    }
  }
  let subpath, origin, trialDetail;
  // LJ-PILOT-TRIAL-DETAIL · 只更新当前词条的试算行，保留正文和切片的阅读位置。
  function refreshTrial(){
    if(!trialDetail)return;
    const {node,summary:s}=trialDetail;
    const row=panel.querySelector('.lj-mat-trial');
    if(!row)return;
    const status=row.querySelector('output');
    const context=row.querySelector('[data-trial-context]');
    const calendar=ui.storyCalendar;
    const trial=calendar?.material;
    const current=trial?.origin?.nodeId===node.id;
    const target=current && trial.origin.fragmentId;
    const part=target && s.slices.find(p=>p.fragment.id===target);
    const order=part?'切片 #'+(s.slices.indexOf(part)+1):'';
    const cause=!s.enabled?'本条已停用':s.blockedBy?'上级已停用':part && !part.on?'本片已停用':'';
    const packages=current && calendar.result?.packageIds;
    const hit=packages && trial.ids?.some(id=>packages.includes(id));
    const result=cause?cause+' · 不带出':!current?'':trial.error || trial.stop || (packages ? hit?'✓ 已带出':'未带出':'');
    const label=[order,current && calendar.trial && calendar.params?.text].filter(Boolean).join(' · ') ||
      (result?'':'查看试算条件与结果');
    if(context.textContent!==label)context.textContent=label;
    if(status.textContent!==result)status.textContent=result;
    row.classList.toggle('is-hit',Boolean(hit && !cause && !trial.error && !trial.stop));
  }
  function paintDetail(node,reset=false,focus='') {
    syncCalendar();
    if (ui.materialEditor?.isOpen?.()) return;
    ++detailVersion;
    subpath?.destroy();
    subpath=null;
    if (!node || node.kind==='layer') {
      trialDetail=null;
      displayPanel(false);
      panel.replaceChildren();
      return;
    }
    const top=reset?0:panel.scrollTop;
    const open=reset?[]:[...panel.querySelectorAll('[data-overview][open]')].map(d=>d.dataset.overview);
    const marked=!reset && !focus && panel.querySelector('[data-slice-focus]')?.dataset.sliceCard;
    displayPanel(true);
    const info=detailState(node);
    const places=linkedPlaces(ui.reader,bindingTargets(node,info.summary));
    if(info.custom && isSpatialLayer(node.layer))places.assigned=classifiedPlaces(ui.engine.data,[node.categoryId],visibility).size;
    const local=environment.enabled();
    panel.innerHTML=detailMarkup({node,model,...info,ui,author:!readingOnly && !local,desktop,esc,switchHTML:local?()=>'':switchHTML,places,folded,scope:local?'':scopeLabel(node,'branch'),canUndo:!local && lastBulk?.owner===node.id && !busy});
    if(local)environment.decorate(node,!readingOnly,info.summary);
    if(!local && !readingOnly && mode()==='normal' && node.layer==='TN' && isDirectory(node) && ui.chooseRegionGroup){
      const adjust=doc.createElement('button');
      adjust.className='lj-button';adjust.type='button';adjust.dataset.envFolder=node.id;adjust.textContent='调整环境';
      panel.querySelector('.lj-mat-head .lj-mat-tools')?.prepend(adjust);
    }
    if(!desktop && !add.hidden && node.parentId===state.currentId)
      panel.querySelector('.lj-mat-crumbs').append(add);
    if(desktop && mode()==='normal' && node.parentId===state.currentId && origin?.owner!==node.id)
      panel.querySelector('.lj-mat-crumbs').hidden=true;
    if(origin?.owner===node.id){
      const back=doc.createElement('button');
      back.type='button';
      back.className='lj-button lj-nav-back-accent';
      back.dataset.detailAction='return-source';
      back.textContent='← 返回'+origin.name;
      const crumbs=panel.querySelector('.lj-mat-crumbs');
      const listBack=crumbs.querySelector('[data-detail-action="back"]');
      if (listBack) listBack.replaceWith(back);
      else crumbs.prepend(back);
    }
    trialDetail={node,summary:info.summary};
    refreshTrial();
    paintMemberPaths(panel,ui);
    const venueList=panel.querySelector('.lj-mat-venue-list');
    refreshVenueLinks(panel,ui).then(()=>{
      if(!venueList?.isConnected)return;
      const names=[...venueList.querySelectorAll('.lj-mat-named [data-venue-status]')];
      const pending=names.filter(el=>el.dataset.venueStatus==='pending').length;
      for(const el of names)el.title=el.querySelector('small').textContent;
      const status=venueList.querySelector('[data-venue-summary]');
      if(status)status.textContent=pending?pending+' 个名称待关联':'';
    });
    subpath=createBreadcrumbScroll(panel.querySelector('.lj-mat-path'));
    subpath.sync(node.id);
    for(const group of panel.querySelectorAll('[data-overview]'))group.open=open.includes(group.dataset.overview);
    const search=panel.querySelector('[data-card-search]');
    if(search){search.value=sliceQuery;filterCards();}
    panel.scrollTop=top;
    if(marked)panel.querySelector('[data-slice-card="'+CSS.escape(marked)+'"]')?.setAttribute('data-slice-focus','');
    pointAtCard(focus);
  }
  const selectedNode=()=>model.nodes.get(state.highlighted);
  async function addHere(){
    const current=model.nodes.get(state.currentId),focus=selectedNode();
    if(add.hidden || add.disabled || !current || !isDirectory(current))return;
    const spatial=isSpatialLayer(current.layer);
    const child=focus?.parentId===current.id && (isDirectory(focus) ||
      spatial && focus.kind==='material-category' && model.library.categories[focus.categoryId]?.nodeRole==='place_type')?focus:null;
    const picked=await chooseCreation(add,{
      title:spatial?'新建分类或目录':'新建词条或目录',parent:current,child,
      kinds(host){
        const tag=model.library.categories[host.categoryId]?.nodeRole==='material_tag';
        const leaf=tag?['手动挂接','到需要这份街景素材的地点']:
          spatial?['可作地点分类','，符合条件时补充通用正文']:
          current.layer==='EV'?['活动正文与切片','，可设会期和节前预热']:
          ['环境正文与切片','，可按地区或激活词带出'];
        const folder=spatial?['能写泛类正文和切片','，可添加下级']:['不写正文','，统一管理下级的适用地区和开关'];
        return [{kind:'leaf',label:'独立词条',focus:leaf[0],note:leaf[1]},
          {kind:'folder',label:'目录夹',focus:folder[0],note:folder[1]}];
      }
    });
    if(picked)await edit(picked.host,{creating:true,initialKind:picked.kind});
  }
  async function restore(node,part=null) {
    const directory=isDirectory(node) && !node.spatialKind;
    const title=part?'恢复本段原文':directory?'恢复目录设置':'恢复整条';
    const message=part?'只恢复这一段原文，保留其他内容、设置和开关。':
      directory?'恢复「'+node.name+'」原有的名称、上级和地区等设置。跟随本层的词条随之更新。保留下级单设和开关状态。':
      '恢复「'+node.name+'」原有的正文、切片和设置，移除本地新增的切片'+(node.spatialKind?'及其挂接':'')+'。保留原有开关状态。';
    const answer=await ui.ask({title,message,choices:[{id:'cancel',label:'取消'},{id:'restore',label:title,primary:true}]});
    if(answer!=='restore' && answer?.id!=='restore')return false;
    const api=ui.bridge.session.runtime;
    const sources=[];
    if (part) await api.removeTextOverride(part.entry.packageId,null);
    else {
      const s=detailState(node).summary;
      const fragments=[s.base,...s.slices].filter(Boolean).map(p=>p.fragment);
      if(node.environmentSubject)for(const f of fragments)sources.push(materialPackageId(f.subjectSourceId || f.id));
      await api.restoreMaterialSubject({categoryId:node.categoryId,regionId:node.regionId,
        fragmentIds:node.spatialKind?undefined:fragments.map(f=>f.id)});
    }
    await ui.refresh();
    getModel();
    for(const id of sources){
      const subject=model.nodes.get(model.packageNodes.get(id)?.parentId);
      if(subject?.environmentSubject && subject.categoryId===node.categoryId)return subject.id;
    }
    return node.id;
  }
  async function edit(node,options={}) {
    if(readingOnly || !node || !ui.materialEditor?.open)return false;
    if (options.creating && !isDirectory(node)) return false;
    if (ui.materialEditor.isOpen?.() && !await ui.materialEditor.leave()) return false;
    ++detailVersion;
    const from=state.highlighted,top=panel.scrollTop, left=currentTop();
    const {summary,canRestore}=detailState(node);
    const blockedBy=options.creating && !summary.enabled?node.name:summary.blockedBy;
    const order=summary.slices.map(p=>p.fragment.id);
    displayPanel(true);
    const ok=await ui.materialEditor.open(panel,node,{...options,sliceQuery,blockedBy,syncCalendar,
      async onSaved(savedId) {
        getModel();
        const target=model.packageNodes.get(savedId) || model.nodes.get(savedId);
        const subject=target?.subjectSlice || target?.spatialSlice ? model.nodes.get(target.parentId) : target;
        render();
        if (!subject) return;
        const saved=detailState(subject);
        return {...subject,blockedBy:saved.summary.blockedBy,canRestore:saved.canRestore};
      },canRestore:!options.creating && canRestore,onRestore:restore,
      async onClose(savedId,lastSlice){
        getModel();
        const focus=lastSlice || options.focusSlice;
        if(options.returnToArea)return options.returnToArea(savedId,focus);
        const entry=model.packageNodes.get(savedId);
        const restored=entry?.subjectSlice?entry.parentId:savedId;
        if(savedId && (options.creating || restored!==from || !rows().some(row=>row.id===from))){
          if(await locate(savedId,{keepPlaceDraft:true})){pointAtCard(focus);return;}
        }
        state.highlighted=from;
        render();
        if(desktop)list.scrollTop=left;
        panel.scrollTop=top;
        if(focus && selectedNode()){
          const pieces=detailState(selectedNode()).summary.slices;
          const at=Math.min(order.indexOf(focus),pieces.length-1);
          const id=pieces.some(p=>p.fragment.id===focus)?focus:pieces[at]?.fragment.id;
          pointAtCard(id);
        }
      }});
    if(ok===false)paintDetail(selectedNode());
    return ok!==false;
  }
  async function read(id,focus='') {
    const node=model.nodes.get(id);
    if(!node)return false;
    if(ui.materialEditor?.isOpen?.() && !await ui.materialEditor.leave())return false;
    const ticket=++detailVersion;
    const parts=detailState(node).summary;
    const entries=[parts.base,...parts.slices].filter(Boolean);
    if(entries.some(p=>p.entry.package.sharedBodyRef && !p.original)) await ui.bridge.session.ensureBodies?.(entries.map(p=>p.entry.packageId));
    if(ticket!==detailVersion)return false;
    if(!focus && state.query) {
      const number=parseMaterialNumberQuery(state.query);
      if(number) focus=parts.slices.find(p=>p.entry.shortNumber===number)?.fragment.id;
      else if(!normalizeSearchText(node.name).includes(normalizeSearchText(state.query))) {
        const tokens=tokenizeSearchQuery(normalizeSearchText(state.query));
        focus=parts.slices.find(p=>matchesPreparedSearchFields(prepareSearchFields([p.entry.name]),tokens,prepareSearchFields([node.name])))?.fragment.id;
      }
    }
    folded.clear();
    sliceQuery='';
    // LJ-CATEGORY-FOLD · 分类超过两片先看条件，直达的那片展开。
    if(node.layer==='TN' || parts.slices.length>(isSpatialLayer(node.layer) ? 2 : 6)){
      for(const p of parts.slices)if(p.fragment.id!==focus)folded.add(p.fragment.id);
    }
    if(origin?.owner!==id)origin=null;
    state.highlighted=id;
    patchSelectionInPlace();
    paintDetail(node,true,focus);
    environment.guide(node);
    return true;
  }
  async function detailAction(target) {
    const node=selectedNode(), action=target.dataset.detailAction;
    if(!node)return;
    const card=target.closest('[data-slice-card]');
    const sliceId=card?.dataset.sliceCard;
    if(action==='fold' || action==='fold-one'){
      const affected=action==='fold-one' ? [card] : [...panel.querySelectorAll('[data-slice-card]:not([hidden])')];
      const collapse=affected.some(row=>!folded.has(row.dataset.sliceCard));
      for(const row of affected){
        if(collapse===folded.has(row.dataset.sliceCard))continue;
        if(collapse)folded.add(row.dataset.sliceCard);else folded.delete(row.dataset.sliceCard);
        row.querySelector('.lj-mat-body').hidden=collapse;
        row.querySelector('[data-detail-action="fold-one"]').setAttribute('aria-expanded',String(!collapse));
      }
      const all=panel.querySelector('[data-detail-action="fold"]');
      if(all)all.textContent=panel.querySelector('[data-slice-card]:not([hidden]) .lj-mat-body:not([hidden])')?'全部收起':'全部展开';
      return;
    }
    const {summary:s}=detailState(node);
    const i=sliceId?s.slices.findIndex(p=>p.fragment.id===sliceId):-1;
    if(action==='copy-number'){
      const number=target.dataset.number;
      try {
        await navigator.clipboard.writeText(number);
      } catch {
        const range=doc.createRange();
        range.selectNodeContents(target);
        const selection=doc.getSelection();
        selection.removeAllRanges();selection.addRange(range);
        if(!doc.execCommand?.('copy')) return ui.notify('已选中编号，可手动复制');
      }
      return ui.notify('已复制 '+number);
    }
    if(action==='source'){
      const number=node.shortNumber;
      target.disabled=true;
      try {
        await ui.bridge.sharedMaterials.chooseSource(target.dataset.target,target.dataset.key || null);
        getModel();
        const next=model.search(number)[0];
        if(next){
          state.currentId=next.parentId;
          render();
          await read(next.id);
        }else render();
        ui.notify('已更新词条来源');
      }finally{target.disabled=false;}
      return;
    }
    if(action==='manage-region')return ui.manageRegionGroup(target.dataset.regionId);
    if(action==='try'){
      await ui.tryMaterial?.({node,summary:s,piece:s.slices[i],local:environment.enabled()?environment.trial(node,s.slices[i]):null});
      refreshTrial();
      return;
    }
    if(action==='return-source'){
      const from=origin;
      origin=null;
      return restoreSnapshot(from.snapshot,{retainDetail:true});
    }
    if(action==='scope-source'){
      const owner=model.nodes.get(target.dataset.id);
      if(!owner)return;
      const from=snapshot();
      origin={owner:owner.id,snapshot:from,name:node.name};
      if(!await read(owner.id))origin=null;
      return;
    }
    if(action==='jump'){
      const dest=panel.querySelector(target.dataset.anchor==='base'?'[data-base-card]':'.lj-mat-slice-anchor');
      dest?.scrollIntoView({block:'start'});return;
    }
    if(['slices-on','slices-off','undo-slices'].includes(action))return bulkSlices(node,s,action);
    if(action==='back'){state.highlighted=null;paintDetail(null);patchSelectionInPlace();}
    if(action==='enter')await enter(target.dataset.id);
    async function viewLinks(scope){
      const previous=snapshot();
      if(!await ui.openLinkedPlaces(scope))return;
      ui.pushContextReturn?.({sourcePage:'package',activeOnPage:'region',label:'返回词条「'+node.name+'」',onReturn:async()=>{
        if(!await ui.showPage('package'))return false;
        ui.clearLinkedPlaces();
        restoreSnapshot(previous,{retainDetail:true});
        pointAtCard(sliceId);
        return true;
      }});
    }
    if(action==='places'){
      const name=node.name+(i<0?'':' · #'+(i+1)+(s.slices[i].title?' '+s.slices[i].title:''));
      return viewLinks({name,targets:bindingTargets(node,s),sliceId});
    }
    if(readingOnly)return;
    if(action==='edit-venues')return edit(node,{tab:'event'});
    if(action==='classified')return viewLinks({name:node.name,typeIds:[node.categoryId]});
    if(['edit','base','edit-slice','add-slice'].includes(action))await edit(node,{tab:action==='base'?'base':sliceId || action==='add-slice'?'slices':'settings',focusBase:action==='base',focusSlice:sliceId,addSlice:action==='add-slice'});
    if(action==='delete'){
      if(await ui.materialEditor.deleteCategory(node.categoryId,viewLinks))render();
    }
    if(action==='restore' || action==='restore-body'){
      const restored=await restore(node,action==='restore'?null:i<0?s.base:s.slices[i]);
      if(restored && (restored!==node.id || model.nodes.get(restored)?.parentId!==node.parentId))await locate(restored,{keepPlaceDraft:true});
    }
    if(action==='up'||action==='down'){
      const returnFocus=target.matches(':focus-visible');
      const ids=s.slices.map(p=>p.fragment.id);
      const visible=Array.from(panel.querySelectorAll('[data-slice-card]:not([hidden])'),card=>card.dataset.sliceCard);
      const adjacent=visible[visible.indexOf(sliceId)+(action==='up'?-1:1)];
      const dest=ids.indexOf(adjacent);
      if(i<0 || dest<0)return;
      [ids[i],ids[dest]]=[ids[dest],ids[i]];
      await ui.bridge.session.runtime.reorderMaterialSlices(node.categoryId,ids);
      await ui.refresh();
      paintDetail(selectedNode(),false,sliceId);
      const moved=panel.querySelector('[data-slice-card="'+CSS.escape(sliceId)+'"]');
      showChange(moved?.querySelector('.lj-detail-card-head'));
      if(returnFocus && moved) (moved.querySelector('[data-detail-action="'+action+'"]:enabled') || moved.querySelector('.lj-mat-caption')).focus({preventScroll:true});
    }
  }
  root.addEventListener('click', async event => {
    if(environment.enabled() && state.weatherArea.batch){
      const item=event.target.closest('[data-material-node]');
      if(item){environment.toggle(item.dataset.materialNode);return;}
    }
    const reasonBadge = event.target.closest('[data-material-reason]');
    if (reasonBadge && !reasonBadge.hidden) {
      event.preventDefault();
      event.stopPropagation();
      const node = model.nodes.get(reasonBadge.dataset.materialReason);
      if (node) {
        const status = textState(node, ui.engine.normalizeSettings(ui.bridge.store.read().livingJapanSettings));
        await ui.ask({ title: node.name, message: status.reasons.join('；') || '当前开关允许取用', choices: [{ id: 'ok', label: '知道了', primary: true }] });
      }
      return;
    }
    // LJ-TERM-ROW-HIT · 行内空白沿用名称的动作，开关、下辖、筛选仍独立。
    const target = event.target.closest('button,input[data-material-pick],[data-material-note]') ||
      event.target.closest('.lj-material-row')?.querySelector('button[data-material-read],button[data-material-pick],button[data-material-unassigned]');
    if (!target || target.disabled) return;
    try {
      if(target.dataset.envFolder){
        const folder=model.nodes.get(target.dataset.envFolder);
        const group=await ui.chooseRegionGroup('',{target:'调整环境',name:folder.name});
        if(!group)return;
        const weatherArea={...await environment.groupScope(group.id),fromFolder:true};
        return await locate('layer:TN',{weatherArea,folderId:folder.id});
      }
      if(target.dataset.env)return await environment.doAction(target);
      if(target.dataset.materialFilter)return await filterAt(target.dataset.id,target.dataset.materialFilter);
      if(target.dataset.detailAction) return await detailAction(target);
      if (target.dataset.materialUnassigned) {
        const place = independentSearch?.rows.find(row => row.id === target.dataset.materialUnassigned)?.entity;
        if (place) await ui.locateRegion(place);
      } else if (target.dataset.materialPick) {
        const id = target.dataset.materialPick;
        state.selected = state.selected.includes(id) ? state.selected.filter(value => value !== id) : [...state.selected, id];
        patchSelectionInPlace();
      }
      else if (target.dataset.materialToggle) { const node = model.nodes.get(target.dataset.materialToggle), settings = projectedSettings || ui.engine.normalizeSettings(ui.bridge.store.read().livingJapanSettings), scope = target.dataset.materialScope || 'branch'; await save([node], !materialState(node, settings, model, scope).own, scope); }
      else if(target.dataset.materialRead || target.dataset.materialNote)await read(target.dataset.materialRead || target.dataset.materialNote);
      else if (target.dataset.materialEnter) await enter(target.dataset.materialEnter,roots.contains(target));
      else if (target.dataset.materialAction) {
        const action = target.dataset.materialAction;
        if (action === 'realm-calendar' && !calendar.disabled && !calendar.hidden && !readingOnly && (!ui.reader || await ui.reader.leave())) {
          const setup=panel.querySelector('[data-material-editor] [data-me-calendar]');
          if(setup)setup.click();
          else {
            const owner=calendarOwner();
            const source=owner && owner.kind!=='layer' ? {target:isDirectory(owner)?'目录':'词条',name:owner.name} : {target:'词条'};
            if(await openRealmCalendarEditor(ui,owner?.regionId,undefined,source))render();
          }
        }
        if (action === 'receipts') { await receipts(); render(); }
        if (action === 'return-place') await ui.returnToPlace();
        if (action==='add')return await addHere();
        if (action === 'clear') { input.value = ''; queryChanged(); }
        if (action === 'clear-modified')returnSource();
        if (action === 'multi') { state.multi = !state.multi; render(); }
        if (action === 'all') { state.selected = rows().filter(node=>node.kind!=='unassigned-place').map(node => node.id); patchSelectionInPlace(); }
        if (action === 'none') { state.selected = []; patchSelectionInPlace(); }
        if (action === 'prev' || action === 'next') { if(!await allowNavigation())return; state.highlighted=null; state.offset += action === 'next' ? pageSize : -pageSize; render(); list.scrollTop = 0; }
        if (action === 'bulk-on' || action === 'bulk-off') await save(rows().filter(node=>node.kind!=='unassigned-place').filter(node => state.selected.includes(node.id)), action === 'bulk-on', 'branch');
      }
    } catch (error) { ui.notify(error.message, 'error'); }
  });
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; queryChanged(); });
  input.addEventListener('input', event => { if (!composing && !event.isComposing) queryChanged(); });
  modified?.addEventListener('change', async () => {
    closeFilter();
    await filterAt(state.currentId,modified.checked?'modified':'');
    modified.checked=mode()==='modified';
  });
  menu.addEventListener('click',event=>{
    const option=event.target.closest('[data-term-filter]');
    if(!option)return;
    closeFilter();
    if(option.getAttribute('aria-pressed')!=='true')filterAt(state.currentId,option.dataset.termFilter);
  });
  back.onclick = async () => {
    if (mode()!=='normal' || state.source) { if(await allowNavigation() && !environment.cancel())returnSource(); }
    else await enter(model.nodes.get(state.currentId).parentId);
  };
  currentSwitch.onclick = () => { const node = model.nodes.get(state.currentId); save([node], !materialState(node, projectedSettings || ui.engine.normalizeSettings(ui.bridge.store.read().livingJapanSettings), model).own); };
  async function locate(id,options) {
    getModel();
    let target = model.packageNodes.get(id) || model.nodes.get(id) || [...model.nodes.values()].find(candidate=>candidate.control?.id===id || candidate.fragmentId===id);
    if (!target && typeof id==='string' && id.startsWith('material:')) {
      const [,region,category]=id.split(':').map(decodeURIComponent);
      const requested=options?.preferredRegionId || region;
      const rows=[...model.nodes.values()].filter(n=>n.targetId===category && model.termNodes.has(n.id));
      target=rows.find(row=>row.regionId===requested) || rows.find(row=>row.regionId===MATERIAL_ANY_REGION_ID) ||
        (rows.length===1 ? rows[0] : model.nodes.get(materialCategoryNodeId(category)));
    }
    let node = target?.spatialSlice || target?.subjectSlice || target?.emptyEnvironmentEntry ? model.nodes.get(target.parentId) : target;
    if (target?.emptyEnvironmentEntry && !model.termNodes.has(node?.id)) node = model.path(node?.id || '').reverse().find(parent=>model.termNodes.has(parent.id));
    if (!node || !model.termNodes.has(node.id) || !(await ui.showPage('packages', {...options,locating:true}))) return false;
    if (options?.weatherArea) {
      const source=state.weatherArea ? state.source : snapshot();
      Object.assign(state,{currentId:options.folderId || 'layer:'+(options.weatherArea.layer || 'TN'),source,weatherArea:options.weatherArea,searchBase:null,highlighted:null,
        selected:[],query:'',offset:0,modified:false,filter:'',multi:false,drill:false});
      input.value='';
      render();
      list.scrollTop=0;
      await environment.start();
      return true;
    }
    if(environment.enabled() && node.layer==='TN' && target?.fragmentId && !options?.editing){
      await environment.trial(node).locateFragment(target.fragmentId);return true;
    }
    if (mode() !== 'normal') state.source = { ...snapshot(), mode: mode() };
    state.currentId=node.parentId || node.id;
    exitArea();
    state.drill=Boolean(state.query || state.modified || state.filter); state.highlighted=null;
    state.offset=node.parentId?Math.max(0,Math.floor(model.nodes.get(node.parentId).children.indexOf(node.id)/pageSize))*pageSize:0;
    render();
    list.querySelector('[data-material-node="'+CSS.escape(node.id)+'"]')?.scrollIntoView({block:'nearest'});
    if(node.parentId)await read(node.id,target?.fragmentId);
    if(options?.editing){
      const focusBase=Boolean(target?.fragmentId && (target.fragmentId===node.fragmentId || target.fragmentId===node.environmentSubject?.base?.id));
      return edit(node,{focusSlice:focusBase?undefined:target?.fragmentId,focusBase});
    }
    return true;
  }
  ui.showRegionGroupMaterials=async(groupId,layer,role='subject',focusId)=>{
    if(role==='environment')return locate('layer:TN',{weatherArea:await environment.groupScope(groupId,focusId)});
    const group=ui.engine.data.materialLibrary.regions[groupId];
    return group && locate('layer:'+(layer || 'TN'),{weatherArea:{groupId,layer,role,name:group.name}});
  };
  ui.manageRegionGroup=async (id,{edit=false,source}={})=>{
    if (edit) return ui.editRegionGroup(id,source);
    if(!await ui.showPage('region',{locating:true}))return false;
    if (!await ui.openRegionGroups(id)) return false;
    ui.pushContextReturn?.({sourcePage:'package',activeOnPage:'region',label:'返回词条',onReturn:()=>ui.showPage('package')});
    return true;
  };
  return {render,locate,refreshTrial};
}
