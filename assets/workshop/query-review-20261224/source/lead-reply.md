# 判断标签和正式回件的读取

[查阅机制](../mechanism.md)　[复审入口](../README.md)

取自本机 v20261224.4 的 `ui/workshop/lead-reply.mjs`。以下是供审阅的文字副本，行号按当日安装文件。只包含程序定义，不含运行时的个人设置。

## 第 1 至 201 行

~~~~text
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
  return !/^\s*(?:\{|\[)/.test(raw)&&/<\/?(?:content|操作|查询|operation|query)(?:[>\s]|$)/i.test(raw);
}
function invalid(){
  throw Error('统筹回件的答复、操作或查询格式不完整。原清单未变，可在「资料速览 → 转交记录」查看原件。');
}
function command(body){
  const source=body.trim();
  if(!source.startsWith('{')||!source.endsWith('}'))invalid();
  const value=decodeObject(source);
  if(!value||Array.isArray(value))invalid();
  return value;
}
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
  const at=text.indexOf('<操作>');
  if(at<0&&!live||/^\s*[\[{]/.test(text))return text;
  const head=at<0?text.replace(/<操?作?$/,''):text.slice(0,at);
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
// HD-DESK-SURVEY-NOTE · 只认查阅阶段单组命令旁的普通说明，不执行引文、示例和第二份命令。
function surveyNote(text){
  return !/[<>{}\[\]\x60]/.test(text);
}
function terminal(source,name,survey=false){
  const close='</'+name+'>',body=source.trimStart();
  if(!body.startsWith('{'))invalid();
  // 先读完整对象。字符串里引用的引号、括号和结束标签都属于原文。
  let quoted=false,escaped=false,depth=0;
  for(let i=0;i<body.length;i++){
    const c=body[i];
    if(quoted){
      if(escaped)escaped=false;
      else if(c==='\\')escaped=true;
      else if(c==='"')quoted=false;
    }else if(c==='"')quoted=true;
    else if(c==='{')depth++;
    else if(c==='}'&&--depth===0){
      const rest=body.slice(i+1).trimStart();
      // 旧服务偶尔在完整对象后直接切进下一段模板。
      const boundary=name==='操作'&&(!rest||/^<\/(?:think|thinking|reasoning)>\s*\/name\b/i.test(rest));
      const translated=name==='操作'?/^<\/operation>\s*$/i:/^<\/query>\s*$/i;
      if(translated.test(rest))return command(body.slice(0,i+1));
      const closed=name==='query'?/^<\/query>/i.test(rest):rest.startsWith(close);
      if(!closed&&!boundary)invalid();
      const suffix=rest.slice(boundary?0:close.length);
      if(survey&&!surveyNote(suffix))invalid();
      if(/<\/?(?:操作|查询|operation|query|content)(?:[>\s]|$)/i.test(suffix))invalid();
      return command(body.slice(0,i+1));
    }
  }
  invalid();
}
export function decodeReply(raw,{survey=false}={}){
  const source=(/^\s*\x60{3}(?:json|xml|text)?\s*\n([\s\S]*?)\n\x60{3}\s*$/i.exec(raw)?.[1]??raw).trim();
  if(/^<tool_call\b/i.test(source))invalid();
  if(!tagged(source)){
    if(source.startsWith('{')&&source.endsWith('}'))return decodeObject(source);
    const notes=/\n\s*(\{\s*"(?:总结|待定)"\s*[:：][\s\S]*\})$/.exec(source);
    if(notes&&notes.index>0){
      const value=decodeObject(notes[1]);
      if(value&&Object.keys(value).every(k=>['总结','待定'].includes(k)))return {...value,答复:source.slice(0,notes.index).trim()};
    }
    return;
  }
  const query=(survey?/<(查询|query)>/i:/^<(查询)>/).exec(source);
  if(query){
    const prefix=source.slice(0,query.index).trimEnd();
    if(prefix&&(!surveyNote(prefix)||exampleIntro(prefix)||/[“「『‘"'《〈]$|例子\s*(?:如下)?\s*[:：。.]?$|(?:原文|原话|引用)\s*(?:如下|是|为)?\s*[:：]$/.test(prefix)))invalid();
    const value=terminal(source.slice(query.index+query[0].length),query[1].toLowerCase(),survey);
    if(Object.keys(value).length!==1||!Array.isArray(value.查目录)||(!survey&&!value.查目录.length))invalid();
    return value;
  }
  const content=/^<content>([\s\S]*?)<\/content>([\s\S]*)$/i.exec(source);
  let answer,tail;
  if(content){
    answer=content[1].trim();tail=content[2].trim();
    if(!answer||/<content>/i.test(answer))invalid();
    if(!tail||tail.startsWith('<操作>')&&exampleIntro(answer))return {答复:answer};
  }else{
    const at=source.indexOf('<操作>');
    if(at<0)invalid();
    answer=source.slice(0,at).replace(/^<content>/i,'').trim();
    if(tagged(answer)||/<\/?制作核对>/.test(answer))invalid();
    tail=source.slice(at);
    if(quotedAction(answer,tail))return {答复:source.replace(/^<content>/i,'').trim()};
  }
  if(!tail.startsWith('<操作>'))invalid();
  const data=terminal(tail.slice(4),'操作');
  const keys=Object.keys(data);
  if(!keys.length||keys.some(k=>!['总结','待定','工作要求','本轮工作'].includes(k))||
      ('本轮工作' in data&&!Array.isArray(data.本轮工作)))invalid();
  return {...data,答复:answer};
}

// HD-STUDIO-LEAD-RECEIVE · 自然段逐字展示，进入操作或查询后留在最后一个字。
export function answerText(value){
  return (Array.isArray(value)?value:[value]).filter(v=>typeof v==='string').map(v=>v.trim()).filter(Boolean).join('\n');
}
const borders=['<content>','</content>','<操作>','<查询>','<operation>','<query>','<tool_call>'];
export function receivedAnswer(raw,live=false){
  if(live&&!/^\s*[\[{]/.test(raw)){
    const body=raw.trimStart().replace(/^\x60{1,3}(?:[a-z]*\s*)?/i,'').replace(/^<content>/i,'');
    const at=body.search(/<\/content>|<(?:操作|查询|operation|query|tool_call)>/i);
    if(at>=0)return body.slice(0,at).trim();
    const last=body.lastIndexOf('<');
    if(last>=0&&borders.some(tag=>tag.startsWith(body.slice(last).toLowerCase())))return body.slice(0,last).trim();
    const legacy=body.search(/(?:^|\n)\s*\{/);
    if(legacy<0)return body.trim();
    if(!/"答复"\s*:/.test(body.slice(legacy)))return body.slice(0,legacy).trim();
    raw=body.slice(legacy);
  }
  if(tagged(raw)||/^\s*<tool_call\b/i.test(raw)){
    try{return answerText(decodeReply(raw)?.答复);}catch{return '';}
  }
  const decoded=decodeReply(raw);
  if(decoded)return answerText(decoded.答复);
  if(!/^\s*(?:\x60{3}|\{|\[)/.test(raw))return raw.trim();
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
~~~~
