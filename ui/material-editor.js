import { createInlineMaterialEditor } from './material-editor-form.js';
import {materialBindingTarget,materialSubjectTargets} from '../src/material-subject-targets.js';
export {fragmentConditionText, materialSchedule, materialTimePreset, materialTimePresetChange, MATERIAL_TIME_PRESETS} from './environment-condition-editor.js';
import { normalizeMaterialLibrary, materialPackageId, materialCategoryNodeId, categoryPath, regionPath, inferClimateRegion, defaultMaterialRegion, MATERIAL_ANY_REGION_ID } from '../src/material-library.js';
import { BUILTIN_MATERIAL_CATEGORIES, MATERIAL_LAYER_LABELS, MATERIAL_REGIONS } from '../src/material-catalog.js';
import { isSharedMaterialId } from '../src/material-identifiers.js';
import { placeIntroduction } from '../src/place-metadata.js';
import { canonicalPlaceContext, placeIdentityIds, placeStorageId, personalPlaceRecord, placeBindingGroups } from '../src/place-identities.js';
import { interfaceMode } from './interface-mode.js';

const cancel = { id: 'cancel', label: '取消' }, saveChoice = { id: 'save', label: '保存', primary: true };
const compactName = (library, id) => {
  const target = materialBindingTarget(library,id);
  if (!target) return id;
  const path = categoryPath(library,target.fragmentIds ? target.parentId : id).map(row=>row.name);
  if (target.fragmentIds) path.push(target.name);
  return path.join(' › ');
};
const geographicRegionOptions = library => Object.values(library.regions).map(region => ({ value: region.id, label: regionPath(library, region.id).filter(row => library.isolatedBoard || row.id !== 'jp' || row.id === region.id).map(row => row.name).join(' › ') }));

const builtinCategoryIds = new Set(BUILTIN_MATERIAL_CATEGORIES.map(r => r.id));
const builtinRegionIds = new Set([MATERIAL_ANY_REGION_ID, ...MATERIAL_REGIONS.map(r => r.id)]);


