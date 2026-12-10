import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import coverageAudit from '../scripts/audit-capital-coverage.cjs';
import { createNationalMap, paintEntityCircleIcon } from '../src/national-map.js';
import { capitalAreaColor, capitalGeographicColor, capitalPrefixColor } from '../src/capital-area-colors.js';
import { mapPointIconId } from '../src/map-point-icons.js';
import { capitalQuotaPitch } from '../src/capital-map-quota.js';

function area(id, name, x) {
  return {
    id, name, kind: 'life_area', regionCode: '13', livingAreaRole: 'large', mapPriority: 'largeArea',
    displayAnchorCoordinates: { x, y: 100 }, livingAreaBounds: [x - 8, 92, x + 8, 108],
  };
}

// Capture the public renderer's actual draw and pointer calls with a deterministic canvas.
function scene(t, areas = [], catalogOptions = {}, rendererOptions = {}, createRenderer = createNationalMap) {
  const surface={width:800,height:240}, fonts=new EventTarget(), drawn = [], selected = [], pickLists = [], listeners = new Map();
  const oldMedia = globalThis.matchMedia;
  globalThis.matchMedia = query => ({ matches: query.includes('reduced-motion') });
  t.after(() => { if (oldMedia) globalThis.matchMedia = oldMedia; else delete globalThis.matchMedia; });
  let arcs = [],lines=[],pickSheet;
  const savedAlpha = [];
  const context = new Proxy({
    globalAlpha: 1,
    save() { savedAlpha.push(this.globalAlpha); },
    restore() { this.globalAlpha = savedAlpha.pop() ?? 1; },
    measureText: value => ({ width: String(value).length * 10 }),
    beginPath() { arcs = [];lines=[]; },
    moveTo(x,y){lines=[[x,y]];},
    lineTo(x,y){lines.push([x,y]);},
    arc(x, y, radius) { arcs.push({ x, y, radius }); },
    fill() {
      for (const arc of arcs) drawn.push({ ...arc, color: this.fillStyle, alpha: this.globalAlpha });
      if (!arcs.length && lines.length>2) drawn.push({polygon:lines.slice(),color:this.fillStyle,alpha:this.globalAlpha});
    },
    stroke(path) { if (path?.source) drawn.push({ path: path.source, color: this.strokeStyle, lineWidth: this.lineWidth, alpha: this.globalAlpha });
      else if(lines.length===2)drawn.push({line:lines.slice(),color:this.strokeStyle,lineWidth:this.lineWidth}); },
    fillText(text, x, y) { drawn.push({ text, x, y, color: this.fillStyle }); },
  }, { get: (target, key) => key in target ? target[key] : () => {} });
  const element = tag => ({
    dataset: {}, style: {}, ownerDocument: { createElement: element, fonts },
    children:[], events:new Map(), attributes:{}, setAttribute(k,v) {this.attributes[k]=v;}, focus() {}, appendChild(node) {
      this.children.push(node);if(node.className?.split(' ').includes('lj-map-pick-list'))pickSheet=node;
    }, replaceChildren() {this.children=[];}, remove() {if(this===pickSheet)pickSheet=null;}, removeEventListener() {},
    insertAdjacentHTML() {}, querySelector() { return null; }, querySelectorAll() { return []; },
    getContext: () => context,
    getBoundingClientRect() {
      if(this.className?.split(' ').includes('lj-map-pick-list') && surface.sheetRect)return surface.sheetRect;
      return {left:0,top:0,...surface};
    },
    addEventListener(name, handler) { this.events.set(name,handler);if (tag === 'canvas') listeners.set(name, handler); },
  });
  const renderer = createRenderer(element(), {
    catalog: {
      projection: () => ({}), landOverview: async () => [],
      loadRegion: async () => ({ map: { bounds: [0, 0, 900, 600], capitalRailVersion: 1, land: [], labels: [], railways: [] } }),
      viewport: async () => ({ entities: areas, anchors: areas }),
      ...catalogOptions,
    },
    ...rendererOptions,
    onSelect: place => selected.push(place.id),
    onPickListChange: open => pickLists.push(open),
  });
  t.after(() => renderer.destroy());
  function gesture(name, x, y) {
    listeners.get(name)({ type: name, pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y, preventDefault() {} });
  }
  function memberButtons(node=pickSheet) {
    if(!node)return [];
    return node.dataset.focusKey?.startsWith('entity-') ? [node] : node.children.flatMap(memberButtons);
  }
  return {
    renderer, drawn, selected, pickLists, gesture, surface, fonts,
    get sheet(){return pickSheet;},
    memberIds:()=>memberButtons().map(node=>node.dataset.focusKey.slice(7)),
    closeChooser(){pickSheet.events.get('keydown')({key:'Escape',preventDefault(){},stopPropagation(){}});},
    chooseMember(id) {const button=memberButtons().find(node=>node.dataset.focusKey==='entity-'+id);assert.ok(button,id);button.events.get('click')({stopPropagation(){}});},
    async paint(mode, scale = 9.5, center = [100, 100]) {
      await renderer.setView({ regionCode: 'metro', mode, scale, center });
      drawn.length = 0;
      renderer.paintLayout({ measure: true });
    },
    click(x, y) { gesture('pointerdown', x, y); gesture('pointerup', x, y); },
  };
}

test('转屏合并在途字体，失败、最后一指抬起及重新显示时均能画完，独立迟到字体主动补画',async t=>{
  const frames=new Map(),errors=[]; let seq=0;
  const original=[globalThis.requestAnimationFrame,globalThis.cancelAnimationFrame];
  globalThis.requestAnimationFrame=fn=>{frames.set(++seq,fn);return seq;};
  globalThis.cancelAnimationFrame=id=>frames.delete(id);
  t.after(()=>{[globalThis.requestAnimationFrame,globalThis.cancelAnimationFrame]=original;});
  let response;
  const rows=[area('park','草原',100)],payload={entities:rows,anchors:rows};
  const h=scene(t,rows,{viewport:()=>response?.promise || Promise.resolve(payload)},{onError:e=>errors.push(e.message)});
  const fonts=()=>h.fonts.dispatchEvent(new Event('loadingdone'));
  function flush(){const f=[...frames.values()];frames.clear();f.forEach(fn=>fn(0));}
  await h.paint('map',2.5);
  for(const fail of [false,true]) {
    h.surface.width+=10;
    h.renderer.paintLayout({measure:true});
    assert.equal(frames.size,0,'已真实绘制转屏首幅');
    fonts();assert.equal(frames.size,0,'视口排队时不重复排版');
    response=Promise.withResolvers();
    const waiting=h.renderer.activateLayout();
    fonts();assert.equal(frames.size,0,'视口读取中不重复排版');
    if(fail)response.reject(Error('测试读取失败'));else response.resolve(payload);
    await waiting;response=null;
    assert.equal(frames.size,1,'读完或读取失败都需刷新');flush();
    fonts();assert.equal(frames.size,1,'视口结束后字体迟到应补画');flush();
  }
  assert.equal(errors.filter(message=>message==='测试读取失败').length,1);
  h.renderer.suspendLayout();fonts();
  assert.equal(frames.size,0,'隐藏文档不绘制');
  await h.renderer.activateLayout();
  assert.equal(frames.size,1,'恢复可见后应重新画字');flush();
  h.gesture('pointerdown',20,20);h.surface.width+=10;
  h.renderer.paintLayout({measure:true});fonts();assert.equal(frames.size,0,'未松手时字体等待目标视口');
  h.gesture('pointerup',20,20);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(frames.size,1,'松手后按当前字宽绘制');flush();
});

test('广域都心、面板内与窗外候选在试排前裁剪，普通点贴身落败直接退场',async t=>{
  const src=new URL('../src/national-map.js',import.meta.url);
  const calls=[], prior=globalThis.round27Trials;
  globalThis.round27Trials=calls;
  t.after(()=>{if(prior===undefined) delete globalThis.round27Trials;else globalThis.round27Trials=prior;});
  const instrumented=(await readFile(src,'utf8'))
    .replace('function addNamedIcon(entity, x, y, options, icons, labels, marker) {',"$& globalThis.round27Trials.push(entity.id);")
    .replace('function addLabel(entity, text, x, y, options = {}, target = baseLabels) {',"$& if(entity) globalThis.round27Trials.push(entity.id);")
    .replace(/from '(\.{1,2}\/[^']+)'/g,(_,p)=>"from '"+new URL(p,src).href+"'");
  const {createNationalMap:instrumentedMap}=await import('data:text/javascript;base64,'+Buffer.from(instrumented).toString('base64'));
  const site=(id,x)=>({id,name:id,kind:'facility',mapPriority:'landmark',materialTypeId:'ex.parks-gardens.urban-forest-park.metro-forest-park',coordinates:{x,y:100},regionCode:'13'});
  const dense=Array.from({length:600},(_,i)=>site('公园'+i,100));
  const rows=[...dense,site('面板内公园',450),site('窗外公园',2050)];
  const h=scene(t,rows,{}, {getPickObstacles:()=>[{left:520,top:0,right:800,bottom:240}]},instrumentedMap);
  h.renderer.setPlaceMarks({bodyIds:rows.map(p=>p.id),proseIds:rows.map(p=>p.id)});
  for (const mode of ['map','detail','ultra']) {
    calls.length=0;await h.paint(mode,.45);
    assert.ok(calls.length>0 && calls.length<20,mode+' '+calls.length);
    assert.ok(!calls.includes('面板内公园') && !calls.includes('窗外公园'));
    assert.ok(!h.drawn.some(p=>p.radius===1.4 || p.radius===2.75 || p.lineWidth===1.15));
  }
});

test('街巷每个世界子格只留一颗分类原色针尖，面板内与广域落败者均无微点',async t=>{
  const records=Array.from({length:18},(_,i)=>({id:'shop'+i,name:'餐馆甲'+i,kind:'poi',
    materialTypeId:'in.dining.japanese-food.sushi',coordinates:{x:100+i*.001,y:100},regionCode:'13'}));
  const h=scene(t,records,{}, {getPickObstacles:()=>[
    {left:335,right:390,top:0,bottom:240},{left:410,right:490,top:0,bottom:240},
    {left:390,right:410,top:0,bottom:109},{left:390,right:410,top:131,bottom:240},
  ]});
  await h.paint('ultra',18);
  const dots=h.drawn.filter(p=>p.radius===1.4);
  assert.equal(dots.length,1);assert.equal(dots[0].alpha,.8);
  await h.paint('ultra',9.5);
  assert.ok(!h.drawn.some(p=>p.radius===1.4));
});

test('独立捕获画布已画的圆和字，即使将两条实绘路径分别截断也能发现单边残留',async t=>{
  const src=new URL('../src/national-map.js',import.meta.url);
  const original=await readFile(src,'utf8');
  const simulated=original.replace('const paintIcon = icon => {',"const paintIcon = icon => { if(icon.entity.id==='name-only') return;")
    .replace('const paintLabel = label => {',"const paintLabel = label => { if(label.entity?.id==='icon-only') return;");
  const instrumented=coverageAudit.instruments(simulated).replace(/from '(\.{1,2}\/[^']+)'/g,(_,p)=>"from '"+new URL(p,src).href+"'");
  const module=await import('data:text/javascript;base64,'+Buffer.from(instrumented).toString('base64'));
  const prior=globalThis.window;globalThis.window={};
  t.after(()=>{if(prior===undefined) delete globalThis.window;else globalThis.window=prior;});
  const rows=[['paired','图书馆',65],['name-only','展览馆',96],['icon-only','小公园',130],['bad',' · 12处 ',157]]
    .map(([id,name,x])=>({id,name,kind:'facility',materialTypeId:'ex.parks-gardens.urban-forest-park.metro-forest-park',coordinates:{x,y:100},regionCode:'13'}));
  const h=scene(t,rows,{}, {},module.createNationalMap);await h.paint('map',5.2);
  const pairs=coverageAudit.classifyPaint(globalThis.window.__auditRendered.classifiedPaint);
  assert.deepEqual(pairs.iconOnly,['icon-only']);
  assert.deepEqual(pairs.nameWithoutIcon,['name-only']);
  assert.ok(pairs.icons.includes('paired') && pairs.names.includes('paired'));
  assert.ok(!pairs.icons.includes('bad') && !pairs.names.includes('bad'));
  for(const invalid of ['','  ','· N处','・１２處','· 12处 · 3处'])assert.equal(coverageAudit.hasPlaceName(invalid),false);
  assert.equal(coverageAudit.hasPlaceName('B馆 · 12处'),true);
  assert.equal(coverageAudit.classifyPaint(null),null);
});

