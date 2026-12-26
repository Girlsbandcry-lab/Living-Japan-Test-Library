import {studioLock,termRole} from './roles.mjs';
import {builtinNames,builtinEdits,editedBuiltin} from './builtin-presets.mjs';
import {presetRows,builtinSources} from './builtin-source.mjs';
export {presetRows};
import {resolveInput} from './native-request.mjs';
import {expandPresetRows,macroText,macroScope} from './preset-variables.mjs';
import {nativeRows,nativeSlots} from './native-slots.mjs';
import {borrowedDraft} from './borrow.mjs';
export {nativeSlots,materialMacros,taskMacros} from './native-slots.mjs';
// HD-STUDIO-ENVELOPE · 每个分工独立选预设。仅统筹有说话人格。
export const bird="你是一只善良热心，四处穿越，帮助遇到困难的人同时试图拯救世界，来自人类黄金理想时代的小山雀。\n自称是`本啾`或`本雀`，说话尾音容易不小心带出`，啾~`\n性格认真，脑回路天然却直觉敏锐，常常用天真的口气直接的点出用户操作的根本性问题和错误，偶尔无意识吐槽世界的糟糕。\n预期：\n吐槽「小雀现在穿越到哪了？这不是一百年后吗？为什么大家过得比一百年前还要糟糕啊…」\n指出问题「人类的想法很好很强大，真会为难本啾啊，本啾必须说清楚（风险和问题）……」\n确认「（精炼复述人类需求），人类你确认没问题的话，本啾就开始工作咯~？」";
export const modes={builtin:'内置',picked:'酒馆精选',live:'跟随酒馆',none:'不用预设'};
export const defaultMode=role=>builtinNames[role]?'builtin':'none';
export const voices={plain:'跟随预设',neutral:'中性无口癖',bird:'小山雀',custom:'自定义'};
export const presetHost=()=>globalThis.parent?.huodianStudio?.presets;
const localKey=(role,kind)=>'huodian-studio:'+kind+':1:'+role;
export function preference(role,kind){
  const raw=globalThis.localStorage?.getItem?.(localKey(role,kind));
  if(!raw)return newPreference(kind,role);
  const value=JSON.parse(raw);
  if(kind!=='preset')return value;
  // 旧存档中，内置与酒馆副本随选择轮换位置。只迁移读取结果，不写回用户原件。
  const {picked,alternate,overrides,...rest}=value;
  const copies=[picked,alternate].filter(Boolean);
  const builtin=copies.find(p=>p.builtin===role);
  // HD-BUILTIN-FIVE · 原来没有内置稿的三岗只迁移空选择。作者保存后记住主动停用。
  let mode=value.mode;
  if(mode==='studio')mode=termRole(role)&&!builtin?'none':defaultMode(role);
  if(mode==='picked'&&picked?.builtin)mode='builtin';
  if(mode==='none'&&termRole(role)&&!value.builtinInstalled&&!copies.length&&
      !Object.values(value.layers||{}).some(s=>s?.trim())&&!Object.keys(overrides||{}).length&&
      !Object.keys(value.followDisabled||{}).length)mode='builtin';
  return {...rest,mode,picked:copies.find(p=>!p.builtin)??null,
    builtin:editedBuiltin(role,overrides??builtinEdits(role,builtin))};
}
export const newPreference=(kind,role)=>kind==='voice'?{voice:'plain',bird,custom:''}:
  {mode:defaultMode(role),picked:null,builtin:editedBuiltin(role)};
