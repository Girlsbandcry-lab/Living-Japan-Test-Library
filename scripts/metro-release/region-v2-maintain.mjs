import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { gzipSync,gunzipSync } from 'node:zlib';
import { decodePlaceRows,placeRevisions,revisedTableRows } from '../../src/regional-place-codec.js';
import { buildStationNameRules,createStationPresenter } from '../../src/station-presentation.js';
import { presentCatalogEntity } from '../../src/place-metadata.js';
import { surfaceNameOf,registeredActivationNames,surfaceContextActivationNames,storedPlaceNames } from '../../src/place-surface-names.js';
import { NATIONAL,pack,sha,readJson,save,RegionOutput,currentCatalogName,frozenCatalogName } from './region-v2-io.mjs';
import {encodeReserveRows} from './region-v2-encode.mjs';
import {placeSearchFields} from '../../src/regional-place-store.js';
import { searchTuple,searchBytes,writeTable,activationModeWithNames } from './region-v2-places.mjs';

function local(root,name) {
  const target=path.resolve(root,name);
  assert.ok(target.startsWith(path.resolve(root)+path.sep),'Resource outside release '+name);
  return target;
}
export class PublishedRegions {
  constructor(root,entry=currentCatalogName) {
    const catalog=typeof entry==='string'?readJson(local(root,entry)):entry;
    this.root=root;this.catalog=catalog;
    this.listings=new Map(catalog.packages.map(p=>[p.id,p]));
    this.manifests=new Map();this.blocks=new Map();
    for(const listing of catalog.packages) {
      const raw=fs.readFileSync(local(root,listing.manifestUrl));
      assert.equal(sha(raw),listing.manifestSha256);
      const manifest=JSON.parse(raw);
      assert.equal(manifest.schemaVersion,2);
      assert.equal(manifest.id,listing.id);
      this.manifests.set(manifest.id,manifest);
      for(const block of manifest.chunks) this.blocks.set(block.id,block);
    }
    this.core=this.manifests.get('metro').nationalManifestFragment.canonicalPlaces;
    this.reserve=this.manifests.get('metro-reserve').nationalManifestFragment.canonicalPlaces;
    this.tableByDistrict=new Map();
    for(const table of [...this.core.placeTables,...this.reserve.placeTables]) {
      this.tableByDistrict.set(table.districtCode+':'+Number(!!table.reserve),table);
    }
    this.locator=this.read('metro',this.core.placeLocatorPath);
    this.previousDelta=this.core.placeDeltaPath?this.read('metro',this.core.placeDeltaPath):{districts:{},removed:[]};
    const optional=this.reserve.placeDeltaPath?this.read('metro-reserve',this.reserve.placeDeltaPath):{};
    this.revisions=placeRevisions([this.previousDelta,optional]);
    this.deltas=this.revisions.byId;
    this.memo=new Map();
  }
  read(id,name) { return this.resource(id,NATIONAL+name); }
  resource(id,name) {
    const manifest=this.manifests.get(id),resource=manifest.files[name];
    assert.ok(resource,'Missing '+id+' '+name);
    const block=resource.chunkId, bytes=fs.readFileSync(local(this.root,'chunks/'+block+'.gz'));
    assert.equal(sha(bytes),block);
    const value=JSON.parse(gunzipSync(bytes));
    return resource.member===undefined?value:value[resource.member];
  }
  table(desc) {
    return decodePlaceRows(this.read(desc.reserve?'metro-reserve':'metro',desc.path));
  }
  effectiveTable(desc) {
    return revisedTableRows(this.read(desc.reserve?'metro-reserve':'metro',desc.path),desc,this.revisions);
  }
  location(key) {
    const id=this.locator.aliases[key]||key;
    if(this.deltas.has(id)) {
      const edit=this.deltas.get(id);
      if(edit) return {id,lane:edit.lane,district:edit.district};
    }
    if(!/^[0-9A-T][0-9A-Z]{4}$/.test(id)) return null;
    const n=parseInt(id,36),ranges=this.locator.spans;
    let low=0,high=ranges.length-1;
    while(low<=high) {
      const mid=(low+high)>>1,span=ranges[mid];
      if(n<span[0]) high=mid-1;
      else if(n>span[1]) low=mid+1;
      else return {id,lane:this.deltas.get(id)===null?2:span[3],district:this.locator.districts[span[2]]};
    }
    return null;
  }
  row(id) {
    const found=this.location(id);
    if(!found||found.lane===2) return null;
    const edit=this.deltas.get(found.id);
    if(edit) return edit.row;
    const desc=this.tableByDistrict.get(found.district+':'+found.lane);
    if(!this.memo.has(desc.path)) {
      if(this.memo.size>=8) this.memo.delete(this.memo.keys().next().value);
      this.memo.set(desc.path,new Map(this.table(desc).map(row=>[row.id,row])));
    }
    return this.memo.get(desc.path).get(found.id);
  }
}

