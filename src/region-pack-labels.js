// LJ-PACK-NAMES · 取自九区发布目录。安装清单只有编号，离线时与目录共用同一套名称。
export const DEFAULT_PACKS = [
  ['metro', '首都圈', '东京、神奈川、埼玉、千叶'], ['hokkaido', '北海道', '北海道'],
  ['tohoku', '东北', '青森、岩手、宫城、秋田、山形、福岛'], ['kanto', '北关东', '茨城、栃木、群马'],
  ['chubu', '中部', '中部地区'], ['kinki', '近畿', '近畿地区'], ['chugoku', '中国', '中国地区'],
  ['shikoku', '四国', '四国地区'], ['kyushu-okinawa', '九州·冲绳', '九州、冲绳'],
];

const labels=new Map(DEFAULT_PACKS.flatMap(([id,name])=>[[id,name],[id+'-reserve',name+'街角储备']]));
export const regionPackName=id=>labels.get(id);

// LJ-PACK-FILTER · 只列目录中实际载入的地区，储备和待启用包不另占一项。
export function availableRegionPacks(regions) {
  const byPack=new Map();
  for(const r of regions){
    const code=String(r?.code || '');
    if(!code || code==='00' || r.available===false)continue;
    const id=r.packageId || (['11','12','13','14','metro'].includes(code)?'metro':r.groupCode || code);
    if(!byPack.has(id))byPack.set(id,{id,name:regionPackName(id) || r.groupName || r.name || id,codes:new Set()});
    const {codes}=byPack.get(id);
    codes.add(code);
    for(const sub of r.regionCodes || [])codes.add(String(sub));
  }
  return [...byPack.values()];
}
