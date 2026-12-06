export function requestCache(entryLimit, rowLimit, countRows) {
  const entries = new Map();
  let rows = 0;
  return {
    peek: key => entries.get(key),
    get(key) {
      const value = entries.get(key);
      if (value === undefined) return undefined;
      entries.delete(key);
      entries.set(key, value);
      return value;
    },
    set(key, value) {
      const weight = countRows(value);
      if (weight > rowLimit) return;
      if (entries.has(key)) rows -= countRows(entries.get(key));
      entries.delete(key);
      entries.set(key, value);
      rows += weight;
      while (entries.size > entryLimit || rows > rowLimit) {
        const oldest = entries.keys().next().value;
        rows -= countRows(entries.get(oldest));
        entries.delete(oldest);
      }
    },
    clear() { entries.clear(); rows = 0; },
    stats: () => ({ entries: entries.size, rows }),
  };
}

// LJ-R27-SEARCH-REUSE: each search control remembers only completed results within its own row budget.
export function createCompletedSearchCache(countRows) {
  const scopes = new Map();
  return {
    get(scope, key) { return scopes.get(scope)?.get(key); },
    put(scope, key, result) {
      if (!scopes.has(scope)) scopes.set(scope, requestCache(3, 6000, countRows));
      scopes.get(scope).set(key, result);
    },
    stats() {
      let cachedQueries = 0, cachedRows = 0;
      for (const cache of scopes.values()) {
        const {entries, rows} = cache.stats();
        cachedQueries += entries;
        cachedRows += rows;
      }
      return {cachedQueries, cachedRows};
    },
    clear() { scopes.clear(); },
  };
}
