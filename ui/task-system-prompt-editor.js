import { normalizeTaskSystemPrompts, TASK_SYSTEM_PROMPTS, taskSystemPrompt } from '../src/task-system-prompts.js';
import { slotName, missingTaskSlots, orderedTaskMacros, declaredTaskSlots } from '../src/task-prompt-materials.js';
import { normalizeSubApiPresets } from '../src/sub-api-config.js';
import { hasSharedSubApiPool, normalizeSubApiBindings, normalizeCopilotProjectBinding, subApiProfileInventory } from '../src/sub-api-bindings.js';
import { frameBoundary, framePresetBlocks, orderFrameBlocks } from '../src/sub-api-preset-frame.js';
import { paceRuleText } from '../src/cast-story-period.js';
import { esc } from './dom.js';

function frameLabels(key, settings, context, project) {
  if (key === 'worldbookCatalog') return ['不使用','不使用'];
  const workbench = key.startsWith('workbench');
  if (workbench && !project) return ['随所选工程','随所选工程'];
  const presets = normalizeSubApiPresets(settings.subApiPresets,settings.subApi);
  const inventory = subApiProfileInventory(context);
  const slot = key === 'timePlaceLight' ? 'fuzzyTimePlace' : key === 'castExtract' ? 'postReplyCast' : 'anchorPlanner';
  const binding = workbench ? normalizeCopilotProjectBinding(project.selectedProfileId,presets,inventory,
    hasSharedSubApiPool(settings)) :
    normalizeSubApiBindings(settings.subApiBindings,presets,settings.subApi,inventory)[slot];
  const frame = presets.find(item=>'custom:'+item.id === binding)?.presetFrame;
  if (!frame || frame.mode === 'off') return ['不使用','不使用'];
  const live = frame.mode === 'live';
  const blocks = orderFrameBlocks(framePresetBlocks(context,frame.name,live),live ? [] : frame.order);
  const boundary = frameBoundary(blocks);
  const names = group => group.filter(block=>!block.slot && block.content.trim() && (live ? block.enabled : frame.selected.includes(block.id)))
    .map(block=>block.label).join('、') || '无';
  return [names(blocks.slice(0,boundary)),names(blocks.slice(boundary))];
}

