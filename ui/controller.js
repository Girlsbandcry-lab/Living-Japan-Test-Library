import { editPlaceMarks } from '../src/personal-place-aliases.js';
import {acknowledge} from './guide-feedback.js';
import { $, $$, esc, ask, status, applyTheme, flashActionFeedback } from './dom.js';
import {jumpLabel} from './jump-label.js';
import { ambiguousAreaMessage } from './diagnostic-reasons.js';
import { createStoryCalendar, calendarControls } from './story-calendar.js';
import {weatherLabels as PEEK_WEATHER} from '../src/gregorian-preset.js';
import { canEditRegionCalendar,openRealmCalendarEditor } from './realm-calendar-editor.js';
import {calendarPlaceLabel} from '../src/calendar-scopes.js';
import {calendarSeasonLabel} from '../src/calendar-seasons.js';
import { createHeaderQuickControls } from './header-quick-controls.js';
import { createReader } from './reader.js';
import { mountBrowser } from './browse.js';
import { mountMaterials } from './materials.js';
import { mountSettings } from './settings.js';
import { mountDiagnostics } from './diagnostics.js';
import { mountMap } from './map.js';
import { mountGuide } from './guide.js';
import { createMaterialEditor } from './material-editor.js';
import { injectionName, qualifiedInjectionName, prepareInjectionPlace } from '../src/injection-names.js';
import { mountUpdateIndicator } from './update-indicator.js';
import { createPlaceEditor } from './place-editor.js';
import { requestLeavePlaceExclusiveModal } from '../src/place-exclusive-entries.js';
import { createPlaceMaterialNavigation } from './place-material-navigation.js';
import { createContextReturn } from './context-return.js';
import { isHiddenPlace, hiddenPlaceId } from '../src/place-hidden.js';
import { readThemePreference } from '../src/ui-preferences.js';
import { mountTextareaHeights } from './textarea-heights.js';
import {chooseTrialPlace} from './material-trial-place.js';
import {trialSelection} from './material-trial.js';
import { interfaceMode, showInterfaceMode, changeInterfaceMode } from './interface-mode.js';
import { resumeLocalWorkPanel } from './local-work-list.js';

// LJ-EXT-VIEW: the approved three layouts share the same live state and operations.
const bridge=parent.LivingJapanBridge, layout=window.frameElement?.dataset.layout || document.body.dataset.layout;
document.body.dataset.windowLayout = window.frameElement?.dataset.windowLayout || layout;
const pageIds={map:'ljMapPage',region:'ljLocationsPage',package:'ljPackagesPage',diagnostic:'ljDiagnosticsPage',settings:'ljSettingsPage'};
const pageLabels={'地图':'map','地点':'region','地区':'region','资料':'package','词条':'package','检查':'diagnostic','诊断':'diagnostic'};
const layoutButton='button[title^="切换横版"],button[title="切换到横版"]';
// LJ-PLACE-READER-RETURN-20261119: resume the originating reader and scrolling context after a place edit.
const readerScrollTargets = {
  map: '#mapFeed,.related-list7,#mapFullRelated7 .lj-related-page-list,#fullMapRelated .lj-related-page-list,[data-dock-related],[data-map-search-list]',
  diagnostic: '#check11Content .check11-list,#check11Content pre,#diagScroll,[data-lj-diag-list]',
  region: '#loc10List,.loc10-admin,.loc10-listpane,.loc10-detailpane,.region-list-scroll,#regionTree',
  package: '#pkg10List,.pkg10-list,.package-scroll',
  settings: '.set12-scroll,.settings-scroll'
};

function captureSessionViewMemory(state) {
  const page = state.page || 'map';
  const settingsTab = document.querySelector('[data-lj-settings-tab][aria-pressed="true"]')?.dataset.ljSettingsTab
    || document.querySelector('#ljSettingsPage .set12-tabs button.on,[data-page-root="settings"] .section-tabs button.on')?.dataset.ljSettingsTab
    || state.sessionViewMemory?.settingsTab || null;
  const diagnosticTab = document.querySelector('[data-lj-diag-tab][aria-selected="true"],.check11-tabs button.on,[data-page-root="diagnostic"] .section-tabs button.on')?.dataset.ljDiagTab
    || state.sessionViewMemory?.diagnosticTab || null;
  const scrolls = {};
  for (const [key, selector] of Object.entries(readerScrollTargets)) {
    const entries = $$(selector).map((node, index) => ({
      id: node.id || '',
      className: typeof node.className === 'string' ? node.className.split(/\s+/)[0] || '' : '',
      index,
      left: node.scrollLeft || 0,
      top: node.scrollTop || 0,
    })).filter(item => item.left > 0 || item.top > 0);
    if (entries.length) scrolls[key] = entries;
    else if (state.sessionViewMemory?.scrolls?.[key] && key !== page) scrolls[key] = state.sessionViewMemory.scrolls[key];
  }
  state.sessionViewMemory = { page, settingsTab, diagnosticTab, scrolls };
}

function restoreSessionScrollMemory(state, page = state.page) {
  const saved = state.sessionViewMemory?.scrolls?.[page];
  const selector = readerScrollTargets[page];
  if (!saved?.length || !selector) return;
  const apply = () => {
    const nodes = $$(selector);
    for (const item of saved) {
      const match = (item.id && nodes.find(n => n.id === item.id))
        || (item.className && nodes.find(n => typeof n.className === 'string' && n.className.split(/\s+/)[0] === item.className))
        || nodes[item.index];
      if (match) {
        match.scrollLeft = item.left;
        match.scrollTop = item.top;
      }
    }
  };
  apply();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(apply);
}
// LJ-PAGE-NAV-SELECTION-20261102: all layouts expose the same current-page state, independent of hover and focus.
function renderPageNavigation(page){
  for(const button of $$('.nav7 button,.top .nav [data-go]')){
    const active=(button.dataset.go||pageLabels[button.textContent.trim()])===page;
    button.classList.toggle('on',active);button.classList.toggle('active',active);
    if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
  }
  for(const button of $$('#settingsButton,.tools7 button[title="设置"]')){
    const active=page==='settings';
    button.classList.toggle('on',active);button.classList.toggle('active',active);
    if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
  }
}

function mountHeaderControls() {
  if (layout !== 'desktop') return;
  for (const tools of $$('.top7 .tools7')) {
    if (tools.querySelector('.lj-mode-seg')) continue;
    const scan = tools.querySelector('.lj-injection-pair');
    let anchor = scan;
    if (scan) {
      const peek = document.createElement('button');
      peek.type = 'button';
      peek.className = 'lj-story-peek-btn';
      peek.dataset.storyPeekToggle = 'true';
      peek.setAttribute('aria-expanded', 'false');
      peek.title = '打开故事小日历，查看日期、天气与近期活动';
      peek.setAttribute('aria-label', '打开故事小日历');
      peek.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v5m10-5v5M3 10h18"/></svg><span>日历 ▾</span>';
      scan.after(peek);
      anchor = peek;
    }
    const seg = document.createElement('div');
    seg.className = 'lj-mode-seg';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', '界面模式');
    seg.innerHTML =
      '<button type="button" data-mode-switch="simple" title="用户模式：隐藏建库与编辑入口，清爽游玩">用户</button>' +
      '<button type="button" data-mode-switch="author" title="作者模式：完整显示新建、编辑与挂接入口">作者</button>';
    if (anchor) anchor.after(seg);
    else tools.prepend(seg);

    const wbBtn = document.createElement('button');
    wbBtn.type = 'button';
    wbBtn.className = 'lj-workbench-entry-btn';
    wbBtn.dataset.workbenchOpen = 'true';
    wbBtn.title = '打开独立作者制作台（全屏/同屏建库与一键打包作品）';
    wbBtn.setAttribute('aria-label', '打开独立作者制作台');
    wbBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg><span>制作台</span>';
    seg.after(wbBtn);
  }
}

