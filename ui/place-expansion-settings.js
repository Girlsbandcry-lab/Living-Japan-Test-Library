import { jumpLabel } from './jump-label.js';
import { clampPlaceCount, expansionCountLimits, normalizePlaceExpansion, summaryLimits } from '../src/place-expansion-options.js';
import { createLivingAreaExpansion, renderLivingAreaExpansion } from '../src/living-area-expansion.js';
import { TIME_BAND_LABELS } from '../src/peer-time-weights.js';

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
    typeId: 'in.complex-amenities.mall-building.shopping-mall',
    categoryCode: '商',
    hasBody: true,
    summary: '直面秋叶原站电气街南口广场的十层兴趣商业大楼，外墙高挂黄色发光招牌，集中了手办模型、卡牌专门店与寄售格仔铺',
  });
  const tenants = [
    ['S_SHOP0', 'Yellow Submarine秋叶原本店Mint', '卡片与桌游专门店', '漫', true, '六层集换式卡牌与角色模型专门店，玻璃柜陈列稀有单卡并设对战桌区'],
    ['S_SHOP1', 'K-BOOKS秋叶原本馆', '动漫周边与同人专门店', '漫', false, '占满整层货架的角色徽章、亚克力立牌与画集细分寄售专门店'],
    ['S_SHOP2', '海洋堂Hobby Lobby东京', '手办美少女模型与拼装模型店', '漫', false, '陈列精涂生物与机甲原型手办的老牌模型直营展售店'],
    ['S_SHOP3', 'AmiAmi秋叶原Radio会馆店', '手办美少女模型与拼装模型店', '漫', false, '四层大型手办与角色周边卖场，设新作灰模玻璃展柜'],
    ['S_SHOP4', '宇宙船秋叶原店', '手办美少女模型与拼装模型店', '漫', false, '特摄怪兽、美系电影模型与复古玩具收藏专门店'],
    ['S_SHOP5', 'Volks秋叶原分柜', '手办美少女模型与拼装模型店', '漫', false, '球形关节人偶服饰配件与模型涂装工具专柜'],
    ['S_SHOP6', '骏河屋秋叶原收售馆', '二手中古书店与音像店', '旧', false, '二手绝版模型、怀旧游戏卡带与周边淘货柜台'],
    ['S_SHOP7', '秋叶原清仁无线零件铺', '电器电子零件专门店', '店', false, '保留老无线电会馆传统的开关线材、焊台与微控制器零件铺'],
    ['S_SHOP8', '银座Lion秋叶原Radio馆', '西式啤酒屋与洋食居酒屋', '酒', false, '地下一层复古砖墙生啤大厅，供应现打生啤与铁板洋食'],
    ['S_SHOP9', 'GiGO秋叶原街机层', '街机游戏中心与抓娃娃机厅', '游', false, '音游机台与景品抓娃娃机密集排布的娱乐楼层'],
    ['S_SHOP10', '礼堂屋顶特设展厅', '美术展览活动厅', '馆', false, ''],
  ].map(([id, name, type, categoryCode, hasBody, summary]) => add(id, name, {
    type, categoryCode, hasBody, summary,
  }));
  link(bldg, ...tenants);

  const streetNeighbors = [
    ['S_BOUTIQUE', '外神田设计师买手精选店', '潮流买手精选服饰店', '服', '玻璃幕墙陈列独立设计师时装与手工皮具的精品买手店', 'in.specialty.fashion-beauty.select-shop'],
    ['S_IZAKAYA', '高架下赤提灯烧鸟酒场', '烧鸟专门店', '酒', '铁道桥洞下炭火现烤鸡肉串与冰镇嗨棒的深夜酒场', 'in.drinking.izakaya-kushi.yakitori'],
    ['S_KONBINI', '罗森外神田24小时便利店', '24小时连锁便利店', '便', '全天亮灯供应现煮关东煮、热咖啡与ATM便民服务的街角24h便利店', 'in.retail.convenience-super.konbini'],
    ['S_NEAR1', '牛丼专门Sambo', '大众食堂与街角定食屋', '食', '外神田街角营业数十年的传统牛丼老铺，店内保持安静快吃的默契规矩', 'in.dining.teishoku-fast.gyudon'],
    ['S_NEAR2', '丸五日式猪排', '日式猪排与炸物专门店', '食', '秋叶原小巷内常年排队的厚切低温慢炸里脊猪排专门店', 'in.dining.teishoku-fast.tonkatsu'],
    ['S_ADULT1', '外神田深夜成人音像书店', '成人书店与音像杂货店', '风', '挂有十八禁暖帘的窄梯多层成人音像与同人画册专门店', 'in.adult.video-dating.adult-shop'],
    ['S_NEAR3', '秋叶原UDX大楼', '综合商业设施与写字楼', '商', '铁道西侧带二层高架行人天桥与餐饮街的大型复合商办大厦', 'in.complex-amenities.mall-building.zakkyo-biru'],
    ['S_NEAR4', '神田万世桥mAAch商业长廊', '铁道高架下商业长廊', '商', '明治红砖铁道拱廊改建的临水文创杂货与精酿咖啡长廊', 'in.complex-amenities.mall-building.under-viaduct-mall'],
    ['S_NEAR5', '猫耳概念咖啡NEKOKAJI', '主题装扮概念咖啡酒吧', '咖', '霓虹招牌二楼的女仆概念咖啡吧，供应手绘蛋包饭与特调饮品', 'in.subculture.maid-oshi-stage.concept-bar'],
    ['S_NEAR6', 'Super Potato复古游戏馆', '复古主机与怀旧游戏店', '旧', '堆满红白机卡带、旧攻略本与顶楼怀旧投币机台的三层专门店', 'in.subculture.game-tcg-cosplay.retro-videogame'],
    ['S_NEAR7', '大黑屋秋叶原票券铺', '金券票务与杂货铺', '店', '街口玻璃窗贴满新干线回数券与展览门票的迷你票铺', 'in.retail.home-kiosk.kinken-shop'],
    ['S_NEAR8', '外神田高架下零件小摊', '电子零件摊铺', '摊', '', 'in.retail.home-kiosk.general-specialty-shop'],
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
    materialLibrary: { categories: {}, fragments: {}, regions: {}, places: {}, bindings: {} },
  };
}

