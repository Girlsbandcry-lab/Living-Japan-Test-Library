'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync,execFileSync} = require('node:child_process');
const layout = process.argv[2] || 'desktop';
const names = {desktop:'横版',portrait:'电脑竖版',mobile:'手机'};
const output = path.resolve(__dirname,'../docs/轮次交接/assets/round34');
const file = path.join(output,names[layout]+'-设置与入口.json');

async function inspect({page,actions}) {
  assert(Object.hasOwn(names,layout));
  fs.mkdirSync(output,{recursive:true});
  const mobile = layout === 'mobile';
  if (layout==='portrait') await page.setViewportSize({width:760,height:1000});
  const oldCss=execFileSync('git',['show','d1eecdb:src/floating-entry.css'],{cwd:path.resolve(__dirname,'..'),encoding:'utf8'});
  await page.route('**/floating-entry.css?r34-baseline',r=>r.fulfill({contentType:'text/css',body:oldCss}));
  let preferences = {schemaVersion:1,positions:{}};
  await page.route('**/user/files/living-japan-map-ui.json*',route=>route.fulfill({json:preferences}));
  await page.route('**/api/files/upload',async route=>{
    const body=route.request().postDataJSON();
    if(body.name!=='living-japan-map-ui.json') return route.fallback();
    preferences=JSON.parse(Buffer.from(body.data,'base64').toString('utf8'));
    return route.fulfill({json:{path:'user/files/'+body.name}});
  });
  const fab=page.locator('#living-japan-open'), menu=page.locator('#living-japan-floating-menu');
  const draft=page.locator('#send_textarea'), send=page.locator('#send_but');
  await actions.close();
  await page.evaluate(async()=>{
    const b=await LivingJapanReady;
    await b.store.update(d=>{
      if(d.extensionUi){delete d.extensionUi.entryPosition;delete d.extensionUi.entryDockEdge;}
      if(d.livingJapanUIPreferences){delete d.livingJapanUIPreferences.sakuraFabPosition;delete d.livingJapanUIPreferences.sakuraFabDockEdge;}
      return d;
    });
  });
  async function reload() {
    await page.reload({waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.LivingJapanBridge?.session?.runtime?.isBooted(),null,{timeout:90000});
    await actions.close();
  }
  await reload();
  await actions.newChat({historyDepth:0});
  await page.evaluate(async()=>{
    const h=await import('/scripts/horde.js');
    h.horde_settings.models=['LivingJapanLocalAudit'];
    await h.getHordeModels(true);
  });
  const msg='入口实测。',reply='这次点击已收到。';
  await draft.fill(msg);
  await fab.focus();
  await send.waitFor({state:'visible'});
  async function snapshot() {
    return page.evaluate(()=>{
      const b=document.querySelector('#living-japan-open'),c=b.parentElement,s=document.querySelector('#send_but');
      const rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom,right:r.right};};
      const bird=rect(b),control=rect(c),send=rect(s),vv=visualViewport;
      const hit=document.elementFromPoint(send.x+send.width/2,send.y+send.height/2);
      const cx=bird.x+bird.width/2,cy=bird.y+bird.height/2;
      const distance=Math.hypot(Math.max(send.x-cx,0,cx-send.right),Math.max(send.y-cy,0,cy-send.bottom))-bird.width/2;
      return {bird,control,send,bottomGap:vv.offsetTop+vv.height-control.bottom,inlineTop:c.style.top,centerHitsSend:s.contains(hit),circleClearance:Math.round(distance*10)/10};
    });
  }
  async function menuBox(){
    await fab.focus();
    await page.keyboard.press('Shift+F10');
    await menu.waitFor();
    const b=await menu.boundingBox(),v=page.viewportSize();
    assert(b.width>0 && b.height>0 && b.x>=-1 && b.y>=-1 && b.x+b.width<=v.width+1 && b.y+b.height<=v.height+1,'菜单越界 '+JSON.stringify({b,v}));
    await fab.press('Escape'); await menu.waitFor({state:'hidden'});
    return b;
  }
  async function previousStyle(read){
    await page.evaluate(async()=>{
      const current=document.querySelector('link[href*="floating-entry.css"]');
      const original=current.cloneNode(); original.id='r34-original-css';
      original.href=new URL('?r34-baseline',current.href).href;
      const ready=new Promise((resolve,reject)=>{original.onload=resolve;original.onerror=reject;});
      current.after(original);await ready;current.media='not all';
    });
    try{return await read();}
    finally{await page.evaluate(async()=>{const old=document.querySelector('#r34-original-css');document.querySelector('#living-japan-entry-styles').media='all';old.remove();await new Promise(resolve=>requestAnimationFrame(resolve));});}
  }
  const fresh=await snapshot(),previousFresh=await previousStyle(snapshot);
  if(!mobile) assert.deepEqual(previousFresh,fresh,'桌面初始坐标、发送键或命中有变动');
  else assert(fresh.bottomGap>previousFresh.bottomGap && previousFresh.circleClearance<=0,'应先复现旧版发送键遮挡');
  console.log(layout,'发送键与圆标净距',previousFresh.circleClearance,'→',fresh.circleClearance);
  assert.equal(fresh.inlineTop,'');
  assert(Math.abs(fresh.bottomGap-(mobile?72:18))<=1,'首开下沿位置异常 '+JSON.stringify(fresh));
  if(mobile){
    assert(fresh.circleClearance>0 && fresh.centerHitsSend,'山雀遮挡发送 '+JSON.stringify(fresh));
    await page.screenshot({path:path.join(output,'手机首开发送键.png')});
  }
  const freshMenu=await menuBox();
  let sent=fresh.centerHitsSend?await actions.send(msg,reply):null;
  if(!sent) assert.equal(layout,'portrait','新引入的发送键遮挡');
  const expectedEvents=['GENERATION_AFTER_COMMANDS','MESSAGE_SENT','GENERATE_AFTER_DATA','MESSAGE_RECEIVED','GENERATION_ENDED'];

  const cdp=mobile?await page.context().newCDPSession(page):null;
  const point=b=>({x:b.x+b.width/2,y:b.y+b.height/2});
  async function drag(target){
    await fab.focus();
    const start=point(await fab.boundingBox());
    if(mobile){
      const input=(type,p)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:p?[{...p,radiusX:2,radiusY:2}]:[]});
      await input('touchStart',start);
      for(let i=1;i<=6;i++) await input('touchMove',{x:start.x+(target.x-start.x)*i/6,y:start.y+(target.y-start.y)*i/6});
      await input('touchEnd');
    }else{
      await page.mouse.move(start.x,start.y);await page.mouse.down();
      await page.mouse.move(target.x,target.y,{steps:6});await page.mouse.up();
    }
    await page.waitForFunction(()=>Boolean(document.querySelector('#living-japan-floating-control')?.style.top));
    for(let i=0;i<50 && !Object.keys(preferences.positions).length;i++) await page.waitForTimeout(40);
    assert(Object.keys(preferences.positions).length);
  }
  const viewport=page.viewportSize(),target={x:Math.round(viewport.width*.35),y:Math.round(viewport.height*.42)};
  await drag(target);
  const moved=await snapshot();
  if(!sent) sent=await actions.send(msg,reply);
  for(const name of expectedEvents) assert(sent.events.some(x=>x.name===name),name);
  console.log(layout,'已物理发送，拖动完成');
  await reload();
  await draft.fill(msg);
  await fab.focus();
  const restored=await snapshot();
  assert(Math.abs(restored.control.x-moved.control.x)<=1 && Math.abs(restored.control.y-moved.control.y)<=1 && restored.inlineTop,'重载后未恢复拖动位置');
  const restoredMenu=await menuBox();
  assert.deepEqual(await previousStyle(snapshot),await snapshot(),'保存后的坐标或发送键命中有变化');
  const edges={};
  for(const [edge,end] of Object.entries({left:{x:5,y:viewport.height/2},right:{x:viewport.width-5,y:viewport.height/2},top:{x:viewport.width/2,y:5},bottom:{x:viewport.width/2,y:viewport.height-5}})){
    await drag(end);
    await page.mouse.move(100,100);
    await draft.focus();
    await page.waitForFunction(edge=>document.querySelector('#living-japan-floating-control')?.dataset.edgeHidden===edge,edge,{timeout:5000});
    const hit=await fab.boundingBox();
    assert.deepEqual(await previousStyle(()=>fab.boundingBox()),hit,'贴边热区变化 '+edge);
    assert.equal(hit.width,['left','right'].includes(edge)?26:58);
    assert.equal(hit.height,['left','right'].includes(edge)?58:26);
    edges[edge]=hit;
  }
  console.log(layout,'已核对四边热区');
  const f=await actions.open();
  const visible=sel=>f.locator(sel).filter({visible:true}).first();
  if(!await visible('[data-lj-settings-tab=backup]').count()) await visible('#settingsButton,.tools7 button[title="设置"]').click();
  await visible('[data-lj-settings-tab=backup]').click();
  const note=visible('[data-program-update-note]');
  await note.scrollIntoViewIfNeeded();
  const versionNote=await note.innerText();
  assert.match(versionNote,/当前版本 v20261204\.1/);
  if(layout==='desktop') await page.screenshot({path:path.join(output,'设置页当前版本.png')});
  const result={host:'127.0.0.1:8964',layout,viewport,touchSimulated:mobile,versionNote,fresh,freshMenu,
    send:{events:sent.events.map(x=>x.name),userFloor:sent.floors.at(-2).role,replyFloor:sent.floors.at(-1).role},
    previousFresh,moved,restored,restoredMenu,edges};
  fs.writeFileSync(file,JSON.stringify(result,null,2)+'\n');
  return {reportFile:file};
}
module.exports=inspect;
if(require.main===module){
  const r=spawnSync(process.execPath,[path.join(__dirname,'audit-settings-runtime.cjs'),layout,'round30-host'],
    {stdio:'inherit',env:{...process.env,LJ_ROUND30_DRIVER:__filename,LJ_ROUND30_PROOF:file}});
  process.exitCode=r.status??1;
}
