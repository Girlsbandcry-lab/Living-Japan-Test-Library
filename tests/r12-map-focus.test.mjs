import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const [map,renderer] = await Promise.all(['ui/map.js','src/national-map.js'].map(path =>
  readFile(new URL('../'+path,import.meta.url),'utf8')));
function method(source, name) {
  const start = source.search(new RegExp('^  (?:async )?function '+name+'\\(','m'));
  assert.ok(start >= 0, name);
  return source.slice(start,source.indexOf('\n  }',start)+4);
}
function selection(canClose=true) {
  const calls=[], local={query:'三鹰',history:[]};
  const choose=runInNewContext('('+method(map,'choose')+')',{
    local,ui:{reader:{close:async()=>canClose},selectEntity:(entity,options)=>calls.push({id:entity.id,...options})},
    visibility:{acceptsPlace:()=>true},focusCurrent:()=>true,remember:()=>{},renderControls:()=>{},setQuery:q=>{local.query=q}
  });
  return {calls,local,choose};
}
test('搜索结果主按钮保留查询并一次选中、定位和展开焦点卡，再点下一行能换目标',async()=>{
  const s=selection();
  for(const id of ['行政区','生活带','博物馆']){
    await s.choose({id},false,1,[],true);
    assert.equal(s.local.searchFocusId,id);
    assert.equal(s.local.query,'三鹰');
    assert.equal(s.calls.at(-1).locate,true);
    assert.equal(s.calls.at(-1).animate,true);
  }
});
test('取消未保存检查时选中卡及镜头不抢走当前阅读位置；普通选择不触发搜索飞图',async()=>{
  const cancelled=selection(false);
  assert.equal(await cancelled.choose({id:'station'},false,1,[],true),false);
  assert.equal(cancelled.calls.length,0);
  assert.equal(cancelled.local.searchFocusId,undefined);
  const regular=selection();
  await regular.choose({id:'station'},false,1);
  assert.equal(regular.calls[0].locate,false);
  assert.equal(regular.local.searchFocusId,null);
});
test('地图圆标先获阅读确认再让出原搜索页，编号点保持搜索，迟到确认不覆盖新的选点',async()=>{
  const start=map.indexOf('        onSelect(entity, origin) {');
  const callback=map.slice(start,map.indexOf('\n        },',start)+10);
  for(const full of [false,true]){
    const local={full,query:'三鹰',searchListScroll:{top:178},normalSearchSuspended:false,fullSearchOpen:full};
    let ticket=0,selected='上次选择',painted=selected,pending;
    const confirmations=[];
    const scope={state:{},local,focusIntent:()=>++ticket,focusCurrent:n=>n===ticket,current:()=>({id:selected}),
      renderSelection(){},renderSearch(){},map:{syncSelection:n=>{painted=n.id;}},
      setFullMapOverlay:kind=>{local.fullSearchOpen=kind==='search';},
      run:fn=>{pending=fn();},choose:async(entity,clear,n)=>{
        const accept=await new Promise(r=>confirmations.push(r));if(!accept||n!==ticket)return false;
        if(clear)local.query='';selected=painted=entity.id;return true;
      }};
    const click=runInNewContext('({'+callback+'}).onSelect',scope);
    painted='新母楼';click({id:painted});assert.equal(local.normalSearchSuspended,false);assert.equal(local.fullSearchOpen,full);
    confirmations.shift()(false);await pending;assert.equal(painted,selected,'取消读稿应恢复画布原选中');assert.equal(local.fullSearchOpen,full);
    click({id:'编号点'},{searchResult:true});confirmations.shift()(true);await pending;
    assert.equal(local.fullSearchOpen,full);assert.equal(local.normalSearchSuspended,false);assert.equal(local.query,'三鹰');
    click({id:'慢店'});const slow=pending;click({id:'新母楼'});const fast=pending;
    confirmations.pop()(true);await fast;confirmations.shift()(false);await slow;
    assert.equal(selected,'新母楼');assert.equal(painted,'新母楼');assert.equal(local.query,'三鹰');
    assert.equal(local.searchListScroll.top,178);assert.equal(local.normalSearchSuspended,!full);assert.equal(local.fullSearchOpen,false);
  }
});
test('搜索飞图逐帧移向目标，并在用户接管视野时停止',async()=>{
  const sample=(interrupt)=>{
    const frames=[];
    const scope={center:[100,50],scale:2,width:800,viewportHeight:600,viewEpoch:1,layoutActive:true,touches:new Set(),performance:{now:()=>time},constrainCamera:()=>{},schedule:()=>frames.push([...scope.center,scope.scale])};
    let time=0;
    scope.frameRequest=(resolve)=>{time+=45;if(interrupt&&time===90)scope.viewEpoch++;resolve()};
    const fly=runInNewContext('('+method(renderer,'flyFrom')+')',scope);
    return fly({center:[0,0],scale:1},()=>true).then(()=>frames);
  };
  const all=await sample(false),interrupted=await sample(true);
  assert.deepEqual(all[0],[0,0,1]);assert.deepEqual(all.at(-1),[100,50,2]);
  assert.ok(all[1][0]>0&&all[1][0]<100);
  assert.ok(interrupted.at(-1)[0]<100);
});
test('原地定位不等动画帧，同组近邻只在累计移动可见时重画，终点保留精确中心及倍率',async()=>{
  async function measure(start,target,dpr=1){
    const frames=[];let time=0,ticks=0;
    const scope={center:[...target.center],scale:target.scale,width:800,viewportHeight:600,devicePixelRatio:dpr,
      viewEpoch:1,layoutActive:true,touches:new Set(),performance:{now:()=>time},constrainCamera:()=>{},
      schedule:()=>frames.push({center:[...scope.center],scale:scope.scale}),
      frameRequest:done=>{time+=6;ticks++;done();}};
    const fly=runInNewContext('('+method(renderer,'flyFrom')+')',scope);
    await fly(start,()=>true);
    assert.deepEqual([...scope.center],target.center);
    assert.equal(scope.scale,target.scale);
    return {frames,ticks};
  }
  const origin={center:[600.6443131910637,456.80581074525253],scale:620};
  const second={center:[600.6563961136271,456.82664840464713],scale:620};
  const stationary=await measure(origin,origin);
  assert.equal(stationary.ticks,0);
  assert.equal(stationary.frames.length,0);
  const near=await measure(origin,second);
  assert.deepEqual(near.frames.at(-1),second);
  assert.ok(near.frames.length>2);
  for(let i=1;i<near.frames.length-1;i++){
    const delta=near.frames[i].center.map((v,k)=>(v-near.frames[i-1].center[k])*620);
    assert.ok(Math.hypot(...delta)>=.5,'已排定的中间画面至少累积半个物理像素');
  }
  const tiny={center:[.012,0],scale:100},base={center:[0,0],scale:100};
  const low=await measure(base,tiny),high=await measure(base,tiny,2);
  assert.ok(low.frames.length>=3,'连续亚像素移动累积后仍应有中间画面');
  assert.ok(high.frames.length>low.frames.length,'双倍像素密度应保留更多可见位移');
  const enlarged=await measure(base,{center:base.center,scale:100.8});
  assert.ok(enlarged.frames.length>2,'中心不变时，视窗边缘的实际缩放同样触发中间帧');
});
test('近邻清单开单聚焦已选或首行，取消归还打开前的控件，成功选择保留地点卡焦点',async()=>{
  const doc={};const node=()=>({style:{},listeners:{},isConnected:true,getClientRects:()=>[{}],setAttribute(){},
    focus(){doc.activeElement=this;},addEventListener(type,handler){this.listeners[type]=handler;},
    remove(){this.isConnected=false;if(doc.activeElement===this||this.contains(doc.activeElement))doc.activeElement=doc.body;},contains(){return false;}});
  const canvas=node(),first=node(),second=node(),opener=node(),card=node();
  canvas.ownerDocument=doc;doc.body=node();doc.createElement=node;
  const scope={canvas,container:{appendChild(){}},coarseLayout:()=>false,width:800,viewportHeight:600,viewEpoch:1,pickToken:0,pickState:null,pickLayer:null,pickBackdrop:null,
    onPickListChange(){},closeMapPager(){},setOpenGroupInk(){},releasePickGeography(){},selected:{id:'second'},renderCapitalPick(){
      scope.pickLayer.querySelector=s=>s.includes('aria-current')?(scope.selected?.id==='second'?second:null):first;
    }};
  const invoke=name=>runInNewContext('('+method(renderer,name)+')',scope);
  scope.hideCapitalPickList=invoke('hideCapitalPickList');const open=invoke('startCapitalPick'),members=[{id:'first'},{id:'second'}];
  opener.focus();open({kind:'generic',status:'ready',members});assert.equal(doc.activeElement,second);
  scope.pickLayer.listeners.keydown({key:'Escape',stopPropagation(){},preventDefault(){}});assert.equal(doc.activeElement,opener);
  doc.body.focus();scope.selected=null;open({kind:'generic',status:'ready',members});assert.equal(doc.activeElement,first);assert.equal(scope.selected,null);
  scope.pickLayer.listeners.keydown({key:'Escape',stopPropagation(){},preventDefault(){}});assert.equal(doc.activeElement,canvas);
  opener.focus();scope.selected={id:'last'};
  open({kind:'generic',status:'ready',members:[...Array.from({length:30},(_,i)=>({id:String(i)})),{id:'last'}]});
  assert.equal(scope.pickState.page,2);
  scope.onOpenDetail=async()=>{card.focus();return true;};await invoke('openPickEntity')(members[1],false);
  assert.equal(doc.activeElement,card);
  for(const desktop of [true,false])for(const full of [true,false])for(const headingVisible of [true,false]){
    let focused=null;
    const heading={getClientRects:()=>headingVisible?[{}]:[],focus(){focused=this;}};
    const currentAction={getClientRects:()=>[{}],focus(){focused=this;}};
    const uiScope={state:{},ui:{layout:desktop?'desktop':'mobile'},desktop,local:{full,query:''},setFullMapOverlay(){},choose:async()=>true,focusIntent:()=>1,renderSelection(){},renderSearch(){},
      $:selector=>/data-map-title|PlaceName/.test(selector)?heading:/lj-search-pin|current-map-locate|PlaceLocate/.test(selector)?currentAction:null};
    uiScope.focusPlaceHeading=runInNewContext('('+method(map,'focusPlaceHeading')+')',uiScope);
    await runInNewContext('('+method(map,'openEntityFocusCard')+')',uiScope)(members[1],false,false,true);
    assert.equal(focused,headingVisible?heading:currentAction);
    if(headingVisible)assert.equal(heading.tabIndex,-1);
  }
});
test('手指抬起开近邻清单后，浏览器补发给遮罩的第一次mousedown不能夺走店行焦点',()=>{
  const layer=new EventTarget(),backdrop=new EventTarget();
  const scope={AbortController,pickState:{kind:'generic'},pickBackdrop:backdrop,lastTouch:null};
  runInNewContext('('+method(renderer,'captureOpeningTouch')+')',scope)(layer,{clientX:70,clientY:80},null);
  const compat=()=>Object.assign(new Event('mousedown',{cancelable:true}),{detail:1,clientX:70,clientY:80,sourceCapabilities:{firesTouchEvents:true}});
  const inherited=compat();backdrop.dispatchEvent(inherited);assert.equal(inherited.defaultPrevented,true);
  const next=compat();backdrop.dispatchEvent(next);assert.equal(next.defaultPrevented,false);
});
test('主动选择目录邻店或归属母楼才移交题名，取消、同一地点和历史记录维持已有焦点',async()=>{
  const entity={id:'target'}, rendered=[];
  let current={id:'source'}, accepted=true;
  const scope={board:false,local:{query:'',history:[]},state:{},focusIntent:()=>1,focusCurrent:()=>true,
    resolve:async()=>entity,catalog:{resolve:async()=>entity},current:()=>current,
    relatedSelection:{act:async(node,choose)=>choose(entity)},
    openEntityFocusCard:async(row,expand,area,focusHeading)=>rendered.push(focusHeading===true),
    choose:async()=>accepted,focusPlaceHeading:()=>rendered.push(true)};
  const click=runInNewContext('('+method(map,'click')+')',scope);
  const related={closest:()=>null}, target={closest:key=>key==='[data-related-action]'?related:null};
  await click(target,true);assert.deepEqual(rendered,[true]);
  current=entity;await click(target,true);assert.deepEqual(rendered,[true,false]);
  const link={dataset:{ljMap:'choose',mapEntity:'target',mapPath:'["target"]'}};
  target.closest=key=>key==='[data-lj-map]'?link:null;
  current={id:'source'};await click(target);assert.deepEqual(rendered,[true,false,true]);
  accepted=false;await click(target);accepted=true;current=entity;await click(target);
  current={id:'source'};link.dataset.ljMap='history';delete link.dataset.mapPath;await click(target);
  assert.deepEqual(rendered,[true,false,true]);
});
test('母楼圆标先等待阅读确认，首次与再次打开同一目录，保留搜索词、页与列表滚动',async()=>{
  const start=map.indexOf('        revealFacilityChildren('), asyncStart=map.indexOf('        async revealFacilityChildren(');
  const at=Math.max(start,asyncStart);assert.ok(at>=0);const found=map.slice(at,map.indexOf('\n        },',at)+10);
  for(const desktop of [true,false])for(const full of [true,false]){
    let release,subject='原地点',opens=0,panels=0,advance=0;
    const local={full,query:'三鹰',searchListScroll:{key:'page-2',top:204}};
    const scope={desktop,local,state:{},current:()=>({id:subject}),focusIntent:()=>++advance,
      choose:async(e,clear)=>{assert.equal(clear,false);if(!await new Promise(r=>{release=r}))return false;subject=e.id;return true;},
      $:()=>({scrollIntoView(){panels++;}}),window:{matchMedia:()=>({matches:true})},renderSelection(){},renderSearch(){},relatedSelection:{showOwnChildren(){}},focusCurrent:()=>true};
    const reveal=runInNewContext('({'+found+'}).revealFacilityChildren',scope);
    const target={id:'母楼'};const pending=reveal(target,()=>{opens++;});
    assert.equal(typeof release,'function','应交给已有阅读器确认流程');assert.equal(opens+panels,0);release(false);await pending;
    assert.equal(subject,'原地点');assert.equal(opens+panels,0);
    for(let i=0;i<2;i++){const committed=reveal(target,()=>{opens++;});release(true);await committed;}
    assert.equal(subject,'母楼');assert.equal(opens,full?2:0);assert.equal(panels,full?0:2);
    assert.equal(local.query,'三鹰');assert.equal(local.searchListScroll.top,204);assert.equal(Boolean(local.normalSearchSuspended),!full);
  }
});
