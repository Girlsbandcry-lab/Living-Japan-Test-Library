import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {createSession} from '../src/session.js';
import {createUserStore} from '../src/storage.js';
import {createSharedMaterials} from '../src/shared-materials.js';
import {createWorkbenchSourcePicker,copyPickedEntriesToDraft} from '../src/workbench-picker.js';
import {buildWorkZipBundle,readWorkZipBundle} from '../src/workbench-zip.js';
import {validateContentFile} from '../src/content-file.js';
import {materialOwnFragmentId as own,materialPackageId as pkg} from '../src/material-library.js';

const base=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
const asSlot=id=>'P/'+pkg(id);
const textRecord=(id,body)=>({slotKey:asSlot(id),packageId:pkg(id),body});
const manuscript='  留在旧目录里的私稿。\r\n天气：标牌上刻的字。\r\n ';
const mapId='fog';

test('有真实旧稿才保留常设主体，按地域分开保存、沿用原片段开关和地点挂接',()=>{
  const city=own('old.weather','metro'), general=own('old.weather','@any'), empty=own('old.weather','jp');
  const lib={categories:{'old.weather':{id:'old.weather',name:'晚风',layer:'TN'},feast:{id:'feast',name:'小庆典',layer:'EV'}},
    fragments:{[city]:{categoryId:'old.weather',title:'有作者题名',ownBody:true,body:manuscript,conditions:{months:[5]}},
      [empty]:{id:empty,categoryId:'old.weather',regionId:'jp',ownBody:true,body:'  '}},
    places:{'01001':{id:'01001',name:'近郊小站',climateRegionId:'metro'}},
    bindings:{bind:{entityId:'01001',categoryId:'old.weather',enabled:true}}};
  const owner=own('feast');
  const redirected=own('tn.light.dawn','metro');
  const stored={materialLibrary:lib,livingJapanSettings:{packages:{[pkg(city)]:false}},livingJapanTextOverrides:{
    records:{[asSlot(owner)]:textRecord(owner,'  庆典稿。  '),[asSlot(redirected)]:textRecord(redirected,'黎明档个人稿')},
    orphans:{[asSlot(general)]:textRecord(general,'不限地区稿')}}};
  const engine=createBaselineEngine(base,stored);
  const {fragments,categories,bindings}=engine.data.materialLibrary;
  const left=Object.values(fragments).filter(f=>['TN','EV'].includes(categories[f.categoryId].layer));
  assert.ok(left.every(f=>!f.ownBody));
  assert.deepEqual(left.filter(f=>f.standingBody).map(f=>f.id).sort(),[city,general,owner,redirected].sort());
  assert.equal(fragments[redirected].categoryId,'tn.light.slot-03-06');
  assert.deepEqual([fragments[city].title,fragments[city].body,fragments[city].regionId],['有作者题名',manuscript,'metro']);
  assert.equal(fragments[city].familyId,fragments[general].familyId);
  assert.deepEqual(fragments[city].conditions,{months:[5]});
  assert.equal(engine.data.materialTextRecords[asSlot(general)].body,'不限地区稿');
  assert.equal(engine.normalizeSettings(stored.livingJapanSettings).packages[pkg(city)],false);
  assert.equal(bindings.bind.categoryId,'old.weather');
  assert.equal(categories.feast.canOwnBody,false);
  assert.equal(fragments[empty],undefined);
});

test('只剩旧正文槽的个人存档通过实际会话入口启动、改稿、导出、清空、重新导入，原编号恢复可编辑',async()=>{
  const id=own('tn.light.slot-00-03','@any'), key=asSlot(id);
  let disk={livingJapanTextOverrides:{records:{[key]:textRecord(id,manuscript)}}};
  const store=createUserStore({mapId:'japan',transport:{read:async()=>structuredClone(disk),write:async value=>{disk=structuredClone(value);}}});
  await store.load();
  const session=createSession({store,engine:createBaselineEngine(base)});
  assert.equal(session.engine.data.materialLibrary.fragments[id]?.standingBody,true);
  await session.runtime.saveTextOverride(pkg(id),null,'新稿\r\n留存。');
  assert.equal((await session.runtime.readTextOverrides()).records[key].body,'新稿\r\n留存。');
  const exported=session.runtime.exportTextOverrides();
  await session.runtime.removeTextOverride(pkg(id),null);
  assert.equal(session.engine.data.materialLibrary.fragments[id],undefined);
  await session.runtime.importTextOverrides(exported);
  assert.equal(session.engine.data.materialLibrary.fragments[id]?.standingBody,true);
  assert.equal((await session.runtime.readTextOverrides()).records[key].body,'新稿\r\n留存。');
});

