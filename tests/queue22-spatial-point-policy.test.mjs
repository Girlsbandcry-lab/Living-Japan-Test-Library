import test from 'node:test';
import assert from 'node:assert/strict';
import {spatialPlaceTypeIndex} from '../src/spatial-place-types.js';
import {JAPAN_SPATIAL_DIRECTORY} from '../data/materials/japan-spatial-directory.js';
import {mapPointIconId} from '../src/map-point-icons.js';
import {isMapPointVisible,normalizeMapPointVisibility,setMapPointVisibility} from '../src/map-point-categories.js';
import {configuredQuota,editQuotaProfile,quotaDifferences} from '../src/peer-quota-profiles.js';
import {quickScenePatch} from '../src/quick-controls.js';
import {selectContextualPeerPlaces} from '../src/peer-time-weights.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('自建子类共享上级名额和图标，关闭父夹、私人固定零和个人方案均生效',()=>{
  const parent='in.retail.convenience-super', hidden='in.private-home';
  const custom=(id,parentId)=>({id,name:id,layer:'IN',parentId});
  const rows=[...JAPAN_SPATIAL_DIRECTORY,custom('店甲',parent),custom('店乙',parent),custom('内室',hidden)];
  const index=spatialPlaceTypeIndex(rows), data={materialLibrary:{categories:rows}};
  const places=['店甲','店乙','内室'].map((id,i)=>({id:'place'+i,name:id,typeId:id,typePathIds:['layer:IN',parent]}));
  assert.equal(mapPointIconId(places[0],index),mapPointIconId({typeId:parent}));
  const visibility=normalizeMapPointVisibility({[parent]:false},index);
  assert.equal(isMapPointVisible(places[0],visibility),false);
  assert.equal(isMapPointVisible(places[0],normalizeMapPointVisibility({[parent]:false,'店甲':true},index),index),true);
  const settings={peerQuotaScene:'daily',peerPlaceQuotas:{[parent]:1,'内室':20},peerQuotaProfiles:[],peerSceneOverrides:{}};
  const select=(current)=>selectContextualPeerPlaces(places,{data,settings:current,random:()=>0});
  assert.equal(configuredQuota(settings,'店乙',index),1);
  assert.equal(configuredQuota(settings,'内室',index),0);
  assert.deepEqual(setMapPointVisibility({},['店甲',parent,'店乙'],false,index),{[parent]:false});
  assert.deepEqual(quotaDifferences({...settings,peerPlaceQuotas:{}},{'店乙':4,[parent]:4},index),{[parent]:4});
  const switched=quickScenePatch({...settings,peerPlaceQuotas:{[parent]:4}},'night',()=>({'店乙':1}),undefined,index);
  assert.deepEqual(switched.peerSceneOverrides.daily,{[parent]:4,'店乙':1});
  const shared=select(settings);
  assert.deepEqual(shared.groups.map(g=>[g.categoryId,g.quota]),[[parent,1]]);
  assert.equal(shared.rows.length,1);
  const personal={...settings,peerPlaceQuotas:{...settings.peerPlaceQuotas,'店乙':2}};
  assert.deepEqual(select(personal).groups.map(g=>[g.categoryId,g.quota]),[[parent,1],['店乙',2]]);
  const saved=editQuotaProfile(personal,'create','mine','我的方案',index,rows.map(row=>row.id));
  assert.equal(configuredQuota(saved,'店乙',index),2);
  assert.equal(Object.hasOwn(saved.peerQuotaProfiles[0].quotas,'店甲'),false);
  assert.equal(configuredQuota(saved,'店甲',index),1);
});

test('独立板块用当前大类徽章绘制图钉，父夹开关同步隐藏和恢复实际图钉',systemBrowser,async t=>{
  const result=await runLayoutCheck(t,['desktop','portrait','mobile'],`
    import {createBoardMap} from '../src/board-map.js';
    import {spatialPlaceTypeIndex} from '../src/spatial-place-types.js';`,async()=>{
    const rows=[{id:'hall',layer:'IN',name:'大厅'},{id:'room',parentId:'hall',layer:'IN',name:'侧室'},{id:'courtyard',layer:'EX',name:'城外'}];
    const index=spatialPlaceTypeIndex(rows);
    const host=document.createElement('section');document.body.append(host);
    const coordinates={mapId:'sheet',mapX:0.5,mapY:0.5};
    const map=createBoardMap(host,{board:{id:'castle',maps:[{id:'sheet'}]},catalog:{mapPlaces:()=>[
      {id:'one',typeId:'room',name:'侧室',coordinates},{id:'two',typeId:'courtyard',name:'城外',coordinates}]}});
    const markers=()=>[...host.querySelectorAll('.lj-board-marker canvas')].map(el=>el.dataset.pointIcon).join('|');
    const indoor=index.byId.get('hall').iconId,outdoor=index.byId.get('courtyard').iconId;
    map.setPointVisibility({},index);
    if (markers()!==indoor+'|'+outdoor) throw Error(markers());
    map.setPointVisibility({hall:false},index);
    if (markers()!==outdoor) throw Error('父夹关闭后 '+markers());
    map.setPointVisibility({},index);
    if (markers()!==indoor+'|'+outdoor) throw Error('恢复后 '+markers());
    map.destroy();host.remove();
  });
  assert.deepEqual(result,['ok','ok','ok']);
});
