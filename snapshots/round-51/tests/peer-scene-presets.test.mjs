import test from 'node:test';
import assert from 'node:assert/strict';
import { peerScenes, normalizePeerScenes, quotaCategoryIds, sceneQuota, effectivePeerQuota, configuredQuota, quotaDifferences, switchQuotaScene, editQuotaProfile } from '../src/peer-quota-profiles.js';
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
test('eight scenes cover every category and the legacy set with the published group/leaf exceptions',()=>{
  assert.equal(peerScenes.length,8);
  for (const [id] of peerScenes) {
    const s=switchQuotaScene(defaults(),id);
    for (const cat of quotaCategoryIds) assert.ok(Number.isInteger(sceneQuota(s,cat)));
  }
  assert.deepEqual(peerScenes.map(([id])=>sceneQuota(switchQuotaScene(defaults(),id),diner)),[3,4,3,2,2,4,1,5]);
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
