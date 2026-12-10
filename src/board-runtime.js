// LJ-BOARD-MATERIALS-20261118: a new world shares the engine and user controls, and starts with its own corpus.
export function createBoardRuntime(template, board) {
  const id = typeof board === 'string' ? board : board?.id;
  if (!id || id === 'japan') return template;
  if (template.isolatedBoardRuntime && template.boardId === id) return template;
  // LJ-049: validate data at assembly, beyond the fixed board definition file.
  for (const key of ['groups', 'places']) {
    if (board?.[key] !== undefined && (!Array.isArray(board[key]) || board[key].some(row => typeof row?.id !== 'string' || !row.id))) {
      throw new Error('板块资料的地点目录格式无效：' + key);
    }
  }
  const materials = board?.materials ?? {};
  // Simple board packages list categories directly. A full registration also supports regions and fragments.
  const boardMaterials = Array.isArray(materials)
    ? { categories: Object.fromEntries(materials.map(row => {
      if (!row?.id) throw new Error('资料包词条缺少编号');
      return [row.id, row];
    })) }
    : materials;
  if (typeof boardMaterials !== 'object' || !boardMaterials) throw new Error('板块资料的词条登记格式无效');
  for (const key of ['categories', 'regions', 'fragments', 'places', 'bindings']) {
    const value = boardMaterials[key];
    if (value !== undefined && (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.values(value).some(row => !row || typeof row !== 'object' || Array.isArray(row)))) {
      throw new Error('板块资料的词条登记格式无效：' + key);
    }
  }
  const { settingsKey, textOverrideKey, uiPreferencesKey, textOverrideFormat, productId,
    outputTag, macroName, buttonName, legacyPromptId, schemaVersion, releaseId, version } = template;
  const data = { settingsKey, textOverrideKey, uiPreferencesKey, textOverrideFormat, productId,
    outputTag, macroName, buttonName, legacyPromptId, schemaVersion, releaseId, version,
    boardId: id, isolatedBoardRuntime: true, regionPackageMode: true,
    boardCalendarMode: board?.period === '现代' ? 'modern' : 'stage',
    boardMaterials: structuredClone(boardMaterials),
    layerOrder: [...template.layerOrder], wrappers: structuredClone(template.wrappers),
    defaultSettings: { ...structuredClone(template.defaultSettings), groups: {}, packages: {}, builtinFavoritePlaceIds: [], favoritePlaceIds: [] },
    defaultUIPreferences: structuredClone(template.defaultUIPreferences),
    groupLabels: {}, directTriggerExclusions: {}, placeNameAliases: {}, placePresentation: {},
    locationBrowse: { schemaVersion: 1, regions: [], areas: [], objects: [] },
    administrativeTree: { schemaVersion: 1, rootNodeIds: [], nodes: [] },
    runtimeTextManifest: { schemaVersion: 1, bodies: {}, summaries: {} },
    editableTextSlots: { schemaVersion: 1, staticCount: 0, dynamicPackageCount: 0, dynamicSlotCount: 0, slotCount: 0, slots: {} },
    textConversion: { ...structuredClone(template.textConversion || {}), protectedNames: [] },
    packages: [], bodyRecords: [], controlGroups: [], places: [], adminNodes: [], regionMarkers: [],
    calendarSegments: [], mapRegions: [], walkingInterests: [], runtimeContextAnchors: [],
    placeAdminRelations: [], objectAdminEvidence: [], contentFallbacks: [], objectGroups: [],
  };
  return data;
}

