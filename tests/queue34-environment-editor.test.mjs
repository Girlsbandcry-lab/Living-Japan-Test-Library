import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {createBoardRuntime} from '../src/board-runtime.js';
import {createSession} from '../src/session.js';
import {createUserStore} from '../src/storage.js';
import {buildEnvironmentSubjects} from '../src/environment-material-subjects.js';
import {buildSemanticWorldTrees} from '../src/pre-send-world-trees.js';
import {materialCategoryNodeId,materialPackageId,selectMaterialFragments} from '../src/material-library.js';
import {summarizeCategoryContent,commitPendingMaterials} from '../ui/place-materials.js';
import {createMaterialEditor} from '../ui/material-editor.js';
import {buildMaterialsModel} from '../ui/materials.js';

const raw=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
async function fixture(){
  const board={id:'fog-editor',name:'雾城',activationRule:'folder',places:[],materials:[]};
  const engine=createBaselineEngine(createBoardRuntime(structuredClone(raw),board));
  let state=null,dialogs=[],answers=[];
  const store=createUserStore({mapId:board.id,transport:{read:async()=>structuredClone(state),write:async value=>{state=structuredClone(value);}}});
  await store.load();
  const session=createSession({store,engine});
  const ui={get engine(){return session.engine;},bridge:{store,session},async refresh(){},async locateMaterialNode(){},
    notify(message,level){if(level==='error') throw Error(message);},async ask(options){
      dialogs.push(options);
      const next=answers.shift();assert.ok(next,options.title);
      if(!options.fields?.length) return next.id;
      return {...next,values:{...Object.fromEntries(options.fields.map(f=>[f.id,f.value??''])),...next.values}};
    }};
  const editor=createMaterialEditor(ui);ui.materialEditor=editor;
  return {session,editor,store,dialogs,answers,
    subject:(name,readingOnly=false)=>[...buildMaterialsModel(ui.engine,{readingOnly}).nodes.values()].find(n=>n.environmentSubject && n.name===name),
    set:(...steps)=>answers.splice(0,answers.length,...steps)};
}
test('在同一地区建立空目录和空主体，重开后可添基底和短名切片，地区唤醒与有效词可再次编辑',async()=>{
  const f=await fixture(),api=f.session.runtime;
  await api.saveMaterialLibrary({regions:{harbor:{name:'北港'}},categories:{root:{name:'天气',layer:'TN'}}});
  f.set({tab:'folder',id:'save',values:{folderName:'地方风物',semanticEmission:'flatten'}});
  await f.editor.add({id:'node',layer:'TN',categoryId:'root',name:'北港',regionId:'harbor'});
  const category=Object.values(f.session.engine.data.materialLibrary.categories).find(c=>c.name==='地方风物');
  assert.equal(category.parentId,'root');assert.equal(category.authorRegionId,'harbor');
  const folder=buildMaterialsModel(f.session.engine).nodes.get(materialCategoryNodeId(category.id,'harbor'));
  assert.ok(folder);assert.equal(Object.keys(f.store.read().materialLibrary.fragments).length,0);
  f.set({tab:'subject',id:'save',values:{subjectName:'银鸮',wakeMode:'keyword_or_bound',activationKeywords:'银翼\n林枭'}});
  await f.editor.add(folder);
  let node=f.subject('银鸮');assert.ok(node?.environmentSubject.base);
  assert.equal(node.regionId,'harbor');assert.equal(f.subject('银鸮',true),undefined);
  assert.equal(buildEnvironmentSubjects(f.session.engine.data).length,0);
  f.set({id:'add-slice',values:{baseBody:'基底原文\n逐行保留。',wakeMode:'auto_regional'}},{id:'save',values:{sliceTitle:'银鸮·晚风',body:'晚间正文',startTime:'18:00',endTime:'23:00'}});
  await f.editor.editEnvironment(node);
  node=f.subject('银鸮');const subject=node.environmentSubject;
  assert.deepEqual(subject.slices.map(s=>s.title),['晚风']);
  const source=f.session.engine.data.materialLibrary;
  assert.equal(source.categories[node.categoryId].regionWakeModes.harbor,'auto_regional');
  assert.deepEqual(source.categories[node.categoryId].activationKeywords,['银翼','林枭']);
  const saved=f.store.read().livingJapanTextOverrides.records;
  assert.equal(saved['P/'+materialPackageId(subject.base.id)].body,'基底原文\n逐行保留。');
  assert.equal(saved['P/'+materialPackageId(subject.slices[0].fragment.id)].body,'晚间正文');
  assert.deepEqual(subject.slices[0].fragment.conditions,{startTime:'18:00',endTime:'23:00'});
  assert.ok(f.subject('银鸮',true));
  f.set({id:'cancel'});assert.equal(await f.editor.deleteCategory(category.id,'harbor'),false);
  assert.ok(f.subject('银鸮'));
  f.set({id:'delete'});assert.equal(await f.editor.deleteCategory(category.id,'harbor'),true);
  assert.equal(f.subject('银鸮'),undefined);assert.equal(f.store.read().livingJapanTextOverrides.records['P/'+materialPackageId(subject.base.id)],undefined);
});

