import assert from 'node:assert/strict';
import test from 'node:test';
import {runStatelessChecklistQueue} from '../src/workbench-copilot.js';
import {captureWorkbenchRequest} from '../src/workbench-request.js';
import {workbenchBatchTimeout,workbenchBatchSize} from '../src/workbench-batches.js';
import {runLayoutCheck,systemBrowser} from './helpers/browser-layouts.mjs';

const row = (id,name,options={}) => ({id,name,kind:'PLACE',done:false,...options});
const block = (id,name,kind='PLACE') => ['=== ITEM: '+kind+' ===',id&&'TASK_ID: '+id,
  'NAME: '+name,'=== BODY ===','测试用稿','=== END ==='].filter(Boolean).join('\n');

test('百处目录预算保留末尾被圈定的子点、祖先与作者刚提及的地点',()=>{
  const places=Array.from({length:135},(_,i)=>({id:'p'+i,name:'路段'+i}));
  places[130].parentId='p129';places[131].parentId='p130';
  const result=captureWorkbenchRequest('batch',{checklist:[row('qq','岸口',{targetRef:'p131',brief:'经过路段132看桥面'})]},
    {title:'工程',mapId:'japan',places});
  const lines=result.input.spatialTitles;
  assert.equal(lines.length,100);
  for(const id of [129,130,131,132])assert.ok(lines.some(line=>line.includes('[p'+id+']')));
  assert.ok(!lines.some(line=>line.includes('[p133]')));
});

test('自定批量超过三条，错号、错序、同名无号及重复块逐个对账；定向切片继承所属地点',async()=>{
  const checklist = [row('q1','桥东'),row('q2','桥西'),row('q3','同名'),row('q4','同名'),
    row('q5','岸边'),row('q6','晚间切片',{kind:'SLICE',targetRef:'@work:a/b/p0001'})];
  const received = [];
  const result = await runStatelessChecklistQueue({checklist,batchSize:8,sendBatch:async ({messages,batchRows})=>{
    received.push(batchRows.length);
    for (const target of checklist) assert.ok(messages.some(m=>m.content.includes('TASK_ID: '+target.id)));
    return {content:[block('q2','桥西'),block('q2','桥西'),block('q1','桥西'),block(null,'同名'),block(null,'岸边'),
      block('q6','落日前','SLICE'),block('q6','夜雨后','SLICE'),block('wrong','桥东')].join('\n')};
  }});
  assert.deepEqual(received,[6]);
  assert.deepEqual(checklist.map(r=>r.done),[false,true,false,false,true,true]);
  assert.deepEqual(result.itemsGenerated.map(item=>item.name),['桥西','岸边','落日前','夜雨后']);
  assert.ok(result.itemsGenerated.slice(-2).every(item=>item.targetRef===checklist[5].targetRef));
  assert.ok(result.warnings.length>0);
  assert.ok(workbenchBatchTimeout(1,120)<workbenchBatchTimeout(8,120));
  assert.equal(workbenchBatchSize(10),10);assert.equal(workbenchBatchSize(999999),64);
});

test('流中断后已闭合任务仍可审阅，下一轮只发送缺失的目标',async()=>{
  const checklist = [row('a','河口'),row('b','旧街'),row('c','井边')];
  let kept;
  await assert.rejects(runStatelessChecklistQueue({checklist,batchSize:5,onBatchDone:({items})=>{kept=items;},
    sendBatch:async({onStream})=>{onStream(block('c','井边')+'\n=== ITEM: PLACE ===\nTASK_ID: b\nNAME: 旧街');throw Error('连接中断');},
  }),/连接中断/);
  assert.deepEqual(kept.map(item=>item.taskId),['c']);
  await runStatelessChecklistQueue({checklist,sendBatch:async({batchRows})=>{
    assert.deepEqual(batchRows.map(r=>r.id),['a','b']);
    return {content:batchRows.map(r=>block(r.id,r.name)).join('\n')};
  }});
  assert.ok(checklist.every(r=>r.done));
});

