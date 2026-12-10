import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createSharedMaterials} from '../src/shared-materials.js';
import {addUserDataToData,createBaselineEngine} from '../src/baseline.js';
import {createSession} from '../src/session.js';
import {createUserStore} from '../src/storage.js';
import {createBoardCatalog} from '../src/board-catalog.js';
import {createBoardRuntime} from '../src/board-runtime.js';
import {createPlaceReadingIndex} from '../src/place-reading.js';
import {materialPreviewVersions} from '../ui/material-preview.js';
import {migratePersonalMaterialIds} from '../src/personal-material-ids.js';
import {sharedMaterialId} from '../src/material-identifiers.js';
import {buildMaterialsModel} from '../ui/materials.js';
import {spatialMaterialRelease} from '../src/spatial-material-source.js';
import {validateComponentFile} from '../src/portable-components.js';
import {cleanMaterialDisplayTitle, materialPromptHeading, materialGroupId, materialOwnFragmentId, materialPackageId,
  materialCategoryNodeId, resolveAutoPlaceTypeCategory, selectMaterialFragments, singleEntryCategoryTarget} from '../src/material-library.js';

const load = async name => JSON.parse(await readFile(new URL('../data/' + name, import.meta.url), 'utf8'));
const [runtime, events, venues, outdoors] = await Promise.all(['empty-runtime.json','materials/japan-ev-SDQ20261126.4.json',
  'materials/japan-venues-gemini-v2.json','materials/japan-outdoor-gemini-v2.json'].map(load));
const official = createSharedMaterials({mapId:'japan',bundledRelease:events,otherBundledReleases:[venues,outdoors],
  transportFor:()=>({read:async()=>null})});
await official.load();
const registered = official.registration();
const data = addUserDataToData({...runtime,sharedMaterials:registered,usesOfficialJapanEvents:true,usesOfficialJapanVenues:true});
const bySource = new Map(Object.values(registered.fragments).map(f=>[f.officialEventSourceId,f]));
const bodyBySource = new Map(events.fragments.map(f=>[f.id,f.body]));

