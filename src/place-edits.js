import { cleanNameList, isPlaceholderNone } from './smart-name-folding.js';
import { bindingMap, bindingKey } from './place-binding-edits.js';
import { isPlaceEntityId, isShortPlaceNumber } from './place-numbers.js';
import { isRailStation } from './station-presentation.js';
import { METRO_POINT_CATEGORIES } from './metro-point-categories.js';
import { MAP_POINT_CATEGORIES } from './map-point-categories.js';
import { resolveCanonicalTypeId, canonicalPlaceTypePath } from './place-taxonomy-v3.js';
import { spatialPlaceTypeIndex } from './spatial-place-types.js';
import { normalizeLivingAreaBoundary, withLivingAreaParentFallback } from './living-area-draw.js';
import { boardContainerLevel, boardContainerLabel } from './board-region-containers.js';
import { registeredSurfaceText, registeredAliasesOf, storedPlaceNames, surfaceActivationNames, surfaceContextActivationNames, surfaceNameOf, usesSurfaceNames } from './place-surface-names.js';

// LJ-PERSONAL-PLACE-20261102: sparse personal fields always compose over the current builtin identity.
const clone = value => value === undefined ? undefined : structuredClone(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value, key) => Object.hasOwn(value || {}, key);
const fields = ['name', 'nameSurfaceVersion', 'originalName', 'searchAliases', 'type', 'displayType', 'typeId', 'subtype', 'fullNames', 'parentId', 'parentIsNavigation', 'parentMembershipKind', 'mapStationId', 'adminNodeId', 'adminPath', 'adminNodes', 'regionCode', 'coordinates', 'boundaryGeometry', 'livingAreaSourceAdminId', 'summary', 'bindings', 'bindingRemovals','realmOverride'];
export const PLACE_EDIT_TYPES = [...METRO_POINT_CATEGORIES, ...MAP_POINT_CATEGORIES];
const editableRailStations = new Set(['IN_C000346','IN_C000347','IN_C000349']);
export const isEditableRailStationType = id => editableRailStations.has(resolveCanonicalTypeId(id));
const typeById = new Map(PLACE_EDIT_TYPES.map(row => [row.id, row]));
export function livingAreaTypeRole(typeId) {
  for(let row=typeById.get(resolveCanonicalTypeId(typeId));row;row=typeById.get(row.parentId)){
    if(row.id==='EX_C000002')return 'large';
    if(row.id==='EX_C000005')return 'small';
  }
}
export const placeEditSlotId = id => 'place-edit:' + id;
export const placeEditPackageId = id => 'LJ_USER_' + encodeURIComponent(placeEditSlotId(id));
export const placeEditIdentityIds = entity => {const id=typeof entity==='string'?entity:entity?.id;return isPlaceEntityId(id)?[id]:[];};

