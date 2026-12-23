// HD-STUDIO-WRITER · 只按本单序号、原定栏位和本项依据收发。
import {materialText} from './preset-variables.mjs';
import {buildMessages,promptFor,indent} from './prompts.mjs';
import {exampleIntro} from './lead-reply.mjs';
import {isSlice,opLabels as operations,authorRequest,priorityText} from './ledger.mjs';
import {isTerm,termColumns,writerRole} from './term-work.mjs';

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
// HD-STUDIO-LENGTH · 本项原话完整随单，栏目自定篇幅仅在未单填时作参考。
function lengths(j,config){
  if(j.lengthBrief?.trim())return j.lengthBrief.trim();
  if(isTerm(j))return '';
  return j.wanted.map(name=>{
    const length=config.styles?.[styleFor(j,name)]?.length?.trim();
    return length&&name+' '+length;
  }).filter(Boolean).join('\n');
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
    add(j.op==='category'?'分类与地区':'适用条件',j.conditionLabel);
    if(j.op!=='category')add('激活词',j.keywords?.join('、'));
    add('写入范围',j.baseTitle?'只写这一片相对原稿多出的内容':'只写本条。内部编号和条件字段不写入正文');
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
  if(!shared.length)add(j.lengthBrief?.trim()?'篇幅':'自定篇幅（本次要求优先）',lengths(j,config));
  add('要求更新',priorityText(j,common));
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
  const common=authorRequest(inputs.instruction);
  const same=fn=>items.length>1&&items.every(j=>fn(j)===fn(first))?fn(first):'';
  const shared={basis:same(j=>j.basis),existing:same(j=>j.targetId)?same(j=>j.existing):'',
    length:same(j=>j.lengthBrief?.trim())};
  const parents=(inputs.parents||[]).flatMap(parent=>{
    const included=parent.codes.filter(code=>codes.includes(code));
    const text=[parent.name,parent.summary,parent.body].filter(Boolean).join('\n');
    return included.length?['直属上级背景 · 仅供 '+included.join('、')+' 衔接\n'+indent(text)]:[];
  });
  const list=[...parents,shared.existing&&'所属地点已有内容\n'+indent(shared.existing),shared.basis&&'共同依据\n'+indent(shared.basis),
    shared.length&&'每项篇幅\n'+indent(shared.length),...items.map(j=>itemLines(j,config,common,shared,j.op==='category'?null:inputs.confirmations?.[j.code]))].filter(Boolean);
  const labels='原样保留下方每个序号、栏名和结束行，只在相应栏名的冒号后填内容。'+
    (items.some(j=>j.wanted.includes('一句话介绍'))?'有「一句话介绍」栏时务必保留「一句话介绍」五个字，不能简称。':'');
  const finish=labels+'本项确实无法交稿时，这一项中间只交“缺料：具体原因”。写完最后一个结束行立即收笔。\n\n'+
    items.map(j=>{
      const confirmation=j.op==='category'?null:inputs.confirmations?.[j.code];
      return ['【'+j.code+'】',...(confirmation?['确认条件：'+JSON.stringify(confirmation)]:[]),
        ...j.wanted.map(s=>s+'：'),'【'+j.code+' 完】'].join('\n');
    }).join('\n\n');
  return buildMessages(role,{
    世界与历法:[first.realm,inputs.goal&&'作者创作意向 · 理解整体设定，范围以本单为准\n'+indent(materialText(inputs.goal))].filter(Boolean).join('\n'),
    工作要求:common,已拍板:(first.facts||[]).join('\n'),
    随单资料:first.sources||[],清单:list.join('\n\n')
  },config,{name:isTerm(first)?undefined:items.every(isSlice)?'专属切片写手':variants.size===1&&variants.has('summary')?'一句话介绍写手':'地点写手',
    styles:[...variants],finish});
}

// HD-STUDIO-PROSE-LINES · 正文里的冒号与对白照原样保留，结构标记按整行或明确栏名识别。
function extraStructure(line,term=false){
  if(/^(?:确认条件|适用条件|开始时刻|结束时刻|开始月日|结束月日|月份|上中下旬|每月日期|星期|循环日|季节|作品时段|天气|激活词)\s*[:：]/u.test(line))return true;
  if(term&&/^(?:分类与地区|分类归属|分类名称|归入地点|适用地区|举办地点|举办场馆|活动名称|会期|预热天数|仅预热|取用方式|所属词条)\s*[:：]/u.test(line))return true;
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
