import {isEnvironmentLayer} from './environment-standing-body.js';
import {releaseUnusedCalendars} from './calendar-impact.js';
import {environmentSubjectControlId, materialGroupId, materialPackageId, materialRegionGroupId,
  materialRegionRows, materialScopedSwitchId} from './material-library.js';

// A board directory can itself be the scope id. Keep the rule, including its switches, without keeping the deleted place.
export function detachBoardArea(draft,data,id) {
  if (!data.boardFolderRegions?.[id]) return;
  const raw=draft.materialLibrary, groups=draft.livingJapanSettings?.groups;
  const fragments=Object.values(raw.fragments).filter(row=>!row.inheritRegion && row.regionId===id);
  const used=fragments.length || Object.values(raw.categories).some(row=>row.authorRegionId===id);
  const to=used?'local-area:'+crypto.randomUUID():null;
  if (used) raw.regions[to]={id:to,name:'缺少成员',parentId:null,scopeKind:'direct',memberIds:[],memberLabels:{}};
  delete raw.regions[id];
  const move=(table,from,next)=>{
    if (!table || !Object.hasOwn(table,from)) return;
    if (to) table[next]=table[from];
    delete table[from];
  };
  move(groups,materialRegionGroupId(id),materialRegionGroupId(to));
  for (const cat of Object.values(data.materialLibrary.categories)) {
    const row=raw.categories[cat.id];
    if (row?.authorRegionId===id) row.authorRegionId=to;
    move(row?.regionWakeModes,id,to);
    if (cat.layer==='TN') move(groups,materialGroupId(cat.id,id),materialGroupId(cat.id,to));
  }
  for (const row of fragments) row.regionId=to;
  // Inherited entries have no place ID in the save, but their switches use the effective scope.
  for (const source of Object.values(data.materialLibrary.fragments)) {
    if (source.regionId!==id) continue;
    const category=data.materialLibrary.categories[source.categoryId];
    if (isEnvironmentLayer(category?.layer))
      move(groups,environmentSubjectControlId(category,source),environmentSubjectControlId(category,{...source,regionId:to}));
  }
}

// LJ-R72-MATERIAL-CLEANUP: only retire controls owned by entries lost in this save.
export function cleanupDeletedMaterialState(draft,before,after) {
  releaseUnusedCalendars(draft.materialLibrary,draft.placeExclusiveEntries);
  const old=before.materialLibrary, next=after.materialLibrary;
  const {groups,packages}=draft.livingJapanSettings || {};
  const dropGroup=id=>{
    if (!Object.hasOwn(after.defaultSettings.groups,id)) delete groups?.[id];
  };
  const areas=Object.values(old.regions).filter(row=>
    (row.scopeKind==='group' || row.scopeKind==='direct') && !next.regions[row.id] && !draft.materialLibrary.regions[row.id]);
  for (const area of areas) dropGroup(materialRegionGroupId(area.id));

  for (const category of Object.values(old.categories)) {
    const id=category.id, deleted=!next.categories[id];
    if (deleted) dropGroup(materialGroupId(id));
    if (category.layer!=='TN') continue;
    for (const area of deleted ? materialRegionRows(old) : areas) dropGroup(materialGroupId(id,area.id));
  }
  if (areas.length) for (const [id,category] of Object.entries(draft.materialLibrary.categories)) {
    const modes=category.regionWakeModes;
    if (!modes || !areas.some(area=>Object.hasOwn(modes,area.id))) continue;
    for (const area of areas) delete modes[area.id];
    if (!Object.keys(modes).length) delete category.regionWakeModes;
    if (Object.keys(category).every(field=>field==='id')) delete draft.materialLibrary.categories[id];
  }

  for (const row of Object.values(old.fragments)) {
    if (next.fragments[row.id] || row.builtin || before.sharedMaterials?.fragments?.[row.id] ||
        before.boardMaterials?.fragments?.[row.id] || next.categories[row.categoryId]?.hiddenSliceIds?.includes(row.id)) continue;
    const pid=materialPackageId(row.id);
    delete packages?.[pid];
    dropGroup(materialScopedSwitchId(pid));
    const category=old.categories[row.categoryId];
    if (isEnvironmentLayer(category.layer)) dropGroup(environmentSubjectControlId(category,row));
  }
}