export function normalizePlaceEdits(raw = {}) {
  if (!object(raw) || Number(raw.schemaVersion || 1) !== 1) throw new Error('个人地点资料格式或版本无效');
  const result = { schemaVersion: 1, overrides: {}, created: {} };
  for (const table of ['overrides', 'created']) {
    if (raw[table] !== undefined && !object(raw[table])) throw new Error('个人地点记录格式无效');
    for (const [id, record] of Object.entries(raw[table] || {})) {
      if (!(table === 'created' ? isShortPlaceNumber(id) : isPlaceEntityId(id))) continue;
      if (!id || !object(record)) throw new Error('个人地点编号或记录无效');
      const row = Object.fromEntries(fields.filter(field => own(record, field)).map(field => [field, clone(record[field])]));
      if (Array.isArray(record.venueRefs) && record.venueRefs.length) row.venueRefs = clone(record.venueRefs);
      if (own(row, 'mapStationId') && row.mapStationId !== null && !isPlaceEntityId(row.mapStationId)) throw new Error('对应地图车站的地点编号无效');
      for (const field of ['name', 'originalName', 'type', 'displayType', 'subtype', 'summary']) if (own(row, field) && typeof row[field] !== 'string') throw new Error('地点文字资料格式无效');
      if (own(row, 'name') && !registeredSurfaceText(row)) throw new Error('请填写地点表面名');
      if (own(row, 'originalName')) {
        row.originalName = isPlaceholderNone(row.originalName) ? '' : row.originalName.trim();
        if (own(row, 'name') && row.originalName === row.name.trim()) row.originalName = '';
      }
      if (own(row, 'searchAliases')) {
        if (!Array.isArray(row.searchAliases) || row.searchAliases.some(value => typeof value !== 'string')) throw new Error('别名应为文字列表');
        row.searchAliases = cleanNameList(row.searchAliases);
      }
      if (own(row, 'fullNames') && (!Array.isArray(row.fullNames) || row.fullNames.some(name => typeof name !== 'string'))) throw new Error('完整激活名应为文字列表');
      if (row.fullNames) row.fullNames = cleanNameList(row.fullNames);
      if (row.boundaryGeometry != null) {
        row.boundaryGeometry = normalizeLivingAreaBoundary(row.boundaryGeometry);
        if (!row.boundaryGeometry) throw new Error('生活带范围需要至少三个有效顶点');
      }
      if (row.livingAreaSourceAdminId != null && typeof row.livingAreaSourceAdminId !== 'string') throw new Error('生活带原市区町村无效');
      if (own(row, 'coordinates') && row.coordinates !== null) {
        const c = Array.isArray(row.coordinates) ? { longitude: row.coordinates[0], latitude: row.coordinates[1] } : row.coordinates;
        if (object(c) && typeof c.mapId === 'string' && c.mapId.trim() && [c.mapX,c.mapY].every(n => Number.isFinite(n) && n>=0 && n<=1)) {
          const position = {mapId:c.mapId, mapX:c.mapX, mapY:c.mapY};
          if (Number.isFinite(c.longitude) && Number.isFinite(c.latitude) && Math.abs(c.longitude)<=180 && Math.abs(c.latitude)<=90) Object.assign(position,{longitude:c.longitude,latitude:c.latitude});
          row.coordinates = position;
        } else {
          if (!object(c) || !Number.isFinite(c.longitude) || !Number.isFinite(c.latitude) || Math.abs(c.longitude) > 180 || Math.abs(c.latitude) > 90) throw new Error('请选择有效地图落点');
          row.coordinates = { longitude: c.longitude, latitude: c.latitude };
        }
      }
      result[table][id] = row;
    }
  }
  // LJ-PILOT-MOVE-BRANCH · 下辖只保存自己的上级，行政路径随上级整支移动，旧存档读取也适用。
  const visited=new Set();
  const follow=id=>{
    const row=result.created[id] || result.overrides[id];
    if(!row || visited.has(id))return row;
    visited.add(id);
    const parent=row.parentId && follow(row.parentId);
    if(parent && own(parent,'parentId') && !boardContainerLevel(parent.typeId)){
      for(const field of ['adminNodeId','adminPath','adminNodes','regionCode'])
        if(own(parent,field))row[field]=clone(parent[field]);
    }
    return row;
  };
  for(const id of [...Object.keys(result.created),...Object.keys(result.overrides)])follow(id);
  return result;
}

export function placeEditRecord(entity, state = {}) {
  const edits = state.placeEdits || state;
  let record = null;
  for (const id of placeEditIdentityIds(entity)) {
    if (own(edits.created, id)) return { id, fields: edits.created[id], isNew: true };
    if (own(edits.overrides, id)) {
      if (!record) record = { id, fields: edits.overrides[id], isNew: false };
      else record = { ...record, fields: { ...edits.overrides[id], ...record.fields } };
    }
  }
  return record;
}

export function placeEditPermissions(builtin, isNew = false) {
  if(!isNew&&!builtin?.personalPlace&&!boardContainerLevel(builtin?.typeId)&&(builtin?.isAdministrative || builtin?.type==='行政区'))return {coordinates:false,structure:false,builtinStation:false,administrativeReferenceOnly:true,editableAliases:!['country','county','navigation-region'].includes(builtin.kind)};
  const builtinStation = !isNew && isRailStation(builtin);
  return { coordinates: true, structure: !builtinStation, builtinStation, ...(usesSurfaceNames(builtin) ? {editableNames:true} : {}) };
}

