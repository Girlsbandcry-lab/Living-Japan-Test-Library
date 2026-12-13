import { structuredSceneFields } from './structured-scene-fields.js';
import { directSpaceParentIds, registeredAliasesOf } from './place-surface-names.js';
import { normalizeSearchText } from './search-text.js';
import { readStoryFloor } from './chat-story-floor.js';
import { maskGeoComments } from './traffic-comment.js';

const pending = new WeakMap();
// LJ-R69-RESERVE-DESTINATION: only the destination spans survive, never the origin, route or surrounding prose.
export const reserveDestinationSpans = Symbol('reserve destination spans');
const localDistrict = new Set(['city','ward','special_ward','town','village']);
const containerKinds = new Set(['facility','facility_section','street','neighborhood','station','life_area','living_area']);
const chatKey = host => host.getCurrentChatId?.() ?? host.chatId ?? host.chat;

// LJ-R49-SCOPED-RESERVE: explicit selections belong to their chat and input, while field matches belong to their span.
export function rememberReserveAppend(catalog, entity, text, readContext) {
  if (!catalog || !entity?.id || !text) return;
  const host = readContext(), key = chatKey(host), messageIndex = host.chat?.length;
  if (key == null || !Number.isInteger(messageIndex)) return;
  let batch = pending.get(catalog);
  if (batch?.key !== key || batch.messageIndex !== messageIndex) {
    batch = {key,messageIndex,readContext,items:[]};
    pending.set(catalog,batch);
  }
  batch.items.push({id:entity.id,text});
}

