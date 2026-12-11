import {readFile} from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('独立工程导出再载入：板块、子地图、历法和自动词条进入轻语义及最终展开',systemBrowser,async t=>{
  const result=await runLayoutCheck(t,['desktop'],`
    import {buildWorkZipBundle} from '../src/workbench-zip.js';
    import {loadLocalWork} from './interface-mode.js';
    import {createMapContentLibrary} from '../src/map-content-library.js';
    import {createSharedMaterials} from '../src/shared-materials.js';
    import {createBoardRuntime} from '../src/board-runtime.js';
    import {createBaselineEngine} from '../src/baseline.js';
    import {createBoardCatalog} from '../src/board-catalog.js';
    import {boardCalendarContext,resolveWorldCalendar} from '../src/world-calendar.js';
    import {createPreSendFastSemanticController} from '../src/cast-sub-api-runtime.js';
    import {materialPackageId} from '../src/material-library.js';
  `,async()=>{
    const ok=(value,msg)=>{if(!value)throw Error(msg);};
    const files=new Map();
    const transportFor=key=>({read:async()=>structuredClone(files.get(key) || null),write:async v=>files.set(key,structuredClone(v)),remove:async()=>files.delete(key)});
    let switched;
    const localWorks={...createMapContentLibrary({knownBoards:['japan'],transportFor}),selectBoard:async id=>{switched=id;}};
    const sharedMaterials=createSharedMaterials({mapId:'japan',transportFor});await sharedMaterials.load();
    const parent='@work:fixture/opalgate/p0001',child='@work:fixture/opalgate/p0002';
    const months=Array.from({length:13},(_,i)=>({id:'m'+i,index:i+1,name:i===12?'珊瑚之月':'第'+(i+1)+'月',days:27}));
    const spec={realmId:'opal',cycleMode:'months',months,clockMode:'twelve_shichen',daylightProfile:'sunless',weekMode:'none',customPeriods:[{id:'pulse',name:'蓝息'}]};
    const byteString=String.fromCharCode(...[82,73,70,70,20,0,0,0,87,69,66,80,86,80,56,32,8,0,0,0,16,0,0,0,0,0,0,0]);
    const draft={title:'演示晶洞',authorId:'fixture',workId:'opalgate',mapId:'japan',packKind:'standalone-board',worldCalendar:spec,
      places:[{id:parent,name:'晶洞',summary:'验收用容器',hasSubMap:true,subMapTitle:'晶洞图',subMapImage:'data:image/webp;base64,'+btoa(byteString)},
        {id:child,name:'蓝晶钟楼',parentId:parent,summary:'验收用地点',subMapPos:{u:.31,v:.62}}],
      workbenchCategories:[{id:'rites',name:'庆典',layer:'EV',semanticEmission:'flatten'}],
      workbenchMaterials:[
        {id:'night',ch:'EV',title:'晶钟礼·蓝息段',subjectId:'rite',subjectName:'晶钟礼',environmentRole:'slice',regionId:'@any',categoryId:'rites',conditions:{months:[13],periodIds:['pulse']},body:'【测试蓝息命中】'},
        {id:'other',ch:'EV',title:'晶钟礼·其他月',subjectId:'rite',subjectName:'晶钟礼',environmentRole:'slice',regionId:'@any',categoryId:'rites',conditions:{months:[1]},body:'【测试异月】'}]};
    const built=await buildWorkZipBundle(draft,{knownBoards:['japan']});
    const notices=[];
    await loadLocalWork({bridge:{board:{id:'japan',mapId:'japan'},localWorks,sharedMaterials,sharedMaterialTransportFor:transportFor},
      ask:async()=> 'install-and-switch',notify:msg=>notices.push(msg)},[new File([built.zipBytes],built.filename)]);
    ok(switched==='fixture-opalgate','导入板块未切换 '+notices.join(' '));
    const pair=await localWorks.resolveSelection(switched),board={id:switched,...pair,name:'晶洞',places:pair.work.places};
    const leaf=board.places.find(row=>row.id===child),host=board.places.find(row=>row.id===parent);
    ok(leaf?.parentId===parent && host?.hasSubMap && leaf.coordinates.mapX===.31 && leaf.coordinates.mapY===.62 && pair.mapFile.sheets.some(s=>s.id===leaf.coordinates.mapId),'子地图或坐标丢失');
    const terms=createSharedMaterials({mapId:switched,transportFor});await terms.load();
    const registrations=terms.registration();
    ok(Object.keys(registrations.fragments).length===2,'板块专属词条没有随包收到');
    const template=await (await fetch('/data/empty-runtime.json')).json();
    const runtime=createBoardRuntime(template,board);
    Object.assign(runtime,{sharedMaterials:registrations,worldCalendarContext:boardCalendarContext(board),workCalendarBase:'free'});
    await terms.ensureBodies(Object.keys(registrations.fragments).map(materialPackageId),runtime);
    const engine=createBaselineEngine(runtime),catalog=createBoardCatalog(board,{data:engine.data});
    ok(resolveWorldCalendar(engine.data,child).calendarSpec.months[12].name==='珊瑚之月','落点历法错误');
    const config=engine.normalizeSettings({preSendSemanticMode:'light',preSendSemanticTrigger:'always',subApiBindings:{fuzzyTimePlace:'st_profile:sem'}});
    const ctx={chatId:'synthetic-calendar-check',ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'sem'}]}};
    let sent='',calls=0;
    const controller=createPreSendFastSemanticController({document:null,getContext:()=>ctx,getEngine:()=>engine,getCatalog:()=>catalog,customSender:args=>{
      calls++;sent=args.messages.map(m=>m.content).join('\n');
      return {content:'=== FAST_SEMANTIC ===\n活动: 晶钟礼\n=== END ==='};
    }});
    try {
      const chat=[{role:'assistant',content:'开场。'},{role:'user',content:'先歇会儿。'},
        {role:'assistant',content:'<time_loc>\nLocation：蓝晶钟楼\nTime：珊瑚之月20日 蓝息\n</time_loc>'},{role:'user',content:'我听见远处钟响。'}];
      const result=await controller.runPreSend({chat,settings:config,userMessageConfirmed:true});
      ok(calls===1 && sent.includes('珊瑚之月(27天)') && sent.includes('晶钟礼') && !sent.includes('蓝息段') && !sent.includes('测试蓝息命中'),'轻语义目录或历法不符');
      ok(result.augmentedChat,'轻语义没有返回可展开的楼层 '+result.reason);
      const scene=engine.runEngine(result.augmentedChat,config);
      ok(scene.prompt.includes('【测试蓝息命中】') && !scene.prompt.includes('【测试异月】'),'最终聊天展开未准确命中 '+JSON.stringify([scene.diagnostics.restoredStoryState,scene.diagnostics.materials,scene.prompt]).slice(0,2100));
    } finally {controller.destroy();}
  },{'/data/empty-runtime.json':JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'))});
  assert.deepEqual(result,['ok']);
});
