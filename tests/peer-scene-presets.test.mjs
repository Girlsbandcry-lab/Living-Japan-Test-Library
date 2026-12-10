import test from 'node:test';
import assert from 'node:assert/strict';
import { automaticPeerScenes, isAdultPeerCategory, peerScenes, normalizePeerScenes, quotaCategoryIds, sceneQuota, effectivePeerQuota, configuredQuota, quotaDifferences, switchQuotaScene, editQuotaProfile } from '../src/peer-quota-profiles.js';
import {selectContextualPeerPlaces} from '../src/peer-time-weights.js';
import {METRO_POINT_CATEGORIES,pointTypeIndex} from '../src/metro-point-categories.js';
import { createUserStore } from '../src/storage.js';
import { updateSparseSettings } from '../src/personal-place-data.js';

const defaults = () => ({...normalizePeerScenes({}),peerPlaceQuotas:{}});
const diner = 'in.dining.teishoku-fast.diner', adult='in.adult.love-hotel.urban-love-hotel';
test('saving a scene removes former sparse overrides and restores only its own edits on return',()=>{
  const daily={...defaults(),peerPlaceQuotas:{[diner]:9}};
  const band=updateSparseSettings(daily,daily,switchQuotaScene(daily,'band'));
  assert.deepEqual(band.peerPlaceQuotas,{});
  assert.deepEqual(band.peerSceneOverrides.daily,{[diner]:9});
  const returned=updateSparseSettings(band,band,switchQuotaScene(band,'daily'));
  assert.deepEqual(returned.peerPlaceQuotas,{[diner]:9});
  assert.ok(!Object.hasOwn(returned.peerSceneOverrides,'daily'));
  const restored=updateSparseSettings(returned,returned,{...returned,peerPlaceQuotas:quotaDifferences(returned,{[diner]:3})});
  assert.deepEqual(restored.peerPlaceQuotas,{});
});
test('手动预设与自动日常回退覆盖全部分类及旧编号',()=>{
  assert.equal(peerScenes.length,9);
  for (const [id] of peerScenes) {
    const s=switchQuotaScene(defaults(),id);
    for (const cat of quotaCategoryIds) assert.ok(Number.isInteger(sceneQuota(s,cat)));
  }
  assert.deepEqual(peerScenes.map(([id])=>sceneQuota(switchQuotaScene(defaults(),id),diner)),[3,4,3,2,2,4,1,5,3]);
  assert.equal(sceneQuota(defaults(),'便'),3);
  assert.equal(sceneQuota(switchQuotaScene(defaults(),'minimal'),'in.retail.convenience-super.warehouse-club'),1);
  assert.equal(sceneQuota(switchQuotaScene(defaults(),'band'),'书'),5);
  const uniform={...defaults(),peerQuotaScene:'uniform',peerUniformQuota:0};
  assert.ok(quotaCategoryIds.every(id=>sceneQuota(uniform,id)===0));
});
test('independent adult setting applies to peers and members without erasing saved quotas',()=>{
  const s=switchQuotaScene(defaults(),'night');
  for (const id of [adult,'风','ex.nightlife-alley.neon-entertainment.fuzoku-district']) {
    assert.equal(effectivePeerQuota(s,id),0);
    assert.equal(effectivePeerQuota(s,id,4),0);
    assert.equal(effectivePeerQuota({...s,adultPlacesMode:'preset'},id),configuredQuota(s,id));
    assert.equal(effectivePeerQuota({...s,adultPlacesMode:'preset'},id,1),1);
  }
  const open={...defaults(),adultPlacesMode:'night_open'};
  assert.equal(effectivePeerQuota(open,adult),2);assert.equal(effectivePeerQuota(open,'in.adult.video-dating.adult-shop'),1);
  assert.equal(effectivePeerQuota(open,diner,7),7);
});
test('edits follow each scene, equality removes the dot, and saved profiles can be renamed, overwritten or deleted',()=>{
  let s=defaults();s.peerPlaceQuotas=quotaDifferences(s,{[diner]:9});
  const original=s;
  s=switchQuotaScene(s,'band');assert.equal(configuredQuota(s,diner),3);
  s=switchQuotaScene(s,'daily');assert.equal(configuredQuota(s,diner),9);
  assert.ok(!Object.hasOwn(quotaDifferences(s,{[diner]:3}),diner));
  s=editQuotaProfile(s,'create','p1','傍晚');
  assert.equal(s.peerQuotaScene,'p1');assert.equal(configuredQuota(s,diner),9);
  s=editQuotaProfile(s,'rename','p1','周末');assert.equal(s.peerQuotaProfiles[0].name,'周末');
  s=switchQuotaScene(s,'minimal');
  s=editQuotaProfile(s,'overwrite','p1');
  s=editQuotaProfile(s,'use','p1');assert.equal(configuredQuota(s,diner),1);
  s=editQuotaProfile(s,'delete','p1');assert.equal(s.peerQuotaScene,'daily');assert.equal(configuredQuota(s,diner),9);
  assert.equal(original.peerQuotaProfiles.length,0);
});
test('user store backup export, preview, apply and readback retain active personal profile and adult mode',async()=>{
  function transport(){let data=null;return {read:async()=>structuredClone(data),write:async value=>{data=structuredClone(value)}}}
  const first=createUserStore({transport:transport()}),second=createUserStore({transport:transport()});
  await Promise.all([first.load(),second.load()]);
  const s=editQuotaProfile({...defaults(),adultPlacesMode:'night_open',peerPlaceQuotas:{[diner]:8}},'create','p2','餐馆');
  await first.update(d=>{d.livingJapanSettings=s;});
  const preview=second.importBackup(first.exportBackup());
  await second.applyImport(preview);const reloaded=(await second.load()).livingJapanSettings;
  assert.equal(reloaded.peerQuotaScene,'p2');assert.equal(reloaded.adultPlacesMode,'night_open');assert.equal(configuredQuota(reloaded,diner),8);
});

