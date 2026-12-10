import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { PublishedRegions } from './region-v2-maintain.mjs';
import { NATIONAL, RegionOutput, regionResourceReader, pack, readJson, save, sha } from './region-v2-io.mjs';
import { classifiedPackages, runtimePackage, compileRegionalPlaces, makeRegionView } from './national-place-packs.mjs';
import { finishMetro } from './national-metro-merge.mjs';
import { addApprovedNames } from './national-name-update.mjs';
import { readApprovedVolumes } from './approved-volumes.mjs';
import { rebuildCapitalDirectory } from './capital-directory-types.mjs';

export const version='JP20261209.1', updatedAt='2026-12-09T00:00:00+09:00';
const notice='八大区地点按行政区分表，首都圈与公共底图按需加载。';
const framework=readJson(new URL('../../data/region-framework.json',import.meta.url));
export function preserveResources(output, manifest, root, wanted=()=>true) {
  // Shared immutable blocks are copied once per release. Keep every member path in multi-resource blocks.
  output.flushDistricts();
  const selected=new Set(), generated=regionResourceReader(output.root), existing=regionResourceReader(root);
  for(const [logical,ref] of Object.entries(manifest.files)) {
    if(!wanted(logical)) continue;
    assert.ok(!/(^|\/)places-[^/]+\.json$/.test(logical),'Preview resource: '+logical);
    if(Object.hasOwn(output.files,logical)) {
      const current=output.files[logical];
      if (current.chunkId!==ref.chunkId || current.member!==ref.member) assert.deepEqual(generated(current),existing(ref),logical);
      continue;
    }
    output.files[logical]=ref;selected.add(ref.chunkId);
  }
  for(const block of manifest.chunks) {
    if(!selected.has(block.id))continue;
    const file=path.join(root,'chunks',block.id+'.gz'), dest=path.join(output.root,'chunks',block.id+'.gz');
    const bytes=readFileSync(file);
    assert.equal(bytes.length,block.bytes);assert.equal(sha(bytes),block.sha256);assert.equal(block.id,block.sha256);
    if(!existsSync(dest)){mkdirSync(path.dirname(dest),{recursive:true});copyFileSync(file,dest);}
    output.blocks.set(block.id,{...block,url:'../chunks/'+block.id+'.gz'});
  }
}

export function makeListing(out,base,listing,fragment,coverage=base.coverage) {
  return out.finish(base,listing,fragment,{version,updatedAt,notice,coverage,changelog:[{version,title:'全国地区资料',details:notice}]});
}