// LJ-PERSONAL-STATION-EDIT-20261124
export function permitsPlaceField(permission, key) {
  if (key === 'venueRefs') return false;
  if (permission.administrativeReferenceOnly) return key==='summary' || key==='searchAliases' && permission.editableAliases;
  if (key === 'coordinates' || key === 'boundaryGeometry') return permission.coordinates;
  if (permission.builtinStation && ['parentId','parentMembershipKind','parentIsNavigation','adminNodeId','adminPath','adminNodes','regionCode','livingAreaSourceAdminId','mapStationId','name','originalName','searchAliases','fullNames'].includes(key)) return true;
  return permission.structure || key === 'summary' || permission.editableNames && ['name','originalName','searchAliases','fullNames'].includes(key);
}

// LJ-R75-CATEGORY-LINKS: a removed personal category leaves an explicit empty assignment, even on a built-in place.
export function clearRemovedPlaceTypes(container, categoryIds) {
  if (!categoryIds.size) return;
  for (const table of [container.placeEdits?.created, container.placeEdits?.overrides, container.personalPlaces, container.materialLibrary?.places, container.customSlots]) {
    for (const row of Object.values(table || {})) {
      if (!categoryIds.has(row.typeId || row.materialTypeId || row.classificationId || row.typePathIds?.at(-1))) continue;
      Object.assign(row, {typeId:'', type:'未分类', displayType:'未分类'});
      for (const key of ['subtype','typePathIds','materialTypeId','classificationId','categoryCode','livingAreaRole']) delete row[key];
    }
  }
}

