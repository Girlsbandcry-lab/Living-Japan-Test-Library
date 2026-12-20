// HD-WORKSHOP-HOST · 只读所选卡的资料，独立调用作者指定的连接。
const context = () => globalThis.SillyTavern.getContext();
const text = value => typeof value === 'string' ? value : '';
const stem = name => text(name).replace(/\.jsonl$/i, '');

function available() {
  const names = new Map();
  try {
    const profiles = context().ConnectionManagerRequestService.getSupportedProfiles();
    for (const name of new Set(profiles.map(p=>p.name).filter(n=>text(n).trim()))) {
      const matches = profiles.filter(p => p.name === name);
      if (matches.length === 1 && matches[0].id && profiles.filter(p => p.id === matches[0].id).length === 1)
        names.set(name, matches[0]);
    }
  } catch { /* 连接管理器未就绪。 */ }
  return names;
}

// HD-STUDIO-SAVED-KEY · 只认指定连接保存的密钥记录，不借当前聊天的选择。
async function checkConnections(focus) {
  const state = await post('/api/secrets/read', {}).catch(() => null);
  const records = state?.api_key_custom;
  const known = records === null || (Array.isArray(records) && records.every(r => text(r?.id).trim()));
  const ids = new Set(known ? records?.map(r => r.id) : []);
  const issues = Object.create(null), bindings = new Map();
  for (const [name, item] of available()) {
    const key = text(item['secret-id']);
    if (!key.trim() || item.exclude?.includes('secret-id')) issues[name] = '未绑定密钥';
    else if (item.api === 'custom' && !known) issues[name] = '暂时无法核对';
    else if (item.api === 'custom' && !ids.has(key)) issues[name] = '找不到原密钥';
    else bindings.set(name, { id: item.id, key });
  }
  const failed = focus ? [focus].filter(name => issues[name]) : Object.keys(issues);
  const missing = failed.filter(name => issues[name] !== '暂时无法核对');
  const notice = [
    ...missing.map(name => name+' · '+issues[name]),
    missing.length ? '可换用其他连接，或在酒馆选好密钥，点连接名旁的软盘更新。' : '',
    failed.length > missing.length ? '暂时无法核对酒馆的密钥记录，请稍后重试。' : '',
  ].filter(Boolean).join('\n');
  return { issues, notice, ask: options => ask(options, bindings.get(options.profile)) };
}

function visible(value, partial = false) {
  let out = text(value).replace(/<(think|thinking|reasoning)>(?:[\s\S]*?<\/\1>|[\s\S]*$)/gi, '');
  if (partial) {
    const i = out.lastIndexOf('<');
    if (i >= 0 && ['<think>', '<thinking>', '<reasoning>'].some(tag => tag.startsWith(out.slice(i).toLowerCase())))
      out = out.slice(0, i);
  }
  return out;
}

