// HD-STUDIO-GEO · 与本体共用已启用的目录。地点按选中的区读取，街角储备只查点到的那一项。
import {createRegionalPlaceStore} from '../../src/regional-place-store.js';
import {projectCoordinates} from '../../src/catalog.js';
import {regionPackName} from '../../src/region-pack-labels.js';

export const coreRoot=new URL('../../',import.meta.url);
export function regionKey(source){
  return source?.version??JSON.stringify(source?.snapshot.manifests.map(m=>[m.id,m.version,m.contentSha256])||[]);
}
const fields=['id','name','parentId','kind','type','label','displayType','regionCode','adminNodeId','adminPath','coordinates','related','nameSurfaceVersion','officialCode','subtype','materialTypeId'];
const summary=row=>Object.fromEntries(fields.filter(k=>row[k]!==undefined).map(k=>[k,row[k]]));

// 区表留在本体；工程只拿一份精简行，选中与否、显示顺序都留在制作台。
export function publicPlaceReader({index,readJson,peek}){
  const store=createRegionalPlaceStore({spec:index.canonicalPlaces||{},adminNodes:index.adminNodes,
    read:path=>readJson('data/national/'+path),project:point=>projectCoordinates(point,index.projection)});
  return {
    reference:store.reference,
    peekTable:store.peekPublic,
    async rows(path){
      const rows=await peek?.(path) || (await store.readTable(path)).rows;
      return structuredClone(rows.map(summary));
    },
    async resolve(id){
      const row=await store.resolve(id);
      return row&&structuredClone(summary(row));
    }
  };
}

export function district(source){
  const {index={},snapshot}=source||{};
  const activePackIds=snapshot?.activePackIds||[];
  const regions=(index.regions||[]).filter(r=>r.available&&activePackIds.includes(r.packageId));
  const regionNames=new Map(regions.map(r=>[r.code,r.name]));
  const allNodes=new Map((index.adminNodes||[]).map(n=>[n.id,n]));
  const adminNodes=[...allNodes.values()].filter(n=>!n.regionCode||regionNames.has(n.regionCode)).map(summary);
  const nodes=new Map(adminNodes.map(n=>[n.id,n]));
  const spec=index.canonicalPlaces||{},tables=new Map(),areaByPath=new Map();
  for(const desc of spec.placeTables||[]){
    if(!desc.reserve)tables.set(desc.districtCode,desc);
    areaByPath.set(desc.path,desc.districtCode);
  }
  const store=source&&(source.places||publicPlaceReader(source));
  const districts=[];
  for(const {id,name,adminPath,regionCode,officialCode:code} of adminNodes){
    if(!tables.has(code))continue;
    const parents=(adminPath||[]).map(k=>nodes.get(k)).filter(n=>n&&n.kind!=='country');
    const path=[...parents.map(n=>n.name),name].join(' / ');
    districts.push({id,name,path,code,regionCode,regionName:regionNames.get(regionCode)});
  }
  districts.sort((a,b)=>a.code.localeCompare(b.code));
  const byId=new Map(districts.map(d=>[d.id,d])),byCode=new Map(districts.map(d=>[d.code,d]));
  const loaded=new Map(),seen=new Map(),rows=[];
  function remember(row){
    if(!seen.has(row.id)){
      seen.set(row.id,row);
      rows.push(row);
    }
    return seen.get(row.id);
  }
  async function loadDistrict(id){
    const area=byId.get(id);
    if(!area)return [];
    if(!loaded.has(id)){
      const request=store.rows(tables.get(area.code).path).then(items=>items.map(remember))
        .catch(error=>{loaded.delete(id);throw error;});
      loaded.set(id,request);
    }
    return loaded.get(id);
  }
  async function locate(id){
    if(!source||allNodes.has(id))return null;
    const ref=await store.reference(id);
    const area=ref&&byCode.get(areaByPath.get(ref.path));
    if(!area)return null;
    if(tables.get(area.code)?.path===ref.path){
      await loadDistrict(area.id);
      const row=seen.get(ref.id);
      return row?{area:area.id,row}:null;
    }
    const row=await store.resolve(id);
    return row?{area:area.id,row:remember(row)}:null;
  }
  function missing(id){
    const node=allNodes.get(id),packId=index.regionPackageIds?.[node?.regionCode];
    const pack=regionPackName(packId);
    const message=pack&&!activePackIds.includes(packId)?'请先下载并启用「'+pack+'」'+(node?.name?'，再使用'+node.name:'')+'。'
      :'请在「管理地区资料包」中核对所需地区和街角储备是否已下载并启用。';
    return Object.assign(Error(message),{needsRegions:true,packId});
  }
  const has=id=>nodes.has(id)||seen.has(id);
  return {source,rows,adminNodes,regions,districts,loadDistrict,locate,missing,has,activePackIds,
    regionNames:[...new Set(regions.filter(r=>r.code!=='00').map(r=>regionPackName(r.packageId)||r.groupName||r.name))]};
}
