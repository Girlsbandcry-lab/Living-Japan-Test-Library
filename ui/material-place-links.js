import {matchesRegionFilter} from '../src/region-browse-order.js';

// LJ-R67-REVERSE: one place per subject, one exact target per manually linked slice.
export function bindingTargets(node, summary) {
  const {base,slices}=summary;
  const independent = node.environmentSubject && (base || slices[0])?.fragment.subjectId;
  const owner = independent || node.categoryId;
  const sliceIds = node.layer==='IN' || node.layer==='EX' ? slices.map(p=>p.fragment.id) : [];
  return {owner,sliceIds};
}

export function linkedPlaces(reader,{owner,sliceIds},onlySlice) {
  const rows=new Map(), counts=new Map(),pausedOwners=new Set();
  for(const key of onlySlice ? [owner,onlySlice] : [owner,...sliceIds]) {
    if(!key)continue;
    const places=reader?.boundPlacesForCategory?.(key) || [];
    if(key===owner && sliceIds.length)for(const p of places)if(p.enabled===false)pausedOwners.add(p.id);
    if(onlySlice && key!==onlySlice)continue;
    counts.set(key,places.length);
    for(const place of places){
      let line=rows.get(place.id);
      if(!line)rows.set(place.id,line={id:place.id,links:0,paused:0,ownerOff:pausedOwners.has(place.id)});
      line.links++;
      if(place.enabled===false)line.paused++;
    }
  }
  return {rows,counts};
}

// A personal type can only be assigned in a place edit. Counting it never requires opening region packs.
export function classifiedPlaces(data, typeIds, visibility) {
  const selected = new Set(typeIds), rows = new Map();
  for (const table of [data.placeEdits?.created, data.placeEdits?.overrides]) {
    for (const [id, place] of Object.entries(table || {})) {
      if (selected.has(place.typeId) && (!visibility || visibility.acceptsPlace(place))) rows.set(id,{id,asCategory:true});
    }
  }
  return rows;
}

export function relationLabel(row) {
  if(!row)return '';
  if(row.asCategory)return '用作分类';
  const count=row.links>1?'手挂 '+row.links+' 项':'手挂';
  return count+(row.ownerOff?' · 本处主体已停':row.paused===row.links?' · 本处暂停':row.paused?' · 部分暂停':'');
}

export async function linkedPlacePage(catalog,rows,offset,filter,bodyIds) {
  const places=[...rows.values()];
  const resolve=place=>catalog.browseNode(place.id);
  const limit=48;
  const inspect=filter?.oneLiner || filter?.packCodes?.length || filter?.hideAdultPlaces;
  const filtered=inspect
    ? (await Promise.all(places.map(resolve))).filter(p=>p && matchesRegionFilter(p,filter,bodyIds?.has(p.id)))
    : places;
  const total=filtered.length;
  offset=Math.min(offset,Math.max(0,Math.floor((total-1)/limit)*limit));
  const batch=filtered.slice(offset,offset+limit);
  const page=inspect ? batch : await Promise.all(batch.map(resolve));
  const items=page.filter(Boolean);
  return {items,offset,total,hasMore:offset+limit<total,missing:batch.length-items.length};
}