test('A4 活动条件随正式作品导入，关键词在季节内全天适用，公共活动保留时段', async () => {
  const files = await readdir(new URL('../data/materials/',import.meta.url));
  assert.ok(!files.some(name=>name.startsWith('japan-ev-conditions-')));
  assert.deepEqual(validateComponentFile(events),{valid:true,errors:[]});
  const examples = [['初三夏季部活引退式',7,21],['高三夏季部活引退式',7,23],['通夜',7,23],['定年退职欢送会',7,23]];
  for (const [title,month,hour] of examples) {
    const src=events.fragments.find(f=>f.title===title), f=bySource.get(src.id);
    assert.equal(f.conditions?.startTime,undefined);
    const preview=selectMaterialFragments({data, settings:data.defaultSettings,
      storyState:{date:{year:2013,month,day:20},clockEndpoint:{hour,minute:0}},
      keywordMatches:[{categoryId:f.categoryId,trigger:title}], blockReason:()=>null,
      resolveBody:item=>({body:bodyBySource.get(data.materialLibrary.fragments[item.materialFragmentId]?.officialEventSourceId) || ''})});
    assert.ok(preview.packages.some(row=>row.materialFragmentId===f.id),title);
  }
  for (const [text,title,month,day] of [['晚上十一点聊起葬礼守夜','通夜',7,20],['深夜十一点还在回想职场送别会','人事异动壮行送别会',3,24]]) {
    const source=events.fragments.find(f=>f.title===title), f=bySource.get(source.id);
    const words=data.materialLibrary.categories[f.categoryId].activationKeywords;
    const hits=words.filter(w=>text.includes(w));
    assert.equal(hits.length,1);assert.ok(!text.includes(title));
    const result=selectMaterialFragments({data,settings:data.defaultSettings,storyState:{date:{year:2013,month,day},clockEndpoint:{hour:23,minute:0}},
      keywordMatches:[{categoryId:f.categoryId,trigger:hits[0]}],blockReason:()=>null,resolveBody:item=>({body:bodyBySource.get(data.materialLibrary.fragments[item.materialFragmentId]?.officialEventSourceId)||''})});
    assert.ok(result.packages.some(row=>row.materialFragmentId===f.id));
  }
  assert.equal(events.fragments.find(f=>f.title===examples[0][0]).calendar.start.month,7);
  for(const title of ['热海海上花火大会','函馆朝市','夜间水族馆特设开放'])
    assert.ok(events.fragments.find(f=>f.title===title).conditions.startTime,title);
  const sanja=bySource.get('FJPZ47KFM');
  const alias=data.materialLibrary.categories[sanja.categoryId].activationKeywords.find(w=>'银座说起三社祭'.includes(w));
  assert.equal(alias,'三社祭');
  for (const onsite of [false,true]) {
    const result=selectMaterialFragments({data,settings:data.defaultSettings,
      storyState:{date:{year:2013,month:5,day:18},clockEndpoint:{hour:14},weather:{type:'clear'}},
      keywordMatches:[{categoryId:sanja.categoryId,trigger:alias}],
      replacedEventIds:onsite ? [sanja.officialEventSourceId] : [],blockReason:()=>null,resolveBody:item=>({body:bodyBySource.get(data.materialLibrary.fragments[item.materialFragmentId]?.officialEventSourceId)||''})});
    assert.equal(result.packages.some(row=>row.materialFragmentId===sanja.id),!onsite);
  }
  const source=Object.values(registered.fragments).find(f=>f.eventPreview?.planning);
  const modified=structuredClone(source);
  modified.eventPreview={...modified.eventPreview,placeNames:['私人会场'],planning:{...modified.eventPreview.planning,leadDays:5}};
  const edited=addUserDataToData({...runtime,sharedMaterials:registered},{materialLibrary:{fragments:{[source.id]:modified},categories:{[source.categoryId]:{activationKeywords:['私人关键词']}}}});
  assert.deepEqual(edited.materialLibrary.fragments[source.id].eventPreview,modified.eventPreview);
  assert.deepEqual(edited.materialLibrary.categories[source.categoryId].activationKeywords,['私人关键词']);
  assert.notDeepEqual(registered.fragments[source.id].eventPreview.placeNames,['私人会场']);
});

test('A2 三态标题独立，所有空间主体的常设与切片均可定位至正文槽', () => {
  for (const work of [venues,outdoors]) {
    const rows = spatialMaterialRelease(work).fragments;
    assert.equal(rows.length,work === venues ? 764 : 237);
    const runtimeRows = official.list().find(w=>w.workId === work.workId && w.active).fragments;
    const lookup = new Map(runtimeRows.map(row=>[row.id,row]));
    for (const row of rows) {
      const receipt = lookup.get(row.id);
      const fragment = data.materialLibrary.fragments[receipt.runtimeId];
      assert.equal(fragment.categoryId,row.categoryId);
      assert.equal(receipt.termId,row.categoryId);
      assert.equal(fragment.title,row.title);
      if (row.ownBody) assert.equal(fragment.id,materialOwnFragmentId(row.categoryId));
      else assert.ok(!row.title.startsWith(data.materialLibrary.categories[row.categoryId].name+'·'),row.title);
    }
  }
  const c={name:'综合商厦与车站商业楼',layer:'IN'};
  const slices=['常设基底','雨天地下连通切片'].map(label=>({title:c.name+'·'+label}));
  assert.deepEqual(slices.map(f=>materialPromptHeading(f,c)),Array(2).fill({mode:'category',title:c.name}));
  assert.deepEqual(materialPromptHeading({...slices[0],headingMode:'formal',displayTitle:'作者展示名'},c),{mode:'formal',title:'作者展示名'});
  assert.deepEqual(materialPromptHeading({}, {layer:'TN'}),{mode:'none',title:''});
  assert.equal(cleanMaterialDisplayTitle('天皇诞生日_令和2月23日版'),'天皇诞生日');
  const sharedCategory = Object.values(registered.categories).find(c => c.layer === 'IN' && c.canonicalId && Object.values(registered.fragments).some(f=>f.categoryId===c.id));
  const sourceFragment=Object.values(registered.fragments).find(f=>f.categoryId===sharedCategory.id);
  const personal={materialLibrary:{categories:{[sharedCategory.id]:{headingMode:'none'}}}};
  const custom=addUserDataToData({...runtime,sharedMaterials:registered,usesOfficialJapanVenues:true},personal);
  assert.equal(custom.packages.find(p=>p.materialFragmentId===sourceFragment.id).promptHeading.mode,'none');

});

