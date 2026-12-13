export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const button = (text, action, extra = '') => {
  let cls = 'lj-button', rest = String(extra || '');
  rest = rest.replace(/\bclass="([^"]*)"/g, (_, c) => { cls += ' ' + c; return ''; }).trim();
  return `<button type="button" class="${cls.trim()}" data-action="${action}"${rest ? ' ' + rest : ''}>${esc(text)}</button>`;
};
export const switchButton = (on, label, action, extra = '') => `<button type="button" class="lj-switch" aria-pressed="${on}" aria-label="${esc(label)}" title="${esc(label)}" data-action="${action}" ${extra}></button>`;
export function setText(selector, text) { $$(selector).forEach(node => { node.textContent = text; }); }

const parseMonthNums = raw => [...new Set(String(raw || '').split(/[,，、\s]+/).map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 12))].sort((a, b) => a - b);
const WEEKDAY_UI_ORDER = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAY_UI_LABELS = { 1: '周一', 2: '周二', 3: '周三', 4: '周四', 5: '周五', 6: '周六', 0: '周日' };
const WEEKDAY_PRESETS = [
  ['平日（周一至五）', '1,2,3,4,5'],
  ['周末（周六日）', '6,0'],
  ['清空', ''],
];
const parseWeekdayNums = raw => {
  const set = new Set(String(raw || '').split(/[,，、\s]+/).filter(Boolean).map(Number).map(n => n === 7 ? 0 : n).filter(n => Number.isInteger(n) && n >= 0 && n <= 6));
  return WEEKDAY_UI_ORDER.filter(w => set.has(w));
};

const SEASON_PRESETS = [
  ['春', '3,4,5'],
  ['夏', '6,7,8'],
  ['秋', '9,10,11'],
  ['冬', '12,1,2'],
  ['全年', '1,2,3,4,5,6,7,8,9,10,11,12'],
  ['清空', ''],
];

