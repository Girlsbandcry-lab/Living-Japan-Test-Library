import { normalizeSubApiPresets } from './sub-api-client.js';
import { normalizeCopilotProjectBinding, SUB_API_FUNCTION_SLOTS, subApiProfileInventory, validSubApiBinding } from './sub-api-bindings.js';

// Settings and work drafts are separate files. Reconcile saved references even when the workbench is closed.
export function watchSubApiBindings({ store, workshop, getContext, refreshSelectors }) {
  const context = getContext();
  let inventory = subApiProfileInventory(context);
  let lastPool, lastSlots, lastLabels;
  let validateCurrent, validateProject;
  let disposed = false;
  let pending = Promise.resolve();
  const report = error => console.error('[Living Japan] 副接口引用清理未完成', error);

  function synchronize(settings = {}) {
    if (disposed) return pending;
    const presets = normalizeSubApiPresets(settings.subApiPresets, settings.subApi);
    const snapshot = inventory;
    const validate = id => validSubApiBinding(id, presets, snapshot);
    const bindings = settings.subApiBindings || {};
    const slots = SUB_API_FUNCTION_SLOTS.filter(slot => Object.hasOwn(bindings, slot));
    const invalid = slots.filter(slot => bindings[slot] !== validate(bindings[slot]));
    const slotKey = JSON.stringify(slots.map(slot => [slot, bindings[slot]]));
    const sharedPool = Array.isArray(settings.subApiPresets) || Boolean(settings.subApiBindings);
    validateCurrent = validate;
    validateProject = ref => disposed ? ref : normalizeCopilotProjectBinding(ref, presets, snapshot, sharedPool);
    const poolKey = JSON.stringify([sharedPool, presets.map(p => p.id), snapshot.authoritative, snapshot.profiles.map(p => p.id)]);
    const labels = JSON.stringify([presets.map(p => [p.name,p.model]), snapshot.profiles.map(p => [p.name,p.model])]);
    if (lastPool !== poolKey || lastSlots !== slotKey || lastLabels !== labels) refreshSelectors?.();
    lastLabels = labels;
    if (lastPool === poolKey && lastSlots === slotKey) return pending;
    const scanDrafts = lastPool !== poolKey;
    lastPool = poolKey;
    lastSlots = slotKey;

    pending = pending.catch(() => {}).then(async () => {
      if (disposed) return;
      if (invalid.length) {
        await store.update(draft => {
          const current = draft.livingJapanSettings.subApiBindings;
          for (const slot of invalid) {
            if (!disposed && current && current[slot] === bindings[slot] && !validateCurrent(current[slot])) current[slot] = '';
          }
        });
      }
      if (!disposed && scanDrafts) await workshop?.reconcileCopilotProfiles?.(ref => validateProject(ref));
    }).catch(error => {
      lastPool = undefined;
      throw error;
    });
    return pending;
  }

  function refresh() {
    inventory = subApiProfileInventory(getContext());
    return synchronize(store.read().livingJapanSettings);
  }
  const events = ['APP_READY','CONNECTION_PROFILE_CREATED','CONNECTION_PROFILE_DELETED','CONNECTION_PROFILE_UPDATED']
    .map(key => context?.eventTypes?.[key]).filter(Boolean);
  const listener = () => refresh().catch(report);
  for (const event of events) context.eventSource?.on?.(event, listener);
  const unsubscribe = store.subscribe(data => { synchronize(data.livingJapanSettings).catch(report); });
  return {
    refresh,
    destroy() {
      disposed = true;
      unsubscribe();
      for (const event of events) (context.eventSource?.off || context.eventSource?.removeListener)?.call(context.eventSource, event, listener);
    },
  };
}
