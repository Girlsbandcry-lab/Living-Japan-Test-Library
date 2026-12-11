import assert from 'node:assert/strict';
import test from 'node:test';
import {createProjectViews, newProjectView, stagingWarning} from '../ui/workbench-project-session.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

test('按工程对象统计在用与后台待审，工程改名不重计，删除后即移出',()=>{
  const first={},second={},replacement={};
  const state={...newProjectView(),projects:new Map([['A',{draft:first}],['B',{draft:second}]])};
  const {enterProjectView,pendingCount}=createProjectViews(state);
  enterProjectView(first);state.stagingItems=[{},{}];enterProjectView(second);state.stagingItems=[{}];
  assert.equal(pendingCount(),3);assert.equal(pendingCount(first),2);
  state.projects.set('A',{draft:replacement}); assert.equal(pendingCount(),1);
  enterProjectView(replacement);assert.equal(pendingCount(replacement),0);
  state.projects.delete('B');assert.equal(pendingCount(),0);assert.equal(stagingWarning(0),'');
});

test('制作台在关闭时显示所有工程未导入数，删除时只显示该工程，取消与复开保留草稿',systemBrowser,async t=>{
  assert.deepEqual(await runLayoutCheck(t,['desktop'],'',async()=>{
    const child=document.createElement('iframe');document.body.append(child);
    const open=await new Promise((resolve,reject)=>{
      child.contentWindow.ready=resolve;child.contentWindow.failed=reject;
      const script=child.contentDocument.createElement('script');
      script.textContent="import('/ui/workbench.js').then(m=>window.ready(m.openAuthorWorkbench),window.failed)";
      child.contentDocument.body.append(script);
    });
    const api=await open({bridge:{board:{id:'japan'},baseUrl:location.origin+'/',context:{},fetcher:async()=>({ok:true,json:async()=>({world_names:[],entries:{}})})}});
    const button=a=>api.shell.querySelector('[data-wb-act="'+a+'"]'),modal=()=>document.querySelector('dialog[open][data-lj-workbench-dialog=prompt]');
    const check=(v,m)=>{if(!v)throw Error(m)},answer=id=>modal().querySelector('[data-wb-modal-choice="'+id+'"]').click();
    try{
      api.state.stagingItems=[{},{}];
      const draft=structuredClone(api.state.projects.get(api.state.activeKey).draft);
      button('new-project').click();
      await new Promise(done=>setTimeout(done,20));api.state.stagingItems=[{}];
      const closed=api.close();check(modal()?.textContent.includes('待审草稿台尚有 3 条未导入内容'),'关闭总数');answer('cancel');check(!await closed,'取消关闭');
      button('delete-project').click();check(modal()?.textContent.includes('待审草稿台尚有 1 条未导入内容'),'删除本工程');answer('cancel');
      const originalClick=HTMLInputElement.prototype.click;
      try{
        HTMLInputElement.prototype.click=function(){
          if(this.type!=='file')return originalClick.call(this);
          const data=new DataTransfer();data.items.add(new File([JSON.stringify(draft)],'original.json',{type:'application/json'}));
          this.files=data.files;this.dispatchEvent(new Event('change'));
        };
        button('import-work-file').click();
        for(let i=0;!modal()&&i<50;i++)await new Promise(done=>setTimeout(done,10));
        check(modal()?.textContent.includes('待审草稿台尚有 2 条未导入内容'),'覆盖后台工程的专属条数');answer('cancel');
      }finally{HTMLInputElement.prototype.click=originalClick}
      api.state.dirty=false;const accepted=api.close();answer('close');check(await accepted,'实际关闭');api.show();
      check(api.state.stagingItems.length===1,'复开保持待审');
      api.state.dirty=true;const dirty=api.close();check(modal()?.textContent.includes('待审草稿台尚有 3 条未导入内容'),'保存关闭提示');answer('cancel');await dirty;
    }finally{api.destroy();child.remove()}
  }, {}, {waitForFrames:true}),['ok']);
});

