import {stopPair} from './rail-line-edits.js';

const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const blank = () => ({id:'main',stops:[],closed:false,removedEdges:[],minutes:{}});
export const nextStop = (section,i) => section.stops[i+1] ||
  (section.closed && section.stops.length > 2 ? section.stops[0] : null);

// Keep removed pairs only while editing, so an undo by reordering does not lose the drawing.
export function savedSection(section) {
  const saved = structuredClone(section);
  const pairs = new Set();
  if (saved.stops.length < 3) saved.closed = false;
  saved.stops.forEach((a,i) => {
    const b=nextStop(saved,i);
    if (b) pairs.add(stopPair(a,b));
  });
  for (const key of ['minutes','bends']) {
    for (const pair of Object.keys(saved[key] || {})) if (!pairs.has(pair)) delete saved[key][pair];
  }
  if (!Object.keys(saved.bends || {}).length) delete saved.bends;
  return saved;
}

export function openLineSheet(model, id, draft = null) {
  const original = model.sectionsFor(id);
  const base = model.lines.find(row=>row.lineId===id);
  const byId = new Map(original.map(row=>[row.id,row]));
  // An edited branch belongs to its source interval, never to the current index in the menu.
  if (draft?.builtin && (!model.builtinIds.has(id) || draft.sections.some(s =>
    !same(byId.get(s.id)?.removedEdges,s.removedEdges)))) {
    throw new Error('请先启用保存草稿时的地区资料，再继续编辑这条内置线。');
  }
  if (draft) for (const row of draft.sections) byId.set(row.id,row);
  const sections = byId.size ? [...byId.values()].map(section=>structuredClone(section)) : [blank()];
  const selected = Math.max(0,sections.findIndex(s=>s.id===draft?.selectedSectionId));
  const stops = new Map(model.stations);
  for (const s of Object.values(draft?.stations || {})) {
    stops.set(s.stationId,s);
  }
  return {id,name:draft?.name ?? base?.label ?? '',sections,selected,stops,original};
}

export function packLineSheet(sheet,model,source,asDraft=false) {
  const {id,sections,selected,stops,original} = sheet;
  const builtin=model.builtinIds.has(id);
  const name=sheet.name.trim();
  if (!asDraft && !name) throw new Error('请填写线路名称');
  if (!asDraft && !builtin && sections[0].stops.length < 2) throw new Error('至少需要两站才能开通，也可以先存草稿。');
  const active=model.changes.records[id]?.sections || [];
  const previous=new Map(original.map(s=>[s.id,s]));
  const changed=sections.filter(s=>!builtin || !same(s,previous.get(s.id)) || active.some(old=>old.id===s.id));
  const held=(source?.sections || []).filter(s=>!active.some(old=>old.id===s.id));
  if (held.some(s=>changed.some(part=>part.removedEdges.some(edge=>s.removedEdges.includes(edge))))) {
    throw new Error('此站段还有未载入的个人修改，请载入原地区后再保存。');
  }
  const rows=changed.map(savedSection);
  if (!asDraft) rows.push(...held);
  const needed=new Set(rows.flatMap(s=>s.stops));
  const stations={};
  for (const key of needed) {
    const s=stops.get(key) || source?.stations?.[key];
    if (s) stations[key]=structuredClone(s);
  }
  return {id,name,...(builtin ? {builtin:true}:{}),sections:rows,stations,
    ...(asDraft ? {selectedSectionId:sections[selected].id} : {})};
}

// Drafts share the line ID but stay out of the active graph until “保存线路”.
export async function writeRailChange(store,seen,id,action,record) {
  const saved=seen.railLineEdits?.[id];
  const draft=seen.railLineDrafts?.[id];
  await store.update(data=>{
    if (!same(data.railLineEdits?.[id],saved) || !same(data.railLineDrafts?.[id],draft))
      throw new Error('这条线路另有修改，请重新打开。');
    if (action==='draft' || action==='save') {
      if (record?.id!==id) throw new Error('线路编号与当前编辑不一致。');
      if (action==='draft') {
        (data.railLineDrafts ||= {})[id]=structuredClone(record);
        return;
      }
      (data.railLineEdits ||= {})[id]=structuredClone(record);
    } else if (action==='delete' || action==='restore') {
      if (!saved || (action==='delete' && saved.builtin)) throw new Error('请选择一条自建线路。');
      delete data.railLineEdits[id];
    } else if (action!=='discard') throw new Error('未知的线路操作。');
    if (data.railLineDrafts) {
      delete data.railLineDrafts[id];
      if (!Object.keys(data.railLineDrafts).length) delete data.railLineDrafts;
    }
  });
}
