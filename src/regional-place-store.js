import {createSearchPageIndex} from './search-page-index.js';
import {requestCache} from './request-cache.js';
import {EX_PLACE_TAXONOMY_V3,IN_PLACE_TAXONOMY_V3,reconcileCanonicalPlaceTaxonomy} from './place-taxonomy-v3.js';
import {placeRevisions,revisedTableRows} from './regional-place-codec.js';
import {registeredAliasesOf,surfaceNameOf} from './place-surface-names.js';
import {extractLivingAreaStems} from './living-area-stems.js';
import {normalizeSearchText,prepareSearchFields} from './search-text.js';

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
  for(const label of [row.displayType,shown.displayType]) if(label && label!==labels.get(row.classificationId)) names.push(label);
  return prepareSearchFields(names);
}

export const placeWordPrefix = value => Array.from(String(value || '').normalize('NFKC').trim().toLowerCase()).slice(0,2).join('');

export function createRegionalPlaceStore({spec,read,project}) {
  const tables = new Map((spec.placeTables || []).map(table=>[table.path,table]));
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
  let locators, revisions, vocabulary, searchable, epoch = 0;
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
    if (!ids.length) return aliases;
    for (const locator of await getLocators()) for (const id of ids) {
      const target = locator.aliases?.[id];
      if (target && target!==id) aliases[id]=target;
    }
    for (const id of carried) if (!aliases[id] && await location(id)) aliases[id]=id;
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
    const row = reconcileCanonicalPlaceTaxonomy(rawRow);
    const source = row.coordinates, parentRefs = placeParents(row);
    const position = source && project(source);
    const coordinates = position && !(Number.isFinite(source.x) && Number.isFinite(source.y))
      ? {...source,x:position[0],y:position[1]} : source;
    return Object.freeze({...row, ...(coordinates !== undefined ? {coordinates} : {}), parents:parentRefs});
  }

  async function tableAt(path,onFileRead) {
    const cached = cache.get(path);
    if (cached) return cached;
    const table = tables.get(path);
    if (!table) return null;
    if (!pending.has(path)) {
      onFileRead?.('spatial');
      const generation = epoch;
      const request = Promise.all([read(path),getRevisions()]).then(([value,updates])=>{
        const rows = revisedTableRows(value,table,updates);
        const byId = new Map(rows.map((row,index)=>[row.id,index]));
        const prepared = new Uint8Array(rows.length);
        let preparedCount = 0;
        function rowAt(index) {
          if (index === undefined) return null;
          if (!prepared[index]) {
            rows[index] = normalRow(rows[index]);
            prepared[index] = 1;
            preparedCount++;
          }
          return rows[index];
        }
        let nodes, members, reserveNames, reserveLengths;
        const entry = {
          rowAt,byId,bytes:table.jsonBytes || rows.length*550,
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
              for (const [i,row] of rows.entries()) {
                const surface = normalizeSearchText(surfaceNameOf(row));
                const names = row.searchAliases?.length
                  ? new Set([surface,...registeredAliasesOf(row).map(normalizeSearchText)]) : [surface];
                for (const name of names) if (name) {
                  if (!reserveNames.has(name)) reserveNames.set(name, []);
                  reserveNames.get(name).push(i);
                }
              }
            }
            return reserveNames;
          },
          get members() {
            if (!members) {
              members = new Map();
              for (const row of rows) for (const parent of placeParents(row)) {
                const parentId = idOf(parent);
                if (!parentId) continue;
                let list = members.get(parentId);
                if (!list) members.set(parentId, list = []);
                list.push(row.id);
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

  async function resolveReserveInScope(value,{adminNodeId,parentId,addressPrefix=false}={}) {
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
    let found = null, longest = 0, ambiguous = false;
    for (const table of scopedTables) {
      const entry = await tableAt(table.path);
      for (const length of addressPrefix ? entry.reserveLengths : [key.length]) {
        if (length<longest) break;
        if (length>key.length) continue;
        for (const index of entry.reserveNames.get(key.slice(0,length)) || []) {
          const row = entry.rowAt(index);
          if (adminNodeId && row.adminNodeId!==adminNodeId) continue;
          if (parentId && ![...row.parents.map(idOf),...(row.activationParentIds || []),row.parentLargeAreaId,row.parentSmallAreaId].includes(parentId)) continue;
          if (length>longest) { found=row; longest=length; ambiguous=false; }
          else if (row.id!==found.id) ambiguous=true;
        }
      }
    }
    return ambiguous ? null : found;
  }

  async function activationVocabulary() {
    return vocabulary ||= Promise.all([readPaths(spec.placeActivationPaths),getRevisions()]).then(([parts,updates])=>{
      const words = new Map();
      const add = row => {
        const stems = extractLivingAreaStems(row).map(stem=>stem.term);
        for (const prefix of new Set([row.name,...(row.lookupTerms || row.fullNames || []),...(row.searchAliases || []),...stems].map(placeWordPrefix).filter(Boolean))) {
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

  function searchVocabulary() {
    return searchable ||= Promise.all([readPaths(spec.placeSearchPaths),getRevisions()]).then(([parts,updates])=>{
      const rows = [];
      const add = ([id,names,type,adminNodeId,livingAreaRole],normalized=false) =>
        rows.push({id,fields:normalized ? names : prepareSearchFields(names),type,adminNodeId,livingAreaRole});
      for (const source of parts) for (const row of source.rows) if (!updates.byId.has(row[0])) add(row,source.normalized===true);
      const labels = new Map([...IN_PLACE_TAXONOMY_V3, ...EX_PLACE_TAXONOMY_V3, ...(spec.categories || [])].map(category=>[category.id,category.name]));
      for (const item of updates.byId.values()) if (item?.row) {
        const row = reconcileCanonicalPlaceTaxonomy(item.row);
        const fields = updates.searchFields.get(row.id) || placeSearchFields(row,row,labels);
        add([row.id,fields,row.classificationId || row.materialTypeId,row.adminNodeId,row.livingAreaRole],true);
      }
      return {rows};
    }).catch(error=>{
      searchable = undefined;
      throw error;
    });
  }

  async function searchIdsByTable(paths,predicate,signal,query) {
    const entries = await getLocators(), updates = await getRevisions();
    const wanted = new Map(paths.map(path=>[path,new Set()]));
    signal?.throwIfAborted();
    const catalog = await searchVocabulary();
    const candidates = query ? (catalog.select ||= createSearchPageIndex(catalog.rows))(query) : catalog.rows;
    for (const row of candidates) {
      if (!predicate(row)) continue;
      const found = locationIn(row.id,entries,updates);
      const scope = found && districts.get(found.district);
      const table = found?.lane===1 ? scope?.reserve : scope?.base;
      wanted.get(table?.path)?.add(row.id);
    }
    signal?.throwIfAborted();
    return wanted;
  }

  return {
    has: path=>tables.has(path), readTable:tableAt, reference, resolve, resolveActivationOwner, reserveStatus, memberIds, activationVocabulary,filterAvailableIds,resolveReserveInScope,searchIdsByTable,resolvePlaceAliases,
    clear() { epoch++; pending.clear(); cache.clear(); locators = revisions = vocabulary = searchable = undefined; },
  };
}