export function mountTaskSystemPromptEditor({ content, settings, save, message, context, workbenchState }) {
  const drafts = new Map();
  let personaDraft, lifeDraft, pendingPersonaToggle;
  let active = Object.keys(TASK_SYSTEM_PROMPTS)[0];
  let open = false;
  let showOrder = false;
  let saving = false;
  const writes = [];
  async function persist(update, done, failed) {
    writes.push({update, done, failed});
    if (saving) return;
    saving = true;
    try {
      while (writes.length) {
        const job = writes.shift();
        try {
          await save(job.update(settings()));
          job.done();
        } catch (error) {
          job.failed?.();
          message(error.message || String(error), 'error');
        }
      }
    } finally { saving = false; }
  }
  function fields() {
    const current = settings();
    const value = drafts.get(active) ?? taskSystemPrompt(current, active);
    const spec = TASK_SYSTEM_PROMPTS[active];
    const format = spec.formatFor?.(current) ?? spec.format;
    const slots = spec.slots || [];
    const chips = [
      ...(spec.inlineRequired || []).map(name=>`<button type="button" data-task-prompt-inline="${esc(name)}" title="插入 {{${esc(name)}}}">${esc(name)}</button>`),
      ...slots.map(tag=>`<button type="button" data-task-prompt-insert="${esc(tag)}" title="插入 {{${esc(slotName(tag))}}}">${esc(slotName(tag))}</button>`),
    ].join('');
    const note = warning(value);
    const [head,tail] = frameLabels(active,current,context,workbenchState?.());
    const order = [
      ['预设前置',head],['任务规则',personaOrder(current),'data-task-persona-order'],
      ['本次资料',slotOrder(value),'data-task-slot-order'],
      ['侧聊历史',active === 'workbenchDiscussion' ? '有过往侧聊时带入' : '不使用'],
      ['执行指令','本轮任务'],['预设后置',tail],
    ];
    const options = Object.entries(TASK_SYSTEM_PROMPTS).map(([key, item]) =>
      `<option value="${key}"${active === key ? ' selected' : ''}>${esc(item.label)}</option>`).join('');
    const personaEnabled = pendingPersonaToggle?.checked ?? (current.subApiPersonaEnabled === true);
    return `<div class="lj-persona-head"><span id="lj-task-persona-label">AI 人格定位</span>
      <label class="lj-persona-toggle"><input type="checkbox" role="switch" aria-label="启用 AI 人格定位" aria-controls="lj-task-persona-fields" data-persona-enabled${personaEnabled ? ' checked' : ''}>启用</label></div>
      <div id="lj-task-persona-fields"${personaEnabled ? '' : ' hidden'}>
      <div class="lj-wrapper-field"><textarea id="lj-task-persona-text" rows="3" data-persona-text aria-labelledby="lj-task-persona-label" aria-describedby="lj-task-persona-note">${esc(personaDraft ?? current.subApiPersona ?? '')}</textarea></div>
      <div class="lj-task-prompt-footer lj-persona-footer"><small id="lj-task-persona-note">启用后放在本阶段资料前。预设自带的人格会保留。</small>
      <div class="lj-prompt-actions"><button type="button" class="lj-button" data-persona-action="reset" aria-label="恢复默认人格">↻ 恢复默认</button>
      <button type="button" class="lj-button is-accent" data-persona-action="save">保存人格</button></div></div></div>
      <div class="lj-task-prompt-toolbar"><label class="lj-wrapper-field"><span>任务模式</span><select data-task-prompt-select>${options}</select></label>
      <div class="lj-prompt-actions"><button type="button" class="lj-button" data-task-prompt-action="reset">↻ 恢复默认</button>
      <button type="button" class="lj-button is-accent" data-task-prompt-action="save">保存修改</button></div></div>
      ${active === 'castExtract' ? '<label class="lj-wrapper-field"><span>场外生活的玩家偏好（可选）</span><textarea rows="2" data-cast-life-preference>'+esc(lifeDraft ?? current.castLifePreference ?? '')+'</textarea></label>' : ''}
      ${chips ? `<div class="lj-task-slot-chips" role="group" aria-label="插入宏"><span>插入宏</span>${chips}</div>` : ''}
      <label class="lj-wrapper-field"><span>任务思路与写作规则</span><textarea rows="8" data-task-prompt-text aria-describedby="lj-task-slot-note">${esc(value)}</textarea></label>
      <label class="lj-wrapper-field"><span>输出格式底壳（只读）</span><textarea readonly rows="${Math.min(6,Math.max(2,format.split('\n').length))}" data-task-prompt-format aria-label="固定输出格式">${esc(format)}</textarea></label>
      <small id="lj-task-slot-note" data-task-prompt-warning aria-live="polite"${note ? '' : ' hidden'}>${esc(note)}</small>
      <details class="lj-task-order" data-task-prompt-order${showOrder ? ' open' : ''}><summary>本模式发送顺序</summary><ol>${order.map(([label,detail,attr=''])=>`<li><strong>${esc(label)}</strong><span ${attr}>${esc(detail)}</span></li>`).join('')}</ol></details>`;
  }
  function slotOrder(text) {
    return orderedTaskMacros(TASK_SYSTEM_PROMPTS[active],text).map(slotName).join(' → ') || '按本轮选材组装';
  }
  function personaOrder(current) {
    const order = current.subApiPersonaEnabled && current.subApiPersona?.trim() ? '规则、固定格式、已启用的人格' : '规则、固定格式';
    return TASK_SYSTEM_PROMPTS[active].inlineRequired?.includes('时间切片与场外步频口径')
      ? order+'。'+paceRuleText(current) : order;
  }
  // LJ-QUEUE-1.4-PERSONA: folding the editor keeps the unsaved text in place.
  function syncPersona(current = settings()) {
    const enabled = pendingPersonaToggle?.checked ?? (current.subApiPersonaEnabled === true);
    const toggle = content.querySelector('[data-persona-enabled]');
    const group = content.querySelector('#lj-task-persona-fields');
    if (toggle) toggle.checked = enabled;
    if (group) group.hidden = !enabled;
    const box = content.querySelector('[data-persona-text]');
    if (box && personaDraft == null && box.value !== (current.subApiPersona ?? '')) box.value = current.subApiPersona ?? '';
    const label = content.querySelector('[data-task-persona-order]');
    if (label) label.textContent = personaOrder(current);
    const format = TASK_SYSTEM_PROMPTS[active].formatFor?.(current);
    const output = content.querySelector('[data-task-prompt-format]');
    if (format && output && output.value !== format) output.value = format;
  }
  function warning(text) {
    const spec = TASK_SYSTEM_PROMPTS[active];
    const names = missingTaskSlots(spec,text).map(slotName);
    const inline = (spec.inlineRequired || []).filter(name=>!text.includes('{{'+name+'}}'));
    const rules = inline.length ? '缺少「'+inline.join('」「')+'」，发送时会补在规则段末尾。' : '';
    let materials = '';
    if (names.length) {
      const anySlot = declaredTaskSlots(spec,text).length > 0;
      materials = anySlot ? '缺少「'+names.join('」「')+'」，发送时会把这部分资料补在资料段末尾。' : '没有资料宏，将按本模式默认顺序带入已选资料。';
    }
    return [rules,materials].filter(Boolean).join(' ');
  }
  function refreshWarning(text) {
    const note = content.querySelector('[data-task-prompt-warning]');
    if (!note) return;
    note.textContent = warning(text);
    note.hidden = !note.textContent;
    const order = content.querySelector('[data-task-slot-order]');
    if (order) order.textContent = slotOrder(text);
  }
  function html() {
    return `<details class="lj-task-prompt-editor" data-task-prompt-editor${open ? ' open' : ''}><summary>AI 人格与各模式的系统提示词（进阶）</summary><div data-task-prompt-fields>${open ? fields() : ''}</div></details>`;
  }
  function renderFields() {
    const body = content.querySelector('[data-task-prompt-fields]');
    if (body) body.innerHTML = fields();
  }
  content.addEventListener('toggle', event => {
    if (event.target.matches?.('[data-task-prompt-order]')) showOrder = event.target.open;
    if (!content.contains(event.target) || !event.target.matches?.('[data-task-prompt-editor]')) return;
    open = event.target.open;
    if (open && !event.target.querySelector('[data-task-prompt-text]')) renderFields();
  }, true);
  content.addEventListener('change', event => {
    if (event.target.matches?.('[data-persona-enabled]')) {
      const request = {checked:event.target.checked};
      pendingPersonaToggle = request;
      syncPersona();
      const syncEnabled = () => {
        if (pendingPersonaToggle === request) pendingPersonaToggle = undefined;
        syncPersona();
      };
      persist(current => ({...current, subApiPersonaEnabled:request.checked}), syncEnabled, syncEnabled);
      return;
    }
    if (!event.target.matches?.('[data-task-prompt-select]')) return;
    active = event.target.value;
    renderFields();
    content.querySelector('[data-task-prompt-select]')?.focus();
  });
  content.addEventListener('input', event => {
    if (event.target.matches?.('[data-cast-life-preference]')) lifeDraft = event.target.value;
    if (event.target.matches?.('[data-persona-text]')) personaDraft = event.target.value;
    if (event.target.matches?.('[data-task-prompt-text]')) {
      drafts.set(active, event.target.value);
      refreshWarning(event.target.value);
    }
  });
  content.addEventListener('click', event => {
    const chip = event.target.closest?.('[data-task-prompt-insert],[data-task-prompt-inline]');
    if (chip) {
      const box = content.querySelector('[data-task-prompt-text]');
      const insertion = '{{'+(chip.dataset.taskPromptInline || slotName(chip.dataset.taskPromptInsert))+'}}';
      box.setRangeText(insertion,box.selectionStart,box.selectionEnd,'end');
      box.focus();
      box.dispatchEvent(new Event('input',{bubbles:true}));
      return;
    }
    const personaButton = event.target.closest?.('[data-persona-action]');
    if (personaButton) {
      const reset = personaButton.dataset.personaAction === 'reset';
      const before = personaDraft;
      const text = reset ? '' : content.querySelector('[data-persona-text]').value;
      const value = text.trim() ? text : '';
      persist(current => ({...current, subApiPersona:value, ...(reset ? {subApiPersonaEnabled:false} : {})}), () => {
        if (before === personaDraft) {
          personaDraft = undefined;
          const box = content.querySelector('[data-persona-text]');
          if (box) box.value = value;
        }
        syncPersona();
        message(reset ? '已恢复默认人格' : '已保存 AI 人格定位', 'success');
      });
      return;
    }
    const button = event.target.closest?.('[data-task-prompt-action]');
    if (!button) return;
    const key = active, reset = button.dataset.taskPromptAction === 'reset';
    const before = drafts.get(key);
    const preference = key === 'castExtract' && !reset ? content.querySelector('[data-cast-life-preference]')?.value : undefined;
    const value = reset ? TASK_SYSTEM_PROMPTS[key].text : content.querySelector('[data-task-prompt-text]').value;
    if (!value.trim()) { message('请填写系统提示词，或点「恢复默认」。', 'error'); return; }
    persist(current => {
      const updated = normalizeTaskSystemPrompts({...current.taskSystemPrompts,[key]:value});
      return { ...current, taskSystemPrompts: updated, ...(preference != null ? {castLifePreference:preference} : {}) };
    }, () => {
      if (before === drafts.get(key)) drafts.delete(key);
      if (active === key && !drafts.has(key)) {
        const text = content.querySelector('[data-task-prompt-text]');
        if (text) {
          text.value = taskSystemPrompt(settings(),key);
          refreshWarning(text.value);
        }
      }
      message(reset ? '已恢复本模式的内置提示词' : '已保存本模式的提示词', 'success');
    });
  });
  return { html, syncPersona };
}
