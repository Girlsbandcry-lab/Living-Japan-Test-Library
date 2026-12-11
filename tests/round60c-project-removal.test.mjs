import test from 'node:test';
import assert from 'node:assert/strict';
import {createSillyTavernTransport} from '../src/storage.js';
import {createMapContentLibrary} from '../src/map-content-library.js';
import {createAuthorWorkshop} from '../src/author-workshop.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

function disk() {
  const files=new Map(), deleted=[], errors={};
  async function fetcher(path,opts) {
    if(opts.method==='GET') {
      const name=String(path).slice('/user/files/'.length);
      return files.has(name) ? Response.json(files.get(name)) : new Response(null,{status:404});
    }
    const body=JSON.parse(opts.body);
    if(path==='/api/files/upload'){
      const value=JSON.parse(Buffer.from(body.data,'base64').toString());
      if(errors.finish && value.format==='living-japan-author-drafts' && !value.removingDraftKey){
        errors.finish=false;return new Response(null,{status:500});
      }
      files.set(body.name,value);
      return Response.json({path:'user/files/'+body.name});
    }
    assert.equal(path,'/api/files/delete');
    assert.match(body.path,/^user\/files\/living-japan-author-draft-[a-f0-9]{64}\.json$/);
    if(errors.remove){errors.remove=false;return new Response(null,{status:500});}
    const name=body.path.slice('user/files/'.length);
    deleted.push(name);
    return new Response(null,{status:files.delete(name)?200:404});
  }
  const transportFor=filename=>createSillyTavernTransport({filename,fetcher});
  const library=createMapContentLibrary({transportFor,knownBoards:['japan']});
  const previews=[];
  const open=()=>createAuthorWorkshop({transportFor,library,mapId:'japan',store:{read:()=>({})},
    onPreview:async rows=>{if(errors.preview){errors.preview=false;throw Error('地图刷新失败')}previews.push(rows.map(row=>row.workId));}});
  return {open,files,deleted,errors,previews};
}
const create=(workshop,id)=>workshop.create({authorId:'writer',workId:id,title:id,version:1});

test('制作台移除只删除该作品的持久草稿和对应预览，重新载入和同名新建均不复活旧稿',async()=>{
  const env=disk(),workshop=env.open();
  const personal={memories:['个人原稿']}, published={installed:'v1'};
  env.files.set('living-japan-user-data.json',personal);
  env.files.set('published-work.zip',published);
  const a=await create(workshop,'a'),b=await create(workshop,'b');
  await workshop.update(a.key,file=>{file.workbenchCopilot={worldNotes:'作品A未导出的修改'};});
  await workshop.setTarget(a.key);
  await workshop.setPreview(a.key,true);await workshop.setPreview(b.key,true);
  await workshop.removeProject(a.key);
  assert.equal(env.deleted.length,1);
  assert.equal(workshop.getTarget().type,'personal');
  assert.deepEqual(env.previews.at(-1),['b']);
  assert.deepEqual(workshop.list().map(row=>row.key),[b.key]);
  assert.equal(env.files.get('living-japan-user-data.json'),personal);
  assert.equal(env.files.get('published-work.zip'),published);
  const next=env.open();await next.load();
  assert.deepEqual((await next.getPreviews()).map(row=>row.workId),['b']);
  await create(next,'a');
  assert.equal((await next.read(a.key)).workbenchCopilot,undefined);
});

test('文件移除失败后原稿可重试；文件已删但清单写入中断，重启补完同一笔操作',async()=>{
  const env=disk(),workshop=env.open();
  const a=await create(workshop,'a'),b=await create(workshop,'b');
  env.errors.remove=true;
  await assert.rejects(workshop.removeProject(a.key),/移除/);
  assert.equal((await workshop.read(a.key)).title,'a');
  assert.equal(workshop.list().length,2);
  env.errors.finish=true;
  await assert.rejects(workshop.removeProject(a.key),/写入/);
  const openAgain=env.open();await openAgain.load();
  assert.deepEqual(openAgain.list().map(row=>row.key),[b.key]);
  assert.equal((await openAgain.read(b.key)).title,'b');
  await openAgain.removeProject(a.key);
  assert.equal(env.files.get('living-japan-author-drafts-japan.json').removingDraftKey,undefined);
});

