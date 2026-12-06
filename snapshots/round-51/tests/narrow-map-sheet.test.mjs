import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {fullMapSky, mountMapBottomSheet} from '../ui/map-bottom-sheet.js';

test('按真实底卡顶边计算地图净空，在缩放窗口中仍使用内框像素', () => {
  assert.equal(fullMapSky(24,422),398);
  assert.equal(fullMapSky(24,223,0.5),398);
  assert.equal(fullMapSky(24,10),0);
});
test('地图、卡片和路线栏变高时避让常用位，仅薄卡快捷按钮接管单次轻触', () => {
  const listeners = new Map(), observed = [];
  let redraw, height, top=350, disconnected=false;
  const header={addEventListener:(type,fn)=>listeners.set(type,fn)};
  const page={clientHeight:600,hidden:false,dataset:{},getBoundingClientRect:()=>({top:10,height:600}),
    style:{setProperty:(key,value)=>{assert.equal(key,'--lj-fullmap-sky-h');height=value;}}};
  const footer={},view={AbortController,ResizeObserver:class {constructor(fn){redraw=fn;} observe(node){observed.push(node);} disconnect(){disconnected=true;}}};
  const dock={ownerDocument:{defaultView:view},querySelector:()=>header,dataset:{collapsed:'true'},getBoundingClientRect:()=>({top})};
  const sheet=mountMapBottomSheet({page,dock,footer});
  assert.deepEqual(observed,[page,dock,footer]);assert.equal(height,'340px');assert.equal(page.dataset.sky,'normal');
  top=160;redraw();assert.equal(height,'150px');assert.equal(page.dataset.sky,'compact');
  top=60;redraw();assert.equal(page.dataset.sky,'hidden');
  let activations = 0, cancelled = 0;
  const button = {disabled:false,click(){activations++;}};
  const hit = {closest:() => button}, finger = {identifier:3,clientX:5,clientY:7};
  dock.ownerDocument.elementFromPoint = () => hit;
  const start = (touches = [finger]) => listeners.get('touchstart')({target:hit,touches,timeStamp:100});
  const end = (timeStamp = 170) => listeners.get('touchend')({changedTouches:[finger],timeStamp,cancelable:true,preventDefault:() => cancelled++});
  start();end();assert.equal(activations,1);assert.equal(cancelled,1);
  start();listeners.get('touchmove')({touches:[{...finger,clientY:22}]});end();
  start();listeners.get('touchcancel')();end();
  start([finger,{...finger,identifier:4}]);end();start();end(650);
  start();dock.ownerDocument.elementFromPoint = () => null;end();
  dock.dataset.collapsed='false';start();end();assert.equal(activations,1);assert.equal(cancelled,1);
  sheet.destroy();assert.ok(disconnected);
});

test('手机与竖窗分开记卡片收展，临时打开浮层不会写入手动偏好',async()=>{
  const map=await readFile(new URL('../ui/map.js',import.meta.url),'utf8');
  function method(name, scope) {
    const start=map.indexOf('  function '+name+'(');
    return runInNewContext('('+map.slice(start,map.indexOf('\n  }',start)+4)+')',scope);
  }
  const ui={layout:'portrait'}, local={}, data={livingJapanUIPreferences:{note:'other'}};
  const bridge={store:{update:async fn=>fn(data)}};
  const scope={local,ui,bridge,renderSelection(){}},set=method('setDockCollapsed',scope),get=method('dockCollapsed',scope);
  set(true);ui.layout='mobile';assert.equal(get(),false);set(false);
  local.fullRelatedOpen=true;assert.equal(get(),false);
  local.dockYielded=true;assert.equal(get(),true);
  assert.equal(data.livingJapanUIPreferences.fullMapDock.mobile.collapsed,false);
  local.dockYielded=false;assert.equal(get(),false);local.fullRelatedOpen=false;assert.equal(get(),false);
  assert.equal(data.livingJapanUIPreferences.fullMapDock.portrait.collapsed,true);
  assert.equal(data.livingJapanUIPreferences.fullMapDock.mobile.collapsed,false);
  assert.equal(data.livingJapanUIPreferences.note,'other');
  ui.layout='portrait';assert.equal(get(),true);
});
