import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildSemanticWorldTrees, semanticWorkDirectory } from '../src/pre-send-world-trees.js';
import { materialPackageId, selectMaterialFragments } from '../src/material-library.js';
import { createSharedMaterials } from '../src/shared-materials.js';
import { addUserDataToData } from '../src/baseline.js';

const byId = rows => Object.fromEntries(rows.map(row => [row.id, row]));
const file = (workId, free = true) => ({mapId:'japan', authorId:'writer', workId, calendarBase:free ? 'free' : 'gregorian'});
const dataFor = (categories,fragments) => ({materialLibrary:{categories:byId(categories),fragments:byId(fragments)}});

test('日本活动只发当前地区可用的无日期主体，未知地区限通用，定时和天气照常入选', async () => {
  const release = JSON.parse(await readFile(new URL('../data/materials/japan-ev-SDQ20261126.4.json',import.meta.url)));
  const runtime = JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url)));
  const official = createSharedMaterials({mapId:'japan',bundledRelease:release,transportFor:()=>({read:async()=>null})});
  await official.load();
  const directory = addUserDataToData({...runtime,usesOfficialJapanEvents:true,sharedMaterials:official.registration()});
  const settings={...directory.defaultSettings,adultPlacesMode:'preset'};
  const {eventList,seasonWeather,eventIdsByTitle} = buildSemanticWorldTrees(directory,settings);
  const undated = release.fragments.filter(f => !f.calendar?.start && !f.dateTrigger);
  const applicable=undated.filter(f=>f.regionId==='@any');
  assert.equal(undated.length,321);
  assert.equal(applicable.length,302);
  const regions=Object.fromEntries(release.fragments.map(f=>[f.id,f.regionId]));
  const origins=ids=>ids.flatMap(id=>directory.materialLibrary.fragments[id].officialEventSourceId || []);
  const visible=[...eventIdsByTitle.values()].flat();
  assert.deepEqual(new Set(origins(visible)),new Set(applicable.map(f=>f.id)));
  const metro = buildSemanticWorldTrees(directory,settings,undefined,'metro');
  assert.ok([...metro.eventIdsByTitle.values()].flat().length>visible.length);
  assert.ok(origins([...metro.eventIdsByTitle.values()].flat()).every(id=>['metro','@any','jp'].includes(regions[id])));
  assert.ok(eventList.length < 3400);
  assert.equal(seasonWeather,'');
  assert.equal(buildSemanticWorldTrees(directory,{layers:{EV:false}}).eventList,'');
  assert.equal(buildSemanticWorldTrees(directory,settings).eventList,eventList);
  assert.doesNotMatch(buildSemanticWorldTrees(directory).eventList,/Burlesque|情趣酒店情侣投宿约会/u);
});

test('新增情境活动、用户停用与空分类正文均使用当前登记状态', () => {
  const data = dataFor([{id:'events',layer:'EV',name:'校园活动'}],[
    {id:'f',categoryId:'events',title:'交换旧书日',body:'开放',conditions:{startTime:'08:00',endTime:'12:00'}},
    {id:'empty',categoryId:'events',title:'空槽',ownBody:true,body:''},
    {id:'custom',categoryId:'events',title:'自编活动',ownBody:true,body:'手工内容'},
    ...[{daysOfMonth:[6]},{startDate:'01-01',endDate:'01-02'},{monthParts:[1]}].map((conditions,i)=>({
      id:'d'+i,categoryId:'events',title:'固定前置'+i,body:'日历',conditions,dateTrigger:true,
    })),
  ]);
  assert.match(buildSemanticWorldTrees(data).eventList,/交换旧书日｜自编活动/u);
  const partial = buildSemanticWorldTrees(data,{packages:{[materialPackageId('f')]:false}});
  assert.doesNotMatch(partial.eventList,/空槽|交换旧书日|固定前置/u);
  assert.match(partial.eventList,/自编活动/u);
  const updated = {...data,materialLibrary:{...data.materialLibrary,fragments:{...data.materialLibrary.fragments,
    extra:{id:'extra',categoryId:'events',title:'月台交换日',body:'月台'},
  }}};
  assert.match(buildSemanticWorldTrees(updated).eventList,/月台交换日/u);
});

