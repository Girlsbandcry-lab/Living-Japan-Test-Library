import {linkPreview,linkedVenueId,localVenueAnchors,lookupVenue,venueKey,venueLine} from './venue-links.js';
import {surfaceNameOf,registeredActivationNames} from './place-surface-names.js';
import {venueReferenceIds} from './personal-place-aliases.js';

// LJ-R66-VENUE-STORAGE: only explicit personal scope records can acquire a saved link.
export function pendingVenueNames(rows) {
  const names=new Set();
  const add=(labels,links=[])=>{
    for(const name of labels || [])if(name && !links.some(link=>link.name===name))names.add(name);
  };
  for(const {eventPreview:p} of rows){
    for(const [groups,free,links] of [[p.venueScopes,p.placeNames,p.placeLinks],
      [p.defaultVenueScopes,p.defaultPlaceNames,p.defaultPlaceLinks]]){
      const scoped=new Set();
      for(const rule of groups || []){
        const terms=[...(rule.anchors || []),...(rule.names || [])];
        for(const name of terms)scoped.add(name);
        add(terms.filter(name=>!rule.areaNames?.includes(name) && linkedVenueId(rule,name)===undefined));
      }
      add(free?.filter(name=>!scoped.has(name)),links);
    }
  }
  return [...names];
}

// Japanese packs load individual blocks on demand. A single loaded row is not proof of uniqueness.
export async function catalogRows(prepare,names,known=[]) {
  const wanted=new Set(names.map(venueKey)), ids=new Set(known);
  const candidates=!names.length?[]:await (prepare.venueCandidates?prepare.venueCandidates(names):prepare.activationCandidates(names));
  const found=new Map();
  for(const row of candidates) {
    if(![surfaceNameOf(row),...registeredActivationNames(row)].some(name=>name && wanted.has(venueKey(name))))continue;
    ids.add(row.id);
    found.set(row.id,row);
  }
  const rows=await Promise.all([...ids].map(async id=>{
    const row=prepare.resolve ? await prepare.resolve(id) : found.get(id);
    if(!row && found.has(id))throw Error('地点候选尚未读完，待补关联');
    return row;
  }));
  return rows.filter(row=>row && (!found.has(row.id) || [surfaceNameOf(row),...registeredActivationNames(row)].some(name=>name && wanted.has(venueKey(name)))));
}

export function createVenueStorage(){
  let cache;
  return async function prepareLinks(library,data,prepare,{force=false}={}){
    const records=Object.values(library?.fragments || {}).filter(row=>row.eventPreview);
    if(!records.length)return {};
    let venueLinkRows;
    if(prepare?.venueCandidates){
      const names=pendingVenueNames(records);
      const ids=venueReferenceIds(library).filter(id=>!data.canonicalPlaceContexts?.adminNodes?.[id]);
      const stamp=JSON.stringify([names,ids]), revision=prepare.venueRevision?.();
      if(force || cache?.prepare!==prepare || cache.stamp!==stamp || cache.revision!==revision){
        try {
          const rows=await catalogRows(prepare,names,ids);
          cache={prepare,stamp,revision,rows};
        } catch(error) {
          // Never bind a lone visible name after a shard failed. Retry the full lookup on refresh.
          cache=undefined;
          return {venueLinkRows:[],error};
        }
      }
      venueLinkRows=cache.rows;
      data={...data,venueLinkRows};
    }
    let changed=false;
    for(const row of records){
      // LJ-PILOT-VENUE-OWNER · 继承时存的占位值并非活动范围。
      const owner=data.materialLibrary?.fragments?.[row.id]?.regionId || row.regionId;
      const next=linkPreview(row.eventPreview,data,owner);
      if(next===row.eventPreview)continue;
      row.eventPreview=next;
      changed=true;
    }
    return {changed,venueLinkRows};
  };
}

// LJ-R66-PUBLISHED-VENUES: a place edit carries only the identity of the published scopes it would otherwise break.
function* unlinkedTerms(fragment) {
  const p=fragment.eventPreview;
  for(const [groups,free,links] of [['venueScopes','placeNames','placeLinks'],['defaultVenueScopes','defaultPlaceNames','defaultPlaceLinks']]){
    const claimed=new Set();
    const identity=area=>JSON.stringify([fragment.subjectId || fragment.categoryId,fragment.regionId,groups,area]);
    for(const rule of p[groups] || []){
      const scope=identity(rule.area || []);
      if(rule.area?.length && rule.areaId===undefined)yield {scope,rule,name:''};
      for(const name of new Set([...(rule.anchors || []),...(rule.names || [])])){
        claimed.add(name);
        if(name && !rule.areaNames?.includes(name) && linkedVenueId(rule,name)===undefined)
          yield {scope,rule,name,target:rule,key:'links'};
      }
    }
    for(const name of p[free] || [])if(name && !claimed.has(name) && !p[links]?.some(l=>l.name===name))
      yield {scope:identity(null),rule:{},name,target:p,key:links};
  }
}

export async function rememberPublishedVenues(model,patch,data,prepare,personal) {
  const names=row=>[surfaceNameOf(row),...registeredActivationNames(row)].filter(Boolean).map(venueKey);
  const next={...model.builtin,...patch}, kept=new Set(names(next)), moved=next.parentId!==model.values.parentId;
  const lost=new Set(names(model.values).filter(name=>moved || !kept.has(name)));
  if(!lost.size)return;
  const terms=[],wanted=new Set();
  for(const f of Object.values(data.materialLibrary?.fragments || {})){
    if(!f.eventPreview || personal?.fragments?.[f.id]?.eventPreview ||
      !(data.sharedMaterials?.fragments?.[f.id] || data.boardMaterials?.fragments?.[f.id]))continue;
    for(const term of unlinkedTerms(f)){
      if(term.name ? !lost.has(venueKey(term.name)) : !term.rule.area.some(part=>lost.has(venueKey(part))))continue;
      if(term.name){
        wanted.add(term.name);
        // LJ-VENUE-RENAME · 同查主场馆，仍只给实际被改的词留引用。
        for(const anchor of localVenueAnchors(term.rule,term.name))
          if(linkedVenueId(term.rule,anchor)===undefined)wanted.add(anchor);
      }
      terms.push({...term,f});
    }
  }
  if(wanted.size && prepare?.venueCandidates)data={...data,venueLinkRows:await catalogRows(prepare,[...wanted],[])};
  for(const {scope,name,rule,f} of terms){
    const match=lookupVenue(data,rule,name,f.regionId);
    if(match.status!=='linked')continue;
    const descendant=match.id!==model.id;
    if(descendant && (name || !venueLine(data,match.row).some(row=>row.id===model.id)))continue;
    (patch.venueRefs ||= []).push({fragmentId:f.id,scope,name,...(descendant && {targetId:match.id})});
  }
}

// Applied to the merged runtime copy only. An author's own scope always takes priority.
export function projectPublishedVenues(registration,container){
  for(const table of [container.placeEdits?.overrides,container.placeEdits?.created]){
    for(const [id,edit] of Object.entries(table || {}))for(const ref of edit.venueRefs || []){
      const f=registration.fragments?.[ref.fragmentId];
      if(!f?.eventPreview || container.materialLibrary?.fragments?.[f.id]?.eventPreview)continue;
      for(const term of unlinkedTerms(f)){
        if(term.scope!==ref.scope || term.name!==ref.name)continue;
        if(!ref.name)term.rule.areaId=ref.targetId || id;
        else (term.target[term.key] ||= []).push({name:term.name,id});
      }
    }
  }
}
