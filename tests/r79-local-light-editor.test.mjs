import test from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';
import {calendarChangeImpact,prepareCalendarChange} from '../src/calendar-impact.js';
import {resolveWorldCalendar} from '../src/world-calendar.js';
import {daylightFor} from '../src/realm-daylight.js';
import {suggestedScene} from '../ui/material-trial-conditions.js';
import {diagnosticDateLabel} from '../ui/diagnostic-sources.js';
import {readFile} from 'node:fs/promises';
import {createBoardRuntime} from '../src/board-runtime.js';
import {createBaselineEngine} from '../src/baseline.js';
import {createUserStore} from '../src/storage.js';
import {createSession} from '../src/session.js';
import {createBoardCatalog} from '../src/board-catalog.js';

const wet={realmId:'water',worldCalendar:{cycleMode:'months',months:[
  {index:1,id:'one',name:'潮月',days:23,season:'雨季'},{index:2,id:'two',name:'沙月',days:31,season:'旱季'}]}};
const local={seasons:['雨季'],profile:'sunless'};
const permanent={monthIds:['one'],profile:'endless_day'};
const at=(realm,date)=>daylightFor({...realm,date}).profile;

test('只改日照不补写资料，换历只保留受影响的直指门店和跨区组合的原历法',async t=>{
  const board={id:'test-light',name:'两岸',activationRule:'folder',groups:[],places:[
    {id:'G0001',name:'北岸',typeId:'board-admin:country'},{id:'G0002',name:'东岸',typeId:'board-admin:country'},
    {id:'P0001',name:'青雾亭',parentId:'G0001',type:'茶屋'},{id:'P0002',name:'青雾亭',parentId:'G0002',type:'茶屋'}]};
  const data=createBoardRuntime(JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url))),board);
  let disk=null;
  const store=createUserStore({mapId:board.id,transport:{read:async()=>structuredClone(disk),write:async state=>{disk=structuredClone(state);}}});
  await store.load();
  const catalog=createBoardCatalog(board,{data});
  await catalog.prepare(store.read());
  const session=createSession({store,engine:createBaselineEngine(data),prepareUserData:catalog.prepare});
  t.after(()=>session.stop());
  const raw={regions:{},categories:{},fragments:{}};
  for(const [id,memberIds] of Object.entries({north:['P0001'],east:['P0002'],both:['P0001','P0002']})){
    raw.regions[id]={id,scopeKind:id==='both'?'group':'direct',name:id,memberIds};
    raw.categories[id]={id,layer:id==='both'?'EV':'TN',name:id};
    raw.fragments[id]={id,regionId:id,title:id,categoryId:id,conditions:{},subjectConditions:{weekdays:[6,0]}};
  }
  const save=value=>session.runtime.saveMaterialLibrary(value);
  await save(raw);
  const next=structuredClone(store.read().materialLibrary);
  next.regions.G0001={id:'G0001',realmOverride:{daylightRules:[{monthIds:['7'],profile:'sunless'}]}};
  await save(next);
  const read=()=>store.read().materialLibrary;
  assert.deepEqual(read().fragments,raw.fragments);
  next.regions.G0001.realmOverride={realmId:'star',worldCalendar:{cycleMode:'seasonal',seasonNames:['雾季','雨季']}};
  await save(next);
  assert.equal(resolveWorldCalendar(session.engine.data,'P0001').realmId,'star');
  assert.equal(resolveWorldCalendar(session.engine.data,'P0002').realmId,'gregorian');
  assert.deepEqual(read().fragments.east,raw.fragments.east);
  assert.equal(read().fragments.north.realmId,'gregorian');
  assert.equal(read().fragments.both.realmId,'gregorian');
  const reset=structuredClone(read());
  delete reset.regions.G0001;
  await save(reset);
  assert.deepEqual(read().fragments.east,raw.fragments.east);
  assert.equal(read().fragments.north.realmId,'gregorian');
});

