// LJ-4.2-PLACE-PROSE: one active text per place, with the other installed editions available on demand.
export const officialProse = 'official', localProse = 'local';

const localSource = {key:localProse,title:'改稿'};
const selfCreated = {key:localProse,title:'自建'};
const officialSource = {key:officialProse,title:'默认收录'};
export const placeFieldLabels = {name:'名称',summary:'一句话介绍',type:'分类',typeId:'分类',subtype:'细类',
  displayType:'显示分类',parentId:'上级',coordinates:'位置',searchAliases:'别名',fullNames:'完整名称',realmOverride:'历法'};

export function workEdition(work) {
  const {authorId,workId,version} = work;
  return {key:work.bundled ? officialProse : JSON.stringify([authorId,workId]),
    title:work.bundled ? officialSource.title : work.title || workId,authorId,workId,version};
}

export function placeEditionLabel(source) {
  if (!source) return '';
  if (source.key===localProse || source.key===officialProse) return source.title;
  return ['《'+(source.title || source.workId)+'》',source.authorId,source.version && '第'+source.version+'版'].filter(Boolean).join(' · ');
}

export function workProseSource(work, row) {
  if (!row.authorBodyRef?.hasText && !row.body?.trim()) return null;
  return {...workEdition(work),
    ...(row.authorBodyRef ? {ref:row.authorBodyRef} : {body:row.body})};
}

function sourceInfo({key,title,authorId,workId,version}) {
  return {key,title,authorId,workId,version};
}

export function selectPlaceProse(data, container) {
  for (const item of data.packages) {
    if (!item.proseSources) continue;
    const choice = container.placeProseChoices?.[item.placeId];
    const edition = item.proseSources.find(row => row.key === choice) || item.proseSources[0];
    item.proseSourceKey = edition.key;
    item.body = edition.body;
    item.authorBodyRef = edition.ref || (edition.builtinId && edition.body == null ? {hasText:true} : undefined);
    // Local edits win by default. An explicit choice of another installed edition keeps the edit in storage.
    item.usePublishedProse = choice === edition.key;
    const meta = data.placeEditionSources?.[item.placeId];
    if (meta) meta.body = sourceInfo(edition);
  }
  for (const [id,edits] of Object.entries(container.placeEdits?.overrides || {})) {
    const meta = data.placeEditionSources?.[id];
    if (meta) for (const key of Object.keys(placeFieldLabels)) if (Object.hasOwn(edits,key)) meta.fields[key]=localSource;
  }
  for (const [id,overrides] of Object.entries(container.placeBodyOverrides || {})) {
    if (typeof overrides.main?.body !== 'string') continue;
    const meta = ((data.placeEditionSources ||= {})[id] ||= {fields:{},exclusive:{}});
    if (!meta.body || container.placeProseChoices?.[id] !== meta.body.key) meta.body = localSource;
  }
}

export function getPlaceEditionSources(data,placeId,item,localBody) {
  const meta = data?.placeEditionSources?.[placeId];
  const fields = meta?.fields || {};
  let body = meta?.body;
  if ((typeof localBody === 'string' && !item?.usePublishedProse) || item?.userSlotId) body = localSource;
  else if (item?.proseSources && (!body || item.usePublishedProse)) {
    const selected = item.proseSources.find(row=>row.key===item.proseSourceKey) || item.proseSources[0];
    if (selected) body = sourceInfo(selected);
  } else if (item && !body) body = officialSource;
  if (body?.key===localProse && (item?.userSlotId || data?.placeEdits?.created?.[placeId])) body = selfCreated;
  const entries = data?.placeExclusiveEntries?.[placeId] || [];
  const exclusive = data?.placeExclusiveEntries ? Object.fromEntries(entries.map(entry => {
    const source = meta?.exclusive?.[entry.id] || officialSource;
    if (entry.customized) return [entry.id,{...localSource,base:source}];
    return [entry.id,entry.source!=='author' ? selfCreated : source];
  })) : meta?.exclusive || {};
  const mixed = new Set([body,...Object.values(fields),...Object.values(exclusive)].filter(Boolean).map(source=>source.key)).size>1;
  return {body,fields,exclusive,mixed};
}

export function proseEditions(item, localBody) {
  const sources = item?.proseSources || [];
  const local = typeof localBody === 'string' ? {key:localProse,title:'改稿',body:localBody} : null;
  const active = local && !item?.usePublishedProse ? local.key : item?.proseSourceKey || officialProse;
  const rows = local?.body.trim() ? [local,...sources] : sources;
  return {active, rows, stacked:rows.length > 1 && sources.some(row => row.key !== officialProse)};
}
