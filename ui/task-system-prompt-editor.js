import { FAST_SEMANTIC_FORMAT, normalizeTaskSystemPrompts, TASK_SYSTEM_PROMPTS, taskSystemPrompt } from '../src/task-system-prompts.js';
import { esc } from './dom.js';

export function mountTaskSystemPromptEditor({ content, settings, save, message }) {
  const drafts = new Map();
  let personaDraft;
  let active = Object.keys(TASK_SYSTEM_PROMPTS)[0];
  let open = false;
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
    const options = Object.entries(TASK_SYSTEM_PROMPTS).map(([key, item]) =>
      `<option value="${key}"${active === key ? ' selected' : ''}>${esc(item.label)}</option>`).join('');
    return `<div class="lj-persona-head"><label for="lj-task-persona-text">AI 人格定位</label>
      <label class="lj-persona-toggle"><input type="checkbox" role="switch" aria-label="启用 AI 人格定位" data-persona-enabled${current.subApiPersonaEnabled === true ? ' checked' : ''}>启用</label></div>
      <div class="lj-wrapper-field"><textarea id="lj-task-persona-text" rows="3" data-persona-text aria-describedby="lj-task-persona-note">${esc(personaDraft ?? current.subApiPersona ?? '')}</textarea></div>
      <div class="lj-task-prompt-footer lj-persona-footer"><small id="lj-task-persona-note">启用后放在本阶段资料前。预设自带的人格会保留。</small>
      <div class="lj-prompt-actions"><button type="button" class="lj-button" data-persona-action="reset" aria-label="恢复默认人格">↻ 恢复默认</button>
      <button type="button" class="lj-button is-accent" data-persona-action="save">保存人格</button></div></div>
      <div class="lj-task-prompt-toolbar"><label class="lj-wrapper-field"><span>任务模式</span><select data-task-prompt-select>${options}</select></label>
      <div class="lj-prompt-actions"><button type="button" class="lj-button" data-task-prompt-action="reset">↻ 恢复默认</button>
      <button type="button" class="lj-button is-accent" data-task-prompt-action="save">保存修改</button></div></div>
      <small class="lj-task-prompt-help">这是该模式的内置提示词，可直接改。未改过的模式会随扩展更新自动升级。</small>
      <label class="lj-wrapper-field"><span>系统提示词</span><textarea rows="8" data-task-prompt-text>${esc(value)}</textarea></label>
      ${active === 'timePlaceLight' ? `<details><summary>固定输出格式（只读）</summary><label class="lj-wrapper-field"><textarea readonly rows="7" aria-label="固定输出格式">${esc(FAST_SEMANTIC_FORMAT)}</textarea></label></details>` : ''}`;
  }
  function html() {
    return `<details class="lj-task-prompt-editor" data-task-prompt-editor${open ? ' open' : ''}><summary>AI 人格与各模式的系统提示词（进阶）</summary><div data-task-prompt-fields>${open ? fields() : ''}</div></details>`;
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
    if (event.target.matches?.('[data-persona-enabled]')) {
      const checked = event.target.checked;
      const syncEnabled = () => {
        const toggle = content.querySelector('[data-persona-enabled]');
        if (toggle) toggle.checked = settings().subApiPersonaEnabled === true;
      };
      persist(current => ({...current, subApiPersonaEnabled:checked}), syncEnabled, syncEnabled);
      return;
    }
    if (!event.target.matches?.('[data-task-prompt-select]')) return;
    active = event.target.value;
    renderFields();
    content.querySelector('[data-task-prompt-select]')?.focus();
  });
  content.addEventListener('input', event => {
    if (event.target.matches?.('[data-persona-text]')) personaDraft = event.target.value;
    if (event.target.matches?.('[data-task-prompt-text]')) drafts.set(active, event.target.value);
  });
  content.addEventListener('click', event => {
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
        const toggle = content.querySelector('[data-persona-enabled]');
        if (reset && toggle) toggle.checked = false;
        message(reset ? '已恢复默认人格' : '已保存 AI 人格定位', 'success');
      });
      return;
    }
    const button = event.target.closest?.('[data-task-prompt-action]');
    if (!button) return;
    const key = active, reset = button.dataset.taskPromptAction === 'reset';
    const before = drafts.get(key);
    const value = reset ? TASK_SYSTEM_PROMPTS[key].text : content.querySelector('[data-task-prompt-text]').value;
    if (!value.trim()) { message('请填写系统提示词，或点「恢复默认」。', 'error'); return; }
    persist(current => {
      const updated = normalizeTaskSystemPrompts(current.taskSystemPrompts);
      if (value === TASK_SYSTEM_PROMPTS[key].text) delete updated[key];
      else updated[key] = value;
      return { ...current, taskSystemPrompts: updated };
    }, () => {
      if (before === drafts.get(key)) drafts.delete(key);
      if (active === key && !drafts.has(key)) {
        const text = content.querySelector('[data-task-prompt-text]');
        if (text) text.value = value;
      }
      message(reset ? '已恢复本模式的内置提示词' : '已保存本模式的提示词', 'success');
    });
  });
  return { html };
}
