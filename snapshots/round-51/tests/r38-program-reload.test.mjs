import test from 'node:test';
import assert from 'node:assert/strict';
import { createUpdateManager } from '../src/updates.js';
import { runExtensionUpdateAndReload } from '../src/extension-update-flow.js';

function fixture(serverResult, allowLeave = true) {
  let reloads = 0, requests = 0, timer, notice;
  const dialogs = [], warmed = [];
  class Element extends EventTarget {
    dataset = {};
    children = [];
    append(...nodes) { this.children.push(...nodes); }
    insertBefore(node, sibling) { this.children.splice(this.children.indexOf(sibling), 0, node); }
    setAttribute() {}
    remove() {}
    showModal() { dialogs.push(this); }
    close(answer) { this.returnValue = answer; this.dispatchEvent(new Event('close')); }
  }
  const doc = {body:new Element(), createElement:()=>new Element(), getElementById:()=>null};
  const win = {
    location: {reload() { reloads++; }},
    setTimeout(fn, ms) { assert.equal(ms,1200); timer=fn; return 1; }, clearTimeout() {},
    fetch(url, init) { warmed.push([url.href,init.cache]); return Promise.reject(Error('offline')); },
  };
  const updates = createUpdateManager({ global:false, fetcher:async () => {
    requests++;
    return new Response(JSON.stringify(serverResult),{status:200});
  }});
  const options={updates,window:win,document:doc,baseUrl:'https://local.test/ext/',
    checkUnsaved:async()=>allowLeave, notify:text=>{notice=text;}};
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  async function confirm(answer='update') { await tick(); dialogs[0].close(answer); await tick(); }
  return {options,dialogs,warmed,confirm,timer:()=>timer(),counts:()=>({requests,reloads,notice})};
}

test('取消更新、保留未保存草稿都不会向酒馆发起更新或刷新',async()=>{
  for(const [allow,choice] of [[true,''],[false,'update']]){
    const f=fixture({},allow), work=runExtensionUpdateAndReload(f.options);
    await f.confirm(choice);
    assert.equal(await work,false);
    assert.deepEqual(f.counts(),{requests:0,reloads:0,notice:undefined});
  }
});
test('四个入口同事务，点击或倒计时只刷新一次，预热失败不阻塞',async()=>{
  for(const immediate of [false,true]){
    const f=fixture({isUpToDate:false,shortCommitHash:'1abcd23'}), work=runExtensionUpdateAndReload(f.options);
    for(let i=0;i<3;i++) assert.equal(runExtensionUpdateAndReload(f.options),work);
    await f.confirm();
    assert.equal(f.dialogs.length,2);
    assert.equal(f.dialogs[1].dataset.phase,'reloading');
    assert.deepEqual(f.warmed,['manifest.json','index.js','style.css'].map(n=>['https://local.test/ext/'+n,'reload']));
    const button=f.dialogs[1].children.at(-1).children[0];
    if(immediate) button.dispatchEvent(new Event('click'));
    f.timer(); button.dispatchEvent(new Event('click'));
    assert.equal((await work).reloadRequired,true);
    assert.equal(f.counts().reloads,1); assert.equal(f.counts().requests,1);
  }
});
test('已经最新和更新接口异常均不会刷新，更新锁可重试',async()=>{
  const latest=fixture({isUpToDate:true,shortCommitHash:'1abcd23'});
  const work=runExtensionUpdateAndReload(latest.options);
  await latest.confirm();
  assert.equal((await work).reloadRequired,false);
  assert.equal(latest.counts().notice,'当前扩展已是最新版');
  assert.equal(latest.counts().reloads,0); assert.equal(latest.warmed.length,0);
  const f=fixture({});
  for(let attempt=1;attempt<=2;attempt++){
    const manager=f.options.updates,a=manager.update(),b=manager.update();
    assert.equal(a,b); assert.equal(manager.getState().updating,true);
    await assert.rejects(a,/服务器未确认/);
    assert.equal(manager.getState().updating,false); assert.equal(f.counts().requests,attempt);
  }
});

test('宿主处于日间时，确认窗和成功窗继续使用用户选择的夜间主题',async()=>{
  const f=fixture({isUpToDate:false,shortCommitHash:'7abc123'});
  f.options.document.getElementById=id=>id==='living-japan-floating-control'?{dataset:{theme:'night'}}:null;
  f.options.window.matchMedia=()=>({matches:false});
  const work=runExtensionUpdateAndReload(f.options);
  await f.confirm();
  assert.deepEqual(f.dialogs.map(d=>d.dataset.theme),['night','night']);
  f.timer();
  await work;
});
