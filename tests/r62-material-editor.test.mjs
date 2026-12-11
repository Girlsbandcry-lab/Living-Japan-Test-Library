import test from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';
import {readMaterialDraft,saveEnvironmentDraft} from '../ui/material-editor-data.js';

const imports="import {createMaterialEditor} from './material-editor.js';";
const layouts=['desktop','portrait','mobile'];

test('四通道原位编辑共享一份草稿，切片排序、撤回离开、快捷保存、日夜和纸与卷动边界均有效',systemBrowser,async t=>{
  const result=await runLayoutCheck(t,layouts,imports,async()=>{
    const check=(ok,why)=>{if (!ok) throw Error(why);};
    const host=document.createElement('aside');
    host.style.cssText='width:min(510px,100vw);height:530px;position:fixed;inset:0;z-index:1000';
    document.body.append(host);
    const get=s=>host.querySelector(s), input=(s,value,base=host)=>{
      const field=base.querySelector(s);
      field.value=value;
      for (const type of ['input','change']) field.dispatchEvent(new Event(type,{bubbles:true}));
    };
    for (const layer of ['IN','EX','TN','EV']) {
      const spatial=['IN','EX'].includes(layer);
      const lib={categories:{cat:{id:'cat',layer,name:'测试目录',spatialKind:'folder',environmentKind:'folder'}},fragments:{},regions:{}};
      let saved,writes=0,answer='cancel',closed;
      const completion=new Promise(resolve=>{closed=resolve;});
      const runtime={saveSpatialSubject:async row=>{saved=row;writes++;return {id:'first'};},
        saveEnvironmentEdit:async row=>{saved=row;writes++;}};
      const editor=createMaterialEditor({engine:{data:{materialLibrary:lib}},bridge:{store:{read:()=>({})},session:{runtime}},async refresh(){},ask:async()=>answer});
      const node={layer,categoryId:'cat',name:'测试目录'};
      check(await editor.open(host,node,{creating:true,onClose:closed}),'打开失败');
      const style=document.getElementById('lj-material-editor-style');
      if (!style.sheet) await new Promise(resolve=>style.addEventListener('load',resolve,{once:true}));
      const form=get('form');
      check(!document.querySelector('dialog[open]') && form.innerText.includes('在「测试目录」中新增'),'原位新增');
      check(!editor.isDirty(),'打开应为干净状态');
      input('[name=name]','主体');
      input('[name=body]','基底正文');
      input('[name=activationKeywords]','独立词\n另一个独立词');
      input('[name=headingMode]','formal');
      input('[name=displayTitle]','主体标题');
      if (layer==='EV') {
        get('[data-event-fold]').open=true;
        input('[name=placeNames]','江面广场');
        input('[name=schedule]','2月第2个星期六');
        input('[name=leadDays]','14');
      }
      for (const name of ['日间','夜间']) {
        get('[data-slice-add]').click();
        const row=get('[data-slice-row]:last-child');
        input('[data-slice-title]',name,row);
        input('[data-slice-body]',name+'正文',row);
        if (spatial) input('[name=sliceKeywords]',name+'触发词',row);
        check(!row.querySelector('[name=headingMode],[name=activationKeywords],[name=months]:not([type=checkbox])'),'主体项和原始月份数字框不能混入切片');
        row.querySelector('[name=months][value="1"]').click();
        row.querySelector('[name=weatherTypes][value=rain]').click();
        input('[name=timePreset]',name==='日间'?'09_12':'21_24',row);
        input('[name=solarFrom]','evening',row);
        input('[name=solarTo]','night',row);
      }
      get('[data-slice-row]:last-child [data-up]').click();
      check(get('[data-slice-title]').value==='夜间','未调序');
      check(editor.isDirty() && get('[role=status]').textContent.includes('Ctrl+S'),'脏状态');
      check(!await editor.leave() && !writes && editor.isOpen(),'继续编辑');
      const scroller=get('.lj-me-scroll');
      for (const mode of ['day','night']) {
        document.body.dataset.theme=mode;
        for (const selector of ['form','header','section','footer','textarea']) {
          check(/^rgb\(/.test(getComputedStyle(get(selector)).backgroundColor),mode+' 透明 '+selector);
        }
        check(scroller.scrollHeight>scroller.clientHeight && scroller.scrollWidth<=scroller.clientWidth+1,'编辑内页溢出');
        scroller.scrollTop=scroller.scrollHeight;
        check(get('footer').getBoundingClientRect().top>=scroller.getBoundingClientRect().bottom-1,'底栏遮住内容');
      }
      form.dispatchEvent(new KeyboardEvent('keydown',{key:'s',ctrlKey:true,bubbles:true,cancelable:true}));
      const destination=await completion;
      check(destination && writes===1 && !editor.isOpen() && !get('form'),'单次提交并返回');
      const slices=spatial?saved.slices:saved.fragments.filter(piece=>piece.environmentRole==='slice');
      check(slices[0].title==='夜间' && slices[0].conditions.startTime==='21:00' && slices[0].conditions.endTime==='23:59','时刻/调序');
      check(slices[0].conditions.months[0]===1 && slices[0].conditions.weatherTypes[0]==='rain','月份和天气');
      check(slices[0].calendar.timeWindows[0].to==='night','日照');
      check((spatial?saved:slices[0]).displayTitle==='主体标题','主体标题');
      if (spatial) {
        check(saved.activationKeywords.length===2 && saved.slices[0].activationKeywords[0]==='夜间触发词','有效词不可串用');
        check(saved.body==='基底正文' && saved.slices[0].body==='夜间正文','保存完整正文');
      } else {
        check(saved.fragments.every(row=>row.activationKeywords.length===2),'独立词归属主体');
        check(saved.bodies.length===3 && saved.bodies[1][1]==='夜间正文','一次保存多段正文');
        if (layer==='EV') check(saved.fragments.every(row=>row.calendar.start.ordinal===2 && row.calendar.leadDays===14 && row.eventPreview.placeNames[0]==='江面广场'),'会期丢失');
      }
    }
  },{},{waitForFrames:true});
  assert.deepEqual(result,['ok','ok','ok']);
});

test('已有地区稿只改提示词标题时不换主体，不清空另一场活动，也不把独立词回填为上级默认',async()=>{
  let saved;
  const category={id:'market',layer:'EV',name:'市集',activationKeywords:['默认词']};
  const piece={id:'day',categoryId:'market',regionId:'@any',title:'春市·日场',activationKeywords:[],conditions:{months:[3]},body:'日场正文'};
  const other={...piece,id:'winter',title:'冬市·冬场',conditions:{months:[12]}};
  const data={materialLibrary:{categories:{market:category},regions:{},fragments:{day:piece,winter:other}}};
  const ui={engine:{data,editableVariantsForPackage:()=>[{body:'日场正文'}]},bridge:{store:{read:()=>({})},session:{runtime:{saveEnvironmentEdit:async patch=>{saved=patch;}}}}};
  const node={layer:'EV',categoryId:'market',regionId:'@any',environmentSubject:{name:'春市',slices:[{fragment:piece,title:'日场'}]}};
  const draft=await readMaterialDraft(ui,node,false,false);
  assert.deepEqual(draft.subject.activationKeywords,[]);
  await saveEnvironmentDraft(ui,draft,{...draft.subject,displayTitle:'正文中的春市'});
  assert.deepEqual(saved.fragments,[{id:'day',categoryId:'market',subjectName:'春市',displayTitle:'正文中的春市'}]);
  assert.deepEqual(saved.category,{id:'market'});
  assert.deepEqual(saved.bodies,[]);
});

test('编辑器经真实存储读写后重开，默认签可见且不写死、单段恢复独立、活动新片继承主体和会期',systemBrowser,async t=>{
  const {readFile}=await import('node:fs/promises');
  const fixture=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const result=await runLayoutCheck(t,['desktop'],imports+`
    import {createBaselineEngine} from '/src/baseline.js';
    import {createBoardRuntime} from '/src/board-runtime.js';
    import {createUserStore} from '/src/storage.js';
    import {createSession} from '/src/session.js';
    import {materialOwnFragmentId} from '/src/material-library.js';
    import {buildEnvironmentSubjects} from '/src/environment-material-subjects.js';`,async()=>{
    const check=(ok,why)=>{if(!ok) throw Error(why);};
    const blank=await (await fetch('/data/empty-runtime.json')).json();
    const storeMemory={saved:null,async read(){return structuredClone(this.saved);},async write(value){this.saved=structuredClone(value);}};
    const baseId=materialOwnFragmentId('bakery');
    const host=document.createElement('aside');document.body.append(host);
    const find=s=>host.querySelector(s);
    const edit={categoryId:'bakery',layer:'IN'};
    const first={id:'first',categoryId:'festival',layer:'EV',title:'夜市·开场',subjectName:'夜市',subjectId:'market',regionId:'@any',
      body:'开场稿',conditions:{months:[9]},calendar:{start:{month:9,day:23},end:{month:9,day:24}},dateTrigger:true};
    async function start(){
      const data=createBoardRuntime(structuredClone(blank),{id:'bakery-test',name:'试验板块',activationRule:'folder',places:[],materials:[]});
      data.boardMaterials={categories:{bakery:{id:'bakery',layer:'IN',name:'面包店',nodeRole:'place_type',defaultExpansionTag:'烘焙点心'},
        festival:{id:'festival',name:'集市',layer:'EV'}},fragments:{
        [baseId]:{id:baseId,categoryId:'bakery',regionId:'@any',title:'面包店',body:'原厂稿',ownBody:true},
        morning:{id:'morning',title:'早间',categoryId:'bakery',regionId:'@any',conditions:{months:[1]},body:'早间稿'},first,
      }};
      const store=createUserStore({mapId:'bakery-test',transport:storeMemory});await store.load();
      const session=createSession({store,engine:createBaselineEngine(data)});
      const ui={get engine(){return session.engine;},bridge:{session,store},async refresh(){}};
      ui.materialEditor=createMaterialEditor(ui);
      return ui;
    }
    let ui=await start();
    const save=async()=>check(await ui.materialEditor.save(),find('[role=alert]')?.textContent || '保存失败');
    await ui.materialEditor.open(host,edit,{focusSlice:'morning'});
    const tag=find('[name=expansionTag]');
    check(!tag.value && tag.placeholder==='烘焙点心' && find('[data-tag-source]').textContent==='默认','默认标签不可见');
    check(find('[data-slice-row]').open && find('[name=months][value="1"]').checked,'指定切片或月份未展开');
    find('[name=body]').value='基底改稿';
    find('[name=sliceKeywords]').value='首炉';
    find('[data-slice-body]').value='改过早间稿';
    await save();
    ui=await start();
    const local=ui.bridge.store.read().materialLibrary;
    check(!local.categories.bakery?.expansionTag,'默认签被写成自定义');
    await ui.materialEditor.open(host,edit);
    check(find('[name=body]').value==='基底改稿' && find('[name=sliceKeywords]').value==='首炉','重开时丢失修改');
    find('[data-base-card] [data-restore-body]').click();
    await save();
    const readback=await ui.bridge.session.runtime.readSpatialSubject('bakery');
    check(readback.body==='原厂稿' && readback.slices[0].body==='改过早间稿','单段恢复误改切片');
    const activity=()=>buildEnvironmentSubjects(ui.engine.data,{includeDrafts:true}).find(s=>s.name==='夜市');
    const node=()=>({layer:'EV',categoryId:'festival',regionId:'@any',environmentSubject:activity()});
    await ui.materialEditor.open(host,node(),{addSlice:true});
    const row=find('[data-slice-row]:last-child');
    row.querySelector('[data-slice-title]').value='闭场';
    row.querySelector('[data-slice-body]').value='闭场稿';
    row.querySelector('[name=weatherTypes][value=rain]').click();
    find('[name=placeNames]').value='公园';
    await save();
    ui=await start();
    const event=activity();
    check(event.slices.length===2 && event.slices.every(p=>p.fragment.subjectId==='market' && p.fragment.eventPreview.placeNames[0]==='公园' &&
      p.fragment.calendar.start.day===23),'活动切片未保住同一主体、会期或场馆');
    await ui.materialEditor.open(host,node());
    find('[data-slice-row]:last-child [data-slice-remove]').click();await save();
    check(activity().slices.length===1 && activity().slices[0].fragment.id==='first','切片删除伤及原文');
  },{'/data/empty-runtime.json':fixture});
  assert.deepEqual(result,['ok']);
});

test('TN 与 EV 原厂目录可改名、移动和恢复，共用目录预告地区，单地区名称与归属互相独立',systemBrowser,async t=>{
  const {readFile}=await import('node:fs/promises');
  const fixture=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const result=await runLayoutCheck(t,layouts,imports+`
    import {createBaselineEngine} from '/src/baseline.js';
    import {createBoardRuntime} from '/src/board-runtime.js';
    import {createUserStore} from '/src/storage.js';
    import {createSession} from '/src/session.js';
    import {buildMaterialsModel} from '/ui/materials.js';`,async()=>{
    const check=(ok,why)=>{if(!ok) throw Error(why);};
    const blank=await (await fetch('/data/empty-runtime.json')).json();
    const host=document.createElement('aside');document.body.append(host);
    const find=selector=>host.querySelector(selector);
    for (const layer of ['TN','EV']) {
      const category='@TABCD1234', from='@TABC12345', to='@TABC54321';
      const categories={
        [category]:{id:category,layer,name:'雪市',parentId:from},
        [from]:{id:from,name:'市集旧夹',layer},
        [to]:{id:to,name:'活动新夹',layer},
      };
      const regions={north:{id:'north',name:'北村'},south:{id:'south',name:'南村'}};
      const fragments=Object.fromEntries(['north','south'].map((regionId,i)=>['@FABCDE12'+i,
        {id:'@FABCDE12'+i,regionId,categoryId:category,title:'雪市',subjectName:'雪市',body:'原文'+i,environmentRole:'base'}]));
      const mapId='folder-'+layer.toLowerCase();
      const data=createBoardRuntime(structuredClone(blank),{id:mapId,name:'测试目录',activationRule:'folder',places:[],materials:[]});
      data.sharedMaterials={categories,regions,fragments};
      let saved=null;
      const store=createUserStore({mapId,transport:{read:async()=>structuredClone(saved),write:async value=>{saved=structuredClone(value);}}});
      await store.load();
      const session=createSession({store,engine:createBaselineEngine(data)});
      const ui={get engine(){return session.engine;},bridge:{session,store},async refresh(){}};
      const editor=ui.materialEditor=createMaterialEditor(ui);
      const rows=()=>[...buildMaterialsModel(ui.engine).nodes.values()];
      const entry=region=>rows().find(row=>row.categoryId===category && row.environmentSubject && row.regionId===region);
      const cat=id=>ui.engine.data.materialLibrary.categories[id];
      const move=value=>{
        const field=find('[name=parentId]');
        check(!field.disabled,'上级不应锁定');
        field.value=value;field.dispatchEvent(new Event('change',{bubbles:true}));
        check(field.value===value,'缺少上级选项');
      };
      const save=async()=>check(await editor.save(),find('[role=alert]')?.textContent || '保存失败');
      await editor.open(host,entry('north'));
      check(find('[data-move-impact]').textContent.includes('北村') && find('[data-move-impact]').textContent.includes('南村'),'未列明受影响地区');
      move(to);find('[data-cancel-move]').click();
      check(find('[name=parentId]').value===from && !editor.isDirty() && !saved,'取消移动应保持原归属');
      move(to);
      find('[name=name]').value='北村雪市';await save();
      check(cat(category).parentId===to && cat(category).name==='雪市' && entry('north').name==='北村雪市' && entry('south').name==='雪市','共用目录只移动，名称仅改本地');
      await session.runtime.restoreMaterialSubject({categoryId:category,fragmentIds:['@FABCDE120'],regionId:'north'});
      check(cat(category).parentId===to && entry('north').name==='雪市','本地恢复误改共用归属');
      await editor.open(host,entry('south'));
      find('[data-restore-parent]').click();await save();
      check(cat(category).parentId===from && !store.read().materialLibrary.categories[category],'恢复归属后不留草稿');
      const folder=rows().find(row=>row.categoryId===from && !row.regionId);
      await editor.open(host,folder);
      check(!find('[name=name]').readOnly,'目录名不能锁定');
      find('[name=name]').value='新市集目录';move(to);await save();
      check(cat(from).name==='新市集目录' && cat(from).parentId===to,'原厂目录未应用名称或归属');
      await session.runtime.restoreMaterialSubject({categoryId:from,fragmentIds:[]});
      check(cat(from).name==='市集旧夹' && !cat(from).parentId && !store.read().materialLibrary.categories[from],'原厂目录恢复不完全');
    }
  },{'/data/empty-runtime.json':fixture});
  assert.deepEqual(result,['ok','ok','ok']);
});
