import test from 'node:test';
import assert from 'node:assert/strict';
import {upgradeAccountStorage} from '../src/storage-upgrade.js';
import {storageUpgradeMarker} from '../src/storage-upgrade-entry.js';
import {retiredRuntimeGroups} from '../src/retired-runtime-groups.js';
import {packSha256} from '../src/region-pack-resources.js';
import {materialPackageId,materialGroupId} from '../src/material-library.js';
import {migrateFlattenedEventState} from '../src/flattened-event-migration.js';
import {retireProfileScaffolds} from '../src/upgrade-profile.js';
import {createContentReleases} from '../src/content-releases.js';

const body = hash=>'living-japan-material-body-' + hash + '.json';
const pack = hash=>'living-japan-pack-' + hash + '.json.gz';
const release = hash=>'living-japan-author-release-' + hash + '.json';
const block = hash=>'living-japan-content-block-' + hash + '.json';
const catalog = 'living-japan-author-catalog.json', registry = 'living-japan-region-packs.json';
const main = 'living-japan-user-data.json', empty = 'living-japan-user-blank.json';
const receipts = map=>'living-japan-material-receipts-' + map + '.json';
const hash = value=>packSha256(new TextEncoder().encode(value));
const h = n=>n.toString(16).padStart(64,'0');

function host(entries,{attached=[]}={}) {
  const files = new Map(Object.entries(entries)), writes=[], deleted=[];
  let scans=0;
  const transportFor = filename=>({filename,
    read:async()=>structuredClone(files.get(filename) ?? null),
    write:async value=>{ writes.push(filename); files.set(filename,structuredClone(value)); }});
  const options = {transportFor,mapIds:['japan','blank'],profileFiles:[main,empty],migrateEvents:()=>false,
    inventory:{list:async()=>{ scans++; return new Set([...files.keys()].filter(name=>!attached.includes(name))); },
      existing:async names=>names.filter(name=>files.has(name)),
      remove:async name=>{ deleted.push(name); files.delete(name); }}};
  return {files,writes,deleted,options,scans:()=>scans};
}

test('四层升级认领旧活动、保住逐板块改稿并物理回收旧块，二次启动不再列文件',async()=>{
  assert.equal(retiredRuntimeGroups.size,191);
  const event='@TABCDEFGH', region='LJ_MATERIAL_REGION_metro', shell='@own/tn.weather/jp';
  const f1='@FABCDEFG1', f2='@FABCDEFG2';
  const target=new Map([[event,{id:event,name:'泼水',parentId:'@T00000001',regionId:'jp',fragmentIds:[f1,f2]}]]);
  const personal = {favorites:['10000'],myText:'我的原稿',placeEdits:{created:{'10000':{name:'我的楼'}}},anchors:{human:'10000'}};
  const protectedEdition={version:1,fragments:[{id:'F1',bodyRef:{hash:h(1)}}]};
  const rig=host({
    [main]:{...personal,livingJapanSettings:{tnAutoRegional:{},groups:{...Object.fromEntries([...retiredRuntimeGroups].map(id=>[id,false])),
      [materialGroupId(event)]:false,[region]:false,'my-category':true}},materialLibrary:{fragments:{[shell]:{body:''}}}},
    [empty]:{livingJapanSettings:{tnAutoRegional:'all'},materialLibrary:{fragments:{[shell]:{body:personal.myText},other:{sharedBodyRef:{hash:h(3)}}}}},
    [receipts('blank')]:{version:2,works:[{active:null,versions:[protectedEdition]}]},
    [body(h(1))]:'未采用的收藏版',[body(h(2))]:'真正的孤儿',[body(h(3))]:'个人片段引用',
    [registry]:{schemaVersion:2,packages:{one:{installed:{manifest:{chunks:[{sha256:h(4)}]}},pending:{manifest:{chunks:[{sha256:h(5)}]}},retainedPending:[h(6)]}},
      chunks:Object.fromEntries([4,5,6,7].map(id=>[h(id),{}])),cleanup:[h(7)]},
    [pack(h(4))]:1,[pack(h(5))]:2,[pack(h(6))]:3,[pack(h(7))]:4,[pack(h(8))]:5,
    [catalog]:{schemaVersion:2,maps:[{mapId:'japan',works:[{hash:h(9)}]}]},
    [release(h(9))]:{format:'living-japan-author-body-index',places:[{body:{hash:h(10)}}]},
    [block(h(10))]:'现用作者块',[block(h(11))]:{format:'living-japan-retired-author-data'},
    [release(h(12))]:{format:'living-japan-retired-author-data'},[block(h(13))]:'手工草稿',
    'other-plugin.json':{unrelated:true},
  },{attached:[receipts('blank'),empty]});
  await upgradeAccountStorage({...rig.options,migrateEvents:p=>migrateFlattenedEventState(p,target)});
  assert.deepEqual(rig.files.get(main).livingJapanSettings,{groups:{[region]:false,'my-category':true},packages:{[materialPackageId(f1)]:false,[materialPackageId(f2)]:false}});
  for (const [key,value] of Object.entries(personal)) assert.deepEqual(rig.files.get(main)[key],value);
  assert.deepEqual(rig.files.get(main).materialLibrary.fragments,{});
  assert.equal(rig.files.get(empty).materialLibrary.fragments[shell].body,personal.myText);
  assert.deepEqual(rig.files.get(empty).livingJapanSettings,{});
  assert.deepEqual(rig.deleted.sort(),[body(h(2)),pack(h(7)),pack(h(8)),block(h(11)),release(h(12))].sort());
  assert.deepEqual(Object.keys(rig.files.get(registry).chunks),[h(4),h(5),h(6)]);
  assert.ok(rig.files.has('other-plugin.json') && rig.files.has(block(h(13))));
  const writes=[...rig.writes]; await upgradeAccountStorage(rig.options);
  assert.equal(rig.scans(),1);assert.deepEqual(rig.writes,writes);
});

