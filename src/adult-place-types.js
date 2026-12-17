import { canonicalPlaceTypePath } from './place-taxonomy-v3.js';
import { spatialCategoryId } from './legacy-spatial-ids.js';
function adultKey(type) {
  return type === '风' || canonicalPlaceTypePath(type).includes('IN_C000632') || type === 'EX_C000032';
}
export function adultType(id,index) {
  id = spatialCategoryId(id);
  return index?.byId.get(id)?.pathIds.findLast(adultKey) || (adultKey(id) ? id : null);
}
export function isAdultPeerCategory(id,index) {
  return Boolean(adultType(id,index));
}
export const ADULT_BOOST_CATEGORIES = ['IN_C000632', 'EX_C000032', '风'];
export function isAdultPlaceRow(item, customIds) {
  const row = item?.entity || item;
  if (!row) return false;
  const adult = id => typeof id === 'string' && (isAdultPeerCategory(id) || customIds?.includes(id));
  return adult(row.typeId) || adult(row.materialTypeId) || adult(row.classificationId) || adult(row.categoryCode) ||
    adult(row.peer?.materialTypeId) || adult(row.peer?.categoryCode) || row.typePathIds?.some(adult) === true ||
    row.peer?.typePathIds?.some(adult) === true;
}