const SAMPLE_EXPANSION_DATA = buildSampleExpansionGraph();

export function sampleExpansionLivingOutput(settings = {}, scope = 'current', lastField = '') {
  const focusId = (scope === 'members' || lastField === 'containerPeers') ? 'S_BLDG' : 'S_SHOP0';
  const adultMode = ['preset', 'night_open'].includes(settings.adultPlacesMode) ? settings.adultPlacesMode : 'hidden';
  const effectiveSettings = {
    masterEnabled: true,
    namedPlaceBodiesEnabled: true,
    layers: { TN: true, EX: true, IN: true, EV: true, ...(settings.layers || {}) },
    groups: {},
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
  const plan = createLivingAreaExpansion(SAMPLE_EXPANSION_DATA, [focusId], effectiveSettings, { random: () => 0, storyState: sampleClockState });
  const rendered = renderLivingAreaExpansion(SAMPLE_EXPANSION_DATA, plan, SAMPLE_EXPANSION_DATA.packages, { diagnostics: { selected: [] } });
  const timeSuffix = useLateNightSample ? ' · 23:30 深夜示例' : ' · 14:00 日间示例';
  return {
    directPlaceIds: [focusId],
    directText: rendered.directText,
    nearbyText: rendered.nearbyText,
    sections: rendered.sections,
    outputContexts: rendered.outputContexts,
    adultNightWindow: plan.adultNightWindow ?? null,
    timeBand: plan.timeBand ?? null,
    sampleFocusLabel: (focusId === 'S_BLDG' ? '秋叶原Radio会馆（商场整楼范例）' : 'Yellow Submarine秋叶原本店Mint（馆内单店范例）') + timeSuffix,
  };
}

function splitPromptBlocks(text) {
  return String(text || '').split(/\n{2,}/u).map(part => part.trim()).filter(Boolean).map(raw => {
    const lines = raw.split('\n');
    const headMatch = /^### 【(.+?)】(?:（(.+?)）)?$/u.exec(lines[0] || '');
    return {
      raw,
      heading: headMatch ? lines[0] : '',
      name: headMatch?.[1] || '',
      role: headMatch?.[2] || '',
      bodyLines: headMatch ? lines.slice(1) : lines,
    };
  });
}

function splitFocusBlockParts(block, ctx) {
  const lines = block.bodyLines;
  const listStarts = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^- (?:下辖地点|附近场所|附近片区|附近区域|附近大圈)：/u.test(lines[i])) listStarts.push(i);
  }
  const proseEnd = listStarts.length ? listStarts[0] : lines.length;
  const proseLines = lines.slice(0, proseEnd);
  const introLine = ctx?.hasIntroduction && proseLines.length ? proseLines[0] : '';
  const bodyLines = ctx?.hasIntroduction ? proseLines.slice(1) : proseLines;
  const lists = new Map();
  for (let idx = 0; idx < listStarts.length; idx++) {
    const start = listStarts[idx];
    const end = idx + 1 < listStarts.length ? listStarts[idx + 1] : lines.length;
    const label = /^- ([^：]+)：/u.exec(lines[start])?.[1] || '';
    lists.set(label, lines.slice(start, end).join('\n'));
  }
  return { introLine, bodyLines, lists };
}

