import { isOfficialPlaceNumber } from './place-numbers.js';

export const missingReserveNote = '部分街角小店引用需安装并启用对应地区「街角储备」后显示';

const referenceFields = ['id','parentId','mapStationId','livingAreaSourceAdminId'];
export function workReferenceIds(places) {
  return new Set(places.flatMap(row => referenceFields.map(key=>row[key])).filter(isOfficialPlaceNumber));
}

export async function effectiveWorkLayers(works,mapFile,withdrawnIds,resolvePlaceAliases) {
  const references = new Set(withdrawnIds.filter(isOfficialPlaceNumber)), carried = {};
  for (const layer of [...works,mapFile].filter(Boolean)) {
    for (const id of workReferenceIds(layer.places || [])) references.add(id);
    for (const id of layer.withdrawnPlaceIds || []) if (isOfficialPlaceNumber(id)) references.add(id);
    for (const anchor of layer.reserveAnchors || []) {
      for (const id of [anchor.id,...anchor.parentIds]) references.add(id);
      for (const id of anchor.referenceIds || []) { references.add(id); carried[id]=anchor.id; }
    }
  }
  const aliases = {...carried,...await resolvePlaceAliases?.([...references],Object.keys(carried))};
  for (const [id,target] of Object.entries(aliases)) if (id===target) delete aliases[id];
  if (!Object.keys(aliases).length) return {works,mapFile,withdrawnIds,aliases};
  const target = id=>aliases[id] || id;
  const normalize = layer=>{
    const oldRows=[],currentRows=[];
    for (const row of layer.places || []) {
      const edits=referenceFields.filter(key=>aliases[row[key]]);
      const effective=edits.length ? {...row,...Object.fromEntries(edits.map(key=>[key,target(row[key])]))} : row;
      (aliases[row.id] ? oldRows : currentRows).push(effective);
    }
    return {...layer, places:[...oldRows,...currentRows], ...(layer.withdrawnPlaceIds ? {
      withdrawnPlaceIds:[...new Set(layer.withdrawnPlaceIds.map(target))]
    } : {}), ...(layer.reserveAnchors ? {
      reserveAnchors:layer.reserveAnchors.map(anchor=>({...anchor,id:target(anchor.id),parentIds:anchor.parentIds.map(target)}))
    } : {})};
  };
  return {works:works.map(normalize),mapFile:mapFile && normalize(mapFile),withdrawnIds:withdrawnIds.map(target),aliases};
}

// LJ-R49-WORK-ANCHORS: only the referenced optional geography travels with a work.
function anchorOf(id,row) {
  const refs = [...(row.related || []).filter(edge=>edge.kind==='within'), ...(row.parents || []),
    ...(row.containedBy || []), row.parentId];
  const parentIds = [...new Set(refs.map(ref=>typeof ref==='string' ? ref : ref?.id)
    .filter(id=>isOfficialPlaceNumber(id) && id!==row.id))];
  const point = row.coordinates;
  const longitude = Array.isArray(point) ? point[0] : point?.longitude;
  const latitude = Array.isArray(point) ? point[1] : point?.latitude;
  return { id, name:row.name || row.label, type:row.type || row.displayType || '地点',
    typeId:row.typeId || row.materialTypeId || row.typePathIds?.at(-1) || null,
    anchorRole:row.anchorRole || row.mapPriority || 'ordinary', coordinates:Number.isFinite(latitude) && Number.isFinite(longitude)
      ? {latitude,longitude} : null, regionCode:row.regionCode, adminNodeId:row.adminNodeId || null, parentIds };
}

export async function captureWorkAnchors(file, source, { requireAvailable = false } = {}) {
  if (!source?.reserveStatus && !file.reserveAnchors?.length) return file;
  const previous = new Map((file.reserveAnchors || []).flatMap(anchor =>
    [anchor.id,...(anchor.referenceIds || [])].map(id=>[id,anchor])));
  const needed = workReferenceIds(file.places), queue = [...needed], anchors = new Map();
  const required = workReferenceIds(file.places.map(row => row.name ? {...row,parentId:null} : row));
  const aliases = await source?.resolvePlaceAliases?.(queue) || {};
  for (let start=0; start<queue.length;) {
    const batch = queue.slice(start,start+48);
    start += batch.length;
    const found = await Promise.all(batch.map(async id=>{
      let anchor = previous.get(aliases[id] || id) || previous.get(id);
      const status = !anchor || requireAvailable ? await source?.reserveStatus?.(id) : null;
      if (status === 'installed') {
        const official = await source.basePlace(id);
        if (official) anchor = anchorOf(official.id,official);
      }
      if (!anchor && requireAvailable && required.has(id) && (status === 'uninstalled' || status === 'installed'))
        throw new Error('地点 ' + id + ' 缺少可随作品导出的资料，请先安装并启用对应地区「街角储备」');
      return anchor && {id,anchor};
    }));
    for (const {id,anchor} of found.filter(Boolean)) {
      let saved=anchors.get(anchor.id);
      if (!saved) {
        saved={...anchor};
        delete saved.referenceIds;
        anchors.set(anchor.id,saved);
      }
      if (id!==saved.id) (saved.referenceIds ||= []).push(id);
      for (const parent of anchor.parentIds) {
        required.add(parent);
        if (!needed.has(parent)) {
          needed.add(parent);
          queue.push(parent);
        }
      }
    }
  }
  const result = {...file};
  if (anchors.size) {
    result.schemaVersion = 2;
    result.reserveAnchors = [...anchors.values()];
  } else delete result.reserveAnchors;
  return result;
}

export function placeFromWorkAnchor(anchor) {
  const {parentIds,referenceIds,...fields} = anchor;
  return {...fields, parents:parentIds.map(id=>({id})), related:parentIds.map(id=>({id,kind:'within'}))};
}
