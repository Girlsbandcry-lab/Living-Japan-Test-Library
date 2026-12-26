import {JAPAN_WEATHER_CATEGORIES, JAPAN_WEATHER_FRAGMENTS} from '../data/materials/japan-weather-seasons.js';
import {officialMaterialNumbers} from './material-number-register.js';
import {environmentSubjectControlId} from './material-subject-targets.js';
import {folderScope} from './environment-directory.js';

const categories=new Map(JAPAN_WEATHER_CATEGORIES.map(c=>[c.id,c]));
const priorIds=new Set(officialMaterialNumbers.TN_S.slice(0,1179));
const owners=new Map(), splits=new Map(), oldPieces=new Map();
for (const f of JAPAN_WEATHER_FRAGMENTS) {
  if (!priorIds.has(f.id)) continue;
  const c=categories.get(f.categoryId);
  owners.set(f.id,c.id);
  if (!oldPieces.has(c.id)) oldPieces.set(c.id,[]);
  oldPieces.get(c.id).push(f.id);
  if (!splits.has(c.weatherFamily)) splits.set(c.weatherFamily,new Map());
  splits.get(c.weatherFamily).set(c.id,f.regionId);
}
const newNational=JAPAN_WEATHER_FRAGMENTS.filter(f=>f.regionId==='jp' && !priorIds.has(f.id));
const roots=JAPAN_WEATHER_CATEGORIES.filter(c=>!c.parentId);
const climate='tn.weather.climate-baseline';
const capital=climate+'.metro';
const copy=value=>JSON.parse(JSON.stringify(value));

// HD-TN-PERSONAL · 旧目录曾只保存改过的字段，个人稿有引用时才补足原来的目录。
export function retainedWeatherFolders(raw) {
  const refs=new Set(Object.values(raw.categories).map(c=>c.parentId));
  for (const f of Object.values(raw.fragments)) refs.add(f.subjectParentId || f.categoryId);
  for (const root of roots) {
    const id=root.id+'.metro', own=raw.categories[id];
    if (categories.has(id) || !(own || refs.has(id))) continue;
    raw.categories[id]={id,layer:'TN',name:'首都城市圈',parentId:root.id,environmentKind:'folder',
      authorRegionId:'metro',searchAliases:['首都圈'],...own};
  }
}

export function reopenWeatherBranch(groups,id,groupId) {
  for (const {id:root} of roots) {
    if (id===groupId(root) || id===groupId(root+'.metro')) {
      delete groups[groupId(root,'metro')];
      return;
    }
  }
}

export function oldWeatherRoot(c) {
  return categories.get(c.weatherFamily)?.parentId;
}

export function oldWeatherControl(c,fragment) {
  if (!c.weatherFamily || !priorIds.has(fragment.id)) return;
  const base=categories.get(c.weatherFamily);
  return environmentSubjectControlId(base,{categoryId:base.id,regionId:'metro'});
}

function scopeTree(own,legacy) {
  const view={...own};
  if (legacy) {
    for (const {id} of roots) {
      const folder=id+'.metro';
      view[folder]={parentId:id,authorRegionId:'metro',...own[folder]};
    }
    for (const id of splits.keys()) view[id]={parentId:categories.get(id).parentId+'.metro',...own[id]};
  } else {
    for (const [id,c] of categories) view[id]=own[id]?{...c,...own[id]}:c;
  }
  return {categories:view};
}

function carryWeatherSwitches(groups,raw,before) {
  const after=scopeTree(raw.categories,false);
  const used=new Set(),retired=new Set();
  for (const [family,targets] of splits) {
    const oldBase=categories.get(family);
    const oldRegion=folderScope(before,family).regionId;
    for (const target of targets.keys()) {
      const dest=categories.get(target);
      const newRegion=folderScope(after,target).regionId;
      const explicit=new Set();
      for (const id of oldPieces.get(target)) {
        const f=raw.fragments[id];
        explicit.add(!f?.inheritRegion && f?.regionId || null);
      }
      for (const region of explicit) {
        const from=environmentSubjectControlId(oldBase,{regionId:region || oldRegion});
        const to=environmentSubjectControlId(dest,{regionId:region || newRegion});
        if (groups[from]===undefined) continue;
        if (!Object.hasOwn(groups,to)) groups[to]=groups[from];
        retired.add(from);
        used.add(to);
      }
    }
  }
  for(const key of retired) if (!used.has(key)) delete groups[key];
}

