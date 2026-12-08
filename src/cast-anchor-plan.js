// Original adaptive two- or three-step character anchor planner.
import { isContainerCardName, readActiveCastCharacters } from './cast-character-reader.js';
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

export const LOCKED_ANCHOR_HOP1_PROMPT = [
  '你是角色生活空间规划助手。请阅读下方的【角色卡与世界书资料】和【当前可用地区大生活带目录】，识别本卡需要追踪的核心登场角色（忽略纯背景路人；如果主卡名称本身是“旁白/模拟器/群像舞台”这类非人物容器，请忽略容器名，只提取故事里实际登场的核心人物），为每名角色规划日常活动大区。',
  '',
  '规则：',
  '1. 原设优先：如果资料里已经明确写明某角色居住、上学、工作或常去的真实日本街区与店铺，优先在目录里匹配对应的大生活带；如果原设明确锁定的城市不在当前目录内，在 `WARN:` 行如实说明，不要强行乱配。',
  '2. 人设契合：原设没有指定具体地名时，结合角色的年龄身份、经济条件（租房居住档次）、上学上班合理距离和兴趣爱好，从目录里挑选 1～3 个最合适的大生活带编号（涵盖居住、上学或工作、休闲方向；生活圈集中的角色选 1～2 个就可以）。',
  '3. 严格按下面的纯文本块格式输出，只填目录里真实存在的编号，使用干净平实的现代白话，不要写多余解释：',
  '',
  'WARN: 无（如果有跨地区冲突就写具体说明）',
  '=== CHAR ===',
  '角色全名: ',
  '画像提炼: （30字内概括身份、居住经济档次、日常作息和核心爱好，并注明原设有没有指定具体地名）',
  '候选大带: A01, A05',
  '=== END ===',
].join('\n');

export const LOCKED_ANCHOR_SUBZONE_PROMPT = [
  '候选大生活带下辖点位比较多，请先根据【角色画像提炼】和下方【超大带下属小生活带目录】，为对应角色缩小范围，挑选 1～3 个最合适的小生活带编号（只填真实存在的 B 编号，不要写多余解释）：',
  '',
  '=== SUBZONE ===',
  '角色全名: ',
  '候选小带: B02, B07',
  '=== END ===',
].join('\n');

