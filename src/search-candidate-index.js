import { packSha256 } from './region-pack-resources.js';
import {matchesWholeField} from './search-text.js';

export async function searchPresentationKey({stationNames = {}, placeMetadata = {}, metroNames = {}} = {}) {
  return packSha256(new TextEncoder().encode(JSON.stringify([stationNames, placeMetadata, metroNames])));
}

export async function searchVocabularyKey(index, lightParts) {
  const rules = index.canonicalPlaces || {};
  // The catalog attaches a computed label path when it opens. It is not a source search field.
  const admin = (index.adminNodes || []).map(({_labelPath, ...source}) => source);
  const sources = [admin, rules.categories || [], rules.geographicIndex?.parts || [],
    lightParts.map(({path, sha256, count}) => [path, sha256, count])];
  return packSha256(new TextEncoder().encode(JSON.stringify(sources)));
}

const separator = '\t';
export function packSearchFields(fields) {
  return separator + fields.join(separator) + separator;
}

// The full matcher allows the start of a query to end a parent field and the remainder to start an own field.
function contextTests(tokens, context) {
  return tokens.map(token => {
    const suffixes = [];
    for (let cut = 1; cut < token.length; cut++) {
      if (context.includes(token.slice(0, cut) + separator)) suffixes.push(separator + token.slice(cut));
    }
    return { token, parent: context.includes(token), suffixes };
  });
}

function candidate(own, tests) {
  let touchesOwn = false;
  for (const test of tests) {
    if (own.includes(test.token) || test.suffixes.some(suffix => own.includes(suffix))) touchesOwn = true;
    else if (!test.parent) return false;
  }
  return touchesOwn;
}

function check(signal) {
  if (signal?.aborted) throw new DOMException('Search superseded', 'AbortError');
}

export function createSearchCandidateLookup({spec, read, lightParts, presentationKey, index}) {
  const parts = new Map(lightParts.map(part => [part.path, part]));
  let keyPromise, vocabularyPromise, epoch = 0;
  const cache = new Map(), loading = new Map();
  let cachedBytes = 0;

  async function load(shard) {
    if (cache.has(shard.path)) {
      const value = cache.get(shard.path);
      cache.delete(shard.path); cache.set(shard.path, value);
      return value.data;
    }
    const loadEpoch = epoch;
    if (!loading.has(shard.path)) loading.set(shard.path, read(shard.path).then(data => {
      if (data.version !== 1 || !Array.isArray(data.parts) || !Array.isArray(data.contexts) ||
          !data.contexts.every(context => typeof context === 'string')) throw Error('搜索分片格式无效');
      const byPath = new Map(data.parts.map(part => [part.path, part]));
      if (loadEpoch !== epoch) return {byPath, contexts:data.contexts};
      cache.set(shard.path, {data: {byPath, contexts:data.contexts}, bytes:shard.jsonBytes});
      cachedBytes += shard.jsonBytes;
      while (cachedBytes > 64 * 1024 * 1024 && cache.size > 1) {
        const oldest = cache.keys().next().value;
        cachedBytes -= cache.get(oldest).bytes; cache.delete(oldest);
      }
      return {byPath, contexts:data.contexts};
    }).finally(() => { if (loadEpoch === epoch) loading.delete(shard.path); }));
    return loading.get(shard.path);
  }

async function lookup(tokens, {signal, paths, expandedFields = false, tokenCoverage,manual=false} = {}) {
    const result = new Map();
    if (spec?.version !== 1 || !Array.isArray(spec.parts) || !tokens.length ||
        tokens.some(token => token.length > 256)) return result;
    check(signal);
    keyPromise ||= Promise.resolve().then(() => typeof presentationKey === 'function' ? presentationKey() : presentationKey);
    if (await keyPromise !== spec.presentationKey) return result;
    if (!index || !spec.vocabularyKey) return result;
    vocabularyPromise ||= searchVocabularyKey(index, lightParts);
    if (await vocabularyPromise !== spec.vocabularyKey) return result;
    const covered = descriptor => {
      const part = parts.get(descriptor.path);
      return part && part.sha256 === descriptor.sha256 && part.count === descriptor.count && (!paths || paths.has(part.path));
    };
    const ordered = [...spec.parts.filter(shard => cache.has(shard.path)), ...spec.parts.filter(shard => !cache.has(shard.path))];
    let nextYield = performance.now() + 12;
    for (const shard of ordered) {
      check(signal);
      const wanted = shard.catalogs.filter(covered);
      if (!wanted.length) continue;
      let data;
      try { data = await load(shard); } catch (error) {
        check(signal); console.warn('[活点地图] 搜索分片未能读取，改用原地区目录。', shard.path, error);
        continue;
      }
      check(signal);
      const tests = new Map();
      const suffixByToken = expandedFields && !manual ? tokens.map(token=>
        Array.from({length:token.length-1}, (_,i)=>separator+token.slice(i+1))) : [];
      for (const descriptor of wanted) {
        const part = data.byPath.get(descriptor.path);
        if (!part || !Array.isArray(part.own) || !Array.isArray(part.contextIds) ||
            part.own.length !== descriptor.count || part.contextIds.length !== descriptor.count) continue;
        const hits = new Set(), possible=tokenCoverage && tokens.map(()=>false);
        let valid = true;
        for (let row = 0; row < part.own.length; row++) {
          const group = part.contextIds[row];
          if (typeof part.own[row] !== 'string' || !Number.isInteger(group) || typeof data.contexts[group] !== 'string') { valid = false; break; }
          const own=part.own[row];
          if(manual){
            if(tokens.some(token=>own.includes(token) || own.includes(' ') &&
              own.split(separator).some(field=>matchesWholeField(field,token))))hits.add(row);
          }else if(expandedFields){
            let matched=false;
            for(let i=0;i<tokens.length;i++){
              if(own.includes(tokens[i]) || suffixByToken[i].some(s=>own.includes(s))){
                matched=true;if(possible)possible[i]=true;
              }
            }
            if(matched)hits.add(row);
          }else{
            if(!tests.has(group))tests.set(group,contextTests(tokens,data.contexts[group]));
            if(candidate(own,tests.get(group)))hits.add(row);
          }
        }
        if (valid) {result.set(descriptor.path,hits);if(possible)tokenCoverage.set(descriptor.path,possible);}
      }
      // Give queued map edits and replacement queries a chance to cancel even on a warm index.
      if (performance.now() >= nextYield) {
        await new Promise(resolve => setTimeout(resolve, 0));
        nextYield = performance.now() + 12;
      }
    }
    check(signal);
    return result;
  }
  lookup.clear = () => { epoch++; cache.clear(); loading.clear(); cachedBytes = 0; };
  return lookup;
}