export function applyPlaceEdit(builtin, state = {}) {
  if (!builtin) return builtin;
  const record = placeEditRecord(builtin, state);
  const categories = state.spatialCategories || state.materialLibrary?.categories;
  const liveTypes = categories && spatialPlaceTypeIndex(categories).byId;
  const sourceType = builtin.typeId || builtin.materialTypeId || builtin.classificationId || builtin.typePathIds?.at(-1);
  const liveType = liveTypes?.get(sourceType);
  if (liveType && (state.isolatedBoardRuntime || !typeById.has(sourceType) || builtin.typeId && builtin.materialTypeId && builtin.typeId !== builtin.materialTypeId)) {
    builtin = {...builtin, ...spatialTypeFields(liveType)};
  } else if (liveType) {
    const stored = builtin.typePathIds || canonicalPlaceTypePath(sourceType);
    const offset = stored[0]?.startsWith('layer:') ? 1 : 0;
    if (stored.length !== liveType.pathIds.length + offset || liveType.pathIds.some((id,i)=>id!==stored[i+offset])) {
      builtin = {...builtin,typePathIds:['layer:'+liveType.layer,...liveType.pathIds]};
    }
    if (builtin.nameSurfaceVersion===1 && (builtin.displayType || builtin.type)===typeById.get(sourceType)?.label &&
        liveType.name!==(builtin.displayType || builtin.type)) {
      builtin={...builtin,displayType:liveType.name,...((!builtin.displayType || builtin.type===builtin.displayType) && {type:liveType.name})};
    }
  }
  if (!record) {
    const role = !builtin.livingAreaRole && livingAreaTypeRole(builtin.typeId || builtin.materialTypeId);
    return role ? {...builtin,livingAreaRole:role} : builtin;
  }
  const allowed = placeEditPermissions(builtin, record.isNew), patch = withLivingAreaParentFallback(record.fields,state.activeWorkPlaces);
  const applied = Object.fromEntries(Object.entries(patch).filter(([key]) => key !== 'bindings' && key !== 'bindingRemovals' && permitsPlaceField(allowed, key)));
  const result = { ...builtin, ...clone(applied), personalEdited: true, builtinStationLocked: allowed.builtinStation, ...(record.isNew ? { personalPlace: true, userCreated: true, canonicalPlace: true } : {}) };
  if (allowed.administrativeReferenceOnly) {
    if (own(applied,'searchAliases')) result.aliases = result.searchAliases = registeredAliasesOf(result);
    return result;
  }
  if (own(applied, 'type') || own(applied, 'displayType') || own(applied, 'typeId') || own(applied, 'subtype')) {
    result.displayType = result.type; delete result.typePathIds; delete result.materialTypeId; delete result.categoryCode; delete result.classificationId;
    if ((own(applied, 'type') || own(applied, 'typeId')) && !own(applied, 'subtype')) result.subtype = '';
    const level=boardContainerLevel(result.typeId);
    if(level){
      const label=boardContainerLabel({...result,displayType:applied.displayType || applied.type || builtin.displayType});
      Object.assign(result,{type:label,displayType:label,kind:level.kind,isAdministrative:true});
      delete result.livingAreaRole;
    }else if(boardContainerLevel(builtin.typeId)){
      result.isAdministrative=false;result.kind='content_object';
    }
    const unassigned = applied.typeId === '' && applied.type === '未分类';
    if (unassigned) delete result.livingAreaRole;
    const currentId=applied.typeId || sourceType;
    const current=liveTypes?.get(currentId);
    const byName=(rows,name)=>{
      const matches=rows.filter(row=>(row.name || row.label)===name);
      return matches.find(row=>row.id===currentId) || (matches.length===1 ? matches[0] : undefined);
    };
    const spatial=!level && !unassigned && (!applied.typeId && applied.type && categories
      ? byName(spatialPlaceTypeIndex(categories).rows,applied.type) || current : current);
    const selected = spatial || !level && !unassigned && !state.isolatedBoardRuntime &&
      (typeById.get(applied.typeId) || typeById.get(resolveCanonicalTypeId(applied.typeId)) ||
        !applied.typeId && (byName(PLACE_EDIT_TYPES,result.type) || typeById.get(currentId)));
    if (selected) {
      result.typeId = selected.id; result.materialTypeId = selected.id; result.type = selected.label; result.displayType = selected.label;
      const role=livingAreaTypeRole(selected.id);
      if(role)result.livingAreaRole=role;
      else if(own(applied,'type') || own(applied,'typeId'))delete result.livingAreaRole;
      if (spatial) Object.assign(result, spatialTypeFields(spatial));
      else if (selected.layer === 'IN' || selected.layer === 'EX') {
        result.typePathIds = ['layer:' + selected.layer, ...canonicalPlaceTypePath(selected.id)];
        result.classificationId = selected.id;
        result.categoryCode = selected.prefix;
      } else result.categoryCode = selected.id;
    }
  }
  if (usesSurfaceNames(result)) {
    const label = own(applied, 'name') ? applied.name.trim() : builtin.name;
    result.name = label || builtin.name || '';
    if (!result.originalName || isPlaceholderNone(result.originalName) || result.originalName.trim() === result.name) {
      delete result.originalName;
      delete result.originalNeedsContext;
    }
    const renamed = result.name !== surfaceNameOf(builtin);
    result.searchAliases = registeredAliasesOf(result);
    result.aliases = result.searchAliases;
    const builtinNonAliasActs = record.isNew ? [] : (builtin.activationAliases || []).filter(a => a && a !== builtin.name && a !== builtin.originalName);
    result.activationAliases = builtinNonAliasActs;
    if (record.isNew || own(applied, 'fullNames')) {
      delete result.fullNames;
    } else if (Array.isArray(result.fullNames)) {
      result.declaredFullNames = storedPlaceNames(result);
    }
    result.conditionalTriggers = surfaceContextActivationNames(builtin);
    if (renamed) {
      result.surfaceNeedsContext = false;
      if (result.activationName === surfaceNameOf(builtin)) delete result.activationName;
      const keepSet = new Set([...builtinNonAliasActs, ...result.searchAliases]);
      result.conditionalTriggers = result.conditionalTriggers.filter(term => term !== builtin.name || keepSet.has(term));
    }
    // Full names entered here add onto the surface name (`表面名照常生效 ＋ 额外多认个人完整激活名`).
    if (record.isNew || own(applied, 'fullNames')) {
      result.personalActivationAliases = storedPlaceNames({ fullNames:applied.fullNames, originalName:result.originalName });
    }
    const changedNames = [...(builtin.personalActivationNames || [])];
    if (record.isNew || renamed) changedNames.push(result.name);
    if (record.isNew || own(applied, 'searchAliases')) changedNames.push(...result.searchAliases);
    changedNames.push(...(result.personalActivationAliases || []));
    if (changedNames.some(Boolean)) result.personalActivationNames = [...new Set(changedNames.filter(Boolean))];
    if (renamed || own(applied, 'fullNames') || own(applied, 'searchAliases') || record.isNew) result.personalFullTriggers = surfaceActivationNames(result);
  } else {
    if (own(applied, 'name')) result.activationName = applied.name;
    if (own(applied, 'fullNames')) { result.personalFullTriggers = [...applied.fullNames]; result.fullNames = [...applied.fullNames]; result.declaredFullNames = result.fullNames; }
  }
  if (record.isNew && isEditableRailStationType(result.typeId)) {
    result.kind = 'station'; result.mapRole = 'station'; result.railTier = 'local';
  }
  if (own(applied, 'mapStationId')) {
    result.officialRail = { ...builtin.officialRail, mapStationId:applied.mapStationId, sourceGroupCodes:[] };
  }
  if (own(applied, 'parentId')) {
    result.personalParentEdited = true;
    if (usesSurfaceNames(result)) result.activationParentIds = [];
    result.related = (builtin.related || []).filter(edge => edge.kind !== 'within');
    if (applied.parentId && applied.parentId !== result.adminNodeId && !result.parentIsNavigation &&
        !String(applied.parentId).startsWith('admin:') && !String(applied.parentId).startsWith('navigation:')) result.related.push({ id: applied.parentId, kind: 'within', ...(applied.parentMembershipKind ? {membershipKind:applied.parentMembershipKind} : {}) });
    result.parents = applied.parentId ? [{ id: applied.parentId, regionCode: result.regionCode }] : [];
  }
  return result;
}

