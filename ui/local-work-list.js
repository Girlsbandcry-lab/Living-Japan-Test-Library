import { esc } from './dom.js';
import { regionPackName } from '../src/region-pack-labels.js';
import { missingReserveNote } from '../src/work-reserve-anchors.js';

const workKey = work => JSON.stringify([work.authorId, work.workId]);
const lineageOf = work => work.lineageId || work.authorId + '/' + work.workId;

export function describeInstalledWorks(map) {
  const enabled = map?.enabledWorks || (map?.selected ? [map.selected] : []);
  const groups = new Map(), rows = new Map();
  const works = map?.works || [];
  const bundled = map?.bundledWork;
  const hasSeparateBundle = bundled && !works.some(work => work.bundled && workKey(work) === workKey(bundled));
  for (const work of hasSeparateBundle ? [{ ...bundled, bundled:true }, ...works] : works) {
    const id = lineageOf(work);
    const key = work.bundled && hasSeparateBundle ? 'bundled:' + workKey(work) : workKey(work);
    if (!groups.has(id)) groups.set(id, { id, rows: [] });
    const row = { ...work, key, enabled: enabled.includes(key) };
    groups.get(id).rows.push(row);
    rows.set(key, row);
  }
  for (const group of groups.values()) {
    group.exclusive = group.rows.length > 1;
    group.bundled = group.rows.find(row => row.bundled);
    if (group.bundled) group.bundled.enabled = map.bundledEnabled ?? !group.rows.some(row => !row.bundled && row.enabled);
  }
  const stack = [...enabled].reverse().map(key => rows.get(key)).filter(row => row && !row.bundled);
  return { groups: [...groups.values()], stack };
}

export function workChangeNotices(result) {
  const waiting=new Map();
  for (const {work,title,version,reason} of result?.pendingPlaceDependencies || []) {
    const source='《'+title+'》第 '+version+' 版';
    const note=reason==='entry' || reason==='place'
      ? '请核对'+source+'中的原地点或切片。'
      : '请启用'+source+'。';
    const key=JSON.stringify([work,note]);
    if (!waiting.has(key)) waiting.set(key,{work,note,count:0});
    waiting.get(key).count++;
  }
  return [
    ...[...waiting.values()].map(({work,count,note})=>'《'+work+'》有 '+count+' 处增补暂未生效。'+note),
    ...(result?.missingReserve ? [missingReserveNote] : []),
    ...(result?.replaced || []).map(work => `同源改版 · 已自动替代《${work.title || work.workId}》`),
    ...(result?.missingBoard ? ['作品已入库，缺少母板块「'+result.missingBoard+'」'] : []),
    ...(result?.standalonePending ? ['独立板块资料已入库，等待完整地图'] : []),
  ];
}

// LJ-R51-WORK-CONFLICT: the same choice applies to an imported revision and to a checked package.
export async function confirmAddonChange(ui, operation, firstResult, options = {}) {
  let result = firstResult === undefined ? await operation(options) : firstResult;
  while (result?.needsConflict) {
    const choice = await ui.ask({
      title:'地点作品有重叠',
      message:result.conflicts.map(work=>'《'+(work.title || work.workId)+'》有 '+work.placeIds.length+' 处地点涉及同点改动或上级撤点').join('\n'),
      choices:[
        {id:'replace',label:'切换为只开这一套',primary:true},
        {id:'prefer-new',label:'都开，重叠处听新包的'},
        {id:'prefer-existing',label:'都开，重叠处听旧包的'},
        {id:'cancel',label:'取消'},
      ],
    });
    if (!choice || choice==='cancel') return null;
    result=await operation({...options,decision:choice,conflictToken:result.conflictToken});
  }
  return result;
}

const panelKey = Symbol.for('living-japan-installed-works-panel');
const currentDialog = state => state?.dialog?.ownerDocument === document && state.dialog.isConnected && state.dialog.open;

export function resumeLocalWorkPanel(ui) {
  const state = ui.bridge.localWorks?.[panelKey];
  if (state?.open && !currentDialog(state)) void openLocalWorkPanel(ui).catch(error => ui.notify(error.message, 'error'));
}

