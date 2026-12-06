'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {run,workFrame}=require('./audit-round48-host.cjs');

const author='audit-r48', project='ginza-stage';
const facilityId='04B85';
const inheritedId='@work:round48-upstream/ginza-sources/p0001';
const customName='顺和门前小庭';
const workTitle='银座作者工坊验收';

async function sampleSetup(frame) {
  return frame.evaluate(async facilityId=>{
    const {ui}=LivingJapanView,b=ui.bridge, venue=await b.catalog.resolve(facilityId,{regionCode:'metro'});
    if (!venue?.coordinates || !venue.adminNodeId) throw Error('真实样本银座复合体缺少坐标或归属');
    const district=await b.catalog.browseNode(venue.adminNodeId);
    const members=await b.catalog.requestFacilityGroup(facilityId);
    return {mapId:b.board.mapId, district:{id:district.id,name:district.name},coordinates:{longitude:venue.coordinates.longitude,latitude:venue.coordinates.latitude},
      originalName:venue.name,facilityMembers:members.memberIds};
  },facilityId);
}

function publications(sample) {
  function create(authorId,workId,title,pointName,other={}) {
    return {format:'living-japan-author-places',schemaVersion:1,mapId:sample.mapId,title,authorId,workId,version:1,nextPlaceSeq:6,
      places:Array.from({length:5},(_,index)=>({id:`@work:${authorId}/${workId}/p000${index+1}`,
        name:index===0 ? pointName : pointName+(index+1),parentId:sample.district.id,coordinates:sample.coordinates,summary:'真实浏览器内的作品验收样本。'})),...other};
  }
  const base=create('round48-upstream','ginza-sources','银座上游原版','白露拐角庭');
  base.places[0].searchAliases=['白露侧门'];
  base.places[0].fullNames=['银座白露拐角正院'];
  const independent=create('round48-other','ginza-side','银座异族附录','暮杉院子');
  const derived=create('round48-fork','ginza-derivative','银座同源改版','白露改版点',{version:2,lineageId:'round48-upstream/ginza-sources',
    basedOn:{authorId:base.authorId,workId:base.workId,title:base.title,version:base.version}});
  derived.places[0]={...base.places[0],name:'青澄拐角庭',searchAliases:['青澄侧门'],fullNames:['银座青澄拐角正院']};
  derived.places.push({id:facilityId,name:'银座六层街坊验收名',fullNames:['银座六层街坊正名']});
  return {base,independent,derived};
}

