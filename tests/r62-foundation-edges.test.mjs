import test from 'node:test';
import assert from 'node:assert/strict';
import {JAPAN_SPATIAL_DIRECTORY} from '../data/materials/japan-spatial-directory.js';
import {MATERIAL_LAYER_LABELS} from '../src/material-catalog.js';
import {parseMaterialLeaves} from '../src/material-leaf-import.js';
import {formatPlaceReference,placeReferenceType} from '../src/place-metadata.js';
import {anchorPlaceHint} from '../src/cast-anchor-place-hints.js';
import {postReplyMaterials} from '../src/cast-post-reply-material.js';
import {createLivingAreaExpansion,renderLivingAreaExpansion} from '../src/living-area-expansion.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';
import {createBaselineEngine} from '../src/baseline.js';
import {createSession} from '../src/session.js';
import {createWorkflowData,createWorkflowStore} from '../src/workflow-demo-data.js';
import {materialCategoryNodeId} from '../src/material-library.js';
import {placeTypeChoices} from '../src/place-type-choices.js';
import {spatialPlaceTypeIndex} from '../src/spatial-place-types.js';
import {buildMaterialsModel} from '../ui/materials.js';
import {materialSummary} from '../ui/material-detail.js';

const longIntro='东站旁新街。'+'长'.repeat(50)+'仍在旧港一侧';
const north={id:'10002',kind:'poi',name:'东站至南口一带',livingAreaRole:'small',typeId:'ex.living-belt.small-belt.dual-core-ittai',summary:longIntro};
const south={id:'10003',kind:'poi',name:'新街一带',livingAreaRole:'small',typeId:'ex.living-belt.small-belt.landmark-shuhen'};
const shop={id:'10004',kind:'poi',name:'白帆',typeId:'in.retail.convenience-super.konbini'};

test('九个生活带分类均只展示名称和可选简介，旧归纳签、上级自定义签及点位短名不能回填',()=>{
  const belts=JAPAN_SPATIAL_DIRECTORY.filter(row=>row.id.startsWith('ex.living-belt'));
  assert.equal(belts.length,9);
  const categories=Object.fromEntries(belts.map(row=>[row.id,{...row,defaultExpansionTag:'旧归纳签'}]));
  categories['ex.living-belt'].expansionTag='上级签';
  for(const {id,name,defaultExpansionTag} of belts) {
    assert.equal(defaultExpansionTag,name);
    for (const data of [{},{materialLibrary:{categories}},{materialLibrary:{categories:{}}}]) {
      for (const fields of [{typeId:id},{typePathIds:['layer:EX',id]},{peer:{materialTypeId:id}}]) {
        const point={name:'旧港',displayType:'旧归纳签',...fields};
        assert.equal(placeReferenceType(point,data),'',id);
        assert.equal(formatPlaceReference(point,'',data),'旧港',id);
        assert.equal(formatPlaceReference(point,longIntro,data),'旧港：'+longIntro);
        assert.equal(anchorPlaceHint(point,data),'');
        assert.equal(anchorPlaceHint({...point,userCreated:true,summary:longIntro},data),longIntro);
      }
    }
  }
  assert.equal(formatPlaceReference({name:'港北',livingAreaRole:'large'},''),'港北');
  assert.equal(formatPlaceReference(shop,''),'白帆（便利店）');
});