export function ask({ title, message, choices, fields = [], sections = [], tabs = [], activeTab = '', confirmDiscard = false, layout = '', discardChoices = [], onFieldChange = null }) {
  return new Promise(resolve => {
    let currentTab = activeTab || tabs[0]?.id || '';
    const dialog = document.createElement('dialog');
    dialog.className = 'lj-dialog' + (layout === 'conditions' ? ' lj-condition-dialog' : '') + (tabs.length ? ' lj-tabbed-dialog' : '');

    dialog.dataset.ljAsk = '';
    const chooseParent=layout==='creation-target';
    if (chooseParent) dialog.classList.add('lj-creation-target');
    const frame = document.defaultView?.frameElement;

    const monthMatrixHTML = field => {
      const selected = new Set(parseMonthNums(field.value));
      const presets = SEASON_PRESETS.map(([label, val]) =>
        `<button type="button" class="lj-month-preset" data-month-preset="${val}">${esc(label)}</button>`
      ).join('');
      const pills = Array.from({ length: 12 }, (_, idx) => {
        const m = idx + 1, on = selected.has(m);
        return `<button type="button" class="lj-month-pill${on ? ' on' : ''}" data-month-pill="${m}" aria-pressed="${on}">${m}月</button>`;
      }).join('');
      return `<div class="lj-month-picker" data-month-picker="${esc(field.id)}">` +
        `<div class="lj-month-head"><span>${esc(field.label)}</span><div class="lj-month-presets">${presets}</div></div>` +
        `<div class="lj-month-matrix">${pills}</div>` +
        `<input name="${esc(field.id)}" type="text" class="lj-month-sync-input" value="${esc(field.value || '')}" autocomplete="off" placeholder="点选上方月份，或填如 3、4、5（留空不限）">` +
        `</div>`;
    };

    const weekdayMatrixHTML = field => {
      const selected = new Set(parseWeekdayNums(field.value));
      const presets = WEEKDAY_PRESETS.map(([label, val]) =>
        `<button type="button" class="lj-month-preset" data-weekday-preset="${val}">${esc(label)}</button>`
      ).join('');
      const pills = WEEKDAY_UI_ORDER.map(w => {
        const on = selected.has(w);
        return `<button type="button" class="lj-month-pill${on ? ' on' : ''}" data-weekday-pill="${w}" aria-pressed="${on}">${WEEKDAY_UI_LABELS[w]}</button>`;
      }).join('');
      return `<div class="lj-month-picker" data-weekday-picker="${esc(field.id)}">` +
        `<div class="lj-month-head"><span>${esc(field.label)}</span><div class="lj-month-presets">${presets}</div></div>` +
        `<div class="lj-month-matrix" style="grid-template-columns:repeat(7,minmax(0,1fr));">${pills}</div>` +
        `<input name="${esc(field.id)}" type="hidden" value="${esc(parseWeekdayNums(field.value).join(','))}">` +
        `</div>`;
    };

    const fieldHTML = field => {
      if (field.pillToggle === 'months') return monthMatrixHTML(field);
      if (field.pillToggle === 'weekdays') return weekdayMatrixHTML(field);
      if (field.options && field.multiple) {
        return `<fieldset class="lj-pill-fieldset"><legend>${esc(field.label)}</legend><div class="lj-pill-check-grid">${field.options.map(option => {
          const checked = Array.isArray(field.value) && field.value.map(String).includes(String(option.value));
          return `<label class="lj-pill-check"><input type="checkbox" name="${esc(field.id)}" value="${esc(option.value)}" ${checked ? 'checked' : ''}><span>${esc(option.label)}</span></label>`;
        }).join('')}</div></fieldset>`;
      }
      const control = field.options
        ? `<select name="${esc(field.id)}">${field.options.map(option => `<option value="${esc(option.value)}"${option.clearsFields ? ` data-clears-fields="${esc(option.clearsFields.join(' '))}"` : ''} ${String(option.value) === String(field.value ?? '') ? 'selected' : ''}>${esc(option.label)}</option>`).join('')}</select>`
        : field.multiline
          ? `<textarea name="${esc(field.id)}" rows="${field.rows || 4}" placeholder="${esc(field.placeholder || '')}">${esc(field.value || '')}</textarea>`
          : `<input name="${esc(field.id)}" type="${esc(field.type || 'text')}" value="${esc(field.value || '')}" placeholder="${esc(field.placeholder || '')}" autocomplete="off">`;
      return `<label class="lj-dialog-field-label"><span>${esc(field.label)}</span>${control}</label>`;
    };

    const fieldActions = field => (field.actions || []).map(action =>
      `<button type="button" class="lj-button" data-choice="${esc(action.id)}">${esc(action.label)}</button>`).join('');
    const wrapField = field => `<div class="lj-condition-field${field.half ? ' half' : ''}" data-condition-field="${esc(field.id)}"${field.tab ? ` data-field-tab="${esc(field.tab)}"` : ''}>${fieldHTML(field)}${field.actions?.length ? '<div class="lj-environment-actions">'+fieldActions(field)+'</div>' : ''}</div>`;

    const fieldsHTML = (layout === 'conditions' || tabs.length)
      ? `<div class="${layout === 'conditions' ? 'lj-condition-grid' : 'lj-dialog-field-stack'}">${fields.filter(field => !field.advanced).map(wrapField).join('') + (fields.some(field => field.advanced) ? '<details class="lj-condition-advanced"><summary>展开高级触发项</summary><div class="lj-condition-grid">' + fields.filter(field => field.advanced).map(wrapField).join('') + '</div></details>' : '')}</div>`
      : fields.map(fieldHTML).join('');

    const tabsHTML = tabs.length > 1
      ? `<nav class="lj-dialog-tabs" role="tablist" aria-label="新增类型">${tabs.map(t => `<button type="button" class="lj-dialog-tab${t.id === currentTab ? ' on' : ''}" role="tab" aria-selected="${t.id === currentTab}" data-dialog-tab="${esc(t.id)}" data-choice="${esc(t.id)}">${esc(t.label)}</button>`).join('')}</nav>`
      : '';

    const review = sections.length ? `<div class="lj-backup-review" tabindex="0" aria-label="${esc(sections.map(section => section.label).join('、'))}">${sections.map(section =>
      `<details ${section.open ? 'open' : ''}><summary>${esc(section.label)}（${section.rows.length}）</summary><ul>${section.rows.map(row =>
        `<li><b>${esc(row.label)}</b>${(row.notes || []).map(note => `<p>${esc(note)}</p>`).join('')}</li>`).join('')}</ul></details>`).join('')}</div>` : '';

    const activeTabMeta = tabs.find(t => t.id === currentTab);
    const initialMsg = activeTabMeta?.message ?? message ?? '';

    const choiceClass = choice => {
      if (choice.primary) return 'primary';
      if (choice.id === 'discard') return 'lj-nav-back-accent';
      return choice.id === 'cancel' && ['取消','返回','返回重选'].includes(choice.label) ? 'lj-nav-back-accent' : '';
    };
    dialog.innerHTML =
      `<div class="lj-dialog-head"><h3 data-dialog-title="${esc(title)}">${esc(title)}</h3>${chooseParent?'<button type="button" class="lj-button" data-choice="cancel" aria-label="关闭'+esc(title)+'" title="关闭（Esc）">×</button>':''}${tabsHTML}${initialMsg ? `<p class="lj-dialog-msg" data-dialog-message>${esc(initialMsg)}</p>` : '<p class="lj-dialog-msg" data-dialog-message hidden></p>'}</div>` +
      `<div class="lj-dialog-body">${review}${fieldsHTML}</div>` +
      `<div class="lj-dialog-actions">${choices.map(c => `<button type="button" class="lj-button ${choiceClass(c)}" data-choice="${esc(c.id)}">${esc(c.id === 'save' && activeTabMeta?.saveLabel ? activeTabMeta.saveLabel : c.label)}</button>`).join('')}</div>`;

    const syncMonthUI = picker => {
      const input = $('input[name]', picker);
      if (!input) return;
      const activeSet = new Set(parseMonthNums(input.value));
      $$('[data-month-pill]', picker).forEach(btn => {
        const on = activeSet.has(Number(btn.dataset.monthPill));
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-pressed', String(on));
      });
      $$('[data-month-preset]', picker).forEach(btn => {
        const target = parseMonthNums(btn.dataset.monthPreset);
        if (!btn.dataset.monthPreset) btn.dataset.clearReady = String(activeSet.size > 0);
        const exact = target.length ? (target.length === activeSet.size && target.every(m => activeSet.has(m))) : activeSet.size === 0;
        btn.classList.toggle('on', exact);
      });
    };

    const syncWeekdayUI = picker => {
      const input = $('input[name]', picker);
      if (!input) return;
      const activeSet = new Set(parseWeekdayNums(input.value));
      $$('[data-weekday-pill]', picker).forEach(btn => {
        const on = activeSet.has(Number(btn.dataset.weekdayPill));
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-pressed', String(on));
      });
      $$('[data-weekday-preset]', picker).forEach(btn => {
        const target = parseWeekdayNums(btn.dataset.weekdayPreset);
        if (!btn.dataset.weekdayPreset) btn.dataset.clearReady = String(activeSet.size > 0);
        const exact = target.length ? (target.length === activeSet.size && target.every(w => activeSet.has(w))) : activeSet.size === 0;
        btn.classList.toggle('on', exact);
      });
    };

    $$('[data-month-picker]', dialog).forEach(syncMonthUI);
    $$('[data-weekday-picker]', dialog).forEach(syncWeekdayUI);

    const readValues = () => {
      const values = {};
      for (const field of fields) {
        const inputs = $$('[name]', dialog).filter(node => node.name === field.id);
        values[field.id] = field.multiple ? inputs.filter(node => node.checked).map(node => node.value) : inputs[0]?.value || '';
      }
      return values;
    };

    const updateVisibility = () => {
      const values = readValues();
      for (const option of $$('option[data-clears-fields]', dialog)) {
        option.dataset.clearReady = String(option.dataset.clearsFields.split(' ').some(id => Boolean(values[id])));
      }
      for (const node of $$('[data-condition-field]', dialog)) {
        const field = fields.find(f => f.id === node.dataset.conditionField);
        const tabHidden = Boolean(field?.tab && field.tab !== currentTab);
        const cond = field?.visibleWhen;
        const condHidden = Boolean(cond && values[cond.id] !== cond.value);
        node.hidden = tabHidden || condHidden;
      }
    };

    const switchTab = nextTab => {
      if (!tabs.some(t => t.id === nextTab)) return;
      currentTab = nextTab;
      const meta = tabs.find(t => t.id === currentTab);
      $$('[data-dialog-tab]', dialog).forEach(btn => {
        const on = btn.dataset.dialogTab === currentTab;
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-selected', String(on));
      });
      const msgNode = $('[data-dialog-message]', dialog);
      if (msgNode) {
        const text = meta?.message ?? message ?? '';
        msgNode.textContent = text;
        msgNode.hidden = !text;
      }
      const saveBtn = $('[data-choice="save"]', dialog);
      if (saveBtn && meta?.saveLabel) saveBtn.textContent = meta.saveLabel;
      updateVisibility();
      const firstInput = $$('.lj-dialog-body :is(input:not([type="checkbox"]),textarea,select)', dialog).find(n => !n.closest('[hidden]'));
      firstInput?.focus();
    };

    const updateFields = event => {
      const picker = event.target?.closest?.('[data-month-picker]');
      if (picker && event.target.name) syncMonthUI(picker);
      if (onFieldChange && !event.isComposing && fields.some(field => field.id === event.target.name)) {
        const patch = onFieldChange(event.target.name, readValues()) || {};
        for (const [id, value] of Object.entries(patch)) {
          const field = fields.find(f => f.id === id);
          if (!field) continue;
          for (const input of $$('[name]', dialog).filter(node => node.name === id)) {
            if (field.multiple) input.checked = Array.isArray(value) && value.map(String).includes(input.value);
            else input.value = String(value ?? '');
          }
          const mp = $(`[data-month-picker="${CSS.escape(id)}"]`, dialog);
          if (mp) syncMonthUI(mp);
        }
      }
      if (layout === 'conditions' || tabs.length) updateVisibility();
    };

    if (layout === 'conditions' || tabs.length) updateVisibility();
    dialog.addEventListener('input', updateFields);
    dialog.addEventListener('change', updateFields);

    const dirtyValues = () => {
      const values = readValues();
      return JSON.stringify(Object.fromEntries(fields.filter(field => !field.transient && (!field.tab || field.tab === currentTab)).map(field => [field.id, values[field.id]])));
    };
    let initialValues = dirtyValues(), confirming = false, finished = false;

    const finish = id => {
      if (finished) return;
      finished = true;
      const values = readValues();
      dialog.close();
      dialog.remove();
      frame?.toggleAttribute('data-lj-ask-open', Boolean(document.querySelector('dialog[data-lj-ask][open]')));
      resolve(fields.length ? { id, tab: currentTab, values } : id);
    };

    const cancel = async (id = 'cancel') => {
      if (confirming || finished) return;
      if (!confirmDiscard || dirtyValues() === initialValues) { finish(id); return; }
      confirming = true;
      try {
        const answer = await ask({
          title: '放弃未保存的填写？',
          message: '已填写的内容尚未保存。可以继续编辑，或放弃本次填写。',
          choices: [{ id: 'cancel', label: '继续编辑', primary: true }, { id: 'discard', label: '放弃草稿' }],
        });
        if (answer === 'discard') finish(id);
      } finally { confirming = false; }
    };

    dialog.addEventListener('click', event => {
      const wPill = event.target.closest('[data-weekday-pill]');
      if (wPill) {
        const picker = wPill.closest('[data-weekday-picker]'), input = $('input[name]', picker);
        if (!input) return;
        const w = Number(wPill.dataset.weekdayPill);
        const set = new Set(parseWeekdayNums(input.value));
        if (set.has(w)) set.delete(w); else set.add(w);
        input.value = WEEKDAY_UI_ORDER.filter(x => set.has(x)).join(',');
        syncWeekdayUI(picker);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      const wPreset = event.target.closest('[data-weekday-preset]');
      if (wPreset) {
        const picker = wPreset.closest('[data-weekday-picker]'), input = $('input[name]', picker);
        if (!input) return;
        input.value = wPreset.dataset.weekdayPreset || '';
        syncWeekdayUI(picker);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      const pill = event.target.closest('[data-month-pill]');
      if (pill) {
        const picker = pill.closest('[data-month-picker]'), input = $('input[name]', picker);
        if (!input) return;
        const m = Number(pill.dataset.monthPill);
        const set = new Set(parseMonthNums(input.value));
        if (set.has(m)) set.delete(m); else set.add(m);
        input.value = [...set].sort((a, b) => a - b).join('、');
        syncMonthUI(picker);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      const preset = event.target.closest('[data-month-preset]');
      if (preset) {
        const picker = preset.closest('[data-month-picker]'), input = $('input[name]', picker);
        if (!input) return;
        const targetNums = parseMonthNums(preset.dataset.monthPreset);
        const curNums = parseMonthNums(input.value);
        const same = targetNums.length > 0 && targetNums.length === curNums.length && targetNums.every((v, i) => v === curNums[i]);
        input.value = same ? '' : targetNums.join('、');
        syncMonthUI(picker);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      const tabBtn = event.target.closest('[data-dialog-tab]');
      if (tabBtn && !confirming && !finished) {
        switchTab(tabBtn.dataset.dialogTab);
        initialValues = dirtyValues();
        return;
      }
      const target = event.target.closest('[data-choice]');
      if (!target || confirming || finished) return;
      if (target.dataset.choice === 'cancel' || discardChoices.includes(target.dataset.choice)) void cancel(target.dataset.choice);
      else finish(target.dataset.choice);
    });

    dialog.addEventListener('keydown', event => {
      if (event.isComposing || confirming || finished || !choices.some(c => c.id === 'save')) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        event.stopPropagation();
        finish('save');
      } else if (event.key === 'Enter' && event.target.matches('input:not([type="checkbox"])')) {
        event.preventDefault();
        if (layout !== 'conditions') finish('save');
      }
    });

    dialog.addEventListener('cancel', event => { event.preventDefault(); void cancel(); });
    document.body.append(dialog);
    dialog.showModal();
    frame?.setAttribute('data-lj-ask-open', '');
  });
}

export function status(message, type = '') {
  let node = $('#ljRuntimeStatus');
  if (!node) {
    node = document.createElement('div');
    node.id = 'ljRuntimeStatus';
    node.setAttribute('role', 'status');
    Object.assign(node.style, { position: 'fixed', bottom: '12px', left: '50%', transform: 'translateX(-50%)', zIndex: 100000, maxWidth: 'min(520px, 88%)', padding: '7px 13px', borderRadius: '6px', background: 'var(--toast-bg, #1e2e33)', color: 'var(--toast-ink, #f5f7f5)', border: '1px solid var(--control-line, #afc0bc)', boxShadow: '0 6px 20px rgba(0,0,0,.24)', fontSize: '12.5px', fontWeight: '560', lineHeight: '1.45', pointerEvents: 'none' });
    document.body.append(node);
  }
  node.className = type === 'error' ? 'lj-runtime-toast is-error' : 'lj-runtime-toast';
  node.textContent = message;
  node.hidden = false;
  clearTimeout(status.timer);
  status.timer = setTimeout(() => { node.hidden = true; }, type === 'error' ? 7000 : 3500);
}

export function applyTheme(theme = 'auto') {
  const current = theme === 'auto' ? (matchMedia('(prefers-color-scheme:dark)').matches ? 'night' : 'day') : theme;
  document.body.dataset.theme = current;
  $$('.v7').forEach(node => { node.dataset.theme = current; });
  $$('.device').forEach(node => node.classList.toggle('night', current === 'night'));
}

export function confirmTextDraftExit(ui, pending = 0, ask = ui.ask) {
  return ask({
    title: '还有未保存的修改',
    message: '离开前可保存或放弃本次修改。' + (pending ? `包含待选的 ${pending} 个词条，保存时会一并添加。` : ''),
    choices: [
      { id: 'cancel', label: '继续编辑' },
      { id: 'discard', label: '放弃修改并离开' },
      { id: 'save', label: '保存并离开', primary: true }
    ]
  });
}

export function flashActionFeedback(node, doneHtml = '', duration = 880) {
  if (!node || !node.isConnected) return;
  const rect = node.getBoundingClientRect?.();
  if (doneHtml && node.dataset.ljOrigHtml === undefined) {
    node.dataset.ljOrigHtml = node.innerHTML;
    if (rect && rect.width > 0) node.style.minWidth = `${Math.ceil(rect.width)}px`;
  }
  clearTimeout(node._ljFlashTimer);
  node.classList.remove('is-just-acted');
  void node.offsetWidth;
  node.classList.add('is-just-acted');
  if (doneHtml) node.innerHTML = doneHtml;
  node._ljFlashTimer = setTimeout(() => {
    node.classList.remove('is-just-acted');
    if (node.dataset.ljOrigHtml !== undefined) {
      if (node.isConnected) node.innerHTML = node.dataset.ljOrigHtml;
      delete node.dataset.ljOrigHtml;
      node.style.minWidth = '';
    }
  }, duration);
}

export function pulseCue(node, className = 'is-cue-pulse', duration = 680) {
  if (!node || !node.isConnected) return;
  clearTimeout(node._ljCueTimer);
  node.classList.remove(className);
  void node.offsetWidth;
  node.classList.add(className);
  node._ljCueTimer = setTimeout(() => {
    node.classList.remove(className);
  }, duration);
}
