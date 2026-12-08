// Stepped candidate proposals, selected anchors and per-character merge.
import { isContainerCardName } from './cast-character-reader.js';
import { sendSubApiRequest } from './sub-api-client.js';
import { cleanName, foldKey, buildStandardAnchorPath, promoteHomeAnchorEntity } from './cast-anchor-spatial-catalog.js';
import { sanitizePlainNote } from './cast-anchor-worldbook.js';
import { buildHybridAreaDrilldownDirectory } from './cast-anchor-region-directory.js';
import { splitStructuredCharacterBlocks } from './cast-anchor-area-suggestion.js';
import { parseAnchorSlotLine, inferWorkOrSchoolKind } from './cast-anchor-plan.js';

export const STEPPED_CANDIDATES_PROPOSE_PROMPT = [
  '你是角色生活空间选址助手。请根据下方【待选址角色画像与设定】和已下钻展开的【候选片区小生活带与正式地点清单】，为每名角色的「住处」「上学或工作地点」「休闲常去处」分别提供 2～3 个贴合人设的候选点供玩家挑选。',
  '',
  '选址颗粒度与候选规则：',
  '1. 住处候选（提供 2～3 个不同侧重的候选）：普通民宅公寓不在单店库内，必须从【小生活带/街区（B编号）或车站节点】中挑选最符合角色居住档次的锚点，附上 14 字内居住形态与贴合理由（如“离站步行七分钟的安静木造公寓”），严禁把住处绑进商铺、餐馆、学校或公园单店。',
  '2. 单位类型与学校/工作候选（先填 `单位类型: 学校` 或 `工作` 或 `无`；若非“无”，提供 1～3 个候选）：若清单里有吻合的实名学校、大学、场馆或打工店铺，优先选该具体点位（P编号）；若是虚构学校或架空公司（如“总武高中”），可投影选定清单中最贴合的真实学校或所在小生活带（P/B编号），并在备注前加上 `故事称呼=虚构校名/单位名 | `（例如：`P005 | 故事称呼=总武高中 | 临海填海区公立高中原型`）。',
  '3. 常去候选（提供 2～4 个不同风味的休闲兴趣点候选）：角色放学下班或周末常去的书店、咖啡馆、商场、公园、商店街、食堂酒场等，优先选具体场所（P编号），附上 14 字内平时去做什么。',
  '4. 每名角色必须独立占一段 `=== CANDIDATES ===` 至 `=== END ===`，严禁把多名角色的住处或学校混进同一角色名下；内部思考请保持简明扼要，不要过度展开长篇推理，优先保证所有角色完整输出。',
  '5. 语言要求：所有备注统一用干净自然的现代白话，禁用文言词与方言词。',
  '',
  '严格按下面的纯文本块格式输出（只填清单中真实存在的 B/P 编号，不要输出多余解释）：',
  '',
  '=== CANDIDATES ===',
  '角色全名: ',
  '常用简称: （逗号分隔，没有填 无）',
  '单位类型: 学校',
  '住处候选1: B01 | 14字内居住形态与贴合理由',
  '住处候选2: B02 | 14字内居住形态与贴合理由',
  '学校或工作候选1: P005 | 故事称呼=原设校名（实名相同时可省略） | 14字内贴合理由',
  '学校或工作候选2: B01 | 14字内备选校区或办公街区理由',
  '常去候选1: P002 | 14字内日常休闲习惯',
  '常去候选2: P008 | 14字内日常休闲习惯',
  '常去候选3: P011 | 14字内日常休闲习惯',
  '=== END ===',
].join('\n');

