import {workbenchCalendarContext} from '../src/workbench-calendar.js';
import {
  reserveWorkPlaceId, isOfficialPlaceNumber, isWorkPlaceId, reserveWorkExclusiveId,
} from '../src/place-numbers.js';
import { convertAndUploadSubmapWebp } from '../src/workbench-zip.js';
import {
  cleanLabelField, splitMultiValues, cleanProseBody, parseHumanConditionText,
} from '../src/workbench-protocol.js';
import { bindWorkbenchPlaceType } from './workbench-place-type.js';
import { flashFeedback } from './workbench-shell.js';
import { createWorkbenchMapView } from './workbench-map-view.js';
import { bindCanvasSelection, selectedCanvasPins } from './workbench-pin-selection.js';

export function createWorkbenchMap({
  currentDraft, state, markDirty, renderActiveSector, ui, askWorkbenchModal, notify, bridge,
  hostWin, shell, panel, syncSelectionForDraft, runCanvasTargets,
}) {
  const renderMapPanel = createWorkbenchMapView({
    panel, currentDraft, syncSelectionForDraft, state, hostWin, bindMapEvents,
  });

  let cleanupMainMapPick = null;

  function bindMapEvents(host) {
    const draft = currentDraft();
    if (!draft) return;

    host.querySelector('[data-map-act="write-selection"]')?.addEventListener('click', async () => {
      const ids = selectedCanvasPins(state) ?? [state.selectedNodeId];
      const targets = draft.places.filter(place => ids.includes(place.id));
      if (!targets.length || state.aiBusy) return;
      const taskIds = [];
      for (const place of targets) {
        let task = state.checklist.find(row => !row.done && row.kind === 'PLACE' && row.targetRef === place.id);
        if (!task) {
          task = {id:crypto.randomUUID(),kind:'PLACE',name:place.name,parent:place.parentId || '',
            brief:'扩写这个地点的常设正文，按需要补充带条件的切片。',targetRef:place.id,done:false};
          state.checklist.push(task);
        }
        taskIds.push(task.id);
      }
      state.targetNodeForAi = targets.length === 1 ? targets[0].id : null;
      state.activeSector = 'ai';
      state.aiSubMode = 'workspace';
      markDirty();
      renderActiveSector();
      await runCanvasTargets(taskIds);
    });

    const treeSearch = host.querySelector('[data-map-el="treeSearch"]');
    const commitTreeSearch = () => {
      state.treeQuery = treeSearch.value;
      renderMapPanel();
    };
    treeSearch?.addEventListener('input', e => {
      if (e.isComposing) return;
      commitTreeSearch();
    });
    treeSearch?.addEventListener('compositionend', commitTreeSearch);
    treeSearch?.addEventListener('keydown', e => {
      if (e.key === 'Escape' && state.treeQuery) {
        e.stopPropagation();
        state.treeQuery = '';
        renderMapPanel();
      }
    });
    host.querySelector('[data-map-act="clear-tree-search"]')?.addEventListener('click', () => {
      state.treeQuery = '';
      renderMapPanel();
    });

    host.querySelectorAll('[data-map-select]').forEach(row => {
      row.addEventListener('click', e => {
        if (e.target.closest('[data-map-drill]')) return;
        const nid = row.dataset.mapSelect;
        state.boxSelection = null;
        const node = draft.places.find(p => p.id === nid);
        if (!node) return;
        state.selectedNodeId = node.id;
        state.editingSliceId = null;
        if (node.parentId && draft.places.some(p => p.id === node.parentId && p.hasSubMap)) {
          state.selectedContainerId = node.parentId;
        }
        if (!state.splitFormOpen) state.splitFormOpen = true;
        renderMapPanel();
      });
    });

    host.querySelectorAll('[data-map-drill]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const cid = btn.dataset.mapDrill;
        state.selectedContainerId = cid;
        state.selectedNodeId = cid;
        state.pendingPinPos = null;
        renderMapPanel();
      });
    });

    host.querySelectorAll('[data-map-crumb]').forEach(btn => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.mapCrumb;
        state.selectedContainerId = cid === '__root__' ? null : cid;
        if (cid !== '__root__') state.selectedNodeId = cid;
        state.pendingPinPos = null;
        renderMapPanel();
      });
    });

    host.querySelector('[data-map-act="step-up-canvas"]')?.addEventListener('click', () => {
      const cur = draft.places.find(p => p.id === state.selectedContainerId);
      const parentContainer = cur?.parentId ? draft.places.find(p => p.id === cur.parentId && p.hasSubMap) : null;
      state.selectedContainerId = parentContainer ? parentContainer.id : null;
      if (parentContainer) state.selectedNodeId = parentContainer.id;
      state.pendingPinPos = null;
      renderMapPanel();
    });

    host.querySelector('[data-map-act="create-root-node"]')?.addEventListener('click', () => {
      const newId = reserveWorkPlaceId(draft);
      const parentId = draft.places.some(p => p.id === state.selectedContainerId && p.hasSubMap) ? state.selectedContainerId : null;
      draft.places.push({
        id: newId,
        name: `新地点 ${draft.places.length + 1}`,
        type: '具名地点',
        parentId,
        hasSubMap: false,
        coordinates: null,
        subMapPos: { u: 0.5, v: 0.5 },
        summary: '请填写一句话简介',
        defaultEnabled: true,
      });
      state.selectedNodeId = newId;
      state.splitFormOpen = true;
      markDirty();
      renderActiveSector();
    });

    host.querySelector('[data-map-act="add-official-patch"]')?.addEventListener('click', async () => {
      const selectedOnMain = ui?.state?.selected;
      const defaultCode = (selectedOnMain?.id && isOfficialPlaceNumber(selectedOnMain.id)) ? selectedOnMain.id : '';
      const ans = await askWorkbenchModal({
        title: '添加官方地点补丁或撤下记录',
        message: '请输入要在本补充包中改写简介/正文或撤下隐藏的五位官方地点编号：',
        inputLabel: '官方五位地点编号',
        inputValue: defaultCode,
        inputPlaceholder: '例：03K9A 或 00120',
        choices: [
          { id: 'cancel', label: '取消' },
          { id: 'ok', label: '加入工程', primary: true },
        ],
      });
      if (ans.id !== 'ok') return;
      const code = String(ans.value || '').trim().toUpperCase();
      if (!code) return;
      if (!isOfficialPlaceNumber(code)) {
        notify('请输入有效的五位官方地点编号（00004 至 TZZZZ，不含个人 U0000 私号）', true);
        return;
      }
      let existing = draft.places.find(p => p.id === code);
      if (!existing) {
        draft.withdrawnPlaceIds = (draft.withdrawnPlaceIds || []).filter(id => id !== code);
        existing = {
          id: code,
          summary: selectedOnMain?.id === code ? (selectedOnMain.summary || '官方点位自定义简介覆写') : '官方点位自定义简介覆写',
        };
        draft.places.push(existing);
      }
      state.selectedNodeId = code;
      state.splitFormOpen = true;
      markDirty();
      renderActiveSector();
    });

    host.querySelectorAll('[data-map-unwithdraw]').forEach(btn => {
      btn.addEventListener('click', () => {
        const wid = btn.dataset.mapUnwithdraw;
        draft.withdrawnPlaceIds = (draft.withdrawnPlaceIds || []).filter(id => id !== wid);
        markDirty();
        renderActiveSector();
      });
    });

    host.querySelector('[data-map-act="toggle-right-pane"]')?.addEventListener('click', () => {
      state.splitFormOpen = !state.splitFormOpen;
      if (!state.splitFormOpen) state.formExpanded = false;
      renderMapPanel();
    });

    host.querySelectorAll('[data-map-tool]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.canvasTool = btn.dataset.mapTool;
        state.boxSelection = null;
        state.pendingPinPos = null;
        renderMapPanel();
      });
    });

    // Sub-map WebP upload (converts to flat ASCII .webp -> /api/files/upload)
    const uploadInp = host.querySelector('[data-map-el="uploadSubmapInput"]');
    uploadInp?.addEventListener('change', async () => {
      const file = uploadInp.files?.[0];
      if (!file) return;
      let targetContainer = draft.places.find(p => p.id === state.selectedContainerId && p.hasSubMap);
      if (!targetContainer) {
        const sel = draft.places.find(p => p.id === state.selectedNodeId);
        if (sel) {
          sel.hasSubMap = true;
          state.selectedContainerId = sel.id;
          targetContainer = sel;
        } else {
          const newId = reserveWorkPlaceId(draft);
          targetContainer = {
            id: newId,
            name: draft.title.replace(/[《》]/gu, '') || '主舞台总区',
            type: '区域容器',
            parentId: null,
            hasSubMap: true,
            subMapTitle: file.name.replace(/\.[^.]+$/u, ''),
            coordinates: null,
            subMapPos: { u: 0.5, v: 0.5 },
            summary: '主舞台子底图容器',
            defaultEnabled: true,
          };
          draft.places.push(targetContainer);
          state.selectedContainerId = newId;
          state.selectedNodeId = newId;
        }
      }
      try {
        const uploaded = await convertAndUploadSubmapWebp(file, {
          authorId: draft.authorId,
          workId: draft.workId,
          context: bridge.context,
          fetcher: bridge.fetcher,
        });
        targetContainer.subMapImage = uploaded.url || uploaded.dataUrl;
        if (!targetContainer.subMapTitle) {
          targetContainer.subMapTitle = file.name.replace(/\.[^.]+$/u, '');
        }
        markDirty();
        notify(`已设为底图：${targetContainer.subMapTitle}`);
        renderMapPanel();
      } catch (err) {
        notify(`底图上传转换失败：${err.message || err}`, true);
      }
    });

    host.querySelector('[data-map-act="clear-submap-img"]')?.addEventListener('click', () => {
      const targetContainer = draft.places.find(p => p.id === state.selectedContainerId && p.hasSubMap);
      if (targetContainer) {
        delete targetContainer.subMapImage;
        markDirty();
        renderMapPanel();
      }
    });

    // Canvas Board Interactions: Select / Safe Drag (6px threshold) / Double-click Drill / Quickpin
    const boardEl = host.querySelector('[data-map-el="canvasBoard"]');
    const coordReadout = host.querySelector('[data-map-el="coordReadout"]');

    host.querySelectorAll('[data-pin-id]').forEach(pinEl => {
      const pid = pinEl.dataset.pinId;
      pinEl.addEventListener('dblclick', e => {
        e.stopPropagation();
        const node = draft.places.find(p => p.id === pid);
        if (node?.hasSubMap) {
          state.selectedContainerId = node.id;
          state.selectedNodeId = node.id;
          renderMapPanel();
        }
      });

      if (state.canvasTool !== 'select') pinEl.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        state.selectedNodeId = pid;
        state.editingSliceId = null;
        renderMapPanel();
      });
    });
    bindCanvasSelection({board:boardEl,readout:coordReadout,state,nodes:draft.places,render:renderMapPanel,markDirty});

    boardEl?.addEventListener('click', e => {
      if (state.canvasTool !== 'quickpin') return;
      if (e.target.closest('[data-pin-id], [data-map-el="quickPinBox"]')) return;
      const rect = boardEl.getBoundingClientRect();
      const u = Number(Math.min(0.94, Math.max(0.06, (e.clientX - rect.left) / rect.width)).toFixed(4));
      const v = Number(Math.min(0.92, Math.max(0.08, (e.clientY - rect.top) / rect.height)).toFixed(4));
      const px = Math.min(Math.max(14, e.clientX - rect.left - 120), Math.max(14, rect.width - 302));
      const py = Math.min(Math.max(14, e.clientY - rect.top + 10), Math.max(14, rect.height - 165));
      state.pendingPinPos = { u, v, px, py };
      renderMapPanel();
    });

    const commitQuickPin = () => {
      const nameInp = host.querySelector('[data-map-el="quickPinName"]');
      const name = cleanLabelField(nameInp?.value);
      if (!name || !state.pendingPinPos) return;
      const hasSubMap = Boolean(host.querySelector('[data-map-el="quickPinSubmap"]')?.checked);
      const newId = reserveWorkPlaceId(draft);
      const parentId = draft.places.some(p => p.id === state.selectedContainerId && p.hasSubMap) ? state.selectedContainerId : null;
      draft.places.push({
        id: newId,
        name,
        type: hasSubMap ? '楼层平面' : '室内节点',
        parentId,
        hasSubMap,
        coordinates: null,
        subMapPos: { u: state.pendingPinPos.u, v: state.pendingPinPos.v },
        summary: `${name}（待补充简介）`,
        defaultEnabled: true,
      });
      state.selectedNodeId = newId;
      state.pendingPinPos = null;
      markDirty();
      renderActiveSector();
    };

    host.querySelector('[data-map-act="quickpin-confirm"]')?.addEventListener('click', commitQuickPin);
    host.querySelector('[data-map-act="quickpin-cancel"]')?.addEventListener('click', () => {
      state.pendingPinPos = null;
      renderMapPanel();
    });
    host.querySelector('[data-map-el="quickPinName"]')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); commitQuickPin(); }
      if (e.key === 'Escape') { e.stopPropagation(); state.pendingPinPos = null; renderMapPanel(); }
    });

    // Right Form Events
    const node = draft.places.find(p => p.id === state.selectedNodeId);
    if (!node) return;
    bindWorkbenchPlaceType({host,node,draft,bridge,onChange:()=>{markDirty();renderMapPanel();}});

    const updateCharCount = () => {
      const cnt = host.querySelector('[data-node-el="charCounter"]');
      if (cnt) cnt.textContent = `常驻正文 ${(node.body || '').length} 字 · 简介 ${(node.summary || '').length} 字`;
    };

    host.querySelectorAll('[data-node-field]').forEach(inp => {
      const field = inp.dataset.nodeField;
      const evName = (inp.type === 'checkbox' || inp.tagName === 'SELECT') ? 'change' : 'input';
      inp.addEventListener(evName, () => {
        if (field === 'hasSubMap') {
          node.hasSubMap = inp.checked;
          markDirty();
          renderMapPanel();
          return;
        }
        if (field === 'parentId') {
          node.parentId = inp.value || null;
          markDirty();
          renderMapPanel();
          return;
        }
        if (field === 'externalParentId') {
          const val = inp.value.trim().toUpperCase();
          if (!val) {
            if (node.parentId && !draft.places.some(p => p.id === node.parentId)) node.parentId = null;
          } else if (isOfficialPlaceNumber(val) || isWorkPlaceId(val)) {
            node.parentId = val;
          }
          markDirty();
          return;
        }
        if (field === 'searchAliases' || field === 'fullNames') {
          node[field] = splitMultiValues(inp.value);
          markDirty();
          return;
        }
        node[field] = inp.value;
        updateCharCount();
        markDirty();
        if (field === 'name') {
          const id = CSS.escape(node.id);
          const labels = host.querySelectorAll(`[data-pin-id="${id}"] .wb-pin-label,[data-map-select="${id}"] .wb-tree-name span,[data-map-crumb="${id}"],[data-map-el="formName"]`);
          for (const label of labels) label.textContent = node.name || node.id;
          const pin = host.querySelector(`[data-pin-id="${id}"]`);
          if (pin) pin.title = (node.name || node.id) + (node.hasSubMap ? '（双击进入子底图）' : '');
        }
        if (field === 'subMapTitle' || field === 'name') {
          for (const btn of host.querySelectorAll(`.wb-stage-subbar [data-map-drill="${CSS.escape(node.id)}"]`)) btn.textContent = node.subMapTitle || node.name;
          if (state.selectedContainerId === node.id) {
            const title = node.subMapTitle || `${node.name} · 子底图`;
            const label = host.querySelector('[data-map-el="blueprintTitle"]');
            if (label) label.textContent = title;
            const image = host.querySelector('.wb-canvas-img');
            if (image) image.alt = title;
          }
        }
      });
    });

    const syncGeoInputs = () => {
      const latRaw = host.querySelector('[data-node-el="latInput"]')?.value.trim();
      const lngRaw = host.querySelector('[data-node-el="lngInput"]')?.value.trim();
      if (!latRaw && !lngRaw) {
        node.coordinates = null;
      } else {
        const lat = Number(latRaw);
        const lng = Number(lngRaw);
        if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
          node.coordinates = { latitude: lat, longitude: lng };
        }
      }
      markDirty();
    };
    host.querySelector('[data-node-el="latInput"]')?.addEventListener('change', syncGeoInputs);
    host.querySelector('[data-node-el="lngInput"]')?.addEventListener('change', syncGeoInputs);

    host.querySelector('[data-form-act="use-mainmap-selected-parent"]')?.addEventListener('click', () => {
      const sel = ui?.state?.selected;
      if (!sel?.id || !isOfficialPlaceNumber(sel.id)) {
        notify('请先在主地图点选一个官方地点或生活带，再点击「取主图选中」', true);
        return;
      }
      node.parentId = sel.id;
      if (!node.coordinates && Number.isFinite(sel.coordinates?.latitude) && Number.isFinite(sel.coordinates?.longitude)) {
        node.coordinates = { latitude: sel.coordinates.latitude, longitude: sel.coordinates.longitude };
      }
      markDirty();
      notify(`已挂接主地图上级「${sel.name || sel.id}」`);
      renderMapPanel();
    });

    host.querySelector('[data-form-act="pick-on-main-map"]')?.addEventListener('click', async () => {
      if (!ui?.beginPositionPick) {
        notify('当前环境未挂载主地图选点器，可直接填写经纬度', true);
        return;
      }
      cleanupMainMapPick?.();
      shell.hidden = true;
      await bridge.open?.({ offerTour: false });
      const prevDraft = ui.state.placeEditor;
      const prevRender = ui.placeEditor?.render;
      let restored = false;
      const restorePickState = () => {
        if (restored) return;
        restored = true;
        ui.state.placeEditor = prevDraft;
        if (ui.placeEditor) ui.placeEditor.render = prevRender;
        cleanupMainMapPick = null;
      };
      cleanupMainMapPick = restorePickState;
      const tempDraft = {
        id: node.id,
        isNew: true,
        values: {
          name: node.name || '工作台地点',
          parentId: node.parentId || null,
          coordinates: node.coordinates ? { ...node.coordinates } : null,
        },
        snapshot: { values: { name: node.name || '工作台地点' } },
      };
      ui.state.placeEditor = tempDraft;
      if (ui.placeEditor) {
        ui.placeEditor.render = () => {
          if (!tempDraft.picker) {
            if (tempDraft.values.coordinates) {
              node.coordinates = {
                latitude: tempDraft.values.coordinates.latitude,
                longitude: tempDraft.values.coordinates.longitude,
              };
              markDirty();
              notify(`已从主地图带回真实坐标：${node.coordinates.latitude.toFixed(5)}, ${node.coordinates.longitude.toFixed(5)}`);
            }
            restorePickState();
            shell.hidden = false;
            renderMapPanel();
          }
        };
      }
      await ui.beginPositionPick(tempDraft.values.coordinates);
    });

    host.querySelector('[data-form-act="add-child-here"]')?.addEventListener('click', () => {
      node.hasSubMap = true;
      state.selectedContainerId = node.id;
      state.canvasTool = 'quickpin';
      state.formExpanded = false;
      markDirty();
      notify(`已进入「${node.name || node.id}」子底图并开启连点快建，单击图面即可落钉下属子点`);
      renderMapPanel();
    });

    host.querySelector('[data-form-act="toggle-expand"]')?.addEventListener('click', () => {
      state.formExpanded = !state.formExpanded;
      state.splitFormOpen = true;
      renderActiveSector();
    });

    host.querySelector('[data-form-act="clean-prose"]')?.addEventListener('click', e => {
      node.body = cleanProseBody(node.body || '');
      node.summary = cleanLabelField(node.summary || '');
      markDirty();
      renderMapPanel();
      const btn = panel('map').querySelector('[data-form-act="clean-prose"]');
      flashFeedback(btn || e.currentTarget, '✓ 已净稿');
    });

    host.querySelector('[data-form-act="withdraw-official"]')?.addEventListener('click', () => {
      draft.withdrawnPlaceIds = [...new Set([...(draft.withdrawnPlaceIds || []), node.id])];
      draft.places = draft.places.filter(p => p.id !== node.id);
      state.selectedNodeId = draft.places[0]?.id || null;
      markDirty();
      notify(`已将官方点位 ${node.id} 记入本包撤下隐藏列表`);
      renderActiveSector();
    });

    host.querySelector('[data-form-act="delete-node"]')?.addEventListener('click', () => {
      for (const ch of draft.places) {
        if (ch.parentId === node.id) ch.parentId = node.parentId || null;
      }
      draft.places = draft.places.filter(p => p.id !== node.id);
      if (state.selectedContainerId === node.id) state.selectedContainerId = node.parentId || null;
      state.selectedNodeId = draft.places[0]?.id || null;
      markDirty();
      notify(`已从工程移除节点「${node.name || node.id}」`);
      renderActiveSector();
    });

    host.querySelector('[data-form-act="add-slice"]')?.addEventListener('click', () => {
      node.exclusiveEntries ||= [];
      const exId = reserveWorkExclusiveId(draft);
      state.sliceRawConds.set(exId, '19:00-23:30');
      node.exclusiveEntries.push({
        id: exId,
        title: '新时段场景·后台备注',
        enabled: true,
        conditions: { startTime: '19:00', endTime: '23:30' },
        body: '在此填写满足条件时触发的环境细节正文。',
      });
      state.editingSliceId = exId;
      markDirty();
      renderMapPanel();
    });

    host.querySelectorAll('[data-slice-edit]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.editingSliceId = btn.dataset.sliceEdit;
        renderMapPanel();
      });
    });

    host.querySelectorAll('[data-slice-done]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (host.querySelector('[data-slice-field="cond"]')?.reportValidity()===false) return;
        state.editingSliceId = null;
        renderMapPanel();
      });
    });

    host.querySelectorAll('[data-slice-del]').forEach(btn => {
      btn.addEventListener('click', () => {
        node.exclusiveEntries = (node.exclusiveEntries || []).filter(x => x.id !== btn.dataset.sliceDel);
        state.editingSliceId = null;
        markDirty();
        renderMapPanel();
      });
    });

    host.querySelectorAll('[data-slice-move]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.sliceMove);
        const targetIdx = idx + Number(btn.dataset.sliceDir);
        const list = node.exclusiveEntries || [];
        if (targetIdx < 0 || targetIdx >= list.length) return;
        [list[idx], list[targetIdx]] = [list[targetIdx], list[idx]];
        markDirty();
        renderMapPanel();
      });
    });

    host.querySelector('[data-slice-token]')?.addEventListener('change',event=>{
      const input=host.querySelector('[data-slice-field="cond"]');
      if (!event.target.value || !input) return;
      input.value=[input.value,event.target.value].filter(Boolean).join(' · ');
      input.dispatchEvent(new hostWin.Event('input',{bubbles:true}));
      event.target.value='';
    });
    host.querySelectorAll('[data-slice-field]').forEach(inp => {
      inp.addEventListener('input', () => {
        const ex = (node.exclusiveEntries || []).find(x => x.id === inp.dataset.sliceId);
        if (!ex) return;
        const f = inp.dataset.sliceField;
        if (f === 'cond') {
          state.sliceRawConds.set(ex.id, inp.value);
          let parsed;
          try {
            parsed=parseHumanConditionText(inp.value,workbenchCalendarContext(draft,node.id,bridge?.session?.engine?.data).calendarSpec);
            inp.setCustomValidity('');
          } catch(error) {inp.setCustomValidity(error.message);return;}
          ex.conditions = parsed.conditions;
          if (parsed.activationKeywords.length) ex.activationKeywords = parsed.activationKeywords;
          else delete ex.activationKeywords;
        } else {
          ex[f] = inp.value;
        }
        markDirty();
      });
    });
  }

  function cancelMainMapPick() {
    cleanupMainMapPick?.();
  }

  return { renderMapPanel, cancelMainMapPick };
}
