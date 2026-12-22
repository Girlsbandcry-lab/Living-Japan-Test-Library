// HD-STUDIO-LEAD-REPLY · 仅补正文字符串里的换行和结尾逗号，不猜缺失字段或拼合半张清单。
function decodeObject(raw){
  const start=raw.indexOf('{'),end=raw.lastIndexOf('}');
  if(start<0||end<=start)return;
  const source=raw.slice(start,end+1);
  try{return JSON.parse(source);}catch{}
  let quoted=false,escaped=false,cleaned='';
  for(let i=0;i<source.length;i++){
    const c=source[i];
    if(quoted){
      if(escaped)escaped=false;
      else if(c==='\\')escaped=true;
      else if(c==='"')quoted=false;
      else if(c==='\n'||c==='\r'||c==='\t'){cleaned+=JSON.stringify(c).slice(1,-1);continue;}
    }else if(c==='"')quoted=true;
    else if(c===','&&/^\s*[\]}]/.test(source.slice(i+1)))continue;
    cleaned+=c;
  }
  try{return JSON.parse(cleaned);}catch{}
}

// HD-LEAD-CONTENT · 作者读自然段。只有答复外独立封好的操作或查询能交给制作台。
function tagged(raw){
  return !/^\s*(?:\{|\[)/.test(raw)&&/<\/?(?:content|操作|查询)(?:[>\s]|$)/i.test(raw);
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
export function decodeReply(raw){
  const source=(/^\s*\x60{3}(?:json|xml|text)?\s*\n([\s\S]*?)\n\x60{3}\s*$/i.exec(raw)?.[1]??raw).trim();
  if(!tagged(source)){
    if(source.startsWith('{')&&source.endsWith('}'))return decodeObject(source);
    return;
  }
  const query=/^<查询>([\s\S]*?)<\/查询>$/.exec(source);
  if(query){
    const value=command(query[1]);
    if(Object.keys(value).length!==1||!Array.isArray(value.查目录)||!value.查目录.length)invalid();
    return value;
  }
  const content=/^<content>([\s\S]*?)<\/content>([\s\S]*)$/i.exec(source);
  if(!content||!content[1].trim()||/<content>/i.test(content[1]))invalid();
  const answer=content[1].trim(),tail=content[2].trim();
  if(!tail)return {答复:answer};
  const action=/^<操作>([\s\S]*?)<\/操作>$/.exec(tail);
  if(!action)invalid();
  const data=command(action[1]);
  const keys=Object.keys(data);
  if(!keys.length||keys.some(k=>!['总结','待定','工作要求','本轮工作'].includes(k))||
      ('本轮工作' in data&&!Array.isArray(data.本轮工作)))invalid();
  return {...data,答复:answer};
}

// HD-STUDIO-LEAD-RECEIVE · 流式预览只读完整的一段，不能从半张清单派单。
export function answerText(value){
  return (Array.isArray(value)?value:[value]).filter(v=>typeof v==='string').map(v=>v.trim()).filter(Boolean).join('\n');
}
export function receivedAnswer(raw,live=false){
  if(live&&raw.trimStart().startsWith('<')){
    const part=/^\s*<content>([\s\S]*)$/i.exec(raw);
    if(!part)return '';
    const body=part[1],close=body.search(/<\/content>|<(?:操作|查询)>/i);
    return body.slice(0,close>=0?close:Math.max(0,body.lastIndexOf('\n'))).trim();
  }
  if(tagged(raw)){
    try{return answerText(decodeReply(raw)?.答复);}catch{return '';}
  }
  const decoded=decodeReply(raw);
  if(decoded)return answerText(decoded.答复);
  if(!/^\s*(?:\x60{3}|\{|\[)/.test(raw)&&!(live&&raw.includes('{')))return raw.trim();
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
export function displayAnswer(entry,records=[]){
  let value=answerText(entry.displayText??entry.text);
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