test('独立材料收稿与作者草稿只交出本作品的天气和活动标题',async()=>{
  const work=file('tides'), other=file('earth',false);
  const archive = (owner, mark) => ({format:'living-japan-materials',schemaVersion:1,mapId:'japan',authorId:owner.authorId,
    workId:owner.workId+'-materials',title:mark,version:1,regions:[],bindings:[],
    categories:['TN','EV','IN','EX'].map((layer,i)=>({id:'c'+i,name:mark+['时令','集会','室内环境','室外环境'][i],layer})),
    fragments:['红月·暴风期','月面灯市','通风渠回声','港湾雾笛'].map((title,i)=>({id:'f'+i,categoryId:'c'+i,title:mark+title,regionId:'@any',body:'正文不发送',
      ...(i===1 ? {conditions:{months:[1]}} : {})})),
  });
  const directory = semanticWorkDirectory({mapId:'japan',works:[work,other]}, {places:[]});
  const shared = createSharedMaterials({mapId:'japan',otherBundledReleases:[archive(work,'甲'),archive(other,'乙')],
    freeMaterialWorkKeys:directory.works.flatMap(source=>source.keys),transportFor:()=>({read:async()=>null})});
  await shared.load();
  const runtime=JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url)));
  const data=addUserDataToData({...runtime,semanticWorkDirectory:directory,workCalendarBase:'free',sharedMaterials:shared.registration()});
  const tree=buildSemanticWorldTrees(data);
  assert.equal(tree.seasonWeather,'甲时令');
  assert.equal(tree.eventList,'甲集会\n  甲月面灯市');
  assert.doesNotMatch(JSON.stringify(tree),/室内环境|室外环境|通风渠回声|港湾雾笛|正文不发送|暴风期|乙/u);
  const placesOnly=semanticWorkDirectory({works:[{...work,workbenchMaterials:[
    {ch:'TN',branch:'红月',title:'红月·暴风期',body:'秘密正文'},
    {ch:'IN',branch:'室内环境',title:'通风渠回声'}, {ch:'EX',branch:'室外环境',title:'港湾雾笛'},
  ]}]});
  assert.doesNotMatch(JSON.stringify(placesOnly),/室内环境|室外环境|通风渠回声|港湾雾笛/u);
  assert.equal(buildSemanticWorldTrees({workCalendarBase:'free',semanticWorkDirectory:placesOnly}).seasonWeather,'');
});

test('未提权的架空作品仍能借小点介绍表现区域，现代提权目录停在场馆级',()=>{
  const work=file('tides');
  const places=[
    {id:'a',name:'环海地区'}, {id:'b',parentId:'a',name:'雾港'},
    ...['白鲸亭','红帆铺','永夜市','蓝桥'].map((name,i)=>({id:'s'+i,parentId:'b',name,summary:i<3?'风铃记下潮讯。未取第二句。':'',originalName:'原名备查'})),
    {id:'q',name:'现代小区',summary:'不在自由包'},
  ].map(row=>({...row,sourceCalendarBase:row.id==='q'?'gregorian':'free'}));
  const data={workCalendarBase:'free',semanticWorkDirectory:semanticWorkDirectory({works:[work]},{places}),
    canonicalPlaceContexts:{rows:byId(places)}};
  const {spaceRows}=buildSemanticWorldTrees(data);
  assert.equal(spaceRows.length,6);
  assert.deepEqual(spaceRows.find(row=>row.placeId==='s0').segments,['环海地区','雾港','白鲸亭']);
  assert.deepEqual(spaceRows.filter(row=>row.description).map(row=>row.description),['风铃记下潮讯','风铃记下潮讯']);
  assert.doesNotMatch(JSON.stringify(spaceRows),/原名备查|未取第二句|现代小区/u);
  const stage={...data,workCalendarBase:'gregorian',fictionalStages:[{title:'舞台',roots:[
    {id:'a',name:'环海地区',children:[{id:'b',name:'雾港',children:[{id:'s0'}]},{id:'cellar',name:'地下室'}]},
  ]}]};
  assert.deepEqual(buildSemanticWorldTrees(stage).spaceRows.map(row=>row.placeId),['a','b']);
  assert.deepEqual(buildSemanticWorldTrees(stage,{hiddenPlaceIds:['a']}).spaceRows,[{placeId:'b',segments:['雾港'],fictionalStageBoost:true}]);
});