test('活动主体会期、场馆与新片绑定，旧片仅更新作者本次修改的公共字段',async()=>{
  const f=await fixture();
  f.set({id:'event',tab:'subject',values:{subjectName:'林地集市',baseBody:'集市正文'}},{id:'save',values:{schedule:'3月第2个星期日',leadDays:'4',placeNames:'风亭'}},
    {id:'add-slice',tab:'subject'},{id:'save',values:{sliceTitle:'夜间开场',body:'晚场',startTime:'18:00',endTime:'23:00'}});
  await f.editor.add({name:'活动',layer:'EV'});
  const n=f.subject('林地集市'),{base,slices}=n.environmentSubject;
  assert.equal(slices.length,1);
  for(const row of [base,slices[0].fragment]){
    assert.deepEqual(row.calendar.start,{month:3,weekday:0,ordinal:2});assert.equal(row.calendar.leadDays,4);assert.deepEqual(row.eventPreview.placeNames,['风亭']);assert.equal(row.dateTrigger,true);
  }
  const api=f.session.runtime;
  const special={...slices[0].fragment.calendar,leadDays:7};
  await api.saveEnvironmentEdit({layer:'EV',fragments:[{id:slices[0].fragment.id,categoryId:n.categoryId,calendar:special}]});
  f.set({id:'event'},{id:'save',values:{placeNames:'风亭\n市场街'}},{id:'save'});
  await f.editor.editEnvironment(f.subject('林地集市'));
  assert.equal(f.subject('林地集市').environmentSubject.slices[0].fragment.calendar.leadDays,7);
  assert.deepEqual(f.subject('林地集市').environmentSubject.slices[0].fragment.eventPreview.placeNames,['风亭','市场街']);
});

