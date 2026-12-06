import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutSearchPins, drawSearchPin, hitSearchPin } from '../src/search-pins.js';
import { mapPalette } from '../src/map-palette.js';
import { createNationalMap } from '../src/national-map.js';
import {shouldRecenterSearch} from '../ui/map.js';
import {createMapSearchSession} from '../src/map-search-session.js';

const row = (number,x,y) => ({entity:{id:'store-'+number},number,x,y});
const layout = (rows,selected,hovered) => layoutSearchPins(rows,390,360,selected,hovered);

test('all page numbers share an actual drawn baseline and use the indigo and vermilion palettes', () => {
  const texts=[], measurements=[];
  const ctx = new Proxy({
    measureText(text){measurements.push({text,font:this.font});return {actualBoundingBoxAscent:9,actualBoundingBoxDescent:1};},
    fillText(text,x,y){texts.push({text,font:this.font,x,y});}
  },{get:(obj,key)=>key in obj ? obj[key] : ()=>{}});
  const rows=[1,2,6,9,10,28,35].map((number,i)=>row(number,30+i*50,160));
  for (const v of layout(rows)) {
    assert.equal(v.tipY,160); assert.equal(v.y,142.5); assert.equal(v.x,v.tipX);
    drawSearchPin(ctx,v,mapPalette('day'),'day');
  }
  assert.deepEqual(measurements.map(v=>v.text),['8']);
  assert.deepEqual([...new Set(texts.map(v=>v.y-142.5))],[4]);
  assert.ok(texts[0].font.includes('11.8px') && texts.at(-1).font.includes('10.8px'));
  for (const [theme,colors] of Object.entries({day:['#234B82','#C84B31','#FBF9F4'],night:['#3B78C8','#E05A3F','#0B1421']})) {
    const p=mapPalette(theme); assert.deepEqual([p.searchPin,p.searchPinActive,p.searchPinRim],colors);assert.equal(p.searchPinText,'#FFFFFF');
  }
});

test('isolated, transitive, exact threshold, real pin and pill hit shapes', () => {
  const single=layout([row(1,50,2)])[0];assert.ok(single.y>single.tipY);assert.ok(hitSearchPin(single,50,2));
  assert.equal(hitSearchPin(single,single.x+10,single.y+10),false);
  assert.equal(layout([row(1,45,100),row(2,70,100)])[0].y,82.5,'25px is separate');
  const pile=layout(Array.from({length:4},(_,i)=>row(i+1,60+i*24,150)))[0];
  assert.equal(pile.kind,'cluster');assert.equal(pile.members.length,4);
  assert.ok(hitSearchPin(pile,pile.x,pile.y) && hitSearchPin(pile,pile.tipX,pile.tipY));
  assert.equal(hitSearchPin(pile,pile.x+pile.w/2,pile.y+pile.h/2),false);
});

test('fans keep even reverse-ordered and overlapping two-digit numbers visible at both edges', () => {
  for(const xs of [[65,42],[82,60,38],[0,0],[0,0,0],[389,389],[389,389,389]]) {
    const rows=xs.map((x,i)=>row(11+i,x,3)), normal=layout(rows);
    assert.ok(normal.every(v=>v.kind==='pin'&&v.x>=15&&v.x<=375&&v.y>=15));
    const sorted=[...normal].sort((a,b)=>a.x-b.x);
    for(let i=1;i<sorted.length;i++) assert.ok(sorted[i].x-sorted[i-1].x>=19);
    assert.equal(normal.at(-1).number,11);
    assert.equal(layout(rows,rows[1].entity.id).at(-1).number,12);
    assert.equal(layout(rows,rows[0].entity.id,rows[1].entity.id).at(-1).number,12);
  }
});