let modules={}, refreshing=false, selectionRequest=0, readerRequest=0;
function notify(message,type='',target,caption=message){
  if(type!=='error' && target?.isConnected && target.getClientRects().length){
    acknowledge(target,caption);
  }else{
    status(message,type);
    if(!type && caption==='已保存')document.getElementById('ljRuntimeStatus')?.classList.add('lj-save-receipt');
  }
}
const ui={bridge,layout,state:bridge.state,esc,ask,notify,
  get engine(){return bridge.session.engine;},
  get savedRevision(){return seenRevision;},
  getEntityForPackage(id){
    const p=ui.engine.data.packages.find(x=>x.id===id);if(!p)return null;
    if(p.materialFragmentId)return {id:`fragment:${p.materialFragmentId}`,name:p.displayName,packageIds:[id],materialFragmentId:p.materialFragmentId,type:ui.engine.data.materialLibrary?.fragments[p.materialFragmentId]?.ownBody?'词条正文':'词条片段',adminPath:[],adminNodes:[]};
    const known=bridge.catalog.get(p.placeId);if(known)return known;
    const custom=Object.values(bridge.store.read().customSlots).find(s=>'LJ_USER_'+encodeURIComponent(s.id)===id);
    return {id:custom?.entityId||p.placeId||`package:${id}`,legacyPlaceId:p.placeId,name:custom?.name||p.displayName,packageIds:[id],adminPath:custom?.adminPath||[],adminNodes:custom?.adminNodes||[],coordinates:custom?.coordinates||null,regionCode:custom?.regionCode||null,type:custom?.type||p.channel||'词条'};
  },
  async returnToDiagnosticPreview(){
    if(!(await ui.showPage('diagnostic')))return false;
    await modules.diagnostic?.refreshPreviewOnReturn?.({ifChanged:true});
    return true;
  },
  captureSessionMemory(){captureSessionViewMemory(ui.state);},
  restoreSessionScroll(page){restoreSessionScrollMemory(ui.state,page);},
  syncStoryPeek(){syncStoryPeekButtons();},
  async showPage(page,{ keepPlaceDraft = false, fromTopNav = false, locating = false, settingsTab, calendarTrial, chatPreview = false, actualRecord = false, diagnosticLayer } = {}){
    page=({locations:'region',packages:'package',check:'diagnostic'})[page]||page;
    if(!pageIds[page])return false;
    if((ui.state.castPlacePick || ui.state.castScopePick) && !['map','region'].includes(page))return false;
    const syncRegionSelection = fromTopNav && page === 'region' && ui.state.page !== 'region' && !keepPlaceDraft && !ui.state.placeEditor && ui.state.selected?.id && !ui.state.selected.browseOnly && ui.state.browser?.selectedId !== ui.state.selected.id;
    // A top-nav return from a borrowed material page uses the same draft-preserving path as its back bar.
    if(fromTopNav && page==='region' && ui.state.page==='package' && ui.canReturnToPlace?.()) return ui.returnToPlace();
    if(ui.leaveRailLineEditor&&!(await ui.leaveRailLineEditor()))return false;
    if(page!=='region' && await ui.regionGroups?.leave()===false)return false;
    if(await ui.materialEditor?.leave?.()===false || !(await ui.reader.leave()))return false;
    if(page!==ui.state.page&&!keepPlaceDraft&&ui.state.placeEditor&&!(await ui.placeEditor.requestLeave()))return false;
    if(ui.state.page==='settings'&&page!=='settings'&&modules.settings.requestLeave&&!(await modules.settings.requestLeave()))return false;
    if(page!=='map' && modules.map?.isLivingAreaDrawing?.()) await modules.map.cancelLivingAreaDraw({returnToSource:false});
    const freshDiagnostic=fromTopNav && page==='diagnostic' && ui.state.page!==page && !calendarTrial && !chatPreview;
    if(fromTopNav){
      if(freshDiagnostic)modules.diagnostic.prepareTopNavResults();
      ui.clearContextReturn?.();
      if(page!=='package'&&ui.state.placeMaterialReturn)delete ui.state.placeMaterialReturn;
    }
    ui.headerQuick?.close();
    closeStoryPeek(Boolean(calendarTrial));
    ui.reader.suspend();
    if(ui.state.page==='map'&&page!=='map')modules.map?.focusIntent();
    ui.placeEditor?.suspend();
    ui.captureSessionMemory?.();
    ui.state.page=page;
    const ok = await ui.displayPage(page, settingsTab, calendarTrial, chatPreview, syncRegionSelection, actualRecord, diagnosticLayer);
    ui.syncStoryPeek?.();
    // LJ-PILOT-LOCATE · 定位和筛选自带目的地，普通切页才沿用上次滚动。
    if (ok && !locating && !freshDiagnostic && !settingsTab && !calendarTrial && !chatPreview && !actualRecord && !syncRegionSelection) ui.restoreSessionScroll?.(page);
    return ok;
  },
  async displayPage(page, settingsTab, calendarTrial, chatPreview, syncRegionSelection = false, actualRecord = false, diagnosticLayer){
    modules.map?.setPageVisible?.(page === 'map');
    if(page!=='region')modules.region?.refreshBreadcrumbs?.();
    if(layout==='desktop')for(const [key,id]of Object.entries(pageIds))$('#'+id).hidden=key!==page;
    else{$$('[data-page-root]').forEach(n=>{const active=n.dataset.pageRoot===page;n.hidden=!active;n.classList.toggle('active',active);});$$('[data-go]').forEach(n=>n.classList.toggle('active',n.dataset.go===page));}
    if(page==='region')modules.region?.refreshBreadcrumbs?.();
    renderPageNavigation(page);
    ui.renderContextReturn?.();
    if(page==='settings'&&settingsTab)modules.settings.openTab(settingsTab);
    else if(page==='diagnostic'&&actualRecord)modules.diagnostic.openActual();
    else if(page==='diagnostic'&&calendarTrial)modules.diagnostic.openCalendarTrial(calendarTrial,diagnosticLayer);
    else if(page==='diagnostic'&&chatPreview)modules.diagnostic.openChatPreview(diagnosticLayer);
    else if (syncRegionSelection) {
      if (!(await modules.region?.locate?.(ui.state.selected, {silentNotFound:true}))) await modules.region?.render?.();
    } else await modules[page]?.render?.();
    if(page==='diagnostic')modules.diagnostic?.onShow?.();
    modules.map?.renderBrandControl();ui.placeEditor?.render();
    ui.renderContextReturn?.();
    return true;
  },
  readerReturnContext(entity,packageId,view){
    const page=ui.state.page, selector=readerScrollTargets[page];
    const rowSelector = page==='diagnostic' && packageId ? `[data-lj-diag-package="${CSS.escape(packageId)}"]`
      : page==='region' ? `[data-entity-row="${CSS.escape(entity.id)}"]` : null;
    const row = rowSelector && $(rowSelector);
    return { page, entity, packageId, view, scroll: selector ? $$(selector).map(node=>[node.scrollLeft,node.scrollTop]) : [],
      ...(row ? {rowSelector,rowTop:row.getBoundingClientRect().top} : {}) };
  },
  async restorePlaceReader(context,{id,removed=false}={}){
    if(!(await ui.showPage(context.page)))return false;
    if(!removed){
      const entity=id?await bridge.catalog.resolve(id,{regionCode:context.entity.regionCode||ui.state.regionCode})||context.entity:context.entity;
      if(!(await ui.reader.open(entity,context.packageId,false,context.view)))return false;
    }
    const selector=readerScrollTargets[context.page];
    if(selector){
      const containers=$$(selector);
      containers.forEach((node,index)=>{const position=context.scroll[index];if(position)[node.scrollLeft,node.scrollTop]=position;});
      const row=context.rowSelector && $(context.rowSelector);
      const owner=row && containers.findLast(node=>node.contains(row) && node.scrollHeight>node.clientHeight);
      if(owner)owner.scrollTop+=row.getBoundingClientRect().top-context.rowTop;
    }
    return true;
  },
  async locateMaterial(entity,packageId,editing=false){
    const sourcePage=ui.state.page;
    const keepPlaceDraft=sourcePage==='diagnostic' && ui.canReturnToPlace?.();
    const origin=ui.reader.returnContext();
    let opened=false;
    try {
      if(!(await modules.package.locate(packageId,{editing,keepPlaceDraft})))return false;
      if(sourcePage&&sourcePage!=='package'&&!keepPlaceDraft){
        ui.pushContextReturn?.({
          sourcePage,
          activeOnPage:'package',
          label:sourcePage==='diagnostic'?'返回诊断':`返回${sourcePage==='map'?'地图':'地区'}：${entity?.name||''}`,
          note:sourcePage==='diagnostic'?(ui.state.diagnosticUi?.recordKind==='actual'?'保留上轮记录':'按最新设置复验'):'跨页查看词条',
          onReturn:async()=>sourcePage==='diagnostic'?ui.returnToDiagnosticPreview():ui.showPage(sourcePage),
        });
      }
      opened=true;return true;
    } finally { if(!opened&&origin&&!ui.reader.isOpen())await ui.restorePlaceReader(origin); }
  },
  async locateMaterialNode(id,options){
    const sourcePage=ui.state.page;
    if(sourcePage==='diagnostic' && ui.canReturnToPlace?.())options={...options,keepPlaceDraft:true};
    const ok=await modules.package.locate(id,options);
    if(ok&&sourcePage&&sourcePage!=='package'&&!(options?.keepPlaceDraft&&ui.canReturnToPlace?.())){
      ui.pushContextReturn?.({
        sourcePage,
        activeOnPage:'package',
        label:sourcePage==='diagnostic'?'返回诊断':`返回${sourcePage==='map'?'地图':'地区'}`,
        note:sourcePage==='diagnostic'?(ui.state.diagnosticUi?.recordKind==='actual'?'保留上轮记录':'按最新设置复验'):'跨页定位词条',
        onReturn:async()=>sourcePage==='diagnostic'?ui.returnToDiagnosticPreview():ui.showPage(sourcePage),
      });
    }
    return ok;
  },
  // LJ-READER-REGION-20261119: leave the selected place list in the foreground.
  async locateRegion(entity,options={}){
    if(!entity)return false;
    const sourcePage=ui.state.page;
    const located=await bridge.catalog.resolve(entity.id,{regionCode:entity.regionCode||ui.state.regionCode})||entity;
    const origin=ui.reader.returnContext();
    let found=false;
    try {
      found=await modules.region.locate(located,{...options,openPage:true});
      if(found&&sourcePage&&sourcePage!=='region'){
        ui.pushContextReturn?.({
          sourcePage,
          activeOnPage:'region',
          label:sourcePage==='diagnostic'?'返回诊断':`返回${sourcePage==='map'?'地图':'词条'}：${located?.name||located?.label||''}`,
          note:sourcePage==='diagnostic'?(ui.state.diagnosticUi?.recordKind==='actual'?'保留上轮记录':'按最新设置复验'):'原页状态已保留',
          onReturn:async()=>sourcePage==='diagnostic'?ui.returnToDiagnosticPreview():ui.showPage(sourcePage),
        });
      }
      return found;
    }
    finally { if(!found&&origin&&!ui.reader.isOpen())await ui.restorePlaceReader(origin); }
  },
  async openSettings(tab='reading',channel){
    const sourcePage=ui.state.page;
    if(ui.state.page!=='settings'&&!(await ui.showPage('settings')))return false;
    modules.settings.openTab(tab,channel);
    if(sourcePage&&sourcePage!=='settings'){
      ui.pushContextReturn?.({
        sourcePage,
        activeOnPage:'settings',
        label:sourcePage==='diagnostic'?'返回诊断':`返回${({map:'地图',region:'地区',package:'词条'})[sourcePage]||'上一页'}`,
        note:sourcePage==='diagnostic'?(ui.state.diagnosticUi?.recordKind==='actual'?'保留上轮记录':'按最新设置复验'):tab==='slots'?'设好常用地点后一键回图':'设置修改保存后可原路返回',
        onReturn:async()=>sourcePage==='diagnostic'?ui.returnToDiagnosticPreview():ui.showPage(sourcePage),
      });
    }
    return true;
  },
  async selectEntity(entity,options={},mapFocusTicket){
    const ticket=++selectionRequest;if(!entity)return;
    const focusTicket=mapFocusTicket??modules.map?.focusIntent(entity.id);
    if(options.showMap){
      if(!(await ui.showPage('map')) || ticket!==selectionRequest)return;
      modules.map?.clearSearch();
    }
    if(entity.canonicalIndexOnly)entity=await bridge.catalog.resolve(entity.id,{regionCode:entity.regionCode})||entity;
    await bridge.session.ensureSummaries?.([entity]);
    if(ticket!==selectionRequest||modules.map&&!modules.map.focusCurrent(focusTicket))return;
    ui.state.selected=entity;ui.state.selectedId=entity.id;await modules.map?.select?.(entity,{...options,focusTicket});
    ui.renderContextReturn?.();
  },
  async openReader(entity,packageId,editing=false){const ticket=++readerRequest;if(!entity&&packageId)entity=ui.getEntityForPackage(packageId);if(entity?.canonicalIndexOnly)entity=await bridge.catalog.resolve(entity.id,{regionCode:entity.regionCode})||entity;if(ticket!==readerRequest)return false;return entity?ui.reader.open(entity,packageId,editing):false;},
  async append(entity, triggerNode = null){
    try { entity=await prepareInjectionPlace(entity,bridge.catalog); }
    catch(error) { ui.notify(error.message || '地点上级读取失败','error'); return; }
    const name=injectionName(entity,ui.engine.data);if(!name)return;
    const label=qualifiedInjectionName(entity,ui.engine.data,name),result=bridge.append(label,entity);
    const message=label===name&&entity?.type!=='行政区'?'名称已追加，未附带行政区':'名称已追加到输入框';
    if(result?.ok && triggerNode){
      const compact=triggerNode.classList.contains('lj-hud-pill')||Boolean(triggerNode.closest('.lj-inline-search-actions,.lj-related-actions,.map-search-actions7'));
      flashActionFeedback(triggerNode, compact ? '✓ 已加' : '✓ 已追加');
    }
    ui.notify(result?.ok?message:result?.error||'没有找到聊天输入框',result?.ok?'':'error');return result;
  },
  async beginPositionPick(position){await modules.map.beginPositionPick(position);},
  async locateSavedPlace(id){const entity=await bridge.catalog.resolve(id,{regionCode:ui.state.regionCode});if(!entity)return;if(!(await ui.showPage('region',{locating:true})))return;await modules.region.locate(entity);},
  async setPlaceHidden(entity,value){await editPlaceMarks(bridge,entity.id,'hidden',data=>{const ids=data.livingJapanSettings.hiddenPlaceIds||[];data.livingJapanSettings.hiddenPlaceIds=value?[...new Set([...ids,hiddenPlaceId(entity,ui.engine.data)])]:ids.filter(id=>!isHiddenPlace(entity,[id],ui.engine.data));});await ui.refresh();},
  async refresh(){if(refreshing)return;refreshing=true;try{await bridge.session.refresh();renderTools();await modules[ui.state.page]?.render?.();ui.placeEditor?.render();ui.renderContextReturn?.();}finally{refreshing=false;}},
};

