import {adultType,isAdultPeerCategory} from './adult-place-types.js';
export {isAdultPeerCategory,ADULT_BOOST_CATEGORIES} from './adult-place-types.js';
import { clampPlaceCount } from './place-expansion-options.js';
import { METRO_POINT_CATEGORIES } from './metro-point-categories.js';
import { MAP_POINT_CATEGORIES } from './map-point-categories.js';
import { evaluateConditionWindow } from './material-conditions.js';
import { canonicalPlaceTypeNode, canonicalPlaceTypePath } from './place-taxonomy-v3.js';
import { spatialQuotaId } from './legacy-spatial-ids.js';
import { boardContainerLevel } from './board-region-containers.js';

// LJ-PEER-SCENES-20261130
const storyScenes = [
  ['daily','日常街景','日常'], ['shopping','逛街与美食','逛吃'], ['band','乐队与二次元','乐队'],
  ['night','深夜横丁与酒馆','夜饮'], ['walk','古街社寺与散步','古街'], ['school','校园与放学路','放学'],
];
export const peerScenes = [...storyScenes, ['minimal','极简省字数'], ['uniform','全部统一'], ['auto','自动随剧情切换（轻语义辅助）']];
export function automaticPeerScenes(settings = {}) {
  const available = new Map(storyScenes.map(row=>[row[0],row]));
  for (const profile of settings.peerQuotaProfiles || []) {
    if (profile?.id && profile.name?.trim() && !sceneIndex.has(profile.id)) available.set(profile.id,[profile.id,profile.name]);
  }
  return [...available.values()];
}

