import {esc} from './dom.js';
import {isWorkPlaceId} from '../src/place-numbers.js';
import {requestLeavePlaceExclusiveModal} from '../src/place-exclusive-entries.js';

export function workshopTargetMarkup(target, {shadowed = false, id, placeId = id, allowPersonalSwitch = true} = {}) {
  if (target?.type !== 'work') return '';
  return `<div class="lj-write-target" data-workshop-target="work"><span class="lj-write-target-label">写入：作品草稿 ·《${esc(target.title)}》</span>${allowPersonalSwitch ? '<button type="button" data-workshop-personal>切回个人存档</button>' : ''}${shadowed ? `<button type="button" class="lj-write-target-shadow" data-workshop-compare data-place-id="${esc(placeId || '')}">此处有优先显示的个人稿 · 对比或移交</button>` : ''}</div>`;
}

const action = (name,label,attrs='') => `<button type="button" class="lj-draft-button" data-draft-action="${name}" ${attrs}>${label}</button>`;
const namespaced = (file,id) => isWorkPlaceId(id) && id.startsWith(`@work:${file.authorId}/${file.workId}/`);
const confirmButtons = [{id:'cancel',label:'取消'},{id:'apply',label:'继续',primary:true}];
const empty = message => `<p class="lj-draft-empty">${message}</p>`;

