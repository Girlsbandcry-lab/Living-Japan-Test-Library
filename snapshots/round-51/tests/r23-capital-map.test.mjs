import test from 'node:test';
import assert from 'node:assert/strict';
import {capitalAreaPresentation} from '../src/living-area-map.js';
import {notableTenantCounts} from '../src/catalog.js';
import {CAPITAL_ZOOM_STEPS, minCapitalScale, capitalFitScale, capitalStepScale, capitalAnchorVisible, capitalModeAllows,
  markMunicipalStations, capitalRailVisible, capitalStationAnchorVisible, capitalStationLabelVisible,
  capitalShopTier, capitalPointPriority, isCapitalCompassLandmark, pointInSegments, pathSegments} from '../src/map-levels.js';

test('全境到微距十五档可逆，窄屏可进一步缩至真实适屏下限', () => {
  assert.deepEqual(CAPITAL_ZOOM_STEPS,[0.08,0.14,0.25,0.45,0.85,1.6,2.9,5.2,9.5,18,35,72,155,320,620]);
  assert.equal(capitalStepScale(0.29,-1),0.25);
  assert.equal(capitalStepScale(0.29,1),0.45);
  assert.equal(capitalStepScale(0.56,-1),0.45);
  const narrow = minCapitalScale(300,260);
  assert.ok(narrow<.055 && Math.abs(narrow - 300/5700*.88)<1e-8);
  assert.equal(capitalStepScale(.08,-1,narrow),narrow);
  assert.ok(capitalFitScale(580,680) < .095);
  assert.equal(capitalStepScale(620,1),620);
  assert.equal(capitalStepScale(0.85,3),5.2);
  assert.equal(capitalStepScale(360,-2),155);
  for (let i=1;i<CAPITAL_ZOOM_STEPS.length;i++) {
    assert.equal(capitalStepScale(CAPITAL_ZOOM_STEPS[i-1],1),CAPITAL_ZOOM_STEPS[i]);
    assert.equal(capitalStepScale(CAPITAL_ZOOM_STEPS[i],-1),CAPITAL_ZOOM_STEPS[i-1]);
  }
});

test('轻量生活带仅有真实角色时也能准入，工程壳、通称与有稿三种身份各自保留', () => {
  const small={id:'06500',kind:'life_area',livingAreaRole:'small',name:'品川临海与八潮'};
  const large={id:'06501',kind:'life_area',livingAreaRole:'large',mapPriority:'ordinary',name:'惠比寿'};
  assert.equal(capitalAnchorVisible(small,'detail',2.9),false);
  assert.equal(capitalAnchorVisible(small,'detail',5.2),true);
  assert.equal(capitalModeAllows(large,'map',0.56,false,false),false);
  assert.equal(capitalModeAllows(large,'map',0.95,false,false),true);
  assert.equal(capitalModeAllows(small,'map',0.95,true,false),true);
  assert.equal(capitalModeAllows(small,'map',2.9,true,false),true);
  assert.equal(capitalModeAllows({...small,id:'0EF4D',name:'箱根汤本'},'map',0.95,true,false),true);
  assert.equal(capitalAreaPresentation(small,false),'directory');
  assert.equal(capitalAreaPresentation(large,false),'watermark');
  assert.equal(capitalAreaPresentation(small,true),'stage');
  assert.equal(small.name,'品川临海与八潮');
});

