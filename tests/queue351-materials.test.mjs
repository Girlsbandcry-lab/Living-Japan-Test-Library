import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spatialMaterialRelease} from '../src/spatial-material-source.js';
import {createSharedMaterials} from '../src/shared-materials.js';
import {materialGroupId,materialOwnFragmentId,materialPackageId,selectMaterialFragments} from '../src/material-library.js';
import {migrateFlattenedEventState,loadBundledEventTargets} from '../src/flattened-event-migration.js';
import {materialSubjectTargets} from '../src/material-subject-targets.js';
import {addUserDataToData} from '../src/baseline.js';
import {buildPlaceMaterialIndex} from '../ui/place-materials.js';
import {materialPreviewVersions,renderMaterialPreview} from '../ui/material-preview.js';
import {readSpatialDraft,stageSpatialSubject} from '../src/spatial-material-subject.js';
import {spatialReadingSubject} from '../src/reading-data.js';

const names = ['japan-ev-SDQ20261126.4','japan-venues-gemini-v2','japan-outdoor-gemini-v2'];
const [events,venues,outdoors] = await Promise.all(names.map(name=>readFile(new URL('../data/materials/'+name+'.json',import.meta.url),'utf8').then(JSON.parse)));
const empty = JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
const sha = text => createHash('sha256').update(text).digest('hex');
const store = new Map(), transportFor = name => ({read:async()=>store.get(name),write:async v=>store.set(name,v)});
const shared = createSharedMaterials({mapId:'japan',bundledRelease:events,otherBundledReleases:[venues,outdoors],transportFor});
await shared.load();
const data = addUserDataToData({...empty,usesOfficialJapanEvents:true,sharedMaterials:shared.registration()});
const engine = {data,editableVariantsForPackage:id=>[{slotKey:'P/'+id,body:''}]};

test('2,007 篇官方稿逐篇散列及旧版整批正文、标题、地区、会期、触发、条件和成人标记完全一致',()=>{
  const expected = ['2004e416b939faca93ae1a50ce9baa190d4c4371d0eec69e6b834a337e06fa94',
    '5ab36452e9b5fc9b2a7fcdee563d4131c9aaed37034e3584ae862405d6c7a25a','4aa55df6aa104a96f27e59abd788cd71294bfb7c4115fd397043c98fea4c065b'];
  [events,venues,outdoors].forEach((file,i)=>{
    const {fragments}=spatialMaterialRelease(file), digest=createHash('sha256');
    assert.equal(fragments.length,[1006,764,237][i]);
    for (const f of fragments) {
      assert.equal(f.sourcePath,undefined);
      assert.notEqual(f.displayTitle,f.title);
      assert.deepEqual(f.bodyRef,{hash:sha(f.body),hasText:Boolean(f.body.trim()),charCount:[...f.body.trim()].length});
      digest.update(JSON.stringify([f.id,f.title,f.displayTitle||f.title,f.body,f.categoryId,f.subjectId||null,f.subjectName||null,
        f.activationKeywords||[],f.regionId,f.conditions,f.calendar,f.dateTrigger,f.eventPreview,f.scopeNote,f.defaultEnabled,f.adultOnly,f.ownBody])+'\n');
    }
    assert.equal(digest.digest('hex'),expected[i]);
  });
  assert.equal(events.categories.length,85);
});

test('旧活动组保留双切片关闭、单活动绑定与手写常设稿，可重复升级',async()=>{
  const targets=await loadBundledEventTargets(()=>events);
  assert.equal(targets.size,1005);
  const subject=[...targets.values()].find(t=>t.fragmentIds.length===2);
  const key=materialGroupId(subject.id), slot=materialOwnFragmentId(subject.id), textKey='P/'+materialPackageId(slot);
  const binding={entityId:'00001',categoryId:subject.id,enabled:true};
  const state={livingJapanSettings:{groups:{[key]:false}},materialLibrary:{categories:{[subject.id]:{name:'新活动名'}},bindings:{b:binding}},
    livingJapanTextOverrides:{records:{[textKey]:{body:'个人手写常设稿'}}}};
  assert.equal(migrateFlattenedEventState(state,targets),true);
  assert.equal(migrateFlattenedEventState(state,targets),false);
  assert.deepEqual(state.materialLibrary.bindings.b,binding);
  assert.equal(state.materialLibrary.fragments[slot].subjectId,subject.id);
  assert.equal(state.livingJapanTextOverrides.records[textKey].body,'个人手写常设稿');
  assert.equal(Object.hasOwn(state.livingJapanSettings.groups,key),false);
  for(const f of subject.fragmentIds) {
    assert.equal(state.livingJapanSettings.packages[materialPackageId(f)],false);
    assert.equal(state.materialLibrary.fragments[f].subjectName,'新活动名');
  }
  const picker=buildPlaceMaterialIndex(data.materialLibrary.categories,data.materialLibrary);
  assert.deepEqual(picker.byId.get(subject.id).category.fragmentIds,subject.fragmentIds);
  assert.equal(materialPreviewVersions(engine,subject.id).length,2);
  assert.ok(!data.materialLibrary.categories[subject.id]);
});

