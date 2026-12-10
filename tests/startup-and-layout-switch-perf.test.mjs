import assert from 'node:assert/strict';
import test from 'node:test';
import { createLayoutFrames } from '../src/app.js';

function shellFixture() {
  const attached = new Set();
  let created = 0;
  const shell = {
    append(node) { assert.ok(!attached.has(node)); attached.add(node); },
    ownerDocument: { createElement() {
      created++;
      const calls = { suspended: 0, disposed: 0 };
      return {
        dataset: {}, calls,
        contentWindow: { LivingJapanView: {
          suspendLayout() { calls.suspended++; },
          dispose() { calls.disposed++; },
        } },
        remove() { attached.delete(this); },
      };
    } },
  };
  return { frames: createLayoutFrames(shell, 'https://example.invalid/extension/'), attached, count: () => created };
}

test('ten layout changes keep the two documents attached and expose one at a time', () => {
  const { frames, attached, count } = shellFixture();
  const desktop = frames.select('desktop'), portrait = frames.preload('portrait');
  assert.equal(portrait.hidden, true);
  assert.equal(desktop.calls.suspended, 0);
  for (let i=0;i<10;i++) {
    const target = i % 2 ? desktop : portrait;
    assert.equal(frames.select(i % 2 ? 'desktop' : 'portrait'), target);
    assert.deepEqual([...attached].filter(node => !node.hidden), [target]);
  }
  assert.equal(count(), 2);
  assert.deepEqual([desktop.calls.suspended, portrait.calls.suspended], [5,5]);
  assert.deepEqual([desktop.calls.disposed, portrait.calls.disposed], [0,0]);
});

test('requesting a third layout evicts only the parked document and destruction releases both', () => {
  const { frames, attached } = shellFixture();
  const desktop = frames.select('desktop'), portrait = frames.preload('portrait'), mobile = frames.select('mobile');
  assert.equal(portrait.calls.disposed, 1);
  assert.equal(frames.has('portrait'), false);
  assert.deepEqual([...attached], [desktop,mobile]);
  assert.equal(frames.select('desktop'), desktop);
  frames.destroy();
  assert.deepEqual([desktop.calls.disposed, mobile.calls.disposed, attached.size], [1,1,0]);
});

import { createCatalog } from '../src/catalog.js';

test('a cold Japanese composition hands its idle native worker to the live catalog for a fresh initialization', async t=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,'Worker');
  const messages=[],workers=[];
  class RegionWorker {
    constructor(){workers.push(this);}
    postMessage(query){
      messages.push(query);
      queueMicrotask(()=>this.onmessage({data:{id:query.id,result:true}}));
    }
    terminate(){this.stopped=true;}
  }
  Object.defineProperty(globalThis,'Worker',{value:RegionWorker,configurable:true});
  t.after(()=>{if(original)Object.defineProperty(globalThis,'Worker',original);else delete globalThis.Worker;});
  const startupThread={};
  const options={startupThread,baseUrl:'https://example.test/',packSnapshot:{},fetcher:async()=>Response.json({regions:[]})};
  const first=createCatalog({...options,baseData:{placeMetadata:{sample:'compose'}}});
  await first.loadIndex();first.destroy(startupThread);
  const live=createCatalog({...options,baseData:{placeMetadata:{sample:'live'}}});
  await live.loadIndex();first.destroy();assert.ok(!workers[0].stopped);
  assert.equal(workers.length,1);assert.deepEqual(messages.map(m=>[m.method,m.args[0].placeMetadata.sample]),[['init','compose'],['init','live']]);
  live.destroy();assert.equal(workers[0].stopped,true);
});
test('closing a catalog completes viewport and search cancellation, while ordinary reads still reject', async t => {
  const originalWorker = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  const posted = [];
  class PendingWorker {
    postMessage({ id, method }) {
      posted.push(method);
      if (method === 'init') queueMicrotask(() => this.onmessage({ data: { id, result: true } }));
    }
    terminate() {}
  }
  Object.defineProperty(globalThis, 'Worker', { value: PendingWorker, configurable: true });
  t.after(() => {
    if (originalWorker) Object.defineProperty(globalThis, 'Worker', originalWorker);
    else delete globalThis.Worker;
  });
  const catalog = createCatalog({
    baseUrl: 'https://example.test/', packSnapshot: {}, fetcher: async () => Response.json({ regions: [] }),
  });
  await catalog.loadIndex();
  const requests = () => Promise.allSettled([
    catalog.cancelViewport('map-viewport'), catalog.cancelSearch('map-search'), catalog.workerStats(),
  ]);
  const pending = requests();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(posted, ['init', 'cancelViewport', 'cancelSearch', 'stats']);
  catalog.destroy();
  for (const [viewport, search, read] of [await pending, await requests()]) {
    assert.equal(viewport.status, 'fulfilled');
    assert.equal(search.status, 'fulfilled');
    assert.equal(read.status, 'rejected');
    assert.match(read.reason.message, /资料已关闭/u);
  }
  assert.deepEqual(posted, ['init', 'cancelViewport', 'cancelSearch', 'stats']);
});

