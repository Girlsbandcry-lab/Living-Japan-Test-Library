import { JAPAN_SPATIAL_DIRECTORY } from '../data/materials/japan-spatial-directory.js';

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
    for (const key of ['activationKeywords','displayTitle','headingMode','defaultExpansionTag','expansionTag','spatialKind']) {
      if (node[key] !== undefined) row[key] = node[key];
    }
    return row;
  });
  const known = new Set(categories.map(row => row.id));
  const fragments = [];
  for (const [categoryId,subject] of Object.entries(subjects)) {
    if (!known.has(categoryId)) throw new Error('空间词条找不到所属分类：' + categoryId);
    if (!subject || !Array.isArray(subject.slices)) throw new Error('分类缺少条件切片列表：' + categoryId);
    if (subject.base != null) fragments.push({...subject.base, categoryId, ownBody:true});
    for (const slice of subject.slices) fragments.push({...slice, categoryId});
  }
  return {...header, format:'living-japan-materials', categories, fragments};
}
