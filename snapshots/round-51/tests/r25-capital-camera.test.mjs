import assert from 'node:assert/strict';
import test from 'node:test';
import {createNationalMap} from '../src/national-map.js';
import {CAPITAL_FULL_BOUNDS, capitalFitScale} from '../src/map-levels.js';

function camera(t,cameraStations=[],roadRows=[],getLivingAreaFrame,{paint={},viewport,catalog={},getFocusFrame}={}) {
  let size={width:800,height:500}, serial=0;
  const frames=new Map(), handlers=new Map();
  const saved=[globalThis.requestAnimationFrame,globalThis.cancelAnimationFrame,globalThis.matchMedia];
  globalThis.requestAnimationFrame=cb=>{frames.set(++serial,cb);return serial;};
  globalThis.cancelAnimationFrame=id=>frames.delete(id);
  globalThis.matchMedia=query=>({matches:query.includes('reduced-motion')});
  const ctx=new Proxy({measureText:()=>({width:10}),...paint},{get:(target,key)=>target[key]??(()=>{})});
  const canvas={style:{},dataset:{},setAttribute(){},remove(){},removeEventListener(){},getContext:()=>ctx,
    getBoundingClientRect:()=>({left:0,top:0,...size}),addEventListener:(name,cb)=>handlers.set(name,cb)};
  const host={style:{},ownerDocument:{createElement:()=>canvas},getBoundingClientRect:canvas.getBoundingClientRect,appendChild(){}};
  canvas.ownerDocument=host.ownerDocument;
  const land=[{n:'本土',code:'13101',b:[-1200,-700,1700,1600],d:'M-1200,-700L1700,-500L1250,1600L-700,1420Z'},
    {n:'离岛',code:'13361',b:[1980,3980,2020,4020],d:'M1980,3980L2020,3980L2020,4020L1980,4020Z'}];
  const renderer=createNationalMap(host,{getLivingAreaFrame,getFocusFrame,catalog:{
    projection:()=>({}),landOverview:async()=>[],loadRegion:async()=>({map:{capitalRailVersion:1,land,cameraStations,railways:[],labels:[]}}),
    viewport:viewport || (async()=>({entities:[],anchors:[],roads:roadRows})),
    ...catalog,
  }});
  t.after(()=>{renderer.destroy();[globalThis.requestAnimationFrame,globalThis.cancelAnimationFrame,globalThis.matchMedia]=saved;});
  const render=()=>{for(const id of [...frames.keys()]){
    const cb=frames.get(id);
    if(cb){frames.delete(id);cb(performance.now());}
  }};
  const fire=(type,x,y,extra={})=>handlers.get(type)({type,clientX:x,clientY:y,timeStamp:performance.now(),
    pointerId:1,pointerType:'mouse',button:0,preventDefault(){},...extra});
  return {renderer,render,fire,resize:(width,height)=>{size={width,height};renderer.paintLayout({measure:true});},
    restore:(center,scale)=>renderer.setView({regionCode:'metro',center,scale,mode:'detail'})};
}

test('成品保留最近十个精确倍率，修改地点或遮蔽条件后重新取数',async t=>{
  const reads=[];
  const h=camera(t,[],[],undefined,{viewport:async(_code,box,options)=>{
    reads.push([options.scale,options.mode]);return {entities:[],anchors:[],roads:[]};
  }});
  const visit=scale=>h.restore([500,500],scale);
  const levels=[.45,.85,1.6,2.9,5.2,9.5,18,35,72,155,320];
  for(const scale of levels)await visit(scale);
  assert.equal(reads.length,levels.length);
  for(const scale of [9.5,18,35,72])await visit(scale);
  assert.equal(reads.length,levels.length,'同倍率来回不转给后台');
  await visit(.45);assert.equal(reads.length,levels.length+1,'第十一种视口使最久未用的成品过期');
  await h.renderer.setHiddenPlaces(['hide-a']);await visit(.45);
  assert.equal(reads.length,levels.length+2);
  h.renderer.setPlaceMarks({favoriteIds:['new-favorite'],placeEditRevision:1});
  await new Promise(done=>setImmediate(done));await visit(.45);
  assert.equal(reads.length,levels.length+3,'新星标与位置修订只用更新后的成品');
});

