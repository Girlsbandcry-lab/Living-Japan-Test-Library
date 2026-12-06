// LJ-R43-PEX-OVERLAYS: preserve personal edits when their title exactly matches a retired official title.
const officialTitles = {
  pex_00a3v_01: ['调神社周边〔小带〕·浦和宿故乡市', '浦和宿故乡市'],
  pex_00a3v_02: ['调神社周边〔小带〕·浦和祭神轿巡游', '浦和祭神轿巡游'],
  pex_00a3v_03: ['调神社周边〔小带〕·十二日市', '十二日市'],
  pex_00ah9_01: ['市政府周边·浦和鳗鱼祭', '浦和鳗鱼祭'],
  pex_033lb_01: ['奏之杜〔大带〕·谷津玫瑰园盛花期', '谷津玫瑰园盛花期'],
  pex_060m8_01: ['浅草桥·夜间闭市与高架下酒场', '浅草桥夜间闭市与高架下酒场'],
  pex_060m8_02: ['浅草桥·藏前神社早樱与金合欢花期', '藏前神社早樱与金合欢花期'],
  pex_060m8_03: ['浅草桥·鸟越祭', '鸟越祭'],
  pex_0b0yq_01: ['大学通〔大带〕·春季樱花与夜樱', '大学通春季樱花与夜樱'],
  pex_0b0yq_02: ['大学通〔大带〕·天下市与秋季市民祭', '天下市与秋季市民祭'],
  pex_0b0yq_03: ['大学通〔大带〕·深秋银杏黄叶季', '大学通深秋银杏黄叶季'],
  pex_0b0yq_04: ['大学通〔大带〕·冬季彩灯季', '大学通冬季彩灯季'],
  pex_0ehck_01: ['高岛平·高岛平节', '高岛平节'],
};

export function migrateMetroExclusiveTitles(entries) {
  if (!entries) return entries;
  let result = entries;
  for (const [placeId, list] of Object.entries(entries)) {
    if (!list || typeof list !== 'object') continue;
    let changed = list;
    for (const [key, row] of Object.entries(list)) {
      if (typeof row?.id !== 'string' || !Object.hasOwn(officialTitles, row.id)) continue;
      const [oldTitle, title] = officialTitles[row.id];
      if (placeId !== row.id.split('_')[1].toUpperCase() || row.title !== oldTitle) continue;
      if (changed === list) changed = Array.isArray(list) ? list.slice() : {...list};
      changed[key] = {...row, title};
    }
    if (changed === list) continue;
    if (result === entries) result = {...entries};
    result[placeId] = changed;
  }
  return result;
}
