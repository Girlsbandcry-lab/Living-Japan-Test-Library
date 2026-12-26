// HD-STUDIO-ROUND-CODES · 同一轮补查只追加编号。旧讨论按各自当时的实体身份重读。
import {isOfficialPlaceNumber} from '../../src/place-numbers.js';
import {savedAnswer} from './lead-reply.mjs';
import {sharedDiscussion} from './ledger.mjs';
import {keptTopics} from './discussion.mjs';
import {summaryBlock,summaryWindow} from './discussion-summary.mjs';
import {delivered} from './term-work.mjs';
import {pendingId} from './order-plan.mjs';
import {block} from './prompts.mjs';
import {materialText} from './preset-variables.mjs';

const clean=v=>typeof v==='string'?v.trim():'';
const values=v=>Array.isArray(v)?v:[];
const text=v=>Array.isArray(v)?v.map(clean).filter(Boolean).join('\n'):clean(v);
const paired={'[':']','［':'］','【':'】','（':'）','(':')'};
export function cleanCode(raw){
  const s=clean(raw);
  const code=paired[s[0]]&&paired[s[0]]===s.at(-1)?s.slice(1,-1).trim():s;
  return /^[PERCDTN][1-9]\d*$/i.test(code)?code.toUpperCase():s;
}

const norm=(letter,id)=>letter==='P'?id??'@root':id;
const keyOf=(letter,id,placeId)=>letter.toLowerCase()+':'+(letter==='E'?JSON.stringify([placeId,id]):norm(letter,id));

export function createCodeBook(){
  const counts={P:0,E:0,C:0,D:0,T:0,R:0};
  const byCode=new Map(),byKey=new Map();
  return {
    issue(letter,id,name,{builtin,placeId,sliceId=id}={}){
      id=norm(letter,letter==='E'?sliceId:id);
      const key=keyOf(letter,id,placeId);
      if(byKey.has(key))return byKey.get(key);
      const code=letter+(++counts[letter]);
      byKey.set(key,code);
      byCode.set(code,{code,letter,key,kind:letter,id,name,...(builtin?{builtin:true}:{}),
        ...(letter==='E'?{placeId,sliceId}:{})});
      return code;
    },
    find:(letter,id,placeId)=>byKey.get(keyOf(letter,id,placeId)),
    get:code=>byCode.get(cleanCode(code)),
    values:()=>byCode.values(),
    snapshot(){
      const aliases={},codeMeta={};
      for(const {code,letter,key,...meta} of byCode.values()){
        aliases[code]=meta.id;
        codeMeta[code]=meta;
      }
      return {aliases,codeMeta};
    }
  };
}

function roundNames(snapshot){
  if(snapshot.codeBook)return new Map(Array.from(snapshot.codeBook.values(),r=>[r.code,r.name]));
  const names=new Map(snapshot.sources.map(r=>[r.alias,r.title]));
  for(const row of snapshot.locations){
    names.set(row.alias,row.parts?.at(-1)||row.path);
    for(const piece of values(row.pieces))names.set(piece.alias,piece.entry.title);
  }
  const book=snapshot.book;
  if(book)for(const r of [...book.types,...book.terms])if(book.shown.has(r.alias))names.set(r.alias,r.name||r.sliceLabel||r.title);
  return names;
}

// HD-STUDIO-REFERENCE-PAIRS · 同轮全题优先。尾题须是分隔符后的完整末段，且只有一篇对应。
const referenceTail=title=>title.split(/[_＿:：]/u).at(-1).trim();
export function referenceTitles(names){
  const titles=new Map(),owners=new Map();
  for(const [code,title] of names){
    if(code[0]!=='R'||!title)continue;
    const tail=referenceTail(title);
    const options=tail.length>=2&&tail!==title?[title,tail]:[title];
    titles.set(code,options);
    for(const t of options)owners.set(t,(owners.get(t)||0)+1);
  }
  for(const options of titles.values())if(options.length>1&&owners.get(options[1])!==1)options.pop();
  return titles;
}

