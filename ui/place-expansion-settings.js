import { jumpLabel } from './jump-label.js';
import { clampPlaceCount, expansionCountLimits, normalizePlaceExpansion, summaryLimits } from '../src/place-expansion-options.js';
import { createLivingAreaExpansion, placeOwnBodyBlockReason, renderLivingAreaExpansion } from '../src/living-area-expansion.js';
import { TIME_BAND_LABELS } from '../src/peer-time-weights.js';
import { peerScenes } from '../src/peer-quota-profiles.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

export const EXPANSION_PREVIEW_SCOPES = [
  ['grandparent', '上级区域'],
  ['parent', '所属片区'],
  ['current', '命中与附近'],
  ['members', '下辖地点'],
];

const FIELD_SCOPE_MAP = {
  grandparentEnabled: 'grandparent',
  grandparentSummary: 'grandparent',
  outerAreaEnabled: 'grandparent',
  grandparentPeersEnabled: 'grandparent',
  grandparentPeerLimit: 'grandparent',
  grandparentPeerSummaries: 'grandparent',
  parentEnabled: 'parent',
  parentSummary: 'parent',
  parentPeersEnabled: 'parent',
  parentPeerLimit: 'parent',
  parentPeerSummaries: 'parent',
  currentSummary: 'current',
  peers: 'current',
  peerLimit: 'current',
  peerSummaries: 'current',
  containerPeers: 'current',
  members: 'members',
  memberSceneQuotas: 'members',
  memberPerCategory: 'members',
  memberLimit: 'members',
  memberSummaries: 'members',
  onlyIntroducedOrFavorite: 'current',
  timeOfDayWeighting: 'current',
  adultPlacesMode: 'current',
};

export function scopeForExpansionField(field) {
  return FIELD_SCOPE_MAP[field] || null;
}

