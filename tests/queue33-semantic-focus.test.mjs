import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {semanticMaterialFocus} from '../src/pre-send-material-focus.js';
import {createPreSendFastSemanticController} from '../src/cast-sub-api-runtime.js';

const east={id:'east-market',name:'东区市集',climateRegionId:'east'};
const west={id:'west-market',name:'西区市集',climateRegionId:'west'};
const data={canonicalPlaceContexts:{rows:{[west.id]:west,[east.id]:east}},materialLibrary:{regions:{east:{id:'east',name:'东区'},west:{id:'west',name:'西区'}}}};
const read=options=>semanticMaterialFocus(data,options);

test('轻语义目录按地图、当前目的地、最近确认场所、角色主场依次选地区',()=>{
  const prior={lastLocation:east.name,castState:{mainPlace:west}};
  assert.equal(read({...prior,playerText:'我们谈起西区市集。'}).region,'east');
  for(const playerText of ['我们打算明天前往西区市集。','如果抵达西区市集呢？','我走出西区市集。']){
    assert.equal(read({...prior,playerText}).region,'east');
  }
  assert.equal(read({...prior,playerText:'我在西区市集讨论东区市集。'}).region,'west');
  const move=read({...prior,playerText:'我们走到西区市集，谈起东区市集。'});
  assert.equal(move.region,'west');
  assert.deepEqual(move.explicitPlaceIds,[west.id]);
  assert.equal(read({...prior,playerText:'Location：西区市集'}).region,'west');
  assert.equal(read({...prior,playerText:west.name}).region,'west');
  assert.equal(read({...prior,mapDestination:west.name,playerText:'在讨论东区市集。'}).region,'west');
  assert.equal(read({...prior,playerText:'我们走到西区市集。',mapPlaceId:east.id}).region,'east');
  assert.equal(read({castState:{mainPlace:west}}).region,'west');
  assert.deepEqual(read({castState:{mainPlace:west}}).explicitPlaceIds,[]);
  assert.equal(read({castState:{hasMainStage:false,mainPlace:west}}).region,null);
});

test('尚未载入本机地点索引时复用同次请求查到的地点，附近候选不改变落点',()=>{
  const cold={materialLibrary:data.materialLibrary};
  const catalog={get:id=>id===east.id?east:undefined};
  assert.equal(semanticMaterialFocus(cold,{mapPlaceId:east.id,catalog}).region,'east');
  const options={seeds:{previous:[west],current:[east]},lastLocation:west.name,playerText:'等人。'};
  assert.equal(semanticMaterialFocus(cold,options).region,'west');
  assert.equal(semanticMaterialFocus(cold,{...options,playerText:'我们走到东区市集。'}).region,'east');
});

