import { ANCHOR_PROFILE_FIELDS } from './cast-anchor-task-prompts.js';
import { selectedStageTree } from './cast-anchor-stage-priority.js';
import { anchorPlaceHint } from './cast-anchor-place-hints.js';
import { buildTaskMessages } from './sub-api-preset-frame.js';
export { STEPPED_CANDIDATES_PROPOSE_PROMPT } from './task-system-prompts.js';
// Stepped candidate proposals, selected anchors and per-character merge.
import { educationAndWorkAnchors, isContainerCardName } from './cast-character-reader.js';
import { isSubApiContextLimitError, sendSubApiRequest } from './sub-api-client.js';
import { cleanName, foldKey, buildStandardAnchorPath, promoteHomeAnchorEntity } from './cast-anchor-spatial-catalog.js';
import { sanitizePlainNote } from './cast-anchor-worldbook.js';
import { buildHybridAreaDrilldownDirectory } from './cast-anchor-region-directory.js';
import { anchorReplySection, splitStructuredCharacterBlocks } from './cast-anchor-area-suggestion.js';
import { parseAnchorSlotLine, inferWorkOrSchoolKind } from './cast-anchor-slot.js';

export async function parseProposedCandidatesResponse(rawText, validNodeMap = new Map(), {
  catalog = null,
  data = {},
  targetProfiles = [],
  legacyAreaCodes,
} = {}) {
  const {text, compact} = anchorReplySection(rawText,'CAST_PLACE_CANDIDATES');
  let charLineBlocks = splitStructuredCharacterBlocks(text);
  // LJ-4.4-SINGLE-CANDIDATE: a retry for one selected person can identify one unnamed four-slot reply.
  const singleTarget = !compact && !charLineBlocks.length && targetProfiles?.length === 1 ? targetProfiles[0] : null;
  if (singleTarget?.name) {
    charLineBlocks = splitStructuredCharacterBlocks(text,{keepUnnamed:true});
    if (charLineBlocks.length !== 1) return [];
  }
  const profileByKey = new Map((targetProfiles || []).map(c => [foldKey(c.name) || c.name, c]));

  // Historic replies may pad a number differently or use the old B series for living areas.
  function listedCode(index, code) {
    if (index.has(code)) return code;
    const prefix = code[0], digits = code.slice(1).replace(/^0+(?=\d)/u,'');
    for (const width of [1,2,3]) {
      const variant = prefix + digits.padStart(width,'0');
      if (index.has(variant)) return variant;
    }
  }

  async function resolveCandidateLine(rawValue, { isHome = false } = {}) {
    const slot = parseAnchorSlotLine(rawValue, compact ? Infinity : undefined);
    if (!slot || (compact && !(isHome ? /^[SP]/u : /^P/u).test(slot.code))) return null;
    let code = listedCode(validNodeMap,slot.code);
    if (!code && slot.code.startsWith('B')) {
      code = legacyAreaCodes ? legacyAreaCodes.get(listedCode(legacyAreaCodes,slot.code))
        : listedCode(validNodeMap,'S'+slot.code.slice(1));
    }
    const node = validNodeMap.get(code);
    if (!node?.entity) return null;

    let finalEntity = node.entity;
    let promotedFrom = '';
    if (isHome && !compact) {
      const promoted = await promoteHomeAnchorEntity(node.entity, {
        catalog,
        parentSubzone: node.parentSubzone,
        data,
      });
      finalEntity = promoted.entity || node.entity;
      if (promoted.promoted) promotedFrom = promoted.promotedFrom;
    }

    const path = (finalEntity === node.entity && node.standardPath)
      ? node.standardPath
      : await buildStandardAnchorPath(finalEntity, { catalog, data, parentSubzone: node.parentSubzone });
    if (!path) return null;

    let rawNote = String(slot.note || '').trim();
    let storyName = String(slot.storyName || '').trim();
    if (!storyName) {
      const storyMatch = /^(?:故事(?:内)?称呼|故事名)\s*[=:：]\s*([^|｜，,]+?)(?:\s*[|｜，,]\s*(.*))?$/u.exec(rawNote);
      if (storyMatch) {
        storyName = sanitizePlainNote(storyMatch[1] || '', 24);
        rawNote = String(storyMatch[2] || '').trim();
      }
    }

    return {
      code,
      entityId: finalEntity.id || '',
      placeName: cleanName(finalEntity),
      placeHint: anchorPlaceHint(finalEntity, data),
      path,
      ...(storyName ? { storyName } : {}),
      note: sanitizePlainNote(rawNote, compact ? Infinity : 22),
      ...(promotedFrom ? { promotedFrom } : {}),
    };
  }

  function dedupCandidates(list) {
    const out = [];
    const seen = new Set();
    for (const item of list) {
      if (!item?.path) continue;
      const k = foldKey(item.path) || item.path;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(item);
    }
    return out;
  }

  const results = [];
  const seenResultKeys = new Set();
  for (const lines of charLineBlocks) {
    let name = '';
    let unknownField = false;
    let aliases = [];
    let rawWorkKind = '';
    const rawHomes = [];
    const rawSchools = [], rawLegacy = [], rawWorks = [];
    const rawHangouts = [];

    for (const line of lines) {
      const mName = /^角色(?:全名)?\s*[:：]\s*(.+)$/u.exec(line);
      if (mName) { name = mName[1].trim(); continue; }
      const mAlias = /^(?:常用简称|故事简称|简称)\s*[:：]\s*(.+)$/u.exec(line);
      if (mAlias) {
        const rawA = mAlias[1].trim();
        if (rawA && !/^无$/u.test(rawA)) {
          aliases = rawA.split(/[,，、/／;；]+/u).map(s => s.trim()).filter(Boolean);
        }
        continue;
      }
      const mKind = /^(?:单位类型|学校或工作类型)\s*[:：]\s*(.+)$/u.exec(line);
      if (mKind) { rawWorkKind = mKind[1].trim(); continue; }
      const mHome = /^住处(?:候选\s*\d*)?\s*[:：]\s*(.+)$/u.exec(line);
      if (mHome) { rawHomes.push(mHome[1].trim()); continue; }
      const mSchool = /^学校(?:候选\s*\d*)?\s*[:：]\s*(.+)$/u.exec(line);
      if (mSchool) { rawSchools.push(mSchool[1].trim()); continue; }
      const mWork = /^(?:工作(?:[／/]兼职)?|兼职)(?:候选\s*\d*)?\s*[:：]\s*(.+)$/u.exec(line);
      if (mWork) { rawWorks.push(mWork[1].trim()); continue; }
      const legacy = /^学校或工作(?:候选\s*\d*)?\s*[:：]\s*(.+)$/u.exec(line);
      if (legacy) { rawLegacy.push(legacy[1].trim()); continue; }
      const mHang = /^常去(?:处|据点)?(?:候选\s*\d*|\s*\d+)?\s*[:：]\s*(.+)$/u.exec(line);
      if (mHang) { rawHangouts.push(mHang[1].trim()); continue; }
      // A returned bare target name can be followed by the model's closing note.
      if (singleTarget && lines[0] === singleTarget.name &&
          (line === singleTarget.name || (line === lines.at(-1) && /^备注\s*[:：]/u.test(line)))) continue;
      unknownField = true;
    }

    if (singleTarget) {
      const labels = lines.map(line=>line.split(/[:：]/u,1)[0].replace(/\s+/gu,''));
      const fullSlots = rawHomes.length && rawSchools.length && rawWorks.length && rawHangouts.length;
      const knownAliases = [singleTarget.name,...(singleTarget.aliases || [])];
      if (!fullSlots || unknownField || new Set(labels).size !== labels.length ||
          aliases.some(alias=>!knownAliases.includes(alias))) continue;
      name = singleTarget.name;
    }
    if (!name || isContainerCardName(name)) continue;
    const prof = profileByKey.get(foldKey(name) || name);

    const homeCandidates = dedupCandidates(
      (await Promise.all(rawHomes.map(r => resolveCandidateLine(r, { isHome: true })))).filter(Boolean)
    );
    const schoolCandidates = dedupCandidates((await Promise.all(rawSchools.map(r => resolveCandidateLine(r)))).filter(Boolean));
    const workCandidates = dedupCandidates((await Promise.all(rawWorks.map(r => resolveCandidateLine(r)))).filter(Boolean));
    for (const line of rawLegacy) {
      const pick = await resolveCandidateLine(line);
      if (!pick || rawWorkKind === '无') continue;
      const entity = validNodeMap.get(pick.code)?.entity;
      let kind = rawWorkKind;
      if (!kind && compact) {
        const role = pick.note;
        if (/打工|兼职|上班|任教|值班|店员|学徒|工读|教师|老师|教职|教授|讲师|职员|校医|保安/u.test(role)) kind = '工作';
        else if (/就读|在读|入学|就学|学生|上学|年级|班级|高[一二三]|初[一二三]/u.test(role)) kind = '学校';
      }
      kind ||= inferWorkOrSchoolKind(entity, pick.note, compact ? '' : prof?.profile || '');
      const list = kind === '学校' ? schoolCandidates : workCandidates;
      if (!list.some(item=>item.path===pick.path)) list.push(pick);
    }
    const hangoutCandidates = dedupCandidates(
      (await Promise.all(rawHangouts.map(r => resolveCandidateLine(r, { isHome: false })))).filter(Boolean)
    );
    if ((singleTarget || compact) && ![homeCandidates,schoolCandidates,workCandidates,hangoutCandidates].some(list=>list.length)) continue;
    const resolvedName = prof?.name || name;
    const dedupCharKey = foldKey(resolvedName) || resolvedName;
    // Skip truncated tail stubs that have a character header line but no candidate lines
    if (!rawHomes.length && !rawSchools.length && !rawWorks.length && !rawLegacy.length && !rawHangouts.length) continue;
    if (seenResultKeys.has(dedupCharKey)) continue;
    seenResultKeys.add(dedupCharKey);

    const finalAliases = aliases.length
      ? aliases.filter(a => a !== resolvedName)
      : (Array.isArray(prof?.aliases) ? [...prof.aliases] : []);

    results.push({
      name: resolvedName,
      ...(finalAliases.length ? { aliases: finalAliases } : {}),
      ...(prof?.isPlayerPersona ? { isPlayerPersona: true } : {}),
      profile: prof?.profile || '',
      schoolCandidates, selectedSchoolIdx: schoolCandidates.length ? 0 : -1,
      homeCandidates,
      selectedHomeIdx: homeCandidates.length ? 0 : -1,
      workCandidates,
      selectedWorkIdx: workCandidates.length ? 0 : -1,
      hangoutCandidates,
      selectedHangoutIndices: hangoutCandidates.length >= 2 ? [0, 1] : (hangoutCandidates.length === 1 ? [0] : []),
    });
  }

  return results;
}

