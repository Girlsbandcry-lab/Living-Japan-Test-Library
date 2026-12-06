import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTrafficComment, canAppendRoute, isSameStationWalk} from '../src/traffic-comment.js';
import {createNationalMap} from '../src/national-map.js';

test('不同地点的成功同站圈零段可写入步行说明；同一点、未完成和失败仍不能追加', () => {
  const origin = {id:'from',label:'站东口'}, destination = {id:'to',label:'站西口'};
  const estimate = {ok:true,minutes:3,railPath:{lineSegments:[]}};
  const resolved = {origin,destination};
  assert.equal(isSameStationWalk('public_transit',estimate),true);
  assert.equal(canAppendRoute(origin,destination,'public_transit',estimate,resolved),true);
  const format = (result) => buildTrafficComment({origin,destination,mode:'public_transit',estimate:result});
  assert.match(format(estimate),/从 站东口处出发 步行，至 站西口.*3分钟/);
  assert.equal(canAppendRoute(origin,origin,'walking',estimate,resolved),false);
  assert.equal(canAppendRoute(origin,origin,'public_transit',estimate,resolved),false);
  assert.equal(canAppendRoute(origin,destination,'public_transit',estimate,null),false);
  for (const bad of [{ok:false,minutes:3,railPath:{lineSegments:[]}},{ok:true,minutes:3}]) {
    assert.equal(canAppendRoute(origin,destination,'public_transit',bad,resolved),false);
    assert.equal(format(bad),'');
  }
  assert.match(format({...estimate,railPath:{lineSegments:[{lineLabel:'中央线'}]}}),/乘坐（中央线）/);
});

test('实际首都圈画笔保留选中的起终前缀，并使临近的两个活跃框和图标相互避开', async () => {
  let next = 0, glyphs = [], markers = [], point, oldFrame=globalThis.requestAnimationFrame, oldCancel=globalThis.cancelAnimationFrame;
  const frames=new Map();
  globalThis.requestAnimationFrame=fn=>{frames.set(++next,fn);return next};
  globalThis.cancelAnimationFrame=id=>frames.delete(id);
  const context = new Proxy({
    globalAlpha:1, beginPath(){point=null}, arc(x,y,r){point={x,y,r}}, stroke(){if(point)markers.push(point)},
    measureText(text){return {width:String(text).length*8}}, fillText(text,x,y){glyphs.push({text,x,y})}
  },{get:(target,key)=>key in target?target[key]:()=>{}});
  const element=()=>({style:{},dataset:{},ownerDocument:{createElement:element},setAttribute(){},addEventListener(){},removeEventListener(){},
    appendChild(){},replaceChildren(){},remove(){},getContext:()=>context,getBoundingClientRect:()=>({width:600,height:330,left:0,top:0})});
  const a={id:'from',name:'甲馆',kind:'facility',type:'建筑',regionCode:'13',coordinates:{x:300,y:200}};
  const b={...a,id:'to',name:'乙馆',coordinates:{x:324,y:200}};
  const catalog={loadRegion:async()=>({map:{capitalRailVersion:1,bounds:[0,0,1200,900],land:[],labels:[],railways:[]}}),
    landOverview:async()=>[],projection:()=>({}),viewport:async()=>({entities:[a,b],anchors:[]})};
  const map=createNationalMap(element(),{catalog});
  function paint(){glyphs=[];markers=[];const queue=[...frames.values()];frames.clear();for(const fn of queue)fn(0);
    const labels=[];for(const {text,x,y} of glyphs){const last=labels.at(-1);if(last&&Math.abs(last.y-y)<.001&&Math.abs(last.end-x)<.01){last.text+=text;last.end+=text.length*8}else labels.push({text,x,y,end:x+8*text.length})}return labels;}
  try{
    const view={regionCode:'metro',mode:'detail',center:[312,200],scale:1};
    await map.setView(view);map.syncSelection(a);map.setRoute(a,b);const labels=paint();
    const start=labels.find(l=>l.text.includes('起点 · 甲馆')),end=labels.find(l=>l.text.includes('终点 · 乙馆'));
    assert.ok(start&&end,JSON.stringify(labels));
    assert.ok(!labels.some(l=>l.text.includes('端点连线')));
    // Both labels are on the same row in this uncluttered case. Leave each icon radius and both 4px box margins clear.
    assert.ok(start.end+4<288-10 && end.x-4>312+10,JSON.stringify({start,end,markers}));
    map.syncSelection(b);map.setRoute(b,a);const swapped=paint();
    assert.ok(swapped.some(l=>l.text.includes('起点 · 乙馆'))&&swapped.some(l=>l.text.includes('终点 · 甲馆')));
    await map.setView({...view,scale:4});assert.ok(paint().some(l=>l.text.includes('端点连线')));
  }finally{map.destroy();globalThis.requestAnimationFrame=oldFrame;globalThis.cancelAnimationFrame=oldCancel;}
});