test('只在供给相同的首都圈倍率从高档本地降档，近景和未证实的道路重新读取',async t=>{
  const modes=[];
  let canonical=true,localRoads=true;
  const h=camera(t,[],[],undefined,{viewport:async(_code,box,o)=>{
    modes.push(o.mode);return {entities:[],anchors:[],sourceLayers:{},capitalCanonical:canonical,capitalLocalRoads:localRoads,
      roads:[{k:'residential',d:'M0,0L1,1'}],overlays:{cacheKey:'fixture',railways:[{kind:'rail',service:'branch',d:'M0,0L1,1'}],boundaries:[{adminLevel:8,d:'M0,0L1,1'}]}};
  }});
  const view=(mode,scale)=>h.renderer.setView({regionCode:'metro',center:[500,500],scale,mode});
  await view('ultra',1.2);await view('detail',1.2);await view('map',1.2);
  assert.deepEqual(modes,['ultra']);
  await view('ultra',18);await view('detail',18);assert.deepEqual(modes.slice(-2),['ultra','detail']);
  localRoads=false;await view('ultra',2.5);await view('detail',2.5);
  assert.deepEqual(modes.slice(-2),['ultra','detail']);
  canonical=false;localRoads=true;await view('ultra',2.9);await view('detail',2.9);
  assert.deepEqual(modes.slice(-2),['ultra','detail']);
});

test('连续滚轮精确经过已准备的35倍时只贴图，停手190毫秒后一次绘出72倍并恢复点击',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const paints=[],reads=[];
  let measures=0;
  const frame=()=>{measures++;return {x:400,y:250,width:800,height:500};};
  const station={id:'final-station',name:'终点站',kind:'station',mapRole:'station',railLineCount:8,coordinates:{x:502,y:500}};
  const h=camera(t,[],[],frame,{paint:{drawImage(){paints.push('preview');},clearRect(){paints.push('full');}},
    viewport:async(_code,_box,v)=>{reads.push(v.scale);return {entities:v.scale===72?[station]:[],anchors:[],roads:[]};}});
  for (const scale of [18,35,72,18]) {await h.restore([500,500],scale);h.render();}
  reads.length=0;paints.length=0;
  for(const [from,to] of [[18,35],[35,72]]) {
    const deltaY=100*Math.log(from/to);
    for(let i=0;i<4;i++){
      measures=0;h.fire('wheel',400,250,{deltaY});h.render();h.render();
      assert.equal(measures,1,'一次动画帧只量一次可见控件围成的工作区');
      if (to===35 || i<3) t.mock.timers.tick(140);
      assert.ok(!paints.includes('full'));
    }
    assert.equal(h.renderer.getView().scale,to);
  }
  assert.ok(paints.includes('preview'));
  t.mock.timers.tick(189);h.render();assert.ok(!paints.includes('full'));
  t.mock.timers.tick(1);await new Promise(done=>setImmediate(done));h.render();h.render();
  assert.deepEqual(reads,[]);assert.equal(paints.filter(op=>op==='full').length,1);
  h.fire('pointerdown',544,250);h.fire('pointerup',544,250);
  assert.equal(h.renderer.getView().selectedId,station.id);
});

