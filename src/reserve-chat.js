import { structuredSceneFields, semanticDestinationText } from './structured-scene-fields.js';
import { declaredPlaceNames, directSpaceParentIds, registeredAliasesOf } from './place-surface-names.js';
import { normalizeSearchText, matchesWholeField } from './search-text.js';
import { createSmartTextScanner } from './smart-name-folding.js';
import { readStoryFloor } from './chat-story-floor.js';
import { maskGeoComments } from './traffic-comment.js';

const pending = new WeakMap();
// LJ-R69-RESERVE-DESTINATION: only the destination spans survive, never the origin, route or surrounding prose.
export const reserveDestinationSpans = Symbol('reserve destination spans');
const localDistrict = new Set(['city','ward','special_ward','town','village']);
const containerKinds = new Set(['facility','facility_section','street','neighborhood','station','life_area','living_area']);
const chatKey = host => host.getCurrentChatId?.() ?? host.chatId ?? host.chat;

// LJ-R49-SCOPED-RESERVE: explicit selections belong to their chat and input, while field matches belong to their span.
export function rememberReserveAppend(catalog, entity, text, readContext, kind='append') {
  if (!catalog || !entity?.id || !text) return;
  const host = readContext(), key = chatKey(host), messageIndex = host.chat?.length;
  if (key == null || !Number.isInteger(messageIndex)) return;
  let batch = pending.get(catalog);
  if (batch?.key !== key || batch.messageIndex !== messageIndex) {
    batch = {key,messageIndex,readContext,items:[]};
    pending.set(catalog,batch);
  }
  if (kind==='traffic') batch.route={id:entity.id,text};
  else batch.items.push({id:entity.id,text});
}

// LJ-3.4-MAP-APPEND: the selected identity only follows its own chat floor while the appended label is still present.
export function readMapAppend(catalog,chat,userIdx,visibleFloor,destination) {
  const batch = pending.get(catalog), floor = readStoryFloor(chat?.[userIdx]);
  if (!batch || batch.messageIndex!==userIdx || batch.key!==chatKey(batch.readContext()) || floor?.role!=='user') return [];
  if (destination) {
    const {route}=batch;
    return route && destination.kind==='traffic' && destination.comment===route.text && !catalog.isPlaceHidden?.(route.id)
      ? [{id:route.id,start:destination.start,text:visibleFloor.slice(destination.start,destination.end)}] : [];
  }
  const visible = maskGeoComments(visibleFloor ?? floor.text);
  const found = [];
  // A shorter address can also occur inside a longer, separately appended address.
  const picks = batch.items.slice().reverse().sort((a,b)=>b.text.length-a.text.length);
  for (const pick of picks) {
    if (catalog.isPlaceHidden?.(pick.id)) continue;
    for (let from=visible.length;from>=0;) {
      const start=visible.lastIndexOf(pick.text,from), end=start+pick.text.length;
      if (start<0) break;
      if (!found.some(span=>start<span.end && end>span.start)) {
        found.push({start,end,pick});
        break;
      }
      from=start-1;
    }
  }
  return found.sort((a,b)=>a.start-b.start).map(({start,pick})=>({...pick,start}));
}

const separator = /^[\s·・/／|｜>＞›〉→]+/u;
const skipGap=(value,compact)=>value.replace(compact ? /^[\s·・/／|｜>＞›〉→的]+/u : separator,'');

// LJ-PILOT-RESERVE-TREE · 按已经认出的行政路径顺读，某一级只消费一次，保留下层开头的同名词。
function localPart(value,admin,nodes,compact,roots,containers=[]) {
  if (!admin) return value;
  let rest=value;
  const path=[...new Set([...(admin.adminPath || []),admin.id])].map(id=>nodes[id]).filter(Boolean);
  const scanner=createSmartTextScanner([value]);
  const terms=node=>[node.name,node.label,...(node.searchAliases || []),node.id===admin.id && admin.evidence?.trigger]
    .filter(Boolean).flatMap(word=>[word,...scanner.matchedRawSpans(word)]);
  for (const [index,node] of path.entries()) {
    const id=node.id;
    const prefix=terms(node).filter(word=>rest.startsWith(word) && rest.length>word.length &&
        (compact || separator.test(rest.slice(word.length)))).sort((a,b)=>b.length-a.length)[0];
    if (!prefix) continue;
    if (path.slice(index+1).some(child=>terms(child).some(word=>word.length>prefix.length && rest.startsWith(word)))) continue;
    if (containers.some(row=>row.name?.length>prefix.length && rest.startsWith(row.name))) break;
    const tail=rest.slice(prefix.length);
    rest=skipGap(tail,compact);
    if (roots) {
      // LJ-RESERVE-ALIAS · 登记简称也可能是街区名或店名开头。保留它前面已认出的县、市范围。
      if (separator.test(tail) && !node.searchAliases?.some(alias=>alias===prefix ||
          scanner.matchedRawSpans(alias).includes(prefix))) roots.length=0;
      if (node?.kind==='prefecture' || node?.kind==='city') roots.push({id,local:rest});
    }
  }
  return rest;
}