test('A5 单子同名与六处旧工程目录，旧设置及绑定保全', () => {
  const key=createHash('sha256').update(JSON.stringify(['japan',events.authorId,events.workId])).digest('hex');
  const runtimeId=id=>sharedMaterialId(key,id,'category');
  const leaves=['TO1ILEOG3','TUEEVB9UT','TKE8WHWVF','TRJ7GW0D9','TIXH8M9LI','TMK4PXMQW','T963AR983'];
  const retired=['DY56QUU5C','D9WI61I26','DYJ2EJZDE','DMVZPURV1','DRB3W5OWW','DAGM6KFQA'];
  const model=buildMaterialsModel({data});
  for(const [i,id] of leaves.entries()){
    const c=runtimeId(id),target=singleEntryCategoryTarget(data.materialLibrary,c);
    assert.equal(target?.category.id,c);
    const node=model.nodes.get(materialCategoryNodeId(c));
    assert.equal(node.flattened,true);assert.deepEqual(node.children,[]);
    assert.equal(model.packageNodes.get(materialPackageId(target.fragment.id)),node);
    if(!i)continue;
    const old=runtimeId(retired[i-1]),binding='place-edit:00001:'+old;
    assert.equal(registered.categories[old],undefined);
    assert.equal(registered.categories[c].parentId,runtimeId(['DDM0TVY1F','DDM0TVY1F','DMQLERRYR','DMQLERRYR','DOIGHFQY6','DOIGHFQY6'][i-1]));
    const saved={livingJapanSettings:{groups:{[materialGroupId(old)]:false}},materialLibrary:{bindings:{[binding]:{entityId:'00001',categoryId:old}}}};
    migratePersonalMaterialIds(saved);
    assert.equal(saved.livingJapanSettings.groups[materialGroupId(c)],false);
    assert.equal(saved.materialLibrary.bindings['place-edit:00001:'+c].categoryId,c);
  }
  const personal={categories:{leaf:{id:'leaf',layer:'IN'}},fragments:{one:{id:'one',categoryId:'leaf',body:'正文'}}};
  assert.equal(singleEntryCategoryTarget(personal,'leaf'),null);
  personal.fragments.two={id:'two',categoryId:'leaf',body:''};
  assert.equal(singleEntryCategoryTarget(personal,'leaf'),null);
});

test('A5 细分类没有正文时逐级找父目录启用的本类通稿，不取父级的旁支切片', () => {
  const category=(id,parentId)=>({id,parentId,name:id,layer:'IN'});
  const own=materialOwnFragmentId('middle'), outer=materialOwnFragmentId('broad');
  const saved={materialLibrary:{categories:{fine:category('fine','middle'),middle:category('middle','broad'),broad:category('broad')},
    fragments:{[own]:{id:own,title:'middle',categoryId:'middle',regionId:'@any',ownBody:true,body:'父类通稿'},
      [outer]:{id:outer,title:'broad',categoryId:'broad',regionId:'@any',ownBody:true,body:'祖类通稿'},
      other:{id:'other',title:'旁支',categoryId:'middle',regionId:'@any',body:'旁支'}}}};
  const custom=addUserDataToData({...runtime},saved), entity={id:'00001',materialTypeId:'fine',climateRegionId:'jp'};
  assert.equal(resolveAutoPlaceTypeCategory(entity,custom),'middle');
  for(const disabled of [null,materialPackageId(own)]){
    const res=selectMaterialFragments({data:custom,settings:custom.defaultSettings,placeContexts:[{entity}],
      blockReason:p=>p.id===disabled?'package_off':null, resolveBody:p=>({body:p.body || ''})});
    assert.deepEqual(res.packages.filter(p=>p.layer==='IN').map(p=>p.materialFragmentId),[disabled?outer:own]);
  }
});

