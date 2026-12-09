// LJ-R60C-PROJECT-SESSION: review cards, conversation and unsent input belong to one open draft.
export const DEFAULT_WORKBENCH_NOTES = '自然中文白描空间格局、材质细节、照明与动线，禁写空洞抒情套话与人物台词。';

export function newProjectView() {
  return {
    aiSubMode: 'survey',
    dirty: false,
    pickedMap: new Map(),
    aiChatHistory: [], aiChatInput: '', stagingItems: [], compileWarnings: [],
    targetNodeForAi: null, assembledPromptPreview: '', rawPasteText: '',
    checklistPasteOpen: false, checklistPasteRaw: '', manualPasteOpen: false,
    showRawStagingSource: false, requestSourcesOpen: {},
    summaryApprovalOpen: false, summaryDraftBook: '', summaryDraftTitle: '', summaryDraftBody: '',
    bookNames: null, loadedBookNames: [], charBlueEntries: [], checkedBookKeys: null, booksRestored: false,
    bookPickerState: {}, bookCategories: new Map(), discussionStarted:false,
    workshopSummaryEntries: [],
    includeChannelPreset: false, includeMainStory: false, enableWebSearch: true,
    sliceRawConds: new Map(), selectedNodeId: null, selectedContainerId: null, selectedMaterialId: null,
    editingSliceId: null, pendingPinPos: null, formExpanded: false, boxSelection: null,
  };
}

// Draft objects remain stable when their author/work identifiers are edited; imports get their own view.
export function createProjectViews(state) {
  const views = new WeakMap();
  let active;
  function enterProjectView(draft) {
    if (active === draft) return;
    if (active) {
      const view = views.get(active);
      for (const key of Object.keys(view)) view[key] = state[key];
    }
    if (!views.has(draft)) {
      const view = newProjectView();
      if (draft.places?.length || draft.workbenchMaterials?.length || draft.workbenchChecklist?.length) view.aiSubMode = 'workspace';
      views.set(draft, view);
    }
    Object.assign(state, views.get(draft));
    active = draft;
  }
  // LJ61D-STAGING-WARNING: active and parked queues share the lifetime of this open workshop.
  function pendingCount(draft) {
    if (draft) return (draft === active ? state : views.get(draft))?.stagingItems?.length || 0;
    let total = 0;
    for (const record of state.projects.values()) total += pendingCount(record.draft);
    return total;
  }
  return {enterProjectView, pendingCount};
}

export function stagingWarning(count) {
  return count ? `待审草稿台尚有 ${count} 条未导入内容。` : '';
}