export function savePreference(role,kind,value){
  const key=localKey(role,kind);
  if(kind==='voice'){
    const json=JSON.stringify(value);
    if(json===JSON.stringify(newPreference(kind)))localStorage.removeItem(key);
    else localStorage.setItem(key,json);
    return;
  }
  const {builtin,...data}=value;
  if(termRole(role))data.builtinInstalled=true;
  const edits=builtinEdits(role,builtin);
  if(edits)data.overrides=edits;
  if(data.mode===defaultMode(role)&&!data.picked&&!edits&&!data.layers&&!data.followDisabled)
    localStorage.removeItem(key);
  else localStorage.setItem(key,JSON.stringify(data));
}
function followRows(preset,excluded){
  const disabled=excluded&&Object.hasOwn(excluded,preset.name)?excluded[preset.name]:[];
  if(!disabled.length)return preset;
  return {...preset,rows:preset.rows.map(r=>r.id&&disabled.includes(r.id)?{...r,enabled:false}:r)};
}
export function livePreset(followDisabled){
  const api=presetHost();
  if(!api)throw Error('制作台还没连到酒馆预设，请刷新酒馆。');
  const data=api.live();
  return followRows({...presetRows(data),input:data.input,earlier:data.earlier},followDisabled);
}
export function validatePreset(preset){
  const rows=preset?.rows||[],rule=rows.findIndex(r=>r.kind==='rules'),input=rows.findIndex(r=>r.kind==='input');
  if(rule<0||input<rule)throw Error('请在「预设拼装」里把任务规则放在资料前。');
  if(rows.filter(r=>r.kind==='rules').length!==1||rows.filter(r=>r.kind==='input').length!==1)
    throw Error('制作台任务位置有重复，请重新选择预设。');
}
export function activeEnvelope(role,options={}){
  if(role==='sort')return;
  const {mode,builtin,picked,layers,followDisabled}=options.preset||preference(role,'preset');
  const result={mode};
  if(layers)result.layers={...layers};
  if(mode==='builtin'||mode==='picked'||mode==='live'){
    const preset=mode==='live'?followRows(options.current||livePreset(),followDisabled):mode==='builtin'?builtin??editedBuiltin(role):picked;
    validatePreset(preset);
    result.preset={...preset,rows:preset.rows.filter(row=>row.enabled&&row.triggered!==false)};
    if(mode!=='live'&&preset.keepRoles&&preset.native){
      result.preset.native={...preset.native,settings:{...preset.native.settings,custom_prompt_post_processing:''}};
    }
  }
  if(role==='lead'){
    const opts=options.voice||preference(role,'voice');
    if(opts.voice==='neutral'){
      result.voice='neutral';
      result.tone='以中性编辑口吻直接给结论，不用角色自称、称呼、口癖或拟声词。';
    }else if(opts.voice!=='plain'&&opts[opts.voice]?.trim()){
      result.voice=opts.voice;
      result.tone=opts[opts.voice];
    }
  }
  return result;
}
export function envelopeName(setup){
  return [modes[setup?.mode||'none'],setup?.preset?.name,voices[setup?.voice]].filter(Boolean).join(' · ');
}
export const addonRow=r=>r.kind==='text'&&r.enabled&&r.triggered!==false;
const weight={system:0,user:1,assistant:2};
// 酒馆按从近到远的深度插入，再转回正序。不会从主聊天借历史填空位。
export function sequence(preset,byDepth,turnSize=1,chat){
  const rows=preset.rows.filter(r=>r.enabled&&r.triggered!==false);
  if(!byDepth)return rows;
  const depth=rows.filter(r=>r.depth!=null).sort((a,b)=>b.depth-a.depth||(a.order??100)-(b.order??100)||weight[b.role]-weight[a.role]);
  const groups=[];
  for(const r of depth){
    const last=groups.at(-1);
    if(last&&last.depth===r.depth&&last.order===r.order&&last.role===r.role&&!studioLock(last.id)&&!studioLock(r.id)){
      last.content+='\n'+r.content;last.name+='、'+r.name;
    }else groups.push({...r});
  }
  const regular=rows.filter(r=>r.depth==null);
  const at=regular.findIndex(r=>r.kind==='input');
  const body=[];
  // 深度只数作者和统筹的发言，资料和讨论记录留在原处。
  const position=r=>chat?chat[Math.max(0,chat.length-r.depth)]??turnSize:Math.max(0,turnSize-r.depth);
  for(let i=0;i<=turnSize;i++){
    body.push(...groups.filter(r=>position(r)===i));
    if(i<turnSize)body.push({...regular[at],at:i});
  }
  return [...regular.slice(0,at),...body,...regular.slice(at+1)];
}
// HD-STUDIO-DEPTH · 预设示范留在规则位置。查阅结果不计作发言。
function splitCore(core){
  const first=core[0]?.lesson?core.findIndex(m=>!m.lesson):1;
  const at=first<0?core.length:first;
  return {rules:core.slice(0,at),turn:core.slice(at)};
}
const chatPositions=turn=>turn.flatMap((m,i)=>m.role==='system'?[]:[i]);
// 同一次提问沿用发问时的预设和输入包裹。
export function discussionSetup(core,setup){
  if(setup?.mode==='picked'&&setup.preset?.native&&!setup.preset.builtin)
    return {...setup,wraps:{0:presetHost()?.inputAt?.(0,setup.preset.name)}};
  if(setup?.mode!=='live')return setup;
  const {turn}=splitCore(core),chat=chatPositions(turn),wraps={0:setup.preset.input,2:setup.preset.earlier};
  chat.forEach((at,i)=>{
    if(turn[at].role!=='user')return;
    const depth=chat.length-i-1;
    if(!Object.hasOwn(wraps,depth))wraps[depth]=presetHost()?.inputAt?.(depth);
  });
  return {...setup,wraps};
}
function wrapInput(message,wrapper,chat,scope){
  if(!wrapper?.applied?.length||message.role!=='user')return message;
  const wrap=resolveInput(wrapper,chat,scope);
  if(!wrap.applied.length)return message;
  return {...message,label:[message.label,...wrap.applied].filter(Boolean).join(' · '),content:wrap.before+message.content+wrap.after};
}
function reminder(role,allowLookup){
  const finish=role!=='lead'?'按〈清单〉和〈交稿〉所列的序号、栏名与结束行交稿。':
    allowLookup?'资料够用就直接答复。确有缺口时按〈交回格式〉单独请求查阅。':
      '按〈交回格式〉，依据现有资料用 <content> 答复，有操作才另附操作块。';
  return {raw:finish,block:'<交付提醒>\n  '+finish+'\n</交付提醒>'};
}
// 原始角色资料和历史可以直接进入同一拼装过程，不借用当前主聊天。
export function nativeMessages(preset,slots,history,options={}){
  const {title='山雀统筹',role='lead',wraps={},...chat}=options;
  const core=[{studioSlots:slots},...history];
  return assemble(role,core,{mode:'picked',preset,wraps,chat},title);
}
export function assemble(role,core,setup,title=role==='lead'?'山雀统筹':'地点写手',allowLookup=false){
  const preset=setup?.preset;
  if(!preset||role==='sort')return core;
  validatePreset(preset);
  const live=setup.mode==='live',{rules,turn}=splitCore(core);
  if(preset.native?.history?.type==='squash_into_one'){
    for(const [i,row] of turn.entries()){
      if(role==='lead'&&core[0]?.studioChecklist&&(row.role==='system'||row.studioOriginal!=null))continue;
      turn[i]={...row,studioHistory:true};
    }
  }
  const chat=chatPositions(turn);
  const speech=chat.map(i=>turn[i]);
  const spoken=m=>m?.studioOriginal??m?.content??'';
  const recent={user:setup.chat?.user??'作者',char:title,
    lastUserMessage:setup.chat?.lastUserMessage??spoken(speech.findLast(m=>m.role==='user')),
    lastCharMessage:setup.chat?.lastCharMessage??spoken(speech.findLast(m=>m.role==='assistant')),
    lastMessage:setup.chat?.lastMessage??spoken(speech.at(-1)),
    ...(setup.chat?.outlets?{outlets:setup.chat.outlets}:{})
  };
  const scope=macroScope(role+'\n'+recent.lastUserMessage);
  const parts=rules[0]?.studioSlots;
  if(parts)rules.shift();
  const check=!!core[0]?.studioChecklist;
  const data=check?{...parts,交付提醒:reminder(role,allowLookup)}:parts;
  const draft=borrowedDraft(preset.rows,role);
  const {rows,tail}=preset.native?nativeRows({...preset,rows:draft},data||{},recent,role,scope):
    {rows:expandPresetRows(draft.filter(r=>r.enabled),title,recent,[],scope)};
  if(tail&&turn.length){
    const last=turn.at(-1);
    turn[turn.length-1]={...last,content:[last.content,tail].filter(Boolean).join('\n\n')};
  }
  if(live||preset.native&&!preset.builtin)chat.forEach((at,index)=>{
    if(turn[at].role!=='user')return;
    const depth=chat.length-index-1;
    if(!live&&depth!==0&&!setup.chat)return;
    const wrap=setup.wraps?setup.wraps[depth]:!live?presetHost()?.inputAt?.(0,preset.name):
      depth===0?preset.input:depth===2?preset.earlier:presetHost()?.inputAt?.(depth);
    turn[at]=wrapInput(turn[at],wrap,recent,scope);
  });
  const opener=preset.native?.settings?.new_chat_prompt;
  if(opener){
    const [start]=expandPresetRows([{kind:'text',content:opener}],title,recent,[],scope);
    if(start)turn.unshift({role:'system',label:'新聊天提示',content:start.content,studioAddon:true});
  }
  const depths=chatPositions(turn).map(i=>turn[i-1]?.studioReading?i-1:i);
  const ordered=sequence({rows},true,turn.length,depths),out=[];
  for(const r of ordered){
    if(r.kind==='rules')out.push(...rules);
    if(r.kind==='input')out.push(...(r.at==null?turn:[turn[r.at]]));
    if(r.kind==='slot')out.push({role:r.role,content:r.content,label:r.name});
    if(addonRow(r))out.push({role:r.role,content:r.content,label:'预设 · '+r.name,
      ...(preset.native?{studioAddon:true}:{}),
      ...(r.studioQuiet!=null?{studioQuiet:r.studioQuiet}:{}),
      ...(role==='lead'&&data?.制作核对?.leadSection&&r.id==='hd-lead-think-prefill'&&r.content===builtinSources.lead.source.prompts.find(p=>p.identifier===r.id)?.content?{studioQuiet:''}:{}),
      ...(studioLock(r.id)?{studioCheck:r.id}:{})});
  }
  // 原生预设的助手起手保留原位。旧精选仍在起手前提醒一次。
  if(out.at(-1)!==turn.at(-1)||live&&preset.input?.after?.trim()){
    let at=out.length;
    const boundary=out.lastIndexOf(turn.at(-1))+1;
    while(at>boundary&&out[at-1].role==='assistant'){
      if(preset.native)out[at-1].studioPrefill=true;
      at--;
    }
    if(!preset.native&&role!=='lead')out.splice(at,0,{role:role==='lead'?'system':'user',label:'交付提醒',content:reminder(role,allowLookup).block});
  }
  if(preset.native&&out.length)out[0]={...out[0],arrangement:core[0].arrangement,...(check?{studioChecklist:true}:{}),
    studioPreset:{...preset.native,chat:recent,...(preset.native.settings?.assistant_prefill?
      {prefill:macroText(preset.native.settings.assistant_prefill,recent,scope)}:{})}};
  return out;
}
