import { spatialCategoryId, shortPlaceTypeReferences } from './legacy-spatial-ids.js';
import {createSearchPageIndex} from './search-page-index.js';
import {requestCache} from './request-cache.js';
import {placeTypeDirectory,withCurrentDisplayType,sharedPlaceTypePath} from './place-taxonomy-v3.js';
import {districtRowDecoder,placeRevisions,revisedTableRows} from './regional-place-codec.js';
import {registeredAliasesOf,surfaceNameOf} from './place-surface-names.js';
import {normalizeSearchText,prepareSearchFields,matchesWholeField,registeredNameTier} from './search-text.js';
import {compactRegisteredKey} from './smart-name-folding.js';

// LJ-R49-PLACE-TABLES: one place row supplies details, names, positions and forward relations.
const officialNumber = /^[0-9A-T][0-9A-Z]{4}$/;
const idOf = ref => typeof ref === 'string' ? ref : ref?.id;

function placeParents(row) {
  if (row.parents?.length) return row.parents.map(ref => typeof ref === 'string' ? {id:ref} : ref);
  const within = (row.related || []).filter(ref => ref.kind === 'within').map(({id,regionCode,membershipKind}) =>
    ({id, ...(regionCode ? {regionCode} : {}), ...(membershipKind ? {membershipKind} : {})}));
  return within.length ? within : row.parentId ? [{id:row.parentId,regionCode:row.regionCode}]
    : row.adminNodeId && row.adminNodeId !== row.id ? [{id:row.adminNodeId,regionCode:row.regionCode}] : [];
}

function locateNumber(id, spans) {
  if (!officialNumber.test(id)) return null;
  const number = Number.parseInt(id,36);
  let low = 0, high = spans.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const range = spans[middle];
    if (number < range[0]) high = middle - 1;
    else if (number > range[1]) low = middle + 1;
    else return range;
  }
  return null;
}

export function placeSearchFields(row,shown,labels) {
  const names=[surfaceNameOf(row),...registeredAliasesOf(row),surfaceNameOf(shown),...registeredAliasesOf(shown)];
  // LJ-PILOT-PLACE-LOOKUP · 分类由当前细类号解释。只另收车站等有独立展示名的类别。
  const category=labels.get(spatialCategoryId(row.classificationId || row.materialTypeId || row.typePathIds?.at(-1)));
  const type=row.nameSurfaceVersion===1 && category ? category : row.displayType;
  for (const label of [type,shown.displayType===row.displayType?type:shown.displayType]) {
    if(label && label!==category)names.push(label);
  }
  return prepareSearchFields(names);
}

export const placeWordPrefix = value => Array.from(String(value || '').normalize('NFKC').trim().toLowerCase()).slice(0,2).join('');

// Most places have one search term. Only retain a list for actual aliases.
class SearchRow {
  constructor(id,fields,type,adminNodeId,livingAreaRole) {
    this.id = id;
    this.terms = fields.length === 1 ? fields[0] : fields;
    this.type = spatialCategoryId(type);
    this.adminNodeId = adminNodeId;
    this.livingAreaRole = livingAreaRole;
  }
  get fields() { return typeof this.terms === 'string' ? [this.terms] : this.terms; }
}

function* searchCandidates(catalog, query) {
  if (!query) { yield* catalog.rows; return; }
  if (query.tokens.length || !query.typeMatches) {
    catalog.select ||= createSearchPageIndex(catalog.rows);
    yield* catalog.select(query);
    return;
  }
  // Category-only searches walk consecutive type ranges, including unordered edits at the end.
  let start = 0;
  for (const end of catalog.ends) {
    if (query.typeMatches(catalog.rows[start].type)) {
      for (let i=start;i<end;i++) yield catalog.rows[i];
    }
    start = end;
  }
}

