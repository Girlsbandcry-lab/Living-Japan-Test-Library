import {clearSubApiLocalFields,subApiDestination,subApiDeviceStorage as browserStorage} from './sub-api-options-local.js';

export const SUB_API_KEY_STORAGE_ID='living_japan_sub_api_key';
export const SUB_API_PRESET_KEYS_STORAGE_ID='living_japan_sub_api_keys_v2';
const fallback={};
const deferredOwners=new WeakMap();
const caches=new WeakMap();
function cacheFor(storage) {
  const owner=storage || fallback;
  if (!caches.has(owner)) caches.set(owner,new Map());
  return caches.get(owner);
}
function localRead(key,storage) {
  try { if (storage) return storage.getItem(key); } catch {}
  return cacheFor(storage).get(key);
}
function localWrite(key,value,storage) {
  const cache=cacheFor(storage);
  if (value) cache.set(key,value); else cache.delete(key);
  try {
    if (storage && value) storage.setItem(key,value);
    else if (storage) storage.removeItem?.(key);
  } catch {
    // Current-session credentials remain usable if local storage is unavailable.
  }
}
function table(storage) {
  try { return Object.assign(Object.create(null),JSON.parse(localRead(SUB_API_PRESET_KEYS_STORAGE_ID,storage) || '{}')); }
  catch { return Object.create(null); }
}
function save(table,storage) { localWrite(SUB_API_PRESET_KEYS_STORAGE_ID,Object.keys(table).length?JSON.stringify(table):'',storage); }
function transient(storage) {
  const owner=storage || fallback;
  if (!deferredOwners.has(owner)) deferredOwners.set(owner,new Set());
  return deferredOwners.get(owner);
}
export function readSubApiKey(storage=browserStorage()) { return localRead(SUB_API_KEY_STORAGE_ID,storage) || ''; }
export function writeSubApiKey(value,storage=browserStorage()) {
  const clean=String(value ?? '').trim();
  localWrite(SUB_API_KEY_STORAGE_ID,clean,storage);
  return clean;
}
function valueIn(map,id,storage) {
  return map[id] || (id==='custom_default'?readSubApiKey(storage):'');
}
function readValue(id,storage,preset) {
  const map=table(storage),record=valueIn(map,id,storage);
  if (!record) return '';
  if (!preset) return typeof record==='string'?record:record.value;
  const apiKeyRecord=id.startsWith('headers:') ? valueIn(map,id.slice(8),storage) : record;
  const destination=subApiDestination(preset,typeof apiKeyRecord==='string'?apiKeyRecord:apiKeyRecord?.value);
  if (typeof record!=='string') return record.destination===destination?record.value:'';
  // A deliberate older API write in this very session can still choose its first destination.
  // Legacy entries read from disk only acquire an owner in the verified settings-load path below.
  if (!transient(storage).has(id)) return '';
  map[id]={destination,value:record};
  save(map,storage);transient(storage).delete(id);
  return record;
}
function writeValue(id,value,storage,preset) {
  const clean=String(value ?? '').trim(),map=table(storage);
  transient(storage).delete(id);
  if (!clean) delete map[id];
  else if (preset) map[id]={value:clean,destination:subApiDestination(preset)};
  else {
    map[id]=clean;
    transient(storage).add(id);
  }
  save(map,storage);
  if (id==='custom_default') writeSubApiKey(preset?'':clean,storage);
  return clean;
}
export function readSubApiPresetKey(id,storage=browserStorage(),preset) {
  return id?readValue(id,storage,preset):readSubApiKey(storage);
}
export function writeSubApiPresetKey(id,value,storage=browserStorage(),preset) {
  return id?writeValue(id,value,storage,preset):writeSubApiKey(value,storage);
}
export function readSubApiPresetHeaders(id,storage=browserStorage(),preset) {
  return id?readValue('headers:'+id,storage,preset):'';
}
export function writeSubApiPresetHeaders(id,value,storage=browserStorage(),preset) {
  if (id) writeValue('headers:'+id,value,storage,preset);
}
export function deleteSubApiPresetKey(id,storage=browserStorage()) {
  clearSubApiLocalFields(id,storage);
  writeSubApiPresetHeaders(id,'',storage);
  return writeSubApiPresetKey(id,'',storage);
}
export function bindStoredSubApiKeys(preset,storage=browserStorage(),importing=false) {
  const id=preset.id || preset.presetId || 'custom_default';
  const map=table(storage);
  let changed=false;
  for (const key of [id,'headers:'+id]) {
    if (importing) transient(storage).delete(key);
    const existing=valueIn(map,key,storage);
    if (typeof existing!=='string' || !existing) continue;
    map[key]={value:existing,destination:importing?null:subApiDestination(preset)};
    changed=true;
  }
  if (changed) save(map,storage);
}
