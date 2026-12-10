import test from 'node:test';
import assert from 'node:assert/strict';
import {environmentConditionForm, materialSchedule} from '../ui/environment-condition-editor.js';
import {fragmentConditionText} from '../ui/material-editor.js';
import {selectMaterialFragments,materialCalendarFor,environmentEditRealm,rememberEnvironmentRealm,retainPersonalMaterialCalendars,normalizeMaterialLibrary} from '../src/material-library.js';
import {evaluateConditionWindow} from '../src/material-conditions.js';
import {eventOccurrence} from '../src/material-leaf-import.js';
import {buildSemanticWorldTrees} from '../src/pre-send-world-trees.js';

const months=Array.from({length:13},(_,i)=>({id:'m'+(i+1),index:i+1,name:i===12?'冬至之月':(i+1)+'月',days:23,...(i===12&&{aliases:['长夜月']})}));
const spec={realmId:'hollow',months,clockMode:'twelve_shichen',weekMode:'custom_cycle',weekNames:['光曜','叶曜','雾曜'],customWeathers:[{id:'storm',name:'星尘暴',aliases:['晶雨']}]};
const fragment={id:'bell',title:'铃会',categoryId:'c',regionId:'@any',body:'铃声。',conditions:{}};
const field=(form,id)=>form.fields.find(f=>f.id===id);
const values=form=>Object.fromEntries(form.fields.map(f=>[f.id,f.value]));
const clock=minutes=>({clockEndpoint:{minutes,hour:Math.floor(minutes/60),minute:minutes%60}});

test('地区决定月份和星期胶囊，时辰与八自然段快捷值和当地故事时钟一致',()=>{
  const regions={below:{id:'below',realmOverride:{worldCalendar:spec,daylightProfile:'sunless'}},town:{id:'town'}};
  const data={materialLibrary:{regions}};
  const at=id=>materialCalendarFor(data,{...fragment,regionId:id},{});
  assert.equal(at('town'),null);
  const civil=environmentConditionForm(fragment,'TN',at('town'));
  assert.equal(field(civil,'months').pillToggle,'months');
  assert.equal(field(civil,'weekdays').pillToggle,'weekdays');
  assert.equal(field(civil,'timePreset').options.length,10);
  const local=environmentConditionForm(fragment,'TN',at('below'));
  assert.equal(field(local,'months').options.length,13);
  assert.deepEqual(field(local,'months').options[12],{value:'13',label:'冬至之月'});
  assert.equal(field(local,'timePreset').options.length,14);
  assert.deepEqual(local.onFieldChange('timePreset',{timePreset:'子时'}),{startTime:'23:00',endTime:'00:59'});
  assert.deepEqual(local.onFieldChange('endTime',{startTime:'23:00',endTime:'00:59'}),{timePreset:'子时'});
  assert.deepEqual(field(local,'weekdays').options.map(w=>w.label),spec.weekNames);
  for(const weekMode of ['none','ten_day_xun']){
    const form=environmentConditionForm(fragment,'EV',{...spec,weekMode,clockMode:'eight_natural'});
    assert.equal(field(form,'weekdays'),undefined);
    assert.equal(field(form,'planningWeekdays'),undefined);
    assert.equal(field(form,'timePreset').options.length,10);
    assert.deepEqual(form.onFieldChange('timePreset',{timePreset:'昏'}),{startTime:'17:00',endTime:'18:59'});
  }
});

test('作者在十三月地区用本地月名、曜名和天象存片，摘要和本地取稿相符',()=>{
  const form=environmentConditionForm(fragment,'TN',spec);
  assert.equal(field(form,'weatherTypes').options.find(w=>w.value==='storm').label,'星尘暴');
  const v={...values(form),months:['13'],startDate:'长夜月初一',endDate:'冬至之月23日',weekdays:['2'],weatherTypes:['storm'],startTime:'21:00',endTime:'23:59'};
  const edited=form.apply(v);
  assert.deepEqual(edited.conditions,{months:[13],startDate:'13-01',endDate:'13-23',weekdays:[2],startTime:'21:00',endTime:'23:59',weatherTypes:['storm']});
  const state={calendarSpec:spec,date:{year:5,month:13,day:2},weekday:{exact:2},weather:{type:'晶雨'},...clock(1300)};
  assert.equal(evaluateConditionWindow(edited.conditions,state).matched,true);
  assert.equal(evaluateConditionWindow(edited.conditions,{...state,weather:{type:'rain'}}).matched,false);
  assert.throws(()=>form.apply({...v,endDate:'冬至之月24日'}),/月日/);
  const library={calendarByRealm:{hollow:spec},regions:{},categories:{c:{id:'c',layer:'TN',realmId:'hollow'}}};
  const label=fragmentConditionText(library,edited,{compact:true});
  for(const word of ['冬至之月','雾曜','星尘暴']) assert.ok(label.includes(word),label);
});

