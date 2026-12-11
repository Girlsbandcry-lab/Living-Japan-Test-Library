import { MATERIAL_LAYER_LABELS as LABELS } from '../src/material-catalog.js';
import {publicDiagnosticValue,redactCredentialText} from '../src/sub-api-text.js';
import {birdGuards} from '../src/bird-guard-copy.js';
import {guardDateState} from '../src/guard-diagnostics.js';
import {storyClockPeriod} from '../src/story-time-nodes.js';
import { ambiguousAreaMessage } from './diagnostic-reasons.js';
import {diagnosticEntries} from './diagnostic-entries.js';
import {currentDisabledScopes} from './diagnostic-disabled.js';
import { interfaceMode } from './interface-mode.js';
import { flashActionFeedback } from './dom.js';
import { exclusiveStoryTimeStatus } from '../src/place-exclusive-entries.js';

const TABS = [['results', '词条结果'], ['prompt', '提示词全文'], ['channels', '读取通道'], ['raw', '原始 JSON']];
// LJ-R19-DIAGNOSTIC-FILTERS: row badges include every status; the toolbar offers four views.
const STATUS_LABELS = {all:'全部',injected:'会带出',closed:'被关掉',empty:'没写正文',unmet:'条件未到'};
const FILTER_KEYS = ['injected','closed','empty','all'];
const jsonByRecord = new WeakMap();
const FIRST_ROWS = 60, MORE_ROWS = 100, RAW_LIMIT = 12000;

// LJ-DIAGNOSTIC-READING-20261130: keep the full record for search and copy while limiting what enters the page.
export function diagnosticJson(record) {
  if (!record) return '{\n  "status": "no_record"\n}';
  if (!jsonByRecord.has(record)) jsonByRecord.set(record, JSON.stringify(publicDiagnosticValue(record), null, 2));
  return jsonByRecord.get(record);
}

export function diagnosticResultPage(rows, filter, query, limit = FIRST_ROWS) {
  const term = query.trim().toLocaleLowerCase();
  const matched = rows.filter(item => (filter === 'all' || item.status === filter) &&
    (!term || [item.name,item.trigger,LABELS[item.layer],item.source,item.reason].join(' ').toLocaleLowerCase().includes(term)));
  return {shown:matched.slice(0,limit), matched:matched.length, total:rows.length};
}

export function estimatePromptTokens(text) {
  const str = String(text || '');
  if (!str) return 0;
  let nonAscii = 0, ascii = 0;
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) > 0x7f) nonAscii++;
    else ascii++;
  }
  return Math.max(1, Math.round(nonAscii * 0.68 + ascii / 3.8));
}

export function diagnosticReadingHtml(record, {tab, recordKind, desktop, expandedRawRecord, esc}) {
  const prompt = tab === 'prompt', text = prompt ? redactCredentialText(record?.prompt) : diagnosticJson(record);
  const label = recordKind === 'calendar' ? '日历沙盘试算' : recordKind === 'preview' ? '预览' : '实际';
  const title = prompt ? label+'注入提示词全文' : '原始诊断 JSON';
  const long = !prompt && text.length > RAW_LIMIT, gated = long && expandedRawRecord !== record;
  const button = (action,label) => `<button type="button" class="${desktop ? 'check11-action' : 'btn lj-diag-read-btn'}" data-lj-diag-action="${action}">${label}</button>`;
  const statsText = prompt
    ? `${text.length.toLocaleString('zh-CN')} 字符 · 约 ${estimatePromptTokens(text).toLocaleString('zh-CN')} Tokens`
    : `${text.length} 字符`;
  const body = gated ? `<div class="lj-raw-json-gate"><strong>原始诊断 JSON 较长（共 ${text.length.toLocaleString('zh-CN')} 字符，约 ${Math.ceil(text.length/1024)} KB）</strong><p>里面包含这轮全部内部评估快照，直接展开几万行文字容易让页面顿卡，已默认收起。你可以直接一键复制，或者点确认在页内展开。</p><div>${button('copy-page','复制诊断 JSON')}${button('expand-raw','确认展开查看')}</div></div>`
    : `<pre${!desktop && !prompt ? ' class="code"' : ''}>${esc(text || '本记录没有提示词正文。')}</pre>`;
  return `<section class="${desktop ? 'check11-reading' : 'lj-diagnostic-reading'} ${prompt ? 'is-prompt' : 'is-raw'}"><div class="${desktop ? 'check11-readinghead' : 'lj-diagnostic-readinghead'}"><strong>${title}</strong><span data-diag-prompt-stats>${statsText}</span>${long && !gated ? button('collapse-raw','收起') : ''}${gated ? '' : button('copy-page',prompt?'复制注入提示词':'复制诊断 JSON')}</div>${body}</section>`;
}

const LAYER_SHORT = { TN: '天象四季', EX: '街区户外', IN: '场馆店铺', EV: '节庆活动' };
const administrativePlaceReasons = {
  administrative_context_missing: '未读到地点对应的行政区。同一句里，区名写在地点前后都可以。程序也会从允许回看的 AI 回复里找。',
  administrative_context_ambiguous: '行政区有重名。请补上所属城市或都道府县。',
  administrative_context_mismatch: '读到的行政区与地点归属不符。请核对地点和区名。',
  newer_administrative_context: '已读取到较新的行政区，前文地点不再适用',
  place_administration_missing: '地点未登记可配对的行政区',
  ambiguous_named_place: '同一行政区有多个同名地点。请补上能区分的完整名称。',
};
const userInputLabel = diagnostic => diagnostic?.previewInput === 'draft' ? '输入框草稿' : '本轮用户输入';

// LJ-R30-PLACE-READING: describe two genuine mentions separately from names used within an address.
export function diagnosticPlaceTrace(match,{esc,sourceText}) {
  function row(item) {
    const name='「'+item.displayName+'」', kept='「'+item.keptDisplayName+'」';
    const from=sourceText(item.source), to=sourceText(item.keptSource);
    let note;
    if(item.suppressionReason==='older_floor_place') note=from+'的'+name+'已由'+to+'的'+kept+'替代。';
    else if(item.suppressionReason==='later_valid_place') note=from+'先写'+name+'，后写'+kept+'，采用后者。';
    else if(item.suppressionReason==='address_prefix') note=from+'的'+name+'用于定位'+kept+'。';
    else return '';
    return '<div><small data-place-reason="'+esc(item.suppressionReason)+'" data-place-id="'+esc(item.id)+'">'+esc(note)+'</small></div>';
  }
  const prior=(match?.displacedPlaces || []).map(row).filter(Boolean);
  const prefixes=(match?.addressPrefixes || []).map(row).filter(Boolean);
  const more=(title,items)=>items.length?'<details><summary>'+title+'（'+items.length+'）</summary>'+items.join('')+'</details>':'';
  return (prior[0] || '')+more('其他先前地点',prior.slice(1))+more('地址中的上级地点',prefixes);
}

