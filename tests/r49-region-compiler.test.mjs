import test from 'node:test';
import {createHash} from 'node:crypto';
import {preserveResources} from '../scripts/metro-release/compile-national.mjs';
import {unchangedRegionOutput} from '../scripts/metro-release/national-name-update.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { gunzipSync } from 'node:zlib';
import { decodePlaceRows } from '../src/regional-place-codec.js';
import { encodeReserveRows } from '../scripts/metro-release/region-v2-encode.mjs';
import { RegionOutput,sha,pack,readJson,regionResourceReader } from '../scripts/metro-release/region-v2-io.mjs';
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

test('主表及储备表合并为约两兆的大块，逐份校验旧裸文件与新分组并保持物理与逻辑清单一致',t=>{
  const dir=mkdtempSync(path.join(os.tmpdir(),'lj-region-compiler-'));
  t.after(()=>{
    assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));
    assert.ok(path.basename(dir).startsWith('lj-region-compiler-'));
    rmSync(dir,{recursive:true});
  });
  const old=new RegionOutput(path.join(dir,'old'),'local'), fresh=new RegionOutput(path.join(dir,'fresh'),'local');
  const data=new Map(), placeTables=[];
  const listing={id:'local',name:'验证区域',regionCodes:['13'],dependencies:[]}, info={version:'local-test'};
  for(let i=0;i<13;i++) {
    const file='districts/'+i+'.json.gz',key='data/national/'+file;
    // Incompressible samples make the transfer budget reproducible across runs.
    const text=createHash('shake256',{outputLength:384*1024}).update('district '+i).digest('base64');
    const value={id:i,coordinates:[0.25,12.5],optional:null,body:text};
    data.set(key,value); placeTables.push({path:file});
    old.raw(key,pack(value)); fresh.district('130'+i,key,pack(value));
  }
  const searchPath='districts/search.json.gz';
  old.json(searchPath,{rows:[]}); fresh.json(searchPath,{rows:[]});
  const oldListing=old.finish({},listing,{},{...info}), oldManifest=readJson(path.join(old.root,oldListing.manifestUrl));
  assert.ok(fresh.pendingDistricts.length,'比较时还有未封装的小分片');
  preserveResources(fresh,oldManifest,old.root);
  const newListing=fresh.finish({},listing,{},info), newManifest=readJson(path.join(fresh.root,newListing.manifestUrl));
  const grouped=newManifest.chunks.filter(chunk=>Object.values(newManifest.files).some(ref=>ref.chunkId===chunk.id && ref.member));
  assert.equal(grouped.length,2);
  assert.ok(grouped.every(chunk=>chunk.bytes>=2*1024*1024 && chunk.bytes<=4*1024*1024));
  assert.ok(newManifest.chunks.length<oldManifest.chunks.length);
  assert.deepEqual(Object.keys(newManifest.files),Object.keys(oldManifest.files));
  const verify=unchangedRegionOutput(fresh.root,newManifest), read=regionResourceReader(fresh.root);
  for(const [key,value] of data) {
    assert.deepEqual(read(newManifest.files[key]),value);
    verify.district('',key,pack(value));
  }
  verify.json(searchPath,{rows:[]});
  verify.verify({placeTables,placeSearchPath:searchPath});
  assert.throws(()=>unchangedRegionOutput(fresh.root,newManifest).raw([...data.keys()][0],pack({id:'坏稿'})));
  t.diagnostic('13 个区表的分组压缩块为 '+grouped.map(row=>row.bytes).join('、')+' 字节；新旧全部 14 个逻辑文件相同。');
});