function buildSampleExpansionGraph() {
  const adminNodes = {
    '13000': { id: '13000', name: '东京都', kind: 'prefecture', regionCode: '13' },
    '13101': { id: '13101', name: '千代田区', kind: 'special_ward', parentId: '13000', regionCode: '13' },
  };
  const rows = {};
  const add = (id, name, extra = {}) => {
    const row = {
      id,
      name,
      nameSurfaceVersion: 1,
      canonicalPlace: true,
      kind: 'poi',
      adminNodeId: '13101',
      adminPath: ['13000', '13101'],
      regionCode: '13',
      related: [],
      ...extra,
    };
    rows[id] = row;
    return row;
  };
  const link = (parent, ...children) => {
    for (const child of children) {
      parent.related.push({ id: child.id, kind: 'contains' });
      child.related.push({ id: parent.id, kind: 'within' });
    }
  };

  const metro = add('S_TOP', '都心东部广域', { kind: 'area', technicalShell: true });
  const out0 = add('S_OUT0', '神田·日本桥广域圈', {
    kind: 'area', livingAreaRole: 'large',
    summary: '横跨神田、秋叶原至日本桥问屋街的都心东部商贸文化圈，铁道高架与历史河岸街区相连',
  });
  const out1 = add('S_OUT1', '上野·浅草广域圈', {
    kind: 'area', livingAreaRole: 'large',
    summary: '上野公园博物馆群至浅草寺仲见世的下町观光与商店街广域带',
  });
  const out2 = add('S_OUT2', '东京站·银座广域圈', {
    kind: 'area', livingAreaRole: 'large',
    summary: '丸之内砖石金融街与银座中央通百货剧场相连的核心商业圈',
  });
  const out3 = add('S_OUT3', '文京·本乡广域圈', { kind: 'area', livingAreaRole: 'large', summary: '' });
  link(metro, out0, out1, out2, out3);

  const reg0 = add('S_REG0', '秋叶原·万世桥', {
    kind: 'life_area', livingAreaRole: 'large',
    summary: '电子零件老楼与巨幅动漫广告商厦密集耸立，铁道红砖高架下延展手作杂货长廊与物产酒馆',
  });
  const regPeers = [
    ['S_REG1', '神保町·御茶之水', '汇集百余家专门古书店、多所大学校园、咖喱老店与乐器行的文教书香片区'],
    ['S_REG2', '岩本町·东神田', '老牌纤维批发铺、中小写字楼与新建公寓交错的都心街区，工作日午间定食馆热闹'],
    ['S_REG3', '上野·御徒町', '高架下阿美横丁市井商铺与珠宝杂货批发街紧密绵延，烟火气浓厚'],
    ['S_REG4', '浅草桥·藏前', '人形玩偶与手账文具老铺林立，隅田川支流沿线穿插烘焙咖啡馆与皮具工坊'],
    ['S_REG5', '神田站周边', '铁道高架桥洞下密集排开赤提灯居酒屋、小酒馆与拉面店的下町夜生活圈'],
    ['S_REG6', '本乡·汤岛', '学府红门古树、汤岛天满宫石阶与安静坂道交织的传统文教住宅区'],
    ['S_REG7', '日本桥室町', '老字号百货总店与和果子铺沿中央通排布的传统商贾街区'],
    ['S_REG8', '马喰町·横山町', ''],
  ].map(([id, name, summary]) => add(id, name, { kind: 'life_area', livingAreaRole: 'large', summary }));
  link(out0, reg0, ...regPeers);

  const area0 = add('S_AREA0', '秋叶原电器街周边', {
    kind: 'life_area', livingAreaRole: 'small',
    summary: '秋叶原站西侧外神田一带的代表性电器与动漫商业街区，高架下零件铺与多层周边大楼密集排开',
  });
  const areaPeers = [
    ['S_AREA1', '神田须田町·万世桥', '红砖高架桥旧站台改造的河岸观景露台与老字号荞麦面馆街区'],
    ['S_AREA2', '末广町·外神田五丁目', '中央通北段手办模型专卖店、地下偶像剧场与街角猪排定食店聚集段'],
    ['S_AREA3', '昌平桥·神田明神下', '神田川桥畔通往明神男坂石阶的坡道街区，穿插老牌鳗鱼饭与巡礼步道'],
    ['S_AREA4', '秋叶原昭和通口', '车站东侧商务酒店、连锁居酒屋与铁路高架下货运通道交汇处'],
    ['S_AREA5', '神田多町·锻冶町', '保留旧青果市场街巷肌理的小料理屋与烘焙咖啡店街块'],
    ['S_AREA6', '佐竹商店街周边', '带复古拱顶天棚的下町老商业街，肉铺熟食与日用杂货铺沿街排开'],
    ['S_AREA7', '御茶之水乐器店街', '明大通沿线电吉他、管弦乐器专门店与唱片行鳞次栉比的坡道'],
    ['S_AREA8', '柳森神社河岸', '神田川南岸紧贴铁道桥的静谧小社与红砖护岸步道'],
    ['S_AREA9', '外神田二丁目坡道', ''],
    ['S_AREA10', '岩本町纤维街北口', ''],
  ].map(([id, name, summary]) => add(id, name, { kind: 'life_area', livingAreaRole: 'small', summary }));
  link(reg0, area0, ...areaPeers);

  const bldg = add('S_BLDG', '秋叶原Radio会馆', {
    kind: 'facility',
    type: '综合商业设施与购物中心',
    typeId: 'IN_C000658',
    categoryCode: '商',
    hasBody: true,
    summary: '直面秋叶原站电气街南口广场的十层兴趣商业大楼，外墙高挂黄色发光招牌，集中了手办模型、卡牌专门店与寄售格仔铺',
  });
  const tenants = [
    ['S_SHOP0', 'IN_C000228', 'Yellow Submarine秋叶原本店Mint', '卡片与桌游专门店', '漫', true, '六层集换式卡牌与角色模型专门店，玻璃柜陈列稀有单卡并设对战桌区'],
    ['S_SHOP1', 'IN_C000222', 'K-BOOKS秋叶原本馆', '动漫周边与同人专门店', '漫', false, '占满整层货架的角色徽章、亚克力立牌与画集细分寄售专门店'],
    ['S_SHOP2', 'IN_C000221', '海洋堂Hobby Lobby东京', '手办美少女模型与拼装模型店', '漫', false, '陈列精涂生物与机甲原型手办的老牌模型直营展售店'],
    ['S_SHOP3', 'IN_C000221', 'AmiAmi秋叶原Radio会馆店', '手办美少女模型与拼装模型店', '漫', false, '四层大型手办与角色周边卖场，设新作灰模玻璃展柜'],
    ['S_SHOP4', 'IN_C000221', '宇宙船秋叶原店', '手办美少女模型与拼装模型店', '漫', false, '特摄怪兽、美系电影模型与复古玩具收藏专门店'],
    ['S_SHOP5', 'IN_C000221', 'Volks秋叶原分柜', '手办美少女模型与拼装模型店', '漫', false, '球形关节人偶服饰配件与模型涂装工具专柜'],
    ['S_SHOP6', 'IN_C000208', '骏河屋秋叶原收售馆', '二手中古书店与音像店', '旧', false, '二手绝版模型、怀旧游戏卡带与周边淘货柜台'],
    ['S_SHOP7', 'IN_C000159', '秋叶原清仁无线零件铺', '电器电子零件专门店', '店', false, '保留老无线电会馆传统的开关线材、焊台与微控制器零件铺'],
    ['S_SHOP8', 'IN_C000093', '银座Lion 秋叶原Radio会馆店', '西式啤酒屋与洋食居酒屋', '酒', false, '地下一层复古砖墙生啤大厅，供应现打生啤与铁板洋食'],
    ['S_SHOP9', 'IN_C000254', 'GiGO秋叶原街机层', '街机游戏中心与抓娃娃机厅', '游', false, '音游机台与景品抓娃娃机密集排布的娱乐楼层'],
    ['S_SHOP10', 'IN_C000280', '礼堂屋顶特设展厅', '美术展览活动厅', '馆', false, ''],
  ].map(([id, typeId, name, type, categoryCode, hasBody, summary]) => add(id, name, {
    typeId, type, categoryCode, hasBody, summary,
  }));
  link(bldg, ...tenants);

  const streetNeighbors = [
    ['S_BOUTIQUE', '外神田设计师买手精选店', '潮流买手精选服饰店', '服', '玻璃幕墙陈列独立设计师时装与手工皮具的精品买手店', 'IN_C000167'],
    ['S_IZAKAYA', '高架下赤提灯烧鸟酒场', '烧鸟专门店', '酒', '铁道桥洞下炭火现烤鸡肉串与冰镇嗨棒的深夜酒场', 'IN_C000083'],
    ['S_KONBINI', '罗森外神田24小时便利店', '24小时连锁便利店', '便', '全天亮灯供应现煮关东煮、热咖啡与ATM便民服务的街角24h便利店', 'IN_C000121'],
    ['S_NEAR1', '牛丼专门Sambo', '大众食堂与街角定食屋', '食', '外神田街角营业数十年的传统牛丼老铺，店内保持安静快吃的默契规矩', 'IN_C000004'],
    ['S_NEAR2', '丸五日式猪排', '日式猪排与炸物专门店', '食', '秋叶原小巷内常年排队的厚切低温慢炸里脊猪排专门店', 'IN_C000005'],
    ['S_ADULT1', '外神田深夜成人音像书店', '成人书店与音像杂货店', '风', '挂有十八禁暖帘的窄梯多层成人音像与同人画册专门店', 'IN_C000647'],
    ['S_NEAR3', '秋叶原UDX大楼', '综合商业设施与写字楼', '商', '铁道西侧带二层高架行人天桥与餐饮街的大型复合商办大厦', 'IN_C000660'],
    ['S_NEAR4', '神田万世桥mAAch商业长廊', '铁道高架下商业长廊', '商', '明治红砖铁道拱廊改建的临水文创杂货与精酿咖啡长廊', 'IN_C000662'],
    ['S_NEAR5', '猫耳概念咖啡NEKOKAJI', '主题装扮概念咖啡酒吧', '咖', '霓虹招牌二楼的女仆概念咖啡吧，供应手绘蛋包饭与特调饮品', 'IN_C000235'],
    ['S_NEAR6', 'Super Potato复古游戏馆', '复古主机与怀旧游戏店', '旧', '堆满红白机卡带、旧攻略本与顶楼怀旧投币机台的三层专门店', 'IN_C000227'],
    ['S_NEAR7', '大黑屋秋叶原票券铺', '金券票务与杂货铺', '店', '街口玻璃窗贴满新干线回数券与展览门票的迷你票铺', 'IN_C000155'],
    ['S_NEAR8', '外神田高架下零件小摊', '电子零件摊铺', '摊', '', 'IN_C000159'],
  ].map(([id, name, type, categoryCode, summary, typeId]) => add(id, name, {
    type, categoryCode, summary, typeId,
  }));
  link(area0, bldg, ...streetNeighbors);

  const packages = [
    { id: 'PKG_S_BLDG', placeId: 'S_BLDG', layer: 'EX', body: '【秋叶原Radio会馆】\n紧贴JR秋叶原站电气街南口检票口外的十层明黄色招牌地标商厦，自动扶梯串联起密集的玻璃格仔寄售柜与模型展台。', hasBody: true },
    { id: 'PKG_S_SHOP0', placeId: 'S_SHOP0', layer: 'IN', body: '【Yellow Submarine秋叶原本店Mint】\n电梯门一开便是整墙按稀有度编号的集换式卡牌玻璃柜，深处并排摆放铺着橡胶垫的对战长桌。', hasBody: true },
  ];
  return {
    canonicalPlaceContexts: { rows, adminNodes },
    packages,
    places: [],
    controlGroups: [],
    materialLibrary: { fragments: {}, regions: {}, places: {}, bindings: {} },
  };
}

