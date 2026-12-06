import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { gunzipSync } from 'node:zlib';
import { decodePlaceRows } from '../src/regional-place-codec.js';
import { encodeReserveRows } from '../scripts/metro-release/region-v2-encode.mjs';
import { RegionOutput,sha } from '../scripts/metro-release/region-v2-io.mjs';
import { searchTuple,searchBytes } from '../scripts/metro-release/region-v2-places.mjs';

test('district dictionaries preserve every reserve field, absent values and exact coordinates after JSON transport',()=>{
  const shared={kind:'poi',adminNodeId:'00141',source:{namespace:'source'},typePathIds:['in','in.retail']};
  const coords={longitude:139.599220761004,latitude:35.88138261963627,method:'reviewed'};
  const rows=[
    {id:'00142',name:'甲',...shared,coordinates:coords,related:[{id:'00140',kind:'within'}],originalName:'甲店',chainBrand:'A'},
    {id:'00143',name:'乙',...shared,coordinates:{longitude:139.51,latitude:35.8,method:'fitted'},related:[],chainBrandAliases:[]},
    {id:'00144',name:'丙',...shared,coordinates:null,originalName:null,related:[]},
    {id:'00145',name:'丁',...shared,coordinates:{method:'unknown'},related:[]},
    {id:'00146',name:'戊',...shared,related:[],address:'门牌'},
  ];
  const table=JSON.parse(JSON.stringify(encodeReserveRows(rows)));
  assert.deepEqual(decodePlaceRows(table),rows);
  assert.deepEqual(decodePlaceRows({rows:[rows[0]]}),[rows[0]]);
  assert.deepEqual(decodePlaceRows({columns:['id','name'],rows:[['A','中文']]}),[{id:'A',name:'中文'}]);
});

test('official search resource uses searchable surfaces and registered aliases without the archived spelling',()=>{
  const row={id:'05K9A',name:'甲大厦',originalName:'历史档案名',classificationId:'a',displayType:'大楼',adminNodeId:'00001',searchAliases:['正式别称']};
  const tuple=searchTuple(row,row,new Map([['a','大楼']]));
  const json=JSON.parse(gunzipSync(searchBytes([tuple])));
  assert.equal(json.normalized,true);
  assert.deepEqual(json.rows[0][1],['甲大厦','正式别称']);
  assert.ok(!JSON.stringify(json).includes(row.originalName));
});

test('small neighbouring district tables retain distinct paths and one physical hash',()=>{
  const dir=mkdtempSync(path.join(os.tmpdir(),'lj-region-compiler-'));
  try {
    const out=new RegionOutput(dir,'metro');
    for(const code of ['13101','13102']) out.district(code,'data/'+code+'.json.gz',Buffer.from(JSON.stringify({rows:[{id:code}]})));
    const m=out.finish({source:{}},{id:'metro',name:'首都圈',regionCodes:['13'],dependencies:[]},{},{version:'test'});
    const manifest=JSON.parse(readFileSync(path.join(dir,m.manifestUrl)));
    const [a,b]=Object.values(manifest.files);
    assert.equal(a.chunkId,b.chunkId);
    const bytes=readFileSync(path.join(dir,'chunks',a.chunkId+'.gz'));
    assert.equal(sha(bytes),a.chunkId);
    const parsed=JSON.parse(gunzipSync(bytes));
    assert.deepEqual(parsed[a.member],{rows:[{id:'13101'}]});
    assert.deepEqual(parsed[b.member],{rows:[{id:'13102'}]});
  } finally {
    assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));
    assert.ok(path.basename(dir).startsWith('lj-region-compiler-'));
    rmSync(dir,{recursive:true});
  }
});
