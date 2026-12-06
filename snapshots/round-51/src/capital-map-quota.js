// LJ-R26-QUADTREE: every cell has the same world origin and divides into four when its pitch halves.
export function capitalQuotaPitch(scale) {
  const near = Math.max(0, Math.min(1, Math.log2(scale / 5.2) / Math.log2(18 / 5.2)));
  const targetPixels = 160 - 70 * near;
  return 2 ** Math.round(Math.log2(targetPixels / scale));
}

const overviewQuotas = {2: 1, 3: 2, 4: 3};
const regionalQuotas = {2: 2, 3: 4, 4: 6};

const countOnly = /^(?:[·・･•]\s*(?:[0-9０-９]+|[NＮ])\s*[处處]\s*)+$/iu;
export function capitalMapBaseName(row) {
  for (const value of [row?.name,row?.n]) {
    if (typeof value !== 'string') continue;
    const name = value.trim();
    if (name && !countOnly.test(name)) return name;
  }
  return '';
}

function comparePlaces(a, b) {
  return b.rank - a.rank || (b.childCount || 0) - (a.childCount || 0) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

// A parent shares its capacity across its four children. An isolated place only competes locally.
// A failed icon or name collision consumes neither the child's slot nor the parent's slot.
export function fillCapitalMapQuota(candidates, scale, maxLayer, place, occupied = []) {
  const pitch = capitalQuotaPitch(scale);
  const quotas = scale < .85 ? overviewQuotas : regionalQuotas;
  const keyOf = (row, size) => Math.floor(row.x / size) + ',' + Math.floor(row.y / size);
  const broad = scale >= 0.45 && scale < 5.2;
  const lastLayer = broad ? Math.min(4,maxLayer) : Math.min(3,maxLayer);
  const counts = new Map(), parentCounts = new Map();
  const inherited = new Set(), selectedParents = new Set(), placed = new Map();
  // LJ-R47-RETAINED-QUOTA: only real higher-ranked winners can lend the child one place.
  const floorRanks=new Map(), pendingRetention=new Set(), retainedByCell=new Map(), deferred=new Map();
  if (quotas[3]>=4) for (const row of candidates) {
    if (!(row.rank>=500 && row.retainedLayer && capitalMapBaseName(row))) continue;
    const key=keyOf(row,pitch);
    if (!retainedByCell.has(key)) retainedByCell.set(key,[]);
    retainedByCell.get(key).push(row);
  }
  function occupy(book, key, layer, rank) {
    let slots = book.get(key);
    if (!slots) { slots = [0,0,0,0,0]; book.set(key,slots); }
    let floor;
    if (book===counts && retainedByCell.has(key)) {
      floor=floorRanks.get(key);
      if (!floor) {floor=Array(5).fill(Infinity);floorRanks.set(key,floor);}
    }
    for (let level=layer;level<=lastLayer;level++) {
      slots[level]++;
      if (floor) floor[level]=Math.min(floor[level],rank ?? -Infinity);
    }
    if (floor && layer===2 && slots[2]===quotas[2]) {
      for(const row of retainedByCell.get(key)) if (floor[2]>row.rank) pendingRetention.add(row);
    }
  }
  function hasRoom(book,key,layer,multiplier,borrower) {
    const slots = book.get(key);
    if (!slots) return true;
    for (let level=layer;level<=lastLayer;level++) {
      if (slots[level]<multiplier*quotas[level]) continue;
      if (!(borrower && layer>=3 && quotas[level]>=4 && slots[level]===quotas[level] &&
        borrower.retainedLayer && borrower.rank>=500 && floorRanks.get(key)?.[level]>borrower.rank)) return false;
    }
    return true;
  }
  const railCells = new Set(), railParents = new Map();
  for (const row of occupied) {
    const key = keyOf(row,pitch), parent = keyOf(row,2*pitch);
    if (inherited.has(row.id)) continue;
    if (row.retainedLayer) {
      const layer = row.retainedLayer;
      if (layer<2 || layer>lastLayer) continue;
      occupy(counts,key,layer,row.rank);
      occupy(parentCounts,parent,layer);
      placed.set(row.id,layer);
      if (layer===3) selectedParents.add(parent);
    } else if (!railCells.has(key)) {
      railCells.add(key);
      // LJ-R47-QUOTA: rail still occupies the finer layers, with one stage slot left for a place.
      occupy(counts,key,quotas[2] > 1 ? 2 : 3);
      const hubs = railParents.get(parent) || 0;
      if (hubs<2) {
        railParents.set(parent,hubs+1);
        occupy(parentCounts,parent,hubs < 2*quotas[2]-1 ? 2 : 3);
      }
    }
    inherited.add(row.id);
  }

  const ranked = candidates.filter(capitalMapBaseName).sort(comparePlaces);
  // LJ-R29-CIVIC-VACANCY: a neighbourhood hall can stand alone, after the cell's stronger destinations.
  const emptyDetail = ranked.filter(row => row.emptyDetail), strongestInCell = new Map();
  if (emptyDetail.length && lastLayer >= 3) for (const row of ranked) {
    const key = keyOf(row,pitch);
    if (!strongestInCell.has(key)) strongestInCell.set(key,row.rank);
  }
  const waiting = new Set(), rejected=new Set(), parentPools=new Map();
  for (const rows of retainedByCell.values()) parentPools.set(keyOf(rows[0],2*pitch),[]);
  for (const row of ranked) if (row.layer<=3 && row.rank>500) parentPools.get(keyOf(row,2*pitch))?.push(row);
  // Stage precedes selection. Hold only the stage seat that could exhaust the parent's finer budget.
  function needsParentSeat(row,parent) {
    const claims=new Map();
    for(const old of pendingRetention) {
      if (keyOf(old,2*pitch)!==parent || old.id===row.id || old.rank<row.rank ||
          old.rank===row.rank && row.retainedLayer) continue;
      if (!claims.has(old.rank)) claims.set(old.rank,new Set());
      claims.get(old.rank).add(keyOf(old,pitch));
    }
    if (!claims.size) return false;
    const slots=book=>book?.[lastLayer===2 ? 2 : 3]||0;
    const used=slots(parentCounts.get(parent));
    for(const [rank,cells] of claims) {
      const stronger=new Map();
      for(const other of parentPools.get(parent)) {
        if (other.rank<=rank || placed.has(other.id) || inherited.has(other.id) || rejected.has(other.id)) continue;
        const cell=keyOf(other,pitch);
        stronger.set(cell,(stronger.get(cell)||0)+1);
      }
      let demand=used;
      for(const [cell,total] of stronger) demand+=Math.min(total,Math.max(0,quotas[3]-slots(counts.get(cell))));
      let loans=0;
      for(const cell of cells) if (slots(counts.get(cell))+(stronger.get(cell)||0)>=quotas[3]) loans++;
      if(loans && demand+loans>=2*quotas[3])return true;
    }
    return false;
  }
  const hasRetained = ranked.some(row => row.retainedLayer);
  for (let layer = 2; layer <= lastLayer; layer++) {
    // LJ-R27-CELL-SATURATION: an empty but physically blocked cell also has a finite trial budget.
    const misses = new Map();
    let offers = ranked.filter(row => row.layer===layer || waiting.has(row.id));
    const retainedHere=row=>row.rank>=300 && (row.retainedLayer===layer || pendingRetention.has(row) ||
      row.layer===layer && row.retainedLayer>0 && row.retainedLayer<=lastLayer);
    if (hasRetained) offers.sort((a,b) => b.rank-a.rank || Number(retainedHere(b))-Number(retainedHere(a)) || comparePlaces(a,b));
    if (layer===3) {
      offers = [...offers.filter(row=>!row.detailReserve && !row.emptyDetail), ...offers.filter(row=>row.detailReserve), ...emptyDetail];
    }
    for (const row of offers) {
      if (inherited.has(row.id) || placed.has(row.id)) continue;
      const key = keyOf(row, pitch), parent = keyOf(row, 2 * pitch);
      if (layer===3 && row.emptyDetail && (counts.has(key) || strongestInCell.get(key)>row.rank)) continue;
      if (row.rank < 500 && !retainedHere(row) && misses.get(key) >= 3) {
        if (layer < lastLayer) waiting.add(row.id);
        continue;
      }
      if (layer===3 && broad && row.detailReserve && selectedParents.has(parent)) {
        waiting.add(row.id);
        continue;
      }
      if (!hasRoom(counts,key,layer,1,row) || !hasRoom(parentCounts,parent,layer,2)) {
        if (layer>=3) pendingRetention.delete(row);
        if (layer < lastLayer) waiting.add(row.id);
        continue;
      }
      if (layer===2 && pendingRetention.size && needsParentSeat(row,parent)) {
        deferred.set(row.id,2);
        if (layer<lastLayer) waiting.add(row.id);
        continue;
      }
      const earlier=deferred.get(row.id);
      const drawLayer=earlier && hasRoom(counts,key,earlier,1) && hasRoom(parentCounts,parent,earlier,2) ? earlier : layer;
      const result=place(row,drawLayer,pendingRetention);
      if (result==='retention') {
        deferred.set(row.id,drawLayer);
        if (layer<lastLayer) waiting.add(row.id);
        continue;
      }
      pendingRetention.delete(row);
      if (result!==true) {
        misses.set(key,(misses.get(key) || 0)+1);
        // An occupied icon footprint never clears as more marks arrive. Text reservations can.
        if (layer < lastLayer && result==='reserved') waiting.add(row.id);
        else {waiting.delete(row.id);if (row.rank>500 && parentPools.has(parent)) rejected.add(row.id);}
        continue;
      }
      misses.delete(key);
      occupy(counts,key,drawLayer,row.rank);
      occupy(parentCounts,parent,drawLayer);
      if (drawLayer===3) selectedParents.add(parent);
      placed.set(row.id,drawLayer);
    }
  }
  return placed;
}
