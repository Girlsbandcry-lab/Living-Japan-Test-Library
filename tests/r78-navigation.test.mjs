import test from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

const layouts=['desktop','portrait','mobile'];
function pageCheck(name,imports,check) {
  test(name,systemBrowser,async t=>{
    const results=await runLayoutCheck(t,layouts,imports,check,{},{waitForFrames:true});
    assert.deepEqual(results,layouts.map(()=>'ok'));
  });
}

pageCheck('地区从列表进入下辖，工具不抢新宿区路径，切换排序和批量挂接仍能回原位',`
  import {loadBaseline,createBaselineEngine} from '../src/baseline.js';
  import {createCatalog} from '../src/catalog.js';
  import {createCanonicalContextPreparer} from '../src/place-identities.js';
  import {createSession} from '../src/session.js';
  import {createWorkflowStore,createWorkflowData,DEMO_IDS as ids} from '../src/workflow-demo-data.js';
  import {createPlaceReadingIndex} from '../src/place-reading.js';
  import {createContextReturn} from './context-return.js';
  import {createMaterialEditor} from './material-editor.js';
  import {createPlaceEditor} from './place-editor.js';
  import {createReader} from './reader.js';
  import {mountBrowser} from './browse.js';
  import {esc,ask} from './dom.js';`, async()=>{
    const layout=new URL(location.href).searchParams.get('layout'),desktop=layout==='desktop',mobile=layout==='mobile';
    document.body.dataset.layout=layout;
    document.body.dataset.windowLayout=layout;
    const q=s=>document.querySelector(s), check=(ok,label)=>{if(!ok)throw Error(layout+' '+label);};
    const wait=async (fn,label)=>{
      for(let i=0;i<150;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}
      check(false,label);
    };
    const {user,fetcher}=createWorkflowData({wrappers:{background:{top:'例',bottom:''}},layout});
    const store=await createWorkflowStore(user),baseUrl='https://workflow.invalid/';
    const {data,textResources}=await loadBaseline(baseUrl,{fetcher,lazyTexts:true,metroNames:{}});
    const catalog=createCatalog({baseData:data,baseUrl,fetcher});
    const prepareUserData=await createCanonicalContextPreparer({data,catalog,index:await catalog.loadIndex(),baseUrl,fetcher});
    await prepareUserData(store.read());
    const session=createSession({engine:createBaselineEngine(data),store,context:()=>({chat:[]}),prepareUserData,textResources});
    await session.start();
    const page=q(desktop?'#ljLocationsPage':'[data-page-root="region"]');
    page.hidden=false;
    if(desktop)page.style.display='block';
    else q('#device').style.cssText='width:100%;height:760px';
    frameElement.height=760;
    const ui={layout,esc,ask,state:{page:'region',browser:{}},engine:session.engine,
      bridge:{session,store,catalog,placeReadingIndex:createPlaceReadingIndex(session.engine.data,store.read())},
      notify:(msg,kind)=>{if(kind==='error')throw Error(msg);},showPage:async()=>true};
    Object.assign(ui,createContextReturn(ui));
    ui.materialEditor=createMaterialEditor(ui);ui.reader=createReader(ui);ui.placeEditor=createPlaceEditor(ui);
    const browse=mountBrowser(ui);
    await browse.locate(await catalog.resolve(ids.court));
    const head=q(desktop?'#loc10ListHead':'#regionCrumb'), strip=head.querySelector('.lj-crumb-strip');
    const row='[data-entity-row="'+ids.court+'"]', drill=row+' .lj-drill-count-button';
    check(q(drill)?.clientWidth>0 && q('[data-browse-detail]'),'下辖行与详情应同时可见');
    check(!q('[data-browse-detail] .lj-drill-count-button'),'详情重复下辖按钮');
    const tools=q('[data-region-head-tools]');
    check(tools.querySelector('.lj-bulk-trigger') && tools.querySelector('[data-action=browse-area-draw]'),'作者工具不齐 '+tools.innerText);
    if(desktop)check(tools.closest('.loc10-pagehead'),'工具应与搜索同排');
    const path=strip.cloneNode(true);
    strip.innerHTML=['地区','关东','东京都','新宿区'].map(text=>'<button type="button" class="lj-crumb-link">'+text+'</button>').join('<span class="lj-crumb-sep">›</span>');
    tools.querySelector('.lj-bulk-trigger').textContent='批量选词条 (34)';
    const box=e=>e.getBoundingClientRect();
    for(const width of desktop?[1240,900]:mobile?[360,320]:[448,380,560]){
      frameElement.width=width;
      for(const theme of ['day','night']){
        document.body.dataset.theme=theme;
        browse.refreshBreadcrumbs();
        check(strip.scrollWidth<=strip.clientWidth+1,'路径被挤 '+width+' '+strip.scrollWidth+'/'+strip.clientWidth);
        for(const e of [head,tools,...tools.children,q(desktop?'.loc10-pagehead':'.region-search')]){
          check(e.clientWidth>0 && e.scrollWidth<=e.clientWidth+1 && e.scrollHeight<=e.clientHeight+1,
            '工具或路径越界 '+width+' '+e.className+' '+e.scrollWidth+'/'+e.clientWidth+' '+e.scrollHeight+'/'+e.clientHeight);
        }
        check(box(tools).right<=box(page).right+1,'工具被裁切');
        check(box(q(drill)).top>=box(head).bottom-1,'路径遮住首行');
      }
    }
    strip.replaceChildren(...path.childNodes);
    q('[data-action=browse-sort]').click();
    await wait(()=>q('[data-action=browse-sort]')?.textContent==='按音序','排序');
    q(drill).click();
    await wait(()=>strip.textContent.includes('林荫庭院') && q('[data-entity-row="'+ids.hall+'"]'),'下辖');
    const back=strip.querySelector('[data-enter="'+ids.city+'"]');
    check(back,'缺少上级');back.click();
    await wait(()=>q(drill),'返回上级');
    q('.lj-bulk-trigger').click();
    await wait(()=>q('.lj-bulk-point'),'批量挂接');
    browse.destroy();
});

