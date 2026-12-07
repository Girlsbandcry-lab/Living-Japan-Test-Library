// LJ-FIVE-PLACE-NUMBERS-20261118: one permanent five-character place number per map, shared by all levels.
const maximum = 36 ** 5 - 1;
const personalMinimum = parseInt('U0000', 36);
const validCode = /^[0-9A-Z]{5}$/;
export const workIdentityPart = '[a-z0-9][a-z0-9_-]{0,31}';
export const workNamespace = workIdentityPart + '/' + workIdentityPart;
export const workPlaceIdPattern = '@work:' + workNamespace + '/p[0-9]{4,}';
const workPlaceCode = new RegExp('^' + workPlaceIdPattern + '$');
const workExclusiveCode = new RegExp('^@work:' + workNamespace + '/ex_[0-9]{4,}$');
const workNamespaceCode = new RegExp('^' + workNamespace + '$');
export const isShortPlaceNumber = value => typeof value === 'string' && validCode.test(value);
export function parseShortPlaceIdQuery(query) {
  if (typeof query !== 'string') return null;
  const cleaned = query.normalize('NFKC').trim().replace(/^#/, '').toUpperCase();
  return validCode.test(cleaned) && !/^0000[0-3]$/.test(cleaned) ? cleaned : null;
}
export const isWorkPlaceId = value => typeof value === 'string' && workPlaceCode.test(value);
export const isWorkExclusiveId = value => typeof value === 'string' && workExclusiveCode.test(value);
export const isPlaceEntityId = value => isShortPlaceNumber(value) || isWorkPlaceId(value);
export const isPlaceNumber = isShortPlaceNumber;
export const isOfficialPlaceNumber = value => isShortPlaceNumber(value) && value >= '00004' && value < 'U0000';

export function legacyOfficialExclusiveId(reference) {
  if (!isOfficialPlaceNumber(reference?.placeId) || !Number.isSafeInteger(reference.seq) || reference.seq < 1) return null;
  return 'pex_' + reference.placeId.toLowerCase() + '_' + String(reference.seq).padStart(2,'0');
}

export function parseLegacyOfficialExclusiveId(id,placeId) {
  if (typeof id !== 'string' || !id.startsWith('pex_') || !isOfficialPlaceNumber(placeId)) return null;
  const reference = {placeId,seq:Number(id.split('_').at(-1))};
  return legacyOfficialExclusiveId(reference) === id ? reference : null;
}

function reserveWorkId(file, kind, field, existing) {
  const namespace = file.authorId + '/' + file.workId;
  if (!workNamespaceCode.test(namespace)) throw new Error('作品作者和作品标识须以小写字母或数字开头');
  const prefix = '@work:' + namespace + '/' + kind;
  let next = file[field] ?? 1;
  if (!Number.isSafeInteger(next) || next < 1) throw new Error('作品编号的计数记录无效');
  for (const id of existing) {
    if (!id?.startsWith(prefix)) continue;
    const suffix = id.slice(prefix.length);
    if (/^[0-9]{4,}$/.test(suffix)) next = Math.max(next, Number(suffix) + 1);
  }
  if (next >= Number.MAX_SAFE_INTEGER) throw new Error('作品编号已用完');
  file[field] = next + 1;
  return prefix + String(next).padStart(4, '0');
}

export function reserveWorkPlaceId(file) {
  return reserveWorkId(file, 'p', 'nextPlaceSeq', [...file.places.map(row => row.id), ...(file.withdrawnPlaceIds || [])]);
}

export function reserveWorkExclusiveId(file) {
  return reserveWorkId(file, 'ex_', 'nextExclusiveSeq', file.places.flatMap(row => (row.exclusiveEntries || []).map(entry => entry.id)));
}
export const boardNavigationRoot = '00002';

function cursor(value) {
  if (value === undefined) return maximum;
  if (!Number.isSafeInteger(value) || value < 0 || value > maximum) throw new Error('当前地图的个人地点编号记录无效');
  return value;
}

export function mergePlaceNumberCursor(current, incoming) {
  return Math.min(cursor(current), cursor(incoming));
}

export async function reservePlaceNumber(store, { officialHighWater, hasBuiltin = () => false } = {}) {
  const lowerBound = personalMinimum - 1;
  if (isShortPlaceNumber(officialHighWater) && parseInt(officialHighWater, 36) > lowerBound) throw new Error('此资料包使用了个人地点保留的编号范围');
  let id;
  const reserve = () => store.update(async draft => {
    let serial = cursor(draft.placeNumberCursor);
    while (serial > lowerBound) {
      const code = (serial--).toString(36).toUpperCase().padStart(5, '0');
      if (Object.hasOwn(draft.placeEdits?.created || {}, code) ||
          Object.hasOwn(draft.placeEdits?.overrides || {}, code) ||
          Object.hasOwn(draft.materialLibrary?.places || {}, code) || await hasBuiltin(code)) continue;
      id = code;
      draft.placeNumberCursor = serial;
      return;
    }
    throw new Error('本地图的五位地点编号已用完');
  });
  const locks = globalThis.navigator?.locks;
  if (locks) await locks.request('living-japan-place-number:' + (store.read().boardId || 'japan'), reserve);
  else await reserve();
  return id;
}
