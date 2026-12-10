import { clampPlaceCount } from './place-expansion-options.js';
import { METRO_POINT_CATEGORIES } from './metro-point-categories.js';
import { MAP_POINT_CATEGORIES } from './map-point-categories.js';
import { evaluateConditionWindow } from './material-conditions.js';
import { canonicalPlaceTypeNode } from './place-taxonomy-v3.js';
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
  'in.dining':[9,12,7,7,6,9,2], 'in.drinking':[2,3,5,11,2,1,1], 'in.retail':[7,7,4,4,4,7,2],
  'in.specialty':[4,8,9,2,5,7,1], 'in.subculture':[1,3,7,2,1,3,1], 'in.entertainment':[2,4,8,5,2,3,1],
  'in.culture-leisure':[3,3,3,3,6,4,1], 'in.religion':[1,1,1,1,6,1,1], 'in.transport':[3,2,3,3,2,3,1],
  'in.medical-life':[3,3,2,2,2,2,1], 'in.public-welfare':[1,1,1,1,2,1,1], 'in.education':[1,1,2,1,1,6,1],
  'in.living-work':[2,2,2,2,3,2,1], 'in.complex-amenities':[3,7,4,3,2,3,1], 'in.stalls-vendors':[2,5,2,5,5,3,1],
  'ex.living-belt':[2,1,1,1,2,2,1], 'ex.commercial-street':[3,5,3,3,5,4,1],
  'ex.nightlife-alley':[2,2,3,6,2,1,1], 'ex.center-work':[2,2,2,1,2,2,1],
  'ex.residential-district':[2,1,1,1,2,3,1], 'ex.historic-sando':[2,2,1,1,6,2,1],
  'ex.parks-gardens':[3,2,2,2,6,4,1], 'ex.streets-bridges':[2,2,2,2,5,3,1],
  'ex.waterfront-coast':[2,2,1,1,5,3,1], 'ex.mountains-rural':[1,1,1,1,5,2,1],
};
const commonTypes = {
  daily:'diner gyudon ramen soba udon bakery chain-cafe konbini supermarket mini-super drugstore local-bookstore bicycle-shop commuter-station local-shotengai',
  shopping:'cafe-sweets fashion-beauty mall-building fresh-specialty downtown-fashion 100yen-shop discount-donki zakka-ceramics local-shotengai',
  band:'livehouse music-studio musical-instruments records-vinyl jazz-vinyl live-acoustic-folk-bar karaoke-box game-center anime-chain retro-videogame doujin-manga chika-idol-stage',
  night:'izakaya-kushi tachinomi-bistro bar-nightclub snack-bar ramen yakitori guard-shita lantern-roji micro-yokocho konbini taxi-stand yatai-chaya',
  walk:'shrine temple sando-monzen old-post-kurazukuri japanese-flower-garden slope-stair-pass river-canal-greenway wagashi matcha-saryo koshobou omiyage-shop',
  school:'middle-high-school middle-school high-school gate-shokoko commuter-station gakuseigai stationery local-bookstore bakery konbini gyudon crepe-softserve burger-chicken bicycle-shop',
  minimal:'konbini diner ramen chain-cafe rail-station local-shotengai',
};
const preferred = new Map(Object.entries(commonTypes).map(([scene,names])=>[scene,new Set(names.split(' '))]));
const amounts = {
  'in.dining': [3,4,2,2,2,3,1], 'in.drinking': [2,2,2,5,1,0,1],
  'in.retail': [2,3,2,2,2,3,0], 'in.specialty': [2,4,3,1,2,3,1],
  'in.subculture': [1,2,5,1,0,2,0], 'in.entertainment': [2,3,4,3,1,2,0],
  'in.culture-leisure': [2,2,1,1,4,3,0], 'in.religion': [1,1,1,1,4,1,0],
  'in.transport': [2,2,2,2,2,2,0], 'in.medical-life': [1,1,0,0,0,1,0],
  'in.public-welfare': [0,1,0,0,0,0,0], 'in.education': [1,0,1,0,0,4,0],
  'in.living-work': [0,1,1,2,2,1,0],
  'in.complex-amenities': [2,4,3,2,1,2,1], 'in.stalls-vendors': [1,3,1,4,3,1,0],
  'ex.living-belt': [2,1,1,1,1,1,0], 'ex.commercial-street': [2,4,1,1,1,3,1],
  'ex.nightlife-alley': [2,1,1,4,1,1,0], 'ex.center-work': [1,1,1,1,1,1,0],
  'ex.residential-district': [1,0,0,1,1,3,0], 'ex.historic-sando': [2,1,1,1,4,1,0],
  'ex.parks-gardens': [2,2,1,1,4,3,1], 'ex.streets-bridges': [2,1,1,1,1,1,0],
  'ex.waterfront-coast': [2,1,1,1,4,1,0], 'ex.mountains-rural': [2,0,0,1,4,1,0],
};
// Taxonomy identifiers are stable. Exceptions apply to the named category and its children.
const exceptions = {
  daily: [
    [3,'konbini'], [0,'auto-repair-shaken inpatient-ward internal-pediatric dental-clinic ent-eye-derm obgyn-maternity psychosomatic international-clinic gender-inclusive-clinic classroom-corridor elem-classroom elem-special-room univ-lecture-hall staff-room infirmary univ-seminar-lab'],
    [1,'koban post-office atm-corner hotel-lodging'],
  ],
  shopping: [[5,'fashion-beauty'],[4,'multiplex-cinema mini-theater game-center karaoke-box'],[3,'aquarium observation-deck'],
    [2,'beauty-hair luxury-city-hotel station-rotary-plaza']],
  band: [[3,'teishoku-fast noodles downtown-fashion gakuseigai'],[4,'jazz-vinyl'],[5,'large-bookstore local-bookstore indie-foreign-books koshobou used-media records-vinyl musical-instruments furugi-vintage livehouse music-studio game-center'],[1,'dispensing-pharmacy koban atm-corner'],[2,'university-vocational']],
  night: [[4,'ramen machi-chuka authentic-chinese gachi-chuka'],[3,'konbini sakaya tobacco-stand sento super-sento sauna taxi-stand zakkyo-biru'],[1,'dispensing-pharmacy koban']],
  walk: [[4,'washoku-grill wagashi matcha-saryo slope-stair-pass'],[2,'koryori kabuki-noh yose'],[3,'yaoya omiyage-shop koshobou zakka-ceramics onsen-ryokan'],[1,'post-office koban']],
  school: [[4,'teishoku-fast bakery large-bookstore local-bookstore stationery bicycle-shop'],[3,'game-center karaoke-box commuter-station mega-terminal unmanned-station bicycle-parking gakuseigai kasenjiki-bank'],[2,'housing-interior'],[1,'kominkan koban post-office']],
  minimal: [[1,'konbini supermarket mini-super gyomu-super premium-super warehouse-club rail-station']],
};
const legacy = {
  食:'in.dining',面:'in.dining.noodles',咖:'in.dining.cafe-sweets',甜:'in.dining.cafe-sweets.bakery',酒:'in.drinking',摊:'in.stalls-vendors',
  商:'in.complex-amenities',便:'in.retail.convenience-super.konbini',超:'in.retail.convenience-super.supermarket',药:'in.medical-life.pharmacy-vet.dispensing-pharmacy',
  服:'in.specialty.fashion-beauty',书:'in.specialty.books-craft-music.local-bookstore',店:'in.retail.home-kiosk',趣:'in.specialty.outdoor-living-pet',
  旧:'in.specialty.secondhand-rental.furugi-vintage',漫:'in.subculture',剧:'in.entertainment.cinema-stage',歌:'in.entertainment.arcade-karaoke.karaoke-box',
  游:'in.entertainment.arcade-karaoke.game-center',风:'in.adult',馆:'in.culture-leisure.museum-gallery',图:'in.culture-leisure.library-workshop.public-library',
  体:'in.culture-leisure.sports-onsen.civic-gym-budokan',汤:'in.culture-leisure.sports-onsen.sento',社:'in.religion.shrine',寺:'in.religion.temple',
  宗:'in.religion.church-cemetery',站:'in.transport.rail-station',交:'in.transport.bus-air-port',医:'in.medical-life.hospital-clinic',美:'in.medical-life.beauty-hair',
  修:'in.medical-life.daily-service',政:'in.public-welfare',警:'in.public-welfare.gov-police-fire.koban',邮:'in.public-welfare.post-bank.post-office',
  大:'in.education.university-vocational',校:'in.education',宿:'in.living-work.hotel-lodging',住:'in.living-work.housing-interior',建:'in.living-work.office-mice',
  带:'ex.living-belt',街:'ex.commercial-street',园:'ex.parks-gardens',桥:'ex.streets-bridges',水:'ex.waterfront-coast',山:'ex.mountains-rural',
  'in.transport.station':'in.transport.rail-station','in.transport.bus':'in.transport.bus-air-port',
};
const options = new Map(Object.entries(exceptions).map(([mode,rules]) => [mode,
  new Map(rules.flatMap(([quota,names]) => names.split(' ').map(name => [name,quota]))) ]));