pageCheck('词条把目录路径和筛选同排，整组关闭原因可点，长目录可回上级',`
  import {mountMaterials} from './materials.js';
  import {materialCategoryNodeId,materialPackageId} from '../src/material-library.js';`,async()=>{
    const layout=new URL(location.href).searchParams.get('layout'),desktop=layout==='desktop';
    document.body.dataset.windowLayout=layout;
    const q=s=>document.querySelector(s),check=(ok,msg)=>{if(!ok)throw Error(layout+' '+msg);};
    const page=q(desktop?'#ljPackagesPage':'[data-page-root="package"]');
    frameElement.height=780;
    page.hidden=false;
    if(desktop)page.style.cssText='display:flex;flex-direction:column';
    else q('#device').style.cssText='width:100%;height:780px';
    const categories={
      p:{id:'p',name:'传统祭礼与宗教活动',layer:'EV',parentId:null},
      c:{id:'c',name:'北海道与东北地区知名祭典',layer:'EV',parentId:'p'},
      z:{id:'z',name:'北海道神宫例祭',layer:'EV',parentId:'c'},
    };
    const fragments={f:{id:'f',categoryId:'z',title:'祭典',regionId:'@any',body:'文'}};
    const packages=[{id:materialPackageId('f'),materialFragmentId:'f',layer:'EV',body:'文',hasBody:true}];
    const data={layerOrder:['TN','EV','IN','EX'],places:[],adminNodes:[],controlGroups:[],packages,materialLibrary:{regions:{},categories,fragments}};
    const settings={masterEnabled:true,layers:{},groups:{},packages:{}};
    const engine={data,normalizeSettings:s=>s,normalizeTextOverrides:()=>({records:{}}),editableVariantsForPackage:()=>[{body:'文'}]};
    const state={page:'package',materials:{currentId:materialCategoryNodeId('c'),query:'',offset:0,selected:[]}};
    let reason;
    const ui={layout:desktop?'desktop':'portrait',state,engine,ask:async d=>{reason=d;},
      bridge:{session:{},store:{read:()=>({extensionUi:{interfaceMode:'author'},livingJapanSettings:settings})}}};
    const browser=mountMaterials(ui);
    browser.render();
    const sheet=q('#ljMaterialsStyle');if(!sheet.sheet)await new Promise(r=>sheet.addEventListener('load',r,{once:true}));
    const path=q(desktop?'#pkg10Crumbs':'#packageCrumbs'), pill=q('.lj-effective-pill');
    const toggle=q(desktop?'#pkg10CurrentSwitch':'#packageCurrentSwitch'), search=q('.lj-material-search input');
    const header=desktop?q('#pkg10Window .loc10-pagehead'):q('.lj-material-navigation');
    check(path.textContent.includes(categories.c.name),'当前目录 '+path.textContent);
    check(header.contains(path),'路径没有使用搜索行');
    check(!pill.offsetWidth && toggle.offsetWidth>0,'正常开关重复占位');
    for(const width of desktop?[1240,1100,900]:layout==='mobile'?[320,380]:[448,560]){
      frameElement.width=width;
      for(const theme of ['day','night']){
        document.body.dataset.theme=theme;
        check(path.clientWidth>=100 && header.scrollWidth<=header.clientWidth+1,'路径栏越界 '+width+' '+path.clientWidth);
        if(desktop && width>=1100)check(path.clientWidth>=path.scrollWidth-1,'完整路径 '+width+' '+path.clientWidth+'/'+path.scrollWidth);
        check(search.clientWidth>100 && (!desktop || search.clientWidth<=420),'搜索宽度 '+width+' '+search.clientWidth);
        check(toggle.clientHeight>0 && toggle.getBoundingClientRect().right<=header.getBoundingClientRect().right,'开关不可见');
      }
    }
    settings.layers.EV=false;
    browser.render();
    check(pill.offsetWidth>0 && pill.textContent.includes('停用'),'上级已停用');
    pill.click();
    check(reason?.message,'停用原因不可查');
    path.querySelector('button:last-of-type').click();
    await new Promise(r=>setTimeout(r,20));
    check(path.querySelector('b')?.textContent===categories.p.name,'路径不能返回上级');
});
