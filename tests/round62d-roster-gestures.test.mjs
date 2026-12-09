import test from 'node:test';
import assert from 'node:assert/strict';
import {mountToolbarClearance} from '../ui/map-toolbar-clearance.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('名录净点、真实地图空白通知、多指、关闭键和手机列表手势',systemBrowser,async t=>{
  const imports="import {bindMapCastRosterGestures} from '/ui/map-cast-roster-gestures.js';";
  const result=await runLayoutCheck(t,['desktop'],imports,()=>{
    document.body.innerHTML='<main style="position:fixed;inset:0;background:white"><button>人数</button>'+
      '<section style="position:absolute;top:0;left:100px"><header>名录</header><div class="lj-cast-roster-list" style="height:50px;overflow:auto"><div style="height:150px">角色</div></div></section></main>';
    const drawer=document.querySelector('section'), outside=document.querySelector('main'), toggle=outside.querySelector('button');
    const list=drawer.querySelector('.lj-cast-roster-list');
    let phone=false,full=false,restore=false,closes=0;
    const control=bindMapCastRosterGestures({drawer,toggles:[toggle],isPhone:()=>phone,isFull:()=>full,
      close:focus=>{closes++;drawer.hidden=true;restore=focus;}});
    const check=(value,label)=>{if(!value)throw new Error(label);};
    const pointer=(type,x,id=1,primary=true)=>outside.dispatchEvent(new PointerEvent(type,{bubbles:true,clientX:x,clientY:75,pointerId:id,button:0,isPrimary:primary}));
    pointer('pointerdown',35);pointer('pointermove',85);pointer('pointermove',35);pointer('pointerup',35);
    check(!control.onEmptyTap()&&!drawer.hidden,'走50像素折返不能误关');
    pointer('pointerdown',35);pointer('pointerdown',40,2,false);pointer('pointerup',40,2,false);pointer('pointerup',35);
    check(!control.onEmptyTap()&&!drawer.hidden,'捏合不能误关');
    pointer('pointerdown',35);pointer('pointerup',41);
    check(!drawer.hidden,'实际地图回调之前保留');
    check(control.onEmptyTap()&&drawer.hidden,'6像素仍是净点');
    drawer.hidden=false;document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    check(drawer.hidden&&restore,'Esc关闭并恢复工具按钮焦点');
    drawer.hidden=false;phone=true;
    pointer('pointerdown',38);check(!drawer.hidden,'手机按下不提前关');pointer('pointerup',38);
    check(drawer.hidden,'手机松开即关');
    const swipe=(dx,dy)=>{
      for(const [type,x,y] of [['touchstart',110,30],['touchend',110+dx,30+dy]]){
        const point=new Touch({identifier:3,target:list,clientX:x,clientY:y});
        list.dispatchEvent(new TouchEvent(type,{bubbles:true,touches:type==='touchstart'?[point]:[],changedTouches:[point]}));
      }
    };
    drawer.hidden=false;swipe(35,1);check(!drawer.hidden,'35像素不关');
    swipe(36,12);check(drawer.hidden,'右滑36像素');
    drawer.hidden=false;swipe(5,70);check(!drawer.hidden,'常规版上下滚列表');
    full=true;list.scrollTop=30;swipe(2,55);check(!drawer.hidden,'大图已滚动不吃掉下滑');
    list.scrollTop=0;swipe(2,36);check(drawer.hidden,'大图从列表顶端下拉');
    const pen=(type,x,y)=>list.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:7,pointerType:'pen',button:0,isPrimary:true,clientX:x,clientY:y}));
    drawer.hidden=false;const previous=closes;
    pen('pointerdown',110,20);pen('pointermove',146,22);pen('pointerup',146,22);
    check(drawer.hidden&&closes===previous+1,'手机布局触控笔单指右滑36只收一次');
    drawer.hidden=false;list.scrollTop=24;
    pen('pointerdown',110,20);pen('pointerup',111,57);
    check(!drawer.hidden,'已有滚动位置的触控笔下滑保留名录');
    list.scrollTop=0;pen('pointerdown',110,20);pen('pointerup',112,56);
    check(drawer.hidden,'手机全图触控笔从顶部下拉36');
    drawer.hidden=false;outside.hidden=true;
    const escape=new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true});
    parent.document.dispatchEvent(escape);
    check(!escape.defaultPrevented && !drawer.hidden,'隐藏工作区不拦截酒馆的Esc');
    outside.hidden=false;
    drawer.hidden=false;control.destroy();pointer('pointerdown',38);pointer('pointerup',38);
    check(!drawer.hidden,'销毁后卸掉侦听器');
  });
  assert.deepEqual(result,['ok']);
});

