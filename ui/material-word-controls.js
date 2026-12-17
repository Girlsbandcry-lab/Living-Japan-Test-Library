import {esc} from './dom.js';
import {showChange, pointNext} from './guide-feedback.js';
import {bringIntoEditor} from './material-condition-fields.js';
import {spatialPriorityAvailable, spatialPriorityState} from '../src/spatial-place-types.js';

const wordsOf=value=>[...new Set(value.split(/\r?\n/u).map(word=>word.trim()).filter(Boolean))];
function disclosure(host,label,attr,body) {
  const block=host.ownerDocument.createElement('details');
  block.className='lj-me-words';
  block.setAttribute(attr,'');
  block.innerHTML='<summary><span>'+label+'</span><small></small></summary>'+body;
  block.addEventListener('toggle',()=>{if (block.open)bringIntoEditor(block);});
  host.append(block);
  return block;
}
const shortList=words=>words.length<=3 ? words.join('、') : words.slice(0,3).join('、')+' 等 '+words.length+' 词';
const press=(el,active)=>el.setAttribute('aria-pressed',String(active));

export function mountPriorityWords(host,draft,changed) {
  const {subject}=draft;
  const node=draft.creating ? subject : {...draft.category,...subject};
  const root=disclosure(host,'点名提权','data-priority-panel',
    '<div class="lj-me-word-body">'+
      '<div role="group" aria-label="点名提权来源">'+
        '<button type="button" data-priority-mode="inherit">沿用</button>'+
        '<button type="button" data-priority-mode="own">本处单设</button>'+
        '<button type="button" data-priority-mode="off">不提权</button>'+
      '</div>'+
      '<div data-priority-origin></div>'+
      '<label>点名词（每行一个）<textarea data-priority-words rows="3" placeholder="如 咖啡"></textarea></label>'+
      '<small data-priority-result aria-live="polite"></small>'+
    '</div>');
  const find=sel=>root.querySelector(sel), preview=find('summary small'), input=find('textarea');
  const source=find('[data-priority-origin]'), effect=find('[data-priority-result]');
  let mode=!Array.isArray(subject.priorityKeywords)?'inherit':subject.priorityKeywords.length?'own':'off';
  input.value=(subject.priorityKeywords || []).join('\n');
  let fallback=[],origin='',hasDraft=mode==='own';
  function read() {
    if (root.hidden) return subject.priorityKeywords;
    if (mode==='inherit') return undefined;
    return mode==='off'?[]:wordsOf(input.value);
  }
  function render() {
    const words=read() ?? fallback;
    const prefix=mode==='inherit'?origin:mode==='own'?'本处单设':'不提权';
    for(const btn of root.querySelectorAll('[data-priority-mode]'))press(btn,btn.dataset.priorityMode===mode);
    input.closest('label').hidden=mode!=='own';
    source.hidden=mode!=='inherit' || !words.length;
    source.textContent=source.hidden?'':words.join('、');
    preview.textContent=[prefix,root.open && words.length ? words.length+' 词' : shortList(words)].filter(Boolean).join(' · ') || '未设置';
    effect.textContent=words.length ?
      '提到「'+words[0]+'」时，这类地点在附近名单里优先，不单独带出正文。' :
      mode==='off'?'本类不因点名而提前。':mode==='own'?'留空保存将改为不提权。':'可给附近名单里的本类地点设置点名词。';
  }
  root.addEventListener('toggle',render);
  for(const btn of root.querySelectorAll('[data-priority-mode]'))btn.onclick=()=>{
    if (mode===btn.dataset.priorityMode) return;
    mode=btn.dataset.priorityMode;
    if (mode==='own' && !hasDraft) {input.value=fallback.join('\n');hasDraft=true;}
    render();changed();showChange(effect);
    if (mode==='own') {input.focus({preventScroll:true});bringIntoEditor(input);pointNext(input);}
  };
  input.addEventListener('input',render);
  return {read,update(parent) {
    root.hidden=!spatialPriorityAvailable(node,parent);
    if (root.hidden) return;
    const state=spatialPriorityState(node,parent);
    fallback=state.inheritedPriorityKeywords;
    const own=state.inheritedPriorityKeywordSources.some(s=>s.id===node.id && s.builtin && s.keywords.length);
    const upper=state.inheritedPriorityKeywordSources.some(s=>s.id!==node.id && s.keywords.length);
    origin=upper?(own?'上级和本类预填':'沿用上级'):own?'本类预填':'';
    render();
  }};
}

