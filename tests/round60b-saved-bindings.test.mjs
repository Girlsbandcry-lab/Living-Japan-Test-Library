import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { createAuthorWorkshop } from '../src/author-workshop.js';
import { createMapContentLibrary } from '../src/map-content-library.js';
import { createUserStore } from '../src/storage.js';
import { watchSubApiBindings } from '../src/sub-api-binding-sync.js';
import { resolveSubApiSlotConfig, sendSubApiRequest, writeSubApiPresetKey, deleteSubApiPresetKey } from '../src/sub-api-client.js';
import { UNBOUND_SUB_API_ERROR } from '../src/sub-api-bindings.js';

test('制作台未打开时也清理工程引用，重启后保持未挂载，保留独立选项与草稿正文', async () => {
  const files = new Map();
  const writes = [];
  const transportFor = filename => ({filename, read:async()=>structuredClone(files.get(filename) ?? null),
    write:async value=>{files.set(filename, structuredClone(value)); writes.push(filename);}});
  const mapId = 'japan';
  const store = createUserStore({mapId, boardId:mapId, transport:transportFor('user.json')});
  const library = createMapContentLibrary({transportFor, knownBoards:[mapId]});
  const workshop = createAuthorWorkshop({transportFor,library,store,mapId});
  await store.load();
  await workshop.load();
  await store.update(d => {
    d.livingJapanSettings.subApiPresets = [{id:'a'}, {id:'b'}];
    d.livingJapanSettings.subApiBindings = {anchorPlanner:'custom:a',postReplyCast:'custom:b',authorWorkbench:'st_profile:c'};
  });
  const keys=[];
  for (const [i,ref] of ['custom:a','custom:b','st_profile:c',undefined,'c'].entries()) {
    const row=await workshop.create({authorId:'local',workId:'stage-'+i,title:'舞台 '+i,version:1});
    keys.push(row.key);
    await workshop.update(row.key,d=>{
      d.workbenchCopilot={worldNotes:'旧工程的写作要求',...(ref===undefined?{}:{selectedProfileId:ref})};
    });
  }
  const profileList=[{id:'c'}];
  const handlers=new Map();
  const context={eventTypes:{CONNECTION_PROFILE_DELETED:'delete',APP_READY:'ready'},
    eventSource:{on:(k,cb)=>handlers.set(k,cb),off:k=>handlers.delete(k)}};
  const connect=()=>watchSubApiBindings({store,workshop,getContext:()=>context});
  let sync=connect();
  try {
    await sync.refresh();
    assert.equal((await workshop.read(keys[2])).workbenchCopilot.selectedProfileId,'st_profile:c');
    context.extensionSettings={connectionManager:{profiles:profileList}};
    context.ConnectionManagerRequestService={getSupportedProfiles:()=>profileList};
    await handlers.get('ready')();
    assert.equal((await workshop.read(keys[4])).workbenchCopilot.selectedProfileId,'st_profile:c');
    const before=writes.length;
    await store.update(d=>{d.livingJapanSettings.subApiPresets=[{id:'b'}];});
    await sync.refresh();
    assert.equal(writes.slice(before).filter(name=>name.startsWith('living-japan-author-draft-')).length,1);
    profileList.length=0;
    await handlers.get('delete')();
    assert.deepEqual(store.read().livingJapanSettings.subApiBindings,
      {anchorPlanner:'',postReplyCast:'custom:b',authorWorkbench:''});
    for(const [i,ref] of ['', 'custom:b','',undefined,''].entries()){
      assert.deepEqual((await workshop.read(keys[i])).workbenchCopilot,
        {worldNotes:'旧工程的写作要求',...(ref===undefined?{}:{selectedProfileId:ref})});
    }
    sync.destroy();
    assert.equal(handlers.size,0);
    await store.load();
    await workshop.load();
    profileList.push({id:'c'});
    sync=connect();
    await sync.refresh();
    assert.equal((await workshop.read(keys[2])).workbenchCopilot.selectedProfileId,'');
    assert.equal(store.read().livingJapanSettings.subApiBindings.authorWorkbench,'');
  } finally { sync.destroy(); }
});

test('本机 HTTP 验证在途流式降级沿用原模型和密钥，删除后的新任务零发网', {timeout:12000}, async t => {
  const received = [];
  let sawRequest, release;
  const firstRequest = new Promise(resolve => { sawRequest = resolve; });
  const hold = new Promise(resolve => { release = resolve; });
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const {model,stream} = JSON.parse(raw);
    received.push([req.url,model,req.headers.authorization,stream]);
    if (stream) {
      sawRequest();
      await hold;
      res.writeHead(400).end('stream not supported');
    } else {
      res.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify({choices:[{message:{content:'测试回执'}}]}));
    }
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => { release(); server.closeAllConnections(); server.close(); });
  const url = 'http://127.0.0.1:'+server.address().port;
  const keys = new Map();
  const storage = {getItem:k=>keys.get(k),setItem:(k,v)=>keys.set(k,v),removeItem:k=>keys.delete(k)};
  const initial = {id:'first',viaTavern:false,url:url+'/old/v1',model:'first-model'};
  const replacement = {id:'second',viaTavern:false,url:url+'/next/v1',model:'next-model'};
  const settings = {subApiPresets:[initial,replacement],subApiBindings:{authorWorkbench:'custom:first'}};
  writeSubApiPresetKey('first','fixture-key-first',storage);
  writeSubApiPresetKey('second','fixture-key-next',storage);
  t.after(() => { deleteSubApiPresetKey('first',storage); deleteSubApiPresetKey('second',storage); });
  const send = stream => sendSubApiRequest({...resolveSubApiSlotConfig(settings,'authorWorkbench',null,storage),
    messages:[{role:'user',content:'仅用于本地回环测试'}],stream,requireEndMarker:false});
  const running = send(true);
  await firstRequest;
  initial.model = 'edited-model';
  initial.url = url+'/changed/v1';
  settings.subApiPresets.shift();
  deleteSubApiPresetKey('first',storage);
  assert.throws(() => send(false),{message:UNBOUND_SUB_API_ERROR});
  assert.equal(received.length,1);
  release();
  assert.equal((await running).text,'测试回执');
  settings.subApiBindings.authorWorkbench='custom:second';
  assert.equal((await send(false)).text,'测试回执');
  assert.deepEqual(received,[
    ['/old/v1/chat/completions','first-model','Bearer fixture-key-first',true],
    ['/old/v1/chat/completions','first-model','Bearer fixture-key-first',false],
    ['/next/v1/chat/completions','next-model','Bearer fixture-key-next',false],
  ]);
});
