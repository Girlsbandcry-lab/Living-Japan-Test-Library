'use strict';

const assert = require('node:assert/strict');
const {workFrame} = require('./audit-round48-host.cjs');

const shop='0BFVL', parent='0BIGL', kinki='0F0G8';
const child='@work:r51child/story/p0001', absentChild='@work:r51orphan/story/p0001';
const childTitle='钟塔密室作品验收地点', absentTitle='近畿孤岛作品验收地点';
const key=a=>JSON.stringify([a,'story']);
const work=(authorId,places,extra={})=>({format:'living-japan-author-places',schemaVersion:2,mapId:'japan',
  authorId,workId:'story',title:authorId,version:1,places,...extra});
const newPlace=(a,name)=>({id:'@work:'+a+'/story/p0001',name,regionCode:'00'});
const entry=(a,name)=>({id:'@work:'+a+'/story/ex_0001',title:name,body:name+'的测试正文。'});

async function setup(page,items) {
  return page.evaluate(async rows=>{
    const {localWorks}=await LivingJapanReady;
    for (const item of rows) {
      const result=await localWorks.install(item.file);
      if (result!==true) throw new Error('验收作品入库失败 '+item.file.authorId);
      if (item.enable) {
        const result=await localWorks.setWorkEnabled(item.file.mapId,item.file.authorId,item.file.workId,true);
        if (!result?.changed) throw new Error('验收作品初次启用失败 '+item.file.authorId);
      }
    }
    return true;
  },items);
}
const resolveOrder=authors=>JSON.stringify(authors);
async function waitOrder(page,authors) {
  await page.waitForFunction(async ({authors})=>{
    const {localWorks}=await LivingJapanReady;
    const index=await localWorks.list();
    const map=index.maps.find(entry=>entry.mapId==='japan');
    const actual=(map?.enabledWorks||[]).map(key=>JSON.parse(key)[0]).reverse();
    return JSON.stringify(actual)===authors;
  },{authors:resolveOrder(authors)});
  return authors;
}

