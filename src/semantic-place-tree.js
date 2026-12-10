// LJ-3.2-FOLDED-TREE: keep shared parents once and put plain sibling names on one line.
export function foldSemanticTree(rows = []) {
  const roots = new Map();
  for (const {segments, description} of rows) {
    let siblings = roots, node;
    for (const segment of segments) {
      const name = String(segment || '').trim();
      if (!name) continue;
      node = siblings.get(name);
      if (!node) {
        node = {name, children:new Map()};
        siblings.set(name,node);
      }
      siblings = node.children;
    }
    if (node && description) node.description = description;
  }
  const lines = [];
  function render(nodes, indent) {
    const leaves = [];
    for (const node of nodes.values()) {
      if (!node.children.size && !node.description) {
        leaves.push(node.name);
        continue;
      }
      lines.push(indent + node.name + (node.description ? '（' + node.description + '）' : ''));
      if (node.children.size) render(node.children,indent + '  ');
    }
    if (leaves.length) lines.push(indent + leaves.join('｜'));
  }
  render(roots,'');
  return lines.join('\n');
}
