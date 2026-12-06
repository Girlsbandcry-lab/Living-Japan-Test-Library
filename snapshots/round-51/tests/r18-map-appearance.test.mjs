import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {mapPalette,capitalMapPalette} from '../src/map-palette.js';
import {searchNumber} from '../ui/place-heading.js';
import {livingAreaFitFrame} from '../ui/map.js';

const css=readFileSync(new URL('../ui/runtime.css',import.meta.url),'utf8');
const controller=readFileSync(new URL('../ui/controller.js',import.meta.url),'utf8');
const block=(selector,sheet=css)=>sheet.slice(sheet.indexOf(selector+'{')).split('}')[0];

test('琉璃靛青搜索针在全国与首都圈共用日夜外边、内环与光晕，列表角标可与三位数并存',()=>{
  for(const [theme,expected] of Object.entries({
    day:['#234B82','#C84B31','#FBF9F4','#FFFDF8','rgba(255, 255, 255, 0.26)','rgba(35, 75, 130, 0.14)'],
    night:['#3B78C8','#E05A3F','#0B1421','#0B1421','rgba(195, 224, 255, 0.38)','rgba(59, 120, 200, 0.22)']
  })){
    for(const palette of [mapPalette(theme),capitalMapPalette(theme)]){
      assert.deepEqual([palette.searchPin,palette.searchPinActive,palette.searchPinRim,palette.searchPinActiveRim,palette.searchPinInnerRim,palette.searchClusterAura],expected);
    }
    assert.ok(css.includes('--search-pin-solid: '+expected[1]));
  }
  for(const n of [1,12,123]){
    const html=searchNumber(n,true,true);
    assert.equal(html.includes('lj-search-three-digits'),n===123);
    assert.ok(html.includes('>'+n+'</span>') && html.includes('data-place-mark="both"'));
  }
});

test('页目少于五页随页数分栏，普通、悬停、选中与键盘焦点都有自身样式',()=>{
  const drawer='body[data-layout] .lj-map-page-drawer';
  const defaults=block(drawer);
  assert.ok(defaults.includes('--lj-page-columns:5'));
  assert.ok(defaults.includes('repeat(var(--lj-page-columns),minmax(0,1fr))'));
  for(const n of [2,3,4])assert.ok(block(drawer+':has(>:nth-child('+n+'):last-child)').includes('--lj-page-columns:'+n));
  for(const setting of ['appearance:none','border-radius:5px','background:transparent','border:1px solid transparent'])assert.ok(block(drawer+'>button').includes(setting));
  assert.ok(block(drawer+'>button:hover').includes('border-color:var(--control-line)'));
  assert.ok(block(drawer+'>button[aria-current="page"]').includes('border-color:var(--accent)'));
  assert.ok(block(drawer+'>button:focus-visible').includes('outline:1px solid'));
});

test('小日历以当次宽度下的真实高度在首开、长地名和阅读切换时夹进视口',()=>{
  const code=controller.match(/function positionStoryPeek\([^]*?\n\}/)[0];
  for(const [layout,winWidth,winHeight,bodyHeight,reading] of [
    ['desktop',1150,760,180,false],['desktop',1150,760,580,false],
    ['portrait',700,550,710,false],['mobile',320,465,920,false],['desktop',1150,760,800,true]
  ]){
    const width=Math.min(reading?540:460,winWidth-16);
    const heightCap=reading?Math.min(680,winHeight-20):winHeight-16;
    const storyPeekNode={style:{},querySelector:()=>reading,get offsetHeight(){
      assert.equal(this.style.width,width+'px');
      assert.equal(this.style.maxHeight,heightCap+'px');
      return Math.min(bodyHeight,heightCap);
    }};
    const scope={layout,isStoryPeekOpen:()=>true,storyPeekNode,peekAnchorRect:{width:30,height:24,left:winWidth-35,bottom:winHeight-35},
      window:{innerWidth:winWidth,innerHeight:winHeight}};
    runInNewContext(code+'\npositionStoryPeek()',scope);
    const {left,top}=storyPeekNode.style;
    assert.ok(parseFloat(left)>=8 && parseFloat(left)+width<=winWidth-8);
    assert.equal(parseFloat(top),winHeight-storyPeekNode.offsetHeight-8);
  }
});

