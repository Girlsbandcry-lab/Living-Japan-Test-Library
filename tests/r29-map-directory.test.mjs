import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {capitalWorkTypes} from './fixtures/round47-capital/capital-map-medium/index.js';
import {rebuildCapitalDirectory} from '../scripts/metro-release/capital-directory-types.mjs';
import {buildCapitalPlaceDirectory,applyCapitalPlaceDirectory,capitalTenantOwners,changedFacilityParents} from '../src/capital-map-directory.js';
import {capitalBuildingKind,capitalCandidateProfile,capitalOrdinaryVisible,cutMapName} from '../src/map-levels.js';
import {fillCapitalMapQuota} from '../src/capital-map-quota.js';
import {createRegionService} from '../src/catalog.js';
import {canonicalPlaceTypeNode} from '../src/place-taxonomy-v3.js';
import {canonicalAliasBucket} from '../src/canonical-places.js';

test('狭窄画布短名保留分馆和街区方位，普通店名仍从头截取',()=>{
  const width = text => Array.from(text).reduce((n,c)=>n+(c.charCodeAt(0)>0x2e7f?1:.56),0);
  for(const suffix of ['东街区','西街区','南館','北棟','ANNEX','West Wing','Tower','２号館']){
    const name='海港生活购物长廊 '+suffix;
    const short=cutMapName(name,8);
    assert.ok(short.endsWith('…'+suffix),short);
    assert.ok(width(short)<=8,short);
    assert.equal(cutMapName(name,50),name);
    assert.ok(width(cutMapName(name,2))<=2);
  }
  assert.ok(cutMapName('购物长廊日本桥ANNEX',7).endsWith('…ANNEX'));
  assert.equal(cutMapName('浅草日常食堂 Coffee',4),'浅草日常…');
  assert.equal(cutMapName('浅草日常食堂 MONEYTOWER',4),'浅草日常…');
});

test('按同ID正式表面名和直接下级校准锚点，跨区母楼按真实父边查找', async()=>{
  const node=(id,name,kind,type,childCount,parents=[])=>({id,name,childCount,parents:parents.map(id=>({id})),
    adminNodeId:'district',peer:{kind,materialTypeId:type,typePathIds:['layer:IN',type]}});
  const shop='in.dining.teishoku-fast.diner',mall='in.complex-amenities.mall-building.shopping-mall';
  const nodes={east:{nodes:[node('hall','港口购物中心3','facility',mall,2),node('hotel','港口酒店','facility','in.living-work.hotel-lodging.business-hotel',1),
    node('town','港口街区','life_area','ex.commercial-street.arcade-shotengai.local-shotengai',2)]},
    west:{nodes:[node('shop','店','poi',shop,0,['hall','hotel']),node('outside','街边店','poi',shop,0,['town'])]}};
  const dir=await buildCapitalPlaceDirectory([{path:'east'},{path:'west'}],p=>nodes[p],
    ['old','missing','hotel','town'],async id=>id==='old'?{id:'hall'}:null);
  const anchor=applyCapitalPlaceDirectory({id:'old',name:'旧名',shortName:'过时',childCount:99,x:2,y:5},dir);
  assert.deepEqual([anchor.id,anchor.name,anchor.childCount,anchor.shortName,anchor.x,anchor.y],['hall','港口购物中心3',2,undefined,2,5]);
  assert.equal(applyCapitalPlaceDirectory({id:'missing',name:'未知'},dir),null);
  assert.equal(capitalTenantOwners(dir).get('shop'),'venue');
  assert.equal(capitalTenantOwners(dir).has('outside'),false);
  assert.deepEqual(anchor.typePathIds,['layer:IN',mall]);
});
test('个人改名、隐藏或重复陈述原归属无需重数；真实迁移、撤下与新建只重数受影响的母体',()=>{
  const directory={children:{east:['both','moved','removed'],west:['both'],other:['kept']}};
  assert.deepEqual(changedFacilityParents(directory,[]),[]);
  assert.deepEqual(changedFacilityParents(directory,[['both',['west','east','east']],['kept',['other']]]),[]);
  assert.deepEqual(changedFacilityParents(directory,[['both',['west']]]),['east']);
  assert.deepEqual(new Set(changedFacilityParents(directory,[['moved',['west']],['removed',[]],['new',['third']]])),new Set(['east','west','third']));
});