export function extract(root,selection) {
  const view=new PublishedRegions(root),districts={};
  const seen=new Set();
  for(const key of selection.ids) {
    const record=view.row(key),place=view.location(key);
    assert.ok(record,'Unknown or excluded ID: '+key);
    if(seen.has(record.id)) continue;
    seen.add(record.id);
    const row=structuredClone(record);
    // A promotion explicitly retains the selected identity. Parent containers already reside in the mandatory core.
    (districts[place.district]||=[]).push(row);
  }
  return {districts,removed:[]};
}

const cmp=(a,b)=>a<b?-1:a>b?1:0;
const relationIds=row=>(row?.related||[]).filter(ref=>ref.kind==='within');
const groupById=rows=>{
  const byId=new Map();
  for(const row of rows) { if(!byId.has(row.id)) byId.set(row.id,[]); byId.get(row.id).push(row); }
  return byId;
};
function newModes(row,previous,old) {
  const sameWords=old && ['name','searchAliases','activationAliases','conditionalTriggers','fullNames','declaredFullNames','chainBrand','chainBrandAliases','surfaceNeedsContext']
    .every(key=>JSON.stringify(old[key])===JSON.stringify(row[key]));
  let rows;
  if(sameWords && ['regionCode','adminNodeId','kind','coordinates','activationParentIds'].every(key=>
    isDeepStrictEqual(old[key],row[key]))) return previous;
  if(sameWords) rows=previous.map(mode=>({...mode}));
  else {
    const fullNames=[...new Set([surfaceNameOf(row),...registeredActivationNames({...row,fullNames:storedPlaceNames(row)})].filter(Boolean))];
    const conditional=surfaceContextActivationNames(row);
    const lookupTerms=[...new Set([...fullNames,...conditional,row.chainBrand,...(row.chainBrandAliases||[])].filter(Boolean))];
    rows=[{id:row.id,name:row.name,nameSurfaceVersion:row.nameSurfaceVersion||1,fullNames,lookupTerms,
      ...(conditional.length&&{conditionalTriggers:conditional}),...(row.chainBrand&&{chainBrand:row.chainBrand}),
      ...(row.chainBrandAliases&&{chainBrandAliases:row.chainBrandAliases})}];
  }
  for(const record of rows) {
    record.kind=row.kind;record.regionCode=row.regionCode;record.adminNodeId=row.adminNodeId;
    if(row.activationParentIds) record.activationParentIds=row.activationParentIds;
    else delete record.activationParentIds;
    if(Number.isFinite(row.coordinates?.x)) record.xy=[row.coordinates.x,row.coordinates.y].map(n=>Math.round(n*1000)/1000);
    else delete record.xy;
  }
  return rows;
}
function copyImmutable(src,dest) {
  if(fs.existsSync(dest)) return;
  fs.mkdirSync(path.dirname(dest),{recursive:true});
  try { fs.linkSync(src,dest); }
  catch { fs.copyFileSync(src,dest,fs.constants.COPYFILE_EXCL); }
}
function withXY(row,projection) {
  const c=row.coordinates;
  if(c && !Number.isFinite(c.x) && Number.isFinite(c.longitude) && Number.isFinite(c.latitude)) {
    row.coordinates={...c,x:c.longitude*projection.xScale+projection.xOffset,y:c.latitude*projection.yScale+projection.yOffset};
  }
  return row;
}
function descriptors(view) { return [...view.core.placeTables,...view.reserve.placeTables]; }
function compactLocator(locator,state,removed) {
  const keys=new Map();
  for(const [lo,hi,di,lane] of locator.spans) for(let id=lo;id<=hi;id++) keys.set(id,[di,lane]);
  const districtIndex=new Map(locator.districts.map((code,i)=>[code,i])),cross=new Map();
  for(const [id,{district,lane,row}] of state) {
    keys.set(parseInt(id,36),[districtIndex.get(district),lane]);
    for(const ref of relationIds(row)) {
      const parent=state.get(ref.id);
      if(parent && parent.district!==district) {
        if(!cross.has(ref.id)) cross.set(ref.id,new Set());
        cross.get(ref.id).add(district);
      }
    }
  }
  for(const id of removed) {
    const found=keys.get(parseInt(id,36));
    if(found) found[1]=2;
  }
  const spans=[];
  for(const [id,[district,lane]] of [...keys].sort(([a],[b])=>a-b)) {
    const last=spans.at(-1);
    if(last && last[1]+1===id && last[2]===district && last[3]===lane) last[1]=id;
    else spans.push([id,id,district,lane]);
  }
  return {...locator,spans,crossDistricts:Object.fromEntries([...cross].map(([id,ds])=>[id,[...ds].sort()]))};
}