// HD-STUDIO-RESPONSE · 渠道返回的思考只供查看。交稿、追问和解析都只读答复。
function routeOf(item) {
  if(!item)return {};
  let hostname='';
  try{hostname=new URL(item['api-url']).hostname;}catch{}
  const qianfan=hostname==='qianfan.baidubce.com';
  const flash=item.api==='custom'&&hostname==='api.deepseek.com'&&/flash/i.test(item.model);
  const mode=item['prompt-post-processing'];
  const post=({merge:'合并相邻消息',merge_tools:'合并相邻消息和工具',claude:'合并相邻消息',semi:'部分整理',semi_tools:'部分整理和工具',strict:'严格整理',strict_tools:'严格整理和工具',single:'合为一条'})[mode]||text(mode)||'不额外整理';
  return {model:text(item.model),post,flash,forced:qianfan&&/^glm-5\.3(?:-flash)?$/i.test(item.model)};
}
function returnedThought(value){
  return Array.from(value.matchAll(/<(think|thinking|reasoning)>([\s\S]*?)(?:<\/\1>|$)/gi),m=>m[2]).join('\n');
}
async function ask({ profile, messages, maxTokens, stream = false, signal, onText, onThinking, onStart, onReport, quick=false }, binding) {
  const item = available().get(profile);
  if (!item || !binding || binding.id !== item.id || binding.key !== item['secret-id'])
    throw Error('连接已变动，请重新核对「模型连接」。');
  const limit = Number(maxTokens);
  if (!Number.isSafeInteger(limit) || limit < 1) throw Error('请填写有效的输出上限。');
  const prompt = messages.map(({ role, content }) => ({ role, content }));
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel, { once: true });
  let value = '', callbackError, stopped;
  let received=false, thinking=false, raw='',thought='',usage;
  const quickRequest=quick&&routeOf(item).flash;
  const metadata={...routeOf(item),quick:quickRequest,stream:!!stream,maxTokens:limit};
  let next=0;
  const report=(done=false)=>{
    if(!onReport||(!done&&Date.now()<next))return;
    next=Date.now()+350;
    onReport({...metadata,thought:thought||(raw.includes('<')?returnedThought(raw):''),reply:value,
      finish:stopped,usage,ended:done?Date.now():0});
  };
  try {
    controller.signal.throwIfAborted();
    const pending = context().ConnectionManagerRequestService.sendRequest(item.id, prompt, limit, {
      stream: Boolean(stream), signal: controller.signal, extractData: Boolean(stream), includePreset: false, includeInstruct: false,
    },quickRequest?{custom_include_body:JSON.stringify({thinking:{type:'disabled'}})}:{});
    const [result]=await Promise.all([pending,onStart?.(metadata)]);
    controller.signal.throwIfAborted();
    if (typeof result === 'function') {
      for await (const chunk of result()) {
        controller.signal.throwIfAborted();
        received=true;
        if(typeof chunk?.state?.reasoning==='string')thought=chunk.state.reasoning;
        if(!thinking&&thought){
          thinking=true;
          if(!value)onThinking?.();
        }
        if (typeof chunk?.text !== 'string'){report();continue;}
        raw = chunk.text;
        const visibleText = visible(raw, true);
        if (visibleText === value){report();continue;}
        value = visibleText;
        report();
        try { await onText?.(value); } catch (error) { callbackError = error; throw error; }
      }
      value = visible(raw);
      if(!value.trim()&&raw.trim())thinking=true;
    } else{
      const choice=result?.choices?.[0];
      stopped=text(choice?.finish_reason)||undefined;
      const data=choice?.message||result;
      raw=text(data?.content??choice?.text??result?.content);
      thought=text(data?.reasoning_content)||text(data?.reasoning);
      const counts=result?.usage;
      if(counts){
        usage={};
        for(const [k,v] of Object.entries({input:counts.prompt_tokens,output:counts.completion_tokens,thinking:counts.completion_tokens_details?.reasoning_tokens})){
          if(Number.isSafeInteger(v)&&v>=0)usage[k]=v;
        }
      }
      value=visible(raw);
      thinking=!!thought||(!value.trim()&&!!returnedThought(raw));
    }
    controller.signal.throwIfAborted();
  } catch (error) {
    if (controller.signal.aborted || error?.name === 'AbortError' || error?.cause?.name === 'AbortError')
      throw new DOMException('已停止这次制作请求。', 'AbortError');
    controller.abort();
    if (callbackError) throw callbackError;
    const detail=[error?.message,error?.cause?.message,error?.cause?.cause?.message].filter(Boolean).join(' ');
    const status=detail.match(/(?:\bHTTP(?:\/[\d.]+)?|status(?: code)?|response)[ :]+([45]\d\d)\b/i)?.[1];
    const hint=[
      [/insufficient (?:quota|balance|funds|credit)|insufficient_quota|额度不足|余额不足|quota exceeded|payment required|欠费|余额耗尽|\b402\b/i,'可用额度不足'],
      [/model not found|model_not_found|no available|无可用|未找到可用|模型不存在|不可用模型|无此模型|无可用渠道|no channel|not support.*model/i,'当前模型或线路不可用'],
      [/forbidden|permission denied|insufficient permissions?|权限不足|无权限|禁止访问|access denied|\b403\b/i,'访问被拒，请核对模型或线路权限'],
      [/unauthorized|invalid (?:api |secret )?key|invalid token|鉴权失败|无效.*(?:密钥|令牌)|(?:密钥|令牌).*(?:无效|过期|错误)|未授权|\b401\b/i,'服务未接受连接凭证'],
      [/429|rate.?limit|too many requests|限流|繁忙|overload/i,'请求过多或服务忙'],
      [/bad request|unprocessable (?:entity|content)|\b(?:400|422)\b/i,'请求格式或参数被拒'],
      [/timeout|timed out|超时/i,'连接超时'],
      [/streaming|流式|eventstream|unexpected token|json/i,'返回格式不符，可改为整批等待'],
      [/context length|max_tokens|超出.*长度|参数|上限/i,'连接参数或长度不适用'],
      [/fetch failed|failed to fetch|network|socket|reset/i,'连接中断']
    ].find(([pattern])=>pattern.test(detail));
    throw Error(profile+' · '+(hint?.[1]||'酒馆没有返回具体原因')+(status?'（'+status+'）':'')+'。可在模型连接中调整，再手动重试。');
  } finally {
    signal?.removeEventListener('abort', cancel);
    report(true);
  }
  if(stopped==='length'){
    if(value.trim())await onText?.(value);
    throw Error(value.trim()?'达到输出上限，回复没写完。可调高输出上限或缩短篇幅。':'达到输出上限，还没收到正文。可在模型连接调高上限。');
  }
  if(stopped==='content_filter')throw Error('服务未返回可用正文，可换另一条连接。');
  if(!value.trim()){
    if(stream&&!received)throw Error('没有收到可识别的逐段回复，可改用整批等待。');
    if(thinking)throw Error('只收到思考，没收到正文。可查看回件或调整输出上限。');
    throw Error('连接没有返回可用正文。');
  }
  return value;
}

