import {describeDate, periodNames, weatherFor} from './environment-condition-editor.js';
import {materialBindingTarget,materialSubjectTargets} from '../src/material-subject-targets.js';
export {materialSchedule, materialTimePreset, materialTimePresetChange, MATERIAL_TIME_PRESETS} from './environment-condition-editor.js';
import { materialCalendarFor, normalizeMaterialLibrary, materialPackageId, materialCategoryNodeId, categoryPath, regionPath, inferClimateRegion, defaultMaterialRegion, MATERIAL_ANY_REGION_ID, isUniversalMaterial } from '../src/material-library.js';
import { BUILTIN_MATERIAL_CATEGORIES, MATERIAL_LAYER_LABELS, MATERIAL_REGIONS } from '../src/material-catalog.js';
import { isSharedMaterialId } from '../src/material-identifiers.js';
import { calendarWeekChoices, formatWeekdaysLabel } from '../src/material-conditions.js';
import { placeIntroduction } from '../src/place-metadata.js';
import { canonicalPlaceContext, placeIdentityIds, placeStorageId, personalPlaceRecord, placeBindingGroups } from '../src/place-identities.js';
import { interfaceMode } from './interface-mode.js';
import {createEnvironmentEditor} from './environment-material-editor.js';
import { openSpatialMaterialEditor } from './spatial-material-editor.js';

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


const linesOf = value => [...new Set(String(value || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean))];
const defaultHeading = layer => layer === 'EV' ? 'formal' : layer === 'TN' ? 'none' : 'category';


function usageFields(fragment,category,advanced = false) {
  return [
    {id:'headingMode',label:'提示词标题模式',value:fragment.headingMode || category.headingMode || defaultHeading(category.layer),options:[
      {value:'formal',label:'正式展示全名'},{value:'category',label:'跟随所属分类名合并'},{value:'none',label:'隐藏标题（纯正文）'}]},
    {id:'displayTitle',label:'提示词展示全名',value:fragment.displayTitle || '',placeholder:'留空时沿用去掉工程后缀的名称',visibleWhen:{id:'headingMode',value:'formal'}},
    {id:'activationKeywords',label:'独立有效词（每行一个）',value:(category.activationKeywords || []).join('\n'),multiline:true,rows:2,advanced},
  ];
}

