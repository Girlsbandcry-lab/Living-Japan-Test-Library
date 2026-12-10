import { assistantStoryText, readStoryFloor } from './chat-story-floor.js';
import { educationAndWorkAnchors } from './cast-character-reader.js';
import { subApiWorldbookEntries } from './sub-api-worldbook-sources.js';
import { buildStandardAnchorPath, cleanName, isAdminDirectoryNode } from './cast-anchor-spatial-catalog.js';
import { parseLatestCastFromText, resolveCastPlacePath } from './cast-tag-parser.js';
import { castNarrative } from './cast-offstage-schedule.js';
import { registeredAliasesOf } from './place-surface-names.js';
import { splitHierarchySegments } from './cast-place-path.js';
import { foldSmartKey } from './smart-name-folding.js';

const keyOf = value => foldSmartKey(String(value || ''), {compactSpaces:true});
const placeNames = entity => [cleanName(entity), ...registeredAliasesOf(entity)].filter(Boolean).map(keyOf);

function recentCastHistory(chat, floorIndex) {
  const excerpts = [], trail = [];
  let summary = '', assistants = 0;
  for (let i = floorIndex - 1; i >= 0; i--) {
    const row = chat[i];
    const floor = readStoryFloor(row);
    if (!floor) continue;
    const assistant = floor.role === 'assistant';
    if (!summary && typeof row.extra?.memory === 'string') summary = row.extra.memory;
    if (assistant) assistants++;
    const raw = floor.text;
    if (assistants && assistants <= 3 && excerpts.length < 6) {
      const text = castNarrative(assistant ? assistantStoryText(raw) : raw);
      if (text) excerpts.unshift(`楼${i} ${assistant ? '正文' : '玩家'}：${text.length <= 500 ? text : text.slice(0,225) + ' … ' + text.slice(-270)}`);
    }
    if (assistant && trail.length < 6) {
      const rows = parseLatestCastFromText(raw);
      if (rows.length) trail.unshift(`楼${i}：` + rows.map(r => [r.name,r.rawPlace,r.status].filter(Boolean).join('｜')).join('；'));
    }
    if (summary && assistants > 3 && trail.length === 6) break;
  }
  return {
    story_progress:summary && '【酒馆已存剧情摘要】\n'+summary,
    story_excerpt:excerpts.length ? excerpts.join('\n') : '',
    cast_trail:trail.length ? trail.join('\n') : '',
  };
}

async function neighborhood(entity, catalog) {
  const list = new Map();
  const add = row => {
    if (row?.id && row.id !== entity.id && !isAdminDirectoryNode(row) && !row.technicalShell && cleanName(row)) list.set(row.id,row);
  };
  const parentId = entity.parentId || entity.related?.find(edge => edge.kind === 'within')?.id || await catalog.browseParent?.(entity);
  const parent = parentId && (catalog.get?.(parentId) || await catalog.resolve?.(parentId));
  if (parent && !isAdminDirectoryNode(parent) && parent.livingAreaRole !== 'large') {
    add(parent);
    for (const row of await catalog.browseChildren?.(parent.id,{limit:12}) || []) add(row);
  }
  if (entity.livingAreaRole === 'small' || entity.kind === 'facility') {
    for (const row of await catalog.browseChildren?.(entity.id,{limit:12}) || []) add(row);
  }
  if (list.size < 5) for (const row of await catalog.related?.(entity,{limit:8,radiusMeters:800}) || []) {
    if (row.relationKind === 'nearby' || row.relationKind === 'same_parent' || row.relationKind === 'contains' ||
        (Number.isFinite(row.distanceMeters) && row.distanceMeters <= 800)) add(row);
  }
  return [...list.values()].slice(0,5);
}