test('已删草稿的预览刷新暂时失败，重投只加载保留下来的项目',async()=>{
  const env=disk(),workshop=env.open(),a=await create(workshop,'a'),b=await create(workshop,'b');
  await workshop.setPreview(a.key,true);await workshop.setPreview(b.key,true);
  env.errors.preview=true;
  await workshop.removeProject(a.key);
  assert.equal(workshop.list().length,1);
  assert.match(workshop.getPreviewError().message,/刷新失败/);
  assert.equal(await workshop.restorePreviews(),true);
  assert.deepEqual(env.previews.at(-1),['b']);
  assert.equal(workshop.getPreviewError(),null);
});

test('完整制作台三个宽度与日夜：保存与打包直接可点；取消、停止在途、预览、最后删除、新问卷与重开',systemBrowser,async t=>{
  const layouts=['desktop','portrait','mobile'];
  const imports=`import {createAuthorWorkshop} from '/src/author-workshop.js';
    import {createMapContentLibrary} from '/src/map-content-library.js';`;
  const result=await runLayoutCheck(t,layouts,imports,async()=>{
    const layout=new URL(location.href).searchParams.get('layout');
    const width={desktop:1366,portrait:620,mobile:390}[layout];
    frameElement.width=width;frameElement.height=800;
    document.querySelector('#ljLoading')?.remove();
    const ok=(value,message)=>{if(!value)throw Error(width+' '+message)};
    const tick=()=>new Promise(done=>setTimeout(done,0));
    const until=async(fn,msg)=>{for(let i=0;i<120;i++){if(fn())return;await tick()}ok(false,msg)};
    const child=document.createElement('iframe');document.body.append(child);
    const open=await new Promise((done,reject)=>{
      child.contentWindow.modulesReady=done;child.contentWindow.moduleFailed=reject;
      const script=child.contentDocument.createElement('script');
      script.textContent="import('/ui/workbench.js').then(m=>window.modulesReady(m.openAuthorWorkbench),window.moduleFailed)";
      child.contentDocument.body.append(script);
    });
    const files=new Map();
    let holdDraftWrite,releaseSave;
    const transportFor=name=>({read:async()=>structuredClone(files.get(name) || null),
      write:async value=>{
        if(holdDraftWrite && name.startsWith('living-japan-author-draft-')){
          holdDraftWrite=false;
          await new Promise(done=>{releaseSave=done});
        }
        files.set(name,structuredClone(value));
      },remove:async()=>files.delete(name)});
    const library=createMapContentLibrary({transportFor,knownBoards:['japan']});
    const store={read:()=>({livingJapanSettings:{subApiPresets:[{id:'demo',url:'https://mock.invalid/v1',model:'local'}],
      subApiBindings:{authorWorkbench:'custom:demo'}}})};
    let previews=[];
    const workshop=createAuthorWorkshop({transportFor,library,store,mapId:'japan',onPreview:async rows=>{previews=rows;}});
    const a=await workshop.create({authorId:'author',workId:'stage-01',title:'工程甲',version:1});
    const b=await workshop.create({authorId:'author',workId:'stage-02',title:'工程乙',version:1});
    const c=await workshop.create({authorId:'author',workId:'stage-03',title:'工程丙',version:1});
    await workshop.setPreview(a.key,true);
    await workshop.setPreview(c.key,true);
    let done,receivedSignal;
    const accountStorage={getItem:key=>key==='livingJapan.workbench.deviceScope' ? 'project-removal-'+layout : null};
    const bridge={board:{id:'japan'},baseUrl:location.origin+'/',store,workshop,context:{accountStorage},
      fetcher:async()=>({ok:true,json:async()=>({world_names:[],entries:{}})}),
      activateDraftPreviews:async values=>{previews=values},clearDraftPreviews:async()=>{previews=[]},
      copilotSendRequest:async req=>{receivedSignal=req.signal;return new Promise(ok=>{done=ok})}};
    const styleReady=new Promise((resolve,reject)=>{
      const listeners=new AbortController();
      function settled(event){
        if(!event.target.matches?.('link[data-lj-workbench-css]'))return;
        listeners.abort();
        if(event.type==='load')resolve();
        else reject(Error('制作台样式表加载失败'));
      }
      for(const type of ['load','error'])document.addEventListener(type,settled,{capture:true,signal:listeners.signal});
    });
    let [api]=await Promise.all([open({bridge}),styleReady]);
    const button=name=>api.shell.querySelector('[data-wb-act="'+name+'"]');
    const choice=name=>document.querySelector('dialog[open] [data-wb-modal-choice="'+name+'"]');
    const confirm=async()=>{button('delete-project').click();await until(()=>choice('delete'),'缺删除二次确认');choice('delete').click();};
    try {
      for(const theme of ['day','night']){
        if(api.state.theme!==theme)button('toggle-theme').click();
        const controls=[...api.shell.querySelectorAll('.wb-topbar button,.wb-topbar select,.wb-topbar label')];
        for(const node of controls){
          const r=node.getBoundingClientRect(),title=node.dataset.wbAct || node.textContent;
          ok(r.width>=20 && r.height>=24 && r.left>=0 && r.right<=window.innerWidth+1,'控件越界 '+title);
          ok(parseFloat(getComputedStyle(node).fontSize)>=13,'字号 '+title);
          for(const x of [r.left+3,r.x+r.width/2,r.right-3]){
            const hit=document.elementFromPoint(x,r.y+r.height/2);ok(node.contains(hit),'被遮住 '+[title,hit?.outerHTML.slice(0,80),Math.round(x),Math.round(r.y+r.height/2),document.documentElement.clientHeight]);
          }
        }
        ok(button('save-project').scrollWidth<=button('save-project').clientWidth+1,'保存文案被截断');
        ok(button('open-export').scrollWidth<=button('open-export').clientWidth+1,'打包文案被截断');
        button('open-export').click();ok(api.exportDialog.open,'打包窗口');
        api.exportDialog.querySelector('[data-wb-export="close"]').click();
        button('save-project').click();await tick();
      }
      button('delete-project').click();
      const modal=document.querySelector('dialog[open]');
      ok(modal.textContent.includes('工程甲') && modal.textContent.includes('.zip') && modal.textContent.includes('日常个人存档'),'确认范围');
      choice('cancel').click();await tick();ok(workshop.list().length===3,'取消保留');
      for (const boundary of ['close','destroy']) {
        button('delete-project').click();
        const oldButton=choice('delete'),oldDialog=oldButton.closest('dialog');
        if (boundary==='close') await api.close({force:true});
        else api.destroy();
        ok(!oldDialog.isConnected && !oldDialog.open,boundary+' 后确认弹窗仍在宿主页');
        oldButton.click();await tick();
        ok(workshop.list().length===3,boundary+' 后旧确认按钮仍然删除了工程');
        if (boundary==='close') api.show();
        else api=await open({bridge});
        ok(api.state.activeKey===a.key && !choice('delete'),'重开没有回到原工程');
      }
      api.state.aiSubMode='workspace';api.show();
      api.shell.querySelector('[data-ai-inp="chatPromptInput"]').value='验证删除时的在途请求';
      api.shell.querySelector('[data-ai-act="send-chat-turn"]').click();
      await until(()=>done,'未启动测试请求');
      await confirm();await until(()=>!api.shell.inert && api.state.activeKey===b.key,'未切换乙');
      ok(receivedSignal.aborted,'已删工程请求还在运行');done('已删工程的迟到答复');await tick();
      ok(!api.state.aiChatHistory.some(row=>row.text.includes('迟到答复')),'迟到结果串入其它工程');
      ok(previews.every(row=>row.workId!=='stage-01'),'删除后仍在预览');
      ok(previews.some(row=>row.workId==='stage-03'),'误清了仍在预览的另一份工程');
      button('new-project').click();await tick();
      ok(api.state.activeKey!==c.key && api.state.projects.get(c.key).draft.title==='工程丙','新问卷覆盖未删除的工程');
      await confirm();await until(()=>!api.shell.inert && api.state.activeKey===b.key,'未移除临时新问卷');
      await confirm();await until(()=>!api.shell.inert && api.state.activeKey===c.key,'未切换丙');
      await confirm();await until(()=>!api.shell.inert && workshop.list().length===0,'最后一个工程未移除');
      ok(api.state.projects.size===1 && api.state.activeSector==='ai' && api.state.aiSubMode==='survey','最后一个回新问卷');
      api.destroy();api=await open({bridge});
      ok(api.state.projects.size===1 && api.state.aiSubMode==='survey' && workshop.list().length===0,'重新加载草稿复活');
      holdDraftWrite=true;button('save-project').click();await until(()=>releaseSave,'首存未进入写入');
      await confirm();await until(()=>api.shell.inert,'未等待同一工程尚在进行的保存');
      releaseSave();await until(()=>!api.shell.inert,'等待首存后删除未完成');
      ok(workshop.list().length===0 && api.state.aiSubMode==='survey','晚到的首存复活已删工程');
    } finally {api.destroy();child.remove();}
  },{'/fixture/project-browser.json':{}});
  assert.deepEqual(result,layouts.map(()=>'ok'));
});
