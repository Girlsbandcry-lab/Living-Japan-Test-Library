import {environmentSubjectKey} from './material-subject-targets.js';

// LJ-PILOT-SUBJECT-RULES · 目录管默认范围，独立词条只登记一次共同限制。片上只保存片自己的条件。
export function subjectRuleKey(category,row) {
  if (row.subjectId) return row.subjectId;
  if (row.builtin || row.subjectSourceId?.startsWith('builtin:') ||
      row.materialTargetId===category.id || category.environmentKind==='subject' && row.inheritRegion)
    return category.id;
  return environmentSubjectKey(category,row.inheritRegion ? {...row,regionId:'@any'} : row);
}

export function sourceSubjectRules(category,row) {
  if(!row)return null;
  if(row.subjectId && category?.subjectPresets?.[row.subjectId])return category.subjectPresets[row.subjectId];
  if (!category?.subjectPreset) return null;
  return row.builtin || row.subjectSourceId?.startsWith('builtin:') ||
    row.supplement && row.materialTargetId===category.id ? category.subjectPreset : null;
}

// 旧稿改一片会连同当时的整套条件一起存。相同的跟随预填，改过或主动去掉的维度按旧稿保留。
const groups=[['startTime','endTime'],['startDate','endDate'],['weatherTypes'],['excludedWeatherTypes']];
function originalSliceOverrides(library,saved) {
  const divided=new Map();
  for(const edit of Object.values(saved || {})){
    if(!edit.conditions || edit.sliceConditionsOnly && !edit.separateConditionKeys?.length)continue;
    const row=library.fragments[edit.id];
    if(!row?.builtin)continue;
    const source=library.categories[row.categoryId]?.subjectPreset?.subjectConditions;
    if(!source)continue;
    for(const fields of groups){
      if(!Object.hasOwn(source,fields[0]) || edit.sliceConditionsOnly && !edit.separateConditionKeys.includes(fields[0]))continue;
      if(fields.every(key=>JSON.stringify(source[key])===JSON.stringify(edit.conditions[key])))continue;
      if(!divided.has(row.categoryId))divided.set(row.categoryId,new Set());
      for(const key of fields)divided.get(row.categoryId).add(key);
    }
  }
  return divided;
}

export function applySubjectRules(library,saved) {
  const divided=originalSliceOverrides(library,saved);
  for (const row of Object.values(library.fragments)) {
    const category=library.categories[row.categoryId];
    if (!category?.subjectRules && !category?.subjectPreset && !category?.subjectPresets)continue;
    const preset=sourceSubjectRules(category,row);
    const rule=category.subjectRules?.[subjectRuleKey(category,row)];
    if (preset?.subjectConditions && (row.builtin || !Object.hasOwn(row,'subjectConditions'))) {
      let common=preset.subjectConditions;
      const separate=divided.get(category.id);
      const previous=saved[row.id];
      if(separate || row.builtin && previous?.conditions){
        common={...common};
        const local={...row.conditions};
        for(const key of Object.keys(common)){
          const old=row.builtin && previous?.conditions &&
            (!previous.sliceConditionsOnly || previous.separateConditionKeys?.includes(key));
          if(separate?.has(key)){
            if(row.builtin && !old && !Object.hasOwn(local,key))local[key]=common[key];
            delete common[key];
          }else if(old)delete local[key];
        }
        if(separate && row.builtin)row.separateConditionKeys=[...separate];
        row.conditions=local;
      }
      if(Object.keys(common).length)row.subjectConditions=row.subjectConditions?{...common,...row.subjectConditions}:common;
    }
    if (preset?.subjectCalendar && !row.subjectCalendar)row.subjectCalendar=preset.subjectCalendar;
    if (!rule)continue;
    for (const key of ['subjectConditions','subjectCalendar','transitionMinutes']) {
      if (!Object.hasOwn(rule,key))continue;
      if (rule[key]!=null && (key==='transitionMinutes' || Object.keys(rule[key]).length))row[key]=rule[key];
      else delete row[key];
    }
    if (rule.realmId)row.realmId=rule.realmId;
  }
}

export function clearSubjectRules(saved,category,row) {
  if (!saved?.subjectRules || !row) return;
  delete saved.subjectRules[subjectRuleKey(category,row)];
  if (!Object.keys(saved.subjectRules).length)delete saved.subjectRules;
}
