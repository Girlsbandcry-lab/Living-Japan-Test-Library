import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

const layouts=['desktop','portrait','mobile'];
const setup=`
  import {applyTheme,ask} from './dom.js';
  const layout=new URL(location.href).searchParams.get('layout'),desktop=layout==='desktop';
  document.body.dataset.layout=layout;
  document.body.dataset.windowLayout=layout;
  frameElement.width=({desktop:1100,portrait:448,mobile:320})[layout];
  frameElement.height=({desktop:760,portrait:850,mobile:568})[layout];
  const q=s=>document.querySelector(s),click=s=>q(s).click();
  const check=(ok,message)=>{if(!ok)throw Error(layout+' '+message);};
  const tick=()=>new Promise(r=>setTimeout(r,15));
  const ready=async fn=>{for(let i=0;i<80;i++){if(fn())return;await tick();}throw Error(layout+' '+fn);};
  const fits=el=>check(el.clientWidth>0 && el.scrollWidth<=el.clientWidth+1,'宽度 '+el.outerHTML.slice(0,72));
  const set=(el,value)=>{el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));};
`;
const run=(t,imports,testCase,files)=>runLayoutCheck(t,layouts,setup+imports,testCase,files,{waitForFrames:true})
  .then(actual=>assert.deepEqual(actual,layouts.map(()=>'ok')));

test('四类顶栏稳定，新增可区分当前目录、所选目录和叶子，取消保留焦点',systemBrowser,t=>run(t,`
  import {mountMaterials} from './materials.js';
  import {materialCategoryNodeId,materialPackageId} from '../src/material-library.js';`,async()=>{
  const page=q(desktop?'#ljPackagesPage':'[data-page-root=package]');
  if(desktop)q('#ljMapPage').hidden=true;
  page.hidden=false;page.style.cssText='display:flex;flex-direction:column';
  if(!desktop)q('#device').style.cssText='width:100%;height:100vh';
  const layerOrder=['TN','EV','IN','EX'],categories={},packages=[],fragments={};
  for(const layer of layerOrder){
    const spatial=['IN','EX'].includes(layer);
    categories[layer]={id:layer,layer,name:'下辖目录VeryLongName混合长名称'.repeat(4),
      ...(spatial?{spatialKind:'folder'}:{environmentKind:'folder'})};
  }
  categories.fog={id:'fog',name:'雾',layer:'TN',environmentKind:'subject'};
  fragments.fog={id:'fog',categoryId:'fog',title:'雾',regionId:'@any',environmentRole:'base',body:'样例'};
  packages.push({id:materialPackageId('fog'),materialFragmentId:'fog',layer:'TN',hasBody:true,body:'样例'});
  const data={adminNodes:[],places:[],controlGroups:[],layerOrder,packages,materialLibrary:{categories,fragments,regions:{}}};
  const engine={data,normalizeSettings:()=>({masterEnabled:true,layers:{},packages:{},groups:{}}),normalizeTextOverrides:()=>({records:{}}),editableVariantsForPackage:()=>[]};
  const config={extensionUi:{interfaceMode:'author'}},opened=[];
  const ui={layout,state:{page:'package'},engine,bridge:{store:{read:()=>config},session:{}},ask,
    materialEditor:{open:async(host,node,opts)=>{opened.push(opts.creating && node.id);return false;}},
    notify:m=>{throw Error(m);}};
  const browse=mountMaterials(ui);browse.render();
  await ready(()=>q('#ljMaterialsStyle')?.sheet);
  const add=()=>page.querySelector('[data-material-action=add]'),cal=()=>page.querySelector('[data-material-action=realm-calendar]');
  const read=id=>page.querySelector('[data-material-read="'+materialCategoryNodeId(id)+'"]').click();
  const enter=async layer=>{page.querySelector('[data-material-enter="layer:'+layer+'"]').click();await tick();};
  const askHere=async()=>{add().click();await ready(()=>q('dialog.lj-creation-target[open]'));};
  let left;
  for(const theme of ['night','day']){
    applyTheme(theme);
    for(const layer of layerOrder){
      await enter(layer);
      fits(add());fits(cal());
      const x=add().getBoundingClientRect().x;
      left??=x;
      check(Math.abs(left-x)<1 && cal().disabled===['IN','EX'].includes(layer),'切页位置或入口状态');
      read(layer);await tick();
      fits(add());
      await askHere();
      for(const key of ['parent','child','cancel'])fits(q('.lj-creation-target [data-choice='+key+']'));
      click('.lj-creation-target [data-choice=cancel]');await tick();
      check(!opened.length && ui.state.materials.highlighted===materialCategoryNodeId(layer),'关闭不能进入编辑器或清空焦点');
      if(!desktop){click('[data-detail-action=back]');await tick();fits(add());}
    }
  }
  await enter('TN');
  const trigger=q('.lj-mat-filter'),pop=q('.lj-term-filter-menu'),changed=q(desktop?'#pkg10ModifiedOnly':'#packageModifiedOnly');
  const openFilter=async()=>{
    trigger.click();await ready(()=>pop.matches(':popover-open'));
    const box=pop.getBoundingClientRect();
    check(box.left>=0 && box.right<=innerWidth+1 && box.bottom<=innerHeight,'筛选菜单越界 '+JSON.stringify([box.toJSON(),innerWidth,innerHeight,trigger.getBoundingClientRect().toJSON()]));
    fits(pop);fits(changed.closest('label'));
  };
  const pick=async key=>{
    await openFilter();
    (key==='modified'?changed:pop.querySelector('[data-term-filter="'+key+'"]')).click();await tick();
    check(!pop.matches(':popover-open'),'筛选后未收起');
  };
  for(const theme of ['night','day']){
    applyTheme(theme);
    check(!changed.closest('label').offsetWidth && pop.contains(changed),'只看更改仍单独占位');
    await openFilter();trigger.click();await tick();
    check(!pop.matches(':popover-open') && !ui.state.materials.modified,'关菜单误选');
    await pick('total');check(trigger.textContent==='有正文','目录筛选');
    await pick('modified');check(changed.checked && trigger.textContent==='只看更改' && !ui.state.materials.filter,'跨四类应解除目录条件');
    await pick('closed');check(!changed.checked && trigger.textContent==='已关闭','返回目录筛选');
    await pick('');check(!ui.state.materials.source && ui.state.materials.currentId==='layer:TN' && trigger.textContent==='全部','全部应直接回到原目录');
    await pick('modified');await pick('modified');
    check(!ui.state.materials.modified && trigger.textContent==='全部','取消更改筛选');
  }
  read('TN');await tick();
  for(const choice of ['parent','child']){
    await askHere();click('.lj-creation-target [data-choice='+choice+']');await tick();
    check(opened.pop()===(choice==='parent'?'layer:TN':materialCategoryNodeId('TN')),'新增归属 '+choice);
  }
  if(desktop){read('fog');await tick();add().click();await tick();check(opened.pop()==='layer:TN','叶子以当前目录为准');}
  await enter('EV');add().click();await tick();
  check(opened.pop()==='layer:EV','无焦点时应直接使用当前目录');
}));