function national({base,entry,classified,geo,pilot,output,receipt,approved}) {
  const view=new PublishedRegions(base,entry);
  const users=view.manifests.get('metro').nationalManifestFragment.adminNodes;
  const geoCatalog=readJson(path.join(geo,'全国geo2目录.json'));
  const geoById=new Map(geoCatalog.packages.map(pkg=>[pkg.id,pkg]));
  const pilotCatalog=readJson(path.join(pilot,'catalog.json'));
  const pilotById=new Map(pilotCatalog.packages.map(pkg=>[pkg.id,pkg]));
  const pilotHashes=new Set();
  const returned=approved || [];
  const returns=new Map(returned.map(row=>[row.id,{...row}]));
  assert.equal(returns.size,returned.length);
  for(const row of returned)assert.ok(row.id && row.name?.trim() && row.source,'Approved name rows need an ID, name and source');
  const geoHashes=new Set(),registry=new Set(users.map(r=>r.id)),rows={},listings=[];
  const attachGeo=(id,out,fragment)=>{
    const primary=geoById.has(id),listing=primary?geoById.get(id):pilotById.get(id);
    if(!listing)return;
    const file=path.join(primary?geo:pilot,listing.manifestUrl),bytes=readFileSync(file);
    assert.equal(sha(bytes),listing.manifestSha256);
    const manifest=JSON.parse(bytes);
    preserveResources(out,manifest,path.dirname(path.dirname(file)));
    Object.assign(fragment,manifest.nationalManifestFragment);
    for(const b of manifest.chunks)(primary?geoHashes:pilotHashes).add(b.sha256);
  };
  const common=new RegionOutput(output,'common'),old=view.manifests.get('common'),fragment=structuredClone(old.nationalManifestFragment);
  preserveResources(common,old,base);attachGeo('common',common,fragment);
  fragment.adminNodes=users;
  listings.push(makeListing(common,old,view.listings.get('common'),fragment));
  for(const group of classifiedPackages) {
    const id=runtimePackage(group),original=view.manifests.get(id),listing={...view.listings.get(id)};
    if(id==='kanto')listing.name='北关东';
    const optionalListing={id:id+'-reserve',name:listing.name+'街角储备',regionCodes:listing.regionCodes,optionalFor:id,dependencies:[id]};
    const main=new RegionOutput(output,id),optional=new RegionOutput(output,optionalListing.id);
    preserveResources(main,original,base);
    const fragment=structuredClone(original.nationalManifestFragment);
    attachGeo(id,main,fragment);
    makeRegionView({id,name:listing.name,fragment,output:main,read:name=>view.resource(id,name)});
    const result=compileRegionalPlaces({name:group,zip:classified,admins:users,projection:framework.nationalManifest.projection,main,optional,registry,returns});
    fragment.canonicalPlaces=result.official;
    const coverage={...result.official.counts,adminUnitCount:result.official.placeTables.length,officialPlaces:result.audit.formal,reservePlaces:result.audit.reserve,
      description:listing.name+'正式地点 '+result.audit.formal+' 个。'};
    listings.push(makeListing(main,original,listing,fragment,coverage));
    listings.push(makeListing(optional,original,optionalListing,{regions:[],views:[],canonicalPlaces:result.reserve},
      {...result.reserve.counts,adminUnitCount:result.reserve.placeTables.length,reservePlaces:result.audit.reserve,description:listing.name+'选装地点 '+result.audit.reserve+' 个。'}));
    rows[id]=result.audit;console.log(id,result.audit.formal,result.audit.reserve);
  }
  const aggregate=Object.values(rows).reduce((s,r)=>{for(const k of Object.keys(r))s[k]=(s[k]||0)+r[k];return s;},{});
  assert.ok([...returns.values()].every(row=>row.used),'Some approved IDs are outside the official input');
  assert.deepEqual([aggregate.formal,aggregate.reserve,aggregate.coordinates,geoHashes.size],[140279,256753,397032,954]);
  assert.equal(pilotHashes.size,227);
  save(receipt,pack({listings,rows,aggregate,geoChunks:geoHashes.size,pilotLocalChunks:pilotHashes.size,approved:returned}));
}

export function finishCatalog(output,listings,{atomic=false,expectedCatalog}={}) {
  const byId=new Map(listings.map(p=>[p.id,p]));
  for(const listing of listings) {
    const all=new Map();
    function include(pkg) { for(const b of pkg.chunks)all.set(b.sha256,b.bytes);for(const id of pkg.dependencies)include(byId.get(id)); }
    include(listing);listing.downloadBytes=[...all.values()].reduce((a,b)=>a+b,0);
  }
  const catalog={schemaVersion:2,version,updatedAt,notice,changelog:[{version,title:'全国地区资料',details:notice}],packages:listings};
  catalog.contentSha256=sha(pack(catalog));
  const file=path.join(output,'catalog-reserve-delta.json');
  if(expectedCatalog)assert.equal(sha(pack(catalog)),sha(readFileSync(expectedCatalog)),'Full compilation differs from the checked candidate');
  if(atomic){save(file+'.pending',pack(catalog));renameSync(file+'.pending',file);}
  else save(file,pack(catalog));
  return catalog;
}
if(process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url) {
  const {values}=parseArgs({options:{...Object.fromEntries(['phase','base','entry','classified','geo','pilot','output','receipt','patches','authors','authorOutput','audit','schoolDecisions','expectedCatalog'].map(k=>[k,{type:'string'}])),volume:{type:'string',multiple:true}}});
  if(values.volume?.length)values.approved=await readApprovedVolumes(values.volume);
  for(const k of ['phase','output',...(values.phase==='names'?[]:['receipt'])])assert.ok(values[k],'Missing --'+k);
  if(values.phase==='national')national(values);
  else if(values.phase==='metro'){
    finishMetro(values,{makeListing,preserveResources,finishCatalog});
  }else if(values.phase==='names')addApprovedNames(values,{PublishedRegions,makeListing,preserveResources,finishCatalog,rebuildCapitalDirectory,projection:framework.nationalManifest.projection});
  else throw Error('Use --phase national, --phase metro or --phase names');
}
