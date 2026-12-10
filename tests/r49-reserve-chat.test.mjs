import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBaselineEngine } from '../src/baseline.js';
import { createCanonicalContextPreparer } from '../src/place-identities.js';
import { rememberReserveAppend, readMapAppend } from '../src/reserve-chat.js';
import { buildLocationComment, explicitSceneDirections } from '../src/traffic-comment.js';
import { createRegionalPlaceStore } from '../src/regional-place-store.js';

const empty = JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
const district = {id:'00004',name:'台东区',kind:'special_ward',regionCode:'13'};
const elsewhere = {id:'00008',name:'大田区',kind:'special_ward',regionCode:'13'};
const parent = {id:'00005',name:'银光商场',searchAliases:['银光广场'],nameSurfaceVersion:1,kind:'facility',regionCode:'13',adminNodeId:district.id};
const shop = {id:'00006',name:'铃木咖啡',searchAliases:['铃木茶室'],originalName:'档案里的旧字',kind:'poi',
  nameSurfaceVersion:1,regionCode:'13',adminNodeId:district.id,related:[{id:parent.id,kind:'within'}]};

test('普通地图点选绑定这一聊天和原楼，发前删去地点或更换聊天时失效',()=>{
  const map={}, host={chatId:'A',chat:[{is_user:false,mes:'在路上。'}]};
  const first='台东区·银光商场', second='台东区·银光商场·铃木咖啡';
  rememberReserveAppend(map,parent,first,()=>host);
  rememberReserveAppend(map,shop,second,()=>host);
  const read = text => readMapAppend(map,[...host.chat,{is_user:true,mes:text}],1).map(({id,text})=>({id,text}));
  assert.deepEqual(read('我们去'+first+'，再去'+second),[{id:parent.id,text:first},{id:shop.id,text:second}]);
  assert.deepEqual(read('我们改去'+first),[{id:parent.id,text:first}]);
  assert.deepEqual(read('我们改去'+second),[{id:shop.id,text:second}]);
  assert.deepEqual(read('我们改去别处'),[]);
  assert.deepEqual(readMapAppend(map,[...host.chat,{role:'tool',content:second}],1),[]);
  assert.deepEqual(readMapAppend(map,[...host.chat,{is_user:false,mes:'过了一天。'},{is_user:true,mes:second}],2),[]);
  host.chatId='B';
  assert.deepEqual(read(second),[]);
});

test('同楼的交通注释与地图追加按实际位置保留，注释中的同名起点不冒充手点地点',()=>{
  const label='银光商场', direct=buildLocationComment(label);
  const route='<!--traffic info：从 银光商场 步行，至 台东书店（目的地） -->';
  const focus=text=>explicitSceneDirections(text,text,[{id:parent.id,text:label,start:text.lastIndexOf(label)}]);
  assert.deepEqual(focus(route+' 再到'+label),{comments:[route,direct],mapPlaceId:parent.id});
  const text=label+' '+route;
  assert.deepEqual(explicitSceneDirections(text,text,[{id:parent.id,text:label,start:0}]),
    {comments:[direct,route],mapPlaceId:undefined});
  assert.deepEqual(focus(route),{comments:[route],mapPlaceId:undefined});
  assert.deepEqual(explicitSceneDirections('照旧','照旧 '+route,[]),{comments:[route],mapPlaceId:undefined});
});

