import { composeMapPlaces } from './map-document-composition.js';
export { composeMapPlaces } from './map-document-composition.js';
import { createCatalog } from './catalog.js';
import { validateMapCoordinates } from './content-file.js';
import { positionOnSheet } from './board-coordinates.js';

// If the same files and packs produce differently shaped rows, bump PLACE_CACHE_FORMAT.
export async function resolveMapContent(board, { baseData, baseUrl, fetcher, packSnapshot, startupThread, terrainCatalog }) {
  const terrain = board.id === 'japan' ? (terrainCatalog || createCatalog({ baseData, baseUrl, fetcher, packSnapshot, startupThread })) : null;
  const groups = new Map((board.groups || []).map((row) => [row.id, row]));
  const places = new Map((board.places || []).map((row) => [row.id, row]));
  let composed = false;
  try {
    const index = await terrain?.loadIndex();
    if (terrain) {
      const protectedIds = new Set((index.adminNodes || []).map((row) => row.id));
      const conflict = (board.mapWithdrawals || []).find((id) => protectedIds.has(id));
      if (conflict) throw new Error('内置行政编号 ' + conflict + ' 由行政目录管理');
    }
    const content = await composeMapPlaces({
      mapFile: board.mapFile,
      work: board.work,
      works: board.works,
      knownWorkPlaceIds:board.knownWorkPlaceIds,
      protectAdministrative: Boolean(terrain),
      regionScope: {boardId:board.mapId || board.id,...(index && {japan:index,activePackIds:packSnapshot?.activePackIds})},
      withdrawnIds: board.mapWithdrawals,
      reserveStatus: terrain?.reserveStatus,
      resolvePlaceAliases: terrain?.resolvePlaceAliases,
      basePlace: id => terrainCatalog ? terrainCatalog.resolveTerrain(id) : terrain ? terrain.resolveBuiltin(id) : groups.get(id) || places.get(id),
    });
    const authoredCoordinates = new Set(content.authoredCoordinateIds);
    const positions = validateMapCoordinates(content.places.filter(row => authoredCoordinates.has(row.id)), {
      baseBoardId: board.baseBoardId || board.id,
      sheets: board.mapFile?.sheets ?? board.maps ?? [],
      canProject: positionOnSheet,
    });
    if (!positions.valid) throw new Error(positions.errors.map(issue => issue.message).join('\n'));
    if (terrain) { composed = true; return { board, content }; }
    for (const id of content.withdrawnIds) {
      groups.delete(id);
      places.delete(id);
    }
    for (const row of content.places) (groups.has(row.id) ? groups : places).set(row.id, row);
    return { board: { ...board, groups: [...groups.values()], places: [...places.values()] }, content };
  } finally {
    if (!terrainCatalog) terrain?.destroy(composed ? startupThread : null);
  }
}
