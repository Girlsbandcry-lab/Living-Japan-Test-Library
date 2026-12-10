import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';
import { createPreSendFastSemanticController, parseFastSemanticReply } from '../src/cast-sub-api-runtime.js';
import { materialPackageId } from '../src/material-library.js';

const result = lines => ['=== FAST_SEMANTIC ===',...lines,'=== END ==='].join('\n');
const base = JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url)));
const fragment = (id,title,body) => ({id,categoryId:'test.event',regionId:'@any',title,body});
const engine = createBaselineEngine(base,{materialLibrary:{
  categories:{'test.event':{id:'test.event',name:'场馆活动',layer:'EV'}},
  fragments:{one:fragment('one','甜点交换日','取出交换桌上的餐盘。'),two:fragment('two','手工交换日','摊开手工艺品。')},
}});
const settings = engine.normalizeSettings({preSendSemanticMode:'light',preSendSemanticTrigger:'always',
  subApiBindings:{fuzzyTimePlace:'st_profile:sem'}});

test('只读正式结果区，嵌套与未闭合摘要中的标签均无效；旧编号可搭配真实路径',()=>{
  const decoy = result(['标准地点链: 错误地','时间跨度信号: long_jump','折算天气: 台风']);
  const official = result(['命中候选: P01','补充地点路径: 京畿·城南·湖岸','折算天气: 无','span_signal: 跨日']);
  const parsed = parseFastSemanticReply('<thinking><think>摘要</think>'+decoy+'</thinking>'+official+'\n<think>'+decoy);
  assert.equal(parsed.placePath,'京畿·城南·湖岸');
  assert.equal(parsed.hasWeatherDecision,true);
  assert.equal(parsed.resolvedWeather,'');
  assert.equal(parsed.paceSignal,'day_jump');
  const contact = parseFastSemanticReply(result(['span_signal: cross_period','本轮与主角互动: 通联|春禾、碰面|江雪、重逢|小苍、提到|其他人']));
  assert.equal(contact.paceSignal,'slice_shift');
  assert.deepEqual(contact.castInteractions,[{name:'春禾',kind:'contact'},{name:'江雪',kind:'meet'},{name:'小苍',kind:'reunion'}]);
  const short = parseFastSemanticReply(result(['地点: 城南','时间: 01-01 00:05','天气: 雨停','活动: 展览','跨度: day_jump']));
  assert.deepEqual([short.placePath,short.resolvedTime,short.resolvedWeather,short.eventName,short.paceSignal],
    ['城南','01-01 00:05','雨停','展览','day_jump']);
  assert.equal(parseFastSemanticReply('<thinking>'+decoy).ok,false);
  assert.equal(parseFastSemanticReply(result(['时间跨度信号: slow | slice_shift','命中候选: P01'])).paceSignal,'');
  assert.equal(parseFastSemanticReply(result(['命中候选: P01'])).placePath,'');
});

test('正常与重试同轮沿用天气判定与切片，明确活动只唤醒对应正文',async t=>{
  const ctx={chatId:'test-pace',ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}};
  let calls=0;
  const controller=createPreSendFastSemanticController({document:null,getContext:()=>ctx,getEngine:()=>engine,
    customSender:()=>{calls++;return {content:result(['折算天气: 无','特殊活动名: 甜点交换日','时间跨度信号: slow'])};}});
  t.after(()=>controller.destroy());
  const chat=[{role:'assistant',content:'开场'},{role:'user',content:'出发。'},
    {role:'assistant',content:'<time_loc>Time: 06-15 10:00\nWeather: 晴</time_loc>他们到了。'},
    {role:'user',content:'她拿着蛋糕到现场，问明天会不会刮台风。'}];
  const original=structuredClone(chat);
  for (const requestType of ['normal','swipe']) {
    const answer=await controller.runPreSend({chat,settings,requestType,userMessageConfirmed:true});
    assert.equal(answer.status,'applied');
    assert.deepEqual(answer.preSendPace,{paceSignal:'slow',sliceMode:'three_slices'});
    assert.deepEqual(answer.augmentedChat.at(-1).ljPreSendScene,{keepWeather:true,eventIds:['one']});
    const scene=engine.runEngine(answer.augmentedChat,settings,{requestType});
    assert.equal(scene.diagnostics.restoredStoryState.weather.type,'clear');
    assert.ok(scene.packageIds.includes(materialPackageId('one')));
    assert.ok(!scene.packageIds.includes(materialPackageId('two')));
    assert.doesNotMatch(scene.prompt,/时间跨度信号|slow|preSendPace/u);
  }
  assert.equal(calls,1);
  assert.deepEqual(chat,original);
  const wrong=await controller.runPreSend({chat,settings,userMessageConfirmed:true,senderOverride:()=>({
    content:result(['特殊活动名: 不在目录中的活动','折算天气: 无','时间跨度信号: slow'])})});
  assert.equal(wrong.status,'no_change');
  assert.equal(wrong.augmentedChat.at(-1).ljPreSendScene.eventIds,undefined);
  const retry=await controller.runPreSend({chat,settings,requestType:'regenerate'});
  assert.deepEqual(retry.preSendPace,wrong.preSendPace);
  assert.equal(retry.augmentedChat.at(-1).ljPreSendScene.keepWeather,true);
});