async function characterCircles(characters, anchors, catalog, data, signal, known) {
  if (!catalog) return [];
  const groups = new Map(), byPath = new Map(), byPlace = new Map();
  const person = name => {
    if (!groups.has(name)) groups.set(name,[]);
    return groups.get(name);
  };
  for (const record of anchors || []) {
    const {school,work} = educationAndWorkAnchors(record);
    for (const slot of [record.home,school,work,...(record.hangouts || [])]) {
      if (slot?.path) person(record.name).push({path:slot.path,id:slot.placeId || slot.id});
    }
  }
  for (const record of characters || []) if (record.placeEntity?.id) person(record.name).push({entity:record.placeEntity});
  const lines = [];
  for (const [name,locations] of groups) {
    const samples = new Set();
    for (const slot of locations) {
      if (signal?.aborted) return [];
      let entity = slot.entity || (slot.id && (catalog.get?.(slot.id) || await catalog.resolve?.(slot.id)));
      if (!entity && slot.path) {
        if (!byPath.has(slot.path)) byPath.set(slot.path,(await resolveCastPlacePath(slot.path,{catalog})).placeEntity);
        entity = byPath.get(slot.path);
      }
      if (!entity?.id) continue;
      if (!byPlace.has(entity.id)) {
        const homePath = await buildStandardAnchorPath(entity,{catalog,data});
        if (homePath) known.set(keyOf(homePath),homePath);
        const nearby = await neighborhood(entity,catalog);
        const paths = await Promise.all(nearby.map(row => buildStandardAnchorPath(row,{catalog,data})));
        for (const path of paths.filter(Boolean)) known.set(keyOf(path),path);
        byPlace.set(entity.id, paths.filter(Boolean));
      }
      for (const path of byPlace.get(entity.id).slice(0,3)) samples.add(path);
    }
    if (samples.size) lines.push(name + '：' + [...samples].slice(0,9).join('；'));
  }
  return lines;
}

export async function postReplyMaterials({chat, floorIndex, worldContext = {}, castState, anchors, catalog, data, signal}) {
  const slots = recentCastHistory(chat,floorIndex);
  const known = new Map();
  slots.story_progress = [slots.story_progress,
    worldContext.progressionInput && '【本轮推进输入】\n'+worldContext.progressionInput,
    worldContext.databaseSummary && '【本轮数据库推进结果】\n'+worldContext.databaseSummary].filter(Boolean).join('\n\n');
  slots.world_lore = subApiWorldbookEntries(worldContext.activatedLore)
    .filter(row=>typeof row.content === 'string' && row.content.trim() && row.content !== worldContext.databaseSummary)
    .map(row=>'【本轮已激活并渲染的世界书：'+row.world+' · UID '+row.uid+(row.title ? ' · '+row.title : '')+'】\n'+row.content).join('\n\n');
  const target = worldContext.targetedStatus;
  if (target?.name) slots.character_profiles = '【发信前已定向核实的人物状态】\n'+[target.name,target.location,target.status].filter(Boolean).join('｜');
  const circles = await characterCircles(castState.characters,anchors,catalog,data,signal,known);
  if (circles.length) slots.spatial_catalog = '【按人物关联的生活圈真实街区与店铺】\n'+circles.join('\n');
  return {slots,known};
}

async function verifiedPlace(rawPath, {catalog, data, known}) {
  const parts = splitHierarchySegments(rawPath);
  for (let i=parts.length-1; i>=0; i--) {
    const path=parts.slice(0,i+1).join('·'), cached=known.get(keyOf(path));
    if (cached) return {path:cached, leaf:i===parts.length-1};
    if (!catalog?.search) continue;
    const leafKey=keyOf(parts[i]);
    const hits=(await catalog.search(parts[i],{limit:24,exactFirst:true}) || [])
      .filter(e=>e?.id && !e.isNavigation && !e.technicalShell && placeNames(e).includes(leafKey));
    let match=hits.length===1 ? hits[0] : null;
    if (hits.length>1 && i>0) {
      const located=await resolveCastPlacePath(path,{catalog});
      match=hits.find(e=>e.id===located.placeEntity?.id);
    }
    if (!match) continue;
    const verified=await buildStandardAnchorPath(match,{catalog,data});
    if (verified) {
      known.set(keyOf(path),verified);
      return {path:verified,leaf:i===parts.length-1};
    }
  }
  return null;
}

export async function verifyPostReplyPositions(rows, {catalog,data,known,previousRows,anchors,signal}) {
  const result=[];
  for (const row of rows) {
    if (signal.aborted) break;
    if (row.isPresent || row.isUnknown) {result.push(row);continue;}
    const found=await verifiedPlace(row.placePath || row.rawPlace,{catalog,data,known});
    let path=found?.path, present=false;
    if (!path) {
      const person=anchors?.find(a=>a.name===row.name || a.aliases?.includes(row.name));
      const prior=previousRows.find(r=>r.name===row.name || person?.name===r.name || person?.aliases?.includes(r.name));
      if (prior?.isPresent) {path='在场';present=true;}
      else if (prior && !prior.isUnknown) path=(await verifiedPlace(prior.placePath || prior.rawPlace || prior.rawPath,{catalog,data,known}))?.path;
    }
    result.push({...row,rawPlace:path || '位置未明',placePath:path || '位置未明',isPresent:present,isUnknown:!path,
      subSpace:'',remark:'',status:found?.leaf ? row.status : ''});
  }
  return result;
}
