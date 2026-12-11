import assert from 'node:assert/strict';
import test from 'node:test';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';
import {surveyFormValues} from '../ui/workbench-survey-view.js';

test('问卷恢复明确留空的标题、题材和包选择',()=>{
  const draft={title:'旧标题',authorId:'demo',workId:'work',packKind:'board-addon'};
  assert.equal(surveyFormValues(draft).themes.size,2);
  const form=surveyFormValues(draft,{title:'',themes:[],kindChoice:'auto'});
  assert.equal(form.title,''); assert.equal(form.authorId,'demo');
  assert.equal(form.themes.size,0); assert.equal(form.kindChoice,'auto');
});

test('作者台问卷和顶栏切换共享预设、原地看全文、分类计时与两条独立请求',systemBrowser,async t=>{
  const imports=`import {createAuthorWorkshop} from '/src/author-workshop.js';
    import {createMapContentLibrary} from '/src/map-content-library.js';`;
  const results=await runLayoutCheck(t,['mobile','desktop'],imports,async()=>{
    const check=(ok,msg)=>{if (!ok) throw Error(msg);};
    async function until(test,msg) {
      for (let i=0;i<180;i++) { if (test()) return; await new Promise(done=>setTimeout(done,10)); }
      throw Error(msg);
    }
    const child=document.createElement('iframe');document.body.append(child);
    const open=await new Promise((done,reject)=>{
      child.contentWindow.ready=done;child.contentWindow.failed=reject;
      const loader=child.contentDocument.createElement('script');
      loader.textContent="import('/ui/workbench.js').then(m=>window.ready(m.openAuthorWorkbench),window.failed)";
      child.contentDocument.body.append(loader);
    });
    const files=new Map();
    const transportFor=key=>({read:async()=>structuredClone(files.get(key) || null),
      write:async value=>files.set(key,structuredClone(value)),remove:async()=>files.delete(key)});
    const empty='default';
    const settings={subApiPresets:[empty,'writer','classifier'].map(id=>({id,name:id,model:id,url:'https://example.invalid/v1'})),
      subApiBindings:{authorWorkbench:'custom:'+empty,worldbookClassifier:'custom:'+empty}};
    const store={read:()=>({livingJapanSettings:settings}),update:async mutate=>mutate({livingJapanSettings:settings})};
    const workshop=createAuthorWorkshop({transportFor,store,mapId:'japan',library:createMapContentLibrary({transportFor,knownBoards:['japan']})});
    const book='匿名测试册', prose='<b>逐字显示</b>\n'+'正文内容'.repeat(600)+'末尾';
    const fetcher=async (url,options)=>({ok:true,json:async()=>String(url).endsWith('worldinfo/list')?[book]:
      String(url).endsWith('worldinfo/get') && JSON.parse(options.body).name===book ? {entries:{
        1:{uid:1,comment:'试验甲',content:prose},2:{uid:2,comment:'试验乙',content:'第二条'}}} : {}});
    let finish; const calls=[];
    const api=await open({bridge:{board:{id:'japan'},store,workshop,fetcher,context:{chatId:'anonymous'},
      copilotSendRequest:async request=>{
        calls.push(request);
        return request.model==='classifier' ? new Promise(done=>{finish=done}) : '已收到匿名测试';
      }}});
    try {
      const get=sel=>api.shell.querySelector(sel);
      const change=(node,value)=>{node.value=value;node.dispatchEvent(new Event('change',{bubbles:true}));};
      const survey='[data-wb-survey-profiles] ', top='.wb-profile-menu ', slot=key=>'[data-wb-profile-slot="'+key+'"]';
      const author=slot('authorWorkbench'), classifier=slot('worldbookClassifier');
      check(get(survey+author)?.value==='custom:'+empty,'问卷未显示当前绑定');
      change(get(survey+author),'custom:writer');
      await until(()=>settings.subApiBindings.authorWorkbench==='custom:writer','参谋未保存');
      get('[data-wb-el="profileControls"] button').click();
      check(get(top+author).value==='custom:writer','顶栏未同步问卷选择');
      change(get(top+classifier),'custom:classifier');
      await until(()=>get(survey+classifier).value==='custom:classifier','分类没有同步到问卷');
      get('.wb-profile-menu').hidePopover();
      change(get('[data-ai-sel="charWorldbookSelect"]'),book);
      await until(()=>get('[data-wbp-act="read"]'),'目录未就绪');
      get('[data-wbp-search]').value='试验甲';
      get('[data-wbp-search]').dispatchEvent(new Event('input',{bubbles:true}));
      get('[data-wbp-act="read"]').click();
      check(get('[data-wbp-preview]').textContent===prose && !get('[data-wbp-preview] b'),'预览截断或解释了标签');
      check(!get('[data-wbp-check]').checked && get('[data-wbp-search]').value==='试验甲','预览改了筛选或勾选');
      get('[data-wbp-act="read"]').click();
      check(!get('[data-wbp-preview]'),'全文无法收起');
      get('[data-wbp-act="classify"]').click();
      await until(()=>finish,'分类未发送');
      await until(()=>/正在分类 · [1-9]/.test(get('[data-wbp-status]')?.textContent),'秒表未更新');
      check(!calls[0].messages.some(m=>m.content.includes('逐字显示')),'分类请求夹带正文');
      finish('B1|环境|1');
      await until(()=>/已分类 1\/2 条 · 1 类 · 用时/.test(get('[data-wbp-status]')?.textContent),'缺少真实覆盖数或分类数');
      get('[data-ai-act="run-ai-survey-eval"]').click();
      await until(()=>calls.length===2,'问卷没有使用独立请求');
      check(calls[1].profileId==='custom:writer','参谋沿用了旧预设或分类预设');
    } finally {api.destroy();}
  },{}, {waitForFrames:true});
  assert.deepEqual(results,['ok','ok']);
});
