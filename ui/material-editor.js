import {calendarMonthDays} from '../src/material-calendar-axis.js';
import { materialCalendarFor, normalizeMaterialLibrary, materialPackageId, materialCategoryNodeId, categoryPath, regionPath, inferClimateRegion, defaultMaterialRegion, MATERIAL_ANY_REGION_ID, materialRegionRows, materialRegionPath, isUniversalMaterial } from '../src/material-library.js';
import { BUILTIN_MATERIAL_CATEGORIES, MATERIAL_LAYER_LABELS, MATERIAL_REGIONS } from '../src/material-catalog.js';
import { isSharedMaterialId } from '../src/material-identifiers.js';
import { calendarWeekChoices, formatWeekdaysLabel, normalizeWeekdays, validateConditions } from '../src/material-conditions.js';
import { placeIntroduction } from '../src/place-metadata.js';
import { canonicalPlaceContext, placeIdentityIds, placeStorageId, personalPlaceRecord, placeBindingGroups } from '../src/place-identities.js';
import { interfaceMode } from './interface-mode.js';
import { openSpatialMaterialEditor } from './spatial-material-editor.js';

const weatherOptions = [
  ['clear', '晴朗'], ['cloudy', '阴天／多云'], ['rain', '下雨'], ['light_rain', '小雨'], ['steady_rain', '持续降雨'], ['heavy_rain', '大雨／雷雨'],
  ['snow', '降雪'], ['light_snow', '小雪'], ['heavy_snow', '大雪'], ['snow_cover', '积雪'],
  ['typhoon_approach', '台风前夕'], ['typhoon', '台风天气'], ['post_typhoon', '台风过后'], ['strong_wind', '强风'], ['not_raining', '已经停雨'],
].map(([value, label]) => ({ value, label }));

const cancel = { id: 'cancel', label: '取消' }, saveChoice = { id: 'save', label: '保存', primary: true };
const compactName = (library, id) => categoryPath(library, id).map(row => row.name).join(' › ');
const geographicRegionOptions = library => Object.values(library.regions).map(region => ({ value: region.id, label: regionPath(library, region.id).filter(row => library.isolatedBoard || row.id !== 'jp' || row.id === region.id).map(row => row.name).join(' › ') }));
const materialRegionOptions = library => materialRegionRows(library).map(region => ({ value: region.id, label: region.id === MATERIAL_ANY_REGION_ID ? '通用·不限地域' : materialRegionPath(library, region.id).filter(row => library.isolatedBoard || row.id !== 'jp' || row.id === region.id).map(row => row.name).join(' › ') }));
const monthPartOptions = ['上旬（1—10日）', '中旬（11—20日）', '下旬（21日至月底）'].map((label, value) => ({ value: String(value), label }));

const builtinCategoryIds = new Set(BUILTIN_MATERIAL_CATEGORIES.map(r => r.id));
const builtinRegionIds = new Set([MATERIAL_ANY_REGION_ID, ...MATERIAL_REGIONS.map(r => r.id)]);

// LJ-TIME-PRESET-20261103: shortcuts fill the existing minute endpoints; the helper itself is never stored.
export const MATERIAL_TIME_PRESETS = Array.from({ length: 8 }, (_, index) => {
  const hour = index * 3, pad = value => String(value).padStart(2, '0');
  const startTime = pad(hour) + ':00', endTime = pad(hour + 2) + ':59';
  return { id: pad(hour) + '_' + pad(hour + 3), label: startTime + '—' + endTime, startTime, endTime };
});
const timePresetOptions = [{ value: 'none', label: '不限时刻（清空起止）', clearsFields: ['startTime', 'endTime'] }, ...MATERIAL_TIME_PRESETS.map(row => ({ value: row.id, label: row.label })), { value: 'custom', label: '自定时刻' }];

export function materialTimePreset(startTime = '', endTime = '') {
  if (!startTime && !endTime) return 'none';
  return MATERIAL_TIME_PRESETS.find(row => row.startTime === startTime && row.endTime === endTime)?.id || 'custom';
}

