import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createWorkbenchSourcePicker, copyPickedEntriesToDraft} from '../src/workbench-picker.js';
import {buildPortableMaterialsFile} from '../src/workbench-zip.js';
import {createSharedMaterials} from '../src/shared-materials.js';
import {materialPackageId} from '../src/material-library.js';
import {JAPAN_SPATIAL_DIRECTORY} from '../data/materials/japan-spatial-directory.js';

const root = new URL('../',import.meta.url);
const fetcher = async url => {
  try { return new Response(await readFile(url)); }
  catch { return new Response(null,{status:404}); }
};
const picker = options => createWorkbenchSourcePicker({baseUrl:root.href,fetcher,...options});
const draft = () => ({authorId:'writer',workId:'sky',mapId:'sky',title:'星海',packKind:'standalone-board',version:1});
function book(mapId) {
  const files = new Map();
  return createSharedMaterials({mapId,transportFor:key=>({
    read:async()=>structuredClone(files.get(key)), write:async value=>files.set(key,structuredClone(value))
  })});
}
for (const [source,pack] of [['venues','off-in-venues'],['outdoor','off-ex-outdoor']]) {
  test('官方空间词条逐篇挑拣、复制、导出、实际收稿保全 '+source,async()=>{
    const raw = JSON.parse(await readFile(new URL('data/materials/japan-'+source+'-gemini-v2.json',root)));
    const fragments = Object.entries(raw.subjects).flatMap(([categoryId,subject])=>[
      ...(subject.base ? [{...subject.base,categoryId,ownBody:true}] : []),
      ...subject.slices.map(slice=>({...slice,categoryId,ownBody:false})),
    ]);
    const entries = await picker().loadPackEntries(pack);
    const byId = new Map(entries.map(entry=>[entry.id,entry]));
    const work = draft();
    copyPickedEntriesToDraft(work,fragments.map(f=>byId.get(pack+':'+f.id)));
    const release = buildPortableMaterialsFile(work,'sky');
    const library = book('sky');
    await library.load();
    const {key,version} = await library.receive(release);
    await library.adopt(key,version);
    const reopened = await library.readEdition(key,version);
    const registration = library.registration();
    const rows = library.list().find(book=>book.key===key).fragments;
    for (const [i,source] of fragments.entries()) {
      const {id,bodyRef,...expected} = source;
      assert.deepEqual(registration.fragments[rows[i].runtimeId].sharedBodyRef,bodyRef,id+' 收稿复核摘要');
      for (const [field,value] of Object.entries(expected)) {
        const read = reopened.fragments[i];
        assert.deepEqual(field==='conditions' ? read.conditions || {} : read[field],value,id+' '+field);
      }
    }
    const first = fragments[0];
    const single = draft();
    copyPickedEntriesToDraft(single,[byId.get(pack+':'+first.id)]);
    const expectedPath = new Set();
    const directory = new Map(JAPAN_SPATIAL_DIRECTORY.map(c=>[c.id,c]));
    for (let node=directory.get(first.categoryId);node;node=directory.get(node.parentId)) expectedPath.add(node.id);
    assert.deepEqual(new Set(single.workbenchCategories.map(c=>c.id)),expectedPath);
  });
}

test('个人文本覆盖槽、作品草稿以及已停用的指定收稿版本分别读取原文和必要父链',async()=>{
  const categories = [
    {id:'guild',name:'公会',nodeRole:'place_type',layer:'IN',spatialKind:'folder',expansionTag:'工坊与工具'},
    {id:'glass',name:'玻璃工坊',nodeRole:'place_type',layer:'IN',parentId:'guild'},
  ];
  const regions = [{id:'north',name:'北方'},{id:'fjord',name:'峡湾',parentId:'north'}];
  const fragment = {id:'open',title:'夜工',categoryId:'glass',regionId:'fjord',ownBody:false,
    conditions:{weekdays:[2],weatherTypes:['snow']},scopeNote:'需挂接',defaultEnabled:false,body:'雪夜\r\n锤音'};
  const library = book('sky');
  await library.load();
  const source = {format:'living-japan-materials',schemaVersion:1,authorId:'smith',workId:'guilds',mapId:'sky',
    title:'峡湾工坊',version:1,categories:categories.map(c=>({...c,canonicalId:c.id})),regions,fragments:[fragment]};
  const {key} = await library.receive(source);
  await library.receive({...source,version:2,fragments:[{...fragment,body:'新版'}]});
  await library.adopt(key,2);
  const live = {categories:Object.fromEntries(categories.map(c=>[c.id,c])),regions,
    fragments:{open:fragment,base:{id:'base',title:'常设工坊',categoryId:'glass',ownBody:true,regionId:'@any'}}};
  const stored = {materialLibrary:{},livingJapanTextOverrides:{records:{
    ['P/'+materialPackageId('base')]:{body:'我写的\r\n\r\n基底'},
    ['P/'+materialPackageId('open')]:{body:fragment.body},
  }}};
  const authorRelease = {workbenchCategories:categories,workbenchRegions:regions,
    workbenchMaterials:[{...fragment,ch:'IN',branch:'公会 / 玻璃工坊',cond:'自定显示名'}]};
  const localWorks = {list:async()=>({maps:[{mapId:'sky',works:[{authorId:'smith',workId:'test',version:1}]}]}),
    readVersion:async()=>authorRelease};
  const sourcePicker = picker({sharedMaterials:library,localWorks,store:{read:()=>stored},readPersonalLibrary:()=>live});
  for (const pack of ['work-mat:smith:guilds:v1','work-places:sky:smith:test','personal-materials-pack']) {
    const chosen = await sourcePicker.loadPackEntries(pack);
    const target = draft();
    copyPickedEntriesToDraft(target,chosen);
    const copy = target.workbenchMaterials.find(row=>row.title==='夜工');
    assert.deepEqual(copy.conditions,fragment.conditions);
    assert.equal(copy.body,fragment.body);
    assert.equal(copy.categoryId,'glass');
    assert.equal(copy.ownBody,false);
    assert.equal(copy.defaultEnabled,false);
    assert.deepEqual(target.workbenchCategories,categories);
    assert.deepEqual(target.workbenchRegions,regions);
    if (pack==='personal-materials-pack') assert.equal(target.workbenchMaterials.find(row=>row.ownBody).body,'我写的\r\n\r\n基底');
  }
  assert.deepEqual(library.list().map(row=>row.active),[false,true]);
});
