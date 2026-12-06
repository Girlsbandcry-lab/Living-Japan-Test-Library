import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {narrowFrameGeometry} from '../src/app.js';
import {createPlaceMaterialNavigation} from '../ui/place-material-navigation.js';
import {createContextReturn} from '../ui/context-return.js';

test('390 像素竖窗切到手机布局，340 以上按真实尺寸排版，再拉宽可恢复', () => {
  for (const [shell,windowLayout,scale] of [[444,'portrait',1],[390,'mobile',1],[360,'mobile',1],[340,'mobile',1],[320,'mobile',318/340],[444,'portrait',1]]) {
    const box=narrowFrameGeometry('portrait',shell,shell-2,shell*2-2);
    assert.equal(box.windowLayout,windowLayout);
    assert.equal(box.scale,scale);
    assert.ok(Math.abs(box.width*scale-(shell-2))<.01);
  }
  assert.equal(narrowFrameGeometry('mobile',430,428,770).windowLayout,'mobile');
});

const controller=await readFile(new URL('../ui/controller.js',import.meta.url),'utf8');
const method=controller.slice(controller.indexOf('  async showPage('),controller.indexOf('  async displayPage(')).trim().replace(/,$/,'');
function editorTrip() {
  const draft={active:true, bindings:[{categoryId:'test-category'}],materials:{pending:['second']}};
  const calls={reader:0,place:0},state={page:'package',placeEditor:draft,placeMaterialReturn:{draft}};
  const ui={layout:'desktop',state,reader:{allow:true,async leave(){calls.reader++;return this.allow;},suspend(){}},
    placeEditor:{suspend(){},async requestLeave(){calls.place++;return false;}},displayPage(page){return page===state.page;}};
  Object.assign(ui,createPlaceMaterialNavigation(ui));
  ui.showPage=runInNewContext('({'+method+'}).showPage',{ui,pageIds:{region:true,package:true,map:true},modules:{},closeStoryPeek(){}});
  const back=createContextReturn(ui);
  return {ui,back,calls,draft,state};
}
for(const choice of ['顶栏地区','借道返回条'])test(choice+'回到同一份挂接草稿，只检查词条自己的修改',async()=>{
  const {ui,back,calls,state,draft}=editorTrip();
  const original=globalThis.document;
  globalThis.document={body:{dataset:{}},querySelectorAll:()=>[]};
  const turn=()=>choice==='顶栏地区'?ui.showPage('region',{fromTopNav:true}):back.triggerContextReturn();
  try {
    ui.reader.allow=false;
    assert.equal(await turn(),false);assert.equal(state.page,'package');assert.equal(state.placeMaterialReturn.draft,draft);
    ui.reader.allow=true;
    assert.equal(await turn(),true);assert.equal(state.page,'region');assert.equal(state.placeEditor,draft);
    assert.deepEqual(draft.materials.pending,['second']);assert.equal(state.placeMaterialReturn,undefined);
    assert.deepEqual(calls,{reader:2,place:0});
  } finally {if(original===undefined)delete globalThis.document;else globalThis.document=original;}
});
test('借道期间改去地图仍走地点草稿离开确认',async()=>{
  const {ui,calls,state,draft}=editorTrip();
  assert.equal(await ui.showPage('map',{fromTopNav:true}),false);assert.equal(calls.place,1);assert.equal(state.placeEditor,draft);
});


test('顶栏诊断使用带出筛选，专用入口及原路返回保留各自选择',async()=>{
  let resets=0;
  const ui={state:{page:'region'}, reader:{async leave(){return true;},suspend(){}},displayPage(){return true;}};
  const modules={diagnostic:{prepareTopNavResults(){resets++;}}};
  const showPage=runInNewContext('({'+method+'}).showPage',{ui,pageIds:{region:true,diagnostic:true},modules,closeStoryPeek(){}});
  await showPage('diagnostic',{fromTopNav:true});
  assert.equal(resets,1);
  await showPage('diagnostic',{fromTopNav:true});
  await showPage('region',{fromTopNav:true});
  await showPage('diagnostic');
  for (const entry of [{chatPreview:true},{calendarTrial:{}}]) {
    await showPage('region',{fromTopNav:true});
    await showPage('diagnostic',{fromTopNav:true,...entry});
  }
  assert.equal(resets,1);
});

const template = name => readFile(new URL('../ui/'+name,import.meta.url),'utf8');
test('五个横版工具栏分别提供锁与设置，仅地图允许退出全图',async()=>{
  const source=await template('desktop.html');
  const headers=[...source.matchAll(/<header class="top7">([\s\S]*?)<\/header>/g)].map(m=>m[1]);
  assert.equal(headers.length,5);
  for (const [i,header] of headers.entries()) {
    assert.equal(header.includes('title="进入全地图"'),i===0);
    assert.match(header,/<use href="#lj-theme7"\/><\/svg>日夜/);
    assert.match(header,/<use href="#lj-settings7"\/><\/svg>设置/);
    assert.match(header,/class="lj-lock-open"/);assert.match(header,/class="lj-lock-closed"/);
  }
  assert.doesNotMatch(source,/class="(?:close7|lj-search-fold7)"/);
  assert.doesNotMatch(await template('map.js'),/panelCollapsed|lj-side-handle|fold-panel|open-panel/);
});
