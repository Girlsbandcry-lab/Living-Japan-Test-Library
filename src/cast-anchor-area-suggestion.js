import { formatAnchorAreaTree } from './cast-anchor-directory-tree.js';
import { ANCHOR_PROFILE_FIELDS } from './cast-anchor-task-prompts.js';
import { selectedStageTree } from './cast-anchor-stage-priority.js';
import { buildTaskMessages, worldbookFramePart } from './sub-api-preset-frame.js';
import { subApiWorldbookEntries } from './sub-api-worldbook-sources.js';
export { WB_DIRECTORY_QUICK_CLASSIFY_PROMPT, STEPPED_AREA_SUGGEST_PROMPT } from './task-system-prompts.js';
// Character dossiers, worldbook entry classification and broad-area suggestions.
import { isContainerCardName } from './cast-character-reader.js';
import { sendSubApiRequest, stripReasoningBlocks } from './sub-api-client.js';
import { foldKey, SCHOOL_KEYWORD_RE } from './cast-anchor-spatial-catalog.js';
import { sanitizePlainNote, buildAnchorWorldbookEntryText } from './cast-anchor-worldbook.js';

function materialField(label, value) {
  const text = String(value ?? '');
  return text.trim() ? label + '：\n' + text : '';
}

export function assembleCharacterDossierText(castSnapshot, {
  includePersona = false,
  userFeedback = '',
  previousAnchors = null,
} = {}) {
  const parts = [];
  const cards = Array.isArray(castSnapshot?.cards) ? castSnapshot.cards : [];

  for (const card of cards) {
    const header = card.isContainer
      ? `### 容器主卡：${card.name || '未命名舞台'}（注意：此名称为非人物容器，请只提取下方设定中实际登场的核心人物）`
      : `### 角色卡：${card.name}`;
    const fields = [
      header,
      materialField('角色描述', card.description),
      materialField('性格特征', card.personality),
      materialField('场景背景', card.scenario),
      materialField('开场白参考', card.firstMessage),
    ].filter(Boolean);

    const constants = subApiWorldbookEntries(card.constantEntries, card.primaryWorldbook);
    if (constants.length) {
      const wbLines = constants.map(e => {
        const title = e.comment ? `[${e.comment}] ` : '';
        const text = e.content;
        return `${title}${text}`;
      });
      fields.push(`角色常驻世界书设定：\n${wbLines.join('\n---\n')}`);
    }
    parts.push(fields.join('\n\n'));
  }

  const persona = castSnapshot?.persona;
  if (includePersona && persona?.name && !isContainerCardName(persona.name)) {
    const pFields = [
      `### 当前登场玩家角色（{{user}}，需一并作为核心登场角色安排住处与常去处）：${persona.name}`,
      materialField('玩家人设描述', persona.description),
    ].filter(Boolean);
    const lore = subApiWorldbookEntries(persona.loreEntries, persona.lorebook);
    if (lore.length) {
      const pWb = lore.map(e => {
        const title = e.comment ? `[${e.comment}] ` : '';
        const text = e.content;
        return `${title}${text}`;
      });
      pFields.push(`玩家人设绑定世界书：\n${pWb.join('\n---\n')}`);
    }
    parts.push(pFields.join('\n\n'));
  }

  if (Array.isArray(previousAnchors) && previousAnchors.length) {
    parts.push(`### 上一版选址草稿（供按玩家意见调整参考）\n${buildAnchorWorldbookEntryText(previousAnchors)}`);
  }

  const cleanFeedback = String(userFeedback || '').trim();
  if (cleanFeedback) {
    parts.push(`### 玩家补充调整意见（本轮必须优先按此意见调整选址与备注）\n${cleanFeedback}`);
  }

  return parts.join('\n\n====================\n\n');
}

export { aiQuickClassifyWorldbookEntries } from './worldbook-categories.js';

export { formatAnchorAreaTree as formatSelectedLargeAreasCatalog } from './cast-anchor-directory-tree.js';

