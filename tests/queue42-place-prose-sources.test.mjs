import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {applyAuthorPlaces} from '../src/author-place-data.js';
import {createBaselineEngine,loadBaseline} from '../src/baseline.js';
import {composeMapPlaces} from '../src/map-document-composition.js';
import {createUserStore} from '../src/storage.js';
import {createSession} from '../src/session.js';
import {placeProseDrawer,placeProsePill} from '../ui/place-prose-pill.js';

const template = JSON.parse(await readFile(new URL('../data/empty-runtime.json',import.meta.url)));
const names = {'00851':'北庭画室','00852':'海边食堂'};
const work = (id,title,bundled=false) => ({mapId:'japan',workId:id,authorId:'writer',title,bundled,
  places:Object.entries(names).map(([id,name])=>({id,name,type:'具名地点',body:title+name+'稿'}))});
const official = work('base','初版',true), spring=work('spring','春记'), winter=work('winter','冬记');
const workKey = id => JSON.stringify(['writer',id]);
const pkg = id=>'AUTHOR_PLACE_'+id;
const build = async works=>applyAuthorPlaces(template,await composeMapPlaces({works,basePlace:()=>null}));

function host(data,store,focused,extra={}) {
  const events = new Map();
  let macro;
  const eventNames = ['GENERATION_STARTED','GENERATION_AFTER_COMMANDS','MESSAGE_SENT','GENERATE_AFTER_DATA','CHAT_COMPLETION_SETTINGS_READY','GENERATION_ENDED'];
  const chat = [{is_user:false,mes:'<time_loc>Time：5月18日 12:30\nLocation：'+names[focused]+'</time_loc>'}];
  const context = {chat,chatId:'sample',mainApi:'openai',eventTypes:Object.fromEntries(eventNames.map(n=>[n,n])),
    macros:{register(name,def){if(name==='livingjapan') macro=def.handler;},registry:{unregisterMacro(){}}},
    eventSource:{on:(n,f)=>events.set(n,f),makeFirst:(n,f)=>events.set(n,f),makeLast:(n,f)=>events.set(n,f),removeListener:n=>events.delete(n)}};
  const prepare = async()=>false;
  prepare.prepareRequest = async()=>({directPlaceIds:[focused]});
  const session = createSession({engine:createBaselineEngine(data),store,context,prepareUserData:prepare,...extra});
  return {session,async send(){
    await events.get('GENERATION_STARTED')?.('normal',{},false);
    await events.get('GENERATION_AFTER_COMMANDS')?.('normal',{},false);
    chat.push({is_user:true,mes:'我们到了'+names[focused]+'。'});
    await events.get('MESSAGE_SENT')?.(chat.length-1);
    const messages = [{role:'system',content:macro()}];
    await events.get('GENERATE_AFTER_DATA')?.({prompt:messages},false);
    await events.get('CHAT_COMPLETION_SETTINGS_READY')?.({messages});
    await events.get('GENERATION_ENDED')?.(chat.length-1);
    return messages[0].content;
  }};
}

test('同店多包可单独预览和选用，改稿保留。重载、出站宏、编辑及包下线遵循同一选择',async()=>{
  let disk={};
  const transport={read:async()=>structuredClone(disk),write:async value=>{disk=structuredClone(value);}};
  const store=createUserStore({mapId:'japan',transport}); await store.load();
  const data=await build([official,spring,winter]), {session,send}=host(data,store,'00851');
  await session.start();
  const rt=session.runtime, id=pkg('00851'), other=pkg('00852');
  try {
    assert.match(await send(),/冬记北庭画室稿/);
    assert.equal(await rt.readPlaceProseSource(id,workKey('spring')),'春记北庭画室稿');
    assert.equal(await rt.readPlaceProseSource(id,'official'),'初版北庭画室稿');
    assert.match(placeProseDrawer(session.engine.data,id),/另有 2 包叠加/);
    await rt.choosePlaceProseSource(id,workKey('spring'));
    const output=await send();
    assert.match(output,/春记北庭画室稿/);
    assert.doesNotMatch(output,/冬记北庭画室稿|初版北庭画室稿/);
    assert.equal((await rt.readPlaceEdit('00851')).bodyVariants[0].body,'春记北庭画室稿');
    assert.equal((await rt.readPlaceEdit('00852')).bodyVariants[0].body,'冬记海边食堂稿');
    assert.equal(await rt.readPlaceProseSource(other,workKey('winter')),'冬记海边食堂稿');
    await rt.saveTextOverride(id,null,'手写画室稿');
    assert.match(await send(),/手写画室稿/);
    assert.match(placeProsePill(session.engine.data,id,'手写画室稿',{draft:true,localBody:'手写画室稿'}),/改稿生效 · 5字/);
    await rt.choosePlaceProseSource(id,'official');
    assert.equal((await rt.readPlaceEdit('00851')).bodyVariants[0].body,'初版北庭画室稿');
    assert.equal(await rt.readPlaceProseSource(id,'local'),'手写画室稿');
    await rt.choosePlaceProseSource(id,workKey('spring'));
  } finally { session.stop(); }
  for (const [works,expected] of [[[official,spring,winter],'春记北庭画室稿'],[[official,winter],'手写画室稿']]) {
    const fresh=createUserStore({mapId:'japan',transport}); await fresh.load();
    const reopened=host(await build(works),fresh,'00851'); await reopened.session.start();
    try { assert.ok((await reopened.send()).includes(expected)); }
    finally { reopened.session.stop(); }
  }
});