export const LOCKED_ANCHOR_HOP2_PROMPT = [
  '请根据【角色画像提炼】和下方展开的【候选区域小生活带及下辖地点目录】，为每名角色绑定日常常驻据点。',
  '',
  '选址颗粒度规则：',
  '1. 住处（必填 1 处）：普通民宅公寓不在单店库内，必须选择最符合角色居住档次的【小生活带、住宅街或车站周边】编号作为地理锚点，并在备注里用 12 字内写明建筑居住形态（如“离车站步行八分钟的木造公寓”），严禁把住处绑进商铺、餐馆或公园单店节点。',
  '2. 学校或工作（选填 0～1 处，没有固定单位可填“无”）：如果目录里有完全吻合的实名高校、场馆或角色打工的具体店铺，直接选该【具体点位】编号；如果是普通架空公司或虚构学校，选择所在【小生活带、办公街区或最近车站】编号并备注单位形态。',
  '3. 常去处（必填 1～2 处）：角色下班放学或休息日常去的场所（如咖啡馆、食堂酒场、书店、商业设施、公园、商店街等），优先选择【具体单店或场馆】编号，并在备注里用 12 字内写明平时去做什么。',
  '4. 原设已经点名的具体街区或店铺如果在目录里存在，必须优先命中。',
  '5. 语言要求：备注统一使用干净平实的现代标准白话，禁用文言字词（如“栖身”“寻觅”“距站”“任职”）与方言土语（如“歇脚”“揣着”“琢磨”）。',
  '',
  '严格按下面的纯文本块格式输出（只填编号与简短备注，由系统自动还原标准路径）：',
  '',
  '=== ANCHOR ===',
  '角色全名: ',
  '住处: 节点编号 | 12字内居住形态备注',
  '学校或工作: 节点编号 | 12字内身份或单位备注（没有就填 无）',
  '常去1: 节点编号 | 12字内日常习惯备注',
  '常去2: 节点编号 | 12字内日常习惯备注（没有就填 无）',
  '=== END ===',
].join('\n');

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
  const codeMatch = /\b([ABP]\d+)\b/i.exec(parts[0] || '');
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
  const subzoneFallback = [...validNodeMap.values()].find(n => n.kind === 'subzone') || [...validNodeMap.values()][0] || null;
  const venueFallback = [...validNodeMap.values()].find(n => n.kind === 'venue') || subzoneFallback;

  const results = [];

  async function resolveSlot(slot, { isHome = false } = {}) {
    if (!slot) return null;
    const node = validNodeMap.get(slot.code) || (isHome ? subzoneFallback : null);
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
      path,
      note: slot.note,
      ...(promotedFrom ? { promotedFrom } : {}),
    };
  }

  for (const match of text.matchAll(blockRe)) {
    const body = match[1] || '';
    let name = '';
    let rawHome = '';
    let rawWork = '';
    let rawHang1 = '';
    let rawHang2 = '';

    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const mName = /^角色全名\s*[:：]\s*(.+)$/u.exec(line);
      if (mName) { name = mName[1].trim(); continue; }
      const mHome = /^住处\s*[:：]\s*(.+)$/u.exec(line);
      if (mHome) { rawHome = mHome[1].trim(); continue; }
      const mWork = /^(?:学校或工作|学校|工作)\s*[:：]\s*(.+)$/u.exec(line);
      if (mWork) { rawWork = mWork[1].trim(); continue; }
      const mH1 = /^常去\s*1?\s*[:：]\s*(.+)$/u.exec(line);
      if (mH1 && !rawHang1) { rawHang1 = mH1[1].trim(); continue; }
      const mH2 = /^常去\s*2\s*[:：]\s*(.+)$/u.exec(line);
      if (mH2) { rawHang2 = mH2[1].trim(); continue; }
    }

    if (!name || isContainerCardName(name)) continue;
    const profRecord = profileByKey.get(foldKey(name) || name);

    let home = await resolveSlot(parseAnchorSlotLine(rawHome), { isHome: true });
    if (!home && subzoneFallback) {
      home = await resolveSlot({ code: subzoneFallback.code, note: '日常居住的公寓周边' }, { isHome: true });
    }

    const workParsed = parseAnchorSlotLine(rawWork);
    const workNode = workParsed ? validNodeMap.get(workParsed.code) : null;
    const workOrSchool = await resolveSlot(workParsed, { isHome: false });
    const workKind = workOrSchool
      ? inferWorkOrSchoolKind(workNode?.entity, workOrSchool.note, profRecord?.profile || '')
      : '无';

    const hangouts = [];
    const h1 = await resolveSlot(parseAnchorSlotLine(rawHang1), { isHome: false });
    if (h1) hangouts.push(h1);
    const h2 = await resolveSlot(parseAnchorSlotLine(rawHang2), { isHome: false });
    if (h2 && (!h1 || h2.path !== h1.path)) hangouts.push(h2);
    if (!hangouts.length && venueFallback) {
      const fb = await resolveSlot({ code: venueFallback.code, note: '休息日顺路常去的地方' }, { isHome: false });
      if (fb) hangouts.push(fb);
    }

    results.push({
      name: profRecord?.name || name,
      profile: profRecord?.profile || '',
      home,
      workKind,
      workOrSchool,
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
  subApiConfig = {},
  apiKey = undefined,
  readBatchApi = () => ({config:subApiConfig, apiKey}),
  includePersona = false,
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
        String(customDossierText).trim(),
        Array.isArray(previousAnchors) && previousAnchors.length
          ? `### 上一版选址草稿（供按玩家意见调整参考）\n${buildAnchorWorldbookEntryText(previousAnchors)}`
          : '',
        String(userFeedback || '').trim()
          ? `### 玩家补充调整意见（本轮必须优先按此意见调整选址与备注）\n${String(userFeedback).trim()}`
          : '',
      ].filter(Boolean).join('\n\n====================\n\n')
    : assembleCharacterDossierText(castSnapshot, {
        includePersona,
        userFeedback,
        previousAnchors,
      });
  const spatialCatalog = await buildSpatialAnchorCatalog(catalog, {
    data,
    rawHintText: dossierText,
  });

  if (!spatialCatalog.areaEntries.length) {
    throw new Error('当前地图包尚未加载可用的地区生活带目录，请先确认已安装地区资料包。');
  }

  const hop1CatalogText = spatialCatalog.formatHop1CatalogText();
  onProgress?.({ stage: 'hop1', label: '正在分析角色生活圈与日常活动大区…' });

  const hop1Reply = await sendSubApiRequest({
    context,
    ...readBatchApi(),
    messages: [
      { role: 'system', content: LOCKED_ANCHOR_HOP1_PROMPT },
      {
        role: 'user',
        content: `【角色卡与世界书资料】\n${dossierText}\n\n【当前可用地区大生活带目录】\n${hop1CatalogText}`,
      },
    ],
    maxTokens: 8192,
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
    const feedbackSuffix = String(userFeedback || '').trim()
      ? `\n\n【玩家补充调整意见】\n${String(userFeedback).trim()}`
      : '';

    const subzoneReply = await sendSubApiRequest({
      context,
      ...readBatchApi(),
      messages: [
        { role: 'system', content: LOCKED_ANCHOR_SUBZONE_PROMPT },
        {
          role: 'user',
          content: `【角色画像提炼】\n${affectedProfilesText}${feedbackSuffix}\n\n【超大带下属小生活带目录】\n${megaPrep.text}`,
        },
      ],
      maxTokens: 8192,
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

  onProgress?.({ stage: 'hop2', label: '正在为每名角色匹配住处、学校或工作与常去场所…' });
  const hop2Directory = await spatialCatalog.prepareHop2Directory(chosenSubzones);
  const allProfilesText = hop1Parsed.characters
    .map(c => `- ${c.name}：${c.profile || '按原设匹配'}`)
    .join('\n');
  const hop2FeedbackBlock = String(userFeedback || '').trim()
    ? `\n\n【玩家补充调整意见（必须优先满足）】\n${String(userFeedback).trim()}`
    : '';

  const hop2Reply = await sendSubApiRequest({
    context,
    ...readBatchApi(),
    messages: [
      { role: 'system', content: LOCKED_ANCHOR_HOP2_PROMPT },
      {
        role: 'user',
        content: `【角色画像提炼】\n${allProfilesText}${hop2FeedbackBlock}\n\n【候选区域小生活带及下辖地点目录】\n${hop2Directory.text}`,
      },
    ],
    maxTokens: 8192,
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
