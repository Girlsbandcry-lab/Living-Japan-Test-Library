// LJ-R41-WORLDBOOK: serve the author's original file directly, preserving its bytes.
export const companionWorldbookName = '【Living Japan】世界书_自带时间地点栏和展开宏位置.json';

export function downloadCompanionWorldbook(doc = document) {
  const link = doc.createElement('a');
  link.href = new URL('../data/' + companionWorldbookName, import.meta.url).href;
  link.download = companionWorldbookName;
  doc.body.append(link);
  try { link.click(); } finally { link.remove(); }
}
