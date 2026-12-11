import { withFileWriteLock } from './file-write-lock.js';

export function directoryPreferences(ui) {
  const store = ui.bridge?.store;
  if (store?.readDirectoryPreferences) return store.readDirectoryPreferences();
  const data = store?.read();
  return {interfaceMode:data?.extensionUi?.interfaceMode, adultPlacesMode:data?.livingJapanSettings?.adultPlacesMode};
}
export function interfaceMode(ui, preferences = directoryPreferences(ui)) {
  const stored = preferences.interfaceMode;
  return ui.bridge?.interfacePreferences?.getMode(stored) ?? (stored === 'simple' ? 'simple' : 'author');
}

// LJ-THEME-PREFERENCE-20261119: all interfaces read current and legacy theme values in the same order.
export function readThemePreference(data) {
  const valid = value => ['auto', 'day', 'night'].includes(value);
  const current = data?.extensionUi?.theme;
  const legacy = data?.livingJapanUIPreferences?.uiThemePreference;
  if (valid(current)) return current;
  return valid(legacy) ? legacy : 'auto';
}

export function entryDockEdge(value) {
  return ['left', 'right', 'top', 'bottom'].includes(value) ? value : null;
}

export function entryPoint(value) {
  return Number.isFinite(value?.x) && Number.isFinite(value?.y) ? { x: value.x, y: value.y } : null;
}

export function legacyEntryPosition(data) {
  const current = data?.extensionUi || {}, legacy = data?.livingJapanUIPreferences || {};
  const position = entryPoint(current.entryPosition) || entryPoint(legacy.sakuraFabPosition);
  const edge = entryDockEdge(Object.hasOwn(current, 'entryDockEdge') ? current.entryDockEdge : legacy.sakuraFabDockEdge);
  return position ? { position, edge } : null;
}

// LJ-R41-BIRD-SCALE: both the shared preference and portable backup use tenths of the native size.
export function normalizeBirdScale(value) {
  const scale = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(scale) ? Math.min(3, Math.max(1, Math.round(scale * 10) / 10)) : 1;
}

// LJ-FLOATING-MAP-POSITION-20261119: preferences use the installed map ID, shared by its sheets.
export function createFloatingMapPreferences(transport) {
  let saved = {schemaVersion:1, positions:{}}, queue = Promise.resolve();
  const listeners = new Set();
  async function readSaved() {
    const value = await transport.read();
    if (value && (value.schemaVersion !== 1 || !value.positions || typeof value.positions !== 'object' || Array.isArray(value.positions))) {
      throw new Error('浮标位置保存格式无效');
    }
    return value || {schemaVersion:1, positions:{}};
  }
  async function load() { saved = await readSaved(); }
  function positionFrom(current, mapId) {
    const data = Object.hasOwn(current.positions, mapId) ? current.positions[mapId] : null;
    const position = entryPoint(data?.position);
    return position ? { position, edge: entryDockEdge(data.edge) } : null;
  }
  function read(mapId) {
    return positionFrom(saved, mapId);
  }
  function change(update, verify, message) {
    const write = async () => {
      await transport.write(update(await readSaved()));
      const confirmed = await readSaved();
      if (!verify(confirmed)) throw new Error(message);
      saved = confirmed;
    };
    const operation = queue.then(() => withFileWriteLock('living-japan-map-ui.json',write));
    queue = operation.catch(() => {});
    return operation;
  }
  function save(mapId, position, edge) {
    return change(current => ({...current, positions:{...current.positions, [mapId]:{position, edge}}}), confirmed => {
      const actual = positionFrom(confirmed, mapId);
      return actual?.position.x === position.x && actual?.position.y === position.y && actual?.edge === edge;
    }, '浮标位置未能保存，请再试一次');
  }
  // LJ-020: both mode controls use one saved value and publish it after successful readback.
  const getMode = fallback => ['simple','author'].includes(saved.interfaceMode) ? saved.interfaceMode : (fallback === 'simple' ? 'simple' : 'author');
  async function setMode(mode) {
    if (!['simple','author'].includes(mode)) throw new Error('界面模式无效');
    await change(current => ({...current, interfaceMode:mode}), confirmed => confirmed.interfaceMode === mode, '界面模式未能保存，请再试一次');
    publish('interfaceMode');
  }
  function publish(key) {
    for (const listener of listeners) {
      try { listener(key); } catch (error) { console.error('[Living Japan] 界面偏好刷新失败', error); }
    }
  }
  const getKeepBirdWithPanel = () => saved.keepBirdWithPanel === true;
  async function setKeepBirdWithPanel(enabled) {
    await change(current => ({...current, keepBirdWithPanel:enabled}), confirmed => confirmed.keepBirdWithPanel === enabled, '小山雀显示设置未能保存，请再试一次');
    publish('keepBirdWithPanel');
  }
  let birdPreview = null;
  const getBirdScale = fallback => birdPreview?.scale ?? normalizeBirdScale(saved.birdScale ?? fallback);
  function previewBirdScale(value) {
    const scale = normalizeBirdScale(value);
    if (birdPreview?.scale === scale) return;
    birdPreview = {scale};
    publish('birdScale');
  }
  async function setBirdScale(value, store) {
    const scale = normalizeBirdScale(value);
    previewBirdScale(scale);
    const preview = birdPreview;
    try {
      await change(current => ({...current, birdScale:scale}), confirmed => confirmed.birdScale === scale, '小山雀大小未能保存，请再试一次');
      if (store && store.read().extensionUi?.birdScale !== scale) {
        await store.update(draft => { (draft.extensionUi ||= {}).birdScale = scale; }, {changed:'birdScale'});
      }
    } finally {
      if (birdPreview === preview) {
        birdPreview = null;
        if (getBirdScale() !== scale) publish('birdScale');
      }
    }
  }
  return { load, read, save, getMode, setMode, getKeepBirdWithPanel, setKeepBirdWithPanel, getBirdScale, previewBirdScale, setBirdScale,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } };
}
