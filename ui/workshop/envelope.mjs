// HD-STUDIO-ENVELOPE · 每个分工独立选预设。仅统筹有说话人格。
export const bird="你是一只善良热心，四处穿越，帮助遇到困难的人同时试图拯救世界，来自人类黄金理想时代的小山雀。\n自称是`本啾`或`本雀`，说话尾音容易不小心带出`，啾~`\n性格认真，脑回路天然却直觉敏锐，常常用天真的口气直接的点出用户操作的根本性问题和错误，偶尔无意识吐槽世界的糟糕。\n预期：\n吐槽「小雀现在穿越到哪了？这不是一百年后吗？为什么大家过得比一百年前还要糟糕啊…」\n指出问题「人类的想法很好很强大，真会为难本啾啊，本啾必须说清楚（风险和问题）……」\n确认「（精炼复述人类需求），人类你确认没问题的话，本啾就开始工作咯~？」";
export const modes={none:'不用预设',picked:'精选一份',live:'跟随酒馆'};
export const voices={plain:'普通',bird:'小山雀',custom:'自定义'};
export const presetHost=()=>globalThis.parent?.huodianStudio?.presets;
const localKey=(role,kind)=>'huodian-studio:'+kind+':1:'+role;
export function preference(role,kind){
  const raw=globalThis.localStorage?.getItem?.(localKey(role,kind));
  return raw?JSON.parse(raw):newPreference(kind);
}
export const newPreference=kind=>kind==='voice'?{voice:'plain',bird,custom:''}:{mode:'none',picked:null};
export function savePreference(role,kind,value){
  const key=localKey(role,kind),json=JSON.stringify(value);
  if(json===JSON.stringify(newPreference(kind)))localStorage.removeItem(key);
  else localStorage.setItem(key,json);
}
const rulesRow=()=>({kind:'rules',name:'任务规则与交回格式',role:'system',enabled:true});
const inputRow=()=>({kind:'input',name:'本次资料与任务',role:'user',enabled:true});
const external=new Set(['worldInfoBefore','worldInfoAfter','personaDescription','charDescription','charPersonality','scenario','dialogueExamples','agentTask','agentResults']);
export function presetRows(source){
  const rows=[];
  let rules=false,input=false;
  for(const r of source.rows){
    if(r.id==='agentSystemPrompt'){
      if(!rules&&!input){rows.push(rulesRow());rules=true;}
      continue;
    }
    if(r.id==='chatHistory'){
      if(!input){rows.push(inputRow());input=true;}
      continue;
    }
    const kind=r.marker||external.has(r.id)?'external':r.content?.trim()?'text':'empty';
    rows.push({kind,id:r.id,name:r.name,role:r.role,content:kind==='text'?r.content:'',
      initial:!!r.enabled,enabled:kind==='text'&&!!r.enabled,
      ...(r.absolute&&kind==='text'?{depth:r.depth,order:r.order}:{})});
  }
  if(!rules)rows.unshift(rulesRow());
  if(!input)rows.push(inputRow());
  return {name:source.name,rows};
}
export function livePreset(){
  const api=presetHost();
  if(!api)throw Error('制作台还没连到酒馆预设，请刷新酒馆。');
  const data=api.live();
  return {...presetRows(data),input:data.input,earlier:data.earlier};
}
export function validatePreset(preset){
  const rows=preset?.rows||[],rule=rows.findIndex(r=>r.kind==='rules'),input=rows.findIndex(r=>r.kind==='input');
  if(rule<0||input<rule)throw Error('请在「预设拼装」里把任务规则放在资料前。');
  if(rows.filter(r=>r.kind==='rules').length!==1||rows.filter(r=>r.kind==='input').length!==1)
    throw Error('制作台任务位置有重复，请重新选择预设。');
}
export function activeEnvelope(role,options={}){
  if(role==='sort')return;
  const {mode,picked}=options.preset||preference(role,'preset');
  const result={mode};
  if(mode!=='none'){
    const preset=mode==='live'?(options.current||livePreset()):picked;
    validatePreset(preset);
    result.preset={...preset,rows:preset.rows.filter(row=>row.enabled)};
  }
  if(role==='lead'){
    const opts=options.voice||preference(role,'voice');
    if(opts.voice!=='plain'&&opts[opts.voice]?.trim()){
      result.voice=opts.voice;
      result.tone=opts[opts.voice];
    }
  }
  return result;
}
export function envelopeName(setup){
  return [modes[setup?.mode||'none'],setup?.preset?.name,voices[setup?.voice]].filter(Boolean).join(' · ');
}
export const addonRow=r=>r.kind==='text'&&r.enabled;
const weight={system:0,user:1,assistant:2};
// 酒馆按从近到远的深度插入，再转回正序。不会从主聊天借历史填空位。
export function sequence(preset,live,turnSize=1){
  const rows=preset.rows.filter(r=>r.enabled);
  if(!live)return rows;
  const depth=rows.filter(r=>r.depth!=null).sort((a,b)=>b.depth-a.depth||a.order-b.order||weight[b.role]-weight[a.role]);
  const groups=[];
  for(const r of depth){
    const last=groups.at(-1);
    if(last&&last.depth===r.depth&&last.order===r.order&&last.role===r.role){
      last.content+='\n'+r.content;last.name+='、'+r.name;
    }else groups.push({...r});
  }
  const regular=rows.filter(r=>r.depth==null);
  const at=regular.findIndex(r=>r.kind==='input');
  const body=[];
  for(let i=0;i<=turnSize;i++){
    body.push(...groups.filter(r=>Math.max(0,turnSize-r.depth)===i));
    if(i<turnSize)body.push({...regular[at],at:i});
  }
  return [...regular.slice(0,at),...body,...regular.slice(at+1)];
}
const presetText=(source,title)=>source.replace(/\{\{\s*(char|user)\s*\}\}/gi,(_,tag)=>
  tag.toLowerCase()==='user'?'作者':title);
