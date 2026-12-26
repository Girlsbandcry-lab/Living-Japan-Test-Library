import { JAPAN_SPATIAL_DIRECTORY } from '../data/materials/japan-spatial-directory.js';
import { spatialCategoryId, LEGACY_CATEGORY_REDIRECTS, legacyZooAquarium } from './legacy-spatial-ids.js';
export { LEGACY_CATEGORY_REDIRECTS };

// Canonical 46 place prefixes and legacy redirects continue to serve existing saved locations.
export const MAP_POINT_CATEGORIES_V3 = Object.freeze([{"id": "食", "label": "餐饮料理", "group": "food-drink"}, {"id": "面", "label": "面类专门", "group": "food-drink"}, {"id": "咖", "label": "咖啡茶饮", "group": "food-drink"}, {"id": "甜", "label": "烘焙甜品", "group": "food-drink"}, {"id": "酒", "label": "居酒屋与酒吧", "group": "food-drink"}, {"id": "摊", "label": "屋台与流动摊", "group": "food-drink"}, {"id": "商", "label": "商场与商业街", "group": "shopping"}, {"id": "便", "label": "便利店", "group": "shopping"}, {"id": "超", "label": "超市与生鲜铺", "group": "shopping"}, {"id": "药", "label": "药妆店", "group": "shopping"}, {"id": "服", "label": "服饰鞋包美妆", "group": "shopping"}, {"id": "书", "label": "书店文具音像", "group": "shopping"}, {"id": "店", "label": "家居百货杂货", "group": "shopping"}, {"id": "趣", "label": "户外花鸟器物", "group": "shopping"}, {"id": "旧", "label": "二手古着质屋", "group": "shopping"}, {"id": "漫", "label": "动漫游戏推活", "group": "entertainment"}, {"id": "剧", "label": "影院与演出剧场", "group": "entertainment"}, {"id": "歌", "label": "卡拉OK与录音棚", "group": "entertainment"}, {"id": "游", "label": "街机游艺与竞技", "group": "entertainment"}, {"id": "风", "label": "情侣酒店与风俗", "group": "entertainment"}, {"id": "馆", "label": "博物美术动植物馆", "group": "culture-sports"}, {"id": "图", "label": "图书馆自习工坊", "group": "culture-sports"}, {"id": "体", "label": "体育场馆与健身", "group": "culture-sports"}, {"id": "汤", "label": "钱汤温泉与桑拿", "group": "culture-sports"}, {"id": "社", "label": "神社与稻荷祠", "group": "religion"}, {"id": "寺", "label": "佛教寺院与堂宇", "group": "religion"}, {"id": "宗", "label": "教堂庙宇与灵园", "group": "religion"}, {"id": "站", "label": "铁路与地铁车站", "group": "transport"}, {"id": "交", "label": "公交港航与车务", "group": "transport"}, {"id": "医", "label": "医院诊疗与兽医", "group": "public-medical"}, {"id": "美", "label": "理发美容美甲", "group": "public-medical"}, {"id": "修", "label": "洗衣修补便民店", "group": "public-medical"}, {"id": "政", "label": "官公署与公民福祉", "group": "public-medical"}, {"id": "警", "label": "警察交番与消防", "group": "public-medical"}, {"id": "邮", "label": "邮局宅配与金融", "group": "public-medical"}, {"id": "大", "label": "大学与专门院校", "group": "education"}, {"id": "校", "label": "中小学幼保与驾校", "group": "education"}, {"id": "宿", "label": "酒店旅馆与民宿", "group": "lodging-building"}, {"id": "住", "label": "集合住宅与户建", "group": "lodging-building"}, {"id": "建", "label": "地标写字楼与场馆", "group": "lodging-building"}, {"id": "带", "label": "大片区与周边街圈", "group": "outdoor-ex"}, {"id": "街", "label": "商店街横丁与町并", "group": "outdoor-ex"}, {"id": "园", "label": "公园庭园与露营地", "group": "outdoor-ex"}, {"id": "桥", "label": "坂道桥梁与踏切", "group": "outdoor-ex"}, {"id": "水", "label": "河川湖沼与海岸岛屿", "group": "outdoor-ex"}, {"id": "山", "label": "山岳展望与史迹田园", "group": "outdoor-ex"}]);

