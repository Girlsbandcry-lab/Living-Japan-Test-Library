import { spatialCategoryId } from './legacy-spatial-ids.js';
import { flattenPromptProse, promptObject } from './prompt-prose.js';
import {addPlaceMaterial,renderPlaceMaterials} from './tn-auto-regional.js';
import { canonicalPlaceContext } from './place-identities.js';
import { expandInternalPlaces, logicalRelatives, isAreaBoundary, isSpatialShell, isPlaceContainer, nearbyPlacesEnabled, normalizePlaceExpansion, namedFloorParts, matchingFloorLevel } from './place-expansion-options.js';
import { isLivingBeltReference, placeReferenceCategory, placeReferenceType, placeIntroduction } from './place-metadata.js';
import {pointSpatialType,pointTypeIndex} from './metro-point-categories.js';
import { introducedPlaceIds, peerPlaceCategoryId } from './peer-place-selection.js';
import { ADULT_BOOST_CATEGORIES, effectivePeerQuota, peerQuotaOwner, peerSceneSampling, isAdultPeerCategory, isNightAdultWindow } from './peer-quota-profiles.js';
import { selectContextualPeerPlaces, storyTimeBand } from './peer-time-weights.js';
import { isFavoritePlace } from './place-favorites.js';
import { isHiddenPlace, normalizeHiddenPlaceIds } from './place-hidden.js';
import { isSpatialPlace } from './place-admin-context.js';
import { boardContainerLabel, boardContainerLevel } from './board-region-containers.js';
import {directSpaceParentIds,surfaceNameOf,registeredAliasesOf} from './place-surface-names.js';
import { foldSmartKey } from './smart-name-folding.js';
import { GENERIC_VENUE_INTENTS } from './generic-venue-intents.js';

