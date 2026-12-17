import {changeRegionGroup,removeUnusedDirectAreas,regionMember,rememberRegionMember,removeRegionMember} from './region-groups.js';
import {cleanupDeletedMaterialState,detachBoardArea} from './material-deletion-cleanup.js';
import {readingData} from './reading-data.js';
import {recordPersonalNumbers,isOfficialTerm,nextPersonalNumber,materialNumber} from './material-numbers.js';
import {proseEditions,localProse} from './place-prose-sources.js';
import { prepareTraditionalText } from './legacy/text-script.js';
import {hasWorldCalendar,resolveWorldCalendar} from './world-calendar.js';
import { automaticPeerScenes } from './peer-quota-profiles.js';
import {recordCastDisclosure} from './cast-tag-parser.js';
import { castNarrative, landedCastScene } from './cast-offstage-schedule.js';
import {capturePostReplyFloorTicket, capturePreSendFloorTicket, floorTicketReason} from './sub-api-floor-ticket.js';
import {createPostReplyReadiness} from './post-reply-readiness.js';
import { assistantStoryText, floorContent, floorText, readStoryFloor, semanticFloorText } from './chat-story-floor.js';
import { castDigest } from './cast-timeline.js';
import { continuedSceneHasPlace, storyProgressBeyondInput } from './pre-send-semantic.js';
import { createCalibrationFrame } from './calibration-frame.js';
import { userPackageId } from './baseline.js';
import { createGroupRerollTracker } from './cast-group-reroll.js';
import { isInjectedTimeRule, originalTimeMode, timeLocTemplates } from './companion-time-loc.js';
import { injectionGuardKind, guardHasDate, worldbookGuardKind } from './guard-diagnostics.js';
import { normalizeSurfacePlaceEntity, storedPlaceNames } from './place-surface-names.js';
import { projectLoadedText } from './text-resources.js';
import { refreshPlaceReadingBody } from './place-reading.js';
import { isManualSlice, materialGroupId, materialOwnFragmentId, materialPackageId, normalizeMaterialLibrary, retainedEventArticles, rememberEnvironmentRealm } from './material-library.js';
import {standingTextSlots} from './environment-standing-body.js';
import {spatialSubjectRows, readSpatialDraft, stageSpatialSubject, writeMaterialBodies} from './spatial-material-subject.js';
import {removeMaterialBindings, removeMaterialSlices, restoreSubject, saveSubjectRules, setScopedSliceEnabled, stageSliceOrder, subjectSourceId} from './material-subject-edit.js';
import {environmentSubjectControlId,isEnvironmentDirectory} from './material-subject-targets.js';
import {directoryBranch} from './environment-directory.js';
import {BUILTIN_MATERIAL_CATEGORIES} from './material-catalog.js';
import {createVenueStorage,rememberPublishedVenues} from './venue-link-storage.js';
import { computeUserExclusiveOverlayForPlace, normalizePlaceExclusiveEntry, normalizePlaceExclusiveOrderMap, normalizePlaceExclusiveOverlayMap, exclusiveCalendarSpec, openPlaceExclusiveModal,
  moveExclusiveEntries, orderPlaceExclusiveEntries, sameExclusiveEntryContent, stablePlaceExclusiveEntryId, PLACE_EXCLUSIVE_ORDER_KEY, PLACE_EXCLUSIVE_STORAGE_KEY } from './place-exclusive-entries.js';
import { migrateLegacyTextFile } from './personal-material-ids.js';
import { applyPlaceEdit, clearRemovedPlaceTypes, isEditableRailStationType, livingAreaTypeRole, normalizePlaceEdits, placeEditRecord, placeEditPermissions, permitsPlaceField, placeEditValues, placeEditIdentityIds, placeEditSlotId, placeEditPackageId } from './place-edits.js';
import { allowsBoardRegionContainers, boardContainerLevel, boardContainerTypeError } from './board-region-containers.js';
import { stagePlaceBindings } from './place-binding-edits.js';
import { canonicalPlaceContext, placeIdentityIds, placeBindingGroups } from './place-identities.js';
import { placeIntroduction } from './place-metadata.js';
import { reservePlaceNumber, isPlaceEntityId, legacyOfficialExclusiveId, parseLegacyOfficialExclusiveId, reserveWorkPlaceId, reserveWorkExclusiveId } from './place-numbers.js';
import { removeCreatedPlaceData, personalPlaceReferenceIds, hasPersonalPlaceWork, capturePersonalPlace, migratePlaceBodyRecords, placeBodyTarget, updateSparseSettings,stripProjectedPlaceRecords,prunePersonalPlaces,placeBodyRecord } from './personal-place-data.js';
import { migrateSemanticTaskPrompts } from './task-system-prompts.js';
import { normalizedPreSendMode } from './work-calendar.js';
import { draftPlace, draftPlaceFields, draftExclusiveFields, writeDraftPlace } from './author-workshop.js';
import {prepareCalendarChange} from './calendar-impact.js';
import { directlyUnder, livingAreaMembershipChanges } from './living-area-draw.js';
import {
  LJWORLD_CAST_MACRO_NAME,
  buildLjworldCastRulePrompt,
  trimHistoricalCastTagsFromMessages,
  trimHistoricalCastTagsFromPromptText,
  stripSubApiCastText,
} from './cast-prompt-rule.js';

// LJ-EXT-SESSION
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
// LJ-FINAL-DIAGNOSTICS: the live request keeps its macro text through delivery; the automatic record follows the saved detail level.
function basicSceneDiagnostics(details) {
  const match = details.placeMatch || {};
  const directPlaceIds = match.directPlaceIds ?? details.livingAreaExpansion?.directPlaceIds ?? [];
  const rejectionReasons = new Set((match.administrativeRejections || []).map(hit=>hit.reason).filter(Boolean));
  return {
    detailLevel:'basic', requestType:details.requestType, reason:details.reason, activeRealm:details.activeRealm,
    specialWeatherTriggered:details.specialWeatherTriggered,
    restoredStoryState:details.restoredStoryState ?? details.channels?.TN?.state ?? null,
    placeMatch:{directPlaceIds, stopReason:match.stopReason, administrativeRejections:[...rejectionReasons].map(reason=>({reason}))},
    genericPlaceFallback:details.materialPipeline?.selected?.some(hit=>hit.genericFallback) || false,
  };
}

function remapSubjectSwitches(draft,before,after,ids) {
  const groups=draft.livingJapanSettings?.groups;
  if (!groups) return;
  // LJ-PILOT-SUBJECT-SWITCH · 首次更换上级前，把旧的单条开关带到当前地址。
  for(const [previous,current] of Object.entries(before.previousSubjectSwitches || {})){
    if(!Object.hasOwn(groups,previous))continue;
    if(!Object.hasOwn(groups,current))groups[current]=groups[previous];
    delete groups[previous];
  }
  for (const id of ids) {
    const old=before.fragments[id], row=after.fragments[id];
    if (!old || !row || !['TN','EV'].includes(before.categories[old.categoryId].layer)) continue;
    const oldKey=environmentSubjectControlId(before.categories[old.categoryId],old);
    const key=environmentSubjectControlId(after.categories[row.categoryId],row);
    if (oldKey!==key && Object.hasOwn(groups,oldKey)) {
      groups[key]=groups[oldKey];
      delete groups[oldKey];
    }
  }
}

function saveSubjectParent(library,row,parentId) {
  const saved=library.fragments[row.id] ||= {id:row.id,categoryId:row.categoryId};
  if (parentId!==row.categoryId) saved.subjectParentId=parentId;
  else {
    delete saved.subjectParentId;
    if (Object.keys(saved).every(key=>key==='id' || key==='categoryId')) delete library.fragments[row.id];
  }
}

function transferDirectoryChildren(data,raw,id,parentId) {
  const live=data.materialLibrary, category=live.categories[id], target=live.categories[parentId];
  const branch=directoryBranch(live,id);
  if (!isEnvironmentDirectory(live,id) || !raw.categories[id]?.layer ||
      parentId && (branch.categories.has(parentId) || target?.layer!==category.layer || !isEnvironmentDirectory(live,parentId)))
    throw Error('请选择同一通道下的其他目录');
  for (const child of branch.directChildren) {
    const source=data.sharedMaterials?.categories?.[child.id] || data.boardMaterials?.categories?.[child.id] ||
      BUILTIN_MATERIAL_CATEGORIES.find(row=>row.id===child.id);
    const saved=raw.categories[child.id] ||= {id:child.id};
    if (source && (source.parentId || null)===parentId) {
      delete saved.parentId;
      if (source.environmentKind===saved.environmentKind) delete saved.environmentKind;
      if (Object.keys(saved).every(key=>key==='id')) delete raw.categories[child.id];
    } else saved.parentId=parentId;
  }
  for (const f of branch.directPieces) saveSubjectParent(raw,f,parentId);
}

