import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile as readSearchR17} from 'node:fs/promises';
import {runInNewContext as runSearchR17} from 'node:vm';
import {createCanonicalContextPreparer as r17PlacePreparer} from '../src/place-identities.js';
import {createBaselineEngine as r17Engine} from '../src/baseline.js';
import {createSession as r17Session} from '../src/session.js';
import {createStoryCalendar as r17Calendar,enabledCalendarEvents as r17Events} from '../ui/story-calendar.js';
import {ancestorLinks} from '../ui/ancestor-links.js';
import {focusMetadata} from '../ui/place-heading.js';
import {esc} from '../ui/dom.js';

const sourceSearchR17=await readSearchR17(new URL('../ui/map.js',import.meta.url),'utf8');
function methodSearchR17(name,scope){
  const start=sourceSearchR17.search(new RegExp('^  (?:async )?function '+name+'\\(','m'));
  assert.notEqual(start,-1);
  return runSearchR17('('+sourceSearchR17.slice(start,sourceSearchR17.indexOf('\n  }',start)+4)+')',scope);
}
test('搜索动作只在横版生成详，窄屏保留起终与追加',()=>{
  const entity={id:'06J4Z'}, actions=[];
  for(const desktop of [false,true]){
    actions.length=0;
    const render=methodSearchR17('renderSearchResult',{desktop,attr:()=>'',esc:x=>x,action:(key,label)=>{actions.push([key,label]);return '<button>'+label+'</button>'}});
    const html=render({entity,name:'北品川站',metaText:'品川区'});
    assert.deepEqual(actions.map(a=>a[1]),desktop?['详','起','终','＋']:['起','终','＋']);
    assert.match(html,/data-lj-map="search-choose"/);assert.match(html,/lj-search-number/);
    actions.length=0;
    const container=render({entity:{...entity,childCount:350},name:'东京站',metaText:'千代田区'});
    assert.deepEqual(actions,[['search-children','350›'],['origin','起'],['destination','终'],['append','＋']]);
    assert.match(container,/data-lj-map="search-choose"/);
  }
});
test('搜索下属钮选本尊并定位，普通地图保留返回条，全屏切到地点目录',async()=>{
  const target={closest:s=>s==='[data-lj-map]'?{dataset:{ljMap:'search-children',mapEntity:'station'}}:null};
  for(const desktop of [false,true]) for(const full of [false,true]){
    const entity={id:'station',childCount:350},local={full,query:'东京',history:[],normalSearchSuspended:false,
      details:false,fullMapDock:{portrait:{collapsed:true}}},calls=[];
    const scope={local,desktop,state:{},focusIntent:()=>7,focusCurrent:()=>true,resolve:async()=>entity,
      choose:async(row,clear,ticket,path,card,locate)=>{calls.push([row.id,clear,ticket,card,locate]);return true;},
      relatedSelection:{showOwnChildren:()=>calls.push('下属')},setFullMapOverlay:key=>calls.push(key),
      renderSelection(){},renderSearch(){}};
    await methodSearchR17('click',scope)(target);
    assert.deepEqual(calls,full?[['station',false,7,false,true],'下属','related']:[['station',false,7,false,true],'下属']);
    assert.equal(local.normalSearchSuspended,!full);assert.equal(local.query,'东京');
    assert.equal(local.details,false);assert.equal(local.fullMapDock.portrait.collapsed,true);
  }
});
test('横版关闭只收抽屉，保留本次搜索与选页；选坐标期间保持打开',async()=>{
  const local={full:true,fullSearchOpen:true,query:'美术馆'}, searchState={queryId:'q',result:{page:3}},saved=searchState.result;
  let focus=0;
  const state={},scope={local,state,searchState,setFullMapOverlay:k=>{assert.equal(k,'none');local.fullSearchOpen=false},$:()=>({focus(){focus++}})};
  const close=methodSearchR17('click',scope),target={closest:s=>s==='[data-lj-map]'?{dataset:{ljMap:'close-full-search'}}:null};
  await close(target);assert.equal(local.fullSearchOpen,false);assert.equal(focus,1);assert.equal(local.query,'美术馆');assert.equal(searchState.result,saved);assert.equal(searchState.result.page,3);
  state.placeEditor={picker:{}};local.fullSearchOpen=true;await close(target);assert.equal(local.fullSearchOpen,true);assert.equal(focus,1);
});
test('横版重排进展开抽屉，隐藏时归还原地图',()=>{
  const local={full:true,fullSearchOpen:true},button={hidden:false,style:{}},make=()=>({append(n){n.parentElement=this}});
  const host=make(),status=make(),place=methodSearchR17('positionRecenterButton',{desktop:true,local,recenterButton:button,hosts:[host],$:()=>status});
  place();assert.equal(button.parentElement,status);button.hidden=true;place();assert.equal(button.parentElement,host);
});

