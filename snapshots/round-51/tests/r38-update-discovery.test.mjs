import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { createUpdateManager } from '../src/updates.js';
import { createRegionPackManager } from '../src/region-pack-manager.js';
import { createUpdateNotices } from '../src/update-notices.js';

const catalogUrl = 'https://example.invalid/regional-catalog.json';
const registryPath = '/user/files/living-japan-region-packs.json';
const reply = data => Response.json(data);
const tick = () => new Promise(resolve => setImmediate(resolve));

test('冷启延迟 2500 毫秒；返回可见满十五分钟才查，两路并发且拆除后不再查', async () => {
  const document = new EventTarget(), checks = [], timers = new Map();
  let now = 0, id = 0, rejectProgram;
  const window = {
    setTimeout(fn, delay) { timers.set(++id, {fn, delay}); return id; },
    clearTimeout(key) { timers.delete(key); },
  };
  const updates = {getState: () => ({}), subscribe: () => () => {}, check(options) {
    checks.push(['program', options]); return new Promise((_, reject) => { rejectProgram = reject; });
  }};
  const manager = {getUpdateSummary: () => ({}), subscribeUpdates: () => () => {}, refreshCatalog(options) {
    checks.push(['packs', options]); return Promise.reject(new Error('目录离线'));
  }};
  const notice = createUpdateNotices({updates,manager});
  const visibility = state => { document.visibilityState = state; document.dispatchEvent(new Event('visibilitychange')); };
  notice.startAutomaticChecks({document, window, now: () => now});
  notice.startAutomaticChecks({document, window, now: () => now});
  visibility('visible');
  assert.equal(timers.size,1); assert.equal(timers.get(id).delay,2500); assert.deepEqual(checks,[]);
  now = 2500; timers.get(id).fn(); rejectProgram(new Error('暂离线')); await tick();
  now += 15 * 60 * 1000 - 1; visibility('hidden'); visibility('visible'); assert.equal(checks.length,2);
  now++; visibility('hidden'); assert.equal(checks.length,2); visibility('visible'); visibility('visible');
  rejectProgram(new Error('暂离线')); await tick();
  assert.deepEqual(checks,[['program',{silent:true}],['packs',{silent:true}],['program',{silent:true}],['packs',{silent:true}]]);
  notice.destroy(); now += 60*60*1000; visibility('visible'); assert.equal(checks.length,4);
  assert.equal(timers.size,0); assert.equal(notice.getState().kind,'none');
});

const chunk = id => ({id,url:id,sha256:createHash('sha256').update(id).digest('hex'),bytes:id.length});
const pack = (id,version,items,dependencies=[]) => ({
  schemaVersion:2,id,name:id,version,manifestUrl:id+'-manifest',files:{},chunks:items,dependencies,
});
const record = manifest => ({enabled:true, installed:{manifest,version:manifest.version}});
function fixture() {
  const keep=chunk('kept'), shared=chunk('shared'), metro=chunk('new-metro'), second=chunk('new-second'), skipped=chunk('never-installed');
  const before=[pack('common','GG20261118.1',[keep]),pack('metro','SDQ20261130.1',[keep],['common']),pack('second','v1',[keep],['common'])];
  const registry={schemaVersion:2,packages:Object.fromEntries(before.map(m=>[m.id,record(m)])),chunks:{
    [keep.sha256]:{...keep,verified:true,url:'/user/files/living-japan-pack-'+keep.sha256+'.json.gz'},
  }};
  // This interrupted local chunk would be verified by a manual download check, never by a silent reminder.
  const unfinished = chunk('unconfirmed-local-block');
  registry.chunks[unfinished.sha256] = {...unfinished,verified:false,url:'/user/files/living-japan-pack-'+unfinished.sha256+'.json.gz'};
  const catalog={schemaVersion:2,packages:[pack('common','GG20261205.2',[shared]),pack('metro','SDQ20261205.2',[keep,metro],['common']),
    pack('second','v2',[keep,second],['common']),pack('third','v1',[skipped])]};
  return {registry,catalog,total:metro.bytes+second.bytes+shared.bytes};
}

test('其他板块冷启动只读取安装登记和更新目录，多个待更新包只计一次共同依赖，未安装的可选包不提醒', async () => {
  const {registry,catalog,total}=fixture(), requests=[];
  const manager=createRegionPackManager({sourceUrl:catalogUrl,fetcher: async url => {
    requests.push(url);
    if (url === registryPath) return reply(registry);
    assert.equal(url,catalogUrl); return reply(catalog);
  }});
  let click; let programListener;
  const updates={getState:()=>({available:true,version:'v20261204.5'}),subscribe(fn){programListener=fn;return ()=>{};}};
  const bridge=createUpdateNotices({manager,updates,openPackUpdates:id=>{click=id;}});
  const states=[]; bridge.subscribe(summary=>states.push(summary.kind));
  assert.equal(bridge.getState().kind,'program');
  await manager.refreshCatalog({silent:true});
  assert.deepEqual(requests,[registryPath,catalogUrl]);
  const combined=bridge.getState(), signature=combined.signature;
  assert.equal(combined.kind,'both');assert.deepEqual(combined.packs.items.map(p=>p.id),['metro','second']);
  assert.equal(combined.packs.totalDownloadBytes,total);
  await bridge.openPackUpdates();assert.equal(click,'metro');
  await manager.refreshCatalog({silent:true});
  assert.equal(bridge.getState().signature,signature);
  catalog.packages[0].version='GG20261206.1';
  await manager.refreshCatalog({silent:true});
  assert.notEqual(bridge.getState().signature,signature);
  programListener({available:false});assert.equal(bridge.getState().kind,'packs');
  programListener({reloadRequired:true});assert.equal(bridge.getState().kind,'reloading');assert(states.includes('both'));
  delete catalog.packages[0].chunks;
  await manager.refreshCatalog({silent:true});assert.equal(manager.getUpdateSummary().totalDownloadBytes,null);
  bridge.destroy();
});

test('自动网络失败保留已知提醒；同时有人手动检查时只发一个请求并显示实际错误', async () => {
  const {registry,catalog}=fixture();let broken=false;let releaseProgram;
  const calls=[];
  const updates=createUpdateManager({global:false,version:'20261204.5',fetcher:async url=>{
    calls.push(url); if(broken) throw new Error('网络暂不可用');
    await new Promise(resolve=>{releaseProgram=resolve;});
    return reply({currentCommitHash:'local-sha',remoteUrl:'repo',isUpToDate:false});
  }});
  const manager=createRegionPackManager({sourceUrl:catalogUrl,fetcher:async url=>{
    if(url===registryPath)return reply(registry);
    calls.push(url);assert.equal(url,catalogUrl);
    if(broken) throw new Error('资料暂不可用');return reply(catalog);
  }});
  const notices=createUpdateNotices({manager,updates});
  const check=updates.check({silent:true});await tick();releaseProgram();await check;
  await manager.refreshCatalog({silent:true});
  const previous=notices.getState().signature;assert.equal(notices.getState().kind,'both');
  broken=true;
  await Promise.allSettled([updates.check({silent:true}),manager.refreshCatalog({silent:true})]);
  assert.equal(updates.getState().error,null);assert.equal(manager.getUpdateSummary().error,null);
  assert.equal(notices.getState().signature,previous);
  const start=calls.length;
  await Promise.allSettled([updates.check({silent:true}),updates.check(),manager.refreshCatalog({silent:true}),manager.refreshCatalog()]);
  assert.equal(calls.length-start,2);assert.match(updates.getState().error,/网络/);assert.match(manager.getUpdateSummary().error,/资料/);
  notices.destroy();
});
