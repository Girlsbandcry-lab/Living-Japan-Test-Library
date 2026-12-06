import assert from 'node:assert/strict';
import test from 'node:test';
import {capitalModeAllows,capitalPointPriority,capitalStreetSelection,capitalBuildingKind,capitalTenantTier} from '../src/map-levels.js';
import {createGeographicDirectory} from '../src/geographic-directory.js';

const facility=(name,type,materialTypeId,childCount)=>({name,type,materialTypeId,childCount,kind:'facility',mapPriority:'facility'});
const shows=(place,mode,scale)=>capitalModeAllows(place,mode,scale,false,false);

test('首都圈商场按百货规模和店馆细类进入舞台或选材，普通办公杂居楼留给排摸',()=>{
  const mall='in.retail.mall-department';
  for (const row of [facility('松屋银座 主馆','设施','',92),facility('银座三越','百货',mall,171),
    facility('有乐町中心大厦','商场与百货',mall,63)]) {
    assert.ok(shows(row,'map',5.2),row.name);
  }
  const localDepartment=facility('西银座百货店','百货',mall,33);
  assert.equal(shows(localDepartment,'map',5.2),false);
  assert.equal(shows(localDepartment,'map',9.5),false);
  assert.equal(shows(localDepartment,'detail',9.5),true);
  for (const row of [facility('银座 Place','商场与百货',mall,15),facility('EXITMELSA','商场与百货',mall,39),
    facility('教文馆','书店与旧书店','in.specialty.books',4),facility('银座 茑屋书店','书店与旧书店','in.specialty.books',2),
    facility('三笠会馆本店','餐饮集合设施','in.food.food-hall',10)]) {
    assert.equal(shows(row,'map',45),false,row.name);
    assert.equal(shows(row,'detail',5.2),false,row.name);
    assert.ok(shows(row,'detail',9.5),row.name);
  }
  for (const row of [facility('銀座柳通りビル','商场与百货',mall,1),facility('写字楼','办公设施','in.living-work.offices',99)]) {
    assert.equal(shows(row,'detail',45),false,row.name);
    assert.equal(capitalPointPriority(row,'ultra',45),12,row.name);
  }
});

test('同格日常补位时优先沿街餐饮咖啡、书店和零售，选材近景能取到有特色的独立店',()=>{
  for (const type of ['咖啡店','餐厅','酒吧','书店与旧书店','食品专门店','服装店','剧场']) {
    const score=capitalPointPriority({kind:'poi',type},'ultra',45);
    assert.ok(score>=25&&score<=35,type);
  }
  const restaurant={kind:'poi',name:'本町洋食 本店',materialTypeId:'in.food.restaurant',type:'日式洋食专门店'};
  assert.equal(capitalStreetSelection(restaurant),false);
  for (const name of ['本町洋食 本店','本町普通餐厅']) {
    const place={...restaurant,name};
    assert.equal(shows(place,'detail',35),false);
    assert.ok(shows(place,'ultra',35));
    assert.ok(shows({...place,hasSummary:true},'detail',35));
  }
  assert.ok(capitalStreetSelection({...restaurant,materialTypeId:'in.specialty.books'}));
});

test('楼内名次先排有稿、收藏、简介，右栏用同一名次先排整楼再分页',async()=>{
  const mall=facility('GINZA SIX','综合购物中心','in.retail.mall-department',150);
  assert.equal(capitalBuildingKind(mall),'venue');
  assert.equal(capitalBuildingKind(facility('饭能银座商店街','日常商业与购物街区','ex.commercial',15)),'open');
  assert.equal(capitalBuildingKind(facility('コンワビル','办公楼','in.living-work.office-mice.highrise-office',8)),'ordinary');
  assert.equal(capitalBuildingKind(facility('小型购物中心','购物中心','in.complex-amenities.mall-building.shopping-mall',8)),'venue');
  const rows=[{id:'mall',...mall,parentId:'navigation:root'},...['a-ordinary','b-summary','c-star','d-prose'].map(id=>({id,name:id,parentId:'mall',kind:'poi'}))];
  const rankContext={version:1,bodies:['d-prose'],favorites:['c-star']};
  let reads=0;
  const g=createGeographicDirectory({index:{},read:async()=>({nodes:[]}),supplements:async()=>rows,
    mapTenantRows:async(ids)=>{reads++;return ids.map(id=>({id,hasSummary:id==='b-summary'}));}});
  const pages=[];
  for(const offset of [0,2])pages.push(...(await g.page('mall',{rankContext,mapChildren:true,limit:2,offset})).items.map(r=>r.id));
  assert.deepEqual(pages,['d-prose','c-star','b-summary','a-ordinary']);
  assert.equal(reads,1);
  assert.deepEqual(pages.map(id=>capitalTenantTier({id,hasSummary:id==='b-summary'},id==='d-prose',id==='c-star')),[0,1,2,3]);
});
