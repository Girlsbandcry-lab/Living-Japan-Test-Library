import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {gunzipSync} from 'node:zlib';
import {PublishedRegions} from './region-v2-maintain.mjs';
import {decodePlaceRows} from '../../src/regional-place-codec.js';
import {prepareSearchFields} from '../../src/search-text.js';
import {IN_PLACE_TAXONOMY_V3,EX_PLACE_TAXONOMY_V3,canonicalPlaceTypeNode} from '../../src/place-taxonomy-v3.js';
import {applyCapitalPlaceDirectory} from '../../src/capital-map-directory.js';
import {archivedOnlyPlaceName,normalizeSurfacePlaceEntity,storedPlaceNames} from '../../src/place-surface-names.js';
import {createMapContentLibrary} from '../../src/map-content-library.js';
import {pack,sha,readJson,save,NATIONAL} from './region-v2-io.mjs';
import {classifiedPackages,runtimePackage,zipJson,acceptedWords} from './national-place-packs.mjs';
import {readApprovedVolumes} from './approved-volumes.mjs';

const {values:v}=parseArgs({options:{...Object.fromEntries(['output','base','entry','classified','geo','pilot','authors','derived','audit','report'].map(k=>[k,{type:'string'}])),volume:{type:'string',multiple:true}}});
const publication=new PublishedRegions(v.output,'catalog-reserve-delta.json'),old=new PublishedRegions(v.base,v.entry);
const hashes=new Set(),manifests=new Set(),owner=new Map(),allIds=new Set(),labels=new Map([...EX_PLACE_TAXONOMY_V3,...IN_PLACE_TAXONOMY_V3].map(r=>[r.id,r.name]));
const audit=readJson(v.audit),changes=new Map(audit.delta.map(r=>[r[0],r])),nameOverrides=new Map();
for(const group of classifiedPackages){
  const id=runtimePackage(group),spec=publication.manifests.get(id).nationalManifestFragment.canonicalPlaces;
  if(!spec.approvedVolumePath)continue;
  for(const r of publication.read(id,spec.approvedVolumePath).rows){
    assert.equal(r.regionPack,id);assert.ok(!nameOverrides.has(r.id));nameOverrides.set(r.id,r);
  }
}
if(v.volume?.length)for(const r of await readApprovedVolumes(v.volume)){
  const {source,...expected}=r,{source:registered,...actual}=nameOverrides.get(r.id)||{};
  assert.ok(registered);assert.deepEqual(actual,expected);
}
const stat={places:0,metro:0,outside:0,coordinates:0,activation:0,search:0,districtTables:0,returned:0,originalNames:0,geo:0,metroMapPaths:0,geoLayers:{},catalogPackages:publication.listings.size};
const fileName=s=>path.basename(s);
for(const [id,manifest]of publication.manifests) {
  manifests.add(fileName(publication.listings.get(id).manifestUrl));
  const {contentSha256,...rest}=manifest;assert.equal(sha(pack(rest)),contentSha256,id);
  assert.deepEqual(manifest.chunks.map(c=>[c.sha256,c.bytes]),publication.listings.get(id).chunks.map(c=>[c.sha256,c.bytes]));
  for (const row of manifest.chunks)if(!hashes.has(row.id)) {
    const bytes=fs.readFileSync(path.join(v.output,'chunks',row.id+'.gz'));assert.equal(bytes.length,row.bytes);assert.equal(sha(bytes),row.id);
    const inflated=gunzipSync(bytes);assert.ok(inflated.length);hashes.add(row.id);
  }
  for(const key of Object.keys(manifest.files)) {
    assert.ok(!/(^|\/)places-[^/]+\.json$/.test(key),key);
    if(/canonical\/place-tables\/(official|reserve)\//.test(key)){assert.ok(!owner.has(key),'Shared district path '+key);owner.set(key,id);}
  }
}
assert.deepEqual([...hashes].map(x=>x+'.gz').sort(),fs.readdirSync(path.join(v.output,'chunks')).sort(),'Unreferenced or missing physical chunks');
assert.deepEqual([...manifests].sort(),fs.readdirSync(path.join(v.output,'manifests')).sort(),'Unreferenced or missing physical manifests');
const geoDigest=new Set(), pilotDigest=new Set();
const nationalGeo=readJson(path.join(v.geo,'全国geo2目录.json')).packages.map(p=>[p,v.geo,geoDigest]);
const earlierGeo=readJson(path.join(v.pilot,'catalog.json')).packages.filter(p=>p.id!=='common').map(p=>[p,v.pilot,pilotDigest]);
for(const [listing,dir,scope] of [...nationalGeo,...earlierGeo]){
  const m=readJson(path.join(dir,listing.manifestUrl)),target=publication.manifests.get(listing.id);
  for(const block of m.chunks){assert.ok(hashes.has(block.id),block.id);scope.add(block.id);}
  assert.deepEqual(target.nationalManifestFragment.geo2Offline,m.nationalManifestFragment.geo2Offline);
  for(const [key,ref] of Object.entries(m.files)){assert.deepEqual(target.files[key],ref);const layer=key.split('/').at(-2);stat.geoLayers[layer]=(stat.geoLayers[layer]||0)+1;}
}
stat.geo=geoDigest.size;assert.equal(stat.geo,954);
stat.earlierRegionalGeo=pilotDigest.size;assert.equal(stat.earlierRegionalGeo,229);
const metManifest=old.manifests.get('metro');
const mapPath=old.read('metro',metManifest.nationalManifestFragment.mapAssetsPath).medium.directory;
const beforeDirectory=old.read('metro',mapPath),directory=publication.read('metro',mapPath);
const {places:oldFacts,...metadata}=beforeDirectory,{places:publishedFacts,...publishedMetadata}=directory;
assert.deepEqual(metadata,publishedMetadata);
for(const [id,tuple] of Object.entries(oldFacts))
  for(const i of [0,1,4,5])assert.equal(publishedFacts[id]?.[i],tuple[i],id);
stat.metroMapFacts=Object.keys(publishedFacts).length;stat.directoriesMatched=0;
assert.equal(stat.metroMapFacts,Object.keys(oldFacts).length+96);
for(const [key,ref] of Object.entries(metManifest.files))if(!key.includes('/place-tables/')&&key!==NATIONAL+mapPath){
  assert.deepEqual(publication.manifests.get('metro').files[key],ref,key);stat.metroMapPaths++;
}
const withoutTypes=r=>Object.fromEntries(Object.entries(r).filter(([k])=>!['typeId','type','materialTypeId','classificationId','typePathIds','categoryCode','displayType'].includes(k)));
const leaf=r=>r.typeId||r.materialTypeId||r.classificationId||r.typePathIds?.at(-1);
const authorMap=new Map(readJson(v.derived).places.map(r=>[r.id,r]));
const bundled=readJson(v.derived);
const workLibrary=createMapContentLibrary({knownBoards:['japan'],transportFor:()=>({read:async()=>null}),
  loadBundledPlaces:async()=>({work:bundled,favoriteIds:[]})});
const workIndex=await workLibrary.list();
const workSelection=await workLibrary.resolveSelection('japan',workIndex,{runtime:true});
assert.equal(workSelection.works[0].places.length,605);
assert.deepEqual(workLibrary.validate(bundled),{valid:true,errors:[]});
for(const [id,s]of [['metro',old.core],['metro-reserve',old.reserve]]) {
  const spec=publication.manifests.get(id).nationalManifestFragment.canonicalPlaces;
  for(const t of s.placeTables){
    const src=old.effectiveTable(t),dst=publication.effectiveTable(t);assert.equal(src.length,dst.length);
    for(let i=0;i<src.length;i++){
      const r=dst[i],oldRow=src[i],change=changes.get(r.id);assert.equal(r.id,oldRow.id);assert.ok(!allIds.has(r.id));allIds.add(r.id);
      if(change?.[6]==='applied'){assert.deepEqual(withoutTypes(r),withoutTypes(oldRow));assert.equal(leaf(r),change[4]);}
      else assert.deepEqual(r,oldRow);
      if(authorMap.has(r.id)){assert.equal(id,'metro');assert.equal(authorMap.get(r.id).typeId,leaf(r));}
      if(id==='metro' && publishedFacts[directory.redirects[r.id]||r.id]){
        assert.equal(applyCapitalPlaceDirectory({id:r.id},directory)?.typeId,leaf(r),r.id);stat.directoriesMatched++;
      }
      stat.metro++;
    }
  }
  assert.ok(spec.placeTables.length===251);
}
const originalAuthor=readJson(v.authors).places,high=originalAuthor.filter(r=>!allIds.has(r.id));assert.equal(high.length,35);
for(const [id,work] of authorMap){const shape=applyCapitalPlaceDirectory({id},directory);assert.equal(shape?.typeId,work.typeId,id);assert.equal(shape?.type,work.type,id);}
for(const row of originalAuthor){
  const updated=authorMap.get(row.id);
  if(!allIds.has(row.id)){assert.deepEqual(updated,row);assert.ok(row.typeId);}
  else {const {type,typeId,...before}=row,{type:nextType,typeId:nextId,...after}=updated;assert.ok(nextType && nextId);assert.deepEqual(after,before);}
}
for(const group of classifiedPackages) {
  const id=runtimePackage(group), base=publication.manifests.get(id).nationalManifestFragment, key=base.canonicalPlaces.placeLocatorPath;
  const locator=publication.read(id,key),slices=new Map();
  for(const [start,end,d,lane] of locator.spans)for(let i=start;i<=end;i++)slices.set(i.toString(36).toUpperCase().padStart(5,'0'),[locator.districts[d],lane]);
  const before=stat.outside;
  for(const [lane,part]of [id,id+'-reserve'].entries()){
    const manifest=publication.manifests.get(part),spec=manifest.nationalManifestFragment.canonicalPlaces;
    const rows=zipJson(v.classified,(lane?group+'-reserve':group)+'/classified.json');
    const truth=new Map(rows.map(r=>[r.id,r]));
    assert.equal(manifest.coverage.adminUnitCount,spec.placeTables.length);assert.equal(manifest.coverage.sourcePlaces+manifest.coverage.structurePlaces,rows.length);
    const search=new Map(publication.read(part,spec.placeSearchPath).rows.map(r=>[r[0],r]));
    const activation=lane?new Map():new Map(publication.read(part,spec.placeActivationPath).rows.map(r=>[r.id,r]));
    assert.equal(search.size,rows.length);assert.equal(activation.size,lane?0:rows.length);
    let returnedInPart=0;
    for(const t of spec.placeTables){
      assert.equal(!!t.reserve,!!lane);assert.equal(owner.get(NATIONAL+t.path),part);stat.districtTables++;
      const decoded=decodePlaceRows(publication.read(part,t.path));assert.equal(decoded.length,t.count);
      for(const r of decoded){
        assert.ok(!allIds.has(r.id),r.id);allIds.add(r.id);const a=truth.get(r.id);assert.ok(a,r.id);truth.delete(r.id);
        assert.deepEqual(slices.get(r.id),[a.adminCode,lane]);assert.equal(r.parentId,a.parentId);assert.equal(r.regionCode,a.prefectureCode);
        const ret=nameOverrides.get(r.id);
        assert.equal(r.typeId,ret?.typeId||a.taxonomyId);assert.equal(r.type,labels.get(r.typeId),r.id+' taxonomy label');assert.equal(r.displayType,r.type);assert.ok(r.name);
        assert.equal(r.coordinates.latitude,Number(a.lat));assert.equal(r.coordinates.longitude,Number(a.lon));
        const aliases=ret?normalizeSurfacePlaceEntity(ret).searchAliases:[],terms=ret?acceptedWords(ret.name,aliases):[r.name];
        const names=search.get(r.id);assert.deepEqual(names[1],prepareSearchFields(terms));assert.equal(names[2],r.typeId);
        if(!lane){
          const words=activation.get(r.id),declared=storedPlaceNames({...r,fullNames:ret?.fullNames ?? a.declaredFullNames ?? a.fullNames});
          const archived=words.declaredFullNames===undefined ? '' : archivedOnlyPlaceName(r);
          const chatTerms=archived ? storedPlaceNames({originalName:archived,fullNames:terms}) : terms;
          if(words.declaredFullNames!==undefined) assert.deepEqual(words.declaredFullNames,declared);
          assert.deepEqual(words.lookupTerms,[...new Set([...chatTerms,...declared])]);assert.deepEqual(words.fullNames,chatTerms);
          assert.equal(words.name,r.name);stat.activation++;
        }
        if(r.originalName){assert.equal(r.originalName,ret?ret.originalName:a.originalName);assert.notEqual(r.originalName,r.name);assert.ok(ret||a.surfaceName);stat.originalNames++;}
        if(ret){
          assert.equal(lane,0);assert.equal(ret.regionPack,id);assert.equal(ret.baseV32TypeId,a.taxonomyId);
          assert.equal(r.name,ret.name);assert.equal(r.nameSurfaceVersion,1);assert.equal(r.originalName??null,ret.originalName);
          assert.equal(r.summary,ret.summary.trim());assert.equal(r.hasSummary,true);
          assert.equal(r.materialTypeId,r.typeId);assert.equal(r.classificationId,r.typeId);
          const node=canonicalPlaceTypeNode(ret.typeId),parts=ret.typeId.split('.');
          assert.ok(node.isLeaf);assert.equal(r.categoryCode,node.prefix);
          assert.deepEqual(r.typePathIds,['layer:'+node.layer,...parts.slice(1).map((_,i)=>parts.slice(0,i+2).join('.'))]);
          assert.deepEqual(r.searchAliases||[],aliases);
          if(ret.baseV32TypeId!==ret.typeId)stat.calibratedTypes=(stat.calibratedTypes||0)+1;
          if(terms.length>1)stat.bilingual=(stat.bilingual||0)+1;
          stat.returned++;returnedInPart++;
        }
        stat.coordinates++;stat.search++;stat.outside++;
      }
    }
    assert.equal(truth.size,0);
    assert.equal(spec.counts.summaries||0,returnedInPart);
    assert.equal(manifest.coverage.summaries||0,returnedInPart);
  }
  assert.equal(slices.size,stat.outside-before);
  const descriptor=base.views.find(w=>w.code===id),map=publication.read(id,descriptor.mapPath);
  assert.deepEqual(map.region.defaultBounds,descriptor.bounds);assert.deepEqual(descriptor.regionCodes,base.regions.map(r=>r.code));
}
assert.equal(stat.outside,397032);assert.equal(stat.metro,535598);stat.places=allIds.size;assert.equal(stat.places,932630);
assert.equal(stat.returned,nameOverrides.size);
stat.physicalChunks=hashes.size;stat.bytes=[...hashes].reduce((n,h)=>n+fs.statSync(path.join(v.output,'chunks',h+'.gz')).size,0);
save(v.report,pack(stat));console.log(JSON.stringify(stat));