function wrapInput(message,wrap){
  if(!wrap?.applied.length||message.role!=='user')return message;
  return {...message,label:message.label+' · '+wrap.applied.join('、'),content:wrap.before+message.content+wrap.after};
}
export function assemble(role,core,setup,title=role==='lead'?'问卷与统筹':'地点写手'){
  const preset=setup?.preset;
  if(!preset||role==='sort')return core;
  validatePreset(preset);
  const live=setup.mode==='live',turn=core.slice(1);
  if(live)turn[0]=wrapInput(turn[0],turn.length>1?preset.earlier:preset.input);
  if(live&&turn.length>1)turn[turn.length-1]=wrapInput(turn.at(-1),preset.input);
  const ordered=sequence(preset,live,turn.length),out=[];
  for(const r of ordered){
    if(r.kind==='rules')out.push(core[0]);
    if(r.kind==='input')out.push(...(r.at==null?turn:[turn[r.at]]));
    if(addonRow(r))out.push({role:r.role,content:presetText(r.content,title),label:'预设 · '+r.name});
  }
  // 预设可能有自己的小说结尾或助手起手。用一句话回指本次唯一的交付约定。
  if(out.at(-1)!==turn.at(-1)||live&&preset.input?.after?.trim()){
    const finish=role!=='lead'?'按〈清单〉和〈交稿〉所列的序号、栏名与结束行交稿。':
      turn.length>1?'目录已经查完，按末尾〈本次交付〉交一个符合〈交回格式〉的 JSON 对象，不再查询。':
      '按〈本次交付〉只交一个符合〈交回格式〉的 JSON 对象。';
    out.push({role:'user',label:'交付提醒',content:'<交付提醒>\n  '+finish+'预设中的故事示例、起手和其他输出模板到此结束，不续写。\n</交付提醒>'});
  }
  return out;
}
