// LJ-R20-DRILL-BUTTON: shared downward-navigation mark for directory rows and material pickers.
export function drillButtonInnerHTML(count, relation = '下级') {
  return '<svg aria-hidden="true" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 1.5v5.6q0 1.2 1.2 1.2H9"/><path d="m7 5.4 3.3 2.9L7 11.2z" fill="currentColor" stroke="none"/></svg>' +
    '<span class="lj-drill-count">' + (count ?? relation) + '</span><span class="lj-drill-chevron" aria-hidden="true">›</span>';
}

export function drillButtonClass(count) {
  return 'lj-drill-down-btn lj-drill-count-button' + (count >= 1000 ? ' is-wide' : '');
}

export function renderDrillButton(count, attributes = '', relation = '下级') {
  if (count !== null && !(count > 0)) return '';
  const label = count === null ? '进入'+relation : `进入${relation}（${count}）`;
  const inner = count === null && relation === '目录'
    ? '<span class="lj-drill-count">进入</span><span class="lj-drill-chevron" aria-hidden="true">›</span>'
    : drillButtonInnerHTML(count,relation);
  return `<button type="button" class="${drillButtonClass(count)}" ${attributes} title="${label}" aria-label="${label}">${inner}</button>`;
}

export function drillSlotKindForCounts(counts) {
  let hasAny = false;
  for (const count of counts) {
    if (count >= 1000) return 'wide';
    if (count > 0) hasAny = true;
  }
  return hasAny ? 'normal' : '';
}

export function renderDrillSlot(count, attributes = '', slotKind = '', relation = '下级') {
  const btn = renderDrillButton(count, attributes, relation);
  if (btn) return btn;
  if (!slotKind) return '';
  return `<span class="lj-drill-slot-spacer${slotKind === 'wide' ? ' is-wide' : ''}" aria-hidden="true"></span>`;
}
