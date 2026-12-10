import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdultMaterialAccess} from '../src/material-adult-access.js';
import {boardMaterialRegistrations,selectMaterialFragments} from '../src/material-library.js';
import {workbenchFragmentMetadata,workbenchEnvironmentDirectory} from '../src/workbench-protocol.js';
import {validateComponentFile} from '../src/portable-components.js';
import {readFile} from 'node:fs/promises';

const clock = (h,m) => ({clockEndpoint:{hour:h,minute:m,minutes:h*60+m}});
const categories = {
  ev:{id:'ev',layer:'EV',name:'夜生活'}, tn:{id:'tn',layer:'TN',name:'灯影',parentId:'flag'},
  flag:{id:'flag',layer:'TN',name:'环境分类夹',adultOnly:true}, plain:{id:'plain',layer:'TN',name:'路灯'},
  related:{id:'related',layer:'EV',name:'场馆专场'}, bound:{id:'bound',layer:'EV',name:'挂接活动'},
  'in.adult':{id:'in.adult',name:'专属场馆',layer:'IN'}, 'in.adult.love-hotel':{id:'in.adult.love-hotel',name:'旅宿',layer:'IN',parentId:'in.adult'},
  inn:{id:'inn',name:'自建旅宿类',layer:'IN',parentId:'in.adult.love-hotel'},
};
const make = (id,categoryId,title,props={})=>({id,categoryId,title,regionId:'@any',conditions:{},body:id,...props});
const arts=[
  make('early','ev','阁楼演出·早场',{adultOnly:true}),make('late','ev','阁楼演出·夜场',{adultOnly:true}),
  make('party','ev','独立晚会',{adultOnly:true}),make('ceremony','ev','成人式'),
  make('shadow','tn','凌晨环境·低光'),make('streets','plain','普通夜生活路灯'),
  make('innEvent','related','旅宿体验',{eventPreview:{venueTypeIds:['in.adult.love-hotel']}}),
  make('innName','related','特别日',{eventPreview:{placeNames:['月楼旅馆']}}),
  make('ambiguous','related','市集',{eventPreview:{placeNames:['重名馆']}}),
  make('boundEv','bound','架空朗读会'),
];
const fragments=Object.fromEntries(arts.map(f=>[f.id,f]));
const places={moon:{id:'moon',name:'月楼旅馆',typeId:'inn',originalName:'旧馆号'},other:{id:'other',name:'星庭馆',typeId:'in.adult'},
  same1:{id:'same1',name:'重名馆',typeId:'inn'}, same2:{id:'same2',name:'重名馆',typeId:'普通'}};
const library={categories,fragments,places,regions:{},bindings:{b:{entityId:'moon',categoryId:'bound'}}};
const data={materialLibrary:library,places:[],packages:arts.map(f=>({id:f.id,materialFragmentId:f.id,layer:categories[f.categoryId].layer,body:f.body}))};
function allowed(id,mode,time,text='',ids=[]) {
  const predicate=createAdultMaterialAccess(data,{adultPlacesMode:mode},{storyState:time,explicitText:text,explicitPlaceIds:ids});
  return predicate(fragments[id],categories[fragments[id].categoryId]);
}

test('两条通道只根据已登记的属性、分类与场馆判断，隐藏档点名也不开放，预设档全天开放',()=>{
  for(const id of ['early','late','party','shadow','innEvent','innName','boundEv']) {
    assert.equal(allowed(id,'hidden',clock(20,0),'灯影 阁楼演出 特别日 月楼旅馆',['moon']),false,id);
    assert.equal(allowed(id,'preset',clock(12,0)),true,id);
  }
  for(const id of ['ceremony','streets','ambiguous']) assert.equal(allowed(id,'hidden',clock(12,0)),true,id);
});

test('夜间档 18:00 与 05:00 均含端点，时间未知或白天只有点名本主体或关联场馆才开放',()=>{
  for(const [h,m,ok] of [[17,59,false],[18,0,true],[4,59,true],[5,0,true],[5,1,false]]) assert.equal(allowed('early','night_open',clock(h,m)),ok);
  assert.equal(allowed('early','night_open',{}),false);
  for(const id of ['early','late']) assert.equal(allowed(id,'night_open',clock(12,0),'去阁楼演出'),true);
  assert.equal(allowed('party','night_open',clock(12,0),'去阁楼演出'),false);
  assert.equal(allowed('early','night_open',clock(12,0),'喜欢夜生活'),false);
  for(const id of ['innEvent','innName','boundEv']) {
    assert.equal(allowed(id,'night_open',clock(12,0),'去月楼旅馆'),true,id);
    assert.equal(allowed(id,'night_open',clock(12,0),'',['moon']),true,id);
    assert.equal(allowed(id,'night_open',clock(12,0),'去星庭馆和旧馆号',['other']),false,id);
  }
  assert.equal(allowed('shadow','night_open',clock(12,0),'环境分类夹'),false);
  assert.equal(allowed('shadow','night_open',clock(12,0),'看看灯影'),true);
});

test('本地正文选择收到模型候选时仍按同一规则逐条判断',()=>{
  const run=(mode,time,text='')=>selectMaterialFragments({data,settings:{masterEnabled:true,adultPlacesMode:mode,packages:{},groups:{}},
    storyState:time,explicitText:text,semanticEventIds:['early','late','party','ceremony'],semanticEnvironmentIds:['shadow','streets'],
    blockReason:()=>null,resolveBody:pkg=>({body:pkg.body})}).diagnostics.selected.map(f=>f.id).sort();
  assert.deepEqual(run('hidden',clock(20,0),'阁楼演出 灯影'),['ceremony','streets']);
  assert.deepEqual(run('night_open',clock(12,0),'阁楼演出'),['ceremony','early','late','streets']);
  assert.deepEqual(run('preset',clock(12,0)),['ceremony','early','late','party','shadow','streets']);
});

test('官方两篇有明确信息的稿件与可携带字段通过作品格式校验',async ()=>{
  const source=JSON.parse(await readFile(new URL('../data/materials/japan-ev-SDQ20261126.4.json',import.meta.url),'utf8'));
  const show=source.fragments.find(f=>f.id==='FB08P629K'), hotel=source.fragments.find(f=>f.id==='FXDQ9K7YH');
  assert.equal(show.adultOnly,true);
  assert.deepEqual(hotel.eventPreview.venueTypeIds,['in.adult.love-hotel']);
  assert.equal(workbenchFragmentMetadata(show).adultOnly,true);
  assert.deepEqual(workbenchFragmentMetadata(hotel).eventPreview,hotel.eventPreview);
  assert.equal(workbenchEnvironmentDirectory(categories.flag).adultOnly,true);
  const seed={categories:{e:{id:'e',layer:'EV',name:'作品活动',adultOnly:true,semanticEmission:'flatten'}},
    fragments:{p:{id:'p',title:'首篇',categoryId:'e',eventPreview:{venueTypeIds:['inn']},adultOnly:true}}};
  for (const source of ['boardMaterials','sharedMaterials']) {
    const library=boardMaterialRegistrations({isolatedBoardRuntime:true,[source]:seed},{categories:{e:{id:'e',name:'个人分类'}},fragments:{p:{id:'p',title:'个人题名'}}});
    assert.equal(library.categories.e.adultOnly,true);
    assert.equal(library.categories.e.semanticEmission,'flatten');
    assert.equal(library.fragments.p.adultOnly,true);
    assert.deepEqual(library.fragments.p.eventPreview.venueTypeIds,['inn']);
  }
  assert.deepEqual(validateComponentFile(source),{valid:true,errors:[]});
});
