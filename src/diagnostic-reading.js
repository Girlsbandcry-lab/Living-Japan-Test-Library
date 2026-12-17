import {inputChannelPlaceText} from './traffic-comment.js';
import {readMapAppend,reserveDestinationSpans} from './reserve-chat.js';

// LJ-DIAG-SOURCE: offsets follow the existing channel transformations. Only the winning span leaves the reader.
const origin = Symbol('reading origin');
const normalize = text => text.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g,'').toLocaleLowerCase();
const compact = text => text.trim().replace(/\s+/gu,' ').slice(0,72);

export function priorityReading(blocks,parts,current) {
  let offset=0;
  const tags=blocks.length>1 ? blocks.map(({tagName},i)=>{
    const start=offset, end=start+parts[i].length;
    offset=end+1;
    return {tagName,start,end};
  }) : [];
  const boundary=current?.path==='current_user_tag' ? current.tagNames[0] : '';
  return {text:parts.join('\n'),path:'priority',tagNames:[...new Set(blocks.map(b=>b.tagName))],
    hasPriorityTags:true,...(tags.length || boundary ? {[origin]:{tags,boundary}} : {})};
}

export function readChannelText(entry,layer,semantic=false) {
  const changes=entry.text.includes('<!--') ? [] : null;
  const text=inputChannelPlaceText(entry.text,layer,entry.source==='current_user',changes);
  if (!changes?.length && !semantic) return text;
  const info=entry[origin] ||= {};
  if (semantic) info.semantic=true;
  let shifted=0;
  for (const {kind,start,length,size} of changes || []) {
    const at=start+shifted;
    if (size>1) (info.locations ||= []).push({kind,start:at,end:at+size-1});
    for (const tag of info.tags || []) {
      if (tag.start>at) tag.start+=size-length;
      if (tag.end>at) tag.end+=size-length;
    }
    shifted+=size-length;
  }
  if ((layer==='EX' || layer==='IN') && entry.source==='current_user' && info.locations?.length) {
    const target=info.locations.at(-1);
    const raw=changes.findLast(change=>change.size>1);
    if (raw.kind==='traffic') target.comment=entry.text.slice(raw.start,raw.start+raw.length);
    entry.protectedDestination=text.slice(target.start,target.end);
    Object.defineProperty(entry,reserveDestinationSpans,{value:[target]});
    if (info.locations.length>1) return ' '.repeat(target.start)+text.slice(target.start);
  }
  return text;
}

export function cardReading(entry,start,end) {
  const info=entry[origin];
  if (!info?.tags?.length) return {};
  const tag=info.tags.find(span=>span.start<=start && end<=span.end);
  const tags=tag ? [{tagName:tag.tagName,start:0,end:end-start}] : [];
  return {[origin]:{...info,tags}};
}

export function readingDetails(entry,position,end,literal=false) {
  if (!entry) return {};
  const info=entry[origin];
  const result={};
  if (info?.boundary) result.inputBoundary=info.boundary;
  if (info?.semantic) result.semanticScene=true;
  if (!Number.isInteger(position) || position<0 || !entry.text) return result;
  const text=entry.text;
  const offset=literal ? i=>i : i=>normalize(text.slice(0,i)).length;
  const limit=Number.isInteger(end) && end>position ? end : position+1;
  const contains=span=>offset(span.start)<=position && limit<=offset(span.end);
  const block=info?.tags?.find(contains);
  if (block) result.usedTag=block.tagName;
  const location=info?.locations?.find(contains);
  if (location) result.locationSource=location.kind;
  if (end>position) {
    const raw=literal || normalize(text.slice(0,end)).length===end ? text : normalize(text);
    const excerpt=compact(raw.slice(position,end));
    if (excerpt) result.excerpt=excerpt;
  }
  return result;
}

// LJ-PILOT-EXPLICIT-PICK · 只在有效地点文字确实打平时使用本次手选，路线只认原注释终点。
const selections=Symbol('map selections');
export function bindMapSelection(catalog,messages,entry) {
  if (entry?.source!=='current_user' || entry[origin]?.semantic) return;
  const destination=entry[origin]?.locations?.at(-1);
  const picks=readMapAppend(catalog,messages,entry.messageIndex,entry.text,destination);
  if (!picks.length) return;
  entry[selections]=picks.map(pick=>{
    const end=pick.start+pick.text.length;
    return {id:pick.id,start:normalize(entry.text.slice(0,pick.start)).length,
      end:normalize(entry.text.slice(0,end)).length,whole:end===entry.text.length || /[\s\p{P}\p{S}]/u.test(entry.text[end])};
  });
}

export function selectedMapId(entry,start,end) {
  return entry[selections]?.find(p=>p.whole && p.start<=start && p.end===end)?.id;
}

export function markAppendedPlace(entry,matches) {
  if (entry?.source!=='current_user' || !matches?.some(m=>m.source?.source==='current_user' && !m.source.locationSource && !m.source.semanticScene)) return;
  const picks=entry[selections] || [];
  for (const match of matches) {
    const s=match.source;
    if (s?.source!=='current_user' || s.locationSource || s.semanticScene) continue;
    const confirmed=picks.some(p=>p.id===match.id && Number.isInteger(match.position) && Number.isInteger(match.triggerEnd) &&
      p.start<=match.position && match.triggerEnd<=p.end);
    if (confirmed) s.locationSource='append';
  }
}
