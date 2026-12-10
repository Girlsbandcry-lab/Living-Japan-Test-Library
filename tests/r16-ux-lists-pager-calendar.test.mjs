import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {updateDockCornerMedal} from '../ui/place-heading.js';
import {readFile as readR16MapFile} from 'node:fs/promises';
import {runInNewContext as runR16Map} from 'node:vm';
import {createStoryCalendar as createR16Calendar} from '../ui/story-calendar.js';
import {mountDiagnostics as mountR16Diagnostic} from '../ui/diagnostics.js';

test('收起的地点卡按收藏与独立正文显示角章，展开后清空，展开钮只占一格', () => {
  const node = {hidden:true, firstElementChild:null, set innerHTML(svg) {
    const kind = svg.match(/data-place-mark="([^"]+)"/)?.[1];
    this.firstElementChild = kind ? {dataset:{placeMark:kind}} : null;
  }};
  for (const [favorite,content,kind] of [[true,true,'both'],[false,true,'content'],[true,false,'favorite'],[false,false,null]]) {
    updateDockCornerMedal(node,true,favorite,content);
    assert.equal(node.firstElementChild?.dataset.placeMark ?? null,kind);
    assert.equal(node.hidden,!kind);
    updateDockCornerMedal(node,false,favorite,content);
    assert.equal(node.hidden,true);
    assert.equal(node.firstElementChild,null);
  }
  const map = readFileSync(new URL('../ui/map.js',import.meta.url),'utf8');
  assert.match(map,/fold\.textContent = expanded \? '▾' : '展'/);
  const html = readFileSync(new URL('../ui/portrait.html',import.meta.url),'utf8');
  assert.match(html,/<div class="dock-head"><span class="lj-dock-corner-medal" data-dock-corner-medal aria-hidden="true" hidden>/);
});

test('三段式地图分页只切自己的列表，当前页、外点和 Escape 都能正确处理', async () => {
  const {mapPagerMarkup,bindMapPager}=await import('../ui/map-pager.js');
  assert.equal(mapPagerMarkup({page:1,pages:1}),'');
  assert.match(mapPagerMarkup({page:2,pages:8}),/2 \/ 8 页 ▴/);
  class Node {
    constructor(doc){this.ownerDocument=doc;this.children=[];this.dataset={};this.aria={};this.listeners={};this.isConnected=true;this.classList={add(){}};}
    appendChild(n){n.parent=this;this.children.push(n);return n;}
    remove(){this.isConnected=false;this.parent.children=this.parent.children.filter(n=>n!==this);}
    addEventListener(type,fn){this.listeners[type]=fn;}removeEventListener(type,fn){if(this.listeners[type]===fn)delete this.listeners[type];}
    setAttribute(k,v){this.aria[k]=v;}hasAttribute(k){return k==='data-page-menu'&&this.menu;}
    contains(n){return n===this||this.children.some(c=>c.contains(n));}focus(){this.focused=true;}
    closest(){return this;}querySelector(s){if(s==='[aria-current="page"]')return this.children.find(n=>n.aria['aria-current']==='page');
      if(s==='[data-page-menu]')return this.children[1];return this.children[s.includes('-1')?0:2];}
  }
  const doc=new Node(null);doc.createElement=()=>new Node(doc);doc.defaultView={getComputedStyle:()=>({position:'relative'})};
  const card=new Node(doc),footer=card.appendChild(new Node(doc)),chosen=[];
  for(let i=0;i<3;i++)footer.appendChild(new Node(doc));const trigger=footer.children[1];trigger.menu=true;
  bindMapPager(footer,card,{page:2,pages:7,onPage:n=>chosen.push(n)});
  const toggle=()=>footer.listeners.click({target:trigger,stopPropagation(){}});
  toggle();let drawer=card.children[1];
  assert.equal(drawer.children.length,7);assert.equal(drawer.children[1].aria['aria-current'],'page');
  drawer.listeners.click({target:drawer.children[5],stopPropagation(){}});assert.deepEqual(chosen,[6]);assert.equal(card.children.length,1);
  toggle();let consumed=false;doc.listeners.keydown({key:'Escape',preventDefault(){},stopImmediatePropagation(){consumed=true;}});
  assert.ok(consumed);assert.equal(card.children.length,1);assert.ok(trigger.focused);
  toggle();doc.listeners.pointerdown({target:new Node(doc)});assert.equal(card.children.length,1);assert.deepEqual(chosen,[6]);
});

