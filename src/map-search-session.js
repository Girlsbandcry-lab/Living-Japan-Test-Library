import {isAdultPlaceRow} from './adult-place-types.js';
import {createPlaceRank} from './place-ranking.js';
import {createPagedPlaceOrder} from './paged-place-order.js';
import {createCompletedSearchCache} from './request-cache.js';
import {visiblePoint,mapPointAllowed} from './map-place-search.js';
const normalize = value => String(value || '').normalize('NFKC').toLocaleLowerCase().trim();
const inBounds = (point, bounds) => point && (!bounds || point.x >= bounds[0] && point.x <= bounds[2] && point.y >= bounds[1] && point.y <= bounds[3]);

// LJ-MAP-SEARCH-SESSION-20261101: one scan fills all cached pages for a search.
export function createMapSearchSession({ scan, scanWindow, formatItem = item => item, positionOf = item => ({ point: item.coordinates, kind: item.coordinates ? 'point' : 'unlocated' }), onUpdate = () => {} }) {
  let sequence = 0;
  const jobs = new Map(), current = new Map(), completed = createCompletedSearchCache(result => result.items.length);
  const counts = { scanStarts: 0, scanCompleted: 0, activeCancels: 0, cacheReuses: 0, pageRequests: 0, firstBatches: 0, rowsScanned: 0 };
  const inView=(job,point)=>Boolean(point && job.priorityBounds && (job.viewWindow
    ? visiblePoint(point.x,point.y,job.priorityBounds,job.viewWindow) : inBounds(point,job.priorityBounds)));

  // Keep the ordered IDs fixed. Hydrate only the page currently requested by the user.
  async function windowSearch(job,options,supplemental) {
    const {regionCode,priorityBounds,viewWindow,windowTypes,entityIds,controller}=job;
    const selected=entityIds && new Set(entityIds), excluded=new Set(options.excludedIds);
    const hits=[], seen=new Set(), edits=new Map();
    const [cx,cy]=job.viewCenter;
    function collect(row,[x,y],source='canonical') {
      if(seen.has(row.id) || selected && !selected.has(row.id) || source==='canonical' && excluded.has(row.id))return;
      const code=row.regionCode || '00';
      job.regionCounts[code]=(job.regionCounts[code] || 0)+1;
      job.sourceCounts[source]=(job.sourceCounts[source] || 0)+1;
      seen.add(row.id);
      hits.push({id:row.id,distance:(x-cx)**2+(y-cy)**2});
    }
    for (const item of supplemental) {
      const {point}=positionOf(item);
      if(!inView(job,point))continue;
      const row=item.entity || item;
      if(!mapPointAllowed(row,viewWindow,options.regionFilter)) continue;
      collect(row,[point.x,point.y],item.searchSource || 'personal');
      if(seen.has(row.id))edits.set(row.id,item);
    }
    const compare=(a,b)=>a.distance-b.distance || (a.id<b.id?-1:a.id>b.id?1:0);
    let previewRows;
    async function preview(nextDistance,read) {
      if (hits.length<job.pageSize) return false;
      // Only publish when no unread district can insert a nearer pin.
      const page=hits.slice().sort(compare).slice(0,job.pageSize);
      if (page.at(-1).distance>=nextDistance) return false;
      previewRows=await Promise.all(page.map(hit=>edits.get(hit.id)||read(hit.id)));
      controller.signal.throwIfAborted();
      emit(job,'first',{...snapshot(job),viewOnly:true,items:previewRows.map(formatItem),matchedSoFar:hits.length,near:hits.length,located:hits.length});
      return true;
    }
    const {scanned,read}=await scanWindow({regionCode,priorityBounds,viewWindow,windowTypes,regionFilter:options.regionFilter,preview,signal:controller.signal},collect);
    controller.signal.throwIfAborted();
    hits.sort(compare);
    job.scanned=scanned;counts.rowsScanned+=scanned;
    job.windowPage=windowPager(job,hits.map(hit=>hit.id),edits,read,previewRows);
    const first=await job.windowPage();
    job.complete=true;job.phase='complete';job.scanMs=performance.now()-job.started;counts.scanCompleted++;
    emit(job,'complete',{...first,complete:true,phase:job.phase,scanMs:job.scanMs,priorityMs:job.scanMs});
  }
  function windowPager(job,ids,edits,read,previewRows) {
    return async ({page=0,pageSize=job.pageSize}={})=>{
      const size=Math.max(1,Math.min(80,Number(pageSize)||40));
      const pages=Math.max(1,Math.ceil(ids.length/size)), index=Math.max(0,Math.min(pages-1,Number(page)||0));
      const rows=index===0 && size===job.pageSize && previewRows ? previewRows :
        await Promise.all(ids.slice(index*size,(index+1)*size).map(id=>edits.get(id)||read(id)));
      job.controller.signal.throwIfAborted();
      return {...snapshot(job),viewOnly:true,items:rows.map(formatItem),page:index,pages,pageSize:size,total:ids.length,matchedSoFar:ids.length,near:ids.length,located:ids.length,outside:0};
    };
  }
  function indexPosition(job, index) {
    const point = job.positions[index].point;
    const near = inView(job,point), center = job.viewCenter;
    const item = job.items[index], place = item.entity || item, rank = job.ranker.prepare(item);
    const district=rank.structure===0 && !place.isNavigation;
    if (!place.isNavigation && rank.exact<1) job.hasSurfaceName=true;
    if (district && rank.exact>=1 && rank.exact<2) (job.districtAliases ??= new Set()).add(index);
    const entry = {index, band:district && rank.exact<1 ? -1 : near ? 0 : job.viewWindow && !point ? 2 : 1, rank,
      distance:point && center && (near || job.viewWindow) ? (point.x-center[0])**2+(point.y-center[1])**2 : 0};
    job.entries[index] = entry;
    job.order.add(entry);
    return near;
  }
  // LJ-ADMIN-ALIAS-MAP · 同名地点尚未查齐时，不把行政简称提到可见地点之前。
  function finishDistrictOrder(job) {
    if (!job.liveRank || job.hasSurfaceName || !job.districtAliases) return;
    for (const index of job.districtAliases) {
      const entry=job.entries[index];
      job.order.remove(entry);
      entry.band=-1;
      job.order.add(entry);
    }
  }
  function orderedPage(job, start, end) {
    const prefix = job.leading;
    return [...prefix.slice(start,end), ...job.order.slice(Math.max(0,start-prefix.length),Math.max(0,end-prefix.length)).map(row => row.index)];
  }
  async function rebuildView(job) {
    let sliceStart = performance.now();
    for (let i=0; i<job.items.length; i++) {
      job.near += Number(indexPosition(job,i));
      if ((i & 15) === 15 && performance.now()-sliceStart >= 1) {
        if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
        else await new Promise(resolve => setTimeout(resolve,0));
        if (job.controller.signal.aborted || current.get(job.requestScope)!==job) return false;
        sliceStart = performance.now();
      }
    }
    finishDistrictOrder(job);
    return true;
  }
  function visibleCounts(job) {
    const result = { matched: job.items.length, near: job.near, located: job.located, unlocated: job.unlocated,
      boundaryCount: job.boundaryCount, displayAnchorCount: job.displayAnchorCount, regionCounts: { ...job.regionCounts }, sourceCounts: { ...job.sourceCounts } };
    if (!job.complete) for (const item of job.exact.values()) {
      if (job.ids.has(item.id)) continue;
      const { point, kind } = positionOf(item), code = item.regionCode || item.entity?.regionCode || '00', source = item.searchSource || 'canonical';
      result.matched++; result.located += Boolean(point); result.near += inView(job,point);
      result.unlocated += kind === 'unlocated'; result.boundaryCount += kind === 'boundary'; result.displayAnchorCount += kind === 'display-anchor';
      result.regionCounts[code] = (result.regionCounts[code] || 0) + 1; result.sourceCounts[source] = (result.sourceCounts[source] || 0) + 1;
    }
    result.outside = result.located - result.near;
    return result;
  }
  function previewExact(job, items) {
    if (job.controller.signal.aborted) return;
    const before = job.exact.size;
    for (const item of items) if (job.exact.size < job.pageSize && !job.hiddenAdult(item)) job.exact.set(item.id, item);
    if (job.exact.size > before) emit(job, 'first', snapshot(job));
  }
  function snapshot(job, page = 0, pageSize = job.pageSize) {
    const size = Math.max(1, Math.min(80, Number(pageSize) || 40)), total = job.complete ? job.items.length : null;
    const pages = job.complete ? Math.max(1, Math.ceil(total / size)) : null, currentPage = job.complete ? Math.max(0, Math.min(pages - 1, Number(page) || 0)) : 0;
    let items;
    if (job.complete) {
      items = orderedPage(job,currentPage * size,(currentPage + 1) * size).map(index => job.items[index]);
    } else {
      const provisional=job.liveRank && !job.near && job.phase==='remainder' ? orderedPage(job,0,size).map(index => job.items[index]) : [];
      const candidates = [...job.exact.values(), ...job.previewOrder.map(index => job.items[index]),...provisional];
      for (const item of candidates) {
        if (job.published.size >= job.pageSize) break;
        if (!job.published.has(item.id)) job.published.set(item.id, item);
      }
      items = [...job.published.values()].slice(0, size).map(item => job.items[job.ids.get(item.id)] || item);
    }
    const visible = visibleCounts(job);
    return { queryId: job.queryId, requestVersion: job.requestVersion, query: job.query, region: job.regionCode, complete: job.complete, phase: job.phase, total, matchedSoFar: visible.matched,
      near: visible.near, located: visible.located, outside: visible.outside, unlocated: visible.unlocated, boundaryCount: visible.boundaryCount, displayAnchorCount: visible.displayAnchorCount, page: currentPage, pages, pageSize: size,
      items: items.map(item => formatItem(item)), regionCounts: visible.regionCounts, sourceCounts: visible.sourceCounts,
      scanned: job.scanned, scanMs: job.scanMs, firstResultMs: job.firstResultMs, priorityMs: job.priorityMs, priorityBounds: job.priorityBounds, reusedCache: Boolean(job.reusedCache), canonicalOnly: false,
      sourceCoverage: 'canonical+existing-administrative-district-personal-supplements', counts: { ...counts } };
  }
  function addPreview(job, index) {
    if (job.allowPreview && inView(job,job.positions[index].point) && job.previewOrder.length < Math.min(40, job.pageSize) && !job.previewOrder.includes(index)) job.previewOrder.push(index);
  }
  function add(job, item) {
    if (job.hiddenAdult(item)) return;
    const position = positionOf(item), existing = job.ids.get(item.id);
    if (existing !== undefined) {
      if (!job.positions[existing].point && position.point && job.positions[existing].kind !== 'boundary') {
        const previous = job.items[existing];
        previous.coordinates = item.coordinates;
        if (previous.entity) previous.entity = { ...previous.entity, coordinates: item.coordinates, displayAnchorCoordinates: item.entity?.displayAnchorCoordinates || item.displayAnchorCoordinates };
        job.order.remove(job.entries[existing]);
        job.positions[existing] = position; indexPosition(job,existing); job.located++; job.unlocated--;
        job.near += inView(job,position.point); job.displayAnchorCount += position.kind === 'display-anchor';
        addPreview(job, existing);
      }
      return;
    }
    job.ids.set(item.id, job.items.length); job.items.push(item); job.positions.push(position);
    indexPosition(job,job.items.length-1);
    job.located += Boolean(position.point); job.near += inView(job,position.point);
    job.unlocated += position.kind === 'unlocated'; job.boundaryCount += position.kind === 'boundary'; job.displayAnchorCount += position.kind === 'display-anchor';
    const code = item.regionCode || item.entity?.regionCode || '00', source = item.searchSource || 'canonical';
    job.regionCounts[code] = (job.regionCounts[code] || 0) + 1; job.sourceCounts[source] = (job.sourceCounts[source] || 0) + 1;
    addPreview(job, job.items.length - 1);
  }
  function emit(job, type, result) {
    if (type === 'first' && !job.sentFirst) { job.sentFirst = true; counts.firstBatches++; }
    if ((type === 'first' || type === 'complete') && result.items.length && job.firstResultMs === null) job.firstResultMs = performance.now() - job.started;
    if (result.items) { result.firstResultMs = job.firstResultMs; result.counts = { ...counts }; }
    onUpdate({ queryId: job.queryId, requestScope: job.requestScope, requestVersion: job.requestVersion, type, result, counts: { ...counts } });
  }
  function publishPreview(job, force = false) {
    if (!job.previewOrder.length || job.previewOrder.length === job.publishedPreviewCount || !force && job.publishedPreviewCount && performance.now() - job.lastPreviewAt < 150) return false;
    job.publishedPreviewCount = job.previewOrder.length; job.lastPreviewAt = performance.now(); emit(job, 'first', snapshot(job)); return true;
  }
  function cancel(scope) {
    const job = current.get(scope);
    if (job && !job.complete && !job.controller.signal.aborted) { job.controller.abort(); counts.activeCancels++; }
  }
  function start(query, { regionCode = 'metro', priorityBounds = null, viewWindow, windowTypes, requestScope = 'map-search', requestVersion = 0, pageSize = 40, supplemental = [], supplementalSignature = '', categoryId, entityIds, excludedIds = [], rankContext, regionFilter } = {}) {
    cancel(requestScope);
    const previous = current.get(requestScope); if (previous) jobs.delete(previous.queryId);
    const allowedIds = Array.isArray(entityIds) ? [...new Set(entityIds)].sort() : undefined;
    const term = String(query).trim();
    const key = JSON.stringify([rankContext?.version, categoryId, term, regionCode, supplementalSignature || supplemental, allowedIds, excludedIds, regionFilter]);
    const cached = !windowTypes && completed.get(requestScope, key);
    const job = { queryId: `map-search:${++sequence}`, requestScope, requestVersion, query: String(query).trim(), regionCode, viewWindow, windowTypes, entityIds: allowedIds, priorityBounds: priorityBounds ? [...priorityBounds] : null,
      pageSize, controller: new AbortController(), complete: false, phase: 'priority', items: [], positions: [], ids: new Map(), entries: [], leading: [], previewOrder: [], exact: new Map(), published: new Map(), publishedPreviewCount: 0, lastPreviewAt: 0, sentFirst: false,
      near: 0, located: 0, unlocated: 0, boundaryCount: 0, displayAnchorCount: 0, regionCounts: {}, sourceCounts: {}, scanned: 0, scanMs: null, firstResultMs: null, priorityMs: null, started: performance.now() };
    job.hiddenAdult = regionFilter?.hideAdultPlaces ? row=>isAdultPlaceRow(row,regionFilter.adultTypeIds) : ()=>false;
    job.ranker = cached?.ranker || createPlaceRank(rankContext,query,categoryId);
    job.liveRank = Boolean(rankContext);
    job.viewCenter = viewWindow?.center || priorityBounds && [(priorityBounds[0]+priorityBounds[2])/2,(priorityBounds[1]+priorityBounds[3])/2];
    const ranker = job.ranker;
    const venueFirst=rankContext?.queryIntent?.venueFirst;
    job.order = createPagedPlaceOrder((a,b) => b.rank.stagePriority-a.rank.stagePriority || (venueFirst && a.rank.direct-b.rank.direct) || a.band-b.band || ranker.compare(a.rank,b.rank) || a.distance-b.distance || ranker.natural(a.rank,b.rank));
    jobs.set(job.queryId, job); current.set(requestScope, job);
    if(windowTypes && scanWindow) {
      counts.scanStarts++; job.started=performance.now();
      emit(job,'started',{query:job.query,region:regionCode,complete:false,total:null});
      windowSearch(job,{excludedIds,regionFilter},supplemental).catch(error=>{
        if(!job.controller.signal.aborted)emit(job,'error',{message:error.message});
      });
      return {queryId:job.queryId,requestVersion};
    }
    function rememberComplete() {
      const { items, positions, located, unlocated, boundaryCount, displayAnchorCount, regionCounts, sourceCounts,
        scanned, scanMs, ranker, priorityBounds, pageSize, order, leading, near } = job;
      completed.put(requestScope, key, { items, positions, located, unlocated, boundaryCount,
        displayAnchorCount, regionCounts, sourceCounts, scanned, scanMs, ranker, priorityBounds, viewWindow, pageSize, order, leading, near });
    }
    if (cached) {
      Object.assign(job, { items: cached.items, positions: cached.positions, located: cached.located, unlocated: cached.unlocated, boundaryCount: cached.boundaryCount, displayAnchorCount: cached.displayAnchorCount,
        regionCounts: cached.regionCounts, sourceCounts: cached.sourceCounts, scanned: cached.scanned, scanMs: cached.scanMs, complete: true, phase: 'complete', reusedCache: true });
      const sameView = job.pageSize === cached.pageSize && JSON.stringify(job.priorityBounds) === JSON.stringify(cached.priorityBounds)
        && JSON.stringify(viewWindow)===JSON.stringify(cached.viewWindow);
      counts.cacheReuses++;
      const publish = () => {
        if (job.controller.signal.aborted || current.get(requestScope) !== job) return;
        job.entries = []; job.complete = true; rememberComplete(); emit(job,'complete',snapshot(job));
      };
      if (sameView) {
        job.order = cached.order; job.leading = cached.leading; job.near = cached.near;
        queueMicrotask(publish);
      } else {
        job.complete = false;
        rebuildView(job).then(ok => { if (ok) publish(); }).catch(error => emit(job,'error',{message:error.message}));
      }
      return { queryId: job.queryId, requestVersion };
    }
    // LJ-MAP-STABLE-FIRST: visible matches can outrank an exact name outside the view.
    // Rank the full name search once. A unique ID or a proven category page can still arrive early.
    const allowPreview = job.allowPreview = !viewWindow || !job.liveRank || allowedIds?.length === 1;
    for (const item of supplemental) add(job, item);
    counts.scanStarts++; emit(job, 'started', { query: job.query, region: regionCode, complete: false, total: null });
    const started = performance.now(); job.started = started;
    if (allowPreview) {
      const stages = supplemental.filter(item => job.ranker.prepare(item).stagePriority);
      if (stages.length) previewExact(job, stages);
      publishPreview(job);
      previewExact(job, supplemental.filter(item => item.exactAuthorMatch || normalize(item.name) === normalize(job.query)));
    }
    Promise.resolve().then(async () => {
      if (job.controller.signal.aborted) return;
      let lastScanned = 0;
      const recordScanned = scanned => { job.scanned = scanned; counts.rowsScanned += scanned - lastScanned; lastScanned = scanned; };
      try {
        const result = await scan(job.query, { ...(categoryId ? {categoryId} : {}), regionCode, entityIds: job.entityIds, ...(excludedIds.length ? { excludedIds } : {}), signal: job.controller.signal,
          ...(allowPreview && {priorityBounds:job.priorityBounds,previewExact:true}),
          onBatch(batch, progress) {
            if (job.controller.signal.aborted) return;
            if (progress?.phase === 'exact-preview') { if (allowPreview) previewExact(job, batch); return; }
            if (progress) recordScanned(progress.scanned);
            for (const item of batch) add(job, item);
            if (!allowPreview) return;
            if(job.liveRank && job.phase==='remainder' && !job.published.size && job.items.length)emit(job,'first',snapshot(job));
            else publishPreview(job);
          },
          onProgress(progress) {
            if (job.controller.signal.aborted) return;
            recordScanned(progress.scanned);
            if (allowPreview) publishPreview(job);
            emit(job, 'progress', { scanned: job.scanned, ...visibleCounts(job), phase: job.phase, complete: false, total: null });
          },
          onPhase(phase) {
            if (!allowPreview || job.controller.signal.aborted || phase.phase !== 'priority') return;
            recordScanned(phase.scanned); job.priorityMs = performance.now() - started; job.phase = 'remainder';
            if (!publishPreview(job, true)) emit(job, 'first', snapshot(job));
          },
        });
        if (job.controller.signal.aborted) throw new DOMException('Search superseded', 'AbortError');
        recordScanned(result.scanned); job.scanMs = performance.now() - started; job.complete = true; job.phase = 'complete';
        if (!allowPreview) job.priorityMs = job.scanMs;
        finishDistrictOrder(job);
        if (!rankContext) {
          // Keep the provisional order for callers that use the original unranked search.
          for (const id of job.published.keys()) {
            const index = job.ids.get(id);
            if (index !== undefined) { job.leading.push(index); job.order.remove(job.entries[index]); }
          }
        }
        job.entries = []; job.ids.clear(); job.exact.clear(); job.published.clear(); counts.scanCompleted++;
        rememberComplete(); emit(job, 'complete', snapshot(job));
      } catch (error) { job.phase = error.name === 'AbortError' ? 'cancelled' : 'error'; emit(job, error.name === 'AbortError' ? 'aborted' : 'error', { message: error.name === 'AbortError' ? '旧查询已停止' : error.message }); }
    });
    return { queryId: job.queryId, requestVersion };
  }
  return { start, cancel,
    page(queryId, options = {}) { const job = jobs.get(queryId); if (!job) throw new Error('此查询已被新的搜索替换'); counts.pageRequests++; return job.windowPage ? job.windowPage(options) : snapshot(job, options.page, options.pageSize); },
    stats: () => ({ ...counts, ...completed.stats() }),
    clear() { for (const scope of current.keys()) cancel(scope); jobs.clear(); current.clear(); completed.clear(); },
  };
}
