import test from 'node:test';
import assert from 'node:assert/strict';
import {castFanOffsets,clusterCastPoints} from '../ui/map-cast-pins-layout.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('按屏幕欧式距离严格小于24像素聚合，分组不随平移或名册倒序而变化',()=>{
  const points=[{id:'a',x:22,y:0},{id:'b',x:45,y:0},{id:'c',x:60,y:14},{id:'d',x:84,y:14}];
  const ids=rows=>clusterCastPoints(rows).map(group=>group.map(p=>p.id).sort().join('')).sort();
  assert.deepEqual(ids(points),['abc','d']);
  assert.deepEqual(ids(points.toReversed().map(p=>({...p,x:p.x-500.25,y:p.y+337}))),['abc','d']);
  for(const [x,y] of [[20,24],[170,25],[371,278],[195,150]]) {
    const offsets=castFanOffsets(12,x,y,390,300);
    for(const p of offsets){
      assert.ok(x+p.x>=16 && x+p.x<=374 && y+p.y>=16 && y+p.y<=284);
      for(const q of offsets) if(q!==p) assert.ok(Math.hypot(q.x-p.x,q.y-p.y)>=29);
    }
  }
});

test('透明控件裁去角色层及命中区，交叠处、平移、移动控件和收起均保留原位图钉',systemBrowser,async t=>{
  const result=await runLayoutCheck(t,['mobile'],"import {createMapCastPins} from '/ui/map-cast-pins.js';",async()=>{
    const surface=document.createElement('div'), a=document.createElement('div'), b=document.createElement('div');
    const sheet=document.createElement('link');sheet.rel='stylesheet';sheet.href='/ui/map-cast-pins.css';
    await new Promise(resolve=>{sheet.onload=resolve;document.head.append(sheet);});
    surface.style.cssText='position:fixed;inset:0;width:300px;height:250px';document.body.replaceChildren(surface,a,b);
    a.style.cssText='position:fixed;left:10px;top:60px;width:120px;height:100px;pointer-events:none';
    b.style.cssText='position:fixed;left:90px;top:75px;width:90px;height:80px;pointer-events:none';
    let frame={key:'one',width:300,height:250,scaleX:1,scaleY:1,offsetX:0,offsetY:0}, projections=0, reads=0;
    const pins=createMapCastPins({surface,project:p=>{projections++;return p;},getCameraFrame:()=>frame,
      getObstacles:(layer,w,h,watch)=>{reads++;return [a,b].flatMap(n=>{watch(n);return n.hidden?[]:[n.getBoundingClientRect()];});}});
    const ids=[['left',45],['both',110],['right',160],['free',220]];
    const check=(v,s)=>{if(!v)throw Error(s);};
    const pinAt=x=>document.elementFromPoint(x,100)?.closest('[data-cast-pin-id]')?.dataset.castPinId;
    const settle=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    try {
      pins.setPoints(ids.map(([id,x])=>({id,name:id,entity:{x,y:115}})));
      pins.setSelected('both',{pulse:true});await settle();
      check(!pinAt(45)&&!pinAt(110)&&!pinAt(160)&&pinAt(220)==='free','两块及重叠处都应被裁掉');
      const cover=id=>getComputedStyle(surface.querySelector('[data-cast-pin-id="'+id+'"]')).visibility==='hidden';
      check(cover('both') && !cover('free'),'中心被挡的整枚人物标记连名签收起');
      const before=projections, startReads=reads;
      frame={...frame,offsetX:30};pins.syncCamera(frame);
      check(projections===before && reads===startReads && pinAt(190)==='right' && !pinAt(140),'平移复用固定的控件裁切');
      check(!cover('right') && cover('both'),'头像中心移出控件后马上恢复');
      a.style.left='175px';await settle();
      check(pinAt(75)==='left'&&!pinAt(190)&&!pinAt(250),'移动控件后命中区也要移动');
      a.hidden=b.hidden=true;await settle();
      check(ids.every(([id,x])=>pinAt(x+30)===id),'收起后全部角色在原地图坐标可点');
      pins.setPoints(['first','second'].map(id=>({id,name:id,entity:{x:190,y:115}})));
      a.hidden=false;await settle();
      const stack=surface.querySelector('[data-cast-pin-group]');
      check(stack && getComputedStyle(stack).visibility==='hidden','头像叠放钮与散点使用同样的隐藏规则');
      a.hidden=true;await settle();check(getComputedStyle(stack).visibility==='visible','叠放钮依原位还原');
    } finally {pins.destroy();}
  },{'/fixture/pin-clip.json':{}});
  assert.deepEqual(result,['ok']);
});

