import test from 'node:test';
import assert from 'node:assert/strict';
import {createMapSearchSession} from '../src/map-search-session.js';
import {createTextSearchSession} from '../src/text-search-session.js';
import {createCatalog} from '../src/catalog.js';
import {canonicalAliasBucket} from '../src/canonical-places.js';

function harness(create, scan) {
  let done, failed;
  const session = create({scan, onUpdate(event) {
    if (event.type === 'complete') done(event.result);
    if (event.type === 'error') failed(Error(event.result.message));
  }});
  const search = (query, options) => new Promise((resolve, reject) => {
    done = resolve;
    failed = reject;
    session.start(query, options);
  });
  return {session, search};
}

for (const [kind, create] of [['地图',createMapSearchSession], ['目录',createTextSearchSession]]) {
  test(kind+'搜索按最近使用淘汰，同一作用域最多三词、六千行，超限查询仍可翻完整末页', async () => {
    const sizes = {大:6001, 满:6000, 半:3000, 少:1, 空:0};
    const {session,search} = harness(create, async (q,o) => {
      const items = Array.from({length:sizes[q]??1}, (_,i) => ({id:q+i,name:q+i}));
      o.onBatch(items, {scanned:items.length});
      return {scanned:items.length};
    });
    for (const [term,hit] of [['甲',false],['乙',false],['丙',false],['甲',true],['丁',false]]) {
      const result=await search(term);
      assert.equal(result.reusedCache,hit);
    }
    assert.equal((await search('乙')).reusedCache,false,'乙是最久未使用的词');
    assert.equal((await search('满')).total,6000);
    assert.equal(session.stats().cachedQueries,1);
    assert.equal(session.stats().cachedRows,6000);
    assert.equal((await search('半')).total,3000);
    assert.equal(session.stats().cachedRows,3000);
    const over=await search('大');
    assert.equal(over.total,6001);
    assert.equal(session.page(over.queryId,{page:over.pages-1}).items.at(-1).id,'大6000');
    assert.equal((await search('大')).reusedCache,false);
    await search('少',{requestScope:'不同控件'});
    assert.equal((await search('少')).reusedCache,false);
    await search('空');
    assert.equal((await search('空')).reusedCache,true);
    session.clear();
    assert.equal(session.stats().cachedQueries,0);
    assert.equal(session.stats().cachedRows,0);
  });

  test(kind+'搜索在输入后 80 毫秒内打断，退字后重新全扫并屏蔽旧结果', async () => {
    let first=true, entered, release;
    const firstBatch=new Promise(resolve=>{entered=resolve;});
    const unblock=new Promise(resolve=>{release=resolve;});
    const {session,search}=harness(create,async(q,o)=>{
      const rows=Array.from({length:q==='银座'?85:1},(_,i)=>({id:q+i,name:q+i}));
      o.onBatch(rows.slice(0,1),{scanned:1});
      if(first){
        first=false;
        entered();
        await unblock;
        assert.equal(o.signal.aborted,true);
      }
      o.onBatch(rows.slice(1),{scanned:rows.length});
      return {scanned:rows.length};
    });
    session.start('银座');
    await firstBatch;
    const narrow=search('银座伊');
    release();
    assert.equal((await narrow).total,1);
    const wide=await search('银座');
    assert.equal(wide.reusedCache,false);
    assert.equal(wide.total,85);
    assert.equal(session.stats().scanCompleted,2);
    assert.equal((await search('银座')).reusedCache,true);
  });
}

test('目录搜索精确区分同一批地点的目录、选点用途、分类、地区与实体范围',async()=>{
  const {search}=harness(createTextSearchSession,async()=>({scanned:0}));
  const base={directoryId:'root',entityIds:['a'],categoryId:'retail',regionCode:'13',rankContext:{version:7}};
  for(const options of [base,{...base,directoryId:'child'},{...base,rankContext:{version:7,placePicker:true}},
    {...base,categoryId:'food'},{...base,regionCode:'14'},{...base,entityIds:[]}]){
    assert.equal((await search('银座',options)).reusedCache,false);
    assert.equal((await search('银座',options)).reusedCache,true);
  }
});

test('全国目录与地图重搜即时反映个人改名、新建、真实隐藏开关、公共撤下和恢复',async t=>{
  const row={id:'00AA1',name:'银座原店',kind:'poi',regionCode:'13',nameSurfaceVersion:1,coordinates:{longitude:139.7,latitude:35.6}};
  const files={
    'manifest.json':{runtimeSource:{kind:'overture'},adminNodes:[],regions:[{code:'13'}],
      projection:{xOffset:0,yOffset:0,xScale:1,yScale:1},canonicalPlaces:{parts:[],nameSurfaceVersion:1,
        aliasParts:[{bucket:canonicalAliasBucket(row.id),path:'alias.json'}],
        catalogIndex:{parts:[{path:'light.json',detailPath:'detail.json',count:1,regionCodes:['13']}]}}},
    'light.json':{rows:[row]},'detail.json':{rows:[row]},'alias.json':{aliases:{[row.id]:{id:row.id,path:'detail.json'}}}
  };
  const catalog=createCatalog({baseUrl:new URL('https://fixture.test/'),useWorker:false,
    fetcher:async url=>Response.json(files[new URL(url).pathname.split('/data/national/')[1]])});
  t.after(()=>catalog.destroy());await catalog.loadIndex();
  const search=(method,q='银座')=>new Promise((resolve,reject)=>catalog[method](q,{regionCode:'13',onUpdate:e=>{
    if(e.type==='complete')resolve(e.result);
    if(e.type==='error')reject(Error(e.result.message));
  }}).catch(reject));
  const both=async(expected,hit=false)=>{
    for(const method of ['startMapSearch','startTextSearch']){
      const result=await search(method);
      assert.deepEqual(result.items.map(e=>e.name).sort(),[...expected].sort(),method);
      assert.equal(result.reusedCache,hit,method);
    }
  };
  await both(['银座原店']);await both(['银座原店'],true);
  const edits={overrides:{[row.id]:{name:'银座改名'}},created:{'2USER':{name:'银座新店',regionCode:'13',coordinates:row.coordinates}}};
  catalog.setPersonalPlaces({placeEdits:edits});
  await both(['银座改名','银座新店']);
  for (const method of ['startMapSearch','startTextSearch']) assert.equal((await search(method,'银座原店')).total,0);
  catalog.setPersonalPlaces({placeEdits:edits,livingJapanSettings:{hiddenPlaceIds:[row.id]}});
  await both(['银座新店']);await both(['银座新店'],true);
  catalog.setPersonalPlaces({});
  await both(['银座原店']);
  catalog.setAuthorPlaces([], [row.id]);
  await both([]);
  catalog.setAuthorPlaces([]);
  await both(['银座原店']);
});
