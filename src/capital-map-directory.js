import { capitalBuildingKind } from './map-levels.js';
import { reconcileCanonicalPlaceTaxonomy } from './place-taxonomy-v3.js';

// LJ-R29-MAP-DIRECTORY: labels, counts and direct indoor parents come from the browsable directory.
export async function buildCapitalPlaceDirectory(parts, read, ids, resolveAlias, workTypes = {}) {
  const places = {}, indoor = {}, children = {}, redirects = {}, counts = {}, workParents = {};
  const wanted = new Set(ids);
  function peerFor(node) {
    const peer = node.peer || {}, override = workTypes[node.id];
    if (!override) return reconcileCanonicalPlaceTaxonomy({ ...peer, name: node.name });
    const [typeId, type] = override, parts = typeId.split('.');
    const typePathIds = ['layer:' + parts[0].toUpperCase(), ...parts.slice(1).map((_, i) => parts.slice(0, i + 2).join('.'))];
    return {...peer, typeId, materialTypeId:typeId, type, typePathIds, explicitWorkOverride:true};
  }
  function facts(node, peer) {
    const row = [node.name,peer.kind,peer.materialTypeId || peer.typePathIds?.at(-1),peer.type,node.childCount,node.adminNodeId,peer.typePathIds];
    if (peer.explicitWorkOverride) row.push(true);
    return row;
  }
  for (const part of parts) {
    for (const node of (await read(part.path)).nodes || []) {
      const peer = peerFor(node);
      if (wanted.has(node.id) || workTypes[node.id]) {
        places[node.id] = facts(node,peer);
      }
      if (peer.kind !== 'facility' || !node.childCount) continue;
      counts[node.id] = node.childCount;
      const kind = capitalBuildingKind({...peer, childCount:node.childCount});
      if (kind === 'ordinary' || kind === 'venue') indoor[node.id] = kind;
    }
  }
  for (const id of wanted) {
    if (places[id] || workTypes[id]?.[2]) continue;
    const canonical = await resolveAlias(id);
    if (canonical?.id && canonical.id !== id) redirects[id] = canonical.id;
  }
  const redirected = new Set(Object.values(redirects));
  for (const part of parts) {
    for (const node of (await read(part.path)).nodes || []) {
      if (redirected.has(node.id) && !places[node.id]) {
        places[node.id] = facts(node,peerFor(node));
      }
      for (const parent of node.parents || []) {
        const id = typeof parent === 'string' ? parent : parent.id;
        if (counts[id]) (children[id] ||= []).push(node.id);
      }
    }
  }
  for (const [id, [, , name, parentId]] of Object.entries(workTypes)) {
    if (places[id] || !name) continue;
    const node = {id,name,childCount:0,peer:{kind:'content_object'}};
    places[id] = facts(node,peerFor(node));
    workParents[id] = parentId;
  }
  return {places, redirects, indoor, children, counts, workParents};
}

export function applyCapitalPlaceDirectory(anchor, directory) {
  if (!directory) return anchor;
  const id = directory.redirects[anchor.id] || anchor.id, facts = directory.places[id];
  if (!facts?.[0]?.trim()) return null;
  const [name, kind, rawTypeId, rawDisplayType, childCount, adminNodeId, rawPath, explicitClassification] = facts;
  const fixed = (!explicitClassification && !anchor.personalEdited && rawTypeId)
    ? reconcileCanonicalPlaceTaxonomy({ name, kind:kind || anchor.kind, subtype:anchor.subtype, materialTypeId:rawTypeId, classificationId:rawTypeId, type:rawDisplayType, displayType:rawDisplayType, typePathIds:rawPath || [rawTypeId] })
    : null;
  const typeId = fixed?.materialTypeId || rawTypeId;
  const displayType = fixed?.displayType || rawDisplayType;
  const path = fixed?.typePathIds || rawPath;
  const row = {...anchor, id, name, kind:kind || anchor.kind, adminNodeId, childCount, directoryChildCount:childCount};
  if (typeId) Object.assign(row, {typeId, materialTypeId:typeId, classificationId:typeId, typePathIds:path || [typeId]});
  if (displayType) row.displayType = row.type = displayType;
  if (id !== anchor.id || name !== anchor.name) delete row.shortName;
  return row;
}

export function capitalTenantOwners(directory) {
  const owners = new Map(), venues = [];
  for (const [parent, ids] of Object.entries(directory.children)) {
    const kind = directory.indoor[parent];
    if (!kind) continue;
    if (kind === 'venue') venues.push(parent);
    else for (const id of ids) if (!owners.has(id) || kind === 'ordinary') owners.set(id,kind);
  }
  // LJ-R47-VENUE-DESCENDANTS: a venue represents tenants across intermediate buildings.
  const visited = new Set(), active = new Set();
  function descend(parent) {
    if (visited.has(parent)) return;
    visited.add(parent); active.add(parent);
    for (const id of directory.children[parent] || []) {
      if (active.has(id)) continue;
      owners.set(id,'venue');
      if (directory.children[id]) descend(id);
    }
    active.delete(parent);
  }
  for (const venue of venues) descend(venue);
  for (const [id,parent] of Object.entries(directory.workParents || {})) {
    const kind = owners.get(parent) === 'venue' ? 'venue' : directory.indoor[parent];
    if (kind) owners.set(id,kind);
  }
  return owners;
}

export function changedFacilityParents(directory, changes) {
  const edits=new Map(changes.map(([child,parents])=>[child,new Set(parents)]));
  const affected=new Set();
  for (const [parent,children] of Object.entries(directory.children)) {
    for (const child of children) {
      const desired=edits.get(child);
      if (desired && !desired.delete(parent)) affected.add(parent);
    }
  }
  for (const desired of edits.values()) for (const id of desired) affected.add(id);
  return [...affected];
}
