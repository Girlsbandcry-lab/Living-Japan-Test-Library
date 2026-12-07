import { configuredQuota, normalizePeerScenes, peerScenes } from '../src/peer-quota-profiles.js';
import { DEMO_IDS } from '../src/workflow-demo-data.js';
import { materialCategoryNodeId, materialOwnFragmentId, materialPackageId } from '../src/material-library.js';

export async function waitForWorkflow(test, message = '等待演示界面', timeout = 10000) {
  const start=Date.now();let value;
  while(!(value=await test())) {if(Date.now()-start>timeout)throw new Error(message+'：界面未就绪');await new Promise(resolve=>setTimeout(resolve,30));}
  return value;
}

// LJ-WORKFLOW-VISIBLE-TARGET-20261129: CSS boxes alone can belong to invisible or covered controls.
export function workflowElementRendered(node) {
  if (!node?.isConnected || node.closest('[hidden]') || !node.getClientRects().length) return false;
  const style = node.ownerDocument.defaultView.getComputedStyle(node);
  if (style.visibility !== 'visible') return false;
  for (let element = node; element; element = element.parentElement) {
    const opacity = Number(node.ownerDocument.defaultView.getComputedStyle(element).opacity);
    if (opacity < 0.1) return false;
  }
  return true;
}

const clipsOverflow = value => ['hidden', 'clip', 'auto', 'scroll', 'overlay'].includes(value);
function contentBounds(node) {
  const rect = node.getBoundingClientRect();
  const sx = node.offsetWidth ? rect.width / node.offsetWidth : 1;
  const sy = node.offsetHeight ? rect.height / node.offsetHeight : 1;
  const left = rect.left + (node.clientLeft || 0) * sx;
  const top = rect.top + (node.clientTop || 0) * sy;
  return { left, top, right: left + node.clientWidth * sx, bottom: top + node.clientHeight * sy, sx, sy };
}

export function workflowTargetRect(target, destination, limits = {}) {
  if (!workflowElementRendered(target)) return null;
  // Inline prompt marks can wrap into disjoint line boxes with empty space between them.
  const rects = target.matches('[data-workflow-passage]') ? target.getClientRects() : [target.getBoundingClientRect()];
  for (const rect of rects) {
    const visible = projectTargetRect(target, destination, limits, rect);
    if (visible) return visible;
  }
  return null;
}

function projectTargetRect(target, destination, limits, { left, top, right, bottom }) {
  let node = target, owner = target.ownerDocument;
  const frames = [];
  while (owner) {
    const view = owner.defaultView;
    left = Math.max(0, left); top = Math.max(0, top);
    right = Math.min(owner.documentElement.clientWidth || view.innerWidth, right);
    bottom = Math.min(owner.documentElement.clientHeight || view.innerHeight, bottom);
    for (let parent = node.parentElement; parent && parent !== owner.documentElement; parent = parent.parentElement) {
      if (parent === owner.body) continue;
      const css = view.getComputedStyle(parent);
      const clipX = clipsOverflow(css.overflowX), clipY = clipsOverflow(css.overflowY);
      if (!clipX && !clipY) continue;
      const box = contentBounds(parent);
      if (clipX) { left = Math.max(left, box.left); right = Math.min(right, box.right); }
      if (clipY) { top = Math.max(top, box.top); bottom = Math.min(bottom, box.bottom); }
    }
    if (right <= left || bottom <= top) return null;
    if (owner === destination) break;
    const frame = view.frameElement;
    if (!workflowElementRendered(frame)) return null;
    const box = contentBounds(frame);
    frames.unshift({ frame, ...box });
    left = box.left + left * box.sx; right = box.left + right * box.sx;
    top = box.top + top * box.sy; bottom = box.top + bottom * box.sy;
    node = frame; owner = frame.ownerDocument;
  }
  left = Math.max(left, limits.left ?? 0); top = Math.max(top, limits.top ?? 0);
  right = Math.min(right, limits.right ?? Infinity); bottom = Math.min(bottom, limits.bottom ?? Infinity);
  if (right <= left || bottom <= top) return null;
  function reachesTarget(x, y) {
    for (const { frame, left: x0, top: y0, sx, sy } of frames) {
      if (!sx || !sy || frame.ownerDocument.elementFromPoint(x, y) !== frame) return false;
      x = (x - x0) / sx; y = (y - y0) / sy;
    }
    return target.contains(target.ownerDocument.elementFromPoint(x, y));
  }
  for (const [fx, fy] of [[0.74, 0.66], [0.5, 0.5], [0.24, 0.24], [0.76, 0.24], [0.24, 0.76]]) {
    const x = left + (right - left) * fx, y = top + (bottom - top) * fy;
    if (reachesTarget(x, y)) return { left, top, right, bottom, x, y };
  }
  return null;
}

export const WORKFLOW_ACTIONS = Object.freeze([
  'host.chat','host.quickMenu','host.quickMode','host.quickScene',
  'calendar.open','calendar.trial','calendar.diagnostic',
  'map.search','map.select','map.full','map.readingFilter','map.doubleClickAppend','map.origin','map.destination','map.travel','map.depart','map.append',
  'browse.locate','browse.children','browse.parent','browse.favorite','browse.hidden',
  'place.read','place.exclusive','place.open','place.fill','place.pick','place.confirmPosition','place.save',
  'bindings.open','bindings.add','bindings.choose','bindings.complete','bindings.preview','bindings.edit',
  'material.reader','material.edit','material.save','material.returnPlace','material.keywords','material.addCategory',
  'conditions.open','conditions.fill','conditions.save',
  'settings.open','settings.set','settings.save',
  'diagnostic.preview','diagnostic.show','diagnostic.openResult','diagnostic.openSettings',
  'illustration',
]);

