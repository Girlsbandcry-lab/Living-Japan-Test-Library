import { buildEnvironmentSubjects } from '../src/environment-material-subjects.js';
import { categoryPath, materialCategoryNodeId, materialGroupId, materialRegionPath } from '../src/material-library.js';

const group = (id, regionId) => ({kind:'group', id:materialGroupId(id, regionId)});

export function addEnvironmentTree(data, nodes, packageNodes) {
  const library = data.materialLibrary, subjects = buildEnvironmentSubjects(data);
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
  for (const category of categories) {
    if (!category.parentId) directory(category,'','layer:'+category.layer);
    else if (category.layer === 'EV') directory(category,'',materialCategoryNodeId(category.parentId));
  }
  for (const subject of subjects) {
    const chain = categoryPath(library,subject.categoryId), root = chain[0], category = chain.at(-1);
    const isWeather = subject.layer === 'TN';
    const directoryId = categoryKey(subject);
    const merge = counts.get(directoryId) === 1 && !parents.has(category.id) && subject.name === category.name && category !== root;
    let parentId = materialCategoryNodeId(root.id);
    if (isWeather) {
      const regionPath = materialRegionPath(library,subject.regionId).filter(region => library.isolatedBoard || region.id !== 'jp' || subject.regionId === 'jp');
      for (const region of regionPath) {
        const regionNode = add({id:materialCategoryNodeId(root.id,region.id), layer:'TN', categoryId:root.id,
          regionId:region.id, name:region.id==='@any' ? '通用·不限地域' : region.name, kind:'material-region', type:'适用地域', parentId, terms:region.searchAliases || [],
          control:group(root.id,region.id)});
        parentId = regionNode.id;
      }
      for (const subcategory of chain.slice(1,merge ? -1 : undefined)) parentId = directory(subcategory,subject.regionId,parentId).id;
    } else parentId = merge ? materialCategoryNodeId(category.parentId) : directoryId;
    const id = merge ? directoryId : 'environment-subject:'+subject.id;
    if (merge) nodes.delete(id);
    const node = add({id, name:subject.name, layer:subject.layer, kind:'material-subject', type:isWeather ? '环境词条' : '活动词条',
      categoryId:category.id, regionId:subject.regionId, parentId, environmentSubject:subject, sliceIds:[], bodyControls:[],
      terms:[category.name,...(category.searchAliases || [])], control:group(category.id,isWeather ? subject.regionId : '')});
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
