import test from 'node:test';
import assert from 'node:assert/strict';
import {spatialPlaceTypeIndex} from '../src/spatial-place-types.js';
import {placeTypeChoices, searchPlaceTypes} from '../src/place-type-choices.js';
import {createSharedMaterials} from '../src/shared-materials.js';
import {materialOwnFragmentId} from '../src/material-library.js';
import {JAPAN_SPATIAL_DIRECTORY} from '../data/materials/japan-spatial-directory.js';

test('自建四层分类按实际父编号继承；当前板块独占搜索和默认图标', () => {
  const cat = (id,name,layer,parentId) => ({id,name,layer,parentId});
  const rows = [cat('realm','王都','IN'),cat('guild','法师公会','IN','realm'),
    cat('room','炼金工坊','IN','guild'),cat('stash','魔药窖','IN','room'),cat('trail','苔藓山径','EX')];
  const index = spatialPlaceTypeIndex(rows);
  assert.deepEqual(index.byId.get('stash').pathIds,['realm','guild','room','stash']);
  assert.equal(index.byId.get('stash').iconId,'landmark_bldg');
  assert.equal(index.byId.get('trail').iconId,'ex_city_park');
  const choices = placeTypeChoices(rows);
  for (const term of ['魔药窖','mó yào jiào','myj','炼金 myj']) assert.deepEqual(searchPlaceTypes(choices,term).map(r=>r.id),['stash']);
  assert.deepEqual(searchPlaceTypes(choices,'便利店'),[]);
  const home = JAPAN_SPATIAL_DIRECTORY.find(r=>r.id==='in.private-home');
  const privateRow = spatialPlaceTypeIndex([home,cat('new-room','私人阁楼','IN',home.id)]).byId.get('new-room');
  assert.equal(privateRow.iconId,home.iconId);
  assert.equal(privateRow.standardId,home.id);
  assert.equal(privateRow.isPrivatePlace,true);
  assert.equal(privateRow.peerQuotaZero,true);
});

test('作品的空分类与父夹正文使用可跨地点和词条引用的编号，停用与重开都遵守采用状态', async () => {
  const mapId='fantasy', files=new Map();
  const open=()=>createSharedMaterials({mapId, transportFor:key=>({
    read:async()=>structuredClone(files.get(key)), write:async value=>files.set(key,structuredClone(value)),
  })});
  const root={id:'castle-guild',canonicalId:'castle-guild',name:'公会',nodeRole:'place_type',layer:'IN'};
  const leaf={...root,id:'castle-cellar',canonicalId:'castle-cellar',name:'药窖',parentId:root.id};
  const shared=open(); await shared.load();
  const work=await shared.receive({format:'living-japan-materials',schemaVersion:1,mapId,authorId:'writer',workId:'castle',title:'王都',version:1,
    regions:[],bindings:[],categories:[root,leaf],fragments:[
      {id:'guild-base',categoryId:root.id,title:'常设',regionId:'@any',body:'公会常设通稿',ownBody:true},
    ]});
  await shared.adopt(work.key,work.version);
  const ref=shared.registration().fragments[materialOwnFragmentId(root.id)].sharedBodyRef;
  assert.equal(shared.registration().categories[leaf.id].parentId,root.id);
  assert.equal(shared.list()[0].fragments[0].runtimeId,materialOwnFragmentId(root.id));
  const reopen=open(); await reopen.load();
  assert.equal(reopen.registration().fragments[materialOwnFragmentId(root.id)].sharedBodyRef.hash,ref.hash);
  await reopen.adopt(work.key,null);
  assert.equal(reopen.registration().categories[leaf.id],undefined);
});