test('窄窗卡片和路线展开时搜索区能读两条完整结果，扩高后由图钉和底卡的实测位置限高',()=>{
  function declarations(selector) {
    const escaped=selector.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const match=css.match(new RegExp(escaped+'\\s*\\{([^}]*)\\}'));
    assert.ok(match,'找不到规则 '+selector);
    return Object.fromEntries(match[1].trim().split(';').filter(Boolean).map(entry=>{
      const colon=entry.indexOf(':');
      return [entry.slice(0,colon).trim(),entry.slice(colon+1).replace(/!important\s*$/,'').trim()];
    }));
  }
  const full='body[data-layout] #fullMapCanvas .search-results';
  const panel=declarations('body:is([data-layout="portrait"],[data-layout="mobile"]) #fullMapCanvas .search-results');
  const rowHeight=parseFloat(declarations(full+' [data-map-search-row]').height);
  const header=parseFloat(declarations(full+' .lj-search-status').height);
  const footer=parseFloat(declarations('body[data-layout] .lj-map-pager').height);
  const frame=2*parseFloat(panel.border);

  // Evaluate the shipping CSS declaration, with the measured canvas and overlay coordinates.
  function measure(height,sky,marker) {
    const variables={'--lj-fullmap-sky-h':sky,'--lj-search-marker-top':marker};
    function length(value) {
      const expression=value.replace(/var\((--[\w-]+)/g,"variable('$1'")
        .replace(/([\d.]+)cqh\b/g,(_,n)=>String(Number(n)*height/100))
        .replace(/([\d.]+)px\b/g,'$1');
      return runInNewContext(expression,{min:Math.min,max:Math.max,calc:n=>n,
        variable:(key,fallback)=>variables[key]??(panel[key]?length(panel[key]):fallback)});
    }
    const maxHeight=length(panel['max-height']);
    return {height:maxHeight,bottom:length(panel.top)+maxHeight,rows:Math.floor((maxHeight-header-footer-frame)/rowHeight)};
  }
  const narrow=measure(521,353,218);
  assert.ok(narrow.rows>=2,'窄窗能读完整结果的行数为 '+narrow.rows);
  const tall=measure(1000,700,446);
  assert.ok(tall.height>310,'高窗仍在 310px 截停');
  for(const [sky,marker] of [[353,218],[353,172],[283,419]]) {
    const {bottom}=measure(900,sky,marker);
    const clearance=Math.min(sky,marker)-bottom;
    assert.ok(clearance>=1 && clearance<=12,'搜索框底边与最近边界之间的距离为 '+clearance);
  }
});

test('可见的回上一视野按钮在缩放工具左侧独立参与地图避让，收起后释放矩形', () => {
  for (const id of ['ljMapPage','mapPage']) {
    let shown = false;
    const zoom = {getBoundingClientRect: () => ({left:280,right:300,top:0,bottom:100})};
    const back = {getBoundingClientRect: () => ({left:200,right:276,top:20,bottom:49})};
    const page = {id,querySelectorAll(selectors) {
      return shown && selectors.includes('.lj-map-view-back:not([hidden])') ? [zoom,back] : [zoom];
    }};
    const surface = {closest: () => page,getBoundingClientRect: () => ({left:0,top:0,width:300,height:100})};
    const fit = () => livingAreaFitFrame(surface,300,100,300,100);
    const free = fit();
    assert.equal(free.width,280);
    shown = true;
    const withAction = fit();
    assert.ok(withAction.x + withAction.width / 2 <= 200);
    shown = false;
    assert.deepEqual(fit(),free);
  }
});

test('竖版普通地图为整条分隔手柄及触屏接触半径让位',()=>{
  let touch=false;
  const separator={matches:s=>s==='.lj-map-splitter',getBoundingClientRect:()=>({left:0,right:390,top:307,bottom:331})};
  const page={id:'mapPage',ownerDocument:{defaultView:{matchMedia:()=>({matches:touch})}},
    querySelectorAll:s=>s.includes('.lj-map-splitter')?[separator]:[]};
  const surface={closest:()=>page,getBoundingClientRect:()=>({left:0,top:0,width:390,height:319})};
  const fit=()=>livingAreaFitFrame(surface,390,319,390,319);
  assert.equal(fit().height,307);
  touch=true;assert.equal(fit().height,298);
});
