'use strict';

const assert = require('node:assert/strict');
const {run,workFrame} = require('./audit-round48-host.cjs');
const regionCatalog = require('../data/region-pack-source.json').catalogUrl.split('/').at(-1);

const parentId = '0BIGL';
const savedId = 'ZZZZV';
const orphanId = 'ZZZZU';
const missingParent = '@work:round50-audit/upper/p0001';
const knownName = '河原町团地验收稿';
const orphanName = '川崎暂缺上级验收稿';
const independentName = '回声月台独立空间验收稿';
const coordinates = {longitude:139.69494,latitude:35.54044};
const visit = (frame,id) => frame.evaluate(async id => {
  const {ui}=LivingJapanView;
  const node=await ui.bridge.catalog.browseNode(id);
  return ui.locateRegion(node);
},id);
const searchField = frame => frame.locator('#loc10Search:visible, #regionSearch:visible').first();
const detail = frame => frame.locator('[data-browse-detail]:visible').first();
const placeEditor = frame => frame.locator('.lj-place-editor:visible').first();
const anchorView = () => {
  const {center,centerLat,centerLon,longitude,latitude,zoom,level,mode,regionCode,x,y,scale}=LivingJapanView.ui.state.mapView || {};
  return {center,centerLat,centerLon,longitude,latitude,zoom,level,mode,regionCode,x,y,scale};
};

async function personalFixtures(frame) {
  return frame.evaluate(async ({parentId,savedId,orphanId,missingParent,knownName,orphanName,coordinates})=>{
    const {ui}=LivingJapanView, {catalog,store}=ui.bridge;
    const parent=await catalog.resolve(parentId), district=await catalog.browseNode(parent.adminNodeId);
    if (!parent || !district) throw Error('正式包缺河原町团地或所属行政区');
    const at={nameSurfaceVersion:1, originalName:'', type:'具名地点',coordinates,regionCode:parent.regionCode,
      adminNodeId:district.id,adminPath:parent.adminPath || [district.id]};
    await store.update(state=>{
      state.placeEdits||={created:{},overrides:{}};
      state.placeEdits.created[savedId]={...at,name:knownName,parentId};
      state.placeEdits.created[orphanId]={...at,name:orphanName,parentId:missingParent};
    });
    await ui.refresh();
    return {parent:parent.name,districtId:district.id,districtName:district.name};
  },{parentId,savedId,orphanId,missingParent,knownName,orphanName,coordinates});
}

async function saveFromEditor(frame,click,name) {
  const editor=placeEditor(frame);
  await editor.locator('#lj-place-name').fill(name);
  await click(editor.locator('[data-place-edit="save"]'));
  await editor.waitFor({state:'hidden'});
}