test('来源历保住原稿，公历／十三月稿在换界时仍能加载并按各自的历法校验',()=>{
  const authoritative={...fragment,builtin:true,realmId:'gregorian',regionId:'below',conditions:{startDate:'12-31',endDate:'12-31'}};
  const custom={id:'draft',categoryId:'c',regionId:'below',conditions:{months:[13]}};
  const library={fragments:{bell:authoritative,draft:custom},categories:{c:{id:'c',layer:'TN'}},regions:{below:{id:'below',realmOverride:{worldCalendar:spec}}}};
  const data={materialLibrary:library};
  assert.equal(materialCalendarFor(data,authoritative),null);
  assert.equal(environmentEditRealm(data,authoritative).calendarSpec.months.length,13);
  const raw={fragments:{draft:{...custom}}};
  retainPersonalMaterialCalendars(raw,data);
  assert.equal(raw.fragments.draft.realmId,'hollow');
  const retained=normalizeMaterialLibrary(raw);
  const civil={materialLibrary:{...library,calendarByRealm:retained.calendarByRealm,regions:{below:{id:'below',realmOverride:{worldCalendar:'gregorian'}}}}};
  assert.equal(environmentEditRealm(civil,retained.fragments.draft).calendarSpec,null);
  assert.equal(materialCalendarFor(civil,retained.fragments.draft).months.length,13);
  const december={id:'personal',categoryId:'c',regionId:'below',conditions:{months:[12],startDate:'12-31',endDate:'12-31'}};
  rememberEnvironmentRealm(retained,civil,december);
  assert.equal(december.realmId,'gregorian');
  assert.equal(materialCalendarFor(data,december),null);
});

test('新建的 EV 正式会期交本地日历取稿，清空后再由剧情选；普通改稿不扩大既有场馆范围',()=>{
  const form=environmentConditionForm(fragment,'EV',spec,{part:'event'});
  const schedule='长夜月22日 至 1月2日\n冬至之月第2个叶曜';
  const dated=form.apply({...values(form),schedule,placeNames:'北厅\n南厅',leadDays:'2'});
  assert.equal(dated.dateTrigger,true);
  assert.deepEqual(dated.calendar.start,{month:13,day:22});
  assert.deepEqual(dated.calendar.end,{month:1,day:2});
  assert.deepEqual(dated.calendar.additionalDates[0].start,{month:13,weekday:1,ordinal:2});
  assert.deepEqual(dated.eventPreview.placeNames,['北厅','南厅']);
  const library={categories:{c:{id:'c',layer:'EV',name:'铃会'}},fragments:{bell:dated},places:{},regions:{},bindings:{}};
  const data={packages:[{id:'p',materialFragmentId:'bell',layer:'EV',body:dated.body}],materialLibrary:library,places:[],worldCalendar:spec};
  const state=day=>({calendarSpec:spec,date:{year:4,month:13,day}});
  const run=day=>selectMaterialFragments({data,settings:{masterEnabled:true},storyState:state(day),blockReason:()=>null,resolveBody:pkg=>({body:pkg.body})});
  assert.equal(buildSemanticWorldTrees(data,{},{realmId:'hollow',calendarBase:'free',calendarSpec:spec}).eventList,'');
  assert.ok(run(22).diagnostics.selected.some(hit=>hit.id==='bell'));
  assert.equal(eventOccurrence(dated,state(20)).phase.stage,'before');
  assert.equal(eventOccurrence(dated,state(19)).reason,'calendar_mismatch');
  const again=environmentConditionForm(dated,'EV',spec,{part:'event'});
  assert.deepEqual(again.apply(values(again)),dated);
  const reset=again.apply({...values(again),schedule:'',leadDays:'0'});
  assert.equal(reset.dateTrigger,false);
  assert.equal(reset.calendar,undefined);
  assert.equal(reset.clearCalendar,true);
  assert.throws(()=>materialSchedule({schedule:'冬至之月第2个叶曜'},null,{...spec,weekMode:'none'}),/会期/);
  const monthRule={...fragment,dateTrigger:true,conditions:{months:[6]}};
  const period=environmentConditionForm(monthRule,'EV',spec,{part:'slice'});
  assert.equal(period.apply({...values(period),months:['7']}).dateTrigger,true);
  assert.equal(period.apply({...values(period),months:[]}).dateTrigger,false);
  const official={...dated,dateTrigger:false,eventPreview:{...dated.eventPreview,venueScopes:[{area:['北境'],anchors:['北厅'],names:['剧社俗称']}]}};
  const edit=environmentConditionForm(official,'EV',spec,{part:'event'});
  const changed=edit.apply({...values(edit),placeNames:'北厅\n西厅'});
  assert.equal(changed.dateTrigger,false);
  assert.deepEqual(changed.eventPreview.venueScopes,official.eventPreview.venueScopes);
});
