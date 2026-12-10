import test from 'node:test';
import assert from 'node:assert/strict';
import {boardCalendarContext,resolveWorldCalendar,realmMaterialVisible,hasWorldCalendar} from '../src/world-calendar.js';
import {buildWorkZipBundle,readWorkZipBundle} from '../src/workbench-zip.js';
import {createMapContentLibrary} from '../src/map-content-library.js';
import {validateContentFile} from '../src/content-file.js';
import {composeMapPlaces} from '../src/map-document-composition.js';
import {createSharedMaterials} from '../src/shared-materials.js';
import {normalizePlaceEdits} from '../src/place-edits.js';
import {workCalendarState} from '../src/work-calendar.js';

const months = Array.from({length:13},(_,i)=>({id:'m'+(i+1),index:i+1,name:'第'+(i+1)+'月',aliases:[],days:35,season:'凉季'}));
const shard = {realmId:'skies',months,clockMode:'eight_natural',weekMode:'custom_cycle',weekNames:['银','金','蓝'],
  daylightProfile:'reversed_season',customWeathers:[{id:'mist',name:'星雾',aliases:['星尘']} ]};
const cave = {realmId:'underground',daylightProfile:'sunless',timeStasis:true,isolateParentUniversal:true};
const archive = {realmId:'oldcourt',worldCalendar:{clockMode:'twelve_shichen',weekMode:'ten_day_xun'},daylightProfile:'endless_day'};
const ids = ['@work:scribe/sky/p0001','@work:scribe/sky/p0002','@work:scribe/sky/p0003','@work:scribe/sky/p0004'];
const places = [{id:ids[0],name:'星城',type:'城邦'}, {id:ids[1],name:'无光地宫',parentId:ids[0],realmOverride:cave},
  {id:ids[2],name:'密室',parentId:ids[1]}, {id:ids[3],name:'古宫',parentId:ids[0],realmOverride:archive}];
const work = {authorId:'scribe',workId:'sky',title:'星城',version:1,mapId:'japan',packKind:'standalone-board',worldCalendar:shard,
  places:places.map(row=>({...row,summary:row.name+'的验收地点'}))};
function storage() {
  const files = new Map();
  return name=>({read:async()=>structuredClone(files.get(name)),write:async value=>files.set(name,structuredClone(value))});
}

test('独立底图与地点作品的十三月历、古风时辰、地下永夜和时停经 ZIP 及安装库往返',async()=>{
  const {zipBytes} = await buildWorkZipBundle(work);
  const {mapFile,placesFile} = await readWorkZipBundle(zipBytes);
  for (const part of [mapFile,placesFile]) assert.deepEqual(part.worldCalendar,shard);
  const lib = createMapContentLibrary({transportFor:storage(),knownBoards:['japan']});
  await lib.install(mapFile);
  await lib.install(placesFile);
  await lib.setWorkEnabled(mapFile.mapId,'scribe','sky',true);
  const selection = await lib.prepareSelection(mapFile.mapId);
  assert.deepEqual(selection.works[0].places[1].realmOverride,cave);
  const composed = await composeMapPlaces({...selection,basePlace:async()=>null});
  const data = {worldCalendarContext:boardCalendarContext({mapId:mapFile.mapId,...selection},composed.places)};
  assert.equal(hasWorldCalendar(data),true);
  const sky = resolveWorldCalendar(data,ids[0]);
  assert.equal(sky.realmId,'skies'); assert.deepEqual(sky.calendarSpec,shard);
  const court = resolveWorldCalendar(data,ids[3]);
  assert.equal(court.realmId,'oldcourt'); assert.equal(court.calendarSpec.months.length,13);
  assert.equal(court.calendarSpec.clockMode,'twelve_shichen'); assert.equal(court.daylightProfile,'endless_day');
  assert.equal(court.calendarSpec,resolveWorldCalendar(data,ids[3]).calendarSpec);
  const under = resolveWorldCalendar(data,ids[2]);
  assert.equal(under.realmId,'underground'); assert.equal(under.daylightProfile,'sunless'); assert.equal(under.timeStasis,true);
  assert.equal(under.calendarSpec,sky.calendarSpec);
  assert.deepEqual(under.isolationRegionIds,[ids[1],ids[2]]);
  for (const [regionId,realmId,visible] of [['@any',undefined,false],['@any','skies',false],['@any','underground',true],
    [ids[0],undefined,false],[ids[1],undefined,true]]) assert.equal(realmMaterialVisible(under,{regionId,realmId}),visible);
  assert.equal(resolveWorldCalendar(data,ids[0]).timeStasis,false);
});

