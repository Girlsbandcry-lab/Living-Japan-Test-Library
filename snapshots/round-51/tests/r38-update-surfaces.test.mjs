import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import test from 'node:test';
import { runLayoutCheck, systemBrowser } from './helpers/browser-layouts.mjs';

function makeFixture() {
  const names = {common:'公共底图',metro:'首都圈',hokkaido:'北海道',kinki:'近畿'};
  const registry = {schemaVersion:2, setupComplete:true, packages:{}, chunks:{}};
  const catalog = {schemaVersion:2, changelog:[{summary:'新增车站入口'}], packages:[]};
  const blocks = {};
  for (const [id,name] of Object.entries(names)) {
    const dependencies = id === 'common' ? [] : ['common'];
    const old = {schemaVersion:2, id, name, version:'old', dependencies, files:{}, chunks:[]};
    if (id !== 'kinki') registry.packages[id] = {enabled:id === 'metro', installed:{version:'old', manifest:old}};
    const data = gzipSync(JSON.stringify({id}));
    const chunk = {id, bytes:data.byteLength, url:id+'.gz', sha256:createHash('sha256').update(data).digest('hex')};
    blocks[chunk.url] = data.toString('base64');
    catalog.packages.push({...old, version:'new', manifestUrl:id+'.json', chunks:[chunk]});
  }
  return {registry,catalog,blocks};
}