test('旧外包以散列识别、冷启动按需取正文，挑拣到制作台再收稿保持原文、地区、条件与来源',async()=>{
  const files=new Map();
  const hub=createSharedMaterials({mapId,transportFor:key=>({read:async()=>structuredClone(files.get(key)),write:async v=>files.set(key,structuredClone(v))})});
  await hub.load();
  const release={format:'living-japan-materials',schemaVersion:1,mapId,authorId:'tester',workId:'evening',version:1,title:'旧晚风',
    categories:[{id:'weather',layer:'TN',name:'风',semanticEmission:'flatten'},{id:'evening',layer:'TN',parentId:'weather',name:'晚风',activationKeywords:['风起'],
      semanticEmission:'subject_only',wakeMode:'auto_regional',regionWakeModes:{harbor:'keyword_or_bound'}}],
    regions:[{id:'forest',name:'林地'},{id:'coast',name:'海边'},{id:'harbor',name:'港口',parentId:'coast'}],fragments:[{id:'source1',title:'独立旧名',categoryId:'evening',ownBody:true,regionId:'forest',body:manuscript,
      defaultEnabled:false,scopeNote:'树林',conditions:{months:[5]},sourcePath:'冬/晚风.txt'},
      {id:'ordinary',title:'未曾挂在目录上的稿件',body:'独立篇目。',categoryId:'evening',regionId:'@any',conditions:{startTime:'08:30',endTime:'10:00'}},
      {id:'empty',title:'旧空目录',body:'  ',ownBody:true,categoryId:'evening',regionId:'@any'}],
    bindings:[{entityId:'01001',categoryId:'evening',enabled:false}]};
  const accepted=await hub.receive(release);
  await hub.adopt(accepted.key,accepted.version);
  const runtime={...base,isolatedBoardRuntime:true,sharedMaterials:hub.registration()};
  const data=createBaselineEngine(runtime).data;
  const row=Object.values(data.materialLibrary.fragments).find(f=>f.title==='独立旧名');
  assert.equal(row.standingBody,true);
  assert.ok(!row.ownBody && row.sharedBodyRef.hasText);
  assert.equal(row.body,undefined);
  assert.equal(data.defaultSettings.packages[pkg(row.id)],false);
  assert.ok(Object.values(data.materialLibrary.bindings).some(b=>b.categoryId===row.categoryId && b.enabled===false));
  await hub.ensureBodies([pkg(row.id)],data);
  assert.equal(data.sharedMaterialBodies[row.sharedBodyRef.hash],manuscript);
  const picker=createWorkbenchSourcePicker({sharedMaterials:hub});
  const pack=(await picker.listPacks('author-work')).find(item=>item.title.includes('旧晚风'));
  const picked=await picker.loadPackEntries(pack.id);
  assert.deepEqual(picked.map(entry=>entry.title),['独立旧名','未曾挂在目录上的稿件']);
  const draft={packKind:'standalone-board',standaloneMapId:mapId,mapId,authorId:'tester',workId:'new',title:'新作',version:1,places:[]};
  copyPickedEntriesToDraft(draft,picked);
  const {zipBytes}=await buildWorkZipBundle(draft);
  const {materialsFile,placesFile}=await readWorkZipBundle(zipBytes);
  assert.deepEqual(validateContentFile(placesFile).errors,[]);
  assert.ok(draft.credits.some(row=>JSON.stringify(row).includes('旧晚风')));
  assert.deepEqual(materialsFile.categories.map(c=>c.name),['风','晚风']);
  const [copy,regular]=materialsFile.fragments;
  assert.equal(regular.standingBody,undefined);
  assert.equal(regular.categoryId,copy.categoryId);
  assert.deepEqual(regular.conditions,release.fragments[1].conditions);
  assert.deepEqual([copy.body,copy.title,copy.regionId,copy.conditions,copy.sourcePath,copy.defaultEnabled,copy.standingBody,copy.scopeNote],
    [manuscript,'独立旧名','forest',{months:[5]},'冬/晚风.txt',false,true,'树林']);
  assert.deepEqual(materialsFile.regions,release.regions);
  assert.equal(materialsFile.categories.at(-1).wakeMode,'auto_regional');
  assert.deepEqual(materialsFile.categories.map(c=>c.semanticEmission),['flatten','subject_only']);
  assert.deepEqual(materialsFile.categories.at(-1).regionWakeModes,{harbor:'keyword_or_bound'});
  const again=await hub.receive(materialsFile);
  assert.equal((await hub.readEdition(again.key,again.version)).fragments[0].body,manuscript);
  await hub.adopt(again.key,again.version);
  const registration=hub.registration();
  const copies=Object.values(registration.categories).filter(c=>c.name==='晚风');
  const harbors=new Set(Object.values(registration.regions).filter(r=>r.name==='港口').map(r=>r.id));
  assert.equal(copies.length,2);
  for (const c of copies) assert.ok(harbors.has(Object.keys(c.regionWakeModes)[0]));
});
