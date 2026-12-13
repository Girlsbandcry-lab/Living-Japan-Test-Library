import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {BUILTIN_METRO_TN_FRAGMENTS} from '../src/builtin-metro-tn-materials.js';
import {addMaterialLibraryToData,selectMaterialFragments} from '../src/material-library.js';
import {evaluateMaterialWindow} from '../src/material-leaf-import.js';
import {validateConditions} from '../src/material-conditions.js';
import {createBaselineEngine} from '../src/baseline.js';
import {createSession} from '../src/session.js';
import {createUserStore} from '../src/storage.js';
import {validateComponentFile} from '../src/portable-components.js';
import {buildMaterialsModel} from '../ui/materials.js';
import {readMaterialDraft,saveEnvironmentDraft} from '../ui/material-editor-data.js';
import {environmentConditionForm} from '../ui/environment-condition-editor.js';
import {limitLabels} from '../ui/material-editor-settings.js';
import {diagnosticWording} from '../ui/diagnostic-reasons.js';
import {suggestedScene} from '../ui/material-trial-conditions.js';

const runtime=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
const mount=(fragments={},options={})=>{
  const data={...structuredClone(runtime),...options};
  addMaterialLibraryToData(data,{fragments});
  return data;
};
const categoryId='tn.light.daylength', id='builtin:'+categoryId+':07';
const day={date:{year:2026,month:7,day:7},clockEndpoint:{minutes:720},weather:{type:'clear'}};
const fixed={profile:'fixed',sunrise:'22:00',sunset:'05:00'};
const select=(data,state)=>selectMaterialFragments({data,storyState:state,placeContexts:[{entity:{id:'test',climateRegionId:'metro'}}],
  settings:{masterEnabled:true},blockReason:()=>null,resolveBody:()=>({body:'样例'})}).diagnostics;

test('仅首都城市圈内置天光十条默认正常四季，同名自建、独立包及其它内置条件不受影响',()=>{
  const sample={id:'own',categoryId,regionId:'metro',title:'7 月昼夜长短基准',body:'样例',conditions:{months:[7]}};
  const {materialLibrary:lib}=mount({own:sample});
  const rows=Object.values(lib.fragments).filter(f=>f.subjectConditions?.daylightProfile);
  assert.equal(rows.length,636);
  assert.equal(new Set(rows.map(f=>f.categoryId)).size,10);
  assert.ok(rows.every(f=>f.builtin && f.categoryId.startsWith('tn.light.') && f.subjectConditions.daylightProfile==='normal'));
  assert.ok(BUILTIN_METRO_TN_FRAGMENTS.every(f=>!f.subjectConditions?.daylightProfile));
  assert.equal(lib.fragments.own.subjectConditions?.daylightProfile,undefined);
  const custom=mount({own:sample},{disableBuiltinMaterials:true}).materialLibrary.fragments;
  assert.equal(custom.own.subjectConditions?.daylightProfile,undefined);
  assert.equal(custom[id],undefined);
});

test('反季和月季例外拦下原厂天光，诊断按记录说明实际天色和整条要求',()=>{
  const data=mount();
  const ordinary=select(data,day).selected.find(f=>f.id===id);
  assert.equal(ordinary.tnRule.subjectConditions.daylightProfile,'normal');
  assert.match(diagnosticWording({status:'injected',kind:'material',layer:'TN',selected:ordinary}).reason,/正常四季/u);
  for(const [rule,label] of [[{daylightProfile:'reversed_season'},'反季日照'],
    [{daylightRules:[{monthIds:['7'],profile:'sunless'}]},'永夜'],
    [{daylightRules:[{seasons:['summer'],profile:'endless_day'}]},'永昼'],
    [{daylightRules:[{monthIds:['7'],...fixed}]},'固定日出日落']]){
    const result=select(data,{...day,...rule});
    assert.ok(!result.selected.some(row=>row.id.startsWith('builtin:tn.light.')));
    const evidence=result.evaluated.find(row=>row.id===id);
    assert.equal(evidence.conditionReason,'daylight_mismatch');
    const text=diagnosticWording({status:'unmet',kind:'material',evidence,storyState:day}).reason;
    assert.ok(text.includes(label) && text.includes('正常四季'),text);
  }
  assert.ok(select(data,{...day,daylightRules:[{monthIds:['8'],profile:'sunless'}]}).selected.some(r=>r.id===id));
});

test('适用日照只在天气与环境整条条件，保留原有限制，可选择特殊模式、清空并重开',()=>{
  const form=(conditions,layer='TN',part='subject')=>environmentConditionForm({conditions},layer,null,{part});
  const field=model=>model.fields.find(row=>row.id==='daylightProfile');
  assert.equal(field(form({})).value,'');
  for(const [layer,part] of [['TN','slice'],['TN','base'],['EV','subject'],['EX','subject'],['IN','subject']])
    assert.equal(field(form({},layer,part)),undefined);
  const read=subjectConditions=>mount({[id]:{id,categoryId,subjectConditions}}).materialLibrary.fragments[id].subjectConditions;
  const initial=read({weekdays:[2]});
  assert.equal(field(form(initial)).value,'normal');
  const edit=(conditions,value)=>{
    const model=form(conditions);
    return model.apply({...Object.fromEntries(model.fields.map(f=>[f.id,f.value])),daylightProfile:value}).conditions;
  };
  const next=read(edit(initial,'fixed'));
  assert.equal(field(form(next)).value,'fixed');
  assert.ok(limitLabels(next).some(text=>text.includes('固定日出日落')));
  const cleared=read(edit(next,''));
  assert.equal(field(form(cleared)).value,'');
  assert.deepEqual(cleared.weekdays,[2]);
  assert.ok(evaluateMaterialWindow({subjectConditions:cleared},{...day,daylightProfile:'sunless'}).matched);
  assert.throws(()=>validateConditions({daylightProfile:'invalid'}),/日照/u);
});