test('仅有晚间切片的细类在白天使用最近的父级基底，晚上使用自己的匹配切片', () => {
  const parent = '街角餐馆', child = '深夜餐馆';
  const id = materialOwnFragmentId(parent);
  const categories = {
    [parent]:{id:parent,layer:'IN',name:parent},
    [child]:{id:child,layer:'IN',name:child,parentId:parent},
  };
  const fragments = {
    [id]:{id,categoryId:parent,title:'基底',regionId:'@any',ownBody:true,body:'餐馆通稿'},
    night:{id:'night',categoryId:child,title:'晚间',regionId:'@any',body:'晚间营业',conditions:{startTime:'18:00',endTime:'23:59'}},
  };
  const d = addUserDataToData({...runtime},{materialLibrary:{categories,fragments}});
  const run = (hour,settings=d.defaultSettings) => selectMaterialFragments({data:d,settings,placeContexts:[{entity:{id:'00001',materialTypeId:child,climateRegionId:'jp'}}],
    storyState:{clockEndpoint:{hour}},blockReason:p=>p.controlGroupIds.some(g=>settings.groups?.[g]===false) || settings.packages?.[p.id]===false ? 'off' : null,
    resolveBody:p=>({body:p.body})}).packages.filter(p=>p.layer==='IN').map(p=>p.materialFragmentId);
  assert.deepEqual(run(12),[id]);
  assert.deepEqual(run(22),['night']);
  const closedSlice = {...d.defaultSettings,packages:{...d.defaultSettings.packages,[materialPackageId('night')]:false}};
  assert.deepEqual(run(22,closedSlice),[id]);
  const closedClass = {...d.defaultSettings,groups:{...d.defaultSettings.groups,[materialGroupId(child)]:false}};
  assert.deepEqual(run(12,closedClass),[]);
  assert.deepEqual(run(22,closedClass),[]);
  d.materialLibrary.bindings.pause = {id:'pause',entityId:'00001',categoryId:child,enabled:false};
  assert.deepEqual(run(12),[]);
  assert.deepEqual(run(22),[]);
  assert.equal(singleEntryCategoryTarget(d.materialLibrary,child),null);
});

