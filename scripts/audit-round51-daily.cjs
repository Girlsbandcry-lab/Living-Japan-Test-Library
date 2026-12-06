'use strict';

const assert = require('node:assert/strict');
const {workFrame} = require('./audit-round48-host.cjs');

const facilityId = '0BIGL';
const chain = ['ZX510','ZX511','ZX512','ZX513','ZX514','ZX515'];
const editor = frame => frame.locator('.lj-place-editor:visible').first();
const settledScroll = frame => frame.evaluate(() => new Promise(resolve => {
  requestAnimationFrame(() => requestAnimationFrame(resolve));
}));

async function mountPickSample(frame, kind) {
  await frame.evaluate(async kind => {
    const {createNationalMap} = await import(new URL('../src/national-map.js', location.href));
    const surface = document.createElement('section');
    surface.dataset.round51PickFixture = kind;
    Object.assign(surface.style, {
      position:'fixed', inset:'65px 6px auto', height:'232px', zIndex:'10000', background:'var(--paper)',
    });
    document.body.append(surface);
    const rows = ['甲','乙','丙','丁'].map((name,index)=>({
      id:'r51-sample-'+index,
      name:'验收店铺'+name,
      type:'餐饮店',
      kind:'poi',
      coordinates:{x:100,y:100},
      areaName:'川崎市幸区',
      floorLabel:'二楼',
      regionCode:'14',
    }));
    const parent = {
      ...rows[0], id:'r51-sample-office', name:'验收设施', kind:'facility',
      type:'购物中心', childCount:2, mapPriority:'landmark', hasChildren:true,
    };
    const entities = kind==='facility' ? [parent] : kind==='search' ? [] : rows.slice(0,2);
    const staticMap = {bounds:[0,0,900,600],capitalRailVersion:1,land:[],labels:[],railways:[]};
    const renderer = createNationalMap(surface, {
      catalog:{
        projection:()=>({}),
        loadRegion:async()=>({map:staticMap}),
        landOverview:async()=>[],
        viewport:async()=>({entities,anchors:entities}),
        mapDirectChildren:async()=>({parent,members:rows.slice(0,2)}),
      },
    });
    window.round51UnmountDailyPick = () => { renderer.destroy(); surface.remove(); };
    renderer.setTheme(document.body.dataset.theme);
    await renderer.setView({regionCode:'metro',mode:'ultra',scale:620,center:[100,100]});
    if (kind==='search') renderer.setSearchResults(rows);
    renderer.paintLayout({measure:true});
  },kind);
}

async function openLongBreadcrumb(frame, id) {
  const opened = await frame.evaluate(async id=>{
    const {ui,modules}=LivingJapanView;
    const node=await ui.bridge.catalog.browseNode(id);
    return modules.region.locate(node,{openPage:true,children:true});
  },id);
  assert.equal(opened,true,'深层个人目录可进入');
}

const crumbMetrics = track => track.evaluate(node=>({
  offset:node.scrollLeft, end:node.scrollWidth-node.clientWidth, width:node.clientWidth,
  current:node.querySelector('[aria-current="location"]')?.dataset.enter,
}));

async function setMode(frame, mode) {
  await frame.evaluate(()=>LivingJapanView.ui.openSettings('common'));
  const input=frame.locator('select[data-settings-common="interfaceMode"]:visible').first();
  await input.selectOption(mode);
  await frame.waitForFunction(mode=>document.body.dataset.interfaceMode===mode,mode);
}

