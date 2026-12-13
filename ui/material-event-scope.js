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
    <label for="${local?'ljSlicePlaces':'ljPlaceNames'}">${environment?'适用地点名（每行一个）':'不限定区域的场馆名（每行一个）'}</label>
    <div class="lj-venue-buttons" data-free-tools></div>
  </div>
  <textarea rows="2" id="${local?'ljSlicePlaces':'ljPlaceNames'}" name="${local?'slicePlaces':'placeNames'}" data-venue-free placeholder="按名字指定时填全名，如风铃馆。可直接从地点中选取。"></textarea>
  <div data-free-picker></div>`;
  const list=host.querySelector('[data-venue-list]'), free=host.querySelector('[data-venue-free]');
  const siteGroups=new WeakSet(), bindings=new WeakMap();
  free.value=placeNames.filter(name=>!grouped.has(name)).join('\n');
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
      <label>地域识别名（用顿号分隔）<input name="venueAreaNames" placeholder="可留空，如八户" autocomplete="off"></label>
      <small data-area-review class="lj-me-wide" hidden>地区已更改，请复查原地域识别名。</small>
      <label>${environment?'地点名':'举办场馆名'}（每行一个）<textarea name="venueAnchors" rows="2" placeholder="按整个地区生效时可留空，如中央广场"></textarea></label>
      <label>当地识别名（每行一个别名）<textarea name="venueAliases" rows="2" placeholder="选填。使用别名时须填所在地区。"></textarea></label>
      <div class="lj-me-wide" data-group-picker></div>`;
    const geographic=eventAreaNames(rule.area || [],rule.anchors || [],rule.areaNames);
    group.querySelector('[name=venueAreaNames]').value=geographic.join('、');
    group.querySelector('[name=venueAnchors]').value=(rule.anchors || []).filter(name=>!geographic.includes(name)).join('\n');
    group.querySelector('[name=venueAliases]').value=(rule.names || []).join('\n');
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
    group.querySelector('[name=venueArea]').setAttribute('aria-required',String(rule.names.length>0));
    group.querySelector('[data-area-label]').textContent=(entire?'生效地区':linked?site+'所在地区':'地区')+
      (rule.names.length?'（必填，由大到小用 › 分隔）':'（由大到小，用 › 分隔）');
  }
  function refresh() {
    [...list.children].forEach(describe);
    host.dispatchEvent(new Event('input',{bubbles:true}));
  }
  for (const scope of venueScopes) add(scope);
  host.querySelector('[data-add-venue]').onclick=()=>{
    const row=add();
    refresh();
    row.querySelector('input').focus();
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