test('冷街道等中心小区边界与其上级齐全后一次提交，路径宽度和可点击地点使用同一帧',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const pending=new Map(), paints=[], measured=[];
  const bounds=[490,490,510,510], area=(id,name)=>({id,name,anchorRole:'smallArea',livingAreaBounds:bounds,parentLargeAreaId:'parent'});
  const areas=[area('a','边缘区'),area('b','中心区')], parent={id:'parent',name:'生活带'};
  const station={id:'end-station',name:'终点站',kind:'station',mapRole:'station',railLineCount:8,coordinates:{x:502,y:500}};
  const h=camera(t,[],[],undefined,{paint:{clearRect:()=>paints.push('full'),measureText:text=>{measured.push(text);return {width:String(text).length*10};}},
    catalog:{livingAreaBoundary:r=>new Promise(resolve=>pending.set(r.id,resolve)),resolveLight:id=>new Promise(resolve=>pending.set(id,resolve))},
    viewport:async(_code,_rect,o)=>({entities:o.scale===35?[station]:[],anchors:[],contextAreas:areas})});
  const flush=()=>new Promise(done=>setImmediate(done));
  await h.restore([500,500],18);h.render();paints.length=0;
  const deltaY=100*Math.log(18/35);
  for(let i=0;i<4;i++){h.fire('wheel',400,250,{deltaY});h.render();}
  t.mock.timers.tick(190);await flush();h.render();await flush();
  assert.deepEqual([...pending.keys()],['a','b']);
  pending.get('a')({b:[490,490,492,492],d:'M490 490L492 490L492 492L490 492Z'});
  await flush();h.render();assert.deepEqual(paints,[]);
  pending.get('b')({b:bounds,d:'M490 490L510 490L510 510L490 510Z'});
  await flush();h.render();await flush();assert.ok(pending.has('parent'));assert.deepEqual(paints,[]);
  pending.get('parent')(parent);await flush();h.render();h.render();
  assert.deepEqual(paints,['full']);
  assert.ok(measured.some(name=>name?.includes('中心区 · 生活带')));
  h.fire('pointerdown',470,250);h.fire('pointerup',470,250);
  assert.equal(h.renderer.getView().selectedId,station.id);
});

test('首次滚到全境底限完成最后一次取数，原地再后退不取数、不重画',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const minimum=capitalFitScale(800,500), reads=[], paints=[];
  const h=camera(t,[],[],undefined,{paint:{clearRect:()=>paints.push('full'),drawImage:()=>paints.push('preview')},
    viewport:async(_code,_box,o)=>{reads.push(o.scale);return {entities:[],anchors:[]};}});
  await h.restore([500,500],minimum*1.12);h.render();reads.length=paints.length=0;
  h.fire('wheel',410,230,{deltaY:1500});h.render();
  h.fire('wheel',410,230,{deltaY:1500});h.render();
  assert.equal(h.renderer.getView().scale,minimum);
  t.mock.timers.tick(200);await new Promise(done=>setImmediate(done));h.render();
  assert.deepEqual(reads,[minimum]);assert.ok(paints.includes('full'));
  reads.length=paints.length=0;
  h.fire('wheel',410,230,{deltaY:1500});h.render();h.renderer.zoom(-1);
  t.mock.timers.tick(200);await new Promise(done=>setImmediate(done));h.render();
  assert.deepEqual({reads,paints},{reads:[],paints:[]});
});

test('同包络拖停及按钮返回均只绘一次，首都圈无专用略图的通览独立复用',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const paints=[],reads=[];
  const h=camera(t,[],[],undefined,{paint:{clearRect:()=>paints.push('full')},
    viewport:async(_code,_box,o)=>{reads.push(o.mode);return {entities:[],anchors:[]};}});
  const center=[487,517];await h.restore(center,1.2);h.render();reads.length=paints.length=0;
  h.fire('pointerdown',300,200);h.fire('pointermove',304,200);h.fire('pointerup',304,200);h.render();
  assert.deepEqual(reads,[]);assert.deepEqual(paints,['full']);
  const view=(mode,scale)=>h.renderer.setView({regionCode:'metro',center,scale,mode});
  await view('detail',2.9);await view('detail',5.2);h.render();reads.length=paints.length=0;
  h.renderer.zoom(-1);t.mock.timers.tick(200);await new Promise(done=>setImmediate(done));h.render();
  assert.deepEqual(reads,[]);assert.deepEqual(paints,['full']);
  await view('schem',1.2);await view('detail',1.2);await view('schem',1.2);
  assert.deepEqual(reads,['schem'],'通览需要自己的数据，即使同倍率其他档已有成品');
});