let warmedMap;
const hostFrame = window.frameElement;
const secondaryLayout = Boolean(hostFrame?.hidden || hostFrame?.dataset.warmPrepared);
const nextLayoutSignal = () => new Promise(resolve=>window.addEventListener('living-japan-layout-active',resolve,{once:true}));
if (hostFrame?.hidden) {
  // A display:none document does not request its map labels' fonts until it first becomes visible.
  if (document.fonts) void Promise.allSettled(['400 12px "LJ Sans"','700 12px "LJ Sans"','400 12px "LJ Serif"','700 12px "LJ Serif"'].map(font=>document.fonts.load(font)));
  while (hostFrame.hidden && !hostFrame.dataset.warming) await nextLayoutSignal();
  if (hostFrame.hidden && hostFrame.dataset.warming) {
    const saved = bridge.state;
    const scratch = { ...saved, mapView: structuredClone(saved.mapView), mapUi: structuredClone(saved.mapUi) };
    warmedMap = mountMap(ui, scratch);
    window.addEventListener('pagehide',()=>{ if (!globalThis.LivingJapanView) {warmedMap.suspendLayout();warmedMap.destroy();} },{once:true});
    try { await warmedMap.prewarm(); } catch (error) { console.warn('[活点地图] 地图预读未完成', error); }
    warmedMap.suspendLayout();
    delete hostFrame.dataset.warming;
    while (hostFrame.hidden) await nextLayoutSignal();
    warmedMap.useLiveState();
  }
}
mountHeaderControls();
const headerQuick = ui.headerQuick = createHeaderQuickControls(ui, {
  closeCalendar: () => closeStoryPeek(),
  getQuotaDrafts: id => modules.settings?.quotaEditsForScene(id),
});
Object.assign(ui,createPlaceMaterialNavigation(ui));
Object.assign(ui,createContextReturn(ui));
ui.reader=createReader(ui);
ui.materialEditor=createMaterialEditor(ui);
ui.placeEditor=createPlaceEditor(ui);
// LJ-APPROVED-WINDOW-CLOSE-20261030: connect the confirmed narrow × control to the real leave-aware close.
for(const button of $$('.top .win button[aria-label="关闭说明"]')){button.dataset.windowClose='true';button.title='关闭';button.setAttribute('aria-label','关闭');}
const unmountWindowDrags=layout==='mobile'?[]:$$('.top7,.top').map(header=>bridge.mountWindowDrag(header));
modules.region=mountBrowser(ui);modules.package=mountMaterials(ui);
modules.settings=mountSettings(ui,{renderInitially:!secondaryLayout});
modules.diagnostic=mountDiagnostics(ui,{renderInitially:!secondaryLayout});
modules.map=warmedMap || mountMap(ui);
ui.guide=mountGuide(ui,{settings:modules.settings});

