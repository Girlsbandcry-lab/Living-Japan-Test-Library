# 预设变量及注释处理

[查阅机制](../mechanism.md)　[复审入口](../README.md)

取自本机 v20261224.4 的 `ui/workshop/preset-variables.mjs`。以下是供审阅的文字副本，行号按当日安装文件。只包含程序定义，不含运行时的个人设置。

## 第 1 至 274 行

~~~~text
// HD-STUDIO-PRESET-VARS · 两本变量和抽签位置只属于这一次拼装。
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

const variableName=/^(?:(set|add|get|inc|dec|has|delete|flush)(global)?var(key|index)?|(global)?varexists)$/i;
const trimMarker='\uFDD2trim\uFDD3';

// HD-STUDIO-MACROS · 只向酒馆委托不读写主聊天的内置宏。pick 的原实现会写 chat_id_hash。
const tools=new Set(['space','newline','noop','reverse','roll','random','time','date','weekday','isotime','isodate','datetimeformat','timediff']);
const isolatedNames=['persona','description','personality','scenario','mesexamples','mesexamplesraw','wibefore','wiafter',
  'charpersonality','chardescription','personadescription','charscenario','dialogueexamples','worldinfobefore','worldinfoafter'];
function positionHash(key){
  let h=2166136261;
  for(let i=0;i<key.length;i++)h=Math.imul(h^key.charCodeAt(i),16777619);
  return h>>>0;
}
function choose(name,args,seed){
  const choices=args.length!==1?args:args[0].includes('::')?args[0].split('::').map(x=>x.trim()):
    args[0].split(/(?<!\\),/).map(x=>x.trim().replaceAll('\\,',','));
  const at=name==='pick'?positionHash(seed)%choices.length:Math.floor(Math.random()*choices.length);
  return choices[at]??'';
}
function offline(name,args,raw){
  if(name==='noop')return '';
  if(name==='space'||name==='newline')return (name==='space'?' ':'\n').repeat(/^\d+$/.test(args[0])?Number(args[0]):1);
  if(name==='reverse')return Array.from(args[0]??'').reverse().join('');
  if(name==='random')return choose(name,args);
  if(name==='roll'){
    const m=/^(?:(\d*)d)?(\d+)([+-]\d+)?$/i.exec(args[0]?.trim());
    if(!m||!Number(m[2]))return '';
    let total=Number(m[3]||0);
    for(let i=Number(m[1]||1);i>0;i--)total+=1+Math.floor(Math.random()*Number(m[2]));
    return String(total);
  }
  const now=new Date(),pad=n=>String(n).padStart(2,'0');
  if(name==='isodate')return [now.getFullYear(),pad(now.getMonth()+1),pad(now.getDate())].join('-');
  if(name==='isotime')return pad(now.getHours())+':'+pad(now.getMinutes());
  if(name==='date')return now.toLocaleDateString(undefined,{dateStyle:'long'});
  if(name==='time')return now.toLocaleTimeString(undefined,{timeStyle:'short'});
  if(name==='weekday')return now.toLocaleDateString(undefined,{weekday:'long'});
  return raw;
}

export function macroScope(seed=''){
  return {local:new Map(),global:new Map(),seed:positionHash(seed),position:0};
}

// 酒馆的变量简写会绕过 resolveMacro 直写聊天。逐层检查，简写、未知宏或未解析的外层统一走本地解释。
function isolatedTree(cst,names,expected){
  let count=0;
  function allowed(node){
    const children=node.children;
    if(!children)return true;
    if(children.variableExpr||children.flags)return false;
    if(node.name==='macro'){
      const name=children.macroBody?.[0]?.children['Macro.identifier']?.[0]?.image.toLowerCase();
      if(!names.has(name)&&!variableName.test(name)&&!tools.has(name)&&name!=='pick'&&name!=='trim')return false;
      count++;
    }
    return Object.values(children).every(nodes=>nodes.every(allowed));
  }
  return allowed(cst)&&count===expected;
}

