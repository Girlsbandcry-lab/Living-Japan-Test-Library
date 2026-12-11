import {UNCATEGORIZED, worldbookCategory} from '../src/worldbook-categories.js';
import {comparePhoneticHeadNames} from '../src/cast-character-reader.js';
import {WORLDBOOK_CLASSIFIER_LABEL} from '../src/sub-api-bindings.js';
import {esc} from './dom.js';

const lamps = {blue:'蓝灯常驻',green:'绿灯关键词',grey:'灰灯停用'};
const PAGE = 75;

export function worldbookClassificationStatus(start, now = Date.now(), tags, total) {
  const elapsed = Math.max(0, Math.floor((now - start) / 1000));
  if (!tags) return `正在分类 · ${elapsed} 秒`;
  const categories = [...tags.values()].map(worldbookCategory).filter(label=>label!==UNCATEGORIZED);
  return `已分类 ${categories.length}/${total} 条 · ${new Set(categories).size} 类 · 用时 ${elapsed} 秒`;
}

// Show the original text as text nodes. Opening a row keeps the current filters, selections and scroll.
export function readWorldbookEntryInline(entry, row) {
  const active = row.querySelector('[data-wbp-preview]');
  const button = row.querySelector('[data-wbp-act="read"]');
  button.textContent = active ? '看全文' : '收起全文';
  button.setAttribute('aria-expanded',String(!active));
  if (active) { active.remove(); return; }
  const preview = row.ownerDocument.createElement('pre');
  preview.dataset.wbpPreview = '';
  preview.className = 'lj-wbp-preview';
  preview.tabIndex = 0;
  preview.setAttribute('aria-label',entry.title+' 全文');
  preview.textContent = entry.content || '（正文为空）';
  row.append(preview);
}