test('为地点选用按需载入的低优先级作品，只读取它的正文，预览其它稿不改发信',async()=>{
  const cold=structuredClone(spring);
  cold.places=cold.places.map(({body,...row})=>({...row,authorBodyRef:{hash:row.id,length:body.length,hasText:true}}));
  let disk={};
  const store=createUserStore({mapId:'japan',transport:{read:async()=>structuredClone(disk),write:async value=>{disk=structuredClone(value);}}}); await store.load();
  const reads=[];
  const {session,send}=host(await build([official,cold,winter]),store,'00851',{textResources:{
    isGenerationReady:()=>true,ensureSummaries:async()=>false,ensureBodies:async()=>false,
    readPlaceSource:async source=>{reads.push(source.ref.hash);return '按需读取'+names[source.ref.hash];}}});
  await session.start();
  try {
    assert.match(await send(),/冬记北庭画室稿/);
    assert.deepEqual(reads,[]);
    await session.runtime.choosePlaceProseSource(pkg('00851'),workKey('spring'));
    assert.match(await send(),/按需读取北庭画室/);
    assert.equal(await session.runtime.readPlaceProseSource(pkg('00851'),'official'),'初版北庭画室稿');
    assert.deepEqual(reads,['00851']);
  } finally {session.stop();}
});

for (const lazyTexts of [false,true]) test((lazyTexts?'按需读取':'整包预读')+'两份正文引用后，当前稿和切换后的原稿均可实际出站',async()=>{
  const bodies = new Map(), reads=[];
  const works = [spring,winter].map(work=>{
    const {body,...place}=work.places[0], hash=work.workId;
    bodies.set(hash,body);
    return {...work,places:[{...place,authorBodyRef:{hash,length:body.length,hasText:true}}]};
  });
  const {data,textResources}=await loadBaseline('https://test.invalid/',{
    lazyTexts,updateGlobalMetroNames:false,fetcher:async url=>Response.json(String(url).endsWith('place-metadata.json')?{}:template),
    resolveWorkFile:()=>composeMapPlaces({works,basePlace:()=>null}),
    readAuthorBody:async ref=>{reads.push(ref.hash);return bodies.get(ref.hash);},
  });
  assert.equal(reads.length,lazyTexts?0:2);
  let disk={};
  const store=createUserStore({mapId:'japan',transport:{read:async()=>structuredClone(disk),write:async value=>{disk=structuredClone(value);}}});
  await store.load();
  const {session,send}=host(data,store,'00851',{textResources});
  try {
    await session.start();
    assert.match(await send(),/冬记北庭画室稿/);
    assert.equal(await session.runtime.readPlaceProseSource(pkg('00851'),workKey('spring')),'春记北庭画室稿');
    await session.runtime.choosePlaceProseSource(pkg('00851'),workKey('spring'));
    const output=await send();
    assert.match(output,/春记北庭画室稿/);
    assert.doesNotMatch(output,/冬记北庭画室稿/);
    assert.deepEqual(reads.sort(),['spring','winter']);
  } finally {session.stop();}
});
