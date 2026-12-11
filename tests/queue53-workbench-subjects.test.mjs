import assert from 'node:assert/strict';
import test from 'node:test';
import {parentOptions,promptAdministrativeParents} from '../src/workbench-parents.js';
import {parseDelimitedBlocks,serializeDelimitedBlocks} from '../src/workbench-protocol.js';
import {stageWorkbenchItems,importWorkbenchItems,restoreWorkbenchStaging} from '../src/workbench-staging.js';
import {buildPortableMaterialsFile,runWorkbenchPreflight} from '../src/workbench-zip.js';
import {validateComponentFile} from '../src/portable-components.js';
import {captureWorkbenchRequest} from '../src/workbench-request.js';
import {stagingCard,stagingHints} from '../ui/workbench-staging.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

const bridge={board:{id:'japan'},catalog:{administrativeNodes:()=>[
  {id:'00010',name:'东京都'},{id:'00011',name:'葛饰区',parentId:'00010'},
  {id:'00012',name:'新宿区',parentId:'00010'},{id:'00013',name:'北海道'},
]}};
const draft=()=>({authorId:'demo',workId:'campus',title:'学院',mapId:'japan',packKind:'board-addon',version:1,places:[],workbenchMaterials:[]});
const place=(name,parentRef)=>({kind:'PLACE',name,parentRef});
const slice=(name,parentRef)=>({kind:'SLICE',name,parentRef,body:'切片正文',cond:'18:00-23:00'});

test('真实行政上级和同批逆序层级可挂，重名和悬空拒绝整批，独立作品隔离宿主',()=>{
  const work=draft();
  const cards=[slice('教室·放学','教室'),place('教室','实验楼'),place('实验楼','学院'),place('学院','生活带'),
    place('生活带','东京都 › 葛饰区'),slice('葛饰区·黎明','00011')];
  importWorkbenchItems(work,cards,bridge);
  const byName=new Map(work.places.map(p=>[p.name,p]));
  assert.equal(byName.get('生活带').parentId,'00011');
  for(const [a,b] of [['教室','实验楼'],['实验楼','学院'],['学院','生活带']]) assert.equal(byName.get(a).parentId,byName.get(b).id);
  assert.equal(byName.get('教室').exclusiveEntries[0].title,'放学');
  assert.deepEqual(Object.keys(work.places.find(p=>p.id==='00011')).sort(),['exclusiveEntries','id']);
  assert.equal(runWorkbenchPreflight(work).gates[0].ok,true);
  const snapshot=structuredClone(work);
  assert.throws(()=>importWorkbenchItems(work,[place('错挂','舞台骨架')],bridge),/上级无法确定/);
  assert.deepEqual(work,snapshot);
  assert.equal(parentOptions({...draft(),packKind:'standalone-board'},bridge).length,0);
  assert.match(promptAdministrativeParents(work,bridge,['葛饰区']).join('\n'),/东京都 › 葛饰区 \[00011\]/);
  assert.doesNotMatch(promptAdministrativeParents(work,bridge,['葛饰区']).join('\n'),/北海道/);
  const ui=stagingHints(work,parentOptions(work,bridge));
  assert.match(ui,/东京都 › 新宿区/);
});

test('已挂接的官方地点能按原编号原位补写，未载入名录也保留父子关系',()=>{
  const work=draft(), parentId='09PBE', id='@work:demo/campus/p0001';
  work.places=[{id,name:'样本学院',parentId,body:'原稿'}];
  const card={...place('样本学院',parentId),destination:id,body:'第一稿'};
  const warm={...bridge,catalog:{...bridge.catalog,get:key=>key===parentId
    ? {id:parentId,name:'站南口',parentId:'00011',originalName:'只备查的名称'} : null}};
  const options=parentOptions(work,warm);
  assert.equal(options.find(row=>row.id===parentId)?.path,'东京都 › 葛饰区 › 站南口');
  assert.doesNotMatch(stagingHints(work,options),/只备查的名称/);
  importWorkbenchItems(work,[card],bridge);
  importWorkbenchItems(work,[{...card,destination:'',body:'第二稿'}],warm);
  assert.deepEqual(work.places,[{id,name:'样本学院',parentId,body:'第二稿'}]);
  assert.throws(()=>importWorkbenchItems(work,[{...card,parentRef:'00012'}],warm),/与填写的上级不符/);
  assert.throws(()=>importWorkbenchItems(work,[place('新地点','09PBF')],warm),/上级无法确定/);
  for(const isolated of [{...work,packKind:'standalone-board'},{...work,mapId:'custom-board'}]){
    assert.ok(!parentOptions(isolated,warm).some(p=>p.id===parentId));
  }
});