export function materialTimePresetChange(fieldId, values) {
  if (fieldId === 'timePreset') {
    if (values.timePreset === 'none') return { startTime: '', endTime: '' };
    const preset = MATERIAL_TIME_PRESETS.find(row => row.id === values.timePreset);
    return preset ? { startTime: preset.startTime, endTime: preset.endTime } : {};
  }
  return ['startTime', 'endTime'].includes(fieldId) ? { timePreset: materialTimePreset(values.startTime, values.endTime) } : {};
}

const periodNames = { predawn: '凌晨', dawn: '清晨', morning: '上午', midday: '正午', afternoon: '午后', evening: '傍晚', night: '夜间', late_night: '深夜', daylight: '白天' };
const describeDate = (point,spec) => {
    if (!point) return '';
    if (point.weekday !== undefined) return point.month + '月' + (point.ordinal === -1 ? '最后一个' : '第' + point.ordinal + '个') + (spec?.weekMode==='custom_cycle' ? spec.weekNames[point.weekday] : '星期'+'日一二三四五六'[point.weekday]);
    return point.month + (point.day === -1 ? '月底' : '月' + point.day + '日');
  };

const linesOf = value => [...new Set(String(value || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean))];
const defaultHeading = layer => layer === 'EV' ? 'formal' : layer === 'TN' ? 'none' : 'category';
const weekdaysChinese = '日一二三四五六';

function usageFields(fragment,category,advanced = false) {
  return [
    {id:'headingMode',label:'提示词标题模式',value:fragment.headingMode || category.headingMode || defaultHeading(category.layer),options:[
      {value:'formal',label:'正式展示全名'},{value:'category',label:'跟随所属分类名合并'},{value:'none',label:'隐藏标题（纯正文）'}]},
    {id:'displayTitle',label:'提示词展示全名',value:fragment.displayTitle || '',placeholder:'留空时沿用去掉工程后缀的名称',visibleWhen:{id:'headingMode',value:'formal'}},
    {id:'activationKeywords',label:'独立有效词（每行一个）',value:(category.activationKeywords || []).join('\n'),multiline:true,rows:2,advanced},
  ];
}

function editableDate(text,spec) {
  const clean = text.trim();
  if (spec?.weekMode==='custom_cycle') {
    const cycle=/^(\d+)月(?:第(\d+)个|最后一个)(.+)$/u.exec(clean);
    if (cycle && calendarMonthDays(2000,+cycle[1],spec) && spec.weekNames.includes(cycle[3])) {
      return {month:+cycle[1],ordinal:cycle[2] ? +cycle[2] : -1,weekday:spec.weekNames.indexOf(cycle[3])};
    }
  }
  const nth = /^(\d{1,2})月(?:第([1-5一二三四五])个?|最后一个)(?:星期|周)([一二三四五六日天])$/u.exec(clean);
  const date = /^(\d+)(?:-|月)(\d+|底)(?:日)?$/u.exec(clean);
  if (nth && calendarMonthDays(2000,+nth[1],spec)) return {month:+nth[1], weekday:weekdaysChinese.indexOf(nth[3].replace('天','日')), ordinal:nth[2] ? Number(nth[2]) || ' 一二三四五'.indexOf(nth[2]) : -1};
  if (date) {
    const month = +date[1], day = date[2] === '底' ? -1 : +date[2];
    if (calendarMonthDays(2000,month,spec) && (day === -1 || day > 0 && day <= calendarMonthDays(2000,month,spec))) return {month,day};
  }
  throw new Error('会期请填写月日，或如「5月第3个星期日」');
}

