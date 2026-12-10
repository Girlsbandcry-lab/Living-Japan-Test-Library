import assert from 'node:assert/strict';
import test from 'node:test';
import {buildSpatialAnchorCatalog, collectAnchorVenueRows, isStreetCornerReserveEntity, placeCategoryShortLabel, readAnchorDirectoryChildren, shortSummaryHint} from '../src/cast-anchor-spatial-catalog.js';
import {createCatalog} from '../src/catalog.js';

test('片区按页读完，行政索引查询条件保留，隐藏与冷库在编号前排除',async()=>{
  const items = [{id:'p'}, {id:'cold',ref:{path:'pkg/reserve/1'}}, {id:'hidden'}, {id:'q'}];
  const offsets = [];
  const catalog = {
    isPlaceHidden:id=>id==='hidden',
    browsePage:async (id,{offset,limit,administrativeOnly})=>{
      offsets.push(offset);
      assert.equal(id,'root');
      assert.equal(administrativeOnly,true);
      return {items:items.slice(offset,offset+limit),total:items.length,hasMore:offset+limit<items.length};
    },
  };
  assert.deepEqual((await readAnchorDirectoryChildren(catalog,'root',{pageSize:2,administrativeOnly:true})).map(e=>e.id),['p','q']);
  assert.deepEqual(offsets,[0,2]);
});

test('大学楼内、车站内铺面与只有反向归属的租户保留父链，重叠、坏环及非归属关系不重复扩展',async()=>{
  const root = {id:'b',name:'学园街区'};
  const row = (id,name,extra={})=>({id,name,...extra});
  const down = id=>({kind:'contains',id,membershipKind:'facility_member'});
  const up = id=>({kind:'within',id,membershipKind:'facility_member'});
  const campus = row('u','联合大学',{kind:'facility',related:[down('wing')]});
  const wing = row('wing','实验楼',{kind:'facility',related:[up('u'),down('lab')]});
  const lab = row('lab','光学实验室',{related:[down('u'),{kind:'near',id:'neighbor'}]});
  const station = row('s','大学站',{kind:'station',hasChildren:true});
  const stall = row('shop','站中书亭',{related:[up('s')]});
  const cafe = row('cafe','望月',{related:[up('wing')],typeId:'in.dining.cafe-sweets.boutique-cafe',
    introduction:'	临窗能看见校园中庭。',body:'不应作为简介的正文'});
  const hidden = row('hidden','封闭建筑',{kind:'facility',related:[down('secret')]});
  const cold = row('cold','冷储备摊',{isReserve:true});
  const all = new Map([root,campus,wing,lab,station,stall,cafe,hidden,cold].map(e=>[e.id,e]));
  const tree = new Map([['b',[campus,cafe,station,hidden,cold]], ['s',[stall]], ['wing',[cafe]]]);
  const visits = [];
  const rows = await collectAnchorVenueRows({
    get:id=>all.get(id),
    isPlaceHidden:id=>id==='hidden',
    browsePage:async id=>{visits.push(id);return {items:tree.get(id)||[],hasMore:false};},
  },root);
  assert.deepEqual([...rows.map(r=>r.entity.id)].sort(),['cafe','lab','s','shop','u','wing']);
  const ancestors = id=>rows.find(r=>r.entity.id===id).parents.map(parent=>parent.id);
  assert.deepEqual(ancestors('lab'),['u','wing']);
  assert.deepEqual(ancestors('cafe'),['u','wing']);
  assert.deepEqual(ancestors('shop'),['s']);
  assert.deepEqual(ancestors('u'),[]);
  assert.equal(visits.filter(id=>id==='wing').length,1);
  assert.ok(!visits.includes('hidden')&&!visits.includes('neighbor')&&!visits.includes('secret'));
  assert.equal(shortSummaryHint(cafe),'临窗能看见校园中庭。');
  assert.notEqual(placeCategoryShortLabel(cafe),'场所');
  assert.equal(shortSummaryHint({body:'只有地点正文'}),'');
});

