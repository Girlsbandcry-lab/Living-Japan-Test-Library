import { stagePlanningInstructions } from './cast-anchor-stage-priority.js';
import { anchorPlaceHint } from './cast-anchor-place-hints.js';
import { taskSystemPrompt } from './task-system-prompts.js';
export { LOCKED_ANCHOR_HOP1_PROMPT, LOCKED_ANCHOR_SUBZONE_PROMPT, LOCKED_ANCHOR_HOP2_PROMPT } from './task-system-prompts.js';
// Original adaptive two- or three-step character anchor planner.
import { isContainerCardName, readActiveCastCharacters } from './cast-character-reader.js';
import { buildTaskMessages } from './sub-api-preset-frame.js';
import { sendSubApiRequest } from './sub-api-client.js';
import {
  SCHOOL_KEYWORD_RE,
  cleanName,
  foldKey,
  buildStandardAnchorPath,
  promoteHomeAnchorEntity,
  buildSpatialAnchorCatalog,
} from './cast-anchor-spatial-catalog.js';
import { sanitizePlainNote, buildAnchorWorldbookEntryText } from './cast-anchor-worldbook.js';
import { assembleCharacterDossierText } from './cast-anchor-area-suggestion.js';

export function parseHop1Response(rawText, validAreaMap = new Map()) {
  const text = String(rawText || '').trim();
  let warn = '';
  const warnMatch = /^\s*WARN\s*[:：]\s*(.+)$/imu.exec(text);
  if (warnMatch) {
    const rawWarn = warnMatch[1].trim();
    if (rawWarn && !/^无(?:[（(].*[）)])?$/u.test(rawWarn)) {
      warn = rawWarn;
    }
  }

  const characters = [];
  const blockRe = /===\s*CHAR\s*===([\s\S]*?)===\s*END\s*===/giu;
  const fallbackCodes = [...validAreaMap.keys()].slice(0, 2);

  for (const match of text.matchAll(blockRe)) {
    const body = match[1] || '';
    let name = '';
    let profile = '';
    let rawCodes = '';
    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const mName = /^角色全名\s*[:：]\s*(.+)$/u.exec(line);
      if (mName) { name = mName[1].trim(); continue; }
      const mProf = /^画像提炼\s*[:：]\s*(.+)$/u.exec(line);
      if (mProf) { profile = mProf[1].trim(); continue; }
      const mCodes = /^候选大带\s*[:：]\s*(.+)$/u.exec(line);
      if (mCodes) { rawCodes = mCodes[1].trim(); continue; }
    }
    if (!name || isContainerCardName(name)) continue;
    const codes = [...new Set(
      (rawCodes.toUpperCase().match(/A\d+/g) || []).filter(code => !validAreaMap.size || validAreaMap.has(code))
    )].slice(0, 4);
    characters.push({
      name,
      profile,
      areaCodes: codes.length ? codes : fallbackCodes,
    });
  }

  return { warn, characters };
}

export function parseSubzoneHopResponse(rawText, validSubzoneMap = new Map()) {
  const text = String(rawText || '').trim();
  const selections = new Map();
  const blockRe = /===\s*SUBZONE\s*===([\s\S]*?)===\s*END\s*===/giu;

  for (const match of text.matchAll(blockRe)) {
    const body = match[1] || '';
    let name = '';
    let rawCodes = '';
    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const mName = /^角色全名\s*[:：]\s*(.+)$/u.exec(line);
      if (mName) { name = mName[1].trim(); continue; }
      const mCodes = /^候选小带\s*[:：]\s*(.+)$/u.exec(line);
      if (mCodes) { rawCodes = mCodes[1].trim(); continue; }
    }
    if (!name) continue;
    const codes = [...new Set(
      (rawCodes.toUpperCase().match(/B\d+/g) || []).filter(code => !validSubzoneMap.size || validSubzoneMap.has(code))
    )].slice(0, 4);
    if (codes.length) {
      selections.set(foldKey(name) || name, codes);
    }
  }

  return selections;
}

