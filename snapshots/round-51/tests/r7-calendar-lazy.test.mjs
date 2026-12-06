import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createSharedMaterials} from '../src/shared-materials.js';
import {createBaselineEngine} from '../src/baseline.js';
import {createSession} from '../src/session.js';
import {calendarForecast,createStoryCalendar,enabledCalendarEvents} from '../ui/story-calendar.js';

const read = async path=>JSON.parse(await readFile(new URL('../'+path,import.meta.url),'utf8'));
const release=await read('data/materials/japan-ev-SDQ20261126.4.json');
const terms=createSharedMaterials({mapId:'japan',bundledRelease:release,
  transportFor:()=>({read:async()=>null})});
await terms.load();
const data=await read('data/empty-runtime.json');
data.sharedMaterials=terms.registration();
data.usesOfficialJapanEvents=true;

test('真实EV条件只准入有效全国日历和同城活动，标签使用实际命中的场所',()=>{
 const engine=createBaselineEngine(data),settings=engine.normalizeSettings({});
 const library=engine.data.materialLibrary,all=Object.values(library.fragments).filter(f=>f.calendar?.start);
 const templates=new Set(all.filter(f=>!f.dateTrigger&&!f.eventPreview).map(f=>f.id));
 assert.equal(all.length,685);assert.equal(templates.size,366);
 const admin=(pref,city)=>({id:city,isAdministrative:true,name:pref+' '+city});
 const noPlace=enabledCalendarEvents(engine,settings);
 assert.ok(noPlace.length>0);assert.ok(noPlace.every(row=>row.priority===2&&library.fragments[row.id].dateTrigger));
 const tokyo=enabledCalendarEvents(engine,settings,admin('东京都','江东区'));
 assert.ok(tokyo.every(row=>!templates.has(row.id)&&!row.title.includes('诹访御柱祭')));
 const jan={year:2026,month:1,day:1};
 assert.ok(calendarForecast({anchor:jan,month:jan,events:tokyo}).dots.size<31);
 const rows=(pref,city)=>enabledCalendarEvents(engine,settings,admin(pref,city)).filter(row=>row.title==='地藏盆');
 assert.equal(rows('京都府','京都市')[0].location,'京都市');assert.equal(rows('兵库县','神户市')[0].location,'神户市');
 assert.equal(rows('兵库县','姬路市').length,0);assert.ok(!tokyo.some(row=>row.title==='地藏盆'));
 const date={year:2026,month:8,day:8},events=enabledCalendarEvents(engine,settings,admin('兵库县','神户市'));
 const confirmed={id:'confirmed-local',title:'本地短期祭典',dateWindow:{start:{month:8,day:10},event:true},dayConditions:{},priority:1};
 const calendar=calendarForecast({anchor:date,month:date,events:[...events,confirmed],entries:[{id:'stage',title:'本地点周期活动',body:'场内',conditions:{weekdays:[1]}}]});
 const ranks=calendar.list.map(row=>row.priority);
 assert.deepEqual([...new Set(ranks)],[0,1,2]);assert.deepEqual(ranks,[...ranks].sort((a,b)=>a-b));
});

test('真实例大祭的三月至五月浮动会期只列在会期参考',()=>{
 const engine=createBaselineEngine(data),settings=engine.normalizeSettings({});
 const place={id:'exhibition',name:'东京国际展示场',adminPath:['东京都','江东区']};
 const events=enabledCalendarEvents(engine,settings,place).filter(e=>e.id==='@FV1KYABPD');
 assert.equal(events.length,1);
 const anchor={year:2026,month:3,day:11};
 const forecast=calendarForecast({month:anchor,anchor,events,story:{weather:{type:'clear'}}});
 assert.equal(forecast.list.length,0);
 assert.deepEqual(forecast.ongoing.map(row=>row.id),[events[0].id]);
 assert.deepEqual([...forecast.dots],[]);
});

