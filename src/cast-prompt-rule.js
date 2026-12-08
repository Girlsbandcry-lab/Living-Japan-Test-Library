// Phase 2 Step 1A: Verbatim locked {{ljworldcast}} static rule macro & outbound memory cast-tag trimmer.
export const LJWORLD_CAST_MACRO_NAME = 'ljworldcast';

// Verbatim locked prompt text from TASK_Phase2_001 Section 11 (三).1 — DO NOT ALTER ANY CHARACTER!
const LJWORLD_CAST_RULE_HEAD = `<ljworld_cast_rule>
[角色位置与场外平行动态]
正文结束后（如果有其他附加栏就放在它们前面），另起一行输出 \`<ljworld_cast>\` 标签，按 \`角色全名 | 地点路径 | 当前状态与动向\` 同步在场和场外角色的实况（一行一人，角色名必须和设定里的标准全名一致，不要填简称或外号）：

1. 收录范围：每次最多记录 3～5 名角色，包括本轮主场景的在场角色，以及本轮没出场但近期和剧情有关（近 5～8 轮内出场过、提到过或和当前主线有牵连）的角色；连续多轮完全脱离主线的边缘角色省略不写，全场没有相关角色时跳过这一块（只记录故事里真实登场的角色，不要记录旁白或系统容器名）。
2. 地点路径与日常流转：
   - 在本轮主场景（也就是 \`<time_loc>\` 当前具体现场）的角色，地点填 \`在场\`（和主视角人物结伴行动时填 \`同行\` 也可以）；同在一个街区但已经分头进入不同场所时，分别写出各自的具体地点。
   - 场外角色结合当前时间、星期、天气、前文余波以及已知的角色常驻据点（或前文已经确定的活动地点），按从大到小的层级填写真实具体的街区、车站或店铺标准路径，不要只填“家里”“学校”“公司”这类指代词，也不要只写到市区町村大框。
   - 只有剧情本身处于失联或刻意留白悬念、连后台也不适合点明位置时，地点才填 \`位置未明\`。
3. 叙事信息隔离：尾签只作为后台客观状态参考，不属于当前主场景画面，也不是故事内角色的已知信息；下一轮续写时，除非通过通讯联络、别人转述、碰面或符合世界观的合理途径，主场景人物（包括登场时的 {{user}}）和场外角色都不能凭空知道对方还不知道的动态（纯第三人称或上帝视角叙事正常切换主镜头时不受限制，但故事内人物之间仍然要守住信息边界）。
4. 空间自洽与防强行凑场：角色从尾签地点前往新地点时，移动距离要和经过的时间基本合拍（有符合世界观的特殊移动能力的情况除外）；时间不够赶到时，应该留在原处、还在路上或只保持远程联络，不能无视距离凭空瞬移、无缘无故强行出场或强行凑巧偶遇。
5. 轻量后台尺度：第三栏用 1 句简练干净的现代白话写清角色现在的行动、情绪或和前文的轻微余波；后台变化点到为止，不写成长篇番外，不在后台制造强行扭转主线的重大转折（如果 {{user}} 作为故事角色登场，也不要替 {{user}} 做决定）。`;

const LJWORLD_CAST_RULE_ITEM6 = `6. 角色独立生活：角色有独立的人格和个人生活，有各自的家、工作或学业、兴趣爱好和画面外社交圈，没谁离不开谁；场外行动顺着自己的日程和处境走，不用事事围绕主视角人物（或 {{user}}）转，也不用一直留在原地等待。`;

const LJWORLD_CAST_RULE_EXAMPLE = `输出示例：
<ljworld_cast>
佐藤葵 | 在场 | 站在检票口旁边低头查看列车换乘时刻表
高桥莲 | 东京都·新宿区·新宿东口一带·纪伊国屋书店新宿本店 | 下班顺路在书店三楼翻找新书，手机调成静音放在大衣口袋里
宫崎凛 | 东京都·杉并区·高圆寺纯情商店街 | 买完晚餐食材撑伞往住处走，正在给朋友发消息约周末看展
</ljworld_cast>
</ljworld_cast_rule>`;

export function clampCastHistoryKeepTurns(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 4;
  return Math.min(5, Math.max(3, Math.round(num)));
}

export function normalizeCastRuleDepth(value) {
  return Number(value) === 2 ? 2 : 4;
}

export function isCastMacroActive(settings = {}) {
  if (!settings || settings.masterEnabled === false) return false;
  if (settings.castTrackingEnabled === false) return false;
  if (settings.castSourceMode === 'sub_api') return false;
  return true;
}

export function buildLjworldCastRulePrompt(settings = {}) {
  if (!isCastMacroActive(settings)) return '';
  const includeItem6 = settings.castIndependentLifeHint !== false;
  const body = includeItem6
    ? `${LJWORLD_CAST_RULE_HEAD}\n${LJWORLD_CAST_RULE_ITEM6}`
    : LJWORLD_CAST_RULE_HEAD;
  return `${body}\n\n${LJWORLD_CAST_RULE_EXAMPLE}`;
}