export async function parseProposedCandidatesResponse(rawText, validNodeMap = new Map(), {
  catalog = null,
  data = {},
  targetProfiles = [],
} = {}) {
  const text = String(rawText || '').trim();
  const charLineBlocks = splitStructuredCharacterBlocks(text);
  const profileByKey = new Map((targetProfiles || []).map(c => [foldKey(c.name) || c.name, c]));
  const subzoneFallback = [...validNodeMap.values()].find(n => n.kind === 'subzone') || [...validNodeMap.values()][0] || null;
  const venueFallback = [...validNodeMap.values()].find(n => n.kind === 'venue') || subzoneFallback;

  async function resolveCandidateLine(rawValue, { isHome = false } = {}) {
    const slot = parseAnchorSlotLine(rawValue);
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
      code: slot.code,
      entityId: finalEntity.id || '',
      placeName: cleanName(finalEntity),
      path,
      ...(storyName ? { storyName } : {}),
      note: sanitizePlainNote(rawNote, 22),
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
    let aliases = [];
    let rawWorkKind = '';
    const rawHomes = [];
    const rawWorks = [];
    const rawHangouts = [];

    for (const line of lines) {
      const mName = /^角色全名\s*[:：]\s*(.+)$/u.exec(line);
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
      const mWork = /^(?:学校或工作|学校|工作)(?:候选\s*\d*)?\s*[:：]\s*(.+)$/u.exec(line);
      if (mWork) { rawWorks.push(mWork[1].trim()); continue; }
      const mHang = /^常去(?:处)?(?:候选\s*\d*|\s*\d+)?\s*[:：]\s*(.+)$/u.exec(line);
      if (mHang) { rawHangouts.push(mHang[1].trim()); continue; }
    }

    if (!name || isContainerCardName(name)) continue;
    const prof = profileByKey.get(foldKey(name) || name);

    const homeCandidates = dedupCandidates(
      (await Promise.all(rawHomes.map(r => resolveCandidateLine(r, { isHome: true })))).filter(Boolean)
    );
    if (!homeCandidates.length && subzoneFallback) {
      const fb = await resolveCandidateLine(`${subzoneFallback.code} | 日常居住的街区公寓`, { isHome: true });
      if (fb) homeCandidates.push(fb);
    }

    const workCandidates = dedupCandidates(
      (await Promise.all(rawWorks.map(r => resolveCandidateLine(r, { isHome: false })))).filter(Boolean)
    );

    let workKind = '无';
    if (/学校/u.test(rawWorkKind)) workKind = '学校';
    else if (/工作/u.test(rawWorkKind)) workKind = '工作';
    else if (workCandidates.length) {
      const firstNode = validNodeMap.get(workCandidates[0].code);
      workKind = inferWorkOrSchoolKind(firstNode?.entity, workCandidates[0].note, prof?.profile || '');
    }
    if (!workCandidates.length) workKind = '无';

    const hangoutCandidates = dedupCandidates(
      (await Promise.all(rawHangouts.map(r => resolveCandidateLine(r, { isHome: false })))).filter(Boolean)
    );
    if (!hangoutCandidates.length && venueFallback) {
      const fb = await resolveCandidateLine(`${venueFallback.code} | 休息日顺路常去的地方`, { isHome: false });
      if (fb) hangoutCandidates.push(fb);
    }

    const resolvedName = prof?.name || name;
    const dedupCharKey = foldKey(resolvedName) || resolvedName;
    // Skip truncated tail stubs that have a character header line but zero actual B/P candidate lines
    if (!rawHomes.length && !rawWorks.length && !rawHangouts.length) continue;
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
      workKind,
      homeCandidates,
      selectedHomeIdx: 0,
      workCandidates,
      selectedWorkIdx: 0,
      hangoutCandidates,
      selectedHangoutIndices: hangoutCandidates.length >= 2 ? [0, 1] : (hangoutCandidates.length === 1 ? [0] : []),
    });
  }

  return results;
}

