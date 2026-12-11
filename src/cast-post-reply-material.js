import { readStoryFloor, semanticFloorText } from './chat-story-floor.js';
import { ANCHOR_ENTRY_COMMENT, educationAndWorkAnchors } from './cast-character-reader.js';
import { subApiWorldbookEntries } from './sub-api-worldbook-sources.js';
import { buildStandardAnchorPath, cleanName, isAdminDirectoryNode } from './cast-anchor-spatial-catalog.js';
import { parseLatestCastFromText, resolveCastPlacePath } from './cast-tag-parser.js';
import { CAST_TAG_INTERNAL_NOTE, extractCastBlocks, parseCastLines } from './cast-tag-parser.js';
import {maskTimeLocChapters,structuredSceneFields} from './structured-scene-fields.js';
import {activeCastText,reunionText,selectCastForUpdate} from './cast-life-continuity.js';
import { castNarrative, LOCAL_CAST_NOTE, collectCastEvents } from './cast-offstage-schedule.js';
import { registeredAliasesOf } from './place-surface-names.js';
import { splitHierarchySegments } from './cast-place-path.js';
import { foldSmartKey } from './smart-name-folding.js';
import { isLivingBeltReference, placeIntroduction, placeReferenceType } from './place-metadata.js';

const keyOf = value => foldSmartKey(String(value || ''), {compactSpaces:true});
const placeNames = entity => [cleanName(entity), ...registeredAliasesOf(entity)].filter(Boolean).map(keyOf);

function declaredScene(text) {
  const card = [...maskTimeLocChapters(semanticFloorText(text)).matchAll(/<time_loc\b[^>]*>([\s\S]*?)<\/time_loc\s*>/giu)].at(-1)?.[1];
  return Object.fromEntries(structuredSceneFields(card).filter(f=>['time','location','weather'].includes(f.kind)).map(f=>[f.kind,f.value]));
}

function recentFloors(chat,index,readRowsAt,isTimelineFloor,settings) {
  const floors = [];
  for (let i=index-1; i>=0 && floors.length<6; i--) {
    const floor = readStoryFloor(chat[i]);
    if (floor?.role !== 'assistant' || isTimelineFloor?.(i) === false) continue;
    const text = semanticFloorText(floor.text,settings,{keepCast:true});
    if (!castNarrative(text)) continue;
    const saved = readRowsAt?.(i);
    floors.unshift({index:i,scene:declaredScene(text),local:text.includes(LOCAL_CAST_NOTE),
      rows:saved?.length ? saved : parseLatestCastFromText(text)});
  }
  return floors;
}

function trailText(history,selection) {
  const canonical = new Map();
  for (const p of selection.people) for (const n of [p.name,...p.aliases]) canonical.set(keyOf(n),p.name);
  const byName = new Map();
  const changed = (list,value) => { if (value && value !== list.at(-1)) list.push(value); };
  for (const floor of history) for (const r of floor.rows) {
    const name = canonical.get(keyOf(r.name)) || r.name;
    if (!byName.has(name)) byName.set(name,{places:[],states:[]});
    const trail = byName.get(name);
    changed(trail.places,r.isPresent ? floor.scene.location || r.lastSeenPlace || '同场' : r.placePath || r.rawPlace);
    changed(trail.states,r.status);
  }
  const names = [...new Set([...selection.active,...byName.keys()])];
  let text = '';
  for (const name of names) {
    const trail=byName.get(name);
    if (!trail) continue;
    const line = [trail.places.length && '位置 '+trail.places.join('→'),trail.states.length && '状态 '+trail.states.join('→')].filter(Boolean).join('；');
    if (!line) continue;
    const row=name+'：'+line;
    if (text.length+row.length+1 > 1200) {
      if (!text) text=row.slice(0,1199)+'…';
      continue;
    }
    text+=(text?'\n':'')+row;
  }
  return text;
}

const privateCue = /心(?:里|底|中)(?:想|默|清楚|明白|盘算|暗|一|却|浮|念|打算|惦记)|心想|思忖|思绪|脑海|心声|内心|心事|腹诽|暗想|暗忖|忖度|默念|暗自|独处|独自一人|独自(?:在|藏|锁|待)|一个人(?:待在|躲在|关在|独处)|独白|背着众人|没(?:有)?告诉(?:别人|旁人|任何人)|瞒着|四下无人|无人(?:在场|看见|知晓|听见)|没有(?:别)?人(?:看见|听见)|自言自语|只在脑海|不曾说出口/u;
const remoteCue = /来电|接通|拨通|消息|短信|通话|语音|邮件|发讯|通讯器/u;
const quotes = /“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"/gu;