test('重试时上文换枝或更改年月不沿用旧结果，也不重复发包',async t=>{
  const ctx={chatId:'calendar-retry',ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}};
  let calls=0;
  const controller=createPreSendFastSemanticController({document:null,getContext:()=>ctx,getEngine:()=>engine,
    customSender:()=>{calls++;return {content:result(['折算时间: 01-01 17:00','时间跨度信号: day_jump'])};}});
  t.after(()=>controller.destroy());
  const card=date=>({role:'assistant',content:'<time_loc>Time: '+date+' 09:00</time_loc>'});
  const chat=[{role:'user',content:'出发。'},card('2024-12-28'),card('12-29'),card('12-30'),card('12-31'),
    {role:'user',content:'次日傍晚。'}];
  const run=requestType=>controller.runPreSend({chat,settings,requestType,userMessageConfirmed:true});
  assert.match((await run('normal')).resolvedTime,/2025年/u);
  assert.equal((await run('swipe')).cached,true);
  chat[1]=card('2054-12-28');
  assert.equal((await run('swipe')).status,'cache_miss');
  chat[1]=card('2024-12-28');
  chat[4]=card('12-30');
  assert.equal((await run('continue')).status,'cache_miss');
  assert.equal(calls,1);
});

test('自动场景与时空共用单包，命中个人方案，旧格式与手动档都不会改变本轮场景',async t=>{
  const ctx={chatId:'scene-choice',ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}};
  const packets=[];
  let lines=['景:4'];
  const control=createPreSendFastSemanticController({document:null,getContext:()=>ctx,getEngine:()=>engine,
    customSender:({messages})=>{packets.push(messages.map(m=>m.content).join('\n'));return {content:result(lines)};}});
  t.after(()=>control.destroy());
  const chat=[{role:'user',content:'开场。'},{role:'assistant',content:'<time_loc>Time: 06-15 18:00</time_loc>店门开了。'},
    {role:'user',content:'我们现在去喝酒。'}];
  const personal={id:'user-harbor',name:'港口看船',quotas:{}};
  const auto={...settings,peerQuotaScene:'auto',peerQuotaProfiles:[personal],
    taskSystemPrompts:{timePlaceLight:'自定规则甲。\n'+result(['折算天气: 无'])+'\n自定规则乙。'}};
  const run=(cfg=auto,requestType='normal')=>control.runPreSend({chat,requestType,settings:cfg,userMessageConfirmed:true});
  const night=await run();
  assert.equal(night.status,'applied');
  assert.equal(night.peerQuotaScene,'night');
  assert.equal(night.diagnostics.peerQuotaScene,'night');
  assert.equal(packets.length,1);
  assert.match(packets[0],/4夜饮/u);
  assert.match(packets[0],/P1港口看船/u);
  assert.match(packets[0],/自定规则甲。\n自定规则乙。/u);
  assert.equal(packets[0].match(/^=== FAST_SEMANTIC ===$/gmu)?.length,1);
  assert.equal(packets[0].match(/^景[:：]/gmu)?.length,1);
  assert.ok(!JSON.stringify(night.augmentedChat).includes('peerQuotaScene'));
  assert.equal((await run(auto,'swipe')).peerQuotaScene,'night');
  assert.equal(packets.length,1);
  lines=['场景倾向: P1','时间跨度信号: slow'];
  assert.equal((await run()).peerQuotaScene,personal.id);
  const manual={...auto,peerQuotaScene:'school'};
  assert.equal((await run(manual,'regenerate')).peerQuotaScene,undefined);
  const renamed=await run({...auto,peerQuotaProfiles:[{...personal,name:'新场景'}]},'regenerate');
  assert.equal(renamed.peerQuotaScene,undefined);
  assert.equal(renamed.preSendPace.paceSignal,'slow');
  assert.equal(packets.length,2);
  const ignored=await run(manual);
  assert.equal(ignored.peerQuotaScene,undefined);
  assert.doesNotMatch(packets.at(-1),/^景:|场景倾向|港口看船|4夜饮/mu);
  for(const decision of [[],['场景倾向: 1/4'],['场景倾向: P2'],['场景倾向: 4','场景倾向: 2'],['场景倾向: uniform']]){
    lines=[...decision,'折算天气: 无'];
    const reply=await run();
    assert.equal(reply.peerQuotaScene,undefined);
    assert.equal(reply.augmentedChat.at(-1).ljPreSendScene.keepWeather,true);
  }
  assert.equal(packets.length,8);
});