test('排摸稠密街区原路返回复用完备名录，偏移半像素的真实新镜头独立读取',async t=>{
  const reads=[];
  const h=camera(t,[],[],undefined,{viewport:async(_code,box,o)=>{
    reads.push(box);return {entities:[],anchors:[],sourceLayers:{},streetSample:{id:'ginza',cells:[]}};
  }});
  const origin=[613.5365,457.1977];
  const pose=center=>h.renderer.setView({regionCode:'metro',center,scale:18,mode:'ultra'});
  await pose(origin);h.render();
  const dragBy=async dx=>{
    h.fire('pointerdown',330,260);h.fire('pointermove',330+dx,260);h.fire('pointerup',330+dx,260);
    await new Promise(done=>setImmediate(done));h.render();
  };
  await dragBy(59);await dragBy(-59);
  assert.equal(reads.length,2,'去程新视口需要资料，原路返到同一像素不用复读');
  await pose([origin[0]+2e-12,origin[1]-2e-12]);assert.equal(reads.length,2,'消除浮点返程误差');
  await pose([origin[0]+.5/18,origin[1]]);assert.equal(reads.length,3,'真实几何变化不能盲用同格成品');
});

test('排摸滚轮跨过12倍继续预览，慢旧查询不得提前清屏，当次资料到达才恢复完整画面',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const paints=[], reads=[];
  let hold=false;
  const result={entities:[],anchors:[],roads:[]};
  const h=camera(t,[],[],undefined,{
    paint:{drawImage(){paints.push('preview');},clearRect(){paints.push('full');}},
    viewport:async(_code,_rect,{scale})=>{
      if(!hold)return result;
      return new Promise(resolve=>reads.push({scale,finish:(entities=[])=>resolve({...result,entities})}));
    },
  });
  await h.renderer.setView({regionCode:'metro',center:[500,500],scale:18,mode:'ultra'});
  h.render();paints.length=0;hold=true;
  for(const interval of [140,155,170,0]){
    h.fire('wheel',400,250,{deltaY:63.9});h.render();
    t.mock.timers.tick(interval);
    assert.equal(reads.length,0,'140～170毫秒间隔的连续滚轮不向后台发途中查询');
  }
  assert.ok(h.renderer.getView().scale<10);
  assert.ok(paints.includes('preview')&&!paints.includes('full'),'四笔输入只重投影最近一次完整画面');
  t.mock.timers.tick(189);
  assert.equal(reads.length,0);
  t.mock.timers.tick(1);
  assert.equal(reads.length,1);
  h.renderer.paintLayout();
  assert.ok(!paints.includes('full'),'正在查9.5倍也不绘上个镜头的地点');
  h.fire('wheel',400,250,{deltaY:-70});h.render();
  reads[0].finish();
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(190);
  assert.equal(reads.length,2);
  h.render();
  assert.ok(!paints.includes('full'),'过期9.5倍结果没有抢画面');
  const endPlace={id:'end-station',name:'终点站',kind:'station',mapRole:'station',railLineCount:8,coordinates:{x:503,y:500}};
  reads[1].finish([endPlace]);
  await new Promise(resolve=>setImmediate(resolve));h.render();
  assert.equal(paints.filter(op=>op==='full').length,1,'最新视口完成后完整绘制一次');
  const stationX=400+3*h.renderer.getView().scale;
  h.fire('pointerdown',stationX,250);h.fire('pointerup',stationX,250);
  assert.equal(h.renderer.getView().selectedId,endPlace.id,'停手后点击使用最新视口的站点和坐标');
});

test('浏览器浮点滚轮在9.5、35和72准确抵达档位，中间倍率仍连续',async t=>{
  const h=camera(t);
  await h.restore([500,500],71.99999306569134);
  assert.equal(h.renderer.getView().scale,72,'已保存的浮点镜头也进入同一个聚合档');
  await h.restore([500,500],18); h.render();
  for (const target of [9.5,18,35,72,71.99]) {
    const start=h.renderer.getView().scale, deltaY=Math.fround(100*Math.log(start/target));
    for (let tick=0;tick<4;tick++) { h.fire('wheel',400,250,{deltaY}); h.render(); }
    const actual=h.renderer.getView().scale;
    if (target===71.99) assert.ok(Math.abs(actual-target)<1e-6 && actual<72);
    else assert.equal(actual,target);
  }
});

