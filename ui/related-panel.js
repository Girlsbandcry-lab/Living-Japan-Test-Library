import {placeMarkIcon} from '../src/favorite-star.js';
import {updateListRouteButtons} from '../src/map-list-route.js';
import {mapPagerMarkup,bindMapPager,closeMapPager} from './map-pager.js';
import {listHeading} from './place-heading.js';
const size = 24;

export function createRelatedPanel({ catalog, summaries, favoriteIds, summary, mapListName, mapListType, placeMarks, marksRevision, getRegionFilter, mapUnifiedRows=false, paintRowIcon, getRouteEndpoints, showDetailButton=true, selectOnChildren = false, escape, redraw, onError, preferOwnChildren = false }) {
  let subject, revision, view, page, subjectDirectory, sequence = 0, stack = [], pending = false, initialFailure = false, hasOwnChildren = false;
  let pendingView, pendingStack, activeFilter;
  const blank = () => ({ offset: 0, owner: null, scroll: 0 });
  async function load(current = view, nextStack = stack) {
    const ticket = ++sequence;
    if (!subject) return;
    const options = { offset: current.offset, limit: size, favoriteIds: favoriteIds(), ...(activeFilter && {regionFilter:activeFilter}), mapChildren: mapUnifiedRows && !current.peers };
    pending = true;
    pendingView = current; pendingStack = nextStack;
    try {
      let result, ownChildren = false;
      if (current.owner) result = await catalog.browsePage(current.owner.id, options);
      // LJ-MAP-DIRECT-CHILDREN: read the selected ID even when its map marker has no directory metadata.
      else if (current.showChildren || (preferOwnChildren && !current.peers)) {
        const children = await catalog.browsePage(catalog.browseEntryId?.(subject) || subject.id, options);
        if (ticket !== sequence) return;
        hasOwnChildren = children.total > 0;
        if (hasOwnChildren) {
          result = children;
          ownChildren = true;
        }
      }
      if (!result) {
        if (catalog.relatedPage) result = await catalog.relatedPage(subject, options);
        else {
          const rows = await catalog.relatedDisplay(subject);
          result = { items: rows.slice(current.offset, current.offset + size), total: rows.length };
        }
      }
      if (ticket !== sequence) return;
      await summaries?.([subject, ...result.items]);
      if (ticket !== sequence) return;
      view = current;
      stack = nextStack;
      page = { ...result, ownChildren };
      if (!current.owner && !current.peers) subjectDirectory = {total:result.total, own:ownChildren};
      pending = false;
      initialFailure = false;
      redraw();
    } catch (error) {
      if (ticket === sequence) {
        pending = false;
        if (!page) {
          initialFailure = true;
          redraw();
        }
        onError(error);
      }
    }
  }
  function select(entity, version) {
    const filter = getRegionFilter?.();
    if ((entity?.id || null) === (subject?.id || null) && version === revision && activeFilter === filter) return;
    const changed = entity?.id !== subject?.id || activeFilter !== filter;
    activeFilter = filter;
    subject = entity; revision = version; initialFailure = false; ++sequence;
    if (changed || !view) { page = null; subjectDirectory = null; stack = []; view = blank(); pending = hasOwnChildren = false; }
    if (entity) void load();
  }
  function showOwnChildren(fromSearch = false) {
    if ((fromSearch && !preferOwnChildren) || (hasOwnChildren && (view.owner || view.peers))) {
      void load({...blank(), showChildren:true}, []);
    }
  }
  function button(action, text, id = '', label = '') {
    const accessible = label ? ` aria-label="${escape(label)}" title="${escape(label)}"` : '';
    return `<button type="button" data-related-action="${action}" data-related-id="${escape(id)}"${accessible}>${text}</button>`;
  }
  function markup(host) {
    if (!subject) return '';
    if (!page) return initialFailure ? '<div class="lj-related-status">相关地点读取失败 ' + button('retry', '重试') + '</div>' : '';
    const number = Math.floor(view.offset / size) + 1, pages = Math.max(1, Math.ceil(page.total / size));
    const ownerName=view.owner?.name || view.owner?.label;
    const title = ownerName ? '<span class="lj-directory-owner-name">'+escape(ownerName)+'</span>的下辖地点' : page.ownChildren ? '下辖地点' : '附近地点';
    const label = page.total ? title : view.owner ? title + '（暂无）' : '暂无附近地点';
    const count = page.total ? `<small>·${page.total}</small>` : '';
    const pager = !mapUnifiedRows && pages > 1 ? `<div class="lj-related-pager" role="group" aria-label="地点分页">${number > 1 ? button('prev','‹','','上一页') : ''}<span>${number} / ${pages}</span>${number < pages ? button('next','›','','下一页') : ''}</div>` : '';
    const switchList = page.ownChildren ? button('peers','看附近','','查看当前地点的附近地点') : view.peers ? button('own','看下辖','','返回当前地点的下辖地点') : '';
    const route = mapUnifiedRows && stack.length ? '<span class="lj-directory-route" hidden></span>' : '';
    const head = `<div class="lj-related-toolbar">${stack.length ? button('back',mapUnifiedRows ? '← 上一级' : '← 返回') : ''}<b>${label}${count}${route}</b>${switchList}${pager}</div>`;
    if (!page.items.length) return head;
    const marks=placeMarks?.();
    const rows = page.items.map(row => {
      const name = row.name || row.label, note = summary(row);
      const typeTag = mapListType ? mapListType(row) : '';
      const labelText = mapListName ? mapListName(row) : name;
      const state=marks?.(row);
      if(mapUnifiedRows) {
        const id=escape(row.id),entityName=escape(labelText);
        const count=Number(row.childCount);
        const detail=count>0?button('children',escape(count)+'›',row.id,'查看下辖（'+count+' 处）')
          :showDetailButton?button('detail','文',row.id,'阅读「'+name+'」正文与词条'):'';
        const endpoint=kind=>'<button type="button" data-related-action="'+kind+'" data-related-id="'+id+'" data-list-endpoint="'+kind+'" data-row-id="'+id+'">'+(kind==='origin'?'起':'终')+'</button>';
        const hint=note || row.floorLabel || row.floor || '';
        const selected=Boolean(subject?.id && row.id===subject.id);
        const currentMark=(selected?'<span class="lj-map-pick-current" aria-hidden="true">✓ 当前</span>':'')+
          (state?.hidden?'<span class="lj-directory-hidden" title="已隐藏">隐</span>':'');
        const icon='<span class="lj-map-pick-icon-wrap"><canvas class="lj-map-pick-icon" data-related-icon="'+id+'" aria-hidden="true"></canvas>'+placeMarkIcon(state?.favorite,state?.hasContent)+'</span>';
        const introType=note?' data-map-intro-type="'+escape(typeTag || '地点')+'"':'';
        const copy='<span class="lj-map-pick-copy"'+introType+'><span class="lj-map-pick-name">'+entityName+'</span><span class="lj-map-pick-meta"><i class="lj-place-chip">'+escape(typeTag || '地点')+'</i>'+currentMark+(hint?'<span class="lj-map-row-secondary">'+escape(hint)+'</span>':'')+'</span></span>';
        return '<div class="lj-related-item lj-map-list-row" role="listitem"><button type="button" class="lj-related-open lj-map-row-main" data-related-action="choose" data-related-id="'+id+'"'+(selected?' aria-current="true"':'')+' title="'+entityName+'">'+icon+copy+'</button><div class="lj-related-actions lj-map-row-actions'+(state?.hasContent?' has-prose':'')+'">'+detail+endpoint('origin')+endpoint('destination')+button('append','＋',row.id,'追加'+name+'到输入框')+'</div></div>';
      }
      const titleLine = `<span class="lj-related-titleline lj-place-heading">${listHeading(typeTag,labelText,state?.favorite,state?.hasContent,'lj-map-list-name')}</span>`;
      const open = `<button type="button" class="lj-related-open" data-related-action="choose" data-related-id="${escape(row.id)}" title="${escape([labelText, typeTag].filter(Boolean).join(' · '))}">${titleLine}${note ? `<small data-map-intro-type="${escape(typeTag)}" title="${escape(note)}">${escape(note)}</small>` : ''}</button>`;
      const childLabel = Number(row.childCount) > 0 ? `${row.childCount} ›` : '下辖 ›';
      const children = row.hasChildren ? button('children', escape(childLabel), row.id, '进入' + name + '并查看下辖地点') : '';
      return `<div class="lj-related-item" role="listitem">${open}<div class="lj-related-actions">${children}${button('append','＋追加',row.id,'追加' + name + '到输入框')}</div></div>`;
    }).join('');
    const footer=mapUnifiedRows && pages>1 ? '<div class="lj-related-pager">'+mapPagerMarkup({page:number,pages})+'</div>' : '';
    const digits=mapUnifiedRows ? Math.max(...page.items.map(row=>String(Number(row.childCount)||0).length)) : 0;
    const keySize=digits>3 ? ` style="--lj-directory-key:${8+digits*8}px"` : '';
    return head + `<div class="lj-related-page-list" role="list" aria-label="${escape(title)}"${keySize}>${rows}</div>`+footer;
  }
  function scrollArea(list) {
    if (!list) return null;
    if (list.scrollHeight > list.clientHeight) {
      const overflow = list.ownerDocument.defaultView.getComputedStyle(list).overflowY;
      if (overflow === 'auto' || overflow === 'scroll') return list;
    }
    const outer = list?.closest?.('#mapFeed, .lj-full-detail, .lj-dock-scroll');
    if (outer) {
      const ov = outer.ownerDocument?.defaultView?.getComputedStyle?.(outer)?.overflowY;
      if (ov === 'auto' || ov === 'scroll') return outer;
    }
    return list;
  }
  function scrollOffsets(node) {
    const host = node.closest?.('.lj-related-panel');
    const list = host?.querySelector?.('.lj-related-page-list'), area = scrollArea(list);
    const current = area?.scrollTop || 0;
    if (!area || area === list) return { current, start: 0 };
    const bounds = area.getBoundingClientRect(), scale = bounds.height / area.offsetHeight || 1;
    const start = current + (host.getBoundingClientRect().top - bounds.top) / scale - area.clientTop;
    return { current, start: Math.max(0, Math.min(current, start)) };
  }
  async function act(node, choose, append, {drillContainers = false,onDetail,onEndpoint} = {}) {
    const id = node.dataset.relatedId;
    let action = node.dataset.relatedAction;
    const row = page?.items.find(item => item.id === id);
    if (drillContainers && action === 'choose' && row?.hasChildren) action = 'children';
    if (action === 'detail' && row) return onDetail?.(row);
    if ((action==='origin'||action==='destination') && row) return onEndpoint?.(action,row);
    if (action === 'choose' && row) return choose(row);
    if (action === 'append' && row) return append(row);
    if (action === 'children' && row && selectOnChildren && !drillContainers) return choose(row);
    if (pending) return;
    if (action === 'retry') {
      await load();
    } else if (action === 'peers' || action === 'own') {
      await load({ ...blank(), peers: action === 'peers', showChildren: action === 'own', scroll: scrollOffsets(node).start }, []);
    } else if (action === 'children' && row) {
      const { current, start } = scrollOffsets(node);
      const previous = { ...view, scroll: current };
      await load({ ...blank(), owner: row, scroll: start }, [...stack, previous]);
    } else if (action === 'back' && stack.length) {
      await load(stack.at(-1), stack.slice(0, -1));
    } else if (action === 'prev' || action === 'next') {
      await load({ ...view, offset: view.offset + (action === 'prev' ? -size : size), scroll: scrollOffsets(node).start });
    }
  }
  function directory(opened = false) {
    if (!opened || !page) return subjectDirectory;
    return {total:page.total, own:Boolean(view.owner || page.ownChildren), ...(view.owner && {nested:true})};
  }
  function bookmark(host) {
    const trim = item => ({...item, owner:item.owner ? {id:item.owner.id, name:item.owner.name || item.owner.label} : null});
    const pos = trim((pending ? pendingView : view) || blank());
    const list = host?.querySelector('.lj-related-page-list');
    if (list && !pending) pos.scroll = scrollArea(list).scrollTop;
    return {view:pos, regionFilter:activeFilter, stack:(pending ? pendingStack : stack).map(trim), subjectDirectory, hasOwnChildren};
  }
  function restoreBookmark(saved, entity, version) {
    ++sequence;
    subject = entity; revision = version;
    activeFilter = getRegionFilter?.();
    if (activeFilter !== saved?.regionFilter) saved = null;
    view = saved?.view || blank(); stack = saved?.stack || [];
    page = null; pending = initialFailure = false;
    subjectDirectory = saved?.subjectDirectory || null;
    hasOwnChildren = Boolean(saved?.hasOwnChildren);
    if (entity) void load();
  }
  const rendered = new WeakMap();
  let sidebarResize;
  function fitSidebar(host, list) {
    if (!host.matches?.('.related-list7')) return;
    sidebarResize?.disconnect();
    if (!list) return;
    const fit = () => {
      const last = list.lastElementChild;
      if (last && list.clientHeight) {
        list.classList.toggle('lj-scroll-past-last', last.offsetTop + last.offsetHeight > list.clientHeight);
      }
    };
    fit();
    const Observer = host.ownerDocument.defaultView.ResizeObserver;
    if (Observer) {
      sidebarResize = new Observer(fit);
      sidebarResize.observe(list);
    }
  }
  function render(host) {
    if (!host) return;
    const previous=rendered.get(host), theme=mapUnifiedRows ? host.ownerDocument.body.dataset.theme : null, stamp=marksRevision?.();
    if(mapUnifiedRows)host.classList.add('lj-map-unified');
    if (page && host.firstElementChild && previous?.page===page && previous.stamp===stamp && previous.theme===theme) return;
    const oldList=page && previous?.view===view ? host.querySelector('.lj-related-page-list') : null;
    const scroll=oldList ? scrollArea(oldList).scrollTop : view?.scroll;
    const card=mapUnifiedRows ? host.closest('#fullMapRelated,#mapFullRelated7') || host : null;
    if(card)closeMapPager(card);
    rendered.set(host, {page,view,stamp,theme});
    host.innerHTML = markup(host);
    if(mapUnifiedRows && page) {
      const rows=new Map(page.items.map(item=>[item.id,item]));
      for(const icon of host.querySelectorAll('[data-related-icon]'))paintRowIcon?.(icon,rows.get(icon.dataset.relatedIcon),theme);
      refreshEndpoints(host, id=>rows.get(id));
      const footer=host.querySelector('.lj-related-pager');
      if(footer)bindMapPager(footer,card,{page:Math.floor(view.offset/size)+1,pages:Math.ceil(page.total/size),onPage:async next=>{
        await load({...view,offset:(next-1)*size,scroll:scrollOffsets(footer).start});
        host.querySelector('[data-page-menu]')?.focus({preventScroll:true});
      }});
    }
    const list = host.querySelector('.lj-related-page-list');
    fitSidebar(host, list);
    if (list) scrollArea(list).scrollTop = scroll || 0;
  }
  function refreshEndpoints(host,find=id=>page.items.find(row=>row.id===id)) {
    if (!mapUnifiedRows || !page) return;
    const ends = getRouteEndpoints?.();
    updateListRouteButtons(host,ends,find);
    const echo = host.querySelector('.lj-directory-route');
    if (!echo) return;
    const labels = [ends?.origin,ends?.destination].map((item,i)=>{
      const name = item?.name || item?.label || item?.n;
      return name ? '<span>'+(i?'终 ':'起 ')+escape(name)+'</span>' : '';
    }).join('');
    if (echo.innerHTML !== labels) echo.innerHTML = labels;
    echo.hidden = !labels;
    echo.title = [...echo.children].map(line=>line.textContent).join(' → ');
  }
  return { select, render, act, showOwnChildren, directory, bookmark, restoreBookmark, refreshEndpoints, hasOwnChildren: () => hasOwnChildren,
    destroy() { ++sequence; subject = null; sidebarResize?.disconnect(); } };
}