async function caseWorks({page,frame,click,scene,layout,sample}) {
  const files=publications(sample);
  let f=frame;
  const current=()=>workFrame(page,layout);
  const openSettings=async ()=>{f=await current();await f.evaluate(()=>LivingJapanView.ui.openSettings('common'));};
  const panel=()=>f.locator('dialog.lj-installed-works[open]');
  const workInput=(file)=>panel().locator(`[data-installed-work=${JSON.stringify(JSON.stringify([file.authorId,file.workId]))}]`);
  async function choose(file) {
    f=await current();
    const item=workInput(file);
    await item.evaluate(node=>node.scrollIntoView({block:'nearest'}));
    await click(item);
    await page.waitForFunction(({authorId,workId})=>{
      const root=[...document.querySelectorAll('#living-japan-viewport iframe')].find(n=>n.offsetWidth);
      const dialog=root?.contentDocument?.querySelector('dialog.lj-installed-works[open]');
      return dialog?.getAttribute('aria-busy')==='false' && [...dialog.querySelectorAll('[data-installed-work]')].some(node=>node.checked && node.dataset.installedWork===JSON.stringify([authorId,workId]));
    }, file,{timeout:45000}).catch(async error=>{
      const view=await page.evaluate(()=>[...document.querySelectorAll('#living-japan-viewport iframe')].filter(n=>n.offsetWidth).map(n=>{
        const d=n.contentDocument, p=d?.querySelector('dialog.lj-installed-works[open]');
        return {page:n.contentWindow?.LivingJapanView?.ui?.state?.page,dialog:!!p,busy:p?.getAttribute('aria-busy'),
          rows:[...p?.querySelectorAll('[data-installed-work]') || []].map(i=>[i.dataset.installedWork,i.checked]),
          notice:p?.querySelector('.lj-work-notice')?.innerText,warning:d?.querySelector('[role=alert]')?.innerText};
      }));
      throw Error(error.message+'，作品面板状态 '+JSON.stringify(view));
    });
    f=await current();
  }
  await scene('已装作品同族互斥、异族并存、重合与顺序',async()=>{
    const setup=await f.evaluate(async files=>{
      const b=LivingJapanView.ui.bridge,results=[];
      const index=await b.localWorks.list();
      const stock=index.maps.find(map=>map.mapId===b.board.mapId).works.find(row=>row.bundled);
      if (!stock) throw Error('现有地图没有内置作品');
      const stored=await b.localWorks.readVersion({type:'places',mapId:b.board.mapId,authorId:stock.authorId,workId:stock.workId,version:stock.version});
      for (const file of files) results.push(await b.localWorks.install(file));
      return {stockCount:stored.places.length,stockKey:[stock.authorId,stock.workId],installed:results};
    },Object.values(files));
    assert.equal(setup.stockCount,605);
    assert.deepEqual(setup.installed,[true,true,true]);
    await openSettings();
    await click(f.locator('[data-settings-action="choose-local-work"]:visible'));
    await choose(files.base);
    await choose(files.independent);
    await panel().getByText(/点位重合较多/).first().waitFor();
    await choose(files.derived);
    await panel().getByText(/已自动替代《银座上游原版》/).waitFor();
    assert.equal(await workInput(files.base).isChecked(),false);
    assert.equal(await workInput(files.base).getAttribute('type'),'radio');
    assert.equal(await workInput(files.independent).isChecked(),true);
    assert.equal(await workInput({authorId:setup.stockKey[0],workId:setup.stockKey[1]}).isChecked(),true);
    const confirmation=await panel().locator('.lj-work-notice').innerText();
    const raise=panel().getByRole('button',{name:'提高《银座异族附录》优先级'});
    await click(raise);
    await page.waitForFunction(()=>[...document.querySelectorAll('#living-japan-viewport iframe')].filter(n=>n.offsetWidth)
      .some(n=>n.contentDocument?.querySelector('dialog.lj-installed-works[open][aria-busy="false"] ol li > span')?.textContent==='银座异族附录'),undefined,{timeout:45000});
    f=await current();
    const order=await panel().locator('ol li > span').allTextContents();
    await click(panel().locator('[data-installed-close]'));
    return {stockCount:setup.stockCount,order,confirmation};
  });
  await scene('作品新名、别名与激活名即搜，屏蔽被覆盖旧名',async()=>{
    f=await current();
    const result=await f.evaluate(async ({id,venue,old})=>{
      const b=LivingJapanView.ui.bridge;const ms=performance.now();
      const expected=[['青澄拐角庭',id],['青澄侧门',id],['银座青澄拐角正院',id],['银座六层街坊正名',venue]];
      const newMatches=[];
      for (const [word,target] of expected) {
        const items=await b.catalog.search(word,{regionCode:'metro',limit:12});
        newMatches.push({word,present:items.some(row=>row.id===target)});
      }
      const oldMatches=await b.catalog.search(old,{regionCode:'metro',limit:24});
      const endToEndMs=performance.now()-ms;
      const preview=method=>new Promise((resolve,reject)=>{
        const start=performance.now();
        b.catalog[method]('青澄侧门',{regionCode:'metro',requestScope:'r48-'+method,onUpdate:event=>{
          if (event.type==='error') reject(Error(event.result.message));
          if (event.type==='first' && event.result.items.some(row=>row.id===id)) resolve({method,first:true,ms:performance.now()-start});
          else if (event.type==='complete') resolve({method,first:false,ms:performance.now()-start});
        }}).catch(reject);
      });
      const early=await Promise.all(['startMapSearch','startTextSearch'].map(preview));
      return {newMatches,oldGhost:oldMatches.some(row=>row.id===venue),endToEndMs,early};
    },{id:inheritedId,venue:facilityId,old:sample.originalName});
    assert(result.newMatches.every(item=>item.present),JSON.stringify(result));
    assert.equal(result.oldGhost,false);
    assert(result.early.every(item=>item.first),JSON.stringify(result.early));
    return result;
  });
  return files;
}

async function personalFixtures(frame,sample) {
  return frame.evaluate(async ({district,coordinates,facilityId,inheritedId})=>{
    const b=LivingJapanView.ui.bridge,r=b.session.runtime;
    const make=async (name,parentId,position=coordinates)=>{
      const draft=await r.readPlaceEdit(null,{isNew:true,parentId});
      await r.savePlaceEdit(draft.id,{isNew:true,writeTarget:draft.writeTarget,fields:{name,parentId,coordinates:position},
        bodies:{[draft.bodyVariants[0].slotKey]:'石阶旁有一盏实验用小灯。'}});
      return draft.id;
    };
    const parent=await make('个人档迁移母点',district.id);
    const child=await make('个人档迁移子点',parent);
    const official=await r.readPlaceEdit(facilityId);
    await r.savePlaceEdit(facilityId,{writeTarget:official.writeTarget,fields:{parentId:district.id}});
    await b.store.update(s=>{
      (s.livingJapanSettings.favoritePlaceIds ||= []).push(inheritedId);
      s.placeBodyOverrides[inheritedId]={main:{body:'继承编号的个人笔记仍在。',placeId:inheritedId}};
      return s;
    });
    return {parent,child};
  },{...sample,facilityId,inheritedId});
}

const availablePanel=f=>f.locator('dialog[data-author-drafts][open],dialog:has([data-draft-action="create"])[open]').first();
async function primaryAsk(frame,click) {
  const choice=frame.locator('dialog[open] [data-choice].primary:visible').last();
  await click(choice);
}

