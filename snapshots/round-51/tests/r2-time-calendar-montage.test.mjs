import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {evaluateConditionWindow} from '../src/material-conditions.js';
import {selectMaterialFragments} from '../src/material-library.js';
import {matchPlaceExclusiveEntry} from '../src/place-exclusive-entries.js';

const runtime=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
const engine=createBaselineEngine(runtime);
const time=text=>engine.resolveTimeState([{text}]);
const conditions={weekdays:[6],startTime:'22:30',endTime:'05:00'};
const entry={id:'night',enabled:true,body:'地点资料',conditions};
const shared=row=>{
  const f={id:'night',title:'窗口',categoryId:'tn.wildlife.birds',regionId:'metro',conditions};
  const data={places:[],packages:[{id:'night',materialFragmentId:'night'}],materialLibrary:{
    ...engine.data.materialLibrary,places:{},bindings:{},fragments:{night:f}}};
  return selectMaterialFragments({data,settings:{masterEnabled:true,tnAutoRegional:{mode:'all'}},
    placeContexts:[{entity:{id:'00009',name:'剧场',climateRegionId:'metro'}}],storyState:row,
    resolveBody:()=>({body:'公共资料'}),blockReason:()=>null});
};
test('Gregorian dates retain the wording but supply the actual weekday',()=>{
  const state=time('2026年5月4日（周六）晚上八点半');
  assert.equal(state.scannedWeekday.exact,6);
  assert.equal(state.weekdayCorrected,true);
  assert.equal(state.weekday.exact,1);
  assert.equal(state.effectiveWeekday,1);
  assert.equal(state.date.weekday,1);
  assert.equal(time('五月四日周六').effectiveWeekday,6);
  assert.deepEqual(time('5月上旬周末').weekday.weekdays,[6,0]);
  assert.equal(time('2026年5月4日').scannedWeekday,null);
  assert.equal(time('周一，2026年5月4日').weekdayCorrected,false);
});
test('place and material windows wait for their actual start, including prospective chat',()=>{
  for(const [text,cue,mode] of [
    ['2026年5月2日20:59',false,null],['2026年5月2日21:00',false,null],
    ['2026年5月2日19:29',true,null],['2026年5月2日19:30',true,null],
    ['2026年5月2日22:30',false,'exact'],['2026年5月3日02:00',false,'overnight_prev_day'],
    ['2026年5月3日05:00',false,'overnight_prev_day'],['2026年5月3日05:01',false,null],
    ['2026年5月4日02:00',false,null],
  ]){
    const state={...time(text),hasProspectiveCue:cue};
    const window=evaluateConditionWindow(conditions,state,{hasProspectiveCue:cue});
    const place=matchPlaceExclusiveEntry(entry,state,[],{hasProspectiveCue:cue});
    const material=shared(state);
    assert.equal(window.matched,Boolean(mode),text);
    assert.equal(place.matched,Boolean(mode),text);
    const active=Boolean(mode);
    assert.equal(material.packages.length,active?1:0,text);
    if(mode){
      assert.equal(window.matchMode,mode);
      assert.equal(place.matchMode,mode);
    }
    if(active){
      assert.equal(material.diagnostics.selected[0].matchMode,mode);
      assert.equal(material.packages[0].body.startsWith('[时段参考：22:30–05:00]'),false);
    }
    if(mode==='overnight_prev_day'){assert.deepEqual(window.attributedDate,{year:2026,month:5,day:2});assert.equal(window.attributedWeekday,6);}
  }
  assert.equal(evaluateConditionWindow(conditions,{date:{year:null,month:5,day:null},weekday:6,clockEndpoint:null}).matched,false);
  const newYear=evaluateConditionWindow({...conditions,months:[12],startDate:'12-31',endDate:'12-31',weekdays:[4]},time('2027年1月1日02:00'));
  assert.equal(newYear.matched,true);
  assert.deepEqual(newYear.attributedDate,{year:2026,month:12,day:31});
  assert.equal(newYear.attributedWeekday,4);
  assert.equal(evaluateConditionWindow({...conditions,weatherTypes:['rain']},time('2026年5月2日21:15')).matched,false);
});
test('the historical date anchors three ordered local scenes and ranges stop after four dates',()=>{
  const raw=[
    {is_user:false,mes:'2026年5月2日（周六）上午10:00。'},
    {is_user:true,mes:'周日白天去大井逛跳蚤市场，周三晚看夜赛，周五深夜去新文艺坐看电影。'},
  ];
  const timeline=engine.plannedStoryTime(engine.collectChannelEntries(raw,'TN',4,'preview',engine.normalizeSettings({})));
  assert.deepEqual(timeline.nodes.map(n=>n.state.date.day),[3,6,8]);
  assert.deepEqual(timeline.nodes.map(n=>n.label),['周日白天','周三晚间','周五深夜']);
  assert.equal(timeline.anchor.state.date.day,2);
  assert.equal(engine.plannedStoryTime([{source:'current_user',text:'2026年5月4日（周一）'}]),null);
  const range=engine.plannedStoryTime([{source:'current_user',text:'5月3日到5月6日'},{text:'2026年5月2日'}]);
  assert.deepEqual(range.nodes.map(n=>n.state.date.day),[3,4,5,6]);
  const long=engine.plannedStoryTime([{source:'current_user',text:'周一去甲，周二去乙，周三去丙，周四去丁，周五23:45去另一座城'},{text:'2026年5月2日'}]);
  assert.equal(long.nodes.length,4);
  assert.equal(long.nodes.at(-1).state.clockEndpoint.minutes,720);
  assert.doesNotMatch(long.nodes.at(-1).text,/另一座城/);
  const places=['10011','10012','10013'];
  const graph={rows:Object.fromEntries(places.map(id=>[id,{id,name:'地点'+id,kind:'poi',related:[]}])),aliases:{},adminNodes:{}};
  const venueEngine=createBaselineEngine({...runtime,canonicalPlaceContexts:graph});
  const items=Object.fromEntries(places.map((place,i)=>[place,[{id:'ref'+i,placeId:place,title:'当日安排',body:'地点资料'+i,
    conditions:{weekdays:[[0],[3],[5]][i]}}]]));
  const expansion=(id)=>({entries:[],directIds:new Set([id]),placeTextBlockers:new Map(),materialContexts:[],hiddenPlaceIds:[],peerSelections:[]});
  const main=expansion(places[0]);main.timeNodePlaces={};
  for(const [i,n] of timeline.nodes.entries())main.timeNodePlaces[n.key]={directPlaceIds:[places[i]],livingExpansion:undefined};
  const result=venueEngine.runEngine(raw,{}, {directPlaceIds:[places[0]],livingExpansion:main,placeExclusiveEntries:items});
  for(const [i,n] of timeline.nodes.entries()){
    assert.ok(result.prompt.includes('### 【'+n.label+' · 日期关联参考】'),n.label);
    assert.equal(result.prompt.split('地点资料'+i).length,2);
  }
  assert.equal(new Set(result.packageIds).size,result.packageIds.length);
});