export const MAP_POINT_GROUPS_V3 = Object.freeze([{"id": "food-drink", "label": "餐饮与茶点", "categoryIds": ["食", "面", "咖", "甜", "酒", "摊"]}, {"id": "shopping", "label": "日常零售与购物", "categoryIds": ["商", "便", "超", "药", "服", "书", "店", "趣", "旧"]}, {"id": "entertainment", "label": "亚文化、演出与游艺", "categoryIds": ["漫", "剧", "歌", "游", "风"]}, {"id": "culture-sports", "label": "文化展馆、运动与温浴", "categoryIds": ["馆", "图", "体", "汤"]}, {"id": "religion", "label": "神社寺院与宗教", "categoryIds": ["社", "寺", "宗"]}, {"id": "transport", "label": "轨道与道路交通", "categoryIds": ["站", "交"]}, {"id": "public-medical", "label": "医美便民与公共行政", "categoryIds": ["医", "美", "修", "政", "警", "邮"]}, {"id": "education", "label": "教育院校", "categoryIds": ["大", "校"]}, {"id": "lodging-building", "label": "住宿、住宅与地标建筑", "categoryIds": ["宿", "住", "建"]}, {"id": "outdoor-ex", "label": "片区、街区与自然户外", "categoryIds": ["带", "街", "园", "桥", "水", "山"]}]);

const canonicalNodes = JAPAN_SPATIAL_DIRECTORY.filter(row => row.nodeRole === 'place_type');
export const IN_PLACE_TAXONOMY_V3 = Object.freeze(canonicalNodes.filter(row => row.layer === 'IN'));
export const EX_PLACE_TAXONOMY_V3 = Object.freeze(canonicalNodes.filter(row => row.layer === 'EX'));
const v3ById = new Map([...IN_PLACE_TAXONOMY_V3, ...EX_PLACE_TAXONOMY_V3].map(row => [row.id, row]));

// LJ-SPATIAL-SHORT: read paths from the directory, never from the spelling of a category number.
const paths = new Map(), layeredPaths = new Map(), emptyPath = Object.freeze([]);
for (const node of canonicalNodes) {
  const path = [];
  for (let parent = node; parent; parent = v3ById.get(parent.parentId)) path.unshift(parent.id);
  paths.set(node.id, Object.freeze(path));
  layeredPaths.set(node.id, Object.freeze(['layer:'+node.layer,...path]));
}
// Only share an exact path. A custom parent or layer belongs to the supplied record.
export function sharedPlaceTypePath(ids) {
  if (!ids?.length) return ids;
  const expected = (ids[0]?.startsWith('layer:') ? layeredPaths : paths).get(spatialCategoryId(ids.at(-1)));
  if (expected?.length === ids.length && ids.every((id,i)=>spatialCategoryId(id)===expected[i])) return expected;
  return ids.map(spatialCategoryId);
}
export function canonicalPlaceTypeNode(id) { return v3ById.get(spatialCategoryId(id)); }
// HD-BUILTIN-TYPE-PARENT · 作品只带自建子类，跨包上级只认原板块同系统的正式分类号。
export function builtinPlaceParent(file,child) {
  if (file.mapId!=='japan' || !child.parentId || child.nodeRole!=='place_type' || child.targetId) return;
  const parent=v3ById.get(child.parentId);
  if (!parent || parent.layer!==child.layer) return;
  const id=spatialCategoryId(child.id);
  if (JAPAN_SPATIAL_DIRECTORY.some(t=>t.id===id) ||
    file.fragments.some(f=>f.categoryId===child.id && f.targetId && !f.subjectId && !f.supplement)) return;
  return parent;
}
export function canonicalPlaceTypePath(id) { return paths.get(spatialCategoryId(id)) || emptyPath; }
export function placeTypeDirectory(rows=[]) {
  const directory = new Map(v3ById);
  for (const row of rows) {
    const id=spatialCategoryId(row.id);
    if (v3ById.has(id) || id!==row.id && directory.has(id)) continue;
    directory.set(id, id===row.id ? row : {...row,id,parentId:spatialCategoryId(row.parentId)});
  }
  return directory;
}