test('23 个街景素材的详情、草稿和提示标题共用归纳签，地点类型与搜索候选始终隔离',async()=>{
  const {runtime,user}=createWorkflowData({wrappers:{background:{top:'',bottom:''}}});
  const context={chat:[{is_user:true,mes:'看见巷口的灯杆。'}]};
  const store=await createWorkflowStore(user);
  const session=createSession({store,engine:createBaselineEngine(runtime),context:()=>context});
  const root='ex.streetscape-puzzle',leaf=root+'.street-objects.utility-pole-mirror';
  const tags=JAPAN_SPATIAL_DIRECTORY.filter(row=>row.nodeRole==='material_tag' && row.layer==='EX');
  assert.equal(tags.length,23);
  async function verify(parentTag){
    const {engine}=session,model=buildMaterialsModel(engine),settings=engine.normalizeSettings(store.read().livingJapanSettings);
    const {categories}=engine.data.materialLibrary;
    const index=spatialPlaceTypeIndex(categories), choices=placeTypeChoices(categories);
    for(const {id,name} of tags){
      const expected=parentTag || name;
      const node=model.nodes.get(materialCategoryNodeId(id));
      const summary=materialSummary(node,model,settings,{engine});
      assert.equal(summary.tag,expected,id);
      assert.equal(summary.tagOrigin,parentTag ? id===root?'自定':'继承' : '默认',id);
      assert.equal((await session.runtime.readSpatialSubject(id)).effectiveExpansionTag,expected,id);
      assert.equal(node.package.promptHeading.title,expected,id);
      assert.ok(!index.byId.has(id) && !index.byName.has(name) && !choices.some(c=>c.id===id),id);
    }
  }
  async function edit(id,changes){
    const draft=await session.runtime.readSpatialSubject(id);
    await session.runtime.saveSpatialSubject({...draft,...changes},draft);
  }
  await verify('');
  await edit(root,{expansionTag:'街头一角'});
  await verify('街头一角');
  await edit(leaf,{body:'示例正文。',activationKeywords:['巷口的灯杆'],expansionTag:'街角灯杆'});
  assert.match((await session.preview()).prompt,/【街角灯杆】[^\n]*\n示例正文/);
  await edit(leaf,{expansionTag:''});
  assert.match((await session.preview()).prompt,/【街头一角】[^\n]*\n示例正文/);
});

test('街景素材原位编辑显示继承来源，手填归纳签保存后同步详情和列表',systemBrowser,async t=>{
  const imports=`
    import {createBaselineEngine} from '../src/baseline.js';
    import {createSession} from '../src/session.js';
    import {createWorkflowData,createWorkflowStore} from '../src/workflow-demo-data.js';
    import {materialCategoryNodeId} from '../src/material-library.js';
    import {mountMaterials} from './materials.js';
    import {createMaterialEditor} from './material-editor.js';
  `;
  const results=await runLayoutCheck(t,['desktop','portrait','mobile'],imports,async()=>{
    const layout=new URLSearchParams(location.search).get('layout');
    document.body.dataset.layout=layout;
    frameElement.height=850;
    document.getElementById('ljLoading').remove();
    document.querySelector(layout==='desktop'?'#ljMapPage':'[data-page-root="map"]').hidden=true;
    document.querySelector(layout==='desktop'?'#ljPackagesPage':'[data-page-root="package"]').hidden=false;
    const check=(ok,message)=>{if(!ok)throw Error(message);};
    const {runtime,user}=createWorkflowData({wrappers:{background:{top:'',bottom:''}},layout});
    const root='ex.streetscape-puzzle',leaf=root+'.street-objects.utility-pole-mirror';
    user.materialLibrary.categories[root]={id:root,expansionTag:'路面设施'};
    const store=await createWorkflowStore(user);
    const session=createSession({store,engine:createBaselineEngine(runtime)});
    const ui={layout,state:{page:'package'},bridge:{store,session,catalog:{}},get engine(){return session.engine;},
      showPage:async()=>true,refresh:()=>materials.render(),locateMaterialNode:(...args)=>materials.locate(...args)};
    ui.materialEditor=createMaterialEditor(ui);
    const materials=mountMaterials(ui),id=materialCategoryNodeId(leaf);
    materials.render();
    await materials.locate(id,{editing:true});
    const field=document.querySelector('[data-material-editor] [name="expansionTag"]');
    check(field && !field.value && field.placeholder==='路面设施' && document.querySelector('[data-tag-source]').textContent==='继承上级','显示实际继承签但不写成手填值');
    field.value='巷口设施';
    field.dispatchEvent(new Event('input',{bubbles:true}));
    check(await ui.materialEditor.save(),'街景签保存');
    check(document.querySelector('.lj-mat-head .lj-mat-meta')?.textContent.includes('展开归纳签 · 巷口设施（自定）'),'详情显示更新值');
    document.querySelector('[data-detail-action="back"]')?.click();
    check(document.querySelector('[data-material-read="'+id+'"]')?.textContent.includes('归纳签 · 巷口设施'),'列表展示同一个签');
  },{},{waitForFrames:true});
  assert.deepEqual(results,['ok','ok','ok']);
});

