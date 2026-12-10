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

test('已登记的岗位可在父楼或行政区内定点读取储备店，不会命中外县同名店或隐藏的旧结果', async () => {
  const nodes = [
    {id:'01001',name:'东京都',kind:'prefecture'}, {id:'01002',name:'港区',kind:'special_ward',parentId:'01001'},
    {id:'02001',name:'大阪府',kind:'prefecture'}, {id:'02002',name:'港区',kind:'ward',parentId:'02001'},
  ];
  const office = {id:'11001',name:'麻布大厦',kind:'facility',adminNodeId:'01002'};
  const otherOffice = {...office,id:'11002',adminNodeId:'02002'};
  const shop = {id:'11003',name:'罗森 麻布十番店',originalName:'记录里的旧门牌',kind:'poi',parentId:office.id,adminNodeId:'01002'};
  const otherShop = {...shop,id:'11004',parentId:otherOffice.id,adminNodeId:'02002'};
  const flatShop = {...shop,id:'11005',parentId:null};
  const refs = new Map([office,otherOffice,shop,otherShop,flatShop].map(row=>[row.id,row]));
  const scopes = [], hidden = new Set();
  let result=shop;
  const catalog={activationCandidates:async()=>[otherOffice,office],isPlaceHidden:id=>hidden.has(id),
    resolve:async id=>refs.get(id), resolveReserveInScope:async(term,scope)=>{scopes.push([term,scope]);return result;},
    search:async()=>assert.fail('已知储备表的岗位不做全国搜索')};
  const pick = path => selectSemanticPlace('她打工的店',[{segments:path.split('·'),storyName:'她打工的店'}],
    {catalog,engine:{data:{adminNodes:nodes}}});
  const path='东京都·港区·麻布大厦·罗森 麻布十番店';
  assert.deepEqual(await pick(path),{path,id:shop.id});
  assert.deepEqual(scopes.at(-1),[shop.name,{parentId:office.id,adminNodeId:'01002'}]);
  result=otherShop;
  assert.deepEqual(await pick(path),{path,id:''});
  result=shop; hidden.add(shop.id);
  assert.deepEqual(await pick(path),{path,id:''});
  assert.deepEqual(await pick(path.replace(shop.name,shop.originalName)),{path:path.replace(shop.name,shop.originalName),id:''});
  hidden.clear();result=flatShop;
  const direct='东京都·港区·罗森 麻布十番店';
  assert.deepEqual(await pick(direct),{path:direct,id:flatShop.id});
  assert.deepEqual(scopes.at(-1),[shop.name,{adminNodeId:'01002'}]);
});
