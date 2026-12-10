import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {EX_PLACE_TAXONOMY_V3, IN_PLACE_TAXONOMY_V3, canonicalPlaceTypeNode} from '../src/place-taxonomy-v3.js';
import {PLACE_EDIT_TYPES} from '../src/place-edits.js';
import {V32_LEAF_ICON_OVERRIDES} from '../src/place-icon-overrides-v32.js';
import {configuredAdultQuota, configuredQuota, effectivePeerQuota, normalizePeerScenes, peerScenes, quotaDifferences, sceneQuota} from '../src/peer-quota-profiles.js';
import {editableGroupCategoryIds} from '../ui/peer-quota-controls.js';
import {categoryScheduleKey, selectContextualPeerPlaces, TIME_SCHEDULES} from '../src/peer-time-weights.js';
import {resolveCastSceneForPlace, SCENE_MAP} from '../src/cast-drama-actions.js';
import {buildAnchorWorldbookEntryText, materializeCandidateSelection} from '../src/cast-anchor-planner.js';

const nodes = [...IN_PLACE_TAXONOMY_V3,...EX_PLACE_TAXONOMY_V3];
const privateRoot = 'in.private-home';
const closed = nodes.filter(n=>n.peerQuotaZero);
const leaves = nodes.filter(n=>n.isLeaf);

test('906 个细类和 144 个上级分类都有独立的官方展开归纳签', () => {
  for (const node of nodes) {
    assert.equal(typeof node.defaultExpansionTag, 'string', node.id);
    assert.ok(node.defaultExpansionTag.trim(), node.id);
    assert.equal(node.expansionTag, undefined, node.id);
  }
  for (const [id, expected] of [
    ['in.dining', '餐饮店'],
    ['in.dining.cafe-sweets.chain-cafe', '咖啡馆'],
    ['in.dining.cafe-sweets.boutique-cafe', '咖啡馆'],
    ['in.dining.cafe-sweets.kissaten', '复古咖啡馆'],
    ['in.dining.teishoku-fast.pizza-sandwich', '披萨与三明治店'],
    ['in.medical-life.hospital-clinic.orthopedic-rehab-clinic', '骨科诊所'],
    ['in.medical-life.hospital-clinic.aesthetic-derma-clinic', '医美诊所'],
    ['ex.mountains-rural.open-viewpoint.summit-cape-deck', '露天观景台'],
  ]) {
    assert.equal(canonicalPlaceTypeNode(id).defaultExpansionTag, expected, id);
  }
});

test('V3.2 原包全部分类、文字、父子关系和时段逐字段一致；私人标记贯穿四棵子树', () => {
  assert.equal(nodes.length,1050);
  assert.equal(new Set(nodes.map(n=>n.id)).size,1050);
  assert.equal(nodes.filter(n=>!n.parentId).length,30);
  assert.equal(leaves.length,906);
  assert.equal(closed.length,245);
  assert.equal(closed.filter(n=>!n.isPrivatePlace).length,52);
  assert.deepEqual(nodes.filter(n=>n.isPrivatePlace && !n.parentId).map(n=>n.id).sort(),[
    privateRoot,'in.restricted-underground','in.storage-hideout','in.workplace-backstage']);
  const ordered = nodes.slice().sort((a,b)=>a.id<b.id ? -1 : a.id>b.id ? 1 : 0);
  const fields = ordered.map(n=>[n.id,n.name,n.parentId,n.layer,n.nodeRole,n.prefix,n.iconId,n.isLeaf,n.isNewV32,
    n.blueprintNo??null,n.schedule??null,n.adult===true,n.isPrivatePlace,n.peerQuotaZero]);
  // Independently calculated from the 59B upstream ZIP and the approved 61D artwork.
  const mapped = ordered.filter(n=>Object.hasOwn(V32_LEAF_ICON_OVERRIDES,n.id));
  const unchanged = ordered.filter(n=>!Object.hasOwn(V32_LEAF_ICON_OVERRIDES,n.id));
  assert.equal(mapped.length,127);
  assert.equal(unchanged.length,923);
  const iconHash = rows => createHash('sha256').update(JSON.stringify(rows.map(n=>[n.id,n.iconId]))).digest('hex');
  assert.equal(iconHash(mapped),'f50a78245bda099f9820729e22cee3efc8642aff000e2b0b76abd64a057852fa');
  assert.equal(iconHash(unchanged),'cfd085400367a351b081a2ca6e5008c18deb1294e2bee4ad8e9ff13ab93c1cf4');
  assert.equal(createHash('sha256').update(JSON.stringify(fields)).digest('hex'),
    'e08a54619034636c19ab3f5993a4ce65684996dad5bae14cdef6907a026c42e0');
  const choices = new Map(PLACE_EDIT_TYPES.map(r=>[r.id,r]));
  for (const n of nodes) {
    if (n.parentId) assert.ok(canonicalPlaceTypeNode(n.parentId));
    if (canonicalPlaceTypeNode(n.parentId)?.isPrivatePlace) assert.ok(n.isPrivatePlace && n.peerQuotaZero,n.id);
    assert.equal(choices.get(n.id)?.isPrivatePlace,n.isPrivatePlace,n.id);
  }
});

