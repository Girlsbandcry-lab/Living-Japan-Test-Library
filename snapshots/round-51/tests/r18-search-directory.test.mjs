import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog } from '../src/catalog.js';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

test('手机全地图长目录退避后，从搜索第2页末行返回时按恢复的地图实高滚回原处', async () => {
  const source=await readFile(new URL('../ui/map.js',import.meta.url),'utf8');
  const start=source.indexOf('  function renderSearch()');
  assert.notEqual(start,-1);
  const noop=()=>{}, badge={}, status={querySelector:()=>badge}, list={addEventListener:noop};
  let visibleHeight=97, top=0, built=false;
  Object.defineProperty(list,'scrollTop',{get:()=>top,set:value=>{top=Math.min(value,1680-visibleHeight);}});
  const host={dataset:{},classList:{add:noop},closest:()=>true,setAttribute:noop,set innerHTML(v){built=true;},
    querySelector:s=>s==='[data-map-search-list]'?(built?list:null):s==='[data-map-category-options]'?null:s==='.lj-search-status'?status:badge};
  const local={full:true,fullSearchOpen:true,query:'东京',regionCode:'metro',searchListScroll:{'narrow-full':{key:'1/东京/metro//1',top:1613}}};
  const render=runInNewContext('('+source.slice(start,source.indexOf('\n  }',start)+4)+')',{
    local,desktop:false,board:false,state:{},searchEpoch:1,renderedQuery:'东京',searchState:{result:{complete:true,total:80,page:1,pages:2,items:[{id:'ward'}]}},
    searchRegionSummary:()=>'',createSearchResultItem:x=>x,renderSearchRows:noop,mapPagerMarkup:()=>'',bindMapPager:noop,
    $$:()=>[host],$:s=>s==='#mapFeed'?{classList:{contains:()=>false,toggle:noop}}:null,
    bottomSheet:{refresh(){visibleHeight=67;}},renderRoute:noop,positionRecenterButton:noop
  });
  render();
  assert.equal(top,1613);
});

test('地图搜索本页采用目录直接成员数；翻页沿用分片，其他地域不预读', async () => {
  const ward = { id:'ward', name:'样本区', regionCode:'13', kind:'ward', adminPath:[] };
  const far = { id:'far', name:'异地区', regionCode:'14', kind:'ward', adminPath:[] };
  const owners = [
    ['station','样本站','station','ward'], ['area','样本站周边','place','ward'],
    ['building','样本商场','facility','area'], ['empty','样本空楼','facility','area'],
  ];
  const edges = [...owners, ...Array.from({length:52}, (_,i) =>
    ['shop-'+i,'样本小店'+i,'poi',i<44?'station':i<50?'building':'ward'])];
  const rows = edges.map(([id,name,kind]) => ({id,name,kind,nameSurfaceVersion:1,adminNodeId:'ward',regionCode:'13',adminPath:['ward']}));
  const nodes = rows.map((row,i) => ({...row,parents:[{id:edges[i][3]}],ref:{path:'light.json',index:i}}));
  const direct = edges.filter(row=>row[3]==='ward').map(row=>row[0]);
  const parts = [
    { path:'graph.json',regionCodes:['13'],adminNodeIds:['ward'],adminCounts:{ward:direct.length},adminDirectIds:{ward:direct} },
    { path:'far-graph.json',regionCodes:['14'],adminNodeIds:['far'],adminCounts:{far:1},adminDirectIds:{far:['far-shop']} },
  ];
  const index = { regions:[{code:'13'},{code:'14'}], adminNodes:[ward,far],runtimeSource:{kind:'overture'},
    projection:{xScale:1,yScale:1,xOffset:0,yOffset:0},canonicalPlaces:{parts:[],nameSurfaceVersion:1,geographicIndex:{parts},
      catalogIndex:{parts:[{path:'light.json',detailPath:'detail.json',regionCodes:['13'],adminNodeIds:['ward'],count:rows.length}]}} };
  const files = {'manifest.json':index,'light.json':{rows},'detail.json':{rows},'graph.json':{nodes}};
  const reads = [];
  const catalog = createCatalog({ baseUrl:new URL('https://fixture.test/ext/'),useWorker:false,fetcher:async url=>{
    const key=new URL(url).pathname.split('/data/national/')[1];reads.push(key);
    assert.ok(Object.hasOwn(files,key),'意外读取 '+key);return Response.json(files[key]);
  }});
  try {
    const first = await new Promise((resolve,reject)=>catalog.startMapSearch('样本',{regionCode:'13',pageSize:40,onUpdate:event=>{
      if(event.type==='complete')resolve(event.result);
      if(event.type==='error')reject(Error(event.result.message));
    }}).catch(reject));
    assert.equal(first.items.length,40);
    assert.equal(first.pages,2);
    const before=reads.filter(key=>key==='graph.json').length;
    const second=await catalog.mapSearchPage(first.queryId,{page:1,pageSize:40});
    assert.equal(second.page,1);assert.equal(reads.filter(key=>key==='graph.json').length,before);
    assert.ok(!reads.includes('far-graph.json'));
    const all=new Map([...first.items,...second.items].map(item=>[item.id,item.entity.childCount]));
    for(const [id,count] of [['ward',direct.length],['area',2],['station',44],['building',6],['empty',0],['shop-0',0]]){
      assert.equal(all.get(id),count,id);
      assert.equal((await catalog.browsePage(id,{limit:1})).total,count,id+' 目录总数');
    }
  } finally { catalog.destroy(); }
});

test('板块地图搜索按直接父级去重并计数，多父与个人归属重建后与目录相同', async () => {
  const { createBoardCatalog } = await import('../src/board-catalog.js');
  const board = {id:'test-board', name:'示例板块', groups:[{id:'00111',name:'北区'},{id:'00112',name:'南区'}],
    places:[{id:'00113',name:'小楼',containedBy:['00111','00111','00112']},{id:'00114',name:'小店',parentId:'00113'}]};
  const catalog = createBoardCatalog(board);
  async function snapshot(query) {
    return new Promise((resolve,reject) => catalog.startMapSearch(query,{requestScope:'board',onUpdate:event=>{
      if(event.type==='complete')resolve(event.result);
      if(event.type==='error')reject(Error(event.result.message));
    }}).catch(reject));
  }
  try {
    for (const [id,query,count] of [['00111','北区',1],['00112','南区',1],['00113','小楼',1],['00114','小店',0]]) {
      const result=await snapshot(query), item=result.items.find(row=>row.id===id);
      assert.equal(item.entity.childCount,count);
      assert.equal((await catalog.browsePage(id)).total,count);
    }
    catalog.setPersonalPlaces({placeEdits:{overrides:{'00114':{parentId:'00112'}}}});
    for (const [id,query,count] of [['00112','南区',2],['00113','小楼',0]]) {
      const page=await snapshot(query);
      assert.equal(page.items.find(row=>row.id===id).entity.childCount,count);
      assert.equal((await catalog.browsePage(id)).total,count);
    }
    assert.equal(catalog.get(catalog.navigationRoot).childCount,2);
  } finally { catalog.destroy(); }
});
