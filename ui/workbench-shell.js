export const SVG_ICONS = {
  layers: '<svg class="wb-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>',
  spark: '<svg class="wb-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16z"/></svg>',
  box: '<svg class="wb-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
  map: '<svg class="wb-ico" viewBox="0 0 24 24" aria-hidden="true"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/></svg>',
  doc: '<svg class="wb-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>',
  pin: '<svg class="wb-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>',
  sheet: '<svg class="wb-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M9 21V9"/></svg>',
};

export const esc = s => String(s ?? '').replace(/[&<>"']/gu, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

export function flashFeedback(btn, labelHtml, duration = 900, onAfterRestore = null) {
  if (!btn || !btn.isConnected) return;
  const rect = btn.getBoundingClientRect?.();
  if (btn.dataset.wbOrigHtml === undefined) {
    btn.dataset.wbOrigHtml = btn.innerHTML;
    if (rect && rect.width > 0) btn.style.minWidth = `${Math.ceil(rect.width)}px`;
  }
  clearTimeout(btn._wbFlashTimer);
  btn.classList.remove('is-just-acted');
  void btn.offsetWidth;
  btn.classList.add('is-just-acted');
  if (labelHtml) btn.innerHTML = labelHtml;
  btn._wbFlashTimer = setTimeout(() => {
    btn.classList.remove('is-just-acted');
    if (btn.dataset.wbOrigHtml !== undefined) {
      if (btn.isConnected) btn.innerHTML = btn.dataset.wbOrigHtml;
      delete btn.dataset.wbOrigHtml;
      btn.style.minWidth = '';
    }
    onAfterRestore?.();
  }, duration);
}

export function withPreservedScrollAndFocus(panelEl, updateDom) {
  const scrollSnapshot = [...panelEl.querySelectorAll('.wb-scroll')].map(node => [node.scrollTop, node.scrollLeft]);
  const active = panelEl.ownerDocument?.activeElement;
  let focusSpec = null;
  const isTextEditable = active && panelEl.contains(active) && (
    active.tagName === 'TEXTAREA' ||
    (active.tagName === 'INPUT' && ['text', 'search'].includes(active.type))
  );
  if (isTextEditable) {
    if (active.hasAttribute('data-stg-id') && active.hasAttribute('data-stg-field')) {
      focusSpec = {
        selector: `[data-stg-id="${CSS.escape(active.getAttribute('data-stg-id'))}"][data-stg-field="${CSS.escape(active.getAttribute('data-stg-field'))}"]`,
        start: active.selectionStart,
        end: active.selectionEnd,
      };
    } else if (active.hasAttribute('data-chk-id') && active.hasAttribute('data-chk-field')) {
      focusSpec = {
        selector: `[data-chk-id="${CSS.escape(active.getAttribute('data-chk-id'))}"][data-chk-field="${CSS.escape(active.getAttribute('data-chk-field'))}"]`,
        start: active.selectionStart,
        end: active.selectionEnd,
      };
    } else {
      const attr = ['data-pk-el', 'data-map-el', 'data-mat-el', 'data-ai-el', 'data-ai-inp', 'data-node-field'].find(a => active.hasAttribute(a));
      if (attr) {
        focusSpec = {
          selector: `[${attr}="${CSS.escape(active.getAttribute(attr))}"]`,
          start: active.selectionStart,
          end: active.selectionEnd,
        };
      }
    }
  }
  updateDom();
  const nextScrolls = [...panelEl.querySelectorAll('.wb-scroll')];
  scrollSnapshot.forEach(([top, left], i) => {
    if (nextScrolls[i]) {
      nextScrolls[i].scrollTop = top;
      nextScrolls[i].scrollLeft = left;
    }
  });
  if (focusSpec) {
    const nextInput = panelEl.querySelector(focusSpec.selector);
    if (nextInput) {
      nextInput.focus({ preventScroll: true });
      try {
        if (focusSpec.start != null) nextInput.setSelectionRange(focusSpec.start, focusSpec.end ?? focusSpec.start);
      } catch {}
    }
  }
}

export function createWorkbenchShell({ hostDoc, state }) {
  const shell = hostDoc.createElement('section');
  shell.className = 'wb-host-shell';
  shell.dataset.ljWorkbench = 'true';
  shell.dataset.theme = state.theme;
  shell.setAttribute('aria-label', 'Living Japan 独立作者制作台');

  shell.innerHTML = `
    <header class="wb-topbar" data-wb-drag-bar>
      <div class="wb-topbar-left">
        <div class="wb-brand" title="Living Japan 独立作者制作台">${SVG_ICONS.layers}<span>工作台</span></div>
        <select class="wb-project-select" data-wb-el="projectSelect" aria-label="切换当前作品工程"></select>
        <button type="button" class="wb-btn" data-wb-act="delete-project">删除工程</button>
        <button type="button" class="wb-btn" data-wb-act="new-project" title="新建作品并打开零消耗开局参谋问卷">＋新建</button>
        <button type="button" class="wb-btn" data-wb-act="import-work-file" title="打开已有作品 JSON 或 ZIP 进工作台继续迭代">导入</button>
        <button type="button" class="wb-btn" data-wb-el="saveBtn" data-wb-act="save-project">保存</button>
      </div>

      <div class="wb-nav-tabs" role="tablist" aria-label="制作台四大板块">
        <button type="button" role="tab" id="wbTabAi" class="wb-nav-tab" data-wb-tab="ai" aria-selected="true">
          ${SVG_ICONS.spark}<span>AI 参谋</span><span class="wb-badge wb-badge-warn" data-wb-el="pillAi">问卷</span>
        </button>
        <button type="button" role="tab" id="wbTabPicker" class="wb-nav-tab" data-wb-tab="picker" aria-selected="false">
          ${SVG_ICONS.box}<span>挑拣目录</span><span class="wb-badge" data-wb-el="pillPicker">0</span>
        </button>
        <button type="button" role="tab" id="wbTabMap" class="wb-nav-tab" data-wb-tab="map" aria-selected="false">
          ${SVG_ICONS.map}<span>画布空间</span><span class="wb-badge" data-wb-el="pillPlaces">0</span>
        </button>
        <button type="button" role="tab" id="wbTabMaterials" class="wb-nav-tab" data-wb-tab="materials" aria-selected="false">
          ${SVG_ICONS.doc}<span>通用词条</span><span class="wb-badge" data-wb-el="pillMats">0</span>
        </button>
      </div>

      <div class="wb-topbar-right">
        <div data-wb-el="profileControls"></div>
        <label class="wb-btn" style="cursor:pointer;" title="将当前工程草稿实时投射到旁边主地图查看，绝不污染正式聊天">
          <input type="checkbox" data-wb-el="chkLivePreview" style="width:15px;height:15px;margin:0;" />
          <span>主图预览</span>
        </label>
        <button type="button" class="wb-btn wb-btn-pack" data-wb-act="open-export">打包作品</button>
        <button type="button" class="wb-btn" data-wb-el="themeBtn" data-wb-act="toggle-theme" title="切换日间和纸与夜间深海配色">日/夜</button>
        <button type="button" class="wb-btn" data-wb-el="fullscreenBtn" data-wb-act="toggle-fullscreen" title="切换铺满全屏或还原同屏看主地图">全屏</button>
        <button type="button" class="wb-btn" data-wb-act="close-workbench" aria-label="关闭工作台" title="关闭独立作者制作台">✕</button>
      </div>
    </header>

    <div class="wb-return-bar" data-wb-el="returnBar" hidden>
      <button type="button" class="wb-return-btn" data-wb-el="btnReturnAi" data-wb-act="return-ai" hidden>◂ 勾选好了，带回 AI 参谋继续下一步</button>
      <button type="button" class="wb-return-btn" data-wb-el="btnReturnMap" data-wb-act="return-map">◂ 返回画布空间</button>
      <span class="wb-help" data-wb-el="returnNote" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"></span>
      <span class="wb-help" style="font-weight:700;flex:none;">按 Esc 可返回</span>
    </div>

    <div class="wb-viewport">
      <!-- 板块一：AI 参谋 -->
      <section role="tabpanel" aria-labelledby="wbTabAi" class="wb-sector" data-wb-panel="ai"></section>
      <!-- 板块二：挑拣目录 -->
      <section role="tabpanel" aria-labelledby="wbTabPicker" class="wb-sector" data-wb-panel="picker" hidden></section>
      <!-- 板块三：画布空间 -->
      <section role="tabpanel" aria-labelledby="wbTabMap" class="wb-sector" data-wb-panel="map" hidden></section>
      <!-- 板块四：通用词条 -->
      <section role="tabpanel" aria-labelledby="wbTabMaterials" class="wb-sector" data-wb-panel="materials" hidden></section>
    </div>

    <div class="wb-toast" data-wb-el="toast" role="status" aria-live="polite" hidden></div>
  `;

  // Native <dialog> for 4-Gate Export Preflight & ZIP Download
  const exportDialog = hostDoc.createElement('dialog');
  exportDialog.dataset.ljWorkbenchDialog = 'export';
  exportDialog.dataset.theme = state.theme;
  exportDialog.setAttribute('aria-labelledby', 'wbExportDialogTitle');
  exportDialog.innerHTML = `
    <div style="padding:14px 18px;border-bottom:1px solid var(--wb-line);background:var(--wb-surface-alt);display:flex;align-items:center;justify-content:space-between;gap:10px;">
      <h1 id="wbExportDialogTitle" style="margin:0;font-size:17px;font-weight:700;">打包作品发行包（自动四关核验）</h1>
      <button type="button" class="wb-btn" data-wb-export="close">关闭 ✕</button>
    </div>
    <div class="wb-scroll" data-wb-export="body" style="padding:16px 18px;overflow-y:auto;display:flex;flex-direction:column;gap:12px;flex:1;min-height:0;"></div>
    <div style="padding:13px 18px;border-top:1px solid var(--wb-line);background:var(--wb-surface-alt);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
      <span class="wb-help">生成标准 .zip 分件包（清单 JSON + 扁平英文名 WebP 子底图 + 来源致谢）</span>
      <button type="button" class="wb-btn wb-btn-pack" data-wb-export="download">立即打包下载作品文件 (.zip)</button>
    </div>
  `;

  hostDoc.body.append(shell, exportDialog);

  const pendingPrompts = new Set();
  function cancelPrompts() {
    for (const finish of pendingPrompts) finish('cancel');
  }

  function askWorkbenchModal({ title, message = '', inputLabel = '', inputValue = '', inputPlaceholder = '', choices = [] }) {
    return new Promise(resolve => {
      const dlg = hostDoc.createElement('dialog');
      dlg.dataset.ljWorkbenchDialog = 'prompt';
      dlg.dataset.theme = state.theme;
      dlg.style.maxWidth = '460px';
      dlg.innerHTML = `
        <div style="padding:14px 18px;border-bottom:1px solid var(--wb-line);background:var(--wb-surface-alt);display:flex;align-items:center;justify-content:space-between;gap:10px;">
          <strong style="font-size:16px;">${esc(title)}</strong>
        </div>
        <div style="padding:16px 18px;display:flex;flex-direction:column;gap:12px;">
          ${message ? `<div style="font-size:14px;line-height:1.6;white-space:pre-wrap;">${esc(message)}</div>` : ''}
          ${inputLabel ? `
            <label style="display:flex;flex-direction:column;gap:5px;">
              <span class="wb-label" style="margin:0;">${esc(inputLabel)}</span>
              <input type="text" data-wb-modal-input value="${esc(inputValue)}" placeholder="${esc(inputPlaceholder)}" style="width:100%;" />
            </label>
          ` : ''}
        </div>
        <div style="padding:12px 18px;border-top:1px solid var(--wb-line);background:var(--wb-surface-alt);display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;">
          ${choices.map(c => `
            <button type="button" class="wb-btn ${c.primary ? 'wb-btn-primary' : c.danger ? 'wb-btn-danger' : ''}" data-wb-modal-choice="${esc(c.id)}">${esc(c.label)}</button>
          `).join('')}
        </div>
      `;
      const finish = id => {
        if (!pendingPrompts.delete(finish)) return;
        const val = dlg.querySelector('[data-wb-modal-input]')?.value ?? '';
        if (dlg.open) dlg.close();
        dlg.remove();
        resolve({ id, value: val });
      };
      dlg.addEventListener('cancel', e => { e.preventDefault(); finish('cancel'); });
      dlg.addEventListener('click', e => {
        const btn = e.target.closest('[data-wb-modal-choice]');
        if (btn) finish(btn.dataset.wbModalChoice);
      });
      dlg.querySelector('[data-wb-modal-input]')?.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const primary = choices.find(c => c.primary) || choices.at(-1);
          finish(primary ? primary.id : 'ok');
        }
      });
      pendingPrompts.add(finish);
      hostDoc.body.append(dlg);
      dlg.showModal();
      dlg.querySelector('[data-wb-modal-input]')?.focus();
    });
  }

  const el = name => shell.querySelector(`[data-wb-el="${name}"]`);
  const panel = name => shell.querySelector(`[data-wb-panel="${name}"]`);

  function notify(msg, isError = false) {
    const node = el('toast');
    if (!node) return;
    node.textContent = msg;
    node.classList.toggle('is-error', Boolean(isError));
    node.hidden = false;
    clearTimeout(notify._t);
    notify._t = setTimeout(() => { node.hidden = true; }, isError ? 5200 : 3200);
  }

  return { shell, exportDialog, el, panel, askWorkbenchModal, cancelPrompts, notify };
}