test('首次和再次到达东京永夜地区，地图选点与文字转场均使用当地月表和隔离后的活动',async t=>{
  const source=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const place={id:'test-gate',name:'第三闸门',prefectureCode:'13',kind:'poi',climateRegionId:'metro',nameSurfaceVersion:1};
  const calendar={realmId:'abyss',months:[{id:'frost',name:'霜之月',index:1,days:23}]};
  const regions={metro:{id:'metro',realmOverride:{realmId:'abyss',worldCalendar:calendar,daylightProfile:'sunless',isolateParentUniversal:true}}};
  const categories={c:{id:'c',name:'各地习俗',layer:'EV'}};
  const fragments=Object.fromEntries([['local','地底鸣钟','metro','abyss'],['other','表界放鸽','@any','gregorian']]
    .map(([id,title,regionId,realmId])=>[id,{id,title,regionId,realmId,categoryId:'c',body:'测试原文'}]));
  for (const prepared of [false,true]) for (const mapPick of [false,true]) await t.test(
    (prepared?'已展开地点':'首次到访')+'／'+(mapPick?'地图选点':'文字转场'),async()=>{
    const src=prepared?{...source,canonicalPlaceContexts:{rows:{[place.id]:place}}}:source;
    const engine=createBaselineEngine(src,{materialLibrary:{regions,categories,fragments}});
    const settings=engine.normalizeSettings({preSendSemanticMode:'light',preSendSemanticTrigger:'always',subApiBindings:{fuzzyTimePlace:'st_profile:sem'}});
    const ctx={chatId:'test-gate',ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}};
    const searches=[];
    const catalog={get:id=>id===place.id?place:null,activationCandidates:async ([text])=>{
      searches.push(text);return text.includes(place.name)?[place]:[];
    }};
    let sent='';
    const controller=createPreSendFastSemanticController({document:null,getContext:()=>ctx,getEngine:()=>engine,getCatalog:()=>catalog,
      readMapAppend:()=>mapPick?[{id:place.id,text:place.name}]:[],customSender:args=>{
        sent=args.messages.map(m=>m.content).join('\n');return {content:'=== FAST_SEMANTIC ===\n活动: 地底鸣钟\n=== END ==='};
      }});
    try {
      const chat=[{is_user:false,mes:'开场。'},{is_user:true,mes:'出发。'},{is_user:false,mes:'<time_loc>Location：旧地点\nTime：6月9日 19:00</time_loc>'},
        {is_user:true,mes:mapPick?'抵达。'+place.name:'我们走到'+place.name+'。'}];
      const reply=await controller.runPreSend({chat,userMessageConfirmed:true,settings});
      const hint=reply.augmentedChat.at(-1).ljPreSendScene;
      assert.equal(hint.realm.realmId,'abyss');
      assert.match(sent,/霜之月\(23天\)/u);assert.match(sent,/地底鸣钟/u);assert.doesNotMatch(sent,/表界放鸽/u);
      assert.deepEqual(hint.eventIds,['local']);
      assert.equal(new Set(searches).size,searches.length);
    } finally {controller.destroy();}
  });
});

test('原句重试遵守本次开关，隐藏档和已经关闭的目录不能借用上次命中',async t=>{
  const settings={adultPlacesMode:'preset',preSendSemanticMode:'light',preSendSemanticTrigger:'always',
    subApiBindings:{fuzzyTimePlace:'st_profile:sem'}};
  const chat=[{role:'user',mes:'出发。'},{role:'assistant',mes:'<time_loc>Time：21:00</time_loc>'},{role:'user',mes:'好的。'}];
  const library={categories:{show:{id:'show',name:'春夜乐会',layer:'EV'}},fragments:{
    night:{id:'night',categoryId:'show',regionId:'@any',title:'春夜乐会',body:'正文。',adultOnly:true}}};
  const ctx={chatId:'同一晚',chat,ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}};
  let calls=0;
  const control=createPreSendFastSemanticController({getEngine:()=>({data:{materialLibrary:library}}),getContext:()=>ctx,
    customSender:()=>{calls++;return {content:'=== FAST_SEMANTIC ===\n特殊活动名: 春夜乐会\n=== END ==='};}});
  t.after(()=>control.destroy());
  const run=(requestType,changes)=>control.runPreSend({chat,userMessageConfirmed:true,requestType,settings:{...settings,...changes}});
  const quiet=run('normal',{preSendSemanticTrigger:'smart'});
  assert.equal(control.isRunning(),false);
  assert.equal((await quiet).status,'no_trigger');
  assert.equal((await run('normal')).status,'applied');
  const cached=run('regenerate');
  assert.equal(control.isRunning(),false);
  assert.equal((await cached).cached,true);
  for(const change of [{adultPlacesMode:'hidden'},{layers:{EV:false}}]){
    const answer=await run('regenerate',change);
    assert.equal(answer.status,'cache_miss');
    assert.equal(answer.augmentedChat.at(-1).ljPreSendScene.eventIds,undefined);
  }
  assert.equal(calls,1);
});