test('尚未加载地点包也按原目录的组合保留十三月稿，不把继承改成指定地区',()=>{
  const spec={realmId:'stars',cycleMode:'months',months:Array.from({length:13},(_,i)=>({
    id:'m'+i,name:'第'+(i+1)+'月',index:i+1,days:30}))};
  const raw={regions:{metro:{id:'metro',realmOverride:{realmId:'stars',worldCalendar:spec}}},
    categories:{sky:{id:'sky',layer:'TN'}},
    fragments:{last:{id:'last',title:'第十三月',categoryId:'sky',regionId:'@any',inheritRegion:true,conditions:{months:[13]}}}};
  const data={materialLibrary:structuredClone(raw)};
  data.materialLibrary.fragments.last.regionId='metro';
  const next=structuredClone(raw);
  delete next.regions.metro;
  const review=prepareCalendarChange(data,raw,next);
  assert.deepEqual(review.problems,[]);
  assert.deepEqual(review.affected,['第十三月']);
  assert.equal(next.fragments.last.realmId,'stars');
  assert.equal(next.calendarByRealm.stars.months.length,13);
  assert.equal(next.fragments.last.regionId,'@any');
  assert.equal(raw.fragments.last.realmId,undefined);
});

test('上级日照随月份编号，下级单设季节优先。共用月表的另一地不继承当地日照',()=>{
  const base={...wet,daylightRules:[permanent]};
  const materialLibrary={boardRealmOverride:base,regions:{
    plain:{id:'plain'},island:{id:'island',realmOverride:{daylightRules:[local]}},
    normal:{id:'normal',realmOverride:{daylightProfile:'normal'}}
  }};
  const point=id=>resolveWorldCalendar({materialLibrary},id);
  assert.equal(at(point('plain'),{month:1}),'endless_day');
  assert.equal(at(point('island'),{month:1}),'sunless');
  assert.equal(at(point('normal'),{month:1}),'normal');
  const city={regions:{tide:{id:'tide',realmOverride:base},dock:{id:'dock',realmOverride:{realmId:'water'}}}};
  const dock=resolveWorldCalendar({materialLibrary:city},'dock');
  assert.equal(dock.calendarSpec.months[0].name,'潮月');
  assert.equal(at(dock,{month:1}),'normal');
});

test('换季、删季、共用和下级的例外都在保存前提示，不把季名改成月序',()=>{
  const raw={boardRealmOverride:wet,regions:{
    p:{id:'p',name:'雨林',realmOverride:{daylightRules:[local]}},
    b:{id:'b',name:'港湾',realmOverride:{realmId:'water',daylightRules:[permanent]}}
  },fragments:{rain:{id:'rain',title:'雨灯',conditions:{seasons:['雨季']},realmId:'water'}}};
  const check=r=>calendarChangeImpact({materialLibrary:raw},raw,new Map([['',r]]));
  const reassigned=structuredClone(wet);
  reassigned.worldCalendar.months[1].season='雨季';
  assert.deepEqual(check(reassigned).affected,['雨灯']);
  const copy=structuredClone(wet);
  copy.worldCalendar.months.splice(0,1);
  copy.worldCalendar.months[0].index=1;
  const errors=check(copy).problems.join('、');
  assert.match(errors,/雨灯.*雨季/);
  assert.match(errors,/雨林.*日照.*雨季/);
  assert.match(errors,/港湾.*日照.*潮月/);
  assert.equal(wet.worldCalendar.months.length,2);
});

test('月表重新划季和切换共用历法都指出下属无法满足的条件',()=>{
  const raw={boardRealmOverride:wet,regions:{
    a:{id:'a',name:'右岸',realmOverride:{realmId:'water'}},
    b:{id:'b',name:'风岛',realmOverride:{realmId:'sky',worldCalendar:{cycleMode:'seasonal',seasonNames:['天光','夜幕']}}},
    c:{id:'c',name:'旧港',parentId:'a'}
  },fragments:{f:{id:'f',title:'潮灯',realmId:'water',conditions:{seasons:['雨季'],months:[1]}}}};
  const data={materialLibrary:raw};
  const switched=calendarChangeImpact(data,raw,new Map([['a',{realmId:'sky'}]]),{
    placeExclusiveEntries:{c:[{title:'港口鸣笛',conditions:{seasons:['雨季']}}]}
  });
  assert.match(switched.problems.join(),/旧港.*港口鸣笛.*雨季/);
  const copy=structuredClone(wet);
  copy.worldCalendar.months[0].season='旱季';
  copy.worldCalendar.months[1].season='雨季';
  assert.match(calendarChangeImpact(data,raw,new Map([['',copy]])).problems.join(),/潮灯.*不再重叠/);
});

