import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {LegacyPack,pack,readJson,save,frozenCatalogName} from './region-v2-io.mjs';
import {PublishedRegions,publish} from './region-v2-maintain.mjs';

// Recover the editor-approved identities, original edges and individual matching modes from the full master.
export function correction(legacyRoot,baseline,locked) {
  const catalog=readJson(path.join(legacyRoot,'catalog.json'));
  const entry=catalog.packages.find(p=>p.id==='metro');
  const master=new LegacyPack(legacyRoot,readJson(path.join(legacyRoot,entry.manifestUrl)));
  const spec=master.manifest.nationalManifestFragment.canonicalPlaces;
  const previous=new PublishedRegions(baseline,frozenCatalogName);
  const official=new Set(locked.official),reserve=new Set(locked.reserve);
  const restored=new Set([...official,...reserve]),exclusions=new Set(locked.exclude);
  assert.equal(official.size,1449);assert.equal(reserve.size,1827);assert.equal(exclusions.size,25);
  assert.equal(new Set([...restored,...exclusions]).size,3301);
  const patch={version:'v20261206.4',packageVersions:{metro:'SDQ20261206.4','metro-reserve':'SDQ-JJ20261206.4'},
    updatedAt:'2026-12-06',notice:'恢复具名住宅、公共场馆与工业地标。常规街面店收录在选装街角储备。',
    districts:{},reserveDistricts:{},removed:['0BNEU'],activationRows:[],exclusionReasons:{'0BNEU':'内部营业及总务部门，无独立地点'}};
  const parents=new Map(),seen=new Set(),modes=new Map();
  for(const part of master.ordered(spec.geographicIndex.parts)) for(const node of master.json(part).nodes)
    if(restored.has(node.id)) parents.set(node.id,node.parents);
  for(const part of master.ordered(spec.parts)) {
    const district=part.path.split('/').at(-2);
    for(const row of master.json(part).rows) {
      if(!restored.has(row.id)) continue;
      const old=previous.location(row.id);
      assert.equal(old.district,district);assert.ok(old.lane===2 || official.has(row.id)&&old.lane===1);
      const within=(row.related||[]).filter(ref=>ref.kind==='within');
      for(const parent of parents.get(row.id)) {
        const ref=typeof parent==='string'?{id:parent}:parent;
        const edge=within.find(item=>item.id===ref.id);
        if(!edge) within.push({kind:'within',...ref});
        else if(ref.regionCode) edge.regionCode=ref.regionCode;
      }
      row.related=[...within,...(row.related||[]).filter(ref=>ref.kind!=='within'&&ref.kind!=='contains')];
      if(locked.rename[row.id]) {
        const edit=locked.rename[row.id];
        assert.equal(row.originalName,edit.originalName);
        const oldName=row.name;
        row.name=edit.name;
        for(const key of ['activationName','chainBrand']) if([oldName,edit.originalName].includes(row[key])) delete row[key];
        for(const key of ['fullNames','lookupTerms','searchAliases','activationAliases','conditionalTriggers','chainBrandAliases'])
          if(row[key]) row[key]=row[key].filter(name=>name!==oldName && name!==edit.originalName);
      }
      const districts=official.has(row.id)?patch.districts:patch.reserveDistricts;
      (districts[district]||=[]).push(row);assert.ok(!seen.has(row.id));seen.add(row.id);
    }
  }
  assert.equal(seen.size,restored.size);
  for(const part of master.ordered(spec.activationIndex.parts)) for(const mode of master.json(part).rows) {
    if(!official.has(mode.id)) continue;
    assert.ok(!Object.hasOwn(mode,'originalName'));
    const edit=locked.rename[mode.id];
    if(edit) {
      const oldName=mode.name;
      mode.name=edit.name;
      for(const key of ['fullNames','lookupTerms','searchAliases','conditionalTriggers','chainBrandAliases'])
        if(mode[key]) mode[key]=[...new Set(mode[key].map(name=>name===oldName?edit.name:name).filter(name=>name!==edit.originalName))];
    }
    modes.set(JSON.stringify(mode),mode);
  }
  patch.activationRows=[...modes.values()];
  assert.equal(new Set(patch.activationRows.map(r=>r.id)).size,official.size);
  return patch;
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [command,legacy,baseline,output]=process.argv.slice(2);
  const locked=readJson(fileURLToPath(new URL('round50-ids.json',import.meta.url)));
  if(command==='extract') {
    assert.ok(!fs.existsSync(output));
    save(output,pack(correction(legacy,baseline,locked)));
  } else if(command==='build') console.log(publish(baseline,correction(legacy,baseline,locked),output,{inputCatalog:frozenCatalogName}));
  else throw Error('Use build LEGACY_PACKS BASELINE_V2 NEW_RELEASE or extract LEGACY_PACKS BASELINE_V2 NEW_EDITS_JSON');
}
