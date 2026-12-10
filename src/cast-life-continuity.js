import {foldSmartKey} from './smart-name-folding.js';
import {isContainerCardName, educationAndWorkAnchors} from './cast-character-reader.js';
import {collectCastEvents} from './cast-offstage-schedule.js';

const key = value => foldSmartKey(String(value || ''), {compactSpaces:true});
const clean = value => String(value ?? '').replace(/\s+/gu,' ').trim();
const locationOf = row => row?.isPresent ? '同场' : row?.isUnknown ? '' : clean(row?.placePath || row?.rawPlace || row?.rawPath);
const present = row => Boolean(row?.isPresent || row?.relation === '同场');

function buildPeople({anchors, cardInfo, castState, previousRows, inlineRows}) {
  const people = new Map(), aliases = new Map();
  function register(row, field) {
    if (!row?.name || isContainerCardName(row.name)) return;
    const name = clean(row.name), id = key(name);
    const canonical = field === 'anchor' || people.has(id) ? id : aliases.get(id) || id;
    let person = people.get(canonical);
    if (!person) {
      person = {name,aliases:[],order:people.size};
      people.set(canonical,person);
    }
    person[field] = row;
    for (const alias of Array.isArray(row.aliases) ? row.aliases : []) {
      const aliasKey = key(alias);
      if (!aliasKey || aliasKey === canonical) continue;
      const existing = aliases.get(aliasKey);
      aliases.set(aliasKey,existing === undefined || existing === canonical ? canonical : null);
      if (!person.aliases.includes(alias)) person.aliases.push(alias);
    }
  }
  for (const row of anchors) register(row,'anchor');
  for (const row of cardInfo.playableCards || []) register(row,'card');
  if (cardInfo.persona?.hasContent) register({...cardInfo.persona,isPlayerPersona:true},'card');
  for (const row of castState.characters || []) register(row,'tracked');
  for (const row of previousRows) register(row,'prior');
  for (const row of inlineRows) register(row,'inline');
  for (const person of people.values()) {
    person.aliases = person.aliases.filter(alias => aliases.get(key(alias)) === key(person.name) && !people.has(key(alias)));
    person.isPresent = present(person.prior || person.tracked);
  }
  return [...people.values()];
}

// LJ-5.2-CAST-LIFE: rank only registered people and carry resting records across the selected branch.
export function selectCastForUpdate({anchors=[],cardInfo={},castState={},previousRows=[],inlineRows=[],narrative='',history=[]}) {
  const people = buildPeople({anchors,cardInfo,castState,previousRows,inlineRows});
  const events = collectCastEvents(narrative,people);
  for (const person of people) {
    const tags = events.get(person.name);
    const live = person.inline;
    const pending = person.prior?.lastSceneEventFloor > (person.prior?.lastUpdatedFloor ?? -1);
    person.priority = tags?.size || pending || present(live) || person.isPresent ? 0 : person.anchor ? 1 : 2;
    person.lastUpdate = person.prior?.lastAssessedFloor ?? person.prior?.lastUpdatedFloor;
    // Old floor tags predate explicit update stamps. Only a genuine recorded change counts.
    if (!Number.isInteger(person.lastUpdate)) {
      let previous = '';
      for (const floor of history) {
        const row = floor.rows.find(r => r.name === person.name || person.aliases.includes(r.name));
        if (!row || floor.local) continue;
        const signature = JSON.stringify([locationOf(row),row.status]);
        if (signature !== previous) person.lastUpdate = floor.index;
        previous = signature;
      }
    }
  }
  people.sort((a,b)=>a.priority-b.priority || (a.lastUpdate ?? -1)-(b.lastUpdate ?? -1) || a.order-b.order);
  return {people,events,active:people.slice(0,8).map(p=>p.name),resting:people.slice(8).map(p=>p.name)};
}