test('没有月日的试算能找到只亮一分钟的季节。时钟和季名都用本人填写的值',()=>{
  const spec={cycleMode:'seasonal',seasonNames:['静止季','潮汛期']};
  const daylightRules=[{seasons:['静止季'],profile:'sunless'},{seasons:['潮汛期'],profile:'fixed',sunrise:'03:17',sunset:'03:18'}];
  const choice=suggestedScene({calendar:{dayPart:'day'}},{},spec,[],false,undefined,undefined,{daylightRules});
  assert.equal(choice.date?.season,'潮汛期');
  assert.equal(choice.time,'03:17');
  assert.equal(diagnosticDateLabel({date:{season:'gold tide'},calendarSpec:{cycleMode:'seasonal',seasonNames:['Gold Tide']}}),'Gold Tide');
});

test('无月日的故事日历按季名点选，明确显示所在季节和当地日照，长名在窄屏换行',systemBrowser,async t=>{
  const results=await runLayoutCheck(t,['desktop','portrait','mobile'],
    "import {createStoryCalendar,calendarControls} from './story-calendar.js';",async()=>{
    const layout=new URL(location.href).searchParams.get('layout');
    const check=(ok,msg)=>{if(!ok)throw Error(layout+' '+msg);};
    const names=['恒纪元','乱纪元','Gold Tide','第二十二次信风消退后的长雨季','EveningLight'.repeat(6)];
    const worldCalendar={realmId:'island',cycleMode:'seasonal',seasonNames:names,weekMode:'none'};
    const boardRealmOverride={worldCalendar,daylightRules:[{seasons:['乱纪元'],profile:'sunless'},{seasons:['恒纪元'],profile:'endless_day'}]};
    const data={materialLibrary:{boardRealmOverride,regions:{},fragments:{},categories:{}}};
    const ui={state:{},engine:{data},bridge:{store:{read:()=>({})},session:{preview:async()=>({packageIds:[]})}}};
    const cal=createStoryCalendar(ui,{},()=>{});
    const pop=document.createElement('div');
    pop.style.width=({desktop:470,portrait:370,mobile:275})[layout]+'px';
    document.body.append(pop);
    const render=()=>{
      const display=cal.context({date:{season:'乱纪元'}},{});
      pop.innerHTML=calendarControls(display.state,{},worldCalendar)+cal.markup(null,{}, {},display);
    };
    for(const theme of ['day','night']){
      document.body.dataset.theme=theme;cal.reset();render();
      for(const id of [1,0,2,4]){
        const buttons=()=>[...pop.querySelectorAll('[data-cal-day]')];
        check(buttons().length===5,'没有识别本地季名');
        await cal.action(buttons()[id]);
        render();
        const active=pop.querySelector('[aria-pressed=true][data-cal-day]');
        check(active?.innerText===names[id],'选中名字不一致');
        const plain=getComputedStyle(buttons()[3]),chosen=getComputedStyle(active);
        check(chosen.backgroundColor!==plain.backgroundColor && chosen.boxShadow!==plain.boxShadow,'选中颜色没有变化');
        const row=active.parentElement;
        check(row.scrollWidth<=row.clientWidth+1 && active.scrollWidth<=active.clientWidth+1,'长名超宽');
        check((pop.querySelector('.lj-cal-daylight')?.innerText || '')===(['永昼','永夜'][id] || ''),'日照不同步');
      }
    }
    return 'ok';
  });
  assert.deepEqual(results,['ok','ok','ok']);
});

