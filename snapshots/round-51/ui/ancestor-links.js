export function ancestorLinks(trails, link) {
  const seen = new Set(), branches = [];
  for (const trail of trails) {
    const firstNew = trail.findIndex(node => !seen.has(node.id));
    if (firstNew < 0) continue;
    const buttons = trail.slice(firstNew).map((node, index) => {
      seen.add(node.id);
      return link(node, trail.slice(0, firstNew + index + 1).map(step => step.id));
    }).filter(Boolean);
    if (buttons.length) branches.push(buttons.join('<span aria-hidden="true"> › </span>'));
  }
  return branches.join('<span class="lj-ancestor-branch"> · 另属 </span>');
}