export async function openLocalWorkPanel(ui) {
  const library = ui.bridge.localWorks;
  const state = library[panelKey] ||= { notice: [], open: false, busy: false };
  if (currentDialog(state)) return;
  const current = ui.bridge.board?.mapId || 'japan';
  const index = await library.list();
  const hasPrograms = map => map.works?.length || map.geometries?.length;
  if (!index.maps.some(hasPrograms)) return ui.notify('尚未载入地图或地点作品，请先选择本地文件');
  if (currentDialog(state)) return;

  const dialog = document.createElement('dialog');
  dialog.className = 'lj-dialog lj-installed-works';
  dialog.setAttribute('aria-labelledby', 'lj-installed-works-title');
  dialog.setAttribute('closedby', 'any');
  dialog.innerHTML = '<header class="lj-dialog-head"><h3 id="lj-installed-works-title">选择本地作品</h3></header>' +
    '<div class="lj-dialog-body" data-installed-body></div>' +
    '<footer class="lj-dialog-actions"><button type="button" class="lj-button" data-installed-close>关闭</button></footer>';
  const body = dialog.querySelector('[data-installed-body]');
  state.open = true;
  state.dialog = dialog;
  state.mapId ||= current;

  function draw(data) {
    const maps = data.maps.filter(hasPrograms);
    const map = maps.find(item => item.mapId === state.mapId) || maps.find(item => item.mapId === current) || maps[0];
    state.mapId = map?.mapId || current;
    const { groups, stack } = describeInstalledWorks(map);
    const mapOptions = maps.map(item => `<option value="${esc(item.mapId)}" ${item === map ? 'selected' : ''}>${esc(item.name || item.mapId)}</option>`).join('');
    const geometries = (map?.geometries || []).map(item => `<option value="${esc(item.authorId)}" ${item.authorId === map.mapSelection?.authorId ? 'selected' : ''}>${esc(item.authorId)}</option>`).join('');
    const boostControl = (key, checked, title) => `<label class="lj-work-boost"><input type="checkbox" data-installed-boost="${esc(key)}" aria-label="${esc(title)} · 架空包（自动提权）" ${checked ? 'checked' : ''} ${state.busy ? 'disabled' : ''}>架空包（自动提权）</label>`;
    const geometry = map.activeGeometry;
    const separateGeometry = geometry && !map.works?.some(row => row.authorId === geometry.authorId && row.workId === geometry.workId);
    const mapBoost = separateGeometry ? boostControl(JSON.stringify([geometry.authorId,null]),geometry.fictionalStageBoost,map.name) : '';
    const controls = mapOptions && (maps.length > 1 || geometries || map.mapId !== current) ?
      `<div class="lj-work-map"><label>地图<select data-installed-map>${mapOptions}</select></label>${geometries ? `<label>地图底图<select data-installed-geometry><option value="">默认底图</option>${geometries}</select></label>` : ''}${map.boardAvailable === false ? '<button type="button" class="lj-button" data-installed-board-management>管理母板块</button>' : map.mapId !== current ? '<button type="button" class="lj-button" data-installed-open-map>打开此地图</button>' : ''}</div>` : '';
    const list = groups.map((group, number) => {
      const inputs = group.rows.map(row => {
        const title = esc(row.title || row.workId), key = esc(row.key);
        const disabled = (row.bundled && row.enabled) || state.busy || map.boardAvailable===false || row.packKind==='standalone-board';
        return `<div class="lj-work-item"><label class="lj-work-switch"><input type="${group.exclusive ? 'radio' : 'checkbox'}" name="lj-work-family-${number}" data-installed-work="${key}" ${row.enabled ? 'checked' : ''} ${disabled ? 'disabled' : ''} ${row.bundled ? 'data-installed-bundled' : ''}><span><strong>${title}</strong><small>${row.bundled ? '官方内置 · ' : ''}${esc(row.authorId)} · 第 ${esc(row.version)} 版</small></span></label>${row.bundled ? '' : boostControl(row.key,row.fictionalStageBoost,row.title || row.workId)}</div>`;
      }).join('');
      const active = group.rows.find(row => row.enabled);
      const off = group.exclusive && !group.bundled && active ? `<button type="button" class="lj-button lj-work-group-off" data-installed-off="${esc(active.key)}" ${state.busy ? 'disabled' : ''}>停用同族</button>` : '';
      return group.exclusive ? `<fieldset class="lj-work-family"><legend>同源作品</legend>${inputs}${off}</fieldset>` : inputs;
    }).join('');
    const order = stack.length > 1 ? `<section class="lj-work-order"><h4>已启用的叠放顺序</h4><ol>${stack.map((work, position) => {
      const title = esc(work.title || work.workId), key = esc(work.key);
      return `<li><span>${title}</span><button type="button" class="lj-button" data-installed-order="${key}" data-direction="1" aria-label="提高《${title}》优先级" ${!position || state.busy ? 'disabled' : ''}>↑</button><button type="button" class="lj-button" data-installed-order="${key}" data-direction="-1" aria-label="降低《${title}》优先级" ${position === stack.length - 1 || state.busy ? 'disabled' : ''}>↓</button></li>`;
    }).join('')}</ol></section>` : '';
    dialog.setAttribute('aria-busy', String(state.busy));
    const messages = state.notice.filter(message=>message!==missingReserveNote);
    const missingReserve = map?.mapId === current ? ui.bridge.missingWorkReserve : state.notice.includes(missingReserveNote);
    if (missingReserve) messages.push(missingReserveNote);
    if (map.boardAvailable===false) messages.push('缺少母板块，安装地图后即可启用这份作品。');
    const packState = ui.bridge.packages?.manager?.getState();
    const missing = new Set(map.mapId===current ? ui.bridge.missingWorkRegionPacks || [] : []);
    if (map.mapId==='japan' && packState?.loaded) for (const row of groups.flatMap(group=>group.rows)) {
      for (const id of row.requiredRegionPackIds || []) if (!packState.packages[id]?.active) missing.add(id);
    }
    const links = [...missing].map(id=>{
      const name = packState?.catalog?.packages?.find(item=>item.id===id)?.name ||
        regionPackName(id) || id;
      const action = packState?.packages[id]?.installed ? '去启用' : '去下载';
      return `<div>缺「${esc(name)}」 <button type="button" class="lj-button" data-installed-region-pack="${esc(id)}">${action}</button></div>`;
    }).join('');
    const notes = messages.map(message => `<div>${esc(message)}</div>`).join('') + links;
    body.innerHTML = `${controls}${mapBoost}<div class="lj-work-notice" role="status" ${notes ? '' : 'hidden'}>${notes}</div><div class="lj-work-choices">${list}</div>${order}`;
  }

  const update = async action => {
    if (state.busy) return;
    state.busy = true;
    dialog.setAttribute('aria-busy', 'true');
    const focus = document.activeElement;
    try {
      const result = await action();
      state.notice = workChangeNotices(result);
    } catch (error) {
      state.notice = [error.message || '作品状态保存失败'];
    } finally {
      state.busy = false;
      for (const paint of state.listeners || []) await paint(focus);
    }
  };
  const repaint = async focus => {
    if (state.dialog !== dialog || !currentDialog(state)) return;
    const scroll = body.scrollTop;
    draw(await library.list());
    body.scrollTop = scroll;
    if (focus?.dataset?.installedWork) body.querySelector(`[data-installed-work="${CSS.escape(focus.dataset.installedWork)}"]`)?.focus({ preventScroll: true });
    if (focus?.dataset?.installedBoost) body.querySelector(`[data-installed-boost="${CSS.escape(focus.dataset.installedBoost)}"]`)?.focus({ preventScroll: true });
  };
  (state.listeners ||= new Set()).add(repaint);
  const detach = () => state.listeners.delete(repaint);
  addEventListener('pagehide', detach, { once: true });
  const closePanel = () => { state.open = false; dialog.close(); };
  dialog.addEventListener('cancel', () => { state.open = false; });
  dialog.addEventListener('close', () => {
    if (state.dialog === dialog) state.dialog = null;
    detach();
    removeEventListener('pagehide', detach);
    dialog.remove();
  }, { once:true });
  dialog.addEventListener('change', async event => {
    const { dataset, value, checked } = event.target;
    if ('installedMap' in dataset) { state.mapId = value; state.notice = []; return repaint(); }
    if ('installedGeometry' in dataset) {
      const mapId = state.mapId;
      return update(() => library.setMapGeometry ? library.setMapGeometry(mapId, value || null) : library.select(mapId, value || null, null));
    }
    if ('installedBundled' in dataset && library.useBundledWork) return update(() => library.useBundledWork(state.mapId));
    if ('installedBoost' in dataset) {
      const [authorId,workId] = JSON.parse(dataset.installedBoost);
      return update(() => library.setStageBoost(state.mapId,authorId,workId,checked));
    }
    if ('installedWork' in dataset) {
      const [authorId, workId] = JSON.parse(dataset.installedWork);
      const mapId = state.mapId;
      return update(() => checked ? confirmAddonChange(ui,options=>library.setWorkEnabled(mapId,authorId,workId,true,options))
        : library.setWorkEnabled(mapId,authorId,workId,false));
    }
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog && !state.busy && (event.clientX || event.clientY)) {
      const r = dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) {
        closePanel();
        return;
      }
    }
    const dataset = event.target.closest('button')?.dataset;
    if (!dataset) return;
    if ('installedClose' in dataset) return closePanel();
    if ('installedBoardManagement' in dataset) {
      closePanel();
      return ui.bridge.openPackages();
    }
    if (dataset.installedRegionPack) {
      closePanel();
      return ui.bridge.openPackages({focusId:dataset.installedRegionPack,manageRegions:true});
    }
    if ('installedOpenMap' in dataset) {
      const mapId = state.mapId;
      closePanel();
      void library.selectBoard(mapId).catch(error => ui.notify(error.message, 'error'));
      return;
    }
    if ('installedOff' in dataset) {
      const [authorId, workId] = JSON.parse(dataset.installedOff);
      return update(() => library.setWorkEnabled(state.mapId, authorId, workId, false));
    }
    if ('installedOrder' in dataset) {
      const [authorId, workId] = JSON.parse(dataset.installedOrder);
      return update(() => library.moveEnabledWork(state.mapId, authorId, workId, Number(dataset.direction)));
    }
  });
  draw(index);
  document.body.append(dialog);
  dialog.showModal();
}