test('高倍滚轮未找到地名或路口时只画回退镜头，能放大到有名车站时仍可直接点站',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const paints=[], station={id:'wheel-station',name:'测试换乘站',kind:'station',mapRole:'station',railLineCount:8,coordinates:{x:500,y:500}};
  let city=false;
  const h=camera(t,[],[],undefined,{
    paint:{clearRect:()=>paints.push(h.renderer.getView().scale)},
    viewport:async()=>({entities:city?[station]:[],anchors:[],roads:[]}),
  });
  async function roll(){
    h.fire('wheel',400,250,{deltaY:-38});h.render();
    t.mock.timers.tick(190);
    for(let i=0;i<3;i++){await new Promise(done=>setImmediate(done));h.render();}
  }
  await h.restore([460,460],155);h.render();paints.length=0;
  await roll();
  assert.deepEqual(paints,[155]);
  assert.deepEqual(h.renderer.getView().center,[460,460]);

  city=true;
  await h.restore([500,500],155);h.render();paints.length=0;
  await roll();
  assert.ok(h.renderer.getView().scale>155);
  assert.deepEqual(paints,[h.renderer.getView().scale]);
  h.fire('pointerdown',400,250);h.fire('pointerup',400,250);
  assert.equal(h.renderer.getView().selectedId,station.id);
});

test('同帧已有界面重绘时，滚轮立即预览会取消排队的旧绘制',async t=>{
  let blits=0;
  const h=camera(t,[],[],undefined,{paint:{drawImage(){blits++;}}});
  await h.restore([500,500],18);
  h.render();
  h.fire('wheel',400,250,{deltaY:-60});h.render();
  blits=0;
  h.fire('wheel',400,250,{deltaY:-60});
  h.renderer.setReadingFilter('body');
  h.render();
  assert.equal(blits,1,'工作区矩形不会遮蔽排队绘制的动画帧编号');
});

test('单帧高速滚轮限幅且保持合法鼠标锚点，边角连续缩放不会留在空海',async t=>{
  const h=camera(t);await h.restore([500,500],2);h.render();
  for(let i=0;i<60;i++) h.fire('wheel',470,240,{deltaY:-1200});
  assert.equal(h.renderer.getView().scale,2);
  h.render();
  const v=h.renderer.getView();
  assert.ok(Math.abs(v.scale-2*Math.exp(.25))<1e-10);
  assert.ok(Math.abs(v.center[0]+70/v.scale-535)<1e-10);
  for(let i=0;i<32;i++){h.fire('wheel',798,498,{deltaY:-4000});h.render();}
  assert.equal(h.renderer.getView().scale,620);
  for(let i=0;i<66;i++){h.fire('wheel',2,2,{deltaY:4000});h.render();}
  assert.equal(h.renderer.getView().scale,capitalFitScale(800,500));
  assert.deepEqual(h.renderer.getView().center,[890,735]);
});

test('首都圈下潜与定位共用常驻净区，片区单击只为真正移动记一次原档视野',async t=>{
  const focus={x:246,y:238,width:492,height:460}, obstacleFrame={x:125,y:153,width:210,height:180};
  const boundary={id:'area',regionCode:'metro',livingArea:true,b:[483,492,515,509],d:'M483 492L515 492L515 509Z'};
  const h=camera(t,[],[],()=>obstacleFrame,{getFocusFrame:()=>focus,
    catalog:{livingAreaBoundary:async row=>row.id==='area'?boundary:null}});
  const base={regionCode:'metro',center:[500,500],scale:2.9,mode:'map'};
  const screen=([x,y])=>{const v=h.renderer.getView();return [(x-v.center[0])*v.scale+400,(y-v.center[1])*v.scale+250];};
  const near=(point,target)=>assert.ok(Math.hypot(...point.map((x,i)=>x-target[i]))<1e-7,JSON.stringify([point,target]));
  const middle=[focus.x,focus.y];
  await h.renderer.setView(base);h.render();
  h.fire('dblclick',429,250);near(screen([510,500]),middle);
  h.renderer.previousView();assert.deepEqual(h.renderer.getView().center,base.center);
  await h.renderer.locate({id:'ordinary',kind:'poi',coordinates:{x:514,y:490}},{pointViewportRatio:.33});
  near(screen([514,490]),middle);assert.equal(h.renderer.getView().viewHistory.length,0);
  for(const area of [
    {id:'area',livingAreaRole:'large',coordinates:{x:502,y:501}},
    {id:'point-area',livingAreaRole:'small',mapAreaMode:'neighborhoodPoint',coordinates:{x:506,y:491}},
  ]){
    await h.renderer.setView(base);
    await h.renderer.locate(area,{areaVisit:true});
    const v=h.renderer.getView(), point=area.id==='area'?[499,500.5]:[506,491];
    near(screen(point),middle);assert.equal(v.mode,'map');assert.ok(v.scale>base.scale);
    assert.deepEqual(v.viewHistory,[{center:base.center,scale:base.scale,mode:base.mode}]);
    await h.renderer.locate(area,{areaVisit:true});assert.equal(h.renderer.getView().viewHistory.length,1);
    h.renderer.previousView();const returned=h.renderer.getView();
    assert.deepEqual([returned.center,returned.scale,returned.mode,returned.canReturnView],[base.center,base.scale,base.mode,false]);
  }
});