test('七种日常场景、统一及旧个人方案的街边有效配额为零，直接挂进角色据点仍可用', () => {
  for (const [scene] of [...peerScenes,['saved']]) {
    const edits = Object.fromEntries(closed.map(n=>[n.id,19]));
    const saved = {peerQuotaScene:scene,peerUniformQuota:20,peerPlaceQuotas:edits,
      peerQuotaProfiles:[{id:'saved',name:'旧方案',quotas:edits}],peerSceneOverrides:{daily:edits},
      placeExpansion:{memberSceneQuotas:false},adultPlacesMode:'night_open'};
    const settings = {...saved,...normalizePeerScenes(saved)};
    for (const n of closed) {
      assert.equal(sceneQuota(settings,n.id),0,n.id);
      assert.equal(configuredQuota(settings,n.id),0,n.id);
      assert.equal(configuredAdultQuota(settings,n.id),0,n.id);
      assert.equal(effectivePeerQuota(settings,n.id,19),0,n.id);
    }
    assert.equal(settings.peerQuotaProfiles[0].quotas[privateRoot],19,'只限制生效，不破坏旧个人存档');
    assert.deepEqual(editableGroupCategoryIds([privateRoot,'in.dining'],settings),['in.dining']);
    assert.equal(quotaDifferences(settings,{[privateRoot]:6})[privateRoot],19);
  }
  const secret = {id:'private-home-example',typeId:leaves.find(n=>n.isPrivatePlace).id,name:'自选住处'};
  const publicRow = {id:'public-example',typeId:'in.dining.noodles.ramen',name:'附近拉面店'};
  for (const bypass of [true,false]) {
    const result = selectContextualPeerPlaces([secret,publicRow],{ignoreCategoryQuotas:bypass,internalLimit:20,
      favoritePlaceIds:[secret.id],settings:{peerQuotaScene:'daily',peerPlaceQuotas:{[secret.typeId]:20}},totalLimit:20});
    assert.deepEqual(result.rows.map(n=>n.id),[publicRow.id]);
  }
  const home = {path:'住宅区·自选住处',note:'作者指定',placeId:secret.id};
  const explicit = materializeCandidateSelection({name:'测试人物',homeCandidates:[home],workKind:'无'});
  assert.equal(explicit.home.placeId,secret.id);
  assert.ok(buildAnchorWorldbookEntryText([explicit]).includes(home.path));
});

test('906 个活动类别全部落入有效营业时段及动作组，后台不会被当作顾客场所', () => {
  const choices = new Set();
  for (const n of leaves) {
    const schedule = categoryScheduleKey(n.id);
    assert.ok(Object.hasOwn(TIME_SCHEDULES,schedule),n.id);
    if (n.isNewV32) assert.equal(schedule,n.schedule,n.id);
    const {scene,sceneId} = resolveCastSceneForPlace({typeId:n.id,name:n.name});
    assert.equal(scene,SCENE_MAP[sceneId]);
    assert.ok(scene.actions.length,n.id);
    choices.add(sceneId);
  }
  assert.ok(choices.size>30);
  for (const [suffix,expected] of [
    ['private-closed-garage','s20'],['it-dev-server-callcenter','s22a'],
    ['konbini-super-walkin-cooler-backroom','s22a'],['pro-recording-control-booth','s09b'],
    ['usfj-commissary-bx-enlisted-club','s17b'],['coast-guard-cutter-bridge-rescue','s17b'],
  ]) {
    const n = leaves.find(row=>row.id.endsWith('.'+suffix));
    assert.equal(resolveCastSceneForPlace({typeId:n.id,name:n.name}).sceneId,expected,n.id);
  }
});