const PEEK_STOP_REASONS = {
  administrative_context_missing: '未读到对应行政区。可在同一句补区名，前后不限。',
  administrative_context_ambiguous: '行政区同名。可补上所属城市。',
  administrative_context_mismatch: '行政区与地点不符',
  newer_administrative_context: '新区阻断前文地点',
  place_administration_missing: '地点未登记归属区',
  ambiguous_named_place: '同区有多个同名地点。请补上更完整的名称。',
};
let storyPeekNode = null, storyPeekBusy = false, storyPeekAnchor = null;
let calendarContext = null, calendarOpening = 0, calendarSettings, calendarSettingsRevision;
let peekAnchorRect=null,peekParts=[],peekAnchorSize;
const storyCalendar = ui.storyCalendar = createStoryCalendar(ui, PEEK_WEATHER, renderStoryPeek);
// LJ-R79-CALENDAR-ENTRY
ui.openRegionCalendar=async (id,source)=>{
  const changed=await openRealmCalendarEditor(ui,id,undefined,source);
  if(changed && ui.state.page==='region' && ui.state.regionGroupView)ui.regionGroups.render();
  return changed;
};
ui.tryMaterial = async params=>{
  if(isStoryPeekOpen())closeStoryPeek();
  else if(storyCalendar.trial || storyCalendar.result || storyCalendar.view)storyCalendar.reset({keepParams:true});
  const trigger=$$('[data-story-peek-toggle]').find(el=>el.getClientRects().length);
  await toggleStoryPeek(trigger);
  if(!isStoryPeekOpen())return;
  const target=trialSelection(ui,params,calendarSettings,bridge.guideHost?.document || window.parent.document);
  target.origin={nodeId:params.node.id,fragmentId:params.piece?.fragment.id};
  const ticket=calendarOpening;
  await chooseTrialPlace(ui,target,calendarSettings,storyCalendar.location(calendarContext || {}).place,
    calendarContext?.restoredStoryState ?? calendarContext?.channels?.TN?.state);
  if(ticket!==calendarOpening || !isStoryPeekOpen())return;
  await startMaterialTrial(target);
};
async function startMaterialTrial(target){
  await storyCalendar.tryMaterial(target);
  target.initialTrial=storyCalendar.trial;
  if(target.inputTrial)await refreshStoryPeek(true);
}
// LJ-R75-TRIAL-BRIDGE: reuse the originating card and keep the borrowed place draft behind it.
function trialControl(origin,edit=false){
  if(!origin)return;
  const card=origin.fragmentId?'[data-slice-card="'+CSS.escape(origin.fragmentId)+'"]':'.lj-mat-head';
  const action=edit?(origin.fragmentId?'edit-slice':'edit'):'try';
  return document.querySelector('[data-material-detail="'+CSS.escape(origin.nodeId)+'"] '+card+' [data-detail-action="'+action+'"]');
}
function canRepairTrial(target){
  return target.repair && layout!=='mobile' && document.body.dataset.windowLayout!=='mobile' && Boolean(trialControl(target.origin,true));
}
function restoreTrialFocus(origin,edit=false){
  const button=trialControl(origin,edit);
  if(!button)return;
  button.scrollIntoView({block:'nearest'});
  if(edit)button.click();
  else button.focus({preventScroll:true});
}
async function openPeekDiagnostic(layer){
  const target=storyCalendar.material;
  if(!storyCalendar.trial && !storyCalendar.result){
    if(target)return;
    if(storyCalendar.view)await storyCalendar.previewLocation();
    else await refreshStoryPeek(true);
  }
  if(!isStoryPeekOpen())return;
  const trial=storyCalendar.trial;
  const record=trial?await storyCalendar.resolveFullTrial():storyCalendar.result;
  if(!isStoryPeekOpen() || !record || storyCalendar.trial!==trial || storyCalendar.material!==target)return;
  const sourcePage=ui.state.page, origin=target?.origin;
  const keepSource=['region','package'].includes(sourcePage) && Boolean(origin || trial || ui.state.placeEditor);
  const keepPlaceDraft=keepSource && Boolean(ui.canReturnToPlace?.() || sourcePage==='region' && ui.state.placeEditor);
  if(!await ui.showPage('diagnostic',{fromTopNav:!keepSource,keepPlaceDraft,calendarTrial:trial?record:null,
    chatPreview:!trial,diagnosticLayer:layer}))return;
  if(keepSource)ui.pushContextReturn({
    sourcePage,activeOnPage:'diagnostic',
    label:'返回'+(sourcePage==='package'?origin?.fragmentId?'切片':'词条':keepPlaceDraft?'地点编辑':'地区'),
    async onReturn(){
      if(!await ui.showPage(sourcePage,{keepPlaceDraft}))return false;
      if(origin && storyCalendar.material===target && storyCalendar.trial===target.initialTrial){
        storyCalendar.reset({keepParams:true});
        modules.package.refreshTrial?.();
      }
      restoreTrialFocus(origin);
      return true;
    },
  });
  if(origin && !layer)modules.diagnostic.focusMaterial(target,record);
}
function isStoryPeekOpen() { return Boolean(storyPeekNode && !storyPeekNode.hidden); }
function syncStoryPeekButtons() {
  const open = isStoryPeekOpen();
  const viewingDiagTrial = ui.state.page === 'diagnostic' && ui.state.diagnosticUi?.recordKind === 'calendar';
  for (const btn of $$('[data-story-peek-toggle]')) {
    btn.setAttribute('aria-expanded', String(open));
    btn.classList.toggle('on', open);
    const trial = Boolean(storyCalendar.trial) && (open || viewingDiagTrial);
    btn.classList.toggle('is-cal-trial',trial);
    if (!btn.classList.contains('is-narrow')) {
      const label=btn.querySelector('span'),text=trial ? '日历·沙盘中 ▾' : '日历 ▾';
      if(label.textContent!==text)label.textContent=text;
    }
    btn.setAttribute('aria-label',trial?'沙盘预览中 · 退回实况':'打开故事小日历');
  }
}
ui.syncStoryPeekButtons = syncStoryPeekButtons;
function positionStoryPeek(readAnchor=false) {
  if (!isStoryPeekOpen()) return;
  if(readAnchor || !peekAnchorRect) {
    const target=storyPeekAnchor?.isConnected ? storyPeekAnchor : document.querySelector('[data-story-peek-toggle]');
    peekAnchorRect=target?.getBoundingClientRect();
  }
  if(!peekAnchorRect || !peekAnchorRect.width && !peekAnchorRect.height)return;
  const reading=Boolean(storyPeekNode.querySelector('.lj-cal-output[open]'));
  // LJ-R18-PEEK-HEIGHT: measure the rendered card at its final width before placing it.
  const width=Math.min(reading ? (layout==='desktop' ? 540 : window.innerWidth) : 460, window.innerWidth-16);
  const maxHeight=reading ? Math.min(680,window.innerHeight-20) : window.innerHeight-16;
  const left=Math.max(8,Math.min(Math.round(peekAnchorRect.left),window.innerWidth-width-8));
  Object.assign(storyPeekNode.style,{width:width+'px',maxHeight:maxHeight+'px',left:left+'px',right:'auto'});
  const top=Math.max(8,Math.min(Math.round(peekAnchorRect.bottom+5),window.innerHeight-storyPeekNode.offsetHeight-8));
  storyPeekNode.style.top=top+'px';
}
// Keep the live controls, reader and scroll containers when only their contents or pressed states change.
function updatePeekElement(live,next) {
  if(live.isEqualNode(next))return;
  for(const a of Array.from(live.attributes))if(!next.hasAttribute(a.name))live.removeAttribute(a.name);
  for(const a of next.attributes)if(live.getAttribute(a.name)!==a.value)live.setAttribute(a.name,a.value);
  const childKey=node=>node.nodeType!==1?node.nodeName:node.localName+' '+(
    node.dataset.calDay || node.dataset.calTime || node.dataset.calMonth || node.dataset.storyPeekAction ||
    (node.hasAttribute('data-calendar-correction')?'correction':node.hasAttribute('data-calendar-overnight')?'overnight':node.classList[0]) || '');
  // Newlines between calendar sections are formatting, not positions in the list of controls.
  const indent=node=>node.nodeType===3 && !node.nodeValue.trim() && node.nodeValue.includes('\n');
  const nextContent=node=>{while(node && indent(node))node=node.nextSibling;return node;};
  let current=nextContent(live.firstChild);
  const incoming=Array.from(next.childNodes).filter(node=>!indent(node)),keys=incoming.map(childKey);
  for(let i=0;i<incoming.length;i++) {
    const fresh=incoming[i],key=keys[i];
    while(current && childKey(current)!==key && !keys.includes(childKey(current),i+1)) {
      const unused=current;current=nextContent(current.nextSibling);unused.remove();
    }
    if(!current || childKey(current)!==key){live.insertBefore(fresh,current);continue;}
    if(current.nodeType===1)updatePeekElement(current,fresh);
    else if(current.nodeValue!==fresh.nodeValue)current.nodeValue=fresh.nodeValue;
    current=nextContent(current.nextSibling);
  }
  while(current){const unused=current;current=nextContent(current.nextSibling);unused.remove();}
  if(live.matches('input[data-cal-clock]') && live.value!==next.value)live.value=next.value;
  if(live.localName==='select') {
    const selected=live.querySelector('option[selected]')?.value || '';
    if(live.value!==selected)live.value=selected;
  }
}
function renderPeekParts(parts) {
  if(!peekParts.length)storyPeekNode.innerHTML=parts.join('');
  else for(let i=0;i<parts.length;i++) {
    if(parts[i]===peekParts[i])continue;
    const template=document.createElement('template');template.innerHTML=parts[i];
    updatePeekElement(storyPeekNode.children[i],template.content.firstElementChild);
  }
  peekParts=parts;
}
function closeStoryPeek(keepTrial = false) {
  if (!storyPeekNode || storyPeekNode.hidden) return;
  storyPeekNode.hidden = true;
  storyPeekNode.replaceChildren();peekParts=[];peekAnchorRect=null;peekAnchorSize?.disconnect();
  calendarOpening++;
  calendarContext=null;
  if(!keepTrial){
    storyCalendar.reset({keepParams:true});
    modules.package.refreshTrial?.();
  }
  syncStoryPeekButtons();
}
function renderStoryPeek() {
  if (!isStoryPeekOpen()) return;
  syncStoryPeekButtons();
  if(!calendarSettings || calendarSettingsRevision!==bridge.viewRevision){
    calendarSettings=ui.engine.normalizeSettings(bridge.store.read().livingJapanSettings);
    calendarSettingsRevision=bridge.viewRevision;
  }
  const settings=calendarSettings;
  const masterOn = settings.masterEnabled !== false;
  const diag = calendarContext || {};
  const liveState = diag.restoredStoryState ?? diag.channels?.TN?.state;
  const display=storyCalendar.context(liveState,diag);
  const {state,spec,place,alternative,usingMap,view,readOnly,heading}=display;
  const date = state?.date, wk = state?.weekday;
  const seasonText=calendarSeasonLabel(date?.season,spec);
  const baseDateText = date?.month ? [date.year ? `${date.year}年` : '', spec?.months?.[date.month-1]?.name || `${date.month}月`, date.day ? `${date.day}日` : ['上旬', '中旬', '下旬'][date.monthPart] || ''].join('') : seasonText || state.stageTimeLabel || '';
  const dateText = baseDateText && wk?.label ? `${baseDateText}（${wk.label}）` : (baseDateText || wk?.label || '');
  const placeFallback=view?readOnly?'暂无适用地点，仅查看':view.path:!masterOn?'自动注入已暂停':!calendarContext?'正在读取聊天环境':ambiguousAreaMessage(diag.placeMatch) || PEEK_STOP_REASONS[diag.placeMatch?.stopReason] || '未命中具体地点';
  // LJ-PILOT-CALENDAR-SOURCE · 这里看当前来源，完整计数只跟着下方这一次的正文。
  const shown = storyCalendar.result;
  const trialLabel = shown?.diagnostics?.previewInput === 'draft' ? '草稿试算' : '聊天试算';
  const target=storyCalendar.material;
  const failed=target?.origin && (target.error || target.stop) && !storyCalendar.trial;
  const badgeText = !masterOn ? '注入暂停' : failed ? '未试算' : storyPeekBusy ? '试算中…' :
    shown ? trialLabel : calendarContext ? '当前环境' : '读取中…';
  const badgeClass = !masterOn || failed ? 'is-warn' : shown && !storyPeekBusy ? 'is-ok' : 'is-muted';

  const dateLabel=view || storyCalendar.trial?'试算日期':'故事日期';
  const scopeId=display.currentScopeId;
  const calendarEntry=canEditRegionCalendar(ui) ? ` <button type="button" class="lj-peek-place-link" data-story-peek-action="region-calendar" data-cal-scope="${esc(scopeId)}" aria-haspopup="dialog" ${!calendarContext && !storyCalendar.trial?'disabled':''}>地区与历法</button>` : '';
  const cell = (label, val) => `<div class="lj-peek-cell${val ? '' : ' is-empty'}"><dt>${label}</dt><dd>${(wk?.label && baseDateText ? esc(baseDateText) + '<span class="lj-weekday-pill">（' + esc(wk.label) + '）</span>' : esc(val || (!masterOn ? '已暂停' : view || storyCalendar.trial ? '未指定' : '未读到')))}</dd></div>`;
  const placeLabel=esc(calendarPlaceLabel(ui.engine.data,place));
  const placeHtml=place?.trialVenue?'试算·'+placeLabel:place?`<button type="button" class="lj-peek-place-link" data-story-peek-place="${esc(place.id)}" title="在地图上定位「${placeLabel}」">${jumpLabel(ui.state.page,'map','📍 '+placeLabel)}</button>`:`<span class="is-muted">${esc(placeFallback)}</span>`;
  const option=alternative && esc(calendarPlaceLabel(ui.engine.data,alternative));
  const switchPlace=alternative?`<button type="button" class="lj-cal-place-switch" data-cal-place-switch title="${usingMap?'聊天地点':'所选地点'} · ${option}">${usingMap?'回到':'试算'}「${option}」</button>`:'';

  const repair=failed && canRepairTrial(target);
  const actionText=failed ? (repair?'修改':'返回')+(target.origin.fragmentId?'本片':'词条') : '查看诊断';
  const refreshLabel=target?.word && target.fragment ? (target.inputTrial?'按片段条件试算':'按输入试算') : '试算当前聊天';
  const refresh=failed && !target.word?'':`<button type="button" class="lj-button" data-story-peek-action="refresh" ${storyPeekBusy ? 'disabled' : ''}>${storyPeekBusy ? '正在试算…' : '↻ '+refreshLabel}</button>`;
  // LJ-PAPER-CALENDAR: keep the live source visible and the exit within thumb reach.
  const back=storyCalendar.trial || view?`<div class="lj-peek-trial"><span>${storyCalendar.trial?'沙盘试算中':readOnly?'仅查看':'日历试算'}<small> · 不改聊天实况</small></span><button type="button" class="lj-cal-return lj-nav-back-accent" data-cal-return>退回实况</button></div>`:`<span class="lj-peek-badge ${badgeClass}">${esc(badgeText)}</span>`;
  renderPeekParts([
    `<header class="lj-peek-head">${heading}${back}</header>`,
    `<dl class="lj-peek-grid">${cell(dateLabel+calendarEntry,dateText)}${calendarControls(state,PEEK_WEATHER,spec,Boolean(!readOnly && (calendarContext || storyCalendar.trial)))}<div class="lj-peek-cell is-place${place ? '' : ' is-empty'}"><dt>${readOnly?'查看范围':view || usingMap || target?.place && !target.inputTrial?'试算地点':'地点'}</dt><dd>${placeHtml}${switchPlace}</dd></div></dl>`,
    storyCalendar.markup(liveState,settings,diag,display),
    `<footer class="lj-peek-foot">${refresh}<button type="button" class="lj-button ${failed && !repair?'lj-nav-back-accent':'is-accent'}" data-story-peek-action="${failed?'return-target':'diagnostic'}"${readOnly || storyCalendar.needsRefresh?' disabled':''}>${jumpLabel(ui.state.page,failed?'package':'diagnostic',actionText)}</button><button type="button" class="lj-button lj-nav-back-accent" data-story-peek-action="close" aria-label="收起故事小日历">收起</button></footer>`]);
  modules.package.refreshTrial?.();
  const loading=!calendarContext && (!storyCalendar.trial || storyCalendar.needsRefresh);
  storyPeekNode.querySelector('.lj-calendar').inert=loading;
  const views=storyPeekNode.querySelector('.lj-cal-views');
  if(views)views.inert=loading || storyPeekBusy;
  if(peekAnchorRect && window.innerWidth<=460)positionStoryPeek();
}
async function refreshStoryPeek(silent = false) {
  if (storyPeekBusy) return;
  storyPeekBusy = true;
  renderStoryPeek();
  try {
    const token=calendarOpening,trial=storyCalendar.trial,view=storyCalendar.view;
    const record=await bridge.session.preview();
    if(token!==calendarOpening || !isStoryPeekOpen() || trial!==storyCalendar.trial || view!==storyCalendar.view)return;
    calendarContext=record?.diagnostics || {};
    renderStoryPeek();
    if(!storyCalendar.material && storyCalendar.needsFocusedPreview(calendarContext))await storyCalendar.previewLocation();
    else storyCalendar.showChatPreview(record || {packageIds:[],prompt:''});
    if (!silent) ui.notify('已重算环境速览');
  } catch (err) {
    if(storyCalendar.material)storyCalendar.material.error='试算失败，请重新计算';
    if (!silent) ui.notify(err.message || String(err), 'error');
  } finally {
    storyPeekBusy = false;
    renderStoryPeek();
  }
}
// LJ-R79-TRIAL-REFRESH
async function readStoryPeekContext(afterSave=false) {
  const ticket=calendarOpening;
  const state=await bridge.session.preview(undefined,{calendarContext:true});
  if(ticket!==calendarOpening)return;
  calendarContext=state || {};
  if(storyCalendar.needsRefresh)await storyCalendar.refreshTrial(calendarContext);
  else if(afterSave && !storyCalendar.trial && storyCalendar.result)await refreshStoryPeek(true);
  else renderStoryPeek();
}
async function toggleStoryPeek(triggerBtn = null) {
  headerQuick.close();
  if (!storyPeekNode) {
    storyPeekNode = document.createElement('aside');
    storyPeekNode.className = 'lj-story-peek-pop';
    storyPeekNode.dataset.storyPeekPopover = 'true';
    storyPeekNode.setAttribute('aria-label', '故事小日历');
    storyPeekNode.hidden = true;
    storyPeekNode.addEventListener('toggle',event=>{
      if(event.target.matches('.lj-cal-output') && storyPeekNode.contains(event.target)){
        positionStoryPeek();
        storyCalendar.toggleOutput(event.target).catch(error=>ui.notify(error.message,'error'));
      }
    },true);
    document.body.append(storyPeekNode);
    const sizeChanges=new ResizeObserver(()=>positionStoryPeek());
    sizeChanges.observe(storyPeekNode,{box:'border-box'});
    peekAnchorSize=new ResizeObserver(()=>positionStoryPeek(true));
    window.addEventListener('resize', () => positionStoryPeek(true));
  }
  if (!storyPeekNode.hidden) {
    if(storyCalendar.trial || storyCalendar.view){storyCalendar.reset();renderStoryPeek();return;}
    closeStoryPeek();
    return;
  }
  storyPeekAnchor = triggerBtn || storyPeekAnchor;
  if(storyPeekAnchor)peekAnchorSize.observe(storyPeekAnchor);
  storyPeekNode.hidden = false;
  renderStoryPeek();
  positionStoryPeek(true);
  calendarOpening++;
  await readStoryPeekContext();
}

