import test from 'node:test';
import assert from 'node:assert/strict';
import {createCastRoutePlan,selectCastRouteActor,reconcileCastRouteActors,getCastDepartureView,departMapCastRoute} from '../src/map-cast-departure.js';
import {createRouteRefresh} from '../ui/map.js';
import {inputChannelPlaceText} from '../src/traffic-comment.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

const origin = {id:'school',name:'学校'}, destination = {id:'store',name:'书店'};
const originActor = {id:'p',name:'千叶澪'}, destinationActor = {id:'q',name:'横滨遥'};
const endpoints = {origin:{label:'新宿区·高校'}, destination:{label:'新宿区·书店'}};
const estimates = {walking:{ok:true,minutes:35},driving:{ok:true,minutes:8},
  public_transit:{ok:true,minutes:17,railPath:{lineSegments:[{lineLabel:'新宿线'}]}}};
const base = {origin,destination,originActor,destinationActor,estimates};

test('名录15分钟以内只步行，远途只列可坐的电车或打车，缺路线时仅地点',()=>{
  const modes = patch=>getCastDepartureView({...base,...patch}).modes.map(x=>x.id);
  const walking = minutes=>({...estimates,walking:{ok:true,minutes}});
  for(const n of [12,13,15])assert.deepEqual(modes({estimates:walking(n)}),['walking']);
  for(const n of [16,35,36])assert.deepEqual(modes({estimates:walking(n)}),['public_transit','driving']);
  assert.deepEqual(modes({estimates:{walking:walking(17).walking}}),['location_only']);
  assert.deepEqual(modes({estimates:{driving:estimates.driving}}),['driving']);
  assert.deepEqual(modes({estimates:{public_transit:estimates.public_transit}}),['public_transit']);
  for(const patch of [{destination:origin},{independentBoard:true},{origin:{...origin,boardId:'a'},destination:{...origin,boardId:'b'}}]){
    assert.deepEqual(modes(patch),['location_only']);assert.equal(getCastDepartureView({...base,...patch,pending:true}).ready,true);
  }
  assert.equal(getCastDepartureView({...base,destination:null}).ready,false);
  for (const patch of [{originActor:null},{destinationActor:null},{destinationActor:originActor}]) {
    assert.equal(getCastDepartureView({...base,...patch}).ready,false);
  }
  assert.equal(getCastDepartureView({...base,pending:true}).ready,false);
  assert.deepEqual(modes({pending:true}),[]);
});

test('角色与普通地理路线的端点和异步结果独立，已选角色跟随改派、改名及删除',async()=>{
  const plan=createCastRoutePlan('chat'), ordinary={routeOrigin:destination,routeDestination:origin,travelMode:'bicycle'};
  const a={...originActor,entity:origin,nickname:'澪'},b={...destinationActor,entity:destination}, c={id:'r',name:b.name,entity:{id:'other-store',name:destination.name}};
  selectCastRouteActor(plan,'origin',a,'japan');selectCastRouteActor(plan,'destination',b,'japan');
  const requests=new Map();
  const service={estimateAll:({origin,destination})=>new Promise(resolve=>requests.set(origin.id+'-'+destination.id,minutes=>
    resolve({origin,destination,estimates:{walking:{ok:true,minutes}}})))};
  const calc=state=>createRouteRefresh({state,getLatest:entity=>entity,loadService:()=>service,onChange(){}});
  const cast=calc(plan),map=calc(ordinary);
  const first=cast.refresh(), normal=map.refresh(); await new Promise(resolve=>setImmediate(resolve));
  selectCastRouteActor(plan,'destination',c,'japan');const second=cast.refresh();await new Promise(resolve=>setImmediate(resolve));
  requests.get('school-other-store')(14);await second;
  requests.get('store-school')(41);await normal;
  requests.get('school-store')(67);await first;
  assert.equal(cast.snapshot().estimates.walking.minutes,14);assert.equal(map.snapshot().estimates.walking.minutes,41);
  assert.equal(plan.destinationActor.id,c.id);assert.equal(plan.originActor.displayName,'澪');
  const moved={...a,name:'新名',entity:destination};
  reconcileCastRouteActors(plan,[moved,c],'japan');assert.equal(plan.routeOrigin,destination);assert.equal(plan.originActor.name,'新名');
  reconcileCastRouteActors(plan,[c],'japan');assert.equal(plan.originActor,null);assert.equal(plan.routeOrigin,null);
  selectCastRouteActor(plan,'origin',c,'japan');assert.equal(plan.destinationActor,null);assert.equal(plan.originActor.id,c.id);
  selectCastRouteActor(plan,'origin',c,'japan');assert.equal(plan.originActor,null);
  assert.deepEqual(ordinary,{routeOrigin:destination,routeDestination:origin,travelMode:'bicycle'});
  cast.destroy();map.destroy();
});

