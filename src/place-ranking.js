import {effectivePeerQuota} from './peer-quota-profiles.js';
import {peerPlaceCategoryId} from './peer-place-selection.js';
import {normalizeSearchText,tokenizeSearchQuery,registeredNameTier} from './search-text.js';

const collator=new Intl.Collator('zh-Hans',{numeric:true,sensitivity:'base'});
const legal=/^(?:\s*[（(](?:株|合|資|资|社|一社|財|财|仮|カブ)[)）]\s*)+/u;
const noise=/^(?:\([^)]*\)|（[^）]*）|【[^】]*】|「[^」]*」|[\p{P}\p{S}\s])+/u;
const standardType=new Set(['IN_C000121', 'IN_C000309', 'IN_C000368', 'IN_C000369', 'IN_C000370', 'IN_C000371', 'IN_C000379', 'IN_C000380', 'IN_C000381', 'IN_C000382', 'IN_C000383', 'IN_C000384', 'IN_C000819']);
const standardName=/^(?:7[- ]?eleven|seven[- ]?eleven|罗森|lawson|全家|familymart|chocozap|エニタイムフィットネス|anytime fitness|eneos|times停车)/iu;

export function displayPlaceName(row){
  // LJ-PILOT-REGISTERED-NAME · 已登记的表面名不再换成原名，排序仍可略过括号。
  if(row?.nameSurfaceVersion===1 || row?.personalEdited)return row;
  const raw=row?.name || row?.label;
  if(!raw || !legal.test(raw))return row;
  const cleaned=raw.replace(legal,'');
  if(!cleaned)return row;
  const archived=row.originalName && row.originalName!==raw ? [...new Set([row.originalName,...(row.originalNames||[])])] : row.originalNames;
  return {...row,name:cleaned,...(row.label===raw?{label:cleaned}:{}),originalName:raw,...(archived?{originalNames:archived}:{})};
}
const nameCache=new Map();
const nameSlots = new Array(8192);
let nextNameSlot = 0;
function nameKey(value){
  const cached=nameCache.get(value);
  if(cached)return cached;
  const raw=String(value||'').normalize('NFKC').trim();
  const text=raw.replace(noise,'') || raw.replace(/[\p{P}\p{S}]/gu,'') || raw;
  const language=/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)?0:/^[A-Za-z]/u.test(text)?1:/^\p{N}/u.test(text)?2:1;
  const entry={text,language};
  if (nameCache.size === nameSlots.length) nameCache.delete(nameSlots[nextNameSlot]);
  nameSlots[nextNameSlot] = value;
  nextNameSlot = (nextNameSlot + 1) % nameSlots.length;
  nameCache.set(value,entry);
  return entry;
}
function compareKeys(a,b){return a.language-b.language || collator.compare(a.text,b.text);}
export function compareNaturalPlaceName(a,b){return compareKeys(nameKey(a),nameKey(b));}

