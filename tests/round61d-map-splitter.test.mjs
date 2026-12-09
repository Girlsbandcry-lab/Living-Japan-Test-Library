import test from 'node:test';
import assert from 'node:assert/strict';
import {mountMapSplitter} from '../ui/map-splitter.js';

test('横版分隔条在缩放框内使用水平位移，限制两栏宽度并支持键盘和复原', () => {
  const events = new Map(), globalEvents = new Map(), attrs = new Map(), properties = new Map(), writes = [];
  const style = {setProperty:(key,value)=>properties.set(key,value), removeProperty:key=>properties.delete(key)};
  const view = {addEventListener:(name,fn)=>globalEvents.set(name,fn), removeEventListener:name=>globalEvents.delete(name)};
  const handle = {style:{},setAttribute:(name,value)=>attrs.set(name,value),addEventListener:(name,fn)=>events.set(name,fn),
    removeEventListener:name=>events.delete(name),remove(){},focus(){}};
  const page = {style,clientWidth:900,offsetWidth:900,ownerDocument:{defaultView:view,createElement:()=>handle},
    classList:{add(){},remove(){}},appendChild(){},getBoundingClientRect:()=>({width:720})};
  const feed = {getBoundingClientRect:()=>({width:(parseFloat(properties.get('--side'))||370)*.8})};
  const state = {}, splitter=mountMapSplitter({page,map:{},feed,state,layout:'desktop',onCommit:v=>writes.push(v)});
  const key = name=>events.get('keydown')({key:name,preventDefault(){},stopPropagation(){}});
  assert.equal(attrs.get('aria-orientation'),'vertical');
  events.get('pointerdown')({button:0,pointerId:7,clientX:420,clientY:17,stopPropagation(){}});
  globalEvents.get('pointermove')({pointerId:7,clientX:388,clientY:200});
  globalEvents.get('pointerup')({pointerId:7});
  assert.deepEqual([state.desktop,attrs.get('aria-valuenow'),...writes],[410,'410',410]);
  key('ArrowRight');assert.equal(state.desktop,382);
  key('Home');assert.equal(state.desktop,320);
  key('End');assert.equal(state.desktop,500);
  key('Enter');assert.equal(state.desktop,undefined);assert.equal(properties.has('--side'),false);
  assert.equal(attrs.get('aria-valuenow'),'370');
  splitter.destroy();
});
