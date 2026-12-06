import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createBaselineEngine} from '../src/baseline.js';
import {createLivingAreaExpansion, renderLivingAreaExpansion} from '../src/living-area-expansion.js';
import {flattenPromptProse} from '../src/prompt-prose.js';
import {renderRegionalTn, tnLeafChoices, TN_NINE_TIER_ORDER} from '../src/tn-auto-regional.js';

const runtime = JSON.parse(await readFile(new URL('../data/empty-runtime.json', import.meta.url),'utf8'));
const engine = createBaselineEngine(runtime);

test('05 各篇原稿保持原始换行，只在输出中压平，空栏自动略过，其他包装仍可选', () => {
  const body = '\r\n  段甲\r\n \t\r\n\r\n段乙\r\n';
  assert.equal(flattenPromptProse(body),'段甲\n段乙');
  const item = {id:'e',layer:'EV',body,displayName:'冬至'};
  const output = engine.assemblePrompt([item],'background');
  assert.ok(output.startsWith('<background_element>\n\n> ' + runtime.wrappers.background.top));
  assert.ok(output.endsWith(runtime.wrappers.background.bottom + '\n\n</background_element>'));
  assert.equal(output.match(/^## .+$/gm).join(), '## 节俗与活动参考');
  assert.match(output, /### 【冬至】\n段甲\n段乙\n\n<\/material>/);
  assert.ok(engine.assemblePrompt([item],'brief').includes(runtime.wrappers.brief.top));
  assert.equal(item.body,body);
  assert.equal(engine.assemblePrompt([],'background'),'');
});

test('06 正式 102 叶逐一归入九层，个人新增叶排在最后；独立晴字不误认晴海', () => {
  assert.deepEqual(TN_NINE_TIER_ORDER.map(tier => tier.length),[1,27,1,9,11,10,11,6,26]);
  const ordered = TN_NINE_TIER_ORDER.flat();
  assert.deepEqual(new Set(ordered),new Set(tnLeafChoices(engine.data.materialLibrary).map(c=>c.id)));
  const items = ['personal', ...[...ordered].reverse()].map(categoryId=>({categoryId,body:categoryId}));
  assert.deepEqual(renderRegionalTn(items).split('\n').map(line=>line.slice(2)),[...ordered,'personal']);
  assert.equal(engine.parseWeatherState('2014年5月2日 14:00 晴 龟户天神社').type,'clear');
  assert.equal(engine.parseWeatherState('晴海码头'),null);
});

test('07–08 同一栋楼的专属、挂点、同类、名单依次进入当前地点；全国词条和日期节点各归其栏', () => {
  const mall={id:'04025',name:'测试商厦',summary:'首层临街。',kind:'facility',related:[]};
  const shop={id:'04026',name:'书肆',displayType:'书店',related:[{kind:'within',id:mall.id}]};
  const small={id:'04027',name:'站前街',livingAreaRole:'small',summary:'毗邻车站。',related:[{kind:'contains',id:mall.id}]};
  mall.related.push({kind:'contains',id:shop.id},{kind:'within',id:small.id});
  const data={canonicalPlaceContexts:{rows:Object.fromEntries([mall,shop,small].map(x=>[x.id,x])),aliases:{},adminNodes:{}},
    materialLibrary:{categories:{commercial:{name:'综合商厦'},spa:{name:'传统钱汤'}}}};
  const plan=createLivingAreaExpansion(data,[mall.id],{masterEnabled:true});
  const items=[
    {id:'e',placeExclusive:true,placeId:mall.id,layer:'EX',displayName:'冬季抽选',conditions:{startDate:'12-15',endDate:'12-26'},body:'抽选资料。'},
    {id:'g',materialFragmentId:'g',layer:'IN',categoryId:'commercial',body:'通用一。\n\n通用二。'},
    {id:'h',materialFragmentId:'h',layer:'IN',categoryId:'commercial',body:'通用三。'},
    {id:'w',materialFragmentId:'w',layer:'TN',body:'藤棚花开。',promptHeading:{mode:'none',title:''}},
    {id:'b',materialFragmentId:'b',layer:'EX',body:'街区现场。',displayName:'市集'},
    {id:'z',materialFragmentId:'z',layer:'IN',categoryId:'spa',displayName:'传统钱汤',body:'浴池资料。'},
  ];
  const selected=['g','h','w','b','z'].map(id=>({packageId:id,entityId:id==='b'?small.id:mall.id,attached:id!=='z',keyword:id==='w'||id==='z',typeReference:['g','h'].includes(id)}));
  const output=renderLivingAreaExpansion(data,plan,items,{diagnostics:{selected}});
  assert.match(output.directText,/首层临街。\n- \[冬季抽选\]：抽选资料。\n- 藤棚花开。\n- \[同类参考 · 综合商厦\]：通用一。\n通用二。\n通用三。\n- 下辖地点：\n  - 书店：书肆/u);
  assert.match(output.nearbyText,/### 【站前街】（所属片区）\n毗邻车站。\n- \[市集\]：街区现场。/u);
  const full=engine.assemblePrompt(items,'background',[],{},output,{selected},[],['### 【12月24日 · 日期关联参考】\n- [活动]：预览']);
  assert.equal(full.split('藤棚花开。').length,2);
  assert.ok(full.indexOf('传统钱汤】（同类场所通用参考）') < full.indexOf('## 关联街区与周边'));
  assert.match(full,/## 节俗与活动参考\n### 【12月24日 · 日期关联参考】/);
  assert.doesNotMatch(full,/## 时令与气候|- 内部场所：|- 其他：/);
});
