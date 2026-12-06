import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LegacyPack, RegionOutput, OLD_REVISION, pack, readJson, save, sha } from './region-v2-io.mjs';
import { compileMetro, isOldProjection, placeSpec } from './region-v2-places.mjs';

const version = 'v20261206.3';
const updatedAt = '2026-12-06T00:00:00+09:00';
const notice = '地区资源改用单层压缩。首都圈正式地点与选装街角地点使用同一套资料。';
const change = {version,title:'地区资料更新',details:notice};
function metadata(listing, coverage) {
  return {version:listing.id==='metro'?'SDQ20261206.3':listing.id==='metro-reserve'?'SDQ-JJ20261206.3':listing.version+'-v2',
    notice,updatedAt,changelog:[change,...(listing.changelog||[])],coverage};
}

export async function build(source, legacyRoot, outputRoot) {
  const baseline = readJson(path.join(legacyRoot,'catalog.json'));
  assert.equal(baseline.version,'v20261206.1');
  assert.notEqual(path.resolve(outputRoot),path.resolve(legacyRoot));
  const packages = [];
  for(const listing of baseline.packages) {
    const old = readJson(path.join(legacyRoot,listing.manifestUrl));
    const legacy = new LegacyPack(legacyRoot,old), output=new RegionOutput(outputRoot,listing.id);
    const fragment = {...old.nationalManifestFragment,canonicalPlaces:placeSpec(old.nationalManifestFragment.canonicalPlaces)};
    console.log('Converting',listing.id);
    let reserve, report, coreCoverage;
    if(listing.id==='metro') {
      const reserveOutput=new RegionOutput(outputRoot,'metro-reserve');
      const result=await compileMetro(source,legacy,output,reserveOutput);
      report=result.report;
      const [core,reserveLane]=result.countsByLane;
      const coverageOf=({sourcePlaces,structurePlaces,facilityPlaces,poiPlaces})=>({sourcePlaces,structurePlaces,facilityPlaces,poiPlaces});
      coreCoverage=coverageOf(core);
      fragment.canonicalPlaces=result.spec;
      fragment.mapAssetsPath='map-assets/metro/descriptor.json';
      for (const descriptor of [...fragment.regions,...fragment.views]) descriptor.mapAssetsPath=fragment.mapAssetsPath;
      const opt={id:'metro-reserve',name:'首都圈街角储备',optionalFor:'metro',dependencies:['metro'],regionCodes:[]};
      reserve=reserveOutput.finish(old,opt,{regions:[],views:[],canonicalPlaces:result.reserveSpec},
        metadata(opt,{adminUnitCount:report.districts,...coverageOf(reserveLane),description:'收录 '+report.reserve+' 个街角地点。'}));
    } else {
      assert.equal(old.nationalManifestFragment.canonicalPlaces.parts.length,0,'Unmigrated place source '+listing.id);
    }
    const resources = Object.keys(old.files).filter(name=>!isOldProjection(name));
    resources.sort((a,b)=>old.files[a].chunkId.localeCompare(old.files[b].chunkId)||a.localeCompare(b));
    const groups=new Map();
    for(const name of resources) {
      const district=/\/canonical\/(facility-site-geometries|living-area-geometries)\/(\d{5})\.json\.gz$/.exec(name);
      const road=/\/metro-roads\/(-?\d+)_(-?\d+)_(\d+)\.json\.gz$/.exec(name);
      const group=district ? district[1]+'-'+Math.floor(Number(district[2])/8)
        :road ? 'road-'+Math.floor(Number(road[1])/4)+'_'+Math.floor(Number(road[2])/4):null;
      let bytes=legacy.bytes(name);
      if(listing.id==='metro' && name==='data/runtime/runtime.json') {
        const runtime=JSON.parse(bytes), shared=readJson(path.join(source,'data/empty-runtime.json'));
        if(Object.hasOwn(runtime,'textConversion') && isDeepStrictEqual(runtime.textConversion,shared.textConversion)) {
          delete runtime.textConversion;
          bytes=pack(runtime);
          fragment.sharedRuntimeFields=['textConversion'];
          console.log('Reusing identical bundled textConversion');
        }
      }
      if (!group) output.raw(name,bytes);
      else {
        if (!groups.has(group)) groups.set(group,[]);
        groups.get(group).push([name,bytes]);
      }
    }
    for (const entries of groups.values()) output.group(entries.sort(([a],[b])=>a.localeCompare(b)));
    const coverage=report?{...old.coverage,...coreCoverage, sourceTotal:report.sourceRows,officialPlaces:report.official,
      reservePlaces:report.reserve,excludedPlaces:report.excluded,description:report.districts+' 个行政区，正式地点 '+report.official+' 个。'}:old.coverage;
    packages.push(output.finish(old,listing,fragment,metadata(listing,coverage)));
    if(reserve) packages.push(reserve);
  }
  const byId=new Map(packages.map(p=>[p.id,p]));
  function allChunks(p, map) {
    for (const dep of p.dependencies) allChunks(byId.get(dep),map);
    for (const block of p.chunks) map.set(block.sha256,block.bytes);
    return map;
  }
  for (const p of packages) p.downloadBytes=[...allChunks(p,new Map()).values()].reduce((a,b)=>a+b,0);
  const catalog={schemaVersion:2,version,updatedAt,notice,changelog:[change,...baseline.changelog],packages};
  catalog.contentSha256=sha(pack(catalog));
  save(path.join(outputRoot,'catalog.json'),pack(catalog));
  console.log(JSON.stringify(packages.map(({id,ownDownloadBytes,chunks})=>({id,bytes:ownDownloadBytes,blocks:chunks.length})),null,2));
}

export function legacyCatalog(legacyRoot, target) {
  const catalog=readJson(path.join(legacyRoot,'catalog.json'));
  const pinned='https://raw.githubusercontent.com/Girlsbandcry-lab/Living-Japan/'+OLD_REVISION+'/region-packs/';
  for (const p of catalog.packages) p.manifestUrl=new URL(p.manifestUrl,pinned).href;
  // The v1 catalog digest covers package content digests, which stay pinned.
  save(target,pack(catalog));
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [source,legacyRoot,outputRoot]=process.argv.slice(2);
  if(!source||!legacyRoot||!outputRoot) throw new Error('Usage: node build-region-v2.mjs SOURCE_CHECKOUT LEGACY_REGION_PACKS OUTPUT_REGION_PACKS_V2');
  await build(path.resolve(source),path.resolve(legacyRoot),path.resolve(outputRoot));
}
