// HD-STUDIO-AUDIENCE · 全选只记住本次选中的待做项目，之后新增的地点不跟随。
import {workLabel,todo,accompanies,pathOf,scopeTargets,targetScope} from './ledger.mjs';
import {btn,esc,jobOptions,sourceName} from './layout.mjs';
import {toggleChoice} from './titles.mjs';

export function destinations({read,env,modal,bulk}){
  let selection;
  const rows=()=>Array.from(document.querySelectorAll('#destinations label:not([hidden]) input'));
  function paint(){
    const list=rows(),n=list.filter(x=>x.checked).length;
    const checks=[...document.querySelectorAll('#destinations input:checked')];
    const search=document.querySelector('#searchDest');
    document.querySelector('#targetTools').innerHTML=bulk('target',search?.value?'筛选结果':'待做项目',list.length,n,selection.expanded);
    document.querySelector('[data-do="saveTargets"]').textContent=checks.length?'确定 · '+checks.length+' 项':selection.auto?'恢复按单随附':'仅给统筹';
  }
  function show(select,prev){
    const p=read();
    const isRef=Boolean(select.dataset.scope||select.form?.id==='ref');
    const old=select.dataset.previous||select.querySelector('option[selected]')?.value||(isRef?'auto':'lead');
    select.value=old;
    const list=todo(p);
    if(!list.length)throw Error('待做项目已经全部保存。');
    const target=select.dataset.scope||select.dataset.decision;
    const reference=p.refs.find(r=>r.id===target);
    const fact=p.notes.find(n=>n.id===target);
    const title=reference?sourceName(reference,p.refs):fact?.text||select.form?.elements.title?.value||select.form?.elements.text?.value||'';
    selection={select,prev,isRef,auto:isRef&&scopeTargets(old).auto,expanded:true};
    const content=list.map(j=>{
      const suffix=list.some(x=>x.id!==j.id&&x.name===j.name)?' · 第 '+(p.jobs.indexOf(j)+1)+' 项':'';
      const parent=j.term?j.parentLabel:pathOf(env(),p,j.parentId).slice(-2).join(' / ');
      return `<label class="check"><input type="checkbox" value="${esc(j.id)}" ${accompanies(old,j.id)?'checked':''}><span>${esc(j.name)}${suffix}${j.held?'（暂不派）':''}<small>${esc(workLabel(j))} · ${esc(parent)}</small></span></label>`;
    }).join('');
    const search=list.length>6?'<input type="search" id="searchDest" aria-label="查找待做项目" placeholder="按名称或所属地区、地点查找">':'';
    modal('targets','指定随单项目',`<div class="recipientTitle" title="${esc(title)}">${esc(title)}</div>${search}<div id="targetTools"></div>
      <div id="destinations">${content}</div>`,btn('close','返回','ghost')+btn('saveTargets','确定','primary'),'narrow');
    paint();
  }
  function search(value){
    const key=value.trim().toLowerCase();
    for(const label of document.querySelectorAll('#destinations label'))label.hidden=!label.textContent.toLowerCase().includes(key);
    paint();
  }
  function toggle(mode){
    if(!mode)selection.expanded=!selection.expanded;
    else for(const row of rows())row.checked=toggleChoice(mode,row.checked);
    paint();
  }
  function end(keep){
    const {select,prev,isRef,auto}=selection;
    const ids=Array.from(document.querySelectorAll('#destinations input:checked'),el=>el.value);
    const value=targetScope(ids,auto);
    if(keep){
      select.innerHTML=jobOptions(read(),value,{allowAuto:isRef});
      select.value=value;
      select.dataset.previous=value;
    }
    selection=null;
    return {select,prev,value};
  }
  return {show,search,paint,toggle,end};
}