test('全境双门户近于十像素只显示一个可点站环，距离足够的熊谷仍有站名',async t=>{
  const station=(id,name,x,railLineCount)=>({id,name,kind:'station',mapRole:'station',railLineCount,regionCode:'11',coordinates:{x,y:100}});
  const lower=station('a','秩父站',100,1),higher=station('z','西武秩父站',140,2),distant=station('b','熊谷站',700,3);
  const h=scene(t,[lower,higher,distant]);
  await h.paint('map',.2);
  const names=h.drawn.map(p=>p.text||'').join('');
  assert.ok(names.includes(higher.name) && names.includes(distant.name),names);
  assert.equal(h.drawn.filter(p=>p.radius && p.y===120 && [400,408].includes(p.x)).length,1);
  h.click(408,120);assert.deepEqual(h.selected,[higher.id]);
  const other=scene(t,[{...higher,id:'a'}, {...lower,id:'z',railLineCount:2},distant]);
  await other.paint('map',.2);other.click(408,120);assert.deepEqual(other.selected,['a']);
});

test('贴边名称直接绘出，四个自然方位都被挡住的普通观景台让位',async t=>{
  const tower={id:'tower',name:'观景台',kind:'facility',mapPriority:'landmark',materialTypeId:'ex.streets-bridges.deck-tunnel-landmark.outdoor-tower-monument',coordinates:{x:100,y:100},regionCode:'13'};
  let obstacles=[];
  const h=scene(t,[tower],{},{getPickObstacles:()=>obstacles});
  await h.paint('map',1.2);
  assert.ok(h.drawn.map(p=>p.text||'').join('').includes(tower.name));
  assert.ok(!h.drawn.some(p=>p.line && p.lineWidth===1.15));
  obstacles=[{left:365,right:389,top:93,bottom:147},{left:411,right:435,top:93,bottom:147}];
  await h.paint('map',1.2);
  assert.ok(!h.drawn.map(p=>p.text||'').join('').includes(tower.name));
  assert.ok(!h.drawn.some(p=>p.lineWidth===1.15 || p.lineWidth===2.6));
  assert.ok(!h.drawn.some(p=>p.radius && p.x===400 && p.y===120));
});

test('舞台、选材以分类印色居中写片区名，干净地名只作底纹，工程名仅留目录', async t => {
  const stage = area('002B2', '盆栽村周边', 78), directory = area('hidden', '品川临海与八潮', 100);
  const watermark = area('watermark', '惠比寿', 122);
  const { renderer, paint, drawn, selected, click } = scene(t, [stage, directory, watermark]);
  renderer.setPlaceMarks({ bodyIds: [stage.id, directory.id], proseIds: [stage.id] });
  for (const [mode, theme, ink] of [['map', 'day', '#3e5673'], ['detail', 'night', '#b5beed']]) {
    renderer.setTheme(theme);
    await paint(mode);
    const words = drawn.filter(row => row.text).map(row => row.text).join('');
    const areaWords = drawn.filter(row => row.color === ink).map(row => row.text || '').join('');
    assert.ok(areaWords.includes(stage.name), areaWords);
    assert.ok(words.includes(watermark.name), words);
    assert.ok(!words.includes(directory.name), words);
    const firstGlyph=drawn.find(row=>row.color===ink && row.text===stage.name[0]);
    const titleWidth = Math.ceil(stage.name.length*10 + (stage.name.length-1)*15*.14);
    assert.equal(firstGlyph.x+titleWidth/2,191);
    assert.ok(!drawn.some(row=>row.radius && row.color===ink));
    assert.ok(!drawn.some(row => row.radius && row.y === 120 && [400, 609].includes(row.x)));
  }
  click(400, 120);
  click(609, 120);
  assert.deepEqual(selected, []);
  click(178, 120);
  assert.deepEqual(selected, [stage.id]);
});

test('广域目的地和普通有稿街区都可在鸟瞰和中景显示，碰撞时仍按实在可用的文字位置', async t => {
  const stage = {...area('0484Y', '银座四丁目交叉口周边', 100), childCount:70}, local = area('046ML', '番町', 165);
  const { renderer, paint, drawn, selected, click } = scene(t, [stage,local]);
  renderer.setPlaceMarks({ bodyIds: [stage.id,local.id], proseIds: [stage.id,local.id] });
  await paint('map', 0.56);
  const glyph=()=>drawn.filter(row=>row.text).map(row=>row.text).join('');
  assert.ok(glyph().includes(stage.name)); assert.ok(!glyph().includes(local.name));
  assert.ok(!drawn.some(row=>row.radius));
  click(400, 120);
  assert.deepEqual(selected, [stage.id]);
  await paint('map', 2.9);
  assert.ok(glyph().includes(local.name));
  assert.ok(!drawn.some(row=>row.radius && Math.abs(row.x-(400+65*2.9))<0.01));
  const other=scene(t,[local]);other.renderer.setPlaceMarks({bodyIds:[local.id],proseIds:[local.id]});
  await other.paint('map',.56,[165,100]);assert.ok(other.drawn.map(row=>row.text||'').join('').includes(local.name));
  other.click(400,120);assert.deepEqual(other.selected,[local.id]);
});

test('明确EX叶、个人改类和混合片区在日夜使用对应色组', async t => {
  const waterfront = { ...area('0484Y', '水岸', 92), typePathIds: ['layer:EX', 'ex.waterfront-coast.river-canal-greenway.canal-boardwalk'] };
  const unknown = area('new', '混合片区', 108);
  const { renderer, paint, drawn } = scene(t, [waterfront, unknown]);
  renderer.setPlaceMarks({ bodyIds: [waterfront.id, unknown.id], proseIds: [waterfront.id, unknown.id] });
  for (const [theme, green, neutral, amber, bronze, purple] of [
    ['day', '#35684c', '#665e57', '#9a4e1c', '#7a4b3a', '#9e354a'],
    ['night', '#8ed9b2', '#a3b6c1', '#f8cc65', '#e2a68b', '#f3a6cc'],
  ]) {
    renderer.setTheme(theme);
    await paint('ultra', 9.5);
    const painted = (name, ink) => drawn.filter(row => row.color === ink && row.text).map(row => row.text).join('').includes(name);
    assert.ok(painted(waterfront.name, amber));
    assert.equal(capitalGeographicColor({typePathIds:waterfront.typePathIds},theme),green);
    assert.ok(painted(unknown.name, neutral));
    assert.equal(capitalAreaColor({ id: '0484Y' }, theme), amber);
    assert.equal(capitalAreaColor({ ...waterfront, typeId: 'ex.center-work.port-industrial-zone.fishing-port-town' }, theme), amber);
    assert.equal(capitalGeographicColor({typeId:'ex.center-work.port-industrial-zone.fishing-port-town'},theme),bronze);
    assert.equal(capitalAreaColor({ ...waterfront, typeId: 'ex.nightlife-alley.yokocho-guard.micro-yokocho' }, theme), amber);
    assert.equal(capitalGeographicColor({typeId:'ex.nightlife-alley.yokocho-guard.micro-yokocho'},theme),purple);
    assert.equal(capitalAreaColor({...unknown,typeId:'ex.parks-gardens.urban-forest-park.metro-forest-park'},theme),neutral);
    assert.equal(capitalGeographicColor({typeId:'ex.streets-bridges.bridge-fumikiri.river-bay-bridge'},theme),neutral);
    assert.equal(capitalGeographicColor({typeId:'ex.streets-bridges.slope-stair-pass.named-saka'},theme),neutral);
    assert.equal(capitalGeographicColor({id:'0484Y',typeId:'ex.living-belt.custom'},theme),amber);
    assert.equal(capitalGeographicColor({id:'new',typeId:'ex.living-belt.custom'},theme),neutral);
    assert.equal(capitalPrefixColor('街',theme),amber);
    assert.equal(capitalPrefixColor('桥',theme),neutral);
  }
});

test('在共同视野内平移三次，固定地图网格中的两处公园始终各有完整圆标与名字',async t=>{
  const parks=[['park-a','甲园',85],['park-b','乙园',106]].map(([id,name,x])=>({
    id,name,kind:'facility',type:'公园',mapPriority:'facility',regionCode:'13',coordinates:{x,y:100}
  }));
  const h=scene(t,parks);h.renderer.setPlaceMarks({bodyIds:parks.map(p=>p.id),proseIds:parks.map(p=>p.id)});
  await h.paint('map',2.5);
  const check=()=>{
    const words=h.drawn.map(row=>row.text||'').join('');
    for(const park of parks) {
      assert.ok(words.includes(park.name),words);
      const center=h.renderer.getView().center,x=400+(park.coordinates.x-center[0])*2.5,y=120+(100-center[1])*2.5;
      assert.ok(h.drawn.some(row=>row.radius===9 && Math.abs(row.x-x)<.01 && Math.abs(row.y-y)<.01),park.name);
    }
  };
  check();
  for(const [dx,dy] of [[35,0],[-37,36],[0,-45]]) {
    h.gesture('pointerdown',220,120);h.gesture('pointermove',220+dx,120+dy);h.gesture('pointerup',220+dx,120+dy);
    const view=h.renderer.getView();await h.paint('map',2.5,view.center);check();
  }
});

test('拖停再升档只继承上一档已就绪的图名，不继承使用旧锚点画的过渡帧',async t=>{
  const park={id:'park',name:'月台公园',kind:'facility',materialTypeId:'ex.parks-gardens.urban-forest-park.metro-forest-park',
    regionCode:'13',coordinates:{x:55,y:95}};
  const previousShop={id:'old-shop',name:'旧窗茶屋',kind:'poi',type:'餐厅',hasSummary:true,regionCode:'13',coordinates:{x:120,y:93}};
  const currentShop={...previousShop,id:'new-shop',name:'本窗书店',coordinates:{x:155,y:114}};
  let resolveDetail;
  const h=scene(t,[],{viewport:async(_code,_box,options)=>options.mode==='map' ?
    {entities:[park,previousShop],anchors:[park,previousShop],sourceLayers:{park:2,'old-shop':3}} :
    new Promise(resolve=>{resolveDetail=resolve;})});
  await h.paint('map',2.5);h.gesture('pointerdown',230,130);h.gesture('pointermove',250,130);h.gesture('pointerup',250,130);
  await new Promise(done=>setImmediate(done));h.renderer.paintLayout({measure:true});
  const words=()=>h.drawn.map(row=>row.text||'').join('');
  assert.ok(words().includes(park.name));assert.ok(!words().includes(previousShop.name));
  const loaded=h.renderer.setMode('detail');
  h.drawn.length=0;h.renderer.paintLayout({measure:true});
  assert.equal(h.drawn.length,0,'切换等待期间保留已经绘制的舞台画面');
  const {center,scale}=h.renderer.getView();
  const clickAt=place=>h.click(400+(place.coordinates.x-center[0])*scale,120+(place.coordinates.y-center[1])*scale);
  clickAt(previousShop);clickAt(currentShop);
  assert.deepEqual(h.selected,[],'两间尚未画出的店均没有点击区');
  clickAt(park);assert.equal(h.selected.at(-1),park.id,'原画面上的公园可直接点选');
  h.renderer.paintLayout();
  assert.equal(h.drawn.length,0,'过渡中点选也不会重排旧资料');
  resolveDetail({entities:[park,currentShop],anchors:[park,currentShop],sourceLayers:{park:2,'new-shop':3}});
  await loaded;h.drawn.length=0;h.renderer.paintLayout({measure:true});
  assert.ok(words().includes(park.name));assert.ok(words().includes(currentShop.name));
  assert.ok(!words().includes(previousShop.name),'正式新数据不能继承过渡帧新增的店');
});

test('首张地图还没有画过时切到地理档，加载完成后能显示并继续切换',async t=>{
  const asked=[],h=scene(t,[],{viewport:async(_code,_bounds,options)=>{
    asked.push(options.mode);return {entities:[],anchors:[]};
  }});
  await h.renderer.setMode('detail');
  await h.renderer.setRegion('metro');h.renderer.paintLayout();
  assert.equal(h.renderer.getView().mode,'detail');assert.ok(asked.includes('detail'));
  await h.renderer.setMode('map');h.renderer.paintLayout();
  assert.equal(h.renderer.getView().mode,'map');assert.ok(asked.includes('map'));
});

