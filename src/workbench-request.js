import {workbenchCalendarContext} from './workbench-calendar.js';
import {promptAdministrativeParents} from './workbench-parents.js';
import {workbenchMaterialSubjects} from './workbench-material-staging.js';
import {workbenchBatchSize} from './workbench-batches.js';
import {semanticCalendarRule} from './pre-send-semantic.js';
import { buildTitlesOnlySpatialTree, estimateTextTokens } from './workbench-copilot.js';
import { cleanLabelField } from './workbench-protocol.js';
import { orderedTaskSlots } from './task-prompt-materials.js';
import { taskSystemPrompt } from './task-system-prompts.js';
import { WORKBENCH_TASKS } from './workbench-task-prompts.js';
import { subApiWorldbookEntries } from './sub-api-worldbook-sources.js';
import { activeStageProseStyle } from './workbench-prose-style.js';
import { needsWorkbenchTypeDirectory, requestsPlaceTypes, workbenchSpatialTree, workbenchTypeDirectory } from './workbench-spatial-categories.js';

const modeKey = {survey:'workbenchSurvey',batch:'workbenchChecklist',discussion:'workbenchDiscussion',summary:'workbenchSummary'};

const instructionLabels = {
  discussion: '普通讨论', 'plan-checklist': '规划目标清单', 'tree-pack': '生成目录树',
  'place-batch': '生成地点', 'slice-batch': '生成专属切片', 'general-mat': '生成通用词条',
  survey: '开局评估', batch: '洁净独立单发', summary: '提炼阶段总结',
};

function mountedEntries(enabled, entries = []) {
  if (!enabled) return [];
  return subApiWorldbookEntries(entries)
    .filter(entry => entry?.checked !== false && String(entry?.content || '').trim())
    .map(entry => ({
      title: String(entry.title || ''),
      content: String(entry.content),
      ...(entry.bookName && {bookName:entry.bookName}),
      ...(entry.uid != null && {uid:entry.uid}),
      ...(entry.position != null && {position:entry.position}),
    }));
}

function recentDiscussion(history = []) {
  return history
    .filter(row => ['user', 'assistant'].includes(row?.role) && String(row.text || row.content || '').trim())
    .slice(-10)
    .map(row => ({ role: row.role, text: String(row.text || row.content) }));
}