test('无作品历法标记的内置自由舞台使用自己的空间与时令，公历作品可明确覆盖',()=>{
  const data={...dataFor([
    {id:'T',layer:'TN',name:'雾潮'}, {id:'E',layer:'EV',name:'祭月'},
    {id:'@T23456789',layer:'EV',name:'本板块另行导入'},
    {id:'japan',layer:'EV',name:'官方日本活动'},
  ],[
    {id:'t1',title:'石雨期',body:'风中',categoryId:'T'}, {id:'e1',title:'采月会',body:'草原',categoryId:'E'},
    {id:'@F12345678',title:'本板块集会',body:'灯笼',categoryId:'@T23456789'},
    {id:'j1',title:'东京山王祭',body:'鸟居',categoryId:'japan',officialJapanEvent:true,calendar:{start:{month:6,day:1}}},
  ]),isolatedBoardRuntime:true,boardCalendarMode:'stage',
    canonicalPlaceContexts:{rows:{pier:{id:'pier',name:'潮汐渡口',summary:'古船在此停泊。'}}}};
  const native=buildSemanticWorldTrees(data);
  assert.equal(native.seasonWeather,'雾潮');
  assert.match(native.eventList,/采月会/u);
  assert.match(native.eventList,/本板块集会/u);
  assert.doesNotMatch(native.eventList,/官方日本活动|东京山王祭/u);
  assert.deepEqual(native.spaceRows,[{placeId:'pier',segments:['潮汐渡口'],description:'古船在此停泊'}]);
  const modern=buildSemanticWorldTrees({...data,workCalendarBase:'gregorian'});
  assert.equal(modern.seasonWeather,'雾潮');
  assert.deepEqual(modern.spaceRows,[]);
});


test('只发允许的环境主体短名，自动折除无稿归档夹，语义大类保留，显式跳过整枝',()=>{
  const cats=[
    {id:'organizer',name:'第一卷习俗',layer:'TN',activationKeywords:['作者关键词'],semanticEmission:'flatten'},
    {id:'label',parentId:'organizer',name:'当地生态',layer:'TN',activationKeywords:['生态']},
    {id:'misc',parentId:'label',name:'日常杂项',layer:'TN'},
    {id:'owl',parentId:'misc',name:'银鸮〔小带〕_2026年修订版',layer:'TN',semanticEmission:'subject_only'},
    {id:'hide',parentId:'label',name:'废弃原型',layer:'TN',semanticEmission:'skip'},
    {id:'arch',parentId:'hide',name:'草稿上的异兽',layer:'TN',semanticEmission:'subject_only'},
    {id:'empty',name:'只有目录',layer:'TN'},
    {id:'ev',name:'集会',layer:'EV'},
    {id:'in',name:'密室分类',layer:'IN'},
  ];
  const rows=[
    ['a','owl','银鸮·清晨守候','north'],['b','owl','银鸮·雨后起飞','town'],['c','owl','银鸮·其他地区','south'],
    ['d','arch','作废切片','@any'],['zero','empty','无稿标题','@any'],['ev','ev','旅商市集·收摊','@any'],['i','in','室内目录','@any'],
    ['foreign','owl','另一个世界','town','shadows'],
  ].map(([id,categoryId,title,regionId,realmId])=>({id,categoryId,title,regionId,realmId,body:id==='zero'?' ':'故事正文'}));
  const data=dataFor(cats,rows);
  data.materialLibrary.regions=byId([{id:'north',name:'上级'},{id:'town',parentId:'north',name:'当地'},{id:'south',name:'隔壁'}]);
  const tree=buildSemanticWorldTrees(data,{},undefined,'town');
  assert.equal(tree.seasonWeather,'当地生态\n  银鸮');
  assert.deepEqual(tree.environmentIdsByTitle.get('银鸮'),['a','b']);
  assert.deepEqual(tree.eventIdsByTitle.get('旅商市集'),['ev']);
  assert.deepEqual([...tree.environmentIdsByTitle.keys()],['银鸮']);
  assert.doesNotMatch(tree.seasonWeather+tree.eventList,/第一卷|日常杂项|作废|守候|起飞|原型|密室|故事正文|收摊|修订版/u);
  assert.equal(buildSemanticWorldTrees(data).seasonWeather,'');
  const local=buildSemanticWorldTrees(data,{packages:{[materialPackageId('a')]:false}},undefined,'town');
  assert.deepEqual(local.environmentIdsByTitle.get('银鸮'),['b']);
});

