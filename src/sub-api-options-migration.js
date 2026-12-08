import {isRecord, isSecretField} from './sub-api-advanced-fields.js';
import {bindStoredSubApiKeys,readSubApiPresetKey,readSubApiPresetHeaders,writeSubApiPresetKey,writeSubApiPresetHeaders} from './sub-api-credentials.js';
import {restoreSubApiLocalFields,saveSubApiLocalFields,splitSubApiLocalFields} from './sub-api-options-local.js';
export {subApiDeviceStorage} from './sub-api-options-local.js';
function storedPresets(settings) {
  return (Array.isArray(settings?.subApiPresets) ? settings.subApiPresets : [settings?.subApi]).filter(isRecord);
}
export function bindKnownSubApiDestinations(settings,storage,importing=false) {
  for (const preset of storedPresets(settings)) bindStoredSubApiKeys(preset,storage,importing);
}
function withKnownKey(preset,storage) {
  const id=preset.id || preset.presetId || 'custom_default';
  const key=preset.apiKey || preset.api_key || readSubApiPresetKey(id,storage);
  return key?{...preset,apiKey:key}:preset;
}
function needsSeparation(preset,storage) {
  return isRecord(preset) && (Object.keys(splitSubApiLocalFields(withKnownKey(preset,storage)).privateFields).length ||
    Object.keys(preset).some(key=>isSecretField(key) || key==='extraHeaders'));
}
export function needsSubApiMigration(settings,storage) {
  return needsSeparation(settings?.subApi,storage) || storedPresets(settings).some(preset=>needsSeparation(preset,storage));
}
export function migrateSubApiSettings(settings,storage) {
  if (!needsSubApiMigration(settings,storage)) return settings;
  function migrate(preset) {
    if (!needsSeparation(preset,storage)) return preset;
    const id=preset.id || preset.presetId || 'custom_default';
    const shared=saveSubApiLocalFields(withKnownKey(preset,storage),storage);
    const key=String(preset.apiKey || preset.api_key || '').trim();
    const headers=typeof preset.extraHeaders==='string' ? preset.extraHeaders : '';
    if (key) writeSubApiPresetKey(id,key,storage,shared);
    if (headers) writeSubApiPresetHeaders(id,headers,storage,shared);
    for (const prop of Object.keys(shared)) if (isSecretField(prop)) delete shared[prop];
    const restored=restoreSubApiLocalFields(shared,storage);
    if (['url','extraBody','excludeBody'].some(field=>restored[field]!==preset[field]) ||
        (key && key!==readSubApiPresetKey(id,storage,shared)) ||
        (headers && headers!==readSubApiPresetHeaders(id,storage,shared))) {
      throw new Error('本机未能保存副接口的私有设置；原存档已保留。');
    }
    return shared;
  }
  const result={...settings};
  if (isRecord(result.subApi)) result.subApi=migrate(result.subApi);
  if (Array.isArray(result.subApiPresets)) result.subApiPresets=result.subApiPresets.map(migrate);
  return result;
}
