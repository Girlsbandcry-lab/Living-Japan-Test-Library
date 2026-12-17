// LJ-PILOT-MAT · 只收放输入控件，条件的含义、校验和入库仍由原表单负责。
import {pointNext,showChange} from './guide-feedback.js';

// LJ-SCENE-WORD-HINT · 分类与地点专属切片共用这句提示。
export const sceneWordHint='须满足所列条件，同时提到任一场内词。';

function command(doc,key,id,text,label=text) {
  const button=doc.createElement('button');
  button.type='button';
  button.dataset[key]=id;
  button.textContent=text;
  button.setAttribute('aria-label',label);
  button.title=label;
  return button;
}

export function bringIntoEditor(node) {
  if (!node?.isConnected) return;
  const pane=node.closest('.lj-me-scroll');
  if (!pane) {
    node.scrollIntoView({block:'nearest',inline:'nearest'});
    return;
  }
  const area=pane.getBoundingClientRect(), box=node.getBoundingClientRect();
  const sticky=pane.querySelector('[data-slice-review].is-short');
  const top=area.top+(sticky?.offsetHeight || 0)+8;
  if (box.top<top || box.height>area.bottom-top-10) pane.scrollTop+=box.top-top;
  else if (box.bottom>area.bottom-10) pane.scrollTop+=box.bottom-area.bottom+10;
}

// 单端尚缺时只标出它的搭档。两端都空，以及预设同时填好时，不催填。
export function markConditionPair(start,end,notify=true) {
  if (!start || !end) return null;
  const hasStart=Boolean(start.value.trim()), hasEnd=Boolean(end.value.trim());
  const missing=hasStart===hasEnd?null:hasStart?end:start;
  for (const input of [start,end]) {
    const label=input.closest('label'),needed=input===missing;
    if (label.classList.contains('lj-me-missing')===needed) continue;
    label.classList.toggle('lj-me-missing',needed);
    if (!needed) {
      input.removeAttribute('aria-invalid');
      continue;
    }
    input.setAttribute('aria-invalid','true');
    if (notify && !input.closest('[hidden]')) showChange(label.querySelector('span'));
  }
  return missing;
}

// Each group keeps the original controls connected to their own form and listeners.
// A draft may keep this view-only map while navigating between its slices.
export function mountConditionShelf(host,groups,memory=new Map()) {
  const doc=host.ownerDocument, tray=doc.createElement('div');
  tray.className='lj-condition-tray';
  host.classList.add('lj-condition-shelf');
  const readValue=e=>e.type==='button'?e.getAttribute('aria-pressed')==='true':e.type==='checkbox' || e.type==='radio'?e.checked:e.value;
  const writeValue=(control,value)=>{
    if(control.type==='button')control.setAttribute('aria-pressed',String(value));
    else if (typeof value==='boolean') control.checked=value;
    else control.value=value;
  };
  // LJ-WEATHER-EXCLUDE · 同一块里以最后选中或恢复的天气为准。
  const weather=new Map(), choice=control=>control.dataset.exChoice ?? control.value;
  for (const {id,label,nodes,defaults={}} of groups) {
    const fields=nodes.filter(Boolean);
    if (!fields.length) continue;
    const row=doc.createElement('div'), body=doc.createElement('div');
    row.className='lj-condition-item';
    row.dataset.condition=id;
    body.className='lj-condition-controls';
    body.append(...fields);
    const controls=[...body.querySelectorAll('input:not([type=hidden]),select,textarea,button[data-ex-choice][aria-pressed]')];
    const opposite=id==='weatherTypes'?'excludedWeatherTypes':id==='excludedWeatherTypes'?'weatherTypes':null;
    if(opposite)weather.set(id,controls);
    const blank=controls.map(e=>defaults[e.name] ?? (typeof readValue(e)==='boolean'?false:''));
    const read=()=>controls.map(readValue);
    const set=values=>{
      controls.forEach((control,index)=>writeValue(control,values[index]));
      controls.at(-1)?.dispatchEvent(new Event('input',{bubbles:true}));
    };
    const populated=()=>controls.some((e,i)=>readValue(e)!==blank[i]);
    const slot=memory.get(id) || {};
    // Do not replay a set of weekdays or months against a different calendar.
    const structure=()=>JSON.stringify(controls.map(e=>[e.name,e.type,e.options?[...e.options].map(o=>o.value):e.type==='button'?e.dataset.exChoice:e.type==='checkbox'?e.value:'']));
    if (slot.before && slot.shape!==structure()) delete slot.before;
    memory.set(id,slot);
    const add=command(doc,'conditionAdd',id,'＋'+label,'添加'+label);
    const undo=command(doc,'conditionUndo',id,'↶ 恢复'+label);
    const remove=command(doc,'conditionRemove',id,'×','移除'+label);
    row.append(body,remove);
    host.append(row);
    tray.append(add,undo);
    function display(open) {
      slot.open=open;
      row.hidden=!open;
      add.hidden=open;
      undo.hidden=open || !slot.before;
    }
    function expand(restore) {
      display(true);
      if (restore) set(slot.before);
      delete slot.before;
      const focus=body.querySelector('input:checked,button[data-ex-choice][aria-pressed="true"]') || controls.find(e=>!e.disabled);
      focus?.focus({preventScroll:true});
      bringIntoEditor(row);
      (restore?showChange:pointNext)(body);
    }
    add.onclick=()=>expand(false);
    undo.onclick=()=>expand(true);
    remove.onclick=()=>{
      const hadValue=populated();
      if (hadValue) {slot.before=read();slot.shape=structure();}
      display(false);
      if (hadValue) set(blank);
      const target=hadValue?undo:add;
      target.focus({preventScroll:true});
      bringIntoEditor(target);
      showChange(target);
    };
    const reflectValues=()=>{
      if (opposite) {
        const selected=new Set(controls.filter(readValue).map(choice));
        for (const other of weather.get(opposite) || []) {
          if (readValue(other) && selected.has(choice(other))) writeValue(other,false);
        }
      }
      if(row.hidden && populated()){delete slot.before;display(true);}
    };
    body.addEventListener('input',reflectValues);
    body.addEventListener('change',reflectValues);
    display(populated() || Boolean(slot.open));
  }
  if (tray.childElementCount) host.append(tray);
}
