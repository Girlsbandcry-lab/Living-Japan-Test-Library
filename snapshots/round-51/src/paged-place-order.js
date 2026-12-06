// LJ-R12-PAGED-ORDER: keep completed place rankings in small sorted blocks.
const maxBlockSize = 96;

function boundary(length, fallsBefore) {
  let low = 0, high = length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (fallsBefore(middle)) low = middle + 1;
    else high = middle;
  }
  return low;
}

function sliceIndex(value, length) {
  const index = Math.trunc(Number(value)) || 0;
  return index < 0 ? Math.max(length + index, 0) : Math.min(index, length);
}

export function createPagedPlaceOrder(compare) {
  const blocks = [];
  let size = 0, counts = [0];

  // The partial sums locate a page by row number without walking earlier blocks.
  function rebuildCounts() {
    counts = new Array(blocks.length + 1).fill(0);
    for (let i = 1; i < counts.length; i++) {
      counts[i] += blocks[i - 1].length;
      const parent = i + (i & -i);
      if (parent < counts.length) counts[parent] += counts[i];
    }
  }

  function adjustCount(blockIndex, delta) {
    for (let i = blockIndex + 1; i < counts.length; i += i & -i) counts[i] += delta;
  }

  function add(entry) {
    if (!size) {
      blocks.push([entry]);
      counts = [0, 1];
      size = 1;
      return;
    }
    const at = boundary(blocks.length, i => compare(blocks[i].at(-1), entry) <= 0);
    const blockIndex = Math.min(at, blocks.length - 1), block = blocks[blockIndex];
    const index = boundary(block.length, i => compare(block[i], entry) <= 0);
    block.splice(index, 0, entry);
    size++;
    if (block.length <= maxBlockSize) adjustCount(blockIndex, 1);
    else {
      blocks.splice(blockIndex + 1, 0, block.splice(Math.ceil(block.length / 2)));
      rebuildCounts();
    }
  }

  function findEntry(entry) {
    let i = boundary(blocks.length, j => compare(blocks[j].at(-1), entry) < 0);
    for (; i < blocks.length; i++) {
      const block = blocks[i];
      const start = boundary(block.length, j => compare(block[j], entry) < 0);
      for (let j = start; j < block.length; j++) {
        if (block[j] === entry) return {blockIndex: i, index: j};
        if (compare(block[j], entry) > 0) return null;
      }
    }
    return null;
  }

  function indexOf(entry) {
    const position = findEntry(entry);
    if (!position) return -1;
    let total = position.index;
    for (let i = position.blockIndex; i > 0; i -= i & -i) total += counts[i];
    return total;
  }

  function remove(entry) {
    const position = findEntry(entry);
    if (!position) return false;
    const i = position.blockIndex, block = blocks[i];
    block.splice(position.index, 1);
    size--;
    if (!block.length) {
      blocks.splice(i, 1);
      rebuildCounts();
    } else if (block.length < maxBlockSize / 4 && blocks.length > 1) {
      const left = blocks[i + 1] ? i : i - 1;
      if (blocks[left].length + blocks[left + 1].length <= maxBlockSize) {
        blocks[left].push(...blocks.splice(left + 1, 1)[0]);
        rebuildCounts();
      } else adjustCount(i, -1);
    } else adjustCount(i, -1);
    return true;
  }

  function slice(start = 0, end = size) {
    const from = sliceIndex(start, size), until = sliceIndex(end, size);
    if (from >= until) return [];
    let block = 0, preceding = 0;
    for (let step = 2 ** Math.floor(Math.log2(blocks.length)); step >= 1; step /= 2) {
      const next = block + step;
      if (next <= blocks.length && preceding + counts[next] <= from) {
        preceding += counts[next];
        block = next;
      }
    }
    const result = [];
    while (preceding < until) {
      const rows = blocks[block++];
      result.push(...rows.slice(Math.max(0, from - preceding), until - preceding));
      preceding += rows.length;
    }
    return result;
  }

  return {add, remove, indexOf, slice, get size() { return size; }};
}