test('explicitly spreading one group retains 40 distinct clickable heads over identical coordinates; normal zoom restores the pill', () => {
  const rows=Array.from({length:40},(_,i)=>row(i+1,100,110)), others=Array.from({length:4},(_,i)=>row(i+41,320,150));
  const ids=new Set(rows.map(r=>r.entity.id));
  for (const frame of [{x:155,y:130,width:260,height:185},{x:430,y:300,width:630,height:390}]) {
    const expanded=layoutSearchPins([...rows,...others],900,600,null,'store-35',{ids,frame});
    assert.deepEqual(expanded.filter(p=>p.kind==='cluster').map(p=>p.label),['#41 · 4处']);
    const pins=expanded.filter(p=>p.expanded);assert.equal(pins.length,40);assert.equal(new Set(pins.map(p=>p.number)).size,40);
    for(const p of pins){
      assert.deepEqual([p.tipX,p.tipY],[100,110]);assert.ok(hitSearchPin(p,p.x,p.y));
      for(const q of pins)if(q!==p)assert.ok(Math.hypot(p.x-q.x,p.y-q.y)>=27);
    }
    assert.equal(pins.at(-1).number,35);
  }
  assert.equal(layoutSearchPins(rows,390,360,null,null,null)[0].label,'#1 · 40处');
});

test('forty nearby stores have one summary, plus only the active hovered probe at its own coordinates', () => {
  const rows=Array.from({length:40},(_,i)=>row(i+1,155+i%5,120+i%3));
  const [pill]=layout(rows);assert.equal(pill.label,'#1 · 40处');assert.equal(layout(rows).length,1);
  const [shifted,pin]=layout(rows,'store-9','store-35');
  assert.equal(shifted.x,pill.x-12);assert.deepEqual([pin.x,pin.y],[shifted.x+shifted.w/2+12,shifted.y-3]);
  assert.deepEqual([pin.tipX,pin.tipY],[rows[34].x,rows[34].y]);assert.equal(pin.number,35);assert.ok(pin.active);
  assert.equal(shifted.members.length,40);assert.ok(!hitSearchPin(shifted,pin.x,pin.y));assert.ok(hitSearchPin(pin,pin.x,pin.y));
});

function element() {
  return {
    style: {}, dataset: {}, setAttribute() {}, appendChild() {}, remove() {},
    addEventListener() {}, removeEventListener() {}, getContext: () => ({}),
    getBoundingClientRect: () => ({ width: 800, height: 500, left: 0, top: 0 }),
    ownerDocument: { createElement: element },
  };
}

function place(id, x, y) { return { id, name: id, kind: 'poi', coordinates: { x, y } }; }
const near = Array.from({length:39}, (_, i) => place('near-'+i, 300+i%7, 300+Math.floor(i/7)));
const island = place('island', 305, 2700);
const fullPage = [...near, island];
const covers = (view, row) => row.coordinates.x >= view[0] && row.coordinates.y >= view[1]
  && row.coordinates.x <= view[2] && row.coordinates.y <= view[3];

async function renderer(t, options = {}, catalogData = {}) {
  const map = createNationalMap(element(), {...options, catalog: {
    loadRegion: async () => ({map:{bounds:[0,0,3000,3000], land:[], labels:[], railways:[]}}),
    projection: () => ({}), landOverview: async () => [], viewport: async () => ({entities:[]}),
    ...catalogData,
  }});
  t.after(() => map.destroy());
  await map.setView({regionCode:'metro', mode:'detail', center:[300,1200], scale:0.12});
  return map;
}

test('39 个主体点和一个离岛，首次即使已包住主体也先看主体，再点才包含全部', async t => {
  const map = await renderer(t);
  map.setSearchResults(fullPage, 'query-1:0');
  assert.ok(fullPage.every(row => covers(map.getSearchBounds(), row)));
  assert.equal(await map.fitSearchResults(), true);
  assert.ok(near.every(row => covers(map.getSearchBounds(), row)));
  assert.equal(covers(map.getSearchBounds(), island), false);
  map.setSearchResults([...fullPage], 'query-1:0');
  await map.fitSearchResults();
  assert.ok(fullPage.every(row => covers(map.getSearchBounds(), row)));
});

test('同一批点换查询或页都从主体开始，平移离开后也先找回主体', async t => {
  const map = await renderer(t);
  for (const key of ['a:0', 'a:1', 'b:1']) {
    map.setSearchResults(fullPage, key);
    await map.fitSearchResults();
    assert.equal(covers(map.getSearchBounds(), island), false, key);
  }
  await map.setView({...map.getView(),center:[2900,2700]});
  await map.fitSearchResults();
  assert.ok(near.every(row => covers(map.getSearchBounds(), row)));
  assert.equal(covers(map.getSearchBounds(), island), false);
  const shifted = fullPage.map((row, i) => i===0 ? place(row.id, 310, 315) : row);
  map.setSearchResults(shifted, 'b:1');
  await map.fitSearchResults();
  assert.equal(covers(map.getSearchBounds(), island), false);
  map.setSearchResults([]);
  map.setSearchResults(shifted, 'b:1');
  await map.fitSearchResults();
  assert.equal(covers(map.getSearchBounds(), island), false);
});