test('地图目录只给正数成员显示下钻，点名字选本尊，窄版末级省去详情与重复行政区',async()=>{
  const {createRelatedPanel}=await import('../ui/related-panel.js');
  const rows=[
    {id:'floor',name:'商场楼层',childCount:2,hasChildren:true,areaName:'某行政区'},
    {id:'empty',name:'空楼',childCount:0,hasChildren:true,kind:'facility',areaName:'某行政区'},
    {id:'shop',name:'小店',floorLabel:'B1'},
  ];
  for(const detailButton of [true,false]){
    const opened=[],reads=[];let done;const first=new Promise(resolve=>{done=resolve});
    const panel=createRelatedPanel({catalog:{async browsePage(id){reads.push(id);return {items:id==='root'?rows:[rows[2]],total:id==='root'?3:1};}},
      mapUnifiedRows:true,preferOwnChildren:true,selectOnChildren:false,showDetailButton:detailButton,
      favoriteIds:()=>[],escape:String,summary:()=>'',redraw:done,onError:e=>{throw e}});
    panel.select({id:'root'},1);await first;
    const doc={body:{dataset:{theme:'day'}}};
    const host={ownerDocument:doc,classList:{add(){}},innerHTML:'',closest:()=>null,querySelector:()=>null,querySelectorAll:()=>[]};
    panel.render(host);
    assert.match(host.innerHTML,/data-related-action="children" data-related-id="floor"/);
    assert.match(host.innerHTML,/<button\b[^>]*data-related-action="children"[^>]*>2›<\/button>/);
    assert.match(host.innerHTML,/查看下辖（2 处）/);
    assert.doesNotMatch(host.innerHTML,/data-related-action="children" data-related-id="empty"|某行政区|data-page-menu/);
    assert.match(host.innerHTML,/B1/);assert.equal(host.innerHTML.includes('data-related-action="detail"'),detailButton);
    const click=(action,id)=>panel.act({dataset:{relatedAction:action,relatedId:id},closest:()=>null},row=>opened.push(row.id),()=>{},{drillContainers:false});
    await click('choose','floor');assert.deepEqual(opened,['floor']);assert.deepEqual(reads,['root']);
    await click('children','floor');assert.deepEqual(reads,['root','floor']);assert.deepEqual(opened,['floor']);
    await click('back','');assert.deepEqual(reads,['root','floor','root']);panel.destroy();
  }
});
test('地图搜索由单页变多页再收回时保留同一个总览按钮，终页不能再向后翻',async()=>{
  const {mapPagerMarkup,bindMapPager}=await import('../ui/map-pager.js');
  const overview={label:'总览'},opts={onPage(){}},nav=new Map(),selectors=['[data-page-step="-1"]','[data-page-menu]','[data-page-step="1"]'];
  const footer={classList:{add(){}},addEventListener(){},querySelector:s=>nav.get(s),
    insertAdjacentHTML(pos,html){assert.equal(pos,'afterbegin');assert.match(html,/‹ 上页/);assert.match(html,/下页 ›/);
      for(const k of selectors)nav.set(k,{remove:()=>nav.delete(k)});},
    querySelectorAll:()=>[...nav.values()]};
  const card={ownerDocument:{defaultView:{getComputedStyle:()=>({position:'relative'})}}};
  nav.set('[data-lj-map="search-fit"]',overview);
  footer.querySelectorAll=()=>selectors.map(k=>nav.get(k)).filter(Boolean);
  assert.equal(mapPagerMarkup({pages:1,extra:'<button>总</button>'}),'<button>总</button>');
  bindMapPager(footer,card,{...opts,page:1,pages:1});assert.equal(nav.size,1);
  bindMapPager(footer,card,{...opts,page:3,pages:3});assert.equal(nav.get(selectors[1]).textContent,'3 / 3 页 ▴');
  assert.equal(nav.get(selectors[2]).disabled,true);assert.equal(nav.get(selectors[0]).disabled,false);
  bindMapPager(footer,card,{...opts,page:1,pages:1});assert.deepEqual([...nav.values()],[overview]);
});