export function activeCastText(selection) {
  return selection.people.slice(0,8).map(p=>{
    const {anchor,card,prior} = p;
    const info = [p.name + (p.aliases.length ? '（'+p.aliases.join('、')+'）':'')];
    if (anchor?.isPlayerPersona || card?.isPlayerPersona) info.push('玩家角色，只按正文实况');
    const profile = [anchor?.profile,card?.description,card?.personality,card?.scenario].filter(Boolean);
    const habits = [...new Set(profile.flatMap(text=>String(text).split(/[。；;\n]/u)
      .filter(s=>/非人类|夜行|夜班|夜间活动|特殊体质|免.{0,8}(?:通勤|作息)|不必睡眠|无需睡眠|昼伏夜出/u.test(s))))];
    if (habits.length) info.push('习性：'+clean(habits.join('；')).slice(0,200));
    if (profile.length) info.push(clean([...new Set(profile)].join('；')).slice(0,180));
    if (anchor) {
      const {school,work} = educationAndWorkAnchors(anchor);
      const places = [['住',anchor.home],['学',school],['工',work],...(anchor.hangouts || []).map(h=>['常去',h])];
      for (const [label,slot] of places) if (slot?.path) info.push(label+'：'+slot.path+[slot.storyName,slot.note].filter(Boolean).map(x=>'（'+x+'）').join(''));
    }
    if (prior) {
      info.push('上次：'+(locationOf(prior) || '位置未明')+[prior.relation,prior.status].filter(Boolean).map(x=>'／'+x).join(''));
      if (prior.nextPlan) info.push('原打算：'+prior.nextPlan);
      if (prior.personalTask) info.push('个人事项：'+prior.personalTask);
      if (prior.taskProgress && prior.taskProgress !== prior.personalTask) info.push('事项进展：'+prior.taskProgress);
    }
    return info.join('｜');
  }).join('\n');
}

export function reunionText(selection) {
  return selection.people.slice(0,8).flatMap(person=>{
    const snapshot = person.prior?.leaveSnapshot, events = selection.events.get(person.name);
    if (!snapshot || !(person.prior.reunionPending || events?.has('arrival') || events?.has('contact') || present(person.inline))) return [];
    return [person.name+'｜第'+snapshot.floorIndex+'楼分别｜'+
      [snapshot.time,snapshot.place,snapshot.status,snapshot.relation,snapshot.partingNote,snapshot.personalTask].filter(Boolean).join('｜')];
  }).join('\n');
}

function personalTaskUpdate(prior, proposed) {
  if (!proposed || /^(?:-|—|无|无变化|维持原状)$/u.test(proposed)) return {
    personalTask:prior.personalTask || '', taskProgress:prior.taskProgress || ''};
  const done = proposed.includes('[幕后完成]');
  const body = proposed.replaceAll('[幕后完成]','').trim();
  const oldTask = prior.personalTask?.replaceAll('[幕后完成]','').trim();
  const task = (!oldTask || prior.personalTask.includes('[幕后完成]') && !done) ? body : oldTask;
  // The first wording is the task identity. A model can advance the work without renaming the shop or item.
  const frozen = [...(task || '').matchAll(/[《「“『]([^》」”』]+)[》」”』]|[A-Za-z]+(?:-?\d+)+[A-Za-z0-9-]*/gu)].map(m=>m[1] || m[0]);
  return {personalTask:(done && task ? '[幕后完成]' : '') + (task || ''),
    taskProgress:body !== task && frozen.every(noun=>body.includes(noun)) ? body : ''};
}

function recordDeparture(person, prior, {floorIndex,scene,castState,narrative=''}) {
  const parting = narrative.split(/[。！？!?\n]/u).find(sentence=>{
    if (!/道别|告别|离开|分别|离场|离去|分头/u.test(sentence)) return false;
    return [person.name,...(person.aliases || [])].some(name=>sentence.includes(name));
  });
  return {floorIndex,time:scene.time || [castState.dateLabel,castState.clockLabel].filter(Boolean).join(' '),
    place:prior.lastSeenPlace || scene.location || castState.mainLocationLabel || '',
    status:prior.status || '',relation:prior.relation || '同场',personalTask:prior.personalTask || '',
    partingNote:clean(parting).slice(0,60)};
}

