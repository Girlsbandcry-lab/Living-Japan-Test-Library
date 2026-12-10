let hostLibrary;
function libraryCode() {
  hostLibrary ??= fetch('/lib.js').then(response=>{
    if (!response.ok) throw new Error('酒馆模板工具库读取失败');
    return response.text();
  }).catch(error=>{ hostLibrary = null; throw error; });
  return hostLibrary;
}

// This function runs inside an opaque-origin iframe. Only structured-cloned data crosses the port.
function startRenderer() {
  window.addEventListener('message', async ({ports,data})=>{
    const port = ports[0];
    if (!port) return;
    try {
      const url = URL.createObjectURL(new Blob([data.library],{type:'text/javascript'}));
      let lodash;
      try { ({lodash} = await import(url)); } finally { URL.revokeObjectURL(url); }
      const {scopes,chat,floorIndex,characterId,character,userName,charName,worldEntries=[]} = data.snapshot;
      const message = chat[floorIndex];
      const variables = Object.assign({},scopes.global,scopes.initial,scopes.local,scopes.message);
      const stores = {...scopes,cache:variables};
      const messages = chat.filter(row=>row.visible);
      const roleMessages = role=>chat.filter(row=>!role || (role === 'user' ? row.is_user : role === 'system' ? row.is_system : !row.is_user && !row.is_system));
      const getChatMessages = (count=chat.length,end,role)=>{
        const rows = roleMessages(typeof end === 'string' ? end : role);
        const selection = typeof end === 'number' ? rows.slice(count,end) : count < 0 ? rows.slice(count) : rows.slice(0,count);
        return selection.map(row=>row.mes);
      };
      const getvar = (key,option={})=>{
        const opt = typeof option === 'string' ? {scope:option} : option;
        const values = stores[opt?.scope || 'cache'] || {};
        const raw = key == null ? values : lodash.get(values,key,opt?.defaults);
        if (opt?.index == null) return raw;
        return lodash.get(typeof raw === 'string' ? JSON.parse(raw) : raw,opt.index,opt.defaults);
      };
      const getVariables = ({type='chat',message_id='latest'}={})=>{
        if (type === 'message') return structuredClone(chat.at(message_id === 'latest' ? floorIndex : message_id)?.variables || {});
        return structuredClone(stores[type === 'chat' ? 'local' : type] || {});
      };
      const setvar = (key,value,option={})=>{
        const scope = typeof option === 'string' ? option : option?.scope;
        if (scope && stores[scope]) lodash.set(stores[scope],key,value);
        lodash.set(variables,key,value);
        return value;
      };
      const contextChat = chat.map(row=>({...row,variables:Object.assign([],{[row.swipe_id]:row.variables})}));
      const tavern = {name1:userName,name2:charName,chat:contextChat,chatMetadata:{variables:scopes.local},
        extensionSettings:{variables:{global:scopes.global}},characterId,characters:{[characterId]:character}};
      const activateWorldInfo = activations=>(world,uid,force)=>{
        const title = uid == null || typeof uid === 'boolean' ? world : uid;
        const book = uid == null || typeof uid === 'boolean' ? character?.data?.extensions?.world : world;
        const eligible = worldEntries.filter(entry=>!book || entry.world === book);
        const matches = entry=>entry.uid === title || entry.comment === title || typeof title !== 'number' && !!entry.comment?.match(title);
        const entry = eligible.find(matches) || worldEntries.find(matches);
        if (!entry) return null;
        activations.push({world:entry.world,uid:entry.uid,force:typeof uid === 'boolean' ? uid : !!force});
        return entry;
      };
      const env = {_:lodash,variables,getvar,setvar,getVariables,
        getLocalVar:(key,opt)=>getvar(key,{...opt,scope:'local'}),getGlobalVar:(key,opt)=>getvar(key,{...opt,scope:'global'}),
        getMessageVar:(key,opt)=>getvar(key,{...opt,scope:'message'}),getChatMessage:(index,role)=>roleMessages(role).at(index)?.mes || '',
        getChatMessages, getCurrentMessageId:()=>floorIndex,
        userName,charName,assistantName:charName,characterId,message_id:floorIndex,swipe_id:message?.swipe_id || 0,
        lastMessageId:floorIndex,lastUserMessage:messages.findLast(row=>row.is_user)?.mes || '',
        lastCharMessage:messages.findLast(row=>!row.is_user)?.mes || '',isDryRun:true,runType:'generate',
        TavernHelper:{getVariables}, Mvu:{getMvuData:getVariables},
        SillyTavern:{...tavern,getContext:()=>tavern},
      };
      Object.assign(window, {TavernHelper:env.TavernHelper,Mvu:env.Mvu,SillyTavern:env.SillyTavern,getVariables});
      port.onmessage = async ({data:{id,compiled,entry}})=>{
        try {
          const fn = new Function('return ('+compiled+')')();
          const activations = [], activewi = activateWorldInfo(activations);
          const locals = {...env,world_info:entry,activewi,activateWorldInfo:activewi};
          const text = await fn.call(locals,locals,value=>value,()=>'',error=>{throw error;});
          port.postMessage({id,text,activations});
        } catch(error) { port.postMessage({id,error:String(error.message || error)}); }
      };
      port.postMessage({id:0,text:'ready'});
    } catch(error) { port.postMessage({id:0,error:String(error.message || error)}); }
  },{once:true});
}

