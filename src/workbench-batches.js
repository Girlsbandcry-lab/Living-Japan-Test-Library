import {cleanLabelField} from './workbench-protocol.js';

export const WORKBENCH_BATCH_SIZES = [1,3,5,8,12];
export const MAX_WORKBENCH_BATCH = 64;
export function workbenchBatchSize(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? Math.min(n, MAX_WORKBENCH_BATCH) : 3;
}

export function workbenchBatchTimeout(count, baseSeconds = 300) {
  return Math.min(86400, (Number(baseSeconds) || 300) + (workbenchBatchSize(count) - 1) * 45);
}

// LJ-Q53-BATCH-TARGETS: reconcile each closed block before completing its originating task.
export function matchWorkbenchBatch(rows, parsed) {
  const items = [], warnings = [], seen = new Set(), finished = new Set();
  const name = value => cleanLabelField(value).normalize('NFKC').toLowerCase();
  for (const item of parsed) {
    const named = rows.filter(row => row.kind === item.kind && name(row.name) === name(item.name));
    const candidates = item.taskId ? rows.filter(row => row.id === item.taskId) : named;
    const row = candidates.length === 1 ? candidates[0] : null;
    const extraSlice = row?.kind === 'PLACE' && row.targetRef && item.kind === 'SLICE';
    if (!row || (row.kind !== item.kind && !extraSlice) || (named.length && !named.includes(row))
      || (row.targetRef && item.targetRef && row.targetRef !== item.targetRef)) {
      warnings.push(`「${item.name}」未能与本批目标核对，已保留原清单进度。`);
      continue;
    }
    const signature = JSON.stringify([row.id, item.kind, item.kind === 'SLICE' ? name(item.name) : '']);
    if (seen.has(signature)) continue;
    seen.add(signature);
    items.push({...item,taskId:row.id,...(row.targetRef && {targetRef:row.targetRef})});
    if (!extraSlice) finished.add(row);
  }
  for (const row of finished) row.done = true;
  return {items,warnings};
}
