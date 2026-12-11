import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {applyWorkbenchCalendar,workbenchCalendarContext,workbenchCalendarData} from '../src/workbench-calendar.js';
import {buildWorkZipBundle,readWorkZipBundle} from '../src/workbench-zip.js';
import {captureWorkbenchRequest} from '../src/workbench-request.js';
import {buildWorkbenchRequestMessages} from '../src/workbench-copilot.js';
import {parseHumanConditionText} from '../src/workbench-protocol.js';
import {realmDateCandidates} from '../src/story-realm-scene.js';
import {structuredClock} from '../src/story-time-nodes.js';
import {evaluateConditionWindow} from '../src/material-conditions.js';
import {normalizePlaceExclusiveEntry} from '../src/place-exclusive-entries.js';
import {environmentConditionForm} from '../ui/environment-condition-editor.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

const sky={cycleMode:'months',realmId:'opal',clockMode:'twelve_shichen',weekMode:'none',daylightProfile:'endless_day',
  months:Array.from({length:13},(_,i)=>({id:'m'+(i+1),index:i+1,name:i===12?'珊瑚之月':'第'+(i+1)+'月',days:27})),
  customPeriods:[{id:'pulse',name:'蓝息',aliases:['蓝相']},{id:'quiet',name:'低鸣',startTime:'23:00',endTime:'02:00'}],
  customWeathers:[{id:'ember',name:'烬雨'}],timeStasis:true,timekeepingNote:'辨时看花色与呼吸间隔'};
const initial={authorId:'demo',workId:'moon',packKind:'board-addon',mapId:'japan',calendarBase:'gregorian',title:'演示',places:[]};
const reference={boardId:'japan',materialLibrary:{regions:{coast:{id:'coast',name:'海岸'},cave:{id:'cave',name:'晶洞',parentId:'coast'}}}};
const seasonal={cycleMode:'seasonal',weekMode:'none',realmId:'cave-realm',customPeriods:[{id:'frost',name:'凝息'}]};
const patch=new Map([['',{worldCalendar:sky}],['cave',{worldCalendar:seasonal,isolateParentUniversal:true,daylightProfile:'sunless'}]]);

test('日本地区内单独给子图容器设永夜历，邻居和母区继续使用公历，作品包往返保留',async()=>{
  const ward='00015', gate='@work:demo/moon/p0001', room='@work:demo/moon/p0002', neighbour='@work:demo/moon/p0003';
  const data={boardId:'japan',materialLibrary:{regions:{[ward]:{id:ward,name:'新宿区'}}}};
  const draft={...initial,places:[
    {id:gate,parentId:ward,name:'里世界入口',hasSubMap:true,summary:'入口'},
    {id:room,parentId:gate,name:'深室',summary:'内部'},
    {id:neighbour,parentId:ward,name:'表街',summary:'街区'},
  ]};
  const scopes=workbenchCalendarData(draft,data).materialLibrary.regions;
  assert.equal(scopes[gate]?.parentId,ward);
  assert.equal(scopes[neighbour],undefined);
  const rule={worldCalendar:{...sky,timeStasis:false},daylightProfile:'sunless',isolateParentUniversal:true};
  const work=applyWorkbenchCalendar(draft,new Map([[gate,rule]]),data);
  const built=await buildWorkZipBundle(work), reopened=await readWorkZipBundle(built.zipBytes);
  for(const loaded of [work,{...initial,...reopened.placesFile,workbenchRegions:reopened.materialsFile.regions}]){
    for(const id of [gate,room]){
      const realm=workbenchCalendarContext(loaded,id,data);
      assert.deepEqual([realm.calendarSpec.months.length,realm.daylightProfile,realm.isolateParentUniversal],[13,'sunless',true]);
    }
    for(const id of [ward,neighbour]) assert.equal(workbenchCalendarContext(loaded,id,data).realmId,'gregorian');
  }
});

