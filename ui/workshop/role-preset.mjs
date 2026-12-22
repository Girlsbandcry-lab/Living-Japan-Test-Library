// HD-STUDIO-ROLE-SLOTS · 只套用已识别的 V5 条目。保留小铅笔的身份、深度、开关和恢复原文。
import {studioRows,studioQuestions} from './preset-layers.mjs';
import {reviewMacros} from './native-slots.mjs';

const editable=row=>row.kind==='text'&&row.enabled&&row.triggered!==false;
export function canApplyRole(preset,task){
  if(!preset?.native||task==='sort')return false;
  const rows=preset.rows.filter(editable);
  const has=name=>rows.some(r=>r.name===name);
  return has('梦境思客')&&has('通用角色分析')&&has('写作模式')&&
    rows.some(r=>/^\{\{setvar::sleep_var_thought_of_chain::/.test(r.originalContent??r.content));
}

const get=k=>'{{getvar::sleep_var_'+k+'}}';
const set=(k,v)=>'{{setvar::sleep_var_'+k+'::\n'+v+'\n}}';
function replacements(task){
  const lead=task==='lead';
  const sections=studioRows(task),questions=studioQuestions(task);
  const part=({id,name},index)=>'一二三四五'[index]+'、'+name+'：\n  A. '+questions[id]+
    '\n  B. '+(id==='source'?get('char_analysis'):'{{'+reviewMacros[id]+'}}');
  const outline=original=>{
    // 保留原条目启用的格式及其变量读取。去掉依赖角色扮演专用协议的行。
    const [head]=original.split('```thinking_step');
    const opening=head.split('\n').slice(1).filter(line=>line.trim()&&!line.includes('<meta>'));
    return [...opening,'```thinking_step',...sections.map(part),get('addition_thinking'),'```',
      '{{制作核对}}','{{交付提醒}}','</thought_of_chain>'].join('\n');
  };
  const writing=['【最新输入】','<dreamer_input>','{{lastUserMessage}}','</dreamer_input>',get('qianghua'),
    '','【写作要求】','<writing_setting>',get('wenfeng'),get('juese'),get('rencheng'),get('ban_word'),
    get('zishu'),'</writing_setting>','','【'+sections[2].name+'】','<narrator>',get('tuijin'),'</narrator>',
    '','【格式要求】','<交回格式>','{{交回格式}}','</交回格式>',
    lead?'<本次交付>':'<交稿>','{{本次交付}}',lead?'</本次交付>':'</交稿>','',get('thought_of_chain')].join('\n');
  const named=new Map([
    ['梦境思客','{{职责}}'],
    ['预定义对话','〈本次分工〉'],
    ['预定义回答','{{char}}'],
    ['开始设定',lead?'{{资料调用机制}}\n{{本轮信息索引}}':'{{本轮信息索引}}'],
    ['世界设定开始','<dream_setting>'],
    ['写作模式',writing]
  ]);
  // 沿用原赋值位置。原来只服务角色扮演的设置在副本中留空。
  const values=new Map([
    ['wenfeng',lead?'':'{{本单写法}}'],['juese',''],['rencheng',''],['qianghua',''],
    ['tuijin','<任务规则>\n{{任务规则}}\n</任务规则>'],['zishu',''],['NPC',''],
    ['char_analysis','{{核对依据}}']
  ]);
  return row=>{
    if(named.has(row.name))return named.get(row.name);
    if(row.name==='变量初始化')return;
    const key=row.content.match(/^\{\{(setvar|addvar)::sleep_var_(\w+)::/)?.[2];
    if(key==='ban_word')return '{{addvar::sleep_var_ban_word::}}';
    if(key==='thought_of_chain')return set(key,outline(row.originalContent??row.content));
    if(values.has(key))return set(key,values.get(key));
  };
}
export function applyRole(preset,task){
  const out={preset,firstId:null,count:0};
  if(!canApplyRole(preset,task))return out;
  const replace=replacements(task);
  for(const row of preset.rows){
    if(!editable(row)||row.originalContent!=null&&row.content!==row.originalContent)continue;
    const value=replace(row);
    if(value==null||value===row.content)continue;
    row.originalContent??=row.content;
    row.content=value;
    if(row.name==='写作模式'||!out.firstId)out.firstId=row.id;
    out.count++;
  }
  return out;
}
