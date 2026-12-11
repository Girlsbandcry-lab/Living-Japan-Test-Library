// LJ-R60C-PROJECT-SESSION: review cards, conversation and unsent input belong to one open draft.

export function newProjectView() {
  return {
    aiSubMode: 'survey',
    dirty: false,
    surveyForm: {}, checklist: null, customBatchEntry:false,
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
  function restore(draft, view) {
    views.set(draft, {...newProjectView(), ...view});
  }
  // LJ61D-STAGING-WARNING: active and parked queues share the lifetime of this open workshop.
  function pendingCount(draft) {
    if (draft) return (draft === active ? state : views.get(draft))?.stagingItems?.length || 0;
    let total = 0;
    for (const record of state.projects.values()) total += pendingCount(record.draft);
    return total;
  }
  return {enterProjectView, pendingCount, restore, forDraft:draft=>draft===active?state:views.get(draft)};
}

export function draftViewSnapshot(state) {
  // Book text belongs to the host. Reopen its current edition using the saved selection.
  const {charBlueEntries, workshopSummaryEntries, loadedBookNames, bookCategories, bookPickerState,
    booksRestored, assembledPromptPreview, ...fields} = newProjectView();
  const view = Object.fromEntries(Object.keys(fields).map(key => [key, state[key]]));
  const {classifying, ...picker} = state.bookPickerState || {};
  view.bookPickerState = picker;
  return view;
}

export function stagingWarning(count) {
  return count ? `待审草稿台尚有 ${count} 条未导入内容。` : '';
}