test('日历活动限定地点只认显示名、登记别名及地理位置，档案原名不能单独点亮',()=>{
  const fragment={id:'ev',title:'场内活动',calendar:{start:{month:11,day:5}},eventPreview:{placeNames:['特殊旧原名']}};
  const engine={data:{materialLibrary:{fragments:{ev:fragment}},packages:[{id:'ev-p',layer:'EV',materialFragmentId:'ev'}]},packageEnabled:()=>true};
  const place={id:'00002',name:'展示馆',originalName:'特殊旧原名'};
  assert.deepEqual(r17Events(engine,{},place),[]);
  assert.equal(r17Events(engine,{}, {...place,searchAliases:['特殊旧原名']})[0].location,'特殊旧原名');
});

test('五万个地点指定一个沙盘地点时零词面扫描，同级与上级照常；普通聊天仍按原词面匹配',async()=>{
  const {readFile}=await import('node:fs/promises');
  const base=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const rows=new Map(Array.from({length:50000},(_,n)=>{const id=n.toString(36).toUpperCase().padStart(5,'0');return [id,{id,name:'核对地点'+n,kind:'poi',type:'店铺',canonicalPlace:true,related:[]}];}));
  const shop=rows.get('00001'),enclosing=rows.get('00002'),peer=rows.get('00003');
  enclosing.livingAreaRole='small';for(const row of [shop,peer,enclosing]){row.summary='已有摘要';row.hasSummary=true;}
  shop.related=[{kind:'within',id:enclosing.id}];
  enclosing.related=[shop,peer].map(p=>({kind:'contains',id:p.id}));peer.related=[{kind:'within',id:enclosing.id}];
  let scans=0,reads=0;const catalog={
    resolve:async id=>{++reads;return rows.get(id);},requestPeerRows:async ids=>ids.map(id=>rows.get(id)),browseChildren:async()=>[],
    activationCandidates:async texts=>{scans++;return [...rows.values()].filter(r=>texts.some(s=>s.includes(r.name)));}
  };
  const prepare=await r17PlacePreparer({data:base,index:{canonicalPlaces:{},runtimeSource:{kind:'overture'}},catalog});
  const engine=r17Engine(base),settings=engine.normalizeSettings({}),scope={};
  const session=r17Session({engine,prepareUserData:prepare,store:{read:()=>({revision:1})},context:{chat:[]}});
  const request={placeId:shop.id,text:'2013年11月5日 02:00 小雨 '+shop.name,scope};
  const plan=await session.preview(undefined,{calendarTrial:request});assert.deepEqual(plan.diagnostics.placeMatch.directPlaceIds,[shop.id]);assert.equal(scans,0);
  request.includeBodies=true;const full=await session.preview(undefined,{calendarTrial:request});
  assert.match(full.prompt,new RegExp(enclosing.name));assert.ok(full.diagnostics.livingAreaExpansion.peerSelections.length>0);assert.deepEqual(full.packageIds,plan.packageIds);
  const warmReads=reads;
  for(const day of [6,7,8])await session.preview(undefined,{calendarTrial:{...request,text:'2013年11月'+day+'日',includeBodies:false}});
  assert.equal(reads,warmReads);assert.equal(scans,0);
  const second=await session.preview(undefined,{calendarTrial:{...request,placeId:peer.id,includeBodies:false}});
  assert.deepEqual(second.diagnostics.placeMatch.directPlaceIds,[peer.id]);assert.equal(scans,0);
  const off=await session.preview({masterEnabled:false},{calendarTrial:{...request,includeBodies:true}});
  assert.equal(off.prompt,'');assert.equal(scans,0);
  await prepare.prepareRequest([{is_user:false,mes:'聊天中的'+shop.name}],settings,{engine,requestType:'preview'});assert.equal(scans,1);
});

test('日历默认采用本轮聊天地点，互切与试算不虚构月份中的日期；聊天无地点时用地图',async()=>{
  const calls=[],map={id:'00002',name:'地图馆'},chat={id:'00001',name:'聊天馆'};
  const ui={state:{selected:map},engine:{data:{packages:[],materialLibrary:{fragments:{}}}},bridge:{store:{read:()=>({})},
    session:{preview:async(_,args)=>{calls.push(args.calendarTrial);return {packageIds:[],titles:[],hasPlaceStructure:true};}}}};
  const cal=r17Calendar(ui,{},()=>{}),month={date:{year:2013,month:11,day:null}},diag={focusPlace:chat};
  const markup=()=>cal.markup(month,{},diag);assert.match(markup(),/已读到故事月份（2013年11月）/);
  assert.equal(cal.location(diag).place.id,chat.id);assert.equal(cal.location(diag).alternative.id,map.id);
  const flip=()=>cal.action({dataset:{},hasAttribute:key=>key==='data-cal-place-switch'});
  await flip();markup();assert.equal(calls.at(-1).placeId,map.id);assert.doesNotMatch(calls.at(-1).text,/\d+日/);
  await flip();markup();assert.equal(calls.at(-1).placeId,chat.id);
  cal.reset();cal.markup(month,{},{});assert.equal(cal.location({}).place.id,map.id);assert.equal(cal.location({}).alternative,null);
  cal.showChatPreview({packageIds:['p'],prompt:'本次聊天全文'});assert.match(cal.markup(month,{},{}),/点击快速预览正文/);
});