function spatialTypeFields(row) {
  return {typeId:row.id, materialTypeId:row.id, classificationId:row.id, type:row.name, displayType:row.name,
    typePathIds:['layer:' + row.layer,...row.pathIds], categoryCode:row.categoryCode};
}

const categorySignatures = new WeakMap();
export function placeEditCategorySignature(categories) {
  if (!categories) return '';
  if (!categorySignatures.has(categories)) {
    const rows = spatialPlaceTypeIndex(categories).rows;
    categorySignatures.set(categories,JSON.stringify(rows.map(row => [row.id,row.name,row.parentId,row.layer,row.categoryCode])));
  }
  return categorySignatures.get(categories);
}

export function placeEditValues(entity = {}) {
  const parentId = entity.parentId ?? entity.parents?.[0]?.id ?? entity.related?.find(edge => edge.kind === 'within')?.id ?? entity.adminNodeId ?? entity.adminPath?.at(-1) ?? null;
  const names = usesSurfaceNames(entity) || entity.isAdministrative && Array.isArray(entity.searchAliases)
    ? { nameSurfaceVersion: 1, name: entity.name || '', originalName: entity.originalName || '', searchAliases: registeredAliasesOf(entity), fullNames: storedPlaceNames(entity) }
    : { name: entity.name || entity.label || '', fullNames: clone(entity.personalFullTriggers || entity.fullNames || [entity.activationName || entity.name].filter(Boolean)) };
  return { ...names, type: entity.type || '具名地点', typeId: resolveCanonicalTypeId(entity.typeId || entity.typePathIds?.at(-1) || entity.materialTypeId) || entity.typeId || entity.typePathIds?.at(-1) || entity.materialTypeId || entity.categoryCode || '', subtype: entity.subtype || '',
    parentId, adminNodeId: entity.adminNodeId || entity.adminPath?.at(-1) || null, adminPath: clone(entity.adminPath || []), adminNodes: clone(entity.adminNodes || []),
    regionCode: entity.regionCode || '00', coordinates: clone(entity.coordinates || null),
    ...(own(entity,'boundaryGeometry') ? {boundaryGeometry:clone(entity.boundaryGeometry)} : {}),
    ...(entity.realmOverride && {realmOverride:clone(entity.realmOverride)}),
    ...(boardContainerLevel(entity.typeId) && {type:boardContainerLabel(entity),displayType:boardContainerLabel(entity)}),
    summary: typeof entity.summary === 'string' ? entity.summary : '',
    ...(isRailStation(entity) || isEditableRailStationType(entity.typeId) ? {mapStationId:own(entity,'mapStationId') ? entity.mapStationId : entity.officialRail?.mapStationId || null} : {}) };
}