test('大中类合计在同馆和片区两次取样间共享，预判容量与实选一致',()=>{
  const rows = METRO_POINT_CATEGORIES.filter(row=>row.isLeaf && row.id.startsWith('in.dining.'))
    .map((type,i)=>({id:'m'+i,name:'店'+i,typeId:type.id}));
  const middle='in.dining.noodles', upper='in.dining';
  const menu=rows.filter(row=>row.typeId.startsWith(middle+'.'));
  const settings=defaults(), opts={settings,random:()=>0};
  const picked=selectContextualPeerPlaces(rows,opts), cap=selectContextualPeerPlaces(rows,{...opts,capacityOnly:true});
  assert.equal(picked.rows.length,sceneQuota(settings,upper));
  assert.equal(cap,picked.rows.length);
  const first=selectContextualPeerPlaces(menu,opts);
  assert.equal(first.rows.length,sceneQuota(settings,middle));
  const spent=new Map(first.rows.map(row=>[row.typeId,1]));
  const second=selectContextualPeerPlaces(rows.filter(row=>!spent.has(row.typeId)),{...opts,usedByCategory:spent});
  assert.equal(second.rows.length+first.rows.length,cap);
  assert.ok(!second.rows.some(row=>row.typeId.startsWith(middle+'.')));
  assert.ok(selectContextualPeerPlaces(rows,{...opts,internalLimit:3}).rows.length>cap);
  assert.equal(selectContextualPeerPlaces(rows,{settings:{...settings,placeExpansion:{memberSceneQuotas:true}},internalLimit:3}).rows.length,cap);
});

test('用户收藏、调大的细类、手工指定父夹上限及统一档优先级',()=>{
  const church=METRO_POINT_CATEGORIES.filter(n=>n.id.startsWith('in.religion.church-cemetery.') && n.isLeaf);
  const rows=church.flatMap(type=>Array.from({length:5},(_,i)=>({id:type.id+i,name:type.label+i,typeId:type.id})));
  const focus=rows.at(-1);
  const defaultsOnly=selectContextualPeerPlaces(rows,{settings:defaults(),favoritePlaceIds:[focus.id],totalLimit:3});
  assert.deepEqual(defaultsOnly.rows,[focus]);
  const own={...defaults(),peerPlaceQuotas:{[focus.typeId]:4}};
  assert.equal(selectContextualPeerPlaces(rows,{settings:own}).rows.length,4);
  own.peerPlaceQuotas['in.religion']=2;
  assert.equal(selectContextualPeerPlaces(rows,{settings:own}).rows.length,2);
  const settings={...defaults(),peerQuotaScene:'uniform',peerUniformQuota:2};
  assert.equal(selectContextualPeerPlaces(rows,{settings}).rows.length,church.length*2);
});

test('同一批全分类点位按剧情改变抽取重心，显式关闭或私人点位始终为零',()=>{
  const rows=METRO_POINT_CATEGORIES.filter(type=>type.isLeaf).map(type=>({id:type.id,name:type.label,typeId:type.id}));
  let seed=271828;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
  function sample(scene,keys) {
    let hits=0;
    for(let round=0;round<18;round++){
      const settings={...defaults(),peerQuotaScene:scene,adultPlacesMode:'hidden'};
      const selected=selectContextualPeerPlaces(rows,{settings,totalLimit:24,random}).rows;
      assert.equal(selected.length,24);
      assert.ok(selected.every(row=>effectivePeerQuota(settings,row.typeId)>0));
      hits+=selected.filter(row=>keys.some(prefix=>row.typeId.startsWith(prefix+'.'))).length;
    }
    return hits/18;
  }
  const scenes=[
    ['daily',['in.retail','in.dining']],
    ['shopping',['in.specialty.fashion-beauty','in.complex-amenities.mall-building','ex.commercial-street']],
    ['band',['in.subculture','in.entertainment']],
    ['night',['in.drinking','ex.nightlife-alley']],
    ['walk',['in.religion','ex.historic-sando','ex.parks-gardens']],
    ['school',['in.education','in.specialty.books-craft-music']],
  ];
  for(const [scene,keys] of scenes) assert.ok(sample(scene,keys)>sample('uniform',keys)+1,scene);
});