function sceneSentences(replyText) {
  // Keep punctuation inside reported speech so a quote cannot become an independent witnessed event.
  return castNarrative(replyText).match(/(?:“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"|[^。！？!?\n])+[。！？!?]?/gu)?.map(s=>s.trim()).filter(Boolean) || [];
}

function perspectiveOf(sentences) {
  const visible = [];
  const solitary = /独处|独自一人|独自(?:在|待)|一个人(?:待在|关在|躲在)|四下无人|无人(?:在场|看见)|没有(?:别)?人看见/u;
  const witness = /众人(?:面前|眼前|围坐)|当着.{1,12}的面|(?:走进房间|推门进来|敲门进来|推门而入|走到她身边|走到他身边)|(?:回到|走进)(?:人群|教室|会场|大厅)/u;
  const disclosure = /开口(?:说|道)|大声(?:说|喊)|对.{0,10}(?:说|喊)|发(?:来|出|给|去|送|了).{0,12}(?:消息|短信|邮件)|按下发送|接(?:通|听).{0,8}(?:电话|来电)/u;
  let privateCount = 0, alone = false;
  for (const sentence of sentences) {
    if (!alone && !privateCue.test(sentence.replace(quotes,''))) {
      visible.push(sentence);
      continue;
    }
    const clauses = sentence.match(/(?:“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"|[^，,；;])+[，,；;]?/gu) || [];
    let hidden = alone;
    for (const clause of clauses) {
      const description = clause.replace(quotes,'');
      if (solitary.test(description)) alone = true;
      const seenAgain = witness.test(description) && !/想|没|未|或许|仿佛|好像|如果|梦见/u.test(description);
      if (seenAgain) {alone = false;hidden = false;}
      if (privateCue.test(description)) hidden = true;
      const disclosed = disclosure.test(description) && !privateCue.test(description) && !/打算|想要|没(?:有)?发|尚未|犹豫|草稿/u.test(description);
      if (disclosed || !hidden) visible.push(clause);
      else privateCount++;
    }
  }
  return {visible,privateCount};
}

function sceneEvidence({visible,privateCount},selection) {
  const publicLines=[];
  for (const sentence of visible) {
    const description = sentence.replace(quotes,'');
    if (remoteCue.test(description)) {
      const events=collectCastEvents(description,selection.people);
      const contacted=[...events].filter(([,kinds])=>kinds.has('contact')).map(([name])=>name);
      publicLines.push(contacted.length ? '通联（仅当事人：'+contacted.join('、')+'）：'+sentence :
        '现场提及通讯（仅凭此句不能断定他人收悉）：'+sentence);
    } else publicLines.push('限实际在场者所见所闻：'+sentence);
  }
  return {publicScene:publicLines.join('\n'),
    privateScene:privateCount ? '本楼有独处、内心或未被旁人目击的内容，已省略。场外角色不能据此行动。' : ''};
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
      if (slot?.path) person(record.name).push({path:slot.path,id:slot.entityId || slot.placeId || slot.id});
    }
  }
  for (const record of characters || []) if (record.placeEntity?.id) person(record.name).push({entity:record.placeEntity});
  const lines = [];
  for (const [name,locations] of groups) {
    const samples = new Map();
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
        const references = await Promise.all(nearby.map(async row => {
          const path = await buildStandardAnchorPath(row,{catalog,data});
          if (!path) return null;
          known.set(keyOf(path),path);
          if (isLivingBeltReference(row,data)) {
            const intro = placeIntroduction(row,data).trim();
            return {path: intro ? path + '：' + intro : path, type:''};
          }
          return {path,type:placeReferenceType(row,data)};
        }));
        byPlace.set(entity.id, references.filter(Boolean));
      }
      for (const {path,type} of byPlace.get(entity.id).slice(0,3)) samples.set(path,type);
    }
    const byType = new Map();
    for (const [path,type] of [...samples].slice(0,9)) {
      if (!byType.has(type)) byType.set(type,[]);
      byType.get(type).push(path);
    }
    if (byType.size) lines.push(name + '：\n' + [...byType].map(([type,paths]) => type
      ? '  '+type+'：'+paths.join('、') : paths.map(path=>'  - '+path).join('\n')).join('\n'));
  }
  return lines;
}

