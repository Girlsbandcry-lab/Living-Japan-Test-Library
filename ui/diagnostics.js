import { readPlaceState } from '../src/personal-place-aliases.js';
import { jumpLabel } from './jump-label.js';
import {refreshTrialSelection} from '../src/calendar-sandbox.js';
import {resolveWorldCalendar} from '../src/world-calendar.js';
import {parseShortPlaceIdQuery} from '../src/place-numbers.js';
import {parseMaterialNumberQuery} from '../src/material-numbers.js';
import { materialScopedSwitchId } from '../src/material-library.js';
import { placeEditPermissions } from '../src/place-edits.js';
import {diagnosticResults} from './diagnostic-results.js';
import {diagnosticDateLabel,diagnosticScene,diagnosticSourcesHtml} from './diagnostic-sources.js';
import {createDiagnosticTarget} from './diagnostic-target.js';
import { MATERIAL_LAYER_LABELS as LABELS } from '../src/material-catalog.js';
import {publicDiagnosticValue,redactCredentialText} from '../src/sub-api-text.js';
import {birdGuards} from '../src/bird-guard-copy.js';
import {guardDateState} from '../src/guard-diagnostics.js';
import { administrativePlaceReasons, ambiguousAreaMessage } from './diagnostic-reasons.js';
import {currentDisabledScopes} from './diagnostic-disabled.js';
import { interfaceMode } from './interface-mode.js';
import { flashActionFeedback, pulseCue } from './dom.js';
import { exclusiveStoryTimeStatus } from '../src/place-exclusive-entries.js';

const scopePrefix=materialScopedSwitchId('');
const toRegion=label=>jumpLabel('diagnostic','region',label);
const toPackage=label=>jumpLabel('diagnostic','package',label);
const toSettings=label=>jumpLabel('diagnostic','settings',label);
const TABS = [['results', '词条结果'], ['prompt', '提示词全文'], ['channels', '读取通道'], ['raw', '原始 JSON']];
const STATUS_LABELS = {all:'全部',injected:'会带出',closed:'被关闭',empty:'没写正文'};
const FILTER_KEYS = ['injected','closed','empty','all'];
const jsonByRecord = new WeakMap();
const FIRST_ROWS = 60, MORE_ROWS = 100, RAW_LIMIT = 12000;

// LJ-DIAGNOSTIC-READING-20261130: keep the full record for search and copy while limiting what enters the page.
export function diagnosticJson(record) {
  if (!record) return '{\n  "status": "no_record"\n}';
  if (!jsonByRecord.has(record)) jsonByRecord.set(record, JSON.stringify(publicDiagnosticValue(record), null, 2));
  return jsonByRecord.get(record);
}

export function diagnosticResultPage(rows, filter, query, limit = FIRST_ROWS, layer) {
  const placeId=parseShortPlaceIdQuery(query), number=parseMaterialNumberQuery(query);
  const term=(number || query.trim()).toLocaleLowerCase();
  const matched = rows.filter(item => (filter === 'all' || item.status === filter) &&
    (layer ? item.layer===layer : !term || (placeId && (item.placeId===placeId || item.boundPlaceId===placeId)) || [item.name,item.trigger,LABELS[item.layer],item.source,item.reason,item.affectedNames?.join(' '),
      item.editionLabel,item.numberRefs?.join(' ')].join(' ').toLocaleLowerCase().includes(term)));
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
  const label = recordKind === 'calendar' ? '日历试算' : recordKind === 'preview' ? '当前预览' : '上轮记录';
  const title = prompt ? label+' · 提示词全文' : '原始诊断 JSON';
  const long = !prompt && text.length > RAW_LIMIT, gated = long && expandedRawRecord !== record;
  const button = (action,label) => `<button type="button" class="${desktop ? 'check11-action' : 'btn lj-diag-read-btn'}" data-lj-diag-action="${action}">${label}</button>`;
  const statsText = prompt
    ? `${text.length.toLocaleString('zh-CN')} 字符 · 约 ${estimatePromptTokens(text).toLocaleString('zh-CN')} Tokens`
    : `${text.length} 字符`;
  const body = gated ? `<div class="lj-raw-json-gate"><strong>原始诊断 JSON 较长（共 ${text.length.toLocaleString('zh-CN')} 字符，约 ${Math.ceil(text.length/1024)} KB）</strong><p>可直接复制全文，或在这里展开查看。</p><div>${button('copy-page','复制诊断 JSON')}${button('expand-raw','确认展开查看')}</div></div>`
    : `<pre${prompt && text ? ' data-text-script-skip' : ''}${!desktop && !prompt ? ' class="code"' : ''}>${esc(text || '本记录没有提示词正文。')}</pre>`;
  return `<section class="${desktop ? 'check11-reading' : 'lj-diagnostic-reading'} ${prompt ? 'is-prompt' : 'is-raw'}"><div class="${desktop ? 'check11-readinghead' : 'lj-diagnostic-readinghead'}"><strong>${title}</strong><span data-diag-prompt-stats>${statsText}</span>${long && !gated ? button('collapse-raw','收起') : ''}${gated ? '' : button('copy-page',prompt?'复制注入提示词':'复制诊断 JSON')}</div>${body}</section>`;
}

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
  const state = diagnostic.restoredStoryState || diagnostic.channels?.TN?.state, date=state?.date;
  const dateState = guardDateState(diagnostic);
  if (!date && dateState === 'stage') return '沿用当前舞台历法';
  if (!date && dateState === 'clock-without-day') return '已读到时刻，还缺'+(state.calendarSpec?.cycleMode==='seasonal'?'季节':state.calendarSpec?.months?.length?'故事月日':'公历月日');
  if (!date) return '本记录未读到有效日期';
  const source = diagnostic.channels?.TN?.stateSources?.date, selected = diagnostic.calendarSelection;
  const precision = date.day != null ? '具体日期' : date.season && !date.month ? '仅季节' : Number.isInteger(date.monthPart) ? '未指定具体日' : '仅月份，未指定旬或具体日';
  const sourceLabel = source?.source === 'current_user' ? userInputLabel(diagnostic) : source?.source === 'assistant_history' ? `向上第 ${source.historyIndex} 层 AI 回复` : '未记录读取位置';
  const dateLabel=diagnosticDateLabel(state);
  if(!dateLabel)return '本记录未读到有效日期';
  return [`有效日期：${dateLabel}（${precision}）`, recordKind==='calendar'?'日历沙盘输入':sourceLabel,
    selected ? `旧日历查表：${selected.label || selected.segmentId}${selected.monthOnlyFallback ? '（沿用原有15日选段；不作为已知日期或旬）' : ''}` : ''].filter(Boolean).join(' · ');
}

