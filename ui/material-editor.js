import { jumpLabel } from './jump-label.js';
import { createInlineMaterialEditor,parentChoices } from './material-editor-form.js';
import {classifiedPlaces} from './material-place-links.js';
import {spatialMaterialCategory} from '../src/spatial-place-types.js';
import {bindingsByCategory} from '../src/reading-data.js';
import {canAddPlaceBinding,isEnvironmentDirectory,materialBindingTarget,materialSubjectTargets} from '../src/material-subject-targets.js';
import {directoryBranch,folderScope} from '../src/environment-directory.js';
export {fragmentConditionText, materialSchedule, materialTimePreset, materialTimePresetChange, MATERIAL_TIME_PRESETS} from './environment-condition-editor.js';
import { normalizeMaterialLibrary, materialPackageId, materialCategoryNodeId, categoryPath } from '../src/material-library.js';
import { BUILTIN_MATERIAL_CATEGORIES, MATERIAL_LAYER_LABELS } from '../src/material-catalog.js';
import { isSharedMaterialId } from '../src/material-identifiers.js';
import { placeIntroduction } from '../src/place-metadata.js';
import { placeIdentityIds, placeStorageId, placeBindingGroups } from '../src/place-identities.js';
import { bindingChoice, manualLink, newPlaceBinding } from '../src/place-binding-edits.js';
import { placeEditPermissions } from '../src/place-edits.js';
import { interfaceMode } from './interface-mode.js';

const cancel = { id: 'cancel', label: '取消' }, saveChoice = { id: 'save', label: '保存', primary: true };
const compactName = (library, id) => {
  const target = materialBindingTarget(library,id);
  if (!target) return id;
  const path = categoryPath(library,target.fragmentIds ? target.parentId : id).map(row=>row.name);
  if (target.fragmentIds) path.push(target.name);
  return path.join(' › ');
};

