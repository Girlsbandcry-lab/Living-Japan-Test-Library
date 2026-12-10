import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {createBoardRuntime} from '../src/board-runtime.js';
import {createSession} from '../src/session.js';
import {createUserStore} from '../src/storage.js';
import {createSharedMaterials} from '../src/shared-materials.js';
import {materialPackageId,materialOwnFragmentId} from '../src/material-library.js';
import {spatialPlaceTypeIndex} from '../src/spatial-place-types.js';
import {buildPortableMaterialsFile} from '../src/workbench-zip.js';
import {formatConditionSummary,parseHumanConditionText} from '../src/workbench-protocol.js';
import {validateComponentFile} from '../src/portable-components.js';

const runtime=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
const board={id:'realm',name:'独立板块',activationRule:'folder',places:[],materials:[]};
const base=()=>createBoardRuntime(structuredClone(runtime),board);

test('工作台原样保留指定基底与全天切片，作者改写显示的时间仍保留其他条件',()=>{
  const conditions={months:[4,7,10],weekdays:[1,2,3,4,5],weatherTypes:['light_rain','cloudy'],startTime:'07:30',endTime:'09:30'};
  const cond=formatConditionSummary(conditions);
  const edited=cond.replace('09:30','10:00');
  assert.deepEqual(parseHumanConditionText(edited).conditions,{...conditions,endTime:'10:00'});
  const categoryId='station',common={categoryId,ch:'IN',branch:'车站',title:'示例',body:'  逐字\r\n正文<br>  '};
  const pack=buildPortableMaterialsFile({authorId:'auth',workId:'trip',version:1,title:'作品',mapId:'realm',
    workbenchCategories:[{id:categoryId,name:'车站',layer:'IN',nodeRole:'place_type'}],workbenchMaterials:[
      {...common,id:'all-hours',cond:'全时段'}, {...common,id:'cut',conditions,cond,ownBody:false},
      {...common,id:'my-base',conditions:{},cond:'',ownBody:true},
    ]},'realm');
  assert.deepEqual(pack.fragments.map(f=>[f.id,Boolean(f.ownBody)]),[['all-hours',false],['cut',false],['my-base',true]]);
  assert.deepEqual(pack.fragments[1].conditions,conditions);
  assert.ok(pack.fragments.every(f=>f.body===common.body));
});
function personalStorage() {
  let saved=null;
  return {read:async()=>structuredClone(saved),write:async v=>{saved=structuredClone(v);}};
}
async function sessionFor(data,transport,ensureSharedBodies) {
  const store=createUserStore({mapId:board.id,transport});
  await store.load();
  const session=createSession({store,engine:createBaselineEngine(data),ensureSharedBodies});
  return {store,session,api:session.runtime};
}

test('空主体、自由归纳签、文件夹继承、切片整体编辑及作品字段往返',async()=>{
  const transport=personalStorage(),{api,session,store}=await sessionFor(base(),transport);
  const expansionTag='咖啡和蛋糕，也有 live 可以看，雨天适合慢慢闲逛。'.repeat(20);
  const parent=await api.saveSpatialSubject({layer:'IN',name:'王城长街',kind:'folder',expansionTag,body:'',slices:[]});
  const draft=await api.readSpatialSubject(parent.id);
  assert.equal(draft.kind,'folder'); assert.equal(draft.body,''); assert.deepEqual(draft.slices,[]);
  const child=await api.saveSpatialSubject({layer:'IN',name:'夜茶厅',parentId:parent.id,kind:'leaf',slices:[
    {title:'夜茶厅 · 周末',body:'周末开门',conditions:{weekdays:[6,0]}}]});
  const byId=spatialPlaceTypeIndex(session.engine.data.materialLibrary.categories).byId;
  assert.equal(byId.get(child.id).name,'夜茶厅'); assert.equal(byId.get(child.id).effectiveExpansionTag,expansionTag);
  const current=await api.readSpatialSubject(child.id);
  assert.equal(current.body,''); assert.equal(current.slices[0].title,'周末'); assert.equal(current.slices[0].body,'周末开门');
  const invalid={...current,name:'不应保存',slices:[{...current.slices[0],conditions:{weekdays:[8]}}]};
  const before=store.read().revision;
  await assert.rejects(api.saveSpatialSubject(invalid,current),/星期/); assert.equal(store.read().revision,before);
  await api.saveSpatialSubject({...current,slices:[],body:'常设稿',expansionTag:'自己的短签'},current);
  assert.equal(session.engine.data.materialLibrary.fragments[current.slices[0].id],undefined);
  assert.equal(store.read().livingJapanTextOverrides.records['P/'+materialPackageId(current.slices[0].id)],undefined);
  const {api:reopened}=await sessionFor(base(),transport);
  const saved=await reopened.readSpatialSubject(child.id);
  assert.equal(saved.body,'常设稿'); assert.equal(saved.expansionTag,'自己的短签'); assert.deepEqual(saved.slices,[]);
  const builtin='in.private-home';
  const pack=buildPortableMaterialsFile({authorId:'auth',workId:'set',version:1,title:'街道',mapId:'japan',
    workbenchCategories:[{id:builtin,name:'私宅',layer:'IN',spatialKind:'folder',expansionTag}],workbenchMaterials:[]},'japan');
  assert.deepEqual(validateComponentFile(pack).errors,[]); assert.equal(pack.categories[0].expansionTag,expansionTag);
  assert.equal(pack.categories[0].spatialKind,'folder');
  const tag=await api.saveSpatialSubject({name:'旧石路边的青苔',layer:'EX',nodeRole:'material_tag',kind:'folder',slices:[]});
  const detail=await api.saveSpatialSubject({name:'檐下青苔',layer:'EX',parentId:tag.id,kind:'leaf',slices:[]});
  assert.equal((await api.readSpatialSubject(detail.id)).nodeRole,'material_tag');
  assert.equal(spatialPlaceTypeIndex(session.engine.data.materialLibrary.categories).byId.has(detail.id),false);
});