export function withCurrentDisplayType(row,categories=v3ById) {
  if (row?.nameSurfaceVersion!==1) return row;
  const name=categories.get(row.typePathIds?.at(-1))?.name;
  if (!name || (name===row.displayType && row.type)) return row;
  // HD-PLACE-TYPE · 省略的分类文字从短号取，独立角色如「车站」原样保留。
  const type = row.type && row.type!==row.displayType ? row.type : name;
  return {...row,displayType:name,type};
}

const LEGACY_CODE_TO_V3 = Object.freeze({
  食: 'IN_C000003',
  面: 'IN_C000017',
  咖: 'IN_C000060',
  甜: 'IN_C000061',
  包: 'IN_C000061',
  酒: 'IN_C000082',
  摊: 'IN_C000685',
  商: 'IN_C000658',
  便: 'IN_C000121',
  超: 'IN_C000122',
  药: 'IN_C000128',
  服: 'IN_C000166',
  书: 'IN_C000180',
  店: 'IN_C000159',
  趣: 'IN_C000191',
  旧: 'IN_C000206',
  漫: 'IN_C000219',
  剧: 'IN_C000248',
  歌: 'IN_C000255',
  游: 'IN_C000254',
  风: 'IN_C000634',
  馆: 'IN_C000276',
  图: 'IN_C000289',
  艺: 'IN_C000277',
  体: 'IN_C000306',
  汤: 'IN_C000312',
  社: 'IN_C000323',
  寺: 'IN_C000328',
  宗: 'IN_C000334',
  站: 'IN_C000347',
  交: 'IN_C000358',
  bus: 'IN_C000358',
  医: 'IN_C000398',
  美: 'IN_C000422',
  修: 'IN_C000436',
  svc: 'IN_C000436',
  政: 'IN_C000461',
  警: 'IN_C000463',
  邮: 'IN_C000473',
  大: 'IN_C000539',
  校: 'IN_C000517',
  宿: 'IN_C000572',
  住: 'IN_C000588',
  办: 'IN_C000599',
  工: 'IN_C000609',
  建: 'IN_C000599',
  带: 'EX_C000008',
  街: 'EX_C000014',
  园: 'EX_C000087',
  桥: 'EX_C000111',
  水: 'EX_C000123',
  山: 'EX_C000142',
  景: 'EX_C000148',
  地: 'EX_C000142',
  other: 'IN_C000159',
});

// LJ-042 + SDQ20261130: historical school/government/music-venue redirects + author typeId precedence & neutral catch-alls.
export function resolveCanonicalTypeId(rawId) {
  if (!rawId) return null;
  const id = spatialCategoryId(rawId);
  if (v3ById.has(id)) return id;
  return LEGACY_CATEGORY_REDIRECTS[rawId] || LEGACY_CODE_TO_V3[rawId] || null;
}