export function steppedDossierSlots({
  cards = [],
  worldEntries = [],
  characterEntries = [],
  customSummaryText = '',
  includeCardBio = false,
  includePersona = false,
  persona = null,
} = {}) {
  const worldParts = [];
  for (const e of subApiWorldbookEntries(worldEntries)) {
    const text = String(e?.content || '').trim();
    if (!text) continue;
    worldParts.push(worldbookFramePart(e,`[世界观 · ${e.title || e.comment || e.uid}]`));
  }
  const cleanCustomSummary = String(customSummaryText ?? '');

  const charParts = [];
  if (includeCardBio) {
    for (const card of cards || []) {
      const fields = [
        card.isContainer
          ? `### 主卡容器（非单人角色名，请只提取设定中的具体人物）：${card.name || '舞台'}`
          : `### 角色卡本体：${card.name}`,
        materialField('角色描述', card.description),
        materialField('性格特征', card.personality),
        materialField('场景背景', card.scenario),
      ].filter(Boolean);
      if (fields.length > 1 || (!card.isContainer && card.name)) charParts.push(fields.join('\n'));
    }
  }

  for (const e of subApiWorldbookEntries(characterEntries)) {
    const text = String(e?.content || '').trim();
    if (!text) continue;
    const keyHint = Array.isArray(e.keys) && e.keys.length ? `（关键词：${e.keys.slice(0, 4).join('、')}）` : '';
    charParts.push(worldbookFramePart(e,`### 角色条目：${e.title || e.comment || e.uid}${keyHint}`));
  }

  if (includePersona && persona?.name && !isContainerCardName(persona.name)) {
    const pLines = [`### 当前玩家角色（{{user}}，需一并作为分析角色）：${persona.name}`];
    if (persona.description) pLines.push(materialField('人设描述', persona.description));
    const lore = subApiWorldbookEntries(persona.loreEntries, persona.lorebook);
    if (lore.length) {
      const pWb = lore.map(le => {
        const t = le.comment ? `[${le.comment}] ` : '';
        const b = le.content;
        return `${t}${b}`;
      });
      pLines.push(`人设世界书：\n${pWb.join('\n---\n')}`);
    }
    charParts.push(pLines.join('\n'));
  }

  if (cleanCustomSummary.trim()) {
    const section = charParts.length ? worldParts : charParts;
    section.push(`[玩家自填设定与人物大总结]\n${cleanCustomSummary}`);
  }
  return {world_lore:worldParts.join('\n\n'),character_profiles:charParts.join('\n\n')};
}

export function assembleSteppedWorldbookDossier(input) {
  const slots = steppedDossierSlots(input);
  return [slots.world_lore, slots.character_profiles].filter(Boolean).join('\n\n');
}

/**
 * Splits structured multi-character LLM output into one clean line-array per character.
 * Resilient to:
 * 1) Multiple `角色全名:` blocks placed inside a single `=== CHAR_AREA / CANDIDATES === ... === END ===` wrapper
 * 2) Consecutive `=== CHAR_AREA / CANDIDATES ===` headers without intermediate `=== END ===`
 * 3) Mid-generation max_tokens truncation missing the trailing `=== END ===`
 */
export function splitStructuredCharacterBlocks(rawText, {keepUnnamed = false} = {}) {
  const blocks = [];
  let currentLines = [];
  let hasCharacterNameInCurrent = false;

  const flush = () => {
    if ((hasCharacterNameInCurrent || keepUnnamed) && currentLines.length) {
      blocks.push(currentLines);
    }
    currentLines = [];
    hasCharacterNameInCurrent = false;
  };

  for (const rawLine of String(rawText || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^===\s*(?:CHAR(?:_AREA)?|CANDIDATES|END)\s*===$/iu.test(line)) {
      flush();
      continue;
    }
    const cleanLine = line.replace(/^[-*•]+\s*/u, '');
    if (/^角色(?:全名)?\s*[:：]/u.test(cleanLine)) {
      if (hasCharacterNameInCurrent) {
        flush();
      }
      hasCharacterNameInCurrent = true;
      currentLines.push(cleanLine);
      continue;
    }
    if (hasCharacterNameInCurrent || keepUnnamed) {
      currentLines.push(cleanLine);
    }
  }
  flush();
  return blocks;
}

// LJ-4.2-ANCHOR-PROFILES: shared stage tone and the four written dimensions beside each person's area choices.
const profileColumns = Object.fromEntries(ANCHOR_PROFILE_FIELDS.map(([key,label]) => [label,key]));

// LJ-4.2-SHORT-PLAN: only public protocol rows may select catalog nodes.
export function anchorReplySection(rawText, marker) {
  const text = stripReasoningBlocks(rawText);
  const start = '[' + marker + ']';
  const end = '[/' + marker + ']';
  let found = false, inside = false;
  const sections = [];
  for (const line of text.split(/\r?\n/u)) {
    if (line.trim() === start) {
      found = inside = true;
      sections.push([]);
    } else if (line.trim() === end) {
      inside = false;
    } else if (inside) {
      sections.at(-1).push(line);
    }
  }
  return { text:found ? sections.map(lines=>lines.join('\n')).join('\n') : text,
    compact:found, closed:found ? !inside : /===\s*END\s*===/iu.test(text) };
}

