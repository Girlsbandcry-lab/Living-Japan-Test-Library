'use strict';

const assert = require('node:assert/strict');
const {run,workFrame} = require('./audit-round48-host.cjs');

const facilityId = '04B85';
const shopId = '04BAI';
const shopName = 'Il Cardinale Ginza';
const work = {format:'living-japan-author-places',schemaVersion:1,mapId:'japan',
  authorId:'round49-audit',workId:'old-sparse-ginza',title:'银座旧稿验证',version:1,
  places:[{id:shopId,summary:'旧版作者只写的一句简介。'}]};
const workKey = {type:'places',mapId:work.mapId,authorId:work.authorId,workId:work.workId,version:work.version};

async function checkFacility(frame, installed) {
  const result = await frame.evaluate(async ({facilityId,shopId})=>{
    const {catalog}=LivingJapanView.ui.bridge;
    const group=await catalog.requestFacilityGroup(facilityId), shop=await catalog.resolve(shopId,{regionCode:'metro'});
    return {size:group.memberIds.length,contains:group.memberIds.includes(shopId),shop:shop?.name || null,status:await catalog.reserveStatus(shopId)};
  },{facilityId,shopId});
  assert.deepEqual(result,installed ? {size:150,contains:true,shop:shopName,status:'installed'}
    : {size:6,contains:false,shop:null,status:'uninstalled'});
  return result;
}

async function checkOldWork({page,frame,scene,layout}, installed) {
  await scene('旧格式稀疏作者稿能安装和读回，点位随储备可用',async()=>{
    const mounted=await frame.evaluate(async work=>{
      const {localWorks}=LivingJapanView.ui.bridge;
      assertInPage(await localWorks.install(work),'旧格式作品写入失败');
      const index=(await localWorks.list()).maps.find(item=>item.mapId===work.mapId);
      const version=index.works.find(item=>item.authorId===work.authorId && item.workId===work.workId);
      if (!version) throw Error('旧格式作者稿未登记');
      function assertInPage(result,label) { if (!result) throw Error(label); }
      return version.version;
    },work);
    assert.equal(mounted,1);
    const current=await workFrame(page,layout);
    const {stored,missing,effective}=await current.evaluate(async key=>{
      const {localWorks}=LivingJapanView.ui.bridge;
      const stored=await localWorks.readVersion(key);
      const active=await localWorks.prepareDraftPreview([stored],key.mapId);
      const content=active?.content;
      const effective=content?.places.find(row=>row.id===stored.places[0].id);
      return {stored,missing:content?.missingReserveIds || [],effective:effective?.summary || null};
    },workKey);
    assert.deepEqual(stored.places,work.places);
    assert.deepEqual(missing,installed?[]:[shopId]);
    assert.equal(effective,installed?work.places[0].summary:null);
    return {version:stored.version,rowCount:stored.places.length,missing,effective};
  });
}

async function base(args) {
  const {frame,scene}=args;
  await scene('只装首都圈正式包时保留楼内正式地点且标出储备未安装',()=>checkFacility(frame,false));
  await checkOldWork(args,false);
}

async function reserve(args) {
  const {page,frame,scene}=args;
  await scene('选装储备恢复同一栋楼的 150 位成员和小店目录',()=>checkFacility(frame,true));
  await scene('文字中段搜索和明确父设施查找使用真实储备地点',async()=>{
    const result=await frame.evaluate(async ({facilityId,shopId,shopName})=>{
      const {catalog}=LivingJapanView.ui.bridge;
      const found=await catalog.search('ardinale',{regionCode:'metro',limit:30});
      const row=await catalog.resolveReserveInScope(shopName,{parentId:facilityId});
      const outside=await catalog.resolveReserveInScope(shopName,{adminNodeId:'057V6'});
      return {matches:found.filter(item=>item.id===shopId).length,exact:row?.id || null,outside:outside?.id || null};
    },{facilityId,shopId,shopName});
    assert.deepEqual(result,{matches:1,exact:shopId,outside:null});
    return result;
  });
  await scene('普通聊天不查储备，时间地点栏明确父设施后才认店',async()=>{
    const latest=async text=>{
      await page.locator('#send_textarea').fill(text);
      return frame.evaluate(async()=>{
        const result=await LivingJapanView.ui.bridge.session.preview(undefined,{calendarContext:true});
        return result?.focusPlace?.id ?? null;
      });
    };
    const ordinary=await latest('今天打算去 Il Cardinale Ginza 吃饭。');
    const scoped=await latest('<time_loc>\n日期：2026年12月18日\n时间：12:00\n地点：东京都中央区 GINZA SIX Il Cardinale Ginza\n</time_loc>');
    assert.notEqual(ordinary,shopId);
    assert.equal(scoped,shopId);
    await page.locator('#send_textarea').clear();
    return {ordinary,scoped};
  });
  await checkOldWork(args,true);
}

async function kinki({frame,scene}) {
  await scene('只装公共与近畿时直接进图，首都圈内置作品暂停挂载',async()=>{
    const data=await frame.evaluate(async()=>{
      const {ui}=LivingJapanView,b=ui.bridge;
      const initial=b.catalog.initialRegionCode();
      const index=await b.catalog.loadIndex();
      const map=await b.catalog.loadRegion(initial);
      return {initial,stateRegion:ui.state.regionCode,available:index.regions.filter(item=>item.available && item.code!=='00').map(item=>item.code),
        first:map.code,metro:index.views.find(item=>item.code==='metro')?.available,metroBuiltinVisible:Boolean(await b.catalog.resolve('04B85',{regionCode:'metro'}))};
    });
    assert(data.available.length===7 && data.available.includes(data.initial));
    assert.equal(data.stateRegion,data.initial);
    assert.equal(data.first,data.initial);
    assert.equal(data.metro,false);
    assert.equal(data.metroBuiltinVisible,false);
    return data;
  });
}

const kind=process.argv[2] || 'base';
const setups={base:[base,['common','metro']],reserve:[reserve,['common','metro','metro-reserve']],kinki:[kinki,['common','kinki']]};
if (!process.env.LJ_R49_REGION_PACKS || !setups[kind]) throw Error('需要指定实际的 Round 49 地区资料及有效场景');
const [runCases,packIds]=setups[kind];
run({layout:process.argv[3] || 'desktop',theme:process.argv[4] || 'day',kind,runCases,packIds})
  .catch(error=>{console.error(error.stack);process.exitCode=1;});
