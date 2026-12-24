# 预览、重发、转交和结果状态

[查阅机制](../mechanism.md)　[复审入口](../README.md)

取自本机 v20261224.4 的 `ui/workshop/app.mjs`。以下是供审阅的文字副本，行号按当日安装文件。只包含程序定义，不含运行时的个人设置。

## 第 439 至 439 行

~~~~text
    <label class="leadSearches">山雀每次提问最多查阅 <input type="number" name="leadSearches" step="1" min="0" inputmode="numeric" value="${searchLimit()}" placeholder="${defaultSearches}"> 次<span>0 次直接答复</span></label></form><p class="meta">上限留空恢复默认 ${defaultOutput.toLocaleString('zh-CN')} token。千帆的思考和答复共用上限。</p>`,'<button form="models" class="primary">保存选择</button>','modelSheet');
~~~~

## 第 931 至 962 行

~~~~text
async function preparePreview(role,messages,mode=receivedAs(role),profile=selectedModel(role)){
  if(!profile)return {messages,note:'未选连接，当前显示组装稿。'};
  return host.preview({scope:p.id,role,profile,thinking:thinkingMode(role,profile),messages,stream:mode==='stream',maxTokens:outputBudget(role,profile)});
}
async function showPrepared(node,key,prepare,state){
  node.textContent='正在准备预览…';
  try{
    const {messages,post,note,processed}=await prepare();
    if(!node.isConnected||!dialog.open)return;
    node.innerHTML=(note?'<p class="meta">'+esc(note)+'</p>':'')+messageList(messages,key,post,processed);
    if(state)restorePaper(node,{...state,top:$('.sheetBody').scrollTop});
  }catch(e){if(node.isConnected)node.textContent=e.message;}
}
async function previewLead(project,question,edit=false){
  const owner=p.id,prepared=await leadPreview({env,p:project,current:leadPlace(),question});
  if(p?.id!==owner)return;
  const both=prepared.survey&&question;
  const tabs=both?'<div class="subtabs sheetTabs"><button data-letter="first">首次查阅</button><button data-letter="last">正式答复</button></div>':'';
  modal('leadPreview',(edit?'重答':'问卷与统筹')+' · 发送预览',tabs+
    '<p class="meta" id="leadCaption"></p><div id="leadPrepared"></div>',btn('close',edit?'返回编辑':'回到统筹视角','primary'));
  const select=key=>{
    for(const b of document.querySelectorAll('[data-letter]'))b.setAttribute('aria-pressed',String(b.dataset.letter===key));
    const caption=!question?'还没写问题，先看已备资料':key==='first'?'最多查阅 '+prepared.limit+' 次。后续按需取用资料。':
      both?'查阅结束后补入本次结果，完整参考随本封发送。':'直接答复';
    $('#leadCaption').textContent=[selectedModel('lead'),caption].filter(Boolean).join(' · ');
    const target=document.createElement('div');
    $('#leadPrepared').replaceChildren(target);
    return showPrepared(target,'lead-'+key,()=>preparePreview('lead',key==='first'?prepared.survey:prepared.messages));
  };
  for(const b of document.querySelectorAll('[data-letter]'))b.onclick=()=>select(b.dataset.letter);
  return select(both?'first':'last');
}
~~~~

## 第 1047 至 1208 行

~~~~text
function paintLead(){
  updateReceivingStatus(leadRun);
  const bar=$('#leadStatus'),button=$('[data-do=consult]');
  if(!bar||!button)return;
  const area=$('[data-scroll=notes]');
  const following=area&&area.scrollHeight-area.scrollTop-area.clientHeight<10;
  bar.hidden=!leadRun;
  const text=leadRun?(leadRun.batch||'')+(flowText(leadRun.flow)||leadRun.stage)+' · '+Math.floor((Date.now()-leadRun.since)/1000)+' 秒':'';
  const label=bar.querySelector('span'),receipt=bar.querySelector('button');
  if(label.textContent!==text)label.textContent=text;
  receipt.hidden=!leadRun?.receipt;
  receipt.dataset.key=leadRun?.receipt||'';
  const preview=leadRun?.flow?.kind==='思考'?'查看思考':'查看接收';
  if(receipt.textContent!==preview)receipt.textContent=preview;
  button.classList.toggle('stopTask',!!leadRun);
  button.classList.toggle('primary',!leadRun);
  const action=leadRun?'stop':'ask';
  if(button.dataset.state!==action){
    button.dataset.state=action;
    button.innerHTML=leadRun?icon('pause',15)+' 停止':icon('send',15)+' 问统筹';
  }
  if(following)area.scrollTop=area.scrollHeight;
  const mode=$('.composer .leadMode');if(mode)mode.textContent=receivedAs('lead')==='stream'?'流式':'非流式';
  button.title=leadRun?'停止本次讨论':selectedModel('lead')||'先选择统筹连接';
}
function endLead(task){
  if(leadRun!==task)return;
  clearInterval(task.timer);leadRun=null;paintLead();
}
async function cancelLead(reason='已停止本次讨论'){
  const task=leadRun;if(!task)return;
  task.controller.abort();endLead(task);
  if(p?.id===task.owner)await revise(n=>{
    const q=n.notes.find(t=>t.id===task.qid);if(q)stopQuestion(q,reason);
    log(n,reason);
  });
}
function editQuestion(id){
  if(leadRun)return toast('请先等统筹答完，或停止这次讨论。');
  const {q}=editable(p,id,true);
  if(ui.edit&&ui.edit.id!==id)return toast('还有一条提问在编辑，请先完成或取消。');
  ui.removing='';
  ui.edit={id,text:q.change?.text??q.text};
  render();
  const field=$('[name=rewrite]');
  field?.focus({preventScroll:true});
  field?.scrollIntoView({block:'nearest'});
}
function showVersions(id){
  const html=[...findNote(id).versions].reverse().map(t=>{
    const rows=t.lines||[{status:'question',time:t.time,text:t.question},{status:'lead',text:t.answer,receipt:t.receipt}];
    return '<section class="passage">'+rows.map(row=>{
      const who=row.status==='lead'?'统筹':row.status==='memo'?'手记':'你';
      return '<h3>'+who+(row.time?'　'+when(row.time):'')+'</h3>'+
        dialogue(row.status==='lead'?displayAnswer(row,p.outgoing):row.text);
    }).join('')+'</section>';
  }).join('');
  modal('versions','此前的问答',html,btn('close','返回讨论','outline'));
}
async function askLead(retry=''){
  if(leadRun)return;
  const turn=retry?editable(p,retry,true):null;
  const question=(retry?(ui.edit?.id===retry?ui.edit.text:turn.q.change?.text??turn.q.text):ui.memo).trim();
  if(!question)return retry?toast('先写下要问的内容。'):guideLead();
  const owner=p.id,editing=ui.edit;
  const profile=selectedModel('lead');
  if(!profile)return showModels();
  const sendToLead=await readySender(profile,'lead');
  if(!sendToLead||p?.id!==owner||leadRun||retry&&editing!==ui.edit)return;
  if(!retry&&question!==ui.memo.trim())return toast('问题已改动，请重新点「问统筹」。');
  if(retry&&ui.edit?.id===retry&&ui.edit.text.trim()!==question)return toast('问题已改动，请重新发送。');
  const current=leadPlace(),original=ui.memo;
  let snapshot;
  const own=await revise(n=>{
    snapshot=structuredClone(retry?beforeQuestion(n,retry):n);
    if(retry)return restartQuestion(n,retry,question);
    const pending={...note(question,'question'),pending:true};
    n.notes.push(pending);
    return pending;
  },{bottom:true});
  if(retry){
    ui.edit=null;
    if(ui.memoEdit&&!findNote(ui.memoEdit.id))ui.memoEdit=null;
    ui.removing='';
    remember();
  }else finishMemo(owner,original);
  const controller=new AbortController(),task=leadRun={controller,owner,qid:own.id,stage:'统筹正在读资料',since:Date.now()};
  task.timer=setInterval(paintLead,1000);paintLead();
  if(!retry)requestAnimationFrame(()=>{const area=$('[data-scroll=notes]');if(area&&leadRun===task)area.scrollTop=area.scrollHeight;});
  const onStage=s=>{task.stage=s;paintLead();};
  const stream=receivedAs('lead')==='stream';
  const ask=(messages,after,step)=>{
    controller.signal.throwIfAborted();
    if(after)task.lookupFrom=task.receipt;
    const searching=step.kind==='search';
    const title=searching?'查阅 '+step.round+'/'+step.limit:'正式答复';
    Object.assign(task,{since:Date.now(),receipt:'',flow:null,batch:title+' · ',stage:'正在发送'});
    paintLead();
    let length=0;
    return sendToLead({messages,stamp:(n,id)=>{
      task.receipt=id;
      const record=n.outgoing.at(-1);
      record.step=step;
      const q=n.notes.find(m=>m.id===own.id);
      if(q)q.receipt=id;
    },title:title+' · '+question.slice(0,60),stream,signal:controller.signal,
      onThinking:()=>{if(leadRun===task)onStage('统筹正在思考');},
      onText:part=>{if(leadRun===task&&(!length||part.length-length>=40)){length=part.length;onStage('已收到 '+length+' 字');}}});
  };
  const onReply=(reply,raw,step)=>leadRun===task&&revise(n=>{
    const record=n.outgoing?.find(x=>x.id===task.receipt);
    if(!record)return;
    if(!reply){record.status='收到回复，格式未识别';record.unread=raw;delete record.reply;return;}
    if(raw)record.reply=raw;
    record.status=step.kind==='search'?(reply.reason||'已收到目录查询'):
      reply.jobs.length?'已读出 '+reply.jobs.length+' 项工作':'已读出答复';
  });
  const onRead=rows=>leadRun===task&&revise(n=>{
    const record=n.outgoing?.find(x=>x.id===task.receipt);
    if(!record)return;
    record.findings=rows;
    record.status='已查阅 '+rows.length+' 项';
    const fresh=rows.filter(r=>!r.参考);
    const keys=new Set(fresh.map(r=>r.查询));
    n.lookups=(n.lookups||[]).filter(r=>!keys.has(r.result.查询));
    for(const {查询,请求} of fresh)n.lookups.push({result:{查询,请求},at:record.at});
  });
  void consult({env,p:snapshot,current,question,ask,onStage,onReply,onRead,signal:controller.signal}).then(reply=>run(async()=>{
    if(leadRun!==task||p?.id!==owner)return;
    try{
      await revise(n=>{
        const entry={...note(reply.text,'lead'),...reply,profile,receipt:task.receipt,questionId:own.id};
        delete n.notes.find(q=>q.id===own.id).pending;
        n.notes.push(entry);
        log(n,'统筹看了 '+reply.read.length+' 条资料，提出 '+reply.jobs.length+' 项工作。');
      },{replyStart:true});
    }catch(e){
      task.saveError=true;
      throw e;
    }
    endLead(task);
  })).catch(error=>run(async()=>{
    if(leadRun!==task)return;
    endLead(task);
    if(p?.id!==owner)return;
    const reason=task.saveError?'收到回复，未能保存到讨论。'+error.message:error.message;
    await revise(n=>{
      const q=n.notes.find(x=>x.id===own.id);
      if(q)stopQuestion(q,reason);
      const record=n.outgoing?.find(x=>x.id===task.receipt);
      if(task.saveError&&record)record.status='收到回复，未存入讨论';
      log(n,reason);
    },{bottom:true});
    toast(reason,true);
  }));
}
function readLog(key){
  const n=findNote(key);
  const details=(n.titles||[]).map(t=>'<li>'+esc(t)+'</li>').join('');
  const look=lookupView(readLogRows(n));
  modal('readLog','这次统筹读过的资料',`<p class="meta">${esc(n.profile)} · ${when(n.time)}</p>${look}<ol class="readItems">${details}</ol>`,btn('sources','管理资料','outline')+btn('close','返回讨论','primary'),'narrow');
}
~~~~