test('首次读取完整父格，格内平移复用同一份成品，跨界才读取新的完整父格',async t=>{
  const boxes=[],h=scene(t,[],{viewport:async(_code,box)=>{boxes.push(box.slice());return {anchors:[],entities:[]};}});
  for(const x of [487,517]) await h.paint('ultra',1.2,[x,450]);
  assert.equal(boxes.length,1,'两个中心落在同一批完整父格内，无需再次读取');
  await h.paint('ultra',1.2,[1300,450]);
  assert.equal(boxes.length,2,'移出原包络必须重新读取');
  const pitch=2*capitalQuotaPitch(1.2);
  for(const box of boxes.slice(-2)) for(const edge of box) assert.equal(Math.abs(edge%pitch),0);
});

test('稀疏区两个相邻景点分别显名，三家近到不能并排画圆的名店保留一家的完整标志',async t=>{
  const make=(id,name,x,y,kind,type,extra={})=>({id,name,kind,type,regionCode:'13',coordinates:{x,y},...extra});
  const park=make('00XXL','姆明谷公园',91,79,'facility','公园',{mapPriority:'facility'});
  const museum=make('00XX9','metsa village',110,75,'facility','公园',{mapPriority:'facility'});
  const shops=[['00XAW','夢彩菓すずき',100,100],['00XBT','新岛田屋',103,98],['0F0DM','长寿庵',100.7,98.8]]
    .map(([id,name,x,y])=>make(id,name,x,y,'poi','餐饮店',{materialTypeId:'in.dining.teishoku-fast.diner',hasSummary:true}));
  const rows=[park,museum,...shops],h=scene(t,[],{viewport:async()=>({entities:rows,anchors:[park,museum],
    sourceLayers:{'00XXL':2,'00XX9':2,'00XAW':3,'00XBT':3,'0F0DM':3}})});
  h.renderer.setPlaceMarks({bodyIds:[park.id,museum.id],favoriteIds:rows.map(p=>p.id)});
  for (const zoom of [2.5,4]) {
    await h.paint('detail',zoom);
    const words=h.drawn.map(row=>row.text||'').join('');
    for (const place of [park,museum,shops[0]]) assert.ok(words.includes(place.name),zoom+' '+words);
    assert.ok(h.drawn.some(row=>row.radius===7 && row.x===400 && row.y===120));
  }
});

test('同一视野切档保留两座公园，贴住园标的纯收藏小店从同点名单选取',async t=>{
  const make=(id,name,x,classificationId,kind)=>({id,name,kind,classificationId,regionCode:'13',coordinates:{x,y:100}});
  const park=make('park','临街游园',99,'ex.parks-gardens.urban-forest-park.metro-forest-park','facility');
  const second=make('second','沿溪公园',166,'ex.parks-gardens.urban-forest-park.metro-forest-park','facility');
  const shop=make('shop','收藏小店',100,'in.dining.teishoku-fast.diner','poi');
  const h=scene(t,[],{viewport:async()=>({entities:[park,second,shop],anchors:[park,second]})});
  h.renderer.setPlaceMarks({favoriteIds:[shop.id]});
  for(const mode of ['detail','map','ultra','map']){
    await h.paint(mode,2.5);
    const words=h.drawn.map(row=>row.text||'').join('');
    assert.ok(words.includes(second.name) && words.includes(park.name),words);
    assert.ok(!words.includes(shop.name),words);
    h.click(400,120);
    if(mode==='map') assert.equal(h.renderer.getView().selectedId,park.id);
    else {assert.deepEqual(h.memberIds().sort(),[park.id,shop.id]);h.chooseMember(shop.id);}
    h.renderer.syncSelection(null);
  }
});

test('仅收藏小店在远景可点透底星，有介绍仍署名；当只有迷你章的空间时保留真实内容身份',async t=>{
  const shop={id:'shop',name:'街边小铺',kind:'poi',classificationId:'in.dining.teishoku-fast.diner',coordinates:{x:100,y:100}};
  const printed=h=>h.drawn.map(row=>row.text||'').join('');
  const colors=h=>h.drawn.filter(row=>row.polygon).map(row=>row.color);
  const fixture=(row,controls=[])=>scene(t,[],{viewport:async()=>({entities:[row],anchors:[]})},{getPickObstacles:()=>controls});
  const clear=fixture(shop);
  clear.renderer.setPlaceMarks({favoriteIds:[shop.id]});
  await clear.paint('detail',.85);assert.ok(!printed(clear).includes(shop.name));assert.ok(colors(clear).includes('#F7B928'));
  clear.click(402,121);assert.deepEqual(clear.selected,[shop.id]);
  clear.renderer.syncSelection(null);await clear.paint('detail',9.5);assert.ok(printed(clear).includes(shop.name));
  const curated=fixture({...shop,hasSummary:true});curated.renderer.setPlaceMarks({favoriteIds:[shop.id]});
  await curated.paint('detail',2.9);assert.ok(printed(curated).includes(shop.name));
  const walls=[{left:0,top:0,right:394,bottom:240},{left:406,top:0,right:800,bottom:240},
    {left:394,top:0,right:406,bottom:113},{left:394,top:127,right:406,bottom:240}];
  for (const favorite of [true,false]) {
    const h=fixture(shop,walls);
    h.renderer.setPlaceMarks({favoriteIds:favorite?[shop.id]:[],bodyIds:[shop.id],proseIds:[shop.id]});
    await h.paint('detail',18);
    assert.ok(!printed(h).includes(shop.name));assert.ok(colors(h).includes('#D4382D'));
    assert.equal(colors(h).includes('#F7B928'),favorite);assert.ok(!h.drawn.some(ink=>ink.radius===1.4));
    h.click(400,120);assert.deepEqual(h.selected,[shop.id]);
  }
  const covered=fixture(shop,[{left:397,top:114,right:405,bottom:127}]);
  covered.renderer.setPlaceMarks({favoriteIds:[shop.id]});await covered.paint('detail',.85);
  assert.ok(!colors(covered).includes('#F7B928'));covered.click(400,120);assert.deepEqual(covered.selected,[]);
});

test('迷你星与已画分类图标实际间隔1.5像素时可独立点击，间隔不足1像素仍避让',async t=>{
  for(const [separation,expected] of [[15,true],[14,false]]){
    const row=(id,name,dy)=>({id,name,kind:'poi',hasSummary:true,classificationId:'in.dining.teishoku-fast.diner',
      coordinates:{x:100,y:100+dy/9.5}});
    const first=row('a','早入图的邻店',-separation),target=row('z','面包店',0);
    const h=scene(t,[],{viewport:async()=>({entities:[first,target],anchors:[]})});
    h.renderer.setPlaceMarks({favoriteIds:[first.id,target.id]});
    await h.paint('detail',9.5);
    const words=h.drawn.map(r=>r.text||'').join('');
    assert.ok(words.includes(first.name) && !words.includes(target.name),words);
    const mini=h.drawn.some(r=>r.polygon && r.color==='#F7B928' && r.polygon.every(([x,y])=>Math.abs(x-400)<5 && Math.abs(y-120)<5));
    assert.equal(mini,expected,'圆心距 '+separation);
    if(expected){h.click(400,120);assert.equal(h.renderer.getView().selectedId,target.id);}
  }
});

test('同一格的有稿片区占标题位，普通地名水印不把其余空间全部写满',async t=>{
  const a=area('a','中町',75),b=area('b','西町',106),c=area('c','城西',250);
  const rows=[a,b,c].map(row=>({...row,livingAreaBounds:[row.displayAnchorCoordinates.x-90,60,row.displayAnchorCoordinates.x+90,140]}));
  const h=scene(t,rows);h.renderer.setPlaceMarks({bodyIds:[a.id],proseIds:[a.id]});
  for(const mode of ['map','detail','ultra']){
    await h.paint(mode,1.6,[160,100]);
    const text=h.drawn.map(row=>row.text||'').join('');
    assert.ok(text.includes(a.name),text);assert.ok(!text.includes(b.name),text);
  }
});

test('专科门诊、牙科与综合医院各用自己的标志，医院内商家与兽医仍按本类显示', () => {
  const type = 'in.medical-life.hospital-clinic.';
  const icon = (materialTypeId, name) => mapPointIconId({ materialTypeId, name });
  assert.equal(icon(type + 'general-hospital', '圣路加国际病院'), 'hospital_cross');
  assert.equal(icon(type + 'general-hospital', '圣路加国际医院附属诊所·预防医疗中心'), 'clinic_stethoscope');
  assert.equal(icon(type + 'inpatient-ward', '住院病栋'), 'hospital_cross');
  assert.equal(icon(type + 'internal-pediatric', '街角小儿科'), 'clinic_stethoscope');
  assert.equal(icon(type + 'dental-clinic', '牙科'), 'dental_tooth');
  assert.equal(icon('in.medical-life.pharmacy-vet.vet-grooming', '银座宠物诊所'), 'vet_hospital');
  assert.equal(icon('in.dining.cafe-sweets.chain-cafe', '圣路加国际病院店'), icon('in.dining.cafe-sweets.chain-cafe', '咖啡店'));
});

test('日夜道路在近景使用街沿和街芯，彩色线路名仅出现在动线，地铁在18倍后退淡', async t => {
  const original = globalThis.Path2D;
  globalThis.Path2D = class { constructor(source) { this.source = source; } };
  t.after(() => { if (original) globalThis.Path2D = original; else delete globalThis.Path2D; });
  const roads = ['mw', 'tr', 'pr', 'se', 'te'].map((k, i) => ({ k, d: `M80,${96+i}L120,${96+i}` }));
  const rail = { id: 'test-line', n: '测试线', d: 'M70,100L130,100', c: '#ce4e40', railTier: 'core' };
  const { renderer, paint, drawn } = scene(t, [], {
    viewport: async () => ({ entities: [], anchors: [], roads }),
    loadRegion: async () => ({ map: { bounds: [0,0,900,600], capitalRailVersion: 1, land: [], labels: [], railways: [rail] } }),
  });
  for (const [theme, mid, outer, inner] of [
    ['day', '#d5cdc0', '#cbc2b2', '#fbfaf6'], ['night', '#253a52', '#2d4561', '#142336'],
  ]) {
    renderer.setTheme(theme);
    const labels = () => drawn.map(row => row.text || '').join('');
    for (const [mode, scale, expectedWidths] of [['map',5.2,[1.5]],['detail',18,[1.5]],['ultra',45,[5,3.4]],['detail',155,[9,6.8]]]) {
      await paint(mode, scale);
      for (const road of roads) {
        const strokes = drawn.filter(row => row.path === road.d);
        assert.deepEqual(strokes.map(row => row.color), scale < 24 ? [mid] : [outer,inner]);
        const multiplier = road.k === 'te' ? 0.8 : road.k === 'se' ? 0.9 : 1;
        expectedWidths.forEach((width, i) => assert.ok(Math.abs(strokes[i].lineWidth * scale - width * multiplier) < 1e-6));
      }
      assert.equal(drawn.find(row => row.path === rail.d)?.alpha, scale >= 18 ? 0.38 : 1);
      assert.ok(!labels().includes(rail.n));
    }
    await paint('schem', 45);
    assert.ok(!labels().includes(rail.n), '无行程时隐藏当地毛细线名');
    assert.ok(!drawn.some(row => roads.some(road => road.d === row.path)));
  }
});

test('双击连续下潜保留最近五步，切换模式并载入保存视野后逐步回到同一比例和中心', async t => {
  const { renderer, gesture, paint } = scene(t);
  await paint('detail', 0.56);
  const positions = [];
  for (let i = 0; i < 6; i++) {
    const { center, scale, mode } = renderer.getView();
    positions.push({ center, scale, mode });
    gesture('dblclick', 460, 135);
  }
  const saved = renderer.getView();
  assert.deepEqual(saved.viewHistory, positions.slice(-5));
  await renderer.setView({ ...saved, mode: 'ultra' });
  for (const expected of positions.slice(-5).reverse()) {
    renderer.previousView();
    const { center, scale, mode } = renderer.getView();
    assert.deepEqual({ center, scale, mode }, expected);
  }
  const last = renderer.getView();
  assert.equal(last.canReturnView, false);
  renderer.previousView();
  assert.deepEqual(renderer.getView(), last);
});