const SAMPLE_EXPANSION_DATA = buildSampleExpansionGraph();

// LJ-PILOT-SAMPLE · 地点用范例，分类、继承及名额读取本次打开的目录。
export function sampleExpansionLivingOutput(settings = {}, scope = 'current', lastField = '', categories) {
  const data = { ...SAMPLE_EXPANSION_DATA, materialLibrary: { ...SAMPLE_EXPANSION_DATA.materialLibrary, categories } };
  const focusId = (scope === 'members' || lastField === 'containerPeers') ? 'S_BLDG' : 'S_SHOP0';
  const adultMode = ['preset', 'night_open'].includes(settings.adultPlacesMode) ? settings.adultPlacesMode : 'hidden';
  const effectiveSettings = {
    masterEnabled: true,
    namedPlaceBodiesEnabled: settings.namedPlaceBodiesEnabled !== false,
    layers: { TN: true, EX: true, IN: true, EV: true, ...(settings.layers || {}) },
    groups: settings.groups || {},
    placeSwitches: {},
    favoritePlaceIds: settings.favoritePlaceIds || ['S_SHOP1'],
    hiddenPlaceIds: [],
    peerQuotaScene: settings.peerQuotaScene || 'daily',
    peerUniformQuota: settings.peerUniformQuota ?? 5,
    peerPlaceQuotas: settings.peerPlaceQuotas || {},
    peerQuotaProfiles: settings.peerQuotaProfiles || [],
    peerSceneOverrides: settings.peerSceneOverrides || {},
    adultPlacesMode: adultMode,
    placeExpansion: normalizePlaceExpansion(settings.placeExpansion),
  };
  const useLateNightSample = lastField === 'timeOfDayWeighting' || adultMode === 'night_open';
  const sampleClockState = useLateNightSample
    ? { clockEndpoint: { hour: 23, minute: 30, minutes: 23 * 60 + 30 } }
    : { clockEndpoint: { hour: 14, minute: 0, minutes: 14 * 60 } };
  const plan = createLivingAreaExpansion(data, [focusId], effectiveSettings, { random: () => 0, storyState: sampleClockState });
  const packages = data.packages.filter(item =>
    !placeOwnBodyBlockReason(effectiveSettings, data.canonicalPlaceContexts.rows[item.placeId], [], item.layer));
  const rendered = renderLivingAreaExpansion(data, plan, packages, { diagnostics: { selected: [] } });
  const timeSuffix = useLateNightSample ? ' 23:30' : ' 14:00';
  return {
    directPlaceIds: [focusId],
    directText: rendered.directText,
    nearbyText: rendered.nearbyText,
    sections: rendered.sections,
    outputContexts: rendered.outputContexts,
    adultNightWindow: plan.adultNightWindow ?? null,
    timeBand: plan.timeBand ?? null,
    sampleFocusLabel: (focusId === 'S_BLDG' ? '商场整楼' : '馆内单店') + timeSuffix,
  };
}

function splitPromptBlocks(text) {
  return String(text || '').split(/\n{2,}(?=### 【)/u).map(part => part.trim()).filter(Boolean).map(raw => {
    const lines = raw.split('\n');
    const headMatch = /^### 【(.+?)】(?:（(.+?)）)?$/u.exec(lines[0] || '');
    return {
      raw,
      heading: headMatch ? lines[0] : '',
      name: headMatch?.[1] || '',
      role: headMatch?.[2] || '',
      bodyLines: (headMatch ? lines.slice(1) : lines).filter(Boolean),
    };
  });
}

function splitFocusBlockParts(block, ctx) {
  const lines = block.bodyLines;
  const listStarts = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^#### (?:下辖地点|附近场所)$/u.test(lines[i]) || /^- (?:下辖地点|附近场所|附近片区|附近区域|附近大圈)：/u.test(lines[i])) listStarts.push(i);
  }
  const proseEnd = listStarts.length ? listStarts[0] : lines.length;
  const proseLines = lines.slice(0, proseEnd);
  const introLine = ctx?.hasIntroduction && proseLines.length ? proseLines[0] : '';
  const bodyLines = ctx?.hasIntroduction ? proseLines.slice(1) : proseLines;
  const lists = new Map();
  for (let idx = 0; idx < listStarts.length; idx++) {
    const start = listStarts[idx];
    const end = idx + 1 < listStarts.length ? listStarts[idx + 1] : lines.length;
    const label = /^#### (.+)$/u.exec(lines[start])?.[1] || /^- ([^：]+)：/u.exec(lines[start])?.[1] || '';
    lists.set(label, lines.slice(start, end).join('\n'));
  }
  return { introLine, bodyLines, lists };
}