async function caseDraft({page,frame,context,click,scene,layout,sample,personal,original}) {
  let f=frame,key;
  const panel=()=>availablePanel(f);
  const address=(action)=>panel().locator(`[data-draft-action="${action}"]:visible`).first();
  const closePanel=async()=>{
    const close=panel().getByRole('button',{name:'关闭',exact:true});
    if(await close.count()) await click(close.first()); else await page.keyboard.press('Escape');
    await panel().waitFor({state:'hidden'});
  };
  const openPanel=async()=>{
    f=await workFrame(page,layout);
    await f.evaluate(()=>LivingJapanView.ui.openSettings('common'));
    await click(f.locator('[data-settings-action="author-drafts"]:visible'));
    await panel().waitFor();
  };
  await scene('从个人档切入草稿箱，建点、改常驻正文、加专属词条',async()=>{
    await openPanel();
    await click(address('create'));
    const form=f.locator('dialog[open]:has(input[name="authorId"])').last();
    await form.locator('input[name="title"]').fill(workTitle);
    await form.locator('input[name="authorId"]').fill(author);
    await form.locator('input[name="workId"]').fill(project);
    await form.locator('input[name="version"]').fill('1');
    await primaryAsk(f,click);
    await panel().getByText(workTitle,{exact:true}).first().waitFor();
    await click(address('target'));
    await f.waitForFunction(()=>LivingJapanView.ui.bridge.workshop.getTarget().type==='work');
    key=await f.evaluate(()=>LivingJapanView.ui.bridge.workshop.getTarget().key);
    assert(key);
    await click(address('preview'));
    await f.waitForFunction(()=>{
      const failure=LivingJapanView.ui.bridge.workshop.getPreviewError();
      if (failure) throw failure;
      return Boolean(document.querySelector('[data-draft-action="preview"][aria-pressed="true"]'));
    },null,{timeout:45000,polling:150});
    await closePanel();
    const before=await f.evaluate(()=>JSON.stringify(LivingJapanView.ui.bridge.store.read().placeEdits));
    await f.evaluate(id=>LivingJapanView.ui.placeEditor.open(null,{isNew:true,parentId:id}),sample.district.id);
    await f.getByText(/写入：作品草稿/).first().waitFor();
    await f.locator('[data-place-field="name"]:visible').fill(customName);
    await click(f.locator('[data-place-edit="pick"]:visible'));
    await f.locator('[data-position-picker]:visible').waitFor();
    await f.evaluate(position=>LivingJapanView.modules.map.previewPosition(position),sample.coordinates);
    await click(f.locator('[data-lj-map="pick-confirm"]:visible'));
    await click(f.locator('[data-place-edit="tab"][data-tab="text"]'));
    await f.locator('[data-place-body]:visible').fill('电车经过时，庭院的窗格在日光下晃了一下。');
    await click(f.locator('[data-place-edit="save-stay"]:visible'));
    const id=`@work:${author}/${project}/p0001`;
    await f.waitForFunction(async input=>{
      const data=await LivingJapanView.ui.bridge.workshop.read(input.key);
      return data.places.some(row=>row.id===input.id && row.body?.includes('窗格'));
    },{id,key});
    await f.waitForFunction(async id=>{
      const b=LivingJapanView.ui.bridge, failure=b.workshop.getPreviewError();
      if (failure) throw failure;
      return Boolean(await b.catalog.resolve(id,{regionCode:'metro'}));
    },id,{polling:150,timeout:24000});
    const leave=f.locator('[data-place-edit="cancel"]:visible').first();
    if (await leave.count()) {
      await f.locator('[data-place-edit="cancel"]:visible:not(:disabled)').first().waitFor({timeout:45000});
      await click(leave);
    }
    await leave.waitFor({state:'hidden'});
    const add=f.locator(`[data-exclusive-action="create"][data-place-id="${id}"]:visible`).first();
    if (!(await add.count())) {
      const started=await f.evaluate(async id=>{
        const {ui}=LivingJapanView,b=ui.bridge,entity=await b.catalog.resolve(id,{regionCode:'metro'});
        const closing=b.session.runtime.openPlaceExclusiveEditor(entity,null,document,{ask:ui.ask,
          renderWriteTarget:(target,opts)=>ui.writeTargetBadge(target,{...opts,id})});
        return Promise.race([closing.then(value=>({closed:value})),new Promise(resolve=>setTimeout(()=>resolve({name:entity?.name,
          modal:document.querySelector('[data-lj-exclusive-modal] [data-workshop-target]')?.textContent}),350))]);
      },id);
      assert.match(started.modal || '',/写入：作品草稿/,JSON.stringify(started));
    } else await click(add);
    const exclusive=f.locator('[data-lj-exclusive-modal]');
    await exclusive.getByText(/写入：作品草稿/).first().waitFor();
    await exclusive.locator('[data-ex-title], [data-ex-field="title"]').first().fill('庭院验收专属词条');
    await exclusive.locator('[data-ex-body]').fill('入夜时，小灯把影子投到台阶上。');
    await click(exclusive.locator('[data-ex-save]'));
    await exclusive.waitFor({state:'hidden'});
    const stored=await f.evaluate(async ({id,key})=>{
      const b=LivingJapanView.ui.bridge,state=b.store.read(),draft=await b.workshop.read(key);
      return {edits:JSON.stringify(state.placeEdits),personal:Boolean(state.placeExclusiveEntries?.[id]?.length || state.placeBodyOverrides?.[id]),row:draft.places.find(x=>x.id===id)};
    },{id,key});
    assert.equal(stored.edits,before);
    assert.equal(stored.personal,false);
    assert.equal(stored.row.exclusiveEntries[0].id,`@work:${author}/${project}/ex_0001`);
    return {id,exclusiveId:stored.row.exclusiveEntries[0].id,personalWrite:false};
  });
  await scene('救生艇复制与正式移交，子点跟随新父号',async()=>{
    await openPanel();
    for (const mode of ['copy-personal','move-personal']) {
      await click(address('migrate'));
      for (const id of [personal.parent,personal.child]) await click(f.locator(`[data-draft-personal-id="${id}"]:visible`));
      const action=f.locator(`[data-draft-action="${mode}"]:visible`).last();
      await click(action);
      if (mode==='move-personal') await click(f.locator('dialog[open] [data-choice="move"]:visible').last());
      const expectedPresent=mode==='copy-personal';
      await f.waitForFunction(async ({key,personal,expectedPresent})=>{
        const b=LivingJapanView.ui.bridge,s=b.store.read(),file=await b.workshop.read(key);
        return file.places.some(row=>row.name==='个人档迁移子点') && Boolean(s.placeEdits.created[personal.parent])===expectedPresent;
      },{key,personal,expectedPresent});
    }
    const file=await f.evaluate(key=>LivingJapanView.ui.bridge.workshop.read(key),key);
    const parent=file.places.find(row=>row.name==='个人档迁移母点'),child=file.places.find(row=>row.name==='个人档迁移子点');
    assert.match(parent.id,/^@work:/);
    assert.equal(child.parentId,parent.id);
    return {parent:parent.id,child:child.id,personalRowsRemoved:true};
  });
  await scene('草稿校验导出，原生文件选择安装并重新读取',async()=>{
    const downloaded=page.waitForEvent('download',{timeout:30000});
    downloaded.catch(()=>{});
    await click(address('export'));
    await panel().locator('.lj-draft-footer:visible').waitFor({timeout:28000});
    const receiptText=await panel().locator('.lj-draft-footer').textContent();
    assert.match(receiptText,/校验通过/,receiptText);
    const receipt=await downloaded;
    assert.equal(receipt.suggestedFilename(),`${author}__${project}_v1.json`);
    const bytes=fs.readFileSync(await receipt.path());
    const file=JSON.parse(bytes);
    assert(file.places.every(row=>!(/^[U-Z][0-9A-Z]{4}$/).test(row.id)));
    assert(file.places.flatMap(row=>row.exclusiveEntries || []).every(row=>row.id.startsWith('@work:')));
    await closePanel();
    const chooser=page.waitForEvent('filechooser');
    await click(f.locator('[data-settings-action="load-local-work"]:visible'));
    await (await chooser).setFiles({name:receipt.suggestedFilename(),mimeType:'application/json',buffer:bytes});
    await primaryAsk(f,click);
    const installed=await f.evaluate(async file=>{
      const b=LivingJapanView.ui.bridge, index=await b.localWorks.list();
      return Boolean(index.maps.find(map=>map.mapId===file.mapId).works.find(row=>row.authorId===file.authorId&&row.workId===file.workId));
    },file);
    assert.equal(installed,true);
    return {filename:receipt.suggestedFilename(),places:file.places.length,nextPlaceSeq:file.nextPlaceSeq};
  });
  await scene('已装作品导入衍生，旧编号与血统保留',async()=>{
    await openPanel();
    await click(address('import-installed'));
    const select=f.locator('dialog[open] select[name="work"]:visible').last();
    await select.waitFor({timeout:45000});
    await select.selectOption({label:`${original.title} · v${original.version}`});
    await primaryAsk(f,click);
    await click(f.locator('dialog[open] [data-choice="derive"]:visible').last());
    const fields=f.locator('dialog[open]:has(input[name="authorId"])').last();
    await fields.locator('input[name="title"]').fill('本地派生验收作');
    await fields.locator('input[name="authorId"]').fill('r48-local-fork');
    await fields.locator('input[name="workId"]').fill('retained');
    await primaryAsk(f,click);
    await panel().getByText('本地派生验收作',{exact:true}).first().waitFor();
    const data=await f.evaluate(async ()=>{
      const b=LivingJapanView.ui.bridge,draft=b.workshop.list().find(row=>row.authorId==='r48-local-fork');
      return b.workshop.read(draft.key);
    });
    assert.equal(data.lineageId,`${original.authorId}/${original.workId}`);
    assert.equal(data.places[0].id,inheritedId);
    assert.equal(data.basedOn.title,original.title);
    await closePanel();
    await f.evaluate(()=>LivingJapanView.ui.showPage('region'));
    const reset=f.locator('[data-workshop-personal]:visible').first();
    await click(reset);
    await f.getByText('写入：个人存档',{exact:true}).first().waitFor();
    return {lineage:data.lineageId,id:data.places[0].id,source:data.basedOn.title};
  });
  return {key};
}


