import {CLIMATE_SUBREGIONS} from '../data/materials/japan-climate-areas.js';

export const MATERIAL_REGIONS = [
  { id: 'jp', name: '日本全国', searchAliases: ['全国','日本全域通用','明确适用全国'], parentId: null },
  { id: 'hokkaido', name: '北海道', parentId: 'jp', prefectureCodes: ['01'] },
  { id: 'tohoku', name: '东北', parentId: 'jp', prefectureCodes: ['02', '03', '04', '05', '06', '07'] },
  { id: 'kanto', name: '关东甲信', parentId: 'jp', prefectureCodes: ['08', '09', '10', '11', '12', '13', '14', '19', '20'] },
  { id: 'hokuriku', name: '北陆', parentId: 'jp', prefectureCodes: ['15', '16', '17', '18'] },
  { id: 'tokai', name: '东海', parentId: 'jp', prefectureCodes: ['21', '22', '23', '24'] },
  { id: 'kinki', name: '近畿', parentId: 'jp', prefectureCodes: ['25', '26', '27', '28', '29', '30'] },
  { id: 'chugoku', name: '中国地方', parentId: 'jp', prefectureCodes: ['31', '32', '33', '34'] },
  { id: 'shikoku', name: '四国', parentId: 'jp', prefectureCodes: ['36', '37', '38', '39'] },
  { id: 'kyushu-n', name: '九州北部与山口', parentId: 'jp', prefectureCodes: ['35', '40', '41', '42', '43', '44'] },
  { id: 'kyushu-s', name: '九州南部', parentId: 'jp', prefectureCodes: ['45', '46'] },
  { id: 'okinawa', name: '冲绳', parentId: 'jp', prefectureCodes: ['47'] },
  { id: 'metro', name: '首都城市圈', searchAliases: ['首都圈'], parentId: 'kanto', prefectureCodes: ['11', '12', '13', '14'] },
  { id: 'kitakanto-koshin', name: '北关东·甲信', parentId: 'kanto', prefectureCodes: ['08', '09', '10', '19', '20'] },
  { id: 'tohoku-nihonkai', name: '东北日本海侧', parentId: 'tohoku', prefectureCodes: ['02', '05', '06'] },
  { id: 'tohoku-pacific', name: '东北太平洋侧', parentId: 'tohoku', prefectureCodes: ['03', '04', '07'] },
  { id: 'tokai-coast', name: '东海沿岸平原', parentId: 'tokai', prefectureCodes: ['22', '23', '24'] },
  { id: 'tokai-gifu', name: '岐阜·飞驒', parentId: 'tokai', prefectureCodes: ['21'] },
  { id: 'kinki-central', name: '京阪神与近畿内陆', parentId: 'kinki', prefectureCodes: ['25', '26', '27', '28', '29'] },
  { id: 'kinki-wakayama', name: '纪南·和歌山', parentId: 'kinki', prefectureCodes: ['30'] },
  { id: 'sanin', name: '山阴', parentId: 'chugoku', prefectureCodes: ['31', '32'] },
  { id: 'sanyo', name: '山阳', parentId: 'chugoku', prefectureCodes: ['33', '34'] },
  { id: 'shikoku-seto', name: '四国濑户内侧', parentId: 'shikoku', prefectureCodes: ['37', '38'] },
  { id: 'shikoku-pacific', name: '四国太平洋侧', parentId: 'shikoku', prefectureCodes: ['36', '39'] },
  { id: 'kyushu-s-main', name: '南九州本土', parentId: 'kyushu-s', prefectureCodes: ['45', '46'] },
  ...CLIMATE_SUBREGIONS,
];

const cityByNode = new Map(), nodeByCode = new Map();
for (const region of CLIMATE_SUBREGIONS) {
  for (const [id,code] of Object.entries(region.municipalities)) {
    cityByNode.set(id,{id,code,regionId:region.id});
    nodeByCode.set(code,id);
  }
}

export function climateMunicipality(entity, library) {
  if (library?.isolatedBoard) return;
  const rows=[entity.id,entity.adminNodeId,...(entity.adminPath || []),...(entity.adminNodes || [])];
  for (const item of rows) {
    const key=typeof item==='string' ? item : item?.id;
    const code=typeof key==='string' && key.startsWith('admin:') ? key.slice(6) : item?.officialCode;
    const city=cityByNode.get(key) || cityByNode.get(nodeByCode.get(code));
    if (city) return city;
  }
  if (entity.officialCode) return cityByNode.get(nodeByCode.get(entity.officialCode));
}

