// HD-STUDIO-PRESET-VARS · 只解释预设文字里的常用宏。两本变量都只在这一次拼装中有效。
function add(current,value){
  if(current.startsWith('[')){
    try{
      const list=JSON.parse(current);
      if(Array.isArray(list))return JSON.stringify([...list,value]);
    }catch{} // 以方括号开头的普通文字仍可追加。
  }
  const sum=Number(current)+Number(value);
  return Number.isNaN(sum)?(current==='0'?'':current)+value:String(sum);
}

// 动态变量名本身也可能是 {{getvar::...}}，只在最外层分隔名称与取值。
function assignmentSplit(args){
  let level=0;
  for(const token of args.matchAll(/\{\{|\}\}|::/g)){
    if(token[0]==='{{')level++;
    else if(token[0]==='}}')level--;
    else if(!level)return token.index;
  }
  return -1;
}

const variableName=/^(set|add|get|inc|dec)(global)?var$/i;
const trimMarker='\uFDD2trim\uFDD3';

// 酒馆的变量简写会绕过 resolveMacro 直写聊天。逐层检查，简写、未知宏或未解析的外层统一走本地解释。
function isolatedTree(cst,names,expected){
  let count=0;
  function allowed(node){
    const children=node.children;
    if(!children)return true;
    if(children.variableExpr||children.flags)return false;
    if(node.name==='macro'){
      const name=children.macroBody?.[0]?.children['Macro.identifier']?.[0]?.image.toLowerCase();
      if(!names.has(name)&&!variableName.test(name)&&!['noop','space','newline','trim'].includes(name))return false;
      count++;
    }
    return Object.values(children).every(nodes=>nodes.every(allowed));
  }
  return allowed(cst)&&count===expected;
}

export function expandPresetRows(rows,title,{lastUserMessage='',lastCharMessage='',lastMessage='',user='作者',char=title,outlets}={},aliases=[]){
  const engine=globalThis.parent?.huodianStudio?.presets?.macros?.();
  const local=new Map(),global=new Map();
  const names=new Map([
    ['user',user],['char',char],['charifnotgroup',char],['group',char],
    ['lastusermessage',lastUserMessage],['lastcharmessage',lastCharMessage],['lastmessage',lastMessage],
    ...aliases
  ]);
  function resolve(body,raw){
    const name=body.trim().toLowerCase();
    // 梦鲸思客的两处世界书插口只接本岗位指定的资料，不能去主聊天取书。
    const outlet=/^压缩相邻消息::(lora_constant|lora_key)$/.exec(name);
    if(outlet)return outlets?.get?.(outlet[1])??outlets?.[outlet[1]]??'';
    if(names.has(name))return names.get(name)??'';
    if(name==='noop'||name.startsWith('//')||/^comment(?:\s|::|$)/.test(name))return '';
    const space=/^(newline|space)(?:(?:::|\s+)(\d+))?$/.exec(name);
    if(space)return (space[1]==='space'?' ':'\n').repeat(Number(space[2]??1));

    const call=/^(set|add|get|inc|dec)(global)?var(?:\s*::|\s+)([\s\S]*)$/i.exec(body.trimStart());
    const short=/^([.$])([a-z](?:[\w-]*\w)?)\s*(?:(\+\+|--)|(\+=|-=|=(?!=)|\?\?=?|\|\|=?)\s*([\s\S]*))?$/i.exec(body.trim());
    if(!call&&!short)return raw;
    const isGlobal=call?!!call[2]:short[1]==='$';
    const vars=isGlobal?global:local;
    let op,key,value;
    if(call){
      op=call[1].toLowerCase();
      const args=call[3];
      if(op==='set'||op==='add'){
        const split=assignmentSplit(args);
        if(split<0)return raw;
        key=expand(args.slice(0,split)).trim();
        value=args.slice(split+2);
      }else key=expand(args).trim();
    }else{
      key=short[2];
      op=short[3]||short[4]||'get';
      value=short[5];
    }
    return variable(vars,op,key,()=>expand(value),raw);
  }
  function variable(vars,op,key,read,raw){
    if(!key)return raw;
    const saved=vars.get(key)??'';
    const current=saved.trim()&&!Number.isNaN(Number(saved))?String(Number(saved)):saved;
    if(op==='get')return current;
    if(['inc','dec','++','--'].includes(op)){
      const next=add(current,op==='inc'||op==='++'?'1':'-1');
      vars.set(key,next);
      return next;
    }
    if(op.startsWith('??')||op.startsWith('||')){
      const useSaved=op[0]==='?'?vars.has(key):!/^(?:0|false|off|no|)$/i.test(current);
      if(useSaved)return current;
      const fallback=read();
      if(op.endsWith('='))vars.set(key,fallback);
      return fallback;
    }
    const next=read();
    if(op==='-='){
      if(!Number.isNaN(Number(next)))vars.set(key,add(current,String(-Number(next))));
    }else vars.set(key,op==='add'||op==='+='?add(current,next):next);
    return '';
  }
  // 先配对原文的大括号。只递归读取已支持的宏参数，不再扫描替入的作者文字或未知宏。
  function expand(text){
    let level=0,start=0,cursor=0,out='';
    for(const token of text.matchAll(/(?<!\\)\{\{|(?<!\\)\}\}/g)){
      if(token.index<cursor)continue;
      if(token[0]==='{{'){
        if(level++===0)start=token.index;
        continue;
      }
      if(!level||--level)continue;
      out+=text.slice(cursor,start);
      cursor=token.index+2;
      const body=text.slice(start+2,token.index);
      if(body.trim()==='//'){
        const end=text.indexOf('{{///}}',cursor);
        if(end>=0)cursor=end+7;
      }else if(/^\s*trim\s*$/i.test(body))out+=trimMarker;
      else out+=resolve(body,text.slice(start,cursor));
    }
    return out+text.slice(cursor);
  }
  // 嵌套参数已由酒馆按原位置求值，不能把其中的作者原话再当作宏或分隔符解析。
  function resolveMacro({name,args,rawWithBraces}){
    const call=variableName.exec(name);
    if(!call){
      if(name.toLowerCase()==='trim')return trimMarker;
      return resolve([name,...args].join('::'),rawWithBraces);
    }
    const op=call[1].toLowerCase();
    if((op==='set'||op==='add')&&args.length<2)return rawWithBraces;
    return variable(call[2]?global:local,op,args[0]?.trim(),()=>args.slice(1).join('::'),rawWithBraces);
  }
  function render(source){
    const text=source.replace(/<(user|bot|char|group|charifnotgroup)>/gi,(_,name)=>'{{'+(name.toLowerCase()==='bot'?'char':name)+'}}');
    if(!text.includes('{{'))return text;
    if(engine?.parser?.parseDocument&&engine.cstWalker?.evaluateDocument&&engine.trimContent){
      const {cst,errors}=engine.parser.parseDocument(text);
      if(cst&&!errors?.length&&isolatedTree(cst,names,text.match(/\{\{/g).length)){
        return engine.cstWalker.evaluateDocument({text,cst,contextOffset:0,env:{},resolveMacro,trimContent:engine.trimContent});
      }
    }
    return expand(text);
  }
  const result=[];
  for(const row of rows){
    if(row.kind!=='text'){result.push(row);continue;}
    // 换行可能来自变量。等整条展开后只收掉预设写下的 trim，原话中的同名宏原样留着。
    const content=render(row.content).replace(/(?:\r?\n)*\uFDD2trim\uFDD3(?:\r?\n)*/g,'');
    if(content.trim())result.push({...row,content});
  }
  return result;
}