test('大片区的下辖地点按原配额直写简介，其他片区只列名，店铺仍按归纳签汇总',()=>{
  const area={id:'10001',name:'新港',kind:'poi',livingAreaRole:'large',typeId:'ex.living-belt.large-belt.multi-station-belt',related:[]};
  const rows={[area.id]:area};
  for(const point of [north,south,shop]){
    rows[point.id]={...point,related:[{kind:'within',id:area.id}]};
    area.related.push({kind:'contains',id:point.id});
  }
  const data={canonicalPlaceContexts:{rows,aliases:{},adminNodes:{}}};
  for(const memberSummaries of [1,0]){
    const settings={masterEnabled:true,groups:{},peerQuotaScene:'uniform',peerUniformQuota:5,
      placeExpansion:{members:'all',memberSummaries,onlyIntroducedOrFavorite:false}};
    const plan=createLivingAreaExpansion(data,[area.id],settings,{random:()=>0});
    const {text}=renderLivingAreaExpansion(data,plan,[],{diagnostics:{selected:[]}});
    assert.deepEqual(text.split('\n').slice(-3),[
      '  - 东站至南口一带'+(memberSummaries?'：'+longIntro:''),'  - 新街一带','  - 便利店：白帆']);
  }
});

test('发信后的角色生活圈不带生活带分类或空冒号，校验路径不夹入简介',async()=>{
  const home={id:'home',name:'星川公寓'};
  const catalog={get:id=>id===home.id?home:null,related:async()=>[north,south,shop].map(row=>({...row,relationKind:'nearby'}))};
  const {slots,known}=await postReplyMaterials({chat:[{is_user:false,mes:'莉央出门。'}],floorIndex:0,
    anchors:[{name:'莉央',home:{path:home.name,entityId:home.id}}],catalog,data:{}});
  assert.deepEqual(slots.nearby_places.split('\n'),['莉央：','  - 东站至南口一带：'+longIntro,'  - 新街一带','  便利店：白帆']);
  assert.deepEqual([...known.values()],[home.name,north.name,south.name,shop.name]);
});

test('四通道名称与新收稿提示一致，仍能读取旧天气文件夹',async()=>{
  assert.deepEqual(MATERIAL_LAYER_LABELS,{TN:'天气与环境',IN:'场馆与店铺',EX:'街区与户外',EV:'节庆与活动'});
  const leaf={name:'雾.md',text:async()=>'日期：2月\n海雾。'};
  await assert.rejects(parseMaterialLeaves([leaf]),/请选择包含“天气与环境”等通道/);
  const options={mapId:'japan',authorId:'tester',workId:'receipt',title:'测试',version:1};
  for(const folder of ['天气与四季','天气与环境']){
    const result=await parseMaterialLeaves([{...leaf,webkitRelativePath:folder+'/雾.md'}],options);
    assert.equal(result.categories.at(-1).layer,'TN');
    assert.equal(result.fragments[0].body,'海雾。');
  }
});

