import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {boardMaterialRegistrations,materialPackageId,selectMaterialFragments} from '../src/material-library.js';
import {createSession} from '../src/session.js';
import {createUserStore} from '../src/storage.js';
import {boardCalendarContext,hasWorldCalendar,resolveWorldCalendar} from '../src/world-calendar.js';
import {updatePersonalRealm} from '../ui/realm-calendar-editor.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

const months=Array.from({length:13},(_,i)=>({id:'m'+(i+1),index:i+1,name:'星月'+(i+1),days:25}));
const star={realmId:'stars',worldCalendar:{realmId:'stars',months,clockMode:'twelve_shichen',weekMode:'none'}};

test('板块独立的个人历法能保存重开，显式公历区域、其他板块与有独立历法的作品各按自己的日期',async()=>{
  const source=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const snow={authorId:'a',workId:'snow',mapId:'japan',worldCalendar:{...star.worldCalendar,realmId:'snow'}};
  source.worldCalendarContext=boardCalendarContext({mapId:'japan',works:[snow]});
  const plain=createBaselineEngine(source);
  const initial=updatePersonalRealm({},'',star);
  const written=updatePersonalRealm(initial,'metro',{worldCalendar:'gregorian',daylightProfile:'sunless',timeStasis:true,isolateParentUniversal:true});
  const active=createBaselineEngine(source,{materialLibrary:structuredClone(written)}).data;
  assert.equal(hasWorldCalendar(active),true);
  assert.equal(resolveWorldCalendar(active).calendarSpec.months.length,13);
  assert.equal(resolveWorldCalendar(active,{id:'@work:a/snow/keep'}).realmId,'snow');
  const city=resolveWorldCalendar(active,{id:'TOKYO',name:'站前',prefectureCode:'13'});
  assert.deepEqual([city.realmId,city.calendarSpec,city.daylightProfile,city.timeStasis,city.isolateParentUniversal],['gregorian',null,'sunless',true,true]);
  assert.equal(resolveWorldCalendar(active,{id:'OSAKA',prefectureCode:'27'}).realmId,'stars');
  const linked=updatePersonalRealm(written,'kinki',{realmId:'snow'});
  assert.deepEqual(resolveWorldCalendar(createBaselineEngine(source,{materialLibrary:linked}).data,{id:'OSAKA',prefectureCode:'27'}).calendarSpec.months,months);
  assert.equal(resolveWorldCalendar(plain.data).calendarSpec,null);
  const reset=updatePersonalRealm(written,'metro',null);
  assert.equal(resolveWorldCalendar(createBaselineEngine(source,{materialLibrary:reset}).data,{id:'TOKYO',prefectureCode:'13'}).realmId,'stars');
  assert.equal(resolveWorldCalendar(createBaselineEngine(source,{materialLibrary:updatePersonalRealm(reset,'',null)}).data).realmId,'gregorian');
});

test('东京十三月天象切片随原界域保存，恢复公历、重开和重新绑定后保留稿件并重新触发',async()=>{
  const source=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  let disk=null;
  const store=createUserStore({mapId:'japan',transport:{read:async()=>structuredClone(disk),write:async state=>{disk=structuredClone(state);}}});
  await store.load();
  let session=createSession({store,engine:createBaselineEngine(source)});
  const realmId='qa34_dungeon',months13=months.map(m=>m.index===13?{...m,name:'霜之月',days:23}:m);
  const worldCalendar={...star.worldCalendar,realmId,months:months13,customWeathers:[{id:'black_tide',name:'黑潮'}]};
  const conditions={months:[13],startTime:'23:00',endTime:'00:59',weatherTypes:['black_tide']};
  const id='qa34-frost',title='霜之月深夜',category={id:'qa34-night',layer:'TN',name:'地下天象',wakeMode:'auto_regional'};
  const location={id:'tokyo',prefectureCode:'13',climateRegionId:'metro'};
  const change=rule=>session.runtime.saveMaterialLibrary(updatePersonalRealm(store.read().materialLibrary,'metro',rule));
  function emits(month,weather){
    const data=session.engine.data,activeRealm=resolveWorldCalendar(data,location);
    const selection=selectMaterialFragments({data,activeRealm,settings:session.engine.normalizeSettings({}),placeContexts:[{entity:location}],
      semanticEnvironmentIds:[id],semanticRegionId:'metro',storyState:{date:{month,day:2},minutes:23*60,weatherType:weather,calendarSpec:activeRealm.calendarSpec},
      resolveBody:pkg=>({body:data.materialTextRecords['P/'+pkg.id]?.body || pkg.body}),blockReason:()=>null});
    return selection.diagnostics.selected.some(row=>row.id===id);
  }
  await change({realmId,worldCalendar,daylightProfile:'sunless',isolateParentUniversal:true});
  await session.runtime.saveEnvironmentEdit({layer:'TN',category,fragments:[{id,title,regionId:'metro',categoryId:category.id,conditions}],bodies:[[id,'地下天象原稿。']]});
  assert.equal(emits(13,'black_tide'),true);
  await change(null);
  session=createSession({store,engine:createBaselineEngine(source)});
  assert.equal(resolveWorldCalendar(session.engine.data,location).realmId,'gregorian');
  assert.equal(emits(1,'clear'),false);
  assert.deepEqual(session.engine.data.materialLibrary.fragments[id].conditions,conditions);
  assert.equal(store.read().livingJapanTextOverrides.records['P/'+materialPackageId(id)].body,'地下天象原稿。');
  await change({realmId});
  assert.equal(resolveWorldCalendar(session.engine.data,location).calendarSpec.months[12].name,'霜之月');
  assert.equal(emits(13,'black_tide'),true);
});