test('目录和楼框的路线方钮反映真实实体，行政区禁用且起终更新不换页', async () => {
  const {updateListRouteButtons}=await import('../src/map-list-route.js');
  const nodes=['origin','destination'].flatMap(kind=>['shop','ward'].map(id=>({
    dataset:{listEndpoint:kind,rowId:id},setAttribute(k,v){this[k]=v;}
  })));
  const map={shop:{id:'shop',name:'商店'},ward:{id:'ward',name:'行政区'}},host={querySelectorAll:()=>nodes};
  const state={origin:map.shop,destination:null,isAdmin:e=>e.id==='ward'};
  updateListRouteButtons(host,state,id=>map[id]);
  assert.deepEqual(nodes.map(n=>[n.textContent,n.disabled]),[['✓',false],['起',true],['终',false],['终',true]]);
  state.origin=null;state.destination=map.shop;updateListRouteButtons(host,state,id=>map[id]);
  assert.deepEqual(nodes.map(n=>n['aria-pressed']),['false','false','true','false']);assert.match(nodes[2].title,/取消终点/);
});

const r16SearchSource=await readR16MapFile(new URL('../ui/map.js',import.meta.url),'utf8');
function searchR16Method(name,scope){
  const start=r16SearchSource.search(new RegExp('^  (?:async )?function '+name+'\\(','m'));
  assert.ok(start>=0,name);
  return runR16Map('('+r16SearchSource.slice(start,r16SearchSource.indexOf('\n  }',start)+4)+')',scope);
}
test('搜索行无定位针仍能写正文提示和选中态',()=>{
  const name={classList:{add(){}}},meta={dataset:{}},number={dataset:{}},button={},detail={},row={classList:{toggle(){}},
    querySelector:key=>({b:name,'.lj-place-summary':meta,'.lj-search-number':number,'[data-lj-map="search-choose"]':button,'[data-lj-map="search-open-detail"]':detail})[key]||null};
  const host={},list={children:[row]},entity={id:'a'},rendered=new WeakMap([[host,{key:'0:0',rows:new Map([['a',row]])}]]);
  const scope={searchEpoch:0,renderedSearchRows:rendered,bridge:{store:{read:()=>({})},placeReadingIndex:{hasIndependentContent:()=>true}},
    ui:{engine:{data:{}}},effectiveFavoritePlaceIds:()=>[],current:()=>entity,isFavoritePlace:()=>false,searchNumber:()=>'',searchMetadata:()=>''};
  searchR16Method('renderSearchRows',scope)(host,list,[{id:'a',name:'三鹰之森',entity}],0,'');
  assert.equal(name.textContent,'三鹰之森');assert.match(button.title,/再点直接打开卡片/);
  assert.equal(detail.disabled,false);
  scope.ui.state={placeEditor:{picker:{}}};
  searchR16Method('renderSearchRows',scope)(host,list,[{id:'a',name:'三鹰之森',entity}],0,'');
  assert.equal(detail.disabled,true);assert.match(button.title,/点击定位，以此选择坐标/);assert.doesNotMatch(detail.title,/打开/);
});
test('第2页重新显示后恢复列表滚动位置，并在新按钮插入后施加真实路线状态',()=>{
  const noop=()=>{},list={addEventListener:noop},side={style:{display:'none'}},badge={},counts={querySelector:()=>badge};
  let top=0,built=false,painted=false;
  Object.defineProperty(list,'scrollTop',{get:()=>top,set:value=>{if(side.style.display==='flex')top=value;}});
  const host={dataset:{},classList:{add:noop},closest:()=>null,setAttribute:noop,set innerHTML(v){built=true;},
    querySelector:s=>s==='[data-map-search-list]'?built?list:null:s==='[data-map-category-options]'?null:s==='.lj-search-status'?counts:badge};
  const work={classList:{toggle:noop}},local={query:'美术馆',regionCode:'metro',searchListScroll:{'desktop-normal':{key:'5/美术馆/metro//1',top:726}}};
  searchR16Method('renderSearch',{local,desktop:true,board:true,state:{},searchEpoch:5,renderedQuery:local.query,searchState:{result:{complete:true,total:80,page:1,pages:2,items:[{id:'a'}]}},
    searchRegionSummary:()=>'',createSearchResultItem:x=>x,renderSearchRows:()=>{painted=true},mapPagerMarkup:()=>'',bindMapPager:noop,sideRailButton:null,syncDesktopRouteHost:noop,
    $$:()=>[host],$:s=>s==='#work7'?work:s==='.side7 .search-view7'?side:s==='#searchCount7'?counts:s==='[data-map-resume-bar]'?null:badge,
    renderRoute:()=>{assert.ok(painted);assert.equal(top,726);badge.route=true;}})();
  assert.equal(JSON.parse(host.dataset.searchAudit).page,1);assert.equal(top,726);assert.equal(badge.route,true);
});
test('任意搜索行在2.5秒内连续点击且未拖图才打开详情',async()=>{
  for(const [elapsed,drag,withProse,expected] of [[2499,false,true,'open'],[2501,false,true,'locate'],[800,true,true,'locate'],[150,false,false,'open']]){
    let now=5000;const actions=[],local={query:'三鹰',history:[]},entity={id:'a'};
    const scope={local,state:{},bridge:{placeReadingIndex:{hasIndependentContent:()=>withProse}},Date:{now:()=>now},setTimeout(){},
      choose:(e,clear,t,path,inline,locate)=>{assert.equal(inline,false);assert.equal(locate,true);actions.push('locate');return true;},
      openEntityFocusCard:()=>actions.push('open'),syncSearchTapHints(){},focusIntent:()=>1,focusCurrent:()=>true,resolve:async()=>entity};
    const click=searchR16Method('click',scope),button={dataset:{ljMap:'search-choose',mapEntity:entity.id}};
    const target={closest:s=>s==='[data-lj-map]'?button:null};
    await click(target);now+=elapsed;if(drag)local.userNavEpoch=1;await click(target);
    assert.deepEqual(actions,['locate',expected]);assert.equal(local.query,'三鹰');
  }
});
test('普通图暂挂详情后可回到同次搜索；横版路线随详情移回可见区域',async()=>{
  const local={full:false,query:'三鹰',history:[]},calls=[],tools={};
  const search={insertBefore(){calls.push('search');}},route={after(){calls.push('detail');}},bar={focus(){}};
  for(const desktop of [false,true]){
    const lookup=s=>({'#ljMapRouteTools':tools,'.side7 .search-view7':search,'#searchResults7':{},'.side7 .route-set7':route})[s]||bar;
    const scope={local,desktop,state:{},$:lookup,$$:()=>[],choose:async()=>true,focusIntent:()=>1,renderSelection(){},renderRoute(){},renderSearch(){},
      current:()=>null,focusCurrent:()=>true};
    await searchR16Method('openEntityFocusCard',scope)({id:'a'});assert.equal(local.normalSearchSuspended,true);
    const routeHost=searchR16Method('syncDesktopRouteHost',scope);
    if(desktop){routeHost();assert.equal(calls.at(-1),'detail');}
    await searchR16Method('click',scope)({closest:s=>s==='[data-lj-map]'?{dataset:{ljMap:'resume-search'}}:null});
    assert.equal(local.normalSearchSuspended,false);assert.equal(local.query,'三鹰');
    if(desktop){routeHost();assert.equal(calls.at(-1),'search');}
  }
});

