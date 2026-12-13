import test from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

const imports=`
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
  import {mountMaterials} from './materials.js';
  import {esc,applyTheme} from './dom.js';
`;

test('组合沿用地区三栏或就地展开，成员阅读编辑、主动跳转、两层返回与日夜长名称',systemBrowser,async t=>{
  const layouts=['desktop','portrait','mobile'];
  const result=await runLayoutCheck(t,layouts,imports,async()=>{
    const layout=new URLSearchParams(location.search).get('layout'),desktop=layout==='desktop';
    document.body.dataset.layout=layout;document.body.dataset.windowLayout=layout;
    frameElement.height=desktop?660:layout==='portrait'?890:680;
    frameElement.width=desktop?1020:layout==='portrait'?580:320;
    document.querySelector('#ljLoading')?.remove();
    const page=document.querySelector(desktop?'#ljLocationsPage':'[data-page-root="region"]');
    const terms=document.querySelector(desktop?'#ljPackagesPage':'[data-page-root="package"]');
    for(const el of document.querySelectorAll(desktop?'#ljMapPage,#ljLocationsPage,#ljPackagesPage,#ljDiagnosticsPage,#ljSettingsPage':'[data-page-root]')){
      el.hidden=el!==page;el.classList.toggle('active',el===page);
    }
    const {user,fetcher}=createWorkflowData({wrappers:{background:{top:'例',bottom:''}},layout});
    const others=Array.from({length:50},(_,i)=>{
      const id='U0'+(100+i),name=i?'分馆'+i:'林荫长街'.repeat(12);
      user.placeEdits.created[id]={...user.placeEdits.created[ids.peer],id,name,fullNames:[name]};
      return id;
    });
    const store=await createWorkflowStore(user),baseUrl='https://workflow.invalid/';
    const {data,textResources}=await loadBaseline(baseUrl,{fetcher,lazyTexts:true,metroNames:{}});
    const catalog=createCatalog({baseData:data,baseUrl,fetcher,useWorker:false});
    const prepareUserData=await createCanonicalContextPreparer({data,catalog,index:await catalog.loadIndex(),baseUrl,fetcher});
    await prepareUserData(store.read());
    const session=createSession({engine:createBaselineEngine(data),store,context:()=>({chat:[]}),prepareUserData,textResources});
    await session.start();
    const name='沿河咖啡店与分馆'.repeat(4);
    const {id}=await session.runtime.saveRegionGroup({name,memberIds:[ids.cafe,ids.city,...others]});
    const category={id:'group-weather',name:'林荫风貌',layer:'TN',environmentKind:'subject'};
    const fragment={categoryId:category.id,regionId:id,title:category.name,id:'group-weather-f',conditions:{}};
    await session.runtime.saveEnvironmentEdit({layer:'TN',category,fragments:[fragment],baseId:fragment.id,bodies:[[fragment.id,'例']]});
    const errors=[],by=s=>page.querySelector(s);
    const check=(ok,what)=>{if(!ok)throw Error(what+' '+errors.join('、'));};
    const tick=()=>new Promise(resolve=>setTimeout(resolve,8));
    const wait=async(fn,what)=>{for(let i=0;i<160 && !errors.length;i++){if(fn())return;await tick();}check(false,what);};
    const click=async s=>{await wait(()=>by(s)?.getClientRects().length && !by(s).disabled,'不能点击 '+s);by(s).click();await tick();};
    let calendar,originalReturns=0;
    const ui={layout,esc,state:{page:'region'},get engine(){return session.engine;},
      bridge:{session,store,catalog,placeReadingIndex:createPlaceReadingIndex(session.engine.data,store.read())},
      openRegionCalendar:key=>{calendar=key;},ask:async()=>'cancel',notify:(m,t)=>{if(t==='error')errors.push(m);},
      async refresh(){await session.refresh();await browser.render();ui.placeEditor.render();},
      async locateSavedPlace(key){await browser.locate(await catalog.resolve(key));},
      async showPage(next){
        ui.state.page=next==='packages'?'package':next;
        page.hidden=ui.state.page!=='region';terms.hidden=ui.state.page!=='package';
        if(next==='region')await browser.render();else materials.render();
        ui.renderContextReturn();
        return true;
      }};
    Object.assign(ui,createContextReturn(ui));
    ui.reader=createReader(ui);ui.materialEditor=createMaterialEditor(ui);ui.placeEditor=createPlaceEditor(ui);
    const browser=mountBrowser(ui),materials=mountMaterials(ui);
    const list=by(desktop?'#loc10List':'#regionList'),scroll=desktop?list:list.parentElement;
    const select=key=>'[data-select="'+key+'"]',jump='[data-rg="member"][data-rg-id="'+ids.cafe+'"]';
    await browser.render();
    await browser.locate(await catalog.resolve(ids.hall));
    const origin=ui.state.browser.current;
    check(!by('[data-rg=calendar-home]').hidden && !by('[data-rg=calendar-home]').closest('[data-region-head-tools]'),'历法被当成筛选');
    ui.state.castPlacePick={mode:'anchor'};
    await browser.render();
    check(by('[data-rg=calendar-home]').hidden && !await ui.openRegionGroups(id),'临选进入了组合管理');
    delete ui.state.castPlacePick;
    await browser.render();
    ui.pushContextReturn({sourcePage:'package',activeOnPage:'region',label:'返回原词条',onReturn:()=>{originalReturns++;}});
    await click('.lj-rg-entry');
    const input=by('.lj-rg-search input');input.value='沿河';input.dispatchEvent(new Event('input',{bubbles:true}));
    await click('[data-rg="select"][data-rg-id="'+id+'"]');
    await wait(()=>by(jump),'成员列表未载入');
    check(list===by('.lj-region-groups '+(desktop?'#loc10List':'#regionList')),'没有使用原地区列表');
    check(!by('.lj-rg-channel button[data-rg-channel=EV]') && by('[data-rg-channel=TN]').tabIndex===0,'零项不跳转，数量可键盘访问');
    await click('.lj-rg-channel>span');await click('.lj-rg-path');
    check(!by('[data-browse-detail]') && ui.state.regionGroupView?.id===id && ui.state.page==='region','文字或路径误跳');
    check(getComputedStyle(by('.lj-rg-path')).userSelect==='text','路径不可复制');
    await click('[data-rg=calendar]');check(calendar===id,'地区历法未带上组合');
    ui.bridge.workflowDemo=true;ui.regionGroups.render(true);
    check(!by('[data-rg=calendar]'),'演示时不能操作历法');
    ui.bridge.workflowDemo=false;ui.bridge.interfacePreferences={getMode:()=> 'simple'};
    ui.regionGroups.render(true);
    check(!by('[data-rg=calendar],[data-rg=edit]'),'读者模式不显示作者编辑入口');
    delete ui.bridge.interfacePreferences;
    ui.regionGroups.render(true);
    await click(select(ids.city));
    await wait(()=>by('[data-browse-detail]'),'行政区未显示');
    await click(select(ids.cafe));
    const article=()=>list.closest('.lj-region-groups')?.querySelector('[data-browse-detail]');
    await wait(()=>article()?.textContent.includes('窄柜台'),'未读到成员原正文');
    check(ui.state.regionGroupView?.id===id && by('[data-rg=edit]'),'点名称跳出组合');
    check(ui.state.browser.selectedId===ids.hall && ui.state.selectedId===ids.hall,'组合浏览改写了行政目录或地图选择');
    browser.suspendLayout();await browser.activateLayout();await browser.render();
    await wait(()=>article()?.textContent.includes('窄柜台'),'重新挂载丢失选择');
    check(!article().querySelector('[data-action="browse-delete"],[data-enter]'),'组内见到误跳操作');
    if(desktop)check(article().closest('#loc10DetailBody') && by('.lj-rg-side').offsetWidth,'三栏同屏');
    else check(by(select(ids.cafe)).closest('li').nextElementSibling===article(),'未在本行下展开');
    for(const theme of ['day','night']){
      applyTheme(theme);
      for(const s of ['.lj-region-groups','.lj-rg-main','.lj-rg-body','.lj-rg-summary','.lj-rg-member','.lj-rg-tools','[data-browse-detail]']){
        const el=by(s);check(el?.clientWidth && el.scrollWidth<=el.clientWidth+1,theme+' 溢出 '+s);
      }
    }
    if(!desktop){
      await click('[data-action="browse-collapse-detail"]');
      check(!article() && ui.state.regionGroupView.id===id,'收起未留在组合');
      await click(select(ids.cafe));await wait(()=>article(),'重开成员');
    }
    await click('[data-action=browse-edit]');
    await wait(()=>ui.state.placeEditor?.id===ids.cafe,'编辑目标不是当前成员');
    document.querySelector('[data-place-edit=tab][data-tab=text]').click();
    await wait(()=>document.querySelector('[data-place-field=summary]'),'切换到地点正文页');
    const field=document.querySelector('[data-place-field=summary]');
    field.value='刚修改的简介';field.dispatchEvent(new Event('input',{bubbles:true}));
    await click('[data-rg=edit]');
    check(ui.state.placeEditor?.id===ids.cafe && !by('[data-rg-name]') && field.value==='刚修改的简介','取消离开丢失草稿');
    check(await ui.placeEditor.save(),'保存地点失败');
    await wait(()=>article()?.textContent.includes('刚修改的简介'),'保存后未回原组合');
    await click('[data-rg=next]');await wait(()=>by(select(others.at(-1))),'末页未到达');
    await click('[data-rg=prev]');await wait(()=>by(jump),'上一页未返回');
    await click(select(ids.cafe));await wait(()=>article(),'返回首页未显示详情');
    scroll.scrollTop=95;const top=scroll.scrollTop;
    await click('[data-rg-channel=TN]');await wait(()=>ui.state.page==='package','未查看关联词条');
    check(terms.querySelector('nav[aria-label="词条通道"]').hidden,'查看单一关联时展示了无关分类');
    await ui.manageRegionGroup(id);
    await wait(()=>article() && Math.abs(top-scroll.scrollTop)<2,'管理同组时丢失成员或位置');
    check(by('.lj-rg-search input').value==='沿河','管理组合后搜索丢失');
    check(await ui.triggerContextReturn() && ui.state.page==='package' && ui.state.materials.weatherArea?.groupId===id,'管理后没有返回原词条范围');
    check(await ui.triggerContextReturn() && ui.state.regionGroupView?.id===id,'查看词条后未返回');
    await wait(()=>article() && Math.abs(top-scroll.scrollTop)<2,'词条返回丢失阅读位置');
    await click(jump);
    await wait(()=>ui.state.regionGroupReturn && !ui.state.regionGroupView,'去地区未定位');
    check(await ui.triggerContextReturn(),'缺少返回组合入口');
    await wait(()=>article()?.textContent.includes('窄柜台') && Math.abs(top-scroll.scrollTop)<2,'成员返回丢失选择或滚动');
    check(by('.lj-rg-search input').value==='沿河' && ui.state.regionGroupView?.id===id,'成员返回丢失组合或筛选');
    if(!desktop)await click('[data-rg=list]');
    await click('[data-rg=tree]');
    await wait(()=>ui.state.browser.current===origin && ui.state.browser.selectedId===ids.hall && !ui.state.regionGroupView,'原行政位置丢失');
    check(await ui.triggerContextReturn() && originalReturns===1,'返回成员覆盖了原来的来源');
    check(!errors.length,'出现错误');
  },{},{waitForFrames:true});
  assert.deepEqual(result,layouts.map(()=>'ok'));
});
