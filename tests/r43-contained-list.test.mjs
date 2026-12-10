import test from 'node:test';
import assert from 'node:assert/strict';
import {createLivingAreaExpansion, renderLivingAreaExpansion} from '../src/living-area-expansion.js';
import {completePlaceNames} from '../src/place-surface-names.js';
import {createCanonicalContextPreparer} from '../src/place-identities.js';
import {pointTypeIndex} from '../src/metro-point-categories.js';

const poi = (id, name, extra = {}) => ({id, name, kind:'poi', related:[], ...extra});
function contains(parent, ...children) {
  for (const child of children) {
    parent.related.push({kind:'contains', id:child.id});
    child.related.push({kind:'within', id:parent.id});
  }
}
function expand(focus, rows, options = {}, settings = {}, materialLibrary) {
  const data = {materialLibrary,canonicalPlaceContexts:{rows:Object.fromEntries(rows.map(row=>[row.id,row])), aliases:{}, adminNodes:{}}};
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
  assert.doesNotMatch(output.directText,/旧築地市場|場内店|内店|市場売店/);
  for(const name of ['寿司大','角山','佃林','高砂屋よせ物店','鱼河岸水神社 筑地市场遥拜所','老字号 筑地市场本店',
    '日本桥 筑地市场出入口','カフェ・ド・ランブル','鱼屋(3-5-4)','森屋（元築地市場本店）','筑地市场 筑地市场店']) assert.ok(output.directText.includes(name),name);
  assert.equal(sushi.name,'寿司大 旧築地市場店');
  assert.deepEqual(completePlaceNames(sushi),['寿司大 旧築地市場店']);
});