export function bindWorkbenchWindowDrag({ shell, state, hostWin }) {
  const dragBar = shell.querySelector('[data-wb-drag-bar]');
  let gesture = null;
  function stop() {
    gesture?.abort();
    gesture = null;
  }
  function start(e) {
    if (gesture || state.fullscreen || e.button !== 0) return;
    if (e.target.closest('button, select, input, label, [role="tablist"]')) return;
    gesture = new hostWin.AbortController();
    const {signal} = gesture;
    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = state.winOffset.x;
    const origY = state.winOffset.y;
    let moving = false;

    const onMove = ev => {
      if (ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moving && Math.hypot(dx, dy) < 6) return;
      moving = true;
      state.winOffset.x = Math.max(-420, Math.min(420, origX + dx));
      state.winOffset.y = Math.max(-60, Math.min(360, origY + dy));
      shell.style.transform = `translate(${state.winOffset.x}px, ${state.winOffset.y}px)`;
    };
    const onEnd = ev => {
      if (ev.pointerId === pointerId) stop();
    };
    hostWin.addEventListener('pointermove', onMove, {signal});
    hostWin.addEventListener('pointerup', onEnd, {signal});
    hostWin.addEventListener('pointercancel', onEnd, {signal});
    hostWin.addEventListener('blur', stop, {signal});
  }
  dragBar?.addEventListener('pointerdown', start);
  return {stop, destroy() {
    stop();
    dragBar?.removeEventListener('pointerdown', start);
  }};
}
