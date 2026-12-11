import assert from 'node:assert/strict';
import test from 'node:test';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';
import {createWorkbenchProjects} from '../ui/workbench-projects.js';

test('保存还在进行时再次保存，第二次提交最新修改，迟到的旧版本不能成为最终稿', async () => {
  let release, entered;
  const firstWrite = new Promise(resolve => { entered = resolve; });
  const hold = new Promise(resolve => { release = resolve; });
  const files = new Map(), writes = [];
  const workshop = {
    load:async()=>[], list:()=>[...files.keys()].map(key=>({key})),
    create:async({authorId,workId})=>files.set(JSON.stringify([authorId,workId]),{}),
    update:async(key,mutate)=>{
      if (!writes.length) { entered(); await hold; }
      mutate(files.get(key)); writes.push(files.get(key).workbenchCopilot.worldNotes);
    },
  };
  const state = {projects:new Map()};
  const projects = createWorkbenchProjects({state, boardMapId:'japan', hostWin:{}, bridge:{workshop,
    fetcher:async()=>({ok:true,json:async()=>({entries:{}})})}, notify(){}, syncSaveBeacon(){}, renderChrome(){}});
  await projects.loadInitialProjects();
  state.worldNotes='第一版'; projects.currentRecord().editRevision=1;
  const first = projects.saveCurrentProject();
  await firstWrite;
  state.worldNotes='第二版'; projects.currentRecord().editRevision++;
  const second = projects.saveCurrentProject();
  release();
  assert.deepEqual(await Promise.all([first,second]),[true,true]);
  assert.deepEqual(writes,['第一版','第二版']);
});

test('问卷输入后刷新世界书、切页、换工程或重建窗口均保留原字，未发送的对话和半填清单独立恢复', systemBrowser, async t => {
  const results = await runLayoutCheck(t, ['desktop'], '', async () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const open = await new Promise((resolve, reject) => {
      frame.contentWindow.start = resolve;
      frame.contentWindow.fail = reject;
      const script = frame.contentDocument.createElement('script');
      script.textContent = "import('/ui/workbench.js').then(module=>window.start(module.openAuthorWorkbench),window.fail)";
      frame.contentDocument.body.append(script);
    });
    const book = '工程选择测试';
    const bridge = {board:{id:'japan'}, baseUrl:location.origin+'/',
      context:{characterId:0,characters:[{data:{extensions:{world:book}}}]},
      fetcher:async (url, options) => ({ok:true, json:async () => String(url).endsWith('/list') ? [book] : {
        entries: options?.body && JSON.parse(options.body).name === book
          ? {1:{uid:1,comment:'地点设定',constant:false,content:'样例设定正文'}} : {},
      }})};
    let api = await open({bridge});
    const find = selector => api.shell.querySelector(selector);
    const text = (key, value) => {
      const input = find('[data-ai-inp="'+key+'"]');
      input.value = value;
      input.dispatchEvent(new Event('input',{bubbles:true}));
    };
    const tick = () => new Promise(resolve => setTimeout(resolve,10));
    const check = (condition, message) => { if (!condition) throw Error(message); };
    try {
      const a = api.state.activeKey;
      text('title', '  北门的雨  ');
      text('authorId','writer'); text('workId','rain-stage'); text('surveyCustom','  问卷补充  ');
      text('worldNotes','边界在桥北。'); text('stageProseText','  舞台先写光影。  ');
      const theme = find('input.wb-q-theme:not(:checked)').value;
      find('input.wb-q-theme:not(:checked)').click();
      find('input[name="wbSurveyPackKind"][value="auto"]').click();
      find('[data-wbp-check]').click();
      find('[data-ai-act="refresh-worldbooks"]').click(); await tick();
      find('[data-wb-tab="map"]').click(); find('[data-wb-tab="ai"]').click();
      check(find('[data-ai-inp="title"]').value === '  北门的雨  ', '刷新后作品标题丢字');
      check(find('.wb-q-theme[value="'+theme+'"]').checked && find('[name="wbSurveyPackKind"]:checked').value === 'auto','主题或作品类型重置');
      find('[data-wb-act="new-project"]').click(); await tick();
      const b = api.state.activeKey;
      text('title','另一工程');
      const select = find('[data-wb-el="projectSelect"]'); select.value = a;
      select.dispatchEvent(new Event('change',{bubbles:true})); await tick();
      api.destroy(); api = await open({bridge});
      check(api.state.activeKey === a && api.state.projects.get(b).draft.title === '另一工程','重开串工程');
      check(find('[data-wbp-check]').checked,'重开丢失勾选书目');
      for (const [key,expected] of Object.entries({title:'  北门的雨  ',authorId:'writer',workId:'rain-stage',
        surveyCustom:'  问卷补充  ',worldNotes:'边界在桥北。',stageProseText:'  舞台先写光影。  '})) {
        check(find('[data-ai-inp="'+key+'"]').value === expected,'重开重置 '+key);
      }
      find('[data-ai-act="skip-survey"]').click(); await tick();
      text('chatPromptInput','  这句话还在打字  ');
      find('[data-ai-act="add-checklist-row"]').click();
      const name = find('[data-chk-field="name"]');
      name.value=''; name.dispatchEvent(new Event('input',{bubbles:true}));
      const brief = find('[data-chk-field="brief"]');
      brief.value='  未填写标题的清单草稿  '; brief.dispatchEvent(new Event('input',{bubbles:true}));
      api.state.aiChatHistory.push({role:'assistant',text:'已有讨论'});
      const closing = api.close();
      const modal = document.querySelector('dialog[data-lj-workbench-dialog][open]');
      if (modal) [...modal.querySelectorAll('button')].find(button=>button.textContent==='暂存并关闭')?.click();
      await closing;
      api.destroy(); api = await open({bridge});
      check(find('[data-ai-inp="chatPromptInput"]').value === '  这句话还在打字  ','未发送输入丢失');
      check(api.state.aiChatHistory.at(-1)?.text === '已有讨论','讨论记录丢失');
      check(find('[data-chk-field="name"]').value === '' && find('[data-chk-field="brief"]').value === '  未填写标题的清单草稿  ','半填写清单被过滤或裁剪');
    } finally { api.destroy(); frame.remove(); }
  }, {}, {waitForFrames:true});
  assert.deepEqual(results,['ok']);
});