test('历法独立挂到宿主时日夜不透底，右上角和 Esc 均可退出并保留原设定',systemBrowser,async t=>{
  const results=await runLayoutCheck(t,['desktop','portrait','mobile'],
    "import {openRealmCalendarDialog} from './realm-calendar-editor.js';",async()=>{
    const check=(ok,message)=>{if(!ok)throw Error(message);};
    const host=document.createElement('iframe');
    host.width=String(innerWidth);host.height='740';document.body.append(host);
    const doc=host.contentDocument;
    doc.body.style.cssText='--panel:transparent;--ink:transparent;--editor-bg:transparent';
    let saved=0;
    for(const theme of ['day','night']){
      doc.documentElement.dataset.ljHostTheme=theme;
      const pending=openRealmCalendarDialog({doc,data:()=>({materialLibrary:{regions:{}}}),raw:()=>({}),commit:()=>saved++});
      const style=doc.querySelector('#lj-realm-calendar-style');
      if(!style.sheet)await new Promise((resolve,reject)=>{style.onload=resolve;style.onerror=()=>reject(Error('历法样式未加载'));});
      const dialog=doc.querySelector('dialog[data-realm-editor][open]');
      const close=dialog.querySelector('header [data-realm-close]');
      const select=dialog.querySelector('[name=calendarMode]');
      select.value='custom';select.dispatchEvent(new Event('change',{bubbles:true}));
      const css=element=>host.contentWindow.getComputedStyle(element);
      check(css(dialog).backgroundColor===(theme==='day'?'rgb(250, 249, 245)':'rgb(26, 43, 52)'),theme+' 纸色');
      for(const target of [select,close,...dialog.querySelectorAll('input,textarea,header,footer,.lj-realm-scroll,button')]){
        if(target.getClientRects().length)check(/^rgb\(/.test(css(target).backgroundColor),theme+' 部件穿底 '+target.outerHTML.slice(0,70));
      }
      const box=dialog.getBoundingClientRect(),x=close.getBoundingClientRect();
      check(box.width<=host.contentWindow.innerWidth && x.right>box.right-20 && x.top<box.top+20,'右上角关闭可见');
      if(theme==='day')close.click();
      else {
        const escape=new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true});
        select.dispatchEvent(escape);
        check(escape.defaultPrevented,'Esc 不应退出宿主');
      }
      check(!doc.querySelector('dialog[data-realm-editor]'),'关闭后清掉历法窗口');
      check(!(await pending) && saved===0,'关闭未写入草稿');
    }
  },{},{waitForFrames:true});
  assert.deepEqual(results,['ok','ok','ok']);
});

