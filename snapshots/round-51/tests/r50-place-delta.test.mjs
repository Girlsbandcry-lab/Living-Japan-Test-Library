import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createRegionalPlaceStore} from '../src/regional-place-store.js';

test('the application requests the catalog for split reserve revisions',()=>{
  const config=JSON.parse(readFileSync(new URL('../data/region-pack-source.json',import.meta.url)));
  assert.equal(new URL(config.catalogUrl).pathname.split('/').at(-1),'catalog-reserve-delta.json');
});

test('a split revision routes reserve numbers without exposing optional rows or chat words', async()=>{
  const promoted={id:'00020',name:'青山Park Tower',originalName:'青山パークタワー',classificationId:'tower',displayType:'高楼'};
  const returned={id:'00021',name:'小商店'};
  const data={base:{rows:[]},reserve:{rows:[{...promoted,name:'旧名'}]},words:{rows:[]},search:{rows:[]},
    coreDelta:{districts:{A:[promoted]},reserveIds:{A:['00021']},activationRows:[{id:promoted.id,name:promoted.name,fullNames:[promoted.name]}]},
    reserveDelta:{reserveDistricts:{A:{rows:[returned]}}}};
  for(const enabled of [false,true]) {
    const spec={categories:[{id:'tower',name:'高楼'}],placeTables:[{path:'base',districtCode:'A'},...(enabled?[{path:'reserve',districtCode:'A',reserve:true}]:[])],
      placeSearchPaths:['search'],placeActivationPaths:['words'],placeDeltaPaths:enabled?['reserveDelta','coreDelta']:['coreDelta']};
    const store=createRegionalPlaceStore({spec,read:path=>data[path],project:()=>null});
    assert.equal(await store.reserveStatus(returned.id),enabled?'installed':'uninstalled');
    assert.equal((await store.resolve(returned.id))?.name,enabled?'小商店':undefined);
    assert.equal((await store.resolve(promoted.id)).name,promoted.name);
    assert.equal((await store.readTable('base')).rows.length,1);
    if(enabled) assert.deepEqual((await store.readTable('reserve')).rows.map(r=>r.id),[returned.id]);
    const matches=await store.searchIdsByTable(['base','reserve'],r=>r.fields.includes('高楼')||r.fields.includes(promoted.originalName));
    assert.deepEqual([...matches.values()].map(v=>v.size),[0,0]);
    assert.equal([...(await store.activationVocabulary()).values()].flat().some(row=>row.id===returned.id),false);
  }
});
