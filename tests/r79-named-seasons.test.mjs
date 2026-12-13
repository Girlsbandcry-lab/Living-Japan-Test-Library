import test from 'node:test';
import assert from 'node:assert/strict';
import {structuredDateCandidates} from '../src/story-calendar-tokens.js';
import {calendarSandboxTime} from '../src/calendar-sandbox.js';
import {validateConditions,evaluateConditionWindow} from '../src/material-conditions.js';
import {materialConditionReview} from '../src/material-condition-overlap.js';
import {matchPlaceExclusiveEntry,openPlaceExclusiveModal,exclusiveEntryConditionText} from '../src/place-exclusive-entries.js';
import {environmentConditionForm,fragmentConditionText} from '../ui/environment-condition-editor.js';
import {verifyCalendarMove} from '../ui/material-editor-settings.js';
import {createBaselineEngine} from '../src/baseline.js';
import {readFileSync} from 'node:fs';
import {boardCalendarContext} from '../src/world-calendar.js';
import {calendarSeasons,calendarSeasonLabel} from '../src/calendar-seasons.js';
const seasonal={realmId:'dawn',cycleMode:'seasonal',seasonNames:['雨季','旱季','Gold Tide'],weekMode:'none'};
const monthly={realmId:'tide',cycleMode:'months',months:[
  {id:'cold',index:1,name:'封海月',days:18,season:'旱季'},
  {id:'storm',index:2,name:'涨水月',days:21,season:'雨季'},
  {id:'flood',index:3,name:'洪潮月',days:30,season:'雨季'},
  {id:'ebb',index:4,name:'退潮月',days:28,season:'旱季'}]};