test('日本在导航分组之前，普通模式、重开和搜索不重复，也不误选上级',systemBrowser,t=>run(t,`
  import {mountRegionMemberPicker} from './region-member-picker.js';`,async()=>{
  const jp={id:'jp0',kind:'country',name:'日本'},nav={id:'ne',kind:'navigation-region',name:'关东',browseOnly:true,hasChildren:true,childCount:1};
  const tokyo={id:'tok',kind:'prefecture',name:'东京都',parentId:'jp0'},host=document.createElement('section');
  document.body.append(host);
  for(const warm of [false,true]){
    const seen=[];
    const catalog={navigationRoot:'root',browsePage:async id=>({items:id==='root'?(warm?[nav,jp]:[nav]):[tokyo]}),
      navigationPath:async id=>id==='tok'?[nav,tokyo]:[]};
    const ui={layout,state:{},engine:{data:{adminNodes:[jp,tokyo]}},bridge:{catalog,store:{read:()=>({})}}};
    const picker=mountRegionMemberPicker(host,ui,{open:true,workspace:true,onChange:ids=>seen.push(ids.join())});
    await ready(()=>q('[data-region-choice=jp0]'));
    const root=q('[data-region-options]'),first=root.querySelector('[data-region-choice]');
    check(first.dataset.regionChoice==='jp0' && root.querySelectorAll('[data-region-choice=jp0]').length===1,'日本重复或落在末尾');
    check(first.closest('[role=group]').contains(q('[data-region-branch=ne]')),'导航区应在日本下面');
    if(!q('[data-region-choice=tok]'))click('[data-region-branch=ne]');
    await ready(()=>q('[data-region-choice=tok]'));click('[data-region-choice=tok]');
    check(seen.join()==='tok' && first.getAttribute('aria-pressed')==='false','下钻误勾全国');
    const search=host.querySelector('input');search.value='日本';search.dispatchEvent(new Event('input',{bubbles:true}));
    await ready(()=>q('[data-region-choice=jp0]')&&!q('[data-region-choice=tok]'));
    click('[data-region-choice=jp0]');check(seen.at(-1)==='tok,jp0','全国未能单独选取');
    picker.destroy();host.replaceChildren();
  }
}));