export function mergeLocalCastEvents(previousRows=[], {narrative='',anchors=[],castState={},floorIndex,scene={}}) {
  const people = buildPeople({anchors,cardInfo:{},castState,previousRows,inlineRows:[]});
  const events = collectCastEvents(narrative,people);
  if (!events.size) return previousRows;
  const rows = new Map(previousRows.map(row=>[key(row.name),row]));
  for (const person of people) {
    const kinds = events.get(person.name);
    if (!kinds?.size) continue;
    const prior = person.prior || {}, row = {...prior,name:person.name,lastSceneEventFloor:floorIndex};
    if (kinds.has('departure') && prior.isPresent) {
      row.leaveSnapshot = recordDeparture(person,prior,{floorIndex,scene,castState,narrative});
      Object.assign(row,{relation:'',rawPlace:'位置未明',placePath:'位置未明',isPresent:false,isUnknown:true});
    } else if (kinds.has('arrival')) {
      Object.assign(row,{relation:'同场',rawPlace:'在场',placePath:'在场',isPresent:true,isUnknown:false,
        lastSeenPlace:scene.location || castState.mainLocationLabel || ''});
    } else if (!prior.name) {
      Object.assign(row,{rawPlace:'位置未明',placePath:'位置未明',isPresent:false,isUnknown:true});
    }
    if (row.leaveSnapshot && (kinds.has('arrival') || kinds.has('contact'))) row.reunionPending=true;
    if (prior.name && key(prior.name)!==key(person.name)) rows.delete(key(prior.name));
    rows.set(key(person.name),row);
  }
  return [...rows.values()];
}

export function mergeCastLifeUpdates(updates,{selection,previousRows=[],castState={},floorIndex,scene={},restingNames=[],allowDiscovery=false,allowOffstageCompletion=true}) {
  const rows = new Map(previousRows.map(row=>[key(row.name),row]));
  const selected = new Set(selection.active);
  const byName = new Map();
  for (const person of selection.people) {
    for (const name of [person.name,...person.aliases]) byName.set(key(name),person);
  }
  const accepted = new Set();
  for (const update of updates) {
    const person = byName.get(key(update.name));
    if ((!person || !selected.has(person.name)) && !(allowDiscovery && !selection.people.length)) continue;
    const name = person?.name || update.name, id = key(name);
    if (accepted.has(id) || accepted.size >= 8) continue;
    accepted.add(id);
    const prior = person?.prior || rows.get(id) || {};
    const row = {...prior,...update,name,lastUpdatedFloor:floorIndex,lastAssessedFloor:floorIndex};
    if (!update.relation && !row.isPresent && row.relation === '同场') row.relation='';
    const events = selection.events.get(name);
    const blockedCompletion = !allowOffstageCompletion && update.personalTask?.includes('[幕后完成]')
      && !present(row) && !events?.has('contact');
    Object.assign(row,personalTaskUpdate(prior,blockedCompletion ? '' : update.personalTask));
    row.taskCompleted = row.personalTask.includes('[幕后完成]');
    row.reunionPending = false;
    if (events?.has('contact') && !events.has('arrival') && !present(prior) && (present(row) || row.isUnknown) && !present(person?.inline)) {
      const path = locationOf(prior) || '位置未明';
      Object.assign(row,{isPresent:false,isUnknown:!locationOf(prior),rawPlace:path,placePath:path,relation:'远距',subSpace:'',remark:''});
    }
    if (present(row) && events?.has('departure') && !events.has('arrival')) {
      Object.assign(row,{isPresent:false,isUnknown:true,rawPlace:'位置未明',placePath:'位置未明',relation:'',subSpace:'',remark:''});
    }
    if (present(prior) && !present(row)) {
      row.leaveSnapshot = recordDeparture(person || {name},prior,{floorIndex,scene,castState,narrative:selection.narrative});
    }
    if (present(row)) row.lastSeenPlace = scene.location || castState.mainLocationLabel || prior.lastSeenPlace || '';
    if (prior.name && key(prior.name) !== id) rows.delete(key(prior.name));
    rows.set(id,row);
  }
  const resting = new Set(restingNames.map(name=>byName.get(key(name))?.name).filter(Boolean));
  for (const person of selection.people) {
    const id = key(person.name);
    if (accepted.has(id)) continue;
    const assessed = selected.has(person.name) && resting.has(person.name);
    if (!assessed && selected.has(person.name)) continue;
    if (rows.has(id) && !assessed) continue;
    const prior = person.prior || rows.get(id);
    const kept = prior ? {...prior,name:person.name} : {
      name:person.name,rawPlace:'位置未明',placePath:'位置未明',isUnknown:true,isPresent:false,status:'',
    };
    if (assessed) kept.lastAssessedFloor=floorIndex;
    if (prior?.name && key(prior.name)!==id) rows.delete(key(prior.name));
    rows.set(id,kept);
  }
  return [...rows.values()];
}