// LJ-3.4-MAP-APPEND: the selected identity only follows its own chat floor while the appended label is still present.
export function readMapAppend(catalog,chat,userIdx,visibleFloor) {
  const batch = pending.get(catalog), floor = readStoryFloor(chat?.[userIdx]);
  if (!batch || batch.messageIndex!==userIdx || batch.key!==chatKey(batch.readContext()) || floor?.role!=='user') return [];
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

function qualifierNames(admin,nodes) {
  const names = new Set();
  const add = node=>{
    for (const name of [node?.name,node?.label,...(node?.searchAliases || [])]) if (name) names.add(name);
  };
  for (const id of admin?.adminPath || []) add(nodes[id]);
  add(nodes[admin?.id]);
  if (admin?.evidence?.trigger) names.add(admin.evidence.trigger);
  return [...names].sort((a,b)=>b.length-a.length);
}

const separator = /^[\s·・/／|｜>＞›]+/u;
function removeQualifiers(value,names,compact=false) {
  let rest = value, index;
  while ((index = names.findIndex(name=>rest.startsWith(name) && rest.length>name.length &&
    (compact || separator.test(rest.slice(name.length))))) >= 0) {
    const [prefix] = names.splice(index,1);
    rest = rest.slice(prefix.length).replace(compact ? /^[\s·・/／|｜>＞›的]+/u : separator,'');
  }
  return rest;
}

// Follow the same containment path as the address inserted by the map. Keep the last
// parent's spelling too, since a shop's full name can already include its building.
function addressScope(field,candidates,context,nodes) {
  const {value,plain}=field, admin=context.activeAdministrativeContext;
  const adminNodeId = localDistrict.has(admin?.kind) ? admin.id : undefined;
  const containers = candidates.filter(row=>(row.hasChildren || row.childCount>0 || row.livingAreaRole || containerKinds.has(row.kind)) &&
    (!adminNodeId || row.adminNodeId===adminNodeId || row.adminPath?.includes(adminNodeId)));
  const local = removeQualifiers(value,qualifierNames(admin,nodes));
  let name=local, parent, beforeParent;
  const seen=new Set();
  while (name) {
    const hits=[];
    for (const row of containers) {
      if (seen.has(row.id) || parent && !directSpaceParentIds(row).includes(parent.id)) continue;
      const prefix=[row.name,...registeredAliasesOf(row)].filter(label=>label && name.startsWith(label) &&
        name.length>label.length && separator.test(name.slice(label.length))).sort((a,b)=>b.length-a.length)[0];
      if (prefix) hits.push({row,length:prefix.length});
    }
    if (!hits.length) break;
    hits.sort((a,b)=>b.length-a.length);
    if (hits[1]?.length===hits[0].length) return null;
    beforeParent=name;
    parent=hits[0].row;
    seen.add(parent.id);
    name=name.slice(hits[0].length).replace(separator,'');
  }
  if (plain && !parent && !(adminNodeId && local!==value)) return null;
  if (!parent && !plain && local===value) {
    // Only structured fields may inherit a location from another field or floor.
    const inherited=containers.filter(row=>context.directPlaceIds.includes(row.id) &&
      !context.matches?.some(hit=>hit.id===row.id && hit.derivedAreaFallback && value.includes(hit.trigger)));
    if (inherited.length>1) return null;
    parent=inherited[0];
  }
  if (!parent && !adminNodeId) return null;
  const names=new Set([beforeParent,name].filter(Boolean));
  if (!plain && local===value) {
    const compact=removeQualifiers(value,[...qualifierNames(admin,nodes),parent?.name].filter(Boolean),true);
    if (compact) names.add(compact);
  }
  return {scope:{...(adminNodeId ? {adminNodeId} : {}),...(parent ? {parentId:parent.id} : {})},names};
}

// A branch suffix such as 富岡 can look like a different city before its full shop name is loaded.
// Use a rejected parent's explicit address to narrow the lookup, then recheck the unmodified input.
function leadingAddress(field,context,entry,match) {
  for (const hit of context.administrativeRejections || []) {
    if (!hit.trigger || hit.reason!=='administrative_context_mismatch') continue;
    const index=field.value.indexOf(hit.trigger);
    if (index<=0 || !separator.test(field.value[index-1]) || !separator.test(field.value.slice(index+hit.trigger.length))) continue;
    const prefix=field.value.slice(0,index).trimEnd();
    const head=match([{...entry,text:prefix}]);
    if (head.activeAdministrativeContext?.id===hit.administrativeId && head.activeAdministrativeContext.name===prefix) return head;
  }
  return context;
}

function pastedAddresses(text) {
  const fields=[];
  for (const line of text.matchAll(/[^\r\n]+/gu)) {
    const value=line[0].trim();
    if (!/[\s·・/／|｜>＞›]/u.test(value)) continue;
    const valueStart=line.index+line[0].indexOf(value);
    fields.push({value,valueStart,end:valueStart+value.length,plain:true});
  }
  return fields;
}

const sameEntry = (a,b) => a?.messageIndex===b?.messageIndex && a?.source===b?.source;
const normalized = text => text.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/gu,'').toLocaleLowerCase();

