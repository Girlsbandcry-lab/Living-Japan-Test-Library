import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createBaselineEngine } from '../src/baseline.js';
import { createCanonicalContextPreparer } from '../src/place-identities.js';
import { selectSemanticPlace } from '../src/pre-send-local-places.js';
import { createPreSendFastSemanticController } from '../src/cast-sub-api-runtime.js';

const template = JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url)));
const prefecture = (id,name) => ({id,name,kind:'prefecture'});
const nodes = [
  prefecture('01001','东京都'), {id:'01002',name:'中央区',kind:'special_ward',parentId:'01001'},
  prefecture('02001','京都府'), {id:'02002',name:'京都市',kind:'city',parentId:'02001'},
  {id:'02003',name:'下京区',kind:'ward',parentId:'02002'},
  prefecture('03001','大阪府'), {id:'03002',name:'大阪市',kind:'city',parentId:'03001'},
  {id:'03003',name:'浪速区',kind:'ward',parentId:'03002'},
];
const place = (id,name,adminNodeId,extra={}) => ({id,name,adminNodeId,nameSurfaceVersion:1,kind:'poi',...extra});
const stock = [
  place('11001','鸭川','02003'), place('11002','银座一带','01002',{kind:'life_area',livingAreaRole:'small'}),
  place('11003','日本桥','01002'), place('11004','日本桥','03003'), place('11005','渡船码头','02003',{
    dateConditionalTriggers:[{triggers:['迎春渡口'],startDate:'2024-02-01',endDate:'2024-03-31'}]}),
];
const history = [
  {is_user:false,mes:'选择开场。'}, {is_user:true,mes:'散步。'},
  {is_user:false,mes:'<time_loc>Time：2024年1月20日 15:00\nLocation：大阪府·大阪市·浪速区·日本桥\nWeather：晴</time_loc>走出车站。'},
];

async function fixture(places=stock,hidden=[]) {
  const map = new Map(places.map(row=>[row.id,row]));
  const data = {...structuredClone(template),adminNodes:nodes};
  const catalog = {get:id=>map.get(id),resolve:async id=>map.get(id),isPlaceHidden:id=>hidden.includes(id),
    activationCandidates:async()=>places.filter(row=>!hidden.includes(row.id))};
  const prepare = await createCanonicalContextPreparer({data,catalog,index:{runtimeSource:{kind:'overture'},canonicalPlaces:{},adminNodes:nodes}});
  const engine = createBaselineEngine(data), settings = engine.normalizeSettings({});
  const options = {catalog,engine,settings,history,prepareRequest:prepare.prepareRequest};
  return {options,select:(answer,rows=[],extra={})=>selectSemanticPlace(answer,rows,{...options,...extra})};
}

test('局部树外的名所、生活带词干、外地同名地点通过本地行政与地点校验', async () => {
  const {select} = await fixture();
  assert.deepEqual(await select('京都府·京都市·鸭川'),{id:'11001',path:'京都府·京都市·下京区·鸭川'});
  assert.deepEqual(await select('东京都·中央区·银座'),{id:'11002',path:'东京都·中央区·银座一带'});
  assert.deepEqual(await select('东京都·中央区·日本桥'),{id:'11003',path:'东京都·中央区·日本桥'});
  for (const value of ['日本桥','京都府·大阪市·日本桥','京都府·京都市·不存在渡口','大阪府·浪速区·新桥']) {
    assert.equal(await select(value),null,value);
  }
  const hidden = await fixture(stock,['11001']);
  assert.equal(await hidden.select('京都府·京都市·鸭川'),null);
});

test('跳过用户输入时仍可核实模型给出的树外目的地', async () => {
  const {options,select}=await fixture();
  const settings={...options.settings,skipUserLocationInput:true};
  assert.deepEqual(await select('京都府·京都市·鸭川',[],{settings}),{id:'11001',path:'京都府·京都市·下京区·鸭川'});
});

