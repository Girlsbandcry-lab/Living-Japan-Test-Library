import assert from 'node:assert/strict';
import test from 'node:test';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('制作台浮窗只跟随起手指针，系统取消、关窗和销毁都释放拖动',systemBrowser,async t=>{
  const result=await runLayoutCheck(t,['desktop','mobile'],'',async()=>{
    const frame=document.createElement('iframe');
    document.body.append(frame);
    const open=await new Promise((resolve,reject)=>{
      frame.contentWindow.ready=resolve;frame.contentWindow.failed=reject;
      const script=frame.contentDocument.createElement('script');
      script.textContent="import('/ui/workbench.js').then(m=>window.ready(m.openAuthorWorkbench),window.failed)";
      frame.contentDocument.body.append(script);
    });
    const api=await open({bridge:{board:{id:'japan'},fetcher:async()=>({ok:true,json:async()=>({world_names:[],entries:{}})})}});
    const bar=api.shell.querySelector('[data-wb-drag-bar]');
    const pointerType=new URL(location.href).searchParams.get('layout')==='mobile'?'touch':'mouse';
    function send(target,type,x,id=1) {
      target.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,pointerType,pointerId:id,clientX:x,clientY:10}));
    }
    function at(x,step) {
      if(api.state.winOffset.x!==x) throw Error(step+'：窗口位于 '+api.state.winOffset.x+'，预期 '+x);
    }
    try {
      send(bar,'pointerdown',10);send(window,'pointermove',32);
      at(22,'正常拖动');
      send(bar,'pointerdown',32,2);send(window,'pointermove',50,2);send(window,'pointercancel',50,2);send(window,'pointerup',50,2);
      at(22,'另一指针不能拖动或结束本次手势');
      send(window,'pointermove',40);at(30,'起手指针仍能拖动');
      send(window,'pointercancel',40);send(window,'pointermove',65);at(30,'系统取消后松开');
      send(bar,'pointerdown',40);window.dispatchEvent(new Event('blur'));
      send(window,'pointermove',70);at(30,'窗口失焦后松开');
      send(bar,'pointerdown',40);send(window,'pointermove',50);send(window,'pointerup',50);
      send(window,'pointermove',85);at(40,'再次拖动并正常松手');
      send(bar,'pointerdown',50);await api.close({force:true});
      send(window,'pointermove',80);at(40,'关窗后松开');
      api.show();send(window,'pointermove',90);at(40,'重开后不追随旧手势');
      send(bar,'pointerdown',60);send(window,'pointermove',70);at(50,'重开后可重新起手');
      api.destroy();send(window,'pointermove',90);
      send(bar,'pointerdown',95);send(window,'pointermove',115);at(50,'销毁后移除活动手势及起手监听');
    } finally {api.destroy();frame.remove();}
  },{}, {waitForFrames:true});
  assert.deepEqual(result,['ok','ok']);
});

test('框选按同层图钉中心划界，同组拖移留住间距，取消回滚，触控与鼠标可用',systemBrowser,async t=>{
 const imports="import {bindCanvasSelection,selectedCanvasPins} from '/ui/workbench-pin-selection.js';";
 assert.deepEqual(await runLayoutCheck(t,['desktop','mobile'],imports,async()=>{
   const ok=(v,msg)=>{if(!v)throw Error(msg)};
   const board=document.createElement('div'),readout=document.createElement('span');
   board.style.cssText='position:fixed;left:0;top:0;width:200px;height:180px';document.body.append(board);
   const state={canvasTool:'select',selectedNodeId:'a',selectedContainerId:'root'};
   const nodes=[['a',.25,.25],['b',.5,.5],['c',.85,.80]].map(([id,u,v])=>({id,subMapPos:{u,v}}));
   for(const {id} of nodes){let el=document.createElement('button');el.dataset.pinId=id;board.append(el)}
   let dirty=0,renders=0;
   bindCanvasSelection({board,readout,state,nodes,render:()=>renders++,markDirty:()=>dirty++});
   const type=new URL(location.href).searchParams.get('layout')==='mobile'?'touch':'mouse';
   for(const node of [board,...board.children]){let held=false;node.setPointerCapture=()=>{held=true};node.hasPointerCapture=()=>held;node.releasePointerCapture=()=>{held=false}}
   const send=(target,kind,x,y)=>target.dispatchEvent(new PointerEvent(kind,{bubbles:true,pointerType:type,isPrimary:true,pointerId:1,button:0,clientX:x,clientY:y}));
   send(board,'pointerdown',135,125);send(board,'pointermove',15,10);send(board,'pointerup',15,10);
   ok(selectedCanvasPins(state).join(',')==='a,b','反向框选两点');ok(!board.querySelector('[data-map-selection-box]'),'框应已收回');
   const pin=board.children[0];send(pin,'pointerdown',50,45);send(pin,'pointermove',70,63);send(pin,'pointerup',70,63);
   ok(nodes[0].subMapPos.u===.35 && nodes[1].subMapPos.u===.6 && nodes[2].subMapPos.u===.85,'相对移动');
   send(pin,'pointerdown',70,63);send(pin,'pointermove',85,75);send(pin,'pointercancel',85,75);
   ok(nodes[0].subMapPos.u===.35 && dirty===1,'取消回滚');state.selectedContainerId='other';
   ok(selectedCanvasPins(state)===null && renders>0,'切图不串');
 }),['ok','ok']);
});

test('地图名称框失焦后点下一控件只需一次，名称和图钉标签同步',systemBrowser,async t=>{
 assert.deepEqual(await runLayoutCheck(t,['desktop','mobile'],'',async()=>{
   const frame=document.createElement('iframe');document.body.append(frame);
   const open=await new Promise((resolve,reject)=>{
     frame.contentWindow.ready=resolve;frame.contentWindow.failed=reject;
     const script=frame.contentDocument.createElement('script');
     script.textContent="import('/ui/workbench.js').then(m=>window.ready(m.openAuthorWorkbench),window.failed)";
     frame.contentDocument.body.append(script);
   });
   const account = new URL(location.href).searchParams.get('layout');
   const api=await open({bridge:{board:{id:'japan'},baseUrl:location.origin+'/',context:{accountStorage:{getItem:()=>account}},fetcher:async()=>({ok:true,json:async()=>({world_names:[],entries:{}})})}});
   try{
     api.shell.querySelector('[data-wb-tab=map]').click();api.shell.querySelector('[data-map-act=create-root-node]').click();
     const name=api.shell.querySelector('[data-node-field=name]'),picker=api.shell.querySelector('[data-wb-type-pick]');
     name.focus();name.value='单次点开';name.dispatchEvent(new Event('input',{bubbles:true}));
     picker.focus();if(!picker.isConnected || document.activeElement!==picker)throw Error('失焦替换了接收点击的按钮');
     picker.click();if(!api.shell.querySelector('[data-type-query]'))throw Error('第一次点击没有打开分类');
     if(api.shell.querySelector('.wb-pin-label')?.textContent!=='单次点开')throw Error('名称未原位更新');
   }finally{api.destroy();frame.remove()}
 }, {}, {waitForFrames:true}),['ok','ok']);
});