export function mountWorldbookPicker(host, {
  entries=[], tags=new Map(), state={}, getPurpose, setPurpose, purposes=[['selected','选用']],
  onSelectionChange=()=>{}, onClassify, classifier, onError, busy=false, onRead, classificationStatus='',
}) {
  if (!host) return;
  const byKey = new Map(entries.map(e=>[e.entryKey,e]));
  const counts = new Map(), lightCounts={blue:0,green:0,grey:0};
  const categoryOf=entry=>worldbookCategory(tags.get(entry.entryKey));
  for (const entry of entries) {
    lightCounts[entry.light]++;
    const tag=categoryOf(entry);
    counts.set(tag,(counts.get(tag)||0)+1);
  }
  Object.assign(state,{
    filter:state.filter?.startsWith('ai:')&&!counts.has(state.filter.slice(3))?'all':state.filter||'all',
    query:state.query||'',sort:state.sort||(tags.size?'groups':'default'),purpose:state.purpose||purposes[0][0],
  });
  const totals=()=>entries.filter(e=>getPurpose(e)).length;
  const options=(values,current)=>values.map(([k,v])=>`<option value="${esc(k)}" ${k===current?'selected':''}>${esc(v)}</option>`).join('');
  const button=(act,label)=>`<button type="button" data-wbp-act="${act}">${label}</button>`;
  host.classList.add('lj-wbp');
  host.innerHTML=`<div class="lj-wbp-tools"><input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="search" data-wbp-search aria-label="搜索世界书条目" placeholder="搜条目名、UID 或触发词" value="${esc(state.query)}">
    <select data-wbp-sort aria-label="目录排序">${options([['default','原书顺序'],['groups','按 AI 细类分组'],['phonetic_asc','按名称升序'],['phonetic_desc','按名称倒序'],['core_asc','略前缀按名称']],state.sort)}</select>
    ${classifier?`<label class="lj-wbp-classifier">${WORLDBOOK_CLASSIFIER_LABEL} <select data-wbp-classifier>${classifier.options()}</select></label>`:''}
    ${onClassify?`<button type="button" data-wbp-act="classify" ${busy||!entries.length?'disabled':''}>${busy?'正在分类…':tags.size?'重新分类':'开始分类'}</button>`:''}
    <button type="button" data-wbp-act="batch" aria-haspopup="dialog" aria-expanded="false">批量勾选</button></div>
    ${classificationStatus ? `<small data-wbp-status>${esc(classificationStatus)}</small>` : ''}
    <div class="lj-wbp-categories" data-wbp-filters></div>
    <div class="lj-wbp-list lj-cmodal-entry-scroll" data-wbp-list></div>
    <div class="lj-wbp-pop" popover="auto" role="dialog" aria-label="批量勾选">
      ${purposes.length>1?`<label>勾选用途 <select data-wbp-purpose>${options(purposes,state.purpose)}</select></label>`:''}
      ${button('all','全选当前结果')}${button('invert','反选当前结果')}${button('blue','一键快选蓝灯')}${button('clear','清空已选')}
    </div>`;
  const filters=host.querySelector('[data-wbp-filters]'), list=host.querySelector('[data-wbp-list]'), pop=host.querySelector('[popover]');
  const batch=host.querySelector('[data-wbp-act="batch"]');
  let visible=[];
  const limitByGroup=new Map(state.visibleLimits || []);
  const collapsed = new Set(state.collapsed || []);
  function drawFilters(){
    const n=totals();
    const labels=[['all','全部',entries.length],['selected','已勾',n],
      ...Object.entries(lamps).map(([key,label])=>[key,label,lightCounts[key]]),
      ...[...counts].map(([tag,count])=>['ai:'+tag,tag,count])];
    filters.innerHTML=labels.map(([key,label,count])=>`<button type="button" data-wbp-filter="${esc(key)}" aria-pressed="${state.filter===key}">${esc(label)} (${count})</button>`).join('');
    const clear=pop.querySelector('[data-wbp-act="clear"]');
    clear.disabled=!n;clear.dataset.clearReady=String(Boolean(n));
  }
  function row(entry) {
    const purpose=getPurpose(entry)||'', key=esc(entry.entryKey);
    return `<div class="lj-wbp-row${state.lastRead===entry.entryKey?' is-last-read':''}" data-wbp-row="${key}">
      <label><input type="checkbox" data-wbp-check ${purpose?'checked':''}><span class="lj-wbp-lamp" data-light="${entry.light}" title="${lamps[entry.light]}">${{blue:'🔵',green:'🟢',grey:'⚪'}[entry.light]}</span><span>${esc(entry.title)}</span></label>
      <small>${esc(entry.bookName)} · #${esc(entry.uid)}${tags.has(entry.entryKey)?' · '+esc(tags.get(entry.entryKey)):''}</small>
      <div>${purposes.length>1?`<select data-wbp-row-purpose aria-label="条目用途">${options([['','不选'],...purposes],purpose)}</select>`:''}
      ${onRead?button('read','看全文'):''}</div></div>`;
  }
  function drawRows() {
    const q=state.query.trim().toLowerCase(), f=state.filter;
    visible=entries.filter(e=>(f==='all'||(f==='selected'&&getPurpose(e))||f===e.light||(f.startsWith('ai:')&&categoryOf(e)===f.slice(3)))&&
      (!q||[e.title,e.bookName,e.uid,...(e.keys||[]),categoryOf(e)].join(' ').toLowerCase().includes(q)));
    if (['phonetic_asc','phonetic_desc','core_asc'].includes(state.sort)) visible.sort((a,b)=>comparePhoneticHeadNames(a.title,b.title,state.sort==='phonetic_desc'?'desc':'asc',{stripRoutePrefix:state.sort==='core_asc'}));
    const groups=new Map(), grouped=counts.size>0 && state.sort==='groups' && !f.startsWith('ai:');
    for(const e of visible){
      const name=grouped?categoryOf(e):'';
      if(!groups.has(name))groups.set(name,[]);
      groups.get(name).push(e);
    }
    list.innerHTML=[...groups].map(([name,items])=>{
      const max=limitByGroup.get(name)||PAGE;
      const body=items.slice(0,max).map(row).join('')+(items.length>max?`<button type="button" data-wbp-more="${esc(name)}">继续显示（余 ${items.length-max} 条）</button>`:'');
      if(!grouped)return body;
      return `<details data-wbp-group="${esc(name)}" ${collapsed.has(name)?'':'open'}><summary>${esc(name)} (${items.length})</summary>${body}</details>`;
    }).join('')||'<small>当前筛选没有条目。</small>';
  }
  function updated(){
    drawFilters();drawRows();onSelectionChange();
  }
  function set(entry,purpose){ if((getPurpose(entry)||'')!==purpose)setPurpose(entry,purpose); }
  host.oninput=event=>{
    if(!event.target.matches('[data-wbp-search]'))return;
    state.query=event.target.value; list.scrollTop=0;drawRows();
  };
  host.onchange=async event=>{
    const target=event.target;
    if(target.matches('[data-wbp-classifier]')) {
      const start=host.querySelector('[data-wbp-act="classify"]');
      target.disabled=true;
      if (start) start.disabled=true;
      try { await classifier.save(target.value); }
      catch (error) { target.innerHTML=classifier.options(); onError?.(error); }
      finally { target.disabled=false; if (start) start.disabled=busy||!entries.length; }
      return;
    }
    if(target.matches('[data-wbp-sort]')){state.sort=target.value;state.sortChosen=true;drawRows();return;}
    if(target.matches('[data-wbp-purpose]')){state.purpose=target.value;return;}
    const e=byKey.get(target.closest('[data-wbp-row]')?.dataset.wbpRow);
    if(e&&target.matches('[data-wbp-check],[data-wbp-row-purpose]')){
      set(e,target.matches('[data-wbp-check]')?(target.checked?state.purpose:''):target.value);
      updated();
    }
  };
  host.onclick=event=>{
    const target=event.target.closest('button,summary');
    if(!target)return;
    if(target.tagName==='SUMMARY'){
      const details=target.parentElement;
      if(details.open)collapsed.add(details.dataset.wbpGroup);else collapsed.delete(details.dataset.wbpGroup);
      state.collapsed=[...collapsed];return;
    }
    if(target.hasAttribute('data-wbp-filter')){state.filter=target.dataset.wbpFilter;list.scrollTop=0;drawFilters();drawRows();return;}
    if(target.hasAttribute('data-wbp-more')){const key=target.dataset.wbpMore;limitByGroup.set(key,(limitByGroup.get(key)||PAGE)+PAGE);state.visibleLimits=[...limitByGroup];drawRows();return;}
    const act=target.dataset.wbpAct;
    if(act==='batch'){
      if(pop.matches(':popover-open')){pop.hidePopover();return;}
      pop.showPopover();const rect=batch.getBoundingClientRect(),win=host.ownerDocument.defaultView;
      pop.style.left=Math.max(6,Math.min(rect.right-pop.offsetWidth,win.innerWidth-pop.offsetWidth-6))+'px';
      pop.style.top=(rect.bottom+pop.offsetHeight+6<=win.innerHeight?rect.bottom+3:Math.max(6,rect.top-pop.offsetHeight-3))+'px';
      return;
    }
    if(act==='read'){
      const row = target.closest('[data-wbp-row]');
      state.lastRead = row.dataset.wbpRow;
      onRead?.(byKey.get(state.lastRead),row);
      return;
    }
    if(act==='classify'){onClassify?.(tags.size>0);return;}
    if(!['all','invert','blue','clear'].includes(act))return;
    const targets=act==='clear'?entries:act==='blue'?entries.filter(e=>e.light==='blue'):visible;
    for (const e of targets) {
      if(act==='clear'||(act==='invert'&&getPurpose(e)))set(e,'');
      else if(!getPurpose(e))set(e,state.purpose);
    }
    pop.hidePopover();updated();
  };
  pop.addEventListener('toggle',()=>batch.setAttribute('aria-expanded',String(pop.matches(':popover-open'))));
  drawFilters();drawRows();
}