test('普通公历、旧自由历、两个作品并存与仅靠地点/个人覆写的入口',()=>{
  const pack = {...work,packKind:'board-addon',mapId:'japan'};
  const board = {id:'japan',works:[pack]};
  const data = {worldCalendarContext:boardCalendarContext(board)};
  const street = {id:'00ABC',name:'车站'};
  assert.equal(resolveWorldCalendar(data,street).realmId,'gregorian');
  assert.equal(resolveWorldCalendar(data,street).calendarSpec,null);
  assert.equal(resolveWorldCalendar(data,ids[2]).realmId,'underground');
  assert.equal(resolveWorldCalendar({workCalendarBase:'free'}).calendarSpec,null);
  assert.equal(hasWorldCalendar({workCalendarBase:'free'}),false);
  const modern = {realmId:'gregorian'};
  const personal = normalizePlaceEdits({created:{ZZ001:{name:'房间',realmOverride:modern}}});
  const onlyPersonal = {placeEdits:personal,worldCalendar:shard};
  assert.equal(resolveWorldCalendar(onlyPersonal,'ZZ001').calendarSpec,null);
  assert.equal(resolveWorldCalendar(onlyPersonal,'ZZ001').realmId,'gregorian');
  assert.equal(hasWorldCalendar({placeEdits:personal}),true);
  const direct = {canonicalPlaceContexts:{rows:{room:{id:'room',realmOverride:{worldCalendar:{months}}}}}};
  assert.equal(hasWorldCalendar(direct),true);
  assert.notEqual(resolveWorldCalendar(direct,'room').realmId,'gregorian');
  assert.equal(resolveWorldCalendar(direct,'room').realmId,resolveWorldCalendar(structuredClone(direct),'room').realmId);
  const spec = resolveWorldCalendar(direct,'room').calendarSpec;
  assert.equal(spec.clockMode,'24h'); assert.equal(spec.weekMode,'seven_day');
  const old = {id:'past',mapFile:{mapId:'past',baseBoardId:'standalone',workId:'sky',authorId:'scribe',calendarBase:'free'}};
  assert.equal(resolveWorldCalendar({worldCalendarContext:boardCalendarContext(old)}).realmId,'@work:scribe/sky');
  assert.deepEqual(workCalendarState({...old,worldCalendar:shard}),{calendarBase:'free',freeSources:[]});
  assert.deepEqual(workCalendarState({...old,mapFile:{...old.mapFile,worldCalendar:shard}}),{calendarBase:'free',freeSources:[]});
  assert.equal(workCalendarState(old).freeSources.length,1);
  const unrelated = {...old.mapFile,workId:'unstructured',worldCalendar:undefined};
  const mixed = {...old,mapFile:{...old.mapFile,worldCalendar:shard},works:[old.mapFile,unrelated]};
  assert.equal(workCalendarState(mixed).freeSources.length,1);
  const unrelatedPoint = {id:'@work:scribe/unstructured/p0001'};
  assert.equal(resolveWorldCalendar({worldCalendarContext:boardCalendarContext(mixed)},unrelatedPoint).calendarSpec,null);
});

test('地域与家庭传入的历法随词条包收取，编号无歧义，邻界不会共用第十三月',async()=>{
  const packageFile = {format:'living-japan-materials',schemaVersion:1,mapId:'japan',authorId:'scribe',workId:'notes',
    title:'城中资料',version:1,worldCalendar:shard,categories:[{id:'event',name:'集会',layer:'EV'}],
    regions:[{id:'basement',name:'地下层',realmOverride:cave}],fragments:[{id:'eve',title:'岁末',regionId:'@any',categoryId:'event',body:'集会。',conditions:{months:[13],daysOfMonth:[35]}}]};
  packageFile.fragments.push({...packageFile.fragments[0],id:'local-eve',regionId:'basement'});
  const shared = createSharedMaterials({mapId:'japan',transportFor:storage()}); await shared.load();
  assert.deepEqual(validateContentFile(packageFile).errors,[]);
  const {key} = await shared.receive(packageFile); await shared.adopt(key,1);
  const lib = shared.registration();
  const frag = Object.values(lib.fragments)[0];
  assert.equal(frag.realmId,'skies'); assert.deepEqual(lib.calendarByRealm.skies,shard);
  for (const data of [{sharedMaterials:lib},{materialLibrary:lib},{materialLibrary:{fragments:{only:{realmId:'skies',regionId:'@any'}}}}]) {
    assert.equal(hasWorldCalendar(data),true);
    const local = resolveWorldCalendar(data);
    assert.equal(local.realmId,'gregorian');
    assert.equal(realmMaterialVisible(local,frag),false);
  }
  const region = Object.values(lib.regions)[0]; assert.deepEqual(region.realmOverride,cave);
  const local = Object.values(lib.fragments).find(row=>row.regionId===region.id);
  assert.equal(local.realmId,'underground');
  assert.ok(realmMaterialVisible({realmId:'underground',isolateParentUniversal:true,isolationRegionIds:[region.id]},local));
  assert.equal(validateContentFile({...packageFile,worldCalendar:{months:[months[0],months[0]]}}).valid,false);
});
