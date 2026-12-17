import {presentChoiceSheet} from './material-choice-sheet.js';
import {showChange} from './guide-feedback.js';
import {bringIntoEditor} from './material-condition-fields.js';
import {catalogRows} from '../src/venue-link-storage.js';
import {esc} from './dom.js';
import {linkedVenueId,lookupVenue,venueKey as key,venueLine,venueRow,withinOwner} from '../src/venue-links.js';
import {isPausedBoardRegion} from '../src/board-region-containers.js';
import {isHiddenPlace} from '../src/place-hidden.js';
import {isSpatialPlace} from '../src/place-admin-context.js';
import {playerAdultVisibility} from '../src/player-adult-visibility.js';
import {registeredActivationNames,surfaceNameOf} from '../src/place-surface-names.js';

// LJ-R66-VENUE-PICKER: reading a suggested match never writes it into a draft.
const labels={linked:'已关联',pending:'待关联',ambiguous:'同名待选',missing:'暂不可用',text:'仅用文字',outside:'已关联·超出地区'};
const unique=rows=>[...new Map(rows.filter(r=>r?.id).map(r=>[r.id,r])).values()];
function directory(ui,data=ui.engine.data) {
  const catalog=ui.bridge?.catalog,visibility=playerAdultVisibility(ui);
  const settings=ui.bridge?.store?.read?.()?.livingJapanSettings || {};
  const hidden=new Set(settings.hiddenPlaceIds || []);
  const visible=row=>row?.id && !row.isNavigation && !row.browseOnly && visibility.acceptsPlace(row) &&
    !isPausedBoardRegion(row,settings) && !catalog?.isPlaceHidden?.(row.id) && !(hidden.size && isHiddenPlace(row,hidden,data));
  const current=id=>catalog?.get?.(id) || venueRow(data,id);
  function path(row,area) {
    return venueLine(data,row).map(n=>current(n.id) || n)
      .filter(n=>visible(n) && surfaceNameOf(n) && (surfaceNameOf(n)!==n.id || current(n.id)) && (n.id!==row.id || area) &&
        (n.kind!=='country' || data.boardFolderRegions?.[n.id]));
  }
  const lazy=data===ui.engine.data && data.regionPackageMode && !data.isolatedBoardRuntime && !data.boardFolderRegions && catalog?.activationCandidates;
  return {data,catalog,visibility,visible,current,path,lazy};
}
function linkLabel(written,real,status,resolve='',context='',probe='') {
  const title=written+(real && real!==written?' → '+real:'');
  return '<span class="lj-venue-label" data-venue-status="'+status+'"'+(resolve?' data-resolve-venue="'+esc(resolve)+'"':'')+
    (probe?' data-venue-probe="'+esc(probe)+'"':'')+'>'+
    '<span>'+esc(title)+'</span><small>'+labels[status]+'</small>'+(context?'<span class="lj-venue-context">'+esc(context)+'</span>':'')+'</span>';
}
function describe(dir,rule,name,owner) {
  const area=name==='';
  const written=area?rule.area.join(' › '):name;
  if (!area && dir.lazy && linkedVenueId(rule,name)===undefined) {
    const probe=JSON.stringify({name,owner,rule});
    return {html:linkLabel(written,'','pending','','',probe),status:'pending'};
  }
  const result=lookupVenue(dir.data,rule,name,owner);
  const id=result.id || result.row?.id;
  const row=id && (dir.current(id) || result.row);
  let status=result.status,real='',resolve='',context='';
  if (row) {
    if (dir.visible(row)) {
      const target=rule.areaId || (!area && rule.area.length && lookupVenue(dir.data,rule,'',owner).id);
      const outside=!withinOwner(dir.data,row,owner) || (!area && target && !venueLine(dir.data,row).some(n=>n.id===target));
      status=outside?'outside':'linked';
      const path=dir.path(row,area);
      real=area?path.map(surfaceNameOf).join(' › '):surfaceNameOf(row);
      if (!area && rule.links?.some(link=>link.name===name)) {
        const from=path.findIndex(n=>n.id===target);
        context=path.slice(from+1).map(surfaceNameOf).join(' › ');
      }
    } else status='missing';
  } else if (id && !dir.catalog?.isPlaceHidden?.(id)) resolve=id;
  return {html:linkLabel(written,real,status,resolve,context),status};
}
export function venueLabels(ui,owner) {
  const dir=directory(ui);
  return (rule,name)=>describe(dir,rule,name,owner).html;
}
function linkActions(status) {
  const linked=['linked','missing','outside'].includes(status);
  const change=linked?'改选':status==='ambiguous'?'选定':'查找';
  return '<button type="button" data-find-venue>'+change+'</button>'+
    (linked?'<button type="button" data-unlink-venue>解除关联</button>':
      status==='text'?'<button type="button" data-auto-venue>恢复自动</button>':'');
}
const candidateDirectories=new WeakMap(), timers=new WeakMap();
async function probeNames(root,ui) {
  const nodes=[...root.querySelectorAll('[data-venue-probe]')];
  if (!nodes.length) return;
  const data=ui.engine.data,catalog=ui.bridge.catalog;
  const entries=nodes.map(node=>({node,...JSON.parse(node.dataset.venueProbe)}));
  const names=[...new Set(entries.map(e=>e.name))];
  let venueLinkRows;
  try {venueLinkRows=await catalogRows(catalog,names);}
  catch {return;}
  if (ui.engine.data!==data || ui.bridge.catalog!==catalog || !nodes.some(n=>root.contains(n))) return;
  const dir=directory(ui,{...data,venueLinkRows});
  for (const {node,name,owner,rule} of entries) {
    if (!root.contains(node)) continue;
    const {html,status}=describe(dir,rule,name,owner);
    const item=node.closest('[data-venue-index]');
    if (item) {
      candidateDirectories.set(item,dir);
      const actions=item.querySelector('.lj-venue-actions');
      if(node.dataset.venueStatus!==status){
        const keep=actions.contains(item.ownerDocument.activeElement);
        actions.innerHTML=linkActions(status);
        if(keep)actions.querySelector('[data-find-venue]').focus({preventScroll:true});
      }
    }
    node.outerHTML=html;
  }
}
export async function refreshVenueLinks(root,ui,editor) {
  if (editor && root.querySelector('[data-venue-probe]')) {
    clearTimeout(timers.get(editor));
    timers.set(editor,setTimeout(()=>{if(editor.isConnected)void probeNames(editor,ui);},160));
  } else if (!editor) await probeNames(root,ui);
  const nodes=root.querySelectorAll('[data-resolve-venue]');
  if (!nodes.length || !ui.bridge?.catalog?.resolve) return;
  const dir=directory(ui),jobs=new Map();
  await Promise.all([...nodes].map(async node=>{
    const id=node.dataset.resolveVenue;
    try {
      if (!jobs.has(id)) jobs.set(id,dir.catalog.resolve(id));
      const row=await jobs.get(id);
      if (!root.contains(node) || !dir.visible(row)) return;
      node.outerHTML=linkLabel(node.firstElementChild.textContent,surfaceNameOf(row),'linked');
    } catch { /* The existing association stays unavailable until the pack returns. */ }
  }));
}