export function storyDateDiagnosticText(diagnostic = {}, recordKind) {
  const date = (diagnostic.restoredStoryState || diagnostic.channels?.TN?.state)?.date;
  const dateState = guardDateState(diagnostic);
  if (!date && dateState === 'stage') return '沿用当前舞台历法';
  if (!date && dateState === 'clock-without-day') return '已读到时刻，还缺公历月日';
  if (!date) return '本记录未读到有效日期';
  const source = diagnostic.channels?.TN?.stateSources?.date, selected = diagnostic.calendarSelection;
  const precision = date.day !== null && date.day !== undefined ? '具体日期' : Number.isInteger(date.monthPart) ? '未指定具体日' : '仅月份，未指定旬或具体日';
  const sourceLabel = source?.source === 'current_user' ? userInputLabel(diagnostic) : source?.source === 'assistant_history' ? `向上第 ${source.historyIndex} 层 AI 回复` : '未记录读取位置';
  return [`有效日期：${date.raw || date.month + '月'}（${precision}）`, recordKind==='calendar'?'日历沙盘输入':sourceLabel,
    selected ? `旧日历查表：${selected.label || selected.segmentId}${selected.monthOnlyFallback ? '（沿用原有15日选段；不作为已知日期或旬）' : ''}` : ''].filter(Boolean).join(' · ');
}

