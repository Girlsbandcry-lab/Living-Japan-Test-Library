import {esc} from './dom.js';
import {lightCalendarTargets} from '../src/world-calendar.js';

const profiles={endless_day:'永昼',sunless:'永夜',fixed:'固定日出日落'};
const typeOf=rule=>rule.monthIds?'monthIds':'seasons';
const kindName=kind=>kind==='monthIds'?'月份':'季节';

// Each calendar draft keeps its own controls, including times entered before changing profiles.
export function localLightEditor(doc,initial,invalid,reveal) {
  const element=doc.createElement('details');
  element.className='lj-realm-light';
  element.innerHTML='<summary></summary><small data-from-parent></small>'+
    '<div data-exceptions></div><div class="lj-realm-heading">'+
    '<button type="button" data-add-light="monthIds">＋按月份</button>'+
    '<button type="button" data-add-light="seasons">＋按季节</button></div><small data-priority></small>';
  const list=element.querySelector('[data-exceptions]');
  const addButtons=[...element.querySelectorAll('[data-add-light]')];
  let items,previous,source=[],civil=false;
  const remember=new Map();

  function choices(row) {
    const kind=row.dataset.kind, selected=row.selectedIds;
    const pool=items[kind], missing=[...selected].filter(id=>!pool.some(option=>option.id===id));
    const labels=pool.concat(missing.map(id=>({id,name:'已移除 · '+(remember.get(id) || id),lost:true})));
    row.querySelector('[data-light-choices]').innerHTML=labels.map(({id,name,lost})=>
      '<label'+(lost?' class="is-conflict"':'')+'><input type="checkbox" value="'+esc(id)+'"'+
      (selected.has(id)?' checked':'')+'><span>'+esc(name)+'</span></label>').join('');
  }
  function sync() {
    const rows=[...list.children];
    const title=items.seasons.length && items.monthIds.length?'按月份或季节':items.seasons.length?'按季节':'按月份';
    const suffix=rows.length?' · '+rows.length+' 条':source.length?' · 沿用上级 '+source.length+' 条':'';
    element.querySelector('summary').textContent=title+'另设日照'+suffix;
    const inherited=element.querySelector('[data-from-parent]');
    inherited.hidden=!source.length;
    inherited.textContent=source.length?'上级设定　'+source.map(rule=>{
      const kind=typeOf(rule);
      const label=rule[kind].map(id=>items[kind].find(item=>item.id===id)?.name || remember.get(id)).filter(Boolean).join('、');
      const times=rule.profile==='fixed'?' '+rule.sunrise+'–'+rule.sunset:'';
      return label+' '+profiles[rule.profile]+times;
    }).join('，'):'';
    for(const button of addButtons)button.hidden=!items[button.dataset.addLight].length;
    const hint=element.querySelector('[data-priority]');
    hint.textContent=[source.length?'本地优先，其余沿用上级。':'其余沿用当地日照。',
      items.seasons.length && items.monthIds.length?'月份优先于季节。':'',
      civil?'公历从 3、6、9、12 月起依次为春、夏、秋、冬。':''].join('');
    const used={monthIds:new Set(),seasons:new Set()};
    for(const row of rows)for(const id of row.selectedIds)used[row.dataset.kind].add(id);
    for(const row of rows){
      for(const box of row.querySelectorAll('[type=checkbox]')){
        box.disabled=!box.checked && used[row.dataset.kind].has(box.value);
        box.closest('label').title=box.disabled?'已在其他日照例外中选用':'';
      }
      const fixed=row.querySelector('select').value==='fixed';
      row.querySelector('[data-light-times]').hidden=!fixed;
      const [rise,set]=row.querySelectorAll('[type=time]');
      const note=row.querySelector('[data-next-day]');
      note.hidden=!(fixed && rise.value && set.value && set.value<rise.value);
    }
  }
  function add(kind,rule={}) {
    const row=doc.createElement('div');
    row.dataset.kind=kind;
    row.selectedIds=new Set(rule[kind] || []);
    row.innerHTML='<div class="lj-realm-heading"><span>'+kindName(kind)+'</span>'+
      '<select aria-label="例外日照"><option value="">请选择日照</option>'+
      Object.entries(profiles).map(([id,name])=>'<option value="'+id+'">'+name+'</option>').join('')+
      '</select><button type="button" data-remove-light>删除</button></div>'+
      '<div data-light-choices></div>'+
      '<div class="lj-realm-grid" data-light-times><label>日出<input type="time"></label>'+
      '<label>日落<input type="time"></label><small data-next-day hidden>日落在次日，白天跨过午夜。</small></div>';
    row.querySelector('select').value=rule.profile || '';
    const [rise,set]=row.querySelectorAll('[type=time]');
    rise.value=rule.sunrise || '';
    set.value=rule.sunset || '';
    row.querySelector('button').onclick=()=>{
      row.remove();
      element.dispatchEvent(new Event('change',{bubbles:true}));
    };
    row.oninput=row.onchange=e=>{
      if(e.target.type==='checkbox')row.selectedIds[e.target.checked?'add':'delete'](e.target.value);
      sync();
      if(e.type==='change' && e.target.value==='fixed')reveal(row.querySelector('select'),row.querySelector('[data-light-times]'));
    };
    list.append(row);
    if(items)choices(row);
    return row;
  }
  for(const rule of initial || [])add(typeOf(rule),rule);
  for(const button of addButtons)button.onclick=()=>{
    const row=add(button.dataset.addLight);
    element.dispatchEvent(new Event('change',{bubbles:true}));
    row.querySelector('select').focus({preventScroll:true});
    reveal(row);
  };
  function refresh(spec,inherited) {
    const next=lightCalendarTargets(spec);
    const tag=JSON.stringify(next);
    civil=!spec?.months && spec?.cycleMode!=='seasonal';
    source=inherited || [];
    if(tag!==previous){
      items=next;
      previous=tag;
      for(const item of [...items.monthIds,...items.seasons])remember.set(item.id,item.name);
      for(const row of list.children)choices(row);
    }
    sync();
  }
  function read() {
    const result=[];
    for(const row of list.children) {
      const kind=row.dataset.kind, select=row.querySelector('select'),profile=select.value;
      const target=[...row.selectedIds];
      if(!target.length)invalid(row.querySelector('input[type=checkbox]:enabled') || select,'请选择日照适用的'+kindName(kind)+'，或删除空行。');
      const lost=row.querySelector('.is-conflict input');
      if(lost)invalid(lost,'原来的'+kindName(kind)+'已移除，请重新选择日照范围。');
      if(!profile)invalid(select,'请为选中的'+kindName(kind)+'选择日照。');
      const rule={profile,[kind]:target};
      if(profile==='fixed'){
        const [rise,set]=row.querySelectorAll('[type=time]');
        if(!rise.value || !set.value)invalid(!rise.value?rise:set,'请同时填写日出和日落时刻。');
        if(rise.value===set.value)invalid(set,'日出和日落相同，请调整时刻或选择永昼、永夜。');
        rule.sunrise=rise.value;
        rule.sunset=set.value;
      }
      result.push(rule);
    }
    return result;
  }
  return {element,refresh,read};
}
