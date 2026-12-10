// LJ-QUEUE-3.5.3: index short grams by page to bound memory for national vocabularies.
export function createSearchPageIndex(rows) {
  const words = new Map(), beginnings = new Map(), types = new Map(), large = new Set();
  const pageSize = 64;
  function add(map,key,page) {
    let hits = map.get(key);
    if (!hits) map.set(key,hits=[]);
    if (hits.at(-1) !== page) hits.push(page);
  }
  for (let i=0; i<rows.length; i++) {
    const row = rows[i], page = Math.floor(i / pageSize);
    if (row.type) add(types,row.type,page);
    if (row.livingAreaRole === 'large') large.add(page);
    for (const field of row.fields) {
      const chars = Array.from(field);
      if (!chars.length) continue;
      add(beginnings,chars[0],page);
      if (chars.length > 1) add(beginnings,chars[0]+chars[1],page);
      for (let pos=0; pos<chars.length; pos++) {
        add(words,chars[pos],page);
        if (pos+1 < chars.length) add(words,chars[pos]+chars[pos+1],page);
      }
    }
  }
  return function* candidates({tokens,typeMatches}) {
    const pages = new Set(large);
    const include = list => { for (const page of list || []) pages.add(page); };
    for (const token of tokens) {
      const chars=Array.from(token);
      include(words.get(chars.slice(0,2).join('')));
      // A query can cross the real parent/name boundary at any suffix of its token.
      for(let i=1;i<chars.length;i++) include(beginnings.get(chars.slice(i,i+2).join('')));
    }
    if (typeMatches) for (const [type,ids] of types) if (typeMatches(type)) include(ids);
    for (const page of [...pages].sort((a,b)=>a-b)) {
      const end=Math.min((page+1)*pageSize,rows.length);
      for(let i=page*pageSize;i<end;i++) yield rows[i];
    }
  };
}