// LJ-R60C-REQUEST: prompts and their source list use the same bounded, project-owned input.
export function captureWorkbenchRequest(mode, state, draft, { userMessage = '', taskKind = '', themes = [], settings, bridge } = {}) {
  const key = modeKey[mode];
  const slots = new Set(orderedTaskSlots(WORKBENCH_TASKS[key],taskSystemPrompt(settings,key)));
  const discussion = mode === 'discussion';
  const batch = mode === 'batch';
  const survey = mode === 'survey';
  const started = state.discussionStarted || (state.aiChatHistory || []).some(row=>row.role==='user');
  const withLore = slots.has('world_lore') && (discussion || (batch && started));
  const bookTitles = survey && slots.has('world_lore') && state.mountCharWorldbook !== false
    ? subApiWorldbookEntries(state.charBlueEntries).filter(e=>e?.checked!==false).map(e=>e.title).filter(Boolean) : [];
  const blueEntries = mountedEntries(withLore && state.mountCharWorldbook !== false, state.charBlueEntries);
  const workshopSummaryEntries = mountedEntries(withLore && state.mountWorkshopWorldbook !== false, state.workshopSummaryEntries);
  let chatHistory = [];
  if (discussion) chatHistory = recentDiscussion(state.aiChatHistory);
  if (mode === 'summary') chatHistory = (state.aiChatHistory || []).filter(row =>
    ['user','assistant'].includes(row?.role) && String(row.text || row.content || '').trim())
    .map(row => ({role:row.role, text:String(row.text || row.content)}));

  let spatialTitles = [], pickedTitles = [], checklist = [], typeDirectory = '', typeRows;
  if (discussion || batch) {
    pickedTitles = [...(state.pickedMap?.values() || [])]
      .map(row => cleanLabelField(row.title)).filter(Boolean).slice(0, discussion ? 40 : 50);
    const pending = (state.checklist || []).filter(row => row && !row.done && (!batch || cleanLabelField(row.name)));
    checklist = (slots.has('batch_targets') ? (discussion ? pending.slice(0, 30) : pending) : [])
      .map(({id, kind, name, parent, brief, targetRef}) => ({id, kind, name, parent, brief, ...(targetRef && {targetRef}), done: false}));
    const needsTypes = discussion ? requestsPlaceTypes(taskKind,userMessage) : checklist.some(needsWorkbenchTypeDirectory);
    if (draft && (needsTypes || draft.places?.some(place=>place.typeId))) typeRows = workbenchSpatialTree(draft,bridge).rows;
    const hints = [userMessage,state.worldNotes,...pickedTitles,...checklist.flatMap(row=>[row.name,row.parent,row.brief])];
    const focusIds = [state.targetNodeForAi,state.selectedContainerId,...checklist.map(row=>row.targetRef)];
    spatialTitles = buildTitlesOnlySpatialTree(draft?.places,typeRows,{focusIds,hints});
    if (draft && slots.has('spatial_catalog')) {
      const admin = promptAdministrativeParents(draft,bridge,hints);
      if (admin.length) spatialTitles.push('可挂接的行政区（PARENT 填编号）',...admin);
      const subjects=workbenchMaterialSubjects(draft);
      if (subjects.length) spatialTitles.push('可追加切片的通用词条（SUBJECT 填编号）',
        ...subjects.map(row=>`- ${row.ch} · ${row.name} [${row.id}] · ${row.regionId}`));
    }
    if (needsTypes && typeRows) typeDirectory = workbenchTypeDirectory(typeRows);
  }

  const target = draft?.places?.find(place => place.id === state.targetNodeForAi);
  const realm=draft && workbenchCalendarContext(draft,target?.id || state.selectedContainerId,bridge?.session?.engine?.data);
  const calendarRule=realm && semanticCalendarRule(realm,realm.calendarBase==='free');
  const targetNode = target ? {id: target.id, name: target.name, type: typeRows?.get(target.typeId)?.name || target.type} : null;
  const profileId = state.selectedProfileId;
  const instruction = discussion && !userMessage.trim() && instructionLabels[taskKind] ? taskKind : mode;
  return {
    mode, includeStory: slots.has('story_excerpt') && state.includeMainStory === true, draftKey: state.activeKey, targetNodeId: target?.id || null,
    containerId: state.selectedContainerId || null, profileId,
    profileLabel: state.connectionProfiles?.find(profile => profile.id === profileId)?.name || profileId || '未挂载',
    includePreset: Boolean(state.includeChannelPreset),
    enableWebSearch: Boolean(state.enableWebSearch),
    instruction: instructionLabels[instruction],
    startsDiscussion: discussion && !started,
    loreTokens: [...blueEntries, ...workshopSummaryEntries].reduce((sum, entry) => sum + estimateTextTokens(entry.title + '\n' + entry.content), 0),
    historyRounds: chatHistory.filter(row => row.role === 'user').length + Number(chatHistory[0]?.role === 'assistant'),
    batchSize: workbenchBatchSize(state.batchSize),
    input: {
      draft: {title: draft?.title, packKind: draft?.packKind, mapId: draft?.mapId,...(calendarRule && {calendarRule})},
      worldNotes: String(state.worldNotes || ''),
      stageProseStyle: activeStageProseStyle(state),
      bookTitles, blueEntries, workshopSummaryEntries, spatialTitles, typeDirectory, pickedTitles, checklist, targetNode, chatHistory,
      userMessage: String(userMessage), taskKind, themes: [...themes],
      scaleLabel: state.surveyScaleLabel, customIdea: String(state.surveyCustomText || ''),
    },
  };
}