test('小日历同份计划按需取正文；诊断显示四项并在返回后按原沙盘重算', async () => {
  const savedDocument=globalThis.document, nodes=new Map(), calls=[];
  const doc={
    querySelector:()=>null,querySelectorAll:()=>[],
    getElementById(id) {
      if(!nodes.has(id))nodes.set(id,{classList:{toggle(){}},querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},innerHTML:''});
      return nodes.get(id);
    }
  };
  const state={date:{year:2026,month:1,day:1},clockEndpoint:{hour:2,minute:0},weather:{type:'rain'}};
  const diag={restoredStoryState:state,placeMatch:{directPlaceIds:['shop'],matches:[{id:'shop',displayName:'测试公园'}]}};
  let chatReads=0;
  const ui={layout:'desktop',esc:String,state:{},notify(){},engine:{data:{packages:[],materialLibrary:{fragments:{}}},normalizeSettings:x=>x||{}},
    bridge:{catalog:{},store:{read:()=>({livingJapanSettings:{}})},session:{runtime:{readDiagnosticRecord:()=>null},preview:async(_,args)=>{
      if(!args){++chatReads;return null;}
      const req=args.calendarTrial;calls.push({req,body:req.includeBodies,text:req.text});
      return {packageIds:[],hasPlaceStructure:true,diagnostics:diag,prompt:req.includeBodies?'这次沙盘的地点结构':''};
    }}}};
  try {
    globalThis.document=doc;
    const calendar=ui.storyCalendar=createR16Calendar(ui,{},()=>{});
    assert.equal(await calendar.resolveFullTrial(),null);
    calendar.markup(state,{},{});
    await calendar.action({hasAttribute:()=>false,dataset:{calDay:'1'}});
    assert.match(calendar.markup(state,{},{}),/这次试算带出地点信息 · 点击快速预览正文/);
    const [record,concurrent]=await Promise.all([calendar.resolveFullTrial(),calendar.resolveFullTrial()]);
    assert.equal(record,concurrent);assert.equal(record,await calendar.resolveFullTrial());
    assert.deepEqual(calls.map(c=>c.body),[false,true]);assert.equal(calls[0].req,calls[1].req);
    const diagnostic=mountR16Diagnostic(ui,{renderInitially:false});
    diagnostic.openCalendarTrial(record);diagnostic.onShow();
    const html=id=>doc.getElementById(id).innerHTML;
    assert.match(html('check11Records'),/data-lj-diag-record="calendar" class="on"/);
    const tiles=html('check11Content');
    for(const value of ['故事日期','2026年1月1日','当前时刻','02:00','天气状态','下雨','所在地点','测试公园'])assert.ok(tiles.includes(value),value);
    const periodState={...state, clockEndpoint:{hour:15,minute:0}, timeRange:{raw:'下午'}};
    diagnostic.openCalendarTrial({...record,diagnostics:{...diag,restoredStoryState:periodState}});
    assert.match(html('check11Content'),/下午（时段）/);
    assert.doesNotMatch(html('check11Content'),/15:00/);
    diagnostic.openCalendarTrial(record);
    assert.equal(await diagnostic.refreshPreviewOnReturn(),true);
    assert.equal(chatReads,0);assert.equal(calls.length,3);
    assert.notEqual(calls[2].req,calls[0].req);assert.equal(calls[2].text,calls[0].text);
    assert.match(html('check11Summary'),/按故事小日历沙盘试算/);
    calendar.reset();await diagnostic.refreshPreviewOnReturn();
    assert.equal(chatReads,1);assert.match(html('check11Records'),/data-lj-diag-record="preview" class="on"/);
  }finally{globalThis.document=savedDocument;}
});

test('日历全文快览底栏常驻，正文滚动而摘要保持单行', async () => {
  const {readFile}=await import('node:fs/promises');
  const css=await readFile(new URL('../ui/runtime.css',import.meta.url),'utf8');
  const rule=css.match(/\.lj-story-peek-pop:has\(\.lj-cal-output\[open\]\) :is\(([^)]+)\)\{display:none\}/);
  assert.ok(rule);assert.doesNotMatch(rule[1],/lj-peek-foot/);
  assert.match(css,/\.lj-cal-output summary\{[^}]*white-space:nowrap/);
  assert.match(css,/\.lj-cal-output\[open\] pre\{[^}]*flex:1 1 auto[^}]*overflow:auto/);
});
