import {isManualSlice,materialPackageId,effectivePlaceType,autoTypeReplaced,assignedPlaceTypeCategory} from './material-library.js';
import {exclusiveBodyChars,mergePlaceExclusiveEntriesForPlace} from './place-exclusive-entries.js';
import {canonicalPlaceContext,placeIdentityIds} from './place-identities.js';
import {primaryPlacePackage} from './personal-place-data.js';
import {placeEditSlotId} from './place-edits.js';
import {environmentBindingId,environmentSubjectKey,isEnvironmentDirectory} from './material-subject-targets.js';

const add = (map,id,item) => { if (!map.has(id)) map.set(id,[]); map.get(id).push(item); };
const textLength = value => typeof value === 'string' ? value.trim().length : 0;
const readingRefreshers = new WeakMap();
export function refreshPlaceReadingBody(data,id) { readingRefreshers.get(data)?.(id); }

// LJ-R75-READER-SUBJECTS: the map counts readable subjects, the reader still loads each piece separately.
function readingSubjects(library,fragments) {
  const groups=new Map();
  for(const f of fragments){
    const category=library.categories?.[f.categoryId];
    const key=category?.layer==='TN' || category?.layer==='EV' ? environmentSubjectKey(category,f) : f.categoryId;
    add(groups,key,f);
  }
  return [...groups.values()];
}