const areaSlots = [['home','住处'],['school','学校'],['work','工作／兼职'],['leisure','休闲']];

// LJ-4.2-CONFIRMED-PROFILES: the confirmed choices and their reasons travel with each character.
function confirmedCharacterMaterial(character, areaByKey) {
  const aliases = Array.isArray(character.aliases) ? character.aliases.join('、') : character.aliases;
  const rows = ['- '+character.name+(aliases ? '（简称：'+aliases+'）' : '')];
  const fields = ANCHOR_PROFILE_FIELDS.filter(([key]) => character[key]?.trim());
  const hints = fields.map(([key]) => character[key]);
  for (const [key,label] of fields) rows.push(label+'：'+character[key]);
  const profile = character.profile?.trim();
  if (profile && !fields.some(([key]) => character[key].trim() === profile)) {
    rows.push((fields.length ? '补充画像（以已确认分项为准）：' : '画像：')+profile);
    hints.push(profile);
  }
  if (Array.isArray(character.sharedAreaKeys)) {
    const picked = character.sharedAreaKeys.map(key=>areaByKey.get(key)?.label).filter(Boolean);
    if (picked.length) rows.push('活动片区：'+picked.join('、'));
    const reason = String(character.areaReason ?? character.recommendations?.[0]?.reason ?? '').trim();
    if (reason) {
      rows.push('落位理由：'+reason);
      hints.push(reason);
    }
    if (character.preference) hints.push(character.preference);
    return {text:rows.join('\n'), hints};
  }
  let hasSlots = false;
  for (const [key,label] of areaSlots) {
    const selected = character[key+'AreaKeys'];
    if (!Array.isArray(selected)) continue;
    hasSlots = true;
    const recommendations = character[key+'Recommendations'] ?? character.recommendations ?? [];
    const places = [];
    for (const areaKey of new Set(selected)) {
      const area = areaByKey.get(areaKey);
      if (!area) continue;
      const rec = recommendations.find(item=>item.areaKey===areaKey);
      const name = [area.code || rec?.code,area.label || rec?.label].filter(Boolean).join(' ');
      if (name) places.push(name+(rec?.reason ? '（'+rec.reason+'）' : ''));
      if (rec?.reason) hints.push(rec.reason);
    }
    rows.push(label+'片区：'+(places.join('、') || '无'));
  }
  if (!hasSlots && character.boundAreaLabels?.length) rows.push('指定下钻大生活带：'+character.boundAreaLabels.join('、'));
  if (character.preference) hints.push(character.preference);
  return {text:rows.join('\n'), hints};
}