// LJ-PACK-BRANCH-TAIL · 只认当前名单上级的表面名和登记别名，保留完整店名中的连接词组。
const compactKey = name => foldSmartKey(name, {compactSpaces:true});
const retailBrands = /^(.*?)(三越|伊势丹|高岛屋|parco|パルコ|丸井|マルイ|大丸|松坂屋|阪急|阪神|西武|东武|小田急|京王|东急)$/u;
const railPrefix = /^(?:jr(?:东日本|西日本|东海|北海道|四国|九州)?|东京(?:地下铁|メトロ)|都营|京成|东武|西武|京王|小田急|京急|东急|相铁|近铁|阪急|阪神|京阪|南海|名铁|西铁)/u;
const headquarters = /本店|[总総總]本|本[铺舖舗]|元祖|[发発發]祥/u;
const separators = /[\s・･·\-－/／(（【\[]+/gu;
const brackets = {'(' : ')', '（':'）', '【':'】', '[':']'};
// Match the *whole* remainder after the exact locality, including Japanese block and shop numbers.
const stationPosition = '(?:车?站)?(?:前|[东西南北]{1,2}口|改札口|出口|入口)|车?站(?:[东西南北]{1,2})?';
const streetNumber = '[0-9一二三四五六七八九十百]+丁目(?:[0-9]+(?:[-‐‑−ー之の][0-9]+){0,2})?';
const buildingPart = '[场場构構]内|内|[本新别別东西東西南北][馆館]|アネックス|b?[0-9]{1,2}[f阶階层層]';
const branchKind = '[0-9]{1,3}[号號](?:店|馆|館)?|24(?:h|小时|時間)?|分店|支店|[売卖]店|ショップ|ストア|[営营][業业]所|出[張张]所|支行|分行|分校|校区|校|店';
const localAddressTail = new RegExp('^(?:'+stationPosition+')?(?:'+streetNumber+')?(?:'+buildingPart+')*(?:'+branchKind+')?$','u');
const genericPrefixes = new Set([
  ...GENERIC_VENUE_INTENTS.flatMap(intent=>intent.terms),
  '店','商店','商铺','店铺','餐饮','餐厅','餐馆','食堂','咖啡','书店','花店','银行','便利商店','超市','药店','酒店','图书馆','邮局','公园','学校','书屋','书房','报亭',
  'カフェ','書店','銀行','ホテル','ストア','shop','store','cafe','coffee shop','restaurant','bank','school','hotel',
].map(compactKey));

function containedOwnerStems(owner) {
  const stems = new Set();
  if (!owner || owner.isAdministrative) return stems;
  const add = value => {
    if (Array.from(value).length >= 2 && !genericPrefixes.has(value)) stems.add(value);
  };
  for (const name of [surfaceNameOf(owner),...registeredAliasesOf(owner)]) {
    const full = String(name || '').replace(/〔[大小]带〕/gu,'');
    const parts = isAreaBoundary(owner) ? [full,...full.split(/[·・／/]/u)] : [full];
    for (const part of parts) {
      const stem = compactKey(part);
      add(stem);
      const area = isAreaBoundary(owner) ? stem.replace(/(?:一带|周边|住宅街|商圈|[东西南北]{1,2}侧)$/u,'') : stem;
      if (area !== stem) add(area);
      const core = area.replace(/(?:车?站)(?:周边|周围|[东西南北]{1,2}口|前|内)?$/u,'');
      if (core !== stem) { add(core); add(core.replace(railPrefix,'')); }
      const brand = stem.match(retailBrands);
      if (brand?.[1]) add(brand[2] + brand[1]);
    }
  }
  return stems;
}

// LJ-PILOT-BRANCH-CHAIN · 只从当前焦点的上级往下认完整地址，行政名不代替同名车站。
const administrativeBranch = new RegExp('^(?:'+branchKind+')$','u');
function branchAdminLevels(focus,data,hidden) {
  const nodes=data.canonicalPlaceContexts?.adminNodes || {};
  const local=[...(focus.adminNodes || []),...(focus.adminPath || []).filter(n=>typeof n==='object')];
  const node=id=>local.find(n=>n.id===id) || nodes[id] || data.adminNodes?.find?.(n=>n.id===id);
  const path=placeTextAdminPath(focus,local);
  const last=node(path.at(-1));
  const ids=new Set([...(last?.adminPath || []).map(administrativeId),...path]);
  const levels=[];
  for (const id of ids) {
    const row=node(id);
    if (!row || isHiddenPlace(row,hidden,data)) continue;
    const full=compactKey(surfaceNameOf(row) || row.nameJa || '');
    if (!full) continue;
    const names=new Set([full]),base=full.replace(/(?:特别区|市|区|县|町|村|府|都)$/u,'');
    if (base.length>=2) names.add(base);
    levels.push({names,tail:administrativeBranch});
  }
  return levels;
}
function matchesBranchAddress(address,levels) {
  const rest=new Set([address,address.replace(railPrefix,'')]);
  for (const {names,tail} of levels) {
    for (const value of [...rest]) for (const name of names) {
      if (!value.startsWith(name)) continue;
      const suffix=value.slice(name.length).replace(/^[·・･／/－-]+/u,'');
      if (tail.test(suffix)) return true;
      if (suffix) rest.add(suffix);
    }
  }
  return false;
}

function compactContainedPlaceName(row, stems, levels) {
  const name = surfaceNameOf(row);
  if (!stems.size || headquarters.test(name)) return name;
  for (const boundary of name.matchAll(separators)) {
    const prefix = name.slice(0,boundary.index).trim();
    if (/(?:^|\s)(?:in|at|by|of|for|with|[&@＠×])$/iu.test(prefix)) continue;
    const key = compactKey(prefix);
    if ((key.match(/[\p{L}\p{N}]/gu) || []).length < 2 || stems.has(key) || genericPrefixes.has(key)) continue;
    let address = name.slice(boundary.index + boundary[0].length).trimEnd();
    const close = brackets[boundary[0].at(-1)];
    if (close) {
      if (!address.endsWith(close)) continue;
      address = address.slice(0,-1);
    }
    const tail = compactKey(address).replace(/^(?:旧|舊|元)/u,'');
    if (matchesBranchAddress(tail, levels)) return prefix;
  }
  return name;
}

const listNameKey = (type,name) => JSON.stringify([type,name]);

function listType(row,data) {
  const type = placeReferenceType(row,data);
  if (!type) return '周边点位';
  if (/^(?:地点|其他|其它)$/u.test(type) && !placeReferenceCategory(row,data)) return '周边点位';
  return type;
}

function containedCandidates(rows,venueFor,names,stemCache,priority,data,chain,administrative) {
  function stemsFor(owner) {
    if (!stemCache.has(owner)) stemCache.set(owner,containedOwnerStems(owner));
    return stemCache.get(owner);
  }
  const common = [...administrative,...chain.map(owner=>({names:stemsFor(owner),tail:localAddressTail}))];
  const byVenue = new Map();
  const records = rows.map(row => {
    const venue = venueFor(row);
    if (!byVenue.has(venue)) {
      const levels = chain.includes(venue) ? common : [...common,{names:stemsFor(venue),tail:localAddressTail}];
      byVenue.set(venue,{levels,stems:new Set(levels.flatMap(level=>[...level.names]))});
    }
    const {stems,levels} = byVenue.get(venue);
    return {row,venue,stems,name:compactContainedPlaceName(row,stems,levels),type:listType(row,data)};
  });
  const shortNames = new Map(), distinct = new Map();
  for (const {venue,type,name} of records) shortNames.set(JSON.stringify([venue.id,type,compactKey(name)]),name);
  for (const record of records) {
    const {row,venue,stems,type,name} = record;
    let displayName = name;
    const address = name !== surfaceNameOf(row) && /^(\S+)\s+(.+)$/u.exec(name);
    if (address && Array.from(compactKey(address[2])).length >= 3) {
      const location = compactKey(address[1]);
      const shorter = shortNames.get(JSON.stringify([venue.id,type,compactKey(address[2])]));
      if (shorter && location.length >= 2 && [...stems].some(stem=>stem.startsWith(location))) displayName = shorter;
    }
    const key = listNameKey(type,displayName);
    const previous = distinct.get(key);
    if (previous) {
      const difference = priority(row) - priority(previous.row);
      if (difference < 0 || difference === 0 && (displayName !== name || previous.name === displayName)) continue;
    }
    distinct.set(key,record);
    names.set(row.id,displayName);
  }
  return [...distinct.values()].map(({row})=>row);
}

// LJ-HIERARCHY-LISTS-20261130: attached text follows its original two parent levels independently of the visible lists.
// LJ-MATERIAL-SCOPE-20261103: identity, two spatial parents for bindings, and place text have separate scopes.
// LJ-031: owned place prose uses one administrative group per node, regardless of material layer.
export const administrativePlaceGroupId = adminNodeId => 'LJ_ADMIN_PLACE_' + String(adminNodeId);
const administrativeId = value => typeof value === 'string' ? value : value?.id;
export function placeTextAdminPath(place, fallbackAdminPath = []) {
  return [...new Set([...(place?.adminPath?.length ? place.adminPath : fallbackAdminPath), place?.adminNodeId, place?.administrativeNodeId].map(administrativeId).filter(Boolean))];
}
// LJ-R22-PLACE-SWITCH: the channel controls spatial context; the individual switch controls only its prose.
export function placeChannelLayer(place, explicitLayer) {
  if (explicitLayer === 'IN' || explicitLayer === 'EX') return explicitLayer;
  const types = [place?.materialTypeId, place?.classificationId, place?.typeId, ...(place?.typePathIds || [])];
  return types.some(id => /^(?:IN_C\d{6}$|layer:IN(?:$|[.:/]))/i.test(spatialCategoryId(id))) ? 'IN' : 'EX';
}
export function placeTextGroupBlockReason(settings, place, fallbackAdminPath = [], explicitLayer) {
  if (settings.masterEnabled === false) return 'master_off';
  const layer = placeChannelLayer(place, explicitLayer);
  if (settings.layers?.[layer] === false) return 'layer_off';
  const root = 'LJ_MATERIAL_LAYER_' + layer;
  if (settings.groups?.[root] === false) return 'control_group_off:' + root;
  if (settings.namedPlaceBodiesEnabled === false) return 'named_places_off';
  const path = placeTextAdminPath(place, fallbackAdminPath);
  const blockedGroup = path.map(administrativePlaceGroupId).find(id => settings.groups?.[id] === false);
  if (blockedGroup) return 'control_group_off:' + blockedGroup;
  return null;
}
export function placeOwnBodyBlockReason(settings, place, fallbackAdminPath = [], explicitLayer) {
  return placeTextGroupBlockReason(settings, place, fallbackAdminPath, explicitLayer)
    || (settings.placeSwitches?.[place?.id || place?.placeId] === false ? 'package_off' : null);
}
export const placeTextBlockReason = placeOwnBodyBlockReason;

export function blockedPlaceDiagnostics(data, plan) {
  if (!plan?.placeTextBlockers?.size) return [];
  const nodes = new Map(Object.values(data.adminNodes || {}).map(node=>[node.id || node.adminNodeId,node]));
  return plan.entries.flatMap(({entity}) => {
    const blocker=plan.placeTextBlockers.get(entity.id);
    if (!blocker) return [];
    const path=placeTextAdminPath(entity), localNodes=[...(entity.adminNodes || []),...(entity.adminPath || []).filter(n=>typeof n==='object')];
    const adminNames=path.map(id=>{
      const node=localNodes.find(n=>n.id===id) || data.canonicalPlaceContexts?.adminNodes?.[id] || nodes.get(id);
      return node?.name || node?.label || node?.nameJa || null;
    });
    return [{placeId:entity.id,layer:placeChannelLayer(entity),displayName:entity.name || entity.label,adminPath:path,adminNames,controlGroupIds:path.map(administrativePlaceGroupId),blocker}];
  });
}

export function placeListPolicy(data,settings,textOverrides,saved,storyState) {
  const favorites = new Set(settings.favoritePlaceIds || []), hidden = new Set(settings.hiddenPlaceIds || []);
  const typeIndex=pointTypeIndex(data);
  const quotaOpts = storyState !== undefined ? {storyState,typeIndex} : {typeIndex};
  let contentIds;
  function content() {return contentIds ??= introducedPlaceIds(data, settings, textOverrides,saved);}
  function introduced(row) {
    return isFavoritePlace(row,favorites,data) || Boolean(placeIntroduction(row,data).trim()) || content().has(row.id);
  }
  function blocked(row) {
    const type=pointSpatialType(row,typeIndex)?.id || peerPlaceCategoryId(row);
    return isHiddenPlace(row,hidden,data) || placeTextGroupBlockReason(settings,row) ||
      isAdultPeerCategory(type,typeIndex) && !effectivePeerQuota(settings,type,undefined,quotaOpts);
  }
  const parents=r=>(r?.related || []).filter(edge=>edge.kind==='within')
    .map(edge=>data.canonicalPlaceContexts?.rows?.[edge.id]).filter(Boolean);
  function shell(row) {
    const parts=namedFloorParts(row);
    const namedFloor=parts && parents(row).some(p=>matchingFloorLevel(parts,p) || parents(p).some(g=>matchingFloorLevel(parts,p,g)));
    return (isSpatialShell(row,false) || namedFloor) && !introduced(row) && !row.body?.trim() && !row.hasBody &&
      !row.exclusiveEntries?.some(entry=>entry.enabled!==false && entry.body?.trim()) && !blocked(row);
  }
  function promote(row) {
    return settings.placeExpansion?.onlyIntroducedOrFavorite && !isAreaBoundary(row) &&
      isPlaceContainer(row) && !blocked(row) && !introduced(row);
  }
  const active=new Set(), addressCache=new Map();
  function addressChain(child) {
    if (active.has(child.id)) return [];
    const cached=addressCache.get(child.id);
    if (cached && !cached.some(row=>active.has(row.id))) return cached;
    active.add(child.id);
    let longest=[];
    for (const id of directSpaceParentIds(child)) {
      const parent=canonicalPlaceContext(id,data) || data.canonicalPlaceContexts?.rows?.[id];
      if (!isSpatialPlace(parent,data.canonicalPlaceContexts?.adminNodes) || active.has(id)) continue;
      const chain=addressChain(parent);
      const show=surfaceNameOf(parent) && !parent.technicalShell && !['technical_shell','wrapper'].includes(parent.kind);
      const path=show ? [parent,...chain] : chain;
      if (path.length>longest.length) longest=path;
    }
    active.delete(child.id);
    addressCache.set(child.id,longest);
    return longest;
  }
  const stemCache = new Map();
  function contained(rows, venueFor, names = new Map(), {focus, areaOnly, internalLimit, usedByCategory} = {}) {
    const sampling = peerSceneSampling(settings,typeIndex,{internalLimit,usedByCategory});
    function priority(row) {
      const type = pointSpatialType(row,typeIndex)?.id || peerPlaceCategoryId(row);
      const owner = peerQuotaOwner(settings,type,typeIndex);
      const quota = effectivePeerQuota(settings,owner,internalLimit,quotaOpts);
      if (isHiddenPlace(row,hidden,data) || quota <= (usedByCategory?.get(owner) || 0) || sampling?.poolPath(owner).some(id=>!sampling.remaining(id))) return -1;
      return (settings.placeExpansion?.onlyIntroducedOrFavorite && introduced(row) ? 4 : 0)
        + (isFavoritePlace(row,favorites,data) ? 2 : 0) + (placeIntroduction(row,data).trim() ? 1 : 0);
    }
    const parents=addressChain(focus).filter(row=>(!areaOnly || isAreaBoundary(row)) && !isHiddenPlace(row,hidden,data));
    const chain=[...parents.reverse(),focus];
    return containedCandidates(rows,venueFor,names,stemCache,priority,data,chain,branchAdminLevels(focus,data,hidden));
  }
  return {shell,promote,content,introduced,contained,addressChain};
}

// LJ-R30-11-NEARBY: both the request loader and prompt follow the same buildings, living areas and enclosing regions.
export function spatialScopes(entity,up) {
  const unique=values=>[...new Map(values.map(row=>[row.id,row])).values()];
  const immediate=up(entity);
  const venues=immediate.filter(row=>!isAreaBoundary(row));
  function nearestAreas(seeds) {
    const seen=new Set([entity.id]), found=[], queue=[...seeds];
    for(let i=0;i<queue.length;i++) {
      const row=queue[i];
      if(seen.has(row.id))continue;
      seen.add(row.id);
      if(isAreaBoundary(row))found.push(row);
      else queue.push(...up(row));
    }
    return unique(found);
  }
  const enclosing=nearestAreas(immediate);
  const areas=enclosing.filter(row=>row.livingAreaRole!=='large');
  const regions=unique([...enclosing.filter(row=>row.livingAreaRole==='large'), ...nearestAreas(areas.flatMap(up))]);
  const seen=new Set([entity.id,...areas.map(row=>row.id),...regions.map(row=>row.id)]);
  const outer=[],pending=regions.flatMap(up);
  for(let i=0;i<pending.length;i++){
    const row=pending[i];if(seen.has(row.id))continue;seen.add(row.id);
    if(row.livingAreaRole==='large')outer.push(row);
    pending.push(...up(row));
  }
  return {immediate,venues,areas,regions,outer};
}

export function createLivingAreaExpansion(data, directPlaceIds, settings, options = {}) {
  const typeIndex=pointTypeIndex(data);
  const categoryFor=row=>peerQuotaOwner(settings,pointSpatialType(row,typeIndex)?.id || peerPlaceCategoryId(row),typeIndex);
  const contexts = data.canonicalPlaceContexts || {}, rows = contexts.rows || {};
  const resolve = id => canonicalPlaceContext(id, data) || rows[id];
  const unique = values => [...new Map(values.filter(Boolean).map(row => [row.id, row])).values()];
  const eligible = row => isSpatialPlace(row, contexts.adminNodes);
  const relatives = (row, kind) => unique((row?.related || []).filter(edge => edge.kind === kind).map(edge => resolve(edge.id)));
  const parents = row => relatives(row, 'within').filter(eligible);
  const children = row => relatives(row, 'contains').filter(eligible);
  const ancestors = row => {
    const found = [], seen = new Set([row.id]), queue = parents(row).map(entity => ({ entity, depth: 1 }));
    while (queue.length) {
      const entry = queue.shift(), parent = entry.entity;
      if (seen.has(parent.id)) continue;
      seen.add(parent.id);
      found.push(entry);
      queue.push(...parents(parent).map(entity => ({ entity, depth: entry.depth + 1 })));
    }
    return found;
  };
  const expansion = normalizePlaceExpansion(settings.placeExpansion);
  const explicitAdminIds = new Set(options.explicitAdministrativePlaceIds || []);
  const subjects = settings.masterEnabled ? unique(directPlaceIds.map(resolve)).filter(row => eligible(row) || explicitAdminIds.has(row.id)) : [];
  const directIds = new Set(subjects.map(row => row.id)), materialContexts = new Map();
  const placeTextBlockers = new Map();
  const peerPlans = new Map(), selectionCache = options.peerPlaceSelectionCache || {};
  const storyState = options.storyState;
  const timeBand = expansion.timeOfDayWeighting !== false ? storyTimeBand(storyState) : null;
  const adultPlacesMode = ['preset', 'night_open'].includes(settings.adultPlacesMode) ? settings.adultPlacesMode : 'hidden';
  const adultNightWindow = adultPlacesMode === 'night_open' && storyState !== undefined
    ? isNightAdultWindow(storyState)
    : null;
  const secondaryBoosted = adultNightWindow === true ? new Set(ADULT_BOOST_CATEGORIES) : null;
  const policy = options.listPolicy || placeListPolicy(data,settings,options.textOverrides?.records || options.textOverrides,options.personalState || options,storyState);
  const contentIds=expansion.onlyIntroducedOrFavorite ? policy.content() : null;
  const sections=[], reserved=new Set(), omittedCandidates=new Map(), areaLists=new Map();
  const entries = subjects.map(entity => {
    const ancestorsWithDepth = ancestors(entity);
    const protectedIds = new Set([...directIds,...ancestorsWithDepth.map(({entity})=>entity.id)]);
    const hiddenIds=new Set(settings.hiddenPlaceIds || []);
    const up = row => logicalRelatives(row, parents, policy.shell);
    function down(parent) {
      const penetrateSmallBelts = parent === entity && entity.livingAreaRole === 'large' && expansion.members === 'all';
      const direct = children(parent);
      const found = [], queue = [...direct], seen = new Set([parent.id]);
      for (let i=0;i<queue.length;i++) {
        const row=queue[i];
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        const shell = policy.shell(row);
        if (!shell) found.push(row);
        if (shell || !protectedIds.has(row.id) && policy.promote(row)) queue.push(...children(row));
      }
      if (penetrateSmallBelts) for (const area of direct) {
        if (area.livingAreaRole !== 'small' || protectedIds.has(area.id) || isHiddenPlace(area, hiddenIds, data) || placeTextGroupBlockReason(settings, area)) continue;
        for (const child of children(area)) {
          if (!seen.has(child.id) && !policy.shell(child)) { seen.add(child.id); found.push(child); }
        }
      }
      return found;
    }
    const {immediate,venues,areas,regions,outer}=spatialScopes(entity,up);
    const materialParents=unique([...immediate,...immediate.flatMap(up)]);
    for (const row of [...materialParents.slice().reverse(),entity]) materialContexts.set(row.id,{entity:row,attachedOnly:!directIds.has(row.id)});
    const blocker=placeTextGroupBlockReason(settings,entity);
    if (blocker) placeTextBlockers.set(entity.id,blocker);
    const showPlaceText=!blocker;
    if (!showPlaceText || explicitAdminIds.has(entity.id)) {
      for(const [layer,limit] of [['in',expansion.memberLimit],['out',expansion.peerLimit],['p1',expansion.parentPeerLimit],['p2',expansion.grandparentPeerLimit],['outer',expansion.grandparentPeerLimit]]) {
        const info=makeSection(layer,entity,false,limit);
        info.blockers[blocker || 'administrative_focus']=1;
      }
      return {entity,materialParents,showPlaceText,administrativePlace:explicitAdminIds.has(entity.id)};
    }
    const displayParents=unique([...(expansion.parentEnabled?[...venues,...areas]:[]),...(expansion.grandparentEnabled?regions:[]),...(expansion.outerAreaEnabled && expansion.grandparentEnabled?outer:[])]);
    const parentRoles=new Map();
    for (const [group,role] of [[venues,'所在场所'],[areas,'所属片区'],[regions,'上级区域'],[outer,'周边大圈']]) for (const row of group) parentRoles.set(row.id,role);
    for (const row of displayParents) if (!materialContexts.has(row.id)) materialContexts.set(row.id,{entity:row,attachedOnly:!directIds.has(row.id)});
    const parentIntroIds=new Set([...(expansion.parentEnabled && expansion.parentSummary?[...venues,...areas]:[]),
      ...(expansion.grandparentEnabled && expansion.grandparentSummary?regions:[]),
      ...(expansion.outerAreaEnabled && expansion.grandparentEnabled && expansion.grandparentSummary?outer:[])].map(row=>row.id));
    const peerLists=[], peerIntroIds=new Set(), listNames=new Map();
    const nearbyNameKeys=new Set();
    function makeSection(layer,owner,enabled,limit) {
      const info={sourceId:entity.id,sourceName:surfaceNameOf(entity),layer,ownerId:owner.id,ownerName:surfaceNameOf(owner),enabled,limit,
        linkedCount:0,totalCandidateCount:0,filteredByIntroducedOnly:0,categoryQuotaFiltered:0,truncatedByLimit:0,adultFiltered:0,hiddenFiltered:0,
        controlFiltered:0,wrongLevelFiltered:0,alreadyListed:0,eligibleCount:0,blockers:{},disabledControl:null,selectedIds:[],sourcePools:[]};
      sections.push(info);
      return info;
    }
    function drawPool(info,scope,owners,candidates,accept,limit,internalLimit,categoryUse,venueFor,ignoreCategoryQuotas=false) {
      const rows=unique(candidates), eligible=[],reject=reason=>{info.blockers[reason]=(info.blockers[reason] || 0)+1;};
      for(const row of rows) {
        if (protectedIds.has(row.id) || reserved.has(row.id)) {info.alreadyListed++;continue;}
        if (!accept(row)) {info.wrongLevelFiltered++;continue;}
        if (!surfaceNameOf(row)) {info.controlFiltered++;reject('unnamed');continue;}
        if(isHiddenPlace(row,hiddenIds,data)){info.hiddenFiltered++;reject('hidden');continue;}
        const why=placeTextGroupBlockReason(settings,row);
        if(why){info.controlFiltered++;reject(why);continue;}
        eligible.push(row);
      }
      const key=info.layer+':'+entity.id+':'+scope+':'+owners.map(row=>row.id).sort().join('|');
      const displayNames = venueFor ? new Map() : null;
      let choices = venueFor ? policy.contained(eligible,venueFor,displayNames,{
        focus:entity, areaOnly:scope==='area', internalLimit, usedByCategory:categoryUse,
      }) : eligible;
      const nearbyKey = row => listNameKey(listType(row,data),displayNames.get(row.id));
      if (info.layer==='out' && nearbyNameKeys.size) choices=choices.filter(row=>!nearbyNameKeys.has(nearbyKey(row)));
      info.alreadyListed += eligible.length - choices.length;
      const selected=selectContextualPeerPlaces(choices,{settings,totalLimit:limit,internalLimit,usedByCategory:categoryUse,
        boostedCategories:options.boostedPeerCategories, secondaryBoostedCategories:secondaryBoosted, ignoreCategoryQuotas, storyState,
        introducedOnly:expansion.onlyIntroducedOrFavorite, favoritePlaceIds:settings.favoritePlaceIds, data, contentIds,
        cache:selectionCache[key] ||= {}, ...(typeof options.random==='function'?{random:options.random}:{})});
      info.linkedCount+=rows.length;info.totalCandidateCount+=selected.candidateIds.length;
      info.filteredByIntroducedOnly+=selected.unintroducedIds.length;info.adultFiltered+=selected.adultIds.length;
      info.eligibleCount+=selected.candidateIds.length-selected.unintroducedIds.length;
      if (!ignoreCategoryQuotas) {
        info.categoryQuotaFiltered += selected.candidateIds.length - selected.unintroducedIds.length - selected.capacity;
      }
      for (const row of selected.rows) {
        info.selectedIds.push(row.id);reserved.add(row.id);
        if (displayNames) listNames.set(row.id,displayNames.get(row.id));
        if (info.layer==='out') nearbyNameKeys.add(nearbyKey(row));
        if(categoryUse){const category=categoryFor(row);categoryUse.set(category,(categoryUse.get(category) || 0)+1);}
      }
      info.sourcePools.push({kind:scope,ownerIds:owners.map(row=>row.id),candidateCount:rows.length,selectedCount:selected.rows.length});
      info.truncatedByLimit=info.eligibleCount-info.selectedIds.length;
      if(selected.candidateIds.length-selected.unintroducedIds.length>selected.rows.length) {
        if(!omittedCandidates.has(info))omittedCandidates.set(info,new Set());
        const skipped=omittedCandidates.get(info);
        for (const group of selected.groups) for (const id of group.candidateIds) if(!reserved.has(id))skipped.add(id);
      }
      peerPlans.set(key,{parentId:key,...selected});
      return selected.rows;
    }
    const all=()=>true, physical=row=>!isAreaBoundary(row);
    const memberSection=makeSection('in',entity,expandInternalPlaces(entity,expansion),expansion.memberLimit);
    if(!memberSection.enabled && expansion.members!=='all'){
      memberSection.disabledControl='members';
      memberSection.disabledValue=expansion.members;
    }
    memberSection.directChildCount=(entity.related || []).filter(edge=>edge.kind==='contains').length;
    const members=memberSection.enabled && memberSection.limit ? drawPool(memberSection,'members',[entity],down(entity),all,memberSection.limit,
      expansion.memberPerCategory,undefined,()=>entity) : [];
    const nearbySection=makeSection('out',entity,nearbyPlacesEnabled(entity,expansion),expansion.peerLimit);
    if(!nearbySection.enabled)nearbySection.disabledControl=expansion.peers?'containerPeers':'peers';
    const neighbors=[], neighborOwners=new Map();
    if(nearbySection.enabled && nearbySection.limit) {
      const used=new Map(), nearRows=unique(venues.flatMap(venue => {
        const rows=down(venue);
        for (const row of rows) if (!neighborOwners.has(row.id)) neighborOwners.set(row.id,venue);
        return rows;
      })), nearIds=new Set(nearRows.map(row=>row.id));
      if(venues.length)neighbors.push(...drawPool(nearbySection,'building',venues,nearRows,physical,nearbySection.limit,undefined,used,row=>neighborOwners.get(row.id)));
      if(neighbors.length<nearbySection.limit && areas.length) {
        const fallback=unique(areas.flatMap(down)).filter(row=>!nearIds.has(row.id));
        neighbors.push(...drawPool(nearbySection,'area',areas,fallback,physical,nearbySection.limit-neighbors.length,undefined,used,()=>entity));
      }
      if(!venues.length && !areas.length && regions.length)
        neighbors.push(...drawPool(nearbySection,'area',regions,regions.flatMap(down),physical,nearbySection.limit,undefined,used,()=>entity));
    }
    const nearbyIntroIds=new Set(neighbors.filter(row=>placeIntroduction(row,data).trim()).slice(0,expansion.peerSummaries).map(row=>row.id));
    function areaPeers(layer,owners,controls,limit,summaries) {
      const disabledControl=controls.find(key=>!expansion[key]) || null;
      const used=new Map();
      let remaining=limit,remainingSummaries=summaries;
      for(const parent of owners.length?owners:[entity]) {
        const info=makeSection(layer,parent,!disabledControl,limit);
        info.disabledControl=disabledControl;
        if(disabledControl || !limit || !owners.length)continue;
        const ownerBlock=placeTextGroupBlockReason(settings,parent) || (isHiddenPlace(parent,hiddenIds,data)?'hidden':null);
        if(ownerBlock){info.blockers[ownerBlock]=1;continue;}
        const enclosing=up(parent);
        const candidates=enclosing.length ? enclosing.flatMap(row=>logicalRelatives(row,children,policy.shell)) :
          parent.livingAreaRole==='large' && parent.adminNodeId ? (options.topAreasByAdmin?.get(parent.adminNodeId) || Object.values(rows).filter(row=>row.adminNodeId===parent.adminNodeId && row.livingAreaRole==='large')) : [];
        const same=row=>isAreaBoundary(row) && (parent.livingAreaRole?row.livingAreaRole===parent.livingAreaRole:row.kind===parent.kind);
        // Multiple focal places can contribute to the same named area's single displayed list.
        const listKey=layer+':'+parent.id;
        const shared=areaLists.get(listKey) || {count:0,intros:0,categories:new Map()};
        const spent=new Map(used);
        for(const [id,count] of shared.categories)spent.set(id,Math.max(spent.get(id)||0,count));
        const peers=drawPool(info,layer,enclosing,candidates,same,Math.min(remaining,limit-shared.count),undefined,spent,undefined,true);
        for (const row of peers) {
          const id=categoryFor(row);
          used.set(id,(used.get(id)||0)+1);
          shared.categories.set(id,(shared.categories.get(id)||0)+1);
        }
        shared.count+=peers.length;
        remaining-=peers.length;
        const intros=peers.filter(row=>placeIntroduction(row,data).trim()).slice(0,Math.min(remainingSummaries,summaries-shared.intros));
        shared.intros+=intros.length;
        areaLists.set(listKey,shared);
        remainingSummaries-=intros.length;
        for (const row of intros) peerIntroIds.add(row.id);
        if(peers.length)peerLists.push({parent,peers,info});
      }
    }
    areaPeers('p1',areas,['parentEnabled','parentPeersEnabled'],expansion.parentPeerLimit,expansion.parentPeerSummaries);
    areaPeers('p2',regions,['grandparentEnabled','grandparentPeersEnabled'],expansion.grandparentPeerLimit,expansion.grandparentPeerSummaries);
    areaPeers('outer',outer,['outerAreaEnabled','grandparentEnabled','grandparentPeersEnabled'],expansion.grandparentPeerLimit,expansion.grandparentPeerSummaries);
    const physicalParents=ancestorsWithDepth.map(item=>item.entity);
    const addressParents=policy.addressChain(entity);
    return { entity, memberSection, members, nearbySection, neighbors, listNames, nearbyIntroIds, peerLists, peerIntroIds, parentIntroIds, displayParents, parentRoles,
      ancestors:physicalParents.filter(row=>!policy.shell(row)), addressParents, materialParents, showPlaceText };
  });
  return { entries, directIds, expansion, sections, omittedCandidates, adultPlacesMode, adultNightWindow, timeBand, placeTextBlockers, placeTextSettings: {
    masterEnabled: settings.masterEnabled, layers: settings.layers, namedPlaceBodiesEnabled: settings.namedPlaceBodiesEnabled,
    groups: settings.groups, placeSwitches: settings.placeSwitches,
  }, hiddenPlaceIds: normalizeHiddenPlaceIds(settings.hiddenPlaceIds), materialContexts: [...materialContexts.values()],
    peerSelections: [...peerPlans.values()].map(({ parentId, groups }) => ({ parentId, groups })) };
}

// LJ-R23-P3: choose a single owner for each package before arranging subjects and their surroundings.
// HD-FOCUS-PATH · 地区目录的大区和行政层接在真实空间归属之前。同名的不同层按编号分别保留。
export function promptPlacePath(data, row, ancestors, hidden = []) {
  if (!row) return '';
  const {adminNodes={}, navigationRegions=[]} = data.canonicalPlaceContexts || {};
  const visible = node => !isHiddenPlace(node, hidden, data);
  const chain = (ancestors || placeListPolicy(data,{}).addressChain(row)).filter(visible).slice().reverse();
  const owner = [row,...chain.slice().reverse()].find(r=>r.adminNodeId || r.adminPath?.length || r.adminNodes?.length) || row;
  const local = new Map((owner.adminNodes || []).map(node=>[node.id,node]));
  const lookup = id => adminNodes[id] || local.get(id);
  const nodes = [], seen = new Set();
  let node = lookup(row.id) || lookup(owner.adminNodeId || administrativeId(owner.adminPath?.at(-1))) || owner.adminNodes?.at(-1);
  while (node && !seen.has(node.id)) {
    seen.add(node.id);
    if (node.kind==='country' && !boardContainerLevel(node.typeId)) break;
    nodes.unshift(node);
    node = lookup(node.parentId || administrativeId(node.adminPath?.at(-1)));
  }
  const group = nodes.length && !boardContainerLevel(nodes[0].typeId) &&
    navigationRegions.find(group=>group.regionCodes?.includes(nodes[0].regionCode || owner.regionCode));
  if (group) nodes.unshift(group);
  const names = [];
  seen.clear();
  seen.add(row.id);
  for (const area of nodes) {
    if (seen.has(area.id) || !visible(area)) continue;
    seen.add(area.id);
    const name = area.name || area.label, type = boardContainerLabel(area);
    if (name) names.push(type && type!==name ? name+'（'+type+'）' : name);
  }
  for (const [i,place] of chain.entries()) {
    if (seen.has(place.id)) continue;
    seen.add(place.id);
    names.push(matchingFloorLevel(namedFloorParts(place),chain[i-1],chain[i-2]) || surfaceNameOf(place));
  }
  const floor=surfaceNameOf({name:String(row.floorLabel ?? row.floor ?? '')});
  const folded=value=>String(value || '').normalize('NFKC').toLowerCase();
  if (floor && ![...names,row.name].some(name=>folded(name).includes(folded(floor)))) names.push(floor);
  return names.filter(Boolean).join(' › ');
}

export function renderLivingAreaExpansion(data, plan, packages, materialResult, convert) {
  const hidden = new Set(plan.hiddenPlaceIds || []);
  const visible = row => row && !isHiddenPlace(row, hidden, data);
  const textVisible = row => visible(row) && !placeTextGroupBlockReason(plan.placeTextSettings, row);
  const library = data.materialLibrary;
  const selections = new Map();
  for (const row of materialResult.diagnostics.selected || []) {
    if (!selections.has(row.packageId)) selections.set(row.packageId, []);
    selections.get(row.packageId).push(row);
  }
  const blocks = new Map(), emittedIds = new Set(), placedIds = new Set(), duplicateIds = new Set(), placedMaterials = [], emittedPlaces = [];
  function block(row) {
    if (!blocks.has(row.id)) blocks.set(row.id, {row, own:[], attachments:[], types:new Map(), lists:new Map(), intro:'', context:'', show:false});
    return blocks.get(row.id);
  }
  for (const {entity, climateOnly} of plan.materialContexts) if (!climateOnly) block(entity);
  const directAncestorIds = new Set(plan.entries.flatMap(entry => (entry.ancestors || []).filter(row => plan.directIds.has(row.id)).map(row => row.id)));
  for (const item of packages) {
    if (!String(item.body || '').trim() || emittedIds.has(item.id)) continue;
    const hits = selections.get(item.id) || [];
    let owner, type = false;
    if (item.materialFragmentId) {
      // LJ-R67-OWNERSHIP: a direct manual link owns the text even when the same passage qualified automatically.
      const bound = hits.filter(hit => hit.attached && blocks.has(hit.entityId));
      const manual = bound.filter(hit => !hit.typeReference && plan.directIds.has(hit.entityId));
      if (new Set(bound.map(hit => hit.entityId)).size > 1) duplicateIds.add(item.id);
      const choices = manual.length ? manual : hits.some(hit => hit.regional) ? [] : bound;
      const hit = choices.find(hit => plan.directIds.has(hit.entityId) && !directAncestorIds.has(hit.entityId)) || choices[0];
      if (hit) { owner = blocks.get(hit.entityId); type = hit.typeReference; }
    } else if (item.placeId) {
      owner = blocks.get(canonicalPlaceContext(item.placeId, data)?.id || item.placeId);
      if (owner && !plan.directIds.has(owner.row.id)) owner = null;
    }
    if (!owner) {
      if (hits.some(hit => hit.regional || hit.keyword || hit.calendar) || (!item.placeId && !item.materialFragmentId)) emittedIds.add(item.id);
      continue;
    }
    emittedIds.add(item.id); placedIds.add(item.id);
    if (item.materialFragmentId || item.placeExclusive) {
      const referenceCategoryId = type ? (isLivingBeltReference(owner.row,data) ? '' : item.categoryId) : undefined;
      if (item.materialFragmentId) placedMaterials.push({packageId:item.id, entityId:owner.row.id, referenceCategoryId});
      addPlaceMaterial(owner,item,referenceCategoryId);
    } else if (!item.materialAnchor) owner.own.push(item);
  }
  const direct = new Set(), nearby = new Set(), listed = new Set();
  const outputSections = new Map((plan.sections || []).map(info => [info, {...info, outputIds:[], introductionIds:[]}]));
  const displayedLists = new Map();
  const outputContexts = [];
  let directHeading=0;
  function addList(target, label, rows, introIds, info, names) {
    if(!rows?.length)return;
    if (!target.lists.has(label)) target.lists.set(label, {rows:[],omitted:false});
    const list=target.lists.get(label);
    const before=list.rows.length;
    for (const row of rows) {
      if (listed.has(row.id) || !textVisible(row) || !surfaceNameOf(row)) continue;
      listed.add(row.id);
      const intro = introIds.has(row.id) && placeIntroduction(row, data).trim();
      // LJ-PILOT-BRANCH-NAMES · 先按同签短名去重并分配名额，开关只控制入选后的名单用名。
      const name = plan.expansion.compactBranchNames === false ? surfaceNameOf(row) : names?.get(row.id) || surfaceNameOf(row);
      list.rows.push({row, intro, name});
      if (info) {
        const section = outputSections.get(info);
        section.outputIds.push(row.id);
        if (intro) section.introductionIds.push(row.id);
      }
    }
    if (list.rows.length>before && info) displayedLists.set(info.layer+':'+info.ownerId,list);
  }
  const hasText = target => target.own.length || target.attachments.length || target.types.size;
  for (const entry of plan.entries) {
    const {entity} = entry, target = block(entity);
    if (directAncestorIds.has(entity.id)) nearby.add(target);
    else direct.add(target);
    if (!entry.showPlaceText || entry.administrativePlace) {
      target.context=[promptPlacePath(data,entity,entry.addressParents,hidden),boardContainerLabel(entity)].filter(Boolean).join(' › ');
      target.show ||= Boolean(hasText(target));
      for (const parent of entry.materialParents) {
        const entryBlock = block(parent);
        if (hasText(entryBlock) && !plan.directIds.has(parent.id)) nearby.add(entryBlock);
      }
      continue;
    }
    target.show = true;
    if (!directAncestorIds.has(entity.id)) target.context = promptPlacePath(data,entity,entry.addressParents,hidden);
    const summary = plan.expansion.currentSummary;
    target.intro = (summary === 'always' || summary === 'withoutBody' && !target.own.length) && textVisible(entity) ? placeIntroduction(entity, data).trim() : '';
    for (const parent of [...entry.displayParents, ...entry.materialParents]) {
      const other = block(parent);
      if (plan.directIds.has(parent.id) && !directAncestorIds.has(parent.id)) continue;
      if (entry.displayParents.includes(parent) && textVisible(parent)) {
        other.show = true;
        if (entry.parentIntroIds.has(parent.id)) other.intro = placeIntroduction(parent, data).trim();
      }
      if (!other.show && !hasText(other)) continue;
      other.context ||= entry.parentRoles.get(parent.id) || '';
      nearby.add(other);
    }
    for (const {parent, peers,info} of entry.peerLists) {
      if(!textVisible(parent))continue;
      const group=block(parent);
      const label = info.layer==='outer'?'附近大圈':info.layer==='p2'?'附近区域':'附近片区';
      addList(group, label, peers, entry.peerIntroIds,info);
    }
    const intros = new Set(entry.members.filter(row => placeIntroduction(row, data).trim()).slice(0, plan.expansion.memberSummaries).map(row => row.id));
    addList(target, '下辖地点', entry.members, intros,entry.memberSection,entry.listNames);
    addList(target, '附近场所', entry.neighbors,entry.nearbyIntroIds,entry.nearbySection,entry.listNames);
  }
  // LJ-R30-SHARED-LISTS: later focal places can display a candidate that previously exceeded a quota.
  for(const [info,candidates] of plan.omittedCandidates ?? []) {
    const output=outputSections.get(info);
    output.truncatedByLimit=0;
    for(const id of candidates) {
      if(listed.has(id))output.alreadyListed++;
      else output.truncatedByLimit++;
    }
  }
  // LJ-R23-P4: retain the introduction quota, then group the remaining names by their recorded use.
  function renderList(label, rows, previewGroups, prose = text=>text) {
    if (!rows.length) return '';
    const isAreaPeerList = label === '附近片区' || label === '附近区域' || label === '附近大圈';
    // LJ-AREA-NAMES · 同级街区按表面名列出，介绍名额不会让地名变成归纳签。
    const bullet = isAreaPeerList ? '  - ' : '- ';
    const lines = [], byType = new Map(), unintroducedAreas = [];
    for (const {row, intro, name} of rows) {
      if (intro) lines.push(bullet + name + '：' + prose(flattenPromptProse(intro)).replace(/[。．]+$/u,'').replace(/\n/g,'\n'+' '.repeat(bullet.length)));
      else if (isAreaPeerList) unintroducedAreas.push(name);
      else if (isAreaBoundary(row) || isLivingBeltReference(row,data)) lines.push(bullet + name);
      else {
        const type = listType(row,data);
        if (!byType.has(type)) byType.set(type, new Set());
        byType.get(type).add(name);
      }
    }
    const concrete = [];
    for (const [type,names] of byType) concrete.push(prose(type) + '：' + [...names].join('、'));
    if (concrete.length) {
      const line = bullet + concrete.join('；');
      lines.push(line);
      if (previewGroups) previewGroups.set(label, {line, groups:[...byType].map(([tag,names]) => [tag,[...names]])});
    }
    if (unintroducedAreas.length) {
      if (!lines.length) return '- ' + prose(label) + '：' + unintroducedAreas.join('、');
      lines.push('  - ' + unintroducedAreas.join('、'));
    }
    const heading = isAreaPeerList ? '- ' + prose(label) + '：\n' : '#### ' + prose(label) + '\n\n';
    return heading + lines.join('\n');
  }
  function render(target, requireContent = false) {
    if (!target.show && !hasText(target)) return '';
    const {row} = target, name = surfaceNameOf(row), parts = [];
    if (target.intro) parts.push(flattenPromptProse(target.intro));
    for (const item of target.own) {
      const body = flattenPromptProse(item.body), heading = '【' + name + '】\n';
      parts.push(body.startsWith(heading) ? body.slice(heading.length) : body);
    }
    parts.push(renderPlaceMaterials(target,library).join('\n'));
    if (target.own.length) {
      for (const items of target.types.values()) for (const item of items) {
        placedIds.delete(item.id);
        emittedIds.delete(item.id);
      }
    }
    const previewGroups = plan.directIds.has(row.id) ? new Map() : null;
    const lists = [...target.lists].map(([label, list]) => renderList(label, list.rows, previewGroups)).filter(Boolean);
    // LJ-R24-NEARBY: place hierarchy is already carried by the direct point's breadcrumb.
    if (requireContent && !lists.length && !parts.some(part => part.trim())) return null;
    if (visible(row) && name) {
      const context = {id:row.id, name, role:target.context, isFocus:plan.directIds.has(row.id),
        hasBody:Boolean(target.own.length),hasIntroduction:Boolean(target.intro),lists:[...target.lists]
          .filter(([,list])=>list.rows.length).map(([label,list])=>({label,count:list.rows.length}))};
      // LJ-PILOT-PREVIEW-GROUPS · 速览复用这一次的真实归组，不靠标点猜店名，也不把副份名单写进诊断存档。
      if (!requireContent) context.directHeading=directHeading++;
      if (previewGroups?.size) Object.defineProperty(context,'previewGroups',{value:previewGroups});
      outputContexts.push(context);
    }
    if (plan.directIds.has(row.id) && name && textVisible(row)) {
      emittedPlaces.push({placeId:row.id,displayName:name,hasBody:Boolean(target.own.length),hasIntroduction:Boolean(target.intro),hasReferences:Boolean(lists.length)});
    }
    const title = visible(row) ? name : '';
    const composePlace = (role, text, groups) => promptObject(title, role,
      [[...text,...groups].filter(Boolean).join(requireContent ? '\n' : '\n\n')]);
    const raw = composePlace(target.context, parts, lists);
    if (!convert) return {raw};
    // LJ-SURFACE-SCRIPT · 速览保留原文。送出时只转换说明、归纳签和正文，不拆写选定的地点名与定位链。
    const role = plan.directIds.has(row.id) ? target.context : convert(target.context);
    const printedLists = [...target.lists].map(([label,list])=>renderList(label,list.rows,null,convert));
    return {raw, output:composePlace(role,parts.map(convert),printedLists)};
  }
  const directBlocks = [...direct].map(row => render(row)).filter(Boolean);
  const nearbyBlocks = [...nearby].filter(row => !direct.has(row)).map(row => render(row, true)).filter(Boolean);
  const compose = key => ({
    directText: directBlocks.map(block=>block[key]).filter(Boolean).join('\n\n'),
    nearbyText: nearbyBlocks.map(block=>block[key]).filter(Boolean).join('\n\n'),
  });
  const {directText,nearbyText} = compose('raw');
  for(const section of outputSections.values()) {
    section.outputCount=section.outputIds.length;
    section.hiddenReason=section.outputCount ? null : !section.enabled?(Object.keys(section.blockers).length?'blocked':section.disabledControl?'disabled':'no_candidates'):!section.limit?'zero_limit':
      section.eligibleCount && (section.selectedIds.length || !section.truncatedByLimit && section.alreadyListed)?'deduplicated':!section.linkedCount && Object.keys(section.blockers).length?'blocked':
      !section.linkedCount?'no_candidates':section.eligibleCount>0 && section.truncatedByLimit>0?'quota_exhausted':
      !section.totalCandidateCount && section.alreadyListed===section.linkedCount?'deduplicated':'all_filtered';
  }
  return {text:[nearbyText,directText].filter(Boolean).join('\n\n'), directText, nearbyText, ...(convert ? {prompt:compose('output')} : {}), placedPackageIds:[...placedIds], emittedPackageIds:[...emittedIds],
    duplicatePackageIds:[...duplicateIds], placedMaterials:placedMaterials.filter(row => placedIds.has(row.packageId)), emittedPlaces,
    sections:[...outputSections.values()], outputContexts};
}
