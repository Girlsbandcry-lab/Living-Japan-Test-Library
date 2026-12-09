import { makeSlottedMessage, worldbookFramePart } from './sub-api-preset-frame.js';
import { taskSystemPrompt } from './task-system-prompts.js';
export { WB_DIRECTORY_QUICK_CLASSIFY_PROMPT, STEPPED_AREA_SUGGEST_PROMPT } from './task-system-prompts.js';
// Character dossiers, worldbook entry classification and broad-area suggestions.
import { isContainerCardName } from './cast-character-reader.js';
import { sendSubApiRequest } from './sub-api-client.js';
import { SCHOOL_KEYWORD_RE } from './cast-anchor-spatial-catalog.js';
import { sanitizePlainNote, buildAnchorWorldbookEntryText } from './cast-anchor-worldbook.js';

function truncateMaterialField(label, value, maxChars = 6500) {
  const clean = String(value || '').trim();
  if (!clean) return '';
  const body = clean.length > maxChars ? `${clean.slice(0, maxChars)}…` : clean;
  return `${label}：\n${body}`;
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
      truncateMaterialField('角色描述', card.description, 6000),
      truncateMaterialField('性格特征', card.personality, 2500),
      truncateMaterialField('场景背景', card.scenario, 3000),
      truncateMaterialField('开场白参考', card.firstMessage, 2500),
    ].filter(Boolean);

    if (Array.isArray(card.constantEntries) && card.constantEntries.length) {
      const wbLines = card.constantEntries.slice(0, 18).map(e => {
        const title = e.comment ? `[${e.comment}] ` : '';
        const text = e.content.length > 1800 ? `${e.content.slice(0, 1800)}…` : e.content;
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
      truncateMaterialField('玩家人设描述', persona.description, 4000),
    ].filter(Boolean);
    if (Array.isArray(persona.loreEntries) && persona.loreEntries.length) {
      const pWb = persona.loreEntries.slice(0, 12).map(e => {
        const title = e.comment ? `[${e.comment}] ` : '';
        const text = e.content.length > 1400 ? `${e.content.slice(0, 1400)}…` : e.content;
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

export function formatSelectedLargeAreasCatalog(areas = []) {
  return (Array.isArray(areas) ? areas : []).map(a => {
    const sum = String(a.summary || a.hint || '').trim();
    return sum ? `${a.code} | ${a.label} | ${sum}` : `${a.code} | ${a.label}`;
  }).join('\n');
}

function steppedDossierParts({
  cards = [],
  worldEntries = [],
  characterEntries = [],
  customSummaryText = '',
  includeCardBio = false,
  includePersona = false,
  persona = null,
  userHint = '',
} = {}) {
  const worldParts = [];
  for (const e of worldEntries || []) {
    const text = String(e?.content || '').trim();
    if (!text) continue;
    worldParts.push(worldbookFramePart(e,`[世界观 · ${e.title || e.comment || e.uid}]`));
  }
  const cleanCustomSummary = String(customSummaryText || '').trim();
  if (cleanCustomSummary) {
    worldParts.push(`[玩家自填设定与人物大总结]\n${cleanCustomSummary.slice(0, 6000)}`);
  }

  const charParts = [];
  if (includeCardBio) {
    for (const card of cards || []) {
      const fields = [
        card.isContainer
          ? `### 主卡容器（非单人角色名，请只提取设定中的具体人物）：${card.name || '舞台'}`
          : `### 角色卡本体：${card.name}`,
        truncateMaterialField('角色描述', card.description, 4500),
        truncateMaterialField('性格特征', card.personality, 2000),
        truncateMaterialField('场景背景', card.scenario, 2200),
      ].filter(Boolean);
      if (fields.length > 1) charParts.push(fields.join('\n'));
    }
  }

  for (const e of characterEntries || []) {
    const text = String(e?.content || '').trim();
    if (!text) continue;
    const keyHint = Array.isArray(e.keys) && e.keys.length ? `（关键词：${e.keys.slice(0, 4).join('、')}）` : '';
    charParts.push(worldbookFramePart(e,`### 角色条目：${e.title || e.comment || e.uid}${keyHint}`));
  }

  if (includePersona && persona?.name && !isContainerCardName(persona.name)) {
    const pLines = [`### 当前玩家角色（{{user}}，需一并作为分析角色）：${persona.name}`];
    if (persona.description) pLines.push(truncateMaterialField('人设描述', persona.description, 3200));
    if (Array.isArray(persona.loreEntries) && persona.loreEntries.length) {
      const pWb = persona.loreEntries.slice(0, 8).map(le => {
        const t = le.comment ? `[${le.comment}] ` : '';
        const b = le.content.length > 1200 ? `${le.content.slice(0, 1200)}…` : le.content;
        return `${t}${b}`;
      });
      pLines.push(`人设世界书：\n${pWb.join('\n---\n')}`);
    }
    charParts.push(pLines.join('\n'));
  }

  return [
    '【所选世界观与背景框架】', ...worldParts,
    '【本次待分析的角色设定（请只为以下角色规划）】', ...charParts,
    String(userHint || '').trim() && '【玩家补充偏好与说明】\n' + String(userHint).trim(),
  ];
}

export function assembleSteppedWorldbookDossier(input) {
  return makeSlottedMessage('user',steppedDossierParts(input),'\n\n').content;
}

/**
 * Splits structured multi-character LLM output into one clean line-array per character.
 * Resilient to:
 * 1) Multiple `角色全名:` blocks placed inside a single `=== CHAR_AREA / CANDIDATES === ... === END ===` wrapper
 * 2) Consecutive `=== CHAR_AREA / CANDIDATES ===` headers without intermediate `=== END ===`
 * 3) Mid-generation max_tokens truncation missing the trailing `=== END ===`
 */
export function splitStructuredCharacterBlocks(rawText) {
  const blocks = [];
  let currentLines = [];
  let hasCharacterNameInCurrent = false;

  const flush = () => {
    if (hasCharacterNameInCurrent && currentLines.length) {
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
    if (/^角色全名\s*[:：]/u.test(cleanLine)) {
      if (hasCharacterNameInCurrent) {
        flush();
      }
      hasCharacterNameInCurrent = true;
      currentLines.push(cleanLine);
      continue;
    }
    if (hasCharacterNameInCurrent) {
      currentLines.push(cleanLine);
    }
  }
  flush();
  return blocks;
}

export function parseSuggestedLargeAreasResponse(rawText, areaByCode = new Map()) {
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
        reason: sanitizePlainNote(m[2] || '', 36),
      });
    }
    return list;
  }

  for (const lines of charLineBlocks) {
    let name = '';
    let aliases = [];
    let workKind = '';
    let profile = '';
    let rawHomeLine = '';
    let rawSchoolLine = '', rawLegacyLine = '', rawWorkLine = '';
    let rawLeisureLine = '';
    let rawAreaLine = '';
    for (const line of lines) {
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
      if (workKind === '学校' || (!workKind && SCHOOL_KEYWORD_RE.test(profile))) rawSchoolLine ||= rawLegacyLine;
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

    const fallbackKey = recommendations[0]?.areaKey;
    const homeAreaKeys = homeRecs.length ? homeRecs.map(r=>r.areaKey) : (!rawHomeLine && !rawSchoolLine && !rawWorkLine && !rawLeisureLine && fallbackKey ? [fallbackKey] : []);
    const schoolAreaKeys = schoolRecs.map(r=>r.areaKey);
    const workAreaKeys = workRecs.map(r=>r.areaKey);
    const leisureAreaKeys = leisureRecs.map(r=>r.areaKey);

    characters.push({
      name,
      ...(aliases.length ? { aliases } : {}),
      profile,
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
  return { warn, characters, recommendedAreaKeys };
}

export function buildAreaSuggestionMessages(input) {
  const dossier = steppedDossierParts(input);
  const areaCatalogText = formatSelectedLargeAreasCatalog(input.selectedAreas);
  return [
    { role: 'system', content: taskSystemPrompt(input.settings, 'castAreas') },
    makeSlottedMessage('user',[...dossier, `【所选范围大生活带目录（含一句话介绍）】\n${areaCatalogText}`], '\n\n'),
  ];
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
  includeCardBio = false,
  includePersona = false,
  persona = null,
  selectedAreas = [],
  userHint = '',
  fetcher = globalThis.fetch,
  customSender = null,
  signal = null,
  onProgress = null,
} = {}) {
  if (!selectedAreas.length) {
    throw new Error('请先在地区范围里勾选至少一个市区或大生活带。');
  }
  const hasAnyCharInput = characterEntries.length > 0
    || Boolean(String(customSummaryText || '').trim())
    || (includeCardBio && cards.some(c => c.description || c.personality || c.scenario || !c.isContainer))
    || (includePersona && persona?.name);
  if (!hasAnyCharInput) {
    throw new Error('请先勾选想分析的角色条目、填写自拟大总结，或勾选角色卡本体／玩家人设。');
  }

  const areaByCode = new Map(selectedAreas.map(a => [a.code, a]));

  const reply = await sendSubApiRequest({
    context,
    config: subApiConfig,
    apiKey,
    messages: buildAreaSuggestionMessages({ settings, cards, worldEntries, characterEntries, customSummaryText,
      includeCardBio, includePersona, persona, userHint, selectedAreas }),
    requireEndMarker: false,
    allowWarnOnly: true,
    onProgress,
    fetcher,
    customSender,
    signal,
  });

  const parsed = parseSuggestedLargeAreasResponse(reply.text, areaByCode);
  const hasEndMarker = /===\s*END\s*===/iu.test(reply.text);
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
