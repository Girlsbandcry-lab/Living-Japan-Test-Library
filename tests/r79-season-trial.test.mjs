import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {calendarSandboxTime} from '../src/calendar-sandbox.js';
import {boardCalendarContext} from '../src/world-calendar.js';
import {createStoryCalendar} from '../ui/story-calendar.js';

const template=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url)));
const spec={realmId:'isles',cycleMode:'months',weekMode:'none',months:[
  {id:'rise',index:1,name:'涨水月',days:21,season:'雨季'},
  {id:'peak',index:2,name:'洪潮月',days:30,season:'雨季'},
  {id:'low',index:3,name:'退潮月',days:36,season:'旱季'},
  {id:'sand',index:4,name:'沙洲月',days:40,season:'旱季'},
  {id:'ice',index:5,name:'封海月',days:18,season:'冬季'},
]};

function story(season) {
  const data=structuredClone(template);
  const place={id:'01001',name:'海隅国',realmOverride:{worldCalendar:spec}};
  data.worldCalendarContext=boardCalendarContext({id:'japan',places:[place]});
  data.canonicalPlaceContexts={rows:{[place.id]:place},aliases:{}};
  const categories={},fragments={};
  const parts={wet:{conditions:{months:[1,2]}},dry:{conditions:{months:[3,4]}},
    ice:{conditions:{months:[5]}},winter:{conditions:{seasons:['winter']}},day:{calendar:{dayPart:'day'}}};
  for(const [id,part] of Object.entries(parts)){
    categories[id]={id,layer:'TN',name:id,wakeMode:'auto_regional'};
    fragments[id]={id,categoryId:id,regionId:'@any',title:id,body:'TAG_'+id,conditions:{},
      defaultEnabled:true,realmId:spec.realmId,...part};
  }
  const engine=createBaselineEngine(data,{materialLibrary:{categories,fragments,calendarByRealm:{[spec.realmId]:spec}}});
  const settings=engine.normalizeSettings({historyDepth:2,preSendSemanticMode:'off'});
  const ordinary=engine.runEngine([{role:'assistant',content:'<time_loc>\nLocation：海隅国\nTime：'+season+' 12:00\n</time_loc>'}],settings);
  const preview=async (_,{calendarTrial:r})=>engine.runEngine([{is_user:true,mes:r.text}],settings,{
    requestType:'preview',calendarSandbox:true,calendarState:r.state,calendarFocusId:place.id,directPlaceIds:[place.id],
    textOverrides:engine.emptyTextOverrides(),planBodies:!r.includeBodies,calendarPlan:!r.includeBodies});
  const calendar=createStoryCalendar({state:{},engine,bridge:{session:{preview}}},{},()=>{});
  const display=()=>calendar.markup(ordinary.diagnostics.restoredStoryState,settings,{});
  const action=dataset=>calendar.action({dataset,hasAttribute:()=>false});
  return {ordinary,calendar,display,action};
}

const tags=out=>[...out.prompt.matchAll(/TAG_(\w+)/g)].map(m=>m[1]).sort();
for(const [name,months,expected] of [['雨季',[1,2],['wet']],['旱季',[3,4],['dry']],['冬季',[5],['day','ice','winter']]]){
  test('只知'+name+'时改钟点，月制试算快读和全文与正常供稿一致',async()=>{
    const {calendar,ordinary,display}=story(name);
    assert.deepEqual(tags(ordinary),expected);
    display();
    await calendar.changeClock('12:00');
    const plan=calendar.result,full=await calendar.resolveFullTrial();
    assert.equal(calendar.params.text,name+' 12:00');
    for(const row of [plan,full]){
      const {date}=row.diagnostics.restoredStoryState;
      assert.equal(date?.season,name);
      assert.deepEqual(date.months,months);
      assert.deepEqual([date.precision,date.month,date.day],['season',null,null]);
    }
    assert.deepEqual(plan.packageIds,full.packageIds);
    assert.deepEqual(tags(full),tags(ordinary));
  });
}

test('月表先浏览旱季首月，翻页和换天气不算选中月日，明确点选后才指定日期',async()=>{
  const {calendar,display,action}=story('旱季');
  const html=display();
  assert.match(html,/浏览 · 退潮月/);
  assert.match(html,/旱季，月日未定/);
  assert.doesNotMatch(html,/data-cal-day="\d+"[^>]+aria-pressed="true"/);
  await action({calMonth:'-1'});
  assert.match(display(),/浏览 · 洪潮月/);
  await calendar.changeWeather('rain');
  assert.equal(calendar.result.diagnostics.restoredStoryState.date.season,'旱季');
  assert.doesNotMatch(calendar.params.text,/洪潮月|退潮月/);
  await action({calMonth:'1'});
  await action({calDay:'5'});
  const {date}=calendar.result.diagnostics.restoredStoryState;
  assert.deepEqual([date.month,date.day,date.season],[4,5,'旱季']);
  assert.doesNotMatch(display(),/月日未定/);
});

test('重看旧试算按当前月表重找所属季节，不继承已失效月份，也不跨历法借用',()=>{
  const input={realmId:spec.realmId,calendarSpec:spec,date:{year:3,season:'旱季',precision:'season',months:[3,4]}};
  const run=calendarSpec=>calendarSandboxTime(input,{realmId:calendarSpec.realmId,calendarSpec}).state.date;
  const revised={...spec,months:spec.months.map(m=>({...m,season:m.index===2?'旱季':'雨季'}))};
  assert.deepEqual(run(revised).months,[2]);
  assert.equal(run(revised).year,3);
  assert.equal(run({...spec,months:spec.months.slice(0,2)}),null);
  assert.equal(run({...spec,realmId:'elsewhere'}),null);
  assert.equal(run({realmId:spec.realmId,cycleMode:'seasonal'}),null);
  assert.equal(run({realmId:spec.realmId,cycleMode:'gregorian'}),null);
  assert.deepEqual(input.date.months,[3,4]);
});