async function setup() {
  const data = structuredClone(empty);
  const index = {canonicalPlaces:{nameSurfaceVersion:1},adminNodes:[district,elsewhere],runtimeSource:{kind:'overture'}};
  data.adminNodes = index.adminNodes;
  let installed = true, duplicate = false;
  function makeStore() {
    const spec = {placeTables:installed ? [{path:'shops',districtCode:'east',adminNodeIds:[district.id],reserve:true}] : [],
      placeLocatorPaths:['numbers']};
    const payloads = {numbers:{districts:['east'],spans:[[5,5,0,0],[6,7,0,1]]},
      shops:{rows:duplicate ? [shop,{...shop,id:'00007'}] : [shop]}};
    return createRegionalPlaceStore({spec,read:async key=>payloads[key],project:()=>null});
  }
  let store = makeStore();
  const calls = [];
  const catalog = {activationCandidates:async()=>[parent], reserveStatus:id=>store.reserveStatus(id),
    resolve:async id=>id===shop.id ? shop : parent,
    resolveReserveInScope:async (name,scope)=>{
      calls.push({name,...scope});
      return store.resolveReserveInScope(name,scope);
    }};
  const prepare = await createCanonicalContextPreparer({data,catalog,index});
  const engine = createBaselineEngine(data), settings = engine.normalizeSettings({historyDepth:4});
  const run = async (latest,history=[],matchOnly=true)=>prepare.prepareRequest([...history,{is_user:true,mes:latest}],settings,{engine,matchOnly});
  return {run,calls,catalog,install:value=>{installed=value;store=makeStore();},duplicates:value=>{duplicate=value;store=makeStore();}};
}

test('自由对白不读储备；地点栏仅在确定辖区或父地点内查唯一现名、登记别名',async()=>{
  const {run,calls,install,duplicates} = await setup();
  assert.deepEqual((await run('到了台东区，我们去铃木咖啡吧。')).directPlaceIds,[]);
  assert.equal(calls.length,0);
  assert.deepEqual((await run('地点：铃木咖啡')).directPlaceIds,[]);
  assert.equal(calls.length,0);
  assert.deepEqual((await run('地点：台东区·铃木咖啡')).directPlaceIds,[shop.id]);
  assert.ok(calls.some(call=>call.name===shop.name && call.adminNodeId===district.id));
  assert.deepEqual((await run('目的地：银光商场 / 铃木茶室')).directPlaceIds,[shop.id]);
  assert.ok(calls.some(call=>call.name==='铃木茶室' && call.parentId===parent.id));
  const full = await run('目的地：银光广场 / 铃木茶室',[],false);
  assert.deepEqual(full.directPlaceIds,[shop.id]);
  assert.ok(full.livingExpansion.materialContexts.some(item=>item.entity.id===parent.id));
  assert.ok(!(await run('目的地：大田区 银光广场 / 铃木茶室')).directPlaceIds.includes(shop.id));
  assert.deepEqual((await run('地点：台东区·银光商场\n目的地：铃木茶室')).directPlaceIds,[shop.id]);
  const lastScene = [{is_user:false,mes:'<time_loc>地点：台东区·银光商场</time_loc>'}];
  assert.deepEqual((await run('地点：铃木咖啡',lastScene)).directPlaceIds,[shop.id]);
  const oldShop = [{is_user:false,mes:'<time_loc>地点：台东区·铃木咖啡</time_loc>'}];
  assert.ok(!(await run('目的地：大田区',oldShop)).directPlaceIds.includes(shop.id));
  assert.deepEqual((await run('地点：台东区·档案里的旧字')).directPlaceIds,[]);
  duplicates(true);
  assert.deepEqual((await run('地点：台东区·铃木咖啡')).directPlaceIds,[]);
  duplicates(false);
  install(false);
  assert.deepEqual((await run('地点：台东区·铃木咖啡')).directPlaceIds,[]);
});

test('手动追加只识别本聊天该条输入中的选点；删去名称和新一条裸对白均不借用选点',async()=>{
  const {run,catalog} = await setup();
  const host = {chat:[],chatId:'A'};
  rememberReserveAppend(catalog,shop,shop.name,()=>host);
  assert.deepEqual((await run('我们走到铃木咖啡。')).directPlaceIds,[shop.id]);
  assert.deepEqual((await run('大田区·铃木咖啡')).directPlaceIds,[]);
  assert.deepEqual((await run('我们回家。')).directPlaceIds,[]);
  assert.deepEqual((await run('铃木咖啡',[{is_user:true,mes:'已经回家了。'}])).directPlaceIds,[]);
  host.chatId='B';
  assert.deepEqual((await run('我们走到铃木咖啡。')).directPlaceIds,[]);
});
