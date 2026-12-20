import {esc} from './dom.js';
import {createPlaceTypeIcon,bindSpatialBadgeField} from './place-type-icon.js';
import {searchPlaceTypes, typeSections as defaultSections} from '../src/place-type-choices.js';
import {boardContainerChoices, createContainerPicker} from './board-container-picker.js';

export function openPlaceTypePicker({host, trigger, studio, choices, currentId, currentLabel, onPick, onCreate, contentFor, editExpansionTag=false}) {
  if (!host?.isConnected || !trigger || trigger.disabled || host.querySelector('.lj-type-sheet-backdrop')) return;
  const doc = host.ownerDocument;
  if (!doc.getElementById('lj-place-type-picker-style')) {
    const link = doc.createElement('link');
    link.id = 'lj-place-type-picker-style';
    link.rel = 'stylesheet';
    link.href = new URL('./place-type-picker.css',import.meta.url);
    doc.head.append(link);
  }
  const typeSections=studio?{...defaultSections,...studio.sections}:defaultSections;
  const current = choices.find(row=>row.id===currentId);
  const roots = choices.filter(row=>row.level===1);
  const isBoard = row => row.section==='board';
  const boarding = choices.filter(isBoard);
  const local = host.classList.contains('lj-place-editor');
  const containers = boarding.length ? createContainerPicker(isBoard(current || {}) ? currentId : '',currentLabel,local) : null;
  if(studio&&containers&&!current&&studio.containerGroup!=null)containers.state.group=studio.containerGroup;
  const byId = new Map(choices.map(row=>[row.id,row]));
  const sections = roots.some(row=>row.section==='private') ? ['IN','EX','private'] : ['IN','EX'];
  let section = current?.section || 'IN';
  let rootId = current?.groupId || roots.find(row=>row.section===section)?.id;
  // LJ-R79-PARENT: opening a branch for browsing is not a choice of parent.
  let chosenGroup = current?.selectable ? current.id : '';
  const backdrop = doc.createElement('div');
  backdrop.className = 'lj-type-sheet-backdrop';
  const unclassified = currentLabel && !current?.selectable && current?.section!=='board';
  backdrop.innerHTML = `<section class="lj-type-sheet" role="dialog" aria-modal="true" aria-label="地点分类">
    <header class="lj-type-sheet-head"><strong>地点分类</strong>${onCreate ? '<button type="button" data-type-new>＋新建分类</button>' : ''}<button type="button" data-type-close aria-label="关闭分类选择">收起 ×</button></header>
    <div class="lj-type-sheet-search"><input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" type="search" data-type-query aria-label="搜索分类或组名" placeholder="搜名称、拼音或首字母"><button type="button" data-type-clear aria-label="清空搜索">×</button></div>
    ${unclassified ? `<small class="lj-type-sheet-note">${local && containers && currentLabel==='未分类'
      ? '建地区目录时选「'+typeSections.board+'」，下级可沿用本区历法。'
      : '当前为「'+esc(currentLabel)+'」，更改时请选择目录中的分类。'}</small>` : ''}
    <div class="lj-type-sheet-body"><nav class="lj-type-sheet-groups" aria-label="分类分组"></nav><div class="lj-type-sheet-leaves"></div></div></section>`;
  host.append(backdrop);
  const query = backdrop.querySelector('[data-type-query]');
  const nav = backdrop.querySelector('nav');
  const leaves = backdrop.querySelector('.lj-type-sheet-leaves');
  const clear = backdrop.querySelector('[data-type-clear]');
  const icon = createPlaceTypeIcon(doc,backdrop,choices);
  const children = new Map();
  for (const row of choices) if (row.parentId) {
    if (!children.has(row.parentId)) children.set(row.parentId,[]);
    children.get(row.parentId).push(row);
  }
  const option = (row, path='') => {
    const tier = row.level === 1 ? '大类' : row.level === 2 ? '中类' : '';
    const note=contentFor?.(row);
    const level=local && !path?' style="--level:'+Math.min(4,Math.max(0,(row.level || 1)-1))+'"':'';
    return `<button type="button" data-type-option="${esc(row.id)}" aria-pressed="${row.id===currentId}"${level}>${icon(row.id)}<span class="lj-type-option-label">${esc(row.name)}${path ? `<small>${esc(path)}</small>` : ''}${note?`<small class="lj-type-source">${esc(note)}</small>`:''}</span>${tier ? `<small class="lj-type-tier">${tier}</small>` : ''}${row.id===currentId?'✓':''}</button>`;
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
    const branch = node => option(node) + (children.get(node.id) || []).map(branch).join('');
    leaves.innerHTML = root ? branch(root) : '<p>此通道暂无地点分类。</p>';
    if(local)leaves.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  }
  function refresh() {
    const term=query.value.trim();
    clear.disabled=!query.value; clear.dataset.clearReady=String(!clear.disabled);
    nav.hidden=Boolean(term);
    backdrop.querySelector('.lj-type-sheet').classList.toggle('lj-type-board-open', !term && section==='board');
    if (term) {
      const hits=searchPlaceTypes(choices,studio?term.replaceAll('场馆与店铺',defaultSections.IN).replaceAll('街区与户外',defaultSections.EX):term);
      const boardHits=containers ? searchPlaceTypes(boardContainerChoices,term) : [];
      leaves.innerHTML=hits.map(row=>option(row,[typeSections[row.section],...(row.pathNames || []).slice(0,-1)].filter(Boolean).join(' › '))).join('') +
        boardHits.map(row=>containers.option(row,`${row.groupLabel} › ${row.middleLabel}`)).join('') || '<p>没有匹配的分类</p>';
    } else browse();
    leaves.scrollTop=0;
  }
  function close() {backdrop.remove();if(trigger.isConnected)trigger.focus({preventScroll:true});}
  function newCategory() {
    const body=backdrop.querySelector('.lj-type-sheet-body');
    if (body.querySelector('[data-type-form]')) return;
    const title=backdrop.querySelector('.lj-type-sheet-head strong');
    if(local)title.textContent='新建分类';
    nav.hidden=leaves.hidden=true;
    backdrop.querySelector('.lj-type-sheet-search').hidden=true;
    const form=doc.createElement('form');
    form.dataset.typeForm='';
    form.innerHTML='<label>'+(local?'分类归属':'所属通道')+'<select name="layer"><option value="IN">场馆与店铺</option><option value="EX">街区与户外</option></select></label><label>上级分类<select name="parent"></select></label><label>分类名称'+(local?'（必填）':'')+'<input name="name" required placeholder="例：风铃工坊" autocomplete="off"></label><label hidden>图标缩略字（选填，1～3 字）<input name="badgeText" autocomplete="off"></label><span role="status"></span><div><button type="button" data-type-cancel>取消</button><button type="submit">保存分类并选用</button></div>';
    body.append(form);
    if (editExpansionTag) form.querySelector('[role="status"]').insertAdjacentHTML('beforebegin',
      '<label>展开归纳签（选填）<input name="expansionTag" autocomplete="off" placeholder="例：咖啡和蛋糕"></label>');
    const fields=form.elements;
    fields.layer.value=section==='EX'?'EX':'IN';
    function parents() {
      const rows=choices.filter(row=>row.selectable && row.layer===fields.layer.value);
      fields.parent.innerHTML='<option value="">'+(local?'不设上级':'通道顶层')+'</option>'+rows.map(row=>`<option value="${esc(row.id)}">${esc((row.pathNames || [row.name]).join(' › '))}</option>`).join('');
      const proposed=local ? chosenGroup : rows.some(row=>row.id===currentId) ? currentId : rootId;
      fields.parent.value=rows.some(row=>row.id===proposed) ? proposed : '';
    }
    fields.layer.onchange=parents; parents();
    fields.name.value=query.value.trim();
    const badgeText=bindSpatialBadgeField(form,()=>!fields.parent.value);
    fields.name.focus();
    form.querySelector('[data-type-cancel]').onclick=()=>{
      if(local)title.textContent='地点分类';
      form.remove();leaves.hidden=false;backdrop.querySelector('.lj-type-sheet-search').hidden=false;refresh();query.focus();
    };
    form.onkeydown=event=>{
      if(event.key==='Escape' && !event.isComposing) {
        event.preventDefault();event.stopPropagation();form.querySelector('[data-type-cancel]').click();
      }
    };
    form.onsubmit=async event=>{
      event.preventDefault();
      const submit=form.querySelector('[type=submit]');
      if (submit.disabled) return;
      submit.disabled=true;
      try {
        const row=await onCreate({layer:fields.layer.value,parentId:fields.parent.value || null,name:fields.name.value.trim(),badgeText:badgeText(),
          ...(editExpansionTag && {expansionTag:fields.expansionTag.value.trim()})});
        close();onPick(row);
      } catch (error) {
        form.querySelector('[role=status]').textContent=error.message;
        submit.disabled=false;
      }
    };
  }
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
    if(btn.hasAttribute('data-type-new')){newCategory();return;}
    if(btn.hasAttribute('data-type-clear')){query.value='';refresh();query.focus();return;}
    if(btn.hasAttribute('data-container-group')){
      containers.state.group=Number(btn.dataset.containerGroup);
      if(studio)studio.containerGroup=containers.state.group;
      leaves.innerHTML=containers.markup();
      leaves.querySelector('[data-container-group][aria-pressed="true"]').focus({preventScroll:true});
    }else if(btn.hasAttribute('data-container-use')){
      selectContainer(containers.state.level,containers.state.text);
    }else if(btn.dataset.containerId){
      selectContainer(btn.dataset.containerId,btn.dataset.containerName);
    }else if(btn.dataset.typeSection){
      section=section===btn.dataset.typeSection ? '' : btn.dataset.typeSection;
      chosenGroup='';
      rootId=roots.find(row=>row.section===section)?.id;refresh();
      nav.querySelector(`[data-type-section="${btn.dataset.typeSection}"]`)?.focus({preventScroll:true});
    }else if(btn.dataset.typeGroup){
      rootId=chosenGroup=btn.dataset.typeGroup;refresh();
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