function renderTools(){
  showInterfaceMode(ui);
  const data=bridge.store.read(),settings=ui.engine.normalizeSettings(data.livingJapanSettings),prefs=data.extensionUi||{};
  applyTheme(readThemePreference(data));
  document.body.dataset.tex=prefs.paperTexture===false?'off':'on';
  headerQuick.render(settings);
  const pinned=(prefs.pinned??data.livingJapanUIPreferences?.panelPinned)!==false;
  for(const n of $$('#lockButton,.tools7 button[title^="锁定界面"]')){n.setAttribute('aria-pressed',String(pinned));n.classList.toggle('active',pinned);n.classList.toggle('on',pinned);}
  ui.renderContextReturn?.();
  renderStoryPeek();
}
async function savePreference(key,value){await bridge.store.update(data=>{data.extensionUi={...data.extensionUi,[key]:value};return data;});renderTools();}
function displayClockPresets(show,restoreFocus=false){
  const toggle=storyPeekNode?.querySelector('[data-cal-presets]');
  const menu=storyPeekNode?.querySelector('.lj-cal-presets');
  if(!toggle || !menu || menu.hidden===!show)return false;
  menu.hidden=!show;
  toggle.setAttribute('aria-expanded',String(show));
  if(show)menu.querySelector('button[aria-pressed="true"]')?.scrollIntoView({block:'nearest'});
  if(restoreFocus)toggle.focus({preventScroll:true});
  return true;
}
function dismissClockPresets(event){
  if(isStoryPeekOpen() && !event.target.closest('[data-cal-presets],.lj-cal-presets'))displayClockPresets(false);
}
document.addEventListener('focusin',dismissClockPresets);
document.addEventListener('pointerdown',event=>{
  dismissClockPresets(event);
  if(isStoryPeekOpen() && !event.target.closest('[data-story-peek-popover],[data-story-peek-toggle]') && !document.querySelector('dialog[data-realm-editor][open],dialog[data-rg-editor][open]')) closeStoryPeek(Boolean(event.target.closest(layoutButton)));
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape' && isStoryPeekOpen() && !document.querySelector('dialog[data-realm-editor][open],dialog[data-rg-editor][open]')) { event.preventDefault(); if(!displayClockPresets(false,true))closeStoryPeek(); }
});
document.addEventListener('change',event=>{
  if(event.target.matches('[data-cal-views]'))storyCalendar.changeView(event.target.value);
  if(event.target.matches('[data-cal-clock]') && event.target.value)storyCalendar.changeClock(event.target.value).catch(error=>ui.notify(error.message,'error'));
  if(event.target.matches('[data-cal-weather]'))storyCalendar.changeWeather(event.target.value).catch(error=>ui.notify(error.message,'error'));
});
document.addEventListener('click',async event=>{
  const n=event.target.closest('button');if(!n)return;
  try{
    if(event.defaultPrevented)return;
    if(headerQuick.handleClick(event,n))return;
    if(n.dataset.storyPeekToggle){await toggleStoryPeek(n);return;}
    if(n.hasAttribute('data-cal-presets')){
      const open=n.getAttribute('aria-expanded')!=='true';
      displayClockPresets(open);
      if(open && event.detail===0)storyPeekNode.querySelector('[data-cal-time]')?.focus();
      return;
    }
    if(n.dataset.calTime)displayClockPresets(false,true);
    if(n.closest('[data-story-peek-popover]') && await storyCalendar.action(n))return;
    if(n.dataset.storyPeekAction){
      const act=n.dataset.storyPeekAction;
      if(act==='undo-word'){
        const undo=storyCalendar.material?.undo;
        if(undo && !undo()){ui.notify('草稿已改动，已保留现有输入。');return;}
        if(storyCalendar.trial){
          Object.assign(storyCalendar.material,{word:null,undo:null,inputNote:null});
          renderStoryPeek();
        }else{
          storyCalendar.reset();
          await refreshStoryPeek(true);
        }
      }
      else if(act==='close')closeStoryPeek();
      else if(act==='region-calendar')await ui.openRegionCalendar(n.dataset.calScope,{target:'故事小日历'});
      else if(act==='return-target'){
        const target=storyCalendar.material;
        closeStoryPeek();
        restoreTrialFocus(target.origin,canRepairTrial(target));
      }
      else if(act==='refresh'){
        const target=storyCalendar.material;
        if(target?.word && target.fragment){
          const inputTrial=!target.inputTrial;
          await startMaterialTrial({...target,inputTrial,conditionError:inputTrial?target.error:target.conditionError,
            error:inputTrial?null:target.conditionError});
        }else if(target?.inputTrial)await refreshStoryPeek(true);
        else {storyCalendar.reset();await refreshStoryPeek(false);}
      }
      else if(act==='diagnostic')await openPeekDiagnostic(n.dataset.calLayer);
      return;
    }
    if(n.dataset.storyPeekPlace){
      const pid=n.dataset.storyPeekPlace;
      closeStoryPeek();
      const entity=bridge.catalog.get?.(pid)||await bridge.catalog.resolve?.(pid,{regionCode:ui.state.regionCode});
      if(entity)await ui.selectEntity(entity,{showMap:true,locate:true});
      return;
    }
    if(n.dataset.workbenchOpen!==undefined){
      const {openAuthorWorkbench}=await import('./workbench.js');
      await openAuthorWorkbench({bridge,ui});
      return;
    }
    if(n.dataset.modeSwitch||n.dataset.modeCycle){
      const next=n.dataset.modeSwitch||(interfaceMode(ui)==='author'?'simple':'author');
      if(next!==interfaceMode(ui)&&await ui.regionGroups?.leave()!==false&&await changeInterfaceMode(ui,next,()=>modules.settings.requestLeave?modules.settings.requestLeave():true)){
        ui.notify(next==='simple'?'已切换为用户模式（隐藏工程编辑项）':'已切换为作者模式（显示全部编辑项）');
      }
      return;
    }
    if(n.dataset.regionPackage!==undefined){await bridge.openPackages({focusId:n.dataset.regionPackage || undefined,manageRegions:true});return;}
    if(n.dataset.go&&n.dataset.go!=='fullmap'){await ui.showPage(n.dataset.go,{fromTopNav:Boolean(n.closest('.top,.top7'))});return;}
    if(n.closest('.nav7')){const page=pageLabels[n.textContent.trim()];if(page)await ui.showPage(page,{fromTopNav:true});return;}
    const title=n.getAttribute('title')||'';
    if(n.id==='settingsButton'||(n.closest('.tools7')&&title==='设置'))await ui.showPage('settings',{fromTopNav:true});
    if(n.id==='themeButton'||title.startsWith('切换明暗')){const current=document.body.dataset.theme;await savePreference('theme',current==='night'?'day':'night');}
    if(n.id==='lockButton'||title.startsWith('锁定界面')){const data=bridge.store.read();await savePreference('pinned',(data.extensionUi?.pinned??data.livingJapanUIPreferences?.panelPinned)===false);}
    if(n.dataset.windowClose||title==='关闭')await bridge.close();
    if(title.startsWith('切换横版'))await bridge.setLayout(layout==='desktop'?'portrait':'desktop');
    if(title==='切换到横版')await bridge.setLayout('desktop');

  }catch(error){ui.notify(error.message,'error');}
});
document.addEventListener('living-japan-settings-tab',event=>{ui.openSettings(event.detail?.tab||event.detail||'reading',event.detail?.channel).catch(error=>ui.notify(error.message,'error'));});
let unsubscribe, disposed=false, activation=0, retainedMap, revisionTimer, seenRevision;
let textBinding, detachTextareaHeights, lastFocusModeKey='false:false';
function mapSignature(){
  const s=ui.state;
  if(s.page!=='map'||s.placeEditor||$('#ljLoading'))return null;
  return JSON.stringify([bridge.viewRevision,hostFrame?.parentElement?.dataset.theme,s.mapView,s.mapUi,
    s.regionCode,s.selectedId,s.routeOrigin?.id,s.routeDestination?.id,s.travelMode,
    Boolean(s.castPlacePick),Boolean(s.castScopePick)]);
}
function suspendLayout(){
  if(!unsubscribe)return;
  captureSessionViewMemory(ui.state);
  ++activation; ++selectionRequest; ++readerRequest;
  unsubscribe(); unsubscribe=null;
  textBinding?.setScript('simplified'); textBinding?.disconnect(); textBinding=null;
  detachTextareaHeights?.();
  ui.updateIndicator?.destroy(); ui.updateIndicator=null;
  clearTimeout(revisionTimer);
  headerQuick.close();
  closeStoryPeek(true); storyCalendar.suspendLayout(); modules.diagnostic?.suspendLayout?.(); ui.guide.close();
  modules.settings?.suspendLayout?.();
  modules.region?.suspendLayout?.();
  modules.map?.suspendLayout();
  retainedMap=mapSignature();
}
async function activateLayout(resume){
  if(disposed || unsubscribe)return;
  const ticket=++activation;
  storyCalendar.activateLayout(); modules.diagnostic?.activateLayout?.();
  const saved = bridge.store.read();
  seenRevision=saved.revision;
  textBinding=bridge.session.engine.bindTextRoot?.(document.body,saved.livingJapanSettings?.textScript);
  detachTextareaHeights=mountTextareaHeights(document,bridge.store,saved.livingJapanUIPreferences,ui.notify);
  lastFocusModeKey = `${Boolean(ui.state.castPlacePick)}:${Boolean(ui.state.castScopePick)}`;
  unsubscribe=bridge.subscribe(change=>{
    if (change === 'cast') {
      if (ui.state.page === 'map') modules.map?.renderCastPositions();
      return;
    }
    const focusModeKey = `${Boolean(ui.state.castPlacePick)}:${Boolean(ui.state.castScopePick)}`;
    const focusModeChanged = focusModeKey !== lastFocusModeKey;
    const nowFocusPicking = Boolean(ui.state.castPlacePick || ui.state.castScopePick);
    lastFocusModeKey = focusModeKey;
    renderTools();
    if(ui.state.castPlacePick && !['map', 'region'].includes(ui.state.page)) {
      void ui.showPage('map');
    } else if(ui.state.castScopePick && !['map', 'region'].includes(ui.state.page)) {
      void ui.showPage('region');
    } else if(['diagnostic','map'].includes(ui.state.page)) {
      modules[ui.state.page]?.render?.();
    } else if(ui.state.page === 'region') {
      if (focusModeChanged) {
        modules.region?.render?.({ preserveList: nowFocusPicking });
      } else if (ui.state.castScopePick) {
        modules.region?.syncCastScopeControls?.();
      }
    }
    const revision=bridge.store.read().revision;
    if(revision===seenRevision)return;
    seenRevision=revision;
    textBinding?.setScript(bridge.store.read().livingJapanSettings?.textScript);
    clearTimeout(revisionTimer);
    revisionTimer=setTimeout(async()=>{
      if(ticket!==activation)return;
      modules.diagnostic.settingsChanged(ui.state.page==='diagnostic');
      if(isStoryPeekOpen()){
        try{await readStoryPeekContext(true);}catch(error){ui.notify(error.message,'error');}
      }
    },100);
  });
  ui.updateIndicator=mountUpdateIndicator(ui);
  try{
    await modules.region?.activateLayout?.();
    modules.settings?.activateLayout?.();
    const reuse=retainedMap!=null && retainedMap===mapSignature();
    retainedMap=null;
    const restoring=modules.map?.activateLayout();
    renderTools();
    if(restoring)await restoring;
    if(ticket!==activation)return;
    const targetPage = ui.state.page || ui.state.sessionViewMemory?.page || 'map';
    const rememberedSettingsTab = resume?.settingsTab || (targetPage === 'settings' ? ui.state.sessionViewMemory?.settingsTab : null);
    if(!reuse)await ui.displayPage(targetPage, rememberedSettingsTab);
    else if(targetPage==='map')modules.map?.renderCastPositions();
    else if(ui.state.page==='region')modules.region?.refreshBreadcrumbs?.();
    if(ticket!==activation)return;
    if(targetPage === 'diagnostic' && ui.state.sessionViewMemory?.diagnosticTab) {
      const tabBtn = document.querySelector(`[data-lj-diag-tab="${CSS.escape(ui.state.sessionViewMemory.diagnosticTab)}"]`);
      if (tabBtn && tabBtn.getAttribute('aria-selected') !== 'true' && !tabBtn.classList.contains('on')) tabBtn.click();
    }
    if (targetPage !== 'region') restoreSessionScrollMemory(ui.state, targetPage);
    $('#ljLoading')?.remove();
    if(resume?.focus && parent.document.activeElement===window.frameElement){
      const selector=resume.focus==='header'?layoutButton:'[data-settings-common="layout"][aria-pressed="true"]';
      $$(selector).find(node=>!node.disabled&&node.getClientRects().length)?.focus({preventScroll:true});
    }
    bridge.layoutReady?.(window);
  }catch(error){
    const loading=$('#ljLoading');
    if(loading)loading.textContent=`资料读取失败：${error.message}`;else ui.notify(error.message,'error');
    console.error(error);
  }
}
function dispose(){
  if(disposed)return;
  disposed=true;
  suspendLayout();
  unmountWindowDrags.forEach(unmount=>unmount());
  headerQuick.destroy();
  ui.guide.destroy();
  modules.settings.destroy?.();
  modules.region?.destroy?.();
  modules.map?.destroy?.();
}