test('脚本能识别的内置与地区自动环境免发，作者指定主体及本地不能断定的自定义天象可见',()=>{
  const cats=[
    ['jp','街边植物','tn.plants.grass',{}],['special','浮光草','tn.plants.garden-flowers',{semanticEmission:'subject_only'}],
    ['weather','本地天气',null,{wakeMode:'auto_regional'}],['omen','玻璃太阳',null,{wakeMode:'auto_regional'}],
    ['bird','夜鸣鸟',null,{}],
  ].map(([id,name,canonicalId,extra])=>({id,name,canonicalId,layer:'TN',...extra}));
  const rows=cats.map(cat=>({id:'f'+cat.id,title:cat.name+'·候选',categoryId:cat.id,regionId:'@any',realmId:'fog',body:'原稿',
    conditions:{weatherTypes:[cat.id==='weather'?'snowfall':cat.id==='omen'?'not-in-calendar':'clear']}}));
  const data=dataFor(cats,rows);
  const realm={realmId:'fog',calendarBase:'free',calendarSpec:{months:[{id:'one',name:'初月',days:12}],customWeathers:[{id:'snowfall',name:'白焰'}]}};
  const tree=buildSemanticWorldTrees(data,{},realm);
  assert.deepEqual([...tree.environmentIdsByTitle.keys()],['浮光草','玻璃太阳','夜鸣鸟']);
  assert.equal(buildSemanticWorldTrees(data).seasonWeather,'');
});

test('会期按独立活动主体和当前开关处理，未定期习俗的纯天气、时刻与场馆参考窗不构成会期',()=>{
  const category={id:'ev',name:'节庆杂项',layer:'EV'};
  const rows=[
    ['base','河灯会·常设',{}],['fixed','河灯会·固定会期',{calendar:{start:{month:2,weekday:0,ordinal:2}}}],
    ['boat','游船日·夜航',{calendar:{dayPart:'night'},conditions:{weatherTypes:['clear']}}],
    ['club','聚会·活动在场',{eventPreview:{planning:{floatingSession:true,dates:[{start:{month:5,day:1},end:{month:5,day:10}}]}}}],
    ['bound','龙灯日',{conditions:{months:[13]},dateTrigger:true}],['plan','王生日',{eventPreview:{planning:{dates:[{start:{month:3,day:2},end:{month:3,day:3}}]}}}],
  ].map(([id,title,extra])=>({id,title,regionId:'@any',categoryId:'ev',body:'原文',...extra}));
  const data=dataFor([category],rows);
  assert.deepEqual([...buildSemanticWorldTrees(data).eventIdsByTitle.keys()],['游船日','聚会','王生日']);
  const enabled=buildSemanticWorldTrees(data,{packages:{[materialPackageId('fixed')]:false}});
  assert.deepEqual(enabled.eventIdsByTitle.get('河灯会'),['base']);
  assert.deepEqual(enabled.eventIdsByTitle.get('王生日'),['plan']);
});


