import { jumpLabel } from './jump-label.js';
import { esc } from './dom.js';
import { PLACE_EDIT_TYPES } from '../src/place-edits.js';
import { createLivingAreaBoundary, livingAreaAnchor, releasedLivingAreaMembers, selectLivingAreaMembers } from '../src/living-area-draw.js';

const byType = new Map(PLACE_EDIT_TYPES.map(row=>[row.id,row]));
const label = row => row.name || row.label || row.id;
const byName = (a,b) => label(a).localeCompare(label(b),'zh-CN');

function groupsFor(rows) {
  const groups = new Map();
  for (const row of [...rows].sort(byName)) {
    const path = row.typePathIds || [];
    let type = byType.get(row.typeId || row.materialTypeId || row.classificationId || path.at(-1));
    while (type?.parentId && byType.has(type.parentId)) type=byType.get(type.parentId);
    const name = type?.label || type?.name || '其他地点';
    if (!groups.has(name)) groups.set(name,[]);
    groups.get(name).push(row);
  }
  return [...groups].sort(([a],[b])=>a.localeCompare(b,'zh-CN'));
}

const button = (action,text,attrs='') => '<button type="button" class="lj-button" data-area-action="'+action+'" '+attrs+'>'+text+'</button>';

export function createLivingAreaDraw({surface,map,district,draft,catalog,returnPage,onCommit,onCancel,notify}) {
  const returnLabel = text => jumpLabel('map',returnPage,text);
  const doc = surface.ownerDocument;
  if (!doc.getElementById('ljLivingAreaDrawStyle')) {
    const style = doc.createElement('link');
    style.id='ljLivingAreaDrawStyle';
    style.rel='stylesheet';
    style.href=new URL('./living-area-draw.css',import.meta.url).href;
    doc.head.append(style);
  }
  const host=doc.createElement('section');
  host.className='lj-living-area-draw';
  host.dataset.livingAreaDraw='';
  host.setAttribute('aria-label','生活带范围工具');
  surface.append(host);

  let mode='box', geometry=draft?.values.boundaryGeometry || null, anchor=draft?.values.coordinates || null;
  const formerCenter=geometry && livingAreaAnchor(geometry);
  const formerPick=draft?.isNew ? null : draft?.id;
  let autoAnchor=!anchor || Boolean(formerCenter && Math.hypot(
    formerCenter.longitude-anchor.longitude, formerCenter.latitude-anchor.latitude)<1e-8);
  let pickAnchor=false, preview=null, selected=new Set(), release=new Set();
  let existing='', pending=false, dead=false, otherBounds=[], directoryPromise;

  function directory() {
    if (!directoryPromise) directoryPromise=catalog.livingAreaDirectory(district.id,formerPick).catch(error=>{
      directoryPromise=null; throw error;
    });
    return directoryPromise;
  }

  async function readOtherBounds() {
    const data=await directory();
    const others=(data?.areas || []).filter(row=>row.id!==formerPick);
    const results=await Promise.allSettled(others.map(row=>catalog.livingAreaBoundary(row,{purpose:'display'})));
    if (dead) return;
    otherBounds=results.flatMap(result=>result.status==='fulfilled' && result.value ? [result.value] : []);
    syncMap();
  }

  function syncMap() {
    map.setLivingAreaDrawing({
      mode,geometry,anchor,pickAnchor,others:otherBounds,
      interactive:!preview && !pending,
      onStroke(points,positionAt) {
        const next=createLivingAreaBoundary(points,mode,positionAt);
        if (!next) return;
        geometry=next;
        if (autoAnchor || !anchor) anchor=livingAreaAnchor(geometry);
        render();
      },
      onAnchor(position) {
        anchor=position; autoAnchor=false; pickAnchor=false;
        render('anchor');
      },
    });
  }

  function controls() {
    return '<div class="lj-area-draw-controls">'+
      '<div class="lj-area-draw-mode" role="group" aria-label="画范围方式">'+
      button('box','拖拉框','aria-pressed="'+(mode==='box')+'"')+
      button('lasso','随手套索','aria-pressed="'+(mode==='lasso')+'"')+
      '</div>'+
      button('redraw','重画',geometry ? 'data-clear-ready="true"' : 'disabled')+
      button('cancel',returnLabel('取消'))+
      button('preview',pending ? '读取中…' : '确认范围','data-primary'+(geometry && !pending ? '' : ' disabled'))+
      '</div>';
  }

  function rowCheckbox(row,attr,checked) {
    return '<label class="lj-area-draw-member"><input type="checkbox" '+attr+'="'+esc(row.id)+'"'+(checked?' checked':'')+
      '><span>'+esc(label(row))+'</span>'+(row.childCount ? '<small>下辖 '+row.childCount+'</small>' : '')+'</label>';
  }

  function memberGroup(title,rows,index) {
    return '<section class="lj-area-draw-group"><label class="lj-area-draw-group-check" title="整组选取">'+
      '<input type="checkbox" data-area-group="'+index+'" aria-label="'+esc('整组选取 '+title)+'"></label>'+
      '<details><summary><span>'+esc(title)+'</span><small data-area-group-count="'+index+'"></small></summary>'+
      '<div class="lj-area-draw-rows">'+rows.map(row=>rowCheckbox(row,'data-area-member',selected.has(row.id))).join('')+
      '</div></details></section>';
  }

  function ledger() {
    const count=[...selected].filter(id=>existing!==id).length;
    if (!preview) return null;
    const have=preview.result.candidates.length+preview.result.special.length;
    const back=release.size;
    return {count,have,back,before:preview.result.total,after:preview.result.total-count+back,ordinary:preview.result.candidates.length};
  }

  function syncChoices() {
    if (!preview) return;
    const {count,have,back,before,after,ordinary}=ledger();
    host.querySelector('[data-area-ledger]').textContent=
      '圈中本区可收编散点 '+have+' 处 · 已选 '+count+' 处';
    host.querySelector('[data-area-remaining]').textContent=
      '「'+label(district)+'」直辖顶层 '+before+' → '+after+' 处'+
      (!draft ? ' · 新建方案 '+(after+1)+' 处' : '')+(back ? ' · 退回 '+back+' 处' : '');
    for (const input of host.querySelectorAll('[data-area-member]')) {
      const id=input.dataset.areaMember;
      input.disabled=pending || id===existing;
      input.checked=id!==existing && selected.has(id);
    }
    for (const input of host.querySelectorAll('[data-area-group]')) {
      const index=Number(input.dataset.areaGroup);
      const group=preview.groups[index][1].filter(row=>row.id!==existing);
      const checked=group.filter(row=>selected.has(row.id)).length;
      input.checked=group.length>0 && checked===group.length;
      input.indeterminate=checked>0 && checked<group.length;
      input.disabled=pending || !group.length;
      host.querySelector('[data-area-group-count="'+index+'"]').textContent=checked+'/'+group.length;
    }
    const all=host.querySelector('[data-area-all]');
    if (all) {
      const checked=preview.result.candidates.filter(row=>selected.has(row.id)).length;
      all.checked=ordinary>0 && checked===ordinary;
      all.indeterminate=checked>0 && checked<ordinary;
      all.disabled=pending || !ordinary;
    }
    const existingButton=host.querySelector('[data-area-action="existing"]');
    if (existingButton) existingButton.disabled=pending || !existing || !count;
  }

  function previewMarkup() {
    const {result,groups,returned,areas}=preview;
    const targets=areas.length ? '<label class="lj-area-draw-target"><span>已有生活带</span><select data-area-target aria-label="选择本区已有生活带">'+
      '<option value="">请选择生活带</option>'+areas.map(row=>'<option value="'+esc(row.id)+'"'+(row.id===existing?' selected':'')+'>'+esc(label(row))+'</option>').join('')+'</select></label>' : '';
    return '<div class="lj-area-draw-sheet" data-living-area-preview>'+
      '<header><strong role="status" data-area-ledger></strong><small data-area-remaining></small></header>'+
      '<div class="lj-area-draw-list" '+(groups.length || returned.length ? '' : 'hidden')+'>'+
      (result.candidates.length ? '<label class="lj-area-draw-all"><input type="checkbox" data-area-all>全选普通散点</label>' : '')+
      groups.map(([title,rows],i)=>memberGroup(title,rows,i)).join('')+
      (returned.length ? '<details class="lj-area-draw-return"><summary>缩圈后可退回市区町村 <small>'+returned.length+' 处</small></summary>'+
      '<div class="lj-area-draw-rows">'+returned.map(row=>rowCheckbox(row,'data-area-release',release.has(row.id))).join('')+'</div></details>' : '')+
      '</div>'+
      '<footer>'+(!draft ? targets : '')+
      '<div class="lj-area-draw-sheet-buttons">'+button('redraw','重画','data-clear-ready="true"')+button('cancel',returnLabel('取消'))+
      (draft ? button('apply',returnLabel('确认调整'),'data-primary') : button('existing',returnLabel('归入已有生活带'))+button('new',returnLabel('新建生活带'),'data-primary'))+
      '</div></footer></div>';
  }

  function render(focus) {
    if (dead) return;
    host.classList.toggle('is-preview',Boolean(preview));
    host.innerHTML=preview ? previewMarkup() :
      '<div class="lj-area-draw-toolbar"><strong>'+esc(label(district))+' · '+(draft?'生活带范围':'地图框选分流')+'</strong>'+controls()+
      (geometry ? '<div class="lj-area-draw-anchor"><label><input type="checkbox" data-area-anchor-sync'+(autoAnchor?' checked':'')+
      '>同步主锚点</label>'+button('anchor',pickAnchor?'在地图上点新锚点':'移动图钉','aria-pressed="'+pickAnchor+'"')+'</div>' : '')+'</div>';
    syncChoices();
    if (pending) host.querySelectorAll('button,select,input').forEach(node=>{if (node.dataset.areaAction!=='cancel') node.disabled=true;});
    syncMap();
    if (focus) host.querySelector('[data-area-action="'+focus+'"]:enabled')?.focus({preventScroll:true});
  }

  async function openPreview() {
    if (!geometry) return;
    pending=true; pickAnchor=false; render();
    try {
      const data=await directory();
      if (dead) return;
      if (!data) throw new Error('该市区町村的目录暂不可读');
      const trails=formerPick ? await catalog.ancestorPaths(formerPick,{directory:true}) : [];
      if (dead) return;
      const ancestors=new Set(trails.flat().map(row=>row.id));
      const result=selectLivingAreaMembers(data.direct,{adminNodeId:district.id,geometry,targetId:draft?.id});
      result.special=result.special.filter(row=>!ancestors.has(row.id));
      const returned=releasedLivingAreaMembers(data.previous,{geometry,areaId:draft?.id,adminNodeId:district.id}).sort(byName);
      const groups=groupsFor(result.candidates);
      if (result.special.length) groups.push(['既有生活带与大型铁路车站 · 特例',result.special.sort(byName)]);
      selected=new Set(result.candidates.map(row=>row.id));
      release=new Set();
      if (draft?.livingAreaMembership) {
        for (const row of result.special) if (draft.livingAreaMembership.adoptIds.includes(row.id)) selected.add(row.id);
        for (const row of returned) if (draft.livingAreaMembership.releaseIds.includes(row.id)) release.add(row.id);
      }
      preview={result,groups,returned,areas:[...data.areas].sort(byName)};
    } finally {
      pending=false; render(preview ? (draft?'apply':'new') : 'preview');
    }
  }

  async function commit(action) {
    pending=true;
    const membership={adminNodeId:district.id,adoptIds:[...selected].filter(id=>action!=='existing' || existing!==id),releaseIds:[...release]};
    for (const node of host.querySelectorAll('button,select,input')) node.disabled=true;
    try { await onCommit({action,geometry,anchor,membership,targetId:existing}); }
    finally {
      pending=false;
      if (!dead) {
        for (const node of host.querySelectorAll('button,select,input')) node.disabled=false;
        syncChoices();
      }
    }
  }

  // A tap after drawing can finish without a browser-generated click.
  let confirmTap = null;
  host.addEventListener('touchstart', event => {
    const button = event.target.closest('button[data-area-action="preview"]:enabled');
    const point = event.touches[0];
    confirmTap = button && event.touches.length === 1
      ? {button,id:point.identifier,x:point.clientX,y:point.clientY,start:event.timeStamp} : null;
  }, {passive:true});
  host.addEventListener('touchmove', event => {
    const point = event.touches[0];
    if (confirmTap && (event.touches.length !== 1 || Math.hypot(point.clientX - confirmTap.x,point.clientY - confirmTap.y) > 9)) {
      confirmTap = null;
    }
  }, {passive:true});
  for (const type of ['touchcancel','contextmenu']) host.addEventListener(type, () => { confirmTap = null; });
  host.addEventListener('touchend', event => {
    const tap = confirmTap, point = event.changedTouches[0];
    confirmTap = null;
    if (!tap || !event.cancelable || point?.identifier !== tap.id || tap.button.disabled) return;
    if (event.timeStamp - tap.start >= 480 || Math.hypot(point.clientX - tap.x,point.clientY - tap.y) > 9) return;
    if (!tap.button.contains(doc.elementFromPoint(point.clientX,point.clientY))) return;
    event.preventDefault();
    tap.button.click();
  }, {passive:false});

  host.addEventListener('click',event=>{
    const action=event.target.closest('[data-area-action]')?.dataset.areaAction;
    if (!action) return;
    event.preventDefault();
    void (async()=>{
      if (action==='cancel') { await onCancel(); return; }
      if (pending) return;
      if (action==='apply' || action==='existing' || action==='new') { await commit(action); return; }
      if (action==='preview') { await openPreview(); return; }
      if (action==='redraw') {
        geometry=null; pickAnchor=false; preview=null; existing=''; if (autoAnchor) anchor=null;
      } else if (action==='anchor') pickAnchor=!pickAnchor;
      else { mode=action; pickAnchor=false; }
      render(action==='redraw'?mode:action);
    })().catch(error=>notify(error.message || String(error),'error'));
  });

  host.addEventListener('change',event=>{
    const node=event.target;
    if (node.matches('[data-area-anchor-sync]')) {
      autoAnchor=node.checked;
      if (autoAnchor) anchor=livingAreaAnchor(geometry);
      render(); return;
    }
    if (!preview) return;
    const set=(list,id)=>node.checked ? list.add(id) : list.delete(id);
    if (node.dataset.areaTarget!==undefined) existing=node.value;
    if (node.dataset.areaMember) set(selected,node.dataset.areaMember);
    if (node.dataset.areaRelease) set(release,node.dataset.areaRelease);
    if (node.dataset.areaGroup!==undefined)
      for (const row of preview.groups[Number(node.dataset.areaGroup)][1]) if (row.id!==existing) set(selected,row.id);
    if (node.dataset.areaAll!==undefined) for (const row of preview.result.candidates) set(selected,row.id);
    syncChoices();
  });

  render('box');
  void readOtherBounds().catch(()=>{ /* The preview retries a directory read if needed. */ });
  return {destroy(){ dead=true; host.remove(); map.setLivingAreaDrawing(null); }};
}