export function createSession({ engine: initialEngine, store, context = {}, onChange = () => {}, prepareUserData, textResources, ensureSharedBodies, canCapturePersonalPlaces = true, workshop, preSendHook = null, onAbortPreSend = null, onDiagnostic = null, inspectWorldbook = null, getCastMainContext = null, timelineKey } = {}) {
  let engine = initialEngine;
  let usingDraftPreviews = false;
  const newPlaceDrafts = new Set();
  const personalTarget = Object.freeze({type:'personal'});
  const currentTarget = () => workshop?.getTarget() || personalTarget;
  function writingTo(expected) {
    if (expected) {
      if (expected.type === 'personal') return personalTarget;
      if (expected.type === 'work') {
        const list = workshop?.list?.() || [];
        const row = list.find(item => item.key === expected.key);
        if (!row) throw new Error('找不到这个作品草稿箱。');
        return { type: 'work', key: row.key, title: row.title, mapId: expected.mapId || row.mapId };
      }
    }
    return currentTarget();
  }
  let started = false;
  let slotSignature = null, slotRevision;
  let settings, textOverrides, uiPreferences;
  // LJ-FIXED-PEERS-20261119
  let fixedPeers = {};
  let previewPeers = {};
  const peerCache = (value, trial = false) => {
    if (value?.peerSelectionMode === 'redraw') return {};
    const cache = trial ? clone(fixedPeers) : fixedPeers;
    for (const [id, prediction] of Object.entries(previewPeers)) (cache[id] ||= {}).prediction = prediction;
    return cache;
  };
  function rememberPeerPrediction(cache, selectedSettings) {
    if(selectedSettings.peerSelectionMode==='redraw')return;
    for(const [id,group] of Object.entries(cache)) if(group.key) previewPeers[id]={key:group.key,chosen:group.chosen};
  }
  let currentRequest = null;
  let requestSerial = 0;
  let pendingInput = null;
  let lastDiagnostics = null;
  let lastActualInjection = null;
  let guardKind = 'none';
  let guardFloor = 0;
  let guardRevision = 0;
  let lastPreview = null, lastPreviewInput;
  const diagnosticSnapshotSources = new WeakMap();
  let previewSerial = 0;
  let macroContext = null;
  let castMacroContext = null;
  let clearImportSlots = null;
  const listeners = [];
  const groupReroll = createGroupRerollTracker();
  const readContext = () => (typeof context === 'function' ? context() : context) || {};
  const postReplyReadiness = createPostReplyReadiness(readContext);
  const messages = () => (readContext().chat || []).slice();
  const now = () => new Date().toISOString();
  let directoryClock;
  const notify = (type, error, extra = null) => {
    directoryClock = undefined;
    return onChange({ type, error, runtime, engine, guardKind,
    ...(type === 'generation-guard' ? {guardFloor, hasDate:guardHasDate(lastActualInjection?.diagnostics)} : {}),
    ...(extra || {}) });
  };

  const ownSlotIds = state => [...standingTextSlots(state[initialEngine.data.textOverrideKey])].filter(([,row])=>row.body.trim()).map(([id])=>id);
  const legacyEvents = state => retainedEventArticles(initialEngine.data.sharedMaterials,state);
  const placeDataSignature = (state, retained=legacyEvents(state)) => JSON.stringify([state.customSlots || {},state.materialLibrary || {},ownSlotIds(state),retained,
    state.placeEdits,state.personalPlaces,state.placeBodyOverrides,state.placeProseChoices,state[PLACE_EXCLUSIVE_STORAGE_KEY],state[PLACE_EXCLUSIVE_ORDER_KEY]]);
  const runtimeState = (state=store.read()) => prepareUserData?.runtimeState?.(state) || state;
  const storedPlaceIds = id => prepareUserData?.storedPlaceIds?.(id) || [id];

  function setPlaceSource(draft,id,key) {
    for (const old of storedPlaceIds(id)) delete draft.placeProseChoices?.[old];
    if (key!==localProse) (draft.placeProseChoices ||= {})[id]=key;
  }

  function saveBodyBranch(draft,target,record,{selectLocal=true}={}) {
    for (const old of storedPlaceIds(target.id)) {
      const branches=draft.placeBodyOverrides?.[old];
      if (!branches) continue;
      delete branches[target.branch];
      if (!Object.keys(branches).length) delete draft.placeBodyOverrides[old];
    }
    if (!record) return;
    ((draft.placeBodyOverrides ||= {})[target.id] ||= {})[target.branch]=record;
    if (selectLocal && target.branch==='main') setPlaceSource(draft,target.id,localProse);
  }

  function savePlaceSwitch(saved,id,enabled) {
    for (const old of storedPlaceIds(id)) delete saved.placeSwitches?.[old];
    if (typeof enabled==='boolean') (saved.placeSwitches ||= {})[id]=enabled;
  }

  const prepareVenueLinks=createVenueStorage();
  let venueRows;
  async function resolvePersonalVenues(library,force=false,data=engine.data) {
    if(usingDraftPreviews)return {};
    const result=await prepareVenueLinks(library,data,prepareUserData,{force});
    if(result.error)notify('error',result.error);
    return result;
  }
  async function reconcilePersonalVenues(force=false) {
    if(usingDraftPreviews || !canCapturePersonalPlaces)return;
    const state=store.read();
    const {changed,venueLinkRows}=await resolvePersonalVenues(state.materialLibrary,force);
    if(changed){
      await store.update(draft=>{draft.materialLibrary=state.materialLibrary;},{expectedRevision:state.revision});
      await prepareUserData?.(store.read());
      refreshCaches(true);
    }
    venueRows=venueLinkRows;
    if(venueRows)engine.data.venueLinkRows=venueRows;
  }
  const exclusiveOptions = (state=runtimeState()) => ({
    placeExclusiveEntries: state?.[PLACE_EXCLUSIVE_STORAGE_KEY],
    placeExclusiveOrder: state?.[PLACE_EXCLUSIVE_ORDER_KEY],
  });
  function refreshCaches(rebuild = false, prepared = null) {
    let state = runtimeState();
    if (!rebuild && Number.isInteger(state.revision) && state.revision === slotRevision && settings) return state;
    const slots = state.customSlots || {};
    const library = state.materialLibrary || {};
    const retained=legacyEvents(state);
    const signature = placeDataSignature(state,retained);
    slotRevision = state.revision;
    if (rebuild || signature !== slotSignature) {
      const hasSlots = Array.isArray(slots) ? slots.length > 0 : Object.keys(slots).length > 0;
      const hasMaterials = retained.length>0 || library.boardRealmOverride || ['categories', 'regions', 'fragments', 'places', 'bindings', 'numberBook'].some(key => Object.keys(library[key] || {}).length > 0) || ownSlotIds(state).length>0;
      const hasEdits = Object.keys(state.placeEdits?.overrides || {}).length || Object.keys(state.placeEdits?.created || {}).length;
      const hasPersonalPlaces=Object.keys(state.personalPlaces || {}).length || Object.keys(state.placeBodyOverrides || {}).length || Object.keys(state.placeProseChoices || {}).length;
      const hasExclusive = Object.keys(state[PLACE_EXCLUSIVE_STORAGE_KEY] || {}).length > 0 ||
        Object.keys(state[PLACE_EXCLUSIVE_ORDER_KEY] || {}).length > 0;
      engine = prepared?.signature===signature ? prepared.engine
        : (rebuild || hasSlots || hasMaterials || hasEdits || hasPersonalPlaces || hasExclusive) && initialEngine.withUserData ? initialEngine.withUserData(state)
        : hasSlots && initialEngine.withUserSlots ? initialEngine.withUserSlots(slots) : initialEngine;
      slotSignature = signature;
      if(venueRows)engine.data.venueLinkRows=venueRows;
      prepareUserData?.setSpatialCategories?.(engine.data.materialLibrary?.categories, state);
      if (!initialEngine.data.regionPackageMode) store.setKnownSlots?.(initialEngine.withUserData
        ? container => initialEngine.withUserData(container).data.editableTextSlots.slots
        : engine.data.editableTextSlots.slots);
      state = runtimeState();
    }
    const previousMode = settings?.peerSelectionMode;
    settings = engine.normalizeSettings(state[engine.data.settingsKey]);
    if (previousMode !== settings.peerSelectionMode) { fixedPeers = {}; previewPeers = {}; }
    textOverrides = engine.normalizeTextOverrides(state[engine.data.textOverrideKey]);
    uiPreferences = engine.normalizeUIPreferences(state[engine.data.uiPreferencesKey]);
    return state;
  }

  async function saveMaterialSwitches(value, controls) {
    const key = engine.data.settingsKey;
    const lookup = readingData(engine.data);
    await store.update(draft => {
      const saved = draft[key] ||= {};
      for (const {kind,id} of controls) {
        if (kind==='place') {
          savePlaceSwitch(saved,id,value.placeSwitches[id]);
          continue;
        }
        const field = kind === 'group' ? 'groups' : kind === 'package' ? 'packages' : 'layers';
        const target = field === 'packages' && placeBodyTarget(engine.data,id,null,lookup);
        if (target) {
          savePlaceSwitch(saved,target.id,value[field][id]);
          delete saved.packages?.[id];
        } else if (field === 'packages' && isScopedSlice(id,lookup)) {
          setScopedSliceEnabled(saved,id,value[field][id]);
        } else {
          (saved[field] ||= {})[id] = value[field][id];
        }
      }
    });
    refreshCaches();
  }

  function isScopedSlice(id,lookup) {
    const row=engine.data.materialLibrary?.fragments?.[lookup.packages.get(id)?.materialFragmentId];
    return isManualSlice(row);
  }

  async function saveField(key, value, normalize) {
    if(key===engine.data.textOverrideKey)return saveAllTextOverrides(value);
    const isSettings = key === engine.data.settingsKey;
    const outerBefore = isSettings ? engine.normalizeSettings(store.read()[key]) : null;
    const requested=isSettings ? {...value,placeSwitches:{...value?.placeSwitches}} : clone(value) || {};
    if(outerBefore)for(const [packageId,enabled]of Object.entries(requested.packages || {})){
      if(enabled===outerBefore.packages?.[packageId])continue;
      const target=placeBodyTarget(engine.data,packageId,null,readingData(engine.data));
      if(target)(requested.placeSwitches||={})[target.id]=enabled;
    }
    const normalized = normalize(requested);
    if (isSettings && normalized.textScript === 'traditional') await prepareTraditionalText();
    await store.update(draft => {
      const before = isSettings ? engine.normalizeSettings(draft[key]) : null;
      // LJ-R62A-BINDINGS: queued account settings saves apply just the caller's edits to these fields.
      if (before) {
        for (const field of ['subApiBindings', 'subApiPresets', 'taskSystemPrompts', 'subApiPersona', 'subApiPersonaEnabled']) {
          if (Object.hasOwn(outerBefore, field)) before[field] = outerBefore[field];
          else delete before[field];
        }
      }
      if (before && Object.hasOwn(draft[key]?.taskSystemPrompts || {},'timePlace')) {
        draft[key].taskSystemPrompts = migrateSemanticTaskPrompts(draft[key].taskSystemPrompts);
      }
      if (isSettings && draft[key]?.preSendSemanticMode === 'global') {
        draft[key].preSendSemanticMode = 'light';
        draft[key].preSendFastSemanticEnabled = true;
      }
      draft[key] = before ? updateSparseSettings(draft[key], before, normalized) : normalized;
      if(before)for(const [packageId,enabled]of Object.entries(normalized.packages || {})){
        if(enabled===before.packages?.[packageId])continue;
        const target=placeBodyTarget(engine.data,packageId,null,readingData(engine.data));
        if(target){savePlaceSwitch(draft[key],target.id,enabled);delete draft[key].packages?.[packageId];}
        else if(isScopedSlice(packageId,readingData(engine.data)))setScopedSliceEnabled(draft[key],packageId,enabled);
      }
    });
    refreshCaches();
    return clone(normalized);
  }

  function syncText(source, change) {
    if (engine!==initialEngine) {
      projectLoadedText(source,initialEngine.data,change);
      if (change.packageId) refreshPlaceReadingBody(initialEngine.data,change.packageId);
    }
    projectLoadedText(source,engine.data,change);
    if (change.packageId) refreshPlaceReadingBody(engine.data,change.packageId);
  }
  async function prepareText(method, ids) {
    if (!textResources) return false;
    return Boolean(await textResources[method](ids,syncText));
  }

  async function ensureBodies(ids) {
    if (!ids.length) return false;
    const published = [], regular = [], data = engine.data, lookup = readingData(data);
    for (const id of ids) {
      const item = lookup.packages.get(id);
      if (!item?.proseSources || !textResources?.readPlaceSource) { regular.push(id); continue; }
      if (item.body == null) published.push((async()=>{
        const source = item.proseSources.find(row=>row.key===item.proseSourceKey);
        item.body = await textResources.readPlaceSource(source);
        refreshPlaceReadingBody(data,id);
      })());
    }
    // A host can wrap the loader in a one-argument function that returns only its change flag.
    async function read(load) {
      let supplied=false;
      const changed=regular.length && await load?.(regular,(source,change)=>{supplied=true;syncText(source,change);});
      if (changed && !supplied) initialEngine.visitLoadedBodies?.(regular,syncText);
      return changed;
    }
    const [baselineChanged, sharedChanged] = await Promise.all([read((keys,sync)=>textResources?.ensureBodies?.(keys,sync)),read(ensureSharedBodies),...published]);
    return Boolean(baselineChanged || sharedChanged || published.length);
  }
  async function prepareGenerationBodies(chat, selectedSettings, options, plannedIds) {
    if (plannedIds) {
      if (plannedIds.length) await ensureBodies(plannedIds);
      return;
    }
    if (textResources && (!textResources.isGenerationReady || !textResources.isGenerationReady())) await prepareText('ensureAllBodies');
    if (!engine.data.packages.some(item => item.sharedBodyRef || item.authorBodyRef)) return;
    const plan = engine.runEngine(chat, selectedSettings, {...options, ...exclusiveOptions(), planBodies:true});
    if (plan.packageIds.length) await ensureBodies(plan.packageIds);
  }
  const ensureSummaries = ids => prepareText('ensureSummaries', ids);

  async function capturePersonalPlaces() {
    // Read-only previews have no file to migrate; production profiles always provide update.
    if (!canCapturePersonalPlaces || typeof store.update !== 'function') return false;
    const before=store.read(),candidate=clone(before), ids=personalPlaceReferenceIds(engine.data,candidate);
    const packageRows=engine.data.packages || [];
    const hasLegacySwitch=Object.keys(before[engine.data.settingsKey]?.packages || {}).some(packageId=>placeBodyTarget(engine.data,packageId,null));
    if(!ids.length&&!hasLegacySwitch)return false;
    const packages=packageRows.filter(item=>ids.includes(item.placeId)&&!item.materialFragmentId&&!item.materialAnchor&&!item.authorBodyRef);
    if (packages.length) await ensureBodies(packages.map(item=>item.id));
    migratePlaceBodyRecords(engine.data,candidate);
    for (const id of ids) {
      const entity = usingDraftPreviews && prepareUserData?.resolveWorkshopPlace
        ? await prepareUserData.resolveWorkshopPlace(id) || candidate.personalPlaces?.[id]
        : await prepareUserData?.resolveBuiltin?.(id) || await prepareUserData?.resolve?.(id) || engine.data.canonicalPlaceContexts?.rows?.[id];
      if (entity) capturePersonalPlace(engine.data,candidate,id===entity.id ? entity : {...entity,id});
    }
    prunePersonalPlaces(candidate);
    if (JSON.stringify(before) === JSON.stringify(candidate)) return false;
    await store.update(()=>candidate,{expectedRevision:before.revision});
    refreshCaches(Boolean(await prepareUserData?.(store.read())) || true);
    return true;
  }

  async function textPlaceSnapshot(candidate,id) {
    const entity=await prepareUserData?.resolveBuiltin?.(id) || await prepareUserData?.resolve?.(id) || engine.data.canonicalPlaceContexts?.rows?.[id];
    if (entity) capturePersonalPlace(engine.data,candidate,entity);
  }

  async function saveAllTextOverrides(value) {
    const before=store.read(),candidate=clone(before),next=clone(value);
    next.records ||= {};next.orphans ||= {};candidate.placeBodyOverrides ||= {};
    for(const [slotKey,record]of Object.entries(next.records)){
      const target=placeBodyTarget(engine.data,record.packageId,record.calendarSegmentId);
      if(!target)continue;
      await textPlaceSnapshot(candidate,target.id);
      saveBodyBranch(candidate,target,{...placeBodyRecord(engine.data,record,record.body,record),placeId:target.id},{selectLocal:false});
      delete next.records[slotKey];
    }
    candidate[engine.data.textOverrideKey]=stripProjectedPlaceRecords(engine.data,candidate,next);
    await store.update(()=>candidate,{expectedRevision:before.revision});refreshCaches(true);return clone(textOverrides);
  }

  async function preparePlaceRequest(requestType, selectedSettings = settings, chat = messages(), peerPlaceSelectionCache = {}, focus = {}) {
    if (!prepareUserData?.prepareRequest) return focus.focusPlaceId ? {directPlaceIds:[focus.focusPlaceId]} : {};
    const prepared = await prepareUserData.prepareRequest(chat, selectedSettings, { engine, requestType, peerPlaceSelectionCache, normalizedSettings:true, ...focus });
    if (prepared.changed) refreshCaches(true);
    return { directPlaceIds: prepared.directPlaceIds, placeMatchDiagnostics: prepared.placeMatchDiagnostics, livingExpansion: prepared.livingExpansion, focusPlace:prepared.focusPlace };
  }

  function captureOriginalInput(type, options = {}, dryRun = false) {
    if (dryRun || options.__lj_internal_sub_api || options.automatic_trigger || type !== 'normal') return;
    const ctx = readContext();
    const lastFloor = readStoryFloor(ctx.chat?.findLast(row => readStoryFloor(row)));
    const text = globalThis.document?.getElementById('send_textarea')?.value ||
      (lastFloor?.role === 'user' ? lastFloor.text : '');
    const chatId = ctx.chatId ?? ctx.getCurrentChatId?.();
    const routed = currentRequest && !currentRequest.outbound && currentRequest.chatId === chatId &&
      currentRequest.generationOptions?.prompt === text;
    pendingInput = {chatId, text:routed ? currentRequest.originalInput : text};
  }

  async function handleGeneration(hostType = 'normal', options = {}, dryRun = false) {
    if (options?.__lj_internal_sub_api) return;
    if (dryRun && currentRequest && !currentRequest.dryRun) return;
    if (currentRequest?.ended) finishRequest(currentRequest);
    refreshCaches();
    if (settings.textScript === 'traditional') await prepareTraditionalText();
    const ctx = readContext();
    const type = dryRun ? hostType : groupReroll.generation(ctx, hostType, options);
    const gate = engine.requestGate(type, options, dryRun);
    currentRequest = { id: ++requestSerial, type, worldInfoTrigger:hostType, automaticTrigger: Boolean(options?.automatic_trigger), gate, dryRun: Boolean(dryRun),
      detailedDiagnostic:settings.diagnostics !== false, chatId: ctx.chatId ?? ctx.getCurrentChatId?.(), priorLength: ctx.chat?.length || 0,
      parentStationSelectionCache: {}, interestSelectionCache: {}, peerPlaceSelectionCache: peerCache(settings) };
    const req = currentRequest;
    req.generationOptions = options;
    req.originalInput = pendingInput && pendingInput.chatId === req.chatId ? pendingInput.text : '';
    pendingInput = null;
    if (['continue','swipe','regenerate'].includes(type)) {
      const index = ctx.chat?.findLastIndex(row => readStoryFloor(row)) ?? -1;
      const lastFloor = ctx.chat?.[index];
      if (readStoryFloor(lastFloor)?.role === 'assistant') req.priorReply = {index,swipeId:lastFloor.swipe_id ?? 0,text:floorContent(lastFloor)};
    }
    const openai = ctx.mainApi === 'openai';
    const event = openai ? ctx.eventTypes?.CHAT_COMPLETION_SETTINGS_READY : ctx.eventTypes?.GENERATE_AFTER_DATA;
    const calibrate = preSendHook && normalizedPreSendMode(settings) === 'light';
    const parallelLife = settings.castTrackingEnabled !== false && settings.castSourceMode === 'sub_api';
    req.awaitPostReplyRender = !dryRun && gate.allowed && settings.masterEnabled !== false && parallelLife &&
      ['normal','swipe','regenerate','continue'].includes(type) && await postReplyReadiness.prepare(ctx);
    if (!dryRun && gate.allowed && ['normal','swipe','regenerate','continue'].includes(type) &&
        event && settings.masterEnabled !== false && (calibrate || parallelLife)) {
      req.frame = createCalibrationFrame();
      req.deferScene = Boolean(calibrate);
      req.collectLore = parallelLife;
      req.finalOpenAI = openai;
      if (ctx.eventSource?.makeLast) ctx.eventSource.makeLast(event, openai ? onFinalChat : onOutgoingPrompt);
    }
    if (!dryRun) lastActualInjection = {
      kind: 'actual', status: gate.allowed ? 'pending' : 'rejected', requestId: currentRequest.id,
      startedAt: now(), completedAt: gate.allowed ? null : now(), prompt: '', packageIds: [],
      diagnostics: { route: 'macro', macro: '{{' + engine.data.macroName + '}}', requestType: type, gate, packageIds: [], reason: gate.allowed ? 'waiting_for_macro' : gate.reason }, error: null
    };
    if (!gate.allowed) lastDiagnostics = clone(lastActualInjection?.diagnostics || { requestType: type, gate, packageIds: [] });
    if (!dryRun) notify('generation', null, { requestType: type });
    if (!gate.allowed) return;
    // Plain composer submissions are confirmed by MESSAGE_SENT; special and empty sends can reuse the existing chat.
    if (!dryRun && type === 'normal' && !options.automatic_trigger && readContext().eventTypes?.MESSAGE_SENT) {
      const draft = globalThis.document?.getElementById('send_textarea')?.value?.trim();
      if (draft && !draft.startsWith('/') && !draft.includes('{{')) {
        currentRequest.preparingText = true;
        return;
      }
    }
    await prepareCurrentChat(currentRequest);
  }

  // LJ-HOST-SENT-CHAT: normal sends enter SillyTavern's chat after GENERATION_AFTER_COMMANDS.
  async function prepareCurrentChat(request) {
    if (!textResources && !ensureSharedBodies && !prepareUserData?.prepareRequest && !preSendHook && !getCastMainContext) {
      request.preparingText = false;
      return;
    }
    request.preparingText = true;
    try {
      let workingChat = clone(messages());
      // On Swipe or Re-roll, strip any trailing swiped-away/discarded assistant draft floor so baseline <time_loc>
      // and character states are computed strictly from confirmed prior turns + the user's input turn!
      if ((request.type === 'regenerate' || request.type === 'swipe') && Array.isArray(workingChat) && workingChat.length > 0) {
        while (workingChat.length > 0) {
          const tail = workingChat.at(-1);
          if (readStoryFloor(tail)?.role === 'user') break;
          workingChat.pop();
        }
      }
      request.chat = workingChat;
      if (getCastMainContext && !request.dryRun && settings.castSourceMode === 'sub_api' && settings.castTrackingEnabled !== false) {
        const lastRow = workingChat.findLast(row => readStoryFloor(row));
        const last = readStoryFloor(lastRow);
        const prior = readStoryFloor(workingChat.findLast(row => readStoryFloor(row)?.role === 'assistant'));
        request.castTurn = {end:workingChat.length,chatId:request.chatId,narrative:castNarrative(semanticFloorText(prior?.text,settings)),
          playerInput:last?.role === 'user' ? floorText(floorContent(lastRow)) : ''};
      }
      if (request.deferScene) {
        if (request.userMessageConfirmed || ['continue','swipe','regenerate'].includes(request.type)) {
          const idx = workingChat.findLastIndex(row => readStoryFloor(row)?.role === 'user');
          if (idx >= 0) request.semanticTicket = capturePreSendFloorTicket(readContext(),idx,{sequence:request.id,timelineKey});
        }
        request.preparingText = false;
        return;
      }
      await prepareScene(request);
    } catch (error) {
      recordPreparationError(request, error);
    }
  }

  function calibrationActive(request) {
    if (request !== currentRequest || request.ended || request.staleFloor) return false;
    const ticket = request.semanticTicket;
    const reason = ticket && floorTicketReason(ticket,readContext(),{sequence:request.id});
    if (!reason) return true;
    request.staleFloor = true;
    onDiagnostic?.({chatId:ticket.chatId,owner:ticket.owner,code:'stale_ticket',message:reason});
    return false;
  }

  // LJ-QUEUE-2.5: select once for this expansion, without changing the stored scene or the next turn.
  function settingsForScene(config, sceneId) {
    if (config.peerQuotaScene !== 'auto') return config;
    const scene = sceneId && automaticPeerScenes(config).some(([id]) => id === sceneId) ? sceneId : 'daily';
    return {...config,peerQuotaScene:scene,peerPlaceQuotas:{...config.peerSceneOverrides?.[scene],...config.peerPlaceQuotas}};
  }

  async function prepareScene(request) {
    const turnSettings = settingsForScene(settings,request.fastSemanticResult?.peerQuotaScene);
    if (settings.peerQuotaScene === 'auto') request.autoSceneSettings = turnSettings;
    let places = await preparePlaceRequest(request.type, turnSettings, request.chat, request.peerPlaceSelectionCache);
    if (!calibrationActive(request)) return;
    const mapPlaceId = request.fastSemanticResult?.mapPlaceId;
    const wantResolvedId = mapPlaceId || request.fastSemanticResult?.resolvedPlaceId;
    const ids = places.directPlaceIds || [];
    const parentFallback = request.fastSemanticResult?.parentFallback === true;
    const newerPlace = wantResolvedId && request.type === 'continue' && continuedSceneHasPlace(request.chat,settings);
    request.semanticParentDestination = parentFallback && !newerPlace ? request.fastSemanticResult.resolvedPlacePath : '';
    const parentAlreadySelected = !ids.length && places.placeMatchDiagnostics?.activeAdministrativeContext?.id === wantResolvedId;
    const alreadySelected = (ids.length === 1 && ids[0] === wantResolvedId) || (parentFallback && parentAlreadySelected);
    if (wantResolvedId && !newerPlace && !alreadySelected) {
      places = await preparePlaceRequest(
        request.type,
        turnSettings,
        request.chat,
        request.peerPlaceSelectionCache,
        { focusPlaceId: wantResolvedId, exclusiveFocus: true },
      );
      if (!calibrationActive(request)) return;
    }
    Object.assign(request, places);
    await prepareGenerationBodies(request.chat, turnSettings, { ...places, requestType:request.type, textOverrides, parentStationSelectionCache:request.parentStationSelectionCache, interestSelectionCache:request.interestSelectionCache, peerPlaceSelectionCache:request.peerPlaceSelectionCache });
    if (!calibrationActive(request)) return;
    request.preparingText = false;
  }

  function recordPreparationError(request, error) {
    if (!calibrationActive(request)) return;
    request.preparingText = false;
    request.preparationError = String(error?.message || error);
    lastDiagnostics = {route:'macro', requestType:request.type, gate:request.gate, error:request.preparationError};
    if (!request.dryRun) lastActualInjection = {...lastActualInjection, status:'error', completedAt:now(), diagnostics:clone(lastDiagnostics), error:request.preparationError};
    readContext().stopGeneration?.();
    notify('error', error);
  }

  async function onUserMessageSent(index) {
    const request = currentRequest;
    const ctx = readContext(), msg = ctx.chat?.[index];
    if (request?.type === 'normal' && !request.dryRun && !request.automaticTrigger && !request.userMessageConfirmed &&
        !request.outbound && !request.ended && request.chatId === (ctx.chatId ?? ctx.getCurrentChatId?.()) &&
        Number.isInteger(index) && index >= request.priorLength && index === ctx.chat?.length - 1 &&
        readStoryFloor(msg)?.role === 'user') {
      request.userMessageConfirmed = true;
      notify('user-message-sent');
      if (!request.gate.allowed || request.preparationError) return;
      request.expansion = null;
      request.sentPrompt = undefined;
      await prepareCurrentChat(request);
    }
  }

  function expandMacro() {
    if (currentRequest?.deferScene && !currentRequest.outbound && !currentRequest.dryRun && !currentRequest.ended) return currentRequest.frame.anchor;
    return expandScene();
  }

  function expandScene() {
    if (!started) return '';
    const request = currentRequest || { type: 'normal', gate: engine.requestGate('normal', {}, false), parentStationSelectionCache: {}, interestSelectionCache: {}, peerPlaceSelectionCache: peerCache(settings) };
    if (!request.gate.allowed) return '';
    if (request.preparingText || request.preparationError || textResources?.isGenerationReady && !textResources.isGenerationReady()) return '';
    try {
      const placeOptions = prepareUserData?.prepareRequest ? { directPlaceIds: request.directPlaceIds || [], focusPlace: request.focusPlace, placeMatchDiagnostics: request.placeMatchDiagnostics, livingExpansion: request.livingExpansion } : {};
      if (request.semanticParentDestination) placeOptions.semanticParentDestination = request.semanticParentDestination;
      const turnSettings = request.autoSceneSettings || settingsForScene(settings);
      const result = engine.runEngine(request.chat || messages(), turnSettings, { ...placeOptions, ...exclusiveOptions(), requestType: request.type, textOverrides, parentStationSelectionCache: request.parentStationSelectionCache, interestSelectionCache: request.interestSelectionCache, peerPlaceSelectionCache: request.peerPlaceSelectionCache });
      if (request.castTurn && settings.masterEnabled !== false && settings.castSourceMode === 'sub_api' && settings.castTrackingEnabled !== false) {
        const life = getCastMainContext({...request.castTurn,interactions:request.fastSemanticResult?.castInteractions || []});
        if (life?.b1 || life?.b2) {
          result.prompt = [result.prompt,life.b1,life.b2].filter(Boolean).join('\n\n');
          request.castDisclosures = life.disclosures;
        }
      }
      const detailed = request.detailedDiagnostic ?? (settings.diagnostics !== false);
      lastDiagnostics = {
        ...(detailed ? result.diagnostics : basicSceneDiagnostics(result.diagnostics)),
        ...(detailed && settings.peerQuotaScene === 'auto' ? {peerSceneSelection:{
          scene:turnSettings.peerQuotaScene, source:request.fastSemanticResult?.peerQuotaScene === turnSettings.peerQuotaScene ? 'semantic' : 'fallback',
        }} : {}),
        ...(detailed && request.fastSemanticResult?.diagnostics ? { fastSemantic: request.fastSemanticResult.diagnostics } : {}),
        route: 'macro',
        macro: '{{' + engine.data.macroName + '}}',
        gate: request.gate,
        ...(detailed ? {packageIds:result.packageIds, actualPrompt:result.prompt} : {}),
      };
      if (currentRequest && !request.dryRun && !request.outbound) {
        request.sentPrompt = result.prompt;
        request.expansion = {
          kind: 'actual', status: 'expanded', requestId: request.id, startedAt: lastActualInjection?.startedAt || now(), completedAt: now(),
          prompt: detailed ? result.prompt : '', packageIds: detailed ? [...result.packageIds] : [],
          ...(!detailed && {hasPrompt:Boolean(result.prompt.trim())}), diagnostics:clone(lastDiagnostics), error:null
        };
        if (!readContext().eventTypes?.GENERATE_AFTER_DATA) {
          lastActualInjection = request.expansion;
          notify('actual');
        }
      }
      return result.prompt;
    } catch (error) {
      lastDiagnostics = { route: 'macro', macro: '{{' + engine.data.macroName + '}}', requestType: request.type, gate: request.gate, packageIds: [], error: String(error?.message || error) };
      if (currentRequest && !currentRequest.dryRun) lastActualInjection = { kind: 'actual', status: 'error', requestId: request.id, startedAt: lastActualInjection?.startedAt || now(), completedAt: now(), prompt: '', packageIds: [], diagnostics: clone(lastDiagnostics), error: lastDiagnostics.error };
      notify('error', error);
      return '';
    }
  }

  function expandCastMacro() {
    if (!started) return '';
    refreshCaches();
    return buildLjworldCastRulePrompt(settings);
  }

  function mainStoryUsesParallelCast() {
    return settings?.castSourceMode === 'sub_api' && currentRequest?.gate.allowed && !currentRequest.dryRun &&
      ['normal','swipe','regenerate','continue'].includes(currentRequest.type);
  }

  function onChatCompletionPromptReady(eventData) {
    if (!eventData || eventData.dryRun || !Array.isArray(eventData.chat)) return;
    if (eventData.__lj_internal_sub_api || eventData.chat.__lj_internal_sub_api) return;
    refreshCaches();
    if (settings?.masterEnabled === false || settings?.castTrackingEnabled === false) return;
    const stripAll = mainStoryUsesParallelCast();
    if (stripAll || settings.castFarFloorMode === 'keep_recent') {
      if (eventData.chat === readContext().chat) eventData.chat = [...eventData.chat];
      trimHistoricalCastTagsFromMessages(eventData.chat, settings.castHistoryKeepTurns, {stripAll});
    }
  }

  function onMessageMutated(mutation, index) {
    groupReroll.observe(readContext());
    if (currentRequest?.fastSemanticResult && !currentRequest.outbound) calibrationActive(currentRequest);
    notify('chat-mutated',null,{mutation,index});
  }

  function onMessageDeleted(length) {
    groupReroll.deleted(readContext(), length);
    if (currentRequest?.fastSemanticResult && !currentRequest.outbound) calibrationActive(currentRequest);
    notify('chat-mutated',null,{mutation:'delete',index:length});
  }

  function onLoreLoaded(sources) {
    const req = currentRequest;
    const books = [sources?.globalLore, sources?.characterLore, sources?.chatLore, sources?.personaLore];
    // SillyTavern expands random epigraphs between loading a book and reporting its active entries.
    const trackSources = req && !req.dryRun && !req.outbound;
    if (trackSources) req.timeRuleSources = new Map();
    const realm = turnRealm(req);
    for (const rows of books) {
      if (!Array.isArray(rows)) continue;
      for (const [index, entry] of rows.entries()) {
        if (!entry || entry.disable) continue;
        const mode = originalTimeMode(entry);
        if (!mode) continue;
        const targetMode = (realm?.calendarBase ?? engine.data.workCalendarBase) === 'free' ? mode.replace(/^modern_/, 'stage_') :
          realm ? mode.replace(/^stage_/,'modern_') : mode;
        const template = timeLocTemplates[targetMode];
        if (targetMode !== mode || (entry.content !== template.content && isInjectedTimeRule(entry))) {
          rows[index] = {...entry, ...(targetMode !== mode && {comment:template.title}), content:template.content};
        }
        if (trackSources && entry.world && entry.uid != null) {
          req.timeRuleSources.set(JSON.stringify([entry.world, entry.uid]), template.calendar);
        }
      }
    }
    if (!trackSources || !req.collectLore) return;
    const ctx = readContext();
    const speaker = ctx.characters?.[ctx.characterId];
    const extra = ctx.extensionSettings?.world_info?.charLore?.find(row => row.name === speaker?.avatar?.replace(/\.[^.]+$/, ''))?.extraBooks || [];
    req.frame.rememberSources(sources, [speaker?.data?.extensions?.world, ...extra].filter(Boolean));
  }

  function onLastScan(scan) {
    const req = currentRequest;
    if (req?.collectLore && !req.outbound) req.frame.markFinalScan(scan);
  }

  function onLoreActivated(entries) {
    const req = currentRequest;
    req?.frame?.confirm(entries);
    if (!req || req.dryRun || req.outbound || req.resolving) return;
    for (const entry of entries || []) {
      if (entry.disable === true) continue;
      const mode = req.timeRuleSources?.get(JSON.stringify([entry.world, entry.uid])) ||
        timeLocTemplates[originalTimeMode(entry)]?.calendar;
      if (mode) req.timeRuleMode = mode;
      if (mode === 'stage') break;
    }
  }

  function turnRealm(request) {
    if (!hasWorldCalendar(engine.data)) return null;
    const entries = engine.collectChannelEntries(request?.chat || messages(),'TN',settings.historyDepth,request?.type,settings,true);
    return engine.resolveRealmScene(entries,request?.focusPlace || request?.directPlaceIds?.[0],request?.placeMatchDiagnostics).realm;
  }
  const calendarMode = request => hasWorldCalendar(engine.data) ? (turnRealm(request)?.calendarBase === 'free' ? 'stage' : 'modern') :
    engine.data.workCalendarBase === 'free' ? 'stage' :
    request?.timeRuleMode || (engine.data.workCalendarBase === 'gregorian' ? 'modern' : engine.data.boardCalendarMode) ||
    (engine.data.isolatedBoardRuntime ? 'stage' : 'modern');

  function readTurnMaterials(payload, req) {
    const {found, activatedLore, databaseSummary} = req.frame.inspect(payload);
    const chat = req.chat || messages();
    const sent = floorText(floorContent(chat.findLast(row => readStoryFloor(row)?.role === 'user')));
    const originalInput = req.originalInput || sent;
    const progressionInput = storyProgressBeyondInput(sent, originalInput);
    req.worldContext ??= {activatedLore, databaseSummary, progressionInput};
    if (req.collectLore) req.worldContext.sentUserInput = sent;
    return {found, chat, originalInput, progressionInput};
  }

  async function finishCalibration(payload, req) {
    const {frame} = req;
    const {found, chat, originalInput, progressionInput} = readTurnMaterials(payload, req);
    if (!found || !calibrationActive(req)) {
      frame.fill(payload, '');
      return;
    }
    // A nested helper request must never start a second calibration for the main generation.
    if (!req.calibration) req.calibration = (async () => {
      const semanticRead = req.userMessageConfirmed || ['swipe','regenerate','continue'].includes(req.type);
      if (semanticRead) {
        try {
          const result = await preSendHook({chat, requestType:req.type, userMessageConfirmed:!!req.userMessageConfirmed,
            settings, engine, originalInput, progressionInput});
          if (['stale_floor','superseded'].includes(result?.status)) req.staleFloor = true;
          if (!calibrationActive(req)) return '';
          req.fastSemanticResult = result;
        } catch { /* A failed semantic request still uses the local scene. */ }
      }
      if (!calibrationActive(req)) return '';
      req.chat = req.fastSemanticResult?.augmentedChat || chat;
      await prepareScene(req);
      if (!calibrationActive(req)) return '';
      if (req.fastSemanticResult?.castInteractions) req.worldContext.castInteractions = req.fastSemanticResult.castInteractions;
      if (req.fastSemanticResult?.preSendPace) req.worldContext.preSendPace = req.fastSemanticResult.preSendPace;
      return expandScene();
    })();
    try {
      const scene = await req.calibration;
      frame.fill(payload, calibrationActive(req) ? scene : '');
    } catch (error) {
      frame.fill(payload, '');
      recordPreparationError(req, error);
    }
  }

  async function onFinalChat(payload) {
    const req = currentRequest;
    if (!req?.frame || !req.finalOpenAI || !req.mainPayload || !Array.isArray(payload?.messages)) return;
    if (!req.frame.matches(payload, true)) return;
    if (payload.__lj_internal_sub_api || payload.messages.__lj_internal_sub_api || req.resolving) {
      req.frame.inspect(payload);
      req.frame.fill(payload, '');
      return;
    }
    req.resolving = true;
    try {
      await finishCalibration(payload, req);
    } finally {
      req.resolving = false;
    }
    if (req === currentRequest) recordOutgoing(payload, false);
  }

  async function onOutgoingPrompt(payload, dryRun) {
    if (payload?.__lj_internal_sub_api || payload?.messages?.__lj_internal_sub_api) return;
    const req = currentRequest;
    if (!dryRun && req?.frame && !req.outbound) {
      if (req.finalOpenAI && Array.isArray(payload?.prompt)) {
        if (req.frame.matches(payload, true)) req.mainPayload = payload.prompt;
        else {
          readTurnMaterials(payload, req);
          recordOutgoing(payload, false);
        }
        return;
      }
      await finishCalibration(payload, req);
      if (currentRequest !== req) return;
    }
    recordOutgoing(payload, dryRun);
  }

  function recordOutgoing(payload, dryRun) {
    if (!dryRun && payload && (typeof payload.prompt === 'string' || typeof payload.input === 'string')) {
      refreshCaches();
      if (settings?.masterEnabled !== false && settings?.castTrackingEnabled !== false && mainStoryUsesParallelCast()) {
        for (const key of ['prompt','input']) if (typeof payload[key] === 'string') payload[key] = stripSubApiCastText(payload[key],messages());
      } else if (settings?.masterEnabled !== false && settings?.castTrackingEnabled !== false && settings?.castFarFloorMode === 'keep_recent') {
        const trimOpts = { stripAll: false };
        if (typeof payload.prompt === 'string') {
          payload.prompt = trimHistoricalCastTagsFromPromptText(payload.prompt, settings?.castHistoryKeepTurns, trimOpts);
        } else if (typeof payload.input === 'string') {
          payload.input = trimHistoricalCastTagsFromPromptText(payload.input, settings?.castHistoryKeepTurns, trimOpts);
        }
      }
    }
    if (!dryRun && settings?.masterEnabled !== false && settings?.castTrackingEnabled !== false && mainStoryUsesParallelCast()) {
      for (const key of ['messages','prompt']) {
        if (!Array.isArray(payload?.[key])) continue;
        if (payload[key] === readContext().chat) payload[key] = [...payload[key]];
        trimHistoricalCastTagsFromMessages(payload[key],0,{stripAll:true});
      }
    }
    const request = currentRequest;
    if (dryRun || !request || request.dryRun || !request.gate.allowed || request.outbound) return;
    request.outbound = true;
    if (request.staleFloor) return;
    const expanded = request.expansion;
    if (!expanded) {
      if (inspectWorldbook) request.worldbookEvidence = inspectWorldbook().catch(() => null);
      return;
    }
    const text = request.sentPrompt.trim();
    const contains = value => typeof value === 'string' ? value.includes(text)
      : Array.isArray(value) ? value.some(contains) : value && contains(value.content ?? value.text);
    if (!text || !contains(payload?.prompt ?? payload?.input ?? payload?.messages)) {
      // LJ-R61D-EMPTY-SLOT: capture the speaking card and preset before a group advances.
      if (inspectWorldbook) request.worldbookEvidence = inspectWorldbook().catch(() => null);
      if (text) {
        request.droppedAfterExpansion = true;
        return;
      }
    }
    lastActualInjection = expanded;
    notify('actual');
  }

  function onReplyReceived(index, type) {
    const request = currentRequest;
    if (!request || type === 'first_message') return;
    const ctx = readContext(), row = ctx.chat?.[index], floor = readStoryFloor(row);
    if (floor?.role !== 'assistant' || !floor.text.trim() || request.chatId !== (ctx.chatId ?? ctx.getCurrentChatId?.())) return;
    if (request.awaitingReplyId != null && index !== request.awaitingReplyId) {
      const expected = ctx.chat?.[request.awaitingReplyId];
      if (index < request.awaitingReplyId || !expected || readStoryFloor(expected)) return;
    }
    request.replyReceived = true;
    if (Number.isInteger(index) && index === ctx.chat.findLastIndex(item => readStoryFloor(item))) {
      const raw = floorContent(row);
      const swipeId = row.swipe_id ?? 0;
      const prior = request.priorReply;
      const continued = request.type === 'continue';
      const landed = index >= request.priorLength || (prior?.index === index && (swipeId !== prior.swipeId || raw !== prior.text));
      const grew = prior?.index === index && prior.swipeId === swipeId && floor.text.startsWith(assistantStoryText(prior.text)) && floor.text.slice(assistantStoryText(prior.text).length).trim();
      if (continued ? grew : landed) {
        if (request.collectLore && request.worldContext) {
          request.worldContext.calendarMode = calendarMode(request);
          request.worldContext.landedScene = landedCastScene(floor.text,calendarMode(request) === 'stage',settings);
          const stage = /(?:^|\n)## 架空舞台\r?\n([^#<]*?)(?=\r?\n\r?\n|<|$)/u.exec(request.sentPrompt || '');
          if (stage) request.worldContext.fictionalStage = stage[1].trim();
        }
        request.replyTarget = {chatId:request.chatId, floorIndex:index, swipeId, text:raw, previousText:continued ? prior.text : undefined};
        Object.defineProperty(request.replyTarget,'ticket',{value:capturePostReplyFloorTicket(ctx,index,{timelineKey})});
        if (request.collectLore || request.awaitPostReplyRender) {
          (request.worldContext ??= {}).worldInfoTrigger = request.worldInfoTrigger;
        }
        if (request.awaitPostReplyRender) postReplyReadiness.capture(row,index,type);
      }
    }
    if (!request.dryRun) groupReroll.observe(readContext());
    if (!request.dryRun) notify('reply-received', null, {requestType: request.type});
    if (request.ended && !request.endTimer) request.endTimer = setTimeout(() => finishRequest(request), 0);
  }

  async function refreshWorldbookGuard({repaired = false, readiness} = {}) {
    const record = lastActualInjection;
    const emptyExpansion = record?.status === 'expanded' && !(record.hasPrompt ?? record.prompt.trim());
    if (!emptyExpansion && !['macro_not_expanded', 'macro_dropped'].includes(record?.status)) return;
    const revision = ++guardRevision;
    let evidence = await readiness;
    if (evidence === undefined && inspectWorldbook) {
      try { evidence = await inspectWorldbook(); } catch { /* Keep the recorded send outcome. */ }
    }
    if (lastActualInjection !== record || revision !== guardRevision) return;
    guardKind = emptyExpansion && evidence?.macroState !== 'slot-closed'
      ? injectionGuardKind(record) : worldbookGuardKind(record, evidence?.macroState, repaired);
    if (!repaired && evidence?.macroState && (!emptyExpansion || evidence.macroState === 'slot-closed')) {
      lastDiagnostics = {...record.diagnostics, worldbookGuard: guardKind};
      lastActualInjection = {...record, diagnostics: lastDiagnostics};
    }
    notify('generation-guard');
  }

  function addedGuardFloor(request) {
    if (request.type !== 'normal') return false;
    if (request.replyTarget) return true;
    const ctx = readContext();
    if (ctx.eventTypes?.MESSAGE_RECEIVED) return false;
    return ctx.chat?.slice(request.priorLength).some(row => {
      const floor = readStoryFloor(row);
      return floor?.role === 'assistant' && floor.text.trim();
    });
  }

  function finishRequest(request, stopped = false) {
    if (!request || currentRequest !== request) return;
    clearTimeout(request.endTimer);
    currentRequest = null;
    const permitted = !request.dryRun && request.gate.allowed;
    if (permitted && lastActualInjection?.status !== 'error') {
      const base = request.expansion || lastActualInjection;
      let status = 'expanded', reason;
      if (request.staleFloor) { status = 'rejected'; reason = 'stale_ticket'; }
      else if (stopped) status = reason = 'aborted_by_user';
      else if (request.streamFailed || (readContext().eventTypes?.MESSAGE_RECEIVED && !request.replyReceived)) {
        status = 'error';
        reason = 'generation_interrupted';
      } else if (!request.expansion) status = reason = 'macro_not_expanded';
      else if (request.droppedAfterExpansion) {
        status = 'macro_dropped';
        reason = 'macro_expanded_but_dropped';
      } else if (!request.outbound && readContext().eventTypes?.GENERATE_AFTER_DATA) {
        status = 'error';
        reason = 'generation_interrupted';
      }
      if (status === 'expanded' && request.outbound && request.replyTarget?.ticket && request.castDisclosures &&
          !floorTicketReason(request.replyTarget.ticket,readContext())) {
        recordCastDisclosure(readContext().chat[request.replyTarget.floorIndex],request.castDisclosures,timelineKey?.(request.replyTarget.floorIndex));
      }
      if (reason) {
        lastDiagnostics = { ...base.diagnostics, actualPrompt: '', reason };
        lastActualInjection = { ...base, status, prompt: '', ...(base.hasPrompt !== undefined && {hasPrompt:false}), completedAt: now(), diagnostics: lastDiagnostics };
      }
      if (started && settings.masterEnabled !== false && !request.staleFloor && !stopped && status !== 'error') {
        lastDiagnostics = {...lastActualInjection.diagnostics, calendarMode:calendarMode(request)};
        lastActualInjection = {...lastActualInjection, diagnostics:lastDiagnostics};
        if (addedGuardFloor(request)) guardFloor++;
        if (request.worldbookEvidence || ['macro_not_expanded', 'macro_dropped'].includes(status)) void refreshWorldbookGuard({readiness: request.worldbookEvidence});
        else {
          guardKind = injectionGuardKind(lastActualInjection);
          notify('generation-guard');
        }
      }
    }
    notify('generation-ended', null, {
      generationMeta: {
        stopped: Boolean(stopped),
        streamFailed: Boolean(request.streamFailed),
        requestType: request.type,
        replyTarget: request.staleFloor ? null : request.replyTarget ?? null,
        worldContext: request.staleFloor ? null : request.worldContext ?? null,
        dryRun: Boolean(request.dryRun),
      },
    });
  }

  function onGenerationEnded() {
    const request = currentRequest;
    if (!request || request.ended) return;
    request.ended = true;
    const target = readContext(), stream = target.streamingProcessor;
    request.streamFailed = !!(stream?.isStopped || stream?.abortController?.signal?.aborted);
    // ST unlocks the UI before dispatching a successful stream's MESSAGE_RECEIVED.
    if (target.eventTypes?.MESSAGE_RECEIVED && !request.replyReceived && !request.streamFailed &&
        stream?.isFinished && Number.isInteger(stream.messageId) && stream.messageId >= 0) {
      request.awaitingReplyId = stream.messageId;
      return;
    }
    // A manual stop dispatches ENDED followed by STOPPED in the same turn.
    request.endTimer = setTimeout(() => finishRequest(request), 0);
  }

  function onGenerationStopped() {
    onAbortPreSend?.('stopped');
    postReplyReadiness.cancel(currentRequest?.replyTarget?.ticket.row);
    finishRequest(currentRequest, true);
  }

  function onChatChanged() {
    postReplyReadiness.clear();
    groupReroll.finish(readContext());
    onAbortPreSend?.();
    clearTimeout(currentRequest?.endTimer);
    guardKind = 'none';
    guardFloor = 0;
    pendingInput = null;
    previewSerial++;
    fixedPeers = {};
    previewPeers = {};
    currentRequest = lastDiagnostics = lastActualInjection = lastPreview = null;
    notify('chat-changed');
  }

  const calendarPlans = new WeakMap();
  const calendarLocations = new WeakMap();
  function calendarLocationScope(scope,revision,settingsOverride) {
    if (!scope) return;
    let spatial=calendarLocations.get(scope);
    if (!spatial || spatial.engine!==engine || spatial.revision!==revision || spatial.settings!==settingsOverride) {
      spatial={engine,revision,settings:settingsOverride,pending:new Map()};
      calendarLocations.set(scope,spatial);
    }
    return spatial;
  }
  function calendarPlaceRequest(spatial,id,selectedSettings,chat,peers,{projection,state}={}) {
    let timeKey = 'default';
    const useClock = selectedSettings?.placeExpansion?.timeOfDayWeighting !== false || selectedSettings?.adultPlacesMode === 'night_open';
    if(useClock && state)timeKey=JSON.stringify([state.realmId,state.clockEndpoint]);
    else if (useClock && Array.isArray(chat) && chat.length && engine?.collectChannelEntries && engine?.resolveTimeStateDetailed) {
      const tnEntries = engine.collectChannelEntries(chat, 'TN', selectedSettings.historyDepth, 'preview', selectedSettings)
        .map(entry => ({ ...entry, text: engine.maskTrafficDurationForTimeChannel ? engine.maskTrafficDurationForTimeChannel(entry.text) : entry.text }));
      const st = (tnEntries[0]?.source === 'current_user' && engine.plannedStoryTime?.(tnEntries)?.anchor?.state) ||
        engine.resolveTimeStateDetailed(tnEntries).state;
      if (st?.clockEndpoint || st?.timeRange) {
        timeKey = JSON.stringify([st.clockEndpoint || null, st.timeRange?.startMinutes ?? null, st.timeRange?.endMinutes ?? null]);
      }
    }
    const pendingKey = id && !projection ? `${id}\0${timeKey}` : '';
    const previous=pendingKey ? spatial?.pending.get(pendingKey) : null;
    if (previous) return previous;
    const job=preparePlaceRequest('preview',selectedSettings,chat,peers,{calendarTrial:true,focusPlaceId:id,calendarLocation:spatial,
      calendarProjection:projection,calendarState:state,normalizedSettings:true});
    if (!pendingKey || !spatial) return job;
    const shared=job.finally(()=>spatial.pending.delete(pendingKey));
    spatial.pending.set(pendingKey,shared);
    return shared;
  }
  async function prepareCalendarLocation(scope,id,current) {
    if (!scope || !id || !settings.masterEnabled) return;
    const spatial=calendarLocationScope(scope,store.read().revision);
    const predictions=peerCache(settings,true);
    const prepared=await calendarPlaceRequest(spatial,id,settings,[],predictions);
    if (calendarLocations.get(scope)===spatial && current()) {
      rememberPeerPrediction(predictions,settings);
      spatial.engine.prepareCalendarVocabulary?.(prepared.placeMatchDiagnostics);
      return prepared.livingExpansion?.materialContexts;
    }
  }
  function calendarStoryState(chat,selectedSettings,place,placeMatch) {
    const entries = engine.collectChannelEntries(chat,'TN',selectedSettings.historyDepth,'preview',selectedSettings,true)
      .map(entry=>({...entry,text:engine.maskTrafficDurationForTimeChannel(entry.text)}));
    const scene = engine.resolveRealmScene?.(entries,place,placeMatch) || {entries};
    const timeline = scene.entries[0]?.source==='current_user' ? engine.plannedStoryTime?.(scene.entries,scene.realm,placeMatch) : null;
    return (timeline?.anchor || engine.resolveTimeStateDetailed(scene.entries,scene.realm,placeMatch)).state;
  }
  function diagnosticDraft(activeSettings) {
    const composer = globalThis.document?.getElementById('send_textarea');
    return !composer?.readOnly && !activeSettings.skipUserLocationInput ? composer?.value?.trim() || '' : '';
  }

  // LJ-R79-DIAGNOSTIC-INPUT
  function previewInputKey(activeSettings, chat=readContext().chat || [], draft=diagnosticDraft(activeSettings)) {
    const parts=[lastActualInjection?.requestId, draft && castDigest(draft)];
    let current=!draft, remaining=activeSettings.historyDepth ?? 1;
    for(let i=chat.length-1;i>=0;i--){
      const floor=readStoryFloor(chat[i]);
      if(!floor)continue;
      if(floor.role==='assistant'){
        if(remaining--<=0 && !chat[i].ljManagedSceneCard)break;
      }else if(!current || activeSettings.skipUserLocationInput)continue;
      parts.push(i,floor.role,castDigest(floor.text));
      current=false;
      if(floor.role==='assistant' && remaining<=0)break;
    }
    return parts.join('|');
  }

  async function previewCurrent(settingsOverride, { calendarTrial, calendarContext, silent = false } = {}) {
    refreshCaches();
    if ((settingsOverride?.textScript ?? settings.textScript) === 'traditional') await prepareTraditionalText();
    const previewSettings = () => settingsForScene(settingsOverride ? engine.normalizeSettings(settingsOverride) : settings);
    if (calendarTrial) {
      const saved = runtimeState();
      let job = calendarPlans.get(calendarTrial);
      if (!job || job.revision !== saved.revision || job.override !== settingsOverride) {
        const selectedSettings = previewSettings();
        // LJ-PILOT-TRIAL-INPUT · 填写处试的是本轮输入。小日历仍以单独的剧情日期试算。
        const chat = [{is_user:!!calendarTrial.projection, mes:calendarTrial.text}];
        const scope=calendarTrial.scope;
        const spatial=calendarLocationScope(scope,saved.revision,settingsOverride);
        const peerPlaceSelectionCache = peerCache(selectedSettings,true);
        const places = await calendarPlaceRequest(spatial,calendarTrial.placeId,selectedSettings,chat,peerPlaceSelectionCache,calendarTrial);
        if(!settingsOverride && !calendarTrial.projection)rememberPeerPrediction(peerPlaceSelectionCache,selectedSettings);
        const options = {...places,requestType:'preview',calendarSandbox:true,calendarScope:spatial,calendarFocusId:calendarTrial.placeId,
          calendarProjection:calendarTrial.projection,
          ...(calendarTrial.state ? {calendarState:calendarTrial.state} :
            Object.hasOwn(calendarTrial,'weather') ? {calendarWeather:calendarTrial.weather} : {}),textOverrides,...exclusiveOptions(saved),
          parentStationSelectionCache:{},interestSelectionCache:{},peerPlaceSelectionCache};
        const planOptions = {...options,planBodies:true,calendarPlan:true};
        let plan = engine.runEngine(chat,selectedSettings,planOptions);
        if(plan.phaseBodyIds?.length){
          await ensureBodies(plan.phaseBodyIds);
          plan=engine.runEngine(chat,selectedSettings,planOptions);
        }
        if(calendarTrial.projection && selectedSettings.skipUserLocationInput)plan.trialInputSkipped=true;
        job = {chat,selectedSettings,options,plan,revision:saved.revision,override:settingsOverride};
        calendarPlans.set(calendarTrial,job);
      }
      if (!calendarTrial.includeBodies) return job.plan;
      await prepareGenerationBodies(job.chat,job.selectedSettings,job.options,job.plan.packageIds);
      return engine.runEngine(job.chat,job.selectedSettings,job.options);
    }
    if (calendarContext) {
      const selectedSettings = previewSettings();
      const chat = messages();
      const composer = globalThis.document?.getElementById('send_textarea');
      if (!composer?.readOnly && !selectedSettings.skipUserLocationInput && composer?.value?.trim()) chat.push({is_user:true,mes:composer.value.trim()});
      const places = chat.length && selectedSettings.masterEnabled!==false ? await preparePlaceRequest('preview',selectedSettings,chat,{},{matchOnly:true}) : {};
      const state = calendarStoryState(chat,selectedSettings,places.focusPlace || places.directPlaceIds?.[0],places.placeMatchDiagnostics);
      return {restoredStoryState:state,placeMatch:places.placeMatchDiagnostics,focusPlace:places.focusPlace};
    }
    // LJ-PREVIEW-SNAPSHOT-20261103: one chat input, and an obsolete trial cannot publish a record.
    const serial = ++previewSerial;
    const startedAt = now();
    const selectedSettings = previewSettings();
    const selectedTextOverrides = textOverrides;
    const peerPlaceSelectionCache = peerCache(selectedSettings, true);
    const chat = clone(messages());
    const draft = diagnosticDraft(selectedSettings);
    const inputKey = previewInputKey(selectedSettings,chat,draft);
    if (draft) chat.push({ is_user: true, mes: draft });
    const requestType = 'preview';
    const selection = {parentStationSelectionCache:{}, interestSelectionCache:{}, peerPlaceSelectionCache};
    let placeOptions;
    try {
      placeOptions = await preparePlaceRequest(requestType, selectedSettings, chat, peerPlaceSelectionCache);
      if (serial !== previewSerial) return null;
      await prepareGenerationBodies(chat, selectedSettings, {...placeOptions, ...selection, requestType, textOverrides:selectedTextOverrides});
    } catch (error) {
      if (serial !== previewSerial) return null;
      throw error;
    }
    if (serial !== previewSerial) return null;
    if (inputKey !== previewInputKey(selectedSettings)) return null;
    const result = engine.runEngine(chat, selectedSettings, { ...placeOptions, ...selection, ...exclusiveOptions(), requestType, textOverrides: selectedTextOverrides });
    result.diagnostics.calendarMode = calendarMode({...placeOptions,chat,type:requestType});
    result.diagnostics.previewInput = draft ? 'draft' : 'chat';
    // LJ-PEER-LIVE-CHOICE · 已生效的设置速览与诊断共用同一次选择，只有诊断写入预览记录。
    if (!settingsOverride) rememberPeerPrediction(peerPlaceSelectionCache,selectedSettings);
    if (!silent) {
      lastPreviewInput = inputKey;
      lastPreview = { kind: 'preview', status: 'preview', startedAt, completedAt: now(), prompt: result.prompt, packageIds: [...result.packageIds], diagnostics: { ...result.diagnostics, route: 'panel_preview', macro: '{{' + engine.data.macroName + '}}', packageIds: [...result.packageIds], previewPrompt: result.prompt }, error: null };
      notify('preview');
    }
    return result;
  }

  async function start() {
    if (started) return { started: true, duplicate: false };
    refreshCaches(Boolean(await prepareUserData?.(store.read())));
    if (settings.textScript === 'traditional') await prepareTraditionalText();
    await capturePersonalPlaces();
    await reconcilePersonalVenues();
    const target = readContext();
    groupReroll.finish(target);
    for (const [name, callback] of [
      ['GENERATION_STARTED', captureOriginalInput],
      ['GENERATION_AFTER_COMMANDS', handleGeneration],
      ['WORLDINFO_ENTRIES_LOADED', onLoreLoaded],
      ['WORLDINFO_SCAN_DONE', onLastScan],
      ['WORLD_INFO_ACTIVATED', onLoreActivated],
      ['CHAT_COMPLETION_SETTINGS_READY', onFinalChat],
      ['MESSAGE_SENT', onUserMessageSent],
      ['CHAT_COMPLETION_PROMPT_READY', onChatCompletionPromptReady],
      ['GENERATE_AFTER_DATA', onOutgoingPrompt],
      ['MESSAGE_RECEIVED', onReplyReceived],
      ['GENERATION_ENDED', onGenerationEnded],
      ['GENERATION_STOPPED', onGenerationStopped],
      ['CHAT_CHANGED', onChatChanged],
      ['GROUP_WRAPPER_STARTED', meta => groupReroll.begin(readContext(), meta)],
      ['GROUP_WRAPPER_FINISHED', () => groupReroll.finish(readContext())],
      ['MESSAGE_DELETED', onMessageDeleted],
      ['MESSAGE_SWIPED', i=>onMessageMutated('swipe',i)],
      ['MESSAGE_SWIPE_DELETED', e=>onMessageMutated('swipe-delete',e)],
      ['MESSAGE_EDITED', i=>onMessageMutated('edit',i)],
      ['MESSAGE_UPDATED', i=>onMessageMutated('render',i)],
    ]) {
      const event = target.eventTypes?.[name] || name;
      if (target.eventSource?.on) {
        if (['WORLD_INFO_ACTIVATED', 'GENERATION_STARTED', 'MESSAGE_RECEIVED', 'GENERATION_ENDED', 'GENERATION_STOPPED'].includes(name) && target.eventSource.makeFirst) target.eventSource.makeFirst(event, callback);
        else target.eventSource.on(event, callback);
        listeners.push([target.eventSource, event, callback]);
      }
    }
    started = true;
    try {
      if (initialEngine.data.regionPackageMode) clearImportSlots = store.setImportSlots?.(
        container => (initialEngine.withUserData ? initialEngine.withUserData(container) : engine).data.editableTextSlots.slots);
      const supportsCastMacro = Boolean(settings && Object.hasOwn(settings, 'castTrackingEnabled'));
      if (typeof target.macros?.register === 'function' && target.powerUserSettings?.experimental_macro_engine !== false) {
        if (supportsCastMacro) {
          target.macros.register(LJWORLD_CAST_MACRO_NAME, { handler: expandCastMacro, description: '活点地图 角色位置与场外平行动态规则锚点' });
          castMacroContext = () => target.macros.registry?.unregisterMacro?.(LJWORLD_CAST_MACRO_NAME);
        }
        target.macros.register(engine.data.macroName, { handler: expandMacro, description: '活点地图 背景资料锚点' });
        macroContext = () => target.macros.registry?.unregisterMacro?.(engine.data.macroName);
      } else if (typeof target.registerMacro === 'function') {
        if (supportsCastMacro) {
          target.registerMacro(LJWORLD_CAST_MACRO_NAME, expandCastMacro, '活点地图 角色位置与场外平行动态规则锚点');
          castMacroContext = () => target.unregisterMacro?.(LJWORLD_CAST_MACRO_NAME);
        }
        target.registerMacro(engine.data.macroName, expandMacro, '活点地图 背景资料锚点');
        macroContext = () => target.unregisterMacro?.(engine.data.macroName);
      }
    } catch (error) { stop(); throw error; }
    notify('ready');
    return { started: true, duplicate: false };
  }

  const entityIdOf = entity => typeof entity === 'string' ? entity : entity?.id;
  const fallbackPlace = id => canonicalPlaceContext(id, initialEngine.data) || (initialEngine.data.places || []).find(row => row.placeId === id);
  const publicPlace = id => prepareUserData?.resolveWorkshopPlace ? prepareUserData.resolveWorkshopPlace(id)
    : Promise.resolve(prepareUserData?.resolveBuiltin?.(id)).then(row => row || fallbackPlace(id) || prepareUserData?.browseNode?.(id));

  function parentFields(parent) {
    const administrative = parent?.type === '行政区' || parent?.isAdministrative;
    return {
      parentMembershipKind: parent?.kind === 'station' || parent?.kind === 'facility' ? 'facility_member' : null,
      parentIsNavigation: Boolean(parent?.isNavigation || parent?.kind === 'navigation-region'),
      adminNodeId: administrative ? parent.id : parent?.adminNodeId || parent?.adminPath?.at(-1) || null,
      adminPath: administrative ? [...(parent.adminPath || []).filter(value => value !== parent.id), parent.id] : parent?.adminPath || [],
      adminNodes: parent?.adminNodes || [], regionCode: parent?.regionCode || engine.data.boardId || '00',
    };
  }

  // Round 50: a newly written national place can exist without a spatial parent or a map point.
  const independentPlacement = place => !engine.data.isolatedBoardRuntime
    && !place.parentId && !place.coordinates && !place.boundaryGeometry;
  const changesPlacement = (model, fields) => model.isNew || ['parentId','coordinates'].some(key =>
    Object.hasOwn(fields,key) && JSON.stringify(fields[key]) !== JSON.stringify(model.values[key]));

  async function workNode(file, id, seen = new Set()) {
    if (!id) return null;
    const row = draftPlace(file, id), inherited = await publicPlace(id);
    if (!row) return inherited;
    const current = {...inherited, ...row, id};
    if (Object.hasOwn(row,'parentId')) current.parents = row.parentId ? [{id:row.parentId}] : [];
    if (row.parentId && !seen.has(id)) {
      seen.add(id);
      const parent = await workNode(file, row.parentId, seen);
      if (parent) Object.assign(current, parentFields(parent));
    }
    return current;
  }

  async function validateParent(id, parentId, lookup) {
    const parent = parentId ? await lookup(parentId) : null;
    if (parentId && !parent) throw new Error('找不到所选上级');
    const seen = new Set(), pending = [parent];
    while (pending.length) {
      const current = pending.pop();
      if (!current) continue;
      if (current.id === id) throw new Error('地点不能归属到自己或自己的下辖地点');
      if (seen.has(current.id)) continue;
      seen.add(current.id);
      const parents = current.parents?.length ? current.parents.map(entityIdOf) : [current.parentId];
      for (const next of parents) if (next) pending.push(await lookup(next));
    }
    return parent;
  }

  async function membershipPatches(areaId, membership, area, lookup) {
    if (!membership) return [];
    const { adminNodeId, adoptIds = [], releaseIds = [] } = membership;
    if (!livingAreaTypeRole(area.typeId) && !area.livingAreaRole || !adminNodeId || area.adminNodeId !== adminNodeId)
      throw new Error('生活带或所属市区町村已变化，请重新框选。');
    const changes = livingAreaMembershipChanges(membership, areaId);
    if (new Set([...adoptIds, ...releaseIds]).size !== adoptIds.length + releaseIds.length)
      throw new Error('点位选择有重复，请重新框选。');
    for (const change of changes) {
      const row = await lookup(change.id);
      if (!row || row.isAdministrative || row.isNavigation || row.browseOnly || row.adminNodeId !== adminNodeId || row.id === areaId ||
        !directlyUnder(row,change.parentId === areaId ? adminNodeId : areaId) ||
        change.parentId !== areaId && row.livingAreaSourceAdminId !== adminNodeId)
        throw new Error('「' + (row?.name || change.id) + '」的归属已变化，请重新框选。');
      if (change.parentId === areaId) await validateParent(change.id,areaId,key => key === areaId ? {...area,id:areaId} : lookup(key));
    }
    return changes;
  }

  async function workshopPlaceModel(entityOrId, { isNew = false, parentId, writeTarget } = {}) {
    let id = entityIdOf(entityOrId);
    if (!id && isNew) {
      id = await workshop.update(writeTarget.key, reserveWorkPlaceId, {refresh:false});
      newPlaceDrafts.add(id);
    }
    if (!isPlaceEntityId(id)) throw new Error('请选择要编辑的地点');
    const file = await workshop.read(writeTarget.key), row = draftPlace(file, id);
    const source = await publicPlace(id);
    const draftNew = isNew && !row;
    if (!source && !row && !draftNew) throw new Error('当前作品草稿和底图均找不到该地点。');
    const parent = draftNew && parentId ? await workNode(file, parentId) : null;
    const original = normalizeSurfacePlaceEntity({id, name:'', type:'具名地点', ...(source || {}),
      ...(draftNew && parentId ? {parentId, ...parentFields(parent)} : {})});
    const editable = normalizeSurfacePlaceEntity(row ? {...original,...await workNode(file,id)} : original);
    const builtin = placeEditValues(original), values = placeEditValues(editable);
    const publicBody = source ? await prepareUserData?.readWorkshopBody?.(id) : null;
    const body = ownBody(row) ? row.body || '' : publicBody || '';
    const personal = store.read();
    return {
      id, hasBuiltin:Boolean(source), isNew:draftNew, canDeletePersonalPlace:false, personalPlace:false, allowRegionContainers:allowsBoardRegionContainers(file),
      administrativeReferenceOnly: !engine.data.isolatedBoardRuntime && Boolean(source?.isAdministrative || source?.type === '行政区'),
      writeTarget, personalShadowed: hasPersonalPlaceWork(personal, id), values, builtin, bindings:[],
      overriddenFields:Object.keys(draftPlaceFields(row)), permissions:placeEditPermissions(original, draftNew || !source),
      bodyVariants:[{slotKey:'W/' + id, packageId:null, calendarSegmentId:null, title:values.name || '地点正文',
        body, builtinBody:publicBody || '', custom:ownBody(row), userSlot:false, virtual:!source && !ownBody(row)}],
    };
  }

  const ownBody = row => Boolean(row && Object.hasOwn(row, 'body'));

  async function saveWorkshopPlace(id, options, target) {
    if (Object.hasOwn(options,'bindings') || options.restoreFields?.includes('bindings'))
      throw new Error('通用词条挂接使用个人存档，请先切回个人存档。');
    if (options.isNew && !newPlaceDrafts.has(id)) throw new Error('此新地点草稿的编号已失效，请重新打开新增地点');
    const model = await workshopPlaceModel(id, {...options,writeTarget:target});
    const input = draftPlaceFields(options.fields);
    await workshop.update(target.key, async file => {
      const containerError=boardContainerTypeError(input.typeId,file);
      if(containerError)throw new Error(containerError);
      const before = draftPlace(file, id);
      const patch = {...before};
      if (options.restoreAll && model.hasBuiltin) {
        for (const key of Object.keys(draftPlaceFields(before))) delete patch[key];
        delete patch.body;
      }
      for (const key of options.restoreFields || []) delete patch[key];
      if (model.isNew) Object.assign(patch, draftPlaceFields(model.values));
      for (const [key,value] of Object.entries(input)) {
        if (!permitsPlaceField(model.permissions, key)) continue;
        if (!model.hasBuiltin || JSON.stringify(value) !== JSON.stringify(model.builtin[key])) patch[key] = clone(value);
        else delete patch[key];
      }
      if (Object.hasOwn(input,'parentId') && (model.isNew || input.parentId !== model.values.parentId)
          || (options.restoreFields || []).includes('parentId')) {
        const parent = await validateParent(id, patch.parentId, key => workNode(file, key));
        delete patch.livingAreaSourceAdminId;
        if (parent) patch.regionCode = parentFields(parent).regionCode;
      }
      if (input.mapStationId && Object.hasOwn(patch,'mapStationId')) {
        const station = await workNode(file, patch.mapStationId);
        if (!station || station.id === id || (station.kind !== 'station' && !isEditableRailStationType(station.typeId)) ||
          station.mapStationId || station.officialRail?.mapStationId && station.officialRail.mapStationId !== station.id)
          throw new Error('请选择一个有效的地图车站');
      }
      if (boardContainerLevel(patch.typeId || model.values.typeId) && !patch.coordinates) {
        if(!model.hasBuiltin)patch.coordinates=null;
      } else if (!model.hasBuiltin && changesPlacement(model,input) && independentPlacement({...model.builtin,...patch})) {
        Object.assign(patch, {parentId:null,coordinates:null,regionCode:'00'});
      }
      if (patch.boundaryGeometry && !Object.hasOwn(patch,'coordinates') && model.values.coordinates)
        Object.assign(patch,draftPlaceFields({coordinates:model.values.coordinates}));
      if ((Object.hasOwn(patch,'name') || !model.hasBuiltin) && !String(patch.name || '').trim()) throw new Error('请填写地点表面名');
      if (options.restoreBodies?.length) delete patch.body;
      for (const text of Object.values(options.bodies || {})) {
        if (typeof text !== 'string') throw new Error('正文应为文字');
        patch.body = text;
      }
      const area = {...model.values,...input};
      if (Object.hasOwn(input,'parentId') && input.parentId) Object.assign(area,parentFields(await workNode(file,input.parentId)));
      const members = await membershipPatches(id, options.livingAreaMembership, area, key => workNode(file, key));
      if (patch.typeId === '') delete patch.typeId;
      if (model.isNew && options.exclusiveEntries?.length) {
        patch.exclusiveEntries = options.exclusiveEntries.map(entry => ({...draftExclusiveFields(entry),id:reserveWorkExclusiveId(file)}));
      }
      delete patch.id;
      writeDraftPlace(file, id, patch);
      for (const {id:memberId, parentId, livingAreaSourceAdminId} of members) {
        const member = {...draftPlace(file, memberId),parentId,livingAreaSourceAdminId};
        if (!livingAreaSourceAdminId) delete member.livingAreaSourceAdminId;
        writeDraftPlace(file, memberId, member);
      }
    });
    newPlaceDrafts.delete(id);
    notify('place-edited');
    return workshopPlaceModel(id, {writeTarget:target});
  }

  async function placeEditModel(entityOrId, { isNew = false, parentId, writeTarget } = {}) {
    const target = writingTo(writeTarget);
    if (target.type === 'work') return workshopPlaceModel(entityOrId, {isNew,parentId,writeTarget:target});
    const state = store.read();
    let edits = normalizePlaceEdits(state.placeEdits);
    let id = typeof entityOrId === 'string' ? entityOrId : entityOrId?.id;
    if (!id && isNew) {
      id = await reservePlaceNumber(store, {officialHighWater:prepareUserData?.officialPlaceHighWater,
        hasBuiltin:prepareUserData?.hasBuiltinPlaceNumber});
      newPlaceDrafts.add(id);
    }
    if (!id) throw new Error('请选择要编辑的地点');
    const existingCreated = edits.created[id], draftNew = isNew && !existingCreated;
    if (!draftNew) { await prepareUserData?.(state); edits=normalizePlaceEdits(runtimeState(state).placeEdits); refreshCaches(); }
    let builtinEntity = await prepareUserData?.resolveBuiltin?.(id);
    const canDeletePersonalPlace = Boolean(existingCreated && !builtinEntity);
    if (!builtinEntity && !existingCreated && !draftNew) builtinEntity = canonicalPlaceContext(id, initialEngine.data) || (initialEngine.data.places || []).find(row => row.placeId === id);
    builtinEntity = builtinEntity ? { ...builtinEntity, id: builtinEntity.id || builtinEntity.placeId, name: builtinEntity.name || builtinEntity.label } : null;
    const resolved = !draftNew ? await prepareUserData?.resolve?.(id) : null;
    if (!builtinEntity && resolved?.personalPlace) builtinEntity = resolved;
    if (resolved?.id && !existingCreated) id = resolved.id;
    if (!builtinEntity && !existingCreated && !draftNew && typeof entityOrId !== 'object') throw new Error('找不到当前地点');
    let source = builtinEntity || (existingCreated ? { id, ...existingCreated, userCreated: true } : entityOrId && typeof entityOrId === 'object' ? entityOrId : { id, name: '', type: '具名地点', parentId, fullNames: [] });
    if (draftNew && engine.data.isolatedBoardRuntime && !source.regionCode) source = { ...source, regionCode: engine.data.boardId };
    if (draftNew && parentId) {
      const parent = await prepareUserData?.browseNode?.(parentId);
      source = { ...source, parentId, adminNodeId: parent?.type === '行政区' ? parent.id : parent?.adminNodeId || parent?.adminPath?.at(-1) || null,
        adminPath: parent?.type === '行政区' ? [...(parent.adminPath || []).filter(value => value !== parent.id), parent.id] : parent?.adminPath || [],
        adminNodes: parent?.adminNodes || [], regionCode: parent?.regionCode || engine.data.boardId || '00' };
    }
    if (draftNew && (engine.data.isolatedBoardRuntime || prepareUserData?.nameSurfaceVersion === 1)) source = { ...source, nameSurfaceVersion: 1, originalName: '', searchAliases: [] };
    else if (engine.data.isolatedBoardRuntime && source && !source.nameSurfaceVersion) source = normalizeSurfacePlaceEntity(source);
    const entity = applyPlaceEdit(source, {placeEdits:edits, spatialCategories:engine.data.materialLibrary?.categories, isolatedBoardRuntime:engine.data.isolatedBoardRuntime}), builtin = placeEditValues(source), values = placeEditValues(entity);
    const ids = new Set(prepareUserData?.storedPlaceIds?.(id) || placeIdentityIds(resolved || entity, engine.data)); ids.add(id);
    let packages = (engine.data.packages || []).filter(item => !item.materialFragmentId && !item.materialAnchor && (ids.has(item.placeId) || resolved?.packageIds?.includes(item.id)));
    if (packages.length) { await ensureBodies(packages.map(item => item.id)); packages = packages.map(item => engine.data.packages.find(next => next.id === item.id)); }
    if (!draftNew) { await ensureSummaries([source]); values.summary = placeIntroduction(entity, engine.data); builtin.summary = placeIntroduction(source, { ...engine.data, placeEdits: normalizePlaceEdits(), materialLibrary: initialEngine.data.materialLibrary }); }
    const bodyVariants = packages.flatMap(item => engine.editableVariantsForPackage(item).map(variant => {
      const record = engine.normalizeTextOverrides(store.read().livingJapanTextOverrides).records?.[variant.slotKey];
      const slot = item.userSlotId && state.customSlots?.[item.userSlotId];
      return { slotKey: variant.slotKey, packageId: item.id, calendarSegmentId: variant.calendarSegmentId || null, title: item.displayName || values.name,
        body: record ? record.body : variant.body || '', builtinBody: variant.body || '', custom: Boolean(record), userSlot: Boolean(item.userSlotId && item.userSlotId !== placeEditSlotId(id) && !slot?.placeEditPrimary), virtual: false };
    }));
    if (!bodyVariants.length) bodyVariants.push({ slotKey: 'P/' + placeEditPackageId(id), packageId: placeEditPackageId(id), calendarSegmentId: null, title: values.name || '地点正文', body: '', builtinBody: '', custom: false, userSlot: false, virtual: true });
    const record = placeEditRecord({ ...resolved, id }, { placeEdits: edits });
    const bindings = placeBindingGroups(resolved || entity, engine.data);
    builtin.bindings = placeBindingGroups(source, initialEngine.data);
    const overriddenFields = Object.keys(record?.fields || {}).filter(field=>field!=='venueRefs' && field!=='bindingRemovals');
    if ([...ids].some(key => Object.hasOwn(state.materialLibrary?.places?.[key] || {}, 'summary')) && !overriddenFields.includes('summary')) overriddenFields.push('summary');
    if ((bindings.length || record?.fields?.bindingRemovals?.length) && !overriddenFields.includes('bindings')) overriddenFields.push('bindings');
    return { id, writeTarget:target, canDeletePersonalPlace, allowRegionContainers:allowsBoardRegionContainers(engine.data), hasBuiltin:Boolean(builtinEntity && !builtinEntity.personalPlace && !draftNew && !existingCreated), personalPlace:Boolean(source.personalPlace), administrativeReferenceOnly: !engine.data.isolatedBoardRuntime && Boolean(source.isAdministrative || source.type === '行政区'), identityIds: [...ids], isNew: draftNew, values, builtin, permissions: placeEditPermissions(builtinEntity || source, Boolean(existingCreated || draftNew)), bodyVariants, overriddenFields, bindings };
  }

  // LJ-PILOT-PLACE-ADDRESS · 预看和保存使用同一条行政、上级和表面名路径。
  async function checkPlaceAddress(id,values,proposed) {
    let source=proposed || engine;
    if (!prepareUserData?.checkPlaceAddress && !source.data.isolatedBoardRuntime)return null;
    const row=source.data.canonicalPlaceContexts?.rows?.[id];
    const entity={...row,...values,id};
    if(!entity.name?.trim())return null;
    if(!proposed){
      const fresh=newPlaceDrafts.has(id), state=runtimeState();
      const edits=normalizePlaceEdits(state.placeEdits);
      const table=edits.created[id] ? edits.created : edits.overrides;
      const previous=table[id] || {};
      const next={...previous,name:entity.name};
      for(const key of ['nameSurfaceVersion','fullNames','originalName','searchAliases','typeId']){
        if(Object.hasOwn(values,key))next[key]=values[key];
      }
      if(Object.hasOwn(values,'parentId') && (fresh || (previous.parentId ?? row?.parentId)!==entity.parentId)){
        const parent=entity.parentId && (await prepareUserData?.browseNode?.(entity.parentId) ||
          source.data.canonicalPlaceContexts?.rows?.[entity.parentId] || source.data.canonicalPlaceContexts?.adminNodes?.[entity.parentId]);
        Object.assign(next,parentFields(parent),{parentId:entity.parentId || null});
        if(independentPlacement(entity))next.regionCode='00';
        delete next.livingAreaSourceAdminId;
      }
      Object.assign(entity,next);
      if(Object.hasOwn(values,'fullNames') && entity.nameSurfaceVersion===1){
        entity.personalActivationAliases=storedPlaceNames({fullNames:values.fullNames,originalName:entity.originalName});
      }
      if(!fresh && initialEngine.withUserData){
        table[id]=next;
        source=initialEngine.withUserData({...state,placeEdits:normalizePlaceEdits(edits)});
      }
    }
    if(prepareUserData?.checkPlaceAddress)return prepareUserData.checkPlaceAddress({id,entity,engine:source,beforeEngine:engine});
    const address=await import('./place-address-check.js');
    return address.checkPlaceAddress({id,entity,engine:source,beforeEngine:engine});
  }

  async function savePlaceEdit(id, options = {}) {
    const target = writingTo(options.writeTarget);
    if (target.type === 'work') return saveWorkshopPlace(id, options, target);
    if (options.isNew && (!newPlaceDrafts.has(id) || Object.hasOwn(store.read().placeEdits?.created || {}, id))) throw new Error('此新地点草稿的编号已失效，请重新打开新增地点');
    const model = await placeEditModel(id, { isNew: options.isNew,writeTarget:target }), before = store.read(), created = model.isNew || Object.hasOwn(before.placeEdits?.created || {}, model.id);
    const candidate = clone(before); candidate.placeEdits = normalizePlaceEdits(candidate.placeEdits);
    if(!model.isNew)await resolvePersonalVenues(candidate.materialLibrary);
    const table = created ? candidate.placeEdits.created : candidate.placeEdits.overrides;
    const owner = model.id;
    const previous = table[owner] || {};
    let patch = options.restoreAll && !created ? {} : clone(previous);
    const restoreFields = new Set(options.restoreFields || []);
    const parentStateKeys = ['parentIsNavigation','parentMembershipKind','adminNodeId', 'adminPath', 'adminNodes', 'regionCode','livingAreaSourceAdminId'];
    if (restoreFields.has('parentId')) for (const key of parentStateKeys) restoreFields.add(key);
    if (restoreFields.has('type') || restoreFields.has('typeId')) for (const key of ['type', 'displayType', 'typeId', 'subtype']) restoreFields.add(key);
    if (options.restoreAll && !created) for (const key of [...model.overriddenFields, 'summary', 'bindings']) restoreFields.add(key);
    if (restoreFields.has('bindings')) delete patch.bindingRemovals;
    for (const key of restoreFields) delete patch[key];
    const input = options.fields || {};
    const containerError=boardContainerTypeError(input.typeId,engine.data);
    if(containerError)throw new Error(containerError);
    for (const [key, value] of Object.entries(input)) {
      if (!permitsPlaceField(model.permissions, key)) continue;
      if (created || JSON.stringify(value) !== JSON.stringify(model.builtin[key])) patch[key] = clone(value);
      else { delete patch[key]; restoreFields.add(key); }
    }
    if (created && model.isNew) patch = { ...model.values, ...patch };
    if (restoreFields.has('parentId')) for (const key of parentStateKeys) delete patch[key];
    const hasVenueEdits = created || ['name','searchAliases','fullNames','parentId'].some(key=>Object.hasOwn(patch,key));
    if (!hasVenueEdits) delete patch.venueRefs;
    if (model.builtin.nameSurfaceVersion === 1) {
      if (!(patch.name ?? model.builtin.name)?.trim()) throw new Error('请填写地点表面名');
      if (Object.keys(patch).some(field => field !== 'nameSurfaceVersion')) patch.nameSurfaceVersion = 1;
      else delete patch.nameSurfaceVersion;
    }
    if (model.permissions.structure && Object.hasOwn(options, 'bindings')) {
      const lib=engine.data.materialLibrary;
      if (options.bindings.some(link=>isEnvironmentDirectory(lib,link.categoryId)))
        throw new Error('天气与活动的目录不能挂接，请进入目录选择具体词条');
      stagePlaceBindings(patch,restoreFields.has('bindings') ? model.builtin.bindings : model.bindings,options.bindings);
      if (Object.keys(patch).every(key=>key==='nameSurfaceVersion')) delete patch.nameSurfaceVersion;
    }
    if (Object.hasOwn(input, 'mapStationId') && input.mapStationId && !restoreFields.has('mapStationId')) {
      if (!model.permissions.builtinStation && !isEditableRailStationType(input.typeId || model.values.typeId)) throw new Error('请选择铁路车站再设置对应地图车站');
      if (input.mapStationId === model.id) throw new Error('地点已是自己的地图车站');
      const target = await prepareUserData?.resolve?.(input.mapStationId);
      if (!target || (target.kind !== 'station' && !isEditableRailStationType(target.typeId)) || target.mapStationId || target.officialRail?.mapStationId && target.officialRail.mapStationId !== target.id) throw new Error('请选择一个有效的地图车站');
    }
    if (Object.hasOwn(input, 'parentId') && permitsPlaceField(model.permissions,'parentId')
        && !restoreFields.has('parentId') && (model.isNew || input.parentId !== model.values.parentId)) {
      const parent = await validateParent(model.id, input.parentId, key => prepareUserData?.browseNode?.(key));
      Object.assign(patch,parentFields(parent));
      delete patch.livingAreaSourceAdminId;
    }
    if (created && !patch.coordinates && !boardContainerLevel(patch.typeId)) {
      const changed = changesPlacement(model,input);
      if (changed && independentPlacement({...model.values,...patch})) {
        Object.assign(patch, parentFields(null), {parentId:null,coordinates:null,regionCode:'00'});
        delete patch.livingAreaSourceAdminId;
      }
    }
    const replaced=new Set(restoreFields);
    for (const key of Object.keys(input)) if (Object.hasOwn(patch,key)) replaced.add(key);
    if (replaced.has('parentId')) for (const key of parentStateKeys) replaced.add(key);
    if (model.permissions.structure && Object.hasOwn(options,'bindings')) replaced.add('bindings');
    if (!created && replaced.size) for (const other of model.identityIds) {
      if (other === owner || !Object.hasOwn(table,other)) continue;
      const row=table[other];
      for (const key of replaced) delete row[key];
      if (replaced.has('bindings')) delete row.bindingRemovals;
      if (!['name','searchAliases','fullNames','parentId'].some(key=>Object.hasOwn(row,key))) delete row.venueRefs;
      if (options.restoreAll || Object.keys(row).every(key=>key==='nameSurfaceVersion')) delete table[other];
    }
    if (hasVenueEdits && !usingDraftPreviews && !model.isNew)
      await rememberPublishedVenues(model,patch,engine.data,prepareUserData,candidate.materialLibrary);
    if (Object.keys(patch).length) table[owner] = patch; else delete table[owner];
    for (const {id:memberId,parentId,livingAreaSourceAdminId} of await membershipPatches(model.id, options.livingAreaMembership,
      {...model.values,...input,adminNodeId:patch.adminNodeId || model.values.adminNodeId}, key => prepareUserData?.browseNode?.(key))) {
      const members = Object.hasOwn(candidate.placeEdits.created, memberId) ? candidate.placeEdits.created : candidate.placeEdits.overrides;
      const member = (members[memberId] ||= {});
      Object.assign(member,{parentId,parentMembershipKind:null,parentIsNavigation:false,livingAreaSourceAdminId});
      if (!livingAreaSourceAdminId) delete member.livingAreaSourceAdminId;
    }
    candidate.placeEdits = normalizePlaceEdits(candidate.placeEdits);
    const ids = new Set(model.identityIds); ids.add(model.id);
    if (restoreFields.has('summary')) for (const key of ids) if (candidate.materialLibrary?.places?.[key]) delete candidate.materialLibrary.places[key].summary;
    if (restoreFields.has('bindings')) for (const [key, binding] of Object.entries(candidate.materialLibrary?.bindings || {})) if (ids.has(binding.entityId)) delete candidate.materialLibrary.bindings[key];
    const texts = candidate[engine.data.textOverrideKey] ||= { schemaVersion: 1, records: {}, orphans: {} };
    const currentBuiltin=await prepareUserData?.resolveBuiltin?.(model.id);
    capturePersonalPlace(engine.data,candidate,currentBuiltin || {...model.builtin,...model.values,id:model.id,...patch});
    candidate.placeBodyOverrides ||= {};
    texts.records ||= {}; texts.orphans ||= {};
    const restoreBodies = new Set(options.restoreBodies || []);
    if (options.restoreAll && !created) for (const variant of model.bodyVariants) if (!variant.userSlot) restoreBodies.add(variant.slotKey);
    for (const key of restoreBodies) {
      const variant=model.bodyVariants.find(row=>row.slotKey===key), target=variant&&placeBodyTarget(engine.data,variant.packageId,variant.calendarSegmentId);
      if (target) saveBodyBranch(candidate,target);
      delete texts.records[key]; delete texts.orphans[key];
    }
    for (const [slotKey, body] of Object.entries(options.bodies || {})) {
      if (typeof body !== 'string') throw new Error('正文应为文字');
      const variant = model.bodyVariants.find(row => row.slotKey === slotKey);
      if (!variant) throw new Error('找不到当前地点的正文分支');
      const target=placeBodyTarget(engine.data,variant.packageId,variant.calendarSegmentId) || (variant.virtual ? {id:model.id,branch:'main'} : null);
      if (target) {
        saveBodyBranch(candidate,target,{...placeBodyRecord(engine.data,variant,body),placeId:target.id,baseBuiltinSha256:engine.data.editableTextSlots?.slots?.[slotKey]?.bodySha256 || '',savedAt:now(),sourceRelease:engine.data.releaseId || ''});
        delete texts.records[slotKey]; delete texts.orphans[slotKey];
        continue;
      }
      texts.records[slotKey] = { slotKey, packageId: variant.packageId, calendarSegmentId: variant.calendarSegmentId, body, placeId:model.id, baseBuiltinSha256: engine.data.editableTextSlots?.slots?.[slotKey]?.bodySha256 || '', savedAt: now(), sourceRelease: engine.data.releaseId || '' };
      delete texts.orphans[slotKey];
    }
    if (model.isNew && options.exclusiveEntries?.length) {
      const rows = options.exclusiveEntries.map(entry => ({...entry,placeId:model.id}));
      (candidate[PLACE_EXCLUSIVE_STORAGE_KEY] ||= {})[model.id] = computeUserExclusiveOverlayForPlace(model.id,[],rows);
    }
    prunePersonalPlaces(candidate,ids);
    const effective=runtimeState(candidate);
    const prepared = initialEngine.withUserData && {engine:initialEngine.withUserData(effective),signature:placeDataSignature(effective)};
    const renamed=['name','parentId','fullNames'].some(key=>Object.hasOwn(input,key) && !restoreFields.has(key) &&
      JSON.stringify(input[key])!==JSON.stringify(model.values[key]));
    if(!options.restoreAll && (model.isNew || renamed)){
      const live=prepared?.engine?.data.canonicalPlaceContexts?.rows?.[model.id];
      const address=await checkPlaceAddress(model.id,live || {...model.values,...patch},prepared?.engine);
      if(address && !address.ok){
        const error=new Error(address.message);
        error.placeAddress=address;
        throw error;
      }
    }
    await store.update(() => candidate, { expectedRevision: before.revision });
    newPlaceDrafts.delete(model.id);
    const contextChanged = await prepareUserData?.(store.read());
    refreshCaches(true,contextChanged ? null : prepared);
    await reconcilePersonalVenues();
    notify('place-edited');
    if((options.restoreAll || model.personalPlace) && !(await prepareUserData?.resolve?.(model.id)))return {id:model.id,removed:true};
    return placeEditModel(model.id);
  }

  async function deletePlaceEdit(id, {writeTarget} = {}) {
    if (writingTo(writeTarget).type === 'work') throw new Error('请在作品草稿箱中移出这项作品改动。');
    const targetId = String(id || '').trim();
    if (!isPlaceEntityId(targetId)) throw new Error('无效点位编号');
    const before = store.read();
    const createdRecord = before.placeEdits?.created?.[targetId];
    if (!createdRecord || await prepareUserData?.resolveBuiltin?.(targetId)) throw new Error('只能删除个人自建点位');
    let result;
    const saved = await store.update(draft => {
      result = removeCreatedPlaceData(engine.data, draft, targetId, userPackageId);
      removeRegionMember(engine.data,draft.materialLibrary,targetId);
      detachBoardArea(draft,engine.data,targetId);
    }, { expectedRevision: before.revision });
    newPlaceDrafts.delete(targetId);
    await prepareUserData?.(saved);
    refreshCaches(true);
    await reconcilePersonalVenues();
    notify('place-edited');
    return result;
  }

  async function publicExclusiveEntries(id) {
    const authored = await prepareUserData?.readWorkshopExclusive?.(id) || engine.authorPlaceExclusiveEntriesFor?.(id) || [];
    return authored.map(row => normalizePlaceExclusiveEntry(row,id,{defaultSource:'author'})).filter(Boolean);
  }

  const stableExclusiveId = stablePlaceExclusiveEntryId;

  function workExclusiveEntries(file, id, base) {
    const row = draftPlace(file,id), hidden = new Set([...(row?.withdrawnExclusiveEntryIds || []),
      ...(row?.withdrawnLegacyOfficialEntries || []).map(legacyOfficialExclusiveId)]);
    const rows = new Map(base.filter(entry => !hidden.has(entry.id) && !hidden.has(stableExclusiveId(entry))).map(entry => [stableExclusiveId(entry),entry]));
    for (const entry of row?.exclusiveEntries || []) rows.set(stableExclusiveId(entry), normalizePlaceExclusiveEntry(entry,id,{defaultSource:'author'}));
    return orderPlaceExclusiveEntries([...rows.values()].filter(Boolean),row?.exclusiveEntryOrder);
  }

  async function saveWorkshopExclusive(id, desiredEntries, target, activeEntryId) {
    const base = await publicExclusiveEntries(id), inherited = new Map(base.map(row => [stableExclusiveId(row),row]));
    const result = await workshop.update(target.key, async file => {
      if (!await workNode(file,id)) throw new Error('当前作品草稿和底图均找不到该地点。');
      const row = {...draftPlace(file,id)}, prior = new Map((row.exclusiveEntries || []).map(entry => [entry.id,entry]));
      const special = new Map(), visible = new Set(), displayed = new Set();
      let savedId = activeEntryId;
      for (const entry of desiredEntries || []) {
        const stable = stableExclusiveId(entry), same = inherited.get(stable), previous = prior.get(entry.id);
        displayed.add(stable);
        if (same) visible.add(stable);
        if (same && sameExclusiveEntryContent(same,entry) && !previous) continue;
        const entryId = same || previous ? entry.id : reserveWorkExclusiveId(file);
        if (entry.id === activeEntryId) savedId = entryId;
        special.set(entryId,{...draftExclusiveFields(previous),...draftExclusiveFields(entry),id:entryId});
      }
      if (special.size) row.exclusiveEntries = [...special.values()];
      else delete row.exclusiveEntries;
      const withdrawn = new Set((row.withdrawnExclusiveEntryIds || []).filter(id => !displayed.has(id)));
      for (const id of inherited.keys()) if (!visible.has(id)) withdrawn.add(id);
      const oldWithdrawn = new Map((row.withdrawnLegacyOfficialEntries || []).filter(ref => !displayed.has(legacyOfficialExclusiveId(ref)))
        .map(ref => [legacyOfficialExclusiveId(ref),ref]));
      for (const old of prior.values()) {
        if (displayed.has(stableExclusiveId(old))) continue;
        if (old.legacyOfficialEntry) {
          oldWithdrawn.set(stableExclusiveId(old),old.legacyOfficialEntry);
        }
      }
      for (const old of oldWithdrawn.keys()) withdrawn.delete(old);
      if (withdrawn.size) row.withdrawnExclusiveEntryIds = [...withdrawn];
      else delete row.withdrawnExclusiveEntryIds;
      if (oldWithdrawn.size) row.withdrawnLegacyOfficialEntries = [...oldWithdrawn.values()];
      else delete row.withdrawnLegacyOfficialEntries;
      writeDraftPlace(file,id,row);
      Object.assign(file,workshop.upgradeOfficial(file));
      const entries = workExclusiveEntries(file,id,base);
      return {entries,id:entries.find(entry => stableExclusiveId(entry) === savedId)?.id || savedId};
    });
    notify('refreshed');
    return result;
  }

  function stop() {
    postReplyReadiness.clear();
    onAbortPreSend?.();
    previewSerial++;
    clearImportSlots?.();
    clearImportSlots = null;
    clearTimeout(currentRequest?.endTimer);
    guardKind = 'none';
    guardFloor = 0;
    macroContext?.();
    macroContext = null;
    castMacroContext?.();
    castMacroContext = null;
    for (const [source, event, callback] of listeners.splice(0)) {
      if (source.removeListener) source.removeListener(event, callback);
      else source.off?.(event, callback);
    }
    started = false;
    currentRequest = lastDiagnostics = lastActualInjection = lastPreview = null;
    notify('stopped');
  }

  const runtime = {
    waitForPostReply:postReplyReadiness.wait,
    pendingPostReplyWorld(row) {
      const ticket = currentRequest?.replyTarget?.ticket;
      if (ticket && ticket.row === row && !floorTicketReason(ticket,readContext())) return currentRequest.worldContext;
    },
    capturePersonalPlaces,
    readPlaceData: () => runtimeState(),
    storedPlaceIds,
    async readPlaceProseSource(packageId,key) {
      const item = readingData(engine.data).packages.get(packageId);
      const localBody = item && runtimeState().placeBodyOverrides?.[item.placeId]?.main?.body;
      const source = proseEditions(item,localBody).rows.find(row=>row.key===key);
      if (!source) throw new Error('这份正文已不在当前启用的资料包中');
      return source.body ?? await textResources.readPlaceSource(source);
    },
    async choosePlaceProseSource(packageId,key) {
      const item = readingData(engine.data).packages.get(packageId);
      const localBody = item && runtimeState().placeBodyOverrides?.[item.placeId]?.main?.body;
      if (!item || !proseEditions(item,localBody).rows.some(source=>source.key===key))
        throw new Error('这份正文已不在当前启用的资料包中');
      await store.update(draft=>{setPlaceSource(draft,item.placeId,key);});
      refreshCaches();
      await ensureBodies([packageId]);
    },
    async restoreSetting(path) {
      const parts=Array.isArray(path)?path:String(path).split('.');
      await store.update(draft=>{
        const saved=draft[engine.data.settingsKey];
        let owner=saved;
        for (const part of parts.slice(0,-1)) owner=owner?.[part];
        if (owner) delete owner[parts.at(-1)];
        const id=parts[0]==='placeSwitches' ? parts[1] : parts[0]==='packages' && placeBodyTarget(engine.data,parts[1],null)?.id;
        if (saved && id) savePlaceSwitch(saved,id);
      });
      refreshCaches();
      return clone(settings);
    },
    start, stop, handleGeneration, expandMacro, expandCastMacro, previewCurrent,
    readPlaceEdit: placeEditModel,
    checkPlaceAddress,
    savePlaceEdit,
    async savePlaceExclusiveEntries(placeId, entries, {writeTarget} = {}) {
      const pid = String(placeId || '').trim();
      if (!isPlaceEntityId(pid)) throw new Error('无效点位编号');
      const target = writingTo(writeTarget);
      if (target.type === 'work') return (await saveWorkshopExclusive(pid,entries,target)).entries;
      const authorList = engine.authorPlaceExclusiveEntriesFor ? engine.authorPlaceExclusiveEntriesFor(pid) : (engine.data?.authorPlaceExclusiveEntries?.[pid] || []);
      const overlayDelta = computeUserExclusiveOverlayForPlace(pid, authorList, entries);
      await store.update(draft => {
        const nextMap = normalizePlaceExclusiveOverlayMap(draft[PLACE_EXCLUSIVE_STORAGE_KEY] || {});
        const storedIds=prepareUserData?.storedPlaceIds?.(pid) || [pid];
        const owner=storedIds.find(id=>Object.hasOwn(nextMap,id)) || pid;
        for (const id of storedIds) delete nextMap[id];
        if (overlayDelta.length) nextMap[owner]=overlayDelta.map(row=>row.placeId ? {...row,placeId:owner} : row);
        if (Object.keys(nextMap).length) draft[PLACE_EXCLUSIVE_STORAGE_KEY] = nextMap;
        else delete draft[PLACE_EXCLUSIVE_STORAGE_KEY];
      });
      refreshCaches(true);
      notify('refreshed');
      return clone(engine.placeExclusiveEntriesFor ? engine.placeExclusiveEntriesFor(pid, runtimeState()) : overlayDelta.filter(x => !x.withdrawn));
    },
    async readPlaceExclusiveEntries(pid, {writeTarget} = {}) {
      const target = writingTo(writeTarget);
      const entries = target.type === 'work' ? workExclusiveEntries(await workshop.read(target.key),pid,await publicExclusiveEntries(pid))
        : engine.placeExclusiveEntriesFor?.(pid,runtimeState()) || [];
      return clone(entries);
    },
    async movePlaceExclusiveEntry(pid, entryId, direction, {writeTarget} = {}) {
      if (!isPlaceEntityId(pid) || (direction !== -1 && direction !== 1)) throw new Error('无法移动这条专属词条。');
      const target = writingTo(writeTarget);
      if (target.type === 'work') {
        const base = await publicExclusiveEntries(pid);
        const moved = await workshop.update(target.key, async file => {
          writingTo(target);
          if (!await workNode(file,pid)) throw new Error('当前作品草稿和底图均找不到该地点。');
          const entries = moveExclusiveEntries(workExclusiveEntries(file,pid,base),entryId,direction);
          if (!entries) return null;
          const row = {...draftPlace(file,pid)};
          const order = entries.map(entry => entry.legacyOfficialEntry || parseLegacyOfficialExclusiveId(entry.id,pid) || entry.id);
          writeDraftPlace(file,pid,{...row,exclusiveEntryOrder:order});
          return entries;
        });
        if (moved) notify('refreshed');
        return clone(moved);
      }
      let moved;
      await store.update(draft => {
        writingTo(target);
        const entries = engine.placeExclusiveEntriesFor?.(pid,runtimeState(draft)) || [];
        moved = moveExclusiveEntries(entries,entryId,direction);
        if (!moved) return;
        const ordering = normalizePlaceExclusiveOrderMap(draft[PLACE_EXCLUSIVE_ORDER_KEY]);
        for (const oldId of prepareUserData?.storedPlaceIds?.(pid) || []) delete ordering[oldId];
        ordering[pid] = moved.map(stableExclusiveId);
        draft[PLACE_EXCLUSIVE_ORDER_KEY] = ordering;
      });
      if (moved) {
        refreshCaches();
        notify('refreshed');
      }
      return clone(moved);
    },
    async togglePlaceExclusive(pid, entryId, { writeTarget: suppliedWriteTarget } = {}) {
      const target = writingTo(suppliedWriteTarget);
      const list = target.type === 'work' ? workExclusiveEntries(await workshop.read(target.key),pid,await publicExclusiveEntries(pid))
        : engine.placeExclusiveEntriesFor?.(pid,runtimeState()) || [];
      if (!list.some(entry => entry.id === entryId)) throw new Error('当前写入目标没有这条专属词条，可先打开编辑页核对。');
      return runtime.savePlaceExclusiveEntries(pid,list.map(entry => entry.id === entryId ? {...entry,enabled:entry.enabled === false} : entry),{writeTarget:target});
    },
    async restoreWithdrawnExclusive(pid, entryId, { writeTarget: suppliedWriteTarget } = {}) {
      const target = writingTo(suppliedWriteTarget), inWork = target.type === 'work';
      const base = inWork ? await publicExclusiveEntries(pid) : engine.authorPlaceExclusiveEntriesFor?.(pid) || [];
      const author = base.find(item => item.id === entryId || stableExclusiveId(item) === entryId);
      if (!author) throw new Error('当前作者版本已移除此条');
      const current = inWork ? workExclusiveEntries(await workshop.read(target.key),pid,base) : engine.placeExclusiveEntriesFor(pid, runtimeState());
      await runtime.savePlaceExclusiveEntries(pid, [...current.filter(item => stableExclusiveId(item) !== stableExclusiveId(author)), author],{writeTarget:target});
      return true;
    },
    async openPlaceExclusiveEditor(entity, entryId = null, ownerDocument, {ask, onAfterSave, duplicateFromId, writeTarget: suppliedWriteTarget, draft} = {}) {
      const target = typeof entity === 'string' ? { id: entity, name: entity } : entity;
      const pid = String(target?.id || '').trim();
      if (!isPlaceEntityId(pid)) return false;
      const writeTarget = writingTo(suppliedWriteTarget), work = writeTarget.type === 'work';
      const authorList = draft ? [] : work ? await publicExclusiveEntries(pid) : engine.authorPlaceExclusiveEntriesFor?.(pid) || [];
      const currentList = draft ? draft.entries : work ? workExclusiveEntries(await workshop.read(writeTarget.key),pid,authorList)
        : engine.placeExclusiveEntriesFor?.(pid,runtimeState()) || [];
      if (entryId && !currentList.some(entry => entry.id === entryId)) throw new Error('当前作品草稿没有这条个人专属词条。');
      const doc = ownerDocument || globalThis.document?.querySelector('#living-japan-shell iframe:not([hidden])')?.contentDocument;
      const localCalendar=resolveWorldCalendar(engine.data,target);
      return openPlaceExclusiveModal({
        realmId:localCalendar.realmId,
        calendarFor:entry=>exclusiveCalendarSpec(engine.data,entry,localCalendar),
        doc,
        entity: target,
        entryId,
        duplicateFromId,
        ask,
        onAfterSave,
        existingEntries: currentList,
        authorEntries: work ? authorList.map(entry => {
          const current = currentList.find(row => stableExclusiveId(row) === stableExclusiveId(entry));
          return current ? {...entry,id:current.id,legacyOfficialEntry:current.legacyOfficialEntry} : entry;
        }) : authorList,
        publicEvents: Object.values(engine.data.materialLibrary?.fragments || {})
          .filter(f=>f.officialEventSourceId || !f.ownBody && engine.data.materialLibrary?.categories[f.categoryId]?.layer==='EV')
          .map(f=>({id:f.id,officialEventSourceId:f.officialEventSourceId,title:f.title,
            termNumber:materialNumber(engine.data.materialLibrary,f,'T'),shortNumber:materialNumber(engine.data.materialLibrary,f)})),
        draftHost: draft?.host,
        onSave: draft ? draft.apply : (list,item) => work ? saveWorkshopExclusive(pid,list,writingTo(writeTarget),item?.id)
          : runtime.savePlaceExclusiveEntries(pid,list,{writeTarget}),
      });
    },
    restorePlaceEdit: (id, fields) => savePlaceEdit(id, fields ? { restoreFields: fields } : { restoreAll: true }),
    deletePlaceEdit,
    isBooted: () => started,
    isMacroRegistered: () => Boolean(macroContext),
    getLastDiagnostics: () => clone(lastDiagnostics),
    directoryStoryState() {
      if (!directoryClock || directoryClock.settings !== settings) {
        const placeId = lastActualInjection?.diagnostics?.placeMatch?.directPlaceIds?.[0];
        directoryClock = {settings, state:calendarStoryState(readContext().chat || [],settings,placeId)};
      }
      return directoryClock.state;
    },
    getLastActualInjection: () => clone(lastActualInjection),
    getGuardKind: () => guardKind,
    refreshWorldbookGuard,
    hasDiagnosticDraft: () => Boolean(diagnosticDraft(settingsForScene(settings))),
    diagnosticPreviewChanged: () => !lastPreview || lastPreviewInput !== previewInputKey(settings),
    getLastPreview: () => clone(lastPreview),
    readDiagnosticRecord(kind, previousSnapshot) {
      const source = kind === 'preview' ? lastPreview : lastActualInjection;
      if (!source) return null;
      if (diagnosticSnapshotSources.get(previousSnapshot) === source) return previousSnapshot;
      const snapshot = clone(source);
      diagnosticSnapshotSources.set(snapshot, source);
      return snapshot;
    },
    readSettings: async () => { refreshCaches(); return clone(settings); },
    readTextOverrides: async () => { refreshCaches(); return clone(textOverrides); },
    readUIPreferences: async () => { refreshCaches(); return clone(uiPreferences); },
    saveSettings: (value, materialControls) => materialControls ? saveMaterialSwitches(value, materialControls) : saveField(engine.data.settingsKey, value, engine.normalizeSettings),
    saveTextOverrides: value => saveField(engine.data.textOverrideKey, value, engine.normalizeTextOverrides),
    saveUIPreferences: value => saveField(engine.data.uiPreferencesKey, value, engine.normalizeUIPreferences),
    async saveRegionGroup(options) {
      let result,links;
      await store.update(async draft=>{
        refreshCaches();
        // LJ-R72-SAVE-MEMBER: the picker runs in a separate frame. Resolve only newly selected, unloaded places here.
        const data=engine.data;
        if (prepareUserData?.resolve && Array.isArray(options.memberIds)) {
          const current=new Set(data.materialLibrary.regions[options.id]?.memberIds);
          for (const id of new Set(options.memberIds)) {
            if (typeof id!=='string' || !id || current.has(id) || regionMember(data,id).available) continue;
            const row=await prepareUserData.resolve(id);
            if (row?.id===id) rememberRegionMember(data,row);
          }
        }
        result=changeRegionGroup(data,draft.materialLibrary,options);
        const next=initialEngine.withUserData(runtimeState(draft));
        if (options.action==='delete') cleanupDeletedMaterialState(draft,data,next.data);
        links=await resolvePersonalVenues(draft.materialLibrary,false,next.data);
      });
      venueRows=links.venueLinkRows;
      await prepareUserData?.(store.read());
      refreshCaches(true);
      return result;
    },
    async saveMaterialLibrary(value) {
      const normalized = normalizeMaterialLibrary(value);
      const personal=store.read();
      const impact=prepareCalendarChange(engine.data,personal.materialLibrary,normalized,personal);
      if(impact.problems.length)throw Error(impact.problems.join('。'));
      const candidate = { ...personal, materialLibrary: normalized,
        ...(impact.placeExclusiveEntries && {placeExclusiveEntries:impact.placeExclusiveEntries}) };
      // LJ-MATERIAL-CONFIRMED-20261119: validate privately; publish catalog ownership only after confirmed readback.
      const projected=initialEngine.withUserData(candidate);
      const links=await resolvePersonalVenues(normalized,false,projected.data);
      await store.update(draft => {
        draft.materialLibrary = normalized;
        if(impact.placeExclusiveEntries)draft.placeExclusiveEntries=impact.placeExclusiveEntries;
      });
      venueRows=links.venueLinkRows;
      refreshCaches(Boolean(await prepareUserData?.(store.read())) || true);
      return clone(normalized);
    },
    async reorderMaterialSlices(categoryId,orderedSliceIds) {
      await store.update(draft=>{
        refreshCaches();
        stageSliceOrder(draft,engine.data,categoryId,orderedSliceIds);
      });
      await prepareUserData?.(store.read());
      refreshCaches(true);
    },
    async restoreMaterialSubject(options) {
      await store.update(draft=>{
        refreshCaches();
        const before=engine.data.materialLibrary;
        restoreSubject(draft,engine.data,options);
        removeUnusedDirectAreas(draft.materialLibrary);
        const after=initialEngine.withUserData(runtimeState(draft)).data;
        remapSubjectSwitches(draft,before,after.materialLibrary,options.fragmentIds?.length ? options.fragmentIds : Object.keys(before.fragments));
        cleanupDeletedMaterialState(draft,engine.data,after);
      });
      await prepareUserData?.(store.read());
      refreshCaches(true);
    },
    async saveEnvironmentEdit({layer,category,directRegion,fragments = [],bodies = [],restoreFragment,restoreParent=false,removedSliceIds=[],orderedSliceIds,subjectFragmentIds=removedSliceIds,
      enabled,baseEnabled,baseId,subjectFragmentId,controlGroupId,sliceEnabled={},calendarRealmId,dateBasisChanged=false,subjectRules,subjectRegionId}) {
      let links;
      await store.update(async draft => {
        refreshCaches();
        const live=engine.data.materialLibrary, raw=draft.materialLibrary;
        if (!['TN','EV'].includes(layer)) throw Error('请选择环境或活动通道');
        if(directRegion?.scopeKind==='direct' && (category?.authorRegionId===directRegion.id || fragments.some(f=>f.regionId===directRegion.id))){
          raw.regions[directRegion.id]={...raw.regions[directRegion.id],...directRegion};
        }
        const changedTree=category && (Object.hasOwn(category,'authorRegionId') || Object.hasOwn(category,'parentId'));
        if (category) {
          const current=live.categories[category.id], parent=category.parentId && live.categories[category.parentId];
          if ((current || category).layer!==layer || category.parentId && parent?.layer!==layer) throw Error('所属目录已经变更，请重新打开');
          const saved=raw.categories[category.id] || {};
          if (Object.keys(category).length>1) raw.categories[category.id]={...saved,...category};
          if (category.regionWakeModes) raw.categories[category.id].regionWakeModes={...saved.regionWakeModes,...category.regionWakeModes};
          if (removedSliceIds.length) removeMaterialSlices(draft,engine.data,raw.categories[category.id] ||= {id:category.id},removedSliceIds);
          if (Object.hasOwn(category,'eventLeadDays')) {
            const origin=engine.data.sharedMaterials?.categories?.[category.id] || engine.data.boardMaterials?.categories?.[category.id];
            const overlay=raw.categories[category.id];
            if (category.eventLeadDays===(origin?.eventLeadDays ?? null)) delete overlay.eventLeadDays;
            if (!restoreParent && Object.keys(overlay).every(key=>key==='id')) delete raw.categories[category.id];
          }
          if (restoreParent) {
            const overlay=raw.categories[category.id];
            delete overlay.parentId;
            if (!overlay.name && !overlay.layer) delete overlay.environmentKind;
            if (Object.keys(overlay).every(key=>key==='id')) delete raw.categories[category.id];
          }
        }
        if (restoreFragment) {
          const liveRow=live.fragments[restoreFragment];
          if (!(liveRow?.builtin || engine.data.boardMaterials?.fragments?.[restoreFragment] || engine.data.sharedMaterials?.fragments?.[restoreFragment])) throw Error('找不到此片段的来源');
          const saved=raw.fragments[restoreFragment];
          if (saved) {
            for (const key of ['title','sliceLabel','headingMode','displayTitle','conditions','sliceConditionsOnly','separateConditionKeys','calendar','clearCalendar','eventPreview','dateTrigger','clearPending','realmId','subjectConditions','subjectCalendar','venueTypeIds','transitionMinutes','eventLeadDays','keywordGate','keywordSliceIds']) delete saved[key];
            if (Object.keys(saved).every(key=>['id','categoryId'].includes(key))) delete raw.fragments[restoreFragment];
          }
        }
        // A published leaf keeps its number. Only a shared directory may need an independent subject when it moves.
        const original=subjectFragmentIds.map(id=>live.fragments[id]).find(Boolean);
        const creating=!original && baseId && !live.fragments[baseId];
        const moving=original && fragments.some(row=>row.regionId && row.regionId!==original.regionId ||
          row.subjectName && row.subjectName!==original.subjectName);
        const publishedLeaf=original && original.materialTargetId===original.categoryId &&
          !isEnvironmentDirectory(live,original.categoryId) &&
          !Object.values(live.fragments).some(f=>f.categoryId===original.categoryId && !subjectFragmentIds.includes(f.id));
        if ((creating || moving) && !publishedLeaf && !original?.subjectId && !isOfficialTerm(layer,original?.categoryId)) {
          const subjectId=nextPersonalNumber(raw,layer,'T');
          const patches=new Map(fragments.map(row=>[row.id,{...row,subjectId}]));
          for (const id of subjectFragmentIds) {
            if (!removedSliceIds.includes(id) && !patches.has(id) && live.fragments[id])
              patches.set(id,{id,categoryId:live.fragments[id].categoryId,subjectId});
          }
          fragments=[...patches.values()];
        }
        recordPersonalNumbers(raw,live,layer,category,fragments);
        const sourceId=category && subjectSourceId(engine.data,category.id,subjectFragmentIds);
        for (const row of fragments) {
          const parent=row.categoryId===category?.id ? category : live.categories[row.categoryId];
          if ((parent?.layer || live.categories[row.categoryId]?.layer)!==layer) throw Error('所属词条已经变更，请重新打开');
          const saved={...raw.fragments[row.id],...row};
          const source=live.fragments[row.id];
          if(row.conditions && source?.builtin && live.categories[row.categoryId]?.subjectPreset){
            saved.sliceConditionsOnly=true;
            if(source.separateConditionKeys)saved.separateConditionKeys=source.separateConditionKeys;
            else delete saved.separateConditionKeys;
          }
          if (!source && sourceId && row.categoryId===category.id) saved.subjectSourceId=sourceId;
          if (!source || dateBasisChanged || row.regionId && row.regionId!==source.regionId || row.conditions || row.calendar || row.clearCalendar || row.subjectConditions || row.subjectCalendar) {
            if (saved.inheritRegion) saved.regionId=row.regionId || source?.regionId;
            rememberEnvironmentRealm(raw,engine.data,saved,source,live.categories[row.categoryId] || category,calendarRealmId);
          }
          if (saved.inheritRegion) saved.regionId='@any';
          raw.fragments[row.id]=saved;
          if(row.clearCalendar) delete raw.fragments[row.id].calendar;
          else if(row.calendar) delete raw.fragments[row.id].clearCalendar;
          if(row.clearPending) delete raw.fragments[row.id].pendingCondition;
          if (Object.hasOwn(row,'eventLeadDays')) {
            const origin=engine.data.sharedMaterials?.fragments?.[row.id] || engine.data.boardMaterials?.fragments?.[row.id];
            const fixed=origin?.eventLeadDays!==undefined ? origin.eventLeadDays : (saved.calendar ?? origin?.calendar)?.leadDays;
            if (row.eventLeadDays===(fixed ?? null)) delete saved.eventLeadDays;
            if (origin && Object.keys(saved).every(key=>key==='id' || key==='categoryId')) delete raw.fragments[row.id];
          }
          if (Object.hasOwn(row,'subjectParentId')) saveSubjectParent(raw,row,row.subjectParentId);
        }
        if(subjectRules && (Object.keys(subjectRules).length || moving && raw.categories[category.id]?.subjectRules)){
          saveSubjectRules(raw,engine.data,live.categories[category.id] || category,original,raw.fragments[subjectFragmentId],
            subjectFragmentIds,subjectRules,subjectRegionId,calendarRealmId);
        }
        removeUnusedDirectAreas(raw);
        if (orderedSliceIds?.length) stageSliceOrder(draft,engine.data,category.id,orderedSliceIds);
        const next=initialEngine.withUserData(runtimeState(draft));
        links=await resolvePersonalVenues(raw,false,next.data);
        remapSubjectSwitches(draft,live,next.data.materialLibrary,changedTree ? Object.keys(live.fragments) : fragments.map(row=>row.id));
        if (changedTree || moving || removedSliceIds.length) cleanupDeletedMaterialState(draft,engine.data,next.data);
        if (typeof enabled==='boolean' || typeof baseEnabled==='boolean' || Object.keys(sliceEnabled).length) {
          const library=next.data.materialLibrary, settings=draft.livingJapanSettings ||= {};
          const target=id=>{
            const row=library.fragments[id];
            if (!row || row.categoryId!==category.id) throw Error('所属词条已经变更，请重新打开');
            return row;
          };
          if (typeof enabled==='boolean') {
            const id=subjectFragmentId || baseId || orderedSliceIds?.[0];
            const key=id ? environmentSubjectControlId(library.categories[category.id],target(id)) :
              controlGroupId || materialGroupId(category.id);
            (settings.groups ||= {})[key]=enabled;
          }
          if (baseId && typeof baseEnabled==='boolean') (settings.packages ||= {})[materialPackageId(target(baseId).id)]=baseEnabled;
          for (const [id,on] of Object.entries(sliceEnabled)) {
            if (typeof on==='boolean') (settings.packages ||= {})[materialPackageId(target(id).id)]=on;
          }
        }
        writeMaterialBodies(next,draft,new Map(bodies));
      });
      venueRows=links.venueLinkRows;
      await prepareUserData?.(store.read());
      refreshCaches(true);
    },
    async readSpatialSubject(id) {
      refreshCaches();
      await ensureBodies(spatialSubjectRows(engine.data,id).map(row=>materialPackageId(row.id)));
      return readSpatialDraft(engine,id,textOverrides,settings);
    },
    async saveSpatialSubject(input,original) {
      if (input.id && !original) original=await runtime.readSpatialSubject(input.id);
      if (original && original.id!==input.id) throw Error('编辑前后的空间分类编号不相符');
      let saved;
      await store.update(draft => {
        refreshCaches();
        const {bodies,...row}=stageSpatialSubject(draft,engine.data,input,original);
        recordPersonalNumbers(draft.materialLibrary,engine.data.materialLibrary,row.layer,row,
          Object.values(draft.materialLibrary.fragments).filter(f=>f.categoryId===row.id));
        const updated=initialEngine.withUserData(runtimeState(draft));
        if (original) cleanupDeletedMaterialState(draft,engine.data,updated.data);
        writeMaterialBodies(updated,draft,bodies);
        saved=row;
      });
      await prepareUserData?.(store.read());
      refreshCaches(true);
      return saved;
    },
    createSpatialCategory({layer,parentId=null,name,badgeText}) {
      return runtime.saveSpatialSubject({layer,parentId,name,badgeText,nodeRole:'place_type',kind:'leaf'});
    },
    // LJ-R28-MATERIAL-DELETE: commit the library and only its owned draft slots in one verified write.
    async deletePersonalMaterials({categoryIds = [], fragmentIds = [],moveTo}) {
      await store.update(draft => {
        const library = draft.materialLibrary, categories = new Set(categoryIds), fragments = new Set(fragmentIds);
        if (moveTo!==undefined) transferDirectoryChildren(engine.data,library,categoryIds[0],moveTo);
        for (const entry of Object.values(library.fragments)) {
          if (categories.has(entry.categoryId)) fragments.add(entry.id);
        }
        const targets=new Set([...categories,...fragments]);
        for (const id of fragments) {
          const subject=library.fragments[id]?.subjectId;
          if (subject && !Object.values(engine.data.materialLibrary.fragments).some(row=>row.subjectId===subject && !fragments.has(row.id))) targets.add(subject);
        }
        clearRemovedPlaceTypes(draft, new Set(categoryIds.filter(id=>['IN','EX'].includes(library.categories[id]?.layer))));
        for (const id of categories) delete library.categories[id];
        for (const id of fragments) delete library.fragments[id];
        removeUnusedDirectAreas(library);
        removeMaterialBindings(draft,targets);

        const packages = new Set([...fragments].map(materialPackageId));
        const ownPrefixes = [...categories].map(id => materialPackageId(materialOwnFragmentId(id)));
        const overrides = draft[engine.data.textOverrideKey];
        for (const slots of [overrides.records, overrides.orphans]) {
          for (const [key, record] of Object.entries(slots)) {
            const packageId = record.packageId || key.slice(key.lastIndexOf('/') + 1);
            if (packages.has(packageId) || ownPrefixes.some(prefix => packageId.startsWith(prefix))) delete slots[key];
          }
        }
        const updated=initialEngine.withUserData(runtimeState(draft));
        if (moveTo!==undefined)
          remapSubjectSwitches(draft,engine.data.materialLibrary,updated.data.materialLibrary,Object.keys(engine.data.materialLibrary.fragments));
        cleanupDeletedMaterialState(draft,engine.data,updated.data);
      });
      await prepareUserData?.(store.read());
      refreshCaches(true);
    },
    async saveTextOverride(packageId, calendarSegmentId, body, {writeTarget} = {}) {
      const variant = engine.editableVariantsForPackage(packageId).find(item => (item.calendarSegmentId || null) === (calendarSegmentId || null));
      if (!variant) throw new Error('找不到当前资料包正文分支');
      const clearFragment = engine.data.packages.some(item => item.id === packageId && item.materialFragmentId) && typeof body === 'string' && !body.trim();
      const target=placeBodyTarget(engine.data,packageId,calendarSegmentId), candidate=store.read();
      if (target && writingTo(writeTarget).type === 'work') {
        if (target.branch !== 'main') throw new Error('作品草稿箱仅接收常驻正文，请切回个人存档编辑这一分支。');
        await saveWorkshopPlace(target.id,{bodies:{main:body}},currentTarget());
        return clone(textOverrides);
      }
      const item=engine.data.packages.find(row=>row.id===packageId);
      if (item?.placeId && !item.materialFragmentId && !item.materialAnchor) await textPlaceSnapshot(candidate,item.placeId);
      await store.update(draft => {
        if(item?.placeId&&candidate.personalPlaces?.[item.placeId]){draft.personalPlaces||={};draft.personalPlaces[item.placeId]=candidate.personalPlaces[item.placeId];}
        if (target) {
          saveBodyBranch(draft,target,{...placeBodyRecord(engine.data,variant,body,engine.createOverrideRecord(variant,body)),placeId:target.id});
          delete draft.livingJapanTextOverrides.records[variant.slotKey];delete draft.livingJapanTextOverrides.orphans[variant.slotKey];return;
        }
        const next = engine.normalizeTextOverrides(draft[engine.data.textOverrideKey]);
        if (clearFragment) delete next.records[variant.slotKey];
        else next.records[variant.slotKey] = {...engine.createOverrideRecord(variant, body),...(!item?.materialFragmentId&&!item?.materialAnchor&&isPlaceEntityId(item?.placeId)?{placeId:item.placeId}:{})};
        delete next.orphans[variant.slotKey];
        draft[engine.data.textOverrideKey] = stripProjectedPlaceRecords(engine.data,draft,next);
      });
      refreshCaches(Boolean(await prepareUserData?.(store.read())) || true); return clone(textOverrides);
    },
    async removeTextOverride(packageId, calendarSegmentId, {writeTarget} = {}) {
      const variant = engine.editableVariantsForPackage(packageId).find(item => (item.calendarSegmentId || null) === (calendarSegmentId || null));
      if (!variant) throw new Error('找不到当前资料包正文分支');
      const target=placeBodyTarget(engine.data,packageId,calendarSegmentId);
      if (target && writingTo(writeTarget).type === 'work') {
        if (target.branch !== 'main') throw new Error('作品草稿箱仅接收常驻正文，请切回个人存档编辑这一分支。');
        await saveWorkshopPlace(target.id,{restoreBodies:['main']},currentTarget());
        return clone(textOverrides);
      }
      await store.update(draft=>{
        const next=clone(draft[engine.data.textOverrideKey]);
        delete next.records[variant.slotKey];
        delete next.orphans[variant.slotKey];
        draft[engine.data.textOverrideKey]=stripProjectedPlaceRecords(engine.data,draft,next);
        if (target) saveBodyBranch(draft,target);
        prunePersonalPlaces(draft,target ? new Set(storedPlaceIds(target.id)) : undefined);
      });
      refreshCaches(Boolean(await prepareUserData?.(store.read())) || true); return clone(textOverrides);
    },
    exportTextOverrides: () => engine.serializeTextOverrides(textOverrides),
    async importTextOverrides(value) {
      const parsed = engine.parseTextOverrideImport(migrateLegacyTextFile(value, {japan:!engine.data.isolatedBoardRuntime}), textOverrides);
      parsed.store = await saveField(engine.data.textOverrideKey, parsed.store, engine.normalizeTextOverrides);
      return clone(parsed);
    }
  };
  refreshCaches();
  return { get runtime() { return runtime; }, get engine() { return engine; }, start, stop, ensureBodies, ensureSummaries, prepareCalendarLocation,
    async replaceContent(nextEngine, nextPrepare, nextTexts, preview) {
      initialEngine = nextEngine;
      prepareUserData = nextPrepare;
      textResources = nextTexts;
      usingDraftPreviews = preview;
      venueRows=undefined;
      previewSerial++;
      fixedPeers = {}; previewPeers = {};
      refreshCaches(true);
      await reconcilePersonalVenues(true);
      notify('refreshed');
    },
    async refresh(force = false) {
      const changed = await prepareUserData?.(store.read());
      refreshCaches(force || Boolean(changed));
      await reconcilePersonalVenues(force || Boolean(changed));
      notify('refreshed');
      return engine;
    }, preview: previewCurrent };
}