// LJ-QUEUE-2.5: folder totals are shared by their descendants; leaf allowances still cap each individual subtype.
// Columns follow the six story scenes above, then minimal.
const folderTotals = {
  'IN_C000001':[9,12,7,7,6,9,2], 'IN_C000079':[2,3,5,11,2,1,1], 'IN_C000119':[7,7,4,4,4,7,2],
  'IN_C000164':[4,8,9,2,5,7,1], 'IN_C000217':[1,3,7,2,1,3,1], 'IN_C000243':[2,4,8,5,2,3,1],
  'IN_C000274':[3,3,3,3,6,4,1], 'IN_C000320':[1,1,1,1,6,1,1], 'IN_C000344':[3,2,3,3,2,3,1],
  'IN_C000396':[3,3,2,2,2,2,1], 'IN_C000459':[1,1,1,1,2,1,1], 'IN_C000505':[1,1,2,1,1,6,1],
  'IN_C000570':[2,2,2,2,3,2,1], 'IN_C000653':[3,7,4,3,2,3,1], 'IN_C000683':[2,5,2,5,5,3,1],
  'EX_C000001':[2,1,1,1,2,2,1], 'EX_C000010':[3,5,3,3,5,4,1],
  'EX_C000024':[2,2,3,6,2,1,1], 'EX_C000036':[2,2,2,1,2,2,1],
  'EX_C000049':[2,1,1,1,2,3,1], 'EX_C000063':[2,2,1,1,6,2,1],
  'EX_C000085':[3,2,2,2,6,4,1], 'EX_C000105':[2,2,2,2,5,3,1],
  'EX_C000121':[2,2,1,1,5,3,1], 'EX_C000140':[1,1,1,1,5,2,1],
};
const commonTypes = {
  daily:'IN_C000003 IN_C000004 IN_C000017 IN_C000020 IN_C000021 IN_C000061 IN_C000058 IN_C000121 IN_C000122 IN_C000123 IN_C000128 IN_C000181 IN_C000193 IN_C000347 EX_C000014',
  shopping:'IN_C000057 IN_C000165 IN_C000654 IN_C000133 EX_C000015 IN_C000129 IN_C000130 IN_C000196 EX_C000014',
  band:'IN_C000249 IN_C000263 IN_C000186 IN_C000187 IN_C000101 IN_C000106 IN_C000255 IN_C000254 IN_C000219 IN_C000227 IN_C000220 IN_C000238',
  night:'IN_C000080 IN_C000089 IN_C000097 IN_C000110 IN_C000017 IN_C000083 EX_C000027 EX_C000028 EX_C000026 IN_C000121 IN_C000359 IN_C000684',
  walk:'IN_C000321 IN_C000327 EX_C000064 EX_C000069 EX_C000092 EX_C000106 EX_C000122 IN_C000064 IN_C000072 IN_C000182 IN_C000158',
  school:'IN_C000517 IN_C000527 IN_C000528 IN_C000518 IN_C000347 EX_C000043 IN_C000183 IN_C000181 IN_C000061 IN_C000121 IN_C000004 IN_C000066 IN_C000010 IN_C000193',
  minimal:'IN_C000121 IN_C000003 IN_C000017 IN_C000058 IN_C000345 EX_C000014',
};
const preferred = new Map(Object.entries(commonTypes).map(([scene,ids])=>[scene,new Set(ids.split(' '))]));
const amounts = {
  'IN_C000001': [3,4,2,2,2,3,1], 'IN_C000079': [2,2,2,5,1,0,1],
  'IN_C000119': [2,3,2,2,2,3,0], 'IN_C000164': [2,4,3,1,2,3,1],
  'IN_C000217': [1,2,5,1,0,2,0], 'IN_C000243': [2,3,4,3,1,2,0],
  'IN_C000274': [2,2,1,1,4,3,0], 'IN_C000320': [1,1,1,1,4,1,0],
  'IN_C000344': [2,2,2,2,2,2,0], 'IN_C000396': [1,1,0,0,0,1,0],
  'IN_C000459': [0,1,0,0,0,0,0], 'IN_C000505': [1,0,1,0,0,4,0],
  'IN_C000570': [0,1,1,2,2,1,0],
  'IN_C000653': [2,4,3,2,1,2,1], 'IN_C000683': [1,3,1,4,3,1,0],
  'EX_C000001': [2,1,1,1,1,1,0], 'EX_C000010': [2,4,1,1,1,3,1],
  'EX_C000024': [2,1,1,4,1,1,0], 'EX_C000036': [1,1,1,1,1,1,0],
  'EX_C000049': [1,0,0,1,1,3,0], 'EX_C000063': [2,1,1,1,4,1,0],
  'EX_C000085': [2,2,1,1,4,3,1], 'EX_C000105': [2,1,1,1,1,1,0],
  'EX_C000121': [2,1,1,1,4,1,0], 'EX_C000140': [2,0,0,1,4,1,0],
};
// Taxonomy identifiers are stable. Exceptions apply to the named category and its children.
const exceptions = {
  daily: [
    [3,'IN_C000121'], [0,'IN_C000377 IN_C000399 IN_C000400 IN_C000401 IN_C000402 IN_C000403 IN_C000404 IN_C000407 IN_C000408 IN_C000519 IN_C000510 IN_C000511 IN_C000540 IN_C000520 IN_C000521 IN_C000541'],
    [1,'IN_C000464 IN_C000473 IN_C000476 IN_C000571'],
  ],
  shopping: [[5,'IN_C000165'],
    [4,'IN_C000245 IN_C000246 IN_C000254 IN_C000255'],
    [3,'IN_C000295 IN_C000298'],
    [2,'IN_C000421 IN_C000573 EX_C000042']],
  band: [[3,'IN_C000002 IN_C000016 EX_C000015 EX_C000043'],
    [4,'IN_C000101'],
    [5,'IN_C000180 IN_C000181 IN_C000188 IN_C000182 IN_C000208 IN_C000187 IN_C000186 IN_C000207 IN_C000249 IN_C000263 IN_C000254'],
    [1,'IN_C000415 IN_C000464 IN_C000476'],
    [2,'IN_C000538']],
  night: [[4,'IN_C000017 IN_C000041 IN_C000042 IN_C000043'],
    [3,'IN_C000121 IN_C000140 IN_C000157 IN_C000312 IN_C000313 IN_C000314 IN_C000359 IN_C000660'],
    [1,'IN_C000415 IN_C000464']],
  walk: [[4,'IN_C000023 IN_C000064 IN_C000072 EX_C000106'],
    [2,'IN_C000092 IN_C000250 IN_C000251'],
    [3,'IN_C000134 IN_C000158 IN_C000182 IN_C000196 IN_C000574'],
    [1,'IN_C000473 IN_C000464']],
  school: [[4,'IN_C000002 IN_C000061 IN_C000180 IN_C000181 IN_C000183 IN_C000193'],
    [3,'IN_C000254 IN_C000255 IN_C000347 IN_C000346 IN_C000349 IN_C000379 EX_C000043 EX_C000123'],
    [2,'IN_C000586'],
    [1,'IN_C000482 IN_C000464 IN_C000473']],
  minimal: [[1,'IN_C000121 IN_C000122 IN_C000123 IN_C000124 IN_C000125 IN_C000126 IN_C000345']],
};
const mapCategory = {
  食:'IN_C000001',面:'IN_C000016',咖:'IN_C000057',甜:'IN_C000061',酒:'IN_C000079',摊:'IN_C000683',
  商:'IN_C000653',便:'IN_C000121',超:'IN_C000122',药:'IN_C000415',
  服:'IN_C000165',书:'IN_C000181',店:'IN_C000150',趣:'IN_C000190',
  旧:'IN_C000207',漫:'IN_C000217',剧:'IN_C000244',歌:'IN_C000255',
  游:'IN_C000254',风:'IN_C000632',馆:'IN_C000275',图:'IN_C000289',
  体:'IN_C000307',汤:'IN_C000312',社:'IN_C000321',寺:'IN_C000327',
  宗:'IN_C000333',站:'IN_C000345',交:'IN_C000356',医:'IN_C000397',美:'IN_C000421',
  修:'IN_C000433',政:'IN_C000459',警:'IN_C000464',邮:'IN_C000473',
  大:'IN_C000538',校:'IN_C000505',宿:'IN_C000571',住:'IN_C000586',建:'IN_C000598',
  带:'EX_C000001',街:'EX_C000010',园:'EX_C000085',桥:'EX_C000105',水:'EX_C000121',山:'EX_C000140',
};
const options = new Map(Object.entries(exceptions).map(([mode,rules]) => [mode,
  new Map(rules.flatMap(([quota,ids]) => ids.split(' ').map(id => [id,quota]))) ]));
