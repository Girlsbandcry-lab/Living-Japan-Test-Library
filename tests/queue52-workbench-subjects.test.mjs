import {gzipSync} from 'node:zlib';
import {packSha256} from '../src/region-pack-resources.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createWorkbenchSourcePicker,copyPickedEntriesToDraft} from '../src/workbench-picker.js';
import {buildPortableMaterialsFile,buildWorkZipBundle} from '../src/workbench-zip.js';
import {createSharedMaterials} from '../src/shared-materials.js';
import {materialPackageId} from '../src/material-library.js';
import {MATERIAL_REGIONS} from '../src/material-catalog.js';

const root=new URL('../',import.meta.url);
const fetcher=async url=>{try{return new Response(await readFile(url));}catch{return new Response(null,{status:404});}};
const picker=opts=>createWorkbenchSourcePicker({baseUrl:root.href,fetcher,...opts});
const draft=()=>({mapId:'japan',packKind:'board-addon',title:'演示',authorId:'demo',workId:'sample',places:[]});
const all=async(p,id)=>(await p.readPage(id,{size:3000})).entries;
const kind='material-subject';
test('正式节庆和空间全库分主体挑拣，目录及默认关闭的附设切片完整',async()=>{
  const p=picker();
  const ev=await all(p,'off-ev-events');
  assert.equal(ev.length,1005);
  const repeated=ev.find(s=>s.members?.length===2);
  assert.ok(repeated);
  const release=buildPortableMaterialsFile(Object.assign(draft(),copy(ev)),'japan');
  assert.equal(release.categories.length,85);
  assert.equal(release.fragments.length,1006);
  assert.deepEqual(release.fragments.map(f=>f.body).sort(),(await p.loadPackEntries('off-ev-events')).map(e=>e.body).sort());
  let optional=0;
  for (const id of ['off-in-venues','off-ex-outdoor']) {
    const rows=await all(p,id);
    const subjects=rows.filter(r=>r.itemType===kind);
    const items=subjects.flatMap(r=>r.members);
    const file=buildPortableMaterialsFile(Object.assign(draft(),copy(subjects)),'japan');
    assert.equal(file.fragments.length,items.length);
    for (const [i,e] of items.entries()) {
      assert.equal(file.fragments[i].body,e.body);
      assert.deepEqual(file.fragments[i].conditions || {},e.conditions);
      assert.equal(file.fragments[i].defaultEnabled,e.spatial.metadata.defaultEnabled);
      if (e.spatial.metadata.defaultEnabled===false) optional++;
    }
  }
  assert.equal(optional,52);
});
function copy(entries) {
  const target=draft();
  copyPickedEntriesToDraft(target,entries);
  return target;
}
test('东京环境按主体及地区收编，所有原切片及字句可重新收稿',async()=>{
  const p=picker(),packs=(await p.listPacks()).filter(r=>r.id.startsWith('off-tn-'));
  const chosen=(await Promise.all(packs.map(r=>all(p,r.id)))).flat();
  assert.ok(chosen.every(row=>row.itemType===kind));
  const target=copy(chosen),file=buildPortableMaterialsFile(target,'japan');
  assert.equal(file.fragments.length,1142);
  const files=new Map();
  const shared=createSharedMaterials({mapId:'japan',transportFor:k=>({read:async()=>files.get(k),write:async v=>files.set(k,structuredClone(v))})});
  await shared.load();const receipt=await shared.receive(file);await shared.adopt(receipt.key,receipt.version);
  const edition=await shared.readEdition(receipt.key,receipt.version);
  assert.deepEqual(edition.fragments.map(f=>[f.body,f.regionId,f.conditions||{}]),chosen.flatMap(r=>r.members).map(e=>[e.body,e.environment.regionId,e.conditions]));
});
test('他人作品与个人单篇改稿整组带出，作者空主题可安装且个人源保持原样',async()=>{
  const rootCat={id:'root',name:'归档',layer:'TN'},cat={id:'dew',parentId:'root',name:'露色',layer:'TN'},empty={id:'void',parentId:'root',name:'待填主体',layer:'TN',environmentKind:'subject',authorRegionId:'@any'};
  const base={id:'b',title:'露色',body:'原始常设',regionId:'@any',categoryId:'dew',subjectId:'dew1',environmentRole:'base'};
  const slice={...base,id:'s',environmentRole:'slice',title:'露色·迟暮',body:'原始切片',conditions:{startTime:'19:00',endTime:'22:00'},defaultEnabled:false};
  const lib={categories:{root:rootCat,dew:cat,void:empty},regions:Object.fromEntries(MATERIAL_REGIONS.map(r=>[r.id,r])),fragments:{b:base,s:slice}};
  const personal={materialLibrary:{categories:{void:empty}},livingJapanTextOverrides:{records:{['P/'+materialPackageId(slice.id)]:{body:'个人修改'}}}};
  const p=picker({sharedMaterials:{list:()=>[{authorId:'author',workId:'other',key:'k',version:1}],readEdition:async()=>({...lib,fragments:[base,slice]})},
    store:{read:()=>structuredClone(personal)},readPersonalLibrary:()=>lib});
  for (const [id,body] of [['work-mat:author:other:v1','原始切片'],['personal-materials-pack','个人修改']]) {
    const rows=await all(p,id),subject=rows.find(r=>r.itemType===kind);
    assert.equal(subject.base.body,'原始常设');assert.equal(subject.slices[0].entry.body,body);
    assert.equal(subject.slices[0].name,'迟暮');
    const target=copy(rows),zip=await buildWorkZipBundle(target);
    assert.ok(zip.materialsFile.categories.some(c=>c.id==='void' && c.environmentKind==='subject'));
    assert.equal(zip.materialsFile.fragments.find(f=>f.defaultEnabled===false).body,body);
  }
  assert.equal(lib.fragments.s.body,'原始切片');
});

test('已下载未启用地区包可整组读取自己的原生词条，包开关原样保留',async()=>{
  const category={id:'dew',name:'露色',layer:'TN'};
  const a={id:'a',regionId:'@any',categoryId:'dew',environmentRole:'base',title:'露色',body:'测试常设'};
  const b={...a,id:'b',environmentRole:'slice',title:'露色·夜晚',body:'测试夜晚',conditions:{startTime:'21:00',endTime:'23:00'},defaultEnabled:false};
  const bytes=gzipSync(JSON.stringify({materialLibrary:{categories:{dew:category},fragments:{a,b}}}));
  const sha=await packSha256(bytes);
  const chunk={id:'c',sha256:sha,bytes:bytes.length,url:'/mock/region.gz'};
  const registry={schemaVersion:2,packages:{demo:{enabled:false,installed:{manifest:{id:'demo',schemaVersion:2,name:'测试地区',version:'1',dependencies:[],chunks:[chunk],files:{'data/runtime/runtime.json':{chunkId:'c',bytes:bytes.length}}}}}},chunks:{[sha]:chunk}};
  const p=picker({sharedMaterialTransportFor:()=>({read:()=>registry}),fetcher:async url=>String(url).includes('region.gz')?new Response(bytes):new Response(null,{status:404})});
  const groups=await all(p,'reg-pack-demo');
  assert.equal(groups.length,1);assert.equal(groups[0].slices.length,1);
  const result=buildPortableMaterialsFile(copy(groups),'japan');
  assert.deepEqual(result.fragments.map(f=>[f.body,f.defaultEnabled]),[['测试常设',undefined],['测试夜晚',false]]);
  assert.equal(registry.packages.demo.enabled,false);
});