async function workCases({page,frame,click,scene,layout,theme}) {
  const openWorks=async()=>{
    frame=await workFrame(page,layout);
    await frame.evaluate(async()=>{
      const {ui}=LivingJapanView;
      const {openLocalWorkPanel}=await import(new URL('ui/local-work-list.js',ui.bridge.baseUrl));
      await openLocalWorkPanel(ui);
    });
    return frame.locator('.lj-installed-works:visible').first();
  };
  const switchWork=(dialog,a)=>dialog.locator("[data-installed-work='"+key(a)+"']");
  const inspectSite=async(id,findName,toMatch=false)=>{
    frame=await workFrame(page,layout);
    return frame.evaluate(async ({id,findName,toMatch})=>{
      const {bridge}=LivingJapanView.ui, {catalog}=bridge;
      const row=await catalog.browseNode(id);
      const spot=row ? await catalog.browseLocation(row) : null;
      const hits=findName ? await new Promise((resolve,reject)=>{
        let done=false;
        setTimeout(()=>{if (!done) reject(Error('地图搜索未回传'));},6500);
        void catalog.startMapSearch(findName,{regionCode:'13',requestScope:'round51-audit',onUpdate:event=>{
          if(event.type==='complete'){done=true; resolve(event.result.items.some(item=>item.id===id));}
          else if(event.type==='error'){done=true;reject(Error(String(event.result.message)));}
        }}).catch(reject);
      }) : null;
      const preview=toMatch ? await bridge.session.preview([{role:'user',content:findName}]) : null;
      const prompt=preview?.prompt || preview?.text || preview?.output || '';
      return {id:row?.id || null,name:row?.name || null,parent:spot?.parentId || null,sourceParent:row?.unassigned?.parentId || row?.parentId || null,
        search:hits,promptMatched:String(prompt).includes(findName || ''),region:row?.regionCode || null};
    },{id,findName,toMatch});
  };

  await scene('B4 取消冲突保留入库、局部听新、局部听旧、只关撞车旧包',async()=>{
    await setup(page,[
      {file:work('r51c',[newPlace('r51c','独立丙场')]),enable:true},
      {file:work('r51b',[{id:shop,name:'乙作品场馆验收新名',summary:'乙的较低简介',exclusiveEntries:[entry('r51b','乙独有词条')]}]),enable:true},
      {file:work('r51a',[newPlace('r51a','独立甲场')]),enable:true},
      {file:work('r51n',[{id:shop,name:'新作品场馆验收新名',body:'新作品正文',exclusiveEntries:[entry('r51n','新包独有词条')]}])},
    ]);
    await waitOrder(page,['r51a','r51b','r51c']);
    let dialog=await openWorks();
    await click(switchWork(dialog,'r51n'));
    const alert=frame.getByText('地点作品有重叠',{exact:true});
    await alert.waitFor({state:'visible'});
    assert.match(await frame.getByText(/有 1 处地点涉及/).innerText(),/r51b/);
    await click(frame.getByRole('button',{name:'取消',exact:true}).last());
    await waitOrder(page,['r51a','r51b','r51c']);
    await frame.waitForFunction(()=>!document.querySelector('.lj-installed-works')?.matches('[aria-busy="true"]'));
    dialog=await openWorks();
    assert.equal(await switchWork(dialog,'r51n').isChecked(),false);
    await click(switchWork(dialog,'r51n'));
    await click(frame.getByRole('button',{name:'都开，重叠处听新包的',exact:true}));
    const preferred=await waitOrder(page,['r51a','r51n','r51b','r51c']);
    const details=await inspectSite(shop,'新作品场馆验收新名');
    assert.equal(details.name,'新作品场馆验收新名');
    assert.equal(details.search,true,'仍在东京视图时可搜索同板块另一辖区增补');
    const losing=await inspectSite(shop,'乙作品场馆验收新名');
    assert.equal(losing.search,false);
    const terms=await frame.evaluate(id=>LivingJapanView.ui.bridge.session.engine.placeExclusiveEntriesFor(id).map(row=>row.title),shop);
    assert.deepEqual(terms,['新包独有词条']);
    const testChoice=async(label,wanted)=>{
      let dialog=await openWorks();
      await click(switchWork(dialog,'r51n'));
      await waitOrder(page,['r51a','r51b','r51c']);
      dialog=await openWorks();
      await click(switchWork(dialog,'r51n'));
      await click(frame.getByRole('button',{name:label,exact:true}));
      return waitOrder(page,wanted);
    };
    const previous=await testChoice('都开，重叠处听旧包的',['r51a','r51b','r51n','r51c']);
    const replaced=await testChoice('切换为只开这一套',['r51n','r51a','r51c']);
    const finalDialog=await openWorks();
    await click(finalDialog.locator('[data-installed-close]'));
    return {preferred,previous,replaced,details,terms,losingSearch:losing.search};
  });

  await scene('B2 撤正式父点静默隐藏低优子、按高优子保父、停用后恢复',async()=>{
    await setup(page,[
      {file:work('r51child',[{id:child,name:childTitle,parentId:parent,regionCode:'14',body:'子店私密正文'}]),enable:true},
      {file:work('r51hide',[],{withdrawnPlaceIds:[parent]})},
    ]);
    const decide=async (enabled,decision)=>page.evaluate(async ({enabled,decision})=>{
      const {localWorks}=await LivingJapanReady;
      const plan=await localWorks.inspectWorkEnable('japan','r51hide','story');
      const result=await localWorks.setWorkEnabled('japan','r51hide','story',enabled,{decision,conflictToken:plan.conflictToken});
      return {plan,result};
    },{enabled,decision});
    const high=await decide(true,'prefer-new');
    assert.equal(high.result.changed,true);
    assert.deepEqual(high.plan.conflicts.map(row=>row.authorId),['r51child']);
    const hidden=await inspectSite(child,childTitle);
    assert.equal(hidden.id,null);
    assert.equal(hidden.parent,null);
    assert.equal(hidden.search,false);
    const hiddenParent=await inspectSite(parent);
    assert.equal(hiddenParent.id,null);
    await decide(false);
    const restored=await inspectSite(child,childTitle);
    assert.equal(restored.parent,parent);
    assert.equal(restored.search,true);
    await decide(true,'prefer-existing');
    const higherChild=await inspectSite(child,childTitle);
    assert.equal(higherChild.parent,parent);
    const liveParent=await inspectSite(parent);
    assert.equal(liveParent.id,parent);
    await decide(false);
    return {hidden,restored,higherChild,liveParent};
  });

  await scene('C 近畿地理缺件进专槽、列表提供下载入口、上游到齐恢复',async()=>{
    await setup(page,[{file:work('r51orphan',[{id:absentChild,name:absentTitle,parentId:kinki,regionCode:'27',body:'等近畿父点'}],
      {requiredRegionPackIds:['kinki']}),enable:true}]);
    const waiting=await inspectSite(absentChild);
    assert.equal(waiting.parent,'00003');
    assert.equal(waiting.sourceParent,kinki);
    const dialog=await openWorks();
    await dialog.locator('[data-installed-region-pack="kinki"]').waitFor({state:'visible'});
    await click(dialog.locator('[data-installed-region-pack="kinki"]'));
    const pack=page.locator('[data-pack-id="kinki"]:visible').first();
    await pack.waitFor({state:'visible'});
    await click(page.locator('[data-pack-action="close"]:visible').first());
    await setup(page,[{file:work('r51upper',[{id:kinki,name:'近畿原父验收点',regionCode:'27'}]),enable:true}]);
    const returned=await inspectSite(absentChild);
    assert.equal(returned.parent,kinki);
    return {waiting,returned,downloadLink:true,installedSource:'隔离上游作品地点'};
  });

  await scene('C 实际街角储备停用后进专槽，恢复后按原父号自动归位',async()=>{
    const reserve='04BAI', id='@work:r51reserve/story/p0001';
    const initial=await workFrame(page,layout);
    assert.equal(await initial.evaluate(id=>LivingJapanView.ui.bridge.catalog.reserveStatus(id),reserve),'installed');
    await setup(page,[{file:work('r51reserve',[{id,name:'真实储备上级验收场景',parentId:reserve,regionCode:'13'}],
      {requiredRegionPackIds:['metro-reserve']}),enable:true}]);
    const first=await inspectSite(id);
    assert.equal(first.parent,reserve);
    async function toggle(expected) {
      await page.evaluate(async()=>{
        window.round51PreviousViewport=document.getElementById('living-japan-viewport');
        await (await LivingJapanReady).openPackages({focusId:'metro-reserve'});
      });
      await click(page.locator('[data-pack-action="enable:metro-reserve"]:visible'));
      await click(page.locator('[data-pack-action="apply-enabled"]:visible'));
      const applied=await page.waitForFunction(()=>{
        const panel=document.querySelector('#living-japan-region-pack-panel');
        const error=panel.querySelector('.lj-pack-error');
        if (!error.hidden && error.textContent) return {error:error.textContent};
        const apply=panel.querySelector('[data-pack-action="apply-enabled"]');
        const current=document.getElementById('living-japan-viewport');
        if (apply.hidden && current && current!==window.round51PreviousViewport && !current.inert) return {ok:true};
        return false;
      },null,{timeout:60000});
      assert.deepEqual(await applied.jsonValue(),{ok:true});
      assert.equal(await page.evaluate(async()=>(await LivingJapanReady).packManager.getState().packages['metro-reserve'].active),expected);
      frame=await workFrame(page,layout);
      const status=await frame.evaluate(id=>LivingJapanView.ui.bridge.catalog.reserveStatus(id),reserve);
      assert.equal(status,expected?'installed':'uninstalled');
      await click(page.locator('[data-pack-action="close"]:visible').first());
      return inspectSite(id);
    }
    const waiting=await toggle(false);
    assert.equal(waiting.parent,'00003');
    assert.equal(waiting.sourceParent,reserve);
    const restored=await toggle(true);
    assert.equal(restored.parent,reserve);
    return {first,waiting,restored};
  });

  await scene('B1 未装母板块先入库，借日本底图的独立板块只看本板块点位和词条',async()=>{
    const mapId='r51-island';
    const held={...newPlace('r51island','独立板块海风故事点'),coordinates:{longitude:139.7,latitude:35.65}};
    await setup(page,[{file:work('r51island',[{...held,regionCode:mapId,exclusiveEntries:[entry('r51island','海风条件词条')]}],
      {packKind:'board-addon',targetBoardId:mapId,mapId})}]);
    const pending=await page.evaluate(async id=>(await LivingJapanReady).localWorks.inspectWorkEnable(id,'r51island','story'),mapId);
    assert.equal(pending.missingBoard,mapId);
    const original=await inspectSite(held.id);
    assert.equal(original.id,null);
    const dialog=await openWorks();
    await dialog.locator('[data-installed-map]').selectOption(mapId);
    await dialog.locator('[data-installed-board-management]').waitFor({state:'visible'});
    assert.equal(await switchWork(dialog,'r51island').isDisabled(),true);
    await click(dialog.locator('[data-installed-close]'));
    await setup(page,[{file:{format:'living-japan-map',schemaVersion:1,packKind:'standalone-board',targetBoardId:mapId,
      mapId,baseBoardId:'japan',mapName:'隔离验收板块',authorId:'r51island',version:1,places:[]}}]);
    await page.evaluate(async ({id,layout})=>{
      const extension=await LivingJapanReady;
      const result=await extension.localWorks.setWorkEnabled(id,'r51island','story',true);
      if (!result?.changed) throw Error('原来待启用的作品未装入母板块');
      if (!await extension.localWorks.selectBoard(id)) throw Error('未能切到独立板块');
      await extension.setLayout(layout);
    },{id:mapId,layout});
    frame=await workFrame(page,layout);
    // The new board has its own display preferences, so explicitly exercise this run's theme there.
    const themeButton=frame.locator('#themeButton:visible,button[title^="切换明暗"]:visible').first();
    if (await frame.locator('body').getAttribute('data-theme') !== theme) await click(themeButton);
    await frame.waitForFunction(expected=>document.body.dataset.theme===expected,theme);
    const mapTab=frame.locator('button[data-go="map"]:visible').first();
    if (await mapTab.isVisible()) await click(mapTab);
    const visual=frame.locator('.lj-japan-land-reference:visible').first();
    await visual.waitFor({state:'visible',timeout:30000});
    const outline=await visual.evaluate(svg=>[...svg.querySelectorAll('path')].map(path=>path.getAttribute('d').length));
    assert.equal(outline.length,2);
    assert.ok(outline.every(length=>length>100));
    const across=await frame.evaluate(async ({held,shop,parent,mapId})=>{
      const {bridge}=LivingJapanView.ui;
      const item=await bridge.catalog.browseNode(held);
      const japan=await bridge.catalog.browseNode(shop);
      const group=await bridge.catalog.browseNode(parent);
      const entries=bridge.session.engine.placeExclusiveEntriesFor(held).map(row=>row.title);
      const localIndex=await (await bridge.fetcher(new URL('data/national/manifest.json',bridge.baseUrl))).json();
      const outsideText=await bridge.fetcher(new URL('data/materials/japan-metro-places-SDQ20261130-v4.json',bridge.baseUrl));
      return {board:bridge.board.mapId,borrowed:bridge.board.baseBoardId,entry:item?.id || null,
        japan:Boolean(japan || group),terms:entries,regions:localIndex.activeRegionCodes,
        outsideText:outsideText.status,isolated:bridge.baseline.data.isolatedBoardRuntime};
    },{held:held.id,shop,parent,mapId});
    assert.deepEqual(across,{board:mapId,borrowed:'japan',entry:held.id,japan:false,terms:['海风条件词条'],
      regions:[mapId],outsideText:404,isolated:true});
    await page.evaluate(async()=>{await (await LivingJapanReady).localWorks.selectBoard('japan');});
    const back=await inspectSite(held.id);
    assert.equal(back.id,null);
    return {pending,across,back,visualLandAndWaterPaths:outline.length,verifiedLayout:layout,verifiedTheme:theme};
  });
}
module.exports={workCases};
