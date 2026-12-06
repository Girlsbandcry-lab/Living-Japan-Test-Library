import test from 'node:test';
import assert from 'node:assert/strict';
import {createLivingAreaExpansion, renderLivingAreaExpansion} from '../src/living-area-expansion.js';
import {completePlaceNames} from '../src/place-surface-names.js';
import {createCanonicalContextPreparer} from '../src/place-identities.js';

const poi = (id, name, extra = {}) => ({id, name, kind:'poi', related:[], ...extra});
function contains(parent, ...children) {
  for (const child of children) {
    parent.related.push({kind:'contains', id:child.id});
    child.related.push({kind:'within', id:parent.id});
  }
}
function expand(focus, rows, options = {}, settings = {}) {
  const data = {canonicalPlaceContexts:{rows:Object.fromEntries(rows.map(row=>[row.id,row])), aliases:{}, adminNodes:{}}};
  const plan = createLivingAreaExpansion(data,[focus.id],{masterEnabled:true, peerQuotaScene:'uniform', peerUniformQuota:20,
    placeExpansion:{members:'all', memberLimit:60, memberPerCategory:20, memberSummaries:20, peerLimit:60, showOmitted:true, ...options},
    ...settings}, {random:()=>0});
  return renderLivingAreaExpansion(data,plan,[],{diagnostics:{selected:[]}});
}
function venueList(owner, names) {
  const rows = names.map((name,i)=>poi('shop'+i,name));
  contains(owner,...rows);
  return expand(owner,[owner,...rows]).directText;
}

test('筑地的馆内尾缀、合法门牌和正式机构名，显示与原始激活名各自正确',()=>{
  const owner=poi('04G4C','筑地市场',{kind:'facility', originalName:'築地市場'});
  const sushi=poi('04G4K','寿司大 旧築地市場店');
  const names=['角山 旧築地市場場内店','佃林 (旧築地市場店)','高砂屋よせ物店 築地市場内店',
    '鱼河岸水神社 筑地市场遥拜所','老字号 筑地市场本店','日本桥 筑地市场出入口','カフェ・ド・ランブル 築地市場売店',
    '鱼屋(3-5-4) 築地市場店','森屋（元築地市場本店）','筑地市场 筑地市场店'];
  const rows=names.map((name,i)=>poi('shop'+i,name));
  contains(owner,sushi,...rows);
  const output=expand(owner,[owner,sushi,...rows]);
  assert.doesNotMatch(output.directText,/旧築地市場|場内店|内店|市場売店|元築地/);
  for(const name of ['寿司大','角山','佃林','高砂屋よせ物店','鱼河岸水神社 筑地市场遥拜所','老字号 筑地市场本店',
    '日本桥 筑地市场出入口','カフェ・ド・ランブル','鱼屋(3-5-4)','森屋','筑地市场 筑地市场店']) assert.ok(output.directText.includes(name),name);
  assert.equal(sushi.name,'寿司大 旧築地市場店');
  assert.deepEqual(completePlaceNames(sushi),['寿司大 旧築地市場店']);
});

test('百货商厦原序、倒装及无店字尾缀，车站异体及仅供比对的原名',()=>{
  const owner=poi('0484Z','银座三越',{kind:'facility'});
  const output=venueList(owner,['備長 三越銀座店','GODIVA 三越银座','栗饼（銀座三越Ｂ２Ｆ店）','日本桥三越店',
    '小社 银座三越纪念碑','GODIVA三越银座','A 三越银座']);
  for(const name of ['備長','GODIVA','栗饼','日本桥三越店','小社 银座三越纪念碑','GODIVA三越银座','A']) assert.ok(output.includes(name),name);
  assert.doesNotMatch(output,/銀座三越Ｂ|三越銀座店|GODIVA 三越/);
  const station=poi('stat','市中心站',{kind:'station',searchAliases:['中央駅'],originalName:'中央停車場'});
  const trains=venueList(station,['报亭 中央站構内売店','书屋 中央停車場店','café (市中心站店)']);
  assert.doesNotMatch(trains,/構内売店|停車場店|市中心站店/);
  assert.deepEqual(completePlaceNames(station),['市中心站','中央駅']);
});

