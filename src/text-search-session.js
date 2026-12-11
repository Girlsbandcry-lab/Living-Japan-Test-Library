import {matchesRegionFilter} from './region-browse-order.js';
import { normalizeSearchText as normalize } from './search-text.js';
import {createPlaceRank} from './place-ranking.js';
import {createPagedPlaceOrder} from './paged-place-order.js';
import {createCompletedSearchCache} from './request-cache.js';
const pageLength = value => Math.max(1, Math.min(500, Math.floor(Number(value) || 48)));

// Complete text results have their own ordering, cancellation and page cache.
export function createTextSearchSession({ scan, formatItem = item => item, onUpdate = () => {} }) {
  let sequence = 0;
  const jobs = new Map(), current = new Map(), completed = createCompletedSearchCache(result => result.order.size);
  const counts = { scanStarts: 0, scanCompleted: 0, activeCancels: 0, cacheReuses: 0, pageRequests: 0, rowsScanned: 0 };
  const isCurrent = job => current.get(job.requestScope) === job && !job.controller.signal.aborted;
  function snapshot(job, page = 0, pageSize = job.pageSize) {
    const size = pageLength(pageSize), total = job.order.size, pages = Math.max(1, Math.ceil(total / size));
    const number = Math.max(0, Math.min(pages - 1, Math.floor(Number(page) || 0)));
    return { queryId: job.queryId, requestVersion: job.requestVersion, query: job.query, regionCode: job.regionCode,
      complete: true, total, page: number, pages, pageSize: size,
      items: job.order.slice(number * size, (number + 1) * size).map(entry => formatItem(entry.item)),
      scanned: job.scanned, reusedCache: Boolean(job.reusedCache) };
  }
  function emit(job, type, result) {
    if (isCurrent(job)) onUpdate({ queryId: job.queryId, requestScope: job.requestScope, requestVersion: job.requestVersion, type, result });
  }

  function cancel(scope = 'text-search') {
    const job = current.get(scope);
    if (job && !job.controller.signal.aborted) {
      job.controller.abort();
      if (!job.complete) counts.activeCancels++;
    }
  }
  function start(query, { regionCode = 'metro', requestScope = 'text-search', requestVersion = 0, pageSize = 48,
    categoryId, entityIds, directoryId, directoryPaths, regionFilter, supplemental = [], supplementalSignature = '', excludedIds = [], rankContext = {} } = {}) {
    cancel(requestScope);
    const previous = current.get(requestScope); if (previous) jobs.delete(previous.queryId);
    const allowedIds = Array.isArray(entityIds) ? [...new Set(entityIds)].sort() : undefined;
    const allowed = allowedIds && new Set(allowedIds);
    const paths = Array.isArray(directoryPaths) ? [...new Set(directoryPaths)].sort() : undefined;
    const key = JSON.stringify([rankContext.version, rankContext.placePicker, categoryId, String(query || '').trim(), regionCode,
      directoryId, allowedIds, paths, regionFilter, supplementalSignature || supplemental, excludedIds]);
    const job = { queryId: `text-search:${++sequence}`, query: String(query || '').trim(), regionCode, requestScope, requestVersion,
      pageSize: pageLength(pageSize), controller: new AbortController(), scanned: 0, complete: false };
    jobs.set(job.queryId, job); current.set(requestScope, job);
    const cached = completed.get(requestScope, key);
    if (cached) {
      Object.assign(job, { order: cached.order, scanned: cached.scanned, complete: true, reusedCache: true });
      counts.cacheReuses++;
      queueMicrotask(() => { if (isCurrent(job)) emit(job, 'complete', snapshot(job)); });
      return { queryId: job.queryId, requestVersion };
    }
    const ranker = createPlaceRank(rankContext, query, categoryId);
    const compare = (a,b) => ranker.compare(a.rank,b.rank) || ranker.natural(a.rank,b.rank);
    job.order = createPagedPlaceOrder(compare);
    const seen = new Set(), representatives = new Map();
    let hasLocalStation = false;
    const visible = item => !regionFilter || matchesRegionFilter(item, regionFilter, ranker.prepare(item).word === 0);
    const add = item => {
      if (seen.has(item.id) || !visible(item)) return;
      seen.add(item.id);
      const entry={item,rank:ranker.prepare(item)};
      job.order.add(entry);
      if(rankContext.placePicker){
        if(entry.rank.stationName)hasLocalStation=true;
        const role=entry.rank.pickerRole, previous=representatives.get(role);
        if(role && (!previous || (entry.rank.pickerSize-previous.rank.pickerSize || compare(entry,previous))<0))representatives.set(role,entry);
      }
    };
    for (const item of supplemental) if (!allowed || allowed.has(item.id)) add(item);
    const earlyRows = new Set(), earlyOrder = createPagedPlaceOrder(compare);
    const preview = items => {
      const before = earlyRows.size;
      for (const item of items) {
        if (earlyRows.size >= job.pageSize) break;
        if (earlyRows.has(item.id) || !visible(item)) continue;
        earlyRows.add(item.id); earlyOrder.add({item,rank:ranker.prepare(item)});
      }
      if (before === earlyRows.size) return;
      emit(job, 'first', { queryId: job.queryId, requestVersion, query: job.query, regionCode, complete: false, total: null,
        page: 0, pages: null, pageSize: job.pageSize, items: earlyOrder.slice(0,job.pageSize).map(entry => formatItem(entry.item)) });
    };
    preview(supplemental.filter(item => seen.has(item.id) && (ranker.prepare(item).stagePriority || item.exactAuthorMatch || normalize(item.name) === normalize(job.query))));
    const recordScanned = value => {
      const next = Math.max(job.scanned, Number(value) || 0);
      counts.rowsScanned += next - job.scanned; job.scanned = next;
    };
    Promise.resolve().then(async () => {
      if (!isCurrent(job)) return;
      counts.scanStarts++;
      try {
        const result = await scan(job.query, { ...(categoryId ? {categoryId} : {}), regionCode, entityIds: allowedIds, ...(paths ? { directoryPaths: paths } : {}), ...(excludedIds.length ? { excludedIds } : {}), signal: job.controller.signal,
          onBatch(batch, progress) {
            if (!isCurrent(job)) return;
            if (progress?.phase === 'exact-preview') { preview(batch); return; }
            recordScanned(progress?.scanned);
            for (const item of batch) add(item);
            if (!earlyRows.size && progress?.phase === 'remainder') preview(batch);
          } });
        if (!isCurrent(job)) return;
        recordScanned(result?.scanned);
        if(hasLocalStation){
          // Lift one actual district and landmark beside its station, using the entire completed search.
          for(const [role,entry] of representatives){
            job.order.remove(entry);
            entry.rank={...entry.rank,pickerLead:role==='area' ? 0 : 1};
            job.order.add(entry);
          }
        }
        job.complete = true; counts.scanCompleted++;
        completed.put(requestScope, key, { order: job.order, scanned: job.scanned });
        emit(job, 'complete', snapshot(job));
      } catch (error) {
        if (error.name !== 'AbortError') emit(job, 'error', { message: error.message });
      }
    });
    return { queryId: job.queryId, requestVersion };
  }
  return { start, cancel,
    page(queryId, options = {}) {
      const job = jobs.get(queryId);
      if (!job || !job.complete && !isCurrent(job)) throw new Error('此查询已取消或被新的搜索替换');
      if (!job.complete) throw new Error('此查询尚未完成');
      counts.pageRequests++; return snapshot(job, options.page, options.pageSize);
    },
    stats: () => ({ ...counts, ...completed.stats() }),
    clear() { for (const scope of current.keys()) cancel(scope); jobs.clear(); current.clear(); completed.clear(); },
  };
}
