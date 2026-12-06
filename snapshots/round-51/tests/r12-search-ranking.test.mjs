import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlaceRank,compareNaturalPlaceName,displayPlaceName} from '../src/place-ranking.js';
import {createCanonicalPlaces} from '../src/canonical-places.js';
import {searchVocabularyKey,packSearchFields} from '../src/search-candidate-index.js';
import {prepareSearchFields,tokenizeSearchQuery} from '../src/search-text.js';
import {packCategoryItem} from '../src/place-category-search.js';
import {createMapSearchSession} from '../src/map-search-session.js';
import {createTextSearchSession} from '../src/text-search-session.js';

const legalPrefixes=['(株)','(合)','(資)','(社)','(一社)','(財)','(仮)','(カブ)'];
test('所有分隔符按相同词段匹配；企业前缀只在展示层去除，归档可查',()=>{
  for(const split of [' ','　','、',',','，','·','・','/','／'])assert.deepEqual(tokenizeSearchQuery('三鹰'+split+'吉'),tokenizeSearchQuery('三鹰 吉'));
  for(const prefix of legalPrefixes){
    const raw=Object.freeze({name:prefix+'岛屋',label:prefix+'岛屋'}),shown=displayPlaceName(raw);
    assert.equal(shown.name,'岛屋');assert.equal(shown.label,'岛屋');assert.equal(shown.originalName,raw.name);
  }
  assert.equal(displayPlaceName({name:'(卸)焼肉食堂'}).name,'(卸)焼肉食堂');
  assert.equal(compareNaturalPlaceName('(卸)焼肉食堂','焼肉食堂'),0);
  assert.equal(compareNaturalPlaceName('「本店」青山','【分店】青山'),0);
  assert.deepEqual(['12馆','2馆','Acqua','青山','あさ'].sort(compareNaturalPlaceName).slice(-3),['Acqua','2馆','12馆']);
});

test('精确/结构/收藏/文稿/配额分级且零配额和成人仍可查',()=>{
  const point=(id,extra={})=>({id,name:id,...extra});
  const rows=[point('行政区',{isAdministrative:true}),point('生活带',{livingAreaRole:'small'}),point('楼',{hasChildren:true}),
    point('本星'),point('子星'),point('文稿'),point('子稿'),point('挂接'),point('其它',{typePathIds:['in.dining']}),
    point('成人',{typePathIds:['in.adult']}),point('原名',{searchAliases:['目标']})];
  const rank=createPlaceRank({settings:{adultPlacesMode:'hidden'},favorites:['本星'],favoriteContainers:['子星'],bodies:['文稿'],
    bodyContainers:['子稿'],bindings:['挂接']},'目标');
  assert.deepEqual(rank.sort(rows).map(r=>r.id),['原名','行政区','生活带','楼','本星','子星','文稿','子稿','挂接','其它','成人']);
  const shop=point('罗森 新宿店',{typePathIds:['in.retail.convenience-super.konbini']}),independent=point('小书店');
  const uniform={settings:{peerQuotaScene:'uniform',peerUniformQuota:5}};
  assert.equal(createPlaceRank(uniform,'新宿').sort([shop,independent])[0],independent);
  const names=createPlaceRank(uniform,'罗森');
  assert.equal(names.prepare(shop).demote,0);
});

function sessionStart(factory,rows){
  let notify;const engine=factory({scan:async(q,opts)=>{opts.onBatch(rows,{phase:'remainder',scanned:rows.length});return {scanned:rows.length};},
    onUpdate:e=>{if(e.type==='complete')notify(e.result);if(e.type==='error')throw Error(e.result.message);}});
  return (query,options)=>new Promise(done=>{notify=done;engine.start(query,{rankContext:{version:1},...options});});
}
test('地图确有视野命中才优先，离区跟随全局顺序；地区缓存区分同分词的精确名',async()=>{
  const rows=[{id:'area',name:'Highball Garden周边',livingAreaRole:'large'},{id:'shop',name:'Highball Garden',coordinates:{x:70,y:60}},{id:'near',name:'Highball Garden西店',coordinates:{x:1,y:1}}];
  const text=sessionStart(createTextSearchSession,rows);
  assert.equal((await text('Highball/Garden')).items[0].id,'area');
  const exact=await text('Highball Garden');assert.equal(exact.items[0].id,'shop');assert.equal(exact.reusedCache,false);
  const map=sessionStart(createMapSearchSession,rows);
  assert.equal((await map('Highball Garden',{priorityBounds:[0,0,2,2]})).items[0].id,'near');
  const far=await map('Highball Garden',{priorityBounds:[-10,-10,-9,-9]});assert.equal(far.near,0);assert.equal(far.items[0].id,'shop');
});

