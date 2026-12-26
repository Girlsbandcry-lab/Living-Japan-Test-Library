import { DEMO_IDS } from '../src/workflow-demo-data.js';
import { areaState } from '../src/area-environment.js';
import { validateCalendarDefinition } from '../src/world-calendar.js';
import { calendarWords } from './realm-calendar-editor.js';

export async function waitForWorkflow(test, message = '等待演示界面', timeout = 10000) {
  const start=Date.now();let value,delay=0;
  while(!(value=await test())) {
    if(Date.now()-start>timeout)throw new Error(message+'：界面未就绪');
    await new Promise(resolve=>setTimeout(resolve,delay));
    delay=30;
  }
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


export function revealWorkflowTarget(node, destination) {
  // A clickable sliver is enough to draw a ring, but not enough to read the control.
  node?.scrollIntoView({block:workflowTargetRect(node,destination)?'nearest':'center',inline:'nearest'});
  return node;
}

export const WORKFLOW_ACTIONS = Object.freeze(['read','click','field']);
export function createWorkflowDriver({bridge,getView,hostDocument,context}) {
  const doc=()=>getView().uiDocument;
  const owner=selector=>selector==='#send_textarea'?hostDocument:doc();
  function find(selector) {
    return [...owner(selector).querySelectorAll(selector)].find(workflowElementRendered);
  }
  const scroll=node=>revealWorkflowTarget(node,hostDocument);
  const target=async selector=>scroll(await waitForWorkflow(()=>find(selector),'等待 '+selector));
  async function begin(at) {
    if (!at) return;
    const view=getView();
    if (at==='package') {
      await view.ui.showPage('package');
      await target('[data-layer="TN"]');
    } else if (at==='lightGroup') {
      await view.ui.showPage('region',{locating:true});
      await view.ui.openRegionGroups(DEMO_IDS.lightGroup);
      await target('[data-rg="environment"]');
    } else {
      await view.ui.showPage('region');
      const item=at==='city'?await bridge.catalog.browseNode(DEMO_IDS.city):await bridge.catalog.resolve(DEMO_IDS[at],{regionCode:'13'});
      await view.modules.region.locate(item);
      await target(at==='city'?'[data-weather-area][data-place-name="示例市"]':'[data-action="browse-edit"][data-id="'+item.id+'"]');
    }
  }
  let prepared;
  async function prepare(step) {
    if (prepared!==step) {
      await begin(step.before);
      prepared=step;
    }
    return target(step.target);
  }
  function resultTarget(step) {
    return find(step.result||step.target);
  }
  function groupResult(check,node) {
    const data=getView().ui.engine.data;
    const id='group:'+DEMO_IDS.lightGroup;
    const count=tab=>Number(doc().querySelector('.lj-env-group [data-env="filter"][data-show="'+tab+'"]')?.textContent.match(/\d+/)?.[0]);
    if(check==='groupLight') {
      return count('kept')===19 && count('changed')===0 && !!find('[data-env-area="'+id+'"]');
    }
    const changes=areaState(data,{id:DEMO_IDS.city}).changes;
    if(!changes.some(r=>r.owner===id && r.kind==='replace' && r.base==='二十一点至午夜' && r.label==='巷中夜雾'))return false;
    if(check==='groupOne')return changes.length===1 && count('kept')===17 && count('changed')===1;
    if(changes.length!==2 || !changes.some(r=>r.owner===id && r.kind==='hide' && r.base==='昼夜长短'))return false;
    if(check==='groupTwo')return count('kept')===16 && count('changed')===2;
    const text=node.textContent.trim(),full=node.closest('pre').textContent;
    return text && full.split(text).length===2 &&
      ['builtin:tn.light.slot-21-24:30','builtin:tn.light.daylength:06'].every(key=>
        !full.includes(data.materialLibrary.fragments[key].body.trim()));
  }
  function verified(step) {
    const node=resultTarget(step);
    if (!node) return false;
    if (step.action==='field' && find(step.target)?.value.trim()!==step.value) return false;
    if (step.contains && !(node.value||node.textContent).includes(step.contains)) return false;
    if (step.check==='layer' && !find(step.target)?.classList.contains('on')) return false;
    if (step.check==='closedSearch' && find(step.target)) return false;
    if (step.check==='origin' && getView().ui.state.routeOrigin?.id!==DEMO_IDS.cafe) return false;
    if (step.check==='destination' && getView().ui.state.routeDestination?.id!==DEMO_IDS.court) return false;
    if (step.check==='savedCalendar' && find('dialog[open] [data-realm-save]')) return false;
    if (step.check?.startsWith('group') && !groupResult(step.check,node)) return false;
    if (step.check==='climateTrial') {
      const pre=node.closest('pre'),full=pre.textContent;
      const original=getView().ui.engine.data.materialLibrary.fragments;
      for(const id of ['demo.climate.mist','builtin:tn.weather.fog:03']){
        const text=pre.querySelector('[data-env-fragment="'+id+'"]')?.textContent.trim();
        if(!text || full.split(text).length!==2)return false;
      }
      if(full.includes(original['builtin:tn.weather.fog:05'].body.trim()))return false;
    }
    if (step.result==='#send_textarea') context.chat.at(-1).mes=node.value;
    return true;
  }
  async function preparePractice(step) {
    const control=await prepare(step);
    const hint=step.free?'可以自己取名，填好后点「下一步」。':step.option?'请选择「'+step.option+'」。':step.action==='field'?'本步请照填，后面会按此查找。':'点橙框内的控件，或看示范。';
    function answer() {
      const value=control.value.trim();
      if (!value) return {value,hint};
      const issues=[];
      if (step.free==='seasons') validateCalendarDefinition({seasonNames:calendarWords(value)},'calendar',issues);
      return {value,error:issues[0]?.message};
    }
    if (step.free && step.answer) write(control,step.value);
    return {owner:owner(step.target),selector:step.target,hint,target:()=>find(step.target),verify:()=>verified(step),
      answer:step.free?answer:null, keep(value){step.answer=true;step.value=value;}};
  }
  function write(control,value) {
    if (control.value===value) return;
    control.value=value;
    const change=control.matches('select')?'change':'input';
    control.dispatchEvent(new (control.ownerDocument.defaultView.Event)(change,{bubbles:true}));
  }
  async function perform(step) {
    const control=await prepare(step);
    if (step.action==='field') {
      write(control,step.value);
    } else if (step.action==='click') {
      await waitForWorkflow(()=>!control.matches(':disabled,[aria-disabled="true"],[inert] *'),'等待操作可用');
      if(step.check==='season') control.querySelector('label:last-child input').click();
      else control.click();
    }
    await waitForWorkflow(()=>verified(step),step.title);
    return {target:resultTarget(step)};
  }
  return {begin,perform,preparePractice,resultTarget};
}
