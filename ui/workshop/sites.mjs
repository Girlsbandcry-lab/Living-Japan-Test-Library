import {boardDetails} from '../../src/board-presentation.js';
// HD-STUDIO-SITES · 本体地区页只负责浏览，确认后才填回所属位置或附近地标。
import {icon} from './map.mjs';
import {pathOf} from './ledger.mjs';
import {workReferenceIds} from '../../src/work-reserve-anchors.js';
import {isOfficialPlaceNumber} from '../../src/place-numbers.js';
const esc=x=>String(x??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const idOf=x=>typeof x==='string'?x:x?.id;
export function sitesOf(p){
  return [{parent:p.parent||'',anchor:p.anchor||''},...(p.otherSites||[])];
}
function districtFor(env,place){
  if(!place)return '';
  const chain=[place.id,place.adminNodeId,...(place.adminPath||[]).map(idOf).reverse()];
  return chain.find(k=>env.districtById.has(k))||env.districtOfPlace.get(place.id)||'';
}
export function areaId(env,id){
  return districtFor(env,env.basePlace(id));
}
export function areasOf(env,p){
  if(p.boardName)return [];
  const ids=[...sitesOf(p).flatMap(s=>[s.parent,s.anchor]),...env.current(p).flatMap(r=>[r.id,r.parentId]),...p.jobs.map(r=>r.parentId)];
  return [...new Set(ids.map(id=>areaId(env,id)).filter(Boolean))];
}
// 省市上级只取启用资料里的直属行政名录，不因此下载或启用辖下各区的地点表。
export function selectedAdminChildren(env,p){
  if(p.mapId!=='japan'||p.amends||!env.geo?.adminNodes?.length)return [];
  const selected=new Set(sitesOf(p).map(s=>s.parent||s.anchor).filter(Boolean));
  return env.geo.adminNodes.filter(row=>selected.has(row.parentId||env.parentOf?.(row)))
    .map(row=>env.basePlace(row.id)||row);
}
const surveyed=new WeakMap();
export async function loadArea(env,id,options){
  if(!id)return [];
  if(options?.includeReserve&&surveyed.get(env)?.has(id))return surveyed.get(env).get(id);
  const rows=await env.geo.loadDistrict(id,options);
  for(const row of rows){
    env.refs.set(row.id,row);
    env.districtOfPlace.set(row.id,id);
  }
  if(options?.includeReserve){
    if(!surveyed.has(env))surveyed.set(env,new Map());
    surveyed.get(env).set(id,rows);
  }
  return rows;
}
export async function requirePlaces(env,ids){
  for(const id of new Set(ids)){
    if(!isOfficialPlaceNumber(id)||env.geo.has(id)&&env.basePlace(id))continue;
    const found=await env.geo.locate(id);
    if(!found)throw env.geo.missing(id);
    await loadArea(env,found.area);
    env.refs.set(id,found.row);
    env.districtOfPlace.set(id,found.area);
  }
}
export async function prepareSites(env,p){
  if(p.boardName)return;
  const ids=new Set([...(p.areaIds||[]),...areasOf(env,p)]);
  // 旧工程只开放过葛饰区，旧工程首次读取仍沿用原有位置。
  if(!p.areaIds&&p.anchor==='09PBM')ids.add('09MEP');
  for(const id of ids)if(!env.districtById.has(id))throw env.geo.missing(id);
  await Promise.all([...ids].map(id=>loadArea(env,id)));
  await requireProjectPlaces(env,p);
}
export async function requireProjectPlaces(env,p){
  await requirePlaces(env,[...sitesOf(p).flatMap(s=>[s.parent,s.anchor]),...workReferenceIds(env.current(p)),...p.jobs.map(j=>j.parentId)]);
}
export function directoryRows(env,p){
  if(p.boardName){
    if(!p.existingBoard||env.geo?.loadDistrict)return [];
    const base=env.editorSource?.()?.base;
    if(base&&base.id!==p.mapId)return [];
    return (env.geo?.rows||[]).filter(row=>row.name&&env.basePlace(row.id));
  }
  const ids=areasOf(env,p);
  const rows=ids.map(id=>env.basePlace(id)).filter(Boolean);
  // 全区调入后沿用资料表顺序，不把先前单独选过的店排到前面。
  const pending=new Set();
  for(const id of ids){
    const items=surveyed.get(env)?.get(id);
    if(items)for(const row of items)rows.push(row);
    else pending.add(id);
  }
  if(pending.size)for(const row of env.geo.rows)if(pending.has(env.districtOfPlace.get(row.id)))rows.push(row);
  return rows;
}
export function sampleSites(){
  return [{parent:'09MEP',anchor:'09PBM'}];
}
function locationLabel(place){
  return !place?'所属地区或地点':place.isAdministrative||place.type==='行政区'||place.kind==='life_area'?'所属地区':'所属地点';
}
function nearDistrict(env,local,id){
  const seen=new Set();
  let at=id;
  while(at&&local.has(at)&&!seen.has(at)){
    seen.add(at);
    at=local.get(at).parentId;
  }
  return areaId(env,at)||at||id;
}
export function siteFields(env,sites,project=null){
  const local=new Map(project?env.current(project).map(r=>[r.id,r]):[]);
  const field=(s,i,key)=>{
    const id=s[key],place=local.get(id)||env.basePlace(id);
    const title=key==='parent'?locationLabel(place):'附近地标';
    const desc=id?(project?pathOf(env,project,id):env.geoPath(id)).join(' / '):'';
    const text=id?place?.name||'需启用地区资料':key==='parent'?'选择地区或地点':'添加地标';
    return `<div class="siteField"><button type="button" data-site-field="${key}" data-site-index="${i}" class="locationButton ${id?'filled':''}" title="${esc(desc)}">
      <span>${title}${key==='anchor'?'<small>仅供参考</small>':''}</span><b>${esc(text)}</b>${icon('next',15)}
      ${desc?'<small>'+esc(desc)+'</small>':''}</button>${id?'<button type="button" class="bare" data-remove-field="'+key+'" data-site-index="'+i+'" aria-label="清除'+esc(text)+'">'+icon('close',16)+'</button>':''}</div>`;
  };
  return sites.map((s,i)=>`<section class="siteRow">
    <div class="labelLine"><span>${i?'位置 '+(i+1):'默认位置'}</span>${i?'<button type="button" class="bare" data-remove-site="'+i+'">移除此处</button>':''}</div>
    ${field(s,i,'parent')}${field(s,i,'anchor')}</section>`).join('')+
    '<button class="bare moreSites" type="button" data-add-site>'+icon('plus',16)+' 再选一处</button>';
}
function boardPicker({boards,current,selected,sample}){
  const names=new Map();
  for(const {id,name,period} of boards){
    if(!names.has(period))names.set(period,[]);
    const label=boardDetails({id,name}).name+(id===current?' · 本体当前':'');
    names.get(period).push('<option value="'+esc(id)+'"'+(selected===id?' selected':'')+'>'+esc(label)+'</option>');
  }
  return '<label class="boardChoice"><span>板块</span><select id="boardPicker"'+(sample?' disabled':'')+'>'+
    [...names].map(([group,items])=>'<optgroup label="'+esc(group)+'">'+items.join('')+'</optgroup>').join('')+'</select></label>';
}
export function sitePanel(env,sites,editing=false,project=null,choice){
  const japan=!choice||choice.selected==='japan';
  const packs=japan&&choice?env.geo.regionNames:[];
  const missing=japan&&choice&&(!packs.length||choice.sample&&!env.geo.activePackIds.includes('metro'));
  const state=choice?.regionState;
  const tools=choice?(japan&&!missing?'<button type="button" class="bare" data-do="downloads">管理地区资料包 '+icon('next',15)+'</button>':''):'<span>'+boardDetails({id:'japan'}).name+'</span>';
  const waiting=!japan?'':state?.downloading?'资料下载中，完成后请确认启用状态。':state?.pending?.length?'已下载 '+state.pending.length+' 项，请在资料包中应用。':'';
  const note=missing?(choice.sample?'联合学院示例需要先启用首都圈。':'请先下载并启用所需地区。')
    :japan?'已启用　'+packs.join('、'):'在这张底图上添加地点，打包时只带走本工程的地点。';
  return `<section class="sitePanel"><div class="siteHeading"><h2>${icon('pin',20)} ${project?.amends?'统筹参考位置':'在哪里建'}</h2>${tools}</div>
    ${choice?boardPicker(choice)+'<p class="regionSummary'+(missing?' needsPacks':'')+'" role="status">'+esc(note)+(waiting?'<br>'+esc(waiting):'')+'</p>':''}
    ${japan&&!missing?`<div class="siteList">${siteFields(env,sites,project)}</div>
    <p class="meta">${project?.amends?'仅供统筹参考，不改变原有地点归属。':editing?'改默认位置只影响下次新建，已建和拟建的地点留在原处。':choice?.sample?'使用示例须选默认所属地区或地点。附近地标可留空。':'可以稍后再选。进工程后，在「工程设置」里修改。'}</p>`:
      !japan?'<div class="boardStart"><b>从板块顶层开始</b><p>进入后点「＋新增」建第一处地点，再在它下面添下辖。</p><p>历法可以在「工程设置」中修改。</p></div>':''}
  </section>`;
}
export function blankPanel(boardName='',parents='',amendment=false,existing=false,introduction=''){
  const form=parents?'projectSettings':'create';
  return `<section class="sitePanel blankPanel">
    <div class="siteHeading"><h2>${icon('layers',20)} ${existing?'已有板块':'独立板块'}</h2></div>
    ${amendment||existing?'<div class="labelLine"><span>' +(existing?'所属板块':'原作板块')+'<small>'+esc(boardName)+'</small></span></div>':`<label>板块名称<input form="${form}" name="boardName" autocomplete="off" value="${esc(boardName)}" placeholder="留空用工程名"></label>
    <label>板块介绍<textarea name="boardIntroduction" form="${form}" rows="3" placeholder="选填，简述时代、世界背景和覆盖范围">${esc(introduction)}</textarea></label>`}
    ${parents?`<label>${amendment?'统筹参考位置':'默认所属地区或地点'}<select form="projectSettings" name="parentId">${parents}</select></label>`:
      '<p class="meta">先建第一处地点，再往下添。历法进「工程设置」修改，分类和环境词条可以后补。</p>'}
  </section>`;
}
export function projectFields(title,goal){
  return `<label><span>工程名称 <small>可留空</small></span><input name="title" autocomplete="off" value="${esc(title)}" placeholder="未命名工程"></label>
    <label><span>创作意向 <small>选填，留给统筹看</small></span><textarea name="goal" rows="3" placeholder="有一句想法就可以开始">${esc(goal)}</textarea></label>`;
}
export function locationData(sites){
  const [first={},...rest]=sites;
  return {parent:first.parent||'',anchor:first.anchor||'',otherSites:rest.filter(s=>s.parent||s.anchor)};
}

const lastView=new WeakMap();
let parkedPicker;
export function releasePicker(keep){
  if(parkedPicker&&parkedPicker.env!==keep){
    parkedPicker.modal.remove();
    parkedPicker=null;
  }
}
async function siteDraft(env,project){
  if(project){
    const {id,authorId,workId,mapId,title,boardName,files,materials}=project;
    return structuredClone({id,authorId,workId,mapId,title,boardName,files,materials});
  }
  const temporary={id:'site-picker',mapId:'japan',title:'选址',files:{}};
  await env.session(temporary);
  return temporary;
}

// 选址借用工程内的本体，问卷和原编辑页都留在原处。只为确实选中的地点读公开地区表。
export async function chooseSite(env,{label='所属地区或地点',current='',near='',project=null,origin=document.activeElement,manage}={}){
  const landmark=label==='附近地标',purpose=landmark?'附近地标':'所属地区或地点';
  const local=new Map(project?env.current(project).map(r=>[r.id,r]):[]);
  releasePicker(project?null:env);
  const saved=parkedPicker;
  parkedPicker=null;
  const modal=saved?.modal||document.createElement('dialog');
  modal.className='sitePicker';modal.setAttribute('aria-labelledby','sitePickerTitle');
  if(!saved)modal.innerHTML=`<div class="sheetHead">
    <button type="button" class="bare" data-back>${icon('back',16)} 返回</button>
    <h2 id="sitePickerTitle">正在选${purpose}</h2><span role="status"></span>
    <button type="button" class="primary" data-apply disabled>请先选择</button></div>`;
  const back=modal.querySelector('[data-back]'),apply=modal.querySelector('[data-apply]'),status=modal.querySelector('[role=status]');
  const frame=saved?.frame||document.createElement('iframe');
  frame.title='本体地区管理 · '+purpose;
  modal.querySelector('h2').textContent='正在选'+purpose;
  apply.disabled=true;apply.textContent='请先选择';apply.title='';
  if(!lastView.has(env))lastView.set(env,new WeakMap());
  const views=lastView.get(env),positions=views.get(origin)||{},before=positions[purpose];
  let picked,remember,observer,pageObserver,saving=false,finished=false;
  const report=msg=>{if(!finished)status.textContent=msg;};
  return new Promise(resolve=>{
    function finish(value,keep=true){
      if(finished||!modal.open)return;
      finished=true;
      observer?.disconnect();
      pageObserver?.disconnect();
      if(origin&&remember){
        positions[purpose]=remember(value||current);
        views.set(origin,positions);
      }
      modal.close();
      if(keep&&!project&&frame.sitePort?.park){
        frame.sitePort.park();
        parkedPicker={env,modal,frame};
      }else modal.remove();
      resolve(value);
    }
    back.onclick=()=>finish(null);
    modal.oncancel=e=>{e.preventDefault();finish(null);};
    apply.onclick=async()=>{
      if(saving||!picked)return;
      const row=picked;
      saving=true;apply.disabled=true;
      try{
        if(!local.has(row.id)){
          const area=districtFor(env,row);
          if(area)await loadArea(env,area);
          await requirePlaces(env,[row.id]);
        }
        finish(row.id);
      }catch(e){if(!finished){report(e.message);saving=false;apply.disabled=!picked;}}
    };
    async function connect(ui,bridge,editor){
      if(!modal.open)return;
      const d=editor.contentDocument,region=editor.contentWindow.LivingJapanView.modules.region;
      const root=d.querySelector('#ljLocationsPage'),search=d.querySelector('#loc10Search');
      const tree=root.querySelector('.loc10-tree'),detail=d.querySelector('#loc10DetailBody');
      const style=d.createElement('link');
      style.rel='stylesheet';style.href=new URL('./sites.css',import.meta.url).href;
      d.body.classList.add('siteBrowser');
      await new Promise((ready,fail)=>{
        style.onload=ready;
        style.onerror=()=>fail(Error('地区页样式未载入，请返回后再试。'));
        d.head.append(style);
      });
      if(!modal.open)return;
      ui.placeEditor.open=async()=>false;
      ui.showPage=async page=>page==='region';
      if(manage){
        d.body.classList.add('canManagePacks');
        bridge.openPackages=async({focusId}={})=>{
          try{
            const next=await manage(focusId);
            if(next!==env)finish(null,false);
          }catch(e){report(e.message);}
        };
      }
      d.addEventListener('keydown',e=>{
        if(e.key==='Escape'&&!e.defaultPrevented&&!e.isComposing&&!d.querySelector('dialog[open]')){
          e.preventDefault();finish(null);
        }
      });
      const {catalog}=bridge;
      remember=value=>{
        region.suspendLayout();
        return {value,near,browser:structuredClone(ui.state.browser),tree:tree.scrollTop,detail:detail.scrollTop};
      };
      function show(row){
        if(saving)return;
        picked=row;
        apply.disabled=!row;
        apply.textContent=row?'选'+row.name:'请先选择';
        apply.title=row?.name||'';
        modal.querySelector('h2').textContent='正在选'+(landmark?purpose:locationLabel(row));
        report('');
      }
      let revision=0,requested='';
      async function follow(){
        const ticket=++revision;
        // 搜索命中后本体先展开所属目录，再显示目标。中途不能让“选中”指向父目录。
        const target=detail.querySelector('[data-action="browse-map"]')?.dataset.id;
        const id=target||(!detail.querySelector('.lj-detail')&&root.querySelector('#loc10ListHead [data-enter][aria-current="location"]')?.dataset.enter);
        if(search.value.trim()||!id||requested&&requested!==id||id===catalog.navigationRoot||!local.has(id)&&!isOfficialPlaceNumber(id))return show(null);
        requested='';
        const row=local.get(id)||env.basePlace(id)||catalog.get(id)||await catalog.browseNode(id);
        if(ticket===revision&&!finished&&modal.open)show(row?.name&&!row.browseOnly&&!row.isNavigation?row:null);
      }
      const sync=()=>follow().catch(e=>report(e.message));
      observer=new MutationObserver(sync);
      observer.observe(detail,{childList:true});
      // 选址时把本体的翻页按钮放到列表下方，留出末行的完整高度。
      const list=d.querySelector('#loc10List');
      function placePages(changes){
        const pages=list.querySelector(':scope > .lj-browse-pages');
        if(!pages&&list.querySelector(':scope > [data-entity-row]')&&
          !changes?.some(change=>Array.from(change.addedNodes).some(node=>node.matches?.('.lj-page-note'))))return;
        list.parentElement.querySelector(':scope > .lj-browse-pages')?.remove();
        if(pages)list.after(pages);
        pageObserver.takeRecords();
      }
      pageObserver=new MutationObserver(placePages);
      pageObserver.observe(list,{childList:true});
      placePages();
      search.addEventListener('input',sync);
      root.addEventListener('click',e=>{
        const el=e.target.closest('button');
        if(!el)return;
        const {select,treeSelect,result,browseRelatedId,enter,treeEnter}=el.dataset;
        requested=select||treeSelect||result||browseRelatedId||'';
        if(requested||enter||treeEnter&&treeEnter!==ui.state.browser?.current){
          revision++;show(null);
        }
      },true);
      if(before?.browser&&before.value===current&&before.near===near){
        ui.state.browser=before.browser;
        await region.activateLayout();await region.render();
        tree.scrollTop=before.tree;detail.scrollTop=before.detail;
      }else if(current||near){
        const row=await catalog.browseNode(current||nearDistrict(env,local,near));
        if(row)await region.locate(row,{children:!current&&row.hasChildren,silentNotFound:true});
      }
      if(!modal.open)return;
      await follow();
      search.focus({preventScroll:true});
    }
    if(!saved)document.body.append(modal);
    modal.showModal();
    report('正在打开地区…');
    const hooks={connect,notify:report,focus(){},failed:(_,msg)=>report(msg)};
    if(saved){
      Object.assign(frame.sitePort,hooks);
      frame.sitePort.resume();
      return;
    }
    siteDraft(env,project).then(snapshot=>{
      if(!modal.open)return;
      frame.sitePort={read:()=>snapshot,source:env.editorSource,basePlace:env.basePlace,theme:()=>document.documentElement.dataset.theme,
        ...hooks,reusable:!project,
        transaction:async()=>{throw Error('选址时只浏览地区。');}};
      frame.src=new URL('./work.html#'+snapshot.id,import.meta.url).href;
      modal.append(frame);
    }).catch(e=>report(e.message));
  });
}
export function bindSites(env,node,sites,onChange,project=null,manage=null){
  const list=node.querySelector('.siteList');
  list.onclick=async e=>{
    const b=e.target.closest('button');
    if(!b)return;
    const s=sites[Number(b.dataset.siteIndex)];
    if(b.hasAttribute('data-add-site'))sites.push({parent:'',anchor:''});
    else if(b.hasAttribute('data-remove-site'))sites.splice(Number(b.dataset.removeSite),1);
    else if(b.dataset.removeField)s[b.dataset.removeField]='';
    else if(b.dataset.siteField){
      const key=b.dataset.siteField;
      let reopen=false;
      const value=await chooseSite(env,{label:key==='parent'?'所属地区或地点':'附近地标',
        current:s[key],near:s[key==='parent'?'anchor':'parent'],project,origin:s,manage:manage&& (async id=>{
          const next=await manage(id);
          reopen=next!==env;
          return next;
        })});
      if(reopen)return node.querySelector(`[data-site-field="${key}"][data-site-index="${b.dataset.siteIndex}"]`)?.click();
      if(!value)return;
      s[key]=value;
    }else return;
    onChange?.(!list.isConnected);
    if(!list.isConnected)return;
    const top=list.scrollTop;
    list.innerHTML=siteFields(env,sites,project);
    list.scrollTop=b.hasAttribute('data-add-site')?list.scrollHeight:top;
    if(b.hasAttribute('data-add-site'))list.querySelector('.siteRow:last-of-type button[data-site-field]')?.focus({preventScroll:true});
    else if(b.dataset.siteField)list.querySelector(`[data-site-field="${b.dataset.siteField}"][data-site-index="${b.dataset.siteIndex}"]`)?.focus({preventScroll:true});
  };
}
