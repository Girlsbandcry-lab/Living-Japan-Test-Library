import { isMainStoryTimeRule } from './sub-api-worldbook-sources.js';
export const isDatabaseRecap = entry => /(?:TavernDB-ACU-OutlineTable|TavernDB-ACU-CustomExport-(?:纪要索引|纪要表|纪事表|总结表|大总结表|总体大纲)|(?:小?总结条目)\d+)$/u.test(entry?.comment || '');
// LJ-R62-CALIBRATION: carry only the host's activated character entries through its final template pass.
export function createCalibrationFrame() {
  const token = Array.from(crypto.getRandomValues(new Uint32Array(3)), n => n.toString(16).padStart(8, '0')).join('');
  const prefix = '⟦LJ' + token + ':';
  const anchor = prefix + 'scene⟧';
  const sources = new Map();
  const marked = new Map();
  const confirmed = new Set();
  const entryKey = entry => JSON.stringify([entry.world, entry.uid]);
  const pattern = new RegExp(prefix + '(\\d+)⟧([\\s\\S]*?)' + prefix + '/\\1⟧', 'gu');
  const leftover = new RegExp(prefix + '/?\\d+⟧', 'gu');
  return {
    anchor,
    rememberSources({characterLore = [], globalLore = [], chatLore = []}, boundBooks = []) {
      const remember = (entry, bound) => {
        if (isMainStoryTimeRule(entry)) return;
        const recap = isDatabaseRecap(entry);
        if (bound || recap) sources.set(entryKey(entry), {title:entry.comment || '', recap});
      };
      characterLore.forEach(entry => remember(entry, true));
      globalLore.forEach(entry => remember(entry, boundBooks.includes(entry.world)));
      chatLore.forEach(entry => remember(entry, boundBooks.includes(entry.world)));
    },
    markFinalScan(scan) {
      if (scan.state?.next !== 0 || !(scan.activated?.entries instanceof Map)) return;
      // Clone the final selection. Keep source books, activation matching and entry budgets untouched.
      for (const [key, entry] of scan.activated.entries) {
        const id = entryKey(entry);
        if (!sources.has(id) || !entry.content?.trim() || entry.content.includes(prefix) || marked.has(id)) continue;
        const index = marked.size;
        marked.set(id, {index, world:entry.world, uid:entry.uid, ...sources.get(id)});
        scan.activated.entries.set(key, {...entry, content:prefix + index + '⟧' + entry.content + prefix + '/' + index + '⟧'});
      }
    },
    confirm(entries) {
      for (const entry of entries || []) {
        const ref = marked.get(entryKey(entry));
        if (ref) {
          confirmed.add(ref.index);
          // The prompt strings already carry their boundaries. Other activation listeners receive ordinary entry text.
          entry.content = entry.content.replace(leftover, '');
        }
      }
    },
    matches(payload, includeLore = false) {
      let result = false;
      visitRequestText(payload, text => { if (text.includes(includeLore ? prefix : anchor)) result = true; return text; });
      return result;
    },
    inspect(payload) {
      const byIndex = new Map([...marked.values()].filter(ref => confirmed.has(ref.index)).map(ref => [ref.index, ref]));
      const selected = new Map();
      let found = false;
      visitRequestText(payload, text => {
        if (text.includes(anchor)) found = true;
        if (!text.includes(prefix)) return text;
        return text.replace(pattern, (_, index, content) => {
          const ref = byIndex.get(Number(index));
          if (ref && content.trim() && !selected.has(ref.index)) selected.set(ref.index, {world:ref.world, uid:ref.uid, title:ref.title, recap:ref.recap, content});
          return content;
        }).replace(leftover, '');
      });
      const activatedLore = [], summaries = [];
      for (const {recap, ...entry} of selected.values()) {
        if (recap) summaries.push('[' + entry.title + ']\n' + entry.content);
        else activatedLore.push(entry);
      }
      return {found, activatedLore, databaseSummary:summaries.join('\n\n')};
    },
    fill(payload, scene) {
      let used = false;
      visitRequestText(payload, text => {
        if (!text.includes(anchor)) return text;
        const parts = text.split(anchor);
        const first = parts.shift();
        const result = first + (used ? '' : scene) + parts.join('');
        used = true;
        return result;
      });
      return used;
    },
  };
}

function visitRequestText(payload, transform) {
  function field(holder, key) {
    const value = holder[key];
    if (typeof value === 'string') holder[key] = transform(value);
    else if (Array.isArray(value)) for (const item of value) {
      if (item && typeof item === 'object') {
        if ('content' in item) field(item, 'content');
        else if (item.type === 'text' && typeof item.text === 'string') field(item, 'text');
      }
    }
  }
  for (const key of ['messages', 'prompt', 'input']) if (payload && key in payload) field(payload, key);
}
