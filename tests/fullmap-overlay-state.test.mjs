import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import test from 'node:test';

const source = await readFile(new URL('../ui/map.js',import.meta.url),'utf8');
function method(name) {
  const start = source.indexOf('  function ' + name + '(');
  assert.notEqual(start, -1);
  return source.slice(start, source.indexOf('\n  }',start) + 4);
}
function mapPanel(desktop = false) {
  const local = { full:true, query:'三鹰', searchFocusId:'station', fullMapDock:{portrait:{collapsed:false}} };
  const state = {placeEditor:null};
  const searchState = {queryId:'three',result:{page:2,items:[{id:'station'}]}};
  let pickList = false;
  const scope = {local,state,searchState,desktop,renderSelection(){},renderSearch(){},map:{
    closePickList() {
      const wasOpen = pickList;
      pickList = false;
      if (wasOpen && local.fullPickOpen) scope.setFullMapOverlay('none');
    },
  }};
  runInNewContext(method('setFullMapOverlay')+'\n'+method('closeMapPanel'), scope);
  return {scope,open(kind) { if(kind==='pick') pickList=true; scope.setFullMapOverlay(kind); },
    get pickList(){return pickList;}};
}
test('窄版大图四类面板可双向替换，收起保留搜索词、结果、页码、焦点与底卡偏好',() => {
  for (const from of ['search','related','pick','card']) {
    for (const to of ['search','related','pick','card']) {
      const panel=mapPanel(), {local,searchState}=panel.scope;
      const data = searchState.result;
      panel.open(from); panel.open(to);
      assert.deepEqual([local.fullSearchOpen,local.fullRelatedOpen,local.fullPickOpen],
        [to==='search',to==='related',to==='pick']);
      assert.equal(panel.pickList,to==='pick');
      assert.equal(panel.scope.closeMapPanel(),to==='related'||to==='search');
      assert.equal(local.query,'三鹰');
      assert.equal(local.searchFocusId,'station');
      assert.equal(searchState.result,data);
      assert.equal(searchState.result.page,2);
      assert.equal(local.fullMapDock.portrait.collapsed,false);
    }
  }
});
test('普通图与坐标选点不接管浮层，横版目录和搜索互切只占用左下角',() => {
  const panel=mapPanel(), {local,state}=panel.scope;
  local.full=false; panel.open('search'); assert.equal(local.fullSearchOpen,undefined);
  local.full=true; state.placeEditor={picker:{}}; panel.open('related');
  assert.equal(local.fullRelatedOpen,undefined); assert.equal(panel.scope.closeMapPanel(),false);
  const wide=mapPanel(true), mapUi=wide.scope.local;
  for (const target of ['search','related','search']) {
    wide.open(target);
    assert.equal(mapUi.fullRelatedOpen,target==='related'); assert.equal(mapUi.fullSearchOpen,target==='search');
  }
});

test('从地区点击去地图定位，控制器确实把新地点、转交标志和定位请求一同交给地图',async()=>{
  const controller=await readFile(new URL('../ui/controller.js',import.meta.url),'utf8');
  const start=controller.indexOf('  async selectEntity(');
  assert.notEqual(start,-1);
  const end=controller.indexOf('\n  },',start)+4;
  const visits=[], ui={state:{page:'region',selectedId:'旧地点'},async showPage(page){this.state.page=page;return true;}};
  const newPlace={id:'幡谷',name:'幡谷商店街'};
  const modules={map:{
    focusIntent:()=>23, focusCurrent:ticket=>ticket===23,
    clearSearch:()=>visits.push('清除旧搜索'),
    select:(entity,options)=>visits.push([entity.id,options.showMap,options.locate,options.focusTicket]),
  }};
  const select=runInNewContext('({'+controller.slice(start,end)+'}).selectEntity',{
    selectionRequest:0,ui,modules,bridge:{session:{}},
  });
  await select(newPlace,{showMap:true,locate:true});
  assert.equal(ui.state.page,'map');
  assert.equal(ui.state.selected,newPlace);
  assert.equal(ui.state.selectedId,'幡谷');
  assert.deepEqual(visits,['清除旧搜索',['幡谷',true,true,23]]);
});

