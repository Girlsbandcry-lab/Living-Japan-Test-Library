import test from 'node:test';
import assert from 'node:assert/strict';
import { jumpLabel } from '../ui/jump-label.js';
import { weatherSummary } from '../ui/area-weather.js';
import { placeReaderSections } from '../ui/place-reader-sections.js';
import { renderExpansionQuickviewInner } from '../ui/place-expansion-settings.js';
import { currentDisabledScopes } from '../ui/diagnostic-disabled.js';
import { mountDiagnostics } from '../ui/diagnostics.js';
import { createAnchorViews } from '../src/cast-anchor-modal-views.js';
import { materialScopedSwitchId } from '../src/material-library.js';
import { readingAction } from '../src/place-reading.js';

test('五页之间按顶栏位置决定方向，同页和无所属页面的动作不加斜箭头',()=>{
  const pages=['map','region','package','diagnostic','settings'];
  for(const [i,source] of pages.entries())for(const [j,target] of pages.entries()){
    assert.equal(jumpLabel(source,target,'查看'),j<i?'↖ 查看':j>i?'查看 ↗':'查看');
  }
  assert.equal(jumpLabel('chat','map','地图选点'),'地图选点');
  assert.equal(jumpLabel('region',undefined,'展开'),'展开');
});

test('阅读窗随来源变向，地区天气、设置诊断和角色据点按各自目标标示',()=>{
  const html=page=>placeReaderSections({id:'store'},{entries:[],fragments:[]},'',true,{state:{page},bridge:{}});
  assert.match(html('map'),/>管理挂接 ↗</u);
  assert.match(html('diagnostic'),/>↖ 管理挂接</u);
  assert.match(html('region'),/>管理挂接</u);
  assert.equal(readingAction({hasProse:true,chars:4,indepCount:1,genCount:1},false).text,'阅读正文 4字 · 词条 1/1');
  const weather=weatherSummary({id:'a',name:'甲',local:true,sources:[{id:'a'}],realm:{calendarBase:'gregorian'}});
  assert.match(weather,/>查看词条 ↗</u);
  assert.match(renderExpansionQuickviewInner({}),/>↖ 查看诊断</u);
  const views=createAnchorViews({modalState:{origin:'settings'},tip:s=>s});
  assert.match(views.renderManualEditBodyAndFoot().body,/>↖ 地图选点</u);
});

test('诊断区分阅读、定位和开关，手挂切片指向本片，不切换开关',async t=>{
  const rows=currentDisabledScopes({layers:{TN:false},placeSwitches:{a:false}});
  assert.equal(rows.find(r=>r.kind==='common').action,'查看开关 ↗');
  assert.equal(rows.find(r=>r.kind==='point').action,'↖ 查看开关');

  const boxes={},events={},classes=new Set(),calls=[];
  const field={isConnected:true,getClientRects:()=>[{}],scrollIntoView(){},focus(){calls.push('focus');},
    classList:{add:name=>classes.add(name),remove:name=>classes.delete(name)}};
  const box=()=>({addEventListener:(name,listener)=>{events[name]=listener;},querySelector:()=>null});
  globalThis.document={getElementById:id=>boxes[id]??=box(),
    querySelectorAll:selector=>{calls.push(selector);return [field];}};
  globalThis.CSS={escape:text=>text};
  t.after(()=>{delete globalThis.document;delete globalThis.CSS;});
  const record={status:'expanded',packageIds:['shop','word'],diagnostics:{placeMatch:{directPlaceIds:['a']},
    emittedPlaces:[{placeId:'a',displayName:'甲',hasBody:true}]}};
  const packages=[{id:'shop',displayName:'甲',placeId:'a',layer:'IN'},
    {id:'word',displayName:'乙',materialFragmentId:'word-fragment',layer:'TN'}];
  mountDiagnostics({layout:'desktop',state:{},esc:text=>text,engine:{data:{packages}},
    bridge:{session:{runtime:{readDiagnosticRecord:()=>record}},catalog:{get:id=>({id,name:id})}},
    locateMaterialNode:async id=>{calls.push(id);return true;}});
  const html=boxes.check11Content.innerHTML;
  assert.match(html,/data-lj-diag-place="a"[^>]*>↖ 查看地点</u);
  assert.match(html,/data-lj-diag-fix="material-read" data-package-id="word">↖ 查看词条</u);
  assert.match(html,/data-lj-diag-package="word">阅读正文</u);
  let tick;
  t.mock.method(globalThis,'setTimeout',(fn,delay)=>{assert.equal(delay,1600);tick=fn;});
  const button={dataset:{ljDiagGroup:materialScopedSwitchId('word')}};
  await events.click({target:{closest:s=>s.includes('[data-lj-diag-group]')?button:null}});
  assert.deepEqual(calls,['word','.lj-mat-card[data-package-id="word"] [data-material-toggle]','focus']);
  assert.ok(classes.has('lj-purpose-target'));
  tick();
  assert.ok(!classes.has('lj-purpose-target'));
});