test('旧格式完整月日既免发又本地取用，明确关闭、场馆限制、新版切片和仅限月份仍可由剧情选择',()=>{
  const precise={months:[6],daysOfMonth:[5]}, period={startDate:'06-04',endDate:'06-06'};
  const fields=[
    ['legacy','每月测试节',precise],['range','旧式节期',period],
    ['month','六月可遇活动',{months:[6]}],['off','点名才来',precise,{dateTrigger:false}],
    ['venue','场馆当日',precise,{eventPreview:{placeNames:['旧剧场']}}],
    ['slice','新写的本月切片',precise,{environmentRole:'slice'}],
    ['newRange','新写的日期切片',period,{environmentRole:'slice'}],
  ];
  const data=dataFor([{id:'E',layer:'EV',name:'习俗'}],fields.map(([id,title,conditions,extra])=>({
    id,title,regionId:'@any',categoryId:'E',conditions,body:'测试正文',...extra})));
  data.materialLibrary.regions={};data.materialLibrary.places={};data.materialLibrary.bindings={};
  data.packages=Object.values(data.materialLibrary.fragments).map(f=>({id:materialPackageId(f.id),layer:'EV',materialFragmentId:f.id,body:f.body}));
  const settings={masterEnabled:true}, realm={realmId:'gregorian',calendarBase:'gregorian'};
  const tree=buildSemanticWorldTrees(data,settings,realm);
  assert.deepEqual([...tree.eventIdsByTitle.keys()],['六月可遇活动','点名才来','场馆当日','新写的本月切片','新写的日期切片']);
  const run=(day,ids,venues)=>selectMaterialFragments({data,settings,activeRealm:realm,storyState:{date:{year:2026,month:6,day}},
    semanticEventIds:ids,eventVenueIds:new Set(venues),blockReason:()=>null,resolveBody:pkg=>({body:pkg.body})}).diagnostics.selected.map(row=>row.id);
  assert.deepEqual(new Set(run(5)),new Set(['legacy','range']));
  assert.deepEqual(run(6),['range']);
  assert.deepEqual(run(7),[]);
  assert.ok(run(5,undefined,['venue']).includes('venue'));
  assert.ok(run(5,tree.eventIdsByTitle.get('新写的本月切片')).includes('slice'));
  assert.ok(!run(7,tree.eventIdsByTitle.get('新写的本月切片')).includes('slice'));
});

test('母界通用、祖先与本地区均可供未隔离自定义界域选用；隔离后保留本界通用与界内地区',()=>{
  const rows=[
    ['u','@any'],['ancestor','north'],['here','town'],['elsewhere','south'],['own','@any','moon'],
  ].map(([id,regionId,realmId])=>({id,regionId,realmId,categoryId:'e',title:id,body:'公开正文'}));
  const data=dataFor([{id:'e',name:'街上习俗',layer:'EV'}],rows);
  data.materialLibrary.regions=byId([{id:'north'},{id:'town',parentId:'north'},{id:'south'}]);
  const realm={realmId:'moon',calendarBase:'free',isolateParentUniversal:false,isolationRegionIds:[]};
  assert.deepEqual([...buildSemanticWorldTrees(data,{},realm,'town').eventIdsByTitle.keys()],['u','ancestor','here','own']);
  assert.deepEqual([...buildSemanticWorldTrees(data,{}, {...realm,isolateParentUniversal:true,isolationRegionIds:['town']},'town').eventIdsByTitle.keys()],['here','own']);
});