import { readFile } from 'node:fs/promises';
test('published browser captures agree with the startup and ten-round-trip acceptance limits',async()=>{
  const capture=JSON.parse(await readFile(new URL('./fixtures/host-baselines/round4/layout-performance.json',import.meta.url),'utf8'));
  assert.equal(capture.cold_start.ready.workers,1);
  assert.equal(capture.cold_start.ready.compilations,1);
  assert.equal(capture.cold_start.firstMap.additionalCompilations,0);
  assert.ok(capture.cold_start.firstMap.maxParallelQueries>=425);
  for (const records of Object.values(capture.hosts)) {
    assert.equal(records.after.runs.length,20);
    assert.ok(records.after.runs[0].interactive_map_ready_ms<=350);
    assert.ok(records.after.runs.slice(1).every(r=>r.interactive_map_ready_ms<=100));
    assert.ok(records.after.runs.every(r=>r.focus_verified && r.all_registered_live===r.live_subscriptions && r.live_subscriptions===2));
    assert.ok(records.after.check.active_subscription_notified);
    assert.equal(records.after.check.hidden_frame_audit.violations,0);
  }
});

test('同一资料图内的同区生活带共读，个人改名和撤下按当前状态呈现', async t=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,'Worker');
  const calls=[],delayed=[];
  let revision='甲',fail=false,hold=false;
  class AreaWorker {
    postMessage({id,method,args}){
      if(method==='init'){queueMicrotask(()=>this.onmessage({data:{id,result:true}}));return;}
      assert.equal(method,'canonicalPeerAreaRows');
      const {regionCode,adminNodeId}=args[0];
      calls.push([regionCode,adminNodeId]);
      const name=revision+'-'+regionCode+'-'+adminNodeId;
      const reply=()=>this.onmessage({data:fail?{id,error:'目录读取失败'}:{id,result:[{id:'0000A',name,nameSurfaceVersion:1,kind:'life_area',livingAreaRole:'large',regionCode,adminNodeId}]}});
      if(hold)delayed.push(reply);else queueMicrotask(reply);
    }
    terminate(){}
  }
  Object.defineProperty(globalThis,'Worker',{value:AreaWorker,configurable:true});
  t.after(()=>{if(original)Object.defineProperty(globalThis,'Worker',original);else delete globalThis.Worker;});
  const create=()=>createCatalog({baseUrl:'https://example.test/',packSnapshot:{},fetcher:async()=>Response.json({regions:[]})});
  const catalog=create(), owner={regionCode:'13',adminNodeId:'A'};
  const names=async(cat=catalog,area=owner)=>(await cat.requestPeerAreaRows(area)).map(row=>row.name);
  t.after(()=>catalog.destroy());
  assert.deepEqual(await Promise.all([names(),names()]),[['甲-13-A'],['甲-13-A']]);
  assert.deepEqual(await names(),['甲-13-A']);
  assert.equal(calls.length,1);
  catalog.setPersonalPlaces({placeEdits:{overrides:{'0000A':{name:'私人的大带名称'}}}});
  assert.deepEqual(await names(),['私人的大带名称']);
  assert.equal(calls.length,1);
  catalog.setPersonalPlaces({});
  await names(catalog,{regionCode:'13',adminNodeId:'B'});
  await names(catalog,{regionCode:'14',adminNodeId:'A'});
  assert.equal(calls.length,3);
  catalog.setAuthorPlaces([],['0000A']);
  assert.deepEqual(await names(),[]);
  catalog.setAuthorPlaces([{id:'0000A',name:'作者新名称',regionCode:'13',kind:'life_area',nameSurfaceVersion:1}]);
  assert.deepEqual(await names(),['作者新名称']);
  catalog.setAuthorPlaces([]);
  hold=true;
  const late=names();
  await new Promise(ok=>setImmediate(ok));
  catalog.setAuthorPlaces([]);revision='乙';hold=false;
  assert.deepEqual(await names(),['乙-13-A']);
  delayed.shift()();await late;
  assert.deepEqual(await names(),['乙-13-A']);
  const fresh=create();t.after(()=>fresh.destroy());
  fail=true;await assert.rejects(names(fresh),/目录读取失败/);
  fail=false;revision='新资料包';
  assert.deepEqual(await names(fresh),['新资料包-13-A']);
  assert.deepEqual(await names(),['乙-13-A']);
});