export function fragmentConditionText(library, fragment, { compact = false, listSummary = false, data } = {}) {
  if (!fragment) return '';
  const calendar = fragment.calendar;
  const category = library?.categories?.[fragment.categoryId];
  const spec = data ? materialCalendarFor(data,fragment,category) : library?.calendarByRealm?.[fragment.realmId || category?.realmId];
  const monthName = month => spec?.months?.[month-1]?.name || month+'月';
  const weekdayLabel = days => spec?.weekMode && spec.weekMode!=='seven_day'
    ? calendarWeekChoices(spec).filter(([id])=>days?.includes(id)).map(([,label])=>label).join('、')
    : formatWeekdaysLabel(days);
  const describeRanges = ranges => ranges.map(({ start, end }) => {
    const first = describeDate(start,spec), last = describeDate(end,spec);
    return last && last !== first ? first + ' 至 ' + last : first;
  }).join('、');
  // LJ-JAPAN-EVENT-CONDITIONS: show the site's conditions separately from when its writing reference can appear.
  const preview = fragment.officialJapanEvent && fragment.eventPreview;
  const plan = preview?.planning;
  const hasWritingReference = !fragment.pendingCondition && preview && (plan || preview.timingNote || calendar?.leadDays);
  if (listSummary) {
    const dates = calendar?.start ? describeRanges([calendar,...(calendar.additionalDates || [])]) : '';
    const mode = fragment.dateTrigger ? '按日期' : fragment.eventPreview?.placeNames?.length || fragment.eventPreview?.venueScopes?.length ? '地点与会期' : '提词／关联';
    const conditions = fragmentConditionText(library,fragment,{compact:true,data});
    return [dates && !conditions.includes(dates) && dates,conditions,mode].filter(Boolean).join(' · ');
  }
  if (isUniversalMaterial(fragment) && !hasWritingReference) return compact ? '通用' : '通用 · 不限地区、日期、时段和天气';
  const c = fragment.conditions || {}, parts = [fragment.regionId === MATERIAL_ANY_REGION_ID ? '不限地域' : library.regions[fragment.regionId]?.name || '地域待指定'];
  if (fragment.scopeNote) parts.push('特定挂载：' + fragment.scopeNote);
  if (fragment.pendingCondition) parts.push('条件待核，暂不取用');
  const ranges = calendar?.start ? [calendar, ...(calendar.additionalDates || [])] : [];
  if (calendar?.start) {
    parts.push(describeRanges(ranges));
  }
  if (calendar?.dayPart) parts.push(calendar.dayPart === 'day' ? '白天' : '夜间');
  if (calendar?.timeWindows?.length) parts.push(calendar.timeWindows.map(w => (w.from === 'night' && w.to === 'predawn') ? '夜间' : w.from === w.to ? periodNames[w.from] : periodNames[w.from] + '至' + periodNames[w.to]).join('、'));
  if (calendar?.leadDays && !hasWritingReference) parts.push('提前' + calendar.leadDays + '天');
  if (calendar?.tailDays && !hasWritingReference) parts.push('结束后' + calendar.tailDays + '天');
  if (c.months?.length) parts.push(spec?.months?.length ? c.months.map(monthName).join('、') : c.months.join('、') + '月');
  if (c.monthParts?.length) parts.push(c.monthParts.map(part => ['上旬', '中旬', '下旬'][part]).join('、'));
  if (c.startDate) parts.push(c.startDate + ' 至 ' + c.endDate);
  const onsiteWeekdays = weekdayLabel(c.weekdays);
  const onsiteHours = c.startTime ? c.startTime + ' 至 ' + c.endTime : '';
  if (onsiteWeekdays) parts.push(onsiteWeekdays);
  if (onsiteHours) parts.push(onsiteHours);
  if (c.weatherTypes?.length) parts.push(c.weatherTypes.map(value => weatherFor(spec).find(option => option.value === value)?.label || value).join('／'));
  if (!compact && !calendar && !fragment.pendingCondition && !c.months?.length && !c.monthParts?.length && !c.weekdays?.length && !c.startDate && !c.startTime && !c.weatherTypes?.length) parts.push('不限时间和天气');
  if (!hasWritingReference) return parts.join(' · ');

  const planningWeekdays = weekdayLabel(plan?.weekdays);
  const summary = '现场 ' + (onsiteWeekdays || onsiteHours || '按会期')
    + ' · 写作参考 ' + (planningWeekdays || (plan ? '按参考时段' : calendar?.leadDays ? '可提前' + calendar.leadDays + '天' : '看会期说明'));
  if (compact) return summary;
  const placeNames = preview.placeNames || [];
  const areas = [...new Set((preview.venueScopes || []).map(rule => rule.area.join('')))];
  const referenceTimes = [];
  if (plan) {
    const months = plan.months || (!plan.dates?.length && !ranges.length ? c.months : null);
    const planDates = months?.length ? months.map(monthName).join('、')
      : describeRanges(plan.dates?.length ? plan.dates : ranges) || (c.startDate && c.startDate + ' 至 ' + c.endDate);
    if (planDates) referenceTimes.push(planDates);
    if (planningWeekdays) referenceTimes.push(planningWeekdays);
    if (plan.yearCycle?.length) referenceTimes.push('限' + plan.yearCycle.map(index => '子丑寅卯辰巳午未申酉戌亥'[index] + '年').join('、'));
    if (plan.leadDays) referenceTimes.push('可在参考时段前' + plan.leadDays + '天准备');
  }
  return [
    summary,
    '现场条件 ' + parts.slice(placeNames.length && fragment.regionId === MATERIAL_ANY_REGION_ID ? 1 : 0).join(' · '),
    areas.length && '相关地区 ' + areas.join('、'),
    placeNames.length && '活动地点 ' + placeNames.join('、'),
    referenceTimes.length && '写作参考时段 ' + referenceTimes.join(' · '),
    calendar?.tailDays && !plan && '活动结束后' + calendar.tailDays + '天内还可回顾',
    plan?.note && '会期说明 ' + plan.note,
    preview.timingNote && '日期说明 ' + preview.timingNote,
  ].filter(Boolean).map(line => /[。！？]$/.test(line) ? line : line + '。').join('');
}

