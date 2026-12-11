import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMaterialLeaves} from '../src/material-leaf-import.js';
import {validateComponentFile} from '../src/portable-components.js';

const calendar={realmId:'cave',months:Array.from({length:13},(_,i)=>({id:'m'+i,index:i+1,name:'星序'+(i+1)+'月',days:28})),customWeathers:[{id:'tide',name:'银潮'}]};
const regions=[{id:'port',name:'晨港'},{id:'cave',name:'暗谷',parentId:'port',realmOverride:{realmId:'cave',worldCalendar:calendar,isolateParentUniversal:true}}];
const opts={mapId:'anon',authorId:'tester',workId:'receipt',title:'测试',version:1,regions,layer:'TN'};
const leaf=(path,text)=>({name:path.split('/').at(-1),webkitRelativePath:path,text:async()=>text});

test('同次收稿逐段按文件路径、文内或所选地区解析历法，并保留各自正文',async()=>{
  const file=leaf('天气与环境/晨港/晨雾.md','条目名：晨雾\n日期：2月\n外界正文。\n\n条目名：暗谷雾\n适用地域：暗谷\n日期：星序13月\n天气：银潮\n内界正文。');
  const activity=leaf('节庆与活动/暗谷/庆典.md','日期：星序13月\n当地庆典。');
  const selected=leaf('夜空.md','日期：星序13月\n手选地区。');
  const result=await parseMaterialLeaves([file,activity,selected],{...opts,regionId:'cave'});
  const fragments=Object.fromEntries(result.fragments.map(f=>[f.body,f]));
  for(const [body,reg,month] of [['外界正文。','port',2],['内界正文。','cave',13],['当地庆典。','cave',13],['手选地区。','cave',13]]){
    const f=fragments[body];assert.ok(f,body);assert.equal(f.regionId,reg,body);
    assert.deepEqual(f.conditions.months,[month],body);assert.ok(!f.pendingCondition,body);
  }
  assert.deepEqual(fragments['内界正文。'].conditions.weatherTypes,['tide']);
  assert.equal(result.regions.find(r=>r.id==='cave').realmOverride.isolateParentUniversal,true);
  assert.ok(!result.worldCalendar);
  assert.deepEqual(validateComponentFile(result).errors,[]);
});

test('独立板块不会从地点名猜出日本地区，原日本回货仍可识别城市与旧通道名',async()=>{
  const source=leaf('节庆与活动/集会.md','适用地域：东京\n这里是回货原文。');
  const own=await parseMaterialLeaves([source],opts);
  assert.equal(own.fragments[0].regionId,'@any');assert.ok(own.fragments[0].pendingCondition);
  assert.deepEqual(own.regions,[]);
  const japan=await parseMaterialLeaves([source],{...opts,mapId:'japan',regions:undefined});
  assert.equal(japan.fragments[0].regionId,'metro');assert.equal(japan.fragments[0].body,'这里是回货原文。');
  const old=await parseMaterialLeaves([leaf('关东天气与四季/雾.md','日期：2月\n普通公历。')],{...opts,mapId:'japan',regions:undefined});
  assert.equal(old.fragments[0].regionId,'kanto');assert.deepEqual(old.fragments[0].conditions.months,[2]);
});