test('同级按高频细类倾斜，固定名单缓存识别选景，复制方案保留原来的抽法',()=>{
  const common={id:'A',name:'青空',typeId:'in.retail.convenience-super.konbini'};
  const other={id:'B',name:'晴日',typeId:'in.retail.convenience-super.organic-bulk-natural-food-store'};
  const rows=[common,other],cache={};
  let seed=9123;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
  let count=0;
  const settings=defaults();
  for(let j=0;j<180;j++) if(selectContextualPeerPlaces(rows,{settings,totalLimit:1,random}).rows[0]===common) count++;
  assert.ok(count>128 && count<175,'软权重应优先于同营业条件的小众类，并保留其入选机会：'+count);
  const pick=s=>selectContextualPeerPlaces(rows,{settings:s,totalLimit:1,random,cache});
  pick(settings);const dailyKey=cache.key;
  pick({...settings,peerQuotaScene:'band'});assert.notEqual(cache.key,dailyKey);
  pick(editQuotaProfile(settings,'create','mine','我的日常'));assert.equal(cache.key,dailyKey);
});

test('自动模式下日常的已存微调与本档自定并存，选择目录只含剧情档和自建档',()=>{
  const manual={...defaults(),peerPlaceQuotas:{[diner]:6}};
  const auto=switchQuotaScene(manual,'auto');
  assert.equal(configuredQuota(auto,diner),6);
  assert.deepEqual(quotaDifferences(auto,{[diner]:6}),{[diner]:6});
  assert.deepEqual(automaticPeerScenes({...auto,peerQuotaProfiles:[{id:'mine',name:'我的雨天'}]}).map(row=>row[0]),
    ['daily','shopping','band','night','walk','school','mine']);
});

test('七套预设的成人类额度一致，独立作品自建子类沿显式父夹继承允许、关闭、夜间开放与手动额度',()=>{
  const outdoor='ex.nightlife-alley.neon-entertainment.fuzoku-district';
  const book=[
    {id:adult,name:'旅馆',layer:'IN'},
    {id:'作者的旅馆分类',name:'星云',layer:'IN',parentId:adult},
    {id:'in.adult.video-dating.adult-shop',name:'用品店',layer:'IN'},
    {id:'nightQuarter',name:'夜街',layer:'EX'},
    {id:outdoor,name:'花街',layer:'EX',parentId:'nightQuarter'},
    {id:'作者的小巷',name:'潮巷',layer:'EX',parentId:outdoor},
    {id:'jazz',name:'普通爵士酒吧',layer:'EX',parentId:'nightQuarter'},
  ];
  const data={isolatedBoardRuntime:true,materialLibrary:{categories:book}};
  const index=pointTypeIndex(data), at=hour=>({clockEndpoint:{hour,minute:0,minutes:hour*60}});
  for(const [peerQuotaScene] of peerScenes.slice(0,7)){
    for(const id of [adult,outdoor,'作者的旅馆分类','作者的小巷','in.adult.video-dating.adult-shop']){
      const rows=Array.from({length:5},(_,i)=>({id:id+i,typeId:id,name:'位置'+i}));
      const settings={...defaults(),peerQuotaScene};
      const count=(adultPlacesMode,hour,quotas={})=>selectContextualPeerPlaces(rows,{
        data,settings:{...settings,adultPlacesMode,peerPlaceQuotas:quotas},storyState:at(hour),totalLimit:24,
      }).rows.length;
      assert.equal(effectivePeerQuota({...settings,adultPlacesMode:'preset'},id,undefined,{typeIndex:index,storyState:at(13)}),1);
      assert.equal(count('hidden',22),0);
      assert.equal(count('preset',13),1);
      assert.equal(count('preset',22),1);
      assert.equal(count('night_open',13),0);
      assert.equal(count('night_open',22),id.endsWith('adult-shop') ? 1 : 2);
      assert.equal(count('night_open',22,{[id]:4}),4);
      assert.equal(count('night_open',22,{[id]:0}),0);
      for(const parent of id === '作者的小巷' ? [outdoor] : id === '作者的旅馆分类' ? [adult] : []) {
        assert.equal(count('night_open',22,{[parent]:1}),1);
        assert.equal(count('night_open',22,{[parent]:0}),0);
      }
    }
    assert.equal(isAdultPeerCategory('jazz',index),false);
  }
});
