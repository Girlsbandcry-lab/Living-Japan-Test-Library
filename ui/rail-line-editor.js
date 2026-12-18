import {esc,ask} from './dom.js';
import {stopPair,unlinkedRailStops,railBends,setRailBends} from '../src/rail-line-edits.js';
import {nextStop,openLineSheet,packLineSheet,writeRailChange} from '../src/rail-line-drafts.js';
import {interfaceMode} from './interface-mode.js';
import {stationChoice,readRailDrafts} from './rail-station-create.js';
import {openRailMap} from './rail-map-tools.js';

// LJ-RAIL-WORKSHOP · station creation, drafting and the map use the same ordered stop pairs.
export async function openRailLineEditor({ui,getService,afterSave,getView,regionOptions}) {
  if (interfaceMode(ui)==='simple' || document.querySelector('[data-rail-editor]')) return;
  const {catalog,store}=ui.bridge;
  const dialog=document.createElement('dialog');
  dialog.className='lj-rail-editor';
  dialog.dataset.railEditor='';
  dialog.setAttribute('aria-label','电车线编辑');
  const get=selector=>dialog.querySelector(selector);
  const button=(key,text,attrs='')=>`<button type="button" data-rail-action="${key}" ${attrs}>${esc(text)}</button>`;
  const valueOf=answer=>answer?.id || answer?.choice || answer;
  const status=text=>{const node=get('[data-rail-status]');if (node) node.textContent=text || '';};
  let model,seen,source,drafts,list,localStops,stage,sheet,stationView;
  let busy=false,dirty=false,searchTicket=0,filter='',results=[];
  const current=()=>sheet.sections[sheet.selected];
  const label=key=>sheet.stops.get(key)?.label || key;
  const number=n=>Number(n.toFixed(1));

  async function refresh() {
    model=(await getService()).railModel;
    localStops=null;
    seen=store.read();
    source=seen.railLineEdits || {};
    drafts=await readRailDrafts(model,seen.railLineDrafts || {},catalog);
    list=model.lines.map(l=>({
      id:l.lineId,label:l.label || l.nameJa,
      group:!model.builtinIds.has(l.lineId)?'自建线路':source[l.lineId]?'已修改的内置线路':'内置线路'
    })).sort((a,b)=>a.label.localeCompare(b.label,'zh'));
  }
  function chooser() {
    const options=['自建线路','已修改的内置线路','内置线路'].map(group=>{
      const rows=list.filter(l=>l.group===group);
      if (!rows.length) return '';
      return `<optgroup label="${group}">`+rows.map(l=>
        `<option value="${esc(l.id)}"${l.id===sheet?.id?' selected':''}>${esc(l.label)}</option>`).join('')+'</optgroup>';
    }).join('');
    return `<div class="lj-rail-choose"><label><span>选择线路</span><select data-rail-line>`+
      `<option value="">选择已有线路…</option>${options}</select></label>`+button('new','＋新建线路')+'</div>';
  }
  function groups() {
    const draftRows=Object.values(drafts).map(d=>({id:d.id,label:d.name || '未命名线路'}));
    function group(title,rows,kind) {
      if (!rows.length) return '';
      return `<section class="lj-rail-group"><h3>${title}<small>${rows.length}</small></h3>`+
        rows.map(({id,label:name})=>{
          const data=`data-line-id="${esc(id)}"`;
          const draft=kind==='draft';
          const row=draft?drafts[id]:source[id];
          const stops=row?.sections?.[0]?.stops || [];
          const display=key=>(draft && row.stations?.[key]?.label) || model.stations.get(key)?.label || row.stations?.[key]?.label || key;
          const note=stops.length ? [display(stops[0]),stops.length>1?display(stops.at(-1)):null].filter(Boolean).join(' → ') : '';
          const buttons=draft ? button('edit','继续编辑',data)+button('discard','删稿',data) :
            button('view','查看',data)+button('edit',drafts[id]?'续编':'编辑',data)+
            (kind==='own'?button('delete','删除',data):button('restore','恢复内置',data));
          return `<div class="lj-rail-item"><div><b>${esc(name)}</b>`+
            (note && !row.builtin ? `<small>${esc(note)} · ${stops.length} 站</small>` : '')+
            `</div>${buttons}</div>`;
        }).join('')+'</section>';
    }
    return group('草稿',draftRows,'draft')+
      group('自建线路',list.filter(l=>l.group==='自建线路'),'own')+
      group('已修改的内置线路',list.filter(l=>l.group==='已修改的内置线路'),'builtin');
  }
  function manager(message='') {
    sheet=null;dirty=false;stationView=null;
    ++searchTicket;
    const content=groups();
    dialog.innerHTML=`<header><h2>电车线管理</h2>${button('cancel','关闭','aria-label="关闭线路窗口"')}</header>`+
      `<div class="lj-rail-body">${chooser()}`+
      (content || '<p class="lj-rail-empty">选择已有线路修改站序和车程，或新建线路，在地图上建站、画走向。</p>')+
      `<div role="status" data-rail-status>${esc(message)}</div></div>`;
  }
  function open(id,{preview=false}={}) {
    const next=openLineSheet(model,id,preview?null:drafts[id]);
    sheet=next;
    dirty=false;filter='';stationView=null;
    render();
    if (preview) showMap('view',{fromList:true});
    else if (!next.name) get('[data-rail-name]').focus();
  }
  function returnToList(message='') {
    manager(message);
    get('[data-rail-line]').focus({preventScroll:true});
  }
  function updateSummary() {
    const section=current();
    const seconds=section.stops.reduce((sum,a,i)=>{
      const b=nextStop(section,i);
      if (!b) return sum;
      const manual=section.minutes?.[stopPair(a,b)];
      return sum+(manual ? manual*60:model.leg(sheet.id,section,a,b,sheet.stops).seconds);
    },0);
    get('[data-rail-summary]').textContent=section.stops.length+' 站'+(section.stops.length>1?
      ' · 行车约 '+number(seconds/60)+' 分':'')+(section.closed && section.stops.length>2?' · 环线':'');
  }
  function stopRows() {
    const section=current(), q=filter.trim().toLowerCase();
    const rows=section.stops.map((id,i)=>({id,i,name:label(id)}))
      .filter(s=>!q || [s.id,s.name].some(v=>v.toLowerCase().includes(q)));
    const host=get('[data-rail-stops-host]');
    if (!rows.length) {
      host.innerHTML=`<p class="lj-rail-empty">${q?'没有匹配筛选词的沿途车站。':'先搜已有车站，或在地图上点选位置建站。'}</p>`;
      return;
    }
    const automatic={...section,minutes:{}};
    host.innerHTML=rows.map(({id,i,name})=>{
      const next=nextStop(section,i), data=`data-index="${i}"`;
      let leg=`<span class="lj-rail-terminus">${i===0?'起点 · 可继续加站':'终点站'}</span>`;
      if (next) {
        const pair=stopPair(id,next);
        const minutes=section.minutes?.[pair];
        const {rough,seconds,points}=model.leg(sheet.id,automatic,id,next,sheet.stops);
        const hint=(rough?'≈':'')+number(seconds/60);
        const bends=railBends(section,id,next);
        leg=`<label class="lj-rail-time-cell" title="至下一站「${esc(label(next))}」耗时（分钟）"><span class="lj-rail-next-arrow">↓${esc(label(next))}</span>`+
          `<input type="number" min="0.01" step="any" data-rail-minutes="${esc(pair)}" value="${esc(minutes ?? '')}" aria-label="至${esc(label(next))}的分钟数" placeholder="${esc(hint)}"><em>分</em></label>`+
          button('draw',bends.length?'走向 · '+bends.length+' 点':'画走向',`${data} aria-label="画走向：${esc(name)}至${esc(label(next))}" ${points.length<2?'disabled':''}`);
      }
      const reorder=(action,text,title,edge)=>button(action,text,`${data} title="${q?'清空筛选后可调整站序':title}" aria-label="${title}${esc(name)}" ${edge || q?'disabled':''}`);
      return `<div class="lj-rail-stop lj-rail-stop-row" data-rail-row="${i}"><span class="lj-rail-idx">${i+1}</span>`+
        `<b class="lj-rail-stop-name" title="${esc(name)}">${esc(name)}</b><span class="lj-rail-leg">${leg}</span>`+
        '<span class="lj-rail-actions">'+reorder('up','↑','上移',!i)+reorder('down','↓','下移',i===section.stops.length-1)+
        button('remove','×',`data-clear-ready="true" ${data} title="从本段移出${esc(name)}" aria-label="移出${esc(name)}"`)+'</span></div>';
    }).join('');
  }
  function render(focusIndex=null) {
    ++searchTicket;results=[];
    const section=current();
    const labels=sheet.sections.map(s=>s.stops.length?
      label(s.stops[0])+' → '+label(s.stops.at(-1))+(s.closed?'（环线）':''):'新站段');
    const options=sheet.sections.map((s,i)=>{
      const name=labels[i],via=s.stops.length>2?' · 经'+label(s.stops[1]):'';
      const suffix=labels.indexOf(name)!==labels.lastIndexOf(name)?'（'+s.stops.length+' 站'+via+'）':'';
      return `<option value="${i}" ${i===sheet.selected?'selected':''}>${esc(name+suffix)}</option>`;
    }).join('');
    const saved=source[sheet.id], builtin=model.builtinIds.has(sheet.id);
    const manage=saved ? (builtin?button('restore','恢复内置'):button('delete','删除线路')) : '';
    const draft=drafts[sheet.id]?' · 草稿':'';
    dialog.innerHTML=`<header>${button('back','‹ 线路管理')}<h2>${builtin?'内置线路':'自建线路'}${draft}</h2>`+
      button('cancel','关闭','aria-label="关闭线路窗口"')+'</header>'+
      '<div class="lj-rail-body"><div class="lj-rail-meta-grid">'+
      `<label><span>线路名称</span><input data-rail-name autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" value="${esc(sheet.name)}" placeholder="输入线路显示名称"></label>`+
      (sheet.sections.length>1?`<label><span>运行站段</span><select data-rail-section>${options}</select></label>`:'')+
      '</div><div class="lj-rail-add-box"><div class="lj-rail-add-row"><label><span>添加车站到末尾</span>'+
      '<input autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-rail-query type="search" placeholder="搜站名或 5 位地点编号"></label>'+
      button('station','＋地图建站')+'</div><div data-rail-results></div></div>'+
      '<div class="lj-rail-stops-bar"><span class="lj-rail-summary-badge" data-rail-summary></span>'+
      (section.stops.length>=6?'<input type="search" data-rail-filter class="lj-rail-stop-filter" aria-label="筛选本站段车站" placeholder="筛选站名" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">':'')+
      button('preview','看全线',sheet.sections.some(s=>s.stops.length)?'':'disabled')+
      '</div><div class="lj-rail-stops" data-rail-stops-host></div>'+
      `<div class="lj-rail-edit-note" role="status" data-rail-status></div></div>`+
      `<footer>${manage}<span></span>${button('draft','存草稿')}${button('save','保存线路')}</footer>`;
    if (get('[data-rail-filter]')) get('[data-rail-filter]').value=filter;
    else filter='';
    updateSummary();
    stopRows();
    if (focusIndex!==null) get(`[data-rail-row="${focusIndex}"]`)?.scrollIntoView({block:'nearest'});
  }

  function append(stop) {
    if (current().stops.includes(stop.stationId)) {status('这座车站已在当前站段。');return;}
    sheet.stops.set(stop.stationId,stop);
    current().stops.push(stop.stationId);
    dirty=true;filter='';
    render(current().stops.length-1);
    get('[data-rail-query]').focus({preventScroll:true});
  }
  async function search(term) {
    const ticket=++searchTicket;
    const box=get('[data-rail-results]');
    const q=term.trim();
    results=[];
    box.replaceChildren();
    status('');
    if (!q) return;
    box.textContent='正在查找车站…';
    try {
      const [local,rows]=await Promise.all([localStops ||= unlinkedRailStops(model,catalog),catalog.searchMapStations(q)]);
      if (ticket!==searchTicket) return;
      const matches=local.filter(s=>[s.label,s.stationId].some(n=>String(n || '').includes(q)));
      const official=await Promise.all(rows.filter(r=>!catalog.isPlaceHidden?.(r.id)).map(async r=>{
        const full=await catalog.resolve(r.id,{regionCode:r.regionCode}) || r;
        return stationChoice(model,full,sheet.stops) || {missing:full,stationId:full.id,placeId:full.id,label:full.name};
      }));
      if (ticket!==searchTicket) return;
      const unique=new Map();
      for (const s of [...official,...matches]) if (!unique.has(s.stationId)) unique.set(s.stationId,s);
      results=[...unique.values()].slice(0,20);
      box.innerHTML=results.length ? results.map((s,i)=>
        `<button type="button" data-rail-add="${i}"><span>${esc(s.label)}</span><small>${s.missing?'补落点 · ':''}${esc(s.placeId || s.stationId)}</small></button>`).join('') :
        '<span>没找到车站，可点「地图建站」。</span>';
    } catch(e) {
      if (ticket===searchTicket) {localStops=null;box.textContent=e.message || '暂时无法读取车站。';}
    }
  }

  function showMap(mode,{segment,existing,fromList=false,saved=false}={}) {
    if (stage) return;
    const original=getView();
    const view={...(mode==='station' && stationView ? {...stationView,continueHere:true} : original),originalRegion:original.regionCode};
    const term=get('[data-rail-query]')?.value.trim() || '';
    stage=openRailMap({ui,dialog,sheet,model,mode,segment,existing,view,regionOptions,term,saved,
      async done(out){
        stage=null;
        if (out.view) stationView=out.view;
        if (out.stop) {
          localStops=null;
          append(model.canonicalStop(out.stop));
          status('已保存车站「'+out.stop.label+'」并加入站序。');
        } else if (out.points) {
          if (JSON.stringify(out.points)!==JSON.stringify(railBends(current(),...segment))) {
            setRailBends(current(),...segment,out.points);
            dirty=true;
            render(current().stops.indexOf(segment[0]));
          }
        } else if (fromList && out.cancel) returnToList();
        else if (out.list) { if (await leaveSheet()) returnToList(); }
        else if (saved && out.cancel) await close();
        else if (fromList && drafts[sheet.id]) open(sheet.id);
      }
    });
  }
  async function persist(action,id,record) {
    if (busy) return false;
    busy=true;
    dialog.setAttribute('aria-busy','true');
    status('正在保存…');
    try {
      await writeRailChange(store,seen,id,action,record);
      dirty=false;
      if (action!=='draft' && action!=='discard') await afterSave();
      await refresh();
      return true;
    } catch(e) {
      status(e.message);
      return false;
    } finally {
      busy=false;
      dialog.removeAttribute('aria-busy');
    }
  }
  async function save(asDraft,leaving=false) {
    const invalid=get('input:invalid,select:invalid');
    if (invalid) {invalid.reportValidity();return false;}
    const id=sheet.id;
    if (!asDraft && !dirty && !drafts[id] && model.lines.some(l=>l.lineId===id)) {
      showMap('view'); return true;
    }
    let record;
    try {record=packLineSheet(sheet,model,source[id],asDraft);}
    catch(e) {status(e.message);return false;}
    if (!await persist(asDraft?'draft':'save',id,record)) return false;
    if (leaving) return true;
    if (asDraft) {
      returnToList('草稿已保存，可继续编辑。正式保存前不影响算路。');
    } else {
      sheet=openLineSheet(model,id);
      filter='';
      render();
      showMap('view',{saved:true});
    }
    return true;
  }
  async function remove(action,id) {
    if (busy) return;
    const draft=action==='discard',restore=action==='restore';
    const target=draft?drafts[id]:source[id];
    if (!target || (!draft && model.builtinIds.has(id)!==restore)) return;
    const verb=draft?'删除草稿':restore?'恢复内置':'删除线路';
    const message=draft?'仅删除这份草稿，已保存的线路和车站保留。':
      (restore?'只撤销这条内置线路的个人修改。':'整条自建线路将被删除，沿途车站和其他线路保留。')+
      (drafts[id]?'同时清除此线的草稿。':'')+(dirty?'未保存的修改也会放弃。':'');
    const result=await ask({title:verb+'「'+(target.name || '未命名线路')+'」？',message,
      choices:[{id:'keep',label:'取消'},{id:'confirm',label:verb,primary:restore}]});
    if (valueOf(result)!=='confirm') return;
    if (await persist(action,id)) returnToList(draft?'已删除草稿。':restore?'已恢复内置线路。':'已删除线路，车站已保留。');
  }
  async function leaveSheet(choose=ask) {
    if (busy) return false;
    if (!dirty) return true;
    const answer=valueOf(await choose({title:'线路还有未保存的修改',message:'保存草稿可以稍后续编，已建车站单独保留。',
      choices:[{id:'keep',label:'继续编辑'},{id:'discard',label:'放弃修改'},{id:'draft',label:'存草稿并离开',primary:true}]}));
    if (answer==='draft') return save(true,true);
    return answer==='discard';
  }
  async function close(choose=ask) {
    if (busy) return false;
    if (stage && (await stage.cancel())===false) return false;
    if (!dialog.open) return true;
    if (!await leaveSheet(choose)) return false;
    ++searchTicket;
    dialog.close();
    dialog.remove();
    delete ui.leaveRailLineEditor;
    return true;
  }
  dialog.addEventListener('input',e=>{
    if (busy || stage || !sheet) return;
    const node=e.target;
    if (node.hasAttribute('data-rail-name')) {sheet.name=node.value;dirty=true;status('');}
    if (node.hasAttribute('data-rail-filter')) {filter=node.value;stopRows();}
    if (node.hasAttribute('data-rail-query') && !e.isComposing) void search(node.value);
    if (node.hasAttribute('data-rail-minutes')) {
      const key=node.dataset.railMinutes;
      current().minutes ||= {};
      if (node.value) current().minutes[key]=Number(node.value);
      else delete current().minutes[key];
      dirty=true;
      updateSummary();
      status('');
    }
  });
  dialog.addEventListener('change',e=>{
    if (busy || stage) return;
    if (e.target.hasAttribute('data-rail-line')) {
      const id=e.target.value;
      if (id) try {open(id);} catch(e) {status(e.message);}
    }
    if (e.target.hasAttribute('data-rail-section')) {
      sheet.selected=Number(e.target.value);
      filter='';
      render();
    }
  });
  async function click(node) {
    if (!node || stage || busy) return;
    const {railAction:action,lineId,railAdd,index}=node.dataset;
    if (railAdd!==undefined) {
      const s=results[Number(railAdd)];
      if (s?.missing) showMap('station',{existing:s.missing});
      else if (s) append(s);
      return;
    }
    if (action==='cancel') return close();
    if (action==='back') {if (await leaveSheet()) returnToList();return;}
    if (action==='new') return open('personal-line-'+crypto.randomUUID());
    if (action==='edit' || action==='view') return open(lineId,{preview:action==='view'});
    if (['delete','restore','discard'].includes(action)) return remove(action,lineId || sheet.id);
    if (action==='draft' || action==='save') return save(action==='draft');
    if (action==='preview') return showMap('view');
    if (action==='station') return showMap('station');
    const i=Number(index),section=current(),ids=section.stops;
    if (action==='draw') return showMap('draw',{segment:[ids[i],nextStop(section,i)]});
    let target=i;
    if (action==='remove') ids.splice(i,1);
    else if (action==='up' || action==='down') {
      target=i+(action==='up'?-1:1);
      [ids[i],ids[target]]=[ids[target],ids[i]];
    } else return;
    dirty=true;
    render(Math.max(0,Math.min(ids.length-1,target)));
  }
  dialog.addEventListener('click',e=>{
    const node=e.target.closest('[data-rail-action],[data-rail-add]');
    if (node) click(node).catch(e=>status(e.message));
  });
  dialog.addEventListener('keydown',e=>{
    if (stage || e.key!=='Escape' || e.isComposing || !e.target.value) return;
    const query=e.target.hasAttribute('data-rail-query');
    if (!query && !e.target.hasAttribute('data-rail-filter')) return;
    e.preventDefault();e.stopPropagation();
    e.target.value='';
    if (query) void search('');
    else {filter='';stopRows();}
  });
  dialog.addEventListener('cancel',e=>{
    e.preventDefault();
    if (stage) void stage.cancel();
    else void close();
  });
  await refresh();
  if (interfaceMode(ui)==='simple' || document.querySelector('[data-rail-editor]')) return;
  ui.leaveRailLineEditor=close;
  manager();
  document.body.append(dialog);
  dialog.showModal();
}
