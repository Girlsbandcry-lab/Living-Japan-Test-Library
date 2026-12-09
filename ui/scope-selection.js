import {esc} from './dom.js';

// LJ-R62C-SCOPE-TOOLS: both pickers act on the displayed level and filter.
function scopeCategories(group, scope) {
  const kind = /[区區]$/u.test(scope.name) ? '区' : /市$/u.test(scope.name) ? '市'
    : /町$/u.test(scope.name) ? '町' : /村$/u.test(scope.name) ? '村' : '';
  return [group.regionName, group.name, scope.cityName, kind].filter(Boolean);
}

export function scopeBulkControls(groups, anySelected) {
  const categories = new Set();
  for (const g of groups) for (const sc of g.scopes) for (const tag of scopeCategories(g, sc)) categories.add(tag);
  return `<span class="lj-scope-bulk"><button type="button" data-scope-batch="add">全选本层</button>
    <button type="button" data-scope-batch="invert">反选</button><button type="button" data-scope-batch="remove" data-clear-ready="${Boolean(anySelected)}">清空本层</button>
    <select data-scope-category aria-label="按地区或类型勾选"><option value="">分类勾选</option>${[...categories].map(tag => `<option value="${esc(tag)}">${esc(tag)}</option>`).join('')}</select></span>`;
}

export function categoryScopeIds(groups, visible, category) {
  return groups.flatMap(g => g.scopes.filter(sc => visible.has(sc.id) && scopeCategories(g, sc).includes(category)).map(sc => sc.id));
}

export function applyScopeSelection(selected, ids, mode) {
  const removeGroup = mode === 'toggle' && ids.every(id => selected.has(id));
  for (const id of ids) {
    if (mode === 'remove' || removeGroup || (mode === 'invert' && selected.has(id))) selected.delete(id);
    else selected.add(id);
  }
}