// LJ-DIAGNOSTICS-BATCH5-VISUAL-HIERARCHY: semantic stripes, 4-tile reading dashboard, layer badges, trigger chips & closed-loop jumps.
export function mountDiagnostics(ui,{renderInitially=true}={}) {
  const { session, catalog } = ui.bridge, esc = ui.esc;
  const desktop = ui.layout === 'desktop';
  const page = desktop ? document.getElementById('ljDiagnosticsPage') : document.querySelector('[data-page-root="diagnostic"]');
  if (!desktop && page) {
    page.classList.add('lj-diagnostic-narrow');
    if (!desktop) page.classList.add('mobile-diagnostic');
    page.innerHTML = '<div class="record-switch" id="diagRecords"></div><p class="mobile-diag-scope" id="diagScope"></p><div class="summary" id="diagSummary"></div>' +
      '<div class="section-tabs" id="diagTabs"></div><div class="mobile-diag-find" id="diagFind"></div>' +
      '<div class="diag-scroll" id="diagScroll"><div id="diagResults"></div><div class="report" id="diagReport" hidden></div></div>' +
      '<div class="copybar" id="diagActions"></div>';
  }
  const records = document.getElementById(desktop ? 'check11Records' : 'diagRecords');
  const summary = document.getElementById(desktop ? 'check11Summary' : 'diagSummary');
  const tabs = document.getElementById(desktop ? 'check11Tabs' : 'diagTabs');
  const main = document.getElementById(desktop ? 'check11Content' : 'diagResults');
  const report = desktop ? main : document.getElementById('diagReport');
  if (!records || !summary || !tabs || !main) return { render() {}, onShow() {}, prepareTopNavResults() {}, refreshPreviewOnReturn() {} };
  const queryHost = desktop ? main : document.getElementById('diagFind');
  let recordKind = 'actual', tab = 'results', filter = 'all', query = '', previewing = false, composing = false;
  let visibleLimit = FIRST_ROWS, renderedRecord = null, expandedRawRecord = null;
  const shared = ui.bridge.state || (ui.state ||= {});
  const view = shared.diagnosticUi ||= {recordKind,tab,filter,query,calendarSnapshot:null,calendarParams:null};
  const snapshots = {actual:null,preview:null,calendar:null};
  let queuedPreview=false;
  const stale = view.stale ||= {preview:false,calendar:false};
  function suspendLayout(){
    Object.assign(view,{recordKind,tab,filter,query,calendarSnapshot:snapshots.calendar});
    ++recordRevision;
  }
  function activateLayout(){
    ({recordKind,tab,filter,query}=view);
    snapshots.calendar=view.calendarSnapshot;
  }
  let recordRevision=0;
  const readRecord = kind => kind === 'calendar' ? snapshots.calendar : (snapshots[kind] = session.runtime.readDiagnosticRecord(kind, snapshots[kind]));
  const currentRecord = () => readRecord(recordKind);
  let indexedData, packages;
  const packageById = id => { if (indexedData !== ui.engine.data) { indexedData = ui.engine.data; packages = new Map(indexedData.packages.map(item => [item.id, item])); } return packages.get(id); };

  let previousRecord, previousData, previousRows;
  function rowData(record) {
    const data = ui.engine.data;
    if (record !== previousRecord || data !== previousData) {
      previousRows = ['macro_dropped','aborted_by_user','error'].includes(record?.status) ? [] :
        diagnosticEntries(record,{data,packageById,placeById:id=>catalog.get?.(id)});
      previousRecord = record; previousData = data;
    }
    return previousRows;
  }
  const statusLabel = status => status === 'injected' && recordKind === 'actual' ? '已带出' : STATUS_LABELS[status];
  function statusText(record) {
    if (recordKind==='calendar') return previewing?'正在按故事小日历沙盘试算…':'按故事小日历沙盘试算';
    if (previewing) return '正在按当前聊天与最新设置试算…';
    if (!record) return recordKind === 'preview' ? '尚未试算当前聊天' : '尚无本聊天的实际宏记录';
    if (record.status === 'preview') return record.diagnostics?.previewInput === 'draft' ? '按输入框草稿试算' : '按当前聊天试算';
    if(view.changedAt && new Date(record.completedAt || record.startedAt || 0).getTime()<view.changedAt)return '上一轮实际记录 · 设置已变更，可切到预览查看';
    if (record.diagnostics?.reason === 'generation_interrupted') return '酒馆本轮生成中断';
    return ({expanded:'上一轮实际发送结果',pending:'正在准备这一轮资料',macro_not_expanded:'上一轮没有调用背景宏',macro_dropped:'背景已展开，未随请求送达',aborted_by_user:'已手动停止本轮生成',rejected:'上一轮没有请求资料',error:'上一轮读取资料时出错'})[record.status] || '上一轮实际发送结果';
  }

  function sourceText(source, diagnostic = currentRecord()?.diagnostics) {
    if (!source) return '';
    const kind = typeof source === 'string' ? source : source.source;
    if (recordKind==='calendar' && ['current_user','assistant_history','calendar_focus'].includes(kind))return '日历沙盘输入';
    if (kind === 'current_user') return userInputLabel(diagnostic);
    if (kind === 'assistant_history') return Number(source.historyIndex) > 0 ? `向上第 ${source.historyIndex} 层 AI` : 'AI 历史回复';
    return '';
  }

  function placeReading(record) {
    const diagnostic = record?.diagnostics || {}, match = diagnostic.placeMatch;
    if (!['expanded', 'preview'].includes(record?.status)) return { entries: [] };
    if (match?.stopReason === 'master_disabled' || diagnostic.reason === 'master_off') return { entries: [], message: '自动扫描已关闭', stopCode: 'master_off' };
    if (match?.stopReason === 'ex_disabled') return { entries: [], message: '本记录未读取地点通道', stopCode: 'ex_disabled' };
    const matchesIds = match?.directPlaceIds ?? diagnostic.livingAreaExpansion?.directPlaceIds;
    if (!Array.isArray(matchesIds)) return { entries: [], message: '这轮没有记录所在地点' };
    const ids = [...new Set(matchesIds)];
    const fallback = diagnostic.fastSemantic;
    if (fallback?.parentFallback && (ids.includes(fallback.resolvedPlaceId) ||
        !ids.length && match?.activeAdministrativeContext?.id === fallback.resolvedPlaceId)) {
      return {entries:[{id:fallback.resolvedPlaceId,name:fallback.verifiedParentPath,
        detail:'已确认上级。玩家写下的具体地点是「'+fallback.resolvedPlacePath.slice(fallback.verifiedParentPath.length+1)+'」。'}]};
    }
    if (!ids.length && match?.activeAdministrativeContext?.name) return { entries: [], message: `已读到${match.activeAdministrativeContext.name}，未匹配到具体地点` };
    if (!ids.length) return { entries: [], message: match?.boardFolders ? '同名地点待辨，请补充地域名或上级名' : ambiguousAreaMessage(match) || administrativePlaceReasons[match?.stopReason] || '本轮没有读到具体地点' };
    const contexts = ui.engine.data.canonicalPlaceContexts || {};
    return {
      entries: ids.map(id => {
        const evidence = match?.matches?.find(row => row.id === id);
        const name = evidence?.displayName || contexts.rows?.[contexts.aliases?.[id] || id]?.name || catalog.get?.(id)?.name || id;
        return { id, name, source: evidence?.source, trigger: evidence?.trigger };
      }),
    };
  }

  function placeMatchText({ entries, message }) {
    return entries.length ? '所在地点：' + entries.map(item=>item.name).join('、') : (message || '');
  }

  function readingSource(source) {
    const tags = source?.tagNames?.length ? `标签 ${source.tagNames.join('、')}` : '';
    return [sourceText(source), tags].filter(Boolean).join(' · ');
  }

  function readingSummary(record, place) {
    if (!['expanded', 'preview'].includes(record?.status)) return '';
    const simple = interfaceMode(ui) === 'simple';
    const diagnostic = record.diagnostics || {}, channel = diagnostic.channels?.TN;
    const state = diagnostic.restoredStoryState ?? channel?.state;
    const sources = channel?.stateSources, date = state?.date, wk = state?.weekday;
    const rawDateText = date?.month ? [
      date.year ? `${date.year}年` : '', `${date.month}月`,
      date.day ? `${date.day}日` : ['上旬', '中旬', '下旬'][date.monthPart] || '',
    ].join('') : '';
    const dateText = rawDateText && wk?.label ? `${rawDateText}（${wk.label}）` : (rawDateText || wk?.label || '');
    const dateState = guardDateState(diagnostic);
    const missingDate = dateState === 'stage' ? '沿用当前舞台历法' :
      dateState === 'clock-without-day' ? '还缺公历月日' : '';
    const dateNote = date && dateState === 'clock-without-day' ? '还缺具体几日' :
      (dateText && !date ? missingDate : '');
    const clock = point => Number.isInteger(point?.hour) && Number.isInteger(point?.minute)
      ? [point.hour, point.minute].map(value => String(value).padStart(2, '0')).join(':') : '';
    const endpoint = clock(state?.clockEndpoint ?? state?.timeRange?.endPoint);
    const start = clock(state?.timeRange?.start);
    const period = storyClockPeriod(state);
    const time = period ? `${period}（时段）` : start && endpoint ? `${start}–${endpoint}（取 ${endpoint}）` : endpoint;
    const weatherLabels = { clear: '晴朗', cloudy: '阴天／多云', rain: '下雨', light_rain: '小雨', steady_rain: '持续降雨', heavy_rain: '大雨／雷雨', rainstorm: '暴雨', light_snow: '小雪', heavy_snow: '大雪', snow: '降雪', snow_cover: '积雪', strong_wind: '强风', typhoon: '台风', typhoon_approach:'台风前夕', post_typhoon:'台风过后', not_raining: '雨停' };
    const weather = state?.weather, weatherText = weather?.type === 'breeze' ? '微风' :
      weatherLabels[weather?.type] || weather?.trigger || (sources?.weather ? '已读到天气栏' : '');
    const weatherNotice = diagnostic.specialWeatherTriggered === true ? '已触发特殊天气词条' :
      diagnostic.specialWeatherTriggered === false ? '未触发特殊天气词条' : '';
    const tile = (kind, label, value, source, recordedValue, note = '', missing = '未读到' + label) => {
      const muted = !value || diagnostic.reason === 'master_off';
      const display = diagnostic.reason === 'master_off' ? '自动扫描关闭'
        : value || (recordedValue === null ? missing : '未记录');
      const detail = [note, readingSource(source)].filter(Boolean).join(' · ');
      return `<div class="lj-diag-tile is-${kind}${muted ? ' is-empty' : ''}"><dt>${label}</dt><dd><strong>${esc(display)}</strong>${value && !muted && detail ? `<small>${esc(detail)}</small>` : ''}</dd></div>`;
    };
    const stopAction = place.stopCode ? `<button type="button" class="lj-diag-fix-btn is-warn" data-lj-diag-settings="common" data-diag-control="${place.stopCode === 'master_off' ? 'masterEnabled' : 'layer:EX'}">去设置开启 ›</button>` : '';
    const matched = place.entries.length ? place.entries.map(item =>
      `<div class="lj-diag-matched-place"><span class="lj-diag-place-copy"><strong>${esc(item.name)}</strong>${item.trigger ? `<kbd class="lj-trig-chip">词「${esc(item.trigger)}」</kbd>` : ''}<small>${esc(item.detail || readingSource(item.source))}</small></span>${item.id ? `<button type="button" class="lj-diag-fix-btn" data-lj-diag-place="${esc(item.id)}">${simple ? '去地区查看 ›' : '去地区管理 ›'}</button>` : ''}</div>`
    ).join('') : `<div class="lj-diag-matched-place"><strong class="is-muted">${esc(place.message)}</strong>${stopAction}</div>`;
    const locations = matched+diagnosticPlaceTrace(diagnostic.placeMatch,{esc,sourceText});
    const recordedClock = state?.clockEndpoint === undefined ? state?.timeRange : state.clockEndpoint;
    return `<section class="lj-diagnostic-reading-summary" aria-label="本次读到"><div class="lj-diag-summary-head"><h3><span class="lj-diag-section-dot"></span>${recordKind==='calendar'?'这次日历沙盘读到了什么':'这轮从聊天里读到了什么'}</h3><button type="button" class="lj-diag-fix-btn" data-lj-diag-settings="TN">读取范围设置 ›</button></div><dl class="lj-diag-tiles">${tile('date', '故事日期', dateText, sources?.date ?? sources?.weekday, missingDate ? null : date ?? wk, dateNote, missingDate || undefined)}${tile('time', '当前时刻', time, sources?.clockEndpoint ?? sources?.timeRange, recordedClock)}${tile('weather', '天气状态', weatherText, sources?.weather, weather, weatherNotice, '未读到天气字段')}<div class="lj-diag-tile is-place lj-diagnostic-reading-place"><dt>所在地点</dt><dd>${locations}</dd></div></section>`;
  }

  function filtersHtml() {
    return FILTER_KEYS.map(id => `<button type="button" data-lj-diag-filter="${id}">${statusLabel(id)} (0)</button>`).join('');
  }

  function actionFor(item,primary=false) {
    const simple = interfaceMode(ui)==='simple';
    const e = value => esc(value || '');
    const place = (id, dest='') => `data-lj-diag-place="${e(id)}" data-diag-destination="${e(dest)}" data-diag-entry="${e(item.exclusiveId)}" data-diag-category="${e(item.bindingCategoryId)}"`;
    const section = (key,control) => `data-lj-diag-settings="${key}" data-diag-control="${e(control)}"`;
    if (item.kind==='expansion') return [section('expansion',item.expansionControl),'去看设置 ›'];
    if (!primary && item.isMaterial) return [`data-lj-diag-package="${e(item.id)}"`,'去查看 ›'];
    if (item.rawBlocker==='master_off') return [section('common','masterEnabled'),'去开启 ›'];
    if (item.rawBlocker==='named_places_off') return [section('common','namedPlaceBodiesEnabled'),'去开启全组 ›'];
    if (item.rawBlocker==='layer_off') return [section('common','layer:'+item.layer),'去开启全组 ›'];
    if (item.adminId) return [place(item.adminId,'admin'),'去开启该区 ›'];
    if (item.groupId) return [`data-lj-diag-group="${e(item.groupId)}"`,'去开启全组 ›'];
    if (item.rawBlocker==='binding_off' && item.boundPlaceId) return [place(item.boundPlaceId,'binding'),simple?'去查看 ›':'恢复挂接 ›'];
    const location=item.placeId || item.boundPlaceId;
    if (item.rawBlocker==='package_off' && location && !item.isMaterial && !item.exclusiveId)
      return [place(location,'switch'),'去开启 ›'];
    if (item.exclusiveId && location) {
      const edit=!simple && (item.status==='closed' || item.status==='empty');
      return [place(location,edit?'exclusive-edit':'exclusive'),edit?(item.status==='closed'?'去开启 ›':'去补写 ›'):'去查看 ›'];
    }
    if (item.id.startsWith('place:') && location) {
      const verb = item.status==='closed'?'去开启 ›':item.status==='empty'&&!simple?'去补写 ›':'去查看 ›';
      return [place(location,item.status==='closed'?'switch':item.status==='empty'&&!simple?'edit':'read'),verb];
    }
    if (primary && item.isMaterial) {
      const edit=item.status==='empty'&&!simple;
      return [`data-lj-diag-fix="${edit?'material-edit':item.status==='closed'?'material-switch':'material-read'}" data-package-id="${e(item.id)}"`,edit?'去补写 ›':item.status==='closed'?'去开启 ›':'去查看 ›'];
    }
    if (primary && item.status==='closed' && location) return [`data-lj-diag-package="${e(item.id)}" data-diag-destination="switch"`,'去开启 ›'];
    if (primary && item.status==='empty' && location && !simple) return [place(location,'edit'),'去补写 ›'];
    return [`data-lj-diag-package="${e(item.id)}"`,'去查看 ›'];
  }

  function itemTimeWindowBadge(item, record) {
    const diag = record?.diagnostics || {};
    const storyState = diag.restoredStoryState ?? diag.storyState ?? diag.channels?.TN?.state ?? null;
    if (!storyState) return '';
    let cond = item?.conditions || null;
    if (!cond && item?.id) {
      const pkg = packageById(item.id);
      if (pkg?.materialFragmentId) cond = ui.engine.data?.materialLibrary?.fragments?.[pkg.materialFragmentId]?.conditions || null;
    }
    if (!cond && item?.exclusiveId && item?.placeId) {
      const exList = ui.bridge?.placeReadingIndex?.stats?.({ id: item.placeId })?.entries || [];
      cond = exList.find(e => e.id === item.exclusiveId)?.conditions || null;
    }
    const st = exclusiveStoryTimeStatus(cond, storyState);
    return st ? `<span class="lj-exclusive-time-status" data-time-tone="${st.tone}">${esc(st.label)}</span>` : '';
  }

  function layerBadge(item, record) {
    const label = LAYER_SHORT[item.layer] || LABELS[item.layer] || item.layer || '资料';
    const custom = item.custom ? '<em class="lj-custom-chip">修改稿</em>' : '';
    const timeBadge = itemTimeWindowBadge(item, record);
    return `<span class="lj-diag-badges"><i class="lj-layer-chip" data-layer="${esc(item.layer || 'ETC')}">${esc(label)}</i>${custom}${timeBadge}</span>`;
  }

  function resultRowsHtml(record, rows) {
    return rows.length ? rows.map(item => {
      const [rowTarget]=actionFor(item),[attrs,label]=actionFor(item,true);
      const fixBtn=`<button type="button" class="lj-diag-fix-btn${item.status==='closed'?' is-warn':''}" ${attrs}>${label}</button>`;
      const reasonBody = item.reason;
      const badgeText=item.statusLabel || statusLabel(item.status);
      const placeName=item.kind==='place'?' data-diagnostic-place-name':'';
      if (desktop) {
        return `<div data-diag-row-id="${esc(item.id)}" data-diag-kind="${esc(item.kind || '')}" class="check11-row check11-row-v4 is-status-${esc(item.status)}"><button type="button" class="check11-row-open" ${rowTarget}><span class="check11-name"><strong${placeName}>${esc(item.name)}</strong>${layerBadge(item, record)}</span><span class="check11-status ${item.status}">${esc(badgeText)}</span><span class="check11-source" title="${esc(item.source)}">${esc(item.source)}</span><span class="check11-reason" title="${esc(reasonBody)}"><span>${esc(reasonBody || '')}</span></span></button><span class="check11-fix-cell">${fixBtn}</span></div>`;
      }
      return `<div data-diag-row-id="${esc(item.id)}" data-diag-kind="${esc(item.kind || '')}" class="li lj-diagnostic-result lj-diag-row-v4 is-status-${esc(item.status)}${!desktop ? ' mobile-diag-result' : ''}"><button type="button" class="lj-diag-open-btn" ${rowTarget}><span class="lj-diag-title-line"><span class="name"${placeName}>${esc(item.name)}</span>${layerBadge(item, record)}</span><span class="meta">${esc(item.source)}</span>${reasonBody ? `<span class="reason"><span>${esc(reasonBody)}</span></span>` : ''}</button><div class="lj-diag-side-col"><span class="tag ${['closed', 'empty'].includes(item.status) ? 'warn' : item.status === 'injected' ? 'ok' : ''}">${esc(badgeText)}</span>${fixBtn}</div></div>`;
    }).join('') : `<p class="${desktop ? 'check11-empty' : 'search-empty'}">${esc(birdGuards[record?.diagnostics?.worldbookGuard]?.help || '') || (record?.diagnostics?.reason === 'macro_expanded_but_dropped'
      ? '酒馆已展开 {{livingjapan}}，但最终发送内容里没有这段背景。请在当前预设启用 World Info (↑Char / 角色定义之前)。自建世界书条目请打开蓝灯常驻，并勾选「忽略预算（Ignore Budget）」。'
      : record ? (filter !== 'all' || query.trim() ? '没有符合当前筛选的内容。' : '这轮没有需要显示的内容。') : statusText(record))}</p>`;
  }

  let scopeData,scopePlaces=new Map();
  function currentScopeHtml() {
    const settings=ui.bridge.store.read().livingJapanSettings || {}, data=ui.engine.data;
    if (scopeData!==data) { scopeData=data;scopePlaces=new Map(); }
    const resolved=scopePlaces,point=id=>resolved.get(id) || catalog.get?.(id) || data.canonicalPlaceContexts?.rows?.[id];
    const missing=Object.entries(settings.placeSwitches || {}).filter(([id,on])=>on===false && !point(id)?.adminPath && !scopePlaces.has(id));
    if (missing.length && settings.masterEnabled!==false && settings.namedPlaceBodiesEnabled!==false) {
      for (const [id] of missing) scopePlaces.set(id,null);
      void Promise.all(missing.map(async ([id])=>{const row=await catalog.resolve?.(id); if(row)resolved.set(id,row);})).then(()=>{
        const section=main.querySelector('[data-lj-current-scopes]');
        if (section && tab==='results' && filter==='closed') section.outerHTML=currentScopeHtml();
      }).catch(error=>ui.notify('未能读取已关地点的名称：'+error.message,'error'));
    }
    const rows=currentDisabledScopes(settings,data,point);
    const actions=row=>{
      const id=esc(row.id);
      if(row.kind==='package')return `data-lj-diag-fix="material-switch" data-package-id="${id}"`;
      if(row.kind==='place-exclusive')return `data-lj-diag-place="${id}" data-diag-destination="exclusive-switch" data-diag-entry="${esc(row.entryId)}"`;
      if(row.kind==='place-binding')return `data-lj-diag-place="${id}" data-diag-destination="binding" data-diag-category="${esc(row.categoryId)}"`;
      if(row.kind==='common') return `data-lj-diag-settings="common" data-diag-control="${id}"`;
      if(row.kind==='admin' || row.kind==='point') return `data-lj-diag-place="${id}" data-diag-destination="${row.kind==='admin'?'admin':'switch'}"`;
      return `data-lj-diag-group="${id}"${row.kind==='scope'?' data-diag-scope-mode':''}`;
    };
    const rowHtml=row=>`<div data-scope-kind="${row.kind}"><span>${esc(row.title)}</span><button type="button" class="lj-diag-fix-btn" ${actions(row)}>${row.action}</button></div>`;
    const defaults=rows.filter(row=>row.builtinDefault), personal=rows.filter(row=>!row.builtinDefault);
    return '<section class="lj-current-scopes" data-lj-current-scopes><h3>当前已关闭或精简的开关</h3>'+
      (rows.length?personal.map(rowHtml).join(''):'<p>当前没有关闭或精简的开关。</p>')+
      (defaults.length?`<details><summary>内置默认关闭（${defaults.length} 项）</summary>${defaults.map(rowHtml).join('')}</details>`:'')+'</section>';
  }

  function renderResults(record, place = placeReading(record), data = rowData(record), appendFrom = null) {
    const input = queryHost.querySelector('[data-lj-diag-query]'), list = main.querySelector('[data-lj-diag-list]');
    const {shown:rows, matched, total} = diagnosticResultPage(data, filter, query, visibleLimit);
    const footer = (rows.length < matched ? `<button type="button" class="lj-button" data-lj-diag-action="more">显示更多（已显示 ${rows.length} / ${matched} 条，再展开 100 条）</button>` : '');
    const tail = list?.querySelector('.lj-diag-list-tail');
    if (appendFrom !== null && tail) {
      tail.insertAdjacentHTML('beforebegin', resultRowsHtml(record,rows.slice(appendFrom)));
      tail.innerHTML = footer;
      main.querySelector('[data-lj-diag-visible]').textContent = `显示 ${rows.length} / ${total} 条`;
      return;
    }
    const columns = desktop ? '<div class="check11-tablehead check11-tablehead-v4"><span>内容名称</span><span>状态</span><span>怎么找来的</span><span>具体说明</span><span>快捷操作</span></div>' : '';
    const tailHtml=`<div class="lj-diag-list-tail">${footer}</div>`;
    const notice = recordKind === 'calendar' ? null : ui.bridge.readSubApiDiagnostic?.();
    const subApiNotice = notice ? '<p class="lj-subapi-diagnostic" role="status"><strong>'+ (notice.code === 'slow_pace' ? '场外生活' : '最近一次副接口提醒') +'</strong> '+esc(notice.message)+'</p>' : '';
    const contents = filter==='closed' ? '<section class="lj-blocked-this-run"><h3>本轮被开关拦下的内容</h3>'+
      (rows.length?columns+resultRowsHtml(record,rows):'<p>'+(query.trim() && data.some(r=>r.status==='closed')?'没有符合当前检索的内容。':'这轮聊天没有原本符合条件却被临时拦下的词条')+'</p>')+tailHtml+'</section>'+currentScopeHtml()
      : subApiNotice + readingSummary(record, place) + columns + resultRowsHtml(record, rows) + tailHtml;
    if (desktop && (!input || !list)) {
      main.innerHTML = `<section class="check11-results"><div class="check11-filterbar"><div class="check11-filters">${filtersHtml()}</div><input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" class="check11-search" type="search" data-lj-diag-query aria-label="检索诊断名称、类型、来源或原因" placeholder="检索名称、触发词、来源或原因…" value="${esc(query)}"><button type="button" class="check11-action" data-clear-ready="true" data-lj-diag-clear aria-label="清除诊断搜索" hidden>清除</button></div><div class="check11-list" data-lj-diag-list>${contents}</div><div class="check11-foot"><span data-lj-diag-visible>显示 ${rows.length} / ${total} 条</span><span>点条目查看详情，点右侧按钮前往对应开关或正文</span></div></section>`;
    } else if (!list) {
      main.innerHTML = `<small class="lj-diag-visible" data-lj-diag-visible></small><div class="list diag-list" data-lj-diag-list>${contents}</div>`;
    } else if (!composing) {
      if (input && input.value !== query) input.value = query;
      list.innerHTML = contents;
    }
    const visible = main.querySelector('[data-lj-diag-visible]');
    if (visible) visible.textContent = `显示 ${rows.length} / ${total} 条`;
    queryHost.querySelectorAll('[data-lj-diag-filter]').forEach(node => {
      const key=node.dataset.ljDiagFilter, n=key==='all'?total:data.filter(item=>item.status===key).length;
      const label=`${statusLabel(key)} (${n})`;
      if(node.textContent!==label)node.textContent=label;
      node.classList.toggle('is-zero-count',!n);
      const active = filter === key;
      node.classList.toggle('on', active);
      node.setAttribute('aria-pressed', String(active));
    });
    const clear = queryHost.querySelector('[data-lj-diag-clear]');
    if (clear) clear.hidden = !query;
  }

  function channelsHtml(record) {
    const diagnostic = record?.diagnostics || {}, saved = ui.engine.normalizeSettings(ui.bridge.store.read().livingJapanSettings);
    const channels = Object.entries(LABELS).map(([key, label]) => {
      const channel = diagnostic.channels?.[key];
      const sources = channel?.entries?.length ? `<ul>${channel.entries.map(entry => `<li><strong>${esc(readingSource(entry))}</strong>${entry.textPreview ? `<br>${esc(entry.textPreview)}` : ''}</li>`).join('')}</ul>` : '<p>本记录没有逐条来源明细。</p>';
      const details = channel ? `<details><summary>展开本轮逐条抓取明细</summary>${sources}<details><summary>原始通道 JSON</summary><pre class="lj-report">${esc(JSON.stringify(channel, null, 2))}</pre></details></details>` : '';
      const count = channel ? [
        Number.isInteger(channel.actualHistoryChecked) && `回看 ${channel.actualHistoryChecked} 层`,
        Array.isArray(channel.recognized) && `${channel.recognized.length} 项识别`,
        Array.isArray(channel.blocked) && `${channel.blocked.length} 项受限`,
      ].filter(Boolean).join(' · ') : '';
      return `<section class="${desktop ? 'check11-channel' : 'lj-diagnostic-channel'} lj-channel-card"><h3><span><i class="lj-layer-chip" data-layer="${esc(key)}">${esc(LAYER_SHORT[key] || key)}</i> ${esc(label)}</span><button type="button" class="lj-diag-fix-btn" data-lj-diag-settings="${key}">标签设置 ›</button></h3><p class="lj-channel-stat">${count || (channel ? '本记录没有通道统计。' : '此记录没有通道读取信息。')}</p>${key === 'TN' && channel ? `<p class="lj-channel-date">${esc(storyDateDiagnosticText(diagnostic,recordKind))}</p>` : ''}<ul class="lj-channel-tags"><li><span class="lj-tag-role is-prio">优先</span>${esc(saved.channelTags?.[key]?.priority?.join('、') || '未设置（默认读全文）')}</li><li><span class="lj-tag-role is-excl">排除</span>${esc(saved.channelTags?.[key]?.excluded?.join('、') || '未设置')}</li></ul>${details}</section>`;
    }).join('');
    return desktop ? `<div class="check11-channels">${channels}</div>` : channels;
  }

  function readingText(record) { return tab === 'prompt' ? redactCredentialText(record?.prompt) : diagnosticJson(record); }


  function render() {
    const record = currentRecord(), rows = rowData(record);
    if (record !== renderedRecord) { visibleLimit = FIRST_ROWS; expandedRawRecord = null; renderedRecord = record; }
    const count = kind => rows.filter(item => item.status === kind).length;
    const basic = record?.diagnostics?.detailLevel === 'basic';
    const place = placeReading(record), placeMatch = basic ? '' : placeMatchText(place);
    const at = record?.completedAt || record?.startedAt;
    const date = at && new Date(at);
    const recordTime = at ? (Number.isFinite(date.getTime()) ? date.toLocaleTimeString('zh-CN', { hour12:false,hour:'2-digit',minute:'2-digit' }) : at) : '';
    const dotTone = !record ? 'idle' : record.status === 'aborted_by_user' ? 'idle' : record.status === 'macro_dropped' || record.status === 'error' ? 'warn' : (record.packageIds?.length || record.prompt || record.hasPrompt) ? 'ok' : 'warn';
    const sources=[['actual','上一轮实际记录'],['preview','当前聊天预览']];
    if(snapshots.calendar)sources.push(['calendar','日历沙盘试算']);
    records.innerHTML=sources.map(([kind,label])=>`<button type="button" data-lj-diag-record="${kind}" class="${recordKind===kind?'on':''}" aria-pressed="${recordKind===kind}">${label}</button>`).join('');
    const statusLine = [statusText(record),placeMatch,recordTime && recordTime+' 更新'].filter(Boolean).join(' · ');
    const chips = basic ? '' : [['injected','ok'],['closed','warn'],['empty','muted']].map(([key,tone]) =>
      `<button type="button" class="${desktop?'lj-kpi-chip':'metric lj-narrow-kpi'} is-${tone}" data-lj-diag-metric="${key}" aria-pressed="${tab==='results' && filter===key}"><b>${count(key)}</b><span>${statusLabel(key)}</span></button>`).join('');
    summary.innerHTML=desktop ? `<div class="check11-outcome is-tone-${dotTone}"><strong data-lj-diag-place-match>${esc(statusLine)}</strong></div><div class="check11-metrics lj-kpi-chips">${chips}</div>` : chips;
    const scope=document.getElementById('diagScope'); if(!desktop && scope)scope.textContent=statusLine;
    page.classList.toggle('lj-diagnostic-detailed', !basic);
    tabs.innerHTML = TABS.map(([id, label]) => `<button type="button" data-lj-diag-tab="${id}" class="${tab === id ? 'on' : ''}" aria-pressed="${tab === id}">${label}</button>`).join('');
    if (!desktop) { main.hidden = tab !== 'results'; report.hidden = tab === 'results'; queryHost.hidden = basic || tab !== 'results'; }
    const target = tab === 'results' ? main : report;
    if (basic && tab !== 'raw') {
      target.innerHTML = '<p class="lj-empty">本轮已关闭详细诊断，只保留发送状态和场景信息。点「刷新预览」可按当前聊天查看明细。</p>';
    } else if (tab === 'results') renderResults(record, place, rows);
    else if (tab === 'channels') {
      const match=record?.diagnostics?.placeMatch;
      const trace=match?.displacedPlaces?.length || match?.addressPrefixes?.length;
      target.innerHTML=(trace ? readingSummary(record,place) : '')+channelsHtml(record);
    }
    else target.innerHTML = diagnosticReadingHtml(record,{tab,recordKind,desktop,expandedRawRecord,esc});
    document.querySelectorAll('[data-lj-diag-action="preview"]').forEach(node => {
      node.disabled = previewing;
      node.textContent = previewing ? '试算中…' : '刷新预览';
    });
    document.querySelectorAll('[data-lj-diag-action="copy-prompt"]').forEach(node => {
      node.disabled = !record?.prompt;
    });
  }

  function saveCalendarRecord(record){
    stale.calendar=false;
    snapshots.calendar=view.calendarSnapshot={...record,status:'preview',kind:'calendar',completedAt:Date.now()};
  }

  function setRecordKind(kind) {
    if (recordKind !== kind) filter = 'all';
    recordKind = kind;
    view.recordKind = kind;
    ui.syncStoryPeekButtons?.();
  }
  function resetResultsView(initialFilter) {
    tab = 'results';
    filter = initialFilter;
    query = '';
    visibleLimit = FIRST_ROWS;
  }

  // LJ-DIAG-TOPNAV-RESULTS: the ordinary entry shows included rows and keeps the full counts.
  function prepareTopNavResults() {
    if (recordKind === 'calendar') recordKind = 'actual';
    if (recordKind === 'actual' && !readRecord('actual')) recordKind = 'preview';
    resetResultsView('injected');
  }

  function openResult(kind){
    ++recordRevision;
    setRecordKind(kind);
    resetResultsView('all');
    render();
  }
  function openCalendarTrial(record){
    view.calendarParams=ui.storyCalendar?.params;
    saveCalendarRecord(record);
    openResult('calendar');
  }

  async function runPreview(silent = false) {
    if (previewing) return false;
    const revision=recordRevision;
    const calendar=recordKind==='calendar' && (view.calendarParams || ui.storyCalendar?.trial);
    if(recordKind==='calendar' && !calendar)setRecordKind('preview');
    stale[calendar?'calendar':'preview']=false;
    previewing = true; render();
    try {
      if(calendar){
        const record=ui.storyCalendar?.trial && ui.storyCalendar.params===view.calendarParams
          ? await ui.storyCalendar.resolveFullTrial({forceRefresh:true})
          : await session.preview(undefined,{calendarTrial:{...view.calendarParams,includeBodies:true}});
        if(!record || revision!==recordRevision)return false;
        saveCalendarRecord(record);
        if(!silent)ui.notify('日历沙盘试算已更新');
        return true;
      }
      if (await session.preview() === null) { ui.notify('当前聊天还没有可诊断的内容'); return false; }
      if(revision!==recordRevision)return false;
      setRecordKind('preview');
      if (!silent) ui.notify('当前聊天预览已更新，上一轮实际记录保留');
      return true;
    } catch (error) { ui.notify('诊断预览未完成：' + (error.message || error), 'error'); return false; } finally {
      previewing = false; render();
      if(queuedPreview){queuedPreview=false;void runPreview(true);}
    }
  }

  function onShow() {
    if(stale[recordKind]){void runPreview(true);return;}
    if(recordKind==='calendar' && snapshots.calendar)return;
    const hasActual = Boolean(readRecord('actual'));
    const hasPreview = Boolean(readRecord('preview'));
    if ((recordKind === 'preview' && !hasPreview) || (!hasActual && !hasPreview)) {
      setRecordKind('preview');
      void runPreview(true);
    }
  }

  async function copyText(text, message) {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else {
      const input = document.createElement('textarea');
      input.value = text; document.body.append(input); input.select();
      const copied = document.execCommand('copy'); input.remove();
      if (!copied) throw new Error('当前浏览器没有允许复制，请在原始 JSON 页手动复制');
    }
    const status = document.getElementById('diagCopyStatus'); if (status) status.textContent = message;
    ui.notify(message);
  }

  async function copyPrompt() {
    const record = currentRecord();
    if (!record?.prompt) {
      const msg = '当前记录没有可复制的注入提示词';
      const status = document.getElementById('diagCopyStatus'); if (status) status.textContent = msg;
      ui.notify(msg);
      return;
    }
    await copyText(record.prompt, '已复制注入提示词全文');
  }

  async function copyReport() {
    const record = currentRecord();
    if (!record) {
      const status = document.getElementById('diagCopyStatus'); if (status) status.textContent = '当前没有可复制的诊断记录';
      ui.notify('当前没有可复制的诊断记录');
      return;
    }
    await copyText(diagnosticJson(record), '已复制完整诊断 JSON');
  }

  async function action(event) {
    const target = event.target.closest('[data-lj-diag-record],[data-lj-diag-tab],[data-lj-diag-filter],[data-lj-diag-metric],[data-lj-diag-action],[data-lj-diag-package],[data-lj-diag-settings],[data-lj-diag-clear],[data-lj-diag-fix],[data-lj-diag-place],[data-lj-diag-group]');
    if (!target) return;
    try {
      if (target.dataset.ljDiagRecord) {
        if (ui.reader?.isOpen?.() && !(await ui.reader.close())) return;
        if (recordKind !== target.dataset.ljDiagRecord) { ++recordRevision; visibleLimit = FIRST_ROWS; expandedRawRecord = null; }
        setRecordKind(target.dataset.ljDiagRecord);
        render();
        if (stale[recordKind] || recordKind === 'preview' && !readRecord('preview')) void runPreview(true);
      }
      else if (target.dataset.ljDiagTab) {
        if (target.dataset.ljDiagTab !== tab && ui.reader?.isOpen?.() && !(await ui.reader.close())) return;
        tab = target.dataset.ljDiagTab;
        render();
      }
      else if (target.dataset.ljDiagMetric) {
        const key=target.dataset.ljDiagMetric;
        filter=tab==='results' && filter===key?'all':key; tab='results'; visibleLimit=FIRST_ROWS; render();
      }
      else if (target.dataset.ljDiagFilter) { filter = target.dataset.ljDiagFilter; visibleLimit = FIRST_ROWS; render(); }
      else if (target.dataset.ljDiagAction === 'preview') { const ok = await runPreview(false); if (ok) flashActionFeedback(target, '✓ 已更新', 760); }
      else if (target.dataset.ljDiagAction === 'copy-prompt') { await copyPrompt(); if (currentRecord()?.prompt) flashActionFeedback(target, '✓ 已复制'); }
      else if (target.dataset.ljDiagAction === 'copy') { await copyReport(); if (currentRecord()) flashActionFeedback(target, '✓ 已复制'); }
      else if (target.dataset.ljDiagAction === 'copy-page') { await copyText(readingText(currentRecord()), tab === 'prompt' ? '已复制注入提示词全文' : '已复制原始诊断 JSON'); flashActionFeedback(target, '✓ 已复制'); }
      else if (target.dataset.ljDiagAction === 'expand-raw' || target.dataset.ljDiagAction === 'collapse-raw') {
        const expand = target.dataset.ljDiagAction === 'expand-raw';
        expandedRawRecord = expand ? currentRecord() : null; render();
        report.querySelector(`[data-lj-diag-action="${expand ? 'collapse-raw' : 'expand-raw'}"]`)?.focus({preventScroll:true});
      }
      else if (target.dataset.ljDiagAction === 'more') {
        const start = visibleLimit; visibleLimit += MORE_ROWS;
        const record = currentRecord(); renderResults(record, placeReading(record), rowData(record), start);
        if (event.detail === 0) main.querySelectorAll('.check11-row-v4, .lj-diag-row-v4')[start]?.querySelector('button')?.focus();
      }
      else if (target.dataset.ljDiagClear !== undefined) { query = ''; visibleLimit = FIRST_ROWS; renderResults(currentRecord()); queryHost.querySelector('[data-lj-diag-query]')?.focus(); }
      else if (target.dataset.ljDiagPlace) {
        const pid = target.dataset.ljDiagPlace;
        const entity = await catalog.resolve?.(pid) || catalog.get?.(pid) || { id: pid, name: pid };
        const mode=target.dataset.diagDestination, simple=interfaceMode(ui)==='simple';
        if (!(await ui.locateRegion(entity)) || !mode) return;
        if(mode==='admin') focusControl('[data-action="browse-admin-switch"]');
        else if(mode==='switch') {
          focusControl('[data-action="browse-own-body-switch"]');
        } else if(mode==='edit') await ui.placeEditor.open(entity,{tab:'text'});
        else if(mode==='binding' && !simple) {
          await ui.placeEditor.open(entity, { tab: 'bindings' });
          const cat=target.dataset.diagCategory;
          focusControl(cat ? `:is([data-pm-action="toggle"],[data-pm-action="toggle-auto"])[data-id="${CSS.escape(cat)}"]` : '.lj-material-linked.is-paused [data-pm-action="toggle"]');
        } else if(mode==='exclusive-switch') {
          focusControl(`[data-exclusive-action="toggle"][data-entry-id="${CSS.escape(target.dataset.diagEntry)}"]`) || focusControl(`[data-exclusive-entry="${CSS.escape(target.dataset.diagEntry)}"]`);
        } else if(mode==='exclusive-edit' && !simple) {
          focusControl(`[data-exclusive-action="edit"][data-entry-id="${CSS.escape(target.dataset.diagEntry)}"]`)?.click();
        } else if(mode==='binding') {
          focusControl(`[data-binding-category="${CSS.escape(target.dataset.diagCategory)}"]`) || focusControl('.lj-detail-bindings-card');
        } else if(mode==='exclusive' || mode==='exclusive-edit') {
          focusControl(`[data-exclusive-entry="${CSS.escape(target.dataset.diagEntry)}"]`);
        } else focusControl('.lj-inline-prose-card');
      }
      else if (target.dataset.ljDiagGroup) {
        if (await ui.locateMaterialNode(target.dataset.ljDiagGroup) && target.closest('[data-lj-current-scopes]')) {
          focusControl(target.hasAttribute('data-diag-scope-mode')?'[data-tn-mode],[data-tn-group]':'#pkg10CurrentSwitch,#packageCurrentSwitch');
        }
      }
      else if (target.dataset.ljDiagFix) {
        const pkgId = target.dataset.packageId;
        const item = packageById(pkgId);
        if (!item) {
          const row = rowData(currentRecord()).find(r => r.id === pkgId);
          if (!row?.placeId) throw new Error('此旧记录的正文包已不在当前版本');
          await ui.locateRegion(await catalog.resolve?.(row.placeId) || {id:row.placeId, name:row.name});
          return;
        }
        const mode=target.dataset.ljDiagFix;
        if (mode === 'material-edit' && interfaceMode(ui) !== 'simple') await ui.locateMaterial(ui.getEntityForPackage(item.id),item.id,true);
        else if (await ui.locateMaterialNode(item.id) && mode !== 'material-switch') {
          await ui.reader.open(ui.getEntityForPackage(item.id),item.id,false,{mode:'read'});
        }
      }
      else if (target.dataset.ljDiagPackage) {
        const pkgId = target.dataset.ljDiagPackage;
        const item = packageById(pkgId);
        if (!item) {
          const row = rowData(currentRecord()).find(r => r.id === pkgId);
          if (row?.placeId) {
            const entity = catalog.get?.(row.placeId) || await catalog.resolve?.(row.placeId) || { id: row.placeId, name: row.name };
            await ui.locateRegion(entity);
            return;
          }
          throw new Error('此旧记录的正文包已不在当前版本');
        }
        const entity = catalog.get(item.placeId) || ui.getEntityForPackage(item.id) || { id: item.placeId || `package:${item.id}`, name: item.displayName, type: LABELS[item.layer], packageIds: [item.id], coordinates: null };
        await ui.openReader(entity, item.id);
        if(target.dataset.diagDestination==='switch')focusControl('[data-reader="toggle"]');
      }
      else if (target.dataset.ljDiagSettings) {
        const sec = target.dataset.ljDiagSettings;
        if (sec === 'expansion') {
          await ui.openSettings('favorites');
          const card=[...document.querySelectorAll('details[data-settings-card="expansion"]')].find(el=>el.getClientRects().length);
          if (card) card.open=true;
          focusControl(`[data-place-expansion="${CSS.escape(target.dataset.diagControl)}"]`);
        } else if (sec === 'common') {
          await ui.openSettings('common');
          if(target.dataset.diagControl)focusControl(`[data-settings-common="${CSS.escape(target.dataset.diagControl)}"]`);
        }
        else await ui.openSettings('reading', sec);
      }
    } catch (error) {
      const status = document.getElementById('diagCopyStatus');
      if (status && target.dataset.ljDiagAction?.startsWith('copy')) status.textContent = '复制未完成，可在原始 JSON 页选择文字复制。';
      ui.notify(error.message || String(error), 'error');
    }
  }

  function focusControl(selector){
    const node=[...document.querySelectorAll(selector)].find(el=>el.getClientRects().length);
    if(node){node.scrollIntoView({block:'nearest'});node.focus({preventScroll:true});}
    return node;
  }

  page.addEventListener('click', action);
  const actionHost = desktop ? document.querySelector('#check11Window .check11-actions') : document.getElementById('diagActions');
  if (actionHost) {
    actionHost.innerHTML =
      `<button type="button" class="${desktop ? 'check11-action' : 'btn'}" data-lj-diag-action="preview">刷新预览</button>` +
      `<button type="button" class="${desktop ? 'check11-action' : 'btn'}" data-lj-diag-action="copy-prompt">复制注入提示词</button>` +
      `<button type="button" class="${desktop ? 'check11-action primary' : 'btn primary'}" data-lj-diag-action="copy">复制诊断 JSON</button>` +
      `<span id="diagCopyStatus" role="status"></span>`;
  }
  if (!desktop) {
    queryHost.innerHTML = `<div class="diag-filter" id="diagFilter">${filtersHtml()}</div><label class="mobile-diag-search"><span aria-hidden="true">⌕</span><input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="search" data-lj-diag-query aria-label="检索诊断名称、类型、来源或原因" placeholder="检索名称、触发词、来源或原因…"><button type="button" data-clear-ready="true" data-lj-diag-clear aria-label="清除诊断搜索" hidden>×</button></label>`;
  }

  function queryChanged(event) {
    if (!event.target.matches('[data-lj-diag-query]') || composing || event.isComposing) return;
    if (query === event.target.value) return;
    visibleLimit = FIRST_ROWS;
    query = event.target.value;
    renderResults(currentRecord());
  }
  queryHost.addEventListener('compositionstart', event => { if (event.target.matches('[data-lj-diag-query]')) composing = true; });
  queryHost.addEventListener('compositionend', event => { if (!event.target.matches('[data-lj-diag-query]')) return; composing = false; queryChanged(event); });
  queryHost.addEventListener('input', queryChanged);
  if (renderInitially) render();

  return {
    render,
    prepareTopNavResults, suspendLayout, activateLayout,
    settingsChanged(visible){
      view.changedAt=Date.now();
      stale.preview=stale.calendar=true;
      if(!visible)return;
      if(recordKind==='actual'){render();return;}
      if(previewing)queuedPreview=true;else void runPreview(true);
    },
    openCalendarTrial,
    openActual:()=>openResult('actual'),
    openChatPreview:()=>openResult('preview'),
    onShow,
    async refreshPreviewOnReturn() {
      const ok = await runPreview(true);
      if (ok) ui.notify('已返回诊断并按最新修改重跑预览');
      return ok;
    },
  };
}
