import {compactSourceId,sharedMaterialId} from './material-identifiers.js';
import {materialOwnFragmentId} from './material-library.js';
import {JAPAN_WEATHER_FRAGMENTS} from '../data/materials/japan-weather-seasons.js';
import {BUILTIN_MATERIAL_CATEGORIES} from './material-catalog.js';
import {environmentSubjectName} from './material-subject-targets.js';
import {referenceTarget,isMaterialNumber,publishedAddress} from './material-numbers.js';
import {spatialCategoryId} from './legacy-spatial-ids.js';

// LJ-R73-SOURCE: a publication owns its prose, a stable target owns the attachment and its chosen source.
export const workAddress = work => work.authorId+'/'+work.workId;
export const lineageOf = work => work.lineageId || workAddress(work);
export const canonicalSpatialCategory = c => (c?.layer === 'IN' || c?.layer === 'EX') &&
  (c.nodeRole === 'place_type' || c.nodeRole === 'material_tag') && c.canonicalId === c.id;

export function mapVenueReferences(fragment,resolve) {
  if (fragment.typeId) fragment.typeId=resolve(fragment.typeId);
  if (fragment.venueTypeIds) fragment.venueTypeIds=fragment.venueTypeIds.map(resolve);
  for (const key of ['venueTypeIds','defaultVenueTypeIds']) {
    if (fragment.eventPreview?.[key]) fragment.eventPreview={...fragment.eventPreview,[key]:fragment.eventPreview[key].map(resolve)};
  }
}

// Only the common Japanese directory migrates. Local source IDs belong to the author.
export function upgradeSpatialPublication(edition, copied) {
  const aliases=new Map(), local=new Set(edition.categories.map(c=>c.id));
  for (const c of edition.categories) {
    if (!edition.spatialLayer && !canonicalSpatialCategory(c)) continue;
    const id=spatialCategoryId(c.id);
    if (id===c.id) continue;
    if (local.has(id)) throw Error('同一分类同时使用新旧编号：'+id);
    aliases.set(c.id,id);
    copied?.set(c.id,id);
  }
  if (!aliases.size && (edition.mapId!=='japan' || !edition.fragments.some(f=>f.typeId || f.venueTypeIds || f.eventPreview))) return edition;
  const category=id=>aliases.get(id) || id;
  const venue=id=>local.has(id) || edition.mapId!=='japan' ? category(id) : spatialCategoryId(id);
  const categories=edition.categories.map(c=>{
    const id=category(c.id), parentId=category(c.parentId);
    if (id===c.id && parentId===c.parentId) return c;
    return {...c,id,...(id!==c.id && {canonicalId:id}),...(parentId && {parentId})};
  });
  const fragments=edition.fragments.map(f=>{
    const categoryId=category(f.categoryId);
    if (categoryId===f.categoryId && !f.typeId && !f.venueTypeIds && !f.eventPreview) return f;
    const row={...f,categoryId};
    mapVenueReferences(row,venue);
    return row;
  });
  const bindings=edition.bindings?.map(b=>({...b,categoryId:category(b.categoryId)}));
  return {...edition,categories,fragments,...(bindings && {bindings})};
}

export function upgradeSpatialReceipts(index,mapId) {
  const copied=mapId==='japan' ? null : new Map();
  for (const work of index.works) work.versions=work.versions.map(v=>upgradeSpatialPublication(v,copied));
  const target=id=>copied ? copied.get(id) || id : spatialCategoryId(id);
  for (const [key,choice] of Object.entries(index.sourceChoices || {})) {
    const id=target(key);
    if (key===id) continue;
    index.sourceChoices[id] ??= choice;
    delete index.sourceChoices[key];
  }
  for (const work of index.works) {
    for (const [ref,id] of Object.entries(work.resolvedTargets || {})) work.resolvedTargets[ref]=target(id);
  }
}

export function selectLineages(works,choices={}) {
  const winners=new Map();
  for (const work of works) {
    if (work.active==null) continue;
    const family=lineageOf(work), prior=winners.get(family);
    if (!prior || work.key===choices[family] || prior.key!==choices[family] && workAddress(work)===family) winners.set(family,work);
  }
  return works.map(work=>work.active==null || winners.get(lineageOf(work))===work ? work : {...work,active:null});
}

