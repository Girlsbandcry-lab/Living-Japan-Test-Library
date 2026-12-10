import {packSha256} from './region-pack-resources.js';
import {sharedMaterialId} from './material-identifiers.js';
import {materialGroupId,materialPackageId} from './material-library.js';
import {standingTextSlots} from './environment-standing-body.js';
import {ownCategory} from './retired-material-migration.js';

// LJ-351-EVENT-TARGETS: the previous leaf ID now addresses its activity, without creating a directory or a switch group.
export async function loadBundledEventTargets(readOfficialEV) {
  const file = await readOfficialEV();
  const key = await packSha256(new TextEncoder().encode(JSON.stringify([file.mapId,file.authorId,file.workId])));
  return bundledEventTargets(file,key);
}

export function bundledEventTargets(file,key) {
  const result = new Map();
  for (const f of file.fragments) {
    if (!f.subjectId) continue;
    const id = sharedMaterialId(key,f.subjectId,'category');
    let row = result.get(id);
    if (!row) {
      row = {id,parentId:sharedMaterialId(key,f.categoryId,'category'),name:f.subjectName,regionId:f.regionId,fragmentIds:[]};
      result.set(id,row);
    }
    row.fragmentIds.push(sharedMaterialId(key,f.id,'fragment'));
  }
  return result;
}

export function migrateFlattenedEventState(state, targets) {
  if (!state || !targets?.size) return false;
  let changed = false;
  const lib = state.materialLibrary || {};
  const settings = [state.livingJapanSettings,state.settings].filter(Boolean);
  for (const [id,target] of targets) {
    const key = materialGroupId(id);
    for (const policy of settings) {
      if (!Object.hasOwn(policy.groups || {},key)) continue;
      if (policy.groups[key] === false) {
        const packages = policy.packages ||= {};
        for (const frag of target.fragmentIds) packages[materialPackageId(frag)] = false;
      }
      delete policy.groups[key];
      changed = true;
    }
    const cat = lib.categories?.[id];
    if (!cat) continue;
    const fields = {};
    if (cat.name && cat.name !== target.name) fields.subjectName = cat.name;
    for (const field of ['activationKeywords','adultOnly','headingMode','displayTitle','semanticEmission']) {
      if (Object.hasOwn(cat,field)) fields[field] = cat[field];
    }
    if (Object.keys(fields).length) {
      const fragments = lib.fragments ||= {};
      for (const frag of target.fragmentIds) fragments[frag] = {id:frag,categoryId:target.parentId,...fields,...fragments[frag]};
    }
    delete lib.categories[id];
    changed = true;
  }
  for (const category of Object.values(lib.categories || {})) {
    const target = targets.get(category.parentId);
    if (target) { category.parentId = target.parentId; changed = true; }
  }
  for (const f of Object.values(lib.fragments || {})) {
    const target = targets.get(f.categoryId);
    if (!target) continue;
    f.categoryId = target.parentId;
    f.subjectId = target.id;
    f.subjectName ||= target.name;
    changed = true;
  }
  for (const [id,row] of standingTextSlots(state.livingJapanTextOverrides)) {
    const target = targets.get(ownCategory(id));
    if (!target || !row.body.trim() || lib.fragments?.[id]) continue;
    state.materialLibrary = lib;
    (lib.fragments ||= {})[id] = {id,categoryId:target.parentId,subjectId:target.id,subjectName:target.name,
      standingBody:true,regionId:target.regionId,title:target.name};
    changed = true;
  }
  return changed;
}
