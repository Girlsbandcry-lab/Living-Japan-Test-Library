import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {selectMaterialFragments} from '../src/material-library.js';
import {createLivingAreaExpansion, renderLivingAreaExpansion} from '../src/living-area-expansion.js';
import {promptItemTitle, promptTimeWindow} from '../src/prompt-prose.js';

const official = JSON.parse(await readFile(new URL('../data/materials/japan-ev-SDQ20261126.4.json', import.meta.url),'utf8'));
function select(fragments, {date, keyword, overrides={}, replacedEventIds=[], bodyPlan}={}) {
  const category={id:'one',name:'测试',layer:'EV'};
  const library={categories:{one:category}, fragments:Object.fromEntries(fragments.map(f=>[f.id,f])),regions:{},bindings:{}};
  const packages=fragments.map(f=>({id:'pkg-'+f.id,materialFragmentId:f.id,body:f.body,sharedBodyRef:f.sharedBodyRef,displayName:f.title}));
  const data={materialLibrary:library,packages,places:[],materialTextRecords:overrides};
  const result=selectMaterialFragments({data,settings:{masterEnabled:true},storyState:{date},replacedEventIds,bodyPlan,
    keywordMatches:keyword?[{categoryId:'one',trigger:keyword}]:[],blockReason:()=>null,
    resolveBody:item=>({body:overrides['P/'+item.id]?.body ?? item.body ?? ''})});
  return {result,library};
}
const entry=(id,options)=>({id,title:id,categoryId:'one',regionId:'@any',conditions:{},...options});
test('未载入的官方祭典确有正文，地点专属替代它时只记录同题互斥',()=>{
  const sourceId='FJPZ47KFM';
  const cold=entry('sanja',{officialEventSourceId:sourceId,sharedBodyRef:{hasText:true},dateTrigger:true});
  const {result}=select([cold],{date:{year:2013,month:5,day:18},keyword:'三社祭',replacedEventIds:[sourceId]});
  assert.deepEqual(result.packages,[]);
  assert.ok(result.diagnostics.evaluated.length);
  assert.ok(result.diagnostics.evaluated.every(row=>row.reason==='alternate_version'));
  assert.deepEqual(result.diagnostics.skipped,[{id:'sanja',reason:'alternate_version'}]);
});
test('空分类位置无需报错，已挂的冷正文、用户正文和全空分类分别计数',()=>{
  const placeholder=entry('own',{ownBody:true,body:''}), child=entry('child',{body:''});
  for(const [fragment,overrides] of [[{...child,body:'已有子稿'},{}],[{...child,sharedBodyRef:{hasText:true}},{}],[child,{'P/pkg-child':{body:'用户自建'}}]]) {
    const {result}=select([placeholder,fragment],{keyword:'测试',overrides});
    assert.ok(!result.diagnostics.evaluated.some(e=>e.id==='own'));
    assert.ok(!result.diagnostics.skipped.some(e=>e.id==='own'));
  }
  const {result}=select([child,placeholder,entry('own-elsewhere',{ownBody:true,body:''})],{keyword:'测试'});
  assert.equal(result.diagnostics.evaluated.filter(e=>e.reason==='empty_body').length,1);
  const bodyPlan=new Set();
  select([{...placeholder,sharedBodyRef:{hasText:true}}],{keyword:'测试',bodyPlan});
  assert.deepEqual([...bodyPlan],['pkg-own']);
});
test('周边空壳不占一栏，直接地点仍携带完整父级面包屑；值得输出的上级简介照常保留',()=>{
  const parent={id:'04200',name:'中街',livingAreaRole:'small',related:[]};
  const place={id:'04199',name:'青果铺',related:[{kind:'within',id:parent.id}]};
  const data={canonicalPlaceContexts:{rows:{[place.id]:place,[parent.id]:parent},aliases:{},adminNodes:{}},materialLibrary:{categories:{}}};
  const run=()=>renderLivingAreaExpansion(data,createLivingAreaExpansion(data,[place.id],{masterEnabled:true}),[],{diagnostics:{selected:[]}});
  assert.equal(run().nearbyText,'');
  assert.match(run().directText,/青果铺】（中街）/);
  parent.summary='街两旁有活动摊位。';
  assert.match(run().nearbyText,/中街】（所属片区）\n街两旁有活动摊位。/);
});
test('正式包全部预热日期有显式有效段落编号，预热标题按当年日期，正日保留完整正文',()=>{
  const events=official.fragments.filter(f=>f.calendar?.leadDays>0);
  assert.equal(events.length,131);
  for(const f of events) {
    const numbers=f.calendar.phaseParagraphs.before;
    assert.ok(Array.isArray(numbers) && numbers.every(n=>Number.isInteger(n) && n>=0 && n<f.body.trim().split(/\r?\n\s*\r?\n/).length),f.title);
    assert.equal(new Set(numbers).size,numbers.length);
  }
  const result=(title,month,day)=>{
    const original=events.find(f=>f.title===title), fragment={...original,categoryId:'one',regionId:'@any'};
    const {result,library}=select([fragment],{date:{year:2013,month,day}});
    return {body:result.packages[0]?.body, heading:result.packages[0] && promptItemTitle(result.packages[0],library),original};
  };
  assert.equal(result('圣诞节',12,20).body,undefined);
  const christmas=result('圣诞节',12,25);
  assert.equal(christmas.body,christmas.original.body);
  const early=result('女儿节',3,1);
  assert.equal(early.heading,'女儿节 · 节前街景参考（正日 3月3日）');
  assert.match(early.body,/立春过后/);
  assert.doesNotMatch(early.body,/3月3日傍晚|节庆刚过/);
  assert.equal(result('父亲节',6,15).heading,'父亲节 · 节前街景参考（正日 6月16日）');
});

test('送别会正日只显示标题，档期仍参与筛选，附档节前保留正日提示',()=>{
  const officialEvent=official.fragments.find(f=>f.title==='人事异动壮行送别会');
  const event={...officialEvent,categoryId:'one',regionId:'@any'};
  const hit=(fragment,month,day)=>{
    const {result,library}=select([fragment],{date:{year:2013,month,day},keyword:'职场送别会'});
    const item=result.packages[0];
    return item && promptItemTitle(item,library);
  };
  assert.equal(hit(event,3,24),'人事异动壮行送别会');
  assert.equal(hit(event,9,24),'人事异动壮行送别会');
  assert.equal(hit(event,8,24),undefined);
  assert.equal(promptTimeWindow({},event),'3月21日—3月底、9月21日—9月底');
  const calendar={...event.calendar,start:{month:3,day:1},additionalDates:[
    {start:{month:9,day:1},end:{month:9,day:-1}},
    {start:{month:12,day:21},end:{month:1,day:-1}}]};
  assert.equal(promptTimeWindow({},{calendar}),'3月、9月、12月21日—1月底');
  assert.equal(hit({...event,calendar},9,24),'人事异动壮行送别会');
  assert.equal(hit({...event,calendar},1,3),'人事异动壮行送别会');
  const early={...event,calendar:{...calendar,leadDays:5,phaseParagraphs:{before:[0]}}};
  assert.equal(hit(early,8,30),'人事异动壮行送别会 · 节前街景参考（正日 9月1日）');
});