// 旧编辑器按整条改地区时会给每一片单独记地区。分拆后同题补入的全国片也要一起走。
function carryAssignedScopes(raw) {
  const selected=new Map();
  for (const f of newNational) {
    const family=f.categoryId;
    if (splits.get(family)?.size!==2) continue;
    if (!selected.has(family)) {
      const inputs=[...splits.get(family).keys()].flatMap(target=>oldPieces.get(target))
        .filter(id=>!raw.categories[family]?.hiddenSliceIds?.includes(id));
      const areas=new Set(inputs.map(id=>{
        const entry=raw.fragments[id];
        return !entry?.inheritRegion && entry?.regionId;
      }));
      selected.set(family,areas.size===1 && [...areas][0]);
    }
    const regionId=selected.get(family);
    if (regionId) raw.fragments[f.id] ??= {id:f.id,categoryId:family,regionId,inheritRegion:false};
  }
}

function moveCapitalReferences(state) {
  const retarget=link=>{ if (link?.categoryId===climate) link.categoryId=capital; };
  for (const link of Object.values(state.materialLibrary.bindings)) retarget(link);
  for (const table of [state.placeEdits.created,state.placeEdits.overrides]) {
    for (const place of Object.values(table)) {
      place.bindings?.forEach(retarget);
      place.bindingRemovals?.forEach(retarget);
    }
  }
  for (const {rules} of Object.values(state.environmentBook?.areas || {})) {
    if (!rules) continue;
    if (rules[climate]) {
      rules[capital] ??= rules[climate];
      delete rules[climate];
    }
    for (const rule of Object.values(rules)) {
      for (const key of ['slot','term','original']) if (rule?.[key]===climate) rule[key]=capital;
    }
  }
}

export function upgradeWeatherProfile(state,groupId) {
  if (state.migratedWeatherSeasons) return;
  state.migratedWeatherSeasons=true;
  const raw=state.materialLibrary, groups=state.livingJapanSettings.groups || {};
  const own=raw.categories;
  const before=Object.keys(groups).length ? scopeTree(own,true) : null;
  if (Object.keys(raw.fragments).length) carryAssignedScopes(raw);
  for (const root of roots) {
    const directory=root.id+'.metro';
    const old=groupId(directory);
    if (groups[old]===false || groups[groupId(directory,'metro')]===false)
      groups[groupId(root.id,'metro')]=false;
    if (!categories.has(directory) && !own[directory]) delete groups[old];
  }
  for (const [family,targets] of splits) {
    const base=categories.get(family), folder=base.parentId+'.metro';
    const row=own[family];
    const oldScope=own[folder];
    const customFolder=oldScope && (Object.hasOwn(oldScope,'authorRegionId') || oldScope.parentId);
    const hidden=row?.hiddenSliceIds || [];
    for (const [target,region] of targets) {
      if (!row && !customFolder) continue;
      const part=target===family ? row || {id:family} : {...copy(row || {}),id:target};
      if (target!==family) {
        if (part.subjectRules?.[family]) {
          part.subjectRules[target]=part.subjectRules[family];
          delete part.subjectRules[family];
        }
        if (part.parentId===folder && !customFolder) delete part.parentId;
        delete part.shortNumber;
      }
      if (customFolder && part.parentId===undefined) part.parentId=folder;
      if (part.regionWakeModes?.metro && region!=='metro') part.regionWakeModes[region] ??= part.regionWakeModes.metro;
      if (hidden.length) {
        part.hiddenSliceIds=hidden.filter(id=>(owners.get(id) || family)===target);
        if (!part.hiddenSliceIds.length) delete part.hiddenSliceIds;
      }
      own[target]=target===family ? part : {...part,...own[target]};
    }
    if (family===climate && row) delete own[family];
  }
  for (const f of Object.values(raw.fragments)) {
    const target=owners.get(f.id);
    if (target && f.categoryId===categories.get(target).weatherFamily) f.categoryId=target;
    if (f.categoryId===climate) f.categoryId=capital;
    if (f.subjectParentId===climate) f.subjectParentId=capital;
  }
  if (before) carryWeatherSwitches(groups,raw,before);
  moveCapitalReferences(state);
}
