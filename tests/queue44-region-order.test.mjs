import assert from 'node:assert/strict';
import test from 'node:test';
import {createGeographicDirectory} from '../src/geographic-directory.js';
import {createTextSearchSession} from '../src/text-search-session.js';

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