test('四通道空基底与多个地域切片分属单一主体，条件、编号和稿件可经打包校验',()=>{
  const work=draft();
  work.workbenchRegions=[{id:'cavern',name:'下层',realmOverride:{daylightProfile:'sunless'}}];
  const cards=[];
  for(const [channel,branch] of [['TN','环境'],['EV','活动'],['IN','in.dining.noodles.ramen'],['EX','室外试验台']]){
    const name=channel+'演示',base={kind:'MAT',name,channel,branch,regionId:'cavern'};
    if(channel==='EX') Object.assign(base,{newTypeName:branch,typeLayer:'EX',badgeText:'试',expansionTag:'试验场地'});
    cards.push({...slice(name+'·雨夜'),channel,subjectRef:name,regionId:'cavern',body:name+'·雨夜\n第一稿'},
      {...slice('晴日'),channel,subjectRef:name,regionId:'cavern',body:'第二稿'},base);
  }
  const parsed=parseDelimitedBlocks(serializeDelimitedBlocks(cards));
  assert.deepEqual(parsed.warnings,[]);
  importWorkbenchItems(work,parsed.items,bridge);
  const exported=buildPortableMaterialsFile(work,'japan');
  const check=validateComponentFile(exported);
  assert.equal(check.valid,true,JSON.stringify(check.errors));
  assert.equal(exported.fragments.length,12);
  assert.equal(new Set(exported.fragments.map(f=>f.subjectId)).size,4);
  assert.equal(runWorkbenchPreflight(work).gates[0].ok,true);
  for(const target of new Set(exported.fragments.map(f=>f.subjectId))){
    const subject=exported.fragments.filter(f=>f.subjectId===target);
    assert.deepEqual(subject.map(f=>f.title),[subject[0].subjectName,'雨夜','晴日']);
    assert.deepEqual(subject.map(f=>f.body),['','第一稿','第二稿']);
    assert.equal(subject[1].conditions.startTime,'18:00');
    assert.ok(subject.every(f=>f.regionId==='cavern' && f.categoryId===subject[0].categoryId));
  }
  const category=exported.categories.find(c=>c.name==='室外试验台');
  assert.equal(category.badgeText,'试');assert.equal(category.expansionTag,'试验场地');
  assert.match(stagingCard(parsed.items[0],work),/所属词条主体/);
  const before=structuredClone(work);
  assert.throws(()=>importWorkbenchItems(work,[{...slice('异区事件'),subjectRef:'EV演示',channel:'TN'}],bridge),/所属词条/);
  assert.deepEqual(work,before);
  const restored=structuredClone(work);
  const waiting=stageWorkbenchItems(work,[{...slice('迟到回单'),subjectRef:exported.fragments[0].subjectId,channel:'TN'}]);
  assert.throws(()=>importWorkbenchItems(restored,waiting,bridge),/另一部作品/);
  importWorkbenchItems(restored,restoreWorkbenchStaging(restored,waiting),bridge);
  assert.equal(restored.workbenchMaterials.at(-1).title,'迟到回单');
});

test('规划请求给当前板块真实父级与分类编号，独立板块不会出现宿主行政区',()=>{
  const state={checklist:[{id:'a',kind:'PLACE',name:'葛饰区校园',parent:'葛饰区'}]};
  const get=d=>captureWorkbenchRequest('discussion',state,d,{bridge,taskKind:'tree-pack',userMessage:'葛饰区'}).input;
  const input=get(draft());
  assert.match(input.spatialTitles.join('\n'),/葛饰区 \[00011\]/);
  assert.match(input.typeDirectory,/in\.dining\.noodles\.ramen/);
  const independent=get({...draft(),packKind:'standalone-board'});
  assert.doesNotMatch(independent.spatialTitles.join('\n')+independent.typeDirectory,/东京都|in\.dining\.noodles\.ramen/);
});