test('共同环境条件在原表展开和收起，按钮与摘要同步，标题跟随上级',systemBrowser,async t=>run(t,`
  import {createSession} from '../src/session.js';
  import {createBaselineEngine} from '../src/baseline.js';
  import {createBoardRuntime} from '../src/board-runtime.js';
  import {createUserStore} from '../src/storage.js';
  import {createMaterialEditor} from './material-editor.js';`,async()=>{
  const board=createBoardRuntime(await (await fetch('/data/empty-runtime.json')).json(),{id:'local',name:'两地',activationRule:'folder',places:[],materials:[]});
  const mist={id:'mist',name:'雾城',layer:'TN',environmentKind:'folder'};
  board.boardMaterials={fragments:{},categories:{mist},regions:{}};
  const store=createUserStore({mapId:'local',transport:{read:async()=>null,write:async()=>{}}});
  await store.load();
  const session=createSession({store,engine:createBaselineEngine(board)});
  const ui={layout,state:{page:'package'},engine:session.engine,bridge:{session,store},notify:m=>{throw Error(m);}};
  const host=document.createElement('div');document.body.append(host);
  host.style.cssText='position:fixed;inset:0;width:min(720px,100vw);height:90vh';
  await createMaterialEditor(ui).open(host,{layer:'TN'},{creating:true});
  const f=s=>host.querySelector(s);
  const parent=f('[name=parentId]'),expander=f('[data-set-conditions]'),panel=f('[data-rule-block=subject]');
  set(parent,'mist');check(parent.value==='mist'&&f('header strong').textContent.includes('雾城'),'改上级后标题未同步');
  f('[data-wake-mode=auto_regional]').click();
  await ready(()=>q('#lj-material-editor-style')?.sheet && expander.clientWidth>0);
  for(const theme of ['day','night']){
    applyTheme(theme);
    expander.scrollIntoView({block:'center'});
    const scroll=f('.lj-me-scroll'),before=scroll.scrollTop;
    expander.click();await tick();
    check(expander.getAttribute('aria-expanded')==='true' && panel.open,'展开状态');
    const body=scroll.getBoundingClientRect(),summary=panel.querySelector('summary');
    check(expander.getBoundingClientRect().top>=body.top-1 && scroll.scrollTop-before<scroll.clientHeight*.5,'展开后原按钮消失或滚动过远');
    check(summary.getBoundingClientRect().bottom<body.bottom,'摘要看不见 '+JSON.stringify([body.top,body.bottom,before,scroll.scrollTop,expander.getBoundingClientRect().top,summary.getBoundingClientRect().top,summary.getBoundingClientRect().bottom,panel.offsetHeight]));
    check(getComputedStyle(f('[data-me-back]')).borderTopWidth==='1px','缺少返回描边');
    summary.click();await ready(()=>expander.getAttribute('aria-expanded')==='false');
    expander.click();expander.click();check(!panel.open,'再次点击不能收起');
  }
},{'/data/empty-runtime.json':JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'))}));

test('内置十二时辰与八时段逐行对应，切换不产生多余自填项',systemBrowser,t=>run(t,`
  import {openRealmCalendarDialog} from './realm-calendar-editor.js';`,async()=>{
  const raw={regions:{}},spec={cycleMode:'gregorian',clockMode:'twelve_shichen'};
  for(const theme of ['day','night']){
    const pending=openRealmCalendarDialog({doc:document,data:()=>({materialLibrary:raw,worldCalendar:spec}),raw:()=>raw,theme,commit:()=>{throw Error('不应提交');}});
    const form=q('dialog[data-realm-editor] form'),field=name=>form.elements.namedItem(name);
    await ready(()=>q('#lj-realm-calendar-style')?.sheet);
    check(q('[data-inherited-clock]').querySelectorAll('dt').length===12,'沿用的时段没列出');
    set(field('calendarMode'),'gregorian');
    const table=q('[data-clock-table]');
    for(const [mode,labels,first,last] of [
      ['twelve_shichen',[...'子丑寅卯辰巳午未申酉戌亥'].map(c=>c+'时'),'23:00–00:59','21:00–22:59'],
      ['eight_natural',['凌晨','晨','朝','昼','晡','昏','夜','深夜'],'00:00–04:59','22:00–23:59']]){
      set(field('clockMode'),mode);
      const names=[...table.querySelectorAll('dt')].map(n=>n.textContent);
      const times=[...table.querySelectorAll('dd')].map(n=>n.textContent);
      check(names.join()===labels.join() && times[0]===first && times.at(-1)===last,'名称或跨日不符');
      check(!q('[data-period-row]'),'不应另存为作品自定时段');
      [table,...table.querySelectorAll('dl>div')].forEach(fits);
    }
    click('[data-add-period]');set(field('periodName'),'夜');
    check(!q('[data-period-overlap]').hidden,'未提示同名覆盖');
    set(field('clockMode'),'24h');
    check(table.hidden && q('[data-period-overlap]').hidden && field('periodName').value==='夜','切换丢稿或残留');
    click('[data-realm-cancel]');check(!await pending,'取消写入');
  }
}));