test('越界拖动、异常旧视野、大幅改尺寸与离岛定位共用相机边界',async t=>{
  const h=camera(t);await h.restore([500,500],620);
  h.fire('pointerdown',400,250);h.fire('pointermove',-1e7,-1e7);h.fire('pointerup',-1e7,-1e7);
  const [w,n,e,s]=CAPITAL_FULL_BOUNDS;
  assert.deepEqual(h.renderer.getView().center,[e,s]);
  await h.restore([1e8,1e8],1000);
  assert.equal(h.renderer.getView().scale,620);
  assert.deepEqual(h.renderer.getView().center,[e,s]);
  await h.restore([2000,4000],155);
  assert.deepEqual(h.renderer.getView().center,[2000,4000]);
  await h.restore([500,500],620);
  await h.renderer.locate({id:'coast',name:'海岸栈桥',kind:'poi',regionCode:'13',coordinates:{x:2020.6,y:4000}},{showAreaOutline:false});
  assert.deepEqual(h.renderer.getView().center,[2020.6,4000]);
  await h.restore([500,500],.001);
  h.resize(300,260);
  await h.restore([1e8,-1e8],.001);
  const small=h.renderer.getView();
  assert.equal(small.scale,capitalFitScale(300,260));
  assert.deepEqual(small.center,[e,n]);
  h.fire('pointerdown',150,130);h.fire('pointermove',175,110);h.fire('pointerup',175,110);
  assert.deepEqual(h.renderer.getView().center,[e-25/small.scale,n+20/small.scale]);
});

test('捏合与双击下潜都受边界约束，返回恢复合法旧视野并取消排队滚轮',async t=>{
  const h=camera(t);
  await h.restore([600,600],2);
  h.fire('pointerdown',300,250,{pointerType:'touch',pointerId:1});
  h.fire('pointerdown',500,250,{pointerType:'touch',pointerId:2});
  h.fire('pointermove',700,250,{pointerType:'touch',pointerId:2});
  assert.equal(h.renderer.getView().scale,4);
  h.fire('pointercancel',300,250,{pointerType:'touch',pointerId:1});
  h.fire('pointercancel',700,250,{pointerType:'touch',pointerId:2});
  const before=h.renderer.getView();
  h.fire('dblclick',402,258);
  assert.ok(h.renderer.getView().scale>before.scale);
  h.fire('wheel',40,25,{deltaY:-1600});
  h.renderer.previousView();
  h.render();
  assert.deepEqual(h.renderer.getView(),before);
});