export function parseSuggestedLargeAreasResponse(rawText, areaByCode = new Map()) {
  const {text, compact} = anchorReplySection(rawText, 'CAST_AREA_PLAN');
  if (compact) {
    const briefs = anchorReplySection(rawText,'CAST_LIFE_BRIEF');
    let stageTone = '';
    const profiles = new Map();
    if (briefs.compact) {
      const labels = ['经济与居住','身份与作息','爱好与消费','性格与社交','人际与通勤'];
      for (const line of briefs.text.split(/\r?\n/u)) {
        const tone = /^\s*舞台基调\s*[:：]\s*(.+?)\s*$/u.exec(line);
        if (tone) {stageTone = tone[1];continue;}
        const [name,...fields] = line.trim().split(/\s*[|｜]\s*/u);
        if (name && fields.length === labels.length && fields.every(Boolean)) {
          profiles.set(name,fields.map((fact,i)=>labels[i]+'：'+fact).join('\n'));
        }
      }
    }
    const characters = [];
    const names = new Set();
    for (const line of text.split(/\r?\n/u)) {
      const columns = line.trim().split(/\s*[|｜]\s*/u);
      if (columns.length !== 3) continue;
      const [name, codes, reason] = columns;
      if (!name || isContainerCardName(name) || names.has(name)) continue;
      const keys = new Set();
      const recommendations = [];
      for (const token of codes.split(/[,，、]/u)) {
        const code = /^\[?(A\d+)\]?$/iu.exec(token.trim())?.[1].toUpperCase();
        const area = areaByCode.get(code);
        if (!area || keys.has(area.areaKey)) continue;
        keys.add(area.areaKey);
        recommendations.push({code,areaKey:area.areaKey,label:area.label,reason});
        if (recommendations.length === 2) break;
      }
      if (!recommendations.length) continue;
      names.add(name);
      characters.push({name,...(profiles.has(name) ? {profile:profiles.get(name)} : {}), areaReason:reason, sharedAreaKeys:[...keys], recommendations});
    }
    return {stageTone, warn:'', characters,
      recommendedAreaKeys:[...new Set(characters.flatMap(character=>character.sharedAreaKeys))]};
  }
  const header = text.split(/^[ \t]*(?:===\s*CHAR(?:_AREA)?\s*===|角色全名\s*[:：])/imu, 1)[0];
  const toneText = /^[ \t]*舞台基调\s*[:：]([\s\S]*)/mu.exec(header)?.[1] || '';
  const stageTone = toneText.split(/^[ \t]*(?:WARN\s*[:：]|===)/imu, 1)[0].trim();
  let warn = '';
  const warnMatch = /^[ \t]*WARN[ \t]*[:：][ \t]*([^\r\n]*)$/imu.exec(text);
  if (warnMatch) {
    const rawWarn = warnMatch[1].trim();
    if (rawWarn && !/^无(?:[（(].*[）)])?$/u.test(rawWarn)) {
      warn = rawWarn;
    }
  }

  const characters = [];
  const charLineBlocks = splitStructuredCharacterBlocks(text);
  const fallbackCodes = [...areaByCode.keys()].slice(0, 2);

  function extractAreaRecsFromLine(rawLine, seenCodes = null) {
    const list = [];
    const localSeen = seenCodes || new Set();
    const itemRe = /\b(A\d+)\b(?:\s*[（(]([^）)]*)[）)])?/giu;
    for (const m of String(rawLine || '').matchAll(itemRe)) {
      const code = m[1].toUpperCase();
      if (localSeen.has(code)) continue;
      if (areaByCode.size && !areaByCode.has(code)) continue;
      localSeen.add(code);
      const area = areaByCode.get(code);
      list.push({
        code,
        areaKey: area?.areaKey || code,
        label: area?.label || code,
        reason: sanitizePlainNote(m[2], Infinity),
      });
    }
    return list;
  }

  for (const lines of charLineBlocks) {
    let name = '';
    let aliases = [];
    let workKind = '';
    let profile = '';
    const dimensions = {identity:'', livingStandard:'', workAttitude:'', hobbies:''};
    let rawHomeLine = '';
    let rawSchoolLine = '', rawLegacyLine = '', rawWorkLine = '';
    let rawLeisureLine = '';
    let rawAreaLine = '';
    let activeColumn = '';
    for (const line of lines) {
      const column = /^([^:：]+)\s*[:：]\s*(.*)$/u.exec(line);
      if (column) {
        const label = column[1].trim();
        activeColumn = Object.hasOwn(profileColumns,label) ? profileColumns[label] : '';
        if (activeColumn) {
          dimensions[activeColumn] = column[2].trim();
          continue;
        }
      } else if (activeColumn) {
        dimensions[activeColumn] = [dimensions[activeColumn],line].filter(Boolean).join('\n');
        continue;
      }
      const mName = /^角色全名\s*[:：]\s*(.+)$/u.exec(line);
      if (mName) { name = mName[1].trim(); continue; }
      const mAlias = /^(?:常用简称|故事简称|简称)\s*[:：]\s*(.+)$/u.exec(line);
      if (mAlias) {
        const rawA = mAlias[1].trim();
        if (rawA && !/^无$/u.test(rawA)) {
          aliases = rawA.split(/[,，、/／;；]+/u).map(s => s.trim()).filter(s => s && s !== name);
        }
        continue;
      }
      const mKind = /^(?:单位类型|日常身份|学校或工作类型)\s*[:：]\s*(.+)$/u.exec(line);
      if (mKind) {
        const kv = mKind[1].trim();
        workKind = /学校/u.test(kv) ? '学校' : /工作/u.test(kv) ? '工作' : /无/u.test(kv) ? '无' : '';
        continue;
      }
      const mProf = /^画像提炼\s*[:：]\s*(.+)$/u.exec(line);
      if (mProf) { profile = mProf[1].trim(); continue; }
      const mHome = /^(?:居住大带|住处大带)\s*[:：]\s*(.+)$/u.exec(line);
      if (mHome) { rawHomeLine = mHome[1].trim(); continue; }
      const mSchool = /^学校大带\s*[:：]\s*(.+)$/u.exec(line);
      if (mSchool) { rawSchoolLine = mSchool[1].trim(); continue; }
      const mWork = /^(?:工作(?:[／/]兼职)?|兼职)大带\s*[:：]\s*(.+)$/u.exec(line);
      if (mWork) { rawWorkLine = mWork[1].trim(); continue; }
      const mLegacy = /^学校或工作大带\s*[:：]\s*(.+)$/u.exec(line);
      if (mLegacy) { rawLegacyLine = mLegacy[1].trim(); continue; }
      const mLeisure = /^(?:休闲大带|常去大带)\s*[:：]\s*(.+)$/u.exec(line);
      if (mLeisure) { rawLeisureLine = mLeisure[1].trim(); continue; }
      const mAreas = /^(?:推荐大带|建议大带|候选大带)\s*[:：]\s*(.+)$/u.exec(line);
      if (mAreas) { rawAreaLine = mAreas[1].trim(); continue; }
    }
    if (!name || isContainerCardName(name)) continue;

    if (rawLegacyLine && workKind !== '无') {
      if (workKind === '学校' || (!workKind && SCHOOL_KEYWORD_RE.test(dimensions.identity || profile))) rawSchoolLine ||= rawLegacyLine;
      else rawWorkLine ||= rawLegacyLine;
    }
    const schoolRecs = extractAreaRecsFromLine(rawSchoolLine);
    const homeRecs = extractAreaRecsFromLine(rawHomeLine);
    const workRecs = /^无$/u.test(rawWorkLine) ? [] : extractAreaRecsFromLine(rawWorkLine);
    const leisureRecs = extractAreaRecsFromLine(rawLeisureLine);

    const seenCodes = new Set();
    const recommendations = [];
    for (const r of [...homeRecs, ...schoolRecs, ...workRecs, ...leisureRecs, ...extractAreaRecsFromLine(rawAreaLine)]) {
      if (seenCodes.has(r.code)) continue;
      seenCodes.add(r.code);
      recommendations.push(r);
    }

    if (!recommendations.length && fallbackCodes.length) {
      for (const code of fallbackCodes) {
        const area = areaByCode.get(code);
        recommendations.push({
          code,
          areaKey: area?.areaKey || code,
          label: area?.label || code,
          reason: '默认候选片区',
        });
      }
    }

    if (!rawHomeLine && !rawSchoolLine && !rawWorkLine && !rawLeisureLine && recommendations[0]) {
      homeRecs.push(recommendations[0]);
    }
    const homeAreaKeys = homeRecs.map(r=>r.areaKey);
    const schoolAreaKeys = schoolRecs.map(r=>r.areaKey);
    const workAreaKeys = workRecs.map(r=>r.areaKey);
    const leisureAreaKeys = leisureRecs.map(r=>r.areaKey);

    characters.push({
      name,
      ...(aliases.length ? { aliases } : {}),
      profile,
      ...dimensions,
      homeRecommendations: homeRecs,
      schoolRecommendations: schoolRecs,
      workRecommendations: workRecs,
      leisureRecommendations: leisureRecs,
      homeAreaKeys,
      schoolAreaKeys,
      workAreaKeys,
      leisureAreaKeys,
      recommendations: recommendations.slice(0, 5),
    });
  }

  const recommendedAreaKeys = [...new Set(characters.flatMap(c => c.recommendations.map(r => r.areaKey)))];
  return { stageTone, warn, characters, recommendedAreaKeys };
}