export async function proposeCharacterAnchorCandidates({
  context = null,
  catalog,
  data = {},
  subApiConfig = {},
  apiKey = undefined,
  readBatchApi = () => ({config:subApiConfig, apiKey}),
  targetCharacters = [],
  characterDossierText = '',
  selectedAreas = [],
  userFeedback = '',
  maxTokenBudget = 22000,
  fetcher = globalThis.fetch,
  customSender = null,
  signal = null,
  onProgress = null,
} = {}) {
  if (!selectedAreas.length) {
    throw new Error('请先勾选至少 1 个要下钻的大生活带。');
  }

  const allTargets = Array.isArray(targetCharacters) ? targetCharacters : [];
  // When 4+ characters are queued at once, split into mini-batches of 2 characters per request
  // and scope each mini-batch's drilldown directory strictly to those characters' bound areas!
  // This prevents cross-character place leakage AND stops thinking models from exhausting 8192 tokens.
  const batchSize = allTargets.length > 3 ? 2 : Math.max(1, allTargets.length || 1);
  const batches = [];
  if (allTargets.length > 0) {
    for (let i = 0; i < allTargets.length; i += batchSize) {
      batches.push(allTargets.slice(i, i + batchSize));
    }
  } else {
    batches.push([]);
  }

  const areaByKey = new Map(selectedAreas.map(a => [a.areaKey, a]));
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

    // Scope drilldown areas to this mini-batch's own bound areas if available
    const batchAreaKeySet = new Set();
    for (const c of batchChars) {
      if (Array.isArray(c.boundAreaKeys)) {
        for (const ak of c.boundAreaKeys) {
          if (areaByKey.has(ak)) batchAreaKeySet.add(ak);
        }
      }
    }
    const batchAreas = batchAreaKeySet.size > 0
      ? [...batchAreaKeySet].map(k => areaByKey.get(k)).filter(Boolean)
      : selectedAreas;
    for (const a of batchAreas) totalAreaSet.add(a.areaKey || a.label);

    const drilldown = await buildHybridAreaDrilldownDirectory(catalog, batchAreas, {
      data,
      hintText: `${batchChars.map(c => `${c.name} ${c.profile || ''}`).join('\n')}\n${characterDossierText}\n${userFeedback}`,
      maxTokenBudget,
    });
    totalSubzones += drilldown.stats?.subzoneCount || 0;
    maxEstTokens = Math.max(maxEstTokens, drilldown.stats?.estTokens || 0);

    const profileLines = batchChars
      .map(c => {
        const bound = Array.isArray(c.boundAreaLabels) && c.boundAreaLabels.length
          ? `（指定下钻大生活带：${c.boundAreaLabels.join('、')}）`
          : '';
        return `- ${c.name}${c.profile ? `：${c.profile}` : ''}${bound}`;
      })
      .join('\n');
    const feedbackSection = String(userFeedback || '').trim()
      ? `\n\n【玩家具体选址要求（必须优先满足）】\n${String(userFeedback).trim()}`
      : '';

    const userContent = [
      '【本次待选址角色画像与设定（请只为以下角色生成独立候选块，每人一段 === CANDIDATES === ... === END ===）】',
      profileLines || '（请根据下方角色设定提取）',
      characterDossierText ? `\n${characterDossierText}` : '',
      feedbackSection,
      '',
      '====================',
      '',
      '【候选片区小生活带与正式地点清单】',
      drilldown.text,
    ].filter(Boolean).join('\n');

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
        messages: [
          { role: 'system', content: STEPPED_CANDIDATES_PROPOSE_PROMPT },
          { role: 'user', content: userContent },
        ],
        maxTokens: 8192,
        requireEndMarker: false,
        stream: typeof onProgress === 'function',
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
      if (!/===\s*END\s*===/iu.test(reply.text || '')) {
        anyTruncated = true;
      }

      const parsedBatch = await parseProposedCandidatesResponse(reply.text, drilldown.nodeByCode, {
        catalog,
        data,
        targetProfiles: batchChars.length ? batchChars : allTargets,
      });
      const batchAllow = batches.length > 1 && batchChars.length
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
        });
        const batchAllow = batches.length > 1 && batchChars.length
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
  const homePick = candRecord.homeCandidates?.[candRecord.selectedHomeIdx ?? 0] || candRecord.homeCandidates?.[0] || null;
  const workPick = candRecord.workKind === '无'
    ? null
    : (candRecord.workCandidates?.[candRecord.selectedWorkIdx ?? 0] || candRecord.workCandidates?.[0] || null);
  const hangIndices = Array.isArray(candRecord.selectedHangoutIndices)
    ? candRecord.selectedHangoutIndices
    : [0];
  const hangouts = hangIndices
    .map(i => candRecord.hangoutCandidates?.[i])
    .filter(Boolean)
    .slice(0, 2)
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
    workKind: workPick ? (candRecord.workKind === '学校' ? '学校' : '工作') : '无',
    workOrSchool: workPick ? { ...workPick } : null,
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
      workKind: c?.workOrSchool ? (c.workKind === '学校' ? '学校' : '工作') : '无',
      workOrSchool: c?.workOrSchool ? { ...c.workOrSchool } : null,
      hangouts: Array.isArray(c?.hangouts) ? c.hangouts.filter(Boolean).slice(0, 2).map(h => ({ ...h })) : [],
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
      workKind: rawIn.workOrSchool ? (rawIn.workKind === '学校' ? '学校' : '工作') : '无',
      workOrSchool: rawIn.workOrSchool ? { ...rawIn.workOrSchool } : null,
      hangouts: Array.isArray(rawIn.hangouts) ? rawIn.hangouts.filter(Boolean).slice(0, 2).map(h => ({ ...h })) : [],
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
