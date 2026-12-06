import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRegionalPlaceStore} from '../../src/regional-place-store.js';
import {normalizeSearchText} from '../../src/search-text.js';
import {PublishedRegions} from './region-v2-maintain.mjs';
import {readJson,sha,frozenCatalogName} from './region-v2-io.mjs';

const locked=readJson(fileURLToPath(new URL('round50-ids.json',import.meta.url)));
const geometry=/map-assets\/|metro-roads\/|facility-site-geometries\/|living-area-geometries\/|(?:^|\/)(?:map|maps|overlays|roads|geometry|land-overview|land-seams|local-streets|pbf)(?:\/|\.|-)/;

function compareBlocks(base,view) {
  const seen=new Set(),geo=new Set();
  let geoReferences=0;
  for(const [id,old] of base.manifests) {
    const next=view.manifests.get(id);
    for(const [file,ref] of Object.entries(old.files)) {
      assert.deepEqual(next.files[file],ref,id+' '+file);
      seen.add(ref.chunkId);
      if(geometry.test(file)) {geo.add(ref.chunkId);geoReferences++;}
    }
  }
  for(const [hash,block] of view.blocks) {
    const bytes=fs.readFileSync(path.join(view.root,'chunks',hash+'.gz'));
    assert.equal(sha(bytes),hash);assert.equal(bytes.length,block.bytes);
  }
  assert.equal(geo.size,850);
  const additions=[...view.blocks].filter(([hash])=>!seen.has(hash));
  assert.equal(additions.length,2);
  const bytes=items=>items.reduce((sum,block)=>sum+block.bytes,0);
  const fresh=key=>view.manifests.get(key).chunks.filter(b=>!seen.has(b.id));
  for(const id of ['metro','metro-reserve']) assert.equal(fresh(id).length,1);
  return {reused:seen.size,geoBlocks:geo.size,geoBytes:bytes([...geo].map(hash=>view.blocks.get(hash))),geoReferences,
    defaultNewBytes:bytes(fresh('metro')),reserveNewBytes:bytes(fresh('metro-reserve'))};
}

async function verifyMount(view,withReserve) {
  const sources=[['metro',view.core],...(withReserve?[['metro-reserve',view.reserve]]:[])];
  const resources=new Map(sources.flatMap(([id])=>Object.keys(view.manifests.get(id).files).map(name=>[name,id])));
  const paths=key=>sources.map(([,s])=>s[key]).filter(Boolean);
  const tables=sources.flatMap(([,s])=>s.placeTables);
  const store=createRegionalPlaceStore({
    spec:{placeTables:tables,categories:view.core.categories,placeDeltaPaths:paths('placeDeltaPath'),placeSearchPaths:paths('placeSearchPath'),
      placeActivationPaths:paths('placeActivationPath'),placeLocatorPaths:paths('placeLocatorPath')},
    read:name=>view.read(resources.get('data/national/'+name),name),project:p=>p&&[p.x,p.y],
  });
  const expected=new Set([...locked.official,...(withReserve?locked.reserve:[])]);
  const lockedSet=new Set([...locked.official,...locked.reserve,...locked.exclude]);
  const reserve=new Set(locked.reserve),excluded=new Set(locked.exclude);
  const available=await store.filterAvailableIds([...lockedSet]);
  assert.deepEqual(available,expected);
  const matches=await store.searchIdsByTable(tables.map(t=>t.path),row=>{
    if(row.id==='07P37') {
      assert.ok(row.fields.includes(normalizeSearchText('青山Park Tower')));
      for(const name of ['美竹町','青山パークタワー']) assert.ok(!row.fields.includes(normalizeSearchText(name)));
    }
    return lockedSet.has(row.id);
  });
  assert.deepEqual(new Set([...matches.values()].flatMap(hits=>[...hits])),expected);
  const vocabulary=await store.activationVocabulary(),active=new Set();
  for(const words of vocabulary.values()) for(const mode of words) if(lockedSet.has(mode.id)) {
    if(mode.id==='07P37') {
      assert.equal(mode.name,'青山Park Tower');
      assert.deepEqual(mode.lookupTerms,['青山Park Tower']);assert.deepEqual(mode.fullNames,['青山Park Tower']);
    }
    active.add(mode.id);
  }
  assert.deepEqual(active,new Set(locked.official));
  const ids=[...lockedSet].sort((a,b)=>view.location(a).district.localeCompare(view.location(b).district));
  for(const id of ids) {
    const row=await store.resolve(id);
    assert.equal(row?.id,expected.has(id)?id:undefined,id);
    assert.equal(await store.reserveStatus(id),excluded.has(id)?'excluded':reserve.has(id)?withReserve?'installed':'uninstalled':null,id);
    if(id==='07P37') {
      assert.equal(row.name,'青山Park Tower');assert.equal(row.originalName,'青山パークタワー');
    }
  }
  store.clear();
  return {checked:ids.length,available:available.size,searchable:expected.size,activation:active.size};
}

export async function verifyCorrection(baseline,candidate) {
  const view=new PublishedRegions(candidate),base=new PublishedRegions(baseline,frozenCatalogName);
  assert.deepEqual(fs.readFileSync(path.join(candidate,frozenCatalogName)),fs.readFileSync(path.join(baseline,frozenCatalogName)));
  return {...compareBlocks(base,view),default:await verifyMount(view,false),withReserve:await verifyMount(view,true)};
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url))
  console.log(await verifyCorrection(...process.argv.slice(2)));
