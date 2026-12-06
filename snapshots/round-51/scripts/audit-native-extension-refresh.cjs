'use strict';
// Real native SillyTavern manager, private data root and local Git upstreams. No production files are written.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process'),net=require('node:net');
const {chromium}=require(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const source=path.resolve(__dirname,'..'),host=process.env.LJ_ST_HOME||path.join(source,'../测试/8964-空白SillyTavern-1.19.0');
const installer=process.env.LJ_INSTALLER||'E:/codex_workspace/Living Tokyo/Living-Japan';
const phase=process.argv[2]||'baseline';
assert(['baseline','candidate'].includes(phase));
const tmp=process.env.LJ_AUDIT_ROOT||fs.mkdtempSync(path.join(os.tmpdir(),'lj39-native-'));
fs.mkdirSync(tmp,{recursive:true});
const home=fs.realpathSync.native(tmp),tempHome=fs.realpathSync.native(os.tmpdir());
assert(path.dirname(home)===tempHome && /^lj39-native-[a-z0-9_-]+$/i.test(path.basename(home)),'use a new lj39-native-* directory inside TEMP');
const marker=path.join(home,'.lj39-native-audit');
if(fs.existsSync(marker))assert.equal(fs.readFileSync(marker,'utf8'),'native manager rehearsal');
else {assert.deepEqual(fs.readdirSync(home),[],'existing folder does not belong to this audit');fs.writeFileSync(marker,'native manager rehearsal',{flag:'wx'});}
const data=path.join(tmp,'data'),extRoot=path.join(data,'default-user/extensions'),repo=path.join(tmp,'release.git'),ext=path.join(extRoot,'Living-Japan'),peerRepo=path.join(tmp,'peer.git'),peer=path.join(extRoot,'refresh-audit-peer');
const proof=path.join(source,'docs/轮次交接/assets/round39');fs.mkdirSync(proof,{recursive:true});
const run=(dir,args,options={})=>execFileSync('git',['-c','user.name=Local audit','-c','user.email=audit@localhost','-C',dir,...args],{encoding:'utf8',stdio:['pipe','pipe','pipe'],...options}).trim();
const head=dir=>run(dir,['rev-parse','HEAD']);
const rel=(base,file)=>path.join(base,file);
function commit(bare,from,edits){
  const opt={env:{...process.env,GIT_INDEX_FILE:path.join(tmp,path.basename(bare)+'.index')}};
  run(bare,from?['read-tree',from]:['read-tree','--empty'],opt);
  for(const [name,bytes] of edits){
    const h=run(bare,['hash-object','-w','--stdin'],{...opt,input:bytes});
    run(bare,['update-index','--add','--cacheinfo','100644,'+h+','+name],opt);
  }
  const tree=run(bare,['write-tree'],opt);
  const sha=run(bare,['commit-tree',tree,...(from?['-p',from]:[]),'-m','Private native-update rehearsal '+Date.now()],opt);
  run(bare,['update-ref','refs/heads/main',sha]);
  run(bare,['symbolic-ref','HEAD','refs/heads/main']);
  return sha;
}
function init(){
  fs.mkdirSync(extRoot,{recursive:true});
  const settingsFile=path.join(data,'default-user/settings.json');
  if(!fs.existsSync(settingsFile)){
    const settings=JSON.parse(fs.readFileSync(path.join(host,'default/content/settings.json'),'utf8'));
    settings.firstRun=false;
    fs.writeFileSync(settingsFile,JSON.stringify(settings));
  }
  if(!fs.existsSync(repo))run(tmp,['clone','--bare','--shared','--single-branch','-b','main',installer,repo]);
  if(!fs.existsSync(peerRepo))run(tmp,['init','--bare',peerRepo]);
  if(!fs.existsSync(peer)) {
    commit(peerRepo,null,[['manifest.json',JSON.stringify({display_name:'Refresh audit peer',author:'local',loading_order:31,js:'index.js',auto_update:true,requires:[],optional:[],version:'1'})],['index.js','export {};']]);
    run(extRoot,['clone','--shared',peerRepo,peer]);
  }
  const baseline=run(installer,['rev-parse','v20261204.6^{commit}']);
  const roots=['README.md','manifest.json','index.js','style.css','assets','data','src','ui'];
  let base=baseline;
  if(phase==='candidate'){
    const modified=run(source,['-c','core.quotepath=false','diff','--name-only','-z','6787be93ea0880752e371fd4dcb57345a7396376','--',...roots]).split('\0').filter(Boolean);
    const added=run(source,['-c','core.quotepath=false','ls-files','-z','--others','--exclude-standard','--',...roots]).split('\0').filter(Boolean);
    const edits=[...new Set([...modified,...added])].map(f=>[f,fs.readFileSync(rel(source,f))]);
    assert(edits.some(([f])=>f==='manifest.json'),'candidate must include versioned manifest');
    base=commit(repo,baseline,edits);
  } else {run(repo,['update-ref','refs/heads/main',baseline]);run(repo,['symbolic-ref','HEAD','refs/heads/main']);}
  if(!fs.existsSync(ext))run(extRoot,['clone','--shared',repo,ext]);
  else {run(ext,['fetch','origin','main']);run(ext,['checkout','-B','main','origin/main']);}
  assert.equal(head(ext),base);
  return base;
}
function advance(dir){return commit(dir,head(dir),[['native-audit-marker.txt',String(Date.now())]]);}
async function freePort(){
  const socket=net.createServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));const port=socket.address().port;await new Promise(r=>socket.close(r));return port;
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(test,ms=16000){const t=Date.now();while(Date.now()-t<ms){if(await test())return;await sleep(70);}throw Error('Timeout waiting for '+String(test).slice(0,180));}
async function main(){
  const initial=init();const conf=path.join(tmp,'config.yaml');
  fs.copyFileSync(path.join(host,'config.yaml'),conf);
  const port=await freePort(),url='http://127.0.0.1:'+port,log=fs.openSync(path.join(tmp,'native-host.log'),'a');
  const server=spawn(process.execPath,['server.js','--configPath',conf,'--dataRoot',data,'--port',String(port),'--browserLaunchEnabled','false'],{cwd:host,stdio:['ignore',log,log],windowsHide:true});
  fs.closeSync(log);
  let browser;
  try{
    await until(async()=>{try{return (await fetch(url+'/csrf-token')).ok;}catch{return false;}},45000);
    browser=await chromium.launch({executablePath:path.join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe'),args:['--disable-gpu'],headless:true});
    // Leave the Tavern's own top toolbar reachable above the pinned workspace with dirty draft fields.
    const ctx=await browser.newContext({viewport:{width:1200,height:1200},locale:'en-US'}),page=await ctx.newPage();
    page.setDefaultTimeout(10000);
    let peerDelay=false,peerReturned=0;
    const nav=[],events=[],errors=[];
    await ctx.route('**/*',async r=>{const u=new URL(r.request().url());
      if(!['http:','https:'].includes(u.protocol))return r.continue();
      if(u.origin!==url)return r.abort();
      if(peerDelay && u.pathname==='/api/extensions/update' && r.request().postDataJSON()?.extensionName.includes('refresh-audit-peer')){
        await sleep(2400);const resp=await r.fetch();peerReturned=Date.now();
        return r.fulfill({response:resp}).catch(()=>{});
      }
      return r.continue();
    });
    page.on('request',r=>{if(r.isNavigationRequest()&&r.frame()===page.mainFrame())nav.push(Date.now());});
    page.on('pageerror',e=>errors.push(e.message.slice(0,140)));
    page.on('response',async resp=>{if(!resp.url().endsWith('/api/extensions/update'))return;
      const at=Date.now(),body=await resp.json().catch(()=>({}));
      events.push({at,extension:resp.request().postDataJSON()?.extensionName,status:resp.status(),isUpToDate:body.isUpToDate,commit:body.shortCommitHash});
    });
    const report={host:'SillyTavern 1.19.0, localhost:'+port,phase,method:'原生扩展管理按钮，实际 POST 与本机 Git pull，隔离用户文件，无外部模型请求',scenarios:[]};
    const ready=async()=>{try {await page.waitForFunction(()=>!!window.LivingJapanBridge,null,{timeout:45000});}
      catch(e){console.error('Startup:',await page.locator('body').innerText().then(t=>t.slice(-500)),errors);throw e;}};
    const visible=e=>e.isVisible().catch(()=>false);
    async function setDraft(){
      // The private account has no downloaded metro pack. Use the supplied standalone board for the real settings form.
      await page.evaluate(async()=>{const app=await LivingJapanReady;if(app.currentBoard.id!=='modern-china-taiwan')await app.selectBoard('modern-china-taiwan');});
      await page.evaluate(()=>window.LivingJapanBridge.open({offerTour:false}));
      await page.waitForFunction(()=>[...document.querySelectorAll('#living-japan-viewport iframe')].some(i=>i.offsetWidth&&i.contentWindow?.LivingJapanView),null,{timeout:60000});
      const frame=await (await page.locator('#living-japan-viewport iframe:visible').first().elementHandle()).contentFrame();
      await frame.locator('#ljLoading:visible').waitFor({state:'hidden',timeout:70000});
      const pick=s=>frame.locator(s).filter({visible:true}).first();
      await pick('#settingsButton,.tools7 button[title="设置"]').click();
      await pick('[data-lj-settings-tab=reading]').click();
      const box=pick('[data-settings-reading=historyDepth]'),saved=Number(await box.inputValue()),draft=saved===1?2:1;
      await box.fill(String(draft));await box.dispatchEvent('change');
      return {saved,draft,box};
    }
    async function manage(){
      if(await visible(page.locator('.extensions_info:visible').first()))return;
      const details=page.locator('#extensions_details');
      if(!await visible(details))await page.locator('#extensions-settings-button > .drawer-toggle').click();
      await details.click();await page.locator('.extensions_info:visible').waitFor();
    }
    const one=name=>page.locator('.extensions_info .btn_update').filter({visible:true}).and(page.locator('[data-name$="/'+name+'"]'));
    const pos=()=>({n:nav.length,e:events.length});
    async function row(name,before,target,expected,delay=2450){
      await until(()=>events.slice(before.e).some(e=>e.extension.endsWith('/Living-Japan')));
      if(expected>0)await until(()=>nav.length-before.n>=expected);
      await sleep(delay);
      const payload={name,topReloads:nav.length-before.n,updates:events.slice(before.e),checkout:head(ext),otherCheckout:head(peer)};
      assert.equal(payload.checkout,target,JSON.stringify(payload));assert.equal(payload.topReloads,expected,JSON.stringify(payload));
      report.scenarios.push(payload);console.log(name,payload.topReloads);
      return payload;
    }
    await page.goto(url,{waitUntil:'domcontentloaded'});await ready();await sleep(3200);
    // Newly created SillyTavern accounts show a first-launch popup.
    const welcome=page.locator('dialog[open] .popup-button-ok').first();if(await visible(welcome))await welcome.click();
    const target=advance(repo);
    const draft=phase==='candidate'?await setDraft():null;
    await manage();const update=one('Living-Japan');await update.waitFor();
    const top=page.locator('dialog.lj-program-update-dialog[open]');
    let before=pos();
    if(draft){
      await update.click();await top.getByRole('button',{name:'留在设置'}).click();await sleep(250);
      assert.equal(events.length,before.e);assert.equal(nav.length,before.n);assert.equal(head(ext),initial);
      assert.equal(await draft.box.inputValue(),String(draft.draft));
      report.scenarios.push({name:'原生按钮遇到未保存设置，选择留在设置',topReloads:0,updates:0,saved:draft.saved,retainedDraft:draft.draft});
    }
    await update.click();if(draft)await top.getByRole('button',{name:'保存并离开'}).click();
    let cardClickable;
    if(draft){
      const finish=page.locator('.lj-program-update-dialog[data-phase=reloading]');
      await finish.waitFor();await page.waitForTimeout(650);
      cardClickable=await finish.getByRole('button',{name:'立即刷新'}).evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
      assert(cardClickable,'native popup covers the finished card');
    }
    await row('原生单项更新拉到新提交',before,target,phase==='baseline'?0:1);
    if(phase==='candidate'){
      await ready();
      const persisted=await page.evaluate(()=>LivingJapanBridge.engine.normalizeSettings(LivingJapanBridge.store.read().livingJapanSettings).historyDepth);
      assert.equal(persisted,draft.draft);
      report.scenarios.at(-1).savedDraftAfterFullReload=persisted;
      report.scenarios.at(-1).completeCardClickableAfter650Ms=cardClickable;
      const changing=advance(repo);await manage();await update.waitFor();
      // Reproduce a displayed update whose server-side result is already current.
      run(ext,['fetch','--no-write-fetch-head','origin','main']);run(ext,['merge','--ff-only',changing]);
      before=pos();await update.click();const current=await row('按钮已经显示，另一个窗口已更新至相同提交',before,changing,0);
      assert.equal(current.updates[0].isUpToDate,true);
      await page.reload({waitUntil:'domcontentloaded'});await ready();
      const next=advance(repo);await manage();await update.waitFor();
      const origin=run(ext,['remote','get-url','origin']);run(ext,['remote','set-url','origin',path.join(tmp,'missing-upstream')]);
      try{before=pos();await update.click();const fail=await row('原生单项下载失败',before,changing,0);assert(fail.updates[0].status>=400);}
      finally{run(ext,['remote','set-url','origin',origin]);}
      await page.reload({waitUntil:'domcontentloaded'});await ready();
      const peerTarget=advance(peerRepo);await manage();await update.waitFor();await one('refresh-audit-peer').waitFor();peerDelay=true;before=pos();
      await page.locator('.extensions_info .extensions_toolbar > button').first().click();
      const batch=await row('原生更新全部；另一扩展延后 2.4 秒返回',before,next,1);
      assert.equal(head(peer),peerTarget);assert.equal(batch.updates.length,2);assert(peerReturned>0 && nav.at(-1)>=peerReturned,'提前刷新影响其他更新');
      batch.peerFinishedBeforeReloadMs=nav.at(-1)-peerReturned;
    }
    report.pageErrors=errors;report.startCommit=initial;
    fs.writeFileSync(path.join(proof,'酒馆原生更新-'+phase+'.json'),JSON.stringify(report,null,2)+'\n');
    console.log('PASS',phase,tmp);
  } finally{if(browser)await browser.close();if(server.exitCode===null){server.kill();await new Promise(resolve=>{server.once('exit',resolve);setTimeout(resolve,3000).unref();});}}
}
main().catch(e=>{console.error(e.message,e.stack);process.exitCode=1;});