test('大型商场按真实规模归入场馆，目录跨楼层传递且多父边和循环不漏租户',()=>{
  const building={kind:'facility',name:'商业楼',typeId:'in.complex-amenities.mall-building.zakkyo-biru'};
  assert.equal(capitalBuildingKind({...building,childCount:49}),'ordinary');
  assert.equal(capitalBuildingKind({...building,childCount:50}),'venue');
  assert.equal(capitalCandidateProfile({...building,childCount:50},{scale:.45}).rank,250);
  const children={venue:['wing'],wing:['basement'],basement:['wing','venue','shop'],office:['shop','outside']};
  const indoor={office:'ordinary',wing:'ordinary',venue:'venue'};
  const owned=capitalTenantOwners({children,indoor});
  for(const id of ['wing','basement','shop'])assert.equal(owned.get(id),'venue',id);
  assert.notEqual(owned.get('venue'),'venue');
  assert.equal(owned.get('outside'),'ordinary');
});

test('旧版全部150个作品显式分类仍可从同期派生目录读取，保留四个母馆与东京巨蛋城跨楼层门店',()=>{
  const directory=JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/round47-capital/capital-map-medium/place-directory.json.gz',import.meta.url))));
  const work=Object.entries(capitalWorkTypes).map(([id,[typeId,type]])=>[id,typeId,type]).sort(([a],[b])=>a.localeCompare(b));
  assert.equal(work.length,150);
  // Computed from the explicit assignments in the 6a06000 bundled work, independently of either map fixture.
  assert.equal(createHash('sha256').update(JSON.stringify(work)).digest('hex'),'c70e1103b5a07eec5dfba743e197086e2cbbd9ad28438282dbffc5aa464d9167');
  for(const [id,typeId,type] of work) {
    const row=applyCapitalPlaceDirectory({id},directory);
    assert.equal(row?.typeId,typeId,id);assert.equal(row.type,type,id);
    assert.equal(row.typePathIds.at(-1),typeId,id);
  }
  for(const id of ['04B85','04MIH','04Y41','05TOG'])assert.equal(directory.indoor[id],'venue',id);
  assert.ok(directory.children['05TOG'].includes('05TSJ'));
  const owners=capitalTenantOwners(directory);
  assert.equal(owners.get('0F0FH'),'venue');
  for(const id of ['05TSK','05TSM']){
    assert.ok(directory.children['05TSJ'].includes(id));
    assert.equal(owners.get(id),'venue',id);
  }
});

test('重编地图目录后605个舞台的分类、名称和路径可通过地图入口读回',()=>{
  const old=JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/round47-capital/capital-map-medium/place-directory.json.gz',import.meta.url))));
  const {places}=JSON.parse(readFileSync(new URL('../data/materials/japan-metro-places-SDQ20261130-v4.json',import.meta.url)));
  assert.equal(places.length,605);
  const linked=places.filter(row=>row.id<'0F0F9').map(row=>({...row,kind:'poi'}));
  assert.equal(linked.length,570);
  const missing=linked.filter(row=>!applyCapitalPlaceDirectory({id:row.id},old));
  assert.equal(missing.length,96);
  const railwayMuseum='00443', railwayType='in.culture-leisure.museum-gallery.railway-aviation-memorial-ship';
  assert.equal(applyCapitalPlaceDirectory({id:railwayMuseum},old).typeId,'in.culture-leisure.museum-gallery.history-museum');
  const {directory,updated,added}=rebuildCapitalDirectory(old,linked,places);
  assert.ok(updated.includes(railwayMuseum));
  assert.deepEqual(new Set(added),new Set(missing.map(r=>r.id)));
  assert.equal(applyCapitalPlaceDirectory({id:railwayMuseum},directory).typeId,railwayType);
  for(const field of ['redirects','indoor','children','counts','workParents'])assert.deepEqual(directory[field],old[field],field);
  for(const row of places){
    const resolved=applyCapitalPlaceDirectory({id:row.id,classificationId:'stale',x:3,y:9},directory);
    assert.deepEqual([resolved.typeId,resolved.classificationId,resolved.materialTypeId,resolved.type,resolved.displayType],
      [row.typeId,row.typeId,row.typeId,canonicalPlaceTypeNode(row.typeId).name,canonicalPlaceTypeNode(row.typeId).name],row.id);
    assert.equal(resolved.typePathIds.at(-1),row.typeId,row.id);
    assert.deepEqual([resolved.x,resolved.y],[3,9],row.id);
    if(old.places[row.id])for(const index of [0,1,4,5])assert.equal(directory.places[row.id][index],old.places[row.id][index],row.id);
  }
});