function formatSectionFilterHint(sec, limit, settings = {}, living = null) {
  if (!sec) return '';
  const notes = [];
  if (settings.placeExpansion?.timeOfDayWeighting!==false && living?.timeBand && TIME_BAND_LABELS[living.timeBand]) {
    notes.push('公历'+TIME_BAND_LABELS[living.timeBand]);
  }
  if (sec.categoryQuotaFiltered > 0 && (sec.outputCount || 0) < limit) {
    notes.push(`单类上限筛 ${sec.categoryQuotaFiltered} 处`);
  }
  if (sec.adultFiltered > 0) {
    notes.push(settings?.adultPlacesMode === 'night_open' && living?.adultNightWindow === false
      ? `非夜间筛成人 ${sec.adultFiltered} 处`
      : `已筛成人 ${sec.adultFiltered} 处`);
  } else if (settings?.adultPlacesMode === 'night_open' && living?.adultNightWindow === true) {
    notes.push('夜间成人已放开提权');
  }
  return notes.length ? `（${notes.join(' · ')}）` : '';
}

// LJ-QUICK-QUOTAS · 一次可展开多个焦点，数字与名单按同一批分段汇总。
function focusStats(sections, layer, limit) {
  const rows = sections.filter(row => row.layer === layer);
  if (!rows.length) return null;
  const count = fn => rows.reduce((sum, row) => sum + (fn(row) || 0), 0);
  return {
    outputCount: count(row => row.outputCount), eligibleCount: count(row => row.eligibleCount),
    introCount: count(row => row.introductionIds?.length), linkedCount: count(row => row.linkedCount),
    categoryQuotaFiltered: count(row => row.categoryQuotaFiltered), adultFiltered: count(row => row.adultFiltered),
    limit: count(row => row.enabled === false ? 0 : row.limit ?? limit),
    disabledControl: rows.every(row => row.disabledControl === rows[0].disabledControl) ? rows[0].disabledControl : null,
  };
}

function memberQuotaLabel(v, settings) {
  if (!v.memberSceneQuotas) return '每类最多 ' + v.memberPerCategory;
  const scene = settings.peerQuotaScene || 'daily';
  if (scene === 'uniform') return '统一每类 ' + (settings.peerUniformQuota ?? 5) + (Object.keys(settings.peerPlaceQuotas || {}).length ? '（有自定）' : '');
  if (scene === 'auto') return '自动场景';
  const name = peerScenes.find(([id]) => id === scene)?.[1] || settings.peerQuotaProfiles?.find(p => p.id === scene)?.name;
  return '场景 · ' + (name || '日常街景');
}

function areaCountLabel(sections, label) {
  const count = fn => sections.reduce((sum, section) => sum + (fn(section) || 0), 0);
  return `${label} ${count(s => s.outputCount)}/${count(s => s.eligibleCount)} 处 · 附介绍 ${count(s => s.introductionIds?.length)} 处`;
}