test('仅在大楼关系表内出现的铺面查询当前身份。转正点保留，冷库点无需展开',async()=>{
  const promoted = {id:'base',name:'新铺',isReserve:false,ref:{path:'old/reserve/A'}};
  assert.equal(isStreetCornerReserveEntity(promoted),false);
  const root = {id:'root', related:['old','base'].map(id=>({id,kind:'contains'}))};
  const reads = [];
  const rows = await collectAnchorVenueRows({
    browsePage:async()=>({items:[]}),
    reserveStatus:async id=>id==='old'?'installed':null,
    resolve:async id=>{reads.push(id);return promoted;},
  },root);
  assert.deepEqual(rows.map(row=>row.entity.id),['base']);
  assert.deepEqual(reads,['base']);
});

test('商店的明确楼内归属优先于同时列出它的街区，无论哪一条目录在先',async()=>{
  const root={id:'街区'},street={id:'商街',hasChildren:true},building={id:'商厦',kind:'facility'};
  const shop={id:'店',parentId:building.id,related:[{kind:'within',membershipKind:'facility_member',id:building.id}]};
  for (const branches of [[street,building],[building,street]]) {
    const catalog={browsePage:async id=>({items:id===root.id ? branches : [shop]})};
    const rows=await collectAnchorVenueRows(catalog,root);
    assert.deepEqual(rows.filter(row=>row.entity.id===shop.id).map(row=>row.parents.map(p=>p.id)),[[building.id]]);
  }
});

test('实际 catalog 选址模式跳过整页冷库详情仍能翻到末页，原地图目录和作者覆盖可独立保留',async t=>{
  const ward={id:'ward',name:'试验区',kind:'ward',regionCode:'13',adminPath:[]};
  const cold='places/reserve/light.json', base='places/base/light.json';
  const rows = ['aa','bb','zz'].map((name,i)=>({id:['0000A','0000B','0000C'][i],name,kind:'poi',nameSurfaceVersion:1,adminNodeId:'ward',regionCode:'13'}));
  const nodes = rows.map((row,i)=>({...row,parents:[{id:ward.id}],ref:{path:i<2 ? cold : base,index:i<2 ? i : 0}}));
  const geo = {path:'graph.json',adminNodeIds:[ward.id],regionCodes:['13'],adminCounts:{ward:3},adminDirectIds:{ward:rows.map(row=>row.id)}};
  const index = {runtimeSource:{kind:'overture'},regions:[{code:'13'}],adminNodes:[ward],canonicalPlaces:{nameSurfaceVersion:1,parts:[],
    geographicIndex:{parts:[geo]},catalogIndex:{parts:[cold,base].map(path=>({path,detailPath:path+'.full',regionCodes:['13'],adminNodeIds:['ward']}))}}};
  const files = {'manifest.json':index, 'graph.json':{nodes}, [cold]:{rows:rows.slice(0,2)}, [base]:{rows:rows.slice(2)}};
  const reads = [];
  const catalog = createCatalog({baseUrl:'https://local.test/',useWorker:false,fetcher:async url=>{
    const file=new URL(url).pathname.split('/data/national/')[1];
    reads.push(file);
    return Response.json(files[file] || {rows:[],aliases:{}});
  }});
  t.after(()=>catalog.destroy());
  const first = await catalog.browsePage(ward.id,{anchorFormalOnly:true,offset:0,limit:1});
  assert.deepEqual(first.items,[]);
  assert.equal(first.nextOffset,1);
  assert.equal(first.hasMore,true);
  assert.deepEqual((await readAnchorDirectoryChildren(catalog,ward.id,{pageSize:1})).map(e=>e.name),['zz']);
  assert.ok(!reads.includes(cold));
  assert.deepEqual((await catalog.browsePage(ward.id,{limit:3})).items.map(e=>e.name).sort(),['aa','bb','zz']);
  assert.ok(reads.includes(cold));
  catalog.setPersonalPlaces({placeEdits:{overrides:{'0000B':{name:'我改过名字的储备商铺',parentId:ward.id}}}});
  assert.deepEqual((await readAnchorDirectoryChildren(catalog,ward.id,{pageSize:1})).map(e=>e.name),['zz']);
  assert.equal(await catalog.reserveStatus('0000B',{anchorFormalOnly:true}),'installed');
  catalog.setAuthorPlaces([{...rows[0],name:'学院实习商店',parentId:ward.id}]);
  assert.deepEqual((await readAnchorDirectoryChildren(catalog,ward.id,{pageSize:1})).map(e=>e.name).sort(),['zz','学院实习商店']);
  assert.equal(await catalog.reserveStatus('0000A',{anchorFormalOnly:true}),'formal');
});

