import test from 'node:test';
import assert from 'node:assert/strict';
import {createNationalMap} from '../src/national-map.js';
import {capitalMapPalette} from '../src/map-palette.js';

test('日比谷缩放不变，独立子锚点出屏不把星或书签转给公园；放不下名字的普通会展馆在中景退场，近景同址场馆可点',async t=>{
  const frames=new Map(), records=[], pal=capitalMapPalette('day');let seq=0, width=800, textWidth=10, path=[];
  const oldRaf=globalThis.requestAnimationFrame,oldCancel=globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame=f=>{frames.set(++seq,f);return seq};globalThis.cancelAnimationFrame=id=>frames.delete(id);
  const ctx=new Proxy({globalAlpha:1,beginPath(){path=[]},moveTo(x,y){path.push([x,y])},lineTo(x,y){path.push([x,y])},arc(x,y,r){path.push([x,y,r])},
    measureText(s){return {width:s.length*textWidth}},fill(){records.push({op:'fill',path:[...path],color:this.fillStyle})},stroke(){records.push({op:'stroke',path:[...path],color:this.strokeStyle})},
    setTransform(scale, _b, _c, _d, x, y){records.push({op:'transform',scale,x,y})},
    fillText(s,x,y){records.push({op:'text',s,x,y})}}, {get:(o,k)=>k in o?o[k]:()=>{}});
  const pointer=new Map(), oldMedia=globalThis.matchMedia;let backdrop, sheet, choice;
  const fonts=new EventTarget(), body={dataset:{}};let controls=[];
  const element=tag=>({dataset:{},style:{},ownerDocument:{createElement:element,fonts,body},events:new Map(),setAttribute(){},appendChild(node){
    if(node.className==='lj-map-pick-backdrop')backdrop=node;
    if(node.className?.split(' ').includes('lj-map-pick-list'))sheet=node;
    if(node.className?.split(' ').includes('lj-map-pick-choice'))choice=node;
  },get offsetWidth(){return this.className?.includes('lj-map-pick-sheet')?420:316},get offsetHeight(){return Math.min(320,parseFloat(this.style.maxHeight)||320)},replaceChildren(){},remove(){this.removed=true},
    insertAdjacentHTML(){},querySelector(){return null},querySelectorAll(){return []},
    addEventListener(name,fn,options){this.events.set(name,fn);options?.signal?.addEventListener('abort',()=>this.removeEventListener(name,fn),{once:true});if(tag==='canvas')pointer.set(name,fn)},removeEventListener(name,fn){if(this.events.get(name)===fn)this.events.delete(name)},getContext:()=>ctx,getBoundingClientRect:()=>({width,height:240,left:0,top:0})});
  const place=(id,name,x,y,priority,extra={})=>({id,name,kind:'facility',type:'建筑',regionCode:'13',coordinates:{x,y},...priority&&{anchorRole:priority,mapPriority:priority,mapRole:'featured'},...extra});
  const park=place('03ZTW','日比谷公园',300,210,'landmark',{capitalFavoriteContainer:true,capitalContentContainer:true});
  const museum=place('03ZU0','千代田区立日比谷图书文化馆',305,221,'facility',{childCount:3});
  const peer=place('peer','另一成员',306,222);
  const tower=place('0406J','东京中城日比谷',334,205,'facility',{childCount:75,type:'商场与百货'});
  const forum=place('03X22','东京国际论坛',350,199,'facility',{childCount:30,type:'会展设施',materialTypeId:'in.living-work.office-mice.convention-expo'});
  const hall=place('same-point','同坐标展厅',350,199,'facility',{type:'会展设施',materialTypeId:'in.living-work.office-mice.convention-expo'});
  let includeOverlap=false;
  const catalog={loadRegion:async()=>({map:{bounds:[0,0,900,600],capitalRailVersion:1,land:[],labels:[],railways:[]}}),projection:()=>({}),landOverview:async()=>[],
    viewport:async(_,box)=>{const rows=[park,museum,tower,forum,...(includeOverlap?[hall]:[])].filter(e=>e.coordinates.y>=box[1]&&e.coordinates.y<=box[3]);return {entities:rows,anchors:rows,mapMemberCounts:{'0406J':76,'03X22':28},editedPriorities:{[museum.id]:museum,[park.id]:park},favoriteContainerIds:[park.id],contentContainerIds:[park.id]}},
    requestFacilityGroup:async id=>id===park.id?{parent:park,members:[{...museum,anchorRole:undefined,mapPriority:undefined,mapRole:undefined},peer]}:{parent:id===museum.id?museum:forum,members:[]}};
  let selectedId;const opened=[];
  let viewportHeight=240;
  const viewport={getBoundingClientRect:()=>({width,height:viewportHeight})};
  const renderer=createNationalMap(element(),{catalog,interactionViewport:viewport,getPickObstacles:()=>controls,onSelect:entity=>{selectedId=entity.id},onOpenDetail:async entity=>{opened.push(entity.id);return true}});
  async function paint(y){await renderer.setView({regionCode:'metro',mode:'detail',scale:10,center:[324,y]});records.length=0;const f=[...frames.values()];frames.clear();for(const cb of f)cb(0);}
  const at=(pos,x,y,dist)=>pos?.length&&Math.hypot(pos[0]-x,pos[1]-y)<dist;
  const badge=(x,y)=>records.filter(r=>r.op==='fill'&&(r.color===pal.favoriteFill||r.color===pal.bookFill)&&at(r.path[0],x,y,20));
  const names=()=>records.filter(r=>r.op==='text').map(r=>r.s).join('');
  try{
    renderer.setPlaceMarks({favoriteIds:[museum.id],bodyIds:[museum.id]});
    await paint(214);assert.equal(badge(160,80).length,0);assert.equal(badge(210,190).length,2);
    assert.ok(names().includes('东京中城日比谷·下辖76处'), names());
    await paint(207);assert.equal(badge(160,150).length,0);assert.equal(badge(210,260).length,0);
    assert.ok(names().includes('东京中城日比谷·下辖76处'), names());
    textWidth=1000;fonts.dispatchEvent(new Event('loadingdone'));await paint(207);
    assert.ok(!names().includes('东京国际论坛'));
    assert.ok(!records.some(r=>r.op==='fill'&&r.path.length===1&&r.path[0][2]>0&&at(r.path[0],660,40,.01)));
    assert.ok(!names().includes('75处'));
    globalThis.matchMedia=()=>({matches:true});
    const event={pointerId:1,pointerType:'touch',button:0,clientX:660,clientY:40};
    pointer.get('pointerdown')(event);pointer.get('pointerup')({...event,type:'pointerup'});
    assert.notEqual(selectedId,forum.id,'未绘制的普通场馆不产生点击热区');
    assert.equal(backdrop,undefined,'远景点选单座场馆不打开遮罩');
    includeOverlap=true;
    renderer.syncSelection(null);
    renderer.setPlaceMarks({favoriteIds:[museum.id],bodyIds:[museum.id,hall.id,forum.id],proseIds:[hall.id,forum.id]});
    await paint(207.1);
    pointer.get('pointerdown')(event);pointer.get('pointerup')({...event,type:'pointerup'});
    assert.equal(backdrop,undefined,'中景两个落败场馆都不产生点击热区');
    textWidth=10;fonts.dispatchEvent(new Event('loadingdone'));
    await renderer.setView({regionCode:'metro',mode:'detail',scale:72,center:[350,199]});
    renderer.paintLayout();
    const close={...event,clientX:400,clientY:120};
    pointer.get('pointerdown')(close);pointer.get('pointerup')({...close,type:'pointerup'});
    assert.ok(backdrop,'近景同坐标场馆无法按圆心区分时显示选择遮罩');
    backdrop.events.get('click')?.();assert.ok(!backdrop.removed,'本次打开地图圆圈的触摸不能随即关闭清单');
    backdrop.events.get('pointerdown')();backdrop.events.get('click')();assert.ok(backdrop.removed,'在遮罩上另按一次关闭');
    const tapChoice=(properties)=>{
      let stopped=false;
      const click={type:'click',clientX:400,clientY:120,detail:1,preventDefault(){},stopImmediatePropagation(){stopped=true},stopPropagation(){},...properties};
      sheet.events.get('click')?.(click);
      if(!stopped)choice.events.get('click')(click);
      return stopped;
    };
    await t.test('同址选择单拦截开单触摸的补发点击，保留后续触摸、鼠标和键盘',async()=>{
      for(const [inherited,deliberate] of [
        [{pointerType:'touch'}, {pointerType:'touch'}],
        [{sourceCapabilities:{firesTouchEvents:true}}, {pointerType:'mouse'}],
        [{clientX:400.4,clientY:119.8}, {detail:0}],
        [null, {detail:0}],
        [null, {pointerType:'touch'}],
        [null, {pointerType:'mouse'}],
      ]) {
        pointer.get('pointerdown')(close);pointer.get('pointerup')({...close,type:'pointerup'});
        const before=opened.length;
        if(inherited) {
          assert.equal(tapChoice(inherited),true,'弹出清单的原始触摸补发点击，不能替用户选择成员');
          assert.equal(opened.length,before);assert.ok(!sheet.removed);
        }
        if(deliberate.pointerType)sheet.events.get('pointerdown')?.(deliberate);
        assert.equal(tapChoice(deliberate),false,'另一次触摸、鼠标或键盘可直接选择成员');
        await Promise.resolve();assert.equal(opened.length,before+1);assert.ok(sheet.removed);
      }
    });
    await t.test('横版触屏上的整张清单和页脚避开右下地点卡',()=>{
      body.dataset.layout='desktop';
      const dock={left:520,right:800,top:135,bottom:240};controls=[dock];
      pointer.get('pointerdown')(close);pointer.get('pointerup')({...close,type:'pointerup'});
      assert.ok(sheet.className.includes('lj-map-pick-sheet') && !backdrop.removed);
      const x=parseFloat(sheet.style.left),y=parseFloat(sheet.style.top);
      assert.ok(x>=0 && x+sheet.offsetWidth<=width && y>=0 && y+sheet.offsetHeight<=viewportHeight);
      assert.ok(x+sheet.offsetWidth<=dock.left || y+sheet.offsetHeight<=dock.top);
      backdrop.events.get('pointerdown')();backdrop.events.get('click')();controls=[];
    });
    await t.test('同址圆心和地名末尾打开同一清单，宽窗在真实长名之外摆放',async()=>{
      width=1200; body.dataset.layout='desktop';
      await renderer.setView({regionCode:'metro',mode:'ultra',scale:155,center:[350,199]});
      renderer.syncSelection(forum); records.length=0;renderer.paintLayout({measure:true});
      const label=records.findLast(r=>r.op==='text' && r.s.startsWith('东'));assert.ok(label,names());
      const glyphs=records.filter(r=>r.op==='text' && r.y===label.y);
      const box={left:Math.min(...glyphs.map(r=>r.x))-4,right:Math.max(...glyphs.map(r=>r.x+r.s.length*textWidth))+4,top:label.y-15,bottom:label.y+4};
      const positions=[];
      for(const [x,y] of [[600,120],[box.right-6,label.y-3]]) {
        const press={...close,clientX:x,clientY:y};
        pointer.get('pointerdown')(press);pointer.get('pointerup')({...press,type:'pointerup'});
        assert.ok(!sheet.removed);
        const px=parseFloat(sheet.style.left),py=parseFloat(sheet.style.top);
        assert.ok(px+sheet.offsetWidth<=box.left || px>=box.right || py+sheet.offsetHeight<=box.top || py>=box.bottom);
        positions.push([px,py]);
        backdrop.events.get('pointerdown')();backdrop.events.get('click')();
      }
      assert.deepEqual(positions[0],positions[1]);
      width=800;renderer.paintLayout({measure:true});
    });
    const {scale,center}=renderer.getView();
    for (viewportHeight of [120,240]) {
      records.length=0;
      renderer.paintLayout({measure:true});
      assert.ok(records.some(r=>r.op==='transform' && r.scale===scale && r.y===viewportHeight/2-center[1]*scale),
        '换容器后，首张底图立即按目标可见高度投影');
      assert.equal(frames.size,0,'已经画完的尺寸变化不再留在下一帧队列里');
    }
    await t.test('触屏桌面母楼的异步清单保持捕获，原位连点下钻、另选和滚屏互不干扰',async()=>{
      globalThis.matchMedia=query=>({matches:query.includes('reduced-motion')});
      await renderer.setView({regionCode:'metro',mode:'detail',scale:155,center:[300,210]});
      async function openFacility() {
        records.length=0;renderer.paintLayout();
        assert.ok(names().includes(park.name),'母楼所属地名仍可见');
        assert.ok(!names().includes('楼内共'),'画布没有扇面入口');
        const down={...close,clientX:400,clientY:120};
        pointer.get('pointerdown')(down);pointer.get('pointerup')({...down,type:'pointerup'});
        assert.equal(sheet.dataset.kind,'facility');assert.equal(sheet.className,'lj-map-pick-list');
        const loading=sheet;
        await new Promise(resolve=>setTimeout(resolve,0));assert.equal(sheet,loading,'成员载入后仍使用同一列表根');
        return down;
      }
      for(const next of ['换位触摸','滚屏取消','超时单点','原位再触']) {
        const start=await openFacility(), originalTime=Date.now;
        const click={pointerType:'touch',clientX:start.clientX,clientY:start.clientY};
        let blocked=false;
        sheet.events.get('mousedown')({type:'mousedown',detail:1,...click,sourceCapabilities:{firesTouchEvents:true},preventDefault(){blocked=true},stopImmediatePropagation(){}});
        assert.ok(blocked,'换行或原生筛选框不能承接开单手势的补发 mousedown');
        assert.ok(tapChoice(click),'成员读完后的列表仍挡住开单手势');
        const before=opened.length, oldScale=renderer.getView().scale;
        if(next==='换位触摸')click.clientX+=30;
        if(next==='超时单点')Date.now=()=>originalTime()+400;
        try {
          sheet.events.get('pointerdown')(click);
          if(next==='滚屏取消'){sheet.events.get('pointercancel')();sheet.events.get('pointerdown')?.(click);}
          assert.equal(tapChoice(click),next==='原位再触');
        } finally {Date.now=originalTime;}
        await Promise.resolve();assert.ok(sheet.removed);
        assert.equal(opened.length,before+(next==='原位再触'?0:1),'原位下钻只作用于母楼，其余点击只选择一行');
        assert.equal(renderer.getView().scale>oldScale,next==='原位再触');
      }
    });
  }finally{renderer.destroy();globalThis.requestAnimationFrame=oldRaf;globalThis.cancelAnimationFrame=oldCancel;if(oldMedia)globalThis.matchMedia=oldMedia;else delete globalThis.matchMedia}
});