export function applyPlaceEditsToData(data, container = {}) {
  data.placeEdits = normalizePlaceEdits(container.placeEdits);
  const contexts = data.canonicalPlaceContexts ||= { aliases: {}, rows: {}, adminNodes: {} };
  contexts.aliases ||= {}; contexts.rows ||= {};
  for (const [id, row] of Object.entries(data.placeEdits.created)) {
    contexts.rows[id] = { id, kind: 'content_object', related: [], packageIds: [placeEditPackageId(id)], ...row, ...contexts.rows[id], userCreated: true, personalPlace: true, canonicalPlace: true };
    contexts.aliases[id] = id;
  }
  const activeWorkPlaces = new Set(Object.values(contexts.rows).filter(row=>!row.personalPlace && !row.userCreated).map(row=>row.id));
  const editState = {placeEdits:data.placeEdits, activeWorkPlaces, spatialCategories:data.materialLibrary?.categories, isolatedBoardRuntime:data.isolatedBoardRuntime};
  for (const [id, row] of Object.entries(contexts.rows)) contexts.rows[id] = applyPlaceEdit(row, editState);
  // LJ-ADMIN-EDITS · 场景、储备和聊天都取本次编辑后的行政表。空列表也覆盖包内别名。
  for (const [id, patch] of Object.entries(data.placeEdits.overrides)) {
    const node=contexts.adminNodes?.[id];
    if (node && own(patch,'searchAliases')) contexts.adminNodes[id]=applyPlaceEdit({...node,isAdministrative:true},editState);
  }
  for (const [id, patch] of Object.entries({ ...data.placeEdits.overrides, ...data.placeEdits.created })) {
    const rowId = id, row = contexts.rows[id];
    if (!row || !own(patch, 'parentId') || !permitsPlaceField(placeEditPermissions(row, own(data.placeEdits.created, id)), 'parentId')) continue;
    for (const parent of Object.values(contexts.rows)) parent.related = (parent.related || []).filter(edge => edge.kind !== 'contains' || edge.id !== rowId);
    const parent = contexts.rows[row.parentId];
    if (parent) parent.related = [...(parent.related || []), { id: rowId, kind: 'contains', ...(patch.parentMembershipKind ? {membershipKind:patch.parentMembershipKind} : {}) }];
  }
  if (data.isolatedBoardRuntime && data.boardFolderRegions) {
    for (const row of Object.values(contexts.rows)) {
      const containers=(row.adminNodes || []).filter(node=>boardContainerLevel(node.typeId));
      row.adminNodeId = containers.at(-1)?.id || null; row.adminPath = containers.map(node=>node.id); row.adminNodes = containers;
      if (!boardContainerLevel(row.typeId) && (row.isAdministrative || row.type === '行政区')) {
        row.kind = 'content_object'; row.isAdministrative = false; row.type = row.displayType || '地点';
      }
    }
  }
  data.places = (data.places || []).map(place => {
    const projected = applyPlaceEdit({ ...place, id: place.placeId, name: place.label, type: place.type || '具名地点' }, editState);
    return projected.personalEdited ? { ...projected, label: projected.name } : place;
  });
  for (const item of data.packages || []) {
    const canonicalId = item.placeId;
    const entity = contexts.rows[canonicalId], record = placeEditRecord(entity || { id: item.placeId }, data);
    if (!record || item.materialFragmentId) continue;
    const permissions = placeEditPermissions(entity || {}, record.isNew);
    if (permitsPlaceField(permissions,'name') && own(record.fields, 'name') && (!item.userSlotId || container.customSlots?.[item.userSlotId]?.placeEditPrimary)) item.displayName = surfaceNameOf(entity) || record.fields.name;
    if (!usesSurfaceNames(entity) && permissions.structure && own(record.fields, 'fullNames')) {
      item.declaredFullNames = [...record.fields.fullNames]; item.personalFullTriggers = [...record.fields.fullNames]; item.fullTriggers = [...record.fields.fullNames]; item.directTriggers = [...record.fields.fullNames]; item.aliasTriggers = []; item.conditionalTriggers = []; item.dateConditionalTriggers = []; item.locationComposite = null;
    }
    if (permissions.structure && entity) {
      item.administrativeNodeId = entity.adminNodeId;
      item.administrativeControlGroupIds = (data.controlGroups || []).filter(group => group.kind === 'administrative' && group.layer === item.layer && (entity.adminPath || []).includes(group.adminNodeId)).map(group => group.controlGroupId);
      item.controlGroupIds = [...(item.controlGroupIds || []).filter(id => !(data.controlGroups || []).some(group => group.controlGroupId === id && group.kind === 'administrative')), ...item.administrativeControlGroupIds];
    }
  }
  return data;
}

