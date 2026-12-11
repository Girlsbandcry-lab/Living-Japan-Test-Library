import {workbenchMapId} from './workbench-spatial-categories.js';

const key = text => String(text ?? '').trim().normalize('NFKC').toLowerCase();

export function workbenchOfficialParents(draft,bridge) {
  const mapId = bridge?.board?.mapId || bridge?.board?.id || 'japan';
  if (draft.packKind==='standalone-board' || workbenchMapId(draft)!==mapId) return [];
  return bridge?.catalog?.administrativeNodes?.() || [];
}

export function parentOptions(draft, bridge) {
  const byId = new Map();
  for (const row of [...workbenchOfficialParents(draft,bridge),...(draft.places || [])]) {
    if (row?.id) byId.set(row.id,{...byId.get(row.id),id:row.id,name:row.name || byId.get(row.id)?.name || row.id,parentId:row.parentId ?? byId.get(row.id)?.parentId});
  }
  const options = [];
  for (const row of byId.values()) {
    const path = [], seen = new Set();
    for (let node=row;node && !seen.has(node.id);node=byId.get(node.parentId)) {
      seen.add(node.id);path.unshift(node.name);
    }
    options.push({...row,path:path.join(' › ')});
  }
  return options;
}

export function findWorkbenchReferences(rows, ref) {
  if (!ref) return [];
  const exact = rows.find(row=>row.id===ref);
  if (exact) return [exact];
  const token=key(ref).replace(/\s*[›＞>]\s*/gu,' › ');
  return rows.filter(row=>key(row.name)===token || row.path && key(row.path)===token);
}

export function inspectWorkbenchParent(ref,parents,pending=[]) {
  if (!ref) return {value:''};
  const matches=findWorkbenchReferences(parents,ref);
  if (matches.length===1) return {value:matches[0].id};
  const planned=[...new Map(pending.filter(row=>key(row.name)===key(ref))
    .map(row=>[JSON.stringify([row.kind,key(row.name),row.parentRef || row.parent || '']),row])).values()];
  if (!matches.length && planned.length===1) return {value:planned[0].name};
  return {value:ref,error:matches.length || planned.length ? '上级有重名，请选编号。' : '未找到上级，请从目录或本批计划中选择。'};
}

export function promptAdministrativeParents(draft,bridge,hints=[]) {
  const rows=workbenchOfficialParents(draft,bridge);
  const byId=new Map(rows.map(row=>[row.id,row]));
  const refs=new Set([...(draft.places || []).map(row=>row.parentId).filter(Boolean),...hints]);
  const text=[draft.title,...hints].filter(Boolean).join('\n');
  const matching=new Set(rows.filter(row=>refs.has(row.id) || row.name && text.includes(row.name)).map(row=>row.id));
  const visible=new Set();
  for (const row of rows) {
    if (matching.size ? !matching.has(row.id) && !matching.has(row.parentId) : byId.has(row.parentId)) continue;
    for (let node=row;node && !visible.has(node.id);node=byId.get(node.parentId)) visible.add(node.id);
  }
  return rows.filter(row=>visible.has(row.id)).map(row=>
    `- ${byId.get(row.parentId)?.name ? byId.get(row.parentId).name+' › ' : ''}${row.name} [${row.id}]`);
}
