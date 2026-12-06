import assert from 'node:assert/strict';
import test from 'node:test';
import {compactTravelLabel, mountNarrowRouteDetails} from '../ui/narrow-route-details.js';

test('窄版交通保留四种方式、分钟边界、粗估与未就绪状态', () => {
  for (const [mode, title, minutes, time] of [
    ['public_transit','公交',120,'120分'], ['driving','驾车',108,'108分'],
    ['walking','步行',756,'12.6h'], ['bicycle','单车',372,'6.2h'],
    ['driving','驾车',180,'180分'], ['walking','步行',181,'3.0h'],
  ]) {
    assert.equal(compactTravelLabel(mode,{ok:true, minutes, roughRailTime:true},true),title+' '+time);
    assert.equal(compactTravelLabel(mode,null,true),title+' 暂无');
    assert.equal(compactTravelLabel(mode,null,false),title+' —');
  }
});

test('路线说明跟随完整文字与可见边界，同一触点可收起；长按端点不替换端点', () => {
  class Node {
    constructor(kind) { this.kind=kind; this.dataset={};this.attrs={};this.style={};this.isConnected=true; }
    setAttribute(k,v) { this.attrs[k]=v; }
    removeAttribute(k) { delete this.attrs[k]; }
    closest(sel) { return sel.startsWith('[data-') ? this : null; }
    matches() { return false; }
    getClientRects() { return [1]; }
    getBoundingClientRect() { return {left:12,top:240,bottom:266}; }
    contains(e) { return this===e; }
    get offsetWidth() { return 260; }
    get offsetHeight() { return 34; }
    remove() { this.isConnected=false; }
  }
  let timer, bubble, suppressed=0;
  const handlers = new Map();
  const doc = {documentElement:{clientWidth:320,clientHeight:640},body:{append:e=>{bubble=e;}},
    defaultView:{addEventListener(){},setTimeout(fn){timer=fn;return 1;},clearTimeout(){timer=null;}},
    addEventListener(k,fn){handlers.set(k,fn);},createElement(){return new Node('bubble');}};
  const label = new Node('label'); label.dataset.ljRouteDetail='toggle'; label.title='完整路线';
  const endpoint = new Node('name'); endpoint.dataset.ljRouteDetail='hold';endpoint.title='完整站名';
  const event=(name,target)=>handlers.get(name)({target,button:0,pointerId:1,isPrimary:true,
    clientX:20,clientY:30,preventDefault(){},stopImmediatePropagation(){suppressed++;}});
  const pop = mountNarrowRouteDetails(doc);
  event('click',label);
  assert.equal(bubble.textContent,label.title);assert.equal(label.attrs['aria-expanded'],'true');
  assert.equal(bubble.style.top,'201px');assert.equal(bubble.style.maxHeight,'227px');
  label.title='已更换的路线';pop.sync();assert.equal(bubble.textContent,label.title);
  event('click',label);assert.equal(bubble.isConnected,false);
  event('pointerdown',endpoint);timer();
  event('pointerup',endpoint);event('click',endpoint);
  assert.equal(suppressed,1);assert.equal(bubble.isConnected,true);assert.equal(bubble.textContent,endpoint.title);
  endpoint.isConnected=false;pop.sync();assert.equal(bubble.isConnected,false);
  pop.destroy();
});