test('山雀占住右侧时缩放栏能避开地图档位，山雀离开后恢复原位',()=>{
  const rect=(left,top,width,height)=>({left,top,width,height,right:left+width,bottom:top+height});
  const view=rect(0,0,600,400), modes=rect(535,0,65,144);
  let bird=rect(568,267,32,30), paint;
  const node=r=>({getBoundingClientRect:()=>r});
  class Observer {observe(){} disconnect(){}}
  const doc={querySelectorAll:()=>[node(bird)],getElementById:()=>null};
  const win={frameElement:{...node(view),ownerDocument:doc,clientWidth:600,clientHeight:400},
    ResizeObserver:Observer,MutationObserver:Observer,requestAnimationFrame(fn){paint=fn;return 1},cancelAnimationFrame(){}};
  const bar={ownerDocument:{defaultView:win},style:{},addEventListener(){},removeEventListener(){},
    parentElement:{...node(view),querySelectorAll(selector){return selector.includes('.density7')?[node(modes)]:[]}},
    getBoundingClientRect(){const [dx,dy]=(this.style.translate || '0 0').split(' ').map(parseFloat);return rect(565+dx,145+dy,35,128)}};
  const overlaps=(a,b)=>a.right>b.left && a.left<b.right && a.bottom>b.top && a.top<b.bottom;
  const controller=mountToolbarClearance([bar]);
  paint();
  assert.equal(overlaps(bar.getBoundingClientRect(),modes),false);
  assert.equal(overlaps(bar.getBoundingClientRect(),bird),false);
  bird=rect(0,0,0,0);
  controller.refresh();paint();
  assert.equal(bar.style.translate,'');
  controller.destroy();
});

test('宿主短签移入角色名录时横移保留列表空间，移开后恢复；工具条无须移动',systemBrowser,async t=>{
  const imports="import {mountToolbarClearance} from './map-toolbar-clearance.js'; import {createMapCastRosterLayout} from './map-cast-roster-layout.js';";
  const result=await runLayoutCheck(t,['desktop'],imports,async()=>{
    const css=document.createElement('link');css.rel='stylesheet';css.href='/ui/map-cast-roster.css';
    await new Promise(resolve=>{css.onload=resolve;document.head.append(css);});
    frameElement.width=760;frameElement.height=680;
    const surface=document.createElement('main');
    surface.style.cssText='position:fixed;inset:0 auto auto 0;width:740px;height:610px';
    surface.innerHTML='<div style="position:absolute;right:0;top:20px;width:36px;height:36px"><button>名录</button></div>'+
      '<aside id="placeDock" style="display:block!important;position:absolute!important;inset:380px auto auto 480px!important;width:260px!important;height:220px!important;max-height:none!important"></aside>'+
      '<section class="lj-map-cast-drawer"><header>角色名录</header><div class="lj-map-cast-roster"><div class="lj-cast-roster-list"><ul class="lj-roster-list"></ul></div></div><footer>路线</footer></section>';
    document.body.replaceChildren(surface);
    const bar=surface.firstElementChild,drawer=surface.lastElementChild,list=drawer.querySelector('ul');
    drawer.style.transition='none';drawer.style.translate='none';
    for(let i=0;i<20;i++) {const li=document.createElement('li');li.style.height='52px';li.textContent='角色'+i;list.append(li);}
    const host=parent.document.createElement('section'),chip=parent.document.createElement('button');
    host.id='living-japan-cast-pc';chip.className='lj-cast-micro';chip.style.cssText='position:fixed;left:-300px;top:0;width:70px;height:30px';
    host.append(chip);parent.document.body.append(host);
    const layout=createMapCastRosterLayout(drawer,()=>false), place=()=>layout.place(bar.firstElementChild);
    place();
    const original=drawer.getBoundingClientRect(), f=frameElement.getBoundingClientRect();
    // Chrome's dump-dom virtual clock advances timers independently of its compositor.
    const request=window.requestAnimationFrame, cancel=window.cancelAnimationFrame;
    window.requestAnimationFrame=callback=>setTimeout(callback,1);window.cancelAnimationFrame=clearTimeout;
    const controller=mountToolbarClearance([bar],place);
    try {
      const waitFor=async test=>{for(let i=0;i<50;i++){if(test())return;await new Promise(r=>setTimeout(r,20));}throw Error('名录未按宿主短签的新位置更新');};
      await new Promise(r=>setTimeout(r,20));
      chip.style.left=(f.left+frameElement.clientLeft+original.right-32)+'px';
      chip.style.top=(f.top+frameElement.clientTop+original.top+original.height*.49)+'px';
      await waitFor(()=>drawer.getBoundingClientRect().right<original.right-32);
      const shifted=drawer.getBoundingClientRect();
      if(shifted.height<original.height-1 || original.left-shifted.left>50 || bar.style.translate) throw Error('靠原锚点让开短签即可保住原行数，不应移到可以显示更多人的远侧：'+JSON.stringify({original,shifted}));
      chip.style.left=(f.left+frameElement.clientLeft+original.right-78)+'px';
      await waitFor(()=>drawer.getBoundingClientRect().right<original.right-80);
      const expanded=drawer.getBoundingClientRect();
      if(expanded.height<original.height-1 || original.left-expanded.left>original.width/3 || bar.style.translate) throw Error('展开的宿主控件旁仍有足够右侧空间，名单不应缩成一行');
      chip.style.left='-300px';
      await waitFor(()=>Math.abs(drawer.getBoundingClientRect().left-original.left)<1);
    } finally {controller.destroy();host.remove();window.requestAnimationFrame=request;window.cancelAnimationFrame=cancel;}
  });
  assert.deepEqual(result,['ok']);
});