// LJ-MATERIAL-EDIT-BATCH5: route author actions to the editor for each material channel.
export function createMaterialEditor(ui) {
  const environment = createEnvironmentEditor(ui);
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

  async function spatialForm(categoryId, defaults, options) {
    const runtime = ui.bridge.session.runtime;
    const original = categoryId ? await runtime.readSpatialSubject(categoryId) : null;
    const calendarSpec=materialCalendarFor(ui.engine.data,{},library().categories[categoryId || defaults?.parentId]);
    const saved = await openSpatialMaterialEditor({library:library(),subject:original || defaults,calendarSpec,weatherOptions:weatherFor(calendarSpec),...options,
      save:draft => runtime.saveSpatialSubject(draft,original)});
    if (!saved) return false;
    await ui.refresh();
    if (!categoryId) await ui.locateMaterialNode(materialCategoryNodeId(saved.id));
    else await ui.reader?.refreshActive?.();
    ui.notify(categoryId ? '分类与正文已保存' : '分类已建立');
    return true;
  }

  async function editSpatialCategory(categoryId,options) {
    if (!['IN','EX'].includes(library()?.categories[categoryId]?.layer) || !(await allowed())) return false;
    return spatialForm(categoryId,null,options);
  }

  async function add(node, initialTab = 'category') {
    if (!node || !library() || !(await allowed())) return;
    const parent = node.categoryId ? library().categories[node.categoryId] : null;
    if (['IN','EX'].includes(node.layer)) {
      if (initialTab === 'fragment' && parent) return spatialForm(parent.id,null,{addSlice:true});
      return spatialForm(null,{layer:node.layer,parentId:parent?.id || null,kind:'leaf',
        nodeRole:parent?.nodeRole === 'material_tag' ? 'material_tag' : 'place_type',name:'',expansionTag:'',body:'',slices:[]});
    }
    return environment.add(node);
  }

  async function editEnvironment(node) {
    if (!node || !['TN','EV'].includes(node.layer) || !(await allowed())) return;
    if (node.environmentSubject) return environment.subject(node);
    if (node.kind==='material-category') return environment.folder(node,isUserCategory(node.categoryId));
  }

  async function renameCategory(categoryId) {
    if (!isUserCategory(categoryId) || !(await allowed())) return;
    const category = library()?.categories[categoryId];
    if (!category) return;
    const result = await ui.ask({
      title: '改名自建词条分类',
      message: '修改名称后，已挂接此词条的地点与下级片段会自动沿用新名称。',
      fields: [{ id: 'name', label: '分类名称', value: category.name }],
      confirmDiscard: true,
      choices: [cancel, saveChoice],
    });
    if (result?.id !== 'save') return;
    const name = result.values.name.trim();
    if (!name) { ui.notify('分类名称不能为空', 'error'); return; }
    const value = raw();
    value.categories[categoryId] = { ...(value.categories[categoryId] || category), name };
    await persist(value);
    await ui.reader?.refreshActive?.();
    ui.notify('分类名称已更新');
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

  async function renameFragment(fragmentId) {
    if (!isUserFragment(fragmentId) || !(await allowed())) return;
    const fragment = library()?.fragments[fragmentId];
    if (!fragment) return;
    const result = await ui.ask({
      title: '改名适用情况',
      message: '词条：' + compactName(library(), fragment.categoryId),
      fields: [{ id: 'title', label: '适用情况名称', value: fragment.title }],
      confirmDiscard: true,
      choices: [cancel, saveChoice],
    });
    if (result?.id !== 'save') return;
    const title = result.values.title.trim();
    if (!title) { ui.notify('适用情况名称不能为空', 'error'); return; }
    const value = raw();
    value.fragments[fragmentId] = { ...(value.fragments[fragmentId] || fragment), title };
    await persist(value);
    await ui.reader?.refreshActive?.();
    ui.notify('适用情况名称已更新');
  }

  async function deleteFragment(fragmentId) {
    if (!isUserFragment(fragmentId) || !(await allowed())) return false;
    const lib = library(), fragment = lib?.fragments[fragmentId];
    if (!fragment) return false;
    const confirmed = await ui.ask({
      title: `删除自建适用情况「${fragment.title}」？`,
      message: '将移除该适用情况及其正文修改稿，所属词条分类保留不变。',
      choices: [cancel, { id: 'delete', label: '确认删除', primary: true }],
    });
    if (confirmed !== 'delete') return false;
    const category = lib.categories[fragment.categoryId];
    const parentNodeId = category
      ? materialCategoryNodeId(category.id, category.layer === 'TN' ? fragment.regionId || defaultMaterialRegion(lib) : '')
      : null;
    await ui.bridge.session.runtime.deletePersonalMaterials({fragmentIds: [fragmentId]});
    if (ui.reader?.isOpen?.()) await ui.reader.close();
    await ui.refresh();
    if (parentNodeId) await ui.locateMaterialNode(parentNodeId);
    ui.notify('已删除自建适用情况');
    return true;
  }

  async function spatialUsage(fragment,cat) {
    const id = fragment.id, stored = raw();
    const savedCategory = stored.categories[cat.id], savedFragment = stored.fragments[id];
    const canRestore = Object.hasOwn(savedCategory || {},'activationKeywords') ||
      ['headingMode','displayTitle'].some(key => Object.hasOwn(savedFragment || {},key));
    const fields = usageFields(fragment,cat);
    const result = await ui.ask({title:'取用设置',message:cat.name + ' › ' + (fragment.ownBody ? '常设基底' : fragment.title) +
      '。标题用于本篇正文，独立有效词用于整个分类。',fields,confirmDiscard:true,
      choices:[...(canRestore ? [{id:'restore',label:'恢复默认取用设置'}] : []),cancel,saveChoice]});
    if (result?.id !== 'restore' && result?.id !== 'save') return;
    const value = raw(), restore = result.id === 'restore';
    const source = ui.engine.data.sharedMaterials?.categories?.[cat.id];
    const sourceOnly = source && (ui.engine.data.isolatedBoardRuntime || !builtinCategoryIds.has(cat.id));
    if (restore) {
      if (value.categories[cat.id]) delete value.categories[cat.id].activationKeywords;
      if (value.fragments[id]) {
        delete value.fragments[id].headingMode;
        delete value.fragments[id].displayTitle;
        if (Object.keys(value.fragments[id]).every(key => key === 'id' || key === 'categoryId')) delete value.fragments[id];
      }
    } else {
      const {headingMode,displayTitle,activationKeywords} = result.values;
      const nextTitle = (displayTitle ?? fields[1].value).trim();
      if (headingMode !== fields[0].value || nextTitle !== fields[1].value) {
        const row = value.fragments[id] ||= {id,categoryId:cat.id};
        if (headingMode !== fields[0].value) row.headingMode = headingMode;
        if (nextTitle !== fields[1].value) row.displayTitle = nextTitle;
      }
      const nextWords = linesOf(activationKeywords);
      if (JSON.stringify(nextWords) !== JSON.stringify(cat.activationKeywords || [])) {
        (value.categories[cat.id] ||= {id:cat.id}).activationKeywords = nextWords;
      }
      if (sourceOnly && (value.fragments[id] || value.categories[cat.id])) (value.categories[cat.id] ||= {id:cat.id}).spatialSourceOnly = true;
    }
    await persist(value);
    await ui.reader?.refreshActive?.();
    ui.notify(restore ? '已恢复默认取用设置' : '取用设置已保存');
  }

  async function editFragment(id) {
    if (!(await allowed())) return;
    const fragment = library()?.fragments[id];
    if (!fragment) return;
    const category=library().categories[fragment.categoryId];
    if (['IN','EX'].includes(category?.layer)) return spatialUsage(fragment,category);
    return environment.readerPiece(id);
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
    add,
    editSpatialCategory,
    editEnvironment,
    editFragment,
    editIntroduction,
    chooseCategory,
    showPlace,
    placeInfo,
    togglePlaceBinding,
    isUserCategory,
    isUserRegion,
    isUserFragment,
    renameCategory,
    deleteCategory,
    renameRegion,
    deleteRegion,
    renameFragment,
    deleteFragment,
  };
}
