import {spatialCategoryId} from './legacy-spatial-ids.js';
import {sharedPlaceTypePath} from './place-taxonomy-v3.js';

// LJ-R49-MAP-ASSETS: display data is owned by the region, with no program-side content digest.
export function createRegionalMapResources({index,read,filterIds}) {
  const descriptors = new Map([...(index.views || []),...(index.regions || [])]
    .filter(view=>view.mapAssetsPath).map(view=>[view.code,view.mapAssetsPath]));
  const pending = new Map();
  const members = new Map(), districts = new Map();
  const onlyDescriptor = new Set(descriptors.values()).size === 1 ? descriptors.values().next().value : null;
  function saved(key,load) {
    if (!pending.has(key)) pending.set(key,load().catch(error=>{
      pending.delete(key);
      throw error;
    }));
    return pending.get(key);
  }
  const config = code => {
    const path = code == null ? onlyDescriptor : descriptors.get(code);
    return path ? saved(path,()=>read(path)) : null;
  };
  async function select(code,choose,convert=value=>value) {
    const asset = await config(code);
    const path = asset && choose(asset);
    return path ? saved(path,async()=>convert(await read(path))) : null;
  }
  async function filteredMembers(groups) {
    if (!filterIds) return groups;
    const ids = await filterIds([...new Set(Object.values(groups).flat())]);
    return Object.fromEntries(Object.entries(groups).map(([id,children])=>[id,children.filter(child=>ids.has(child))]));
  }
  return {
    has:code=>descriptors.has(code),
    config,members,districts,
    curated:code=>select(code,resource=>resource.curated),
    placeDirectory:code=>select(code,resource=>resource.medium?.directory,async value=>{
      const children = await filteredMembers(value.children);
      const places = {};
      for (const [id,facts] of Object.entries(value.places)) {
        const entry = facts.slice();
        if (entry[2]) entry[2] = spatialCategoryId(entry[2]);
        if (entry[6]) entry[6] = sharedPlaceTypePath(entry[6]);
        places[id] = entry;
      }
      const counts = {...value.counts};
      for (const [id,ids] of Object.entries(children)) {
        counts[id] = ids.length;
        if (places[id] && places[id][4] !== ids.length) {
          places[id][4] = ids.length;
        }
      }
      return {...value,places,counts,children};
    }),
    overviewFacilities:code=>select(code,resource=>resource.medium?.facilities,async value=>
      new Map(Object.entries(await filteredMembers(value.members)))),
    overviewMemberPositions:code=>select(code,resource=>resource.medium?.positions,value=>id=>{
      const point = value.positions[id];
      if (!Array.isArray(point)) return point;
      const [x,y,longitude,latitude,type] = point;
      return {x,y,longitude,latitude,...value.coordinateTypes[type]};
    }),
    clear() { pending.clear(); members.clear(); districts.clear(); },
  };
}
