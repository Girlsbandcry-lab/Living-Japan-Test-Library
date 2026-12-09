import test from 'node:test';
import assert from 'node:assert/strict';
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
