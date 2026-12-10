import assert from 'node:assert/strict';
import {existsSync,readFileSync,unlinkSync} from 'node:fs';
import path from 'node:path';
import {runtimePackage,classifiedPackages,compileRegionalPlaces} from './national-place-packs.mjs';
import {NATIONAL,RegionOutput,readJson,sha,pack,save,unzip,regionResourceReader} from './region-v2-io.mjs';

// Names-only maintenance preserves the reserve package. Verify its logical files as they are
// rebuilt, without writing a second set of physical chunks just to compare packaging.
export function unchangedRegionOutput(root,manifest) {
  const read=regionResourceReader(root), seen=new Set();
  function check(key,value) {
    assert.ok(manifest.files[key],'Missing reserve resource '+key);
    assert.ok(!seen.has(key),'Duplicate reserve resource '+key);
    seen.add(key);
    assert.deepEqual(value,read(manifest.files[key]),key);
  }
  const raw=(key,bytes)=>check(key,JSON.parse(unzip(bytes)));
  return {raw,json:(key,value)=>check(NATIONAL+key,value),district:(_code,key,bytes)=>raw(key,bytes),
    verify(spec) {
      for (const path of [...spec.placeTables.map(row=>row.path),spec.placeSearchPath]) assert.ok(seen.has(NATIONAL+path),'Missing compiled reserve resource '+path);
    }};
}

function oldPaths(catalog) {
  const resources=new Map();
  for(const pkg of catalog.packages) {
    resources.set(pkg.manifestUrl,pkg.manifestSha256);
    for(const chunk of pkg.chunks)resources.set('chunks/'+chunk.sha256+'.gz',chunk.sha256);
  }
  return resources;
}
function locate(id,locator) {
  const n=parseInt(id,36), ranges=locator.spans;
  let low=0,high=ranges.length-1;
  while(low<=high) {
    const mid=(low+high)>>1,span=ranges[mid];
    if(n<span[0])high=mid-1;
    else if(n>span[1])low=mid+1;
    else return span[3];
  }
  return null;
}