async function post(path, data) {
  try {
    const response = await fetch(path, {
      method: 'POST', headers: context().getRequestHeaders(), body: JSON.stringify(data), cache: 'no-store',
    });
    if (response.ok) return await response.json();
  } catch { /* 不转发宿主原始报错。 */ }
  throw Error('未能读取酒馆资料，请重新选择。');
}

function activeCard(ctx) {
  return ctx.groupId ? null : ctx.characters?.[ctx.characterId];
}
function cards() {
  const ctx = context(), current = activeCard(ctx)?.avatar;
  return ctx.characters.filter(c => c?.avatar).map(c => ({
    id: c.avatar, name: c.name || c.avatar, current: c.avatar === current,
  }));
}
function selectedCard(ctx, avatar) {
  const card = ctx.characters.find(c => c?.avatar === avatar);
  if (!card) throw Error('所选角色已变更，请重新选择资料。');
  return card;
}
function bookRows(book) {
  return Object.entries(book?.entries || {}).filter(([, e]) => e && typeof e === 'object' && !Array.isArray(e));
}
function number(value) {
  return /^\d+$/.test(String(value ?? '')) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
}
function entriesOf(book, embedded) {
  const rows = bookRows(book);
  const ids = rows.map(([key, e]) => number(e.uid) ?? number(e.id) ?? (Array.isArray(book.entries) ? null : number(key)));
  const used = new Set(ids);
  let spare = rows.length;
  return rows.map(([, e], i) => {
    let uid = ids[i];
    if (uid === null) {
      while (used.has(spare)) spare++;
      uid = used.has(i) ? spare++ : i;
      used.add(uid);
    }
    const comment = text(e.comment).trim() || text(e.title).trim() || (embedded ? text(e.name).trim() : '');
    return { uid, comment, content: text(e.content) };
  });
}
function chatEntries(rows, ctx) {
  if (!Array.isArray(rows)) throw Error('无法读取选中的聊天。');
  const messages = rows[0] && Object.hasOwn(rows[0], 'chat_metadata') ? rows.slice(1) : rows;
  return messages.flatMap((m, i) => {
    if (!m || m.is_system || typeof m.mes !== 'string') return [];
    const shown = text(m.extra?.display_text ?? m.mes);
    const content = visible(ctx.parseReasoningFromString?.(shown)?.content ?? shown);
    if (!content.trim()) return [];
    const speaker = text(m.name).trim() || (m.is_user ? '用户' : '角色');
    return [{ uid: i, comment: '第 ' + (i + 1) + ' 条 · ' + speaker, content }];
  });
}

