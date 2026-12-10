import { componentKey, publicationVersionKey } from '../src/portable-components.js';
import { readWorkZipBundle } from '../src/workbench-zip.js';
import { createSharedMaterials } from '../src/shared-materials.js';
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
  ui.reader?.suspend?.();
  showInterfaceMode(ui);
  await ui.refresh?.();
  return true;
}

async function installAndAdoptMaterials(ui, materialsFile, targetMapId, { adopt = true } = {}) {
  if (!materialsFile) return false;
  const currentMapId = ui.bridge.board?.mapId || ui.bridge.board?.id || 'japan';
  if (targetMapId === currentMapId && ui.bridge.sharedMaterials?.receive) {
    const rec = await ui.bridge.sharedMaterials.receive(materialsFile);
    if (adopt && ui.bridge.sharedMaterials.adopt) await ui.bridge.sharedMaterials.adopt(rec.key, rec.version);
    return true;
  }
  if (ui.bridge.sharedMaterialTransportFor) {
    const terms = createSharedMaterials({ mapId: targetMapId, transportFor: ui.bridge.sharedMaterialTransportFor });
    await terms.load();
    const rec = await terms.receive(materialsFile);
    if (adopt) await terms.adopt(rec.key, rec.version);
    return true;
  }
  return false;
}

async function installSingleWorkWithPrompts(ui, library, work) {
  let decision = await library.inspectInstall(work);
  let installOptions = {};
  if (decision.duplicate) return { installed: false, duplicate: true, missingBoard: decision.missingBoard };
  if (!decision.sameVersionModified) {
    decision = await library.install(work);
  }
  while (decision?.sameVersionModified || decision?.needsConflict) {
    if (decision.needsConflict) {
      decision = await confirmAddonChange(ui, options => library.install(work, options), decision, installOptions);
      if (decision == null) return { cancelled: true };
      continue;
    }
    const confirmed = await ui.ask({
      title: '确认覆盖已装版本',
      message: '检测到同版本号（v' + decision.version + '）内容已更新，是否覆盖当前已装版本？',
      choices: [{ id: 'cancel', label: '取消' }, { id: 'overwrite', label: '覆盖当前版本', primary: true }],
    });
    if (confirmed !== 'overwrite') return { cancelled: true };
    installOptions = { allowOverwriteSameVersion: true, expectedSameVersionHash: decision.currentHash };
    decision = await library.install(work, installOptions);
  }
  return { installed: decision === true || Boolean(decision?.resolved), decision };
}