test('作者保存无会期活动，轻语义只见一个主体，回传后本地按六月、晚间和已关切片取稿',async()=>{
  const f=await fixture(), name='街边临时演出';
  f.set({id:'add-slice',tab:'subject',values:{subjectName:name}},{id:'save',values:{sliceTitle:'六月篇',body:'六月稿',months:'6'}});
  await f.editor.add({name:'活动',layer:'EV'});
  f.set({id:'add-slice'},{id:'save',values:{sliceTitle:'晚间篇',body:'晚间稿',startTime:'18:00',endTime:'23:00'}});
  await f.editor.editEnvironment(f.subject(name));
  const {slices}=f.subject(name).environmentSubject, [june,night]=['六月篇','晚间篇'].map(title=>slices.find(s=>s.title===title).fragment);
  assert.ok(!june.dateTrigger && !night.dateTrigger);
  const data=f.session.engine.data,settings={...data.defaultSettings,adultPlacesMode:'preset'};
  const realm={realmId:'gregorian',calendarBase:'gregorian'};
  const tree=buildSemanticWorldTrees(data,settings,realm);
  const ids=tree.eventIdsByTitle.get(name);
  assert.deepEqual(new Set(ids),new Set([june.id,night.id]));
  assert.equal(tree.eventList.split(name).length,2);
  assert.doesNotMatch(tree.eventList,/六月篇|晚间篇/);
  const fromEngine=(month,hour,selected)=>selectMaterialFragments({data,settings,activeRealm:{realmId:'gregorian'},semanticEventIds:selected,
    storyState:{date:{year:2026,month,day:4},clockEndpoint:{hour,minute:0,minutes:hour*60}},
    blockReason:()=>null,resolveBody:pkg=>({body:data.materialTextRecords['P/'+pkg.id]?.body || ''})}).diagnostics.selected.map(row=>row.id);
  assert.deepEqual(fromEngine(6,19,undefined),[]);
  assert.deepEqual(fromEngine(6,11,ids),[june.id]);
  assert.deepEqual(fromEngine(7,19,ids),[night.id]);
  assert.deepEqual(fromEngine(7,11,ids),[]);
  const muted=buildSemanticWorldTrees(data,{...settings,packages:{[materialPackageId(june.id)]:false}},realm);
  assert.deepEqual(muted.eventIdsByTitle.get(name),[night.id]);
  f.set({id:'event'},{id:'save',values:{schedule:'6月第2个星期五'}},{id:'save'});
  await f.editor.editEnvironment(f.subject(name));
  assert.equal(buildSemanticWorldTrees(f.session.engine.data,settings,realm).eventIdsByTitle.has(name),false);
});

test('修改内置单片的展示属性保留原始正文与日期和天气条件',()=>{
  const source=createBaselineEngine(structuredClone(raw)).data.materialLibrary;
  const slice=Object.values(source.fragments).find(f=>f.builtin && f.conditions?.startDate && f.conditions.weatherTypes?.length);
  assert.ok(slice);
  const data=createBaselineEngine(structuredClone(raw),{materialLibrary:{fragments:{[slice.id]:{id:slice.id,categoryId:slice.categoryId,displayTitle:'个人展示名'}}}}).data;
  const stored=data.materialLibrary.fragments[slice.id];
  assert.equal(stored.body,slice.body);assert.deepEqual(stored.conditions,slice.conditions);assert.deepEqual(stored.calendar,slice.calendar);
});

test('同一活动各地区的基底仍可按原包号挂接定位，改本地标题和正文不改另一地区',async()=>{
  const f=await fixture(),api=f.session.runtime;
  const library=f.store.read().materialLibrary;
  const regions={harbor:{name:'北港'},village:{name:'北村'}};
  const category={id:'market',name:'夜市',layer:'EV',environmentKind:'subject'};
  const piece=(id,name)=>({id,categoryId:'market',title:'夜市',subjectName:'夜市',regionId:id,body:name,conditions:{},environmentRole:'base'});
  const fragments={harbor:piece('harbor','港口原文'),village:piece('village','村落原文')};
  await api.saveMaterialLibrary({...library,regions,categories:{market:category},fragments});
  const draft={bindings:[],materials:{pending:['market']}};commitPendingMaterials(draft);
  assert.deepEqual(draft.bindings,[{categoryId:'market',enabled:true}]);
  function find(key,readingOnly=false){
    const model=buildMaterialsModel(f.session.engine,{readingOnly}),entry=model.packageNodes.get(materialPackageId(key));
    return model.nodes.get(entry.parentId);
  }
  for(const key of Object.keys(regions)) assert.equal(find(key,true).environmentSubject.base.id,key);
  const node=find('harbor');
  f.set({id:'save',values:{subjectName:'北港鱼市',baseBody:'个人港口稿'}});
  await f.editor.editEnvironment(node);
  assert.equal(find('harbor').name,'北港鱼市');
  assert.equal(find('village').name,'夜市');
  assert.equal(f.session.engine.data.materialLibrary.categories.market.name,'夜市');
  assert.equal(f.session.engine.data.materialLibrary.fragments.village.body,'村落原文');
  assert.equal(f.store.read().livingJapanTextOverrides.records['P/'+materialPackageId('harbor')].body,'个人港口稿');
  assert.equal(summarizeCategoryContent(f.session.engine).get(draft.bindings[0].categoryId).subCount,2);
});
