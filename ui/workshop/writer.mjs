// HD-STUDIO-WRITER · 只按本单序号、原定栏位和本项依据收发。
import {buildMessages,promptFor,indent,referenceLines} from './prompts.mjs';
import {exampleIntro} from './lead-reply.mjs';
import {isSlice,opLabels as operations} from './ledger.mjs';
import {isTerm,termColumns,writerRole} from './term-work.mjs';

const oldDefault='按已确认的归属和资料，逐处写一句话介绍和常驻正文。只写稳定的地点设定，资料不足的地方单独列出。';
const fields={'一句话介绍':'summary','常驻正文':'body','切片正文':'sliceBody'};
function columns(j){
  if(isTerm(j))return [termColumns[j.op]];
  if(j.op&&!Object.hasOwn(operations,j.op))throw Error('请核对「'+j.name+'」要写的内容。');
  const names=j.wanted??(isSlice(j)?['切片正文']:[!j.summary&&'一句话介绍',!j.body&&j.level!=='pass'&&'常驻正文'].filter(Boolean));
  if(!names.length||names.some(s=>!Object.hasOwn(fields,s)||(s==='切片正文')!==isSlice(j)))
    throw Error('「'+j.name+'」的待填栏和任务不一致，请先核对。');
  return names;
}
const styleFor=(j,name)=>name==='切片正文'?'slice':name==='一句话介绍'?'summary':j.level==='main'?'main':'regular';
// HD-STUDIO-LENGTH · 栏名和局部描写不抵消篇幅。只替换作者另有要求的栏。
const fieldWords='一句话介绍|简介|介绍|常驻(?:正文)?|(?:专属)?切片(?:正文)?|正文';
const numerals='[0-9０-９一二三四五六七八九十百千两几多]';
const lengthLabel=new RegExp(fieldWords+'|每片|骨架','g');
const lengthBreak=new RegExp(String.raw`[，,；;。/、\s]+(?=${fieldWords})|(?<=[字句行段])(?=(?:${fieldWords})(?:约|最多|为|共|写)?${numerals})`);
const lengthHint=new RegExp(String.raw`${numerals}+[余来个自然\s]*[段字句行](?=\s*(?:的\s*)?((?:全局|全馆|整体)?(?:动线)?骨架|${fieldWords})|$|[\s，,。；;、/！!？?）)]|左右|以内|以上|以下|上下|为宜|即可|就够|为限)|(?:篇幅|字数)(?:不限|自定|不拘)|不限(?:篇幅|字数)|不计字数`);
const lengthColumn=label=>label.includes('切片')||label==='每片'?'切片正文':/介绍|简介/.test(label)?'一句话介绍':'常驻正文';
function lengths(j,config,common){
  if(isTerm(j)){
    if(j.lengthBrief)return j.lengthBrief;
    if(lengthHint.test(j.brief||'')||lengthHint.test(common||''))return '';
    if(j.op==='nature')return j.baseTitle||j.conditionLabel?'单段，1～3 句，约 35～110 字':'一段，1～2 句';
    if(j.op==='event')return '1～3 段，共 80～320 字';
    return j.baseTitle?'1～2 短段，60～160 字':j.folder?'2～3 短段，120～240 字':'1～3 段，120～350 字';
  }
  const custom=new Set(),lines=[];
  for(const [source,direct] of [[j.lengthBrief,true],[j.brief,false],[common,false]]){
    if(!source?.trim())continue;
    const phrases=direct?[source.trim()]:source.trim().split(/[；;。\n]+|[，,]\s*(?=(?:作者(?:给定|要求|指定|希望|规定)?(?:的)?)?(?:篇幅|字数|骨架|全文|每片))/);
    for(const sentence of phrases)for(const phrase of sentence.split(lengthBreak)){
      const hint=phrase.match(lengthHint);
      if(!direct&&!hint)continue;
      const prefix=phrase.slice(0,hint?.index);
      if(!direct&&!hint?.[1]&&/(?:刻|题|印|绣|写着|写有)[有着了上]?\s*$/.test(prefix))continue;
      const labels=hint?.[1]?[hint[1]]:prefix.match(lengthLabel)||[];
      const scope=labels.length?labels.map(lengthColumn):!direct&&j.wanted.includes('常驻正文')?['常驻正文']:j.wanted;
      if(!scope.some(name=>j.wanted.includes(name)))continue;
      for(const name of scope)custom.add(name);
      if(direct)lines.push(phrase);
    }
  }
  for(const name of j.wanted){
    if(custom.has(name))continue;
    const length=config.styles?.[styleFor(j,name)]?.length;
    if(length)lines.push(j.wanted.length>1?name+' '+length:length);
  }
  return lines.join('\n');
}
function itemLines(j,config,common,shared,confirmation){
  const path=[...j.path,...(isSlice(j)?['专属切片']:[]),...(isTerm(j)&&j.path.at(-1)===j.name?[]:[j.name])];
  const lines=[j.code+'  '+path.join(' › ')+'  ·  '+(isTerm(j)?j.action:operations[j.op||'place'])];
  const add=(label,value)=>{
    if(!value)return;
    lines.push(indent(label+(/\n/.test(value)?'\n'+indent(value):'  '+value)));
  };
  if(isTerm(j)){
    add('本项用途',j.kind);
    add('适用条件',j.conditionLabel);
    add(j.op==='category'?'场内词':'激活词',j.keywords?.join('、'));
    add('写入范围',(j.baseTitle?'只写这一片相对原稿多出的内容':'只写本条。内部编号和条件字段不写入正文')+
      (j.op==='event'?'。活动正文自然写明已给定的举办时间和场地，未指定的不编造。预热只写筹备。':''));
  }else if(isSlice(j)){
    add('写入范围',j.op==='editSlice'?'只改这一片的正文，保留其他内容':'只增这一片，所属地点原有内容不改');
    add('场内词',j.keywords?.join('、'));
    add('条件',j.conditionLabel);
  }else{
    add('点位分类',j.kind);
    if(j.wanted.includes('常驻正文'))add('常驻写法',j.level==='main'?'主舞台':'常去');
  }
  add('待填栏',[...(confirmation?['确认条件（照抄交稿样式）']:[]),...j.wanted].join('、'));
  if(!shared.existing)add('已有内容',j.existing);
  if(!j.existing){
    if(!j.wanted.includes('一句话介绍'))add('保留介绍',j.summary);
    if(!j.wanted.includes('常驻正文'))add('保留正文',j.body);
  }
  if(!shared.basis)add('已核对的依据',j.basis);
  add('本项要点',j.brief);
  if(!shared.length)add('篇幅',lengths(j,config,common));
  return '<工作项>\n'+indent(lines.join('\n'))+'\n</工作项>';
}
export function writingMessages(inputs,codes,config){
  const items=inputs.items.filter(t=>codes.includes(t.code)).map(j=>({...j,wanted:columns(j)}));
  const first=items[0];
  if(!first||items.some(t=>t.realmId!==first.realmId||t.realm!==first.realm))throw Error('请按各自的世界和历法分别派发。');
  if(items.some(t=>t.group!==first.group||JSON.stringify(t.sources)!==JSON.stringify(first.sources)||JSON.stringify(t.facts)!==JSON.stringify(first.facts)))
    throw Error('这些项目附带的资料或拍板不同，请分开发送。');
  const role=writerRole(first);
  if(items.some(t=>writerRole(t)!==role))throw Error('不同写手的任务需要分别派发。');
  config=config?.writers?.[role]?.prompt??config??promptFor(role);
  const variants=isTerm(first)?new Set():new Set(items.flatMap(j=>j.wanted.map(name=>styleFor(j,name))));
  if([...variants].some(k=>k!=='summary'))variants.add('scene');
  const common=inputs.instruction===oldDefault?'':inputs.instruction;
  const same=fn=>items.length>1&&items.every(j=>fn(j)===fn(first))?fn(first):'';
  const shared={basis:same(j=>j.basis),existing:same(j=>j.targetId)?same(j=>j.existing):'',
    length:same(j=>lengths(j,config,common))};
  const parents=(inputs.parents||[]).flatMap(parent=>{
    const included=parent.codes.filter(code=>codes.includes(code));
    const text=[parent.name,parent.summary,parent.body].filter(Boolean).join('\n');
    return included.length?['直属上级背景 · 仅供 '+included.join('、')+' 衔接\n'+indent(text)]:[];
  });
  const list=[...parents,shared.existing&&'所属地点已有内容\n'+indent(shared.existing),shared.basis&&'共同依据\n'+indent(shared.basis),
    shared.length&&'每项篇幅\n'+indent(shared.length),...items.map(j=>itemLines(j,config,common,shared,inputs.confirmations?.[j.code]))].filter(Boolean);
  const missing=role==='write'?'未定的场景按本单创作。仅关键约定缺失或冲突且无法完成时':'关键依据不足时';
  const labels=items.some(j=>j.wanted.includes('一句话介绍'))?'原样保留下方每个序号、栏名和结束行，只在相应栏名的冒号后填内容。有「一句话介绍」栏时务必保留「一句话介绍」五个字，不能简称。':'按下列顺序逐项核对并填写。';
  const finish=labels+missing+'这一项中间只交“缺料：具体原因”。写完最后一个结束行立即收笔。\n\n'+
    items.map(j=>{
      const confirmation=inputs.confirmations?.[j.code];
      return ['【'+j.code+'】',...(confirmation?['确认条件：'+JSON.stringify(confirmation)]:[]),
        ...j.wanted.map(s=>s+'：'),'【'+j.code+' 完】'].join('\n');
    }).join('\n\n');
  return buildMessages(role,{
    世界与历法:[first.realm,inputs.goal&&'作者创作意向 · 理解整体设定，范围以本单为准\n'+indent(inputs.goal)].filter(Boolean).join('\n'),
    工作要求:common,已拍板:(first.facts||[]).join('\n'),
    随单资料:referenceLines(first.sources||[]),清单:list.join('\n\n')
  },config,{name:isTerm(first)?undefined:items.every(isSlice)?'专属切片写手':variants.size===1&&variants.has('summary')?'一句话介绍写手':'地点写手',
    styles:[...variants],finish});
}