test('两个人的正文只含人名，两地注释只含真实地名，保留已有输入与光标位置',()=>{
  const prefix='已有{{livingjapan}}正文<!--location info： 先前地点（目的地） -->';
  const run=patch=>{
    const view=getCastDepartureView({...base,...patch});
    const textarea={value:prefix,setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end;},
      dispatchEvent(event){assert.equal(event.type,'input');this.selectionStart=this.selectionEnd=this.value.length;}};
    const places=view.samePlace ? {origin:endpoints.destination,destination:endpoints.destination} : endpoints;
    const out=departMapCastRoute({view,textarea,endpoints:places});
    assert.equal(out.ok,true);assert(Number.isFinite(out.writtenAt));assert(textarea.value.startsWith(prefix));
    assert.equal(textarea.selectionStart,textarea.value.lastIndexOf('<!--'));
    assert.equal(textarea.selectionEnd,textarea.selectionStart);
    assert(!/[。.!！?？]$/.test(out.spokenText));
    assert.doesNotMatch(out.geoComment,/千叶澪|横滨遥|\{\{user\}\}/);
    assert.equal(inputChannelPlaceText(out.spokenText+out.geoComment,'EX',true).trim(),'新宿区·书店。');
    return out;
  };
  const a=run({});assert.equal(a.spokenText,'千叶澪前往横滨遥处');assert.match(a.geoComment,/从 新宿区·高校处出发.*乘坐（新宿线）.*至 新宿区·书店/);
  const b=run({origin:destination});assert.equal(b.spokenText,'千叶澪前往横滨遥处');assert.equal(b.geoComment,'<!--traffic info： 从 新宿区·书店处出发，至 新宿区·书店（目的地） -->');
  assert.equal(run({origin:destination,destinationActor:{id:'second',name:originActor.name}}).spokenText,'千叶澪前往千叶澪处');
  const shared={...destination,boardId:'placeholder'};
  const otherBoard=run({origin:shared,destination:shared,originActor:{...originActor,boardId:'earth'},destinationActor:{...destinationActor,boardId:'island'}});
  const noEstimate='<!--traffic info： 从 新宿区·高校处出发，至 新宿区·书店（目的地） -->';
  assert.equal(otherBoard.spokenText,'千叶澪前往横滨遥处');assert.equal(otherBoard.geoComment,noEstimate);
  assert.match(run({mode:'driving'}).geoComment,/驾车（或出租）/);
  assert.match(run({estimates:{walking:{ok:true,minutes:15}}}).geoComment,/步行/);
  assert.equal(run({estimates:{}}).geoComment,noEstimate);
  assert.equal(run({independentBoard:true}).geoComment,noEstimate);
});

