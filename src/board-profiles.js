import { packSha256 } from './region-pack-resources.js';
import { createUserStore } from './storage.js';

const selectionFile = 'living-japan-board-selection.json';
const japan = 'japan';

export async function boardProfileFilename(id, builtInIds) {
  if (id === japan) return 'living-japan-user-data.json';
  if (builtInIds.has(id)) return 'living-japan-user-' + id + '.json';
  return 'living-japan-map-user-' + await packSha256(new TextEncoder().encode(id)) + '.json';
}

export function createBoardProfiles({ definitions, transportFor }) {
  const boards = new Map(definitions.map(board => [board.id, board]));
  const builtInIds = new Set(boards.keys());
  const selection = transportFor(selectionFile);
  function registerMaps(maps) {
    for (const id of boards.keys()) if (!builtInIds.has(id)) boards.delete(id);
    for (const map of maps) if (map.geometries?.length && !builtInIds.has(map.mapId)) {
      boards.set(map.mapId, { id: map.mapId, name: map.name, baseBoardId: map.baseBoardId });
    }
  }
  function known(id) {
    if (!boards.has(id)) throw new Error('找不到已选择的资料板块，请检查本体是否完整');
    return boards.get(id);
  }
  // LJ-024: a missing map does not invalidate the previous selection or its profile.
  async function selectedId({ onUnavailable } = {}) {
    const saved = await selection.read();
    if (saved == null) return japan;
    if (boards.has(saved.boardId)) return saved.boardId;
    onUnavailable?.(saved.boardId);
    return japan;
  }
  async function open(id) {
    const board = known(id);
    const file = await boardProfileFilename(id,builtInIds);
    const store = createUserStore({ transport: transportFor(file), boardId: id, mapId:id,
      boardName: key => boards.get(key)?.name || key });
    await store.load();
    return { board, store };
  }
  async function remember(id) {
    known(id);
    await selection.write({ schemaVersion: 1, boardId: id });
    if ((await selection.read())?.boardId !== id) throw new Error('当前板块未能保存，请再试一次');
  }
  return { open, remember, selectedId, registerMaps };
}

// The launcher outlives a mounted board. Captured writes still belong to the store that started them.
export function createLauncherStore(initial) {
  let active = initial;
  const listeners = new Set();
  const notify = (value, changed) => { for (const listener of listeners) listener(value, changed); };
  let detach = active.subscribe(notify);
  return {
    read: () => active.read(),
    update: (...args) => active.update(...args),
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    use(store) {
      detach(); active = store; detach = store.subscribe(notify); notify(store.read());
    },
    destroy() { detach(); listeners.clear(); }
  };
}