export async function prepareCandidateBatch({
  catalog, data = {}, settings, targetCharacters: batchChars = [], stageTone = '', selectedAreas,
  userFeedback = '', maxTokenBudget,
}) {
  const areaByKey = new Map(selectedAreas.map(a => [a.areaKey, a]));
  const batchAreaKeySet = new Set();
  for (const c of batchChars) {
    const selected = c.boundAreaKeys ?? c.sharedAreaKeys;
    if (Array.isArray(selected)) {
      for (const ak of selected) {
        if (areaByKey.has(ak)) batchAreaKeySet.add(ak);
      }
    }
  }
  const batchAreas = batchAreaKeySet.size > 0
    ? [...batchAreaKeySet].map(k => areaByKey.get(k)).filter(Boolean)
    : selectedAreas;

  const profiles = batchChars.map(character => confirmedCharacterMaterial(character,areaByKey));
  const profileLines = profiles.map(profile => profile.text).join('\n');
  const requirements = batchChars.filter(c=>c.preference?.trim()).map(c=>c.name + '：' + c.preference);
  const override = [...requirements,userFeedback].filter(Boolean).join('\n');
  const drilldown = await buildHybridAreaDrilldownDirectory(catalog,batchAreas,{
    data, maxTokenBudget,
    hintText:[...profiles.flatMap(profile => profile.hints),userFeedback].filter(Boolean).join('\n'),
  });
  const messages = buildTaskMessages({
    settings,taskKey:'castPlaces',
    slots:{world_lore:stageTone, character_profiles:profileLines,
      fictional_stage:selectedStageTree(batchAreas), place_catalog:drilldown.text,
      user_override:override},
    command:'请为本批角色挑选据点候选：'+batchChars.map(character=>character.name).join('、')+'。',
  });
  return {batchAreas,drilldown,messages};
}

