import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import {focusHeading,focusMetadata,listHeading,searchNumber,searchMetadata,updateFocusFavorite} from '../ui/place-heading.js';
import {effectiveFavoritePlaceIds,isFavoritePlace,toggleFavoriteInSettings} from '../src/place-favorites.js';
import {createSearchResultItem} from '../src/search-result.js';
import {mountMapSplitter} from '../ui/map-splitter.js';

const read=file=>readFile(new URL('../ui/'+file,import.meta.url),'utf8');
const [mapSource,styles,layout]=await Promise.all(['map.js','place-reading.css','runtime.css'].map(read));
const type='繁华街商业杂居大楼',name='川崎LA CITTADELLA',anchors='<button data-map-path="[]">川崎区</button>';

test('the focus name is pure text; type and clickable ancestors remain together in the path',()=>{
  const path=focusMetadata({type},[],anchors);
  assert.equal(focusHeading(name),name);
  assert.equal(focusHeading('店 <A>'),'店 &lt;A&gt;');
  assert.equal(path,'<span class="lj-place-chip">'+type+'</span><span aria-hidden="true"> · </span>'+anchors);
  assert.equal(focusMetadata({},[],anchors),anchors);
  assert.equal(focusMetadata({isAdministrative:true,type:'行政区'},[[{type:'行政区',name:'川崎市'}]],anchors),anchors);
  assert.match(mapSource,/node\.innerHTML=focusHeading\(name\)/);
  assert.match(mapSource,/classList\.toggle\('lj-title-favorite', Boolean\(favorite\)\)/);
});
test('the focus favorite button toggles each place without removing its own manuscript or other favorites',()=>{
  const attrs=new Map(),classes=new Set();
  const button={dataset:{},classList:{toggle:(k,v)=>v?classes.add(k):classes.delete(k)},setAttribute:(k,v)=>attrs.set(k,v)};
  for(const e of [null,{id:'admin:jp'}]){
    updateFocusFavorite(button,e,true,true);
    assert.equal(button.disabled,true);assert.equal(attrs.get('aria-pressed'),'false');assert.match(button.innerHTML,/lj-favorite-star/);
  }
  const entity={id:'051XQ',name:'东京铁塔展望台'},data={defaultSettings:{builtinFavoritePlaceIds:[entity.id,'other']}};
  const settings={};
  for(const hasContent of [true,false]){
    for(const starred of [true,false]){
      assert.equal(isFavoritePlace(entity,effectiveFavoritePlaceIds(settings,data),data),starred);
      updateFocusFavorite(button,entity,starred,hasContent);
      const expected=starred?(hasContent?'both':'favorite'):(hasContent?'content':'none');
      assert.equal(button.dataset.focusMark,expected);
      assert.equal(classes.has('is-favorite'),starred);
      assert.equal(button.disabled,false);assert.equal(attrs.get('aria-pressed'),String(starred));
      assert.equal(button.title,(starred?'取消收藏':'收藏')+'「东京铁塔展望台」'+(hasContent?starred?'（含正文）':'（当前有正文）':''));
      if(expected==='none')assert.match(button.innerHTML,/lj-favorite-star/);
      else assert.ok(button.innerHTML.includes('data-place-mark="'+expected+'"'));
      toggleFavoriteInSettings(settings,entity,data);
      assert.ok(effectiveFavoritePlaceIds(settings,data).includes('other'));
    }
  }
  assert.match(mapSource,/toggleFavoriteInSettings\(draft.livingJapanSettings,entity,ui.engine.data\)/);
  assert.doesNotMatch(mapSource,/compactCard\.innerHTML/);
});
test('all map searches attach the mark to the number, keep the name clear and put the full chip and location on the second line',async()=>{
  const metadata=searchMetadata(type,'川崎区');
  for (const rank of [1,12]) {
    assert.equal(searchNumber(rank,false,false),'<span>'+rank+'</span>');
    for (const [favorite,content,state] of [[true,true,'both'],[false,true,'content'],[true,false,'favorite']]) {
      const number=searchNumber(rank,favorite,content);
      assert.ok(number.startsWith('<span>'+rank+'</span><svg'));
      assert.ok(number.includes('data-place-mark="'+state+'"'));
    }
  }
  assert.match(metadata,/lj-place-chip.*繁华街商业杂居大楼.*lj-search-location.*川崎区/);
  for(const location of ['',type])assert.doesNotMatch(searchMetadata(type,location),/lj-search-location/);
  assert.equal(createSearchResultItem({name,displayType:type,adminNodes:[{name:type}]}).metaText,'');
  assert.match(await read('mobile.html'), /url=\.\/portrait\.html/);
  { const template=await read('portrait.html');
    assert.doesNotMatch(template,/\.map\s+svg\s*\{[^}]*position:\s*absolute/);
    assert.match(template,/\.map\s*>\s*svg\s*\{[^}]*position:\s*absolute/);
  }
});
test('directory and region chips attach one square emblem to their final letter for all three states',()=>{
  for(const [favorite,content,kind] of [[true,false,'favorite'],[false,true,'content'],[true,true,'both']]){
    const html=listHeading(type,name,favorite,content);
    assert.doesNotMatch(html,/data-medal-width/);
    assert.match(html,new RegExp('lj-chip-end">楼<svg[^>]+data-place-mark="'+kind+'"'));
    assert.ok(html.indexOf(type.slice(0,-1))<html.indexOf(name));
  }
  assert.doesNotMatch(listHeading(type,name,false,false),/is-marked|data-place-mark/);
  for(const n of [6,14])assert.match(styles,new RegExp('margin-inline-end:\\s*'+n+'px'));
  assert.doesNotMatch(styles,/data-medal-width/);
  assert.match(styles,/height:\s*14px/);
});
test('the manuscript switch is a direct member of the correct right-edge tools',()=>{
  assert.doesNotMatch(mapSource+styles,/data-reading-filter-host/);
  assert.match(mapSource,/desktop\?'\.density7':'\.zoom'/);
  assert.match(mapSource,/desktop\?'beforeend':'afterbegin'/);
  assert.match(mapSource,/aria-label="只看有稿"[^>]+>有稿</);
  assert.match(layout,/top:calc\(var\(--lj-body-top\) \+ 154px \+ var\(--lj-control-gap\)\)/);
  assert.match(layout,/--lj-map-mode-width:46px/);
  assert.match(layout,/\.density7>button\[data-lj-map="reading-filter"\] \{ margin-top:var\(--lj-control-gap\)/);
  assert.match(layout,/top:calc\(4 \* var\(--lj-tab-size\) \+ 1px \+ var\(--lj-map-mode-gap\)\)/);
  assert.doesNotMatch(layout+mapSource,/\.lj-full-back|\.fullmap-return/);
});

test('the recorded search medals retain their archived Round 8 position and ride on their numbered pins in Round 9',async()=>{
  for(const round of ['round8','round9'])for(const layout of ['desktop','portrait','mobile'])for(const mode of ['normal','full'])for(const theme of ['day','night']){
    const scene=`8964-${layout}-${mode}-${theme}-search`;
    const data=JSON.parse(await readFile(new URL(`./fixtures/host-baselines/${round}/${scene}.json`,import.meta.url),'utf8'));
    assert.equal(data.installed_metro,'SDQ20261130.1',scene);
    assert.equal(data.search_complete,true,scene);
    const marked=data.rows.filter(row=>row.mark_rect);
    assert.ok(marked.length>1,scene);
    assert.equal(new Set(marked.map(row=>round==='round9'?row.content_y:row.mark_rect[1])).size,marked.length,scene);
    for(const row of marked){
      const [x,y,width,height]=row.mark_rect,[charX,charY,,charHeight]=row.first_char,[hx,hy,hw,hh]=row.heading_rect;
      if (round==='round9') {
        const [left,top,w,h]=row.number_rect;
        assert.deepEqual([width,height],[12,12],scene);
        assert.ok(Math.abs((x+width/2-left)/w-.14)<.06 && Math.abs((y+height/2-top)/h-.14)<.06,scene);
        assert.ok(row.number_centered && row.medal_visible && row.title_plain,scene);
        continue;
      }
      assert.ok(x>=hx-.15&&y>=hy-.15&&x+width<=hx+hw+.15&&y+height<=hy+hh+.15,scene+' '+row.id);
      assert.ok(Math.abs(charX-(x+width)-4)<=.2,scene+' '+row.id);
      assert.ok(Math.abs(y+height/2-(charY+charHeight/2))<=2.5,scene+' '+row.id);
    }
  }
});

test('a compact map leaves room for the expanded tools and restores the chosen height when they close',()=>{
  let resized, toolsBottom=0, modesGap=5, rosterHeight=0;
  const handlers=new Map(),attrs=new Map(),observed=new Set(),windowEvents=new Map(),gestures=[];
  const view={getComputedStyle:()=>({bottom:toolsBottom+"px",getPropertyValue:()=>modesGap+"px"}),addEventListener:(key,fn)=>windowEvents.set(key,fn),removeEventListener:key=>windowEvents.delete(key),ResizeObserver:class{
    constructor(fn){resized=fn} observe(node){observed.add(node)} disconnect(){}
  }};
  const handle={style:{},setAttribute:(k,v)=>attrs.set(k,v),addEventListener:(k,v)=>handlers.set(k,v),removeEventListener(){},remove(){},focus(){}};
  const page={ownerDocument:{defaultView:view,createElement:()=>handle},appendChild(){},clientHeight:820,classList:{add(){},remove(){}},
    getBoundingClientRect:()=>({height:820}),style:{gridTemplateRows:'',setProperty(){},removeProperty(){}}};
  const level={offsetTop:0,offsetHeight:35},zoom={offsetHeight:129};
  const map={querySelector:s=>s==='.zoom'?zoom:level,getBoundingClientRect:()=>({height:parseFloat(page.style.gridTemplateRows)||319})};
  const state={mobile:180},split=mountMapSplitter({page,map,feed:{classList:{contains:()=>false}},state,layout:'mobile',getMinMapHeight:()=>rosterHeight,onResizeGesture:(active,commit=true)=>gestures.push([active,commit])});
  assert.equal(parseFloat(page.style.gridTemplateRows),180);
  assert.ok(observed.has(level));
  rosterHeight=325;resized();
  assert.equal(parseFloat(page.style.gridTemplateRows),325);
  assert.equal(state.mobile,180);
  rosterHeight=0;resized();
  assert.equal(parseFloat(page.style.gridTemplateRows),180);
  level.offsetHeight=137;resized();
  assert.equal(parseFloat(page.style.gridTemplateRows),271);
  assert.equal(attrs.get('aria-valuemin'),'271');
  toolsBottom=13;resized();
  assert.equal(parseFloat(page.style.gridTemplateRows),284);
  modesGap=8;resized();
  assert.equal(parseFloat(page.style.gridTemplateRows),287);
  modesGap=5;toolsBottom=0;resized();
  assert.equal(state.mobile,180);
  level.offsetHeight=35;resized();
  assert.equal(parseFloat(page.style.gridTemplateRows),180);
  handlers.get('keydown')({key:'Home',preventDefault(){},stopPropagation(){}});
  assert.equal(state.mobile,169);
  assert.deepEqual(gestures,[]);
  const down=()=>handlers.get('pointerdown')({button:0,pointerId:4,clientY:170,stopPropagation(){}});
  down();
  windowEvents.get('pointermove')({pointerId:4,clientY:195});
  windowEvents.get('pointermove')({pointerId:4,clientY:201});
  windowEvents.get('pointerup')({pointerId:88});
  assert.deepEqual(gestures,[[true,true]]);
  windowEvents.get('pointercancel')({pointerId:4});
  assert.equal(state.mobile,200);
  down();windowEvents.get('blur')();
  down();split.finishDrag();
  assert.deepEqual(gestures,[[true,true],[false,true],[true,true],[false,true],[true,true],[false,false]]);
  assert.equal(windowEvents.has('pointermove'),false);
  split.destroy();
});