const RULE_BLOCK_RE = /<ljworld_cast_rule\b[^>]*>[\s\S]*?<\/ljworld_cast_rule>/giu;
const CAST_BLOCK_RE = /<ljworld_cast\b[^>]*>[\s\S]*?<\/ljworld_cast>/giu;

function withProtectedRuleBlocks(text, transform) {
  if (typeof text !== 'string' || !text.includes('ljworld_cast')) return text;
  const saved = [];
  const masked = text.replace(RULE_BLOCK_RE, match => {
    const token = `\u0000LJCAST_RULE_${saved.length}\u0000`;
    saved.push(match);
    return token;
  });
  const updated = transform(masked);
  if (!saved.length) return updated;
  return updated.replace(/\u0000LJCAST_RULE_(\d+)\u0000/g, (_, idx) => saved[Number(idx)] ?? '');
}

export function hasStandaloneCastTag(text) {
  if (typeof text !== 'string' || !/ljworld_cast/i.test(text)) return false;
  let found = false;
  withProtectedRuleBlocks(text, masked => {
    CAST_BLOCK_RE.lastIndex = 0;
    found = CAST_BLOCK_RE.test(masked);
    return masked;
  });
  return found;
}

export function stripStandaloneCastTags(text) {
  if (typeof text !== 'string' || !/ljworld_cast/i.test(text)) return text;
  return withProtectedRuleBlocks(text, masked =>
    masked
      .replace(/[ \t]*\r?\n?<ljworld_cast\b[^>]*>[\s\S]*?<\/ljworld_cast>[ \t]*/giu, '')
      .replace(/\n{3,}/g, '\n\n')
      .trimEnd()
  );
}

function messageTextHasCast(content) {
  if (typeof content === 'string') return hasStandaloneCastTag(content);
  if (Array.isArray(content)) {
    return content.some(part => typeof part?.text === 'string' && hasStandaloneCastTag(part.text));
  }
  return false;
}

function stripMessageContentCast(content) {
  if (typeof content === 'string') return stripStandaloneCastTags(content);
  if (Array.isArray(content)) {
    return content.map(part => (
      part && typeof part === 'object' && typeof part.text === 'string' && hasStandaloneCastTag(part.text)
        ? { ...part, text: stripStandaloneCastTags(part.text) }
        : part
    ));
  }
  return content;
}

// Trims <ljworld_cast> blocks from older assistant turns in the outbound Chat Completion memory array ONLY.
// Never mutates context.chat or .jsonl history; shallow-clones modified message objects in place.
// When stripAll === true (e.g. castSourceMode === 'sub_api'), strips all historical <ljworld_cast> tags in memory so the main LLM never few-shot imitates old tags.
export function trimHistoricalCastTagsFromMessages(chatMessages, keepTurns = 4, { stripAll = false } = {}) {
  if (!Array.isArray(chatMessages) || !chatMessages.length) return 0;
  const limit = stripAll ? 0 : clampCastHistoryKeepTurns(keepTurns);
  let seen = 0;
  let trimmedCount = 0;
  for (let i = chatMessages.length - 1; i >= 0; i--) {
    const msg = chatMessages[i];
    if (!msg || typeof msg !== 'object') continue;
    const role = msg.role || (msg.is_user === false ? 'assistant' : msg.is_user === true ? 'user' : '');
    if (role !== 'assistant') continue;
    const rawContent = msg.content !== undefined ? msg.content : msg.mes;
    if (!messageTextHasCast(rawContent)) continue;
    seen += 1;
    if (seen <= limit) continue;
    trimmedCount += 1;
    if (msg.content !== undefined) {
      chatMessages[i] = { ...msg, content: stripMessageContentCast(msg.content) };
    } else if (typeof msg.mes === 'string') {
      chatMessages[i] = { ...msg, mes: stripStandaloneCastTags(msg.mes) };
    }
  }
  return trimmedCount;
}

// Trims older <ljworld_cast> blocks from flattened Text Completion prompt strings while protecting <ljworld_cast_rule>.
export function trimHistoricalCastTagsFromPromptText(promptText, keepTurns = 4, { stripAll = false } = {}) {
  if (typeof promptText !== 'string' || !/ljworld_cast/i.test(promptText)) return promptText;
  const limit = stripAll ? 0 : clampCastHistoryKeepTurns(keepTurns);
  return withProtectedRuleBlocks(promptText, masked => {
    const matches = [...masked.matchAll(/<ljworld_cast\b[^>]*>[\s\S]*?<\/ljworld_cast>/giu)];
    if (matches.length <= limit) return masked;
    const dropCount = matches.length - limit;
    let out = '';
    let cursor = 0;
    for (let i = 0; i < dropCount; i++) {
      const m = matches[i];
      let start = m.index;
      while (start > cursor && (masked[start - 1] === ' ' || masked[start - 1] === '\t')) start--;
      if (start > cursor && masked[start - 1] === '\n') {
        start--;
        if (start > cursor && masked[start - 1] === '\r') start--;
      }
      out += masked.slice(cursor, start);
      cursor = m.index + m[0].length;
    }
    out += masked.slice(cursor);
    return out;
  });
}
