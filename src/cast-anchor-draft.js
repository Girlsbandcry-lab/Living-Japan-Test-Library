// LJ-R62C-CHAT-DRAFT: selection and managed people belong to one card and one chat.
export function anchorDraftId(ctx = {}) {
  const card = ctx.characters?.[ctx.characterId];
  const owner = ctx.groupId != null && ctx.groupId !== '' ? ['group', ctx.groupId] : ['card', card?.avatar || card?.name || ctx.characterId];
  return owner[1] == null ? '' : JSON.stringify([...owner, ctx.chatId ?? ctx.getCurrentChatId?.() ?? card?.chat ?? '']);
}

const fields = ['selectedWorldKeys', 'selectedCharKeys', 'selectedScopeIds', 'extraLoadedBooks',
  'includeCardBio', 'includePersona', 'includeMainStory', 'customSummaryText', 'stageProjectionMode', 'step2PreferenceText',
  'knownStageScopeIds', 'stageTone', 'reviewCharacterName', 'suggestedCharacters', 'batchCandidates', 'activeStep', 'subView', 'step2Phase', 'step3MissingNames',
  'batchDirectoryStats', 'manualDraft', 'draftCharacters', 'managedThroughFloor', 'pickerState',
  'resumeView', 'readingEntryKey', 'customSummaryOpen', 'inlineScopeDrawerOpen'];
const selections = new Set(['selectedWorldKeys', 'selectedCharKeys', 'selectedScopeIds']);
const storageKey = id => 'livingJapan.anchorDraft.v1.' + id;

export function readAnchorDraft(id, storage = globalThis.localStorage) {
  if (!id) return null;
  try { return JSON.parse(storage?.getItem(storageKey(id)) || 'null'); }
  catch { return null; }
}

export function saveAnchorDraft(state, storage) {
  if (!state.chatSignature || state.loadingContext) return;
  const data = Object.fromEntries(fields.map(k => [k, selections.has(k) ? [...state[k]] : state[k]]));
  if (data.step2Phase === 'streaming') data.step2Phase = 'scope';
  if (data.subView === 'receipt') data.subView = state.receiptOrigin || 'overview';
  storage?.setItem(storageKey(state.chatSignature), JSON.stringify(data));
}

export function restoreAnchorDraft(state, saved, defaults) {
  for (const k of fields) {
    const value = saved && Object.hasOwn(saved, k) ? saved[k] : defaults[k];
    state[k] = selections.has(k) ? new Set(value) : structuredClone(value);
  }
  if (saved && !Object.hasOwn(saved, 'resumeView') && state.activeStep > 1) state.resumeView = 'wizard';
}
