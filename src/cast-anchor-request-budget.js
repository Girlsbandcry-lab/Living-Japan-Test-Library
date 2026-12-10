import { estimateEntryTokens } from './cast-character-reader.js';
import { prepareSubApiMessages } from './sub-api-client.js';
import { taskSystemPrompt } from './task-system-prompts.js';

// LJ-R62C-ANCHOR-BUDGET: preview and submission share the generated directory and final task messages.
export function createAnchorBudgetSource({areaRequestInput, candidateRequestInput, buildAreaSuggestionMessages,
  prepareCandidateBatch, context, config}) {
  let last;
  function candidateBatch(input) {
    const confirmed = typeof input.stageTone === 'string';
    const source = confirmed ? ['confirmed',input.stageTone] : ['original',input.dossierSlots ?? input.characterDossierParts ?? input.characterDossierText];
    const key = JSON.stringify([input.targetCharacters,source,
      input.selectedAreas.map(a => [a.areaKey,a.code,a.label,a.stageTitle,a.stageVenues]), input.userFeedback, input.includeStory, input.maxTokenBudget ?? 22000,
      taskSystemPrompt(input.settings,'castPlaces'), input.settings?.subApiPersonaEnabled === true && input.settings.subApiPersona]);
    if (!last || last.catalog !== input.catalog || last.data !== input.data || last.key !== key) {
      const record = {catalog:input.catalog, data:input.data, key};
      record.pending = prepareCandidateBatch(input).catch(error => { if (last === record) last = null; throw error; });
      last = record;
    }
    return last.pending;
  }
  async function previewRequest(stage) {
    const options = stage === 'areas' ? areaRequestInput() : candidateRequestInput(stage === 'missing');
    if (!options.selectedAreas.length) return {messages:[], tokens:0};
    const preset = config();
    if (!preset) throw new Error('选择副接口后可估算');
    const input = stage === 'areas' ? buildAreaSuggestionMessages(options) : (await candidateBatch(options)).messages;
    const messages = prepareSubApiMessages(input,context(),preset);
    const tokens = messages.reduce((total, msg) => total + estimateEntryTokens(msg.content) + 4, 0);
    return {messages,tokens};
  }
  return {candidateBatch,previewRequest};
}

export function anchorBudgetButton(stage) {
  return `<button type="button" class="lj-cmodal-budget" data-anchor-budget="${stage}" title="查看预计发送的材料" disabled>正在估算…</button>`;
}

export function createAnchorBudgetDisplay(dom, previewRequest) {
  const previews = new WeakMap();
  let timer = 0, sequence = 0;
  async function refresh() {
    const seq = ++sequence;
    clearTimeout(timer);
    const buttons = [...(dom.dialog?.querySelectorAll('[data-anchor-budget]') || [])];
    if (!buttons.length) return;
    for (const button of buttons) {
      button.disabled = true;
      button.textContent = '正在估算…';
    }
    timer = setTimeout(async () => {
      const requests = new Map();
      for (const button of buttons) {
        const stage = button.dataset.anchorBudget;
        if (!requests.has(stage)) requests.set(stage, previewRequest(stage));
        try {
          const preview = await requests.get(stage);
          if (!button.isConnected || seq !== sequence) continue;
          previews.set(button,preview);
          button.disabled = !preview.messages.length;
          button.textContent = (preview.tokens < 10000 ? preview.tokens.toLocaleString('en-US') :
            (preview.tokens / 10000).toFixed(1) + 'w') + ' tokens';
          button.setAttribute('aria-label','预计发送 '+button.textContent+'，查看材料');
          button.title = '预计 '+preview.tokens.toLocaleString('en-US')+' tokens · 查看本次待发材料';
        } catch (error) {
          if (!button.isConnected || seq !== sequence) continue;
          button.textContent = '暂无法估算';
          button.title = error.message || String(error);
        }
      }
    },140);
  }
  function click(event) {
    const button = event.target.closest?.('[data-anchor-budget]');
    const preview = button && previews.get(button);
    if (!preview?.messages.length || button.disabled) return;
    const doc = button.ownerDocument, dialog = doc.createElement('dialog');
    dialog.className = 'lj-cmodal-budget-preview'; dialog.dataset.theme = dom.dialog.dataset.theme;
    dialog.setAttribute('aria-label','本次待发材料');
    const heading = doc.createElement('header'), title = doc.createElement('strong'), close = doc.createElement('button');
    title.textContent = '本次待发材料 · 约 '+button.textContent;
    close.type = 'button'; close.textContent = '关闭'; close.onclick = () => dialog.close();
    heading.append(title,close); dialog.append(heading);
    const body = doc.createElement('div');
    for (const msg of preview.messages) {
      const role = doc.createElement('b'), text = doc.createElement('pre');
      role.textContent = ({system:'系统指令',user:'用户与任务资料',assistant:'助手记录'})[msg.role] || msg.role;
      text.textContent = msg.content; body.append(role,text);
    }
    dialog.append(body); dom.dialog.append(dialog);
    dialog.addEventListener('close',() => { dialog.remove(); button.focus({preventScroll:true}); },{once:true});
    dialog.showModal();
  }
  return {refresh,click,stop:() => { sequence++; clearTimeout(timer); }};
}
