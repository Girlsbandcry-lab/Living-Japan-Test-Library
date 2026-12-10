import { normalizeSubApiPresets } from './sub-api-client.js';
import { hasSharedSubApiPool, normalizeSubApiBindings, normalizeCopilotProjectBinding, SUB_API_FUNCTION_SLOTS, subApiProfileInventory, validSubApiBinding } from './sub-api-bindings.js';

// Settings and work drafts are separate files. Reconcile saved references even when the workbench is closed.
export function watchSubApiBindings({ store, workshop, getContext, refreshSelectors }) {
  const context = getContext();
  let inventory = subApiProfileInventory(context);
  let lastPool, lastSlots, lastLabels;
  let knownTargets = new Set();
  let validateProject;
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
    const detachedProfiles = new Map();
    if (snapshot.authoritative) {
      for (const preset of presets) {
        if (preset.mode === 'st_profile' && preset.profileId && !validSubApiBinding('st_profile:' + preset.profileId, presets, snapshot)) {
          detachedProfiles.set(preset.id, preset.profileId);
        }
      }
    }
    const slotKey = JSON.stringify(slots.map(slot => [slot, bindings[slot]]));
    const sharedPool = hasSharedSubApiPool(settings);
    validateProject = ref => disposed ? ref : normalizeCopilotProjectBinding(ref, presets, snapshot, sharedPool);
    const poolKey = JSON.stringify([sharedPool, presets.map(p => [p.id, p.mode, p.profileId]), snapshot.authoritative, snapshot.profiles.map(p => p.id)]);
    const labels = JSON.stringify([presets.map(p => [p.name,p.model,p.format,p.viaTavern]), snapshot.profiles.map(p => [p.name,p.model])]);
    if (lastPool !== poolKey || lastSlots !== slotKey || lastLabels !== labels) refreshSelectors?.();
    lastLabels = labels;
    if (lastPool === poolKey && lastSlots === slotKey) return pending;
    const targets = new Set(presets.map(p => 'custom:' + p.id));
    // An unavailable host inventory is not a deletion event.
    if (snapshot.authoritative) for (const profile of snapshot.profiles) targets.add('st_profile:' + profile.id);
    else for (const ref of knownTargets) if (ref.startsWith('st_profile:')) targets.add(ref);
    const removed = new Set([...knownTargets].filter(ref => !targets.has(ref)));
    knownTargets = targets;
    const needsClassifier = !Object.hasOwn(bindings, 'worldbookClassifier');
    const scanDrafts = lastPool !== poolKey || needsClassifier;
    lastPool = poolKey;
    lastSlots = slotKey;

    pending = pending.catch(() => {}).then(async () => {
      if (disposed) return;
      if (invalid.length || detachedProfiles.size) {
        await store.update(draft => {
          if (disposed) return;
          const latest = draft.livingJapanSettings;
          for (const preset of Array.isArray(latest.subApiPresets) ? latest.subApiPresets : []) {
            // Keep changes made while this write waited, including the author's choice of a new target.
            if (preset?.mode === 'st_profile' && detachedProfiles.has(preset.id) && detachedProfiles.get(preset.id) === preset.profileId) {
              preset.profileId = '';
            }
          }
          const currentPresets = normalizeSubApiPresets(latest.subApiPresets, latest.subApi);
          const current = latest.subApiBindings;
          for (const slot of invalid) {
            if (current && current[slot] === bindings[slot] &&
                (removed.has(current[slot]) || !validSubApiBinding(current[slot], currentPresets, inventory))) current[slot] = '';
          }
        });
      }
      // Validate work drafts against the committed settings, including any intervening manual rebind.
      const projectChoices = new Set();
      if (scanDrafts) await workshop?.reconcileCopilotProfiles?.(ref => {
        if (removed.has(ref) || removed.has('st_profile:' + ref)) return '';
        if (needsClassifier) {
          const choice = normalizeCopilotProjectBinding(ref, presets, snapshot, true);
          if (choice) projectChoices.add(choice);
        }
        return validateProject(ref);
      });
      if (disposed) return;
      const migrateClassifier = needsClassifier && (slots.length || projectChoices.size || settings.subApiPresets?.length || settings.subApi?.mode === 'custom_direct' ||
        settings.subApi?.mode === 'st_profile' && settings.subApi.profileId !== '__active__' && settings.subApi.profileId);
      if (migrateClassifier) await store.update(draft => {
        const latest = draft.livingJapanSettings;
        if (disposed || Object.hasOwn(latest.subApiBindings || {}, 'worldbookClassifier')) return;
        const currentPresets = normalizeSubApiPresets(latest.subApiPresets, latest.subApi);
        const migrated = normalizeSubApiBindings(latest.subApiBindings, currentPresets, latest.subApi, inventory, projectChoices);
        (latest.subApiBindings ||= {}).worldbookClassifier = migrated.worldbookClassifier;
      });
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
