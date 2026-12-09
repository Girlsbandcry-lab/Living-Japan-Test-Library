import test from 'node:test';
import assert from 'node:assert/strict';
import {getCastDepartureView,departMapCastRoute} from '../src/map-cast-departure.js';
import {inputChannelPlaceText} from '../src/traffic-comment.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

const origin = {id:'school',name:'学校'}, destination = {id:'store',name:'书店'};
const originActor = {id:'p',name:'千叶澪'}, destinationActor = {id:'q',name:'横滨遥'};
const endpoints = {origin:{label:'新宿区·高校'}, destination:{label:'新宿区·书店'}};
const estimates = {walking:{ok:true,minutes:35},driving:{ok:true,minutes:8},
  public_transit:{ok:true,minutes:17,railPath:{lineSegments:[{lineLabel:'新宿线'}]}}};
const base = {origin,destination,originActor,destinationActor,estimates};

test('名录出发使用山雀短中长距离；同地、跨板块、选点未齐与等待各自生效',()=>{
  const modes = patch=>getCastDepartureView({...base,...patch}).modes.map(x=>x.id);
  const walking = minutes=>({...estimates,walking:{ok:true,minutes}});
  assert.deepEqual(modes({estimates:walking(12)}),['walking','location_only']);
  for(const n of [13,35])assert.deepEqual(modes({estimates:walking(n)}),['public_transit','walking','driving','location_only']);
  assert.deepEqual(modes({estimates:walking(36)}),['public_transit','driving','location_only']);
  assert.deepEqual(modes({estimates:{walking:walking(17).walking}}),['walking','location_only']);
  for(const patch of [{destination:origin},{independentBoard:true},{origin:{...origin,boardId:'a'},destination:{...origin,boardId:'b'}}]){
    assert.deepEqual(modes(patch),['location_only']);assert.equal(getCastDepartureView({...base,...patch,pending:true}).ready,true);
  }
  assert.equal(getCastDepartureView({...base,destination:null}).ready,false);
  assert.equal(getCastDepartureView({...base,pending:true}).ready,false);
});

test('A B C 与仅地点各自组句，保留全部已有输入并在宿主 input 响应后精准定位',()=>{
  const prefix='已有{{livingjapan}}正文<!--location info： 先前地点（目的地） -->';
  const run=(patch,macro=false)=>{
    const view=getCastDepartureView({...base,...patch});
    const textarea={value:prefix,setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end;},
      dispatchEvent(event){assert.equal(event.type,'input');this.selectionStart=this.selectionEnd=this.value.length;}};
    const out=departMapCastRoute({view,textarea,endpoints,prependUserMacro:macro});
    assert.equal(out.ok,true);assert(Number.isFinite(out.writtenAt));assert(textarea.value.startsWith(prefix));
    assert.equal(textarea.selectionStart,textarea.value.lastIndexOf('<!--'));
    assert.equal(textarea.selectionEnd,textarea.selectionStart);
    assert(!/[。.!！?？]$/.test(out.spokenText));
    assert.doesNotMatch(out.geoComment,/千叶澪|横滨遥|\{\{user\}\}/);
    assert.equal(inputChannelPlaceText(out.spokenText+out.geoComment,'EX',true).trim(),'新宿区·书店。');
    return out;
  };
  const a=run({},true);assert.equal(a.spokenText,'千叶澪前往横滨遥处');assert.match(a.geoComment,/乘坐（新宿线）/);
  const b=run({origin:destination},true);assert.equal(b.spokenText,'千叶澪在书店与横滨遥汇合');assert.match(b.geoComment,/^<!--location info/);
  assert.equal(run({origin:destination,destinationActor:originActor}).spokenText,'千叶澪在书店');
  assert.equal(run({origin:destination,destinationActor:{id:'second',name:originActor.name}}).spokenText,'千叶澪在书店与千叶澪汇合');
  const shared={...destination,boardId:'placeholder'};
  const otherBoard=run({origin:shared,destination:shared,originActor:{...originActor,boardId:'earth'},destinationActor:{...destinationActor,boardId:'island'}});
  assert.equal(otherBoard.spokenText,'千叶澪前往横滨遥处');assert.match(otherBoard.geoComment,/^<!--location info/);
  assert.equal(run({destinationActor:null},true).spokenText,'千叶澪前往书店');
  assert.equal(run({originActor:null},true).spokenText,'{{user}}前往横滨遥处');
  assert.equal(run({originActor:null},false).spokenText,'前往横滨遥处');
  assert.match(run({mode:'location_only'}).geoComment,/^<!--location info/);
  assert.match(run({independentBoard:true}).geoComment,/^<!--location info/);
});