export async function postReplyMaterials({chat=[],floorIndex,worldContext={},settings,castState={},anchors=[],cardInfo={},
  previousRows=[],replyText,readRowsAt,isTimelineFloor,catalog,data,signal}) {
  const target = readStoryFloor(chat[floorIndex]);
  const landed = semanticFloorText(replyText ?? (target?.role === 'assistant' ? target.text : ''),settings,{keepCast:true});
  const history = recentFloors(chat,floorIndex,readRowsAt,isTimelineFloor,settings);
  const inline = extractCastBlocks(landed).filter(block=>!block.includes(CAST_TAG_INTERNAL_NOTE)).at(-1);
  const perspective = perspectiveOf(sceneSentences(landed));
  const eventText = perspective.visible.map(s=>s.replace(quotes,'')).join('\n');
  const selection = selectCastForUpdate({anchors,cardInfo,castState,previousRows,
    inlineRows:inline ? parseCastLines(inline) : [],narrative:eventText,history});
  selection.narrative = eventText;
  const scene = declaredScene(landed), evidence = sceneEvidence(perspective,selection);
  const slots = {
    active_cast:activeCastText(selection),resting_cast:selection.resting.join('、'),
    recent_trails:trailText(history,selection),leave_snapshots:reunionText(selection),
    public_scene:evidence.publicScene,private_scene:evidence.privateScene,
  };
  const targeted = worldContext.targetedStatus;
  if (targeted?.name && selection.active.includes(targeted.name)) slots.active_cast += '\n本轮已核实：'+[targeted.name,targeted.location,targeted.status].filter(Boolean).join('｜');
  const progress = semanticFloorText(worldContext.progressionInput,settings).trim();
  const captured = worldContext.postReplyLoreStatus === 'captured';
  const summaryLabel = captured ? '主请求已确认的数据库纪要' : '本轮数据库推进结果';
  const loreLabel = captured ? '主请求已确认的世界书' : '本轮已激活并渲染的世界书';
  const progression=[progress && '【本轮推进输入】\n'+progress,
    worldContext.databaseSummary && '【'+summaryLabel+'】\n'+worldContext.databaseSummary].filter(Boolean);
  if (progression.length) slots.story_progress = '幕后叙事参考；人物知情范围以本楼目击与实际通联为准。\n'+progression.join('\n\n');
  slots.world_lore = subApiWorldbookEntries(worldContext.activatedLore)
    .filter(row=>String(row.title || row.comment || '').trim() !== ANCHOR_ENTRY_COMMENT
      && typeof row.content === 'string' && row.content.trim() && row.content !== worldContext.databaseSummary)
    .map(row=>'【'+loreLabel+'：'+row.world+' · UID '+row.uid+(row.title ? ' · '+row.title : '')+'】\n'+row.content).join('\n\n');
  const known = new Map(), active = selection.people.slice(0,8);
  const circles = await characterCircles(active.map(p=>p.tracked).filter(Boolean),active.map(p=>p.anchor).filter(Boolean),catalog,data,signal,known);
  if (circles.length) slots.nearby_places = circles.join('\n');
  return {slots,known,selection,scene};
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
    if (signal?.aborted) break;
    if (row.isPresent || row.isUnknown) {result.push(row);continue;}
    const found=await verifiedPlace(row.placePath || row.rawPlace,{catalog,data,known});
    let path=found?.path, present=false;
    if (!path) {
      const person=anchors?.find(a=>a.name===row.name || a.aliases?.includes(row.name));
      const prior=previousRows.find(r=>r.name===row.name || person?.name===r.name || person?.aliases?.includes(r.name));
      if (prior?.isPresent && (!row.relation || row.relation === '同场')) {path='在场';present=true;}
      else if (prior && !prior.isPresent && !prior.isUnknown) path=(await verifiedPlace(prior.placePath || prior.rawPlace || prior.rawPath,{catalog,data,known}))?.path;
    }
    result.push({...row,rawPlace:path || '位置未明',placePath:path || '位置未明',isPresent:present,isUnknown:!path,
      subSpace:'',remark:'',status:found?.leaf ? row.status : ''});
  }
  return result;
}
