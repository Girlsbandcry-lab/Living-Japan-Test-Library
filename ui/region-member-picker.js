import {esc} from './dom.js';
import {regionMember,regionMembers,rememberRegionMember,regionMemberIncludesChildren} from '../src/region-groups.js';
import {registeredAliasesOf,surfaceNameOf} from '../src/place-surface-names.js';
import {playerAdultVisibility} from '../src/player-adult-visibility.js';
import {normalizeSearchText as key,tokenizeSearchQuery} from '../src/search-text.js';
import {effectiveFavoritePlaceIds} from '../src/place-favorites.js';
import {matchesMemberName} from '../src/region-browse-order.js';
import {readRegionBranch,treeDisclosure} from './region-tree.js';
import {boardContainerLevel} from '../src/board-region-containers.js';

const parts=value=>String(value || '').split(/\s*[›>／/]\s*/u).filter(Boolean);
const name=row=>surfaceNameOf(row) || row.id;
const navigation=row=>row.isNavigation || row.browseOnly || row.kind==='navigation-region' || row.kind==='browse-unassigned';
const labelPath=rows=>rows.map(name).join(' › ');

export function regionMemberDirectory(ui) {
  const data=ui.engine.data, catalog=ui.bridge?.catalog,visibility=playerAdultVisibility(ui);
  const byId=new Map();
  const accepts=row=>row?.id && !catalog?.isPlaceHidden?.(row.id) && visibility.acceptsPlace(row);
  const nodes=new Map([...Object.values(data.adminNodes || {}),...Object.values(data.canonicalPlaceContexts?.adminNodes || {})]
    .map(node=>[node.id,node]));
  let country;
  for(const entry of regionMembers(data)){
    const source=nodes.get(entry.id) || data.canonicalPlaceContexts?.rows?.[entry.id] || entry;
    if (!accepts(source) || navigation(source)) continue;
    const row={...entry,path:parts(entry.path),searchAliases:registeredAliasesOf(source)};
    byId.set(entry.id,row);
    if(source.kind==='country' && !source.parentId && !boardContainerLevel(source.typeId) &&
       !data.materialLibrary?.isolatedBoard && !data.isolatedBoardRuntime)country=row;
  }
  return {byId,accepts,visibility,country};
}

// Keep the displayed ancestry tied to the live directory. A saved membership is still just one ID.
export function paintMemberPaths(host,ui,findPath) {
  const catalog=ui.bridge?.catalog;
  if(!catalog?.navigationPath)return;
  for(const target of host.querySelectorAll('[data-region-trail]')){
    const id=target.dataset.regionTrail;
    const resolved=findPath ? findPath(id) : catalog.navigationPath(id,{directory:true});
    Promise.resolve(resolved).then(path=>{
      if(!path.length || !host.contains(target))return;
      const full=labelPath(path);
      target.textContent=full;
      const button=target.closest('[data-region-remove],[data-rg="member"]');
      if(button){
        button.title=full;
        if(button.hasAttribute('data-region-remove'))button.setAttribute('aria-label','移除'+full);
      }else target.title=full;
    }).catch(()=>{}); // unloaded members retain the saved path
  }
}

export function memberList(data,ids) {
  const badges=ids.map(id=>{
    const row=regionMember(data,id), label=row.path || row.name || '未找到地区';
    return '<span class="lj-region-member'+(row.available?'':' is-missing')+'" '+
      (row.available?'data-region-trail="'+esc(id)+'"':'')+' title="'+esc(label)+'">'+
      esc(label)+(row.available?'':' · 未载入')+'</span>';
  }).join('');
  return '<span class="lj-region-members">'+badges+'</span>';
}