test('普通和大图名录按设备锚定，横版右栏内滚并只允许纵向拖动，竖版下沿贴近详情',systemBrowser,async t=>{
  const result=await runLayoutCheck(t,['desktop','portrait','mobile'],"import {createMapCastRosterLayout} from './map-cast-roster-layout.js';",async()=>{
    const css=document.createElement('link');css.rel='stylesheet';css.href='/ui/map-cast-roster.css';
    await new Promise(resolve=>{css.onload=resolve;document.head.append(css);});
    const mode=new URLSearchParams(location.search).get('layout'),wide=mode==='desktop';
    const check=(ok,msg)=>{if(!ok)throw Error(mode+' '+msg);};
    frameElement.dataset.layout=mode;frameElement.width=wide?1000:390;frameElement.height=650;
    const surface=document.createElement('main');
    surface.style.cssText='position:fixed;left:0;top:0;width:100%;height:600px';
    surface.innerHTML='<nav style="position:absolute;right:0;top:40px;width:34px"><button>名录</button></nav>'+
      '<section class="lj-map-cast-drawer"><header>角色名录</header><div class="lj-map-cast-roster"><div class="lj-cast-roster-list"><ul class="lj-roster-list"></ul></div></div><footer>路线</footer></section><aside></aside>';
    document.body.replaceChildren(surface);
    const [tools,drawer,card]=surface.children,rows=drawer.querySelector('ul');
    drawer.style.transition='none';drawer.style.animation='none';drawer.style.translate='none';
    let full=false;const layout=createMapCastRosterLayout(drawer,()=>full);
    for(full of [false,true]){
      card.id=wide?(full?'mapCompact7':''):(full?'placeDock':'mapFeed');card.className=wide&&!full?'side7':'';
      const side=wide&&!full;
      card.style.cssText='position:absolute!important;inset:auto!important;left:'+(side?'100%':'0')+'!important;top:'+(full?'369px':side?'0px':'600px')+'!important;width:100%!important;height:150px!important;display:block!important';
      for(const count of [2,20]) {
        rows.replaceChildren(...Array.from({length:count},(_,i)=>{const el=document.createElement('li');el.textContent='角色'+i;el.style.height='50px';return el;}));
        layout.place(tools.firstElementChild);
        const d=drawer.getBoundingClientRect(),bound=side?surface.getBoundingClientRect().bottom:card.getBoundingClientRect().top;
        check(d.bottom<=bound-3,'越过焦点或地图下沿');
        if(wide) {
          check(Math.abs(d.right-tools.getBoundingClientRect().left+5)<=1,'右锚点 '+[d.right,tools.getBoundingClientRect().left,count,full]);
          if(full) {layout.dragBy(-400,120);const moved=drawer.getBoundingClientRect();check(Math.abs(moved.left-d.left)<1 && moved.bottom<=bound-3,'顶栏拖出了右栏或焦点上界');}
        } else check(bound-d.bottom<=5,'竖版下沿漂离详情 '+(bound-d.bottom));
        if(count===20) {const l=drawer.querySelector('.lj-cast-roster-list');check(l.scrollHeight>l.clientHeight,'长列表没有内滚');}
      }
      if(mode==='portrait' && !full) {
        rows.replaceChildren(rows.firstElementChild);
        layout.place(tools.firstElementChild);const old=drawer.getBoundingClientRect();
        const obstacle=document.createElement('div');obstacle.className='lj-route-idle-strip';
        obstacle.style.cssText='position:absolute!important;inset:auto!important;left:'+(old.right-24)+'px!important;top:425px!important;width:60px!important;height:90px!important;display:block!important';
        surface.append(obstacle);layout.place(tools.firstElementChild);
        const corrected=drawer.getBoundingClientRect();
        check(corrected.right<obstacle.getBoundingClientRect().left && Math.abs(card.getBoundingClientRect().top-corrected.bottom-4)<=1,'单人也要横移到仍能贴详情的位置');
        obstacle.remove();
      }
    }
  });
  assert.deepEqual(result,['ok','ok','ok']);
});
