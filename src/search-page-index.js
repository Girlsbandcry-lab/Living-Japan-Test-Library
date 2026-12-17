// LJ-QUEUE-3.5.3: per-page Bloom filters rule out impossible text hits. The caller
// still checks the actual terms, classification and parent names before accepting a row.
const pageSize = 64, wordMask = 8191, startMask = 2047;
const startOffset = (wordMask+1)/32, stride = startOffset+(startMask+1)/32;

function gram(first,second=0) {
  const key = Math.imul(first,0x9e3779b1) ^ Math.imul(second,0x85ebca77);
  return Math.imul(key ^ (key >>> 16),0x7feb352d);
}

function mark(bits,offset,mask,key) {
  const a = key & mask, b = (key >>> 16) & mask;
  bits[offset+(a>>>5)] |= 1 << (a&31);
  bits[offset+(b>>>5)] |= 1 << (b&31);
}

function possible(bits,offset,mask,key) {
  const a = key & mask, b = (key >>> 16) & mask;
  return (bits[offset+(a>>>5)] & (1 << (a&31))) && (bits[offset+(b>>>5)] & (1 << (b&31)));
}

export function createSearchPageIndex(rows) {
  const pageCount = Math.ceil(rows.length/pageSize);
  const bits = new Uint32Array(pageCount*stride), types = new Map(), large = new Set();
  for (let i=0; i<rows.length; i++) {
    const row = rows[i], page = Math.floor(i/pageSize), offset = page*stride;
    if (row.type) {
      let hits = types.get(row.type);
      if (!hits) types.set(row.type,hits=[]);
      if (hits.at(-1) !== page) hits.push(page);
    }
    if (row.livingAreaRole === 'large') large.add(page);
    for (const field of row.fields) {
      if (!field.length) continue;
      mark(bits,offset+startOffset,startMask,gram(field.charCodeAt(0)));
      if (field.length>1) mark(bits,offset+startOffset,startMask,gram(field.charCodeAt(0),field.charCodeAt(1)));
      for (let j=0; j<field.length; j++) {
        const ch = field.charCodeAt(j);
        mark(bits,offset,wordMask,gram(ch));
        if (j+1<field.length) mark(bits,offset,wordMask,gram(ch,field.charCodeAt(j+1)));
        if (field[j+1]===' ' && j+2<field.length) mark(bits,offset,wordMask,gram(ch,field.charCodeAt(j+2)));
      }
    }
  }
  return function* candidates({tokens,typeMatches,manual=false}) {
    const pages = manual ? new Set() : new Set(large), words = [], starts = [];
    if (typeMatches) for (const [type,ids] of types) if (typeMatches(type)) for (const page of ids) pages.add(page);
    // Category hits can supply any one of the fragments. Other pages must
    // contain the beginning of each entire fragment, in any field.
    if (manual) {
      for (const token of tokens) words.push(gram(token.charCodeAt(0),token.length>1 ? token.charCodeAt(1) : 0));
    }
    // Use the same UTF-16 offsets as canMatchOwn, including any parent/name boundary.
    else for (const token of tokens) for (let i=0; i<token.length; i++) {
      const key = gram(token.charCodeAt(i),i+1<token.length ? token.charCodeAt(i+1) : 0);
      (i ? starts : words).push(key);
    }
    for (let page=0; page<pageCount; page++) {
      const offset = page*stride;
      if (!pages.has(page)) {
        const textHit = manual ? words.every(key=>possible(bits,offset,wordMask,key))
          : words.some(key=>possible(bits,offset,wordMask,key)) || starts.some(key=>possible(bits,offset+startOffset,startMask,key));
        if (!textHit) continue;
      }
      const end = Math.min((page+1)*pageSize,rows.length);
      for (let i=page*pageSize; i<end; i++) yield rows[i];
    }
  };
}
