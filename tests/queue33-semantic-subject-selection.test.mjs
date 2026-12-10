import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {createPreSendFastSemanticController} from '../src/cast-sub-api-runtime.js';
import {materialPackageId,selectMaterialFragments} from '../src/material-library.js';

test('实际发送的旧自定义轻语义提示词接受天气、活动主体，当前宏按本地时间天气选片',async t=>{
  const raw=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const categories={},fragments={};
  function category(id,name,layer){categories[id]={id,name,layer,wakeMode:'keyword_or_bound'};}
  function piece(id,cat,title,conditions={},body='测试正文'+id){fragments[id]={id,categoryId:cat,title,regionId:'@any',conditions,body};}
  category('test.fog','海雾','TN');category('test.pollen','花粉、飞絮','TN');
  category('test.music','街头音乐','EV');category('test.hide','已关活动','EV');
  piece('fog-day','test.fog','海雾·白昼条件',{startTime:'06:00',endTime:'17:59',weatherTypes:['clear']});
  piece('fog-night','test.fog','海雾·傍晚条件',{startTime:'18:00',endTime:'23:59'});
  piece('fog-rain','test.fog','海雾·雨天条件',{weatherTypes:['rain']});
  piece('pollen','test.pollen','花粉、飞絮');
  piece('event-am','test.music','街头音乐·午前场次',{startTime:'07:00',endTime:'12:00'});
  piece('event-pm','test.music','街头音乐·夜间场次',{startTime:'19:00',endTime:'23:00'});
  piece('closed','test.hide','已关活动');
  const engine=createBaselineEngine(raw,{materialLibrary:{categories,fragments}});
  const config=engine.normalizeSettings({preSendSemanticMode:'light',preSendSemanticTrigger:'always',
    skipUserLocationInput:true,subApiBindings:{fuzzyTimePlace:'st_profile:sem'},packages:{[materialPackageId('closed')]:false},
    taskSystemPrompts:{timePlaceLight:'旧版自定义规则照常执行。\n{{局部空间目录}}'}});
  const ctx={chatId:'subject-track',ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}};
  let reply='',messages=[],calls=0;
  const controller=createPreSendFastSemanticController({document:null,getContext:()=>ctx,getEngine:()=>engine,
    customSender:args=>{calls++;messages=args.messages;return {content:'=== FAST_SEMANTIC ===\n'+reply+'\n=== END ==='};}});
  t.after(()=>controller.destroy());
  const chat=[{role:'assistant',content:'开场。'},{role:'user',content:'出门。'},{role:'assistant',content:'<time_loc>Time: 06-15 10:00\nWeather: 晴</time_loc>。'},{role:'user',content:'我们往前走。'}];
  async function run(lines) {
    reply=lines.join('\n');
    const answer=await controller.runPreSend({chat,settings:config,userMessageConfirmed:true});
    assert.ok(answer.augmentedChat,answer.error || answer.reason || answer.status);
    const scene=engine.runEngine(answer.augmentedChat,config);
    return {answer,scene,hint:answer.augmentedChat.at(-1).ljPreSendScene};
  }
  const day=await run(['活动: 街头音乐｜已关活动','环境主体名: 花粉、飞絮｜海雾｜海雾｜未列主体']);
  assert.equal(calls,1);
  const sent=messages.map(m=>m.content).join('\n');
  assert.match(sent,/旧版自定义规则照常执行/);
  assert.match(sent,/环境主体名: 无/);
  assert.match(sent,/<season_weather>[\s\S]*?海雾/);assert.match(sent,/<event_list>[\s\S]*?街头音乐/);
  assert.doesNotMatch(sent,/海雾·|街头音乐·|已关活动|测试正文/);
  assert.equal(day.answer.status,'applied');
  assert.equal(day.answer.augmentedChat.at(-1).mes,'');
  assert.deepEqual(new Set(day.hint.environmentIds),new Set(['pollen','fog-day','fog-night','fog-rain']));
  assert.deepEqual(new Set(day.hint.eventIds),new Set(['event-am','event-pm']));
  function selected(scene){return Object.keys(fragments).filter(id=>scene.packageIds.includes(materialPackageId(id)));}
  assert.deepEqual(selected(day.scene),['fog-day','pollen','event-am']);
  assert.doesNotMatch(day.scene.prompt,/白昼条件|傍晚条件|午前场次|夜间场次|环境主体名/);
  const night=await run(['折算时间: 06-15 20:00','特殊活动名: 街头音乐','环境主体名: 海雾']);
  assert.deepEqual(selected(night.scene),['fog-night','event-pm']);
  const ignored=await run(['特殊活动名: 街头音乐·午前场次','环境主体名: 海雾·雨天条件']);
  assert.equal(ignored.answer.status,'no_change');assert.deepEqual(selected(ignored.scene),[]);
  assert.equal(calls,3);
});


test('语义主体只在本区或祖区选片，已确认地点优先于发信前地区，无地域不带出异地稿',()=>{
  const categories={fog:{id:'fog',name:'雾',layer:'TN',wakeMode:'keyword_or_bound'},
    fair:{id:'fair',name:'集市',layer:'EV'}};
  const regions={north:{id:'north',name:'北境'},harbor:{id:'harbor',name:'北港',parentId:'north'},south:{id:'south',name:'南境'}};
  const fragments={},packages=[];
  for (const categoryId of Object.keys(categories)) for (const regionId of ['north','south']) {
    const id=categoryId+regionId;
    fragments[id]={id,categoryId,regionId,title:'独立篇名',body:id,conditions:{}};
    packages.push({id,categoryId,materialFragmentId:id,layer:categories[categoryId].layer,body:id});
  }
  const data={materialLibrary:{categories,regions,fragments,places:{},bindings:{}},places:[],packages};
  const run=(region,context)=>selectMaterialFragments({data,settings:{masterEnabled:true,groups:{},packages:{}},
    semanticEventIds:['fairnorth','fairsouth'],semanticEnvironmentIds:['fognorth','fogsouth'],semanticRegionId:region,
    placeContexts:context?[{entity:{id:'where',name:'当前位置',climateRegionId:context}},{entity:{id:'untagged',name:'附属点',climateRegionId:null}}]:[],
    resolveBody:pkg=>({body:pkg.body}),blockReason:()=>null,storyState:{}}).diagnostics.selected.map(hit=>hit.id).sort();
  assert.deepEqual(run('harbor'),['fairnorth','fognorth']);
  assert.deepEqual(run('harbor','south'),['fairsouth','fogsouth']);
  assert.deepEqual(run(null),[]);
});
