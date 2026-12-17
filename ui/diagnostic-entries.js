import { MATERIAL_LAYER_LABELS } from '../src/material-catalog.js';
import { diagnosticWording } from './diagnostic-reasons.js';

const listById = (rows = []) => new Map(rows.map(row => {
  const detail = typeof row === 'string' ? {id:row} : row;
  return [detail.packageId || detail.id, detail];
}));

const expansionLayers = {in:'下辖地点',out:'附近场所',p1:'附近片区',p2:'附近区域',outer:'附近大圈'};
const expansionControls = {in:'members',out:'peers',p1:'parentPeersEnabled',p2:'grandparentPeersEnabled',outer:'outerAreaEnabled'};
const expansionControlNames = {members:'列出下辖地点',peers:'列出附近场所',containerPeers:'街区、车站与商场也列附近',
  parentEnabled:'显示所属片区',parentPeersEnabled:'列出附近片区',grandparentEnabled:'显示上级区域',
  grandparentPeersEnabled:'列出附近区域',outerAreaEnabled:'附周边大圈'};

function contextDetails(block) {
  const counts = new Map((block.lists || []).map(list=>[list.label,list.count]));
  const pieces = [block.hasBody && '地点正文', block.hasIntroduction && '本层介绍'].filter(Boolean);
  if (block.isFocus) {
    pieces.push('下辖 '+(counts.get('下辖地点') || 0)+' 处');
    const nearby = [...counts].reduce((n,[name,count])=>n+(name.startsWith('附近')?count:0),0);
    pieces.push('附近 '+nearby+' 处');
  } else {
    for (const [name,count] of counts) pieces.push(name+' '+count+' 处');
  }
  return pieces.length ? pieces.join(' · ') : '地点标题';
}

// LJ-R30-DIAGNOSTIC-OUTPUT: describe the rendered lists and decisions from this run.
function expansionDecisions(expansion,groupLabels,adminNodes,blockedPlaces) {
  const rows = [];
  for (const info of expansion?.sections || []) {
    const why=info.hiddenReason, reasons=[];
    const name=expansionLayers[info.layer], subject=info.ownerName || info.sourceName;
    if (!name || !subject) continue;
    if (why==='blocked' && !info.enabled && blockedPlaces.has(info.sourceId)) continue;
    if (why==='disabled') {
      const control=expansionControlNames[info.disabledControl];
      reasons.push(info.disabledValue==='areas'?'只展开街区与园区，此地点不在范围内':control?'「'+control+'」开关已关闭':'本层展开或附近名录开关已关闭');
    }
    if (why==='zero_limit') reasons.push('本层数量上限为 0');
    if (why==='quota_exhausted') reasons.push('本层或该分类的可用名额已用完');
    if (info.categoryQuotaFiltered && (info.outputIds?.length || 0) < (info.limit || 0)) reasons.push('分类名额筛除 '+info.categoryQuotaFiltered+' 处');
    if (info.filteredByIntroducedOnly) reasons.push('「只列有介绍或已收藏」筛除 '+info.filteredByIntroducedOnly+' 处');
    if (info.adultFiltered) {
      const adultMode = expansion?.adultPlacesMode;
      reasons.push(adultMode === 'night_open' && expansion?.adultNightWindow !== true
        ? '夜间成人场所仅 18:00–05:00 放开（当前未在夜间时段，筛除 '+info.adultFiltered+' 处）'
        : adultMode === 'preset' || (adultMode === 'night_open' && expansion?.adultNightWindow === true)
          ? '该成人细类当前名额设为 0，筛除 '+info.adultFiltered+' 处'
          : '成人场所总控设为不出现，筛除 '+info.adultFiltered+' 处');
    }
    for (const [code,count] of Object.entries(info.blockers || {})) {
      const id=code.replace(/^control_group_off:/,'');
      const label=groupLabels.get(id) || adminNodes?.[id.replace(/^LJ_ADMIN_PLACE_/,'')]?.name;
      const reason=label ? '「'+label+'」开关' : ({hidden:'隐藏地点',layer_off:'词条层开关',named_places_off:'具名地点正文开关',master_off:'总开关',administrative_focus:'行政区焦点不列空间名录'}[code] || '地点开关');
      reasons.push(reason+'挡下 '+count+' 处');
    }
    if (why==='all_filtered' && !reasons.length) {
      if (info.wrongLevelFiltered) reasons.push('层级不同');
      if (info.alreadyListed) reasons.push('已在其他位置列出');
      if (!reasons.length) reasons.push('没有满足名额与分类条件的候选');
    }
    if (!reasons.length) continue;
    const count=info.outputIds?.length || 0;
    reasons.push(count?'实际列出 '+count+' 处':'实际 0 处，此名录已收起');
    const closed=why==='disabled' || why==='zero_limit' || (why==='blocked' && !info.blockers?.administrative_focus) || Boolean(info.controlFiltered && !count);
    rows.push({id:['expansion',info.sourceId,info.layer,info.ownerId].join(':'),kind:'expansion',name:subject+' · '+name,
      hasCandidates:info.disabledValue!=='areas' && Boolean(info.directChildCount || info.linkedCount || info.eligibleCount || info.totalCandidateCount),
      source:'周边与下辖地点展开',reason:reasons.join('；'),placeId:info.ownerId,expansionControl:info.disabledControl || (info.filteredByIntroducedOnly?'onlyIntroducedOrFavorite':expansionControls[info.layer]),
      status:closed?'closed':'unmet',statusLabel:closed?null:count?'部分筛除':why==='quota_exhausted'?'名额已满':'筛选后收起'});
  }
  return rows;
}

