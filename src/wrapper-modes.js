// LJ-R31-WRAPPERS: one ordered set for quick controls, common settings and portable files.
export const WRAPPER_MODES = [
  ['background', '背景'],
  ['brief', '简写'],
  ['standard', '标准'],
  ['detailed', '细写'],
  ['guided', '引导'],
];
export const WRAPPER_IDS = WRAPPER_MODES.map(([id]) => id);
export const BUILTIN_WRAPPER_SET = new Set(WRAPPER_IDS);
const SHORT_LABELS = new Map(WRAPPER_MODES);

export function normalizeWrapperProfiles(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const list = [];
  for (const item of raw) {
    const id = typeof item?.id === 'string' ? item.id.trim() : '';
    const label = typeof item?.label === 'string' ? item.label.trim() : '';
    if (!id || !label || BUILTIN_WRAPPER_SET.has(id) || seen.has(id)) continue;
    if (typeof item.top !== 'string' || typeof item.bottom !== 'string') continue;
    seen.add(id);
    list.push({
      id,
      label,
      top: item.top,
      bottom: item.bottom,
      ...(BUILTIN_WRAPPER_SET.has(item.derivedFrom) ? { derivedFrom: item.derivedFrom } : {}),
    });
  }
  return list;
}

export function normalizeWrapperOverrides(raw, builtinWrappers = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out = {};
  const ids = [...new Set([...WRAPPER_IDS, ...Object.keys(builtinWrappers || {})])];
  for (const mode of ids) {
    const custom = raw[mode];
    if (typeof custom?.top !== 'string' || typeof custom?.bottom !== 'string') continue;
    const base = builtinWrappers?.[mode];
    const rawLabel = typeof custom.label === 'string' ? custom.label.trim() : '';
    const defaultShort = SHORT_LABELS.get(mode) || '';
    const defaultFull = base?.label || defaultShort;
    const hasCustomLabel = Boolean(rawLabel && rawLabel !== defaultFull && rawLabel !== defaultShort);
    if (base && !hasCustomLabel && custom.top === base.top && custom.bottom === base.bottom) continue;
    out[mode] = {
      ...(hasCustomLabel ? { label: rawLabel } : {}),
      top: custom.top,
      bottom: custom.bottom,
    };
  }
  return Object.keys(out).length ? out : undefined;
}

export function normalizeWrapperSettings(raw = {}, builtinWrappers = {}) {
  const wrappers = normalizeWrapperOverrides(raw?.wrappers, builtinWrappers);
  const profiles = normalizeWrapperProfiles(raw?.wrapperProfiles);
  const candidate = typeof raw?.wrapperMode === 'string' ? raw.wrapperMode : '';
  const validBuiltin = BUILTIN_WRAPPER_SET.has(candidate) || Object.hasOwn(builtinWrappers || {}, candidate);
  const validCustom = profiles.some(profile => profile.id === candidate);
  return {
    wrapperMode: validBuiltin || validCustom ? candidate : 'background',
    ...(wrappers ? { wrappers } : {}),
    ...(profiles.length ? { wrapperProfiles: profiles } : {}),
  };
}

export function resolveWrapperChoices(settings = {}, builtinWrappers = {}) {
  const overrides = settings?.wrappers || {};
  const profiles = normalizeWrapperProfiles(settings?.wrapperProfiles);
  const ids = [...new Set([...WRAPPER_IDS, ...Object.keys(builtinWrappers || {})])];
  const builtins = ids
    .filter(id => BUILTIN_WRAPPER_SET.has(id) || Object.hasOwn(builtinWrappers || {}, id))
    .map(id => {
      const base = builtinWrappers?.[id] || {};
      const custom = overrides[id];
      const defaultShort = SHORT_LABELS.get(id) || base.label || id;
      const defaultFull = base.label || defaultShort;
      const customLabel = typeof custom?.label === 'string' && custom.label.trim() ? custom.label.trim() : '';
      const customized = Boolean(custom && (
        customLabel ||
        (typeof base.top === 'string' ? custom.top !== base.top : true) ||
        (typeof base.bottom === 'string' ? custom.bottom !== base.bottom : true)
      ));
      return {
        id,
        label: customLabel || defaultFull,
        shortLabel: customLabel || defaultShort,
        defaultLabel: defaultFull,
        top: typeof custom?.top === 'string' ? custom.top : (base.top || ''),
        bottom: typeof custom?.bottom === 'string' ? custom.bottom : (base.bottom || ''),
        defaultTop: base.top || '',
        defaultBottom: base.bottom || '',
        builtin: true,
        customized,
      };
    });
  const derived = profiles.map(profile => ({
    id: profile.id,
    label: profile.label,
    shortLabel: profile.label,
    defaultLabel: profile.label,
    top: profile.top,
    bottom: profile.bottom,
    defaultTop: profile.top,
    defaultBottom: profile.bottom,
    builtin: false,
    customized: true,
    derivedFrom: profile.derivedFrom || 'background',
  }));
  return [...builtins, ...derived];
}

export function resolveActiveWrapper(settings = {}, builtinWrappers = {}) {
  const choices = resolveWrapperChoices(settings, builtinWrappers);
  return choices.find(item => item.id === settings?.wrapperMode) || choices[0] || {
    id: 'background',
    label: '背景（默认）',
    shortLabel: '背景',
    top: '',
    bottom: '',
    builtin: true,
    customized: false,
  };
}