export function mountSliceWords(host,{subject,field,parts,changed,view}) {
  const root=disclosure(host,'按词选片','data-keyword-links',
    '<div class="lj-me-word-body">'+
      '<div class="lj-me-word-selector"><select aria-label="选择激活词" data-link-word></select>'+
      '<div role="group" aria-label="激活词适用范围">'+
        '<button type="button" data-link-mode="all">整条</button>'+
        '<button type="button" data-link-mode="some">指定切片</button>'+
      '</div></div>'+
      '<small data-link-effect aria-live="polite"></small>'+
      '<div data-link-parts role="group" aria-label="对应的条件切片"></div>'+
    '</div>');
  const find=sel=>root.querySelector(sel);
  const preview=find('summary small'), select=find('select'), list=find('[data-link-parts]'), hint=find('[data-link-effect]');
  const assignments=new Map(Object.entries(subject.keywordSliceIds || {}).map(([word,ids])=>[word,new Set(ids)]));
  let words=[],slices=[],active=view.word || '',key='';
  root.open=Boolean(view.open);
  root.ontoggle=()=>{view.open=root.open;};
  function read() {
    const remaining=new Set(parts().map(p=>p.id));
    return Object.fromEntries(wordsOf(field.value).filter(word=>assignments.has(word))
      .map(word=>[word,[...assignments.get(word)].filter(id=>remaining.has(id))]));
  }
  function render(renew=true) {
    const refs=read();
    const selected=assignments.get(active);
    const orphan=Object.values(refs).filter(ids=>!ids.length).length;
    const bound=Object.keys(refs).length-orphan;
    preview.textContent=[words.length+' 词',bound && bound+' 词指定切片',orphan && orphan+' 词未指定',!bound && !orphan && '按整条条件'].filter(Boolean).join(' · ');
    preview.classList.toggle('lj-me-needs-link',orphan>0);
    if (renew) {
      select.innerHTML=words.map(word=>'<option value="'+esc(word)+'">'+esc(word)+' · '+
        (!Object.hasOwn(refs,word)?'整条':refs[word].length?refs[word].length+' 片':'未指定')+'</option>').join('');
      select.value=active;
    }
    for(const btn of root.querySelectorAll('[data-link-mode]'))press(btn,(btn.dataset.linkMode==='some')===Boolean(selected));
    list.hidden=!selected;
    if(renew)list.innerHTML=selected?slices.map(p=>
      '<label><input type="checkbox" value="'+esc(p.id)+'"'+(selected.has(p.id)?' checked':'')+'><span>'+esc(p.label)+'</span>'+
      (!p.on?'<small>已暂停</small>':'')+'</label>').join(''):'';
    const n=refs[active]?.length;
    hint.textContent=!selected?'提到「'+active+'」时，整条按条件选取。':n?
      '提到「'+active+'」时，只从勾选的 '+n+' 片中按条件选取。':
      '「'+active+'」未指定切片，暂不带出。';
    hint.classList.toggle('lj-me-needs-link',!!selected && !n);
    view.word=active;
  }
  function revealSelection(){
    const checked=list.querySelector('input:checked');
    list.scrollTop=checked?list.scrollTop+checked.parentElement.getBoundingClientRect().top-list.getBoundingClientRect().top-4:0;
    bringIntoEditor(root);
  }
  root.addEventListener('toggle',()=>{if(root.open)revealSelection();});
  select.onchange=()=>{active=select.value;render();revealSelection();showChange(hint);};
  for(const btn of root.querySelectorAll('[data-link-mode]'))btn.onclick=()=>{
    const some=btn.dataset.linkMode==='some';
    if (assignments.has(active)===some)return;
    if (some)assignments.set(active,new Set());else assignments.delete(active);
    render();changed();showChange(hint);
    if(some && list.firstElementChild){bringIntoEditor(list.firstElementChild);pointNext(list.firstElementChild);}
  };
  list.oninput=event=>{
    const box=event.target,selected=assignments.get(active);
    if (box.checked)selected.add(box.value);else selected.delete(box.value);
    render(false);
    select.selectedOptions[0].textContent=active+' · '+(selected.size?selected.size+' 片':'未指定');
  };
  field.addEventListener('click',()=>{
    const before=field.value.slice(0,field.selectionStart).split('\n').at(-1);
    const after=field.value.slice(field.selectionStart).split('\n')[0];
    const word=(before+after).trim();
    if (word && word!==active && words.includes(word)){active=word;render();if (root.open)revealSelection();}
  });
  return {read,update(enabled) {
    const next=wordsOf(field.value);
    const rows=parts();
    root.hidden=!enabled || !next.length || !rows.length && !next.some(w=>assignments.has(w));
    if (root.hidden) {key='';return;}
    const hash=JSON.stringify([next,rows]);
    if (key===hash)return;
    key=hash;
    const added=words.length && next.find(w=>!words.includes(w));
    words=next;slices=rows;
    active=added || (words.includes(active)?active:words[0]);
    render();
  }};
}