test('冷态日历：开窗和翻月仅看元数据，元旦只选元日，展开才取文并复用同一计划',async()=>{
 const base=structuredClone(data),initial=createBaselineEngine(base),calls=[],prepares=[];
 const settings=initial.normalizeSettings({});
 const trialChat=[{is_user:false,mes:'2026年1月1日 12:00 晴朗'}];
 const session=createSession({engine:initial,store:{read:()=>({})},context:()=>({chat:trialChat}),onChange:()=>assert.fail('不应发布会话记录'),
   prepareUserData:Object.assign(async()=>false,{async prepareRequest(chat,current,opts){prepares.push({matchOnly:!!opts.matchOnly,place:opts.focusPlaceId});return {directPlaceIds:[],placeMatchDiagnostics:{matches:[],directPlaceIds:[]}}}}),
   ensureSharedBodies:async ids=>{calls.push([...ids]);return terms.ensureBodies(ids,base)}});
 const live=await session.preview(undefined,{calendarContext:true});
 const ui={state:{},get engine(){return session.engine},bridge:{get viewRevision(){return 1},session,store:{read:()=>({})}}};
 const cal=createStoryCalendar(ui,{clear:'晴朗'},()=>{});
 cal.markup(live.restoredStoryState,settings,live);
 for(const delta of ['1','-1']){await cal.action({hasAttribute:()=>false,dataset:{calMonth:delta}});cal.markup(live.restoredStoryState,settings,live);}
 assert.deepEqual(calls,[]);assert.deepEqual(prepares,[{matchOnly:true,place:undefined}]);
 const trial={text:trialChat[0].mes,includeBodies:false};
 const plan=await session.preview(undefined,{calendarTrial:trial});
 assert.deepEqual(plan.titles,['元日']);
 assert.equal(plan.prompt,undefined);assert.deepEqual(calls,[]);
 const prepared=prepares.length;
 trial.includeBodies=true;
 const full=await session.preview(undefined,{calendarTrial:trial});
 assert.deepEqual(calls,[plan.packageIds]);assert.equal(prepares.length,prepared);
 assert.deepEqual(full.packageIds,plan.packageIds);assert.ok(full.prompt.includes('元日'));assert.ok(full.prompt.length>200);
 assert.equal(session.runtime.getLastActualInjection(),null);assert.equal(session.runtime.getLastPreview(),null);
 cal.reset();assert.equal(cal.trial,null);
});

test('显式点位经真实地点准备：空包也可展开片区和同组邻店；作者地点只在展开时取正文',async()=>{
 const {createCanonicalContextPreparer}=await import('../src/place-identities.js');
 const {applyAuthorPlaces}=await import('../src/author-place-data.js');
 const parent={id:'10MAP',name:'演示片区',kind:'poi',livingAreaRole:'small',hasSummary:true,summary:'片区简介',
   related:[{id:'06ZW4',kind:'contains'},{id:'08AKP',kind:'contains'},{id:'00001',kind:'contains'}]};
 const member=(id,name)=>({id,name,kind:'poi',type:'店铺',summary:'简要介绍',hasSummary:true,related:[{id:parent.id,kind:'within'}]});
 const empty=member('06ZW4','羽田机场便利店'), author=member('08AKP','中野百老汇'), peer=member('00001','邻近店铺');
 const places=new Map([parent,empty,author,peer].map(x=>[x.id,x]));
 const text='精修地点独立正文，用于验证展开才载入。';
 const base=applyAuthorPlaces(await read('data/empty-runtime.json'),{places:[{...author,authorBodyRef:{hash:'a'.repeat(64),hasText:true,length:text.length}}]});
 const pkg=base.packages.find(x=>x.authorBodyRef);
 const catalog={activationCandidates:async()=>[],resolve:async id=>places.get(id),requestPeerRows:async ids=>ids.map(id=>places.get(id)).filter(Boolean),browseChildren:async()=>[]};
 const prepare=await createCanonicalContextPreparer({data:base,index:{canonicalPlaces:{},runtimeSource:{kind:'overture'}},catalog});
 for(const id of places.keys())await prepare.resolve(id);
 const session=createSession({engine:createBaselineEngine(base),store:{read:()=>({})},prepareUserData:prepare,context:()=>assert.fail('沙盘不能读取聊天'),
   textResources:{ensureBodies:async ids=>{assert.deepEqual(ids,[pkg.id]);pkg.body=text;return true}}});
 for(const [place,hasOwn] of [[empty,false],[author,true]]){
  const trial={text:'正午',placeId:place.id,includeBodies:false};
  const plan=await session.preview(undefined,{calendarTrial:trial});
  assert.deepEqual(plan.diagnostics.livingAreaExpansion.directPlaceIds,[place.id]);
  assert.ok(plan.diagnostics.materialPipeline.contexts.some(row=>row.entityId===parent.id));
  assert.ok(plan.diagnostics.livingAreaExpansion.peerSelections.length>0);
  assert.equal(plan.hasPlaceStructure,true);
  assert.deepEqual(plan.packageIds,hasOwn?[pkg.id]:[]);
  trial.includeBodies=true;
  const full=await session.preview(undefined,{calendarTrial:trial});
  assert.deepEqual(full.packageIds,plan.packageIds);
  assert.ok(full.prompt.includes(parent.name));assert.equal(full.prompt.includes(text),hasOwn);
  if(!hasOwn){
   const ui={state:{},engine:session.engine,bridge:{viewRevision:1,session:{preview:async()=>plan},store:{read:()=>({})}}};
   const calendar=createStoryCalendar(ui,{},()=>{}),date={date:{year:2026,month:3,day:7}};
   calendar.markup(date,{},{});await calendar.action({hasAttribute:()=>false,dataset:{calDay:'7'}});
   assert.match(calendar.markup(date,{},{}),/这次试算带出地点信息 · 点击展开全文/);
  }
 }
});