function narrowMapReturn(place=null, query='') {
  const local={full:false,query,regionCode:'metro',searchCategoryId:'',searchFocusId:place?.id,history:[]};
  const state={page:'map',selected:place,selectedId:place?.id??null};
  const feed={scrollTop:18,querySelector:()=>query?{scrollTop:632}:null};
  const entities=new Map(place?[[place.id,place]]:[]);
  const view={regionCode:'metro',mode:'detail'};
  let directory=place?{offset:24,scroll:91}:null, marker=place, latest;
  const scope={
    local,state,entities,desktop:false,normalMapCache:null,searchScope:'map-search-portrait',
    searchEpoch:3,searchPageRequest:0,focusRequest:0,regionRequest:0,regionLoading:null,returningPathFocus:null,
    searchState:query?{query,queryId:'normal',rankVersion:1,result:{complete:true,page:1,items:[{id:'搜索第41项'}]}}:{},
    current:()=>state.selected, $:()=>feed, ui:{layout:'portrait',reader:{close:async()=>true}},
    relatedSelection:{bookmark:()=>directory,restoreBookmark(value){directory=value;}},
    catalog:{get:id=>entities.get(id),rankingRevision:()=>1,relatedDisplayRevision:()=>1},
    map:{getView:()=>view,syncSelection(value){marker=value;},setSearchResults(){}},
    focusCurrent:ticket=>scope.focusRequest===ticket, remember:item=>entities.set(item.id,item),
    invalidateSearch(){++scope.searchEpoch;scope.searchState={};},
    renderSelection(){},renderControls(){},applyFullMap(){},ensureMap:async()=>{},
    reconcileSearch:async()=>{},refreshFullSearchViewport:async()=>{},splitter:{refresh(){}},
    document:{defaultView:{requestAnimationFrame:callback=>callback()}},
    renderSearch(){latest=scope.searchState.result;},
  };
  const names=['rememberNormalMap','restoreNormalMap','setFullMap','select'];
  const functions=names.map(name=>{
    const start=source.search(new RegExp('^  (?:async )?function '+name+'\\(','m'));
    assert.ok(start>=0,name);
    return source.slice(start,source.indexOf('\n  }',start)+4);
  });
  runInNewContext(functions.join('\n'),scope);
  const setup=source.indexOf('  const parentSelection = createRelatedSelection(');
  assert.notEqual(setup,-1);
  const wireParents=source.slice(setup,source.indexOf('\n  );',setup)+5);
  Object.assign(scope,{
    createRelatedSelection:(_load,onReady)=>onReady, $$:()=>[{}], placePathMarkup:()=>'',
    // Chromium anchors the feed 18 px lower when the delayed administrative path wraps to a second line.
    updatePath:()=>{feed.scrollTop+=18;},
  });
  const completePath=runInNewContext(wireParents+'\nparentSelection',scope);
  return {scope,feed,completePath,get directory(){return directory;},get marker(){return marker;},get latest(){return latest;},
    async visit(entity,options={}){
      state.selected=entity;state.selectedId=entity.id;
      await scope.select(entity,{focusTicket:scope.focusRequest,...options});
      directory={offset:48,scroll:0};feed.scrollTop=0;
    }};
}

test('普通图未选或原有地点时，大图临时选择和第三页均不覆盖普通图原目录',async()=>{
  for(const original of [null,{id:'ordinary',name:'原地点'}]){
    const frame=narrowMapReturn(original), {scope}=frame;
    frame.feed.scrollTop=143;
    await scope.setFullMap(true);
    await frame.visit({id:'hatagaya',name:'幡谷商店街'});
    assert.equal(scope.state.selectedId,'hatagaya');
    await scope.setFullMap(false);
    assert.equal(scope.state.selected,original);
    assert.equal(scope.state.selectedId,original?.id??null);
    assert.equal(frame.marker,original);
    assert.deepEqual(frame.directory,original?{offset:24,scroll:91}:null);
    assert.equal(frame.feed.scrollTop,143);
    if(original){
      frame.feed.scrollTop=211;
      frame.completePath();
      assert.equal(frame.feed.scrollTop,211,'路径补齐折行须保留用户刚滚到的位置');
    }
  }
});