test('百货商厦原序、倒装及无店字尾缀，车站异体及仅供比对的原名',()=>{
  const owner=poi('0484Z','银座三越',{kind:'facility'});
  const output=venueList(owner,['備長 三越銀座店','GODIVA 三越银座','栗饼（銀座三越Ｂ２Ｆ店）','日本桥三越店',
    '小社 银座三越纪念碑','GODIVA三越银座','A 三越银座']);
  for(const name of ['備長','GODIVA','栗饼','日本桥三越店','小社 银座三越纪念碑','GODIVA三越银座','A 三越银座']) assert.ok(output.includes(name),name);
  assert.doesNotMatch(output,/銀座三越Ｂ|三越銀座店|GODIVA 三越/);
  const station=poi('stat','市中心站',{kind:'station',searchAliases:['中央駅'],originalName:'中央停車場'});
  const trains=venueList(station,['蓝鸟 中央站構内売店','绿野 中央停車場店','Lilas (市中心站店)','书屋 中央站店','café 市中心站店']);
  assert.doesNotMatch(trains,/構内売店|停車場店|Lilas \(/);
  assert.ok(trains.includes('书屋 中央站店') && trains.includes('café 市中心站店'));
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
  assert.match(dual.directText.split('- 附近场所：')[1],/同馆咖啡/);
  assert.doesNotMatch(dual.directText.split('- 附近场所：')[1],/銀座三越店/);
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


// 金町站南口真机诊断只摘录点位分类和名称，保留原拼写，以便逐店比对。
test('金町站南口实际快照的全部60个下辖和6个附近点位，逐名校对',()=>{
  const memberGroups = [
    ["社区标准食品超市","Comodi-iida 金町店、Maruetsu 金町店"],
    ["综合购物中心","金町Medical Mall、T-广场金町"],
    ["现代美发沙龙与美容室","ポリッシュ・ヘアーメイク 金町店、RaL、Fruta、レイウェリナ、EARTH 金町店、ヘアーサロンハセガワ、金町 美容室 グランgranc."],
    ["交响音乐厅与公立文化大礼堂","ナツカレクサNpo暖団谈"],
    ["汽车展厅与摩托机车行","東京日产自动车贩売葛饰店、メルセデス・ベンツ葛饰"],
    ["幼儿园园舍与游具沙坑园庭","葛饰二叶幼稚园"],
    ["日式街角面包房","天然酵母 森パン、手作りパン工房 ブローチェ"],
    ["大众食堂与街角定食屋","みどり轩、汤元、Kitchen Y's"],
    ["芬兰式桑拿专门店与个室桑拿馆","Renaissance运动俱乐部&桑拿 金町站前24"],
    ["西式汉堡与炸鸡快餐店","MOS BURGER 金町6丁目2-1店"],
    ["社区精品与自家烘焙咖啡馆","PEPPY、エゾリス珈琲店、Cafe de ino"],
    ["西班牙海鲜饭与欧陆小盘菜酒馆","ピースタイムダイニング"],
    ["社区宠物动物医院与宠物美容室","葛饰金町アヤメ动物病院"],
    ["休闲意大利与法式西餐厅","ミモザ"],
    ["连锁自助咖啡馆","PRONTO 京成金町站前店、Tully's Coffee 金町站南口店"],
    ["日式街角中华料理店","丸子饭店"],
    ["日式烤肉与内脏店","金町焼肉雅、平和苑、みよし、ホルモン リキ"],
    ["连锁卡拉OK包厢店","香铃 カラオケパブ"],
    ["板前握寿司店","白川、寿し 居酒屋 さかき"],
    ["日式拉面店","ラーメンランド、金町角ふじ"],
    ["综合会员制健身房与瑜伽普拉提馆","ビバスポーツマイダス金町店、X-GOLF 金町6丁目店"],
    ["综合体育用品与球鞋专门店","宫本スポーツ"],
    ["骨科与运动损伤物理康复诊所（日本“整形外科”）","高山整形外科病院"],
    ["都市银行与地方银行营业支行","千叶银行 金町支行、理索纳银行 金町支行、日本邮政银行 葛饰新宿店"],
    ["传统荞麦面屋","やぶ忠"],
    ["站前与社区中小型书店","太洋堂书店"],
    ["综合公园与城市绿地","金町ときわ公園"],
    ["都心小型生鲜便利超市","My Basket 京成金町店、My Basket 金町4丁目店"],
    ["社区自行车销售修理店","サイクルベースあさひ 金町店、Vitesse Frame Factory"],
    ["传统社区钱汤","金町汤"],
    ["酒类零售店","Sakeoh"],
    ["昭和与街区传统理容店","理容いしづか"],
    ['车站与商店街','金町末广商店会、金町站南口商店街、金町站'],
  ];
  const nearbyGroups = [
    ["大众食堂与街角定食屋","きっちん・MiMi"],
    ["传统佛教寺院境内","西念寺"],
    ["大型名社与区域总镇守神社境内","新宿日枝神社"],
    ["商店街青果蔬果铺","秋田食品"],
    ["日式街角面包房","ベーカリーあさくら"],
    ["正统调酒师酒吧","とこちゃん"],
  ];
  const replacements = new Map([
    ['Comodi-iida 金町店','Comodi-iida'], ['Maruetsu 金町店','Maruetsu'],
    ['ポリッシュ・ヘアーメイク 金町店','ポリッシュ・ヘアーメイク'], ['EARTH 金町店','EARTH'],
    ['Renaissance运动俱乐部&桑拿 金町站前24','Renaissance运动俱乐部&桑拿'],
    ['MOS BURGER 金町6丁目2-1店','MOS BURGER'], ['PRONTO 京成金町站前店','PRONTO'],
    ["Tully's Coffee 金町站南口店","Tully's Coffee"], ['X-GOLF 金町6丁目店','X-GOLF'],
    ['千叶银行 金町支行','千叶银行'], ['理索纳银行 金町支行','理索纳银行'],
    ['My Basket 京成金町店','My Basket'], ['My Basket 金町4丁目店','My Basket'],
    ['サイクルベースあさひ 金町店','サイクルベースあさひ'],
  ]);
  const region=poi('region','水元·金町·新宿',{livingAreaRole:'large'});
  const focus=poi('focus','金町站南口',{livingAreaRole:'small'});
  const types=pointTypeIndex().byName;
  const makeRows=(groups,id)=>groups.flatMap(([type,names],i)=>names.split('、').map((name,j)=>
    poi(id+i+'-'+j,name,{type,typeId:types.get(type)?.id})));
  const members=makeRows(memberGroups,'member'), nearby=makeRows(nearbyGroups,'nearby');
  contains(focus,...members);
  contains(region,focus,...nearby);
  const {directText}=expand(focus,[region,focus,...members,...nearby],{containerPeers:true,memberSummaries:0,peerSummaries:0});
  const [memberText,nearbyText]=directText.split('- 下辖地点：')[1].split('- 附近场所：');
  const namesFrom=section=>section.trim().replace(/^- /u,'').split('；').flatMap(group=>group.split('：')[1].split('、')).sort();
  assert.equal(members.length,60);
  assert.equal(nearby.length,6);
  assert.deepEqual(namesFrom(memberText),[...new Set(members.map(({name})=>replacements.get(name) ?? name))].sort());
  assert.deepEqual(namesFrom(nearbyText),nearby.map(({name})=>name).sort());
});

test('同签跨分类合组并保留顺序，异签同名和带介绍的门店各自归位',()=>{
  const tag='咖啡和蛋糕，也有可以坐下来慢慢听的现场演出';
  const categories=[
    {id:'cafe',layer:'IN',name:'自家烘焙的咖啡馆',expansionTag:tag},
    {id:'cake',parentId:'cafe',layer:'IN',name:'创意蛋糕'},
    {id:'music',layer:'IN',name:'小型音乐酒吧',expansionTag:'有live可以看'},
    {id:'misc',layer:'IN',name:'其他铺子',expansionTag:'其他'},
  ];
  const focus=poi('focus','金町駅',{kind:'station'});
  const rows=[
    poi('a','NewDays 金町店',{typeId:'cafe'}), poi('b','NewDays 金町1号',{typeId:'cake'}),
    poi('c','Italian Kitchen VANSAN 金町5丁目店',{typeId:'cake'}),
    poi('d','Starbucks Coffee 金町站南口店',{typeId:'cafe'}),
    poi('e','NewDays 京成金町駅前店',{typeId:'music'}),
    poi('f','英検アカデミー 金町校',{typeId:'music',summary:'有会话课程'}),
    poi('g','英検アカデミー 金町店',{typeId:'music'}),
    poi('h','NewDays 金町站店',{typeId:'misc'}),
  ];
  contains(focus,...rows);
  const out=expand(focus,[focus,...rows],{},{},{categories});
  const text=out.directText;
  assert.equal(text.split(tag+'：').length,2);
  assert.match(text,/NewDays、Italian Kitchen VANSAN、Starbucks Coffee/u);
  assert.match(text,/有live可以看：NewDays/u);
  assert.match(text,/其他：NewDays/u);
  assert.match(text,/英検アカデミー：有会话课程/u);
  assert.equal(text.split('英検アカデミー').length,2);
  assert.deepEqual(out.sections.find(item=>item.layer==='in').introductionIds,['f']);
  assert.deepEqual(completePlaceNames(rows[0]),['NewDays 金町店']);
});

test('下辖限焦点词干，附近兼用所属大小片区，品牌保护、专名和泛词均保留',()=>{
  const outer=poi('outer','水元·金町·新宿',{livingAreaRole:'large'});
  const area=poi('area','柴又站前',{livingAreaRole:'small'});
  const focus=poi('focus','京成金町駅',{kind:'station'});
  const unchanged=['Pizzeria da Tasaki 金町本店','总本家 金町店','元祖仔饼 金町店','老舗 金町本舗',
    '名店发祥 金町店','金町总本店','葛饰新宿邮局','葛饰区立中央图书馆','金町ときわ公園','そば処金町そば',
    '不二家金町店','咖啡馆 金町店','A 金町店','河边旅社 金町资料馆','天河 水元店','三叶 柴又店'];
  const members=unchanged.map((n,i)=>poi('i'+i,n));
  const nearby=['白鹿 水元店','晴空 柴又北口店','丸叶 金町３丁目店','紫草 金町駅西口店','不二家新宿店'].map((n,i)=>poi('o'+i,n));
  contains(outer,area); contains(area,focus,...nearby); contains(focus,...members);
  const {directText}=expand(focus,[outer,area,focus,...members,...nearby],{containerPeers:true});
  const [inList,outList]=directText.split('- 下辖地点：')[1].split('- 附近场所：');
  for (const n of unchanged) assert.ok(inList.includes(n),n);
  for (const n of ['白鹿','晴空','丸叶','紫草','不二家新宿店']) assert.ok(outList.includes(n),n);
  assert.doesNotMatch(outList,/水元店|柴又北口店|金町３丁目店|金町駅西口店/u);
});

test('重名同签的门店按当前名单的实际配额挑选，关闭一家不会隐去另一家',()=>{
  const focus=poi('f','金町站',{kind:'station'});
  const locked=poi('a','NewDays 金町店',{typeId:'first',summary:'这家有介绍'});
  const open=poi('b','NewDays 金町1号',{typeId:'second'});
  const categories=['first','second'].map(id=>({id,layer:'IN',name:'分类'+id,expansionTag:'便利店'}));
  contains(focus,locked,open);
  const settings={peerPlaceQuotas:{first:0,second:2}};
  const run=memberSceneQuotas=>expand(focus,[focus,locked,open],{memberSceneQuotas},settings,{categories});
  assert.deepEqual(run(true).sections.find(s=>s.layer==='in').outputIds,['b']);
  assert.deepEqual(run(false).sections.find(s=>s.layer==='in').outputIds,['a']);
});

test('附近先列同馆再由片区补足，同名同签的分店只计一次且空出的名额可补另一家',()=>{
  const region=poi('region','水元·金町·新宿',{livingAreaRole:'large'});
  const area=poi('area','金町站南口',{livingAreaRole:'small'});
  const mall=poi('mall','东馆',{kind:'facility'}), focus=poi('focus','书坊');
  const first=poi('first','NewDays 金町店',{typeId:'shop'});
  const duplicate=poi('second','NewDays 金町1号',{typeId:'kiosk'});
  const other=poi('third','星光 水元店',{typeId:'kiosk'});
  const categories=[
    {id:'shop',layer:'IN',name:'便利店',expansionTag:'可买日用品'},
    {id:'kiosk',parentId:'shop',layer:'IN',name:'车站小卖部'},
  ];
  contains(region,area); contains(area,mall,duplicate,other); contains(mall,focus,first);
  const result=expand(focus,[region,area,mall,focus,first,duplicate,other],{peerLimit:2},{},{categories});
  assert.match(result.directText,/可买日用品：NewDays、星光/u);
  const section=result.sections.find(s=>s.layer==='out');
  assert.deepEqual(section.outputIds,[first.id,other.id]);
  assert.equal(section.truncatedByLimit,0);
});