test('市町代表站遵守真实边界、内洞与离散岛，地理范围外的同名站不保送', () => {
  const station=(id,name,x,y,lines=1)=>({id,name,x,y,longitude:139.56,latitude:36,lineIds:Array.from({length:lines},(_,i)=>String(i))});
  // The formal regional pack places Okegawa inside Kitamoto's bounding rectangle but outside its municipal outline.
  const kitamoto={n:'北本市',b:[-140.85,-863.61,55.7,-652.54],
    d:'M-120.12,-666.66L-112.47,-707.82L-129.42,-727.19L-111.07,-760.68L-139.45,-788.64L-94.52,-784.69L-79.46,-771.92L-61.88,-789.87L-37.59,-785.86L-67.83,-829.33L-55.12,-863.45L3.79,-817.64L37.43,-814.45L55.7,-785.53L31.76,-766.45L39.38,-729.64L21.79,-716.52L30.6,-701.22L18.48,-684.41L0.67,-705.38L-61.85,-706.01L-73.8,-682.59L-106.01,-671.83L-103.41,-653.05L-120.32,-653.26Z'};
  const okegawa=station('01MHI','桶川站',52.93173,-661.75038);
  markMunicipalStations([okegawa],[kitamoto]);
  assert.ok(!okegawa.municipalGateway);
  const islands={n:'示例市',b:[0,0,13,10],d:'M0,0L10,0L10,10L0,10ZM2,2L4,2L4,4L2,4ZM12,6L13,6L13,8L12,8Z'};
  const hole=station('hole','示例站',3,3,6), within=station('island','群岛站',12.5,7), gap=station('gap','换乘站',11,7,4);
  markMunicipalStations([hole,within,gap],[islands]);
  assert.deepEqual([hole,within,gap].map(s=>Boolean(s.municipalGateway)),[false,true,false]);
  assert.equal(pointInSegments(12.5,7,pathSegments(islands.d)),true);
  assert.equal(capitalStationAnchorVisible(within,'detail',1.65),true);
  assert.equal(capitalStationLabelVisible(within,'detail',1.65),false);
  assert.equal(capitalStationLabelVisible(within,'schem',1.65),true);
  assert.equal(capitalStationLabelVisible(within,'detail',2.9),true);
  assert.equal(capitalStationLabelVisible(within,'detail',0.95),false);
  const branch={railTier:'branch',peripheral:true};
  assert.equal(capitalRailVisible(branch,2,0.95,'map'),true);
  for (const mode of ['schem','map','detail','ultra']) assert.equal(capitalRailVisible({...branch,peripheral:false},2,0.95,mode),true);
  assert.equal(capitalRailVisible({...branch,peripheral:false},1,0.56,'schem'),true);
});

test('四档准入与容器资格按真实租户计算，双路径、收藏兼有稿、白板数量均不能重复升级', () => {
  const links = new Map([['shopA',['floor1','mall']],['shopB',['floor2']],['shopC',['floor1']],['floor1',['mall']],['floor2',['mall']],['mall',['station']],['station',['office']]]);
  const kinds = new Map([['floor1','facility'],['floor2','facility'],['mall','facility'],['station','station'],['office','facility']]);
  const counts=notableTenantCounts(['shopA','shopB','shopA','shopC'],links,kinds,new Map());
  assert.equal(counts.get('mall'),3);
  assert.equal(counts.get('station'),3);
  assert.equal(counts.has('office'),false);
  const office={name:'中央办公楼',kind:'facility',mapPriority:'facility',type:'普通写字楼',materialTypeId:'in.living-work.offices',coordinates:{longitude:139.75,latitude:35.68},childCount:112};
  const can=(row,mode,scale)=>capitalModeAllows(row,mode,scale,false,false);
  assert.equal(can({...office,capitalFavoriteContainer:true,capitalNotableMemberCount:1},'detail',2.9),false);
  assert.equal(can({...office,capitalNotableMemberCount:3},'detail',2.9),false);
  assert.equal(can({...office,type:'购物中心',materialTypeId:'in.retail.mall-department',capitalNotableMemberCount:3},'detail',5.2),true);
  assert.equal(can(office,'detail',620),false);
  assert.equal(can(office,'ultra',620),true);
  assert.equal(can({...office,type:'大学',materialTypeId:'in.education.university'},'map',2.9),true);
  assert.equal(can(office,'map',620),false);
  assert.equal(can({...office,summary:'一句介绍'},'detail',35),false);
  assert.equal(can({...office,type:'小吃店',materialTypeId:'in.food.restaurant',kind:'poi',summary:'一句介绍'},'detail',35),true);
  for (const [id,typeId] of [['047Y7','ex.historic-sando.castle-heritage.palace-villa-heritage'],['051X1','ex.architecture.tower'],
    ['069RF','ex.architecture.tower'],['06ZHF','in.transport.airport'],['0C7E2','ex.architecture.tower']]) {
    const row={id,kind:'facility',mapPriority:'landmark',typeId};
    assert.ok(isCapitalCompassLandmark(row));
    assert.ok(isCapitalCompassLandmark({...row,id:'a-different-record',name:'更名地点'}));
    assert.equal(isCapitalCompassLandmark({...row,typeId:'in.living-work.offices'}),false);
  }
  assert.equal(can(office,'schem',620),false);
  assert.deepEqual([capitalShopTier({},true),capitalShopTier({summary:'简介'},false,true),capitalShopTier({summary:'简介'}),capitalShopTier({})],[4,3,2,1]);
});