export async function proposeCharacterAnchorCandidates({
  context = null,
  catalog,
  data = {},
  settings = null,
  subApiConfig = {},
  apiKey = undefined,
  readBatchApi = () => ({config:subApiConfig, apiKey}),
  prepareBatch = prepareCandidateBatch,
  targetCharacters = [],
  stageTone = '',
  selectedAreas = [],
  userFeedback = '',
  maxTokenBudget,
  fetcher = globalThis.fetch,
  customSender = null,
  signal = null,
  onProgress = null,
} = {}) {
  if (!selectedAreas.length) {
    throw new Error('请先勾选至少 1 个要下钻的大生活带。');
  }

  const allTargets = Array.isArray(targetCharacters) ? targetCharacters : [];
  const batches = [allTargets];
  const combinedCandidates = [];
  const seenCharFold = new Set();
  const rawReplies = [];
  const reasoningReplies = [];
  let totalAreaSet = new Set();
  let totalSubzones = 0;
  let maxEstTokens = 0;
  let anyTruncated = false;
  let lastBatchError = null;

  for (let bIdx = 0; bIdx < batches.length; bIdx += 1) {
    if (signal?.aborted) break;
    const batchChars = batches[bIdx];

    const {batchAreas, drilldown, messages} = await prepareBatch({
      catalog, data, settings, targetCharacters:batchChars, stageTone, selectedAreas, userFeedback, maxTokenBudget,
    });
    for (const a of batchAreas) totalAreaSet.add(a.areaKey || a.label);
    totalSubzones += drilldown.stats?.subzoneCount || 0;
    maxEstTokens = Math.max(maxEstTokens, drilldown.stats?.estTokens || 0);

    const batchPrefixLabel = batches.length > 1
      ? `（第 ${bIdx + 1}/${batches.length} 组：${batchChars.map(c => c.name).join('、')}）`
      : '';

    let api;
    try {
      api = readBatchApi();
    } catch (error) {
      lastBatchError = error;
      anyTruncated = true;
      break;
    }
    try {
      const reply = await sendSubApiRequest({
        context,
        ...api,
        messages,
        requireEndMarker: false,
        onProgress: typeof onProgress === 'function'
          ? prog => onProgress({
              ...prog,
              batchLabel: batchPrefixLabel,
              reasoningText: [...reasoningReplies, prog.reasoningText ? `${batchPrefixLabel}\n${prog.reasoningText}` : ''].filter(Boolean).join('\n\n---\n\n'),
              partialText: [...rawReplies, prog.partialText ? `${batchPrefixLabel}\n${prog.partialText}` : ''].filter(Boolean).join('\n\n'),
            })
          : null,
        fetcher,
        customSender,
        signal,
      });

      if (reply.reasoningText) {
        reasoningReplies.push(batchPrefixLabel ? `${batchPrefixLabel}\n${reply.reasoningText}` : reply.reasoningText);
      }
      if (reply.rawText || reply.text) {
        rawReplies.push(batchPrefixLabel ? `${batchPrefixLabel}\n${reply.rawText || reply.text}` : (reply.rawText || reply.text));
      }
      if (!anchorReplySection(reply.text,'CAST_PLACE_CANDIDATES').closed) {
        anyTruncated = true;
      }

      const parsedBatch = await parseProposedCandidatesResponse(reply.text, drilldown.nodeByCode, {
        catalog,
        data,
        targetProfiles: batchChars.length ? batchChars : allTargets,
        legacyAreaCodes: drilldown.legacyAreaCodes,
      });
      const batchAllow = batchChars.length
        ? new Set(batchChars.map(c => foldKey(c.name) || c.name))
        : null;
      for (const item of parsedBatch) {
        const fk = foldKey(item.name) || item.name;
        if (batchAllow && !batchAllow.has(fk)) continue;
        if (seenCharFold.has(fk)) continue;
        seenCharFold.add(fk);
        combinedCandidates.push(item);
      }
    } catch (batchErr) {
      if (batchErr?.name === 'AbortError' || signal?.aborted) throw batchErr;
      if (batchChars.length > 1 && isSubApiContextLimitError(batchErr) && !batchErr.partialText && !batchErr.rawText) {
        const middle = Math.ceil(batchChars.length / 2);
        batches.splice(bIdx,1,batchChars.slice(0,middle),batchChars.slice(middle));
        bIdx--;
        continue;
      }
      lastBatchError = batchErr;
      anyTruncated = true;
      if (batchErr?.reasoningText) {
        reasoningReplies.push(batchPrefixLabel ? `${batchPrefixLabel}\n${batchErr.reasoningText}` : batchErr.reasoningText);
      }
      if (batchErr?.rawText || batchErr?.partialText) {
        const partial = batchErr.rawText || batchErr.partialText;
        rawReplies.push(batchPrefixLabel ? `${batchPrefixLabel}\n${partial}` : partial);
        // Salvage any valid characters emitted before the error/truncation!
        const salvaged = await parseProposedCandidatesResponse(batchErr.partialText || partial, drilldown.nodeByCode, {
          catalog,
          data,
          targetProfiles: batchChars.length ? batchChars : allTargets,
          legacyAreaCodes: drilldown.legacyAreaCodes,
        });
        const batchAllow = batchChars.length
          ? new Set(batchChars.map(c => foldKey(c.name) || c.name))
          : null;
        for (const item of salvaged) {
          const fk = foldKey(item.name) || item.name;
          if (batchAllow && !batchAllow.has(fk)) continue;
          if (seenCharFold.has(fk)) continue;
          seenCharFold.add(fk);
          combinedCandidates.push(item);
        }
      }
    }
  }

  const missingCharacterNames = allTargets
    .map(c => c.name)
    .filter(n => n && !seenCharFold.has(foldKey(n) || n));

  if (!combinedCandidates.length) {
    const baseMsg = lastBatchError?.message || '副接口未返回有效的候选据点，可展开查看模型思考与原始回复后点「原地重试」。';
    const err = new Error(baseMsg);
    err.code = lastBatchError?.code;
    err.reasoningText = reasoningReplies.join('\n\n---\n\n');
    err.rawText = rawReplies.join('\n\n---\n\n');
    err.partialText = err.rawText;
    throw err;
  }

  return {
    candidateSets: combinedCandidates,
    missingCharacterNames,
    truncated: anyTruncated || missingCharacterNames.length > 0,
    lastErrorMessage: lastBatchError?.message || '',
    lastErrorCode: lastBatchError?.code,
    reasoningText: reasoningReplies.join('\n\n---\n\n'),
    rawText: rawReplies.join('\n\n---\n\n'),
    directoryStats: {
      areaCount: totalAreaSet.size || selectedAreas.length,
      subzoneCount: totalSubzones,
      estTokens: maxEstTokens,
    },
  };
}