export function extractExpansionScopeSnippet(living, scope = 'current', settings = {}) {
  const v = normalizePlaceExpansion(settings?.placeExpansion);
  const contexts = living?.outputContexts || [];
  const sections = living?.sections || [];
  const focusCtx = contexts.find(c => c.isFocus) || null;
  const focusName = focusCtx?.name || sections[0]?.sourceName || '当前地点';
  const focusLabel = contexts.filter(c => c.isFocus).length > 1 ? '本次各地点' : '【' + focusName + '】';
  if (sections.length && !living.directText && !living.nearbyText) {
    const blockers = Object.keys(sections[0].blockers || {});
    const channels = [['IN', '场馆与店铺'], ['EX', '街区与户外']].filter(([key]) => settings.layers?.[key] === false);
    const reason = blockers.includes('named_places_off') ? '具名地点正文'
      : blockers.includes('layer_off') ? channels.map(([,name]) => name).join('、')
      : blockers.some(key => key.startsWith('control_group_off:')) ? '所属地区或通道' : '';
    if (reason) return {
      objectLine: focusName,
      statsPill: `${reason}已关`,
      text: `「${focusName}」的介绍、正文、附近和下辖名录都随之停用。`,
      isEmpty: true,
    };
  }
  const nearbyBlocks = splitPromptBlocks(living?.nearbyText);
  const directBlocks = splitPromptBlocks(living?.directText);
  // LJ-QUICK-FOCUS · 标题按本次输出对应地点号，筛掉空名录后也不靠店名找回。
  const focuses=contexts.filter(c=>c.isFocus);
  const byHeading=new Map(focuses.map((c,i)=>[c.directHeading ?? i,c]));
  const focusIds=[];
  let heading=0;
  for(const block of directBlocks)if(block.heading)block.source=byHeading.get(heading++);

  if (scope === 'grandparent') {
    const matched = nearbyBlocks.filter(b => b.role === '上级区域' || b.role === '周边大圈');
    const secP2 = sections.filter(s => s.layer === 'p2' || s.layer === 'outer');
    const names = matched.map(b => `【${b.name}】（${b.role}）`).join('、');
    if (matched.length) {
      const stats = [];
      if (v.grandparentPeersEnabled) {
        stats.push(areaCountLabel(secP2.filter(s=>s.layer==='p2'),'附近区域'));
        if (v.outerAreaEnabled && secP2.some(s=>s.layer==='outer' && s.enabled)) {
          stats.push(areaCountLabel(secP2.filter(s=>s.layer==='outer'),'附近大圈'));
        }
      }
      return {
        objectLine: `对应对象：${names}`,
        statsPill: stats.join('\n') || '未列附近区域',
        text: matched.map(b => b.raw).join('\n\n'),
        isEmpty: false,
      };
    }
    const realUpper = secP2.find(s => s.layer === 'p2' && s.ownerId && s.ownerId !== focusCtx?.id);
    const reason = !v.grandparentEnabled
      ? '已关闭「显示本层」，上级区域标题、本层介绍与附近区域当前均不进入提示词。'
      : realUpper
        ? `上级区域「${realUpper.ownerName}」${v.grandparentSummary ? '在数据包中暂无本层简介' : '已关闭「附本层介绍」'}，且${v.grandparentPeersEnabled ? '当前无符合筛选的附近区域' : '未开启「列出附近区域」'}，空标题已自动收起。`
        : `当前焦点「${focusName}」之上没有更外层的上级大区域。`;
    return { objectLine: realUpper ? `上级区域：${realUpper.ownerName}` : `当前焦点：${focusName}`, statsPill: v.grandparentEnabled ? '本层无带出内容' : '上级区域已关', text: reason, isEmpty: true };
  }

  if (scope === 'parent') {
    const matched = nearbyBlocks.filter(b => b.role === '所属片区' || b.role === '所在场所');
    const secP1 = sections.filter(s => s.layer === 'p1');
    const names = matched.map(b => `【${b.name}】（${b.role}）`).join('、');
    if (matched.length) {
      return {
        objectLine: `对应对象：${names}`,
        statsPill: v.parentPeersEnabled ? areaCountLabel(secP1,'附近片区') : '未列附近片区',
        text: matched.map(b => b.raw).join('\n\n'),
        isEmpty: false,
      };
    }
    const realArea = secP1.find(s => s.ownerId && s.ownerId !== focusCtx?.id);
    const reason = !v.parentEnabled
      ? '已关闭「显示本层」，所属片区／所在场所标题、介绍与附近片区当前均不进入提示词。'
      : realArea
        ? `所属片区「${realArea.ownerName}」${v.parentSummary ? '在数据包中暂无本层简介' : '已关闭「附本层介绍」'}，且${v.parentPeersEnabled ? '当前无符合筛选的附近片区' : '未开启「列出附近片区」'}，空标题已自动收起。`
        : `当前焦点「${focusName}」没有所属小片区或所在母楼输出。`;
    return { objectLine: realArea ? `所属片区：${realArea.ownerName}` : `当前焦点：${focusName}`, statsPill: v.parentEnabled ? '本层无带出内容' : '所属片区已关', text: reason, isEmpty: true };
  }

  if (scope === 'members') {
    const inSec = focusStats(sections, 'in', v.memberLimit);
    const listedCount = inSec?.outputCount || 0;
    const eligibleCount = inSec?.eligibleCount || 0;
    const introCount = inSec?.introCount || 0;
    const quota = memberQuotaLabel(v, settings);
    const filterHint = formatSectionFilterHint(inSec, inSec?.limit, settings, living);
    const pieces = [];
    for (const block of directBlocks) {
      const { lists } = splitFocusBlockParts(block, block.source);
      if (lists.has('下辖地点')) {
        pieces.push([block.heading, lists.get('下辖地点')].filter(Boolean).join('\n'));
        if(block.heading)focusIds.push(block.source?.id);
      }
    }
    if (pieces.length) {
      return {
        objectLine: `对应对象：${focusLabel}的下辖名录`,
        focusIds,
        statsPill: `下辖列出 ${listedCount}/${eligibleCount} 处 · 附介绍 ${introCount} 处 · ${quota}${filterHint}`,
        text: pieces.join('\n\n'),
        isEmpty: false,
      };
    }
    let why = `「${focusName}」这次没有可列出的下辖地点。`;
    if (v.members === 'off') why = '已设为「不列出下辖地点」，下辖名录当前不输出。';
    else if (inSec?.disabledControl === 'members') why = `已设为「仅街区与园区展开」，楼宇／车站／商场「${focusName}」内部下辖点位当前不展开。`;
    else if (v.memberLimit === 0) why = '下辖「总数」已设为 0 处，不列出下辖地点。';
    else if (inSec?.linkedCount > 0 && eligibleCount === 0) why = `「${focusName}」虽有 ${inSec.linkedCount} 处子点位，但均未命中当前筛选范围${filterHint}。`;
    else if (inSec?.categoryQuotaFiltered > 0) why = '按当前分类名额，没有可列出的下辖地点。' + filterHint;
    const active = v.members !== 'off' && inSec?.disabledControl !== 'members' && v.memberLimit > 0;
    return { objectLine: `对应对象：${focusLabel}`, statsPill: '下辖当前 0 处' + (active ? ' · ' + quota : ''), text: why, isEmpty: true };
  }

  // scope === 'current' (命中地点及其附近场所)
  const outSec = focusStats(sections, 'out', v.peerLimit);
  const listedCount = outSec?.outputCount || 0;
  const eligibleCount = outSec?.eligibleCount || 0;
  const introCount = outSec?.introCount || 0;
  const filterHint = formatSectionFilterHint(outSec, outSec?.limit, settings, living);
  const pieces = [];
  for (const block of directBlocks) {
    const { introLine, bodyLines, lists } = splitFocusBlockParts(block, block.source);
    if(block.heading)focusIds.push(block.source?.id);
    const out = [block.heading];
    if (introLine) out.push(introLine);
    if (bodyLines.length) {
      const joined = bodyLines.join('\n').trim();
      out.push(`${joined.slice(0, 52)}${joined.length > 52 ? '…' : ''}`);
    }
    if (lists.has('附近场所')) {
      out.push(lists.get('附近场所'));
    } else if (outSec?.disabledControl === 'containerPeers') {
      out.push('启用「街区、车站与商场也列附近」后，可列出符合条件的附近场所。');
    } else if (!v.peers) {
      out.push('已关闭「列附近」，保留命中地点本身。');
    } else if (outSec && outSec.limit === 0) {
      out.push('（「附近最多」已设为 0 处，不列附近场所）');
    }
    pieces.push(out.filter(Boolean).join('\n'));
  }
  const pill = !v.peers
    ? '未列附近场所'
    : outSec?.disabledControl === 'containerPeers'
      ? '街区／车站／商场默认不列附近'
      : `附近列出 ${listedCount}/${eligibleCount} 处 · 附介绍 ${introCount} 处${filterHint}`;
  return {
    objectLine: `对应对象：${focusLabel}本处介绍与附近场所`,
    focusIds,
    statsPill: pill,
    text: pieces.join('\n\n') || `当前焦点「${focusName}」暂无本处介绍与附近场所输出。`,
    isEmpty: !pieces.length,
  };
}

