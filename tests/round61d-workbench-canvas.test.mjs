import assert from 'node:assert/strict';
import test from 'node:test';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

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