export function mountRegionMemberPicker(host,ui,{ids=[],onChange,disabled=false,excludeIds=[],open=false,workspace=false}={}) {
  const data=ui.engine.data,catalog=ui.bridge?.catalog,dir=regionMemberDirectory(ui);
  const excluded=new Set(excludeIds), scope='region-picker-'+crypto.randomUUID();
  const state=ui.bridge?.store?.read?.() || {};
  const order={regionOrder:state.livingJapanUIPreferences?.regionOrder || 'heat',
    favoriteIds:effectiveFavoritePlaceIds(state.livingJapanSettings,data),regionFilter:dir.visibility.regionFilter};
  const top=catalog?.navigationRoot || '',expanded=new Set(),levels=new Map(),trails=new Map();
  const selection=new Set(ids), rows=new Map(dir.byId);
  let version=0,timer,pending=false,only=false,nextPage,filtered=[],queryPath=[],firstOpen=true;
  host.classList.add('lj-region-picker');
  const controls='<div class="lj-region-query"><span class="lj-rg-search"><input type="search" aria-label="搜索地区或地点" placeholder="搜索地区或地点名称" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">'+
    '<button type="button" data-region-clear hidden class="lj-search-clear-btn lj-nav-back-accent" aria-label="清空搜索" title="清空搜索">×</button></span>'+
    '<button class="lj-button" type="button" data-region-only aria-pressed="false">只看已选</button>'+
    '<button class="lj-button" type="button" data-region-expand aria-expanded="false"'+(workspace?' hidden':'')+'>选地区</button></div>';
  const pickedList='<div data-region-picked></div>',directory='<div data-region-options hidden></div>';
  host.innerHTML=workspace?controls+directory+'<aside class="lj-rg-selected"><h4>已选成员 <span data-rg-count></span></h4>'+pickedList+'</aside>':controls+pickedList+directory;
  const get=selector=>host.querySelector(selector);
  const query=get('input'), expand=get('[data-region-expand]'), picked=get('[data-region-picked]'), results=get('[data-region-options]'), filter=get('[data-region-only]');
  const clear=get('[data-region-clear]');
  const valid=ticket=>ticket===version && host.isConnected;
  const rowFor=id=>rows.get(id) || regionMember(data,id);
  function trailFor(row) {
    if(trails.has(row.id))return trails.get(row.id);
    if(!catalog?.navigationPath || row.available===false){
      const path=[row],seen=new Set([row.id]);
      let parent=row.parentId || row.adminNodeId;
      while(dir.byId.has(parent) && !seen.has(parent)){
        const upper=dir.byId.get(parent);
        path.unshift(upper);seen.add(parent);parent=upper.parentId;
      }
      return path;
    }
    const p=catalog.navigationPath(row.id,{directory:true}).then(path=>path.length?path:[row],()=>[row]);
    trails.set(row.id,p);
    return p;
  }
  function stop() {
    version++;clearTimeout(timer);
    if(pending)void catalog?.cancelSearch?.(scope);
    pending=false;
  }
  function show(value) {
    results.hidden=!value;
    expand.setAttribute('aria-expanded',String(value));
    expand.textContent=value?'收起':'选地区';
    if(!value)stop();
  }
  function badges() {
    filter.disabled=disabled || !selection.size && !only;
    filter.textContent='只看已选'+(selection.size?'·'+selection.size:'');
    filter.setAttribute('aria-pressed',String(only));
    picked.hidden=!workspace && (!selection.size || only && !results.hidden);
    if(workspace) get('[data-rg-count]').textContent=selection.size ? selection.size+' 处' : '至少选一处';
    picked.innerHTML=[...selection].map(id=>{
      const row=rowFor(id),path=catalog?.navigationPath ? trails.get(id):trailFor(row);
      const full=Array.isArray(path)?labelPath(path):Array.isArray(row.path)?row.path.join(' › '):row.path || name(row);
      const trail='<span '+(row.available===false?'':'data-region-trail="'+esc(id)+'"')+'>'+esc(full)+(row.available===false?' · 未载入':'')+'</span>';
      const remove='<button type="button" data-region-remove="'+esc(id)+'" title="移除'+esc(full)+'" aria-label="移除'+esc(full)+'"'+(disabled?' disabled':'')+'>';
      return workspace ? '<div class="lj-rg-selected-row">'+trail+remove+'×</button></div>' : remove+trail+'<span aria-hidden="true">×</span></button>';
    }).join('') || (workspace?'<p class="lj-empty">勾选地区或地点，加入这个组合。</p>':'');
    paintMemberPaths(picked,ui,id=>trailFor(rowFor(id)));
    for(const button of results.querySelectorAll('[data-region-choice]')){
      const selected=selection.has(button.dataset.regionChoice);
      button.setAttribute('aria-pressed',String(selected));
      button.closest('.lj-row').classList.toggle('selected',selected);
    }
  }
  function rowHTML(row,depth,branch,opened,canChoose=true) {
    const id=esc(row.id),selected=canChoose && selection.has(row.id),label=esc(name(row));
    const attr='data-region-branch="'+id+'"';
    const arrow=treeDisclosure(row,branch,opened,attr);
    const button=canChoose ? '<button type="button" class="lj-namebutton" data-region-choice="'+id+'" aria-pressed="'+selected+'"><span class="lj-name">'+label+'</span></button>'
      : branch?'<button type="button" class="lj-namebutton" '+attr+' aria-expanded="'+opened+'">'+label+'</button>':'<span class="lj-namebutton">'+label+'</span>';
    const count=branch && row.childCount>0?'<small class="lj-tree-count">'+row.childCount+'</small>':'';
    const sort=canChoose && row.available===false?'未载入':canChoose && !regionMemberIncludesChildren(data,row)?'仅本处':'';
    return '<div class="lj-row'+(selected?' selected':'')+'" style="--depth:'+depth+'">'+arrow+button+
      (sort?'<small class="lj-region-kind">'+sort+'</small>':'')+count+'</div>';
  }

  // In the full tree only requested branches are fetched. Search and selected views retain their ancestors.
  function drawTree() {
    function branch(parent,trail) {
      const page=levels.get(parent);
      if(!page)return '<div class="lj-region-message">正在读取…</div>';
      // LJ-R81-COUNTRY: the navigation regions are siblings in the index, but inside the national scope.
      const country=parent===top && catalog?.browsePage && dir.country;
      let html='',inside='';
      for(const row of page.items){
        if(trail.includes(row.id))continue;
        const nested=country && (row.kind==='navigation-region' || row.kind==='prefecture' || row.parentId===country.id);
        const children=Boolean(row.hasChildren || row.childCount),opened=children && expanded.has(row.id);
        let item=rowHTML(row,trail.length,children,opened,!navigation(row) && !excluded.has(row.id));
        if(opened)item+=branch(row.id,[...trail,row.id]);
        if(nested)inside+=item;else html+=item;
      }
      if(country)html='<div class="lj-region-country" role="group" aria-label="'+esc(name(country))+'">'+
        rowHTML(country,0,false,false,!excluded.has(country.id))+inside+'</div>'+html;
      if(page.hasMore)html+='<button type="button" class="lj-button" data-region-more="'+esc(parent)+'">更多 ›</button>';
      return html || '<div class="lj-region-message">暂无可选项</div>';
    }
    results.innerHTML=branch(top,[]);
  }
  async function loadLevel(id,ticket,more=false) {
    const previous=more?levels.get(id):null;
    const trail=id===top?[]:await trailFor(rowFor(id));
    const parentPath=trail.map(row=>row.id);
    if(!valid(ticket))return;
    let page;
    if(catalog?.browsePage)page=await readRegionBranch(catalog,id,parentPath,{...order,offset:previous?.offset || 0});
    else {
      const local=[...dir.byId.values()];
      page={items:local.filter(r=>(r.parentId || top)===id).map(r=>({...r,hasChildren:local.some(v=>v.parentId===r.id)}))};
    }
    if(!valid(ticket))return;
    const items=page.items.filter(row=>dir.accepts(row) && !(catalog?.browsePage && row.id===dir.country?.id));
    for(const row of items){
      rows.set(row.id,row);
      trails.set(row.id,[...trail,row]);
    }
    levels.set(id,{items:[...(previous?.items || []),...items],hasMore:page.hasMore,offset:(page.offset || 0)+page.items.length});
  }
  async function startTree(ticket) {
    if(!levels.has(top))await loadLevel(top,ticket);
    if(!valid(ticket))return;
    drawTree();
    if(!firstOpen)return;
    firstOpen=false;
    const active=ui.state?.browser;
    const focus=selection.values().next().value || active?.selectedId || active?.current;
    const current=focus && focus!==top ? await trailFor(rowFor(focus)) : [];
    const depth=ui.layout==='desktop'?4:3;
    let parent=top;
    for(let i=0;i<depth-1 && valid(ticket);i++){
      const page=levels.get(parent),onlyChild=page?.items.length===1 && !page.hasMore;
      const child=page?.items.find(row=>row.id===current[i]?.id) || (onlyChild?page.items[0]:null);
      if(!child || !(child.hasChildren || child.childCount) || child.id===parent)break;
      parent=child.id;
      if(!levels.has(parent))await loadLevel(parent,ticket);
      if(!valid(ticket))return;
      expanded.add(parent);drawTree();
    }
  }
  let drawing=0,treeTop=0,shown=48;
  function drawMatches(ticket) {
    const serial=++drawing,owners=only?[...selection].map(rowFor):filtered.slice(0,shown);
    function paint(paths) {
      if(!valid(ticket) || serial!==drawing)return;
      const matches=new Set(),exact=new Map(),others=new Map();
      const needle=key(parts(query.value.trim()).at(-1) || '');
      for(const path of paths){
        const row=path.at(-1);
        if(!row || !queryPath.every(term=>path.slice(0,-1).some(p=>matchesMemberName(p,term))))continue;
        matches.add(row.id);
        let level=needle && key(name(row))===needle ? exact : others;
        for(const node of path){
          if(!level.has(node.id))level.set(node.id,{node,children:new Map()});
          level=level.get(node.id).children;
        }
      }
      function build(level,depth){
        let html='';
        for(const {node,children} of level.values()){
          let next=children;
          if(matches.has(node.id))html+=rowHTML(node,depth,false,false);
          else {
            const trail=[node];
            while(next.size===1){
              const child=next.values().next().value;
              if(matches.has(child.node.id))break;
              trail.push(child.node);
              next=child.children;
            }
            html+='<div class="lj-region-parent" style="--depth:'+depth+'">'+esc(labelPath(trail))+'</div>';
          }
          if(next.size)html+=build(next,depth+1);
        }
        return html;
      }
      const content=build(exact,0)+build(others,0)+(!only && (shown<filtered.length || nextPage)?'<button type="button" class="lj-button" data-region-more>更多 ›</button>':'');
      results.innerHTML=content || '<div class="lj-region-message">'+(pending?'正在查找…':only?'尚未选择':'没有匹配的地区或地点')+'</div>';
    }
    const paths=owners.map(trailFor);
    if(paths.some(p=>p.then))Promise.all(paths).then(paint);
    else paint(paths);
  }
  const failed=ticket=>{
    if(!valid(ticket))return;
    pending=false;
    results.insertAdjacentHTML('beforeend','<div role="alert" class="lj-region-message">目录暂时无法读取</div>');
  };
  function search() {
    clear.hidden=!query.value;
    stop();show(true);
    const ticket=version;
    const terms=parts(query.value.trim()),term=terms.pop() || '',needle=key(term),tokens=tokenizeSearchQuery(term);
    queryPath=terms.map(tokenizeSearchQuery);nextPage=null;shown=48;results.scrollTop=0;
    if(only){drawMatches(ticket);return;}
    if(!needle){
      startTree(ticket).then(()=>{if(valid(ticket))results.scrollTop=treeTop;},()=>failed(ticket));
      return;
    }
    const seen=new Set();
    filtered=[];
    function include(row) {
      if(!dir.accepts(row) || navigation(row) || excluded.has(row.id) || seen.has(row.id) ||
         !matchesMemberName(row,tokens))return;
      seen.add(row.id);rows.set(row.id,row);filtered.push(row);
    }
    for(const row of dir.byId.values())include(row);
    filtered.sort((a,b)=>Number(key(name(b))===needle)-Number(key(name(a))===needle));
    pending=Boolean(catalog?.startTextSearch);
    results.innerHTML='';
    drawMatches(ticket);
    if(!pending)return;
    function receive(page,index=0) {
      if(!valid(ticket))return;
      pending=false;
      for(const item of page.items || [])include(item.entity || item);
      nextPage=index+1<page.pages && catalog.textSearchPage ? async()=>{
        receive(await catalog.textSearchPage(page.queryId,{page:index+1,pageSize:page.pageSize}),index+1);
      }:null;
      drawMatches(ticket);
    }
    timer=setTimeout(async()=>{
      if(!valid(ticket))return;
      try{
        await catalog.startTextSearch(term,{requestScope:scope,regionCode:'00',placePicker:true,
          pageSize:48,regionFilter:{...dir.visibility.regionFilter,memberName:tokens},onUpdate({type,result}) {
            if(type==='first' && valid(ticket)){
              const previous=filtered.length;
              for(const item of result.items || [])include(item.entity || item);
              if(previous!==filtered.length)drawMatches(ticket);
            }
            if(type==='complete')receive(result);
            if(type==='error')failed(ticket);
          }});
      }catch{failed(ticket);}
    },170);
  }
  function changed(){
    const offset=results.scrollTop,anchor=results.getBoundingClientRect().top;
    if(only && !selection.size){only=false;search();}
    else if(only)drawMatches(version);
    badges();onChange?.([...selection]);
    if(offset && !only)results.scrollTop=offset+results.getBoundingClientRect().top-anchor;
  }
  picked.onclick=event=>{
    const button=event.target.closest('[data-region-remove]');
    if(!disabled && button && selection.delete(button.dataset.regionRemove))changed();
  };
  results.onclick=async event=>{
    const button=event.target.closest('button');
    if(disabled || !button || button.disabled)return;
    const ticket=version;
    if(button.hasAttribute('data-region-more') || button.hasAttribute('data-region-branch')){
      button.disabled=true;
      try {
        if(button.hasAttribute('data-region-more')){
          if(query.value.trim()){
            const loaded=shown<filtered.length;
            shown+=48;
            if(!loaded && nextPage)await nextPage();
            else drawMatches(ticket);
            return;
          }
          await loadLevel(button.dataset.regionMore,ticket,true);
        }else{
          const parent=button.dataset.regionBranch;
          if(!expanded.delete(parent)){
            if(!levels.has(parent))await loadLevel(parent,ticket);
            if(valid(ticket))expanded.add(parent);
          }
        }
        if(valid(ticket)){
          const y=results.scrollTop;
          drawTree();results.scrollTop=y;
        }
      }catch{failed(ticket);}
      finally{button.disabled=false;}
      return;
    }
    const id=button.dataset.regionChoice;
    if(!id)return;
    if(!selection.delete(id)){
      const row=rowFor(id);
      if(!dir.byId.has(id)){
        button.disabled=true;
        try {
          const source=catalog?.resolve ? await catalog.resolve(id) : row;
          if(disabled || !valid(ticket))return;
          if(!source)throw Error();
          rememberRegionMember(data,source);
        }catch{button.textContent='此地点暂不可用';return;}
        finally{button.disabled=false;}
      }
      selection.add(id);
    }
    changed();
  };
  results.onscroll=()=>{if(!query.value && !only && !results.hidden)treeTop=results.scrollTop;};
  clear.onclick=()=>{query.value='';search();query.focus();};
  query.oninput=event=>{event.stopPropagation();if(only){only=false;badges();}search();};
  query.onchange=event=>event.stopPropagation();
  query.onfocus=()=>{if(results.hidden)search();};
  query.onkeydown=event=>{
    if(event.isComposing)return;
    if(event.key==='Enter'){
      event.preventDefault();
      const choices=results.querySelectorAll('[data-region-choice]');
      if(!pending && query.value.trim() && choices.length===1)choices[0].click();
    }
    if(event.key==='Escape' && !results.hidden && (!workspace || query.value || only)){
      event.preventDefault();event.stopPropagation();
      if(workspace){only=false;query.value='';search();}else show(false);
      badges();
    }
  };
  expand.onclick=()=>{if(results.hidden){search();query.focus();}else show(false);badges();};
  filter.onclick=()=>{only=!only;query.value='';search();badges();};
  function setDisabled(value){
    disabled=value;
    query.disabled=expand.disabled=clear.disabled=value;
    if(value)show(false);
    badges();
  }
  setDisabled(disabled);
  if(open && !disabled)search();
  return {getIds:()=>[...selection],setIds(ids){selection.clear();for(const id of ids)selection.add(id);badges();},
    setDisabled,destroy(){stop();host.replaceChildren();}};
}