function renderer(title,{lastUserMessage='',lastCharMessage='',lastMessage='',user='作者',char=title,outlets}={},aliases=[],scope=macroScope(title+'\n'+lastUserMessage),escape=false){
  const engine=globalThis.parent?.huodianStudio?.presets?.macros?.();
  const {local,global}=scope;
  const env={dynamicMacros:{},functions:{postProcess:s=>s},names:{user,char,group:''}};
  let seed;
  const names=new Map([
    ['user',user],['char',char],['charifnotgroup',char],['group',char],
    ['lastusermessage',lastUserMessage],['lastcharmessage',lastCharMessage],['lastmessage',lastMessage],
    ...isolatedNames.map(k=>[k,'']),...aliases
  ]);
  function tool(call){
    const name=call.name.toLowerCase(),args=call.args;
    if(name==='pick')return choose(name,args,seed+':'+call.globalOffset);
    const registry=engine?.registry;
    if(tools.has(name)&&registry?.hasMacro?.(name)&&registry.executeMacro){
      const def=registry.getMacro?.(name),source=def?.source;
      if(!source?.isExtension&&!source?.isThirdParty&&!def?.aliasOf){
        try{return registry.executeMacro({...call,name,env});}
        catch{} // 旧版对参数的要求不同，仍按本地写法处理。
      }
    }
    return offline(name,args,call.rawWithBraces);
  }
  function resolve(body,raw,offset,block){
    const name=body.trim().toLowerCase();
    // 梦鲸思客的两处世界书插口只接本岗位指定的资料，不能去主聊天取书。
    const outlet=/^压缩相邻消息::(lora_constant|lora_key)$/.exec(name);
    if(outlet)return outlets?.get?.(outlet[1])??outlets?.[outlet[1]]??'';
    if(names.has(name))return names.get(name)??'';
    if(name.startsWith('//')||/^comment(?:\s|::|$)/.test(name))return '';
    const fn=/^([a-z]+)(?:(?:\s*::|\s+|:\s*)([\s\S]*))?$/i.exec(body.trimStart());
    if(fn&&(variableName.test(fn[1])||fn[1].toLowerCase()==='pick'||tools.has(fn[1].toLowerCase()))){
      const variable=variableName.test(fn[1]);
      let rest=fn[2],at=offset+2+body.length-(rest?.length||0);
      const args=[],rawArgs=[];
      while(rest!==undefined){
        const split=assignmentSplit(rest),arg=split<0?rest:rest.slice(0,split);
        rawArgs.push(arg);
        const value=expand(arg,at);
        args.push(variable?value:value.trim());
        if(split<0)break;
        rest=rest.slice(split+2);
        at+=split+2;
      }
      if(block){
        rawArgs.push(block.text);
        args.push(scoped(block));
      }
      return resolveMacro({name:fn[1],args,rawArgs,rawWithBraces:raw,rawInner:body,globalOffset:offset,flags:{},isScoped:!!block});
    }
    const short=/^([.$])([a-z](?:[\w-]*\w)?)\s*(?:(\+\+|--)|(\+=|-=|==|!=|[><]=?|=|\?\?=?|\|\|=?)\s*([\s\S]*))?$/i.exec(body.trim());
    if(!short)return raw;
    const [,symbol,key,change,assign,value]=short;
    return variable(symbol==='$'?global:local,change||assign||'get',key,()=>expand(value,offset+2+body.lastIndexOf(value)),raw);
  }
  function variable(vars,op,key,read,raw){
    if(!key)return raw;
    const saved=vars.get(key)??'';
    const current=saved.trim()&&!Number.isNaN(Number(saved))?String(Number(saved)):saved;
    if(op==='get')return current;
    if(op==='has')return String(vars.has(key));
    if(op==='delete'||op==='flush'){vars.delete(key);return '';}
    if(op==='=='||op==='!=')return String((current===read())===(op==='=='));
    if(op[0]==='>'||op[0]==='<'){
      const a=Number(current),b=Number(read());
      return String((op[0]==='>'?a>b:a<b)||(op[1]==='='&&a===b));
    }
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
  function scoped(block){
    const value=expand(block.text,block.at);
    return engine?.trimContent?engine.trimContent(value):value.trim();
  }
  // 只配对本层标记。注释、未知宏和未选用的变量分支中的文字不求值。
  function expand(text,offset=0){
    let level=0,start=0,cursor=0,out='';
    const tokens=[],opens=new Map();
    for(const token of text.matchAll(/(?<!\\)\{\{|(?<!\\)\}\}/g)){
      if(token[0]==='{{'){
        if(level++===0)start=token.index;
        continue;
      }
      if(!level||--level)continue;
      const body=text.slice(start+2,token.index),entry={start,end:token.index+2,body};
      tokens.push(entry);
      const key=body.trim().toLowerCase();
      const close=key==='///'?'//':/^\/([a-z]+)$/.exec(key)?.[1];
      if(close){
        const opening=opens.get(close)?.pop();
        if(opening)opening.close=entry;
        continue;
      }
      // 已带完整参数的同名宏不抢外层的结束标记。
      const opening=/^([a-z]+)(?:(?:\s*::|\s+)([\s\S]*))?$/.exec(key);
      const name=key==='//'?key:opening?.[1];
      if(!name||!['//','comment','trim','pick'].includes(name)&&!tools.has(name)&&!variableName.test(name))continue;
      if(opening?.[2]!=null){
        const first=assignmentSplit(opening[2]);
        if(!/^(?:set|add)(?:global)?var(?:key|index)?$/.test(name))continue;
        if(first>=0&&(!/(key|index)$/.test(name)||assignmentSplit(opening[2].slice(first+2))>=0))continue;
      }
      if(!opens.has(name))opens.set(name,[]);
      opens.get(name).push(entry);
    }
    for(const {start,end,body,close} of tokens){
      if(start<cursor)continue;
      out+=text.slice(cursor,start);
      cursor=close?.end??end;
      const block=close?{text:text.slice(end,close.start),at:offset+end}:null;
      const value=/^\s*trim\s*$/i.test(body)?(block?scoped(block):trimMarker):resolve(body,text.slice(start,cursor),offset+start,block);
      out+=escape&&!offset?value.replace(/[.*+?^$()|[\]{}\\/]/g,'\\$&'):value;
    }
    return out+text.slice(cursor);
  }
  // 嵌套参数已由酒馆按原位置求值，不能把其中的作者原话再当作宏或分隔符解析。
  function resolveMacro(macro){
    const {name,args,rawWithBraces}=macro;
    if(name.toLowerCase()==='pick'||tools.has(name.toLowerCase()))return tool(macro);
    const call=variableName.exec(name);
    if(!call){
      if(name.toLowerCase()==='trim')return trimMarker;
      return resolve([name,...args].join('::'),rawWithBraces);
    }
    const op=call[1]?.toLowerCase()||'has',key=args[0]?.trim();
    const vars=call[2]||call[4]?global:local;
    if(!key)return rawWithBraces;
    if(call[3]){
      if(!['get','set'].includes(op)||args.length<(op==='set'?3:2))return rawWithBraces;
      const index=Number.isNaN(+args[1])?args[1]:Number(args[1]);
      try{
        const data=JSON.parse(vars.get(key)??'null')??(typeof index==='number'?[]:{});
        if(op==='get'){
          const value=Object.hasOwn(data,index)?data[index]:'';
          return typeof value==='object'?JSON.stringify(value):String(value);
        }
        Object.defineProperty(data,index,{value:args.slice(2).join('::'),enumerable:true});
        vars.set(key,JSON.stringify(data));
      }catch{} // 无法作为数组或对象读取时不改原值。
      return '';
    }
    if((op==='set'||op==='add')&&args.length<2)return rawWithBraces;
    return variable(vars,op,key,()=>args.slice(1).join('::'),rawWithBraces);
  }
  function render(source,material){
    const text=material?source:source.replace(/<(user|bot|char|group|charifnotgroup)>/gi,(_,name)=>'{{'+(name.toLowerCase()==='bot'?'char':name)+'}}');
    const position=scope.position++;
    if(!text.includes('{{'))return text;
    seed=scope.seed+':'+position+':'+positionHash(text);
    if(!escape&&engine?.parser?.parseDocument&&engine.cstWalker?.evaluateDocument&&engine.trimContent){
      const {cst,errors}=engine.parser.parseDocument(text);
      if(cst&&!errors?.length&&isolatedTree(cst,names,text.match(/\{\{/g).length)){
        return engine.cstWalker.evaluateDocument({text,cst,contextOffset:0,env,resolveMacro,trimContent:engine.trimContent});
      }
    }
    return expand(text);
  }
  // 只收掉模板产生的标记，不再扫描替入的作者原话。
  return (source,material=false)=>render(source,material).replace(/(?:\r?\n)*\uFDD2trim\uFDD3(?:\r?\n)*/g,'');
}

export function macroText(value,chat,scope,escape=false){
  return renderer(chat?.char||'',chat,[],scope,escape)(value);
}
export function materialText(value,cardName='',seed=''){
  return renderer(cardName,{char:cardName},[],macroScope(seed))(value,true);
}
export function expandPresetRows(rows,title,chat,aliases,scope){
  const render=renderer(title,chat,aliases,scope),result=[];
  for(const row of rows){
    if(row.kind!=='text'){result.push(row);continue;}
    const content=render(row.content);
    if(content.trim())result.push({...row,content});
  }
  return result;
}
~~~~
