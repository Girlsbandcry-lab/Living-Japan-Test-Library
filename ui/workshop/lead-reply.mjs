// HD-STUDIO-QUERY · 一封回件只选一种交付。查阅不与拟单同时执行。
const actions=new Set(['下查','上查','平查','搜','读']);
export const queryCount=queries=>Object.values(queries||{}).reduce((n,list)=>n+list.length,0);

// HD-STUDIO-LEAD-REPLY · 只修引号外能确定的标点和未转义的控制字符。
function decodeObject(source){
  try{return JSON.parse(source);}catch{}
  let quoted=false,escaped=false,cleaned='';
  for(let i=0;i<source.length;i++){
    const c=source[i];
    if(quoted){
      if(escaped)escaped=false;
      else if(c==='\\')escaped=true;
      else if(c==='"')quoted=false;
      else if(c==='\n'||c==='\r'||c==='\t'){cleaned+=JSON.stringify(c).slice(1,-1);continue;}
    }else if(c==='"'){
      if(/\s/.test(source[i-1])&&/(?:["\]}0-9]|true|false|null)\s+$/.test(cleaned)&&
        /^"(?:[^"\\]|\\.)*"\s*[:：]/.test(source.slice(i)))cleaned+=',';
      quoted=true;
    }else if(c==='：'&&/"\s*$/.test(cleaned)){cleaned+=':';continue;}
    else if(c===','&&/^\s*[\]}]/.test(source.slice(i+1)))continue;
    cleaned+=c;
  }
  try{return JSON.parse(cleaned);}catch{}
}