export function createWorkflowDriver({bridge,getView,hostDocument,context,showIllustration=()=>{}}) {
  let lastNewId=null,lastMaterial='wood';
  let preparedPositionForStep=null;
  const view=()=>getView(),ui=()=>view().ui,doc=()=>view().uiDocument||view().ui?.document||hostDocument.querySelector('#living-japan-shell iframe:not([hidden])').contentDocument;
  const find=(selector,owner=doc())=>{
    const candidates = [...owner.querySelectorAll(selector)];
    const shown = candidates.find(workflowElementRendered);
    if (shown) return shown;
    for (const node of candidates) {
      if (node.closest?.('[hidden]')) continue;
      node.closest?.('.is-browse-folded')?.querySelector('[data-browse-fold]')?.click();
      if (node.matches?.('.lj-exclusive-prose')) node.closest('.is-prose-collapsed')?.querySelector('[data-exclusive-prose="one"]')?.click();
      if (workflowElementRendered(node)) return node;
    }
  };
  const target=async(selector,owner=doc())=>waitForWorkflow(()=>find(selector,owner),'找不到 '+selector);
  async function reachable(selector,owner=doc()){
    let last;
    return waitForWorkflow(()=>{
      const node=find(selector,owner);
      if(!node||node.matches(':disabled,[aria-disabled="true"],[inert] *'))return null;
      if(workflowTargetRect(node,hostDocument))return node;
      if(node!==last){last=node;node.scrollIntoView({block:'nearest',inline:'nearest'});}
      return null;
    },'等待真实可操作的演示按钮 '+selector);
  }
  const click=async(selector,{owner=doc(),after}={})=>{const node=await reachable(selector,owner);node.click();if(after)await waitForWorkflow(after,'等待操作结果');return node;};
  const field=async(selector,value,owner=doc())=>{const node=await target(selector,owner);if(node.type==='checkbox')node.checked=Boolean(value);else node.value=Array.isArray(value)?value.join('\n'):String(value??'');node.dispatchEvent(new owner.defaultView.Event('input',{bubbles:true}));node.dispatchEvent(new owner.defaultView.Event('change',{bubbles:true}));return node;};
  const quickMenu='#living-japan-floating-menu';
  const masterSwitch=quickMenu+' [data-setting="masterEnabled"]';
  const quickSceneSelect=quickMenu+' [data-quick-scene]';
  const wrapperSelector=mode=>`[data-wrapper-mode="${mode}"],[data-setting-wrapper="${mode}"],[data-entry-wrapper="${mode}"]`;
  async function showQuickTarget(selector){
    if(hostDocument.querySelector(quickMenu)?.hidden!==false)bridge.guideHost.openQuickMenu();
    return reachable(selector,hostDocument);
  }
  async function ensureStoryCalendarOpen(){
    const pop='[data-story-peek-popover]:not([hidden])';
    if(!find(pop)){
      if(find('.lj-reader-overlay [data-reader="close"]'))await click('.lj-reader-overlay [data-reader="close"]',{after:()=>!find('.lj-reader-overlay')});
      await click('[data-story-peek-toggle]',{after:()=>Boolean(find(pop))});
    }
    await waitForWorkflow(()=>{const cal=find(pop+' .lj-calendar');return cal&&!cal.inert?cal:null;},'等待故事小日历就绪');
    return target(pop);
  }
  const entity=async name=>{const id=name==='new'?lastNewId:DEMO_IDS[name]||name;if(!id)throw new Error('本章尚未创建新地点');return await bridge.catalog.resolve(id,{regionCode:'13'})||bridge.catalog.get(id)||bridge.index?.adminNodes?.find(row=>row.id===id);};
  const material=name=>DEMO_IDS[name]||name||DEMO_IDS[lastMaterial];
  const packageId=name=>materialPackageId(materialOwnFragmentId(material(name)));
  const preview=()=>bridge.session.runtime.getLastPreview();
  const previewChanged=prior=>{const current=preview();return current&&(current.startedAt!==prior?.startedAt||current.completedAt!==prior?.completedAt);};
  function verifyPreview(p){
    const result=preview(),diagnostics=result?.diagnostics;
    if(!result||result.error)throw new Error('示例没有产生可查看的诊断记录');
    const story=diagnostics?.restoredStoryState||diagnostics?.channels?.TN?.state;
    if(p.expectedPlace&&!diagnostics?.placeMatch?.directPlaceIds?.includes(DEMO_IDS[p.expectedPlace]||p.expectedPlace))
      throw new Error('本轮诊断没有直接识别到本步的示例地点。');
    if(p.expectedWeather&&story?.weather?.type!==p.expectedWeather)
      throw new Error('本轮诊断的天气与本步示例不符。');
    if(p.expectedTime){
      const clock=story?.clockEndpoint;
      const time=clock&&[clock.hour,clock.minute].map(value=>String(value).padStart(2,'0')).join(':');
      if(time!==p.expectedTime)throw new Error('本轮诊断的时刻与本步示例不符。');
    }
    if(p.expectedWrapper){
      const lead=bridge.engine.data.wrappers[p.expectedWrapper]?.top;
      if(!lead||!result.prompt.includes(lead))throw new Error('全文里没有刚保存的描写档位说明。');
    }
    if(p.historyTag){
      const channel=diagnostics?.channels?.IN;
      const used=channel?.entries?.some(entry=>entry.source==='assistant_history'&&entry.path==='priority'&&entry.tagNames?.includes(p.historyTag)&&entry.textPreview?.includes('木窗咖啡店'));
      if(channel?.maxHistoryDepth!==2||channel.actualHistoryChecked!==1||!used)throw new Error('这次预览没有从上一条回复指定的段落里读到店名。');
    }
    if(p.exclusive){
      const entry=diagnostics?.placeExclusiveEntries?.evaluated?.find(row=>row.id===p.exclusive);
      if(!entry||entry.matched!==p.matched||result.packageIds.includes(entry.packageId)!==p.matched)
        throw new Error('示例专属词条的诊断和全文没有得到本步展示的结果。');
    }
    if(p.material&&typeof p.matched==='boolean'&&result.packageIds.includes(packageId(p.material))!==p.matched)
      throw new Error('示例词条未得到本步展示的取用结果。');
    if(p.promptIncludes&&!result.prompt?.includes(p.promptIncludes))
      throw new Error('本轮全文未包含这一步刚保存的示例正文。');
  }
  const page=async value=>{if(ui().state.page!==value&&!(await ui().showPage(value)))throw new Error('演示未能进入'+value);};
  const previewButton='[data-lj-diag-action="preview"]';
  const promptText='.lj-diagnostic-reading pre,.check11-reading pre';
  const readerReturn='.lj-reader-overlay [data-reader="close"]';
  async function openDiagnostic(){
    if(ui().state.page==='diagnostic'&&find(readerReturn))
      await click(readerReturn,{after:()=>!find('.lj-reader-overlay')});
    await page('diagnostic');
  }
  const showDiagnosticTab=tab=>click(`[data-lj-diag-tab="${tab||'results'}"]`);
  async function openPreview(){
    const prior=preview();
    await openDiagnostic();
    await waitForWorkflow(()=>{const button=find(previewButton);return button&&!button.disabled;},'准备诊断预览');
    return previewChanged(prior);
  }
  async function locate(name='cafe'){const item=await entity(name);if(!item)throw new Error('没有示例地点 '+name);await page('region');await view().modules.region.locate(item);return item;}
  async function readMaterial(name=lastMaterial,editing=false){lastMaterial=name;const id=packageId(name);await ui().locateMaterialNode(materialCategoryNodeId(material(name)));await ui().openReader(null,id,editing);return target('.lj-reader-overlay');}
  const materialReturnButton='[data-context-return="back"]';
  const returnedToDraft=draft=>Boolean(draft)&&ui().state.page==='region'&&ui().state.placeEditor===draft&&Boolean(find('.lj-place-editor'));
  async function openMaterialConditions(){
    const info=await target('[data-reader-info]');
    if(!info.open)await click('[data-reader-info] > summary');
    await click('[data-reader-info][open] [data-reader="conditions"]');
    return target('dialog[open].lj-condition-dialog');
  }
  async function revealConditionField(name){
    const control=doc().querySelector('dialog[open] [name="'+name+'"]');
    if(control?.closest('.lj-condition-advanced:not([open])'))
      await click('dialog[open] .lj-condition-advanced > summary');
  }
  async function modalField(name,value){const selector=`dialog[open] [name="${name}"]`;const nodes=[...doc().querySelectorAll(selector)];if(!nodes.length)throw new Error('表单缺少 '+name);if(nodes[0].type==='checkbox'){for(const node of nodes){node.checked=Array.isArray(value)?value.map(String).includes(node.value):Boolean(value);node.dispatchEvent(new (doc().defaultView.Event)('change',{bubbles:true}));}}else await field(selector,value);}
  async function saveDialog(){const old=bridge.store.read().revision;const modal=await target('dialog[open]');await click('dialog[open] [data-choice="save"]');await waitForWorkflow(()=>bridge.store.read().revision>old&&!modal.isConnected,'保存演示表单');}
  const settingsTab = tab => `[data-lj-settings-tab="${tab}"]`;
  const settingsOpener = tab => ui().state.page === 'settings' ? settingsTab(tab) : '#settingsButton,.tools7 button[title="设置"]';
  const onSettingsTab = tab => ui().state.page === 'settings' && find(settingsTab(tab))?.getAttribute('aria-pressed') === 'true';
  const readingField = p => p.scope === 'priority'
    ? `[data-settings-channel="${p.key}"][data-tag-kind="priority"]`
    : `[data-settings-reading="${p.key}"]`;
  function settingsSaveFinished(previousRevision) {
    return bridge.store.read().revision > previousRevision &&
      Boolean(find('#lj-settings-status.success')) && !find('[data-settings-action="save-all"]');
  }
  async function settingsSet(p){
    if(p.scope==='reading'||p.scope==='priority'){if(!onSettingsTab('reading'))await ui().openSettings('reading');const sel=readingField(p);await field(sel,p.value);return target(sel);}
    if(p.scope==='common'){if(!onSettingsTab('common'))await ui().openSettings('common');const selector=`[data-settings-common="${p.key}"]`;const node=await target(selector);if(node.tagName==='SELECT'){const revision=bridge.store.read().revision;if(node.value!==String(p.value)){await field(selector,p.value);await waitForWorkflow(()=>bridge.store.read().revision>revision,'保存常用设置');}return target(selector);}if((node.getAttribute('aria-pressed')==='true')!==Boolean(p.value)){const revision=bridge.store.read().revision;await click(selector,{after:()=>bridge.store.read().revision>revision});}return target(selector);}
    if(p.scope==='quota'){
      await ui().openSettings('favorites');
      const qCard=find('details[data-settings-card="quotas"]');if(qCard&&!qCard.open)await click('[data-place-category-mode="introductions"]');
      await field('[data-quota-card-search]','咖啡');
      const selector=`[data-peer-place-quota="${p.key}"]`;
      const quota=await target(selector);
      const savedValue=()=>configuredQuota(bridge.store.read().livingJapanSettings,p.key);
      if(savedValue()===p.value&&quota.valueAsNumber===p.value)return quota;
      await field(selector,p.value);
      const revision=bridge.store.read().revision;
      await click('[data-settings-action="save-all"]',{after:()=>settingsSaveFinished(revision)&&savedValue()===p.value});
      return target(selector);
    }
    if(p.scope==='map'){const mCard=find('details[data-settings-card="map"]');if(mCard&&!mCard.open)await click('[data-place-category-mode="map"]');await field('[data-map-point-search]','咖啡');const selector=`[data-map-point-category="${p.key}"]`;const node=await target(selector);if((node.getAttribute('aria-pressed')==='true')!==Boolean(p.value)){const revision=bridge.store.read().revision;await click(selector,{after:()=>bridge.store.read().revision>revision});}return target(selector);}
    if(p.scope==='favorite'){
      const item=await entity(p.entity||'cafe');await ui().selectEntity(item);await ui().openSettings('favorites');const index=p.index||0;
      await click(`[data-settings-action="favorite-current"][data-index="${index}"]`);
      await field(`[data-favorite-index="${index}"][data-favorite-field="displayName"]`,p.label||'木窗');
      if(p.save){const revision=bridge.store.read().revision;await click('[data-settings-action="save-all"],[data-settings-action="save-favorites"]',{after:()=>bridge.store.read().revision>revision});}
      return target(`[data-favorite-index="${index}"]`);
    }
    throw new Error('未知设置示范：'+p.scope);
  }
  // LJ-WORKFLOW-PRACTICE-20261129: expose the current step's real controls and check their actual effect.
  function practice(selector, verify, hint, {owner=doc(), after}={}){
    return {selector,owner,verify,hint,after, target:()=>find(selector,owner)};
  }
  function preparePosition(step){
    if(preparedPositionForStep===step)return;
    const {longitude,latitude}=step.params;
    if(!view().modules.map.previewPosition({longitude,latitude}))throw new Error('演示未进入地图选点');
    preparedPositionForStep=step;
  }
  // LJ-R28-TOUR-MAP-FOCUS: a selected result can stay in the search list.
  const activeMapRow=id=>'.is-active-search-row[data-map-search-row="'+CSS.escape(id)+'"]';
  function selectedMapFocus(id) {
    const selected=ui().state.selected;
    if (!selected || ui().state.selectedId!==id || selected.id!==id) return null;
    const title=[...doc().querySelectorAll('[data-map-title]:not(.is-placeholder-title)')]
      .find(node=>workflowElementRendered(node) && node.textContent.trim()===selected.name);
    return title || find(activeMapRow(id));
  }
  async function preparePractice(step){
    const p=step.params||{};
    const revision=bridge.store.read().revision;
    const storeChanged=()=>bridge.store.read().revision>revision;
    if(step.action==='calendar.open'){
      if(find('[data-story-peek-popover]:not([hidden])'))return {alreadyDone:true,target:()=>find('[data-story-peek-popover] .lj-peek-grid')};
      return practice('[data-story-peek-toggle]',()=>Boolean(find('[data-story-peek-popover]:not([hidden]) .lj-calendar:not([inert])')),'点顶栏的「日历」，打开故事小日历。');
    }
    if(step.action==='calendar.trial'){
      await ensureStoryCalendarOpen();
      const time=p.time||'23:00';
      return practice(`[data-story-peek-popover] [data-cal-time="${time}"]`,()=>Boolean(find('[data-story-peek-popover] [data-cal-return]')),`点小日历里的「深夜 ${time}」试算夜场。`);
    }
    if(step.action==='calendar.diagnostic'){
      await ensureStoryCalendarOpen();
      return practice('[data-story-peek-popover] [data-story-peek-action="diagnostic"]',()=>ui().state.page==='diagnostic'&&Boolean(find('[data-lj-diag-record="calendar"][aria-pressed="true"]')),'点小日历右下角的「去诊断详查 ›」。');
    }
    if(step.action==='map.search'){
      await page('map');
      const item=await entity(p.entity||'cafe');
      return practice('[data-map-query]',()=>Boolean(find(`[data-lj-map="search-choose"][data-map-entity="${item.id}"]`)),`在地图搜索框输入「${p.query}」。`);
    }
    if(step.action==='map.select'){
      await page('map');
      const item=await entity(p.entity||'cafe');
      const selector=`[data-lj-map="search-choose"][data-map-entity="${item.id}"]`;
      if(find(selector))return practice(selector,()=>Boolean(selectedMapFocus(item.id)),`点结果中的「${item.name}」。`);
    }
    if(step.action==='map.readingFilter'){
      await page('map');
      const expected=String(Boolean(p.enabled??true));
      return practice('[data-lj-map="reading-filter"]',()=>find('[data-lj-map="reading-filter"]')?.getAttribute('aria-pressed')===expected,'点地图工具区的「有稿」按钮。');
    }
    if(step.action==='browse.children'){
      const item=await locate(p.entity||'hall');
      const selector=`.lj-drill-down-btn[data-enter="${item.id}"]`;
      if(find(selector))return practice(selector,()=>ui().state.browser?.current===item.id,'点下辖按钮，进入场所内部。');
    }
    if(step.action==='browse.favorite'||step.action==='browse.hidden'){
      const item=await locate(p.entity);
      const selector=`[data-action="${step.action.replace('.','-')}"][data-id="${item.id}"]`;
      if(find(selector))return practice(selector,()=>storeChanged()&&find(selector)?.getAttribute('aria-pressed')===String(Boolean(p.value)),step.action==='browse.favorite'?'点星形收藏，等按钮显示已收藏。':'点本地点的显示开关。');
    }
    if(step.action==='place.confirmPosition'){
      preparePosition(step);
      return practice('[data-lj-map="pick-confirm"]',()=>{
        const draft=ui().state.placeEditor,position=draft?.values?.coordinates;
        return ui().state.page==='region'&&!draft?.picker&&position?.longitude===p.longitude&&position?.latitude===p.latitude&&Boolean(find('.lj-place-editor'));
      },'点「确认此位置」，再看原草稿里的坐标。');
    }
    if(step.action==='place.save'){
      if(find('[data-pm-action="back-preview"]'))await click('[data-pm-action="back-preview"]');
      return practice('[data-place-edit="save"]',()=>storeChanged()&&!ui().state.placeEditor,'点「保存并返回」，等待回到地点详情。');
    }
    if(step.action==='bindings.choose'){
      const id=material(p.material),name=ui().engine.data.materialLibrary.categories[id].name;
      await field('[data-pm-query]',name);
      const box=`[data-pm-choice="${id}"]`;
      await target(box);
      return practice(`${box},label:has(${box})`,()=>Boolean(find(box)?.checked),`勾选「${name}」。`);
    }
    if(step.action==='bindings.complete')return practice('[data-pm-action="complete"]',()=>Boolean(find('.lj-material-toolbar'))&&!find('[data-pm-action="complete"]'),'点「完成选择」，回到地点的附加词条清单。');
    if(step.action==='material.edit'&&find('[data-reader="edit"]'))return practice('[data-reader="edit"]',()=>Boolean(find('.lj-reader-overlay textarea')),'点「编辑」，打开这份共享正文的输入框。');
    if(step.action==='material.save')return practice('.lj-reader-overlay textarea,[data-reader="save"]',()=>storeChanged()&&!ui().reader.isDirty()&&!find('[data-reader-state]')?.textContent.includes('正在保存'),'在正文框写一段示例文字，再点「保存修改稿」。');
    if(step.action==='material.returnPlace'){
      const draft=ui().state.placeMaterialReturn?.draft;
      return practice(materialReturnButton,()=>returnedToDraft(draft),'点顶栏的「返回地点编辑」，回到同一份地点草稿。');
    }
    if(step.action==='conditions.save'){
      const modal=await target('dialog[open].lj-condition-dialog');
      return practice('dialog[open].lj-condition-dialog [data-choice="save"]',()=>storeChanged()&&!modal.isConnected,'点条件表单的「保存」。');
    }
    // LJ-INTRO-SETTINGS: practise on the settings form and wait for its real unsaved/saved states.
    if(step.action==='settings.open'){
      const tab=p.tab||'common';
      if(onSettingsTab(tab))return {alreadyDone:true,target:()=>find(step.target||settingsTab(tab))};
      return practice(settingsOpener(tab),()=>onSettingsTab(tab),tab==='common'?'点工具栏的设置齿轮。':'点「读取设置」。');
    }
    if(step.action==='settings.set'&&p.scope==='common'){
      if(!onSettingsTab('common'))await ui().openSettings('common');
      const selector=`[data-settings-common="${p.key}"]`;
      const hint=p.key==='wrapperMode'?'打开外围提示词选单，选「细写」。':'切换标出的常用设置。';
      return practice(selector,()=>storeChanged()&&find(selector)?.value===String(p.value),hint);
    }
    if(step.action==='settings.set'&&(p.scope==='reading'||p.scope==='priority')){
      if(!onSettingsTab('reading'))await ui().openSettings('reading');
      const selector=readingField(p);
      const hint=p.scope==='priority'?'在标出的输入框里填「'+p.value+'」。':'在标出的框里填 '+p.value+'。';
      return practice(selector,()=>find(selector)?.value===String(p.value)&&Boolean(find('[data-settings-action="save-all"]')),hint);
    }
    if(step.action==='settings.save')return practice(`[data-settings-action="save-all"],[data-settings-action="save-${p.scope}"]`,()=>settingsSaveFinished(revision),'点设置页底部的「保存修改」。');
    if(step.action==='diagnostic.preview'){
      if(await openPreview()){
        verifyPreview(p);
        await showDiagnosticTab(p.tab);
        return {alreadyDone:true,target:()=>find('.lj-diagnostic-reading-summary,[data-lj-diag-tab="prompt"]')};
      }
      const prior=preview();
      return practice(previewButton,()=>previewChanged(prior),'点诊断页的「刷新预览」。',{after:async()=>{
        verifyPreview(p);
        await showDiagnosticTab(p.tab);
      }});
    }
    if(step.action==='diagnostic.show'){
      await openDiagnostic();
      return practice(`[data-lj-diag-tab="${p.tab}"]`,()=>find(`[data-lj-diag-tab="${p.tab}"]`)?.getAttribute('aria-pressed')==='true','点本步标出的诊断页签。');
    }
    if(step.action==='diagnostic.openResult'){
      const selector=`[data-lj-diag-package="${packageId(p.material||lastMaterial)}"]`;
      if(find(selector))return practice(selector,()=>Boolean(find('.lj-reader-overlay')),'点词条结果，打开它的正文。');
    }
    return null;
  }
  const mapFullButton=()=>ui().layout==='desktop'?'[data-lj-map="full"]':'#brandButton';
  async function cueTarget(step){
    const p=step.params||{};
    const simple={
      'calendar.open':'[data-story-peek-toggle]',
      'map.readingFilter':'[data-lj-map="reading-filter"]',
      'map.doubleClickAppend':'[data-map-title]:not(.is-placeholder-title)',
      'map.origin':'[data-lj-map="origin"]:not([data-map-entity])',
      'map.destination':'[data-lj-map="destination"]:not([data-map-entity])',
      'map.append':'[data-lj-map="append"]:not([data-map-entity]),[data-map-title]',
      'map.depart':'[data-lj-map="depart"]',
      'place.pick':'[data-place-edit="pick"]',
      'bindings.add':'[data-pm-action="add"]',
      'bindings.edit':'[data-pm-action="edit-material"]',
      'material.edit':'[data-reader="edit"]',
      'material.returnPlace':materialReturnButton,
      'conditions.open':'[data-reader-info]',
      'conditions.save':'dialog[open].lj-condition-dialog [data-choice="save"]',
    };
    if(step.action==='calendar.trial'){
      await ensureStoryCalendarOpen();
      return find(`[data-story-peek-popover] [data-cal-time="${p.time||'23:00'}"]`);
    }
    if(step.action==='calendar.diagnostic'){
      await ensureStoryCalendarOpen();
      return find('[data-story-peek-popover] [data-story-peek-action="diagnostic"]');
    }
    if(step.action==='diagnostic.preview')return find(readerReturn)||find(previewButton);
    if(simple[step.action])return find(simple[step.action]);
    if(step.action==='map.full')return find(mapFullButton());
    if(step.action==='map.select')return find(`[data-lj-map="search-choose"][data-map-entity="${(await entity(p.entity||'cafe')).id}"]`);
    if(step.action==='map.travel')return find(`[data-lj-map="travel"][data-map-travel="${p.mode==='walk'?'walking':p.mode}"]`);
    if(step.action==='place.read'&&p.from==='map')return find('[data-lj-map="read"]:not([data-map-entity])');
    if(step.action==='place.fill'){
      const name=Object.keys(p.fields||{})[0];
      if(name==='body'||name==='summary')return find(name==='body'?'[data-place-body]':'[data-place-field="summary"]')||find('[data-place-edit="tab"][data-tab="text"]');
      if(name)return find(`[data-place-field="${name}"]`);
    }
    if(step.action==='conditions.fill')return find('dialog[open].lj-condition-dialog [data-month-picker="months"]');
    if(step.action==='settings.set'&&p.scope==='common')return find(`[data-settings-common="${p.key}"]`);
    if(step.action==='settings.set'&&(p.scope==='reading'||p.scope==='priority'))return find(readingField(p));
    if(step.action==='place.confirmPosition'){
      preparePosition(step);
      return find('[data-lj-map="pick-confirm"]');
    }
    if(step.action==='place.exclusive'&&p.saveDates)return find('[data-lj-exclusive-modal] [data-ex-save]');
    if(step.action==='place.exclusive'&&p.openEditor)return find(`[data-exclusive-action="edit"][data-entry-id="${p.entryId}"]`);
    if(step.action==='bindings.preview')return find(`[data-pm-action="preview"][data-id="${material(p.material||lastMaterial)}"]`);
    if(step.action==='host.quickMenu')return showQuickTarget(step.target||masterSwitch);
    if(step.action==='host.quickMode')return showQuickTarget(wrapperSelector(p.mode));
    if(step.action==='host.quickScene')return showQuickTarget(quickSceneSelect);
    return null;
  }
  function resultTarget(step){
    if(step.action==='map.search'){
      const key=step.params?.entity||'cafe',id=DEMO_IDS[key]||key;
      return find(`[data-lj-map="search-choose"][data-map-entity="${id}"]`)||find('[data-lj-map="search-choose"]')||find('[data-map-results]');
    }
    const explicit=step.target&&find(step.target,step.surface==='host'?hostDocument:doc());
    if(explicit)return explicit;
    if(step.action==='calendar.open')return find('[data-story-peek-popover] .lj-peek-grid');
    if(step.action==='calendar.trial')return find('[data-story-peek-popover] [data-cal-return]')||find('[data-story-peek-popover] .lj-peek-grid');
    if(step.action==='calendar.diagnostic')return find('[data-lj-diag-record="calendar"]')||find('.lj-diagnostic-reading-summary');
    if(step.action==='map.readingFilter')return find('[data-lj-map="reading-filter"]');
    if(step.action==='map.doubleClickAppend')return hostDocument.getElementById('send_textarea');
    if(step.action==='map.select')return selectedMapFocus(DEMO_IDS[step.params?.entity||'cafe']||step.params?.entity);
    if(step.action==='browse.children')return find(`#loc10List [data-select="${DEMO_IDS.cafe}"],#regionList [data-select="${DEMO_IDS.cafe}"]`);
    if(step.action==='place.save'&&step.params?.material){
      const nodeId=materialCategoryNodeId(material(step.params.material));
      const card='[data-browse-detail] .lj-detail-bindings-card';
      return find(`${card} .lj-detail-bind-item:has([data-node-id="${nodeId}"]) .lj-detail-bind-name`)||find(card);
    }
    if(step.action==='place.save')return find('[data-browse-detail] .lj-mobile-detail-head,[data-browse-detail] .lj-detail-actions')||find('[data-browse-detail]');
    if(step.action==='place.confirmPosition')return find('.lj-place-coord-box')||find('.lj-place-editor');
    if(step.action==='bindings.complete')return find('.lj-material-toolbar');
    if(step.action==='bindings.preview')return find('.lj-material-preview-body');
    if(step.action==='material.returnPlace')return find('.lj-material-preview-title h3')||find('.lj-place-editor [data-place-edit="tab"][aria-pressed="true"]');
    if(step.action==='conditions.save')return find('.lj-reader-cond-strip');
    if(step.action==='settings.set'&&step.params.scope==='common')return find(`[data-settings-common="${step.params.key}"]`);
    if(step.action==='settings.set'&&(step.params.scope==='reading'||step.params.scope==='priority'))return find(readingField(step.params));
    if(step.action==='settings.save')return find('#lj-settings-status');
    if(step.action==='diagnostic.openResult')return find('.lj-reader-main .text-view');
    if(['diagnostic.preview','diagnostic.show'].includes(step.action)&&step.params?.tab==='prompt')return find(promptText);
    if(step.action==='diagnostic.preview')return find('.lj-diagnostic-reading-summary');
    return null;
  }
  async function perform(step){
    const p=step.params||{},action=step.action;showIllustration(null);
    if(!['host.quickMenu','host.quickMode','host.quickScene'].includes(action))hostDocument.body.dispatchEvent(new hostDocument.defaultView.Event('pointerdown',{bubbles:true}));
    if(!action.startsWith('calendar.')&&find('[data-story-peek-popover]:not([hidden]) [data-story-peek-action="close"]')){
      find('[data-story-peek-popover]:not([hidden]) [data-story-peek-action="close"]').click();
    }
    let anchor;
    if(action==='host.chat'){const input=hostDocument.getElementById('send_textarea');input.value=p.text||'';context.chat=p.clearHistory?[{is_user:true,mes:input.value}]:[...context.chat.slice(0,-1),{is_user:true,mes:input.value}];input.dispatchEvent(new hostDocument.defaultView.Event('input',{bubbles:true}));anchor=input;}
    else if(action==='host.quickMenu'){anchor=await showQuickTarget(step.target||masterSwitch);}
    else if(action==='host.quickMode'){
      const selector=wrapperSelector(p.mode);
      anchor=await showQuickTarget(selector);
      if(bridge.store.read().livingJapanSettings.wrapperMode!==p.mode)
        await click(selector,{owner:hostDocument,after:()=>bridge.store.read().livingJapanSettings.wrapperMode===p.mode});
    }
    else if(action==='host.quickScene'){
      anchor=await showQuickTarget(quickSceneSelect);
      // LJ-R35-QUICK-SCENE: replay must choose a different visible scene, including an implicit daily default.
      const nextScene = anchor.value === p.scene ? peerScenes.find(([id]) => id !== anchor.value)[0] : p.scene;
      await field(quickSceneSelect,nextScene,hostDocument);
      await waitForWorkflow(() => anchor.value === nextScene &&
        normalizePeerScenes(bridge.store.read().livingJapanSettings).peerQuotaScene === nextScene, '切换周边倾向场景');
    }
    else if(action==='calendar.open'){
      await ensureStoryCalendarOpen();
      anchor=await target('[data-story-peek-popover] .lj-peek-grid');
    }
    else if(action==='calendar.trial'){
      await ensureStoryCalendarOpen();
      const time=p.time||'23:00';
      await click(`[data-story-peek-popover] [data-cal-time="${time}"]`,{after:()=>Boolean(find('[data-story-peek-popover] [data-cal-return]'))});
      anchor=await target('[data-story-peek-popover] [data-cal-return]');
    }
    else if(action==='calendar.diagnostic'){
      await ensureStoryCalendarOpen();
      await click('[data-story-peek-popover] [data-story-peek-action="diagnostic"]',{after:()=>ui().state.page==='diagnostic'&&Boolean(find('[data-lj-diag-record="calendar"][aria-pressed="true"]'))});
      anchor=await target('[data-lj-diag-record="calendar"]');
    }
    else if(action==='map.search'){await page('map');await field('[data-map-query]',p.query);await waitForWorkflow(()=>find('[data-lj-map="search-choose"]'),'搜索示例地点');anchor=await target('[data-map-results]');}
    else if(action==='map.select'){
      await page('map');
      const item=await entity(p.entity||'cafe');
      const selector=`[data-lj-map="search-choose"][data-map-entity="${item.id}"]`;
      if(find(selector)) await click(selector);
      else {
        if(find('[data-map-query]')?.value) await field('[data-map-query]','');
        await ui().selectEntity(item,{locate:true});
      }
      anchor=await waitForWorkflow(()=>selectedMapFocus(item.id),'等待指定地点出现在地图焦点');
    }
    else if(action==='map.readingFilter'){
      await page('map');
      const expected=String(Boolean(p.enabled??true));
      const btn=await target('[data-lj-map="reading-filter"]');
      if(btn.getAttribute('aria-pressed')!==expected)
        await click('[data-lj-map="reading-filter"]',{after:()=>find('[data-lj-map="reading-filter"]')?.getAttribute('aria-pressed')===expected});
      anchor=await target('[data-lj-map="reading-filter"]');
    }
    else if(action==='map.doubleClickAppend'){
      await page('map');
      const item=await entity(p.entity||'cafe');
      if(ui().state.selectedId!==item.id){
        if(find('[data-map-query]')?.value) await field('[data-map-query]','');
        await ui().selectEntity(item,{locate:true});
      }
      const title=await waitForWorkflow(()=>{
        const focus=selectedMapFocus(item.id);
        return focus?.matches?.('[data-map-title]')?focus:find('[data-map-title]:not(.is-placeholder-title)');
      },'等待地图地点大标题');
      const input=hostDocument.getElementById('send_textarea'),before=input.value;
      title.dispatchEvent(new (doc().defaultView.MouseEvent)('dblclick',{bubbles:true}));
      await waitForWorkflow(()=>input.value!==before,'双击标题追加地名');
      context.chat=[...context.chat.slice(0,-1),{is_user:true,mes:input.value}];
      anchor=input;
    }
    else if(action==='map.full'){
      await page('map');
      const desktop=ui().layout==='desktop', open=p.open!==false;
      const state=()=>desktop?Boolean(doc().getElementById('work7')?.classList.contains('side-off')):Boolean(find('[data-page-root="fullmap"]'));
      if(state()!==open)await click(mapFullButton(),{after:()=>state()===open});
      anchor=await target(mapFullButton());
    }
    else if(action==='map.origin'||action==='map.destination'){const kind=action.split('.')[1],selectedId=ui().state.selectedId,key=kind==='origin'?'routeOrigin':'routeDestination';await click(`[data-lj-map="${kind}"]:not([data-map-entity])`,{after:()=>ui().state[key]?.id===selectedId});anchor=await target('[data-lj-map="depart"]');}
    else if(action==='map.append'||action==='map.depart'){
      const input=hostDocument.getElementById('send_textarea'),before=input.value;
      if(action==='map.append'){
        const id=ui().state.selectedId, rowButton=id && activeMapRow(id)+' [data-lj-map="append"]';
        const button=rowButton && find(rowButton) ? rowButton : '[data-lj-map="append"]:not([data-map-entity])';
        if(find(button))await click(button);
        else {
          const title=selectedMapFocus(id);
          if(!title?.matches('[data-map-title]'))throw new Error('地图未显示要追加的地点名称');
          title.dispatchEvent(new (doc().defaultView.MouseEvent)('dblclick',{bubbles:true}));
        }
      }else await click('[data-lj-map="depart"]');
      await waitForWorkflow(()=>input.value!==before,'追加示例聊天');context.chat=[...context.chat.slice(0,-1),{is_user:true,mes:input.value}];anchor=input;
    }
    else if(action==='map.travel'){const mode=p.mode==='walk'?'walking':p.mode;await click(`[data-lj-map="travel"][data-map-travel="${mode}"]`);anchor=await waitForWorkflow(()=>{const node=find('[data-lj-map="depart"]');return node&&!node.disabled?node:null;},'等待出行估算');}
    else if(action==='browse.locate'){await locate(p.entity);anchor=await target('[data-browse-detail]');}
    else if(action==='browse.children'){await locate(p.entity||'hall');const id=(await entity(p.entity||'hall')).id;await click(`[data-enter="${id}"]`);anchor=await target('#loc10List,#regionList');}
    else if(action==='browse.parent'){await locate('hall');anchor=await target('#regionCrumb,#loc10ListHead');}
    else if(action==='browse.favorite'||action==='browse.hidden'){const item=await locate(p.entity);const selector=`[data-action="${action.replace('.','-')}"][data-id="${item.id}"]`;const node=await target(selector);if((node.getAttribute('aria-pressed')==='true')!==Boolean(p.value)){const revision=bridge.store.read().revision;await click(selector,{after:()=>bridge.store.read().revision>revision});}anchor=await target(selector);}
    else if(action==='place.read'){
      if(p.from==='map'){
        await page('map');
        const item=await entity(p.entity||'cafe');
        if(ui().state.selectedId!==item.id)throw new Error('地图尚未选中要阅读的示例地点。');
        const readButton='[data-lj-map="read"]:not([data-map-entity])';
        const row=activeMapRow(item.id);
        if (!find(readButton) && find(row)) {
          const detail=row+' [data-lj-map="search-open-detail"]';
          const name=row+' [data-lj-map="search-choose"]';
          if (find(detail)) await click(detail);
          else {
            if (!find('.lj-search-reclick-hint')) await click(name,{after:()=>find('.lj-search-reclick-hint')||find(readButton)});
            if (!find(readButton)) await click(name);
          }
        }
        await click(readButton);
      }else{
        const item=await locate(p.entity);await ui().openReader(item);
      }
      anchor=await target('.lj-reader-overlay');
    }
    else if(action==='place.exclusive'){
      const item=await locate(p.entity);
      if(!bridge.engine.authorPlaceExclusiveEntriesFor(item.id).some(entry=>entry.id===p.entryId))throw new Error('地点没有本章的示例专属词条。');
      const edit=`[data-exclusive-action="edit"][data-entry-id="${p.entryId}"]`;
      const modal='[data-lj-exclusive-modal]';
      if(p.openEditor||p.saveDates){
        if(!find(modal))await click(edit);
        if(p.saveDates){
          const [startDate,endDate]=p.saveDates;
          await field(`${modal} [data-ex-start-date]`,startDate);
          await field(`${modal} [data-ex-end-date]`,endDate);
          await click(`${modal} [data-ex-save]`,{after:()=>!find(modal)});
          const saved=bridge.engine.placeExclusiveEntriesFor(item.id,bridge.store.read()).find(entry=>entry.id===p.entryId)?.conditions;
          if(saved?.startDate!==startDate||saved?.endDate!==endDate)throw new Error('专属词条没有保存本步设定的日期。');
        }else anchor=await target(modal);
      }
      if(!anchor)anchor=(await target(edit)).closest('[data-exclusive-section]');
    }
    else if(action==='place.open'){if(p.isNew){await page('region');await ui().placeEditor.open(null,{isNew:true,parentId:DEMO_IDS.city,tab:p.tab||'data'});lastNewId=ui().state.placeEditor.id;}else await ui().placeEditor.open(await entity(p.entity||'cafe'),{tab:p.tab||'data'});anchor=await target('.lj-place-editor');}
    else if(action==='place.fill'){
      for(const [key,value]of Object.entries(p.fields||{})){if(key==='body'){if(ui().state.placeEditor.tab!=='text')await click('[data-place-edit="tab"][data-tab="text"]');await field('[data-place-body]',value);}else{const textFields=['summary'];if(textFields.includes(key)&&ui().state.placeEditor.tab!=='text')await click('[data-place-edit="tab"][data-tab="text"]');await field(`[data-place-field="${key}"]`,value);}}
      if(p.type){
        const trigger=await target('.lj-place-type-trigger');
        const select=trigger.parentElement.querySelector('[data-place-type]'), options=[...select.options];
        const id=p.type==='in.food.cafe'?'in.dining.cafe-sweets.boutique-cafe':p.type;
        const option=options.find(row=>row.value===id)||options.find(row=>row.textContent.includes(p.type))
          ||(id==='in.dining.cafe-sweets.boutique-cafe' && options.find(row=>/咖啡/.test(row.textContent)));
        if(!option)throw new Error('没有示例类型 '+p.type);
        select.value=option.value;select.dispatchEvent(new select.ownerDocument.defaultView.Event('change',{bubbles:true}));
      }
      if(p.parent){const parent=await entity(p.parent);await field('[data-place-parent-query]',parent.name||parent.label);await click('[data-place-edit="parent-search"]');await click(`[data-place-edit="parent"][data-id="${parent.id}"]`);}
      anchor=await target('.lj-place-content');
    }
    else if(action==='place.pick'){await click('[data-place-edit="pick"]',{after:()=>Boolean(ui().state.placeEditor?.picker)});anchor=await target('[data-position-picker]');}
    else if(action==='place.confirmPosition'){
      preparePosition(step);
      preparedPositionForStep=null;
      await click('[data-lj-map="pick-confirm"]',{after:()=>ui().state.page==='region'&&!ui().state.placeEditor?.picker});anchor=await target('.lj-place-editor');
    }
    else if(action==='place.save'){if(find('[data-pm-action="back-preview"]'))await click('[data-pm-action="back-preview"]');const revision=bridge.store.read().revision;await click('[data-place-edit="save"]',{after:()=>bridge.store.read().revision>revision&&!ui().state.placeEditor});anchor=await target('[data-browse-detail]');}
    else if(action==='bindings.open'){await click('[data-place-edit="tab"][data-tab="bindings"]');anchor=await target('.lj-material-toolbar');}
    else if(action==='bindings.add'){await click('[data-pm-action="add"]');anchor=await target('[data-pm-query]');}
    else if(action==='bindings.choose'){const id=material(p.material),name=ui().engine.data.materialLibrary.categories[id].name;await field('[data-pm-query]',name);await click(`[data-pm-choice="${id}"]`);anchor=await target(`[data-pm-choice="${id}"]`);}
    else if(action==='bindings.complete'){await click('[data-pm-action="complete"]');anchor=await target('.lj-material-toolbar');}
    else if(action==='bindings.preview'){lastMaterial=p.material||lastMaterial;if(find('[data-pm-action="back-preview"]'))await click('[data-pm-action="back-preview"]');await click(`[data-pm-action="preview"][data-id="${material(lastMaterial)}"]`);anchor=await target('.lj-material-preview-body');}
    else if(action==='bindings.edit'){await click('[data-pm-action="edit-material"]',{after:()=>Boolean(find('.lj-reader-overlay textarea'))});anchor=await target('.lj-reader-overlay');}
    else if(action==='material.reader')anchor=await readMaterial(p.material);
    else if(action==='material.edit'){await click('[data-reader="edit"]');anchor=await target('.lj-reader-overlay textarea');}
    else if(action==='material.save'){if(!find('.lj-reader-overlay textarea'))await click('[data-reader="edit"]');await field('.lj-reader-overlay textarea',p.text);const revision=bridge.store.read().revision;await click('[data-reader="save"]',{after:()=>bridge.store.read().revision>revision&&!ui().reader.isDirty()&&!find('[data-reader-state]')?.textContent.includes('正在保存')});anchor=await target('.lj-reader-overlay');}
    // LJ-R28-TOUR-MATERIAL: use the displayed return bar and the current shared conditions editor.
    else if(action==='material.returnPlace'){
      const draft=ui().state.placeMaterialReturn?.draft;
      if(!draft)throw new Error('没有可返回的地点草稿');
      await click(materialReturnButton,{after:()=>returnedToDraft(draft)});
      anchor=await target('.lj-place-editor');
    }
    else if(action==='material.keywords'){
      await openMaterialConditions();
      await revealConditionField('activationKeywords');
      await modalField('activationKeywords',p.keywords);
      await saveDialog();
      anchor=await target('.lj-reader-overlay');
    }
    else if(action==='material.addCategory'){await ui().locateMaterialNode('layer:IN');await click('[data-material-action="add"]');await click('dialog[open] [data-choice="category"]');await modalField('name',p.name||'窗边座位');await saveDialog();anchor=await target('#pkg10Roots,#packageRoots');}
    else if(action==='conditions.open')anchor=await openMaterialConditions();
    else if(action==='conditions.fill'){
      for(const [key,value] of Object.entries(p)){
        await revealConditionField(key);
        await modalField(key,key==='regionId'&&value==='unrestricted'?'@any':value);
      }
      anchor=await target('dialog[open].lj-condition-dialog');
    }
    else if(action==='conditions.save'){await saveDialog();anchor=await target('.lj-reader-overlay');}
    else if(action==='settings.open'){
      const tab=p.tab||'common';
      if(step.practice){
        if(!onSettingsTab(tab))await click(settingsOpener(tab),{after:()=>onSettingsTab(tab)});
      }else await ui().openSettings(tab);
      anchor=await target('#set12Content,#settingsScroll');
    }
    else if(action==='settings.set')anchor=await settingsSet(p);
    else if(action==='settings.save'){
      const revision=bridge.store.read().revision;
      await click(`[data-settings-action="save-all"],[data-settings-action="save-${p.scope}"]`,{after:()=>settingsSaveFinished(revision)});
      anchor=await target('#lj-settings-status');
    }
    else if(action==='diagnostic.preview'){
      const refreshed=await openPreview();
      if(!refreshed){const prior=preview();await click(previewButton,{after:()=>previewChanged(prior)});}
      verifyPreview(p);await showDiagnosticTab(p.tab);
      if(p.historyTag){
        const details=await target('.lj-channel-card:has([data-lj-diag-settings="IN"]) > details');
        if(!details.open)await click('.lj-channel-card:has([data-lj-diag-settings="IN"]) > details > summary');
      }
      anchor=resultTarget(step)||await target(`[data-lj-diag-tab="${p.tab||'results'}"]`);
    }
    else if(action==='diagnostic.show'){await openDiagnostic();await showDiagnosticTab(p.tab);anchor=await target('[data-lj-diag-tab][aria-pressed="true"]');}
    else if(action==='diagnostic.openResult'){const id=packageId(p.material||lastMaterial);await click(`[data-lj-diag-package="${id}"]`);anchor=await target('.lj-reader-overlay');}
    else if(action==='diagnostic.openSettings'){await click(`[data-lj-diag-settings="${p.channel}"]`);anchor=await target(`#lj-channel-${p.channel}`);}
    else if(action==='illustration'){showIllustration(p);return {surface:'illustration',target:null};}
    else throw new Error('未知导览步骤：'+action);
    anchor=resultTarget(step)||anchor;
    if(anchor?.isConnected)anchor.scrollIntoView({block:'nearest',inline:'nearest'});
    return {target:anchor,surface:anchor?.ownerDocument===hostDocument?'host':'workspace'};
  }
  return {perform,preparePractice,cueTarget,resultTarget,find,target,getLastNewId:()=>lastNewId};
}