export function buildAreaSuggestionMessages(input, dossier = steppedDossierSlots(input)) {
  return buildTaskMessages({
    settings:input.settings, taskKey:'castAreas', includeStory:input.includeStory,
    slots:{...dossier, user_override:input.userHint, fictional_stage:selectedStageTree(input.selectedAreas),
      area_catalog:formatAnchorAreaTree(input.selectedAreas)},
    command:'请按本次目录为所选人物推荐片区。玩家未指定安排、目录也没有优先舞台时，'
      + (input.projectionMode === 'strict'
        ? '本轮用严格模式：按角色当前生活的城市选择对应片区。'
        : '本轮用迁入模式：角色当前生活的片区在目录外时，选功能与气质相合的片区。'),
  });
}

function selectedCharacterReference(name, input) {
  const matches = value => Boolean(value) && foldKey(value) === foldKey(name);
  const card = input.includeCardBio && input.cards.find(card=>!card.isContainer && matches(card.name));
  const persona = input.includePersona && matches(input.persona?.name) && input.persona;
  const entry = subApiWorldbookEntries(input.characterEntries)
    .find(entry=>matches(entry.title) || matches(entry.comment));
  const facts = [card?.description, card?.personality, persona?.description, entry?.content]
    .map(value => String(value || '').trim().split(/[。！？\r\n]/u, 1)[0].trim())
    .filter(Boolean);
  return [...new Set(facts)].slice(0,2).map(fact=>Array.from(fact).slice(0,60).join('')).join('；');
}