async function dailyCases({page,frame,click,scene,layout}) {
  await scene('A2 叠点只显示分类，楼宇行保留楼层，搜索叠点仍显示行政区',async()=>{
    const receipts = {};
    for (const kind of ['generic','facility','search']) {
      try {
        await mountPickSample(frame,kind);
        const surface = frame.locator('[data-round51-pick-fixture]');
        const canvas = surface.locator('canvas').first();
        const box = await canvas.boundingBox();
        assert(box?.width>200 && box?.height>150);
        const position = {x:box.width/2,y:box.height/2-(kind==='search'?20:0)};
        await (layout==='mobile'?canvas.tap({position}):canvas.click({position}));
        const list = surface.locator('.lj-map-pick-list');
        const hints = kind==='generic'?[]:Array(kind==='facility'?2:4).fill(kind==='facility'?'二楼':'川崎市幸区');
        const count = kind==='search'?4:2;
        await list.locator('.lj-map-pick-choice').nth(count-1).waitFor({state:'visible'});
        assert.deepEqual(await list.locator('.lj-map-pick-choice .lj-map-row-secondary').allTextContents(),hints);
        assert.equal(await list.locator('.lj-map-pick-choice .lj-place-chip').count(),count);
        receipts[kind]={hints,classificationChips:count};
      } finally {
        await frame.evaluate(()=>{
          window.round51UnmountDailyPick?.();
          delete window.round51UnmountDailyPick;
        });
      }
    }
    return receipts;
  });

  await scene('A3 目录切层贴右，按钮挤宽和跨页保留手动位置，竖版抽屉独立',async()=>{
    await frame.evaluate(async ({facilityId,chain})=>{
      const {ui}=LivingJapanView,{store,catalog}=ui.bridge;
      const parent=await catalog.browseNode(facilityId);
      if(!parent?.regionCode)throw Error('SDQ20261206.4 缺少验收母点');
      await store.update(saved=>{
        const edits=saved.placeEdits ||= {created:{},overrides:{}};
        const created=edits.created ||= {};
        for(const [i,id] of chain.entries()){
          if(created[id])throw Error('Round 51 目录验收号被占用：'+id);
          created[id]={name:i<4?'验收长地名第'+(i+1)+'层河岸活动室与旧式住宅入口':'验收末层 '+(i+1),
            type:'具名地点',nameSurfaceVersion:1,regionCode:parent.regionCode,adminNodeId:parent.adminNodeId,
            parentId:i?chain[i-1]:facilityId};
        }
      });
      await ui.refresh();
    },{facilityId,chain});
    frame=await workFrame(page,layout);
    await openLongBreadcrumb(frame,chain[4]);
    const head=layout==='desktop'?'#loc10ListHead':'#regionCrumb';
    const track=frame.locator(head+' > .lj-crumb-strip');
    const tools=frame.locator(head+' > [data-region-head-tools]');
    const pad=()=>tools.evaluate(node=>{
      const span=node.ownerDocument.createElement('span');
      Object.assign(span.style,{display:'inline-block',width:'50px',flex:'none'});
      span.dataset.round51WidthProbe='';
      node.append(span);
    });
    const first=await crumbMetrics(track);
    assert.equal(first.current,chain[4]);
    assert(first.end>160 && Math.abs(first.end-first.offset)<=1,JSON.stringify(first));
    await pad();
    await settledScroll(frame);
    const squeezed=await crumbMetrics(track);
    assert(squeezed.width<first.width && Math.abs(squeezed.end-squeezed.offset)<=1,JSON.stringify({first,squeezed}));

    await track.evaluate(node=>{node.scrollLeft=Math.floor((node.scrollWidth-node.clientWidth)/3);});
    await settledScroll(frame);
    const manual=await crumbMetrics(track);
    assert(manual.offset>0 && manual.offset<manual.end-30);
    await pad();
    await settledScroll(frame);
    assert.equal((await crumbMetrics(track)).offset,manual.offset,'同路径右槽继续变宽不抢滚动位置');

    await frame.evaluate(()=>LivingJapanView.ui.showPage('settings'));
    await frame.evaluate(()=>LivingJapanView.ui.showPage('region'));
    await settledScroll(frame);
    assert.equal((await crumbMetrics(track)).offset,manual.offset,'跨页后仍可从原位置回看上级');
    let drawer;
    if(layout!=='desktop'){
      await click(frame.locator('#openRegionDrawer:visible'));
      const metrics=await crumbMetrics(frame.locator('#regionDrawerCrumb > .lj-crumb-strip'));
      assert(metrics.width>0 && metrics.end>0 && Math.abs(metrics.end-metrics.offset)<=1,JSON.stringify(metrics));
      await click(frame.locator('#closeRegionDrawer:visible'));
      assert.equal((await crumbMetrics(track)).offset,manual.offset,'打开抽屉只对齐抽屉');
      drawer=metrics;
    }
    await openLongBreadcrumb(frame,chain[3]);
    const newPath=await crumbMetrics(track);
    assert.equal(newPath.current,chain[3]);
    assert(Math.abs(newPath.end-newPath.offset)<=1,JSON.stringify(newPath));
    assert.equal(await frame.locator(head+' .lj-write-target').count(),0);
    return {first,squeezed,manual,newPath,drawer};
  });

  await scene('A4 用户模式保留载入与选包，个人无灰条，作品可切回和对比',async()=>{
    const settingAction=action=>frame.locator('button[data-settings-action="'+action+'"]:visible');
    await setMode(frame,'simple');
    assert.equal(await settingAction('author-drafts').count(),0);
    assert.equal(await settingAction('load-local-work').count(),1);
    assert.equal(await settingAction('choose-local-work').count(),1);

    await setMode(frame,'author');
    await settingAction('author-drafts').waitFor({state:'visible'});
    const openEditor=()=>frame.evaluate(async id=>{
      const {ui}=LivingJapanView;
      const entity=await ui.bridge.catalog.browseNode(id);
      return ui.placeEditor.open(entity,{tab:'data'});
    },facilityId);
    assert.equal(await openEditor(),true);
    await editor(frame).waitFor({state:'visible'});
    assert.equal(await editor(frame).locator('.lj-write-target').count(),0);
    await click(editor(frame).locator('[data-place-edit="cancel"]:visible').first());
    await editor(frame).waitFor({state:'hidden'});

    await frame.evaluate(async id=>{
      const {ui}=LivingJapanView, {store,workshop}=ui.bridge;
      await store.update(saved=>{(saved.placeBodyOverrides ||= {})[id]={main:{placeId:id,body:'个人验收稿用于对比'}};});
      const draft=await workshop.create({authorId:'round51-ui-audit',workId:'chrome',title:'地名布局验收作品',version:1});
      await workshop.setTarget(draft.key);
    },facilityId);
    assert.equal(await openEditor(),true);
    const target=editor(frame).locator('[data-workshop-target="work"]');
    await target.waitFor({state:'visible'});
    assert.match(await target.innerText(),/地名布局验收作品/);
    assert.equal(await target.locator('[data-workshop-compare]').count(),1);
    await click(target.locator('[data-workshop-personal]'));
    await frame.waitForFunction(()=>LivingJapanView.ui.bridge.workshop.getTarget().type==='personal');
    assert.equal(await frame.locator('.lj-write-target:visible').count(),0);
    return {simpleHidesDraft:true,personalBadgeCount:0,hadWorkBadgeAndCompare:true,backToPersonal:true};
  });

  return frame;
}

module.exports={dailyCases};