const REAL_DEPT_STORE_RE = /百貨|百货|高島屋|髙島屋|高岛屋|伊勢丹|伊势丹|三越|大丸|松坂屋|松屋銀座|松屋浅草|そごう|崇光|西武池袋|西武渋谷|西武所沢|西武船橋|西武東戸塚|西武筑波|東急百貨|东急百货|小田急百貨|小田急百货|京王百貨|京王百货|東武百貨|东武百货|阪急百貨|阪急うめだ|阪神梅田|近鉄百貨|名鉄百貨|丸井今井|藤崎|川徳|大沼|うすい|スズラン|福田屋|八木橋|丸広|まるひろ|さいか屋|井上百貨|大和百貨|香林坊大和|遠鉄百貨|津松菱|天満屋|福屋|一畑百貨|いよてつ高島屋|鶴屋百貨|トキハ|山形屋|リウボウ/u;
const FASHION_BLDG_RE = /マルイ|丸井|MODI|モディ|LUMINE|ルミネ|PARCO|パルコ|109|OPA|オーパ|FORUS|ビブレ|VIVRE|ミロード|MYLOAD|ラフォーレ|Laforet|ルミネエスト|NEWoMan|ニュウマン|東急プラザ|ヒカリエ|スクランブルスクエア/iu;
const outletName = /アウトレット|Outlet|奥特莱斯/iu;
const shoppingName = /アトレ|atre|ららぽーと|LaLaport|イオンモール|AEON MALL|アリオ|Ario|ベイタウン|Baytown|パセオ|Paseo|购物中心|ショッピングセンター/iu;
function mallType(name, subtype) {
  if (REAL_DEPT_STORE_RE.test(name)) return 'IN_C000655';
  if (/(?:商店街|名店街)$/u.test(name)) return 'EX_C000014';
  if (outletName.test(name)) return 'IN_C000659';
  if (/地下街|チカホ|八重洲地下|ポルタ|Porta|サカエチカ|ホワイティ|なんばウォーク/iu.test(name)) return 'IN_C000661';
  if (FASHION_BLDG_RE.test(name)) return 'IN_C000657';
  return subtype === 'department_store' && !shoppingName.test(name) ? 'IN_C000655' : 'IN_C000658';
}
const WHOLE_SCHOOL_SUB_TAIL_RE = /(?:[0-9０-９A-ZＡ-Ｚ一二三四五六七八九十]+号?[館馆棟栋]|[0-9０-９A-ZＡ-Ｚ]+[棟栋]|(?:[南北東西本新別别]|中央|総合|综合|研究|教育|講義|讲义|実験|实验|記念|纪念|大学|学術|学术|国際|国际|学生|本部|法学部|経済学部|经济学部|文学部|理学部|工学部|農学部|农学部|医学部|薬学部|药学部|商学部|文理学部)(?:[\s・･]*[0-9０-９A-ZＡ-Ｚ]*号?)?[館馆棟栋]|会館|会馆|記念館|纪念馆|講堂|讲堂|礼拝堂|礼拜堂|チャペル|Chapel|ホール|Hall|タワー|Tower|ビル|Building|コモン|Commons?|プラザ|Plaza|スクエア|Square|アネックス|Annex|ドーム|Dome|センター|Center|Centre|ステーション|Station|ミュージアム|Museum|ギャラリー|Gallery|アリーナ|Arena|スタジアム|Stadium|会議場|会议场|体育館|体育馆|武道[館馆場场]|図書[館馆室]|图书[馆室]|児童[館馆室]|儿童[馆室]|学童(?:保育(?:所|室|クラブ)?|クラブ|室)?|保育(?:所|室)|キッズ(?:ルーム|クラブ)|保健室|職員室|职员室|事務室|事务室|購買(?:部|店)?|购买(?:部|店)?|生協|生协|生活協同組合|生活协同组合|食堂|カフェ|レストラン|売店|卖店|部室|クラブハウス|グラウンド|操场|運動場|运动场|野球場|棒球场|テニスコート|网球场|プール|泳池|寮|宿舎|宿舍|セミナーハウス|研讨[館馆室]|病院|医院|医療センター|医疗中心|救命救急|クリニック|診療所|诊疗所|研究所|総合研究所|综合研究所|博物館|博物馆|資料館|资料馆|美術館|美术馆|庭園|庭园|植物園|植物园|農場|农场|牧場|牧场|演習林|演习林|実験[所場林]|实验[所场林]|観測所|观测所|天文台|(?:第?[一二三四五六七八九十0-9０-９]+|[A-ZＡ-Ｚ])エリア|芸術祭|艺术祭|学園祭|学园祭|文化祭|広場|广场|同窓会|校友会|後援会|父母会|駐車場|驻车场|駐輪場|驻轮场|正門|正门|南門|北門|東門|西門|赤門|门卫|守衛|昇降口|仮校舎|假校舍)(?:\s*[A-ZＡ-Ｚ0-9０-９]*[棟栋館馆]?)?(?:\s*[（(][^）)]*[）)])?$/iu;
const WHOLE_SCHOOL_LESSON_TAIL_RE = /(?:教室|分教室|スクール|アカデミー|ラボ|塾|予備校|预备校|学習センター|学习中心|研修センター|すねっく|クラブ|ひろば|通信教育課程|通信教育课程)$/iu;
const NON_REGULAR_WHOLE_SCHOOL_TAIL_RE = /(?:幼稚園|幼稚园|保育園|保育园|こども園|認定こども園|特別支援学校|特别支援学校|盲学校|聾学校|聋学校|養護学校|养护学校|専門学校|专门学校|専修学校|专修学校|各種学校|各种学校|看護学校|看护学校|日本語学校|日本语学校|自動車学校|汽车学校|教習所|教习所|予備校|预备校)(?:[\s・･/／]*(?:[^\s・･/／]*(?:校舎|校舍|分校|キャンパス|校区)))?(?:\s*[（(][^）)]*[）)])?$/iu;
const ELEM_WHOLE_HEAD_RE = /(?:小学校?|初等学校|小学部|初等部|初等科|[一二三四五六七八九十東西南北]小|Elementary\s+School|Primary\s+School|Elem\.?)(?:[\s・･/／]*[^館馆棟栋室寮幼保専专]*(?:分校|校舎|校舍|キャンパス|校区))?(?:\s*[（(][^）)]*[）)])?$/iu;
const MID_HIGH_WHOLE_HEAD_RE = /(?:中学校|高等学校|高校|高中|初中|中等教育学校|義務教育学校|义务教育学校|小中一貫[^館馆棟栋室寮幼保]*学園|小中一贯[^館馆棟栋室寮幼保]*学园|中等部|高等部|中学部|高等科|高等学院|小中学校|[一二三四五六七八九十0-9]+中|(?:Junior\s+High|Middle|High|Secondary)\s+School)(?:[\s・･/／]*[^館馆棟栋室寮幼保専专]*(?:中学校|高等学校|高校|高中|初中|中等部|高等部|音楽科|音乐科|美術科|美术科|普通科|理数科|工業科|工业科|商業科|商业科|定時制|定时制|通信制|分校|キャンパス|校区))?(?:\s*[（(][^）)]*[）)])?$/iu;
const UNIV_WHOLE_HEAD_RE = /(?:大学|大学院|短期大学|短大|高等専門学校|高等专门学校|高専|高专|大学校|(?:University)(?:\s+of\s+[A-Za-z\s]+)?)(?:[\s・･/／]*[^館馆棟栋室寮幼保専专]*(?:キャンパス|校区|校舎|校舍|学部|大学院|研究科|商学院|短期大学部|短大部|大学校|玉川学園|玉川学园|(?:東京|东京|京都|大阪|名古屋|横浜|横滨|神戸|神户|福岡|福冈|札幌|仙台|広島|广岛|丸の内|丸之内|日本橋|日本桥|新宿|渋谷|涩谷|品川|秋葉原|秋叶原)校|[A-Za-z]+\s+Campus))?(?:\s*[（(][^）)]*[）)])?$/iu;