function firstClosedSwitch(row, snapshot) {
  const {kind, layer, rawBlocker, path, placeId, id} = row;
  const place = kind === 'place' || kind === 'exclusive';
  if (snapshot.layers?.[layer] === false || rawBlocker === 'layer_off') return 'layer_off';
  const channelGroup = 'LJ_MATERIAL_LAYER_' + layer;
  if (place && snapshot.groups?.[channelGroup] === false) return 'control_group_off:' + channelGroup;
  if (place && (snapshot.namedPlaceBodiesEnabled === false || rawBlocker === 'named_places_off')) return 'named_places_off';
  const group = path.find(key => snapshot.groups?.[key] === false);
  if (group) return 'control_group_off:' + group;
  if (rawBlocker?.startsWith('control_group_off:')) return rawBlocker;
  if ((kind === 'place' && snapshot.placeSwitches?.[placeId] === false) || snapshot.packages?.[id] === false) return 'package_off';
  return rawBlocker;
}

// LJ-R11-DIAGNOSTIC-ENTRIES: only this run's evidence reaches the result list.
export function diagnosticEntries(record, {data = {}, packageById, placeById} = {}) {
  if (!record) return [];
  const d = record.diagnostics || {}, snapshot = d.switchSnapshot || {};
  if (snapshot.masterEnabled === false || d.reason === 'master_off' || d.placeMatch?.stopReason === 'master_disabled') {
    return [{id:'master_off',name:'自动提示注入（总开关）',status:'closed',source:'开关设置',
      reason:'「提示注入」总开关已关闭，本轮未自动带出资料',rawBlocker:'master_off',count:1}];
  }

  const pipeline = d.materialPipeline || {};
  const contexts = listById((pipeline.contexts || []).map(row => ({...row,id:row.entityId})));
  const direct = listById(d.placeMatch?.matches);
  const actualIds = Array.isArray(record.packageIds) ? new Set(record.packageIds) : null;
  const injected = listById(d.injectedPackages);
  if (actualIds) for (const id of injected.keys()) if (!actualIds.has(id)) injected.delete(id);
  const timed = new Map();
  for (const node of d.timeNodes || []) {
    for (const id of node.addedPackageIds || []) timed.set(id,node.label);
  }
  for (const id of record.packageIds || []) {
    if (!injected.has(id)) injected.set(id,{id});
  }
  const blocked = listById(d.blockedPackages), empty = listById(d.recognizedEmptyBodies);
  const duplicate = listById(d.duplicatesRemoved), recognized = listById(d.matchedBeforeLinks);
  const selected = listById(pipeline.selected);
  for (const hit of pipeline.selected || []) if (hit.directKeyword && selected.get(hit.packageId)?.tnRule) selected.set(hit.packageId,hit);
  const exclusives = listById(d.placeExclusiveEntries?.evaluated);
  const emitted = new Map((d.emittedPlaces || []).map(point=>[point.placeId,point]));
  const expansion=d.livingAreaExpansion, blocks=listById(expansion?.outputContexts);
  const owners = new Map((expansion?.placedMaterials || []).map(hit=>[hit.packageId,hit.entityId]));
  const points = listById((d.blockedPlaces || []).map(row=>({...row,id:row.placeId})));
  const evidence = new Map();
  for (const row of pipeline.evaluated || []) {
    if (!evidence.has(row.packageId)) evidence.set(row.packageId, []);
    evidence.get(row.packageId).push(row);
  }
  const fallbackPackages = packageById ? null : listById(data.packages);
  const pkg = packageById || (id => fallbackPackages.get(id));
  const groupLabels = new Map((data.controlGroups || []).map(group=>[group.controlGroupId,group.label || group.name]));
  const place = id => data.canonicalPlaceContexts?.rows?.[id] || placeById?.(id);
  const placeName = id => contexts.get(id)?.name || direct.get(id)?.displayName || place(id)?.name || '';
  const rows = [], branches = new Map(), bodyPlaces = new Set(), closedPoints = new Set();
  const recordKind = record.kind==='calendar' ? 'calendar' : record.status === 'preview' || record.kind === 'preview' ? 'preview' : 'actual';

  function emit(row, detail, ev = {}, fragment, selection) {
    if (row.kind === 'place' && row.status === 'injected' && row.placeId) {
      if (row.id === 'place:'+row.placeId && bodyPlaces.has(row.placeId)) return;
      bodyPlaces.add(row.placeId);
    }
    if (row.status === 'closed') {
      row.rawBlocker = firstClosedSwitch(row, snapshot);
      const b = row.rawBlocker || '';
      if ((row.kind === 'place' || row.kind === 'exclusive') && row.placeId && b === 'package_off') {
        if (closedPoints.has(row.placeId)) return;
        closedPoints.add(row.placeId);
        const point = points.get(row.placeId);
        const name = point?.displayName || placeName(row.placeId) || (row.kind === 'place' ? row.name : '本地点');
        rows.push({id:'place:'+row.placeId,placeId:row.placeId,kind:'place',name,status:'closed',rawBlocker:b,
          source:'开关设置',reason:'「'+name+'」的地点正文已被单独关掉'});
        return;
      }
      const groupId = b.startsWith('control_group_off:') ? b.slice('control_group_off:'.length) : '';
      if (groupId || b === 'layer_off' || b === 'named_places_off') {
        const key = groupId || (b === 'layer_off' ? 'layer:'+row.layer : b);
        let branch = branches.get(key);
        if (!branch) {
          const adminId = groupId.startsWith('LJ_ADMIN_PLACE_') ? groupId.slice('LJ_ADMIN_PLACE_'.length) : '';
          const adminData = points.get(row.placeId) || detail;
          const name = adminId
            ? adminData.adminNames?.[adminData.adminPath?.indexOf(adminId)] || placeName(adminId) ||
              data.canonicalPlaceContexts?.adminNodes?.[adminId]?.name || groupLabels.get(groupId) || '该行政区'
            : groupLabels.get(groupId) || (b === 'named_places_off' ? '具名地点正文' : MATERIAL_LAYER_LABELS[row.layer]) || '资料';
          branch = {id:key,groupId,adminId,layer:row.layer,name:name+'（全组）',status:'closed',
            rawBlocker:b,source:'开关设置',label:name,affected:new Map(),names:new Set(),matched:new Set()};
          branches.set(key,branch); rows.push(branch);
        }
        const affectedId = row.kind==='place' && row.placeId ? 'place:'+row.placeId : row.id;
        branch.affected.set(affectedId,row.name);
        if (ev.conditionsMatched === true || row.kind === 'place') branch.matched.add(affectedId);
        if (row.placeId && (row.kind === 'place' || row.kind === 'exclusive')) branch.names.add(placeName(row.placeId) || points.get(row.placeId)?.displayName || row.name);
        return;
      }
    }
    const originId = ev.entityId || row.boundPlaceId || row.placeId;
    const originName = placeName(originId) || (row.kind === 'place' ? row.name : '');
    const edition=d.proseEditions?.[row.id];
    const wording = diagnosticWording({status:row.status,kind:row.kind,detail:{...detail,displayName:row.name},
      evidence:ev,fragment:edition ? edition.rule : fragment,rule:edition?.rule,
      storyState:d.restoredStoryState || d.storyState || d.channels?.TN?.state,originName,
      recordKind,previewInput:d.previewInput,selected:selection,conditionReason:ev.conditionReason,layer:row.layer});
    const output = row.kind === 'place' && row.status === 'injected' && emitted.get(row.placeId);
    const block = row.kind==='place' && row.status==='injected' && blocks.get(row.placeId);
    if (block && Array.isArray(block.lists)) {
      row.name=block.name;
      wording.reason=contextDetails(block);
      wording.source=block.isFocus?'焦点地点':block.role || '关联地点';
    } else if (output) {
      const parts = [];
      if (output.hasBody) parts.push('地点正文');
      if (output.hasIntroduction) parts.push('地点介绍');
      if (output.hasReferences) parts.push('周边参考');
      if (parts.length) wording.reason = (recordKind === 'actual' ? '这轮已附上' : '这轮会附上')+parts.join('、');
    }
    if (row.status==='injected' && row.kind==='exclusive') wording.source='地点专属 · '+wording.source;
    if (row.status==='injected' && row.kind==='material') {
      const tags=[];
      if (ev.universal===true) tags.push('全局词条');
      else if (ev.universal===false) tags.push('限定词条');
      if (owners.has(row.id) && selection?.typeReference) tags.push('同类参考');
      if (selection?.bindingIds?.some(id=>!id.startsWith('auto:'))) tags.push('地点挂接');
      if (tags.length) wording.source=tags.join(' · ')+' · '+wording.source;
    }
    if (row.status === 'injected' && timed.get(row.id)) {
      wording.source = '按聊天里的「'+timed.get(row.id)+'」匹配';
      wording.reason = '符合这个时段的条件，'+(recordKind==='actual'?'已附上':'会附上')+'该时段的参考';
    }
    rows.push({...row,...wording});
  }

  const ids = new Set([...injected.keys(),...blocked.keys(),...empty.keys(),...evidence.keys(),
    ...exclusives.keys(),...duplicate.keys(),...recognized.keys()]);
  for (const id of ids) {
    const item = pkg(id) || {};
    if (item.materialAnchor) continue;
    const all = evidence.get(id) || [], exclusive = exclusives.get(id);
    const detail = injected.get(id) || blocked.get(id) || empty.get(id) || duplicate.get(id) || recognized.get(id) || {};
    const fragment = data.materialLibrary?.fragments?.[item.materialFragmentId || all[0]?.id];
    const kind = exclusive || item.placeExclusive ? 'exclusive' : (fragment || all.length || item.materialFragmentId || id.startsWith('LJ_FRAGMENT_') || id.startsWith('LJ_MAT_')) ? 'material' :
      (item.placeId || detail.placeId) ? 'place' : 'legacy';
    const owner=owners.get(id);
    const selection = (owner && (pipeline.selected || []).find(hit=>hit.packageId===id && hit.entityId===owner && hit.attached)) || selected.get(id);
    const relevant = all.filter(e => e.attached || e.keyword || e.conditionsMatched === true);
    const directEvidence = relevant.find(e => e.keyword) || relevant.find(e => e.attached);
    const eligibleBlock = relevant.find(e => e.blocker && e.conditionsMatched === true && e.reason !== 'alternate_version');
    const directBlock = detail.conditionsMatched === true || detail.conditionsMatched == null &&
      Boolean(detail.attached || detail.keyword || detail.trigger && detail.source);
    const denied = exclusive?.conditionsMatched !== false && (exclusive?.blocker || (exclusive?.reason === 'disabled' ? 'exclusive_off' : null));
    let ev = exclusive || directEvidence || relevant[0] || {}, status;
    if (injected.has(id)) {
      status = 'injected';
      if (selection) ev = all.find(e => e.entityId === selection.entityId && e.keyword === selection.keyword &&
        e.allowed !== false && e.conditionsMatched) || ev;
    } else if (eligibleBlock || denied || (blocked.has(id) && (kind === 'material' ? !all.length && directBlock : exclusive?.conditionsMatched !== false))) {
      status = 'closed'; ev = eligibleBlock || ev;
    } else if ((empty.has(id) && (!all.length || relevant.some(e=>e.conditionsMatched))) || relevant.some(e => e.reason === 'empty_body' && e.conditionsMatched!==false) || exclusive?.reason === 'empty_body') {
      status = 'empty';
    } else if (duplicate.has(id) || exclusive || directEvidence || relevant.some(e => e.reason === 'alternate_version' || e.reason === 'pending_condition' || e.reason === 'no_phase_text') || (!all.length && recognized.has(id))) {
      status = 'unmet';
      if (duplicate.has(id)) ev = {...ev,reason:'duplicate_body'};
    } else continue;
    const placeId = exclusive?.placeId || item.canonicalPlaceId || item.placeId || detail.placeId || '';
    const point = points.get(placeId);
    const layer = ev.layer || item.layer || detail.layer || exclusive?.channel || fragment?.layer;
    const rawBlocker = eligibleBlock?.blocker || denied || point?.blocker || detail.blocker || '';
    const path = (kind === 'place' || kind === 'exclusive' ? point?.controlGroupIds : null) ||
      ev.controlGroupIds || detail.controlGroupIds || item.controlGroupIds || [];
    const edition=d.proseEditions?.[id];
    let name = edition?.sliceName || detail.displayName || exclusive?.title || ev.title || edition?.name || item.displayName || fragment?.title || placeName(placeId) || id;
    if (kind==='material' && !edition?.sliceName && (edition?.subjectName || name==='依条件显示')) {
      const c=edition?.rule?.conditions || selection?.tnRule?.conditions;
      const period=c?.startTime && c.endTime && c.startTime+'–'+c.endTime;
      name=[edition?.subjectName,ev.sceneTrigger || period || edition?.numbers?.find(n=>n.includes('_S')) || '条件切片'].filter(Boolean).join(' · ');
    }
    const row = {id,name,kind,layer,status,placeId,path,rawBlocker,custom:Boolean(detail.customText),isMaterial:kind==='material',
      ...(layer==='TN' && status==='injected' && kind==='material' && !ev.attached && {conditions:selection?.tnRule?.conditions || {}}),
      exclusiveId:exclusive?.id || '',boundPlaceId:(ev.attached || ev.blocker === 'binding_off') ? ev.entityId || placeId : '',
      bindingCategoryId:ev.bindingTarget || fragment?.categoryId || '',fragmentId:fragment?.id || item.materialFragmentId || ''};
    emit(row,detail,ev,fragment,selection);
    // A second location may have paused its own binding while the same text was used elsewhere.
    const shownBindings = new Set(row.status === 'closed' && row.rawBlocker === 'binding_off' ? [row.boundPlaceId] : []);
    for (const binding of relevant) {
      if (!binding.attached || !binding.entityId || binding.conditionsMatched !== true || binding.blocker !== 'binding_off' || shownBindings.has(binding.entityId)) continue;
      shownBindings.add(binding.entityId);
      emit({...row,status:'closed',rawBlocker:'binding_off',boundPlaceId:binding.entityId},detail,binding,fragment);
    }
  }
  for (const [status, places] of [['closed',d.blockedPlaces || []],['injected',d.emittedPlaces || []]]) {
    for (const point of places) {
      const placeId = point.placeId, match = direct.get(placeId) || {};
      emit({id:'place:'+placeId,name:point.displayName || placeName(placeId) || placeId,kind:'place',status,placeId,layer:point.layer,
        path:point.controlGroupIds || [],rawBlocker:point.blocker || ''}, {...point,...match},match);
    }
  }
  for (const block of blocks.values()) {
    if (bodyPlaces.has(block.id)) continue;
    rows.push({id:'place:'+block.id,kind:'place',placeId:block.id,name:block.name,status:'injected',
      source:block.isFocus?'焦点地点':block.role || '关联地点',reason:contextDetails(block)});
  }
  rows.push(...expansionDecisions(expansion,groupLabels,data.canonicalPlaceContexts?.adminNodes,points));
  for (const branch of branches.values()) {
    branch.count = branch.affected.size;
    branch.affectedIds = [...branch.affected.keys()];
    branch.affectedNames = [...branch.affected.values()];
    if (branch.adminId || branch.rawBlocker === 'named_places_off') {
      const first = [...branch.names][0];
      branch.reason = '「'+branch.label+'」全组地点开关已关闭，'+(first ? '拦下了「'+first+'」'+(branch.names.size>1?'等地点':'')+'的资料' : '本轮没有带出这支的地点资料');
    } else {
      const matched = branch.matched.size, attached = branch.count - matched;
      branch.reason = '整个「'+branch.label+'」分支已关闭，'+(matched ? '拦下了本轮原本符合的 '+matched+' 段内容' : '')+
        (matched && attached ? '，另有 ' : '')+(attached ? attached+' 项与本轮地点或聊天直接相关' : '');
    }
    delete branch.affected; delete branch.matched; delete branch.names; delete branch.label;
  }
  if (!blocks.size) return rows;
  const includedPlaces = new Map(rows.filter(row=>row.kind==='place' && row.status==='injected' && blocks.has(row.placeId)).map(row=>[row.placeId,row]));
  return [...Array.from(blocks.keys(),id=>includedPlaces.get(id)).filter(Boolean),...rows.filter(row=>includedPlaces.get(row.placeId)!==row)];
}