async function gesture(page,context,layout,points) {
  if (layout==='mobile') {
    const touch=await context.newCDPSession(page);
    const send=(type,touchPoints)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints});
    await send('touchStart',[{x:points[0][0],y:points[0][1],id:6}]);
    for (const [x,y] of points.slice(1)) await send('touchMove',[{x,y,id:6}]);
    await send('touchEnd',[]);
    await touch.detach();
  } else {
    await page.mouse.move(...points[0]);
    await page.mouse.down();
    for (const [x,y] of points.slice(1)) await page.mouse.move(x,y,{steps:6});
    await page.mouse.up();
  }
}

async function caseMap({page,frame:f,context,click,scene,layout,sample,draft}) {
  const areaButton=type=>f.locator(`[data-area-action="${type}"]:visible`).first();
  const tool=f.locator('[data-living-area-draw]');
  const sheet=f.locator('[data-living-area-preview]');
  const canvas=f.locator('.lj-map-surface canvas:visible').first();
  const areaName='银座验收生活带';
  const goDirectory=()=>f.evaluate(async districtId=>{
    const {ui,modules}=LivingJapanView;
    const district=await ui.bridge.catalog.browseNode(districtId);
    await modules.region.locate(district,{openPage:true,children:true});
  },sample.district.id);
  const placements=await f.evaluate(async ({district,coordinates})=>{
    const {ui}=LivingJapanView,b=ui.bridge,rt=b.session.runtime;
    const foreign=await b.catalog.resolve('0F081',{regionCode:'metro'});
    const sibling=foreign.adminNodeId;
    if (!sibling || sibling===district.id) throw Error('不同市区町村样本无法建立');
    const positions={
      one:{...coordinates,longitude:coordinates.longitude-.00019},
      two:{...coordinates,longitude:coordinates.longitude+.00024},
      foreign:coordinates,
    };
    const out={};
    for (const [key,name,parentId] of [['one','框选验收散点甲',district.id],['two','框选验收散点乙',district.id],['foreign','圈内邻区排除验收点',sibling]]) {
      const m=await rt.readPlaceEdit(null,{isNew:true,parentId});
      await rt.savePlaceEdit(m.id,{isNew:true,writeTarget:m.writeTarget,fields:{name,coordinates:positions[key],parentId}});
      out[key]=m.id;
    }
    return out;
  },sample);

  async function openDraw() {
    await goDirectory();
    const started=performance.now();
    const entry=f.locator('[data-action="browse-area-draw"]:visible').first();
    const entryId=await entry.getAttribute('data-id');
    await click(entry);
    try { await tool.waitFor({timeout:45000}); }
    catch (error) {
      const state=await f.evaluate(()=>{
        const {ui,modules}=LivingJapanView;
        const canvas=[...document.querySelectorAll('.lj-map-surface canvas')].find(node=>node.getClientRects().length);
        return {page:ui.state.page,active:modules.map.isLivingAreaDrawing(),view:ui.state.mapView,
          tool:!!document.querySelector('[data-living-area-draw]'),canvas:!!canvas,
          editor:!!ui.state.placeEditor,notice:document.querySelector('#ljRuntimeStatus')?.textContent,
          drawingMode:document.body.classList.contains('lj-living-area-drawing')};
      });
      throw new Error(error.message+' '+JSON.stringify({entryId,elapsed:Math.round(performance.now()-started),state}));
    }
    return Math.round(performance.now()-started);
  }
  async function paint(mode,{shrink=false}={}) {
    await click(areaButton(mode));
    const rect=await canvas.boundingBox();
    assert(rect?.width>=100 && rect.height>=120);
    const geometry=await f.evaluate(async coordinates=>{
      const {ui}=LivingJapanView, projection=ui.bridge.catalog.projection();
      const {projectCoordinates}=await import('../src/catalog.js');
      const marker=projectCoordinates(coordinates,projection), view=ui.state.mapView;
      const element=[...document.querySelectorAll('.lj-map-surface canvas')].find(node=>node.getClientRects().length);
      const rect=element.getBoundingClientRect();
      return {x:rect.width/2+(marker[0]-view.center[0])*view.scale,y:rect.height/2+(marker[1]-view.center[1])*view.scale,
        hud:document.querySelector('[data-living-area-draw]').querySelector('.lj-area-draw-toolbar').getBoundingClientRect().bottom-rect.top};
    },sample.coordinates);
    const {x,y,hud}=geometry;
    const left=shrink ? rect.width*.13 : Math.min(Math.max(10,x-55),rect.width-83);
    const right=shrink ? rect.width*.23 : Math.max(left+45,Math.min(rect.width-10,x+57));
    const top=shrink ? rect.height*.64 : Math.max(14,hud+9,Math.min(y-50,rect.height-85));
    const bottom=shrink ? rect.height*.76 : Math.max(top+34,Math.min(rect.height-13,y+52));
    if (!shrink) assert(x>left && x<right && y>top && y<bottom,JSON.stringify({rect,geometry,left,right,top,bottom}));
    const absolute=([a,b])=>[Math.round(rect.x+a),Math.round(rect.y+b)];
    const points=mode==='box' ? [[left,top],[left+(right-left)/2,top+(bottom-top)/2],[right,bottom]] :
      [[left+8,top],[right-8,top],[right,top+8],[right,bottom-8],[right-8,bottom],[left+8,bottom],[left,bottom-8],[left,top+8],[left+8,top]];
    await gesture(page,context,layout,points.map(absolute));
    await f.waitForFunction(()=>!document.querySelector('[data-area-action="preview"]').disabled);
    const trace = await f.evaluateHandle(omitNativeClick=>{
      const events=[], types=['pointerdown','pointerup','pointercancel','touchstart','touchend','touchcancel','click'];
      let downButton;
      const record=event=>{
        const button=event.target.closest?.('[data-area-action]');
        if (event.type==='pointerdown') downButton=button;
        const detail={type:event.type,pointer:event.pointerType,pointerId:event.pointerId,
          action:button?.dataset.areaAction,target:event.target.tagName,sameButton:button===downButton,
          x:event.clientX,y:event.clientY,disabled:button?.disabled,touchAction:button && getComputedStyle(button).touchAction};
        events.push(detail);
        queueMicrotask(()=>{detail.prevented=event.defaultPrevented;detail.connected=button?.isConnected;});
        if (omitNativeClick && event.type==='click' && button?.dataset.areaAction==='preview' && event.isTrusted &&
            (event.pointerType==='touch' || event.sourceCapabilities?.firesTouchEvents)) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      };
      for (const type of types) document.addEventListener(type,record,true);
      return {events,remove(){for (const type of types) document.removeEventListener(type,record,true);}};
    },layout==='mobile' && process.env.LJ_R48_OMIT_TOUCH_CLICK==='1');
    const confirming=performance.now();
    try {
      await click(areaButton('preview'));
      await sheet.waitFor({timeout:45000});
    } catch (error) {
      const diagnostic=await trace.evaluate(({events})=>{
        const area=document.querySelector('[data-living-area-draw]');
        return {events,tool:area?.innerText,preview:!!area?.querySelector('[data-living-area-preview]'),
          notice:document.querySelector('#ljRuntimeStatus,[role="alert"]')?.textContent,body:document.body.className};
      });
      throw new Error(error.message+' '+JSON.stringify(diagnostic));
    } finally { await trace.evaluate(trace=>trace.remove()); await trace.dispose(); }
    return {...geometry,confirmationMs:Math.round(performance.now()-confirming)};
  }
  async function chooseMembers(ids) {
    const all=sheet.locator('[data-area-all]');
    if (await all.isChecked()) await click(all);
    for (const id of ids) {
      const input=sheet.locator(`[data-area-member="${id}"]`);
      assert.equal(await input.count(),1,`圈内直属候选 ${id}`);
      await input.evaluate(el=>{const detail=el.closest('details');if(detail)detail.open=true;});
      if (!(await input.isChecked())) await click(input);
    }
  }
  const parentOf=id=>f.evaluate(async id=>{
    const b=LivingJapanView.ui.bridge,entity=await b.catalog.resolve(id,{regionCode:'metro'});
    return entity?.parentId || entity?.parents?.[0]?.id;
  },id);
  const readArea=async id=>f.evaluate(async id=>{
    const b=LivingJapanView.ui.bridge;
    return (await b.catalog.resolve(id,{regionCode:'metro'}))?.boundaryGeometry;
  },id);
  const showArea=async id=>f.evaluate(async id=>{
    const {ui}=LivingJapanView,b=ui.bridge, entity=await b.catalog.resolve(id,{regionCode:'metro'});
    await ui.selectEntity(entity,{showMap:true,locate:true});
  },id);
  const savedArea=async name=>f.evaluate(name=>{
    const list=Object.entries(LivingJapanView.ui.bridge.store.read().placeEdits.created);
    return list.find(([,row])=>row.name===name)?.[0];
  },name);
  let area;
  const openAreaEditor=id=>f.evaluate(async id=>{
    const {ui}=LivingJapanView,b=ui.bridge,entity=await b.catalog.resolve(id,{regionCode:'metro'});
    await ui.placeEditor.open(entity);
  },id);
  await scene('地区入口拖拉框收编，保留复合体 150 子店并排除邻区',async()=>{
    const entryMs=await openDraw();
    const projected=await paint('box');
    const candidates=await sheet.locator('[data-area-member]').evaluateAll(rows=>rows.map(row=>row.dataset.areaMember));
    assert(candidates.includes(facilityId));
    assert(!candidates.includes(placements.foreign));
    assert(sample.facilityMembers.every(id=>!candidates.includes(id)));
    await chooseMembers([placements.one,facilityId]);
    const ledger=await sheet.locator('[data-area-ledger]').innerText();
    await click(areaButton('new'));
    await f.locator('[data-place-field="name"]:visible').fill(areaName);
    await click(f.locator('[data-place-edit="save"]:visible'));
    await f.waitForFunction(name=>Object.values(LivingJapanView.ui.bridge.store.read().placeEdits.created).some(row=>row.name===name),areaName);
    area=await savedArea(areaName);
    assert.equal(await parentOf(facilityId),area);
    assert.equal(await parentOf(placements.one),area);
    const membership=await f.evaluate(id=>LivingJapanView.ui.bridge.catalog.requestFacilityGroup(id).then(group=>group.memberIds),facilityId);
    assert.deepEqual([...membership].sort(),[...sample.facilityMembers].sort());
    const polygon=await readArea(area);
    assert.equal(polygon.type,'Polygon');
    assert(polygon.coordinates[0].length>=4);
    return {area,ledger,entryMs,projected,eligible:candidates.length,facilityMembers:membership.length,foreignExcluded:true};
  });
  await scene('随手套索将另一直属点归入已有生活带',async()=>{
    const entryMs=await openDraw();
    const projected=await paint('lasso');
    await chooseMembers([placements.two]);
    await sheet.locator('[data-area-target]').selectOption(area);
    await click(areaButton('existing'));
    await tool.waitFor({state:'hidden'});
    assert.equal(await parentOf(placements.two),area);
    return {member:placements.two,area,entryMs,confirmationMs:projected.confirmationMs};
  });
  async function waitForAreaInk(id, stage) {
    try {
      await f.waitForFunction(id=>[...document.querySelectorAll('canvas[data-living-area-outline]')].some(node=>node.dataset.livingAreaOutline===id),id);
    } catch (error) {
      const data=await f.evaluate(async id=>{
        const {ui,modules}=LivingJapanView;
        const catalog=ui.bridge.catalog, entity=catalog.get(id), view=ui.state.mapView;
        const boundary=entity && await Promise.race([
          catalog.livingAreaBoundary(entity,{purpose:'display'}).catch(error=>({error:error.message})),
          new Promise(resolve=>setTimeout(()=>resolve({timedOut:true}),2000)),
        ]);
        const canvases=[...document.querySelectorAll('.lj-map-surface canvas')].map(node=>{
          const r=node.getBoundingClientRect();
          return {outline:node.dataset.livingAreaOutline,x:r.x,y:r.y,width:r.width,height:r.height,visible:!!node.getClientRects().length};
        });
        return {entity:entity && {id:entity.id,role:entity.livingAreaRole,coordinates:entity.coordinates,
          polygonPoints:entity.boundaryGeometry?.coordinates?.[0]?.length},boundary:boundary &&
          {id:boundary.id,regionCode:boundary.regionCode,bounds:boundary.b,error:boundary.error,timedOut:boundary.timedOut},
          current:ui.state.selected?.id,view,page:ui.state.page,canvases,
          workshop:ui.bridge.workshop?.getTarget(),toolActive:modules.map.isLivingAreaDrawing(),
          editor:ui.state.placeEditor?.id,dialogTitles:[...document.querySelectorAll('dialog[open] h3')].map(node=>node.textContent),
          status:document.querySelector('#ljRuntimeStatus')?.textContent};
      },id);
      throw new Error(error.message+' '+JSON.stringify({id,stage,...data}));
    }
  }
  await scene('选择生活带与聊天子点触发红圈，切走即收起',async()=>{
    await showArea(area);
    await waitForAreaInk(area,'selected');
    await showArea(placements.foreign);
    const input=page.locator('#send_textarea');
    await input.fill('2026年12月18日12点，东京都 中央区 框选验收散点甲。');
    const focus=await f.evaluate(async()=> (await LivingJapanView.ui.bridge.session.preview(undefined,{calendarContext:true}))?.focusPlace?.id);
    assert.equal(focus,placements.one,'聊天只点名子点位');
    await waitForAreaInk(area,'child');
    await input.fill('2026年12月18日12点，东京都 台东区 浅草寺。');
    await f.waitForFunction(id=>![...document.querySelectorAll('canvas[data-living-area-outline]')].some(node=>node.dataset.livingAreaOutline===id),area);
    return {selected:true,byChild:true,removedOnLeave:true};
  });
  await scene('缩圈选中退出散点，恢复原市区町村',async()=>{
    await openAreaEditor(area);
    const started=performance.now();
    await click(f.locator('[data-place-edit="area-draw"]:visible'));
    await tool.waitFor({timeout:45000});
    const entryMs=Math.round(performance.now()-started);
    const projected=await paint('box',{shrink:true});
    const row=sheet.locator(`[data-area-release="${placements.two}"]`);
    assert.equal(await row.count(),1);
    await row.evaluate(el=>{el.closest('details').open=true;});
    await click(row);
    await click(areaButton('apply'));
    await f.locator('[data-place-edit="save"]:visible').waitFor();
    await click(f.locator('[data-place-edit="save"]:visible'));
    await f.waitForFunction(({id,district})=>{
      const s=LivingJapanView.ui.bridge.store.read();
      return s.placeEdits.created[id]?.parentId===district;
    },{id:placements.two,district:sample.district.id});
    assert.equal(await parentOf(placements.two),sample.district.id);
    return {returned:placements.two,parent:sample.district.id,entryMs,confirmationMs:projected.confirmationMs};
  });
  await scene('删除生活带后其余收编点无损退回，复合体子店完整',async()=>{
    await openAreaEditor(area);
    await click(f.locator('[data-place-edit="delete-place"]:visible'));
    await click(f.locator('dialog[open] [data-choice="delete"]:visible').last());
    await f.waitForFunction(id=>!LivingJapanView.ui.bridge.store.read().placeEdits.created[id],area);
    assert.equal(await parentOf(facilityId),sample.district.id);
    assert.equal(await parentOf(placements.one),sample.district.id);
    const members=await f.evaluate(id=>LivingJapanView.ui.bridge.catalog.requestFacilityGroup(id).then(group=>group.memberIds),facilityId);
    assert.deepEqual([...members].sort(),[...sample.facilityMembers].sort());
    return {deleted:area,returned:[facilityId,placements.one],childCount:members.length};
  });
}