// Follow the same containment path as the address inserted by the map. Keep the last
// parent's spelling too, since a shop's full name can already include its building.
function addressScope(field,candidates,context,nodes) {
  const {value,plain}=field, admin=context.activeAdministrativeContext;
  const adminNodeId = localDistrict.has(admin?.kind) ? admin.id : undefined;
  const containers = candidates.filter(row=>(row.hasChildren || row.childCount>0 || row.livingAreaRole || containerKinds.has(row.kind)) &&
    (!admin || row.adminNodeId===admin.id || (row.adminPath || nodes[row.adminNodeId]?.adminPath)?.includes(admin.id)));
  const local=localPart(value,admin,nodes,!plain,null,containers);
  let name=local, parents=[], beforeParent, outerParents=[];
  const seen=new Set();
  while (name) {
    const hits=[];
    for (const row of containers) {
      if (seen.has(row.id) || parents.length && !parents.some(parent=>directSpaceParentIds(row).includes(parent.id) ||
        row.activationParentIds?.includes(parent.id))) continue;
      const declared=declaredPlaceNames(row);
      const prefix=[row.name,...registeredAliasesOf(row),...declared].filter(label=>label && name.startsWith(label) &&
        name.length>label.length && (!plain || separator.test(name.slice(label.length)))).sort((a,b)=>b.length-a.length)[0];
      if (prefix) hits.push({row,length:prefix.length,rank:declared.includes(prefix) ? 2 : Number(prefix===row.name)});
    }
    if (!hits.length) break;
    hits.sort((a,b)=>b.length-a.length || b.rank-a.rank);
    beforeParent=name;
    outerParents=parents;
    parents=hits.filter(hit=>hit.length===hits[0].length && hit.rank===hits[0].rank).map(hit=>hit.row);
    for (const parent of parents) seen.add(parent.id);
    name=skipGap(name.slice(hits[0].length),!plain);
  }
  if (plain && !parents.length && !(adminNodeId && local!==value)) return null;
  if (!parents.length && !plain && local===value) {
    // Only structured fields may inherit a location from another field or floor.
    parents=containers.filter(row=>context.directPlaceIds.includes(row.id));
    if (parents.length>1) return null;
  }
  if (!parents.length && !adminNodeId) return null;
  const names=new Set([beforeParent,name].filter(Boolean));
  const scopeOf=parent=>({parentId:parent.id,
    ...(adminNodeId ? {adminNodeId:parent.adminNodeId || adminNodeId} : {})});
  const lookups=parents.length ? parents.map(parent=>({scope:scopeOf(parent),names})) : [{scope:{adminNodeId},names}];
  // LJ-PILOT-PARENT-WHOLE · 站名也可能是同片区公交点或店名的开头。上一层只核整段表面名。
  for (const parent of outerParents)
    lookups.push({scope:scopeOf(parent),names:[beforeParent],surfaceOnly:true});
  return {lookups,leaf:name,districtName:adminNodeId && local!==value ? local : null};
}

// LJ-RESERVE-HEAD · 店名中的区县不能抢先决定去哪个区查。行首每一级都交原匹配器认，保留重名候选。
function leadingAddress(field,context,entry,match,nodes) {
  if (!context.activeAdministrativeContext && !context.ambiguousAdministrativeContext) return context;
  const {value}=field;
  let head=context;
  for (let i=1; i<value.length; i++) {
    if (!separator.test(value[i])) continue;
    const rest=skipGap(value.slice(i),false);
    const prefix=match([{...entry,text:value.slice(0,i)}]);
    const areas=prefix.activeAdministrativeContext ? [prefix.activeAdministrativeContext] :
      (prefix.ambiguousAdministrativeContext?.candidateIds || []).map(id=>nodes[id]);
    if (!areas.length || !areas.every(area=>localPart(value,area,nodes,false)===rest)) break;
    head=prefix;
    i=value.length-rest.length;
  }
  return head;
}

