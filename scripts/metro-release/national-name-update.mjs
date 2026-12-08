import assert from 'node:assert/strict';
import {existsSync,readFileSync,unlinkSync} from 'node:fs';
import path from 'node:path';
import {runtimePackage,classifiedPackages,compileRegionalPlaces} from './national-place-packs.mjs';
import {NATIONAL,RegionOutput,readJson,sha,pack,save} from './region-v2-io.mjs';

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
export function addApprovedNames({output,receipt,classified,names,audit}, {PublishedRegions,makeListing,preserveResources,finishCatalog,projection}) {
  const archive=new PublishedRegions(output,'catalog-reserve-delta.json'), before=archive.catalog;
  const draft=readJson(receipt),report=readJson(audit),incoming=readJson(names);
  assert.ok(Array.isArray(incoming) && incoming.length);
  const returns=new Map((draft.approved || []).map(row=>[row.id,row])), incomingIds=new Set();
  for(const row of incoming) {
    assert.match(row.id,/^[0-9A-T][0-9A-Z]{4}$/);
    assert.ok(row.name?.trim() && row.source && !incomingIds.has(row.id),'Invalid approved return '+row.id);
    incomingIds.add(row.id);returns.set(row.id,{id:row.id,name:row.name.trim(),summary:row.summary || '',source:row.source});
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
      assert.ok(!consumed.has(key));consumed.add(key);regions.set(key,{...record});
    }
    if([...regions.keys()].some(key=>incomingIds.has(key)))grouped.set(group,regions);
  }
  assert.equal(consumed.size,returns.size,'Unmatched approved IDs');
  const replacement=new Map();
  for(const [group,approved] of grouped) {
    const id=runtimePackage(group),main=new RegionOutput(output,id),optional=new RegionOutput(output,id+'-reserve');
    const original=archive.manifests.get(id),listing=archive.listings.get(id);
    const fragment=structuredClone(original.nationalManifestFragment);
    const national=compileRegionalPlaces({name:group,zip:classified,admins,projection,main,optional,registry:new Set(admins.map(r=>r.id)),returns:approved});
    assert.ok([...approved.values()].every(r=>r.used));
    preserveResources(main,original,output,key=>!key.startsWith(NATIONAL+'canonical/place-tables/'));
    fragment.canonicalPlaces=national.official;
    replacement.set(id,makeListing(main,original,listing,fragment));
    const opt=archive.manifests.get(id+'-reserve');
    assert.deepEqual(national.reserve,opt.nationalManifestFragment.canonicalPlaces);
    for(const [key,ref]of Object.entries(optional.files))assert.deepEqual(ref,opt.files[key],key);
    draft.rows[id]=national.audit;
  }
  draft.aggregate=Object.values(draft.rows).reduce((s,r)=>{for(const k of Object.keys(r))s[k]=(s[k]||0)+r[k];return s;},{});
  draft.approved=[...returns.values()];
  draft.listings=draft.listings.map(p=>replacement.get(p.id)||p);
  report.national=draft.rows;
  const published=finishCatalog(output,before.packages.map(p=>replacement.get(p.id)||p),{atomic:true});
  const current=oldPaths(published),previous=oldPaths(before),obsolete=[];
  for(const [logical,digest]of previous) if(!current.has(logical)) {
    assert.match(logical,/^(?:chunks\/[a-f0-9]{64}\.gz|manifests\/[a-f0-9]{64}\.json)$/);
    const target=path.join(output,logical);
    if(existsSync(target)){assert.equal(sha(readFileSync(target)),digest);unlinkSync(target);}
    obsolete.push(logical);
  }
  save(receipt,pack(draft));save(audit,pack(report));
  console.log(JSON.stringify({groups:[...grouped.keys()],accepted:incomingIds.size,allApproved:returns.size,
    obsolete:obsolete.length,added:[...current.keys()].filter(k=>!previous.has(k)).length,unchanged:[...previous.keys()].filter(k=>current.has(k)).length}));
}
