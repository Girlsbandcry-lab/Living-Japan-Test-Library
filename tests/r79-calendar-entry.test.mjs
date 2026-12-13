import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

const imports=`
  import {createBaselineEngine} from '/src/baseline.js';
  import {createBoardRuntime} from '/src/board-runtime.js';
  import {createUserStore} from '/src/storage.js';
  import {createBoardCatalog} from '/src/board-catalog.js';
  import {createSession} from '/src/session.js';
  import {createPlaceReadingIndex} from '/src/place-reading.js';
  import {boardCalendarContext} from '/src/world-calendar.js';`;
const fixture={'/fixture.json':JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'))};

async function verify(){
  const layout=new URL(location.href).searchParams.get('layout');
  const [w,h]={desktop:[1440,900],portrait:[430,850],mobile:[320,620]}[layout];
  Object.assign(frameElement.style,{width:w+'px',height:h+'px'});
  Object.assign(frameElement.dataset,{layout,warmPrepared:'true'});
  const check=(ok,why)=>{if(!ok)throw Error(layout+' '+why);};
  const wait=async (read,why)=>{
    for(let i=0;i<120;i++){
      if(read())return;
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    throw Error(why);
  };
  const ground={id:'P0001',name:'港口',parentId:'G0001',type:'旅店'};
  const tower={id:'P0002',name:'云台',parentId:'G0001',type:'旅店'};
  const board={id:'test',name:'隔离试验',calendarBase:'gregorian',groups:[{id:'G0001',name:'东区',kind:'ward'}],places:[ground,tower],materials:[]};
  const data=createBoardRuntime(await fetch('/fixture.json').then(r=>r.json()),board);
  data.worldCalendarContext=boardCalendarContext(board);
  const engine=createBaselineEngine(data),catalog=createBoardCatalog(board,{data:engine.data});
  const store=createUserStore({mapId:board.id,transport:{read:async()=>null,write:async()=>{throw Error('不应写入个人设置');}}});
  await store.load();await catalog.prepare(store.read());
  const session=createSession({engine,store,context:{chat:[]},prepareUserData:catalog.prepare});
  const group={id:'area-group:sky',name:'云上城',scopeKind:'group',memberIds:[tower.id],
    realmOverride:{realmId:'sky',worldCalendar:{realmId:'sky',cycleMode:'months',months:[{id:'month',index:1,name:'风月',days:37,season:'风汛<Mist>'}]}}};
  const library=session.engine.data.materialLibrary;
  library.regions[group.id]=group;
  let mode='author',runs=0;
  session.preview=async (_,opts)=>{
    if(opts?.calendarContext)return {focusPlace:ground,restoredStoryState:{date:{year:2026,month:4,day:3}}};
    runs++;
    return {packageIds:[],diagnostics:{restoredStoryState:opts.calendarTrial.state}};
  };
  parent.LivingJapanBridge={baseUrl:new URL('/',location.href).href,board,state:{page:'package'},session,store,catalog,
    interfacePreferences:{getMode:()=>mode},viewRevision:1,mountWindowDrag:()=>()=>{},subscribe:()=>()=>{},
    placeReadingIndex:createPlaceReadingIndex(data,store.read())};
  await import('./controller.js');
  const {ui}=window.LivingJapanView;
  const get=s=>document.querySelector(s),pop=()=>get('[data-story-peek-popover]');
  const entry=()=>pop().querySelector('[data-story-peek-action="region-calendar"]');
  const dialog=()=>get('dialog[data-realm-editor][open]'),scope=()=>dialog()?.querySelector('[name=scope]');
  const toggle=()=>get('[data-story-peek-toggle]').click();
  const cancel=()=>dialog().querySelector('[data-realm-cancel]').click();
  for(const theme of ['day','night']){
    document.body.dataset.theme=theme;
    toggle();
    await wait(()=>entry() && !entry().disabled && get('[data-cal-view=sky]'),'作者没有历法入口或架空历');
    get('[data-cal-view=sky]').click();
    await wait(()=>get('[data-cal-day="37"]'),'没有展示所选组合的日历');
    get('[data-cal-day="37"]').click();
    await wait(()=>ui.storyCalendar.result,'未完成试算');
    const last=ui.storyCalendar.params,priorRuns=runs;
    check(last.placeId===tower.id,'试算地点不正确');
    for(const el of [entry(),entry().parentElement,pop().querySelector('.lj-peek-grid'),pop().querySelector('.lj-peek-head')])
      check(el.scrollWidth<=el.clientWidth+1,'小日历横向溢出 '+el.className);
    check(get('[data-cal-return]') && get('[data-cal-weather]') && get('[data-story-peek-action="diagnostic"]'),'丢失原有控件');
    entry().click();
    await wait(scope,'未打开历法编辑窗');
    check(scope().value===group.id,'错误选中第一个地点或板块默认 '+scope().value);
    scope().dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
    check(!pop().hidden,'操作历法时关闭了原试算');
    dialog().querySelector('[data-realm-group=edit]').click();
    const nested=()=>get('dialog[data-rg-editor][open]');
    await wait(nested,'没有复用组合编辑窗');
    check(!dialog() && getComputedStyle(pop()).visibility==='hidden','编辑时上一层还显示在画面上');
    check(nested().querySelector('[data-rg=done]').textContent.includes('返回历法'),'从历法进入却要去词条');
    check(nested().querySelector('[data-rg-name]').value===group.name,'组合编辑打开了别的组');
    nested().querySelector('[data-rg-name]').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
    nested().querySelector('[data-rg=discard]').click();
    await wait(()=>!nested(),'未关闭组合编辑窗');
    check(scope().value===group.id && !pop().hidden,'取消编辑组合后丢失原来的历法或试算');
    cancel();
    check(!pop().hidden && getComputedStyle(pop()).visibility==='visible' && ui.storyCalendar.params===last && runs===priorRuns,'取消后试算改变');
    ui.storyCalendar.trial.date={season:'风汛<mist>',precision:'season'};
    await ui.refresh();
    const date=pop().querySelector('.lj-peek-cell dd');
    check(date.textContent.includes('风汛<Mist>') && !date.querySelector('mist'),'试算日期未显示自定义季名或未转义');
    get('[data-story-peek-action=close]').click();
    await wait(()=>pop().hidden,'日历关闭未结束');
  }
  for(const demo of [true,false]){
    ui.bridge.workflowDemo=demo;mode=demo?'author':'simple';
    toggle();await wait(()=>get('[data-cal-view=sky]') && !get('.lj-cal-views').inert,'只读侧无法查看日历');
    check(!entry() && !await ui.openRegionCalendar(group.id) && !dialog(),'只读侧能编辑历法');
    get('[data-story-peek-action=close]').click();
    await wait(()=>pop().hidden,'只读日历没有关闭');
  }
  window.LivingJapanView.dispose();
}
for(const layout of ['desktop','portrait','mobile']){
  test('小日历按所选组合打开历法，保留试算和只读模式 · '+layout,systemBrowser,async t=>{
    assert.deepEqual(await runLayoutCheck(t,[layout],imports,verify,fixture),['ok']);
  });
}

test('历法内新建和编辑组合，保留多地草稿、无效输入和取消时的选择',systemBrowser,async t=>{
  const layouts=['desktop','portrait','mobile'];
  const result=await runLayoutCheck(t,layouts,"import {openRealmCalendarEditor} from './realm-calendar-editor.js';",async()=>{
    const layout=new URL(location.href).searchParams.get('layout');
    frameElement.width=({desktop:1240,portrait:430,mobile:320})[layout];frameElement.height=690;
    const check=(ok,why)=>{if(!ok)throw Error(layout+' '+why);};
    for(const theme of ['day','night']){
      const raw={isolatedBoard:true,regions:{a:{id:'a',name:'港口'},b:{id:'b',name:'塔楼'}}};
      const data={materialLibrary:raw,boardFolderRegions:{...raw.regions},isolatedBoardRuntime:true};
      let response,saved,calls=[];
      const ui={doc:document,engine:{data},bridge:{store:{read:()=>({extensionUi:{theme},materialLibrary:raw})},
        session:{runtime:{saveMaterialLibrary:async value=>{saved=value;}}}},refresh:async()=>{},
        async editRegionGroup(id){
          calls.push(id);
          if(response instanceof Error)throw response;
          if(response)raw.regions[response.id]={scopeKind:'group',...response};
          return response;
        }};
      const pending=openRealmCalendarEditor(ui,'a');
      const q=s=>document.querySelector('[data-realm-editor] '+s),field=k=>q('[name='+k+']');
      const set=(name,value)=>{field(name).value=value;field(name).dispatchEvent(new Event('change',{bubbles:true}));};
      const sheet=document.getElementById('lj-realm-calendar-style');
      if(!sheet.sheet)await new Promise(resolve=>sheet.addEventListener('load',resolve,{once:true}));
      const groupAction=async action=>{q('[data-realm-group='+action+']').click();await new Promise(resolve=>setTimeout(resolve,1));};
      check(q('[data-realm-group=new]') && q('[data-realm-group=edit]').hidden,'普通地区误显编辑组合或缺少新建');
      set('daylightProfile','sunless');set('scope','b');set('calendarMode','custom');set('monthName','霜月');
      response=null;await groupAction('new');
      check(field('scope').value==='b' && field('monthName').value==='霜月','取消新建丢草稿');
      response=Error('组合未保存');await groupAction('new');
      check(q('[role=alert]').textContent.includes('组合未保存') && field('monthName').value==='霜月','错误时丢草稿');
      set('monthDays','0');
      response={id:'area-group:test',name:'双塔',memberIds:['a','b']};await groupAction('new');
      check(field('scope').value==='b' && field('monthDays').value==='0' && q('[role=alert]').textContent.includes('正整数'),'无效月长丢失');
      check(field('scope').querySelector('option[value="area-group:test"]'),'已存组合没有加入候选');
      set('monthDays','34');set('scope',response.id);
      check(!q('[data-realm-group=edit]').hidden,'缺少编辑组合');
      set('daylightProfile','endless_day');
      set('calendarMode','custom');set('monthName','雨月');set('monthDays','0');
      response={...response,name:'单塔'+('长名'.repeat(25)),memberIds:['b']};await groupAction('edit');
      check(calls.at(-1)===response.id && field('scope').selectedOptions[0].text.includes(response.name),'编辑后仍是旧名称');
      check(field('monthDays').value==='0' && q('[role=alert]').textContent.includes('正整数'),'编辑组合丢了月长错误');
      check(q('[data-scope-effect]').textContent.includes('1 处') && field('daylightProfile').value==='endless_day','成员数没刷新或草稿丢失');
      set('monthDays','21');
      for(const el of [q('.lj-realm-scroll'),q('[data-realm-group=new]').parentElement,q('footer')])
        check(el.scrollWidth<=el.clientWidth+1,'历法窗出现横向溢出');
      response={id:'area-group:new',name:'新城',memberIds:['a']};await groupAction('new');
      check(field('scope').value===response.id && calls.at(-1)===undefined && !saved,'新建后未选中新组或提前保存了历法');
      set('scope','b');check(field('monthName').value==='霜月' && field('monthDays').value==='34','多处草稿未保留');
      q('[data-realm-save]').click();
      if(!saved && q('[data-realm-save]')?.textContent==='确认保存')q('[data-realm-save]').click();
      check(await pending && saved.regions.a.realmOverride.daylightProfile==='sunless' &&
        saved.regions.b.realmOverride.worldCalendar.months[0].days===34 &&
        saved.regions['area-group:test'].realmOverride.daylightProfile==='endless_day' &&
        saved.regions['area-group:test'].realmOverride.worldCalendar.months[0].days===21 &&
        !saved.boardRealmOverride && !saved.regions['area-group:new'].realmOverride,'保存时改变了板块默认或其他地区');
    }
  },{},{waitForFrames:true});
  assert.deepEqual(result,layouts.map(()=>'ok'));
});
