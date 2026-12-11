import { buildEnvironmentSubjects } from '../src/environment-material-subjects.js';
import { environmentSubjectControlId, categoryPath, materialCategoryNodeId, materialGroupId, materialRegionPath } from '../src/material-library.js';

const group = (id, regionId) => ({kind:'group', id:materialGroupId(id, regionId)});

export function addEnvironmentTree(data, nodes, packageNodes, readingOnly, acceptsFragment) {
  const library = data.materialLibrary, subjects = buildEnvironmentSubjects(data,{includeDrafts:!readingOnly,acceptsFragment});
  const categories = Object.values(library.categories).filter(row => ['TN','EV'].includes(row.layer));
  const parents = new Set(categories.map(category => category.parentId));
  const packages = new Map(data.packages.filter(pkg => pkg.materialFragmentId).map(pkg => [pkg.materialFragmentId,pkg]));
  const counts = new Map();
  const categoryKey = subject => materialCategoryNodeId(subject.categoryId, subject.layer === 'TN' ? subject.regionId : '');
  for (const subject of subjects) counts.set(categoryKey(subject),(counts.get(categoryKey(subject)) || 0) + 1);
  const add = node => {
    if (!nodes.has(node.id)) nodes.set(node.id,{...node,children:[]});
    return nodes.get(node.id);
  };
  const directory = (category,regionId,parentId) => add({
    id:materialCategoryNodeId(category.id,regionId), name:category.name, categoryId:category.id,
    layer:category.layer, regionId, parentId, kind:'material-category', type:'分类目录',
    terms:category.searchAliases || [], control:group(category.id,regionId),
  });
  function regionBranch(root,regionId) {
    let parentId = materialCategoryNodeId(root.id);
    for (const region of materialRegionPath(library,regionId).filter(row=>library.isolatedBoard || row.id!=='jp' || row.id===regionId)) {
      parentId = add({id:materialCategoryNodeId(root.id,region.id),layer:'TN',categoryId:root.id,regionId:region.id,
        name:region.id==='@any'?'通用·不限地域':region.name,kind:'material-region',type:'适用地域',parentId,
        terms:region.searchAliases || [],control:group(root.id,region.id)}).id;
    }
    return parentId;
  }
  for (const category of categories) {
    if (acceptsFragment && !acceptsFragment({},category)) continue;
    if (category.environmentKind==='subject' && !parents.has(category.id)) continue;
    if (!category.parentId) directory(category,'','layer:'+category.layer);
    else if (category.layer === 'EV') directory(category,'',materialCategoryNodeId(category.parentId));
    else if (!readingOnly && category.environmentKind==='folder') {
      const chain=categoryPath(library,category.id), regionId=category.authorRegionId || '@any';
      let parentId=regionBranch(chain[0],regionId);
      for(const part of chain.slice(1)) parentId=directory(part,regionId,parentId).id;
    }
  }
  for (const subject of subjects) {
    const chain = categoryPath(library,subject.categoryId), root = chain[0], category = chain.at(-1);
    const isWeather = subject.layer === 'TN';
    const directoryId = categoryKey(subject);
    const multiEntry = counts.get(directoryId) > 1;
    const topSubject = !multiEntry && !parents.has(category.id) && !category.parentId && category.environmentKind==='subject';
    const merge = topSubject || counts.get(directoryId) === 1 && !parents.has(category.id) && subject.name === category.name && category !== root;
    let parentId = materialCategoryNodeId(root.id);
    if (topSubject) parentId='layer:'+subject.layer;
    else if (isWeather) {
      parentId=regionBranch(root,subject.regionId);
      for (const subcategory of chain.slice(1,merge ? -1 : undefined)) parentId = directory(subcategory,subject.regionId,parentId).id;
    } else {
      const parent = category.parentId ? materialCategoryNodeId(category.parentId) : 'layer:EV';
      parentId = merge ? parent : directory(category,'',parent).id;
    }
    const id = merge ? directoryId : 'environment-subject:'+subject.id;
    if (merge) nodes.delete(id);
    const node = add({id, name:subject.name, layer:subject.layer, kind:'material-subject', type:isWeather ? '环境词条' : '活动词条',
      categoryId:category.id, regionId:subject.regionId, parentId, environmentSubject:subject,
      showEventRegion:!isWeather && multiEntry && category.environmentKind==='subject', sliceIds:[], bodyControls:[],
      terms:[category.name,...(category.searchAliases || [])], control:{kind:'group',id:environmentSubjectControlId(category,subject.base || subject.slices[0].fragment)}});
    const entries = subject.base ? [{fragment:subject.base,title:'常设基底'},...subject.slices] : subject.slices;
    for (const {fragment,title} of entries) {
      const pkg = packages.get(fragment.id);
      if (!pkg) continue;
      const control = {kind:'package',id:pkg.id};
      const entry = add({id:'package:'+pkg.id,name:title,layer:subject.layer,kind:'package',type:'词条片段',parentId:id,
        categoryId:category.id,regionId:fragment.regionId,packageId:pkg.id,package:pkg,fragmentId:fragment.id,
        subjectSlice:true,control,terms:[title,fragment.title]});
      packageNodes.set(pkg.id,entry);
      node.sliceIds.push(entry.id);
      node.bodyControls.push(control);
      node.terms.push(title,fragment.title);
    }
    node.hasDirectProse = true;
  }
}