// LJ-R68-DIAGNOSTIC · One selected record drives the scene, results, sources and drill-down.
export function mountDiagnostics(ui,{renderInitially=true}={}) {
  const { session, catalog } = ui.bridge, esc = ui.esc;
  const desktop = ui.layout === 'desktop';
  const page = desktop ? document.getElementById('ljDiagnosticsPage') : document.querySelector('[data-page-root="diagnostic"]');
  page?.classList?.add?.('lj-inspector');
  if (!desktop && page) {
    page.classList.add('lj-diagnostic-narrow');
    page.innerHTML = `<div class="lj-diag-head">
      <div class="lj-diag-records" id="diagRecords" aria-label="诊断记录"></div>
      <div class="lj-diag-stamp" id="diagSummary"></div><div class="lj-diag-actions"></div>
    </div><nav class="lj-diag-tabs" id="diagTabs" aria-label="诊断内容"></nav>
    <div class="lj-diag-content" id="diagResults"></div>`;
  }
  const records = document.getElementById(desktop ? 'check11Records' : 'diagRecords');
  const summary = document.getElementById(desktop ? 'check11Summary' : 'diagSummary');
  const tabs = document.getElementById(desktop ? 'check11Tabs' : 'diagTabs');
  const main = document.getElementById(desktop ? 'check11Content' : 'diagResults');
  const actions=page?.querySelector?.('.lj-diag-actions');
  if (!records || !summary || !tabs || !main) return { render() {}, onShow() {}, prepareTopNavResults() {}, refreshPreviewOnReturn() {} };
  const probe=createDiagnosticTarget(ui);
  let probing=false, scroll=0, probeScroll=0;
  const opened=new Set();
  const scroller=()=>main.querySelector('[data-lj-diag-list],.lj-diag-probe-scroll,.lj-diag-sources,.lj-diag-content pre');
  let recordKind = 'actual', tab = 'results', filter = 'injected', query = '', previewing = false, composing = false;
  let visibleLimit = FIRST_ROWS, renderedRecord = null, expandedRawRecord = null;
  const shared = ui.bridge.state || (ui.state ||= {});
  const view = shared.diagnosticUi ||= {recordKind,tab,filter,query,calendarSnapshot:null,calendarParams:null};
  const snapshots = {actual:null,preview:null,calendar:null};
  let queuedPreview=false, suspended=false;
  const stale = view.stale ||= {preview:false,calendar:false};
  function suspendLayout(){
    Object.assign(view,{recordKind,tab,filter,query,calendarSnapshot:snapshots.calendar,probing,scroll,probeScroll,opened:[...opened]});
    suspended=true;queuedPreview=false;
    ++recordRevision;
  }
  function activateLayout(){
    suspended=false;
    ({recordKind,tab,filter,query}=view);
    snapshots.calendar=view.calendarSnapshot;
    probing=!!view.probing;scroll=view.scroll||0;probeScroll=view.probeScroll||0;
    opened.clear();for(const id of view.opened || [])opened.add(id);
  }
  let recordRevision=0;
  const readRecord = kind => kind === 'calendar' ? snapshots.calendar : (snapshots[kind] = session.runtime.readDiagnosticRecord(kind, snapshots[kind]));
  const currentRecord = () => readRecord(recordKind);
  let indexedData, packages;
  const packageById = id => { if (indexedData !== ui.engine.data) { indexedData = ui.engine.data; packages = new Map(indexedData.packages.map(item => [item.id, item])); } return packages.get(id); };

  let previousRecord, previousData, previousRows, resultCounts;
  function rowData(record) {
    const data = ui.engine.data;
    if (record !== previousRecord || data !== previousData) {
      previousRows = !record || !['expanded','preview','macro_dropped'].includes(record.status) || record.diagnostics?.detailLevel==='basic' ? [] :
        diagnosticResults(record,{data,packageById,placeById:id=>catalog.get?.(id)});
      resultCounts={injected:0,closed:0,empty:0,all:previousRows.length};
      for (const row of previousRows) resultCounts[row.status]++;
      previousRecord = record; previousData = data;
    }
    return previousRows;
  }
  const statusLabel = status => status === 'injected' && recordKind === 'actual' ? '已展开' : STATUS_LABELS[status];
  function statusText(record) {
    if (previewing===recordKind) return '正在试算…';
    if (recordKind==='calendar') return '按故事小日历沙盘试算';
    if (!record) return recordKind === 'preview' ? '尚未试算当前聊天' : '暂无上轮记录';
    if (recordKind==='preview') return record.diagnostics?.previewInput === 'draft' ? '输入框草稿与聊天' : '当前聊天';
    if (record.diagnostics?.reason === 'generation_interrupted') return '上轮生成中断';
    if (record.diagnostics?.detailLevel==='basic' && record.status==='expanded') return '仅留场景摘要';
    return ({expanded: record.prompt || record.hasPrompt ? '背景已展开' : '上轮没有展开资料',pending:'正在准备资料',
      macro_not_expanded:'上轮未展开背景资料',macro_dropped:'背景已展开，但在待发内容里没找到这段原文',
      aborted_by_user:'上轮已手动停止',rejected:'上轮未请求资料',error:'上轮读取资料时出错'})[record.status] || '上轮记录';
  }
  function sourceText(source, diagnostic = currentRecord()?.diagnostics) {
    if (!source) return '';
    const kind = typeof source === 'string' ? source : source.source;
    if (recordKind==='calendar' && ['current_user','assistant_history','calendar_focus'].includes(kind))return '日历沙盘输入';
    if (kind === 'current_user') return recordKind==='actual'?'上轮用户输入':userInputLabel(diagnostic);
    if (kind === 'assistant_history') return Number(source.historyIndex) > 0 ? `向上第 ${source.historyIndex} 层 AI` : 'AI 历史回复';
    return '';
  }

  function placeReading(record) {
    const diagnostic = record?.diagnostics || {}, match = diagnostic.placeMatch;
    if (!['expanded', 'preview','macro_dropped'].includes(record?.status)) return { entries: [] };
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
    if (!ids.length) return { entries: [], message: match?.boardFolders ? '同名地点待辨，请补充地域名或上级名' : ambiguousAreaMessage(match) || administrativePlaceReasons[match?.stopReason] || '该次没有读到具体地点' };
    const contexts = ui.engine.data.canonicalPlaceContexts || {};
    return {
      entries: ids.map(id => {
        const evidence = match?.matches?.find(row => row.id === id);
        const name = evidence?.displayName || contexts.rows?.[contexts.aliases?.[id] || id]?.name || catalog.get?.(id)?.name || id;
        return { id, name, source: evidence?.source, trigger: evidence?.trigger };
      }),
    };
  }

  const glyphs={
  "ev": "M8 4h8M12 2v2M5 12a7 7 0 1 0 14 0a7 7 0 1 0-14 0M6 10h12M6 14h12M12 5c-4 3-4 11 0 14 4-3 4-11 0-14M12 19v3M9 21h6",
  "tn": "M4 12a5 5 0 0 1 9-4M8 1v2M2 4l1 1M1 9h1m11-4 1-1M7 20a4 4 0 0 1 0-8a6 6 0 0 1 11 2a3 3 0 1 1 0 6Z",
  "place": "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 0 1 16 0M15 10a3 3 0 1 1-6 0a3 3 0 1 1 6 0",
  "in": "M4 10v11h16V10M2 10l2-7h16l2 7M2 10q3 4 5 0 3 4 5 0 3 4 5 0 3 4 5 0M9 21v-6h6v6",
  "ex": "M3 20l6-15 6 15zM12 12l4-9 6 17H11M9 20v2m7-2v2",
  "date": "M3 5h18v16H3zM3 10h18M8 3v4m8-4v4M7 14h2m3 0h2m-7 3h2",
  "clock": "M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0M12 6v6l4 2",
  "results": "M9 6h12M9 12h12M9 18h12M3 5l1 1 2-2M3 11l1 1 2-2M3 17l1 1 2-2",
  "doc": "M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h6",
  "raw": "M8 3H6v7l-3 2 3 2v7h2M16 3h2v7l3 2-3 2v7h-2M12 12h.1",
  "tune": "M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
  "target": "M20 12a8 8 0 1 1-16 0a8 8 0 1 1 16 0M12 1v6m0 10v6M1 12h6m10 0h6M12 12h.1",
  "reset": "M3 11a9 9 0 1 1 3 8M3 5v6h6",
  "search": "M17 10a7 7 0 1 1-14 0a7 7 0 1 1 14 0M15 15l6 6"
};
  const icon=key=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${glyphs[key] || glyphs.doc}"/></svg>`;
  function readingSummary(record, place) {
    if (!record) return '';
    const scene=diagnosticScene(record,{recordKind,place});
    const tile=(id,field,title)=>{
      const value=field.value || '';
      const weekday=id==='date' && value.match(/^(.+)（(周[一二三四五六日天])）$/);
      const display=field.badge || (weekday ? esc(weekday[1])+'<span class="lj-diag-wide">（'+weekday[2]+'）</span>' : esc(value));
      const shortDay=weekday ? '<span class="lj-diag-narrow">'+weekday[2]+'</span>' : '';
      const hint=field.note || '';
      const jump=id==='place' && scene.place.entries[0]?.id ?
        `<button data-lj-diag-place="${esc(scene.place.entries[0].id)}">${toRegion('查看地点')}</button>` : '';
      const where=id==='place' && place.stopCode ?
        `<button data-lj-diag-settings="common" data-diag-control="${place.stopCode==='master_off'?'masterEnabled':'layer:EX'}">${toSettings('查看开关')}</button>`:'';
      return `<div class="lj-diag-tile is-${id}" title="${esc([field.who,field.scope,hint].filter(Boolean).join(' · '))}"><dt>${icon(id==='weather'?'tn':id==='time'?'clock':id)}${title}${shortDay}</dt><dd><strong>${display || '未读到'}</strong>${jump || where}</dd></div>`;
    };
    return `<dl class="lj-diag-scene">${tile('date',scene.date,'故事日期')}${tile('time',scene.clock,recordKind==='actual'?'故事时刻':'当前时刻')}${tile('weather',scene.weather,'天气状态')}${tile('place',scene.place,scene.place.label)}</dl>`;
  }
  const bindingLabel=()=>interfaceMode(ui)==='simple'?'查看挂接':'管理挂接';
  function actionFor(item) {
    const simple = interfaceMode(ui)==='simple';
    const e = value => esc(value || '');
    const place = (id, dest, label) => [`data-lj-diag-place="${e(id)}" data-diag-destination="${e(dest)}" data-diag-entry="${e(item.exclusiveId)}" data-diag-category="${e(item.bindingCategoryId)}"`,toRegion(label)];
    const section = (key,control,label='查看开关') => [`data-lj-diag-settings="${key}" data-diag-control="${e(control)}"`,toSettings(label)];
    if (item.kind==='expansion') return section('expansion',item.expansionControl,'查看展开设置');
    if (item.rawBlocker==='hidden' && item.placeId) return place(item.placeId,'hidden','查看隐藏状态');
    if (item.rawBlocker==='master_off') return section('common','masterEnabled');
    if (item.rawBlocker==='named_places_off') return section('common','namedPlaceBodiesEnabled');
    if (item.rawBlocker==='layer_off') return section('common','layer:'+item.layer);
    if (item.adminId) return place(item.adminId,'admin','查看开关');
    if (item.groupId) return [`data-lj-diag-group="${e(item.groupId)}"`,toPackage('查看开关')];
    if (item.rawBlocker==='binding_off' && item.boundPlaceId) return place(item.boundPlaceId,'binding',bindingLabel());
    const location=item.placeId || item.boundPlaceId;
    if (item.rawBlocker==='package_off' && location && !item.isMaterial && !item.exclusiveId)
      return place(location,'switch','查看开关');
    if (item.exclusiveId && location) {
      const edit=!simple && (item.status==='closed' || item.status==='empty');
      return place(location,edit?'exclusive-edit':'exclusive',edit?'编辑专属切片':'查看专属切片');
    }
    if ((item.kind==='place'||item.id.startsWith('place:')) && location) {
      if (item.status==='closed') return place(location,'switch','查看开关');
      if (item.status==='empty' && !simple) return place(location,'edit','撰写正文');
      return place(location,'read','查看地点');
    }
    const oldPlace=item.placeId && !packageById(item.id);
    if (item.isMaterial) {
      const edit=item.status==='empty'&&!simple;
      const label=oldPlace?toRegion('查看地点'):toPackage(edit?'编辑词条':item.status==='closed'?'查看开关':'查看词条');
      return [`data-lj-diag-fix="${edit?'material-edit':item.status==='closed'?'material-switch':'material-read'}" data-package-id="${e(item.id)}"`,label];
    }
    if (item.status==='closed' && location) return [`data-lj-diag-package="${e(item.id)}" data-diag-destination="switch"`,oldPlace?toRegion('查看地点'):'查看开关'];
    if (item.status==='empty' && location && !simple) return place(location,'edit','撰写正文');
    return [`data-lj-diag-package="${e(item.id)}"`,oldPlace?toRegion('查看地点'):'阅读正文'];
  }

  function itemTimeWindowBadge(item, record) {
    const diag = record?.diagnostics || {};
    const storyState = diag.restoredStoryState ?? diag.storyState ?? diag.channels?.TN?.state ?? null;
    if (!storyState || item.kind!=='exclusive') return '';
    let cond = item?.conditions || null;
    if (!cond && recordKind!=='actual' && item?.exclusiveId && item?.placeId) {
      const exList = ui.bridge?.placeReadingIndex?.stats?.({ id: item.placeId })?.entries || [];
      cond = exList.find(e => e.id === item.exclusiveId)?.conditions || null;
    }
    const st = exclusiveStoryTimeStatus(cond, storyState);
    return st ? `<span class="lj-exclusive-time-status" data-time-tone="${st.tone}">${esc(st.label)}</span>` : '';
  }
  function resultRowsHtml(record,rows){
    return rows.map(item=>{
      const [attrs,label]=actionFor(item), group=item.affectedNames || [];
      const key=JSON.stringify([item.id,item.boundPlaceId,item.status]);
      const kind=item.kind==='expansion'||item.kind==='place'||item.kind==='exclusive'?'place':item.layer?.toLowerCase();
      const reason=item.reason || item.source || '';
      const source=item.source && item.source!==reason?item.source:'';
      const details=group.map(name=>`<li>${esc(name)}</li>`).join('');
      const readable=item.status==='injected' && item.kind!=='expansion' && packageById(item.id);
      const bound=item.pausedPlaceId || item.boundPlaceId;
      const binding=bound && item.rawBlocker!=='binding_off' ? `<button data-lj-diag-place="${esc(bound)}" data-diag-destination="binding" data-diag-category="${esc(item.pausedTargetId || item.bindingCategoryId || '')}">${toRegion(bindingLabel())}</button>`:'';
      const viewBody=readable?`<button data-lj-diag-package="${esc(item.id)}">阅读正文</button>`:'';
      const title=item.name || item.trigger || LABELS[item.layer] || '资料';
      return `<article class="lj-outcome is-status-${item.status}" data-diag-row-id="${esc(item.id)}" data-diag-kind="${esc(item.kind || '')}">
        <div class="lj-outcome-line">
          <button type="button" class="lj-outcome-name" data-lj-diag-toggle="${esc(key)}" aria-expanded="${opened.has(key)}"><i data-kind="${esc(kind || '')}">${icon(kind)}</i><span>${esc(title)}</span><b aria-hidden="true">›</b></button>
          <div class="lj-outcome-origin"><span class="lj-outcome-status" data-status="${item.status}">${statusLabel(item.status)}</span>
            <span class="lj-outcome-source">${esc(source)}${item.pausedBinding?'<span class="lj-outcome-badge" data-status="closed">手挂暂停</span>':''}</span></div>
          <div class="lj-outcome-why">${esc(reason)}${itemTimeWindowBadge(item,record)}</div>
          <button type="button" class="lj-outcome-fix" ${attrs}>${label}</button>
        </div>
        <div class="lj-outcome-detail" ${opened.has(key)?'':'hidden'}>
          <span>${esc([LABELS[item.layer],item.trigger && '命中「'+item.trigger+'」',item.editionLabel || item.custom && '本地改稿',
            item.numbers?.join(' › '),item.kind==='expansion' && '地点结构',item.pausedBinding && '本处手挂暂停，其他来源仍生效'].filter(Boolean).join(' · '))}</span>
          ${details?'<ul>'+details+'</ul>':''}
          ${viewBody}${binding}
          ${item.kind==='expansion' && item.placeId?`<button data-lj-diag-place="${esc(item.placeId)}">${toRegion('查看地点')}</button>`:''}
          <button data-lj-diag-tab="channels">读取依据 →</button>
        </div></article>`;
    }).join('');
  }
  let scopeData,scopePlaces=new Map();
  function currentScopeHtml() {
    const settings=readPlaceState(ui.bridge).livingJapanSettings || {}, data=ui.engine.data;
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
      return `data-lj-diag-group="${id}"`;
    };
    const label=row=>{
      if(row.kind==='place-binding')return toRegion(bindingLabel());
      if(row.kind==='place-exclusive' && interfaceMode(ui)==='simple')return toRegion('查看专属切片');
      return row.action;
    };
    const rowHtml=row=>`<div data-scope-kind="${row.kind}"><span>${esc(row.title)}</span><button type="button" class="lj-diag-fix-btn" ${actions(row)}>${label(row)}</button></div>`;
    const defaults=rows.filter(row=>row.builtinDefault), personal=rows.filter(row=>!row.builtinDefault);
    return '<section class="lj-current-scopes" data-lj-current-scopes><h3>当前已关闭或精简的开关</h3>'+
      (rows.length?personal.map(rowHtml).join(''):'<p>当前没有关闭或精简的开关。</p>')+
      (defaults.length?`<details><summary>内置默认关闭（${defaults.length} 项）</summary>${defaults.map(rowHtml).join('')}</details>`:'')+'</section>';
  }

  function renderResults(record, place=placeReading(record), data=rowData(record), appendFrom=null, typing=false) {
    const scene=readingSummary(record,place);
    if(probing){main.innerHTML=scene+probe.html(record,recordKind,data);return;}
    const {shown:rows, matched}=diagnosticResultPage(data,filter,query,visibleLimit,view.focusLayer);
    const filters=FILTER_KEYS.map(key=>{
      const n=resultCounts[key];
      return `<button data-lj-diag-filter="${key}" class="${key===filter?'on':''}" aria-pressed="${key===filter}">${statusLabel(key)} <span>${n}</span></button>`;
    }).join('');
    const field=`<input autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" type="search" class="lj-diag-search-input" data-lj-diag-query aria-label="检索诊断结果" placeholder="检索名称、编号、来源或条件" value="${esc(query)}">`;
    const bar=`<div class="lj-diag-filters">
      <div class="lj-diag-counts">${filters}</div>
      <label class="lj-diag-search">${icon('search')}${field}<button data-clear-ready="true" data-lj-diag-clear aria-label="清除诊断搜索" ${query?'':'hidden'}>×</button></label>
      <button class="lj-diag-search-target" data-lj-diag-action="probe">${icon('target')}查未激活原因</button>
    </div>`;
    const more=rows.length<matched?`<button class="lj-button" data-lj-diag-action="more">显示更多（${rows.length} / ${matched}）</button>`:'';
    const foot=`<div class="lj-diag-footer"><span data-lj-diag-visible>显示 ${rows.length} / ${matched} 项</span><span class="lj-diag-compact-status">${esc(statusText(record))}</span><button data-lj-diag-tab="channels">读取依据 →</button></div>`;
    const list=main.querySelector('[data-lj-diag-list]');
    if (appendFrom!==null && list) {
      const tail=list.querySelector('.lj-diag-list-tail');
      tail.insertAdjacentHTML('beforebegin',resultRowsHtml(record,rows.slice(appendFrom)));
      tail.innerHTML=more;
      main.querySelector('[data-lj-diag-visible]').textContent='显示 '+rows.length+' / '+matched+' 项';
      return;
    }
    const notice=recordKind==='preview'?ui.bridge.readSubApiDiagnostic?.():null;
    const advisory=notice?`<p class="lj-diag-note">${notice.code==='slow_pace'?'场外生活':'最近一次副接口提醒'} · ${esc(notice.message)}</p>`:'';
    const guard=birdGuards[record?.diagnostics?.worldbookGuard]?.help;
    const empty=query?'没有符合检索条件的资料':!record || !['expanded','preview'].includes(record.status)?statusText(record):
      guard || ({closed:'没有符合条件却被关闭的资料',empty:'没有缺少的正文',injected:recordKind==='actual'?'上轮没有展开资料':'当前条件下没有可带出的资料',all:'没有符合条件的资料'})[filter];
    const activeSettings=filter==='closed' && !query?'<details class="lj-other-scopes"><summary>查看当前所有已关闭的设置</summary></details>':'';
    const body=advisory+(rows.length?resultRowsHtml(record,rows):`<p class="lj-diag-empty">${esc(empty)}</p>`)+`<div class="lj-diag-list-tail">${more}</div>`+activeSettings;
    if (typing && list){
      list.innerHTML=body;
      list.scrollTop=0;
      main.querySelector('[data-lj-diag-clear]').hidden=!query;
      const input=main.querySelector('[data-lj-diag-query]');
      if (input.value!==query) input.value=query;
      main.querySelector('.lj-diag-footer').outerHTML=foot;
      return;
    }
    main.innerHTML=bar+scene+`<div class="lj-diag-columns"><span>资料名称</span><span>状态</span><span>来源</span><span>判断依据</span><span>关联操作</span></div>
      <div class="lj-diag-list" data-lj-diag-list>${body}</div>`+foot;
  }
  function readingText(record) { return tab === 'prompt' ? redactCredentialText(record?.prompt) : diagnosticJson(record); }

  function render() {
    const record=currentRecord();
    if(record!==renderedRecord){
      if(!renderedRecord) visibleLimit=FIRST_ROWS;
      expandedRawRecord=null;
      renderedRecord=record;
    }
    const place=placeReading(record);
    const basic=record?.diagnostics?.detailLevel==='basic';
    const at=record?.completedAt || record?.startedAt;
    const date=at && new Date(at);
    const stamp=date && Number.isFinite(date.getTime())?date.toLocaleTimeString('zh-CN',{hour12:false,hour:'2-digit',minute:'2-digit'}):'';
    const sources=[['actual','上轮记录'],['preview','当前预览']];
    if(snapshots.calendar)sources.push(['calendar','日历试算']);
    records.innerHTML=sources.map(([kind,label])=>`<button data-lj-diag-record="${kind}" class="${recordKind===kind?'on':''}" aria-pressed="${recordKind===kind}">${label}</button>`).join('');
    const status=statusText(record);
    const changed=recordKind==='actual' && record && view.changedAt && date?.getTime()<view.changedAt;
    const unusual=recordKind==='actual' && record && (record.status!=='expanded'||record.diagnostics?.reason==='generation_interrupted');
    const rows=rowData(record);
    const where=place.entries.map(item=>item.name).filter(Boolean).join('、');
    const totals=!basic && ['expanded','preview','macro_dropped'].includes(record?.status)
      ? FILTER_KEYS.filter(key=>key!=='all').map(key=>`<span data-status="${key}">${statusLabel(key)} ${resultCounts[key]}</span>`).join('') : '';
    summary.innerHTML=`<span data-lj-diag-place-match class="${unusual?'is-warning':totals?'is-ready':''}"><span title="${esc(status)}">${esc(status)}</span>`+
      (where?`<span class="lj-diag-location" title="${esc(where)}">· ${esc(where)}</span>`:'')+
      (stamp?`<span class="lj-diag-time">· 记录于 ${esc(stamp)}</span>`:'')+'</span>'+
      (totals?`<span class="lj-diag-totals">${totals}</span>`:'');
    if(actions)actions.innerHTML=(recordKind==='actual'?'':`<button data-lj-diag-action="preview" aria-label="刷新试算" ${previewing===recordKind?'disabled':''}>${icon('reset')}<span>${previewing===recordKind?'试算中…':'刷新试算'}</span></button>`)+
      (desktop?`<button data-lj-diag-action="copy-prompt" ${record?.prompt?'':'disabled'}>复制提示词</button><button data-lj-diag-action="copy" ${record?'':'disabled'}>复制诊断 JSON</button>`:'');
    tabs.innerHTML=TABS.map(([id,label],i)=>`<button data-lj-diag-tab="${id}" class="${tab===id?'on':''}" aria-pressed="${tab===id}">${icon(['results','doc','tune','raw'][i])}${label}</button>`).join('');
    if (!record && tab!=='raw') {
      main.innerHTML=`<div class="lj-diag-empty">${esc(status)}${recordKind==='actual'?'<button data-lj-diag-record="preview">查看当前预览 →</button>':''}</div>`;
    } else if (basic && tab!=='raw') {
      main.innerHTML=readingSummary(record,place)+`<p class="lj-diag-empty">上轮只保留了场景摘要，无法还原逐项原因。<button data-lj-diag-record="preview">按当前设置预览 →</button></p>`;
    } else if (tab==='results') renderResults(record,place,rows);
    else if (tab==='channels') {
      const trace=diagnosticPlaceTrace(record.diagnostics?.placeMatch,{esc,sourceText});
      main.innerHTML=diagnosticSourcesHtml(record,{recordKind,place,esc});
      if(trace)main.querySelector('.lj-diag-sources')?.insertAdjacentHTML('beforeend','<div class="lj-diag-place-trace">'+trace+'</div>');
    } else main.innerHTML=diagnosticReadingHtml(record,{tab,recordKind,desktop,expandedRawRecord,esc});
    const note=unusual?status:changed?'设置已有变动，上轮记录保留当时结果。':'';
    if(note)main.insertAdjacentHTML?.('afterbegin','<div class="lj-diag-note">'+esc(note)+'</div>');
    if(tab==='results'){
      const list=scroller();
      if(list)list.scrollTop=probing?probeScroll:scroll;
    }
  }

  function saveCalendarRecord(record){
    stale.calendar=false;
    snapshots.calendar=view.calendarSnapshot={...record,status:'preview',kind:'calendar',completedAt:Date.now()};
  }

  function setRecordKind(kind) {
    if (recordKind!==kind) {
      filter='injected'; query=''; view.focusLayer=null;
      scroll=probeScroll=0; opened.clear();
    }
    recordKind=kind;
    view.recordKind=kind;
    ui.syncStoryPeek?.();
  }
  function resetResultsView(initialFilter) {
    tab='results';filter=initialFilter;view.focusLayer=null;query='';
    visibleLimit=FIRST_ROWS;
    probing=false;probe.reset();scroll=probeScroll=0;opened.clear();
  }

  function prepareTopNavResults() {
    if (recordKind === 'calendar') recordKind = 'actual';
    ++recordRevision;
    const draft=session.runtime.hasDiagnosticDraft?.();
    const kind=draft || !readRecord('actual')?'preview':'actual';
    setRecordKind(kind);
    resetResultsView('injected');
  }

  function openResult(kind,layer){
    ++recordRevision;
    setRecordKind(kind);
    resetResultsView('injected');
    if(layer){view.focusLayer=layer;query=LABELS[layer];}
    render();
  }
  function openCalendarTrial(record,layer){
    view.calendarParams=ui.storyCalendar?.params;
    saveCalendarRecord(record);
    openResult('calendar',layer);
  }

  async function runPreview(silent = false) {
    if (previewing) {queuedPreview=true;if(!silent)stale[recordKind]=true;return false;}
    const revision=recordRevision;
    const calendar=recordKind==='calendar' && (view.calendarParams || ui.storyCalendar?.trial);
    if(recordKind==='calendar' && !calendar)setRecordKind('preview');
    stale[calendar?'calendar':'preview']=false;
    previewing = recordKind; render();
    try {
      if(calendar){
        const active=ui.storyCalendar?.trial && ui.storyCalendar.params===view.calendarParams;
        if(!active && view.calendarParams?.state){
          refreshTrialSelection(view.calendarParams,resolveWorldCalendar(ui.engine.data,view.calendarParams.placeId));
        }
        const record=active ? await ui.storyCalendar.resolveFullTrial({forceRefresh:true})
          : await session.preview(undefined,{calendarTrial:{...view.calendarParams,includeBodies:true}});
        if(!record || revision!==recordRevision)return false;
        saveCalendarRecord(record);
        if(!silent)ui.notify('日历沙盘试算已更新');
        return true;
      }
      const result=await session.preview();
      if(revision!==recordRevision || result===null)return false;
      setRecordKind('preview');
      if (!silent) ui.notify('当前聊天预览已更新，上一轮实际记录保留');
      return true;
    } catch (error) { if(revision===recordRevision)ui.notify('诊断预览未完成：' + (error.message || error), 'error'); return false; } finally {
      previewing = false;
      if(!suspended)render();
      if(queuedPreview){queuedPreview=false;onShow();}
    }
  }

  function onShow() {
    if(suspended || recordKind==='actual')return;
    if(stale[recordKind] || recordKind==='preview' && (!readRecord('preview') || session.runtime.diagnosticPreviewChanged?.()))
      void runPreview(true);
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

  function expandOutcome(control,open){
    const key=control.dataset.ljDiagToggle;
    if(open)opened.add(key);else opened.delete(key);
    control.setAttribute('aria-expanded',String(open));
    control.closest('article').querySelector('.lj-outcome-detail').hidden=!open;
  }

  // LJ-R75-TRIAL-FOCUS: reveal the exact result once, without changing filters or result order.
  function focusMaterial(target,record){
    const ids=new Set(target.ids);
    const data=rowData(currentRecord()),hits=data.filter(row=>row.status==='injected');
    let index=target.fragment?hits.findIndex(row=>row.fragmentId===target.fragment.id && ids.has(row.id)):-1;
    if(index<0)index=hits.findIndex(row=>ids.has(row.id));
    if(index<0){
      if(record.packageIds?.some(id=>ids.has(id)) || !probe.focusMaterial(target.origin))return;
      probing=true;probeScroll=0;render();
      return;
    }
    if(index>=visibleLimit){
      const start=visibleLimit;
      visibleLimit=index+1;
      renderResults(currentRecord(),undefined,data,start);
    }
    const row=main.querySelector(`[data-diag-row-id="${CSS.escape(hits[index].id)}"]`);
    if(!row)return;
    const title=row.querySelector('[data-lj-diag-toggle]');
    expandOutcome(title,true);
    row.scrollIntoView({block:'center'});
    scroll=scroller().scrollTop;
    title.focus({preventScroll:true});
    pulseCue(row);
  }

  async function action(event) {
    const control=event.target.closest('[data-lj-probe],[data-lj-diag-toggle]');
    if(control){
      if(control.dataset.ljDiagToggle){
        expandOutcome(control,!opened.has(control.dataset.ljDiagToggle));
      }else if(control.dataset.ljProbe==='back'){
        probing=false;probe.reset();render();
        main.querySelector('[data-lj-diag-action="probe"]')?.focus({preventScroll:true});
      }else{
        try{await probe.action(control);}catch(error){ui.notify(error.message,'error');}
      }
      return;
    }
    const target = event.target.closest('[data-lj-diag-record],[data-lj-diag-tab],[data-lj-diag-filter],[data-lj-diag-action],[data-lj-diag-package],[data-lj-diag-settings],[data-lj-diag-clear],[data-lj-diag-fix],[data-lj-diag-place],[data-lj-diag-group]');
    if (!target) return;
    if(tab==='results'){
      const top=scroller()?.scrollTop;
      if(top!=null){if(probing)probeScroll=top;else scroll=top;}
    }
    try {
      if (target.dataset.ljDiagRecord) {
        if (ui.reader?.isOpen?.() && !(await ui.reader.close())) return;
        if (recordKind !== target.dataset.ljDiagRecord) { ++recordRevision; visibleLimit = FIRST_ROWS; expandedRawRecord = null; }
        setRecordKind(target.dataset.ljDiagRecord);
        render();
        onShow();
      }
      else if (target.dataset.ljDiagTab) {
        if (target.dataset.ljDiagTab !== tab && ui.reader?.isOpen?.() && !(await ui.reader.close())) return;
        tab = target.dataset.ljDiagTab;
        render();
      }
      else if(target.dataset.ljDiagAction==='probe'){
        probing=true;probeScroll=0;render();main.querySelector('[data-lj-probe-query]')?.focus();
      }
      else if (target.dataset.ljDiagFilter) { scroll=0;filter = target.dataset.ljDiagFilter; visibleLimit = FIRST_ROWS; render(); }
      else if (target.dataset.ljDiagAction === 'preview') { const ok = await runPreview(false); if (ok) flashActionFeedback(target, '✓ 已更新', 760); }
      else if (target.dataset.ljDiagAction === 'copy-prompt') { await copyPrompt(); if (currentRecord()?.prompt) flashActionFeedback(target, '✓ 已复制'); }
      else if (target.dataset.ljDiagAction === 'copy') { await copyReport(); if (currentRecord()) flashActionFeedback(target, '✓ 已复制'); }
      else if (target.dataset.ljDiagAction === 'copy-page') { await copyText(readingText(currentRecord()), tab === 'prompt' ? '已复制注入提示词全文' : '已复制原始诊断 JSON'); flashActionFeedback(target, '✓ 已复制'); }
      else if (target.dataset.ljDiagAction === 'expand-raw' || target.dataset.ljDiagAction === 'collapse-raw') {
        const expand = target.dataset.ljDiagAction === 'expand-raw';
        expandedRawRecord = expand ? currentRecord() : null; render();
        main.querySelector(`[data-lj-diag-action="${expand ? 'collapse-raw' : 'expand-raw'}"]`)?.focus({preventScroll:true});
      }
      else if (target.dataset.ljDiagAction === 'more') {
        const start = visibleLimit; visibleLimit += MORE_ROWS;
        const record = currentRecord(); renderResults(record, placeReading(record), rowData(record), start);
        if (event.detail === 0) main.querySelectorAll('.lj-outcome')[start]?.querySelector('button')?.focus();
      }
      else if (target.dataset.ljDiagClear !== undefined) { view.focusLayer=null;query = ''; visibleLimit = FIRST_ROWS; scroll=0;renderResults(currentRecord(),undefined,undefined,null,true); main.querySelector('[data-lj-diag-query]')?.focus(); }
      else if (target.dataset.ljDiagPlace) {
        const pid = target.dataset.ljDiagPlace;
        const entity = await catalog.resolve?.(pid) || catalog.get?.(pid) || { id: pid, name: pid };
        const mode=target.dataset.diagDestination, simple=interfaceMode(ui)==='simple';
        if (!(await ui.locateRegion(entity)) || !mode) return;
        if(mode==='hidden') focusControl('[data-action="browse-hidden"]');
        else if(mode==='admin') focusControl('[data-action="browse-admin-switch"]');
        else if(mode==='switch') {
          focusControl('[data-action="browse-own-body-switch"]');
        } else if(mode==='edit') await ui.placeEditor.open(entity,{tab:'text'});
        // LJ-PILOT-BINDING-TARGET · 不可增删挂接的对象，在详情定位这条来源和停启键。
        else if(mode==='binding' && !simple && placeEditPermissions(entity,entity.userCreated || Object.hasOwn(ui.bridge.store.read()?.placeEdits?.created || {},pid)).structure) {
          await ui.placeEditor.open(entity, { tab: 'bindings' });
          const cat=target.dataset.diagCategory;
          focusControl(cat ? `:is([data-pm-action="toggle"],[data-pm-action="toggle-auto"])[data-id="${CSS.escape(cat)}"]` : '.lj-material-linked.is-paused [data-pm-action="toggle"]');
        } else if(mode==='exclusive-switch') {
          focusControl(`[data-exclusive-action="toggle"][data-entry-id="${CSS.escape(target.dataset.diagEntry)}"]`) || focusControl(`[data-exclusive-entry="${CSS.escape(target.dataset.diagEntry)}"]`);
        } else if(mode==='exclusive-edit' && !simple) {
          focusControl(`[data-exclusive-action="edit"][data-entry-id="${CSS.escape(target.dataset.diagEntry)}"]`)?.click();
        } else if(mode==='binding') {
          const row=`[data-binding-category="${CSS.escape(target.dataset.diagCategory || '')}"]`;
          focusControl(row+' :is([data-action="browse-toggle-manual-bind"],[data-action="browse-toggle-auto-bind"])') ||
            focusControl(row) || focusControl('.lj-detail-bindings-card');
        } else if(mode==='exclusive' || mode==='exclusive-edit') {
          focusControl(`[data-exclusive-entry="${CSS.escape(target.dataset.diagEntry)}"]`);
        } else focusControl('.lj-inline-prose-card');
      }
      else if (target.dataset.ljDiagGroup) {
        const group=target.dataset.ljDiagGroup;
        const slice=group.startsWith(scopePrefix)?group.slice(scopePrefix.length):null;
        if (await ui.locateMaterialNode(slice || group)) {
          focusMaterialSwitch(slice);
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
        else if (await ui.locateMaterialNode(item.id) && mode === 'material-switch') focusMaterialSwitch(item.id);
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
          await ui.openSettings('expansion');
          focusControl(`[data-place-expansion="${CSS.escape(target.dataset.diagControl)}"]`);
        } else if (sec === 'common') {
          await ui.openSettings('common');
          if(target.dataset.diagControl)focusControl(`[data-settings-common="${CSS.escape(target.dataset.diagControl)}"]`);
        }
        else await ui.openSettings('reading', sec==='reading'?undefined:sec);
      }
    } catch (error) {
      const status = document.getElementById('diagCopyStatus');
      if (status && target.dataset.ljDiagAction?.startsWith('copy')) status.textContent = '复制未完成，可在原始 JSON 页选择文字复制。';
      ui.notify(error.message || String(error), 'error');
    }
  }
  function focusMaterialSwitch(id) {
    if (id && focusControl(`.lj-mat-card[data-package-id="${CSS.escape(id)}"] [data-material-toggle]`)) return;
    focusControl('.lj-mat-head [data-material-toggle]') || focusControl('#pkg10CurrentSwitch,#packageCurrentSwitch');
  }
  function focusControl(selector){
    const node=[...document.querySelectorAll(selector)].find(el=>el.getClientRects().length);
    if(node){
      node.scrollIntoView({block:'nearest'});
      node.focus({preventScroll:true});
      pulseCue(node,'lj-purpose-target',1600);
    }
    return node;
  }

  page.addEventListener('click', action);
  page.addEventListener('toggle',event=>{
    const box=event.target;
    if(box.classList?.contains('lj-other-scopes') && box.open && !box.querySelector('section'))box.insertAdjacentHTML('beforeend',currentScopeHtml());
  },true);
  page.addEventListener('scroll',event=>{
    if(event.target.matches?.('[data-lj-diag-list]'))scroll=event.target.scrollTop;
    if(event.target.matches?.('.lj-diag-probe-scroll'))probeScroll=event.target.scrollTop;
  },true);
  function queryChanged(event) {
    if(composing || event.isComposing)return;
    if(event.target.matches('[data-lj-probe-query]')){probe.input(event.target);return;}
    if (!event.target.matches('[data-lj-diag-query]') || query===event.target.value) return;
    visibleLimit=FIRST_ROWS;view.focusLayer=null;scroll=0;query=event.target.value;
    renderResults(currentRecord(),undefined,undefined,null,true);
  }
  page.addEventListener('compositionstart',()=>{composing=true;});
  page.addEventListener('compositionend',event=>{composing=false;queryChanged(event);});
  page.addEventListener('input',queryChanged);
  if (renderInitially) render();

  return {
    render,
    prepareTopNavResults, suspendLayout, activateLayout,
    settingsChanged(visible){
      view.changedAt=Date.now();
      stale.preview=true;
      stale.calendar=ui.savedRevision==null || view.calendarParams?.revision!==ui.savedRevision;
      if(!visible || recordKind==='calendar' && !stale.calendar)return;
      if(recordKind==='actual'){render();return;}
      if(previewing)queuedPreview=true;else void runPreview(true);
    },
    openCalendarTrial,
    focusMaterial,
    openActual:()=>openResult('actual'),
    openChatPreview:layer=>openResult('preview',layer),
    onShow,
    async refreshPreviewOnReturn({ifChanged=false}={}) {
      if(recordKind==='actual' || ifChanged && (previewing || !stale[recordKind]))return true;
      const ok = await runPreview(true);
      if (ok) ui.notify('已返回诊断并按最新修改重跑预览');
      return ok;
    },
  };
}
