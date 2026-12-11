import { listSubApiProfiles, normalizeSubApiPresets } from '../src/sub-api-client.js';
import { normalizeSubApiBindings, subApiProfileInventory, validSubApiBinding, UNBOUND_SUB_API_LABEL } from '../src/sub-api-bindings.js';
import { esc } from './dom.js';

export function subApiBindingOptions(value, selectedId, context, allowDetach = false) {
  const presets = normalizeSubApiPresets(value?.subApiPresets, value?.subApi);
  const { profiles } = listSubApiProfiles(context);
  const inventory = subApiProfileInventory(context);
  const available = presets.filter(p => validSubApiBinding('custom:' + p.id, presets, inventory));
  const customOpts = available.map(p => {
    const ref = `custom:${p.id}`;
    return `<option value="${esc(ref)}"${ref === selectedId ? ' selected' : ''}>★ ${esc(p.name)}${p.model ? `（${esc(p.model)}）` : ''}</option>`;
  }).join('');
  const profileOpts = profiles.map(p => {
    const ref = `st_profile:${p.id}`;
    return `<option value="${esc(ref)}"${ref === selectedId ? ' selected' : ''}>🔗 ${esc(p.rawName || p.name)}${p.model ? `（${esc(p.model)}）` : ''}</option>`;
  }).join('');
  const listed = available.some(p => 'custom:' + p.id === selectedId) || profiles.some(p => 'st_profile:' + p.id === selectedId);
  const detached = allowDetach ? '<option value=""' + (!selectedId ? ' selected' : '') + '>未绑定</option>' : '';
  const unavailable = listed || (allowDetach && !selectedId) ? '' : `<option value="${esc(selectedId || '')}" selected>${selectedId ? '（所选酒馆连接暂不可用）' : UNBOUND_SUB_API_LABEL}</option>`;
  return unavailable + detached + (
    (customOpts ? `<optgroup label="独立副接口预设">${customOpts}</optgroup>` : '') +
    (profileOpts ? `<optgroup label="酒馆已保存的连接方案">${profileOpts}</optgroup>` : '')
  );
}

export function subApiSlotOptions(settings, slotKey, context) {
  const presets = normalizeSubApiPresets(settings?.subApiPresets, settings?.subApi);
  const binding = normalizeSubApiBindings(settings?.subApiBindings, presets, settings?.subApi, subApiProfileInventory(context))[slotKey];
  return subApiBindingOptions(settings, binding, context, slotKey === 'worldbookClassifier');
}

export function subApiSlotControl(store, context, slotKey) {
  return {
    options: () => subApiSlotOptions(store?.read?.()?.livingJapanSettings, slotKey, context),
    save: value => store.update(draft => {
      const settings = draft.livingJapanSettings ||= {};
      const presets = normalizeSubApiPresets(settings.subApiPresets, settings.subApi);
      const inventory = subApiProfileInventory(context);
      const slots = settings.subApiBindings ||= {};
      if (slotKey === 'authorWorkbench' && !Object.hasOwn(slots, 'worldbookClassifier')) {
        slots.worldbookClassifier = normalizeSubApiBindings(slots, presets, settings.subApi, inventory).worldbookClassifier;
      }
      slots[slotKey] = validSubApiBinding(value, presets, inventory);
    }),
  };
}

export const classifierControl = (store, context) => subApiSlotControl(store, context, 'worldbookClassifier');