test('手机出发成功180ms后收起，失败和桌面保持展开，原位回馈前后按钮定宽',systemBrowser,async t=>{
  const result=await runLayoutCheck(t,['desktop','portrait','mobile'],
    "import {createMapCastDeparture} from '/ui/map-cast-departure.js';",async()=>{
      const mobile=new URLSearchParams(location.search).get('layout')==='mobile';const host=document.createElement('footer');document.body.append(host);
      const css=document.createElement('link');css.rel='stylesheet';css.href='/ui/map-cast-departure.css';await new Promise(resolve=>{css.onload=resolve;document.head.append(css);});
      let count=0,ok=false,focus,chosen,hostWork=0,dispatches=0;
      const footer=createMapCastDeparture({host,isMobile:()=>mobile,onDepart:()=>{dispatches++;return {ok,writtenAt:Date.now()-hostWork};},onClose:restore=>{count++;focus=restore;},onMode:id=>{chosen=id;}});
      const view={origin:{id:'1',name:'甲地'},destination:{id:'2',name:'乙地'},originActor:{id:'a',name:'春禾'},destinationActor:{id:'b',name:'星野灯里'},mode:'walking',modes:[{id:'walking',label:'步行 8分'}],ready:true};
      const btn=host.querySelector('[data-cast-route-action="depart"]'), close=host.querySelector('[data-cast-route-action="close"]');
      if(mobile&&close.getBoundingClientRect().width<72)throw Error('无路线底栏收起过窄');
      const direction=host.querySelector('.lj-cast-route-summary');
      if(!btn.disabled||!direction.hidden||host.querySelectorAll('[data-cast-route-action="depart"]').length!==1)throw Error('初始出发状态错误');
      footer.update({...view,originActor:null,destinationActor:null});if(!btn.disabled||!direction.hidden)throw Error('普通地图地点错误激活名录');
      footer.update({...view,destinationActor:null});if(!btn.disabled||direction.textContent.trim()!=='春禾 →')throw Error('单选回填了地名');
      footer.update(view);if(direction.textContent!=='春禾 → 星野灯里'||direction.title!==direction.textContent)throw Error('摘要不是纯人名');
      if(host.querySelectorAll('[data-cast-route-mode]:not([hidden])').length!==1)throw Error('近距离显示了多余方式');
      if(mobile&&close.getBoundingClientRect().width<38)throw Error('路线底栏关闭按钮尺寸错误');
      if(mobile){
        host.style.setProperty('--lj-cast-touch','41px');host.style.setProperty('--lj-cast-action-height','35px');host.style.setProperty('--lj-cast-close-wide','78px');footer.update({});
        if(close.offsetWidth!==78||close.offsetHeight<41)throw Error('无路线控件忽略宿主缩放');
        footer.update(view);const clear=host.querySelector('[data-cast-route-action="clear"]');
        if(close.offsetWidth<41||close.offsetHeight<41||clear.offsetWidth<41||clear.offsetHeight!==35||close.firstElementChild.offsetHeight!==35)throw Error('路线底栏没有补偿宿主缩放');
      }
      const width=btn.offsetWidth;btn.click();await new Promise(r=>setTimeout(r,185));if(count)throw Error('失败错误收起');
      ok=true;btn.click();await new Promise(r=>setTimeout(r,140));if(count||!btn.textContent.includes('已填入')||btn.offsetWidth!==width)throw Error('回馈/定宽/延迟错误');
      await new Promise(r=>setTimeout(r,55));if(count!==(mobile?1:0)||mobile&&focus!==false)throw Error('手机未收起或抢走输入焦点');
      await new Promise(r=>setTimeout(r,1100));if(btn.textContent!=='Go!')throw Error('未恢复按钮');
      if(mobile){
        btn.click();await new Promise(r=>setTimeout(r,20));footer.cancelAutoClose();await new Promise(r=>setTimeout(r,185));
        if(count!==1)throw Error('旧计时器关闭重开的名录');
        close.click();if(count!==2||focus!==true)throw Error('手动收起焦点错误');
        hostWork=80;btn.click();await new Promise(r=>setTimeout(r,125));if(count!==3||focus!==false)throw Error('未扣除宿主写入后的处理耗时');
        host.style.width='230px';
        const modes=[{id:'public_transit',label:'电车 20分'},{id:'driving',label:'打车 18分'}];footer.update({...view,modes,mode:'driving'});
        const enabled=[...host.querySelectorAll('button:not([hidden])')];
        const box=host.getBoundingClientRect(), rects=enabled.map(n=>(n===close?n.firstElementChild:n).getBoundingClientRect());
        if(rects.some((r,i)=>r.left<box.left||r.right>box.right+1||Math.abs(r.top-rects[0].top)>1||(i&&r.left<rects[i-1].right)))throw Error('小宽度底栏按钮溢出或错位 '+JSON.stringify({width:box.width,buttons:rects.map(r=>[r.x-box.x,r.width,r.y-box.y])}));
        const before=dispatches;enabled[0].click();
        if(chosen!=='public_transit'||dispatches!==before)throw Error('点击方式应只切换');
        if(enabled.filter(b=>b.dataset.castRouteAction==='depart').length!==1)throw Error('出发入口重复');
      }
      footer.destroy();
    });
  assert.deepEqual(result,['ok','ok','ok']);
});