test('实际 Chromium 三端日夜：12人扇出可逐个点、悬停/触摸/键盘、稳定节点与平移零逐点投影',systemBrowser,async t=>{
  const layouts=['desktop','portrait','mobile'];
  const result=await runLayoutCheck(t,layouts,"import {createMapCastPins} from '/ui/map-cast-pins.js';",async()=>{
    const layout=new URL(location.href).searchParams.get('layout');
    const width={desktop:1000,portrait:620,mobile:390}[layout];
    frameElement.width=width;frameElement.height=700;
    const sheet=document.createElement('link');sheet.rel='stylesheet';sheet.href='/ui/map-cast-pins.css';
    const loaded=new Promise((ok,fail)=>{sheet.onload=ok;sheet.onerror=fail;});document.head.append(sheet);await loaded;
    const check=(value,msg)=>{if(!value)throw Error(layout+' '+msg);};
    const surface=document.createElement('div');
    surface.style.cssText='position:fixed;left:0;top:0;width:100%;height:300px;overflow:hidden;z-index:1000';
    document.body.replaceChildren(surface);
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=300;surface.append(canvas);
    const painter=canvas.getContext('2d');painter.fillStyle='#3d6';painter.fillRect(0,0,width,300);
    const click=(node,touch=false)=>{
      node.getAnimations().forEach(a=>a.finish());
      const r=node.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      check(node.contains(hit),'中点被遮挡 '+node.outerHTML.slice(0,120)+' '+hit?.outerHTML.slice(0,90));
      if(touch) hit.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
      hit.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));
    };
    const stable=canvas.toDataURL(),selected=[];let projections=0;
    let frame={key:'test',scaleX:1,scaleY:1,offsetX:0,offsetY:0,width,height:300};
    const pins=createMapCastPins({surface,getCameraFrame:()=>frame,onSelect:id=>selected.push(id),
      project:entity=>{projections++;return entity.missing?null:{x:entity.x*frame.scaleX+frame.offsetX,y:entity.y*frame.scaleY+frame.offsetY,visible:true};}});
    const points=Array.from({length:12},(_,i)=>({id:String(i),name:'角色'+i,placeLabel:'试验场',visible:true,entity:{x:170,y:140},
      avatarUrl:i===0?'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==':''}));
    const pin=id=>surface.querySelector('[data-cast-pin-id="'+id+'"]');
    const stack=()=>surface.querySelector('[data-cast-pin-group]');
    const blank=()=>canvas.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
    try{
      for(const theme of ['day','night']){
        document.body.dataset.theme=theme;
        const distributed=points.map((p,i)=>({...p,entity:{x:42+i%4*62,y:50+Math.floor(i/4)*67}}));
        for(let n=1;n<=12;n++){
          pins.setPoints(distributed.slice(0,n));
          check(!stack() && surface.querySelectorAll('[data-cast-pin-id]:not([hidden])').length===n,'独立图钉数 '+n);
          const start=projections;frame={...frame,offsetX:n};pins.syncCamera(frame);
          check(projections===start,'纯平移重算 '+n+' 个图钉');
        }
        frame={...frame,offsetX:0};pins.syncCamera(frame);
        pins.setPoints([points[0]]);
        const first=pin('0');check(!first.hidden && !stack() && first.querySelector('img').getAttribute('src'),'单枚头像');
        const singleLabel=first.querySelector('.lj-cast-pin-caption');
        check(singleLabel.getBoundingClientRect().bottom<=first.getBoundingClientRect().bottom-10,'单人名牌遮住同点路线标签');
        const beforeTopPan=projections;frame={...frame,offsetX:width-182,offsetY:-120};pins.syncCamera(frame);
        const edgeBox=singleLabel.getBoundingClientRect(),surfaceBox=surface.getBoundingClientRect();
        check(edgeBox.top>=first.getBoundingClientRect().bottom+12 && edgeBox.top>=surfaceBox.top && edgeBox.bottom<=surfaceBox.bottom && edgeBox.right<=surfaceBox.right,'地图右上边缘裁切单人名牌');
        frame={...frame,offsetX:0,offsetY:0};pins.syncCamera(frame);
        check(projections===beforeTopPan && singleLabel.getBoundingClientRect().bottom<=first.getBoundingClientRect().bottom-10,'拖回中央后未恢复名牌位置');
        const nick={...points[0],nickname:'小澄'};
        pins.setPoints([nick]);check(pin('0')===first && first.querySelector('.lj-cast-pin-name').textContent==='小澄' &&
          first.getAttribute('aria-label')==='小澄 · 试验场','更新昵称不会重建图钉');
        pins.setPoints([nick,points[1]]);
        check(stack().title==='小澄、角色1' && stack().getAttribute('aria-label').includes('小澄、角色1'),'聚合标题跟随昵称，未设昵称回到规范名');
        pins.setPoints([points[0]]);
        const image=first.querySelector('img');await image.decode();
        check(image.naturalWidth===1 && !image.hidden,'真实头像解码');
        click(first);check(selected.at(-1)==='0','单枚角色');
        pins.setPoints(points);
        const oldStack=stack();
        check(oldStack.querySelector('.lj-cast-stack-count').textContent==='12','角标人数');
        check(first===pin('0') && first.hidden,'角色节点未复用或关闭时仍遮挡');
        click(oldStack,true);
        check(oldStack.getAttribute('aria-expanded')==='true','轻触打开聚合');
        click(oldStack,true);check(first.hidden,'再点聚合收回');
        click(oldStack,true);
        for(const point of points) {
          const name=pin(point.id).querySelector('.lj-cast-pin-name');
          check(name.clientWidth>0 && name.scrollWidth<=name.clientWidth+1 && name.textContent===point.name,'聚簇展开后名牌全文可读 '+point.id);
          click(pin(point.id),true);
        }
        check(selected.slice(-12).join(',')===points.map(p=>p.id).join(','),'扇出12个角色能逐一独立选择');
        blank();check(pin('1').hidden && oldStack.getAttribute('aria-expanded')==='false','轻触空白收回');
        oldStack.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
        check(!pin('3').hidden,'鼠标悬停展开');
        pin('3').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
        check(pin('3').hidden && document.activeElement===oldStack,'Esc收起并回到聚合');
        oldStack.click();
        check(document.activeElement===first,'键盘展开后聚焦首个角色');
        blank();pins.setSelected('3',{pulse:true});
        check(!pin('3').hidden && pin('3').getAttribute('aria-pressed')==='true','侧栏定位高亮聚合内人物');
        blank();
        const before=projections,observer=new MutationObserver(()=>{});
        observer.observe(surface.querySelector('.lj-cast-pin-plane'),{attributes:true,childList:true,subtree:true});
        for(let k=1;k<=60;k++){frame={...frame,offsetX:k*.5,offsetY:k*.125};pins.syncCamera(frame);}
        const records=observer.takeRecords();observer.disconnect();
        check(projections===before && records.length===60 && records.every(r=>r.target.className==='lj-cast-pin-plane' && r.attributeName==='style'),
          '纯平移原本只应移动一个图层 '+[projections-before,records.length]);
        check(pin('0')===first && stack()===oldStack,'平移重建节点');
        frame={...frame,offsetX:0,offsetY:0};pins.syncCamera(frame);
        const separate=[points[0],{...points[1],entity:{x:193,y:140}}];
        pins.setPoints(separate);check(stack(),'23px未聚合');
        frame={...frame,scaleX:2};pins.syncCamera(frame);
        check(!stack() && !pin('0').hidden && !pin('1').hidden,'放大至46px应分离');
        frame={...frame,scaleX:1};pins.syncCamera(frame);
        const edge=points.map(p=>({...p,entity:{x:width-17,y:25}}));
        pins.setPoints(edge);click(stack(),true);
        for(const point of edge)click(pin(point.id),true);
        blank();pins.setPoints([edge[0]]);
        check(pin('0').querySelector('.lj-cast-pin-caption').getBoundingClientRect().right<=width,'靠右简签裁切');
        pins.setPoints([points[0],{...points[1],visible:false},{...points[2],entity:{missing:true}}]);
        check(!stack() && !pin('0').hidden && pin('1').hidden && pin('2').hidden,'仅显示有坐标且打开的图钉');
        const img=pin('0').querySelector('img');
        const failed=new Promise(done=>img.addEventListener('error',done,{once:true}));
        pins.setPoints([{...points[0],avatarUrl:'data:image/png;base64,ZmFpbA=='}]);
        await failed;
        check(img.hidden && getComputedStyle(first.querySelector('.lj-cast-pin-symbol')).display!=='none','头像解码失败时简钉仍可见');
        check(canvas.toDataURL()===stable,'覆盖图层改变底层画布像素');
      }
    }finally{pins.destroy();}
    check(!surface.querySelector('.lj-cast-pin-overlay'),'关闭未移除覆盖层');
  },{'/fixture/round61b-pins.json':{}});
  assert.deepEqual(result,layouts.map(()=>'ok'));
});