function applyEdits(view,patch,projection) {
  const state=new Map(),base=new Map();
  for(const desc of descriptors(view)) for(const row of view.table(desc)) {
    const item={row,district:desc.districtCode,lane:Number(Boolean(desc.reserve))};
    assert.ok(!state.has(row.id),'Duplicate base ID '+row.id);
    state.set(row.id,item);base.set(row.id,item);
  }
  const previous=new Map(view.deltas),edits=new Map(previous);
  const requested=new Set(),ids=new Set(view.locator.districts);
  const admin=new Set(view.manifests.get('metro').nationalManifestFragment.adminNodes.map(a=>a.id));
  for(const id of patch.removed||[]) {
    assert.ok(state.has(id)||previous.has(id),'Unknown removed ID '+id);
    assert.ok(!requested.has(id));requested.add(id);edits.set(id,null);
  }
  for(const [lane,groups] of [patch.districts,patch.reserveDistricts].entries()) for(const [district,rows] of Object.entries(groups||{})) {
    assert.ok(ids.has(district),'Unknown district '+district);
    const desc=view.tableByDistrict.get(district+':0');
    for(const row of rows) {
      assert.ok(/^[0-9A-T][0-9A-Z]{4}$/.test(row.id) && row.name,'Incomplete official row');
      assert.ok(!admin.has(row.id)&&!Object.hasOwn(view.locator.aliases,row.id),'Reserved administrative or retired alias ID '+row.id);
      assert.ok(!requested.has(row.id),'Conflicting operations '+row.id);requested.add(row.id);
      assert.ok(desc.adminNodeIds.includes(row.adminNodeId)&&desc.regionCodes.includes(row.regionCode),'Administrative home mismatch '+row.id);
      const copy=structuredClone(row);
      if(lane && copy.coordinates) {
        const c=copy.coordinates;
        if(c.x===c.longitude*projection.xScale+projection.xOffset && c.y===c.latitude*projection.yScale+projection.yOffset) {
          delete c.x;delete c.y;
        }
      }
      edits.set(row.id,{district,lane,row:lane?copy:withXY(copy,projection)});
    }
  }
  const parents=new Set(),touched=new Set();
  for(const [id,edit] of edits) {
    const old=base.get(id);
    if(old) { touched.add(old.district); for(const ref of relationIds(old.row)) parents.add(ref.id); }
    if(!edit) { state.delete(id);continue; }
    if(edit.row.parents) {
      const listed=(edit.row.related||[]).filter(r=>r.kind!=='within');
      const original=new Map(relationIds(edit.row).map(r=>[r.id,r]));
      for(const ref of edit.row.parents) {
        const data=typeof ref==='string'?{id:ref}:ref;
        listed.push({...original.get(data.id),...data,kind:'within'});
      }
      edit.row.related=listed;
      delete edit.row.parents;
    }
    parents.add(id);for(const ref of relationIds(edit.row)) parents.add(ref.id);
    touched.add(edit.district);
    state.set(id,edit);
  }
  const children=new Map(), parentNodes=new Map();
  for(const [id,{row,lane}] of state) {
    for(const ref of relationIds(row)) {
      const owner=state.get(ref.id);
      assert.ok(owner?.lane===0||admin.has(ref.id),'Missing official owner '+id+' -> '+ref.id);
      if(!lane && parents.has(ref.id)) {
        if(!children.has(ref.id)) children.set(ref.id,[]);
        children.get(ref.id).push({id,kind:'contains',...(ref.membershipKind&&{membershipKind:ref.membershipKind})});
      }
      if(owner && lane===0) {
        if(!parentNodes.has(id)) parentNodes.set(id,[]);
        parentNodes.get(id).push(ref.id);
      }
    }
  }
  const done=new Set(),visiting=new Set();
  function visit(id) {
    if(done.has(id)) return;
    assert.ok(!visiting.has(id),'Parent cycle at '+id);
    visiting.add(id);for(const parent of parentNodes.get(id)||[]) visit(parent);
    visiting.delete(id);done.add(id);
  }
  for(const id of parentNodes.keys()) visit(id);
  for(const id of parents) {
    const item=state.get(id);
    if(!item) continue;
    const original=item.row,existing=(original.related||[]).filter(ref=>ref.kind==='contains');
    const existingById=new Map(existing.map(ref=>[ref.id,ref]));
    const actual=(children.get(id)||[]).map(ref=>existingById.get(ref.id)||ref);
    const order=new Map(existing.map((ref,i)=>[ref.id,i]));
    actual.sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity)||cmp(a.id,b.id));
    if(JSON.stringify(existing)===JSON.stringify(actual)) continue;
    const row={...original,related:[...(original.related||[]).filter(ref=>ref.kind!=='contains'),...actual],
      childCount:actual.length,hasChildren:Boolean(actual.length)};
    state.set(id,{...item,row});edits.set(id,{...item,row});touched.add(item.district);
  }
  const changedLanes=new Set();
  for(const [id,edit] of edits) {
    const prior=base.get(id);
    if(prior) changedLanes.add(prior.district+':'+prior.lane);
    if(edit) changedLanes.add(edit.district+':'+edit.lane);
  }
  return {state,base,edits,touched,requested,changedLanes};
}