export function normalizeQuotaValues(raw) {
  const pairs = Object.entries(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {});
  return Object.fromEntries(pairs.filter(([id, value]) => id && typeof value === 'number').map(([id, value]) => [id, clampPlaceCount(value, 20)]));
}
export const quotaCategoryIds = [...new Set([...METRO_POINT_CATEGORIES,...MAP_POINT_CATEGORIES].map(row=>row.id).concat(['in.transport.station','in.transport.bus']))];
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
  const canonical = legacy[id] || id;
  if (isAdultPeerCategory(canonical)) return 1;
  const cap = folderTotal(scene,canonical);
  if (cap !== undefined) return cap;
  const parts = canonical.split('.');
  const rules = options.get(scene);
  for (let i=parts.length-1;i>=2;i--) if (rules?.has(parts[i])) return rules.get(parts[i]);
  return amounts[parts.slice(0,2).join('.')]?.[sceneIndex.get(scene)] ?? 1;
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
function adultKey(type) {
  return type === '风' || type === 'in.adult' || type?.startsWith('in.adult.') || type === 'ex.nightlife-alley.neon-entertainment.fuzoku-district';
}
function adultType(id,index) {
  return index?.byId.get(id)?.pathIds.findLast(adultKey) || (adultKey(id) ? id : null);
}
export function isAdultPeerCategory(id,index) {
  return Boolean(adultType(id,index));
}
export const ADULT_BOOST_CATEGORIES = ['in.adult', 'ex.nightlife-alley.neon-entertainment.fuzoku-district', '风'];
export function isNightAdultWindow(storyState) {
  return Boolean(storyState && evaluateConditionWindow({ startTime: '18:00', endTime: '05:00' }, storyState).matched);
}
export function defaultAdultModeQuota(settings, id,index) {
  const base = sceneQuota(settings, id,index);
  const type = adultType(id,index);
  if (!type || base <= 0) return base;
  const scene = settings?.peerQuotaScene || 'daily';
  const custom = !sceneIndex.has(scene) && settings?.peerQuotaProfiles?.find(p => p.id === scene);
  if (typeof custom?.quotas?.[id] === 'number' || scene === 'auto' && typeof settings.peerSceneOverrides?.daily?.[id] === 'number') return base;
  const parent = peerQuotaOwner(settings,id,index,true);
  if (parent !== id) return configuredAdultQuota(settings,parent,index);
  if (settings?.adultPlacesMode === 'night_open') return Math.max(base, /love-hotel|fuzoku-annai|fuzoku-district/.test(type) ? 2 : 1);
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
      if (options && Object.hasOwn(options, 'storyState') && options.storyState !== undefined && !isNightAdultWindow(options.storyState)) return 0;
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
    const node = index.byId.get(id) || index.byId.get(legacy[id]);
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
    const node = index.byId.get(id) || index.byId.get(legacy[id]);
    if (!node?.standardId || isAdultPeerCategory(id,index)) return 1;
    return node.pathIds.some(key=>favored.has(key.split('.').at(-1))) ? 6 : 1;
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