// LJ-R2-PLACE-READING: one projected place index feeds map marks, action counts and the reader.
export function createPlaceReadingIndex(data,store = {},available = ()=>true) {
  const packages=new Map(), byPlace=new Map(), byCategory=new Map(), bindings=new Map();
  const bodyIds=new Set(), proseIds=new Set(), exclusive=new Map(), exclusiveLengths=new Map();
  const proseLengths=new Map(), overrides=store.livingJapanTextOverrides?.records || {};
  const library=data.materialLibrary || {}, authored=data.authorPlaceExclusiveEntries || data.placeExclusiveEntries || {};
  for(const p of data.packages || []){
    packages.set(p.id,p);
    if(!p.placeId || p.materialAnchor || p.materialFragmentId || p.placeExclusive) continue;
    add(byPlace,p.placeId,p.id);
  }

  // LJ-R28-PROSE-LEDGER: count each filled permanent slot once, including unread bodies with declared lengths.
  function indexProse(placeId) {
    const permanent=(byPlace.get(placeId)||[]).map(id=>packages.get(id)).filter(p=>!p.activation?.kind?.includes('calendar'));
    const personal=store.placeBodyOverrides?.[placeId]?.main?.body;
    const primary=primaryPlacePackage({packages:permanent},placeId)
      || permanent.find(p=>!p.layer && !p.userSlotId)
      || permanent.find(p=>!p.layer && p.userSlotId===placeEditSlotId(placeId));
    let has=false;
    for (const p of permanent) {
      const body=(p===primary && !p.usePublishedProse ? personal : undefined) ?? overrides['P/'+p.id]?.body ?? p.body;
      const length=body==null ? p.authorBodyRef?.length || 0 : textLength(body);
      if (length || body==null && (p.hasBody || p.authorBodyRef?.hasText)) {
        proseLengths.set(p.id,length);
        has=true;
      } else proseLengths.delete(p.id);
    }
    const personalKey='place:'+placeId;
    if (!primary && textLength(personal)) {
      proseLengths.set(personalKey,textLength(personal));
      has=true;
    } else proseLengths.delete(personalKey);
    if (has) proseIds.add(placeId); else proseIds.delete(placeId);
    if (has || exclusive.get(placeId)?.length) bodyIds.add(placeId); else bodyIds.delete(placeId);
  }
  for(const id of new Set([...byPlace.keys(),...Object.keys(store.placeBodyOverrides || {})])) indexProse(id);
  for(const id of new Set([...Object.keys(authored),...Object.keys(store.placeExclusiveEntries || {})])){
    const rows=mergePlaceExclusiveEntriesForPlace(id,authored[id],store.placeExclusiveEntries?.[id],store.placeExclusiveOrder?.[id]);
    exclusive.set(id,rows);
    exclusiveLengths.set(id,rows.reduce((sum,item)=>sum+exclusiveBodyChars(item),0));
    if(rows.length)bodyIds.add(id);
  }
  for(const b of Object.values(library.bindings || {})) if(!isEnvironmentDirectory(library,b.categoryId)) add(bindings,b.entityId,b);
  for(const f of Object.values(library.fragments || {})){
    const p=packages.get(materialPackageId(f.id));
    const scoped=isManualSlice(f);
    if(!p || !available(p,scoped))continue;
    const override=overrides['P/'+p.id]?.body;
    const raw=override ?? p.body ?? f.body;
    if(!String(raw??'').trim() && !(override==null && (f.sharedBodyRef?.hasText || raw==null && p.hasBody)))continue;
    if(['TN','EV'].includes(library.categories?.[f.categoryId]?.layer)) {
      add(byCategory,environmentBindingId(f),f);
      continue;
    }
    if(!scoped)add(byCategory,f.categoryId,f);
    if(!f.ownBody && ['IN','EX'].includes(library.categories?.[f.categoryId]?.layer))add(byCategory,f.id,f);
    else if(f.subjectId)add(byCategory,f.subjectId,f);
  }
  readingRefreshers.set(data,packageId=>{
    const placeId=packages.get(packageId)?.placeId;
    if(placeId)indexProse(placeId);
  });
  const identities=e=>[...new Set([e?.id,...placeIdentityIds(e,data)].filter(Boolean))];
  function entries(e){
    for(const id of identities(e)) if(exclusive.has(id)) return exclusive.get(id);
    return (e?.exclusiveEntries || []).filter(x=>!x.withdrawn);
  }
  function hasIndependentContent(e){return identities(e).some(id=>bodyIds.has(id)) || !!entries(e).length;}
  function stats(e,options){
    const ids=identities(e), standalone=entries(e), all=ids.flatMap(id=>bindings.get(id)||[]);
    const linked=all.filter(link=>!link.autoTypeOverride);
    const autoOff=new Set(all.filter(link=>link.autoTypeOverride && link.enabled===false).map(link=>link.categoryId));
    const packageIds=[...new Set([...(e?.packageIds||[]),...ids.flatMap(id=>byPlace.get(id)||[])])].filter(id=>packages.has(id)&&!packages.get(id).materialAnchor);
    const lengths=[...packageIds,...ids.map(id=>'place:'+id)].filter(key=>proseLengths.has(key)).map(key=>proseLengths.get(key));
    const count=Math.max(0,...lengths), proseCount=lengths.length, hasProse=proseCount>0;
    const inheritedOwn = new Set();
    const categories=new Set(linked.filter(b=>b.enabled!==false).map(b=>b.categoryId));
    const canonical=linked.length && (e?.canonicalPlace || canonicalPlaceContext(e,data));
    if(canonical)for(const link of linked)if(link.enabled===false)categories.delete(link.categoryId);
    const override = new Map(linked.filter(b=>b.enabled===false && !categories.has(b.categoryId)).map(b=>[b.categoryId,[b]]));
    const allowed=f=>['TN','EV'].includes(library.categories?.[f.categoryId]?.layer)
      ? !override.has(environmentBindingId(f))
      : !override.has(f.id) && !override.has(f.categoryId);
    const hasText=(id,ownOnly)=>byCategory.get(id)?.some(f=>(!ownOnly||f.ownBody) && allowed(f) && (!options?.applicable || options.applicable(f)));
    const inherit=match=>{
      if(match?.ownOnly && !categories.has(match.id) && !linked.some(b=>b.categoryId===match.id && b.enabled===false))inheritedOwn.add(match.id);
    };
    for(const id of categories)inherit(effectivePlaceType({typeId:id},data,hasText,store.livingJapanSettings?.groups));
    if(!hasProse || ids.some(id=>store.livingJapanSettings?.placeSwitches?.[id]===false)){
      const auto=effectivePlaceType(e,data,hasText,store.livingJapanSettings?.groups,override);
      const typeId=assignedPlaceTypeCategory(e,library);
      if(auto && !autoOff.has(typeId) && !autoOff.has(auto.id) && !override.has(auto.id) && !autoTypeReplaced(typeId,linked,library)) {
        if(auto.ownOnly)inherit(auto);
        else categories.add(auto.id);
      }
    }
    const fragments=[...new Set([...categories].flatMap(id=>byCategory.get(id)||[]).filter(allowed))];
    for(const id of inheritedOwn) if(!categories.has(id)) fragments.push(...(byCategory.get(id)||[]).filter(f=>f.ownBody));
    const proseChars=lengths.reduce((sum,n)=>sum+n,0);
    const owner=ids.find(id=>exclusiveLengths.has(id));
    const exclusiveChars=owner ? exclusiveLengths.get(owner) : standalone.reduce((sum,item)=>sum+exclusiveBodyChars(item),0);
    const boundCount=canonical?new Set(linked.map(b=>b.categoryId)).size:linked.length;
    let grouped;
    return {hasProse,chars:count,proseCount,proseChars,proseLengthKnown:lengths.every(n=>n>0),exclusiveChars,packageIds,entries:standalone,indepCount:standalone.length,fragments,genCount:fragments.length,boundCount,needsLazyLoad:hasProse&&!count,
      get genericSubjects(){return grouped ??= readingSubjects(library,fragments);}};
  }
  return {bodyIds,proseIds,hasIndependentContent,stats};
}
export function createPlaceReadingLookup(session,store,currentRevision){
  let cache;
  return function readPlaceIndex(){
    const engine=session.engine, data=engine.data, revision=currentRevision();
    if(cache?.data===data && cache.revision===revision)return cache.index;
    const saved=session.runtime?.readPlaceData?.() || store.read(), settings=engine.normalizeSettings(saved.livingJapanSettings);
    const requested={...settings,packages:{...settings.packages}};
    const index=createPlaceReadingIndex(data,saved,(p,scoped)=>{
      if(scoped)requested.packages[p.id]=true;
      return engine.packageEnabled(p,scoped?requested:settings);
    });
    cache={data,revision,index};
    return index;
  };
}
export function readingAction(stats,author){
  const {hasProse,chars,indepCount:i}=stats;
  const g=stats.genericSubjects?.length ?? stats.genCount;
  if(hasProse)return {text:'阅读正文'+(chars?' '+chars+'字':'')+(i||g?' · 词条 '+i+'/'+g:''),disabled:false};
  if(i)return {text:'查看独立词条 ('+i+')'+(g?' · 通用 '+g:''),disabled:false};
  if(g)return {text:'查看通用词条 ('+g+')',disabled:false,genericOnly:true};
  return {text:author?'＋撰写正文':'无可读正文',disabled:!author,empty:true,write:author};
}
