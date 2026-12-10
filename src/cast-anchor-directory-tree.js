// LJ-4.2-4.3-CATALOG: show each shared geographic prefix once; short codes belong to selectable nodes.
export function formatAnchorDirectoryTree(entries) {
  const roots = new Map();
  for (const entry of entries) {
    let children = roots;
    let node;
    for (const name of entry.path.filter(Boolean)) {
      if (!children.has(name)) children.set(name, {name, children:new Map(), entries:[]});
      node = children.get(name);
      children = node.children;
    }
    if (node) node.entries.push(entry);
  }
  const lines = [];
  function write(children, depth) {
    const indent = '  '.repeat(depth);
    for (let node of children.values()) {
      const names = [node.name];
      while (!node.entries.length && node.children.size === 1) {
        node = node.children.values().next().value;
        names.push(node.name);
      }
      const label = names.join('·');
      if (!node.entries.length) lines.push(indent + '· ' + label);
      for (const entry of node.entries) {
        const code = entry.getCode ? entry.getCode() : entry.code;
        const meta = [entry.category, entry.summary].filter(Boolean).join('｜');
        lines.push(indent + '· ' + (code ? '[' + code + '] ' : '') + label + (meta ? '（' + meta + '）' : ''));
        if (entry.appendChildren) entry.appendChildren(lines, depth+1);
      }
      write(node.children, depth+1);
    }
  }
  write(roots, 0);
  return lines.join('\n');
}

export function anchorAreaDirectoryPath(area, label = area.label) {
  const parts = String(label || area.entity?.name || '').split('·').map(part=>part.trim()).filter(Boolean);
  if (area.stageTitle && area.stageTitle !== parts[0]) parts.unshift(area.stageTitle);
  return parts;
}

export function formatAnchorAreaTree(areas = []) {
  return formatAnchorDirectoryTree((Array.isArray(areas) ? areas : []).map(area => ({
    path:anchorAreaDirectoryPath(area), code:area.code, summary:String(area.summary || area.hint || '').trim(),
  })));
}
