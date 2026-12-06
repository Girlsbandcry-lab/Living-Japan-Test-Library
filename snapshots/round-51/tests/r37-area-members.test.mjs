import test from 'node:test';
import assert from 'node:assert/strict';
import {createCanonicalPlaces} from '../src/canonical-places.js';
import {extractLivingAreaStems} from '../src/living-area-stems.js';
import {createLivingAreaExpansion} from '../src/living-area-expansion.js';
import {createCanonicalContextPreparer} from '../src/place-identities.js';

test('R37 second core searches the named municipality even when its belt index exceeds sixteen parts', async () => {
  const pref = {id:'pref', name:'海野县', kind:'prefecture'};
  const city = {id:'city', name:'北山市', kind:'city', parentId:pref.id};
  const other = {id:'other', name:'南山市', kind:'city', parentId:pref.id};
  const parts = [...Array.from({length:19}, (_,i) => ({path:'belt-'+i, adminNodeIds:[city.id]})),
    {path:'other', adminNodeIds:[other.id]}];
  const files = new Map(parts.map(part => [part.path, {rows:[]}]));
  files.get('belt-18').rows.push({id:'42001', name:'高原·白石一带', kind:'life_area', livingAreaRole:'large', adminNodeId:city.id});
  files.get('other').rows.push({id:'42002', name:'高原·白石周边', kind:'life_area', livingAreaRole:'small', adminNodeId:other.id});
  const reads=[];
  const catalog = createCanonicalPlaces({index:{runtimeSource:{kind:'overture'}, adminNodes:[pref,city,other],
    canonicalPlaces:{livingAreaIndex:{parts}}}, read:async path => {reads.push(path); return files.get(path);}});
  assert.deepEqual(await catalog.activationCandidates(['海野县白石']), []);
  assert.equal(reads.length,0);
  assert.deepEqual((await catalog.activationCandidates(['北山市白石'])).map(r=>r.id), ['42001']);
  assert.deepEqual(new Set(reads), new Set(parts.slice(0,19).map(p=>p.path)));
  assert.deepEqual((await catalog.activationCandidates(['北山市白石'])).map(r=>r.id), ['42001']);
  assert.equal(reads.length,19);
});

test('R37 direction and exit fragments do not turn into independent neighborhoods in other writing systems', () => {
  for (const suffix of ['周边','周辺','周邊','一帶','驛前']) {
    const values=extractLivingAreaStems({name:'白石·中央駅東口'+suffix, originalName:'原名禁用', livingAreaRole:'small'});
    assert.deepEqual(values.map(r=>r.term), ['白石']);
  }
  assert.deepEqual(extractLivingAreaStems({name:'東側一帶',kind:'life_area'}),[]);
  assert.deepEqual(extractLivingAreaStems({name:'白石驛周邊',kind:'life_area'}).map(r=>r.term),['白石']);
});

test('R37 large belt expands its direct small belts exactly one level in both the full graph and prepared request', async () => {
  const row=(id,name,extra={})=>({id, name, kind:'poi', related:[], ...extra});
  const large=row('43001','高原全境',{livingAreaRole:'large'});
  const small=row('43002','高原街区',{livingAreaRole:'small',summary:'街区简介'});
  const shop=row('43003','林间书铺',{summary:'书铺简介'});
  const office=row('43004','山下办公楼',{kind:'facility'});
  const tenant=row('43005','楼内收藏');
  const nested=row('43006','内部街区',{livingAreaRole:'small',summary:'内街简介'});
  const bottom=row('43007','内街收藏');
  const rows=Object.fromEntries([large,small,shop,office,tenant,nested,bottom].map(r=>[r.id,r]));
  function link(parent,...children) {
    for (const child of children) {
      parent.related.push({kind:'contains',id:child.id});
      child.related.push({kind:'within',id:parent.id});
    }
  }
  link(large,small); link(small,shop,office,nested); link(office,tenant); link(nested,bottom);
  for (const [members,hiddenPlaceIds,expected] of [
    ['all',[],[small.id,shop.id,nested.id]], ['areas',[],[small.id]], ['off',[],[]], ['all',[small.id],[]]
  ]) {
    const options={masterEnabled:true, groups:{}, peerQuotaScene:'uniform', peerUniformQuota:8,
      favoritePlaceIds:[tenant.id,bottom.id], hiddenPlaceIds,
      placeExpansion:{members, memberLimit:12,memberPerCategory:8,peers:false,onlyIntroducedOrFavorite:true}};
    const source={canonicalPlaceContexts:{rows,aliases:{},adminNodes:{}}};
    const extract=plan=>plan.entries[0].members.map(r=>r.id).sort();
    assert.deepEqual(extract(createLivingAreaExpansion(source,[large.id],options)), [...expected].sort());
    const data={},reads=[];
    const catalog={resolveRequestPlace:async id=>{reads.push(id);return rows[id];},
      requestPeerRows:async(ids,owner,{memberTopology})=>ids.map(id=>{
        reads.push(id);
        const {related,...entry}=rows[id];
        const children=related.filter(r=>r.kind==='contains').map(r=>r.id);
        return {...entry, canonicalIndexOnly:true, hasSummary:!!entry.summary, childCount:children.length,
          ...(memberTopology?{listedMemberIds:children}:{})};
      })};
    const prep=await createCanonicalContextPreparer({data,catalog,index:{canonicalPlaces:{},runtimeSource:{kind:'overture'}}});
    const prepared=await prep.prepareRequest([],options,{engine:{data},calendarTrial:true,focusPlaceId:large.id});
    assert.deepEqual(extract(prepared.livingExpansion), [...expected].sort());
    assert.ok(!reads.includes(tenant.id) && !reads.includes(bottom.id));
    if (hiddenPlaceIds.length || members!=='all') assert.ok(!reads.includes(shop.id));
  }
});

test('R37 one-level expansion keeps the total and category limits and respects a disabled administrative group', () => {
  const area={id:'45001',name:'丘陵',livingAreaRole:'large',related:[{kind:'contains',id:'45002'}]};
  const belt={id:'45002',name:'丘陵街道',livingAreaRole:'small',adminNodeId:'district', related:[{kind:'within',id:area.id}]};
  const shops=Array.from({length:8},(_,i)=>({id:String(45003+i),name:'小铺'+i,kind:'poi',summary:'街区小店',
    materialTypeId:i%2?'in.dining.noodles.ramen':'in.specialty.books-craft-music.local-bookstore',related:[{kind:'within',id:belt.id}]}));
  belt.related.push(...shops.map(r=>({kind:'contains',id:r.id})));
  const rows=[area,belt,...shops], data={canonicalPlaceContexts:{rows:Object.fromEntries(rows.map(r=>[r.id,r]))}};
  const preview=(limit,perCategory,groups={})=>createLivingAreaExpansion(data,[area.id],{
    masterEnabled:true,groups,peerQuotaScene:'uniform',peerUniformQuota:12,
    placeExpansion:{members:'all',peers:false,memberLimit:limit,memberPerCategory:perCategory,onlyIntroducedOrFavorite:true}
  },{random:()=>0}).entries[0].members;
  const pair=preview(12,1);
  assert.equal(pair.length,2);
  assert.equal(new Set(pair.map(r=>r.materialTypeId)).size,2);
  assert.equal(preview(1,8).length,1);
  assert.deepEqual(preview(5,5,{LJ_ADMIN_PLACE_district:false}),[]);
});
