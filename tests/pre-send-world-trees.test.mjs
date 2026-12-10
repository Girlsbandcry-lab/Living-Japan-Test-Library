import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildSemanticWorldTrees, semanticWorkDirectory } from '../src/pre-send-world-trees.js';
import { materialPackageId } from '../src/material-library.js';
import { createSharedMaterials } from '../src/shared-materials.js';
import { addUserDataToData } from '../src/baseline.js';

const byId = rows => Object.fromEntries(rows.map(row => [row.id, row]));
const file = (workId, free = true) => ({mapId:'japan', authorId:'writer', workId, calendarBase:free ? 'free' : 'gregorian'});
const dataFor = (categories,fragments) => ({materialLibrary:{categories:byId(categories),fragments:byId(fragments)}});

test('日本活动库只发无固定公历前置的317个标题，定时、天气和周几不误删', async () => {
  const release = JSON.parse(await readFile(new URL('../data/materials/japan-ev-SDQ20261126.4.json',import.meta.url)));
  const runtime = JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url)));
  const official = createSharedMaterials({mapId:'japan',bundledRelease:release,transportFor:()=>({read:async()=>null})});
  await official.load();
  const directory = addUserDataToData({...runtime,usesOfficialJapanEvents:true,sharedMaterials:official.registration()});
  const {eventList,seasonWeather} = buildSemanticWorldTrees(directory,directory.defaultSettings);
  const names = eventList.split('\n').filter(line=>line.startsWith('  ')).flatMap(line => line.trim().split('｜'));
  const expected = release.fragments.filter(f => !f.calendar && !f.conditions?.months?.length).map(f => f.title);
  assert.equal(expected.length,317);
  assert.deepEqual(new Set(names),new Set(expected));
  assert.ok(eventList.length < 3400);
  assert.equal(seasonWeather,'');
  assert.equal(buildSemanticWorldTrees(directory,{layers:{EV:false}}).eventList,'');
  assert.equal(buildSemanticWorldTrees(directory).eventList,eventList);
});

test('新增情境活动、用户停用与空分类正文均使用当前登记状态', () => {
  const data = dataFor([{id:'events',layer:'EV',name:'校园活动'}],[
    {id:'f',categoryId:'events',title:'交换旧书日',conditions:{startTime:'08:00',endTime:'12:00'}},
    {id:'empty',categoryId:'events',title:'空槽',ownBody:true,body:''},
    {id:'custom',categoryId:'events',title:'自编活动',ownBody:true,body:'手工内容'},
    ...[{daysOfMonth:[6]},{startDate:'01-01',endDate:'01-02'},{monthParts:[1]}].map((conditions,i)=>({
      id:'d'+i,categoryId:'events',title:'固定前置'+i,conditions,
    })),
  ]);
  assert.match(buildSemanticWorldTrees(data).eventList,/交换旧书日｜自编活动/u);
  const partial = buildSemanticWorldTrees(data,{packages:{[materialPackageId('f')]:false}});
  assert.doesNotMatch(partial.eventList,/空槽|交换旧书日|固定前置/u);
  assert.match(partial.eventList,/自编活动/u);
  const updated = {...data,materialLibrary:{...data.materialLibrary,fragments:{...data.materialLibrary.fragments,
    extra:{id:'extra',categoryId:'events',title:'月台交换日'},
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
  assert.equal(tree.seasonWeather,'甲时令\n  甲红月·暴风期');
  assert.equal(tree.eventList,'甲集会\n  甲月面灯市');
  assert.doesNotMatch(JSON.stringify(tree),/室内环境|室外环境|通风渠回声|港湾雾笛|正文不发送|乙/u);
  const placesOnly=semanticWorkDirectory({works:[{...work,workbenchMaterials:[
    {ch:'TN',branch:'红月',title:'红月·暴风期',body:'秘密正文'},
    {ch:'IN',branch:'室内环境',title:'通风渠回声'}, {ch:'EX',branch:'室外环境',title:'港湾雾笛'},
  ]}]});
  assert.doesNotMatch(JSON.stringify(placesOnly),/室内环境|室外环境|通风渠回声|港湾雾笛/u);
  assert.equal(buildSemanticWorldTrees({workCalendarBase:'free',semanticWorkDirectory:placesOnly}).seasonWeather,'红月\n  红月·暴风期');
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
    {id:'t1',title:'石雨期',categoryId:'T'}, {id:'e1',title:'采月会',categoryId:'E'},
    {id:'@F12345678',title:'本板块集会',categoryId:'@T23456789'},
    {id:'j1',title:'东京山王祭',categoryId:'japan',officialJapanEvent:true,calendar:{start:{month:6,day:1}}},
  ]),isolatedBoardRuntime:true,boardCalendarMode:'stage',
    canonicalPlaceContexts:{rows:{pier:{id:'pier',name:'潮汐渡口',summary:'古船在此停泊。'}}}};
  const native=buildSemanticWorldTrees(data);
  assert.match(native.seasonWeather,/雾潮\n  石雨期/u);
  assert.match(native.eventList,/采月会/u);
  assert.match(native.eventList,/本板块集会/u);
  assert.doesNotMatch(native.eventList,/官方日本活动|东京山王祭/u);
  assert.deepEqual(native.spaceRows,[{placeId:'pier',segments:['潮汐渡口'],description:'古船在此停泊'}]);
  const modern=buildSemanticWorldTrees({...data,workCalendarBase:'gregorian'});
  assert.equal(modern.seasonWeather,'');
  assert.deepEqual(modern.spaceRows,[]);
});