const prefectures = '北海道 青森 岩手 宫城 秋田 山形 福岛 茨城 栃木 群马 埼玉 千叶 东京 神奈川 新潟 富山 石川 福井 山梨 长野 岐阜 静冈 爱知 三重 滋贺 京都 大阪 兵库 奈良 和歌山 鸟取 岛根 冈山 广岛 山口 德岛 香川 爱媛 高知 福冈 佐贺 长崎 熊本 大分 宫崎 鹿儿岛 冲绳'.split(' ');
const prefecturesJa = '北海道 青森 岩手 宮城 秋田 山形 福島 茨城 栃木 群馬 埼玉 千葉 東京 神奈川 新潟 富山 石川 福井 山梨 長野 岐阜 静岡 愛知 三重 滋賀 京都 大阪 兵庫 奈良 和歌山 鳥取 島根 岡山 広島 山口 徳島 香川 愛媛 高知 福岡 佐賀 長崎 熊本 大分 宮崎 鹿児島 沖縄'.split(' ');
export function prefectureName(code) {
  const base=prefectures[Number(code)-1];
  return base ? base+({'01':'','13':'都','26':'府','27':'府'}[code] ?? '县') : '';
}
export function prefectureCode(entity = {}, library, data = null) {
  if (library?.isolatedBoard) return null;
  const paths = entity.adminPath || [];
  const adminLookup = id => data?.canonicalPlaceContexts?.adminNodes?.[id] || (Array.isArray(data?.adminNodes) ? data.adminNodes.find(n => n?.id === id) : data?.adminNodes?.[id]);
  const nodeRegionCode = [entity.adminNodeId, ...paths].filter(Boolean).map(id => adminLookup(typeof id === 'string' ? id : id?.id)?.regionCode).find(x => /^\d{2}$/.test(String(x || '')));
  const codeValue = entity.prefectureCode || (/^\d{2}$/.test(entity.regionCode || '') ? entity.regionCode : '') || nodeRegionCode || paths.map(id => String(id).match(/(?:^|:)jp:(\d{2})(?:$|:)/)?.[1] || String(id).match(/^admin:(\d{2})(?:\d{3})?$/)?.[1]).find(Boolean);
  let code = codeValue ? String(codeValue).padStart(2, '0') : climateMunicipality(entity,library)?.code.slice(0,2);
  const ancestry = JSON.stringify([entity.prefecture, entity.adminNodes, entity.adminPath, entity.regionId]);
  if (!code) {
    const english = { tokyo: '13', saitama: '11', chiba: '12', kanagawa: '14' };
    code = Object.entries(english).find(([name]) => ancestry.includes(name))?.[1];
  }
  if (!code) {
    const index = prefectures.findIndex((name, i) => ancestry.includes(name) || ancestry.includes(prefecturesJa[i]));
    if (index >= 0) code = String(index + 1).padStart(2, '0');
  }
  return Number(code)>=1 && Number(code)<=47 ? code : null;
}
export function inferClimateRegion(entity = {}, library, data = null) {
  if (!entity || typeof entity !== 'object') return null;
  if (entity.climateRegionId && (!library?.regions || library.regions[entity.climateRegionId])) return entity.climateRegionId;
  if (!library?.isolatedBoard && entity.kind==='country' && entity.id==='00001') return 'jp';
  let city=climateMunicipality(entity,library);
  if (!city && entity.adminNodeId && !library?.isolatedBoard) {
    const node=data?.canonicalPlaceContexts?.adminNodes?.[entity.adminNodeId] ||
      (Array.isArray(data?.adminNodes) ? data.adminNodes.find(n=>n?.id===entity.adminNodeId) : data?.adminNodes?.[entity.adminNodeId]);
    if (node) city=climateMunicipality(node,library);
  }
  if (city && !library?.regions?.[city.regionId]?.scopeKind) return city.regionId;
  const code=prefectureCode(entity,library,data);
  if (!code) return null;
  return [...MATERIAL_REGIONS].reverse().find(region => (region.prefectureCodes || []).map(String).map(x => x.padStart(2, '0')).includes(code))?.id || null;
}