test('选中母楼后从设施清单打开租户，各档位与缩回均不在画布展开扇叶', async t => {
  const parent = {id:'hall',name:'东京交通会馆',kind:'facility',type:'大型商场',coordinates:{x:100,y:100},regionCode:'13'};
  const members = ['红茶屋','面包屋'].map((name,i)=>({...parent,id:'s'+i,name,kind:'poi'}));
  const {renderer,paint,drawn,click,memberIds,chooseMember}=scene(t,[parent],{requestFacilityGroup:async()=>({parent,members})});
  renderer.setPlaceMarks({bodyIds:[parent.id],proseIds:[parent.id]});
  const hasFan=()=>drawn.some(row=>row.text?.includes('楼内共'));
  await paint('detail',1.6); click(400,120);
  await new Promise(resolve=>setTimeout(resolve,0));
  renderer.paintLayout({measure:true}); assert.ok(!hasFan());
  await paint('detail',155); click(400,120);
  await new Promise(resolve=>setTimeout(resolve,0));
  renderer.paintLayout({measure:true}); assert.ok(!hasFan());
  assert.deepEqual(memberIds().sort(),['s0','s1']);chooseMember('s0');
  assert.equal(renderer.getView().selectedId,'s0');
  renderer.syncSelection(parent);
  for (const [mode,scale] of [['detail',154],['map',620],['ultra',620]]) {
    await paint(mode,scale); assert.ok(!hasFan());
  }
  await paint('ultra',155,[99,100]);
  const pixelX=()=>400+(parent.coordinates.x-renderer.getView().center[0])*renderer.getView().scale;
  const originalX=pixelX();
  renderer.zoom(1); renderer.zoom(1);
  assert.equal(renderer.getView().scale,620); assert.ok(Math.abs(pixelX()-originalX)<0.001);
  renderer.syncSelection(null);
  drawn.length=0; renderer.paintLayout({measure:true}); assert.ok(!hasFan());
});

test('远景未绘的近邻无单独热区，近景各具名设施均可点，同址聚合进入成员列表', async t => {
  const facility = (id,x) => ({id,name:id,kind:'facility',type:'大型体育馆',coordinates:{x,y:100},regionCode:'13'});
  const left=facility('中央体育场',100), right=facility('市立美术馆',104);
  const near=scene(t,[left,right]);
  near.renderer.setPlaceMarks({bodyIds:[left.id,right.id],proseIds:[left.id,right.id]});
  await near.paint('detail',1.6);
  near.click(400,120);
  assert.equal(near.renderer.getView().selectedId,left.id);
  near.click(406.4,120);
  assert.notEqual(near.renderer.getView().selectedId,right.id,'广域落败地点没有独立热区');
  await near.paint('detail',18);
  near.click(400,120); assert.equal(near.renderer.getView().selectedId,left.id);
  near.click(472,120); assert.equal(near.renderer.getView().selectedId,right.id);
  assert.ok(!near.pickLists.includes(true));

  const overlap=scene(t,[left,facility(right.id,100)]);
  overlap.renderer.setPlaceMarks({bodyIds:[left.id,right.id],proseIds:[left.id,right.id]});
  await overlap.paint('detail',1.6);
  overlap.click(400,120);
  assert.ok(!overlap.pickLists.includes(true));
  overlap.renderer.syncSelection(null);
  await overlap.paint('detail',72);
  overlap.click(400,120);
  assert.ok(overlap.pickLists.includes(true));
  assert.equal(overlap.renderer.getView().selectedId,null);
});

test('银座式近邻仅在两枚圆标与两段名称都能放下时拆开',async t=>{
  const rows=['甲店','乙店'].map((name,i)=>({id:'pair'+i,name,kind:'poi',type:'餐饮店',regionCode:'13',coordinates:{x:100+i*15/620,y:100}}));
  const h=scene(t,[],{viewport:async()=>({entities:rows,anchors:[]})});
  for(const scale of [310,620]){
    await h.paint('ultra',scale);
    assert.ok(h.drawn.some(row=>row.text==='2'),'右上角显示可点总数');
    assert.ok(h.drawn.map(row=>row.text||'').join('').includes('甲店'),'保留代表的名称');
    h.click(400,120);assert.deepEqual(h.memberIds().sort(),['pair0','pair1']);
    h.chooseMember('pair1');h.renderer.syncSelection(null);
  }
});

test('同址三店切换收藏或独立正文后，名称、标记和圆标都能逐一选店，取消后恢复数量牌',async t=>{
  const rows=['珈琲','古本','洋食'].map((name,i)=>({id:'shop'+i,name,kind:'poi',type:'餐饮店',regionCode:'13',coordinates:{x:100,y:100}}));
  const h=scene(t,[],{viewport:async()=>({entities:rows,anchors:[]})});
  await h.paint('ultra',620);
  const text=()=>h.drawn.map(r=>r.text||'').join('');
  assert.ok(h.drawn.some(p=>p.text==='3'),text());h.click(400,120);assert.deepEqual(h.memberIds().sort(),rows.map(r=>r.id));h.chooseMember('shop1');
  h.renderer.syncSelection(null);
  for(const mark of ['favoriteIds','bodyIds']) {
    h.renderer.setPlaceMarks({[mark]:['shop2']});
    await h.paint('ultra',620);
    for(const part of ['名称','标记','图标']) {
      h.drawn.length=0;h.renderer.paintLayout();
      const shown=rows.find(row=>row.id===h.renderer.getView().selectedId) || rows[2];
      assert.ok(text().includes(shown.name) && h.drawn.some(p=>p.text==='3') && !text().includes('·3处'),text());
      const label=h.drawn.find(r=>r.text?.startsWith(shown.name[0]));assert.ok(label);
      const coords=part==='名称'?[label.x+8,label.y-4]:part==='标记'?[406,113]:[400,120];
      h.click(...coords);
      assert.deepEqual(h.memberIds(),['shop2','shop0','shop1'],part);
      const target=part==='名称'?'shop2':part==='标记'?'shop1':'shop0';
      h.chooseMember(target);assert.equal(h.renderer.getView().selectedId,target);
    }
    h.renderer.syncSelection(null);await h.paint('ultra',620);
    assert.ok(text().includes('洋食'),'取消焦点后恢复有星或有稿代表');
    h.renderer.syncSelection(rows[0]);h.renderer.setPlaceMarks({});await h.paint('ultra',620);
    assert.equal(h.renderer.getView().selectedId,'shop0');
    assert.ok(h.drawn.some(p=>p.text==='3') && !text().includes('洋食') && h.drawn.some(p=>p.text==='3') && !text().includes('·3处'),text());
    h.click(400,120);assert.deepEqual(h.memberIds().sort(),rows.map(r=>r.id));h.chooseMember('shop0');
  }
});

test('密集处选中普通组的第二家只画自己的短名，完整成员仍由同一角牌打开', async t=>{
  const rows=['第一家普通餐店','第二家正式店铺名称十分长并带有多段分店门牌后缀'].map((name,i)=>({
    id:'long'+i, name, kind:'poi', type:'餐饮店', regionCode:'13', coordinates:{x:100,y:100},
  }));
  const h=scene(t,[],{viewport:async()=>({entities:rows,anchors:[]})});
  await h.paint('ultra',620);
  h.click(400,120);h.chooseMember('long1');
  await h.paint('ultra',620);
  const text=h.drawn.map(r=>r.text||'').join('');
  assert.ok(text.includes('第二家') && text.includes('…'),text);
  assert.ok(!text.includes('第一家') && !text.includes('选中') && !text.includes(' / '),text);
  h.click(400,120);assert.deepEqual(h.memberIds().sort(),['long0','long1']);
  h.chooseMember('long0');assert.equal(h.renderer.getView().selectedId,'long0');
});

test('同址不同路线成员各自署名，数量牌与选材可见名单在圆心及文字末端一致',async t=>{
  const rows=['甲店','乙店','丙店'].map((name,i)=>({id:'p'+i,name,kind:'poi',type:'餐饮店',regionCode:'13',coordinates:{x:100,y:100}}));
  const h=scene(t,[],{viewport:async()=>({entities:rows,anchors:[]})});
  const text=()=>h.drawn.map(r=>r.text||'').join('');
  for (const scale of [72,155]) {
    h.renderer.setPlaceMarks({favoriteIds:['p0']});h.renderer.syncSelection(rows[1]);h.renderer.setRoute(rows[1],rows[2]);
    await h.paint('ultra',scale);
    assert.ok(text().includes('起点 · 乙店') && text().includes('终点 · 丙店') && !text().includes('甲店') && h.drawn.some(p=>p.text==='3'),text());
    h.click(400,120);assert.deepEqual(h.memberIds(),['p0','p1','p2']);h.chooseMember('p2');
    h.renderer.setPlaceMarks({});h.renderer.setRoute(rows[1],null);await h.paint('ultra',620);
    assert.ok(h.drawn.some(p=>p.text==='3') && text().includes('起点 · 乙店'),text());
    h.click(400,120);assert.deepEqual(h.memberIds().sort(),['p0','p1','p2']);h.chooseMember('p0');
    h.renderer.setPlaceMarks({favoriteIds:['p0','p1']});h.renderer.setRoute(null,null);await h.paint('detail',scale);
    for (const spot of ['圆心','文字尾端']) {
      const label=h.drawn.find(r=>r.text?.startsWith('甲'));assert.ok(label,text());
      h.click(...(spot==='圆心'?[400,120]:[label.x+'甲店'.length*7-3,label.y-4]));
      assert.deepEqual(h.memberIds(),['p0','p1'],spot);h.chooseMember('p0');await h.paint('detail',scale);
    }
  }
});

test('正在选择的同址组只隐藏自己的组名及其点击框，关单恢复且不重排或读取视口',async t=>{
  const src=new URL('../src/national-map.js',import.meta.url);
  const local=(await readFile(src,'utf8')).replace('function render() {',
    "function render() { globalThis.__titleHitCheck=()=>({labels:labelHits.map(l=>({id:l.entity.id,x:l.right-2,y:(l.top+l.bottom)/2})),numbers:capitalMarkers.filter(m=>m.number).map(m=>({id:m.entity.id,...m.number})),hit:(x,y)=>hit([x,y])?.capitalPickList?.map(e=>e.id)});")
    .replace('function paintCapitalScene(mapData, points, view, visible, controls) {','$& globalThis.__titleLayoutCount++;')
    .replace(/from '(\.{1,2}\/[^']+)'/g,(_,p)=>"from '"+new URL(p,src).href+"'");
  const {createNationalMap:observed}=await import('data:text/javascript;base64,'+Buffer.from(local).toString('base64'));
  let reads=0;globalThis.__titleLayoutCount=0;
  t.after(()=>{delete globalThis.__titleLayoutCount;delete globalThis.__titleHitCheck;});
  const rows=['甲店','乙店','丙店','丁店'].map((name,i)=>({id:'p'+i,name,kind:'poi',type:'餐饮店',regionCode:'13',
    coordinates:{x:100+(i>=2?.31:0),y:100}}));
  const h=scene(t,[],{viewport:async()=>{reads++;return {entities:rows,anchors:[]};}}, {}, observed);
  h.renderer.setRoute(rows[2],null);
  for(const selected of [null,rows[1]]){
    h.renderer.syncSelection(selected);await h.paint('ultra',620);
    const first=selected?.id || 'p0',before=globalThis.__titleHitCheck(),title=before.labels.find(l=>l.id===first),other=before.labels.find(l=>l.id==='p2');
    const number=before.numbers.find(n=>n.id===first);assert.ok(title && other && number);
    const readCount=reads, layouts=globalThis.__titleLayoutCount;
    h.click(number.x,number.y);assert.deepEqual(h.memberIds(),['p0','p1']);
    const open=globalThis.__titleHitCheck();assert.ok(!open.labels.some(l=>l.id===first));
    assert.equal(open.hit(title.x,title.y),undefined);assert.deepEqual(open.hit(number.x,number.y),['p0','p1']);
    assert.deepEqual(open.hit(other.x,other.y),['p2','p3']);
    h.closeChooser();const restored=globalThis.__titleHitCheck();
    assert.deepEqual(restored.labels,before.labels);assert.deepEqual(restored.hit(title.x,title.y),['p0','p1']);
    assert.equal(reads,readCount);assert.equal(globalThis.__titleLayoutCount,layouts);
  }
});