test('真实地名、作者独立街区与工程分类在地图分流，但原名仍在地区目录',()=> {
  for (const name of ['西新井·竹之家·舍人','深大寺·佐须','新座市南西生活圈','川崎临海部','内陆鹤见区','彩湖·道满之荒川河滩','小和田至东部','平冢中部']) {
    const area={name,livingAreaRole:'small'};
    assert.equal(capitalAreaPresentation(area,false),'directory');
    assert.equal(capitalAreaPresentation(area,true),'stage');
  }
  for(const name of ['神乐坂','高圆寺','田园调布','元麻布','番町','长谷','月岛'])assert.equal(capitalAreaPresentation({name,livingAreaRole:'large'},false),'watermark');
});
test('杂居楼在排摸近景才显示，重要公共地标与精选商铺分档',()=> {
  for(const name of ['第二大盛丸平河町ビル','SR広尾ビル','GEMS 银座','白金NEEDS婚礼会场']) {
    const row={name,type:name.includes('婚礼')?'婚礼会场':'商业杂居大楼',kind:'facility',materialTypeId:'in.living-work.offices',anchorRole:'landmark',coordinates:{longitude:139.76,latitude:35.67}};
    for(const mode of ['map','detail'])for(const scale of [.09,2.9,35,620])assert.equal(capitalModeAllows(row,mode,scale,false,false),false);
    assert.equal(capitalModeAllows(row,'ultra',9.5,false,false),false);
    for(const scale of [35,45,72]) assert.equal(capitalModeAllows(row,'ultra',scale,false,false),true);
  }
  assert.equal(capitalModeAllows({name:'GINZA SIX',kind:'facility',type:'商场与百货',materialTypeId:'in.retail.mall-department',childCount:157},'map',2.9,false,false),true);
});

test('四档每一比例先排地标和特色店，日常餐饮零售文娱均优先于诊所', () => {
  for (const zoom of [2.9,6.5,9.5,35,45,72,155,620]) {
    const priority = row => capitalPointPriority(row,'ultra',zoom);
    const featured = priority({type:'餐厅',shortIntro:'一行实地特色'});
    const landmark = priority({name:'江户东京博物馆',materialTypeId:'in.culture.museum',mapPriority:'landmark'});
    const care = priority({name:'车站东口理疗室',type:'医疗',typeId:'in.medical-life.hospital-clinic.internal-pediatric'});
    for (const type of ['餐厅','零售商店','剧场','日常设施']) {
      const ordinary = priority({type});
      assert.ok(landmark > featured && featured > ordinary && ordinary > care);
    }
  }
});