test('词条实操演示在三端原位编辑、保存与直读，雨天和晴天按切片取舍',systemBrowser,async t=>{
  const imports=`
    import {createBaselineEngine,loadBaseline} from '../src/baseline.js';
    import {createCatalog} from '../src/catalog.js';
    import {createCanonicalContextPreparer} from '../src/place-identities.js';
    import {createSession} from '../src/session.js';
    import {createWorkflowData,createWorkflowStore,DEMO_IDS} from '../src/workflow-demo-data.js';
    import {createWorkflowDriver} from './workflow-actions.js';
    import {workflowChapters} from './workflow-chapters.js';
    import {mountMaterials} from './materials.js';
    import {mountDiagnostics} from './diagnostics.js';
    import {createMaterialEditor} from './material-editor.js';
    import {createReader} from './reader.js';
    import {guideStepsFor,guideStepTarget,openGuideStep} from './guide.js';
  `;
  const results=await runLayoutCheck(t,['desktop','portrait','mobile'],imports,async()=>{
    const layout=new URLSearchParams(location.search).get('layout');
    document.body.dataset.layout=layout;
    frameElement.height=850;
    const check=(ok,message)=>{if(!ok)throw Error(message);};
    const {user,fetcher}=createWorkflowData({wrappers:{background:{top:'示例',bottom:''}},layout});
    const store=await createWorkflowStore(user);
    const baseUrl='https://workflow.invalid/';
    const {data,textResources}=await loadBaseline(baseUrl,{fetcher,lazyTexts:true,metroNames:{}});
    const catalog=createCatalog({baseData:data,baseUrl,fetcher});
    const prepareUserData=await createCanonicalContextPreparer({data,catalog,index:await catalog.loadIndex(),baseUrl,fetcher});
    await prepareUserData(store.read());
    const context={chat:[]};
    const session=createSession({engine:createBaselineEngine(data),store,context:()=>context,prepareUserData,textResources});
    await session.start();
    const bridge={store,session,catalog,get engine(){return session.engine;}};
    const page=name=>document.querySelector(layout==='desktop'?'#lj'+name+'Page':'[data-page-root="'+({Packages:'package',Diagnostics:'diagnostic',Map:'map'})[name]+'"]');
    page('Map').hidden=true;
    document.getElementById('ljLoading').remove();
    const chat=document.createElement('textarea');
    chat.id='send_textarea';document.body.append(chat);
    const errors=[];
    const ui={layout,bridge,state:{page:'package'},get engine(){return bridge.engine;},esc:value=>String(value??''),
      notify:(message,type)=>{if(type==='error')errors.push(message);},
      async showPage(name){
        ui.state.page=name==='packages'?'package':name;
        page('Packages').hidden=ui.state.page!=='package';
        page('Diagnostics').hidden=ui.state.page!=='diagnostic';
        if(ui.state.page==='diagnostic'){diagnostics.render();diagnostics.onShow();}
        return true;
      },
      refresh:()=>materials.render(),locateMaterialNode:(...args)=>materials.locate(...args),
    };
    ui.materialEditor=createMaterialEditor(ui);
    ui.reader=createReader(ui);
    const materials=mountMaterials(ui),diagnostics=mountDiagnostics(ui,{renderInitially:false});
    await ui.showPage('package');materials.render();
    const driver=createWorkflowDriver({bridge,getView:()=>({ui,uiDocument:document}),hostDocument:document,context});
    const steps=id=>workflowChapters(id,'author')[0].steps;
    const [first,...rest]=steps('conditions');
    await driver.perform(first);
    check(document.querySelector('.lj-mat-places')?.textContent.includes('木窗咖啡店'),'详情标出已挂的咖啡店');
    for(const step of steps('packages').filter(s=>['material.edit','material.save'].includes(s.action)))await driver.perform(step);
    check(document.querySelector('[data-base-card] .lj-mat-body')?.textContent.includes('庭院'),'共用正文已保存');
    for(const step of rest){
      await driver.perform(step);
      check(!document.querySelector('dialog[open],.lj-reader-overlay'),'词条不再弹出旧窗');
      if(step.action==='conditions.fill'){
        const hints=guideStepsFor(ui,'conditions').filter(s=>s.page==='package' && s.open==='conditions' && !String(s.target).includes('regionId'));
        check(hints.length>=9 && hints.every(h=>!guideStepTarget(h,driver.find).missing),'词条条件讲解能实际定位到表单字段');
        const row=document.querySelector('[data-slice-row]');
        row.open=false;
        await openGuideStep(ui,hints.find(h=>String(h.target).includes('months')),{document,find:driver.find});
        check(row.open,'引导能展开已有切片，保留编辑中的内容');
      }
      if(step.action==='conditions.save'){
        const saved=await session.runtime.readSpatialSubject(DEMO_IDS.wood);
        check(saved.activationKeywords[0]==='木窗与长桌' && saved.slices[0]?.activationKeywords[0]==='雨天檐下','主体和场内词分别保存');
        check(document.querySelector('[data-slice-card] .lj-mat-body')?.textContent.includes('雨水顺檐口'),'切片正文可读');
      }
      if(step.action==='diagnostic.preview'){
        const {prompt}=session.runtime.getLastPreview();
        check(prompt.includes('雨水顺檐口')===step.params.matched && prompt.includes('靠窗座位朝向庭院'),'两次诊断均保留基底，雨天才取切片');
      }
    }
    check(!errors.length,errors.join('、'));
  },{},{waitForFrames:true});
  assert.deepEqual(results,['ok','ok','ok']);
});