function fixture(spec){
 const data=JSON.parse(readFileSync(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
 const place={id:'01001',name:'海隅国',realmOverride:{worldCalendar:spec}};
 data.worldCalendarContext=boardCalendarContext({id:'japan',places:[place]});
 data.canonicalPlaceContexts={rows:{[place.id]:place},aliases:{}};
 const categories={},fragments={},entries=[];
 for(const [i,{id:season}] of calendarSeasons(spec).entries()){
  const id='season'+i;
  const conditions={seasons:[season]};
  categories[id]={id,layer:'TN',name:id,wakeMode:'auto_regional'};
  fragments[id]={id,categoryId:id,regionId:'@any',title:id,body:'TAG_'+id,conditions,defaultEnabled:true,realmId:spec.realmId};
  entries.push({id,placeId:place.id,title:id,body:'EXCLUSIVE_'+id,conditions,realmId:spec.realmId});
 }
 const engine=createBaselineEngine(data,{materialLibrary:{categories,fragments,calendarByRealm:{[spec.realmId]:spec}}});
 return time=>engine.runEngine([{role:'assistant',content:'<time_loc>\nLocation：海隅国\nTime：'+time+' 12:00\n</time_loc>'}],
   {historyDepth:2,preSendSemanticMode:'off'},{directPlaceIds:[place.id],placeExclusiveEntries:{[place.id]:entries}});
}

const wet={seasons:['雨季']},dry={seasons:['旱季']};
const four={cycleMode:'seasonal',weekMode:'none'};
const date=(text,spec)=>structuredDateCandidates(text,spec)[0];
test('无月历保留作者季名与原始拼写，未填写新季名的旧历仍认四季',()=>{
  assert.deepEqual(calendarSeasons(four).map(row=>row.id),['spring','summer','autumn','winter']);
  assert.equal(date('冬天',four).season,'winter');
  assert.equal(calendarSeasonLabel('winter',four),'冬季');
  assert.equal(date('冬季',seasonal),undefined);
  assert.equal(date('gold tide',seasonal).season,'gold tide');
  assert.equal(calendarSeasonLabel('gold tide',seasonal),'Gold Tide');
  assert.deepEqual(calendarSeasons(monthly),[{id:'旱季',name:'旱季'},{id:'雨季',name:'雨季'}]);
  assert.deepEqual(date('旱季',monthly).months,[1,4]);
  assert.equal(date('旱季',monthly).month,null);
  assert.deepEqual(calendarSeasons({cycleMode:'gregorian'}),[]);
  const collision={...monthly,months:monthly.months.map(m=>m.index===1?{...m,aliases:['雨季']}:m)};
  assert.equal(date('雨季',collision).month,1);
  assert.equal(date('雨季',collision).season,'旱季');
});

test('自订季节在当前历法中试算，不借用旧季名、年月日或别处日照规则',()=>{
  const rules=[{profile:'sunless',seasons:['雨季']}];
  const state={realmId:'dawn',date:{season:'雨季'},clockEndpoint:{minutes:720}};
  const run=(calendarSpec,daylightRules)=>calendarSandboxTime(state,{realmId:'dawn',calendarSpec,daylightRules}).state;
  const current=run(seasonal,rules);
  assert.deepEqual(current.date,{year:null,precision:'season',season:'雨季'});
  assert.equal(current.daylightRules,rules);
  assert.equal(run(four).date,null);
  assert.ok(!Object.hasOwn(run(four),'daylightRules'));
});

test('普通词条与地点专属片在有月、无月两类历法中同季命中，旧四季不混入',()=>{
  for(const [spec,samples] of [[seasonal,[['雨季',0],['旱季',1],['Gold Tide',2],['冬季',null]]],
    [monthly,[['雨季',1],['涨水月2日',1],['退潮月6日',0],['旱季',0],['冬季',null]]]]){
    const run=fixture(spec);
    for(const [time,id] of samples){
      const out=run(time);
      const hits=out.prompt.match(/(?:TAG|EXCLUSIVE)_season\d+/g) || [];
      assert.deepEqual(hits.sort(),id==null?[]:['EXCLUSIVE_season'+id,'TAG_season'+id],time);
    }
  }
  const partial={date:date('雨季',monthly),calendarSpec:monthly};
  assert.equal(matchPlaceExclusiveEntry({body:'场景',conditions:{months:[2]}},partial).matched,false);
  assert.equal(evaluateConditionWindow({...wet,daysOfMonth:[1]},partial,{allowPartialDate:true}).matched,false);
});

test('四类词条同时保留季节和月日，改历法只保留仍存在的季节',()=>{
  for(const layer of ['TN','EV','EX','IN']){
    const edit=spec=>environmentConditionForm({regionId:'@any'},layer,spec,{part:'slice'});
    const form=edit(monthly);
    const fields=Object.fromEntries(form.fields.map(field=>[field.id,field.value]));
    assert.deepEqual(form.fields.find(f=>f.id==='seasons').options.map(o=>o.label),['旱季','雨季']);
    const saved=form.apply({...fields,seasons:['雨季'],months:['2'],daysOfMonth:'1'});
    assert.deepEqual(saved.conditions,{seasons:['雨季'],months:[2],daysOfMonth:[1]});
    assert.match(fragmentConditionText(null,saved,{calendarSpec:monthly}),/涨水月.*雨季/);
    assert.ok(!edit(seasonal).fields.some(f=>['months','startDate','daysOfMonth'].includes(f.id)));
    assert.ok(!edit(null).fields.some(f=>f.id==='seasons'));
  }
  assert.equal(exclusiveEntryConditionText({conditions:{seasons:['gold tide']}},{calendarSpec:seasonal}),'Gold Tide');
  assert.doesNotThrow(()=>verifyCalendarMove({conditions:wet},seasonal,monthly));
  assert.throws(()=>verifyCalendarMove({conditions:wet},seasonal,four),/雨季/);
  assert.throws(()=>validateConditions({seasons:['winter']},seasonal),/季节/);
  assert.throws(()=>validateConditions({...dry,months:[2]},monthly),/不重叠/);
});

test('整条与本片按所属月份检查季节交集，跨夜交界按各自归属日判断',()=>{
  const review=(a,b)=>materialConditionReview(a,b,monthly);
  assert.match(review(dry,{months:[2,3]}).reason,/季节/);
  assert.match(review({startDate:'02-01',endDate:'03-10'},dry).reason,/季节/);
  assert.equal(review(wet,{months:[3,4]}).reason,'');
  assert.match(materialConditionReview(wet,dry,seasonal).reason,/季节/);
  const night={...wet,startTime:'22:00',endTime:'02:00'};
  const early={...dry,startTime:'00:00',endTime:'01:00'};
  assert.equal(review(night,early).reason,'');
  const state={calendarSpec:monthly,date:{year:1,month:4,day:1},minutes:30};
  assert.ok(evaluateConditionWindow(night,state).matched && evaluateConditionWindow(early,state).matched);
});

test('地点专属片的季节与月日可并列，无月历隐藏月日，公历不增加季节',async()=>{
  for(const spec of [monthly,seasonal,null]){
    let root,onKey;
    const doc={body:{append(node){root=node;}},addEventListener(type,fn){if(type==='keydown')onKey=fn;},removeEventListener(){},
      createElement(){return {setAttribute(){},querySelector(){return {focus(){}};},addEventListener(){},remove(){}};}};
    const pending=openPlaceExclusiveModal({doc,entity:{id:'01001',name:'海隅国'},calendarSpec:spec});
    assert.equal(root.innerHTML.includes('data-ex-group="seasons"'),!!spec);
    assert.equal(root.innerHTML.includes('data-ex-group="months"'),spec!==seasonal);
    assert.equal(root.innerHTML.includes('data-ex-start-date'),spec!==seasonal);
    if(spec)assert.match(root.innerHTML,/data-ex-choice="雨季"/);
    onKey({key:'Escape',preventDefault(){},stopPropagation(){}});
    assert.equal(await pending,false);
  }
});