function regionChoices(dir,query) {
  const {data,catalog}=dir;
  const rows=data.boardFolderRegions ? Object.values(data.boardFolderRegions) :
    unique([...Object.values(data.adminNodes || {}),...Object.values(data.canonicalPlaceContexts?.adminNodes || {}),...(catalog?.administrativeNodes?.() || [])]);
  const parts=query.split(/\s*(?:›|>|\/|／|、)\s*/u).map(key).filter(Boolean);
  const last=parts.at(-1);
  const choices=[];
  for (const source of rows) {
    const row=dir.current(source.id) || source;
    if (!dir.visible(row) || row.kind==='country' && !data.boardFolderRegions) continue;
    const tokens=[surfaceNameOf(row),...registeredActivationNames(row)].map(key);
    if (last && !tokens.some(t=>t.includes(last))) continue;
    if (parts.length>1 && !parts.slice(0,-1).every(p=>dir.path(row,true).some(n=>key(surfaceNameOf(n)).includes(p)))) continue;
    choices.push({row,exact:tokens.includes(last)});
  }
  return choices.sort((a,b)=>Number(b.exact)-Number(a.exact)).map(x=>x.row);
}
function openSearch(host,dir,rule,name,owner,choose,trigger) {
  const area=name==='', label=area?'地区':'地点';
  const {catalog,data,visibility}=dir;
  const scope='material-venue-picker';
  host.closest('form')?.querySelector('[data-close-search]')?.click();
  const panel=host.ownerDocument.createElement('dialog');
  panel.dataset.venueSearch='';
  panel.className='lj-me-choice-sheet';
  const title=(area?'选择地区':name?'关联地点':'选择地点');
  const intent=name || rule.area.join(' › ');
  panel.setAttribute('aria-label',title);
  panel.innerHTML='<header><strong>'+title+'</strong>'+(intent?'<small>'+esc(intent)+'</small>':'')+
    '<button type="button" data-close-search>收起 ×</button></header><input type="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="搜索'+label+'名称" aria-label="搜索'+label+'名称">'+
    '<div data-venue-results aria-live="polite"></div>'+
    (name && linkedVenueId(rule,name)!==''?'<footer><button type="button" data-text-only>仅用文字</button><small>'+esc(name)+'</small></footer>':'');
  host.append(panel);
  const input=panel.querySelector('input'), results=panel.querySelector('[data-venue-results]');
  input.value=(area?rule.area.at(-1):name) || '';
  let timer,ticket=0,busy=false;
  function stop() {
    ticket++;
    clearTimeout(timer);
    if (busy) void catalog.cancelSearch?.(scope);
    busy=false;
  }
  function close() {
    if(!panel.isConnected)return;
    stop();
    panel.close();panel.remove();
    if(trigger.isConnected)trigger.focus({preventScroll:true});
  }
  panel.addEventListener('cancel',event=>{event.preventDefault();close();});
  panel.querySelector('[data-close-search]').onclick=close;
  const textOnly=panel.querySelector('[data-text-only]');
  if(textOnly)textOnly.onclick=()=>{close();choose(name,undefined);};
  function search() {
    stop();
    const query=input.value.trim(),version=ticket;
    const valid=()=>ticket===version && panel.isConnected;
    const choices=[],seen=new Set();
    let count=12;
    const exact=area?null:lookupVenue(data,{area:rule.area,areaId:rule.areaId},query,owner);
    const areaId=rule.areaId || (rule.area.length && lookupVenue(data,rule,'',owner).id);
    function append(rows,more) {
      if (!valid()) return;
      for (const row of rows) {
        if (!dir.visible(row) || seen.has(row.id)) continue;
        if (!area && (!isSpatialPlace(row,data.canonicalPlaceContexts?.adminNodes) || data.boardFolderRegions?.[row.id])) continue;
        const path=dir.path(row,area);
        if (!area && areaId && !venueLine(data,row).some(p=>p.id===areaId)) continue;
        if (!withinOwner(data,row,owner)) continue;
        seen.add(row.id);
        choices.push({row,path:path.map(surfaceNameOf)});
      }
      function show() {
        const output=choices.slice(0,count).map(({row,path},i)=>{
          const meta=[area?'':row.displayType || row.type, (area?path.slice(0,-1):path).join(' › ')].filter(Boolean).join(' · ');
          return '<button type="button" data-venue-choice="'+i+'"><span>'+esc(surfaceNameOf(row))+'</span><small>'+esc(meta)+'</small></button>';
        });
        if (count<choices.length || more) output.push('<button type="button" data-more-venues>显示更多</button>');
        results.innerHTML=output.join('') || '没有匹配的'+label;
        results.onclick=event=>{
          const target=event.target.closest('button');
          if (!target) return;
          if (target.hasAttribute('data-more-venues')) {
            const local=count<choices.length;
            count+=12;
            if (local) show();
            else {target.disabled=true;void more();}
            return;
          }
          const {row,path}=choices[Number(target.dataset.venueChoice)];
          close();
          choose(name,row,area?path:null);
        };
      }
      show();
      if(count===12)results.scrollTop=0;
    }
    if (area) return append(regionChoices(dir,query));
    if (!query) {results.textContent='输入要查找的地点名。';return;}
    const initial=unique([exact.row,...(exact.candidates || [])]);
    if (!catalog?.startTextSearch) {
      const matches=Object.values(data.canonicalPlaceContexts?.rows || {}).filter(r=>[surfaceNameOf(r),...registeredActivationNames(r)].some(n=>key(n).includes(key(query))));
      return append([...initial,...matches]);
    }
    if (initial.length) append(initial);
    else results.textContent='正在查找地点…';
    const failed=()=>{if(valid() && !choices.length)results.textContent='地点查询暂不可用';};
    function receive(result,page=0) {
      const more=page+1<result.pages && catalog.textSearchPage ? async()=>{
        try {receive(await catalog.textSearchPage(result.queryId,{page:page+1,pageSize:result.pageSize}),page+1);}
        catch {failed();}
      }:null;
      append((result.items || []).map(item=>item.entity || item),more);
    }
    timer=setTimeout(async()=>{
      if (!valid()) return;
      busy=true;
      try {
        await catalog.startTextSearch(query,{requestScope:scope,regionCode:'00',placePicker:true,pageSize:36,
          regionFilter:visibility.regionFilter,onUpdate({type,result}) {
            if (type==='complete') receive(result);
            if (type==='error') failed();
          }});
      } catch {failed();}
    },160);
  }
  input.oninput=event=>{event.stopPropagation();search();};
  input.onchange=event=>event.stopPropagation();
  input.onkeydown=event=>{
    if (event.isComposing) return;
    if (event.key==='Enter') event.preventDefault();
    if (event.key==='Escape') {event.preventDefault();event.stopPropagation();close();}
  };
  presentChoiceSheet(panel);
  input.focus();
  input.select();
  search();
  return close;
}

