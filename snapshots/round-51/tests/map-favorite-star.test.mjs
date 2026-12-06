import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const extension = new URL('../', import.meta.url);
const { createNationalMap } = await import(new URL('src/national-map.js', extension));
const { capitalMapPalette } = await import(new URL('src/map-palette.js', extension));
const { placeMarkGeometry,placeMarkLayers }=await import(new URL('src/favorite-star.js',extension));
const css = await readFile(new URL('ui/runtime.css', extension), 'utf8');

let path = [], marks = [], wideLabels = true;
const states = [];
const ctx = {
  globalAlpha:1,
  beginPath() { path = []; },
  moveTo(x, y) { path.push({ x, y }); },
  lineTo(x, y) { path.push({ x, y }); },
  closePath() {},
  arc(x, y, radius) { path.push({ x, y, radius }); },
  ellipse(x, y, rx, ry) { path.push({x,y,rx,ry}); },
  fill() { marks.push({ action: 'fill', color: this.fillStyle, alpha:this.globalAlpha, path: path.slice() }); },
  stroke() { marks.push({ action: 'stroke', color: this.strokeStyle, width: this.lineWidth, join: this.lineJoin, path: path.slice() }); },
  measureText(text) { return { width: wideLabels ? 900 : text.length * 12 }; },
  save() {
    states.push({ globalAlpha:this.globalAlpha, fillStyle: this.fillStyle, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth, lineJoin: this.lineJoin });
  },
  restore() { Object.assign(this, states.pop()); },
  setTransform() {}, clearRect() {}, fillRect() {}, setLineDash() {}, strokeText() {},
  fillText(text,x,y) { marks.push({action:'text',text,x,y,path:[]}); },
  quadraticCurveTo() {}, scale() {}, translate() {}, rect() {}, clip() {}, drawImage() {},
};
const frames = new Map();
let frameId = 0;
globalThis.requestAnimationFrame = callback => { frames.set(++frameId, callback); return frameId; };
globalThis.cancelAnimationFrame = id => frames.delete(id);
const fonts=new EventTarget();
const createElement = () => ({
  style: {}, dataset: {}, getContext: () => ctx, setAttribute() {}, appendChild() {}, remove() {},
  addEventListener() {}, removeEventListener() {},
  getBoundingClientRect: () => ({ width: 800, height: 500, left: 0, top: 0 }),
  ownerDocument: { createElement,fonts },
});
const garden = { id: '04EH3', name: '滨离宫恩赐庭园', kind: 'facility', type: '公园', materialTypeId:'ex.parks-gardens.urban-forest-park.metro-forest-park', coordinates: { x: 340, y: 320 }, anchorRole: 'landmark', regionCode: '13' };
const station = { id: '03YE5', name: '东京站', kind: 'station', type: '车站', coordinates: { x: 890, y: 650 }, regionCode: '13', railLineCount: 8 };
const view = { regionCode: 'metro', mode: 'detail', center: [600, 450], scale: 1 };
const catalog = {
  loadRegion: async () => ({ map: { bounds: [0, 0, 1200, 900], capitalRailVersion: 1, land: [], labels: [], railways: [] } }),
  projection: () => ({}), landOverview: async () => [],
  viewport: async () => ({ entities: [garden, station], anchors: [garden] }),
};
const renderer = createNationalMap(createElement(), { catalog });
const favorited = [garden.id, station.id];
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const cases = [];

function paint() {
  marks = [];
  const batch = [...frames.values()];
  frames.clear();
  assert.ok(batch.length, '需要实际执行地图绘制帧');
  for (const callback of batch) callback(0);
  return marks;
}