test('翻月与展开复用活动题录；当前资料开关一变，日历立即按新设置重筛',async()=>{
 let revision=1,scans=0,on=true;
 const item={id:'sample',layer:'EV',materialFragmentId:'a'},fragment={id:'a',title:'全国活动',dateTrigger:true,regionId:'@any',calendar:{start:{month:1,day:1}}};
 const ui={state:{},engine:{data:{packages:[item],materialLibrary:{fragments:{a:fragment}}},packageEnabled(){scans++;return on}},
  bridge:{get viewRevision(){return revision},store:{read:()=>({livingJapanSettings:{}})},session:{preview:async(_,opts)=>opts.calendarTrial.includeBodies?{prompt:'活动正文',packageIds:['sample']}:{packageIds:['sample'],titles:['全国活动']}}}};
 const state={date:{year:2026,month:1,day:1}},cal=createStoryCalendar(ui,{},()=>{});
 const render=()=>cal.markup(state,{},{}),month=async n=>cal.action({hasAttribute:()=>false,dataset:{calMonth:n}});
 assert.match(render(),/全国活动/);await month('1');render();await month('-1');render();assert.equal(scans,1);
 await cal.action({hasAttribute:()=>false,dataset:{calDay:'1'}});render();await cal.toggleOutput({open:true});render();assert.equal(scans,1);
 on=false;revision++;const changed=render();assert.equal(scans,2);assert.ok(!changed.includes('class=\x22has-event\x22'));
});

test('已安装的本地 /user/files 词条分片只在展开时读取，按命中正文的 SHA 取一份',async()=>{
 const {createSillyTavernTransport}=await import('../src/storage.js');
 const {createHash}=await import('node:crypto');
 const fragments=release.fragments.filter(f=>f.title==='元日'||f.title==='山之日');
 assert.equal(fragments.length,2);
 const edition={...release,title:'隔离验证词条',fragments,bindings:[]};
 const files=new Map(),reads=[];
 async function fetcher(url,options){
  if(options.method==='POST'){
   const {name,data}=JSON.parse(options.body),path='/user/files/'+name;
   files.set(path,Buffer.from(data,'base64').toString('utf8'));
   return Response.json({path});
  }
  reads.push(url);
  return files.has(url)?new Response(files.get(url)):new Response(null,{status:404});
 }
 const transportFor=filename=>createSillyTavernTransport({context:{getRequestHeaders:()=>({})},filename,fetcher});
 const install=createSharedMaterials({mapId:'japan',transportFor});
 await install.load();await install.receive(edition);await install.adopt(install.list()[0].key,edition.version);
 const cold=createSharedMaterials({mapId:'japan',transportFor});await cold.load();
 const base=await read('data/empty-runtime.json');base.sharedMaterials=cold.registration();
 const session=createSession({engine:createBaselineEngine(base),context:{chat:[]},store:{read:()=>({})},ensureSharedBodies:ids=>cold.ensureBodies(ids,base)});
 reads.length=0;
 await session.preview(undefined,{calendarContext:true});
 const trial={text:'2026年1月1日正午',includeBodies:false};
 const plan=await session.preview(undefined,{calendarTrial:trial});
 assert.deepEqual(plan.titles,['元日']);assert.deepEqual(reads,[]);
 trial.includeBodies=true;
 const full=await session.preview(undefined,{calendarTrial:trial});
 const original=fragments.find(f=>f.title==='元日').body, hash=createHash('sha256').update(original).digest('hex');
 assert.deepEqual(reads,['/user/files/living-japan-material-body-'+hash+'.json']);
 assert.deepEqual(plan.packageIds,full.packageIds);
 assert.equal(JSON.parse(files.get('/user/files/living-japan-material-body-'+hash+'.json')),original);
 assert.ok(full.prompt.includes(original.trim().replace(/\r?\n(?:[ \t]*\r?\n)+/g,'\n')));
});

test('同一份日期试算在存档开关变更后重新选段，关闭与恢复均使用新设置', async () => {
 const engine=createBaselineEngine(structuredClone(data));
 const saved={revision:0,livingJapanSettings:{masterEnabled:true}};
 const session=createSession({engine,store:{read:()=>saved}});
 const request={text:'2013年1月1日 17:00',scope:{},includeBodies:false};
 const run=()=>session.preview(undefined,{calendarTrial:request});
 const first=await run();
 assert.ok(first.packageIds.length);
 saved.revision++; saved.livingJapanSettings.masterEnabled=false;
 assert.deepEqual((await run()).packageIds,[]);
 request.includeBodies=true;
 assert.equal((await run()).prompt,'');
 saved.revision++; saved.livingJapanSettings.masterEnabled=true; request.includeBodies=false;
 assert.deepEqual((await run()).packageIds,first.packageIds);
});