// LJ-R13-SEARCH-INTENT: distinguish a query's place-name component from its venue or business component.
export function placeQueryIntent(query,administrativeTerms,categoryNames){
  const tokens=tokenizeSearchQuery(query), targets=tokens.filter(token=>!administrativeTerms.has(token));
  const families={};
  if(targets.length){
    for(const [id,category] of categoryNames){
      const label=typeof category==='string' ? category : category.name;
      const normalized=normalizeSearchText(label);
      const direct=targets.filter(t=>normalized.includes(t));
      if(direct.length)families[id]={tokens:direct,labels:label.split(/[、，,／/与和]/u).map(normalizeSearchText).filter(t=>t.length>=2)};
    }
  }
  const labels=new Set(Object.values(families).flatMap(f=>f.tokens));
  const venueTerms=targets.filter(token=>labels.has(token) || token.length===1 || standardName.test(token));
  return {targets,families,venueFirst:venueTerms.length>0,requiredOwn:tokens.length>1 ? venueTerms : []};
}
export function registerAdministrativeName(terms,name){
  if(!name)return;
  terms.add(normalizeSearchText(name));
}
function foldedName(value){
  const key=nameKey(value);
  return key.folded ??= normalizeSearchText(value);
}
export function placeSearchNameTier(entity, search, input) {
  const tier=registeredNameTier(entity,search,foldedName);
  if (!input || tier!==0 && tier!==1) return tier;
  const raw=String(input).trim();
  const same=tier===0 ? (entity.name || entity.label)===raw : entity.searchAliases?.includes(raw);
  return same ? tier : tier+0.25;
}
// LJ-R12-PLACE-RANK: all visible place lists share one set of precomputed keys before pagination.
export function createPlaceRank(context={}, query='',categoryId=''){
  const sets=Object.fromEntries(['favorites','favoriteContainers','bodies','bodyContainers','bindings'].map(k=>[k,new Set(context[k] || [])]));
  const settings=context.settings || {}, quotas=new Map(), rows=new WeakMap(), search=categoryId?'':normalizeSearchText(query);

  const intent=categoryId ? null : context.queryIntent;
  const categoryTokens=new Set(Object.values(intent?.families || {}).flatMap(family=>family.tokens));
  // Administrative navigation and the favorite picker keep their area/station order.
  const single=search && !context.placePicker && (!intent || intent.targets.length) && tokenizeSearchQuery(query).length===1;
  function directTier(e,meta,geographic){
    if(!intent?.targets.length)return 0;
    const names=[e.name || e.label || '',...(e.searchAliases||[])].map(foldedName);
    const path=meta.typePathIds || [],leaf=foldedName(meta.displayType || meta.type || '');
    const families=path.map(id=>intent.families[id]).filter(Boolean);
    const targets=intent.targets;
    const own=token=>names.some(n=>n.includes(token));
    if(geographic){
      const regionName=targets.every(t=>own(t) && (t.length>1 || names.includes(t)) && !categoryTokens.has(t) && !standardName.test(t));
      return regionName ? 0 : 2;
    }
    const concrete=token=>own(token) || leaf.includes(token) || families.some(f=>f.tokens.includes(token) && f.labels.some(label=>names.some(name=>name.includes(label))));
    return targets.every(concrete) ? 0 : 1;
  }
  function key(item){
    const e=item.entity || item, meta=e.peer || e;
    const name=e.name || e.label || '', id=e.id;
    const directType=meta.typeId || meta.materialTypeId || meta.typePathIds?.at(-1);
    const type=Object.hasOwn(context.customTypeQuotas || {},directType) ? directType : peerPlaceCategoryId(meta);
    if(!quotas.has(type))quotas.set(type,context.customTypeQuotas?.[type] ?? effectivePeerQuota(settings,type));
    const tier=placeSearchNameTier(e,search,query);
    const nameExact=tier<0.5, named=tier<2;
    const nameOrder=!single || nameExact ? 0 : named ? 1 :
      foldedName(name).startsWith(search) || e.searchAliases?.some(alias=>foldedName(alias).startsWith(search)) ? 2 : 3;
    const administrative=e.isAdministrative || e.isNavigation || e.type==='行政区' || ['country','prefecture','special_ward','municipality','city','town','village','ward'].includes(e.kind);
    const area=e.livingAreaRole || meta.livingAreaRole, railway=meta.kind==='station' || e.mapRole==='station' || meta.officialRail || type==='IN_C000345';
    const container=Boolean(e.hasChildren || e.childCount>0 || e.searchHasChildren);
    const structure=administrative?0:area?1:railway || container?2:3;
    const has=set=>set.has(id) || Boolean(e.legacyPlaceId && set.has(e.legacyPlaceId)) || (e.allSourceIds || e.sourceIds)?.some(alias=>set.has(alias));
    const star=has(sets.favorites)?0:sets.favoriteContainers.has(id)||e.capitalFavoriteContainer?1:2;
    const word=has(sets.bodies)||e.bodyStatus==='builtin'||e.bodyStatus==='custom'?0:sets.bodyContainers.has(id)||e.capitalContentContainer?1:has(sets.bindings)||e.hasSummary||e.summary||meta.summary?2:3;

    const chain=standardType.has(type)||standardName.test(name);
    const intentional=categoryId && (meta.typePathIds||[]).includes(categoryId) || /便利店|超商|停车|加油站|健身|罗森|lawson|全家|familymart|7.?eleven|chocozap|eneos|anytime/iu.test(search);
    const demote=settings.peerQuotaScene==='uniform' && chain && !intentional;
    const stationName=context.placePicker && railway && search && foldedName(name).replace(/站$/u,'')===search;
    const exact=tier < 2 ? tier : context.placePicker && !stationName ? 3 : 2;
    const rank={stagePriority:search && e.fictionalStageBoost ? 1 : 0,exact,nameOrder,direct:directTier(e,meta,administrative || Boolean(area)),structure,star,word,quota:quotas.get(type),demote:+demote,name:nameKey(name),id:String(id||'')};
    if(context.placePicker){
      const own=search && [name,...(e.searchAliases || [])].some(value=>foldedName(value).includes(search));
      rank.stationName=stationName;
      rank.pickerRole=own && (area ? 'area' : !railway && !administrative && (container || ['facility','street'].includes(e.kind)) ? 'landmark' : '');
      rank.pickerSize=area==='large' ? 0 : 1;
      rank.pickerLead=2;
    }
    return rank;
  }
  function prepare(item){
    if(!rows.has(item))rows.set(item,key(item));
    return rows.get(item);
  }
  const compare=(a,b)=>b.stagePriority-a.stagePriority || a.exact-b.exact || a.nameOrder-b.nameOrder || (context.placePicker && a.pickerLead-b.pickerLead) || a.direct-b.direct || a.structure-b.structure || a.star-b.star || a.word-b.word || b.quota-a.quota || a.demote-b.demote;
  const natural=(a,b)=>compareKeys(a.name,b.name) || (a.id<b.id?-1:a.id>b.id?1:0);
  return {prepare,compare,natural,sort(items){const keyed=Array.from(items,item=>({item,k:prepare(item)}));keyed.sort((a,b)=>compare(a.k,b.k)||natural(a.k,b.k));return keyed.map(v=>v.item);}};
}
