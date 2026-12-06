import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';
import { validateContentFile } from '../src/content-file.js';
import { validateComponentFile } from '../src/portable-components.js';

// Round 31 final copy. Changing either half must be an explicit editorial decision.
const approvedWrappers = {
  "background": {
    "label": "背景（默认）",
    "top": "下面是相关的时令、地点与周边环境资料，只作客观背景参考，不代表人物此刻就在某个具体地点或时间。请只挑选和当前上下文一致的细节自然带入描写，用不上的部分直接忽略。",
    "bottom": "这些资料只是背景备查：不要照搬资料里的短句腔调或罗列店名清单，不要把其他空间或时段的细节串进当前画面，也不要为了用上资料而拖慢剧情节奏或替人物决定行动。"
  },
  "brief": {
    "label": "简写",
    "top": "下面是当前场景相关的时令、地点与周边环境资料，这里只需要用最简练的笔墨交代环境。请只挑一两处最贴合当下情节的细节，顺着当前的叙述、人物动作或对话简短带过，其余内容直接忽略。",
    "bottom": "保持干脆利落的推进节奏：不要单独分段描写环境，不要照搬资料原句或罗列店名清单，不要把其他空间或时段的细节串进当前画面，也不要因为这些资料分出无关话题或替人物增加额外行动。"
  },
  "standard": {
    "label": "标准",
    "top": "下面是当前场景相关的时令、地点与周边环境资料，用来补足场面的真实生活感。请挑选和当前时间、地点、情节一致的天气感受、空间环境与现场细节，自然融进场景叙述与人物的日常举动中；用不上的内容直接忽略。",
    "bottom": "这些资料只是当前场面的环境素材，不是必须逐条用上的清单：不要照搬资料里的短句腔调或罗列店名，不要把其他空间或时段的细节串进当前画面，也不要为了用上资料而拖慢节奏或替人物决定下一步行动。"
  },
  "detailed": {
    "label": "细写",
    "top": "下面是当前场景相关的时令、地点与周边环境资料。当前适合放慢节奏，把所在场面的环境与氛围写得更细致具体。请结合人物在现场的视线与活动范围，挑选互相协调的天气光线、空间布局与周围日常细节，有层次地写出具体的现场感；用不上的内容直接忽略。",
    "bottom": "细写的重点是把当前场面写具体、写扎实，而不是堆砌资料或改动情节走向：不要照搬资料原句或成串罗列店名，不要把人物还没走到或其他时段的细节放进画面，也不要为了写环境而拖停剧情，或替人物改变原有的行动方向。"
  },
  "guided": {
    "label": "引导",
    "top": "下面是相关的时令、地点、周边场所与节庆活动资料，可直接用来辅助构思并往前推进情节。在自然带出当前环境质感的同时，允许人物结合当下的天气变化、时间段、周边可去的场所或当期活动，主动决定接下来的去向、顺势转换场景，或者由此引出符合日常逻辑的新行动与后续发展。",
    "bottom": "请让环境触发的行动与转场自然服务于故事推进，而不是生硬堆砌设定：每次只挑最契合当前人物关系与前文脉络的一两处去处、天气或活动顺势展开，不要照搬资料腔调或罗列备选店名清单，不要混入不合当前时空的内容，也不要脱离前文硬造突兀的转折。"
  }
};

const runtime = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url), 'utf8'));

test('五档框架文案（含标点与档名）与工单逐字一致', () => {
  assert.deepEqual(runtime.wrappers, approvedWrappers);
});

test('五档只改变外围说明，实际资料、内外标签及个人文案优先级均可核对', () => {
  const library = {
    categories: { fair: { id: 'fair', name: '展览', layer: 'IN', activationKeywords: ['五月花展'] } },
    regions: {},
    fragments: { fair: { id: 'fair', categoryId: 'fair', regionId: '@any', title: '五月花展', body: '展览如期举行。' } },
  };
  const engine = createBaselineEngine(runtime, { materialLibrary: library });
  const input = [{ is_user: true, mes: '今天去了五月花展。' }];
  const read = settings => engine.runEngine(input, settings, { requestType: 'preview' }).prompt;
  const defaultPrompt = read({});
  const material = defaultPrompt.match(/<material>[\s\S]+?<\/material>/)?.[0];
  assert.ok(material?.includes('展览如期举行。'));
  const wrapped = ({ top, bottom }) =>
    ['<background_element>', '> ' + top, material, '> ' + bottom, '</background_element>'].join('\n\n');
  for (const [mode, approved] of Object.entries(approvedWrappers)) {
    assert.equal(read({ wrapperMode: mode }), wrapped(approved), mode);
    const personal = { top: mode + ' 的个人开头', bottom: mode + ' 的个人结尾' };
    const persisted = JSON.parse(JSON.stringify(engine.normalizeSettings({ wrapperMode: mode, wrappers: { [mode]: personal } })));
    assert.equal(read(persisted), wrapped(personal), mode);
    assert.equal(read({ ...persisted, wrappers: {} }), wrapped(approved), mode);
  }
});

test('作者默认档与可分享配置认可引导档，五档个人文案可以完整往返', () => {
  const base = { schemaVersion: 1, mapId: 'metro', authorId: 'writer', workId: 'prefs', title: '写作偏好', version: 1 };
  const settings = { wrapperMode: 'guided' };
  const author = { ...base, format: 'living-japan-author-places', defaultSettings: settings, places: [] };
  assert.deepEqual(validateContentFile(author), { valid: true, errors: [] });
  const wrappers = Object.fromEntries(Object.entries(approvedWrappers).map(([id, { top, bottom }]) => [id, { top, bottom }]));
  const config = JSON.parse(JSON.stringify({ ...base, format: 'living-japan-config', settings, wrappers }));
  assert.deepEqual(validateComponentFile(config), { valid: true, errors: [] });
  assert.deepEqual(validateContentFile(config), { valid: true, errors: [] });
  assert.equal(validateContentFile({ ...author, defaultSettings: { wrapperMode: 'other' } }).valid, false);
  assert.equal(validateComponentFile({ ...config, wrappers: { other: wrappers.guided } }).valid, false);
});