test('四个点允许三近一远，三点或两组均势直接展示全部', async t => {
  const map = await renderer(t);
  map.setSearchResults([...near.slice(0,3), island]);
  await map.fitSearchResults();
  assert.equal(covers(map.getSearchBounds(), island), false);
  for (const rows of [[...near.slice(0,2), island], [near[0], near[1], island, place('island-2',311,2702)]]) {
    map.setSearchResults(rows);
    await map.fitSearchResults();
    assert.ok(rows.every(row => covers(map.getSearchBounds(), row)));
  }
  map.setSearchResults([{id:'missing'}]);
  assert.equal(await map.fitSearchResults(), false);
});

test('总览用侧栏旁的空白画面取景，主体被面板盖住时再次点击仍先找回主体', async t => {
  // 800 × 500 画布的右半被面板占据，左侧留有可用矩形。
  const frame = {x:185, y:255, width:330, height:390};
  const map = await renderer(t, {getLivingAreaFrame: () => frame});
  const visible = row => {
    const {center,scale}=map.getView();
    const x=(row.coordinates.x-center[0])*scale+400, y=(row.coordinates.y-center[1])*scale+250;
    return Math.abs(x-frame.x)<=frame.width/2 && Math.abs(y-frame.y)<=frame.height/2;
  };
  map.setSearchResults(fullPage,'with-panel');
  await map.fitSearchResults();
  assert.ok(near.every(visible)); assert.equal(visible(island),false);
  const view=map.getView();
  await map.setView({...view,center:[view.center[0]-380/view.scale,view.center[1]]});
  assert.ok(near.every(row=>covers(map.getSearchBounds(),row)));
  assert.ok(near.every(row=>!visible(row)));
  await map.fitSearchResults();
  assert.ok(near.every(visible)); assert.equal(visible(island),false);
  await map.fitSearchResults();
  assert.ok(fullPage.every(visible));
});

test('the recenter prompt uses the new interactive viewport and requires a completed, moved search',()=>{
  const priorityBounds=[0,0,100,50], result={complete:true,total:90,priorityBounds};
  const show=(bounds,visible,overrides)=>shouldRecenterSearch({...result,...overrides},bounds,visible);
  assert.equal(show(priorityBounds,0),false);
  assert.equal(show([40,0,140,50],3),false);
  assert.equal(show([41,0,141,50],3),true);
  assert.equal(show([0,21,100,71],3),true);
  assert.equal(show([25,10,75,40],2),true);
  assert.equal(show([25,10,75,40],3),false);
  assert.equal(show([25,10,75,40],2,{total:10}),false);
  assert.equal(show([41,0,141,50],0,{complete:false}),false);
  assert.equal(show([41,0,141,50],0,{total:1}),false);
  assert.equal(show(null,0),false);
});

test('same category and new bounds return page one from cached results, prioritising in-bounds coordinates then distance',async()=>{
  const rows = Array.from({length:125},(_,i)=>({id:'store-'+i,name:'便利店'+i,coordinates:{x:i,y:0}}));
  let scans=0, completed;
  const session=createMapSearchSession({
    async scan(query,{onBatch}) {
      scans++;
      onBatch(rows,{scanned:rows.length});
      return {scanned:rows.length};
    },
    onUpdate(event){if(event.type==='complete')completed(event.result)},
  });
  function start(bounds){
    const ready=new Promise(resolve=>{completed=resolve});
    session.start('24小时连锁便利店',{requestScope:'map-search',regionCode:'metro',categoryId:'convenience',priorityBounds:bounds,pageSize:40});
    return ready;
  }
  const first=await start([-20,-3,25,3]);
  const secondPage=await session.page(first.queryId,{page:1,pageSize:40});
  assert.equal(secondPage.page,1);
  const moved=await start([80,-3,100,3]);
  assert.equal(moved.reusedCache,true);
  assert.equal(moved.page,0);
  assert.equal(moved.items.length,40);
  assert.equal(scans,1);
  assert.equal(moved.counts.rowsScanned,first.counts.rowsScanned);
  assert.equal(moved.near,21);
  assert.equal(moved.items[0].id,'store-90');
  assert.ok(moved.items.slice(0,21).every(row=>row.coordinates.x>=80&&row.coordinates.x<=100));
  assert.ok(moved.items.slice(21).every(row=>row.coordinates.x<80||row.coordinates.x>100));
  const distances=moved.items.slice(0,21).map(row=>Math.abs(row.coordinates.x-90));
  assert.deepEqual(distances,[...distances].sort((a,b)=>a-b));
  assert.equal(shouldRecenterSearch(moved,moved.priorityBounds,0),false);
});