export async function suggestCharacterLargeAreas({
  context = null,
  settings = null,
  subApiConfig = {},
  apiKey = undefined,
  cards = [],
  worldEntries = [],
  characterEntries = [],
  customSummaryText = '',
  includeCardBio = false, includeStory = false,
  includePersona = false,
  persona = null,
  selectedAreas = [],
  dossier = null,
  userHint = '',
  projectionMode = 'project',
  fetcher = globalThis.fetch,
  customSender = null,
  signal = null,
  onProgress = null,
} = {}) {
  if (!selectedAreas.length) {
    throw new Error('请先在地区范围里勾选至少一个市区或大生活带。');
  }
  const input = {settings,cards,worldEntries,characterEntries,customSummaryText,includeCardBio,includeStory,
    includePersona,persona,userHint,projectionMode,selectedAreas};
  const materials = dossier ?? steppedDossierSlots(input);
  if (!materials.character_profiles) {
    throw new Error('请先勾选想分析的角色条目、填写自拟大总结，或勾选角色卡本体／玩家人设。');
  }

  const areaByCode = new Map(selectedAreas.map(a => [a.code, a]));

  const reply = await sendSubApiRequest({
    context,
    config: subApiConfig,
    apiKey,
    messages: buildAreaSuggestionMessages(input, materials),
    requireEndMarker: false,
    allowWarnOnly: true,
    onProgress,
    fetcher,
    customSender,
    signal,
  });

  const parsed = parseSuggestedLargeAreasResponse(reply.text, areaByCode);
  const {closed:hasEndMarker, compact} = anchorReplySection(reply.text,'CAST_AREA_PLAN');
  if (compact) {
    for (const character of parsed.characters) character.profile ||= selectedCharacterReference(character.name,input);
  }
  if (!parsed.characters.length && !parsed.warn) {
    const err = new Error('副接口未从本次回复中解析出有效角色块（可能思考耗时过长被截断或格式未对齐），可展开查看模型思考与原始回复后点「原地重试」。');
    err.rawText = reply.rawText || reply.text || '';
    err.reasoningText = reply.reasoningText || '';
    err.partialText = reply.text || '';
    err.finishReason = reply.finishReason || '';
    throw err;
  }
  return {
    ...parsed,
    truncated: !hasEndMarker && parsed.characters.length > 0,
    rawText: reply.rawText || reply.text || '',
    reasoningText: reply.reasoningText || '',
    finishReason: reply.finishReason || '',
    elapsedSec: reply.elapsedSec || 0,
  };
}