export function materialSchedule(values, original,spec) {
  const calendar = {...original}, lines = linesOf(values.schedule);
  if (lines.length) {
    const ranges = lines.map(line => {
      const [first,last = first,...rest] = line.split(/\s*(?:至|～|~)\s*/u);
      if (rest.length) throw new Error('每行填写一段会期');
      return {start:editableDate(first,spec),end:editableDate(last,spec)};
    });
    Object.assign(calendar,ranges[0],{event:true});
    if(ranges.length>1) calendar.additionalDates=ranges.slice(1); else delete calendar.additionalDates;
  } else {
    delete calendar.start; delete calendar.end; delete calendar.additionalDates;
    delete calendar.event;
  }
  const leadDays=Number(values.leadDays || 0);
  if(!Number.isInteger(leadDays) || leadDays<0 || leadDays>14) throw new Error('预热天数请填 0 至 14 的整数');
  if (calendar.start || leadDays || original?.leadDays !== undefined) calendar.leadDays=leadDays;
  return calendar;
}

export function fragmentConditionText(library, fragment, { compact = false, listSummary = false } = {}) {
  if (!fragment) return '';
  const calendar = fragment.calendar;
  const describeRanges = ranges => ranges.map(({ start, end }) => {
    const spec=library?.calendarByRealm?.[fragment.realmId || library.categories?.[fragment.categoryId]?.realmId];
    const first = describeDate(start,spec), last = describeDate(end,spec);
    return last && last !== first ? first + ' 至 ' + last : first;
  }).join('、');
  // LJ-JAPAN-EVENT-CONDITIONS: show the site's conditions separately from when its writing reference can appear.
  const preview = fragment.officialJapanEvent && fragment.eventPreview;
  const plan = preview?.planning;
  const hasWritingReference = !fragment.pendingCondition && preview && (plan || preview.timingNote || calendar?.leadDays);
  if (listSummary) {
    const dates = calendar?.start ? describeRanges([calendar,...(calendar.additionalDates || [])]) : '';
    const mode = fragment.dateTrigger ? '按日期' : preview?.placeNames?.length || preview?.venueScopes?.length ? '地点与会期' : '提词／关联';
    const conditions = fragmentConditionText(library,fragment,{compact:true});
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
  if (c.months?.length) parts.push(c.months.join('、') + '月');
  if (c.monthParts?.length) parts.push(c.monthParts.map(part => ['上旬', '中旬', '下旬'][part]).join('、'));
  if (c.startDate) parts.push(c.startDate + ' 至 ' + c.endDate);
  const onsiteWeekdays = formatWeekdaysLabel(c.weekdays);
  const onsiteHours = c.startTime ? c.startTime + ' 至 ' + c.endTime : '';
  if (onsiteWeekdays) parts.push(onsiteWeekdays);
  if (onsiteHours) parts.push(onsiteHours);
  if (c.weatherTypes?.length) parts.push(c.weatherTypes.map(value => weatherOptions.find(option => option.value === value)?.label || value).join('／'));
  if (!compact && !calendar && !fragment.pendingCondition && !c.months?.length && !c.monthParts?.length && !c.weekdays?.length && !c.startDate && !c.startTime && !c.weatherTypes?.length) parts.push('不限时间和天气');
  if (!hasWritingReference) return parts.join(' · ');

  const planningWeekdays = formatWeekdaysLabel(plan?.weekdays);
  const summary = '现场 ' + (onsiteWeekdays || onsiteHours || '按会期')
    + ' · 写作参考 ' + (planningWeekdays || (plan ? '按参考时段' : calendar?.leadDays ? '可提前' + calendar.leadDays + '天' : '看会期说明'));
  if (compact) return summary;
  const placeNames = preview.placeNames || [];
  const areas = [...new Set((preview.venueScopes || []).map(rule => rule.area.join('')))];
  const referenceTimes = [];
  if (plan) {
    const months = plan.months || (!plan.dates?.length && !ranges.length ? c.months : null);
    const planDates = months?.length ? months.map(month => month + '月').join('、')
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

// LJ-MATERIAL-EDIT-BATCH5: single-modal tabbed creation, 1-12 month & weather pill matrix, user category/fragment/region rename & delete, strict User Mode guard.
export function createMaterialEditor(ui) {
  const entityKey = entity => placeStorageId(entity, ui.engine.data);
  const library = () => ui.engine.data.materialLibrary;
  const raw = () => normalizeMaterialLibrary(ui.bridge.store.read().materialLibrary || {});
  const isAuthor = () => interfaceMode(ui) !== 'simple';
  const allowed = async () => isAuthor() && (!ui.reader || await ui.reader.leave());

  function isUserCategory(id) {
    if (!id || builtinCategoryIds.has(id) || isSharedMaterialId(id) || ui.engine.data.sharedMaterials?.categories?.[id]) return false;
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
    if (!id || fragment?.ownBody || String(id).startsWith('builtin:') || isSharedMaterialId(id) || fragment?.builtin || ui.engine.data.sharedMaterials?.fragments?.[id]) return false;
    const saved=ui.bridge.store.read();
    return Object.hasOwn(saved.materialLibrary?.fragments || {},id) || Boolean(fragment?.standingBody && !ui.engine.data.boardMaterials?.fragments?.[id] &&
      ui.engine.data.materialTextRecords?.['P/'+materialPackageId(id)]);
  }

  async function persist(value) {
    await ui.bridge.session.runtime.saveMaterialLibrary(value);
    await ui.refresh();
  }

  const weatherFor = spec => spec?.customWeathers?.length ? [...weatherOptions,...spec.customWeathers.filter(w=>!weatherOptions.some(o=>o.value===w.id)).map(w=>({value:w.id,label:w.name}))] : weatherOptions;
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
    const categories = Object.values(library().categories).filter(row => row.layer === node.layer &&
      (!parent || categoryPath(library(), row.id).some(ancestor => ancestor.id === parent.id)));
    const tabs = [
      {
        id: 'category',
        label: '新增下级词条',
        message: (parent ? '上级：' + compactName(library(), parent.id) : '所属：' + MATERIAL_LAYER_LABELS[node.layer]) + ' · 建立后正文可保持为空。',
        saveLabel: '建立分类',
      },
    ];
    if (categories.length) {
      tabs.push({
        id: 'fragment',
        label: '添加适用情况',
        message: '选择所属词条和适用地区，建立后可直接填写正文。',
        saveLabel: '建立并编辑',
      });
    }
    if (node.kind === 'layer' && node.layer === 'TN') {
      tabs.push({
        id: 'region',
        label: '新增适用地域',
        message: '词条可按地域取用；板块地点沿用第一层地域，首都圈地点沿用资料包归属。',
        saveLabel: '建立地域',
      });
    }

    let activeTab = initialTab;
    let drafts = { name: '', mode: 'keyword_or_bound', title: '', categoryId: parent?.id || categories[0]?.id, regionId: node.regionId || defaultMaterialRegion(library()), regionName: '' };

    while (true) {
      const fields = [
        { id: 'name', tab: 'category', label: '分类名称', value: drafts.name, placeholder: '输入新词条分类名称' },
        ...(node.layer === 'TN' ? [{
          id: 'mode', tab: 'category', label: '适用方式', value: drafts.mode,
          options: [{ value: 'keyword_or_bound', label: '提词或关联场所唤醒' }, { value: 'auto_regional', label: '随地区时令自动' }],
        }] : []),
        ...(categories.length ? [
          ...(categories.length > 1 ? [{ id:'categoryId', tab:'fragment', label:'所属词条', value:drafts.categoryId,
            options:categories.map(row => ({value:row.id, label:compactName(library(), row.id)})) }] : []),
          { id: 'title', tab: 'fragment', label: '适用情况名称', value: drafts.title, placeholder: '如：雨天午后、冬季限定、周末夜市' },
          { id: 'regionId', tab: 'fragment', label: '适用地域', value: drafts.regionId, options: materialRegionOptions(library()) },
        ] : []),
        ...(node.kind === 'layer' && node.layer === 'TN' ? [
          { id: 'regionName', tab: 'region', label: '地域名称', value: drafts.regionName, placeholder: '如：北海道道央、濑户内沿岸' },
        ] : []),
      ];

      const result = await ui.ask({
        title: '在「' + node.name + '」中新增',
        tabs,
        activeTab,
        fields,
        confirmDiscard: true,
        choices: [cancel, saveChoice],
      });
      if (!result || result.id !== 'save') return;
      activeTab = result.tab || activeTab;
      drafts = { ...drafts, ...result.values };

      if (activeTab === 'category') {
        const name = (result.values.name || '').trim();
        if (!name) { ui.notify('请填写分类名称', 'error'); continue; }
        const id = crypto.randomUUID(), value = raw();
        value.categories[id] = { id, name, parentId: parent?.id || null, layer: node.layer, ...(node.layer === 'TN' ? {wakeMode:drafts.mode} : {}) };
        await persist(value);
        await ui.locateMaterialNode(materialCategoryNodeId(id, node.layer === 'TN' ? node.regionId || defaultMaterialRegion(library()) : ''));
        ui.notify('分类已建立，正文可随时补充');
        return;
      }
      if (activeTab === 'fragment') {
        const title = (result.values.title || '').trim();
        if (!title) { ui.notify('请填写适用情况名称', 'error'); continue; }
        const id = crypto.randomUUID(), value = raw();
        value.fragments[id] = { id, title, categoryId: drafts.categoryId, regionId: drafts.regionId, conditions: {} };
        await persist(value);
        const packageId = materialPackageId(id);
        await ui.locateMaterial(ui.getEntityForPackage(packageId), packageId, true);
        ui.notify('适用情况已建立；可在右上「适用条件」设定月份与天气');
        return;
      }
      if (activeTab === 'region') {
        const regionName = (result.values.regionName || '').trim();
        if (!regionName) { ui.notify('请填写地域名称', 'error'); continue; }
        const id = crypto.randomUUID(), value = raw();
        value.regions[id] = { id, name: regionName, parentId: library().isolatedBoard ? null : 'jp' };
        await persist(value);
        await ui.locateMaterialNode('layer:TN');
        ui.notify('适用地域已建立');
        return;
      }
    }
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
    const fragIds = Object.values(value.fragments).filter(f => toRemove.has(f.categoryId)).map(f => f.id);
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
    let draftValues={};
    if (!fragment) return;
    if (['IN','EX'].includes(library().categories[fragment.categoryId]?.layer)) {
      return spatialUsage(fragment,library().categories[fragment.categoryId]);
    }
    while (fragment) {
      const c = fragment.conditions || {}, cal = fragment.calendar || null;
      const cat = library().categories[fragment.categoryId];
      const spec=materialCalendarFor(ui.engine.data,fragment,cat);
      const customWeek = spec && spec.weekMode!=='seven_day' && spec.weekMode;
      const weekdayField = values => customWeek ? {multiple:true,options:calendarWeekChoices(spec).map(([id,label])=>({value:String(id),label})),value:(values || []).map(String)} : {pillToggle:'weekdays',value:(values||[]).join(',')};
      const layer = cat.layer, isEvent = layer === 'EV', isWeather = layer === 'TN';
      const baseFragment = ui.engine.data.sharedMaterials?.fragments?.[id];
      const stored = raw(), sourceCategory = ui.engine.data.sharedMaterials?.categories?.[cat.id];
      const canRestore = (fragment.builtin || isSharedMaterialId(id)) && (stored.fragments[id] || stored.categories[cat.id]?.activationKeywords);
      const schedule = cal?.start ? [cal,...cal.additionalDates || []].map(range => describeDate(range.start,spec) + (range.end && describeDate(range.end,spec) !== describeDate(range.start,spec) ? ' 至 ' + describeDate(range.end,spec) : '')).join('\n') : '';
      const solarPeriods = [{value:'',label:'不限日照时段'},...Object.entries(periodNames).map(([value,label])=>({value,label}))];
      const solar = cal?.timeWindows?.[0], words = cat.activationKeywords || [];
      const result = await ui.ask({
        title: '正文适用情况', layout:'conditions', confirmDiscard:true, onFieldChange:materialTimePresetChange,
        message: compactName(library(), cat.id),
        fields: [
          {id:'title',label:'后台管理名称',value:fragment.title,placeholder:'仅在词条目录与诊断列表显示'},
          ...usageFields(fragment,cat,!isEvent),
          ...(isEvent ? [{id:'placeNames',label:'关联举办场馆名（每行一个）',value:(fragment.eventPreview?.placeNames || []).join('\n'),multiline:true,rows:2},
            {id:'schedule',label:spec?'会期（每行一段）':'公历会期（每行一段，固定月日或浮动星期）',value:schedule,multiline:true,rows:2,placeholder:'例：5月第3个星期五 至 5月第3个星期日'}] : []),
          {id:'leadDays',label:'节前预热天数（0～14）',type:'number',value:String(cal?.leadDays ?? fragment.eventPreview?.planning?.leadDays ?? 0),advanced:!isEvent},
          {id:'regionId',label:isWeather?'适用气候圈':'适用地域',value:fragment.regionId,options:materialRegionOptions(library()),advanced:!isWeather},
          { id: 'months', label: '适用月份', ...(spec?.months?.length ? {multiple:true,options:spec.months.map((m,i)=>({value:String(i+1),label:m.name})),value:(c.months||[]).map(String)} : {pillToggle:'months',value:(c.months||[]).join('、')}) },
          { id: 'monthParts', label:'上中下旬',multiple:true,options:spec?.weekMode==='ten_day_xun' ? ['上旬','中旬','下旬'].map((label,i)=>({label,value:String(i)})) : monthPartOptions,value:(c.monthParts||[]).map(String) },
          { id: 'startDate', label:'起始月日',value:c.startDate || '',placeholder:'12-20',half:true },
          { id: 'endDate', label:'结束月日',value:c.endDate || '',placeholder:'01-10',half:true },
          { id: 'weekdays', label:'适用星期',...weekdayField(c.weekdays) },
          { id:'timePreset',label:'时刻快捷填写',value:materialTimePreset(c.startTime,c.endTime),options:timePresetOptions,transient:true },
          { id:'startTime',label:'开始时刻',type:'time',value:c.startTime,half:true },{id:'endTime',label:'结束时刻',type:'time',value:c.endTime,half:true},
          ...(isWeather ? [{id:'solarFrom',label:'当地日照时段起',value:solar?.from || '',options:solarPeriods,half:true},
            {id:'solarTo',label:'当地日照时段止',value:solar?.to || '',options:solarPeriods,half:true}]:[]),
          { id:'weatherTypes',label:'适用天气',multiple:true,options:weatherFor(spec),value:c.weatherTypes || [] },
          ...(isEvent ? [{id:'planningNote',label:'会期参考说明',value:fragment.eventPreview?.planning?.note || '',advanced:true},
            {id:'planningWeekdays',label:'会期参考适用星期',...weekdayField(fragment.eventPreview?.planning?.weekdays),advanced:true},
            {id:'timingNote',label:'举办时间说明',value:fragment.eventPreview?.timingNote || '',advanced:true}] : []),
        ].map(field=>Object.hasOwn(draftValues,field.id) ? {...field,value:draftValues[field.id]} : field),
        choices:[...(canRestore?[{id:'restore',label:'恢复默认条件'}]:[]),cancel,saveChoice],
      });
      if (result.id === 'restore') {
        const value = raw();
        if(baseFragment || fragment.builtin) delete value.fragments[id];
        if(value.categories[cat.id]) {
          if(sourceCategory?.activationKeywords) value.categories[cat.id].activationKeywords=[...sourceCategory.activationKeywords];
          else delete value.categories[cat.id].activationKeywords;
        }
        await persist(value); await ui.reader?.refreshActive?.(); ui.notify('已恢复内置条件与提示词标题'); return;
      }
      if (result.id !== 'save') return;
      const v=result.values; draftValues=v;
      try {
        const next={...fragment,title:v.title.trim(),headingMode:v.headingMode,displayTitle:v.displayTitle.trim(),
          regionId:v.regionId,
          conditions:{...c,months:(Array.isArray(v.months)?v.months:v.months.split(/[,，、\s]+/)).filter(Boolean).map(Number),monthParts:v.monthParts.map(Number),weekdays:customWeek && !calendarWeekChoices(spec).length ? c.weekdays || [] : normalizeWeekdays(v.weekdays,spec),
            startDate:v.startDate.trim(),endDate:v.endDate.trim(),startTime:v.startTime,endTime:v.endTime,weatherTypes:v.weatherTypes}};
        if(!next.title) throw new Error('请填写后台管理名称');
        validateConditions(next.conditions,spec);
        let calendar;
        if(isEvent) {
          calendar=materialSchedule(v,cal,spec);
          const placeNames=linesOf(v.placeNames);
          const preview={...fragment.eventPreview,placeNames};
          if(preview.venueScopes && v.placeNames!==(fragment.eventPreview.placeNames||[]).join('\n')) {
            const names=new Set(placeNames);
            preview.venueScopes=preview.venueScopes.map(rule=>({...rule,anchors:rule.anchors.filter(name=>names.has(name)),names:rule.names.filter(name=>names.has(name))})).filter(rule=>rule.anchors.length || rule.names.length);
          }
          const planningWeekdays=customWeek && !calendarWeekChoices(spec).length ? preview.planning?.weekdays || [] : normalizeWeekdays(v.planningWeekdays,spec);
          if(preview.planning || v.planningNote.trim() || planningWeekdays.length) preview.planning={...preview.planning,leadDays:Number(v.leadDays),note:v.planningNote.trim(),weekdays:planningWeekdays};
          if(v.timingNote.trim()) preview.timingNote=v.timingNote.trim(); else delete preview.timingNote;
          if(placeNames.length || preview.planning || preview.timingNote || fragment.eventPreview) next.eventPreview=preview;
        } else {
          calendar={...cal};
          const lead=Number(v.leadDays);
          if(!Number.isInteger(lead) || lead<0 || lead>14) throw new Error('预热天数请填 0 至 14 的整数');
          if(lead || cal?.leadDays!==undefined) calendar.leadDays=lead;
          if(isWeather && (v.solarFrom!==(solar?.from||'') || v.solarTo!==(solar?.to||''))) {
            if(Boolean(v.solarFrom)!==Boolean(v.solarTo)) throw new Error('请完整选择日照时段起止');
            if(v.solarFrom) calendar.timeWindows=[{from:v.solarFrom,to:v.solarTo},...(cal?.timeWindows || []).slice(1)];
            else delete calendar.timeWindows;
          }
        }
        if(!calendar.start && !calendar.timeWindows?.length && !calendar.dayPart && !calendar.leadDays) calendar={};
        if(Object.keys(calendar).length) { next.calendar=calendar; delete next.clearCalendar; }
        else { delete next.calendar; if(cal) next.clearCalendar=true; }
        if(fragment.pendingCondition) {delete next.pendingCondition; next.clearPending=true;}
        const value=raw();
        value.fragments[id]=next;
        const nextWords=linesOf(v.activationKeywords);
        if(JSON.stringify(words)!==JSON.stringify(nextWords)) value.categories[cat.id]={...cat,activationKeywords:nextWords};
        await persist(value);
        await ui.reader?.refreshActive?.();
        ui.notify('片段资料与适用条件已保存');
        return;
      } catch (error) { ui.notify(error.message, 'error'); }
    }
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
      const rows = Object.values(lib.categories).filter(category => (!layer || category.layer === layer) && (!query || compactName(lib, category.id).toLocaleLowerCase().includes(query.toLocaleLowerCase())));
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