const addressGap=/[\s·・/／|｜>＞›]/u;
function pastedAddresses(text) {
  const fields=[];
  for (const line of text.matchAll(/[^\r\n]+/gu)) {
    const value=line[0].trim();
    if (!addressGap.test(value)) continue;
    const valueStart=line.index+line[0].indexOf(value);
    fields.push({value,valueStart,end:valueStart+value.length,plain:true});
  }
  return fields;
}

const sameEntry = (a,b) => a?.messageIndex===b?.messageIndex && a?.source===b?.source;
const normalized = text => text.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/gu,'').toLocaleLowerCase();

// LJ-INLINE-ADDRESS · 同行时令后也可直接写地址。仅定位时等长分行，保留原句、上级与词位。
function separateAddress(entry,engine,candidates) {
  if (entry.source!=='current_user' || entry.locationBoundary!=null || entry[reserveDestinationSpans] ||
      !engine?.resolveTimeStateDetailed) return entry;
  const text=entry.text.replace(/[^\r\n]+/gu,line=>{
    if (!addressGap.test(line.trim())) return line;
    const head=line.split(/[>＞›〉→]/u,1)[0].trimEnd();
    if (!/[\s，,。！!？?]/u.test(head)) return line;
    const {spans}=engine.resolveTimeStateDetailed([{...entry,text:head}]);
    let end=0;
    for (const span of Object.values(spans || {}).filter(Boolean).sort((a,b)=>a.index-b.index)) {
      if (span.index>end && !/^[\s，,。！!？?：:]+$/u.test(line.slice(end,span.index))) break;
      end=Math.max(end,span.end);
    }
    const gap=end && /^[\s，,。！!？?：:]+/u.exec(line.slice(end));
    if (!gap) return line;
    const start=end+gap[0].length;
    if (start>=head.length || !addressGap.test(line.slice(start))) return line;
    if (candidates.some(row=>[row.name,...registeredAliasesOf(row),...declaredPlaceNames(row)]
        .some(label=>label?.length>start && line.startsWith(label)))) return line;
    return line.slice(0,start-1)+'\n'+line.slice(start);
  });
  return text===entry.text ? entry : {...entry,text,diagnosticText:entry.diagnosticText ?? entry.text};
}