export function venuePicker(host,ui,{root,tools,environment,free,choose,regionId}) {
  const dir=directory(ui);
  let close,currentNames=[];
  function select(name,selection,path){
    const target=name ?? selection?.name ?? selection?.label;
    choose(name,selection,path);
    const i=currentNames.indexOf(target);
    const item=host.querySelector('[data-venue-index="'+i+'"]');
    if(!item)return;
    item.querySelector('[data-find-venue]').focus({preventScroll:true});
    bringIntoEditor(item);showChange(item);
  }
  return rule=>{
    close?.();
    const owner=host.closest('form')?.elements.regionId?.value || regionId;
    const entries=[...new Set([...rule.anchors.filter(n=>!rule.areaNames?.includes(n)),...rule.names])];
    currentNames=entries;
    if (rule.area.length) entries.unshift('');
    const buttons=entries.map((name,i)=>{
      const {html,status}=describe(dir,rule,name,owner);
      const shared=name && rule.names.includes(name) && rule.anchors.includes(name);
      const label=free?'':!name?'地区':shared?'两栏同名':rule.names.includes(name)?'当地识别名':environment?'地点':'场馆';
      return '<div class="lj-venue-item" data-venue-index="'+i+'">'+(label?'<span class="lj-venue-from">'+label+'</span>':'')+html+
        '<span class="lj-venue-actions">'+linkActions(status)+'</span></div>';
    });
    tools.innerHTML=(free || rule.area.length?'':'<button type="button" data-find-area>选择地区</button>')+
      '<button type="button" data-add-venue-place>＋ 选'+(environment?'地点':'场馆')+'</button>';
    host.innerHTML=buttons.join('');
    refreshVenueLinks(host,ui,root);
    tools.onclick=host.onclick=event=>{
      const button=event.target.closest('button');
      if (!button || button.closest('[data-venue-search]')) return;
      close?.();
      const item=button.closest('[data-venue-index]');
      const name=item?entries[Number(item.dataset.venueIndex)]:button.hasAttribute('data-find-area')?'':undefined;
      if (button.hasAttribute('data-unlink-venue')) select(name,undefined);
      else if (button.hasAttribute('data-auto-venue')) select(name,null);
      else close=openSearch(item || host,candidateDirectories.get(item) || dir,rule,name,owner,select,button);
    };
  };
}
