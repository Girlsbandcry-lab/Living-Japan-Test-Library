import test from 'node:test';
import assert from 'node:assert/strict';
import {selectSemanticPlace} from '../src/pre-send-local-places.js';

const east = {id:'east',name:'月光书店'};
const west = {id:'west',name:'月光书店'};
const row = {segments:['港城','东岸','月光书店'],storyName:'老地方'};
const exactPath = '港城·东岸·月光书店';

test('回填小抄路径只认完整上级，激活目录召回成功时不启动全库搜索',async () => {
  const lookups = [];
  const catalog = {
    activationCandidates:async queries => {lookups.push(queries);return [west,east];},
    navigationPath:async id => [{id:'city',name:'港城'},{id:id+'-bank',name:id === 'east' ? '东岸':'西岸'},id === 'east'?east:west],
    search:async()=>assert.fail('精确目录已经命中'),
  };
  assert.deepEqual(await selectSemanticPlace('老地方',[row],{catalog}),{path:exactPath,id:'east'});
  assert.deepEqual(lookups,[[exactPath]]);
  catalog.isPlaceHidden=id=>id==='east';
  catalog.search=async()=>[];
  assert.deepEqual(await selectSemanticPlace('老地方',[row],{catalog}),{path:exactPath,id:''});
});

test('故事称呼借同轮目录的相同标准路径，不发额外查找；同一路径多个编号不选',async () => {
  const catalog={activationCandidates:async()=>assert.fail('已经带有可复用地点编号')};
  const listed = {...row,storyName:'',placeId:'east'};
  assert.deepEqual(await selectSemanticPlace('老地方',[row,listed],{catalog}),{path:exactPath,id:'east'});
  assert.equal(await selectSemanticPlace('老地方',[row,listed,{...listed,placeId:'other'}],{catalog}),null);
});

test('目录同标准路径撞名时不绑定，旧角色卡没有索引命中时保留旧路径回查',async () => {
  const catalog = {
    navigationPath:async id=>[{id:'city',name:'港城'},{id:'bank',name:'东岸'},{id,name:east.name}],
    activationCandidates:async()=>[east,west],
    search:async()=>{throw Error('有多个精确匹配时不能回退挑一个');},
  };
  assert.equal(await selectSemanticPlace(exactPath,[row],{catalog}),null);
  let searches=0;
  catalog.activationCandidates=async()=>[];
  catalog.search=async()=>{searches++;return [east];};
  assert.deepEqual(await selectSemanticPlace(exactPath,[row],{catalog}),{path:exactPath,id:'east'});
  assert.ok(searches>0);
});