export function renderExpansionQuickviewInner(settings = {}, previewState = {}) {
  const scope = EXPANSION_PREVIEW_SCOPES.some(([id]) => id === previewState.scope) ? previewState.scope : 'current';
  const injectionOff = settings.masterEnabled === false;
  const hasLiveHit = !injectionOff && Boolean(previewState.liveLiving?.directPlaceIds?.length);
  const requestedMode = previewState.sourceMode || 'auto';
  const effectiveSource = requestedMode === 'sample' ? 'sample' : (hasLiveHit ? 'live' : (requestedMode === 'live' && previewState.liveChecked ? 'live-empty' : 'sample-fallback'));

  let living = null;
  let sourceBanner = '';
  if (effectiveSource === 'live') {
    living = previewState.liveLiving;
    sourceBanner = previewState.liveSourceLabel ? `当前聊天激活（${previewState.liveSourceLabel}）` : '当前聊天激活';
  } else if (effectiveSource === 'live-empty') {
    sourceBanner = injectionOff || settings.skipUserLocationInput ? '当前聊天' : '当前聊天与输入框';
  } else {
    living = sampleExpansionLivingOutput(settings, scope, previewState.lastField, previewState.categories);
    sourceBanner = [injectionOff ? '提示注入已关' : effectiveSource === 'sample-fallback' && previewState.liveBusy ? '正在读取聊天' : '',
      `${living.sampleFocusLabel} 范例`].filter(Boolean).join(' · ');
  }

  const snippet = living
    ? extractExpansionScopeSnippet(living, scope, settings)
    : {
      objectLine: sourceBanner,
      statsPill: injectionOff ? '提示注入已关' : '未命中地点',
      text: injectionOff ? '常用设置中的「提示注入」已关，仍可用「范例对照」试调。'
        : settings.skipUserLocationInput ? '已设为跳过用户输入。可用「范例对照」试调。'
        : '在酒馆输入框写一个地名，或点「范例对照」试调。',
      isEmpty: true,
    };

  const isLiveBtnOn = requestedMode === 'live' || (requestedMode === 'auto' && hasLiveHit);
  const isSampleBtnOn = !isLiveBtnOn;
  const sourceBtns = `<div class="lj-expand-quick-seg" role="group" aria-label="速览资料来源">` +
    `<button type="button" data-expand-quick-source="live" class="${isLiveBtnOn ? 'on' : ''}" aria-pressed="${isLiveBtnOn}">${hasLiveHit || injectionOff || !previewState.liveChecked ? '当前激活' : '当前无命中'}</button>` +
    `<button type="button" data-expand-quick-source="sample" class="${isSampleBtnOn ? 'on' : ''}" aria-pressed="${isSampleBtnOn}">范例对照</button>` +
    `</div>`;
  const scopeBtns = `<div class="lj-expand-quick-tabs" role="tablist" aria-label="速览对应分段">` +
    EXPANSION_PREVIEW_SCOPES.map(([id, label]) =>
      `<button type="button" role="tab" data-expand-quick-scope="${id}" class="${scope === id ? 'on' : ''}" aria-selected="${scope === id}">${esc(label)}</button>`
    ).join('') +
    `</div>`;

  const foldSource = isLiveBtnOn ? '实况' : '范例';
  const fold = `<button type="button" data-expand-quick-fold aria-expanded="${Boolean(previewState.foldOpen)}"><span>▴ ${foldSource}速览</span><span>▾ 收起速览</span></button>`;
  const listLabel = scope === 'current' ? '附近场所' : scope === 'members' ? '下辖地点' : '';
  const focus = new Map((living?.outputContexts || []).filter(c=>c.isFocus && c.id).map(c=>[c.id,c]));
  let source, groupLine, focusIndex=0;
  const showIntro = previewState.lastField === scope + 'Summary' && !snippet.isEmpty;
  const roles = scope === 'grandparent' ? ['上级区域','周边大圈'] : ['所属片区','所在场所'];
  const intros = showIntro ? (living?.outputContexts || []).filter(c => c.hasIntroduction && (scope === 'current' ? c.isFocus : roles.includes(c.role))) : [];
  const result = showIntro ? `${scope === 'current' ? '本处' : '本层'}介绍 ${intros.length} 处 · ` : '';
  const stats = esc(result + snippet.statsPill).replace(/（[^（）]*）$/u, '<span class="lj-quick-hint">$&</span>');
  const lines = snippet.text.split('\n').map(line => {
    const title = /^### 【(.+?)】(.*)$/u.exec(line);
    const heading = /^#### (下辖地点|附近场所)$/u.exec(line)?.[1] || /^- (下辖地点|附近场所|附近区域|附近片区|附近大圈)：/u.exec(line)?.[1];
    if (title) {
      source = focus.get(snippet.focusIds?.[focusIndex++]);
      groupLine = null;
      return `<span class="lj-quick-heading">${esc(title[1])}<small>${esc(title[2])}</small></span>`;
    }
    if (heading) groupLine = heading === listLabel ? source?.previewGroups?.get(listLabel) : null;
    if (line && line === groupLine?.line) {
      const {groups}=groupLine;
      groupLine=null;
      return groups.map(([tag,names]) => {
        const places = names.map((name,i) => `<span>${esc(name)}${i+1<names.length?'、':''}</span>`).join('');
        return `<span class="lj-quick-group"><em>${esc(tag)}</em><span>${places}</span></span>`;
      }).join('');
    }
    return `<span${heading ? ' class="lj-quick-list"' : ''}>${esc(heading && line.startsWith("#### ") ? heading : line)}</span>`;
  }).join('\n');
  return `<div class="lj-expand-quick-bar"><h3>实时带出速览</h3>${sourceBtns}${scopeBtns}<button type="button" class="lj-quota-quiet lj-expand-full-link" data-expansion-preview>${jumpLabel('settings','diagnostic','当前聊天诊断')}</button></div>` +
    `<div class="lj-expand-quick-meta">${fold}<span class="lj-quick-context">${esc(sourceBanner)}</span><span class="lj-expand-quick-pill" aria-live="polite">${stats}</span></div>` +
    `<pre tabindex="0" aria-label="${esc(snippet.objectLine)}" data-quick-section="${effectiveSource}-${scope}" class="lj-expand-quick-body${snippet.isEmpty ? ' is-empty' : ''}">${lines}</pre>`;
}