export function effectiveModes(view,patch,result) {
  const old=groupById(view.read('metro',view.core.placeActivationPath).rows);
  const explicit=groupById(patch.activationRows||[]),prior=groupById(view.previousDelta.activationRows||[]);
  const updated=new Map(old),delta=[];
  for(const [id,edit] of result.edits) {
    if(!edit || edit.lane===1) { updated.delete(id);continue; }
    const base=result.base.get(id);
    const priorRow=view.deltas.has(id)?view.deltas.get(id)?.row:base?.lane===0?base.row:null;
    const modes=(explicit.get(id)||newModes(edit.row,prior.get(id)||old.get(id)||[],priorRow))
      .map(mode=>activationModeWithNames(mode,edit.row));
    for(const row of modes) {
      assert.equal(row.id,id);assert.ok(!Object.hasOwn(row,'originalName'));
      assert.equal(row.name,edit.row.name,'Activation name disagrees with row '+id);
    }
    updated.set(id,modes);delta.push(...modes);
  }
  for(const id of explicit.keys()) assert.ok(result.edits.get(id)?.lane===0,'Activation row without official update '+id);
  return {delta,all:[...updated.values()].flat().sort((a,b)=>cmp(a.id,b.id))};
}

function placePresentation(view) {
  const labels=new Map(view.core.categories.map(c=>[c.id,c.name]));
  const runtime=view.resource('metro','data/runtime/runtime.json');
  const stationPresenter=createStationPresenter(buildStationNameRules(runtime));
  const present=row=>{
    const shown=stationPresenter(row);
    return shown?.displayType==='铁路车站'?shown:presentCatalogEntity(shown,{placeMetadata:runtime.placeMetadata});
  };
  return {labels,present};
}

