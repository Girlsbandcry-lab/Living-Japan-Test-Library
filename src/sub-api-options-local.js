import {parseAdvancedFields} from './sub-api-advanced-fields.js';
import {portableExtraBody, publicSubApiUrl} from './sub-api-options-backup.js';

const storageKey = 'living_japan_sub_api_private_fields_v1';
let memory = {};
const own = (object,key) => Object.hasOwn(object,key);
const idOf = preset => String(preset?.id || preset?.presetId || 'custom_default');
export function subApiDestination(preset={},knownKey=preset.apiKey || preset.api_key || '') {
  return JSON.stringify([preset.mode || 'custom_direct', preset.format || 'openai_chat', publicSubApiUrl(preset.url || '',knownKey),
    preset.mode==='st_profile' ? preset.profileId || '' : '']);
}
export function subApiDeviceStorage() {
  if (typeof window==='undefined' || typeof document==='undefined') return null;
  try { return window.localStorage; } catch { return null; }
}
function readAll(storage) {
  if (!storage) return memory;
  try { return JSON.parse(storage.getItem(storageKey) || '{}') || {}; } catch { return memory; }
}
function writeAll(data,storage) {
  if (storage) {
    if (Object.keys(data).length) storage.setItem(storageKey,JSON.stringify(data));
    else storage.removeItem(storageKey);
  } else memory=data;
}
function splitStructured(raw,field,knownKey) {
  if (!raw) return raw;
  let value;
  try { value=parseAdvancedFields({[field]:raw})[field]; } catch { return ''; }
  const cleaned=field==='extraBody' ? portableExtraBody(value,knownKey) : value;
  // Comments, YAML anchors and their names need not travel with a portable configuration.
  const containsNotes=typeof raw==='string' && /(?:^|\s)[#&*]/m.test(raw);
  if (!containsNotes && JSON.stringify(cleaned)===JSON.stringify(value)) return raw;
  return Object.keys(cleaned).length ? JSON.stringify(cleaned,null,2) : '';
}
export function splitSubApiLocalFields(preset={}) {
  const shared={...preset}, privateFields={};
  const knownKey=String(preset.apiKey || preset.api_key || '').trim();
  delete shared.apiKey;
  delete shared.api_key;
  delete shared.extraHeaders;
  for (const field of ['url','extraBody','excludeBody']) {
    if (!own(preset,field)) continue;
    const raw=preset[field];
    const value=field==='url' ? publicSubApiUrl(raw,knownKey) : splitStructured(raw,field,knownKey);
    if (value===raw) continue;
    shared[field]=value;
    privateFields[field]={shared:value,raw};
  }
  return {shared,privateFields};
}
export function saveSubApiLocalFields(preset,storage=subApiDeviceStorage()) {
  const {shared,privateFields}=splitSubApiLocalFields(preset);
  const id=idOf(preset), all={...readAll(storage)};
  if (Object.keys(privateFields).length) {
    Object.defineProperty(all,id,{value:{destination:subApiDestination(shared),fields:privateFields},enumerable:true,configurable:true});
  } else if (own(all,id)) delete all[id];
  else return shared;
  writeAll(all,storage);
  return shared;
}
export function restoreSubApiLocalFields(preset,storage=subApiDeviceStorage()) {
  const restored={...preset};
  const all=readAll(storage),id=idOf(preset);
  const record=own(all,id)?all[id]:null;
  if (!record) return restored;
  const knownUrl=record.fields?.url;
  const identity=knownUrl && knownUrl.raw===preset.url ? {...preset,url:knownUrl.shared} : preset;
  if (record.destination!==subApiDestination(identity)) return restored;
  for (const field of ['url','extraBody','excludeBody']) {
    const part=record.fields?.[field];
    if (part && part.shared===preset[field]) restored[field]=part.raw;
  }
  return restored;
}
export function clearSubApiLocalFields(id,storage=subApiDeviceStorage()) {
  const all={...readAll(storage)};
  if (own(all,id)) { delete all[id];writeAll(all,storage); }
}