function formatSectionFilterHint(sec, limit, settings = {}, living = null) {
  if (!sec) return '';
  const notes = [];
  if (living?.timeBand && TIME_BAND_LABELS[living.timeBand]) {
    notes.push(TIME_BAND_LABELS[living.timeBand]);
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

export function extractExpansionScopeSnippet(living, scope = 'current', settings = {}) {
  const v = normalizePlaceExpansion(settings?.placeExpansion);
  const contexts = living?.outputContexts || [];
  const sections = living?.sections || [];
  const focusCtx = contexts.find(c => c.isFocus) || null;
  const focusName = focusCtx?.name || sections[0]?.sourceName || '当前地点';
  const nearbyBlocks = splitPromptBlocks(living?.nearbyText);
  const directBlocks = splitPromptBlocks(living?.directText);

  if (scope === 'grandparent') {
    const matched = nearbyBlocks.filter(b => b.role === '上级区域' || b.role === '周边大圈');
    const secP2 = sections.filter(s => s.layer === 'p2' || s.layer === 'outer');
    const listedCount = secP2.reduce((sum, s) => sum + (s.outputCount || 0), 0);
    const eligibleCount = secP2.reduce((sum, s) => sum + (s.eligibleCount || 0), 0);
    const introCount = secP2.reduce((sum, s) => sum + (s.introductionIds?.length || 0), 0);
    const names = matched.map(b => `【${b.name}】（${b.role}）`).join('、');
    if (matched.length) {
      const capHint = eligibleCount > 0 && eligibleCount === listedCount && eligibleCount < v.grandparentPeerLimit
        ? `（同区共 ${eligibleCount} 处）`
        : '';
      return {
        objectLine: `对应对象：${names}`,
        statsPill: v.grandparentPeersEnabled ? `附近列出 ${listedCount}/${eligibleCount} 处${capHint} · 附介绍 ${introCount} 处` : '未展开附近区域',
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
    return { objectLine: realUpper ? `上级区域：${realUpper.ownerName}` : `当前焦点：${focusName}`, statsPill: '本层当前 0 输出', text: reason, isEmpty: true };
  }

  if (scope === 'parent') {
    const matched = nearbyBlocks.filter(b => b.role === '所属片区' || b.role === '所在场所');
    const secP1 = sections.filter(s => s.layer === 'p1');
    const listedCount = secP1.reduce((sum, s) => sum + (s.outputCount || 0), 0);
    const eligibleCount = secP1.reduce((sum, s) => sum + (s.eligibleCount || 0), 0);
    const introCount = secP1.reduce((sum, s) => sum + (s.introductionIds?.length || 0), 0);
    const names = matched.map(b => `【${b.name}】（${b.role}）`).join('、');
    if (matched.length) {
      const capHint = eligibleCount > 0 && eligibleCount === listedCount && eligibleCount < v.parentPeerLimit
        ? `（同商圈共 ${eligibleCount} 处同级片区）`
        : '';
      return {
        objectLine: `对应对象：${names}`,
        statsPill: v.parentPeersEnabled ? `附近片区 ${listedCount}/${eligibleCount} 处${capHint} · 附介绍 ${introCount} 处` : '未展开附近片区',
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
    return { objectLine: realArea ? `所属片区：${realArea.ownerName}` : `当前焦点：${focusName}`, statsPill: '本层当前 0 输出', text: reason, isEmpty: true };
  }

  if (scope === 'members') {
    const inSec = sections.find(s => s.layer === 'in');
    const listedCount = inSec?.outputCount || 0;
    const eligibleCount = inSec?.eligibleCount || 0;
    const introCount = inSec?.introductionIds?.length || 0;
    const filterHint = formatSectionFilterHint(inSec, v.memberLimit, settings, living);
    const pieces = [];
    for (const block of directBlocks) {
      const ctx = contexts.find(c => c.name === block.name && c.isFocus) || focusCtx;
      const { lists } = splitFocusBlockParts(block, ctx);
      if (lists.has('下辖地点')) pieces.push([block.heading, lists.get('下辖地点')].filter(Boolean).join('\n'));
    }
    if (pieces.length) {
      return {
        objectLine: `对应对象：【${focusName}】的下辖名录`,
        statsPill: `下辖列出 ${listedCount}/${eligibleCount} 处${filterHint} · 附介绍 ${introCount} 处`,
        text: pieces.join('\n\n'),
        isEmpty: false,
      };
    }
    let why = `当前焦点「${focusName}」是最末级单店，名下没有下辖子点位（点上方「范例对照」可试调商场整楼的下辖名额）。`;
    if (v.members === 'off') why = '已设为「不列出下辖地点」，下辖名录当前不输出。';
    else if (inSec?.disabledControl === 'members') why = `已设为「仅街区与园区展开」，楼宇／车站／商场「${focusName}」内部下辖点位当前不展开。`;
    else if (inSec && inSec.limit === 0) why = '下辖「总数」已设为 0 处，不列出下辖地点。';
    else if (inSec?.linkedCount > 0 && eligibleCount === 0) why = `「${focusName}」虽有 ${inSec.linkedCount} 处子点位，但均未命中当前筛选范围${filterHint}。`;
    return { objectLine: `对应对象：【${focusName}】`, statsPill: '下辖当前 0 处', text: why, isEmpty: true };
  }

  // scope === 'current' (命中地点及其附近场所)
  const outSec = sections.find(s => s.layer === 'out');
  const listedCount = outSec?.outputCount || 0;
  const eligibleCount = outSec?.eligibleCount || 0;
  const introCount = outSec?.introductionIds?.length || 0;
  const filterHint = formatSectionFilterHint(outSec, v.peerLimit, settings, living);
  const pieces = [];
  for (const block of directBlocks) {
    const ctx = contexts.find(c => c.name === block.name && c.isFocus) || focusCtx;
    const { introLine, bodyLines, lists } = splitFocusBlockParts(block, ctx);
    const out = [block.heading];
    if (introLine) out.push(introLine);
    if (bodyLines.length) {
      const joined = bodyLines.join(' ').trim();
      const snippet = joined.length > 52 ? joined.slice(0, 52) + '…' : joined;
      out.push(`（本处常驻正文 ${joined.length} 字：${snippet}）`);
    }
    if (lists.has('附近场所')) {
      out.push(lists.get('附近场所'));
    } else if (outSec?.disabledControl === 'containerPeers') {
      out.push('（当前命中对象属于街区／车站／商场；开启「街区、车站与商场也列附近」后即在此列出同级周边场所）');
    } else if (!v.peers) {
      out.push('（已关闭「列出附近场所」，仅保留命中地点本身）');
    } else if (outSec && outSec.limit === 0) {
      out.push('（「附近最多」已设为 0 处，不列附近场所）');
    }
    pieces.push(out.filter(Boolean).join('\n'));
  }
  const pill = !v.peers
    ? '未列附近场所'
    : outSec?.disabledControl === 'containerPeers'
      ? '街区／车站／商场默认不列附近'
      : `附近列出 ${listedCount}/${eligibleCount} 处${filterHint} · 附介绍 ${introCount} 处`;
  return {
    objectLine: `对应对象：【${focusName}】本处介绍与附近场所`,
    statsPill: pill,
    text: pieces.join('\n\n') || `当前焦点「${focusName}」暂无本处介绍与附近场所输出。`,
    isEmpty: !pieces.length,
  };
}

export function renderExpansionQuickviewInner(settings = {}, previewState = {}) {
  const scope = EXPANSION_PREVIEW_SCOPES.some(([id]) => id === previewState.scope) ? previewState.scope : 'current';
  const hasLiveHit = Boolean(previewState.liveLiving?.directPlaceIds?.length);
  const requestedMode = previewState.sourceMode || 'auto';
  const effectiveSource = requestedMode === 'sample' ? 'sample' : (hasLiveHit ? 'live' : (requestedMode === 'live' && previewState.liveChecked ? 'live-empty' : 'sample-fallback'));

  let living = null;
  let sourceBanner = '';
  if (effectiveSource === 'live') {
    living = previewState.liveLiving;
    sourceBanner = previewState.liveSourceLabel ? `当前聊天激活（${previewState.liveSourceLabel}）` : '当前聊天激活';
  } else if (effectiveSource === 'live-empty') {
    sourceBanner = '当前聊天与输入框暂未命中任何地点';
  } else {
    living = sampleExpansionLivingOutput(settings, scope, previewState.lastField);
    sourceBanner = effectiveSource === 'sample-fallback'
      ? (previewState.liveBusy ? '正在读取当前聊天命中…（先以内置范例展示）' : `当前聊天未命中地点，自动用范例演示 · ${living.sampleFocusLabel}`)
      : `内置范例 · ${living.sampleFocusLabel}`;
  }

  const snippet = living
    ? extractExpansionScopeSnippet(living, scope, settings)
    : {
      objectLine: sourceBanner,
      statsPill: '待输入地点',
      text: '当前聊天或输入框里还没有可识别的地点名称。在酒馆输入框写一个地名，或点上方「范例对照」即可立即查看数字调整前后的对应片段。',
      isEmpty: true,
    };

  const isLiveBtnOn = requestedMode === 'live' || (requestedMode === 'auto' && hasLiveHit);
  const isSampleBtnOn = !isLiveBtnOn;
  const sourceBtns = `<div class="lj-expand-quick-seg" role="group" aria-label="速览资料来源">` +
    `<button type="button" data-expand-quick-source="live" class="${isLiveBtnOn ? 'on' : ''}" aria-pressed="${isLiveBtnOn}">当前激活${hasLiveHit ? '' : '（无命中）'}</button>` +
    `<button type="button" data-expand-quick-source="sample" class="${isSampleBtnOn ? 'on' : ''}" aria-pressed="${isSampleBtnOn}">范例对照</button>` +
    `</div>`;
  const scopeBtns = `<div class="lj-expand-quick-tabs" role="tablist" aria-label="速览对应分段">` +
    EXPANSION_PREVIEW_SCOPES.map(([id, label]) =>
      `<button type="button" role="tab" data-expand-quick-scope="${id}" class="${scope === id ? 'on' : ''}" aria-selected="${scope === id}">${esc(label)}</button>`
    ).join('') +
    `</div>`;

  return `<div class="lj-expand-quick-bar">${sourceBtns}${scopeBtns}<button type="button" class="lj-quota-quiet lj-expand-full-link" data-expansion-preview>${jumpLabel('settings','diagnostic','查看诊断')}</button></div>` +
    `<div class="lj-expand-quick-meta"><span>${esc(sourceBanner)} · <strong>${esc(snippet.objectLine)}</strong></span><span class="lj-expand-quick-pill">${esc(snippet.statsPill)}</span></div>` +
    `<pre class="lj-expand-quick-body${snippet.isEmpty ? ' is-empty' : ''}">${esc(snippet.text)}</pre>`;
}

const choices = {
  currentSummary: [['withoutBody','仅无常驻正文时显示（默认）'],['always','始终显示'],['off','不显示']],
  members: [['all','列出全部下辖场所与点位（默认）'],['areas','仅街区与园区展开，楼宇车站商场不列'],['off','不列出下辖地点']],
  adultPlacesMode: [
    ['hidden','不出现（默认）'],
    ['night_open','夜间显示并优先推荐（18:00–05:00）'],
    ['preset','全天允许（按下方分类名额）'],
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
  peers: '列出当前焦点同楼或同片区周边的其他场所（单类上限同时受下方「附近与下辖地点分类名额」场景控制）',
  containerPeers: '普通店铺默认列附近。开启后，直接命中街区、车站或商场时也列出其同级周边',
  memberSceneQuotas: '开启后，按下方「附近与下辖地点分类名额」的场景设置分配各类数量，「每类最多」停用',
  memberPerCategory: '已改由「按当前场景分配名额」控制。关闭该开关后恢复每类上限',
  onlyIntroducedOrFavorite: '包含带一句话介绍、常驻正文、有效专属词条或 ★ 收藏的地点。筛后为 0 处时收起该栏',
  timeOfDayWeighting: '默认开启：每个细类（含商业街、买手店、餐饮、夜场及公建）内置带前后缓冲冗余的活跃时段提降曲线，白天提权商铺展馆，夜间提权酒场夜宵并让 24 小时便利店／旅馆／交番／站点入池；下方各分类名额仅作最大出现上限（0＝完全不出现）',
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

  const gpOff = !v.grandparentEnabled ? '需先开启左侧「显示本层」' : '';
  const gpPeerOff = gpOff || (!v.grandparentPeersEnabled ? '需先开启左侧「列出附近区域」' : '');
  const p1Off = !v.parentEnabled ? '需先开启左侧「显示本层」' : '';
  const p1PeerOff = p1Off || (!v.parentPeersEnabled ? '需先开启左侧「列出附近片区」' : '');
  const peersOff = !v.peers ? '需先开启左侧「列出附近场所」' : '';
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
  const check=(key,title,checked,tone='scope',disabledReason='')=>{
    const tip = disabledReason || hints[key] || '';
    return `<label class="lj-expand-toggle"${tip ? ` title="${tip}"` : ''} data-expansion-tone="${tone}"><input type="checkbox" role="switch" data-place-expansion="${key}" ${checked?'checked':''}${disabledReason?' disabled':''}><span>${title}</span></label>`;
  };
  const line=(title,...groups)=>row(title,`<div class="lj-expand-fields">${groups.map(group=>`<div>${group}</div>`).join('')}</div>`,'');
  const upper=(key,title,peerTitle,extra='')=>{
    const layerOffReason = !v[key+'Enabled'] ? '需先开启左侧「显示本层」' : '';
    const peerOffReason = layerOffReason || (!v[key+'PeersEnabled'] ? `需先开启左侧「${peerTitle}」` : '');
    return line(title,
      check(key+'Enabled','显示本层',v[key+'Enabled'],'scope')+check(key+'Summary','附本层介绍',v[key+'Summary'],'intro',layerOffReason)+extra,
      check(key+'PeersEnabled',peerTitle,v[key+'PeersEnabled'],'peers',layerOffReason)+
        num(key+'PeerLimit','附近最多',peerOffReason)+num(key+'PeerSummaries','其中附介绍',peerOffReason));
  };
  const gpLayerOff = !v.grandparentEnabled ? '需先开启左侧「显示本层」' : '';
  const peersOff = !v.peers ? '需先开启左侧「列出附近场所」' : '';
  const membersOff = v.members === 'off' ? '当前已设为「不列出下辖地点」' : '';
  return `<details class="lj-settings-fold-card lj-expansion-card" data-settings-card="expansion" ${open?'open':''}><summary class="lj-settings-fold-summary"><span class="lj-fold-title"><strong>周边与下辖地点展开</strong></span><span class="lj-fold-badge">附近 ${v.peers?v.peerLimit:0}·下辖 ${v.members==='off'?0:v.memberLimit}</span></summary>`+
    upper('grandparent','上级区域与附近区域','列出附近区域',check('outerAreaEnabled','附周边大圈',v.outerAreaEnabled,'scope',gpLayerOff))+
    upper('parent','所属片区与附近片区','列出附近片区')+
    line('命中地点及其附近场所','<label class="lj-expand-select-field"><span class="lj-expand-select-label">本处介绍</span>'+select('currentSummary','本处一句话介绍')+'</label>',
      check('peers','列出附近场所',v.peers,'peers')+num('peerLimit','附近最多',peersOff)+num('peerSummaries','其中附介绍',peersOff)+
      check('containerPeers','街区、车站与商场也列附近',v.containerPeers,'peers',peersOff))+
    line('下辖地点',select('members','列出下辖地点')+check('memberSceneQuotas','按当前场景分配名额',v.memberSceneQuotas,'peers',membersOff),
      num('memberPerCategory','每类最多',membersOff)+num('memberLimit','总数',membersOff)+num('memberSummaries','其中附介绍',membersOff))+
    line('名录筛选范围',check('onlyIntroducedOrFavorite','只列有介绍或已收藏的对象',v.onlyIntroducedOrFavorite,'intro')+
      check('timeOfDayWeighting','按时刻自动调优昼夜与24h权重',v.timeOfDayWeighting,'scope')+
      `<label class="lj-expand-select-field" title="${hints.adultPlacesMode}"><span class="lj-expand-select-label">成人场所</span>`+select('adultPlacesMode','成人场所规则',adultMode)+'</label>')+
    `<div class="lj-expand-quickview" data-expansion-quickview>${renderExpansionQuickviewInner(settings, previewState)}</div></details>`;
}