async function runCases({page,frame,click,scene,layout}) {
  const setup=await personalFixtures(frame);
  frame=await workFrame(page,layout);
  await scene('A 默认包的 0BIGL 与合成旧存档 ZZZZV 自动归位',async()=>{
    assert.equal(setup.parent,'河原町团地');
    const data=await frame.evaluate(async ({savedId,parentId})=>{
      const {catalog,packages}=LivingJapanView.ui.bridge;
      const node=await catalog.browseNode(savedId);
      const located=await catalog.browseLocation(node);
      return {parent:located.parentId,entry:located.entryId,status:located.status,
        special:node.unassigned ?? null,reserve:packages.manager.getRuntimeSnapshot().manifests.some(p=>p.id==='metro-reserve')};
    },{savedId,parentId});
    assert.deepEqual(data,{parent:parentId,entry:savedId,status:'found',special:null,reserve:false});
    assert.equal(await visit(frame,savedId),true);
    await detail(frame).locator('[data-action="browse-edit"]').waitFor({state:'visible'});
    return {...data,district:setup.districtName};
  });

  await scene('B 带真实落点与幸区的失联点进专槽，并穿透幸区目录查询',async()=>{
    const found=await frame.evaluate(async ({orphanId,districtId})=>{
      const {ui}=LivingJapanView, {catalog}=ui.bridge;
      const entity=await catalog.browseNode(orphanId);
      const location=await catalog.browseLocation(entity);
      const root=await catalog.browsePage(catalog.navigationRoot,{limit:48});
      const tree=root.items.some(node=>node.id===catalog.unassignedId);
      const district=await catalog.browseNode(districtId);
      const opened=await ui.locateRegion(district,{children:true});
      return {slot:location.parentId,entry:location.entryId,upper:entity.unassigned?.parentId,
        admin:entity.unassigned?.adminNodeId,tree,opened};
    },{orphanId,districtId:setup.districtId});
    assert.deepEqual(found,{slot:'00003',entry:orphanId,upper:missingParent,admin:setup.districtId,tree:true,opened:true});
    await searchField(frame).fill(orphanName);
    const result=frame.locator('[data-result="'+orphanId+'"]:visible').first();
    await result.waitFor({state:'visible'});
    assert.match(await result.innerText(),/原上级|未分区/);
    await click(result);
    await detail(frame).locator('[data-action="browse-map"]:enabled').waitFor({state:'visible'});
    return found;
  });

  const changedName=orphanName+'修订';
  await scene('B 用户模式可直接编辑；保存仍保留原上级号和真实落点',async()=>{
    await frame.evaluate(async()=>{
      const {ui}=LivingJapanView;
      if (ui.bridge.interfacePreferences) await ui.bridge.interfacePreferences.setMode('simple');
      else await ui.bridge.store.update(state=>{(state.extensionUi ||= {}).interfaceMode='simple';});
      await ui.refresh();
    });
    assert.equal(await visit(frame,orphanId),true);
    await click(detail(frame).locator('[data-action="browse-edit"]'));
    assert.match(await placeEditor(frame).innerText(),/原上级 .*暂未载入/);
    await saveFromEditor(frame,click,changedName);
    frame=await workFrame(page,layout);
    const saved=await frame.evaluate(id=>LivingJapanView.ui.bridge.store.read().placeEdits.created[id],orphanId);
    assert.equal(saved.name,changedName);
    assert.equal(saved.parentId,missingParent);
    assert.deepEqual(saved.coordinates,coordinates);
    return {parent:saved.parentId,hasCoordinates:true};
  });

  await scene('B 上游作品装入自动归位，停用后返回专槽，恢复启用仍无重复',async()=>{
    await page.evaluate(async ({missingParent,coordinates})=>{
      const {localWorks}=await LivingJapanReady;
      await localWorks.install({mapId:'japan',authorId:'round50-audit',workId:'upper',
        format:'living-japan-author-places',schemaVersion:1,version:1,title:'上游测试作品',
        places:[{id:missingParent,name:'上游测试居所',parentId:'0BIGL',coordinates,regionCode:'14'}]});
    },{missingParent,coordinates});
    const location=async (enabled,target)=>{
      await page.evaluate(async enabled=>{
        const {localWorks}=await LivingJapanReady;
        await localWorks.setWorkEnabled('japan','round50-audit','upper',enabled);
      },enabled);
      frame=await workFrame(page,layout);
      await frame.waitForFunction(async ({id,target})=>{
        const {catalog}=LivingJapanView.ui.bridge;
        return (await catalog.browseLocation(await catalog.browseNode(id))).parentId===target;
      },{id:orphanId,target});
      return target;
    };
    const active=await location(true,missingParent);
    const suspended=await location(false,'00003');
    const ready=await location(true,missingParent);
    const stored=await page.evaluate(async id=>(await LivingJapanReady).store.read().placeEdits.created[id].parentId,orphanId);
    assert.equal(stored,missingParent);
    return {active,suspended,ready,stored};
  });

  let independentId;
  await scene('C 从专槽新增无父无坐标的个人点，存为 00 且可直接打开',async()=>{
    await page.evaluate(async()=>{
      const b=await LivingJapanReady;
      if (b.interfacePreferences) await b.interfacePreferences.setMode('author');
      else await b.store.update(state=>{(state.extensionUi ||= {}).interfaceMode='author';});
      await b.localWorks.setWorkEnabled('japan','round50-audit','upper',false);
    });
    frame=await workFrame(page,layout);
    const opened=await frame.evaluate(async()=>{
      const {ui}=LivingJapanView, {catalog}=ui.bridge;
      await ui.refresh();
      return ui.locateRegion(await catalog.browseNode(catalog.unassignedId),{children:true});
    });
    assert.ok(opened);
    await click(frame.locator('[data-action="browse-add"]:visible').first());
    await placeEditor(frame).waitFor({state:'visible'});
    independentId=await frame.evaluate(()=>LivingJapanView.ui.state.placeEditor.id);
    await saveFromEditor(frame,click,independentName);
    frame=await workFrame(page,layout);
    const saved=await frame.evaluate(async id=>{
      const b=LivingJapanView.ui.bridge, row=b.store.read().placeEdits.created[id];
      return {parentId:row.parentId,coordinates:row.coordinates,regionCode:row.regionCode,
        parent:(await b.catalog.browseLocation(await b.catalog.browseNode(id))).parentId};
    },independentId);
    assert.deepEqual(saved,{parentId:null,coordinates:null,regionCode:'00',parent:'00003'});
    return saved;
  });

  await scene('C 地图同名搜索一击打开无坐标点详情，原视口坐标不跳',async()=>{
    // Put the current point in map history before clearing its coordinates in the region editor.
    await page.evaluate(async ({id,coordinates})=>{
      const b=await LivingJapanReady;
      await b.session.runtime.savePlaceEdit(id,{fields:{coordinates}});
    },{id:independentId,coordinates});
    frame=await workFrame(page,layout);
    await frame.evaluate(()=>LivingJapanView.ui.showPage('map'));
    await frame.locator('[data-map-query]:visible').first().fill(independentName);
    const entry=()=>frame.locator('[data-map-search-row="'+independentId+'"]:visible [data-lj-map="search-choose"]').first();
    await click(entry());
    await frame.waitForFunction(id=>LivingJapanView.ui.state.selected?.id===id,independentId);
    assert.equal(await visit(frame,independentId),true);
    await click(detail(frame).locator('[data-action="browse-edit"]'));
    await click(placeEditor(frame).locator('[data-place-edit="clear-coordinate"]'));
    await click(placeEditor(frame).locator('[data-place-edit="save"]'));
    frame=await workFrame(page,layout);
    await placeEditor(frame).waitFor({state:'hidden'});
    await frame.evaluate(()=>LivingJapanView.ui.showPage('map'));
    const query=frame.locator('[data-map-query]:visible').first();
    await query.fill(independentName);
    const result=frame.locator('[data-map-search-row="'+independentId+'"]:visible [data-lj-map="search-choose"]').first();
    await result.waitFor({state:'visible'});
    const before=await frame.evaluate(anchorView);
    await click(result);
    await frame.waitForFunction(id=>LivingJapanView.ui.state.selected?.id===id,independentId);
    await frame.locator('[data-lj-map="locate-region"]:visible').first().waitFor({state:'visible'});
    const after=await frame.evaluate(anchorView);
    assert.deepEqual(after,before);
    return {stationary:true,showDetails:true};
  });

  await scene('C 词条搜索中的独立地点可直达地区管理',async()=>{
    await frame.evaluate(()=>LivingJapanView.ui.showPage('package'));
    await frame.locator('.lj-material-search input:visible').first().fill(independentName);
    const result=frame.locator('[data-material-unassigned="'+independentId+'"]:visible').first();
    await result.waitFor({state:'visible'});
    assert.match(await result.innerText(),/未分区/);
    await click(result);
    await detail(frame).locator('[data-action="browse-edit"]').waitFor({state:'visible'});
    return {found:true,editorAvailable:true};
  });

  await scene('C 真实标准作者导出再导入，聊天现名与登记别名识别',async()=>{
    const title='无坐标远灯楼验收稿',alias='远灯楼别名测试';
    const data=await page.evaluate(async ({title,alias})=>{
      const b=await LivingJapanReady;
      const key={mapId:'japan',authorId:'round50-audit',workId:'isolated-place'};
      const draft=await b.workshop.create({...key,title:'隔离场所导入验收',version:1});
      await b.workshop.setTarget(draft.key);
      const model=await b.session.runtime.readPlaceEdit(null,{isNew:true});
      const id=model.id;
      await b.session.runtime.savePlaceEdit(id,{isNew:true,writeTarget:model.writeTarget,
        fields:{...model.values,name:title,searchAliases:[alias],parentId:null,coordinates:null}});
      const exported=JSON.parse((await b.workshop.export(draft.key)).json);
      await b.workshop.setTarget(null);
      await b.localWorks.install(exported);
      await b.localWorks.setWorkEnabled(key.mapId,key.authorId,key.workId,true);
      const item=exported.places.find(row=>row.id===id);
      return {id,region:item.regionCode,parent:item.parentId,coordinates:item.coordinates};
    },{title,alias});
    assert.equal(data.region,'00');
    assert.equal(data.parent,null);
    assert.equal(data.coordinates,null);
    const current=await workFrame(page,layout), recalled=[];
    await current.waitForFunction(async id=>Boolean((await LivingJapanView.ui.bridge.catalog.browseNode(id))?.unassigned),data.id);
    for(const name of [title,alias]) {
      await page.locator('#send_textarea').fill('地点：'+name);
      recalled.push(await current.evaluate(async()=>{
        const result=await LivingJapanView.ui.bridge.session.preview(undefined,{calendarContext:true});
        return result?.focusPlace?.id ?? null;
      }));
    }
    await page.locator('#send_textarea').clear();
    assert.deepEqual(recalled,[data.id,data.id]);
    return {...data,recalled};
  });
}

if (!process.env.LJ_R49_REGION_PACKS) throw Error('请指定候选地区包目录');
run({layout:process.argv[2] || 'desktop', theme:process.argv[3] || 'day', kind:'round50-spaces',
  runCases, expectedVersion:'20261206.4', expectedMetroVersion:'SDQ20261206.4', candidateCatalog:regionCatalog})
  .catch(error=>{console.error(error.stack);process.exitCode=1;});
