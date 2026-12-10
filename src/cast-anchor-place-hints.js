// LJ-2.4-ANCHOR-HINT: a place description belongs to the map location, independently of a character's habit.
import { canonicalPlaceTypeNode, resolveCanonicalTypeId } from './place-taxonomy-v3.js';
import { placeIntroduction, placeReferenceType } from './place-metadata.js';
import { buildStandardAnchorPath, cleanName, foldKey } from './cast-anchor-spatial-catalog.js';
import { educationAndWorkAnchors } from './cast-character-reader.js';

const clearVenueSuffix = /(?:书店|书局|书屋|书房|图书馆|红茶馆|茶馆|茶室|茶屋|咖啡馆|咖啡厅|喫茶店|餐厅|饭店|食堂|拉面店|面包店|居酒屋|酒吧|便利店|超市|商场|百货店|药房|药店|小学|中学|高校|高中|学校|学园|学院|大学|校区|医院|诊所|酒店|旅馆|民宿|公寓|车站|机场|港口|码头|银行|邮局|警察署|公园|庭园|神社|寺院|教堂|温室|博物馆|美术馆|电影院|剧场|体育馆|运动场|游泳馆|动物园|水族馆|植物园|商业街|住宅街|一带|周边)(?:\s+[\p{L}\d]+(?:店|分馆|分院|校区)?)?$/u;
const shortTypes = new Map([
  ['24小时连锁便利店', '便利店'],
  ['昭和复古纯吃茶', '纯喫茶'],
]);
const genericTypes = new Set(['场所', '地点', '设施', '行政区', '场馆', '其他']);

function shortType(entity) {
  const ids = [entity.typeId, entity.materialTypeId, ...(entity.typePathIds || []).slice().reverse(), entity.peer?.materialTypeId];
  const nodes = ids.map(id => canonicalPlaceTypeNode(resolveCanonicalTypeId(id))).filter(Boolean);
  const node = nodes.find(entry => entry.isLeaf) || nodes[0];
  const label = node?.name || [entity.subtype, placeReferenceType(entity)]
    .find(value => typeof value === 'string' && value.trim() && !genericTypes.has(value.trim()));
  if (!label) return '';
  const short = shortTypes.get(label) || label.replace(/[（(][^（）()]*[）)]/gu, '').trim();
  if (short.length <= 18) return short;
  return canonicalPlaceTypeNode(node?.parentId)?.name || short;
}

function firstSentence(text) {
  const sentence = String(text || '').split(/[。！？!?\r\n]/u, 1)[0].replace(/\s+/gu, ' ').trim();
  const chars = Array.from(sentence);
  return chars.length <= 30 ? sentence : chars.slice(0, 29).join('').replace(/[，、；：,;:]$/u, '') + '…';
}

export function anchorPlaceHint(entity, data = {}) {
  if (!entity) return '';
  const special = entity.userCreated || entity.fictionalStageBoost || entity.sourceCalendarBase === 'free'
    || Boolean(data.placeEdits?.created?.[entity.id]);
  if (special) {
    const intro = firstSentence(placeIntroduction(entity, data) || entity.introduction);
    if (intro) return intro;
  } else if (clearVenueSuffix.test(cleanName(entity)) || entity.isAdministrative || entity.browseOnly) {
    return '';
  }
  const type = shortType(entity);
  return !special && type && cleanName(entity).includes(type) ? '' : type;
}

async function findSavedPlace(slot, catalog, data) {
  if (slot.entityId) return catalog.get?.(slot.entityId) || await catalog.resolve?.(slot.entityId);
  if (!catalog.search) return null;
  const parts = slot.path.split('·').map(part => part.trim()).filter(Boolean);
  const leaf = parts.at(-1);
  if (!leaf) return null;
  const key = parts.map(foldKey).join('·');
  const queries = new Set([parts.slice(-2).join(' '), leaf]);
  for (const query of queries) {
    const limit = 32;
    const hits = await catalog.search(query, { regionCode:'00', limit:limit + 1, exactFirst:true });
    if (!hits || hits.length > limit) continue;
    let found = null;
    for (const hit of hits) {
      if (hit.browseOnly || foldKey(cleanName(hit)) !== foldKey(leaf)) continue;
      const path = await buildStandardAnchorPath(hit, {catalog, data});
      if (path.split('·').map(foldKey).join('·') !== key) continue;
      if (found && found.id !== hit.id) return null;
      found = hit;
    }
    if (found) return found;
  }
  return null;
}

export async function fillAnchorPlaceHints(characters, catalog, data = {}) {
  if (!catalog) return characters;
  const hints = new Map();
  async function fill(slot) {
    if (!slot?.path || Object.hasOwn(slot, 'placeHint')) return slot;
    const key = JSON.stringify([slot.entityId, slot.path]);
    if (!hints.has(key)) {
      let place;
      try { place = await findSavedPlace(slot, catalog, data); } catch { /* A saved location can outlive its map. */ }
      hints.set(key, place ? anchorPlaceHint(place, data) : null);
    }
    const placeHint = hints.get(key);
    return placeHint === null ? slot : { ...slot, placeHint };
  }
  const result = [];
  for (const character of characters) {
    const {school, work} = educationAndWorkAnchors(character);
    const home = await fill(character.home);
    const hangouts = [];
    for (const slot of character.hangouts || []) hangouts.push(await fill(slot));
    result.push({...character, home, school:await fill(school), work:await fill(work), hangouts});
  }
  return result;
}