test('楼名、下辖数和当前成员分别显示，普通同址名单与楼内名单只勾实际所选',async t=>{
  const src=new URL('../src/national-map.js',import.meta.url);
  const code=(await readFile(src,'utf8')).replace('function render() {',`function render() {
    globalThis.__directoryReceipt=(owner,rows)=>owner?showCapitalFacilityList(owner,[400,120]):showCapitalPickList(rows,[400,120]);
    globalThis.__searchDirectory=rows=>showSearchGroup({members:rows.map((entity,index)=>({entity,number:index+1,point:[100,100]}))},[400,120]);`)
    .replace(/from '(\.{1,2}\/[^']+)'/g,(_,p)=>"from '"+new URL(p,src).href+"'");
  const {createNationalMap:observed}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
  t.after(()=>{delete globalThis.__directoryReceipt; delete globalThis.__searchDirectory;});
  const parent={id:'owner',name:'正式楼名',kind:'facility',materialTypeId:'in.complex-amenities.mall-building.shopping-mall',
    regionCode:'13',coordinates:{x:100,y:100}};
  const rows=['a','b'].map(id=>({...parent,id,name:id,kind:'poi',areaName:'川崎幸福区',floorLabel:'二楼'}));
  const h=scene(t,[parent],{mapDirectChildren:async()=>({parent,members:rows})},{},observed);
  await h.paint('ultra',620);
  const all=node=>[node,...node.children.flatMap(all)];
  for(const [selected,owner,expected] of [[parent,parent,'title'],[rows[1],parent,'entity-b'],[null,parent,null],[rows[0],null,'entity-a'],[null,null,null]]){
    h.renderer.syncSelection(selected);
    await globalThis.__directoryReceipt(owner,rows);
    const nodes=all(h.sheet),title=nodes.find(n=>n.className==='lj-map-pick-title');
    assert.equal(nodes.filter(n=>n.className==='lj-map-pick-current').length,Number(!!expected));
    const current=nodes.filter(n=>n.attributes['aria-current']==='true').map(n=>n===title?'title':n.dataset.focusKey);
    assert.deepEqual(current,expected?[expected]:[]);
    assert.equal(nodes.find(n=>n.className==='lj-map-pick-title-count').textContent,owner?'·下辖2处':'·附近2处');
    assert.equal(nodes.some(n=>n.dataset.focusKey==='self'),!!owner && selected?.id!==owner.id);
    const hints=nodes.filter(n=>n.className==='lj-map-row-secondary').map(n=>n.textContent);
    assert.deepEqual(hints,owner?['二楼','二楼']:[]);
    assert.equal(nodes.filter(n=>n.className==='lj-place-chip').length,2);
    h.closeChooser();
  }
  globalThis.__searchDirectory(rows);
  assert.deepEqual(all(h.sheet).filter(n=>n.className==='lj-map-row-secondary').map(n=>n.textContent),['川崎幸福区','川崎幸福区']);
});

test('同址与楼的单层纸在真实矩形内复用纯地理，翻页不重绘，改高只换小画布，关闭释放',async t=>{
  const src=new URL('../src/national-map.js',import.meta.url);
  const code=(await readFile(src,'utf8')).replace('function render() {',`function render() {
    globalThis.__paperProbe={
      open:(parent,rows)=>parent?showCapitalFacilityList(parent,[400,120]):showCapitalPickList(rows,[400,120]),
      rerender:()=>renderCapitalPick(),canvas:()=>pickGeography,
      world:point=>world(point),close:hideCapitalPickList};`)
    .replace('function paintGeographicBase() {','$& globalThis.__paperPaints.push(geographyClip && [...geographyClip]);')
    .replace('function paintCapitalScene(mapData, points, view, visible, controls) {','$& globalThis.__paperLayouts++;')
    .replace(/from '(\.{1,2}\/[^']+)'/g,(_,p)=>"from '"+new URL(p,src).href+"'");
  const {createNationalMap:observed}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
  globalThis.__paperPaints=[];globalThis.__paperLayouts=0;
  t.after(()=>{delete globalThis.__paperPaints;delete globalThis.__paperLayouts;delete globalThis.__paperProbe;});
  const parent={id:'parent',name:'设施',kind:'facility',regionCode:'13',coordinates:{x:100,y:100}};
  const children=['a','b'].map(id=>({...parent,id,name:id,kind:'poi'}));
  let views=0,reads=0;
  const h=scene(t,[],{viewport:async()=>{views++;return {entities:[parent],anchors:[parent]};},
    mapDirectChildren:async()=>{reads++;return {parent,members:children};}},{},observed);
  await h.paint('ultra',620);const baselineViews=views,layouts=globalThis.__paperLayouts,probe=globalThis.__paperProbe;
  h.surface.sheetRect={left:80,top:20,width:210,height:100};
  assert.ok(!probe.canvas());
  for(const owner of [null,parent]){
    h.surface.sheetRect.height=100;globalThis.__paperPaints.length=0;
    await probe.open(owner,children);
    const underlay=probe.canvas(),initialReads=reads;
    assert.equal(underlay.className,'lj-map-pick-geography');
    assert.equal(underlay.width,210);assert.equal(underlay.height,100);
    assert.deepEqual(globalThis.__paperPaints,[[...probe.world([74,14]),...probe.world([296,126])]]);
    probe.rerender();assert.equal(globalThis.__paperPaints.length,1,'几何未动的分页及筛选复用背景');
    h.surface.sheetRect.height=70;probe.rerender();
    assert.equal(probe.canvas(),underlay);assert.equal(underlay.height,70);assert.equal(globalThis.__paperPaints.length,2);
    assert.equal(reads,initialReads);assert.equal(views,baselineViews);assert.equal(globalThis.__paperLayouts,layouts);
    probe.close();assert.ok(!probe.canvas());assert.equal(underlay.width*underlay.height,0);
  }
});

test('72倍同址标记的圆和角徽在无焦点平移后仍打开整组',async t=>{
  const rows=['甲铺','乙铺','丙铺'].map((name,i)=>({id:'p'+i,name,kind:'poi',type:'餐饮店',regionCode:'13',coordinates:{x:100,y:100}}));
  const h=scene(t,[],{viewport:async()=>({entities:rows,anchors:[]})});
  h.renderer.setPlaceMarks({favoriteIds:['p0']});await h.paint('ultra',72);
  h.click(400,120);assert.deepEqual(h.memberIds(),['p0','p1','p2']);h.chooseMember('p0');
  h.renderer.syncSelection(null);h.renderer.paintLayout({measure:true});
  h.gesture('pointerdown',230,130);h.gesture('pointermove',270,130);h.gesture('pointerup',270,130);
  await new Promise(done=>setImmediate(done));h.renderer.paintLayout({measure:true});
  const x=400+(100-h.renderer.getView().center[0])*72;
  assert.ok(Math.abs(x-440)<.01);
  for(const point of [[x,120],[x-7,113]]) {
    h.click(...point);assert.deepEqual(h.memberIds(),['p0','p1','p2']);
    h.chooseMember('p2');h.renderer.syncSelection(null);h.renderer.paintLayout({measure:true});
  }
});

test('窄窗同组只署两处真实路线端点，文字末尾和数牌均打开三家完整清单',async t=>{
  const rows=['甲收藏用于窄窗验收','乙地起点长名称','丙地终点长名称'].map((name,i)=>({id:'s'+i,name,kind:'poi',type:'餐饮店',regionCode:'13',coordinates:{x:100,y:100}}));
  const h=scene(t,[],{viewport:async()=>({entities:rows,anchors:[]})});
  h.surface.width=340;h.renderer.setPlaceMarks({favoriteIds:['s0']});h.renderer.setRoute(rows[1],rows[2]);h.renderer.syncSelection(rows[0]);
  const names=['起点 · '+rows[1].name,'终点 · '+rows[2].name];
  for(const name of names){
    await h.paint('ultra',72);
    const glyphs=h.drawn.filter(l=>l.text),parts=glyphs.map(l=>l.text).join(''),last=parts.indexOf(name)+name.length-1;
    assert.ok(parts.includes(name) && !parts.includes(rows[0].name),parts);const tail=glyphs[last];h.click(tail.x+3,tail.y-4);
    assert.deepEqual(h.memberIds(),['s0','s1','s2']);h.chooseMember('s0');
  }
  await h.paint('ultra',72);
  const number=h.drawn.find(row=>row.text==='3');
  h.click(number.x,number.y-2);assert.deepEqual(h.memberIds(),['s0','s1','s2']);h.chooseMember('s0');
});

test('选中或设为路线端点的地名会给旁边母楼留位，点母楼圆标和文字只命中母楼',async t=>{
  const base={kind:'facility',type:'购物中心',mapPriority:'facility',regionCode:'13'};
  const hands={...base,id:'hands',name:'ハンズ渋谷店',childCount:8,coordinates:{x:424.4689331781119,y:488.8858667862514}};
  const parco={...base,id:'parco',name:'涩谷PARCO',childCount:111,coordinates:{x:427.6633983592619,y:488.80641218171513}};
  const h=scene(t,[hands,parco]);h.renderer.setPlaceMarks({bodyIds:['hands','parco'],favoriteIds:['hands','parco']});
  for(const role of ['选中','起点','终点']) {
    h.renderer.syncSelection(role==='选中'?hands:null);
    h.renderer.setRoute(role==='起点'?hands:null,role==='终点'?hands:null);
    await h.paint('ultra',18,[hands.coordinates.x,hands.coordinates.y]);
    const glyphs=h.drawn.filter(r=>r.text), text=glyphs.map(r=>r.text).join('');
    const active=glyphs.find(r=>r.text.includes('店')),building=glyphs.find(r=>r.text.startsWith('涩'));
    assert.ok(text.includes(hands.name) && text.includes(parco.name),text);
    assert.ok(active && building,role+' '+h.drawn.flatMap(r=>r.text||[]).join(' '));
    assert.ok(active.x+10<447 || Math.abs(active.y-120)>11,role+' 活动标题还遮住东侧母楼');
    h.click(457.5,118.6);assert.equal(h.renderer.getView().selectedId,'parco');
    h.renderer.syncSelection(hands);h.renderer.paintLayout();
    h.click(building.x+8,building.y-5);assert.equal(h.renderer.getView().selectedId,'parco');
    h.renderer.syncSelection(hands);
    await h.paint('ultra',9.5,[hands.coordinates.x,hands.coordinates.y]);
    assert.ok(h.drawn.map(r=>r.text||'').join('').includes(parco.name),'9.5倍已画的两座带徽章母楼有间隙时仍能并存');
    h.click(430.35,119.25);assert.equal(h.renderer.getView().selectedId,'parco');
  }
});

test('具名馆内的店在155倍以前归楼，普通写字楼的独立简介店始终留在选材和排摸', async t=>{
  const spot=(id,name,x,kind,type,extra={})=>({id,name,kind,type,regionCode:'13',coordinates:{x,y:100},...extra});
  const venue=spot('hall','GINZA SIX',92,'facility','购物中心',{mapPriority:'facility',capitalFavoriteContainer:true,capitalContentContainer:true});
  const bookstore=spot('books','茑屋书店',95,'facility','书店',{mapPriority:'facility',hasSummary:true});
  const office=spot('ordinary','コンワビル',110,'facility','办公楼',{mapPriority:'facility'});
  const sushi=spot('sushi','新富鮨',106,'poi','板前寿司店',{hasSummary:true});
  const rows=[venue,bookstore,office,sushi], groups={hall:[bookstore],ordinary:[sushi]};
  const h=scene(t,[],{viewport:async()=>({entities:rows,anchors:[venue,bookstore,office],sourceLayers:{hall:2,books:3,ordinary:4,sushi:3},
    buildingKinds:{hall:'venue',ordinary:'ordinary'},tenantBuildings:{books:'venue',sushi:'ordinary'}}),
    requestFacilityGroup:async id=>({parent:rows.find(e=>e.id===id),members:groups[id] || []})});
  for (const zoom of [9.5,35]) for (const layer of ['map','detail','ultra']) {
    await h.paint(layer,zoom);
    const text=h.drawn.map(r=>r.text || '').join('');
    assert.ok(text.includes('GINZA SIX'),[layer,zoom,text].join(' / '));
    assert.ok(!text.includes('茑屋书店'));
    assert.equal(text.includes('新富鮨'),layer!=='map');
  }
});