const realPrefix=/(?:地下|地上|负|第|国道|省道|县道|都道|市道|区道|町道|村道|府道|维生素|停车场|车库|车位|航站楼|候机楼|展区|出入口|出口|入口|站台|月台|分级|等级|线路|型号|编号|首都高|高速|环状|环线|(?:游戏|试卷|卷子|考卷|习题|题目)(?:里|中)?的?)[ \t]*$/u;
const realSuffix=/^[ \t]*(?:[-.+－—]|[a-zA-Z]|层|楼|栋|座|号|区|馆|室|厅|口|出口|入口|出入口|航站楼|候机楼|站台|月台|车库|停车场|车位|展厅|展区|看台|通道|连廊|线|路|大道|国道|省道|分级|级|禁|教室|讲堂|校舍|番线|环线|高速|炸药|同人展|漫展|班|型|(?:两款|这款|这两款)?游戏)/u;
const exam='(?:JLPT|日语|能力考|考级|备考|考试|通过|合格|证书|水平)';
const examPrefix=new RegExp(exam+'[ \\t-]*$','i'),examSuffix=new RegExp('^[ \\t-]*'+exam,'i');
const referenceBefore=/(?:挂在|挂到|挂入|挂靠|归入|归到|位于|所属|上级|目标|原稿|片号|参考|资料|依据|沿用|保留|核对|引用|查阅|阅读|点读|翻阅|先看|查看|请看|查找|转到|指向|出自|自|从|与|对比|比较|补写|修改|选用|取用|绑定|代号|分类|地点|词条|切片|照|按|参见|详见|(?:^|[，。；、：\s（(])见|以|对照|根据|来自|使用|查|走到|发生在|参照|摘自|据)[：:为是用]?[ \t]*$/u;
const referenceAfter=/^[ \t]*(?:下(?:[，。,.、\s]|$|面|辖)|分类|词条|切片|内容|作为|的|是|为|说明|提到|提及|相邻|不同|相同|指出|记载|记录|包含|对应|所辖)/u;
const sourceAfter=/^[ \t]*(?:[：:《「『“]|(?:里|中|内|原文|往后|以后|之前|之后|所述)|(?:(?:也|都|均|已|有|又|只|还|明确)[ \t]*)*(?:写|说|提|给出|标明|明确|载明|注明|规定|强调|记述|记载|讲|列出|显示|描述|表示|约定|证实|可知))/u;
const rangeAfter=/^[ \t]*(?:至|到|[-‐‑–—－~～])[ \t]*R([1-9]\d*)\b/;
const physicalMeaning=/^[ \t]*(?:是|为|指|表示|代表|属于)(?:一个|一处|第)?(?:停车|车位|航站楼|站台|展厅|展区|出入口|地库|出口|入口|教室|分级|成人分级|线路|国道|日语|楼层|等级)/u;
const groupsByLetter=new Map(Array.from('PERCDTN',letter=>{
  const gap='(?:[ \\t]*[/／、和与及至到‐‑–—－~～-][ \\t]*|[ \\t]+)',token=letter+'[1-9]\\d*';
  return [letter,[new RegExp('(?:\\b'+token+gap+')+$'),new RegExp('^(?:'+gap+token+'\\b)+')]];
}));
const wrapped=Object.entries(paired).map(([open,close])=>'\\'+open+'[ \\t]*[PERCDTNpercdtn][1-9]\\d*[ \\t]*\\'+close);
const tokenPattern=new RegExp([...wrapped,'\\b[PERCDTNn][1-9]\\d*\\b'].join('|'),'g');
const quotes=[['「','」'],['『','』'],['《','》'],['〈','〉'],['“','”']];
function adjacentName(text,name,left=false){
  const matches=s=>left?text.endsWith(s):text.startsWith(s);
  if(matches(name))return name;
  for(const [open,close] of quotes){
    const quoted=open+name+close;
    if(matches(quoted))return quoted;
  }
  return '';
}
function annotatedTitle(tail,name){
  const close=paired[tail[0]];
  if(!close&&!/^[:：]/.test(tail))return;
  const body=tail.slice(1).trimStart(),label=adjacentName(body,name);
  if(!label)return;
  const rest=body.slice(label.length);
  if(close&&!rest.trimStart().startsWith(close))return;
  return {label,length:tail.length-(close?rest.trimStart().length-1:rest.length)};
}
const codeList=(before,after)=>/(?:^|\n)[ \t]*(?:[PERCDTNn][1-9]\d*[ \t]+)*$/.test(before)
  &&/^(?:[ \t]+[PERCDTNn][1-9]\d*)*[ \t]*(?:$|\n|[，。；,;])/.test(after);

// HD-LEAD-PLACE-CONTEXT · 裸 P 也可能是作品简称。每次按原名或方位识别，阅读和重发同判。
function placeNameAt(text,name,left=false){
  if(!name)return '';
  const exact=adjacentName(text,name,left);
  if(exact||!/[·、]/.test(name))return exact;
  const part=left?text.slice(-name.length):text.slice(0,name.length);
  return part.replaceAll('、','·')===name.replaceAll('、','·')?part:'';
}
function barePlace(left,right,name){
  const prefix=left.replace(/[ \t]+$/,''),tail=right.replace(/^[ \t]+/,'');
  const link=tail.match(/^的[ \t]*/)?.[0]||'';
  const beforeName=placeNameAt(prefix,name,true),afterName=placeNameAt(tail.slice(link.length),name);
  if(beforeName||afterName)return {beforeName,afterName,link};
  const note=name&&prefix.match(/[「『《“]([^「『《“」』》”\n]+)[」』》”][ \t]*[（(]$/);
  if(note&&note[1].split(/[/／]/).at(-1).trim()===name&&/^[,，]/.test(tail))
    return {note:true};
  const [previous,next]=groupsByLetter.get('P');
  const before=left.replace(previous,''),rest=right.replace(next,'');
  if(codeList(before,rest)||name&&annotatedTitle(tail,name))return true;
  const after=rest.replace(/^[ \t]+/,'');
  if(/(?:地点|点位|地图|上级|下级|辖区|默认落点|挂在|挂到|挂入|归入|位于|途经|前往|走到|走进|离开|出发地|目的地|发生在|上查|下查|平查)[：:为是用]?[ \t]*$/.test(before))return true;
  if(/^(?:的[ \t]*)?(?:大片区|片区|行政区|街区|上级|下级|下辖|直属|子地点|专属切片|常驻正文|一句话介绍|相邻|位置|方位|坐标|经纬度|路径|分类|下(?:[，。,.、\s]|$|面))/.test(after))return true;
  if(/(?:从|自)[ \t]*$/.test(before)&&/^(?:怎么走|怎么去|步行|坐车|有多远|的路线)/.test(after))return true;
  if(/^(?:内容|是作者所指|在(?:[东西南北左右上下](?:面|侧|边|方|端|$|[，。？！；、,.!?])|中间|里面|外侧)|位于|前往|走到|出发|往[东西南北])/.test(after))return true;
  if(/(?:^|[，。；、,;？?])\s*$/.test(before)&&/^(?:旁边|附近)/.test(after))return true;
  return !!name&&/^的写法/.test(after)&&after.split(/[。！？；\n]/,1)[0].includes(name);
}
function* proseCodes(source,labels,nameFor,refTitles,dialogueRefs){
  let consumed=0;
  const protectedNames=labels.filter(v=>/\b[PERCDTNn][1-9]\d*\b/.test(v));
  for(const match of source.matchAll(tokenPattern)){
    const tag=match[0],at=match.index,end=at+tag.length,code=cleanCode(tag),name=nameFor(code);
    if(!name||at<consumed)continue;
    const temporary=code[0]==='N',bare=code===tag.toUpperCase(),square='[［【'.includes(tag[0]),pos=at+tag.toUpperCase().indexOf(code);
    const cited=code[0]==='R'&&dialogueRefs?.codes.get(code);
    if(protectedNames.some(s=>s.includes(code)&&source.startsWith(s,pos-s.indexOf(code))))continue;
    const left=source.slice(0,at),right=source.slice(end);
    if(dialogueRefs&&code[0]==='P'&&(insideBook(left,right)||square&&!sourceUse(code,tag,left,right,true,name)))continue;
    const place=bare&&code[0]==='P'?barePlace(left,right,name):undefined;
    if(place===false)continue;
    if(place?.note){
      const to=end+right.match(/^[ \t]*[,，][ \t]*/)[0].length;
      yield {code,name,at,end,from:at,to,display:'',note:true};
      continue;
    }
    const usage=cited&&sourceUse(code,tag,left,right);
    if(cited&&!usage&&!codeList(left,right))continue;
    if(usage?.caption&&usage.caption!==name){
      dialogueRefs.turn.studioPriorReferences=true;
      yield {code,at,end,from:at,to:end,caption:true};
      continue;
    }
    const prefix=left.trimEnd(),tail=right.trimStart();
    const short=refTitles?.get(code)?.[1];
    let leftAdjacent=place?.beforeName??adjacentName(prefix,name,true);
    let rightAdjacent=place?.afterName??adjacentName(tail,name);
    if(short&&!leftAdjacent&&!rightAdjacent){
      const l=adjacentName(prefix,short,true),r=adjacentName(tail,short);
      if(l!==short)leftAdjacent=l;
      if(r!==short)rightAdjacent=r;
    }
    // 裸码后的名称必须与原名相同且括号成对。保留 C3（展区）、C3（其他分类）等真实写法。
    const matchTitle=annotatedTitle(tail,name)||(short&&annotatedTitle(tail,short));
    const label=matchTitle?.label||'',labelEnd=label?source.length-tail.length+matchTitle.length:end;
    if(!label&&paired[tail[0]]&&bare&&!temporary&&right===tail)continue;
    if(cited)dialogueRefs.turn.studioPriorReferences=true;
    if(!square&&labelEnd===end&&(bare||!leftAdjacent&&!rightAdjacent)){
      // “地下 P1 / P2”“T1、T2 航站楼”按组识别。内容仅在常见分级号后是保护词。
      const [previous,next]=groupsByLetter.get(code[0]);
      const before=left.replace(previous,''),after=right.replace(next,'');
      const list=codeList(before,after);
      if(!cited&&!list&&(realPrefix.test(before)||realSuffix.test(after)||physicalMeaning.test(after)||/^R(?:15|16|18|21)$/.test(code)&&/^[ \t]*(?:内容|作品)/.test(after)))continue;
      const range=bare&&code[0]==='R'&&right.match(rangeAfter);
      if(range&&nameFor('R'+range[1])){
        consumed=end+range[0].length;
        yield {code,from:at,to:consumed,range:'当时第'+code.slice(1)+'至'+range[1]+'条资料'};
        continue;
      }
      if(temporary&&bare&&(examPrefix.test(before)||examSuffix.test(after)))continue;
      const sourceRef=code[0]==='R'&&(sourceAfter.test(after)
        ||/(?:^|[\s，。；、：,;（(])$/.test(before)&&/^[ \t]*(?:$|[，。；、,;）)])/.test(after));
      if(bare&&!temporary&&!list&&!leftAdjacent&&!rightAdjacent&&!referenceBefore.test(before)&&!referenceAfter.test(after)&&!sourceRef&&!cited&&!place)continue;
    }
    // HD-LEAD-DIALOGUE-REFS · 旧问答按当时身份只换号。原句有题名且发生了改名，才连题名一起更新。
    if(cited?.code&&(cited.current===name||!leftAdjacent&&!rightAdjacent&&!label)){
      yield {code,from:at,to:end,at,end};
      continue;
    }
    const from=leftAdjacent?prefix.length-leftAdjacent.length:at;
    const to=rightAdjacent?source.length-tail.length+(place?.link?.length||0)+rightAdjacent.length:labelEnd;
    let display=leftAdjacent||rightAdjacent||label||name;
    if(short&&!display.includes(name))display=display.replace(short,()=>name);
    yield {code,name,display,at,end,leftAdjacent:!!leftAdjacent,rightAdjacent:!!rightAdjacent,from,to};
  }
}
// HD-WORK-CITED-HEAD · 只合并工作栏分句起首的“唯一题头资料[R号]”，不把题头当查阅别名。
function citedHeads(titles){
  const heads=new Map(),owners=new Map();
  for(const [code,[title]] of titles){
    const head=title.split(/[_＿:：]/u,1)[0].trim();
    for(const part of new Set([title,head,referenceTail(title)]))owners.set(part,(owners.get(part)||0)+1);
    if(head.length>=2&&head!==title)heads.set(code,head);
  }
  for(const [code,head] of heads){
    if(owners.get(head)!==1||owners.has(head+'资料'))heads.delete(code);
    else heads.set(code,head+'资料');
  }
  return heads;
}
function replaceCodes(source,labels,nameFor,render,refTitles,heads,dialogueRefs){
  let result='',start=0,previous='';
  for(const token of proseCodes(source,labels,nameFor,refTitles,dialogueRefs)){
    if(token.to<=start)continue;
    // 同一名称两头都标了同一个号，只计算一次。
    if(token.from<start&&token.code===previous){start=token.to;continue;}
    let from=token.from;
    const head=heads?.get(token.code);
    if(head&&from===token.at&&token.to===token.end&&'[［【'.includes(source[from])){
      const left=source.slice(0,from).replace(/[ \t　]+$/u,''),at=left.length-head.length;
      if(at>=start&&left.endsWith(head)&&/(?:^|[，,。！？；;：:\n])[ \t]*$/u.test(left.slice(0,at)))from=at;
    }
    result+=source.slice(start,from);
    result+=token.range||render(token,result.length);
    start=token.to;
    previous=token.code;
  }
  return result+source.slice(start);
}

// HD-STUDIO-ORDER-NAMES · N 号只在原单中有效。沿用工作项身份，区分同名、异单和作者手写的文字。
const pendingTitle=j=>clean(j?.op==='category'&&j.term?.typeName||j?.name||j?.名称||j?.表面名||j?.标题||j?.分类名称);
function pendingNames(rows){
  const declared=new Map(),duplicate=new Set();
  for(const j of rows){
    const code=cleanCode(j?.tempCode||j?.暂代号);
    if(!/^N[1-9]\d*$/.test(code))continue;
    if(declared.has(code))duplicate.add(code);
    declared.set(code,{jobId:j.id,name:pendingTitle(j)});
  }
  for(const code of duplicate)declared.delete(code);
  return declared;
}
function namedAnswer(source,rows){
  const pending=pendingNames(rows);
  if(!pending.size)return source;
  return replaceCodes(source,rows.map(pendingTitle),code=>pending.get(code)?.name,t=>t.display);
}

// HD-STUDIO-FIELD-CITATIONS · 只查山雀自动填给写手的字段。另一篇的题名和题号明确冲突时请作者核对。
export function checkJobCitations(snapshot,rows){
  const names=roundNames(snapshot),pending=pendingNames(rows);
  const refTitles=referenceTitles(names),titles=new Set();
  for(const [name] of refTitles.values()){
    titles.add(name);
    const tail=referenceTail(name);
    if(tail.length>=2)titles.add(tail);
  }
  const labels=[...names.values(),...rows.map(pendingTitle)].filter(s=>s&&/\b[PERCDTNpercdtn][1-9]\d*\b/.test(s));
  return (...fields)=>{
    for(const value of fields){
      const s=text(value);
      for(const token of s.matchAll(tokenPattern)){
        const code=cleanCode(token[0]),i=token.index,end=i+token[0].length;
        if(labels.some(title=>title.includes(token[0])&&s.startsWith(title,i-title.indexOf(token[0]))))continue;
        if(!pending.has(code)&&!names.has(code)){
          if(/^[\[【［]/u.test(token[0]))throw Error('写作说明中的 '+code+' 不在本单，请核对编号');
          continue;
        }
        if(code[0]!=='R')continue;
        const left=s.slice(0,i).trimEnd(),right=s.slice(end).trimStart();
        const matches=title=>adjacentName(left,title,true)||adjacentName(right,title)||annotatedTitle(right,title);
        if(refTitles.get(code)?.some(matches))continue;
        for(const title of titles){
          if(!title)continue;
          const leading=adjacentName(left,title,true),trailing=adjacentName(right,title);
          const quoted=leading&&leading!==title||trailing&&trailing!==title;
          const header=trailing===title&&/^[\[【［]/u.test(token[0])&&/^(?:$|[\s。！？，、；])/u.test(right.slice(title.length));
          if(quoted||header||annotatedTitle(right,title))
            throw Error('写作说明中的 '+code+' 与题名不一致，请核对出处');
        }
      }
    }
  };
}

// 用同一段匹配同时处理前置、后置标签和独立短码，自动生成的资料标题单独标记。
export function namedFields(snapshot,rows){
  const names=roundNames(snapshot),pending=pendingNames(rows);
  const refTitles=referenceTitles(names),heads=citedHeads(refTitles),refs=new Map(snapshot.sources.map(r=>[r.alias,r]));
  const labels=[...names.values(),...rows.flatMap(r=>[pendingTitle(r),r?.名称,r?.表面名,r?.标题,r?.分类名称].map(clean))];
  return (value,mentions,field)=>{
    const source=text(value),parts=[],targets=[];
    const result=replaceCodes(source,labels,code=>pending.get(code)?.name||names.get(code),({code,name,display},at)=>{
      const ref=mentions&&refs.get(code),jobId=mentions&&pending.get(code)?.jobId;
      if(!ref&&!jobId)return display;
      at+=display.indexOf(name);
      const hidden=ref&&field!=='text'&&field!=='open'&&(ref.scope==='仅统筹'||ref.scope==='lead');
      const shown=hidden?'内部参考':name;
      if(ref)parts.push({id:ref.id,at,end:at+shown.length});
      else targets.push({jobId,at,end:at+shown.length});
      return hidden?display.replace(name,shown):display;
    },refTitles,mentions&&['request','basis','brief','lengthBrief'].includes(field)?heads:undefined);
    if(parts.length||targets.length)mentions[field]={text:result,parts,...(targets.length?{targets}:{})};
    return result;
  };
}

// 名称长度变化时一并移动同栏资料标题的位置，先后改名也始终从上次自动生成的文本开始。
function renamed(mark,value,names){
  if(!mark?.targets?.length||value!==mark.text)return;
  const parts=[],targets=[];
  let result='',from=0;
  for(const part of [...mark.parts,...mark.targets].sort((a,b)=>a.at-b.at)){
    result+=value.slice(from,part.at);
    const at=result.length;
    result+=names.get(part.jobId)||value.slice(part.at,part.end);
    (part.jobId?targets:parts).push({...part,at,end:result.length});
    from=part.end;
  }
  result+=value.slice(from);
  return result===value?undefined:{text:result,parts,targets};
}
export function refreshNames(p,s,rows=s?.rows||[]){
  const notes=p.notes||[],names=new Map();
  for(const row of [...notes.flatMap(n=>n.jobs||[]),...p.jobs||[],...rows]){
    const id=row.id||row.key,name=pendingTitle(row);
    if(id&&name)names.set(id,name);
  }
  if(!names.size)return;
  function update(row,key,object=row,field=key,marks=row.refMentions,value=object[field]){
    if(row.revisions?.includes(key)||row.recent?.includes(key))return;
    const mark=renamed(marks?.[key],value,names);
    if(!mark)return;
    marks[key]=mark;
    object[field]=mark.text;
  }
  function jobs(list,common){
    const source=common?.instruction;
    for(const j of list){
      for(const key of ['brief','basis','lengthBrief','request']){
        if(key==='request'&&common)update(j,key,common,'instruction',j.refMentions,source);
        else update(j,key);
      }
    }
  }
  if(s){jobs(rows,s);return;}
  jobs((p.jobs||[]).filter(j=>!delivered(j)));
  for(const n of notes){
    if(n.status==='lead'){
      jobs(values(n.jobs).filter((_,i)=>!n.added?.includes(i)),n);
      update(n,'text',n,'decision',n.decisionMentions);
      update(n,'open',n,'open',n.decisionMentions);
    }else if(n.status==='decision'){
      update(n,'text');
      update(n,'open');
    }
  }
}

// 已有编号只隐藏名称后方的标记，同单临时编号直接换成当时的名称。原件不动。
export function answerForDisplay(reply,snapshot){
  return displayedNames(reply,roundNames(snapshot));
}
function displayedNames(reply,names,showSources=false){
  const source=namedAnswer(reply.text,reply.jobs);
  const fullNames=new Set([...names.values(),...reply.jobs.map(j=>j.name)]);
  let out='',start=0;
  for(const match of source.matchAll(tokenPattern)){
    const tag=match[0],code=cleanCode(tag),name=names.get(code);
    if(showSources&&/^[RP]/.test(code))continue;
    if(!name||!paired[tag[0]])continue;
    const left=source.slice(start,match.index).trimEnd();
    const title=adjacentName(left,name,true);
    if(!title||fullNames.has(title+tag))continue;
    out+=left;
    start=match.index+tag.length;
  }
  return out+source.slice(start);
}

// HD-LEAD-SOURCE-NUMBER · 作者只看这封回件的编号对照，原答、摘要和跨轮重读仍各用原件。
const insideBook=(left,right)=>/《[^《》\n]*$/.test(left)&&/^[^《》\n]*》/.test(right);
function sourceUse(code,tag,left,right,forDisplay=false,placeName){
  if(code[0]==='P'&&code===tag&&!barePlace(left,right,placeName))return false;
  const [previous,next]=groupsByLetter.get(code[0]);
  left=left.replace(previous,'');right=right.replace(next,'');
  // HD-LEAD-QUOTED-REF · 只认《【R号】题字》和《【R号》；题字可能是错引，不拿它替换资料。
  if(insideBook(left,right)){
    if(code[0]!=='R')return false;
    const before=left.slice(0,left.lastIndexOf('《')),end=right.indexOf('》');
    const caption=right.slice(0,end).trim();
    const marked=caption&&/《[ \t]*$/.test(left)&&/^[【［\[]/.test(tag);
    const incomplete=!caption&&/《[ \t]*[【［\[][ \t]*$/.test(left)&&code===tag;
    if(!marked&&!incomplete)return false;
    const after=caption||right.slice(end+1).trimStart();
    if(/(?:国道|省道|路线|线路|路牌|公路|分级)[ \t]*$/.test(before)||/^(?:号线|线路|公路|国道|高速|环线|路牌)/.test(after))return false;
    if(/^R(?:15|16|18|21)$/.test(code)&&/^(?:分级|级|禁|内容|作品|成人|限制级)/.test(after))return false;
    return caption?{caption}:true;
  }
  if(code[0]==='P'&&placeName&&/^[【［\[]/.test(tag)
    &&(adjacentName(left.trimEnd(),placeName,true)||adjacentName(right.trimStart(),placeName)))return true;
  if(realPrefix.test(left)&&!/编号[ \t]*$/.test(left)||physicalMeaning.test(right))return false;
  if(forDisplay&&code[0]==='P'&&/^[ \t]*(?:号[ \t]*)?(?:停车场|停车位|车位|车库|航站楼|站台|番线|线路)/.test(right))return false;
  if(forDisplay&&/^R(?:15|16|18|21)$/.test(code)){
    if(/^[ \t]*(?:分级|级|禁|内容|作品|成人|限制级)/.test(right))return false;
    if(code===tag&&!referenceBefore.test(left)&&!referenceAfter.test(right)&&!sourceAfter.test(right))return false;
  }
  const punctuation=/^[ \t]*(?:\.(?![A-Za-z0-9])|[—－])/.test(right);
  if(code===tag&&(realSuffix.test(right)&&!punctuation||/^R(?:15|16|18|21)$/.test(code)&&/^[ \t]*(?:内容|作品)/.test(right)
    ||/^[ \t]*(?:君|酱|先生|女士|小姐|同学|老师|学长|学姐|前辈|桑|公路|高速)/.test(right)
    ||/(?:名字|姓|叫做?|昵称|人名|路线|公路|路牌|车次)[是为：: ]*$/.test(left)))return false;
  return true;
}
export function* sourceNumbers(text,table,names=[]){
  const labels=names.filter(s=>/\b[RP][1-9]\d*\b/.test(s));
  for(const m of text.matchAll(tokenPattern)){
    const code=cleanCode(m[0]);
    if(!/^[RP]/.test(code)||!table[code])continue;
    const at=m.index+m[0].toUpperCase().indexOf(code);
    if(labels.some(s=>s.includes(code)&&text.startsWith(s,at-s.indexOf(code))))continue;
    const r=table[code],place=code[0]==='P'&&(r.parts?.at(-1)||r.title||r.name);
    if(!sourceUse(code,m[0],text.slice(0,m.index),text.slice(m.index+m[0].length),true,place))continue;
    yield {code,at,end:at+code.length};
  }
}
export function answerSources(reply,sources,locations=[]){
  if(!/[RP][1-9]/i.test(reply.text))return;
  const rows=Object.fromEntries([...sources,...locations].map(r=>[r.alias,r])),used={};
  const labels=sources.flatMap(r=>[r.title,r.book]).concat(locations.flatMap(r=>r.parts),values(reply.jobs).map(pendingTitle));
  for(const {code} of sourceNumbers(reply.text,rows,labels)){
    const r=rows[code];
    if(code[0]==='P'){
      const title=r.parts?.at(-1),path=r.path;
      if(title)used[code]={title,path};
      continue;
    }
    const book=clean(r.book);
    used[code]={title:r.title,...(book?{book}:{}),...(r.originKind?{originKind:r.originKind}:{}),
      view:r.indexed?'仅目录':r.excerpt?'节选':r.body?'全文':'无正文'};
  }
  if(Object.keys(used).length)return used;
}
export function answerCopy(n,records=[]){
  const text=n.displayText??n.text;
  if(typeof n.text!=='string'||!/[RP][1-9]/i.test(n.text))return {text};
  const stored=n.usedSources||(n.receipt&&records.find(r=>r.id===n.receipt&&r.role==='lead')?.usedSources);
  const meta=Object.entries(n.codeMeta||{}).filter(([,r])=>r?.name);
  const names=new Map(meta.map(([k,r])=>[k,r.name]));
  const table=Object.fromEntries(meta.filter(([k,r])=>k[0]===r.kind&&(r.kind==='P'||!stored&&r.kind==='R'))
    .map(([k,r])=>[k,{title:r.name}]));
  Object.assign(table,stored);
  const jobs=values(n.jobs),labels=[...names.values(),...jobs.map(pendingTitle)];
  const usedSources={};
  for(const {code} of sourceNumbers(n.text,table,labels))usedSources[code]=table[code];
  if(!Object.keys(usedSources).length)return {text};
  const original={text:n.text,jobs};
  const restore=n.displayText!=null&&names.size&&displayedNames(original,names)===n.displayText;
  return {text:restore?displayedNames(original,names,true):text,usedSources};
}
export function receiptForReading(record,notes){
  if(record.role!=='lead'||!record.id||!record.reply||record.codeMeta)return record;
  const same=n=>n.status==='lead'&&n.receipt===record.id;
  const active=notes.filter(same);
  if(active.length)return active.length===1&&active[0].codeMeta?{...record,codeMeta:active[0].codeMeta}:record;
  if(record.usedSources)return record;
  const old=notes.flatMap(n=>values(n.versions)).flatMap(v=>values(v.lines)).filter(same);
  if(old.length!==1)return record;
  const {usedSources,codeMeta}=old[0];
  return usedSources?{...record,usedSources}:codeMeta?{...record,codeMeta}:record;
}

// 只查已存在的对象，不因重读旧话而展开目录或发新号。
function historyInventory(env,p,book){
  const rows=env.current(p);
  const byId=rows=>new Map(values(rows).map(r=>[r.id,r]));
  const places=byId(rows),types=byId(p.materials?.types),terms=byId(p.materials?.terms),refs=byId(p.refs);
  const entries=new Map();
  for(const place of rows)for(const entry of values(place.exclusiveEntries)){
    if(!entry.id||entry.withdrawn||entry.stateOnly)continue;
    if(!entries.has(entry.id))entries.set(entry.id,[]);
    entries.get(entry.id).push({placeId:place.id,entry});
  }
  const missing={P:'原地点',E:'原切片',C:'原分类',D:'原目录',T:'原词条',R:'原资料'};
  return ({kind,id,name,builtin,placeId,sliceId})=>{
    id=norm(kind,id);
    let row;
    if(kind==='T'&&terms.get(id)?.kind==='category'){
      kind='C';
      id=terms.get(id).typeId;
    }
    if(kind==='P')row=places.get(id)||env.basePlace?.(id);
    if(kind==='C')row=types.get(id)||env.typeById?.get(id);
    if(kind==='T')row=terms.get(id);
    if(kind==='R')row=refs.get(id);
    if(kind==='E'){
      id=sliceId??id;
      const all=entries.get(id)||[];
      if(placeId===undefined&&all.length>1)return {name:name||missing.E,value:name||missing.E};
      if(placeId===undefined)placeId=all[0]?.placeId;
      row=all.find(r=>r.placeId===placeId)?.entry;
    }
    const code=book.find(kind,id,placeId);
    const live=builtin||row||kind==='P'&&(id==='@root'||isOfficialPlaceNumber(id));
    const current=book.get(code)?.name||row?.sliceLabel||row?.name||row?.title||name||missing[kind];
    name=name||current;
    const suffix=code?'['+code+']':!live?'（已移除）':kind==='R'&&!row?.selected?'（本轮未启用）':'';
    return {name,current,code,suffix,value:current+suffix};
  };
}
// HD-STUDIO-HISTORY-TITLES · 仅在这封信里更新自动填入的资料题名。按原位置倒序替换，新号不再当作旧号读取。
export function historyFields(env,p,book){
  const inventory=historyInventory(env,p,book);
  function read(row,key,value=row[key],legacy){
    const mark=(row.status==='lead'?row.decisionMentions:row.refMentions)?.[key];
    if(row.revisions?.includes(key)||row.recent?.includes(key))return value;
    if(!mark)return legacy?legacy(value):value;
    if(mark.text!==value)return value;
    let out=value;
    const parts=values(mark.parts);
    for(let i=parts.length-1;i>=0;i--){
      const {id,at,end}=parts[i],name=value.slice(at,end);
      if(!id||name==='内部参考')continue;
      const {current,suffix}=inventory({kind:'R',id,name});
      const after=quotes.some(([l,r])=>value[at-1]===l&&value[end]===r)?end+1:end;
      const rest=out.slice(after);
      out=out.slice(0,at)+current+value.slice(end,after)+(rest.trimStart().startsWith(suffix)?'':suffix)+rest;
    }
    return out;
  }
  return {inventory,read};
}
function historyReader(n,inventory){
  const codes=new Map();
  for(const code of new Set([...Object.keys(n.aliases||{}),...Object.keys(n.codeMeta||{})])){
    const meta=n.codeMeta?.[code]||{kind:code[0],id:n.aliases[code]};
    if(meta.id===undefined)continue;
    codes.set(code,inventory(meta));
  }
  const labels=[...Array.from(codes.values(),r=>r.name),...values(n.jobs).map(j=>j.name)];
  const titles=referenceTitles(new Map([...codes].map(([k,v])=>[k,v.name])));
  function remap(source,turn){
    if(Array.isArray(source))source=text(source);
    if(!source||!codes.size)return source;
    return replaceCodes(source,labels,code=>codes.get(code)?.name,({code,display,from,to,at,end,leftAdjacent,rightAdjacent,caption,note})=>{
      const known=codes.get(code),suffix=known.suffix??'';
      if(note)return known.code?known.code+source.slice(end,to):'';
      const reference=turn&&code[0]==='R';
      if(reference&&known.code&&from===at&&to===end){
        const tag=source.slice(at,end);
        return known.code===code?tag:tag.replace(/R[1-9]\d*/i,known.code);
      }
      if(reference&&!known.code){
        if(caption)return suffix?source.slice(at,end).replace(/R[1-9]\d*/i,'资料'+suffix.slice(1,-1)):'';
        const original=n.codeMeta?.[code]?.name?display:'原资料';
        return original+(source.slice(to).trimStart().startsWith(suffix)?'':suffix);
      }
      const relabel=s=>{
        if(!known.current||known.current===known.name)return s;
        if(code[0]==='P'&&!s.includes(known.name))return known.current;
        return s.replace(known.name,()=>known.current);
      };
      if(!known.code&&source.slice(to).trimStart().startsWith(suffix))return relabel(display);
      if(!known.code||leftAdjacent===rightAdjacent)return relabel(display)+suffix;
      const gap=leftAdjacent?source.slice(from,at).match(/\s*$/u)[0]
        :code[0]==='P'&&rightAdjacent?source.slice(end,to-display.length):source.slice(end,to).match(/^\s*/u)[0];
      return leftAdjacent?relabel(display)+gap+suffix:suffix+gap+relabel(display);
    },titles,undefined,turn&&{turn,codes});
  }
  return remap;
}

// 只带当前分支的确认摘要和之后的问答。拍板另列，拟单留在原讨论里。
export function historyMessages(env,p,question,codeBook,fields=historyFields(env,p,codeBook)){
  const {summary,notes}=summaryWindow(p),rows=[];
  if(summary)rows.push({role:'system',label:'此前讨论摘要',content:summaryBlock(summary.text)});
  const {inventory,read}=fields;
  for(const {decision,source,open} of keptTopics(p)){
    const text=decision.open!=null?read(decision,'open'):read(source,'open',open,historyReader(source,inventory));
    rows.push({role:'system',label:'作者保留的待定',content:block('作者保留的待定',text)});
  }
  const discussion=sharedDiscussion({...p,notes});
  const questions=discussion.filter(n=>n.status==='question');
  const readers=new Map();
  for(const a of discussion){
    if(a.status!=='lead')continue;
    const remap=historyReader(a,inventory);
    readers.set(a,remap);
    const paired=questions.filter(q=>a.questionId?a.questionId===q.id:a.receipt&&a.receipt===q.receipt);
    if(paired.length===1)readers.set(paired[0],remap);
  }
  for(const n of discussion){
    if(n.status==='memo'){
      rows.push({role:'system',label:'作者手记 · 供讨论',content:block('作者手记',materialText(n.text))});
    }else if(n.status==='question'){
      const row={role:'user',label:'此前提问'};
      row.content=readers.get(n)?.(n.text,row)??n.text;
      rows.push(row);
    }else{
      const answer=savedAnswer(n.codeMeta||n.aliases?{...n,displayText:undefined}:n,p.outgoing);
      if(!answer)continue;
      const row={role:'assistant',label:'统筹答复'};
      row.content=readers.get(n)(namedAnswer(answer,values(n.jobs)),row);
      rows.push(row);
    }
  }
  return rows;
}