test('独立板块根及次级目录的末页场馆能点选，直属点名单会补同一场馆的正式关系',async()=>{
  const leaves=Array.from({length:270},(_,i)=>({id:'p'+i,name:'外街'+i}));
  const top={id:'top',name:'学院',hasChildren:true};
  const east={id:'east',name:'东院',hasChildren:true}, west={id:'west',name:'西院',hasChildren:true};
  const tree=new Map([['board:root',[...leaves,top]],['top',[east,...leaves,west]]]);
  const catalog={navigationRoot:'board:root',browsePage:async(id,{offset,limit})=>{
    const all=tree.get(id)||[];
    return {items:all.slice(offset,offset+limit),total:all.length,hasMore:offset+limit<all.length};
  }};
  const spatial=await buildSpatialAnchorCatalog(catalog);
  assert.ok(spatial.areaEntries.some(row=>row.entity.id===west.id));
  const hall={id:'hall',kind:'facility',related:['spare','west'].map(id=>({kind:'contains',id}))};
  const source={...catalog,get:id=>({id,name:id}),browsePage:async()=>({items:[]})};
  const result=await collectAnchorVenueRows(source,hall,{directLeaves:[leaves[0]],subzoneIds:new Set(['hall','west'])});
  assert.deepEqual(result.map(row=>row.entity.id),['p0','spare']);
});

test('旧自动选址的直属补充区与已建大带并存，可选末页散点及带租户的商厦',async()=>{
  const large={id:'large',name:'海滨大带',livingAreaRole:'large'};
  const kiosk={id:'kiosk',name:'报刊亭'}, mall={id:'mall',name:'商厦',kind:'facility',hasChildren:true};
  const tenant={id:'shop',name:'楼内书店'}, ward={id:'ward',name:'春港区',kind:'ward',hasChildren:true,
    related:[{kind:'contains',id:large.id}]};
  for (const direct of [[kiosk],[mall,kiosk]]) {
    const tree=new Map([['root',[ward]],[ward.id,[large,...direct]],[mall.id,[tenant]]]);
    const catalog={navigationRoot:'root',get:id=>id===large.id ? large : null,browsePage:async (id,{offset=0})=>{
      const all=tree.get(id)||[];
      return {items:all.slice(offset,offset+1),hasMore:offset+1<all.length};
    }};
    const spatial=await buildSpatialAnchorCatalog(catalog);
    const supplement=spatial.areaEntries.find(area=>area.kind==='municipality_supplement');
    assert.ok(supplement);
    const {subzones}=await spatial.inspectAreaSubzones(supplement.code);
    const directory=await spatial.prepareHop2Directory(subzones);
    const points=[...directory.nodeByCode.values()].filter(n=>n.kind==='venue');
    assert.deepEqual(points.map(n=>n.entity.id).sort(),direct.includes(mall)?['kiosk','mall','shop']:['kiosk']);
    if (direct.includes(mall)) assert.equal(points.find(n=>n.entity.id==='shop').standardPath,'春港区·商厦·楼内书店');
  }
});