test('参谋对话先提炼再审阅，分别写到本工程设定或选定书目，下一批采用作者改稿',systemBrowser,async t=>{
  assert.deepEqual(await runLayoutCheck(t,['desktop'],'',async()=>{
    const frame=document.createElement('iframe');document.body.append(frame);
    const open=await new Promise((resolve,reject)=>{
      frame.contentWindow.ready=resolve;frame.contentWindow.fail=reject;
      const script=frame.contentDocument.createElement('script');
      script.textContent="import('/ui/workbench.js').then(m=>window.ready(m.openAuthorWorkbench),window.fail)";
      frame.contentDocument.body.append(script);
    });
    const packets=[],books=new Map();
    const bridge={board:{id:'japan'},baseUrl:location.origin+'/',context:{},
      store:{read:()=>({livingJapanSettings:{subApiPresets:[{id:'demo',name:'本地测试'}],subApiBindings:{authorWorkbench:'custom:demo'}}})},
      fetcher:async (url,options)=>{
        const payload=JSON.parse(options?.body || '{}');
        if (url.endsWith('/edit')) books.set(payload.name,structuredClone(payload.data));
        return {ok:true,json:async()=>url.endsWith('/list')?[...books.keys()]:structuredClone(books.get(payload.name)||{entries:{}})};
      },
      copilotSendRequest:async req=>{
        const text=req.messages.map(m=>m.content).join('\n');packets.push(text);
        if (text.includes('TASK_ID: place1')) return {content:[5,2,1,3,2].map(i=>
          '=== ITEM: PLACE ===\nTASK_ID: place'+i+'\nNAME: 湖边'+i+'\n=== BODY ===\n测试样稿\n=== END ===').join('\n')};
        return {content:'TITLE: 岛上约定\n=== BODY ===\n参谋的未审草案\n=== END ==='};
      }};
    const api=await open({bridge}),find=selector=>api.shell.querySelector(selector);
    const click=act=>find('[data-ai-act="'+act+'"]').click();
    const wait=async predicate=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,10));}throw Error('界面操作未完成');};
    const edit=(key,value)=>{const el=find('[data-ai-inp="'+key+'"]');el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));};
    try {
      click('skip-survey');await wait(()=>find('[data-ai-act="draft-summary-card"]'));
      api.state.aiChatHistory.push({role:'user',text:'岛上采用十三个月，冬至归港。'});
      click('draft-summary-card');await wait(()=>find('[data-ai-inp="summaryBody"]'));
      const review=find('dialog[open][aria-label="审阅阶段设定"]');
      if(!review)throw Error('审阅框未打开');
      const bounds=review.getBoundingClientRect();
      if(bounds.left<0 || bounds.right>innerWidth+1 || review.scrollWidth>review.clientWidth+1)throw Error('审阅框超出窗口');
      if(books.size || api.state.worldNotes)throw Error('未经审阅便写回');
      edit('summaryBody','作者定稿：第十三月归港。');click('use-summary-as-setting');
      click('draft-summary-card');await wait(()=>find('[data-ai-inp="summaryBody"]'));
      edit('summaryBook','本工程书');edit('summaryBody','作者定稿：港务归岛议事厅。');click('commit-approved-summary');
      await wait(()=>api.state.workshopSummaryEntries.some(e=>e.content.includes('港务归岛议事厅')));
      if(api.state.aiChatHistory[0].role!=='user'||books.size!==1)throw Error('确认写回丢对话或写错书');
      for(let i=1;i<=6;i++)api.state.checklist.push({id:'place'+i,name:'湖边'+i,kind:'PLACE',parent:'',brief:'',done:false});
      api.show();
      const size=find('[data-ai-sel="batchSizeSelect"]');size.value='5';size.dispatchEvent(new Event('change',{bubbles:true}));
      click('run-next-checklist-batch');await wait(()=>api.state.checklist[0].done);
      const sent=packets.at(-1);
      if(!sent.includes('第十三月归港') || !sent.includes('港务归岛议事厅') || sent.includes('参谋的未审草案'))throw Error('后续批次没有使用两份作者定稿');
      if(!sent.includes('TASK_ID: place5') || sent.includes('TASK_ID: place6') || api.state.checklist.map(r=>+r.done).join('')!=='111010'
        || api.state.stagingItems.length!==4)throw Error('实际五项回包发生错位或重复入列');
    } finally {api.destroy();frame.remove();}
  },{}, {waitForFrames:true}),['ok']);
});