function verifyFoot(commands, theme, entity, arcRadius, kind, label) {
  const pal = capitalMapPalette(theme);
  const actualView = renderer.getView(), centered = arcRadius === 2;
  const center = { x: (entity.coordinates.x - actualView.center[0])*actualView.scale + 400, y: (entity.coordinates.y - actualView.center[1])*actualView.scale + 250 };
  const isArc = mark => mark.path.length === 1 && (centered ? mark.path[0].radius >= arcRadius : mark.path[0].radius === arcRadius) && distance(mark.path[0], center) < 0.01;
  const rim = commands.find(mark => mark.action === kind && isArc(mark) && !(entity === garden && arcRadius === 5 && mark.color === pal.land));
  if(centered)assert.ok(!rim,label+' 远景星章直接透底');
  else assert.ok(rim,label+' 车站和大点保留圆环');
  const actualRim = centered ? arcRadius : arcRadius + (rim?.width || 0) / 2;
  const dual=commands.some(m=>m.action==='fill'&&m.color===pal.bookFill&&distance(m.path[0],center)<30);
  const geo=placeMarkGeometry(true,dual,center.x,center.y,actualRim,{centered});
  const layers=placeMarkLayers(true,dual,geo.micro);
  const match=(path,pts)=>path.length===pts.length&&pts.every(([x,y],i)=>Math.abs(path[i].x-(geo.x+x*geo.radius))<.002&&Math.abs(path[i].y-(geo.y+y*geo.radius))<.002);
  const stars=commands.filter(mark=>mark.action==='fill'&&mark.color===pal.favoriteFill&&mark.path.length===10);
  assert.equal(stars.length,2,label+' 每个标记有一颗金星');
  for(const layer of layers){
   const path=layer.pts,fill=layer.kind==='star'?pal.favoriteFill:pal.bookFill,stroke=layer.kind==='star'?pal.favoriteStroke:pal.bookStroke;
   const shape=commands.findIndex(m=>m.action==='fill'&&m.color===fill&&match(m.path,path));
   const border=commands.findIndex(m=>m.action==='stroke'&&m.color===stroke&&match(m.path,path));
   assert.ok(shape>border&&border>=0,label+' 勋章按规定位置、形状先描外边再填色');
   assert.equal(commands[border].width,geo.stroke);
   const strokes=commands.filter(m=>m.action==='stroke'&&match(m.path,path)).map(m=>m.color);
   const expectedStrokes=[pal.markHalo,layer.sep?pal.markSep:null,stroke].filter(Boolean);
   assert.deepEqual(strokes,expectedStrokes,label+' 日间先画底晕、夜间完全省去底晕；组合金星含分隔线');
   if(layer.fold)assert.ok(commands.some(m=>m.action==='stroke'&&m.color===pal.bookFold&&match(m.path,layer.fold)),label+' 近景夹页折线');
  }
  if(!pal.markHalo)assert.ok(!commands.some(m=>m.action==='stroke'&&m.color===capitalMapPalette('day').markHalo&&m.path.length>=7),label+' 夜间无底晕');
  if(geo.micro&&dual)assert.ok(!commands.some(m=>m.action==='stroke'&&m.color===pal.bookFold&&distance(m.path[0],center)<15),label+' 远景省去细线');
  cases.push({label,rim:actualRim,centered,micro:geo.micro,radius:geo.radius});
  return geo.radius;
}