test('大图另查并清空查询后，普通图的原搜索第二页、结果、焦点和列表滚动一同返回',async()=>{
  const frame=narrowMapReturn({id:'原焦点'},'川崎 La'), {scope}=frame;
  const original=scope.searchState.result;
  await scope.setFullMap(true);
  Object.assign(scope.local,{query:'',searchFocusId:null,normalSearchSuspended:true});
  scope.searchState={query:'幡谷',result:{complete:true,page:0,items:[]},rankVersion:1};
  await frame.visit({id:'hatagaya',name:'幡谷商店街'});
  await scope.setFullMap(false);
  assert.equal(scope.local.query,'川崎 La');
  assert.ok(!scope.local.normalSearchSuspended);
  assert.equal(scope.local.searchFocusId,'原焦点');
  assert.equal(frame.latest,original);
  const saved=scope.local.searchListScroll['narrow-normal'];
  assert.equal(saved.top,632);
  assert.equal(saved.key,[scope.searchEpoch,'川崎 La','metro','',1].join('/'));
});

test('地区明确交给地图的新地点能替换进入大图前的空态，也能清掉原搜索',async()=>{
  const frame=narrowMapReturn(null,'川崎 La'), {scope}=frame;
  await scope.setFullMap(true);
  const destination={id:'地区交来的地点'};
  await frame.visit(destination,{showMap:true});
  await frame.visit({id:'又临时浏览的地点'});
  await scope.setFullMap(false);
  assert.equal(scope.state.selected,destination);
  assert.equal(frame.marker,destination);
  assert.equal(scope.local.query,'');
  assert.equal(frame.directory,null);
});

test('横版切全图时重新定位，过期的飞行动画不抢回旧落点，手动拖动后保留视野',async()=>{
  const state={page:'map'},local={full:false,query:''}, point={id:'车站',kind:'station'};
  let started, finish, camera=0.71;
  const flying=new Promise(resolve=>{started=resolve;});
  const released=new Promise(resolve=>{finish=resolve;});
  const view=()=>({regionCode:'metro',mode:'detail',center:[camera,0],scale:2});
  const calls=[];
  const map={hasAnchor:()=>true,getView:view,async locate(entity,{pointViewportRatio,animate,isCurrent}){
    calls.push([entity.id,!!animate]);
    if(animate){started();await released;}
    if(isCurrent())camera=pointViewportRatio??0.5;
  }};
  const scope={state,local,map,desktop:true,board:false,desktopPointFocus:null,layoutActive:true,visibility:{acceptsPlace:()=>true},
    searchState:{},focusRequest:0,focusCurrent:ticket=>ticket===scope.focusRequest,focusIntent:()=>++scope.focusRequest,
    desktopPointViewportRatio:()=>0.33,surface:{},$:()=>({}),isLivingArea:()=>false,isAdministrativeEndpoint:()=>false,
    ui:{reader:{close:async()=>true}},ensureMap:async()=>{},applyFullMap(){},renderSelection(){},renderSearch(){},
    renderControls(){},syncSearchRecenter(){},
  };
  for(const name of ['locate','setFullMap']){
    const start=source.indexOf('  async function '+name+'(');
    assert.notEqual(start,-1);
    runInNewContext(source.slice(start,source.indexOf('\n  }',start)+4),scope);
  }
  const start=source.indexOf('        onViewChange(');
  assert.notEqual(start,-1);
  const changed=runInNewContext('({'+source.slice(start,source.indexOf('\n        },',start)+10)+'}).onViewChange',scope);
  const first=scope.locate(point,undefined,true,true);
  await flying;
  await scope.setFullMap(true);
  assert.equal(camera,0.5);
  finish();await first;
  assert.equal(camera,0.5);
  await scope.setFullMap(false);
  assert.equal(camera,0.33);
  camera=0.72;changed(view(),true);
  await scope.setFullMap(true);
  assert.equal(camera,0.72);
  assert.deepEqual(calls,[['车站',true],['车站',false],['车站',false]]);
});
