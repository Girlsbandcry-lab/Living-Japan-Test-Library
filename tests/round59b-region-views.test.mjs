import test from 'node:test';
import assert from 'node:assert/strict';
import { composeRegionIndex } from '../src/region-pack-runtime.js';
import { createGeo2Viewport } from '../src/geo2-viewport.js';
import { createRegionalMapResources } from '../src/regional-map-resources.js';

test('多个地区同装时保留各地 GEO2 描述和行政节点，乱序启用仍能找到两个大区', () => {
  const core = {nationalManifest:{adminNodes:[{id:'country'}]},availableRegions:[],regionPackageIds:{}};
  const packs = ['common','chubu','kinki'].map(id => ({id,nationalManifestFragment:{
    geo2Offline:{[id]:{resources:[]}}, adminNodes:[{id,parentId:'country'}],
  }}));
  for (const manifests of [packs,[...packs].reverse()]) {
    const index=composeRegionIndex(core,{manifests});
    assert.deepEqual(Object.keys(index.geo2Offline).sort(),['chubu','common','kinki']);
    assert.deepEqual(index.adminNodes.map(n=>n.id).sort(),['chubu','common','country','kinki']);
  }
});

test('同一窗口从中部切另一地区重读本区图层，按格网选择实路且不读取预览点名',async()=>{
  const spec=id=>({packageId:id,code:id});
  const files=new Map(), reads=[];
  function area(id){
    const file=(name,layer,records,b)=>{
      const path='geo2/'+id+'/'+name+'.json';
      files.set(path,{records});return {path:'data/national/'+path,layer,b};
    };
    return {gridUnits:16,resources:[
      file('green','water-green',[{k:'water',b:[0,0,2,2],d:id},{k:'river',b:[0,0,2,2],d:id+'river'}]),
      file('road0','roads',[{bounds:[0,0,16,16],roads:[{k:'primary',d:id+'road'}]}]),
      file('road1','roads',[]),file('cells','cell-index',[[0,0,0],[100,100,1]]),file('look','places',[]),
    ]};
  }
  const view=createGeo2Viewport({geo2Offline:{chubu:area('chubu'),tohoku:area('tohoku')}},
    async path=>{reads.push(path);return files.get(path);});
  const box=[0,0,4,4];
  for(const id of ['chubu','tohoku']){
    const frame=await view(spec(id),box,'detail',6);
    assert.deepEqual([frame.water[0].d,frame.river[0].d,frame.roads[0].d],[id,id+'river',id+'road']);
    assert.equal(await view(spec(id),box,'detail',6),frame);
  }
  assert.equal(await view(spec('metro'),box,'detail',6),null);
  assert.ok(reads.every(name=>!name.includes('road1') && !name.includes('look')));
  view.clear();
  assert.equal((await view(spec('chubu'),box,'detail',6)).roads.length,1);
  assert.equal(reads.filter(name=>name==='geo2/chubu/green.json').length,2);
});

test('只有首都圈配置精细图层时，明确查询外区不会误读首都圈目录', async()=>{
  const calls=[];
  const resources=createRegionalMapResources({index:{views:[{code:'metro',mapAssetsPath:'metro.json'}]},
    read:async path=>{calls.push(path);return {};}});
  assert.equal(await resources.config('kinki'),null);
  await resources.config('metro');
  assert.deepEqual(calls,['metro.json']);
});