test('自建空分类在本板块保存、改名，默认分类与手动挂接均只继承父夹常设稿',async()=>{
  const board = {id:'castle',name:'架空王城',activationRule:'folder',places:[],materials:[]};
  const base = createBoardRuntime(structuredClone(runtime),board);
  const catalog = createBoardCatalog(board,{data:base});
  let disk=null;
  const store = createUserStore({mapId:board.id,transport:{read:async()=>structuredClone(disk),write:async v=>{disk=structuredClone(v);}}});
  await store.load();
  await catalog.prepare(store.read());
  const session=createSession({store,engine:createBaselineEngine(base),prepareUserData:catalog.prepare});
  const api=session.runtime;
  const parent=await api.createSpatialCategory({name:'王城工坊',layer:'IN'});
  const leaf=await api.createSpatialCategory({name:'空白铸钟室',layer:'IN',parentId:parent.id});
  const own=materialOwnFragmentId(parent.id), leafOwn=materialOwnFragmentId(leaf.id);
  const initial=session.engine.data.materialLibrary;
  assert.equal(initial.categories[leaf.id].nodeRole,'place_type');
  assert.ok(initial.fragments[leafOwn]?.ownBody);
  assert.equal(initial.categories['in.retail'],undefined);
  await store.update(draft=>{
    draft.placeEdits.created['00001']={name:'石墙小屋',typeId:leaf.id,type:leaf.name};
    draft.placeEdits.created['00002']={name:'驿舍',bindings:[{categoryId:leaf.id,enabled:true}]};
  });
  const lib=store.read().materialLibrary;
  const addBody=(id,categoryId,body,ownBody=false)=>({id,title:body,categoryId,body,ownBody,regionId:'@any'});
  Object.assign(lib.fragments,{[own]:addBody(own,parent.id,'工坊通稿',true),sibling:addBody('sibling',parent.id,'不应继承的旁支切片')});
  await api.saveMaterialLibrary(lib);
  const place=id=>session.engine.data.canonicalPlaceContexts.rows[id];
  assert.deepEqual(place('00001').typePathIds,['layer:IN',parent.id,leaf.id]);
  assert.deepEqual((await catalog.resolve('00001')).typePathIds,place('00001').typePathIds);
  const chosen=id=>{
    const data=session.engine.data;
    return selectMaterialFragments({data,settings:data.defaultSettings,placeContexts:[{entity:place(id)}],
      resolveBody:p=>({body:p.body}),blockReason:()=>null}).packages.filter(p=>p.layer==='IN').map(p=>p.materialFragmentId);
  };
  const read=id=>createPlaceReadingIndex(session.engine.data,store.read()).stats(place(id)).fragments.map(f=>f.id);
  for(const id of ['00001','00002']){assert.deepEqual(chosen(id),[own]);assert.deepEqual(read(id),[own]);}
  assert.deepEqual(materialPreviewVersions(session.engine,parent.id,{},'base').map(v=>v.body),['工坊通稿']);
  lib.categories[leaf.id].name='铸钟工坊';
  lib.fragments[leafOwn]=addBody(leafOwn,leaf.id,'铸钟专稿',true);
  await api.saveMaterialLibrary(lib);
  for(const id of ['00001','00002']){assert.deepEqual(chosen(id),[leafOwn]);assert.deepEqual(read(id),[leafOwn]);}
  assert.equal((await catalog.resolve('00001')).type,'铸钟工坊');
  assert.equal((await api.readPlaceEdit('00001')).values.type,'铸钟工坊');
  await assert.rejects(api.createSpatialCategory({name:'跨通道',layer:'EX',parentId:parent.id}),/同通道/);
  assert.equal(Object.keys(store.read().materialLibrary.categories).length,2);
});

test('日本自建点尚无气候区，可读取阅读器写入的父夹通稿，显式地域仍受限',async()=>{
  let disk=null;
  const store=createUserStore({mapId:'japan',transport:{read:async()=>structuredClone(disk),write:async v=>{disk=structuredClone(v);}}});
  await store.load();
  const session=createSession({store,engine:createBaselineEngine(structuredClone(runtime))});
  const api=session.runtime;
  const parent=await api.createSpatialCategory({name:'自建私人室内',layer:'IN',parentId:'in.private-home'});
  const leaf=await api.createSpatialCategory({name:'空白偏厅',layer:'IN',parentId:parent.id});
  const own=materialOwnFragmentId(parent.id), pkg=materialPackageId(own);
  await api.saveTextOverride(pkg,null,'门廊有一束光');
  const select=region=>{
    const d=session.engine.data;
    return selectMaterialFragments({data:d,settings:d.defaultSettings,
      placeContexts:[{entity:{id:'QAX22',typeId:leaf.id,climateRegionId:region}}],
      resolveBody:p=>({body:d.materialTextRecords['P/'+p.id]?.body || p.body}),blockReason:()=>null}).packages.map(p=>p.materialFragmentId);
  };
  assert.equal(session.engine.data.materialLibrary.fragments[own].regionId,'@any');
  assert.deepEqual(select(null),[own]);
  const lib=store.read().materialLibrary;
  lib.fragments[own]={id:own,title:'自建私人室内',categoryId:parent.id,regionId:'jp',ownBody:true,conditions:{}};
  await api.saveMaterialLibrary(lib);
  assert.deepEqual(select(null),[]);
  assert.deepEqual(select('jp'),[own]);
});