test('有楼内稿的银座 Place 即使档案标为杂居楼，在155倍和620倍仍可从母楼清单逐一选中租户', async t=>{
  const parent={id:'04DJV',name:'银座 Place',kind:'facility',mapPriority:'facility',type:'杂居楼',capitalContentContainer:true,capitalNotableMemberCount:1,regionCode:'13',coordinates:{x:100,y:100}};
  const tenant={id:'04DJW',name:'NISSAN CROSSING',kind:'poi',type:'展厅',regionCode:'13',coordinates:{x:102,y:100}};
  const h=scene(t,[],{viewport:async()=>({entities:[parent],anchors:[parent],buildingKinds:{'04DJV':'venue'},sourceLayers:{'04DJV':2}}),
    requestFacilityGroup:async()=>({parent,members:[tenant,{...tenant,id:'tenant2',name:'楼内第二店'}]})});
  for (const zoom of [155,620]) {
    h.renderer.syncSelection(null);
    await h.paint('detail',zoom);
    assert.ok(h.drawn.map(r=>r.text || '').join('').includes(parent.name),'母楼名称 '+zoom);
    h.click(400,120);
    await new Promise(resolve=>setTimeout(resolve,0));
    h.renderer.paintLayout({measure:true});
    assert.equal(h.renderer.getView().selectedId,parent.id);
    assert.ok(!h.drawn.some(row=>row.text?.includes('楼内共')));
    assert.deepEqual(h.memberIds().sort(),['04DJW','tenant2']);
    const target=zoom===155?'04DJW':'tenant2';h.chooseMember(target);
    assert.equal(h.renderer.getView().selectedId,target);
  }
});

test('普通办公楼在45倍由视口摘要保留店名和图标，155倍排摸再读取楼内名册', async t=>{
  const coords={x:100,y:100}, shop={id:'04GAI',name:'新富鮨',kind:'poi',type:'板前寿司店',regionCode:'13',coordinates:coords,hasSummary:true};
  const office={...shop,id:'04GAB',name:'コンワビル',kind:'facility',type:'办公楼',mapPriority:'facility',coordinates:{x:102,y:100},hasSummary:false};
  const {hasSummary,...lightShop}=shop;
  const member={...lightShop,id:'other',name:'另家店'};
  let groupReads=0;
  const h=scene(t,[],{viewport:async()=>({entities:[shop,office],anchors:[office],sourceLayers:{'04GAI':3,'04GAB':4},
    buildingKinds:{'04GAB':'ordinary'},tenantBuildings:{'04GAI':'ordinary'}}),
    requestFacilityGroup:async()=>{groupReads++;return {parent:office,members:[lightShop,member]};}});
  for (const mode of ['detail','ultra']) {
    await h.paint(mode,45);
    assert.equal(h.renderer.getView().selectedId,null);
    assert.ok(h.drawn.map(r=>r.text || '').join('').includes(shop.name),'店名 '+mode);
    assert.ok(h.drawn.some(r=>r.x===400 && r.y===120 && r.radius>=8),'独立图标 '+mode);
  }
  assert.equal(groupReads,0);
  await h.paint('ultra',155);
  assert.ok(groupReads>0);
});

test('同一视野任意换档，已出地名保留相同坐标，四档额外资料不能重排三档', async t => {
  const poi = (id, name, x, extra={}) => ({id,name,type:'餐厅',kind:'poi',regionCode:'13',coordinates:{x,y:100},...extra});
  const station = poi('transit','东京站',62,{type:'车站',kind:'station',mapRole:'station',railLineCount:12});
  const museum = poi('stage','近代美术馆',81,{kind:'facility',type:'美术馆',materialTypeId:'in.culture-leisure.museum-gallery.art-museum',mapPriority:'landmark',anchorRole:'landmark'});
  const restaurant = poi('featured','有特色的小店',101,{shortIntro:'街角的老店'});
  const shop = poi('everyday','街角面包店',123);
  const extra = poi('new-museum','街头展厅',101.1,{type:'美术馆',classificationId:'in.culture-leisure.museum-gallery.art-museum'});
  const rows = {schem:[station],map:[station,museum],detail:[station,museum,restaurant],ultra:[extra,shop,restaurant,station,museum]};
  const sourceLayers = {transit:1,stage:2,featured:3,everyday:4,'new-museum':4};
  const fixture = scene(t,[],{viewport:async(_code,_bounds,{mode})=>({entities:rows[mode],anchors:rows[mode].filter(row=>row===museum),sourceLayers})});
  const names = new Set(Object.values(rows).flat().map(row=>row.name));
  const snapshots = new Map();
  for (const mode of ['ultra','schem','detail','map','ultra','detail']) {
    await fixture.paint(mode,6.5);
    const glyphs = fixture.drawn.filter(row=>row.text);
    const labels = new Map();
    for (const name of names) {
      const start = glyphs.findIndex((row,index) => row.text === name[0] && glyphs.slice(index,index+name.length).map(glyph=>glyph.text).join('') === name);
      if (start >= 0) labels.set(name,[glyphs[start].x,glyphs[start].y]);
    }
    if (snapshots.has(mode)) assert.deepEqual(labels,snapshots.get(mode));
    snapshots.set(mode,labels);
  }
  const streetModes = ['map','detail','ultra'];
  for (const [index,mode] of streetModes.entries()) {
    assert.ok(snapshots.get(mode).has(station.name),mode+' 保留街区车站字形');
    assert.ok(snapshots.get(mode).has([museum,restaurant,shop][index].name),mode+' '+[...snapshots.get(mode).keys()]);
    if (!index) continue;
    for (const [name,position] of snapshots.get(streetModes[index-1])) assert.deepEqual(snapshots.get(mode).get(name),position);
  }
});

test('中景地标与换乘站同坐标时保留完整站名，未获位置的地标彻底退场', async t => {
  const point = {regionCode:'13',coordinates:{x:100,y:100}};
  const station = {...point,id:'station',name:'换乘总站',kind:'station',type:'车站',mapRole:'station',railLineCount:11};
  const tower = {...point,id:'051X1',name:'东京铁塔',kind:'facility',type:'观景塔',materialTypeId:'ex.streets-bridges.deck-tunnel-landmark.outdoor-tower-monument',mapPriority:'landmark',anchorRole:'landmark'};
  const fixture = scene(t,[station,tower]);
  for (const mode of ['map','detail','ultra','map']) {
    await fixture.paint(mode,6.5);
    const text = fixture.drawn.map(row=>row.text||'').join('');
    assert.ok(text.includes(station.name),mode);
    assert.ok(!text.includes(tower.name),mode);
    assert.ok(!fixture.drawn.some(row=>row.x===400 && row.y===120 && (row.radius===1.4 || row.radius===2.75)),mode);
  }
});

test('实物地点使用自身EX叶的日夜图标色，室内文化体育仍走本类', () => {
  const examples = [
    ['09N23','立石吞兵卫横丁','ex.nightlife-alley.yokocho-guard.micro-yokocho','#9e354a','#f3a6cc'],
    ['05YHN','合羽桥道具街','ex.commercial-street.specialty-ethnic.wholesale-book-street','#9a4e1c','#f8cc65'],
    ['064DS','上野恩赐公园','ex.parks-gardens.urban-forest-park.metro-forest-park','#35684c','#8ed9b2'],
    ['0ANEE','东京体育场','in.culture-leisure.sports-onsen.soccer-stadium','#1e6fa8','#70b8f0'],
  ];
  for (const [id,name,classificationId,day,night] of examples) {
    for (const [theme,color] of [['day',day],['night',night]]) {
      const strokes = [];
      const ctx = new Proxy({stroke(){strokes.push(this.strokeStyle);}}, {get:(target,key)=>key in target ? target[key] : ()=>{}});
      const canvas = {ownerDocument:{defaultView:{devicePixelRatio:1}},style:{},getContext:()=>ctx};
      paintEntityCircleIcon(canvas,{id,name,classificationId,materialTypeId:classificationId},theme);
      assert.equal(strokes[0],color,name+' '+theme);
    }
  }
});

test('低倍国家地标可覆盖次站轻环，贴近控件时只换文字方向', async t => {
  const point = {regionCode:'13',coordinates:{x:100,y:100}};
  const station = {...point,id:'secondary',name:'支线换乘站',kind:'station',type:'车站',mapRole:'station',railLineCount:3};
  const tower = {...point,id:'051X1',name:'东京铁塔',kind:'facility',type:'观景塔',materialTypeId:'ex.streets-bridges.deck-tunnel-landmark.outdoor-tower-monument',mapPriority:'landmark',anchorRole:'landmark'};
  const button = {left:410,right:485,top:102,bottom:138};
  const fixture = scene(t,[station,tower],{},{getPickObstacles:()=>[button]});
  fixture.renderer.setPlaceMarks({proseIds:[tower.id],bodyIds:[tower.id]});
  const towerCircle=()=>fixture.drawn.some(row=>row.radius===11 && row.x===400 && row.y===120);
  for (const mode of ['map','detail','ultra']) {
    button.left=411;
    await fixture.paint(mode,1.2);
    assert.ok(!towerCircle() && !fixture.drawn.some(row=>row.text==='东'),mode+' 圆外侧描边进入按钮时退场');
    button.left=412;
    await fixture.paint(mode,1.2);
    assert.ok(towerCircle(),mode+' 应保留原坐标的完整圆标');
    const glyph = fixture.drawn.find(row=>row.text==='东');
    assert.ok(glyph && glyph.x<400,mode+' 地名应避开右侧实物控件');
  }
  const newcomer=scene(t,[station,tower]);
  await newcomer.paint('detail',1.2);
  assert.ok(!newcomer.drawn.some(row=>row.radius===10 || row.text==='东'),'无稿且上一帧未出场的地标不能覆盖同坐标微点');
  assert.ok(newcomer.drawn.some(row=>row.radius===1.4 && row.x===400 && row.y===120));
  newcomer.click(400,120);assert.deepEqual(newcomer.selected,[station.id]);
  const trunk={...station,id:'trunk',name:'神田站',railLineCount:5};
  const protectedStation=scene(t,[trunk,tower]);
  protectedStation.renderer.setPlaceMarks({proseIds:[tower.id],bodyIds:[tower.id]});
  await protectedStation.paint('detail',1.2);
  assert.ok(!protectedStation.drawn.some(row=>row.radius===11 || row.text==='东'),'低倍的五线主干仍占真实站点');
  assert.ok(protectedStation.drawn.some(row=>row.radius===1.4 && row.x===400 && row.y===120));
  protectedStation.click(400,120);assert.deepEqual(protectedStation.selected,[trunk.id]);
});

test('千代田区的行政名称给皇居正圆让位，两者都能辨认', async t => {
  const palace = {id:'047Y7',name:'皇居',kind:'facility',regionCode:'13',materialTypeId:'ex.historic-sando.castle-heritage.palace-villa-heritage',mapPriority:'landmark',coordinates:{x:100,y:100}};
  const district = {id:'capital-admin-13101',n:'千代田区',x:100,y:100,span:200};
  const fixture = scene(t,[palace],{
    loadRegion:async()=>({map:{bounds:[0,0,900,600],capitalRailVersion:1,land:[],labels:[district],railways:[]}}),
  });
  for (const mode of ['map','detail','ultra']) {
    await fixture.paint(mode,1.2);
    assert.ok(fixture.drawn.some(row=>row.radius===10 && row.x===400 && row.y===120),mode);
    assert.ok(fixture.drawn.some(row=>row.text==='皇'),mode);
    const admin = fixture.drawn.find(row=>row.text==='千');
    assert.ok(admin && (admin.x>=412 || admin.x<=348 || Math.abs(admin.y-120)>12),mode);
  }
});

test('同一街口的两家一句话名店从18倍放大到35、45、72倍均保留', async t => {
  const places = [['A','甲店',99.6],['B','乙店',102]].map(([id,name,x]) => ({
    id,name,kind:'poi',regionCode:'13',type:'餐厅',coordinates:{x,y:100},hasSummary:true,
  }));
  const {paint,drawn} = scene(t,places);
  for (const scale of [18,34.99,35,45,72]) {
    await paint('detail',scale);
    const names = drawn.map(item => item.text || '').join('');
    for (const {name} of places) assert.ok(names.includes(name),scale+'倍应保留'+name);
  }
});