const choices = {
  currentSummary: [['withoutBody','仅无常驻正文时显示（默认）'],['always','始终显示'],['off','不显示']],
  members: [['all','列出全部下辖场所与点位（默认）'],['areas','仅街区与园区展开，楼宇车站商场不列'],['off','不列出下辖地点']],
  adultPlacesMode: [
    ['hidden','不出现（默认）'],
    ['night_open','夜间显示并优先推荐（18:00–05:00）'],
    ['preset','全天允许（按分类名额）'],
  ],
};
// LJ-R30-SCOPE-CONTROLS: use the same scopes and limits in settings and the generated lists.
const hints = {
  grandparentEnabled: '控制是否在「关联街区与周边」列出上级大区域块；关闭后本行其余选项均停用',
  grandparentSummary: '附上上级大区域的一句话简介（数据包有简介时显示）',
  outerAreaEnabled: '同时带出更外一层的大商圈或广域生活圈',
  grandparentPeersEnabled: '列出与上级区域相邻的同层生活圈（直接按右侧「附近最多」数量生效，不受店铺分类配额限制）',
  parentEnabled: '控制是否在「关联街区与周边」列出所属小片区与所在母楼／车站；关闭后本行其余选项均停用',
  parentSummary: '附上所属小片区与所在母楼／车站的一句话简介',
  parentPeersEnabled: '列出与所属片区相邻的同层街区（直接按右侧「附近最多」数量生效，不受店铺分类配额限制）',
  peers: '列出当前焦点同楼或同片区周边的其他场所（单类上限同时受「分类名额与场景」场景控制）',
  containerPeers: '普通店铺默认列附近。开启后，直接命中街区、车站或商场时也列出其同级周边',
  memberSceneQuotas: '开启后，按「分类名额与场景」的场景设置分配各类数量，「每类最多」停用',
  memberPerCategory: '已改由「按当前场景分配名额」控制。关闭该开关后恢复每类上限',
  onlyIntroducedOrFavorite: '包含带一句话介绍、常驻正文、有效专属词条或 ★ 收藏的地点。筛后为 0 处时收起该栏',
  timeOfDayWeighting: '公历有完整八个时段签时，按当前时段调整附近推荐。作者自设的作息优先。各分类名额不变，夜间开放单独设置。',
  adultPlacesMode: '同时控制玩家地图、地区和词条目录，以及聊天中的推荐。夜间按故事时间判断，白天主动点名的相关活动仍可触发。作者可随时管理完整目录。',
};
export function syncExpansionCount(input, content, current, commit = true) {
  const field = input.dataset.placeExpansion;
  if (!(field in expansionCountLimits)) return;
  if (!commit && input.value === '') return;
  const limitField = summaryLimits[field];
  const liveLimitNode = limitField && content?.querySelector?.('[data-place-expansion="' + limitField + '"]');
  const liveLimitVal = liveLimitNode && liveLimitNode.value !== ''
    ? clampPlaceCount(liveLimitNode.value, expansionCountLimits[limitField], current[limitField])
    : current[limitField];
  const maxForField = limitField
    ? Math.min(expansionCountLimits[field], liveLimitVal ?? expansionCountLimits[field])
    : expansionCountLimits[field];
  const clamped = clampPlaceCount(input.value, maxForField, current[field]);
  if (commit || String(clamped) !== input.value.trim()) {
    input.value = String(clamped);
  }
  if (!commit) return { ...current, [field]: clamped };
  const values = normalizePlaceExpansion({ ...current, [field]: clamped });
  input.value = String(values[field]);
  for (const [summary, limit] of Object.entries(summaryLimits)) {
    if (field !== limit) continue;
    const linked = content.querySelector('[data-place-expansion="' + summary + '"]');
    if (linked) {
      linked.max = String(Math.min(expansionCountLimits[summary], values[limit]));
      linked.value = String(values[summary]);
    }
  }
  return values;
}

export function syncExpansionCardDom(card, settings = {}) {
  if (!card) return;
  const v = normalizePlaceExpansion(settings.placeExpansion);
  const badge = card.querySelector(':scope > summary .lj-fold-badge');
  if (badge) badge.textContent = `附近 ${v.peers ? v.peerLimit : 0}·下辖 ${v.members === 'off' ? 0 : v.memberLimit}`;

  for (const key of ['grandparentEnabled','parentEnabled','peers']) {
    const label = card.querySelector(`[data-place-expansion="${key}"] + span`);
    if (label) label.textContent = key==='peers' ? (v[key]?'列附近':'不列附近') : (v[key]?'显示本层':'本层已关');
  }
  const gpOff = !v.grandparentEnabled ? '需先开启「显示本层」' : '';
  const gpPeerOff = gpOff || (!v.grandparentPeersEnabled ? '需先开启「列出附近区域」' : '');
  const p1Off = !v.parentEnabled ? '需先开启「显示本层」' : '';
  const p1PeerOff = p1Off || (!v.parentPeersEnabled ? '需先开启「列出附近片区」' : '');
  const peersOff = !v.peers ? '需先开启「列附近」' : '';
  const membersOff = v.members === 'off' ? '当前已设为「不列出下辖地点」' : '';
  const perCatOff = membersOff || (v.memberSceneQuotas ? hints.memberPerCategory : '');

  const lockRules = {
    grandparentSummary: gpOff,
    outerAreaEnabled: gpOff,
    grandparentPeersEnabled: gpOff,
    grandparentPeerLimit: gpPeerOff,
    grandparentPeerSummaries: gpPeerOff,
    parentSummary: p1Off,
    parentPeersEnabled: p1Off,
    parentPeerLimit: p1PeerOff,
    parentPeerSummaries: p1PeerOff,
    peerLimit: peersOff,
    peerSummaries: peersOff,
    containerPeers: peersOff,
    memberSceneQuotas: membersOff,
    memberPerCategory: perCatOff,
    memberLimit: membersOff,
    memberSummaries: membersOff,
  };

  for (const [key, lockedReason] of Object.entries(lockRules)) {
    const node = card.querySelector(`[data-place-expansion="${key}"]`);
    if (!node) continue;
    node.disabled = Boolean(lockedReason);
    const wrap = node.closest('label');
    if (wrap) {
      const tip = lockedReason || hints[key] || '';
      if (tip) wrap.setAttribute('title', tip);
      else wrap.removeAttribute('title');
    }
  }
  for (const [summary, limit] of Object.entries(summaryLimits)) {
    const linked = card.querySelector(`[data-place-expansion="${summary}"]`);
    if (linked) linked.max = String(Math.min(expansionCountLimits[summary], v[limit]));
  }
}

