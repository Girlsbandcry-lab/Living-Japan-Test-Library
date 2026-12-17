import {buildEnvironmentSubjects} from '../src/environment-material-subjects.js';
import {isEnvironmentDirectory} from '../src/material-subject-targets.js';
import {folderScope} from '../src/environment-directory.js';
import {environmentSubjectControlId,materialCategoryNodeId,materialGroupId,MATERIAL_ANY_REGION_ID} from '../src/material-library.js';

// LJ-R74-TREE: only a real parent owns a row. Region membership controls applicability, never the directory path.
export function addEnvironmentTree(data,nodes,packageNodes,readingOnly,acceptsFragment) {
  const library=data.materialLibrary;
  const subjects=buildEnvironmentSubjects(data,{includeDrafts:!readingOnly,acceptsFragment});
  const packages=new Map(data.packages.filter(pkg=>pkg.materialFragmentId).map(pkg=>[pkg.materialFragmentId,pkg]));
  const sample=subject=>subject.base || subject.slices[0].fragment;
  const targetId=subject=>sample(subject).subjectId || subject.categoryId;
  const counts=new Map();
  for (const subject of subjects) counts.set(targetId(subject),(counts.get(targetId(subject)) || 0)+1);
  const parentNode=(layer,id)=>id ? materialCategoryNodeId(id) : 'layer:'+layer;
  function add(info) {
    const node={...info,children:[]};
    nodes.set(node.id,node);
    return node;
  }
  function scopeFields(parentId,regionId,providerId,explicit) {
    const region=library.regions?.[regionId];
    const parentScope=parentId && folderScope(library,parentId);
    return {regionId:regionId || MATERIAL_ANY_REGION_ID,scopeProviderId:providerId,explicitScope:explicit,
      parentScopeId:parentScope?.providerId,
      separateScope:Boolean(explicit && parentScope?.providerId),
      contextTerms:region ? [region.name,...(region.searchAliases || [])] : []};
  }
  for (const category of Object.values(library.categories)) {
    if (!isEnvironmentDirectory(library,category.id) || acceptsFragment && !acceptsFragment({},category)) continue;
    const {id,layer,parentId}=category;
    const scope=folderScope(library,id);
    const own=Boolean(category.authorRegionId);
    add({id:materialCategoryNodeId(id),name:category.name,categoryId:id,layer,
      parentId:parentNode(layer,parentId),kind:'material-category',type:'分类目录',
      ...scopeFields(parentId,scope.regionId,scope.providerId,own),
      terms:[...(category.searchAliases || []),...(own ? library.regions?.[scope.regionId]?.searchAliases || [] : [])],
      control:{kind:'group',id:materialGroupId(id)}});
  }
  for (const subject of subjects) {
    const category=library.categories[subject.categoryId],fragment=sample(subject),target=targetId(subject);
    const directoryId=Object.hasOwn(fragment,'subjectParentId') ? fragment.subjectParentId :
      isEnvironmentDirectory(library,category.id) ? category.id : category.parentId;
    const parentId=parentNode(subject.layer,directoryId);
    const multiple=counts.get(target)>1;
    const id=multiple || nodes.has(materialCategoryNodeId(target)) ? 'environment-subject:'+subject.id : materialCategoryNodeId(target);
    const inherited=fragment.inheritRegion===true;
    const scope=inherited && directoryId && folderScope(library,directoryId);
    const node=add({id,name:subject.name,layer:subject.layer,kind:'material-subject',type:subject.layer==='TN'?'环境词条':'活动词条',
      categoryId:category.id,parentId,environmentSubject:subject,targetId:target,
      ...scopeFields(directoryId,subject.regionId,scope?.providerId,!inherited),
      showEventRegion:multiple,sliceIds:[],bodyControls:[],
      terms:directoryId!==category.id && isEnvironmentDirectory(library,category.id) ? [] : [category.name,...(category.searchAliases || [])],
      control:{kind:'group',id:environmentSubjectControlId(category,fragment)}});
    const entries = subject.base ? [{fragment:subject.base,title:'常设基底'},...subject.slices] : subject.slices;
    for (const {fragment,title} of entries) {
      const pkg = packages.get(fragment.id);
      if (!pkg) continue;
      const control = {kind:'package',id:pkg.id};
      const entry = add({id:'package:'+pkg.id,name:title,layer:subject.layer,kind:'package',type:'词条片段',parentId:id,
        categoryId:category.id,regionId:fragment.regionId,packageId:pkg.id,package:pkg,fragmentId:fragment.id,
        subjectSlice:true,control,terms:[title]});
      packageNodes.set(pkg.id,entry);
      node.sliceIds.push(entry.id);
      node.bodyControls.push(control);
      if (!Object.hasOwn(fragment,'sliceLabel')) node.terms.push(title);
    }
    node.hasDirectProse = true;
  }
}
