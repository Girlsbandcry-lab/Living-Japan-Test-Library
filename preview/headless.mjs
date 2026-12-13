import {browser} from '../tests/helpers/browser-layouts.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,basename} from 'node:path';
import assert from 'node:assert/strict';

const layouts={desktop:[1440,900],portrait:[1280,900],mobile:[390,844]};
let finish;

// Hold the outer document open until its local child has actually finished.
export function checkRoute(url,response){
  if(url==='/check/done'){
    response.writeHead(204).end();finish?.();return true;
  }
  const layout=url.match(/^\/check\/(desktop|portrait|mobile)$/)?.[1];
  if(!layout)return false;
  const [width,height]=layouts[layout];
  response.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
  response.write('<!doctype html><meta charset="utf-8"><body style="margin:0"><iframe width="'+width+'" height="'+height+'" data-layout="'+layout+'" src="/'+layout+'.html"></iframe><pre id="result"></pre><script>('+verifyPage.toString()+')().then(v=>"PASS "+v,e=>"FAIL "+e.message).then(text=>{document.querySelector("#result").textContent=text;fetch("/check/done")})</script>');
  finish=()=>{finish=undefined;response.end('</body>');};
  return true;
}

export async function checkBrowser(base){
  if(!browser)throw Error('未运行无头浏览器。请用 npm run browser:install 安装 Chromium，或设置 CHROME_BIN。');
  console.log('无头浏览器 · '+basename(browser));
  for(const [layout,[width,height]] of Object.entries(layouts)){
    const profile=await mkdtemp(join(tmpdir(),'living-japan-review-'));
    try{
      const args=['--headless','--disable-gpu','--disable-dev-shm-usage','--no-first-run','--disable-extensions','--disable-background-networking',
        '--user-data-dir='+profile,'--window-size='+width+','+height,'--dump-dom',base+'check/'+layout];
      if(process.platform==='linux' && process.getuid()===0)args.unshift('--no-sandbox');
      const {stdout}=await promisify(execFile)(browser,args,{timeout:80000,maxBuffer:4*1024*1024,windowsHide:true});
      const result=stdout.match(/<pre id="result">([^<]+)<\/pre>/)?.[1];
      assert.ok(result?.startsWith('PASS '),layout+' · '+(result||'浏览器未完成测试'));
      console.log(result);
    }finally{
      finish?.();
      await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});
    }
  }
}

// Real extension and real preview. No replacement controller or host account.
async function verifyPage() {
  const frame=document.querySelector('iframe');
  const requested=frame.dataset.layout;
  const require=(value,message)=>{if(!value)throw Error(message);return value;};
  async function until(read,message) {
    const end=Date.now()+30000;
    while(Date.now()<end){
      const value=read();
      if(value)return value;
      const status=frame.contentDocument?.getElementById('previewStatus')?.innerText;
      if(status?.startsWith('启动失败'))throw Error(status);
      await new Promise(resolve=>setTimeout(resolve,70));
    }
    throw Error(message);
  }
  const win=frame.contentWindow, outer=()=>frame.contentDocument;
  const simulate=await until(()=>{
    outer().querySelector('[data-workflow-role-exit]')?.click();
    return outer().querySelector('#simulate:enabled');
  },'没有载入东京样本');
  const data=await win.LivingJapanPreview.checkData();
  require(data.places===19805 && data.activePacks.length===2,'地区包数量或地点不符');
  const work=await until(()=>{
    outer().querySelector('[data-workflow-role-exit]')?.click();
    const shell=outer().getElementById('living-japan-shell');
    const active=shell?.querySelector('iframe:not([hidden])');
    if(shell?.dataset.layout===requested && active?.offsetWidth && active.contentWindow.LivingJapanView && !active.contentDocument.querySelector('#ljLoading')?.offsetWidth)return active;
  },'工作区没有打开 '+requested);
  const doc=work.contentDocument;
  const visible=selector=>[...doc.querySelectorAll(selector)].find(el=>el.offsetWidth && el.offsetHeight);
  const button=async selector=>(await until(()=>visible(selector),'找不到 '+selector)).click();
  await button('[data-go="package"]');
  await button('.lj-mat-filter');
  await until(()=>visible('.lj-term-filter-menu:popover-open'),'筛选菜单没有打开');
  const menu=visible('.lj-term-filter-menu');
  require(menu.getBoundingClientRect().right<=work.contentWindow.innerWidth+1,'筛选框超出窗口');
  require(menu.querySelectorAll('[data-term-filter]').length===5,'当前目录缺少筛选项');
  menu.querySelector('[data-term-filter="closed"]').click();
  await until(()=>visible('.lj-mat-filter')?.textContent==='已关闭','切换正文状态失败');
  await button('.lj-mat-filter');
  await button('[data-term-filter=""]');
  await until(()=>visible('.lj-mat-filter')?.textContent==='全部','无法退出筛选');
  const modified=menu.querySelector('input[type="checkbox"]');
  require(modified && !modified.closest('label').offsetWidth,'只看更改仍占顶栏');
  await button('.lj-mat-filter');
  await until(()=>visible('.lj-term-filter-menu:popover-open'),'只看更改不在菜单中');
  modified.click();
  await until(()=>visible('.lj-mat-filter')?.textContent==='只看更改' && visible('.lj-modified-empty'),'应只显示当前页面的修改稿');
  await button('.lj-mat-filter');
  await button('[data-term-filter=""]');
  await until(()=>visible('.lj-mat-filter')?.textContent==='全部' && !modified.checked,'只看更改无法清除');
  simulate.click();
  await until(()=>!simulate.disabled,'模拟聊天没有完成');
  const bridge=await win.LivingJapanReady;
  const record=bridge.session.runtime.getLastActualInjection();
  require(record?.kind==='actual' && record.status==='expanded' && !record.error && record.prompt?.includes('新宿御苑'),'背景未展开到新宿御苑');
  const summary=outer().getElementById('previewStatus').textContent;
  const counts=summary.match(/已展开 (\d+) 项 · 被关闭 (\d+) 项 · 没写正文 (\d+) 项/);
  require(counts && Number(counts[1])>0,'没有显示实际诊断统计 '+summary);
  await button('[data-go="diagnostic"]');
  await button('[data-lj-diag-record="actual"]');
  await until(()=>visible('[data-lj-diag-record="actual"][aria-pressed="true"]') && doc.body.innerText.includes('新宿御苑'),'上轮记录与实际地点不符');
  const expected=counts.slice(1).map(Number);
  expected.push(expected.reduce((sum,n)=>sum+n,0));
  for(const [i,key] of ['injected','closed','empty','all'].entries()){
    const elem=await until(()=>visible('[data-lj-diag-filter="'+key+'"]'),'未显示诊断统计 '+key);
    require(Number(elem.textContent.match(/\d+/)?.[0])===expected[i],key+' 统计不符 '+elem.textContent+' / '+expected[i]);
  }
  const lib=bridge.engine.data.materialLibrary;
  const countsByLayer={TN:0,EV:0,IN:0,EX:0};
  for(const item of Object.values(lib.fragments)) {
    const layer=lib.categories[item.categoryId]?.layer;
    if(layer in countsByLayer)countsByLayer[layer]++;
  }
  require(Object.values(countsByLayer).every(count=>count>0),'四类样本有遗漏');
  return requested+' · '+data.places+' · 新宿御苑 · '+summary+' · 四类资料已载入';
}