const publications=new WeakMap();
let weather;
function originalWeather() {
  if (weather) return weather;
  const origin={key:'builtin:metro-weather',authorId:'living-japan',workId:'metro-weather',lineageId:'living-japan/metro-weather',
    title:'原厂天气与环境',version:2,bundled:true};
  const categories=new Map(BUILTIN_MATERIAL_CATEGORIES.map(c=>[c.id,c]));
  const targets=new Map(),samples=new Map();
  for (const f of JAPAN_WEATHER_FRAGMENTS) {
    const id=f.categoryId;
    if (targets.has(id)) continue;
    targets.set(id,{...origin,layer:'TN',targetId:id,categoryId:id,sourceId:id,upstream:[]});
    samples.set(id,{regionId:f.regionId,subjectName:categories.get(id).name});
  }
  weather={...origin,targets,samples,region:id=>id};
  return weather;
}

export function resolvePublicationTargets(work,edition,book) {
  const local=new Set(edition.categories.map(c=>c.id));
  const layers=new Map(edition.categories.map(c=>[c.id,c.layer]));
  const resolve=(ref,layer)=>{
    const number=ref.split('/').at(-1);
    const id=referenceTarget(book,ref);
    if (!id || !isMaterialNumber(number) || (edition.mapId!=='japan' && ref===number))
      throw Error('找不到目标，请先收取原作并使用词条的新编号或完整引用。');
    if (layer && !number.startsWith(layer+'_')) throw Error('指定词条与资料不在同一通道。');
    if (layer ? !['C','T'].includes(number[3]) : !['C','T'].includes(number[3]) && !/^(IN|EX)_S/.test(number))
      throw Error('请选择具体词条或可挂接的场所切片。');
    (work.resolvedTargets ||= {})[ref]=id;
  };
  for (const c of edition.categories) if (c.targetId) resolve(c.targetId,c.layer);
  for (const f of edition.fragments) {
    if (f.subjectId) local.add(f.subjectId);
    if (f.targetId) resolve(f.targetId,layers.get(f.categoryId));
    if (['IN','EX'].includes(layers.get(f.categoryId)) && !f.ownBody) local.add(f.id);
  }
  for (const b of edition.bindings || []) if (!local.has(b.categoryId)) resolve(b.categoryId);
}

export function editionIdentity(work,edition,bundled) {
  const cached=publications.get(edition);
  if (cached && cached.bundled===bundled) return cached;
  const origin={key:work.key,authorId:work.authorId,workId:work.workId,title:edition.title,version:edition.version,
    bundled,lineageId:lineageOf(work),...(edition.basedOn && {basedOn:edition.basedOn})};
  const owner=work.lineageKey || work.key;
  const categories=new Map(edition.categories.map(c=>[c.id,c]));
  const spatial=id=>Boolean(edition.spatialLayer || canonicalSpatialCategory(categories.get(id)) ||
    ['IN','EX'].includes(categories.get(id)?.layer) && categories.get(id).targetId);
  const categoryIds=new Map(),subjects=new Map(),pieces=new Map(),targets=new Map(),samples=new Map();
  const resolve=ref=>work.resolvedTargets?.[ref] || ref;
  for (const c of categories.values()) if (c.targetId) categoryIds.set(c.id,resolve(c.targetId));
  for (const f of edition.fragments) {
    if (!f.targetId || f.supplement) continue;
    const ids=f.subjectId?subjects:categoryIds, key=f.subjectId || f.categoryId;
    if (ids.has(key) && ids.get(key)!==resolve(f.targetId)) throw Error('同一词条的正文和切片指向不同对象，请核对 '+key);
    ids.set(key,resolve(f.targetId));
  }
  for (const c of categories.values()) if (!categoryIds.has(c.id)) {
    const common=spatial(c.id) && (!isMaterialNumber(c.id) ||
      c.id.startsWith(c.layer+'_C') && publishedAddress(c.id)===c.id);
    categoryIds.set(c.id,common ? c.id : sharedMaterialId(owner,c.id,'category'));
  }
  const category=id=>categoryIds.get(id);
  const source=(row,parent)=>{
    const author=row.origin ?? parent?.origin;
    const upstream=row.upstream ?? parent?.upstream ?? edition.upstream ?? [];
    return {...origin,sourceId:row.id,...(author && {origin:author}),upstream};
  };
  for (const f of edition.fragments) {
    const c=categories.get(f.categoryId),id=category(f.categoryId);
    const environment=c.layer==='TN'||c.layer==='EV';
    let target=id;
    if (f.supplement) {
      target=resolve(f.targetId || c.targetId) || (spatial(c.id) && id);
      if (!target || f.ownBody || f.standingBody || f.environmentRole==='base') throw Error('增补片须指定词条对象，且不能取代原正文');
    } else if (environment && f.subjectId) {
      target=subjects.get(f.subjectId) || sharedMaterialId(owner,f.subjectId,categories.has(compactSourceId(f.subjectId,'category'))?'subject':'category');
      subjects.set(f.subjectId,target);
    } else if (edition.mapId==='japan' && c.layer==='TN' && !f.targetId && !c.targetId && c.canonicalId && (f.regionId==='metro' || f.regionId===originalWeather().samples.get(c.canonicalId)?.regionId) && originalWeather().targets.has(c.canonicalId)) {
      target=c.canonicalId;
    }
    const fragmentId=f.ownBody && (spatial(c.id) || c.targetId && !environment) ? materialOwnFragmentId(id) : sharedMaterialId(owner,f.id,'fragment');
    pieces.set(f.id,{id:fragmentId,targetId:target,layer:c.layer,materialSource:source(f,c),supplement:Boolean(f.supplement)});
    if (f.supplement) continue;
    const prior=targets.get(target);
    if (prior && (prior.categoryId!==id || prior.subjectId!==f.subjectId)) throw Error('同一作品内有多条词条指向同一对象，请核对 '+target);
    if (!prior) targets.set(target,{...source(f,c),layer:c.layer,targetId:target,categoryId:id,subjectId:f.subjectId});
    if (!prior || f.ownBody || f.environmentRole==='base' || f.standingBody)
      samples.set(target,environment ? {...f,subjectName:environmentSubjectName(c,f)} : f);
  }
  const referenced=new Set(edition.fragments.map(f=>f.categoryId));
  const emptyClasses=new Map();
  for (const c of categories.values()) {
    if ((c.layer==='IN' || c.layer==='EX') && !referenced.has(c.id) && c.spatialKind!=='folder') {
      const categoryId=category(c.id);
      emptyClasses.set(categoryId,{categoryId,layer:c.layer,key:origin.key});
    }
  }
  const result={...origin,category,spatial,targets,pieces,source,samples,emptyClasses,
    region:id=>sharedMaterialId(owner,id,'region'),binding:id=>subjects.get(id) || category(id) || pieces.get(id)?.id || work.resolvedTargets?.[id]};
  publications.set(edition,result);
  return result;
}

