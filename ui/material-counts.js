import {
  isManualSlice, MATERIAL_ANY_REGION_ID, materialCategoryControls, materialFragmentHasContent, materialFragmentPath,
  materialLayerGroupId, materialRegionPath, materialScopedSwitchId,
} from '../src/material-library.js';
import {tnWakeMode} from '../src/tn-auto-regional.js';

const weatherModes = ['地区自动','不限地域 · 自动','指定范围自动','条件内提词','提词／关联'];

// LJ-R62-BROWSE2-FILTER · 与统计使用同一主体范围，含目录自身的泛用正文。
export function filterMaterialSubjects(model,root,which,counts) {
  const result=[], pending=[root];
  while (pending.length) {
    const row=pending.pop();
    for(let i=row.children.length-1;i>=0;--i)pending.push(model.nodes.get(row.children[i]));
    const {parts,closedParts}=counts(row);
    if (which==='empty' ? !parts && !row.children.length && (row.environmentSubject || row.spatialKind && row.spatialKind!=='folder') :
      parts && (which==='total' || (which==='closed' ? closedParts===parts : closedParts>0 && closedParts<parts))) result.push(row);
  }
  return result;
}

export function materialCountButtons(counts,escId,inline=false) {
  const pill=(which,title,text,cls='lj-material-closed-count')=>
    '<button type="button" data-material-filter="'+which+'" data-id="'+escId+'" title="'+title+'" class="lj-material-prose-tag '+cls+'">'+text+'</button>';
  const disabled=(counts.partial ? pill('partial','查看部分正文已停用的词条','部分停·'+counts.partial) : '')+
    (counts.closed ? pill('closed','查看全部正文都已停用的词条','关闭·'+counts.closed) : '');
  return (inline && disabled?'<span class="lj-mat-count-states">'+disabled+'</span>':disabled)+
    (counts.total ? pill('total','查看有正文的词条','正文·'+counts.total,'lj-material-branch-count') : '<span class="lj-material-prose-tag is-empty">正文·0</span>');
}

// LJ-R62-MATERIAL-COUNTS: count each subject once, including a folder's own fallback.
export function createMaterialCounts(model,settings,data,records={}) {
  const {library,nodes} = model, groups = settings.groups || {};
  const rows = new Map(), subjects = new Map(), branches = new Map();
  const groupOff = id => groups[id] === false;

  function branchOff(node) {
    if (!node) return false;
    if (!branches.has(node.id)) {
      const control = node.branchControl || node.control;
      branches.set(node.id,control?.kind === 'group' && groupOff(control.id) || branchOff(nodes.get(node.parentId)));
    }
    return branches.get(node.id);
  }

  function own(node) {
    if (subjects.has(node.id)) return subjects.get(node.id);
    let parts = 0, closedParts = 0, mode;
    const stopped = settings.masterEnabled === false || settings.layers?.[node.layer] === false ||
      groupOff(materialLayerGroupId(node.layer)) || branchOff(node);
    const seen = new Set();
    function piece(entry) {
      const id = entry?.packageId;
      if (!id || seen.has(id)) return;
      seen.add(id);
      const pkg = entry.package, fragment = library?.fragments[entry.fragmentId];
      const local = records['P/'+id]?.body;
      if (!(local != null ? local.trim() : materialFragmentHasContent(fragment,pkg,data))) return;
      parts++;
      const category = library?.categories[fragment?.categoryId];
      const controls = pkg.controlGroupIds?.length ? pkg.controlGroupIds :
        category ? materialCategoryControls(library,category,fragment.regionId,materialFragmentPath(library,fragment)) : [];
      const scoped = isManualSlice(fragment);
      if (stopped || controls.some(groupOff) || groupOff(pkg.uiGroupId) ||
          (scoped ? groupOff(materialScopedSwitchId(id)) : settings.packages?.[id] === false)) closedParts++;
      if (!mode && category?.layer === 'TN' && fragment.regionId) {
        const path = materialRegionPath(library,fragment.regionId).map(row=>row.id);
        const scopedWeather=fragment.venueTypeIds?.length || fragment.eventPreview?.placeNames?.length || fragment.eventPreview?.venueScopes?.length;
        mode = tnWakeMode(category,fragment.regionId,path) === 'auto_regional'
          ? scopedWeather?'指定范围自动':fragment.regionId === MATERIAL_ANY_REGION_ID ? '不限地域 · 自动' : '地区自动'
          : (fragment.keywordGate ?? category.keywordGate)?'条件内提词':'提词／关联';
      }
    }
    piece(node);
    for (const id of node.sliceIds || []) piece(nodes.get(id));
    const result = {parts,closedParts,mode};
    subjects.set(node.id,result);
    return result;
  }

  return function count(node) {
    if (rows.has(node.id)) return rows.get(node.id);
    const pending = [node], seen = new Set(), modes = new Set();
    const {parts,closedParts} = own(node);
    let total = 0, closed = 0, partial = 0;
    while (pending.length) {
      const next = pending.pop();
      if (seen.has(next.id)) continue;
      seen.add(next.id);
      for (const id of next.children || []) pending.push(nodes.get(id));
      const subject = own(next);
      if (!subject.parts) continue;
      total++;
      if (subject.parts === subject.closedParts) closed++;
      else if (subject.closedParts) partial++;
      if (subject.mode) modes.add(subject.mode);
    }
    const result = {total,closed,partial,parts,closedParts,modes:node.layer === 'TN' && node.children?.length
      ? weatherModes.filter(mode=>modes.has(mode)) : []};
    rows.set(node.id,result);
    return result;
  };
}