function outputEdition(view,dest,patch,mode,result,activation,delta,projection,presentation) {
  const catalog=structuredClone(view.catalog);
  const metro=view.manifests.get('metro'),reserve=view.manifests.get('metro-reserve');
  const now=patch.updatedAt||new Date().toISOString();
  const version=patch.version||view.catalog.version+'+'+sha(pack(patch)).slice(0,10);
  assert.notEqual(version,view.catalog.version);
  const manifests=[structuredClone(metro),structuredClone(reserve)], writers=manifests.map(m=>new RegionOutput(dest,m.id));
  const [coreSpec,reserveSpec]=manifests.map(m=>m.nationalManifestFragment.canonicalPlaces);
  const stockSearch=[view.read('metro',view.core.placeSearchPath),view.read('metro-reserve',view.reserve.placeSearchPath)];
  const {labels,present}=presentation;
  const lanes=[new Map(),new Map()],coverage=[0,1].map(()=>({sourcePlaces:0,structurePlaces:0,poiPlaces:0,facilityPlaces:0,located:0,relatedEdges:0}));
  let officialEdges=0;
  for(const {district,lane,row} of result.state.values()) {
    if(!lane) officialEdges+=relationIds(row).length;
    const laneMap=lanes[lane];
    if(!laneMap.has(district)) laneMap.set(district,[]);
    laneMap.get(district).push(row);
    const c=coverage[lane];c[row.source?.namespace==='overture'?'sourcePlaces':'structurePlaces']++;
    if(row.kind==='poi') c.poiPlaces++; if(row.kind==='facility') c.facilityPlaces++;
    if(Number.isFinite(row.coordinates?.longitude)&&Number.isFinite(row.coordinates?.latitude)) c.located++;
    c.relatedEdges+=(row.related||[]).length;
  }
  const locator=compactLocator(view.locator,result.state,[...result.edits].filter(([,edit])=>!edit).map(([id])=>id));
  const updateDesc=(spec,original,output,lane)=>{
    const byDistrict=new Map(spec.placeTables.map(d=>[d.districtCode,d]));
    const adminSet=new Set(metro.nationalManifestFragment.adminNodes.map(row=>row.id));
    for(const district of result.touched) {
      if(!result.changedLanes.has(district+':'+lane)) continue;
      const old=byDistrict.get(district)||view.tableByDistrict.get(district+':0');
      const originalDirect=new Set(Object.values(old.adminDirectIds||{}).flat());
      const list=lanes[lane].get(district)||[];
      const direct=Object.fromEntries(old.adminNodeIds.map(id=>[id,[]]));
      for(const row of list) {
        const base=result.base.get(row.id)?.row;
        const same=base && result.base.get(row.id).lane===lane && base.adminNodeId===row.adminNodeId && JSON.stringify(relationIds(base))===JSON.stringify(relationIds(row));
        if(same ? originalDirect.has(row.id):!relationIds(row).length||relationIds(row).some(ref=>adminSet.has(ref.id))) direct[row.adminNodeId].push(row.id);
      }
      const target={placeTables:[]}, desc={...old,adminDirectIds:direct};
      if(!list.length) {
        byDistrict.delete(district);
        if(mode==='compact' && old.path) delete original.files[NATIONAL+old.path];
        continue;
      }
      // The hot edition changes effective directory counts while retaining the installed base blocks.
      if(mode==='hot') {
        const prior=byDistrict.get(district);
        if(!prior) {
          desc.path='canonical/place-tables/'+(lane?'reserve/':'official/')+district+'.json.gz';
          desc.reserve=Boolean(lane);
          output.json(desc.path,{rows:[]});
        }
        const bounds=[Infinity,Infinity,-Infinity,-Infinity];
        const extend=(x,y)=>{if(Number.isFinite(x)&&Number.isFinite(y)) {
          bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
        }};
        for(const row of list) {
          const point=withXY({...row},projection).coordinates;
          extend(point?.x,point?.y);extend(row.displayAnchorCoordinates?.x,row.displayAnchorCoordinates?.y);
          if(row.livingAreaBounds) {const [x,y,x2,y2]=row.livingAreaBounds;extend(x,y);extend(x2,y2);}
        }
        byDistrict.set(district,{...(prior||desc),bounds:Number.isFinite(bounds[0])?bounds:null,count:list.length,
          adminDirectIds:direct,adminCounts:Object.fromEntries(Object.entries(direct).map(([k,v])=>[k,v.length]))});
        continue;
      }
      const copy=list.map(row=>withXY({...row},projection));
      writeTable(district,copy,Boolean(lane),output,target,desc);
      byDistrict.set(district,target.placeTables[0]);
    }
    spec.placeTables=[...byDistrict.values()].sort((a,b)=>cmp(a.districtCode,b.districtCode));
    const count=coverage[lane];
    spec.counts={...spec.counts,...count,canonicalPlaces:count.sourcePlaces+count.structurePlaces};
  };
  for(const writer of writers) writer.district=(_code,name,bytes)=>writer.raw(name,bytes);
  updateDesc(coreSpec,manifests[0],writers[0],0);updateDesc(reserveSpec,manifests[1],writers[1],1);
  if(mode==='hot') {
    coreSpec.placeDeltaPath='canonical/place-tables/current-delta.json.gz';
    writers[0].json(coreSpec.placeDeltaPath,delta[0]);
    if(Object.keys(delta[1].reserveDistricts).length) {
      reserveSpec.placeDeltaPath='canonical/place-tables/current-reserve-delta.json.gz';
      writers[1].json(reserveSpec.placeDeltaPath,delta[1]);
    } else if(reserveSpec.placeDeltaPath) {
      delete manifests[1].files[NATIONAL+reserveSpec.placeDeltaPath];delete reserveSpec.placeDeltaPath;
    }
  } else {
    for(const [lane,spec] of [coreSpec,reserveSpec].entries()) {
      if(spec.placeDeltaPath) delete manifests[lane].files[NATIONAL+spec.placeDeltaPath];
      delete spec.placeDeltaPath;
    }
    writers[0].json(coreSpec.placeLocatorPath,locator);
    writers[0].json(coreSpec.placeActivationPath,{rows:activation.all});
    for(let lane=0;lane<2;lane++) {
      const kept=stockSearch[lane].rows.filter(([id])=>!result.edits.has(id));
      for(const edit of result.edits.values()) if(edit?.lane===lane) kept.push(searchTuple(edit.row,present(edit.row),labels));
      writers[lane].raw(NATIONAL+(lane?reserveSpec:coreSpec).placeSearchPath,searchBytes(kept));
    }
  }
  const counts=coverage.map(c=>c.sourcePlaces+c.structurePlaces);
  coreSpec.counts.activeForwardEdges=officialEdges;
  coreSpec.counts.reservePlaces=counts[1];coreSpec.counts.excludedPlaces=locator.spans.reduce((n,[lo,hi,,lane])=>n+(lane===2?hi-lo+1:0),0);
  for(let lane=0;lane<2;lane++) {
    const writer=writers[lane],m=manifests[lane],listing=catalog.packages.find(p=>p.id===m.id);
    Object.assign(m.files,writer.files);
    const reachable=new Set(Object.values(m.files).map(f=>f.chunkId));
    const blocks=new Map([...m.chunks.map(c=>[c.id,c]),...writer.blocks]);
    m.chunks=[...reachable].map(id=>blocks.get(id)).sort((a,b)=>cmp(a.id,b.id));
    const {located,relatedEdges,...stats}=coverage[lane];
    const packageVersion=patch.packageVersions?.[m.id]||version;
    const change={version:packageVersion,title:'地区地点更新',details:patch.notice||'更新正式地点及其归属。'};
    Object.assign(m,{version:packageVersion,updatedAt:now,notice:change.details,changelog:[change,...m.changelog],
      coverage:{...m.coverage,...stats,description:(lane?'街角储备 ':'正式地点 ')+counts[lane]+' 个。',
        ...(!lane&&{officialPlaces:counts[0],reservePlaces:counts[1],excludedPlaces:coreSpec.counts.excludedPlaces})}});
    delete m.contentSha256;m.contentSha256=sha(pack(m));
    const bytes=pack(m),digest=sha(bytes),manifestUrl='manifests/'+digest+'.json';
    save(local(dest,manifestUrl),bytes);
    Object.assign(listing,{version:packageVersion,updatedAt:now,notice:m.notice,changelog:m.changelog,coverage:m.coverage,contentSha256:m.contentSha256,
      manifestSha256:digest,manifestUrl,chunks:m.chunks.map(({sha256,bytes})=>({sha256,bytes})),
      ownDownloadBytes:m.chunks.reduce((n,c)=>n+c.bytes,0)});
  }
  const packages=new Map(catalog.packages.map(p=>[p.id,p]));
  function dependencies(id,blocks) {
    const p=packages.get(id);
    for(const dep of p.dependencies) dependencies(dep,blocks);
    for(const c of p.chunks) blocks.set(c.sha256,c.bytes);
  }
  for(const p of packages.values()) {
    if(!fs.existsSync(local(dest,p.manifestUrl))) copyImmutable(local(view.root,p.manifestUrl),local(dest,p.manifestUrl));
    const all=new Map();dependencies(p.id,all);p.downloadBytes=[...all.values()].reduce((x,y)=>x+y,0);
    for(const {sha256:id} of p.chunks) {
      const name='chunks/'+id+'.gz';
      if(!fs.existsSync(local(dest,name))) copyImmutable(local(view.root,name),local(dest,name));
    }
  }
  Object.assign(catalog,{version,updatedAt:now,notice:patch.notice||'更新正式地点及其归属。'});
  delete catalog.contentSha256;catalog.contentSha256=sha(pack(catalog));
  return catalog;
}