async function features({page,frame,context,click,scene,layout,theme}) {
  const sample=await sampleSetup(frame);
  assert.equal(sample.facilityMembers.length,150);
  const works=await caseWorks({page,frame,click,scene,layout,sample});
  frame=await workFrame(page,layout);
  const personal=await scene('原生存档建成个人父子点及继承编号的个人手改',()=>personalFixtures(frame,sample));
  const draft=await caseDraft({page,frame,context,click,scene,layout,sample,personal,original:works.base});
  frame=await workFrame(page,layout);
  await caseMap({page,frame,context,click,scene,layout,theme,sample,draft});
}

async function mapOnly(args) {
  const {frame,scene}=args;
  const sample=await sampleSetup(frame);
  assert.equal(sample.facilityMembers.length,150);
  await scene('将验证用复合体提到原行政区的直属目录',async()=>frame.evaluate(async ({facilityId,parentId})=>{
    const runtime=LivingJapanView.ui.bridge.session.runtime;
    const existing=await runtime.readPlaceEdit(facilityId);
    await runtime.savePlaceEdit(facilityId,{writeTarget:existing.writeTarget,fields:{parentId}});
    return {id:facilityId,parentId};
  },{facilityId,parentId:sample.district.id}));
  await caseMap({...args,sample});
}