// LJ-R48-DRAFT-DRAWER: selection, preview and the active write target are separate controls.
export function createAuthorDrafts(ui) {
  const {workshop,localWorks,catalog} = ui.bridge;
  const doc = document;
  if (!doc.getElementById('ljAuthorDraftStyle')) {
    const link = doc.createElement('link');
    link.id = 'ljAuthorDraftStyle'; link.rel = 'stylesheet'; link.href = new URL('./author-drafts.css',import.meta.url).href;
    doc.head.append(link);
  }
  let dialog, key, busy = false, status = '', migration = null;
  const chosen = new Set();

  async function changeTarget(next) {
    const before = workshop.getTarget();
    if ((before.key || null) === next) return true;
    if (!await requestLeavePlaceExclusiveModal(doc,ui.ask) || !await ui.reader.close(ui.ask) || !await ui.placeEditor.requestLeave({ask:ui.ask})) return false;
    if (await globalThis.LivingJapanView?.modules?.map?.isLivingAreaDrawing?.())
      await globalThis.LivingJapanView.modules.map.cancelLivingAreaDraw({returnToSource:false});
    await workshop.setTarget(next);
    await ui.refresh();
    return true;
  }

  function mount() {
    if (dialog) return;
    dialog = doc.createElement('dialog');
    dialog.dataset.authorDrafts = '';
    dialog.className = 'lj-author-drafts';
    dialog.setAttribute('aria-labelledby','ljDraftTitle');
    dialog.innerHTML = `<header><h2 id="ljDraftTitle">作品草稿箱</h2>${action('close','关闭','aria-label="关闭作品草稿箱"')}</header><div class="lj-draft-toolbar">${action('create','新建草稿')}${action('import-installed','从已装作品重编')}${action('import-file','从文件重编')}</div><div class="lj-draft-grid"><nav class="lj-draft-list" aria-label="草稿列表"></nav><main class="lj-draft-detail"></main></div><footer class="lj-draft-footer" role="status" aria-live="polite"></footer>`;
    dialog.addEventListener('cancel',event => {event.preventDefault(); if (!busy) close();});
    dialog.addEventListener('click',event => {void click(event);});
    dialog.addEventListener('change',event => {
      const id = event.target.dataset.draftPersonalId;
      if (id) {
        if (event.target.checked) chosen.add(id); else chosen.delete(id);
        syncMigration();
      }
    });
    doc.body.append(dialog);
  }
  function close() {
    dialog?.close();
    migration = null; chosen.clear(); status = '';
  }

  function rowMarkup(row,file,withdrawn=false) {
    const id = esc(row.id), label = esc(row.name || catalog.get?.(row.id)?.name || row.id);
    const asset = `data-draft-id="${id}"`;
    return `<li><button type="button" class="lj-draft-asset-name" data-draft-action="${withdrawn ? 'asset-withdrawn' : 'asset-edit'}" ${asset}><span>${label}</span><small>${id}</small></button><div>${!withdrawn && isWorkPlaceId(row.id) && !namespaced(file,row.id) ? action('asset-withdraw','撤下',asset) : ''}${action('asset-remove','移出',`${asset} aria-label="移出 ${label}"`)}</div></li>`;
  }

  function assetSections(file) {
    const own = [], patches = [];
    for (const row of file.places) (namespaced(file,row.id) ? own : patches).push(row);
    const withdrawn = (file.withdrawnPlaceIds || []).map(id => ({id}));
    return [[own,'作品新建地点与生活带',false],[patches,'官方和上游地点改动',false],[withdrawn,'已撤下的上游地点',true]]
      .filter(([rows]) => rows.length).map(([rows,label,removed]) => `<section class="lj-draft-assets"><h3>${label} <span>${rows.length}</span></h3><ul>${rows.map(row => rowMarkup(row,file,removed)).join('')}</ul></section>`).join('') || empty('这个草稿箱还没有改动。');
  }
  function migrationOptions(items) {
    return items.flatMap(item => {
      if (item.custom) return [{key:item.id,choice:item.id,id:item.id,title:item.name,
        detail:['个人新建地点',typeof item.body === 'string' && '常驻正文',item.entries.length && `${item.entries.length} 条专属词条`].filter(Boolean).join(' · ')}];
      const option = (piece,detail,entryId) => ({key:JSON.stringify([item.id,piece,entryId]),id:item.id,
        choice:{id:item.id,piece,entryId},title:item.name,detail});
      return [
        ...(Object.keys(item.fields).length ? [option('fields','地点资料修改')] : []),
        ...(typeof item.body === 'string' ? [option('body','常驻正文')] : []),
        ...item.entries.map(entry => option('entry','专属词条 · ' + entry.title,entry.id)),
      ];
    });
  }

  function migrationMarkup() {
    const options = migrationOptions(migration);
    return `<section class="lj-draft-migration" aria-label="从个人存档拣选迁入"><header><h3>从个人存档拣选迁入</h3>${action('cancel-migrate','返回草稿')}</header>${options.length ? `<ul>${options.map(item => `<li><label><input type="checkbox" data-draft-personal-id="${esc(item.key)}" ${chosen.has(item.key) ? 'checked' : ''}><span>${esc(item.title)}<small>${esc(item.detail)}</small></span></label></li>`).join('')}</ul><div class="lj-draft-actions"><span data-draft-selected-count></span>${action('copy-personal','复制进草稿箱')}${action('move-personal','正式移交草稿箱')}</div>` : empty('这个地图没有可迁入的个人资料。')}</section>`;
  }

  function syncMigration() {
    const count = dialog?.querySelector('[data-draft-selected-count]');
    if (count) count.textContent = `已选 ${chosen.size} 项`;
    for (const button of dialog?.querySelectorAll('[data-draft-action="copy-personal"],[data-draft-action="move-personal"]') || []) button.disabled = busy || !chosen.size;
  }

  async function refresh() {
    if (!dialog?.open) return;
    const list = workshop.list();
    if (!list.some(row => row.key === key)) key = workshop.getTarget().key || list[0]?.key;
    const selected = list.find(row => row.key === key), target = workshop.getTarget();
    const nav = dialog.querySelector('.lj-draft-list'), main = dialog.querySelector('.lj-draft-detail');
    const focus = doc.activeElement?.closest('[data-draft-action]'), focusedKey = focus?.dataset.draftKey, cmd = focus?.dataset.draftAction;
    const oldScroll = main.scrollTop, navScroll = nav.scrollTop;
    nav.innerHTML = list.map(row => `<button type="button" class="lj-draft-choice" data-draft-action="select" data-draft-key="${esc(row.key)}" aria-current="${row.key === key ? 'true' : 'false'}"><b>${esc(row.title)}</b><small>v${row.version}${row.key === target.key ? ' · 正在写入' : ''}${row.preview ? ' · 预览中' : ''}</small></button>`).join('');
    if (selected) {
      const file = await workshop.read(selected.key);
      const source = file.basedOn ? `<small>基于《${esc(file.basedOn.title)}》v${file.basedOn.version}</small>` : '';
      if (key !== selected.key || !dialog?.open) return;
      main.innerHTML = migration ? migrationMarkup() : `<div class="lj-draft-head"><div><h3>${esc(selected.title)}</h3><small>${esc(selected.authorId)}/${esc(selected.workId)} · v${selected.version}</small>${source}</div><div class="lj-draft-actions">${action('target',selected.key === target.key ? '当前写入目标' : '设为写入目标',selected.key === target.key ? 'disabled' : '')}${action('preview','在当前聊天与地图预览',`aria-pressed="${Boolean(selected.preview)}"`)}</div></div>${assetSections(file)}<div class="lj-draft-actions lj-draft-export">${action('migrate','从个人存档迁入')}${action('export','校验并导出作品包','data-draft-primary')}</div>`;
    } else main.innerHTML = empty('新建草稿，或从一份已有地点作品开始。');
    dialog.querySelector('.lj-draft-footer').textContent = status || workshop.getPreviewError()?.message || '';
    nav.scrollTop = navScroll; main.scrollTop = oldScroll;
    if (cmd) [...dialog.querySelectorAll('[data-draft-action]')].find(node => node.dataset.draftAction === cmd && (!focusedKey || node.dataset.draftKey === focusedKey))?.focus({preventScroll:true});
    syncMigration();
  }

  async function open() {
    mount();
    if (!dialog.open) dialog.showModal();
    await workshop.load();
    await refresh();
    return true;
  }

  async function draftForm(file) {
    if (file) {
      const choice = await ui.ask({title:`重编《${file.title}》`,message:`${file.authorId}/${file.workId} · v${file.version}`,
        choices:[{id:'cancel',label:'取消'},{id:'derive',label:'二创衍生改版'},{id:'iterate',label:'原作者版本迭代',primary:true}]});
      if (choice === 'iterate') return workshop.importWork(file,{mode:'iterate'});
      if (choice !== 'derive') return null;
    }
    const fields = [{id:'title',label:'作品标题',value:file ? `${file.title}（改版）` : ''},
      {id:'authorId',label:'作者标识 · 小写字母、数字和连字符',value:''},
      {id:'workId',label:'作品标识 · 小写字母、数字和连字符',value:''}];
    if (!file) fields.push({id:'version',label:'版本号',value:'1',type:'number',min:1,step:1});
    let error = '';
    while (true) {
      const response = await ui.ask({title:file ? '填写二创作品信息' : '新建空白草稿',message:error,fields,
        choices:[{id:'cancel',label:'取消'},{id:'apply',label:'建立草稿箱',primary:true}]});
      if (response?.id !== 'apply') return null;
      try { return await (file ? workshop.importWork(file,{mode:'derive',...response.values}) : workshop.create(response.values)); }
      catch (failure) {
        error = failure.message;
        for (const field of fields) field.value = response.values[field.id];
      }
    }
  }
  async function installedFile() {
    const index = await localWorks.list(), mapId = ui.bridge.board?.mapId || ui.bridge.board?.id || 'japan';
    const works = index.maps.find(map => map.mapId === mapId)?.works || [];
    if (!works.length) throw new Error('当前地图没有安装过地点作品。');
    const result = await ui.ask({title:'选择要重编的已装作品',fields:[{id:'work',label:'已装作品',value:'0',
      options:works.map((row,index) => ({value:String(index),label:`${row.title} · v${row.version}`}))}],choices:confirmButtons});
    if (result?.id !== 'apply') return null;
    const {authorId,workId,version} = works[Number(result.values.work)];
    return localWorks.readVersion({type:'places',mapId,authorId,workId,version});
  }
  async function localFile() {
    const input = doc.createElement('input');
    input.type = 'file'; input.accept = '.json,application/json'; input.hidden = true;
    const file = await new Promise(resolve => {
      input.onchange = () => resolve(input.files[0]); input.oncancel = () => resolve(null);
      dialog.append(input); input.click();
    });
    input.remove();
    if (!file) return null;
    try { return JSON.parse((await file.text()).replace(/^\uFEFF/,'')); }
    catch { throw new Error('所选文件无法读取，请选择一份有效的地点作品 JSON。'); }
  }
  function download({filename,json}) {
    const href = URL.createObjectURL(new Blob([json],{type:'application/json'}));
    const link = doc.createElement('a'); link.href = href; link.download = filename;
    dialog.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(href),1000);
  }

  async function comparePersonal(id) {
    const target = workshop.getTarget();
    if (!id || target.type !== 'work') return;
    const [snapshot, personal] = await Promise.all([
      ui.bridge.session.runtime.readPlaceEdit(id,{writeTarget:target}),workshop.listPersonal(),
    ]);
    const local = personal.find(item => item.id === id);
    const work = snapshot.values;
    const choice = await ui.ask({title:'对比作品草稿与个人修改',message:'聊天与地图优先显示个人修改。',sections:[
      {label:`作品草稿 · ${target.title}`,open:true,rows:[{label:work.name,notes:[work.summary,snapshot.bodyVariants[0]?.body]}]},
      {label:'个人修改',open:true,rows:[{label:local?.fields.name || local?.name || id,notes:[local?.fields.summary,local?.body,...(local?.entries || []).map(entry => entry.title)].filter(Boolean)}]},
    ],choices:[{id:'close',label:'关闭'},{id:'migrate',label:'打开个人档迁入',primary:true}]});
    if (choice === 'migrate') {
      key = target.key;
      await open();
      migration = await workshop.listPersonal();
      chosen.clear();
      for (const option of migrationOptions(migration)) if (option.id === id) chosen.add(option.key);
      await refresh();
    }
  }

  async function click(event) {
    const button = event.target.closest('[data-draft-action]');
    if (!button || busy) return;
    const {draftAction:cmd,draftId:id,draftKey} = button.dataset;
    if (cmd === 'close') { close(); return; }
    busy = true; status = '';
    dialog.setAttribute('aria-busy','true');
    dialog.querySelector('.lj-draft-footer').textContent = '';
    syncMigration();
    try {
      if (cmd === 'select') { key = draftKey; migration = null; chosen.clear(); }
      else if (cmd === 'create') { const row = await draftForm(); if (row) key = row.key; }
      else if (cmd === 'import-installed' || cmd === 'import-file') {
        const file = await (cmd === 'import-installed' ? installedFile() : localFile());
        if (file) { const row = await draftForm(file); if (row) key = row.key; }
      }
      else if (cmd === 'target') await changeTarget(key);
      else if (cmd === 'preview') await workshop.setPreview(key,button.getAttribute('aria-pressed') !== 'true');
      else if (cmd === 'migrate') { migration = await workshop.listPersonal(); chosen.clear(); }
      else if (cmd === 'cancel-migrate') { migration = null; chosen.clear(); }
      else if (cmd === 'copy-personal' || cmd === 'move-personal') {
        const mode = cmd === 'copy-personal' ? 'copy' : 'move';
        const confirmed = mode === 'copy' || await ui.ask({title:'确认正式移交',message:'草稿保存成功后，会清除个人存档里对应的资料。',choices:[{id:'cancel',label:'取消'},{id:'move',label:'正式移交',primary:true}]}) === 'move';
        if (confirmed) {
          const selection = migrationOptions(migration).filter(option => chosen.has(option.key)).map(option => option.choice);
          const count = await workshop.migratePersonal(key,selection,{mode});
          status = `已${mode === 'copy' ? '复制' : '移交'} ${count} 项个人资料`;
          migration = null; chosen.clear();
        }
      }
      else if (cmd === 'export') {
        const file = await workshop.export(key);
        download(file); status = '校验通过，已开始下载作品包。';
      }
      else if (cmd === 'asset-edit') {
        if (await changeTarget(key)) {
          close();
          await ui.placeEditor.open(id);
        }
      }
      else if (cmd === 'asset-withdraw') {
        const answer = await ui.ask({title:'撤下上游地点',message:'这处地点会从此作品改版中撤下。',choices:[{id:'cancel',label:'取消'},{id:'withdraw',label:'撤下地点',primary:true}]});
        if (answer === 'withdraw') await workshop.withdrawAsset(key,id);
      }
      else if (cmd === 'asset-withdrawn') {
        const row = await workshop.readWithdrawn(key,id) || await catalog.resolve(id);
        await ui.ask({title:row?.name || id,message:[row?.summary,row?.body].filter(Boolean).join('\n') || '这处地点已从当前作品撤下。',choices:[{id:'close',label:'关闭'}]});
      }
      else if (cmd === 'asset-remove') {
        const answer = await ui.ask({title:'从草稿箱移出',message:'请选择如何处理这一项草稿改动。',choices:[{id:'cancel',label:'取消'},
          {id:'personal',label:'转为个人存档保留'},{id:'delete',label:'彻底删除该项草稿改动'}]});
        if (answer !== 'cancel' && answer) await workshop.removeAsset(key,id,{mode:answer});
      }
    } catch (error) {
      if (dialog.open) status = error.message; else ui.notify(error.message,'error');
    } finally {
      busy = false; dialog.removeAttribute('aria-busy'); await refresh();
    }
  }

  return {open,close,refresh,usePersonal:() => changeTarget(null),comparePersonal};
}
