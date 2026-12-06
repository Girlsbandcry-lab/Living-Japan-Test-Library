'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function instrument(source) {
  const entry='function render() {',end='paintedView = { center: [...center], scale };';
  if(!source.includes(entry)||!source.includes(end))throw Error('缺少正式地图绘制观测点');
  if(process.argv.includes('--group-roles')){
    source=source.replace('const paintLabel = label => {',"const paintLabel = label => { if(showLabel(label) && label.entity)(window.__roleLabels ||= []).push({id:label.entity.id,text:label.text,...label.rect});");
    source=source.replace('function render() {','function render() {window.__roleLabels=[];');
  }
  return source.replace(entry,entry+`
    window.__inspectView=()=>({view:getView(),ready:readingView===null&&pendingRefresh===null,active:layoutActive,w:width,h:viewportHeight});
    window.__memberMap=()=>({view:getView(),route:route.map(r=>r?.id),theme,w:width,h:viewportHeight,
      groups:capitalClusters.map(c=>({x:c.x,y:c.y,count:c.members.length,chip:!!c.w,ids:c.members.map(e=>e.id)})).concat(capitalMarkers.filter(m=>m.number && m.group).map(m=>({x:m.number.x,y:m.number.y,count:m.group.length,chip:true,ids:m.group.map(e=>e.id)}))),
      markers:capitalMarkers.filter(m=>m.named).map(m=>({id:m.entity.id,name:m.entity.name,x:m.x,y:m.y,star:!!favoriteOf(m.entity),body:!!bodyOf(m.entity),badge:m.badge?{x:m.badge.x,y:m.badge.y}:null,group:m.group?.map(e=>e.id)})),
      labels:labelHits.map(l=>({id:l.entity.id,x:(l.left+l.right)/2,y:(l.top+l.bottom)/2})),pick:pickState?.kind});
    window.__memberXY=async id=>xy(await catalog.resolve(id));
    window.__memberBlank=()=>{const rect=canvas.getBoundingClientRect();
      for(let y=viewportHeight*.35;y<viewportHeight*.7;y+=24)for(let x=width*.25;x<width*.65;x+=24){
        if(!hit([x,y]) && document.elementFromPoint(rect.left+x*rect.width/width,rect.top+y*rect.width/width)===canvas)return {x,y};
      }
    };
  `).replace(end,end+`
    window.__paintProbe.records.push({center:[...center],scale,mode});if(window.__paintProbe.records.length>120)window.__paintProbe.records.shift();
  `);
}
async function measure({out,page,f,aim,setFull,modules,layout}) {
  if(process.argv.includes('--group-roles'))return require('./capital-member-roles.cjs').check({out,page,f,aim,setFull,layout});
  const mobile=layout==='mobile', canvas=f.locator('.lj-map-surface canvas:visible').first();
  const report={layout,viewport:page.viewportSize(),modules,scenes:[]};
  const last=()=>f.evaluate(()=>__memberMap());
  const readRows=()=>f.locator('.lj-map-pick-list:visible .lj-map-pick-row').evaluateAll(ns=>ns.map(n=>({id:n.dataset.id,name:n.querySelector('.lj-map-pick-name')?.textContent})));
  async function centerOn(id,scale) {
    const center=await f.evaluate(id=>__memberXY(id),id);
    await aim({center,mode:'ultra',scale});
  }
  async function tap(p,double=false) {
    const target=await canvas.evaluate((n,p)=>{const v=__memberMap(),r=n.getBoundingClientRect();
      const x=p.x/v.w*r.width,y=p.y/v.w*r.width;
      const top=document.elementFromPoint(r.left+x,r.top+y);
      return {x:x/r.width,y:y/r.height,hit:top===n,covered:top?.outerHTML.slice(0,120)};
    },p);
    assert.ok(target.hit,JSON.stringify(target));const rect=await canvas.boundingBox();
    const x=rect.x+target.x*rect.width,y=rect.y+target.y*rect.height;
    if(mobile) {
      await page.touchscreen.tap(x,y);
      if(double){await page.waitForTimeout(100);await page.touchscreen.tap(x,y);}
    } else if(double)await page.mouse.dblclick(x,y);
    else await page.mouse.click(x,y);
    await page.waitForTimeout(300);
  }
  async function cameraShot(title,keep) { if(keep)await page.screenshot({path:path.join(out,title+'.png')}); }
  async function target(id,part) {
    const s=await last();const row=(part==='name'?s.labels:s.markers).find(m=>m.id===id);
    assert.ok(row,'找不到已画'+id+' '+part+' '+JSON.stringify(s).slice(0,1000));return part==='badge'?row.badge:row;
  }
  async function close() {const close=f.locator('.lj-map-pick-list:visible .lj-map-pick-close');if(await close.count())await close.click();}
  async function save(){fs.writeFileSync(path.join(out,'母楼与同址点击-'+layout+'.json'),JSON.stringify(report,null,2));}
  async function pick(id) {
    const button=f.locator('.lj-map-pick-list:visible [data-focus-key="entity-'+id+'"]');
    await button[mobile?'tap':'click']();await f.waitForFunction(id=>__memberMap().view.selectedId===id,id,{timeout:6000});
  }
  const desktop=layout==='desktop';
  await setFull(true);
  for (const [id,name] of [['08YXG','旧古河庭园'],['07TH9','涩谷中心街']]) {
    for(const scale of [155,620]) {
      await centerOn(id,scale);const p=await target(id,'circle');await tap(p);
      const state=await last();assert.equal(state.view.selectedId,id);
      let rows=await readRows();
      if(id==='08YXG'){if(!rows.length){await tap(await target(id,'circle'));rows=await readRows();}
        assert.ok(rows.length>0,'母体须能打开下属');}
      let via='地图清单';
      if(id==='07TH9') via='街区地名与地点卡';
      report.scenes.push({name,scale,selected:state.view.selectedId,circle:[p.x,p.y],via,members:rows});
      await cameraShot(name+'-母体与清单-'+layout,desktop && scale===155 && id==='08YXG');await close();await save();
    }
  }
  await centerOn('08YXG',155);await tap(await target('08YXG','circle'),true);
  await f.waitForFunction(()=>__memberMap().view.scale>155 && __memberMap().view.selectedId==='08YXG',null,{timeout:5000});
  report.scenes.push({name:'母楼原位双击',actual:(await last()).view});await close();
  await centerOn('07TGY',18);
  await tap(await target('07TGY','circle'));const rendered=await last();
  assert.ok(rendered.markers.some(m=>m.id==='07TJH') && rendered.labels.some(m=>m.id==='07TJH'));
  await cameraShot('涩谷-Hands与PARCO-'+layout,desktop);
  for(const key of ['name','circle']) {
    await tap(await target('07TJH',key));assert.equal((await last()).view.selectedId,'07TJH');
    report.scenes.push({name:'邻楼PARCO',part:key,selected:'07TJH'});await tap(await target('07TGY','circle'));
  }
  await save();
  const ids=['085IB','085K2','085UC'],id=ids[0];
  await centerOn(id,620);
  let scene=await last();
  const findChip=s=>s.groups.find(g=>g.chip && ids.every(i=>g.ids.includes(i)));
  const chip=findChip(scene);assert.ok(chip,'可点的同组角牌 '+JSON.stringify(scene.groups));
  await tap(chip);let rows=await readRows();assert.equal(rows.length,3);
  await pick(id);
  const favorite=f.locator('[data-lj-map="toggle-favorite"]:visible').first();
  async function toggle() {
    if(!await favorite.count()){
      const expand=f.locator('#dockToggle:visible, [data-lj-map="collapse-card"][aria-expanded="false"]:visible').first();if(await expand.count())await expand.click();
    }
    assert.ok(await favorite.isVisible(),'卡片收藏入口'); await favorite[mobile?'tap':'click']();await page.waitForTimeout(220);
  }
  await toggle();await centerOn(id,620);
  await f.waitForFunction(id=>__memberMap().markers.some(m=>m.id===id && m.star && m.group),id,{timeout:4500});
  const star=(await last()).markers.find(m=>m.id===id);assert.deepEqual(new Set(star.group),new Set(ids));
  for(const [part,pickId] of [['circle',ids[1]],['name',ids[2]],['badge',id]]) {
    await tap(await target(id,part));
    rows=await readRows();assert.equal(rows[0]?.id,id);assert.deepEqual(new Set(rows.map(r=>r.id)),new Set(ids));
    await cameraShot('同址三店-收藏代表与完整清单-'+layout,part==='circle' && (desktop||mobile));
    await pick(pickId);report.scenes.push({name:'同址三店',part,rows,selected:(await last()).view.selectedId});
    await centerOn(id,620);
  }
  if(desktop) {
    await centerOn(id,72);let blank=await f.evaluate(()=>__memberBlank());await tap(blank);
    await f.waitForFunction(()=>__memberMap().view.selectedId===null,null,{timeout:4000});
    const before=await target(id,'circle');assert.ok(before.star);
    await tap(before);assert.deepEqual((await readRows()).map(r=>r.id),ids);await close();
    const box=await canvas.boundingBox(), state=await last(), factor=box.width/state.w;
    blank=await f.evaluate(()=>__memberBlank());
    const x=box.x+blank.x*factor,y=box.y+blank.y*factor;
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+40*factor,y,{steps:8});await page.mouse.up();
    await f.waitForFunction(v=>__inspectView().ready && __memberMap().markers.some(m=>m.id===v.id && Math.abs(m.x-v.x-40)<1),{id,x:before.x});
    const after=await target(id,'circle');assert.equal((await last()).view.selectedId,null);
    for(const part of ['circle','badge']){
      await tap(await target(id,part));const all=await readRows();assert.deepEqual(all.map(r=>r.id),ids);
      report.scenes.push({name:'无焦点收藏组平移',scale:72,dx:after.x-before.x,part,rows:all});await close();
    }
    await centerOn(id,620);
  }
  await tap(await target(id,'circle'));await pick(id);await toggle();await centerOn(id,620);
  scene=await last();assert.ok(findChip(scene),'取消收藏恢复数牌');
  report.scenes.push({name:'取消收藏',selected:scene.view.selectedId,chip:findChip(scene)});
  await save();
  if(!desktop)return;
  let pair,initial;
  const two=()=>last().then(s=>s.groups.find(g=>g.chip && g.ids.length===2 && pair.every(id=>g.ids.includes(id))));
  for (const ids of [['085I8','085SS'],['085IU','085NP'],['085JB','085M4'],['085X0','085TT']]) {
    pair=ids;await centerOn(pair[0],620);initial=await two();if(initial)break;
  }
  if(!initial) {
    const real=(await last()).groups.find(g=>g.chip && g.ids.length===2);assert.ok(real,'附近没有两处数牌');
    pair=real.ids;await centerOn(pair[0],620);initial=await two();
  }
  assert.ok(initial);await tap(initial);await pick(pair[0]);await toggle();await centerOn(pair[0],620);
  await tap(await target(pair[0],'badge'));
  const twoRows=await readRows();assert.deepEqual(twoRows.map(r=>r.id),pair);await pick(pair[1]);
  assert.equal((await last()).view.selectedId,pair[1]);
  await centerOn(pair[0],620);await tap(await target(pair[0],'name'));await pick(pair[0]);await toggle();await centerOn(pair[0],620);
  const restored=await two();assert.ok(restored);
  report.scenes.push({name:'同址两店',before:initial,orderedRows:twoRows,otherSelected:pair[1],after:restored});await save();

  const hands='07TGY',parco='07TJH';
  const a=await f.evaluate(id=>__memberXY(id),hands),b=await f.evaluate(id=>__memberXY(id),parco);
  const center=a.map((v,i)=>(v+b[i])/2);
  for(const role of ['选中','起点']) {
    for(const scale of [9.5,18,35,72,155]) {
      await aim({center,mode:'ultra',scale});
      const before=await last();
      const fromNearer=!before.markers.some(m=>m.id===hands);
      if(fromNearer) await aim({center,mode:'ultra',scale:18});
      if(before.pick)await close();
      await tap(await target(hands,'circle'));await close();
      if(role==='起点' && (await last()).route[0]!==hands) {
        const action=f.locator('[data-lj-map="origin"]:visible:not([disabled])').first();
        if(!await action.count()) await f.locator('[data-lj-map="collapse-card"]:visible').first().click();
        await action.click();await f.waitForFunction(id=>__memberMap().route[0]===id,hands);
      }
      if(fromNearer || role==='起点')await aim({center,mode:'ultra',scale});
      const activated=await last();assert.equal(activated.view.selectedId,hands);
      const row=activated.markers.find(m=>m.id===parco),label=activated.labels.find(m=>m.id===parco);
      assert.ok(row && label,'PARCO在'+role+scale+'缺少圆标或名称');
      await tap(row);
      const selected=(await last()).view.selectedId;
      assert.equal(selected,parco);
      await close();
      report.scenes.push({name:'相邻母楼',role,scale,activatedFrom:fromNearer?18:scale,priorVisible:before.markers.some(m=>m.id===parco),circle:row?[row.x,row.y]:null,label:label?[label.x,label.y]:null,selected,route:activated.route});await save();
    }
  }
}
module.exports={measure,instrument};
