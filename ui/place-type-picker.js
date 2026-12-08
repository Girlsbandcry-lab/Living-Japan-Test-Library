import {esc} from './dom.js';
import {searchPlaceTypes, typeSections} from '../src/place-type-choices.js';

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
  const byId = new Map(choices.map(row=>[row.id,row]));
  const sections = ['IN','EX','private'];
  let section = current?.section || 'IN';
  let rootId = current?.groupId || roots.find(row=>row.section===section)?.id;
  const backdrop = doc.createElement('div');
  backdrop.className = 'lj-type-sheet-backdrop';
  const unclassified = currentLabel && !current?.selectable && current?.section!=='board';
  backdrop.innerHTML = `<section class="lj-type-sheet" role="dialog" aria-modal="true" aria-label="V3.2 地点细分类">
    <header class="lj-type-sheet-head"><strong>V3.2 地点细分类</strong><button type="button" data-type-close aria-label="关闭分类选择">收起 ×</button></header>
    <div class="lj-type-sheet-search"><input type="search" data-type-query aria-label="搜索分类或组名" placeholder="搜名称、拼音或首字母"><button type="button" data-type-clear aria-label="清空搜索">×</button></div>
    ${unclassified ? `<small class="lj-type-sheet-note">当前为「${esc(currentLabel)}」，更改时请选择细分类。</small>` : ''}
    <div class="lj-type-sheet-body"><nav class="lj-type-sheet-groups" aria-label="分类分组"></nav><div class="lj-type-sheet-leaves"></div></div></section>`;
  host.append(backdrop);
  const query = backdrop.querySelector('[data-type-query]');
  const nav = backdrop.querySelector('nav');
  const leaves = backdrop.querySelector('.lj-type-sheet-leaves');
  const clear = backdrop.querySelector('[data-type-clear]');
  const option = (row, path='') => `<button type="button" data-type-option="${esc(row.id)}" aria-pressed="${row.id===currentId}"><span>${esc(row.name)}${path ? `<small>${esc(path)}</small>` : ''}</span>${row.id===currentId?'✓':''}</button>`;
  function browse() {
    nav.innerHTML = sections.map(key=>{
      const groups=roots.filter(row=>row.section===key);
      const expanded=section===key;
      return `<button type="button" data-type-section="${key}" aria-expanded="${expanded}">${expanded?'▾':'▸'} ${typeSections[key]} <small>${groups.length}</small></button>`+
        (expanded ? '<div class="lj-type-root-list">'+groups.map(root=>`<button type="button" data-type-group="${esc(root.id)}" aria-pressed="${rootId===root.id}">${esc(root.name)}</button>`).join('')+'</div>' : '');
    }).join('') + (boarding.length ? `<button type="button" data-type-section="board" aria-expanded="${section==='board'}">板块行政层级</button>` : '');
    if (section==='board') { leaves.innerHTML=boarding.map(row=>option(row)).join(''); return; }
    const rows=choices.filter(row=>row.groupId===rootId && row.selectable);
    let lastMiddle='';
    leaves.innerHTML=rows.map(row=>{
      const heading=lastMiddle!==row.middleId ? `<h4>${esc(row.middleLabel)}</h4>` : '';
      lastMiddle=row.middleId;
      return heading+option(row);
    }).join('') || '<p>选择左侧分组查看细分类。</p>';
  }
  function refresh() {
    const term=query.value.trim();
    clear.disabled=!query.value;
    nav.hidden=Boolean(term);
    if (term) {
      const hits=searchPlaceTypes(choices,term);
      leaves.innerHTML=hits.map(row=>option(row,[typeSections[row.section],row.groupLabel,row.middleLabel].join(' › '))).join('') || '<p>没有匹配的分类</p>';
    } else browse();
    leaves.scrollTop=0;
  }
  function close() {backdrop.remove();if(trigger.isConnected)trigger.focus({preventScroll:true});}
  query.addEventListener('input',refresh);
  backdrop.addEventListener('keydown',event=>{
    if(event.isComposing)return;
    if(event.key==='Escape'){
      event.preventDefault();event.stopPropagation();
      if(query.value){query.value='';refresh();query.focus();}else close();
    }else if(event.key==='Tab'){
      const targets=[...backdrop.querySelectorAll('input,button:not(:disabled)')].filter(n=>n.getClientRects().length);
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
    if(btn.dataset.typeSection){
      section=section===btn.dataset.typeSection ? '' : btn.dataset.typeSection;
      rootId=roots.find(row=>row.section===section)?.id;refresh();
      nav.querySelector(`[data-type-section="${btn.dataset.typeSection}"]`)?.focus({preventScroll:true});
    }else if(btn.dataset.typeGroup){
      rootId=btn.dataset.typeGroup;refresh();
      nav.querySelector('[data-type-group][aria-pressed="true"]')?.focus({preventScroll:true});
    }else if(btn.dataset.typeOption){
      const row=byId.get(btn.dataset.typeOption);
      if(row?.selectable || row && isBoard(row)){close();onPick(row);}
    }
  });
  refresh();
  nav.querySelector('[data-type-group][aria-pressed="true"]')?.scrollIntoView({block:'nearest'});
  leaves.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:'nearest'});
  backdrop.querySelector('[data-type-close]').focus({preventScroll:true});
}