test('同名十三月与公历活动分区补片，指定正式会期才触发节庆',()=>{
  const work=draft();
  const calendar={realmId:'under',months:Array.from({length:13},(_,i)=>({id:'m'+(i+1),index:i+1,
    name:i===12?'烬之月':'第'+(i+1)+'月',days:28})),customWeathers:[{id:'ember',name:'赤雾'}],weekMode:'none',daylightProfile:'sunless'};
  work.workbenchRegions=[{id:'vault',name:'地下城',realmOverride:{realmId:'under',worldCalendar:calendar,daylightProfile:'sunless',isolateParentUniversal:true}}];
  const base={kind:'MAT',name:'集市',channel:'EV',branch:'习俗'};
  importWorkbenchItems(work,[base,{...base,regionId:'vault'},
    {...base,name:'固定纪念日',cond:'8月15日',body:'庆典开始'},
    {kind:'SLICE',name:'集市·红雾市集',subjectRef:'集市',channel:'EV',regionId:'vault',cond:'烬之月20日 · 赤雾',body:'摊位亮灯'}],bridge);
  const file=buildPortableMaterialsFile(work,'japan');
  const issues=validateComponentFile(file);
  assert.equal(issues.valid,true,JSON.stringify(issues.errors));
  const [outside,inside,dated,piece]=file.fragments;
  assert.notEqual(outside.subjectId,inside.subjectId);
  assert.equal(piece.subjectId,inside.subjectId);assert.equal(piece.title,'红雾市集');
  assert.deepEqual(piece.conditions,{months:[13],daysOfMonth:[20],weatherTypes:['ember']});
  assert.equal(piece.dateTrigger,undefined);assert.equal(dated.dateTrigger,true);
  assert.equal(file.regions.find(r=>r.id==='vault').realmOverride.isolateParentUniversal,true);
  assert.throws(()=>importWorkbenchItems(work,[{kind:'SLICE',name:'同名不猜',subjectRef:'集市',channel:'EV',body:'正文'}],bridge),/唯一/);
});

test('审核界面把真实行政区名换成编号，待审切片改挂通用主体后一并导入',systemBrowser,async t=>{
  const imports="import {createWorkbenchCopilot} from '/ui/workbench-copilot-actions.js';";
  const results=await runLayoutCheck(t,['desktop','mobile'],imports,async()=>{
    const work={authorId:'demo',workId:'campus',title:'匿名学院',mapId:'japan',packKind:'board-addon',places:[],workbenchMaterials:[]};
    const bridge={board:{id:'japan'},catalog:{administrativeNodes:()=>[{id:'00015',name:'东京选区'}]}};
    const state={activeKey:'A',selectedProfileId:'',connectionProfiles:[],availableWorldbooks:[],loadedBookNames:[],
      bookPickerState:{},bookCategories:new Map(),pickedMap:new Map(),evalPackSuggestions:[],charBlueEntries:[],
      workshopSummaryEntries:[],aiChatHistory:[],checklist:[{id:'plan',name:'建筑',kind:'PLACE'}],compileWarnings:[],aiChatInput:'',
      surveyCustomText:'',aiStreamingPreview:'',aiSubMode:'workspace',batchSize:1,
      stagingItems:[{kind:'MAT',id:'base',name:'试演',channel:'EV',branch:'习俗',checked:true},
        {kind:'SLICE',id:'s',name:'试演·放学',body:'匿名切片正文',checked:true}]};
    const host=document.createElement('section');document.body.append(host);
    const problems=[];
    const bench=createWorkbenchCopilot({state,panel:()=>host,shell:host,currentDraft:()=>work,resolveHostContext:()=>({}),
      renderActiveSector:()=>bench.renderAiPanel(),refreshConnectionProfiles(){},markDirty(){},syncSelectionForDraft(){},renderChrome(){},
      notify:(msg,error)=>{if(error)problems.push(msg)},bridge,hostWin:window,hostDoc:document});
    bench.renderAiPanel();
    const input=(selector,value)=>{
      const field=host.querySelector(selector);if(!field)throw Error('缺少 '+selector);
      field.value=value;
      field.dispatchEvent(new Event('input',{bubbles:true}));
      field.dispatchEvent(new Event('change',{bubbles:true}));
    };
    const parent='[data-chk-field=parent]';
    input(parent,'未知上级');
    if(host.querySelector(parent).validity.valid)throw Error('悬空上级没有提示');
    input(parent,'东京选区');
    if(state.checklist[0].parent!=='00015')throw Error('未把唯一真实名称更正为行政区编号');
    const stg='[data-stg-id="s"]';
    input(stg+'[data-stg-field=scope]','EV');
    input(stg+'[data-stg-field=subjectRef]','试演');
    host.querySelector('[data-ai-act=commit-staging]').click();
    if(problems.length || work.workbenchMaterials.length!==2 || work.workbenchMaterials[1].title!=='放学' ||
      work.workbenchMaterials[0].subjectId!==work.workbenchMaterials[1].subjectId)throw Error('词条切片未正确挂接 '+problems.join(' '));
  },{}, {waitForFrames:true});
  assert.deepEqual(results,['ok','ok']);
});