test('广域三档用真实首都圈一句话地点，四档再补大学和区域医院', async () => {
  const {default:rows}=await import('./fixtures/round47-capital/capital-map-curated.js');
  assert.equal(rows.length,7666);
  assert.equal(new Set(rows.map(row=>row[0])).size,rows.length);
  assert.ok(rows.every(([,name,lon,lat])=>name && Number.isFinite(lon) && Number.isFinite(lat)));
  const store={id:rows[0][0],name:rows[0][1],type:rows[0][4],classificationId:rows[0][5],kind:rows[0][6],hasSummary:true};
  assert.equal(capitalModeAllows(store,'detail',0.44,false,false),false);
  assert.equal(capitalModeAllows(store,'detail',0.45,false,false),true);
  assert.equal(capitalModeAllows(store,'detail',0.85,false,false),true);
  assert.equal(capitalModeAllows(store,'detail',1.2,false,false),true);
  assert.equal(capitalModeAllows(store,'map',1.2,true,false),false);
  assert.equal(capitalModeAllows(store,'detail',0.45,true,false),true);
  const university={name:'地方大学',type:'大学',materialTypeId:'in.education.university'};
  assert.equal(capitalModeAllows(university,'map',1.2,false,false),false);
  assert.equal(capitalModeAllows(university,'ultra',1.2,false,false),true);
});

test('普通商业容器在9.5倍前留空，公共目的地按自身正文与真实分类入舞台', () => {
  const unit = {kind:'facility',mapPriority:'facility',name:'街区中心',type:'商场与百货',materialTypeId:'in.retail.mall-department',childCount:8};
  for (const mode of ['map','detail','ultra']) for (const scale of [0.85,2.5,4,6.5,9.49]) {
    assert.equal(capitalModeAllows({...unit,capitalNotableMemberCount:7},mode,scale,false,false),false);
    assert.equal(capitalModeAllows({...unit,kind:'poi',childCount:1},mode,scale,false,false),false);
  }
  assert.equal(capitalModeAllows(unit,'detail',9.5,false,false),true);
  assert.equal(capitalModeAllows({...unit,childCount:62},'map',6.5,false,false),true);
  for (const [type,materialTypeId] of [['大型主题乐园与郊外游乐园','in.sports.amusement-park'],['滨水公园','ex.open-space.waterfront-park'],['风景名胜','ex.mountains-rural.open-viewpoint.summit-cape-deck'],['国立博物馆','in.culture.museum']]) {
    assert.equal(capitalModeAllows({...unit,type,materialTypeId,childCount:2},'map',0.45,true,false),true,type);
  }
  const landmark={...unit,anchorRole:'landmark',materialTypeId:'in.culture-leisure.zoo-theme-tower.theme-park',type:'大型主题乐园'};
  assert.equal(capitalModeAllows(landmark,'map',2.5,false,false),true);
  assert.equal(capitalModeAllows({...landmark,materialTypeId:'ex.parks-gardens.playground-dog-park',type:'儿童游乐场'},'map',2.5,false,false),false);
  assert.equal(capitalModeAllows(unit,'map',2.5,true,true),true);
});

test('指南针只认有广域地标角色的设施，历史单壳按层级及独立资料参与',()=>{
  const base={id:'sample',name:'历史建筑',kind:'facility',mapPriority:'facility',categoryCode:'建',
    typeId:'ex.historic-sando.castle-heritage.palace-villa-heritage',childCount:1};
  for (const scale of [.28,.45,.85,1.6]) for (const mode of ['map','detail','ultra'])
    assert.equal(capitalModeAllows(base,mode,scale,false,false),false,mode+' '+scale);
  for (const typeId of [base.typeId,'in.transport.bus-air-port.airport-terminal','ex.streets-bridges.deck-tunnel-landmark.outdoor-tower-monument']) {
    assert.equal(isCapitalCompassLandmark({...base,typeId}),false);
    assert.equal(isCapitalCompassLandmark({...base,typeId,anchorRole:'landmark'}),true);
  }
  assert.equal(capitalModeAllows(base,'map',2.9,false,false),true);
  for (const source of [{capitalWritten:true},{capitalFavorite:true},{capitalNotableMemberCount:1},{mapPriority:'landmark'}])
    assert.equal(capitalModeAllows({...base,...source},'map',.85,false,false),true);
});
