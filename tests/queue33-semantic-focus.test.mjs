import test from 'node:test';
import assert from 'node:assert/strict';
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

test('原句重试遵守本次开关，隐藏档和已经关闭的目录不能借用上次命中',async t=>{
  const settings={adultPlacesMode:'preset',preSendSemanticMode:'light',preSendSemanticTrigger:'always',
    subApiBindings:{fuzzyTimePlace:'st_profile:sem'}};
  const chat=[{role:'user',mes:'出发。'},{role:'assistant',mes:'<time_loc>Time：21:00</time_loc>'},{role:'user',mes:'继续。'}];
  const library={categories:{show:{id:'show',name:'春夜乐会',layer:'EV'}},fragments:{
    night:{id:'night',categoryId:'show',regionId:'@any',title:'春夜乐会',body:'正文。',adultOnly:true}}};
  const ctx={chatId:'同一晚',chat,ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}};
  let calls=0;
  const control=createPreSendFastSemanticController({getEngine:()=>({data:{materialLibrary:library}}),getContext:()=>ctx,
    customSender:()=>{calls++;return {content:'=== FAST_SEMANTIC ===\n特殊活动名: 春夜乐会\n=== END ==='};}});
  t.after(()=>control.destroy());
  const run=(requestType,changes)=>control.runPreSend({chat,userMessageConfirmed:true,requestType,settings:{...settings,...changes}});
  assert.equal((await run('normal')).status,'applied');
  assert.equal((await run('regenerate')).cached,true);
  for(const change of [{adultPlacesMode:'hidden'},{layers:{EV:false}}]){
    const answer=await run('regenerate',change);
    assert.equal(answer.status,'cache_miss');
    assert.equal(answer.augmentedChat.at(-1).ljPreSendScene.eventIds,undefined);
  }
  assert.equal(calls,1);
});
