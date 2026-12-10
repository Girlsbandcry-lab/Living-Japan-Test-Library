import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {EX_PLACE_TAXONOMY_V3,IN_PLACE_TAXONOMY_V3,resolvePlaceTaxonomyNode} from '../src/place-taxonomy-v3.js';
import {JAPAN_SPATIAL_DIRECTORY} from '../data/materials/japan-spatial-directory.js';
import {applyMetroPointFixesToRows} from '../scripts/apply-metro-point-fixes.mjs';

test('all 605 metro stage assignments refer to their matching V3.2 leaf',async()=>{
  const rows=[...EX_PLACE_TAXONOMY_V3,...IN_PLACE_TAXONOMY_V3];
  const byId=new Map(rows.map(r=>[r.id,r])), parents=new Set(rows.map(r=>r.parentId));
  assert.equal(byId.size,1050);
  assert.equal(rows.filter(r=>!parents.has(r.id)).length,906);
  for(const id of ['in.culture-leisure.sports-onsen.ball-court-ground','ex.historic-sando.castle-heritage.palace-villa-heritage',
    'in.retail.home-kiosk.general-specialty-shop','ex.historic-sando.kofun-ancient-ruins.monument-stele-ruins']){
    assert.ok(byId.has(id)&&!parents.has(id));
  }
  const venueNodes=JAPAN_SPATIAL_DIRECTORY.filter(row=>row.layer==='IN' && row.nodeRole==='place_type');
  assert.deepEqual(venueNodes,IN_PLACE_TAXONOMY_V3);
  assert.equal(venueNodes.length,896);
  assert.equal(venueNodes.filter(row=>!parents.has(row.id)).length,794);
  const data=JSON.parse(await readFile(new URL('../data/materials/japan-metro-places-SDQ20261130-v4.json',import.meta.url),'utf8'));
  assert.equal(data.version,4);assert.equal(data.places.length,605);
  const explicit=data.places.filter(r=>r.typeId);
  assert.equal(explicit.length,605);
  for(const r of explicit){
    assert.ok(byId.has(r.typeId) && !parents.has(r.typeId),r.id);
    assert.equal(resolvePlaceTaxonomyNode(r).name,byId.get(r.typeId).name,r.id);
    assert.ok(!Object.hasOwn(r,'type') && !Object.hasOwn(r,'defaultEnabled'),r.id);
  }
  const deck=data.places.find(r=>r.id==='051XQ');
  assert.equal(deck.name,'东京铁塔展望台');
  assert.equal(resolvePlaceTaxonomyNode({...deck,typePathIds:['in.adult.video-dating.deai-cafe']}).name,'高塔与摩天楼展望台');
});

test('the supplied row patch keeps the Shinjuku Gyoen garden name and moves its child to the outer venue',()=>{
  const up=id=>({id,kind:'within',membershipKind:'facility_member'});
  const down=id=>({id,kind:'contains',membershipKind:'facility_member'});
  const outer={id:'05ECR',name:'新宿御苑',kind:'facility',related:[down('05ECS')]};
  const shell={id:'05ECS',name:'日本庭园',originalName:'日本庭園',kind:'facility',related:[up('05ECR'),down('05ECT')]};
  const child={id:'05ECT',name:'楽羽亭',kind:'poi',parentId:shell.id,related:[up(shell.id)]};
  const shop={id:'0ABIK',name:'キラリナ京王吉祥寺',kind:'facility',materialTypeId:'in.adult.video-dating.deai-cafe'};
  const target='in.complex-amenities.mall-building.shopping-mall';
  const patch={reclassifications:{[shop.id]:{to:target,type:'综合购物中心',displayType:'综合购物中心',categoryCode:'商',typePathIds:['layer:IN','in.complex-amenities','in.complex-amenities.mall-building',target]}},
    hierarchyFixes:{[shell.id]:{directParentId:outer.id,ultimateParentId:outer.id,reparentChildId:child.id,downgradeKindTo:'poi'}},
    renames:{[shell.id]:{toName:'新宿御苑 日本庭园',preserveOriginalName:'日本庭园'}}};
  const {stats}=applyMetroPointFixesToRows([outer,shell,child,shop],patch);
  assert.deepEqual(stats,{reclassified:1,shellsFlattened:1,childrenReparented:1,renamed:1});
  assert.equal(shell.name,'新宿御苑 日本庭园');assert.equal(shell.originalName,'日本庭園');assert.equal(shell.kind,'poi');
  assert.deepEqual(shell.related,[up(outer.id)]);assert.deepEqual(child.related,[up(outer.id)]);
  assert.ok(outer.related.some(e=>e.kind==='contains'&&e.id===child.id));assert.equal(shop.materialTypeId,target);
});
