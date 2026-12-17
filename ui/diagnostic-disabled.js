import {diagnosticSliceName} from '../src/diagnostic-editions.js';
import {materialNumber} from '../src/material-numbers.js';
import { jumpLabel } from './jump-label.js';
import {MATERIAL_LAYER_LABELS} from '../src/material-catalog.js';
import {materialBindingTarget} from '../src/material-subject-targets.js';
import {materialCategoryControls,materialFragmentPath,materialLayerGroupId,materialRegionGroupId,materialRegionPath} from '../src/material-library.js';

const adminPrefix='LJ_ADMIN_PLACE_';
const switchLabel=page=>jumpLabel('diagnostic',page,'查看开关');
// LJ-R12-DISABLED-OVERVIEW: current switches are independent of the recorded chat outcome.
export function currentDisabledScopes(settings={},data={},placeById=()=>null) {
  const rows=[], groups=settings.groups || {}, library=data.materialLibrary;
  const closed=Object.keys(groups).filter(id=>groups[id]===false), closedSet=new Set(closed);
  const adminNodes=data.canonicalPlaceContexts?.adminNodes || {};
  const admin=id=>adminNodes[id] || placeById(id) || data.adminNodes?.find(node=>node.id===id);
  function insideClosedAdmin(id) {
    const seen=new Set();
    while (id && !seen.has(id)) {
      if (closedSet.has(adminPrefix+id)) return true;
      seen.add(id);id=admin(id)?.parentId;
    }
    return false;
  }
  const common=(id,title)=>rows.push({kind:'common',id,title,action:switchLabel('settings')});
  if (settings.masterEnabled===false) common('masterEnabled','提示注入总开关已关闭');
  else {
    for (const [layer,label] of Object.entries(MATERIAL_LAYER_LABELS)) {
      if (settings.layers?.[layer]===false) common('layer:'+layer,label+'通道已关闭');
    }
    if (settings.namedPlaceBodiesEnabled===false) common('namedPlaceBodiesEnabled','具名地点正文总开关已关闭（具体地点的常驻正文、专属词条、介绍及周边和下辖名录均暂停）');
    else {
      for (const key of closed.filter(id=>id.startsWith(adminPrefix))) {
        const id=key.slice(adminPrefix.length), node=admin(id);
        if (!insideClosedAdmin(node?.parentId)) rows.push({kind:'admin',id,title:(node?.name || node?.label || '行政区 '+id)+'的地点全组已关闭',action:switchLabel('region')});
      }
      for (const [id,on] of Object.entries(settings.placeSwitches || {})) {
        if (on!==false) continue;
        const point=placeById(id) || data.canonicalPlaceContexts?.rows?.[id];
        if (point?.adminPath?.some(entry=>insideClosedAdmin(typeof entry==='string'?entry:entry.id)) || insideClosedAdmin(point?.adminNodeId)) continue;
        rows.push({kind:'point',id,title:'「'+(point?.name || point?.label || '地点 '+id)+'」的常驻正文已在地区页暂停',action:switchLabel('region')});
      }
    }
    const catalog=new Map((data.controlGroups || []).map(g=>[g.controlGroupId,g]));
    for (const id of closed) {
      if (id.startsWith(adminPrefix)) continue;
      const group=catalog.get(id);
      if (!group || group.mode==='singleton' || settings.layers?.[group.layer]===false) continue;
      const top=materialLayerGroupId(group.layer), ancestors=[];
      let name=group.label || group.name;
      if (id!==top) ancestors.push(top);
      if (library && id.startsWith('LJ_MATERIAL_REGION_')) {
        const regionId=decodeURIComponent(id.slice('LJ_MATERIAL_REGION_'.length));
        const chain=materialRegionPath(library,regionId).filter(r=>library.isolatedBoard || r.id!=='jp' || r.id===regionId);
        ancestors.push(...chain.slice(0,-1).map(r=>materialRegionGroupId(r.id)));
      } else if (library && id.startsWith('LJ_MATERIAL_') && id.includes('/')) {
        const [reg,cat]=id.slice('LJ_MATERIAL_'.length).split('/').map(decodeURIComponent);
        if (reg) {
          const region=materialRegionPath(library,reg).filter(r=>library.isolatedBoard || r.id!=='jp' || r.id===reg);
          if (region.length) name=region.at(-1).name+' · '+name;
        }
        const category=library.categories?.[cat];
        if (category) ancestors.push(...materialCategoryControls(library,category,reg).filter(key=>key!==id));
      } else {
        let parent=group.parentControlGroupId;
        while (parent && !ancestors.includes(parent)) { ancestors.push(parent);parent=catalog.get(parent)?.parentControlGroupId; }
      }
      if (!ancestors.some(key=>closedSet.has(key))) rows.push({kind:'group',id,title:name+'全组已关闭',action:switchLabel('package')});
    }

    for(const pkg of data.packages || []) {
      if(!pkg.materialFragmentId || (settings.packages?.[pkg.id] ?? pkg.defaultEnabled)!==false) continue;
      if(settings.layers?.[pkg.layer]===false || closedSet.has(materialLayerGroupId(pkg.layer)) ||
         pkg.controlGroupIds?.some(id=>closedSet.has(id))) continue;
      const f=library?.fragments?.[pkg.materialFragmentId];
      const {sliceName,subjectName}=diagnosticSliceName(library?.categories?.[f?.categoryId],f);
      const title=sliceName || (subjectName ? subjectName+' · '+materialNumber(library,f) : f?.title || pkg.displayName);
      rows.push({kind:'package',id:pkg.id,title,
        builtinDefault:pkg.defaultEnabled===false,action:switchLabel('package')});
    }
    const pointFor=id=>placeById(id) || library?.places?.[id] || data.canonicalPlaceContexts?.rows?.[id] || {};
    const blockedPlace=id=> settings.placeSwitches?.[id]===false || insideClosedAdmin(pointFor(id).adminNodeId);
    if(settings.namedPlaceBodiesEnabled!==false) for(const [pid,list] of Object.entries(data.placeExclusiveEntries || {})) {
      if(blockedPlace(pid) || settings.layers?.EX===false) continue;
      for(const entry of list) if(entry.enabled===false && !entry.withdrawn)
        rows.push({kind:'place-exclusive',id:pid,entryId:entry.id,title:(pointFor(pid).name || pid)+' · 专属词条「'+entry.title+'」已暂停',action:switchLabel('region')});
    }
    const seenBindings=new Set();
    for(const binding of Object.values(library?.bindings || {})) {
      const pid=binding.entityId, cat=materialBindingTarget(library,binding.categoryId), key=pid+'/'+binding.categoryId;
      const piece=cat?.fragmentIds && library.fragments[cat.fragmentIds[0]];
      if(binding.enabled!==false || seenBindings.has(key) || blockedPlace(pid) || !cat || settings.layers?.[cat.layer]===false ||
         closedSet.has(materialLayerGroupId(cat.layer)) ||
         materialCategoryControls(library,piece ? library.categories[piece.categoryId] : cat,cat.regionId || '',
           piece ? materialFragmentPath(library,piece) : undefined).some(key=>closedSet.has(key))) continue;
      seenBindings.add(key);
      rows.push({kind:'place-binding',id:pid,categoryId:cat.id,title:(pointFor(pid).name || pid)+' · 关联词条「'+cat.name+'」已在本处停用',action:jumpLabel('diagnostic','region','查看挂接')});
    }
  }
  return rows;
}
