// LJ-R60B-SUB-API: an absent slot may inherit once; an explicitly detached slot stays detached.
export const SUB_API_FUNCTION_SLOTS = Object.freeze(['anchorPlanner', 'postReplyCast', 'fuzzyTimePlace', 'authorWorkbench', 'worldbookClassifier']);
export const WORLDBOOK_CLASSIFIER_LABEL = '各模块分类条目 AI';

// A migrated classifier can coexist with older, independently configured workbench projects.
export function hasSharedSubApiPool(settings) {
  const bindings = settings?.subApiBindings;
  return Array.isArray(settings?.subApiPresets) || Boolean(bindings &&
    (!Object.hasOwn(bindings, 'worldbookClassifier') || Object.keys(bindings).length > 1));
}

export const UNBOUND_SUB_API_LABEL = '（原预设已失效，请重新选择）';
export const UNBOUND_SUB_API_ERROR = '当前功能绑定的副接口预设已失效或被删除，请先挂上有效的副接口预设后再试';

export function validSubApiBinding(value, presets, inventory) {
  const ref = typeof value === 'string' ? value.trim() : '';
  if (ref.startsWith('custom:')) {
    const preset = presets.find(p => p.id === ref.slice(7));
    if (!preset) return '';
    if (preset.mode === 'st_profile' && !validSubApiBinding('st_profile:' + (preset.profileId || ''), presets, inventory)) return '';
    return ref;
  }
  if (ref.startsWith('st_profile:')) {
    const id = ref.slice(11);
    if (!id || id === '__active__') return '';
    return !inventory?.authoritative || inventory.profiles.some(p => p.id === id) ? ref : '';
  }
  return '';
}

export function normalizeCopilotProjectBinding(value, presets, inventory, sharedPool) {
  const ref = typeof value === 'string' ? value.trim() : '';
  if (!ref || ref.startsWith('custom:')) return validSubApiBinding(ref, presets, inventory);
  if (ref === '__active__') return sharedPool ? '' : ref;
  // Older projects stored the host profile's bare ID. Keep the same profile when adopting shared slots.
  const named = validSubApiBinding(ref.startsWith('st_profile:') ? ref : 'st_profile:' + ref, presets, inventory);
  return named && !sharedPool ? named.slice(11) : named;
}

export function normalizeSubApiBindings(rawBindings, presets = [], legacy = null, inventory = null, legacyProjects = []) {
  const saved = rawBindings || {};
  const prior = legacy?.mode === 'st_profile' && legacy.profileId && legacy.profileId !== '__active__';
  const first = presets[0];
  const initial = prior ? validSubApiBinding('st_profile:' + legacy.profileId, presets, inventory)
    : first ? validSubApiBinding('custom:' + first.id, presets, inventory) : inventory?.defaultProfileId ? 'st_profile:' + inventory.defaultProfileId : '';
  const slots = Object.fromEntries(SUB_API_FUNCTION_SLOTS.map(slot => [slot,
    Object.hasOwn(saved, slot) ? validSubApiBinding(saved[slot], presets, inventory) : initial]));
  // LJ-S1-CLASSIFIER: both directory pickers inherit the same previously configured connection once.
  if (!Object.hasOwn(saved, 'worldbookClassifier')) {
    const namedSlots = Object.hasOwn(saved, 'anchorPlanner') || Object.hasOwn(saved, 'authorWorkbench');
    const oldGlobal = validSubApiBinding(saved.anchorPlanner, presets, inventory) ||
      validSubApiBinding(saved.authorWorkbench, presets, inventory) ||
      (!namedSlots && (prior || legacy?.mode === 'custom_direct') ? initial : '');
    const projects = new Set(Array.from(legacyProjects, ref => validSubApiBinding(ref, presets, inventory)).filter(Boolean));
    if (oldGlobal) slots.worldbookClassifier = oldGlobal;
    else if (projects.size) slots.worldbookClassifier = projects.size === 1 ? [...projects][0] : '';
    else if (namedSlots) slots.worldbookClassifier = '';
  }
  return slots;
}

export const SUB_API_PROFILE_UNAVAILABLE = '酒馆连接方案暂时无法读取，请等连接管理器就绪后再试。';

export function subApiProfileInventory(context) {
  const ctx = typeof context === 'function' ? context() : context;
  const manager = ctx?.ConnectionManagerRequestService;
  const unknown = { profiles: [], authoritative: false, defaultProfileId: '' };
  if (!manager || ctx?.extensionSettings?.disabledExtensions?.includes('connection-manager')) return unknown;
  const registry = ctx.extensionSettings?.connectionManager;
  try {
    const rows = manager.getSupportedProfiles ? manager.getSupportedProfiles() : registry?.profiles;
    if (!Array.isArray(rows) || !rows.length && !Array.isArray(registry?.profiles)) return unknown;
    const profiles = rows.filter(p => p?.id).map(({ id, name, model, api, preset }) => ({ id, name, model, api, preset }));
    const selected = profiles.find(p => p.id === registry?.selectedProfile) || profiles[0];
    return { profiles, authoritative: true, defaultProfileId: selected?.id || '' };
  } catch {
    return unknown;
  }
}

export function requireNamedSubApiProfile(context, id, externalSender = false) {
  const ctx = typeof context === 'function' ? context() : context;
  const manager = ctx?.ConnectionManagerRequestService;
  const inventory = subApiProfileInventory(ctx);
  if (inventory.authoritative) {
    if (!inventory.profiles.some(p => p.id === id)) throw new Error(UNBOUND_SUB_API_ERROR);
    if (externalSender || typeof manager?.sendRequest === 'function') return;
  } else if (manager && !manager.getSupportedProfiles && !ctx.extensionSettings?.disabledExtensions?.includes('connection-manager') &&
      typeof manager.getProfile === 'function' && (externalSender || typeof manager.sendRequest === 'function')) {
    try {
      if (manager.getProfile(id)?.id === id) return;
    } catch { /* An older host may not expose its inventory before startup completes. */ }
  }
  throw new Error(SUB_API_PROFILE_UNAVAILABLE);
}
