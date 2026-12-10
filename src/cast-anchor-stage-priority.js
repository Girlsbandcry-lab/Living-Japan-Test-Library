// LJ-2.3-ANCHOR-STAGE: expose active fictional stages beside the ordinary geographic scopes.
export function stageScopeGroup(stages = [], catalog) {
  const scopes = [];
  for (const stage of stages) {
    const roots = stage.roots.filter(root => !catalog.isPlaceHidden?.(root.id));
    if (roots.length) scopes.push({id:'stage:' + stage.key, name:stage.title, fullLabel:stage.title,
      groupName:'优先舞台', stage, roots});
  }
  return {id:'stage:priority', name:'优先舞台', scopes};
}

export async function stageScopeAreas(scope, catalog) {
  const areas = [];
  for (const root of scope.roots) {
    const entity = catalog.get?.(root.id) || await catalog.resolve?.(root.id);
    if (!entity) continue;
    const leaf = !root.children?.length && !entity.hasChildren && !entity.childCount;
    areas.push({areaKey:'stage:' + root.id, scopeId:scope.id, scopeLabel:scope.name, label:entity.name,
      kind:leaf ? 'flat_bucket' : 'standalone_folder', entity, stageTitle:scope.name,
      stageVenues:(root.children || []).filter(child=>!catalog.isPlaceHidden?.(child.id)).map(child=>child.name).filter(Boolean),
      ...(leaf ? {directLeaves:[entity], singleStageVenue:true} : {})});
  }
  return areas;
}

export function selectedStageTree(areas = []) {
  const groups = new Map();
  for (const area of areas) {
    if (!area.stageTitle || !area.label) continue;
    if (!groups.has(area.stageTitle)) groups.set(area.stageTitle, []);
    const venues = area.stageVenues?.join('、');
    groups.get(area.stageTitle).push('  '+area.label+(venues ? ' · '+venues : ''));
  }
  return [...groups].map(([title,rows])=>[title,...rows].join('\n')).join('\n');
}

export function stagePlanningInstructions(instructions, areas) {
  const titles = [...new Set(areas.map(area => area.stageTitle).filter(Boolean))];
  return titles.length
    ? instructions + '\n本次目录含优先舞台。先从架空包《' + titles.join('》《') + '》选择适合剧情的活动据点，角色原设里的现实故乡排在这些舞台之后。'
    : instructions;
}
