import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { isDeepStrictEqual } from 'node:util';
import { LegacyPack, NATIONAL, isGzip, pack, readJson, sha, unzip } from './region-v2-io.mjs';
import { isOldProjection,activationModeWithNames } from './region-v2-places.mjs';
import { PublishedRegions } from './region-v2-maintain.mjs';

export function verifyMigration(source,oldRoot,root,entry) {
  const view=new PublishedRegions(root,entry),original=readJson(path.join(oldRoot,'catalog.json'));
  const corrections=view.catalog.version==='v20261206.4'?readJson(fileURLToPath(new URL('round50-ids.json',import.meta.url))):null;
  const oldMeta=listing=>readJson(path.join(oldRoot,listing.manifestUrl));
  const bytesFor=(id)=>fs.readFileSync(path.join(root,'chunks',id+'.gz'));
  const checked=new Set();
  let fileCount=0,originalFiles=0;
  for(const [id,m] of view.manifests) {
    const {contentSha256,...hashInput}=m;
    assert.equal(sha(pack(hashInput)),contentSha256);
    const blobs=new Map(m.chunks.map(chunk=>[chunk.id,chunk]));
    const grouped=new Map();
    for(const [name,ref] of Object.entries(m.files)) {
      assert.ok(!isOldProjection(name));
      assert.ok(blobs.has(ref.chunkId),'Unknown block for '+name);
      if(!grouped.has(ref.chunkId)) grouped.set(ref.chunkId,[]);
      grouped.get(ref.chunkId).push([name,ref]);
    }
    assert.equal(grouped.size,m.chunks.length);
    const listing=original.packages.find(p=>p.id===id);
    const legacy=listing?new LegacyPack(oldRoot,oldMeta(listing)):null;
    for(const [hash,entries] of grouped) {
      const bytes=bytesFor(hash),raw=gunzipSync(bytes);
      assert.equal(sha(bytes),hash);assert.equal(bytes.length,blobs.get(hash).bytes);
      assert.ok(!isGzip(raw),'Twice-compressed block '+hash);
      checked.add(hash);
      const group=entries.some(([,ref])=>Object.hasOwn(ref,'member'))?JSON.parse(raw):null;
      if(group) assert.deepEqual(Object.keys(group).sort(),entries.map(([,ref])=>ref.member).sort());
      for(const [name,ref] of entries) {
        fileCount++;
        const value=group?group[ref.member]:raw;
        if(legacy?.manifest.files[name]) {
          originalFiles++;
          const old=unzip(legacy.bytes(name));
          if(group) assert.ok(isDeepStrictEqual(JSON.parse(old),value),'Changed grouped resource '+name);
          else if(name==='data/runtime/runtime.json' && m.nationalManifestFragment.sharedRuntimeFields?.includes('textConversion')) {
            const newer=JSON.parse(value),actual=JSON.parse(old),shared=readJson(path.join(source,'data/empty-runtime.json'));
            assert.ok(!Object.hasOwn(newer,'textConversion'));
            assert.deepEqual({...newer,textConversion:shared.textConversion},actual);
          } else assert.ok(raw.equals(old),'Changed original resource '+id+' '+name);
        }
      }
    }
    if(legacy) for(const name of Object.keys(legacy.manifest.files)) if(!isOldProjection(name)) assert.ok(m.files[name],'Lost original resource '+name);
  }
  const legacy=new LegacyPack(oldRoot,oldMeta(original.packages.find(p=>p.id==='metro')));
  const old=legacy.manifest.nationalManifestFragment.canonicalPlaces;
  assert.deepEqual(view.core.categories,old.categories);
  assert.deepEqual(view.core.contextBrandNames,old.contextBrandNames);
  assert.deepEqual(view.core.livingAreaGeometryIndex,old.livingAreaGeometryIndex);
  const audit=readJson(path.join(root,'audit/metro-summary.json'));
  const exclusions=new Map(JSON.parse(gunzipSync(fs.readFileSync(path.join(root,'audit/metro-exclusions.json.gz')))).rows.map(([id,reason,cls])=>[id,[reason,cls]]));
  const byDistrict=new Map(),regions=new Map(),actualParents=new Map(),inverse=new Map(),official=new Set();
  const modes=[...view.read('metro',view.core.placeActivationPath).rows.filter(r=>!view.deltas.has(r.id)),
    ...(view.previousDelta.activationRows||[])];
  const declaredIds=new Set(modes.filter(r=>r.declaredFullNames!==undefined).map(r=>r.id)),declarations=new Map();
  for(const part of old.parts) {
    const district=part.path.split('/').at(-2);
    if(!byDistrict.has(district)) byDistrict.set(district,[]);
    byDistrict.get(district).push(part);
  }
  const projection=readJson(path.join(source,'data/region-framework.json')).nationalManifest.projection;
  let total=0,reserve=0,multi=0,cross=0,coordinates=0,summaries=0;
  const hasIgnored=new Set(['coordinates','related','childCount','hasChildren']);
  for(const [district,parts] of byDistrict) {
    const rows=new Map();
    for(const lane of [0,1]) {
      const desc=view.tableByDistrict.get(district+':'+lane);
      if(!desc) continue;
      const data=view.effectiveTable(desc);assert.equal(data.length,desc.count);
      for(const row of data) {
        assert.ok(!rows.has(row.id));rows.set(row.id,row);
        if(declaredIds.has(row.id) && (row.originalName || row.fullNames?.length || row.declaredFullNames?.length)) declarations.set(row.id,{
          name:row.name,originalName:row.originalName,fullNames:row.fullNames,declaredFullNames:row.declaredFullNames,searchAliases:row.searchAliases,
        });
        assert.deepEqual(view.location(row.id),{id:row.id,district,lane});
        if(lane===0) official.add(row.id);else reserve++;
        regions.set(row.id,district);
        const parents=(row.related||[]).filter(e=>e.kind==='within').map(e=>e.id);
        actualParents.set(row.id,parents);
        if(parents.length>1) multi++;
        for(const ref of row.related||[]) if(ref.kind==='contains') {
          assert.equal(lane,0);
          if(!inverse.has(row.id)) inverse.set(row.id,new Set());
          inverse.get(row.id).add(ref.id);
        }
      }
    }
    const geographic=old.geographicIndex.parts.find(part=>part.path.endsWith('/'+district+'.json.gz'));
    const geo=new Map(legacy.json(geographic).nodes.map(node=>[node.id,node]));
    for(const part of parts) for(const prev of legacy.json(part).rows) {
      total++;
      const row=rows.get(prev.id),lane=view.location(prev.id).lane;
      if(!row) {
        assert.equal(lane,2);assert.equal(prev.kind,'poi');assert.ok(!prev.summary);
        assert.equal(geo.get(prev.id).childCount,0);
        assert.equal(exclusions.get(prev.id)[1],prev.classificationId);
        continue;
      }
      if(prev.summary) { summaries++;assert.equal(lane,0); }
      if(prev.kind!=='poi'||geo.get(prev.id).childCount>0) assert.equal(lane,0);
      for(const key of Object.keys(prev)) if(!hasIgnored.has(key))
        assert.deepEqual(row[key],key==='name' && corrections?.rename[prev.id]?corrections.rename[prev.id].name:prev[key],prev.id+' '+key);
      if(!prev.coordinates) assert.equal(row.coordinates,prev.coordinates);
      else {
        const point={...row.coordinates};
        if(lane===1) {
          assert.ok(!Object.hasOwn(point,'x')&&!Object.hasOwn(point,'y'));
          if(Number.isFinite(prev.coordinates.x)) point.x=point.longitude*projection.xScale+projection.xOffset;
          if(Number.isFinite(prev.coordinates.y)) point.y=point.latitude*projection.yScale+projection.yOffset;
        }
        assert.deepEqual(point,prev.coordinates,prev.id+' coordinates');coordinates++;
      }
      const actual=actualParents.get(prev.id);
      for(const edge of (prev.related||[]).filter(e=>e.kind==='within')) assert.ok(actual.includes(edge.id));
      for(const ref of geo.get(prev.id).parents) assert.ok(actual.includes(ref.id||ref));
    }
  }
  const admin=new Set(legacy.manifest.nationalManifestFragment.adminNodes.map(n=>n.id));
  for(const [id,parents] of actualParents) for(const parent of parents) {
    assert.ok(official.has(parent)||admin.has(parent),'Missing owner '+id+' '+parent);
    if(official.has(id)&&official.has(parent)) assert.ok(inverse.get(parent)?.has(id));
    if(regions.has(parent)&&regions.get(parent)!==regions.get(id)) {
      assert.ok(view.locator.crossDistricts[parent].includes(regions.get(id)));cross++;
    }
  }
  for(const [parent,children] of inverse) for(const child of children) {
    assert.ok(official.has(child)&&actualParents.get(child).includes(parent));
  }
  const done=new Set(),pending=new Set();
  function visit(id) {
    if(done.has(id)) return;
    assert.ok(!pending.has(id),'Ancestry cycle '+id);
    pending.add(id);
    for(const parent of actualParents.get(id)||[]) visit(parent);
    pending.delete(id);done.add(id);
  }
  for(const id of official) visit(id);
  let aliases=0;
  for(const part of legacy.ordered(old.aliasParts)) for(const [key,ref] of Object.entries(legacy.json(part).aliases)) {
    assert.equal(view.location(key)?.id,ref.id);
    if(key!==ref.id) aliases++;
  }
  assert.equal([...official].reduce((sum,id)=>sum+actualParents.get(id).length,0),view.core.counts.activeForwardEdges);
  const verifiedActivation=new Set();
  for(const part of legacy.ordered(old.activationIndex.parts)) for(const row of legacy.json(part).rows) {
    if(!official.has(row.id)) continue;
    const rename=corrections?.rename[row.id];
    if(rename) {
      assert.deepEqual(row.fullNames,[row.name]);assert.deepEqual(row.lookupTerms,[row.name]);
      Object.assign(row,{name:rename.name,fullNames:[rename.name],lookupTerms:[rename.name]});
    }
    verifiedActivation.add(JSON.stringify(declaredIds.has(row.id) ? activationModeWithNames(row,declarations.get(row.id)) : row));
  }
  assert.equal(modes.length,verifiedActivation.size);
  for(const row of modes) { assert.ok(!Object.hasOwn(row,'originalName'));assert.ok(verifiedActivation.delete(JSON.stringify(row))); }
  assert.equal(verifiedActivation.size,0);
  const searched=new Set();
  for(const [id,spec,lane] of [['metro',view.core,0],['metro-reserve',view.reserve,1]]) {
    const document=view.read(id,spec.placeSearchPath);assert.equal(document.normalized,true);
    for(const [id,names] of document.rows) {
      if(view.deltas.has(id)) continue;
      assert.equal(view.location(id).lane,lane);assert.ok(!searched.has(id));searched.add(id);
      assert.ok(Array.isArray(names));
    }
  }
  for(const [id,edit] of view.deltas) if(edit) {
    assert.equal(view.location(id).lane,edit.lane);assert.ok(!searched.has(id));searched.add(id);
  }
  if(corrections) {
    for(const [ids,lane] of [[corrections.official,0],[corrections.reserve,1],[corrections.exclude,2]])
      for(const id of ids) assert.equal(view.location(id).lane,lane,id);
    assert.deepEqual([...exclusions.keys()].sort(),[...corrections.exclude].sort());
  }
  assert.equal(searched.size,official.size+reserve);
  assert.equal(total,536034);assert.equal(multi,17);assert.equal(cross,48);
  assert.equal(official.size+reserve+exclusions.size,total);assert.equal(official.size,audit.official);
  return {packages:view.catalog.packages.length,uniqueBlocks:checked.size,files:fileCount,originalResourcesVerified:originalFiles,total,
    official:official.size,reserve,excluded:exclusions.size,coordinates,summaries,multi,cross,aliases,activation:modes.length,searched:searched.size};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [source,oldRoot,root,entry]=process.argv.slice(2);
  console.log(verifyMigration(source,oldRoot,root,entry));
}