test('历法新建、共用、改季节与日照例外，横竖窄屏日夜都能补填、删除、保存后重开',systemBrowser,async t=>{
  const results=await runLayoutCheck(t,['desktop','portrait','mobile'],
    "import {openRealmCalendarDialog,updatePersonalRealm} from './realm-calendar-editor.js';",async()=>{
    const layout=new URL(location.href).searchParams.get('layout');
    frameElement.width=({desktop:1240,portrait:448,mobile:320})[layout];
    frameElement.height=({desktop:760,portrait:850,mobile:568})[layout];
    const check=(ok,msg)=>{if(!ok)throw Error(layout+' '+msg);};
    const q=s=>document.querySelector('[data-realm-editor] '+s);
    const field=k=>q('[name='+k+']');
    const set=(target,v)=>{
      const input=typeof target==='string'?field(target):target;
      input.value=v;
      check(input.value===v,'无法选择 '+v);
      input.dispatchEvent(new Event('change',{bubbles:true}));
    };
    const alert=()=>q('[role=alert]').textContent;
    for(const theme of ['day','night']){
      let raw={regions:{a:{id:'a',name:'风谷'}}};
      const open=()=>openRealmCalendarDialog({doc:document,data:()=>({materialLibrary:raw}),raw:()=>raw,theme,
        commit:changes=>{for(const [scope,rule] of changes)raw=updatePersonalRealm(raw,scope,rule);}});
      let task=open();
      const sheet=document.querySelector('#lj-realm-calendar-style');
      if(!sheet.sheet)await new Promise(r=>sheet.addEventListener('load',r,{once:true}));
      const lights=()=>q('.lj-realm-light');
      const rules=()=>Array.from(lights().querySelectorAll('[data-kind]'));
      const add=kind=>q('[data-add-light='+kind+']').click();
      const tick=(i,j)=>rules()[i].querySelectorAll('[type=checkbox]')[j].click();
      const mode=(i,name)=>set(rules()[i].querySelector('select'),name);
      const save=()=>q('[data-realm-save]').click();
      const fits=()=>{
        for(const el of [q('.lj-realm-scroll'),lights(),...rules()])
          check(el.scrollWidth<=el.clientWidth+1,'超宽 '+el.className+' '+el.scrollWidth+' / '+el.clientWidth);
      };
      check(lights().querySelector('summary').textContent.includes('月份') && !lights().open,'日照应默认收起');
      lights().open=true;
      add('monthIds');
      tick(0,11); mode(0,'sunless');
      add('monthIds');
      check(rules()[1].querySelectorAll('[type=checkbox]')[11].disabled,'重复月份');
      rules()[1].querySelector('button').click();
      set('calendarMode','seasonal');
      set('seasonNames','恒纪元、乱纪元、雨季、VeryLongSeasonName1234567890abcdefghij');
      lights().open=true;
      check(q('[data-add-light=monthIds]').hidden,'不应有月份');
      add('seasons');tick(0,1);mode(0,'fixed');save();
      check(alert().includes('日落'),'固定日照须填齐');
      const [rise,fall]=rules()[0].querySelectorAll('[type=time]');
      set(rise,'22:00');set(fall,'22:00');save();
      check(alert().includes('相同'),'相同时间');
      set(fall,'05:00');
      check(!q('[data-next-day]').hidden,'次日日落');
      add('seasons');tick(1,2);mode(1,'endless_day');
      fits();
      set('seasonNames','恒纪元、乱纪元');save();
      check(alert().includes('已移除'),'改名发现日照原范围');
      set('seasonNames','恒纪元、乱纪元、雨季');
      set('calendarMode','inherit');
      check(rules()[0].querySelector('[value="12"]').checked,'来回切换丢草稿');
      set('calendarMode','seasonal');
      check(q('[type=time]').value==='22:00','回来丢时刻');
      save();check(!alert(),'季名保存 '+alert());check(await task,'季名提交');
      check(raw.boardRealmOverride.daylightRules.length===2,'例外数');
      task=open();
      check(field('seasonNames').value==='恒纪元、乱纪元、雨季','季名重开');
      lights().open=true;
      check(rules()[0].querySelector('input[value="乱纪元"]').checked,'已选季节');
      set('scope','a');lights().open=true;
      check(q('[data-from-parent]').textContent.includes('乱纪元 固定日出日落'),'下级查看继承');
      set('calendarMode','custom');
      set('monthName','松月');set('monthSeason','雨季');
      q('[data-add-month]').click();
      const month=q('[data-month-row]:last-child');
      set(month.querySelector('[name=monthName]'),'松风月');set(month.querySelector('[name=monthSeason]'),'雨季');
      lights().open=true;
      add('seasons');mode(0,'sunless');tick(0,0);
      check(rules()[0].querySelectorAll('input[type=checkbox]').length===1,'重复季名');
      add('monthIds');mode(1,'endless_day');tick(1,1);
      fits();save();check(!alert(),'月表保存 '+alert());check(await task,'月表提交');
      const rule=raw.regions.a.realmOverride;
      check(rule.daylightRules[1].monthIds[0]===rule.worldCalendar.months[1].id,'按月标识保存');
      task=open();set('scope','a');lights().open=true;
      check(rules()[1].querySelectorAll('[type=checkbox]')[1].checked,'按月重开');
      fits();q('[data-realm-cancel]').click();check(!await task,'取消');
    }
    return 'ok';
  },{},{waitForFrames:true});
  assert.deepEqual(results,['ok','ok','ok']);
});