export function placeExpansionCard(settings,row,open,previewState={}) {
  const v=normalizePlaceExpansion(settings.placeExpansion);
  const adultMode = ['preset','night_open'].includes(settings.adultPlacesMode) ? settings.adultPlacesMode : 'hidden';
  const select=(key,title,currentVal=v[key])=>`<select data-place-expansion="${key}" aria-label="${title}"${hints[key]?` title="${hints[key]}"`:''}>${choices[key].map(([id,label])=>`<option value="${id}" ${id===currentVal?'selected':''}>${label}</option>`).join('')}</select>`;
  const num=(key,title,disabledReason='')=>{
    const limit=v[summaryLimits[key]] ?? Infinity;
    const label=title==='附近最多'?'<span class="lj-expand-wide-word">附近</span>最多':
      title==='其中附介绍'?'<span class="lj-expand-wide-word">其中</span>附介绍':title;
    const lockedReason = disabledReason || (key === 'memberPerCategory' && v.memberSceneQuotas ? hints.memberPerCategory : '');
    return `<label${lockedReason ? ` title="${lockedReason}"` : ''}><span>${label}</span><input${lockedReason ? ' disabled' : ''} type="number" aria-label="${title}" min="0" max="${Math.min(expansionCountLimits[key],limit)}" step="1" inputmode="numeric" data-place-expansion="${key}" value="${v[key]}">处</label>`;
  };
  // LJ-PILOT-SCOPE · 三个环头总控用滑钮，同一行的附选条件用方勾。
  const check=(key,title,checked,disabledReason='')=>{
    const tip = disabledReason || hints[key] || '';
    const master = ['grandparentEnabled','parentEnabled','peers'].includes(key);
    return `<label class="${master?'lj-expand-toggle':'lj-expand-check'}"${tip ? ` title="${tip}"` : ''}><input type="checkbox"${master?' role="switch"':''} data-place-expansion="${key}" ${checked?'checked':''}${disabledReason?' disabled':''}><span>${title}</span></label>`;
  };
  const line=(number,title,lead,...groups)=>`<section class="lj-expand-ring" data-ring="${number}">
    <header><span>${number}</span><h3>${title}</h3>${lead}</header>
    <div class="lj-expand-fields">${groups.map(group=>`<div>${group}</div>`).join('')}</div>
  </section>`;
  const upper=(number,key,title,peerTitle,extra='')=>{
    const layerOffReason = !v[key+'Enabled'] ? '需先开启「显示本层」' : '';
    const peerOffReason = layerOffReason || (!v[key+'PeersEnabled'] ? `需先开启「${peerTitle}」` : '');
    return line(number,title,
      check(key+'Enabled',v[key+'Enabled']?'显示本层':'本层已关',v[key+'Enabled']),
      check(key+'Summary','附本层介绍',v[key+'Summary'],layerOffReason)+extra,
      check(key+'PeersEnabled',peerTitle,v[key+'PeersEnabled'],layerOffReason)+num(key+'PeerLimit','附近最多',peerOffReason)+num(key+'PeerSummaries','其中附介绍',peerOffReason));
  };
  const gpLayerOff = !v.grandparentEnabled ? '需先开启「显示本层」' : '';
  const peersOff = !v.peers ? '需先开启「列附近」' : '';
  const membersOff = v.members === 'off' ? '当前已设为「不列出下辖地点」' : '';
  return `<details name="lj-place-setting" class="lj-expansion-card" data-settings-card="expansion" ${open?'open':''}><summary>周边与下辖展开<span class="lj-fold-badge">附近 ${v.peers?v.peerLimit:0}·下辖 ${v.members==='off'?0:v.memberLimit}</span></summary>
    <div class="lj-place-panel lj-expansion-work">
      <div class="lj-expansion-axis">`+
    upper(1,'grandparent','上级区域与附近区域','列出附近区域',check('outerAreaEnabled','附周边大圈',v.outerAreaEnabled,gpLayerOff))+
    upper(2,'parent','所属片区与附近片区','列出附近片区')+
    line(3,'命中地点及其附近场所',check('peers',v.peers?'列附近':'不列附近',v.peers),
      '<label class="lj-expand-select-field"><span class="lj-expand-select-label">本处介绍</span>'+select('currentSummary','本处一句话介绍')+'</label>',
      num('peerLimit','附近最多',peersOff)+num('peerSummaries','其中附介绍',peersOff)+check('containerPeers','街区、车站与商场也列附近',v.containerPeers,peersOff))+
    line(4,'下辖地点','',
      '<label class="lj-expand-select-field"><span class="lj-expand-select-label">展开范围</span>'+select('members','列出下辖地点')+'</label>',
      num('memberLimit','总数',membersOff)+num('memberSummaries','其中附介绍',membersOff),
      check('memberSceneQuotas','按当前场景分配名额',v.memberSceneQuotas,membersOff)+num('memberPerCategory','每类最多',membersOff)+'<button type="button" data-place-go="quotas">去调分类名额 →</button>')+
    line(5,'名录筛选与规则','',
      check('onlyIntroducedOrFavorite','只列有介绍或已收藏的对象',v.onlyIntroducedOrFavorite)+
      check('timeOfDayWeighting','按时段调整附近推荐',v.timeOfDayWeighting),
      `<label class="lj-expand-select-field" title="${hints.adultPlacesMode}"><span class="lj-expand-select-label">成人场所</span>${select('adultPlacesMode','成人场所规则',adultMode)}</label>`)+
    `</div><aside class="lj-expand-quickview"><div data-expansion-quickview>${renderExpansionQuickviewInner(settings,previewState)}</div></aside></div></details>`;
}