test('焦点卡路径只精简显示名称，保留可换行的链接、原有路径与地点分类',()=>{
  const area={id:'area',name:'北区 · 南部'}, place={id:'venue',name:'赤坂・东侧'};
  const rows=[[area,place]], entity={id:'leaf',type:'商店'};
  const render=methodSearchR17('placePathMarkup',{parentSelection:{rows:()=>rows},ancestorLinks,focusMetadata,esc,board:false,desktop:false,local:{full:true}});
  const html=render(entity);
  assert.match(html,/<a [^>]*data-admin-target="area"[^>]*>北区南部<\/a>/);
  assert.match(html,/<a [^>]*data-map-path="\[&quot;area&quot;,&quot;venue&quot;\]"[^>]*>赤坂东侧<\/a>/);
  assert.match(html,/class="lj-place-chip">商店</);
  assert.equal(area.name,'北区 · 南部');
  assert.equal(place.name,'赤坂・东侧');
});

test('楼内商店街按自己的目录取成员，零子项设施仍选择本身',async()=>{
  const {readFile}=await import('node:fs/promises'),{runInNewContext}=await import('node:vm');
  const source=await readFile(new URL('../src/national-map.js',import.meta.url),'utf8');
  const start=source.indexOf('  async function showCapitalFacilityList('),code=source.slice(start,source.indexOf('\n  }',start)+4);
  const reads=[],opened=[],states=[],street={id:'08AKQ',kind:'street'},empty={id:'east',kind:'facility'};
  const scope={pickToken:0,pickState:null,viewEpoch:1,dead:false,favoritePlaceIds:new Set(),
    startCapitalPick(state){scope.pickState=state;return ++scope.pickToken;},renderCapitalPick(){states.push(scope.pickState)},
    async facilityGroup(id){reads.push(id);return null},async openPickEntity(row){opened.push(row.id)},
    catalog:{async browsePage(id,options){reads.push([id,options.limit]);return {items:[{id:'store'}],total:1}}},hasIndependentContent:()=>false};
  const open=runInNewContext('('+code+')',scope);
  await open(street,[3,3],[],null,1);assert.deepEqual(reads,[[street.id,1]]);assert.equal(states.at(-1).record.members[0].id,'store');assert.deepEqual(opened,[]);
  await open(empty,[3,3]);assert.deepEqual(opened,['east']);assert.deepEqual(reads,[[street.id,1],'east']);
});

test('从日历当前聊天快览进诊断时切回草稿预览，保留上一次沙盘供回看',async()=>{
  const {mountDiagnostics}=await import('../ui/diagnostics.js');
  const original=globalThis.document, fields=new Map();
  const record=name=>({status:'preview',packageIds:[],diagnostics:{placeMatch:{directPlaceIds:[name],matches:[{id:name,displayName:name}]}}});
  const chat=record('三鹰美术馆');
  try{
    globalThis.document={querySelector:()=>null,querySelectorAll:()=>[],
      getElementById(id){
        if(!fields.has(id))fields.set(id,{classList:{toggle(){}},querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},innerHTML:''});
        return fields.get(id);
      }};
    const ui={layout:'desktop',esc:String,state:{},engine:{data:{packages:[]},normalizeSettings:value=>value||{}},
      bridge:{catalog:{},store:{read:()=>({})},session:{runtime:{readDiagnosticRecord:kind=>kind==='preview'?chat:null}}}};
    const diag=mountDiagnostics(ui,{renderInitially:false});
    diag.openCalendarTrial(record('川崎'));
    diag.openChatPreview();diag.onShow();
    assert.match(fields.get('check11Records').innerHTML,/data-lj-diag-record="preview" class="on"/);
    assert.match(fields.get('check11Records').innerHTML,/data-lj-diag-record="calendar"/);
    assert.match(fields.get('check11Content').innerHTML,/三鹰美术馆/);
    assert.doesNotMatch(fields.get('check11Content').innerHTML,/川崎/);
  }finally{globalThis.document=original;}
});