export async function resolveScopedReserveMatch({entries,candidates,catalog,engine,nodes,match}) {
  entries=entries.map(entry=>separateAddress(entry,engine,candidates));
  const ordinary=match(entries);
  if (!catalog.resolveReserveInScope && !pending.has(catalog)) return {diagnostics:ordinary};
  // LJ-RESERVE-FLOOR · 当前词被前一楼的辖区排除时，仍须核对那一楼已读到的地点。明确转场不回借。
  let ordinaryIndex = entries.findIndex(entry=>sameEntry(entry,ordinary.selectedEntry));
  const chosen=entries[ordinaryIndex];
  if (chosen?.source==='current_user' && !ordinary.directPlaceIds?.length && !ordinary.ambiguousPlaceIds?.length &&
      !ordinary.regionalBarrier && !ordinary.selectedEntry.locationBoundary && ordinary.administrativeRejections?.length &&
      !semanticDestinationText(chosen.text)) {
    const prior=ordinary.administrativeRejections.find(r=>sameEntry(r.source,chosen) &&
      r.administrativeSource?.source==='assistant_history' && r.administrativeSource.locationBoundary)?.administrativeSource;
    if (prior && ordinary.inspected?.some(row=>sameEntry(row,prior)))
      ordinaryIndex=entries.findIndex(entry=>sameEntry(entry,prior));
  }
  const batch = pending.get(catalog);
  for (let i=0; i<entries.length && (ordinaryIndex<0 || i<=ordinaryIndex); i++) {
    const entry = entries[i];
    const locationFields = entry[reserveDestinationSpans]?.map(({start,end})=>({
      value:entry.text.slice(start,end),valueStart:start,end
    })) ?? structuredSceneFields(entry.text).filter(field=>field.kind==='location' || field.kind==='destination');
    const fields = locationFields.filter(field=>field.value);
    const manual = !entry.protectedDestination && batch && batch.key===chatKey(batch.readContext()) && entry.source==='current_user' &&
      entry.messageIndex===batch.messageIndex ? batch.items : [];
    if (!locationFields.length && entry.source==='current_user' && !entry[reserveDestinationSpans] &&
        !manual.some(pick=>entry.text.includes(pick.text))) fields.push(...pastedAddresses(entry.text));
    if (!fields.length && !manual.length) continue;
    const choices = new Map();
    const evidence = [];
    const offer = (row,start,input,{manualSelection=false,plain=false,allowTail=false,prefix=0,surfaceOnly=false}={})=>{
      if (!row) return;
      row = candidates.find(candidate=>candidate.id===row.id) || row;
      const value = normalized(input);
      const terms = [row.name,...(surfaceOnly ? [] : registeredAliasesOf(row))].filter(term=>term &&
        (term===row.name || normalized(term)!==normalized(row.originalName || ''))).map(normalized);
      let term;
      if (manualSelection) term=terms.sort((a,b)=>b.length-a.length).find(name=>value.endsWith(name));
      else if (allowTail) {
        const scanner=createSmartTextScanner([value]);
        term=terms.flatMap(name=>[name,...scanner.matchedRawSpans(name)])
          .filter(label=>value.startsWith(label)).sort((a,b)=>b.length-a.length)[0];
      } else if (terms.some(name=>matchesWholeField(normalizeSearchText(name),normalizeSearchText(value)))) term=value;
      if (!term || term.length<=prefix || row.originalName && term===normalized(row.originalName) && term!==normalized(row.name)) return;
      const startPosition=manualSelection ? normalized(entry.text.slice(0,start+input.length)).length-term.length : normalized(entry.text.slice(0,start)).length;
      const endPosition=startPosition+term.length;
      if (!choices.has(row.id)) choices.set(row.id,{row,spans:[]});
      choices.get(row.id).spans.push([startPosition,endPosition]);
      evidence.push({id:row.id,start:startPosition,end:endPosition,term,plain,surface:matchesWholeField(normalizeSearchText(row.name),normalizeSearchText(term))});
      return true;
    };
    for (const pick of manual) {
      const start = entry.text.lastIndexOf(pick.text);
      if (start<0 || await catalog.reserveStatus?.(pick.id)!=='installed') continue;
      offer(await catalog.resolve(pick.id),start,pick.text,{manualSelection:true});
    }
    const tail = entries.slice(i+1);
    for (const field of fields) {
      if (!catalog.resolveReserveInScope) break;
      const initial = field.plain || (i===0 && field===locationFields.at(-1))
        ? ordinary : match([{...entry,text:entry.text.slice(0,field.end)},...tail]);
      const context=leadingAddress(field,initial,entry,match,nodes);
      const ambiguous=context.ambiguousAdministrativeContext;
      if (ambiguous && !ambiguous.candidateIds?.length) continue;
      const area=context.activeAdministrativeContext;
      const scopes=ambiguous ? ambiguous.candidateIds.filter(id=>nodes[id])
        .map(id=>({...context,activeAdministrativeContext:nodes[id]})) : [context];
      const startsWithParent=value=>candidates.some(row=>row.name && value.startsWith(row.name) &&
        separator.test(value.slice(row.name.length)));
      if (catalog.reserveAreaCandidates && area) {
        const roots=[];
        localPart(field.value,area,nodes,!field.plain,roots);
        let complete=false;
        for (const {id,local} of roots) {
          if (id!==area.id && startsWithParent(local)) scopes.push({directPlaceIds:[],activeAdministrativeContext:nodes[id]});
          const start=field.end-local.length;
          const collect=async value=>{
            let accepted=false;
            for(const row of await catalog.reserveAreaCandidates(value,id))
              if(offer(row,start,value,{plain:field.plain}))accepted=true;
            return accepted;
          };
          // LJ-AREA-PUNCT · 店名本身可能含标点。先核整段，再逐个退去句读，仍须整名相符。
          let whole=local;
          while (whole) {
            if (await collect(whole)) { complete=true; break; }
            if (!/[。．.，,、？！!?；;：:…]$/u.test(whole)) break;
            whole=whole.slice(0,-1).trimEnd();
          }
          if (complete) break;
          // LJ-AREA-WORD · 只核对目录的整段和已认出短名的同一词尾，不遍历前缀。
          const word=normalized(local), offset=normalized(entry.text.slice(0,start)).length;
          const labels=new Set(), level=word.search(/[›〉>]/u);
          if (level>0) labels.add(word.slice(0,level).trimEnd());
          for (const hit of initial.matches || []) {
            const end=hit.triggerEnd-offset;
            if (sameEntry(hit.source,entry) && hit.position>offset && end<word.length)
              labels.add(word.slice(0,end));
          }
          for (const label of labels) if(label) await collect(label);
        }
        if (complete) continue;
      }
      if ((area || ambiguous) && startsWithParent(field.value)) scopes.push({directPlaceIds:[]});
      for (const scopeContext of scopes) {
        let target=addressScope(field,candidates,scopeContext,nodes);
        if (!target && !field.plain && !area && !ambiguous && !context.directPlaceIds.length && tail.length) {
          const previous=match(tail);
          if (!previous.ambiguousAdministrativeContext && !previous.ambiguousPlaceIds?.length)
            target=addressScope(field,candidates,{...previous,activeAdministrativeContext:null},nodes);
        }
        if (!target) continue;
        const allowTail=field.plain || field.kind==='location' || field.kind==='destination';
        for (const {scope,names,surfaceOnly} of target.lookups) {
          for (const name of names) {
            const options={...scope,wholeInDistrict:name===target.districtName,...(allowTail ? {addressPrefix:true}:{}),...(!entry.protectedDestination ? {includeTies:true}:{})};
            const matches=await catalog.resolveReserveInScope(name,options);
            const rows=Array.isArray(matches) ? matches : matches ? [matches] : [];
            const start=field.end-name.length;
            const prefix=normalized(name.slice(0,name.length-target.leaf.length)).length;
            let accepted=false;
            for (const row of rows) if (offer(row,start,name,{plain:field.plain,allowTail,prefix,surfaceOnly})) accepted=true;
            if (accepted) break;
          }
        }
      }
    }
    if (!choices.size) continue;
    const rows = [...choices.values()].map(choice=>choice.row);
    const result = match(entries.map((item,j)=>j===i ? {...entry,scopedReserveEvidence:evidence} : item),rows);
    if (result.ambiguousPlaceIds?.some(id=>choices.has(id))) return {diagnostics:result,rows};
    const eligible = hit => sameEntry(hit.source,entry) &&
      choices.get(hit.id)?.spans.some(([start,end])=>hit.position===start && hit.triggerEnd===end);
    if (result.matches?.some(eligible) && result.matches.every(hit=>!choices.has(hit.id) || eligible(hit))) {
      for (const hit of result.matches) if (eligible(hit) && evidence.some(e=>e.plain && e.id===hit.id && e.start===hit.position))
        hit.source.locationSource='address';
      return {diagnostics:result,rows};
    }
  }
  // LJ-RESERVE-WHOLE · 只有外县行政前缀时，在同名父级下核完整名称。不把前缀再当上级证据。
  const area=ordinary.activeAdministrativeContext;
  const label=area?.evidence?.trigger;
  if (label && catalog.resolveReserveInScope && !ordinary.directPlaceIds.length && !ordinary.ambiguousPlaceIds?.length) {
    const protectedRows=new Map();
    for (const hit of ordinary.suppressedMatches || []) {
      if (hit.triggerTier!=='full' || hit.trigger!==label) continue;
      const owner=candidates.find(row=>row.id===hit.id && row.adminNodeId!==area.id && normalized(row.name || '')===label);
      const source=entries.find(row=>sameEntry(row,hit.source));
      if (!owner || !source) continue;
      const tail=normalized(source.text).slice(hit.position);
      if (!tail.startsWith(label) || !/[\p{L}\p{N}]/u.test(tail[label.length] || '')) continue;
      const rows=await catalog.resolveReserveInScope(tail,{parentId:owner.id,addressPrefix:true,includeTies:true});
      for (const row of rows || []) {
        const name=normalized(row.name || '');
        if (name.length>label.length && tail.startsWith(name)) protectedRows.set(row.id,row);
      }
    }
    if (protectedRows.size) {
      const rows=[...protectedRows.values()];
      return {diagnostics:match(entries,rows),rows};
    }
  }
  return {diagnostics:ordinary};
}
