import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createMapContentLibrary} from '../src/map-content-library.js';
import {canonicalContent,createContentReleases} from '../src/content-releases.js';
import {canonicalPlaceTypeNode} from '../src/place-taxonomy-v3.js';
import {cleanAuthorFile} from '../src/author-prose.js';
const work=JSON.parse(await readFile(new URL('../data/materials/japan-metro-places-SDQ20261130-v4.json',import.meta.url),'utf8'));
const key=JSON.stringify([work.authorId,work.workId]),catalog='living-japan-author-catalog.json';
const {mapId,authorId,workId}=work;
const favoriteIds=[work.places[0].id],oldHash='405c4803c4174a1b3db624a3839e291b96d3d027bd22823b8081f5ffc09353af';
function account(works=[]){
 const files=new Map([[catalog,{format:'living-japan-author-catalog',schemaVersion:2,maps:[{mapId,selected:key,works,geometries:[]}]}],
 ['living-japan-user-data.json',{favoritePlaceIds:['mine'],edits:{personal:'保留'},places:['用户新增地点']}]]);
 const transportFor=name=>({read:async()=>structuredClone(files.get(name)??null),write:async value=>files.set(name,structuredClone(value))});
 const library=previousReleaseHashes=>createMapContentLibrary({knownBoards:[mapId],transportFor,readHighWater:async()=>'00004',loadBundledPlaces:async()=>({work,favoriteIds,previousReleaseHashes})});
 return {files,transportFor,library};
}
test('旧存档只保存已选作者作品时，冷启动得到 605 个地点、605 个精确分类与新发号下限',async()=>{
 const {library,files}=account();const saved=structuredClone([...files]);
 const lib=library([oldHash]);const active=await lib.active(mapId);
 assert.equal(active.version,4);assert.equal(active.places.length,605);assert.equal(active.places.filter(p=>canonicalPlaceTypeNode(p.typeId)?.name).length,605);
 assert.deepEqual(lib.bundledFavoriteIds(active),favoriteIds);assert.equal((await lib.list()).maps[0].highWater,'0F0G7');assert.deepEqual([...files],saved);
});
test('独立安装的官方旧版使用内置新版，保留个人历史、选择、草稿、覆盖与收藏',async()=>{
 const {files,transportFor,library}=account();const releases=createContentReleases(transportFor);
 const make=async(title,version)=>{
  const file=canonicalContent(cleanAuthorFile({...work,title,version,places:work.places.slice(0,1)})),hash=await releases.hash(file),plan=await releases.planAuthor(file);
  await releases.save(file,hash,plan);return {authorId,workId,title,version,hash,indexHash:plan.indexHash,proseVersion:1};
 };
 const personal=await make('个人历史稿',1),previous=await make('官方上一版',2);
 const record={...previous,previous:[personal]};
 files.get(catalog).maps[0].works=[record];const overlay=structuredClone(files.get('living-japan-user-data.json'));
 const lib=library([previous.hash]);assert.equal((await lib.active(mapId)).version,4);
 const ref={type:'places',mapId,workId,authorId};assert.equal((await lib.readVersion({...ref,hash:personal.hash})).title,'个人历史稿');
 await lib.saveDraft({...work,title:'尚未发布的个人草稿'});await lib.reservePlaceIds(mapId,1);
 assert.deepEqual(files.get(catalog).maps[0].works,[record]);assert.deepEqual(files.get('living-japan-user-data.json'),overlay);
 const reopened=library([previous.hash]);assert.equal((await reopened.active(mapId)).version,4);assert.equal((await reopened.readDraft(mapId,authorId,workId)).title,'尚未发布的个人草稿');
 assert.equal((await reopened.readVersion({...ref,hash:previous.hash})).title,'官方上一版');
 files.get(catalog).maps[0].works=[{...personal,previous:[previous]}];
 assert.equal((await library([previous.hash]).active(mapId)).title,'个人历史稿');
});