function overlayColor(name, night) {
  const selector = night ? /body\[data-theme\s*=\s*["']night["']\]\s+\.lj-map-pick-favorite\s*\{([^{}]*)\}/ : /(?:^|\n)\s*\.lj-map-pick-favorite\s*\{([^{}]*)\}/;
  const cssBody = css.match(selector)?.[1] || '';
  return cssBody.match(new RegExp('(?:^|[;\\s])' + name + '\\s*:\\s*(#[0-9a-f]{6})\\b', 'i'))?.[1].toLowerCase();
}
function colorChannels(value) {
  return value.match(/[0-9a-f]{2}/gi).map(part => parseInt(part, 16));
}
function checkThemePalette() {
  for (const theme of ['day', 'night']) {
    const palette = capitalMapPalette(theme), night = theme === 'night';
    for (const field of ['fill', 'stroke']) {
      const key = field === 'fill' ? 'favoriteFill' : 'favoriteStroke';
      assert.equal(overlayColor(field, night) || overlayColor(field, false), palette[key].toLowerCase(), theme + ' 画布和叠点弹层应一致');
    }
  }
  const day = capitalMapPalette('day'), night = capitalMapPalette('night');
  assert.notEqual(night.favoriteStroke, day.favoriteStroke, '夜间边缘须能区别于白天深边');
  const [r, g, b] = colorChannels(night.favoriteStroke);
  assert.ok(r===200 && g===125 && b===18,'夜间金星使用暖琥珀外描边');
}

try {
  renderer.setPlaceMarks({ favoriteIds: favorited });
  await renderer.setView({...view,scale:.65});
  let commands = paint();
  function verifyUnnamedDot(entity) {
    const v = renderer.getView(), x=(entity.coordinates.x-v.center[0])*v.scale+400, y=(entity.coordinates.y-v.center[1])*v.scale+250;
    const at = m=>m.path?.length===1 && Math.hypot(m.path[0].x-x,m.path[0].y-y)<.01;
    assert.equal(commands.some(m=>m.action==='fill' && at(m) && m.path[0].radius===1.4),entity.kind==='station',entity.name+'无名车站留轻点，广域落败地点退场');
    assert.ok(!commands.some(m=>m.action==='stroke' && at(m) && m.path[0].radius>3),entity.name+'无字时不画大圈');
  }
  verifyUnnamedDot(garden); verifyUnnamedDot(station);
  renderer.setPlaceMarks({ favoriteIds: favorited, bodyIds: favorited });
  await renderer.setView({...view,scale:.65});
  commands = paint();
  verifyUnnamedDot(garden); verifyUnnamedDot(station);
  assert.ok(!commands.some(m=>m.action==='fill' && [capitalMapPalette('day').bookFill,capitalMapPalette('day').favoriteFill].includes(m.color)),'无名微圆点不再叠盖勋章');
  wideLabels = false; fonts.dispatchEvent(new Event('loadingdone'));
  await renderer.setView(view);
  const large = verifyFoot(paint(), 'day', garden, 11, 'stroke', '日间有稿大标保留原圆');
  assert.ok(large / 1.4 >= 1.35, '大小标记仍应有明显尺寸分档');
  renderer.syncSelection(garden);
  commands = paint();
  verifyFoot(commands, 'day', garden, 13, 'stroke', '日间选中大标保留选择圈');
  assert.ok(commands.some(mark => mark.action === 'stroke' && mark.color === capitalMapPalette('day').accent && mark.path[0]?.radius === 13));

  renderer.setTheme('night');
  renderer.setPlaceMarks({ favoriteIds: favorited });
  await renderer.setView(view);
  commands = paint();
  verifyFoot(commands, 'night', garden, 13, 'stroke', '夜间无正文的选中大标');
  assert.ok(commands.some(mark => mark.action === 'stroke' && mark.color === capitalMapPalette('night').accent && mark.path[0]?.radius === 13));
  renderer.syncSelection(station);
  verifyFoot(paint(), 'night', station, 6.5, 'stroke', '夜间选中车站外圈');

  renderer.setPlaceMarks({ favoriteIds: [], bodyIds: [station.id] });
  await renderer.setView(view);
  commands = paint();
  assert.equal(commands.filter(mark => mark.action === 'fill' && mark.color === capitalMapPalette('night').favoriteFill && mark.path.length === 10).length, 0, '取消收藏应去掉星标');
  assert.ok(commands.some(m=>m.action==='fill' && m.path.length===7 && m.color===capitalMapPalette('night').bookFill),'夜间仅书签');
  assert.ok(!commands.some(m=>m.action==='stroke' && m.path.length===1 && m.path[0].radius===9.5),'正文额外外圈已取消');
  renderer.setReadingFilter(true);commands=paint();
  assert.ok(commands.some(m=>m.action==='fill' && m.alpha===.24 && m.path.some(p=>p.radius>0)),'普通点仍绘制且淡到 24%');
  assert.ok(commands.some(m=>m.action==='fill' && m.color===capitalMapPalette('night').bookFill && m.alpha===1),'有稿点保留清晰书签');
  renderer.setReadingFilter(false);commands=paint();
  assert.ok(!commands.some(m=>m.action==='fill' && m.alpha===.24 && m.path.some(p=>p.radius>0)),'关闭筛选恢复普通点');

  const tower = { ...garden, id:'051X1', name:'东京铁塔', materialTypeId:'ex.streets-bridges.deck-tunnel-landmark.outdoor-tower-monument', childCount:2, anchorRole:'landmark', capitalContentContainer:true };
  const member = { id:'051XQ', kind:'poi', type:'展望台', name:'东京铁塔展望台', coordinates:{x:348,y:320}, regionCode:'13' };
  const peer = { ...member, id:'051XZ', name:'另一成员', coordinates:{x:332,y:320} };
  catalog.viewport = async () => ({entities:[tower,member,peer], anchors:[tower], contentContainerIds:[tower.id]});
  catalog.requestFacilityGroup = async () => ({parent:tower, members:[member,peer]});
  renderer.syncSelection(null);
  renderer.setPlaceMarks({bodyIds:[member.id]});
  renderer.setReadingFilter(true);
  const towerView = { ...view, center:[340,320], scale:1.6 };
  const bookAt = (commands,x,y,theme='night') => commands.some(mark => mark.action==='fill' && mark.color===capitalMapPalette(theme).bookFill && mark.alpha===1 &&
    mark.path.every(p=>Math.abs(p.x-x)<20 && Math.abs(p.y-y)<20));
  await renderer.setView(towerView);
  commands=paint();
  assert.ok(bookAt(commands,400,250),'折叠父楼在只看有稿下代持清晰书签');
  assert.ok(commands.some(m=>m.action==='fill' && m.alpha===1 && m.path.length===1 && m.path[0].radius>1 && distance(m.path[0],{x:400,y:250})<.01),'折叠父楼本体不淡化');
  await renderer.setView({...towerView,scale:10,mode:'ultra'});
  commands=paint();
  assert.ok(!bookAt(commands,400,250),'成员独立展开后父楼撤去代持书签');
  assert.ok(bookAt(commands,480,250),'已展开成员自己显示书签');
  const nested = { ...member, id:'051X2', name:'东京塔FOOT TOWN', kind:'facility', capitalContentContainer:true };
  const nestedReads = [];
  catalog.viewport = async () => ({entities:[tower],anchors:[tower],contentContainerIds:[tower.id,nested.id]});
  catalog.requestFacilityGroup = async id => {
    nestedReads.push(id);
    return id===tower.id ? {parent:tower,members:[nested,peer]} : {parent:nested,members:[member]};
  };
  renderer.setPlaceMarks({bodyIds:[member.id],placeEditRevision:'nested-only'});
  await renderer.setView(towerView);
  commands=paint();
  assert.ok(nestedReads.includes(nested.id),'未单独画出的下级楼宇也按需读取标记成员');
  assert.ok(bookAt(commands,400,250),'孙成员没有独立绘出时由可见父楼代持书签');
  const searchRows=Array.from({length:12},(_,i)=>({id:'store'+i,name:'店铺'+i,kind:'poi',coordinates:{x:270+i*50,y:450},regionCode:'13'}));
  catalog.viewport=async()=>({entities:[],anchors:[]});
  renderer.setPlaceMarks({favoriteIds:[searchRows[0].id,searchRows[9].id]});
  renderer.setSearchResults(searchRows);await renderer.setView(view);
  commands=paint();
  for(const n of ['1','10']){
    const number=commands.find(m=>m.action==='text'&&m.text===n);
    assert.ok(number,'地图绘出编号'+n);
    const pin=commands.find(m=>m.action==='fill'&&m.color===capitalMapPalette('night').searchPin&&m.path[0]?.radius===10.8&&
      m.path.length===2&&Math.abs(m.path[0].x-number.x)<.001&&Math.abs(number.y-m.path[0].y-11.8*.72/2)<.001);
    assert.ok(pin,'水滴编号使用共同文字基线，水平居中');
    assert.equal(pin.path[1].x, searchRows[Number(n)-1].coordinates.x-view.center[0]+400);
    assert.equal(pin.path[1].y, searchRows[Number(n)-1].coordinates.y-view.center[1]+250);
    const badge=placeMarkGeometry(true,false,pin.path[0].x,pin.path[0].y,10.8+1);
    const pts=placeMarkLayers(true,false,badge.micro)[0].pts;
    assert.ok(commands.some(m=>m.action==='fill'&&m.color===capitalMapPalette('night').favoriteFill&&m.path.length===10&&
      pts.every(([x,y],i)=>distance(m.path[i],{x:badge.x+x*badge.radius,y:badge.y+y*badge.radius})<.001)),'编号用相同外圈商店坐标挂左上勋章');
  }
  const crowded=Array.from({length:40},(_,i)=>({...searchRows[0],id:'dense-'+i,coordinates:{x:600,y:450}}));
  renderer.setSearchResults(crowded);
  renderer.setPlaceMarks({favoriteIds:[crowded[1].id],bodyIds:[crowded[8].id]});
  await renderer.setView(view); commands=paint();
  const capsule=commands.find(c=>c.action==='text'&&c.text==='#1 · 40处');
  assert.ok(capsule);
  const width=capsule.text.length*6.8+14,headY=250-20;
  const union=placeMarkGeometry(true,true,capsule.x-width/2+23/2,headY,23/2+1);
  for(const layer of placeMarkLayers(true,true,union.micro)){
    const color=layer.kind==='star'?capitalMapPalette('night').favoriteFill:capitalMapPalette('night').bookFill;
    assert.ok(commands.some(cmd=>cmd.action==='fill'&&cmd.color===color&&cmd.path.length===layer.pts.length&&
      layer.pts.every(([x,y],i)=>distance(cmd.path[i],{x:union.x+x*union.radius,y:union.y+y*union.radius})<.001)), '聚合章汇总不同成员的收藏和有稿');
  }
  assert.equal(renderer.getVisibleSearchCount(),40);
  renderer.setHoveredSearchEntity(crowded[9].id);commands=paint();
  assert.ok(commands.some(c=>c.action==='fill'&&c.color===capitalMapPalette('night').searchPinActive&&c.path[0].radius===12));
  renderer.setHoveredSearchEntity(crowded[9].id);assert.equal(frames.size,0,'同一行悬停不触发重复绘图');
  renderer.setSearchResults([], 'new-page');assert.equal(renderer.getVisibleSearchCount(),0);
  const eatery = {id:'0541O', name:'新桥亭', kind:'venue', materialTypeId:'in.dining.world-cuisine.authentic-chinese', mapRole:'ordinary', coordinates:{x:600,y:450}, regionCode:'13'};
  catalog.viewport = async () => ({entities:[eatery], anchors:[]});
  renderer.setRoute(null,null);renderer.syncSelection(null);
  renderer.setPlaceMarks({favoriteIds:[eatery.id],bodyIds:[]});renderer.setReadingFilter(true);
  const dimmedStar = commands => commands.some(mark => mark.action==='fill' && mark.color===capitalMapPalette('night').favoriteFill && Math.abs(mark.alpha-.24)<1e-6);
  await renderer.setView({...view,mode:'map',scale:7});
  assert.equal(dimmedStar(paint()),false,'仅有收藏的餐饮店不越级进入舞台档');
  await renderer.setView({...view,mode:'ultra',scale:7});
  assert.ok(dimmedStar(paint()),'达到选材中景后，排摸档继承入围精选店与有稿筛选透明度');
  await renderer.setView({...view,mode:'ultra',scale:20});
  assert.ok(dimmedStar(paint()),'中景排上店名时实绘24%淡星，保留筛选层次');
  await renderer.setView({...view,mode:'ultra',scale:85});
  assert.ok(dimmedStar(paint()),'近景有稿筛选继续以24%实绘无稿收藏星');
  renderer.setReadingFilter(false);
  const commuter = { ...station, id:'0BL0Y', name:'元住吉站', mapRole:'station', railLineCount:2 };
  const stationView = { ...view, center:[commuter.coordinates.x,commuter.coordinates.y], scale:1.6 };
  catalog.viewport = async () => ({entities:[commuter], anchors:[]});
  const hasStationRing = commands => commands.some(mark => mark.action==='stroke' && mark.path.length===1 &&
    mark.path[0].radius===3 && distance(mark.path[0],{x:400,y:250})<.01);
  renderer.setRoute(null,null);
  renderer.syncSelection(null);
  renderer.setPlaceMarks({bodyIds:[commuter.id]});
  await renderer.setView(stationView);
  assert.equal(hasStationRing(paint()),false,'仅有正文的两线车站在都县档没有站环');
  await renderer.setView({...stationView,scale:3});
  assert.equal(hasStationRing(paint()),false,'区档仍未到两线站的正常显示档');
  await renderer.setView({...stationView,scale:7});
  commands=paint();
  assert.ok(hasStationRing(commands) && bookAt(commands,400,250),'留有文字位置时继承动线档两线站名与有稿书签');
  await renderer.setView({...stationView,scale:35});
  commands=paint();
  assert.ok(hasStationRing(commands) && bookAt(commands,400,250),'两线站排上站名后绘制站环与有稿书签');
  renderer.setPlaceMarks({favoriteIds:[commuter.id],bodyIds:[commuter.id]});
  async function checkSecondaryStation() {
    for (const theme of ['day','night']) {
      renderer.setTheme(theme);
      await renderer.setView(stationView);commands=paint();
      verifyUnnamedDot(commuter);
      assert.ok(!hasStationRing(commands) && !bookAt(commands,400,250,theme),theme+' 广域无名轻环没有书签');
      assert.ok(!commands.some(m=>m.action==='fill' && m.color===capitalMapPalette(theme).favoriteFill),theme+' 广域无名轻环没有星章');
      await renderer.setView({...stationView,scale:2.9});commands=paint();
      assert.ok(hasStationRing(commands) && bookAt(commands,400,250,theme),theme+' 2.9倍恢复收藏次站的站名、站环及书签');
    }
  }
  await checkSecondaryStation();
  await renderer.setView({...stationView,scale:3});
  assert.ok(hasStationRing(paint()),'个人收藏使站名和对应站环提前两个档位');
  renderer.setPlaceMarks({bodyIds:[commuter.id]});
  await renderer.setView(stationView);
  assert.equal(hasStationRing(paint()),false,'取消个人收藏后恢复线路档位');
  renderer.setSearchResults([commuter],'commuter-search');
  commands=paint();
  assert.ok(renderer.getVisibleSearchCount()===1 && !hasStationRing(commands),'远景搜索保留结果针，不额外绘制底图站环');
  renderer.setSearchResults([],'end-commuter-search');
  renderer.setRoute(commuter,null);
  commands=paint();
  assert.ok(hasStationRing(commands) && bookAt(commands,400,250),'远景路线端点仍显示本站与书签');
  renderer.setRoute(null,null);
  commuter.capitalContentContainer=true;
  await renderer.setView(stationView);
  assert.equal(hasStationRing(paint()),false,'仅有下属正文也不会提早出现');
  commuter.capitalFavoriteContainer=true;
  await renderer.setView(stationView);
  commands=paint();
  await checkSecondaryStation();
  await renderer.setView({...stationView,scale:3});
  assert.ok(hasStationRing(paint()),'有下属收藏的车站仍提前显示站名和站环');
  const section = {...commuter,id:'written-section',name:'站内分区'};
  const article = {...member,id:'written-tenant',name:'站内有稿店',coordinates:null};
  const sectionReads = [];
  commuter.capitalFavoriteContainer=false;
  commuter.favoriteStationSections=[{place:section,hasContentMembers:true,hasFavoriteMembers:false}];
  catalog.viewport=async()=>({entities:[commuter],anchors:[],contentContainerIds:[commuter.id,section.id]});
  catalog.requestFacilityGroup=async (id,{owner})=>{
    sectionReads.push([id,owner.id]);
    return id===commuter.id ? {parent:commuter,members:[section]} : {parent:section,members:[article]};
  };
  renderer.setPlaceMarks({bodyIds:[article.id],placeEditRevision:'unstarred-station-section'});
  await renderer.setView(stationView);
  assert.equal(hasStationRing(paint()),false,'纯正文分区保持车站原倍率');
  await renderer.setView({...stationView,scale:7});
  commands=paint();
  assert.ok(sectionReads.some(([id,owner])=>id===commuter.id&&owner===commuter.id),'正常可见倍率读取只有下属正文的车站');
  assert.ok(sectionReads.some(([id,owner])=>id===section.id&&owner===commuter.id),'通过车站读取无收藏的有稿分区');
  assert.ok(hasStationRing(commands)&&bookAt(commands,400,250),'收拢的有稿分区将书签显示在可见站环');
  checkThemePalette();
  console.log(JSON.stringify({ renderer: 'national-map', cases, cancelFavorite: true, overlayThemeMatch: true }, null, 2));
} finally {
  renderer.destroy();
}