export function createRegionalPlaceStore({spec,read,project,adminNodes=[],peekTable}) {
  const tables = new Map((spec.placeTables || []).map(table=>[table.path,table]));
  const categories=placeTypeDirectory(spec.categories);
  const districts = new Map(), pending = new Map();
  const reserveTablesByAdmin = new Map();
  const baseTablesByAdmin = new Map();
  const reserveTablesByDistrict = new Map();
  const cache = requestCache(96,48*1024*1024,entry=>entry.bytes);
  for (const table of tables.values()) {
    const scope = districts.get(table.districtCode) || {};
    scope[table.reserve ? 'reserve' : 'base'] = table;
    districts.set(table.districtCode,scope);
    if (!table.reserve) for (const admin of new Set(table.adminNodeIds)) {
      if (!baseTablesByAdmin.has(admin)) baseTablesByAdmin.set(admin, []);
      baseTablesByAdmin.get(admin).push(table);
    }
    if (table.reserve) {
      if (!reserveTablesByDistrict.has(table.districtCode)) reserveTablesByDistrict.set(table.districtCode, []);
      reserveTablesByDistrict.get(table.districtCode).push(table);
      for (const admin of new Set(table.adminNodeIds)) {
        if (!reserveTablesByAdmin.has(admin)) reserveTablesByAdmin.set(admin, []);
        reserveTablesByAdmin.get(admin).push(table);
      }
    }
  }
  let locators, revisions, vocabulary, epoch = 0;
  const searchable = new Map(), adminIds = new Map();
  for (const table of tables.values()) for (const id of table.adminNodeIds || []) adminIds.set(id,id);
  const readPaths = paths => Promise.all((paths || []).map(path=>read(path)));
  const getLocators = () => locators ||= readPaths(spec.placeLocatorPaths).catch(error=>{
    locators = undefined;
    throw error;
  });
  const getRevisions = () => revisions ||= readPaths(spec.placeDeltaPaths).then(placeRevisions).catch(error=>{
    revisions = undefined;
    throw error;
  });

  function locationIn(id,entries,updates) {
    let canonical = id;
    for (const locator of entries) if (Object.hasOwn(locator.aliases || {},id)) {
      canonical = locator.aliases[id];
      break;
    }
    if (updates.byId.has(canonical)) {
      const update = updates.byId.get(canonical);
      return update ? {id:canonical,district:update.district,lane:update.lane, ...(update.lane===1 && !update.row ? {missing:true}:{})}
        : {id:canonical,lane:2};
    }
    for (const locator of entries) {
      const range = locateNumber(canonical,locator.spans);
      if (range) return {id:canonical,district:locator.districts[range[2]],lane:range[3]};
    }
    return null;
  }

  async function location(id) {
    return locationIn(id,await getLocators(),await getRevisions());
  }

  async function resolvePlaceAliases(ids, carried = []) {
    const aliases = {};
    if (!ids.length && !carried.length) return aliases;
    const entries = await getLocators(), updates = await getRevisions();
    for (const id of ids) {
      const hit = locationIn(id,entries,updates);
      if (hit && hit.lane!==2 && hit.id!==id) aliases[id]=hit.id;
    }
    for (const id of carried) {
      const hit = locationIn(id,entries,updates);
      if (hit && hit.lane!==2) aliases[id]=hit.id;
    }
    return aliases;
  }

  async function filterAvailableIds(ids) {
    const entries = await getLocators(), updates = await getRevisions();
    return new Set(ids.filter(id=>{
      const found = locationIn(id,entries,updates);
      return !found || found.lane === 0 || found.lane === 1 && !found.missing && districts.get(found.district)?.reserve;
    }));
  }

  function normalRow(rawRow) {
    const row = withCurrentDisplayType(shortPlaceTypeReferences(rawRow),categories);
    const source = row.coordinates, parentRefs = placeParents(row);
    const position = source && project(source);
    const coordinates = position && !(Number.isFinite(source.x) && Number.isFinite(source.y))
      ? {...source,x:position[0],y:position[1]} : source;
    const result = {...row, ...(coordinates !== undefined ? {coordinates} : {}), parents:parentRefs};
    if (row.typeId) result.typeId = spatialCategoryId(row.typeId);
    if (row.materialTypeId) result.materialTypeId = spatialCategoryId(row.materialTypeId);
    if (row.classificationId) result.classificationId = spatialCategoryId(row.classificationId);
    if (row.typePathIds) result.typePathIds = sharedPlaceTypePath(row.typePathIds);
    return Object.freeze(result);
  }

  async function tableAt(path,onFileRead) {
    const cached = cache.get(path);
    if (cached) return cached;
    const table = tables.get(path);
    if (!table) return null;
    if (!pending.has(path)) {
      onFileRead?.('spatial');
      const generation = epoch;
      // 已整理的公开底表已应用过修订，不能再次套用。候补表仍按行解码。
      const load = () => Promise.all([read(path),getRevisions()]);
      const source = peekTable && !table.reserve
        ? Promise.resolve(peekTable(path)).then(rows=>rows ? [null,null,rows] : load())
        : load();
      const request = source.then(([value,updates,borrowed])=>{
        // Keep unchanged reserve rows encoded until a directory, owner or search actually uses them.
        const decode = value?.encoding === 'district-templates-v1' && !updates.byId.size ? districtRowDecoder(value) : null;
        const rows = borrowed || (decode ? value.rows.slice() : revisedTableRows(value,table,updates));
        const byId = new Map();
        for (let i=0; i<rows.length; i++) byId.set(decode ? rows[i][0] : rows[i].id,i);
        function rawAt(i) {
          if (decode && Array.isArray(rows[i])) rows[i] = decode(rows[i]);
          return rows[i];
        }
        const prepared = new Uint8Array(rows.length);
        let preparedCount = 0;
        if (borrowed) { prepared.fill(1); preparedCount = rows.length; }
        function rowAt(index) {
          if (index === undefined || !rows[index]) return null;
          if (!prepared[index]) {
            rows[index] = normalRow(rawAt(index));
            prepared[index] = 1;
            preparedCount++;
          }
          return rows[index];
        }
        let nodes, members, reserveNames, reserveLengths;
        const entry = {
          rowAt,byId,bytes:table.jsonBytes || rows.length*550,
          count:rows.length,
          mapLocationAt(i) {
            // Do not retain expanded records just because their district touches the camera.
            const row=decode && Array.isArray(rows[i]) ? decode(rows[i]) : rows[i];
            return row.personalEdited ? row.coordinates : row.displayAnchorCoordinates || row.coordinates;
          },
          get rows() {
            if (preparedCount < rows.length) for (let i=0;i<rows.length;i++) rowAt(i);
            return rows;
          },
          get reserveLengths() {
            return reserveLengths ||= [...new Set(Array.from(this.reserveNames.keys(), key=>key.length))].sort((a,b)=>b-a);
          },
          get reserveNames() {
            if (!reserveNames) {
              reserveNames = new Map();
              for (let i=0; i<rows.length; i++) {
                const row = rawAt(i);
                const surface = normalizeSearchText(surfaceNameOf(row));
                const names = row.searchAliases?.length
                  ? new Set([surface,...registeredAliasesOf(row).map(normalizeSearchText)]) : [surface];
                for (const name of names) {
                  const joined=compactRegisteredKey(name);
                  for(const key of joined ? [name,joined] : [name]) if(key) {
                    if (!reserveNames.has(key)) reserveNames.set(key, []);
                    reserveNames.get(key).push(i);
                  }
                }
              }
            }
            return reserveNames;
          },
          get members() {
            if (!members) {
              members = new Map();
              for (let i=0; i<rows.length; i++) for (const parent of placeParents(rawAt(i))) {
                const parentId = idOf(parent);
                if (!parentId) continue;
                let list = members.get(parentId);
                if (!list) members.set(parentId, list = []);
                list.push(rows[i].id);
              }
            }
            return members;
          },
          get nodes() {
            return nodes ||= this.rows.map(({id,name,kind,adminNodeId,regionCode,parents,hasChildren,childCount,livingAreaRole,summary,hasSummary,
              materialTypeId,type,typePathIds,coordinates,categoryCode,subtype,nameSurfaceVersion}, index)=>({
              id,name,kind,adminNodeId,regionCode,parents,hasChildren,childCount,livingAreaRole,summary,hasSummary,
              coordinates,categoryCode,subtype,nameSurfaceVersion,ref:{path,index},peer:{kind,materialTypeId,type,typePathIds},
            }));
          },
        };
        if (generation === epoch) cache.set(path,entry);
        return entry;
      }).finally(()=>{
        if (pending.get(path) === request) pending.delete(path);
      });
      pending.set(path,request);
    }
    return pending.get(path);
  }

  async function reference(id) {
    const found = await location(id);
    if (!found || found.lane === 2 || found.missing) return null;
    const scope = districts.get(found.district);
    const table = found.lane === 1 ? scope?.reserve : scope?.base;
    return table ? {id:found.id,path:table.path,regionCode:table.regionCodes?.[0]} : null;
  }

  async function resolve(id) {
    const ref = await reference(id);
    if (!ref) return null;
    const table = await tableAt(ref.path);
    return table.rowAt(table.byId.get(ref.id));
  }

  async function resolveActivationOwner(mode) {
    const updates = await getRevisions();
    if (updates.byId.has(mode.id)) return updates.byId.get(mode.id)?.row;
    const local = baseTablesByAdmin.get(mode.adminNodeId);
    if (local?.length === 1) {
      const table = await tableAt(local[0].path);
      const index = table.byId.get(mode.id);
      if (index !== undefined) return table.rowAt(index);
    }
    return resolve(mode.id);
  }
  // LJ-WRITTEN-PARENTS · 正式点和储备点都沿自己的实际父编号补足缺层。
  async function activationParents(row) {
    if (!row) return [];
    const parents = new Set(), seen = new Set([row.id]);
    const pending = [row];
    while (pending.length) {
      const child = pending.shift();
      const ids = [...placeParents(child).map(idOf), ...(child.activationParentIds || []),
        child.parentSmallAreaId, child.parentLargeAreaId];
      for (const id of ids) {
        if (!id || seen.has(id) || adminIds.has(id) || child.adminNodeId===id || child.adminPath?.includes(id)) continue;
        seen.add(id);
        parents.add(id);
        const owner = await resolveActivationOwner({id,adminNodeId:child.adminNodeId});
        if (owner) pending.push(owner);
      }
    }
    return [...parents];
  }

  async function reserveStatus(id) {
    const found = await location(id);
    if (!found || found.lane === 0) return null;
    if (found.lane === 2) return 'excluded';
    return !found.missing && districts.get(found.district)?.reserve ? 'installed' : 'uninstalled';
  }

  async function memberIds(id, owner = null) {
    const found = await location(id);
    const place = owner || await resolve(id);
    if (!place) return null;
    const keys = new Set([found?.district]);
    for (const locator of await getLocators())
      for (const district of locator.crossDistricts?.[id] || []) keys.add(district);
    const ids = new Set();
    for (const key of keys) {
      const scope = districts.get(key);
      for (const table of [scope?.base,scope?.reserve].filter(Boolean))
        for (const childId of (await tableAt(table.path)).members.get(id) || [])
          ids.add(childId);
    }
    const delta = await getRevisions();
    for (const update of delta.byId.values())
      if (update?.row && placeParents(update.row).some(parent=>idOf(parent)===id)) ids.add(update.row.id);
    return [...ids];
  }

  async function resolveReserveInScope(value,{adminNodeId,parentId,wholeInDistrict=false,addressPrefix=false,includeTies=false,excludedIds}={}) {
    const key = normalizeSearchText(value);
    if (!key || !adminNodeId && !parentId) return null;
    let scopedTables = reserveTablesByAdmin.get(adminNodeId) || [];
    if (!adminNodeId) {
      const owner = await location(parentId);
      const relevant = new Set([owner?.district]);
      for (const locator of await getLocators())
        for (const district of locator.crossDistricts?.[parentId] || []) relevant.add(district);
      scopedTables = [...relevant].flatMap(district => reserveTablesByDistrict.get(district) || []);
    }
    // A pasted address may run straight into dialogue. Test indexed name lengths once per local table.
    const hits=new Map();
    let longest = 0, best = 2;
    for (const table of scopedTables) {
      const entry = await tableAt(table.path);
      for (const length of addressPrefix ? entry.reserveLengths : [key.length]) {
        if (length<longest) break;
        if (length>key.length) continue;
        for (const index of entry.reserveNames.get(key.slice(0,length)) || []) {
          const row = entry.rowAt(index);
          if (excludedIds?.has(row.id) || adminNodeId && row.adminNodeId!==adminNodeId) continue;
          const tier=registeredNameTier(row,key.slice(0,length));
          if (tier===2) continue;
          // LJ-DISTRICT-NAME · 整段就是辖区内的表面名时，开头同名设施未必是父级。截短再读的名字仍须核父级。
          const ancestors = parentId ? await activationParents(row) : null;
          if (parentId && !ancestors.includes(parentId) && !(wholeInDistrict && adminNodeId && tier<1)) continue;
          if (length>longest || tier<best) { hits.clear(); longest=length; best=tier; }
          if (tier===best) hits.set(row.id,includeTies && ancestors ? {...row,activationParentIds:ancestors} : row);
        }
      }
    }
    if (includeTies) {
      // 同名候选只在完整地址中列出。后面接着叙述时，保留已经确定的上级。
      if (hits.size>1 && longest<key.length && !/^[。．.，,、？！!?；;：:…\s]+$/u.test(key.slice(longest))) return [];
      return [...hits.values()];
    }
    return hits.size===1 ? hits.values().next().value : null;
  }

  // LJ-VENUE-DIRECTORY · 关联场所查已启用的储备目录，不把储备整批加入聊天词表。
  async function reserveVenueCandidates(names) {
    const paths = [...tables.values()].filter(t=>t.reserve).map(t=>t.path);
    if (!paths.length || !spec.placeSearchPaths?.length) return [];
    const compact = s => s.replace(/\s+/gu,'');
    const wanted = new Set(prepareSearchFields(names).map(compact));
    if (!wanted.size) return [];
    const matches = await searchIdsByTable(paths,row=>row.fields.some(field=>wanted.has(compact(field))));
    const rows = [];
    for (const [path,ids] of matches) {
      if (!ids.size) continue;
      const entry = await tableAt(path);
      for (const id of ids) {
        const row = entry.rowAt(entry.byId.get(id));
        if (row) rows.push(row);
      }
    }
    return rows;
  }

  // LJ-AREA-LEAF · 在已写明的行政树下按完整名字取候选，仍由地点匹配决定归属。
  async function reserveAreaCandidates(value,areaId,excludedIds) {
    const key = normalizeSearchText(value);
    if (!key || !spec.placeSearchPaths?.length) return [];
    const children = adminNodes.filter(n=>n.adminPath?.includes(areaId));
    if (!children.length) return [];
    const local = new Set([areaId,...children.map(n=>n.id)]);
    const paths = [...new Set([...local].flatMap(id=>reserveTablesByAdmin.get(id) || []).map(t=>t.path))];
    if (!paths.length) return [];
    const matches = await searchIdsByTable(paths,row=>!excludedIds?.has(row.id) && local.has(row.adminNodeId) && row.fields.some(field=>matchesWholeField(field,key)),
      undefined,{tokens:[key],manual:true});
    const rows = [];
    let best=2;
    for (const [path,ids] of matches) {
      if (!ids.size) continue;
      const entry = await tableAt(path);
      for (const id of ids) {
        const row = entry.rowAt(entry.byId.get(id));
        if (!row || !local.has(row.adminNodeId)) continue;
        const tier=registeredNameTier(row,key);
        if (tier===2) continue;
        if (tier<best) { rows.length=0; best=tier; }
        if (tier===best) rows.push(row);
      }
    }
    return rows;
  }

  async function activationVocabulary() {
    return vocabulary ||= Promise.all([readPaths(spec.placeActivationPaths),getRevisions()]).then(([parts,updates])=>{
      const words = new Map();
      const add = row => {
        const names=[row.name,...(row.lookupTerms || row.fullNames || []),...(row.searchAliases || []),
          ...(row.declaredFullNames || []),...(row.activationAliases || []),...(row.conditionalTriggers || [])];
        if(row.chainBrand)names.push(row.chainBrand,...(row.chainBrandAliases || []));
        for (const prefix of new Set(names.map(placeWordPrefix).filter(Boolean))) {
          let matches = words.get(prefix);
          if (!matches) words.set(prefix,matches = []);
          matches.push(row);
        }
      };
      for (const part of parts) for (const row of part.rows) if (!updates.byId.has(row.id)) add(row);
      for (const item of updates.byId.values()) if (item?.lane===0) {
        const modes = updates.activated.get(item.row.id);
        if (modes) { modes.forEach(add); continue; }
        const row = normalRow(item.row);
        const c = row.coordinates;
        add({...row, fullNames:[row.name,...(row.fullNames || [])], xy:c && Number.isFinite(c.x) ? [c.x,c.y] : undefined});
      }
      return words;
    }).catch(error=>{
      vocabulary = undefined;
      throw error;
    });
  }

  function searchVocabulary(path,updates) {
    if (searchable.has(path)) return searchable.get(path);
    const task = (async()=>{
      const rows = [], ends = [];
      function add(id,fields,type,adminId,role) {
        const entry = new SearchRow(id,fields,type,adminIds.get(adminId) ?? adminId,role);
        if (rows.length && rows[rows.length-1].type !== entry.type) ends.push(rows.length);
        rows.push(entry);
      }
      if (path !== null) {
        const source = await read(path);
        for (const [id,names,type,adminId,role] of source.rows) {
          if (!updates.byId.has(id)) add(id,source.normalized===true ? names : prepareSearchFields(names),type,adminId,role);
        }
      } else {
        const labels = new Map(Array.from(categories,([id,category])=>[id,category.name]));
        for (const item of updates.byId.values()) if (item?.row) {
          const row = shortPlaceTypeReferences(item.row);
          const fields = updates.searchFields.get(row.id) || placeSearchFields(row,row,labels);
          add(row.id,fields,row.classificationId || row.materialTypeId,row.adminNodeId,row.livingAreaRole);
        }
      }
      if (rows.length) ends.push(rows.length);
      return {rows,ends};
    })().catch(error=>{
      if (searchable.get(path)===task) searchable.delete(path);
      throw error;
    });
    searchable.set(path,task);
    return task;
  }

  async function searchIdsByTable(paths,predicate,signal,query) {
    const entries = await getLocators(), updates = await getRevisions();
    const wanted = new Map(paths.map(path=>[path,new Set()]));
    signal?.throwIfAborted();
    const selected = (spec.placeSearchPaths || []).filter((path,i)=>{
      const scope = spec.placeSearchScopes?.[i];
      return !scope || scope.some(table=>wanted.has(table));
    });
    // Revisions may move a reserve place into another source. Inspect them independently.
    if (updates.byId.size) selected.push(null);
    const catalogs = await Promise.all(selected.map(path=>searchVocabulary(path,updates)));
    for (const catalog of catalogs) {
      signal?.throwIfAborted();
      for (const row of searchCandidates(catalog,query)) {
        if (!predicate(row)) continue;
        const found = locationIn(row.id,entries,updates);
        const scope = found && districts.get(found.district);
        const table = found?.lane===1 ? scope?.reserve : scope?.base;
        const hits = wanted.get(table?.path);
        if (!hits) continue;
        hits.add(row.id);
        const preview = query?.preview;
        if (preview && preview.ids.size < 40 && row.fields.some(field=>matchesWholeField(field,preview.key))) preview.ids.add(row.id);
      }
    }
    signal?.throwIfAborted();
    return wanted;
  }

  return {
    // 仅借已读的公开资料。区表行已完成地区修订，不能再交给原表解码。
    peekPublic(path){return path ? cache.get(path)?.rows : locators;},
    has: path=>tables.has(path), readTable:tableAt, reference, resolve, resolveActivationOwner, activationParents, reserveStatus, memberIds, activationVocabulary,filterAvailableIds,resolveReserveInScope,reserveAreaCandidates,reserveVenueCandidates,searchIdsByTable,resolvePlaceAliases,
    clear() { epoch++; pending.clear(); cache.clear(); searchable.clear(); locators = revisions = vocabulary = undefined; },
  };
}