export function parseAnchorSlotLine(rawValue) {
  const val = String(rawValue || '').trim();
  if (!val || /^无(?:[（(].*[）)])?$/u.test(val) || /^none$/i.test(val)) return null;
  const parts = val.split(/\s*[|｜丨]\s*/u);
  const codeMatch = /\b([ABPS]\d+)\b/i.exec(parts[0] || '');
  const code = codeMatch ? codeMatch[1].toUpperCase() : '';
  if (!code) return null;
  let storyName = '';
  const noteParts = [];
  for (const seg of parts.slice(1)) {
    const cleanSeg = String(seg || '').trim();
    if (!cleanSeg) continue;
    const sm = /^(?:故事(?:内)?称呼|故事名)\s*[=:：]\s*(.+)$/u.exec(cleanSeg);
    if (sm && !storyName) {
      storyName = sanitizePlainNote(sm[1], 24);
    } else {
      noteParts.push(cleanSeg);
    }
  }
  const note = sanitizePlainNote(noteParts.join('，'));
  return { code, ...(storyName ? { storyName } : {}), note };
}

export function inferWorkOrSchoolKind(entity, note = '', profile = '') {
  const combined = [
    cleanName(entity),
    entity?.displayType || entity?.type || entity?.peer?.type || '',
    note,
    profile,
  ].join(' ');
  const typeId = String(entity?.materialTypeId || entity?.typeId || entity?.peer?.materialTypeId || '');
  if (/^in\.education\b/i.test(typeId)) return '学校';
  if (SCHOOL_KEYWORD_RE.test(combined) && !/(?:教师|老师|教授|讲师|职员|校医|保安)/u.test(note)) {
    return '学校';
  }
  return '工作';
}

export async function parseHop2Response(rawText, validNodeMap = new Map(), {
  catalog = null,
  data = {},
  hop1Profiles = [],
} = {}) {
  const text = String(rawText || '').trim();
  const blockRe = /===\s*ANCHOR\s*===([\s\S]*?)===\s*END\s*===/giu;
  const profileByKey = new Map(hop1Profiles.map(c => [foldKey(c.name) || c.name, c]));
  const results = [];

  async function resolveSlot(slot, { isHome = false } = {}) {
    if (!slot) return null;
    const node = validNodeMap.get(slot.code);
    if (!node?.entity) return null;

    let finalEntity = node.entity;
    let promotedFrom = '';
    if (isHome) {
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
    return {
      entityId: finalEntity.id || '',
      placeName: cleanName(finalEntity),
      placeHint: anchorPlaceHint(finalEntity, data),
      path,
      note: slot.note,
      ...(slot.storyName ? {storyName:slot.storyName} : {}),
      ...(promotedFrom ? { promotedFrom } : {}),
    };
  }

  for (const match of text.matchAll(blockRe)) {
    const body = match[1] || '';
    let name = '';
    let rawHome = '';
    let rawSchool = '';
    let rawWork = '';
    let rawLegacy = '';
    const rawHangouts = [];

    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const mName = /^角色全名\s*[:：]\s*(.+)$/u.exec(line);
      if (mName) { name = mName[1].trim(); continue; }
      const mHome = /^住处\s*[:：]\s*(.+)$/u.exec(line);
      if (mHome) { rawHome = mHome[1].trim(); continue; }
      const unit = /^(学校或工作|学校|工作(?:[／/]兼职)?|兼职)\s*[:：]\s*(.+)$/u.exec(line);
      if (unit) {
        if (unit[1] === '学校') rawSchool = unit[2];
        else if (unit[1] === '学校或工作') rawLegacy = unit[2];
        else rawWork = unit[2];
        continue;
      }
      const hangout = /^常去(?:处)?\s*\d*\s*[:：]\s*(.+)$/u.exec(line);
      if (hangout) rawHangouts.push(hangout[1]);
    }

    if (!name || isContainerCardName(name)) continue;
    const profRecord = profileByKey.get(foldKey(name) || name);

    const home = await resolveSlot(parseAnchorSlotLine(rawHome), { isHome: true });
    const legacy = parseAnchorSlotLine(rawLegacy);
    if (legacy) {
      const kind = inferWorkOrSchoolKind(validNodeMap.get(legacy.code)?.entity, legacy.note, profRecord?.profile || '');
      if (kind === '学校') rawSchool ||= rawLegacy;
      else rawWork ||= rawLegacy;
    }
    const school = await resolveSlot(parseAnchorSlotLine(rawSchool));
    const work = await resolveSlot(parseAnchorSlotLine(rawWork));
    const hangouts = [];
    for (const raw of rawHangouts) {
      const slot = await resolveSlot(parseAnchorSlotLine(raw));
      if (slot && !hangouts.some(existing => existing.path === slot.path)) hangouts.push(slot);
    }

    results.push({
      name: profRecord?.name || name,
      profile: profRecord?.profile || '',
      home,
      school,
      work,
      hangouts,
    });
  }

  return results;
}

