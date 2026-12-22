import {isMaterialNumber,nextPersonalNumber} from './material-numbers.js';
import {nextScopeNumber,personalScopeNumber} from './scope-numbers.js';
import {workPlaceIdPattern} from './place-numbers.js';

// LJ-R73-NUMBER-BACKUP: only personal addresses are translated. Never rewrite prose, author identities or place numbers.
const personal=n=>typeof n==='string' && isMaterialNumber(n) && Number(n.slice(4))>=700000;
const bindingPattern=new RegExp('^(place-edit:(?:auto:)?(?:[0-9A-Z]{5}|'+workPlaceIdPattern+'):)(.+)$');
const values=table=>Object.values(table || {});
const entries=table=>Object.entries(table || {});
const aliases=book=>new Map(entries(book).filter(([key,value])=>personal(value) && key.startsWith(value.slice(0,4)+'/'))
  .map(([key,value])=>[value,key.slice(5)]));

export function mergeMaterialNumbers(current,incoming) {
  const source=incoming.materialLibrary.numberBook;
  if (!source) return [];
  const book=current.numberBook ||= {}, used=new Map(), replacements=new Map(), changes=[];
  const sourceIds=aliases(source), localIds=aliases(book);
  for (const [key,origin] of entries(book)) if (key.startsWith('origin/')) used.set(origin,key.slice(7));
  const live=new Set([...Object.keys(incoming.materialLibrary.categories),...Object.keys(incoming.materialLibrary.fragments)]);
  for (const f of values(incoming.materialLibrary.fragments)) if (f.subjectId) live.add(f.subjectId);
  // 两份存档可各自发出 RG_G700000。按来源合并，改号时连同环境引用一起移动。
  const src=incoming.materialLibrary;
  const groups=Object.keys(src.regions).filter(id=>personalScopeNumber(id).startsWith('RG_G'));
  if(groups.length){
    const all=[...groups,...Object.keys(current.regions || {})];
    book.RG_G=Math.max(book.RG_G || 0,source.RG_G || 0);
    for(const id of groups){
      const origin=source['origin/'+id];
      if(!origin)continue;
      const known=used.get(origin);
      const target=known || (book['origin/'+id] || current.regions?.[id] ? nextScopeNumber(current,'RG_G',all) : id);
      book.RG_G=Math.max(book.RG_G,Number(target.slice(4)));
      book['origin/'+target]=origin;
      if(target!==id){
        replacements.set(id,target);
        changes.push({from:id,to:target});
      }
    }
  }
  const prior={...book};
  for (const [key,count] of entries(source)) {
    if (key.length===4 && personal(key+count)) book[key]=Math.max(book[key] || 0,count);
  }
  for (const [key,origin] of entries(source)) {
    const from=key.slice(7);
    if (!key.startsWith('origin/') || !personal(from)) continue;
    const prefix=from.slice(0,4), id=sourceIds.get(from) || from;
    const known=used.get(origin);
    let to=known || from;
    if (!known && (book[key] || Number(from.slice(4))<=prior[prefix])) {
      if (!live.has(id)) continue;
      to=nextPersonalNumber(current,from.slice(0,2),from[3]);
    }
    book[prefix]=Math.max(book[prefix] || 0,Number(to.slice(4)));
    book['origin/'+to]=origin;
    used.set(origin,to);
    let targetId=localIds.get(to) || to;
    if (!known && id!==from && !current.categories[id] && !current.fragments[id] && !book[prefix+'/'+id]) {
      book[prefix+'/'+id]=to;
      targetId=id;
    }
    if (id!==targetId) replacements.set(id,targetId);
    if (from!==to && live.has(id)) changes.push({from,to});
  }
  if (replacements.size) rekeyMaterialReferences(incoming,replacements,current.bindings);
  return changes;
}