async function fixture(modern=true){
  const city={id:'A',name:'三鹰市',regionCode:'13',kind:'city'};
  const categories=[{id:'in.culture',name:'文化展演'},{id:'in.culture.museum',name:'博物馆与美术馆'}];
  const light=[
    {id:'large',name:'井之头·玉川上水一带',livingAreaRole:'large',kind:'life_area',displayAnchorCoordinates:{x:10,y:12},livingAreaBounds:[8,9,12,15]},
    {id:'small',name:'水车一带',livingAreaRole:'small',kind:'life_area'},
    {id:'museum',name:'三鹰之森吉卜力美术馆',originalName:'归档独有词',originalNames:['另一个归档词'],kind:'facility',typePathIds:categories.map(c=>c.id)},
    {id:'sub',name:'星空广场',kind:'poi',typePathIds:['ex.local']},
    {id:'typeOnly',name:'蓝房子',kind:'poi',typePathIds:categories.map(c=>c.id)},
  ].map(r=>({...r,...(modern?{nameSurfaceVersion:1}:{}),regionCode:'13',adminNodeId:'A'}));
  const part={regionCodes:['13'],adminNodeIds:['A'],count:light.length,path:'catalog.json',sha256:'fixture',detailPath:'detail.json'};
  const geo={regionCodes:['13'],adminNodeIds:['A'],adminCounts:{A:light.length},path:'geo.json'};
  const spec={parts:[],catalogIndex:{parts:[part]},geographicIndex:{parts:[geo]},categories,...(modern?{nameSurfaceVersion:1}:{})};
  const index={runtimeSource:{kind:'overture'},regions:[{code:'13'}],canonicalPlaces:spec,adminNodes:[city]};
  const categoryPart={regionCodes:['13'],typePathIds:categories.map(c=>c.id),categoryIds:categories.map(c=>c.id),count:2,path:'cat.json'};
  const vocab=await searchVocabularyKey(index,[part]);
  if(modern){
    spec.searchIndex={version:1,presentationKey:'match',vocabularyKey:vocab,parts:[{path:'search.json',jsonBytes:500,catalogs:[part]}]};
    spec.categorySearchIndex={version:1,vocabularyKey:vocab,parts:[categoryPart]};
  }
  const parents=['A','large','small','museum','small'],children=[1,2,1,0,0];
  const files={'catalog.json':{rows:light},'geo.json':{nodes:light.map((r,i)=>({id:r.id,name:r.name,peer:{id:r.id,name:r.name,livingAreaRole:r.livingAreaRole},childCount:children[i],parents:[{id:parents[i]}],ref:{path:part.path,index:i}}))},
    'search.json':{version:1,contexts:[''],parts:[{path:part.path,contextIds:light.map(()=>0),own:light.map(r=>packSearchFields(prepareSearchFields([r.name])))}]},
    'cat.json':{rows:[light[2],light[4]].map(r=>packCategoryItem(r,r.name))}};
  const canonical=createCanonicalPlaces({index,read:async path=>files[path],project:()=>null,searchPresentation:()=> 'match'});
  return async query=>{const rows=new Map();await canonical.scanSearch(query,{regionCode:'13',onBatch:b=>{for(const r of b)rows.set(r.id,canonical.searchResultItem(r).entity);}});return rows;};
}
test('旧空上下文分片可补中文分类及真父级，包含只靠分类命中的地点，原名不入搜索',async()=>{
  const search=await fixture();
  for(const query of ['三鹰 吉','三鹰／井之头','三鹰，博物馆','三鹰　文化展演']){
    const rows=await search(query);assert.ok(rows.has('museum'),query);assert.equal(rows.has('large'),query==='三鹰／井之头',query);assert.equal(rows.get('museum').hasChildren,true);
  }
  const byType=await search('三鹰 博物馆');assert.ok(byType.has('typeOnly'));
  const area=(await search('三鹰／井之头')).get('large');assert.deepEqual(area.displayAnchorCoordinates,{x:10,y:12});assert.deepEqual(area.livingAreaBounds,[8,9,12,15]);assert.equal(area.adminNodes.at(-1).name,'三鹰市');
  assert.ok((await search('井之头 星空')).has('sub'));
  for(const modern of [true,false]){
    const lookup=modern?search:await fixture(false);
    for(const q of ['归档独有词','另一个归档词'])assert.equal((await lookup(q)).size,0);
  }
});

import {createCatalog} from '../src/catalog.js';

test('行政区按需读取正式边界，混市图块只能采用本市下属，缓存不重复读地区文件',async()=>{
  const cities=['A','B','C'].map((id,i)=>({id,officialCode:String(100+i),regionCode:'13',kind:'city',name:'城市'+id,adminPath:[]}));
  const filenames=[];
  const index={regions:[{code:'13',mapPath:'region.json'}],adminNodes:cities,
    projection:{xScale:1,xOffset:0,yScale:1,yOffset:0},runtimeSource:{kind:'overture'},
    canonicalPlaces:{parts:[],spatialIndex:{parts:[{path:'mixed.json',adminNodeIds:['A','B','C'],bounds:[0,0,1000,1000]}]}}};
  const files={'manifest.json':index,'region.json':{geo:{land:[{code:'100',d:'M7,8L11,8L11,16Z',b:[7,8,11,16]}]}},
    'mixed.json':{rows:[{id:'b1',adminNodeId:'B',coordinates:[20,30]},{id:'b2',adminNodeId:'B',coordinates:[28,44]},
      {id:'c1',adminNodeId:'C',coordinates:[1000,1000]}]}};
  const catalog=createCatalog({baseUrl:new URL('https://fixture.test/ext/'),fetcher:async url=>{
    const key=new URL(url).pathname.split('/data/national/')[1];filenames.push(key);return Response.json(files[key]);}});
  try{
    await catalog.loadIndex();assert.deepEqual(filenames,['manifest.json']);
    const a=await catalog.resolve('A');assert.deepEqual(a.adminReferenceBounds,[7,8,11,16]);assert.deepEqual(a.adminReferencePoint,{x:9,y:12});
    const b=await catalog.resolve('B');assert.deepEqual(b.adminReferenceBounds,[20,30,28,44]);assert.deepEqual(b.adminReferencePoint,{x:24,y:37});
    assert.equal((await catalog.resolve('A')).adminReferencePoint.x,9);
    assert.equal(filenames.filter(f=>f==='region.json').length,1);
  }finally{catalog.destroy();}
});