test('树外只认当轮有效的日期别称，缺日期时沿用前文真实日期', async () => {
  const {select} = await fixture();
  const query = '京都府·京都市·下京区·迎春渡口';
  assert.equal(await select(query),null);
  assert.deepEqual(await select(query,[],{sceneTime:'2024年2月2日 12:00'}),
    {id:'11005',path:'京都府·京都市·下京区·渡船码头'});
  assert.equal(await select(query,[],{sceneTime:'2025年2月2日 12:00'}),null);
  const february = history.map(floor=>({...floor,mes:floor.mes.replace('1月20日','2月20日')}));
  assert.equal((await select(query,[],{history:february}))?.id,'11005');
});

test('未建档地点只有玩家明确写出且所有上级可核对时才落在已登记的父地区', async () => {
  const {select} = await fixture(stock.filter(row=>row.id!=='11001'));
  const evidence = {userText:'到鸭川散步。'}, answer = '京都府·京都市·鸭川';
  const expected={id:'02002',verifiedParentPath:'京都府·京都市',path:answer,parentFallback:true};
  assert.deepEqual(await select(answer,[],evidence),expected);
  assert.equal(await select(answer,[],{userText:'到上次说过的河边走走。'}),null);
  assert.equal(await select('大阪府·京都市·鸭川',[],evidence),null);
  assert.equal(await select('京都府·京都市·失落山庄·鸭川',[],evidence),null);
  const district = await fixture(stock,['02002']);
  assert.equal(await district.select('京都府·京都市·新叶渡口',[],{userText:'去新叶渡口。'}),null);
  assert.deepEqual(await select('东京都·中央区·银座·流星宅',[],{userText:'住进流星宅。'}),
    {id:'11002',verifiedParentPath:'东京都·中央区·银座一带',path:'东京都·中央区·银座一带·流星宅',parentFallback:true});
});

test('作者已提权的真实同名点优先；名称不同的场馆不能靠上级或旧楼命中', async () => {
  const stage = place('11009','日本桥','02003',{fictionalStageBoost:true});
  const {select} = await fixture([...stock,stage]);
  const address = '东京都·中央区·日本桥', chosen = {id:stage.id,path:'京都府·京都市·下京区·日本桥'};
  assert.deepEqual(await select(address),chosen);
  const shown = [{placeId:stage.id,segments:chosen.path.split('·'),fictionalStageBoost:true},
    {placeId:'11003',segments:address.split('·')}];
  assert.deepEqual(await select(address,shown),chosen);
  assert.equal(await select(address+'·失落塔',shown),null);
  const oldOnly = {prepareRequest:async()=>({directPlaceIds:[stage.id],focusPlace:stage,
    placeMatchDiagnostics:{matches:[{id:stage.id,trigger:'日本桥',source:{source:'assistant_history'}}]}})};
  assert.equal(await select(address,[],oldOnly),null);
});

test('真实发前入口把树外标准地点回填本次生成，聊天原文保持原样', async () => {
  const {options} = await fixture(), ctx = {chatId:'city-test',
    ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}};
  const control = createPreSendFastSemanticController({getContext:()=>ctx,document:null,getCatalog:()=>options.catalog,
    getPrepareRequest:()=>options.prepareRequest,customSender:({messages})=>{
      assert.ok(!messages.some(msg=>msg.content.includes('下京区·鸭川')),'目的地未作为已知候选展示');
      return {content:'=== FAST_SEMANTIC ===\n地点路径: 京都府·京都市·鸭川\n=== END ==='};
    }});
  try {
    const input='去上次说的河边走走。', chat=[...history,{is_user:true,mes:input}];
    const result=await control.runPreSend({chat,userMessageConfirmed:true,engine:options.engine,
      originalInput:input,settings:{...options.settings,preSendSemanticMode:'light',preSendSemanticTrigger:'always',subApiBindings:{fuzzyTimePlace:'st_profile:sem'}}});
    assert.equal(result.resolvedPlaceId,'11001');
    assert.match(result.augmentedChat.at(-1).mes,/Location：京都府·京都市·下京区·鸭川/);
    assert.equal(chat.at(-1).mes,input);
  } finally { control.destroy(); }
});
