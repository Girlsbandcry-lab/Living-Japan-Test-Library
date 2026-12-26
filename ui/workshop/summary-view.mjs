import {btn,esc,when} from './layout.mjs';
import {confirmSummary,readSummary,summaryDraft,summaryMatches,summaryMessages,summaryWindow} from './discussion-summary.mjs';

const range=d=>d.source?(d.start?'上次确认稿和新增 '+(d.keys.length-d.start)+' 轮问答':'前 '+d.keys.length+' 轮问答'):'已确认到第 '+d.keys.length+' 轮';
export function summaryView({project,revise,prepare,modal,close,shown,editor,toast,report}){
  let task,draft,dirty=false;
  async function save(){
    await revise(n=>{n.summaryReview=structuredClone(draft);});
    dirty=false;
  }
  function capture(){
    const input=editor();
    if(!input||input.value===draft.text)return dirty;
    draft.text=input.value;
    if(draft.text.trim())draft.manual=draft.text;
    dirty=true;
    return true;
  }
  function show(){
    const p=project();
    const back=btn('close','返回讨论','ghost');
    if(task){
      modal('discussionSummary','正在总结讨论','<p role="status">'+esc(range(draft))+'，收到后可核对和修改。</p>',
        back+btn('stopSummary','停止','outline'),'narrow');
      return;
    }
    const stale=!summaryMatches(p,draft),{summary,turns,end}=summaryWindow(p);
    const warning=stale?'原讨论已改动，这份草稿不能直接确认。':draft.error;
    const history=(p.discussionSummaries||[]).slice().reverse().map(row=>
      '<details><summary>'+(row===summary?'正在使用':'此前确认')+' · '+when(row.at)+' · 第 '+row.keys.length+' 轮</summary><p class="copy">'+esc(row.text)+'</p></details>').join('');
    const restore=draft.manual&&draft.manual!==draft.text?btn('restoreSummary','找回手改稿','bare mini'):'';
    const retry=stale||!draft.source?turns.length>end?btn('renewSummary','按目前讨论总结','outline'):'':btn('retrySummary','重新总结','outline');
    modal('discussionSummary','核对讨论摘要','<div class="labelLine"><span>'+range(draft)+'</span>'+restore+'</div>'+
      (warning?'<p role="alert">'+esc(warning)+'</p>':'')+
      '<label>每条另起一行<textarea id="summaryText" rows="10" autofocus>'+esc(draft.text)+'</textarea></label>'+
      (history?'<div class="summaryHistory">'+history+'</div>':''),
      back+retry+(stale?'':btn('useSummary','确认使用','primary')),'discussionSummary');
  }
  async function request(next){
    if(task)return;
    const owner=project().id;
    const send=await prepare();
    if(!send||owner!==project()?.id)return;
    draft=next;
    await save();
    const current={owner,controller:new AbortController()};
    task=current;
    show();
    void receive(current,send).catch(report);
  }
  async function receive(current,send){
    const result=structuredClone(draft),signal=current.controller.signal;
    const stamp=(n,id)=>{
      result.receipt=id;
      n.outgoing.at(-1).step={kind:'summary'};
    };
    try{
      const raw=await send({messages:summaryMessages(result),title:'总结讨论 · '+range(result),signal,stamp});
      signal.throwIfAborted();
      result.text=readSummary(raw);
      delete result.error;
    }catch(e){
      result.error=signal.aborted?'本次总结已停止。':e.message;
    }
    if(task!==current||project()?.id!==current.owner)return;
    try{
      await revise(n=>{
        n.summaryReview=result;
        const record=n.outgoing?.find(r=>r.id===result.receipt);
        if(record?.reply)record.status=result.error?'未收到完整摘要':'已收到摘要';
      });
    }finally{
      if(task===current)task=null;
    }
    if(project()?.id!==current.owner)return;
    draft=result;
    if(shown())show();
    else toast(result.error||'讨论摘要已收到，请在讨论区核对。',!!result.error);
  }
  async function open(edit=false){
    const p=project();
    if(task)return show();
    dirty=false;
    if(p.summaryReview){
      draft=structuredClone(p.summaryReview);
      return show();
    }
    const {summary,turns,end}=summaryWindow(p);
    if(summary&&(edit||turns.length===end)){
      draft=summaryDraft(p,true);
      return show();
    }
    return request(summaryDraft(p));
  }
  async function again(renew){
    if(task)return;
    if(capture())await save();
    const next=renew?{...summaryDraft(project()),manual:draft.manual}:structuredClone(draft);
    delete next.receipt;
    return request(next);
  }
  async function confirm(){
    if(task)return;
    capture();
    await revise(n=>{
      confirmSummary(n,draft);
      const record=n.outgoing?.find(r=>r.id===draft.receipt);
      if(record?.status==='已收到摘要')record.status='讨论摘要已确认';
    });
    close();
    toast('已确认，后续讨论沿用这份摘要。');
  }
  return {
    actions:{
      summarize:()=>open(),editSummary:()=>open(true),
      retrySummary:()=>again(false),renewSummary:()=>again(true),
      stopSummary:()=>task?.controller.abort(),
      restoreSummary:()=>{editor().value=draft.manual;editor().focus();},
      useSummary:confirm
    },
    async back(){
      if(!task&&capture())await save();
      close();
    },
    leave(){task?.controller.abort();task=null;draft=null;}
  };
}