// LJ-MATERIAL-EDIT-BATCH5: route author actions to the editor for each material channel.
export function createMaterialEditor(ui) {
  const inline = createInlineMaterialEditor(ui, isUserCategory);
  const entityKey = entity => placeStorageId(entity, ui.engine.data);
  const library = () => ui.engine.data.materialLibrary;
  const raw = () => normalizeMaterialLibrary(ui.bridge.store.read().materialLibrary || {});
  const isAuthor = () => interfaceMode(ui) !== 'simple';
  const allowed = async () => isAuthor() && (!ui.reader || await ui.reader.leave());

  function isUserCategory(id) {
    if (!id || builtinCategoryIds.has(id) || isSharedMaterialId(id) || ui.engine.data.sharedMaterials?.categories?.[id] || ui.engine.data.boardMaterials?.categories?.[id]) return false;
    const saved = ui.bridge.store.read().materialLibrary?.categories || {};
    return Object.hasOwn(saved, id);
  }

  function isUserRegion(id) {
    if (!id || builtinRegionIds.has(id) || isSharedMaterialId(id)) return false;
    if (ui.engine.data.boardFolderRegions?.[id]) return false;
    const saved = ui.bridge.store.read().materialLibrary?.regions || {};
    return Object.hasOwn(saved, id);
  }

  function isUserFragment(id) {
    const fragment=library()?.fragments[id];
    if (!id || fragment?.ownBody || String(id).startsWith('builtin:') || isSharedMaterialId(id) || fragment?.builtin || ui.engine.data.sharedMaterials?.fragments?.[id] || ui.engine.data.boardMaterials?.fragments?.[id]) return false;
    const saved=ui.bridge.store.read();
    return Object.hasOwn(saved.materialLibrary?.fragments || {},id) || Boolean(fragment?.standingBody && !ui.engine.data.boardMaterials?.fragments?.[id] &&
      ui.engine.data.materialTextRecords?.['P/'+materialPackageId(id)]);
  }

  async function persist(value) {
    await ui.bridge.session.runtime.saveMaterialLibrary(value);
    await ui.refresh();
  }

  async function deleteCategory(categoryId, regionId = '') {
    if (!isUserCategory(categoryId) || !(await allowed())) return false;
    const lib = library(), category = lib?.categories[categoryId];
    if (!category) return false;
    const value = raw();
    const toRemove = new Set([categoryId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const row of Object.values(lib.categories)) {
        if (row.parentId && toRemove.has(row.parentId) && !toRemove.has(row.id)) {
          if (!isUserCategory(row.id)) {
            ui.notify('包含非自建下级词条，无法直接删除', 'error');
            return false;
          }
          toRemove.add(row.id);
          grew = true;
        }
      }
    }
    const ownedFragments=Object.values(lib.fragments).filter(f=>toRemove.has(f.categoryId) && !f.ownBody);
    if (ownedFragments.some(f=>!isUserFragment(f.id))) {ui.notify('目录含来源作品的条目，请保留该目录','error');return false;}
    const fragIds = ownedFragments.map(f=>f.id);
    const bindIds = Object.values(value.bindings).filter(b => toRemove.has(b.categoryId)).map(b => b.id);
    const summaryParts = [
      toRemove.size > 1 ? `含 ${toRemove.size - 1} 个下级分类` : '',
      fragIds.length ? `${fragIds.length} 种适用情况` : '',
      bindIds.length ? `${bindIds.length} 处地点挂接` : '',
    ].filter(Boolean);
    const confirmed = await ui.ask({
      title: `删除自建分类「${category.name}」？`,
      message: (summaryParts.length ? `将一并清理：${summaryParts.join('、')}及对应修改稿。` : '此自建分类下暂无挂接或适用情况。') + '删除后不可直接撤销。',
      choices: [cancel, { id: 'delete', label: '确认删除', primary: true }],
    });
    if (confirmed !== 'delete') return false;

    const parentNodeId = category.parentId
      ? materialCategoryNodeId(category.parentId, category.layer === 'TN' ? regionId || defaultMaterialRegion(lib) : '')
      : 'layer:' + category.layer;

    await ui.bridge.session.runtime.deletePersonalMaterials({categoryIds: [...toRemove]});
    if (ui.reader?.isOpen?.()) await ui.reader.close();
    await ui.refresh();
    await ui.locateMaterialNode(parentNodeId);
    ui.notify('已删除自建分类');
    return true;
  }

  async function renameRegion(regionId) {
    if (!isUserRegion(regionId) || !(await allowed())) return;
    const region = library()?.regions[regionId];
    if (!region) return;
    const result = await ui.ask({
      title: '改名自建适用地域',
      message: '修改后使用该地域的词条与地点会同步显示新名称。',
      fields: [{ id: 'name', label: '地域名称', value: region.name }],
      confirmDiscard: true,
      choices: [cancel, saveChoice],
    });
    if (result?.id !== 'save') return;
    const name = result.values.name.trim();
    if (!name) { ui.notify('地域名称不能为空', 'error'); return; }
    const value = raw();
    value.regions[regionId] = { ...(value.regions[regionId] || region), name };
    await persist(value);
    ui.notify('适用地域已改名');
  }

  async function deleteRegion(regionId) {
    if (!isUserRegion(regionId) || !(await allowed())) return false;
    const lib = library(), region = lib?.regions[regionId];
    if (!region) return false;
    const value = raw();
    const usedFrags = Object.values(value.fragments).filter(f => f.regionId === regionId);
    if (usedFrags.length) {
      ui.notify(`仍有 ${usedFrags.length} 种适用情况使用「${region.name}」，请先调整或删除相关适用情况`, 'error');
      return false;
    }
    const confirmed = await ui.ask({
      title: `删除自建地域「${region.name}」？`,
      message: '已确认没有适用情况依赖此地域；绑定到此地域的地点将恢复自动推断地域。',
      choices: [cancel, { id: 'delete', label: '确认删除', primary: true }],
    });
    if (confirmed !== 'delete') return false;
    delete value.regions[regionId];
    for (const [pid, place] of Object.entries(value.places)) {
      if (place?.climateRegionId === regionId) value.places[pid] = { ...place, climateRegionId: null };
    }
    await persist(value);
    await ui.locateMaterialNode('layer:TN');
    ui.notify('已删除自建适用地域');
    return true;
  }

  function pointRegion(entity) {
    const saved = personalPlaceRecord(entity, ui.engine.data, 'climateRegionId');
    return saved ? saved.climateRegionId : inferClimateRegion(canonicalPlaceContext(entity, ui.engine.data) || entity, library());
  }

  function pointSnapshot(entity, climateRegionId) {
    const id = entityKey(entity), saved = library().places[id] || {};
    return { ...saved, id, name: entity.name || entity.label, aliases: entity.aliases || [], fullNames: entity.fullNames || [entity.name || entity.label], legacyPlaceId: entity.legacyPlaceId || undefined, sourceIds: placeIdentityIds(entity, ui.engine.data), adminPath: entity.adminPath || [], adminNodes: entity.adminNodes || [], regionCode: entity.regionCode || null, coordinates: entity.coordinates || null, type: entity.type || '', kind: entity.kind || '', climateRegionId: climateRegionId || null };
  }

  async function editIntroduction(entity) {
    if (!isAuthor()) return;
    if (ui.placeEditor && entity && !entity.materialFragmentId) return ui.placeEditor.open(entity, { tab: 'text' });
    if (!entity || entity.materialFragmentId || !library() || !(await allowed())) return;
    const result = await ui.ask({
      title: (entity.name || entity.label) + ' · 一句话介绍',
      message: '显示在地点卡片和相关地点列表，可留空。',
      fields: [{ id: 'summary', label: '一句话介绍', multiline: true, value: placeIntroduction(entity, ui.engine.data) }],
      choices: [cancel, saveChoice],
    });
    if (result.id !== 'save') return;
    const value = raw(), id = entityKey(entity);
    value.places[id] = { ...pointSnapshot(entity, pointRegion(entity)), summary: result.values.summary.trim() };
    await persist(value);
    await ui.reader.refreshActive();
    ui.notify('一句话介绍已保存');
  }

  async function chooseCategory(actionLabel = '挂接此词条') {
    if (!isAuthor()) return null;
    let query = '', layer = '', selected = '';
    const lib = library();
    while (true) {
      const rows = [...Object.values(lib.categories),...materialSubjectTargets(lib).values()].filter(category => (!layer || category.layer === layer) && (!query || compactName(lib, category.id).toLocaleLowerCase().includes(query.toLocaleLowerCase())));
      const result = await ui.ask({
        title: '选择已查证的词条',
        message: rows.length + ' 个词条；可输入名称筛选。',
        fields: [
          { id: 'query', label: '搜索词条', value: query },
          { id: 'layer', label: '资料分类', value: layer, options: [{ value: '', label: '全部分类' }, ...Object.entries(MATERIAL_LAYER_LABELS).map(([value, label]) => ({ value, label }))] },
          { id: 'categoryId', label: '词条', value: selected, options: rows.length ? rows.map(category => ({ value: category.id, label: MATERIAL_LAYER_LABELS[category.layer] + ' › ' + compactName(library(), category.id) })) : [{ value: '', label: '没有匹配词条，请换个搜索词' }] },
        ],
        choices: [cancel, { id: 'filter', label: '筛选' }, { id: 'attach', label: actionLabel, primary: true }],
      });
      if (result.id === 'cancel') return null;
      query = result.values.query.trim(); layer = result.values.layer; selected = result.values.categoryId;
      if (result.id === 'attach' && selected) return selected;
    }
  }

  async function showPlace(entity,{stayInReader=false}={}) {
    if (!isAuthor()) return;
    if (!stayInReader && ui.placeEditor && entity && !entity.materialFragmentId) return ui.placeEditor.open(entity, { tab: 'bindings' });
    if (!entity || !library() || !(await allowed())) return;
    const id = entityKey(entity);
    let selected = '', climateRegionId = pointRegion(entity) || '';
    while (true) {
      const links = placeBindingGroups(entity, ui.engine.data);
      const result = await ui.ask({
        title: (entity.name || entity.label) + ' · 词条属性',
        message: '已挂接 ' + links.length + ' 个词条。地域用于选择适用版本，地点正文可以为空。',
        fields: [
          { id: 'climateRegionId', label: '适用地域', value: climateRegionId, options: [{ value: '', label: '待确认地域' }, ...geographicRegionOptions(library())] },
          { id: 'bindingId', label: '已挂词条', value: selected, options: links.length ? links.map(binding => ({ value: binding.id, label: compactName(library(), binding.categoryId) + (binding.enabled === false ? '（已暂停）' : '') })) : [{ value: '', label: '尚未挂接词条' }] },
        ],
        choices: [{ id: 'close', label: '关闭' }, { id: 'add', label: '新增挂接', primary: true }, ...(links.length ? [{ id: 'view', label: '查看资料' }, { id: 'toggle', label: '暂停／恢复' }, { id: 'remove', label: '解除挂接' }] : []), { id: 'region', label: '保存地域' }],
      });
      if (result.id === 'close' || result.id === 'cancel') return;
      climateRegionId = result.values.climateRegionId; selected = result.values.bindingId;
      const link = links.find(binding => binding.id === selected);
      if (result.id === 'view' && link) {
        const category = library().categories[link.categoryId];
        await ui.locateMaterialNode(materialCategoryNodeId(category.id, category.layer === 'TN' ? climateRegionId || defaultMaterialRegion(library()) : ''));
        return;
      }
      if (result.id === 'region') {
        const value = raw();
        value.places[id] = pointSnapshot(entity, climateRegionId);
        await persist(value);
      } else {
        const categoryId = result.id === 'add' ? await chooseCategory() : link?.categoryId;
        if (!categoryId) continue;
        const enabled = result.id === 'remove' ? null : result.id === 'add' || link.enabled === false;
        await saveBinding(entity, categoryId, enabled, false, climateRegionId);
        selected = placeBindingGroups(entity, ui.engine.data).find(row => row.categoryId === categoryId)?.id || '';
      }
      ui.notify(result.id === 'remove' ? '挂接已解除，词条和正文保留' : result.id === 'toggle' ? '当前地点的挂接状态已保存' : result.id === 'region' ? '适用地域已保存' : '词条已挂接到当前地点');
    }
  }

  // LJ-R24-PLACE-BINDING-OWNER: edit the stored binding, never its generated catalog ID.
  async function saveBinding(entity, categoryId, enabled, automatic, climateRegionId) {
    const owner = entityKey(entity), state = ui.bridge.store.read();
    const place = state.placeEdits?.created?.[owner] || state.placeEdits?.overrides?.[owner];
    const existing = placeBindingGroups(entity, ui.engine.data).find(link => link.categoryId === categoryId);
    const remove = enabled === null || (automatic && enabled && existing?.autoTypeOverride);
    if (Array.isArray(place?.bindings)) {
      const bindings = place.bindings.filter(binding => binding.categoryId !== categoryId);
      if (!remove) {
        const previous = place.bindings.find(binding => binding.categoryId === categoryId);
        const changed = { ...previous, categoryId, enabled };
        if (automatic && !previous) changed.autoTypeOverride = true;
        if (previous) bindings.splice(place.bindings.indexOf(previous), 0, changed);
        else bindings.push(changed);
      }
      await ui.bridge.session.runtime.savePlaceEdit(owner, { bindings });
      if (climateRegionId === pointRegion(entity)) { await ui.refresh(); return; }
    }
    const value = raw();
    if (!Array.isArray(place?.bindings)) {
      for (const key of existing?.bindingIds || [crypto.randomUUID()]) {
        if (remove) delete value.bindings[key];
        else value.bindings[key] = { ...library().bindings[key], id:key, entityId:owner, categoryId, enabled,
          ...(automatic && !existing ? {autoTypeOverride:true} : {}) };
      }
    }
    value.places[owner] = pointSnapshot(entity, climateRegionId);
    await persist(value);
  }

  async function togglePlaceBinding(entity, categoryId, automatic = false) {
    if (!isAuthor() || !library()?.categories[categoryId] || !(await allowed())) return false;
    const existing = placeBindingGroups(entity, ui.engine.data).find(link => link.categoryId === categoryId);
    if (!existing && !automatic) return false;
    await saveBinding(entity, categoryId, existing?.enabled === false, automatic, pointRegion(entity));
    return true;
  }

  function placeInfo(entity) {
    if (!library()) return { climateName: '', bindings: [] };
    const climateRegionId = pointRegion(entity);
    return { climateName: library().regions[climateRegionId]?.name || '待确认地域', bindings: placeBindingGroups(entity, ui.engine.data).map(binding => ({ ...binding, name: compactName(library(), binding.categoryId) })) };
  }

  return {
    open:inline.open, leave:inline.leave, isOpen:inline.isOpen, isDirty:inline.isDirty, save:inline.save,
    editIntroduction,
    chooseCategory,
    showPlace,
    placeInfo,
    togglePlaceBinding,
    isUserCategory,
    isUserRegion,
    isUserFragment,
    deleteCategory,
    renameRegion,
    deleteRegion,
  };
}