test('52 份特色稿在主体编辑、阅读和地点挂接均可单独选取，适用说明与开关对应同一片段',()=>{
  const library=data.materialLibrary;
  const targets=[...materialSubjectTargets(library).values()].filter(r=>r.scopeNote);
  assert.equal(targets.length,52);
  const picker=buildPlaceMaterialIndex(library.categories,library);
  const originals=new Map(), state={materialLibrary:{categories:{},fragments:{}},livingJapanTextOverrides:{records:{},orphans:{}}};
  for (const target of targets) {
    const pkg=materialPackageId(target.id);
    assert.equal(data.defaultSettings.packages[pkg],false);
    assert.equal(picker.byId.get(target.id).category.scopeNote,target.scopeNote);
    const preview=materialPreviewVersions(engine,target.id);
    assert.deepEqual(preview.map(row=>[row.packageId,row.optional,row.enabled]),[[pkg,true,false]]);
    assert.ok(renderMaterialPreview({rows:preview},[],(_action,label)=>label,library).includes('开启默认取用'));
    const reader=spatialReadingSubject(data,{materialFragmentId:target.id},true);
    assert.ok(reader.packageIds.includes(pkg));
    if (!originals.has(target.parentId)) originals.set(target.parentId,readSpatialDraft(engine,target.parentId,{},data.defaultSettings));
    const draft=originals.get(target.parentId), slice=draft.slices.find(s=>s.id===target.id);
    assert.equal(slice.scopeNote,target.scopeNote);
    stageSpatialSubject(state,data,{...draft,slices:draft.slices.map(s=>s===slice ? {...s,enabled:true} : s)},draft);
    assert.equal(state.livingJapanSettings.packages[pkg],true);
  }
});

test('地点点选特色稿仅在这家门店唤醒，活动别名与旧挂接均精准到一个主体',()=>{
  const places={p:{id:'00001',name:'设座店',climateRegionId:'jp'},q:{id:'00002',name:'普通店',climateRegionId:'jp'}};
  const common={placeContexts:[],resolveBody:()=>({body:'场所正文'}),blockReason:p=>p.defaultEnabled===false ? 'package_off' : null};
  const local={categories:{c:{id:'c',name:'便利店',layer:'IN'},d:{id:'d',name:'习俗',layer:'EV'}},places:{},fragments:{
    f:{id:'f',title:'堂食区',categoryId:'c',body:'堂食',regionId:'@any',scopeNote:'仅挂有座门店',defaultEnabled:false},
    a:{id:'a',title:'活动甲',subjectId:'legacy-a',categoryId:'d',regionId:'@any',body:'甲',activationKeywords:['甲活动']},
    b:{id:'b',title:'活动乙',subjectId:'legacy-b',categoryId:'d',regionId:'@any',body:'乙',activationKeywords:['乙活动']}},
    bindings:{here:{id:'here',entityId:'00001',categoryId:'f',enabled:true},custom:{id:'custom',entityId:'00001',categoryId:'legacy-a',enabled:true}}};
  local.places=Object.fromEntries(Object.values(places).map(v=>[v.id,v]));
  const board=addUserDataToData(empty,{materialLibrary:local});
  function matches(entity,extra={}) {
    const result=selectMaterialFragments({...common,data:board,settings:board.defaultSettings,
      placeContexts:entity ? [{entity}] : [],...extra});
    return result.packages.map(p=>p.materialFragmentId).filter(id=>['a','b','f'].includes(id)).sort();
  }
  assert.deepEqual(matches(places.p),['a','f']);
  assert.deepEqual(matches(places.q),[]);
  assert.deepEqual(matches(null,{keywordMatches:[{categoryId:'legacy-b',trigger:'乙活动'}]}),['b']);
  assert.deepEqual(matches(places.p,{blockReason:p=>p.materialFragmentId==='f' ? 'layer_off' : null}),['a']);
});

test('自报已预编译的外来作品仍须清洗且重新计算正文散列',async()=>{
  const author={format:'living-japan-materials',schemaVersion:1,mapId:'japan',authorId:'test',workId:'untrusted-hash',version:1,
    title:'外来稿',precompiled:1,categories:[{id:'c',name:'主题',layer:'EV'}],fragments:[{id:'f',categoryId:'c',regionId:'@any',title:'标题',
      body:'【正文开始】\n正文原文\n【正文结束】',bodyRef:{hash:'0'.repeat(64),hasText:true,charCount:99}}]};
  const shared=createSharedMaterials({mapId:'japan',transportFor});
  await shared.load();
  const saved=await shared.receive(author);
  assert.equal((await shared.readEdition(saved.key,1)).fragments[0].body,'正文原文');
  assert.equal(store.get('living-japan-material-body-'+sha('正文原文')+'.json'),'正文原文');
});
