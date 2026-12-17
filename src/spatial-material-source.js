import { JAPAN_SPATIAL_DIRECTORY } from '../data/materials/japan-spatial-directory.js';
import { spatialCategoryId } from './legacy-spatial-ids.js';
import { withBuiltinPriorityKeywords } from './generic-venue-intents.js';

export const spatialMaterialFormat = 'living-japan-spatial-materials';

// LJ-QUEUE-2.1-SUBJECTS: the directory owns names and parents; each optional book supplies only its prose.
export function spatialMaterialRelease(file) {
  if (file?.format !== spatialMaterialFormat) return file;
  const {subjects, layer, ...header} = file;
  if (!['IN','EX'].includes(layer) || !subjects || typeof subjects !== 'object' || Array.isArray(subjects)) {
    throw new Error('空间词条作品需要指定场馆或户外通道，以及按分类编号保存的正文。');
  }
  const categories = JAPAN_SPATIAL_DIRECTORY.filter(node => node.layer === layer).map(node => {
    const row = {id:node.id, canonicalId:node.id, name:node.name, layer, nodeRole:node.nodeRole};
    if (node.parentId) row.parentId = node.parentId;
    for (const key of ['activationKeywords','displayTitle','headingMode','defaultExpansionTag','expansionTag','timeWeights','spatialKind','priorityKeywords']) {
      if (node[key] !== undefined) row[key] = node[key];
    }
    return withBuiltinPriorityKeywords(row);
  });
  const known = new Set(categories.map(row => row.id));
  if (Array.isArray(header.bindings)) header.bindings = header.bindings.map(link => {
    const id = spatialCategoryId(link?.categoryId);
    return known.has(id) ? {...link,categoryId:id} : link;
  });
  const fragments = [], seen = new Set();
  for (const [key,subject] of Object.entries(subjects)) {
    const categoryId = spatialCategoryId(key);
    if (!known.has(categoryId)) throw new Error('空间词条找不到所属分类：' + key);
    if (seen.has(categoryId)) throw new Error('同一分类同时使用新旧编号：' + categoryId);
    seen.add(categoryId);
    if (!subject || !Array.isArray(subject.slices)) throw new Error('分类缺少条件切片列表：' + categoryId);
    if (subject.base != null) fragments.push({...subject.base, categoryId, ownBody:true});
    for (const slice of subject.slices) fragments.push({...slice, categoryId});
  }
  return {...header, format:'living-japan-materials', categories, fragments};
}
