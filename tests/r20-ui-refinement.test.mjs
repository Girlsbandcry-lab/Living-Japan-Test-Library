import {renderCategoryStrip} from '../ui/search-category-strip.js';
import {materialBindingTarget} from '../src/material-subject-targets.js';
import {renderPlaceExclusiveSection} from '../src/place-exclusive-entries.js';
import {placeMarkIcon} from '../src/favorite-star.js';
import {focusFavoriteIcon, focusFavoriteState, updateFocusFavorite} from '../ui/place-heading.js';
import { PLACE_EDIT_TYPES, isEditableRailStationType, applyPlaceEdit } from '../src/place-edits.js';
import { readFileSync as readTypeSource } from 'node:fs';
import { resolveCanonicalTypeId } from '../src/place-taxonomy-v3.js';
import { BOARD_ADMIN_LEVELS } from '../src/board-catalog.js';
import { placeTypeChoices, searchPlaceTypes } from '../ui/place-editor.js';
import { placeProsePill } from '../ui/place-prose-pill.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import {renderDrillButton, drillButtonInnerHTML} from '../ui/drill-button.js';
import { diagnosticReadingHtml } from '../ui/diagnostics.js';

test('词条三类行的开关、本人修改与全组段数随同一份正文变化', async () => {
  const source = await readFile(new URL('../ui/materials.js', import.meta.url), 'utf8');
  const begin = source.indexOf('  function hasOwnNodeProse(');
  const end = source.indexOf('  function patchSwitchStates(', begin);
  assert.ok(begin > 0 && end > begin);
  const model = {nodes: new Map(), path: () => []};
  const state = {multi: false, selected: []};
  const group = {id:'group', name:'分类', type:'分类词条', children:['leaf'], canOwnBody:true,
    branchControl:{}, packageId:'group', package:{}, descendantProseCount:1};
  const leaf = {id:'leaf', name:'单篇', type:'词条片段', children:[], canOwnBody:true,
    branchControl:{}, packageId:'leaf', package:{body:'内置正文'}};
  for (const node of [group,leaf]) model.nodes.set(node.id,node);
  const ui = {engine:{data:{}, editableVariantsForPackage: id =>
    [{slotKey:id,body:model.nodes.get(id).package.body || ''}]}};
  const row = runInNewContext(source.slice(begin,end) + '\nrowHTML', {
    ui, model, state, renderDrillButton, desktop:false, readingOnly:true, esc:String,
    textState:() => ({effective:true, bodyOn:true, branchOn:true, reasons:[]}),
    mode:() => state.multi ? 'search' : 'normal', nodeRegionBadge:() => '',
    pauseLabel:() => '', rowStateClasses:() => [],
    switchHTML:(node,on,scope) => '<button aria-pressed="'+on+'" data-material-scope="'+scope+'"></button>',
  });
  const render = (node, records = {}) => row(node, {}, new Set(Object.keys(records)), records, new Set());
  const scopes = html => [...html.matchAll(/data-switch-cell="(\w+)"/g)].map(match => match[1]);
  const mainAction = markup => markup.match(/<button[^>]+class="lj-namebutton"[^>]*>/)?.[0] || '';
  const pure = render(group);
  for (const markup of [pure, render({...group,canOwnBody:false,packageId:null}), render(leaf)]) {
    assert.doesNotMatch(mainAction(markup), /data-material-enter=/);
    assert.match(mainAction(markup), /data-material-(?:read|focus)=/);
  }
  assert.equal((pure.match(/data-material-enter="group"/g) || []).length,1);
  assert.deepEqual(scopes(pure), ['branch']);
  assert.match(pure, /共含 1 段正文/);
  assert.doesNotMatch(pure, /data-prose-src=/);
  assert.match(pure, /aria-label="进入下级（1）"/);
  assert.deepEqual(scopes(render(leaf)), ['body']);
  assert.match(render(leaf), />4字<\//);
  assert.doesNotMatch(render(leaf), /lj-drill-count-button/);
  assert.match(render(leaf, {leaf:{body:''}}), /空 · 0字/);
  const personal = {group:{body:'自己的正文'}};
  const both = render(group, personal);
  assert.deepEqual(scopes(both), ['branch','body']);
  assert.match(both, />5字<\//);
  assert.match(both, /共含 2 段正文/);
  assert.match(render(group, {...personal,leaf:{body:''}}), /共含 1 段正文/);
  state.multi = true;
  const multi = render(group, personal);
  assert.match(mainAction(multi), /data-material-pick=/);
  assert.doesNotMatch(mainAction(render(group)), /data-material-enter=/);
  assert.deepEqual(scopes(multi), ['branch','body']);
  assert.match(multi, /data-multi-branch/);
  assert.match(multi, /data-multi-body/);
  assert.doesNotMatch(multi, /data-material-scope=/);
});

test('词条状态分全组与本篇，目录无空正文按钮，窄版与夜间同步', async () => {
  const read = name => readFile(new URL('../ui/'+name, import.meta.url), 'utf8');
  const [materials,css,portrait] = await Promise.all(['materials.js','materials.css','portrait.html'].map(read));
  assert.doesNotMatch(materials,/＋写本篇正文/);
  for (const word of ['全组暂停','本篇已关','项本篇关闭','查看本篇正文']) assert.ok(materials.includes(word),word);
  for (const name of ['materials','diagnostic-disabled','diagnostic-entries','diagnostics','reader','place-materials','bulk-place-material','material-preview','material-editor','guide','workflow-chapters']) {
    assert.doesNotMatch(await read(name+'.js'), /整支|本级|本支暂停|下属/);
  }
  assert.match(css,/\.lj-material-switch-stack\s*\{[^}]*flex-direction:column[^}]*gap:3px/);
  assert.match(css,/\.lj-material-branch-count\s*\{[^}]*#256B4A/i);
  assert.match(css,/\.device\.night\)[^{}]*\.lj-material-branch-count\s*\{[^}]*#6FCF97/i);
  assert.doesNotMatch(portrait,/同级切换\s*<select id="packageSibling"/);
});

function windowDragSurface() {
  const events = new Map();
  return {
    dataset:{}, captured:null,
    addEventListener(name,fn,options) {
      const listeners=events.get(name)||new Set(); events.set(name,listeners); listeners.add(fn);
      options?.signal?.addEventListener('abort',()=>listeners.delete(fn),{once:true});
    },
    removeEventListener(name,fn){events.get(name)?.delete(fn);},
    emit(type,data={}) {
      const event={type,target:this,currentTarget:this,button:0,buttons:1,pointerType:'mouse',pointerId:3,detail:1,
        preventDefault(){this.defaultPrevented=true;},stopPropagation(){},stopImmediatePropagation(){this.stopped=true;},...data};
      for(const fn of events.get(type)||[])fn(event);
      return event;
    },
    setPointerCapture(id){this.captured=id;},hasPointerCapture(id){return this.captured===id;},
    releasePointerCapture(){this.captured=null;},
  };
}

test('顶栏轻点不捕获，从普通按钮跨过6px才拖；跨窗松手、失焦与取消后保留下一次点击',async()=>{
  const source=await readFile(new URL('../src/app.js', import.meta.url),'utf8'), start=source.indexOf('  function mountWindowDrag(handle)');
  const host=windowDragSurface(), child=windowDragSurface(), header=windowDragSurface();
  let geometry={x:50,y:30,width:340,height:680}, saves=0;
  const frame={clientWidth:500,clientHeight:1000,getBoundingClientRect:()=>({left:geometry.x,top:geometry.y,width:250,height:500})};
  child.frameElement=frame; header.ownerDocument={defaultView:child};
  const fn=runInNewContext('('+source.slice(start,source.indexOf('\n  }',start)+4)+')',{
    window:host, frame, shell:{dataset:{layout:'portrait'}}, geometryKey:()=> 'vertical',AbortController,
    document:{activeElement:frame,hasFocus:()=>true},
    currentGeometry:()=>geometry,changeGeometry:value=>{geometry=value;},persistGeometry:()=>{saves++;},
  });
  const dispose=fn(header);
  const tab={closest:selector=>selector.split(',').some(item=>item.trim()==='button')?tab:null};
  const down=()=>header.emit('pointerdown',{target:tab,clientX:20,clientY:20});
  const at=(x,y=40)=>({clientX:x,clientY:y});
  try {
    assert.ok(!down().defaultPrevented); assert.equal(header.captured,null);
    child.emit('pointermove',at(30,20));
    assert.equal(geometry.x,50); assert.equal(header.captured,null);
    child.emit('pointerup');
    assert.ok(!header.emit('click',{target:tab}).defaultPrevented);assert.equal(saves,0);
    down();host.emit('blur',{isTrusted:true});host.emit('pointermove',at(65.999998));
    assert.ok(Math.abs(geometry.x-56)<.00001); assert.equal(header.captured,3);
    host.emit('pointermove',at(87)); assert.equal(geometry.x,77);
    host.emit('pointerup',{buttons:0}); assert.equal(header.captured,null);assert.equal(saves,1);
    assert.ok(header.emit('click',{target:tab}).defaultPrevented);
    assert.ok(!header.emit('click',{target:tab}).defaultPrevented);
    for(const stop of ['buttons','blur','pointercancel','lostpointercapture','host-lost']) {
      down(); const x=geometry.x+17;host.emit('pointermove',at(x));assert.equal(header.captured,3);
      if(stop==='buttons')host.emit('pointermove',{...at(x+10),buttons:0});
      else if(stop==='host-lost')host.emit('lostpointercapture');
      else child.emit(stop,{target:stop==='lostpointercapture'?header:child});
      const last=geometry.x;host.emit('pointermove',at(x+32));assert.equal(geometry.x,last);
      assert.equal(header.captured,null);
      assert.ok(header.emit('click',{target:tab}).defaultPrevented);
      down();child.emit('pointerup');assert.ok(!header.emit('click',{target:tab}).defaultPrevented);
    }
    assert.equal(saves,6);
  }finally{dispose();}
});

test('竖窗提示词沿用阅读页底色，代码样式只留给原始 JSON，顶栏无需单独抓手', async () => {
  const render = tab => diagnosticReadingHtml({prompt:'诊断正文'}, {tab, recordKind:'actual', desktop:false, esc:String});
  assert.match(render('prompt'), /<pre>诊断正文<\/pre>/);
  assert.match(render('prompt'), /btn lj-diag-read-btn/);
  assert.match(render('raw'), /<pre class="code">/);
  const options = {tab:'raw',recordKind:'actual',desktop:false,esc:String};
  assert.match(diagnosticReadingHtml({x:'x'.repeat(13000)},options),/data-lj-diag-action="expand-raw"/);
  assert.match(diagnosticReadingHtml({prompt:'桌面'},{...options,tab:'prompt',desktop:true}), /class="check11-action"/);
  const [css, controller, guide] = await Promise.all(['runtime.css','controller.js','guide.js']
    .map(file => readFile(new URL('../ui/'+file, import.meta.url),'utf8')));
  assert.match(css,/\.lj-diagnostic-reading\.is-prompt pre\s*\{[^}]*background:var\(--panel\);border:0/);
  for (const source of [css,controller,guide]) assert.doesNotMatch(source, /data-window-grip|dataset\.windowGrip/);
});

test('点位类型抽屉保留每个实际可选 ID，支持跨门类按大类、中类、三级名称查找', () => {
  const rows = placeTypeChoices(PLACE_EDIT_TYPES);
  assert.deepEqual(rows.map(row => row.id), PLACE_EDIT_TYPES.filter(row=>row.layer).map(row => row.id));
  const parents = new Set(PLACE_EDIT_TYPES.map(row => row.parentId));
  const leaves = PLACE_EDIT_TYPES.filter(row => row.layer && !parents.has(row.id));
  assert.equal(leaves.length,906);
  for (const row of leaves) assert.ok(searchPlaceTypes(rows,row.label).some(hit => hit.id===row.id),row.id);
  const bridgeId='ex.streets-bridges.bridge-fumikiri.river-bay-bridge';
  const bridge=rows.find(row=>row.id===bridgeId);
  assert.equal(bridge.name,'跨河桥梁与高架桥');
  assert.equal(bridge.section,'EX');
  assert.equal(bridge.middleId,'ex.streets-bridges.bridge-fumikiri');
  assert.equal(resolveCanonicalTypeId('桥'),bridgeId);
  for (const query of [bridge.name,bridge.groupLabel,bridge.middleLabel]) {
    assert.ok(searchPlaceTypes(rows,query).some(row=>row.id===bridgeId),query);
  }
  const board=placeTypeChoices([...BOARD_ADMIN_LEVELS,...PLACE_EDIT_TYPES]);
  assert.deepEqual(board.filter(row=>row.section==='board').map(row=>row.id),BOARD_ADMIN_LEVELS.map(row=>row.id));
  assert.ok(!rows.some(row=>row.id==='桥'),'旧地点前缀用于解析历史选择，在实时目录中只有正式分类');
});

test('地点编辑的地图车站字段兼容旧车站、现行车站与存档，闸机等附属设施仍按设施处理', () => {
  for (const id of ['in.transport.station','站','in.transport.rail-station.mega-terminal','in.transport.rail-station.commuter-station','in.transport.rail-station.unmanned-station']) assert.equal(isEditableRailStationType(id),true,id);
  for (const id of ['in.transport.rail-station.ticket-gates','in.transport.rail-station.transfer-passage','ex.streets-bridges.bridge-fumikiri.river-bay-bridge']) assert.equal(isEditableRailStationType(id),false,id);
  const restore=typeId=>applyPlaceEdit({id:'00001',kind:'facility',name:'样本地点'},
    {placeEdits:{created:{'00001':{typeId}},overrides:{}}});
  for(const id of ['in.transport.station','in.transport.rail-station.commuter-station']){
    const place=restore(id);
    assert.equal(place.typeId,'in.transport.rail-station.commuter-station');assert.equal(place.mapRole,'station');
  }
  assert.equal(restore('in.transport.rail-station.ticket-gates').kind,'facility');
});

test('类型选择保留原生字段和真实 change 入口，说明导览和实操均通过可见按钮定位', () => {
  const editor=readTypeSource(new URL('../ui/place-editor.js',import.meta.url),'utf8');
  const picker=readTypeSource(new URL('../ui/place-type-picker.js',import.meta.url),'utf8');
  const guide=readTypeSource(new URL('../ui/guide.js',import.meta.url),'utf8');
  const actions=readTypeSource(new URL('../ui/workflow-actions.js',import.meta.url),'utf8');
  const bars=readTypeSource(new URL('../ui/scrollbars.css',import.meta.url),'utf8');
  assert.match(editor,/<select id="lj-place-type" data-place-type hidden/);
  assert.match(editor,/select\.dispatchEvent\(new Event\('change',\{bubbles:true\}\)\)/);
  assert.match(picker,/event\.key==='Escape'\)\{\s*event\.preventDefault\(\);event\.stopPropagation\(\);\s*if\(query.value\).*?else close\(\)/);
  assert.match(guide,/\.lj-place-type-trigger,\[data-place-type\]/);
  assert.match(actions,/await target\('\.lj-place-type-trigger'\)/);
  assert.match(bars,/\.lj-type-sheet-groups, \.lj-type-sheet-leaves/);
});

const regionSource = name => readFile(new URL('../' + name, import.meta.url), 'utf8');

test('地区收藏四态与地图使用同源图标，收藏刷新后回弹且地图空针仍无角标', async () => {
  const place={id:'00001', name:'书店'}, node={dataset:{},classList:{toggle(){}},setAttribute(){}};
  for (const favorite of [false,true]) for (const content of [false,true]) {
    const state=focusFavoriteState(place,favorite,content);
    updateFocusFavorite(node,place,favorite,content);
    assert.equal(node.innerHTML,focusFavoriteIcon(state));
    assert.equal(node.dataset.focusMark,favorite?(content?'both':'favorite'):(content?'content':'none'));
    assert.equal(state.starred,favorite); assert.equal(state.content,content);
  }
  assert.equal(placeMarkIcon(false,false),'');
  const src=await regionSource('ui/browse.js');
  assert.match(src,/mark\.starred \? ' is-favorite'/); assert.match(src,/mark\.content \? ' has-content'/);
  assert.match(src,/await toggleFavorite\(e\)[\s\S]*?const freshBtn = [^\n]+\n +if \(freshBtn\) flashActionFeedback\(freshBtn\)/);
});

test('地区末店不给下级空位，异步补出的分支仍有图标、正确标题和四位数宽度', async () => {
  assert.equal(renderDrillButton(0),''); assert.equal(renderDrillButton(undefined),'');
  assert.match(renderDrillButton(null,'data-enter="test" hidden'),/data-enter="test" hidden/);
  for (const n of [1,99,999,1000]) {
    const html=renderDrillButton(n,'data-enter="test"');
    assert.ok(html.includes(drillButtonInnerHTML(n))); assert.ok(html.includes('aria-label="进入下级（'+n+'）"'));
    assert.equal(html.includes('is-wide'),n>=1000);
  }
  const src=await regionSource('ui/browse.js');
  const fn=src.slice(src.indexOf('async function revealSearchChildren'),src.indexOf('  async function showRows'));
  let label,wide;
  const link={dataset:{enter:'test'},hidden:true,isConnected:true,classList:{toggle:(name,on)=>{wide=on;}},setAttribute:(name,value)=>{label=value;}};
  const reveal=new Function('$$','list','catalog','request','ui','drillButtonInnerHTML',fn+'; return revealSearchChildren')(
    ()=>[link],{}, {browseNode:async()=>({childCount:1000,hasChildren:true})},2,{},drillButtonInnerHTML);
  await reveal(1); assert.equal(link.hidden,true);
  await reveal(2); assert.equal(link.hidden,false); assert.equal(wide,true); assert.equal(label,'进入下辖（1000）');
  assert.equal(link.innerHTML,drillButtonInnerHTML(1000));
  assert.match(src,/lj-name[^\n]+lj-place-subline[^\n]+lj-place-chip[^\n]+lj-place-summary[^\n]+lj-row-badges-tail/);
});

test('地区详情从标题可跳三种正文；额外触发去重，专属字数在详情及编辑逐条可见', async () => {
  const src=await regionSource('ui/browse.js');
  const jumps=src.slice(src.indexOf('    const jump = (target'),src.indexOf('    setDesktopLedger(jumps);'));
  const links=new Function('esc','reading','entries','commonCount','proseTitle','exclusiveTitle','proseCard','exclusiveCard','bindingsCard',jumps+';return jumps;')(
    String,{proseCount:0},[],0,()=>'查看常驻',()=>'查看专属',true,true,true);
  for(const [name,label] of [['lj-inline-prose-card','常驻'],['lj-exclusive-card','专属'],['lj-detail-bindings-card','通用词条']]){
    assert.ok(links.includes('data-ledger-target="'+name+'"'));
    assert.ok(links.includes('>'+label+' 0<'));
  }
  const bindings=src.slice(src.indexOf('function bindingsCardMarkup'),src.indexOf('  function currentProse'));
  const card=new Function('ui','personalPlaceRecord','canonicalPlaceContext','inferClimateRegion','categoryBranchState','materialCategoryNodeId','CHANNEL_SHORT','esc','materialBindingTarget',bindings+';return bindingsCardMarkup')(
    {engine:{data:{materialLibrary:{categories:{shop:{id:'shop',layer:'IN'}}}},normalizeSettings:()=>({})},
      materialEditor:{placeInfo:()=>({bindings:[{categoryId:'shop',name:'场馆'}]})},bridge:{store:{read:()=>({})}}},
    ()=>null,()=>null,()=>'',()=>({effective:true}),(id,region)=>id+'@'+region,{IN:'场'},String,materialBindingTarget);
  assert.match(card({id:'00001',name:'书店'},true),/data-node-id="shop@"/);
  const section=src.slice(src.indexOf('function detailIdentity'),src.indexOf('  function setDesktopLedger'));
  const identity=(data)=>new Function('placeIdentityInfo','esc','ui',section+';return detailIdentity')(()=>data,String,{engine:{data:{}}})({name:'书店'});
  assert.equal(identity({originalName:'',aliases:[],fullTriggers:['书店']}),'');
  const id=identity({originalName:'旧名',aliases:['登记名'],fullTriggers:['书店','登记名','别称','别称']});
  assert.equal(id.match(/别称/g)?.length,1); assert.equal(id.match(/登记名/g)?.length,1); assert.ok(id.includes('额外触发'));
  const entries=[{id:'a',placeId:'00001',title:'甲',body:'  一二三 ',source:'author'},{id:'b',placeId:'00001',title:'乙',body:'四五',source:'user'}];
  for(const context of ['detail','editor']) {
    const html=renderPlaceExclusiveSection({engine:{},bridge:{store:{read:()=>({})},session:{runtime:{}}}},{id:'00001',name:'书店'},{context,simple:true,entries});
    assert.ok(html.includes('2 条 · 共 5字'));
    assert.equal(html.match(/class="lj-exclusive-char-tag"/g).length,2);
    assert.ok(html.includes('自带·3字')); assert.ok(html.includes('个人·2字'));
  }
});

test('地区目录与检索同列显示改、独立正文、专属条件与通用关联，悬停与详情同源', async () => {
  const source=await readFile(new URL('../ui/browse.js',import.meta.url),'utf8');
  const section=source.slice(source.indexOf('  const proseTitle'),source.indexOf('  function cleanSummaryText'));
  const row=new Function('hasDraft',section+';return rowBadgesHTML')(()=>true);
  const html=row({}, {proseCount:2,proseChars:13,proseLengthKnown:true,indepCount:3,exclusiveChars:9,boundCount:1});
  assert.deepEqual([...html.matchAll(/>([^<]+)<\/span>/g)].map(m=>m[1]),['改','独2','专3','通1']);
  assert.match(html,/is-prose" title="独立常驻正文 2 篇 · 共13字"/);
  assert.match(html,/is-exclusive" title="专属条件词条 3 条 · 共9字"/);
  assert.match(source,/jump\('lj-inline-prose-card'.*proseTitle\(reading\)/);
  assert.match(source,/jump\('lj-exclusive-card'.*exclusiveTitle\(reading\)/);
  assert.doesNotMatch(row({},{}),/is-prose|is-exclusive|is-bound/);
});

test('地区和地图共用有滚轮与翻页键的分类条；流式更新保留横移，清空输入和返回按钮独立', async () => {
  const src=await regionSource('ui/browse.js'),map=await regionSource('ui/map.js');
  for(const f of ['ui/desktop.html','ui/portrait.html']) {
    const html=await regionSource(f);
    assert.ok(html.includes('class="lj-search-category-strip lj-browse-category-strip" hidden'));
    assert.ok(html.includes('data-action="browse-input-clear" hidden'));
  }
  assert.match(src,/\$\{capsule\}<div class="lj-crumb-strip">/); assert.match(src,/node\.scrollLeft = node\.scrollWidth/);
  assert.match(src,/event\.key === 'Escape'[\s\S]*?void exitSearch\(\)/);
  assert.ok(src.includes('data-browse-category')); assert.ok(map.includes('data-lj-map="search-category"'));
  const handlers={},track={clientWidth:80,scrollWidth:240,scrollLeft:0,addEventListener:(name,fn)=>{handlers[name]=fn;},scrollBy:({left})=>{track.scrollLeft+=left;}};
  const arrows={firstElementChild:{tagName:'BUTTON'},lastElementChild:{tagName:'BUTTON'},hidden:true,offsetWidth:40,addEventListener:(name,fn)=>{handlers['arrow-'+name]=fn;}};
  const strip={dataset:{},querySelector:()=>track,set innerHTML(value){this.firstElementChild={};this.lastElementChild=arrows;}};
  const paint=()=>renderCategoryStrip(strip,[{name:'书店'}],'分类',item=>'<button>'+item.name+'</button>');
  paint(); assert.equal(arrows.hidden,false); handlers['arrow-click']({target:arrows.lastElementChild});assert.equal(track.scrollLeft,60);
  let prevented=false;handlers.wheel({deltaY:18,deltaX:0,preventDefault(){prevented=true;}});assert.equal(prevented,true);
  paint(); assert.equal(track.scrollLeft,78); assert.equal(strip.firstElementChild.textContent,'分类');
  renderCategoryStrip(strip,[],'分类',String);assert.equal(strip.hidden,true);
});

test('地点添加和批量选择词条共用单折按钮，并把直接词条数与下级分类数分开', async t => {
  const {createPlaceMaterialsPanel} = await import('../ui/place-materials.js');
  const {openBulkMaterialPicker} = await import('../ui/bulk-place-material.js');
  const categories = {
    rain:{id:'rain',name:'雨',layer:'TN'},
    storm:{id:'storm',name:'雷雨',layer:'TN',parentId:'rain'},
  };
  const fragments = {
    a:{id:'a',categoryId:'rain',regionId:'@any',title:'雨·白昼',body:'昼雨'},
    b:{id:'b',categoryId:'rain',regionId:'@any',title:'雨·深夜',body:'夜雨'},
    c:{id:'c',categoryId:'storm',regionId:'@any',title:'雷雨',body:'雷雨'},
    empty:{id:'empty',categoryId:'storm',regionId:'@any',title:'无稿',body:''},
  };
  const draft = {id:'place',values:{name:'美术馆'},bindings:[],snapshot:{permissions:{structure:true}}};
  const ui = {state:{placeEditor:draft},engine:{data:{materialLibrary:{categories,fragments,regions:{}},packages:[{materialFragmentId:'self',hasBody:true}]}},bridge:{store:{read:()=>({})}}};
  const single = createPlaceMaterialsPanel(ui,{render(){},getHost:()=>null,changed(){}});
  const singleAction = (pmAction,extra={})=>single.action({dataset:{pmAction,...extra}});
  const singleHTML = ()=>single.markup(draft,false).content;
  const checkRoot = html => {
    for (const name of ['天气与环境','节庆与活动','场馆与店铺','街区与户外']) assert.ok(html.includes(name));
    assert.doesNotMatch(html,/下钻|进阶|通稿|下级\s*▾/);
    assert.equal(html.split(drillButtonInnerHTML(null)).length - 1,4);
    assert.doesNotMatch(html,/场所类型与街区风貌/);
  };
  const checkParent = html => {
    assert.ok(html.includes(drillButtonInnerHTML(1)));
    assert.doesNotMatch(html,/本篇有正文/);
    assert.match(html,/本分类下有 2 条词条/);
    assert.doesNotMatch(html,/片段×|下级\s*1\s*</);
  };
  await singleAction('add');
  checkRoot(singleHTML());
  await singleAction('layer',{layer:'TN'});
  checkParent(singleHTML());
  await singleAction('children',{id:'rain'});
  assert.doesNotMatch(singleHTML(),/data-pm-action="children"/);
  draft.materials.query='雨';
  checkParent(singleHTML());

  const listeners={}, dialog={addEventListener(type,fn){listeners[type]=fn;},querySelector:()=>null,remove(){}};
  const oldDocument=globalThis.document;
  globalThis.document={createElement:()=>dialog,body:{append(){}}};
  t.after(()=>{if(oldDocument===undefined)delete globalThis.document;else globalThis.document=oldDocument;});
  const chosen=openBulkMaterialPicker(ui,[]);
  const click=(bpAction,extra={})=>listeners.click({target:{closest:()=>({dataset:{bpAction,...extra}})}});
  checkRoot(dialog.innerHTML);
  click('layer',{layer:'TN'}); checkParent(dialog.innerHTML);
  click('children',{id:'rain'}); assert.doesNotMatch(dialog.innerHTML,/data-bp-action="children"/);
  listeners.input({target:{hasAttribute:()=>true,value:'雨'}}); checkParent(dialog.innerHTML);
  listeners.change({target:{dataset:{bpChoice:'rain'}}});
  click('tab-pending');checkParent(dialog.innerHTML);
  click('mode-remove');assert.match(dialog.innerHTML,/核对移除 \(1\)/);
  click('confirm');const selection=await chosen;
  assert.deepEqual([...selection],['rain']);assert.equal(selection.actionMode,'remove');
});

test('地区详情与地点编辑按实际稿件和可见字数显示正文胶囊', () => {
  const data = {packages:[
    {id:'received',proseSourceKey:'book',proseSources:[{key:'book',title:'旧书店'}]}, {id:'author',authorBodyRef:{}},
    {id:'builtin'}, {id:'own',userSlotId:'slot-1'},
  ]};
  const cases = [
    ['received','  正文\n',{},' is-edition','《旧书店》 · 2字'],
    ['author','来稿',{},'','默认收录 · 2字'],
    ['builtin','原文',{},'','默认收录 · 2字'],
    ['received','新稿',{draft:true},' is-draft','改稿 · 2字'],
    ['received','',{draft:true},' is-draft','改稿 · 0字'],
    ['received','原稿',{original:true,draft:true},' is-orig','《旧书店》 · 2字'],
    ['builtin','',{original:true},' is-orig','默认收录 · 0字'],
    ['own','自建稿',{},' is-draft','自建 · 3字'],
    ['own','',{original:true},' is-empty','0 字'],
    [undefined,'  ',{},' is-empty','0 字'],
  ];
  for (const [id,text,options,state,label] of cases) {
    assert.equal(placeProsePill(data,id,text,options), `<span class="lj-inline-char-pill${state}" data-place-body-count>${label}</span>`);
  }
});