test('整条日照依据故事当日，跨月夜场、仅知季名、试算换月不借错天色',()=>{
  const subjectConditions={daylightProfile:'fixed'};
  const rules=[{monthIds:['7'],...fixed}];
  const state={date:{year:2026,month:7,day:1},clockEndpoint:{minutes:60},daylightRules:rules};
  const piece={subjectConditions,conditions:{months:[6],startTime:'21:00',endTime:'02:00'}};
  assert.ok(evaluateMaterialWindow(piece,state).matched);
  const unknown={calendarSpec:{months:[{id:'a',name:'甲',season:'雨季'},{id:'b',name:'乙',season:'雨季'}]},
    date:{season:'雨季'},daylightRules:[{monthIds:['a'],...fixed}]};
  assert.equal(evaluateMaterialWindow({subjectConditions},unknown).reason,'daylight_mismatch');
  assert.ok(evaluateMaterialWindow({},unknown).matched);
  const suggest=f=>suggestedScene(f,day,undefined,[],false,undefined,undefined,
    {preferCurrent:true,daylightRules:[{monthIds:['8'],...fixed}]});
  const offered=suggest({subjectConditions});
  assert.equal(offered.date.month,8);
  assert.ok(evaluateMaterialWindow({subjectConditions},offered.state).matched);
  assert.match(suggest({subjectConditions,conditions:{months:[7]}}).reason,/固定日出日落/u);
  assert.equal(suggest({conditions:{months:[7]}}).date.day,7);
});

test('作者把内置整条改为不限后，十二片均随原编辑入口保存并重开，不波及旁条',async()=>{
  let saved=null;
  async function open(){
    const store=createUserStore({mapId:'japan',transport:{read:async()=>structuredClone(saved),write:async next=>{saved=structuredClone(next);}}});
    await store.load();
    const session=createSession({store,engine:createBaselineEngine(structuredClone(runtime))});
    const ui={get engine(){return session.engine;},bridge:{store,session},async refresh(){}};
    const node=[...buildMaterialsModel(ui.engine).nodes.values()].find(n=>n.categoryId===categoryId && n.environmentSubject);
    return {ui,draft:await readMaterialDraft(ui,node,false,true)};
  }
  const {ui,draft}=await open();
  assert.equal(draft.subject.subjectConditions.daylightProfile,'normal');
  await saveEnvironmentDraft(ui,draft,{...draft.subject,subjectConditions:{daylightProfile:''}});
  const reopened=await open();
  assert.equal(reopened.draft.subject.subjectConditions.daylightProfile,'');
  const rows=Object.values(reopened.ui.engine.data.materialLibrary.fragments);
  assert.equal(rows.filter(f=>f.categoryId===categoryId && f.subjectConditions.daylightProfile==='').length,12);
  assert.equal(rows.filter(f=>f.subjectConditions?.daylightProfile==='normal').length,624);
  const result=select(reopened.ui.engine.data,{...day,daylightProfile:'reversed_season'});
  assert.deepEqual(result.selected.filter(f=>f.id.startsWith('builtin:tn.light.')).map(f=>f.id),[id]);
});

test('新词条包不要求填写适用日照，已有时只接收已知选项',()=>{
  const sample={id:'s',categoryId:'t',regionId:'@any',title:'天光与昼夜',body:'样例'};
  const work={format:'living-japan-materials',schemaVersion:1,mapId:'demo',authorId:'a',workId:'w',version:1,title:'示例',
    categories:[{id:'t',layer:'TN',name:'天光与昼夜'}],fragments:[sample]};
  assert.deepEqual(validateComponentFile(work).errors,[]);
  for(const daylightProfile of ['','normal','fixed','reversed_season','sunless','endless_day']){
    sample.subjectConditions={daylightProfile};
    assert.deepEqual(validateComponentFile(work).errors,[]);
  }
  sample.subjectConditions={daylightProfile:'unknown'};
  assert.equal(validateComponentFile(work).valid,false);
});

test('地点实取沿用地区日照与按月例外，同日活动仍按原日期生效',()=>{
  const data=structuredClone(runtime),placeId='00001',name='东町展厅';
  data.canonicalPlaceContexts={rows:{[placeId]:{id:placeId,name,kind:'venue',regionCode:'13',prefectureCode:'13',
    nameSurfaceVersion:1,canonicalPlace:true,fullNames:[name],directNames:[name]}},adminNodes:{}};
  for(const [realmOverride,actual] of [[{},'normal'],[{daylightProfile:'reversed_season'},'reversed_season'],
    [{daylightRules:[{monthIds:['7'],profile:'sunless'}]},'sunless']]){
    const engine=createBaselineEngine(data,{materialLibrary:{regions:{metro:{id:'metro',realmOverride}},
      categories:{event:{id:'event',layer:'EV',name:'日历活动'}},
      fragments:{event:{id:'event',title:'日历活动',categoryId:'event',regionId:'metro',body:'样例',dateTrigger:true,conditions:{months:[7],daysOfMonth:[7]}}}}});
    const {diagnostics}=engine.runEngine([{mes:name+' 7月7日 12:00 晴天',is_user:false}],engine.data.defaultSettings,
      {requestType:'normal',directPlaceIds:[placeId]});
    const {selected,evaluated}=diagnostics.materialPipeline;
    assert.ok(selected.some(f=>f.id==='event'));
    assert.equal(selected.some(f=>f.id===id),actual==='normal');
    if(actual!=='normal')assert.equal(evaluated.find(f=>f.id===id).daylightMismatch.actual,actual);
  }
});