test('同馆去重后配额仍能取两家，只有一家时无虚假遗漏，介绍与诊断一致',()=>{
  const market=poi('04G4C','筑地市场',{kind:'facility'});
  const extra={type:'茶叶海苔与渍物干货铺'};
  const long=poi('L','築地 林屋海苔店 旧築地市場店',extra), short=poi('S','林屋海苔店',extra), third=poi('T','山本商店 旧築地市場店',extra);
  contains(market,long,short);
  const limits={memberLimit:2, memberPerCategory:2};
  const out=()=>expand(market,[market,long,short,third],limits);
  function verify(result,ids) {
    assert.equal((result.directText.match(/林屋海苔店/gu)||[]).length,1);
    assert.doesNotMatch(result.directText,/还有未列出|築地 林屋/);
    const section=result.sections.find(s=>s.layer==='in');
    assert.deepEqual(new Set(section.outputIds),new Set(ids));
    assert.equal(result.outputContexts.find(r=>r.isFocus).lists[0].count,ids.length);
  }
  verify(out(),[short.id]);
  contains(market,third); verify(out(),[short.id,third.id]);
  long.summary='实际介绍'; const intro=out(); verify(intro,[long.id,third.id]);
  assert.match(intro.directText,/林屋海苔店：实际介绍/);
  assert.deepEqual(intro.sections.find(s=>s.layer==='in').introductionIds,[long.id]);
});

test('同馆邻店收短，片区补位、跨馆名称和街区邻店仍保留具体地名',()=>{
  const area=poi('area','银座七丁目',{livingAreaRole:'small'}), mall=poi('mall','银座三越',{kind:'facility'});
  const focus=poi('focus','一层甜点屋'), near=poi('near','同馆咖啡 銀座三越店');
  const cross=poi('cross','跨馆咖啡 銀座三越店'), street=poi('street','花店 银座七丁目店');
  contains(area,mall,cross,street); contains(mall,focus,near);
  const output=expand(focus,[area,mall,focus,near,cross,street]);
  assert.ok(output.directText.includes('同馆咖啡'));
  assert.doesNotMatch(output.directText,/同馆咖啡 銀座三越店/);
  assert.match(output.directText,/花店 银座七丁目店/);
  assert.match(output.directText,/跨馆咖啡 銀座三越店/);
  // A second spatial link can return a tenant as an area fallback after it missed the members quota.
  contains(area,near); focus.summary='优先列入楼内名单';
  const dual=expand(mall,[area,mall,focus,near,cross,street],{memberLimit:1,containerPeers:true});
  assert.match(dual.directText.split('- 附近场所：')[1],/同馆咖啡 銀座三越店/);
});

test('未知品牌前缀及不同业态的冠词名称各保留自己的门店',()=>{
  const owner=poi('v','筑地市场',{kind:'facility'}), rows=[poi('X','林屋海苔店',{type:'海苔铺'}),
    poi('Y','别家 林屋海苔店 旧築地市場店',{type:'海苔铺'}),poi('Z','築地 林屋海苔店 旧築地市場店',{type:'食堂'})];
  contains(owner,...rows);
  const text=expand(owner,[owner,...rows]).directText;
  assert.match(text,/别家 林屋海苔店/); assert.match(text,/築地 林屋海苔店/);
  assert.equal((text.match(/林屋海苔店/gu)||[]).length,3);
});

test('真实请求加载步骤按去重后的馆内容量，必要时读取片区补齐',async()=>{
  const area=poi('10000','街区',{livingAreaRole:'small'}), mall=poi('10001','筑地市场',{kind:'facility'}), focus=poi('10002','附近的店');
  const short=poi('10003','林屋海苔店'), long=poi('10004','築地 林屋海苔店 旧築地市場店'), outside=poi('10005','街口外店');
  contains(area,mall,outside); contains(mall,focus,short,long);
  const rows=Object.fromEntries([area,mall,focus,short,long,outside].map(row=>[row.id,row]));
  const data={};
  const prep=await createCanonicalContextPreparer({data,index:{canonicalPlaces:{},runtimeSource:{kind:'overture'}},catalog:{
    resolveRequestPlace:async id=>rows[id],
    requestPeerRows:async ids=>ids.map(id=>rows[id]),
  }});
  const plan=await prep.prepareRequest([], {masterEnabled:true,peerQuotaScene:'uniform',peerUniformQuota:2,
    placeExpansion:{peerLimit:2,members:'off',showOmitted:true}},
    {engine:{data},calendarTrial:true,focusPlaceId:focus.id});
  const result=renderLivingAreaExpansion(data,plan.livingExpansion,[],{diagnostics:{selected:[]}});
  assert.deepEqual(new Set(result.sections.find(s=>s.layer==='out').outputIds),new Set([short.id,outside.id]));
  assert.doesNotMatch(result.directText,/还有未列出/);
});