test('草稿历法按当前作品与真实地区选用，压缩包过导入校验后保留整包与地方时制',async()=>{
  const work=applyWorkbenchCalendar(initial,patch,reference);
  assert.equal(initial.worldCalendar,undefined);
  assert.equal(reference.materialLibrary.regions.cave.realmOverride,undefined);
  assert.deepEqual(Object.keys(workbenchCalendarData({...initial,packKind:'standalone-board'},reference).materialLibrary.regions),[]);
  assert.deepEqual(workbenchCalendarContext(work).calendarSpec.months,sky.months);
  assert.equal(workbenchCalendarContext(work).timeStasis,true);
  const local=workbenchCalendarContext(work,'cave');
  assert.deepEqual([local.calendarSpec.cycleMode,local.calendarSpec.months,local.daylightProfile,local.isolateParentUniversal],['seasonal',undefined,'sunless',true]);
  const built=await buildWorkZipBundle(work);
  const imported=await readWorkZipBundle(built.zipBytes);
  assert.deepEqual(imported.placesFile.worldCalendar,sky);
  assert.deepEqual(imported.materialsFile.regions,work.workbenchRegions);
  assert.deepEqual(workbenchCalendarContext(imported.placesFile,'cave').calendarSpec,local.calendarSpec);
  const request=captureWorkbenchRequest('survey',{},work);
  const prompt=JSON.stringify(buildWorkbenchRequestMessages(request));
  for (const word of ['珊瑚之月','子时','烬雨','蓝息','辨时看花色与呼吸间隔','当地时间静止']) assert.ok(prompt.includes(word),word);
});
test('自定义触发词可读写成切片；十三月、环历跨年、自然时辰和独立天气不借用公历',()=>{
  const cond=raw=>parseHumanConditionText(raw,sky).conditions;
  assert.deepEqual(cond('13月20日 · 蓝相 · 烬雨'),{months:[13],daysOfMonth:[20],periodIds:['pulse'],weatherTypes:['ember']});
  assert.deepEqual(cond('珊瑚之月20日～第1月5日'),{startDate:'13-20',endDate:'01-05'});
  assert.deepEqual(cond('子时'),{startTime:'23:00',endTime:'00:59'});
  assert.throws(()=>parseHumanConditionText('13月20日'),/月份/);
  const saved=normalizePlaceExclusiveEntry({id:'aa',title:'检验',conditions:cond('蓝息')},'p');
  const token=structuredClock('蓝相',sky).endPoint;
  assert.equal(token.periodId,'pulse');assert.equal(token.minutes,undefined);
  assert.equal(evaluateConditionWindow(saved.conditions,{calendarSpec:sky,clockEndpoint:token}).matched,true);
  assert.equal(evaluateConditionWindow(cond('低鸣'),{calendarSpec:sky,hour:1}).matched,true);
  const season=realmDateCandidates('春季',{calendarSpec:seasonal})[0];
  assert.deepEqual([season.year,season.month,season.day,season.season],[null,null,null,'spring']);
  const seasonalCond=parseHumanConditionText('春季 · 凝息',seasonal).conditions;
  assert.deepEqual(seasonalCond,{seasons:['spring'],periodIds:['frost']});
  assert.equal(evaluateConditionWindow(seasonalCond,{calendarSpec:seasonal,date:season,clockEndpoint:structuredClock('凝息',seasonal).endPoint}).matched,true);
  assert.equal(realmDateCandidates('2026年4月17日',{calendarSpec:{cycleMode:'gregorian'}},false,true)[0].day,17);
  const form=environmentConditionForm({conditions:{}},'TN',seasonal);
  assert.ok(form.fields.some(f=>f.id==='periodIds' && f.options[0].label==='凝息'));
  assert.ok(form.fields.some(f=>f.id==='seasons'));assert.ok(!form.fields.some(f=>f.id==='months'));
});
test('季节历安装到聊天读取器后按本楼识别季节与无时刻的辨时词',async()=>{
  const data=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  Object.assign(data,{worldCalendar:seasonal});
  const engine=createBaselineEngine(data);
  const chat=[{role:'assistant',content:'<time_loc>\nTime：春季 凝息\n</time_loc>'}];
  const state=engine.runEngine(chat,{historyDepth:1,preSendSemanticMode:'off'}).diagnostics.restoredStoryState;
  assert.deepEqual([state.date.year,state.date.month,state.date.season,state.clockEndpoint.periodId],[null,null,'spring','frost']);
});
test('横竖手机制作台问卷历法只写当前工程，可取消与重新打开',systemBrowser,async t=>{
  const results=await runLayoutCheck(t,['desktop','portrait','mobile'],
    "import {openWorkbenchCalendar} from './workbench-calendar.js';",async()=>{
    let draft={authorId:'demo',workId:'moon',packKind:'board-addon',mapId:'japan',calendarBase:'gregorian',places:[],
      workbenchRegions:[{id:'cave',name:'地下城'}]};
    let writes=0;
    const open=()=>openWorkbenchCalendar({doc:document},draft,{onSave:next=>{draft=next;writes++;}});
    const q=selector=>document.querySelector('[data-realm-editor] '+selector);
    const set=(name,value)=>{const input=q('[name='+name+']');input.value=value;input.dispatchEvent(new Event('change',{bubbles:true}));};
    let done=open();
    set('calendarMode','seasonal');q('[data-add-period]').click();set('periodName','花蓝时');set('timekeepingNote','依花色辨时');
    set('timeStasis','true');set('scope','cave');set('isolateParentUniversal','true');set('daylightProfile','sunless');
    q('[data-realm-save]').click();await done;
    if (writes!==1 || draft.worldCalendar.customPeriods[0].name!=='花蓝时' || draft.worldCalendar.timekeepingNote!=='依花色辨时' || !draft.worldCalendar.timeStasis || !draft.workbenchRegions[0].realmOverride.isolateParentUniversal) throw Error('草稿写入不完整');
    done=open();if(q('[name=calendarMode]').value!=='seasonal' || q('[name=periodName]').value!=='花蓝时') throw Error('重开丢失');
    set('calendarMode','gregorian');q('[data-realm-cancel]').click();await done;
    if (writes!==1 || draft.worldCalendar.cycleMode!=='seasonal') throw Error('取消改动原稿');
    return 'ok';
  });
  assert.deepEqual(results,['ok','ok','ok']);
});