// HD-LEAD-CONTENT · 人读的自然段与末尾操作分开核对，正文引用、第二个命令和半张清单都不派单。
function tagged(raw){
  return !/^\s*[\[{｛［]/.test(raw)&&/<\/?(?:content|操作|查询|operation|query)(?:[>\s]|$)/i.test(raw);
}
function invalid(){
  throw Error('统筹回件的答复、操作或查询格式不完整。原清单未变，可在「资料速览 → 转交记录」查看原件。');
}
const marks={'：':':','，':',','｛':'{','｝':'}','［':'[','］':']','【':'[','】':']'};
// 先定位整个对象，不能把字符串里的括号、全角标点和结束标签当成协议。
function readObject(body){
  if(!/^[{｛]/.test(body))return;
  let clean='',close='',escaped=false,nested=0,depth=0;
  for(let i=0;i<body.length;i++){
    const c=body[i];
    if(close){
      if(escaped)escaped=false;
      else if(c==='\\')escaped=true;
      else if(c==='“'&&close==='”')nested++;
      else if(c===close){
        if(nested)nested--;
        else{close='';clean+='"';continue;}
      }else if(c==='"'){clean+='\\"';continue;}
      else if(c==='\n'||c==='\r'||c==='\t'){clean+=JSON.stringify(c).slice(1,-1);continue;}
      clean+=c;
    }else if(c==='"'||c==='“'||c==='＂'){
      close=c==='“'?'”':c;clean+='"';
    }else{
      const token=marks[c]||c;
      clean+=token;
      if(token==='{')depth++;
      else if(token==='}'&&--depth===0)return {value:decodeObject(clean),rest:body.slice(i+1)};
    }
  }
}
function commandAt(text,name){
  let body=text.trimStart();
  const fence=/^\x60{3}(?:json|xml|text)?[ \t]*\r?\n/i.exec(body);
  if(fence)body=body.slice(fence[0].length).trimStart();
  const part=readObject(body);
  if(!part?.value)invalid();
  let rest=part.rest;
  if(fence){
    const end=/^\s*\n[ \t]*\x60{3}/.exec(rest);
    if(!end)invalid();
    rest=rest.slice(end[0].length);
  }
  rest=rest.trimStart();
  const close=(name==='操作'?/^<\/(操作|operation)>/i:name==='查询'?/^<\/(查询|query)>/i:/^<\/(query)>/i).exec(rest);
  if(!close){
    // 旧服务偶尔在完整操作后直接切进下一段模板。
    if(name!=='操作'||rest&&!/^<\/(?:think|thinking|reasoning)>\s*\/name\b/i.test(rest))invalid();
  }else rest=rest.slice(close[0].length);
  return {data:part.value,rest,closed:!!close,translated:/^operation$/i.test(close?.[1])};
}
function queryData(value){
  const queries={};
  for(const [key,items] of Object.entries(value)){
    const action=key==='查目录'?'搜':key;
    if(!actions.has(action))invalid();
    for(const item of Array.isArray(items)?items:[items]){
      if(typeof item!=='string')invalid();
      if(item.trim())(queries[action]??=[]).push(item.trim());
    }
  }
  return {查询:queries};
}
// HD-STUDIO-ORDER-REPLY · 新旧回件共用顶层字段，操作内容中的引文保持原样。
function orderData(data,tag=false){
  const {总结,拟建,...order}=data;
  if(总结!==undefined)order.定案??=总结;
  if(拟建!==undefined)order.本轮工作??=拟建;
  const keys=Object.keys(order);
  if(tag&&(!keys.length||keys.some(k=>!['定案','待定','工作要求','本轮工作'].includes(k)))||
    ('本轮工作' in order&&!Array.isArray(order.本轮工作)))invalid();
  return order;
}
const operation=/<(?:操作|operation)>/i;
export function exampleIntro(text){
  const end=/(举例|示例|示范|样例|例如|比如|模板|example)\s*(如下)?\s*([:：。.]?)\s*[“「『‘"'\x60]?\s*$/i.exec(text);
  if(!end)return false;
  if(end[2]||/[:：]/.test(end[3])||/^(例如|比如)$/.test(end[1]))return true;
  // 单独的示例标题也算引句。“已核对了示例”“本次不是模板”是普通说明。
  return /(?:^|[\n\r，,。！？!?；;】])\s*(?:(?:这|这里|以下|下面)(?:是|为)(?:一份|一个)?|下面|以下|(?:我)?先|只是|仅作|仅供|仅|给个)?(?:格式|操作|交稿)?$/u.test(text.slice(0,end.index));
}
// HD-LEAD-DOUBLE-END · 已分出思考后，只认首个操作边界的重复尾标。原件、引文和操作内容不动。
const extraEnd=/<\/(?:think|thinking|reasoning)>(?=\s*$)/i;
export function leadBoundary(text,live=false){
  const at=text.search(operation);
  if(at<0&&!live||/^\s*[\[{｛［]/.test(text))return text;
  const head=at<0?text.replace(/<[^<>]*$/,part=>['<操作>','<operation>'].some(t=>t.startsWith(part.toLowerCase()))?'':part):text.slice(0,at);
  if(/<content>/i.test(head)&&!/<\/content>/i.test(head))return text;
  return head.replace(extraEnd,'')+text.slice(head.length);
}
function quotedAction(prefix,tail){
  prefix=prefix.replace(extraEnd,'').trimEnd();
  const opener=prefix.at(-1);
  const close={'“':'”','「':'」','『':'』','‘':'’','"':'"',"'":"'","\x60":"\x60"}[opener];
  const end=close&&[...tail.matchAll(/<\/(?:操作|operation)>/gi)].at(-1);
  return exampleIntro(prefix)||(end&&tail.slice(end.index+end[0].length).trimStart().startsWith(close));
}
export function queryIntro(text){
  return exampleIntro(text)||/(?:例如|比如|示例|示范|样例|模板|这样写|格式|语法|如|例子|举例|example)\s*(?:如下)?\s*[:：。.]?\s*$|(?:原文|原话|引用)\s*(?:如下|是|为)?\s*[:：]\s*$|[“「『‘"'《〈\x60]\s*$/i.test(text);
}
// 只识别正文与操作以外的独立查询。指令标签可以紧贴，寒暄与尾注须另起一行。
function splitQuery(source){
  const tags=/<(content|操作|operation|查询|query)>/ig;
  let match,query,formal=false,last=0,note='';
  while((match=tags.exec(source))){
    const name=/^operation$/i.test(match[1])?'操作':match[1].toLowerCase(),body=source.slice(tags.lastIndex);
    let start=match.index;
    if(name==='content'){
      const close=/<\/content>/i.exec(body);
      if(!close||/<content>/i.test(body.slice(0,close.index)))invalid();
      tags.lastIndex+=close.index+close[0].length;
      formal=true;
    }else{
      const {data,rest,closed}=commandAt(body,name);
      tags.lastIndex=source.length-rest.length;
      if(name==='操作'){
        formal=true;
        if(query&&!closed)invalid();
      }else{
        let before=source.slice(0,start),after=rest;
        if(/(?:^|\n)[ \t　]*\x60{3}(?:json|xml|text)?[ \t]*\r?\n\s*$/i.test(before)){
          const end=/^[ \t]*\r?\n[ \t　]*\x60{3}(?=[ \t]*(?:\r?\n|$))/.exec(after);
          if(!end)invalid();
          start=before.lastIndexOf('\x60\x60\x60');
          before=source.slice(0,start);
          tags.lastIndex+=end[0].length;
          after=after.slice(end[0].length);
        }
        after=after.replace(/^[ \t　]*[。.!！][ \t　]*(?=$|[\r\n])/,'');
        if(query||!/(?:^|[\r\n]|<\/(?:content|操作|operation)>)[ \t　]*$/i.test(before)||
          !/^[ \t　]*(?:$|[\r\n]|<(?:content|操作|operation)>)/i.test(after)||
          queryIntro(before.replace(/<\/content>\s*$/i,'')))invalid();
        query={...queryData(data),remaining:before+after};
      }
    }
    note+=source.slice(last,start);
    last=tags.lastIndex;
  }
  if(!query)return;
  const plain=(note+source.slice(last)).replace(/\[[PERDTC]\d+\]/gi,'');
  if(/[<>{}\[\]\x60｛｝［］]/.test(plain))invalid();
  if(!formal||queryCount(query.查询))return {查询:query.查询};
  const greeting=/^[^<>]*\n\s*(?=<content>)/i.exec(query.remaining);
  if(greeting&&queryIntro(greeting[0]))invalid();
  return {remaining:query.remaining.slice(greeting?.[0].length||0).trim()};
}
// 同族异名收尾只认完整且唯一的正式交付，不借旧格式的宽松收取规则。
export function completeDelivery(source){
  const text=source.trim();
  try{
    if(text.startsWith('<查询>')){
      const {data,closed,rest}=commandAt(text.slice(4),'查询');
      return closed&&!rest.trim()&&queryCount(queryData(data).查询)>0;
    }
    const content=/^<content>([\s\S]*?)<\/content>([\s\S]*)$/i.exec(text);
    if(!content||!content[1].trim()||/<\/?(?:content|操作|查询|operation|query)(?:[>\s]|$)/i.test(content[1]))return false;
    const tail=content[2].trim();
    if(!tail)return true;
    if(!tail.startsWith('<操作>')||exampleIntro(content[1]))return false;
    const {data,closed,rest}=commandAt(tail.slice(4),'操作');
    return closed&&!rest.trim()&&!!orderData(data,true).本轮工作?.length;
  }catch{return false;}
}
export function decodeReply(raw){
  let source=(/^\s*\x60{3}(?:json|xml|text)?[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*\x60{3}\s*$/i.exec(raw)?.[1]??raw).trim();
  if(/^<tool_call\b/i.test(source))invalid();
  if(!tagged(source)){
    if(/^[{｛]/.test(source)&&/[}｝]$/.test(source)){
      const result=readObject(source);
      if(!result?.value||result.rest)return;
      const keys=Object.keys(result.value);
      if(keys.some(k=>actions.has(k)||k==='查目录'||k==='查询'))return queryData(result.value);
      return orderData(result.value);
    }
    const notes=/\n\s*(\{\s*"(?:定案|总结|待定)"\s*[:：][\s\S]*\})$/.exec(source);
    if(notes&&notes.index>0){
      const value=decodeObject(notes[1]);
      if(value&&Object.keys(value).every(k=>['定案','总结','待定'].includes(k)))return {...orderData(value),答复:source.slice(0,notes.index).trim()};
    }
    return;
  }
  if(/<(?:查询|query)>/i.test(source)){
    const query=splitQuery(source);
    if(query?.查询)return query;
    if(query)source=query.remaining;
  }
  const content=/^<content>([\s\S]*?)<\/content>([\s\S]*)$/i.exec(source);
  let answer,tail;
  if(content){
    answer=content[1].trim();tail=content[2].trim();
    if(!answer||/<content>/i.test(answer))invalid();
    if(!tail||tail.search(operation)===0&&exampleIntro(answer))return {答复:answer};
  }else{
    const at=source.search(operation);
    if(at<0)invalid();
    answer=source.slice(0,at).replace(/^<content>/i,'').trim();
    if(tagged(answer)||/<\/?制作核对>/.test(answer))invalid();
    tail=source.slice(at);
    if(quotedAction(answer,tail))return {答复:source.replace(/^<content>/i,'').trim()};
  }
  const tag=operation.exec(tail);
  if(tag?.index!==0)invalid();
  const {data,rest,translated}=commandAt(tail.slice(tag[0].length),'操作');
  if(translated&&rest||/<\/?(?:操作|查询|operation|query|content)(?:[>\s]|$)/i.test(rest))invalid();
  return {...orderData(data,true),答复:answer};
}

// HD-STUDIO-LEAD-RECEIVE · 自然段逐字展示，进入操作或查询后留在最后一个字。
export function answerText(value){
  return (Array.isArray(value)?value:[value]).filter(v=>typeof v==='string').map(v=>v.trim()).filter(Boolean).join('\n');
}
const borders=['<content>','</content>','<操作>','<查询>','<operation>','<query>','<tool_call>'];
export function receivedAnswer(raw,live=false){
  if(live&&!/^\s*[\[{｛［]/.test(raw)){
    const body=raw.trimStart().replace(/^\x60{1,3}(?:[a-z]*\s*)?/i,'').replace(/^<content>/i,'');
    const at=body.search(/<\/content>|<(?:操作|查询|operation|query|tool_call)>/i);
    if(at>=0)return body.slice(0,at).trim();
    const last=body.lastIndexOf('<');
    if(last>=0&&borders.some(tag=>tag.startsWith(body.slice(last).toLowerCase())))return body.slice(0,last).trim();
    const legacy=body.search(/(?:^|\n)\s*[{｛]/);
    if(legacy<0)return body.trim();
    if(!/"答复"\s*:/.test(body.slice(legacy)))return body.slice(0,legacy).trim();
    raw=body.slice(legacy);
  }
  if(tagged(raw)||/^\s*<tool_call\b/i.test(raw)){
    try{return answerText(decodeReply(raw)?.答复);}catch{return '';}
  }
  let decoded;
  try{decoded=decodeReply(raw);}catch{return '';}
  if(decoded)return answerText(decoded.答复);
  if(!/^\s*(?:\x60{3}|[\[{｛［])/.test(raw))return raw.trim();
  if(!live)return '';
  const start=/(?:\{|,)\s*"答复"\s*:\s*(\[)?/.exec(raw);
  if(!start)return '';
  const strings=/\s*("(?:[^"\\]|\\.)*")\s*(,)?/gy;
  strings.lastIndex=start.index+start[0].length;
  const parts=[];
  let item;
  while((item=strings.exec(raw))){
    const value=decodeObject('{"答复":'+item[1]+'}')?.答复;
    if(typeof value!=='string')break;
    parts.push(value);
    if(!start[1]||!item[2])break;
  }
  return answerText(parts);
}

// HD-STUDIO-LEAD-READING · 旧稿只重排显示。只有文字一致才借回原件的段界。
export function savedAnswer(entry,records=[]){
  const value=entry.displayText??entry.text;
  if(!entry.receipt||typeof value!=='string'||!extraEnd.test(value))return value;
  const r=records.find(row=>row.id===entry.receipt);
  if(!r?.thought||!r.reply||r.role!=='lead'||receivedAnswer(r.reply)!==value.trim())return value;
  const clean=leadBoundary(r.reply);
  return clean===r.reply?value:receivedAnswer(clean)||value;
}
export function displayAnswer(entry,records=[]){
  let value=answerText(savedAnswer(entry,records));
  if(!value.includes('\n')&&entry.receipt){
    const raw=records.find(r=>r.id===entry.receipt)?.reply;
    const source=raw&&receivedAnswer(raw);
    if(source?.includes('\n')&&source.replace(/\s/g,'')===value.replace(/\s/g,''))value=source;
  }
  return value.replace(/\\r\\n|\\n(?=[\s\u3000-\u9fff①-⑳])/g,'\n').replace(/\r\n?/g,'\n')
    .split('\n').map(row=>{
      if(row.length<=180||value.includes('\n')||entry.questionId||entry.preserve)return row;
      let offset=0;
      return row.replace(/[。？！](?:[」』”）])?/g,(end,i)=>{
        const next=i+end.length;
        if(next-offset<90||row.length-next<35)return end;
        offset=next;
        return end+'\n';
      });
    }).join('\n');
}
