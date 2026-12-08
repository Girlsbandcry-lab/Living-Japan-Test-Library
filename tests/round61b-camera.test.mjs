import test from 'node:test';
import assert from 'node:assert/strict';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';
import {createCameraFrames,createCastFlights,fitCastCamera,projectToCamera} from '../src/cast-map-camera.js';

test('动画在两端之间逐帧移动，新飞行或用户手势会取消未完成请求',async()=>{
  let next=0;const pending=new Map();
  const flight=createCastFlights(fn=>{pending.set(++next,fn);return next;},id=>pending.delete(id));
  function tick(time){const batch=[...pending.values()];pending.clear();for(const fn of batch)fn(time);}
  const applied=[], from={scale:1,center:[100,20]},to={scale:8,center:[250,120]};
  let current=flight.begin(()=>true);
  const first=flight.move(from,to,true,current,view=>applied.push(view));
  tick(0);tick(100);
  assert.ok(applied[1].center[0]>100 && applied[1].center[0]<250);
  assert.ok(applied[1].scale>1 && applied[1].scale<8);
  current=flight.begin(()=>true);
  assert.equal(await first,false);
  const second=flight.move(applied.at(-1),to,true,current,view=>applied.push(view));
  tick(100);tick(300);assert.equal(await second,true);assert.deepEqual(applied.at(-1),to);
  const interrupted=flight.move(to,from,true,current,view=>applied.push(view));
  flight.cancel();tick(600);assert.equal(await interrupted,false);assert.deepEqual(applied.at(-1),to);
});

test('仅投影图钉不会发布新视野，重复地图画面也不多发通知',()=>{
  const changes=[],frames=createCameraFrames(v=>changes.push(v));
  frames.publish('sheet',20,30,100,50,340,250);
  const initial=frames.get();
  for(let i=0;i<1000;i++) assert.deepEqual(projectToCamera([.2,.2],initial),{x:40,y:40,visible:true});
  frames.publish('sheet',20,30,100,50,340,250);
  assert.equal(changes.length,1);assert.equal(frames.get(),initial);
  frames.publish('sheet',300,30,100,50,340,250);
  assert.deepEqual(projectToCamera([1,.2],frames.get()),{x:400,y:40,visible:false});
  assert.equal(changes.length,2);
  assert.equal(fitCastCamera([[2,5],[2,5]],100,100,()=>null,35,620).scale,35);
});

