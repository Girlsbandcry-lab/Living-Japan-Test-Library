import test from 'node:test';
import assert from 'node:assert/strict';
import {readPackAttributes} from '../src/work-pack-attributes.js';
import {validateContentFile} from '../src/content-file.js';
import {createMapContentLibrary} from '../src/map-content-library.js';
import {buildWorkZipBundle} from '../src/workbench-zip.js';

const work = {format:'living-japan-author-places',schemaVersion:2,mapId:'japan',authorId:'aki',workId:'school',
  title:'联合学院',version:1,places:[]};
const board = {format:'living-japan-map',schemaVersion:1,mapId:'japan',baseBoardId:'japan',authorId:'aki',
  mapName:'东京',version:1,places:[]};
function fixture() {
  const files = new Map(), captures = [];
  const library = createMapContentLibrary({knownBoards:['japan'],
    transportFor:name=>({read:async()=>structuredClone(files.get(name) ?? null),write:async data=>files.set(name,structuredClone(data))}),
    onActiveChange:async (_id,_index,commit,resolved)=>{await commit(); captures.push(resolved);},
    validatePlacement:(_file,_index,pair)=>[pair.mapFile,...pair.works].filter(Boolean).map(readAttrs),
  });
  return {library, captures};
}
function readAttrs(file) { return [file.calendarBase,file.fictionalStageBoost]; }

test('作品和独立底图严格校验两个独立属性，旧件按板块推断，官方不提权',()=>{
  for (const source of [work,board]) {
    for (const calendarBase of ['gregorian','free']) for (const fictionalStageBoost of [false,true]) {
      assert.equal(validateContentFile({...source,calendarBase,fictionalStageBoost}).valid,true);
    }
    assert.equal(validateContentFile({...source,calendarBase:'other'}).valid,false);
    assert.equal(validateContentFile({...source,fictionalStageBoost:'false'}).valid,false);
  }
  assert.deepEqual(readAttrs(readPackAttributes(work)),['gregorian',false]);
  assert.deepEqual(readAttrs(readPackAttributes({...work,mapId:'modern-europe'})),['gregorian',false]);
  assert.deepEqual(readAttrs(readPackAttributes({...work,mapId:'paris'},{baseBoardId:'modern-europe'})),['gregorian',false]);
  assert.deepEqual(readAttrs(readPackAttributes({...work,mapId:'unlisted'},{baseBoardId:'standalone'})),['free',true]);
  assert.deepEqual(readAttrs(readPackAttributes(work,{isolatedBoard:true})),['free',true]);
  assert.deepEqual(readAttrs(readPackAttributes({...work,bundled:true,calendarBase:'free',fictionalStageBoost:true})),['gregorian',false]);
});

test('旧公历作品补勾和取消均更新运行时与缓存，保留已安装原件和新版本上的玩家设置',async()=>{
  const {library,captures}=fixture();
  await library.install(work);
  await library.setWorkEnabled('japan','aki','school',true);
  const before=captures.length;
  for (const flag of [true,false]) {
    await library.setStageBoost('japan','aki','school',flag);
    const pair=await library.prepareSelection('japan',null,{runtime:true});
    assert.deepEqual(readAttrs(pair.work),['gregorian',flag]);
    assert.deepEqual(pair.resolved,[['gregorian',flag]]);
    assert.deepEqual(captures.at(-1),pair.resolved);
    assert.equal((await library.list()).maps[0].works[0].fictionalStageBoost,flag);
  }
  assert.equal(captures.length,before+2);
  assert.deepEqual(await library.readVersion({type:'places',mapId:'japan',authorId:'aki',workId:'school'}),work);
  await library.install({...work,version:2,calendarBase:'free',fictionalStageBoost:true});
  assert.deepEqual(readAttrs((await library.resolveSelection('japan')).work),['free',false]);
});

test('独立底图单独可开关，原 ZIP 的地图和作品共用偏好，同作者的另一份作品保持独立',async()=>{
  const {library}=fixture();
  const {mapFile,placesFile}=await buildWorkZipBundle({...work,packKind:'standalone-board',
    standaloneMapId:'school-map',places:[{id:'@work:aki/school/p0001',name:'学院',type:'学校',summary:'指挥学院',body:'学院主楼旁设有训练场。'}]});
  delete mapFile.workId;
  for (const part of [mapFile,placesFile]) {delete part.calendarBase; delete part.fictionalStageBoost;}
  await library.install(mapFile,{pairedWorkId:'school'});
  await library.setStageBoost(mapFile.mapId,'aki',null,false);
  assert.deepEqual(readAttrs((await library.prepareSelection(mapFile.mapId)).mapFile),['free',false]);
  await library.install(placesFile);
  await library.setWorkEnabled(mapFile.mapId,'aki','school',true);
  await library.install({...work,workId:'annex',mapId:mapFile.mapId});
  await library.setWorkEnabled(mapFile.mapId,'aki','annex',true);
  for (const flag of [true,false]) {
    await library.setStageBoost(mapFile.mapId,'aki','school',flag);
    const pair=await library.prepareSelection(mapFile.mapId);
    assert.equal(pair.mapFile.workId,'school');
    assert.deepEqual([pair.mapFile,...pair.works].map(readAttrs),[['free',flag],['free',flag],['free',true]]);
    assert.deepEqual(pair.resolved,[pair.mapFile,...pair.works].map(readAttrs));
  }
});