export function materializeCandidateSelection(candRecord) {
  if (!candRecord || !String(candRecord.name || '').trim()) return null;
  const homePick = candRecord.homeCandidates?.[candRecord.selectedHomeIdx ?? 0];
  const schoolPick = candRecord.schoolCandidates?.[candRecord.selectedSchoolIdx ?? 0];
  const workPick = candRecord.workCandidates?.[candRecord.selectedWorkIdx ?? 0];
  const hangIndices = Array.isArray(candRecord.selectedHangoutIndices)
    ? candRecord.selectedHangoutIndices
    : [0];
  const hangouts = hangIndices
    .map(i => candRecord.hangoutCandidates?.[i])
    .filter(Boolean)
    .map(h => ({ ...h }));

  const aliases = Array.isArray(candRecord.aliases)
    ? candRecord.aliases.map(s => String(s || '').trim()).filter(Boolean)
    : (typeof candRecord.aliases === 'string'
      ? candRecord.aliases.split(/[,，、/／;；]+/u).map(s => s.trim()).filter(Boolean)
      : []);

  return {
    name: String(candRecord.name).trim(),
    ...(aliases.length ? { aliases } : {}),
    ...(candRecord.isPlayerPersona ? { isPlayerPersona: true } : {}),
    profile: String(candRecord.profile || '').trim(),
    home: homePick ? { ...homePick } : null,
    school: schoolPick ? { ...schoolPick } : null,
    work: workPick ? { ...workPick } : null,
    hangouts,
  };
}