test('地名只靠近画布或控件边缘时保留完整圆和字',async t=>{
  const park={id:'edge-park',name:'公园',kind:'facility',type:'公园',regionCode:'13',mapPriority:'facility',coordinates:{x:100,y:124.6}};
  const h=scene(t,[park],{},{getPickObstacles:()=>[{left:432.5,right:490,top:218,bottom:239}]});
  h.renderer.setPlaceMarks({bodyIds:[park.id]});
  await h.paint('map',4.5);
  assert.ok(!h.drawn.some(row=>row.radius===9 || row.text==='公'),'230.7处的圆描边越过240高的画布');
  await h.paint('map',4.5,[100,100+1/4.5]);
  assert.ok(h.drawn.map(row=>row.text||'').join('').includes(park.name));
  assert.ok(h.drawn.some(row=>row.x===400 && Math.abs(row.y-229.7)<.01 && row.radius===9));
});

test('四条边越界的地点退场，按钮下的地点把本格机会交给下一个可见地点',async t=>{
  const park=(id,name,x,y)=>({id,name,kind:'facility',regionCode:'13',materialTypeId:'ex.parks-gardens.urban-forest-park.metro-forest-park',coordinates:{x,y}});
  const edges=[['左',4,100],['右',796,100],['上',300,4],['下',300,236]];
  const edgePlaces=edges.map(([name,x,y])=>park(name,name+'侧',100+(x-400)/2.5,100+(y-120)/2.5));
  const h=scene(t,edgePlaces);await h.paint('map',2.5);
  const names=h.drawn.map(p=>p.text||'').join('');
  for (const [name,x,y] of edges) {
    assert.ok(!names.includes(name+'侧'),name+'侧不能悬空显示名称');
    assert.ok(!h.drawn.some(p=>Math.abs(p.x-x)<.01 && Math.abs(p.y-y)<.01 && p.radius>2.75),name+'侧不能显示半圆');
  }
  const core=park('a','甲园',65,70),visible=park('b','乙园',100,70),next=park('c','丙园',120,103);
  const extra={id:'shop',name:'丁茶屋',kind:'poi',type:'餐厅',regionCode:'13',coordinates:{x:93,y:112},hasSummary:true};
  const covered=scene(t,[core,visible,next,extra],{},{getPickObstacles:()=>[{left:307,right:312,top:39,bottom:52}]});
  await covered.paint('map',2.5);
  const shown=covered.drawn.map(p=>p.text||'').join('');
  assert.ok(!shown.includes('甲园'));assert.ok(shown.includes('乙园') && shown.includes('丙园'),shown);
  assert.ok(!covered.drawn.some(p=>p.x===312.5 && p.y===45 && p.radius>2.75));

  covered.gesture('pointerdown',220,120);covered.gesture('pointermove',260,120);covered.gesture('pointerup',260,120);
  await new Promise(resolve=>setImmediate(resolve));
  covered.drawn.length=0;covered.renderer.paintLayout();
  const panned=covered.drawn.map(p=>p.text||'').join('');
  assert.ok(panned.includes('甲园') && panned.includes('乙园'),'工具条移开后按当前视野稳定排序：'+panned);
  assert.ok(!panned.includes('丙园'),'子格仍遵守两个舞台地点的配额');
  await covered.renderer.setMode('detail');
  covered.drawn.length=0;covered.renderer.paintLayout();
  const deeper=covered.drawn.map(p=>p.text||'').join('');
  assert.ok(deeper.includes('甲园') && deeper.includes('乙园') && deeper.includes('丁茶屋'),'拖停在同一中心，进入选材应保留舞台的圆和名并新增特色店');
  const direct=scene(t,[core,visible,next],{},{getPickObstacles:()=>[{left:307,right:312,top:39,bottom:52}]});
  await direct.paint('map',2.5,covered.renderer.getView().center);
  const independent=direct.drawn.map(p=>p.text||'').join('');
  assert.equal(independent,panned,'独立定位与拖入同一视野的绘制结果一致');
  assert.ok(independent.includes('甲园') && independent.includes('乙园') && !independent.includes('丙园'),'独立定位按原始数据顺序分配名额');
});

test('次站保留站环，在已画地标之后找字位；地标文字可用外缘间隙但不能覆盖站环本体',async t=>{
  const place={id:'garden',name:'稿庭园',kind:'facility',mapPriority:'landmark',typeId:'ex.parks-gardens.urban-forest-park.metro-forest-park',coordinates:{x:100,y:100}};
  const station={id:'minor',name:'次级换乘站',kind:'station',mapRole:'station',municipalGateway:true,railLineCount:2,coordinates:{x:92,y:100}};
  const hub={...station,id:'hub',name:'主干换乘站',railLineCount:5,coordinates:{x:150,y:100}};
  const fixture=scene(t,[station,hub,place]);
  fixture.renderer.setPlaceMarks({proseIds:[place.id],bodyIds:[place.id]});
  const glyph=ch=>fixture.drawn.find(r=>r.text===ch);
  for(const mode of ['map','detail','ultra']) {
    await fixture.paint(mode,4);
    assert.ok(glyph('稿'),mode+' 次站的首选字位原本压在地标圆心上');
    assert.ok(glyph('主') && glyph('次'),mode+' 两个站名均有空位');
    assert.ok(fixture.drawn.some(r=>r.x===368 && r.y===120 && r.radius===3),mode+' 次站有真实站环');
  }
  station.coordinates={x:108.75,y:103.125};
  await fixture.paint('map',4);
  assert.ok(glyph('稿').x>400,'环的实体未及文字底边，地标可以用原本预留的间隙');
  station.coordinates={x:108.75,y:102.875};
  await fixture.paint('map',4);
  assert.ok(glyph('稿').x<400,'地标文字换到左侧避开站环的实体');
  const tight=scene(t,[station,place],{}, {getPickObstacles:()=>[
    {left:0,top:0,right:800,bottom:108},{left:0,top:137,right:800,bottom:240},
    {left:0,top:0,right:387,bottom:240},{left:448,top:0,right:800,bottom:240},
  ]});
  station.coordinates={x:108.75,y:103.125};
  tight.renderer.setPlaceMarks({proseIds:[place.id],bodyIds:[place.id]});
  await tight.paint('detail',4);
  assert.ok(!tight.drawn.some(r=>r.text==='次'),'无字位的次站仍显示实体小环');
  assert.ok(tight.drawn.some(r=>r.x===435 && r.y===132.5 && r.radius===3));
});

test('缩进保留同分旧地标且仍需画出图名，同镜切档继承；大跳、筛选和未完成画面不抢位',async t=>{
  const park=(id,name,x)=>({id,name,kind:'facility',mapPriority:'landmark',typeId:'ex.parks-gardens.urban-forest-park.metro-forest-park',coordinates:{x,y:100}});
  const old=park('z','旧园',100), fresh=park('a','新园',100), rows=[old,fresh];
  let controls=[];
  const fixture=scene(t,[],{viewport:async(_code,_box,{scale})=>{
    const choices=scale<=.85?[old]:rows;
    return {entities:choices,anchors:choices};
  }},{getPickObstacles:()=>controls});
  fixture.renderer.setPlaceMarks({proseIds:rows.map(r=>r.id),bodyIds:rows.map(r=>r.id)});
  const names=()=>fixture.drawn.map(r=>r.text||'').join('');
  await fixture.paint('detail',.85);assert.ok(names().includes('旧园'));
  await fixture.paint('detail',1.6);assert.ok(names().includes('旧园') && !names().includes('新园'));
  for(const mode of ['map','ultra','detail']){
    await fixture.paint(mode,1.6);assert.ok(names().includes('旧园'),mode+' 应复现同一镜头的地标顺序');
  }
  await fixture.paint('detail',9.5);assert.ok(names().includes('新园'),'大于四倍的跳转重新选点');
  await fixture.paint('detail',.85);assert.ok(names().includes('旧园'));
  fixture.renderer.setReadingFilter(true);
  await fixture.paint('detail',1.6);assert.ok(names().includes('新园'),'更换筛选后重新排布');
  controls=[{left:389,top:107,right:411,bottom:132}];
  await fixture.paint('detail',2.9);assert.ok(!names().includes('新园') && !names().includes('旧园'),'面板下不保位');
  controls=[];
  const ghost=park('zz','过渡园',700), replacement=park('aa','到达园',700);
  const both=[ghost,replacement], hold=Promise.withResolvers();
  const interim=scene(t,[],{viewport:async(_code,_box,{scale})=>{
    if(scale===1.6)return hold.promise;
    const sites=scale===.85?[old,ghost]:both;
    return {entities:sites,anchors:sites};
  }});
  interim.renderer.setPlaceMarks({bodyIds:[old.id,...both.map(r=>r.id)],proseIds:[old.id,...both.map(r=>r.id)]});
  await interim.paint('detail',.85);
  assert.ok(!interim.drawn.some(r=>r.text==='过'));
  const obsolete=interim.renderer.setView({regionCode:'metro',mode:'detail',scale:1.6,center:[700,100]});
  await new Promise(resolve=>setImmediate(resolve));
  interim.drawn.length=0;interim.renderer.paintLayout();
  assert.ok(interim.drawn.some(r=>r.text==='过'),'读取未完时，此临时帧确实画到了旧清单里的点');
  await interim.paint('detail',2.9,[700,100]);
  assert.ok(interim.drawn.some(r=>r.text==='到') && !interim.drawn.some(r=>r.text==='过'),'过渡帧的名称不能当成保位依据');
  hold.resolve({entities:both,anchors:both});await obsolete;
});

test('六像素控件夹缝或出界的徽章容不下时退场，空间恢复后圆标与名称在原址可点击',async t=>{
  const park={id:'retained-slit',name:'夹缝庭园',kind:'facility',typeId:'ex.parks-gardens.urban-forest-park.metro-forest-park',regionCode:'13',coordinates:{x:100,y:100}};
  let obstacles=[];
  const fixture=scene(t,[park],{}, {getPickObstacles:()=>obstacles});
  fixture.renderer.setPlaceMarks({proseIds:[park.id],bodyIds:[park.id]});
  const icon=()=>fixture.drawn.find(row=>row.radius===9);
  const label=()=>fixture.drawn.find(row=>row.text==='夹');
  await fixture.paint('detail',.85);
  assert.ok(label() && icon().x===400 && icon().y===120);
  obstacles=[{left:220,right:580,top:45,bottom:117},{left:220,right:580,top:123,bottom:195}];
  await fixture.paint('detail',1.6);
  assert.ok(!icon() && !label(),'屏内圆心附近的六像素缝隙不足以画出图标');
  fixture.click(400,120);assert.ok(!fixture.selected.includes(park.id),'退场的圆标不保留原点点击区');
  obstacles=[];
  await fixture.paint('detail',2.9);
  assert.ok(label() && icon().x===400 && icon().y===120);
  const ink=label();
  fixture.click(400,120);assert.equal(fixture.selected.at(-1),park.id);
  fixture.renderer.syncSelection(null);fixture.selected.length=0;
  fixture.click(ink.x+2,ink.y-3);assert.equal(fixture.selected.at(-1),park.id);
  fixture.renderer.syncSelection(null);
  // At x=10 the nine-pixel circle itself fits, but the writing badge on its upper left extends outside.
  await fixture.paint('detail',4,[197.5,100]);
  assert.ok(!icon() && !label(),'书签出界时圆标与名称一起退场');
});