export function placeEditUserSlots(container = {}, data = {}) {
  const slots = clone(container.customSlots || {});
  for (const [id, place] of Object.entries(container.placeEdits?.created || {})) {
    const slotId = placeEditSlotId(id);
    slots[slotId] ||= { id: slotId, entityId: id, name: place.name, title: place.name, layer: 'EX', ...clone(place), placeEditPrimary: true };
  }
  const contexts = data.canonicalPlaceContexts || {};
  for (const [slotId, slot] of Object.entries(slots)) {
    if (!slot.placeEditPrimary) continue;
    const id = slot.entityId, created = container.placeEdits?.created?.[id];
    const builtin = contexts.rows?.[id]
      || (data.places || []).find(row => row.placeId === id);
    const source = created ? { id, ...created } : builtin;
    // Older snapshots remain a startup fallback until their stable identity is resolved.
    if (!source) continue;
    const entity = applyPlaceEdit({ ...source, id: source.id || id, name: source.name || source.label }, container);
    slots[slotId] = { id: slotId, entityId: id, layer: slot.layer || 'EX', placeEditPrimary: true,
      ...placeEditValues(entity), ...(usesSurfaceNames(entity) ? { originalNeedsContext:entity.originalNeedsContext, surfaceNeedsContext:entity.surfaceNeedsContext } : {}),
      name: entity.name, title: entity.name, aliases: clone(entity.aliases || []) };
  }
  return slots;
}

export function placeEditMaterialLibrary(data, container = {}) {
  const library = clone(container.materialLibrary || {});
  library.places ||= {}; library.bindings ||= {};
  const processed = new Set();
  for (const [id, patch] of Object.entries({ ...container.placeEdits?.overrides, ...container.placeEdits?.created })) {
    if (!own(patch, 'bindings')) continue;
    const contexts = data.canonicalPlaceContexts || {}, source = contexts.rows?.[id] || { id, name: patch.name || library.places[id]?.name || id };
    if (processed.has(source.id)) continue;
    processed.add(source.id);
    const entity = applyPlaceEdit(source, container), ids = new Set(placeEditIdentityIds(entity)); ids.add(id);
    if (!placeEditPermissions(source, Object.hasOwn(container.placeEdits?.created || {}, id)).structure) continue;
    const owner = [...ids].find(key => own(container.placeEdits?.overrides?.[key] || container.placeEdits?.created?.[key], 'bindings')) || id;
    const selected = container.placeEdits.overrides?.[owner] || container.placeEdits.created?.[owner];
    const edited=bindingMap(selected?.bindings);
    const removed=Array.isArray(selected?.bindingRemovals) && bindingMap(selected.bindingRemovals);
    for (const [bindingId, binding] of Object.entries(library.bindings)) {
      if (!ids.has(binding.entityId)) continue;
      if (!removed || removed.has(bindingKey(binding)) || edited.has(bindingKey(binding))) delete library.bindings[bindingId];
    }
    if (!edited.size) continue;
    library.places[owner] = { ...library.places[owner], id: owner, name: entity.name, adminPath: entity.adminPath || [], regionCode: entity.regionCode };
    for (const binding of edited.values()) {
      const bindingId = (binding.autoTypeOverride ? 'place-edit:auto:' : 'place-edit:') + owner + ':' + binding.categoryId;
      library.bindings[bindingId] = { ...binding, id: bindingId, entityId: owner, enabled: binding.enabled !== false };
    }
  }
  return library;
}