test('两个仍在第一版的非当前板块先迁移收稿本，再删除旧跳转且保留新正文',async()=>{
  const raw='原稿正文。', clean=await hash(raw);
  const prior=await hash('旧版带说明的原稿');
  const index={version:1,works:[{key:h(99),authorId:'me',workId:'writing',active:1,versions:[{version:1,
    categories:[{id:'T00000001',name:'外部活动',layer:'EV'}],fragments:[{id:'F00000001',categoryId:'T00000001',regionId:'jp',bodyRef:{hash:prior,hasText:true}}]}]}]};
  const rig=host({[receipts('blank')]:index,[receipts('japan')]:index,[body(prior)]:{cleanHash:clean},[body(clean)]:raw,[body(h(77))]:'旧孤儿'});
  await upgradeAccountStorage(rig.options);
  for(const id of ['japan','blank']) {
    const result=rig.files.get(receipts(id)), ref=result.works[0].versions[0].fragments[0].bodyRef.hash;
    assert.equal(result.version,2);
    assert.equal(ref,clean); assert.equal(rig.files.get(body(ref)),raw);
  }
  assert.ok(!rig.files.has(body(prior)) && !rig.files.has(body(h(77))));
});

test('遇到未知收稿格式或读盘错误不标记完成，恢复后可重试',async()=>{
  const rig=host({[receipts('blank')]:{version:9,works:[]},[body(h(1))]:'唯一一份'});
  await assert.rejects(upgradeAccountStorage(rig.options),/收稿目录/);
  assert.equal(rig.files.has(storageUpgradeMarker),false);assert.deepEqual(rig.deleted,[]);
  rig.files.set(receipts('blank'),{version:2,works:[]});
  await upgradeAccountStorage(rig.options);
  assert.ok(rig.files.has(storageUpgradeMarker));assert.equal(rig.scans(),2);
});

test('标记完成后才退役的作者文件也由原生删除接口及时清除',async()=>{
  const name=block(h(22)), removed=[], original=new Map([[name,'旧稿']]);
  const releases=createContentReleases(filename=>({read:async()=>original.get(filename),remove:async()=>{
    if(original.delete(filename)) removed.push(filename);
  }}));
  await releases.clearRetired({type:'block',hash:h(22)});
  await releases.clearRetired({type:'block',hash:h(22)});
  assert.deepEqual(removed,[name]);assert.equal(original.size,0);
});

test('旧时段物候的关闭意图移到当前分类，地区开关、自建同号与右侧正文均保留',()=>{
  const from=materialGroupId('tn.light.dawn','metro'), to=materialGroupId('tn.light.slot-03-06','metro');
  const shell='@own/in.venue/';
  const profile={livingJapanSettings:{groups:{[from]:false}},materialLibrary:{fragments:{[shell]:{body:''}}}};
  assert.equal(retireProfileScaffolds(profile),true);assert.deepEqual(profile.livingJapanSettings.groups,{[to]:false});
  assert.ok(profile.materialLibrary.fragments[shell]);assert.equal(retireProfileScaffolds(profile),false);
  profile.materialLibrary.categories={'tn.light.dawn':{id:'tn.light.dawn',layer:'TN'}};
  profile.livingJapanSettings.groups[from]=false;
  assert.equal(retireProfileScaffolds(profile),false);
});