test('连续缩进和换档的每个实际绘圆和对应拾取圆心均等于正向投影坐标',async t=>{
  const source=new URL('../src/national-map.js',import.meta.url);
  let code=await readFile(source,'utf8');
  const paint='drawCircleIcon(ctx,icon.entity,icon.x,icon.y,icon.radius,pal,color,typeIndex);';
  const finish='paintedView = { center: [...center], scale };';
  assert.ok(code.includes(paint) && code.includes(finish));
  code=code.replace(paint,paint+' globalThis.__r47Centers.draw.push([icon.entity.id,icon.x,icon.y]);')
    .replace(finish,finish+' globalThis.__r47Centers.picks=capitalMarkers.filter(m=>m.named && m.quotaLayer).map(m=>[m.entity.id,m.x,m.y]);')
    .replace(/from '(\.{1,2}\/[^']+)'/g,(_,p)=>"from '"+new URL(p,source).href+"'");
  const {createNationalMap:observed}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
  const previous=globalThis.__r47Centers, events=globalThis.__r47Centers={draw:[],picks:[]};
  t.after(()=>{if(previous===undefined)delete globalThis.__r47Centers;else globalThis.__r47Centers=previous;});
  const make=(id,x,y)=>({id,name:id,kind:'facility',mapPriority:'landmark',typeId:'ex.parks-gardens.urban-forest-park.metro-forest-park',coordinates:{x,y}});
  const rows=[make('北园',77,90),make('中园',101,99),make('南园',125,110),make('紧邻公园',102,98),make('西园',54,94)];
  const places=new Map(rows.map(r=>[r.id,r]));
  let controls=[];
  const fixture=scene(t,rows,{}, {getPickObstacles:()=>controls},observed);
  fixture.renderer.setPlaceMarks({bodyIds:[...places.keys()],proseIds:[...places.keys()]});
  for(const scale of [.45,.85,1.6,2.9,4,5.2,9.5]){
    controls=scale===4 ? [{left:381,right:425,top:96,bottom:113},{left:381,right:425,top:119,bottom:135}] : [];
    for(const mode of ['map','detail','ultra']){
      events.draw.length=0;
      await fixture.paint(mode,scale);
      assert.ok(events.picks.length && events.draw.length,mode+' / '+scale);
      for(const [id,x,y] of [...events.draw,...events.picks]){
        const p=places.get(id).coordinates;
        assert.ok(Math.hypot(x-(400+(p.x-100)*scale),y-(120+(p.y-100)*scale))<1e-8,id+' / '+mode+' / '+scale);
      }
      assert.deepEqual(new Set(events.picks.map(p=>p[0])),new Set(events.draw.map(p=>p[0])));
    }
  }
});

test('低倍无名次站为第三级递补的舞台地标与有稿选材点同时让出圆标和文字',async t=>{
  const park=(id,name,x)=>({id,name,kind:'facility',mapPriority:'landmark',regionCode:'13',typeId:'ex.parks-gardens.urban-forest-park.metro-forest-park',coordinates:{x,y:100}});
  const target=park('z','河滨庭园',100);
  const reserved=[park('a','西园',10),park('b','中园',48)];
  const station=(id,x)=>({id,name:'支线站',kind:'station',mapRole:'station',type:'车站',railLineCount:3,coordinates:{x,y:100}});
  const stations=[station('near-symbol',100),station('near-name',117)];
  // 原位圆标完整，只有右侧能容纳名称，且右侧字位正覆盖第二个无名次站。
  const controls=[{left:335,right:387,top:106,bottom:134},{left:381,right:470,top:75,bottom:108},{left:381,right:470,top:132,bottom:165}];
  const rows=[...reserved,target,...stations];
  let available=[...reserved,target];
  const h=scene(t,[],{viewport:async()=>({entities:available,anchors:available})},{getPickObstacles:()=>controls});
  h.renderer.setPlaceMarks({proseIds:reserved.map(o=>o.id),bodyIds:reserved.map(o=>o.id)});
  const name=()=>h.drawn.find(r=>r.text==='河');
  await h.paint('map',1.55);assert.ok(!name(),'同格的两个有稿地点先取完舞台配额');
  await h.paint('detail',1.55);
  assert.ok(name(),'上一稳定帧中，无稿庭园确实已在第三级递补绘制');
  available=rows;
  await h.paint('detail',1.6);
  assert.ok(name()?.x>400,'舞台地标第三级递补时仍使用圆标右侧的唯一字位');
  assert.ok(h.drawn.some(r=>r.radius===10 && r.x===400 && r.y===120));
  const shop={...target,id:'written-shop',name:'桔子餐厅',mapPriority:'ordinary',kind:'poi',typeId:'in.food-dining.nightlife-bar.cocktail-bar'};
  const list=[shop,...stations];
  const written=scene(t,list,{viewport:async()=>({entities:list,anchors:list,sourceLayers:{[shop.id]:3}})},{getPickObstacles:()=>controls});
  written.renderer.setPlaceMarks({proseIds:[shop.id],bodyIds:[shop.id]});
  await written.paint('detail',1.6);
  assert.ok(written.drawn.some(r=>r.text==='桔' && r.x>400),'有稿第三级点同样让次站为圆和字腾出空间');
  assert.ok(written.drawn.some(r=>r.radius===7 && r.x===400 && r.y===120));
});

test('高倍地标与无名站微点按实绘分开，直接打开或逐档放大都能点中真正显示的地点',async t=>{
  const place={id:'049WT',name:'银座伊东屋本店',kind:'facility',regionCode:'13',typeId:'in.shopping-retail.department-store.specialty-store',coordinates:{x:100,y:100}};
  const station=(dx,dy,extra={})=>({id:'049UL',name:'银座一丁目站',kind:'station',mapRole:'station',type:'车站',railLineCount:1,coordinates:{x:100+dx/5.2,y:100+dy/5.2},...extra});
  const circle=(h,x,y,r)=>h.drawn.some(d=>d.radius===r && Math.hypot(d.x-x,d.y-y)<.01);
  const hasPlace=h=>circle(h,400,120,9) && h.drawn.some(d=>d.text==='伊');
  const make=(s,extra={},controls=[])=>{
    const h=scene(t,[s,place],{},{getPickObstacles:()=>controls});
    h.renderer.setPlaceMarks({proseIds:[place.id],bodyIds:[place.id],...extra});
    return h;
  };
  const openGap=make(station(.66,-14.48));
  await openGap.paint('detail',5.2);
  assert.ok(circle(openGap,400.66,105.52,1.4) && hasPlace(openGap),'微点在徽章和圆之间的空白，两个对象都应画出');
  openGap.click(400.66,105.52);assert.deepEqual(openGap.selected,['049UL']);
  for (const [dx,dy,coexists] of [[-13,-13,true],[-10,-10.4,false]]) {
    const h=make(station(dx,dy));
    await h.paint('detail',5.2);
    assert.ok(hasPlace(h),'接近书签时地标保持原位');
    assert.equal(circle(h,400+dx,120+dy,1.4),coexists,'书签外接框的空角可容纳微点，墨迹实交时才遮点');
    h.click(400+dx,120+dy);assert.deepEqual(h.selected,[coexists?'049UL':place.id]);
  }
  for (const mode of ['map','detail','ultra']) for (const scales of [[5.2],[1.6,2.9,4,5.2]]) {
    const s=station(3.45,1.58), h=make(s);
    for (const scale of scales) await h.paint(mode,scale);
    assert.ok(hasPlace(h) && !circle(h,403.45,121.58,1.4),mode+' 真正重合时只绘地标 '+scales);
    h.click(403.45,121.58);assert.deepEqual(h.selected,[place.id],mode+' 微点所在处只能点中地标');
    assert.deepEqual(h.memberIds(),[]);
  }
  const s=station(3.45,1.58);
  const controls=[{left:0,right:381,top:0,bottom:240},{left:413,right:800,top:0,bottom:240},
    {left:381,right:413,top:0,bottom:104},{left:381,right:413,top:132,bottom:240}];
  const blocked=make(s,{},controls);
  await blocked.paint('detail',5.2);
  assert.ok(!hasPlace(blocked) && circle(blocked,403.45,121.58,1.4),'地点文字放不下时，微点仍真实绘制');
  blocked.click(403.45,121.58);assert.deepEqual(blocked.selected,[s.id]);
  for(const [reason,properties,marks,mode] of [
    ['五线主干',{railLineCount:5},{},'detail'],
    ['自带站名的门户',{municipalGateway:true},{},'detail'],
    ['有完整站环的两线站',{railLineCount:2},{},'detail'],
    ['收藏车站',{},{favoriteIds:[s.id]},'detail'],
    ['有稿车站',{},{bodyIds:[place.id,s.id],proseIds:[place.id,s.id]},'detail'],
  ]) {
    const h=make(station(3.45,1.58,properties),marks);
    await h.paint(mode,5.2);
    assert.ok(!hasPlace(h),reason+'的原位不能被地标盖住');
    assert.ok(h.drawn.some(d=>d.radius && Math.hypot(d.x-403.45,d.y-121.58)<.01),reason+'保留真实站点');
    h.click(403.45,121.58);assert.deepEqual(h.selected,[s.id],reason+'仍能点中车站');
  }
  const railway=make(s);
  await railway.paint('schem',5.2);
  assert.ok(!railway.drawn.some(d=>d.radius && Math.hypot(d.x-403.45,d.y-121.58)<.01));
  railway.click(403.45,121.58);
  assert.deepEqual(railway.selected,[],'隐藏小站没有幽灵热区');
  railway.renderer.setRoute(s,place);
  await railway.paint('schem',5.2);
  railway.click(403.45,121.58);
  assert.deepEqual(railway.selected,[s.id],'作为行程端点点亮的小站可点击');
});


test('正文徽章占据地点左上侧时名称贴着徽章让开，完整圆标仍在地理投影',async t=>{
  const site={id:'06I0K',name:'teamLab Planets TOKYO DMM',mapPriority:'landmark',kind:'facility',typeId:'in.culture-art.museum-gallery.art-museum',coordinates:{x:100,y:100}};
  const controls=[{left:0,right:800,top:0,bottom:102},{left:0,right:800,top:135,bottom:240},{left:460,right:800,top:0,bottom:240}];
  const h=scene(t,[site],{},{getPickObstacles:()=>controls});
  h.renderer.setPlaceMarks({proseIds:[site.id],bodyIds:[site.id]});
  await h.paint('detail',5.2);
  assert.ok(h.drawn.some(r=>r.radius===11 && r.x===400 && r.y===120));
  const glyphs=h.drawn.filter(r=>r.text);
  assert.equal(glyphs.map(g=>g.text).join(''),site.name);
  const medalLeft=h.drawn.filter(r=>r.polygon).flatMap(r=>r.polygon).reduce((left,[x])=>Math.min(left,x),Infinity);
  assert.ok(Number.isFinite(medalLeft) && glyphs.at(-1).x+10<medalLeft,'长名称在左边，最右字母也要与徽章分开');
  controls.push({left:0,right:381,top:0,bottom:240});
  await h.paint('detail',5.2);
  assert.ok(!h.drawn.some(r=>r.radius===11 || r.text==='t'),'左方文字空间被真正封住时整组让位');
});

test('上帧第三级已画的设施在高分挤满子格后仍画在原址，同父格相撞的新设施让位并保持切档包含',async t=>{
  const museum=(id,name,x,y,rank=600)=>({id,name,kind:'facility',mapPriority:rank===620?'landmark':'facility',
    regionCode:'13',typeId:'in.culture-art.museum-gallery.art-museum',coordinates:{x,y}});
  const strong=[museum('alpha','甲馆',648,578,620),museum('beta','乙馆',691,620,620),
    museum('gamma','丙馆',744,628,620),museum('delta','丁馆',745,575,620)];
  const old=museum('museum','科学未来馆',644,637), fresh=museum('spa','温泉设施',647,643);
  let available=[strong[0],strong[1],old];
  const h=scene(t,[],{viewport:async()=>({entities:available,anchors:available})});
  h.renderer.setPlaceMarks({bodyIds:[...strong,old,fresh].map(e=>e.id)});
  const center=[686,613],words=()=>h.drawn.map(r=>r.text||'').join('');
  await h.paint('map',.85,center);assert.ok(!words().includes(old.name),'上一镜头的舞台二层已经满额');
  await h.paint('detail',.85,center);
  assert.ok(words().includes(old.name),'上一稳定帧真实具名');
  available=[...strong,old,fresh];
  await h.paint('detail',1.6,center);
  const expected=[400+(old.coordinates.x-center[0])*1.6,120+(old.coordinates.y-center[1])*1.6];
  for(const mode of ['detail','map','detail','ultra']) {
    await h.paint(mode,1.6,center);
    assert.ok(!words().includes(fresh.name),mode+'的新增同分相撞地点不可抢占旧地标');
    if(mode==='map')continue;
    assert.ok(words().includes(old.name),mode+'保持第三级的真实名称');
    assert.ok(strong.every(row=>words().includes(row.name)),mode+'保留小格内四个更高分地点');
    assert.ok(h.drawn.some(r=>r.radius===9 && Math.hypot(r.x-expected[0],r.y-expected[1])<.01),mode+'保留原位完整圆标');
  }
  h.click(...expected);assert.deepEqual(h.selected,[old.id]);
});