function wholeSchoolType(leaf, rawName) {
  const name = String(rawName || '').normalize('NFKC').trim();
  if (!name || /^(?:旧(?![^小学校中学校高等学校大学]*(?:キャンパス|校区))|元[\s・･])/u.test(name) || /(?:跡地|迹地|旧址|廃校|废校|閉校|闭校)(?:\s*[（(][^）)]*[）)])?$/u.test(name)) return;
  if (WHOLE_SCHOOL_SUB_TAIL_RE.test(name) || WHOLE_SCHOOL_LESSON_TAIL_RE.test(name) || NON_REGULAR_WHOLE_SCHOOL_TAIL_RE.test(name)) return;
  if (/特別支援|特别支援|朝鮮|朝鲜|中華学校|中华学校|インターナショナルスクール|International\s+School|専門学校|专门学校|専修学校|专修学校|旅行小学校/iu.test(name)) return;
  if (MID_HIGH_WHOLE_HEAD_RE.test(name)) return 'IN_C000517';
  if (ELEM_WHOLE_HEAD_RE.test(name) && !/(?:中学校|中学|高等学校|高校|高中|中等部|高等部)/u.test(name)) return 'IN_C000509';
  if (leaf === 'IN_C000540' && UNIV_WHOLE_HEAD_RE.test(name) && !/(?:(?:病院|医院|医療センター|医疗中心)(?![^病院医院]*(?:キャンパス|校区))|消費生活協同組合|消费生活协同组合|生協|生协|附属(?:小学校?|中学校|高等学校|高校|幼稚園|幼稚园|保育園|保育园)|付属(?:小学校?|中学校|高等学校|高校|幼稚園|幼稚园|保育園|保育园))/u.test(name)) {
    return 'IN_C000539';
  }
}

