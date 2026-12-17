import {bringIntoEditor} from './material-condition-fields.js';
import {showChange,pointNext} from './guide-feedback.js';
import {esc} from './dom.js';
import {isEventAreaRule} from '../src/event-venues.js';
import {venuePicker} from './material-venue-picker.js';

const distinct=values=>[...new Set(values.map(v=>v.trim()).filter(Boolean))];
const names=text=>distinct(text.split(/\r?\n/u));
const scopedNames=rows=>rows.flatMap(row=>[...(row.anchors || []),...(row.names || [])]);

export function eventScope(preview={}) {
  const {placeNames=[],venueScopes=[],placeLinks=[]}=preview;
  return {placeNames,venueScopes,placeLinks};
}

export function inheritedEventScope(preview={}) {
  if (!preview.localScope) return preview;
  const {localScope,defaultVenueScopes=[],defaultPlaceNames=[],defaultPlaceLinks=[],defaultVenueTypeIds,...rest}=preview;
  return {...rest,venueScopes:defaultVenueScopes,placeNames:defaultPlaceNames,placeLinks:defaultPlaceLinks};
}

function optionalText(field,row,title){
  const button=field.ownerDocument.createElement('button');
  button.type='button';
  button.dataset.venueWrite=field.name;
  const wrap=field.closest('label') || field;
  row.append(button);
  function sync(open){
    wrap.hidden=!open;
    button.hidden=Boolean(field.value.trim());
    button.setAttribute('aria-expanded',String(open));
    button.textContent=(open?'收起':'＋')+title;
  }
  button.onclick=()=>{
    const open=wrap.hidden;
    sync(open);
    const target=open?field:button;
    target.focus({preventScroll:true});
    bringIntoEditor(target);
    showChange(target);
  };
  field.addEventListener('input',()=>sync(true));
  sync(Boolean(field.value.trim()));
}