test('没有派生目录时沿设施成员的直接父边收拢场馆的跨楼层门店',async()=>{
  const facility=(id,typeId,x,parents=[])=>({id,name:id,kind:'facility',typeId,mapPriority:'facility',
    childCount:2,activationParentIds:parents,x,y:4});
  const mall=facility('hall','in.complex-amenities.mall-building.shopping-mall',3);
  const wing=facility('wing','in.complex-amenities.mall-building.zakkyo-biru',4,[mall.id]);
  const shop=facility('shop','in.entertainment.arcade-karaoke.bowling',5,[wing.id]);
  const rows=[mall,wing,shop];
  const map={mapAnchors:rows,transport:{capitalRailVersion:1,railStations:[],railways:[]}};
  const ids=rows.map(row=>row.id);
  const aliases=Object.fromEntries(ids.map(id=>[id,{id,path:id+'.json'}]));
  const aliasParts=[...new Set(ids.map(canonicalAliasBucket))].map(bucket=>({bucket,path:'aliases-'+bucket}));
  const index={runtimeSource:{kind:'overture'},views:[{code:'metro',regionCodes:['13'],mapPath:'map.json'}],
    canonicalPlaces:{parts:[],aliasParts,spatialIndex:{parts:[],stationParts:[]}}};
  const service=createRegionService({index,baseUrl:'https://map.test/',fetcher:async url=>{
    const file=new URL(url).pathname.split('/').at(-1);
    if(file==='map.json')return Response.json(map);
    if(file.startsWith('aliases-'))return Response.json({aliases});
    const row=rows.find(r=>file===r.id+'.json');
    const related=rows.filter(r=>r.activationParentIds.includes(row.id)).map(r=>({kind:'contains',membershipKind:'facility_member',id:r.id}));
    return Response.json({rows:[{...row,related}]});
  }});
  const view=await service.viewport('metro',[0,0,10,10],{mode:'detail',scale:9.5,editedIds:[shop.id]});
  assert.equal(view.tenantBuildings[wing.id],'venue');
  assert.equal(view.tenantBuildings[shop.id],'venue');
});
test('有限字宽下保留不同馆号，排摸日常店从35倍开始而精选店继续参加选材',()=>{
  const name='Urban Dock LaLaport丰洲';
  for(const n of ['2','3','12号馆'])assert.ok(cutMapName(name+n,10).endsWith('…'+n));
  assert.equal(cutMapName('丰洲3',10),'丰洲3');
  const store={name:'小餐厅',kind:'poi',materialTypeId:'in.dining.teishoku-fast.diner'};
  for(const s of [9.5,18,34.99])assert.equal(capitalCandidateProfile(store,{scale:s}),null);
  assert.equal(capitalCandidateProfile(store,{scale:35}).layer,4);
  assert.equal(capitalCandidateProfile({...store,hasSummary:true},{scale:2.9}).layer,3);
  assert.equal(capitalOrdinaryVisible({...store,hasSummary:true},9.5),true);
});
test('正式公民馆仅在选材空格递补，地区役所、正文、收藏及公园社寺各按自身资格排位',()=>{
  const at=(type,extra={})=>capitalCandidateProfile({name:'同一个测试名称',kind:'facility',materialTypeId:type,...extra},{scale:1.6});
  const hall='in.public-welfare.civic-welfare.kominkan',municipal='in.public-welfare.gov-police-fire.city-ward-hall';
  const civic={id:'civic',name:'公民馆',x:10,y:10,...at(hall)};
  const town={id:'town',name:'市役所',x:11,y:10,...at(municipal)};
  const shrine={id:'shrine',name:'地区神社',x:12,y:10,...at('in.religion.shrine.grand-shrine')};
  const visible=(points,layer,occupied=[])=>[...fillCapitalMapQuota(points,1.6,layer,()=>true,occupied)];
  assert.equal(at(hall).layer,4);
  assert.ok(civic.rank<town.rank);
  assert.deepEqual(visible([civic],2),[]);
  assert.deepEqual(visible([civic],3),[['civic',3]]);
  assert.deepEqual(visible([civic],3,[{id:'hub',x:10,y:11}]),[]);
  assert.deepEqual(visible([civic,shrine],3),[['shrine',2]]);
  assert.deepEqual(visible([civic,town],3),[]);
  assert.deepEqual(visible([civic,town],4),[['town',4],['civic',4]]);
  assert.equal(at(hall,{capitalWritten:true}).rank,600);
  assert.equal(at(hall,{capitalFavorite:true}).rank,500);
  assert.deepEqual(at(hall,{hasSummary:true}),{layer:4,rank:45,childCount:0,emptyDetail:true});
  assert.deepEqual(at(hall,{hasSummary:true}),at(hall));
  assert.equal(at('in.complex-amenities.mall-building.zakkyo-biru',{childCount:1}),null);
  assert.equal(at('in.culture-leisure.zoo-theme-tower.theme-park').layer,2);
});