// HD-STUDIO-PRESET-HOST · 读取酒馆已存预设，实时模式只在本次制作资料上拼装。
function presetReader(){
  let modules;
  const manager=()=>context().getPresetManager('openai');
  if(typeof window!=='undefined' && context()?.getPresetManager)Promise.all([import('/scripts/openai.js'),import('/scripts/PromptManager.js'),import('/scripts/extensions/regex/engine.js')])
    .then(result=>{modules=result;}).catch(()=>{});
  function library(){
    const {presets,preset_names:names}=manager().getPresetList();
    const rows=Array.isArray(names)?names.map((name,i)=>[name,i]):Object.entries(names);
    return new Map(rows.filter(([name,i])=>name&&presets[i]).map(([name,i])=>[name,presets[i]]));
  }
  function list(){
    const names=[...library().keys()];
    return {names,current:manager().getSelectedPresetName()};
  }
  function block(p,enabled){
    return {id:p.identifier,name:p.name||p.identifier,role:['system','assistant','user'].includes(p.role)?p.role:'system',
      marker:!!p.marker,content:text(p.content),enabled:!!enabled,absolute:p.injection_position===1,
      depth:Number(p.injection_depth)||0,order:Number(p.injection_order??100)};
  }
  function saved(name){
    const settings=library().get(name);
    if(!settings)throw Error('酒馆里找不到这份预设，请重新选择。');
    const orders=(settings.prompt_order||[]).filter(r=>r.order?.length);
    const chosen=[100001,100000].map(id=>orders.find(r=>Number(r.character_id)===id)).find(Boolean)
      ||orders.slice().sort((a,b)=>b.order.length-a.order.length)[0];
    const byId=new Map((settings.prompts||[]).filter(Boolean).map(r=>[r.identifier,r]));
    const rows=[];
    for(const {identifier,enabled} of chosen?.order||[]){
      const row=byId.get(identifier);
      if(row){rows.push(block(row,enabled));byId.delete(identifier);}
    }
    for(const row of byId.values())rows.push(block(row,!chosen&&row.enabled!==false));
    if(!rows.length)throw Error('这份预设里没有可用的提示词。');
    return {name,rows};
  }
  // 仅在空的资料位置上试算输入包裹，避免引文中的宏被交给主聊天。
  function inputWrap(engine,depth){
    const applied=[],skipped=[];
    const token='HD_WORKSHOP_INPUT_'+crypto.randomUUID();
    let value=token;
    if(!context().extensionSettings?.disabledExtensions?.includes('regex')&&engine.getCurrentPresetAPI()==='openai'){
      for(const rule of engine.getScriptsByType(engine.SCRIPT_TYPES.PRESET,{allowedOnly:true})){
        if(rule.disabled||!rule.promptOnly||!rule.placement?.includes(engine.regex_placement.USER_INPUT))continue;
        if((rule.minDepth!=null&&depth<rule.minDepth)||(rule.maxDepth!=null&&rule.maxDepth>=0&&depth>rule.maxDepth))continue;
        const label=rule.scriptName||'输入处理';
        if([rule.findRegex,rule.replaceString,...(rule.trimStrings||[])].some(s=>/\{\{|<%/.test(text(s).replace(/\{\{match\}\}/gi,'')))){
          skipped.push(label);continue;
        }
        try{
          const next=engine.runRegexScript(rule,value);
          if(next.split(token).length!==2){skipped.push(label);continue;}
          if(next!==value){applied.push(label);value=next;}
        }catch{skipped.push(label);}
      }
    }
    const [before,after]=value.split(token);
    return {before,after,applied,skipped};
  }
  function live(){
    const [api,types,regex]=modules||[],current=api?.promptManager;
    if(!current?.activeCharacter)throw Error('酒馆当前预设还没准备好，请稍后刷新，或改用精选。');
    const reader=Object.create(current);
    reader.preparePrompt=p=>new types.Prompt({...p,content:text(p.content)});
    const prompts=reader.getPromptCollection('normal').collection;
    const rows=prompts.map(p=>block({...p,marker:current.getPromptById(p.identifier)?.marker},true));
    if(!rows.length)throw Error('当前没有启用的提示词，请检查酒馆预设。');
    return {name:manager().getSelectedPresetName()||'当前预设',rows,
      input:inputWrap(regex,0),earlier:inputWrap(regex,2)};
  }
  return {list,saved,live};
}

export function hostAdapter() {
  let inventory = new Map();
  async function sources(cardId) {
    const index = inventory = new Map();
    const ctx = context(), avatar = cardId || activeCard(ctx)?.avatar;
    if (!avatar) return [];
    const current = selectedCard(ctx, avatar);
    const card = current.shallow || !current.data ? await post('/api/characters/get', { avatar_url: avatar }) : current;
    const { world_info } = await import('/scripts/world-info.js');
    const files = await post('/api/characters/chats', { avatar_url: avatar, simple: true }).catch(()=>null);
    if (index !== inventory) throw Error('已选择其他资料。');
    const live = context(), isCurrent = activeCard(live)?.avatar === avatar;
    selectedCard(live, avatar);
    const options = [];
    function add(kind, key, name, count) {
      const id = [kind, avatar, key].map(encodeURIComponent).join(':');
      if (index.has(id)) return;
      index.set(id, { kind, key, avatar, name, embedded: kind === 'card' ? embedded : null });
      options.push({ id, name, kind, ...(count == null ? {} : { count }) });
    }
    const embedded = card.data?.character_book;
    if (embedded?.entries) add('card', '', '卡内嵌 · ' + (embedded.name || card.name), bookRows(embedded).length);
    const base = avatar.replace(/\.[^/.]+$/, '');
    const extra = world_info?.charLore?.find(row => row.name === base)?.extraBooks || [];
    const names = live.getWorldInfoNames();
    for (const name of [card.data?.extensions?.world, ...extra, isCurrent && live.chatMetadata?.world_info])
      if (name && names.includes(name)) add('book', name, name);
    const currentId = stem(isCurrent ? live.chatId : card.chat);
    const ids = Object.values(files || {}).map(f => f?.file_id || stem(f?.file_name)).filter(Boolean);
    if (isCurrent && currentId && live.chat?.length) add('chat', currentId, currentId);
    ids.sort((a, b) => Number(b === currentId) - Number(a === currentId));
    for (const id of ids) add('chat', id, id);
    for(const row of options)if(row.kind==='chat')row.current=Boolean(isCurrent&&row.name===currentId);
    if(!files)options.notice='没能读取聊天目录，角色书仍可选择。';
    return options;
  }
  async function read(id) {
    const source = inventory.get(id);
    if (!source) throw Error('请从所选角色的资料中重新选择。');
    const { kind, key, avatar, name } = source;
    const ctx = context(), current = selectedCard(ctx, avatar);
    let entries;
    if (kind === 'chat') {
      const rows = activeCard(ctx)?.avatar === avatar && stem(ctx.chatId) === key && ctx.chat?.length ? ctx.chat :
        await post('/api/chats/get', { avatar_url: avatar, ch_name: current.name, file_name: key });
      entries = chatEntries(rows, ctx);
    } else {
      let book;
      if (kind === 'card') {
        book = source.embedded;
      } else {
        try { book = await ctx.loadWorldInfo(key); }
        catch { throw Error('未能读取选中的世界书。'); }
      }
      entries = entriesOf(book, kind === 'card');
    }
    selectedCard(context(), avatar);
    if (inventory.get(id) !== source) throw Error('资料列表已更新，请重新选择。');
    if (!entries.length) throw Error('所选资料没有可读取的条目。');
    return { name, entries };
  }
  return { presets:presetReader(), profiles: () => [...available().keys()], profileId: name=>available().get(name)?.id, route: name=>routeOf(available().get(name)), checkConnections, cards, sources, read };
}