globalThis.LivingJapanView={
  ui,modules,dispose,suspendLayout,activateLayout,
  async openGuardDestination(action) {
    if (action === 'diagnostics') return ui.showPage('diagnostic', {actualRecord:true});
    if (action === 'map') return ui.showPage('map');
    if (action === 'region') return ui.showPage('region');
    if (action === 'calendar' && !isStoryPeekOpen()) {
      const trigger = $$('[data-story-peek-toggle]').find(node => node.getClientRects().length);
      return toggleStoryPeek(trigger);
    }
  },
  async leave(ask){
    if(!(await requestLeavePlaceExclusiveModal(document, ui.ask)))return false;
    if(await ui.regionGroups?.leave(ask)===false)return false;
    if(ui.leaveRailLineEditor&&!(await ui.leaveRailLineEditor(ask)))return false;
    if(await ui.materialEditor?.leave?.()===false||!(await ui.reader.close(ask))||!(await ui.placeEditor.requestLeave({ask})))return false;
    if(modules.settings.requestLeave && !(await modules.settings.requestLeave(ask))) return false;
    if(modules.map?.isLivingAreaDrawing?.()) await modules.map.cancelLivingAreaDraw({returnToSource:false});
    return true;
  },
  async prepareLayoutChange(){
    if(!(await requestLeavePlaceExclusiveModal(document, ui.ask)))return false;
    if(await ui.regionGroups?.leave()===false)return false;
    const active=document.activeElement;
    const focus=active?.matches(layoutButton)?'header':active?.matches('[data-settings-common="layout"]')?'settings':null;
    if(ui.leaveRailLineEditor&&!(await ui.leaveRailLineEditor()))return false;
    if(await ui.materialEditor?.leave?.()===false||!(await ui.reader.close()))return false;
    if(modules.settings.requestLeave&&!(await modules.settings.requestLeave()))return false;
    const settingsTab=ui.state.page==='settings'?document.querySelector('[data-lj-settings-tab][aria-pressed="true"]')?.dataset.ljSettingsTab:null;
    if(modules.map?.isLivingAreaDrawing?.()) await modules.map.cancelLivingAreaDraw({returnToSource:false});
    ui.placeEditor.suspend();
    return {settingsTab,focus};
  },
};
window.addEventListener('pagehide',event=>{if(!event.persisted)dispose();});
const resume=window.frameElement?.layoutResume;
if(window.frameElement)delete window.frameElement.layoutResume;
resumeLocalWorkPanel(ui);
await activateLayout(resume);
