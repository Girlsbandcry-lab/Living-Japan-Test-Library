import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {activateWorkCalendar, setWorkSemanticMode, workCalendarState} from '../src/work-calendar.js';
import {createBaselineEngine} from '../src/baseline.js';
import {applyAuthorPlaces} from '../src/author-place-data.js';
import {composeMapPlaces} from '../src/map-document-composition.js';
import {createPreSendFastSemanticController} from '../src/cast-sub-api-runtime.js';
import {resolveCurrentMainScene} from '../src/cast-tag-parser.js';
import {offstageTrigger} from '../src/cast-offstage-schedule.js';

test('公历和提权独立，旧独立地图可显式选择公历，混合挂载由非公历作品触发', () => {
  const academy={mapId:'japan',authorId:'writer',workId:'academy',fictionalStageBoost:true};
  const moon={...academy,workId:'moon',calendarBase:'free',fictionalStageBoost:false};
  assert.equal(workCalendarState({id:'japan',works:[academy]}).calendarBase,'gregorian');
  assert.equal(workCalendarState({id:'japan',works:[academy,moon]}).freeSources.length,1);
  assert.equal(workCalendarState({id:'antique',mapFile:{baseBoardId:'standalone'}}).calendarBase,'free');
  assert.equal(workCalendarState({id:'mars',mapFile:{calendarBase:'gregorian'}}).calendarBase,'gregorian');
  assert.equal(workCalendarState({id:'modern-europe',period:'现代',works:[{workId:'paris'}]}).calendarBase,'gregorian');
  assert.equal(workCalendarState({id:'ancient'}).calendarBase,null);
});

test('首次开启、关闭提示、刷新与撤下作品分别保留自动和玩家的选择', async () => {
  const data={livingJapanSettings:{}};
  let writes=0;
  const store={read:()=>data,async update(fn){writes++; fn(data);}};
  const warnings=[];
  const view={toastr:{info:t=>warnings.push(t)}};
  await activateWorkCalendar(store,['月海']);
  assert.equal(data.livingJapanSettings.preSendSemanticMode,'light');
  await setWorkSemanticMode(store,'off',view);
  assert.match(warnings[0],/自由历法时间条件.*角色行踪/u);
  await activateWorkCalendar(store,['月海']);
  assert.equal(writes,2);
  assert.equal(data.livingJapanSettings.preSendSemanticMode,'off');
  await activateWorkCalendar(store,['幻星','月海']);
  assert.equal(data.livingJapanSettings.preSendSemanticMode,'light');
  await activateWorkCalendar(store,['月海']);
  await activateWorkCalendar(store,[]);
  assert.equal(data.livingJapanSettings.preSendSemanticMode,'off');
  await setWorkSemanticMode(store,'global',view);
  await activateWorkCalendar(store,['月海']);
  await activateWorkCalendar(store,[]);
  assert.equal(data.livingJapanSettings.preSendSemanticMode,'light');
  assert.equal(warnings.length,1);
});

test('自由时名实际交给轻语义、地点条件和角色行踪，关闭后只带直读地点常驻资料', async () => {
  const template=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url)));
  const id='@work:story/moon/p0001';
  const file={mapId:'japan',authorId:'story',workId:'moon',title:'月海',places:[
    {id,name:'月海钟楼',type:'具名地点',parentId:null,body:'石台上留有刻痕。'},
  ]};
  const data=applyAuthorPlaces(template,await composeMapPlaces({works:[file],basePlace:()=>null}));
  data.workCalendarBase='free';
  const engine=createBaselineEngine(data);
  const chat=[{is_user:false,mes:'请选择开场。'}, {is_user:true,mes:'前往钟楼。'},
    {is_user:false,mes:'<time_loc>Time：新历3年6月12日 灰潮\nLocation：月海钟楼</time_loc>钟响了。'}, {is_user:true,mes:'蓝轮将至。'}];
  const settings={preSendSemanticMode:'light',subApiBindings:{fuzzyTimePlace:'st_profile:sem'}};
  const before=await resolveCurrentMainScene({chat,engine,settings:engine.normalizeSettings(settings)});
  assert.match(before.dateLabel,/灰潮/u);
  const packets=[];
  const ctl=createPreSendFastSemanticController({document:null,getEngine:()=>engine,
    getContext:()=>({chatId:'luna',ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}}),
    customSender:payload=>{packets.push(payload.messages);return {content:'=== FAST_SEMANTIC ===\n折算时间: 蓝潮第三钟\n=== END ==='};}});
  const resolved=await ctl.runPreSend({chat,userMessageConfirmed:true,settings});
  ctl.destroy();
  assert.equal(resolved.status,'applied');
  assert.match(JSON.stringify(packets[0]),/新历3年6月12日 灰潮/u);
  const options={directPlaceIds:[id], placeExclusiveEntries:{[id]:[
    {id:'bell',name:'报时',body:'蓝钟开启塔门。',activationKeywords:['蓝潮第三钟']},
    {id:'summer',name:'六月',body:'公历六月资料。',conditions:{months:[6]}},
  ]}};
  const on=engine.runEngine(resolved.augmentedChat,settings,options);
  assert.match(on.prompt,/蓝钟开启塔门/u);
  assert.doesNotMatch(on.prompt,/公历六月资料/u);
  const off=engine.runEngine(resolved.augmentedChat,{preSendSemanticMode:'off'},options);
  assert.match(off.prompt,/石台上留有刻痕/u);
  assert.doesNotMatch(off.prompt,/蓝钟开启塔门|公历六月资料/u);
  const next=await resolveCurrentMainScene({chat:[{is_user:false,mes:'<time_loc>Time：蓝潮第三钟</time_loc>'}],engine,settings:engine.normalizeSettings(settings)});
  const inputs={assessment:{turns:2},interval:6,previousRows:[{name:'阿岚'}],narrative:'钟声响过。',before,after:next};
  assert.equal(offstageTrigger(inputs),'period');
  assert.equal(offstageTrigger({...inputs,inferProgression:false}),'');
});