async function rendererPort(snapshot,signal) {
  const library = await libraryCode();
  signal?.throwIfAborted();
  const frame = document.createElement('iframe'), channel = new MessageChannel(), pending = new Map();
  frame.hidden = true;
  frame.sandbox = 'allow-scripts';
  frame.srcdoc = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\' blob:; style-src \'unsafe-inline\'"><script>('+startRenderer.toString()+')()<\/script>';
  let id = 0;
  const wait = key=>new Promise((resolve,reject)=>pending.set(key,{resolve,reject}));
  const ready = wait(0);
  function close() {
    for (const request of pending.values()) request.reject(new Error('本楼世界书读取已结束'));
    pending.clear();
    channel.port1.close();
    frame.remove();
    signal?.removeEventListener('abort',close);
  }
  channel.port1.onmessage = ({data})=>{
    const job = pending.get(data.id);
    if (!job) return;
    pending.delete(data.id);
    if (data.error) job.reject(new Error(data.error));
    else job.resolve(data);
  };
  signal?.addEventListener('abort',close,{once:true});
  frame.onload = ()=>frame.contentWindow.postMessage({library,snapshot},'*',[channel.port2]);
  document.body.append(frame);
  const timer = setTimeout(close,15000);
  try { await ready; } catch(error) { close(); throw error; } finally { clearTimeout(timer); }
  return {close,async run(compiled,entry) {
    signal?.throwIfAborted();
    const key = ++id, result = wait(key);
    channel.port1.postMessage({id:key,compiled,entry});
    const job = pending.get(key);
    const timer = setTimeout(()=>{
      pending.delete(key);
      job.reject(new Error('世界书模板求值超时'));
    },5000);
    try { return await result; } finally { clearTimeout(timer); }
  }};
}

export function floorTemplateRenderer(api,snapshot,signal) {
  let realm;
  const cache = new Map();
  const activated = new Map();
  return {async render(content,entry) {
    if (!content.includes('<%')) return content;
    if (!api?.compileTemplate) throw new Error('酒馆未提供可独立运行的 EJS 编译器');
    realm ??= rendererPort(snapshot,signal);
    const port = await realm;
    if (!cache.has(content)) {
      const sandbox = {run:fn=>fn.toString()};
      cache.set(content,api.compileTemplate(content,{sandbox}).then(template=>template({})));
    }
    const compiled = await cache.get(content);
    const result = await port.run(compiled,entry);
    for (const item of result.activations || []) activated.set(JSON.stringify([item.world,item.uid]),item);
    return result.text;
  }, activated, async close() { if (realm) await realm.then(port=>port.close(),()=>{}); }};
}