export async function resolveScopedReserveMatch({entries,candidates,catalog,nodes,match,ordinary}) {
  if (!catalog.resolveReserveInScope && !pending.has(catalog)) return {diagnostics:ordinary};
  const ordinaryIndex = entries.findIndex(entry=>sameEntry(entry,ordinary.selectedEntry));
  const batch = pending.get(catalog);
  for (let i=0; i<entries.length && (ordinaryIndex<0 || i<=ordinaryIndex); i++) {
    const entry = entries[i];
    const locationFields = entry[reserveDestinationSpans]?.map(({start,end})=>({
      value:entry.text.slice(start,end),valueStart:start,end
    })) ?? structuredSceneFields(entry.text).filter(field=>field.kind==='location' || field.kind==='destination');
    const fields = locationFields.filter(field=>field.value);
    const manual = batch && batch.key===chatKey(batch.readContext()) && entry.source==='current_user' &&
      entry.messageIndex===batch.messageIndex ? batch.items : [];
    if (!locationFields.length && entry.source==='current_user' && !entry[reserveDestinationSpans] &&
        !manual.some(pick=>entry.text.includes(pick.text))) fields.push(...pastedAddresses(entry.text));
    if (!fields.length && !manual.length) continue;
    const choices = new Map();
    const evidence = [];
    const offer = (row,start,end,manualSelection=false,plain=false)=>{
      if (!row) return;
      row = candidates.find(candidate=>candidate.id===row.id) || row;
      const value = normalized(entry.text.slice(start,end));
      const terms = [row.name,...registeredAliasesOf(row)].filter(term=>term &&
        (term===row.name || normalized(term)!==normalized(row.originalName || ''))).map(normalized);
      if (row.originalName && value===normalized(row.originalName) && value!==normalized(row.name)) return;
      const term = manualSelection ? terms.sort((a,b)=>b.length-a.length).find(name=>value.endsWith(name))
        : terms.some(name=>normalizeSearchText(name)===normalizeSearchText(value)) ? value : null;
      if (!term) return;
      const endPosition = normalized(entry.text.slice(0,end)).length, startPosition=endPosition-term.length;
      if (!choices.has(row.id)) choices.set(row.id,{row,spans:[]});
      choices.get(row.id).spans.push([startPosition,endPosition]);
      evidence.push({id:row.id,start:startPosition,end:endPosition,term,plain});
    };
    for (const pick of manual) {
      const start = entry.text.lastIndexOf(pick.text);
      if (start<0 || await catalog.reserveStatus?.(pick.id)!=='installed') continue;
      offer(await catalog.resolve(pick.id),start,start+pick.text.length,true);
    }
    const tail = entries.slice(i+1);
    for (const field of fields) {
      if (!catalog.resolveReserveInScope) break;
      const initial = field.plain || (i===0 && field===locationFields.at(-1))
        ? ordinary : match([{...entry,text:entry.text.slice(0,field.end)},...tail]);
      const context=leadingAddress(field,initial,entry,match);
      if (context.ambiguousAdministrativeContext || context.ambiguousPlaceIds?.length) continue;
      let target=addressScope(field,candidates,context,nodes);
      if (!target && !field.plain && !context.activeAdministrativeContext && !context.directPlaceIds.length && tail.length) {
        const previous=match(tail);
        if (!previous.ambiguousAdministrativeContext && !previous.ambiguousPlaceIds?.length)
          target=addressScope(field,candidates,{...previous,activeAdministrativeContext:null},nodes);
      }
      if (!target) continue;
      for (const name of target.names) {
        const scope=field.plain ? {...target.scope,addressPrefix:true} : target.scope;
        const row=await catalog.resolveReserveInScope(name,scope);
        if (!row) continue;
        const start=field.end-name.length;
        let end=field.end;
        if (field.plain) {
          const label=[row.name,...registeredAliasesOf(row)].filter(term=>term && normalized(name).startsWith(normalized(term)))
            .sort((a,b)=>b.length-a.length)[0];
          if (!label) continue;
          end=start+label.length;
        }
        offer(row,start,end,false,field.plain);
        break;
      }
    }
    if (!choices.size) continue;
    const rows = [...choices.values()].map(choice=>choice.row);
    const result = match(entries.map((item,j)=>j===i ? {...entry,scopedReserveEvidence:evidence} : item),rows);
    const eligible = hit => sameEntry(hit.source,entry) &&
      choices.get(hit.id)?.spans.some(([start,end])=>hit.position===start && hit.triggerEnd===end);
    if (result.matches?.some(eligible) && result.matches.every(hit=>!choices.has(hit.id) || eligible(hit))) {
      for (const hit of result.matches) if (eligible(hit) && evidence.some(e=>e.plain && e.id===hit.id && e.start===hit.position))
        hit.source.locationSource='address';
      return {diagnostics:result,rows};
    }
  }
  return {diagnostics:ordinary};
}