// LJ-EV-EXPLICIT-AREA: clearing a venue alone cannot turn its address into a regional rule.
export function venueEditor(host,initial={},eventAreaNames,local=false,environment=false,ui,regionId) {
  const {venueScopes,placeNames,placeLinks}=eventScope(initial);
  const grouped=new Set(scopedNames(venueScopes));
  host.innerHTML=`<div class="lj-me-venue-tools">
    <strong>${local?'地区、场馆或类别至少一项':environment?'限定地区或地点':'生效地区或举办场馆'}</strong>
    <button type="button" data-add-venue>＋ 新增分组</button>
  </div>
  <div data-venue-list></div>
  <div class="lj-me-venue-tools">
    <label for="${local?'ljSlicePlaces':'ljPlaceNames'}">${environment?'适用地点名':'不限定区域的场馆名'}</label>
    <span class="lj-venue-extra" data-free-write></span>
    <div class="lj-venue-buttons" data-free-tools></div>
  </div>
  <textarea rows="2" id="${local?'ljSlicePlaces':'ljPlaceNames'}" name="${local?'slicePlaces':'placeNames'}" data-venue-free placeholder="每行一个全名，如风铃馆"></textarea>
  <div data-free-picker></div>`;
  const list=host.querySelector('[data-venue-list]'), free=host.querySelector('[data-venue-free]');
  const siteGroups=new WeakSet(), bindings=new WeakMap();
  free.value=placeNames.filter(name=>!grouped.has(name)).join('\n');
  optionalText(free,host.querySelector('[data-free-write]'),'手填名称');
  const freeLinks=new Map(placeLinks.map(link=>[link.name,link.id]));
  function linksFor(map,values) {
    return values.filter(name=>map.has(name)).map(name=>({name,id:map.get(name)}));
  }
  function bind(field,map,name,selection) {
    if (!name) {
      name=selection.name || selection.label;
      field.value=distinct([...names(field.value),name]).join('\n');
    }
    if (selection===null) map.delete(name);
    else map.set(name,selection?.id || '');
    field.dispatchEvent(new Event('input',{bubbles:true}));
  }
  const showFree=ui && venuePicker(host.querySelector('[data-free-picker]'),ui,{root:host,tools:host.querySelector('[data-free-tools]'),free:true,environment,regionId,
    choose:(name,selection)=>bind(free,freeLinks,name,selection)});
  free.oninput=()=>showFree?.({area:[],anchors:names(free.value),names:[],links:linksFor(freeLinks,names(free.value))});
  free.oninput();
  function add(rule={}) {
    const group=host.ownerDocument.createElement('div');
    group.className='lj-me-fields lj-me-venue';
    group.innerHTML=`<div class="lj-me-wide lj-me-venue-tools">
        <strong data-group-label></strong><div class="lj-venue-buttons" data-group-tools></div>
        <button type="button" data-delete-venue>移除分组</button>
      </div>
      <button type="button" class="lj-me-wide" data-use-event-area hidden>改为整区生效</button>
      <label><span data-area-label></span>
        <input name="venueArea" autocomplete="off" placeholder="例：青森县 › 八户市" value="${esc((rule.area || []).join(' › '))}">
      </label>
      <label>地域识别名（顿号分隔）<input name="venueAreaNames" placeholder="如八户" autocomplete="off"></label>
      <small data-area-review class="lj-me-wide" hidden>地区已更改，请复查原地域识别名。</small>
      <div class="lj-me-wide lj-venue-names">
        <label><span>${environment?'地点名':'举办场馆名'}<small data-anchor-count></small></span><textarea name="venueAnchors" rows="2" placeholder="每行一个，如中央广场"></textarea></label>
        <label><span>当地识别名<small data-local-count></small></span><textarea name="venueAliases" rows="2" placeholder="每行一个别名，需指定地区"></textarea></label>
      </div>
      <div class="lj-me-wide lj-venue-extra" data-extra-venue></div>
      <div class="lj-me-wide" data-group-picker></div>`;
    const geographic=eventAreaNames(rule.area || [],rule.anchors || [],rule.areaNames);
    group.querySelector('[name=venueAreaNames]').value=geographic.join('、');
    group.querySelector('[name=venueAnchors]').value=(rule.anchors || []).filter(name=>!geographic.includes(name)).join('\n');
    group.querySelector('[name=venueAliases]').value=(rule.names || []).join('\n');
    const extra=group.querySelector('[data-extra-venue]');
    const anchors=group.querySelector('[name=venueAnchors]'),aliases=group.querySelector('[name=venueAliases]');
    for(const field of [anchors,aliases])field.rows=Math.max(2,Math.min(6,names(field.value).length));
    optionalText(anchors,extra,environment?'手填地点名':'手填场馆名');
    optionalText(aliases,extra,'当地识别名');
    optionalText(group.querySelector('[name=venueAreaNames]'),extra,'地域识别名');
    const areaInput=group.querySelector('[name=venueArea]');
    const state={raw:areaInput.value,areaId:rule.areaId,links:new Map((rule.links || []).map(link=>[link.name,link.id]))};
    bindings.set(group,state);
    const {area:original}=readGroup(group);
    state.render=ui && venuePicker(group.querySelector('[data-group-picker]'),ui,{root:host,tools:group.querySelector('[data-group-tools]'),environment,regionId,
      choose(name,selection,path) {
        if (name!=='') return bind(group.querySelector('[name=venueAnchors]'),state.links,name,selection);
        if (path) areaInput.value=path.join(' › ');
        state.raw=areaInput.value;
        state.areaId=selection===null?undefined:selection?.id || '';
        areaInput.dispatchEvent(new Event('input',{bubbles:true}));
      }});
    group.oninput=()=>{
      describe(group);
      const {area,areaNames}=readGroup(group);
      const changed=original.join(' › ')!==area.join(' › ');
      const old=areaNames.filter(name=>geographic.includes(name));
      group.querySelector('[data-area-review]').hidden=!changed || eventAreaNames(area,old).length===old.length;
    };
    list.append(group);
    describe(group);
    return group;
  }
  function describe(group) {
    const rule=readGroup(group);
    bindings.get(group).render?.(rule);
    const linked=rule.anchors.length || rule.names.length;
    if (linked) siteGroups.add(group);
    const cleared=!linked && siteGroups.has(group);
    const entire=!cleared && isEventAreaRule(rule);
    const site=environment?'地点':'场馆';
    const aliasOnly=rule.areaNames.length && rule.anchors.length===rule.areaNames.length && !rule.names.length;
    const name=cleared?'已清空 · 保存时移除':entire?'整区生效':aliasOnly?'地域名关联':linked?site+'关联':'新增分组';
    group.querySelector('[data-use-event-area]').hidden=!(cleared && rule.area.length);
    group.querySelector('[data-group-label]').textContent=([...list.children].indexOf(group)+1)+' · '+name;
    const amount=text=>{
      const n=text.split('\n').filter(line=>line.trim()).length;
      return n?' · '+n+' 行':' · 每行一个';
    };
    const anchors=group.querySelector('[name=venueAnchors]'), aliases=group.querySelector('[name=venueAliases]');
    group.querySelector('[data-anchor-count]').textContent=amount(anchors.value);
    group.querySelector('[data-local-count]').textContent=amount(aliases.value);
    const area=group.querySelector('[name=venueArea]');
    const required=rule.names.length>0,missing=required && !rule.area.length;
    const signal=missing && !area.hasAttribute('aria-invalid');
    area.setAttribute('aria-required',String(required));
    if(missing)area.setAttribute('aria-invalid','true');
    else area.removeAttribute('aria-invalid');
    group.querySelector('[data-area-label]').textContent=(entire?'生效地区':linked?site+'所在地区':'地区')+
      (missing?' · 必填（已填当地识别名）':'');
    group.querySelector('[data-area-label]').classList.toggle('is-ready',required && !missing);
    if(signal)pointNext(area);
  }
  function refresh() {
    [...list.children].forEach(describe);
    host.dispatchEvent(new Event('input',{bubbles:true}));
  }
  for (const scope of venueScopes) add(scope);
  host.querySelector('[data-add-venue]').onclick=()=>{
    const row=add();
    refresh();
    const field=row.querySelector('[name=venueArea]');
    field.focus({preventScroll:true});bringIntoEditor(row);showChange(row);
  };
  list.onclick=event=>{
    const group=event.target.closest('.lj-me-venue');
    if (event.target.closest('[data-use-event-area]')) siteGroups.delete(group);
    else if (event.target.closest('[data-delete-venue]')) group.remove();
    else return;
    refresh();
  };
  function readGroup(group) {
    const areaNames=distinct(group.querySelector('[name=venueAreaNames]').value.split('、'));
    const raw=group.querySelector('[name=venueArea]').value;
    const state=bindings.get(group);
    const anchors=distinct([...names(group.querySelector('[name=venueAnchors]').value),...areaNames]);
    const aliases=names(group.querySelector('[name=venueAliases]').value);
    const links=linksFor(state.links,distinct([...anchors,...aliases]));
    return {
      area:raw.split(/\s*(?:›|>|\/|／|、)\s*/u).map(s=>s.trim()).filter(Boolean),areaNames,
      ...(state.areaId!==undefined && raw===state.raw && {areaId:state.areaId}),
      anchors,names:aliases,...(links.length && {links}),
    };
  }
  function read() {
    const rules=[...list.children].flatMap(group=>{
      const r=readGroup(group);
      return r.anchors.length || r.names.length || r.area.length && !siteGroups.has(group) ? [r] : [];
    });
    return {placeNames:distinct([...names(free.value),...scopedNames(rules)]),venueScopes:rules,
      placeLinks:linksFor(freeLinks,names(free.value))};
  }
  host.closest('form')?.elements?.regionId?.addEventListener('change',()=>{
    free.oninput();
    [...list.children].forEach(describe);
  });
  const baseline=JSON.stringify(read());
  return ()=>{
    const next=read();
    return JSON.stringify(next)===baseline ? null : next;
  };
}