// Only matching IDs participate. A missing base in the chosen edition must not borrow another author's base or slices.
export function publicationPlan(works,identity,choices={},includeMetro=false) {
  const options=new Map(),selected=new Map(),editions=new Map(),emptyClasses=new Map();
  if (includeMetro) {
    const entry=originalWeather();
    editions.set(entry.key,entry);
    for (const [id,option] of entry.targets) {
      options.set(id,[option]);
      selected.set(id,option);
    }
  }
  for (const work of works) {
    const edition=work.versions.find(row=>row.version===work.active);
    if (!edition) continue;
    const entry=identity(work,edition);
    editions.set(work.key,entry);
    for (const [id,slot] of entry.emptyClasses) if (!emptyClasses.has(id)) emptyClasses.set(id,slot);
    for (const [target,option] of entry.targets) {
      const prior=selected.get(target);
      if (prior && prior.layer!==option.layer) throw Error('多个通道使用同一目标编号，请核对 '+target);
      if (!prior) options.set(target,[]);
      options.get(target).push(option);
      const chosen=choices[target];
      if (!prior || option.lineageId===chosen || prior.lineageId!==chosen && option.bundled && !prior.bundled) selected.set(target,option);
    }
  }
  const allows=(entry,id)=>!selected.has(id) || selected.get(id).key===entry.key;
  const targetFor=id=>selected.get(id) || emptyClasses.get(id);
  const activePieces=new Map();
  for (const entry of editions.values()) {
    if (!entry.pieces) continue;
    const ids=new Set();
    for (const row of entry.pieces.values()) {
      const owner=targetFor(row.targetId);
      if (owner && row.layer!==owner.layer) throw Error('增补片和指定词条不在同一通道，请核对 '+row.targetId);
      if (owner && (row.supplement || owner.key===entry.key)) ids.add(row.id);
    }
    activePieces.set(entry,ids);
  }
  const included=entry=>activePieces.get(entry);
  const sources=id=>(options.get(id) || []).map(option=>({...option,selected:selected.get(id)===option}));
  return {editions,options,selected,targetFor,allows,sources,included};
}
