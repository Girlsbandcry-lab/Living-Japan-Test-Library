// LJ-CORE-PAGE-JUMPS: use the main navigation order even when a reader or calendar covers the page.
const pages = ['map', 'region', 'package', 'diagnostic', 'settings'];

export function jumpLabel(source, target, label) {
  const from = pages.indexOf(source), to = pages.indexOf(target);
  if (from === -1 || to === -1 || from === to) return label;
  return to < from ? '↖ ' + label : label + ' ↗';
}
