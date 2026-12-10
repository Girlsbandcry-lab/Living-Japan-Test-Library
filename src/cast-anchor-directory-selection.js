import {estimateEntryTokens} from './cast-character-reader.js';
import {foldSmartKey} from './smart-name-folding.js';

function bucket(map, key, create) {
  if (!map.has(key)) map.set(key,create());
  return map.get(key);
}

function* roundRobin(groups) {
  let active = Array.from(groups, group=>group[Symbol.iterator]());
  while (active.length) {
    const next = [];
    for (const iter of active) {
      const step = iter.next();
      if (!step.done) {
        yield step.value;
        next.push(iter);
      }
    }
    active = next;
  }
}

function* categoryRows(bySubzone, sample) {
  const lists = [...bySubzone.values()];
  const count = lists.reduce((n,rows)=>n+rows.length,0);
  // In broad searches each category gets representatives; large categories can contribute more examples.
  const limit = sample ? Math.ceil(Math.sqrt(count)) : count;
  let used = 0;
  for (const row of roundRobin(lists.map(rows=>rows.sort((a,b)=>Number(!!b.summary)-Number(!!a.summary))))) {
    if (used++ >= limit) return;
    yield row;
  }
}

// LJ-4.3-ANCHOR-SELECTION: select complete records across areas, business types and neighborhoods.
export function selectAnchorDirectoryRows(groups, {hintText='', maxTokenBudget, areaCount} = {}) {
  const sample = (areaCount ?? new Set(groups.map(group=>group.areaKey)).size) >= 4;
  const hint = foldSmartKey(hintText,{compactSpaces:true});
  const named = row => {
    if (!hint) return false;
    const name = foldSmartKey(row.name,{compactSpaces:true});
    return name.length >= 2 && hint.includes(name);
  };
  if (!sample && !Number.isFinite(maxTokenBudget)) {
    const rows = groups.flatMap(group=>group.rows);
    return new Set([...rows.filter(named),...rows]);
  }
  const areas = new Map(), selected = new Set(), represented = new Set();
  const cost = row=>estimateEntryTokens([row.name,row.category,row.summary].join(' | '))+6;
  let used = 0;
  for (const group of groups) {
    const sectors = bucket(areas,group.areaKey,()=>new Map());
    for (const row of group.rows) {
      if (named(row)) {
        selected.add(row);
        represented.add(group.areaKey);
        used += cost(row);
        continue;
      }
      const types = bucket(sectors,row.sector || row.category,()=>new Map());
      const bySubzone = bucket(types,row.categoryId || row.category,()=>new Map());
      bucket(bySubzone,group,()=>[]).push(row);
    }
  }
  const limit = Number.isFinite(maxTokenBudget) ? Math.max(0,maxTokenBudget) : Infinity;
  const byArea = [];
  for (const [key,sectors] of areas) {
    const bySector = [...sectors.values()].map(types=>roundRobin([...types.values()].map(subzones=>categoryRows(subzones,sample))));
    byArea.push((function* () {
      for (const row of roundRobin(bySector)) yield [key,row];
    })());
  }
  for (const [key,row] of roundRobin(byArea)) {
    const weight = cost(row);
    if (represented.has(key) && used + weight > limit) continue;
    represented.add(key);
    selected.add(row);
    used += weight;
  }
  return selected;
}