export function normalizeQuotaValues(raw) {
  const pairs = Object.entries(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {});
  return Object.fromEntries(pairs.filter(([id, value]) => id && typeof value === 'number').map(([id, value]) => [spatialQuotaId(id), clampPlaceCount(value, 20)]));
}
export const quotaCategoryIds = [...new Set([...METRO_POINT_CATEGORIES,...MAP_POINT_CATEGORIES].map(row=>row.id))];
const sceneIndex = new Map(peerScenes.map(([id],i)=>[id,i]));
export const isPeerQuotaLocked = (id,index) => Boolean(boardContainerLevel(id)) || (index?.byId.get(id) || canonicalPlaceTypeNode(id))?.peerQuotaZero === true;

// LJ-QUEUE-2.2-QUOTA: a new subtype shares its parent's actual budget until it receives its own setting.
export function peerQuotaOwner(settings,id,index,ignoreOwn=false) {
  const row=index?.byId.get(id);
  if (!row || row.standardId===id) return id;
  const baseline=row.standardId || adultType(id,index);
  const profile=settings?.peerQuotaProfiles?.find(entry=>entry.id===settings.peerQuotaScene);
  for (let i=row.pathIds.length-1;i>=0;i--) {
    const key=row.pathIds[i];
    if (key===baseline || i===0) return key;
    if ((!ignoreOwn || key!==id) && (typeof settings?.peerPlaceQuotas?.[key]==='number' || settings?.peerQuotaScene === 'auto' && typeof settings.peerSceneOverrides?.daily?.[key]==='number' || typeof profile?.quotas[key]==='number')) return key;
  }
  return id;
}
function folderTotal(scene,id) {
  const node = canonicalPlaceTypeNode(id);
  if (!node || node.isLeaf) return undefined;
  const root = node.parentId || node.id;
  const total = folderTotals[root]?.[sceneIndex.get(scene)];
  if (total === undefined || !node.parentId) return total;
  return Math.ceil(total * 2 / 3);
}
function sourceScene(settings) {
  const id = settings.peerQuotaScene || 'daily';
  if (id === 'auto') return 'daily';
  return sceneIndex.has(id) ? id : settings.peerQuotaProfiles?.find(row=>row.id===id)?.baseScene || 'uniform';
}
function builtinQuota(scene, id) {
  if (isPeerQuotaLocked(id)) return 0;
  const canonical = mapCategory[id] || id;
  if (isAdultPeerCategory(canonical)) return 1;
  const cap = folderTotal(scene,canonical);
  if (cap !== undefined) return cap;
  const path = canonicalPlaceTypePath(canonical);
  const rules = options.get(scene);
  const exception = path.findLast(key=>rules?.has(key));
  return exception ? rules.get(exception) : amounts[path[0]]?.[sceneIndex.get(scene)] ?? 1;
}
const tables = Object.fromEntries(peerScenes.slice(0,7).map(([scene]) => [scene,Object.fromEntries(quotaCategoryIds.map(id=>[id,builtinQuota(scene,id)]))]));
export function normalizePeerScenes(settings) {
  const profiles = (Array.isArray(settings.peerQuotaProfiles) ? settings.peerQuotaProfiles : []).filter(p => p && typeof p.id==='string' && typeof p.name==='string' && p.quotas && typeof p.quotas==='object');
  const id = settings.peerQuotaScene;
  return {
    peerQuotaScene: sceneIndex.has(id) || profiles.some(p=>p.id===id) ? id : 'daily',
    peerUniformQuota: clampPlaceCount(settings.peerUniformQuota, 20, 5),
    adultPlacesMode: ['preset','night_open'].includes(settings.adultPlacesMode) ? settings.adultPlacesMode : 'hidden',
    peerQuotaProfiles: profiles.map(p => ({ ...p, quotas: normalizeQuotaValues(p.quotas) })),
    peerSceneOverrides: Object.fromEntries(Object.entries(settings.peerSceneOverrides || {}).map(([id, values]) => [id, normalizeQuotaValues(values)])),
  };
}
export function sceneQuota(settings,id,index) {
  if (isPeerQuotaLocked(id,index)) return 0;
  const scene = settings.peerQuotaScene || 'daily';
  const custom = !sceneIndex.has(scene) && settings.peerQuotaProfiles?.find(p=>p.id===scene);
  if (custom && typeof custom.quotas[id] === 'number') return clampPlaceCount(custom.quotas[id], 20);
  if (scene === 'auto' && typeof settings.peerSceneOverrides?.daily?.[id] === 'number') return settings.peerSceneOverrides.daily[id];
  const parent=peerQuotaOwner(settings,id,index,true);
  if (parent!==id) return configuredQuota(settings,parent,index);
  if (scene === 'uniform') return clampPlaceCount(settings.peerUniformQuota, 20, 5);
  return (tables[scene] || tables[sourceScene(settings)] || tables.daily)[id] ?? 1;
}
export function configuredQuota(settings,id,index) {
  if (isPeerQuotaLocked(id,index)) return 0;
  const override = settings.peerPlaceQuotas?.[id];
  return typeof override === 'number' ? clampPlaceCount(override, 20) : sceneQuota(settings,id,index);
}
export function isNightAdultWindow(storyState) {
  return Boolean(storyState && evaluateConditionWindow({ startTime: '18:00', endTime: '05:00' }, storyState).matched);
}
export function allowsAdultPlaces(mode, storyState) {
  return mode === 'preset' || (mode === 'night_open' && isNightAdultWindow(storyState));
}
const raisedNightGroups = new Set(['IN_C000633','IN_C000636','EX_C000032']);
export function defaultAdultModeQuota(settings, id,index) {
  const base = sceneQuota(settings, id,index);
  const type = adultType(id,index);
  if (!type || base <= 0) return base;
  const scene = settings?.peerQuotaScene || 'daily';
  const custom = !sceneIndex.has(scene) && settings?.peerQuotaProfiles?.find(p => p.id === scene);
  if (typeof custom?.quotas?.[id] === 'number' || scene === 'auto' && typeof settings.peerSceneOverrides?.daily?.[id] === 'number') return base;
  const parent = peerQuotaOwner(settings,id,index,true);
  if (parent !== id) return configuredAdultQuota(settings,parent,index);
  if (settings?.adultPlacesMode === 'night_open') return Math.max(base, canonicalPlaceTypePath(type).some(key=>raisedNightGroups.has(key)) ? 2 : 1);
  return base;
}
export function configuredAdultQuota(settings, id,index) {
  if (isPeerQuotaLocked(id,index)) return 0;
  const override = settings?.peerPlaceQuotas?.[id];
  if (typeof override === 'number') return clampPlaceCount(override, 20);
  return defaultAdultModeQuota(settings, id,index);
}
export function effectivePeerQuota(settings,id,internalLimit,options={}) {
  const index=options?.typeIndex;
  if (isPeerQuotaLocked(id,index)) return 0;
  const adult = isAdultPeerCategory(id,index);
  if (!adult && internalLimit !== undefined && !settings.placeExpansion?.memberSceneQuotas) return internalLimit;
  let amount = configuredQuota(settings,id,index);
  if (adult) {
    if (!settings.adultPlacesMode || settings.adultPlacesMode === 'hidden') return 0;
    if (settings.adultPlacesMode === 'night_open') {
      if (options.storyState !== undefined && !allowsAdultPlaces(settings.adultPlacesMode,options.storyState)) return 0;
      amount = configuredAdultQuota(settings, id,index);
    }
  }
  return internalLimit === undefined || settings.placeExpansion?.memberSceneQuotas ? amount : Math.min(amount,internalLimit);
}
// Resolve shared budgets once per draw, including the same-building places already printed.
export function peerSceneSampling(settings,index,{internalLimit,ignoreCategoryQuotas,usedByCategory} = {}) {
  if (!settings || ignoreCategoryQuotas || internalLimit !== undefined && !settings.placeExpansion?.memberSceneQuotas) return null;
  const scene = sourceScene(settings);
  const favored = preferred.get(scene);
  if (!favored) return null;
  const own = settings.peerPlaceQuotas || {};
  const profile = settings.peerQuotaProfiles?.find(p=>p.id===settings.peerQuotaScene);
  const daily = settings.peerQuotaScene === 'auto' ? settings.peerSceneOverrides?.daily : null;
  const edited = id => Object.hasOwn(own,id) || Object.hasOwn(daily || {},id) ||
    Object.hasOwn(profile?.quotas || {},id) && profile.quotas[id] !== tables[scene]?.[id];
  const paths = new Map(), spent = new Map(), raised = new Map();
  function poolPath(id) {
    if (paths.has(id)) return paths.get(id);
    const node = index.byId.get(id) || index.byId.get(mapCategory[id]);
    let path = [];
    if (node?.standardId && !isAdultPeerCategory(id,index)) {
      path = node.pathIds.filter(key=>folderTotal(scene,key) !== undefined);
      // A deliberately enlarged leaf may raise a factory pool, while a parent explicitly set by the author stays a hard limit.
      if (edited(id)) for (const pool of path) {
        if (!edited(pool)) raised.set(pool,Math.max(raised.get(pool) || 0,configuredQuota(settings,id,index)));
      }
    }
    paths.set(id,path);
    return path;
  }
  for (const [id,count] of usedByCategory || []) {
    for (const pool of poolPath(id)) spent.set(pool,(spent.get(pool) || 0)+count);
  }
  const remaining = id => Math.max(0,Math.max(configuredQuota(settings,id,index),raised.get(id) || 0)-(spent.get(id) || 0));
  function weight(id) {
    const node = index.byId.get(id) || index.byId.get(mapCategory[id]);
    if (!node?.standardId || isAdultPeerCategory(id,index)) return 1;
    return node.pathIds.some(key=>favored.has(key)) ? 6 : 1;
  }
  return {scene,poolPath,remaining,weight};
}
export function quotaDifferences(settings, edits,index) {
  const deltas = {...settings.peerPlaceQuotas};
  const updated = {...settings,peerPlaceQuotas:deltas};
  const rows = Object.entries(edits).sort(([a],[b])=>(index?.byId.get(a)?.level || 0)-(index?.byId.get(b)?.level || 0));
  for (const [id,raw] of rows) {
    if (isPeerQuotaLocked(id,index)) continue;
    const value = clampPlaceCount(raw, 20);
    if (settings.peerQuotaScene !== 'auto' && value === defaultAdultModeQuota(updated, id,index)) delete deltas[id];
    else deltas[id] = value;
  }
  return deltas;
}
export function snapshotQuotas(settings,index,ids=quotaCategoryIds) {
  const owners=ids.filter(id=>peerQuotaOwner(settings,id,index)===id);
  return Object.fromEntries(owners.map(id=>[id,configuredAdultQuota(settings,id,index)]));
}
export function switchQuotaScene(settings, id) {
  if (settings.peerQuotaScene === id) return settings;
  const overrides = {...settings.peerSceneOverrides, [settings.peerQuotaScene || 'daily']: {...settings.peerPlaceQuotas}};
  const next = {...settings, peerQuotaScene:id, peerPlaceQuotas:overrides[id] || {}, peerSceneOverrides:overrides};
  delete overrides[id];
  return next;
}
export function editQuotaProfile(current, action, id, name,index,ids) {
  const profiles = [...current.peerQuotaProfiles];
  const at = profiles.findIndex(p=>p.id===id);
  if (action === 'create') {
    if (!name?.trim() || profiles.some(p=>p.id===id)) throw Error('请填写新方案名称');
    const next = switchQuotaScene(current,id);
    return {...next,peerPlaceQuotas:{},peerQuotaProfiles:[...profiles,{id,name:name.trim(),baseScene:sourceScene(current),quotas:snapshotQuotas(current,index,ids)}]};
  }
  if (at < 0) throw Error('找不到这个个人方案');
  if (action === 'use') return switchQuotaScene(current,id);
  if (action === 'rename') {
    if (!name?.trim()) throw Error('请填写方案名称');
    profiles[at] = {...profiles[at],name:name.trim()};
  } else if (action === 'overwrite') {
    profiles[at] = {...profiles[at],baseScene:sourceScene(current),quotas:snapshotQuotas(current,index,ids)};
  } else if (action === 'delete') profiles.splice(at,1);
  let next = current.peerQuotaScene===id && action==='delete' ? switchQuotaScene(current,'daily') : current;
  next = {...next,peerQuotaProfiles:profiles,peerSceneOverrides:{...next.peerSceneOverrides}};
  if (action==='overwrite' || action==='delete') {
    delete next.peerSceneOverrides[id];
    if (next.peerQuotaScene===id) next.peerPlaceQuotas={};
  }
  return next;
}