/**
 * Merges a newly selected batch of character anchors into the existing accumulated anchor list
 * without wiping previously configured characters from earlier batches or existing worldbook entries.
 */
export function mergeCharacterAnchors(existingAnchors = [], incomingAnchors = []) {
  const normAliases = raw => Array.isArray(raw)
    ? raw.map(s => String(s || '').trim()).filter(Boolean)
    : (typeof raw === 'string' ? raw.split(/[,，、/／;；]+/u).map(s => s.trim()).filter(Boolean) : []);

  const merged = (Array.isArray(existingAnchors) ? existingAnchors : []).map(c => {
    const aliases = normAliases(c?.aliases);
    return {
      name: String(c?.name || '').trim(),
      ...(aliases.length ? { aliases } : {}),
      ...(c?.isPlayerPersona ? { isPlayerPersona: true } : {}),
      profile: String(c?.profile || '').trim(),
      home: c?.home ? { ...c.home } : null,
      ...educationAndWorkAnchors(c),
      hangouts: Array.isArray(c?.hangouts) ? c.hangouts.filter(Boolean).map(h => ({ ...h })) : [],
    };
  }).filter(c => c.name);

  const indexByKey = new Map(merged.map((c, idx) => [foldKey(c.name) || c.name, idx]));

  for (const rawIn of incomingAnchors || []) {
    if (!rawIn || !String(rawIn.name || '').trim()) continue;
    const aliases = normAliases(rawIn.aliases);
    const cleanIn = {
      name: String(rawIn.name).trim(),
      ...(aliases.length ? { aliases } : {}),
      ...(rawIn.isPlayerPersona ? { isPlayerPersona: true } : {}),
      profile: String(rawIn.profile || '').trim(),
      home: rawIn.home ? { ...rawIn.home } : null,
      ...educationAndWorkAnchors(rawIn),
      hangouts: Array.isArray(rawIn.hangouts) ? rawIn.hangouts.filter(Boolean).map(h => ({ ...h })) : [],
    };
    const key = foldKey(cleanIn.name) || cleanIn.name;
    if (indexByKey.has(key)) {
      const idx = indexByKey.get(key);
      if (!cleanIn.profile && merged[idx].profile) cleanIn.profile = merged[idx].profile;
      if (!cleanIn.aliases?.length && merged[idx].aliases?.length) cleanIn.aliases = [...merged[idx].aliases];
      merged[idx] = cleanIn;
    } else {
      indexByKey.set(key, merged.length);
      merged.push(cleanIn);
    }
  }

  return merged;
}