// Rebuild affected regions in place. All immutable objects precede the atomic catalog switch.
export function addApprovedNames({output,receipt,classified,approved,audit,authors}, {PublishedRegions,makeListing,preserveResources,finishCatalog,projection,rebuildCapitalDirectory}) {
  const archive=new PublishedRegions(output,'catalog-reserve-delta.json'), before=archive.catalog;
  const draft=receipt?readJson(receipt):null,report=audit?readJson(audit):null,incoming=approved;
  assert.ok(Array.isArray(incoming) && incoming.length);
  const returns=new Map(), incomingIds=new Set(),changed=new Set();
  for(const group of classifiedPackages){
    const id=runtimePackage(group),spec=archive.manifests.get(id).nationalManifestFragment.canonicalPlaces;
    if(!spec.approvedVolumePath)continue;
    for(const row of archive.read(id,spec.approvedVolumePath).rows){
      assert.equal(row.regionPack,id);assert.ok(!returns.has(row.id));returns.set(row.id,row);
    }
  }
  for(const row of incoming) {
    assert.match(row.id,/^[0-9A-T][0-9A-Z]{4}$/);
    assert.ok(row.name?.trim() && row.source && !incomingIds.has(row.id),'Invalid approved return '+row.id);
    incomingIds.add(row.id);
    const prior=returns.get(row.id);
    if(prior){
      const {source:oldSource,...oldFields}=prior,{source:newSource,...newFields}=row;
      assert.deepEqual(oldFields,newFields,row.id+' 分册与已发布记录冲突 '+oldSource+' / '+newSource);
    }else{returns.set(row.id,row);changed.add(row.id);}
  }
  const grouped=new Map(),consumed=new Set();
  const admins=archive.manifests.get('common').nationalManifestFragment.adminNodes;
  for(const group of classifiedPackages) {
    const id=runtimePackage(group),original=archive.manifests.get(id),spec=original.nationalManifestFragment.canonicalPlaces;
    const locator=archive.read(id,spec.placeLocatorPath),regions=new Map();
    for(const [key,record] of returns) {
      const lane=locate(key,locator);
      if(lane===null)continue;
      assert.equal(lane,0,'Official returns cannot replace a reserve ID '+key);
      assert.equal(record.regionPack,id,key+' belongs to another region');
      assert.ok(!consumed.has(key));consumed.add(key);regions.set(key,{...record});
    }
    if([...regions.keys()].some(key=>changed.has(key)))grouped.set(group,regions);
  }
  assert.equal(consumed.size,returns.size,'Unmatched approved IDs');
  const replacement=new Map();
  for(const [group,approved] of grouped) {
    const id=runtimePackage(group),main=new RegionOutput(output,id);
    const opt=archive.manifests.get(id+'-reserve'),optional=unchangedRegionOutput(output,opt);
    const original=archive.manifests.get(id),listing=archive.listings.get(id);
    const fragment=structuredClone(original.nationalManifestFragment);
    const national=compileRegionalPlaces({name:group,zip:classified,admins,projection,main,optional,registry:new Set(admins.map(r=>r.id)),returns:approved});
    assert.ok([...approved.values()].every(r=>r.used));
    preserveResources(main,original,output,key=>!key.startsWith(NATIONAL+'canonical/place-tables/'));
    fragment.canonicalPlaces=national.official;
    const counts=national.official.counts;
    const extra=Object.fromEntries(Object.entries(original.coverage).filter(([key])=>!Object.hasOwn(counts,key)));
    replacement.set(id,makeListing(main,original,listing,fragment,{...counts,...extra}));
    assert.deepEqual(national.reserve,opt.nationalManifestFragment.canonicalPlaces);
    optional.verify(national.reserve);
    if(draft)draft.rows[id]=national.audit;
    if(report)report.national[id]=national.audit;
  }
  if(draft){
    draft.aggregate=Object.values(draft.rows).reduce((s,r)=>{for(const k of Object.keys(r))s[k]=(s[k]||0)+r[k];return s;},{});
    draft.approved=[...returns.values()];draft.listings=draft.listings.map(p=>replacement.get(p.id)||p);
  }
  if(authors){
    const p=archive.manifests.get('metro'), asset=archive.read('metro',p.nationalManifestFragment.mapAssetsPath),key=asset.medium.directory;
    const previous=archive.read('metro',key);
    const official=archive.core.placeTables.flatMap(t=>archive.effectiveTable(t));
    const result=rebuildCapitalDirectory(previous,official,readJson(authors).places);
    if(result.added.length || result.updated.length){
      const out=new RegionOutput(output,'metro');
      preserveResources(out,p,output,logical=>logical!==NATIONAL+key);
      out.json(key,result.directory);
      replacement.set('metro',makeListing(out,p,archive.listings.get('metro'),p.nationalManifestFragment));
    }
    if(report&&(result.added.length||result.updated.length))report.directory={updated:result.updated.length,added:result.added.length,facts:Object.keys(result.directory.places).length};
  }
  const published=replacement.size?finishCatalog(output,before.packages.map(p=>replacement.get(p.id)||p),{atomic:true}):before;
  const current=oldPaths(published),previous=oldPaths(before),obsolete=[];
  for(const [logical,digest]of previous) if(!current.has(logical)) {
    assert.match(logical,/^(?:chunks\/[a-f0-9]{64}\.gz|manifests\/[a-f0-9]{64}\.json)$/);
    const target=path.join(output,logical);
    if(existsSync(target)){assert.equal(sha(readFileSync(target)),digest);unlinkSync(target);}
    obsolete.push(logical);
  }
  if(draft)save(receipt,pack(draft));
  if(report)save(audit,pack(report));
  console.log(JSON.stringify({groups:[...grouped.keys()],accepted:incomingIds.size,allApproved:returns.size,
    obsolete:obsolete.length,added:[...current.keys()].filter(k=>!previous.has(k)).length,unchanged:[...previous.keys()].filter(k=>current.has(k)).length}));
}
