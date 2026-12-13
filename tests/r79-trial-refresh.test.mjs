import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';
import {createStoryCalendar} from '../ui/story-calendar.js';

const imports=`
  import {createBaselineEngine} from '/src/baseline.js';
  import {createBoardRuntime} from '/src/board-runtime.js';
  import {createUserStore} from '/src/storage.js';
  import {createBoardCatalog} from '/src/board-catalog.js';
  import {createSession} from '/src/session.js';
  import {createPlaceReadingIndex} from '/src/place-reading.js';`;
const fixture={'/fixture.json':JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'))};

test('实况换区撤下旧日历结果，读取中和主动选择的地点仍保留试算', async()=>{
  const diagnostic={focusPlace:{id:'A',name:'白塔'}}, second={focusPlace:{id:'B',name:'白塔'}};
  const ui={state:{selected:{id:'C',name:'港口'}},engine:{data:fixture['/fixture.json']},
    bridge:{session:{preview:async()=>({titles:['灯会']})}}};
  const cal=createStoryCalendar(ui,{},()=>{}), state={date:{year:2026,month:7,day:13}};
  const read=diag=>cal.context(state,diag).place;
  const choose=()=>cal.action({hasAttribute:()=>false,dataset:{calDay:'14'}});
  read(diagnostic); await choose();
  assert.equal(read({}).id,'A');
  assert.equal(read(structuredClone(diagnostic)).id,'A');
  assert.equal(cal.trial.date.day,14);
  assert.equal(read(second).id,'B');
  assert.equal(cal.trial,null);
  assert.equal(cal.result,null);
  assert.equal(cal.params,null);
  await cal.action({hasAttribute:k=>k==='data-cal-place-switch',dataset:{}});
  assert.equal(read(diagnostic).id,'C');
  assert.equal(cal.params.placeId,'C');
  cal.reset();
  const anonymous=region=>({focusPlace:{name:'港口',adminPath:[region,'中央区'],trialVenue:true}});
  read(anonymous('北大陆'));await choose();
  assert.equal(read(anonymous('南大陆')).adminPath[0],'南大陆');
  assert.equal(cal.trial,null);
});

async function verify() {
  const layout=new URL(location.href).searchParams.get('layout');
  const [w,h]={desktop:[1440,900],portrait:[430,850],mobile:[320,620]}[layout];
  Object.assign(frameElement.style,{width:w+'px',height:h+'px'});
  Object.assign(frameElement.dataset,{layout,warmPrepared:'true'});
  const check=(ok,why)=>{if(!ok)throw Error(why);};
  const get=s=>document.querySelector(s);
  const wait=async (fn,why)=>{
    for(let i=0;i<120;i++){
      if(fn())return;
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    throw Error(why);
  };
  const islands={id:'P0001',name:'浮岚群屿',type:'群岛'};
  const station={id:'P0002',name:'雾潮风驿',type:'驿站',parentId:islands.id};
  const town={id:'P0003',name:'青云镇',type:'城镇'};
  const board={id:'test',name:'隔离试验',calendarBase:'gregorian',groups:[],places:[islands,station,town],materials:[]};
  const data=createBoardRuntime(await fetch('/fixture.json').then(r=>r.json()),board);
  const sky={id:'sky',name:'逆流雾',layer:'TN',environmentKind:'subject',wakeMode:'auto_regional'};
  const mist={id:'mist',categoryId:sky.id,subjectId:sky.id,title:sky.name,environmentRole:'base',regionId:'@any',body:'标记七日雾'};
  data.boardMaterials={categories:{sky},fragments:{mist}};
  let saved=null;
  const store=createUserStore({mapId:board.id,transport:{read:async()=>saved,write:async value=>{saved=structuredClone(value);}}});
  await store.load();
  const engine=createBaselineEngine(data),catalog=createBoardCatalog(board,{data:engine.data});
  await catalog.prepare(store.read());
  const context={chat:[{is_user:false,mes:'2026年1月3日 12:00 青云镇'}]};
  const session=createSession({engine,store,context,prepareUserData:catalog.prepare});
  await session.start();
  await session.runtime.saveSettings({...await session.runtime.readSettings(),diagnostics:true});
  const group=await session.runtime.saveRegionGroup({name:'巡风航线',memberIds:[station.id,islands.id]});
  await session.runtime.handleGeneration('normal');
  session.runtime.expandMacro();
  await session.preview();
  const actual=session.runtime.readDiagnosticRecord('actual'),preview=session.runtime.readDiagnosticRecord('preview');
  check(actual?.prompt && preview?.prompt,'缺少对照的上轮或当前预览 '+JSON.stringify([actual?.status,actual?.packageIds,preview?.packageIds]));
  const base=session.preview,calls=[];
  let chatPlace=null;
  session.preview=async (settings,options)=>{
    if(options?.calendarContext)return {focusPlace:chatPlace,restoredStoryState:{date:{year:2026,month:1,day:3}}};
    if(options?.calendarTrial)calls.push([options.calendarTrial.includeBodies,options.calendarTrial.placeId]);
    return base(settings,options);
  };
  const state={page:'region',selected:catalog.get(station.id),selectedId:station.id};
  parent.LivingJapanBridge={baseUrl:new URL('/',location.href).href,board,state,session,store,catalog,
    interfacePreferences:{getMode:()=>'author'},get viewRevision(){return store.read().revision;},
    mountWindowDrag:()=>()=>{},subscribe:fn=>store.subscribe(()=>fn()),placeReadingIndex:createPlaceReadingIndex(data,store.read())};
  await import('./controller.js');
  const {ui}=window.LivingJapanView;
  const cal=ui.storyCalendar,pop=()=>get('[data-story-peek-popover]');
  const open=async()=>{
    get('[data-story-peek-toggle]').click();
    await wait(()=>pop() && !pop().hidden && get('[data-cal-day="7"]') && !get('.lj-calendar').inert,'日历未就绪');
  };
  const diagnose=async()=>{
    const previous=state.diagnosticUi?.calendarSnapshot;
    get('.lj-peek-foot [data-story-peek-action=diagnostic]').click();
    await wait(()=>pop().hidden && state.page==='diagnostic' && get('[data-lj-diag-record=calendar].on') &&
      state.diagnosticUi.calendarSnapshot!==previous,'未按沙盘进入诊断');
  };
  const select=async entity=>{
    const row=' [data-select="'+entity.id+'"]';
    await wait(()=>get('.lj-rg-member'+row),'组合缺少成员 '+entity.name);
    get('.lj-rg-member'+row).click();
    await wait(()=>state.regionGroupView?.selectedId===entity.id && get('.lj-rg-member.selected'+row),'组合未选中 '+entity.name);
  };
  await ui.openRegionGroups(group.id);
  await select(station);
  await select(islands);
  await open();
  check(get('[data-story-peek-place]')?.dataset.storyPeekPlace===islands.id && get('.lj-cal-forecast').textContent.includes(islands.name),'本地点没有随组合详情切换');
  get('[data-cal-day="7"]').click();
  await wait(()=>cal.result,'未完成 7 日试算');
  check(cal.params.placeId===islands.id && cal.params.text.includes(islands.name) && !cal.params.text.includes(station.name),'试算地点仍是原驿站');
  await diagnose();
  check(state.diagnosticUi.calendarSnapshot.prompt.includes(mist.body),'最初没有供稿');
  await ui.showPage('package',{fromTopNav:true});
  const unchanged=calls.length;
  await open();
  check(cal.params.placeId===islands.id && get('[data-story-peek-place]').dataset.storyPeekPlace===islands.id,'换页后试算地点漂移');
  await diagnose();
  check(calls.length===unchanged,'同版重开重复读取试算');
  const id='LJ_FRAGMENT_mist';
  const setMist=enabled=>session.runtime.saveSettings({packages:{[id]:enabled}},[{kind:'package',id}]);
  for(const enabled of [false,true]){
    await ui.showPage('package',{fromTopNav:true});
    document.body.dataset.theme=enabled?'night':'day';
    const previous=calls.length;
    await setMist(enabled);
    if(!enabled)await new Promise(resolve=>setTimeout(resolve,140));
    check(calls.length===previous,'未开日历就重跑了试算');
    await open();
    await wait(()=>cal.result && cal.result.packageIds.includes(id)===enabled,'重开没有按开关更新快览');
    check(cal.params.placeId===islands.id && cal.trial.date.day===7,'修改开关后丢失试算条件');
    await diagnose();
    if(enabled)await new Promise(resolve=>setTimeout(resolve,140));
    check(state.diagnosticUi.calendarSnapshot.prompt.includes(mist.body)===enabled,'诊断沿用了旧的试算全文');
    check(calls.length===previous+2 && !calls[previous][0] && calls[previous+1][0],'应按需各取一次清单和全文');
  }
  await setMist(false);
  await wait(()=>!state.diagnosticUi.calendarSnapshot.packageIds.includes(id),'诊断可见时未更新沙盘');
  const refreshed=calls.length;
  await open();
  await wait(()=>cal.result && !cal.result.packageIds.includes(id),'日历未接上诊断更新后的结果');
  check(calls.length===refreshed,'诊断已重算，日历重开不应重复计算');
  await diagnose();
  check(session.runtime.readDiagnosticRecord('actual',actual)===actual && session.runtime.readDiagnosticRecord('preview',preview)===preview,'沙盘覆盖上轮或当前预览');
  await ui.showPage('region');
  chatPlace=town;
  await open();
  get('[data-cal-return]').click();
  check(get('[data-story-peek-place]').dataset.storyPeekPlace===town.id && get('[data-cal-place-switch]').textContent.includes(islands.name),'聊天地点和组合候选发生混淆');
  get('[data-cal-place-switch]').click();
  await wait(()=>cal.params?.placeId===islands.id && cal.result,'手动切换未取组合地点');
  get('[data-story-peek-action=close]').click();
  await ui.regionGroups.close();
  chatPlace=null;
  await open();
  check(get('[data-story-peek-place]').dataset.storyPeekPlace===station.id && state.selectedId===station.id && !state.regionGroupView,'退出组合没有恢复地图选择');
  window.LivingJapanView.dispose();
  session.stop();
}

for(const layout of ['desktop','portrait','mobile']){
  test('组合地点、重开后的开关与同次试算诊断 · '+layout,systemBrowser,async t=>{
    assert.deepEqual(await runLayoutCheck(t,[layout],imports,verify,fixture),['ok']);
  });
}
