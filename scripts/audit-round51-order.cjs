'use strict';

const assert = require('node:assert/strict');
const {workFrame} = require('./audit-round48-host.cjs');

const id = 'ZZZY7';
const pointName = '听雨庭堂词条调序验收点';
const first = {id:'pex_round51_order_a',title:'月光照进庭院',body:'R51ORDER_A_SENTENCE。'};
const second = {id:'pex_round51_order_b',title:'雨后庭院有回声',body:'R51ORDER_B_SENTENCE。'};
const editorRows = '.lj-place-editor:visible [data-exclusive-entry]';
const viewerRows = '.lj-reader-overlay:visible [data-place-reading-section="exclusive"] [data-exclusive-entry]';
const visibleOrder = (frame,selector) => frame.locator(selector).evaluateAll(rows => rows.map(row=>row.dataset.exclusiveEntry));

async function orderCases({page,frame,click,scene,layout,report}) {
  const original = [first.id,second.id], reversed = [...original].reverse();
  let districtName;
  const editor = f=>f.locator('.lj-place-editor:visible').first();
  const detail = f=>f.locator('[data-browse-detail]:visible').first();
  async function edit(f) {
    const located=await f.evaluate(async id=>{
      const {ui}=LivingJapanView;
      const entity=await ui.bridge.catalog.browseNode(id);
      return ui.locateRegion(entity);
    },id);
    assert.equal(located,true);
    await click(detail(f).locator('[data-action="browse-edit"]'));
    await click(editor(f).locator('[data-place-edit="tab"][data-tab="text"]'));
    await f.locator(editorRows).last().waitFor({state:'visible'});
  }
  async function waitOrder(f,wanted) {
    await f.waitForFunction(({editorRows,wanted})=>{
      return [...document.querySelectorAll(editorRows.replace(':visible',''))]
        .filter(row=>row.getClientRects().length).map(row=>row.dataset.exclusiveEntry).join()===wanted.join();
    },{editorRows,wanted});
    assert.deepEqual(await visibleOrder(f,editorRows),wanted);
  }

  await scene('A1 真实编辑列表上移只写顺序，暂停恢复后仍照排',async()=>{
    districtName=await frame.evaluate(async ({id,pointName,first,second})=>{
      const {ui}=LivingJapanView, {catalog}=ui.bridge;
      const parent=await catalog.resolve('0BIGL');
      const district=parent?.adminNodeId && await catalog.browseNode(parent.adminNodeId);
      if (!parent || !district) throw Error('8964 资料缺少正式父点 0BIGL 或所属行政区');
      await ui.bridge.interfacePreferences?.setMode?.('author');
      await ui.bridge.store.update(saved=>{
        (saved.extensionUi ||= {}).interfaceMode = 'author';
        saved.placeEdits.created[id]={name:pointName,nameSurfaceVersion:1,type:'具名地点',regionCode:parent.regionCode,
          coordinates:{longitude:139.69494,latitude:35.54044},parentId:parent.id,
          adminNodeId:district.id,adminPath:parent.adminPath || [district.id]};
        (saved.placeExclusiveEntries||={})[id]=[first,second];
      });
      await ui.refresh();
      return district.name;
    },{id,pointName,first,second});
    frame=await workFrame(page,layout);
    await edit(frame);
    await waitOrder(frame,original);
    const before=await frame.evaluate(id=>LivingJapanView.ui.bridge.store.read().placeExclusiveEntries[id],id);
    await click(frame.locator(editorRows+'[data-exclusive-entry="'+second.id+'"] [data-exclusive-action="move-up"]'));
    await waitOrder(frame,reversed);
    const after=await frame.evaluate(async id=>{
      const saved=await fetch('/user/files/living-japan-user-data.json',{cache:'no-store'}).then(r=>r.json());
      return {order:saved.placeExclusiveOrder?.[id],rows:saved.placeExclusiveEntries?.[id]};
    },id);
    assert.deepEqual(after,{order:reversed,rows:before});
    for (const paused of [true,false]) {
      await click(frame.locator(editorRows+'[data-exclusive-entry="'+second.id+'"] [data-exclusive-action="toggle"]'));
      await frame.waitForFunction(({id,entry,paused})=>{
        const item=LivingJapanView.ui.bridge.store.read().placeExclusiveEntries[id]?.find(row=>row.id===entry);
        return (item?.enabled===false)===paused;
      },{id,entry:second.id,paused});
      await waitOrder(frame,reversed);
    }
    return {before:original,after:reversed,unchangedEntries:before.length,pausedAndRestored:true};
  });

  await scene('A1 8964 冷重开，编辑、独立阅读、宿主宏正文严格同序',async()=>{
    const writesBefore = report.nativeWrites?.length || 0;
    await page.reload({waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.LivingJapanReady,null,{timeout:60000});
    await page.evaluate(async layout=>{
      const bridge=await LivingJapanReady;
      await bridge.open({offerTour:false});
      await bridge.setLayout(layout);
    },layout);
    frame=await workFrame(page,layout);
    await edit(frame);
    await waitOrder(frame,reversed);
    assert.equal(await frame.evaluate(()=>LivingJapanView.ui.placeEditor.requestLeave({returnToSource:true})),true);
    const opened = await frame.evaluate(async id=>{
      const {ui}=LivingJapanView;
      const entity=await ui.bridge.catalog.resolve(id);
      return ui.openReader(entity);
    },id);
    assert.equal(opened,true);
    await frame.locator(viewerRows).last().waitFor({state:'visible'});
    assert.deepEqual(await visibleOrder(frame,viewerRows),reversed);
    await click(frame.locator('.lj-reader-overlay:visible [data-reader="close"]'));
    const outcome=await page.evaluate(async ({id,pointName,first,second,districtName})=>{
      const bridge=await LivingJapanReady;
      const input=document.querySelector('#send_textarea');
      // The booted workspace can hold the previous host chat array after a host chat switch.
      const value=input?.value, chat=bridge.context.chat;
      const testMessage={name:'隔离验收',is_user:true,is_system:false,mes:'地点：'+districtName+'·'+pointName};
      if (input) input.value='';
      chat.push(testMessage);
      try {
        const runtime=bridge.session.runtime;
        await runtime.handleGeneration('normal',{},false);
        const prompt=runtime.expandMacro();
        const diagnostics=runtime.getLastDiagnostics();
        const actual=runtime.getLastActualInjection();
        const settings=await runtime.readSettings();
        const candidates=await bridge.catalog.activationCandidates([testMessage.mes]);
        return {route:diagnostics?.route,direct:diagnostics?.placeMatch?.directPlaceIds || [],
          gate:diagnostics?.gate?.reason,stopReason:diagnostics?.placeMatch?.stopReason || diagnostics?.reason,
          error:diagnostics?.error || actual?.error, candidate:candidates.some(row=>row.id===id),
          currentUserEntries:bridge.session.engine.collectChannelEntries([testMessage],'EX',1,'normal',settings).map(row=>row.source),
          actualStatus:actual?.status,
          order:diagnostics?.placeExclusiveEntries?.selected?.filter(row=>row.placeId===id).map(row=>row.id),
          positions:[prompt.indexOf(second.body),prompt.indexOf(first.body)]};
      } finally {
        const slot=chat.indexOf(testMessage);
        if(slot!==-1)chat.splice(slot,1);
        if(input)input.value=value;
      }
    },{id,pointName,first,second,districtName});
    assert.equal(outcome.route,'macro');
    assert.deepEqual(outcome.order,reversed,'宿主宏地点识别与正文位置 '+JSON.stringify(outcome));
    assert.ok(outcome.positions[0]>=0 && outcome.positions[0]<outcome.positions[1],'宏展开正文没有按保存顺序进入');
    return {route:outcome.route,direct:outcome.direct,order:outcome.order,positions:outcome.positions,
      coldRestart:true,readOrder:reversed,nativeWritesBeforeRestart:writesBefore};
  });
  return frame;
}

module.exports = {orderCases};