// Both feeds share content-addressed files. A new edition republishes the previous program's catalog byte for byte.
function retainFrozenCatalog(root,dest) {
  const raw=fs.readFileSync(local(root,frozenCatalogName));
  assert.equal(sha(raw),'3681755938d5d3b113c51e0b550477fc795bafe0d12032fcc83022a3bf812638','The v20261206.3 catalog must remain byte-identical');
  const frozen=JSON.parse(raw);
  for(const pkg of frozen.packages) {
    copyImmutable(local(root,pkg.manifestUrl),local(dest,pkg.manifestUrl));
    for(const {sha256} of pkg.chunks) {
      const name='chunks/'+sha256+'.gz';
      copyImmutable(local(root,name),local(dest,name));
    }
  }
  save(local(dest,frozenCatalogName),raw);
}

export function publish(root,patch,destination,{compact=false,inputCatalog=currentCatalogName}={}) {
  const dest=path.resolve(destination);
  assert.notEqual(path.resolve(root),dest);
  assert.ok(!fs.existsSync(dest)||!fs.readdirSync(dest).length,'Choose an empty release destination');
  const view=new PublishedRegions(root,inputCatalog);
  const projection=readJson(fileURLToPath(new URL('../../data/region-framework.json',import.meta.url))).nationalManifest.projection;
  const result=applyEdits(view,patch,projection),activation=effectiveModes(view,patch,result);
  assert.ok(result.requested.size||compact,'No updates');
  const core={districts:{},removed:[],activationRows:activation.delta},reserve={reserveDistricts:{}},groups=new Map();
  for(const [id,edit] of result.edits) {
    if(!edit) core.removed.push(id);
    else if(!edit.lane) (core.districts[edit.district]||=[]).push(edit.row);
    else {
      if(!groups.has(edit.district)) groups.set(edit.district,[]);
      groups.get(edit.district).push(edit.row);
      ((core.reserveIds||={})[edit.district]||=[]).push(id);
    }
  }
  for(const [district,rows] of groups) reserve.reserveDistricts[district]=encodeReserveRows(rows);
  const delta=[core,reserve];
  const presentation=placePresentation(view);
  for(const edit of result.edits.values()) if(edit) {
    const fields=placeSearchFields(edit.row,presentation.present(edit.row),presentation.labels);
    if(!isDeepStrictEqual(fields,placeSearchFields(edit.row,edit.row,presentation.labels)))
      (delta[edit.lane].searchFields||={})[edit.row.id]=fields;
  }
  const changedBlocks=new Set();
  for(const key of result.changedLanes) {
    const desc=view.tableByDistrict.get(key);
    if(!desc) continue;
    const id=desc.reserve?'metro-reserve':'metro';
    changedBlocks.add(view.manifests.get(id).files[NATIONAL+desc.path].chunkId);
  }
  const replacementBytes=[...changedBlocks].reduce((n,id)=>n+view.blocks.get(id).bytes,0);
  const defaultDeltaBytes=gzipSync(pack(core),{level:7}).length;
  const reserveDeltaBytes=groups.size?gzipSync(pack(reserve),{level:7}).length:0;
  const deltaBytes=defaultDeltaBytes+reserveDeltaBytes;
  const mode=compact||result.touched.size<=1||deltaBytes>=Math.min(1500000,replacementBytes)?'compact':'hot';
  if(mode==='compact') activation.all=activation.all.map(record=>result.edits.has(record.id) ? record :
    activationModeWithNames(record,result.state.get(record.id)?.row));
  const catalog=outputEdition(view,dest,patch,mode,result,activation,delta,projection,presentation);
  const candidate=new PublishedRegions(dest,catalog);
  for(const [id,edit] of result.edits) {
    const actual=candidate.row(id);
    if(!edit) assert.equal(actual,null);
    else assert.deepEqual(actual,edit.row,'Effective identity failed before catalog switch: '+id);
  }
  const checkModes=mode==='compact'?candidate.read('metro',candidate.core.placeActivationPath).rows
    :[...view.read('metro',view.core.placeActivationPath).rows.filter(row=>!result.edits.has(row.id)),...candidate.previousDelta.activationRows];
  const signatures=rows=>rows.map(row=>JSON.stringify(row)).sort();
  assert.deepEqual(signatures(checkModes),signatures(activation.all));
  if(fs.existsSync(path.join(view.root,'audit'))) fs.cpSync(path.join(view.root,'audit'),path.join(dest,'audit'),{recursive:true});
  const report={mode,districts:[...result.touched].sort(),editedIds:result.edits.size,defaultDeltaBytes,reserveDeltaBytes,deltaBytes,replacementBytes,version:catalog.version};
  const auditFile=path.join(dest,'audit','metro-summary.json');
  if(fs.existsSync(auditFile)) {
    const file=path.join(dest,'audit','metro-exclusions.json.gz');
    const exclusions=JSON.parse(gunzipSync(fs.readFileSync(file)));
    const rows=new Map(exclusions.rows.map(row=>[row[0],row]));
    for(const [id,edit] of result.edits) {
      if(edit) rows.delete(id);
      else if(!rows.has(id)) {
        const row=result.base.get(id)?.row || view.deltas.get(id)?.row;
        assert.ok(row,'Missing removed place '+id);
        rows.set(id,[id,patch.exclusionReasons?.[id]||'维护移除',row.classificationId]);
      }
    }
    exclusions.rows=[...rows.values()].sort((a,b)=>cmp(a[0],b[0]));
    const summary=readJson(auditFile),counts=candidate.core.counts;
    Object.assign(summary,{official:counts.canonicalPlaces,reserve:counts.reservePlaces,excluded:rows.size,
      additionalProtected:counts.canonicalPlaces-summary.sampleOfficial,officialVocabularyRows:activation.all.length});
    assert.equal(counts.excludedPlaces,rows.size);
    const effectiveLocator=compactLocator(view.locator,result.state,core.removed);
    summary.spans=effectiveLocator.spans.length;
    save(file,gzipSync(pack(exclusions)));
    save(auditFile,pack(summary));
  }
  save(path.join(dest,'audit','latest-update.json'),pack(report));
  assert.notEqual(currentCatalogName,frozenCatalogName);
  retainFrozenCatalog(view.root,dest);
  save(local(dest,currentCatalogName),pack(catalog));
  return report;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [command,root,input,out,...options]=process.argv.slice(2);
  if(command==='extract') {
    assert.ok(!fs.existsSync(out),'Choose a new output file');
    save(out,pack(extract(root,readJson(input))));
  } else if(command==='apply') console.log(publish(root,readJson(input),out,{compact:options.includes('--compact')}));
  else throw new Error('Use extract REGION_PACKS_V2 SELECTION.json NEW_EDITS.json or apply REGION_PACKS_V2 EDITS.json NEW_RELEASE_DIR [--compact]');
}