// HD-STUDIO-PROSE-LINES · 正文里的冒号与对白照原样保留，结构标记按整行或明确栏名识别。
function extraStructure(line,term=false){
  if(/^(?:确认条件|适用条件|开始时刻|结束时刻|开始月日|结束月日|月份|上中下旬|每月日期|星期|循环日|季节|作品时段|天气|激活词)\s*[:：]/u.test(line))return true;
  if(term&&/^(?:分类归属|分类名称|归入地点|适用地区|举办地点|举办场馆|活动名称|会期|预热天数|仅预热|取用方式|所属词条)\s*[:：]/u.test(line))return true;
  return /^(?:#{1,6}(?:\s|[^#\d])|>\s|~~~|\x60{3}|\*\*[^*]+\*\*\s*[:：]?\s*$|【[^】]+】\s*[:：]?\s*$)/u.test(line)||
    /^(?:表面名|名称|一句话介绍|常驻正文|切片正文|标题|编号|目标|字数|写作要点|资料来源|来源编号|[\p{L}\d]{0,10}(?:字段|栏位|栏名|正文)|地点名(?:称)?|切片名(?:称)?|所属地区|所属地点|上级|下辖|触发词|场内词|关键词|激活条件|生效条件|条件|分类|点位分类|工作要求|编者按|备注|补充说明|说明|待核|缺料|正文|简介|summary|body|sliceBody)\s*[:：]/iu.test(line);
}
export function readReply(text){
  text=text.replace(/<\/(?:think|thinking|reasoning)>(?=【\s*\d+\s*(?:完)?\s*】)/gi,'\n');
  const complete=[];
  let item,field='',seen,number=0,intro='';
  const issue=message=>{if(!item.issue)item.issue=message+'（回件第 '+number+' 行）';field='';};
  for(const raw of text.split(/\r\n?|\n/)){
    number++;
    const line=raw.trim();
    const tag=line.match(/^【\s*(\d+)\s*(完)?\s*】$/);
    if(tag){
      const code=tag[1].padStart(2,'0');
      if(!tag[2]){
        if(!item&&exampleIntro(intro))break;
        intro='';
        item={code,name:'',summary:'',body:'',sliceBody:'',issue:''};
        seen=new Set();
      }else{
        if(item?.code===code){
          for(const key of seen)if(key!=='issue'&&!item[key].trim())issue('有空栏，请核对后续做');
          for(const key of ['body','sliceBody',...(item.termField?['termBody']:[])])item[key]=item[key].trim();
          if(!seen.size)issue('没有读到待填栏，请核对后续做');
          complete.push(item);
        }
        item=null;
      }
      field='';continue;
    }
    if(!item){if(line)intro=line;continue;}
    const confirmation=line.match(/^确认条件\s*[:：]\s*(.*)$/u);
    if(confirmation){
      if(seen.size){issue('确认条件应在本项开头只交一行');continue;}
      seen.add('confirmation');item.confirmation=confirmation[1];field='';
      if(!item.confirmation)issue('漏填确认条件，请按工作单续做');
      continue;
    }
    const match=line.match(/^(表面名|名称|一句话介绍|常驻正文|切片正文|分类正文|环境正文|活动正文|缺料)\s*[:：]\s*(.*)$/);
    if(match){
      const key=fields[match[1]]||(match[1]==='缺料'?'issue':Object.values(termColumns).includes(match[1])?'termBody':'name');
      if(key==='termBody'){item.termField=match[1];item.termBody='';}
      if(seen.has(key)){issue('同一栏重复交回，请核对后续做');continue;}
      if(key==='sliceBody'&&(seen.has('summary')||seen.has('body'))||
          seen.has('sliceBody')&&(key==='summary'||key==='body')){
        issue('同一项混入地点和切片两种稿件，请核对后续做');continue;
      }
      if(key!=='issue'&&extraStructure(match[2],!!item.termField)){issue('收到额外标题或栏位，请核对后续做');continue;}
      if(item.issue)continue;
      seen.add(key);field=key;
      item[key]=(key==='issue'?'缺料 · ':'')+match[2].trim();
      continue;
    }
    if(field==='issue'&&line){item.issue+='\n'+line;continue;}
    if(item.issue)continue;
    if(extraStructure(line,!!item.termField)){
      issue('收到额外标题或栏位，请核对后续做');continue;
    }
    if(field==='body'||field==='sliceBody'||field==='termBody')item[field]+=(item[field]?'\n':'')+line;
    else if(!line)continue;
    else if(field==='summary'&&!item.summary)item.summary=line;
    else issue('回件栏位没有对齐，请核对后续做');
  }
  return {complete,partial:item?.code||''};
}