test('越界中心停在边界，继续拖动可离开边界，附近车站不会吸走镜头',async t=>{
  const rural={name:'近岸支线站',x:1210,y:1540,railLineCount:1};
  const major={name:'可读交通站',x:890,y:1120,railLineCount:8};
  const h=camera(t,[rural,major]);
  const [, ,east,south]=CAPITAL_FULL_BOUNDS;
  await h.restore([1e7,1e7],45);
  assert.deepEqual(h.renderer.getView().center,[east,south]);
  await h.restore([1e7,1e7],1);
  assert.deepEqual(h.renderer.getView().center,[east,south]);
  await h.restore([1000,1100],45);
  assert.deepEqual(h.renderer.getView().center,[1000,1100]);
  h.fire('pointerdown',400,250);h.fire('pointermove',-1e7,-1e7);h.fire('pointerup',-1e7,-1e7);
  assert.deepEqual(h.renderer.getView().center,[east,south]);
  h.fire('pointerdown',400,250);h.fire('pointermove',445,295);h.fire('pointerup',445,295);
  assert.deepEqual(h.renderer.getView().center,[east-1,south-1]);
  await h.restore([1250,1600],45);
  assert.deepEqual(h.renderer.getView().center,[1250,1600]);
  await h.restore([2000,4000],45);
  assert.deepEqual(h.renderer.getView().center,[2000,4000]);
});

test('全境下限与中近景都按鼠标位移连续平移，最低档重复后退保留人工视野',async t=>{
  const h=camera(t), minimum=capitalFitScale(800,500);
  for (const scale of [minimum,0.45,4.5,45]) {
    await h.restore([890,735],scale);
    h.fire('pointerdown',250,180); h.fire('pointermove',285,230); h.fire('pointerup',285,230);
    const target=[890-35/scale,735-50/scale];
    assert.deepEqual(h.renderer.getView().center,target);
    if (scale===minimum) {
      h.fire('wheel',200,200,{deltaY:1200});h.render();
      assert.equal(h.renderer.getView().scale,minimum);
      assert.deepEqual(h.renderer.getView().center,target);
    }
  }
});

test('工具栏偏在右侧时，四个边缘站都能拖到实际画布中央',async t=>{
  const frame={x:300,y:220,width:560,height:420};
  const h=camera(t,[],[],()=>frame), scale=capitalFitScale(frame.width,frame.height);
  for (const target of [[-430,-1143],[3562,259],[881,2766],[-1224,1955]]) {
    const dx=32,dy=20;
    await h.restore([target[0]+dx/scale,target[1]+dy/scale],scale);
    // Start inside the boundary even for a station near its eastern edge.
    const start=h.renderer.getView().center;
    h.fire('pointerdown',300,200);
    h.fire('pointermove',300+(start[0]-target[0])*scale,200+(start[1]-target[1])*scale);
    h.fire('pointerup',300+(start[0]-target[0])*scale,200+(start[1]-target[1])*scale);
    const end=h.renderer.getView().center;
    assert.ok(Math.hypot(end[0]-target[0],end[1]-target[1])<1e-6);
  }
});

async function zoomStreet(h,x=400,y=250) {
  for (let i=0;i<16;i++) { h.fire('wheel',x,y,{deltaY:-1200}); h.render(); }
  await new Promise(resolve=>setTimeout(resolve,210));
  for (let i=0;i<32;i++) { h.render(); await new Promise(resolve=>setTimeout(resolve,1)); }
}

test('合法内陆偏心快滚就近找回可辨道路交叉口，明确定位与新视野不会被旧滚轮夺回', async t=>{
  const trunk={b:[506,480,506,520],d:'M506,480L506,500L506,508L506,520'};
  const branches={b:[506,500,510,508],d:'M506,500L510,500M506,508L510,508'};
  const h=camera(t,[],[trunk,branches]);
  await h.restore([500,500],45);h.render();
  await zoomStreet(h);
  assert.equal(h.renderer.getView().scale,620);
  assert.deepEqual(h.renderer.getView().center,[506,500]);
  await h.restore([506,508],45);h.render();
  await zoomStreet(h);
  assert.equal(h.renderer.getView().scale,620);
  assert.deepEqual(h.renderer.getView().center,[506,508]);
  await h.restore([500,500],45);
  await h.renderer.locate({id:'valley',name:'山间空地',kind:'poi',regionCode:'13',coordinates:{x:500,y:500}});
  h.render();await zoomStreet(h);
  assert.deepEqual(h.renderer.getView().center,[500,500]);
  await h.restore([500,500],45);h.render();
  for (let i=0;i<16;i++) { h.fire('wheel',400,250,{deltaY:-1200}); h.render(); }
  await h.restore([604,540],155);
  await new Promise(resolve=>setTimeout(resolve,120));h.render();
  assert.deepEqual(h.renderer.getView().center,[604,540]);
});

