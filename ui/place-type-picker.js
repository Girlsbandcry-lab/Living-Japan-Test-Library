import {esc} from './dom.js';
import {createPlaceTypeIcon} from './place-type-icon.js';
import {searchPlaceTypes, typeSections} from '../src/place-type-choices.js';
import {boardContainerChoices, createContainerPicker} from './board-container-picker.js';

export function openPlaceTypePicker({host, trigger, choices, currentId, currentLabel, onPick}) {
  if (!host?.isConnected || !trigger || trigger.disabled || host.querySelector('.lj-type-sheet-backdrop')) return;
  const doc = host.ownerDocument;
  if (!doc.getElementById('lj-place-type-picker-style')) {
    const link = doc.createElement('link');
    link.id = 'lj-place-type-picker-style';
    link.rel = 'stylesheet';
    link.href = new URL('./place-type-picker.css',import.meta.url);
    doc.head.append(link);
  }
  const current = choices.find(row=>row.id===currentId);
  const roots = choices.filter(row=>row.level===1);
  const isBoard = row => row.section==='board';
  const boarding = choices.filter(isBoard);
  const containers = boarding.length ? createContainerPicker(isBoard(current || {}) ? currentId : '',currentLabel) : null;
  const byId = new Map(choices.map(row=>[row.id,row]));
  const sections = ['IN','EX','private'];
  let section = current?.section || 'IN';
  let rootId = current?.groupId || roots.find(row=>row.section===section)?.id;
  const backdrop = doc.createElement('div');
  backdrop.className = 'lj-type-sheet-backdrop';
  const unclassified = currentLabel && !current?.selectable && current?.section!=='board';
  backdrop.innerHTML = `<section class="lj-type-sheet" role="dialog" aria-modal="true" aria-label="V3.2 地点分类">
    <header class="lj-type-sheet-head"><strong>V3.2 地点分类</strong><button type="button" data-type-close aria-label="关闭分类选择">收起 ×</button></header>
    <div class="lj-type-sheet-search"><input type="search" data-type-query aria-label="搜索分类或组名" placeholder="搜名称、拼音或首字母"><button type="button" data-type-clear aria-label="清空搜索">×</button></div>
    ${unclassified ? `<small class="lj-type-sheet-note">当前为「${esc(currentLabel)}」，更改时请选择目录中的分类。</small>` : ''}
    <div class="lj-type-sheet-body"><nav class="lj-type-sheet-groups" aria-label="分类分组"></nav><div class="lj-type-sheet-leaves"></div></div></section>`;
  host.append(backdrop);
  const query = backdrop.querySelector('[data-type-query]');
  const nav = backdrop.querySelector('nav');
  const leaves = backdrop.querySelector('.lj-type-sheet-leaves');
  const clear = backdrop.querySelector('[data-type-clear]');
  const icon = createPlaceTypeIcon(doc,backdrop);
  const option = (row, path='') => {
    const tier = row.level === 1 ? '大类' : row.level === 2 ? '中类' : '';
    return `<button type="button" data-type-option="${esc(row.id)}" aria-pressed="${row.id===currentId}">${icon(row.id)}<span class="lj-type-option-label">${esc(row.name)}${path ? `<small>${esc(path)}</small>` : ''}</span>${tier ? `<small class="lj-type-tier">${tier}</small>` : ''}${row.id===currentId?'✓':''}</button>`;
  };
  function browse() {
    nav.innerHTML = sections.map(key=>{
      const groups=roots.filter(row=>row.section===key);
      const expanded=section===key;
      return `<button type="button" data-type-section="${key}" aria-expanded="${expanded}">${expanded?'▾':'▸'} ${typeSections[key]} <small>${groups.length}</small></button>`+
        (expanded ? '<div class="lj-type-root-list">'+groups.map(root=>`<button type="button" data-type-group="${esc(root.id)}" aria-pressed="${rootId===root.id}">${esc(root.name)}</button>`).join('')+'</div>' : '');
    }).join('') + (containers ? `<button type="button" data-type-section="board" aria-expanded="${section==='board'}">${typeSections.board}</button>` : '');
    if (section==='board' && containers) { leaves.innerHTML=containers.markup(); return; }
    const root = byId.get(rootId);
    const rows = choices.filter(row=>row.groupId===rootId);
    leaves.innerHTML = root ? option(root) + rows.filter(row=>row.level===2).map(middle=>
      option(middle) + rows.filter(row=>row.middleId===middle.id).map(row=>option(row)).join('')
    ).join('') : '<p>选择左侧分组查看分类。</p>';
  }
  function refresh() {
    const term=query.value.trim();
    clear.disabled=!query.value; clear.dataset.clearReady=String(!clear.disabled);
    nav.hidden=Boolean(term);
    backdrop.querySelector('.lj-type-sheet').classList.toggle('lj-type-board-open', !term && section==='board');
    if (term) {
      const hits=searchPlaceTypes(choices,term);
      const boardHits=containers ? searchPlaceTypes(boardContainerChoices,term) : [];
      leaves.innerHTML=hits.map(row=>option(row,[typeSections[row.section],row.level>1 && row.groupLabel,row.middleLabel].filter(Boolean).join(' › '))).join('') +
        boardHits.map(row=>containers.option(row,`${row.groupLabel} › ${row.middleLabel}`)).join('') || '<p>没有匹配的分类</p>';
    } else browse();
    leaves.scrollTop=0;
  }
  function close() {backdrop.remove();if(trigger.isConnected)trigger.focus({preventScroll:true});}
  function selectContainer(id,name) {
    const row=byId.get(id);
    if(!row || !isBoard(row) || !name.trim())return;
    close();
    onPick({...row,name:name.trim()});
  }
  query.addEventListener('input',refresh);
  leaves.addEventListener('input',event=>{
    if(!event.target.hasAttribute('data-container-custom'))return;
    containers.state.text=event.target.value;
    leaves.querySelector('[data-container-use]').disabled=!containers.state.text.trim();
  });
  leaves.addEventListener('change',event=>{
    if(event.target.hasAttribute('data-container-level'))containers.state.level=event.target.value;
  });
  backdrop.addEventListener('keydown',event=>{
    if(event.isComposing)return;
    if(event.key==='Escape'){
      event.preventDefault();event.stopPropagation();
      if(query.value){query.value='';refresh();query.focus();}else close();
    }else if(event.key==='Enter' && event.target.hasAttribute('data-container-custom')){
      event.preventDefault();event.stopPropagation();
      selectContainer(containers.state.level,containers.state.text);
    }else if(event.key==='Tab'){
      const targets=[...backdrop.querySelectorAll('input,select,button:not(:disabled)')].filter(n=>n.getClientRects().length);
      const first=targets[0],last=targets.at(-1);
      if(event.shiftKey && event.target===first){event.preventDefault();last.focus();}
      else if(!event.shiftKey && event.target===last){event.preventDefault();first.focus();}
    }
  });
  backdrop.addEventListener('click',event=>{
    event.stopPropagation();
    const btn=event.target.closest('button');
    if(event.target===backdrop || btn?.hasAttribute('data-type-close')) { close();return; }
    if(!btn)return;
    if(btn.hasAttribute('data-type-clear')){query.value='';refresh();query.focus();return;}
    if(btn.hasAttribute('data-container-group')){
      containers.state.group=Number(btn.dataset.containerGroup);
      leaves.innerHTML=containers.markup();
      leaves.querySelector('[data-container-group][aria-pressed="true"]').focus({preventScroll:true});
    }else if(btn.hasAttribute('data-container-use')){
      selectContainer(containers.state.level,containers.state.text);
    }else if(btn.dataset.containerId){
      selectContainer(btn.dataset.containerId,btn.dataset.containerName);
    }else if(btn.dataset.typeSection){
      section=section===btn.dataset.typeSection ? '' : btn.dataset.typeSection;
      rootId=roots.find(row=>row.section===section)?.id;refresh();
      nav.querySelector(`[data-type-section="${btn.dataset.typeSection}"]`)?.focus({preventScroll:true});
    }else if(btn.dataset.typeGroup){
      rootId=btn.dataset.typeGroup;refresh();
      nav.querySelector('[data-type-group][aria-pressed="true"]')?.focus({preventScroll:true});
    }else if(btn.dataset.typeOption){
      const row=byId.get(btn.dataset.typeOption);
      if(row?.selectable){close();onPick(row);}
    }
  });
  refresh();
  nav.querySelector('[data-type-group][aria-pressed="true"]')?.scrollIntoView({block:'nearest'});
  leaves.querySelector('[data-container-name][aria-pressed="true"],[data-type-option][aria-pressed="true"]')?.scrollIntoView({block:'nearest'});
  backdrop.querySelector('[data-type-close]').focus({preventScroll:true});
}