async function checkSurfaces() {
  const ensure = (ok,msg) => { if (!ok) throw Error(msg); };
  const q = selector => document.querySelector(selector);
  const {registry,catalog,blocks} = fixture;
  const files = new Map(), downloaded = [];
  const registryPath = '/user/files/living-japan-region-packs.json';
  files.set(registryPath, JSON.stringify(registry));
  const sourceUrl = 'https://example.invalid/catalog.json';
  const manager = createRegionPackManager({sourceUrl, fetcher: async (url,options={}) => {
    if (options.method === 'POST') {
      const data = JSON.parse(options.body);
      if (url === '/api/files/upload') {
        const path = '/user/files/'+data.name;
        files.set(path, Uint8Array.from(atob(data.data), c => c.charCodeAt(0)));
        return Response.json({path});
      }
      throw Error('未预期写入 '+url);
    }
    if (files.has(url)) return new Response(files.get(url));
    if (url === sourceUrl) return Response.json(catalog);
    const key = new URL(url).pathname.slice(1);
    if (Object.hasOwn(blocks,key)) {
      downloaded.push(key);
      return new Response(Uint8Array.from(atob(blocks[key]), c=>c.charCodeAt(0)));
    }
    const entry = catalog.packages.find(row=>row.manifestUrl === key);
    if (entry) return Response.json(entry);
    throw Error('测试资料缺失 '+url);
  }});
  await manager.load();
  const hostParents = ['extensionsMenu','extensions_settings'].map(id=>{
    if (document.getElementById(id)) return null;
    const target=document.createElement('div'); target.id=id; document.body.append(target); return target;
  });
  let setProgram, programs=0, openings=0;
  const board='alternate', store={theme:'day',read(){return {extensionUi:{theme:this.theme}};}};
  const panel=createRegionPackPanel({manager,store,getBoard:()=>board});
  const notices=createUpdateNotices({manager,updates:{getState:()=>({}),subscribe(fn){setProgram=fn;return ()=>{};}},
    updateProgram:()=>programs++,openPackUpdates:focusId=>panel.open({focusId,updatesOnly:true})});
  const host=registerHostEntries({store,open:()=>openings++,onPackUpdate:()=>notices.openPackUpdates(),onProgramUpdate:()=>notices.updateProgram()});
  const stop=notices.subscribe(value=>host.setUpdateSummary(value));
  const dots=mountUpdateIndicator({bridge:{updateNotices:notices}});
  const badge=q('.lj-host-badge'), wand=q('.lj-host-update-dot'), box=q('.lj-host-update-box'), packBadge=q('.lj-host-pack-count');
  const workspaceDots=Array.from(document.querySelectorAll('.lj-update-indicator'));
  const checkKind=(kind,label) => {
    ensure(badge.hidden===!label && badge.textContent===label, '抽屉状态 '+badge.textContent);
    ensure(wand.hidden===!label && wand.closest('.lj-host-entry').dataset.updateTrack===kind,'魔棒状态 '+kind);
    ensure(workspaceDots.length>1 && workspaceDots.every(d=>d.hidden===!label && d.dataset.updateTrack===kind),'顶栏状态 '+kind);
  };
  try {
    checkKind('none','');
    setProgram({available:true}); checkKind('program','程序可更新');
    box.querySelector('button').click(); ensure(programs===1 && openings===0,'宿主程序按钮绕经工作区');
    setProgram({available:false}); await manager.refreshCatalog(); checkKind('packs','资料包可更新');
    ensure(box.hidden && !packBadge.hidden && packBadge.textContent.includes('待更 2'),'单轨资料状态');
    setProgram({available:true}); checkKind('both','2 项可更新');
    q('[data-lj-host-action="packages"]').click();
    const dialog=q('.lj-pack-dialog'), banner=q('.lj-pack-update-banner'), all=q('[data-pack-action="update-all"]');
    const expected=catalog.packages.slice(0,3).reduce((n,p)=>n+p.chunks[0].bytes,0);
    ensure(dialog.open && !banner.hidden && document.activeElement===all,'从其他板块直达地区更新');
    ensure(banner.textContent.includes('首都圈、北海道') && banner.textContent.includes(expected+' B') && banner.textContent.includes('新增车站入口'),'包名、共享块去重体积与变更记录 '+banner.textContent);
    ensure(all.textContent==='一键更新全部（2）' && dialog.querySelectorAll('[data-has-update="true"]').length===2,'已装包状态');
    for (const theme of ['day','night']) {
      store.theme=theme; await panel.open({updatesOnly:true});
      ensure(dialog.dataset.theme===theme,'弹窗主题');
      const rect=all.getBoundingClientRect(), frame=dialog.getBoundingClientRect();
      ensure(rect.width>0 && rect.left>=frame.left && rect.right<=frame.right,'更新按钮越过弹窗');
    }
    const done=new Promise((resolve,reject)=>{
      const finish=manager.subscribe(state=>{
        if (state.operation?.phase==='error') { finish(); reject(Error(state.operation.error)); }
        if (state.operation?.packId==='hokkaido' && state.operation.phase==='ready') { finish(); resolve(); }
      });
    });
    all.click(); await done;
    ensure(downloaded.join(',')==='common.gz,metro.gz,hokkaido.gz','依赖顺序和公共块下载次数 '+downloaded);
    ensure(!manager.getUpdateSummary().available && banner.hidden && packBadge.hidden,'全更后资料提醒');
    const after=manager.getState();
    ensure(after.packages.hokkaido.enabled===false && !after.packages.kinki && !q('[data-has-update="true"]'),'停用包保留停用且未安装包未下载');
    checkKind('program','程序可更新');
    setProgram({available:false});checkKind('none','');
    return {downloaded,bytes:expected};
  } finally {
    stop();dots.destroy();host();notices.destroy();panel.destroy();hostParents.forEach(node=>node?.remove());
  }
}

const imports = [
  "import {createRegionPackManager} from '/src/region-pack-manager.js';",
  "import {createRegionPackPanel} from '/src/region-pack-panel.js';",
  "import {createUpdateNotices} from '/src/update-notices.js';",
  "import {registerHostEntries} from '/src/host-entries.js';",
  "import {mountUpdateIndicator} from '/ui/update-indicator.js';",
].join('\n');

test('三个布局的宿主与顶栏同步三种提醒；另一板块直达更新，已装包依次校验、共用块只下载一次', systemBrowser, async t=>{
  const script=imports+'\nconst fixture='+JSON.stringify(makeFixture())+';';
  const results=await runLayoutCheck(t,['desktop','portrait','mobile'],script,checkSurfaces,{'/test-ready.json':{}});
  assert.deepEqual(results,['ok','ok','ok']);
});