test('架空板块映射和已采用的共享地区均能单独覆盖历法，撤回后露出原作品设置',()=>{
  const sharedId='@R12345678', inherited={realmId:'original',daylightProfile:'reversed_season'};
  const source={isolatedBoardRuntime:true,boardFolderRegions:{port:{id:'port',name:'港区',realmOverride:inherited}},
    sharedMaterials:{regions:{[sharedId]:{id:sharedId,name:'城堡',realmOverride:inherited}}}};
  const under={realmId:'cave',isolateParentUniversal:true,daylightProfile:'sunless'};
  const raw=updatePersonalRealm(updatePersonalRealm({},'port',under),sharedId,under);
  const active=boardMaterialRegistrations(source,raw);
  for(const [id,name] of [['port','港区'],[sharedId,'城堡']]){
    assert.equal(active.regions[id].name,name);
    assert.deepEqual(active.regions[id].realmOverride,under);
    const reset=boardMaterialRegistrations(source,updatePersonalRealm(raw,id,null));
    assert.deepEqual(reset.regions[id].realmOverride,inherited);
  }
  const own={regions:{home:{id:'home',name:'自建家园',parentId:'port',realmOverride:under}}};
  assert.deepEqual(updatePersonalRealm(own,'home',null).regions.home,{id:'home',name:'自建家园',parentId:'port'});
});

test('作者历法表单可建十三月、设自定义天象和永夜，取消及恢复保留原档',systemBrowser,async t=>{
  const results=await runLayoutCheck(t,['desktop','portrait','mobile'],`
    import {openRealmCalendarEditor} from './realm-calendar-editor.js';
    import {resolveWorldCalendar} from '../src/world-calendar.js';`,async()=>{
    const check=(ok,explanation)=>{if(!ok)throw Error(explanation);};
    let raw={}, writes=0;
    const baseRegion={id:'cave',name:'地下城'};
    const ui={engine:{data:{}},bridge:{store:{read:()=>({materialLibrary:raw})},session:{runtime:{
      saveMaterialLibrary:async next=>{raw=structuredClone(next);writes++;}
    }}},refresh:async()=>{ui.engine.data.materialLibrary={...raw,regions:{cave:{...baseRegion,...raw.regions?.cave}}};}};
    await ui.refresh();
    const q=x=>document.querySelector('dialog[data-realm-editor] '+x);
    const set=(selector,value)=>{const el=q(selector);el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));};
    const open=id=>openRealmCalendarEditor(ui,id);
    let pending=open();
    check(q('[data-custom]').hidden,'公历默认收起');
    set('[name=calendarMode]','custom');set('[name=clockMode]','twelve_shichen');set('[name=weekMode]','none');
    for(let i=0;i<13;i++){
      if(i)q('[data-add-month]').click();
      const row=q('[data-months]').lastElementChild;
      row.querySelector('[name=monthName]').value='月'+(i+1);row.querySelector('[name=monthDays]').value=i===12?'37':'22';
    }
    q('[data-add-weather]').click();set('[name=weatherName]','星雨');set('[name=weatherAliases]','银雨、银帘');
    set('[name=realmId]','sky');q('[data-realm-save]').click();await pending;
    const spec=resolveWorldCalendar(ui.engine.data).calendarSpec;
    check(spec.months[12].days===37 && spec.weekMode==='none' && spec.clockMode==='twelve_shichen' && spec.customWeathers[0].aliases.length===2,'十三月新表就位');
    pending=open();set('[name=calendarMode]','inherit');q('[data-realm-cancel]').click();await pending;
    check(writes===1 && raw.boardRealmOverride.realmId==='sky','取消保留');
    pending=open('cave');set('[name=calendarMode]','gregorian');set('[name=daylightProfile]','sunless');set('[name=timeStasis]','true');set('[name=isolateParentUniversal]','true');
    q('[data-realm-save]').click();await pending;
    const underground=resolveWorldCalendar(ui.engine.data,'cave');
    check(!underground.calendarSpec && underground.daylightProfile==='sunless' && underground.timeStasis && underground.isolateParentUniversal,'公历覆写不借母界月表');
    pending=open('cave');q('[data-realm-restore]').click();await pending;
    check(writes===3 && resolveWorldCalendar(ui.engine.data,'cave').realmId==='sky' && !raw.regions?.cave,'恢复只撤去当地设置');
    pending=open('cave');set('[name=calendarMode]','bound:sky');set('[name=daylightProfile]','endless_day');
    set('[name=scope]','');set('[name=scope]','cave');
    check(q('[name=daylightProfile]').value==='endless_day' && q('[name=calendarMode]').value==='bound:sky','切换查看其他范围保留本地草稿');
    q('[data-realm-save]').click();await pending;
    check(raw.regions.cave.realmOverride.realmId==='sky' && !raw.regions.cave.realmOverride.worldCalendar,'已有月表按标识绑定');
  });assert.deepEqual(results,['ok','ok','ok']);
});
