import { componentKey, publicationVersionKey } from '../src/portable-components.js';
import { readWorkZipBundle } from '../src/work-bundle-reader.js';
import { createSharedMaterials } from '../src/shared-materials.js';
import { confirmAddonChange,workChangeNotices } from './local-work-list.js';

// LJ-OFFLINE-INTERFACE-MODE: all three layouts share a preference and preserve the current edit before switching.
import { interfaceMode } from '../src/ui-preferences.js';
export { interfaceMode };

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
  if (await ui.materialEditor?.leave?.() === false || await ui.leaveRailLineEditor?.() === false || await ui.reader?.leave?.() === false || await ui.placeEditor?.requestLeave?.() === false || await leaveSettings() === false) return false;
  if (ui.bridge.interfacePreferences) await ui.bridge.interfacePreferences.setMode(mode);
  else await ui.bridge.store.update(data => { (data.extensionUi ||= {}).interfaceMode = mode; return data; });
  ui.reader?.suspend?.();
  showInterfaceMode(ui);
  await ui.refresh?.();
  return true;
}

async function materialsForBundle(ui,mapId) {
  const current=ui.bridge.board?.mapId || ui.bridge.board?.id || 'japan';
  if (mapId===current && ui.bridge.sharedMaterials?.receive) return ui.bridge.sharedMaterials;
  if (!ui.bridge.sharedMaterialTransportFor) throw Error('无法打开目标板块的词条库，未载入作品。');
  const terms=createSharedMaterials({mapId,transportFor:ui.bridge.sharedMaterialTransportFor});
  await terms.load();
  return terms;
}

async function loadZipWorkBundle(ui,zipFile) {
  const library=ui.bridge.localWorks;
  const {mapFile,placesFile,materialsFile}=await readWorkZipBundle(new Uint8Array(await zipFile.arrayBuffer()));
  const main=mapFile || placesFile, {mapId}=main;
  if ([mapFile,placesFile,materialsFile].some(part=>part && part.mapId!==mapId))
    throw Error('作品包里的底图、地点或词条属于不同板块。请核对后再载入。');
  const terms=materialsFile && await materialsForBundle(ui,mapId);
  const checks=[];
  if (mapFile) checks.push(['底图',await library.inspectInstall(mapFile)]);
  const placeCheck=placesFile && await library.inspectInstall(placesFile);
  if (placeCheck) checks.push(['地点',placeCheck]);
  if (terms) checks.push(['词条',await terms.receive(materialsFile,{inspectOnly:true})]);
  const changed=checks.filter(([,check])=>check.sameVersionModified).map(([name])=>name);
  if (changed.length) {
    ui.notify(changed.join('、')+'与已装的同版内容不同。已装作品保持原样，请核对压缩包或另发新版。');
    return;
  }
  const title=placesFile?.title || mapFile.mapName || mapId;
  const duplicate=checks.every(([,check])=>check.duplicate);
  const pairedWorkId=mapFile && !mapFile.workId && placesFile?.authorId===mapFile.authorId ? placesFile.workId : undefined;
  const missingBoard=!mapFile && placeCheck?.missingBoard;
  let openBoard=false,enable=!missingBoard;
  if (duplicate) {
    if (!mapFile) {
      ui.notify('该版本的地点补充包已在库中，可在「选择作品」中切换启用状态');
      return;
    }
    const answer=await ui.ask({
      title:'独立板块已在库中',
      message:'《'+title+'》与已装版本一致，是否切换到此板块？',
      choices:[{id:'cancel',label:'留在当前页'},{id:'switch',label:'切换到此板块',primary:true}],
    });
    if (answer!=='switch') return;
    openBoard=true;
  } else {
    const count=placesFile?.places.length ?? mapFile.places.length;
    const info=(placesFile || mapFile).authorId+' · 第 '+(placesFile || mapFile).version+' 版 · '+count+' 处地点'+
      (materialsFile?.fragments?.length?' · '+materialsFile.fragments.length+' 篇通用词条':'');
    if (mapFile) {
      const installed=(await library.list()).maps.find(map=>map.mapId===mapId);
      const updating=Boolean(placesFile && installed?.enabledWorks.includes(JSON.stringify([placesFile.authorId,placesFile.workId])));
      const choice=await ui.ask({
        title:'载入独立板块作品包 (.zip)',
        message:['《'+title+'》',info,updating?'这份作品已启用，更新后整套生效。':'可以先收进作品库，稍后在「选择作品」中打开。'].join('\n'),
        choices:[{id:'cancel',label:'取消'},{id:'install-only',label:updating?'更新，不切换':'仅入库保存'},
          {id:'install-and-switch',label:'载入并切换到此板块',primary:true}],
      });
      if (!choice || choice==='cancel') return;
      openBoard=choice==='install-and-switch';
      enable=openBoard || updating;
    } else {
      const choice=await ui.ask({
        title:'载入地点补充包 (.zip)',
        message:['《'+title+'》',info,missingBoard?'还没有对应板块，可先收入作品库。':'载入后会启用，遇到重叠改动时再选择。'].join('\n'),
        choices:[{id:'cancel',label:'取消'},{id:'load',label:missingBoard?'先入库':'载入并启用',primary:true}],
      });
      if (choice!=='load') return;
    }
  }
  const bundle={enable,placesFile:mapFile && placesFile,
    withMaterials:terms && (apply=>terms.receive(materialsFile,{bundle:{activate:enable,apply}}))};
  const result=await confirmAddonChange(ui,options=>library.install(main,{bundle,pairedWorkId,...options}));
  if (!result) return;
  const notices=workChangeNotices(result);
  if (openBoard && library.selectBoard) {
    if (await library.selectBoard(mapId)===false) return;
    notices.unshift('已切换至独立板块《'+title+'》');
  } else if (missingBoard) notices.unshift('作品已入库，请先安装对应板块。');
  else if (mapFile) notices.unshift('独立板块《'+title+'》'+(enable?'已启用':'已入库，可在「选择作品」中打开'));
  else if (!notices.length) notices.push('作品压缩包已载入并启用');
  ui.notify(notices.join('\n'));
}

export async function loadLocalWork(ui, suppliedFiles = null) {
  let files = suppliedFiles;
  if (!files) {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.zip,.json,application/zip,application/json'; input.multiple = true; input.hidden = true;
    files = await new Promise(resolve => {
      const finish = value => { input.remove(); resolve(value); };
      input.onchange = () => finish([...input.files]);
      input.oncancel = () => finish([]);
      document.body.append(input); input.click();
    });
  }
  if (!files?.length) return;
  if (files.some(f => /\.zip$/iu.test(f.name || ''))) {
    if (files.length > 1) throw new Error('压缩包 (.zip) 已包含完整作品组件，请每次单独选择一个 .zip 文件载入。');
    return loadZipWorkBundle(ui, files[0]);
  }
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
  if (decision?.pendingPlaceDependencies?.length) return ui.notify(workChangeNotices(decision).join('\n'));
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
