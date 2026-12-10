import { structuredSceneFields } from './structured-scene-fields.js';
import { registeredAliasesOf } from './place-surface-names.js';
import { normalizeSearchText } from './search-text.js';
import { readStoryFloor } from './chat-story-floor.js';
import { maskGeoComments } from './traffic-comment.js';

const pending = new WeakMap();
const localDistrict = new Set(['city','ward','special_ward','town','village']);
const containerKinds = new Set(['facility','facility_section','street','neighborhood','station','life_area']);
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

function qualifierNames(admin,parent,nodes) {
  const names = new Set();
  const add = node=>{
    for (const name of [node?.name,node?.label,...(node?.searchAliases || [])]) if (name) names.add(name);
  };
  for (const id of admin?.adminPath || []) add(nodes[id]);
  add(nodes[admin?.id]);
  if (admin?.evidence?.trigger) names.add(admin.evidence.trigger);
  add(parent);
  return [...names].sort((a,b)=>b.length-a.length);
}

function removeQualifiers(value,names) {
  let rest = value, prefix;
  while ((prefix = names.find(name=>rest.startsWith(name) && rest.length>name.length))) {
    rest = rest.slice(prefix.length).replace(/^[\s·・/／|｜>＞的]+/u,'');
  }
  return rest;
}

function fieldParent(value,candidates,context,admin,nodes) {
  const containers = candidates.filter(row=>(row.hasChildren || row.childCount>0 || row.livingAreaRole || containerKinds.has(row.kind)) &&
    (!localDistrict.has(admin?.kind) || row.adminNodeId===admin.id || row.adminPath?.includes(admin.id)));
  const rest = removeQualifiers(value,qualifierNames(admin,null,nodes));
  const explicit = containers.map(row=>{
    const length = Math.max(0,...[row.name,...registeredAliasesOf(row)].filter(name=>name && rest.startsWith(name) &&
      rest.length>name.length).map(name=>name.length));
    return {row,length};
  }).filter(hit=>hit.length).sort((a,b)=>b.length-a.length);
  if (explicit.length) return explicit.filter(hit=>hit.length===explicit[0].length).map(hit=>hit.row);
  return containers.filter(row=>context.directPlaceIds.includes(row.id));
}

const sameEntry = (a,b) => a?.messageIndex===b?.messageIndex && a?.source===b?.source;
const normalized = text => text.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/gu,'').toLocaleLowerCase();

export async function resolveScopedReserveMatch({entries,candidates,catalog,nodes,match,ordinary}) {
  if (!catalog.resolveReserveInScope && !pending.has(catalog)) return {diagnostics:ordinary};
  const ordinaryIndex = entries.findIndex(entry=>sameEntry(entry,ordinary.selectedEntry));
  const batch = pending.get(catalog);
  for (let i=0; i<entries.length && (ordinaryIndex<0 || i<=ordinaryIndex); i++) {
    const entry = entries[i];
    const locationFields = structuredSceneFields(entry.text).filter(field=>
      field.kind==='location' || field.kind==='destination');
    const fields = locationFields.filter(field=>field.value);
    const manual = batch && batch.key===chatKey(batch.readContext()) && entry.source==='current_user' &&
      entry.messageIndex===batch.messageIndex ? batch.items : [];
    if (!fields.length && !manual.length) continue;
    const choices = new Map();
    const evidence = [];
    const offer = (row,start,end,manualSelection=false)=>{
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
      evidence.push({id:row.id,start:startPosition,end:endPosition,term});
    };
    for (const pick of manual) {
      const start = entry.text.lastIndexOf(pick.text);
      if (start<0 || await catalog.reserveStatus?.(pick.id)!=='installed') continue;
      offer(await catalog.resolve(pick.id),start,start+pick.text.length,true);
    }
    const tail = entries.slice(i+1);
    for (const field of fields) {
      if (!catalog.resolveReserveInScope) break;
      // The ordinary match already uses the last location field even when Time or Weather follows it.
      const context = i===0 && field===locationFields.at(-1) ? ordinary : match([{...entry,text:entry.text.slice(0,field.end)},...tail]);
      if (context.ambiguousAdministrativeContext || context.ambiguousPlaceIds?.length) continue;
      const admin = context.activeAdministrativeContext;
      let parents = fieldParent(field.value,candidates,context,admin,nodes);
      if (!parents.length && !admin && !context.directPlaceIds.length && tail.length) {
        const previous = match(tail);
        if (!previous.ambiguousAdministrativeContext && !previous.ambiguousPlaceIds?.length)
          parents = fieldParent('',candidates,previous,null,nodes);
      }
      if (parents.length>1) continue;
      const parent = parents[0];
      const adminNodeId = localDistrict.has(admin?.kind) ? admin.id : undefined;
      if (!adminNodeId && !parent) continue;
      const scope = {...(adminNodeId ? {adminNodeId} : {}), ...(parent ? {parentId:parent.id} : {})};
      const raw = field.value;
      const name = removeQualifiers(raw,qualifierNames(admin,parent,nodes));
      const full = await catalog.resolveReserveInScope(raw,scope);
      if (full) offer(full,field.valueStart,field.end);
      else if (name && name!==raw) offer(await catalog.resolveReserveInScope(name,scope),field.end-name.length,field.end);
    }
    if (!choices.size) continue;
    const rows = [...choices.values()].map(choice=>choice.row);
    const result = match(entries.map((item,j)=>j===i ? {...entry,scopedReserveEvidence:evidence} : item),rows);
    const eligible = hit => sameEntry(hit.source,entry) &&
      choices.get(hit.id)?.spans.some(([start,end])=>hit.position===start && hit.triggerEnd===end);
    if (result.matches?.some(eligible) && result.matches.every(hit=>!choices.has(hit.id) || eligible(hit)))
      return {diagnostics:result,rows};
  }
  return {diagnostics:ordinary};
}