/**
 * Runs the zero-long-prose adaptive 2-hop (3-hop when >150-point mega area is picked)
 * character permanent anchor planning pipeline.
 */
export async function planCharacterPermanentAnchors({
  context,
  catalog,
  data = {},
  settings = null,
  subApiConfig = {},
  apiKey = undefined,
  readBatchApi = () => ({config:subApiConfig, apiKey}),
  includePersona = false,
  includeStory = false,
  userFeedback = '',
  previousAnchors = null,
  customDossierText = '',
  fetcher = globalThis.fetch,
  customSender = null,
  signal = null,
  onProgress = null,
} = {}) {
  onProgress?.({ stage: 'reading_cards', label: '正在读取角色资料与可用生活带目录…' });
  const castSnapshot = await readActiveCastCharacters(context, {
    includeWorldbooks: !customDossierText,
    includePersona: Boolean(includePersona),
  });

  if (!castSnapshot.hasActiveCard && !(includePersona && castSnapshot.persona?.name) && !customDossierText) {
    throw new Error('当前还没有打开任何角色卡聊天，请先进入一个角色聊天再安排住处与常去处。');
  }

  const dossierText = String(customDossierText || '').trim()
    ? [
        String(customDossierText),
        Array.isArray(previousAnchors) && previousAnchors.length
          ? `### 上一版选址草稿（供按玩家意见调整参考）\n${buildAnchorWorldbookEntryText(previousAnchors)}`
          : '',
      ].filter(Boolean).join('\n\n====================\n\n')
    : assembleCharacterDossierText(castSnapshot, {
        includePersona,
        previousAnchors,
      });
  const feedback = String(userFeedback || '').trim() ? '\n【玩家补充调整意见】\n' + userFeedback : '';
  const spatialCatalog = await buildSpatialAnchorCatalog(catalog, { data });

  if (!spatialCatalog.areaEntries.length) {
    throw new Error('当前地图包尚未加载可用的地区生活带目录，请先确认已安装地区资料包。');
  }

  const hop1CatalogText = spatialCatalog.formatHop1CatalogText();
  onProgress?.({ stage: 'hop1', label: '正在分析角色生活圈与日常活动大区…' });

  const hop1Reply = await sendSubApiRequest({
    context,
    ...readBatchApi(),
    messages: buildTaskMessages({
      settings, instructions: stagePlanningInstructions(taskSystemPrompt(settings, 'autoAreas'), spatialCatalog.areaEntries), includeStory,
      materials: [ '【角色卡与世界书资料】\n' + dossierText, '【当前可用地区大生活带目录】\n' + hop1CatalogText ],
      command: '从本次生活带目录初选每名角色的活动范围。' + feedback,
    }),
    requireEndMarker: true,
    allowWarnOnly: true,
    fetcher,
    customSender,
    signal,
  });

  const hop1Parsed = parseHop1Response(hop1Reply.text, spatialCatalog.areaByCode);
  if (!hop1Parsed.characters.length) {
    if (hop1Parsed.warn) {
      return {
        warn: hop1Parsed.warn,
        characters: [],
        usedIntermediateHop: false,
        castSnapshot,
      };
    }
    throw new Error('副接口未能识别出可安排的登场角色，请检查角色卡设定或换一个连接模型重试。');
  }

  // Inspect selected large areas to determine whether > 150-point Adaptive Intermediate Subzone Hop is needed
  const uniqueSelectedAreas = [...new Set(hop1Parsed.characters.flatMap(c => c.areaCodes))];
  const megaAreaCodes = [];
  for (const code of uniqueSelectedAreas) {
    const info = await spatialCatalog.inspectAreaSubzones(code);
    if (info?.exceedsThreshold) {
      megaAreaCodes.push(code);
    }
  }

  let usedIntermediateHop = false;
  let subzoneSelections = new Map();
  let intermediateByCode = new Map();

  if (megaAreaCodes.length > 0) {
    usedIntermediateHop = true;
    onProgress?.({ stage: 'subzone_hop', label: '候选大区点位较多，正在进一步细选小生活带…' });
    const megaPrep = await spatialCatalog.prepareIntermediateSubzoneCatalog(megaAreaCodes);
    intermediateByCode = megaPrep.bByCode;

    const megaCodeSet = new Set(megaAreaCodes);
    const affectedProfilesText = hop1Parsed.characters
      .filter(c => c.areaCodes.some(code => megaCodeSet.has(code)))
      .map(c => `- ${c.name}：${c.profile || '按角色设定匹配'}（候选大带：${c.areaCodes.join(', ')}）`)
      .join('\n');

    const subzoneReply = await sendSubApiRequest({
      context,
      ...readBatchApi(),
      messages: buildTaskMessages({
        settings, instructions: taskSystemPrompt(settings, 'autoSubzones'),
        materials: [ '【角色画像提炼】\n' + affectedProfilesText, '【超大带下属小生活带目录】\n' + megaPrep.text ],
        command: '从对应大区挑选小生活带。' + feedback,
      }),
      requireEndMarker: true,
      fetcher,
      customSender,
      signal,
    });

    subzoneSelections = parseSubzoneHopResponse(subzoneReply.text, intermediateByCode);
  }

  // Collect active subzones for Hop 2
  const chosenSubzones = [];
  const seenSubzoneEntities = new Set();
  const pushSubzone = sub => {
    if (!sub?.entity) return;
    const key = `${sub.areaCode}:${sub.entity.id || sub.label}`;
    if (seenSubzoneEntities.has(key)) return;
    seenSubzoneEntities.add(key);
    chosenSubzones.push(sub);
  };

  const megaSet = new Set(megaAreaCodes);
  for (const char of hop1Parsed.characters) {
    const charKey = foldKey(char.name) || char.name;
    const pickedBCodes = subzoneSelections.get(charKey) || [];
    for (const bCode of pickedBCodes) {
      const found = intermediateByCode.get(bCode);
      if (found) pushSubzone(found);
    }

    for (const aCode of char.areaCodes) {
      const info = await spatialCatalog.inspectAreaSubzones(aCode);
      if (!info) continue;
      if (megaSet.has(aCode)) {
        // If intermediate hop didn't return any B-code from this mega area for this character, include top 3 subzones as safety fallback
        const hasPickedInThisArea = pickedBCodes.some(bCode => intermediateByCode.get(bCode)?.areaCode === aCode);
        if (!hasPickedInThisArea) {
          for (const sub of info.subzones.slice(0, 3)) pushSubzone(sub);
        }
      } else {
        for (const sub of info.subzones) pushSubzone(sub);
      }
    }
  }

  onProgress?.({ stage: 'hop2', label: '正在为每名角色匹配住处、学校、工作和常去场所…' });
  const allProfilesText = hop1Parsed.characters
    .map(c => `- ${c.name}：${c.profile || '按原设匹配'}`)
    .join('\n');

  const hop2Directory = await spatialCatalog.prepareHop2Directory(chosenSubzones, {
    hintText: [...hop1Parsed.characters.map(character => character.profile), userFeedback].filter(Boolean).join('\n'),
  });

  const hop2Reply = await sendSubApiRequest({
    context,
    ...readBatchApi(),
    messages: buildTaskMessages({
      settings, instructions: stagePlanningInstructions(taskSystemPrompt(settings, 'autoPlaces'), chosenSubzones.map(sub => spatialCatalog.areaByCode.get(sub.areaCode)).filter(Boolean)),
      materials: [ '【角色画像提炼】\n' + allProfilesText, '【候选区域小生活带及下辖地点目录】\n' + hop2Directory.text ],
      command: '为每名角色确认各类可用地点。' + feedback,
    }),
    requireEndMarker: true,
    fetcher,
    customSender,
    signal,
  });

  const characters = await parseHop2Response(hop2Reply.text, hop2Directory.nodeByCode, {
    catalog,
    data,
    hop1Profiles: hop1Parsed.characters,
  });

  if (!characters.length) {
    throw new Error('副接口未返回有效的住处与常去处结果，请重试或换一个连接模型。');
  }

  return {
    warn: hop1Parsed.warn,
    characters,
    usedIntermediateHop,
    castSnapshot,
    synthesizedText: buildAnchorWorldbookEntryText(characters),
  };
}
