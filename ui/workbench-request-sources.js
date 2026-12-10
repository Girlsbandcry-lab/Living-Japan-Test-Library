import { esc } from './workbench-shell.js';

function names(label, rows) {
  return rows.length ? `<div><strong>${esc(label)}</strong>　${rows.map(esc).join('、')}</div>` : '';
}

export function requestSourceContents(request, batchRows) {
  const {mode, input} = request;
  const targets = batchRows || input.checklist.slice(0,request.batchSize);
  const batch = mode === 'batch';
  const survey = mode === 'survey';
  const counts = `所选世界书 ${input.blueEntries.length} 条 · 工坊总结 ${input.workshopSummaryEntries.length} 条 · 设定约 ${request.loreTokens} Token`;
  const amount = request.estimatedTokens;
  const formatted = amount >= 10000 ? (amount / 10000).toFixed(1)+'w' : Number(amount || 0).toLocaleString();
  const estimate = amount == null ? '待选择连接' : formatted+' tokens';
  const history = mode === 'summary' ? '待提炼讨论原文 ' + input.chatHistory.length + ' 条 · 侧聊历史 0 轮' : batch ? '前序批次历史正文 0 B · 侧聊记录 0 轮'
    : survey ? '侧聊记录 0 轮' : `最近侧聊 ${request.historyRounds} 轮（${input.chatHistory.length} 条）`;
  const refs = batch ? `本批 ${targets.length} 项：${targets.map(row=>row.name).join('、') || '暂无待写项'}` : '';
  return `<summary style="cursor:pointer;overflow-wrap:anywhere;line-height:1.5"><span class="wb-token-estimate" data-estimated-tokens="${amount ?? ''}">本次预估 ${esc(estimate)}</span> <strong>本次请求取材清单</strong>　${esc(request.instruction)}${request.startsDiscussion ? '（开始与助手聊天）' : ''} · ${esc(request.profileLabel)}
      <span style="display:block">${esc(history)} · ${request.includeStory ? '已附只读主聊天摘录 · ' : ''}${esc(counts)}</span>
      <span style="display:block">${refs ? esc(refs)+' · ' : ''}${survey ? '' : '防撞名目录 '+input.spatialTitles.length+' 个 · '}${input.typeDirectory && (!batch || targets.some(row=>row.kind==='PLACE')) ? '含可选地点分类全名 · ' : ''}本地底表词条正文 0 B</span></summary>
    <div style="padding:5px 0 0;line-height:1.6;max-height:12rem;overflow:auto;overflow-wrap:anywhere">
      ${names('连接', [request.profileLabel, request.includePreset ? '附带通道采样预设' : '独立采样', request.enableWebSearch ? '允许联网搜索' : '关闭联网搜索'])}
      ${names(survey ? '世界书目录（仅标题）' : '所选世界书',survey ? (input.bookTitles || []) : input.blueEntries.map(e=>e.title))}
      ${names('工坊总结',input.workshopSummaryEntries.map(e=>e.title))}
      ${names('防撞名目录',input.spatialTitles.map(line=>line.replace(/^- /u,'')))}
      ${names('已选素材标题',input.pickedTitles)}
      ${names(batch ? '本批目标' : '待写目标',(batch ? targets : input.checklist).map(r=>r.name))}
      ${survey && request.catalogTitles ? names('资料包目录',request.catalogTitles) : ''}
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:5px">
        <button type="button" class="wb-btn" data-wb-packet-action="preview" ${amount===0?'disabled':''}>查看待发原文</button>
        <button type="button" class="wb-btn" data-wb-packet-action="copy" ${amount===0?'disabled':''}>复制本次提示词</button>
      </div>
      <textarea readonly hidden data-wb-packet-preview aria-label="本次待发原文" rows="6" style="width:100%;box-sizing:border-box;resize:vertical"></textarea>
    </div>`;
}

export function requestSourcesHtml(request, open, batchRows) {
  return `<details data-wb-request-sources="${esc(request.mode)}" class="wb-help" style="min-width:0;padding:5px 0;border-top:1px solid var(--wb-line)"${open ? ' open' : ''}>${requestSourceContents(request,batchRows)}</details>`;
}