test('同窗连续试算可复用关闭开关，各份诊断互相独立，改设置后取新值',async()=>{
  const {readFile}=await import('node:fs/promises');
  const data=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const engine=r17Engine(data), settings=engine.normalizeSettings({});
  const bag={revision:1,[data.settingsKey]:settings};
  const session=r17Session({engine,store:{read:()=>bag},context:{chat:[]}});
  const scope={}, preview=(day,config)=>session.preview(config,{calendarTrial:{text:'2013年11月'+day+'日',scope,placeId:'00001'}});
  const first=await preview(5);first.diagnostics.switchSnapshot.groups.unrelated=false;
  const second=await preview(6);
  assert.equal(Object.hasOwn(second.diagnostics.switchSnapshot.groups,'unrelated'),false);
  const disabled=await preview(7,{...settings,layers:{...settings.layers,EV:false}});
  assert.equal(disabled.diagnostics.switchSnapshot.layers.EV,false);
  assert.equal(second.diagnostics.switchSnapshot.layers.EV,true);
});

test('固定正文、共享稿和有日期分段的个人覆盖，均读到编辑页登记的同一份文字',async()=>{
  const {readFile}=await import('node:fs/promises');
  const base=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  base.sharedMaterialBodies={ref:'共享正文'};
  const fixed={id:'fixed-test',body:'',sharedBodyRef:{hash:'ref'}};
  const day={id:'date-test',activation:{kind:'calendar_variant',calendarBodyKey:'sample'}};
  base.editableTextSlots={slots:{'P/fixed-test':{bodySha256:'f'},'V/spring/date-test':{bodySha256:'s'}}};
  const segment={...base.calendarSegments[0],id:'spring',calendarBodies:{sample:'当月正文'}};
  base.calendarSegments=[segment];
  const engine=r17Engine(base);
  const expected=engine.editableVariantsForPackage(fixed)[0];
  assert.equal(expected.body,'共享正文');
  assert.equal(engine.resolveEffectiveBody(fixed,{}).body,expected.body);
  assert.equal(engine.resolveEffectiveBody({...fixed,id:'unregistered'},{}).body,'');
  const saved={'P/fixed-test':{body:'个人稿',baseBuiltinSha256:'older'}};
  assert.deepEqual(engine.resolveEffectiveBody(fixed,{}, {records:saved}),{
    body:'个人稿',custom:true,slotKey:'P/fixed-test',calendarSegmentId:null,baseChanged:true
  });
  const variant=engine.editableVariantsForPackage(day)[0];
  assert.equal(variant.body,'当月正文');
  const date={year:2026,month:segment.month,day:1,monthPart:segment.partIndex};
  const resolved=engine.resolveEffectiveBody(day,{date},{records:{[variant.slotKey]:{body:'',baseBuiltinSha256:'s'}}});
  assert.deepEqual(resolved,{body:'',custom:true,slotKey:variant.slotKey,calendarSegmentId:segment.id,baseChanged:false});
});

test('日历开窗只准备地点与词典，与立刻点日期共用同一笔读取，退出后完成的旧准备不会套回窗口',async()=>{
  const {readFile}=await import('node:fs/promises');
  const base=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url),'utf8'));
  const engine=r17Engine(base),scope={},pending=[],events=[];
  engine.prepareCalendarVocabulary=diag=>events.push('词典 '+diag.directPlaceIds[0]);
  const prepare=Object.assign(async()=>false,{async prepareRequest(chat,settings,options){
    events.push('读取 '+options.focusPlaceId);
    await new Promise(resolve=>pending.push(resolve));
    return {directPlaceIds:[options.focusPlaceId],placeMatchDiagnostics:{directPlaceIds:[options.focusPlaceId],matches:[]}};
  }});
  const session=r17Session({engine,prepareUserData:prepare,store:{read:()=>({revision:1})},context:{chat:[]},
    ensureSharedBodies:()=>assert.fail('开窗与点击日期不能预读正文')});
  const warm=session.prepareCalendarLocation(scope,'00001',()=>true);
  const chosen=session.preview(undefined,{calendarTrial:{scope,placeId:'00001',text:'2013年11月5日'}});
  assert.deepEqual(events,['读取 00001']);pending.shift()();await warm;
  assert.deepEqual((await chosen).diagnostics.placeMatch.directPlaceIds,['00001']);
  const other=session.prepareCalendarLocation(scope,'00002',()=>false);
  pending.shift()();await other;
  assert.deepEqual(events,['读取 00001','词典 00001','读取 00002']);
});