test('三端地图控制器切主题和图幅，东京大阪同屏，刷新头像只读画面',systemBrowser,async t=>{
  const layouts=['desktop','portrait','mobile'];
  const imports="import {createMapRenderer} from '/src/map-renderer.js';";
  const results=await runLayoutCheck(t,layouts,imports,async()=>{
    const layout=new URL(location.href).searchParams.get('layout'), w=innerWidth;
    const verify=(value,label)=>{if(!value)throw new Error(layout+' '+label);};
    document.body.replaceChildren();
    const section=document.createElement('div'),upper=document.createElement('div'),surface=document.createElement('div');
    section.style.cssText='position:relative;width:100%;height:570px';
    upper.style.cssText='position:absolute;inset:0 0 auto;height:310px';
    surface.style.cssText='position:absolute;inset:0';
    section.append(surface,upper);document.body.append(section);
    // This fixture exercises the real canvas and camera without loading unrelated remote land files.
    const originalFetch=window.fetch;
    window.fetch=(url,...args)=>String(url).includes('/japan-land-seams/')
      ? Promise.resolve(new Response('[]')) : originalFetch(url,...args);
    let drawings=0, notifications=0, reads=0;
    const clear=CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect=function(...args){drawings++;return clear.apply(this,args);};
    const options={interactionViewport:upper,onCameraFrame(){notifications++;},
      getCastFrame:(_x,_y,width,height)=>({width:width*.64,height:height-56,x:width*.32,y:height/2})};
    const loc=(id,longitude,latitude,regionCode)=>({id,name:id,regionCode,coordinates:{longitude,latitude}});
    const tokyo=loc('东京',139.767,35.681,'13'), osaka=loc('大阪',135.496,34.702,'27');
    const catalog={projection:()=>({xScale:2000,yScale:-2000,xOffset:-279000,yOffset:71500}),
      regions:()=>[{code:'kinki',regionCodes:['26','27']},{code:'26'},{code:'27'},{code:'metro',regionCodes:['11','12','13','14']}],
      landOverview:async()=>[],loadRegion:async code=>({map:{capitalRailVersion:code==='metro'?1:0,
        regionCodes:code==='metro'?['11','12','13','14']:code==='kinki'?['26','27']:[code],railways:[],land:[],labels:[]}}),
      viewport:async()=>{reads++;return {entities:[],anchors:[]};}};
    const national=createMapRenderer(surface,{catalog,...options});
    try{
      await national.setRegion('metro');national.paintLayout();
      verify(national.castOverlayHost()===surface,'国图上的覆盖层宿主');
      verify(national.canLocateCast(osaka) && !national.canLocateCast({id:'空位'}),'跨区及无坐标判断');
      for(const theme of ['day','night']){
        national.setTheme(theme);
        const result=await national.fitCastEntities([tokyo,osaka,{id:'空位'}],{animate:false});
        national.paintLayout();verify(result.total===3 && result.located===2,'计数');
        for(const entity of [tokyo,osaka]){
          const p=national.projectEntity(entity);
          verify(p.visible && p.x>=35 && p.x<=surface.clientWidth*.64-35 && p.y>=58 && p.y<=upper.clientHeight-58,'两地避开抽屉和边缘 '+JSON.stringify(p));
        }
        const saved=national.getView();
        verify(saved.castExtent?.length===5,'跨出四县相机边界');
        await national.setView(saved);national.paintLayout();
        verify(national.projectEntity(osaka).visible,'鸟瞰还原');
        const paints=drawings, frames=notifications, queries=reads;
        for(let i=0;i<32;i++)national.projectEntity(i%2?tokyo:osaka);
        verify(drawings===paints && notifications===frames && reads===queries,'仅更新头像触发底图或资料读取');
        const single=await national.fitCastEntities([tokyo,{...tokyo,id:'东京同址'}],{animate:false});
        national.paintLayout(); const a=national.projectEntity(tokyo);
        verify(single.located===2 && Math.abs(a.x-surface.clientWidth*.32)<.01 && national.getView().scale===35,'同址使用可读街级');
      }
      const pending=national.fitCastEntities([tokyo,osaka]);
      national.suspendLayout();verify(await pending===false,'布局离场中止动画');
      national.activateLayout();
      const kyoto=loc('京都',135.757,34.985,'26');
      const shared=await national.fitCastEntities([osaka,kyoto],{animate:false});
      national.paintLayout();verify(shared.located===2 && national.getView().regionCode==='kinki','读取两府共同的地区图');
      verify(national.projectEntity(osaka).visible && national.projectEntity(kyoto).visible,'两府点位均可见');
      await national.setRegion('metro');national.paintLayout();
      verify(!national.getView().castExtent && national.getView().scale===.45,'手动地区归位');
    }finally{national.destroy();window.fetch=originalFetch;CanvasRenderingContext2D.prototype.clearRect=clear;}
    const board={id:'scene',maps:[{id:'a'},{id:'b',geoReference:{width:1300,height:550}}]};
    const map=createMapRenderer(surface,{board,catalog:{mapPlaces:()=>[]},...options});
    const marker=(id,mapId,mapX,mapY)=>({id,name:id,coordinates:{mapId,mapX,mapY}});
    const home=marker('家','a',.5,.5), east=marker('东','b',.82,.7), west=marker('西','b',.14,.21);
    try{
      verify(map.canLocateCast(east),'未打开图幅可定位');
      const result=await map.fitCastEntities([home,west,east],{animate:false});map.paintLayout({measure:true});
      verify(result.total===3 && result.located===2 && map.getView().mapId==='b','选最多可见的图幅');
      verify(map.castOverlayHost().classList.contains('lj-board-viewport') && map.projectEntity(home)===null,'板块独立坐标');
      verify([east,west].every(row=>map.projectEntity(row).visible),'板块双点落在边界内');
      verify(map.getCameraFrame().height===upper.clientHeight && map.getCameraFrame().width<=w,'可交互高度');
      const equal=await map.fitCastEntities([home,east],{animate:false});verify(equal.located===1 && map.getView().mapId==='b','数量相同时保留当前图幅');
      const pending=map.fitCastEntities([west]);map.suspendLayout();
      verify(await pending===false,'板块布局离场中止动画');
    }finally{map.destroy();}
  },{'/fixture/check-camera.json':{}});
  assert.deepEqual(results,layouts.map(()=>'ok'));
});