async function loadZipWorkBundle(ui, zipFile) {
  const library = ui.bridge.localWorks;
  const bytes = new Uint8Array(await zipFile.arrayBuffer());
  const bundle = await readWorkZipBundle(bytes);
  const { mapFile, placesFile, materialsFile } = bundle;

  if (mapFile) {
    const mapCheck = library.validate(mapFile);
    if (!mapCheck.valid) throw new Error(mapCheck.errors.map(item => item.path + ' ' + item.message).join('\n'));
  }
  if (placesFile) {
    const placesCheck = library.validate(placesFile);
    if (!placesCheck.valid) throw new Error(placesCheck.errors.map(item => item.path + ' ' + item.message).join('\n'));
  }

  // Case 1: Standalone Board (.zip with map.json + places.json + optional materials.json)
  if (mapFile) {
    const targetMapId = mapFile.mapId;
    const title = placesFile?.title || mapFile.mapName || targetMapId;
    const ver = placesFile?.version || mapFile.version || 1;
    const placeCnt = placesFile?.places?.length || mapFile.places?.length || 0;
    const matCnt = materialsFile?.fragments?.length || 0;

    const mapPre = await library.inspectInstall(mapFile);
    const plPre = placesFile ? await library.inspectInstall(placesFile) : null;
    const pairedWorkId = !mapFile.workId && placesFile?.mapId === targetMapId && placesFile.authorId === mapFile.authorId
      ? placesFile.workId : undefined;

    if (mapPre.duplicate && (!plPre || plPre.duplicate)) {
      const dupChoice = await ui.ask({
        title: '独立板块已在库中',
        message: `《${title}》（第 ${ver} 版）与库中已装版本一致，是否直接切换打开此独立板块？`,
        choices: [
          { id: 'cancel', label: '留在当前页' },
          { id: 'switch', label: '切换到此板块', primary: true },
        ],
      });
      if (dupChoice === 'switch' && library.selectBoard) {
        if (pairedWorkId) await library.install(mapFile, {pairedWorkId});
        if (placesFile) {
          const en = await confirmAddonChange(ui, options => library.setWorkEnabled(targetMapId, placesFile.authorId, placesFile.workId, true, options));
          if (en === null) return;
        }
        await library.selectBoard(targetMapId);
        ui.notify(`已切换至独立板块《${title}》`);
      }
      return;
    }

    const choice = await ui.ask({
      title: '载入独立板块作品包 (.zip)',
      message: [
        title,
        `${mapFile.authorId} · 第 ${ver} 版 · ${placeCnt} 处地点` + (matCnt ? ` · ${matCnt} 篇通用词条` : ''),
        '独立地区块与现代四万店铺完全隔离，载入后可一键整套切换到该独立板块。',
      ].join('\n'),
      choices: [
        { id: 'cancel', label: '取消' },
        { id: 'install-only', label: '仅入库保存' },
        { id: 'install-and-switch', label: '载入并切换到此板块', primary: true },
      ],
    });
    if (!choice || choice === 'cancel') return;

    let allowSameVerOverwrite = false;
    if (mapPre.sameVersionModified || plPre?.sameVersionModified) {
      const confirmed = await ui.ask({
        title: '确认覆盖已装同版本独立板块',
        message: `检测到《${title}》同版本号（v${ver}）内容已更新，是否整套覆盖当前已装版本？`,
        choices: [{ id: 'cancel', label: '取消' }, { id: 'overwrite', label: '整套覆盖', primary: true }],
      });
      if (confirmed !== 'overwrite') return;
      allowSameVerOverwrite = true;
    }

    if (!mapPre.duplicate || pairedWorkId) {
      const mapOpts = allowSameVerOverwrite && mapPre.sameVersionModified
        ? { allowOverwriteSameVersion: true, expectedSameVersionHash: mapPre.currentHash }
        : {};
      await library.install(mapFile, {...mapOpts, pairedWorkId});
    }

    if (placesFile && !plPre?.duplicate) {
      const plOpts = allowSameVerOverwrite && plPre?.sameVersionModified
        ? { allowOverwriteSameVersion: true, expectedSameVersionHash: plPre.currentHash }
        : {};
      let plDecision = await library.install(placesFile, plOpts);
      while (plDecision?.needsConflict) {
        plDecision = await confirmAddonChange(ui, options => library.install(placesFile, options), plDecision, plOpts);
        if (plDecision == null) return;
      }
    }

    const shouldActivateNow = choice === 'install-and-switch';
    if (materialsFile) {
      await installAndAdoptMaterials(ui, materialsFile, targetMapId, { adopt: shouldActivateNow });
    }

    if (!shouldActivateNow) {
      ui.notify(`独立板块《${title}》已完整入库，可在「选择作品」中随时打开`);
      return;
    }

    if (placesFile) {
      const enableRes = await confirmAddonChange(ui, options => library.setWorkEnabled(targetMapId, placesFile.authorId, placesFile.workId, true, options));
      if (enableRes === null) return;
    }
    if (library.selectBoard) {
      await library.selectBoard(targetMapId);
      ui.notify(`已整套安装并切换至独立板块《${title}》`);
      return;
    }
    ui.notify(`独立板块《${title}》已安装并启用`);
    return;
  }

  // Case 2: Board Addon (.zip with places.json + optional materials.json)
  if (!placesFile) throw new Error('压缩包中缺少可载入的作品文件。');
  const preDecision = await library.inspectInstall(placesFile);
  if (preDecision.duplicate) {
    ui.notify('该版本的地点补充包已在库中，可在「选择作品」中切换启用状态');
    return;
  }
  const missingBoard = preDecision.missingBoard;
  const matCnt = materialsFile?.fragments?.length || 0;

  if (!preDecision.sameVersionModified) {
    const choice = await ui.ask({
      title: '载入地点补充包 (.zip)',
      message: [
        placesFile.title,
        `${placesFile.authorId} · 第 ${placesFile.version} 版 · ${placesFile.places.length} 处地点` + (matCnt ? ` · ${matCnt} 篇通用词条` : ''),
        missingBoard ? '母板块尚未安装，文件会先留在作品列表。' : '载入后可立即启用；遇到同店重叠时将弹出冲突选项。',
      ].join('\n'),
      choices: [{ id: 'cancel', label: '取消' }, { id: 'load', label: '载入并启用', primary: true }],
    });
    if (choice !== 'load') return;
  }

  const plRes = await installSingleWorkWithPrompts(ui, library, placesFile);
  if (plRes?.cancelled) return;

  if (missingBoard) {
    if (materialsFile) await installAndAdoptMaterials(ui, materialsFile, placesFile.mapId, { adopt: false });
    ui.notify('作品包已入库。请在「选择作品」中管理所需的母板块。');
    return;
  }
  const result = await confirmAddonChange(ui, options => library.setWorkEnabled(placesFile.mapId, placesFile.authorId, placesFile.workId, true, options));
  if (result === null) {
    if (materialsFile) await installAndAdoptMaterials(ui, materialsFile, placesFile.mapId, { adopt: false });
    ui.notify('作品压缩包已入库，暂未启用');
    return;
  }
  if (materialsFile) {
    await installAndAdoptMaterials(ui, materialsFile, placesFile.mapId, { adopt: true });
  }
  const notes = workChangeNotices(result);
  const alreadyEnabled = result === false && (await library.list()).maps.find(map => map.mapId === placesFile.mapId)
    ?.enabledWorks.includes(JSON.stringify([placesFile.authorId, placesFile.workId]));
  ui.notify(notes.length ? notes.join('\n') : result?.changed || alreadyEnabled ? '作品压缩包已载入并启用' : '作品压缩包已入库，暂未启用');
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
