import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {boardCalendarContext} from '../src/world-calendar.js';
import {resolveDaypartFromState} from '../src/shima-enaga-svg.js';
import {daylightCalendarDate} from '../src/realm-daylight.js';

const template=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url)));
const calendar={realmId:'hollow',clockMode:'twelve_shichen',weekMode:'none',
  months:Array.from({length:13},(_,i)=>({id:'m'+(i+1),index:i+1,name:i===12?'霜之月':'第'+(i+1)+'月',days:21,season:i===12?'冬季':'夏季'})),
  customWeathers:[{id:'crimson',name:'血月',aliases:['红月']}],daylightProfile:'sunless'};
const rows=[{id:'01001',name:'表世界车站'},{id:'01002',name:'幽暗地城',realmOverride:{worldCalendar:calendar,isolateParentUniversal:true}},
  {id:'01003',name:'石门厅堂',parentId:'01002'},{id:'01004',name:'时停密室',parentId:'01002',realmOverride:{timeStasis:true}}];
function setup() {
  const data=structuredClone(template);
  data.worldCalendarContext=boardCalendarContext({id:'japan',calendarBase:'gregorian',places:rows});
  data.canonicalPlaceContexts={rows:Object.fromEntries(rows.map(row=>[row.id,row])),aliases:{}};
  const categories=Object.fromEntries(['native','foreign','any'].map(id=>[id,{id,name:id,layer:'EV',enabled:true,activationKeywords:['鸣钟庆典']}]));
  const fragments=Object.fromEntries(Object.keys(categories).map(id=>[id,{id,categoryId:id,regionId:'@any',title:id,body:'篇目'+id,
    ...(id!=='any' && {realmId:id==='native'?'hollow':'gregorian'}),conditions:{},defaultEnabled:true}]));
  return createBaselineEngine(data,{materialLibrary:{categories,fragments}});
}
const card=(place,time,weather,activity)=>({role:'assistant',content:'<time_loc>\n'+
  [place && 'Location：'+place,time && 'Time：'+time,weather && 'Weather：'+weather,activity && 'Activity：'+activity].filter(Boolean).join('\n')+'\n</time_loc>'});
const surface=card('表世界车站','2026年4月17日 16:20','大雨');
const dungeon=card('石门厅堂','霜之月20日 子时','红月','鸣钟庆典');
const back=card('表世界车站','深夜');
const engine=setup();
const read=(chat,options={})=>engine.runEngine(chat,{historyDepth:2,preSendSemanticMode:'off'},options);
const date=result=>{const d=result.diagnostics.restoredStoryState.date;return d && [d.year,d.month,d.day];};

test('落点先选中上级的十三月与永夜，同名节庆隔离到本界域',()=>{
  const out=read([surface,dungeon]);
  assert.equal(out.diagnostics.activeRealm,'hollow');
  assert.deepEqual(date(out),[null,13,20]);
  const state=out.diagnostics.restoredStoryState;
  assert.equal(state.clockEndpoint.minutes,23*60);
  assert.equal(state.weather.type,'crimson');
  assert.equal(resolveDaypartFromState({...state,clockEndpoint:{minutes:720}}),'night');
  assert.match(out.prompt,/篇目native/u);
  assert.doesNotMatch(out.prompt,/篇目any|篇目foreign/u);
});

test('往返时只接回本界日期；新日期优先，跨界旧天气和时刻不带回',()=>{
  for (const history of [[surface,dungeon],[surface,dungeon,card(null,'丑时'),card(null,'寅时')]]) {
    const out=read([...history,back]);
    assert.deepEqual(date(out),[2026,4,17]);
    const state=out.diagnostics.restoredStoryState;
    assert.equal(state.realmId,'gregorian');
    assert.equal(state.weather,null);
    assert.ok(state.clockEndpoint.minutes >= 1200);
    assert.deepEqual(date(read([...history,card('表世界车站','2027年2月3日 深夜')])),[2027,2,3]);
  }
  assert.equal(date(read([dungeon,back])),null);
  const sameFloor={role:'assistant',content:dungeon.content+'\n'+back.content};
  assert.deepEqual(date(read([surface,sameFloor])),[2026,4,17]);
  assert.equal(read([surface,sameFloor]).diagnostics.restoredStoryState.weather,null);
});

test('结构历跨年和时间停滞分别处理；反季只移动日照，不移动事件日期',()=>{
  const first=card('石门厅堂','霜之月21日 20:00');
  assert.deepEqual(date(read([first,card(null,'次日 丑时')])),[null,1,1]);
  const frozen=read([card('时停密室','霜之月21日 21:00'),card('时停密室','次日')]);
  assert.deepEqual(date(frozen),[null,13,21]);
  assert.equal(frozen.diagnostics.restoredStoryState.clockEndpoint.hour,21);
  assert.deepEqual(date(read([card('时停密室','霜之月21日 25:10')])),[null,13,21]);
  const moving=card('石门厅堂','霜之月10日 21:00');
  assert.deepEqual(date(read([moving,card('石门厅堂','次日 12:00'),card('时停密室','正午')],{})),[null,13,11]);
  const inRoom=card('时停密室','霜之月10日 14:00');
  const frozenClock=engine.runEngine([inRoom,card('时停密室','次日 09:00'),card('石门厅堂','正午')],{historyDepth:4});
  assert.deepEqual(date(frozenClock),[null,13,10]);
  assert.equal(read([inRoom,card('时停密室','次日 09:00')]).diagnostics.restoredStoryState.clockEndpoint.hour,14);
  const longStay=read([inRoom,card('时停密室','次日 09:00'),card(null,'霜之月12日 16:00'),card(null,'正午')]);
  assert.deepEqual(date(longStay),[null,13,10]);
  assert.equal(longStay.diagnostics.restoredStoryState.clockEndpoint.hour,14);
  const d={month:7,day:5};
  assert.equal(daylightCalendarDate(d,null,'reversed_season').month,1);
  assert.equal(d.month,7);
  assert.deepEqual(daylightCalendarDate({month:8,day:31,year:2027},null,'reversed_season'),{month:2,day:28,year:2027});
});