function rekeyMaterialReferences(data,ids,existingLinks) {
  const lib=data.materialLibrary, settings=data.livingJapanSettings;
  const resolve=id=>ids.get(id) || id;
  const fields=(row,names,convert=resolve)=>{
    for (const key of names) if (typeof row?.[key]==='string') row[key]=convert(row[key]);
  };
  const list=(row,key,convert=resolve)=>{
    if (Array.isArray(row?.[key])) row[key]=row[key].map(convert);
  };
  const keys=(row,key,convert=resolve)=>{
    if (row?.[key]) row[key]=Object.fromEntries(entries(row[key]).map(([id,value])=>[convert(id),value]));
  };
  const encoded=(key,convert)=>{
    const id=decodeURIComponent(key), next=convert(id);
    return id===next ? key : encodeURIComponent(next);
  };
  const piece=id=>id.startsWith('@own/') ? id.split('/').map((key,i)=>i ? encoded(key,resolve) : key).join('/') : resolve(id);
  function subjectKey(id) {
    if(!id.startsWith('['))return resolve(id);
    const parts=JSON.parse(id);
    for (const i of [1,2,3])parts[i]=resolve(parts[i]);
    return JSON.stringify(parts);
  }
  const pkg=id=>id.replace(/^((?:P\/)?LJ_FRAGMENT_)(.+)$/,(_,prefix,key)=>prefix+encoded(key,piece));
  function group(key) {
    const scope='LJ_MATERIAL_SCOPE_', subject='LJ_MATERIAL_SUBJECT_';
    if (key.startsWith(scope)) return scope+pkg(key.slice(scope.length));
    if (key.startsWith(subject)) return subject+encoded(key.slice(subject.length),subjectKey);
    return key.replace(/^(LJ_MATERIAL_REGION_)(.+)$/,(_,prefix,id)=>prefix+encoded(id,resolve))
      .replace(/^(LJ_MATERIAL_)([^/]*)\/(.+)$/,(_,prefix,region,id)=>prefix+encoded(region,resolve)+'/'+encoded(id,resolve));
  }
  function bindingId(key) {
    if (key.startsWith('[')) {
      const pair=JSON.parse(key);
      pair[1]=resolve(pair[1]);
      return JSON.stringify(pair);
    }
    const match=bindingPattern.exec(key);
    if (match) return match[1]+resolve(match[2]);
    const link=lib.bindings[key];
    if (link && existingLinks[key] && ids.has(link.categoryId))
      return (link.autoTypeOverride?'place-edit:auto:':'place-edit:')+link.entityId+':'+resolve(link.categoryId);
    return key;
  }
  function binding(row) {
    fields(row,['id'],bindingId);
    fields(row,['categoryId']);
    list(row,'bindingIds',bindingId);
  }
  keys(lib,'regions');
  for (const row of values(lib.regions)) fields(row,['id','parentId']);
  for (const row of values(lib.places)) fields(row,['climateRegionId']);
  const env=data.environmentBook;
  if(env) {
    keys(env,'created');
    keys(env,'areas',id=>id.startsWith('group:') ? 'group:'+resolve(id.slice(6)) : id);
    for (const area of values(env.areas)){
      keys(area,'rules',subjectKey);
      for(const rule of values(area.rules)) {
        fields(rule,['slot','term','original'],subjectKey);
        list(rule,'keep',piece);
      }
    }
  }
  for(const row of [...values(lib.categories),...values(lib.fragments)]) {
    for(const word of Object.keys(row.keywordSliceIds || {}))list(row.keywordSliceIds,word,piece);
  }
  keys(lib,'categories');
  for (const row of values(lib.categories)) {
    fields(row,['id','parentId','authorRegionId']);
    keys(row,'regionWakeModes');
    for(const sub of values(row.subjectRules))fields(sub,['regionId']);
    list(row,'hiddenSliceIds',piece);
  }
  keys(lib,'fragments',piece);
  for (const row of values(lib.fragments)) {
    fields(row,['id','subjectSourceId'],piece);
    fields(row,['categoryId','subjectId','subjectParentId','typeId','regionId']);
    list(row,'venueTypeIds');
    list(row.eventPreview,'venueTypeIds');
    list(row.eventPreview,'defaultVenueTypeIds');
  }
  for (const link of values(lib.bindings)) binding(link);
  lib.bindings=Object.fromEntries(values(lib.bindings).map(row=>[row.id,row]));
  for (const table of [lib.places,data.personalPlaces,data.placeEdits.created,data.placeEdits.overrides,data.customSlots]) {
    for (const row of values(table)) {
      fields(row,['typeId','materialTypeId','classificationId']);
      list(row,'typePathIds');
      for (const link of [...(row.bindings || []),...(row.bindingRemovals || [])]) binding(link);
    }
  }
  for (const rows of values(data.placeExclusiveEntries)) for (const row of rows) list(row,'supersededEventIds',piece);
  keys(settings,'packages',pkg);
  keys(settings,'groups',group);
  keys(data.extensionUi,'mapPointVisibility');
  keys(settings,'peerPlaceQuotas');
  for (const scene of Object.keys(settings.peerSceneOverrides || {})) keys(settings.peerSceneOverrides,scene);
  for (const profile of settings.peerQuotaProfiles || []) keys(profile,'quotas');
  const drafts=data.livingJapanTextOverrides;
  for (const table of ['records','orphans']) {
    keys(drafts,table,pkg);
    for (const draft of values(drafts[table])) fields(draft,['packageId','slotKey'],pkg);
  }
}
