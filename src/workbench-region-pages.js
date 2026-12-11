import { createRegionalPlaceStore } from './regional-place-store.js';
import { matchesPreparedSearchFields, tokenizeSearchQuery } from './search-text.js';

export const pickerPageSize = 60;

export function pickerPage(rows, page = 1, size = pickerPageSize) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.max(1, Math.min(Math.floor(page) || 1, pages));
  return {total:rows.length, page:current, pages, entries:rows.slice((current - 1) * size, current * size)};
}

// LJ-WB-PICKER-PAGE: all installed IDs stay selectable while only the visible page opens place tables.
export function indexedWorkbenchPlaces(spec, read, toEntry, runtimeEntries) {
  const store = createRegionalPlaceStore({spec, read, project:() => null});
  let lastKey, lastResult;
  const indexedRows = async (query, adminId) => {
    const tokens = tokenizeSearchQuery(query);
    const paths = spec.placeTables.filter(table => !adminId || table.adminNodeIds?.includes(adminId)).map(table => table.path);
    const hits = await store.searchIdsByTable(paths, row => (!adminId || row.adminNodeId === adminId)
      && (!tokens.length || matchesPreparedSearchFields(row.fields,tokens)), undefined, tokens.length ? {tokens} : undefined);
    const overlays = await runtimeEntries();
    const byId = new Map(overlays.map(item => [item.sourcePlaceId, item]));
    const rows = overlays.filter(item => (!adminId || item.adminNodeId === adminId)
      && (!tokens.length || matchesPreparedSearchFields(item.searchFields,tokens))).map(entry => ({entry}));
    const included = new Set(byId.keys());
    for (const [path,ids] of hits) for (const id of ids) {
      if (included.has(id)) continue;
      included.add(id);
      rows.push({path,id});
    }
    return rows;
  };
  return async ({query = '', adminId = '', page = 1, size = pickerPageSize} = {}) => {
    const key = JSON.stringify([query,adminId]);
    if (lastKey !== key) {
      lastKey = key;
      lastResult = indexedRows(query,adminId).catch(error => {
        if (lastKey === key) lastKey = undefined;
        throw error;
      });
    }
    const result = pickerPage(await lastResult,page,size);
    result.entries = await Promise.all(result.entries.map(async ref => {
      if (ref.entry) return ref.entry;
      const table = await store.readTable(ref.path);
      return toEntry(table.rowAt(table.byId.get(ref.id)));
    }));
    return result;
  };
}