async function draftOnly(args) {
  const {frame,scene}=args;
  const sample=await sampleSetup(frame);
  const {base}=publications(sample);
  await frame.evaluate(base=>LivingJapanView.ui.bridge.localWorks.install(base),base);
  const personal=await scene('在隔离存档创建个人父子点',()=>personalFixtures(frame,sample));
  await caseDraft({...args,sample,personal,original:base});
}

async function worksOnly(args) {
  await caseWorks({...args,sample:await sampleSetup(args.frame)});
}

const [layout='desktop',theme='day',kind='features']=process.argv.slice(2);
async function tour({page,scene,out}) {
  const {createHostActions}=require('./audit-round30-host-rounds.cjs');
  process.argv[2]=layout;
  process.env.LJ_TOUR_THEME=theme;
  process.env.LJ_TOUR_OUTPUT_DIR=out;
  await scene('原生互动导览玩家、作者两条主线及隐藏技巧',async()=>{
    const {reportFile}=await require('./audit-round35-tour.cjs')({page,actions:createHostActions({page,endpoint:[],setReply:()=>{}})});
    const report=JSON.parse(fs.readFileSync(reportFile,'utf8'));
    assert.deepEqual(report.issues,[]);
    assert(report.runs.every(row=>row.tipsComplete));
    return {file:path.basename(reportFile),roles:report.runs.map(row=>({role:row.role,steps:row.steps.length,tips:row.tipsComplete}))};
  });
}

if (require.main===module) {
  const packIds=process.env.LJ_R49_REGION_PACKS ? ['common','metro','metro-reserve'] : undefined;
  run({layout,theme,kind,packIds,runCases:({tour,map:mapOnly,draft:draftOnly,works:worksOnly})[kind] || features})
    .catch(error=>{console.error(error.stack);process.exitCode=1;});
}
