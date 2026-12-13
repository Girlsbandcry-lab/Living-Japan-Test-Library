// This file stands in for the host. All Living-Japan/ modules run unmodified.
const nativeFetch = window.fetch.bind(window);
const localEdits = new Map();
const json = value => Response.json(value);
const noFile = () => new Response(null, {status:404});
const root = new URL('./', location.href);
window.fetch = async (input, options = {}) => {
  const url = new URL(input instanceof Request ? input.url : input, location.href);
  const path = url.pathname;
  if (url.origin !== location.origin) return new Response(null,{status:503});
  if (path.startsWith('/user/files/')) {
    const name = decodeURIComponent(path.slice('/user/files/'.length));
    if (localEdits.has(name)) {
      const bytes = localEdits.get(name);
      return bytes === null ? noFile() : new Response(bytes, {headers:{'Content-Type':name.endsWith('.gz')?'application/gzip':'application/json'}});
    }
    return nativeFetch(input,options);
  }
  if (path === '/api/files/upload') {
    const {name,data} = JSON.parse(options.body);
    const bytes = Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    localEdits.set(name,bytes);
    return json({path:'user/files/'+name});
  }
  if (path === '/api/files/delete') {
    const {path:filePath} = JSON.parse(options.body);
    localEdits.set(filePath.split('/').pop(),null);
    return json({});
  }
  if (path === '/api/extensions/discover') return json([{name:'third-party/Living-Japan',type:'local'}]);
  if (path === '/api/extensions/version') return json({isUpToDate:true});
  if (path.startsWith('/api/')) return new Response(null,{status:501});
  return nativeFetch(input,options);
};
document.getElementById('extensions_settings').addEventListener('click',event=>{
  const header=event.target.closest('.inline-drawer-toggle');
  if(header)header.closest('.inline-drawer').classList.toggle('open');
});
const listeners = new Map(), macros = new Map();
const eventTypes = Object.fromEntries(['APP_READY','GENERATION_AFTER_COMMANDS','MESSAGE_SENT','GENERATE_AFTER_DATA','GENERATION_ENDED','GENERATION_STOPPED','CHAT_CHANGED'].map(k=>[k,k]));
const eventSource = {
  on(k,fn){if(!listeners.has(k))listeners.set(k,new Set());listeners.get(k).add(fn);},
  off(k,fn){listeners.get(k)?.delete(fn);},
  removeListener(k,fn){this.off(k,fn);},
  async emit(k,...args){for(const fn of listeners.get(k)||[]) await fn(...args);}
};
const context = {
  chat:[],eventTypes,event_types:eventTypes,eventSource,extensionSettings:{},
  getRequestHeaders:()=>({'Content-Type':'application/json'}),
  macros: {
    register: (name, definition) => macros.set(name, typeof definition === 'function' ? definition : definition.handler),
    registry: { unregisterMacro: name => macros.delete(name) },
  },
  saveSettingsDebounced(){},stopGeneration(){}
};
globalThis.SillyTavern={getContext:()=>context};
const status = document.getElementById('previewStatus'), box = document.getElementById('send_textarea'), simulate = document.getElementById('simulate');
async function runTurn(bridge,messages) {
  const latest=messages.at(-1);
  if(!latest?.is_user) throw Error('最后一条测试消息需为用户发言');
  context.chat=structuredClone(messages.slice(0,-1));
  await eventSource.emit(eventTypes.GENERATION_AFTER_COMMANDS,'normal',{},false);
  context.chat.push(structuredClone(latest));
  await eventSource.emit(eventTypes.MESSAGE_SENT,context.chat.length-1);
  const prompt=macros.get(bridge.engine.data.macroName)();
  await eventSource.emit(eventTypes.GENERATE_AFTER_DATA,{prompt},false);
  await eventSource.emit(eventTypes.GENERATION_ENDED);
  return bridge.session.runtime.getLastActualInjection();
}
try {
  await import('/Living-Japan/index.js');
  const bridge=await globalThis.LivingJapanReady;
  await eventSource.emit(eventTypes.APP_READY);
  const requested = location.pathname.match(/^\/(desktop|portrait|mobile)\.html$/)?.[1];
  if (requested) {
    if (!(await bridge.setLayout(requested))) throw Error('指定布局未能打开');
    await bridge.open();
  }
  async function checkData() {
    const response = await nativeFetch('/preview/pack-inventory.json');
    if (!response.ok) throw Error('没有读取到本次预览的地区包清单');
    const expected = await response.json();
    const snapshot = bridge.packManager.getRuntimeSnapshot();
    const manifest = snapshot.manifests.find(item => item.id === 'metro');
    const tables = snapshot.manifests.flatMap(item => item.nationalManifestFragment?.canonicalPlaces?.placeTables || []);
    const count = tables.reduce((total, table) => total + (table.reserve ? 0 : table.count), 0);
    const reserveCount = tables.reduce((total, table) => total + (table.reserve ? table.count : 0), 0);
    const activePacks = snapshot.activePackIds;
    const blockCount = Object.keys(snapshot.chunks).length;
    const versions = new Map(snapshot.manifests.map(item => [item.id, item.version]));
    const enabled = new Set(activePacks);
    if (count !== expected.places || reserveCount !== expected.reservePlaces || enabled.size !== expected.packages.length ||
        expected.packages.some(({id, version}) => !enabled.has(id) || versions.get(id) !== version) ||
        blockCount !== Object.keys(expected.chunks).length ||
        Object.entries(expected.chunks).some(([hash, bytes]) => snapshot.chunks[hash]?.bytes !== bytes))
      throw Error('扩展载入的地区、版本、地点或内容块与本次预览资料不符');
    const part = tables.find(item => !item.reserve && item.count > 0);
    const data = await bridge.packManager.readResource('data/national/' + part.path);
    if (!data.ok) throw Error('扩展未能读取正式地点分片');
    const {placeRevisions,revisedTableRows}=await import('/Living-Japan/src/regional-place-codec.js');
    const deltas=await Promise.all(snapshot.manifests.flatMap(item=>{
      const path=item.nationalManifestFragment?.canonicalPlaces?.placeDeltaPath;
      return path?[bridge.packManager.readResource('data/national/'+path).then(response=>{
        if(!response.ok) throw Error('扩展未能读取地点更新');
        return response.json();
      })]:[];
    }));
    const rows=revisedTableRows(await data.json(),part,placeRevisions(deltas));
    if (rows.length !== part.count) throw Error('读取到的地点数量与分片清单不符');
    return { version: manifest.version, places:count, reservePlaces:reserveCount, installedBlocks:blockCount, activePacks,
      probe:{ path:part.path, rows:rows.length, firstPlace:{ id:rows[0].id, name:rows[0].name } } };
  }
  window.LivingJapanPreview = { checkData };
  const result = await checkData();
  const reserve = result.reservePlaces ? '，另有 ' + result.reservePlaces.toLocaleString('zh-CN') + ' 个选装街角地点' : '';
  status.textContent = '已载入 ' + result.activePacks.length + ' 个资料包，共 ' + result.places.toLocaleString('zh-CN') + ' 个正式地点和结构对象' + reserve + '。浏览器已读出一组正式地点，共 ' + result.probe.rows + ' 条。';
  simulate.disabled = false;
  simulate.onclick = async () => {
    if (!box.value.trim()) return;
    simulate.disabled = true;
    try {
      const record = await runTurn(bridge,[{is_user:true,is_system:false,mes:box.value}]);
      if (record.status!=='expanded') {
        status.textContent=record.error?.message || '这轮没有展开背景，请查看「诊断」的上轮记录。';
        return;
      }
      const {diagnosticResults}=await import('/Living-Japan/ui/diagnostic-results.js');
      const data=bridge.engine.data, packages=new Map(data.packages.map(item=>[item.id,item]));
      const rows=diagnosticResults(record,{data,packageById:id=>packages.get(id),placeById:id=>bridge.catalog?.get?.(id)});
      const n=status=>rows.filter(row=>row.status===status).length;
      status.textContent=rows.length
        ? '上轮记录 · 已展开 '+n('injected')+' 项 · 被关闭 '+n('closed')+' 项 · 没写正文 '+n('empty')+' 项'
        : '上轮记录已保存，请到「诊断」查看。';
    } catch (error) { status.textContent = error.message; }
    finally { simulate.disabled = false; }
  };
} catch (error) { status.textContent = '启动失败：' + error.message; console.error(error); }
