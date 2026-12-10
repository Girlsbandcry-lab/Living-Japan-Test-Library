import {floorContent,floorText,readStoryFloor} from './chat-story-floor.js';

// Keep chat and floor identities out of storage keys while retaining the order of the selected branches.
export function castDigest(value) {
  const text=String(value ?? '');
  let a=2166136261,b=5381;
  for(let i=0;i<text.length;i++) {
    const code=text.charCodeAt(i);
    a=Math.imul(a^code,16777619);
    b=Math.imul(b,33)^code;
  }
  return (a>>>0).toString(36)+'.'+(b>>>0).toString(36);
}
export const castScopeKey = scope => 'scope:'+castDigest(scope);

export function readSwipeExtra(row,field) {
  const swipe=row?.swipe_id ?? 0;
  return row?.extra?.[field]?.[swipe] ?? row?.swipe_info?.[swipe]?.extra?.[field]?.[swipe];
}

export function storeSwipeExtra(row,field,value) {
  const swipe=row?.swipe_id ?? 0, info=row?.swipe_info?.[swipe];
  const targets=[row];
  if(info && (!info.extra || info.extra!==row.extra)) targets.push(info);
  const undo = targets.map(target=>{
    const oldExtra=target.extra, extra=target.extra ||= {}, before=extra[field];
    const saved={...before,[swipe]:value};
    extra[field]=saved;
    return ()=>{
      if (extra[field]!==saved) return;
      if (before===undefined) delete extra[field]; else extra[field]=before;
      if (!oldExtra && !Object.keys(extra).length) delete target.extra;
    };
  });
  return ()=>undo.forEach(restore=>restore());
}

export function castSwipeSlot(row, index=row?.swipe_id ?? 0) {
  const own=row?.swipe_info?.[index]?.extra?.livingJapanCastSlot;
  if (own?.index===index) return own.slot;
  const epoch=row?.swipe_info?.[0]?.extra?.livingJapanCastSlot?.epoch;
  return epoch ? epoch+'_'+index : String(index);
}

const automaticNote=/<ljworld_cast\b[^>]*>[\s\S]*?<\/ljworld_cast\s*>/giu;
function storyBody(text) {
  return text.replace(automaticNote,block=>block.includes('后台自动附记') ? '' : block).trimEnd();
}

export function createCastTimeline() {
  const cached = new WeakMap(), observed = new WeakMap(), views = new WeakMap();
  const awaitingSwap=new WeakMap();
  function selectedMessage(row) {
    const pending=row && awaitingSwap.get(row);
    if (!pending) return row;
    if (pending.id!==row.swipe_id || floorContent(row)!==pending.old || row.mes===row.swipes?.[pending.id]) {
      awaitingSwap.delete(row);return row;
    }
    const info=row.swipe_info?.[pending.id] || {};
    return {...row,mes:row.swipes[pending.id],send_date:info.send_date,gen_started:info.gen_started};
  }

  function deleteSwipe(row,deleted) {
    if (!row || !Number.isInteger(deleted) || !row.swipe_info?.length) return null;
    const infos=row.swipe_info, current=row.swipe_id ?? 0;
    const previousEpoch=Math.max(0,...infos.map(info=>info?.extra?.livingJapanCastSlot?.epoch || 0));
    const slots=new Set();
    for (let i=0;i<infos.length;i++) {
      const info=infos[i] ||= {}, extra=info.extra ||= {};
      const before=i<deleted ? i : i+1, old=extra.livingJapanCastSlot;
      const slot=old?.index===before ? old.slot : previousEpoch ? previousEpoch+'_'+before : String(before);
      extra.livingJapanCastSlot={index:i,slot,epoch:previousEpoch+1};
      slots.add(slot);
      for (const field of ['livingJapanCastOrigin','livingJapanCastLife','livingJapanCastDisclosure']) {
        const saved=extra[field]?.[before];
        if (saved) extra[field]={[i]:saved}; else delete extra[field];
      }
    }
    const selected=infos[current]?.extra || {}, live=row.extra ||= {};
    for (const field of ['livingJapanCastSlot','livingJapanCastOrigin','livingJapanCastLife','livingJapanCastDisclosure']) {
      if (selected[field]) live[field]=selected[field]; else delete live[field];
    }
    awaitingSwap.set(row,{id:current,old:floorContent(row)});
    return slots;
  }
  const stamp = value => value instanceof Date ? value.toJSON() : value ?? '';
  function read(row) {
    const live=selectedMessage(row);
    const raw=floorContent(live), text=typeof raw==='string' ? raw : JSON.stringify(raw);
    const slot=castSwipeSlot(row);
    const flags=[row.role,row.is_user,row.is_system,row.is_hidden,row.hidden,row.extra?.isHidden,
      row.extra?.type,row.extra?.api,row.extra?.tool_call_id,slot,stamp(live.send_date),stamp(live.gen_started)].join('|');
    const old=cached.get(row);
    if (old?.text===text && old.flags===flags) return old;
    const floor=readStoryFloor(live);
    // Rendering can change the original player's text on the same turn; the ticket checks that specific edit.
    const body=floor?.role==='user' ? floorText(raw).trimEnd() : floor && storyBody(floor.text);
    const validBody=body && /[^.\s…]/u.test(body);
    let hash=2166136261;
    if (validBody) for(let i=0;i<text.length;i++) hash=Math.imul(hash^text.charCodeAt(i),16777619);
    const result={text,flags,fullHash:(hash>>>0).toString(36),role:validBody && floor.role,word:validBody ? castDigest([floor.role,slot,
      stamp(live.send_date),stamp(live.gen_started),body].join('\u001f')) : ''};
    cached.set(row,result);
    return result;
  }
  function select(chat,scope) {
    let parent=scope;
    const steps=[], ai=[], previous=views.get(chat);
    for(let i=0;i<chat.length;i++) {
      const row=chat[i], value=row && read(row);
      if(!value?.word) {steps.push({key:parent,parent,valid:true});continue;}
      const previousStep=previous?.scope===scope && previous.steps[i];
      const key=previousStep?.parent===parent && previousStep.word===value.word ? previousStep.key : castDigest(parent+'|'+value.word);
      const origin=readSwipeExtra(row,'livingJapanCastOrigin');
      let witnesses=observed.get(row);
      if(!witnesses) {witnesses=new Map();observed.set(row,witnesses);}
      const version=scope+'|'+value.word;
      if(!witnesses.has(version)) witnesses.set(version,parent);
      const expected=origin?.scope===scope && origin.word===value.word ? origin.parent : witnesses.get(version);
      const saved=readSwipeExtra(row,'livingJapanCastLife');
      const recorded=saved?.hash===value.fullHash && saved.timelineKey;
      const step={key,parent,word:value.word,role:value.role,valid:parent===expected && (!recorded || recorded===key)};
      steps.push(step);
      if(value.role==='assistant') ai.push(i);
      parent=key;
    }
    const view={steps,ai,scope,tip:parent};
    views.set(chat,view);
    return view;
  }
  function claim(row,scope,step) {
    observed.get(row)?.set(scope+'|'+step.word,step.parent);
    storeSwipeExtra(row,'livingJapanCastOrigin',{scope,parent:step.parent,word:step.word});
    step.valid=true;
  }
  return {select,claim,deleteSwipe,selectedMessage};
}