test('共享切片及基底按需读取，清空、删除与改条件只覆盖个人版本，停用再采用仍正确',async()=>{
  const transport=personalStorage(), files=new Map(), shared=createSharedMaterials({mapId:board.id,transportFor:key=>({
    read:async()=>structuredClone(files.get(key)),write:async v=>{files.set(key,structuredClone(v));},
  })}); await shared.load();
  const id='q23-guild';
  const source={format:'living-japan-materials',schemaVersion:1,mapId:board.id,authorId:'writer',workId:'book',title:'工坊',version:1,
    categories:[{id,canonicalId:id,nodeRole:'place_type',name:'工坊',layer:'IN'}],fragments:[
      {id:'base',categoryId:id,title:'常设',regionId:'@any',body:'𠮷藏品',ownBody:true},
      {id:'late',categoryId:id,title:'晚间',regionId:'@any',body:'晚间原稿',conditions:{startTime:'17:00',endTime:'21:00'}},
      {id:'early',categoryId:id,title:'清早',regionId:'@any',body:'清早原稿',conditions:{startTime:'08:00',endTime:'10:00'}},
    ]};
  const work=await shared.receive(source); await shared.adopt(work.key,1);
  async function open() {
    const data=base(); data.sharedMaterials=shared.registration(); data.sharedMaterialBodies={};
    return sessionFor(data,transport,(packages,apply)=>shared.ensureBodies(packages,data,apply));
  }
  const {api}=await open();
  const initial=await api.readSpatialSubject(id);
  assert.equal(shared.registration().fragments[materialOwnFragmentId(id)].sharedBodyRef.charCount,3);
  assert.equal(initial.body,'𠮷藏品'); assert.deepEqual(initial.slices.map(s=>s.body),['晚间原稿','清早原稿']);
  const late={...initial.slices[0],conditions:{...initial.slices[0].conditions,weekdays:[0]}};
  await api.saveSpatialSubject({...initial,name:'新工坊',body:'',slices:[late]},initial);
  const edited=await (await open()).api.readSpatialSubject(id);
  assert.equal(edited.body,''); assert.equal(edited.name,'新工坊'); assert.deepEqual(edited.slices,[late]);
  const extra=await api.createSpatialCategory({layer:'IN',parentId:id,name:'个人新增工坊内室'});
  await shared.adopt(work.key,null); const off=await open();
  for(const key of [id,extra.id]) await assert.rejects(off.api.readSpatialSubject(key),/找不到/);
  await shared.adopt(work.key,1);
  const restored=await open();
  assert.equal((await restored.api.readSpatialSubject(extra.id)).parentId,id);
  assert.deepEqual(await restored.api.readSpatialSubject(id),{...edited,kind:'folder'});
  assert.equal(source.fragments[2].body,'清早原稿');
  const receipt=[...files.values()].find(value=>value?.works);
  for(const row of receipt.works[0].versions[0].fragments) delete row.bodyRef.charCount;
  await shared.load();
  assert.equal((await shared.receive(source)).duplicate,true);
});
