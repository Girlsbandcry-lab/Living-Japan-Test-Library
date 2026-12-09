import { TASK_SYSTEM_PROMPTS, taskSystemPrompt } from '../src/task-system-prompts.js';
import { esc } from './dom.js';

export function mountTaskSystemPromptEditor({ content, settings, save, message }) {
  const drafts = new Map();
  let active = Object.keys(TASK_SYSTEM_PROMPTS)[0];
  let open = false;
  let saving = false;
  function fields() {
    const value = drafts.get(active) ?? taskSystemPrompt(settings(), active);
    const options = Object.entries(TASK_SYSTEM_PROMPTS).map(([key, item]) =>
      `<option value="${key}"${active === key ? ' selected' : ''}>${esc(item.label)}</option>`).join('');
    return `<div class="lj-task-prompt-toolbar"><label class="lj-wrapper-field"><span>改哪个</span><select data-task-prompt-select>${options}</select></label>
      <button type="button" class="lj-button" data-task-prompt-action="reset">↻ 恢复默认</button></div>
      <label class="lj-wrapper-field"><span>系统提示词</span><textarea rows="8" data-task-prompt-text>${esc(value)}</textarea></label>
      <div class="lj-task-prompt-footer"><small>这是该模式的内置提示词，可直接改。未改过的模式会随扩展更新自动升级。</small>
      <button type="button" class="lj-button is-accent" data-task-prompt-action="save">保存修改</button></div>`;
  }
  function html() {
    return `<details class="lj-task-prompt-editor" data-task-prompt-editor${open ? ' open' : ''}><summary>改各模式的系统提示词（进阶）</summary><div data-task-prompt-fields>${open ? fields() : ''}</div></details>`;
  }
  function renderFields() {
    const body = content.querySelector('[data-task-prompt-fields]');
    if (body) body.innerHTML = fields();
  }
  content.addEventListener('toggle', event => {
    if (!content.contains(event.target) || !event.target.matches?.('[data-task-prompt-editor]')) return;
    open = event.target.open;
    if (open && !event.target.querySelector('[data-task-prompt-text]')) renderFields();
  }, true);
  content.addEventListener('change', event => {
    if (!event.target.matches?.('[data-task-prompt-select]')) return;
    active = event.target.value;
    renderFields();
    content.querySelector('[data-task-prompt-select]')?.focus();
  });
  content.addEventListener('input', event => {
    if (event.target.matches?.('[data-task-prompt-text]')) drafts.set(active, event.target.value);
  });
  content.addEventListener('click', async event => {
    const button = event.target.closest?.('[data-task-prompt-action]');
    if (!button || saving) return;
    const key = active, reset = button.dataset.taskPromptAction === 'reset';
    const before = drafts.get(key);
    const value = reset ? TASK_SYSTEM_PROMPTS[key].text : content.querySelector('[data-task-prompt-text]').value;
    if (!value.trim()) { message('请填写系统提示词，或点「恢复默认」。', 'error'); return; }
    saving = true;
    try {
      const current = settings();
      const updated = { ...current.taskSystemPrompts };
      if (value === TASK_SYSTEM_PROMPTS[key].text) delete updated[key];
      else updated[key] = value;
      await save({ ...current, taskSystemPrompts: updated });
      if (before === drafts.get(key)) drafts.delete(key);
      if (active === key && !drafts.has(key)) {
        const text = content.querySelector('[data-task-prompt-text]');
        if (text) text.value = value;
      }
      message(reset ? '已恢复本模式的内置提示词' : '已保存本模式的提示词', 'success');
    } catch (error) { message(error.message || String(error), 'error'); }
    finally { saving = false; }
  });
  return { html };
}
