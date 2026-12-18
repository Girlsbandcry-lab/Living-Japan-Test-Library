import {diagnosticEntries} from './diagnostic-entries.js';
import {placeEditionLabel} from '../src/place-prose-sources.js';

const controls = {'下辖地点':'members','附近场所':'peers','附近片区':'parentPeersEnabled','附近区域':'grandparentPeersEnabled','附近大圈':'outerAreaEnabled'};
const byId = (rows,key) => new Map((rows || []).map(row=>[row[key],row]));
const placeKey = id => 'place:'+id;
const spatial = row => row.layer==='IN' || row.layer==='EX';

// LJ-R68-RESULTS: count only actual output, matched switches and missing bodies. Keep candidate explanations separate.
export function diagnosticResults(record, options={}) {
  if (!record || ['error','aborted_by_user','macro_not_expanded','macro_dropped'].includes(record.status)) return [];
  const d=record.diagnostics || {}, expansion=d.livingAreaExpansion || {}, pipeline=d.materialPipeline || {};
  if (d.detailLevel==='basic' || d.switchSnapshot?.masterEnabled===false || d.reason==='master_off' || d.placeMatch?.stopReason==='master_disabled') return [];
  const raw=diagnosticEntries(record,options);
  const blocks=byId(expansion.outputContexts,'id'), focus=byId(d.emittedPlaces,'placeId');
  const contexts=byId(pipeline.contexts,'entityId'), owners=byId(expansion.placedMaterials,'packageId');
  const blocked=new Set((d.blockedPlaces || []).map(p=>p.placeId));
  const admins=new Set((expansion.sections || []).filter(s=>s.blockers?.administrative_focus).map(s=>s.sourceId));
  const matches=new Map(), selected=byId(pipeline.selected,'packageId');
  const bodies=new Set(), results=[], structures=[], emptyPlaces=new Map(), pausedSwitches=new Map();
  for (const hit of pipeline.evaluated || []) {
    if (hit.conditionsMatched!==true || hit.reason==='alternate_version') continue;
    if (hit.blocker && spatial(hit) && hit.base && hit.attached && hit.entityId) blocked.add(hit.entityId);
    if (!matches.has(hit.packageId)) matches.set(hit.packageId,[]);
    matches.get(hit.packageId).push(hit);
  }
  for (const hit of pipeline.selected || []) {
    const owner=owners.get(hit.packageId);
    if (owner ? hit.entityId===owner.entityId && hit.attached : hit.directKeyword) selected.set(hit.packageId,hit);
  }
  for (const point of focus.values()) if (point.hasBody) bodies.add(point.placeId);
  for (const block of blocks.values()) if (block.isFocus) {
    if (block.hasBody) bodies.add(block.id);
    if (!focus.has(block.id)) focus.set(block.id,{placeId:block.id,displayName:block.name,hasBody:block.hasBody,hasIntroduction:block.hasIntroduction});
  }
  const period=record.kind==='actual'||record.status==='expanded'?'上轮':record.kind==='calendar'?'试算':'本轮';
  for (const row of raw) {
    if (row.status==='unmet' || row.rawBlocker==='administrative_reference_only') continue;
    if (row.kind==='expansion' && !row.hasCandidates) continue;
    if (row.affectedIds) {
      const subject=row.groupId?.startsWith('LJ_MATERIAL_SUBJECT_'), slice=row.groupId?.startsWith('LJ_MATERIAL_SCOPE_');
      if (subject || slice) row.name=row.name.replace(/（全组）$/u,'');
      row.source=subject?'词条关闭':slice?'切片关闭':'整组关闭';
      row.reason=period+'影响 '+row.count+' 项';
      for (const id of row.affectedIds) if (id.startsWith('place:')) blocked.add(id.slice(6));
    }
    if (row.kind==='place' && row.placeId) {
      const id=row.placeId, point=focus.get(id), block=blocks.get(id);
      if (row.status==='closed') blocked.add(id);
      if (row.status==='empty') { emptyPlaces.set(id,row); continue; }
      if (row.status==='injected') {
        if (point && !point.hasBody || block && !block.hasBody) continue;
        bodies.add(id);
        row.source='独立正文';
        row.reason=block?.role || '焦点地点';
      }
    }
    if (row.kind==='material') {
      const evidence=matches.get(row.id) || [], hit=selected.get(row.id);
      if (row.status==='empty' && evidence.some(e=>e.bodyUnloaded)) continue;
      const proof=row.status==='injected' && hit ?
        evidence.find(e=>e.allowed!==false && e.entityId===hit.entityId && e.keyword===hit.keyword && e.attached===hit.attached) :
        evidence.find(e=>e.blocker===row.rawBlocker && (!row.boundPlaceId || row.boundPlaceId===e.entityId));
      const fragment=options.data?.materialLibrary?.fragments?.[row.fragmentId];
      const base=proof?.base ?? Boolean(fragment?.ownBody || fragment?.standingBody || fragment?.environmentRole==='base');
      const entityId=proof?.entityId || hit?.entityId || row.boundPlaceId;
      const targetId=proof?.bindingTarget || fragment?.subjectId || row.bindingCategoryId;
      const paused=(pipeline.pausedBindings || []).find(b=>b.entityId===entityId && b.targetId===targetId);
      if (row.status==='closed') {
        row.source=proof?.typeReference?'同类补充':proof?.attached?'本处手挂':proof?.keyword?'关键词命中':'单项关闭';
        row.reason='条件符合，词条或切片已关闭';
      }
      if (row.status==='injected') {
        if (spatial(row) && base && hit?.attached && entityId) bodies.add(entityId);
        if (hit?.typeReference) row.source='同类补充';
        else if (hit?.attached) row.source='本处手挂';
        else if (hit?.directKeyword) {
          row.source='独立激活词';
          row.reason=proof?.trigger?'命中「'+proof.trigger+'」':'命中独立激活词';
        } else if (hit?.calendar || hit?.regional) row.source='地区自动';
        if (paused && paused.source==='manual') Object.assign(row,{pausedBinding:true,pausedPlaceId:entityId,pausedTargetId:paused.targetId});
      }
      if (row.status==='closed' && row.rawBlocker==='binding_off') {
        if (hit?.entityId===entityId && raw.some(r=>r.id===row.id && r.status==='injected')) continue;
        row.source=paused?.source==='automatic'?'同类补充暂停':'本处暂停';
        row.reason=(contexts.get(entityId)?.name || '本地点')+' · '+(paused?.source==='automatic'?'自动补充已关闭':'手动挂接已暂停');
        if (paused?.bindingId) {
          const branch=pausedSwitches.get(paused.bindingId);
          if (branch) {
            branch.affectedIds ||= [branch.id];
            branch.affectedNames ||= [branch.name];
            branch.affectedIds.push(row.id);
            branch.affectedNames.push(row.name);
            branch.count=branch.affectedIds.length;
            branch.name=proof?.bindingName || branch.name;
            continue;
          }
          pausedSwitches.set(paused.bindingId,row);
        }
      }
    }
    results.push(row);
  }

  // Only the rendered introduction and named lists constitute a separate place structure.
  for (const block of blocks.values()) {
    const lists=(block.lists || []).filter(l=>l.count>0);
    if (!lists.length && !block.hasIntroduction) continue;
    const labels=lists.map(l=>l.label+'·'+l.count);
    if (block.hasIntroduction) labels.unshift('本层介绍');
    structures.push({id:'structure:'+block.id,kind:'expansion',status:'injected',placeId:block.id,name:block.name,
      source:block.isFocus?'地点展开':block.role || '上级地点',reason:labels.join(' · '),lists,role:block.role,
      expansionControl:controls[lists[0]?.label] || (block.isFocus?'currentSummary':'parentEnabled')});
  }
  for (const [id,point] of focus) {
    const context=contexts.get(id);
    if (context?.administrative || context?.climateOnly || context?.hidden || admins.has(id) || blocked.has(id) || bodies.has(id)) continue;
    const name=point.displayName || context?.name || blocks.get(id)?.name;
    if (!name) continue;
    const off=d.switchSnapshot?.placeSwitches?.[id]===false;
    emptyPlaces.set(id,{id:placeKey(id),kind:'place',placeId:id,name:name+' · 正文',
      status:off?'closed':'empty',rawBlocker:off?'package_off':'',source:'焦点地点',
      reason:off?'地点独立正文已关闭':'未设独立正文或可用的通用正文'});
  }
  for (const [id,row] of emptyPlaces) {
    if (!blocked.has(id) && !bodies.has(id) && !admins.has(id) && !contexts.get(id)?.hidden) results.push(row);
  }
  for (const id of expansion.directPlaceIds || []) {
    const context=contexts.get(id);
    if (context?.hidden && !blocked.has(id)) results.push({id:placeKey(id),kind:'place',placeId:id,
      name:context.name,status:'closed',rawBlocker:'hidden',source:'隐藏地点',reason:'这个地点已隐藏'});
  }
  const rows=[...structures,...results];
  if (d.proseEditions) for (const row of rows) {
    const edition=d.proseEditions[row.id];
    const parts=row.affectedIds?.map(id=>d.proseEditions[id]).filter(Boolean) || (edition ? [edition] : []);
    if (!parts.length) continue;
    const references=new Set(parts.flatMap(p=>[...(p.numbers || []),...(p.ancestors || [])]));
    if (references.size) row.numberRefs=[...references];
    if (edition?.numbers?.length && !row.affectedIds) row.numbers=edition.numbers;
    if (row.status!=='injected' || !edition?.source) continue;
    const source=edition.source;
    row.editionLabel=source.key==='local' && source.title!=='自建' ? '本地改稿' : placeEditionLabel(source);
    if (source.key==='official') row.editionLabel=[row.editionLabel,source.authorId,source.version && '第'+source.version+'版'].filter(Boolean).join(' · ');
    if (source.origin) row.editionLabel+=' · 原稿 '+placeEditionLabel(source.origin);
    if (row.kind==='expansion') row.editionLabel='一句话介绍 · '+row.editionLabel;
  }
  return rows;
}
