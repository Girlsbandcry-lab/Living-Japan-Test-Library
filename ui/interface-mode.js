import { componentKey, publicationVersionKey } from '../src/portable-components.js';
import { confirmAddonChange,workChangeNotices } from './local-work-list.js';

// LJ-OFFLINE-INTERFACE-MODE: all three layouts share a preference and preserve the current edit before switching.
export function interfaceMode(ui) {
  const stored = ui.bridge?.store?.read()?.extensionUi?.interfaceMode;
  return ui.bridge?.interfacePreferences?.getMode(stored) ?? (stored === 'simple' ? 'simple' : 'author');
}

export function showInterfaceMode(ui) {
  const mode = interfaceMode(ui);
  document.body.dataset.interfaceMode = mode;
  for (const button of document.querySelectorAll('[data-mode-switch]')) {
    const active = button.dataset.modeSwitch === mode;
    button.classList.toggle('on', active);
    button.setAttribute('aria-pressed', String(active));
  }
  for (const button of document.querySelectorAll('[data-mode-cycle]')) {
    const isAuthor = mode === 'author';
    button.textContent = isAuthor ? '作者' : '用户';
    button.classList.toggle('on', isAuthor);
    button.classList.toggle('is-author', isAuthor);
    button.setAttribute('aria-pressed', String(isAuthor));
    button.title = isAuthor ? '当前：作者模式（点击切为用户模式）' : '当前：用户模式（点击切为作者模式）';
    button.setAttribute('aria-label', button.title);
  }
  ui.renderContextReturn?.();
}

export async function changeInterfaceMode(ui, mode, leaveSettings = async () => true) {
  if (!['simple', 'author'].includes(mode) || mode === interfaceMode(ui)) return true;
  if (await ui.leaveRailLineEditor?.() === false || await ui.reader?.leave?.() === false || await ui.placeEditor?.requestLeave?.() === false || await leaveSettings() === false) return false;
  if (ui.bridge.interfacePreferences) await ui.bridge.interfacePreferences.setMode(mode);
  else await ui.bridge.store.update(data => { (data.extensionUi ||= {}).interfaceMode = mode; return data; });
  if (mode === 'simple') await ui.bridge.workshop?.setTarget(null);
  ui.reader?.suspend?.();
  showInterfaceMode(ui);
  await ui.refresh?.();
  return true;
}

export async function loadLocalWork(ui) {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.json,application/json'; input.multiple = true; input.hidden = true;
  const files = await new Promise(resolve => {
    const finish = value => { input.remove(); resolve(value); };
    input.onchange = () => finish([...input.files]);
    input.oncancel = () => finish([]);
    document.body.append(input); input.click();
  });
  if (!files.length) return;
  const library = ui.bridge.localWorks;
  const incoming = await Promise.all(files.map(async file => {
    let work;
    try { work = JSON.parse((await file.text()).replace(/^\uFEFF/, '')); }
    catch { throw new Error(file.name + ' 不是有效的 JSON，请重新选择。'); }
    const result = library.validate(work);
    if (!result.valid) throw new Error(result.errors.map(item => item.path + ' ' + item.message).join('\n'));
    return { name: file.name, work };
  }));

  const collection = incoming.find(entry => entry.work.format === 'living-japan-collection');
  let work = incoming[0].work;
  if (collection) {
    const others = incoming.filter(entry => entry.work.format !== 'living-japan-collection');
    if (others.length !== incoming.length - 1) throw new Error('一次请选择一份整合包及其组件。');
    const status = await library.preflightCollection(collection.work, others.map(entry => entry.work));
    const matches = new Map(status.map(ref => [componentKey(ref) + '@' + ref.version, ref]));
    const choices = others.filter(entry => {
      const ref = matches.get(publicationVersionKey(entry.work));
      return (ref?.type === 'map' || ref?.type === 'places') && (ref.available || ref.sameVersionModified);
    });
    if (!choices.length) throw new Error('请把整合包及其中指定版本的地图或地点作品一起选中。');
    const selected = await ui.ask({ title: '整合包预检',
      message: '请选择本次要载入的地图或地点作品。整合包的词条和配置从各自页面收取。',
      fields: [{ id:'file', label:'要载入的文件', value:'0', options: choices.map((entry, index) => {
        const ref = matches.get(publicationVersionKey(entry.work));
        return {value:String(index), label:entry.name + (ref.sameVersionModified ? ' · 同版本内容不同' : '')};
      }) }],
      choices: [{id:'cancel',label:'取消'},{id:'select',label:'继续载入',primary:true}],
    });
    if (selected?.id !== 'select') return;
    work = choices[Number(selected.values.file)]?.work;
    if (!work) return;
  } else if (incoming.length !== 1) throw new Error('请选择单个地图或地点作品，或一份整合包及其组件。');
  const isMap = work?.format === 'living-japan-map';
  if (!isMap && work?.format !== 'living-japan-author-places') throw new Error('请选择地图或地点作品 JSON。词条作品请在词条页收取。');

  let decision = await library.inspectInstall(work);
  const missingBoard = decision.missingBoard;
  let installOptions = {};
  if (decision.duplicate) return;
  if (!decision.sameVersionModified) {
    const choice = await ui.ask({title:isMap?'载入本地地图':'载入地点作品',
      message:[work.mapName || work.title,work.authorId+' · 第 '+work.version+' 版 · '+work.places.length+' 个地点',missingBoard ? '母板块尚未安装，文件会先留在作品列表。' : '载入后可立即采用；已启用的同一作品会更新。'].join('\n'),
      choices:[{id:'cancel',label:'取消'},{id:'load',label:'载入此文件',primary:true}]});
    if (choice !== 'load') return;
    decision = await library.install(work);
  }
  while (decision?.sameVersionModified || decision?.needsConflict) {
    if (decision.needsConflict) {
      decision=await confirmAddonChange(ui,options=>library.install(work,options),decision,installOptions);
      continue;
    }
    const confirmed = await ui.ask({
      title:'确认覆盖已装版本',
      message:'检测到同版本号（v'+decision.version+'）内容已更新，是否覆盖当前已装版本？',
      choices:[{id:'cancel',label:'取消'},{id:'overwrite',label:'覆盖当前版本',primary:true}],
    });
    if (confirmed !== 'overwrite') return;
    installOptions = {allowOverwriteSameVersion:true, expectedSameVersionHash:decision.currentHash};
    decision = await library.install(work,installOptions);
  }
  if (decision?.standalonePending) return ui.notify('当前已启用的作品版本已保留');
  if (decision !== true) return;
  if (isMap) return ui.notify('地图已载入，可在「选择作品」中打开');
  if (missingBoard) return ui.notify('作品已入库。请在「选择作品」中管理所需的母板块。');
  const result=await confirmAddonChange(ui,options=>library.setWorkEnabled(work.mapId,work.authorId,work.workId,true,options));
  const notes=workChangeNotices(result);
  const alreadyEnabled = result===false && (await library.list()).maps.find(map=>map.mapId===work.mapId)
    ?.enabledWorks.includes(JSON.stringify([work.authorId,work.workId]));
  ui.notify(notes.length ? notes.join('\n') : result?.changed || alreadyEnabled ? '作品已载入并启用' : '作品已入库，暂未启用');
}

export { openLocalWorkPanel as chooseLocalWork } from './local-work-list.js';