const pinOnCanvas=(view,x,y)=>[(x-view.center[0])*view.scale+400,(y-view.center[1])*view.scale+250];
function assertPixel(actual,expected) {
  assert.ok(actual.every((value,index)=>Math.abs(value-expected[index])<0.001),
    '落点 '+actual.join(', ')+'，预期 '+expected.join(', '));
}

test('横版单点只按照本次侧栏空出宽度定位，下一次全图居中与搜索避让各自生效',async t=>{
  const clear={x:162,y:307,width:280,height:215};
  const map=await renderer(t,{getLivingAreaFrame:()=>clear});
  const station=place('样本站',720,1130);
  for(const [options,expected] of [
    [{pointViewportRatio:0.55*480/800},[264,250]],
    [{pointViewportRatio:0.55*580/800},[319,250]],
    [{},[400,250]],
    [{avoidControls:true},[162,307]],
  ]){
    await map.locate(station,options);
    assertPixel(pinOnCanvas(map.getView(),720,1130),expected);
  }
});

test('侧栏宽度按实际遮住的画布量取，整体缩放或右栏完全移出时仍取正确位置',async()=>{
  const {desktopPointViewportRatio}=await import('../ui/map.js');
  const box=(left,width)=>({getBoundingClientRect:()=>({left,right:left+width,width,top:44,bottom:344,height:300})});
  const surface=box(120,480);
  // 800 个画布像素显示为 480 个屏幕像素。
  for(const [edge,expected] of [[408,264],[468,319],[600,400],[690,400]]){
    const ratio=desktopPointViewportRatio(surface,box(edge,255))??0.5;
    assertPixel([ratio*800],[expected]);
  }
});

test('单点的横向位置不改变生活带轮廓、无边界生活带与行政区参考点的原有定位',async t=>{
  const safe={x:165,y:312,width:250,height:195}, area=place('有轮廓的生活带',780,1080);
  area.livingAreaRole='large';
  const rectangle=[500,890,980,1250], midpoint=[740,1070];
  const boundary={id:area.id,regionCode:'metro',livingArea:true,b:rectangle,paths:[]};
  const map=await renderer(t,{getLivingAreaFrame:()=>safe},{livingAreaBoundary:async row=>row.id===area.id?boundary:null});
  const options={pointViewportRatio:0.33};
  await map.locate(area,options);
  const fitted=map.getView();
  assert.equal(fitted.outlineId,area.id);
  assertPixel(pinOnCanvas(fitted,...midpoint),[safe.x,safe.y]);
  const topLeft=pinOnCanvas(fitted,...rectangle.slice(0,2)), bottomRight=pinOnCanvas(fitted,...rectangle.slice(2));
  assert.ok(topLeft[0]>=safe.x-safe.width/2&&bottomRight[0]<=safe.x+safe.width/2);
  assert.ok(topLeft[1]>=safe.y-safe.height/2&&bottomRight[1]<=safe.y+safe.height/2);
  const neighborhood={...place('无边界生活带',700,990),livingAreaRole:'small',mapAreaMode:'neighborhoodPoint'};
  await map.locate(neighborhood,options);
  assertPixel(pinOnCanvas(map.getView(),700,990),[400,250]);
  const admin={id:'仅有参考点行政区',type:'行政区',adminReferencePoint:{x:730,y:1020}};
  await map.locate(admin,options);
  assertPixel(pinOnCanvas(map.getView(),730,1020),[400,250]);
});
