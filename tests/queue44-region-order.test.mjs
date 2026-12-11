import assert from 'node:assert/strict';
import test from 'node:test';
import {createGeographicDirectory} from '../src/geographic-directory.js';
import {createTextSearchSession} from '../src/text-search-session.js';
import {playerAdultVisibility} from '../src/player-adult-visibility.js';

const root = 'navigation:root';
const ids = result => result.items.map(row => row.id);

test('地区目录在已知树上比较子树热度，收藏置顶、结构优先、可切音序且排序不读分片', async () => {
  const branches = ['A', 'B', 'C'].map(id => ({id,name:id,isAdministrative:true,parentId:root}));
  const direct = {A:['a'], B:['b'], C:Array.from({length:51}, (_,i) => 'c'+i)};
  let reads = 0;
  const directory = createGeographicDirectory({
    index:{runtimeSource:{kind:'overture'},canonicalPlaces:{geographicIndex:{parts:[
      {path:'unread',adminNodeIds:['A','B','C'],adminCounts:{A:1,B:1,C:51},adminDirectIds:direct},
    ]}}},
    supplements:()=>[...branches,{id:'loose',name:'0',parents:[root]},{id:'A-2',name:'部',parents:['A'],isAdministrative:true}],
    read:async()=>{ reads++; return {nodes:[]}; },
  });
  const ranking = {regionOrder:'heat', rankContext:{bodies:['b'], favorites:['a']},favoriteIds:['a']};
  assert.deepEqual(ids(await directory.page(root,ranking)), ['A','B','C','loose']); // 121, 51, 51; B precedes C.
  assert.deepEqual(ids(await directory.page(root,{...ranking,favoriteIds:['loose','B','a']})), ['B','loose','A','C']);
  const noStars = {...ranking, rankContext:{bodies:[],favorites:[]},favoriteIds:[]};
  assert.deepEqual(ids(await directory.page(root,noStars)), ['C','A','B','loose']);
  assert.deepEqual(ids(await directory.page(root,{...noStars,regionOrder:'name'})), ['A','B','C','loose']);
  assert.equal(reads,0);
});

test('未展开行政区按分片已登记的全部场所计数，包括尚未展开的设施楼层', async () => {
  const parts = [{id:'A',count:120}, {id:'B',count:40}].map(({id,count})=>({
    path:id,adminNodeIds:[id],count,adminCounts:{[id]:1},adminDirectIds:{[id]:[id+'站']},
  }));
  const directory = createGeographicDirectory({index:{runtimeSource:{kind:'overture'},canonicalPlaces:{geographicIndex:{parts}}},
    read:async()=>{throw Error('排序不能读取分片');},
    supplements:()=>[{id:'A',name:'乙',isAdministrative:true,parents:[root]}, {id:'B',name:'甲',isAdministrative:true,parents:[root]}],
  });
  assert.deepEqual(ids(await directory.page(root,{regionOrder:'heat'})), ['A','B']);
});

test('仅一句话和地区包先筛全部项目再分页，第 681 项仍可定位在正确的筛后页',async () => {
  const rows = Array.from({length:720},(_,i)=>({
    id:'p'+i,name:'店'+String(i).padStart(4,'0'),parents:[root],regionCode:i%2 ? '14' : '13',hasSummary:i >= 480,
  }));
  const directory = createGeographicDirectory({index:{},supplements:()=>rows,read:async()=>({nodes:[]})});
  const filter = {regionOrder:'heat',regionFilter:{oneLiner:true,packCodes:['13']},rankContext:{bodies:['p680']}};
  const expected = rows.filter(row=>row.hasSummary && row.regionCode==='13' && row.id!=='p680');
  const result = await directory.page(root,{...filter,offset:96,limit:48});
  assert.equal(result.total,119);
  assert.deepEqual(ids(result),expected.slice(96).map(row=>row.id));
  const location = await directory.locate('p682',{...filter,pageSize:48});
  assert.equal(location.offset,96);
  assert.equal((await directory.locate('p680',filter)).status,'filtered');
});

