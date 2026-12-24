# 回传思考与正式答复的区分

[查阅机制](../mechanism.md)　[复审入口](../README.md)

取自本机 v20261224.4 的 `ui/workshop/host.mjs`。以下是供审阅的文字副本，行号按当日安装文件。只包含程序定义，不含运行时的个人设置。

## 第 49 至 115 行

~~~~text
function finishedDraft(source,codes){
  const lines=[...source.matchAll(/^[ \t　]*【\s*(\d+)\s*(完)?\s*】[ \t　]*\r?$/gm)];
  if(!lines.length||lines.length%2||source.slice(lines.at(-1).index+lines.at(-1)[0].length).trim())return '';
  const start=lines[0].index,prefix=source.slice(0,start);
  if(exampleIntro(prefix)||/^\s*(?:\x60{3}|~~~)/m.test(prefix))return '';
  const seen=new Set();
  for(let i=0;i<lines.length;i+=2){
    const open=lines[i],close=lines[i+1],code=open[1].padStart(2,'0');
    const block=source.slice(open.index+open[0].length,close.index).trimStart();
    if(open[2]||!close[2]||close[1]!==open[1]||seen.has(code)||codes&&codes[i/2]!==code)return '';
    if(!/^(?:确认条件|一句话介绍|常驻正文|切片正文|分类正文|环境正文|活动正文|缺料)\s*[:：]/u.test(block))return '';
    if(i&&source.slice(lines[i-1].index+lines[i-1][0].length,open.index).trim())return '';
    seen.add(code);
  }
  return codes&&seen.size!==codes.length?'':source.slice(start);
}
function splitReturn(raw,partial,role,canFinish,codes,separate){
  const parts=[],body=raw.trimStart().replace(/^\x60+/,'');
  const headed=thoughtTitles.find(title=>body.startsWith(title));
  if(partial&&raw.trim()&&thoughtTitles.some(title=>title.startsWith(body)))return {reply:''};
  const first=/<(\/?)(?:think|thinking|reasoning)>/i.exec(raw);
  const lead=role==='lead';
  if(lead&&partial&&separate&&!first&&!headed&&!/^\s*[\[{]|<(?:content|操作|查询|制作核对)>/i.test(raw))return {reply:''};
  let source=raw;
  if(first?.[1]){
    const prefix=source.slice(0,first.index);
    const literal=lead&&(/^\s*[\[{]/.test(prefix)||/[“「『‘"'\x60]\s*$/.test(prefix)&&/^\s*[”」』’"'\x60]/.test(source.slice(first.index+first[0].length)));
    if(headed||!literal&&!/<(?:content|操作|查询)>|【\s*\d+\s*】/i.test(prefix)){
      parts.push(prefix);source=source.slice(first.index+first[0].length);
    }
  }else if(headed&&!first){
    let reply='';
    if(!partial&&canFinish){
      if(role==='lead')reply=closedDelivery(source,true);
      else if(isWriter(role)&&headed!==leadTitle)reply=finishedDraft(source,codes);
    }
    return {reply,thought:reply?source.slice(0,source.lastIndexOf(reply)).trimEnd():source};
  }
  let reply=source.replace(/<(?:think|thinking|reasoning)>([\s\S]*?)(?:<\/(?:think|thinking|reasoning)>|$)/gi,(_,value)=>{
    parts.push(value);return '';
  });
  if(partial){
    const at=reply.lastIndexOf('<');
    if(at>=0&&thoughtTags.some(tag=>tag.startsWith(reply.slice(at).toLowerCase())))reply=reply.slice(0,at);
  }
  if(lead&&parts.length)reply=leadBoundary(reply,partial);
  return {reply,thought:parts.filter(Boolean).join('\n')};
}
function closedDelivery(value,ordinary=false){
  const end=value.trimEnd();
  const last=/<\/(content|操作|查询)>$/i.exec(end);
  if(!last||last[1]==='查询'&&!ordinary)return '';
  let at=end.toLowerCase().lastIndexOf('<'+last[1].toLowerCase()+'>');
  if(at<0)return '';
  if(last[1]==='操作'){
    const before=end.slice(0,at).trimEnd();
    const opening=before.toLowerCase().lastIndexOf('<content>');
    if(opening>=0&&/<\/content>$/i.test(before))at=opening;
  }
  const prefix=end.slice(0,at);
  if(!/(?:^|\n)[ \t　]*$/.test(prefix)||/<\/(?:操作|查询|operation|query|content)>\s*$/i.test(prefix)||exampleIntro(prefix))return '';
  const result=end.slice(at);
  try{if(decodeReply(result,{survey:ordinary&&last[1]==='查询'}))return result;}catch{ /* 只使用末尾已经能独立验收的交付。 */ }
  return '';
}

// HD-LEAD-WORK-RECORD · 只分出普通栏开头的完整山雀记录，正式答复仍由原解析器核对。
~~~~

## 第 193 至 221 行

~~~~text
  let tail='';
  for(let i=messages.length-1;i>=0&&messages[i].studioPrefill&&messages[i].role==='assistant';i--)
    tail=messages[i].content+tail;
  const open=tail.lastIndexOf('<制作核对>');
  const start=open>tail.lastIndexOf('</制作核对>')?tail.slice(open):'';
  const layered=role!=='sort'&&(!!start||!!useNative||messages.some(m=>m.lesson));
  let checklist,workRecord,inlineThought='';
  const response=(raw,partial=false)=>{
    const split=splitReturn(raw,partial,role,!stopped||stopped==='stop',options.codes,thought);
    inlineThought=split.thought||'';
    let result=split.reply;
    if(!partial&&role==='lead'&&!result.trim()&&(!stopped||stopped==='stop'))
      result=closedDelivery(thought)||closedDelivery(inlineThought)||result;
    if(!layered)return result;
    if(partial&&role!=='lead'&&!/【\s*\d+\s*】|<制作核对>|【制作核对】/.test(result))return '';
    const body=result.trimStart();
    const prefix=start&&!/^(?:<制作核对>|<查询>|<content>|【|\{)/i.test(body)&&!(partial&&'<制作核对>'.startsWith(body))?start:'';
    let normal=prefix+result;
    if(role==='lead'&&!prefix&&body&&('## Phase 1'.startsWith(body)||body.startsWith('## Phase 1'))){
      if(partial)return '';
      const separated=leadRecord(result);
      if(separated){
        workRecord=separated.record;
        normal=separated.body;
      }else if(/^## Phase 1[ \t　]+任务确认/.test(body)&&!/<(?:content|操作|查询)>/i.test(body)){
        workRecord=result;
        return '';
      }
    }
~~~~
