import {createSearchPageIndex} from '../src/search-page-index.js';
import { addEnvironmentTree } from './environment-material-tree.js';
import { packageDisplayName } from '../src/place-metadata.js';
import { MATERIAL_LAYER_LABELS } from '../src/material-catalog.js';
import { tnWakeMode } from '../src/tn-auto-regional.js';
import { materialFragmentHasContent, isPlaceBodyPackage, materialGroupId, materialLayerGroupId, materialCategoryNodeId, materialCategoryControls, materialRegionGroupId, materialRegionPath, categoryPath, MATERIAL_ANY_REGION_ID } from '../src/material-library.js';
import { readingData } from '../src/reading-data.js';
import { spatialPlaceTypeIndex } from '../src/spatial-place-types.js';
import { canonicalPlaceContext, placeParentContexts } from '../src/place-identities.js';
import { normalizeSearchText, tokenizeSearchQuery, prepareSearchFields, matchesPreparedSearchFields } from '../src/search-text.js';
import { unassignedPlaceLabel } from './place-heading.js';
import { fragmentConditionText } from './material-editor.js';
import { materialReceiptDialog } from './material-receipts.js';
import {openRealmCalendarEditor} from './realm-calendar-editor.js';
import { renderDrillButton, drillSlotKindForCounts } from './drill-button.js';
import { interfaceMode } from './interface-mode.js';

// LJ-EXT-MATERIALS
const layerNames = { TN: '时间与自然', EX: '外部地域', IN: '内部场所', EV: '明确场景' };
const materialTabGroups = [['TN', 'EV'], ['IN', 'EX']];
const isSpatialLayer = layer => layer === 'IN' || layer === 'EX';
const nameFields = row => {
  if (!row) return [];
  if (row.nameSurfaceVersion === 1) return [row.name, row.label, row.displayName, ...(row.searchAliases || [])].filter(Boolean);
  return [row.name, row.label, row.displayName, row.shortName, row.activationName,
    ...(row.fullNames || []), ...(row.aliases || []), ...(row.searchAliases || []), ...(row.chainSearchOnlyNames || [])].filter(Boolean);
};