test('搜索在产生预览和完整分页前应用一句话与地区包条件，清除后恢复原排序', async () => {
  const places = Array.from({length:600},(_,i)=>({id:'p'+i,name:'铺'+i,hasSummary:i>=550,regionCode:i%2 ? '13':'14'}));
  let resolve;
  const session = createTextSearchSession({scan:async (_,opts)=>{
    opts.onBatch(places.slice(0,560),{phase:'exact-preview'}); opts.onBatch(places,{phase:'remainder'}); return {scanned:600};
  },onUpdate:event=>{
    if (event.type==='first') assert.ok(event.result.items.every(row => row.hasSummary && row.regionCode==='13'));
    if (event.type==='complete') resolve(event.result);
  }});
  const complete = new Promise(done => {resolve=done;});
  session.start('铺',{regionFilter:{oneLiner:true,packCodes:['13']},rankContext:{bodies:['p599']},pageSize:5});
  const result = await complete;
  assert.equal(result.total,24);
  assert.equal(session.page(result.queryId,{page:4,pageSize:5}).items.length,4);
  session.clear();
});

test('地区浏览与本页搜索按玩家三档和故事时刻分页，作者能查看全部分类', async () => {
  const custom = 'custom:fixture';
  const categories = {
    'in.adult': {id:'in.adult', layer:'IN', name:'甲类'},
    [custom]: {id:custom, layer:'IN', name:'乙类', parentId:'in.adult'},
  };
  const places = [
    {id:'a', name:'样本甲', typeId:'in.adult'},
    {id:'b', name:'样本乙', peer:{materialTypeId:custom}},
    {id:'c', name:'样本丙', typeId:'in.food'},
  ].map(row => ({...row, parents:[root]}));
  const directory = createGeographicDirectory({index:{}, supplements:()=>places, read:async()=>({nodes:[]})});
  let collect;
  const session = createTextSearchSession({scan:async (_,options)=>{
    options.onBatch(places,{phase:'exact-preview'});
    options.onBatch(places,{phase:'remainder'});
    return {scanned:places.length};
  }, onUpdate:event => collect(event)});
  for (const [mode, hour, minute, role, expected] of [
    ['hidden',22,0,'simple',1], ['night_open',17,59,'simple',1], ['night_open',18,0,'simple',3],
    ['night_open',4,59,'simple',3], ['night_open',5,1,'simple',1], ['preset',12,0,'simple',3],
    ['hidden',12,0,'author',3],
  ]) {
    const regionFilter = playerAdultVisibility({engine:{data:{materialLibrary:{categories}}},
      bridge:{store:{read:()=>({extensionUi:{interfaceMode:role},livingJapanSettings:{adultPlacesMode:mode}})},
        session:{runtime:{directoryStoryState:()=>({clockEndpoint:{hour,minute,minutes:hour*60+minute}})}}}}).regionFilter;
    const result = await directory.page(root,{regionFilter,regionOrder:'name',limit:1});
    assert.equal(result.total,expected);
    assert.equal((await directory.locate('b',{regionFilter})).status,expected===1?'filtered':'found');
    const first = [], complete = new Promise((done,reject) => {collect=event=>{
      if (event.type==='complete') done(event.result);
      if (event.type==='first') first.push(...ids(event.result));
      if (event.type==='error') reject(new Error(event.result.message));
    };});
    session.start('样本',{regionFilter,pageSize:1});
    const search = await complete;
    assert.equal(search.total,expected);
    const found = Array.from({length:search.pages},(_,page)=>ids(session.page(search.queryId,{page,pageSize:1}))[0]).sort();
    assert.deepEqual(found,expected===1?['c']:['a','b','c']);
    if (expected===1) assert.ok(first.every(id=>id==='c'));
  }
  session.clear();
});
