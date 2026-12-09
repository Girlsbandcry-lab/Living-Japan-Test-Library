import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {createLayoutFrames} from '../src/app.js';

const read=name=>readFile(new URL('../ui/'+name,import.meta.url),'utf8');
const [map,portrait,desktop,css]=await Promise.all(['map.js','portrait.html','desktop.html','runtime.css'].map(read));
function method(name,scope){
  const start=map.search(new RegExp('^  (?:async )?function '+name+'\\(','m'));
  assert.ok(start>=0);
  return runInNewContext('('+map.slice(start,map.indexOf('\n  }',start)+4)+')',scope);
}

test('共享竖版母版同时保留手机和竖窗各自的外壳，各地图均无侧边返回块',()=>{
  const shell={ownerDocument:{createElement:()=>({dataset:{},remove(){}})},append(){}};
  const loader=createLayoutFrames(shell,'https://example.invalid/');
  const vertical=loader.preload('portrait'),mobile=loader.preload('mobile');
  assert.notEqual(vertical,mobile);
  for (const frame of [vertical,mobile]) assert.equal(new URL(frame.src).pathname,'/ui/portrait.html');
  assert.equal(vertical.dataset.layout,'portrait');assert.equal(mobile.dataset.layout,'mobile');
  assert.doesNotMatch(portrait+desktop+map,/fullmap-return|lj-full-back|data-lj-map="(?:history|stash)-menu"/);
  assert.match(portrait,/<body data-layout="portrait">/);
  assert.match(css,/\.lj-fav-label\{\s*writing-mode:vertical-rl!important/);
  assert.match(css,/\.search-history>:not\(:last-child\)\{border-right:/);
});
test('顶栏原位从进入大图切换成可以点的返回按钮',()=>{
  const brand={dataset:{},setAttribute(k,v){this[k]=v;}},local={full:false};
  const render=method('renderBrandControl',{desktop:false,state:{page:'map'},local,$:()=>brand});
  render();assert.equal(brand.dataset.ljMap,'full');assert.equal(brand.title,'进入无边全地图');
  local.full=true;render();assert.equal(brand.dataset.ljMap,'normal');
  assert.match(brand.innerHTML, /class="lj-map-expand"[^]*<span>返<\/span>/);assert.equal(brand['aria-label'],'返回普通地图');assert.ok(!brand.disabled);
});
test('带搜索返回后先复现本页结果和焦点，再按正常窗口尺寸摆好分割条',async()=>{
  const local={full:true,query:'三鹰',searchFocusId:'station'},state={page:'map'};
  const events=[],frames=[],searchState={queryId:'search:2',result:{page:1,items:[{id:'station'}]}};
  const set=method('setFullMap',{local,state,searchState,desktop:false,
    map:{setHoveredSearchEntity:v=>assert.equal(v,null)},ui:{reader:{close:async()=>true}},
    applyFullMap(){events.push('normal');assert.equal(local.full,false)},
    renderSelection(){events.push(local.searchFocusId)},renderSearch(){events.push(searchState.result.page)},
    splitter:{refresh(){events.push('split')}},document:{defaultView:{requestAnimationFrame(fn){frames.push(fn)}}},ensureMap:async()=>{}});
  await set(false);frames.forEach(fn=>fn());
  assert.deepEqual(events,['normal','station',1,'split','split']);
  assert.equal(local.query,'三鹰');assert.equal(searchState.queryId,'search:2');assert.equal(searchState.result.items[0].id,local.searchFocusId);
});
test('地图浮层使用日夜同一份半透纸底，目录只让地点列表滚动，阅读保持实底',async()=>{
  const rosterStyles=await Promise.all(['map-cast-roster.css','map-cast-departure.css'].map(read));
  assert.match(css,/\.lj-map-pick-list,\.lj-map-cast-drawer,[^{}]+\)\s*\{\s*background:var\(--lj-map-paper\)/);
  for(const code of [css,portrait,desktop,...rosterStyles])assert.doesNotMatch(code,/(?:-webkit-)?backdrop-filter\s*:\s*blur\(/);
  assert.match(css,/--lj-map-paper:rgba\(251,249,244,\.88\)/);
  assert.match(css,/--lj-map-paper:rgba\(16,29,44,\.88\)/);
  assert.match(css,/#mapFeed,#placeDock,#mapCompact7,#mapFullSearch7,#ljMapRouteTools/);
  assert.match(css,/:is\(#fullMapRelated,#mapFullRelated7\) \.lj-related-page-list\{\s*flex:[^}]*overflow-y:auto!important/);
  assert.match(css,/\.lj-reader-overlay,\.text-map-overlay,\.lj-place-editor,\.lj-dialog\)\s*\{\s*background: var\(--panel\) !important/);
});

test('名录、楼内与重叠地点清单共用四边、圆角及投影，底纸止于边线内侧',async()=>{
  const roster=await read('map-cast-roster.css');
  const frame=css.match(/\.lj-map-pick-list,\s*\.lj-map-cast-drawer\s*\{([^}]*)\}/)?.[1];
  assert.ok(frame);
  assert.match(frame,/--lj-map-paper-clip:\s*padding-box/);
  assert.match(frame,/border:\s*1px solid var\(--lj-map-paper-edge\)/);
  assert.match(frame,/border-radius:\s*10px/);
  assert.match(frame,/box-shadow:\s*0 [^;]+;/);
  assert.doesNotMatch(frame,/inset/);
  assert.match(css,/background:var\(--lj-map-paper\) var\(--lj-map-paper-clip,border-box\)!important/);
  assert.match(css,/@media\s*\(pointer: coarse\),\s*\(width < 560px\)\s*\{\s*\.lj-map-pick-list,\s*\.lj-map-cast-drawer\s*\{\s*border-radius:\s*12px/);
  for(const [,outer] of roster.matchAll(/^(?:body\[data-theme=night\] )?\.lj-map-cast-drawer\s*\{([^}]*)\}/gm)){
    assert.doesNotMatch(outer,/\b(?:box-shadow|border(?:-color|-radius)?):/);
  }
});