// LJ-PACK-PLACE-TYPE · 有登记分类的地点沿用资料包的短号，缺类时才从来源推断。
export function resolvePlaceTaxonomyNode(target) {
  if (!target) return v3ById.get('IN_C000599');
  // Author or personal explicit typeId takes precedence over stale base typePathIds
  if (target.typeId) {
    const explicitType = resolveCanonicalTypeId(target.typeId);
    if (explicitType && v3ById.has(explicitType)) return v3ById.get(explicitType);
  }
  const subtype = String(target.subtype || '').toLowerCase();
  const typesText = String(target.displayType || target.type || '');
  // 1. Direct or redirected typePathIds (most specific leaf wins)
  const path = Array.isArray(target.typePathIds) ? target.typePathIds : [];
  for (let i = path.length - 1; i >= 0; i--) {
    const mapped = resolveCanonicalTypeId(path[i]);
    if (mapped && v3ById.has(mapped)) {
      const node = v3ById.get(mapped);
      if (path[i] === legacyZooAquarium && (subtype === 'aquarium' || /水族/.test(typesText))) {
        return v3ById.get('IN_C000295');
      }
      return node;
    }
  }
  // 2. Direct materialTypeId
  if (target.materialTypeId || target.classificationId) {
    const mapped = resolveCanonicalTypeId(target.materialTypeId || target.classificationId);
    if (mapped && v3ById.has(mapped)) return v3ById.get(mapped);
  }
  // 3. Roles and source labels supply defaults only for unclassified places.
  if (target.livingAreaRole === 'large' || target.mapPriority === 'largeArea') {
    return v3ById.get('EX_C000003');
  }
  if (target.livingAreaRole === 'small' || target.mapPriority === 'smallArea') {
    return v3ById.get('EX_C000008');
  }
  if (subtype === 'bus_station' || subtype === 'bus_stop' || target.categoryCode === 'bus' || /公交(?:车)?站|巴士站|公共汽车站|バス停/u.test(typesText)) {
    return v3ById.get('IN_C000358');
  }
  if (target.kind === 'station' || target.officialRail || ['train_station', 'light_rail_and_subway_station', 'subway_station', 'metro_station'].includes(subtype) || typesText.includes('车站')) {
    const isSubway = subtype.includes('subway') || subtype.includes('metro') || /地下铁|地铁/.test(typesText);
    return v3ById.get(isSubway ? 'IN_C000348' : 'IN_C000347');
  }
  if (subtype) {
    for (const prefix of ['cat.' + (target.categoryCode || '店') + '.' + subtype, 'metro.detail.cat.' + (target.categoryCode || '店') + '.' + subtype]) {
      const mapped = LEGACY_CATEGORY_REDIRECTS[prefix];
      if (mapped && v3ById.has(mapped)) return v3ById.get(mapped);
    }
  }
  if (typesText) {
    if (/水族/.test(typesText)) return v3ById.get('IN_C000295');
    if (/动物园|動物園/.test(typesText)) return v3ById.get('IN_C000294');
    if (/植物园|温室/.test(typesText)) return v3ById.get('IN_C000296');
    if (/超级钱汤|通宵温浴/.test(typesText)) return v3ById.get('IN_C000313');
    if (/桑拿/.test(typesText)) return v3ById.get('IN_C000314');
    if (/钱汤|温泉|浴场/.test(typesText)) return v3ById.get('IN_C000312');
    if (/神社|稻荷/.test(typesText)) return v3ById.get('IN_C000323');
    if (/地藏|庚申/.test(typesText)) return v3ById.get('IN_C000329');
    if (/寺院|佛寺/.test(typesText)) return v3ById.get('IN_C000328');
    if (/清真寺/.test(typesText)) return v3ById.get('IN_C000336');
    if (/关帝庙|妈祖庙/.test(typesText)) return v3ById.get('IN_C000337');
    if (/教堂|教会/.test(typesText)) return v3ById.get('IN_C000334');
    if (/灵园|墓|纳骨|斋场|殡/.test(typesText)) return v3ById.get('IN_C000339');
    if (/邮局|邮便局/.test(typesText)) return v3ById.get('IN_C000473');
    if (/警察|交番|驻在所/.test(typesText)) return v3ById.get('IN_C000464');
    if (/消防/.test(typesText)) return v3ById.get('IN_C000465');
    if (/银行|信用金库/.test(typesText)) return v3ById.get('IN_C000474');
    if (/药妆/.test(typesText)) return v3ById.get('IN_C000128');
    if (/便利店/.test(typesText)) return v3ById.get('IN_C000121');
    if (/超市/.test(typesText)) return v3ById.get('IN_C000122');
    if (/古书/.test(typesText)) return v3ById.get('IN_C000182');
    if (/书店/.test(typesText)) return v3ById.get('IN_C000180');
    if (/拉面|沾面/.test(typesText)) return v3ById.get('IN_C000017');
    if (/荞麦|乌冬/.test(typesText)) return v3ById.get('IN_C000020');
    if (/面包|烘焙/.test(typesText)) return v3ById.get('IN_C000061');
    if (/蛋糕|甜品|和果子/.test(typesText)) return v3ById.get('IN_C000063');
    if (/咖啡|吃茶|喫茶/.test(typesText)) return v3ById.get('IN_C000060');
    if (/烧鸟|串烧|串炸/.test(typesText)) return v3ById.get('IN_C000083');
    if (/居酒屋|酒场|酒吧/.test(typesText)) return v3ById.get('IN_C000082');
    if (/卡拉OK/.test(typesText)) return v3ById.get('IN_C000255');
    if (/电影院|影院/.test(typesText)) return v3ById.get('IN_C000245');
    if (/音乐厅/.test(typesText)) return v3ById.get('IN_C000247');
    if (/歌舞伎|能乐/.test(typesText)) return v3ById.get('IN_C000250');
    if (/寄席/.test(typesText)) return v3ById.get('IN_C000251');
    if (/Livehouse|现场音乐/i.test(typesText)) return v3ById.get('IN_C000249');
    if (/剧场/.test(typesText)) return v3ById.get('IN_C000248');
    if (/百货|百貨|商场|购物中心|商业综合体|商业设施|奥特莱斯/.test(typesText)) return v3ById.get(mallType(target.name || target.label || typesText, subtype));
    if (/地下街/.test(typesText)) return v3ById.get('IN_C000661');
    if (/藏造|土藏/.test(typesText)) return v3ById.get('EX_C000071');
    if (/宿场町/.test(typesText)) return v3ById.get('EX_C000070');
    if (/商店街|商业街/.test(typesText)) return v3ById.get('EX_C000014');
    if (/横丁/.test(typesText)) return v3ById.get('EX_C000026');
    if (/离宫|洋馆|历史宅邸/.test(typesText)) return v3ById.get('EX_C000080');
    if (/庭园|花园|梅林|樱/.test(typesText)) return v3ById.get('EX_C000093');
    if (/儿童游园/.test(typesText)) return v3ById.get('EX_C000098');
    if (/公园|绿地|绿道/.test(typesText)) return v3ById.get('EX_C000087');
    if (/城址|城堡|天守/.test(typesText)) return v3ById.get('EX_C000077');
    if (/石碑|纪念碑|史迹旧址/.test(typesText)) return v3ById.get('EX_C000084');
    if (/贝冢|绳文|古战场/.test(typesText)) return v3ById.get('EX_C000083');
    if (/古坟|遗迹|遗址|史迹/.test(typesText)) return v3ById.get('EX_C000082');
    if (/灯塔|海岬|海崖/.test(typesText)) return v3ById.get('EX_C000137');
    if (/干潟|滩涂|湿地/.test(typesText)) return v3ById.get('EX_C000132');
    if (/海滩|海水浴|海岸/.test(typesText)) return v3ById.get('EX_C000135');
    if (/岛屿|小岛|离岛/.test(typesText)) return v3ById.get('EX_C000138');
    if (/工厂夜景|工业带/.test(typesText)) return v3ById.get('EX_C000046');
    if (/港湾|渔港|码头/.test(typesText)) return v3ById.get('EX_C000048');
    if (/瀑布|溪谷/.test(typesText)) return v3ById.get('EX_C000128');
    if (/湖泊|水坝/.test(typesText)) return v3ById.get('EX_C000130');
    if (/河流|河川|滨水/.test(typesText)) return v3ById.get('EX_C000123');
    if (/桥梁|大桥/.test(typesText)) return v3ById.get('EX_C000111');
    if (/坡道|石阶/.test(typesText)) return v3ById.get('EX_C000107');
    if (/摩天楼.*展望|高塔.*展望/.test(typesText)) return v3ById.get('IN_C000298');
    if (/观景台|展望/.test(typesText)) return v3ById.get('EX_C000148');
    if (/火山|高原/.test(typesText)) return v3ById.get('EX_C000144');
    if (/山峰|山地|森林/.test(typesText)) return v3ById.get('EX_C000142');
    if (/田园|牧场|里山/.test(typesText)) return v3ById.get('EX_C000151');
    if (/大片区|街圈|生活圈/.test(typesText)) return v3ById.get('EX_C000008');
    if (/街区/.test(typesText)) return v3ById.get('EX_C000014');
    if (/大学|短期大学|短大|高等专门学校|高专/.test(typesText) && !/医院|病院/.test(typesText)) return v3ById.get('IN_C000539');
    if (/小学/.test(typesText) && !/中学|初中|高中/.test(typesText)) return v3ById.get('IN_C000509');
    if (/中学|初中|高中|高等学校|中等教育/.test(typesText)) return v3ById.get('IN_C000517');
  }
  // 4. Structure facility / street / neighborhood smart routing before coarse categoryCode fallback
  const surface = String(target.name || target.originalName || '');
  if (target.kind === 'facility') {
    if (/アウトレット|奥特莱斯/i.test(surface)) return v3ById.get('IN_C000659');
    if (/地下街/.test(surface)) return v3ById.get('IN_C000661');
    if (/ヨドバシ|友都八喜|ビックカメラ|Bic\s*Camera|ヤマダデンキ|エディオン/i.test(surface)) return v3ById.get('IN_C000152');
    if (/ラジオ会館|アニメイト|まんだらけ|中野ブロードウェイ/.test(surface)) return v3ById.get('IN_C000219');
    if (/ホテル|酒店|旅馆|旅館/i.test(surface)) return v3ById.get('IN_C000572');
    if (/病院|医院|医療センター|医疗中心/.test(surface) && !/(?:キャンパス|校区)$/u.test(surface)) return v3ById.get('IN_C000398');
    if (/(?:幼稚園|幼稚园)(?:\s*[（(][^）)]*[）)])?$/u.test(surface)) return v3ById.get('IN_C000508');
    if (/(?:保育園|保育园|保育所|こども園)(?:\s*[（(][^）)]*[）)])?$/u.test(surface)) return v3ById.get('IN_C000507');
    if (/(?:特別支援学校|特别支援学校|盲学校|聾学校|聋学校|養護学校|养护学校)(?:\s*[（(][^）)]*[）)])?$/u.test(surface)) return v3ById.get('IN_C000515');
    if (/専門学校|专门学校|専修学校|专修学校/u.test(surface)) return v3ById.get('IN_C000545');
    if (/大学|大学院|短期大学|短大|高等専門学校|高等专门学校|高専|高专|小学校?|中学校|高等学校|高校|中等教育学校|高等学院/u.test(surface)) {
      const whole = wholeSchoolType('IN_C000540', surface);
      if (whole) return v3ById.get(whole);
      if (/大学|短期大学|短大/.test(surface)) return v3ById.get('IN_C000540');
    }
    if (/国際展示場|展示场|メッセ|Messe|ビッグサイト|フォーラム/i.test(surface)) return v3ById.get('IN_C000604');
    if (!target.categoryCode || ['景', '商', '店', 'other'].includes(target.categoryCode) || typesText === '设施') {
      return /ビル|大厦|大楼|タワー|Tower/i.test(surface) && !/百貨|百货|マルイ|LUMINE|ルミネ|PARCO|パルコ|アトレ|atre|三越|伊勢丹|高島屋|西武|東武|小田急|京王|東急/i.test(surface)
        ? v3ById.get('IN_C000599')
        : v3ById.get(mallType(surface, subtype));
    }
  }
  if (['street', 'neighborhood', 'district'].includes(target.kind)) {
    if (/アーケード|拱廊/.test(surface)) return v3ById.get('EX_C000012');
    if (/横丁|新道/.test(surface)) return v3ById.get('EX_C000026');
    if (/参道|仲見世|仲见世/.test(surface)) return v3ById.get('EX_C000066');
    return v3ById.get('EX_C000014');
  }
  const fromCode = LEGACY_CODE_TO_V3[target.categoryCode];
  if (fromCode && v3ById.has(fromCode)) return v3ById.get(fromCode);
  return v3ById.get('IN_C000599');
}
