import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlaceRank,placeQueryIntent,registerAdministrativeName} from '../src/place-ranking.js';
import {createTextSearchSession} from '../src/text-search-session.js';
import {favoriteCandidateLabel} from '../ui/favorite-place-picker.js';

const admins=new Set();
for(const value of ['三鹰市','新宿区','中原区'])registerAdministrativeName(admins,value);
const categories=new Map([['culture','文化场馆'],['museum','博物馆、美术馆与画廊'],['art','近现代美术馆']]);
const rank=(q,extra={})=>createPlaceRank({...extra,queryIntent:placeQueryIntent(q,admins,categories)},q);
test('区域和场馆复合查询按自身名称、登记别名或具体分类区分直接与宽分类命中',()=>{
 const city={id:'city',name:'三鹰市',kind:'city'}, area={id:'area',name:'井之头·玉川上水一带',livingAreaRole:'large'};
 const art={id:'art',name:'三鹰之森吉卜力美术馆',displayType:'近现代美术馆',kind:'facility',typePathIds:['culture','museum','art']};
 const gallery={id:'gallery',name:'三鹰市美术画廊',displayType:'近现代美术馆',typePathIds:['culture','museum','art']};
 const hall={id:'hall',name:'三鹰天文大楼',displayType:'天象仪投影馆',hasChildren:true,typePathIds:['culture','museum']};
 const alias={id:'alias',name:'画室',searchAliases:['吉卜力画室']};
 for(const q of ['三鹰 博物馆','三鹰 美术馆']){
   const r=rank(q);assert.equal(r.prepare(art).direct,0);assert.equal(r.prepare(gallery).direct,0);
   assert.ok(r.prepare(hall).direct>0);assert.deepEqual(new Set(r.sort([area,hall,gallery,art]).slice(0,2).map(z=>z.id)),new Set(['art','gallery']));
 }
 assert.equal(rank('三鹰 吉').prepare(alias).direct,0);assert.equal(rank('三鹰 吉').prepare({...alias,searchAliases:[],originalName:'吉画室'}).direct,1);
 assert.deepEqual(rank('三鹰').sort([art,area,city]).map(z=>z.id),['city','area','art']);
 assert.equal(rank('三鹰 井之头').sort([art,area])[0],area);
});

test('全国常用地点从完整结果提取同名车站与代表片区、地标；同名候选以实体编号和行政路径辨别',async()=>{
 const shop=i=>({id:'s'+i,name:'元住吉商店'+i,kind:'poi',regionCode:'14'});
 const station={id:'rail',name:'元住吉站',kind:'station',regionCode:'14'};
 const area={id:'area',name:'元住吉一带',livingAreaRole:'large',regionCode:'14'};
 const local={id:'around',name:'元住吉北口周边',livingAreaRole:'small',regionCode:'14'};
 const street={id:'street',name:'元住吉商店街',kind:'street',regionCode:'14'};
 const same=[13,14].map((regionCode,i)=>({id:'museum'+i,name:'青山美术馆',regionCode:String(regionCode),adminNodes:[{kind:'prefecture',name:i?'神奈川县':'东京都'},{kind:'city',name:i?'川崎市':'三鹰市'}]}));
 const records=[...Array.from({length:120},(_,i)=>shop(i)),...same,street,local,station,area];
 let respond;const seen=[];
 const session=createTextSearchSession({scan:async(q,opts)=>{seen.push(opts.regionCode);opts.onBatch(records,{phase:'remainder',scanned:records.length});return {scanned:records.length}},onUpdate:e=>{if(e.type==='complete')respond(e.result)}});
 const run=q=>new Promise(ok=>{respond=ok;session.start(q,{regionCode:'00',pageSize:12,rankContext:{placePicker:true,version:1}})});
 let out=await run('元住吉');assert.equal(out.total,records.length);assert.deepEqual(out.items.slice(0,3).map(e=>e.id),['rail','area','street']);assert.deepEqual(seen,['00']);
 const all=[...out.items];for(let i=1;i<out.pages;i++)all.push(...session.page(out.queryId,{page:i}).items);assert.equal(new Set(all.map(e=>e.id)).size,records.length);
 out=await run('青山美术馆');assert.deepEqual(out.items.slice(0,2).map(e=>e.id),same.map(e=>e.id));assert.deepEqual(same.map(r=>favoriteCandidateLabel(r)),['东京都 › 三鹰市','神奈川县 › 川崎市']);
});

import {createCatalog} from '../src/catalog.js';
import {createMapSearchSession} from '../src/map-search-session.js';