test('手机出发成功180ms后收起，失败和桌面保持展开，原位回馈前后按钮定宽',systemBrowser,async t=>{
  const result=await runLayoutCheck(t,['desktop','portrait','mobile'],
    "import {createMapCastDeparture} from '/ui/map-cast-departure.js';",async()=>{
      const mobile=new URLSearchParams(location.search).get('layout')==='mobile';const host=document.createElement('footer');document.body.append(host);
      const css=document.createElement('link');css.rel='stylesheet';css.href='/ui/map-cast-departure.css';await new Promise(resolve=>{css.onload=resolve;document.head.append(css);});
      let count=0,ok=false,focus,chosen,hostWork=0;
      const footer=createMapCastDeparture({host,isMobile:()=>mobile,onDepart:()=>({ok,writtenAt:Date.now()-hostWork}),onClose:restore=>{count++;focus=restore;},onMode:id=>{chosen=id;}});
      const view={origin:{id:'1',name:'甲地'},destination:{id:'2',name:'乙地'},mode:'location_only',modes:[{id:'location_only',label:'仅地点'}],ready:true};
      const btn=host.querySelector('[data-cast-route-action="depart"]'), close=host.querySelector('[data-cast-route-action="close"]');
      if(mobile&&close.getBoundingClientRect().width<72)throw Error('无路线底栏收起过窄');
      footer.update(view);if(mobile&&close.getBoundingClientRect().width!==38)throw Error('路线底栏关闭按钮尺寸错误');
      if(mobile){
        host.style.setProperty('--lj-cast-touch','41px');host.style.setProperty('--lj-cast-close-wide','78px');footer.update({});
        if(close.offsetWidth!==78||close.offsetHeight<41)throw Error('无路线控件忽略宿主缩放');
        footer.update(view);const clear=host.querySelector('[data-cast-route-action="clear"]');
        if(close.offsetWidth!==41||close.offsetHeight<41||clear.offsetWidth<41||clear.offsetHeight<41)throw Error('路线底栏没有补偿宿主缩放');
      }
      const width=btn.offsetWidth;btn.click();await new Promise(r=>setTimeout(r,185));if(count)throw Error('失败错误收起');
      ok=true;btn.click();await new Promise(r=>setTimeout(r,140));if(count||!btn.textContent.includes('已填入')||btn.offsetWidth!==width)throw Error('回馈/定宽/延迟错误');
      await new Promise(r=>setTimeout(r,55));if(count!==(mobile?1:0)||mobile&&focus!==false)throw Error('手机未收起或抢走输入焦点');
      await new Promise(r=>setTimeout(r,1100));if(btn.textContent!=='出发 ↳')throw Error('未恢复按钮');
      if(mobile){
        btn.click();await new Promise(r=>setTimeout(r,20));footer.cancelAutoClose();await new Promise(r=>setTimeout(r,185));
        if(count!==1)throw Error('旧计时器关闭重开的名录');
        close.click();if(count!==2||focus!==true)throw Error('手动收起焦点错误');
        hostWork=80;btn.click();await new Promise(r=>setTimeout(r,125));if(count!==3||focus!==false)throw Error('未扣除宿主写入后的处理耗时');
        host.style.width='230px';
        const modes=[{id:'public_transit',label:'电车 20分'},{id:'driving',label:'打车 18分'},...view.modes];footer.update({...view,modes});
        const picker=host.querySelector('[data-route-mode-picker]'),chip=host.querySelector('.lj-cast-route-modes button');
        if(!picker.offsetWidth||chip.offsetWidth)throw Error('小宽度未折叠为方式签');
        picker.click();const choice=host.querySelector('.lj-cast-route-options button');if(!choice.offsetWidth)throw Error('方式签没有展开');
        choice.click();if(chosen!=='public_transit'||picker.getAttribute('aria-expanded')!=='false')throw Error('方式选择无效');
        host.style.width='380px';if(picker.offsetWidth||!chip.offsetWidth)throw Error('足宽未展开方式签');
      }
      footer.destroy();
    });
  assert.deepEqual(result,['ok','ok','ok']);
});