const builtinCategoryIds = new Set(BUILTIN_MATERIAL_CATEGORIES.map(r => r.id));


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

  async function deleteDirectory(category) {
    const lib=library(), id=category.id;
    const branch=directoryBranch(lib,id);
    const destinations=parentChoices(lib,{subject:category});
    const canRemoveAll=[...branch.categories].every(isUserCategory) && branch.pieces.every(f=>isUserFragment(f.id));
    const targets=new Set([...branch.categories,...branch.pieces.flatMap(f=>[f.id,f.subjectId]).filter(Boolean)]);
    const links=new Set(Object.values(lib.bindings || {}).filter(b=>!b.autoTypeOverride && targets.has(b.categoryId)).map(b=>b.entityId));
    const summary='直接下辖 '+branch.directCount+' 项，共 '+branch.total+' 个词条'+(links.size?'，已挂 '+links.size+' 处地点':'');
    const title='删除目录「'+category.name+'」？';
    const remove={id:'delete',label:branch.directCount?'连同下辖删除':'删除空目录'};
    const action=await ui.ask({title,
      message:!branch.directCount?'这是空目录。':summary+'。'+(canRemoveAll?'':'含非自建资料，只能改变归属。'),
      choices:[cancel,...(canRemoveAll?[remove]:[]),...(branch.directCount?[{id:'move',label:'改变下辖归属',primary:true}]:[])]});
    let moveTo;
    if (action==='move') {
      const scopeName=key=>lib.regions[folderScope(lib,key).regionId]?.name || '不限地区';
      const moving=await ui.ask({title:'改变下辖归属后删除「'+category.name+'」',
        message:summary+'。子目录连同下级一起移动。'+(branch.inherited ? branch.inherited+' 个词条跟随新上级，单独设置的范围保留。':''),
        fields:[{id:'parent',label:'移到',value:category.parentId || '',options:destinations.map(row=>({
          ...row,label:row.label+' · '+scopeName(row.value)}))}],
        choices:[cancel,{id:'confirm',label:'移动并删除空目录',primary:true}]});
      if (moving.id!=='confirm') return false;
      moveTo=moving.values.parent || null;
      await ui.bridge.session.runtime.deletePersonalMaterials({categoryIds:[id],moveTo});
    } else if (action==='delete' && canRemoveAll) {
      if (branch.directCount && await ui.ask({title:'连同全部下辖删除「'+category.name+'」？',
        message:summary+'。对应的正文、切片和挂接一起删除，无法直接撤销。',
        choices:[cancel,{id:'delete',label:'确认全部删除',primary:true}]})!=='delete') return false;
      await ui.bridge.session.runtime.deletePersonalMaterials({categoryIds:[...branch.categories]});
    } else return false;
    const parent=moveTo===undefined ? category.parentId : moveTo;
    await ui.refresh();
    await ui.locateMaterialNode(parent?materialCategoryNodeId(parent):'layer:'+category.layer);
    ui.notify(moveTo===undefined?'已删除自建目录':'已移动下辖并删除空目录');
    return true;
  }

  async function deleteCategory(categoryId,viewLinks) {
    if (!isUserCategory(categoryId) || !(await allowed())) return false;
    const lib = library(), category = lib?.categories[categoryId];
    if (!category) return false;
    if (isEnvironmentDirectory(lib,categoryId)) return deleteDirectory(category);
    // LJ-R77-DELETE-LABEL: describe the selected object and its actual reach.
    const spatial=category.layer==='IN' || category.layer==='EX';
    const kind=!spatial?'词条':spatialMaterialCategory(lib.categories,categoryId)?.spatialKind==='folder'?'目录':
      category.nodeRole==='material_tag'?'街景素材':'分类';
    const toRemove = new Set([categoryId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const row of Object.values(lib.categories)) {
        if (row.parentId && toRemove.has(row.parentId) && !toRemove.has(row.id)) {
          if (!isUserCategory(row.id)) {
            ui.notify('下级含非自建资料，无法直接删除此'+kind, 'error');
            return false;
          }
          toRemove.add(row.id);
          grew = true;
        }
      }
    }
    const ownedFragments=Object.values(lib.fragments).filter(f=>toRemove.has(f.categoryId) && !f.ownBody);
    if (ownedFragments.some(f=>!isUserFragment(f.id))) {ui.notify('此'+kind+'包含原作品的资料，无法直接删除','error');return false;}
    const fragIds = ownedFragments.map(f=>f.id);
    const targets = new Set([...toRemove,...fragIds,...ownedFragments.map(f=>f.subjectId).filter(Boolean)]);
    const typeIds=[...toRemove];
    const assigned=spatial ? classifiedPlaces(ui.engine.data,typeIds).size : 0;
    const manual=new Set(), byCategory=bindingsByCategory(ui.engine.data);
    for(const target of targets)for(const id of byCategory.get(target)?.keys() || [])manual.add(id);
    const jumps=[];
    if(typeof viewLinks==='function'){
      if(assigned)jumps.push({id:'classified',label:jumpLabel('package','region','用作分类 '+assigned+' 处')});
      if(manual.size)jumps.push({id:'places',label:jumpLabel('package','region','已挂 '+manual.size+' 处')});
    }
    const summary=[
      toRemove.size>1?'将同时删除下辖 '+(toRemove.size-1)+' 项。':'',
      assigned?assigned+' 处地点改为「未分类」，地点及其正文和专属切片保留。':'',
      manual.size?'解除 '+manual.size+' 处地点的手动挂接。':'',
      '正文、切片和修改稿一并删除，无法直接撤销。',
    ].join('');
    const confirmed = await ui.ask({
      title: `删除自建${kind}「${category.name}」？`,
      message:summary,
      choices: [cancel, ...jumps, { id: 'delete', label: '确认删除', primary: true }],
    });
    if(jumps.some(item=>item.id===confirmed)){
      const name=category.name+(toRemove.size>1?'（含下级）':'');
      await viewLinks(confirmed==='classified'?{name,typeIds}:{name,targets:{owner:categoryId,sliceIds:[...targets].filter(id=>id!==categoryId)}});
      return false;
    }
    if (confirmed !== 'delete') return false;

    const parentNodeId = category.parentId
      ? materialCategoryNodeId(category.parentId)
      : 'layer:' + category.layer;

    await ui.bridge.session.runtime.deletePersonalMaterials({categoryIds: [...toRemove]});
    if (ui.reader?.isOpen?.()) await ui.reader.close();
    await ui.refresh();
    await ui.locateMaterialNode(parentNodeId);
    ui.notify('已删除自建'+kind);
    return true;
  }

  function pointSnapshot(entity) {
    const id = entityKey(entity), saved = library().places[id] || {};
    return { ...saved, id, name: entity.name || entity.label, aliases: entity.aliases || [], fullNames: entity.fullNames || [entity.name || entity.label], legacyPlaceId: entity.legacyPlaceId || undefined, sourceIds: placeIdentityIds(entity, ui.engine.data), adminPath: entity.adminPath || [], adminNodes: entity.adminNodes || [], regionCode: entity.regionCode || null, coordinates: entity.coordinates || null, type: entity.type || '', kind: entity.kind || '' };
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
    value.places[id] = { ...pointSnapshot(entity), summary: result.values.summary.trim() };
    await persist(value);
    await ui.reader.refreshActive();
    ui.notify('一句话介绍已保存');
  }

  async function chooseCategory(actionLabel = '挂接此词条') {
    if (!isAuthor()) return null;
    let query = '', layer = '', selected = '';
    const lib = library();
    while (true) {
      const rows = [...Object.values(lib.categories),...materialSubjectTargets(lib).values()].filter(category => canAddPlaceBinding(lib,category.id) && (!layer || category.layer === layer) && (!query || compactName(lib, category.id).toLocaleLowerCase().includes(query.toLocaleLowerCase())));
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
      if (result.id === 'attach' && rows.some(row=>row.id===selected)) return selected;
    }
  }

  async function showPlace(entity,{stayInReader=false}={}) {
    if (!isAuthor()) return;
    if (!stayInReader && ui.placeEditor && entity && !entity.materialFragmentId) return ui.placeEditor.open(entity, { tab: 'bindings' });
    if (!entity || !library() || !(await allowed())) return;
    let selected = '';
    while (true) {
      const links = placeBindingGroups(entity, ui.engine.data).filter(link=>!link.autoTypeOverride);
      const result = await ui.ask({
        title: (entity.name || entity.label) + ' · 词条属性',
        message: '已挂接 ' + links.length + ' 个词条。地点正文可以为空。',
        fields: [
          { id: 'bindingId', label: '已挂词条', value: selected, options: links.length ? links.map(binding => ({ value: binding.id, label: compactName(library(), binding.categoryId) + (binding.enabled === false ? '（已暂停）' : '') })) : [{ value: '', label: '尚未挂接词条' }] },
        ],
        choices: [{ id: 'close', label: '关闭' }, { id: 'add', label: '新增挂接', primary: true }, ...(links.length ? [{ id: 'view', label: jumpLabel(ui.state?.page,'package','查看词条') }, { id: 'toggle', label: '暂停／恢复' }, { id: 'remove', label: '解除挂接' }] : [])],
      });
      if (result.id === 'close' || result.id === 'cancel') return;
      selected = result.values.bindingId;
      const link = links.find(binding => binding.id === selected);
      if (result.id === 'view' && link) {
        const category = materialBindingTarget(library(),link.categoryId);
        if (!category) continue;
        await ui.locateMaterialNode(category.fragmentIds ? materialPackageId(category.fragmentIds[0]) :
          materialCategoryNodeId(category.id));
        return;
      }
      const categoryId = result.id === 'add' ? await chooseCategory() : link?.categoryId;
      if (!categoryId) continue;
      const enabled = result.id === 'remove' ? null : result.id === 'add' || link.enabled === false;
      await saveBinding(entity, categoryId, enabled, false);
      selected = manualLink(placeBindingGroups(entity,ui.engine.data),categoryId)?.id || '';
      ui.notify(result.id === 'remove' ? '挂接已解除，词条和正文保留' : result.id === 'toggle' ? '当前地点的挂接状态已保存' : '词条已挂接到当前地点');
    }
  }

  // LJ-R24-PLACE-BINDING-OWNER: edit the stored binding, never its generated catalog ID.
  async function saveBinding(entity, categoryId, enabled, automatic) {
    const owner = entityKey(entity), state = ui.bridge.store.read();
    const place = state.placeEdits?.created?.[owner] || state.placeEdits?.overrides?.[owner];
    const links=placeBindingGroups(entity,ui.engine.data);
    const matches=link=>link.categoryId===categoryId && Boolean(link.autoTypeOverride)===automatic;
    const existing=links.find(matches);
    const remove=enabled===null || automatic && enabled;
    const changed=existing ? {...bindingChoice(existing),enabled} : automatic
      ? {categoryId,enabled:false,autoTypeOverride:true} : newPlaceBinding(categoryId,library());
    const editHere=Array.isArray(place?.bindings) || (ui.bridge.session.runtime.savePlaceEdit &&
      placeEditPermissions(entity,Boolean(state.placeEdits?.created?.[owner])).structure);
    if (editHere) {
      const bindings=links.flatMap(link=>matches(link) ? remove ? [] : [changed] : [bindingChoice(link)]);
      if (!remove && !existing) bindings.push(changed);
      await ui.bridge.session.runtime.savePlaceEdit(owner, { bindings });
      await ui.refresh();
      return;
    }
    const value = raw();
    for (const key of existing?.bindingIds || [crypto.randomUUID()]) {
      if (remove) delete value.bindings[key];
      else value.bindings[key] = { ...library().bindings[key], id:key, entityId:owner, ...changed };
    }
    value.places[owner] = pointSnapshot(entity);
    await persist(value);
  }

  async function togglePlaceBinding(entity, categoryId, automatic = false) {
    if (!isAuthor() || !canAddPlaceBinding(library(),categoryId) || !(await allowed())) return false;
    const existing = placeBindingGroups(entity, ui.engine.data).find(link => link.categoryId === categoryId && Boolean(link.autoTypeOverride)===automatic);
    if (!existing && !automatic) return false;
    await saveBinding(entity, categoryId, existing?.enabled === false, automatic);
    return true;
  }

  function placeInfo(entity) {
    if (!library()) return { bindings: [] };
    return { bindings: placeBindingGroups(entity, ui.engine.data).map(binding => ({ ...binding, name: compactName(library(), binding.categoryId) })) };
  }

  return {
    open:inline.open, leave:inline.leave, isOpen:inline.isOpen, isDirty:inline.isDirty, save:inline.save,
    refreshContext:inline.refreshContext,
    editIntroduction,
    chooseCategory,
    showPlace,
    placeInfo,
    togglePlaceBinding,
    isUserCategory,
    isUserFragment,
    deleteCategory,
  };
}