export function buildMaterialsModel(engine, { readingOnly = false, showEmptySpatial = false } = {}) {
  const data = engine.data;
  const nodes = new Map(), packageNodes = new Map();
  const library = data.materialLibrary;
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
  const roots = materialTabGroups.flat().filter(layer => data.layerOrder.includes(layer)).map(layer => register({ id: 'layer:' + layer, name: layer === 'TN' ? '天气与环境' : MATERIAL_LAYER_LABELS[layer], layer, kind: 'layer', type: '词条通道', parentId: null, children: [], control: { kind: 'group', id: materialLayerGroupId(layer) }, terms: [layerNames[layer], MATERIAL_LAYER_LABELS[layer]] }));
  if (library) {
    const spatial = spatialPlaceTypeIndex(library.categories);
    addEnvironmentTree(data,nodes,packageNodes,readingOnly);
    for (const category of Object.values(library.categories).filter(category => isSpatialLayer(category.layer))) {
      const spatialKind = spatial.byId.get(category.id)?.spatialKind || 'material_tag';
      register({ id:materialCategoryNodeId(category.id), name:category.name, layer:category.layer, categoryId:category.id, regionId:'', kind:'material-category', spatialKind, type:'分类词条', parentId:category.parentId ? materialCategoryNodeId(category.parentId) : 'layer:'+category.layer, children:[], control:{kind:'group',id:materialGroupId(category.id)}, terms:nameFields(category) });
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
      if (!isSpatialLayer(category?.layer)) {
        if (!packageNodes.has(item.id) && category) {
          const root = categoryPath(library,category.id)[0];
          const regionId = category.layer === 'TN' ? fragment.regionId : '';
          const parentId = [materialCategoryNodeId(category.id,regionId),materialCategoryNodeId(root.id,regionId),materialCategoryNodeId(root.id)].find(id=>nodes.has(id));
          const empty = register({id:'package:'+item.id,kind:'package',layer:category.layer,name:fragment.title || category.name,
            type:'词条片段',categoryId:category.id,regionId:fragment.regionId,packageId:item.id,package:item,fragmentId:fragment.id,
            emptyEnvironmentEntry:true,parentId,children:[],control:{kind:'package',id:item.id},terms:[category.name]});
          packageNodes.set(item.id,empty);
        }
        continue;
      }
      if (fragment.ownBody) {
        const node = nodes.get(materialCategoryNodeId(fragment.categoryId, category?.layer === 'TN' ? fragment.regionId : ''));
        if (node) {
          Object.assign(node, { packageId: item.id, package: item, fragmentId: fragment.id, bodyRegionId: fragment.regionId });
          packageNodes.set(item.id, node);
        }
        continue;
      }
      const node = register({ id: 'package:' + item.id, name: fragment.title, layer: item.layer, kind: 'package', type: '词条片段', parentId: materialCategoryNodeId(fragment.categoryId, category?.layer === 'TN' ? fragment.regionId : ''), children: [], packageId: item.id, package: item, fragmentId: fragment.id, categoryId: fragment.categoryId, regionId: fragment.regionId, control: { kind: 'package', id: item.id }, terms: [fragment.title, ...nameFields(fragment), ...nameFields(category)], contextTerms: materialRegionPath(library, fragment.regionId).flatMap(nameFields) });
      packageNodes.set(item.id, node);
      if (category?.layer === 'IN' || category?.layer === 'EX') {
        const owner = nodes.get(node.parentId);
        (owner.sliceIds ||= []).push(node.id);
        node.spatialSlice = true;
      }
      continue;
    }
    const group = controls.get(item.uiGroupId);
    let parentId = item.administrativeControlGroupIds?.length ? 'admin:' + item.administrativeControlGroupIds.at(-1) : item.legacyMaterialRegionId && nodes.has('material-region:' + item.legacyMaterialRegionId) ? 'material-region:' + item.legacyMaterialRegionId : 'layer:' + item.layer;
    if (!nodes.has(parentId)) parentId = 'layer:' + item.layer;
    if (group?.mode !== 'singleton') {
      const viewId = 'group:' + item.layer + ':' + parentId + ':' + item.uiGroupId;
      if (!nodes.has(viewId)) register({ id: viewId, name: data.placeMetadata?.groupNames?.[item.uiGroupId] || group?.label || item.parentGroup || item.uiGroupId, layer: item.layer, kind: 'group', type: '词条组', parentId, children: [], control: { kind: 'group', id: item.uiGroupId }, terms: [group?.label || item.parentGroup || item.uiGroupId, data.placeMetadata?.groupNames?.[item.uiGroupId]] });
      parentId = viewId;
    }
    const presentation = engine.getPlacePresentation(item);
    const place = places.get(item.placeId), canonical = canonicalPlaceContext(item.canonicalPlaceId || item.placeId, data);
    const node = register({ id: 'package:' + item.id, name: packageDisplayName(item, data), layer: item.layer, kind: 'package', type: (presentation.typeLabels || []).join('／') || (item.placeKind === 'station' ? '站点正文' : '正文'), parentId, children: [], packageId: item.id, package: item, control: { kind: 'package', id: item.id }, terms: [...nameFields(item), packageDisplayName(item, data), ...(item.fullTriggers || []), ...(item.aliasTriggers || []), ...nameFields(place), ...nameFields(canonical), ...(presentation.searchTerms || []), ...((data.placeNameAliases?.objects || {})[item.sourceObjectId] || [])], contextTerms: [...parentNames(place), ...parentNames(canonical)] });
    packageNodes.set(item.id, node);
  }
  for (const node of nodes.values()) {
    node.canOwnBody = Boolean(node.packageId || node.bodyControls?.length);
    node.bodyControl = node.packageId ? { kind: 'package', id: node.packageId } : null;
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
    if (['layer', 'material-region', 'material-category', 'material-subject'].includes(node.kind) || (node.package && !isPlaceBodyPackage(node.package))) {
      for (const parent of path(node.id)) termNodes.add(parent.id);
    }
  }
  for (const node of nodes.values()) {
    if (node.parentId && termNodes.has(node.id)) nodes.get(node.parentId)?.children.push(node.id);
  }
  if (library) {
    const order = new Map([MATERIAL_ANY_REGION_ID,...Object.keys(library.regions)].map((id,i)=>[id,i]));
    for(const node of nodes.values()) if(node.layer === 'TN' && node.children.length > 1) {
      node.children.sort((a,b)=>{
        const left=nodes.get(a),right=nodes.get(b);
        if (left.kind === 'material-region' && right.kind === 'material-region') return order.get(left.regionId)-order.get(right.regionId);
        return Number(right.kind === 'material-region')-Number(left.kind === 'material-region');
      });
    }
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
  const searchDocuments = () => [...nodes.values()].filter(node => termNodes.has(node.id)).map(node => ({ node, fields: prepareSearchFields([node.name, ...node.terms, node.type, ...(node.sliceIds || []).map(id => nodes.get(id).name)]),
    context: prepareSearchFields([...(node.contextTerms || []), ...path(node.id).slice(0, -1).flatMap(parent => [parent.name, ...parent.terms])]) }));
  let queryKey = '', result = [], candidates;
  const model = { roots, nodes, packageNodes, termNodes, path, library, search(query) {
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
  const path = category ? categorySteps(model.library,category,node.regionId) : model.path(node.id);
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

function categorySteps(library,category,regionId) {
  const path=[groupStep(materialLayerGroupId(category.layer),MATERIAL_LAYER_LABELS[category.layer])];
  const chain=categoryPath(library,category.id);
  const names=new Map(chain.map(c=>[materialGroupId(c.id),category.layer==='TN' ? c.name+(library.isolatedBoard ? '（全域）' : '（全国）') : c.name]));
  if(category.layer==='TN' && regionId) {
    for(const region of materialRegionPath(library,regionId)) {
      names.set(materialRegionGroupId(region.id),region.name);
      for(const c of chain) names.set(materialGroupId(c.id,region.id),region.name+' · '+c.name);
    }
  }
  for(const id of materialCategoryControls(library,category,regionId,chain)) path.push(groupStep(id,names.get(id) || category.name));
  return path;
}
export function categoryBranchState(library,category,regionId,settings) {
  const path=categorySteps(library,category,regionId);
  const node={...path.at(-1),layer:category.layer};
  return stateAlongPath(node,settings,path,'branch');
}
export function fragmentBodyState(library,fragment,item,settings) {
  const category=library.categories[fragment.categoryId];
  const path=categorySteps(library,category,category.layer==='TN'?fragment.regionId:'');
  const node=fragment.ownBody ? {...path.at(-1),kind:'material-category',name:category.name} :
    {kind:'package',name:fragment.title,control:{kind:'package',id:item.id}};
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
    if (branch && !controlValue(settings, branch)) reasons.push(part.name + '全组已暂停');
  }
  if ((scope === 'body' || node.kind === 'package') && (node.packageId || node.bodyControls?.length) && !bodyOn) reasons.push(node.name + '本篇正文已关闭');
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
  placeReturn.innerHTML = '<button type="button" class="lj-nav-back-accent" data-material-action="return-place">← 返回地点编辑</button><span>词条正文单独保存；点位草稿已保留。</span>';
  const roots = select(desktop ? 'pkg10Roots' : 'packageRoots');
  const crumbs = select(desktop ? 'pkg10Crumbs' : 'packageCrumbs');
  const currentSwitch = select(desktop ? 'pkg10CurrentSwitch' : 'packageCurrentSwitch');
  const effective = select(desktop ? 'pkg10Effective' : 'packageEffective');
  const sibling = select(desktop ? 'pkg10SiblingSelect' : 'packageSibling');
  const back = select(desktop ? 'pkg10Back' : 'packageBack');
  const modified = select(desktop ? 'pkg10ModifiedOnly' : 'packageModifiedOnly');
  crumbs.hidden = true; crumbs.innerHTML = '';
  if (!desktop) {
    const previousRow = back.closest('.rowline'), navigation = sibling.closest('.rowline');
    if (navigation) {
      if (previousRow !== navigation) { navigation.prepend(back); previousRow?.remove(); }
      navigation.classList.add('lj-material-navigation');
      const branch = doc.createElement('span');
      branch.className = 'lj-material-current-branch';
      branch.textContent = '全组';
      currentSwitch.before(branch);
      branch.append(currentSwitch);
    }
  }
  const state = ui.state.materials ||= { currentId: 'layer:TN', query: '', offset: 0, multi: false, selected: [], modified: false, drill: false, source: null, searchBase: null, highlighted: null };
  let model, modelData, readingOnly, showEmptySpatial, busy = false, composing = false, paintTimer = null, focusRequest = 0;
  let independentSearch = null;
  const independentScope = 'materials-unassigned';
  function cancelPendingPaint() { clearTimeout(paintTimer); paintTimer = null; }
  window.addEventListener('pagehide', cancelPendingPaint, { once: true });
  const pageSize = desktop ? 48 : 24;
  if (!select('ljMaterialsStyle')) { const style = doc.createElement('link'); style.id = 'ljMaterialsStyle'; style.rel = 'stylesheet'; style.href = new URL('./materials.css', import.meta.url).href; doc.head.append(style); }
  const searchBar = doc.createElement('div'); searchBar.className = desktop ? 'pkg10-searchfield lj-material-search' : 'mv-search lj-material-search';
  searchBar.innerHTML = '<span aria-hidden="true">⌕</span><input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="search" aria-label="搜索词条名称或类型" placeholder="搜索词条或未分区地点"><button type="button" data-clear-ready="true" data-material-action="clear" aria-label="退出词条搜索">×</button>';
  const head = desktop ? root.querySelector('.loc10-pagehead') : roots;
  if (desktop) head?.insertBefore(searchBar, head.lastElementChild);
  else {
    const searchRow = doc.createElement('div'); searchRow.className = 'lj-material-searchrow';
    searchRow.append(searchBar);
    const filter = modified?.closest('label'); if (filter) searchRow.append(filter);
    head?.after(searchRow);
  }
  const input = searchBar.querySelector('input'); input.value = state.query;
  const toolbar = doc.createElement('div'); toolbar.className = 'lj-selectbar lj-material-tools';
  list.before(toolbar);
  const footer = doc.createElement('div'); footer.className = 'lj-selectbar lj-material-pages'; list.after(footer);
  if (desktop) {
    const workspace = doc.createElement('div'); workspace.className = 'pkg10-workspace lj-live-materials';
    const manager = doc.createElement('section'); manager.className = 'pkg10-manager';
    const context = root.querySelector('.pkg10-context'); context.classList.add('lj-material-identity');
    const dock = doc.createElement('section'); dock.id = 'ljPackageTextDock'; dock.className = 'pkg10-textdock';
    dock.setAttribute('aria-label', '词条正文读写');
    dock.innerHTML = '<div class="pkg10-reader-empty"><strong></strong><p></p></div>';
    const table = list.closest('.pkg10-table');
    context.before(workspace); manager.append(context, toolbar, list, footer); workspace.append(manager, dock); table?.remove();
  }
  if (modified) modified.checked = state.modified;
  const dockHint = select('ljPackageTextDock')?.querySelector('.pkg10-reader-empty');
  function updateDockHint(node) {
    if (!dockHint) return;
    const directory = node && ((!node.packageId && !node.environmentSubject) || readingOnly && node.spatialKind && !node.hasDirectProse);
    dockHint.querySelector('strong').textContent = directory ? node.name : '点击左侧词条阅读正文';
    dockHint.querySelector('p').textContent = directory
      ? (node.spatialKind ? '此分类尚未填写通用正文。' : '此目录没有独立正文。')
      : '行尾直接控制「全组」与「本篇」开关；点右侧的数字按钮可进入子项。';
  }
  function getModel() {
    const simple = interfaceMode(ui) === 'simple';
    const revealEmpty = simple && Boolean(state.showEmptySpatial);
    if (modelData !== ui.engine.data || readingOnly !== simple || showEmptySpatial !== revealEmpty) {
      modelData = ui.engine.data; readingOnly = simple; showEmptySpatial = revealEmpty;
      model = buildMaterialsModel(ui.engine, { readingOnly, showEmptySpatial });
    }
    if (!model.termNodes.has(state.currentId)) state.currentId = model.path(state.currentId).reverse().find(node => model.termNodes.has(node.id))?.id || model.roots[0].id;
    return model;
  }
  function mode() { return state.drill ? 'normal' : state.query ? 'search' : state.modified ? 'modified' : 'normal'; }
  function snapshot() { return { currentId: state.currentId, offset: state.offset, modified: state.modified, highlighted: state.highlighted, drill: state.drill, source: state.source, scrollTop: list.scrollTop }; }
  function overrideMap(snapshot) { return ui.engine.normalizeTextOverrides((snapshot || ui.bridge.store.read()).livingJapanTextOverrides).records || {}; }
  function savedPackages() { return new Set(Object.values(overrideMap()).map(record => record.packageId)); }
  function updateIndependentSearch() {
    const catalog = ui.bridge.catalog;
    const query = mode() === 'search' && !state.multi && catalog?.unassignedId ? state.query : '';
    const revision = catalog?.rankingRevision?.();
    if (independentSearch?.query === query && independentSearch.revision === revision) return;
    if (!query) {
      if (independentSearch) void catalog.cancelSearch?.(independentScope);
      independentSearch = null;
      return;
    }
    const request = independentSearch = {query, revision, rows:[]};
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
      directoryId:catalog.unassignedId, requestScope:independentScope, pageSize,
      onUpdate(event) {
        if (!isCurrent()) return;
        if (event.type === 'complete') void receive(event.result).catch(reportError);
        if (event.type === 'error') reportError(new Error(event.result.message));
      },
    })).catch(reportError);
  }

  function rows(saved, personalFragments, snapshot) {
    const currentMode = mode();
    if (currentMode === 'search') {
      const places = !state.multi && independentSearch?.query === state.query ? independentSearch.rows : [];
      return [...places, ...model.search(state.query)];
    }
    if (currentMode === 'modified') {
      saved ??= savedPackages();
      personalFragments ??= ui.bridge.store.read().materialLibrary?.fragments || {};
      const subjects = new Set();
      for (const node of model.packageNodes.values()) {
        if (!saved.has(node.packageId) && !personalFragment(node, personalFragments)) continue;
        const subject = node.spatialSlice || node.subjectSlice ? model.nodes.get(node.parentId) : node;
        if (model.termNodes.has(subject.id) || !readingOnly && node.emptyEnvironmentEntry) subjects.add(subject);
      }
      const changedCategories = (snapshot || ui.bridge.store.read()).materialLibrary?.categories || {};
      for (const node of model.nodes.values()) if (node.environmentSubject && node.layer === 'TN' && Object.hasOwn(changedCategories[node.categoryId]?.regionWakeModes || {},node.regionId)) subjects.add(node);
      return [...subjects];
    }
    const children = model.nodes.get(state.currentId).children.map(id => model.nodes.get(id));
    if (!children.some(node => node.kind === 'material-region')) return children;
    return [...children.filter(node => node.kind === 'material-region'), ...children.filter(node => node.kind !== 'material-region')];
  }
  const button = (text, action, attributes = '') => {
    let cls = 'lj-button', rest = String(attributes || '');
    rest = rest.replace(/\bclass="([^"]*)"/g, (_, c) => { cls += ' ' + c; return ''; }).trim();
    return `<button type="button" class="${cls.trim()}" data-material-action="${action}"${rest ? ' ' + rest : ''}>${text}</button>`;
  };
  const scopeLabel = (node,scope) => scope === 'national' ? (model.library?.isolatedBoard ? '全域' : '全国') : scope === 'body' ? '本篇' : node.environmentSubject ? (node.regionId===MATERIAL_ANY_REGION_ID ? '通用' : '本地') : '全组';
  const switchHTML = (node, on, scope) => `<button type="button" class="${desktop ? 'pkg10-switch' : 'switch'} ${on ? 'on' : ''}" data-material-toggle="${esc(node.id)}" data-material-scope="${scope}" aria-pressed="${on}" aria-label="${esc(node.name)}${scopeLabel(node,scope)}开关"></button>`;
  let stickyViewKey = '';
  const stickyBranchIds = new Set();
  function syncStickyKey() {
    const key = `${state.currentId}|${mode()}|${state.query}|${state.offset}`;
    if (key !== stickyViewKey) { stickyViewKey = key; stickyBranchIds.clear(); }
  }
  const showBranch = (node, settings) => {
    if (!node.branchControl) return false;
    if (node.children.length || node.sliceIds?.length || !node.canOwnBody || stickyBranchIds.has(node.id)) return true;
    if (!controlValue(settings, node.branchControl)) { stickyBranchIds.add(node.id); return true; }
    return false;
  };
  const textState = (node, settings) => materialState(node, settings, model, node.canOwnBody ? 'body' : 'branch');
  function pauseLabel(node, status) {
    if (status.effective) return '';
    if (node.canOwnBody && !status.bodyOn) return '本篇关';
    if (node.branchControl && !status.branchOn) return '全组暂停';
    return '上级暂停';
  }
  function rowStateClasses(node, control) {
    const ownActive = node.canOwnBody ? control.bodyOn : control.branchOn;
    const classes = [];
    if (!control.effective) classes.push('inherited');
    if (!control.effective && ownActive) classes.push('is-upstream-paused');
    if (!ownActive) classes.push('is-own-off');
    return classes;
  }
  if (effective) effective.classList.add('lj-effective-pill');
  function syncEffectiveBadge(current, status, currentMode) {
    if (!effective) return;
    if (currentMode === 'search') {
      effective.textContent = '全库跨地域检索';
      effective.title = '';
      effective.classList.remove('is-ok', 'is-paused');
      delete effective.dataset.materialReason;
      effective.removeAttribute('role');
      effective.removeAttribute('tabindex');
      return;
    }
    const label = !status.branchOn ? '⏸ 全组暂停' : status.effective ? '✓ 允许取用' : current.canOwnBody && !status.bodyOn ? '⏸ 本篇已关' : '⏸ 上级暂停';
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
    const regionId = node.regionId || node.bodyRegionId || model.path(node.id).find(p => p.kind === 'material-region')?.regionId || '';
    if (!regionId) return node.layer === 'TN' ? '' : '';
    if (regionId === MATERIAL_ANY_REGION_ID) return node.layer === 'TN' || node.showEventRegion ? '通用·不限地域' : '';
    return library.regions?.[regionId]?.name || regionId;
  }

  function hasOwnNodeProse(node, saved, records) {
    if (!node?.canOwnBody || !node.package) return false;
    if (node.package.materialFragmentId && !saved.has(node.packageId)) return Boolean(node.package.hasBody || node.package.sharedBodyRef?.hasText || String(node.package.body || '').trim());
    if (!saved.has(node.packageId) && (node.package.sharedBodyRef?.hasText || node.package.hasBody || String(node.package.body || '').trim())) return true;
    for (const v of ui.engine.editableVariantsForPackage(node.packageId)) {
      const ov = records[v.slotKey]?.body;
      if (String(ov ?? v.body ?? '').trim() || (ov === undefined && v.hasText)) return true;
    }
    return false;
  }

  // LJ-R20-MATERIAL-ROWS: include personal additions and cleared text in the group count.
  // LJ-R23-CLOSED-COUNTS: count only readable bodies inside the visible region and branch.
  function branchCounts(node, settings, saved, records) {
    let total=0, closed=0;
    const pending=[node], seen=new Set();
    while(pending.length) {
      const current=pending.pop();
      if(!current || seen.has(current.id)) continue;
      seen.add(current.id);
      if(hasOwnNodeProse(current,saved,records)) {
        total++;
        const pkg=current.package;
        if(settings.layers?.[pkg.layer]===false || settings.packages?.[pkg.id]===false ||
            settings.groups?.[materialLayerGroupId(pkg.layer)]===false ||
            pkg.controlGroupIds?.some(id=>settings.groups?.[id]===false)) closed++;
      }
      for(const id of current.children) pending.push(model.nodes.get(id));
      for(const id of current.sliceIds || []) pending.push(model.nodes.get(id));
    }
    return {total,closed};
  }

  function countHtml(node, counts) {
    const showTotal = node.children.length || node.kind==='material-category';
    const label=showTotal && counts.total ? '共含 '+counts.total+' 段正文' : '';
    const off=counts.closed ? (showTotal ? ' · ['+counts.closed+' 关闭]' : '[已关闭]') : '';
    return '<span class="lj-material-counts"><span class="lj-material-branch-count">'+label+'</span><span class="lj-material-closed-count">'+off+'</span></span>';
  }

  // LJ-R46-PERSONAL-FRAGMENT: migrated and newly written fragments belong to their personal file.
  function personalFragment(node, fragments) {
    return Boolean(node.package?.userSlotId || node.fragmentId && Object.hasOwn(fragments,node.fragmentId));
  }
  function nodeProseBadge(node, ownProse, saved, records, fragments) {
    if (!node.canOwnBody || !node.package) return '';
    if (!ownProse) {
      if (node.children.length || (node.kind === 'material-category' && !saved.has(node.packageId))) return '';
      return '<span class="lj-material-prose-tag is-empty" data-prose-src="empty">空 · 0字</span>';
    }
    const variants = ui.engine.editableVariantsForPackage(node.packageId);
    let maxLen = 0;
    for (const v of variants) {
      const text = records[v.slotKey]?.body ?? v.body;
      maxLen = Math.max(maxLen, Array.from(String(text ?? '').trim()).length);
    }
    const hasOverride = saved.has(node.packageId);
    const personal = personalFragment(node,fragments);
    const hasShared = Boolean(node.package.sharedBodyRef?.hasText);
    if (node.spatialKind === 'folder') {
      const count = maxLen || Array.from(String(node.package.body || '').trim()).length || node.package.sharedBodyRef?.charCount;
      return `<span class="lj-material-prose-tag" data-fallback-body="${esc(node.packageId)}"${count ? '' : ' data-await-count'}>[${count ? '泛类兜底·'+count+'字' : '泛类兜底'}]</span>`;
    }
    const src = hasOverride ? '修改稿' : personal ? '个人' : hasShared ? '收稿' : '内置';
    const srcKind = hasOverride ? 'override' : personal ? 'personal' : hasShared ? 'shared' : 'builtin';
    const seal = !node.spatialKind && (hasOverride || personal) ? '<span class="lj-row-badge is-draft lj-material-seal" title="' + (hasOverride ? '已覆写原厂正文' : '个人自建词条') + '">改</span>' : '';
    if (!hasOverride && !maxLen) maxLen = Array.from(String(node.package.body ?? '').trim()).length;
    if (maxLen) return seal + '<span class="lj-material-prose-tag" data-prose-src="' + srcKind + '">' + src + ' · ' + maxLen + '字</span>';
    // LJ-SHARED-BODY-COUNT-20261129: a known body can still be waiting for its first read.
    if (hasShared && !hasOverride) {
      const count = node.package.sharedBodyRef.charCount;
      const size = Number.isSafeInteger(count) && count > 0 ? count + '字' : '有正文';
      return `${seal}<span class="lj-material-prose-tag" data-prose-src="${srcKind}">${esc(src)} · ${size}</span>`;
    }
    return `${seal}<span class="lj-material-prose-tag" data-prose-src="${srcKind}">${esc(src)}</span>`;
  }

  // LJ-MATERIAL-ROW-FOCUS: names select the item; only the count button enters its children.
  function rowHTML(node, settings, saved, records, personalFragments = {}, drillSlotKind = '') {
    const ownProse = hasOwnNodeProse(node, saved, records);
    const emptyUntouchedCategory = node.kind === 'material-category' && !ownProse && !saved.has(node.packageId);
    const showOwnBodyControls = node.environmentSubject || (node.canOwnBody && !emptyUntouchedCategory && (ownProse || !node.children.length));
    const control = textState(node, settings), currentMode = mode(), multi = state.multi && currentMode === 'search', pick = multi && showOwnBodyControls, selected = state.selected.includes(node.id);
    const ancestry = currentMode === 'normal' ? '' : model.path(node.id).slice(0, -1).filter(p => p.kind !== 'material-region').map(part => part.name).join(' › ');
    const library = ui.engine.data.materialLibrary;
    const fragment = node.fragmentId && library?.fragments[node.fragmentId];
    const subjectFragments = node.environmentSubject ? node.sliceIds.map(id=>library.fragments[model.nodes.get(id).fragmentId]) : [];
    const conditions = subjectFragments.length && node.layer === 'EV' ? subjectFragments : fragment ? [fragment] : [];
    const condition = [...new Set(conditions.map(entry=>fragmentConditionText(library,entry,{compact:true,listSummary:node.layer==='EV',data:ui.engine.data})).filter(Boolean))].join(' ／ ');
    const details = [node.spatialKind ? '' : node.type, ancestry].filter(Boolean).join(' · ');
    const branchCount = countHtml(node,branchCounts(node,settings,saved,records));
    const spatialCategory = Boolean(node.spatialKind);
    const conditionHTML = !spatialCategory && condition ? `<span class="lj-material-list-condition">${esc(condition)}</span>` : '';
    const canReadRow = node.environmentSubject || (spatialCategory
      ? (node.packageId || node.sliceIds?.length) && (!readingOnly || node.hasDirectProse)
      : node.packageId && (desktop || ownProse || node.kind !== 'material-category'));
    const action = pick ? 'data-material-pick' : canReadRow ? 'data-material-read' : 'data-material-focus';
    const pickHTML = pick ? `<input class="lj-material-pick" type="checkbox" data-material-pick="${esc(node.id)}" ${selected ? 'checked' : ''} aria-label="选择${esc(node.name)}本篇正文">` : '';
    const regionLabel = currentMode === 'search' || node.showEventRegion ? nodeRegionBadge(node) : '';
    const regionPill = regionLabel ? `<span class="lj-material-region-pill">${esc(regionLabel)}</span>` : '';
    const wake = node.layer === 'TN' && node.environmentSubject ? tnWakeMode(library.categories[node.categoryId],node.regionId,materialRegionPath(library,node.regionId).map(region=>region.id)) : null;
    const wakeNames = {auto_regional:'随地区时令',keyword_or_bound:'提词／关联唤醒'};
    const wakeTag = wake && readingOnly ? '<span class="lj-material-prose-tag">'+wakeNames[wake]+'</span>' : '';
    const wakePicker = wake && !readingOnly && !multi ? `<select class="lj-material-wake" data-tn-wake="${esc(node.id)}" aria-label="${esc(node.name)}的唤醒方式">${Object.entries(wakeNames).map(([value,label])=>`<option value="${value}" ${wake===value ? 'selected' : ''}>${label}</option>`).join('')}</select>` : '';
    let badge = nodeProseBadge(node,ownProse,saved,records,personalFragments);
    if (node.environmentSubject) {
      const pieces = node.sliceIds.map(id=>model.nodes.get(id));
      if (pieces.length === 1) badge = nodeProseBadge(pieces[0],true,saved,records,personalFragments);
      else {
        const edited = pieces.some(piece=>saved.has(piece.packageId));
        const personal = pieces.some(piece=>personalFragment(piece,personalFragments));
        if (edited || personal) badge = `<span class="lj-material-prose-tag" data-prose-src="${edited ? 'override':'personal'}">${edited ? '修改稿':'个人'}</span>`;
      }
    }
    const prosePill = wakeTag + badge;
    const pLabel = pauseLabel(node, control);
    const inlinePause = spatialCategory ? '' : `<span class="lj-material-paused lj-paused-badge" data-material-reason="${esc(node.id)}" title="${esc(control.reasons.join('；'))}" ${control.effective ? 'hidden' : ''}>${esc(pLabel)}</span>`;

    const hasBranch = !node.environmentSubject && node.branchControl && (node.children.length || node.sliceIds?.length);
    const branchSwitch = hasBranch ? `<span class="lj-material-switch-cell" data-switch-cell="branch"><span>全组</span>${multi ? `<small data-multi-branch>${control.branchOn ? '开' : '关'}</small>` : switchHTML(node, control.branchOn, 'branch')}</span>` : '';
    const bodySwitch = showOwnBodyControls ? `<span class="lj-material-switch-cell" data-switch-cell="body"><span>本篇</span>${multi ? `<small data-multi-body>${control.bodyOn ? '开' : '关'}</small>` : switchHTML(node, control.bodyOn, 'body')}</span>` : '';
    const localWeather = node.environmentSubject && node.layer === 'TN' && !multi;
    const weatherSwitches = localWeather ? ['national','branch'].map(scope=>
      `<span class="lj-material-switch-cell"><span>${scopeLabel(node,scope)}</span>${switchHTML(node,materialState(node,settings,model,scope).own,scope)}</span>`).join('') : '';
    const switchItems = weatherSwitches || branchSwitch + bodySwitch;
    const switches = switchItems ? `<div class="lj-material-switch-stack">${switchItems}</div>` : '';
    const drillPill = renderDrillButton(node.children.length, `data-material-enter="${esc(node.id)}"`)
      || (drillSlotKind ? `<span class="lj-drill-slot-spacer${drillSlotKind === 'wide' ? ' is-wide' : ''}" aria-hidden="true"></span>` : '');
    let edit='';
    if (!readingOnly && !multi) {
      if (spatialCategory) edit=button('编辑','edit-spatial',`data-category-id="${esc(node.categoryId)}" aria-label="编辑${esc(node.name)}"`);
      else if (node.environmentSubject || node.kind==='material-category' && ['TN','EV'].includes(node.layer))
        edit=button('编辑','edit-environment',`data-material-id="${esc(node.id)}" aria-label="编辑${esc(node.name)}"`);
    }
    const actionsHTML = `<div class="lj-material-actions">${wakePicker}${edit}${switches}${drillPill}</div>`;
    const folder = node.kind === 'material-region' || node.kind === 'material-category' && !node.spatialKind || node.spatialKind === 'folder' ? '<span class="lj-material-folder" aria-hidden="true"></span>' : '';
    const titleInner = `<span class="lj-material-title-line">${folder}<span class="${desktop ? 'pkg10-name' : 'lj-name'}">${esc(node.name)}</span>${regionPill}${prosePill}</span><span class="lj-meta"><span class="lj-meta-text">${esc(details)}</span>${branchCount}${inlinePause}</span>${conditionHTML}`;
    const stateCls = rowStateClasses(node, control).join(' ');

    if (desktop) {
      return `<article class="pkg10-row lj-material-row ${stateCls} ${selected || state.highlighted === node.id ? 'selected' : ''}" data-material-node="${esc(node.id)}"><div class="pkg10-namecell">${pickHTML}<button type="button" class="pkg10-open" ${action}="${esc(node.id)}">${titleInner}</button></div>${actionsHTML}</article>`;
    }
    return `<article class="lj-row lj-material-row ${stateCls} ${selected || state.highlighted === node.id ? 'selected' : ''}" data-material-node="${esc(node.id)}">${pickHTML}<div class="lj-material-name"><button type="button" class="lj-namebutton" ${action}="${esc(node.id)}">${titleInner}</button></div>${actionsHTML}</article>`;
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

  function patchSwitchStates(settings) {
    getModel();
    const current = model.nodes.get(state.currentId), currentMode = mode();
    const allRows = rows();
    roots.querySelectorAll('[data-material-enter]').forEach(btn => {
      const rNode = model.nodes.get(btn.dataset.materialEnter);
      if (rNode) btn.classList.toggle('enabled', materialState(rNode, settings, model).branchOn);
    });
    const status = textState(current, settings);
    currentSwitch.classList.toggle('on', status.branchOn);
    currentSwitch.setAttribute('aria-pressed', String(status.branchOn));
    syncEffectiveBadge(current, status, currentMode);
    const curBodyBtn = toolbar.querySelector('.lj-material-currentbody [data-material-toggle]');
    if (curBodyBtn) {
      curBodyBtn.classList.toggle('on', status.bodyOn);
      curBodyBtn.setAttribute('aria-pressed', String(status.bodyOn));
    }
    const records=overrideMap(), saved=new Set(Object.values(records).map(row=>row.packageId));
    list.querySelectorAll('[data-material-node]').forEach(rowEl => {
      const node = model.nodes.get(rowEl.dataset.materialNode);
      if (!node) return;
      const control = textState(node, settings);
      const counter=rowEl.querySelector('.lj-material-counts');
      if(counter) counter.outerHTML=countHtml(node,branchCounts(node,settings,saved,records));
      const ownActive = node.canOwnBody ? control.bodyOn : control.branchOn;
      rowEl.classList.toggle('inherited', !control.effective);
      rowEl.classList.toggle('is-upstream-paused', !control.effective && ownActive);
      rowEl.classList.toggle('is-own-off', !ownActive);
      rowEl.querySelectorAll('[data-material-toggle]').forEach(sw => {
        const sc = sw.dataset.materialScope || 'branch';
        const isOn = materialState(node,settings,model,sc).own;
        sw.classList.toggle('on', isOn);
        sw.setAttribute('aria-pressed', String(isOn));
      });
      const multiBranch = rowEl.querySelector('[data-multi-branch]');
      if (multiBranch) multiBranch.textContent = control.branchOn ? '开' : '关';
      const multiBody = rowEl.querySelector('[data-multi-body]');
      if (multiBody) multiBody.textContent = control.bodyOn ? '开' : '关';
      const badge = rowEl.querySelector('[data-material-reason]');
      if (badge) {
        badge.hidden = control.effective;
        badge.textContent = pauseLabel(node, control);
        badge.title = control.reasons.join('；');
      }
    });
    const count = select(desktop ? 'pkg10ListCount' : 'packageOffCount');
    if (count) count.textContent = materialBodySelection(allRows).filter(node => !materialState(node, settings, model, 'body').own).length + ' 项本篇关闭';
  }

  function patchSelectionInPlace() {
    const allRows = rows();
    const validIds = new Set(materialBodySelection(allRows).map(node => node.id));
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
    const previousScroll = list.scrollTop;
    getModel();
    updateIndependentSearch();
    syncStickyKey();
    const stored = ui.bridge.store.read();
    const settings = ui.engine.normalizeSettings(stored.livingJapanSettings), current = model.nodes.get(state.currentId), path = model.path(current.id), currentMode = mode();
    const records = overrideMap(stored), saved = new Set(Object.values(records).map(r => r.packageId));
    const personalFragments = stored.materialLibrary?.fragments || {};
    const allRows = rows(saved,personalFragments,stored), page = materialPage(allRows, state.offset, pageSize); state.offset = page.offset;
    roots.innerHTML = materialTabGroups.map((layers, i) => {
      const tabs = model.roots.filter(node => layers.includes(node.layer));
      if (!tabs.length) return '';
      return `<div class="lj-material-tab-group" role="group" aria-label="${i ? '地点分类' : '环境与活动'}">` + tabs.map(node =>
        `<button type="button" class="${desktop ? 'pkg10-root ' : ''}${node.id === path[0].id ? 'on ' : ''}${materialState(node, settings, model).branchOn ? 'enabled' : ''}" aria-pressed="${node.id === path[0].id}" data-layer="${esc(node.layer)}" data-material-enter="${esc(node.id)}"><span><i></i>${esc(node.name)}</span></button>`).join('') + '</div>';
    }).join('');
    const siblings = current.parentId ? model.nodes.get(current.parentId).children.map(id => model.nodes.get(id)) : model.roots;
    if (currentMode === 'search') {
      sibling.innerHTML = '<option value="">正在跨地域搜索全部词条…</option>';
      sibling.disabled = true;
      sibling.title = '当前正在跨全部词条通道与地域搜索；清空搜索词后恢复本层同级切换';
    } else {
      sibling.disabled = false;
      sibling.innerHTML = siblings.map(node => `<option value="${esc(node.id)}" ${node.id === current.id ? 'selected' : ''}>${esc(node.name)}</option>`).join('');
      sibling.title = current.name;
    }
    back.disabled = (!current.parentId && !state.source) || currentMode === 'search';
    back.textContent = state.source ? '← 返回' + (state.source.mode === 'search' ? '搜索' : '修改稿') : desktop ? '← 上一级' : '← 上级';
    const status = textState(current, settings); currentSwitch.classList.toggle('on', status.branchOn); currentSwitch.setAttribute('aria-pressed', String(status.branchOn)); currentSwitch.setAttribute('aria-label', current.name + '全组开关'); currentSwitch.disabled = false;
    syncEffectiveBadge(current, status, currentMode);
    currentSwitch.hidden = !showBranch(current, settings) || currentMode === 'search';
    const currentGroup = currentSwitch.closest('.pkg10-current,.lj-material-current-branch'); if (currentGroup) { currentGroup.hidden = currentSwitch.hidden; const label = currentGroup.querySelector('b'); if (label) label.textContent = '全组'; }
    const selected = state.selected.filter(id => materialBodySelection(allRows).some(node => node.id === id));
    const authorMode = interfaceMode(ui) !== 'simple';
    const canAdd = authorMode && ui.engine.data.materialLibrary && ['layer', 'material-region', 'material-category'].includes(current.kind);
    const isUserCat = authorMode && current.kind === 'material-category' && ui.materialEditor?.isUserCategory?.(current.categoryId);
    const isUserReg = authorMode && current.kind === 'material-region' && ui.materialEditor?.isUserRegion?.(current.regionId);
    const currentSpatial = Boolean(current.spatialKind);
    const editCurrent = authorMode && currentSpatial ? button('编辑', 'edit-spatial', `data-category-id="${esc(current.categoryId)}"`) :
      authorMode && current.kind==='material-category' ? button('编辑目录夹','edit-environment',`data-material-id="${esc(current.id)}"`) : '';
    const userNodeBtns = isUserCat
      ? button('删除', 'delete-node', 'class="lj-button is-danger"')
      : isUserReg
        ? button('改名', 'rename-region') + button('删除', 'delete-region', 'class="lj-button is-danger"')
        : '';
    let bodyTools = '';
    if (current.canOwnBody && currentMode === 'normal') {
      const target = `data-material-id="${esc(current.id)}"`;
      const curOwnProse = hasOwnNodeProse(current, saved, records);
      const curEmptyUntouchedCat = current.kind === 'material-category' && !curOwnProse && !saved.has(current.packageId);
      if (!curEmptyUntouchedCat && (curOwnProse || !current.children.length)) {
        bodyTools = `<span class="lj-material-currentbody"><span>本篇</span>${switchHTML(current, status.bodyOn, 'body')}${button('查看本篇正文', 'read', target)}</span>`;
      }
    }
    toolbar.innerHTML = currentMode === 'search'
      ? (state.multi
        ? `<span data-selected-count>已选 ${selected.length} 项</span>${button('全选', 'all')}${button('清空', 'none', `data-clear-ready="${Boolean(selected.length)}"`)}${button('开启所选', 'bulk-on', `class="lj-button is-accent" ${selected.length && !busy ? '' : 'disabled'}`)}${button('关闭所选', 'bulk-off', selected.length && !busy ? '' : 'disabled')}${button('完成', 'multi')}`
        : `<span>全库 · ${allRows.length} 项匹配</span>${button('批量开关', 'multi', 'class="lj-button is-accent"')}`)
      : `<span>${currentMode === 'modified' ? '全部修改稿' : esc(current.name)} · ${allRows.length} 项</span>${bodyTools}${currentMode === 'normal' ? editCurrent : ''}${userNodeBtns}${canAdd && currentMode === 'normal' ? `<button type="button" class="lj-button lj-material-add" data-material-action="add">＋新增</button>` : ''}`;
    if (authorMode && currentMode === 'normal' && ['TN','EV'].includes(current.layer)) {
      toolbar.insertAdjacentHTML('beforeend',button('地区与历法','realm-calendar','aria-haspopup="dialog"'));
    }
    if (authorMode && currentMode === 'normal' && ui.bridge.sharedMaterials) toolbar.insertAdjacentHTML('beforeend', button('词条收稿', 'receipts'));
    if (!authorMode && isSpatialLayer(current.layer) && currentMode === 'normal') {
      toolbar.insertAdjacentHTML('beforeend', `<label class="lj-material-empty-filter"><input type="checkbox" data-show-empty-spatial ${showEmptySpatial ? 'checked' : ''}>显示空分类</label>`);
    }
    toolbar.prepend(placeReturn);
    const emptyMarkup = currentMode === 'modified'
      ? `<div class="lj-empty lj-modified-empty"><strong>尚未保存任何词条修改稿</strong><p>已开启「只看更改」筛选，未改动的内置词条已隐藏。</p>${button('取消「只看更改」', 'clear-modified', 'class="lj-button primary" data-clear-ready="true"')}</div>`
      : '<div class="lj-empty">' + (currentMode === 'search' ? '没有匹配的词条名称或分类。' : '当前层暂无直接内容。') + '</div>';
    const regionGroups = currentMode === 'normal' && allRows.some(node => node.kind === 'material-region');
    const drillSlotKind = drillSlotKindForCounts(allRows.map(node => node?.children?.length || 0));
    let previousGroup;
    list.innerHTML = page.rows.map(node => {
      if (node.kind === 'unassigned-place') return independentPlaceRow(node.entity);
      let heading = '';
      if (regionGroups) {
        const group = node.kind === 'material-region' ? '适用地域' : '本地词条';
        if (group !== previousGroup) heading = `<h4 class="lj-material-group-title">${group}</h4>`;
        previousGroup = group;
      }
      return heading + rowHTML(node, settings, saved, records, personalFragments, drillSlotKind);
    }).join('') || emptyMarkup;
    const unreadCounts = [...list.querySelectorAll('[data-fallback-body][data-await-count]')];
    if (unreadCounts.length && ui.bridge.session.ensureBodies) {
      void ui.bridge.session.ensureBodies(unreadCounts.map(el => el.dataset.fallbackBody)).then(() => {
        for (const el of unreadCounts) {
          if (!el.isConnected) continue;
          const body = readingData(ui.engine.data).packages.get(el.dataset.fallbackBody)?.body;
          const count = Array.from((body || '').trim()).length;
          if (count) el.textContent = '[泛类兜底·'+count+'字]';
        }
      }).catch(error => { for (const el of unreadCounts) el.title = error.message; });
    }
    updateDockHint(page.rows.find(node => node.id === state.highlighted));
    footer.innerHTML = `<span>${page.total ? page.offset + 1 : 0}–${Math.min(page.offset + pageSize, page.total)} / ${page.total}</span>${button('上一页', 'prev', page.hasPrevious ? '' : 'disabled')}${button('下一页', 'next', page.hasNext ? '' : 'disabled')}`;
    const count = select(desktop ? 'pkg10ListCount' : 'packageOffCount'); if (count) count.textContent = materialBodySelection(allRows).filter(node => !materialState(node, settings, model, 'body').own).length + ' 项本篇关闭';
    searchBar.querySelector('button').hidden = !state.query;
    if (modified) {
      modified.checked = state.modified;
      const hasAnyChanges = saved.size > 0 || Object.keys(personalFragments).length > 0 || Object.keys(stored.materialLibrary?.categories || {}).length > 0;
      modified.closest('label').hidden = Boolean(state.query) || (!authorMode && !state.modified && !hasAnyChanges);
    }
    list.scrollTop = previousScroll;
  }
  async function enter(id) {
    if (!model.termNodes.has(id)) return;
    const request = ++focusRequest;
    if ((ui.reader && !(await ui.reader.close())) || request !== focusRequest) return;
    const currentMode = mode(); if (currentMode !== 'normal') state.source = { ...snapshot(), mode: currentMode };
    state.currentId = id; state.offset = 0; state.drill = Boolean(state.query || state.modified); state.highlighted = null; render(); list.scrollTop = 0;
  }
  function returnSource() { if (!state.source) return; const original = state.source; Object.assign(state, original); state.source = null; state.drill = false; render(); list.scrollTop = original.scrollTop || 0; }
  function queryChanged() {
    const value = input.value.trim();
    if (value === state.query) return;
    cancelPendingPaint();
    if (!value) { const original = state.searchBase; if (original) Object.assign(state, original); else { state.source = null; state.drill = false; } state.query = ''; state.searchBase = null; state.multi = false; state.selected = []; render(); list.scrollTop = original?.scrollTop || 0; return; }
    if (!state.query) state.searchBase = snapshot();
    if (value !== state.query) state.selected = [];
    state.query = value; state.offset = 0; state.source = null; state.drill = false;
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
    } else if (target.matches('[data-tn-wake]') && !readingOnly) {
      const node = model.nodes.get(target.dataset.tnWake);
      const category = modelData.materialLibrary.categories[node.categoryId];
      const selectedMode = target.value;
      target.disabled = true;
      const writing = saveQueue.then(async ()=>{
        const raw = ui.bridge.store.read().materialLibrary || {};
        const library = {...raw,categories:{...raw.categories}};
        const saved = library.categories[category.id] || {id:category.id,layer:category.layer,name:category.name,parentId:category.parentId};
        library.categories[category.id] = {...saved,regionWakeModes:{...saved.regionWakeModes,[node.regionId]:selectedMode}};
        await ui.bridge.session.runtime.saveMaterialLibrary(library);
        await ui.refresh();
      });
      saveQueue = writing.catch(()=>{});
      try { await writing;
      } catch (error) { ui.notify(error.message,'error'); }
      finally { target.disabled = false; render(); }

    }
  });
  async function save(nodes, value, scope = 'branch') {
    if (!nodes.length) return;
    getModel();
    const prior = projectedSettings || ui.engine.normalizeSettings(ui.bridge.store.read().livingJapanSettings);
    const changed = nodes.filter(node => materialState(node, prior, model, scope).own !== value).length;
    const controls = selectionControls(nodes,scope);
    const optimistic = setSelectionControls(prior,controls,value);
    projectedSettings = optimistic; pendingWrites++;
    patchSwitchStates(optimistic);
    busy = true;
    toolbar.querySelectorAll('[data-material-action="bulk-on"],[data-material-action="bulk-off"]').forEach(btn => { btn.disabled = true; });
    saveQueue = saveQueue.then(async () => {
      try {
        await ui.bridge.session.runtime.saveSettings(optimistic,controls);
        await ui.bridge.session.refresh();
        ui.notify(nodes.length === 1 ? scope === 'body' || nodes[0].kind === 'package' ? '已' + (value ? '开启' : '关闭') + '本篇正文' : '已' + (value ? '开放' : '暂停') + '当前全组，下级选择保留' : `所选 ${nodes.length} 项正文，实际改动 ${changed} 项；未改全组开关`);
      } catch (error) {
        ui.notify(error.message, 'error');
      } finally {
        busy = --pendingWrites > 0;
        if (!busy) projectedSettings = null;
        const confirmed = ui.engine.normalizeSettings(ui.bridge.store.read().livingJapanSettings);
        patchSwitchStates(projectedSettings || confirmed);
        patchSelectionInPlace();
        ui.reader?.render?.();
      }
    });
    return saveQueue;
  }
  async function read(id, editing = false, focusOnly = false) {
    const node = model.nodes.get(id);
    if (!node) return;
    const request = ++focusRequest;
    const slices = (node.sliceIds || []).map(id=>model.nodes.get(id));
    const query = tokenizeSearchQuery(normalizeSearchText(state.query));
    const records = mode() === 'modified' ? savedPackages() : null;
    const personal = records && (ui.bridge.store.read().materialLibrary?.fragments || {});
    const preferred = slices.find(entry => query.length && matchesPreparedSearchFields(prepareSearchFields(entry.terms),query,prepareSearchFields([node.name]))) ||
      slices.find(entry => records && (records.has(entry.packageId) || personalFragment(entry,personal)));
    const entry = node.packageId ? node : preferred || slices[0];
    if (entry?.packageId && !focusOnly) {
      const entity = ui.getEntityForPackage(entry.packageId) || { id: entry.package.placeId || entry.packageId, name: node.name, packageIds: [entry.packageId], materialFragmentId: entry.fragmentId };
      if (await ui.openReader(entity, entry.packageId, editing) === false) return;
    } else if (ui.reader && !(await ui.reader.close())) return;
    if (request !== focusRequest) return;
    state.highlighted = id;
    list.querySelectorAll('[data-material-node]').forEach(row => {
      row.classList.toggle('selected', row.dataset.materialNode === id || state.selected.includes(row.dataset.materialNode));
    });
    updateDockHint(node);
  }
  root.addEventListener('click', async event => {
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
    const target = event.target.closest('button,input[data-material-pick]'); if (!target || target.disabled) return;
    try {
      if (target.dataset.materialUnassigned) {
        const place = independentSearch?.rows.find(row => row.id === target.dataset.materialUnassigned)?.entity;
        if (place) await ui.locateRegion(place);
      } else if (target.dataset.materialPick) {
        const id = target.dataset.materialPick;
        state.selected = state.selected.includes(id) ? state.selected.filter(value => value !== id) : [...state.selected, id];
        patchSelectionInPlace();
      }
      else if (target.dataset.materialToggle) { const node = model.nodes.get(target.dataset.materialToggle), settings = projectedSettings || ui.engine.normalizeSettings(ui.bridge.store.read().livingJapanSettings), scope = target.dataset.materialScope || 'branch'; await save([node], !materialState(node, settings, model, scope).own, scope); }
      else if (target.dataset.materialRead || target.dataset.materialFocus) await read(target.dataset.materialRead || target.dataset.materialFocus, false, Boolean(target.dataset.materialFocus));
      else if (target.dataset.materialEnter) await enter(target.dataset.materialEnter);
      else if (target.dataset.materialAction) {
        const action = target.dataset.materialAction;
        if (action === 'realm-calendar' && !readingOnly && (!ui.reader || await ui.reader.leave())) {
          if (await openRealmCalendarEditor(ui,model.nodes.get(state.currentId)?.regionId)) render();
        }
        if (action === 'receipts') { await receipts(); render(); }
        if (action === 'return-place') await ui.returnToPlace();
        if (action === 'add') await ui.materialEditor.add(model.nodes.get(state.currentId));
        if (action === 'edit-environment') await ui.materialEditor.editEnvironment(model.nodes.get(target.dataset.materialId));
        if (action === 'edit-spatial') await ui.materialEditor.editSpatialCategory(target.dataset.categoryId);
        if (action === 'rename-node') await ui.materialEditor.renameCategory?.(model.nodes.get(state.currentId)?.categoryId);
        if (action === 'delete-node') { const cur = model.nodes.get(state.currentId); await ui.materialEditor.deleteCategory?.(cur?.categoryId, cur?.regionId); }
        if (action === 'rename-region') await ui.materialEditor.renameRegion?.(model.nodes.get(state.currentId)?.regionId);
        if (action === 'delete-region') await ui.materialEditor.deleteRegion?.(model.nodes.get(state.currentId)?.regionId);
        if (action === 'read' || action === 'write') await read(target.dataset.materialId, action === 'write');
        if (action === 'clear') { input.value = ''; queryChanged(); }
        if (action === 'clear-modified') { state.modified = false; if (modified) modified.checked = false; state.offset = 0; render(); }
        if (action === 'multi') { state.multi = !state.multi; render(); }
        if (action === 'all') { state.selected = materialBodySelection(rows()).map(node => node.id); patchSelectionInPlace(); }
        if (action === 'none') { state.selected = []; patchSelectionInPlace(); }
        if (action === 'source') returnSource();
        if (action === 'prev' || action === 'next') { state.offset += action === 'next' ? pageSize : -pageSize; render(); list.scrollTop = 0; }
        if (action === 'bulk-on' || action === 'bulk-off') await save(materialBodySelection(rows()).filter(node => state.selected.includes(node.id)), action === 'bulk-on', 'body');
      }
    } catch (error) { ui.notify(error.message, 'error'); }
  });
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; queryChanged(); });
  input.addEventListener('input', event => { if (!composing && !event.isComposing) queryChanged(); });
  modified?.addEventListener('change', () => { state.modified = modified.checked; state.offset = 0; state.drill = false; state.source = null; render(); });
  sibling.onchange = () => { if (sibling.value) enter(sibling.value); };
  back.onclick = () => state.source ? returnSource() : enter(model.nodes.get(state.currentId).parentId);
  currentSwitch.onclick = () => { const node = model.nodes.get(state.currentId); save([node], !materialState(node, projectedSettings || ui.engine.normalizeSettings(ui.bridge.store.read().livingJapanSettings), model).own); };
  return { render, async locate(id, options) {
    getModel();
    const target = model.packageNodes.get(id) || model.nodes.get(id) || [...model.nodes.values()].find(candidate=>candidate.control?.id===id);
    let node = target?.spatialSlice || target?.subjectSlice || target?.emptyEnvironmentEntry ? model.nodes.get(target.parentId) : target;
    if (!node && typeof id === 'string' && id.startsWith('material:')) {
      const [,region,category] = id.split(':').map(decodeURIComponent);
      const library = ui.engine.data.materialLibrary;
      const rootCategory = library?.categories[category] && categoryPath(library,category)[0];
      if (rootCategory) node = model.nodes.get(materialCategoryNodeId(rootCategory.id,region)) || model.nodes.get(materialCategoryNodeId(rootCategory.id));
    }
    if (target?.emptyEnvironmentEntry && !model.termNodes.has(node?.id)) node = model.path(node?.id || '').reverse().find(parent=>model.termNodes.has(parent.id));
    const fromBody = model.packageNodes.has(id) && !target.emptyEnvironmentEntry;
    if (!node || !model.termNodes.has(node.id) || !(await ui.showPage('packages', options))) return false;
    if (mode() !== 'normal') state.source = { ...snapshot(), mode: mode() };
    state.currentId = fromBody || node.environmentSubject ? node.parentId : node.id; state.drill = Boolean(state.query || state.modified); state.highlighted = node.id;
    state.offset = fromBody || node.environmentSubject ? Math.max(0, Math.floor(model.nodes.get(node.parentId).children.indexOf(node.id) / pageSize)) * pageSize : 0;
    render(); list.querySelector(`[data-material-node="${CSS.escape(node.id)}"]`)?.scrollIntoView({ block: 'nearest' }); return true;
  } };
}