test('地图镜头内的泛容器仍排在异地直接匹配的馆店之后，普通地名继续按视野',async()=>{
 const host={id:'near',name:'三鹰天文楼',kind:'facility',hasChildren:true,type:'天象仪投影馆',typePathIds:['museum'],coordinates:{x:2,y:0}};
 const target={id:'far',name:'三鹰之森吉卜力美术馆',kind:'poi',type:'美术馆',typePathIds:['museum'],coordinates:{x:190,y:0}};
 let finish;const session=createMapSearchSession({scan:async(q,o)=>{o.onBatch([host,target],{scanned:2});return {scanned:2}},onUpdate:e=>{if(e.type==='complete')finish(e.result)}});
 const search=q=>new Promise(ok=>{finish=ok;session.start(q,{priorityBounds:[0,-2,5,2],rankContext:{version:1,queryIntent:placeQueryIntent(q,admins,categories)}})});
 assert.deepEqual((await search('三鹰 美术馆')).items.map(r=>r.id),['far','near']);
 assert.deepEqual((await search('三鹰')).items.map(r=>r.id),['near','far']);
});

test('正式、作者及个人点位只借实际地理归属；场馆内小店不能借父馆业态或专名',async()=>{
  const city={id:'city',name:'三鹰市',kind:'city',regionCode:'13',adminPath:[]};
  const area={id:'area',name:'井之头一带',livingAreaRole:'large',kind:'life_area'};
  const museum={id:'venue',name:'吉卜力博物馆',kind:'facility',displayType:'美术馆',typePathIds:['museum']};
  const shop={id:'shop',name:'三鹰小屋',kind:'poi',displayType:'商店',originalName:'存档孤词',typePathIds:['retail']};
  const aux={id:'auth',name:'三鹰作者商店',kind:'poi',displayType:'商店',typePathIds:['retail']};
  const owned={id:'mine',name:'三鹰个人商店',kind:'poi',displayType:'商店',typePathIds:['retail']};
  const chain={id:'chain',name:'罗森 百人町店',kind:'poi',displayType:'便利店',typePathIds:['retail']};
  const records=[area,museum,shop,aux,owned,chain].map(e=>({...e,regionCode:'13',nameSurfaceVersion:1,adminNodeId:city.id,adminPath:[city.id]}));
  const canonicalRows=records.filter(e=>e.id!=='mine');
  const light={path:'light.json',detailPath:'detail.json',regionCodes:['13'],count:canonicalRows.length,adminNodeIds:[city.id]};
  const geometry={path:'graph.json',regionCodes:['13'],adminNodeIds:[city.id],adminCounts:{city:records.length}};
  const parents=['city','area','venue','venue','venue','area'];
  const graph=records.map((e,i)=>({id:e.id,name:e.name,kind:e.kind,peer:{id:e.id,name:e.name,livingAreaRole:e.livingAreaRole},regionCode:'13',adminNodeId:'city',...(e.id==='mine'?{}:{ref:{path:'light.json',index:canonicalRows.indexOf(e)}}),parents:[{id:parents[i]}]}));
  const index={identityScheme:{navigationRootId:'navigation:root'},adminNodes:[city],regions:[{code:'13'}],projection:{xScale:1,yScale:1,xOffset:0,yOffset:0},runtimeSource:{kind:'overture'},
    canonicalPlaces:{parts:[],categories:[{id:'museum',name:'博物馆与美术馆'},{id:'retail',name:'商店'},{id:'other',name:'三鹰型商业街'}],catalogIndex:{parts:[light]},geographicIndex:{parts:[geometry]},nameSurfaceVersion:1}};
  const payloads={'manifest.json':index,'light.json':{rows:canonicalRows},'detail.json':{rows:canonicalRows},'graph.json':{nodes:graph}};
  const catalog=createCatalog({baseUrl:new URL('https://fixture.test/ext/'),useWorker:false,fetcher:async url=>Response.json(payloads[new URL(url).pathname.split('/data/national/')[1]])});
  const query=q=>new Promise((resolve,reject)=>catalog.startTextSearch(q,{regionCode:'00',requestScope:'r13-compound',onUpdate:e=>{if(e.type==='complete')resolve(new Set(e.result.items.map(r=>r.id)));if(e.type==='error')reject(Error(e.result.message));}}).catch(reject));
  try{
    await catalog.loadIndex();
    catalog.setAuthorPlaces([{...records[3],parentId:'venue'}]);
    catalog.setPersonalPlaces({materialLibrary:{places:{mine:{...records[4],parentId:'venue'}}}});
    for(const phrase of ['三鹰 博物馆','三鹰 吉卜力','三鹰 吉']){
      const ids=await query(phrase);assert.ok(ids.has('venue'),phrase);for(const id of ['area','shop','auth','mine'])assert.ok(!ids.has(id),phrase+' '+id);
    }
    assert.equal((await query('存档孤词')).size,0);
    assert.deepEqual([...(await query('三鹰 罗森'))],['chain'],'地名也出现在其它分类名称时仍然按真实行政归属搜店');
    const local=await query('井之头 三鹰');for(const id of ['shop','auth','mine'])assert.ok(local.has(id),id);
  }finally{catalog.destroy();}
});