test('微距只剩一条无名道路时退回鼠标原处附近可辨路口，再次原地滚动可保持，指向路口仍可到620倍',async t=>{
  const road={b:[450,500,550,500],d:'M450,500L503.85,500L550,500'};
  const branch={b:[503.85,480,503.85,520],d:'M503.85,480L503.85,500L503.85,520'};
  const h=camera(t,[],[road,branch]);
  await h.restore([500,500],45);h.render();
  await zoomStreet(h);
  const limited=h.renderer.getView();
  assert.ok(limited.scale>45 && limited.scale<67, '保留最接近鼠标、仍看得见路口的放大视野');
  assert.deepEqual(limited.center,[503.85,500], '退回可辨倍率后，实际路口对准工作区中央');
  await zoomStreet(h);
  assert.deepEqual(h.renderer.getView(),limited);
  await h.restore([500,500],limited.scale);h.render();
  await zoomStreet(h,400+3.85*limited.scale,250);
  assert.equal(h.renderer.getView().scale,620);
});

test('长拖及拖中已排队的界面更新只移动成图，等目标数据返回后只画一次',async t=>{
  const paints=[], reads=[];
  let waiting, hold=false;
  const h=camera(t,[],[],undefined,{paint:{drawImage(){paints.push('preview');},clearRect(){paints.push('full');}},
    viewport:async(_code,rect)=>{
      reads.push(rect);
      if (hold) await new Promise(resolve=>{waiting=resolve;});
      return {entities:[],anchors:[],roads:[]};
    }});
  await h.restore([500,500],2.5);h.render();paints.length=0;reads.length=0;hold=true;
  h.fire('pointerdown',360,220);
  for (const x of [395,610,745,790]) {
    h.fire('pointermove',x,245);
    h.renderer.paintLayout();h.render();
  }
  assert.ok(paints.includes('preview'));
  assert.equal(paints.includes('full'),false);
  assert.equal(reads.length,0);
  h.fire('pointerup',790,245);
  assert.equal(reads.length,1);
  h.renderer.paintLayout();h.render();
  assert.equal(paints.includes('full'),false);
  waiting();
  await new Promise(done=>setImmediate(done));h.render();h.render();
  assert.equal(paints.filter(p=>p==='full').length,1);
});

test('连续按两档缩放时，立即读取目标，只为最后一次落点完整画图',async t=>{
  const paints=[], pending=[];
  let hold=false;
  const h=camera(t,[],[],undefined,{paint:{drawImage(){paints.push('preview');},clearRect(){paints.push('full');}},
    viewport:async()=>{
      if (hold) await new Promise(done=>pending.push(done));
      return {entities:[],anchors:[],roads:[]};
    }});
  await h.restore([500,500],2.5);h.render();paints.length=0;hold=true;
  h.renderer.zoom(1);h.render();h.renderer.zoom(1);h.render();
  assert.equal(pending.length,2);
  assert.ok(paints.includes('preview'));
  assert.equal(paints.includes('full'),false);
  pending[0]();await new Promise(done=>setImmediate(done));h.render();
  assert.equal(paints.includes('full'),false);
  pending[1]();await new Promise(done=>setImmediate(done));h.render();
  assert.equal(paints.filter(p=>p==='full').length,1);
});

test('手机两次短拖后的浏览器双击不放大，随后两次真正点按仍能下潜',async t=>{
  const h=camera(t), touch={pointerType:'touch'};
  await h.restore([500,500],.45);h.render();
  for (const dx of [12,-12]) {
    h.fire('pointerdown',400,250,touch);h.fire('pointermove',400+dx,250,touch);
    h.fire('pointerup',400+dx,250,touch);
  }
  h.fire('dblclick',388,250,{detail:2});h.render();
  assert.equal(h.renderer.getView().scale,.45);
  for (let i=0;i<2;i++) {h.fire('pointerdown',400,250,touch);h.fire('pointerup',400,250,touch);}
  h.fire('dblclick',400,250,{detail:2});h.render();
  assert.ok(h.renderer.getView().scale>.45);
});
